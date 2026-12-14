import net from 'node:net';
import { lookup } from 'node:dns/promises';

export function isPublicIPv4(address) {
  if (!net.isIPv4(address)) return false;
  const [a,b,c] = address.split('.').map(Number);
  return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113));
}
export async function publicAddress(hostname) {
  const records = net.isIPv4(hostname) ? [{address:hostname}] : await lookup(hostname, {family:4,all:true});
  if (!records.length || records.some(r => !isPublicIPv4(r.address))) throw Error('Only public Internet addresses are allowed.');
  return records[0].address;
}
