'use strict';
const assert = require('assert');
const shared = require('../src/shared');
const { buildMessage, OBSERVE } = require('../src/mpv-ipc');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// IPC message building
ok(buildMessage(['seek', 10, 'relative']) === '{"command":["seek",10,"relative"]}\n', 'ipc basic');
ok(JSON.parse(buildMessage(['get_property', 'time-pos'], 7)).request_id === 7, 'ipc rid');
ok(OBSERVE.includes('track-list') && OBSERVE.includes('chapter-list') && OBSERVE.includes('time-pos'), 'observe list');

// settings -> mpv props
const props = (s) => Object.fromEntries(shared.settingsToProps({ ...shared.DEFAULTS, ...s }, 'C:/M4K/shaders', 'C:/M4K/shaders-custom'));
let p = props({});
ok(p['loop-file'] === 'no' && p.speed === 1 && p.volume === 100, 'defaults');
ok(p['glsl-shaders'].length === 0, 'NM4K off by default (v2.9.1 stutter fix)');
ok(props({ nm4k: 'fast' })['glsl-shaders'].length === 6, 'NM4K fast chain when enabled');
ok(props({ nm4k: 'off' })['glsl-shaders'].length === 0, 'NM4K off');
ok(props({ nm4k: 'hq' })['glsl-shaders'].some(x => x.includes('CNN_VL')), 'NM4K hq chain');
ok(props({ nm4k: 'off', customShaders: ['Anime4K_Upscale_CNN_x2_S.glsl'], userShaders: ['mine.glsl'] })['glsl-shaders'].length === 2, 'custom+user shaders');
ok(props({ crop: '2.35' }).vf.includes('iw/2.35'), 'crop 2.35');
ok(props({ crop: 'off' }).vf === '', 'crop off');
ok(Math.abs(props({ zoom: 2 })['video-zoom'] - 1) < 1e-9, 'zoom log2');
ok(props({ aspect: 'fill' }).panscan === 1, 'fill panscan');
ok(props({ aspect: 'stretch' }).keepaspect === 'no', 'stretch');
ok(props({ smooth: true }).interpolation === 'yes' && props({ smooth: true })['video-sync'] === 'display-resample', 'smooth');
ok(props({ ambient: true })['border-background'] === 'blur' && props({ ambient: false })['border-background'] === 'none', 'ambient');
ok(props({ hdrStyle: 'hable', hdrAutoBrightness: false, hdrPeak: 600 })['tone-mapping'] === 'hable' && props({ hdrAutoBrightness: false, hdrPeak: 600 })['target-peak'] === 600, 'hdr');
ok(props({ deband: 'strong' })['deband-iterations'] === 4 && props({ deband: 'off' }).deband === 'no', 'deband');
ok(props({ leveling: true, levelingStrength: 'strong' }).af.includes('dynaudnorm'), 'leveling');
ok(props({ soundPreset: 'bass' }).af.includes('equalizer=f=60'), 'bass preset');
ok(props({ surround: true }).af.includes('stereotools'), 'surround');
ok(props({ overdrive: true })['volume-max'] === 200, 'overdrive');
ok(props({ audioSync: 250 })['audio-delay'] === 0.25, 'audio sync');
ok(props({ subPreset: 'fansub' })['sub-ass-override'] === 'no', 'fansub untouched');
p = props({ subPreset: 'youtube', subBox: 75 });
ok(p['sub-ass-override'] === 'force' && p['sub-border-style'] === 'background-box' && p['sub-back-color'] === '#bf000000', 'youtube sub box');
ok(props({ loop: true })['loop-file'] === 'inf', 'loop');
ok(props({ sharpness: 'lanczos' }).scale === 'lanczos', 'sharpness');

