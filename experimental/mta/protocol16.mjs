// SPDX-License-Identifier: GPL-3.0-only
// Behavioral reference: mtasa-blue release/1.6.0 a5cc07d71da0,
// CPacketHandler.cpp, CNetAPI.cpp and Shared/sdk/net/SyncStructures.h.
import { Bits } from './join16.mjs';

export class Reader {
  constructor(data, bits = data.length * 8, offset = 8) { this.data = data; this.bits = bits; this.offset = offset; }
  get remaining() { return this.bits - this.offset; }
  bit() {
    if (this.remaining < 1) throw Error('Truncated MTA packet');
    const value = (this.data[this.offset >>> 3] >>> (7 - (this.offset & 7))) & 1;
    this.offset++; return value;
  }
  field(count) {
    if (count < 1 || count > 32) throw Error('Invalid MTA field size');
    let result = 0, shift = 0;
    for (; count >= 8; count -= 8, shift += 8) { let byte = 0; for (let i = 0; i < 8; i++) byte = byte * 2 + this.bit(); result += byte * 2 ** shift; }
    let tail = 0; for (let i = 0; i < count; i++) tail = tail * 2 + this.bit();
    return result + tail * 2 ** shift;
  }
  uint(bytes) { return this.field(bytes * 8); }
  bytes(count) { if (count < 0 || count > 262144 || count * 8 > this.remaining) throw Error('Invalid MTA byte array'); return Uint8Array.from({ length: count }, () => this.uint(1)); }
  float() { const bytes = this.bytes(4); return new DataView(bytes.buffer).getFloat32(0, true); }
  compressed(bytes) { for (let size = bytes; size > 1; size--) if (!this.bit()) return this.uint(size); return this.field(this.bit() ? 4 : 8); }
  string() { const length = this.uint(2); return new TextDecoder().decode(this.bytes(length)); }
  element() { return this.field(17); }
}
export function compressed(writer, value, bytes) {
  if (!Number.isInteger(value) || value < 0 || value >= 2 ** (8 * bytes)) throw Error('Invalid compressed integer');
  for (let size = bytes; size > 1; size--) {
    const empty = value < 2 ** (8 * (size - 1)); writer.bit(empty);
    if (!empty) { writer.uint(value, size); return; }
  }
  writer.bit(value < 16); writer.field(value, value < 16 ? 4 : 8);
}
export function float(writer, value) { const b = new Uint8Array(4); new DataView(b.buffer).setFloat32(0, value, true); writer.raw(b); }
const packet = writer => ({ data: writer.data, bits: writer.length });
const scaled = (value, bits, min, max) => Math.round((Math.max(min, Math.min(max, value)) - min) / (max - min) * (2 ** bits - 1));
const rotation = (reader, bits) => reader.field(bits) / (2 ** bits - 1) * (2 * Math.PI) - Math.PI;
function velocityRead(reader) {
  if (!reader.bit()) return [0, 0, 0];
  const magnitude = reader.float(), negativeX = reader.bit();
  const y = reader.bit() ? 0 : reader.uint(2) / 32767.5 - 1;
  const z = reader.bit() ? 0 : reader.uint(2) / 32767.5 - 1;
  const x = Math.sqrt(Math.max(0, 1 - y * y - z * z)) * (negativeX ? -1 : 1);
  return [x * magnitude, y * magnitude, z * magnitude];
}
function keysRead(reader) {
  const flags = reader.uint(1);
  if (reader.bit()) reader.uint(1);
  if (reader.bit()) reader.uint(1);
  const x = reader.uint(1), y = reader.uint(1);
  return { flags, x: x > 127 ? x - 256 : x, y: y > 127 ? y - 256 : y };
}
function positionRead(reader) {
  const signed = value => value & 0x800000 ? value - 0x1000000 : value;
  return [signed(reader.field(24)) / 1024, signed(reader.field(24)) / 1024, reader.float()];
}
export function readJoined(data, bits) {
  const r = new Reader(data, bits); const localId = r.element(); r.uint(1); const rootId = r.element();
  const clientChecks = r.uint(4); r.bit(); r.field(2); r.field(4); r.compressed(4); r.bit(); r.uint(4);
  const httpType = r.uint(1), httpPort = r.uint(2);
  const externalUrl = httpType === 2 ? r.string() : '';
  return { localId, rootId, clientChecks, httpType, httpPort, externalUrl };
}
export function readDisconnect(data, bits) {
  const r = new Reader(data, bits), type = r.field(5);
  const names = ['NO_REASON', 'INVALID_PASSWORD', 'INVALID_NICKNAME', 'BANNED_SERIAL', 'BANNED_IP', 'BANNED_ACCOUNT',
    'VERSION_MISMATCH', 'JOIN_FLOOD', 'INCORRECT_PASSWORD', 'DIFFERENT_BRANCH', 'BAD_VERSION', 'SERVER_NEWER',
    'SERVER_OLDER', 'NICK_CLASH', 'ELEMENT_FAILURE', 'GENERAL_REFUSED', 'SERIAL_VERIFICATION', 'CONNECTION_DESYNC',
    'BAN', 'KICK', 'CUSTOM', 'SHUTDOWN', 'SERIAL_DUPLICATE'];
  const duration = [3, 4, 18].includes(type) ? r.string() : null;
  const reason = r.remaining >= 16 ? r.string() : '';
  return { type, name: names[type] || 'UNKNOWN', duration, reason };
}
export function readSpawn(data, bits) {
  const r = new Reader(data, bits), id = r.element(); r.uint(1);
  const position = [r.float(), r.float(), r.float()], heading = r.float(), model = r.uint(2);
  const interior = r.uint(1), dimension = r.uint(2), team = r.element(), context = r.uint(1);
  return { id, position, heading, model, interior, dimension, team, context };
}
export function readQuit(data, bits) {
  const r = new Reader(data, bits);
  // The pinned stock ARM64 module prepends two bytes to PLAYER_QUIT on
  // the wire, before the game-layer ElementID + 3-bit reason. Captured with
  // two and three admitted peers; values vary, so do not guess an ID offset
  // by scanning for a known player. This is a profile-specific wire adapter.
  const nativePrefix = r.uint(2), id = r.element(), reason = r.field(3);
  if (r.remaining > 7) throw Error('Unsupported quit packet profile');
  return { id, reason, nativePrefix };
}
export function readResourceStart(data, bits) {
  const r = new Reader(data, bits), name = new TextDecoder().decode(r.bytes(r.uint(1)));
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(name)) throw Error('Unsupported resource name');
  const id = r.uint(2), root = r.element(), dynamicRoot = r.element(), noCacheCount = r.uint(2);
  const minServer = r.string(), minClient = r.string(), oop = !!r.bit(), priority = r.uint(4);
  const generation = r.uint(4); // OnPlayerResourceStartGeneration (0x91)
  // This first milestone explicitly accepts the server's no-cache Lua fixture.
  // File/download/export chunks need their own validation and loader.
  if (r.remaining >= 8) throw Error('Resource file/export chunks are not implemented yet');
  return { id, name, root, dynamicRoot, noCacheCount, minServer, minClient, oop, priority, generation };
}
export async function readResourceScripts(data, bits) {
  const r = new Reader(data, bits), id = r.uint(2), count = r.uint(2), scripts = [];
  let bundleBytes = 0;
  if (count > 32) throw Error('Too many scripts in milestone resource');
  for (let i = 0; i < count; i++) {
    const name = r.string(), length = r.uint(4);
    if (!/^[A-Za-z0-9_./-]+\.lua$/.test(name) || name.includes('..') || length < 4 || length > 262144) throw Error('Unsupported script chunk');
    const chunk = r.bytes(length), expected = new DataView(chunk.buffer).getUint32(0, false);
    bundleBytes += expected;
    if (expected > 262144 || bundleBytes > 1024 * 1024) throw Error('Client Lua resource is too large');
    const stream = new Blob([chunk.subarray(4)]).stream().pipeThrough(new DecompressionStream('deflate'));
    const reader = stream.getReader(), code = new Uint8Array(expected);
    let decoded = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read(); if (done) break;
        if (decoded + value.length > expected) { await reader.cancel(); throw Error('Lua script expands beyond its declared size'); }
        code.set(value, decoded); decoded += value.length;
      }
    } finally { reader.releaseLock(); }
    if (decoded !== expected || code[0] === 27) throw Error('Invalid or protected Lua script; source Lua required');
    scripts.push({ name, code });
  }
  return { id, scripts };
}
export function eventPacket(name, source) {
  const w = new Bits(); w.uint(180, 1); const text = new TextEncoder().encode(name);
  if (text.length > 128) throw Error('Event name too long');
  compressed(w, text.length, 2); w.raw(text); w.field(source, 17); compressed(w, 0, 4);
  return packet(w);
}
export function readEvent(data, bits) {
  const r = new Reader(data, bits), name = new TextDecoder().decode(r.bytes(r.compressed(2))), source = r.element();
  if (r.compressed(4) !== 0) throw Error('Only zero-argument fixture events are implemented');
  return { name, source };
}
export function resourceStarted(id, generation) {
  const w = new Bits(); w.uint(207, 1); w.uint(id, 2); w.uint(generation, 4);
  return packet(w);
}
export function writePureSync(state) {
  const w = new Bits(); w.uint(131, 1); w.uint(state.context, 1);
  w.uint(state.keys?.flags || 0, 1); w.bit(0); w.bit(0);
  w.uint((state.keys?.x || 0) & 255, 1); w.uint((state.keys?.y || 0) & 255, 1);
  w.field((state.grounded ? 2 : 0) | 1024, 12); w.bit(0); // unarmed subset, velocity included
  for (let i = 0; i < 2; i++) w.field(Math.round(Math.max(-8192, Math.min(8191, state.position[i])) * 1024) & 0xffffff, 24);
  float(w, state.position[2]);
  w.field(scaled(state.heading, 16, -Math.PI, Math.PI), 16);
  const velocity = state.velocity || [0, 0, 0], magnitude = Math.hypot(...velocity);
  w.bit(magnitude > 0);
  if (magnitude > 0) {
    float(w, magnitude); w.bit(velocity[0] < 0);
    for (const component of velocity.slice(1)) {
      w.bit(component === 0);
      if (component !== 0) w.uint(scaled(component / magnitude, 16, -1, 1), 2);
    }
  }
  w.uint(Math.round(Math.max(0, Math.min(255, state.health))), 1);
  w.uint(Math.round(Math.max(0, Math.min(127.5, state.armor)) * 2), 1);
  w.field(scaled(state.heading, 12, -Math.PI, Math.PI), 12);
  // Camera subset: forward with zero pitch, relative offset (0,0,2).
  w.uint(scaled(state.heading, 8, -Math.PI, Math.PI), 1); w.uint(128, 1);
  w.bit(0); w.field(0, 2); w.field(4, 3); w.field(4, 3); w.field(5, 3);
  w.bit(0); // no new damage report
  return packet(w);
}
export function readPureSync(data, bits) {
  const r = new Reader(data, bits), id = r.element(), context = r.uint(1), latency = r.compressed(2), keys = keysRead(r);
  const flags = r.field(12); r.bit();
  if (flags & 32) throw Error('Contact-relative sync not implemented');
  const position = positionRead(r), heading = rotation(r, 16);
  const velocity = flags & 1024 ? velocityRead(r) : [0, 0, 0];
  const health = r.uint(1), armor = r.uint(1) / 2;
  rotation(r, 12);
  if (flags & 512) throw Error('Weapon sync is outside this unarmed milestone');
  return { id, context, latency, keys, flags, position, heading, health, armor, velocity };
}
