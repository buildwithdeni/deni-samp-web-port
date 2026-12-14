# Browser MTA 1.6 experiment

The core local milestone is working: two Chromium clients join an official
MTA 1.6 server, spawn in the existing GTA WASM engine, exchange on-foot position
sync, and execute a server-delivered Lua resource with bidirectional events.
The full keyboard/restart/reconnect acceptance test has also passed.

This is a controlled development backend, not general public-server support.
The production SA:MP launcher, relay and stored GTA engine binaries are unchanged.

## Run the experiment

From the `denisamp` directory, with Docker running:

```sh
node tools/mta16-server.mjs prepare
docker build -f experimental/mta/Dockerfile.dev -t websa-mta-dev:local experimental/mta
docker run --rm -v "$PWD/experimental/mta:/work" websa-mta-dev:local sh build-transport.sh
docker run --rm -v "$PWD/experimental/mta:/work" websa-mta-dev:local sh build-lua.sh
node tools/mta16-server.mjs start
node tools/mta16-server.mjs relay-start
node experimental/mta/server.mjs
```

Open http://127.0.0.1:48102/?nick=BrowserPlayer in desktop Chromium with JSPI.
Use different browser profiles/private windows and nicknames for two clients.
Tabs in the same profile share the persistent installation identity, so a
server may refuse simultaneous connections. Click the canvas and use WASD.
The fixture admits at most four players; the relay accepts only its local test
origins. A page reload is required to start a fresh GTA/session instance.
The server is Linux ARM64; other Docker hosts may need ARM64 emulation.

Rebuilding the resource requires `prepare`, then stopping and starting the
server and relay again. While running, restart just the resource with:

```sh
node tools/mta16-server.mjs restart-resource
node tools/mta16-server.mjs logs
node tools/mta16-server.mjs stop
```

The last command stops both containers. Stop the browser lab with Ctrl-C.
Build products are ignored under `experimental/mta/build/`; downloads and
scratch data are ignored under `cache/`. No new Rockstar assets are included.

## Verification and scope

Run the full browser acceptance test against the running fixture and relay:

```sh
node tools/test-mta-milestone-browser.mjs
```

Playwright and its Chromium browser must be installed. `PLAYWRIGHT_MODULE`
can point to an existing Playwright ESM entry. The test starts/stops its own
lab HTTP server; do not run a second lab server on port 48102 during the test.
It uses SwiftShader in headless Chromium, so rendering is slower than a normal
GPU browser. `MTA_ONE_CLIENT=1` runs only the shorter single-client diagnostic;
it does not establish milestone completion.

The integration test records real browser state and server logs in
`reports/mta-milestone-browser.json`. It requires actual game admission,
native spawn, actual client Lua execution, a server acknowledgement drawn by
that Lua, two-way replication, native keyboard movement observed by the server,
resource restart with one remaining Lua VM, peer disconnect/reconnect, bounded
replica reuse and no browser runtime errors. Screenshots are written to
`cache/mta-dev/milestone-client-{1,2}.png`.

Other checks:

```sh
node tools/test-mta-engine-bridge.mjs
node tools/test-mta16-join-codec.mjs
node tools/test-mta-resource-codec.mjs
node tools/test-mta-resources-browser.mjs
node tools/test-mta16-server.mjs
node tools/test-mta-transport-browser.mjs
node tools/test-mta-engine-browser.mjs
node tools/test-hosting.mjs
node tools/test-fps-controls.mjs
node tools/test-engine-trace.mjs
```

The server smoke test only compiles client Lua; actual execution is established
by the integrated browser test. The offline engine test establishes native ped
creation but cannot establish multiplayer by itself. The historical
`mta-browser-fork-join.json` and `mta-browser-version-refusal.json` describe earlier
failed probes. The current corrected admission path is recorded in
`mta-browser-game-join.json` and the integrated report.

## Further compatibility work

`reports/mta-resource-transfer.json` records a real stock-server transfer of a
114,778-byte compressed resource packet containing two source Lua scripts.
The browser verifies SHA-256 against the generated fixture, executes scripts
in order with shared state within their resource, receives a server ACK,
verifies that state is absent from the other resource VM, and stops the
resource without leaving its VM active. The test creates an isolated
`transport_stress` resource in the local container; it never modifies a remote
server. Decompression now stops at the declared output size, with limits of
256 KiB per script and 1 MiB cumulative source per resource.

The assembled receive buffer is 1 MiB, separate from UDP datagram size. The
reliable transport reassembles fragments before passing packets to the game
layer. Queue or receive-capacity overflow now fails explicitly rather than
silently losing reliable resource/lifecycle messages. Modified source and
provenance hashes are retained.

