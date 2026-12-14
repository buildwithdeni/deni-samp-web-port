import { lookup as dnsLookup } from 'node:dns/promises';
import net from 'node:net';
import { randomUUID } from 'node:crypto';
export function parseServer(value) {
  if (typeof value !== 'string' || value.length > 260) throw Error('Enter a server IP or hostname and port.');
  const match = /^([a-zA-Z0-9.-]+)(?::([0-9]{1,5}))?$/.exec(value.trim());
  if (!match) throw Error('Use an IPv4 address or hostname, for example 127.0.0.1:7777.');
  const port = Number(match[2] ?? 7777);
  if (port < 1 || port > 65535) throw Error('The port must be between 1 and 65535.');
  return { host: match[1], port };
}
export function validateNick(nick) {
  if (typeof nick !== 'string' || !/^[A-Za-z0-9_\[\]().$@=]{3,24}$/.test(nick)) throw Error('Use a player name with 3–24 letters, numbers or SA-MP nickname symbols.');
  return nick;
}
export async function resolveLaunch(server, nickname, version = 'dl', relay = 'ws://127.0.0.1:8102', { permitted = () => true, lookup = dnsLookup } = {}) {
  if (!['dl', '037'].includes(version)) throw Error('Choose SA-MP 0.3.DL or 0.3.7.');
  const nick = validateNick(nickname); const { host, port } = parseServer(server);
  let addresses;
  try { addresses = net.isIPv4(host) ? [{ address: host }] : await lookup(host, { family: 4, all: true }); }
  catch { throw Error('Could not resolve that server. Check the address and try again.'); }
  // Multi-address servers may return a different first result on each lookup.
  // Choose a permitted destination before pinning the client and relay to it.
  const address = addresses.find(({ address }) => permitted(address, port))?.address;
  if (!address) throw Error("This server is not allowed by this launcher's optional server allowlist.");
  const params = new URLSearchParams({ connect: `${address}:${port}`, nick, relay, prefetch: '0', sampdebug: '1', dl: version === 'dl' ? '1' : '0', launch: randomUUID() });
  return { url: `/game?${params}`, address, port, nick, version };
}
