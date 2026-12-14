FROM --platform=linux/amd64 ubuntu:24.04 AS guesttools
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends busybox-static && rm -rf /var/lib/apt/lists/*
FROM --platform=linux/386 websa-mta-native-probe:local AS nativeprobe
FROM ubuntu:24.04
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends qemu-system-x86 kmod cpio zstd gzip && rm -rf /var/lib/apt/lists/*
COPY --from=guesttools /usr/bin/busybox /guest-busybox
COPY --from=nativeprobe /module-probe.exe /guest-module-probe.exe
COPY init /guest-init
COPY run-guest.sh /guest-run
COPY prepare-boot.sh /prepare-boot
RUN chmod 755 /guest-init /guest-run /prepare-boot
ENTRYPOINT ["/prepare-boot"]
