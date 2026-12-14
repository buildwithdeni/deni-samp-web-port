import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID, createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const cache = fileURLToPath(new URL('../cache/mta-native/', import.meta.url));
const startup = process.argv[2] === 'startup';
const game = process.env.MTA_NATIVE_GAME_DIR || fileURLToPath(new URL('../../gtasa/', import.meta.url));
if (startup) {
  const verdana = process.env.MTA_NATIVE_VERDANA_FONT || '/System/Library/Fonts/Supplemental/Verdana.ttf';
  await fs.mkdir(cache + 'runtime-fonts', { recursive: true });
  await fs.copyFile(verdana, cache + 'runtime-fonts/verdana.ttf');
}
const startupMounts = startup ? [
  '--mount', `type=bind,source=${cache}client16,target=/client16,readonly`,
  '--mount', `type=bind,source=${game},target=/gameassets,readonly`,
  '--mount', `type=bind,source=${cache}runtime-fonts,target=/runtime-fonts,readonly`,
] : [];
const moduleBytes = await fs.readFile(cache + 'release16/MTA/netc.dll');
if (createHash('sha256').update(moduleBytes).digest('hex') !== '3794944ba9c6b3bf5a29713de797453513ef7c63629a701bd956c40290e2c7ab') throw Error('Native VM requires the unchanged reviewed MTA 1.6 module');
const rootVolume = 'websa-mta-native-vm-rootfs', bootVolume = 'websa-mta-native-vm-boot';
const docker = args => execFileSync('docker', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
for (const name of [rootVolume, bootVolume]) {
  let existing;
  try { existing = JSON.parse(docker(['volume', 'inspect', name]))[0]; } catch {}
  if (existing && existing.Labels?.['websa.mta.vm'] !== '1') throw Error('Refusing unrelated Docker volume: ' + name);
  if (!existing) docker(['volume', 'create', '--label', 'websa.mta.vm=1', name]);
}
let prepared = false;
try { docker(['run', '--rm', '--platform', 'linux/arm64', '--mount', `type=volume,source=${rootVolume},target=/rootfs`, 'ubuntu:24.04', 'test', '-f', '/rootfs/.websa-rootfs-prepared']); prepared = true; } catch {}
if (!prepared) {
  const space = await fs.statfs(root);
  if (space.bavail * space.bsize < 4 * 1024 ** 3) throw Error('At least 4 GiB free space is required before exporting the isolated guest filesystem');
  const source = 'websa-mta-root-export-' + randomUUID().slice(0, 8);
  docker(['create', '--name', source, '--platform', 'linux/amd64', 'websa-mta-native-wow64:local']);
  try {
    const unpack = spawn('docker', ['run', '--rm', '-i', '--platform', 'linux/arm64', '--mount', `type=volume,source=${rootVolume},target=/rootfs`, 'ubuntu:24.04', 'tar', '-xpf', '-', '-C', '/rootfs'], { stdio: ['pipe', 'ignore', 'pipe'] });
    const exporter = spawn('docker', ['export', source], { stdio: ['ignore', 'pipe', 'pipe'] });
    let errors = ''; unpack.stderr.on('data', b => { errors = (errors + b).slice(-4000); }); exporter.stderr.on('data', b => { errors = (errors + b).slice(-4000); });
    unpack.stdin.on('error', () => {}); exporter.stdout.pipe(unpack.stdin);
    const exits = await Promise.all([once(exporter, 'exit'), once(unpack, 'exit')]);
    if (exits.some(([code]) => code !== 0)) throw Error('Root filesystem export failed: ' + errors);
    docker(['run', '--rm', '--platform', 'linux/arm64', '--mount', `type=volume,source=${rootVolume},target=/rootfs`, 'ubuntu:24.04', 'touch', '/rootfs/.websa-rootfs-prepared']);
  } finally { try { docker(['rm', '-f', source]); } catch {} }
}
console.log(docker(['run', '--rm', '--platform', 'linux/arm64', '--network', 'none', '--cap-drop', 'ALL',
  '--security-opt', 'no-new-privileges:true', '--mount', `type=volume,source=${rootVolume},target=/rootfs`,
  '--mount', `type=volume,source=${bootVolume},target=/bootfiles`,
  '--mount', `type=bind,source=${cache}release16/MTA,target=/module,readonly`, ...startupMounts, 'websa-mta-native-vm:local']).trim());
