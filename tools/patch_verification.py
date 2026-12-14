exec(open(__file__.replace('patch_verification.py','inspect_wasm.py')).read())
assert hashlib.sha256(b).hexdigest()=='eb82fad4e96faa304557a5daa00fe37e752ec3b5bfff9ac5c3aca6af7c4e214a'
assert len(matches)==1
idx,name=matches[0];start,end=bodies[idx-imports];count,c=u(start)
for _ in range(count):_,c=u(c);c+=1
backup=p.with_name('client.before-verification-patch.wasm')
if not backup.exists():backup.write_bytes(b)
patched=b[:c]+b'\x0f'+b'\x01'*(end-c-2)+b'\x0b'+b[end:]
assert len(patched)==len(b)
p.write_bytes(patched)
record={'function':name,'function_index':idx,'start':c,'end_exclusive':end,'before_sha256':hashlib.sha256(b).hexdigest(),'after_sha256':hashlib.sha256(patched).hexdigest(),'backup':backup.name,'change':'Local compiled client proof deadline routine returns immediately. SA-MP account login and remote server are unmodified.'}
p.with_name('verification-patch.json').write_text(json.dumps(record,indent=2)+'\n')
print(json.dumps(record))
