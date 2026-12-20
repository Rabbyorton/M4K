// M4K Win32 helpers via koffi FFI (Windows only; lazy-loaded, no-op elsewhere).
// Used to track/position mpv's own borderless window under the Electron overlay.
'use strict';

let api = null, loadError = null, selfTestResult = null;
// v2.4 ROOT-CAUSE FIX (Rabby's v2.3 log): CreateRoundRectRgn lives in
// gdi32.dll, NOT user32.dll. Binding it from user32 threw inside load(),
// which disabled the ENTIRE FFI layer: no window sync (separated windows)
// and the square fallback skin. Now every function is bound from its
// correct DLL, individually: one missing function degrades only itself,
// never sync, never the skin.
//   user32:   FindWindowW GetWindowRect SetWindowPos ShowWindow IsIconic
//             IsWindow IsWindowVisible GetForegroundWindow SetWindowRgn
//             GetWindowLongPtrW SetWindowLongPtrW GetWindowThreadProcessId
//             GetTopWindow GetWindow
//   gdi32:    CreateRoundRectRgn DeleteObject
//   kernel32: OpenProcess SetPriorityClass CloseHandle
const BINDINGS = [
  ['user32.dll', 'FindWindowW', 'uintptr_t __stdcall FindWindowW(const char16_t *cls, const char16_t *title)'],
  ['user32.dll', 'GetWindowRect', 'int __stdcall GetWindowRect(uintptr_t hwnd, _Out_ M4K_RECT *rect)'],
  ['user32.dll', 'SetWindowPos', 'int __stdcall SetWindowPos(uintptr_t hwnd, uintptr_t after, int x, int y, int cx, int cy, uint32 flags)'],
  ['user32.dll', 'ShowWindow', 'int __stdcall ShowWindow(uintptr_t hwnd, int cmd)'],
  ['user32.dll', 'IsIconic', 'int __stdcall IsIconic(uintptr_t hwnd)'],
  ['user32.dll', 'IsWindow', 'int __stdcall IsWindow(uintptr_t hwnd)'],
  ['user32.dll', 'IsWindowVisible', 'int __stdcall IsWindowVisible(uintptr_t hwnd)'],
  ['user32.dll', 'GetForegroundWindow', 'uintptr_t __stdcall GetForegroundWindow()'],
  ['user32.dll', 'SetWindowRgn', 'int __stdcall SetWindowRgn(uintptr_t hwnd, uintptr_t rgn, int redraw)'],
  ['user32.dll', 'GetWindowLongPtrW', 'intptr_t __stdcall GetWindowLongPtrW(uintptr_t hwnd, int index)'],
  ['user32.dll', 'SetWindowLongPtrW', 'intptr_t __stdcall SetWindowLongPtrW(uintptr_t hwnd, int index, intptr_t value)'],
  ['user32.dll', 'GetWindowThreadProcessId', 'uint32 __stdcall GetWindowThreadProcessId(uintptr_t hwnd, _Out_ uint32 *pid)'],
  ['user32.dll', 'GetTopWindow', 'uintptr_t __stdcall GetTopWindow(uintptr_t hwnd)'],
  ['user32.dll', 'GetWindow', 'uintptr_t __stdcall GetWindow(uintptr_t hwnd, uint32 cmd)'],
  ['user32.dll', 'SetParent', 'uintptr_t __stdcall SetParent(uintptr_t child, uintptr_t parent)'],
  ['user32.dll', 'GetParent', 'uintptr_t __stdcall GetParent(uintptr_t hwnd)'],
  ['user32.dll', 'GetClientRect', 'int __stdcall GetClientRect(uintptr_t hwnd, _Out_ M4K_RECT *rect)'],
  ['gdi32.dll', 'CreateRoundRectRgn', 'uintptr_t __stdcall CreateRoundRectRgn(int x1, int y1, int x2, int y2, int w, int h)'],
  ['gdi32.dll', 'DeleteObject', 'int __stdcall DeleteObject(uintptr_t obj)'],
  ['dwmapi.dll', 'DwmSetWindowAttribute', 'int32 __stdcall DwmSetWindowAttribute(uintptr_t hwnd, uint32 attr, _In_ int32 *val, uint32 size)'],
  ['user32.dll', 'ClientToScreen', 'int __stdcall ClientToScreen(uintptr_t hwnd, _Inout_ M4K_POINT *pt)'],
  ['dwmapi.dll', 'DwmGetWindowAttribute', 'int32 __stdcall DwmGetWindowAttribute(uintptr_t hwnd, uint32 attr, _Out_ M4K_RECT *rect, uint32 size)'],
  ['kernel32.dll', 'OpenProcess', 'uintptr_t __stdcall OpenProcess(uint32 access, int inherit, uint32 pid)'],
  ['kernel32.dll', 'SetPriorityClass', 'int __stdcall SetPriorityClass(uintptr_t handle, uint32 cls)'],
  ['kernel32.dll', 'CloseHandle', 'int __stdcall CloseHandle(uintptr_t handle)'],
  // Phone-remote mouse (degrades alone if any binding fails):
  ['user32.dll', 'GetCursorPos', 'int __stdcall GetCursorPos(_Out_ M4K_POINT *pt)'],
  ['user32.dll', 'SetCursorPos', 'int __stdcall SetCursorPos(int x, int y)'],
  ['user32.dll', 'SendInput', 'uint32 __stdcall SendInput(uint32 n, _In_ M4K_INPUT *inputs, int32 cbSize)']
];
// Core sync = the user32 functions gluing depends on. Optional functions
// (rounded clip, idle priority, tool-window styling) may fail alone.
const CORE = ['GetWindowRect', 'SetWindowPos', 'IsWindow'];
function load() {
  if (api || loadError) return api;
  if (process.platform !== 'win32') { loadError = new Error('not windows'); return null; }
  let koffi;
  try { koffi = require('koffi'); }
  catch (e) { loadError = e; return null; }
  const libs = {};
  api = {};
  selfTestResult = {};
  try { api.RECT = koffi.struct('M4K_RECT', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' });
    api.POINT = koffi.struct('M4K_POINT', { x: 'int32', y: 'int32' }); }
  catch (e) { loadError = e; api = null; return null; }
  // INPUT/MOUSEINPUT for SendInput (remote mouse). Separate try: a struct
  // problem here must only disable the remote mouse, never window sync.
  // x64 layout: MOUSEINPUT 32 bytes (5x int32 + pad + uintptr), INPUT 40.
  try {
    api.MOUSEINPUT = koffi.struct('M4K_MOUSEINPUT',
      { dx: 'int32', dy: 'int32', mouseData: 'uint32', dwFlags: 'uint32', time: 'uint32', dwExtraInfo: 'uintptr_t' });
    api.INPUT = koffi.struct('M4K_INPUT', { type: 'uint32', mi: api.MOUSEINPUT }); // union member layout; mouse-only
    api.INPUT_SIZE = koffi.sizeof(api.INPUT);
    selfTestResult.INPUT = 'ok (sizeof=' + api.INPUT_SIZE + ')';
  } catch (e) { api.INPUT = null; api.INPUT_SIZE = 0; selfTestResult.INPUT = 'FAILED: ' + e.message; }
  for (const [dll, name, sig] of BINDINGS) {
    try {
      if (!libs[dll]) libs[dll] = koffi.load(dll);
      api[name] = libs[dll].func(sig);
      selfTestResult[name] = 'ok (' + dll + ')';
    } catch (e) {
      api[name] = null; // degrade this function only
      selfTestResult[name] = 'FAILED (' + dll + '): ' + e.message;
    }
  }
  return api;
}
// Startup self-test: { FunctionName: 'ok (dll)' | 'FAILED (dll): reason' }
function selfTest() { load(); return selfTestResult || { error: error() }; }
// True only when core user32 sync functions loaded. This — and only this —
// may trigger the square fallback skin in main.js.
function coreAvailable() {
  const a = load();
  return !!(a && CORE.every(n => typeof a[n] === 'function'));
}

const SW_HIDE = 0, SW_SHOWNA = 8, SW_RESTORE = 9;
const SWP_NOACTIVATE = 0x0010, SWP_NOZORDER = 0x0004, SWP_FRAMECHANGED = 0x0020;
const SWP_NOMOVE = 0x0002, SWP_NOSIZE = 0x0001;
const HWND_TOP = 0, HWND_TOPMOST = -1, HWND_NOTOPMOST = -2;
const GWL_EXSTYLE = -20, GWL_STYLE = -16, GWLP_HWNDPARENT = -8, GW_OWNER = 4;
const WS_POPUP = 0x80000000, WS_CHILD = 0x40000000, WS_CLIPSIBLINGS = 0x04000000;
const WS_EX_TOPMOST = 0x00000008;
const WS_EX_TOOLWINDOW = 0x00000080, WS_EX_NOACTIVATE = 0x08000000, WS_EX_APPWINDOW = 0x00040000;
const WS_EX_TRANSPARENT = 0x00000020; // mouse passes through to the overlay

function available() { return coreAvailable(); }
function error() { return loadError ? String(loadError.message || loadError) : null; }
function findWindow(title) {
  const a = load(); if (!a || !a.FindWindowW) return 0;
  try { return Number(a.FindWindowW(null, title)) || 0; } catch { return 0; }
}
function getRect(hwnd) {
  const a = load(); if (!a || !a.GetWindowRect || !hwnd) return null;
  const r = {};
  try { if (!a.GetWindowRect(hwnd, r)) return null; } catch { return null; }
  return { x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top };
}
// rect in physical pixels. afterHwnd: insert below that window (0 = keep z-order).
function setRect(hwnd, rect, afterHwnd) {
  const a = load(); if (!a || !a.SetWindowPos || !hwnd) return false;
  try {
    const flags = SWP_NOACTIVATE | (afterHwnd ? 0 : SWP_NOZORDER);
    return !!a.SetWindowPos(hwnd, afterHwnd || 0, Math.round(rect.x), Math.round(rect.y),
      Math.round(rect.width), Math.round(rect.height), flags);
  } catch { return false; }
}
// ---- z-order enforcement (fullscreen controls must stay ABOVE video) ----
// v2.5 BUG: sync only set z-order when the rect needed a snap. In fullscreen
// the rect never changes, so if mpv raised itself (VO reinit, file load,
// click) it stayed above the overlay forever: controls invisible, mouse and
// keyboard dead, Esc the only way out. These helpers let main.js verify and
// repair z-order on EVERY sync tick, not just on rect changes.
// True if window a is above window b in the top-level z-order,
// false if below, null if either is not found.
function isAbove(a, b) {
  const api = load(); if (!api || !api.GetTopWindow || !api.GetWindow || !a || !b) return null;
  try {
    let hwnd = Number(api.GetTopWindow(0)) || 0, guard = 0;
    while (hwnd && guard++ < 4000) {
      if (hwnd === a) return true;
      if (hwnd === b) return false;
      hwnd = Number(api.GetWindow(hwnd, 2)) || 0; // GW_HWNDNEXT
    }
    return null;
  } catch { return null; }
}
// Insert hwnd directly below belowHwnd without moving/resizing/activating.
function insertBelow(hwnd, belowHwnd) {
  const a = load(); if (!a || !a.SetWindowPos || !hwnd || !belowHwnd) return false;
  try { return !!a.SetWindowPos(hwnd, belowHwnd, 0, 0, 0, 0,
    SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE); } catch { return false; }
}
// Raise hwnd to the top of its band (HWND_TOP), no move/resize/activate.
function bringToTop(hwnd) {
  const a = load(); if (!a || !a.SetWindowPos || !hwnd) return false;
  try { return !!a.SetWindowPos(hwnd, HWND_TOP, 0, 0, 0, 0,
    SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE); } catch { return false; }
}
// Make hwnd topmost (above taskbar + normal windows) or release it.
function setTopmost(hwnd, topmost) {
  const a = load(); if (!a || !a.SetWindowPos || !hwnd) return false;
  try { return !!a.SetWindowPos(hwnd, topmost ? HWND_TOPMOST : HWND_NOTOPMOST, 0, 0, 0, 0,
    SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE); } catch { return false; }
}
function show(hwnd, visible) {
  const a = load(); if (!a || !a.ShowWindow || !hwnd) return;
  try { a.ShowWindow(hwnd, visible ? SW_SHOWNA : SW_HIDE); } catch {}
}
function isWindow(hwnd) { const a = load(); try { return !!(a && a.IsWindow && hwnd && a.IsWindow(hwnd)); } catch { return false; } }
function isIconic(hwnd) { const a = load(); try { return !!(a && a.IsIconic && hwnd && a.IsIconic(hwnd)); } catch { return false; } }
function foreground() { const a = load(); try { return a && a.GetForegroundWindow ? Number(a.GetForegroundWindow()) || 0 : 0; } catch { return 0; } }
// Make mpv's window inert, like the video surface inside the reference
// player's single window: tool window (no taskbar button), no-activate
// (never steals focus), transparent to mouse (clicks/drags land on the
// overlay, never on the black video window — Rabby could drag the black
// window separately at startup and it snapped over the UI, hiding it).
function makeToolWindow(hwnd) {
  const a = load(); if (!a || !a.GetWindowLongPtrW || !a.SetWindowLongPtrW || !a.SetWindowPos || !hwnd) return false;
  try {
    const ex = Number(a.GetWindowLongPtrW(hwnd, GWL_EXSTYLE));
    const next = (ex | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_TRANSPARENT) & ~WS_EX_APPWINDOW;
    a.SetWindowLongPtrW(hwnd, GWL_EXSTYLE, next);
    a.SetWindowPos(hwnd, 0, 0, 0, 0, 0, SWP_NOACTIVATE | SWP_NOZORDER | SWP_FRAMECHANGED | 0x0001 | 0x0002); // NOMOVE|NOSIZE
    return true;
  } catch { return false; }
}

// Clip a window to rounded corners (radius in physical px; 0 = square again).
// SetWindowRgn takes ownership of the region handle — do not delete it.
let lastRgnKey = '';
function setRoundCorners(hwnd, width, height, radius) {
  const a = load(); if (!a || !a.SetWindowRgn || !hwnd) return false;
  if (radius >= 1 && !a.CreateRoundRectRgn) return false; // clip unavailable: skin CSS frame stays rounded, sync unaffected
  const key = [hwnd, width, height, radius].join('x');
  if (key === lastRgnKey) return true;
  try {
    if (!radius || radius < 1) { a.SetWindowRgn(hwnd, 0, 1); lastRgnKey = key; return true; }
    const rgn = a.CreateRoundRectRgn(0, 0, Math.round(width) + 1, Math.round(height) + 1,
      Math.round(radius) * 2, Math.round(radius) * 2);
    if (!rgn) return false;
    const ok = !!a.SetWindowRgn(hwnd, rgn, 1);
    if (ok) lastRgnKey = key;
    return ok;
  } catch { return false; }
}

// v3.0.0: rounded corners via DWM, NOT SetWindowRgn. A window region makes
// DWM drop its shadow and clips with aliased (jagged) edges; the host already
// asks for DWMWCP_ROUND, so the region was fighting it. Win11 only (no-op
// elsewhere). pref: 1 = DONOTROUND (fullscreen/maximized), 2 = ROUND (8px).
let lastCornerKey = '';
function setCornerPreference(hwnd, round) {
  const a = load(); if (!a || !a.DwmSetWindowAttribute || !hwnd) return false;
  const key = hwnd + ':' + (round ? 2 : 1);
  if (key === lastCornerKey) return true;
  try {
    // clear any leftover window region once, or DWM keeps the shadow off
    if (a.SetWindowRgn) a.SetWindowRgn(hwnd, 0, 1);
    const hr = a.DwmSetWindowAttribute(hwnd, 33, [round ? 2 : 1], 4); // DWMWA_WINDOW_CORNER_PREFERENCE
    if (hr === 0) lastCornerKey = key;
    return hr === 0;
  } catch { return false; }
}

// Owning PID of a window (0 if unknown). Used to make sure we glue to the
// MAIN mpv process window, never a storyboard/thumbnail mpv instance.
function windowPid(hwnd) {
  const a = load(); if (!a || !a.GetWindowThreadProcessId || !hwnd) return 0;
  const out = [0];
  try { a.GetWindowThreadProcessId(hwnd, out); return out[0] >>> 0; } catch { return 0; }
}
// Find a visible top-level window owned by pid (largest one wins).
function findWindowByPid(pid) {
  const a = load(); if (!a || !a.GetTopWindow || !a.GetWindow || !pid) return 0;
  try {
    let hwnd = Number(a.GetTopWindow(0)) || 0;
    let best = 0, bestArea = 0, guard = 0;
    while (hwnd && guard++ < 2000) {
      if (windowPid(hwnd) === pid && (!a.IsWindowVisible || a.IsWindowVisible(hwnd))) {
        const r = getRect(hwnd);
        const area = r ? r.width * r.height : 0;
        if (area > bestArea) { best = hwnd; bestArea = area; }
      }
      hwnd = Number(a.GetWindow(hwnd, 2)) || 0; // GW_HWNDNEXT
    }
    return best;
  } catch { return 0; }
}
// Drop a helper process (storyboard thumbnails) to idle priority so it
// never competes with playback on a 4-core i5.
function setIdlePriority(pid) {
  const a = load(); if (!a || !a.OpenProcess || !a.SetPriorityClass || !pid) return false;
  try {
    const h = a.OpenProcess(0x0200, 0, pid); // PROCESS_SET_INFORMATION
    if (!h) return false;
    const ok = !!a.SetPriorityClass(h, 0x00000040); // IDLE_PRIORITY_CLASS
    if (a.CloseHandle) a.CloseHandle(h);
    return ok;
  } catch { return false; }
}

// ---- single-parent structure (v2.6, Rabby: "fix it in one shot") ----
// mpv becomes a CHILD of the native parent host; the Electron overlay is
// OWNED by the host. Windows guarantees an owned window stays above its
// owner (and therefore above the owner's child video), and a child window
// cannot be dragged or positioned independently of its parent. That
// eliminates the whole recurring class: black window over UI, separately
// draggable video, fullscreen controls buried under the picture.
function firstChild(hwnd) { // GW_CHILD=5: mpv --wid child of host
  const a = load(); if (!a || !a.GetWindow || !hwnd) return 0;
  try { return Number(a.GetWindow(hwnd, 5)) || 0; } catch { return 0; }
}
function getParent(hwnd) {
  const a = load(); if (!a || !a.GetParent || !hwnd) return 0;
  try { return Number(a.GetParent(hwnd)) || 0; } catch { return 0; }
}
function getOwner(hwnd) {
  const a = load(); if (!a || !a.GetWindow || !hwnd) return 0;
  try { return Number(a.GetWindow(hwnd, GW_OWNER)) || 0; } catch { return 0; }
}
function setOwner(hwnd, owner) {
  const a = load(); if (!a || !a.SetWindowLongPtrW || !hwnd || !owner) return false;
  try { a.SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, owner); return getOwner(hwnd) === owner; }
  catch { return false; }
}
function clientRect(hwnd) {
  const a = load(); if (!a || !a.GetClientRect || !hwnd) return null;
  const r = {};
  try { if (!a.GetClientRect(hwnd, r)) return null; } catch { return null; }
  return { x: 0, y: 0, width: r.right - r.left, height: r.bottom - r.top };
}
function clientScreenRect(hwnd) {
  const a = load(); if (!a || !a.GetClientRect || !a.ClientToScreen || !hwnd) return null;
  const r = {}, pt = { x: 0, y: 0 };
  try { if (!a.GetClientRect(hwnd, r) || !a.ClientToScreen(hwnd, pt)) return null; } catch { return null; }
  return { x: pt.x, y: pt.y, width: r.right - r.left, height: r.bottom - r.top };
}
function extendedFrameBounds(hwnd) {
  const a = load(); if (!a || !a.DwmGetWindowAttribute || !hwnd) return null;
  const r = {};
  try { if (a.DwmGetWindowAttribute(hwnd, 9, r, 16) !== 0) return null; } catch { return null; }
  return { x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top };
}
// Reparent hwnd as an inert child of parent. Verified by reading the
// parent back; returns true only when the structure is proven in place.
function makeChildWindow(hwnd, parent) {
  const a = load();
  if (!a || !a.SetParent || !a.GetWindowLongPtrW || !a.SetWindowLongPtrW || !hwnd || !parent) return false;
  try {
    if (getParent(hwnd) === parent) return true;
    const style = Number(a.GetWindowLongPtrW(hwnd, GWL_STYLE));
    a.SetWindowLongPtrW(hwnd, GWL_STYLE, (style & ~WS_POPUP) | WS_CHILD | WS_CLIPSIBLINGS);
    const ex = Number(a.GetWindowLongPtrW(hwnd, GWL_EXSTYLE));
    a.SetWindowLongPtrW(hwnd, GWL_EXSTYLE,
      (ex | WS_EX_NOACTIVATE | WS_EX_TRANSPARENT) & ~WS_EX_APPWINDOW & ~WS_EX_TOPMOST);
    a.SetParent(hwnd, parent);
    a.SetWindowPos(hwnd, 0, 0, 0, 0, 0,
      SWP_NOACTIVATE | SWP_NOZORDER | SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE);
    return getParent(hwnd) === parent;
  } catch { return false; }
}

