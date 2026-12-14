import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
let worker;
const messages=[];
class FakeWorker{
 constructor(){worker=this;}
 postMessage(message){messages.push(message);}
}
const scope=vm.createContext({URLSearchParams,SharedArrayBuffer,Int32Array,Atomics,Date,Number,String,Worker:FakeWorker,
 location:{search:'?enginetrace=1&launch=stress-test'},document:{querySelector:()=>({content:'test'}),hidden:false},
 setTimeout:()=>1,clearTimeout:()=>{},setInterval:()=>1,clearInterval:()=>{},addEventListener:()=>{},
 fetch:async()=>({ok:true,json:async()=>({names:{4475:'CPhysical::ProcessCollisionSectorList(int, int)'}})})});
vm.runInContext(fs.readFileSync(new URL('../public/engine-trace.js',import.meta.url),'utf8'),scope);
worker.onmessage({data:{type:'ready'}});
const imports={env:{emscripten_asm_const_int:()=>17}};
await scope.deniEngineTrace.prepare('client',imports);
for(let i=0;i<1000000;i++)imports.env.emscripten_asm_const_int(0x60000000+4475,0,0);
assert.equal(messages.length,1,'A million native calls must not create a worker-message queue');
assert.equal(messages[0].buffer.byteLength,1540,'Trace storage must have fixed size');
assert.equal(imports.env.emscripten_asm_const_int(2,0,0),17,'Keep original import behavior');
const ring=new Int32Array(messages[0].buffer);
assert.equal(Atomics.load(ring,0),1000000);
const stored=[];
const traceWorker=vm.createContext({Int32Array,Atomics,Date,setInterval:()=>1,postMessage:()=>{},indexedDB:{open:()=>({})}});
vm.runInContext(fs.readFileSync(new URL('../public/engine-trace-worker.js',import.meta.url),'utf8'),traceWorker);
traceWorker.onmessage({data:messages[0]});traceWorker.snapshot();
const result=vm.runInContext('JSON.parse(JSON.stringify(run))',traceWorker);
assert.equal(result.entries.length,128);
assert.equal(result.traceSequence,1000000);
assert.ok(result.entries.every(entry=>entry.index===4475));
console.log('PASS: one million engine entries use fixed shared storage, no per-entry worker messages, and a consistent 128-entry worker snapshot.');
