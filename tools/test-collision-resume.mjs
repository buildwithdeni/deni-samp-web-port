import assert from 'node:assert/strict';
import fs from 'node:fs';
import {engineTracePlan} from '../engine-trace.mjs';
import {guardCollisionBounds} from '../collision-bounds.mjs';

const enc=n=>{const out=[];do{const b=n&127;n>>>=7;out.push(b|(n?128:0));}while(n);return out;};
const str=s=>[...enc(Buffer.byteLength(s)),...Buffer.from(s)];
const section=(id,b)=>[id,...enc(b.length),...b];
const read=(b,s)=>{let n=0,k=0,x;do{x=b[s.at++];n+=(x&127)*2**k;k+=7;}while(x&128);return n;};

// Execute the real compiled CheckCollision body, with its virtual rectangle
// callback and sector operation stubbed. No game/account connection is made.
async function harness(bytes,fallback){
 const plan=engineTracePlan(bytes,{fallback});
 const index=name=>{const entry=Object.entries(plan.allNames).find(([,n])=>n===name);assert.ok(entry,name);return Number(entry[0]);};
 const state={at:plan.all.find(s=>s.id===10).payload},count=read(bytes,state);
 let body;
 for(let i=0;i<count;i++){
  const size=read(bytes,state);
  if(i+plan.imports===index('CPhysical::CheckCollision()'))body=Buffer.from(bytes.subarray(state.at,state.at+size));
  state.at+=size;
 }
 for(const [name,target]of [['CWorld::ClearScanCodes()',1],['CPhysical::ProcessCollisionSectorList(int, int)',0]]){
  const needle=Buffer.from([0x10,...enc(index(name))]),at=body.indexOf(needle);
  assert.ok(at>=0&&body.indexOf(needle,at+1)===-1,'Unique native call: '+name);
  body=Buffer.concat([body.subarray(0,at),Buffer.from([0x10,target]),body.subarray(at+needle.length)]);
 }
 const types=plan.all.find(s=>s.id===1);
 const globals=Array.from({length:18},(_,i)=>[0x7f,1,0x41,...(i===16||i===17?[0]:[0x80,0x80,4]),0x0b]).flat();
 const fixture=Buffer.from([0,97,115,109,1,0,0,0,
  ...bytes.subarray(types.start,types.end),
  ...section(2,[3,...str('test'),...str('sector'),0,7,...str('test'),...str('clear'),0,6,...str('test'),...str('rect'),0,0]),
  ...section(3,[1,3]),...section(4,[1,0x70,0,1]),...section(5,[1,0,...enc(512)]),
  ...section(6,[18,...globals]),
  ...section(7,[4,...str('check'),0,3,...str('memory'),2,0,...str('state'),3,16,...str('data'),3,17]),
  ...section(9,[1,0,0x41,0,0x0b,1,2]),...section(10,[1,...enc(body.length),...body])]);
 let memory,calls=0,rectangle;
 const {instance}=await WebAssembly.instantiate(fixture,{test:{
  sector:()=>{
   // A resumed leaf completes rewind before returning to its caller.
   if(fallback)instance.exports.state.value=0;
   if(++calls>20000)throw Error('Unbounded collision scan');
   return 0;
  },clear:()=>{},rect:ptr=>{new Float32Array(memory.buffer,Number(ptr),4).set(rectangle);return 0n;}
 }});
 memory=instance.exports.memory;
 const view=new DataView(memory.buffer);
 view.setUint32(15889692,1024,true); // CWorld scan-code pointer
 view.setUint32(2048,4096,true); // Entity vtable
 view.setUint32(4136,0,true); // Rectangle virtual callback, table entry 0
 return {
  normal(box){calls=0;rectangle=box;const result=instance.exports.check(2048);return {result,calls};},
  resume([x,right,y,top]){
   calls=0;
   instance.exports.state.value=2;
   instance.exports.data.value=8192;
   view.setUint32(8192,16384+56,true);
   view.setUint32(16384,3,true); // Suspended sector-call continuation
   // Actual Asyncify save layout from the compiled CheckCollision body.
   for(const [offset,value]of [[0,2048],[4,x],[8,x],[20,0],[24,65520],[28,y],[40,top],[44,right],[48,0]])view.setInt32(16388+offset,value,true);
   const result=instance.exports.check(2048);
   assert.equal(instance.exports.state.value,0,'Rewind must complete before cleanup');
   return {result,calls};
  }
 };
}

for(const variant of ['client','client_asyncify','client_asyncify_ios']){
 const fallback=variant!=='client';
 const original=fs.readFileSync(new URL('../public/b/42d7f764c922/'+variant+'.wasm',import.meta.url));
 const before=await harness(original,fallback),after=await harness(guardCollisionBounds(original,{fallback}),fallback);
 for(const [box,expected]of [[[0,1,1,0],1],[[0,50,50,0],4],[[0,6350,6350,0],16384],[[-4000,10050,-3950,10000],4]]){
  assert.deepEqual(after.normal(box),before.normal(box));
  assert.equal(after.normal(box).calls,expected);
 }
 assert.equal(after.normal([0,6400,6400,0]).calls,0);
 if(fallback){
  assert.throws(()=>before.resume([60,2147483647,60,61]),/Unbounded collision scan/,'Original continuation bypasses the entry guard');
  for(const bounds of [[60,2147483647,60,61],[60,61,60,2147483647],[-2147483648,60,60,61],[60,61,-2147483648,61],[62,61,60,61]]){
   assert.deepEqual(after.resume(bounds),{result:0,calls:1},'Reject invalid remaining bounds after completing the suspended leaf');
  }
  assert.deepEqual(after.resume([60,61,60,61]),{result:0,calls:4},'Valid resumed scans retain every remaining sector');
 }
 console.log('PASS: real '+variant+' collision body preserves valid scans'+(fallback?' and bounds resumed scans after rewind.':'.'));
}