// v2.8 resize-input fix: host + mpv child must be 100% input-transparent
// everywhere incl. corners/edges, or they cover the overlay's resize
// handles (corner drags refused 'another window covers that point',
// pointerup lost crossing the host layer, no drag end). Re-assert the
// exstyle and VERIFY by readback; returns {ok, repaired, ex}.
function ensureInputTransparent(hwnd) {
  const a = load();
  if (!a || !a.GetWindowLongPtrW || !a.SetWindowLongPtrW || !hwnd) return { ok: false, repaired: false, ex: 0 };
  try {
    const want = WS_EX_TRANSPARENT | WS_EX_NOACTIVATE;
    let ex = Number(a.GetWindowLongPtrW(hwnd, GWL_EXSTYLE)) >>> 0;
    let repaired = false;
    if ((ex & want) !== want || (ex & WS_EX_APPWINDOW)) {
      a.SetWindowLongPtrW(hwnd, GWL_EXSTYLE, (ex | want) & ~WS_EX_APPWINDOW);
      if (a.SetWindowPos) a.SetWindowPos(hwnd, 0, 0, 0, 0, 0,
        SWP_NOACTIVATE | SWP_NOZORDER | SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE);
      repaired = true;
      ex = Number(a.GetWindowLongPtrW(hwnd, GWL_EXSTYLE)) >>> 0;
    }
    return { ok: (ex & want) === want, repaired, ex };
  } catch { return { ok: false, repaired: false, ex: 0 }; }
}