// helpers
ok(shared.cleanTitle('[SubsPlease] Frieren - 12 (1080p) [ABCD].mkv') === 'Frieren - 12', 'clean title');
ok(shared.fmtTime(754) === '12:34' && shared.fmtTime(3725) === '1:02:05', 'fmt time');
ok(shared.hexA('#ffffff', 100) === '#ffffffff', 'hex alpha');
ok(shared.SUB_EXTS.includes('ass') && shared.SUB_EXTS.includes('srt') && shared.FONT_EXTS.includes('ttf') && shared.FONT_EXTS.includes('otf'), 'sub/font exts');
ok(Array.isArray(shared.DEFAULTS.customFonts) && typeof shared.DEFAULTS.externalSubs === 'object', 'custom font/sub defaults');
const fs = require('fs'), path = require('path');
const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
ok(!mainSrc.includes('--vf=crop'), 'thumbnail vf parse bug gone');
ok(mainSrc.includes('--vo-image-outdir=') && mainSrc.includes('storyboard'), 'storyboard thumbnail path');
ok(mainSrc.includes('sub-add') && mainSrc.includes('sub-fonts-dir'), 'external sub + font registration');
const win32Src = fs.readFileSync(path.join(__dirname, '..', 'src', 'win32.js'), 'utf8');
ok(win32Src.includes('CreateRoundRectRgn') && win32Src.includes('SetWindowRgn'), 'rounded video window clip');
let cp = props({ color:{brightness:10,contrast:-5,saturation:20,gamma:3,hue:-2,sharpness:40,temp:40,tint:50,black:20,white:10} });
ok(cp.brightness===10 && cp.contrast===-5 && cp.saturation===20 && cp.gamma===3 && cp.hue===-2, 'color props');
ok(Math.abs(cp.sharpen-2)<1e-9, 'sharpness maps to sharpen');
ok(cp.vf.includes('colortemperature=temperature=5500'), 'warm temp lowers kelvin');
ok(cp.vf.includes('colorbalance=gm=-0.150'), 'tint magenta');
ok(cp.vf.includes('lutyuv='), 'black/white levels via lutyuv');
ok(props({}).vf==='' && props({}).brightness===0, 'natural color = no vf');
ok(props({crop:'2.35'}).vf.startsWith('lavfi=[crop=w='), 'crop lavfi form');
// ---- v2.3 geometry: margin/DPI conversions + snap decisions ----
const geometry = require('../src/geometry');
const b = { x: 306, y: 133, width: 994, height: 579 }; // ~Rabby's v2.2 overlay DIP bounds
let r = geometry.desiredVideoRect(b, 1, 18, false);
ok(r.x === 324 && r.y === 151 && r.width === 958 && r.height === 543, 'geometry 100% inset');
r = geometry.desiredVideoRect(b, 1.25, 18, false);
ok(r.x === 406 && r.y === 189 && r.width === 1197 && r.height === 678, 'geometry 125% inset ' + JSON.stringify(r));
r = geometry.desiredVideoRect(b, 1.5, 18, false);
ok(r.x === 486 && r.y === 227 && r.width === 1437 && r.height === 815, 'geometry 150% inset ' + JSON.stringify(r));
r = geometry.desiredVideoRect(b, 1.25, 18, true);
ok(r.x === 383 && r.y === 166 && r.width === 1243 && r.height === 724, 'geometry square = exact overlay');
const want = { x: 406, y: 189, width: 1197, height: 678 };
ok(!geometry.needsSnap({ ...want }, want), 'snap: glued, no snap');
ok(!geometry.needsSnap({ ...want, width: want.width + 2 }, want), 'snap: 2px size jitter tolerated');
ok(geometry.needsSnap({ ...want, x: want.x - 197, y: want.y + 105 }, want), 'snap: v2.2 separation snaps');
ok(geometry.needsSnap({ ...want, x: want.x + 3 }, want), 'snap: 3px position offset snaps');
ok(geometry.needsSnap(null, want), 'snap: missing rect snaps');
const o = geometry.rectOffset({ ...want, x: want.x - 197, y: want.y + 105 }, want);
ok(o.dx === -197 && o.dy === 105, 'rectOffset signs');
const mainSrc2 = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
ok(!mainSrc2.includes('key === lastSyncKey'), 'v2.2 deadband cache gone');
// v2.9.3 simulated fast-resize sequence: host rect must equal overlay
// bounds minus 18px margin at EVERY step (grow+shrink, sf 1 and 1.25)
for (const sf of [1, 1.25]) {
  let host = null;
  for (const w of [800, 620, 1049, 700, 1360, 560, 1100]) {
    const ob = { x: 84, y: 7, width: w, height: Math.round(w * 0.5625) + 36 };
    host = geometry.desiredVideoRect(ob, sf, 0, false);
    const phys = geometry.dipRectToPhysical(ob, sf), m = 0;
    ok(host.x === phys.x + m && host.y === phys.y + m &&
       host.width === phys.width - 2 * m && host.height === phys.height - 2 * m,
       'resize seq glued sf=' + sf + ' w=' + w);
  }
}
ok(!mainSrc2.includes("on('will-resize'") && !mainSrc2.includes("on('will-move'"), 'no will-* pre-sync (v2.9.2 detach regression)');
ok(mainSrc2.includes('needsSnap(actual, want)') && mainSrc2.includes('getRect(hostHwnd)'), 'parented sync verifies actual host rect, no blind key cache');
const cssSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'styles.css'), 'utf8');
ok(!/#window-frame\{box-shadow:(?!inset|none)/.test(cssSrc), 'window frame shadow inset only, no square-clipped outer shadow');
ok(mainSrc2.includes('findWindowByPid') && mainSrc2.includes('needsSnap') && mainSrc2.includes('forceResync'), 'pid hwnd + self-healing snap');
ok(mainSrc2.includes('setIdlePriority') && mainSrc2.includes('thumbBusy'), 'storyboard idle priority + concurrency 1');
ok(win32Src.includes('GetWindowThreadProcessId') && win32Src.includes('IDLE_PRIORITY_CLASS') || win32Src.includes('0x00000040'), 'win32 pid + idle priority');
// ---- v2.3 episode parsing ----
let ep = shared.parseEpisode('The_Laid-Off_Cheat-Granting_Mage_Becomes_a_Secret_Boss_E05_1080p_HEVC.mkv');
ok(ep.chip === 'E05' && ep.title === 'The Laid-Off Cheat-Granting Mage Becomes a Secret Boss', 'parse E05 long name');
ep = shared.parseEpisode('Show.S02E07.720p.WEB-DL.mkv');
ok(ep.chip === 'S02E07' && ep.title === 'Show', 'parse S02E07');
ep = shared.parseEpisode('[SubsPlease] Frieren - 12 (1080p) [ABCD].mkv');
ok(ep.chip === 'E12' && ep.title === 'Frieren', 'parse - NN');
ep = shared.parseEpisode('Anime EP 9 [720p].mp4');
ok(ep.chip === 'E09', 'parse EP N');
ep = shared.parseEpisode('Movie 2024 1080p.mkv');
ok(ep.chip === null && ep.episode === null, 'year is not an episode');
ok(shared.isEpisodeVideo('a.mkv') && !shared.isEpisodeVideo('BM SCHOOL.mp3') &&
   !shared.isEpisodeVideo('clip.mpeg') && !shared.isEpisodeVideo('clip.mpg'), 'episode list video-only');
ok(shared.middleTruncate('abcdefghijklmnopqrstuvwxyz', 11) === 'abcdef…wxyz', 'middle truncate');

// ---- v2.4 FFI DLL bindings: the v2.3 separation root cause ----
// CreateRoundRectRgn is gdi32, not user32; one bad binding must never
// disable sync or the skin again.
ok(win32Src.includes("['gdi32.dll', 'CreateRoundRectRgn'"), 'CreateRoundRectRgn bound from gdi32');
ok(win32Src.includes("['gdi32.dll', 'DeleteObject'"), 'DeleteObject bound from gdi32');
ok(!win32Src.includes("['user32.dll', 'CreateRoundRectRgn'"), 'CreateRoundRectRgn NOT from user32');
for (const fn of ['FindWindowW','GetWindowRect','SetWindowPos','SetWindowRgn','GetWindowThreadProcessId','GetTopWindow'])
  ok(win32Src.includes("['user32.dll', '" + fn + "'"), fn + ' bound from user32');
for (const fn of ['OpenProcess','SetPriorityClass','CloseHandle'])
  ok(win32Src.includes("['kernel32.dll', '" + fn + "'"), fn + ' bound from kernel32');
ok(win32Src.includes('coreAvailable') && win32Src.includes('selfTest'), 'core-sync gate + FFI self-test exist');
ok(mainSrc2.includes('win32 FFI self-test') && mainSrc2.includes('coreAvailable()'), 'startup self-test log + fallback only on core sync loss');
// ---- v2.4 default player registry commands ----
const regCmds = shared.defaultPlayerRegCommands('D:\\M4K\\M4K.exe');
ok(regCmds.length === 5 + shared.DEFAULT_PLAYER_EXTS.length * 2 + 1, 'reg command count');
ok(regCmds.some(c => c.join(' ').includes('M4K.Video\\shell\\open\\command') && c.includes('"D:\\M4K\\M4K.exe" "%1"')), 'open command points at exe');
ok(regCmds.some(c => c.includes('HKCU\\Software\\RegisteredApplications') && c.includes('Software\\M4K\\Capabilities')), 'RegisteredApplications entry');
ok(regCmds.filter(c => c.some(a => a.endsWith('OpenWithProgids'))).length === shared.DEFAULT_PLAYER_EXTS.length, 'OpenWithProgids per extension');
ok(regCmds.every(c => c[0] === 'add' && c[1].startsWith('HKCU\\')), 'all HKCU adds, no admin');
const rmCmds = shared.removeDefaultPlayerRegCommands();
ok(rmCmds.length === 3 + shared.DEFAULT_PLAYER_EXTS.length && rmCmds.every(c => c[0] === 'delete'), 'remove commands');
ok(shared.parseRegProgId('    ProgId    REG_SZ    M4K.Video\r\n') === 'M4K.Video', 'parse ProgId');
ok(shared.parseRegProgId('ERROR: not found') === null, 'parse ProgId missing');
ok(mainSrc2.includes('ms-settings:defaultapps') && mainSrc2.includes('make-default-player'), 'in-app default player + Windows page');

// ---- v2.5 fullscreen / shadow / icon fixes (Rabby v2.4 screenshots) ----
// True fullscreen: full display rect, NO shadow margin inset.
let fr = geometry.fullscreenVideoRect({ x: 0, y: 0, width: 1920, height: 1080 }, 1);
ok(fr.x === 0 && fr.y === 0 && fr.width === 1920 && fr.height === 1080, 'fullscreen rect = full display, no margin');
fr = geometry.fullscreenVideoRect({ x: 0, y: 0, width: 1536, height: 864 }, 1.25);
ok(fr.width === 1920 && fr.height === 1080, 'fullscreen rect 125% scaling');
ok(mainSrc2.includes("setAlwaysOnTop(true, 'screen-saver')") && mainSrc2.includes('setBounds(disp.bounds)'),
  'manual true fullscreen covers taskbar');
ok(mainSrc2.includes('fullscreenVideoRect') && !mainSrc2.includes('overlay.setFullScreen(!overlay.isFullScreen())'),
  'fullscreen no longer relies on setFullScreen alone');
// Windowed aspect: 1360x800 window, 40px margin => 1280x720 video, no bars.
ok(Math.abs(geometry.overlayAspectForVideo(1920, 1080, 40, 1360) - 1360 / 800) < 1e-9, 'overlay aspect for 16:9 + margin');
ok(geometry.overlayAspectForVideo(0, 0, 40, 1360) === null, 'overlay aspect unknown video');
// Shadow: margin must exceed blur+offset or it clips square.
const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'styles.css'), 'utf8');
{ const sp = Object.fromEntries(shared.settingsToProps({ ...shared.DEFAULTS, subColor:'#ffe600', subOutlineColor:'#112233', subBoxColor:'#445566', subBox:60 }));
  ok(sp['sub-color'].includes('ffe600') && sp['sub-border-color'].includes('112233') && sp['sub-back-color'].includes('445566'), 'subtitle custom colors -> mpv props ' + JSON.stringify([sp['sub-color'],sp['sub-border-color'],sp['sub-back-color']])); }
ok(css.includes('--m:0px') && mainSrc2.includes('SHADOW_MARGIN = 0'), 'v2.9.4 zero margin identical bounds both layers');
ok(mainSrc2.includes('hasShadow: true'), 'native DWM shadow on');
{ const hostCpp = fs.readFileSync(path.join(__dirname,'..','native','m4k-parent.cpp'),'utf8'); ok(hostCpp.includes('WM_SIZE') && hostCpp.includes('GW_CHILD') && hostCpp.includes('GW_HWNDNEXT') && hostCpp.includes('DwmExtendFrameIntoClientArea'), 'host WM_SIZE native child glue + DWM shadow'); }
ok(css.includes('#window-frame{box-shadow:inset'), 'frame shadow inset only (outer clipped square at window edge)');
ok(!css.includes('0 14px 42px'), 'old clipped shadow gone');
// Icon: BMP small entries + PNG large, metadata fixed in package.js.
const ico = fs.readFileSync(path.join(__dirname, '..', 'assets', 'icon', 'm4k.ico'));
const icoCount = ico.readUInt16LE(4);
ok(icoCount === 11, 'ico has 11 entries (exact DPI sizes, no Windows scaling)');
const icoSizes = [];
for (let i = 0; i < icoCount; i++) {
  const o = 6 + i * 16, size = ico[o] || 256, off = ico.readUInt32LE(o + 12);
  icoSizes.push(size);
  const isPng = ico[off] === 0x89 && ico[off + 1] === 0x50;
  const isBmp = ico.readUInt32LE(off) === 40;
  ok(size >= 128 ? isPng : isBmp, 'ico ' + size + 'px is ' + (size >= 128 ? 'PNG' : 'BMP'));
}
ok(icoSizes.join(',') === '16,20,24,30,32,36,40,48,64,128,256',
  'ico sizes incl taskbar 24/30/36/48 for 100/125/150/200% scaling');
ok(mainSrc2.includes("'assets', 'icon', 'm4k.ico'"),
  'window/taskbar icon is multi-size ICO, not scaled 256 PNG');
const pkgSrc = fs.readFileSync(path.join(__dirname, '..', 'package.js'), 'utf8');
ok(pkgSrc.includes("CompanyName: 'M4K'") && pkgSrc.includes("FileDescription: 'M4K Player'"), 'exe metadata M4K, not GitHub');
ok(pkgSrc.includes('groups.length !== 1'), 'package verifies single icon group');

ok(css.includes('.logo-img{width:calc(80px*var(--u,1))') && css.includes('.logo{font-size:calc(38px*var(--u,1))'),
  'welcome logo/wordmark small + responsive');
ok(css.includes('.welcome-sub{font-size:13px') && css.includes('@media (max-height:540px)'),
  'welcome subtitle 13px + small-window compact mode');
// ---- v2.6 black top band: window refits to video aspect, no letterbox ----
let fit = geometry.fitBoundsToVideo({ x: 314, y: 88, width: 1285, height: 867 },
  1920, 1080, 40, { x: 0, y: 0, width: 1920, height: 1040 });
