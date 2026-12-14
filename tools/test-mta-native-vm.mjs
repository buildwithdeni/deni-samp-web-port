import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url), cache = new URL('../cache/mta-native/', import.meta.url);
const name = 'websa-mta-full-vm-' + randomUUID().slice(0, 8);
const startup = process.argv[2] === 'startup';
if (process.argv[2] && !startup) throw Error('Usage: node tools/test-mta-native-vm.mjs [startup]');
const game = process.env.MTA_NATIVE_GAME_DIR || fileURLToPath(new URL('../../gtasa/', import.meta.url));
const gameMount = startup ? ['--mount', `type=bind,source=${game},target=/gameassets,readonly`] : [];
const preflight = execFileSync('docker', ['run', '--rm', '--network', 'none',
  '--mount', 'type=volume,source=websa-mta-native-vm-rootfs,target=/rootfs,readonly',
  '--mount', 'type=volume,source=websa-mta-native-vm-boot,target=/bootfiles,readonly',
  '--entrypoint', 'sh', 'websa-mta-native-vm:local', '-c',
  'test -s /bootfiles/kernel && test -s /bootfiles/initramfs.gz && sha256sum /rootfs/opt/websa-module/netc.dll' +
  (startup ? ' /rootfs/opt/websa-client/MTA/netc.dll' : '')], { encoding: 'utf8' });
for (const line of preflight.trim().split('\n')) {
  if (!line.startsWith('3794944ba9c6b3bf5a29713de797453513ef7c63629a701bd956c40290e2c7ab ')) throw Error('Guest MTA module hash mismatch; restore the verified artifacts before running');
}
const args = ['run', '--name', name, '--platform', 'linux/arm64', '--network', 'none', '--cap-drop', 'ALL',
  '--security-opt', 'no-new-privileges:true', '--memory', '3g', '--cpus', '2', '--pids-limit', '128',
  '--mount', 'type=volume,source=websa-mta-native-vm-rootfs,target=/rootfs',
  '--mount', 'type=volume,source=websa-mta-native-vm-boot,target=/bootfiles,readonly',
  ...gameMount,
  '--entrypoint', 'qemu-system-x86_64', 'websa-mta-native-vm:local',
  '-machine', 'q35', '-accel', 'tcg,thread=multi', '-cpu', 'Westmere', '-m', '1536', '-smp', '2',
  '-kernel', '/bootfiles/kernel', '-initrd', '/bootfiles/initramfs.gz',
  '-append', 'console=ttyS0 loglevel=3 panic=5' + (startup ? ' websa_mode=startup' : ''), '-display', 'none', '-serial', 'stdio', '-monitor', 'none',
  '-nic', 'none', '-no-reboot', '-virtfs', 'local,path=/rootfs,mount_tag=rootfs,security_model=none,multidevs=remap',
  ...(startup ? ['-audiodev', 'none,id=websaaudio', '-device', 'AC97,audiodev=websaaudio'] : []),
  ...(startup ? ['-virtfs', 'local,path=/gameassets,mount_tag=gameassets,security_model=none,multidevs=remap,readonly=on'] : [])];
const child = spawn('docker', args, { stdio: ['ignore', 'pipe', 'pipe'] });
let output = '', lastLength = 0, timedOut = false;
for (const stream of [child.stdout, child.stderr]) stream.on('data', bytes => {
  output = (output + bytes).slice(-512 * 1024);
  const recent = output.slice(lastLength); lastLength = output.length;
  for (const line of recent.split(/\r?\n/)) if (line.includes('WEBSA_') || line.includes('moduleLoaded') || line.includes('probe-process')) console.log(line.trim());
});
const timer = setTimeout(() => { timedOut = true; try { execFileSync('docker', ['kill', name], { stdio: 'ignore' }); } catch {} }, 300000);
try {
  const [exitCode, signal] = await once(child, 'exit');
  const clean = output.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/\r/g, '');
  const baselineExit = clean.match(/WEBSA_VM_BASELINE_EXIT=(\d+)/);
  const moduleExit = clean.match(/WEBSA_VM_MODULE_EXIT=(\d+)/);
  const prefixUpdate = clean.match(/WEBSA_VM_PREFIX_UPDATE_EXIT=(\d+)/);
  const startupExit = clean.match(/WEBSA_VM_NATIVE_STARTUP_EXIT=(\d+)/);
  let module = null;
  const observed = clean.replace(/\s+/g, '').match(/\{"moduleLoaded":.*?"nativeAdmissionTested":false\}/);
  if (observed) module = JSON.parse(observed[0]);
  const report = { checkedAt: new Date().toISOString(), scope: startup ? 'Offline startup diagnostic of the genuine native MTA client in a full x86 VM; no server connection or browser gateway' : 'Full x86 Linux VM using genuine Wine runtime and unmodified MTA DLL; no network or MTA core initialization',
    runtime: 'x86_64 Westmere guest under ARM64 QEMU TCG', network: 'none', exitCode, signal, timedOut,
    baselineExit: baselineExit ? Number(baselineExit[1]) : null, moduleExit: moduleExit ? Number(moduleExit[1]) : null,
    prefixUpdateExit: prefixUpdate ? Number(prefixUpdate[1]) : null,
    startupExit: startupExit ? Number(startupExit[1]) : null,
    audioCards: clean.match(/WEBSA_VM_AUDIO_BEGIN\n([\s\S]*?)\nWEBSA_VM_AUDIO_END/)?.[1].trim() || null,
    noAntivirusWarningAcknowledged: clean.includes('WEBSA_NO_AV_WARNING_ACKNOWLEDGED'),
    onlineHelpDeclined: clean.includes('WEBSA_ONLINE_HELP_DECLINED'),
    startup, windowText: clean.split('\n').filter(line => /WEBSA_WINDOW_/.test(line)),
    nativeClientGuiReached: clean.includes('CONSENT TO ALLOW DATA SHARING'),
    optionalDataSharingConsentPromptObserved: clean.includes('CONSENT TO ALLOW DATA SHARING'),
    module, finished: clean.includes('WEBSA_VM_FINISHED'), guestKernelFault: /BUG:|Kernel panic/.test(clean), nativeMtaInitializationEstablished: false, remoteAdmissionEstablished: false };
  await fs.writeFile(new URL('full-vm-console.log', cache), output);
  await fs.writeFile(new URL('reports/' + (startup ? 'mta-native-client-startup' : 'mta-native-full-vm') + '.json', root), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
} finally {
  clearTimeout(timer); try { execFileSync('docker', ['rm', '-f', name], { stdio: 'ignore' }); } catch {}
}
