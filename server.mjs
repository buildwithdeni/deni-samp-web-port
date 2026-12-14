import http from 'node:http';
import dgram from 'node:dgram';
import net from 'node:net';
import crypto from 'node:crypto';
import { resolveLaunch } from './launch-config.mjs';
import { engineTracePlan, instrumentEngineTrace } from './engine-trace.mjs';
import { guardCollisionSteps } from './collision-steps.mjs';
import { guardCollisionBounds } from './collision-bounds.mjs';
import { skipCutsceneAudio } from './cutscene-audio.mjs';
import { createArtworkHandler } from './artwork-proxy.mjs';
import { isPublicIPv4 } from './network-policy.mjs';
import { createRelaySessions } from './relay-session.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const root=path.dirname(fileURLToPath(import.meta.url));
// Render supplies the commit automatically. Local runs use a content fingerprint.
function runtimeFingerprint(directory) {
  const hash=crypto.createHash('sha256');
  function visit(folder) {
    for(const entry of fs.readdirSync(folder,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))) {
      if(['.git','node_modules','cache','packs','fonts'].includes(entry.name))continue;
      const file=path.join(folder,entry.name);
      if(entry.isDirectory())visit(file);
      else if(/\.(mjs|js|html|css|json|wasm)$/.test(entry.name)){hash.update(path.relative(directory,file));hash.update(fs.readFileSync(file));}
    }
  }
  visit(directory);return hash.digest('hex').slice(0,20);
}
const appVersion=process.env.RENDER_GIT_COMMIT||runtimeFingerprint(root);
const production=process.env.NODE_ENV==='production';
const port=Number(process.env.PORT||4182);
const legacyPort=process.env.LEGACY_RELAY_PORT?Number(process.env.LEGACY_RELAY_PORT):production?null:8102;
const configuredOrigin=process.env.PUBLIC_ORIGIN||process.env.RENDER_EXTERNAL_URL;
const assetBase=process.env.ASSET_BASE_URL?new URL(process.env.ASSET_BASE_URL):null;
const gamePack=process.env.GAME_PACK_ID||'denisamp-lite-v2';
if(!/^[a-zA-Z0-9_-]{1,80}$/.test(gamePack))throw Error('Invalid GAME_PACK_ID.');
if(assetBase&&assetBase.protocol!=='https:')throw Error('ASSET_BASE_URL must use HTTPS.');
const sessionSecret=process.env.SESSION_SECRET||crypto.randomBytes(32);
const sessions=createRelaySessions(sessionSecret);
const allowed=new Set((process.env.ALLOWED_SERVERS||'').split(',').map(s=>s.trim()).filter(Boolean));
const log=(...args)=>console.log(new Date().toISOString(),...args);
const headers={'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp','Cache-Control':'no-cache'};
const mime=file=>({'.wasm':'application/wasm','.js':'text/javascript','.css':'text/css','.json':'application/json','.woff2':'font/woff2','.woff':'font/woff','.ogg':'audio/ogg','.gz':'application/gzip','.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.html':'text/html'}[path.extname(file)]??'application/octet-stream');
const artwork=createArtworkHandler(path.join(root,'cache/artwork'),log,{publicOnly:production});
const origins=req=>configuredOrigin?new URL(configuredOrigin):new URL('http://'+(req.headers.host||'127.0.0.1:'+port));
function permitted(host,serverPort){return (!production||isPublicIPv4(host))&&(!allowed.size||allowed.has(host+':'+serverPort));}
const launchRates=new Map();
setInterval(()=>{
  const now=Date.now();
  for (const [key, rate] of launchRates) if (now-rate.at>60000) launchRates.delete(key);
},60000).unref();
const peer=req=>production&&process.env.RENDER?String(req.headers['x-forwarded-for']||req.socket.remoteAddress).split(',')[0].trim():req.socket.remoteAddress;
const web=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/api/engine-trace-map'){
    const variant=url.searchParams.get('variant');
    if(!['client','client_asyncify','client_asyncify_ios'].includes(variant)){res.writeHead(400,headers);res.end();return;}
    const bytes=fs.readFileSync(path.join(root,'public/b/42d7f764c922',variant+'.wasm'));
    const {names}=engineTracePlan(bytes,{fallback:variant!=='client'});
    res.writeHead(200,{...headers,'Content-Type':'application/json'});res.end(JSON.stringify({names}));return;
  }
  if(url.pathname==='/api/version'){res.writeHead(200,{...headers,'Cache-Control':'no-store','Content-Type':'application/json'});res.end(JSON.stringify({version:appVersion}));return;}
  if(url.pathname==='/healthz'){res.writeHead(200,{...headers,'Content-Type':'application/json'});res.end(JSON.stringify({status:'ok',assetsConfigured:!!assetBase}));return;}
  if(url.pathname==='/artwork'){await artwork(req,res);return;}
  if(url.pathname==='/api/launch'&&req.method==='POST'){
    try {
      const origin=origins(req);
      if(production&&req.headers.origin&&req.headers.origin!==origin.origin){res.writeHead(403,headers);res.end();return;}
      const ip=peer(req),now=Date.now();let rate=launchRates.get(ip);
      if(!rate||now-rate.at>60000){rate={at:now,count:0};launchRates.set(ip,rate);}
      if(++rate.count>30){res.writeHead(429,headers);res.end('Too many launch attempts. Try again in a minute.');return;}
      let body='';for await(const chunk of req){body+=chunk;if(body.length>2048)throw Error('Launch request too large.');}
      const input=JSON.parse(body);
      const relay=new URL(origin);relay.protocol=origin.protocol==='https:'?'wss:':'ws:';
      if(legacyPort){relay.port=String(legacyPort);relay.pathname='/';}else relay.pathname='/relay';
      const launch=await resolveLaunch(input.server,input.nick,input.version,legacyPort?relay.origin:relay.href,{permitted});
      if(!permitted(launch.address,launch.port))throw Error('This server is not enabled on this hosted launcher.');
      const responseHeaders={...headers,'Content-Type':'application/json'};
      if(production)responseHeaders['Set-Cookie']='denisamp_relay='+sessions.issue(launch.address,launch.port)+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=900'+(origin.protocol==='https:'?'; Secure':'');
      res.writeHead(200,responseHeaders);res.end(JSON.stringify(launch));
    }catch(error){if(!res.headersSent){res.writeHead(400,{...headers,'Content-Type':'application/json'});res.end(JSON.stringify({error:error.message}));}}
    return;
  }
  if(url.pathname==='/diagnostics'&&req.method==='POST'){
    let body='';req.on('data',chunk=>{if(body.length<4000)body+=chunk;});
    req.on('end',()=>{if(!production)log('client',body.slice(0,2000));res.writeHead(204,headers);res.end();});return;
  }
  if(url.pathname.startsWith('/cdn/')){
    const relative=url.pathname.slice(5),local=path.resolve(root,'public',relative);
    if(!local.startsWith(path.join(root,'public')+path.sep)){res.writeHead(403,headers);res.end();return;}
    // Large assets go directly to R2; compiled client responses remain local for destination selection.
    if(assetBase&&(relative.startsWith('packs/')||relative.startsWith('fonts/'))){
      const target=new URL(relative,assetBase.href.replace(/\/?$/,'/'));target.search=url.search;
      res.writeHead(302,{...headers,Location:target.href});res.end();return;
    }
    if(fs.existsSync(local)&&fs.statSync(local).isFile()){
      if(['b/42d7f764c922/client.wasm','b/42d7f764c922/client_asyncify.wasm','b/42d7f764c922/client_asyncify_ios.wasm'].includes(relative)&&url.searchParams.has('server')){
        const selected=url.searchParams.get('server'),parts=selected.split(':');
        if(!net.isIPv4(parts[0])||!/^\d+$/.test(parts[1]??'')||Number(parts[1])<1||Number(parts[1])>65535||!permitted(parts[0],Number(parts[1]))){res.writeHead(400,headers);res.end();return;}
        const bytes=fs.readFileSync(local),destination=Buffer.from(relative.includes('/client_asyncify')?'31.59.58.187:7777,31.59.58.187:8888':'51.254.178.238:7777,               '),offset=bytes.indexOf(destination);
        if(offset<0||bytes.indexOf(destination,offset+1)!==-1){res.writeHead(500,headers);res.end('Unexpected client destination field');return;}
        bytes.write((selected+',').padEnd(35,' '),offset,35,'ascii');const options={fallback:relative.includes('/client_asyncify')},guarded=skipCutsceneAudio(guardCollisionSteps(guardCollisionBounds(bytes,options),options),options);const output=url.searchParams.get('trace')==='1'?instrumentEngineTrace(guarded,options):guarded;res.writeHead(200,{...headers,'Content-Type':'application/wasm'});res.end(output);return;
      }
      res.writeHead(200,{...headers,'Content-Type':mime(local),'Content-Length':fs.statSync(local).size});
      const stream=fs.createReadStream(local);stream.on('error',()=>res.destroy());stream.pipe(res);return;
    }
    res.writeHead(404,{...headers,'Content-Type':'text/plain'});res.end('Local asset not found.');return;
  }
  if(url.pathname==='/favicon.ico'){res.writeHead(204,headers);res.end();return;}
  if(!['/','/game'].includes(url.pathname)){res.writeHead(404,headers);res.end();return;}
  res.writeHead(200,{...headers,'Cache-Control':'no-store','Content-Type':'text/html'});res.end(fs.readFileSync(path.join(root,'public',url.pathname==='/game'?'game.html':'index.html'),'utf8').replaceAll('__DENISAMP_BUILD__',appVersion).replace('name="notsa-pack" content="8a599136b02864c0"','name="notsa-pack" content="'+gamePack+'"'));
});
const wss=new WebSocketServer({noServer:true,maxPayload:65507,perMessageDeflate:false});
function upgrade(req,socket,head,legacy=false){
  const url=new URL(req.url,'http://localhost'),target={host:url.searchParams.get('host'),port:Number(url.searchParams.get('port'))};
  const reject=code=>{socket.end('HTTP/1.1 '+code+' Forbidden\r\nConnection: close\r\n\r\n');};
  if(!legacy&&url.pathname!=='/relay'){reject(404);return;}
  if(!net.isIPv4(target.host)||!Number.isInteger(target.port)||target.port<1||target.port>65535||!permitted(target.host,target.port)){reject(403);return;}
  if(production){
    const token=String(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('denisamp_relay='))?.slice(15);
    if(req.headers.origin!==origins(req).origin||!sessions.verify(token,target.host,target.port)){reject(403);return;}
    if(url.searchParams.has('proto')&&url.searchParams.get('proto')!=='udp'){reject(403);return;}
    const ip=peer(req);if([...wss.clients].filter(c=>c.peer===ip).length>=3||wss.clients.size>=32){reject(429);return;}
  }
  wss.handleUpgrade(req,socket,head,ws=>{ws.peer=peer(req);wss.emit('connection',ws,req);});
}
web.on('upgrade',(req,socket,head)=>upgrade(req,socket,head));
web.listen(port,'0.0.0.0',()=>log('DeniSAMP HTTP/relay ready',port));
if(legacyPort){const relayHttp=http.createServer(artwork);relayHttp.on('upgrade',(req,socket,head)=>upgrade(req,socket,head,true));relayHttp.listen(legacyPort,'0.0.0.0',()=>log('local relay ready',legacyPort));}
wss.on('connection',(ws,req)=>{
  const params=new URL(req.url,'http://localhost').searchParams,target={host:params.get('host'),port:Number(params.get('port'))};
  log('relay opened',target.host,target.port);
  if(params.get('proto')==='tcp'){
    const tcp=net.createConnection(target),queued=[];let ready=false;
    tcp.on('connect',()=>{ready=true;for(const item of queued)tcp.write(item);queued.length=0;});
    ws.on('message',data=>{if(ready)tcp.write(data);else if(queued.length<32)queued.push(data);else ws.close(1009);});
    tcp.on('data',data=>{if(ws.readyState===1)ws.send(data);});tcp.on('error',()=>ws.close(1011));tcp.on('close',()=>{if(ws.readyState===1)ws.close();});ws.on('close',()=>tcp.destroy());ws.on('error',()=>tcp.destroy());return;
  }
  const openedAt=Date.now();
  const udp=dgram.createSocket('udp4');let closed=false,sent=0,received=0,at=openedAt,bytes=0,packets=0;
  udp.on('message',(data,info)=>{if(info.address!==target.host||info.port!==target.port||ws.readyState!==1)return;received++;if(ws.bufferedAmount>2*1024*1024){ws.close(1008,'Connection too slow');return;}ws.send(data);});
  udp.on('error',error=>{log('relay UDP error',{host:target.host,port:target.port,code:error.code});ws.close(1011,'UDP relay error');});
  ws.on('message',(data,binary)=>{
    if(!binary||closed)return;
    if(Date.now()-at>1000){at=Date.now();bytes=0;packets=0;}bytes+=data.length;packets++;
    if(production&&(bytes>2*1024*1024||packets>1000)){ws.close(1008,'Relay rate limit');return;}
    sent++;udp.send(data,target.port,target.host,error=>{if(error&&ws.readyState===1)ws.close(1011);});
  });
  ws.on('close',(code,reason)=>{if(closed)return;closed=true;try{udp.close();}catch{}log('relay closed',{host:target.host,port:target.port,code,reason:reason.toString().slice(0,123),durationMs:Date.now()-openedAt,sent,received});});ws.on('error',error=>{log('relay WebSocket error',{host:target.host,port:target.port,code:error.code});});
});
const heartbeat=setInterval(()=>{for(const ws of wss.clients){if(ws.alive===false){log('relay heartbeat timeout');ws.terminate();continue;}ws.alive=false;ws.ping();}},30000);heartbeat.unref();
wss.on('connection',ws=>{ws.alive=true;ws.on('pong',()=>{ws.alive=true;});});
