import fs from 'node:fs';
import crypto from 'node:crypto';
import { engineTracePlan } from '../engine-trace.mjs';

// This is an inventory, not a claim that named internal functions are safe to
// call. Object layouts, ownership, initialization and the game-thread contract
// still need validation before exposing a multiplayer adapter.
const folder = new URL('../public/b/42d7f764c922/', import.meta.url);
const variants = ['client', 'client_asyncify', 'client_asyncify_ios'];
const results = variants.map(variant => {
  const bytes = fs.readFileSync(new URL(variant + '.wasm', folder));
  const module = new WebAssembly.Module(bytes);
  const names = engineTracePlan(bytes, { fallback: variant !== 'client' }).allNames;
  const candidates = Object.entries(names).filter(([, name]) =>
    /^(CWorld::(?:Add|Remove)\(|CPlayerPed::(?:CPlayerPed|SetupPlayerPed)\(|CStreaming::(?:RequestModel|LoadAllRequestedModels)\()/.test(name));
  return {
    variant,
    sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    exports: WebAssembly.Module.exports(module),
    internalCandidates: candidates.map(([index, name]) => ({ index: Number(index), name })),
    embedsGtaReversedSourcePaths: bytes.includes(Buffer.from('D:/gta-reversed/source/')),
  };
});
console.log(JSON.stringify({
  scope: 'Read-only static inventory; live milestone status is recorded separately in reports/mta-milestone-browser.json.',
  note: 'Internal symbol names alone do not establish a callable multiplayer ABI.',
  variants: results,
}, null, 2));
