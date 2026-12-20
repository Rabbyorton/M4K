// M4K Player v2.9 — Electron transparent overlay + native parent host (m4k-parent.exe) owning an mpv --wid child.
// v2 embedded mpv via --wid into a Chromium BrowserWindow; Chromium's black
// renderer surface covered the video (audio played, picture black). Now mpv
// owns a real top-level window and the transparent HTML overlay tracks it
// via Win32 (koffi): move/resize/fullscreen/PiP/minimize stay in sync, and
// the overlay is always kept directly above the video window.
'use strict';
const { app, BrowserWindow, ipcMain, dialog, clipboard, shell, screen, nativeImage } = require('electron');
const path = require('path'), fs = require('fs'), os = require('os'), crypto = require('crypto'), https = require('https');
const { spawn, execFile } = require('child_process');
const { MpvIpc } = require('./mpv-ipc');
const shared = require('./shared');
const win32 = require('./win32');
const geometry = require('./geometry');
const { ensureHostExe } = require('./host-extract');
const { createRemoteServer, generatePairingCode, isPairingCode, DEFAULT_PORT: REMOTE_PORT } = require('./remote-server');

const isWin = process.platform === 'win32';
const appRoot = app.isPackaged ? path.dirname(process.execPath) : path.join(__dirname, '..');
const resDir = app.isPackaged ? process.resourcesPath : path.join(__dirname, '..', 'resources');
const mpvExe = path.join(resDir, 'mpv', isWin ? 'mpv.exe' : 'mpv');
const mpvConfig = path.join(resDir, 'mpv', 'portable_config');
const shaderDir = path.join(mpvConfig, 'shaders');
const userShaderDir = path.join(appRoot, 'shaders-custom');
const fontsDir = path.join(appRoot, 'fonts'); // portable custom subtitle fonts, next to M4K.exe
function writable(p) { try { fs.accessSync(path.dirname(p), fs.constants.W_OK); return true; } catch { return false; } }
const settingsPath = writable(path.join(appRoot, 'settings.json')) ? path.join(appRoot, 'settings.json')
  : path.join(app.getPath('userData'), 'settings.json');
const debugLogPath = writable(path.join(appRoot, 'm4k-debug.log')) ? path.join(appRoot, 'm4k-debug.log')
  : path.join(app.getPath('userData'), 'm4k-debug.log');
const mpvLogPath = path.join(path.dirname(debugLogPath), 'm4k-mpv.log');
function log(...parts) {
  const line = `[${new Date().toISOString()}] ${parts.map(p => typeof p === 'string' ? p : JSON.stringify(p)).join(' ')}\n`;
  try { fs.appendFileSync(debugLogPath, line); } catch {}
  console.log(line.trim());
}

