# Native networking compatibility investigation

These tools investigate whether the genuine native networking module can be
hosted for the existing browser engine. They do not implement a working gateway
or establish admission to the permitted remote server.

## Verified source boundaries

The official client obtains its network interface from `InitNetInterface(core)`.
Its `CNet` interface supplies transport, serial retrieval, network revision,
HTTP/resource support and verification-related services. It is initialized
with an actual native core object. In the pinned 1.6 source,
`Client/core/Core.cpp::InitializeCore()` first requires `IsGTAProcess()` and
valid MTA/GTA directories. The existing browser has none of that Windows core
object layout; a WebSocket relay does not provide it.

The official fork guidance describes a native client integration:

- https://wiki.multitheftauto.com/wiki/Forks
- https://wiki.multitheftauto.com/wiki/Forks_Full_AC
- https://github.com/multitheftauto/mtasa-blue/blob/a5cc07d71da0f5076a05ae56fa142683b3f55329/Shared/sdk/version.h

It is not a documented browser SDK or an assurance that a native fork/gateway
will be accepted by an arbitrary official server. Merely changing the browser
build-type field does not implement the native module's verification behavior.

## Artifact audit

The live `bdata/fork-support/netc.dll` download audited here is **1.7.0.25984**,
Windows x86, SHA-256
`f756c02dc5a93f092348b41f8d58a6728019deac06cc42dcae17f2a95386bb3c`.
Do not mix it blindly with the pinned 1.6 SDK. The PE version was read from the
actual RT_VERSION resource, not a byte-pattern match elsewhere in the file.

The official `v1.6.0` release installer was downloaded from:
https://github.com/multitheftauto/mtasa-blue/releases/download/v1.6.0/mtasa-1.6.exe

Installer SHA-256, verified against release asset `431056475`:
`1d62894ef50543f9149c1cf890e70b258b8e961e5df9aedf514ecde17c09c0e4`.
Its `MTA/netc.dll` is **1.6.0.24109**, Windows x86, SHA-256
`3794944ba9c6b3bf5a29713de797453513ef7c63629a701bd956c40290e2c7ab`.
The companion `pthread.dll` is included in the isolated directory used for
loading. Installer/binaries remain in ignored `cache/mta-native/`; none are
added to the browser bundle or redistributed by these source additions.

Run the read-only PE audits after preparing those files:

```sh
node tools/prepare-mta-native.mjs
node tools/inspect-mta-native-module.mjs
node tools/inspect-mta-native-module.mjs release16
```

Preparation verifies the installer and extracted module hashes and extracts
only the selected files in a network-disabled container. It never runs the
Windows installer. The optional fork-support audit expects the separately
downloaded `cache/mta-native/fork-netc.dll`; it is not part of the pinned 1.6
preparation or runtime test.

Results are `reports/mta-native-module.json` and
`reports/mta-native-module16.json`. The audit validates PE layout, enumerates
OS imports/required exports and reads the version resource. It never executes
DLL code or equates version/export presence with protocol compatibility.

## Isolated runtime probes

There is no Windows machine or installed Wine runtime available in this task.
Docker on this Mac can execute x86_64/i386 Linux commands under emulation.
A Wine32 container and a newer Wine WoW64 alternative have therefore been
prepared for local execution tests:

```sh
docker build --platform linux/386 -t websa-mta-native-probe:local experimental/mta/native
docker build --platform linux/amd64 -f experimental/mta/native/Dockerfile.wow64 -t websa-mta-native-wow64:local experimental/mta/native
node tools/test-mta-native-module.mjs baseline
node tools/test-mta-native-module.mjs module
node tools/test-mta-native-module.mjs baseline wow64
node tools/test-mta-native-module.mjs module wow64
```

The wrapper pins the reviewed 1.6 DLL hash and supplies no server address.
Containers run with no network, no capabilities, no-new-privileges, a read-only
module directory, and CPU/memory/PID/time limits. The baseline executes only
`wine cmd /c ver`. The module probe calls `LoadLibraryEx` and looks up the
published entry points, without calling `InitNetInterface`, passing a fake
core, simulating successful checks, or sending a join.

The initial Wine32 module attempt and the plain-command baseline both timed
out after 75 seconds. Consequently that attempt did not distinguish DLL load
failure from Wine startup failure. Results are recorded in
`reports/mta-native-execution.json` and `reports/mta-native-baseline.json`.
The newer WoW64 baseline also failed: `wine cmd /c ver` exited with code 139
(segmentation fault), before any MTA DLL or native game was invoked. This is
recorded in `reports/mta-native-baseline-wow64.json`. The WoW64 module probe
was not attempted after its baseline failed. These results establish a runtime
problem here, not that the native MTA module itself is defective or that all
Wine/Windows environments are incompatible.

The local game folder does contain `gta_sa.exe`, but no Windows machine or
working Windows execution environment is available. Existing game files were
not changed and no native game process was launched. A viable native runtime
is still required to test actual module initialization and native admission;
there is no successful native gateway hidden behind these diagnostic results.

Any successful load is only an execution gate. The remaining gates are the
matching native SDK/core runtime, real module initialization and identity/check
traffic, actual admission, and then browser game/resource synchronization.
Neither an open-source substitute with stubbed verification nor fixed
third-party integrity captures establishes that verification is implemented.

## Full x86 VM route

