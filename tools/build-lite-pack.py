#!/usr/bin/env python3
"""Build a separate browser pack from validated, smaller native GTA assets.

Keeps the baseline manifest's virtual paths and archive entry sets. Never imports
scripts, native mods, handling, collision, IPL or executable code from the source.
"""
import argparse
import collections
import copy
import gzip
import hashlib
import json
import math
import mmap
import os
from pathlib import Path
import shutil
import struct
import tempfile

ROOT=Path(__file__).resolve().parents[1]
CHUNK=262144
SECTOR=2048

def digest(data): return hashlib.sha256(data).hexdigest()
def rw_payload(data,expected):
    if len(data)<12: raise ValueError('short RenderWare asset')
    kind,size,_=struct.unpack_from('<III',data)
    if kind!=expected or size>len(data)-12: raise ValueError('invalid RenderWare root')
    return data[:size+12]
def chunks(data,start=0,end=None):
    end=len(data) if end is None else end
    while start<end:
        if start+12>end: raise ValueError('truncated RenderWare header')
        kind,size,version=struct.unpack_from('<III',data,start)
        stop=start+12+size
        if stop>end: raise ValueError('truncated RenderWare chunk')
        yield kind,data[start+12:stop]
        start=stop

def texture_names(data):
    data=rw_payload(data,0x16)
    records=list(chunks(data,12))
    header=next(payload for kind,payload in records if kind==1)
    count=struct.unpack_from('<H',header)[0]
    names=[]
    for kind,payload in records:
        if kind!=0x15: continue
        native=next(value for sub,value in chunks(payload) if sub==1)
        if len(native)<88: raise ValueError('short native texture')
        platform=struct.unpack_from('<I',native)[0]
        if platform not in (8,9): raise ValueError('unsupported native texture platform')
        width,height=struct.unpack_from('<HH',native,80)
        if not width or not height or max(width,height)>8192: raise ValueError('invalid texture dimensions')
        names.append(native[8:40].split(b'\0')[0].lower())
    if len(names)!=count or len(set(names))!=len(names): raise ValueError('invalid texture dictionary names')
    return set(names)

class PackedStream:
    def __init__(self,root,row): self.root=root;self.row=row;self.cache=collections.OrderedDict()
    def read(self,offset,length):
        result=bytearray()
        while length:
            index=offset//CHUNK;within=offset%CHUNK
            if index not in self.cache:
                stream=self.row['stream'];p=self.root/stream['dir']/(str(index)+('.gz' if stream.get('gzip') else ''))
                self.cache[index]=gzip.decompress(p.read_bytes()) if stream.get('gzip') else p.read_bytes()
                if len(self.cache)>12:self.cache.popitem(last=False)
            else:self.cache.move_to_end(index)
            part=self.cache[index][within:within+length]
            if not part:raise ValueError('archive read outside stream')
            result.extend(part);offset+=len(part);length-=len(part)
        return bytes(result)
    def rows(self):
        magic,count=struct.unpack('<4sI',self.read(0,8))
        if magic!=b'VER2' or count>100000:raise ValueError('invalid IMG header')
        return img_rows(self.read(0,8+count*32),self.row['size'])

def img_rows(data,total):
    magic,count=struct.unpack_from('<4sI',data)
    if magic!=b'VER2' or 8+count*32>len(data):raise ValueError('invalid IMG directory')
    rows=[];seen=set()
    for i in range(count):
        offset,size,extra,raw=struct.unpack_from('<IHH24s',data,8+i*32)
        name=raw.split(b'\0')[0].decode('ascii').lower()
        if not name or name in seen or '/' in name or '\\' in name or extra or (offset+size)*SECTOR>total or offset*SECTOR<8+count*32:
            raise ValueError('invalid or duplicate IMG entry: '+name)
        rows.append((offset,size,name));seen.add(name)
    return rows

def reuse_tree(source,destination):
    destination.mkdir(parents=True,exist_ok=True)
    for p in source.iterdir():
        target=destination/p.name
        if p.is_symlink():raise ValueError('asset symlink rejected')
        if p.is_dir():reuse_tree(p,target)
        elif p.is_file():
            if target.exists():continue
            try:os.link(p,target)
            except OSError:shutil.copyfile(p,target)