ok(fit.width === 1285 && fit.height === 758, 'fit 1285-wide window to 16:9 video + margin ' + JSON.stringify(fit));
ok(geometry.aspectMismatch(fit, 1920, 1080, 40) < 0.01, 'fitted window has no letterbox mismatch');
ok(geometry.aspectMismatch({ x: 314, y: 88, width: 1285, height: 867 }, 1920, 1080, 40) > 0.1,
  'Rabby v2.5 window aspect mismatch detected (black band)');
fit = geometry.fitBoundsToVideo({ x: 100, y: 50, width: 1360, height: 800 },
  1920, 1080, 40, { x: 0, y: 0, width: 1920, height: 1040 });
ok(fit.width === 1360 && fit.height === 800, 'already-fitted default window unchanged');
fit = geometry.fitBoundsToVideo({ x: 0, y: 0, width: 1800, height: 900 },
  640, 480, 40, { x: 0, y: 0, width: 1920, height: 1040 });
ok(fit.height <= 1040 && fit.width <= 1920 &&
   geometry.aspectMismatch(fit, 640, 480, 40) < 0.01, 'fit clamps inside work area');
ok(geometry.fitBoundsToVideo({ x: 0, y: 0, width: 1000, height: 600 }, 0, 0, 40, null) === null,
  'fit unknown video = null');
ok(mainSrc2.includes('fitWindowToVideoAspect') && mainSrc2.includes("scheduleAspectFit('file-loaded')"),
  'aspect refit on file load');
const appSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'app.js'), 'utf8');
ok(appSrc.includes('state.path && state.__loaded') && appSrc.includes("state.__loaded = true"),
  'welcome/loading cover until first frame loaded');
// ---- v2.6 fullscreen controls: z-order enforced every sync ----
ok(win32Src.includes('function isAbove') && win32Src.includes('function insertBelow') &&
   win32Src.includes('HWND_TOPMOST'), 'win32 z-order helpers exist');
ok(mainSrc2.includes('enforceZOrder(); // every sync tick'), 'z-order enforced every sync, not only on snap');
ok(mainSrc2.includes('win32.isAbove(oh, mpvHwnd) === false') &&
   mainSrc2.includes('win32.insertBelow(mpvHwnd, oh)'), 'mpv reinserted below overlay when above');
ok(mainSrc2.includes('overlay.setIgnoreMouseEvents(false)') &&
   !mainSrc2.includes('setIgnoreMouseEvents(true') && !mainSrc2.includes('forward: true'),
  'v2.9 click-through removed entirely, mouse never ignored');
ok(appSrc.includes("classList.toggle('fullscreen'") && !appSrc.includes('api.setIgnoreMouse(true)') && !appSrc.includes('lastIgnore') &&
   appSrc.includes("addEventListener('pointermove', showControls)"),
  'renderer: fullscreen class, un-ignore, pointermove shows controls');
ok(css.includes('body.fullscreen{--m:0px;--win-r:0px}') &&
   css.includes('linear-gradient(180deg,rgba(0,0,0,.52)'),
  'fullscreen square + softer top gradient (no black strip)');

// ---- v2.6 single-parent structure: video child + owned overlay ----
ok(win32Src.includes('function makeChildWindow') && win32Src.includes('SetParent') &&
   win32Src.includes('getParent(hwnd) === parent'),
  'makeChildWindow reparents and proves via GetParent readback');
ok(win32Src.includes('function setOwner') && win32Src.includes('GWLP_HWNDPARENT') &&
   win32Src.includes('getOwner(hwnd) === owner'),
  'setOwner proves ownership via GW_OWNER readback');
ok(mainSrc2.includes('SINGLE-PARENT proven') && mainSrc2.includes('win32.makeChildWindow(mpvHwnd, hostHwnd)'),
  'adopt reparents mpv into host and logs proof');
ok(mainSrc2.includes('startHost(() => { startMpv(initialFile, 0)') &&
   mainSrc2.includes('win32.setOwner(overlayHwnd(), hostHwnd)'),
  'host starts first, overlay owned by host');
ok(mainSrc2.includes('win32.show(hostHwnd, videoReady)') &&
   mainSrc2.includes('videoReady = true') && mainSrc2.includes('--window-dragging=no'),
  'host hidden until first frame; video undraggable');
ok(mainSrc2.includes('two-window fallback') && mainSrc2.includes('parent lost, re-adopting'),
  'fallback + reparent recovery paths exist');
const parentCpp = fs.readFileSync(path.join(__dirname, '..', 'native', 'm4k-parent.cpp'), 'utf8');
ok(parentCpp.includes('WS_CLIPCHILDREN') && parentCpp.includes('HTTRANSPARENT') &&
   parentCpp.includes('HWND %llu'), 'parent host: clip-children, mouse-transparent, reports HWND');
ok(fs.existsSync(path.join(__dirname, '..', 'resources', 'host', 'm4k-parent.exe')),
  'compiled m4k-parent.exe present for packaging');
const pkgBuildSrc = fs.readFileSync(path.join(__dirname, '..', 'package.js'), 'utf8');
ok(pkgBuildSrc.includes("'resources/host'"), 'package.js ships resources/host');
// ---- v2.6 embedded host: app.asar bytes -> userData/host extraction ----
{
  const { ensureHostExe, sha256 } = require('../src/host-extract');
  const hostBytes = Buffer.from('MZ-fake-host-bytes-v2.6');
  const mockFs = (files, opts = {}) => {
    const store = new Map(Object.entries(files));
    const calls = [];
    return {
      store, calls,
      existsSync: (p) => store.has(p),
      readFileSync: (p) => { if (!store.has(p)) throw new Error('ENOENT ' + p); return store.get(p); },
      mkdirSync: (p) => { calls.push(['mkdir', p]); },
      writeFileSync: (p, b) => { calls.push(['write', p]); store.set(p, Buffer.from(b)); },
      renameSync: (a, b) => {
        calls.push(['rename', a, b]);
        if (opts.renameFails) throw new Error('EPERM locked');
        store.set(b, store.get(a)); store.delete(a);
      },
      unlinkSync: (p) => { store.delete(p); }
    };
  };
  const EMB = '/app.asar/assets/host/m4k-parent.exe';
  const EXT = '/res/host/m4k-parent.exe';
  const UD = '/userData';
  const TARGET = path.join(UD, 'host', 'm4k-parent.exe');
  // fresh extract: tmp write then atomic rename, hash verified
  let f = mockFs({ [EMB]: hostBytes });
  let r = ensureHostExe({ embeddedPath: EMB, externalPath: EXT, userDataDir: UD, fsImpl: f });
  ok(r.path === TARGET && r.source === 'extracted' && r.sha256 === sha256(hostBytes),
    'host extracted from asar to userData/host');
  ok(f.store.get(TARGET).equals(hostBytes) && ![...f.store.keys()].some(k => k.includes('.tmp-')),
    'extracted bytes identical, no tmp left');
  ok(f.calls.some(c => c[0] === 'write' && c[1].includes('.tmp-')) &&
     f.calls.some(c => c[0] === 'rename' && c[2] === TARGET),
    'atomic tmp+rename write');
  // cached identical copy: no rewrite
  f = mockFs({ [EMB]: hostBytes, [TARGET]: hostBytes });
  r = ensureHostExe({ embeddedPath: EMB, externalPath: EXT, userDataDir: UD, fsImpl: f });
  ok(r.source === 'extracted-cached' && !f.calls.some(c => c[0] === 'write'),
    'hash match = cached, no rewrite');
  // stale copy: re-extracted over
  f = mockFs({ [EMB]: hostBytes, [TARGET]: Buffer.from('old-host') });
  r = ensureHostExe({ embeddedPath: EMB, externalPath: EXT, userDataDir: UD, fsImpl: f });
  ok(r.source === 'extracted' && f.store.get(TARGET).equals(hostBytes),
    'stale host replaced by embedded bytes');
  // locked target (running old host): keep existing, do not fail
  f = mockFs({ [EMB]: hostBytes, [TARGET]: Buffer.from('old-host') }, { renameFails: true });
  r = ensureHostExe({ embeddedPath: EMB, externalPath: EXT, userDataDir: UD, fsImpl: f });
  ok(r.source === 'extracted-stale' && r.path === TARGET,
    'locked target keeps existing host');
  // embedded missing: external fallback; both missing: null
  f = mockFs({ [EXT]: hostBytes });
  r = ensureHostExe({ embeddedPath: EMB, externalPath: EXT, userDataDir: UD, fsImpl: f });
  ok(r.source === 'external' && r.path === EXT, 'external resources/host fallback');
  f = mockFs({});
  ok(ensureHostExe({ embeddedPath: EMB, externalPath: EXT, userDataDir: UD, fsImpl: f }) === null,
    'no host anywhere = null (two-window fallback)');
  ok(mainSrc2.includes("ensureHostExe") && mainSrc2.includes("'assets', 'host', 'm4k-parent.exe'") &&
     mainSrc2.includes("app.getPath('userData')"),
    'main resolves embedded host -> userData extraction');
  ok(pkgBuildSrc.includes("'assets', 'host', 'm4k-parent.exe'") &&
     pkgBuildSrc.includes('embedded host verified inside app.asar'),
    'package.js embeds + verifies host inside asar');
  ok(fs.existsSync(path.join(__dirname, '..', 'assets', 'host', 'm4k-parent.exe')),
    'assets/host/m4k-parent.exe present for asar embedding');
}

