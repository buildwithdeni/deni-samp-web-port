import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { Bits } from '../experimental/mta/join16.mjs';
import { readResourceScripts } from '../experimental/mta/protocol16.mjs';

function resourcePacket(name, code, declared = code.length) {
  const packed = deflateSync(code), header = Buffer.alloc(4); header.writeUInt32BE(declared);
  const w = new Bits(); w.uint(194, 1); w.uint(3, 2); w.uint(1, 2); w.string(name);
  w.uint(header.length + packed.length, 4); w.raw(header); w.raw(packed);
  return [w.data, w.length];
}
const code = Buffer.from('outputDebugString("real source")\n');
const result = await readResourceScripts(...resourcePacket('example/client.lua', code));
assert.equal(result.id, 3); assert.deepEqual(result.scripts[0].code, new Uint8Array(code));
await assert.rejects(readResourceScripts(...resourcePacket('example/client.lua', Buffer.alloc(250000, 65), 8)), /expands beyond/);
await assert.rejects(readResourceScripts(...resourcePacket('example/client.lua', code, code.length + 1)), /Invalid or protected/);
await assert.rejects(readResourceScripts(...resourcePacket('../escape.lua', code)), /Unsupported script/);
await assert.rejects(readResourceScripts(...resourcePacket('example/client.lua', Buffer.from([27, 76, 117, 97]))), /Invalid or protected/);
console.log('PASS: exact source decompression, expansion limit, truncated-size rejection, path validation and bytecode rejection.');