`identity.mjs` stores an origin-scoped installation identifier and reuses it on
page reload. It is neither a hardware serial nor native module proof. Storage
errors fail explicitly; rejection does not rotate identity. The multiplayer
acceptance test checks the same identifier survives reconnection.

### Permitted remote server

The user supplied `149.202.89.86:22005` with permission to test. Two brief
diagnostic attempts completed transport negotiation (`deathmatch`, bitstream
`0x91`), then received `SERVER_DISCONNECTED`, type `KICK`, reason:

```text
AC #4 SERIAL CHANGE / SPOOFER X10
```

Evidence is in `reports/mta-authorized-server.json`. No game admission or remote
resource execution was established. This result predates persistent identity;
that correction fixes a client defect but does not demonstrate resolution of
the server rejection. The reason alone does not establish which check failed
or that identity persistence would satisfy it. The client honestly identifies
a custom build and does not supply native proprietary module reports.

The relay now has two explicit named routes from `targets.mjs`: the default
`/mta` targets the local fixture; `/mta/authorized-test` targets only the supplied
server. No host/port URL parameter, scanning or arbitrary destination is
accepted. The gameplay lab still defaults to the local fixture. Remote
progress needs a supported custom-client integration and/or operator logs;
changing identity or claiming native checks without implementing them would
not establish compatibility. The probe decodes the real refusal and never
counts a transport ACK as game admission.

## Native-module and alternative-client investigation

See [native runtime findings](native/README.md) and the structured reports
`mta-native-module16.json`, `mta-native-execution.json` and
`mta-alternative-networking.json` under `reports/`.

`adamixik/mtasa-net` is useful for CNet adapter organization and paired open
client/server experiments. Its source uses a different packet envelope and
placeholder serial/signature/compatibility behavior, consistent with its
explicit incompatibility notice. Those placeholders are not usable native
verification for the permitted server.

WinterCat was inspected at commit `6272dfd25d0c5c212d32ef220a32f5824c504c44`:
https://github.com/NtKernelMC/WinterCat/tree/6272dfd25d0c5c212d32ef220a32f5824c504c44

It provides an independent RakNet 3.25 transport reference, but its admission
profile targets Province: bitstream 140 / `0x008C`, netcode `0x41DA`, and fixed
target-specific integrity/protected join payloads. Its README reports Province
session tests, not ordinary-server acceptance. These details are comparison
material; no Province connection was attempted and its fixed verification
payloads were not imported into this browser client. The repository declares
GPL-2.0-or-later; any future code reuse must preserve its and RakNet's notices
and choose compatible license terms.

## Proposed architecture and implemented slice

```text
Existing production SA:MP path (unchanged)
  launcher -> existing GTA WASM + SA:MP -> existing authorized relay -> SA:MP

Isolated MTA lab
  same GTA WASM, additive exports in an HTTP response copy
    <-> EngineAdapter: native local ped + bounded civilian replica pool
    <-> Session: official 1.6 packet subset + resource/event lifecycle
    <-> modified MTA Lua 5.1.5 WASM: resource-owned VM and API bindings
    <-> Neon-derived portable transport WASM, explicit 1.6 join profile
    <-> WebSocket datagrams, dedicated fixed-target relay
    <-> stock official MTA 1.6 network module + milestone server resource
```

The lab strips SA:MP startup arguments only in its own loader response and
adds exports only to its own response copy of the WASM export section. It does
not replace, rebuild or patch the engine's instructions/data on disk.
`test-mta-engine-bridge.mjs` verifies byte identity of every other WASM section
for all three existing runtime variants. Only desktop JSPI has a tested live
memory adapter; iOS/Asyncify are not supported by the playable lab.

The game engine source was not found. Embedded paths identify a modified
`gta-reversed` ancestor and the existing `samp.gg` build `42d7f764c922`.
The workaround resolves unique retained symbols and uses a recovered memory
layout pinned to response SHA-256
`cdddee8327ecc32abfe9807fa41096fe76883694f222d9183f66547704684ec5`.
A different build fails closed. Retained C++ names do not guarantee the original
ABI: an optimized RenderWare frame helper accepted a RenderWare object despite
its CEntity debug name. Calling it as a native entity corrupted the frame list;
that export/call has been removed. Position updates use the verified world
remove/add path, which updates the RenderWare frame itself. GTA's cooperative
second-player construction path also failed and is not used.

### Existing components reused

- GTA world rendering, asset streaming, collision, local input, camera and
  native local player; the GTA engine is the same compiled engine used by SA:MP.
- Existing HTTP asset delivery and game loader through an isolated local proxy.
- Existing engine symbol inventory/export-transformation utilities.
- The WebSocket-to-UDP relay pattern. The MTA relay is a separate fixed-target
  implementation, with separate origin, rate, queue and destination limits.