// ---- v2.7: per-tab Reset All + resize coalescing wiring ----
{
  const dirty = { ...shared.DEFAULTS, theme:'neon-oled', uiTheme:'light', loop:true,
    aspect:'fill', zoom:2, color:{...shared.DEFAULTS.color, saturation:50},
    leveling:true, soundPreset:'bass', audioSync:500, nm4k:'hq',
    customShaders:['x.glsl'], volume:55, recent:['a.mkv'] };
  let r = shared.resetTabSettings(dirty, 'general');
  ok(r.theme==='standard' && r.uiTheme==='oled' && r.loop===false, 'reset general: own keys default');
  ok(r.aspect==='fill' && r.leveling===true && r.nm4k==='hq', 'reset general: other tabs untouched');
  r = shared.resetTabSettings(dirty, 'video');
  ok(r.aspect==='fit' && r.zoom===1 && r.color.saturation===0 && r.theme==='neon-oled', 'reset video only');
  r = shared.resetTabSettings(dirty, 'audio');
  ok(r.leveling===false && r.soundPreset==='flat' && r.audioSync===0 && r.nm4k==='hq', 'reset audio only');
  r = shared.resetTabSettings(dirty, 'filters');
  ok(r.nm4k==='off' && r.customShaders.length===0 && r.volume===55 && r.recent[0]==='a.mkv',
    'reset filters only, volume/recent preserved');
  r.customShaders.push('y.glsl');
  ok(shared.DEFAULTS.customShaders.length===0, 'reset deep-copies arrays (defaults not mutated)');
  const appSrc = fs.readFileSync(path.join(__dirname,'..','src','renderer','app.js'),'utf8');
  ok(appSrc.includes('closeContextMenu(); closeContextMenu')===false &&
     appSrc.includes('function openSettings(tab) { closeStreamDialog(); closePanel(); closeContextMenu();'),
    'openSettings closes panel + context menu');
  ok(appSrc.includes("reset-all-' + tab") && appSrc.includes('Tap again to reset'),
    'reset-all button per tab with inline confirmation');
  ok(appSrc.includes("startDrag(el.dataset.edge, e)") && appSrc.includes("startDrag('caption', e)") &&
     appSrc.includes('api.dragStart(kind, session)') && appSrc.includes('api.dragTotal') &&
     !appSrc.includes('nativeDrag'),
    'drag/resize: JS total-travel only, same session, no native modal');
  const mainSrc3 = fs.readFileSync(path.join(__dirname,'..','src','main.js'),'utf8');
  ok(mainSrc3.includes('function scheduleSync') && mainSrc3.includes('drag-settle') &&
     mainSrc3.includes('lastParentedKey'),
    'main sync coalesced, region settles after drag, redundant rects skipped');
}
// ---- v2.8 drag/resize: JS total-travel only, never block main thread ----
// Blocking SendMessage modal loop killed the app during drag on Rabby's
// PC (log ended at 'native drag start', 3x). Guard against regression:
// no SendMessage/SYSCOMMAND/NCLBUTTONDOWN/nativeDrag anywhere in src.
{
  const st={x:100,y:80,width:1000,height:600};
  const mv=shared.applyDragTotal(st,'caption',-30,45);
  ok(mv.x===70&&mv.y===125&&mv.width===1000, 'JS drag move = start+total');
  const rz=shared.applyDragTotal(st,'nw',100,50);
  ok(rz.width===900&&rz.height===550&&rz.x===200&&rz.y===130, 'JS nw resize anchors opposite corner');
  const mn=shared.applyDragTotal(st,'se',-5000,-5000);
  ok(mn.width===560&&mn.height===380, 'JS resize min size');
  const mainSrc = fs.readFileSync(path.join(__dirname,'..','src','main.js'),'utf8');
  const winSrc = fs.readFileSync(path.join(__dirname,'..','src','win32.js'),'utf8');
  const preloadSrc = fs.readFileSync(path.join(__dirname,'..','src','preload.js'),'utf8');
  const codeOnly = (s) => s.split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
  ok(!/SendMessageW|WM_SYSCOMMAND|WM_NCLBUTTONDOWN|nativeDrag|window-native-drag/.test(
       codeOnly(mainSrc) + codeOnly(winSrc) + codeOnly(preloadSrc)),
    'no blocking native modal drag anywhere in main/win32/preload');
  ok(mainSrc.includes("'window-drag-start'") && mainSrc.includes("'window-drag-total'") &&
     mainSrc.includes('drag start (JS total-travel, non-blocking)') &&
     mainSrc.includes("'drag end'") && mainSrc.includes('setAspectRatio'),
    'main: non-blocking drag-start/total IPC + start/end log + aspect lock');
  ok(mainSrc.includes("'before-quit'") && mainSrc.includes("'will-quit'") &&
     mainSrc.includes("'window-all-closed'") && mainSrc.includes('render-process-gone') &&
     mainSrc.includes('child-process-gone') && mainSrc.includes('uncaughtException') &&
     mainSrc.includes('parent host exited') && mainSrc.includes('mpv exited'),
    'main: quit/crash/host-exit logging so death cause is in the log');
  const appSrc = fs.readFileSync(path.join(__dirname,'..','src','renderer','app.js'),'utf8');
  ok(!appSrc.includes('const edge = 22') && !appSrc.includes('setIgnoreMouse(true)'),
    'v2.9 no click-through toggling in renderer');
  ok(appSrc.includes("window.addEventListener('pointerup', up, true)") &&
     appSrc.includes("window.addEventListener('pointercancel', up, true)") &&
     appSrc.includes("window.addEventListener('mouseup', up, true)") &&
     appSrc.includes("window.addEventListener('blur', up)") &&
     appSrc.includes('lostpointercapture') && appSrc.includes('setPointerCapture'),
    'drag end guaranteed: window pointerup/cancel/mouseup/blur/lostcapture');
  const cssSrc = fs.readFileSync(path.join(__dirname,'..','src','renderer','styles.css'),'utf8');
  ok(cssSrc.includes('.resize-handle{background:transparent!important') &&
     cssSrc.includes('.resize-handle[data-edge=se]{bottom:0;right:0}') &&
     cssSrc.includes('body.no-file #topbar,body.no-file #bottom,body.no-file #welcome{pointer-events:auto}') &&
     appSrc.includes('S.canAutoHideControls({ hasFile: !!state.path, paused: !!state.pause'),
    'v2.9 handles at outer edge 44px, welcome controls live, no auto-hide without file');
  ok(winSrc.includes('ensureInputTransparent') && winSrc.includes('WS_EX_TRANSPARENT | WS_EX_NOACTIVATE'),
    'win32 ensureInputTransparent with readback verify');
  ok(mainSrc.includes('assertInputTransparency') && mainSrc.includes('overlay above host') &&
     mainSrc.includes('endDragSession') && mainSrc.includes("'watchdog'"),
    'main: periodic input/z-order reassert, drag end watchdog/blur/supersede');
  const hostSrc = fs.readFileSync(path.join(__dirname,'..','native','m4k-parent.cpp'),'utf8');
  ok(hostSrc.includes('WS_EX_TRANSPARENT') && hostSrc.includes('HTTRANSPARENT'),
    'host window mouse-transparent, never intercepts drag points');
}

// ---- Open Stream URL + one combined File Info & Stats ----
{
  ok(shared.normalizeStreamUrl(' https://example.com/live.m3u8?token=1 ') === 'https://example.com/live.m3u8?token=1',
    'stream URL: https HLS accepted and trimmed');
  ok(shared.normalizeStreamUrl('example.com/anime/live.m3u8') === 'https://example.com/anime/live.m3u8',
    'stream URL: bare domain gets https');
  ok(shared.normalizeStreamUrl('rtsp://camera.example/live') === 'rtsp://camera.example/live',
    'stream URL: rtsp accepted');
  ok(shared.normalizeStreamUrl('javascript:alert(1)') === null &&
     shared.normalizeStreamUrl('file:///D:/Anime/a.mkv') === null &&
     shared.normalizeStreamUrl('D:\\Anime\\a.mkv') === null &&
     shared.normalizeStreamUrl('not a url') === null,
    'stream URL: unsafe/local/invalid input rejected');
  ok(shared.isStreamUrl('https://example.com/live.m3u8') && !shared.isStreamUrl('D:/Anime/a.mkv'),
    'stream URL detection separates streams from local files');
  ok(shared.recentLabel('https://cdn.example.com/Anime_E05_1080p.m3u8?token=1') === 'Anime E05' &&
     shared.recentLabel('https://www.youtube.com/watch?v=abc') === 'youtube.com',
    'stream recent labels are clean');
  ok(JSON.stringify(shared.addRecent(['old.mkv','https://example.com/live.m3u8'],
       'https://example.com/live.m3u8')) === JSON.stringify(['https://example.com/live.m3u8','old.mkv']),
    'recents: stream deduped and moved to front');
  const appSrc = fs.readFileSync(path.join(__dirname,'..','src','renderer','app.js'),'utf8');
  const htmlSrc = fs.readFileSync(path.join(__dirname,'..','src','renderer','index.html'),'utf8');
  const mainSrc = fs.readFileSync(path.join(__dirname,'..','src','main.js'),'utf8');
  ok((appSrc.match(/File Info & Stats/g) || []).length >= 3 &&
     !appSrc.includes("'File Info'") && !appSrc.includes('Show Stats Overlay'),
    'one combined File Info & Stats item; duplicate labels removed everywhere');
  ok(appSrc.includes("menuItem('smart_display', 'Open Stream URL…'") &&
     appSrc.includes("$('welcome-stream').onclick = openStreamDialog") &&
     appSrc.includes('openStream: () => openStreamDialog()') && shared.DEFAULT_SHORTCUTS.openStream.join(',') === 'ctrl+o,ctrl+n' &&
     htmlSrc.includes('id="stream-url"') && htmlSrc.includes('id="welcome-stream"'),
    'Open Stream URL in context/more, welcome, and keyboard shortcut');
  ok(appSrc.includes('api.clipboard(state.path)') &&
     appSrc.includes("S.isStreamUrl(state.path) ? 'Stream URL copied'"),
    'Copy Stream URL copies the exact current stream/file source');
  ok(mainSrc.includes('settings.recent = shared.addRecent(settings.recent, item, 12)') &&
     !mainSrc.includes('if (/^https?:/i.test(f)) return;') &&
     mainSrc.includes("ipc.command('loadfile', target, 'replace')"),
    'main: streams play via mpv loadfile and are saved to recents');
  ok(OBSERVE.includes('file-format') && OBSERVE.includes('audio-params') && OBSERVE.includes('cache-speed'),
    'combined info overlay observes format/audio/cache properties');
}


