(() => {
  const current = document.querySelector('meta[name="denisamp-version"]')?.content;
  if (!current) return;
  const versionKey = 'denisamp.installedVersion';
  let installed = current;
  try {
    installed = localStorage.getItem(versionKey) || current;
    if (!localStorage.getItem(versionKey)) localStorage.setItem(versionKey, current);
  } catch {}
  const css = document.createElement('style');
  css.textContent = `
    #app-update-button{margin:0 0 16px;border:1px solid #79615d;background:#191616ed;color:#f0eadc;padding:9px 14px;font:600 14px Arial,sans-serif;cursor:pointer;border-radius:5px}
    #app-update-dialog{width:min(390px,calc(100vw - 48px));box-sizing:border-box;padding:26px;background:#191616;color:#f0eadc;border:1px solid #79615d;border-radius:12px;font:16px/1.5 Arial,sans-serif;z-index:1003}
    #app-update-dialog::backdrop{background:#000b}#app-update-dialog h2{font:700 24px/1.2 Arial,sans-serif;margin:0 0 12px;letter-spacing:normal;text-transform:none}
    #app-update-dialog p{margin:0 0 22px;color:#c7bdb5}#app-update-dialog .update-actions{display:flex;gap:12px;flex-wrap:wrap}
    #app-update-dialog button{min-height:44px;padding:10px 16px;border:1px solid #79615d;border-radius:5px;background:transparent;color:#f0eadc;font:600 15px Arial,sans-serif;cursor:pointer}
    #app-update-dialog .update-primary{background:#d52b35;border-color:#d52b35;color:white}#app-update-dialog button:disabled{opacity:.6;cursor:wait}
    #app-update-button:focus-visible,#app-update-dialog button:focus-visible{outline:2px solid white;outline-offset:3px}
  `;
  document.head.append(css);
  const landing = document.querySelector('.connect-inner');
  const button = landing ? document.createElement('button') : null;
  if (button) {
    button.id = 'app-update-button'; button.type = 'button'; button.textContent = 'Update';
    landing.prepend(button);
  }
  const dialog = document.createElement('dialog');
  dialog.id = 'app-update-dialog';
  dialog.setAttribute('aria-labelledby', 'app-update-title');
  dialog.innerHTML = '<h2 id="app-update-title">Update available</h2><p role="status"></p><div class="update-actions"><button type="button" class="update-primary">Update now</button><button type="button" class="update-later">Later</button></div>';
  document.body.append(dialog);
  const title = dialog.querySelector('h2'), message = dialog.querySelector('p');
  const apply = dialog.querySelector('.update-primary'), later = dialog.querySelector('.update-later');
  let latest = current, checking = false, lastCheck = -Infinity, dismissed = null;
  function show(available) {
    title.textContent = available ? 'A DeniSAMP update is ready' : 'Refresh DeniSAMP';
    message.textContent = available ? 'Refresh to load the latest improvements.' : 'You have the latest version. You can refresh the app here anytime.';
    if (location.pathname === '/game') message.textContent += ' This ends your current game and returns to the launcher.';
    apply.textContent = available ? 'Update now' : 'Refresh app';
    if (!dialog.open) dialog.showModal();
  }
  later.onclick = () => { dismissed = latest; dialog.close(); };
  dialog.addEventListener('cancel', () => { dismissed = latest; });
  // Keep game controls from receiving taps or keystrokes intended for this UI.
  for (const target of [button, dialog].filter(Boolean)) for (const type of ['click','pointerdown','pointerup','touchstart','touchend','keydown','keyup']) {
    target.addEventListener(type, event => event.stopPropagation());
  }
  apply.onclick = () => {
    apply.disabled = true; apply.textContent = 'Refreshing…';
    try { localStorage.setItem(versionKey, latest); } catch {}
    const destination = new URL(location.pathname === '/game' ? '/' : location.href, location.origin);
    destination.searchParams.set('_update', `${latest}-${Date.now()}`);
    // Reload only the app shell; game data and player preferences stay cached.
    location.replace(destination.href);
  };
  async function check(manual = false) {
    if (checking || (!manual && Date.now() - lastCheck < 15000)) return;
    checking = true; lastCheck = Date.now();
    if (button) { button.disabled = true; button.textContent = 'Checking…'; }
    const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(`/api/version?t=${Date.now()}`, {cache:'no-store',signal:controller.signal});
      if (!response.ok) throw Error('Version check failed');
      const data = await response.json();
      if (typeof data.version !== 'string' || !data.version) throw Error('Missing version');
      latest = data.version;
      const available = latest !== current || latest !== installed;
      if (manual || (available && latest !== dismissed)) show(available);
    } catch {
      if (manual) {
        show(false); title.textContent = 'Couldn’t check for updates';
        message.textContent = 'Check your internet connection and try again. You can also refresh the app now.';
        if (location.pathname === '/game') message.textContent += ' Refreshing ends your current game.';
      }
    } finally {
      clearTimeout(timeout); checking = false;
      if (button) { button.disabled = false; button.textContent = 'Update'; }
    }
  }
  if (button) button.onclick = () => check(true);
  addEventListener('pageshow', () => check());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  check();
})();
