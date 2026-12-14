// Optional diagnostic instrumentation: preserve imports, exports and function indices.
export const TRACE_BASE=0x60000000;
const stage=/^(?:byn\$fpcast-emu\$)?(?:CGame::Process\(|CWorld::Process\(|CWorld::ProcessPeds|CPhysical::Process(?:Collision|Shift|Control)|CAutomobile::ProcessControl|CVehicle::ProcessControl|CBike::ProcessControl|CPed::ProcessControl|CStreaming::Update|CPopulation::Update\(|CTheScripts::Process\(|CRenderer::RenderEverything|CRenderer::RenderFading|CEntryExitManager::Update|CAnimManager::UpdateAnimations|CGameLogic::Update)/;
function uint(bytes,state){let value=0,shift=0;for(let n=0;n<5;n++){const b=bytes[state.at++];if(b===undefined)throw Error('Truncated WASM');value+=(b&127)*2**shift;if(!(b&128))return value;shift+=7;}throw Error('Invalid WASM integer');}
function string(bytes,state){const n=uint(bytes,state),start=state.at;state.at+=n;return bytes.toString('utf8',start,state.at);}
function encode(value,signed=false){const out=[];do{let b=value&127;value=Math.floor(value/128);const more=signed?(value!==0||!!(b&64)):value!==0;out.push(b|(more?128:0));if(!more)break;}while(true);return Buffer.from(out);}
function sections(bytes){const result=[];const state={at:8};while(state.at<bytes.length){const start=state.at,id=bytes[state.at++],size=uint(bytes,state),payload=state.at,end=payload+size;if(end>bytes.length)throw Error('Invalid WASM section');result.push({id,start,payload,end});state.at=end;}return result;}
export function engineTracePlan(bytes,{fallback=false}={}){
  const all=sections(bytes),names={},selected={};let imports=0,traceImport=-1;
  for(const section of all){const state={at:section.payload};
    if(section.id===2){const count=uint(bytes,state);for(let i=0;i<count;i++){
      const module=string(bytes,state),name=string(bytes,state),kind=bytes[state.at++];
      if(kind===0){uint(bytes,state);if((!fallback&&module==='env'&&name==='emscripten_asm_const_int')||(fallback&&module==='a'&&name==='c'))traceImport=imports;imports++;}
      else if(kind===1||kind===2){if(kind===1)state.at++;const flags=uint(bytes,state);uint(bytes,state);if(flags&1)uint(bytes,state);}
      else if(kind===3)state.at+=2;
      else if(kind===4){state.at++;uint(bytes,state);}
      else throw Error('Unsupported WASM import');
    }}
    if(section.id===0&&string(bytes,state)==='name')while(state.at<section.end){const kind=bytes[state.at++],size=uint(bytes,state),stop=state.at+size;if(kind===1){const count=uint(bytes,state);for(let i=0;i<count;i++){const index=uint(bytes,state);names[index]=string(bytes,state);}}state.at=stop;}
  }
  if(traceImport<0)throw Error('Engine trace import missing');
  for(const [index,name]of Object.entries(names))if(Number(index)>=imports&&stage.test(name))selected[index]=name;
  if(!Object.keys(selected).length)throw Error('Engine trace stages missing');
  return {all,imports,traceImport,names:selected,allNames:names};
}
export function instrumentEngineTrace(bytes,options){
  const plan=engineTracePlan(bytes,options),out=[bytes.subarray(0,8)];
  for(const section of plan.all){
    if(section.id!==10){out.push(bytes.subarray(section.start,section.end));continue;}
    const state={at:section.payload},count=uint(bytes,state),parts=[encode(count)];
    for(let i=0;i<count;i++){
      const length=uint(bytes,state),start=state.at,end=start+length,index=plan.imports+i;let body=bytes.subarray(start,end);
      if(plan.names[index]){
        const locals={at:start},groups=uint(bytes,locals);for(let j=0;j<groups;j++){uint(bytes,locals);locals.at++;}
        // Imported JS handles this reserved code before reading signature/argument pointers.
        const marker=Buffer.concat([Buffer.from([0x41]),encode(TRACE_BASE+index,true),Buffer.from([0x41,0,0x41,0,0x10]),encode(plan.traceImport),Buffer.from([0x1a])]);
        body=Buffer.concat([bytes.subarray(start,locals.at),marker,bytes.subarray(locals.at,end)]);
      }
      parts.push(encode(body.length),body);state.at=end;
    }
    const payload=Buffer.concat(parts);out.push(Buffer.from([10]),encode(payload.length),payload);
  }
  return Buffer.concat(out);
}
