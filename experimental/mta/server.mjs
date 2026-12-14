// SPDX-License-Identifier: AGPL-3.0-only
import http from 'node:http';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { addEngineBridge } from './engine-bridge.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const internal = 'http://127.0.0.1:48100';
const child = spawn(process.execPath, ['server.mjs'], { cwd: root, env: {
  ...process.env, PORT: '48100', LEGACY_RELAY_PORT: '48101', NODE_ENV: 'development', ASSET_BASE_URL: '',
}, stdio: ['ignore', 'pipe', 'pipe'] });
child.stdout.on('data', data => process.stdout.write(data)); child.stderr.on('data', data => process.stderr.write(data));
const allowed = new Set(['app.mjs', 'session.mjs', 'join16.mjs', 'protocol16.mjs', 'browser-transport.mjs', 'targets.mjs', 'identity.mjs', 'engine-adapter.mjs',
  'build/mta-transport.js', 'build/mta-transport.wasm', 'build/mta-lua.js', 'build/mta-lua.wasm']);
const capture = `<script>
for(const key of ['instantiate','instantiateStreaming']){
const original=WebAssembly[key].bind(WebAssembly);
WebAssembly[key]=async(...args)=>{const result=await original(...args);const instance=result.instance||result;
if(instance.exports&&instance.exports.mta_player_coords)globalThis.mtaExperiment=instance.exports;return result;};}
globalThis.mtaEngineSourceHash='cdddee8327ecc32abfe9807fa41096fe76883694f222d9183f66547704684ec5';
</script>`;
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1:48102');
    if (req.method !== 'GET') { res.writeHead(405); res.end(); return; }
    if (url.pathname === '/') {
      const nick = url.searchParams.get('nick') || 'BrowserPlayer';
      if (!/^[A-Za-z0-9_]{3,22}$/.test(nick)) throw Error('Invalid nickname');
      res.writeHead(302, { Location: '/game?connect=127.0.0.1:9&nick=' + encodeURIComponent(nick) + '&newgame=1&sandbox=1&spawn=2495,-1687,13.6&prefetch=0&dl=0&fpslimit=30&res=640x480' }); res.end(); return;
    }
    if (url.pathname.startsWith('/mta/')) {
      const relative = url.pathname.slice(5);
      if (!allowed.has(relative)) { res.writeHead(404); res.end(); return; }
      const bytes = await fs.readFile(new URL(relative, import.meta.url));
      res.writeHead(200, { 'Content-Type': relative.endsWith('.wasm') ? 'application/wasm' : 'text/javascript', 'Cache-Control': 'no-store' }); res.end(bytes); return;
    }
    if (!['/game', '/healthz', '/api/version', '/api/engine-trace-map'].includes(url.pathname) && !url.pathname.startsWith('/cdn/')) {
      res.writeHead(404); res.end(); return;
    }
    const response = await fetch(internal + url.pathname + url.search);
    const headers = Object.fromEntries(response.headers); delete headers['transfer-encoding']; delete headers['content-length']; delete headers['content-encoding'];
    if (url.pathname === '/game') {
      let html = await response.text();
      if (html.split('he.callMain(e)').length !== 2) throw Error('Unexpected upstream game loader');
      html = html.replace('<head>', '<head>' + capture).replace('he.callMain(e)', 'he.callMain(e.filter(arg=>!arg.startsWith("--samp")))');
      html = html.replace('</body>', '<script type="module" src="/mta/app.mjs"></script></body>');
      res.writeHead(response.status, headers); res.end(html); return;
    }
    if (url.pathname.endsWith('.wasm')) {
      if (!url.pathname.endsWith('/client.wasm')) throw Error('MTA lab currently requires desktop Chromium with JSPI');
      const input = Buffer.from(await response.arrayBuffer()), sourceHash = crypto.createHash('sha256').update(input).digest('hex');
      if (sourceHash !== 'cdddee8327ecc32abfe9807fa41096fe76883694f222d9183f66547704684ec5') throw Error('Experimental engine response hash mismatch');
      res.writeHead(200, headers); res.end(addEngineBridge(input, { expectedHash: sourceHash }).bytes); return;
    }
    res.writeHead(response.status, headers);
    if (response.body) for await (const chunk of response.body) res.write(chunk);
    res.end();
  } catch (error) { if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain' }); res.end(error.message); }
});
server.listen(48102, '127.0.0.1', () => console.log('Experimental browser MTA: http://127.0.0.1:48102/?nick=BrowserPlayer'));
let closing = false;
function close() { if (closing) return; closing = true; child.kill(); server.close(() => process.exit()); setTimeout(() => process.exit(1), 3000).unref(); }
process.on('SIGINT', close); process.on('SIGTERM', close); child.on('exit', () => { if (!closing) close(); });
