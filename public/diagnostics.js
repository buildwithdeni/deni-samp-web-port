(() => {
  const key='denisamp.diagnostics.v1', maxRuns=4;
  const version=document.querySelector('meta[name="denisamp-version"]')?.content || 'unknown';
  let runs=[];try{const data=JSON.parse(localStorage.getItem(key)||'[]');if(Array.isArray(data))runs=data.slice(-maxRuns);}catch{}
  const inGame=location.pathname==='/game';
  const run=inGame?{started:new Date().toISOString(),version,events:[],samples:[]}:null;
  if(run)runs.push(run);runs=runs.slice(-maxRuns);
  function persist(){try{localStorage.setItem(key,JSON.stringify(runs));}catch{}}
  const clean=value=>String(value).replace(/https?:\/\/[^\s)]+/g,text=>text.split('?')[0]).slice(0,700);
  function event(type,detail){if(!run)return;run.events.push({at:new Date().toISOString(),type,detail:clean(detail??'')});run.events=run.events.slice(-25);persist();}
  function sample(){
    if(!run)return;
    if(globalThis.deniRuntimeVariant)run.runtime=globalThis.deniRuntimeVariant;
    const memory=globalThis.notsaMemory?.buffer?.byteLength, gpu=globalThis.notsaGpu;
    run.samples.push({at:new Date().toISOString(),frames:Number(globalThis.notsaFrames)||0,visible:!document.hidden,
      stage:globalThis.notsaStage??null,wasmMB:memory?Math.round(memory/1048576):null,
      memoryMaxMB:globalThis.notsaMemoryMaxMB??null,
      jsHeapMB:performance.memory?Math.round(performance.memory.usedJSHeapSize/1048576):null,
      chunkCacheMB:globalThis.notsaChunkCache?Math.round(globalThis.notsaChunkCache.bytes/1048576):null,
      gpuMB:gpu?{textures:Math.round(gpu.textureBytes/1048576),buffers:Math.round(gpu.bufferBytes/1048576)}:null,
      waiting:clean(globalThis.notsaWait?.what||''),graphicsLoss:!!globalThis.notsaGlLost});
    run.samples=run.samples.slice(-12);persist();
  }
  const allowed=['mobilequality','lowmem','fpslimit','memmax','autoscale','renderpixels','scale','asyncify','ioscompat','enginetrace','dl'];
  if(run){
    const params=new URLSearchParams(location.search);
    run.settings=Object.fromEntries(allowed.filter(name=>params.has(name)).map(name=>[name,params.get(name)]));
    run.runtime=globalThis.deniMobileRuntime?.ios?'asyncify-ios-compiler-compatibility-v1':typeof WebAssembly.Suspending==='function'?'jspi':'asyncify';
    run.navigation=performance.getEntriesByType('navigation')[0]?.type??'unknown';
    run.launch=params.get('launch')||null;
    event('page-start');sample();
    setInterval(sample,10000);
    addEventListener('error',error=>event('error',error.message));
    addEventListener('unhandledrejection',error=>event('rejection',error.reason?.message||error.reason));
    addEventListener('pagehide',()=>{sample();event('pagehide');});
    addEventListener('pageshow',e=>event('pageshow',e.persisted?'restored':'fresh'));
    document.addEventListener('visibilitychange',()=>{sample();event('visibility',document.visibilityState);});
    document.addEventListener('webglcontextlost',()=>{sample();event('graphics-context-lost');},true);
  }
  function report(){
    sample();
    try{const stored=JSON.parse(localStorage.getItem(key)||'[]');if(Array.isArray(stored))runs=stored.slice(-maxRuns);}catch{}
    return 'DeniSAMP diagnostic report\n'+JSON.stringify({reportVersion:1,copied:new Date().toISOString(),appVersion:version,
      userAgent:navigator.userAgent,platform:navigator.platform,touchPoints:navigator.maxTouchPoints,
      screen:{width:screen.width,height:screen.height,pixelRatio:devicePixelRatio},
      standalone:matchMedia('(display-mode: standalone)').matches||navigator.standalone===true,
      deviceMemoryGB:navigator.deviceMemory??null,hardwareConcurrency:navigator.hardwareConcurrency??null,
      renderer:globalThis.notsaGpuRenderer??null,capabilities:{jspi:typeof WebAssembly.Suspending==='function',webgl2:typeof WebGL2RenderingContext!=='undefined'},
      savedGraphics:globalThis.deniGraphics?.load(),runs,freezeTraces,
      note:'iOS may terminate a page without an error event. Missing metrics are unavailable browser data. No nickname, password, chat, or full game URL is collected.'},null,2);
  }
  let freezeTraces=[];
  const traceReady=new Promise(resolve=>{
    if(typeof indexedDB==='undefined'){resolve();return;}
    let request;try{request=indexedDB.open('denisamp.freeze-traces.v1',1);}catch{resolve();return;}
    request.onupgradeneeded=()=>request.result.createObjectStore('runs',{keyPath:'id'});
    request.onerror=()=>resolve();request.onblocked=()=>resolve();
    request.onsuccess=()=>{
      const db=request.result,transaction=db.transaction('runs','readonly'),read=transaction.objectStore('runs').getAll();
      read.onsuccess=()=>{freezeTraces=read.result.sort((a,b)=>b.startedAt-a.startedAt).slice(0,4);};
      transaction.oncomplete=transaction.onerror=()=>{db.close();resolve();};
    };
  });
  async function copy(status){
    await traceReady;
    const text=report();
    try{await navigator.clipboard.writeText(text);if(status)status.textContent='Diagnostics copied. Paste them into this chat.';}
    catch{
      const area=document.createElement('textarea');area.value=text;area.readOnly=true;area.setAttribute('aria-label','Diagnostic report');
      area.style.cssText='display:block;width:100%;height:180px;font:12px monospace';
      (status?.parentElement||document.body).append(area);area.select();
      let copied=false;try{copied=document.execCommand('copy');}catch{}
      if(copied)area.remove();
      if(status)status.textContent=copied?'Diagnostics copied. Paste them into this chat.':'Select and copy the report below.';
    }
  }
  globalThis.deniDiagnostics={report,copy};
  function mount(){for(const button of document.querySelectorAll('[data-copy-diagnostics]')){
    if(button.onclick)continue;
    button.onclick=()=>copy(button.parentElement.querySelector('[data-diagnostics-status]'));
  }}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
})();
