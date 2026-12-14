import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import WebSocket from 'ws';
import { isPublicIPv4, publicAddress } from '../network-policy.mjs';
import { createRelaySessions } from '../relay-session.mjs';
import { resolveLaunch } from '../launch-config.mjs';

// WTLS DNS rotates multiple IPv4 addresses; the enabled one need not be first.
const wtlsAddresses = ['54.36.85.9', '178.32.234.17', '54.36.85.12'];
const wtlsPolicy = {
  permitted: (address, port) => address === '178.32.234.17' && port === 7777,
  lookup: async (host, options) => {
    assert.equal(host, 's3.gta-multiplayer.cz');
    assert.deepEqual(options, { family: 4, all: true });
    return wtlsAddresses.map(address => ({ address, family: 4 }));
  }
};
const wtlsLaunch = await resolveLaunch('s3.gta-multiplayer.cz:7777', 'Hosting_Test', '037', 'wss://launcher.example/relay', wtlsPolicy);
assert.equal(wtlsLaunch.address, '178.32.234.17');
assert.equal(new URL(wtlsLaunch.url, 'https://launcher.example').searchParams.get('connect'), '178.32.234.17:7777');
const unrestricted = { permitted: () => true, lookup: async () => [{ address: '54.36.85.9', family: 4 }] };
const anyPublicLaunch = await resolveLaunch('s3.gta-multiplayer.cz:7778', 'Hosting_Test', '037', undefined, unrestricted);
assert.equal(anyPublicLaunch.address, '54.36.85.9');
assert.equal(anyPublicLaunch.port, 7778);
await assert.rejects(resolveLaunch('s3.gta-multiplayer.cz:7778', 'Hosting_Test', '037', undefined, wtlsPolicy), /optional server allowlist/);
await assert.rejects(resolveLaunch('s3.gta-multiplayer.cz:7777', 'Hosting_Test', '037', undefined, {
  ...wtlsPolicy, lookup: async () => { throw Error('DNS unavailable'); }
}), /Could not resolve/);

for(const address of ['127.0.0.1','10.0.0.1','172.16.0.1','192.168.1.1','169.254.169.254','100.64.0.1','224.0.0.1','::1']) assert.equal(isPublicIPv4(address),false,address);
assert.equal(isPublicIPv4('51.254.178.238'),true);
await assert.rejects(publicAddress('127.0.0.1'));
const sessions=createRelaySessions('test-only');
const token=sessions.issue('51.254.178.238',7777,1000);
assert.ok(sessions.verify(token,'51.254.178.238',7777,1001));
assert.ok(!sessions.verify(token,'51.254.178.238',7778,1001));
assert.ok(!sessions.verify(token+'x','51.254.178.238',7777,1001));
assert.ok(!sessions.verify(token,'51.254.178.238',7777,901001));

