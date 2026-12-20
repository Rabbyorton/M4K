// M4K overlay UI (own code)
'use strict';
const S = window.M4KShared;
const $ = (id) => document.getElementById(id);
const mock = !window.m4k;
window.__calls = [];
const rec = (name) => (...args) => { window.__calls.push([name, ...args]); };
const api = window.m4k || { command:rec('command'), set:rec('set'), get:async()=>null, saveSettings:rec('saveSettings'),
  openDialog:async()=>{ window.__calls.push(['openDialog']); return null; },
  openFile:rec('openFile'), playSibling:rec('playSibling'),
  folderFiles:async()=>{ const base='D:/Anime/The_Laid-Off_Cheat-Granting_Mage_Becomes_a_Secret_Boss_';
    const eps=Array.from({length:14},(_,i)=>base+'E'+String(i+1).padStart(2,'0')+'_1080p_HEVC_Dual_Audio.mkv');
    return [...eps,'D:/Anime/BM SCHOOL.mp3','D:/Anime/old_clip.mpeg']; },
  thumbnail:async()=>null,
  episodeThumb:async(f)=>{ const c=document.createElement('canvas'); c.width=168; c.height=94;
    const x=c.getContext('2d'); const n=parseInt((f.match(/E(\d+)/)||[0,1])[1],10);
    const g=x.createLinearGradient(0,0,168,94); g.addColorStop(0,`hsl(${n*47%360} 65% 32%)`); g.addColorStop(1,`hsl(${(n*47+70)%360} 70% 18%)`);
    x.fillStyle=g; x.fillRect(0,0,168,94); x.fillStyle='rgba(255,255,255,.85)';
    x.beginPath(); x.arc(126,30,13,0,7); x.fill(); x.fillStyle='rgba(0,0,0,.35)'; x.fillRect(0,68,168,26);
    return c.toDataURL('image/jpeg',.8); },
  clipboard:rec('clipboard'),
  continueThumb:async(f)=>{ const c=document.createElement('canvas'); c.width=336; c.height=188;
    const x=c.getContext('2d'); const n=parseInt((String(f).match(/E(\d+)/)||[0,3])[1],10);
    const g=x.createLinearGradient(0,0,336,188); g.addColorStop(0,`hsl(${n*53%360} 70% 38%)`); g.addColorStop(1,`hsl(${(n*53+80)%360} 75% 20%)`);
    x.fillStyle=g; x.fillRect(0,0,336,188); x.fillStyle='rgba(255,255,255,.9)';
    x.beginPath(); x.arc(262,58,28,0,7); x.fill(); x.fillStyle='rgba(0,0,0,.35)'; x.fillRect(0,138,336,50);
    return c.toDataURL('image/jpeg',.82); },
  queueDrop:async(paths)=>{ window.__calls.push(['queueDrop',paths]); return {count:12,first:paths[0]}; },
  searchSubtitles:async(q,lang)=>{ window.__calls.push(['searchSubtitles',q,lang]);
    if (!settings.openSubtitlesApiKey) return {ok:false,error:'no-key',message:'Add your OpenSubtitles API key in Settings → Audio to search online subtitles.'};
    return {ok:true,query:q,results:[{fileId:123,release:q+' S02E07 1080p WEB-DL',language:lang||'eng',downloads:4321,rating:8.7}]}; },
  downloadSubtitle:async(id,release)=>{ window.__calls.push(['downloadSubtitle',id,release]); return {ok:true,message:'Subtitle downloaded and loaded'}; },
  listScreenshots:async()=>{ window.__calls.push(['listScreenshots']);
    const c=document.createElement('canvas'); c.width=320; c.height=180; const x=c.getContext('2d');
    x.fillStyle='#315f9e'; x.fillRect(0,0,320,180); x.fillStyle='#ffd166'; x.beginPath(); x.arc(248,52,30,0,7); x.fill();
    return [{file:'D:/Pictures/M4K/M4K-shot.png',name:'M4K-shot.png',mtime:Date.now(),thumb:c.toDataURL('image/jpeg',.8)}]; },
  openScreenshotFolder:rec('openScreenshotFolder'), openScreenshot:rec('openScreenshot'),
  screenshot:async()=>{ window.__calls.push(['screenshot']);
    const c=document.createElement('canvas'); c.width=288; c.height=162; const x=c.getContext('2d');
    x.fillStyle='#315f9e'; x.fillRect(0,0,288,162); x.fillStyle='#ffd166'; x.beginPath(); x.arc(224,46,26,0,7); x.fill();
    return {file:'D:/Pictures/M4K/shot.png',name:'shot.png',dir:'D:/Pictures/M4K',thumb:c.toDataURL('image/jpeg',.82)}; },
  userShaders:async()=>['my-shader.glsl'], openUserShaderDir:rec('openUserShaderDir'),
  defaultPlayerStatus:async()=>{ window.__calls.push(['defaultPlayerStatus']);
    return { registered:false, isDefault:false, detail:'.mkv: VLC.mkv  .mp4: VLC.mp4' }; },
  makeDefaultPlayer:async()=>{ window.__calls.push(['makeDefaultPlayer']);
    return { ok:true, failed:0, status:{ registered:true, isDefault:false, detail:'.mkv: VLC.mkv  .mp4: VLC.mp4' } }; },
  removeDefaultPlayer:async()=>{ window.__calls.push(['removeDefaultPlayer']);
    return { ok:true, status:{ registered:false, isDefault:false, detail:'.mkv: VLC.mkv  .mp4: VLC.mp4' } }; },
  remoteInfo:async()=>{ window.__calls.push(['remoteInfo']);
    return { enabled:true, running:true, port:47811, code:'123456', addresses:['192.168.1.20'], clients:1, connections:1, protocol:1 }; },
  remoteRegenerate:async()=>{ window.__calls.push(['remoteRegenerate']);
    return { enabled:true, running:true, port:47811, code:'654321', addresses:['192.168.1.20'], clients:0, connections:0, protocol:1 }; },
  addFontDialog:async()=>{ window.__calls.push(['addFontDialog']); return [{name:'My Custom Font',file:'MyCustom.ttf'}]; },
  addFontFiles:async(files)=>{ window.__calls.push(['addFontFiles',files]); return [{name:'Dropped Font',file:'Dropped.ttf'}]; },
  removeFont:async(file)=>{ window.__calls.push(['removeFont',file]); return []; },
  loadSubDialog:async()=>{ window.__calls.push(['loadSubDialog']); return true; },
  loadSubFile:async(f)=>{ window.__calls.push(['loadSubFile',f]); return true; },
  setIgnoreMouse:rec('setIgnoreMouse'),
  window:rec('window'), dragStart:rec('dragStart'), dragTotal:rec('dragTotal'), on(){} };

const cloneDefaults = () => JSON.parse(JSON.stringify(S.DEFAULTS));
let settings = cloneDefaults();
let state = { pause:true, 'time-pos':0, duration:0, volume:100, mute:false, speed:1, 'track-list':[], 'chapter-list':[],
  chapter:-1, sid:false, aid:false, 'media-title':'', path:'', width:0, height:0, 'idle-active':true, __loaded:false };
let sleepDeadline = 0, userShaderFiles = [];

let saveTimer = null;
function flushSave() { if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; api.saveSettings(settings); } }
// Explicit Save buttons persist permanently at once (main writes settings.json
// synchronously) — never left sitting in the 120 ms debounce.
function saveNow() { if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; } api.saveSettings(settings); applyTheme(); }
function save() { if (!saveTimer) saveTimer = setTimeout(() => { saveTimer = null; api.saveSettings(settings); }, 120); applyTheme(); }
const samePath = (a, b) => !!a && !!b && String(a).replace(/\\/g, '/').toLowerCase() === String(b).replace(/\\/g, '/').toLowerCase();
function toast(msg, thumb) { const t = $('toast');
  $('toast-text').textContent = msg;
  const img = $('toast-thumb');
  if (thumb) { img.src = thumb; img.classList.remove('hidden'); } else { img.removeAttribute('src'); img.classList.add('hidden'); }
  t.classList.remove('hidden');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add('hidden'), thumb ? 4200 : 2400); }
function flash(icon) { const f = $('center-flash'); setIcon($('flash-icon'), icon);
  f.classList.remove('hidden'); f.style.animation = 'none'; void f.offsetWidth; f.style.animation = '';
  clearTimeout(flash._t); flash._t = setTimeout(() => f.classList.add('hidden'), 560); }
