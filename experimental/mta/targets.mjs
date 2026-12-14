// SPDX-License-Identifier: AGPL-3.0-only
// Explicit test destinations only. The remote endpoint was supplied by the
// user with permission to test; browsers cannot provide arbitrary hosts/ports.
export const targets = Object.freeze({
  fixture: Object.freeze({ host: '127.0.0.1', port: 22003, path: '/mta' }),
  'authorized-test': Object.freeze({ host: '149.202.89.86', port: 22005, path: '/mta/authorized-test' }),
  'requested-test': Object.freeze({ host: '95.217.106.46', port: 25879, path: '/mta/requested-test' }),
});
export function testTarget(id = 'fixture') {
  if (!Object.hasOwn(targets, id)) throw Error('Unknown MTA test target');
  return targets[id];
}