let settings = { ...shared.DEFAULTS };
try { settings = { ...shared.DEFAULTS, ...JSON.parse(fs.readFileSync(settingsPath, 'utf8')) }; } catch {}
// v2.9.1 stutter fix (i5-7500/iGPU): NM4K Fast shader chain + medium deband
// dropped frames in plain playback. One-time migration to smooth defaults;
// user can re-enable NM4K in Settings any time.
if (!settings.perf291) { settings.perf291 = true; if (settings.nm4k === 'fast') settings.nm4k = 'off'; if (settings.deband === 'medium') settings.deband = 'light'; if (settings.sharpness === 'spline36') settings.sharpness = 'mitchell'; }
delete settings.showQuality; // v2.1: local player, no server/quality setting
settings.playback = shared.normalizePlayback(settings.playback);
settings.shortcuts = shared.normalizeShortcuts(settings.shortcuts);
settings.color = shared.normalizeColor(settings.color);
settings.colorPresets = shared.normalizeColorPresets(settings.colorPresets);
settings.colorPreset = shared.matchingColorPresetName(settings.color, settings.colorPresets, settings.colorPreset);
let saveTimer = null;
function scheduleSaveSettings() { clearTimeout(saveTimer); saveTimer = setTimeout(saveSettings, 400); }
function saveSettings() { clearTimeout(saveTimer); saveTimer = null;
  try { const tmp = settingsPath + '.tmp';
    const fd = fs.openSync(tmp, 'w');
    try { fs.writeFileSync(fd, JSON.stringify(settings, null, 2)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, settingsPath);
    try { const dfd = fs.openSync(path.dirname(settingsPath), 'r'); try { fs.fsyncSync(dfd); } finally { fs.closeSync(dfd); } } catch {}
  } catch (e) { log('settings save failed', e.message); } }
if (!isPairingCode(settings.remoteCode)) { settings.remoteCode = generatePairingCode(); saveSettings(); } // phone-remote pairing code, persistent until regenerated

let overlay = null, mpvProc = null, ipc = null;
let state = {}; let currentFile = null; let queueFiles = []; let pip = false, savedBounds = null, prePipAot = false, autoCropPending = false;
let videoReady = false; // mpv window stays hidden until first frame (file-loaded)
let mpvHwnd = 0, mpvTitle = '', syncTimer = null, relaunchTimer = null, thumbChild = null, quitting = false, draggingUntil = 0;
// Single-parent structure: native host owns the video as its child; the
// overlay is owned by the host (always above). parented=false only if the
// host/reparent could not be proven, then the old two-window sync runs.
let hostProc = null, hostHwnd = 0, parented = false, hostFailed = false;
// Host exe is embedded in app.asar (assets/host/) and extracted to
// userData/host/ at runtime, so an app.asar-only update carries it.
// resources/host remains as a fallback for full installs.
function resolveHostExe() {
  const r = ensureHostExe({
    embeddedPath: path.join(__dirname, '..', 'assets', 'host', 'm4k-parent.exe'),
    externalPath: path.join(resDir, 'host', 'm4k-parent.exe'),
    userDataDir: app.getPath('userData'),
    log
  });
  if (r) log('parent host resolved', { source: r.source, path: r.path, sha256: r.sha256 });
  return r ? r.path : null;
}

// ---- video-output fallback ladder (black-screen insurance) ----
// Rung 0 is the quality path; each next rung is safer on old Intel iGPUs.
// A rung is abandoned only on hard evidence: mpv exits, VO init errors in
// the mpv log, or a loaded video track with no configured VO.
const VO_RUNGS = [
  { name: 'gpu-next + hwdec auto-safe', args: ['--vo=gpu-next', '--hwdec=auto-safe'] },
  { name: 'gpu d3d11 + hwdec auto-safe', args: ['--vo=gpu', '--gpu-api=d3d11', '--hwdec=auto-safe'] },
  { name: 'gpu opengl + software decode', args: ['--vo=gpu', '--gpu-api=opengl', '--hwdec=no'] },
  { name: 'gpu (defaults) + software decode', args: ['--vo=gpu', '--hwdec=no', '--gpu-context=win'] }
];
let voRung = 0, voCheckTimer = null, relaunching = false;

function fileFromArgv(argv) {
  for (const a of argv.slice(1)) {
    const stream = shared.normalizeStreamUrl(a);
    if (stream && /^[a-z][a-z0-9+.-]*:\/\//i.test(a)) return stream;
    const ext = path.extname(a).slice(1).toLowerCase();
    if (shared.VIDEO_EXTS.includes(ext) && fs.existsSync(a)) return a;
  }
  return null;
}
const initialFile = fileFromArgv(process.argv);

const gotSingleLock = app.requestSingleInstanceLock();
if (!gotSingleLock) { app.exit(0); } // v3.0.0: app.quit() alone still let whenReady() build a second window
app.on('second-instance', (_e, argv) => {
  const f = fileFromArgv(argv);
  if (overlay) { if (overlay.isMinimized()) overlay.restore(); overlay.show(); overlay.focus(); }
  if (f) openFile(f);
});

function send(channel, data) { if (overlay && !overlay.isDestroyed()) overlay.webContents.send(channel, data); }
function overlayHwnd() {
  if (!overlay || overlay.isDestroyed()) return 0;
  const h = overlay.getNativeWindowHandle();
  return h.length >= 8 ? Number(h.readBigUInt64LE(0)) : h.readUInt32LE(0);
}
// Electron bounds are DIP; Win32 wants physical pixels.
// v2.2 BUG (separated windows): sync cached the desired rect in lastSyncKey
// and returned early whenever it was unchanged, WITHOUT checking mpv's
// actual rect. mpv repositions itself when a file loads, so the offset was
// never corrected. v2.3: every sync reads the actual rect back and snaps
// whenever position differs by >2px. Deadband never applies to position.
const SHADOW_MARGIN = 0; // v2.9.4 single-window: NO margin offset math. Host, overlay and video share IDENTICAL bounds; native DWM shadow (hasShadow) replaces CSS margin shadow.
const CORNER_RADIUS = 14; // DIP
let fallbackSquare = false;
let fullscreen = false, preFsBounds = null, preFsAlwaysOnTop = false; // manual true-fullscreen state // Win32 sync failing => glued square beats separated pretty
let syncFailStreak = 0, toolWindowDoneFor = 0, lastRectLogAt = 0, lastFindLogAt = 0;
function isSquareWindow() { return fallbackSquare || fullscreen || !overlay || overlay.isFullScreen() || overlay.isMaximized(); }
function displayScale() {
  try { return screen.getDisplayMatching(overlay.getBounds()).scaleFactor || 1; } catch { return 1; }
}
function samePhysRect(a, b) {
  return !!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}
function overlayPhysicalRect(boundsOverride) {
  if (!boundsOverride && isWin) {
    const cr = win32.clientScreenRect(overlayHwnd());
    if (cr && cr.width > 0 && cr.height > 0) return cr;
  }
  const b = boundsOverride || overlay.getBounds();
  try {
    if (screen.dipToScreenRect) { const r = screen.dipToScreenRect(overlay, b);
      return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }; }
  } catch {}
  return geometry.dipRectToPhysical(b, displayScale());
}
function videoPhysicalRect(boundsOverride) {
  const sf = displayScale();
  if (fullscreen) { // true fullscreen: full display, no margin, taskbar covered
    const disp = screen.getDisplayMatching(overlay.getBounds());
    try { if (screen.dipToScreenRect) { const r = screen.dipToScreenRect(overlay, disp.bounds);
      return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height), sf: disp.scaleFactor }; } } catch {}
    return { ...geometry.fullscreenVideoRect(disp.bounds, disp.scaleFactor), sf: disp.scaleFactor };
  }
  const phys = overlayPhysicalRect(boundsOverride);
  const rect = isSquareWindow() ? phys : geometry.insetRect(phys, SHADOW_MARGIN, sf);
  return { ...rect, sf };
}
// Manual true fullscreen. Electron setFullScreen() alone on this transparent
// frameless window left the taskbar visible + shadow margin (v2.4 shot 516),
// so: bounds = full display, always-on-top at screen-saver level (above the
// taskbar), square/no-margin video rect. Exit restores previous bounds.
function setFullscreen(on) {
  if (!overlay || overlay.isDestroyed() || on === fullscreen) { if (on === fullscreen) forceResync('fullscreen-noop'); return; }
  if (on) {
    preFsBounds = overlay.getBounds(); preFsAlwaysOnTop = overlay.isAlwaysOnTop();
    if (overlay.isMaximized()) overlay.unmaximize();
    fullscreen = true;
    const disp = screen.getDisplayMatching(preFsBounds);
    overlay.setAlwaysOnTop(true, 'screen-saver');
    overlay.setBounds(disp.bounds);
    log('fullscreen enter (manual true fullscreen)', { display: disp.bounds, sf: disp.scaleFactor, parented, hostHwnd, mpvParent: mpvHwnd ? win32.getParent(mpvHwnd) : 0, overlayOwner: win32.getOwner(overlayHwnd()) });
  } else {
    fullscreen = false;
    overlay.setAlwaysOnTop(preFsAlwaysOnTop);
    if (preFsBounds) overlay.setBounds(preFsBounds);
    log('fullscreen exit, restored bounds', preFsBounds);
  }
  // Controls must receive mouse + keyboard in fullscreen. A click-through
  // flag set by the shadow margin before entering fullscreen used to stick
  // (the ignore-mouse handler dropped the un-ignore while fullscreen), so
  // reset it explicitly on every transition and take focus/top.
  overlay.setIgnoreMouseEvents(false);
  overlay.show(); overlay.moveTop(); overlay.focus();
  send('window-state', winState());
  notifyRemoteState('fullscreen');
  forceResync(on ? 'fullscreen-enter' : 'fullscreen-exit');
}
function logRects(reason, want, actual) {
  const now = Date.now();
  if (now - lastRectLogAt < 2000) return; // throttled
  lastRectLogAt = now;
  log('window sync', reason, { overlayDip: overlay.getBounds(), overlayPhys: overlayPhysicalRect(),
    want, actual, offset: geometry.rectOffset(actual, want), sf: displayScale(),
    square: isSquareWindow(), fallbackSquare, mpvHwnd, mpvPid: mpvProc ? mpvProc.pid : 0 });
}
// Spawn the native parent host and make the overlay its owned window.
// The host starts hidden; it (and the video child inside it) is revealed
// only when the first frame is ready, under the already-visible welcome UI.
function startHost(done) {
  if (!isWin || hostFailed || hostHwnd) return done(!!hostHwnd);
  const hostExe = resolveHostExe();
  if (!hostExe) { hostFailed = true; log('parent host missing (embedded + external), two-window fallback'); return done(false); }
  let settled = false;
  const finish = (ok) => { if (!settled) { settled = true; done(ok); } };
  try {
    hostProc = spawn(hostExe, [], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  } catch (e) { hostFailed = true; log('parent host spawn failed, two-window fallback', e.message); return done(false); }
  hostProc.on('error', (e) => { hostFailed = true; log('parent host error, two-window fallback', e.message); finish(false); });
  hostProc.on('exit', (code, signal) => { log('parent host exited', { code, signal, quitting });
    if (!quitting && hostHwnd) { hostHwnd = 0; parented = false; hostFailed = true; forceResync('host-exit-fallback'); } });
  let buf = '';
  hostProc.stderr.on('data', d => log('[host]', String(d).slice(0,300)));
    hostProc.stdout.on('data', (d) => {
    buf += String(d);
    const m = buf.match(/HWND (\d+)/);
    if (!m || hostHwnd) return;
    hostHwnd = Number(m[1]);
    const owned = win32.setOwner(overlayHwnd(), hostHwnd);
    log('parent host ready', { hostHwnd, overlayHwnd: overlayHwnd(), overlayOwner: win32.getOwner(overlayHwnd()), owned, overlayExstyle: win32.setAppWindow(overlayHwnd()) }); // taskbar button
    if (!owned) { hostFailed = true; log('overlay ownership NOT proven, two-window fallback'); }
    finish(owned);
  });
  setTimeout(() => { if (!hostHwnd) { hostFailed = true; log('parent host timeout, two-window fallback'); finish(false); } }, 3000);
}
function adoptMpvWindow() {
  const pid = mpvProc ? mpvProc.pid : 0;
  let hwnd = (hostHwnd && win32.firstChild(hostHwnd)) || (pid ? win32.findWindowByPid(pid) : 0); // --wid child first
  if (!hwnd && mpvTitle) {
    const byTitle = win32.findWindow(mpvTitle);
    if (byTitle) {
      const owner = win32.windowPid(byTitle);
      if (!pid || owner === pid) hwnd = byTitle;
      else if (Date.now() - lastFindLogAt > 5000) { lastFindLogAt = Date.now();
        log('window sync: title match owned by wrong pid, ignoring', { byTitle, owner, pid }); }
    }
  }
  if (hwnd && hwnd !== mpvHwnd) {
    mpvHwnd = hwnd;
    log('mpv window adopted by pid', { hwnd, pid, rect: win32.getRect(hwnd) });
  }
  if (mpvHwnd && toolWindowDoneFor !== mpvHwnd) {
    // Preferred: mpv becomes the host's inert child (structurally below the
    // owned overlay, inseparable, undraggable). Proven by GetParent readback.
    if (hostHwnd && !hostFailed && win32.makeChildWindow(mpvHwnd, hostHwnd)) {
      parented = true; toolWindowDoneFor = mpvHwnd;
      log('SINGLE-PARENT proven: video is host child, overlay owned by host', {
        hostHwnd, mpvHwnd, mpvParent: win32.getParent(mpvHwnd),
        overlayHwnd: overlayHwnd(), overlayOwner: win32.getOwner(overlayHwnd()),
        hostRect: win32.getRect(hostHwnd), childRect: win32.getRect(mpvHwnd) });
    } else if (win32.makeToolWindow(mpvHwnd)) {
      toolWindowDoneFor = mpvHwnd;
      log('two-window fallback active (reparent not proven)', { hostHwnd, hostFailed });
    }
  }
  return mpvHwnd;
}
// The reference player is one window: video surface below, transparent
// controls overlay always above. With two top-level windows that guarantee
// must be re-asserted continuously — mpv can raise itself on VO reinit or
// file load, and rect-only sync never notices (fullscreen rect is constant).
let lastZLogAt = 0;
let lastInputLogAt = 0;
function assertInputTransparency(reason) {
  if (!isWin) return;
  if (overlay && !overlay.isDestroyed()) win32.setAppWindow(overlayHwnd()); // keep taskbar button
  for (const [name, hwnd] of [['host', hostHwnd], ['mpv', mpvHwnd]]) {
    if (!hwnd) continue;
    const r = win32.ensureInputTransparent(hwnd);
    if ((r.repaired || !r.ok) && Date.now() - lastInputLogAt > 2000) {
      lastInputLogAt = Date.now();
      log('input transparency ' + (r.ok ? 'repaired' : 'FAILED'), { name, hwnd, reason, ex: '0x' + r.ex.toString(16) });
    }
  }
}
function enforceZOrder() {
  if (!isWin || !overlay || overlay.isDestroyed() || !mpvHwnd) return;
  const oh = overlayHwnd(); if (!oh) return;
  if (parented && hostHwnd) {
    // Owned overlay must stay above its owner host at ALL times (incl.
    // after fullscreen/PiP/resize settle) or host covers resize handles.
    if (win32.isAbove(oh, hostHwnd) === false) {
      win32.insertBelow(hostHwnd, oh);
      if (win32.isAbove(oh, hostHwnd) === false) { overlay.moveTop(); win32.insertBelow(hostHwnd, oh); }
      if (Date.now() - lastZLogAt > 2000) { lastZLogAt = Date.now();
        log('z-order repaired: overlay above host', { fullscreen, pip,
          above: win32.isAbove(oh, hostHwnd) }); }
    }
    return;
  }
  if (win32.isAbove(oh, mpvHwnd) === false) {
    // Video is above controls: put mpv directly below the overlay, and if
    // that alone does not take, raise the overlay first and retry.
    win32.insertBelow(mpvHwnd, oh);
    if (win32.isAbove(oh, mpvHwnd) === false) {
      if (fullscreen) win32.setTopmost(oh, true);
      win32.bringToTop(oh);
      overlay.moveTop();
      win32.insertBelow(mpvHwnd, oh);
    }
    if (Date.now() - lastZLogAt > 2000) { lastZLogAt = Date.now();
      log('z-order repaired: overlay above video', { fullscreen,
        above: win32.isAbove(oh, mpvHwnd) }); }
  }
}
function enterFallbackSquare(why) {
  if (fallbackSquare) return;
  fallbackSquare = true;
  log('window sync FALLBACK: shadow margin + rounded clip off, exact overlay bounds', why);
  send('window-state', winState());
  if (mpvHwnd) win32.setRoundCorners(mpvHwnd, 0, 0, 0);
}
// v2.7 fluid resize: mousemove storms used to run the full sync (2x
// SetWindowPos + CreateRoundRectRgn/SetWindowRgn + topmost + 2x ShowWindow)
// twice per event (IPC handler + overlay 'resize' event), recreating the
// rounded region at every intermediate size. Now: syncs coalesce to one
// per ~8ms with a trailing run, redundant rects are skipped, and during an
// active drag only the two SetWindowPos calls run — region/topmost/show
// settle once, 140ms after the drag ends.
let lastSyncAt = 0, syncQueued = null, settleTimer = null, lastParentedKey = '';
function scheduleSync(reason, bounds) {
  // v2.9.2 fast resize: host follows overlay IMMEDIATELY on every
  // move/resize/will-* event — no 8ms coalesce, no settle for position/size
  // (only rounded region settles). Coalescing made video detach/rubbery.
  syncMpvWindow(reason, false, bounds);
}
function syncMpvWindow(reason, force, boundsOverride) {
  if (!isWin || !overlay || overlay.isDestroyed() || quitting) return;
  if (!win32.coreAvailable()) { enterFallbackSquare('core user32 sync unavailable: ' + (win32.error() || JSON.stringify(win32.selfTest()))); return; }
  // Re-verify ownership: never glue to another process's window.
  if (mpvHwnd && (!win32.isWindow(mpvHwnd) ||
      (mpvProc && win32.windowPid(mpvHwnd) !== mpvProc.pid))) {
    log('window sync: cached hwnd invalid/wrong pid, re-finding', { mpvHwnd });
    mpvHwnd = 0; toolWindowDoneFor = 0;
  }
  if (!mpvHwnd && !adoptMpvWindow()) return;
  if (overlay.isMinimized()) { win32.show(parented && hostHwnd ? hostHwnd : mpvHwnd, false); return; }
  const want = videoPhysicalRect(boundsOverride);
  if (parented && hostHwnd) {
    // One parent: host rect = video frame, mpv child fills it exactly.
    // The owned overlay is above by Windows' own rule — no z-order race.
    if (win32.getParent(mpvHwnd) !== hostHwnd) { // mpv recreated its window
      parented = false; toolWindowDoneFor = 0; mpvHwnd = 0; lastParentedKey='';
      log('video window parent lost, re-adopting'); return syncMpvWindow('reparent', true);
    }
    const key = [want.x, want.y, want.width, want.height, fullscreen, pip, videoReady, overlay.isAlwaysOnTop(),
      isSquareWindow()].join('|');
    // NEVER trust key cache alone: verify exact 0px physical match across host, client, DWM, and child.
    if (!force && key === lastParentedKey) {
      const actual = win32.getRect(hostHwnd);
      const hostClient = win32.clientScreenRect(hostHwnd);
      const hostDwm = win32.extendedFrameBounds(hostHwnd);
      const child = win32.getRect(mpvHwnd);
      if (samePhysRect(actual, want) &&
          (!hostClient || samePhysRect(hostClient, want)) &&
          (!hostDwm || samePhysRect(hostDwm, want)) &&
          samePhysRect(child, want)) return;
    }
    if (win32.setRect(hostHwnd, want, 0) === false) { log('host setRect FAILED, will retry'); return; }
    const hostClientAfter = win32.clientScreenRect(hostHwnd) || want;
    const childAfter = win32.getRect(mpvHwnd);
    if (!samePhysRect(childAfter, hostClientAfter)) {
      win32.setRect(mpvHwnd, { x: 0, y: 0, width: hostClientAfter.width, height: hostClientAfter.height }, 0);
    }
    lastParentedKey = key;
    if (Date.now() < draggingUntil && !force) {
      clearTimeout(settleTimer);
      settleTimer = setTimeout(() => { lastParentedKey = ''; syncMpvWindow('drag-settle', true); }, 140);
    } else {
      win32.setCornerPreference(hostHwnd, !isSquareWindow());
      win32.setTopmost(hostHwnd, !!(fullscreen || pip || overlay.isAlwaysOnTop()));
      assertInputTransparency(reason || 'settle');
      enforceZOrder();
      win32.show(mpvHwnd, true);
      win32.show(hostHwnd, videoReady);
    }
    if (force) log('single-parent sync', {
      reason, want,
      overlayClient: win32.clientScreenRect(overlayHwnd()),
      overlayDwm: win32.extendedFrameBounds(overlayHwnd()),
      hostRect: win32.getRect(hostHwnd),
      hostClient: win32.clientScreenRect(hostHwnd),
      hostDwm: win32.extendedFrameBounds(hostHwnd),
      childRect: win32.getRect(mpvHwnd),
      mpvParent: win32.getParent(mpvHwnd),
      overlayOwner: win32.getOwner(overlayHwnd()), videoReady, fullscreen
    });
    return;
  }
  let actual = win32.getRect(mpvHwnd);
  if (force || geometry.needsSnap(actual, want)) {
    let ok = win32.setRect(mpvHwnd, want, overlayHwnd()); // insert directly below overlay
    actual = win32.getRect(mpvHwnd);
    if (geometry.needsSnap(actual, want)) { // retry without z-order change
      ok = win32.setRect(mpvHwnd, want, 0);
      actual = win32.getRect(mpvHwnd);
    }
    if (geometry.needsSnap(actual, want)) {
      syncFailStreak++;
      logRects((reason || 'snap') + ' FAILED streak=' + syncFailStreak, want, actual);
      if (syncFailStreak >= 5 && !fallbackSquare) { // truly last resort: Rabby loves the rounded/shadow style
        enterFallbackSquare('SetWindowPos not taking after 5 tries');
        syncFailStreak = 0;
        return syncMpvWindow('fallback-resync', true);
      }
    } else {
      if (syncFailStreak) log('window sync recovered after', syncFailStreak, 'failed tries');
      syncFailStreak = 0;
      logRects(reason || 'snap', want, actual);
    }
  }
  win32.setRoundCorners(mpvHwnd, want.width, want.height,
    isSquareWindow() ? 0 : Math.round(CORNER_RADIUS * (want.sf || 1)));
  // Hidden until the first frame: at startup the black idle mpv window must
  // never cover the welcome UI or be draggable separately. It is positioned
  // and z-ordered while hidden, then revealed already glued under controls.
  win32.show(mpvHwnd, videoReady);
  enforceZOrder(); // every sync tick, not only when the rect changed
}
// No black band: if the window aspect differs from the video aspect, mpv
// keepaspect letterboxes inside its window (black above/below the picture,
// under the top/bottom gradients). Refit the overlay bounds to the video
// aspect on load and whenever the video size becomes known/changes.
let fitTimer = null;
function fitWindowToVideoAspect(reason) {
  if (!overlay || overlay.isDestroyed() || fullscreen || pip ||
      overlay.isMaximized() || overlay.isMinimized() || overlay.isFullScreen()) return;
  const vp = state['video-params'] || {};
  const vw = vp.dw || vp.w || state.width, vh = vp.dh || vp.h || state.height;
  if (!vw || !vh) return;
  const margin = isSquareWindow() ? 0 : SHADOW_MARGIN;
  const bounds = overlay.getBounds();
  const mismatch = geometry.aspectMismatch(bounds, vw, vh, margin);
  if (mismatch == null || mismatch < 0.01) return; // already edge-to-edge
  const wa = screen.getDisplayMatching(bounds).workArea;
  const fitted = geometry.fitBoundsToVideo(bounds, vw, vh, margin, wa);
  if (!fitted) return;
  if (Math.abs(fitted.width - bounds.width) <= 4 && Math.abs(fitted.height - bounds.height) <= 4) return;
  log('window refit to video aspect', { reason, video: vw + 'x' + vh,
    from: bounds, to: fitted, mismatch: +mismatch.toFixed(3) });
  overlay.setBounds(fitted);
  forceResync('aspect-fit');
}
function scheduleAspectFit(reason) {
  clearTimeout(fitTimer);
  fitTimer = setTimeout(() => fitWindowToVideoAspect(reason), 180);
}
function forceResync(reason) {
  syncMpvWindow(reason, true);
  // mpv may reposition itself shortly after load/state changes; snap again.
  setTimeout(() => syncMpvWindow(reason + '+300ms', true), 300);
  setTimeout(() => syncMpvWindow(reason + '+1000ms', true), 1000);
}

let appliedProps = new Map(); // last value pushed to mpv per property (JSON signature)
let autoCropFilter = '', autoCropFor = '';
function applySettings(force) {
  if (!ipc || !ipc.connected) return;
  if (force) appliedProps.clear();
  for (const [k, v] of shared.settingsToProps(settings, shaderDir, userShaderDir)) {
    let val = v;
    // auto-crop shares the vf chain with colour tuning: combine instead of overwriting each other
    if (k === 'vf' && settings.crop === 'auto' && autoCropFilter) val = [autoCropFilter, v].filter(Boolean).join(',');
    const sig = JSON.stringify(val);
    if (appliedProps.get(k) === sig) continue;
    appliedProps.set(k, sig);
    ipc.setProp(k, val);
  }
  if (settings.crop === 'auto') { if (autoCropFor !== currentFile) scheduleAutoCrop(); }
  else if (autoCropFilter || autoCropFor) { autoCropFilter = ''; autoCropFor = ''; }
}
function scheduleAutoCrop() {
  if (autoCropPending || !currentFile) return; autoCropPending = true;
  const forFile = currentFile;
  setTimeout(async () => {
    autoCropPending = false;
    if (settings.crop !== 'auto' || !ipc || !ipc.connected || currentFile !== forFile) return;
    const tmp = path.join(os.tmpdir(), 'm4k-crop-' + Date.now() + '.png');
    await ipc.request(['screenshot-to-file', tmp, 'video']);
    try {
      const img = nativeImage.createFromPath(tmp); if (img.isEmpty()) { autoCropFor = forFile; return; } // v3.0.2: don't retry on every settings save
      const { width: w, height: h } = img.getSize(); const bmp = img.toBitmap(); // BGRA
      const rowBlack = (y) => { let dark = 0, n = 0; for (let x = 0; x < w; x += 8) { const i = (y * w + x) * 4; if (bmp[i] < 24 && bmp[i+1] < 24 && bmp[i+2] < 24) dark++; n++; } return dark / n > 0.98; };
      let top = 0; while (top < h / 3 && rowBlack(top)) top++;
      let bottom = h - 1; while (bottom > h * 2 / 3 && rowBlack(bottom)) bottom--;
      const cropH = bottom - top + 1, bottomBar = h - 1 - bottom;
      const found = (top > 4 || bottomBar > 4) && cropH > h * 0.4 && cropH < h - 8; // bars at top OR bottom only
      autoCropFilter = found ? `crop=${w}:${cropH}:0:${top}` : ''; autoCropFor = forFile;
      applySettings(); // merges with colour-tuning vf and pushes only if changed
      send('toast', found ? `Crop black bars: auto (${w}×${cropH})` : 'Crop black bars: auto (none found)');
    } catch (e) { autoCropFor = forFile; log('autocrop', e.message); }
    finally { fs.unlink(tmp, () => {}); }
  }, 900);
}

function mpvLogHasVoFailure() {
  try {
    const fd = fs.openSync(mpvLogPath, 'r'); let tail;
    try { const size = fs.fstatSync(fd).size, len = Math.min(size, 60000), buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, size - len); tail = buf.toString('utf8'); } finally { fs.closeSync(fd); }
    return /Failed initializing any suitable GPU context|Error opening\/initializing the selected video_out|Could not initialize video chain|vo:.*(failed|error)/i.test(tail);
  } catch { return false; }
}
function scheduleVoCheck() {
  clearTimeout(voCheckTimer);
  voCheckTimer = setTimeout(async () => {
    if (quitting || relaunching || !ipc || !ipc.connected || !currentFile) return;
    const [voConfigured, currentVo, videoParams] = await Promise.all([
      ipc.getProp('vo-configured'), ipc.getProp('current-vo'), ipc.getProp('video-params')]);
    const hasVideo = !!(videoParams && videoParams.w);
    log('VO check rung', voRung, VO_RUNGS[voRung].name, { voConfigured, currentVo, hasVideo });
    if ((hasVideo && (voConfigured === false || !currentVo)) || (voConfigured !== true && mpvLogHasVoFailure())) {
      if (voRung < VO_RUNGS.length - 1) {
        log('VO failure evidence on rung', voRung, '— falling back');
        send('toast', 'Video output failed — retrying with safer settings…');
        relaunchMpv(voRung + 1);
      } else log('VO failure on last rung; giving up fallback');
    }
  }, 3000);
}
function relaunchMpv(rung) {
  if (relaunching || quitting) return; relaunching = true; voRung = rung;
  const file = currentFile, pos = state['time-pos'] || 0;
  log('relaunching mpv rung', rung, VO_RUNGS[rung].name, 'file', file, 'pos', pos);
  try { if (ipc) ipc.close(); } catch {}
  appliedProps.clear(); autoCropFilter = ''; autoCropFor = '';
  const old = mpvProc; mpvProc = null; mpvHwnd = 0; toolWindowDoneFor = 0; syncFailStreak = 0; parented = false; videoReady = false; lastParentedKey=''; restoredSubFor=''; state={};
  if (old) { try { old.kill(); } catch {} }
  relaunchTimer = setTimeout(() => { relaunching = false; if (!quitting) startMpv(file, pos); }, 350);
}

