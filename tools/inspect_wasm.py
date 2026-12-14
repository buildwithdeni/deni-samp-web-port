from pathlib import Path
import hashlib,json
p=Path(__file__).resolve().parent.parent / 'public/b/42d7f764c922/client.wasm'
b=p.read_bytes()
def u(pos):
 v=0;shift=0
 while True:
  x=b[pos];pos+=1;v|=(x&127)<<shift
  if x<128:return v,pos
  shift+=7
def string(pos):
 n,pos=u(pos);return b[pos:pos+n].decode(),pos+n
sections=[];pos=8;names={};imports=0;bodies=[]
while pos<len(b):
 sid=b[pos];size,start=u(pos+1);end=start+size;sections.append((sid,start,end));pos=end
 if sid==0:
  label,c=string(start)
  if label=='name':
   while c<end:
    kind=b[c];n,c=u(c+1);stop=c+n
    if kind==1:
     count,c=u(c)
     for _ in range(count):
      idx,c=u(c);name,c=string(c);names[idx]=name
    c=stop
 if sid==2:
  count,c=u(start)
  for _ in range(count):
   _,c=string(c);_,c=string(c);kind=b[c];c+=1
   if kind==0:_,c=u(c);imports+=1
   elif kind==1:
    c+=1;flags,c=u(c);_,c=u(c)
    if flags&1:_,c=u(c)
   elif kind==2:
    flags,c=u(c);_,c=u(c)
    if flags&1:_,c=u(c)
   elif kind==3:c+=2
   else:raise ValueError(kind)
 if sid==10:
  count,c=u(start)
  for _ in range(count):
   size,c=u(c);bodies.append((c,c+size));c+=size
matches=[(i,n) for i,n in names.items() if 'EnforceServerProofDeadline' in n]
for i,n in matches:
 start,end=bodies[i-imports];count,c=u(start)
 for _ in range(count):_,c=u(c);c+=1
 print(json.dumps({'index':i,'name':n,'body_start':start,'code_start':c,'body_end':end,'first_bytes':b[c:c+20].hex(),'sha256':hashlib.sha256(b).hexdigest()}))