function h(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
const FLUENT = {"arrow_back": 61788, "minimize": 60369, "crop_square": 62098, "close": 62314, "play_arrow": 62982, "pause": 62882, "skip_previous": 63017, "skip_next": 62826, "replay_10": 63093, "forward_10": 62463, "volume_up": 60227, "volume_down": 63227, "volume_off": 60235, "subtitles": 60365, "closed_caption_disabled": 58239, "audiotrack": 59477, "repeat": 61810, "aspect_ratio": 59923, "playlist_play": 61752, "video_library": 62810, "picture_in_picture_alt": 62974, "settings": 63146, "more_vert": 62807, "fullscreen": 59013, "fullscreen_exit": 59016, "folder_open": 62511, "history": 62591, "check": 62101, "info": 62628, "auto_awesome": 60212, "bedtime": 63205, "content_copy": 62252, "monitoring": 62281, "movie": 62810, "photo_camera": 62037, "restart_alt": 61760, "tune": 62856, "smart_display": 60867, "graphic_eq": 59122, "filter_alt": 62471};
function iconText(name) { return (settings.iconTheme === 'fluent' && FLUENT[name])
  ? String.fromCodePoint(FLUENT[name]) : name; }
function icon(name) { const e = h('span', 'msr', iconText(name)); e.dataset.icon = name; return e; }
function setIcon(el, name) { if (!el) return; el.dataset.icon = name; const t = iconText(name);
  if (el.textContent !== t) el.textContent = t; }
function applyIconTheme() { document.querySelectorAll('.msr').forEach(el => {
  if (!el.dataset.icon) el.dataset.icon = el.textContent.trim();
  setIcon(el, el.dataset.icon); }); }


// ---------- resume / Continue Watching ----------
function ensurePlayback() {
  settings.playback = S.normalizePlayback(settings.playback);
  return settings.playback;
}
let lastResumeSaveAt = 0;
function saveResume(force) {
  if (!settings.resumePlayback || !state.path || !state.duration) return;
  const now = Date.now();
  if (!force && now - lastResumeSaveAt < 5000) return;
  lastResumeSaveAt = now;
  const playback = ensurePlayback();
  const entry = S.resumeEntry(state.path, state['time-pos'] || 0, state.duration,
    state['media-title'] || state.path, now);
  if (entry) playback.resume[state.path] = entry;
  else if (S.isFinished(state['time-pos'] || 0, state.duration)) delete playback.resume[state.path];
  else return;
  // prune to newest 40 resume entries
  const entries = Object.values(playback.resume).sort((a, b) => (b.updated || 0) - (a.updated || 0));
  playback.resume = Object.fromEntries(entries.slice(0, 40).map(e => [e.path, e]));
  save(); renderContinue();
}
function markFinished(path) {
  const playback = ensurePlayback();
  if (path && playback.resume[path]) { delete playback.resume[path]; save(); renderContinue(); }
}
const continueThumbUrls = new Map(); let continueThumbQueue = Promise.resolve();
function queueContinueThumb(item, el) {
  const apply = (url) => { if (!url || !el.isConnected) return;
    const img = h('img', 'continue-thumb-img'); img.src = url; img.alt = '';
    el.insertBefore(img, el.firstChild); el.classList.add('loaded'); };
  if (continueThumbUrls.has(item.path)) return apply(continueThumbUrls.get(item.path));
  continueThumbQueue = continueThumbQueue.then(async () => {
    if (!el.isConnected) return;
    try { const url = await api.continueThumb(item.path, item.pos);
      if (url) continueThumbUrls.set(item.path, url); apply(url); } catch {}
  });
}
function renderContinue() {
  const section = $('continue-section'), row = $('continue-row');
  if (!section || !row) return;
  const items = S.continueItems(ensurePlayback(), 8);
  section.classList.toggle('hidden', !items.length);
  document.querySelector('.welcome-card').classList.toggle('has-continue', !!items.length);
  row.innerHTML = '';
  for (const item of items) {
    const card = h('button', 'continue-card'); card.title = item.path;
    const thumb = h('span', 'continue-thumb');
    thumb.append(icon(S.isStreamUrl(item.path) ? 'smart_display' : 'movie'));
    const bar = h('span', 'continue-progress');
    const fill = h('i'); fill.style.width = Math.round(item.progress * 100) + '%';
    bar.append(fill); thumb.append(bar);
    const meta = h('span', 'continue-meta');
    meta.append(h('span', 'continue-title', S.recentLabel(item.path)));
    meta.append(h('span', 'continue-left',
      S.fmtTime(item.remaining) + ' left · resume at ' + S.fmtTime(item.pos)));
    card.append(thumb, meta);
    card.onclick = () => api.openFile(item.path);
    const wrap = h('span', 'continue-wrap'); wrap.append(card);
    const rm = h('button', 'continue-remove'); rm.title = 'Remove from Continue Watching';
    rm.setAttribute('aria-label', 'Remove ' + S.recentLabel(item.path));
    rm.append(icon('close'));
    rm.onclick = (e) => { e.stopPropagation();
      const playback = ensurePlayback(); delete playback.resume[item.path];
      settings.recent = (settings.recent || []).filter(f => f !== item.path);
      continueThumbUrls.delete(item.path); save(); renderContinue(); renderRecent(settings.recent); };
    wrap.append(rm); row.append(wrap);
    if (!S.isStreamUrl(item.path)) queueContinueThumb(item, thumb);
  }
}


let nextEpisode = null, nextEpisodeFor = '', autoNextCancelledFor = '';
const autoSkippedChapters = new Set();
let undoSkip = null;
async function refreshNextEpisode() {
  const forPath = state.path;
  nextEpisode = null; nextEpisodeFor = forPath;
  if (!forPath || S.isStreamUrl(forPath)) { updateAutoNextCountdown(); return; }
  try {
    const files = (await api.folderFiles() || []).filter(f => S.isEpisodeVideo(f) || S.VIDEO_EXTS.includes((f.split('.').pop() || '').toLowerCase()))
      .sort(S.naturalCompare);
    if (state.path !== forPath) return;
    const i = files.findIndex(f => samePath(f, forPath));
    nextEpisode = i >= 0 ? (files[i + 1] || null) : null;
  } catch { nextEpisode = null; }
  updateAutoNextCountdown();
}
function updateAutoNextCountdown() {
  const box = $('next-countdown'); if (!box) return;
  const dur = state.duration || 0, pos = state['time-pos'] || 0, remaining = dur - pos;
  const show = !!(settings.autoNext && !settings.loop && nextEpisode && state.path &&
    dur > 60 && remaining <= 10 && remaining > 0 && autoNextCancelledFor !== state.path);
  box.classList.toggle('hidden', !show);
  if (!show) return;
  $('next-countdown-title').textContent = S.recentLabel(nextEpisode);
  const secs = Math.max(1, Math.ceil(remaining / (state.speed || 1)));
  $('next-countdown-time').textContent = 'Playing in ' + secs + (secs === 1 ? ' second' : ' seconds');
}

// ---------- settings-bound controls ----------
function chips(options, get, set) { // options: [value,label]
  const row = h('div', 'chip-row');
  for (const [v, label] of options) { const c = h('button', 'chip' + (String(get()) === String(v) ? ' selected' : ''), label);
    c.onclick = () => { set(v); row.querySelectorAll('.chip').forEach(x => x.classList.remove('selected')); c.classList.add('selected'); };
    row.appendChild(c); }
  return row;
}
function setChips(key, options, after) { return chips(options, () => settings[key], (v) => { settings[key] = v; save(); if (after) after(v); }); }
function switchRow(name, desc, key, after) {
  const row = h('div', 'set-row'); const g = h('div', 'grow');
  g.append(h('div', 'name', name)); if (desc) g.append(h('div', 'desc', desc)); row.append(g);
  const sw = h('label', 'switch'); const inp = h('input'); inp.type = 'checkbox'; inp.checked = !!settings[key];
  inp.onchange = () => { settings[key] = inp.checked; save(); if (after) after(inp.checked); };
  sw.append(inp, h('i')); row.append(sw); return row;
}
function sliderRow(name, desc, key, min, max, step, fmt, after) {
  const row = h('div', 'set-row'); const g = h('div', 'grow');
  g.append(h('div', 'name', name)); if (desc) g.append(h('div', 'desc', desc)); row.append(g);
  const inp = h('input'); inp.type = 'range'; inp.min = min; inp.max = max; inp.step = step; inp.value = settings[key];
  const val = h('span', 'val', fmt(settings[key]));
  inp.oninput = () => { settings[key] = parseFloat(inp.value); val.textContent = fmt(settings[key]); save(); if (after) after(settings[key]); };
  row.append(inp, val); return row;
}
function chipRow(name, desc, key, options, after) {
  const row = h('div', 'set-row'); const g = h('div', 'grow');
  g.append(h('div', 'name', name)); if (desc) g.append(h('div', 'desc', desc)); row.append(g);
  row.append(setChips(key, options, after)); return row;
}
function section(t) { return h('div', 'set-section', t); }

// ---------- playback ----------
const togglePlay = () => { api.command('cycle', 'pause'); flash(state.pause ? 'play_arrow' : 'pause'); };
const seekRel = (s) => { api.command('seek', s, 'relative'); flash(s > 0 ? 'forward_10' : 'replay_10'); showControls(); };
function setVolume(v) { v = Math.max(0, Math.min(settings.overdrive ? 200 : 130, Math.round(v)));
  settings.volume = v; api.set('volume', v); $('volume').value = v; save(); }
function setSpeed(v) { settings.speed = v; api.set('speed', v); $('btn-speed').textContent = v.toFixed(2).replace(/0$/, '') + 'x'; save(); }

function setText(el, t) { if (el.textContent !== t) el.textContent = t; }
let seekBarW = 0;
function renderFast() { // time + seekbar only; transform-based, no layout writes
  const dur = state.duration || 0, pos = state['time-pos'] || 0;
  setText($('time-pos'), S.fmtTime(pos)); setText($('time-dur'), S.fmtTime(dur));
  const frac = dur ? Math.max(0, Math.min(1, pos / dur)) : 0;
  $('seek-played').style.transform = 'scaleX(' + frac + ')';
  const barW = seekBarW || (seekBarW = $('seekbar').clientWidth || 0);
  $('seek-knob').style.transform = 'translate(' + (frac * barW) + 'px,-50%) translateX(-50%)';
  const cache = state['demuxer-cache-time'];
  const bfrac = dur && cache != null ? Math.max(0, Math.min(1, cache / dur)) : frac;
  $('seek-buffered').style.transform = 'scaleX(' + bfrac + ')';
}
let rafPending = false, rafFull = false;
function scheduleRender(full) {
  rafFull = rafFull || !!full;
  if (rafPending) return; rafPending = true;
  requestAnimationFrame(() => { rafPending = false; const f = rafFull; rafFull = false;
    if (f) render(); else renderFast(); });
}
function render() {
  const dur = state.duration || 0, pos = state['time-pos'] || 0;
  renderFast();
  setIcon($('btn-play').firstElementChild, state.pause ? 'play_arrow' : 'pause');
  setIcon($('center-play').firstElementChild, state.pause ? 'play_arrow' : 'pause');
  setIcon($('btn-mute').firstElementChild, state.mute || state.volume === 0 ? 'volume_off' : state.volume < 50 ? 'volume_down' : 'volume_up');
  if (document.activeElement !== $('volume')) $('volume').value = Math.min(settings.overdrive ? 200 : 130, state.volume || 0);
  $('btn-loop').classList.toggle('active', !!settings.loop);
  $('btn-subs').classList.toggle('active', !!state.sid && state['sub-visibility'] !== false);
  const title = S.cleanTitle(state['media-title'] || state.path || '');
  setText($('title'), state.path ? title : 'M4K'); const dt = state.path ? title + ' — M4K' : 'M4K'; if (document.title !== dt) document.title = dt;
  const chs = state['chapter-list'] || [], ch = chs[state.chapter];
  $('chapter-name').textContent = ch ? ch.title : '';
  const q = $('badge-quality');
  if (state.height) { q.textContent = state.height >= 2160 ? '4K' : state.height + 'p'; q.classList.remove('hidden'); }
  else q.classList.add('hidden');
  $('badge-nm4k').classList.toggle('hidden', settings.nm4k === 'off');
  // Keep the welcome/loading cover until the first frame is actually
  // loaded — hiding it on path alone exposed mpv's black idle window
  // (black screen/bar at startup, especially under the top gradient).
  $('welcome').classList.toggle('hidden', !!(state.path && state.__loaded));
  document.body.classList.toggle('no-file', !state.path);
  $('buffering').classList.toggle('hidden',
    !(state['paused-for-cache'] || (state.path && !state.__loaded)));
  // skip pill + remembered opening/ending skip per series
  const pill = $('skip-pill'); let skipTo = null, skipLabel = '';
  const skipType = ch ? S.chapterSkipType(ch.title) : null;
  const skipTargetTime = skipType ? S.skipTarget(chs, state.chapter, dur, skipType) : null; // v3.0.2: last-chapter ending/preview skips to the end
  if (skipType === 'opening') skipLabel = 'Skip Opening';
  else if (skipType === 'ending') skipLabel = 'Skip Ending';
  else if (skipType === 'recap' || skipType === 'preview') skipLabel = 'Skip ' + ch.title;
  if (undoSkip && undoSkip.path === state.path && Date.now() < undoSkip.until) {
    pill.firstChild.textContent = 'Undo ' + undoSkip.label + ' ';
    pill.classList.remove('hidden');
    pill.onclick = () => { const from = undoSkip.from; undoSkip = null;
      api.command('seek', from, 'absolute'); pill.classList.add('hidden'); };
  } else if (skipLabel && skipTargetTime != null) {
    skipTo = skipTargetTime;
    const key = S.seriesKey(state.path, state['media-title'] || state.path);
    const pref = ensurePlayback().skipPrefs[key] || {};
    const autoKey = state.path + '|' + state.chapter + '|' + skipType;
    if ((skipType === 'opening' || skipType === 'ending') && settings.autoSkipRemembered &&
        pref[skipType] && pos <= ch.time + 20 && !autoSkippedChapters.has(autoKey)) {
      autoSkippedChapters.add(autoKey);
      undoSkip = { label: skipLabel, from: ch.time, path: state.path, until: Date.now() + 6000 };
      api.command('seek', skipTo, 'absolute');
      toast(skipLabel.replace('Skip ', 'Skipped ') + ' — remembered for this series');
      pill.firstChild.textContent = 'Undo ' + skipLabel + ' ';
      pill.classList.remove('hidden');
      pill.onclick = () => { const from = ch.time; undoSkip = null;
        api.command('seek', from, 'absolute'); pill.classList.add('hidden'); };
    } else {
      pill.firstChild.textContent = skipLabel + ' ';
      pill.classList.remove('hidden');
      pill.onclick = () => {
        if (skipType === 'opening' || skipType === 'ending') {
          const playback = ensurePlayback();
          playback.skipPrefs[key] = { ...(playback.skipPrefs[key] || {}), [skipType]: true, updated: Date.now() };
          save();
        }
        api.command('seek', skipTo, 'absolute');
      };
    }
  } else pill.classList.add('hidden');
  updateAutoNextCountdown();
  // chapters segments
  const seg = $('seek-chapters');
  const segKey = dur + '|' + chs.map(c => c.time).join(',');
  if (seg.dataset.key !== segKey) { seg.dataset.key = segKey; seg.innerHTML = '';
    if (dur) chs.slice(1).forEach(c => { const d = h('div', 'chapter-seg'); d.style.left = (c.time / dur * 100) + '%'; d.title = (c.title || 'Chapter') + ' · ' + S.fmtTime(c.time); d.dataset.chapter = c.title || ''; seg.appendChild(d); }); }
  if (settings.stats) renderStats();
}
function toggleFileInfoStats() {
  settings.stats = !settings.stats; save(); renderStats();
  toast(settings.stats ? 'File Info & Stats on' : 'File Info & Stats off');
}
function renderStats() {
  const g = (k, f) => { const v = state[k]; return v == null || v === false || v === '' ? '—' : (f ? f(v) : v); };
  const stream = S.isStreamUrl(state.path);
  const tracks = state['track-list'] || [];
  const trackCount = (type) => tracks.filter(t => t.type === type).length;
  const audioParams = state['audio-params'] || {};
  const size = state['file-size'];
  const sizeText = size ? (size >= 1073741824 ? (size / 1073741824).toFixed(2) + ' GB'
    : size >= 1048576 ? (size / 1048576).toFixed(1) + ' MB' : Math.round(size / 1024) + ' KB') : '—';
  $('stats').textContent =
`File Info & Stats
Title     ${state.path ? S.cleanTitle(state['media-title'] || state.path) : '—'}
Source    ${state.path ? (stream ? 'Internet stream' : 'Local file') : '—'}
Location  ${state.path ? S.middleTruncate(state.path, 96) : '—'}
Format    ${g('file-format')}   Size ${sizeText}
Time      ${S.fmtTime(state['time-pos'] || 0)} / ${S.fmtTime(state.duration || 0)}
Video     ${g('width')}×${g('height')}  ${g('video-codec')}  ${g('container-fps', v => v.toFixed(3) + ' fps')}
Audio     ${g('audio-codec')}  ${audioParams['channel-count'] || '—'} ch  ${audioParams.samplerate ? Math.round(audioParams.samplerate / 100) / 10 + ' kHz' : '—'}  ${g('audio-bitrate', v => Math.round(v / 1000) + ' kbps')}
Tracks    Video ${trackCount('video')} · Audio ${trackCount('audio')} · Subtitles ${trackCount('sub')}
Bitrate   ${g('video-bitrate', v => (v / 1e6).toFixed(2) + ' Mbps')}
A/V sync  ${g('avsync', v => (v * 1000).toFixed(1) + ' ms')}
Dropped   ${g('frame-drop-count')} (VO ${g('vo-drop-frame-count')})
Cache     ${g('demuxer-cache-time', v => S.fmtTime(v))}  ${g('cache-buffering-state', v => v + '%')}${state['cache-speed'] ? '  ' + (state['cache-speed'] / 1048576).toFixed(1) + ' MB/s' : ''}
Speed     ${state.speed || 1}x   NM4K ${settings.nm4k}`;
  $('stats').classList.toggle('hidden', !settings.stats);
}
// YouTube Red palette: menu accent is a softer muted red; the timeline alone stays pure #FF0000.
const PALETTES = { youtube:'#d94f4f', orion:'#7c5cff', ocean:'#00a8cc', forest:'#2eb85c', sunset:'#ff7a45', rose:'#ff4d7e' };
let lastIconTheme = null;
function applyTheme() {
  for (const t of ['horizon','modern-compact','modern-mini','glass-cinema','minimal-seekbar',
                   'art-clean','plyr-minimal','fluent','material-you','neon-oled','light-simple'])
    document.body.classList.toggle('theme-' + t, settings.theme === t);
  document.body.dataset.iconStyle = settings.iconStyle || 'filled';
  document.body.dataset.iconTheme = settings.iconTheme || 'material';
  if (lastIconTheme !== settings.iconTheme) { lastIconTheme = settings.iconTheme; applyIconTheme(); }
  seekBarW = 0;
  $('center-controls').classList.toggle('hidden', settings.theme !== 'glass-cinema');
  document.body.dataset.uiTheme = settings.uiTheme || 'oled';
  document.body.dataset.palette = settings.palette || 'youtube';
  const accent = PALETTES[settings.palette] || settings.accent || '#d94f4f';
  document.documentElement.style.setProperty('--accent', accent);
  document.documentElement.style.setProperty('--seekbar-red',
    (settings.palette || 'youtube') === 'youtube' ? '#ff0000' : accent);
  $('clock').style.display = settings.showClock ? '' : 'none';
  $('ends-at').style.display = settings.showEndTime ? '' : 'none';
  $('volume').max = settings.overdrive ? 200 : 130;
  renderStats();
}
setInterval(() => { // clock + ends-at + sleep timer
  const now = new Date();
  $('clock').textContent = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const dur = state.duration || 0, pos = state['time-pos'] || 0;
  $('ends-at').textContent = dur && state.path ? 'Ends at ' + new Date(now.getTime() + (dur - pos) / (state.speed || 1) * 1000)
    .toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  if (sleepDeadline && Date.now() >= sleepDeadline) { sleepDeadline = 0; settings.sleepTimer = 0; api.set('pause', true); toast('Sleep timer: paused'); save(); }
}, 1000);

// ---------- auto-hide ----------
let hideTimer = null;
let lastShowAt = 0;
function showControls() { const now = performance.now();
  if (!document.body.classList.contains('controls-hidden') && now - lastShowAt < 400) return;
  lastShowAt = now;
  document.body.classList.remove('controls-hidden'); clearTimeout(hideTimer);
  // v3.0.2: the skip pill and stats overlay no longer block auto-hide (they sit outside the control bars and stay visible).
  hideTimer = setTimeout(() => { if (S.canAutoHideControls({ hasFile: !!state.path, paused: !!state.pause,
    panelOpen: !$('panel').classList.contains('hidden'), settingsOpen: !$('settings-modal').classList.contains('hidden'),
    streamOpen: !$('stream-modal').classList.contains('hidden'), menuOpen: !$('context-menu').classList.contains('hidden') || !$('context-submenu').classList.contains('hidden') }))
    document.body.classList.add('controls-hidden'); }, 2600); }
document.addEventListener('mousemove', showControls);
document.addEventListener('pointermove', showControls);

// ---------- panels ----------
let panelKind = null, panelGen = 0;
let submenuAnchor = null, submenuCloseTimer = null, submenuGen = 0;
function closeContextSubmenu() { clearTimeout(submenuCloseTimer); submenuGen++;
  $('context-submenu').classList.add('hidden');
  if (submenuAnchor) { submenuAnchor.classList.remove('submenu-open');
    submenuAnchor.setAttribute('aria-expanded', 'false'); submenuAnchor = null; } }
function closeContextMenu() { closeContextSubmenu(); $('context-menu').classList.add('hidden'); }
function closePanel() { panelGen++; const p = $('panel'); p.classList.add('hidden');
  p.classList.remove('episodes-panel'); panelKind = null; closeContextMenu(); }
function openPanel(kind, build) {
  closeStreamDialog(); // modals and panels never stack
  closeContextMenu(); // opening any panel closes the context flyout (v2.7)
  if (panelKind === kind) return closePanel();
  const gen = ++panelGen;
  panelKind = kind; const p = $('panel'); p.classList.remove('episodes-panel');
  const body = panelShell(p); build(body, gen); p.classList.remove('hidden'); showControls();
}
// Panel shell: close button lives in its own header row above the scrolling
// body — never overlays title, items or scrollbar, never scrolls away.
function panelShell(p) {
  p.innerHTML = '';
  const head = h('div', 'panel-head');
  const b = h('button', 'panel-close'); b.append(icon('close')); b.title = 'Close (Esc)';
  b.onclick = (e) => { e.stopPropagation(); closePanel(); };
  head.append(b);
  const body = h('div', 'panel-body');
  // builders flag wide panels on the body (episodes/chapters); mirror to shell
  new MutationObserver(() => p.classList.toggle('episodes-panel', body.classList.contains('episodes-panel')))
    .observe(body, { attributes: true, attributeFilter: ['class'] });
  p.append(head, body); return body;
}
function addPanelClose(p) { return panelShell(p); }
function menuItem(iconName, label, sub, selected, onclick) {
  const b = h('button', 'menu-item' + (selected ? ' selected' : ''));
  b.append(icon(iconName)); const g = h('span', 'grow', label); b.append(g);
  if (sub) b.append(h('span', 'sub', sub));
  if (selected) b.append(icon('check'));
  b.onclick = onclick; return b;
}
function trackLabel(t) {
  return [t.title, t.lang && t.lang.toUpperCase(), t.codec].filter(Boolean).join(' · ') || ('Track ' + t.id);
}

const subOpen = new Set(['tracks']);
function collapsible(id, title, iconName, fill) {
  const wrap = h('div', 'acc' + (subOpen.has(id) ? ' open' : ''));
  const head = h('button', 'acc-head');
  head.append(icon(iconName), h('span', 'grow', title), h('span', 'acc-chev', '▾'));
  const body = h('div', 'acc-body');
  if (subOpen.has(id)) fill(body);
  head.onclick = () => { subOpen.has(id) ? subOpen.delete(id) : subOpen.add(id); subsPanelRefresh(); };
  wrap.append(head, body); return wrap;
}
function subsPanel(p) {
  p.append(h('div', 'panel-title', 'Subtitles'));
  const subs = (state['track-list'] || []).filter(t => t.type === 'sub');
  p.append(collapsible('tracks', 'Tracks', 'subtitles', (b) => {
    b.append(menuItem('closed_caption_disabled', 'Off', '', !state.sid, () => { api.set('sid', 'no'); closePanel(); }));
    subs.forEach(t => b.append(menuItem('subtitles', trackLabel(t), t.external ? 'external' : '', state.sid === t.id,
      () => { api.set('sid', t.id); api.set('sub-visibility', true); closePanel(); })));
    if (!subs.length) b.append(menuItem('info', 'No subtitle tracks in this file', '', false, () => {}));
  }));
  p.append(collapsible('load', 'Custom Subtitle', 'folder_open', (b) => {
    b.append(menuItem('subtitles', 'Load subtitle file…', '.srt .ass .vtt', false, async () => {
      const ok = await api.loadSubDialog();
      if (ok) { toast('Subtitle file loaded'); setTimeout(subsPanelRefresh, 500); }
    }));
  }));
  p.append(collapsible('search', 'Search Online Subtitles', 'smart_display', (b) => fillSubSearch(b)));
  p.append(collapsible('preset', 'Style Preset', 'auto_awesome', (b) => {
    b.append(setChips('subPreset', [['youtube','YouTube'],['netflix','Netflix'],['crunchyroll','Crunchyroll'],['fansub','Fansub Original']],
      (v) => { const pr = S.SUB_PRESETS[v]; Object.assign(settings, { subFont: pr.font, subSize: pr.size, subOutline: pr.outline, subBox: pr.box, subBold: pr.bold }); save(); subsPanelRefresh(); }));
    if (settings.subPreset === 'fansub') b.append(menuItem('auto_awesome', 'Fansub Original: authored ASS styling untouched', '', false, () => {}));
  }));
  p.append(collapsible('font', 'Font', 'settings', (b) => fillSubFont(b)));
  p.append(collapsible('colors', 'Custom Colors', 'auto_awesome', (b) => fillSubColors(b)));
  p.append(collapsible('size', 'Size & Position', 'aspect_ratio', (b) => fillSubSize(b)));
}

function fillSubSearch(box) {
  const info = S.subtitleSearchQuery(state.path || '', state['media-title'] || '');
  const wrap = h('div', 'sub-search');
  const row = h('div', 'sub-search-row');
  const input = h('input'); input.type = 'search'; input.id = 'sub-search-query';
  input.value = info.query || ''; input.placeholder = 'Episode or series name';
  input.title = info.chip ? 'Searching for ' + info.query + ' ' + info.chip : 'Subtitle search query';
  const lang = h('select'); lang.id = 'sub-search-lang';
  for (const [v, label] of [['eng','English'],['ben','Bangla'],['hin','Hindi'],['jpn','Japanese'],['spa','Spanish'],['fre','French'],['ger','German'],['por','Portuguese'],['rus','Russian'],['ara','Arabic']]) {
    const o = h('option', '', label); o.value = v; lang.append(o);
  }
  lang.value = settings.subtitleLanguage || 'eng';
  const btn = h('button', 'primary-btn', 'Search'); btn.id = 'sub-search-btn'; btn.type = 'button';
  row.append(input, lang, btn);
  const status = h('div', 'sub-search-status',
    info.chip ? 'Episode search: ' + info.query + ' ' + info.chip : 'Search OpenSubtitles by episode name.');
  status.id = 'sub-search-status';
  const results = h('div', 'sub-search-results'); results.id = 'sub-search-results';
  wrap.append(row, status, results); box.append(wrap);
  const run = async () => {
    settings.subtitleLanguage = lang.value; save();
    status.textContent = 'Searching OpenSubtitles…'; results.innerHTML = '';
    let r;
    try { r = await api.searchSubtitles(input.value, lang.value); }
    catch { r = { ok: false, error: 'offline', message: 'Could not reach OpenSubtitles. Check your internet connection and try again.' }; }
    if (!r || !r.ok) {
      status.textContent = (r && r.message) || 'Subtitle search failed.';
      if (r && r.error === 'no-key') {
        results.append(menuItem('settings', 'Add API key in Settings → Audio', '', false,
          () => { closePanel(); openSettings('audio'); }));
      }
      return;
    }
    if (!r.results.length) { status.textContent = 'No subtitles found for “' + input.value + '”.'; return; }
    status.textContent = r.results.length + ' subtitle' + (r.results.length === 1 ? '' : 's') + ' found — tap one to download and load.';
    for (const item of r.results) {
      const b = h('button', 'menu-item sub-result');
      b.append(icon('subtitles'));
      const g = h('span', 'grow');
      g.append(h('span', 'sub-result-title', item.release));
      g.append(h('span', 'sub-result-meta',
        [String(item.language || '').toUpperCase(), item.downloads ? item.downloads.toLocaleString() + ' downloads' : '',
         item.rating ? '★ ' + item.rating : '', item.hearingImpaired ? 'HI' : ''].filter(Boolean).join(' · ')));
      b.append(g);
      b.onclick = async () => {
        status.textContent = 'Downloading subtitle…';
        let d;
        try { d = await api.downloadSubtitle(item.fileId, item.release); }
        catch { d = { ok: false, message: 'Could not download that subtitle. Check your connection and try again.' }; }
        status.textContent = (d && d.message) || 'Subtitle download failed.';
        if (d && d.ok) { toast('Subtitle downloaded and loaded'); setTimeout(subsPanelRefresh, 600); }
      };
      results.append(b);
    }
  };
  btn.onclick = run;
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); run(); } });
}
async function galleryPanel(p, gen) {
  p.append(h('div', 'panel-title', 'Screenshot Gallery'));
  p.append(menuItem('folder_open', 'Open Pictures/M4K Folder', '', false,
    () => { api.openScreenshotFolder(); closePanel(); }));
  const grid = h('div', 'gallery-grid'); grid.id = 'gallery-grid'; p.append(grid);
  let shots = [];
  try { shots = await api.listScreenshots() || []; } catch {}
  if (gen !== panelGen || panelKind !== 'gallery') return;
  if (!shots.length) { grid.append(h('div', 'ep-empty', 'No screenshots yet — take one from More Tools')); return; }
  for (const shot of shots) {
    const b = h('button', 'gallery-item'); b.title = shot.file;
    const img = h('img'); img.src = shot.thumb || ''; img.alt = shot.name;
    b.append(img, h('span', '', shot.name));
    b.onclick = () => api.openScreenshot(shot.file);
    grid.append(b);
  }
}