function startMpv(file, startPos) {
  if (quitting) return;
  videoReady = false; lastParentedKey=''; // host/video hidden until file-loaded (welcome visible, no black cover)
  const pipe = isWin ? `\\\\.\\pipe\\m4k-${process.pid}-${Date.now()}` : path.join(os.tmpdir(), `m4k-${process.pid}.sock`);
  mpvTitle = `M4K-video-${process.pid}`;
  const r = videoPhysicalRect();
  const args = [
    `--input-ipc-server=${pipe}`, `--config-dir=${mpvConfig}`,
    '--idle=yes', '--force-window=yes', '--keep-open=yes', '--osc=no', '--osd-bar=no', '--osd-level=0',
    '--border=no', '--keepaspect-window=no', `--geometry=${r.width}x${r.height}+${r.x}+${r.y}`,
    '--cursor-autohide=no', '--input-default-bindings=no', '--input-vo-keyboard=no',
    '--window-dragging=no', // video window can never be dragged separately from the UI
    // Proven pattern (IPTVnator Windows Electron + mpv wid docs): mpv
    // creates its video window as a CHILD of an app-owned HWND via --wid
    // at spawn — never a top-level window reparented after the fact, and
    // never the Electron overlay HWND itself (Chromium surface = black).
    ...(isWin && hostHwnd && !hostFailed ? [`--wid=${hostHwnd}`] : []),
    '--resume-playback=no', `--title=${mpvTitle}`, '--screenshot-format=png', `--sub-fonts-dir=${fontsDir}`,
    `--log-file=${mpvLogPath}`, '--msg-level=all=info,vo=v,cplayer=v',
    ...VO_RUNGS[voRung].args,
    // opt-in experiment (settings.json "d3d11Flip": false): blt-model swapchain is stretched by DWM during fast resize instead of sitting small top-left
    ...((settings && settings.d3d11Flip === false) ? ['--d3d11-flip=no'] : [])
  ];
  if (startPos > 1) args.push(`--start=${startPos}`);
  if (file) args.push(file);
  log('starting mpv rung', voRung, VO_RUNGS[voRung].name, 'win32-ffi', win32.available(), win32.error() || '');
  const myProc = spawn(mpvExe, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); mpvProc = myProc;
  const forwardMpv = (d) => { for (const line of String(d).split(/\r?\n/)) {
      const t = line.trim(); if (!t) continue;
      if (/Window size:|Video display:|Video scale:|borders:|Video source:/i.test(t)) continue; // resize spam
      log('[mpv]', t.slice(0, 500)); } };
  myProc.stdout.on('data', forwardMpv);
  myProc.stderr.on('data', forwardMpv);
  myProc.on('error', (e) => { log('mpv spawn error', e.message); if (mpvProc===myProc && !quitting && !relaunching) { if (voRung < VO_RUNGS.length-1) relaunchMpv(voRung+1); else send('toast','Video engine failed to start'); } });
  myProc.on('exit', (code, signal) => {
    log('mpv exited', { code, signal, quitting, relaunching, voRung });
    if (mpvProc !== myProc || quitting || relaunching) return;
    if (voRung < VO_RUNGS.length - 1) { send('toast', 'Player engine restarted with safer video settings…'); relaunchMpv(voRung + 1); }
    else app.quit();
  });
  const myIpc = new MpvIpc(pipe); ipc = myIpc; myIpc.on('error', e => log('mpv IPC error', e && e.message));
  const badProps = new Set(); myIpc.on('prop-error', (p) => { if (badProps.has(p.name)) return; badProps.add(p.name); log('mpv REJECTED property', p);
    if (settings.ambient && /^border-background/.test(p.name)) send('toast', 'Ambient mode is not supported by this mpv build'); }); // shows invalid options in m4k-debug.log
  myIpc.on('connected', () => { if (ipc!==myIpc) return; log('mpv IPC connected'); applySettings(true); send('mpv-connected', true); forceResync('ipc-connected'); });
  myIpc.on('event', (msg) => { if (ipc!==myIpc) return;
    if (msg.event === 'property-change') {
      state[msg.name] = msg.data;
      if (msg.name === 'path' && msg.data) { currentFile = msg.data; noteRecent(msg.data); maybeStartStoryboard(); }
      if (msg.name === 'duration' && msg.data) maybeStartStoryboard();
      if ((msg.name === 'width' || msg.name === 'height' || msg.name === 'video-params') && msg.data)
        scheduleAspectFit(msg.name);
      sendProp(msg.name, msg.data);
      notifyRemoteState(msg.name);
    } else {
      send('mpv-event', msg);
      if (msg.event === 'start-file') restoredSubFor = ''; // v3.0.1: re-opening a video must restore its external subtitle again
      if (msg.event === 'file-loaded') { videoReady = true; autoCropFilter = ''; autoCropFor = ''; applySettings(true); scheduleVoCheck(); forceResync('file-loaded'); scheduleAspectFit('file-loaded'); maybeStartStoryboard(); restoreExternalSub(); }
      // Auto-next is renderer-owned so the countdown pill can be cancelled.
      if (msg.event === 'end-file' && msg.reason === 'error') { videoReady=false; send('toast', shared.isStreamUrl(currentFile) ? 'Could not play that stream — check the URL' : 'Could not play that file'); forceResync('end-file-error'); }
    }
  });
  myIpc.connect();
  // Find + adopt the mpv window as soon as it exists, then keep it glued.
  let tries = 0;
  const findTimer = setInterval(() => { syncMpvWindow(); if (mpvHwnd || ++tries > 40) clearInterval(findTimer); }, 150);
}
const PROP_MIN_INTERVAL = { 'time-pos': 100, 'percent-pos': 250, 'demuxer-cache-time': 500, 'avsync': 500, 'estimated-vf-fps': 1000,
  'frame-drop-count': 500, 'vo-drop-frame-count': 500, 'cache-speed': 500, 'video-bitrate': 1000, 'audio-bitrate': 1000, 'cache-buffering-state': 250 };
