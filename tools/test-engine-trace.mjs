import assert from 'node:assert/strict';
import fs from 'node:fs';
import {engineTracePlan,instrumentEngineTrace,TRACE_BASE} from '../engine-trace.mjs';
const leb=n=>{const out=[];do{const b=n&127;n>>>=7;out.push(b|(n?128:0));}while(n);return out;};
const string=s=>[...leb(Buffer.byteLength(s)),...Buffer.from(s)];
const section=(id,bytes)=>[id,...leb(bytes.length),...bytes];
const nameMap=[1,1,...string('CGame::Process()')];
const fixture=Buffer.from([0,97,115,109,1,0,0,0,
 ...section(1,[2,0x60,3,0x7f,0x7f,0x7f,1,0x7f,0x60,0,1,0x7f]),
 ...section(2,[1,...string('env'),...string('emscripten_asm_const_int'),0,0]),
 ...section(3,[1,1]),...section(7,[1,...string('main'),0,1]),
 ...section(10,[1,4,0,0x41,42,0x0b]),
 ...section(0,[...string('name'),1,...leb(nameMap.length),...nameMap])]);
const calls=[];
const patched=instrumentEngineTrace(fixture);
const {instance}=await WebAssembly.instantiate(patched,{env:{emscripten_asm_const_int:(code,signature,args)=>{calls.push([code,signature,args]);return 0;}}});
assert.equal(instance.exports.main(),42,'Instrumentation must preserve the function result');
assert.deepEqual(calls,[[TRACE_BASE+1,0,0]],'Trace must identify the entered function');
assert.deepEqual(engineTracePlan(fixture).names,{'1':'CGame::Process()'});
for(const variant of ['client','client_asyncify','client_asyncify_ios']){
 const bytes=fs.readFileSync(new URL('../public/b/42d7f764c922/'+variant+'.wasm',import.meta.url));
 const original=Buffer.from(bytes),options={fallback:variant!=='client'};
 const plan=engineTracePlan(bytes,options);
 assert.ok(Object.keys(plan.names).length>=20);
 const compiled=await WebAssembly.compile(instrumentEngineTrace(bytes,options));
 const baseline=await WebAssembly.compile(bytes);
 assert.deepEqual(WebAssembly.Module.imports(compiled),WebAssembly.Module.imports(baseline));
 assert.deepEqual(WebAssembly.Module.exports(compiled),WebAssembly.Module.exports(baseline));
 assert.deepEqual(bytes,original,'Original binary must remain unchanged');
}
console.log('PASS: trace function IDs, preserved function behavior, all three instrumented engines compile, unchanged imports/exports and original binaries.');
