// Apply before the engine reads its launch parameters. Explicit settings win.
(() => {
  const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.maxTouchPoints > 1 && /Macintosh/i.test(navigator.userAgent));
  const enabled = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.maxTouchPoints > 1 && /Macintosh/i.test(navigator.userAgent));
  if (!enabled) return;
  const recoveryKey = 'denisamp.mobile.graphicsRecovery';
  let recovering = false;
  try { recovering = sessionStorage.getItem(recoveryKey) === '1'; } catch {}
  const url = new URL(location.href);
  const defaults = {lowmem: '1', mobilequality: '1', fpslimit: '30'};
  if (ios) Object.assign(defaults, {memmax: '384', autoscale: '0'});
  for (const [key, value] of Object.entries(defaults)) {
    if (!url.searchParams.has(key)) url.searchParams.set(key, value);
  }
  if (url.href !== location.href) history.replaceState(history.state, '', url.href);
  globalThis.deniMobileRuntime = {
    enabled,
    ios,
    initialMemoryMB: ios ? 128 : 256,
    chunkCacheMB: ios ? 24 : 48,
    pixelBudget: ios ? (recovering ? 320000 : 480000) : recovering ? 480000 : 750000,
    recordGraphicsLoss() {
      try { sessionStorage.setItem(recoveryKey, '1'); } catch {}
    }
  };
})();