const propLast = new Map(), propSent = new Map(), propPending = new Map(), propTimers = new Map();
function sendProp(name, data) {
  const gap = PROP_MIN_INTERVAL[name];
  if (!gap) { send('prop', { name, data }); return; }
  const now = Date.now(), last = propLast.get(name) || 0, prev = propSent.get(name);
  const jumped = name === 'time-pos' && typeof data === 'number' && typeof prev === 'number' && Math.abs(data - prev) > 1.5; // seeks go through at once
  if (now - last >= gap || jumped || data == null) {
    clearTimeout(propTimers.get(name)); propTimers.delete(name); propPending.delete(name);
    propLast.set(name, now); propSent.set(name, data); send('prop', { name, data }); return;
  }
  propPending.set(name, data); // keep the newest value, deliver it when the interval is over
  if (!propTimers.has(name)) propTimers.set(name, setTimeout(() => {
    propTimers.delete(name); if (!propPending.has(name)) return;
    const d = propPending.get(name); propPending.delete(name);
    propLast.set(name, Date.now()); propSent.set(name, d); send('prop', { name, data: d });
  }, Math.max(1, gap - (now - last))));
}
function noteRecent(f) {
  // Local files AND internet streams belong in history/recents.
  const item = shared.isStreamUrl(f) ? shared.normalizeStreamUrl(f) : f;
  if (!item || typeof item !== 'string') return;
  settings.recent = shared.addRecent(settings.recent, item, 12);
  saveSettings(); send('recent', settings.recent);
}
const samePath = (a, b) => !!a && !!b && String(a).replace(/\\/g, '/').toLowerCase() === String(b).replace(/\\/g, '/').toLowerCase();
function folderFiles() {
  if (currentFile && queueFiles.some(f => samePath(f, currentFile))) return [...queueFiles];
  if (!currentFile || shared.isStreamUrl(currentFile)) return [];
  try {
    const dir = path.dirname(currentFile);
    return fs.readdirSync(dir)
      .filter(n => shared.isEpisodeVideo(n))
      .sort(shared.naturalCompare)
      .map(n => path.join(dir, n));
  } catch { return []; }
}
function openFile(f) {
  if (typeof f !== 'string' || !f.trim()) return;
  let target = f.trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(target)) {
    target = shared.normalizeStreamUrl(target);
    if (!target) { log('rejected unsupported stream URL'); send('toast', 'That stream URL is not supported'); return; }
  }
  currentFile = target; videoReady = false;
  remoteEpisodesCache.at = 0; // episode list follows the new file/folder
  if (ipc) ipc.command('loadfile', target, 'replace');
  send('file-opened', target); forceResync('open-file'); notifyRemoteState('path');
}
function scanDroppedVideos(paths) {
  const found = [];
  const visit = (target, depth) => {
    if (!target || found.length >= 1000 || depth > 4) return;
    let st; try { st = fs.statSync(target); } catch { return; }
    if (st.isDirectory()) {
      let entries = []; try { entries = fs.readdirSync(target); } catch { return; }
      entries.sort(shared.naturalCompare);
      for (const name of entries) visit(path.join(target, name), depth + 1);
    } else if (st.isFile() && shared.VIDEO_EXTS.includes(path.extname(target).slice(1).toLowerCase())) {
      found.push(target);
    }
  };
  for (const target of Array.isArray(paths) ? paths : []) visit(String(target), 0);
  return shared.sortQueue(found);
}
function queueDrop(paths) {
  const files = scanDroppedVideos(paths);
  if (!files.length) { send('toast', 'No videos found in that drop'); return { count: 0, first: null }; }
  queueFiles = files;
  log('drop queue', { count: files.length, first: path.basename(files[0]) });
  openFile(files[0]);
  send('toast', files.length === 1 ? 'Playing dropped video' : 'Queued ' + files.length + ' videos');
  return { count: files.length, first: files[0] };
}
function playSibling(dir) {
  const files = folderFiles(); if (!files.length) return false;
  const i = files.findIndex(f => samePath(f, currentFile)); if (i < 0) return false;
  const n = files[i + dir];
  if (n) { openFile(n); return true; } return false;
}

// ---- hover thumbnails: background storyboard + on-demand fallback ----
// v2.1 bug (proven with Linux mpv): the old crop+scale vf string
// is a fatal option-parse error in mpv, and '--vo=image' + '--o=' never wrote a
// file. It also logged nothing, so the hover box stayed black. Now: vo=image
// with --vo-image-outdir + plain scale filter, every attempt logged, frames
// pre-generated in the background so hover is instant.
// v3.0.0: thumbnail temp folders were never deleted (80 jpgs per episode, forever).
function cleanOldTempThumbs() {
  try {
    const tmp = os.tmpdir(), cutoff = Date.now() - 7 * 24 * 3600 * 1000;
    for (const n of fs.readdirSync(tmp)) {
      if (!/^m4k-(thumbs-|epthumbs|crop-|thumb-)/.test(n)) continue;
      const p = path.join(tmp, n);
      try { if (fs.statSync(p).mtimeMs < cutoff) fs.rmSync(p, { recursive: true, force: true }); } catch {}
    }
  } catch {}
}
let storyboard = null; // {file, dir, interval, count, token, done}
function thumbArgs(file, time, outDir) {
  return ['--no-config', '--vo=image', `--vo-image-outdir=${outDir}`, '--vo-image-format=jpg',
    '--vo-image-jpeg-quality=72', '--frames=1', `--start=${Math.max(0, time).toFixed(2)}`,
    '--vf=scale=320:-2', '--no-audio', '--hwdec=auto-safe', '--sid=no', file];
}
let thumbBusy = false; let epThumbPending = 0; // episode thumbs preempt storyboard pacing
function genThumb(file, time, outPath) {
  if (thumbBusy) return Promise.resolve(null); // concurrency 1, never pile up
  thumbBusy = true;
  return new Promise((resolve) => {
    const dir = outPath + '.dir';
    try { fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); } catch {}
    const child = thumbChild = execFile(mpvExe, thumbArgs(file, time, dir), { timeout: 12000, windowsHide: true }, (err, stdout, stderr) => { if (thumbChild===child) thumbChild=null;
      thumbBusy = false;
      let made = null;
      try { const jpgs = fs.readdirSync(dir).filter(n => n.toLowerCase().endsWith('.jpg'));
        if (jpgs.length) { fs.copyFileSync(path.join(dir, jpgs[0]), outPath); made = outPath; } } catch {}
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
      if (!made) log('thumbnail FAILED', { time: Math.round(time), err: err ? err.message : 'no output',
        tail: String(stderr || stdout || '').trim().slice(-300) });
      resolve(made);
    });
    if (isWin && child && child.pid) win32.setIdlePriority(child.pid); // never fight playback for CPU
  });
}
function thumbDataUrl(p) { try { return 'data:image/jpeg;base64,' + fs.readFileSync(p).toString('base64'); } catch { return null; } }
// v3.0.0: real debounce. The old version re-armed a 15 s timer forever and never reached its own body from the timer.
let storyboardTimer = null;
function maybeStartStoryboard() { clearTimeout(storyboardTimer); storyboardTimer = setTimeout(startStoryboardNow, 4000); }
function startStoryboardNow() {
  const file = currentFile, dur = state.duration;
  if (!file || shared.isStreamUrl(file) || !dur || dur < 20) return;
  if (storyboard && storyboard.file === file) return;
  const token = (storyboard ? storyboard.token + 1 : 1);
  let stamp = ''; try { const st = fs.statSync(file); stamp = st.size + ':' + Math.round(st.mtimeMs); } catch {}
  const hash = crypto.createHash('sha1').update(file + '|' + stamp).digest('hex').slice(0, 16);
  const dir = path.join(os.tmpdir(), 'm4k-thumbs-' + hash);
  try { fs.mkdirSync(dir, { recursive: true }); } catch {}
  const interval = Math.max(dur > 1800 ? 30 : dur > 600 ? 20 : 12, Math.ceil(dur / 80)); // always covers the whole video
  const count = Math.max(1, Math.min(80, Math.ceil(dur / interval)));
  storyboard = { file, dir, interval, count, token, done: 0 };
  log('storyboard start', { file: path.basename(file), duration: Math.round(dur), interval, count, dir });
  (async () => {
    let ok = 0, fail = 0;
    for (let i = 0; i < count; i++) {
      if (!storyboard || storyboard.token !== token || currentFile !== file || quitting) { log('storyboard cancelled', file); return; }
      while ((Date.now() < draggingUntil || (overlay && !overlay.isDestroyed() && fullscreen)) &&
             storyboard && storyboard.token === token && !quitting)
        await new Promise(r => setTimeout(r, 500)); // pause storyboard while dragging/fullscreen
      if (!storyboard || storyboard.token !== token || currentFile !== file || quitting) { log('storyboard cancelled', file); return; }
      const out = path.join(dir, 't' + i + '.jpg');
      if (fs.existsSync(out) && fs.statSync(out).size > 1000) { ok++; }
      else {
        while (thumbBusy && storyboard && storyboard.token === token && !quitting) await new Promise(r => setTimeout(r, 250)); // wait, don't skip
        if (!storyboard || storyboard.token !== token || currentFile !== file || quitting) { log('storyboard cancelled', file); return; }
        if (await genThumb(file, Math.min(Math.max(0, dur - 1), i * interval + interval / 2), out)) ok++; else fail++;
      }
      storyboard.done = i + 1;
      if ((i + 1) % 25 === 0) log('storyboard progress', (i + 1) + '/' + count, 'ok', ok, 'fail', fail);
      await new Promise(r => setTimeout(r, epThumbPending ? 2500 : 900)); // yield to episode thumbs
    }
    log('storyboard done', { ok, fail, count });
  })();
}
// Episode preview thumbs: one cached frame per sibling file, idle priority,
// queued behind storyboard work so playback/UI never jank.
const epThumbCache = new Map();
async function mediaThumb(file, atTime) {
  if (!file || shared.isStreamUrl(file)) return null;
  const ext = path.extname(file).slice(1).toLowerCase();
  if (!shared.VIDEO_EXTS.includes(ext)) return null;
  let stamp = ''; try { const st = fs.statSync(file); if (!st.isFile()) return null; stamp = st.size + ':' + Math.round(st.mtimeMs); } catch { return null; }
  const when = Math.max(1, Math.round(atTime || 90));
  const cacheKey = file + '|' + Math.floor(when / 30);
  if (epThumbCache.has(cacheKey)) return epThumbCache.get(cacheKey);
  const hash = crypto.createHash('sha1').update(file + '|' + stamp + '|' + Math.floor(when / 30)).digest('hex').slice(0, 16);
  const dir = path.join(os.tmpdir(), 'm4k-epthumbs'); try { fs.mkdirSync(dir, { recursive: true }); } catch {}
  const out = path.join(dir, hash + '.jpg');
  const job = (async () => {
    if (!(fs.existsSync(out) && fs.statSync(out).size > 1000)) {
      epThumbPending++;
      try {
        for (const t of [when, 30, 5, 150]) { // retry earlier frames: short/odd files
          let made = null;
          for (let attempt = 0; attempt < 6 && !made && !quitting; attempt++) {
            while (thumbBusy && !quitting) await new Promise(r => setTimeout(r, 200));
            made = await genThumb(file, t, out); // null can be storyboard winning the busy race
            if (!made && thumbBusy) await new Promise(r => setTimeout(r, 300));
            else break;
          }
          if (made) break;
          log('episode thumb retry', { file: path.basename(file), at: t });
        }
      } finally { epThumbPending--; }
      log('episode thumb ' + (fs.existsSync(out) ? 'ok' : 'FAILED'), { file: path.basename(file) });
    }
    return fs.existsSync(out) ? thumbDataUrl(out) : null;
  })();
  epThumbCache.set(cacheKey, job);
  const url = await job; if (!url) epThumbCache.delete(cacheKey);
  return url;
}
async function episodeThumb(file) {
  const norm = (f) => String(f).replace(/\\/g, '/').toLowerCase();
  if (!file || !folderFiles().some(f => norm(f) === norm(file))) {
    log('episode thumb rejected (not sibling)', { file: file && path.basename(file) }); return null; }
  return mediaThumb(file, 90);
}
async function continueThumb(file, atTime) { return mediaThumb(file, atTime || 90); }
async function thumbnail(time) {
  if (!currentFile || shared.isStreamUrl(currentFile)) { log('thumbnail skipped: no local file'); return null; }
  if (storyboard && storyboard.file === currentFile) {
    const idx = Math.max(0, Math.min(storyboard.count - 1, Math.floor(time / storyboard.interval)));
    for (const i of [idx, idx - 1, idx + 1, idx - 2, idx + 2]) {
      if (i < 0 || i >= storyboard.count) continue;
      const p = path.join(storyboard.dir, 't' + i + '.jpg');
      if (fs.existsSync(p)) { log('thumbnail hit storyboard', { time: Math.round(time), idx: i }); return thumbDataUrl(p); }
    }
  }
  if (thumbBusy) { log('thumbnail on-demand skipped: storyboard busy'); return null; }
  log('thumbnail on-demand', { time: Math.round(time) });
  const out = path.join(os.tmpdir(), `m4k-thumb-${process.pid}.jpg`);
  const made = await genThumb(currentFile, time, out);
  if (made) log('thumbnail on-demand ok', { time: Math.round(time) });
  return made ? thumbDataUrl(made) : null;
}

