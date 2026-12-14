// SPDX-License-Identifier: AGPL-3.0-only
import { openLocalMtaTransport } from './browser-transport.mjs';
import { buildMta16Join } from './join16.mjs';
import { Reader, readJoined, readDisconnect, readSpawn, readQuit, readResourceStart, readResourceScripts, readEvent, eventPacket, resourceStarted, readPureSync, writePureSync } from './protocol16.mjs';
import createLua from './build/mta-lua.js';
import { installationId } from './identity.mjs';

export class Session {
  constructor(engine, { nickname, log, draw, clear }) {
    this.engine = engine; this.nickname = nickname; this.log = log; this.draw = draw; this.clear = clear;
    this.players = new Map(); this.resources = new Map(); this.errors = []; this.messages = [];
    this.stats = { phase: 'opening', sentSync: 0, receivedSync: 0, spawned: false, luaStarts: 0, luaAcks: 0, resourceAcks: 0, unknown: {} };
  }
  send(packet, options = {}) { if (!this.transport.send(packet.data, { bits: packet.bits, ...options })) throw Error('MTA packet send failed'); }
  async start() {
    this.transport = await openLocalMtaTransport();
    this.timer = setInterval(() => this.tick(), 10);
    this.renderTimer = setInterval(() => this.render(), 33);
  }
  async tick() {
    if (this.busy || this.closed) return;
    this.busy = true;
    try {
      for (let i = 0; i < 64; i++) {
        const packet = this.transport.poll(); if (!packet) break;
        await this.packet(packet.data, packet.bits);
      }
      if (this.transport.error) throw Error(this.transport.error);
      if (this.spawn && performance.now() - (this.lastSync || 0) > 100) {
        const state = this.engine.snapshot(); state.context = this.spawn.context;
        this.send(writePureSync(state), { reliability: 0 }); this.lastSync = performance.now(); this.stats.sentSync++;
      }
    } catch (error) { this.fail(error); }
    finally { this.busy = false; }
  }
  async packet(data, bits) {
    this.stats.maxPacketBytes = Math.max(this.stats.maxPacketBytes || 0, data.length);
    const id = data[0];
    if (id === 122) { const refusal = readDisconnect(data, bits); throw Error('Server refused client: ' + refusal.name + (refusal.reason ? ' — ' + refusal.reason : '')); }
    if ([15, 19, 20, 95, 122].includes(id)) throw Error('MTA connection ended (wire packet ' + id + ')');
    if (id === 14) { this.stats.phase = 'transport-connected'; return; }
    if (id === 104) {
      const { id: playerId } = readQuit(data, bits);
      this.players.delete(playerId); this.engine.removeReplica(playerId); return;
    }
    if (id === 106) {
      const reader = new Reader(data, bits), bitstream = reader.uint(2), mod = reader.string();
      if (bitstream !== 0x91 || mod !== 'deathmatch') throw Error('This lab only implements the pinned MTA 1.6 server');
      this.installationId = installationId();
      this.send(buildMta16Join({ nickname: this.nickname, serial: this.installationId, bitstream })); return;
    }
    if (id === 101) { this.stats.phase = 'joining'; this.transport.send(new Uint8Array([123, 0])); return; }
    if (id === 121) {
      this.joined = readJoined(data, bits); this.stats.phase = 'joined';
      this.players.set(this.joined.localId, { id: this.joined.localId });
      this.transport.send(new Uint8Array([123, 1])); this.log('Joined MTA 1.6 as ' + this.nickname); return;
    }
    if (id === 125) {
      const spawn = readSpawn(data, bits); this.players.set(spawn.id, spawn);
      if (spawn.id === this.joined.localId) { this.engine.spawnLocal(spawn); this.spawn = spawn; this.stats.spawned = true; this.stats.phase = 'spawned'; }
      else this.engine.updateReplica({ ...spawn, velocity: [0, 0, 0] });
      return;
    }
    if (id === 131) {
      const state = readPureSync(data, bits);
      if (state.id !== this.joined.localId) { this.players.set(state.id, state); this.engine.updateReplica(state); this.stats.receivedSync++; }
      return;
    }
    if (id === 181) {
      const resource = readResourceStart(data, bits);
      if (resource.noCacheCount < 1 || resource.noCacheCount > 32 || resource.oop) throw Error('Only nonempty source-Lua resources without OOP/files/exports are implemented');
      this.stopResource(resource.id);
      if (this.resources.size >= 8) throw Error('Browser resource VM capacity exceeded');
      const runtime = await createLua({ luaHost: {
        log: text => { this.messages.push(text); if (this.messages.length > 128) this.messages.shift(); this.log(text); },
        players: () => [...this.players.keys()],
        draw: this.draw,
        sendEvent: (name, source) => { this.send(eventPacket(name, source)); return true; },
      } });
      if (!runtime._mta_lua_create(this.joined.rootId, resource.root, this.joined.localId)) throw Error(runtime.UTF8ToString(runtime._mta_lua_error()));
      this.resources.set(resource.id, { ...resource, runtime, started: false }); return;
    }
    if (id === 194) {
      const { id: resourceId, scripts } = await readResourceScripts(data, bits), resource = this.resources.get(resourceId);
      if (!resource || scripts.length !== resource.noCacheCount) throw Error('Resource scripts arrived without matching resource metadata');
      resource.scripts = [];
      for (const script of scripts) {
        const digest = await crypto.subtle.digest('SHA-256', script.code);
        resource.scripts.push({ name: script.name, bytes: script.code.length,
          sha256: Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('') });
        this.withString(resource.runtime, script.name, filename => {
          const pointer = resource.runtime._malloc(script.code.length);
          if (!pointer) throw Error('Lua script allocation failed');
          try { resource.runtime.HEAPU8.set(script.code, pointer); this.checkLua(resource.runtime, resource.runtime._mta_lua_run(pointer, script.code.length, filename)); }
          finally { resource.runtime._free(pointer); }
        });
      }
      resource.started = true; this.emit(resource, 'onClientResourceStart', resource.root, false);
      this.send(resourceStarted(resource.id, resource.generation)); this.stats.resourceAcks++; this.stats.luaStarts++;
      return;
    }
    if (id === 180) {
      const event = readEvent(data, bits);
      for (const resource of this.resources.values()) if (resource.started && resource.root === event.source) {
        this.emit(resource, event.name, event.source, true);
        if (event.name === 'websa:serverAck') this.stats.luaAcks++;
      }
      return;
    }
    if (id === 182) { this.stopResource(new Reader(data, bits).uint(2)); return; }
    // World/map details, camera RPCs, vehicles and combat are outside this
    // first controlled on-foot fixture; record every unsupported packet ID.
    this.stats.unknown[id] = (this.stats.unknown[id] || 0) + 1;
  }
  withString(runtime, text, callback) {
    const bytes = new TextEncoder().encode(text), pointer = runtime._malloc(bytes.length + 1);
    if (!pointer) throw Error('Lua string allocation failed');
    runtime.HEAPU8.set(bytes, pointer); runtime.HEAPU8[pointer + bytes.length] = 0;
    try { return callback(pointer); } finally { runtime._free(pointer); }
  }
  checkLua(runtime, result) { if (!result) throw Error(runtime.UTF8ToString(runtime._mta_lua_error())); }
  emit(resource, name, source, remote) {
    this.withString(resource.runtime, name, pointer => this.checkLua(resource.runtime, resource.runtime._mta_lua_emit(pointer, source, remote ? 1 : 0)));
  }
  render() {
    if (this.closed) return;
    try { this.clear(); for (const resource of this.resources.values()) if (resource.started) this.emit(resource, 'onClientRender', this.joined.rootId, false); }
    catch (error) { this.fail(error); }
  }
  stopResource(id) {
    const resource = this.resources.get(id); if (!resource) return;
    if (resource.started) this.emit(resource, 'onClientResourceStop', resource.root, false);
    resource.runtime._mta_lua_close(); this.resources.delete(id);
  }
  fail(error) { this.errors.push(error.message); this.stats.phase = 'error'; this.log('MTA: ' + error.message); this.close(); }
  close() {
    if (this.closed) return; this.closed = true;
    clearInterval(this.timer); clearInterval(this.renderTimer);
    this.transport?.close();
    for (const resource of this.resources.values()) resource.runtime._mta_lua_close();
    this.resources.clear(); this.engine.close();
  }
}
