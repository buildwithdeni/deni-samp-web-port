#!/bin/sh
set -eu
mkdir -p build/lua-objects
for source in vendor/mta-lua51/src/*.c; do
  case "$source" in */print.c|*/linit.c|*/liolib.c|*/loslib.c|*/loadlib.c) continue;; esac
  object="build/lua-objects/$(basename "$source" .c).o"
  emcc -O2 -I vendor/mta-lua51/src -c "$source" -o "$object"
done
em++ -std=c++20 -O2 -I vendor/mta-lua51/src lua-wasm.cpp build/lua-objects/*.o \
  -s MODULARIZE=1 -s EXPORT_ES6=1 -s ENVIRONMENT=web -s FILESYSTEM=0 \
  -s ALLOW_MEMORY_GROWTH=1 -s MAXIMUM_MEMORY=33554432 \
  -s EXPORTED_FUNCTIONS='["_malloc","_free"]' -s EXPORTED_RUNTIME_METHODS='["UTF8ToString"]' \
  -o build/mta-lua.js
