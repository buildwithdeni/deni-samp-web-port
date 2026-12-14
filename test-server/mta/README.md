# Local MTA 1.6 milestone fixture

The first controlled milestone passes: two browser clients join, spawn native
bodies, exchange on-foot movement, execute downloaded Lua, restart the resource
and reconnect a peer while reusing the native replica pool. Evidence is saved
in `reports/mta-milestone-browser.json` at the project root.

The original SA:MP launcher, relay and stored game binaries are unchanged.
The [experiment README](../../experimental/mta/README.md) contains the complete
setup, architecture, repository assessment, limitations and next phases.

From the `denisamp` directory, with Docker running:

```sh
node tools/mta16-server.mjs prepare
node tools/test-mta16-server.mjs
node tools/mta16-server.mjs start
node tools/mta16-server.mjs relay-start
node experimental/mta/server.mjs
```

Open http://127.0.0.1:48102/?nick=BrowserPlayer in desktop Chromium with JSPI.
Use another browser profile/private window and nickname for multiplayer;
same-profile tabs share the persistent identity. WASD controls
the original engine player. The downloaded source-Lua fixture displays the
server acknowledgement and remote-player count. Its server script spawns
players at Grove Street and logs movement observed through MTA player sync.
It includes respawn and `/mta_status` for native clients; browser chat/command
entry is not implemented yet.

For automated acceptance, stop the lab HTTP process first and run:

```sh
node tools/test-mta-milestone-browser.mjs
node tools/test-mta-resources-browser.mjs
node tools/mta16-server.mjs restart-resource
node tools/mta16-server.mjs logs
node tools/mta16-server.mjs stop
```

`PLAYWRIGHT_MODULE` may specify the Playwright ESM entry. The integration test
starts its own HTTP lab and records `reports/mta-milestone-browser.json`.
Stopping removes the fixture containers and their runtime logs, so preserve
needed evidence before stopping. A fresh page reload is required to reconnect
the GTA runtime; bounded native replica objects are reused for peers that
reconnect while an existing page remains open.

## Server setup and trust boundaries

Preparation downloads official Linux ARM64 MTA **1.6.0-9.24159.0** and its base
configuration from https://linux.multitheftauto.com/. Archives are SHA-256
pinned; replacements require explicit review. Binaries, licenses, configuration
and build context stay in ignored `cache/mta16-milestone/`.

The server publishes only host-loopback UDP 22003, TCP 22005 and TCP 48103.
It neither registers with the public server browser nor broadcasts on the LAN.
The separate Node relay shares the container's network namespace and can send
UDP to explicit named test destinations, avoiding Colima's unavailable host UDP
forwarding for the local fixture. The default remains local; a separate route
targets only the permitted remote server recorded in the experiment README.
There is no arbitrary destination parameter or change to the production relay.

Stock native networking and check configuration remain in use. The owned
fixture explicitly admits custom build `1.6.0-1.00000.0` and disables automatic
minimum-version increases. This policy is required for the browser's honest
custom build identity; it is not evidence that arbitrary public servers accept
it. Native Windows checks/release identity are not emulated or fabricated.
The default run has no network observer enabled.

The fixture's Lua readiness event is an actual client script report, not an
integrity attestation. The offline server smoke test only compiles client Lua;
it never emits fabricated client readiness, movement or join messages.

## Milestone acceptance

The full browser test requires:

1. Two clients admitted by the stock server's actual game path.
2. Native local bodies and remote render objects in both GTA instances.
3. WASD movement in both clients, peer position updates and real server logs.
4. Execution of the downloaded modified-Lua-5.1 source resource and server ACK.
5. Resource restart with replacement VMs, followed by peer disconnect/reconnect
   with no stale active replica and reuse of the bounded native pool.
6. No runtime errors, plus the existing hosting/FPS/engine-trace regressions.

Scope is an unarmed, on-foot, model-0 local-player fixture. Remote players use
civilian model-7 proxies. Vehicles, weapons, complete world/camera RPCs, resource
file downloads, arbitrary MTA APIs/gamemodes and public-server compatibility are
not part of this acceptance. The production launcher has no MTA selector yet.
