import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { addEngineBridge } from '../experimental/mta/engine-bridge.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = new URL('../', import.meta.url);
const origin = 'http://127.0.0.1:48102';
const server = spawn(process.execPath, ['server.mjs'], {
  cwd: root, env: { ...process.env, PORT: '48102', LEGACY_RELAY_PORT: '48101', NODE_ENV: 'development', ASSET_BASE_URL: '' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = ''; server.stdout.on('data', chunk => { serverLog += chunk; }); server.stderr.on('data', chunk => { serverLog += chunk; });
let browser;
const logs = [], errors = [], patches = [];
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try { ready = (await fetch(origin + '/healthz')).ok; } catch {}
    if (ready) break;
    await delay(100);
  }
  assert.ok(ready, serverLog);
  browser = await chromium.launch({ headless: true, args: ['--enable-features=WebAssemblyJSPI', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  page.on('console', message => { logs.push(message.text()); });
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    // Capture the separate experimental instance, never change the production
    // loader's source file, and fail if the offline probe tries game networking.
    const original = WebAssembly.instantiate.bind(WebAssembly);
    WebAssembly.instantiate = async (...args) => {
      const result = await original(...args);
      const instance = result.instance || result;
      if (instance.exports?.mta_player_coords) globalThis.mtaExperiment = instance.exports;
      return result;
    };
    const streaming = WebAssembly.instantiateStreaming.bind(WebAssembly);
    WebAssembly.instantiateStreaming = async (...args) => {
      const result = await streaming(...args);
      if (result.instance.exports?.mta_player_coords) globalThis.mtaExperiment = result.instance.exports;
      return result;
    };
    globalThis.WebSocket = class { constructor() { throw Error('Offline engine experiment attempted a WebSocket connection'); } };
  });
  await page.route('**/game?**', async route => {
    const response = await route.fetch();
    let html = await response.text();
    assert.equal(html.split('he.callMain(e)').length, 2);
    html = html.replace('he.callMain(e)', 'he.callMain(e.filter(arg=>!arg.startsWith("--samp")))');
    await route.fulfill({ response, body: html });
  });
  await page.route('**/*.wasm?**', async route => {
    const response = await route.fetch();
    assert.equal(response.status(), 200);
    const original = await response.body();
    const hash = crypto.createHash('sha256').update(original).digest('hex');
    const { bytes, records, sourceHash, outputHash } = addEngineBridge(original, { expectedHash: hash, fallback: route.request().url().includes('asyncify') });
    patches.push({ sourceHash, outputHash, records });
    await route.fulfill({ response, body: bytes });
  });
  await page.goto(origin + '/game?connect=127.0.0.1:9&nick=EngineProbe&newgame=1&sandbox=1&spawn=2495,-1687,13.6&prefetch=0&dl=0&fpslimit=30&res=800x600', { waitUntil: 'domcontentloaded' });
  const prompt = page.locator('#download-choice button[data-choice="now"]');
  try { await prompt.waitFor({ timeout: 15000 }); await prompt.click(); } catch {}
  await page.waitForFunction(() => globalThis.mtaExperiment && globalThis.notsaFrames > 120, null, { timeout: 90000 });
  const gpuNotice = page.locator('#gpu-notice [data-close]');
  if (await gpuNotice.count()) await gpuNotice.click();
  const observation = await page.evaluate(() => {
    const module = globalThis.notsaModule, api = globalThis.mtaExperiment;
    const pointer = module._malloc(12);
    api.mta_player_coords(pointer);
    const coordinates = Array.from(new Float32Array(module.HEAPU8.buffer, pointer, 3));
    module._free(pointer);
    return { frames: globalThis.notsaFrames, stage: globalThis.notsaStage, coordinates, engineDead: !!globalThis.notsaEngineDead };
  });
  assert.ok(observation.coordinates.every(Number.isFinite));
  assert.ok(Math.abs(observation.coordinates[0] - 2495) < 1 && Math.abs(observation.coordinates[1] + 1687) < 1);
  assert.equal(observation.engineDead, false);
  assert.equal(patches.length, 1);
  assert.equal(patches[0].sourceHash, 'cdddee8327ecc32abfe9807fa41096fe76883694f222d9183f66547704684ec5',
    'Do not use the recovered desktop layout with a different response binary');
  const modelRequestFrame = await page.evaluate(() => {
    globalThis.mtaExperiment.mta_request_model(7, 2);
    return globalThis.notsaFrames;
  });
  await page.waitForFunction(frame => globalThis.notsaFrames > frame + 120, modelRequestFrame, { timeout: 45000 });
  const replica = await page.evaluate(() => {
    const module = globalThis.notsaModule, api = globalThis.mtaExperiment;
    const view = new DataView(module.HEAPU8.buffer);
    // Address recovered from this exact build's FindPlayerCoors body.
    const players = view.getUint32(15774336, true);
    if (!players || players + 800 > view.byteLength) throw Error('Invalid engine player array');
    const localPed = view.getUint32(players, true);
    if (!localPed) throw Error('Missing local ped');
    // CPlaceable: matrix pointer +20, matrix translation +48; fallback +4.
    function position(ped) { const matrix = view.getUint32(ped + 20, true); return matrix ? matrix + 48 : ped + 4; }
    const localPosition = position(localPed), vector = module._malloc(12);
    for (let axis = 0; axis < 3; axis++) view.setFloat32(vector + axis * 4,
      view.getFloat32(localPosition + axis * 4, true) + (axis === 1 ? 4 : 0), true);
    // Use the native population factory with an already requested model.
    // This creates a civilian test replica; player behavior is not established.
    const remotePed = api.mta_add_ped(4, 7, vector, 0);
    module._free(vector);
    if (!remotePed || remotePed === localPed) throw Error('Test ped allocation failed');
    const remotePosition = position(remotePed);
    return { localPed, remotePed, renderClump: view.getUint32(remotePed + 24, true),
      coordinates: [0, 1, 2].map(axis => view.getFloat32(remotePosition + axis * 4, true)), frame: globalThis.notsaFrames };
  });
  assert.ok(replica.renderClump > 0, 'Replica must have an actual RenderWare model');
  await page.waitForFunction(frame => globalThis.notsaFrames > frame + 60, replica.frame, { timeout: 30000 });
  assert.equal(await page.evaluate(() => !!globalThis.notsaEngineDead), false);
  assert.deepEqual(errors, [], 'The experimental engine must not report a runtime error');
  await fs.mkdir(new URL('../reports/', import.meta.url), { recursive: true });
  await fs.writeFile(new URL('../reports/mta-engine-browser.json', import.meta.url), JSON.stringify({
    scope: 'Offline civilian-ped engine experiment only; no MTA player admission or sync', observation, replica, patches, errors,
  }, null, 2));
  await page.screenshot({ path: new URL('../cache/mta-dev/engine-probe.png', import.meta.url).pathname });
  console.log('PASS: isolated engine coordinate access and civilian test-ped allocation survive 60 additional frames:', JSON.stringify({ observation, replica }));
} catch (error) {
  console.error('Browser errors:', errors, '\nRecent engine log:', logs.slice(-30).join('\n'));
  throw error;
} finally {
  await browser?.close();
  server.kill(); await once(server, 'exit');
}
