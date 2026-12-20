# M4K native window host (prototype, NOT the default path)

`m4k-host.cpp` is a single-parent-window host: one WS_POPUP parent owns an
mpv child window (`--wid`) inset by the 18px shadow margin and a transparent
WebView2 overlay child showing the exact v2.2 HTML skin. Children are laid
out in `WM_SIZE`, so video and controls cannot separate. Electron would stay
the logic brain over stdin/stdout JSON lines (protocol documented in the
source header; renderer shim matches the Electron preload API).

Status: compiles clean with mingw-w64 (`./build-host.sh` ->
`resources/host/m4k-host.exe`, PE32+ x86-64 GUI, WebView2Loader.dll beside
it). NOT wired as the default: the v2.3 separation root cause was a wrong-DLL
FFI binding (CreateRoundRectRgn from user32 instead of gdi32), fixed in
`src/win32.js` with per-function degradation + startup self-test. The proven
two-window sync + exact v2.2 skin stays primary until Rabby's PC confirms
the FFI fix; this host is the fallback architecture if separation ever
recurs. Unproven without Windows: WebView2 transparency over the mpv child,
DWM glass shadow margin, drag-drop file paths, focus/keyboard.

## m4k-parent.exe — shipped single-parent host (v2.6)

`m4k-parent.cpp` is a tiny (~200 KB) native top-level window. Electron
reparents the mpv window INTO it as an inert child (bottom) and makes the
transparent controls overlay an OWNED window of the host — Windows keeps
owned windows above their owner, so controls are structurally above the
video child in windowed and fullscreen modes. The host starts hidden and
is revealed only at first frame, so the black idle video window can never
cover the welcome UI or be dragged separately. If host spawn or the
GetParent/GetOwner proof fails, main.js falls back to the two-window sync
and logs it. Build: `./native/build-parent.sh`.
