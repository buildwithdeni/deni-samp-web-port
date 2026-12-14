// SPDX-License-Identifier: AGPL-3.0-only
import http from 'node:http';
import dgram from 'node:dgram';
import { WebSocketServer } from 'ws';
import { targets } from './targets.mjs';

// Dedicated test relay: no arbitrary destinations and no production SA:MP path.
const origins = new Set(['http://127.0.0.1:48102', 'http://127.0.0.1:48105']);
const server = http.createServer((_req, res) => { res.writeHead(404); res.end(); });
const sockets = new WebSocketServer({ noServer: true, maxPayload: 65507, perMessageDeflate: false });
server.on('upgrade', (req, socket, head) => {
  const target = Object.values(targets).find(target => target.path === req.url);
  if (!target || !origins.has(req.headers.origin) || sockets.clients.size >= 4) {
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return;
  }
  sockets.handleUpgrade(req, socket, head, ws => sockets.emit('connection', ws, target));
});
sockets.on('connection', (ws, target) => {
  const udp = dgram.createSocket('udp4');
  let ready = false, closed = false, count = 0, bytes = 0, windowStart = Date.now();
  const queued = [];
  udp.on('error', () => ws.close(1011, 'UDP failure'));
  udp.on('message', message => {
    if (ws.readyState !== 1) return;
    if (ws.bufferedAmount > 2097152) { ws.close(1008, 'Slow receiver'); return; }
    ws.send(message);
  });
  udp.connect(target.port, target.host, () => { if (closed) return; ready = true; for (const data of queued) udp.send(data); queued.length = 0; });
  ws.on('message', (data, binary) => {
    if (!binary || closed) return;
    if (Date.now() - windowStart > 1000) { windowStart = Date.now(); count = bytes = 0; }
    count++; bytes += data.length;
    if (count > 1000 || bytes > 2097152) { ws.close(1008, 'Rate limit'); return; }
    if (ready) udp.send(data);
    else if (queued.length < 32) queued.push(data);
    else ws.close(1008, 'Opening queue full');
  });
  ws.on('error', () => {});
  ws.on('close', () => { closed = true; udp.close(); });
});
server.listen(48103, '0.0.0.0', () => console.log('Loopback-target MTA test relay ready on 48103'));
