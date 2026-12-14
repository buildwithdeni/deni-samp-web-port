#!/usr/bin/bash
export PATH=/usr/local/sbin:/usr/local/bin:/usr/bin:/usr/sbin:/bin:/sbin
ulimit -c 0
mount -t tmpfs -o mode=1777,size=256m tmpfs /tmp
mkdir -p /dev/pts /run /var/lib/websa-wine-clean
mount -t devpts devpts /dev/pts
/usr/local/bin/busybox ip link set lo up
export WINEARCH=wow64 WINEPREFIX=/var/lib/websa-wine-clean WINEDEBUG=-all HOME=/root
export WINEDLLOVERRIDES='winemenubuilder.exe=d;mscoree=d;mshtml=d;d3dx9_42,d3dcompiler_42,d3dcompiler_43,d3dcompiler_47=n'
export LIBGL_ALWAYS_SOFTWARE=1
printf '\nWEBSA_VM_AUDIO_BEGIN\n'
cat /proc/asound/cards 2>/dev/null || true
printf '\nWEBSA_VM_AUDIO_END\n'
wine --version
printf '\nWEBSA_VM_PREFIX_UPDATE_BEGIN\n'
if [ -f "$WINEPREFIX/drive_c/windows/syswow64/kernel32.dll" ]; then
  printf '\nWEBSA_VM_PREFIX_UPDATE_EXIT=0\n'
else
  timeout 120s xvfb-run -a env WINEDEBUG=+wineboot,+setupapi wineboot -u > /tmp/websa-prefix-update.log 2>&1
  printf '\nWEBSA_VM_PREFIX_UPDATE_EXIT=%s\n' "$?"
fi
ls -l "$WINEPREFIX/drive_c/windows/syswow64/kernel32.dll" 2>/dev/null || tail -25 /tmp/websa-prefix-update.log
printf '\nWEBSA_VM_BASELINE_BEGIN\n'
timeout 120s xvfb-run -a wine cmd /c ver &
mta_vm_task=$!
while kill -0 "$mta_vm_task" 2>/dev/null; do
  sleep 15
  printf '\nWEBSA_VM_RUNTIME_WAIT\n'
  ps -eo pid,stat,comm,args | grep -E 'wine|services.exe|explorer.exe|cmd.exe' | head -16
done
wait "$mta_vm_task"
mta_vm_baseline=$?
printf '\nWEBSA_VM_BASELINE_EXIT=%s\n' "$mta_vm_baseline"
if [ "$mta_vm_baseline" = 0 ]; then
  printf '\nWEBSA_VM_MODULE_BEGIN\n'
  timeout 60s xvfb-run -a wine /module-probe.exe 'Z:\opt\websa-module\netc.dll'
  printf '\nWEBSA_VM_MODULE_EXIT=%s\n' "$?"
fi
case " $(cat /proc/cmdline) " in
  *' websa_mode=startup '*)
    mount -t 9p -o trans=virtio,version=9p2000.L,cache=loose,ro gameassets /mnt/websa-game-assets
    printf '\nWEBSA_VM_NATIVE_STARTUP_BEGIN\n'
    timeout 180s xvfb-run -a /usr/bin/bash -c '
      cd /opt/websa-client
      wineserver -p
      wine reg add "HKCU\Software\Wine\Drivers" /v Audio /t REG_SZ /d alsa /f
      wine reg add "HKCU\Software\Wine\WineDbg" /v ShowCrashDialog /t REG_DWORD /d 0 /f
      for registry_view in 32 64; do
        wine reg add "HKLM\Software\Microsoft\Windows NT\CurrentVersion\AeDebug" /v Debugger /t REG_SZ /d "cmd /c winedbg --auto %ld %ld > Z:\opt\websa-client\MTA\websa-crash.txt 2>&1" /f /reg:$registry_view
      done
      wine reg add "HKLM\Software\Multi Theft Auto: San Andreas All\Common" /v "GTA:SA Path" /t REG_SZ /d "Z:\opt\websa-gta" /f /reg:32
      wine reg add "HKLM\Software\Multi Theft Auto: San Andreas All\1.6" /v "Last Install Location" /t REG_SZ /d "Z:\opt\websa-client" /f /reg:32
      mkdir -p "$WINEPREFIX/drive_c/ProgramData/MTA San Andreas All/1.6" "$WINEPREFIX/drive_c/ProgramData/MTA San Andreas All/Common"
      WINEDEBUG=+seh wine "Multi Theft Auto.exe" > /opt/websa-client/MTA/websa-native-client.log 2>&1 &
      for observation in 1 2 3 4 5 6; do
        sleep 15
        wine /module-probe.exe --windows > /tmp/websa-window-text.log 2>&1
        cat /tmp/websa-window-text.log
        wine /module-probe.exe --startup-dialogs
        ps -eo pid,stat,comm | grep -E "gta_sa|Multi Theft Aut" | head -8
      done
      tail -120 /opt/websa-client/MTA/websa-native-client.log
      if [ -f /opt/websa-client/MTA/websa-crash.txt ]; then cat /opt/websa-client/MTA/websa-crash.txt; fi
      wineserver -k
    '
    printf '\nWEBSA_VM_NATIVE_STARTUP_EXIT=%s\n' "$?"
    find /opt/websa-client/MTA -maxdepth 3 -type f -name '*.log' -exec tail -30 {} \;
    tail -30 "$WINEPREFIX/drive_c/ProgramData/MTA San Andreas All/1.6/report.log"
    ;;
esac
printf '\nWEBSA_VM_FINISHED\n'
sync
/usr/local/bin/busybox poweroff -f
