import {engineTracePlan} from './engine-trace.mjs';

const encode=n=>{const out=[];do{const b=n&127;n>>>=7;out.push(b|(n?128:0));}while(n);return Buffer.from(out);};
const read=(bytes,state)=>{let n=0,k=0,b;do{b=bytes[state.at++];n+=(b&127)*2**k;k+=7;}while(b&128);return n;};

// The multiplayer pack omits CUTSCENE. Reject that bank in GetDataStream,
// before path allocation or CAEDataStream::Initialise can call OpenFile.
// Branch through the existing invalid-track cleanup, including stack restore.
export function skipCutsceneAudio(bytes,{fallback=false}={}){
 const plan=engineTracePlan(bytes,{fallback});
 const entry=Object.entries(plan.allNames).find(([,name])=>name==='CAETrackLoader::GetDataStream(unsigned int)');
 if(!entry)throw Error('Audio track loader missing');
 const needle=Buffer.from('200028020c2001410c6c6a2d0000220620002802084b0d'+(fallback?'01':'00'),'hex');
 // Bank names are null-terminated strings in 16-byte slots at this->m_paStreamNames.
 const pointer=Buffer.from('200028021020064104746a','hex');
 const guard=Buffer.concat([
  pointer,Buffer.from('28000041','hex'),encode(Buffer.from('CUTS').readUInt32LE()),Buffer.from([0x46]),
  pointer,Buffer.from('28000441','hex'),encode(Buffer.from('CENE').readUInt32LE()),Buffer.from([0x46,0x71]),
  pointer,Buffer.from('2d000845710d'+(fallback?'01':'00'),'hex'),
 ]);
 const output=[bytes.subarray(0,8)];let changed=0;
 for(const section of plan.all){
  if(section.id!==10){output.push(bytes.subarray(section.start,section.end));continue;}
  const state={at:section.payload},count=read(bytes,state),parts=[encode(count)];
  for(let i=0;i<count;i++){
   const size=read(bytes,state),end=state.at+size;let body=bytes.subarray(state.at,end);
   if(i+plan.imports===Number(entry[0])){
    const at=body.indexOf(needle);
    if(at<0||body.indexOf(needle,at+1)!==-1)throw Error('Unexpected audio bank validation');
    const stop=at+needle.length;
    body=Buffer.concat([body.subarray(0,stop),guard,body.subarray(stop)]);changed++;
   }
   parts.push(encode(body.length),body);state.at=end;
  }
  const payload=Buffer.concat(parts);output.push(Buffer.from([10]),encode(payload.length),payload);
 }
 if(changed!==1)throw Error('Incomplete cutscene audio guard');
 return Buffer.concat(output);
}