// ---- custom subtitle fonts + external subtitle files ----
function fontFamilyName(file) {
  // Minimal sfnt 'name' table parser: prefer ID 16 (preferred family), then 1.
  try {
    const buf = fs.readFileSync(file);
    const numTables = buf.readUInt16BE(4); let nameOff = 0;
    for (let i = 0; i < numTables; i++) { const o = 12 + i * 16;
      if (buf.toString('ascii', o, o + 4) === 'name') { nameOff = buf.readUInt32BE(o + 8); break; } }
    if (!nameOff) throw new Error('no name table');
    const count = buf.readUInt16BE(nameOff + 2), storage = nameOff + buf.readUInt16BE(nameOff + 4);
    let best = null, bestScore = -1;
    for (let i = 0; i < count; i++) { const o = nameOff + 6 + i * 12;
      const platform = buf.readUInt16BE(o), nameId = buf.readUInt16BE(o + 6);
      const len = buf.readUInt16BE(o + 8), off = storage + buf.readUInt16BE(o + 10);
      if (nameId !== 1 && nameId !== 16) continue;
      let text;
      if (platform === 3 || platform === 0) { // UTF-16BE
        text = ''; for (let j = 0; j + 1 < len; j += 2) text += String.fromCharCode(buf.readUInt16BE(off + j));
      } else text = buf.toString('latin1', off, off + len);
      text = text.replace(/\0/g, '').trim(); if (!text) continue;
      const score = (nameId === 16 ? 2 : 0) + (platform === 3 ? 1 : 0);
      if (score > bestScore) { best = text; bestScore = score; }
    }
    if (best) return best;
  } catch (e) { log('font name parse failed, using filename', path.basename(file), e.message); }
  return path.basename(file).replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
}
function ensureFontsDir() {
  try { fs.mkdirSync(fontsDir, { recursive: true });
    const bundled = path.join(mpvConfig, 'fonts'); // keep Roboto/Inter/Noto available beside custom fonts
    for (const n of fs.readdirSync(bundled)) { const dst = path.join(fontsDir, n);
      if (!fs.existsSync(dst)) fs.copyFileSync(path.join(bundled, n), dst); }
  } catch (e) { log('fonts dir setup failed', e.message); }
}
function addFontFiles(files) {
  ensureFontsDir(); const added = [];
  for (const src of files || []) {
    const ext = path.extname(src).slice(1).toLowerCase();
    if (!shared.FONT_EXTS.includes(ext) || !fs.existsSync(src)) { log('font rejected', src); continue; }
    const base = path.basename(src); const dst = path.join(fontsDir, base);
    try { if (path.resolve(src) !== path.resolve(dst)) fs.copyFileSync(src, dst); }
    catch (e) { log('font copy failed', src, e.message); continue; }
    const name = fontFamilyName(dst);
    settings.customFonts = (settings.customFonts || []).filter(f => f.file !== base);
    settings.customFonts.push({ name, file: base }); added.push({ name, file: base });
    log('custom font added', { name, file: base });
  }
  if (added.length) { saveSettings(); if (ipc) ipc.setProp('sub-fonts-dir', fontsDir);
    send('custom-fonts', settings.customFonts); }
  return added;
}
function removeFont(file) {
  settings.customFonts = (settings.customFonts || []).filter(f => f.file !== file);
  try { fs.unlinkSync(path.join(fontsDir, path.basename(file))); } catch {}
  saveSettings(); send('custom-fonts', settings.customFonts);
  log('custom font removed', file); return settings.customFonts;
}
function loadSubFile(file) {
  if (!file || !fs.existsSync(file)) { log('subtitle load failed: missing', file); return false; }
  if (ipc) ipc.command('sub-add', file, 'select');
  if (currentFile && !shared.isStreamUrl(currentFile)) {
    settings.externalSubs = settings.externalSubs || {};
    settings.externalSubs[currentFile] = file; saveSettings();
  }
  log('external subtitle loaded', file);
  send('toast', 'Subtitle loaded: ' + path.basename(file));
  return true;
}
let restoredSubFor = '';
function restoreExternalSub() {
  if (!currentFile || restoredSubFor === currentFile) return;
  const sub = settings.externalSubs && settings.externalSubs[currentFile];
  if (sub && fs.existsSync(sub)) { restoredSubFor = currentFile;
    log('restoring external subtitle for video', sub);
    setTimeout(() => { if (ipc) ipc.command('sub-add', sub, 'select'); }, 400); }
}


// ---- OpenSubtitles search (graceful no-key / offline handling) ----
function openSubtitlesKey() {
  return String(settings.openSubtitlesApiKey || process.env.OPENSUBTITLES_API_KEY || '').trim();
}
function httpsJson(url, options) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, { ...options, timeout: 15000 }, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null; try { json = JSON.parse(text); } catch {}
        resolve({ status: res.statusCode, json, text });
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    if (options && options.body) req.write(options.body);
    req.end();
  });
}
async function searchSubtitles(query, language) {
  const key = openSubtitlesKey();
  if (!key) return { ok: false, error: 'no-key',
    message: 'Add your OpenSubtitles API key in Settings → Audio to search online subtitles.' };
  const info = shared.subtitleSearchQuery(currentFile || '', state['media-title'] || '');
  const q = String(query || info.query || '').trim();
  if (!q) return { ok: false, error: 'no-query', message: 'Type an episode or series name to search.' };
  const params = new URLSearchParams({ query: q, languages: language || settings.subtitleLanguage || 'eng' });
  if (info.season != null) params.set('season_number', String(info.season));
  if (info.episode != null) params.set('episode_number', String(info.episode));
  try {
    const r = await httpsJson('https://api.opensubtitles.com/api/v1/subtitles?' + params.toString(), {
      method: 'GET',
      headers: { 'Api-Key': key, 'Content-Type': 'application/json', 'User-Agent': 'M4K v' + app.getVersion() }
    });
    if (r.status === 401 || r.status === 403)
      return { ok: false, error: 'bad-key', message: 'OpenSubtitles rejected the API key. Check it in Settings → Audio.' };
    if (r.status < 200 || r.status >= 300)
      return { ok: false, error: 'http-' + r.status, message: 'OpenSubtitles search failed (' + r.status + '). Try again later.' };
    const results = ((r.json && r.json.data) || []).slice(0, 20).map(item => {
      const a = item.attributes || {};
      const file = (a.files || [])[0] || {};
      return { fileId: file.file_id, release: a.release || file.file_name || q,
        language: a.language || language || 'eng', downloads: a.download_count || 0,
        rating: a.ratings || 0, hearingImpaired: !!a.hearing_impaired };
    }).filter(x => x.fileId);
    return { ok: true, query: q, season: info.season, episode: info.episode, results };
  } catch (e) {
    log('subtitle search failed', e.message);
    return { ok: false, error: 'offline', message: 'Could not reach OpenSubtitles. Check your internet connection and try again.' };
  }
}
async function downloadSubtitle(fileId, release) {
  const key = openSubtitlesKey();
  if (!key) return { ok: false, error: 'no-key',
    message: 'Add your OpenSubtitles API key in Settings → Audio first.' };
  try {
    const r = await httpsJson('https://api.opensubtitles.com/api/v1/download', {
      method: 'POST',
      headers: { 'Api-Key': key, 'Content-Type': 'application/json', 'User-Agent': 'M4K v' + app.getVersion() },
      body: JSON.stringify({ file_id: Number(fileId) })
    });
    if (r.status < 200 || r.status >= 300 || !r.json || !r.json.link)
      return { ok: false, error: 'download-failed', message: 'Subtitle download failed. Try another result.' };
    const dir = path.join(app.getPath('userData'), 'subtitles');
    fs.mkdirSync(dir, { recursive: true });
    const safe = String(r.json.file_name || release || 'subtitle.srt').replace(/[<>:"/\\|?*]+/g, ' ').trim() || 'subtitle.srt';
    const out = path.join(dir, safe);
    const data = await new Promise((resolve, reject) => {
      https.get(r.json.link, { timeout: 20000 }, (res) => {
        if (res.statusCode < 200 || res.statusCode >= 300) { res.resume(); reject(new Error('http ' + res.statusCode)); return; }
        const chunks = []; res.on('data', c => chunks.push(c));
        res.on('end', () => resolve(Buffer.concat(chunks)));
      }).on('error', reject);
    });
    fs.writeFileSync(out, data);
    const loaded = loadSubFile(out);
    return { ok: loaded, file: out, message: loaded ? 'Subtitle downloaded and loaded' : 'Subtitle downloaded but could not be loaded' };
  } catch (e) {
    log('subtitle download failed', e.message);
    return { ok: false, error: 'offline', message: 'Could not download that subtitle. Check your connection and try again.' };
  }
}
// ---- Screenshot gallery (Pictures/M4K) ----
function screenshotDir() { return path.join(app.getPath('pictures'), 'M4K'); }
const shotThumbCache = new Map(); // file|mtime -> data url
async function listScreenshots() {
  const dir = screenshotDir();
  let items;
  try {
    items = fs.readdirSync(dir).filter(n => /\.(png|jpe?g)$/i.test(n)).map(name => {
      const file = path.join(dir, name); try { return { file, name, mtime: fs.statSync(file).mtimeMs }; } catch { return null; } })
      .filter(Boolean).sort((a, b) => b.mtime - a.mtime).slice(0, 24); // newest 24 only, THEN decode
  } catch { return []; }
  for (const it of items) {
    const key = it.file + '|' + it.mtime; let thumb = shotThumbCache.get(key) || null;
    if (!thumb) {
      try { const img = nativeImage.createFromPath(it.file);
        if (!img.isEmpty()) thumb = 'data:image/jpeg;base64,' + img.resize({ width: 360 }).toJPEG(78).toString('base64');
      } catch {}
      if (thumb) shotThumbCache.set(key, thumb);
      await new Promise(r => setImmediate(r)); // let sync/IPC breathe between decodes
    }
    it.thumb = thumb;
  }
  return items;
}

function createWindow() {
  const wa = screen.getPrimaryDisplay().workArea; overlay = new BrowserWindow({ width: Math.min(1280, wa.width), height: Math.min(720, wa.height), minWidth: 560, minHeight: 380, // 1280x720 video + 40px shadow margin = no letterbox
    transparent: true, frame: false, hasShadow: true, roundedCorners: true, resizable: true, thickFrame: true, skipTaskbar: false, // v2.9.1: native WS_THICKFRAME resize border (non-client, receives mouse regardless of alpha) + JS handles inside opaque frame = two resize paths
    backgroundColor: '#00000000', title: 'M4K', show: false,
    icon: path.join(__dirname, '..', 'assets', 'icon', 'm4k.ico'), // window/taskbar icon: multi-size ICO so Windows picks exact DPI entry, no scaling blur
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false } });
  overlay.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  overlay.webContents.on('will-navigate', (e) => e.preventDefault());
  try { const ic = nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'icon', 'm4k-256.png'));
    if (!ic.isEmpty()) overlay.setIcon(ic); } catch {} // transparent TV icon on taskbar, not exe-cache dependent (same artwork as m4k.ico)
  overlay.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  overlay.setMenuBarVisibility(false);
  setTimeout(() => { try { if (overlay && !overlay.isDestroyed() && !overlay.isVisible()) overlay.show(); } catch {} }, 5000);
  for (const ev of ['move', 'resize'])
    overlay.on(ev, () => { scheduleSync(ev); sendWinStateIfChanged(); });
  // NO will-resize/will-move pre-sync (v2.9.2 regression): those bounds are
  // not yet applied; syncing host to them + key-cache left host stuck at an
  // intermediate size while overlay kept resizing (video detached small
  // top-left, Rabby shot 521). Sync only to ACTUAL bounds (move/resize
  // events + explicit drag-total bounds after setBounds).
  for (const ev of ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen'])
    overlay.on(ev, () => { forceResync(ev); send('window-state', winState()); });
  overlay.on('minimize', () => { if (hostHwnd) win32.show(hostHwnd, false); if (mpvHwnd) win32.show(mpvHwnd, false); });
  overlay.on('restore', () => { forceResync('restore-focus'); send('window-state', winState()); overlay.focus(); });
  overlay.on('focus', () => { overlay.moveTop(); syncMpvWindow(); });
  overlay.on('blur', () => { for (const s of [...dragSessions.keys()]) endDragSession(s, 'blur'); });
  overlay.on('close', () => log('overlay close requested', { quitting }));
  overlay.on('closed', () => { log('overlay closed, quitting app'); app.quit(); });
  let renderReloads = 0;
  overlay.webContents.on('render-process-gone', (_e, d) => {
    log('RENDER PROCESS GONE', { reason: d.reason, exitCode: d.exitCode });
    if (!quitting && renderReloads++ < 2) setTimeout(() => { try { overlay.webContents.reload(); } catch {} }, 300);
  });
  overlay.webContents.on('unresponsive', () => log('renderer UNRESPONSIVE'));
  overlay.webContents.on('responsive', () => log('renderer responsive again'));
  let bootstrapped = false;
  overlay.webContents.on('did-finish-load', () => {
    overlay.show(); overlay.focus();
    const reloaded = bootstrapped;
    send('init', { settings, recent: settings.recent || [], file: reloaded ? currentFile : initialFile, loaded: reloaded && videoReady && !!currentFile, userShaderDir });
    send('window-state', winState());
    if (reloaded) { // renderer was reloaded after a crash: mpv keeps playing, only the UI is re-synced
      if (ipc && ipc.connected) send('mpv-connected', true);
      for (const [k, v] of Object.entries(state)) send('prop', { name: k, data: v });
      return;
    }
    bootstrapped = true;
    startHost(() => { startMpv(initialFile, 0); forceResync('host-ready'); });
    if (initialFile) noteRecent(initialFile);
    // Glue poll: correct drift, recover focus if mpv window somehow got it,
    // keep overlay directly above the video at all times.
    let tick = 0;
    syncTimer = setInterval(() => {
      if (quitting || !overlay || overlay.isDestroyed()) return;
      syncMpvWindow();
      if (++tick % 8 === 0) { assertInputTransparency('periodic'); enforceZOrder(); } if (tick % 16 === 0 && parented) { lastParentedKey=''; syncMpvWindow(); } // periodically verify actual host rect/topmost/region
      if (isWin && mpvHwnd && win32.foreground() === mpvHwnd && !overlay.isMinimized()) { overlay.moveTop(); overlay.focus(); }
    }, 500);
  });
}
let lastWinStateJson = '';
function sendWinStateIfChanged() {
  const s = winState(), j = JSON.stringify(s);
  if (j !== lastWinStateJson) { lastWinStateJson = j; send('window-state', s); }
}
function winState() {
  return { fullscreen: fullscreen || overlay.isFullScreen(), maximized: overlay.isMaximized(), pip, alwaysOnTop: overlay.isAlwaysOnTop(), rounded: !isSquareWindow() };
}