// ---- Settings Shortcuts: registry matches handler, customizable ----
{
  ok(shared.SHORTCUT_ACTIONS.length === 29, 'shortcut registry lists 29 real actions');
  const defaults = Object.values(shared.DEFAULT_SHORTCUTS).flat();
  ok(new Set(defaults).size === defaults.length, 'default shortcuts have no conflicts');
  ok(shared.shortcutFromEvent({key:'O',ctrlKey:true}) === 'ctrl+o' &&
     shared.shortcutFromEvent({key:'o',metaKey:true}) === 'ctrl+o' &&
     shared.shortcutFromEvent({key:' ',shiftKey:false}) === 'space' &&
     shared.shortcutFromEvent({key:'Control',ctrlKey:true}) === null,
    'shortcut capture canonicalizes combos and ignores pure modifiers');
  ok(shared.formatShortcut('ctrl+shift+arrowleft') === 'Ctrl+Shift+←' &&
     shared.formatShortcut('escape') === 'Esc',
    'shortcut labels are human-readable');
  const custom = shared.normalizeShortcuts({togglePlay:['t'],mute:[],bogus:['q']});
  ok(custom.togglePlay[0] === 't' && custom.mute.length === 0 &&
     custom.fullscreen[0] === 'f' && !('bogus' in custom),
    'shortcut normalize keeps custom/cleared, fills missing defaults, drops unknown');
  ok(shared.findShortcutConflict(custom,'f','togglePlay').id === 'fullscreen' &&
     shared.findShortcutConflict(custom,'t','togglePlay') === null,
    'shortcut conflict detection names the owning action');
  const dirty = {...shared.DEFAULTS, shortcuts:{...shared.DEFAULT_SHORTCUTS,togglePlay:['t']}};
  const reset = shared.resetTabSettings(dirty,'general');
  ok(reset.shortcuts.togglePlay[0] === 'space' && dirty.shortcuts.togglePlay[0] === 't',
    'General Reset All restores shortcuts without mutating current settings');
  const appSrc = fs.readFileSync(path.join(__dirname,'..','src','renderer','app.js'),'utf8');
  ok(shared.SHORTCUT_ACTIONS.every(a => appSrc.includes(a.id + ':') || a.id.startsWith('seekPercent')) &&
     appSrc.includes("SHORTCUT_HANDLERS['seekPercent' + i]") &&
     appSrc.includes('S.SHORTCUT_ACTIONS.find(a => shortcuts[a.id].includes(binding))'),
    'every listed shortcut has a real handler; handler dispatches from registry');
  ok(appSrc.includes("head.id = 'shortcuts-head'") &&
     appSrc.includes('startShortcutCapture') && appSrc.includes('findShortcutConflict') &&
     appSrc.includes("resetAll.id = 'reset-all-shortcuts'"),
    'Settings Shortcuts collapsible with capture, conflict detection, reset all');
}


// ---- Resume / Continue / auto-next / remembered skip / queue / subs search ----
{
  ok(shared.resumeEntry('a.mkv',754,1420,'A',5).pos === 754 &&
     shared.resumeEntry('a.mkv',5,1420,'A') === null &&
     shared.resumeEntry('a.mkv',1400,1420,'A') === null,
    'resume entry only for meaningful unfinished progress');
  const cont = shared.continueItems({resume:{
    old:{path:'old.mkv',pos:100,dur:1000,updated:1},
    newer:{path:'new.mkv',pos:500,dur:1000,updated:2},
    done:{path:'done.mkv',pos:990,dur:1000,updated:3}}});
  ok(cont.length === 2 && cont[0].path === 'new.mkv' && cont[0].progress === 0.5 && cont[0].remaining === 500,
    'Continue Watching sorted, finished excluded, progress/remaining computed');
  ok(shared.seriesKey('D:/Anime/Frieren/Frieren - 11.mkv') ===
     shared.seriesKey('D:/Anime/Frieren/Frieren - 12.mkv'),
    'series key matches across episodes');
  ok(shared.chapterSkipType('Opening') === 'opening' &&
     shared.chapterSkipType('Ending Credits') === 'ending' &&
     shared.chapterSkipType('Episode') === null,
    'chapter skip type detection');
  ok(JSON.stringify(shared.sortQueue(['E10.mkv','E2.mkv','E2.mkv','E1.mkv'])) ===
     JSON.stringify(['E1.mkv','E2.mkv','E10.mkv']),
    'folder queue natural-sorted and deduped');
  const sq = shared.subtitleSearchQuery('D:/Anime/Show S02E07 1080p.mkv');
  ok(sq.query === 'Show' && sq.season === 2 && sq.episode === 7,
    'subtitle search query parsed from episode name');
  ok(shared.DEFAULTS.resumePlayback === true && shared.DEFAULTS.autoSkipRemembered === true &&
     shared.DEFAULTS.playback && shared.DEFAULTS.volume === 100,
    'resume/auto-skip defaults on; volume/mute/speed settings persisted in defaults');
  const appSrc = fs.readFileSync(path.join(__dirname,'..','src','renderer','app.js'),'utf8');
  const mainSrc = fs.readFileSync(path.join(__dirname,'..','src','main.js'),'utf8');
  ok(appSrc.includes('renderContinue()') && appSrc.includes("toast('Resumed at '") &&
     appSrc.includes('updateAutoNextCountdown') && appSrc.includes('autoSkipRemembered') &&
     appSrc.includes('queueDrop(paths)') && appSrc.includes('fillSubSearch') &&
     appSrc.includes('galleryPanel') && appSrc.includes("shot && shot.thumb"),
    'renderer: continue/resume/countdown/skip/folder-queue/sub-search/gallery/toast-thumb wired');
  ok(mainSrc.includes('function queueDrop(paths)') && mainSrc.includes('scanDroppedVideos') &&
     mainSrc.includes('async function searchSubtitles') && mainSrc.includes("error: 'no-key'") &&
     mainSrc.includes('function listScreenshots()') && mainSrc.includes('continueThumb'),
    'main: folder queue, OpenSubtitles graceful no-key, screenshot gallery, continue thumbs');
  ok(!mainSrc.includes("settings.autoNext && !settings.loop) playSibling(1)"),
    'auto-next no longer instant in main; renderer countdown owns it');
}

{ const mainSrc = fs.readFileSync(path.join(__dirname,'..','src','main.js'),'utf8');
  ok(!mainSrc.includes("typeof session !== 'string'"), 'drag session numeric accepted (v2.9 dead-drag regression)');
  ok(mainSrc.includes('thickFrame: true'), 'native thick-frame resize path'); }

// v2.9.2 shortcut audit: every registry action has handler; typing guard
{ const S2=require('../src/shared'); const app=require('fs').readFileSync(require('path').join(__dirname,'..','src','renderer','app.js'),'utf8');
  for(const a of S2.SHORTCUT_ACTIONS){ const id=a.id.replace(/\d+$/,'');
    ok(app.includes(id+':')||app.includes("'seekPercent'"), 'shortcut handler '+a.id); }
  ok(!S2.isTypingTarget({tagName:'INPUT',type:'range'}),'range focus allows shortcuts');
  ok(S2.isTypingTarget({tagName:'INPUT',type:'text'}),'text focus blocks shortcuts');
  ok(!S2.isTypingTarget({tagName:'BUTTON'}),'button focus allows shortcuts'); }


// =====================================================================================
// v3.0.2 additions. Helper: pull a real function/const out of a source file and run it against stubs,
// so these test the shipped code, not a copy of it.
// =====================================================================================
const vm = require('vm');
const srcOf = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');
function extractBlock(src, startMarker, endMarker) { // text from startMarker up to (not incl.) endMarker
  const a = src.indexOf(startMarker); assert.ok(a >= 0, 'marker not found: ' + startMarker);
  const b = endMarker ? src.indexOf(endMarker, a) : src.length; assert.ok(b > a, 'end marker not found: ' + endMarker);
  return src.slice(a, b);
}
const mainSrc3 = srcOf('src', 'main.js'), appSrc3 = srcOf('src', 'renderer', 'app.js');

// ---- crop: every source/target combination, incl. sources WIDER than the target (the 3.0.1 known bug) ----
{
  const evalCrop = (vf, iw, ih) => { // evaluate the crop w/h expressions exactly as FFmpeg would
    const m = /^lavfi=\[crop=w=(.+):h=(.+)\]$/.exec(vf); assert.ok(m, 'crop vf shape: ' + vf);
    const ev = (e) => Function('iw', 'ih', 'abs', 'return ' + e)(iw, ih, Math.abs);
    return { w: Math.floor(ev(m[1]) / 2) * 2, h: Math.floor(ev(m[2]) / 2) * 2 }; // crop rounds down to even
  };
  for (const [iw, ih] of [[1920, 1080], [1920, 804], [1280, 960], [1920, 800], [2560, 1080], [3840, 1600]])
    for (const r of ['1.85', '2.00', '2.35', '2.39']) {
      const vf = props({ crop: r }).vf, c = evalCrop(vf, iw, ih);
      ok(c.w <= iw && c.h <= ih && c.w > 0 && c.h > 0, `crop ${iw}x${ih} -> ${r} fits inside source (${c.w}x${c.h})`);
      ok(Math.abs(c.w / c.h - parseFloat(r)) / parseFloat(r) < 0.01, `crop ${iw}x${ih} -> ${r} reaches the ratio (${(c.w / c.h).toFixed(3)})`);
      ok(!vf.slice(vf.indexOf('[')).includes(','), 'crop expression has no commas (mpv vf parser): ' + r);
    }
  ok(shared.cropFilter(0) === '' && shared.cropFilter(NaN) === '', 'cropFilter rejects invalid ratios');
  ok(props({ crop: 'auto' }).vf === '' && props({ crop: 'off' }).vf === '', 'auto/off add no static crop');
}

