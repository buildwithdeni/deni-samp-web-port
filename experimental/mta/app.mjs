// SPDX-License-Identifier: AGPL-3.0-only
import { EngineAdapter } from './engine-adapter.mjs';
import { Session } from './session.mjs';

const banner = document.createElement('div');
banner.style.cssText = 'position:fixed;bottom:12px;left:12px;z-index:1001;background:#000b;color:white;padding:8px 12px;font:13px monospace;pointer-events:none';
banner.textContent = 'MTA 1.6 local test: loading GTA'; document.body.append(banner);
const canvas = document.createElement('canvas');
canvas.style.cssText = 'position:fixed;inset:0;z-index:1000;pointer-events:none'; document.body.append(canvas);
const context = canvas.getContext('2d');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
try {
  while (!globalThis.mtaExperiment || !globalThis.notsaModule || !(globalThis.notsaFrames > 120)) await delay(100);
  globalThis.mtaExperiment.mta_request_model(7, 2);
  const frame = globalThis.notsaFrames;
  while (globalThis.notsaFrames < frame + 120) await delay(100);
  const engine = new EngineAdapter(globalThis.mtaExperiment, globalThis.notsaModule, globalThis.mtaEngineSourceHash);
  const nickname = new URL(location.href).searchParams.get('nick') || 'BrowserPlayer';
  if (!/^[A-Za-z0-9_]{3,22}$/.test(nickname)) throw Error('Nickname must have 3–22 letters, numbers or underscores');
  const draws = [];
  const session = new Session(engine, {
    nickname,
    log: text => { console.log('[mta]', text); banner.textContent = text; },
    clear: () => {
      if (canvas.width !== innerWidth || canvas.height !== innerHeight) { canvas.width = innerWidth; canvas.height = innerHeight; }
      context.clearRect(0, 0, canvas.width, canvas.height); draws.length = 0;
    },
    draw: (text, x, y, color, scale) => {
      const alpha = ((color >>> 24) & 255) / 255;
      context.fillStyle = `rgba(${color >>> 16 & 255},${color >>> 8 & 255},${color & 255},${alpha})`;
      context.font = `bold ${15 * scale}px Arial`; context.textBaseline = 'top'; context.fillText(text, x, y);
      draws.push(text);
    },
  });
  globalThis.mtaMilestone = { session, engine, draws };
  addEventListener('pagehide', () => session.close(), { once: true });
  await session.start(); banner.textContent = 'MTA 1.6: connecting to local test server';
} catch (error) { banner.textContent = 'MTA test: ' + error.message; console.error(error); }
