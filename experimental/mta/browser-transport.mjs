// SPDX-License-Identifier: AGPL-3.0-only
import createTransport from './build/mta-transport.js';
import { testTarget } from './targets.mjs';

export async function openLocalMtaTransport({ target = 'fixture' } = {}) {
  const ws = new WebSocket('ws://127.0.0.1:48103' + testTarget(target).path);
  ws.binaryType = 'arraybuffer';
  const socket = { ws, queue: [] };
  ws.addEventListener('message', event => {
    if (!(event.data instanceof ArrayBuffer) || event.data.byteLength > 65507 || socket.queue.length >= 2048) {
      ws.close(1008, 'Invalid or excessive datagrams'); return;
    }
    socket.queue.push(new Uint8Array(event.data));
  });
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { ws.close(); reject(Error('MTA test relay timeout')); }, 5000);
    ws.addEventListener('open', () => { clearTimeout(timeout); resolve(); }, { once: true });
    ws.addEventListener('error', () => { clearTimeout(timeout); reject(Error('MTA test relay unavailable')); }, { once: true });
  });
  let module;
  try {
    module = await createTransport({ mtaSocket: socket });
    if (!module._mta_connect()) throw Error(module.UTF8ToString(module._mta_error()));
  } catch (error) { ws.close(); throw error; }
  return {
    poll() {
      const length = module._mta_poll();
      if (!length) return null;
      const pointer = module._mta_packet_data();
      return { data: module.HEAPU8.slice(pointer, pointer + length), bits: module._mta_packet_bits() };
    },
    send(data, { priority = 0, reliability = 3, channel = 0, bits = data.length * 8 } = {}) {
      if (!(data instanceof Uint8Array) || !data.length || data.length > 1024 * 1024) throw Error('Invalid MTA packet');
      const pointer = module._malloc(data.length);
      if (!pointer) throw Error('MTA packet allocation failed');
      try { module.HEAPU8.set(data, pointer); return !!module._mta_send(pointer, data.length, priority, reliability, channel, bits); }
      finally { module._free(pointer); }
    },
    get connected() { return !!module._mta_connected(); },
    get pendingReliableMessages() { return module._mta_pending(); },
    get error() { return module.UTF8ToString(module._mta_error()); },
    close() { module._mta_close(); ws.close(); socket.queue.length = 0; },
  };
}
