import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const store=new Map();
function context(path='/'){
 const handlers={},timers=[];
 const scope=vm.createContext({URL,URLSearchParams,Date,JSON,WebAssembly,
  localStorage:{getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)},
  document:{readyState:'complete',hidden:false,querySelector:selector=>selector.includes('denisamp-version')?{content:'test-release'}:null,querySelectorAll:()=>[],addEventListener:(type,handler)=>{handlers[type]=handler;}},
  location:{href:'https://game.example'+path,pathname:path.split('?')[0]},
  performance:{getEntriesByType:()=>[{type:'reload'}]},navigator:{userAgent:'Test iPhone',platform:'iPhone',maxTouchPoints:5},
  screen:{width:390,height:844},devicePixelRatio:3,matchMedia:()=>({matches:true}),
  addEventListener:(type,handler)=>{handlers[type]=handler;},setInterval:fn=>timers.push(fn)
 });
 for(const file of ['graphics-settings.js','diagnostics.js'])vm.runInContext(fs.readFileSync(new URL('../public/'+file,import.meta.url),'utf8'),scope);
 return {scope,handlers,timers};
}
const {scope}=context();
scope.deniGraphics.save({quality:'low',resolution:'320000',fps:'60'});
let next=scope.deniGraphics.apply(new URL('https://game.example/game?connect=1.2.3.4:7777&launch=unique'));
assert.equal(next.searchParams.get('mobilequality'),'1');assert.equal(next.searchParams.get('renderpixels'),'320000');assert.equal(next.searchParams.get('fpslimit'),'60');assert.equal(next.searchParams.get('launch'),'unique');
scope.deniGraphics.save({fps:'nonsense'});
next=scope.deniGraphics.apply(next);assert.equal(next.searchParams.has('fpslimit'),false);assert.equal(next.searchParams.has('renderpixels'),false);
scope.deniGraphics.save({runtime:'compatibility',fps:'60'});
next=scope.deniGraphics.apply(next);
assert.equal(next.searchParams.get('asyncify'),'1');
assert.equal(next.searchParams.get('fpslimit'),'60');
assert.equal(scope.deniGraphics.load().runtime,'compatibility');
scope.deniGraphics.save({...scope.deniGraphics.load(),resolution:'320000'});
assert.equal(scope.deniGraphics.load().runtime,'compatibility','Changing graphics must preserve the runtime preference');
scope.deniGraphics.save({runtime:'diagnostic'});
next=scope.deniGraphics.apply(next);
assert.equal(next.searchParams.get('asyncify'),'1');
assert.equal(next.searchParams.get('enginetrace'),'1');
scope.deniGraphics.save({runtime:'invalid'});
next=scope.deniGraphics.apply(next);
assert.equal(next.searchParams.has('asyncify'),false,'Automatic must restore normal runtime selection');
assert.equal(next.searchParams.has('enginetrace'),false,'Normal launches must disable trace instrumentation');
const game=context('/game?connect=1.2.3.4:7777&nick=Private_Name&password=secret&fpslimit=30&launch=test');
game.scope.notsaFrames=123;game.scope.notsaMemory={buffer:{byteLength:256*1048576}};
game.timers[0]();game.handlers.error({message:'Engine test failure https://game.example/game?password=secret'});
const report=game.scope.deniDiagnostics.report();
assert.ok(report.includes('Engine test failure'));assert.ok(report.includes('256'));assert.ok(!report.includes('Private_Name'));assert.ok(!report.includes('secret'));
const afterRestart=context();assert.ok(afterRestart.scope.deniDiagnostics.report().includes('Engine test failure'),'Landing page must retain the previous game report');
console.log('PASS: graphics persistence, launch parameters, automatic reset, and diagnostics retained after restart without private launch fields.');
