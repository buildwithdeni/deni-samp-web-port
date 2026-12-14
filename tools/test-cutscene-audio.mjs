import assert from 'node:assert/strict';
import fs from 'node:fs';
import {engineTracePlan,instrumentEngineTrace} from '../engine-trace.mjs';
import {guardCollisionBounds} from '../collision-bounds.mjs';
import {guardCollisionSteps} from '../collision-steps.mjs';
import {skipCutsceneAudio} from '../cutscene-audio.mjs';

const enc=n=>{const out=[];do{const b=n&127;n>>>=7;out.push(b|(n?128:0));}while(n);return Buffer.from(out);};
const str=s=>Buffer.concat([enc(Buffer.byteLength(s)),Buffer.from(s)]);
const section=(id,b)=>Buffer.concat([Buffer.from([id]),enc(b.length),b]);
const read=(b,s)=>{let n=0,k=0,x;do{x=b[s.at++];n+=(x&127)*2**k;k+=7;}while(x&128);return n;};

// Execute the real loader with the original globals, memory, and cleanup.
// Trap at strlen, the first path-building call after bank validation: reaching
// it proves the loader continued toward opening a file. No filesystem access.
async function harness(bytes,options){
 const plan=engineTracePlan(bytes,options);
 const index=name=>Number(Object.entries(plan.allNames).find(([,n])=>n===name)[0]);
 const out=[bytes.subarray(0,8)];
 for(const s of plan.all){
  if(s.id===7){
   const cursor={at:s.payload},count=read(bytes,cursor);
   out.push(section(7,Buffer.concat([enc(count+2),bytes.subarray(cursor.at,s.end),
    str('test_track'),Buffer.from([0]),enc(index('CAETrackLoader::GetDataStream(unsigned int)')),
    str('test_stack'),Buffer.from([3,0])])));
  }else if(s.id===10){
   const cursor={at:s.payload},count=read(bytes,cursor),parts=[enc(count)];
   for(let i=0;i<count;i++){
    const size=read(bytes,cursor),end=cursor.at+size;
    const body=i+plan.imports===index('strlen')?Buffer.from([0,0,0x0b]):bytes.subarray(cursor.at,end);
    parts.push(enc(body.length),body);cursor.at=end;
   }
   out.push(section(10,Buffer.concat(parts)));
  }else out.push(bytes.subarray(s.start,s.end));
 }
 const module=await WebAssembly.compile(Buffer.concat(out));
 const memory=new WebAssembly.Memory({initial:2048,maximum:16384}),bindings={};
 for(const entry of WebAssembly.Module.imports(module)){
  bindings[entry.module]??={};
  bindings[entry.module][entry.name]=entry.kind==='memory'?memory:()=>assert.fail('No external calls during track rejection');
 }
 const instance=await WebAssembly.instantiate(module,bindings),view=new DataView(memory.buffer);
 const loader=4096,tracks=8192,names=12288;
 view.setUint32(loader+4,1,true);view.setUint32(loader+8,1,true);
 view.setUint32(loader+12,tracks,true);view.setUint32(loader+16,names,true);
 return {
  run(name,track=0,bank=0){
   new Uint8Array(memory.buffer,names,32).fill(0);
   new Uint8Array(memory.buffer,names+bank*16,name.length).set(Buffer.from(name));
   view.setUint8(tracks,bank);
   return instance.exports.test_track(loader,track);
  },
  stack:()=>instance.exports.test_stack.value,
 };
}

for(const variant of ['client','client_asyncify','client_asyncify_ios']){
 const options={fallback:variant!=='client'};
 const original=fs.readFileSync(new URL('../public/b/42d7f764c922/'+variant+'.wasm',import.meta.url));
 const patched=skipCutsceneAudio(original,options);
 const before=await harness(original,options),after=await harness(patched,options);
 assert.throws(()=>before.run('CUTSCENE'),WebAssembly.RuntimeError,'Original tries to build the missing file path');
 const stack=after.stack();
 for(let i=0;i<10000;i++)assert.equal(after.run('CUTSCENE',0,i%2),0);
 assert.equal(after.stack(),stack,'Rejected requests restore the native stack');
 for(const name of ['AMBIENCE','BEATS','CH','CUTSCENEX','CUTSCEN','XUTSCENE','CUTSXENE']){
  assert.throws(()=>before.run(name),WebAssembly.RuntimeError);
  assert.throws(()=>after.run(name),WebAssembly.RuntimeError,'Other bank names retain the path-building behavior');
 }
 assert.equal(after.run('CUTSCENE',1),0,'Existing invalid track rejection still works');
 const combined=skipCutsceneAudio(guardCollisionSteps(guardCollisionBounds(original,options),options),options);
 for(const output of [combined,instrumentEngineTrace(combined,options)]){
  const module=await WebAssembly.compile(output),baseline=await WebAssembly.compile(original);
  assert.deepEqual(WebAssembly.Module.imports(module),WebAssembly.Module.imports(baseline));
  assert.deepEqual(WebAssembly.Module.exports(module),WebAssembly.Module.exports(baseline));
 }
 console.log('PASS: '+variant+' skips 10,000 CUTSCENE requests before path building, restores the stack, preserves other banks, and compiles with collision guards and tracing.');
}
