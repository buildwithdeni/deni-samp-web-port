#!/bin/sh
set -eu
mkdir -p build
em++ -std=c++20 -O2 -I vendor/neon-transport \
  transport-wasm.cpp websocket-socket.cpp \
  vendor/neon-transport/MtaCipher.cpp \
  vendor/neon-transport/MtaOfflineCodec.cpp \
  vendor/neon-transport/MtaReliabilityCodec.cpp \
  vendor/neon-transport/MtaClientTransport.cpp \
  -s MODULARIZE=1 -s EXPORT_ES6=1 -s ENVIRONMENT=web \
  -s ALLOW_MEMORY_GROWTH=1 -s FILESYSTEM=0 \
  -s EXPORTED_FUNCTIONS='["_malloc","_free"]' \
  -s EXPORTED_RUNTIME_METHODS='["UTF8ToString"]' \
  -o build/mta-transport.js
