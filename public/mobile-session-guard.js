// Pause a restarted iPhone session before importing/compiling the engine again.
(() => {
  const runtime = globalThis.deniMobileRuntime;
  if (!runtime?.ios) return;
  const url = new URL(location.href);
  if (!url.searchParams.get('connect')) return;
  const launch = url.searchParams.get('launch') || [url.pathname, url.searchParams.get('connect'), url.searchParams.get('nick')].join('|');
  const key = 'denisamp.mobile.lastSession';
  let previous = null;
  try { previous = JSON.parse(sessionStorage.getItem(key) || 'null'); } catch {}
  const restarted = previous?.launch === launch && Date.now() - previous.at < 120000;
  function record() {
    try { sessionStorage.setItem(key, JSON.stringify({launch, at: Date.now()})); } catch {}
  }
  if (restarted) {
    runtime.recordGraphicsLoss();
    runtime.pixelBudget = 320000;
    if (globalThis.deniGraphics) globalThis.deniGraphics.pixelBudget = 320000;
    // The module reads parameters only after the player chooses to continue.
    url.searchParams.set('memmax', '320');
    history.replaceState(history.state, '', url.href);
    runtime.ready = new Promise(resolve => {
      function mount() {
        const panel = document.createElement('div');
        panel.id = 'mobile-restart-recovery';
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-modal', 'true');
        panel.setAttribute('aria-labelledby', 'mobile-restart-title');
        panel.style.cssText = 'position:fixed;inset:0;z-index:10000;display:grid;place-content:center;padding:28px;background:#111010;color:#f0eadc;font:17px/1.5 Arial,sans-serif';
        panel.innerHTML = '<h2 id="mobile-restart-title">The game restarted</h2><p style="max-width:460px">Your last game session reopened unexpectedly. This can happen when the phone runs low on memory. Automatic rejoining is paused.</p><button type="button" style="padding:14px;background:#d52b35;color:white;border:0;font:inherit">Try reduced settings</button><a href="/" style="color:#f0eadc;margin-top:20px">Back to launcher</a>';
        panel.querySelector('button').onclick = () => { record(); panel.remove(); resolve(); };
        document.body.append(panel);
        panel.querySelector('button').focus();
      }
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, {once:true}); else mount();
    });
  } else record();
  // Preserve a small marker so a browser process restart can be detected.
  setInterval(() => { if (!restarted || globalThis.notsaFrames > 0) record(); }, 10000);
})();