function subsPanelRefresh() { if (panelKind !== 'subs' || $('panel').classList.contains('hidden')) return;
  const p = $('panel'); p.classList.remove('episodes-panel'); subsPanel(addPanelClose(p)); }
function subSlider(label, key, min, max, step, fmt) {
  const r = h('div', 'slider-row'); r.append(h('label', '', label));
  const inp = h('input'); inp.type = 'range'; inp.min = min; inp.max = max; inp.step = step; inp.value = settings[key];
  const v = h('span', 'val', fmt(settings[key]));
  inp.oninput = () => { settings[key] = parseFloat(inp.value); v.textContent = fmt(settings[key]); save(); };
  r.append(inp, v); return r;
}
function fillSubFont(box) {
  const fontOpts = [['Roboto','Roboto'],['Inter','Inter'],['Noto Sans','Noto Sans'],['Georgia','Georgia'],
    ...(settings.customFonts || []).map(f => [f.name, f.name])];
  box.append(setChips('subFont', fontOpts));
  box.append(menuItem('folder_open', 'Add custom font…', '.ttf .otf', false, async () => {
    const added = await api.addFontDialog();
    if (added && added.length) {
      settings.customFonts = [...(settings.customFonts || []).filter(f => !added.some(a => a.file === f.file)), ...added];
      settings.subFont = added[0].name; save(); toast('Font added: ' + added[0].name); subsPanelRefresh();
    }
  }));
  (settings.customFonts || []).forEach(f => box.append(menuItem('close', 'Remove font: ' + f.name, f.file, false, async () => {
    settings.customFonts = await api.removeFont(f.file);
    if (settings.subFont === f.name) settings.subFont = 'Roboto';
    save(); toast('Font removed: ' + f.name); subsPanelRefresh();
  })));
  box.append(switchRow('Bold', '', 'subBold'));
}
function fillSubColors(box) {
  const presets = [['Classic', '#ffffff', '#000000', '#000000'], ['Yellow', '#ffe600', '#000000', '#000000'],
    ['Cyan', '#00e5ff', '#00333a', '#000000'], ['Warm', '#ffd9a0', '#3a2400', '#1a0f00'],
    ['Pink', '#ffb7d5', '#4a0026', '#000000'], ['Green', '#b6ff9e', '#0d3300', '#000000']];
  const prow = h('div', 'chip-row');
  for (const [name, tc, oc, bc] of presets) {
    const c = h('button', 'chip sub-color-preset', name);
    c.style.color = tc; c.style.background = bc; c.style.borderColor = oc;
    c.onclick = () => { Object.assign(settings, { subColor: tc, subOutlineColor: oc, subBoxColor: bc }); save(); subsPanelRefresh(); };
    prow.append(c);
  }
  box.append(prow);
  for (const [label, key] of [['Text color', 'subColor'], ['Outline color', 'subOutlineColor'], ['Background / box color', 'subBoxColor']]) {
    const r = h('div', 'slider-row sub-color-row'); r.append(h('label', '', label));
    const inp = h('input'); inp.type = 'color'; inp.className = 'sub-color-input'; inp.dataset.key = key;
    inp.value = settings[key] || '#ffffff';
    const v = h('span', 'val', (settings[key] || '').toUpperCase());
    inp.oninput = () => { settings[key] = inp.value; v.textContent = inp.value.toUpperCase(); save(); };
    r.append(inp, v); box.append(r);
  }
  box.append(menuItem('restart_alt', 'Reset colors', '', false, () => {
    Object.assign(settings, { subColor: '#ffffff', subOutlineColor: '#000000', subBoxColor: '#000000' });
    save(); subsPanelRefresh();
  }));
}
function fillSubSize(box) {
  box.append(subSlider('Size', 'subSize', 24, 72, 1, v => v));
  box.append(subSlider('Outline', 'subOutline', 0, 5, 0.5, v => v.toFixed(1)));
  box.append(subSlider('Box opacity', 'subBox', 0, 100, 5, v => v + '%'));
  box.append(subSlider('Position', 'subPos', 50, 100, 1, v => v + '%'));
  box.append(subSlider('Delay sync', 'subDelay', -2000, 2000, 50, v => (v > 0 ? '+' : '') + v + 'ms'));
}
function audioPanel(p) {
  p.append(h('div', 'panel-title', 'Audio Track'));
  const tracks = (state['track-list'] || []).filter(t => t.type === 'audio');
  tracks.forEach(t => p.append(menuItem('audiotrack', trackLabel(t), t['audio-channels'] ? t['audio-channels'] + 'ch' : '',
    state.aid === t.id, () => { api.set('aid', t.id); closePanel(); })));
  if (!tracks.length) p.append(menuItem('info', 'No audio tracks', '', false, () => {}));
  p.append(h('div', 'menu-sep'), h('div', 'panel-title', 'Audio Sync'));
  const r = h('div', 'slider-row'); r.append(h('label', '', 'Delay'));
  const inp = h('input'); inp.type = 'range'; inp.min = -2000; inp.max = 2000; inp.step = 50; inp.value = settings.audioSync;
  const v = h('span', 'val', settings.audioSync + 'ms');
  inp.oninput = () => { settings.audioSync = parseFloat(inp.value); v.textContent = settings.audioSync + 'ms'; save(); };
  r.append(inp, v); p.append(r);
}
function speedPanel(p) {
  p.append(h('div', 'panel-title', 'Playback Speed'));
  p.append(chips([0.25,0.5,0.75,1,1.25,1.5,1.75,2,2.5,3].map(v => [v, v + 'x']), () => settings.speed, setSpeed));
  const r = h('div', 'slider-row'); r.append(h('label', '', 'Fine'));
  const inp = h('input'); inp.type = 'range'; inp.min = 0.25; inp.max = 3; inp.step = 0.05; inp.value = settings.speed;
  const v = h('span', 'val', settings.speed.toFixed(2) + 'x');
  inp.oninput = () => { setSpeed(parseFloat(inp.value)); v.textContent = settings.speed.toFixed(2) + 'x'; };
  r.append(inp, v); p.append(r);
  p.append(menuItem('restart_alt', 'Reset to Normal (1.0x)', '', false, () => { setSpeed(1); closePanel(); }));
}
function aspectPanel(p) {
  p.append(h('div', 'panel-title', 'Aspect Ratio & Zoom'));
  p.append(setChips('aspect', [['fit','Fit (Original)'],['fill','Fill'],['stretch','Stretch'],['16:9','16:9'],['4:3','4:3'],['21:9','21:9'],['2.39:1','2.39:1'],['1:1','1:1']]));
  p.append(h('div', 'panel-title', 'Crop Black Bars'));
  p.append(setChips('crop', [['off','Off'],['auto','Auto'],['1.85','1.85:1'],['2.00','2.00:1'],['2.35','2.35:1'],['2.39','2.39:1']]));
  const r = h('div', 'slider-row'); r.append(h('label', '', 'Video Zoom'));
  const inp = h('input'); inp.type = 'range'; inp.min = 1; inp.max = 3; inp.step = 0.05; inp.value = settings.zoom;
  const v = h('span', 'val', settings.zoom.toFixed(2) + 'x');
  inp.oninput = () => { settings.zoom = parseFloat(inp.value); v.textContent = settings.zoom.toFixed(2) + 'x'; save(); };
  r.append(inp, v); p.append(r);
  p.append(menuItem('restart_alt', 'Reset to Normal (Fit)', '', false, () => { settings.aspect = 'fit'; settings.crop = 'off'; settings.zoom = 1; save(); closePanel(); }));
}
const epThumbUrls = new Map(); let epThumbQueue = Promise.resolve();
function queueEpThumb(file, el) {
  const apply = (url) => { if (!url || !el.isConnected) return;
    const img = h('img', 'ep-thumb-img'); img.src = url; img.alt = '';
    el.insertBefore(img, el.firstChild); el.classList.add('loaded'); };
  if (epThumbUrls.has(file)) return apply(epThumbUrls.get(file));
  epThumbQueue = epThumbQueue.then(async () => {
    if (!el.isConnected) return; // panel closed/filtered: skip work
    try { let url = await api.episodeThumb(file);
      if (!url && el.isConnected) { await new Promise(r => setTimeout(r, 2000)); url = await api.episodeThumb(file); }
      if (url) epThumbUrls.set(file, url); apply(url); } catch {}
  });
}
async function episodesPanel(p, gen) {
  p.classList.add('episodes-panel');
  const raw = await api.folderFiles();
  if (gen !== panelGen || panelKind !== 'episodes') return; // superseded while loading
  const files = (raw || []).filter(f => S.isEpisodeVideo(f)).sort(S.naturalCompare);
  const head = h('div', 'ep-head');
  head.append(h('span', 'ep-head-title', 'Episodes'));
  head.append(h('span', 'ep-count', files.length + (files.length === 1 ? ' video' : ' videos')));
  p.append(head);
  let search = null;
  if (files.length > 12) {
    search = h('input', 'ep-search'); search.type = 'search';
    search.placeholder = 'Search episodes…'; search.id = 'ep-search';
    p.append(search);
  }
  const list = h('div', 'ep-list'); list.id = 'ep-list'; p.append(list);
  let currentRow = null;
  function renderList(filter) {
    list.innerHTML = ''; currentRow = null;
    const q = (filter || '').trim().toLowerCase();
    const shown = files.filter(f => {
      if (!q) return true;
      const info = S.parseEpisode(f);
      return f.toLowerCase().includes(q) || info.title.toLowerCase().includes(q) ||
             (info.chip && info.chip.toLowerCase().includes(q));
    });
    if (!shown.length) list.append(h('div', 'ep-empty',
      files.length ? 'No episodes match your search' : 'No other videos in this folder'));
    for (const f of shown) {
      const info = S.parseEpisode(f);
      const current = samePath(f, state.path);
      const row = h('button', 'ep-row' + (current ? ' current' : ''));
      row.dataset.file = f; row.title = info.file;
      const thumb = h('span', 'ep-thumb'); thumb.append(icon('movie'));
      thumb.append(h('span', 'ep-chip' + (info.chip ? '' : ' ep-chip-none'), info.chip || '—'));
      row.append(thumb); queueEpThumb(f, thumb);
      const main = h('span', 'ep-main');
      main.append(h('span', 'ep-title', info.title));
      main.append(h('span', 'ep-file', S.middleTruncate(info.file, 52)));
      row.append(main);
      if (current) { const now = h('span', 'ep-now'); now.append(icon('play_arrow'), h('span', '', 'Now playing')); row.append(now); currentRow = row; }
      row.onclick = () => { api.openFile(f); closePanel(); };
      list.append(row);
    }
    if (currentRow && !q) requestAnimationFrame(() =>
      currentRow.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  }
  renderList('');
  if (search) search.oninput = () => renderList(search.value);
}
function chaptersPanel(p) {
  p.classList.add('episodes-panel');
  const chs = state['chapter-list'] || [];
  const head = h('div', 'ep-head');
  head.append(h('span', 'ep-head-title', 'Chapters'));
  head.append(h('span', 'ep-count', chs.length + (chs.length === 1 ? ' chapter' : ' chapters')));
  p.append(head);
  if (!chs.length) { p.append(h('div', 'ep-empty', 'No chapters in this file')); return; }
  const chList = h('div', 'ep-list ep-chapters'); chList.id = 'ch-list';
  let currentRow = null;
  chs.forEach((c, i) => {
    const row = h('button', 'ep-row ep-ch-row' + (state.chapter === i ? ' current' : ''));
    row.append(h('span', 'ep-chip ep-time-chip', S.fmtTime(c.time)));
    const main = h('span', 'ep-main');
    main.append(h('span', 'ep-title', c.title || ('Chapter ' + (i + 1))));
    row.append(main);
    if (state.chapter === i) { const now = h('span', 'ep-now');
      now.append(icon('play_arrow'), h('span', '', 'Now playing')); row.append(now); currentRow = row; }
    row.onclick = () => { api.command('seek', c.time, 'absolute'); closePanel(); };
    chList.append(row);
  });
  p.append(chList);
  if (currentRow) requestAnimationFrame(() =>
    currentRow.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
}
// Custom Filters: separated zones — Presets / divider / Individual Shaders.
// In the right-click menu this is a Windows-style cascading submenu: hovering
// "Custom Filters" opens it BESIDE the menu; the parent menu stays put.
function shaderLabel(f) {
  return f.replace(/\.glsl$/i, '').replace(/^Anime4K_/, '').replace(/[_-]+/g, ' ').trim();
}
async function fillFilters(p, refresh, onRendered) {
  p.append(h('div', 'panel-title', 'Custom Filters'));
  p.append(h('div', 'panel-title filter-zone', 'Presets'));
  for (const [v, label] of [['off','Off'],['fast','NM4K Fast'],['hq','NM4K HQ']]) {
    const item = menuItem('filter_alt', label, '', settings.nm4k === v, () => {
      settings.nm4k = v; saveNow(); toast('Custom Filters: ' + label); refresh(); });
    item.dataset.nm4k = v; item.classList.add('filter-preset-item'); p.append(item);
  }
  p.append(h('div', 'menu-sep'));
  p.append(h('div', 'panel-title filter-zone', 'Individual Shaders'));
  const all = [...new Set([...S.NM4K.fast, ...S.NM4K.hq])];
  for (const f of all) {
    const on = (settings.customShaders || []).includes(f);
    // auto_awesome is in the bundled icon font; auto_fix_high is NOT — its
    // ligature name rendered as literal "AUTO_FIX_HIGH" text, hiding labels.
    const item = menuItem('auto_awesome', shaderLabel(f), on ? 'On' : 'Off', on, () => {
      settings.customShaders = on
        ? (settings.customShaders || []).filter(x => x !== f)
        : [...(settings.customShaders || []), f];
      saveNow(); refresh(); });
    item.dataset.shader = f; item.title = f; item.classList.add('filter-shader-item'); p.append(item);
  }
  if (onRendered) onRendered();
  const gen = submenuGen;
  userShaderFiles = (await api.userShaders()) || [];
  if (!p.isConnected || (p.id === 'context-submenu' && (gen !== submenuGen || p.classList.contains('hidden')))) return;
  if (p.id !== 'context-submenu' && panelKind !== 'filters') return;
  for (const f of userShaderFiles) {
    const on = (settings.userShaders || []).includes(f);
    const item = menuItem('auto_awesome', shaderLabel(f), on ? 'On' : 'Off', on, () => {
      settings.userShaders = on
        ? (settings.userShaders || []).filter(x => x !== f)
        : [...(settings.userShaders || []), f];
      saveNow(); refresh(); });
    item.dataset.shader = f; item.title = f; item.classList.add('filter-shader-item'); p.append(item);
  }
  if (onRendered) onRendered();
}
function filtersPanel(p) {
  fillFilters(p, () => { panelKind = null; openPanel('filters', filtersPanel); });
}
function positionFiltersSubmenu() {
  const sub = $('context-submenu'), menu = $('context-menu');
  if (!submenuAnchor || sub.classList.contains('hidden')) return;
  const M = document.body.classList.contains('square') ? 8 : 44;
  const mr = menu.getBoundingClientRect(), ar = submenuAnchor.getBoundingClientRect();
  let left = mr.right - 2; // cascade to the right, like Windows desktop menus
  if (left + sub.offsetWidth > innerWidth - M) left = mr.left - sub.offsetWidth + 2;
  sub.style.left = Math.max(M, left) + 'px';
  sub.style.top = Math.max(M, Math.min(ar.top - 8, innerHeight - sub.offsetHeight - M)) + 'px';
}
function openFiltersSubmenu(anchor) {
  clearTimeout(submenuCloseTimer);
  if (submenuAnchor && submenuAnchor !== anchor) {
    submenuAnchor.classList.remove('submenu-open');
    submenuAnchor.setAttribute('aria-expanded', 'false');
  }
  submenuAnchor = anchor; submenuGen++;
  anchor.classList.add('submenu-open'); anchor.setAttribute('aria-expanded', 'true');
  const sub = $('context-submenu'); sub.innerHTML = '';
  const val = anchor.querySelector('.sub');
  if (val) val.textContent = settings.nm4k === 'off' ? 'Off'
    : settings.nm4k === 'fast' ? 'NM4K Fast' : 'NM4K HQ';
  sub.classList.remove('hidden');
  fillFilters(sub, () => openFiltersSubmenu(anchor), positionFiltersSubmenu);
  positionFiltersSubmenu(); showControls();
}
function scheduleCloseSubmenu() {
  clearTimeout(submenuCloseTimer);
  submenuCloseTimer = setTimeout(closeContextSubmenu, 350);
}
function morePanel(p) { fillMore(p); }
function fillMore(p, cascade) {
  p.append(h('div', 'panel-title', 'More Tools'));
  p.append(menuItem('photo_camera', 'Take Screenshot', '', false, async () => {
    const shot = await api.screenshot();
    if (shot && shot.ok === false) { toast('Screenshot failed — play a video first'); closePanel(); return; }
    const name = typeof shot === 'string' ? shot.split(/[\\/]/).pop() : shot.name;
    toast('Screenshot saved to Pictures/M4K: ' + name, shot && shot.thumb);
    closePanel();
  }));
  p.append(menuItem('photo_camera', 'Screenshot Gallery', 'Pictures/M4K', false, () => openPanel('gallery', galleryPanel)));
  p.append(menuItem('content_copy', 'Copy Timecode', S.fmtTime(state['time-pos'] || 0), false,
    () => { api.clipboard(S.fmtTime(state['time-pos'] || 0)); toast('Timecode copied'); closePanel(); }));
  p.append(menuItem('smart_display', 'Open Stream URL…', 'Ctrl+O', false,
    () => { closePanel(); openStreamDialog(); }));
  p.append(menuItem('content_copy', 'Copy Stream URL', '', false,
    () => { if (!state.path) { toast('Nothing playing to copy'); closePanel(); return; }
      api.clipboard(state.path);
      toast(S.isStreamUrl(state.path) ? 'Stream URL copied' : 'File path copied'); closePanel(); }));
  p.append(menuItem('info', 'File Info & Stats', settings.stats ? 'On' : 'Off', settings.stats,
    () => { toggleFileInfoStats(); closePanel(); }));
  p.append(menuItem('folder_open', 'Open File…', '', false, () => { api.openDialog(); closePanel(); }));
  p.append(menuItem('bedtime', 'Sleep Timer', settings.sleepTimer ? settings.sleepTimer + ' min' : 'Off', false, () => {
    closeContextMenu(); const q0 = $('panel'); panelKind = 'sleep'; q0.classList.remove('hidden'); const q = addPanelClose(q0); q.append(h('div', 'panel-title', 'Sleep Timer'));
    q.append(chips([[0,'Off'],[15,'15m'],[30,'30m'],[45,'45m'],[60,'60m']], () => settings.sleepTimer,
      (v) => { settings.sleepTimer = v; sleepDeadline = v ? Date.now() + v * 60000 : 0; save(); toast(v ? `Sleep timer: ${v} min` : 'Sleep timer off'); closePanel(); }));
  }));
  const filtersItem = menuItem('filter_alt', 'Custom Filters',
    settings.nm4k === 'off' ? 'Off' : settings.nm4k === 'fast' ? 'NM4K Fast' : 'NM4K HQ',
    false, () => { if (cascade) openFiltersSubmenu(filtersItem);
      else openPanel('filters', filtersPanel); });
  filtersItem.classList.add('has-submenu');
  filtersItem.setAttribute('aria-haspopup', 'true');
  filtersItem.setAttribute('aria-expanded', 'false');
  filtersItem.append(h('span', 'submenu-arrow', '›'));
  if (cascade) {
    filtersItem.addEventListener('mouseenter', () => openFiltersSubmenu(filtersItem));
    filtersItem.addEventListener('focus', () => openFiltersSubmenu(filtersItem));
  }
  p.append(filtersItem);
  p.append(h('div', 'menu-sep'), h('div', 'panel-title', 'Controls'));
  p.append(menuItem('repeat', 'Loop Video', settings.loop ? 'On' : 'Off', !!settings.loop,
    () => { settings.loop = !settings.loop; save(); render(); closePanel(); }));
  p.append(menuItem('aspect_ratio', 'Aspect & Zoom…', '', false, () => openPanel('aspect', aspectPanel)));
  p.append(menuItem('history', 'Playback Speed…', settings.speed + 'x', false, () => openPanel('speed', speedPanel)));
  p.append(menuItem('playlist_play', 'Episodes…', '', false, () => openPanel('episodes', episodesPanel)));
  p.append(menuItem('video_library', 'Chapters…', '', false, () => openPanel('chapters', chaptersPanel)));
  p.append(menuItem('audiotrack', 'Audio Track…', '', false, () => openPanel('audio', audioPanel)));
  p.append(menuItem('picture_in_picture_alt', 'Picture-in-Picture', '', false, () => { api.window('pip'); closePanel(); }));
  p.append(menuItem('settings', 'Playback Settings…', '', false, () => { closePanel(); openSettings(); }));
  if (cascade) {
    p.querySelectorAll('.menu-item:not(.has-submenu)').forEach(el =>
      el.addEventListener('mouseenter', scheduleCloseSubmenu));
    p.addEventListener('mouseleave', scheduleCloseSubmenu);
    const sub = $('context-submenu');
    sub.onmouseenter = () => clearTimeout(submenuCloseTimer);
    sub.onmouseleave = scheduleCloseSubmenu;
  }
}
function contextMenu(x, y) {
  if (!$('settings-modal').classList.contains('hidden') || !$('stream-modal').classList.contains('hidden')) return; // never stack over a modal
  closePanel(); // context menu replaces any open panel, never stacks on it
  const m = $('context-menu'); m.innerHTML = ''; fillMore(m, true);
  m.classList.remove('hidden');
  const M = document.body.classList.contains('square') ? 10 : 52; // inside frame + shadow room
  m.style.left = Math.max(M, Math.min(x, innerWidth - m.offsetWidth - M)) + 'px';
  m.style.top = Math.max(M, Math.min(y, innerHeight - m.offsetHeight - M)) + 'px';
  showControls();
}

// ---------- settings modal ----------
const TABS = [['general','General','tune'],['video','Video','smart_display'],['audio','Audio','graphic_eq'],['filters','Custom Filters','filter_alt']];
let activeTab = 'general', settingsGen = 0;
function openSettings(tab) { closeStreamDialog(); closePanel(); closeContextMenu(); if (tab) activeTab = tab; $('settings-modal').classList.remove('hidden'); document.body.classList.add('modal-open'); renderSettings(); showControls(); }
function renderSettings() { const gen = ++settingsGen; shortcutCapture = null;
  const tabs = $('settings-tabs'); tabs.innerHTML = '';
  for (const [id, label, ic] of TABS) { const b = h('button', 'tab' + (id === activeTab ? ' selected' : ''));
    b.append(icon(ic), document.createTextNode(label)); b.onclick = () => { activeTab = id; renderSettings(); }; tabs.append(b); }
  const body = $('settings-body'); body.innerHTML = '';
  body.append(resetAllRow(activeTab));
  ({ general: tabGeneral, video: tabVideo, audio: tabAudio, filters: tabFilters })[activeTab](body, gen);
}
function resetAllRow(tab) {
  const label = { general:'General', video:'Video', audio:'Audio', filters:'Custom Filters' }[tab];
  const row = h('div', 'set-row reset-all-row'); const g = h('div', 'grow');
  g.append(h('div', 'name', 'Reset ' + label));
  g.append(h('div', 'desc', 'Restore every ' + label + ' setting above/below to its default. Other tabs are untouched.'));
  row.append(g);
  const btn = h('button', 'chip reset-all-btn', 'Reset All'); btn.id = 'reset-all-' + tab;
  let armed = false, armTimer = null;
  btn.onclick = () => {
    if (!armed) { armed = true; btn.textContent = 'Tap again to reset'; btn.classList.add('selected');
      armTimer = setTimeout(() => { armed = false; btn.textContent = 'Reset All'; btn.classList.remove('selected'); }, 3000); return; }
    clearTimeout(armTimer);
    settings = S.resetTabSettings(settings, tab);
    if (tab === 'general') sleepDeadline = 0;
    save(); applyTheme(); render(); renderSettings();
    toast(label + ' settings reset to defaults');
  };
  row.append(btn); return row;
}

// ---------- Settings: customizable keyboard shortcuts ----------
let shortcutsOpen = false;
let shortcutCapture = null; // {actionId,index,button,inner,message}
function ensureShortcuts() {
  settings.shortcuts = S.normalizeShortcuts(settings.shortcuts);
  return settings.shortcuts;
}
function shortcutMessage(el, text) {
  if (!el) return;
  el.textContent = text || '';
  el.classList.toggle('hidden', !text);
}
function renderShortcutList(inner, message) {
  ensureShortcuts();
  inner.innerHTML = '';
  let lastCategory = '';
  for (const action of S.SHORTCUT_ACTIONS) {
    if (action.category !== lastCategory) {
      lastCategory = action.category;
      inner.append(h('div', 'shortcut-category', lastCategory));
    }
    const row = h('div', 'set-row shortcut-row');
    row.dataset.action = action.id;
    const grow = h('div', 'grow');
    grow.append(h('div', 'name', action.label), h('div', 'desc', action.desc));
    row.append(grow);
    const keys = h('div', 'shortcut-keys');
    const bindings = settings.shortcuts[action.id];
    if (!bindings.length) {
      const none = h('button', 'shortcut-key shortcut-none', 'Not set');
      none.title = 'Click, then press a key or combo';
      none.onclick = () => startShortcutCapture(action, 0, none, inner, message);
      keys.append(none);
    }
    bindings.forEach((binding, index) => {
      const keyBtn = h('button', 'shortcut-key', S.formatShortcut(binding));
      keyBtn.dataset.binding = binding;
      keyBtn.title = 'Click, then press a new key or combo. Backspace clears it.';
      keyBtn.onclick = () => startShortcutCapture(action, index, keyBtn, inner, message);
      keys.append(keyBtn);
    });
    const add = h('button', 'shortcut-add', '+');
    add.title = 'Add another shortcut for ' + action.label;
    add.onclick = () => startShortcutCapture(action, bindings.length, add, inner, message);
    keys.append(add);
    const reset = h('button', 'shortcut-reset');
    reset.append(icon('restart_alt'));
    reset.title = 'Reset ' + action.label + ' shortcut';
    reset.disabled = JSON.stringify(bindings) === JSON.stringify(action.defaults);
    reset.onclick = () => {
      const conflict = action.defaults.map(b => S.findShortcutConflict(settings.shortcuts, b, action.id)).find(Boolean);
      if (conflict) {
        shortcutMessage(message, 'Cannot reset ' + action.label + ': its default key is now used by ' + conflict.label + '. Reset that action or Reset All Shortcuts.');
        return;
      }
      settings.shortcuts[action.id] = [...action.defaults]; save();
      shortcutMessage(message, '');
      renderShortcutList(inner, message);
      toast(action.label + ' shortcut reset');
    };
    keys.append(reset);
    row.append(keys);
    inner.append(row);
  }
  const resetAllRow = h('div', 'set-row shortcut-reset-all-row');
  const rg = h('div', 'grow');
  rg.append(h('div', 'name', 'Reset All Shortcuts'));
  rg.append(h('div', 'desc', 'Restore every keyboard shortcut to its default.'));
  const resetAll = h('button', 'chip', 'Reset All Shortcuts');
  resetAll.id = 'reset-all-shortcuts';
  resetAll.onclick = () => {
    settings.shortcuts = S.normalizeShortcuts(S.DEFAULT_SHORTCUTS); save();
    shortcutMessage(message, '');
    renderShortcutList(inner, message);
    toast('All shortcuts reset');
  };
  resetAllRow.append(rg, resetAll);
  inner.append(resetAllRow);
}
function startShortcutCapture(action, index, button, inner, message) {
  if (shortcutCapture && shortcutCapture.actionId === action.id && shortcutCapture.index === index) {
    shortcutCapture = null;
    shortcutMessage(message, '');
    renderShortcutList(inner, message);
    return;
  }
  shortcutCapture = { actionId: action.id, index, button, inner, message };
  inner.querySelectorAll('.shortcut-key.capturing,.shortcut-add.capturing')
    .forEach(el => el.classList.remove('capturing'));
  button.classList.add('capturing');
  button.textContent = 'Press key…';
  shortcutMessage(message, 'Press a key or combo for ' + action.label + '. Esc cancels, Backspace clears this shortcut.');
  button.focus();
}
document.addEventListener('keydown', (e) => {
  if (!shortcutCapture) return;
  e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
  const capture = shortcutCapture;
  const action = S.SHORTCUT_ACTIONS.find(a => a.id === capture.actionId);
  if (!action) { shortcutCapture = null; return; }
  const key = S.normalizeShortcutKey(e.key);
  if (['control','shift','alt','meta'].includes(key)) return; // wait for the real key
  ensureShortcuts();
  if (key === 'escape' && action.id !== 'close') {
    shortcutCapture = null;
    shortcutMessage(capture.message, '');
    renderShortcutList(capture.inner, capture.message);
    return;
  }
  if ((key === 'backspace' || key === 'delete') && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (capture.index < settings.shortcuts[action.id].length)
      settings.shortcuts[action.id].splice(capture.index, 1);
    shortcutCapture = null; save();
    shortcutMessage(capture.message, '');
    renderShortcutList(capture.inner, capture.message);
    toast(action.label + ' shortcut cleared');
    return;
  }
  const binding = S.shortcutFromEvent(e);
  if (!binding) return;
  if (settings.shortcuts[action.id].includes(binding)) {
    shortcutMessage(capture.message, S.formatShortcut(binding) + ' is already assigned to ' + action.label + '. Press another key or Esc to cancel.');
    return;
  }
  const conflict = S.findShortcutConflict(settings.shortcuts, binding, action.id);
  if (conflict) {
    shortcutMessage(capture.message, S.formatShortcut(binding) + ' is already used by ' + conflict.label + '. Press another key or Esc to cancel.');
    toast('Shortcut conflict: ' + S.formatShortcut(binding) + ' is used by ' + conflict.label);
    return;
  }
  if (capture.index < settings.shortcuts[action.id].length)
    settings.shortcuts[action.id][capture.index] = binding;
  else settings.shortcuts[action.id].push(binding);
  shortcutCapture = null; save(); // live-applied: key handler reads settings.shortcuts every press
  shortcutMessage(capture.message, '');
  renderShortcutList(capture.inner, capture.message);
  toast(action.label + ': ' + S.formatShortcut(binding));
}, true);
function shortcutsSection(b) {
  b.append(section('Keyboard Shortcuts'));
  const acc = h('div', 'accordion' + (shortcutsOpen ? ' open' : ''));
  const head = h('button', 'set-row accordion-head'); head.id = 'shortcuts-head';
  const hg = h('div', 'grow');
  hg.append(h('div', 'name', 'Shortcuts'));
  hg.append(h('div', 'desc', S.SHORTCUT_ACTIONS.length + ' actions — click a key, then press a new key or combo'));
  const chev = h('span', 'accordion-chev');
  head.append(hg, chev);
  head.onclick = () => { shortcutsOpen = !shortcutsOpen; acc.classList.toggle('open', shortcutsOpen); };
  acc.append(head);
  const accBody = h('div', 'accordion-body');
  const accInner = h('div', 'accordion-inner shortcuts-inner');
  const message = h('div', 'shortcut-message hidden'); message.id = 'shortcuts-message';
  const list = h('div', 'shortcuts-list'); list.id = 'shortcuts-list';
  accInner.append(message, list);
  renderShortcutList(list, message);
  accBody.append(accInner); acc.append(accBody); b.append(acc);
}

function tabGeneral(b) {
  b.append(section('Player Theme'));
  const STYLES = [['standard','Standard'],['horizon','Horizon Cinema'],['modern-compact','Modern Compact'],
    ['modern-mini','Modern Mini'],['minimal-seekbar','Minimal Seekbar'],['glass-cinema','Glass Cinema'],
    ['art-clean','Art Clean'],['plyr-minimal','Plyr Minimal'],['fluent','Fluent'],['material-you','Material You'],
    ['neon-oled','Neon OLED'],['light-simple','Light Simple']];
  const gridRow = h('div', 'set-row'); const gg = h('div', 'grow');
  gg.append(h('div', 'name', 'Player Style'));
  gg.append(h('div', 'desc', 'Browse every theme — tap one to apply it live'));
  const grid = h('div', 'style-grid');
  for (const [v, label] of STYLES) {
    const card = h('button', 'style-card style-' + v + (settings.theme === v ? ' selected' : ''));
    const prev = h('div', 'style-prev'); prev.append(h('i', 'sp-bar'), h('i', 'sp-dot'), h('i', 'sp-btns'));
    card.append(prev, h('span', '', label));
    card.onclick = () => { settings.theme = v; save(); renderSettings(); toast('Player style: ' + label); };
    grid.append(card);
  }
  gg.append(grid); gridRow.append(gg); b.append(gridRow);
  b.append(chipRow('Icon Theme', 'Material or Fluent-style player icons', 'iconTheme',
    [['material','Material'],['fluent','Fluent']]));
  b.append(chipRow('Icon Style', 'Filled, outline, or mixed icons', 'iconStyle',
    [['filled','Filled'],['outline','Outline'],['mixed','Mixed']]));
  b.append(section('Appearance'));
  const themeRow = h('div', 'set-row'); const tg = h('div', 'grow');
  tg.append(h('div', 'name', 'Theme')); tg.append(h('div', 'desc', 'SheetSage2-style base for panels and settings'));
  themeRow.append(tg);
  const swatches = h('div', 'swatch-row');
  for (const [v, label, bg] of [['dark','Dark','#171a21'],['oled','OLED','#000000'],['dusk','Dusk','#241a24'],['light','Light','#f2f3f7']]) {
    const sw = h('button', 'swatch' + (settings.uiTheme === v ? ' selected' : ''));
    sw.innerHTML = '<i style="background:' + bg + '"></i><span>' + label + '</span>';
    sw.onclick = () => { settings.uiTheme = v; save(); renderSettings(); };
    swatches.append(sw);
  }
  themeRow.append(swatches); b.append(themeRow);
  const palRow = h('div', 'set-row'); const pg = h('div', 'grow');
  pg.append(h('div', 'name', 'Palette')); pg.append(h('div', 'desc', 'Accent color across chips, switches and icons (timeline stays YouTube red)'));
  palRow.append(pg);
  const palSwatches = h('div', 'swatch-row');
  for (const [v, label] of [['youtube','YouTube Red'],['orion','Orion'],['ocean','Ocean'],['forest','Forest'],['sunset','Sunset'],['rose','Rose']]) {
    const sw = h('button', 'swatch' + (settings.palette === v ? ' selected' : ''));
    sw.innerHTML = '<i style="background:' + PALETTES[v] + '"></i><span>' + label + '</span>';
    sw.onclick = () => { settings.palette = v; save(); renderSettings(); };
    palSwatches.append(sw);
  }
  palRow.append(palSwatches); b.append(palRow);
  b.append(section('Default Player'));
  const dpRow = h('div', 'set-row'); const dpGrow = h('div', 'grow');
  dpGrow.append(h('div', 'name', 'Default Video Player'));
  const dpStatus = h('div', 'desc', 'Checking Windows registration…');
  dpStatus.id = 'default-player-status';
  dpGrow.append(dpStatus);
  dpGrow.append(h('div', 'desc',
    'Make M4K the player for MKV, MP4 and other video files. Windows then asks for one pick in Default Apps — choose M4K there once.'));
  const dpBtns = h('div', 'chip-row');
  const dpMake = h('button', 'chip selected', 'Make M4K Default Player'); dpMake.id = 'btn-make-default';
  const dpRemove = h('button', 'chip', 'Remove M4K Default'); dpRemove.id = 'btn-remove-default';
  const dpShow = (st) => {
    dpStatus.textContent = !st ? 'Status unavailable'
      : st.isDefault ? 'M4K is the default player ✓ (' + st.detail + ')'
      : st.registered ? 'M4K is registered — pick M4K in Windows Default Apps to finish (' + st.detail + ')'
      : 'M4K is not the default player yet (' + st.detail + ')';
  };
  dpMake.onclick = async () => {
    dpStatus.textContent = 'Registering M4K with Windows…';
    const r = await api.makeDefaultPlayer();
    dpShow(r && r.status);
    toast(r && r.ok ? 'M4K registered — pick M4K in the Windows page that opened'
                     : 'Registration had errors — see m4k-debug.log');
  };
  dpRemove.onclick = async () => {
    const r = await api.removeDefaultPlayer();
    dpShow(r && r.status);
    toast('M4K default-player registration removed');
  };
  dpBtns.append(dpMake, dpRemove);
  dpGrow.append(dpBtns);
  dpRow.append(dpGrow); b.append(dpRow);
  if (api.defaultPlayerStatus) api.defaultPlayerStatus().then(dpShow).catch(() => dpShow(null));
  b.append(section('Phone Remote'));
  { const row = h('div', 'set-row'); const g = h('div', 'grow');
    g.append(h('div', 'name', 'M4K Remote'));
    const status = h('div', 'desc', 'Checking remote server…'); status.id = 'remote-status';
    const codeEl = h('div', 'desc', ''); codeEl.id = 'remote-code';
    codeEl.style.cssText = 'font-size:26px;font-weight:700;letter-spacing:6px;margin:4px 0';
    const addr = h('div', 'desc', ''); addr.id = 'remote-address';
    g.append(status, codeEl, addr);
    g.append(h('div', 'desc',
      'On your phone (same Wi-Fi), enter this PC address and pairing code in the M4K Remote app. Regenerating disconnects paired phones.'));
    const btns = h('div', 'chip-row');
    const regen = h('button', 'chip', 'Regenerate Code'); regen.id = 'btn-remote-regenerate';
    btns.append(regen); g.append(btns); row.append(g); b.append(row);
    const showRemote = (info) => {
      if (!status.isConnected) return;
      if (!info) { status.textContent = 'Remote status unavailable'; return; }
      status.textContent = !info.enabled ? 'Remote control is off'
        : info.running ? 'Listening on port ' + info.port + ' · ' +
            (info.clients ? info.clients + ' phone paired' : 'no phone paired')
        : 'Remote server not running (port ' + info.port + ')';
      codeEl.textContent = info.code || '';
      addr.textContent = (info.addresses && info.addresses.length)
        ? info.addresses.map(a => 'ws://' + a + ':' + info.port).join('   ')
        : 'No LAN address found — connect this PC to Wi-Fi/LAN';
    };
    regen.onclick = async () => {
      const info = await api.remoteRegenerate(); showRemote(info);
      toast('New pairing code: ' + (info && info.code));
    };
    if (api.remoteInfo) api.remoteInfo().then(showRemote).catch(() => showRemote(null));
    b.append(switchRow('Remote Control', 'Allow a paired phone on your Wi-Fi to control M4K and this PC mouse', 'remoteEnabled',
      () => setTimeout(() => { if (api.remoteInfo) api.remoteInfo().then(showRemote).catch(() => {}); }, 350)));
  }
  b.append(section('Playback Automation'));
  b.append(switchRow('Auto Next Episode', 'Show a countdown near the end, then play the next episode', 'autoNext', updateAutoNextCountdown));
  b.append(switchRow('Resume Playback', 'Remember where each episode stopped and resume there', 'resumePlayback'));
  b.append(switchRow('Auto-Skip Remembered Openings/Endings', 'After you skip once, skip the same part in later episodes of that series', 'autoSkipRemembered'));
  { const row = h('div', 'set-row'); const g = h('div', 'grow');
    g.append(h('div', 'name', 'Remembered Skips'));
    g.append(h('div', 'desc', 'Forget which series openings/endings M4K auto-skips'));
    const btn = h('button', 'chip', 'Clear Remembered Skips'); btn.id = 'clear-remembered-skips';
    btn.onclick = () => { ensurePlayback().skipPrefs = {}; save(); toast('Remembered skips cleared'); };
    row.append(g, btn); b.append(row); }
  b.append(chipRow('Sleep Timer', 'Automatically pause playback after a set duration', 'sleepTimer',
    [[0,'Off'],[15,'15m'],[30,'30m'],[45,'45m'],[60,'60m']],
    (v) => { sleepDeadline = v ? Date.now() + v * 60000 : 0; }));
  b.append(switchRow('Loop Video', 'Repeat the current file', 'loop'));
  b.append(section('Display & Controls'));
  b.append(switchRow('Show Current Clock', 'Show system clock in top player bar', 'showClock'));
  b.append(switchRow('Show End Time', 'Display estimated time when video will end', 'showEndTime'));
  b.append(switchRow('File Info & Stats', 'Show file/stream details and technical playback stats on screen', 'stats', renderStats));
  shortcutsSection(b);
}
let colorTuningOpen = false; // collapsed by default; stays as Rabby left it while Settings is open
function tabVideo(b) {
  b.append(section('Aspect & Zoom'));
  b.append(chipRow('Aspect Ratio', '', 'aspect', [['fit','Fit (Original)'],['fill','Fill'],['stretch','Stretch'],['16:9','16:9'],['4:3','4:3'],['21:9','21:9'],['2.39:1','2.39:1'],['1:1','1:1']]));
  b.append(chipRow('Crop Black Bars', 'Auto scans the frame and crops the bars out', 'crop',
    [['off','Off'],['auto','Auto'],['1.85','1.85:1'],['2.00','2.00:1'],['2.35','2.35:1'],['2.39','2.39:1']]));
  b.append(sliderRow('Video Zoom', 'Scale video frame up to 3x', 'zoom', 1, 3, 0.05, v => v.toFixed(2) + 'x'));
  b.append(section('Picture Quality'));
  b.append(chipRow('Sharpness Mode', 'Scaling filter used when upscaling', 'sharpness',
    [['spline36','Sharp (Best)'],['lanczos','Sharp'],['mitchell','Balanced (Default)'],['bicubic','Smooth'],['bilinear','Soft']]));
  b.append(switchRow('Smooth Video (60fps)', 'Makes motion appear smoother on high-refresh screens', 'smooth'));
  b.append(chipRow('Smoothing Method', 'Frame interpolation filter', 'smoothMethod',
    [['oversample','Precise'],['mitchell','Balanced'],['linear','Smooth'],['bicubic','Sharp']]));
  b.append(section('Color Tuning'));
  const COLOR_PRESETS = S.COLOR_PRESETS;
  settings.color = S.normalizeColor(settings.color);
  settings.colorPresets = S.normalizeColorPresets(settings.colorPresets);
  const currentPreset = () => S.matchingColorPresetName(settings.color, settings.colorPresets, settings.colorPreset);
  settings.colorPreset = currentPreset();
  // Collapsible dropdown card: header row only until clicked.
  const acc = h('div', 'accordion' + (colorTuningOpen ? ' open' : ''));
  const head = h('button', 'set-row accordion-head'); head.id = 'color-tuning-head';
  const hg = h('div', 'grow');
  hg.append(h('div', 'name', 'Color Tuning'));
  const headDesc = h('div', 'desc', 'Preset: ' + currentPreset() + ' — brightness, contrast, hue and more');
  hg.append(headDesc);
  const chev = h('span', 'accordion-chev'); // CSS chevron: works in Material + Fluent icon themes
  head.append(hg, chev);
  head.onclick = () => { colorTuningOpen = !colorTuningOpen; acc.classList.toggle('open', colorTuningOpen); };
  acc.append(head);
  const accBody = h('div', 'accordion-body');
  const accInner = h('div', 'accordion-inner');
  accBody.append(accInner); acc.append(accBody); b.append(acc);
  const presetRow = h('div', 'set-row'); const pg2 = h('div', 'grow');
  pg2.append(h('div', 'name', 'Preset'));
  pg2.append(h('div', 'desc', 'One-tap looks — then fine-tune with the sliders'));
  presetRow.append(pg2);
  const presetSelect = h('select', 'dropdown'); presetSelect.id = 'color-preset-select';
  presetRow.append(presetSelect);
  accInner.append(presetRow);
  // Save your own preset: tune the sliders, name it, Save Preset. A selected
  // user preset can be renamed or deleted; everything persists in settings.
  const saveRow = h('div', 'set-row'); const sg = h('div', 'grow');
  sg.append(h('div', 'name', 'My Preset'));
  sg.append(h('div', 'desc', 'Save the current sliders as your own preset'));
  saveRow.append(sg);
  const nameInput = h('input', 'dropdown'); nameInput.type = 'text'; nameInput.id = 'color-preset-name';
  nameInput.placeholder = 'Preset name'; nameInput.maxLength = 40;
  nameInput.autocomplete = 'off'; nameInput.spellcheck = false;
  const savePresetBtn = h('button', 'chip selected', 'Save Preset'); savePresetBtn.id = 'color-preset-save';
  const renameBtn = h('button', 'chip', 'Rename'); renameBtn.id = 'color-preset-rename';
  const deleteBtn = h('button', 'chip', 'Delete'); deleteBtn.id = 'color-preset-delete';
  saveRow.append(nameInput, savePresetBtn, renameBtn, deleteBtn);
  accInner.append(saveRow);
  const selectedUserPreset = () => settings.colorPresets.find(x => x.name === currentPreset()) || null;
  const refreshPresetUi = (keepNameInput) => {
    const cur = currentPreset(); settings.colorPreset = cur;
    presetSelect.innerHTML = '';
    for (const k of [...Object.keys(COLOR_PRESETS), ...settings.colorPresets.map(x => x.name), 'Custom']) {
      const opt = h('option', '', k); opt.value = k; presetSelect.append(opt);
    }
    presetSelect.value = cur;
    headDesc.textContent = 'Preset: ' + cur + ' — brightness, contrast, hue and more';
    const mine = selectedUserPreset();
    renameBtn.classList.toggle('hidden', !mine);
    deleteBtn.classList.toggle('hidden', !mine);
    if (!keepNameInput) nameInput.value = mine ? mine.name : '';
  };
  const syncPresetUi = () => refreshPresetUi(true);
  presetSelect.onchange = () => {
    const k = presetSelect.value;
    if (k === 'Custom') { settings.colorPreset = 'Custom'; save(); refreshPresetUi(); return; }
    const preset = S.findColorPreset(k, settings.colorPresets);
    if (!preset) return;
    settings.color = { ...preset.color }; settings.colorPreset = preset.name;
    saveNow(); renderSettings(); toast('Color preset: ' + k);
  };
  const presetNameProblem = (name, exceptId) => {
    if (!name) return 'Type a preset name first';
    if (Object.prototype.hasOwnProperty.call(COLOR_PRESETS, name) || name.toLowerCase() === 'custom')
      return '"' + name + '" is a built-in preset — pick another name';
    if (settings.colorPresets.some(x => x.id !== exceptId && x.name.toLowerCase() === name.toLowerCase()))
      return 'A preset named "' + name + '" already exists';
    return '';
  };
  savePresetBtn.onclick = () => {
    let name = nameInput.value.trim().slice(0, 40);
    if (!name) { // auto-name: My Preset, My Preset 2, ...
      name = 'My Preset'; let n = 2;
      while (presetNameProblem(name, null)) name = 'My Preset ' + (n++);
    }
    const existing = settings.colorPresets.find(x => x.name.toLowerCase() === name.toLowerCase());
    if (!existing) {
      const problem = presetNameProblem(name, null);
      if (problem) { toast(problem); nameInput.focus(); return; }
    }
    const color = S.normalizeColor(settings.color);
    if (existing) { existing.name = name; existing.color = color; }
    else settings.colorPresets = S.normalizeColorPresets([...settings.colorPresets, { name, color }]);
    settings.color = color; settings.colorPreset = name;
    saveNow(); refreshPresetUi(); toast('Color preset saved: ' + name);
  };
  renameBtn.onclick = () => {
    const mine = selectedUserPreset(); if (!mine) return;
    const name = nameInput.value.trim().slice(0, 40);
    const problem = presetNameProblem(name, mine.id);
    if (problem) { toast(problem); nameInput.focus(); return; }
    mine.name = name; settings.colorPreset = name;
    saveNow(); refreshPresetUi(); toast('Color preset renamed: ' + name);
  };
  deleteBtn.onclick = () => {
    const mine = selectedUserPreset(); if (!mine) return;
    settings.colorPresets = settings.colorPresets.filter(x => x.id !== mine.id);
    settings.colorPreset = currentPreset(); // sliders keep their values (now Custom / another match)
    saveNow(); refreshPresetUi(); toast('Color preset deleted: ' + mine.name);
  };
  refreshPresetUi();
  const colorSlider = (label, desc, key, min, max) => {
    const row = h('div', 'set-row'); const g = h('div', 'grow');
    g.append(h('div', 'name', label)); if (desc) g.append(h('div', 'desc', desc)); row.append(g);
    const inp = h('input'); inp.type = 'range'; inp.min = min; inp.max = max; inp.step = 1;
    inp.value = settings.color[key] || 0; inp.dataset.colorKey = key;
    const val = h('span', 'val', String(settings.color[key] || 0));
    inp.oninput = () => { settings.color[key] = parseFloat(inp.value); val.textContent = inp.value; save(); syncPresetUi(); };
    inp.ondblclick = () => { settings.color[key] = 0; inp.value = 0; val.textContent = '0'; save(); syncPresetUi(); };
    inp.title = 'Double-click to reset';
    row.append(inp, val); return row;
  };
  accInner.append(colorSlider('Brightness', '', 'brightness', -100, 100));
  accInner.append(colorSlider('Contrast', '', 'contrast', -100, 100));
  accInner.append(colorSlider('Saturation', '', 'saturation', -100, 100));
  accInner.append(colorSlider('Gamma', '', 'gamma', -100, 100));
  accInner.append(colorSlider('Hue', '', 'hue', -100, 100));
  accInner.append(colorSlider('Sharpness', 'Edge sharpening on top of the scaling filter', 'sharpness', -100, 100));
  accInner.append(colorSlider('Color Temperature', 'Cool \u2190 \u2192 Warm', 'temp', -100, 100));
  accInner.append(colorSlider('Tint', 'Green \u2190 \u2192 Magenta', 'tint', -100, 100));
  accInner.append(colorSlider('Black Level', 'Crush/lift the darkest tones', 'black', 0, 100));
  accInner.append(colorSlider('White Level', 'Pull down the brightest tones', 'white', 0, 100));
  const resetRow = h('div', 'set-row'); const rg = h('div', 'grow');
  rg.append(h('div', 'name', 'Reset Color Tuning'));
  rg.append(h('div', 'desc', 'All sliders back to neutral (double-click a slider to reset just it)'));
  const resetBtn = h('button', 'chip', 'Reset All');
  resetBtn.onclick = () => { settings.color = { ...COLOR_PRESETS.Natural }; settings.colorPreset = 'Natural'; saveNow(); renderSettings(); toast('Color tuning reset'); };
  resetRow.append(rg, resetBtn); accInner.append(resetRow);
  b.append(section('Ambient & HDR'));
  b.append(switchRow('Ambient Mode', 'Blurred glow fills the black bars around the video', 'ambient'));
  b.append(chipRow('Ambient Blur Intensity', '', 'ambientBlur', [[20,'Light'],[50,'Medium'],[80,'Heavy'],[100,'Max']]));
  b.append(chipRow('HDR Style', 'Tone mapping for HDR content on this display', 'hdrStyle',
    [['auto','Auto'],['bt.2390','Balanced'],['mobius','Soft'],['hable','Cinema'],['reinhard','Bright'],['gamma','Vivid'],['clip','Clip']]));
  b.append(switchRow('Auto Brightness', 'Adjusts brightness per scene for better highlights', 'hdrAutoBrightness'));
  b.append(sliderRow('HDR Peak Brightness', 'Used when Auto Brightness is off', 'hdrPeak', 100, 2000, 50, v => v + ' nits'));
  b.append(section('Gradient Smoothing'));
  b.append(chipRow('Fix Color Banding', 'Debanding strength for gradients and dark scenes', 'deband',
    [['off','Off'],['light','Light'],['medium','Medium'],['strong','Strong']]));
  b.append(chipRow('Smoothing Method', 'Dither pattern for smooth gradients', 'dither',
    [['fruit','Balanced'],['ordered','Uniform'],['error-diffusion','Precise'],['no','Off']]));
}
function tabAudio(b) {
  b.append(section('Volume & Loudness'));
  b.append(switchRow('Volume Leveling', 'Boost quiet whispers and compress explosions', 'leveling'));
  b.append(chipRow('Leveling Strength', '', 'levelingStrength', [['light','Light'],['medium','Medium'],['strong','Strong']]));
  b.append(switchRow('Volume Overdrive', 'Allow master volume boost up to 200%', 'overdrive'));
  b.append(section('Sound Profile'));
  b.append(chipRow('Sound Preset', '', 'soundPreset', [['flat','Flat'],['bass','Bass'],['vocal','Vocal'],['cinema','Cinema']]));
  b.append(switchRow('Surround Sound Effect', 'Virtual surround sound for stereo headphones', 'surround'));
  b.append(section('Audio & Subtitles'));
  b.append(sliderRow('Audio Sync', 'Delay audio to match the picture (±100ms steps)', 'audioSync', -2000, 2000, 100, v => (v > 0 ? '+' : '') + v + 'ms'));
  b.append(sliderRow('Subtitle Delay', 'Delay Sync (±100ms steps)', 'subDelay', -2000, 2000, 100, v => (v > 0 ? '+' : '') + v + 'ms'));
  tabAudioSubtitleSearch(b);
}
function tabAudioSubtitleSearch(b) {
  b.append(section('Online Subtitle Search'));
  b.append(chipRow('Subtitle Language', 'Default language for OpenSubtitles search', 'subtitleLanguage',
    [['eng','English'],['ben','Bangla'],['hin','Hindi'],['jpn','Japanese']]));
  const row = h('div', 'set-row'); const g = h('div', 'grow');
  g.append(h('div', 'name', 'OpenSubtitles API Key'));
  g.append(h('div', 'desc', settings.openSubtitlesApiKey
    ? 'Key saved. Online subtitle search is ready.'
    : 'Needed only for online subtitle search. Without a key, M4K explains what to add instead of failing.'));
  const input = h('input', 'dropdown'); input.type = 'password'; input.id = 'opensubtitles-api-key';
  input.placeholder = 'Paste API key'; input.value = settings.openSubtitlesApiKey || '';
  input.autocomplete = 'off'; input.spellcheck = false;
  const btn = h('button', 'chip selected', 'Save Key'); btn.id = 'save-opensubtitles-key';
  btn.onclick = () => { settings.openSubtitlesApiKey = input.value.trim(); saveNow();
    toast(settings.openSubtitlesApiKey ? 'OpenSubtitles API key saved' : 'OpenSubtitles API key cleared');
    renderSettings(); };
  row.append(g, input, btn); b.append(row);
}
async function tabFilters(b, gen) {
  b.append(section('Custom Visual Filters'));
  b.append(chipRow('NM4K', 'Anime upscaling shader chain. Fast is tuned for Intel iGPU; HQ may drop frames.', 'nm4k',
    [['off','Off'],['fast','NM4K Fast'],['hq','NM4K HQ']]));
  b.append(section('Individual Shaders'));
  const all = [...new Set([...S.NM4K.fast, ...S.NM4K.hq])];
  for (const f of all) {
    const row = h('div', 'set-row'); const g = h('div', 'grow');
    g.append(h('div', 'name', f.replace('Anime4K_', '').replace('.glsl', '').replace(/_/g, ' ')));
    g.append(h('div', 'desc', f)); row.append(g);
    const sw = h('label', 'switch'); const inp = h('input'); inp.type = 'checkbox';
    inp.checked = (settings.customShaders || []).includes(f);
    inp.onchange = () => { settings.customShaders = inp.checked
      ? [...(settings.customShaders || []), f] : (settings.customShaders || []).filter(x => x !== f); save(); };
    sw.append(inp, h('i')); row.append(sw); b.append(row);
  }
  b.append(section('Your Shaders'));
  const note = h('div', 'set-row'); const g = h('div', 'grow');
  g.append(h('div', 'name', 'Custom .glsl folder'));
  g.append(h('div', 'desc', 'Drop .glsl shader files into the shaders-custom folder next to M4K.exe, then toggle them here.'));
  note.append(g);
  const openBtn = h('button', 'chip', 'Open folder'); openBtn.onclick = () => api.openUserShaderDir(); note.append(openBtn);
  b.append(note);
  userShaderFiles = (await api.userShaders()) || [];
  if (gen !== settingsGen || activeTab !== 'filters') return; // superseded tab/reset
  if (!userShaderFiles.length) { const r = h('div', 'set-row'); r.append(h('div', 'desc', 'No custom shaders found yet.')); b.append(r); }
  for (const f of userShaderFiles) {
    const row = h('div', 'set-row'); const gg = h('div', 'grow'); gg.append(h('div', 'name', f)); row.append(gg);
    const sw = h('label', 'switch'); const inp = h('input'); inp.type = 'checkbox';
    inp.checked = (settings.userShaders || []).includes(f);
    inp.onchange = () => { settings.userShaders = inp.checked
      ? [...(settings.userShaders || []), f] : (settings.userShaders || []).filter(x => x !== f); save(); };
    sw.append(inp, h('i')); row.append(sw); b.append(row);
  }
}

// ---------- wiring ----------
$('btn-play').onclick = togglePlay;
$('btn-prev').onclick = () => api.playSibling(-1);
$('btn-next').onclick = () => api.playSibling(1);
$('btn-rw').onclick = () => seekRel(-10);
$('btn-ff').onclick = () => seekRel(10);
$('btn-mute').onclick = () => { settings.muted = !settings.muted; api.set('mute', settings.muted); save(); };
$('volume').oninput = (e) => setVolume(parseFloat(e.target.value));
$('btn-loop').onclick = () => { settings.loop = !settings.loop; save(); toast(settings.loop ? 'Loop video on' : 'Loop video off'); render(); };
$('center-play').onclick = () => togglePlay();
$('center-rw').onclick = () => seekRel(-10);
$('center-ff').onclick = () => seekRel(10);
$('btn-subs').onclick = () => openPanel('subs', subsPanel);
$('btn-audio').onclick = () => openPanel('audio', audioPanel);
$('btn-speed').onclick = () => openPanel('speed', speedPanel);
$('btn-aspect').onclick = () => openPanel('aspect', aspectPanel);
$('btn-episodes').onclick = () => openPanel('episodes', episodesPanel);
$('btn-chapters').onclick = () => openPanel('chapters', chaptersPanel);
$('btn-more').onclick = () => openPanel('more', morePanel);
$('btn-settings').onclick = () => openSettings();
const closeSettings = () => { flushSave(); shortcutCapture = null; $('settings-modal').classList.add('hidden');
  if ($('stream-modal').classList.contains('hidden')) document.body.classList.remove('modal-open'); };
// ---------- Open Stream URL ----------
function openStreamDialog() {
  closePanel(); closeContextMenu(); closeSettings();
  const modal = $('stream-modal'), input = $('stream-url'), error = $('stream-error');
  error.textContent = ''; error.classList.add('hidden');
  if (S.isStreamUrl(state.path)) input.value = state.path;
  modal.classList.remove('hidden'); document.body.classList.add('modal-open'); showControls();
  input.focus(); input.select(); requestAnimationFrame(() => { input.focus(); input.select(); });
}
function closeStreamDialog() {
  $('stream-modal').classList.add('hidden');
  if ($('settings-modal').classList.contains('hidden')) document.body.classList.remove('modal-open');
}
function playStreamUrl(raw) {
  const url = S.normalizeStreamUrl(raw);
  const error = $('stream-error');
  if (!url) {
    error.textContent = 'Paste a valid internet stream URL, for example https://example.com/live.m3u8';
    error.classList.remove('hidden'); $('stream-url').focus(); $('stream-url').select();
    return false;
  }
  $('stream-url').value = url;
  closeStreamDialog(); closePanel(); closeContextMenu();
  api.openFile(url); toast('Opening stream…'); showControls();
  return true;
}
$('stream-form').addEventListener('submit', (e) => { e.preventDefault(); playStreamUrl($('stream-url').value); });
$('stream-close').onclick = closeStreamDialog;
$('stream-cancel').onclick = closeStreamDialog;
$('stream-modal').addEventListener('click', (e) => { if (e.target.id === 'stream-modal') closeStreamDialog(); });
$('stream-url').addEventListener('input', () => $('stream-error').classList.add('hidden'));
$('settings-close').onclick = closeSettings;
$('settings-modal').addEventListener('click', (e) => { if (e.target.id === 'settings-modal') closeSettings(); });
$('btn-pip').onclick = () => api.window('pip');
$('btn-fs').onclick = () => api.window('fullscreen');
$('btn-back').onclick = () => api.openDialog();
$('welcome-open').onclick = () => api.openDialog();
$('welcome-stream').onclick = openStreamDialog;
$('next-play-now').onclick = () => { if (nextEpisode) { const n = nextEpisode; $('next-countdown').classList.add('hidden'); api.openFile(n); } };
$('next-cancel').onclick = () => { autoNextCancelledFor = state.path; $('next-countdown').classList.add('hidden'); toast('Auto-play next cancelled'); };
$('win-min').onclick = () => api.window('minimize');
$('win-max').onclick = () => api.window('maximize');
$('win-close').onclick = () => api.window('close');

// seekbar
const seekWrap = $('seek-wrap'); let scrubbing = false, thumbTimer = null, lastThumbAt = -99, thumbReq = 0;
function seekTimeAt(e) { const r = $('seekbar').getBoundingClientRect();
  return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (state.duration || 0); }
let scrubRaf = false, scrubTarget = null;
seekWrap.addEventListener('pointerdown', (e) => { if (e.button !== 0) return;
  scrubbing = true; try { seekWrap.setPointerCapture(e.pointerId); } catch {}
  api.command('seek', seekTimeAt(e), 'absolute'); });
seekWrap.addEventListener('pointermove', (e) => {
  const t = seekTimeAt(e);
  if (scrubbing) { scrubTarget = t;
    if (!scrubRaf) { scrubRaf = true; requestAnimationFrame(() => { scrubRaf = false;
      if (scrubbing && scrubTarget != null) api.command('seek', scrubTarget, 'absolute+keyframes'); }); } }
  const hover = $('seek-hover'); const r = $('seekbar').getBoundingClientRect();
  hover.classList.remove('hidden');
  const half = Math.min(104, r.width / 2);
  hover.style.left = Math.max(half, Math.min(r.width - half, e.clientX - r.left)) + 'px';
  $('seek-hover-time').textContent = S.fmtTime(t);
  const ch = [...(state['chapter-list'] || [])].reverse().find(c => c.time <= t);
  $('seek-hover-chapter').textContent = ch ? ((ch.title || 'Chapter') + ' · ' + S.fmtTime(ch.time)) : '';
  if (Math.abs(t - lastThumbAt) > 2) { lastThumbAt = t; clearTimeout(thumbTimer);
    const req = ++thumbReq;
    thumbTimer = setTimeout(async () => { const img = await api.thumbnail(t);
      if (req !== thumbReq) return; // stale thumbnail for an old hover point
      if (img) { const el = $('seek-thumb'); el.onload = () => $('seek-thumb-wrap').classList.remove('hidden');
        el.onerror = () => $('seek-thumb-wrap').classList.add('hidden');
        if (el.src === img) $('seek-thumb-wrap').classList.remove('hidden'); else el.src = img; }
      else $('seek-thumb-wrap').classList.add('hidden'); // time/chapter only, never a black box
    }, 120); }
});
const endScrub = () => { if (scrubbing && scrubTarget != null) api.command('seek', scrubTarget, 'absolute'); scrubbing = false; scrubTarget = null; };
seekWrap.addEventListener('pointerup', endScrub);
seekWrap.addEventListener('pointercancel', endScrub);
seekWrap.addEventListener('lostpointercapture', endScrub);
window.addEventListener('blur', endScrub);
seekWrap.addEventListener('pointerleave', () => { $('seek-hover').classList.add('hidden');
  thumbReq++; clearTimeout(thumbTimer); lastThumbAt = -99; });

// stage clicks: single = play/pause, double sides = seek, right = context menu
let clickTimer = null;
$('stage').addEventListener('click', (e) => {
  if (!$('panel').classList.contains('hidden') || !$('context-menu').classList.contains('hidden')) {
    closePanel(); closeContextMenu(); return; } // dismiss only, no play toggle
  if (!state.path) return;
  if (clickTimer) { clearTimeout(clickTimer); clickTimer = null;
    if (e.clientX < innerWidth * 0.35) seekRel(-10);
    else if (e.clientX > innerWidth * 0.65) seekRel(10);
    else api.window('fullscreen');
  } else clickTimer = setTimeout(() => { clickTimer = null; if (state.path) togglePlay(); }, 240);
});
document.addEventListener('contextmenu', (e) => { e.preventDefault(); contextMenu(e.clientX, e.clientY); });
document.addEventListener('click', (e) => {
  const path = e.composedPath ? e.composedPath() : [e.target];
  const inside = (id) => path.some(n => n && n.id === id);
  if (!inside('panel') && !inside('bottom') && !inside('context-menu') && !inside('context-submenu') && !inside('stream-modal')) closePanel();
  if (!inside('context-menu') && !inside('context-submenu')) closeContextMenu();
});
let wheelAcc = 0;
document.addEventListener('wheel', (e) => {
  if (e.target.closest('#panel,#settings-modal,#stream-modal,#context-menu,#context-submenu') || !state.path || !e.deltaY) return;
  wheelAcc += e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? innerHeight : 1);
  if (Math.abs(wheelAcc) < 40) return; // trackpad micro-events must not slam volume
  const dir = wheelAcc < 0 ? 5 : -5; wheelAcc = 0;
  setVolume((state.volume || 0) + dir); toast('Volume ' + settings.volume + '%'); }, { passive: true });
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', async (e) => { e.preventDefault();
  // v3.0.0: File.path no longer exists (Electron 32+) -> webUtils via preload.
  // webkitGetAsEntry lives on DataTransferItem, NOT File: the old check was
  // always false, so dropped folders were never detected as folders.
  const dropped = [...e.dataTransfer.files];
  const items = [...(e.dataTransfer.items || [])];
  const paths = dropped.map(f => (api.pathForFile ? api.pathForFile(f) : '') || f.path).filter(Boolean); if (!paths.length) return;
  const hasFolder = items.some(it => {
    try { const entry = it.webkitGetAsEntry && it.webkitGetAsEntry(); return !!(entry && entry.isDirectory); }
    catch { return false; }
  });
  if (hasFolder) { await api.queueDrop(paths); return; } // folder = queue the season
  const ext = (f) => (f.split('.').pop() || '').toLowerCase();
  const fonts = paths.filter(f => S.FONT_EXTS.includes(ext(f)));
  const subs = paths.filter(f => S.SUB_EXTS.includes(ext(f)));
  const videos = paths.filter(f => S.VIDEO_EXTS.includes(ext(f)));
  if (fonts.length) { const added = await api.addFontFiles(fonts);
    if (added && added.length) { settings.customFonts = [...(settings.customFonts || []).filter(f => !added.some(a => a.file === f.file)), ...added];
      settings.subFont = added[0].name; save(); toast('Font added: ' + added[0].name); } }
  for (const sub of subs) { if (await api.loadSubFile(sub)) toast('Subtitle loaded'); }
  if (videos.length > 1) await api.queueDrop(videos);
  else if (videos.length === 1) api.openFile(videos[0]);
  else if (!fonts.length && !subs.length) api.openFile(paths[0]);
});
const SHORTCUT_HANDLERS = {
  togglePlay: () => togglePlay(),
  seekBack: () => seekRel(-10),
  seekForward: () => seekRel(10),
  speedDown: () => setSpeed(Math.max(0.25, +(settings.speed - 0.25).toFixed(2))),
  speedUp: () => setSpeed(Math.min(3, +(settings.speed + 0.25).toFixed(2))),
  volumeUp: () => setVolume((state.volume || 0) + 5),
  volumeDown: () => setVolume((state.volume || 0) - 5),
  mute: () => $('btn-mute').click(),
  toggleSubtitles: () => { const vis = state['sub-visibility'] !== false;
    api.set('sub-visibility', !vis); toast(vis ? 'Subtitles off' : 'Subtitles on'); },
  cycleSubtitle: () => api.command('cycle', 'sub'),
  cycleAudio: () => api.command('cycle', 'audio'),
  subtitleDelayDown: () => { settings.subDelay -= 100; save(); toast('Subtitle delay ' + settings.subDelay + 'ms'); },
  subtitleDelayUp: () => { settings.subDelay += 100; save(); toast('Subtitle delay ' + settings.subDelay + 'ms'); },
  fullscreen: () => api.window('fullscreen'),
  pip: () => api.window('pip'),
  moreTools: () => $('btn-more').click(),
  fileInfoStats: () => toggleFileInfoStats(),
  openStream: () => openStreamDialog(),
  close: () => {
    const panelOpen = !$('panel').classList.contains('hidden');
    const modalOpen = !$('settings-modal').classList.contains('hidden');
    const ctxOpen = !$('context-menu').classList.contains('hidden') || !$('context-submenu').classList.contains('hidden');
    const streamOpen = !$('stream-modal').classList.contains('hidden');
    closePanel(); closeSettings(); closeStreamDialog(); closeContextMenu();
    if (!panelOpen && !modalOpen && !ctxOpen && !streamOpen && isFullscreen) api.window('fullscreen');
  }
};
for (let i = 0; i < 10; i++)
  SHORTCUT_HANDLERS['seekPercent' + i] = () => { if (state.duration) api.command('seek', state.duration * i / 10, 'absolute'); };