// NOTE: no native modal drag here. Blocking SendMessage
// (WM_SYSCOMMAND/WM_NCLBUTTONDOWN) on Electron's main thread killed the
// app during drag on Rabby's PC; drag/resize is JS total-travel only
// (see main.js window-drag-start / window-drag-total).
// Taskbar: owned windows get NO taskbar button (Windows rule) and
// ensureInputTransparent strips WS_EX_APPWINDOW from host — together M4K
// was invisible on taskbar. Force APPWINDOW (not TOOLWINDOW) on overlay.
function setAppWindow(hwnd) {
  const a = load(); if (!a || !a.GetWindowLongPtrW || !a.SetWindowLongPtrW || !hwnd) return 0;
  try { let ex = Number(a.GetWindowLongPtrW(hwnd, GWL_EXSTYLE)) >>> 0;
    const want = (ex | WS_EX_APPWINDOW) & ~WS_EX_TOOLWINDOW;
    if (want !== ex) { a.SetWindowLongPtrW(hwnd, GWL_EXSTYLE, want);
      if (a.SetWindowPos) a.SetWindowPos(hwnd, 0, 0, 0, 0, 0, SWP_NOACTIVATE | SWP_NOZORDER | SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE);
      ex = Number(a.GetWindowLongPtrW(hwnd, GWL_EXSTYLE)) >>> 0; }
    return ex; } catch { return 0; }
}
// ---- phone-remote mouse (user32 GetCursorPos/SetCursorPos/SendInput) ----
const MOUSEEVENTF_MOVE = 0x0001, MOUSEEVENTF_WHEEL = 0x0800, MOUSEEVENTF_HWHEEL = 0x1000;
const MOUSE_BUTTON_FLAGS = { // [down, up]
  left: [0x0002, 0x0004], right: [0x0008, 0x0010], middle: [0x0020, 0x0040]
};
function mouseAvailable() {
  const a = load();
  return !!(a && a.SendInput && a.INPUT && a.INPUT_SIZE > 0);
}
function sendMouseInputs(list) {
  const a = load();
  if (!a || !a.SendInput || !a.INPUT || !list.length) return false;
  try {
    const inputs = list.map(m => ({ type: 0, mi: { dx: m.dx | 0, dy: m.dy | 0,
      mouseData: (m.mouseData || 0) >>> 0, dwFlags: m.dwFlags >>> 0, time: 0, dwExtraInfo: 0 } }));
    return a.SendInput(inputs.length, inputs, a.INPUT_SIZE) === inputs.length;
  } catch { return false; }
}
function cursorPos() {
  const a = load(); if (!a || !a.GetCursorPos) return null;
  const pt = {};
  try { return a.GetCursorPos(pt) ? { x: pt.x, y: pt.y } : null; } catch { return null; }
}
// Relative move in physical pixels. Get+SetCursorPos is exact across
// monitors; SendInput relative move is the fallback if either is missing.
function mouseMove(dx, dy) {
  dx = Math.round(dx) || 0; dy = Math.round(dy) || 0;
  if (!dx && !dy) return true;
  const a = load(); if (!a) return false;
  const pos = cursorPos();
  if (pos && a.SetCursorPos) {
    try { if (a.SetCursorPos(pos.x + dx, pos.y + dy)) return true; } catch {}
  }
  return sendMouseInputs([{ dx, dy, dwFlags: MOUSEEVENTF_MOVE }]);
}
function mouseButton(button, down) {
  const flags = MOUSE_BUTTON_FLAGS[button || 'left'];
  if (!flags) return false;
  return sendMouseInputs([{ dwFlags: down ? flags[0] : flags[1] }]);
}
function mouseClick(button, count) {
  const flags = MOUSE_BUTTON_FLAGS[button || 'left'];
  if (!flags) return false;
  const n = Math.max(1, Math.min(3, count | 0 || 1));
  const list = [];
  for (let i = 0; i < n; i++) list.push({ dwFlags: flags[0] }, { dwFlags: flags[1] });
  return sendMouseInputs(list); // back-to-back pairs register as double-click
}
// dy > 0 = scroll down, dx > 0 = scroll right; 1.0 = one wheel notch (120).
function mouseScroll(dx, dy) {
  const list = [];
  const v = Math.round((dy || 0) * 120), hz = Math.round((dx || 0) * 120);
  if (v) list.push({ dwFlags: MOUSEEVENTF_WHEEL, mouseData: -v }); // wheel-down is negative
  if (hz) list.push({ dwFlags: MOUSEEVENTF_HWHEEL, mouseData: hz });
  return list.length ? sendMouseInputs(list) : true;
}
module.exports = { setCornerPreference, setAppWindow, available, coreAvailable, selfTest, error, findWindow, findWindowByPid, windowPid, setIdlePriority, getRect, setRect, show, isWindow, isIconic, foreground, makeToolWindow, setRoundCorners, isAbove, insertBelow, bringToTop, setTopmost, firstChild, getParent, getOwner, setOwner, clientRect, clientScreenRect, extendedFrameBounds, makeChildWindow, ensureInputTransparent, mouseAvailable, cursorPos, mouseMove, mouseButton, mouseClick, mouseScroll };
