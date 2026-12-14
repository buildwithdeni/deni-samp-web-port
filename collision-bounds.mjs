import {engineTracePlan} from './engine-trace.mjs';
// At 50 units/sector this allows scans wider than the entire normal world.
// Reject malformed extents before either collision loop can scan billions of cells.
export const MAX_COLLISION_SECTOR_SPAN=127;
const enc=value=>{const out=[];do{const b=value&127;value>>>=7;out.push(b|(value?128:0));}while(value);return Buffer.from(out);};
const read=(bytes,state)=>{let n=0,shift=0,b;do{b=bytes[state.at++];n+=(b&127)*2**shift;shift+=7;}while(b&128);return n;};
function guard([left,right,bottom,top],depth){
 const get=index=>[0x20,...enc(index)];
 const result=[];
 // C++ float-to-int overflow/nonfinite conversion produces INT_MIN in this build.
 for(const [i,index]of [left,right,bottom,top].entries()){
  result.push(...get(index),0x41,0x80,0x80,0x80,0x80,0x78,0x46);
  if(i)result.push(0x72);
 }
 for(const [start,end]of [[left,right],[bottom,top]])result.push(...get(end),...get(start),0x6b,0x41,0xff,0x00,0x4b,0x72);
 result.push(0x0d,...enc(depth));
 return Buffer.from(result);
}
export function guardCollisionBounds(bytes,{fallback=false}={}){
 const plan=engineTracePlan(bytes,{fallback});
 const rules=fallback?[
  {name:'CPhysical::CheckCollision()',needle:'22094a22010d01',locals:[2,9,6,8],depth:1,resume:{needle:'21040b2310450440',locals:[1,9,6,8],depth:4}},
  {name:'byn$fpcast-emu$CPhysical::ProcessShift()',needle:'221a4a22100d01',locals:[24,26,18,20],depth:1,resume:{needle:'21150b2310450440',locals:[16,26,18,20],depth:3}}
 ]:[
  {name:'CPhysical::CheckCollision()',needle:'22074a0d00',locals:[2,7,4,6],depth:0},
  {name:'byn$fpcast-emu$CPhysical::ProcessShift()',needle:'22184a0d00',locals:[22,24,20,19],depth:0}
 ];
 const replacements=new Map();
 for(const rule of rules){const found=Object.entries(plan.allNames).find(([,name])=>name===rule.name);if(!found)throw Error('Collision guard function missing: '+rule.name);replacements.set(Number(found[0]),rule);}
 const output=[bytes.subarray(0,8)];let changed=0;
 for(const section of plan.all){
  if(section.id!==10){output.push(bytes.subarray(section.start,section.end));continue;}
  const state={at:section.payload},count=read(bytes,state),parts=[enc(count)];
  for(let i=0;i<count;i++){
   const size=read(bytes,state),end=state.at+size;let body=bytes.subarray(state.at,end);const rule=replacements.get(i+plan.imports);
   if(rule){
    for(const site of [rule,...(rule.resume?[rule.resume]:[])]){
     const needle=Buffer.from(site.needle,'hex'),at=body.indexOf(needle);
     if(at<0||body.indexOf(needle,at+1)!==-1)throw Error('Unexpected collision loop: '+rule.name);
     // Asyncify rewind skips the initial bounds calculation. Recheck the
     // remaining rectangle after the suspended sector call, inside its
     // normal-state block, so unwind/rewind can finish before taking cleanup.
     const insert=at+needle.length;
     body=Buffer.concat([body.subarray(0,insert),guard(site.locals,site.depth),body.subarray(insert)]);
    }
    changed++;
   }
   parts.push(enc(body.length),body);state.at=end;
  }
  const payload=Buffer.concat(parts);output.push(Buffer.from([10]),enc(payload.length),payload);
 }
 if(changed!==2)throw Error('Incomplete collision bounds guard');
 return Buffer.concat(output);
}