document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('button');
  if (b) b.blur(); }); // focused button must not swallow Space
document.addEventListener('keydown', (e) => {
  if (shortcutCapture) return; // capture listener above owns this press
  const binding = S.shortcutFromEvent(e);
  const shortcuts = ensureShortcuts();
  const action = binding && S.SHORTCUT_ACTIONS.find(a => shortcuts[a.id].includes(binding));
  const t = e.target;
  const typing = S.isTypingTarget(t);
  if (typing && (!action || action.id !== 'close')) return; // typing is not a shortcut
  if (!$('stream-modal').classList.contains('hidden') && (!action || action.id !== 'close')) return;
  if (!$('settings-modal').classList.contains('hidden') && action &&
      action.id !== 'close' && action.id !== 'openStream') return;
  if (!action) { showControls(); return; }
  if (e.repeat && !action.repeat) return; // no toggle/fullscreen flapping on hold
  e.preventDefault();
  SHORTCUT_HANDLERS[action.id]();
  showControls();
});
// v2.8 drag/resize: JS total-travel ONLY. The native modal loop
// (SendMessage WM_SYSCOMMAND/WM_NCLBUTTONDOWN) blocked Electron's main
// thread and the app died during/after drag on Rabby's PC (log ended at
// 'native drag start', reproduced 3x) — removed entirely, never block
// the main thread. Total travel moved the window exactly in retest.
// Totals are idempotent, so queued/coalesced updates never double-apply.
let dragSession = 0, dragActive = false;
let resizingTimer = null;
function startDrag(kind, e) {
  if (dragActive || e.isPrimary === false) return; // one pointer owns the drag
  if (isFullscreen) return;
  const el = e.currentTarget, session = ++dragSession;
  const sx = e.screenX, sy = e.screenY;
  let raf = false, last = { dx: 0, dy: 0 }, ended = false;
  dragActive = true;
  try { el.setPointerCapture(e.pointerId); } catch {}
  clearTimeout(resizingTimer);
  if (kind !== 'caption') document.body.classList.add('resizing');
  if (api.dragStart) api.dragStart(kind, session);
  const send = (phase) => { if (api.dragTotal)
    api.dragTotal({ session, kind, dx: last.dx, dy: last.dy, phase }); };
  const move = (ev) => { if (ended || ev.pointerId !== e.pointerId) return;
    last = { dx: ev.screenX - sx, dy: ev.screenY - sy };
    if (!raf) { raf = true; requestAnimationFrame(() => { raf = false; if (!ended) send('move'); }); } };
  // Drag end is GUARANTEED: pointerup/cancel anywhere (window, not just
  // the handle — capture is lost crossing the host layer), mouseup,
  // lostpointercapture, and window blur all end the session exactly once.
  const up = (ev) => { if (ended || (ev && ev.pointerId != null && ev.pointerId !== e.pointerId)) return;
    ended = true; dragActive = false;
    if (ev && typeof ev.screenX === 'number') last = { dx: ev.screenX - sx, dy: ev.screenY - sy };
    send('end');
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('pointercancel', up, true);
    window.removeEventListener('mouseup', up, true);
    window.removeEventListener('blur', up);
    el.removeEventListener('lostpointercapture', up);
    try { el.releasePointerCapture(e.pointerId); } catch {}
    clearTimeout(resizingTimer);
    resizingTimer = setTimeout(() => { if (!dragActive) document.body.classList.remove('resizing'); }, 150); };
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', up, true);
  window.addEventListener('mouseup', up, true);
  window.addEventListener('blur', up);
  el.addEventListener('lostpointercapture', up);
}
$('topbar').addEventListener('pointerdown', (e) => {
  if (e.target.closest('button') || e.button !== 0) return;
  startDrag('caption', e);
});
document.querySelectorAll('.resize-handle').forEach(el => {
  el.addEventListener('pointerdown', (e) => { if (e.button !== 0) return;
    e.preventDefault(); startDrag(el.dataset.edge, e); });
});

