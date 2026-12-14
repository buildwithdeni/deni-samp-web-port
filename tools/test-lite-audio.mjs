import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const html=fs.readFileSync(new URL('../public/game.html',import.meta.url),'utf8');
const start=html.indexOf('function Ba('),end=html.indexOf('const _n=',start);
assert.ok(start>0&&end>start);
const source=html.slice(start,end);
const raw=new Uint8Array([11,22,33,44]);
const index={segments:[[0,2,0,0],[2,8,2,0],[10,2,0,2]]};
const context=vm.createContext({Map,Promise,Object,Math,Uint8Array,JSON,TextDecoder,
 ee:{createFile:()=>({stream_ops:{}})},
 zt:async url=>url.endsWith('index.json')?new TextEncoder().encode(JSON.stringify(index)):raw,
 ue:'/pack',Tn:0,_:()=>{},Ae:null,En:()=>{},kn:()=>assert.fail('Silent bank must not request Ogg decoding')});
vm.runInContext(source,context);
const file=context.Ba('/audio/SFX','SPC_GA','speech',12,{dir:'silent'});
await file.lazyPrefetch(0,12);
const target=new Uint8Array(16).fill(99);
const read=file.stream_ops.read(null,target,2,12,0);
assert.equal(read,12);
assert.deepEqual(Array.from(target),[99,99,11,22,0,0,0,0,0,0,0,0,33,44,99,99]);
const partial=new Uint8Array(4).fill(99);
assert.equal(file.stream_ops.read(null,partial,0,4,6),4);
assert.deepEqual(Array.from(partial),[0,0,0,0]);
assert.equal(file.usedBytes,12);
console.log('PASS: silent speech segments retain raw bank headers, return zero PCM on full/partial reads, keep virtual sizes and never request Ogg decoding.');