// ---- surround: only options FFmpeg's stereotools actually has (list from `ffmpeg -h filter=stereotools`, FFmpeg 6.1) ----
{
  const known = new Set(['level_in','level_out','balance_in','balance_out','softclip','mutel','muter','phasel','phaser','mode',
    'slev','sbal','mlev','mpan','base','delay','sclevel','phase','bmode_in','bmode_out']);
  const af = props({ surround: true }).af;
  const m = /stereotools=([^\]]+)\]/.exec(af); ok(m, 'surround uses stereotools');
  const keys = m[1].split(':').map(x => x.split('=')[0]);
  ok(keys.length > 0 && keys.every(k => known.has(k)), 'surround options all exist in stereotools: ' + keys.join(','));
  ok(!af.includes('bal_in') && !af.includes('lr>ms'), 'surround no longer uses bal_in (invalid) or lr>ms (M/S encode)');
  ok(Number(/slev=([\d.]+)/.exec(af)[1]) > 1, 'surround widens (side level > 1)');
}

// ---- 3.0.1 regression: stream URL labels and episode-number names ----
ok(shared.recentLabel('https://cdn.example.com/Anime_E05_1080p.m3u8?token=1') === 'Anime E05', 'stream label drops .m3u8');
ok(shared.cleanTitle('Show.E05.mkv') === 'Show E05' && shared.cleanTitle('Show.E05') === 'Show E05', 'Show.E05 keeps its episode number');
ok(shared.cleanTitle('stream.mpd') === 'stream', 'manifest extension stripped');

// ---- skip target: ending/preview as LAST chapter (known issue 1) ----
{
  const chs = [{ title: 'Episode', time: 0 }, { title: 'Ending', time: 1300 }];
  ok(shared.skipTarget(chs, 1, 1420, 'ending') === 1420, 'last-chapter ending skips to end of file');
  ok(shared.skipTarget(chs, 0, 1420, 'opening') === 1300, 'normal chapter skips to next chapter start');
  ok(shared.skipTarget(chs, 1, 1420, 'opening') === null, 'last-chapter opening has no target');
  ok(shared.skipTarget(chs, 1, 1301, 'ending') === null, 'ending with <1s left: no button');
  ok(shared.skipTarget(chs, 5, 1420, 'ending') === null && shared.skipTarget([], 0, 100, 'ending') === null && shared.skipTarget(null, 0, 100, 'ending') === null, 'bad chapter index / empty list');
  ok(shared.skipTarget([{ title: 'Ending', time: 100 }, { title: 'x', time: 50 }], 0, 1000, 'ending') === 1000, 'out-of-order next chapter ignored');
  ok(appSrc3.includes('S.skipTarget(chs, state.chapter, dur, skipType)') && !appSrc3.includes('skillLabel && chs[state.chapter + 1]') &&
     !/skipLabel && chs\[state\.chapter \+ 1\]/.test(appSrc3), 'renderer uses skipTarget, not the next-chapter-only condition');
}