// Fluid responsive scaling: --u follows window width continuously (rubbery),
// data-size drives breakpoint compaction. Updated via ResizeObserver + rAF.
let sizeRaf = false;
function applySize(w) {
  seekBarW = 0;
  const u = Math.max(0.68, Math.min(1.08, w / 1280));
  document.documentElement.style.setProperty('--u', u.toFixed(3));
  document.body.dataset.size = w < 560 ? 'xs' : w < 820 ? 's' : w < 1080 ? 'm' : 'l';
}
window.__m4kApplySize = applySize;
new ResizeObserver(() => { if (sizeRaf) return; sizeRaf = true;
  requestAnimationFrame(() => { sizeRaf = false; applySize(innerWidth); }); }).observe(document.body);
applySize(innerWidth);
window.addEventListener('resize', () => applySize(innerWidth)); // sync, no rAF lag on breakpoint compaction

// No click-through: shadow margin receives pointer so resize handles at outer edge always work (v2.9 fix).

// ---------- main -> renderer ----------
function renderRecent(list) { renderContinue();
  const box = $('recent-list'); box.innerHTML = '';
  (list || []).slice(0, 6).forEach(f => { const b = h('button', 'recent-item');
    b.append(icon(S.isStreamUrl(f) ? 'smart_display' : 'history'), h('span', '', S.recentLabel(f))); b.title = f;
    b.onclick = () => api.openFile(f); box.append(b); });
}
api.on('init', (d) => { settings = { ...cloneDefaults(), ...(d.settings||{}) }; settings.color = S.normalizeColor(settings.color); settings.colorPresets = S.normalizeColorPresets(settings.colorPresets); settings.colorPreset = S.matchingColorPresetName(settings.color, settings.colorPresets, settings.colorPreset); ensureShortcuts(); ensurePlayback();
  settings.sleepTimer = 0; sleepDeadline = 0; // v3.0.1: a stored timer silently re-armed on every launch and paused playback
  if (d.loaded && d.file) { state.path = d.file; state.__loaded = true; } // renderer reloaded while a video was playing
  delete settings.showQuality; applyTheme(); renderRecent(d.recent);
  state.volume = settings.volume; state.mute = !!settings.muted; state.speed = settings.speed;
  $('volume').value = Math.min(settings.overdrive ? 200 : 130, settings.volume || 0);
  $('btn-speed').textContent = settings.speed.toFixed(2).replace(/0$/, '') + 'x'; render(); });