A full x86_64 guest was added to separate guest CPU/kernel execution from
Docker's user-mode translation. Setup exports the isolated Wine image into
labeled Docker volumes, prepares an x86 kernel/initramfs and boots it with
ARM64 QEMU TCG. No Windows machine, host Wine installation, privileged
container, host filesystem mount or hardware virtualization is required.
The reviewed DLL is copied unchanged into the guest. Guest networking is off.

```sh
docker build --platform linux/arm64 -t websa-mta-native-vm:local experimental/mta/native/vm
node tools/prepare-mta-native-vm.mjs
node tools/test-mta-native-vm.mjs
```

The initial `max` CPU profile triggered a guest kernel fault during Wine
startup. A conservative Westmere CPU profile avoids that fault. After headless
Wine configuration, `wine cmd /c ver` succeeded and printed the Wine Windows
version, establishing execution of a Windows command in this environment.
This changes the earlier execution assessment: Wine can run here through a
full-system guest, though native MTA initialization/admission is still unproven.

The original Wine prefix was partial after the earlier crash. A clean WoW64
prefix now runs the 32-bit diagnostic, loads the unchanged official 1.6
`netc.dll`, and resolves `CheckCompatibility`, `InitNetInterface` and
`ReleaseNetInterface`. None of those functions is called by the diagnostic.
This establishes DLL execution, not native MTA initialization or admission.

An additional offline startup probe uses the genuine client from the pinned
installer and a separate native GTA test view. Original GTA assets are mounted
read-only; existing ASI loaders and SA:MP modifications are excluded from that
view. Extract it with `node tools/prepare-mta-native.mjs client`, then run
`node tools/prepare-mta-native-vm.mjs startup`, then
`node tools/test-mta-native-vm.mjs startup`. The native game is only a runtime
diagnostic; it does not replace the browser's GTA engine.

The first startup found missing ProgramData installation directories (CL03).
After preparing the standard layout, Wine's builtin DirectX implementation
triggered CL29 (`ive:1101`, `MTA\\D3DX9_42.dll`). The bundled DLL was present
and its MD5 matched the official expected hash. Selecting the genuine bundled
DirectX libraries with Wine's native overrides passed that check and reached
the ordinary no-antivirus warning. The diagnostic acknowledges that warning
using its OK button and declines the ordinary online-help recovery prompt using
its No button. Integrity and server checks remain
unchanged. Current observed window text is recorded in
`reports/mta-native-client-startup.json`; a wrapper exit code is not proof of
successful client initialization.

With that warning cleared, the native GTA process opened a window but stopped
at `Grand Theft Auto SA cannot find Audio card installed`. The preserved run
is `reports/mta-native-client-startup-no-audio.json`. Startup probes now provide
a QEMU AC97 sound device, its guest kernel driver and Wine's ALSA backend. The
audio backend discards sound; it does not access the host microphone or speakers.
The Wine image includes `alsa-lib`; a previously exported guest volume must
also receive that dependency. With the guest stopped, update only its runtime:

```sh
docker run --rm --platform linux/amd64 \
  --mount type=volume,source=websa-mta-native-vm-rootfs,target=/rootfs \
  --entrypoint /usr/bin/pacman websa-mta-native-wow64:local \
  --root /rootfs -S --noconfirm --needed alsa-lib
```

Package signature verification remains enabled. VM preparation checks for the
library before a native-client startup test.

The next diagnostic reached MTA GUI initialization and reported
`Error loading font! (verdana.ttf)`. Startup preparation copies an existing
local Verdana font into the private guest Windows Fonts directory. The default
source on this Mac is `/System/Library/Fonts/Supplemental/Verdana.ttf`;
`MTA_NATIVE_VERDANA_FONT` can specify another locally licensed copy. Fonts are
kept in ignored cache/guest storage and are not distributed with this project.

After the font fix, GUI startup reported CC51 because the initial manual client
extraction omitted the installer's separate `skins/` directory. The `client`
preparation mode now extracts that directory alongside MTA and game-mode files;
VM preparation checks for the default skin before launching.

The corrected offline run reached the rendered `MTA: San Andreas` window and
the native `CONSENT TO ALLOW DATA SHARING` prompt (report-log event 9100).
No consent was accepted. The earlier audio, Verdana and skin dialogs did not
appear in that run. This establishes that the native client reaches GUI
initialization under the emulated Wine environment; it does not establish
completed initialization, authentication, server admission or a browser bridge.
The standalone diagnostic's `initializedWithMtaCore: false` describes only its
load-only probe, which remains separate from the full native-client launch.

A host disk exhaustion interrupted one preparation and caused Docker storage
I/O errors. Reproducible review/download caches were removed, unused Docker
blocks reclaimed and Colima restarted. The verified installer was downloaded
again and native client artifacts restored. Preparation and execution now both
verify the guest `netc.dll` hash; execution also checks the kernel/initramfs
before launching. Reports from before restoration do not establish the state
of the restored environment.

`reports/mta-native-full-vm.json` records the current run, including baseline
and module exit codes, observed module output, kernel-fault detection and the
explicit `remoteAdmissionEstablished` result. Guest serial output stays in
ignored `cache/mta-native/full-vm-console.log`. Earlier CPU/prefix failures
are retained in separately named reports. A successful process exit or a
finished VM is not used as a substitute for module/admission observations.

These probes keep GTA in the browser untouched; they are not native-game
streaming and do not claim a working browser gateway. Authentic module
initialization, a supported core/game context, server admission and a usable
packet/resource bridge remain separate required gates.
