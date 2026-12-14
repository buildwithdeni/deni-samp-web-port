import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { addEngineBridge, bridgeFunctions } from '../experimental/mta/engine-bridge.mjs';
import { engineTracePlan } from '../engine-trace.mjs';

for (const variant of ['client', 'client_asyncify', 'client_asyncify_ios']) {
  const original = fs.readFileSync(new URL(`../public/b/42d7f764c922/${variant}.wasm`, import.meta.url));
  const hash = crypto.createHash('sha256').update(original).digest('hex');
  assert.throws(() => addEngineBridge(original, { expectedHash: 'invalid' }), /hash mismatch/);
  const options = { expectedHash: hash, fallback: variant !== 'client' };
  const { bytes, records } = addEngineBridge(original, options);
  const before = await WebAssembly.compile(original), after = await WebAssembly.compile(bytes);
  assert.deepEqual(WebAssembly.Module.imports(before), WebAssembly.Module.imports(after));
  const previous = WebAssembly.Module.exports(before), next = WebAssembly.Module.exports(after);
  assert.deepEqual(next.slice(0, previous.length), previous);
  assert.equal(next.length, previous.length + Object.keys(bridgeFunctions).length);
  const oldSections = engineTracePlan(original, { fallback: options.fallback }).all.filter(section => section.id !== 7);
  const newSections = engineTracePlan(bytes, { fallback: options.fallback }).all.filter(section => section.id !== 7);
  assert.equal(oldSections.length, newSections.length);
  for (let i = 0; i < oldSections.length; i++) {
    const left = oldSections[i], right = newSections[i];
    assert.deepEqual(bytes.subarray(right.start, right.end), original.subarray(left.start, left.end), 'Every section except exports must be byte-identical');
  }
  assert.equal(records.length, Object.keys(bridgeFunctions).length);
  console.log(`PASS: ${variant}: additive bridge exports compile; all code/data/imports unchanged.`);
}