const STATS_ONLY_PROPS = new Set(['avsync', 'frame-drop-count', 'vo-drop-frame-count', 'estimated-vf-fps', 'cache-speed',
  'video-bitrate', 'audio-bitrate', 'cache-buffering-state']);
let statsTimer = null;
function scheduleStatsRender() { if (statsTimer || !settings.stats) return;
  statsTimer = setTimeout(() => { statsTimer = null; if (settings.stats) renderStats(); }, 250); }
// mpv runs with --keep-open=yes, which means it PAUSES on the last frame and never sends end-file(eof):
// auto-next / "finished" bookkeeping used to be dead code. eof-reached is the reliable signal; end-file(eof)
// is still handled for completeness, and eofHandledFor makes the two idempotent.
let eofHandledFor = '';
function onPlaybackEnded() {
  const p = state.path;
  if (!p || eofHandledFor === p) return;
  eofHandledFor = p;
  markFinished(p);
  $('next-countdown').classList.add('hidden');
  if (settings.autoNext && !settings.loop && nextEpisode && autoNextCancelledFor !== p) {
    const n = nextEpisode; api.openFile(n);
  }
}
api.on('prop', ({ name, data }) => {
  if (name === 'path' && data && data !== state.path) state.__loaded = false;
  state[name] = data;
  if (name === 'time-pos') saveResume(false);
  if (name === 'pause' && data) saveResume(true);
  if (name === 'eof-reached') { if (data === true) onPlaybackEnded(); else eofHandledFor = ''; }
  // time-pos fires constantly: fast path only, coalesced to animation frames.
  if (name === 'time-pos' || name === 'demuxer-cache-time' || name === 'percent-pos') { scheduleRender(false); scheduleStatsRender(); }
  else if (STATS_ONLY_PROPS.has(name)) scheduleStatsRender();
  else scheduleRender(true); });
