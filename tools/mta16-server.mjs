import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { stressResource } from './mta-stress-resource.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const cache = path.join(root, 'cache/mta16-milestone');
const container = 'websa-mta16-milestone';
const image = 'websa-mta16-milestone:24159';
const relay = 'websa-mta16-relay';
const run = (cmd, args, options = {}) => execFileSync(cmd, args, { stdio: 'inherit', ...options });
const archives = [
  ['server.tar.gz', 'https://linux.multitheftauto.com/dl/multitheftauto_linux_arm64.tar.gz', 'a60c59c68066bc78b4f4c9d87e316df2267b1fbb7748dfa8a978fb7eb42a5376'],
  ['baseconfig.tar.gz', 'https://linux.multitheftauto.com/dl/baseconfig.tar.gz', '161beb7823bc77df9952339e6e7048c61a426bd186ff6313e1e50b3b61804465'],
];
function hasContainer(name) {
  try { run('docker', ['inspect', name], { stdio: 'ignore' }); return true; }
  catch (error) { if (error.status === 1) return false; throw error; }
}
function stopContainer(name) {
  run('docker', ['stop', '-t', '5', name]);
  run('docker', ['rm', name]);
}

async function prepare() {
  await fs.mkdir(cache, { recursive: true });
  for (const [name, url, expected] of archives) {
    const destination = path.join(cache, name);
    let bytes;
    try { bytes = await fs.readFile(destination); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      const response = await fetch(url, { signal: AbortSignal.timeout(90000) });
      if (!response.ok) throw Error(`Download failed: ${response.status} ${url}`);
      bytes = Buffer.from(await response.arrayBuffer());
    }
    const hash = createHash('sha256').update(bytes).digest('hex');
    if (hash !== expected) throw Error(`${name}: expected pinned SHA256 ${expected}, got ${hash}. Review upstream changes before updating this pin.`);
    await fs.writeFile(destination, bytes);
    run('tar', ['-xzf', destination, '-C', cache]);
  }
  const server = path.join(cache, 'multitheftauto_linux_arm64');
  const mod = path.join(server, 'mods/deathmatch');
  await fs.cp(path.join(cache, 'baseconfig'), mod, { recursive: true });
  let config = await fs.readFile(path.join(mod, 'mtaserver.conf'), 'utf8');
  function setting(name, value) {
    const expression = new RegExp(`<${name}>[^<]*</${name}>`, 'g');
    if (!expression.test(config)) throw Error(`Missing server setting: ${name}`);
    config = config.replace(expression, `<${name}>${value}</${name}>`);
  }
  setting('servername', 'WebSA local MTA 1.6 milestone');
  setting('serverport', '22003');
  setting('httpport', '22005');
  setting('maxplayers', '4');
  setting('ase', '0');
  setting('donotbroadcastlan', '1');
  // This controlled fixture admits our explicitly identified custom build.
  // Keep native checks intact; do not impersonate an official release to meet
  // a public server's higher minimum-version policy.
  setting('minclientversion', '1.6.0-1.00000.0');
  setting('minclientversion_auto_update', '0');
  // Retain stock networking and anti-cheat configuration. Only our test
  // resource starts; unrelated default gamemodes would change spawn behavior.
  config = config.replace(/<resource\s[^>]*\/>/g, '');
  config = config.replace('</config>', '<resource src="milestone" startup="1" protected="0" />\n</config>');
  await fs.writeFile(path.join(mod, 'mtaserver.conf'), config);
  const resources = path.join(mod, 'resources');
  await fs.mkdir(resources, { recursive: true });
  await fs.cp(path.join(root, 'test-server/mta/milestone'), path.join(resources, 'milestone'), { recursive: true });
  await fs.writeFile(path.join(server, 'Dockerfile'), [
    'FROM ubuntu:24.04',
    'WORKDIR /mta',
    'COPY . /mta',
    'ENTRYPOINT ["./mta-server-arm64", "-n", "-u"]',
    '',
  ].join('\n'));
  run('docker', ['build', '--platform', 'linux/arm64', '-t', image, server]);
  console.log('Prepared stock MTA 1.6 build 24159 with the milestone resource.');
}

const action = process.argv[2];
try {
  if (action === 'prepare') await prepare();
  else if (action === 'start') {
    const observerArgs = process.env.MTA_NET_OBSERVER === '1' ? [
      '--mount', `type=bind,source=${path.join(root, 'experimental/mta/build/net-observer.so')},target=/trace/net-observer.so,readonly`,
      '-e', 'LD_PRELOAD=/trace/net-observer.so',
    ] : [];
    run('docker', ['run', '-di', '--platform', 'linux/arm64', '--name', container, ...observerArgs,
      '-p', '127.0.0.1:22003:22003/udp', '-p', '127.0.0.1:22005:22005/tcp',
      '-p', '127.0.0.1:48103:48103/tcp', image]);
    console.log('Local fixture: 127.0.0.1:22003. Start the separate experimental relay and browser lab to connect.');
  } else if (action === 'relay-start') {
    run('docker', ['run', '-d', '--name', relay, '--network', 'container:' + container,
      '--mount', `type=bind,source=${path.join(root, 'experimental/mta')},target=/work,readonly`,
      '--mount', `type=bind,source=${path.join(root, 'node_modules')},target=/node_modules,readonly`,
      '-w', '/work', 'node:24-alpine', 'node', 'relay.mjs']);
  } else if (action === 'restart-resource') {
    run('docker', ['exec', container, 'sh', '-c', 'printf "restart milestone\\n" > /proc/1/fd/0']);
  } else if (action === 'stress-start') {
    const folder = path.join(cache, 'transport_stress');
    await fs.mkdir(folder, { recursive: true });
    for (const [name, contents] of Object.entries(stressResource())) await fs.writeFile(path.join(folder, name), contents);
    run('docker', ['cp', folder, container + ':/mta/mods/deathmatch/resources/']);
    run('docker', ['exec', container, 'sh', '-c', 'printf "refresh\\nstart transport_stress\\n" > /proc/1/fd/0']);
  } else if (action === 'stress-stop') {
    run('docker', ['exec', container, 'sh', '-c', 'printf "stop transport_stress\\n" > /proc/1/fd/0']);
  } else if (action === 'relay-stop') {
    if (hasContainer(relay)) stopContainer(relay);
  } else if (action === 'stop') {
    if (hasContainer(relay)) stopContainer(relay);
    stopContainer(container);
  } else if (action === 'logs') run('docker', ['logs', '--tail', '100', container]);
  else if (action === 'status') run('docker', ['inspect', '--format', '{{json .State}}', container]);
  else throw Error('Usage: node tools/mta16-server.mjs prepare|start|relay-start|relay-stop|restart-resource|stress-start|stress-stop|logs|status|stop');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
