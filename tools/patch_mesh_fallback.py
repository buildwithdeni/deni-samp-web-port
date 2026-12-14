"""Use librw's triangle-list builder instead of its fatal strip conversion.
Preserves WASM function indices, memory layout, imports, and existing client patches.
"""
exec(open(__file__.replace('patch_mesh_fallback.py', 'inspect_wasm.py')).read().split('matches=')[0])
expected = 'd30efe83e3cfc01f537155c5e3f55e703b183f0e0f1a4f394293cf7b79c8cf0c'
assert hashlib.sha256(b).hexdigest() == expected, 'Unexpected input binary; inspect before patching'
idx = next(i for i,n in names.items() if n == 'rw::Geometry::buildMeshes()')
start, stop = bodies[idx-imports]
body = b[start:stop]
# After the native-geometry early return, before freeing/rebuilding the mesh:
needle = bytes.fromhex('0c 01 0b 20 00 35 02 58')
assert body.count(needle) == 1
at = body.index(needle) + 3
# geometry->flags &= ~Geometry::TRISTRIP; the existing branch then builds lists.
insert = bytes.fromhex('20 00 20 00 28 02 08 41 7e 71 36 02 08')
newbody = body[:at] + insert + body[at:]
def enc(v):
 out = bytearray()
 while True:
  x = v & 127; v >>= 7; out.append(x | (128 if v else 0))
  if not v: return bytes(out)
result = bytearray(b[:8]); pos = 8
while pos < len(b):
 sid=b[pos]; size, payload=u(pos+1); end=payload+size
 if sid == 10:
  count,c=u(payload); content=bytearray(enc(count))
  for i in range(count):
   length,c=u(c); item = newbody if i+imports == idx else b[c:c+length]
   content += enc(len(item)) + item; c += length
  result += bytes([sid]) + enc(len(content)) + content
 else: result += b[pos:end]
 pos=end
backup=p.with_name('client.before-mesh-fallback.wasm')
assert not backup.exists(), 'Backup already exists'
backup.write_bytes(b); p.write_bytes(result)
record = {'function':names[idx], 'function_index':idx, 'change':'Clear Geometry::TRISTRIP after native guard; use existing triangle-list rebuilding path instead of strip conversion/verify exit.', 'before_sha256':expected, 'after_sha256':hashlib.sha256(result).hexdigest(), 'backup':backup.name, 'inserted_bytes':len(insert), 'destination_offset':result.index(b'51.254.178.238:7777,               ')}
p.with_name('mesh-fallback-patch.json').write_text(json.dumps(record,indent=2)+'\n')
print(json.dumps(record))
