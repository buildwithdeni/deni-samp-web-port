import assert from 'node:assert/strict';
import fs from 'node:fs';
import {guardCollisionBounds} from '../collision-bounds.mjs';
import {instrumentEngineTrace} from '../engine-trace.mjs';
const enc=n=>{const out=[];do{const b=n&127;n>>>=7;out.push(b|(n?128:0));}while(n);return out;};
const str=s=>[...enc(Buffer.byteLength(s)),...Buffer.from(s)];
const section=(id,bytes)=>[id,...enc(bytes.length),...bytes];
// Exercise the exact local indices, guard insertion anchors and branch depths
// from both native loop bodies. Invalid rectangles must never enter the scan.
for(const fallback of [false,true]){
 const rules=fallback?[
  {name:'CPhysical::CheckCollision()',bounds:[2,9,6,8],anchor:[0x22,9,0x4a,0x22,1,0x0d,1]},
  {name:'byn$fpcast-emu$CPhysical::ProcessShift()',bounds:[24,26,18,20],anchor:[0x22,26,0x4a,0x22,16,0x0d,1]}
 ]:[
  {name:'CPhysical::CheckCollision()',bounds:[2,7,4,6],anchor:[0x22,7,0x4a,0x0d,0]},
  {name:'byn$fpcast-emu$CPhysical::ProcessShift()',bounds:[22,24,20,19],anchor:[0x22,24,0x4a,0x0d,0]}
 ];
 const bodies=rules.map(rule=>{
  const resumeDepth=rule.bounds[0]===2?4:3;
  // Model the normal-state block after the suspended leaf call. Parameter 30
  // skips entry validation to model rewind; real CheckCollision continuation
  // execution is also covered by test-collision-resume.mjs.
  const resume=fallback?[
   ...Array.from({length:resumeDepth},()=>[0x02,0x40]).flat(),
   0x41,0,0x21,rule.bounds[0]===2?4:21,0x0b,0x23,16,0x45,0x04,0x40,0x0b,
   ...Array(resumeDepth-1).fill(0x0b)
  ]:[];
  const code=[0,0x02,0x40,...(fallback?[0x20,30,0x45,0x04,0x40]:[]),0x20,rule.bounds[0],0x20,rule.bounds[1],...rule.anchor,...(fallback?[0x0b]:[]),...resume,0x41,1,0x21,31,0x0b,0x20,31,0x0b];
  return [...enc(code.length),...code];
 });
 const map=[2,...rules.flatMap((rule,index)=>[index+1,...str(rule.name)])];
 const fixture=Buffer.from([0,97,115,109,1,0,0,0,
  ...section(1,[2,0x60,3,0x7f,0x7f,0x7f,1,0x7f,0x60,32,...Array(32).fill(0x7f),1,0x7f]),
  ...section(2,[1,...str(fallback?'a':'env'),...str(fallback?'c':'emscripten_asm_const_int'),0,0]),
  ...section(3,[2,1,1]),
  ...section(6,[17,...Array.from({length:17},()=>[0x7f,1,0x41,1,0x0b]).flat()]),
  ...section(7,[3,...str('check'),0,1,...str('shift'),0,2,...str('state'),3,16]),
  ...section(10,[2,...bodies.flat()]),...section(0,[...str('name'),1,...enc(map.length),...map])]);
 const imports=fallback?{a:{c:()=>0}}:{env:{emscripten_asm_const_int:()=>0}};
 const original=(await WebAssembly.instantiate(fixture,imports)).instance;
 const patched=(await WebAssembly.instantiate(guardCollisionBounds(fixture,{fallback}),imports)).instance;
 for(const [index,rule]of rules.entries()){
  const name=index?'shift':'check';
  const args=values=>{const out=Array(32).fill(0);rule.bounds.forEach((local,i)=>out[local]=values[i]);return out;};
  for(const bounds of [[60,61,60,61],[-20,-18,200,202],[0,127,0,127]])assert.equal(patched.exports[name](...args(bounds)),1,'Preserve valid sector ranges');
  for(const bounds of [[-2147483648,60,60,61],[60,61,-2147483648,60],[0,128,0,1],[-1000000000,1000000000,0,1],[0,1,0,1000000],[-2147483648,-2147483648,0,1]]){
   assert.equal(original.exports[name](...args(bounds)),1,'Original accepts pathological extents');
   assert.equal(patched.exports[name](...args(bounds)),0,'Guard must reject pathological extents');
  }
  if(fallback){
   original.exports.state.value=patched.exports.state.value=0;
   const resumed=values=>{const out=args(values);out[30]=1;out[index?16:1]=values[0];return out;};
   for(const bounds of [[60,61,60,61],[-20,-18,200,202],[0,127,0,127]])assert.equal(patched.exports[name](...resumed(bounds)),1,'Preserve valid resumed ranges');
   for(const bounds of [[60,2147483647,60,61],[60,61,60,2147483647],[-2147483648,60,60,61],[60,61,-2147483648,61],[62,61,60,61]]){
    assert.equal(original.exports[name](...resumed(bounds)),1,'Original continuation bypasses entry validation');
    assert.equal(patched.exports[name](...resumed(bounds)),0,'Resume guard must use the cleanup branch in both callers');
   }
   original.exports.state.value=patched.exports.state.value=1;
  }
 }
}
for(const variant of ['client','client_asyncify','client_asyncify_ios']){
 const original=fs.readFileSync(new URL('../public/b/42d7f764c922/'+variant+'.wasm',import.meta.url)),options={fallback:variant!=='client'};
 const patched=guardCollisionBounds(original,options);
 const before=await WebAssembly.compile(original),after=await WebAssembly.compile(patched);
 assert.deepEqual(WebAssembly.Module.imports(after),WebAssembly.Module.imports(before));
 assert.deepEqual(WebAssembly.Module.exports(after),WebAssembly.Module.exports(before));
 await WebAssembly.compile(instrumentEngineTrace(patched,options));
}
console.log('PASS: normal and out-of-map sector ranges preserved; overflow and oversized scans rejected in both loops and runtimes; all three engines compile with and without tracing.');