const port=19482,origin=`http://127.0.0.1:${port}`;
const server=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,NODE_ENV:'production',PORT:String(port),PUBLIC_ORIGIN:origin,LEGACY_RELAY_PORT:'',ASSET_BASE_URL:'https://assets.example.com/',ALLOWED_SERVERS:'',SESSION_SECRET:'test-only',GAME_PACK_ID:'test-lite-pack'},stdio:['ignore','pipe','pipe']});
let logs='';server.stdout.on('data',b=>logs+=b);server.stderr.on('data',b=>logs+=b);
async function rejectedSocket(path,headers={}) {
  return new Promise((resolve,reject)=>{
    const ws=new WebSocket(`ws://127.0.0.1:${port}${path}`,{headers,handshakeTimeout:3000});
    ws.on('unexpected-response',(_req,res)=>{res.resume();ws.terminate();resolve(res.statusCode);});
    ws.on('open',()=>{ws.close();reject(Error('Unexpected accepted relay'));});
    ws.on('error',()=>{});
  });
}
try {
  let ready=false;
  for(let i=0;i<50;i++){try{const r=await fetch(origin+'/healthz');ready=r.ok;if(ready)break;}catch{}await delay(100);}
  assert.ok(ready,logs);
  const versionResponse=await fetch(origin+'/api/version');
  assert.equal(versionResponse.headers.get('cache-control'),'no-store');
  const {version}=await versionResponse.json();assert.ok(version.length>0);
  for(const page of ['/','/game']) {
    const response=await fetch(origin+page),html=await response.text();
    assert.equal(response.headers.get('cache-control'),'no-store');
    assert.ok(html.includes(`name="denisamp-version" content="${version}"`));
    assert.ok(html.includes(`/cdn/app-updates.js?v=${version}`));
    assert.ok(!html.includes('__DENISAMP_BUILD__'));
    if(page==='/game')assert.ok(html.includes('name="notsa-pack" content="test-lite-pack"'),'Configured asset pack must reach the game loader');
  }
  for(const route of ['/connection-history/','/key-history/','/api/keyboard','/api/launch-activity']) assert.equal((await fetch(origin+route)).status,404,route);
  for(const page of ['/','/game']) { const html=await (await fetch(origin+page)).text(); for(const term of ['keyboard-recorder','roulette-tracker','local-key-history','local-connection-history','gameplay-activity']) assert.ok(!html.includes(term),`${page} should exclude ${term}`); }
  const traceMap=await fetch(origin+'/api/engine-trace-map?variant=client_asyncify');
  assert.equal(traceMap.status,200);assert.ok(Object.keys((await traceMap.json()).names).length>=20);
  assert.equal((await fetch(origin+'/api/engine-trace-map?variant=../../server')).status,400);
  const tracedClient=await fetch(origin+'/cdn/b/42d7f764c922/client_asyncify.wasm?server=51.254.178.238:7777&trace=1');
  assert.equal(tracedClient.status,200);
  const tracedBytes=Buffer.from(await tracedClient.arrayBuffer());
  await WebAssembly.compile(tracedBytes);
  assert.ok(tracedBytes.includes(Buffer.from('51.254.178.238:7777,')),'Trace response must preserve the selected server');
  const launch=async(serverAddress,requestOrigin=origin)=>fetch(origin+'/api/launch',{method:'POST',headers:{'Content-Type':'application/json',Origin:requestOrigin},body:JSON.stringify({server:serverAddress,nick:'Hosting_Test',version:'dl'})});
  assert.equal((await launch('127.0.0.1:7777')).status,400);
  assert.equal((await launch('51.254.178.238:7777','https://unrelated.example')).status,403);
  const response=await launch('51.254.178.238:7777');assert.equal(response.status,200);
  const alternate=await launch('54.36.85.9:7778');assert.equal(alternate.status,200,'Any public IPv4 and port should be accepted without ALLOWED_SERVERS');
  const body=await response.json();assert.equal(new URL(body.url,origin).searchParams.get('relay'),origin.replace('http:','ws:')+'/relay');
  const cookie=response.headers.get('set-cookie').split(';')[0];assert.match(response.headers.get('set-cookie'),/HttpOnly; SameSite=Strict/);
  const route='/relay?host=51.254.178.238&port=7777';
  assert.equal(await rejectedSocket(route,{Origin:origin}),403);
  assert.equal(await rejectedSocket(route,{Origin:'https://unrelated.example',Cookie:cookie}),403);
  assert.equal(await rejectedSocket(route+'&proto=tcp',{Origin:origin,Cookie:cookie}),403);
  assert.equal(await rejectedSocket('/relay?host=127.0.0.1&port=7777',{Origin:origin,Cookie:cookie}),403);
  const ws=new WebSocket(`ws://127.0.0.1:${port}${route}`,{headers:{Origin:origin,Cookie:cookie},handshakeTimeout:3000});
  await once(ws,'open');ws.close();await once(ws,'close'); // No game packets are sent.
  const asset=await fetch(origin+'/cdn/packs/example.bin?v=1',{redirect:'manual'});assert.equal(asset.status,302);assert.equal(asset.headers.get('location'),'https://assets.example.com/packs/example.bin?v=1');
  const artwork=await fetch(origin+'/artwork?url='+encodeURIComponent('http://127.0.0.1/private.txd'));assert.equal(artwork.status,502);
  assert.equal((await fetch(origin+'/cdn/b/42d7f764c922/client.wasm?server=127.0.0.1:7777')).status,400);
  console.log('PASS: public IPv4 destinations on any port, optional allowlist behavior, signed relay authorization, removed history/recording endpoints, origin checks, asset redirects, and private artwork rejection.');
} finally {server.kill();await once(server,'exit');}
