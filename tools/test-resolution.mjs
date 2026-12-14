import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const html=fs.readFileSync(new URL('../public/game.html',import.meta.url),'utf8');
const start=html.indexOf('const[y,p]=(n.get("res")');
const end=html.indexOf('const L=setInterval(',start);
assert.ok(start>0&&end>start);
const engineSizing=html.slice(start,end);
const saved=new Map();
const scope=vm.createContext({URL,URLSearchParams,Math,Number,performance:{},
  location:{href:'https://launcher.example/game'},
  localStorage:{getItem:key=>saved.get(key)??null,setItem:(key,value)=>saved.set(key,value)},
  document:{readyState:'complete',querySelector:()=>null},
  innerWidth:844,innerHeight:390,
  window:{devicePixelRatio:3,addEventListener:()=>{}},
  matchMedia:()=>({matches:true,addEventListener:()=>{}}),
  clearTimeout:()=>{},setTimeout:()=>{},
  deniMobileRuntime:{enabled:true,pixelBudget:480000},
  notsaGameArea:()=>({width:844,height:390}),
  n:new URLSearchParams('autoscale=0'),e:[],_:()=>{}
});
vm.runInContext(fs.readFileSync(new URL('../public/graphics-settings.js',import.meta.url),'utf8'),scope);
vm.runInContext(engineSizing,scope);
for(const value of ['160000','320000','480000','750000','1500000']){
  const size=scope.deniGraphics.setResolution(value);
  assert.ok(size[0]*size[1]<=Number(value),value);
  assert.ok(Math.abs(size[0]/size[1]-844/390)<0.03,'Preserve screen aspect ratio');
  assert.deepEqual(Array.from(scope.notsaResizeRequest),Array.from(size));
}
scope.notsaAutoScale={locked:false};
scope.deniGraphics.setResolution('320000');assert.equal(scope.notsaAutoScale.locked,true);
const automatic=scope.deniGraphics.setResolution('auto');
assert.equal(scope.notsaAutoScale.locked,false);
assert.ok(automatic[0]*automatic[1]<=480000,'Automatic restores device budget');
const previous=scope.notsaResizeRequest;
assert.equal(scope.deniGraphics.setResolution('99999999'),false);
assert.equal(scope.notsaResizeRequest,previous,'Reject invalid budgets');
scope.deniGraphics.save({resolution:'160000'});
const launch=scope.deniGraphics.apply(new URL('https://launcher.example/game'));
assert.equal(launch.searchParams.get('renderpixels'),'160000');
// Existing fixed-resolution links can also switch to an aspect-preserving preset.
const fixed=vm.createContext({...scope,n:new URLSearchParams('res=1280x720&autoscale=0'),e:[]});
vm.runInContext(engineSizing,fixed);
assert.ok(fixed.deniSetRenderResolution(320000)[0]<1280);
console.log('PASS: live engine resize requests, all presets, aspect ratio, automatic device budget, autoscale control, persistence, invalid values and fixed-resolution links.');
