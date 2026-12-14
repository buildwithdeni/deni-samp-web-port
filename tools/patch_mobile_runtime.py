"""Apply the existing desktop compatibility profile to the Asyncify runtime.

Only accepts the audited fallback binary. Original bytes are archived outside
this checkout; function indices, imports, exports and data layout are preserved.
"""
from pathlib import Path
import hashlib,json
source=Path(__file__).with_name('inspect_wasm.py').read_text().split('matches=')[0]
source=source.replace("p=Path(__file__).resolve().parent.parent / 'public/b/42d7f764c922/client.wasm'", "p=Path(__file__).resolve().parent.parent / 'public/b/42d7f764c922/client_asyncify.wasm'")
exec(source)
expected='051fea0b207af317645febebb88d3c9ee59df9c36556afb746c669beaab1a5dc'
assert hashlib.sha256(b).hexdigest()==expected,'Unexpected fallback build'
archive=Path.home()/'Documents/BWD/Archives/denisamp-originals-20261202'
archive.mkdir(parents=True,exist_ok=True)
backup=archive/'client_asyncify.before-desktop-parity.wasm'
assert not backup.exists(),'Backup already exists'
backup.write_bytes(b)
def enc(v):
 out=bytearray()
 while True:
  x=v&127;v>>=7;out.append(x|(128 if v else 0))
  if not v:return bytes(out)
changes={};records=[]
idx=next(i for i,n in names.items() if 'EnforceServerProofDeadline' in n)
a,z=bodies[idx-imports];count,c=u(a)
for _ in range(count):_,c=u(c);c+=1
changes[idx]=b[a:c]+b'\x0f'+b'\x01'*(z-c-2)+b'\x0b'
records.append({'function':names[idx],'change':'Matches the desktop local server-proof deadline compatibility behavior.'})
idx=next(i for i,n in names.items() if n=='rw::Geometry::buildMeshes()')
a,z=bodies[idx-imports];body=b[a:z]
needle=bytes.fromhex('20 00 2d 00 08 41 01 71 45');assert body.count(needle)==1
at=body.index(needle)
# Clear the strip flag where the original builder chooses its mesh path.
insert=bytes.fromhex('20 00 20 00 28 02 08 41 7e 71 36 02 08')
changes[idx]=body[:at]+insert+body[at:]
records.append({'function':names[idx],'change':'Use existing triangle-list builder, matching the desktop mesh workaround.'})
result=bytearray(b[:8]);pos=8
while pos<len(b):
 sid=b[pos];size,payload=u(pos+1);end=payload+size
 if sid==10:
  count,c=u(payload);content=bytearray(enc(count))
  for i in range(count):
   length,c=u(c);item=changes.get(i+imports,b[c:c+length]);content+=enc(len(item))+item;c+=length
  result+=bytes([sid])+enc(len(content))+content
 else:result+=b[pos:end]
 pos=end
p.write_bytes(result)
p.with_name('mobile-compatibility-patch.json').write_text(json.dumps({'before_sha256':expected,'after_sha256':hashlib.sha256(result).hexdigest(),'backup_location':str(backup),'changes':records},indent=2)+'\n')
print('Fallback compatibility profile applied; original binary archived.')