api.on('toast', toast);
api.on('recent', renderRecent);
api.on('custom-fonts', (fonts) => { settings.customFonts = fonts || []; });
// Phone-remote changes that live in renderer settings: keep UI + saved
// settings in sync with what the phone just did (main already drove mpv).
api.on('remote-ui', (p) => { if (!p) return;
  if (p.settings) { const keep = { recent: settings.recent, externalSubs: settings.externalSubs,
      customFonts: settings.customFonts, remoteCode: settings.remoteCode,
      openSubtitlesApiKey: settings.openSubtitlesApiKey };
    settings = { ...settings, ...p.settings, ...keep };
    applyTheme(); render(); if (document.body.classList.contains('settings-open')) renderSettings(); }
  if (p.volume != null) setVolume(p.volume);
  if (p.speed != null) setSpeed(p.speed);
  if (p.muted != null) { settings.muted = !!p.muted; save(); render(); }
  if (p.sleepMinutes != null) { settings.sleepTimer = p.sleepMinutes;
    sleepDeadline = p.sleepMinutes ? Date.now() + p.sleepMinutes * 60000 : 0; save();
    toast(p.sleepMinutes ? 'Sleep timer: ' + p.sleepMinutes + ' min (phone)' : 'Sleep timer off'); }
  if ((p.skipType === 'opening' || p.skipType === 'ending') && state.path) {
    const playback = ensurePlayback();
    const key = S.seriesKey(state.path, state['media-title'] || state.path);
    playback.skipPrefs[key] = { ...(playback.skipPrefs[key] || {}), [p.skipType]: true, updated: Date.now() };
    save();
  }
});
let isFullscreen = false;
function applyWindowState(w) {
  isFullscreen = !!w.fullscreen;
  document.body.classList.toggle('pip', !!w.pip);
  document.body.classList.toggle('fullscreen', isFullscreen);
  document.body.classList.toggle('square', w.rounded === false);
  setIcon($('btn-fs').firstElementChild, w.fullscreen ? 'fullscreen_exit' : 'fullscreen');
  $('btn-pip').classList.toggle('active', !!w.pip);
  if (isFullscreen) {
    // Controls visible immediately on entering fullscreen; never inherit a
    // click-through flag or hidden-controls state from windowed mode.
    document.body.classList.remove('controls-hidden');
    showControls();
  } else showControls();
}
window.__m4kWindowState = applyWindowState;
api.on('window-state', applyWindowState);
api.on('file-opened', (f) => {
  if (state.path && state.path !== f) saveResume(true);
  state.path = f; state.__loaded = false; eofHandledFor = '';
  nextEpisode = null; nextEpisodeFor = ''; autoNextCancelledFor = '';
  autoSkippedChapters.clear(); undoSkip = null;
  $('next-countdown').classList.add('hidden');
  render(); showControls();
});
window.addEventListener('beforeunload', () => { saveResume(true); flushSave(); });
api.on('mpv-event', (m) => {
  if (m.event === 'file-loaded') {
    state.__loaded = true; eofHandledFor = ''; closePanel(); closeContextMenu();
    thumbReq++; lastThumbAt = -99;
    const entry = ensurePlayback().resume[state.path];
    if (settings.resumePlayback && entry && entry.pos > 10 &&
        (!state.duration || !S.isFinished(entry.pos, state.duration))) {
      api.command('seek', entry.pos, 'absolute');
      toast('Resumed at ' + S.fmtTime(entry.pos));
    }
    refreshNextEpisode();
    render(); showControls();
  } else if (m.event === 'end-file' && m.reason === 'eof') {
    onPlaybackEnded();
  } else if (m.event === 'end-file' && m.reason === 'error') {
    $('next-countdown').classList.add('hidden');
  }
});

