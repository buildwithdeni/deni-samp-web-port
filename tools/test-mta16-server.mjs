import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const name = 'websa-mta16-smoke-' + randomUUID().slice(0, 8);
const docker = args => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
let created = false;
try {
  docker(['run', '-d', '--network', 'none', '--platform', 'linux/arm64', '--name', name, 'websa-mta16-milestone:24159']);
  created = true;
  let logs = '';
  for (let attempt = 0; attempt < 60; attempt++) {
    logs = docker(['logs', name]);
    if (logs.includes('Server started and is ready to accept connections!')) break;
    const state = JSON.parse(docker(['inspect', '--format', '{{json .State}}', name]));
    assert.equal(state.Running, true, logs);
    await delay(250);
  }
  assert.match(logs, /Resources: 1 loaded, 0 failed/);
  assert.match(logs, /server-resource-started version=1\.6\.0-9\.24159\.0/);
  assert.match(logs, /client-lua-syntax-ok \(not client execution\)/);
  assert.match(logs, /Server started and is ready to accept connections!/);
  assert.doesNotMatch(logs, /(?:ERROR:|SCRIPT ERROR|Loading script failed)/);
  assert.doesNotMatch(logs, /client-lua-ready player=|server-observed-movement player=/,
    'No browser has connected; these must never be synthesized by startup checks');
  console.log('PASS: stock MTA 1.6.0-9.24159.0 boots offline, loads the test resource, and compiles client Lua.');
  console.log('NOT TESTED: browser admission, rendering/spawn, player sync, or actual client Lua execution.');
} finally {
  if (created) docker(['rm', '-f', name]);
}
