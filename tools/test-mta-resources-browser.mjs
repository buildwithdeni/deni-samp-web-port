import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { stressResource } from './mta-stress-resource.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = new URL('../', import.meta.url), errors = [];
const control = action => execFileSync(process.execPath, ['tools/mta16-server.mjs', action], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
const server = spawn(process.execPath, ['experimental/mta/server.mjs'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
let browser, stressStarted = false, logs = '';
server.stdout.on('data', b => { logs += b; }); server.stderr.on('data', b => { logs += b; });
try {
  let ready = false;
  for (let i = 0; i < 100; i++) { try { ready = (await fetch('http://127.0.0.1:48102/healthz')).ok; } catch {} if (ready) break; await delay(100); }
  assert.ok(ready, logs);
  browser = await chromium.launch({ headless: true, args: ['--enable-features=WebAssemblyJSPI', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  page.on('pageerror', error => errors.push(error.stack));
  page.on('console', message => { if (message.text().startsWith('[mta]')) console.log(message.text()); });
  await page.goto('http://127.0.0.1:48102/?nick=ResourceProbe', { waitUntil: 'domcontentloaded' });
  try { const button = page.locator('#download-choice button[data-choice="now"]'); await button.waitFor({ timeout: 5000 }); await button.click(); } catch {}
  await page.waitForFunction(() => globalThis.mtaMilestone?.session.stats.luaAcks >= 1 || globalThis.mtaMilestone?.session.errors.length, null, { timeout: 180000 });
  assert.deepEqual(await page.evaluate(() => mtaMilestone.session.errors), []);
  control('stress-start'); stressStarted = true;
  await page.waitForFunction(() => mtaMilestone.session.messages.some(s => s.includes('[websa-resource-stress] server-acknowledged')) || mtaMilestone.session.errors.length, null, { timeout: 30000 });
  const observation = await page.evaluate(() => ({
    stats: mtaMilestone.session.stats, errors: mtaMilestone.session.errors, messages: mtaMilestone.session.messages,
    resources: [...mtaMilestone.session.resources.values()].map(r => ({ name: r.name, scripts: r.scripts, generation: r.generation })),
    engineDead: !!globalThis.notsaEngineDead,
  }));
  assert.deepEqual(observation.errors, []); assert.equal(observation.engineDead, false);
  assert.equal(observation.resources.length, 2); assert.equal(observation.stats.luaStarts, 2);
  assert.ok(observation.stats.maxPacketBytes > 65536, 'Real native server must deliver a resource bundle exceeding the old receive buffer');
  const stress = observation.resources.find(r => r.name === 'transport_stress');
  assert.equal(stress.scripts.length, 2);
  for (const script of stress.scripts) {
    const name = script.name.replace(/^transport_stress\//, '');
    const expected = stressResource()[name];
    assert.equal(typeof expected, 'string', 'Unexpected delivered script: ' + script.name);
    assert.equal(script.sha256, createHash('sha256').update(expected).digest('hex'));
    assert.equal(script.bytes, Buffer.byteLength(expected));
  }
  assert.ok(observation.messages.some(s => s.includes('scripts-in-order bytes=200000')));
  assert.ok(observation.messages.some(s => s.includes('server-acknowledged bytes=200000')));
  // Test VM isolation using the actual base-resource VM, without counting this
  // diagnostic as server-delivered Lua execution evidence.
  const isolated = await page.evaluate(() => {
    const session = mtaMilestone.session, base = [...session.resources.values()].find(r => r.name === 'milestone');
    const code = new TextEncoder().encode('assert(stressPayload == nil, "Resource VM state leaked")');
    const ptr = base.runtime._malloc(code.length); base.runtime.HEAPU8.set(code, ptr);
    try { return session.withString(base.runtime, '@isolation-check', name => !!base.runtime._mta_lua_run(ptr, code.length, name)); }
    finally { base.runtime._free(ptr); }
  });
  assert.equal(isolated, true);
  control('stress-stop'); stressStarted = false;
  await page.waitForFunction(() => mtaMilestone.session.resources.size === 1, null, { timeout: 10000 });
  await delay(1000);
  assert.deepEqual(await page.evaluate(() => mtaMilestone.session.errors), []); assert.deepEqual(errors, []);
  await fs.writeFile(new URL('../reports/mta-resource-transfer.json', import.meta.url), JSON.stringify({
    checkedAt: new Date().toISOString(), scope: 'Owned official MTA 1.6 fixture; two no-cache source-Lua scripts, large packet, separate VMs and stop cleanup',
    passed: true, isolatedVm: isolated, cleanup: true, observation, errors,
  }, null, 2));
  console.log('PASS: >64 KiB real-server bundle, byte-exact source, two ordered scripts, Lua server ACK, VM isolation and resource stop cleanup.');
} catch (error) { console.error(logs); throw error; }
finally {
  if (stressStarted) try { control('stress-stop'); } catch {}
  await browser?.close();
  const exited = server.exitCode !== null; server.kill(); if (!exited) await once(server, 'exit');
}
