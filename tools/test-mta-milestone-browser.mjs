import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = new URL('../', import.meta.url), origin = 'http://127.0.0.1:48102';
const server = spawn(process.execPath, ['experimental/mta/server.mjs'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLog = ''; server.stdout.on('data', data => { serverLog = (serverLog + data).slice(-12000); }); server.stderr.on('data', data => { serverLog = (serverLog + data).slice(-12000); });
let browser;
const pages = [], consoleErrors = [];
const keyboardMovement = [];
let resourceRestart = false, reconnect = false, reusedReplica = false, stableIdentity = false;
async function waitForClient(page) {
  try { const prompt = page.locator('#download-choice button[data-choice="now"]'); await prompt.waitFor({ timeout: 5000 }); await prompt.click(); } catch {}
  await page.waitForFunction(() => globalThis.mtaMilestone && (globalThis.mtaMilestone.session.stats.luaAcks >= 1 || globalThis.mtaMilestone.session.errors.length), null, { timeout: 180000 });
  const early = await page.evaluate(() => ({ stats: mtaMilestone.session.stats, errors: mtaMilestone.session.errors }));
  assert.deepEqual(early.errors, [], JSON.stringify(early)); assert.equal(early.stats.spawned, true);
  const gpuNotice = page.locator('#gpu-notice [data-close]'); if (await gpuNotice.count()) await gpuNotice.click();
}
try {
  let ready = false;
  for (let i = 0; i < 100; i++) { try { ready = (await fetch(origin + '/healthz')).ok; } catch {} if (ready) break; await delay(100); }
  assert.ok(ready, serverLog);
  const logBaseline = execFileSync('docker', ['logs', 'websa-mta16-milestone'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  browser = await chromium.launch({ headless: true, args: ['--enable-features=WebAssemblyJSPI', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const count = process.env.MTA_ONE_CLIENT === '1' ? 1 : 2;
  for (let i = 0; i < count; i++) {
    const context = await browser.newContext({ viewport: { width: 800, height: 600 } });
    const page = await context.newPage(); pages.push(page);
    page.on('pageerror', error => consoleErrors.push(error.stack || error.message));
    page.on('console', message => { if (message.text().startsWith('[mta]')) console.log(`Client ${i + 1}: ${message.text()}`); });
    await page.goto(origin + '/?nick=MtaBrowser' + (i + 1), { waitUntil: 'domcontentloaded' });
    await waitForClient(page);
  }
  if (count === 2) {
    for (const page of pages) await page.waitForFunction(() => mtaMilestone.session.stats.receivedSync >= 5, null, { timeout: 30000 });
    for (let i = 0; i < count; i++) {
      const page = pages[i], before = await page.evaluate(() => mtaMilestone.engine.snapshot().position);
      await page.bringToFront(); await page.locator('#canvas').focus(); await page.keyboard.down('w');
      try {
        await page.waitForFunction(before => {
          const position = mtaMilestone.engine.snapshot().position;
          return Math.hypot(position[0] - before[0], position[1] - before[1]) > 2;
        }, before, { timeout: 15000 });
      } finally { await page.keyboard.up('w'); }
      const after = await page.evaluate(() => mtaMilestone.engine.snapshot().position);
      keyboardMovement.push({ client: i + 1, before, after });
      const localId = await page.evaluate(() => mtaMilestone.session.joined.localId);
      await pages[1 - i].waitForFunction(({ localId, after }) => {
        const replica = mtaMilestone.engine.replicas.get(localId);
        return replica && Math.hypot(replica.target[0] - after[0], replica.target[1] - after[1]) < 1;
      }, { localId, after }, { timeout: 10000 });
    }
    execFileSync(process.execPath, ['tools/mta16-server.mjs', 'restart-resource'], { cwd: root });
    for (const page of pages) {
      await page.waitForFunction(() => mtaMilestone.session.stats.luaStarts === 2 && mtaMilestone.session.stats.luaAcks === 2, null, { timeout: 15000 });
      assert.equal(await page.evaluate(() => mtaMilestone.session.resources.size), 1, 'Only the replacement Lua VM may remain');
    }
    resourceRestart = true;
    const originalReplica = await pages[0].evaluate(() => [...mtaMilestone.engine.replicas.values()][0].ped);
    const originalIdentity = await pages[1].evaluate(() => mtaMilestone.session.installationId);
    await pages[1].goto('about:blank');
    await pages[0].waitForFunction(() => mtaMilestone.session.players.size === 1 && mtaMilestone.engine.replicas.size === 0, null, { timeout: 25000 });
    await pages[1].goto(origin + '/?nick=MtaBrowser2', { waitUntil: 'domcontentloaded' });
    await waitForClient(pages[1]);
    stableIdentity = await pages[1].evaluate(id => mtaMilestone.session.installationId === id, originalIdentity);
    assert.equal(stableIdentity, true, 'Page reconnect must preserve the browser installation identity');
    for (const page of pages) await page.waitForFunction(() => mtaMilestone.engine.replicas.size === 1, null, { timeout: 15000 });
    reusedReplica = await pages[0].evaluate(pointer => [...mtaMilestone.engine.replicas.values()][0].ped === pointer, originalReplica);
    assert.equal(reusedReplica, true, 'Reconnect must reuse the bounded native replica pool'); reconnect = true;
  }
  const observations = [];
  for (let i = 0; i < pages.length; i++) {
    const observation = await pages[i].evaluate(() => ({
      stats: mtaMilestone.session.stats, errors: mtaMilestone.session.errors, messages: mtaMilestone.session.messages,
      draws: mtaMilestone.draws, local: mtaMilestone.engine.snapshot(), players: [...mtaMilestone.session.players.entries()],
      replicas: [...mtaMilestone.engine.replicas.entries()].map(([id, replica]) => {
        const engine = mtaMilestone.engine, address = engine.positionPointer(replica.ped);
        return { id, ped: replica.ped, target: replica.target, renderClump: engine.view.getUint32(replica.ped + 24, true),
          nativePosition: [0, 1, 2].map(axis => engine.view.getFloat32(address + axis * 4, true)) };
      }),
      frames: globalThis.notsaFrames, engineDead: !!globalThis.notsaEngineDead,
    }));
    assert.equal(observation.engineDead, false); assert.deepEqual(observation.errors, []);
    assert.equal(observation.stats.luaStarts, resourceRestart && i === 0 ? 2 : 1); assert.ok(observation.stats.luaAcks >= 1);
    assert.ok(observation.draws.some(text => text.includes('Lua ACK: true')), 'Actual resource Lua must draw the server acknowledgement');
    if (count === 2) assert.ok(observation.replicas.length >= 1, 'Each engine must have a remote replica');
    for (const replica of observation.replicas) {
      assert.ok(replica.renderClump > 0, 'Remote replica must have an actual native render object');
      assert.ok(Math.hypot(...replica.nativePosition.map((value, axis) => value - replica.target[axis])) < 1, 'Native remote body must follow received MTA position');
    }
    observations.push(observation);
    await pages[i].screenshot({ path: new URL(`../cache/mta-dev/milestone-client-${i + 1}.png`, import.meta.url).pathname });
  }
  const completeLog = execFileSync('docker', ['logs', 'websa-mta16-milestone'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  assert.ok(completeLog.startsWith(logBaseline), 'Server must remain the same fixture throughout the test');
  const logs = completeLog.slice(logBaseline.length); // Never reuse prior-run movement/readiness evidence.
  for (let i = 0; i < count; i++) {
    assert.ok(logs.includes('client-lua-ready player=MtaBrowser' + (i + 1)), 'Server must observe the real client Lua event');
    assert.ok(logs.includes('client-resource-started player=MtaBrowser' + (i + 1)), 'Server must accept the resource generation acknowledgement');
  }
  if (count === 2) for (let i = 1; i <= count; i++) assert.ok(logs.includes('server-observed-movement player=MtaBrowser' + i), 'Server must observe keyboard movement through MTA sync');
  assert.deepEqual(consoleErrors, []);
  await fs.writeFile(new URL('../reports/mta-milestone-browser.json', import.meta.url), JSON.stringify({
    scope: 'Controlled loopback server with stock MTA 1.6 modules and an explicit custom-build version policy; unarmed on-foot fixture only',
    checkedAt: new Date().toISOString(), clients: count, publicServersTested: false,
    milestoneComplete: count === 2 && resourceRestart && reconnect && reusedReplica && stableIdentity, stableIdentity,
    keyboardMovement, resourceRestart, reconnect, reusedReplica, observations,
    serverEvidence: logs.split('\n').filter(line => line.includes('[websa-milestone]')), consoleErrors,
  }, null, 2));
  console.log('PASS: browser MTA spawn, source-Lua resource execution/events, render overlay' + (count === 2 ? ', two-client keyboard movement, resource restart, reconnect and replica reuse.' : '. Two-client sync not tested in this mode.'));
} catch (error) {
  console.error('Milestone test failed:', error.message, '\nBrowser:', consoleErrors, '\nServer:', serverLog);
  for (const page of pages) {
    try { console.error(await page.evaluate(() => ({ stats: globalThis.mtaMilestone?.session.stats, errors: globalThis.mtaMilestone?.session.errors, stage: globalThis.notsaStage }))); } catch {}
  }
  throw error;
} finally {
  await browser?.close(); server.kill(); await once(server, 'exit');
}
