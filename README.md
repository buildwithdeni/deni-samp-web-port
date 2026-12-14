# DeniSAMP

A local browser launcher for San Andreas multiplayer, with a server picker, English interface, illustrated loading screen, local asset hosting, and a WebSocket-to-UDP relay. The launcher surrounds a third-party compiled game engine; it does not claim authorship of that engine. Existing library and engine copyright notices are preserved.

## Start

Run `npm start`, then open http://127.0.0.1:4182/ in a Chromium browser with WebAssembly JSPI support. The HTTP server listens on 4182 and the multiplayer/artwork relay on 8102. Both listen on the local network so another device on the same Wi-Fi can connect.

For phone testing on this network, open http://192.168.100.67:4182/ while your Mac and phone share the same Wi-Fi. Asset paths and relay URLs follow the address used to open the launcher. Full phone gameplay may require HTTPS and depends on browser WebAssembly support.

Choose a server address, nickname, and client protocol. The launcher remembers your last entries. Use **0.3.DL** for servers with custom model downloads, including Valrise; **0.3.7** uses the built-in R5 mode, tested through WTLS's spawn screen. Strict R4 requirements and required Windows plugins are not covered by this selector.

## Local files

- `public/` contains the launcher, engine, fonts, and game asset mirror. The HTTP server serves these files directly; missing files return 404 without fetching from another host.
- `cache/artwork/` contains custom models downloaded from the selected game server. Browser storage also caches game data.
- `server.log` records local server diagnostics.
- `tools/` contains inspection and reversible patch scripts. Patch records are alongside the compiled engine.

Game packs and fonts are excluded from Git because they are large runtime data. Keep their local copies when moving this installation. They must be provided separately for any deployment. The web typography uses Google Fonts; multiplayer and server-specific artwork also require their respective network connections.

Use game data only where you have the necessary rights. This is an independent fan project, not affiliated with Rockstar Games, Take-Two Interactive, or the San Andreas Multiplayer team.

## Controls and settings

**Esc** opens the engine's pause/settings screen. **Show FPS** at the lower right saves its preference. The counter is white text with no surrounding card. `public/game-display.js` manages the display preference; its stylesheet is embedded in `public/game.html`.

**F10** opens the client log. The optional TCP audio-plugin bridge is disabled by default because authentication does not complete in this local client; normal game sounds remain enabled. Add `audioRelay=1` to the game URL to restore the bridge and its diagnostics.

The multiplayer pack omits `AUDIO/STREAMS/CUTSCENE`. Hosted engine responses skip that exact audio bank in `CAETrackLoader::GetDataStream` before allocating a path or opening a file, preventing repeated missing-file errors. Cutscene audio is unavailable; other audio banks retain their existing behavior. The guard covers desktop, Asyncify and iOS runtimes, including diagnostic launches, without rewriting stored binaries. `node tools/test-cutscene-audio.mjs` executes the native loader to verify repeated requests return no stream, restore the stack, and preserve other bank names.

## Runtime changes

The loader uses original DeniSAMP copy, English UI text, a red progress bar, and an illustrated city composition. Existing loading-stage updates, cached-download behavior, error handling, and fade-out remain connected.

The compiled client retains the local destination and connection-deadline changes used by this installation. The launch response patches a unique destination field in memory, leaving the stored binary intact. The mesh fallback selects the engine's existing triangle-list builder to avoid its fatal strip-conversion verification exit. The previously failing character spawn was observed at 236–240 FPS after that patch. Triangle lists may use more index memory; longer gameplay can still expose other engine limitations.

Original binaries and previous diagnostics are archived outside this working directory for recovery. The previous Git history is archived outside this project; this repository starts with a fresh history. Patch manifests record the before/after hashes and original backup locations.

## Known limitations

For a desktop gameplay freeze, select **Resolution & graphics settings → Game runtime → Compatibility** before starting a new game. This forces the existing Asyncify engine even on browsers supporting JSPI. It is a diagnostic alternative, not a confirmed fix for native engine hangs. The preference persists and graphics changes during gameplay preserve it. Return to Automatic to restore browser-based engine selection. Diagnostic reports record the selected runtime and the `asyncify` launch parameter.

