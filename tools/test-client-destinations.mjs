// Run with the local server running: node tools/test-client-destinations.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
const origin = process.env.DENISAMP_TEST_ORIGIN || 'http://127.0.0.1:4182';
for (const name of ['client', 'client_asyncify', 'client_asyncify_ios']) {
  const file = new URL(`../public/b/42d7f764c922/${name}.wasm`, import.meta.url);
  const stored = fs.readFileSync(file);
  for (const destination of ['51.254.178.238:7777', '127.0.0.1:7788']) {
    const response = await fetch(`${origin}/cdn/b/42d7f764c922/${name}.wasm?server=${encodeURIComponent(destination)}`);
    assert.equal(response.status, 200, `${name} response`);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.ok(WebAssembly.validate(bytes), `${name} valid WASM`);
    assert.ok(bytes.includes(Buffer.from((destination + ',').padEnd(35, ' '))), `${name} selected destination`);
    assert.ok(!bytes.includes(Buffer.from('31.59.58.187:7777,31.59.58.187:8888')), `${name} original destination replaced`);
  }
  for (const destination of ['bad', '127.0.0.1:0', '127.0.0.1:65536']) {
    const response = await fetch(`${origin}/cdn/b/42d7f764c922/${name}.wasm?server=${encodeURIComponent(destination)}`);
    assert.equal(response.status, 400, `${name} rejects invalid destination`);
  }
  assert.deepEqual(fs.readFileSync(file), stored, `${name} stored binary unchanged by requests`);
}
console.log('PASS: all client builds select destinations, reject invalid targets, validate, and preserve stored binaries.');
