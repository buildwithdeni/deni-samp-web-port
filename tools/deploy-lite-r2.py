#!/usr/bin/env python3
"""Upload Lite assets using an existing Wrangler login; reuse identical baseline blobs.

Run `npx wrangler login --scopes account:read user:read workers:write` if the
existing login needs renewal. Keys/tokens are read into memory, never printed.
The immutable manifest is published only after all new payload checksums match.
"""
from pathlib import Path
import concurrent.futures,copy,hashlib,json,mimetypes,threading,time,tomllib,urllib.request,urllib.error
root=Path(__file__).resolve().parents[1]
public=root/'public';pack='denisamp-lite-v2';base='8a599136b02864c0';folder=public/'packs'/pack;baseline=public/'packs'/base
manifest=json.loads((folder/'notsa-pack.json').read_text());deployed=copy.deepcopy(manifest);files={};shared=set()
def same(p,q):return p.is_file() and q.is_file() and p.stat().st_size==q.stat().st_size and hashlib.sha256(p.read_bytes()).digest()==hashlib.sha256(q.read_bytes()).digest()
for bundle in deployed['bundles']:
 rel=bundle['file']
 if same(folder/rel,baseline/rel):bundle['file']='../'+base+'/'+rel;shared.add(rel)
 else:files['packs/'+pack+'/'+rel]=folder/rel
for row in deployed['streams']:
 for variant in [row]+([row['etc2']] if row.get('etc2') else []):
  for field in ('stream','audio'):
   if field not in variant:continue
   rel=variant[field]['dir'];paths=[p for p in (folder/rel).rglob('*') if p.is_file()]
   if (baseline/rel).is_dir() and all(same(p,baseline/p.relative_to(folder)) for p in paths):
    variant[field]['dir']='../'+base+'/'+rel;shared.update(str(p.relative_to(folder)) for p in paths)
   else:
    for p in paths:files['packs/'+pack+'/'+p.relative_to(folder).as_posix()]=p
files['packs/'+pack+'/gtaweap3.ttf']=folder/'gtaweap3.ttf'
deployed['deployment']={'sharedAssetPack':base,'newUploadBytes':sum(p.stat().st_size for p in files.values())}
manifest_bytes=(json.dumps(deployed,separators=(',',':'))+'\n').encode()
Path('/tmp/denisamp-lite-deployed-manifest.json').write_bytes(manifest_bytes)
plan={'pack':pack,'baseline':base,'sharedFiles':len(shared),'uploadFiles':len(files)+1,'newUploadBytes':sum(p.stat().st_size for p in files.values())+len(manifest_bytes),'manifestSha256':hashlib.sha256(manifest_bytes).hexdigest()}
print(json.dumps(plan),flush=True)
config_path=Path.home()/'Library/Preferences/.wrangler/config/default.toml'
api='https://api.cloudflare.com/client/v4/accounts/a13757fb80dd6665987ee4b09dc57c5f/r2/buckets/denisamp-assets/objects/'
lock=threading.Lock();next_request=0.;completed=0;uploaded_bytes=0
progress=Path('/tmp/denisamp-lite-r2-progress.json')
previous=json.loads(progress.read_text()) if progress.exists() else {};done=previous.get('verified',{}) if previous.get('manifestSha256')==plan['manifestSha256'] else {}
def reserve():
 global next_request
 with lock:
  now=time.monotonic();delay=max(0,next_request-now);next_request=max(now,next_request)+.27
 if delay:time.sleep(delay)
def put(key,data):
 md5=hashlib.md5(data).hexdigest()
 if done.get(key)==md5:return key,len(data),md5
 for attempt in range(15):
  reserve()
  token=tomllib.loads(config_path.read_text())['oauth_token']
  headers={'Authorization':'Bearer '+token,'Content-Type':mimetypes.guess_type(key)[0] or 'application/octet-stream','Cache-Control':'public,max-age=31536000,immutable','User-Agent':'wrangler/4.170.0'}
  request=urllib.request.Request(api+key,data=data,method='PUT',headers=headers)
  try:
   with urllib.request.urlopen(request,timeout=60) as response:result=json.loads(response.read())
   record=result.get('result',{})
   if not result.get('success') or int(record.get('size',-1))!=len(data) or record.get('etag','').strip('"')!=md5:raise RuntimeError('R2 checksum/size verification failed for '+key)
   return key,len(data),md5
  except urllib.error.HTTPError as error:
   if error.code not in (429,500,502,503,504):raise RuntimeError(f'R2 upload failed HTTP {error.code}: {key}') from None
   time.sleep(min(60,2**attempt))
  except (urllib.error.URLError,TimeoutError):
   if attempt==14:raise RuntimeError('R2 upload timed out: '+key) from None
   time.sleep(min(30,2**attempt))
 raise RuntimeError('R2 retries exhausted: '+key)
def task(item):
 key,path=item
 return put(key,path.read_bytes())
def save():progress.write_text(json.dumps({**plan,'verified':done,'updatedAt':time.time()},separators=(',',':')))
start=time.monotonic();last=0
with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
 futures=[pool.submit(task,item) for item in files.items()]
 for future in concurrent.futures.as_completed(futures):
  key,size,md5=future.result();done[key]=md5;completed+=1;uploaded_bytes+=size
  if completed%100==0 or completed==len(files):
   save();print(f'VERIFIED {completed}/{len(files)} files, {uploaded_bytes/1e6:.1f} MB, elapsed {time.monotonic()-start:.0f}s',flush=True)
# Publish the manifest only after every referenced new payload was verified.
key,size,md5=put('packs/'+pack+'/notsa-pack.json',manifest_bytes);done[key]=md5;save()
report={**plan,'status':'uploaded-and-checksum-verified','elapsedSeconds':round(time.monotonic()-start),'allNewObjectsVerified':len(done),'uploadedAtUTC':time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime())}
(root/'reports/lite-pack-deployment.json').write_text(json.dumps(report,indent=2)+'\n')
print('COMPLETE '+json.dumps(report),flush=True)
