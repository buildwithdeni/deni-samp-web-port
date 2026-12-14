import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Static PE inspection only: never loads DLL code or calls its entry points.
const root = new URL('../', import.meta.url);
const profile = process.argv[2] || 'fork-support';
const profiles = {
  'fork-support': { file: 'fork-netc.dll', source: 'https://mirror-cdn.multitheftauto.com/bdata/fork-support/netc.dll', report: 'mta-native-module' },
  release16: { file: 'release16/MTA/netc.dll', source: 'https://github.com/multitheftauto/mtasa-blue/releases/download/v1.6.0/mtasa-1.6.exe', report: 'mta-native-module16' },
};
if (!Object.hasOwn(profiles, profile)) throw Error('Usage: node tools/inspect-mta-native-module.mjs [fork-support|release16]');
const selected = profiles[profile];
const path = fileURLToPath(new URL('../cache/mta-native/' + selected.file, import.meta.url));
const bytes = await fs.readFile(path);
function check(offset, length) {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset + length > bytes.length) throw Error('Truncated native module');
  return offset;
}
const u16 = offset => bytes.readUInt16LE(check(offset, 2));
const u32 = offset => bytes.readUInt32LE(check(offset, 4));
if (u16(0) !== 0x5a4d) throw Error('Expected a Windows PE module');
const pe = u32(0x3c);
if (u32(pe) !== 0x4550) throw Error('Invalid PE header');
const machine = u16(pe + 4), count = u16(pe + 6), optionalSize = u16(pe + 20), optional = pe + 24;
const magic = u16(optional), directories = magic === 0x10b ? optional + 96 : magic === 0x20b ? optional + 112 : null;
if (!directories || count > 96) throw Error('Unsupported PE layout');
const sections = [];
for (let i = 0; i < count; i++) {
  const at = optional + optionalSize + i * 40;
  sections.push({ virtualSize: u32(at + 8), rva: u32(at + 12), rawSize: u32(at + 16), raw: u32(at + 20) });
}
function fileOffset(rva, length = 1) {
  const section = sections.find(s => rva >= s.rva && rva - s.rva + length <= s.rawSize);
  if (!section) throw Error('PE RVA does not map to initialized file data');
  return check(section.raw + rva - section.rva, length);
}
let version = null;
const resourceRva = u32(directories + 16), resourceSize = u32(directories + 20);
if (resourceRva && resourceSize) {
  const base = fileOffset(resourceRva), end = base + resourceSize;
  function resourceOffset(offset, length) {
    if (offset < base || offset + length > end) throw Error('Resource directory bounds exceeded');
    return check(offset, length);
  }
  function entries(relative) {
    const at = resourceOffset(base + relative, 16), n = u16(at + 12) + u16(at + 14);
    if (n > 4096) throw Error('Resource directory entry limit');
    resourceOffset(at + 16, n * 8);
    return Array.from({ length: n }, (_, i) => ({ id: u32(at + 16 + i * 8), value: u32(at + 20 + i * 8) }));
  }
  let entry = entries(0).find(e => e.id === 16);
  for (let depth = 0; entry && (entry.value & 0x80000000); depth++) {
    if (depth > 3) throw Error('Resource directory nesting limit');
    entry = entries(entry.value & 0x7fffffff)[0];
  }
  if (entry) {
    const leaf = resourceOffset(base + entry.value, 16), size = u32(leaf + 4), at = fileOffset(u32(leaf), size);
    if (size < 6 || u16(at) > size) throw Error('Invalid version resource');
    let cursor = at + 6, key = '';
    while (cursor + 2 <= at + size) { const char = u16(cursor); cursor += 2; if (!char) break; key += String.fromCharCode(char); }
    const value = (cursor + 3) & ~3;
    if (key === 'VS_VERSION_INFO' && u16(at + 2) >= 52 && value + 52 <= at + size && u32(value) === 0xfeef04bd) {
      const split = (high, low) => [high >>> 16, high & 65535, low >>> 16, low & 65535];
      version = { file: split(u32(value + 8), u32(value + 12)), product: split(u32(value + 16), u32(value + 20)) };
    }
  }
}
const headers = execFileSync('objdump', ['-p', path], { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
let installer = null;
if (profile === 'release16') {
  const archive = await fs.readFile(new URL('../cache/mta-native/mtasa-1.6.exe', import.meta.url));
  const sha256 = createHash('sha256').update(archive).digest('hex');
  if (sha256 !== '1d62894ef50543f9149c1cf890e70b258b8e961e5df9aedf514ecde17c09c0e4') throw Error('Reviewed installer digest mismatch');
  installer = { sha256, digestSource: 'https://api.github.com/repos/multitheftauto/mtasa-blue/releases/assets/431056475' };
}
const imports = [...headers.matchAll(/DLL Name:\s*(\S+)/g)].map(m => m[1]);
const requiredExports = ['CheckCompatibility', 'InitNetInterface', 'ReleaseNetInterface'];
const exports = requiredExports.filter(name => new RegExp('\\b' + name + '\\b').test(headers));
const report = {
  checkedAt: new Date().toISOString(), scope: 'Static native-module audit only; no execution or remote connection',
  source: selected.source, profile, installer,
  sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length,
  architecture: machine === 0x14c ? 'Windows x86 PE32' : machine === 0x8664 ? 'Windows x64 PE32+' : 'Unknown PE machine ' + machine,
  version, imports, requiredExports, presentExports: exports,
  nativeExecutionTested: false, browserExecutionSupported: false, remoteAdmissionEstablished: false,
  gates: [
    'Match CheckCompatibility and CCoreInterface ABI to the selected MTA 1.6 revision; version resource is not proof of ABI compatibility.',
    'Provide a genuine native MTA core/runtime and its required components; InitNetInterface takes the core object, not a standalone socket configuration.',
    'Qualify real native module operation and identity/check traffic without stubbing successful verification.',
    'Only after native admission works, bridge game packets/resource lifecycle to the browser and test the permitted server.',
  ],
};
if (exports.length !== requiredExports.length) throw Error('Required documented native module exports are missing');
await fs.writeFile(new URL('reports/' + selected.report + '.json', root), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
