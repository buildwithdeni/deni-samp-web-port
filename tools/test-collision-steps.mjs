import assert from 'node:assert/strict';
import fs from 'node:fs';
import {engineTracePlan,instrumentEngineTrace} from '../engine-trace.mjs';
import {guardCollisionBounds} from '../collision-bounds.mjs';
import {guardCollisionSteps} from '../collision-steps.mjs';

const enc=n=>{const out=[];do{const b=n&127;n>>>=7;out.push(b|(n?128:0));}while(n);return out;};
const str=s=>[...enc(Buffer.byteLength(s)),...Buffer.from(s)];
const section=(id,b)=>[id,...enc(b.length),...b];
const read=(b,s)=>{let n=0,k=0,x;do{x=b[s.at++];n+=(x&127)*2**k;k+=7;}while(x&128);return n;};
function nativeBody(bytes,plan,name){
 const index=Number(Object.entries(plan.allNames).find(([,n])=>n===name)[0]);
 const state={at:plan.all.find(s=>s.id===10).payload},count=read(bytes,state);
 for(let i=0;i<count;i++){const size=read(bytes,state);if(i+plan.imports===index)return bytes.subarray(state.at,state.at+size);state.at+=size;}
 throw Error('Missing native body');
}

async function nativePedSteps(bytes,fallback){
 const plan=engineTracePlan(bytes,{fallback});
 const body=nativeBody(bytes,plan,'byn$fpcast-emu$CPed::SpecialEntityCalcCollisionSteps(bool&, bool&)');
 const types=plan.all.find(s=>s.id===1);
 const fixture=Buffer.from([0,97,115,109,1,0,0,0,...bytes.subarray(types.start,types.end),
  ...section(3,[1,0]),...section(5,[1,0,...enc(512)]),
  ...section(7,[2,...str('steps'),0,0,...str('memory'),2,0]),
  ...section(10,[1,...enc(body.length),...body])]);
 const {instance}=await WebAssembly.instantiate(fixture);
 const view=new DataView(instance.exports.memory.buffer);
 view.setUint32(15772328,8192,true);view.setFloat32(8192,1,true);
 view.setFloat32(2048+68,52,true);
 return Number(instance.exports.steps(2048n,...Array(15).fill(0n)));
}

// Extract and execute the actual compiled loop backedge, not a JS translation.
// Stub the physics work; an iteration ceiling makes the old hang testable.
async function loopHarness(bytes,fallback){
 const plan=engineTracePlan(bytes,{fallback});
 const body=nativeBody(bytes,plan,'CPhysical::ProcessCollision()');
 const counter=fallback?2:3;
 const anchors=fallback?['2006200241016a220241ff01714b','2006200241016a22024b200241ff014971']:['200341016a220341ff0171200649','200341016a2203200649200341ff014971'];
 const start=anchors.map(hex=>Buffer.from(hex,'hex')).find(needle=>body.includes(needle));
 assert.ok(start,'Native step loop anchor');
 const stop=Buffer.from(fallback?'22040d01':'0d00','hex');
 const at=body.indexOf(start),end=body.indexOf(stop,at);
 assert.ok(at>=0&&end>at,'Unique native backedge');
 assert.equal(body.indexOf(start,at+1),-1);
 const predicate=body.subarray(at,end);
 const code=[0,0x20,0,0x21,counter,
  0x20,6,0x41,2,0x4f,0x04,0x40, // only counts >= 2 enter the native loop
  0x03,0x40,0x10,0,...predicate,0x0d,0,0x0b,0x0b,0x20,counter,0x0b];
 const fixture=Buffer.from([0,97,115,109,1,0,0,0,
  ...section(1,[2,0x60,0,0,0x60,7,...Array(7).fill(0x7f),1,0x7f]),
  ...section(2,[1,...str('test'),...str('step'),0,0]),...section(3,[1,1]),
  ...section(7,[1,...str('run'),0,1]),...section(10,[1,...enc(code.length),...code])]);
 let calls;
 const {instance}=await WebAssembly.instantiate(fixture,{test:{step:()=>{if(++calls>1024)throw Error('Collision counter wrapped');}}});
 return (steps,cursor=1)=>{calls=0;const args=Array(7).fill(0);args[0]=cursor;args[6]=steps;const result=instance.exports.run(...args);return {result,calls};};
}

for(const variant of ['client','client_asyncify','client_asyncify_ios']){
 const fallback=variant!=='client';
 const bytes=fs.readFileSync(new URL('../public/b/42d7f764c922/'+variant+'.wasm',import.meta.url));
 const patched=guardCollisionSteps(bytes,{fallback});
 const before=await loopHarness(bytes,fallback),after=await loopHarness(patched,fallback);
 const produced=await nativePedSteps(bytes,fallback);
 assert.equal(produced,260,'The real ped callback can produce more than 255 steps');
 assert.throws(()=>before(produced),/counter wrapped/);
 assert.deepEqual(after(produced),{result:255,calls:254});
 for(let steps=0;steps<=255;steps++)assert.deepEqual(after(steps),before(steps),'Preserve step count '+steps);
 for(const steps of [256,257,65535,2147483647,4294967295]){
  assert.throws(()=>before(steps),/counter wrapped/);
  assert.deepEqual(after(steps),{result:255,calls:254});
 }
 for(const cursor of [2,127,254])assert.deepEqual(after(255,cursor),before(255,cursor),'Preserve resumed counter');
 for(const cursor of [254,255,256,4294967295])assert.ok(after(256,cursor).calls<=256,'Bound restored overflowing counters, including one unsigned increment wrap');
 const combined=guardCollisionSteps(guardCollisionBounds(bytes,{fallback}),{fallback});
 for(const output of [combined,instrumentEngineTrace(combined,{fallback})]){
  const module=await WebAssembly.compile(output),original=await WebAssembly.compile(bytes);
  assert.deepEqual(WebAssembly.Module.imports(module),WebAssembly.Module.imports(original));
  assert.deepEqual(WebAssembly.Module.exports(module),WebAssembly.Module.exports(original));
 }
 console.log('PASS: '+variant+' preserves all 0–255 step counts, terminates overflowing counts, and compiles with bounds guards and tracing.');
}
