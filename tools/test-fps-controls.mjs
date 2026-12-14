import assert from 'node:assert/strict';
import fs from 'node:fs';
const folder=new URL('../public/b/42d7f764c922/',import.meta.url);
const records=JSON.parse(fs.readFileSync(new URL('fps-control-export.json',folder),'utf8'));
for(const record of [...records,{...records.find(row=>row.file==='client_asyncify.wasm'),file:'client_asyncify_ios.wasm'}]){
  const module=await WebAssembly.compile(fs.readFileSync(new URL(record.file,folder)));
  const imports=WebAssembly.Module.imports(module);
  const save=imports.filter(entry=>entry.kind==='function')[record.save_function_index];
  const memory=new WebAssembly.Memory({initial:2048,maximum:16384});
  const bindings={};let saved;
  for(const entry of imports){
    bindings[entry.module]??={};
    bindings[entry.module][entry.name]=entry.kind==='memory'?memory:(...args)=>{
      if(entry.module===save.module&&entry.name===save.name){
        const bytes=new Uint8Array(memory.buffer);let end=args[0];while(bytes[end])end++;
        saved=new TextDecoder().decode(bytes.subarray(args[0],end));
      }
      return 0;
    };
  }
  const instance=await WebAssembly.instantiate(module,bindings);
  for(const fps of [30,60,120]){
    assert.equal(instance.exports.denisamp_set_fps(fps),1);
    assert.equal(saved,String(fps));
  }
  saved=null;
  assert.equal(instance.exports.denisamp_set_fps(5),0);
  assert.equal(saved,null,'Invalid limits must not be saved');
  console.log('PASS: native FPS changes and persistence in '+record.file);
}
