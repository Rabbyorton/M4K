#!/bin/sh
# Cross-compile the M4K native window host for Windows x64 (mingw-w64).
# Output: resources/host/m4k-host.exe (+ WebView2Loader.dll beside it).
set -e
cd "$(dirname "$0")/.."
mkdir -p resources/host
x86_64-w64-mingw32-g++ -O2 -std=c++17 -municode -mwindows \
  -I native/include \
  native/m4k-host.cpp \
  -o resources/host/m4k-host.exe \
  native/lib/x64/WebView2Loader.dll.lib \
  -ldwmapi -lshell32 -lole32 -loleaut32 -luuid \
  -static-libgcc -static-libstdc++
echo "built resources/host/m4k-host.exe"
