// This worker can persist the latest engine entries while the game's thread is blocked.
const DB='denisamp.freeze-traces.v1', STORE='runs';
let db,run=null,pending=false,dirty=false,ring=null;
const opened=new Promise(resolve=>{
  let request;try{request=indexedDB.open(DB,1);}catch{postMessage({type:'storage-error'});resolve();return;}
  request.onupgradeneeded=()=>request.result.createObjectStore(STORE,{keyPath:'id'});
  request.onsuccess=()=>{db=request.result;resolve();};
  request.onerror=()=>{postMessage({type:'storage-error'});resolve();};
});
async function persist(){
  await opened;if(!db||!run||pending||!dirty)return;
  dirty=false;pending=true;
  const transaction=db.transaction(STORE,'readwrite'),store=transaction.objectStore(STORE);
  store.put({...run,heartbeatGapMs:run.pulseAt?Date.now()-run.pulseAt:0});
  // Bound retained data across repeated tests.
  const request=store.getAll();request.onsuccess=()=>{
    const older=request.result.sort((a,b)=>b.startedAt-a.startedAt).slice(4);
    for(const item of older)store.delete(item.id);
  };
  transaction.oncomplete=transaction.onerror=transaction.onabort=()=>{pending=false;};
}
onmessage=event=>{
  const message=event.data;
  if(message.type==='configure'){
    run={id:message.id,startedAt:Date.now(),runtime:message.runtime,version:message.version,entries:[],names:message.names,pulseAt:null};dirty=true;
    ring=new Int32Array(message.buffer);run.traceStart=message.traceStart;
  }else if(run&&message.type==='pulse'){
    run.pulseAt=Date.now();run.frames=message.frames;run.visible=message.visible;run.waiting=message.waiting;dirty=true;
  }
};
function snapshot(){
  if(!run||!ring)return;
  const sequence=Atomics.load(ring,0)>>>0;
  if(sequence===run.traceSequence)return;
  const entries=[];
  for(let i=Math.max(0,sequence-128);i<sequence;i++){
    const slot=1+(i%128)*3,generation=i+1;
    if((Atomics.load(ring,slot)>>>0)!==generation)continue;
    const index=Atomics.load(ring,slot+1),at=run.traceStart+(Atomics.load(ring,slot+2)>>>0);
    if((Atomics.load(ring,slot)>>>0)===generation)entries.push({index,at});
  }
  if(entries.length){run.entries=entries;run.traceSequence=sequence;dirty=true;}
}
setInterval(()=>{snapshot();if(run&&run.pulseAt&&Date.now()-run.pulseAt>5000)dirty=true;persist();},500);
postMessage({type:'ready'});
