// SPDX-License-Identifier: AGPL-3.0-only
// Network-envelope layout adapted from Neon Android NetJoinEnvelope.h at
// fe43218265d71c410df2ee52d9a10e0ba2b565d8. Game fields follow official
// MTA release/1.6.0 CClientGame::StartGame at a5cc07d71da0.
// Experimental: no Windows hardware identity or anti-cheat report is claimed.
export class Bits {
  bytes = [];
  length = 0;
  bit(value) {
    const byte = this.length >>> 3, shift = 7 - (this.length & 7);
    this.bytes[byte] = (this.bytes[byte] || 0) | ((value ? 1 : 0) << shift);
    this.length++;
  }
  raw(values, count = values.length * 8) {
    if (!Number.isInteger(count) || count < 0 || count > values.length * 8) throw Error('Invalid bit count');
    for (let i = 0; i < count; i++) this.bit(values[i >>> 3] & (1 << (7 - (i & 7))));
  }
  uint(value, bytes) {
    if (!Number.isInteger(value) || value < 0 || value >= 2 ** (bytes * 8)) throw Error('Invalid unsigned field');
    this.raw(Array.from({ length: bytes }, (_, index) => Math.floor(value / 2 ** (index * 8)) & 255));
  }
  field(value, count) {
    const full = count >>> 3, tail = count & 7;
    for (let i = 0; i < full; i++) this.uint((value >>> (i * 8)) & 255, 1);
    if (tail) for (let i = tail - 1; i >= 0; i--) this.bit(value & (1 << (full * 8 + i)));
  }
  string(text) { const bytes = new TextEncoder().encode(text); this.uint(bytes.length, 2); this.raw(bytes); }
  get data() { return Uint8Array.from(this.bytes); }
}

export function buildMta16Join({ nickname = 'BrowserProbe', serial, bitstream = 0x91, buildType = 1 } = {}) {
  if (!/^[A-F0-9]{32}$/.test(serial || '')) throw Error('Expected app-scoped random installation ID');
  if (!/^[A-Za-z0-9_]{3,22}$/.test(nickname)) throw Error('Invalid probe nickname');
  if (bitstream !== 0x91) throw Error('Probe only implements the pinned MTA 1.6 build profile');
  if (![1, 5].includes(buildType)) throw Error('Only custom or unstable fork build profiles are supported');
  const game = new Bits();
  game.uint(0x1da, 2); // official 1.6 wire epoch, not Neon 0x41E7
  game.uint(0x160, 2);
  game.uint(bitstream, 2);
  game.string(`1.6.0-${buildType}.00000.0`); // custom/unstable fork; no release-build claim
  game.bit(false);
  game.uint(11, 1); // VERSION_US_10: underlying PC GTA engine reference
  const nick = new Uint8Array(22); nick.set(new TextEncoder().encode(nickname)); game.raw(nick);
  game.raw(new Uint8Array(16)); // empty password, only this controlled server
  game.raw(new Uint8Array(32)); // retired community field; no Neon ticket/marker

  const out = new Bits();
  // Pinned official 1.6 net.so swaps incoming logical IDs 4 and 19 before
  // dispatch (ARM64 SHA256 980045b0...101f2e, 0x144730..0x144890).
  // Send the mapped ID so the module reaches its PLAYER_JOINDATA reader.
  // This is not Neon's padded legacy-mobile envelope.
  out.uint(99 + 19, 1);
  out.uint(bitstream, 2);
  const mask = [0xd0,0xd2,0xd7,0xda,0xc5,0xf4,0x97,0x56,0xd8,0xda,0xdf,0xd2,0xcd,0xfc,0x9f,0x5e,
    0xc0,0xc2,0xc7,0xca,0xd5,0xe4,0x87,0x46,0xc8,0xca,0xcf,0xc2,0xdd,0xec,0x8f,0x4e];
  out.raw(Array.from(serial, (char, index) => char.charCodeAt(0) ^ mask[index]));
  const extra = serial + serial;
  out.uint(extra.length, 2);
  out.raw(Array.from(extra, (char, index) => char.charCodeAt(0) ^ (1 << (index % 8)) ^ (0xd4 ^ index)));
  for (const component of [1, 6, 0, buildType]) out.field(component, 7);
  out.field(0, 23); // custom build number
  out.bit(true); out.bit(true); out.field(0, 4); // compressed uint16 network revision 0
  out.field(0x54abcd, 23); // build-number checksum, not an attestation
  out.uint(0, 2); // no proprietary native module reports
  while (out.length & 7) out.bit(false);
  out.raw(game.data, game.length);
  return { data: out.data, bits: out.length };
}
