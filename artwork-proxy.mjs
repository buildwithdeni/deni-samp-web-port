import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { publicAddress } from './network-policy.mjs';

const LIMIT=64*1024*1024;
export function artworkUrl(value) {
  const url=new URL(value);
  if(!['http:','https:'].includes(url.protocol)||!url.hostname||url.username||url.password||!/\.(dff|txd)$/i.test(url.pathname))throw Error('Unsupported artwork URL');
  if(url.hostname==='static.valrisegaming.com'&&url.pathname.startsWith('/SAMP-RP/game/models/'))url.protocol='http:';
  return url;
}
export function createArtworkHandler(cacheDir,log=console.log,{publicOnly=false,maxDownloads=8}={}) {
  fs.mkdirSync(cacheDir,{recursive:true});
  const pending=new Map(),queue=[];let active=0;
  async function acquire(){if(active<maxDownloads){active++;return;}if(queue.length>=128)throw Error('Artwork queue is full.');await new Promise(resolve=>queue.push(resolve));}
  function release(){const next=queue.shift();if(next)next();else active--;}
  async function obtain(url,maximum){
    const address=publicOnly?await publicAddress(url.hostname):null;
    const file=path.join(cacheDir,crypto.createHash('sha256').update(url.href).digest('hex'));
    if(fs.existsSync(file)){if(fs.statSync(file).size>maximum)throw Error('Artwork exceeds requested size limit');return file;}
    let flight=pending.get(file);
    if(!flight){
      flight=(async()=>{
        await acquire();const temp=file+'.'+crypto.randomUUID()+'.tmp';
        try {
          await new Promise((resolve,reject)=>{
            const options={headers:{'User-Agent':'DeniSAMP-artwork-proxy'}};
            if(address)options.lookup=(_host,opts,done)=>opts?.all?done(null,[{address,family:4}]):done(null,address,4);
            const request=(url.protocol==='https:'?https:http).get(url,options,response=>{
              if(response.statusCode!==200){response.resume();reject(Error('Upstream HTTP '+response.statusCode));return;}
              if(Number(response.headers['content-length'])>LIMIT){response.destroy();reject(Error('Artwork too large'));return;}
              let size=0;
              const limiter=new Transform({transform(chunk,_encoding,done){size+=chunk.length;done(size>LIMIT?Error('Artwork too large'):null,chunk);}});
              pipeline(response,limiter,fs.createWriteStream(temp,{flags:'wx'})).then(()=>{
                if(!response.complete||size===0)throw Error('Incomplete artwork response');
                fs.renameSync(temp,file);log('artwork cached',url.pathname,size);resolve();
              }).catch(reject);
            });
            request.setTimeout(25000,()=>request.destroy(Error('Artwork download timed out')));request.on('error',reject);
          });
          return file;
        } finally {fs.rmSync(temp,{force:true});release();}
      })();
      pending.set(file,flight);flight.finally(()=>pending.delete(file)).catch(()=>{});
    }
    const result=await flight;if(fs.statSync(result).size>maximum)throw Error('Artwork exceeds requested size limit');return result;
  }
  return async(req,res)=>{
    const url=new URL(req.url,'http://localhost');
    const headers={'Cross-Origin-Resource-Policy':'cross-origin'};
    const origin=req.headers.origin;if(origin)headers['Access-Control-Allow-Origin']=origin;
    headers.Vary='Origin';
    if(url.pathname!=='/artwork'){res.writeHead(404,headers);res.end();return;}
    if(req.method!=='GET'){res.writeHead(405,headers);res.end();return;}
    let source;try{source=artworkUrl(url.searchParams.get('url')??'');}catch{res.writeHead(400,headers);res.end('Unsupported artwork URL');return;}
    const requested=Number(url.searchParams.get('max'));const maximum=Number.isFinite(requested)&&requested>0?Math.min(requested,LIMIT):LIMIT;
    try {
      const file=await obtain(source,maximum);if(res.destroyed)return;
      res.writeHead(200,{...headers,'Content-Type':'application/octet-stream','Content-Length':fs.statSync(file).size});
      const stream=fs.createReadStream(file);stream.on('error',()=>res.destroy());stream.pipe(res);
    }catch(error){log('artwork failed',source.pathname,error.message);if(!res.headersSent&&!res.destroyed){res.writeHead(502,headers);res.end(error.message);}}
  };
}
