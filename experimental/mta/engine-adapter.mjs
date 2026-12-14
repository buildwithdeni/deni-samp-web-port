// SPDX-License-Identifier: AGPL-3.0-only
// This layout belongs only to the pinned desktop engine used by the lab.
export class EngineAdapter {
  constructor(api, module, sourceHash) {
    if (sourceHash !== 'cdddee8327ecc32abfe9807fa41096fe76883694f222d9183f66547704684ec5') throw Error('Unsupported engine memory layout');
    this.api = api; this.module = module; this.replicas = new Map(); this.spares = []; this.keys = new Set();
    this.vector = module._malloc(12);
    addEventListener('keydown', event => this.keys.add(event.code));
    addEventListener('keyup', event => this.keys.delete(event.code));
    addEventListener('blur', () => this.keys.clear());
  }
  get view() { return new DataView(this.module.HEAPU8.buffer); }
  valid(pointer, bytes = 1988) {
    if (!Number.isInteger(pointer) || pointer < 4096 || pointer + bytes > this.view.byteLength) throw Error('Invalid engine entity pointer');
    return pointer;
  }
  localPed() { const v = this.view; const players = this.valid(v.getUint32(15774336, true), 400); return this.valid(v.getUint32(players, true)); }
  positionPointer(ped) { const matrix = this.view.getUint32(ped + 20, true); return matrix ? this.valid(matrix, 60) + 48 : ped + 4; }
  snapshot() {
    const ped = this.localPed(), v = this.view, position = this.positionPointer(ped);
    const floats = address => [0, 1, 2].map(axis => v.getFloat32(address + axis * 4, true));
    return { position: floats(position), heading: v.getFloat32(ped + 1372, true), health: v.getFloat32(ped + 1344, true),
      armor: v.getFloat32(ped + 1352, true), velocity: floats(ped + 68), grounded: !!(v.getUint8(ped + 1132) & 1),
      keys: { flags: 0, x: (this.keys.has('KeyD') ? 127 : 0) - (this.keys.has('KeyA') ? 127 : 0),
        y: (this.keys.has('KeyS') ? 127 : 0) - (this.keys.has('KeyW') ? 127 : 0) } };
  }
  setPosition(ped, position, heading = 0) {
    this.valid(ped);
    if (position.length !== 3 || !position.every(value => Number.isFinite(value) && Math.abs(value) < 8190)) throw Error('Unsupported world position');
    this.api.mta_world_remove(ped);
    const address = this.positionPointer(ped), v = this.view;
    position.forEach((value, axis) => v.setFloat32(address + axis * 4, value, true));
    // CWorld::Add also updates the RenderWare frame. Do not call the retained
    // UpdateRwFrame symbol: this optimized build changed that function's ABI
    // to accept the RenderWare object, despite its original debug name.
    this.api.mta_world_add(ped);
  }
  spawnLocal(spawn) {
    if (spawn.model !== 0 || spawn.interior !== 0 || spawn.dimension !== 0) throw Error('Spawn is outside the milestone engine profile');
    const ped = this.localPed();
    if (this.view.getUint16(ped + 34, true) !== 0) throw Error('Milestone requires the original CJ local player');
    this.setPosition(ped, spawn.position, spawn.heading);
  }
  updateReplica(state) {
    let replica = this.replicas.get(state.id);
    if (!replica) {
      if (this.replicas.size >= 4) throw Error('Milestone replica capacity exceeded');
      let ped = this.spares.pop();
      if (ped) this.api.mta_world_add(ped);
      else {
        state.position.forEach((value, axis) => this.view.setFloat32(this.vector + axis * 4, value, true));
        ped = this.api.mta_add_ped(4, 7, this.vector, 0); this.valid(ped);
      }
      replica = { ped, target: state.position, received: performance.now() }; this.replicas.set(state.id, replica);
    }
    replica.target = state.position; replica.received = performance.now();
    this.setPosition(replica.ped, state.position, state.heading);
    const v = this.view; state.velocity?.forEach((value, axis) => v.setFloat32(replica.ped + 68 + axis * 4, value, true));
  }
  removeReplica(id) {
    const replica = this.replicas.get(id); if (!replica) return;
    this.api.mta_world_remove(replica.ped); this.replicas.delete(id); this.spares.push(replica.ped);
    // Reuse a bounded pool during this page session. These native civilian
    // allocations have no verified deleting-destructor ABI yet.
  }
  close() {
    for (const replica of this.replicas.values()) this.api.mta_world_remove(replica.ped);
    this.replicas.clear(); this.module._free(this.vector);
    // Native ped allocations are reclaimed by the required page/session reload.
    // A reusable-session allocator/destructor adapter remains future work.
  }
}
