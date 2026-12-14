import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import { once } from 'node:events';
import { testTarget } from '../experimental/mta/targets.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const files = new Map([
  ['/browser-transport.mjs', ['browser-transport.mjs', 'text/javascript']],
  ['/join16.mjs', ['join16.mjs', 'text/javascript']],
  ['/targets.mjs', ['targets.mjs', 'text/javascript']],
  ['/protocol16.mjs', ['protocol16.mjs', 'text/javascript']],
  ['/identity.mjs', ['identity.mjs', 'text/javascript']],
  ['/build/mta-transport.js', ['build/mta-transport.js', 'text/javascript']],
  ['/build/mta-transport.wasm', ['build/mta-transport.wasm', 'application/wasm']],
]);
const server = http.createServer(async (req, res) => {
  if (req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<!doctype html><title>MTA transport test</title><p>Local MTA transport probe</p>'); return;
  }
  const file = files.get(req.url);
  if (!file) { res.writeHead(404); res.end(); return; }
  try {
    const bytes = await fs.readFile(new URL('../experimental/mta/' + file[0], import.meta.url));
    res.writeHead(200, { 'Content-Type': file[1] }); res.end(bytes);
  } catch { res.writeHead(500); res.end('Build experimental MTA transport first'); }
});
let browser;
try {
  server.listen(48105, '127.0.0.1'); await once(server, 'listening');
  browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}) });
  const page = await browser.newPage();
  await page.goto('http://127.0.0.1:48105');
  const attemptJoin = process.env.MTA_PROBE_JOIN === '1';
  const buildType = process.env.MTA_FORK_PROFILE === 'unstable' ? 5 : 1;
  const captureStream = process.env.MTA_CAPTURE_STREAM === '1';
  const target = process.env.MTA_TEST_TARGET || 'fixture';
  const result = await page.evaluate(async ({ attemptJoin, buildType, captureStream, target }) => {
    const { openLocalMtaTransport } = await import('/browser-transport.mjs');
    const transport = await openLocalMtaTransport({ target });
    const packets = [];
    const deadline = performance.now() + 12000;
    let accepted = false;
    let modName = null, bitstream = null, joinSent = false;
    let joinedAt = null;
    const capture = [];
    let refusal = null;
    try {
      while (performance.now() < deadline) {
        const packet = transport.poll();
        if (!packet) {
          if (joinedAt !== null && performance.now() - joinedAt > 10000) return {
            accepted, connected: transport.connected, bitstream, mod: modName, packets, joinSent, gameAdmission: true,
            sustainedMs: Math.round(performance.now() - joinedAt), capture,
          };
          await new Promise(resolve => setTimeout(resolve, 5)); continue;
        }
        const data = packet.data;
        packets.push({ id: data[0], bytes: data.length, bits: packet.bits });
        if (captureStream && capture.length < 256) capture.push({ data: Array.from(data), bits: packet.bits });
        if (data[0] === 122) {
          const { readDisconnect } = await import('/protocol16.mjs');
          refusal = { ...readDisconnect(data, packet.bits), hex: Array.from(data, byte => byte.toString(16).padStart(2, '0')).join('') };
        }
        if (data[0] === 14) accepted = true;
        if (data[0] === 106 && data.length >= 5) {
          const length = data[3] | data[4] << 8;
          if (length > data.length - 5) throw Error('Truncated MOD_NAME');
          bitstream = data[1] | data[2] << 8;
          modName = new TextDecoder().decode(data.subarray(5, 5 + length));
          if (!attemptJoin) return { accepted, connected: transport.connected, bitstream, mod: modName, packets, gameAdmission: false };
          const { buildMta16Join } = await import('/join16.mjs');
          const { installationId } = await import('/identity.mjs');
          const serial = installationId();
          const join = buildMta16Join({ serial, bitstream, buildType });
          if (!transport.send(join.data, { bits: join.bits })) throw Error('Could not send join packet');
          joinSent = true;
        }
        if (attemptJoin && data[0] === 101) transport.send(new Uint8Array([123, 0]));
        if (attemptJoin && data[0] === 121) {
          if (!captureStream) return { accepted, connected: transport.connected, bitstream, mod: modName, packets, joinSent, gameAdmission: true };
          joinedAt = performance.now();
          transport.send(new Uint8Array([123, 1]));
        }
        if ([15, 19, 20, 95].includes(data[0])) {
          return { accepted, bitstream, mod: modName, packets, joinSent, gameAdmission: false,
            outcome: 'server-refused', error: transport.error, refusal, responseHex: Array.from(data.slice(0, 128), byte => byte.toString(16).padStart(2, '0')).join('') };
        }
      }
      return { accepted, bitstream, mod: modName, packets, joinSent, pendingReliableMessages: transport.pendingReliableMessages,
        gameAdmission: false, outcome: 'timeout', error: transport.error };
    } catch (error) {
      return { accepted, connected: transport.connected, bitstream, mod: modName, packets, joinSent,
        gameAdmission: false, outcome: 'client-error', error: error.message, refusal };
    } finally { transport.close(); }
  }, { attemptJoin, buildType, captureStream, target });
  if (result.capture) {
    await fs.mkdir(new URL('../cache/mta-dev/', import.meta.url), { recursive: true });
    await fs.writeFile(new URL('../cache/mta-dev/game-stream.json', import.meta.url), JSON.stringify(result.capture));
    delete result.capture;
  }
  result.buildType = buildType; result.target = target; result.checkedAt = new Date().toISOString();
  const endpoint = testTarget(target); result.endpoint = endpoint.host + ':' + endpoint.port;
  const report = target === 'requested-test' ? 'mta-requested-server' : target === 'authorized-test' ? 'mta-authorized-server' : attemptJoin ? (buildType === 5 ? 'mta-browser-fork-join' : 'mta-browser-game-join') : 'mta-browser-transport';
  await fs.writeFile(new URL('../reports/' + report + '.json', import.meta.url), JSON.stringify(result, null, 2));
  if (attemptJoin) {
    console.log('MTA game admission probe:', JSON.stringify(result));
    assert.equal(result.gameAdmission, true, 'Standard MTA game admission is not yet established; see the saved refusal/timeout evidence');
  }
  assert.equal(result.accepted, true);
  assert.equal(result.connected, true);
  assert.equal(result.mod, 'deathmatch');
  assert.equal(result.bitstream, 0x91);
  console.log('PASS: browser WASM transport accepted by stock MTA 1.6:', JSON.stringify(result));
} finally { await browser?.close(); server.close(); }