// ---- controls auto-hide (known issue 2) ----
{
  const base = { hasFile: true, paused: false, panelOpen: false, settingsOpen: false, streamOpen: false, menuOpen: false };
  ok(shared.canAutoHideControls(base), 'plain playback: controls may hide');
  ok(shared.canAutoHideControls({ ...base, skipPillVisible: true, statsVisible: true }), 'skip pill / stats overlay do NOT block hiding');
  for (const k of ['paused', 'panelOpen', 'settingsOpen', 'streamOpen', 'menuOpen']) ok(!shared.canAutoHideControls({ ...base, [k]: true }), 'blocked by ' + k);
  ok(!shared.canAutoHideControls({ ...base, hasFile: false }) && !shared.canAutoHideControls(null), 'no file / no ui: never hide');
  const hideFn = extractBlock(appSrc3, 'hideTimer = setTimeout(', 'document.addEventListener(\'mousemove\'');
  ok(!hideFn.includes('skip-pill') && !hideFn.includes("$('stats')") && hideFn.includes('canAutoHideControls'), 'hide timer no longer reads skip-pill/stats');
  const cssHide = css.match(/body\.controls-hidden[^{]*\{[^}]*\}/g).join('');
  ok(!/#skip-pill|#stats/.test(cssHide), 'CSS does not hide the pill/stats with the bars');
}

// ---- window creation: 3.0.1 bug was options swallowed by a // comment ----
{
  const cw = extractBlock(mainSrc3, 'function createWindow()', 'overlay.webContents.setWindowOpenHandler');
  const lineOf = (needle) => cw.split('\n').find(l => l.includes(needle)) || '';
  for (const needle of ["backgroundColor: '#00000000'", "title: 'M4K'", 'show: false', 'transparent: true', 'minWidth: 560', 'minHeight: 380']) {
    const l = lineOf(needle); ok(l, 'createWindow has ' + needle);
    ok(!l.slice(0, l.indexOf(needle)).includes('//'), needle + ' is not inside a // comment');
  }
  ok(/did-finish-load[\s\S]{0,80}overlay\.show\(\)/.test(mainSrc3), 'window is shown after load');
  ok(/setTimeout\(\(\) => \{ try \{ if \(overlay && !overlay\.isDestroyed\(\) && !overlay\.isVisible\(\)\) overlay\.show\(\)/.test(mainSrc3), 'show:false has a 5 s safety net');
  ok(mainSrc3.includes('const reloaded = bootstrapped') && !/webContents\.once\('did-finish-load'/.test(mainSrc3), 'did-finish-load is on(), renderer reload re-sends init');
}

// ---- mpv launch flags + config (resume ownership) ----
{
  ok(mainSrc3.includes("'--resume-playback=no'") && mainSrc3.includes("'--keep-open=yes'"), 'mpv launched with resume-playback=no and keep-open=yes');
  const conf = fs.readFileSync(path.join(__dirname, '..', 'resources', 'mpv', 'portable_config', 'mpv.conf'), 'utf8');
  ok(!/^save-position-on-quit=yes/m.test(conf), 'mpv.conf no longer writes watch_later files');
  ok(OBSERVE.includes('eof-reached') && OBSERVE.includes('idle-active'), 'eof-reached is observed');
  ok(!/eof-reached/.test(extractBlock(mainSrc3, 'const PROP_MIN_INTERVAL', '};')), 'eof-reached is never throttled');
}

// ---- throttled property forwarding: run the REAL sendProp ----
{
  const code = extractBlock(mainSrc3, 'const PROP_MIN_INTERVAL', 'function noteRecent');
  let clock = 1000; const timers = new Map(); let tid = 0; const sent = [];
  const sb = { Date: { now: () => clock }, Math, send: (ch, m) => sent.push(m),
    setTimeout: (fn, ms) => { timers.set(++tid, { fn, at: clock + ms }); return tid; }, clearTimeout: (id) => timers.delete(id), Map };
  vm.createContext(sb); vm.runInContext(code + '\nthis.sendProp = sendProp;', sb);
  const advance = (ms) => { clock += ms; for (const [id, t] of [...timers]) if (t.at <= clock) { timers.delete(id); t.fn(); } };
  sb.sendProp('time-pos', 1.0); ok(sent.length === 1 && sent[0].data === 1.0, 'time-pos: first value is immediate');
  advance(20); sb.sendProp('time-pos', 1.02); advance(20); sb.sendProp('time-pos', 1.04);
  ok(sent.length === 1, 'time-pos: values inside the 100 ms window are held');
  advance(70); ok(sent.length === 2 && sent[1].data === 1.04, 'time-pos: newest held value delivered when the window ends (not the older one)');
  advance(500); ok(sent.length === 2, 'time-pos: no spurious extra delivery');
  sb.sendProp('time-pos', 90); ok(sent.length === 3 && sent[2].data === 90, 'time-pos: a seek (jump > 1.5 s) is delivered at once');
  sb.sendProp('time-pos', null); ok(sent.length === 4 && sent[3].data === null, 'time-pos: null (file unloaded) is delivered at once');
  sb.sendProp('pause', true); sb.sendProp('eof-reached', true); sb.sendProp('eof-reached', false);
  ok(sent.slice(4).map(m => m.name + ':' + m.data).join() === 'pause:true,eof-reached:true,eof-reached:false', 'pause/eof-reached are never throttled or reordered');
  sb.sendProp('avsync', 1); sb.sendProp('avsync', 2); advance(600);
  ok(sent.filter(m => m.name === 'avsync').map(m => m.data).join() === '1,2', 'stats props: throttled to 2 Hz, last value still arrives');
  ok(timers.size === 0, 'throttle leaves no timers behind');
}

// ---- changed-properties-only applySettings: run the REAL function ----
{
  const code = extractBlock(mainSrc3, 'let appliedProps = new Map()', 'function scheduleAutoCrop()');
  const mk = (over = {}) => {
    const setCalls = [];
    const sb = { shared, Map, JSON, shaderDir: 'S', userShaderDir: 'U', currentFile: 'a.mkv', scheduleAutoCropCalls: 0,
      settings: { ...shared.DEFAULTS, ...over }, scheduleAutoCrop() { sb.scheduleAutoCropCalls++; },
      ipc: { connected: true, setProp: (k, v) => setCalls.push([k, v]) } };
    vm.createContext(sb); vm.runInContext(code + '\nthis.applySettings=applySettings; this.get=(n)=>eval(n); this.set=(n,v)=>{ if(n==="autoCropFilter")autoCropFilter=v; if(n==="autoCropFor")autoCropFor=v; };', sb);
    return { sb, setCalls, names: () => setCalls.map(c => c[0]) };
  };
  let t = mk(); t.sb.applySettings();
  const first = t.setCalls.length; ok(first > 20 && t.names().includes('vf') && t.names().includes('af') && t.names().includes('glsl-shaders'), 'first apply sends every property');
  t.setCalls.length = 0; t.sb.applySettings(); ok(t.setCalls.length === 0, 'identical settings: nothing re-sent (no filter re-init hitching)');
  t.sb.settings.volume = 77; t.sb.applySettings(); ok(t.names().join() === 'volume' && t.setCalls[0][1] === 77, 'volume tick sends only volume');
  t.setCalls.length = 0; t.sb.settings.color = { ...t.sb.settings.color, brightness: 5 }; t.sb.applySettings();
  ok(t.names().join() === 'brightness' || (t.names().includes('brightness') && !t.names().includes('af') && !t.names().includes('glsl-shaders')), 'colour tweak does not touch af / shaders');
  t.setCalls.length = 0; t.sb.applySettings(true); ok(t.setCalls.length === first, 'force (mpv reconnect/relaunch) re-sends everything');
  t = mk({ crop: 'auto' }); t.sb.applySettings();
  ok(t.sb.scheduleAutoCropCalls === 1, 'auto crop scheduled for a new file');
  t.sb.set('autoCropFor', 'a.mkv'); t.sb.applySettings(); ok(t.sb.scheduleAutoCropCalls === 1, 'auto crop not re-scheduled once attempted for this file (3.0.2: also when nothing was found)');
  t.sb.set('autoCropFilter', 'crop=1920:800:0:140'); t.sb.settings.color = { ...t.sb.settings.color, brightness: 3 }; t.setCalls.length = 0; t.sb.applySettings();
  const vf = t.setCalls.find(c => c[0] === 'vf'); ok(vf, 'vf resent when auto-crop result arrives');
  ok(vf[1].includes('crop=1920:800:0:140') && vf[1].includes('eq=') === vf[1].includes('eq=') && vf[1].split(',').length >= 1, 'auto-crop is merged into the vf chain');
  const ac = mainSrc3.slice(mainSrc3.indexOf('function scheduleAutoCrop()'), mainSrc3.indexOf('function mpvLogHasVoFailure'));
  ok(/isEmpty\(\)\) \{ autoCropFor = forFile; return; \}/.test(ac) && /catch \(e\) \{ autoCropFor = forFile;/.test(ac), 'failed/empty screenshot marks the file as attempted (no 5 s retry loop)');
}

// ---- auto-next: run the REAL onPlaybackEnded (eof-reached drives it because keep-open never sends end-file(eof)) ----
{
  const code = extractBlock(appSrc3, 'let eofHandledFor', 'api.on(\'prop\'');
  const mk = (st = {}) => {
    const log = { finished: [], opened: [], hidden: 0 };
    const sb = { state: { path: 'D:/A/Show - 01.mkv' }, settings: { autoNext: true, loop: false }, nextEpisode: 'D:/A/Show - 02.mkv', autoNextCancelledFor: '',
      markFinished: (p) => log.finished.push(p), api: { openFile: (f) => log.opened.push(f) },
      $: () => ({ classList: { add: () => log.hidden++ } }) };
    Object.assign(sb.state, st); vm.createContext(sb);
    vm.runInContext(code + '\nthis.end=onPlaybackEnded; this.reset=()=>{eofHandledFor=""};', sb);
    return { sb, log };
  };
  let t = mk(); t.sb.end();
  ok(t.log.finished.length === 1 && t.log.opened.join() === 'D:/A/Show - 02.mkv' && t.log.hidden === 1, 'eof: marks finished, hides countdown, opens next episode');
  t.sb.end(); ok(t.log.opened.length === 1 && t.log.finished.length === 1, 'eof + end-file(eof) for the same file fire once (idempotent)');
  t.sb.reset(); t.sb.end(); ok(t.log.opened.length === 2, 'after eof-reached goes false (seek back) the latch resets');
  t = mk(); t.sb.settings.autoNext = false; t.sb.end(); ok(t.log.finished.length === 1 && t.log.opened.length === 0, 'autoNext off: finished bookkeeping only');
  t = mk(); t.sb.settings.loop = true; t.sb.end(); ok(t.log.opened.length === 0, 'loop on: never auto-advance');
  t = mk(); t.sb.autoNextCancelledFor = 'D:/A/Show - 01.mkv'; t.sb.end(); ok(t.log.opened.length === 0, 'cancelled countdown: no auto-advance');
  t = mk(); t.sb.nextEpisode = null; t.sb.end(); ok(t.log.opened.length === 0 && t.log.finished.length === 1, 'last episode: nothing to open');
  t = mk({ path: '' }); t.sb.end(); ok(t.log.finished.length === 0 && t.log.opened.length === 0, 'no file: ignored');
  ok(/name === 'eof-reached'\) \{ if \(data === true\) onPlaybackEnded\(\); else eofHandledFor = ''; \}/.test(appSrc3), 'prop handler: eof-reached true -> ended, false -> latch reset');
  ok(/m\.event === 'end-file' && m\.reason === 'eof'\) \{\s*onPlaybackEnded\(\)/.test(appSrc3), 'end-file(eof) still handled');
}

// ---- host-extract: failure paths ----
{
  const { ensureHostExe } = require('../src/host-extract');
  const bytes = Buffer.from('MZ-new-host'), EMB = '/asar/h.exe', EXT = '/res/h.exe', UD = '/ud', TGT = path.join(UD, 'host', 'm4k-parent.exe');
  const mk = (files, o = {}) => { const store = new Map(Object.entries(files));
    return { store, existsSync: p => store.has(p), readFileSync: p => { if (!store.has(p)) throw new Error('ENOENT'); return store.get(p); },
      mkdirSync() {}, readdirSync: () => [...store.keys()].filter(k => k.startsWith(path.join(UD, 'host') + path.sep)).map(k => path.basename(k)),
      writeFileSync: (p, b) => store.set(p, o.corrupt ? Buffer.from('garbage') : Buffer.from(b)),
      renameSync: (a, b) => { if (o.renameFails) throw new Error('EPERM'); store.set(b, store.get(a)); store.delete(a); }, unlinkSync: p => store.delete(p) }; };
  let f = mk({ [EMB]: bytes, [EXT]: bytes }, { corrupt: true }); let r = ensureHostExe({ embeddedPath: EMB, externalPath: EXT, userDataDir: UD, fsImpl: f });
  ok(r.source === 'external' && ![...f.store.keys()].some(k => k.includes('.tmp-')) && !f.store.has(TGT), 'corrupt write: tmp removed, nothing installed, external fallback');
  f = mk({ [EMB]: bytes, [TGT]: Buffer.from('old') }, { renameFails: true }); r = ensureHostExe({ embeddedPath: EMB, externalPath: EXT, userDataDir: UD, fsImpl: f });
  ok(r.source === 'extracted-stale' && r.sha256 === null, 'locked target: kept, and does not claim the embedded hash');
  f = mk({ [EMB]: bytes, [path.join(UD, 'host', 'm4k-parent.exe.tmp-111')]: Buffer.from('x') }); r = ensureHostExe({ embeddedPath: EMB, externalPath: EXT, userDataDir: UD, fsImpl: f });
  ok(r.source === 'extracted' && ![...f.store.keys()].some(k => k.includes('.tmp-')), 'tmp leftovers from crashed runs are cleaned');
  f = mk({ [EMB]: Buffer.alloc(0), [EXT]: bytes }); ok(ensureHostExe({ embeddedPath: EMB, externalPath: EXT, userDataDir: UD, fsImpl: f }).source === 'external', 'empty embedded file -> external');
}

// ---- package.js / package.json sanity (can't run the packager here) ----
{
  const pj = JSON.parse(srcOf('package.json')), pk = srcOf('package.js');
  ok(pj.devDependencies['@electron/asar'] && /require\('@electron\/asar'\)/.test(pk), 'package.js requires @electron/asar and it is declared');
  ok(pj.devDependencies['@electron/packager'] && pj.devDependencies.resedit && /import\('resedit'\)/.test(pk), 'packager/resedit declared');
  ok(pj.version === '3.0.1' || /^3\.\d+\.\d+$/.test(pj.version), 'plain semver version (package.js splits it into numbers)');
}

// ---- IPC client against a fake mpv (real socket) ----
const net = require('net'), os = require('os');
const { MpvIpc } = require('../src/mpv-ipc');
async function ipcTests() {
  const sock = path.join(os.tmpdir(), 'm4k-test-' + process.pid + '.sock'); try { fs.unlinkSync(sock); } catch {}
  const received = []; let conn = null;
  const server = net.createServer(c => { conn = c; let buf = '';
    c.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); received.push(m);
      if (m.request_id != null) { const [cmd, name] = m.command; if (name === 'silent') continue; c.write(JSON.stringify(name === 'bad-prop' ? { error: 'property not found', request_id: m.request_id } : { error: 'success', data: 42, request_id: m.request_id }) + '\n'); } } }); });
  await new Promise(r => server.listen(sock, r));
  const ipc = new MpvIpc(sock); const events = [];
  ipc.on('event', e => events.push(e)); ipc.on('prop-error', e => events.push({ propError: e.name }));
  await new Promise(r => { ipc.on('connected', r); ipc.connect(); });
  await new Promise(r => setTimeout(r, 60));
  ok(received.filter(m => m.command[0] === 'observe_property').length === OBSERVE.length, 'IPC observes every property on connect');
  ok((await ipc.getProp('time-pos')) === 42, 'IPC request/response round trip');
  ipc.setProp('bad-prop', 1); await new Promise(r => setTimeout(r, 60));
  ok(events.some(e => e.propError === 'bad-prop'), 'rejected set_property surfaces as prop-error');
  conn.write('null\n[1]\n42\nnot json\n{"event":"property-change","name":"eof-reached","data":true}\n{"event":"prop'); conn.write('erty-change","name":"pause","data":true}\n');
  await new Promise(r => setTimeout(r, 60));
  ok(events.filter(e => e.event).map(e => e.name).join() === 'eof-reached,pause', 'IPC reassembles split events and ignores null/array/garbage lines');
  const t0 = Date.now(); const pending = ipc.request(['get_property', 'silent']); await new Promise(r => setTimeout(r, 30)); conn.destroy();
  const res = await pending; ok(res.error === 'closed' && Date.now() - t0 < 1500, 'pipe death resolves pending requests immediately (not after 4 s)');
  ok(ipc.pending.size === 0, 'no pending requests left');
  ipc.close(); server.close(); try { fs.unlinkSync(sock); } catch {}
}



