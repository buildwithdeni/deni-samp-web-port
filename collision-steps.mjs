import {engineTracePlan} from './engine-trace.mjs';

const encode=n=>{const out=[];do{const b=n&127;n>>>=7;out.push(b|(n?128:0));}while(n);return Buffer.from(out);};
const read=(bytes,state)=>{let n=0,k=0,b;do{b=bytes[state.at++];n+=(b&127)*2**k;k+=7;}while(b&128);return n;};

// ProcessCollision compares an 8-bit retry counter with a 32-bit virtual
// CalcCollisionSteps result. Counts >= 256 can never terminate that loop.
// Keep the existing substeps, but stop before the counter can wrap. Check at
// the backedge as well as fresh entry so Asyncify continuations are covered.
export function guardCollisionSteps(bytes,{fallback=false}={}){
 const plan=engineTracePlan(bytes,{fallback});
 const entry=Object.entries(plan.allNames).find(([,name])=>name==='CPhysical::ProcessCollision()');
 if(!entry)throw Error('Collision step function missing');
 const needle=Buffer.from(fallback?'2006200241016a220241ff01714b':'200341016a220341ff0171200649','hex');
 const replacement=Buffer.from(fallback?
  '2006200241016a22024b200241ff014971':
  '200341016a2203200649200341ff014971','hex');
 const output=[bytes.subarray(0,8)];let changed=0;
 for(const section of plan.all){
  if(section.id!==10){output.push(bytes.subarray(section.start,section.end));continue;}
  const state={at:section.payload},count=read(bytes,state),parts=[encode(count)];
  for(let i=0;i<count;i++){
   const size=read(bytes,state),end=state.at+size;let body=bytes.subarray(state.at,end);
   if(i+plan.imports===Number(entry[0])){
    const at=body.indexOf(needle);
    if(at<0||body.indexOf(needle,at+1)!==-1)throw Error('Unexpected collision step loop');
    body=Buffer.concat([body.subarray(0,at),replacement,body.subarray(at+needle.length)]);changed++;
   }
   parts.push(encode(body.length),body);state.at=end;
  }
  const payload=Buffer.concat(parts);output.push(Buffer.from([10]),encode(payload.length),payload);
 }
 if(changed!==1)throw Error('Incomplete collision step guard');
 return Buffer.concat(output);
}