Valrise's `sdseb11.dff` URL returns 404. Its Windows vehicle plugin does not run in this browser; the server permits standard vehicle models. Some CEF integration is incomplete. This is an experimental browser client, and successful connection does not establish full compatibility with every server feature.

The English-only/local-asset build completed a browser smoke test at 130 FPS after loading the world. The test used a local unused game-server port to avoid joining or changing a live account.

## Phone fallback destination selection

Both `client.wasm` and `client_asyncify.wasm` responses now receive the selected server destination. Previously only the desktop build received it, causing the fallback build to refuse an external destination before opening its relay and display a misleading server timeout. The fallback JavaScript also applies the same optional audio-relay policy as the desktop build. The server validates the destination and the unique 35-byte field before serving either response. The compiled fallback file is not rewritten on disk.

The fallback engine now also carries the existing desktop local connection-deadline compatibility behavior and triangle-list mesh workaround. The original fallback is archived outside the project, with hashes and changes recorded in `mobile-compatibility-patch.json`. Run `node tools/test-client-destinations.mjs` while the local server is running to verify both runtime responses. Set `DENISAMP_TEST_ORIGIN` to the LAN origin to run the same checks through the network address.

A forced-Asyncify desktop browser test reached Valrise’s registration screen and remained connected beyond its previous verification deadline, rendering at approximately 238 FPS. No account was registered during the test. A phone-specific gameplay test remains necessary. Close existing mobile game tabs before reopening the launcher to load the updated runtime.

## Cloudflare R2 and Render

`render.yaml` defines a free Node web service. Upload only `public/packs/` to the bucket's `packs/` prefix and `public/fonts/` to `fonts/`; keep the repository and runtime files on Render. Configure public read access and R2 CORS for GET/HEAD from the launcher origin, including the Range request header and exposing Content-Length, Content-Range and ETag. Set `ASSET_BASE_URL` to the bucket's HTTPS public URL.

Render supplies `PORT` and `RENDER_EXTERNAL_URL`. Production serves HTTPS WebSocket upgrades through `/relay` on the same port as the launcher, with signed launch-session cookies, origin verification, public IPv4 targets, connection limits and packet limits. `ALLOWED_SERVERS` lists the enabled IP:port pairs. The relay accepts any public IPv4 game server and port. Set `ALLOWED_SERVERS` only when you want an optional explicit destination allowlist. Optional legacy TCP audio relaying is local-only. The artwork proxy streams downloads, caps sizes/concurrency and pins validated public DNS addresses in production.

Run `node tools/test-hosting.mjs` to check production launch authorization, origin checks, target restrictions and asset redirects. This test opens a WebSocket but sends no game packets. Actual Render UDP connectivity must also be checked after deployment. Free service instances can sleep/restart, and the artwork disk cache is temporary.

## Mobile graphics recovery

Phone launches default to low-memory/mobile quality mode, 30 FPS, and a 750,000-pixel render budget. After a WebGL context loss, the next manual reload uses a 480,000-pixel budget for that tab. Explicit launch quality/FPS options remain supported. Graphics loss displays a recovery message instead of automatically reloading mobile sessions. A phone browser can still discard a page under memory pressure; these changes reduce load but require testing on the affected phone.

The launcher includes a Valrise (0.3.DL) shortcut. Enter other enabled destinations, such as `play.solsroleplay.com:7778`, in the server address field. Hosted game packets originate from Render's relay IP, not each player's IP. A server's VPN/proxy rejection requires approval from that server's operators or a local relay using the player's connection; changing the client protocol does not change the source IP. Running this installation locally provides such a relay on a computer. A phone webpage cannot run the Node/UDP relay itself.

Run `node tools/test-mobile-runtime.mjs` to check mobile defaults and graphics-loss recovery without joining a game server.

## Home-screen app updates

The Update button appears only on the landing page, never on the loading or game screens. The app checks `/api/version` when opened or returned to the foreground. A new deployed commit shows an Update now / Later dialog. Accepting reloads the app shell with a fresh URL; active games return to the launcher. Downloaded packs, browser game storage, and saved preferences are retained. Initial installation records the current version without prompting; subsequent releases prompt even when opening a fresh page. Old already-open pages from before this feature need one full close and reopen to load the updater.

