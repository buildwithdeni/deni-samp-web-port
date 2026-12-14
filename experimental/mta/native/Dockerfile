FROM i386/debian:bookworm-slim
ENV DEBIAN_FRONTEND=noninteractive WINEDEBUG=-all WINEARCH=win32 WINEPREFIX=/tmp/websa-wine
RUN apt-get update && apt-get install -y --no-install-recommends wine wine32 xvfb xauth gcc-mingw-w64-i686 && rm -rf /var/lib/apt/lists/*
COPY module-probe.c /src/module-probe.c
RUN i686-w64-mingw32-gcc -Os -Wall -Wextra -Werror /src/module-probe.c -o /module-probe.exe
# This diagnostic has no target server parameter and must run --network none.
ENTRYPOINT ["xvfb-run", "-a", "wine", "/module-probe.exe"]
