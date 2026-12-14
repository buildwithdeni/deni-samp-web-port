// SPDX-License-Identifier: AGPL-3.0-only
// An origin-scoped browser installation identifier, not a Windows hardware
// serial or native attestation. Never rotate it automatically on rejection.
export function installationId() {
  const key = 'websa.mta.custom-installation.v1';
  let id;
  try {
    id = localStorage.getItem(key);
    if (id !== null && !/^[A-F0-9]{32}$/.test(id)) throw Error('Invalid stored MTA installation identity');
    if (id === null) {
      id = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
      localStorage.setItem(key, id);
      if (localStorage.getItem(key) !== id) throw Error('MTA installation identity was not saved');
    }
  } catch (error) { throw Error('Persistent browser identity unavailable: ' + error.message); }
  return id;
}