Render uses `RENDER_GIT_COMMIT` for release identity; local runs fingerprint runtime contents. HTML and version responses disable caching. Offline or failed automatic checks do not interrupt gameplay; manual checks offer a refresh fallback.

## iPhone restart protection

iPhone/iPad launches use 128 MB initial WASM memory, a 384 MB engine maximum, a 24 MB chunk cache, fixed render scaling, and a 480,000-pixel render budget. This reduces memory and render-target churn separately from WebGL context-loss recovery. These are mitigation settings; they do not establish the cause of a device's browser-process termination.

Every new launcher request has a unique launch identifier. If the same iPhone game session reloads within two minutes, the engine waits behind a recovery panel instead of automatically compiling and joining again. Try reduced settings resumes with a 320 MB engine maximum and 320,000-pixel budget; Back to launcher exits. Old saved game URLs without a launch identifier are also protected using their destination/nickname identity. Restart detection uses tab session storage, so unavailable or cleared storage can prevent detection. A physical iPhone gameplay test is still required.

## Graphics controls and diagnostic reports

Graphics settings on the landing page and pause menu remember graphics quality, render resolution budget, and FPS limit. Quality/resolution apply on the next launch. FPS changes in the pause menu call the engine's existing FPS-setting function immediately; 30, 60, and 120 FPS limits and automatic mode are available. The Show FPS toggle remains in that menu. iPhone restart recovery still overrides the selected resolution with the smaller recovery budget.

Both WASM runtimes expose the existing `notsa::web::SetFpsLimitSetting(int)` function as `denisamp_set_fps`; function bodies are unchanged. `fps-control-export.json` records original/patched hashes, indices and backup locations. `node tools/test-fps-controls.mjs` instantiates both runtimes with test imports and checks that the native setter accepts and persists supported limits and rejects an invalid limit.

Copy diagnostics is available under Troubleshooting on the landing page and in the pause menu. It copies browser/app details, selected graphics options, and up to four recent gameplay records with a bounded history of errors, lifecycle events, and memory/frame samples. Records stay in browser storage and are not uploaded automatically. The report omits launch nickname/password fields and chat. iOS can kill its browser process without emitting an error; missing browser metrics and missing final events do not confirm the cause of a restart. After a restart, return to the landing page and copy the previous session's report. Use `node tools/test-graphics-diagnostics.mjs` to check launch settings and report retention.

## iOS Asyncify compiler compatibility variant

An iPhone report on release 24c7adb showed an abrupt same-launch page restart after 53 seconds, without pagehide, a captured JavaScript error, or WebGL context loss. The last sample showed 256 MB WASM memory and about 126 MB tracked textures, which does not measure browser compiler memory. Process termination or a WebKit compiler-memory spike is a hypothesis, not a confirmed device diagnosis.

For iOS Asyncify sessions, the loader now selects `client_asyncify_ios.wasm`. Based on the workaround documented in WebKit bug 304810 comment 11 and its public compiler-memory reproducer, 13 function bodies between 40,000 and 160,000 bytes receive an entry block that branches over unreachable nop padding, increasing each to 180,000 bytes to avoid WebKit's expensive optimizing tier. All original instructions, function indices, imports, exports, memory/data sections, and standard runtimes are preserved. This may reduce execution optimization on the affected functions. It requires an actual iPhone stability/performance test.

`python3 tools/build-ios-runtime.py` regenerates the variant and hash manifest from the current Asyncify runtime. `python3 tools/test-ios-runtime.py` verifies deterministic generation and the skipped-padding-only transformation. FPS and destination tests cover the variant. `asyncify=1&ioscompat=1` forces the variant for controlled local testing; `ioscompat=0` selects the standard fallback for comparison. Diagnostic records include the actual loaded variant after engine startup.

## Live gameplay resolution

On phones, tap **Display** at the top right during gameplay, then change **Resolution**. Desktop players can use the Esc menu. Automatic, Minimum, Extra low, Low, Medium and High preserve the screen aspect ratio; changes request an engine backbuffer resize immediately and save for future launches. The confirmation shows the requested pixel dimensions. Minimum uses a 160,000-pixel budget. Resolution can also be selected before joining under **Resolution & graphics settings**. Run `node tools/test-resolution.mjs` to verify live sizing and persistence.

## Diagnostic engine trace

