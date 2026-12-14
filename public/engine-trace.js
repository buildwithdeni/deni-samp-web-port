(() => {
  const params=new URLSearchParams(location.search);
  if(params.get('enginetrace')!=='1')return;
  const version=document.querySelector('meta[name="denisamp-version"]')?.content||'unknown';
  if(typeof SharedArrayBuffer==='undefined')throw Error('Diagnostic mode requires an isolated browser page.');
  const ring=new Int32Array(new SharedArrayBuffer((1+128*3)*4));
  const traceStart=Date.now();
  let worker;
  try{worker=new Worker('/cdn/engine-trace-worker.js?v='+encodeURIComponent(version));}
  catch(error){throw Error('Could not start freeze diagnostics: '+error.message);}
  const ready=new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error('Freeze diagnostics worker did not start.')),5000);
    worker.onmessage=event=>{
      if(event.data.type==='ready'){clearTimeout(timeout);resolve();}
      if(event.data.type==='storage-error')console.warn('Freeze trace storage is unavailable.');
    };
    worker.onerror=()=>{clearTimeout(timeout);reject(Error('Freeze diagnostics worker failed.'));};
  });
  // A blocked engine cannot run this timer; the worker records the heartbeat gap.
  let timer;
  globalThis.deniEngineTrace={
    async prepare(runtime,imports){
      await ready;
      const response=await fetch('/api/engine-trace-map?variant='+encodeURIComponent(runtime));
      if(!response.ok)throw Error('Could not load engine trace names.');
      const {names}=await response.json();
      const binding=imports.env?.emscripten_asm_const_int?imports.env:imports.a;
      const key=binding===imports.env?'emscripten_asm_const_int':'c';
      const original=binding?.[key];if(typeof original!=='function')throw Error('Engine trace binding missing.');
      worker.postMessage({type:'configure',id:params.get('launch')||String(Date.now()),runtime,version,names,buffer:ring.buffer,traceStart});
      binding[key]=(code,signature,args)=>{
        if(code>=0x60000000&&code<0x60100000){
          const sequence=(Atomics.load(ring,0)>>>0)+1,slot=1+((sequence-1)%128)*3;
          Atomics.store(ring,slot,0);
          Atomics.store(ring,slot+1,code-0x60000000);
          Atomics.store(ring,slot+2,Date.now()-traceStart);
          Atomics.store(ring,slot,sequence);
          Atomics.store(ring,0,sequence);
          return 0;
        }
        return original(code,signature,args);
      };
      timer=setInterval(()=>worker.postMessage({type:'pulse',frames:Number(globalThis.notsaFrames)||0,visible:!document.hidden,waiting:String(globalThis.notsaWait?.what||'').slice(0,300)}),1000);
    }
  };
  addEventListener('pagehide',()=>{clearInterval(timer);});
})();