SA:MP packet codecs, RakNet session state, RPC meanings and entity ownership are
not interchangeable with MTA. They are not used for the MTA connection.
The original launcher can gain a backend selector later, after compatibility
and lifecycle gates pass; the production UI currently makes no MTA promise.

### Portable MTA components

| Component | Reuse/port decision |
| --- | --- |
| Shared math, IDs and sync structures | Portable C++ behavior; account for packed bits, endian order and version gates. |
| Game packet handling and entity model | Reuse protocol/lifecycle semantics; replace native GTA pointers and Windows hooks with engine handles. |
| Modified official Lua 5.1.5 | Ported to WASM for this fixture, with resource-owned VMs and bounded host APIs. |
| Resource metadata, events and dependency logic | Portable logic; browser filesystem, downloads, rendering and lifecycle require adapters. |
| Windows hooks, DLL loading, Direct3D, Win32 UI | Cannot be compiled unchanged into this browser engine. Replace at the integration boundary. |
| Native proprietary networking/anti-cheat binaries | Not WASM inputs and not provided by the public source tree. Explicit compatibility/permission work remains. |

### Repositories and networking differences

Sources were inspected at these revisions, rather than assuming moving branch
heads are MTA 1.6:

| Repository | Revision | Useful material / limit |
| --- | --- | --- |
| [mtasa-blue](https://github.com/multitheftauto/mtasa-blue/tree/a5cc07d71da0f5076a05ae56fa142683b3f55329) | `release/1.6.0`, `a5cc07d71da0` | Authoritative game packets, lifecycle and modified Lua 5.1.5. Current master was already a different version. |
| [Neon Android](https://github.com/samuk190/mta-sa-neon-android/tree/fe43218265d71c410df2ee52d9a10e0ba2b565d8) | `fe43218265d7` | Portable transport/cipher/reliability subset and mobile adapter examples. Its complete protocol/profile is not official 1.6. |
| [mtasa-net](https://github.com/adamixik/mtasa-net/tree/6b9913f7061638734cdaa88dc30fb9cad39bc52e) | `6b9913f70616` | Historical open alternative; its README explicitly says it is incompatible with the original network module. Requires matching server changes. |
| [San Andreas Online](https://github.com/Dryxio/san-andreas-online/tree/3606761e127f9a59da0b4e1f32845eb42074d6f4) | `3606761e127f` | Engine adapter/resource/native transport references for its own fork; not a drop-in official MTA client. |

Neon's mobile path uses its own protocol/version choices (including mobile
bitstream `0x30`, protocol `0x41E7` and fork-specific join data). The tested
stock server uses bitstream `0x91`, official game netcode `0x1DA` and client
version `0x160`. Neon's Lua 5.3 runtime is also not the official modified 5.1.5.
Neither shared ancestry nor successful reliable ACKs proves game admission.

For this pinned official ARM64 server, its stock `net.so` remaps incoming
logical IDs 4 and 19. The corrected join is wire ID 118 with the standard
envelope, not the legacy padded Neon join. This was verified against actual
server admission, not inferred from an ACK. The server subsequently sends
join-complete/joined-game, player spawn, resource metadata, compressed client Lua
and event packets. The initial transport and the game join are separate gates.
Quit packets in this pinned module also carry a two-byte prefix before the
game-layer player ID/reason. The adapter handles that observed wire profile
explicitly; its prefix values vary and their wider meaning is not assumed.

### Proprietary dependencies and authorized connection paths

The fixture downloads SHA-pinned official server/baseconfig archives and uses
their native networking/checks unchanged. Its `net.so` SHA-256 is
`980045b0fdbceaa743eece431d678df2abf6f85865d5b78bf587f91bf0101f2e`.
Those native modules remain server-side; they are not redistributed in the
browser WASM. The optional observer is disabled by default and only logs and
forwards the original server packet callback.

The client identifies itself honestly as custom build `1.6.0-1.00000.0`, with
an origin-scoped persistent installation ID and no fabricated native anti-cheat report. The owned
fixture explicitly allows that build through `minclientversion` and disables
minimum-version auto-update. A stock higher minimum initially refused it.
Native checks were not disabled to obtain the passing result.

Available paths are therefore:

1. **Owned/cooperating official server:** qualify an explicitly allowed custom
   client profile and its resource subset. This is the demonstrated path.
2. **Broad standard-server support:** work with MTA maintainers/module owners
   on a supported browser networking/identity/check interface or permission to
   implement the needed integration, then test actual operator policies and
   resource compatibility. No such approval is asserted here.
3. **Native gateway:** a permitted native client component could translate
   MTA protocol to a browser entity/resource API. A byte relay alone cannot
   supply a missing native client or satisfy native checks. Module licensing,
   isolation and server acceptance still need resolution.
4. **Matching open fork:** use a cooperating server with Neon/SAO or mtasa-net
   changes. This creates a separate backend; it does not establish official
   public MTA server compatibility.

Public servers can require release builds, serial/account rules, additional
checks and arbitrary resources. The loopback result neither authorizes public
connections nor demonstrates that those policies/APIs are supported. The
[official anti-cheat guide](https://wiki.multitheftauto.com/wiki/Anti-cheat_guide)
assigns additional check configuration to server operators, not players.

### Lua and resource management

The implemented loader accepts up to eight resources, each with 1–32
`cache=false` source Lua scripts and no OOP/file/export chunks, compressed using
the real MTA resource packet format. It validates
names and sizes, rejects bytecode, creates an actual modified 5.1.5 VM and
sends the real resource-generation acknowledgement. The Lua script itself
registers events, sends `websa:clientReady`, handles the server acknowledgement
and draws the result through an `onClientRender` handler. JS does not synthesize
those script events as a substitute for execution.

Bindings currently cover element globals, player enumeration, basic events,
chat/debug output, `tocolor` and a limited `dxDrawText`. VMs have an 8 MiB Lua
allocation budget and an instruction budget per entry; filesystem, OS, package
and debug libraries are not exposed. Each resource stop closes its VM/handlers.
This is a fixture sandbox, not a qualified sandbox for arbitrary hostile code.

General resources still need validated HTTP file manifests, integrity checks,
dependency/export handling, path-safe browser storage, progress/cancellation,
cache invalidation, asset import and graphics/audio/UI bindings. Preserve
server-advertised resource generations and cleanup across stop/restart.
Protected/compiled Lua is not supported; do not claim compatibility by
substituting Lua 5.3 or attempting to recover protected source.

### Licensing and release implications

- Official MTA and the inspected SAO fork carry GPLv3 terms. Lua's original
  permissive notice remains in its source; MTA modifications retain their
  applicable GPL notices. Vendored files retain both provenance and notices.
- The pinned Neon transport and adapted join envelope are **AGPL-3.0-only**.
  Its LICENSE, historical NOTICE and upstream/local hashes are retained. The
  integrated derivative containing this code must account for AGPL obligations,
  including the network source-offer condition when applicable; browser WASM
  delivery is also distribution, not merely server-side use.
- GPLv3 section 13 allows combination with AGPLv3, with AGPL network obligations
  applying to the combination. Splitting modules/processes is not by itself a
  conclusion that source obligations disappear. See the vendored license texts
  for the actual terms; preserve build scripts and corresponding source.
- mtasa-net declares MIT but is incompatible with the official network module;
  that license does not solve protocol compatibility.
- None of these licenses grants Rockstar asset rights, the proprietary module
  owners' permissions, or the missing browser engine source/distribution rights.
  The compiled engine's complete source/provenance remains a release dependency.
  These additions do not establish a license for the unrelated existing files.

### Phased implementation after this milestone

1. **Controlled vertical slice:** pinned official fixture, honest custom
   admission, same GTA engine, two on-foot clients and real source-Lua lifecycle.
   Acceptance is the integrated browser report, not a connected status label.
2. **Engine adapter hardening:** supported source/build API if obtainable;
   otherwise qualify native ownership/destruction, mission-ped behavior,
   rotations, interpolation, animations, health and context/quit handling.
   The current remote representation is a model-7 civilian proxy, not a full
   remote CJ/player task implementation. A bounded pool of four is reused;
   allocations are reclaimed fully on page reload.
3. **Resource/API compatibility:** general downloads, persistent cache,
   dependency graph, exports, Lua argument marshalling, element APIs, objects,
   textures/models, audio and UI. Qualify representative real gamemodes.
4. **Gameplay synchronization:** vehicles, weapons/damage, tasks, animations,
   contacts, interiors/dimensions, world and camera RPCs, race/respawn scenarios.
   Ambient GTA traffic/peds and world time are currently the offline engine's,
   not a synchronized MTA world. Unsupported packet IDs are recorded.
5. **Transport/release qualification:** resource-sized packet fragmentation,
   queue/backpressure behavior, long sessions and reconnect/load tests; negotiate
   a supported official-network policy; resolve licenses/assets/source rights.
  The local transport now accepts assembled packets up to 1 MiB and fails
  explicitly on receive-capacity/queue overload instead of silently dropping
  resource or lifecycle packets. Long-session and overload qualification still
  remain; it is not production-ready for arbitrary resources.
6. **Product integration:** add an explicit backend choice and authorized MTA
   destinations to the existing launcher, preserve SA:MP defaults, isolate
   credentials/session state and test both complete flows. HTTPS requires WSS;
   browsers need a relay because they cannot open ordinary UDP sockets.

No effort estimate for broad public-server compatibility is reliable until
native integration, module policy and representative resource coverage pass.
