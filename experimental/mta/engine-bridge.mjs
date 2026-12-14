// SPDX-License-Identifier: AGPL-3.0-only
import crypto from 'node:crypto';
import { engineTracePlan } from '../../engine-trace.mjs';

// Experimental additive exports only. No production binary is overwritten and
// no constructor is called by this module. Callers must validate game state.
export const bridgeFunctions = {
  mta_player_coords: 'FindPlayerCoors(int)',
  mta_request_model: 'CStreaming::RequestModel(int, int)',
  mta_add_ped: 'CPopulation::AddPed(ePedType, eModelID, CVector const&, bool)',
  mta_world_add: 'CWorld::Add(CEntity*)',
  mta_world_remove: 'CWorld::Remove(CEntity*)',
};
const uint = (bytes, cursor) => {
  let value = 0;
  for (let shift = 0; shift < 35; shift += 7) {
    const byte = bytes[cursor.at++];
    if (byte === undefined) throw Error('Truncated WASM integer');
    value += (byte & 127) * 2 ** shift;
    if (!(byte & 128)) return value;
  }
  throw Error('Invalid WASM integer');
};
const leb = value => {
  const bytes = [];
  do { const byte = value & 127; value = Math.floor(value / 128); bytes.push(byte | (value ? 128 : 0)); } while (value);
  return Buffer.from(bytes);
};
const string = text => Buffer.concat([leb(Buffer.byteLength(text)), Buffer.from(text)]);

export function addEngineBridge(input, { expectedHash, fallback = false, functions = bridgeFunctions } = {}) {
  const digest = crypto.createHash('sha256').update(input).digest('hex');
  if (!expectedHash || digest !== expectedHash) throw Error('Experimental engine source hash mismatch');
  const plan = engineTracePlan(input, { fallback });
  const existing = WebAssembly.Module.exports(new WebAssembly.Module(input));
  const records = Object.entries(functions).map(([name, symbol]) => {
    if (existing.some(entry => entry.name === name)) throw Error('Engine bridge export already present');
    const matches = Object.entries(plan.allNames).filter(([, value]) => value === symbol);
    if (matches.length !== 1) throw Error(`Expected one ${symbol}, found ${matches.length}`);
    return { name, symbol, index: Number(matches[0][0]) };
  });
  const out = [input.subarray(0, 8)];
  let found = false;
  for (const section of plan.all) {
    if (section.id !== 7) { out.push(input.subarray(section.start, section.end)); continue; }
    found = true;
    const cursor = { at: section.payload };
    const count = uint(input, cursor);
    const added = records.map(record => Buffer.concat([string(record.name), Buffer.from([0]), leb(record.index)]));
    const payload = Buffer.concat([leb(count + records.length), input.subarray(cursor.at, section.end), ...added]);
    out.push(Buffer.from([7]), leb(payload.length), payload);
  }
  if (!found) throw Error('Engine export section missing');
  const bytes = Buffer.concat(out);
  if (!WebAssembly.validate(bytes)) throw Error('Invalid experimental engine');
  return { bytes, records, sourceHash: digest, outputHash: crypto.createHash('sha256').update(bytes).digest('hex') };
}
