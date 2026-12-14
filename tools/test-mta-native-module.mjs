import fs from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url), moduleFolder = fileURLToPath(new URL('../cache/mta-native/release16/MTA', import.meta.url));
const bytes = await fs.readFile(moduleFolder + '/netc.dll');
const hash = createHash('sha256').update(bytes).digest('hex');
if (hash !== '3794944ba9c6b3bf5a29713de797453513ef7c63629a701bd956c40290e2c7ab') throw Error('Native module does not match the reviewed 1.6 artifact');
const name = 'websa-netc-probe-' + randomUUID().slice(0, 8);
const mode = process.argv[2] || 'module';
if (!['module', 'baseline'].includes(mode)) throw Error('Usage: node tools/test-mta-native-module.mjs [module|baseline]');
const wow64 = process.argv[3] === 'wow64';
const program = mode === 'baseline' ? ['cmd', '/c', 'ver'] : ['/module-probe.exe', 'Z:\\module\\netc.dll'];
const args = ['run', '--name', name, '--platform', wow64 ? 'linux/amd64' : 'linux/386', '--network', 'none', '--cap-drop', 'ALL',
  '--security-opt', 'no-new-privileges:true', '--pids-limit', '256', '--memory', '1g', '--cpus', '2',
  '--mount', 'type=bind,source=' + moduleFolder + ',target=/module,readonly',
  '--entrypoint', 'timeout', wow64 ? 'websa-mta-native-wow64:local' : 'websa-mta-native-probe:local', '75s',
  'xvfb-run', '-a', 'wine', ...program];
const child = spawn('docker', args, { stdio: ['ignore', 'pipe', 'pipe'] });
let stdout = '', stderr = '', timedOut = false;
child.stdout.on('data', b => { stdout = (stdout + b).slice(-24000); });
child.stderr.on('data', b => { stderr = (stderr + b).slice(-24000); });
const timer = setTimeout(() => { timedOut = true; try { execFileSync('docker', ['kill', name], { stdio: 'ignore' }); } catch {} }, 90000);
try {
  const [exitCode, signal] = await once(child, 'exit');
  let observation = null;
  for (const line of stdout.split(/\r?\n/)) {
    try { const value = JSON.parse(line); if ('moduleLoaded' in value) observation = value; } catch {}
  }
  const report = {
    checkedAt: new Date().toISOString(), scope: mode === 'baseline' ? 'Isolated Windows command baseline; no DLL probe or network' : 'Isolated load-only probe of unmodified official 1.6 netc.dll; no core initialization and no network',
    mode, runtime: wow64 ? 'Wine WoW64 on Linux amd64' : 'Wine32 on Linux i386', moduleSha256: hash, network: 'none', exitCode, signal, timedOut: timedOut || exitCode === 124, observation, stdout, stderr,
    nativeMtaInitializationEstablished: false, remoteAdmissionEstablished: false,
  };
  await fs.writeFile(new URL('reports/' + (mode === 'baseline' ? 'mta-native-baseline' : 'mta-native-execution') + (wow64 ? '-wow64' : '') + '.json', root), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
} finally {
  clearTimeout(timer);
  try { execFileSync('docker', ['rm', '-f', name], { stdio: 'ignore' }); } catch {}
}
