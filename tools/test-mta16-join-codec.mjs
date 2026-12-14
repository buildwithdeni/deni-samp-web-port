import assert from 'node:assert/strict';
import { readQuit, readDisconnect } from '../experimental/mta/protocol16.mjs';

assert.deepEqual(readDisconnect(Buffer.from('7a9908020a190119a1029a2a924a0a61021a420a723a290179029a827a7a322a9102c18980', 'hex'), 296), {
  type: 19, name: 'KICK', duration: null, reason: 'AC #4 SERIAL CHANGE / SPOOFER X10',
});

// Actual stock ARM64 1.6 wire captures. Reading immediately after the packet
// byte incorrectly identifies player 1/2 and leaves the departed replica live.
assert.deepEqual(readQuit(new Uint8Array([104, 2, 0, 21, 0, 0]), 48), { id: 21, reason: 0, nativePrefix: 2 });
assert.deepEqual(readQuit(new Uint8Array([104, 1, 0, 22, 0, 0]), 48), { id: 22, reason: 0, nativePrefix: 1 });
import { Bits, buildMta16Join } from '../experimental/mta/join16.mjs';

// Independent sequential decoder: prevents accidentally using Neon wire IDs,
// bitstream numbering, or a release-build attestation in the browser profile.
const serial = '0123456789ABCDEF0123456789ABCDEF';
const packet = buildMta16Join({ serial });
let offset = 0;
function read(count) {
  let result = 0;
  const whole = Math.floor(count / 8), tail = count % 8;
  for (let byte = 0; byte < whole; byte++) {
    let value = 0;
    for (let bit = 0; bit < 8; bit++) { value = (value << 1) | ((packet.data[offset >>> 3] >>> (7 - (offset & 7))) & 1); offset++; }
    result += value * 2 ** (byte * 8);
  }
  let last = 0;
  for (let bit = 0; bit < tail; bit++) { last = (last << 1) | ((packet.data[offset >>> 3] >>> (7 - (offset & 7))) & 1); offset++; }
  return result + last * 2 ** (whole * 8);
}
function string() { const length = read(16); return String.fromCharCode(...Array.from({ length }, () => read(8))); }
assert.equal(read(8), 118);
assert.equal(read(16), 0x91);
offset += 32 * 8;
assert.equal(read(16), 64);
offset += 64 * 8;
assert.deepEqual([read(7), read(7), read(7), read(7)], [1, 6, 0, 1]);
assert.equal(read(23), 0);
assert.deepEqual([read(1), read(1), read(4)], [1, 1, 0]);
assert.equal(read(23), 0x54abcd);
assert.equal(read(16), 0, 'No native module reports may be fabricated');
offset = Math.ceil(offset / 8) * 8;
assert.equal(read(16), 0x1da);
assert.equal(read(16), 0x160);
assert.equal(read(16), 0x91);
assert.equal(string(), '1.6.0-1.00000.0');
assert.equal(read(1), 0);
assert.equal(read(8), 11);
assert.equal(String.fromCharCode(...Array.from({ length: 22 }, () => read(8))).replace(/\0+$/, ''), 'BrowserProbe');
for (let byte = 0; byte < 48; byte++) assert.equal(read(8), 0);
assert.equal(offset, packet.bits);
assert.throws(() => buildMta16Join({ serial, bitstream: 0x30 }), /pinned/);
assert.throws(() => buildMta16Join({ serial: 'bad' }), /installation/);
const writer = new Bits(); writer.bit(1); writer.uint(0x1234, 2);
assert.deepEqual(Array.from(writer.data), [0x9a, 0x09, 0]);
console.log('PASS: independent decoding of MTA 1.6 game fields, partial-bit packing, custom identity and empty native reports.');
console.log('This validates the experimental serializer, not its compatibility with the proprietary server join envelope.');