def pack_stream(file,path,output,group='game'):
    h=hashlib.sha256();size=0
    with file.open('rb') as handle:
        while block:=handle.read(4*1024*1024):h.update(block);size+=len(block)
    key=h.hexdigest()[:20];folder=output/'s'/key;folder.mkdir(parents=True,exist_ok=True)
    compressed=0
    with file.open('rb') as handle:
        index=0
        while block:=handle.read(CHUNK):
            target=folder/f'{index}.gz';compressed_data=gzip.compress(block,compresslevel=6,mtime=0)
            target.write_bytes(compressed_data);compressed+=len(compressed_data);index+=1
    return {'path':path,'size':size,'hash':key,'group':group,'stream':{'dir':'s/'+key,'chunks':index,'gzip':True}},compressed

def rebuild_archive(source,base,root,output,report,temporary):
    baseline=PackedStream(root,base);rows=baseline.rows()
    with source.open('rb') as handle,mmap.mmap(handle.fileno(),0,access=mmap.ACCESS_READ) as supplied:
        supplied_rows={name:(offset,size) for offset,size,name in img_rows(supplied,len(supplied))}
        folder=temporary/Path(base['path']).name
        counts=collections.Counter();reasons=collections.Counter();saved=0;directory=[]
        with folder.open('wb') as result:
            initial=math.ceil((8+len(rows)*32)/SECTOR)*SECTOR
            result.write(bytes(initial))
            for offset,size,name in rows:
                original=baseline.read(offset*SECTOR,size*SECTOR);chosen=original
                if name.endswith('.txd') and name in supplied_rows:
                    off,n=supplied_rows[name];candidate=supplied[off*SECTOR:(off+n)*SECTOR]
                    try:
                        original_names=texture_names(original);candidate_names=texture_names(candidate)
                        candidate=rw_payload(candidate,0x16)
                        # Require every original material name. Extra aliases are harmless.
                        if not original_names.issubset(candidate_names):reasons['texture names missing']+=1
                        elif len(candidate)<len(rw_payload(original,0x16)):
                            chosen=candidate;counts['smaller_texture_dictionaries']+=1
                        else:reasons['not smaller']+=1
                    except (ValueError,StopIteration,struct.error):reasons['invalid or unsupported texture']+=1
                elif name.endswith('.txd'):reasons['missing in supplied archive']+=1
                # Geometry in the supplied copy is larger overall and may contain
                # baked mods. Keep the browser-tested DFFs and their material refs.
                if name.endswith('.dff'):counts['baseline_models_preserved']+=1
                padded=math.ceil(len(chosen)/SECTOR)*SECTOR
                directory.append((result.tell()//SECTOR,padded//SECTOR,name))
                result.write(chosen);result.write(bytes(padded-len(chosen)))
                saved+=len(original)-padded
            result.seek(0);result.write(struct.pack('<4sI',b'VER2',len(directory)))
            for offset,size,name in directory:result.write(struct.pack('<IHH24s',offset,size,0,name.encode()))
        row,compressed=pack_stream(folder,base['path'],output,base.get('group','game'))
        report['archives'].append({'path':base['path'],'entries':len(rows),'source_entries':len(supplied_rows),'counts':dict(counts),'fallback_reasons':dict(reasons),'baseline_virtual_bytes':base['size'],'lite_virtual_bytes':row['size'],'compressed_bytes':compressed,'saved_virtual_bytes':saved})
        print(base['path'],dict(counts),f'{compressed/1e6:.1f} MB compressed',flush=True)
        folder.unlink()
        return row

def build(source,baseline,output,report_path,omit_speech=False):
    if output.exists():raise ValueError('Output already exists; choose a new pack folder')
    if source.is_symlink() or not source.is_dir():raise ValueError('Source must be a real directory')
    manifest=json.loads((baseline/'notsa-pack.json').read_text());result=copy.deepcopy(manifest)
    output.mkdir(parents=True)
    report={'source':str(source),'baseline_pack':baseline.name,'output_pack':output.name,'policy':{
        'source_imports':'Only smaller validated TXDs inside gta3.img and gta_int.img; complete original texture-name coverage required.',
        'preserved':'All original archive entry names, DFF models, collision, map placements, animations, scripts, data, UI, executable data, multiplayer assets and SFX including speech.',
        'excluded':'CLEO, MoonLoader, modloader, SAMPFUNCS, ASI, DLL, EXE and all other supplied files.',
        'removed_from_lite':'Radio stream payloads. Full original pack stays available; blank virtual radio files keep path lookups valid.'},'archives':[],'radio_paths':[],'silent_speech_paths':[]}
    # Small immutable blobs and encoded SFX are reused without duplicating disk blocks.
    for bundle in result['bundles']:reuse_tree((baseline/bundle['file']).parent,output/Path(bundle['file']).parent)
    streams=[]
    with tempfile.TemporaryDirectory(prefix='denisamp-lite-') as temp:
        temp=Path(temp)
        for row in result['streams']:
            if row['path'] in ('models/gta3.img','models/gta_int.img'):
                streams.append(rebuild_archive(source/row['path'],row,baseline,output,report,temp))
            elif omit_speech and row['path'].startswith('audio/SFX/SPC_'):
                # Keep the original bank headers, lookup offsets and virtual size.
                # Segment kind 2 is a zero-filled PCM range, read without decoding.
                index_path=baseline/row['audio']['dir']/'index.json'
                index=json.loads(index_path.read_text())
                for segment in index['segments']:
                    if segment[2]==1:segment[2]=2;segment[3]=0
                raw=(baseline/row['audio']['dir']/'raw.gz').read_bytes()
                encoded=json.dumps(index,separators=(',',':')).encode()
                key=digest(raw+encoded)[:20];folder=output/'a'/key;folder.mkdir(parents=True,exist_ok=True)
                (folder/'raw.gz').write_bytes(raw);(folder/'index.json').write_bytes(encoded)
                replacement=copy.deepcopy(row);replacement['hash']=key;replacement['audio']={'dir':'a/'+key,'files':0,'silence':True}
                streams.append(replacement);report['silent_speech_paths'].append(row['path'])
            elif row.get('group')=='radio':
                # Preserve valid paths without carrying music the Lite edition omits.
                empty=temp/'empty';empty.write_bytes(b'')
                replacement,_=pack_stream(empty,row['path'],output,'radio');streams.append(replacement);report['radio_paths'].append(row['path'])
            else:
                streams.append(row)
                for variant in [row]+([row['etc2']] if row.get('etc2') else []):
                    for field in ('stream','audio'):
                        if field in variant:reuse_tree(baseline/variant[field]['dir'],output/variant[field]['dir'])
    result['streams']=streams
    if omit_speech:
        report['policy']['preserved']=report['policy']['preserved'].replace('SFX including speech','gameplay SFX (GENRL, FEET, PAIN_A and SCRIPT)')
        report['policy']['removed_from_lite']+=' NPC/story speech PCM is replaced with virtual silence; original bank headers, paths and sizes stay intact.'
    # The engine requests this font directly relative to the pack URL.
    if (source/'gtaweap3.ttf').is_file():
        font=(source/'gtaweap3.ttf').read_bytes()
        if font[:4] not in (b'\x00\x01\x00\x00',b'OTTO'):raise ValueError('Invalid weapon font')
        (output/'gtaweap3.ttf').write_bytes(font)
    result['downloadBytes']=sum(p.stat().st_size for p in output.rglob('*') if p.is_file())
    result['edition']={'name':'Lite','radio':False,'speech':not omit_speech}
    (output/'notsa-pack.json').write_text(json.dumps(result,separators=(',',':'))+'\n')
    report['baseline_hosted_bytes']=sum(p.stat().st_size for p in baseline.rglob('*') if p.is_file())
    report['lite_hosted_bytes']=sum(p.stat().st_size for p in output.rglob('*') if p.is_file())
    report['reduction_percent']=round(100*(1-report['lite_hosted_bytes']/report['baseline_hosted_bytes']),2)
    report['manifest_sha256']=digest((output/'notsa-pack.json').read_bytes())
    report_path.parent.mkdir(parents=True,exist_ok=True);report_path.write_text(json.dumps(report,indent=2)+'\n')
    print(f"Lite assets: {report['lite_hosted_bytes']/1e6:.1f} MB; reduction {report['reduction_percent']}%",flush=True)

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source',type=Path,required=True)
    parser.add_argument('--omit-speech',action='store_true',help='Use silent virtual PCM for NPC/story speech; preserve bank metadata and gameplay SFX')
    parser.add_argument('--baseline',type=Path,default=ROOT/'public/packs/8a599136b02864c0')
    parser.add_argument('--output',type=Path,default=ROOT/'public/packs/denisamp-lite-v1')
    parser.add_argument('--report',type=Path,default=ROOT/'reports/lite-pack-build.json')
    args=parser.parse_args();build(args.source.resolve(),args.baseline.resolve(),args.output.resolve(),args.report.resolve(),args.omit_speech)