if (isWin) { try { app.setAppUserModelId('M4K.Player'); } catch {} }
app.whenReady().then(() => {
  if (!gotSingleLock) return;
  log('M4K v' + app.getVersion() + ' starting', { platform: process.platform, packaged: app.isPackaged, settingsPath, debugLogPath });
  // FFI self-test: every Win32 function, its DLL, ok/FAILED. One failed
  // optional function must never disable sync or change the skin (v2.3 bug:
  // CreateRoundRectRgn bound from user32 instead of gdi32 killed all FFI).
  if (isWin) log('win32 FFI self-test', { coreSync: win32.coreAvailable(), functions: win32.selfTest() });
  try { fs.mkdirSync(userShaderDir, { recursive: true }); } catch {}
  ensureFontsDir();
  cleanOldTempThumbs();
  syncRemoteServer(); // phone remote on LAN (pairing code in Settings > General)
  createWindow();
});
let quitCleaned = false;
app.on('before-quit', (e) => { log('before-quit', { quitting }); quitting = true; app.isQuiting = true; saveSettings();
  clearInterval(syncTimer); clearTimeout(relaunchTimer); clearTimeout(remoteSleepTimer);
  if (remote) remote.stop();
  if (!quitCleaned) { quitCleaned = true; e.preventDefault();
    try { if (ipc) ipc.command('quit'); } catch {}
    setTimeout(() => { try { if (thumbChild) thumbChild.kill(); } catch {}
      try { if (mpvProc) mpvProc.kill(); } catch {}
      try { if (hostProc) hostProc.kill(); } catch {}
      app.exit(0); }, 350); } });
app.on('window-all-closed', () => { log('window-all-closed, quitting app'); app.quit(); });
app.on('will-quit', () => log('will-quit'));
app.on('quit', (_e, code) => log('app quit', { code }));
app.on('child-process-gone', (_e, d) =>
  log('CHILD PROCESS GONE', { type: d.type, reason: d.reason, exitCode: d.exitCode, name: d.name || '' }));
process.on('uncaughtException', (e) => {
  log('UNCAUGHT EXCEPTION', { message: e && e.message, stack: e && e.stack });
  if (!overlay || overlay.isDestroyed()) setTimeout(() => app.exit(1), 50); // only fatal before the UI exists; a running player keeps playing
});
process.on('unhandledRejection', (e) =>
  log('UNHANDLED REJECTION', { message: e && e.message, stack: e && e.stack }));

// ---- Phone remote (LAN WebSocket, src/remote-server.js, REMOTE-PROTOCOL.md) ----
let remote = null, remoteSleepTimer = null, remoteSleepDeadline = 0, remoteSleepMinutes = 0;
let remoteEpisodesCache = { key: '', at: 0, list: [] };
const remoteThumbCache = new Map(); // path|size|mtime -> small jpeg base64 (no data: prefix)
let remoteThumbToken = 0, remoteNotifyTimer = null, remoteLastNotifyAt = 0;
let remoteHeroThumb = { path: '', b64: null }; // current-file hero, independent of episode list
let remoteThumbRunning = false, remoteThumbPending = false;

function remoteEpisodes() {
  const key = (currentFile || '') + '|' + queueFiles.length;
  if (remoteEpisodesCache.key === key && Date.now() - remoteEpisodesCache.at < 15000)
    return remoteEpisodesCache.list;
  const list = folderFiles().map((f, index) => {
    const info = shared.parseEpisode(f);
    let thumbKey = f;
    try { const st = fs.statSync(f); thumbKey = f + '|' + st.size + '|' + Math.round(st.mtimeMs); } catch {}
    return { index, path: f, name: path.basename(f), title: info.title, chip: info.chip,
      season: info.season, episode: info.episode, current: samePath(f, currentFile),
      thumbKey, thumbBase64: remoteThumbCache.get(thumbKey) || null };
  });
  remoteEpisodesCache = { key, at: Date.now(), list };
  return list;
}
// Fill episode thumbs in the background (current episode first, then nearest),
// one at a time through the existing idle-priority thumbnail path. Each new
// thumb is pushed as its own small message instead of re-sending full state.
function shrinkThumbB64(dataUrl, width) {
  let b64 = dataUrl.replace(/^data:image\/jpeg;base64,/, '');
  try {
    const img = nativeImage.createFromBuffer(Buffer.from(b64, 'base64'));
    if (!img.isEmpty()) b64 = img.resize({ width }).toJPEG(72).toString('base64');
  } catch {}
  return b64;
}
function thumbMeanLuma(b64) {
  try {
    const img = nativeImage.createFromBuffer(Buffer.from(b64, 'base64'));
    if (img.isEmpty()) return 255;
    const small = img.resize({ width: 32, height: 18 });
    const bmp = small.toBitmap(); let sum = 0, n = 0;
    for (let i = 0; i + 2 < bmp.length; i += 4) { sum += 0.299 * bmp[i + 2] + 0.587 * bmp[i + 1] + 0.114 * bmp[i]; n++; }
    return n ? sum / n : 255;
  } catch { return 255; }
}
// Hero first, directly from the playing file (no sibling/episode-list
// dependency — that dependency is why the phone hero stayed black when
// the episode list was empty or the current index did not match).
async function fillRemoteHero() {
  const file = currentFile;
  if (!file || shared.isStreamUrl(file)) return;
  if (remoteHeroThumb.path === file && remoteHeroThumb.b64) {
    if (remote && remote.clients)
      remote.broadcast({ type: 'hero-thumb', path: file, thumbBase64: remoteHeroThumb.b64 });
    return;
  }
  const dur = typeof state.duration === 'number' ? state.duration : 0;
  const times = [90, 150, 30, 210, 10].filter(t => !dur || t < dur - 2);
  if (!times.length) times.push(Math.max(1, Math.floor(dur / 3)));
  for (const t of times) {
    if (currentFile !== file || quitting) return;
    const dataUrl = await mediaThumb(file, t).catch(() => null);
    if (!dataUrl) continue;
    const b64 = shrinkThumbB64(dataUrl, 480); // hero is big on the phone
    if (thumbMeanLuma(b64) < 14) { log('remote hero frame near-black, trying another time', { at: t }); continue; }
    remoteHeroThumb = { path: file, b64 };
    log('remote hero thumb ok', { file: path.basename(file), at: t, bytes: b64.length });
    if (remote && remote.clients)
      remote.broadcast({ type: 'hero-thumb', path: file, thumbBase64: b64 });
    return;
  }
  log('remote hero thumb FAILED', { file: path.basename(file) });
}
async function fillRemoteThumbs() {
  if (!remote || !remote.clients) return;
  if (remoteThumbRunning) { remoteThumbPending = true; return; } // single-flight, never cancel in-flight work
  remoteThumbRunning = true;
  try {
    do {
      remoteThumbPending = false;
      await fillRemoteHero();
      const eps = remoteEpisodes().slice(0, 80);
      const cur = Math.max(0, eps.findIndex(e => e.current));
      const order = [...eps].sort((a, b) => Math.abs(a.index - cur) - Math.abs(b.index - cur));
      for (const ep of order) {
        if (quitting || !remote || !remote.clients) return;
        if (remoteThumbCache.has(ep.thumbKey)) continue;
        const dataUrl = await episodeThumb(ep.path).catch(() => null);
        if (!dataUrl) continue;
        const b64 = shrinkThumbB64(dataUrl, 192);
        remoteThumbCache.set(ep.thumbKey, b64);
        ep.thumbBase64 = b64;
        remote.broadcast({ type: 'episode-thumb', index: ep.index, path: ep.path, thumbBase64: b64 });
      }
    } while (remoteThumbPending && remote && remote.clients && !quitting);
  } finally { remoteThumbRunning = false; }
}
function buildRemoteState(includeThumbs = true) {
  const tracks = Array.isArray(state['track-list']) ? state['track-list'] : [];
  const trackOut = (type, selectedId) => tracks.filter(t => t.type === type).map(t => ({
    id: t.id, title: t.title || '', lang: t.lang || '', codec: t.codec || '',
    selected: t.id === selectedId, external: !!t.external }));
  // Light pushes (position/1s tick) omit thumbBase64 entirely: absent key =
  // keep the thumb you already have; episode-thumb messages fill new ones.
  const episodes = remoteEpisodes().map(({ thumbKey, thumbBase64, ...ep }) =>
    includeThumbs ? { ...ep, thumbBase64 } : ep);
  const chapters = (Array.isArray(state['chapter-list']) ? state['chapter-list'] : [])
    .map(c => ({ title: c.title || '', time: typeof c.time === 'number' ? c.time : 0 }));
  return {
    app: 'M4K', version: app.getVersion(),
    title: currentFile ? shared.cleanTitle(state['media-title'] || currentFile) : '',
    fileName: currentFile && !shared.isStreamUrl(currentFile) ? path.basename(currentFile) : '',
    path: currentFile || '', hasFile: !!currentFile, loaded: !!videoReady,
    position: typeof state['time-pos'] === 'number' ? state['time-pos'] : 0,
    duration: typeof state.duration === 'number' ? state.duration : 0,
    paused: state.pause !== false,
    volume: typeof state.volume === 'number' ? state.volume : (settings.volume || 0),
    muted: !!state.mute,
    speed: typeof state.speed === 'number' ? state.speed : (settings.speed || 1),
    fullscreen: !!(overlay && !overlay.isDestroyed() && (fullscreen || overlay.isFullScreen())),
    pip: !!pip, maximized: !!(overlay && !overlay.isDestroyed() && overlay.isMaximized()),
    sid: typeof state.sid === 'number' ? state.sid : 0,
    aid: typeof state.aid === 'number' ? state.aid : 0,
    subTracks: trackOut('sub', state.sid), audioTracks: trackOut('audio', state.aid),
    chapters, chapterIndex: typeof state.chapter === 'number' ? state.chapter : -1,
    episodes, episodeIndex: episodes.findIndex(e => e.current),
    ...(includeThumbs ? { heroPath: remoteHeroThumb.path,
      heroThumbBase64: (currentFile && remoteHeroThumb.path === currentFile) ? remoteHeroThumb.b64 : null } : {}),
    sleepMinutes: settings.sleepTimer || 0,
    sleepRemainingSec: remoteSleepDeadline ? Math.max(0, Math.round((remoteSleepDeadline - Date.now()) / 1000)) : null,
    clients: remote ? remote.clients : 0
  };
}
// Live state push: immediate for discrete changes, position throttled to 2/s
// (the 1 s interval below also keeps position/sleep fresh while paired).
function notifyRemoteState(prop) {
  if (!remote || !remote.clients) return;
  const now = Date.now();
  if ((prop === 'time-pos' || prop === 'percent-pos') && now - remoteLastNotifyAt < 500) {
    if (!remoteNotifyTimer) remoteNotifyTimer = setTimeout(() => {
      remoteNotifyTimer = null; remoteLastNotifyAt = Date.now();
      if (remote && remote.clients) remote.broadcastState();
    }, 500 - (now - remoteLastNotifyAt));
    return;
  }
  remoteLastNotifyAt = now;
  const full = prop === 'path' || prop === 'file-loaded';
  remote.broadcastState(full);
  if (full) fillRemoteThumbs();
}
setInterval(() => { if (remote && remote.clients) remote.broadcastState(); }, 1000).unref?.();

