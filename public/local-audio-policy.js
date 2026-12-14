// Optional server audio-plugin transport is unsupported by the local launcher.
// Opt in for diagnostics with /game?...&audioRelay=1. Game audio is unaffected.
(() => {
  const enabled = new URLSearchParams(location.search).get('audioRelay') === '1';
  globalThis.deniAudioPolicy = {
    enabled,
    blockRelay(value) {
      if (enabled) return false;
      try { return new URL(value, location.href).searchParams.get('proto') === 'tcp'; }
      catch { return false; }
    },
    quietLine(value) {
      if (enabled) return false;
      return /^\[audio\] (?:Server did not authenticate, reconnecting|Disconnected from server|Connecting to .+ \(attempt \d+\)\.\.\.)$/.test(String(value));
    }
  };
})();
