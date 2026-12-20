#!/bin/sh
# Cross-compile the M4K single-parent host for Windows x64 (mingw-w64).
# Output: resources/host/m4k-parent.exe (shipped; ~200 KB, no dependencies).
set -e
cd "$(dirname "$0")/.."
mkdir -p resources/host
x86_64-w64-mingw32-windres native/m4k-parent.rc -O coff -o /tmp/m4k-parent-res.o
x86_64-w64-mingw32-g++ -O2 -mwindows -static -s \
  -o resources/host/m4k-parent.exe native/m4k-parent.cpp /tmp/m4k-parent-res.o -ldwmapi
echo "built resources/host/m4k-parent.exe"