function remoteNum(v, name) {
  const n = typeof v === 'string' ? parseFloat(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new Error('bad-' + name);
  return n;
}
function setRemoteSleep(minutes) {
  clearTimeout(remoteSleepTimer); remoteSleepTimer = null;
  remoteSleepMinutes = minutes; remoteSleepDeadline = minutes ? Date.now() + minutes * 60000 : 0;
  if (minutes) remoteSleepTimer = setTimeout(() => {
    remoteSleepTimer = null; remoteSleepDeadline = 0; remoteSleepMinutes = 0;
    if (ipc) ipc.setProp('pause', true);
    send('remote-ui', { sleepMinutes: 0 }); send('toast', 'Sleep timer: paused');
    notifyRemoteState('sleep');
  }, minutes * 60000);
  send('remote-ui', { sleepMinutes: minutes }); // renderer owns settings.sleepTimer + its own deadline
}
function skipChapterType(type) {
  const chs = Array.isArray(state['chapter-list']) ? state['chapter-list'] : [];
  const pos = state['time-pos'] || 0, dur = state.duration || 0;
  for (let i = 0; i < chs.length; i++) {
    if (shared.chapterSkipType(chs[i].title) !== type) continue;
    const target = shared.skipTarget(chs, i, dur, type);
    if (target == null || target <= pos + 0.5) continue; // already past it
    if (ipc) ipc.command('seek', target, 'absolute');
    send('remote-ui', { skipType: type }); // renderer records the remembered-skip pref, like the pill
    return { skippedTo: target };
  }
  throw new Error('no-' + type + '-chapter');
}

// ---- Remote settings (phone controls every player setting) ----
const REMOTE_SETTING_ENUMS = {
  theme:['standard','horizon','modern-compact','modern-mini','minimal-seekbar','glass-cinema','art-clean','plyr-minimal','fluent','material-you','neon-oled','light-simple'],
  iconStyle:['filled','outline','mixed'], iconTheme:['material','fluent'],
  uiTheme:['dark','oled','dusk','light'], palette:['youtube','orion','ocean','forest','sunset','rose'],
  aspect:['fit','fill','stretch','16:9','4:3','21:9','2.39:1','1:1'], crop:['off','auto','1.85','2.00','2.35','2.39'],
  sharpness:['spline36','lanczos','mitchell','bicubic','bilinear'],
  smoothMethod:['oversample','mitchell','linear','bicubic'], hdrStyle:['auto','bt.2390','mobius','hable','reinhard','gamma','clip'],
  deband:['off','light','medium','strong'], dither:['fruit','ordered','error-diffusion','no'],
  levelingStrength:['light','medium','strong'], soundPreset:['flat','bass','vocal','cinema'],
  nm4k:['off','fast','hq'], subPreset:['youtube','netflix','crunchyroll','fansub']
};
const REMOTE_SETTING_RANGES = {
  volume:[0,200], speed:[0.25,3], sleepTimer:[0,1440], zoom:[1,3],
  ambientBlur:[0,100], hdrPeak:[100,2000], audioSync:[-2000,2000],
  subSize:[10,120], subOutline:[0,10], subBox:[0,100], subPos:[0,150], subDelay:[-2000,2000]
};
const REMOTE_SETTING_BOOLS = ['muted','loop','autoNext','resumePlayback','autoSkipRemembered',
  'showClock','showEndTime','smooth','ambient','stats','hdrAutoBrightness','leveling',
  'overdrive','surround','subBold','remoteEnabled'];
const REMOTE_SETTING_STRINGS = ['accent','subFont','subColor','subOutlineColor','subBoxColor',
  'subtitleLanguage','openSubtitlesApiKey'];
function remoteSettingsSnapshot() {
  const { recent, externalSubs, playback, remoteCode, openSubtitlesApiKey, ...rest } = settings;
  return { ...rest, openSubtitlesApiKeySet: !!openSubtitlesApiKey };
}
async function remoteSettingsReply() {
  let userShaders = [], bundledShaders = [];
  try { userShaders = fs.readdirSync(userShaderDir).filter(n => n.toLowerCase().endsWith('.glsl')); } catch {}
  try { bundledShaders = fs.readdirSync(shaderDir).filter(n => n.toLowerCase().endsWith('.glsl')); } catch {}
  return { type:'settings', protocol:1, version: app.getVersion(),
    settings: remoteSettingsSnapshot(),
    shortcutActions: shared.SHORTCUT_ACTIONS.map(a => ({ id:a.id, category:a.category, label:a.label, desc:a.desc })),
    bundledShaders, userShaderFiles: userShaders,
    customFonts: settings.customFonts || [],
    remote: remoteInfo(),
    defaultPlayer: await defaultPlayerStatus().catch(() => ({ registered:false, isDefault:false, detail:'' })) };
}
function applyRemoteSetting(key, value) {
  if (typeof key !== 'string') throw new Error('bad-setting');
  if (key === 'color') {
    if (!value || typeof value !== 'object') throw new Error('bad-setting');
    const color = { ...shared.normalizeColor(settings.color) };
    for (const k of shared.COLOR_KEYS) {
      if (value[k] != null) color[k] = remoteNum(value[k], k);
    }
    settings.color = shared.normalizeColor(color);
    settings.colorPreset = shared.matchingColorPresetName(settings.color, settings.colorPresets, settings.colorPreset);
  } else if (key === 'colorPresets') {
    if (!Array.isArray(value)) throw new Error('bad-setting-value');
    settings.colorPresets = shared.normalizeColorPresets(value);
    settings.colorPreset = shared.matchingColorPresetName(settings.color, settings.colorPresets, settings.colorPreset);
  } else if (key === 'colorPreset') {
    if (typeof value !== 'string') throw new Error('bad-setting-value');
    if (value === 'Custom') settings.colorPreset = 'Custom';
    else { const preset = shared.findColorPreset(value, settings.colorPresets);
      if (!preset) throw new Error('bad-setting-value');
      settings.color = preset.color; settings.colorPreset = preset.name; }
  } else if (REMOTE_SETTING_ENUMS[key]) {
    if (!REMOTE_SETTING_ENUMS[key].includes(value)) throw new Error('bad-setting-value');
    settings[key] = value;
  } else if (REMOTE_SETTING_RANGES[key]) {
    const [lo, hi] = REMOTE_SETTING_RANGES[key];
    settings[key] = Math.max(lo, Math.min(hi, remoteNum(value, key)));
  } else if (REMOTE_SETTING_BOOLS.includes(key)) {
    settings[key] = !!value;
  } else if (REMOTE_SETTING_STRINGS.includes(key)) {
    if (typeof value !== 'string' || value.length > 512) throw new Error('bad-setting-value');
    settings[key] = value;
  } else if (key === 'customShaders' || key === 'userShaders') {
    if (!Array.isArray(value) || value.some(v => typeof v !== 'string' || v.includes('/') || v.includes('\\') || !v.toLowerCase().endsWith('.glsl')))
      throw new Error('bad-setting-value');
    settings[key] = [...new Set(value)].slice(0, 32);
  } else if (key === 'shortcuts') {
    settings.shortcuts = shared.normalizeShortcuts(value);
  } else {
    throw new Error('unknown-setting');
  }
  saveSettings(); // persist permanently at once, never debounced away
  applySettings();
  if (key === 'remoteEnabled') syncRemoteServer();
  if (key === 'volume' && ipc) ipc.setProp('volume', settings.volume);
  if (key === 'speed' && ipc) ipc.setProp('speed', settings.speed);
  if (key === 'muted' && ipc) ipc.setProp('mute', settings.muted);
  send('remote-ui', { settings: remoteSettingsSnapshot() });
  log('remote setting', { key });
  return settings[key];
}

async function handleRemoteCommand(msg) {
  const cmd = msg.command;
  const needIpc = () => { if (!ipc) throw new Error('player-not-ready'); };
  switch (cmd) {
    case 'play': needIpc(); ipc.setProp('pause', false); return {};
    case 'pause': needIpc(); ipc.setProp('pause', true); return {};
    case 'toggle': needIpc(); ipc.command('cycle', 'pause'); return {};
    case 'seek': needIpc(); ipc.command('seek', Math.max(0, remoteNum(msg.position, 'position')), 'absolute'); return {};
    case 'seekRel': needIpc(); ipc.command('seek', remoteNum(msg.delta != null ? msg.delta : msg.seconds, 'delta'), 'relative'); return {};
    case 'volume': {
      needIpc();
      const cur = typeof state.volume === 'number' ? state.volume : (settings.volume || 0);
      const v = Math.max(0, Math.min(200, Math.round(msg.delta != null ? cur + remoteNum(msg.delta, 'delta') : remoteNum(msg.value, 'value'))));
      ipc.setProp('volume', v); send('remote-ui', { volume: v }); return { volume: v };
    }
    case 'mute': {
      needIpc();
      const v = typeof msg.value === 'boolean' ? msg.value : !state.mute;
      ipc.setProp('mute', v); send('remote-ui', { muted: v }); return { muted: v };
    }
    case 'speed': {
      needIpc();
      const cur = typeof state.speed === 'number' ? state.speed : (settings.speed || 1);
      const v = Math.max(0.25, Math.min(3, Math.round((msg.delta != null ? cur + remoteNum(msg.delta, 'delta') : remoteNum(msg.value, 'value')) * 100) / 100));
      ipc.setProp('speed', v); send('remote-ui', { speed: v }); return { speed: v };
    }
    case 'subTrack': case 'audioTrack': {
      needIpc();
      const raw = msg.id != null ? msg.id : msg.trackId;
      const id = (raw === 0 || raw === 'no' || raw === null) ? 'no' : Math.trunc(remoteNum(raw, 'id'));
      ipc.setProp(cmd === 'subTrack' ? 'sid' : 'aid', id); return { id };
    }
    case 'episode': {
      const eps = remoteEpisodes();
      let ep = null;
      if (msg.index != null) ep = eps[Math.trunc(remoteNum(msg.index, 'index'))] || null;
      else if (typeof msg.path === 'string') ep = eps.find(e => samePath(e.path, msg.path)) || null;
      if (!ep) throw new Error('episode-not-found');
      openFile(ep.path); return { index: ep.index, path: ep.path };
    }
    case 'next': if (!playSibling(1)) throw new Error('no-next-episode'); return {};
    case 'prev': if (!playSibling(-1)) throw new Error('no-prev-episode'); return {};
    case 'skipOpening': needIpc(); return skipChapterType('opening');
    case 'skipEnding': needIpc(); return skipChapterType('ending');
    case 'fullscreen': {
      const want = typeof msg.value === 'boolean' ? msg.value : !fullscreen;
      if (want !== fullscreen) handleWindowAction('fullscreen');
      return { fullscreen: want };
    }
    case 'pip': case 'PiP': {
      const want = typeof msg.value === 'boolean' ? msg.value : !pip;
      if (want !== pip) handleWindowAction('pip');
      return { pip: want };
    }
    case 'screenshot': {
      const r = await takeScreenshot();
      return { reply: { type: 'screenshot', ok: r.ok, name: r.name,
        thumbBase64: r.thumb ? r.thumb.replace(/^data:image\/jpeg;base64,/, '') : null } };
    }
    case 'sleep': {
      const minutes = Math.max(0, Math.min(24 * 60, Math.round(remoteNum(msg.minutes, 'minutes'))));
      setRemoteSleep(minutes); return { sleepMinutes: minutes };
    }
    case 'state': fillRemoteThumbs(); return { reply: { type: 'state', protocol: 1, ...buildRemoteState() } };
    case 'getSettings': return { reply: await remoteSettingsReply() };
    case 'setSetting': {
      const v = applyRemoteSetting(msg.key, msg.value);
      return { reply: await remoteSettingsReply(), key: msg.key, value: v };
    }
    case 'resetSettingsTab': {
      const tab = ['general','video','audio','filters'].includes(msg.tab) ? msg.tab : null;
      if (!tab) throw new Error('bad-tab');
      settings = shared.resetTabSettings(settings, tab);
      saveSettings(); applySettings();
      send('remote-ui', { settings: remoteSettingsSnapshot() });
      return { reply: await remoteSettingsReply(), tab };
    }
    case 'defaultPlayerStatus': return { reply: await remoteSettingsReply() };
    case 'makeDefaultPlayer': {
      if (!isWin) throw new Error('windows-only');
      let failed = 0;
      for (const args of shared.defaultPlayerRegCommands(process.execPath)) {
        const r = await runReg(args); if (!r.ok) failed++;
      }
      try { await shell.openExternal('ms-settings:defaultapps?registeredAppUser=M4K'); }
      catch { try { await shell.openExternal('ms-settings:defaultapps'); } catch {} }
      return { reply: await remoteSettingsReply(), ok: failed === 0, failed };
    }
    case 'removeDefaultPlayer': {
      if (!isWin) throw new Error('windows-only');
      for (const args of shared.removeDefaultPlayerRegCommands()) await runReg(args);
      return { reply: await remoteSettingsReply(), ok: true };
    }
    case 'regenerateRemoteCode': {
      settings.remoteCode = generatePairingCode(); saveSettings();
      if (remote) remote.setCode(settings.remoteCode);
      send('remote-info', remoteInfo());
      return { reply: await remoteSettingsReply() };
    }
    default: throw new Error('unknown-command');
  }
}
function handleRemoteMouse(msg) {
  if (!isWin || !win32.mouseAvailable()) throw new Error('mouse-not-available');
  const clampDelta = (v) => Math.max(-4000, Math.min(4000, remoteNum(v == null ? 0 : v, 'delta')));
  let ok = false;
  switch (msg.action) {
    case 'move': ok = win32.mouseMove(clampDelta(msg.dx), clampDelta(msg.dy)); break;
    case 'click': ok = win32.mouseClick(msg.button || 'left', 1); break;
    case 'double': case 'doubleClick': ok = win32.mouseClick(msg.button || 'left', 2); break;
    case 'right': case 'rightClick': ok = win32.mouseClick('right', 1); break;
    case 'middle': ok = win32.mouseClick('middle', 1); break;
    case 'scroll': ok = win32.mouseScroll(clampDelta(msg.dx), clampDelta(msg.dy)); break;
    case 'dragStart': ok = win32.mouseButton(msg.button || 'left', true); break;
    case 'dragEnd': ok = win32.mouseButton(msg.button || 'left', false); break;
    default: throw new Error('unknown-mouse-action');
  }
  if (!ok) throw new Error('mouse-failed');
  return {};
}
function remoteInfo() {
  const info = remote ? remote.getInfo()
    : { running: false, port: REMOTE_PORT, addresses: [], clients: 0, connections: 0, protocol: 1 };
  return { ...info, enabled: settings.remoteEnabled !== false, code: settings.remoteCode };
}
function syncRemoteServer() {
  if (settings.remoteEnabled === false) {
    if (remote) { remote.stop(); log('remote server stopped (disabled in Settings)'); }
    send('remote-info', remoteInfo()); return;
  }
  if (!remote) {
    remote = createRemoteServer({ port: REMOTE_PORT, code: settings.remoteCode, log,
      getState: buildRemoteState, onCommand: handleRemoteCommand, onMouse: handleRemoteMouse,
      onAuthed: () => fillRemoteThumbs(),
      onClientsChanged: () => send('remote-info', remoteInfo()) });
  }
  if (remote.code !== settings.remoteCode) remote.setCode(settings.remoteCode);
  remote.start().then(() => send('remote-info', remoteInfo()))
    .catch(e => log('remote server FAILED to start', e.message));
}
ipcMain.handle('remote-info', () => remoteInfo());
ipcMain.handle('remote-regenerate', () => {
  settings.remoteCode = generatePairingCode(); saveSettings();
  if (remote) remote.setCode(settings.remoteCode); // disconnects paired phones
  log('remote pairing code regenerated');
  send('remote-info', remoteInfo());
  return remoteInfo();
});

// ---- IPC from renderer ----
const MPV_COMMANDS = new Set(['cycle','seek','frame-step','frame-back-step','playlist-next','playlist-prev','sub-add','audio-add','screenshot','show-text','loadfile','quit']);
ipcMain.on('mpv-command', (_e, args) => { if (!ipc || !Array.isArray(args) || !MPV_COMMANDS.has(args[0])) return; ipc.command(...args.slice(0,6)); });
ipcMain.on('mpv-set', (_e, p) => { if (!ipc || !p || typeof p.name !== 'string' || !/^[a-z0-9_\/-]+$/i.test(p.name)) return; ipc.setProp(p.name, p.value); });
ipcMain.handle('mpv-get', (_e, name) => (ipc && typeof name === 'string' && /^[a-z0-9_\/-]+$/i.test(name)) ? ipc.getProp(name) : null);
ipcMain.on('settings-save', (_e, s) => { if (!s || typeof s !== 'object') return; const keep = { recent: settings.recent, externalSubs: settings.externalSubs, customFonts: settings.customFonts, remoteCode: settings.remoteCode }; const prevRemoteEnabled = settings.remoteEnabled; settings = { ...settings, ...s, ...keep }; delete settings.showQuality; settings.playback = shared.normalizePlayback(settings.playback); settings.shortcuts = shared.normalizeShortcuts(settings.shortcuts); settings.color = shared.normalizeColor(settings.color); settings.colorPresets = shared.normalizeColorPresets(settings.colorPresets); settings.colorPreset = shared.matchingColorPresetName(settings.color, settings.colorPresets, settings.colorPreset); saveSettings(); applySettings();
  if (settings.remoteEnabled !== prevRemoteEnabled) syncRemoteServer();
  // Sleep set in the UI takes over from a remote-set timer (remote-ui saves carry the same minutes, so they don't cancel it).
  if (remoteSleepDeadline && (settings.sleepTimer || 0) !== remoteSleepMinutes) { clearTimeout(remoteSleepTimer); remoteSleepTimer = null; remoteSleepDeadline = 0; remoteSleepMinutes = 0; } });
ipcMain.handle('open-dialog', async () => {
  const r = await dialog.showOpenDialog(overlay, { title: 'Open video — M4K', properties: ['openFile'],
    filters: [{ name: 'Video', extensions: shared.VIDEO_EXTS }, { name: 'All files', extensions: ['*'] }] });
  if (!r.canceled && r.filePaths[0]) { openFile(r.filePaths[0]); return r.filePaths[0]; } return null;
});
ipcMain.on('open-file', (_e, f) => openFile(f));
ipcMain.on('play-sibling', (_e, dir) => { if (!playSibling(dir)) send('toast', dir > 0 ? 'No next episode in folder' : 'No previous episode in folder'); });
ipcMain.handle('folder-files', () => folderFiles());
ipcMain.handle('thumbnail', (_e, time) => thumbnail(time));
ipcMain.handle('episode-thumb', (_e, file) => episodeThumb(file));
ipcMain.handle('continue-thumb', (_e, file, atTime) => continueThumb(file, atTime));
ipcMain.handle('queue-drop', (_e, paths) => queueDrop(paths));
ipcMain.handle('search-subtitles', (_e, query, language) => searchSubtitles(query, language));
ipcMain.handle('download-subtitle', (_e, fileId, release) => downloadSubtitle(fileId, release));
ipcMain.handle('list-screenshots', () => listScreenshots());
ipcMain.on('open-screenshot-folder', () => { const dir = screenshotDir(); fs.mkdirSync(dir, { recursive: true }); shell.openPath(dir); });
ipcMain.on('open-screenshot', (_e, file) => {
  const dir = path.resolve(screenshotDir());
  const target = path.resolve(String(file || ''));
  if (target.startsWith(dir + path.sep)) shell.openPath(target);
});
ipcMain.handle('add-font-dialog', async () => {
  const r = await dialog.showOpenDialog(overlay, { title: 'Add custom subtitle font — M4K',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Fonts', extensions: shared.FONT_EXTS }, { name: 'All files', extensions: ['*'] }] });
  return r.canceled ? [] : addFontFiles(r.filePaths);
});
ipcMain.handle('add-font-files', (_e, files) => addFontFiles(files));
ipcMain.handle('remove-font', (_e, file) => removeFont(file));
ipcMain.handle('load-sub-dialog', async () => {
  const r = await dialog.showOpenDialog(overlay, { title: 'Load subtitle file — M4K', properties: ['openFile'],
    filters: [{ name: 'Subtitles', extensions: shared.SUB_EXTS }, { name: 'All files', extensions: ['*'] }] });
  return (!r.canceled && r.filePaths[0]) ? loadSubFile(r.filePaths[0]) : false;
});
ipcMain.handle('load-sub-file', (_e, f) => loadSubFile(f));
// Click-through is only for the transparent shadow margin. NEVER ignore
// mouse in fullscreen, and always honour an un-ignore request — the old
// guard dropped un-ignores while fullscreen, leaving controls click-dead.
ipcMain.on('ignore-mouse', () => { if (overlay && !overlay.isDestroyed()) overlay.setIgnoreMouseEvents(false); }); // v2.9: click-through removed, it killed resize/welcome input
ipcMain.on('clipboard', (_e, text) => clipboard.writeText(String(text)));
async function takeScreenshot() {
  const dir = screenshotDir(); fs.mkdirSync(dir, { recursive: true });
  const name = 'M4K-' + new Date().toISOString().replace(/[:.]/g, '-') + '.png';
  const file = path.join(dir, name);
  if (ipc) await ipc.request(['screenshot-to-file', file, 'video']);
  let thumb = null;
  try { const img = nativeImage.createFromPath(file);
    if (!img.isEmpty()) thumb = 'data:image/jpeg;base64,' + img.resize({ width: 288 }).toJPEG(80).toString('base64');
  } catch {}
  const ok = fs.existsSync(file);
  log(ok ? 'screenshot saved' : 'screenshot FAILED', { file, thumb: !!thumb });
  return { ok, file, name, dir, thumb };
}
ipcMain.handle('screenshot', () => takeScreenshot());
// ---- Default player (Settings -> General, in-app; .bat files are backup) ----
function runReg(args) {
  return new Promise((resolve) => {
    execFile('reg.exe', args, { windowsHide: true, timeout: 15000 }, (err, stdout) => {
      resolve({ ok: !err, stdout: String(stdout || ''), err: err ? err.message : null });
    });
  });
}
async function defaultPlayerStatus() {
  if (!isWin) return { registered: false, isDefault: false, detail: 'Windows only' };
  const reg = await runReg(['query', 'HKCU\\Software\\RegisteredApplications', '/v', 'M4K']);
  const registered = reg.ok && reg.stdout.includes('Software\\M4K\\Capabilities');
  const checks = [];
  for (const ext of ['mkv', 'mp4']) {
    const q = await runReg(['query',
      'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\.' + ext + '\\UserChoice',
      '/v', 'ProgId']);
    checks.push({ ext, progId: shared.parseRegProgId(q.stdout) });
  }
  const isDefault = checks.every(c => c.progId === 'M4K.Video');
  const detail = checks.map(c => '.' + c.ext + ': ' + (c.progId || 'none')).join('  ');
  log('default player status', { registered, isDefault, detail });
  return { registered, isDefault, detail };
}
ipcMain.handle('default-player-status', () => defaultPlayerStatus());
ipcMain.handle('make-default-player', async () => {
  if (!isWin) return { ok: false, error: 'Windows only' };
  const exe = process.execPath; // current M4K.exe, wherever Rabby keeps it
  let failed = 0;
  for (const args of shared.defaultPlayerRegCommands(exe)) {
    const r = await runReg(args);
    if (!r.ok) { failed++; log('default player reg FAILED', { args, err: r.err }); }
  }
  log('default player registered', { exe, failed });
  // Windows protects UserChoice: open Default Apps for the one pick.
  try { await shell.openExternal('ms-settings:defaultapps?registeredAppUser=M4K'); }
  catch (e) { log('open default apps failed, plain page', e.message);
    try { await shell.openExternal('ms-settings:defaultapps'); } catch {} }
  return { ok: failed === 0, failed, status: await defaultPlayerStatus() };
});
ipcMain.handle('remove-default-player', async () => {
  if (!isWin) return { ok: false, error: 'Windows only' };
  for (const args of shared.removeDefaultPlayerRegCommands()) await runReg(args);
  log('default player registration removed');
  return { ok: true, status: await defaultPlayerStatus() };
});
ipcMain.handle('user-shaders', () => { try { return fs.readdirSync(userShaderDir).filter(n => n.toLowerCase().endsWith('.glsl')); } catch { return []; } });
ipcMain.on('open-user-shader-dir', () => shell.openPath(userShaderDir));
function handleWindowAction(action) {
  if (!overlay) return;
  if (action === 'minimize') { if (fullscreen) setFullscreen(false); overlay.minimize(); }
  else if (action === 'maximize') { if (fullscreen) setFullscreen(false); else overlay.isMaximized() ? overlay.unmaximize() : overlay.maximize(); }
  else if (action === 'close') overlay.close();
  else if (action === 'fullscreen') setFullscreen(!fullscreen);
  else if (action === 'always-on-top') { overlay.setAlwaysOnTop(!overlay.isAlwaysOnTop()); send('window-state', winState()); }
  else if (action === 'pip') {
    if (fullscreen) setFullscreen(false);
    if (!pip) { savedBounds = overlay.getBounds(); prePipAot = overlay.isAlwaysOnTop();
      if (overlay.isMaximized()) overlay.unmaximize();
      const wa = screen.getDisplayMatching(savedBounds).workArea;
      overlay.setAlwaysOnTop(true); overlay.setBounds({ x: wa.x + wa.width - 580, y: wa.y + wa.height - 400, width: 560, height: 380 }); pip = true; }
    else { overlay.setAlwaysOnTop(prePipAot); if (savedBounds) overlay.setBounds(savedBounds); pip = false; }
    setTimeout(() => { forceResync('pip-toggle'); send('window-state', winState()); notifyRemoteState('pip'); }, 80);
  }
  setTimeout(syncMpvWindow, 60);
  notifyRemoteState('window');
}
ipcMain.on('window', (_e, action) => handleWindowAction(action));
// Drag sessions: JS total-travel ONLY — never block the main thread.
// The v2.8 first build handed the gesture to Windows' modal move/size
// loop via blocking SendMessage (WM_SYSCOMMAND/WM_NCLBUTTONDOWN) on this
// thread; on Rabby's PC the app died during/after drag (log ended at
// 'native drag start', no attempt/end lines, reproduced 3x, video +
// welcome). Native modal attempts are removed entirely: renderer sends
// drag-start, then idempotent total-travel updates; main applies
// start bounds + total. Retest proved this moves exactly.
const dragSessions = new Map(); // session -> {start, kind, timer}
function endDragSession(session, why) {
  session = String(session);
  const s = dragSessions.get(session); if (!s) return;
  clearTimeout(s.timer); dragSessions.delete(session);
  log('drag end', { kind: s.kind, session, why, bounds: overlay && !overlay.isDestroyed() ? overlay.getBounds() : null });
  try { if (overlay && !overlay.isDestroyed()) overlay.setAspectRatio(0); } catch {}
  draggingUntil = Date.now() + 200; forceResync('drag-end-' + why);
}
const DRAG_KINDS = new Set(['caption','n','s','e','w','ne','nw','se','sw']);
ipcMain.on('window-drag-start', (_e, { kind, session } = {}) => {
  if (!overlay || fullscreen || overlay.isMaximized() || !DRAG_KINDS.has(kind) || session == null) { log('drag start REJECTED', { kind, session, fullscreen }); return; }
  session = String(session);
  for (const old of [...dragSessions.keys()]) endDragSession(old, 'superseded');
  overlay.setIgnoreMouseEvents(false);
  assertInputTransparency('drag-start'); enforceZOrder();
  const start = overlay.getBounds();
  dragSessions.set(session, { start, kind,
    timer: setTimeout(() => endDragSession(session, 'watchdog'), 120000) });
  draggingUntil = Date.now() + 800;
  log('drag start (JS total-travel, non-blocking)', { kind, session, bounds: start, parented });
});
ipcMain.on('window-drag-total', (_e, { session, dx, dy, phase } = {}) => {
  const key = String(session);
  const s = dragSessions.get(key);
  if (!overlay || fullscreen || overlay.isMaximized() || !s || !Number.isFinite(dx) || !Number.isFinite(dy)) return;
  const kind = s.kind; dx = Math.max(-4000, Math.min(4000, dx)); dy = Math.max(-4000, Math.min(4000, dy));
  draggingUntil = Date.now() + 800;
  const asp = kind === 'caption' ? null
    : geometry.overlayAspectForVideo(state.width || 1920, state.height || 1080, SHADOW_MARGIN, s.start.width + dx);
  let nb = shared.applyDragTotal(s.start, kind, dx, dy, asp);
  if (kind === 'caption') { const wa = screen.getDisplayMatching(nb).workArea;
    nb.x = Math.max(wa.x - nb.width + 160, Math.min(wa.x + wa.width - 160, nb.x));
    nb.y = Math.max(wa.y, Math.min(wa.y + wa.height - 80, nb.y)); }
  overlay.setBounds(nb);
  scheduleSync(kind === 'caption' ? 'drag-move' : 'drag-resize');
  if (phase === 'end') endDragSession(key, 'pointerup');
});