When both automatic and compatibility runtimes freeze, select **Game runtime → Diagnostic** before a new launch. This opts into server-side WASM instrumentation at 29 named world, physics, vehicle, script and render function entries. It uses existing imports and retains original function indices; stored engine binaries remain unchanged. A fixed 1,540-byte shared ring buffer records native entries without per-entry worker messages. A separate worker snapshots the latest 128 entries and heartbeat gaps into IndexedDB, retaining up to four diagnostic runs. After a freeze, close the stuck game tab, reopen the same launcher origin in the same browser/profile and use **Troubleshooting → Copy diagnostics**. The copied report includes `freezeTraces` from the worker, even when the game thread could no longer sample itself. An entry identifies a recently entered routine, not proof that this exact routine caused the hang. No trace is uploaded automatically. Diagnostic mode adds overhead and does not fix the freeze. Return to Automatic or Compatibility after testing.

`node tools/test-engine-trace.mjs` validates entry IDs, preserved function results, and compilation/import/export compatibility for all three engines. Hosting checks also verify traced destination pinning and the trace-name endpoint. A Chromium test confirmed that the worker writes entries during a simulated blocked game thread and that the copied report includes them after navigation.

## Collision scan bounds guard

A captured hard-freeze trace repeatedly entered `CPhysical::ProcessCollisionSectorList(int, int)`. Inspection of this build found two callers scanning sector ranges without an extent cap: `CPhysical::CheckCollision()` and the inlined scan in `byn$fpcast-emu$CPhysical::ProcessShift()`. Hosted engine responses now guard both loops in all three runtime variants. INT_MIN conversion sentinels and spans larger than 127 sectors on either axis leave the scan through its existing cleanup path. Normal small ranges, including coordinates outside the standard map, retain their original behavior. This bounds pathological scan work; it does not establish why an entity acquired invalid bounds or prove every gameplay freeze is resolved. An entity with rejected bounds skips that collision scan.

The change is applied to validated response bytes in memory, retaining stored binaries, function indices, imports, exports, destination selection and the existing iOS compiler workaround. `node tools/test-collision-bounds.mjs` exercises valid, overflow and oversized extents against the exact inserted guards and validates all three real engines, with and without diagnostic instrumentation. `node tools/test-engine-trace-runtime.mjs` stress-tests a million trace calls for bounded storage and consistent worker snapshots.

Asyncify continuation recovery now also checks the remaining scan rectangle after a suspended sector call returns to normal execution, in both collision callers. Rewind bypasses the original entry-only guard; a regression harness reproduced an unbounded scan with invalid restored bounds in the actual compiled `CheckCollision` body. The additional checks wait until rewind completes, then use the existing cleanup branch. `node tools/test-collision-resume.mjs` executes real engine bodies from all three variants, verifies valid fresh/resumed scans, and confirms malformed continuations stop after their pending sector call. This contains the reproduced continuation failure; a Valrise account-login test is still needed to establish whether it resolves a particular live freeze.

## Collision substep counter recovery

A December 4 live login freeze on release `4dca167` recorded 230 million entries into `CPhysical::ProcessCollisionSectorList(int, int)` while frames stopped. The rectangle guards were already deployed. A separate reproducible defect exists in `CPhysical::ProcessCollision()`: its retry counter is masked to eight bits, but its virtual step-count callback returns a full unsigned integer. The original ped callback produces 260 steps for a velocity component of 52 at timestep 1; the retry loop then wraps forever, including when each collision rectangle is valid.

Hosted WASM responses now check the full incremented counter and stop at 255 before wrapping. Counts 0–255 retain their existing behavior. The backedge check also covers restored Asyncify counters. Larger counts run at most 254 intermediate substeps before the existing final movement/cleanup; they may receive less collision subdivision than requested. Stored binaries, imports, exports, and ordinary sector bounds are preserved. This reproduces and fixes an infinite loop consistent with the live trace; a fresh Valrise account-login session is still required to confirm that this specific recurrence is resolved.

`node tools/test-collision-steps.mjs` executes the original compiled ped callback and loop predicates from all three engines, reproduces the original hang, compares every step count through 255, checks overflowing/restored counters, and compiles the combined bounds, substep, and diagnostic patches.

## Lite browser asset pack

