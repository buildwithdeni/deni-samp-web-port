import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const policy = fs.readFileSync(new URL('../public/mobile-runtime-policy.js', import.meta.url), 'utf8');
function launch(userAgent, search = '', {saved = false, blocked = false, touches = 0} = {}) {
  const storage = new Map(saved ? [['denisamp.mobile.graphicsRecovery', '1']] : []);
  const context = vm.createContext({
    URL, navigator: {userAgent, maxTouchPoints: touches},
    location: {href: `https://game.example/game?connect=51.254.178.238:7777${search}`},
    history: {state: null, replaceState(_state, _title, url) { context.location.href = url; }},
    sessionStorage: {
      getItem(key) { if (blocked) throw Error('Storage unavailable'); return storage.get(key); },
      setItem(key, value) { if (blocked) throw Error('Storage unavailable'); storage.set(key, value); }
    }
  });
  vm.runInContext(policy, context);
  return {context, storage, params: new URL(context.location.href).searchParams};
}
const desktop = launch('Macintosh');
assert.equal(desktop.context.deniMobileRuntime, undefined);
assert.equal(desktop.params.has('fpslimit'), false);
for (const [ua, touches] of [['Android', 1], ['iPhone', 1], ['Macintosh', 5]]) {
  const {context, params, storage} = launch(ua, '', {touches});
  assert.equal(params.get('fpslimit'), '30');
  assert.equal(params.get('mobilequality'), '1');
  assert.equal(params.get('lowmem'), '1');
  assert.equal(params.get('connect'), '51.254.178.238:7777');
  assert.equal(context.deniMobileRuntime.pixelBudget, ua === 'Android' ? 750000 : 480000);
  if (ua !== 'Android') {
    assert.equal(params.get('memmax'), '384');
    assert.equal(params.get('autoscale'), '0');
    assert.equal(context.deniMobileRuntime.initialMemoryMB, 128);
    assert.equal(context.deniMobileRuntime.chunkCacheMB, 24);
  }
  context.deniMobileRuntime.recordGraphicsLoss();
  assert.equal(storage.get('denisamp.mobile.graphicsRecovery'), '1');
}
assert.equal(launch('iPhone', '', {saved: true}).context.deniMobileRuntime.pixelBudget, 320000);
const explicit = launch('Android', '&fpslimit=60&lowmem=0&mobilequality=0');
assert.equal(explicit.params.get('fpslimit'), '60');
assert.equal(explicit.params.get('lowmem'), '0');
assert.equal(explicit.params.get('mobilequality'), '0');
launch('iPhone', '', {blocked: true}).context.deniMobileRuntime.recordGraphicsLoss();

// Exercise the actual engine context-loss callback: a phone must never reload itself.
const html = fs.readFileSync(new URL('../public/game.html', import.meta.url), 'utf8');
const start = html.indexOf('N.addEventListener("webglcontextlost",');
assert.ok(start > 0);
const end = html.indexOf('})}const ia=', start);
assert.ok(end > start);
const callback = html.slice(start + 'N.addEventListener("webglcontextlost",'.length, end + 1);
for (const losses of [[{cause: 'visible'}], [{cause: 'visible'}, {cause: 'visible'}], [{}, {}, {}]]) {
  const notices = [];
  const context = launch('iPhone').context;
  Object.assign(context, {
    y: false, document: {hidden: false}, r: {}, v: () => 0, f: () => [],
    A: () => losses, _: () => {}, notsaFunnel: () => {},
    N: {width: 1000, height: 750}, k: (...args) => notices.push(args),
    setTimeout: () => assert.fail('Mobile graphics loss scheduled an automatic reload')
  });
  vm.runInContext(`(${callback})()`, context);
  assert.equal(notices.length, 1);
  assert.equal(notices[0][2], true, 'Recovery must offer a manual reload');
  assert.equal(context.sessionStorage.getItem('denisamp.mobile.graphicsRecovery'), '1');
}
console.log('PASS: phone defaults, desktop preservation, explicit settings, blocked storage, and manual graphics recovery.');

// A browser restart of one launch waits before the engine starts again.
const guard = fs.readFileSync(new URL('../public/mobile-session-guard.js', import.meta.url), 'utf8');
const phone = launch('iPhone', '&launch=test-session').context;
let panel;
const retry = {focus() {}, onclick: null};
phone.document = {
  readyState: 'complete', body: {append(element) {panel = element;}},
  createElement() {return {style: {}, setAttribute() {}, querySelector() {return retry;}, remove() {this.removed = true;}};}
};
phone.setInterval = () => 1;
vm.runInContext(guard, phone);
assert.equal(phone.deniMobileRuntime.ready, undefined, 'First launch should start normally');
vm.runInContext(guard, phone);
assert.ok(phone.deniMobileRuntime.ready, 'Restart should pause engine startup');
let resumed = false;
phone.deniMobileRuntime.ready.then(() => {resumed = true;});
await Promise.resolve();
assert.equal(resumed, false);
assert.equal(new URL(phone.location.href).searchParams.get('memmax'), '320');
assert.equal(phone.deniMobileRuntime.pixelBudget, 320000);
assert.equal(panel.id, 'mobile-restart-recovery');
retry.onclick();
await Promise.resolve();
assert.equal(resumed, true, 'Explicit retry should release the engine startup gate');
phone.location.href = phone.location.href.replace('launch=test-session', 'launch=new-session');
phone.deniMobileRuntime.ready = undefined;
vm.runInContext(guard, phone);
assert.equal(phone.deniMobileRuntime.ready, undefined, 'A fresh launch from the launcher must not be blocked');
const noStorage = launch('iPhone', '&launch=test-session', {blocked:true}).context;
noStorage.setInterval = () => 1;
vm.runInContext(guard, noStorage);
console.log('PASS: iPhone restart gate, manual retry, fresh launch, and unavailable session storage.');