// ---- v3.2.4: colour presets persist + re-apply every episode; icon audit ----
{
  const main3 = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  const app3 = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'app.js'), 'utf8');
  // Root cause of "preset resets next episode": mpv resets per-file props on
  // load and appliedProps dedupe never re-sent them. Every file-loaded must
  // force a full re-apply (first file at launch included).
  ok(/msg\.event === 'file-loaded'\) \{[^}]*applySettings\(true\)/.test(main3),
     'file-loaded force-reapplies all saved settings (colour/vf/shaders survive episode change)');
  ok(!/file-loaded'\) \{[^}]*crop === 'auto'[^}]*applySettings\(\)/.test(main3),
     'old crop-auto-only re-apply on file-loaded is gone');
  // Save buttons persist permanently: renderer saveNow + main writes at once.
  ok(app3.includes('function saveNow()') && app3.includes("savePresetBtn.onclick") && app3.includes('saveNow(); refreshPresetUi()'),
     'Save Preset button saves immediately, not debounced');
  ok(main3.includes('fs.fsyncSync(fd)') && main3.slice(main3.indexOf(`ipcMain.on('settings-save'`)).slice(0, 900).includes('saveSettings(); applySettings();'),
     'main writes settings.json synchronously (fsync + rename) on settings-save');
  // User preset model: normalize, dedupe, no built-in shadowing, stable ids.
  const presets = shared.normalizeColorPresets([
    { name: 'My Look', color: { saturation: 33.6, black: -5, temp: 999 } },
    { name: 'Vivid', color: {} }, { name: 'my look', color: {} },
    { name: '  ', color: {} }, 'junk', { id: 'keep-me', name: 'Night', color: { brightness: -10 } }]);
  ok(presets.length === 2 && presets[0].color.saturation === 34 && presets[0].color.black === 0 &&
     presets[0].color.temp === 100 && presets[1].id === 'keep-me',
     'user presets normalized/deduped, built-in names rejected, ids stable: ' + JSON.stringify(presets.map(x => x.name)));
  ok(shared.matchingColorPresetName(presets[0].color, presets) === 'My Look', 'exact user preset match by values');
  ok(shared.matchingColorPresetName({ ...presets[0].color, hue: 5 }, presets) === 'Custom', 'tweaked sliders = Custom');
  ok(shared.matchingColorPresetName(shared.COLOR_PRESETS.Vivid, presets) === 'Vivid', 'built-in preset match');
  ok(shared.findColorPreset('Night', presets).color.brightness === -10 &&
     shared.findColorPreset('Nope', presets) === null, 'findColorPreset user + missing');
  ok(shared.DEFAULTS.colorPreset === 'Natural' && Array.isArray(shared.DEFAULTS.colorPresets),
     'defaults carry colorPreset + colorPresets');
  // Reset Video resets selection but must NOT delete saved user presets.
  const reset = shared.resetTabSettings({ ...shared.DEFAULTS, color: { ...shared.COLOR_PRESETS.Vivid },
    colorPreset: 'My Look', colorPresets: presets }, 'video');
  ok(reset.colorPreset === 'Natural' && reset.color.saturation === 0 && reset.colorPresets.length === 2,
     'Reset Video keeps saved user colour presets');
  // Renderer UI wiring: dropdown gets user presets, save/rename/delete exist.
  for (const id of ['color-preset-select', 'color-preset-name', 'color-preset-save', 'color-preset-rename', 'color-preset-delete'])
    ok(app3.includes("'" + id + "'"), 'colour preset UI #' + id);
  ok(app3.includes('settings.colorPresets.map(x => x.name)'), 'user presets appear in preset dropdown');
  // Custom Filters presets direct-select in right-click menu (fillMore).
  ok(app3.includes("'Custom Filters'") && app3.includes('filter-preset-item') &&
     app3.includes("['fast','NM4K Fast']") && app3.includes("['hq','NM4K HQ']") &&
     /settings\.nm4k = v; saveNow\(\)/.test(app3),
     'right-click menu: Custom Filters Off/Fast/HQ direct select + immediate save');
  // Cascading submenu (Windows desktop style) + real shader names.
  const htmlAll = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'index.html'), 'utf8');
  const cssAll = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'styles.css'), 'utf8');
  ok(htmlAll.includes('id="context-submenu"') && cssAll.includes('#context-submenu{position:absolute') &&
     app3.includes("addEventListener('mouseenter', () => openFiltersSubmenu(filtersItem))") &&
     app3.includes('positionFiltersSubmenu') && app3.includes('mr.right - 2'),
     'Custom Filters hover opens cascading submenu beside parent menu');
  ok(!/menuItem\('auto_fix_high'/.test(app3) && app3.includes("menuItem('auto_awesome', shaderLabel(f)"),
     'shader rows use in-font icon + real shaderLabel (no AUTO_FIX_HIGH literal)');
  // Icon audit: every surface points at the regenerated transparent TV icon.
  const nsi = fs.readFileSync(path.join(__dirname, '..', 'installer', 'm4k-setup.nsi'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'index.html'), 'utf8');
  const pkg = fs.readFileSync(path.join(__dirname, '..', 'package.js'), 'utf8');
  const rc = fs.readFileSync(path.join(__dirname, '..', 'native', 'm4k-parent.rc'), 'utf8');
  ok(pkg.includes("assets', 'icon', 'm4k.ico'"), 'exe icon embedded from assets/icon/m4k.ico');
  ok(main3.includes("'assets', 'icon', 'm4k.ico'") && main3.includes("'assets', 'icon', 'm4k-256.png'") &&
     main3.includes('overlay.setIcon(ic)') && main3.includes("app.setAppUserModelId('M4K.Player')"),
     'window/taskbar icon ICO + setIcon PNG + AppUserModelId');
  ok(nsi.includes('!define ICON "..\\assets\\icon\\m4k.ico"') && nsi.includes('MUI_ICON "${ICON}"') &&
     nsi.includes('MUI_UNICON "${ICON}"') && nsi.includes('DisplayIcon" "$INSTDIR\\m4k.ico"') &&
     nsi.includes('M4K.Video\\DefaultIcon') && (nsi.match(/CreateShortcut.*m4k\.ico/g) || []).length >= 2,
     'installer/uninstaller/shortcuts/DisplayIcon/file-assoc all use m4k.ico');
  ok(html.includes('../../assets/icon/m4k-256.png'), 'welcome logo uses regenerated m4k-256.png');
  ok(rc.includes('1 ICON "../assets/icon/m4k.ico"'), 'native host embeds m4k.ico (rebuild host after icon regen)');
  ok(shared.defaultPlayerRegCommands('C:\\M4K\\M4K.exe').some(c => c.join(' ').includes('DefaultIcon')),
     'in-app default-player registration sets DefaultIcon (exe icon)');
  // Version sync 3.2.4.
  const pj = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  ok(pj.version === '3.2.4' && html.includes('v3.2.4') && nsi.includes('!define VERSION "3.2.4"') &&
     nsi.includes('VIProductVersion "3.2.4.0"'), 'version 3.2.4 in package.json + welcome + installer');
}

// Remote settings protocol (v3.2): phone controls every player setting.
{
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  for (const c of ['getSettings','setSetting','resetSettingsTab','makeDefaultPlayer','removeDefaultPlayer','regenerateRemoteCode'])
    ok(mainSrc.includes("case '" + c + "'"), 'remote command ' + c);
  ok(mainSrc.includes('REMOTE_SETTING_ENUMS') && mainSrc.includes('unknown-setting'),
     'remote settings validated against whitelist');
  ok(!/remoteSettingsSnapshot[\s\S]{0,200}remoteCode:/.test(mainSrc),
     'settings snapshot does not leak pairing code field');
}

const finish = () => console.log(`M4K tests: ${n} passed`);
const { runRemoteTests } = require('./remote-server-test');
ipcTests().then(() => runRemoteTests(ok)).then(finish, (e) => { console.error(e); process.exit(1); });