The supplied `../gtasa` installation was inspected as an asset source, without executing any native software. `tools/build-lite-pack.py` imports only smaller valid D3D8/D3D9 texture dictionaries from its `gta3.img` and `gta_int.img`, requiring every original texture name. It retains the baseline models because the supplied geometry is larger overall, and keeps the complete baseline clothing archive (the source player archive lacks 527 entries). All browser scripts, map placements, collision data, animations, handling/data, engine executable data and multiplayer assets remain from the baseline. No supplied CLEO, MoonLoader, modloader, SAMPFUNCS, ASI, DLL, EXE or plugin configuration is imported. The directly requested weapon font is the only additional supplied file.

`denisamp-lite-v2` replaces 2,774 texture dictionaries, retains every baseline IMG entry, removes radio payloads and silences NPC/story speech banks. Original speech-bank headers, virtual sizes and lookup offsets remain intact; segment kind 2 supplies zero PCM without a large allocation or Ogg download. Gameplay banks GENRL, FEET, PAIN_A and SCRIPT remain unchanged. Story scripts/animations/cutscene assets that the engine may expect are retained for compatibility; Lite is intended for multiplayer, not story-mode play.

The verified pack occupies **492,016,188 bytes (492.0 MB / 469.2 MiB)** across 6,365 hosted files, compared with 2,787,651,787 bytes for the full asset directory, an 82.35% reduction. These are complete hosted pack totals, including alternate assets; browsers fetch only the chosen formats and needed files. Engine/runtime and fonts are separate. The first-start prompt reads the new pack's measured size. The full original pack and supplied GTA folder remain available.

Build and verify (use a fresh output directory; never overwrite an immutable published pack):

```sh
python3 tools/build-lite-pack.py --source ../gtasa --omit-speech --output public/packs/denisamp-lite-v2
python3 tools/verify-lite-pack.py --lite public/packs/denisamp-lite-v2
node tools/test-lite-audio.mjs
```

The build report is `reports/lite-pack-build.json`. Smoke checks booted/rendered the Lite world for 600+ frames in headless Chromium with JSPI and Asyncify, including touch and forced no-S3TC/ETC2 texture conversion using an unused local UDP destination, without joining a public server/account. This verifies asset loading and startup, not long gameplay or physical iPhone compatibility.

To activate on Render, first deploy the code that understands silent audio segments, then upload the pack to the existing R2 bucket using the credential form (keys stay out of chat, source files and shell history):

```sh
python3 tools/upload-r2.py --pack denisamp-lite-v2 --preview
python3 tools/upload-r2.py --pack denisamp-lite-v2 --browser-auth
```

After upload verification succeeds, deploy a release selecting **GAME_PACK_ID=denisamp-lite-v2** in Render or using that pack as the code default. Leave ASSET_BASE_URL and the fonts unchanged. Changing GAME_PACK_ID is server controlled and validated; the current code default is `denisamp-lite-v2`, activated only after its R2 upload was verified. Set an explicit GAME_PACK_ID to override this default. Roll back by setting GAME_PACK_ID to `8a599136b02864c0`. Users then reopen/update the launcher; the separate pack ID keeps caches distinct. Existing full-pack browser caches are not automatically purged. No old R2 objects or original local assets are deleted by this workflow.

### Deduplicated R2 deployment

`python3 tools/deploy-lite-r2.py` uses an existing Wrangler OAuth login to upload the Lite release through the same R2 object API used by Wrangler. It does not create R2 API keys. The production manifest references 4,352 byte-identical existing objects under `../8a599136b02864c0/` and keeps new texture streams/silent-bank metadata under `denisamp-lite-v2`. The complete Lite asset set is still 492 MB; this avoids reuploading unchanged files and limits new upload/storage to about 234 MB across 2,013 objects. **Keep the original pack prefix in R2 while this shared manifest is active.** The local Lite folder stays self-contained.

The uploader checks each new object against R2's returned MD5 ETag and byte count, limits requests to respect the API quota, resumes from a token-free local progress file, and publishes the manifest last. `reports/lite-pack-deployment.json` records the production manifest SHA256 and completed upload count. The remote manifest differs from the local manifest only by shared payload locations and deployment metadata; texture, sound and gameplay payloads remain identical. Verify the shared public objects and new manifest before activating a Lite default or GAME_PACK_ID override on Render.
