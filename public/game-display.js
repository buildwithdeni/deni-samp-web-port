// Local display preference, shown alongside the engine's Esc menu.
(() => {
  const preference = 'denisamp.showFps';
  function mount() {
    let enabled = true;
    try { enabled = localStorage.getItem(preference) !== '0'; } catch {}
    const counter = document.createElement('div');
    counter.id = 'local-game-fps';
    counter.textContent = 'FPS —';
    counter.hidden = !enabled;
    counter.setAttribute('aria-label', 'Game frames per second');
    const settings = document.createElement('div');
    settings.id = 'local-display-settings';
    settings.setAttribute('role', 'group');
    settings.setAttribute('aria-label', 'Display settings');
    const label = document.createElement('label');
    const title = document.createElement('span'); title.textContent = 'Show FPS';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox'; checkbox.checked = enabled;
    label.append(title, checkbox); settings.append(label);
    checkbox.addEventListener('change', () => {
      enabled = checkbox.checked; counter.hidden = !enabled;
      try { localStorage.setItem(preference, enabled ? '1' : '0'); } catch {}
    });
    const controls=document.createElement('div');
    controls.innerHTML='<label>FPS limit <select aria-label="FPS limit"><option value="auto">Automatic</option><option value="30">30 FPS</option><option value="60">60 FPS</option><option value="120">120 FPS</option></select></label><label>Graphics <select aria-label="Graphics quality"><option value="auto">Automatic</option><option value="low">Low</option><option value="high">High</option></select></label><label>Resolution <select aria-label="Render resolution"><option value="auto">Automatic</option><option value="160000">Minimum</option><option value="320000">Extra low</option><option value="480000">Low</option><option value="750000">Medium</option><option value="1500000">High</option></select></label><p role="status" aria-live="polite" style="max-width:250px;font-size:13px;margin:6px 0">FPS and resolution apply now. Graphics quality applies next launch.</p><button type="button" data-copy-diagnostics>Copy diagnostics</button><p data-diagnostics-status role="status" aria-live="polite" style="max-width:250px;font-size:13px"></p>';
    const [fps,quality,resolution]=controls.querySelectorAll('select');
    const saved=globalThis.deniGraphics.load();
    fps.value=saved.fps;quality.value=saved.quality;resolution.value=saved.resolution;
    const feedback=controls.querySelector('[role="status"]');
    for(const select of [fps,quality,resolution]) {
      select.style.cssText='font:inherit;min-height:44px;max-width:150px;background:#211d1c;color:white;border:1px solid #79615d;border-radius:4px;padding:6px';
      select.addEventListener('change',()=>{
        const values={...globalThis.deniGraphics.load(),fps:fps.value,quality:quality.value,resolution:resolution.value};
        globalThis.deniGraphics.save(values);
        if(select===fps) {
          const limit=fps.value==='auto'?(globalThis.deniMobileRuntime?.enabled?30:-2):Number(fps.value);
          try {
            if(!globalThis.deniSetFpsLimit?.(limit))throw Error('Engine not ready');
            feedback.textContent='FPS limit applied and saved.';
          }catch{feedback.textContent='Saved. FPS limit applies next launch.';}
        }else if(select===resolution) {
          const size=globalThis.deniGraphics.setResolution(resolution.value);
          feedback.textContent=size?`Resolution set to ${size[0]} × ${size[1]}. Saved for your next game.`:'Saved. Resolution applies when the game starts.';
        }else feedback.textContent='Saved. Graphics quality applies next launch.';
      });
    }
    const copy=controls.querySelector('[data-copy-diagnostics]');
    copy.style.cssText='font:inherit;background:#211d1c;color:white;border:1px solid #79615d;border-radius:4px;padding:10px';
    copy.onclick=()=>globalThis.deniDiagnostics?.copy(controls.querySelector('[data-diagnostics-status]'));
    settings.append(controls);
    settings.style.cssText='background:#111010ed;border:1px solid #534b47;border-radius:8px;padding:12px 18px;max-height:65vh;overflow:auto';
    for (const type of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'click', 'keydown', 'keyup']) {
      settings.addEventListener(type, event => {
        // Let Escape reach the engine so its menu can still close.
        if (event.key !== 'Escape') event.stopPropagation();
      });
    }
    const toggle=document.createElement('button');
    toggle.id='local-display-toggle'; toggle.type='button'; toggle.textContent='Display';
    toggle.setAttribute('aria-controls', settings.id); toggle.setAttribute('aria-expanded','false');
    const close=document.createElement('button'); close.id='local-display-close'; close.type='button'; close.textContent='Close display settings';
    close.style.cssText='font:inherit;min-height:44px;margin-top:8px;background:#211d1c;color:white;border:1px solid #79615d;border-radius:4px;padding:10px';
    function show(open) {
      document.body.classList.toggle('display-settings-open',open);
      toggle.setAttribute('aria-expanded',String(open));
      if(open)resolution.focus();else toggle.focus();
    }
    toggle.addEventListener('click',event=>{event.stopPropagation();show(!document.body.classList.contains('display-settings-open'));});
    for(const type of ['pointerdown','pointerup','touchstart','touchend'])toggle.addEventListener(type,event=>event.stopPropagation());
    close.onclick=()=>show(false);settings.append(close);
    document.body.append(counter, settings, toggle);
    let lastFrames = Number(globalThis.notsaFrames) || 0;
    let lastTime = performance.now();
    setInterval(() => {
      const now = performance.now();
      const frames = Number(globalThis.notsaFrames) || 0;
      const elapsed = now - lastTime;
      const fps = (frames - lastFrames) * 1000 / elapsed;
      counter.textContent = document.hidden || elapsed > 2500 || frames < lastFrames
        ? 'FPS —' : 'FPS ' + Math.max(0, Math.round(fps));
      lastFrames = frames; lastTime = now;
    }, 500);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, {once:true}); else mount();
})();