// ---------- mock mode for screenshots/tests ----------
if (mock) {
  const q = new URLSearchParams(location.search);
  settings = { ...cloneDefaults(), volume:85, speed:1.25, customFonts: [{name:'My Custom Font',file:'MyCustom.ttf'}], theme: q.get('theme') || 'standard', stats: q.get('stats') === '1', uiTheme: q.get('ui') || 'oled', palette: q.get('palette') || 'youtube', iconStyle: q.get('icons') || 'filled', iconTheme: q.get('icontheme') || 'material' };
  state = { pause:false, 'time-pos':754, duration:1420, volume:85, mute:false, speed:1, __loaded:true,
    'media-title':'The_Laid-Off_Cheat-Granting_Mage_Becomes_a_Secret_Boss_E05_1080p_HEVC_Dual_Audio.mkv', path:'D:/Anime/The_Laid-Off_Cheat-Granting_Mage_Becomes_a_Secret_Boss_E05_1080p_HEVC_Dual_Audio.mkv',
    width:1920, height:1080, 'video-codec':'hevc', 'audio-codec':'aac', 'container-fps':23.976,
    'demuxer-cache-time':1100, 'video-bitrate':8400000, 'audio-bitrate':192000, avsync:0.004,
    'frame-drop-count':2, 'vo-drop-frame-count':0, 'cache-buffering-state':100, 'file-format':'matroska', 'file-size':734003200, 'audio-params':{'channel-count':2,samplerate:48000}, sid:1, aid:1, chapter:1,
    'track-list':[ {id:1,type:'video',codec:'hevc'}, {id:1,type:'audio',lang:'jpn',codec:'aac','audio-channels':2},
      {id:2,type:'audio',lang:'eng',codec:'aac','audio-channels':2},
      {id:1,type:'sub',lang:'eng',title:'English',codec:'ass'}, {id:2,type:'sub',lang:'eng',title:'Signs & Songs',codec:'ass'} ],
    'chapter-list':[ {title:'Opening',time:0},{title:'Episode',time:90},{title:'Ending',time:1330},{title:'Preview',time:1400} ] };
  document.body.style.background = 'linear-gradient(160deg,#2b3a55 0%,#141a2a 45%,#0a0d16 100%)';
  applyTheme(); render(); showControls();
  const panel = q.get('panel'); document.body.classList.add('mock-shot');
  if (panel === 'settings') { if (q.get('coloropen') === '1') colorTuningOpen = true; if (q.get('shortcutopen') === '1') shortcutsOpen = true; openSettings(q.get('tab') || 'general');
    if (q.get('hoverclose') === '1') $('settings-close').classList.add('force-hover');
    if (q.get('scroll')) setTimeout(() => { $('settings-body').scrollTop = parseInt(q.get('scroll')); }, 60); }
  else if (panel === 'subs') { if (q.get('subopen')) q.get('subopen').split(',').forEach(x => subOpen.add(x)); openPanel('subs', subsPanel); }
  else if (panel === 'more') openPanel('more', morePanel);
  else if (panel === 'episodes') openPanel('episodes', episodesPanel);
  else if (panel === 'chapters') openPanel('chapters', chaptersPanel);
  else if (panel === 'aspect') openPanel('aspect', aspectPanel);
  else if (panel === 'speed') openPanel('speed', speedPanel);
  else if (panel === 'audio') openPanel('audio', audioPanel);
  else if (panel === 'context') contextMenu(430, 92);
  else if (panel === 'context-filters') { contextMenu(250, 92);
    const entry = [...document.querySelectorAll('#context-menu .menu-item')]
      .find(el => el.textContent.includes('Custom Filters'));
    if (entry) openFiltersSubmenu(entry); }
  else if (panel === 'stream') { $('stream-url').value = 'https://example.com/anime/live.m3u8'; openStreamDialog(); }
  else if (panel === 'hover') { const hv = $('seek-hover'); hv.classList.remove('hidden');
    hv.style.left = '50%'; $('seek-hover-time').textContent = '12:34'; $('seek-hover-chapter').textContent = 'Episode';
    const c = document.createElement('canvas'); c.width = 640; c.height = 360; const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 640, 360); grad.addColorStop(0, '#7ec8ff'); grad.addColorStop(.55, '#3a6fd8'); grad.addColorStop(1, '#ffb35c');
    g.fillStyle = grad; g.fillRect(0, 0, 640, 360); g.fillStyle = '#ffffff'; g.beginPath(); g.arc(500, 90, 46, 0, 7); g.fill();
    $('seek-thumb-wrap').classList.remove('hidden'); $('seek-thumb').src = c.toDataURL('image/png'); }
  else if (panel === 'windowed') { document.body.style.background =
      'radial-gradient(900px 600px at 50% 65%,#0e7a6d 0%,#123a5e 45%,#0a1030 100%)'; }
  else if (panel === 'fullscreen') { document.body.classList.add('square'); isFullscreen = true; }
  else if (panel === 'countdown') { state['time-pos'] = 1414; state.duration = 1420;
    nextEpisode = 'D:/Anime/The_Laid-Off_Cheat-Granting_Mage_Becomes_a_Secret_Boss_E06_1080p_HEVC_Dual_Audio.mkv';
    render(); updateAutoNextCountdown(); }
  else if (panel === 'welcome') { state.path = ''; state.__loaded = false;
    settings.playback = { resume: {
      'D:/Anime/Frieren_E11_1080p.mkv': { path:'D:/Anime/Frieren_E11_1080p.mkv', pos:754, dur:1420, title:'Frieren E11', updated:Date.now() },
      'D:/Anime/Jujutsu_Kaisen_E05_1080p.mkv': { path:'D:/Anime/Jujutsu_Kaisen_E05_1080p.mkv', pos:420, dur:1440, title:'Jujutsu Kaisen E05', updated:Date.now() - 60000 },
      'https://example.com/anime/Solo_Leveling_E09.m3u8': { path:'https://example.com/anime/Solo_Leveling_E09.m3u8', pos:900, dur:1380, title:'Solo Leveling E09', updated:Date.now() - 120000 }
    }, skipPrefs: {} };
    render(); renderRecent(['https://example.com/anime/Frieren_E11_1080p.m3u8','D:/Anime/Jujutsu Kaisen - 05.mkv']); renderContinue(); }
}
applyTheme(); render(); showControls();

window.__m4kTest = {
  setState(patch) { Object.assign(state, patch); render(); },
  setSettings(patch) { Object.assign(settings, patch); ensurePlayback(); renderContinue(); render(); },
  renderContinue, refreshNextEpisode, saveResume
};
window.__m4kSetStyle = (theme, iconStyle, iconTheme) => { settings.theme = theme;
  if (iconStyle) settings.iconStyle = iconStyle; if (iconTheme) settings.iconTheme = iconTheme;
  applyTheme(); render(); };
