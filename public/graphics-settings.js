(() => {
  const key = 'denisamp.graphics';
  const choices = {quality:['auto','low','high'], resolution:['auto','160000','320000','480000','750000','1500000'], fps:['auto','30','60','120'], runtime:['auto','compatibility','diagnostic']};
  const normalize = value => Object.fromEntries(Object.entries(choices).map(([name, allowed]) => [name, allowed.includes(value?.[name]) ? value[name] : 'auto']));
  function load() { try { return normalize(JSON.parse(localStorage.getItem(key))); } catch { return normalize(null); } }
  function save(value) { const result=normalize(value); try {localStorage.setItem(key,JSON.stringify(result));} catch {} return result; }
  function apply(url, value=load()) {
    const settings=normalize(value);
    for (const name of ['mobilequality','fpslimit','renderpixels','asyncify','enginetrace']) url.searchParams.delete(name);
    if(settings.quality!=='auto')url.searchParams.set('mobilequality',settings.quality==='low'?'1':'0');
    if(settings.resolution!=='auto')url.searchParams.set('renderpixels',settings.resolution);
    if(settings.fps!=='auto')url.searchParams.set('fpslimit',settings.fps);
    if(['compatibility','diagnostic'].includes(settings.runtime))url.searchParams.set('asyncify','1');
    if(settings.runtime==='diagnostic')url.searchParams.set('enginetrace','1');
    return url;
  }
  const url=new URL(location.href);
  const pixels=Number(url.searchParams.get('renderpixels'));
  function setResolution(value) {
    if (!choices.resolution.includes(value)) return false;
    const budget=value==='auto'?undefined:Number(value);
    const result=globalThis.deniSetRenderResolution?.(budget);
    if (!result) return false;
    globalThis.deniGraphics.pixelBudget=budget;
    globalThis.deniGraphics.resolutionChanged=true;
    return result;
  }
  globalThis.deniGraphics={load,save,apply,setResolution,pixelBudget:choices.resolution.includes(String(pixels))?pixels:undefined};
  function mount() {
    const panel=document.querySelector('#graphics-settings');if(!panel)return;
    const fields=Object.keys(choices).map(name=>panel.querySelector(`[name="graphics-${name}"]`));
    function display(settings){fields.forEach((field,index)=>{field.value=settings[Object.keys(choices)[index]];});}
    display(load());
    for(const field of fields)field.addEventListener('change',()=>{
      save(Object.fromEntries(fields.map((input,index)=>[Object.keys(choices)[index],input.value])));
      panel.querySelector('[role="status"]').textContent='Saved. Applies when you launch the game.';
    });
    panel.querySelector('button').onclick=()=>{display(save({}));panel.querySelector('[role="status"]').textContent='Restored automatic settings.';};
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
})();
