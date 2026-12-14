#!/usr/bin/env python3
"""Validate Lite pack payloads, texture coverage and baseline gameplay assets."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import importlib.util
spec=importlib.util.spec_from_file_location('build_lite_pack',Path(__file__).with_name('build-lite-pack.py'))
builder=importlib.util.module_from_spec(spec);spec.loader.exec_module(builder)
CHUNK,PackedStream,rw_payload,texture_names=builder.CHUNK,builder.PackedStream,builder.rw_payload,builder.texture_names

ROOT=Path(__file__).resolve().parents[1]

def verify(baseline,lite):
    base=json.loads((baseline/'notsa-pack.json').read_text());manifest=json.loads((lite/'notsa-pack.json').read_text())
    original={r['path']:r for r in base['streams']};updated={r['path']:r for r in manifest['streams']}
    assert original.keys()==updated.keys(),'Virtual file paths must be preserved'
    assert base['bundles']==manifest['bundles'],'Baseline script/data/UI bundles must remain unchanged'
    assert manifest['chunkSize']==CHUNK
    references=set()
    for bundle in manifest['bundles']:
        path=lite/bundle['file'];raw=gzip.decompress(path.read_bytes());assert len(raw)==bundle['size']
        assert path.read_bytes()==(baseline/bundle['file']).read_bytes()
        for entry in bundle['files']:assert entry['offset']+entry['size']<=len(raw)
        references.add(path)
    for row in manifest['streams']:
        for variant in [row]+([row['etc2']] if row.get('etc2') else []):
            if 'stream' in variant:
                stream=variant['stream'];total=0;hash=hashlib.sha256()
                assert stream['chunks']==(variant['size']+CHUNK-1)//CHUNK
                for i in range(stream['chunks']):
                    path=lite/stream['dir']/(str(i)+('.gz' if stream.get('gzip') else ''))
                    data=gzip.decompress(path.read_bytes()) if stream.get('gzip') else path.read_bytes()
                    assert len(data)==min(CHUNK,variant['size']-total),(row['path'],i)
                    total+=len(data);hash.update(data);references.add(path)
                assert total==variant['size']
                # Baseline hashes use their own content scheme. New Lite streams use SHA256.
                if variant.get('hash') not in {original[row['path']].get('hash'),original[row['path']].get('etc2',{}).get('hash')}:
                    assert hash.hexdigest().startswith(variant['hash'])
            if 'audio' in variant:
                for p in (lite/variant['audio']['dir']).rglob('*'):
                    if p.is_file():
                        original_audio=baseline/original[row['path']]['audio']['dir']
                        if variant['audio'].get('silence'):
                            if p.name=='raw.gz':assert p.read_bytes()==(original_audio/'raw.gz').read_bytes()
                            elif p.name=='index.json':
                                expected=json.loads((original_audio/'index.json').read_text())
                                for segment in expected['segments']:
                                    if segment[2]==1:segment[2]=2;segment[3]=0
                                assert json.loads(p.read_text())==expected
                            else:raise AssertionError('Unexpected silent bank payload')
                        else:assert p.read_bytes()==(baseline/p.relative_to(lite)).read_bytes()
                        references.add(p)
    changed=0
    for path in ('models/gta3.img','models/gta_int.img'):
        a=PackedStream(baseline,original[path]);b=PackedStream(lite,updated[path]);rows=a.rows();other=b.rows()
        assert [n for _,_,n in rows]==[n for _,_,n in other],'Archive names/order changed'
        for (off,size,name),(new_off,new_size,_) in zip(rows,other):
            before=a.read(off*2048,size*2048);after=b.read(new_off*2048,new_size*2048)
            if name.endswith('.txd'):
                assert texture_names(before).issubset(texture_names(after)),name
                if before!=after:
                    assert len(rw_payload(after,0x16))<len(rw_payload(before,0x16));changed+=1
            else:assert before==after,('Gameplay/model data changed',name)
    excluded=[p for p in references if p.suffix.lower() in {'.asi','.dll','.exe','.cs','.lua'}]
    assert not excluded,excluded
    print(f'PASS: {len(references):,} referenced blobs, gzip/stream sizes and new hashes; {changed:,} smaller TXDs; all baseline models, collision, maps, scripts, UI and virtual paths retained.')

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--baseline',type=Path,default=ROOT/'public/packs/8a599136b02864c0')
    parser.add_argument('--lite',type=Path,default=ROOT/'public/packs/denisamp-lite-v1')
    args=parser.parse_args();verify(args.baseline,args.lite)
