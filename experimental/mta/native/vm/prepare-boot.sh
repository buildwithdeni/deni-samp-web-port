#!/bin/sh
set -eu
mta_vm_kernel=$(ls /rootfs/usr/lib/modules | head -1)
test -n "$mta_vm_kernel"
mkdir -p /bootfiles/staging/bin /bootfiles/staging/proc /bootfiles/staging/sys /bootfiles/staging/dev /bootfiles/staging/modules
cp /rootfs/boot/vmlinuz-linux /bootfiles/kernel
cp /guest-busybox /bootfiles/staging/bin/busybox
cp /guest-init /bootfiles/staging/init
chmod 755 /bootfiles/staging/init /bootfiles/staging/bin/busybox
: > /bootfiles/staging/load-modules
for mta_vm_driver in virtio_pci 9pnet_virtio 9p snd_intel8x0; do
  modprobe -d /rootfs -S "$mta_vm_kernel" --show-depends "$mta_vm_driver"
done | awk '$1=="insmod" {print $2}' | awk '!seen[$0]++' > /bootfiles/module-paths
while IFS= read -r mta_vm_path; do
  mta_vm_name=$(basename "$mta_vm_path" .zst)
  case "$mta_vm_path" in
    *.zst) zstd -q -dc "$mta_vm_path" > "/bootfiles/staging/modules/$mta_vm_name" ;;
    *) cp "$mta_vm_path" "/bootfiles/staging/modules/$mta_vm_name" ;;
  esac
  printf 'insmod /modules/%s\n' "$mta_vm_name" >> /bootfiles/staging/load-modules
done < /bootfiles/module-paths
(cd /bootfiles/staging && find . -print0 | cpio --null -o --format=newc 2>/dev/null | gzip -1 > /bootfiles/initramfs.gz)
mkdir -p /rootfs/usr/local/bin /rootfs/opt/websa-module
cp /guest-run /rootfs/usr/local/bin/websa-run-guest
cp /guest-module-probe.exe /rootfs/module-probe.exe
cp /guest-busybox /rootfs/usr/local/bin/busybox
cp /module/netc.dll /module/pthread.dll /rootfs/opt/websa-module/
printf '%s  %s\n' '3794944ba9c6b3bf5a29713de797453513ef7c63629a701bd956c40290e2c7ab' /rootfs/opt/websa-module/netc.dll | sha256sum -c -
if [ -d /client16 ]; then
  test -s /client16/skins/Default/CGUI.xml
  if [ ! -f /rootfs/usr/lib/libasound.so.2 ]; then
    echo 'Native startup requires alsa-lib in the guest rootfs; see native README runtime dependency update.' >&2
    exit 1
  fi
  mkdir -p /rootfs/opt/websa-client /rootfs/opt/websa-gta /rootfs/mnt/websa-game-assets
  cp -a /client16/. /rootfs/opt/websa-client/
  printf '%s  %s\n' '3794944ba9c6b3bf5a29713de797453513ef7c63629a701bd956c40290e2c7ab' /rootfs/opt/websa-client/MTA/netc.dll | sha256sum -c -
  mkdir -p /rootfs/var/lib/websa-wine-clean/drive_c/windows/Fonts
  cp /runtime-fonts/verdana.ttf /rootfs/var/lib/websa-wine-clean/drive_c/windows/Fonts/verdana.ttf
  rm -f /rootfs/opt/websa-client/MTA/websa-crash.txt /rootfs/opt/websa-client/MTA/websa-native-client.log
  cp /gameassets/gta_sa.exe /gameassets/eax.dll /gameassets/vorbis.dll /rootfs/opt/websa-gta/
  # This installation retains its original Vorbis library under this name;
  # the separate native test view uses it instead of the ASI loader proxy.
  cp /gameassets/vorbisHooked.dll /rootfs/opt/websa-gta/vorbisFile.dll
  for mta_vm_assets in anim audio data models movies text; do
    if [ -d "/gameassets/$mta_vm_assets" ]; then ln -sfn "/mnt/websa-game-assets/$mta_vm_assets" "/rootfs/opt/websa-gta/$mta_vm_assets"; fi
  done
fi
chmod 755 /rootfs/usr/local/bin/websa-run-guest
printf 'Prepared x86 guest kernel and 9p boot image.\n'
