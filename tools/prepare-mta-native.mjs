import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const client = process.argv[2] === 'client';
if (process.argv[2] && !client) throw Error('Usage: node tools/prepare-mta-native.mjs [client]');
const cache = fileURLToPath(new URL('../cache/mta-native/', import.meta.url));
const url = 'https://github.com/multitheftauto/mtasa-blue/releases/download/v1.6.0/mtasa-1.6.exe';
const digest = '1d62894ef50543f9149c1cf890e70b258b8e961e5df9aedf514ecde17c09c0e4';
const expectedModule = '3794944ba9c6b3bf5a29713de797453513ef7c63629a701bd956c40290e2c7ab';
const archive = cache + 'mtasa-1.6.exe';
await fs.mkdir(cache, { recursive: true });
let bytes;
try { bytes = await fs.readFile(archive); }
catch (error) {
  if (error.code !== 'ENOENT') throw error;
  const response = await fetch(url, { signal: AbortSignal.timeout(90000) });
  if (!response.ok) throw Error('Official installer download failed: ' + response.status);
  bytes = Buffer.from(await response.arrayBuffer());
}
if (createHash('sha256').update(bytes).digest('hex') !== digest) throw Error('Official 1.6 installer hash changed; review before replacing the pin');
await fs.writeFile(archive, bytes);
const docker = args => execFileSync('docker', args, { cwd: root, stdio: 'inherit' });
docker(['build', '-f', 'experimental/mta/native/Dockerfile.extract', '-t', 'websa-mta-native-extract:local', 'experimental/mta/native']);
docker(['run', '--rm', '--network', 'none', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges:true',
  '--pids-limit', '128', '--memory', '512m', '--mount', 'type=bind,source=' + cache + ',target=/input',
  'websa-mta-native-extract:local', 'x', '-y', '-o/input/release16', '/input/mtasa-1.6.exe',
  'MTA/netc.dll', 'MTA/pthread.dll', 'MTA/core.dll']);
const module = await fs.readFile(cache + 'release16/MTA/netc.dll');
if (createHash('sha256').update(module).digest('hex') !== expectedModule) throw Error('Extracted networking module hash does not match the reviewed artifact');
console.log('Prepared reviewed official 1.6 native modules in ignored cache; no installer or native DLL code was executed.');
if (client) {
  docker(['run', '--rm', '--network', 'none', '--cap-drop', 'ALL',
    '--mount', 'type=bind,source=' + cache + ',target=/input',
    'websa-mta-native-extract:local', 'x', '-r', '-y', '-o/input/client16', '/input/mtasa-1.6.exe',
    'MTA/*', 'mods/deathmatch/*', 'skins/*', 'Multi Theft Auto.exe']);
  const nativeClientModule = await fs.readFile(cache + 'client16/MTA/netc.dll');
  if (createHash('sha256').update(nativeClientModule).digest('hex') !== expectedModule) throw Error('Native client module hash mismatch');
  console.log('Prepared native client, default GUI skins and game-mode files from the verified installer.');
}
