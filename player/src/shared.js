// M4K shared settings + settings->mpv mapping (own code, used by main, renderer, tests)
(function (root, factory) { if (typeof module === 'object' && module.exports) module.exports = factory(); else root.M4KShared = factory(); })(typeof self !== 'undefined' ? self : this, function () {
'use strict';

// Every keyboard shortcut the renderer actually implements. The Settings
// Shortcuts list is generated from this registry and the key handler looks
// actions up here, so the list cannot drift from real behavior.
const SHORTCUT_ACTIONS=[
  {id:'togglePlay',category:'Playback',label:'Play / Pause',desc:'Start or pause playback',defaults:['space','k'],repeat:false},
  {id:'seekBack',category:'Playback',label:'Seek Back 10 Seconds',desc:'Jump backwards in the video',defaults:['j','arrowleft'],repeat:true},
  {id:'seekForward',category:'Playback',label:'Seek Forward 10 Seconds',desc:'Jump forwards in the video',defaults:['l','arrowright'],repeat:true},
  {id:'speedDown',category:'Playback',label:'Playback Speed Down',desc:'Slow playback by 0.25x',defaults:['['],repeat:true},
  {id:'speedUp',category:'Playback',label:'Playback Speed Up',desc:'Speed playback up by 0.25x',defaults:[']'],repeat:true},
  {id:'volumeUp',category:'Audio & Subtitles',label:'Volume Up',desc:'Raise volume by 5%',defaults:['arrowup'],repeat:true},
  {id:'volumeDown',category:'Audio & Subtitles',label:'Volume Down',desc:'Lower volume by 5%',defaults:['arrowdown'],repeat:true},
  {id:'mute',category:'Audio & Subtitles',label:'Mute / Unmute',desc:'Toggle sound on or off',defaults:['m'],repeat:false},
  {id:'toggleSubtitles',category:'Audio & Subtitles',label:'Show / Hide Subtitles',desc:'Toggle subtitle visibility',defaults:['c'],repeat:false},
  {id:'cycleSubtitle',category:'Audio & Subtitles',label:'Next Subtitle Track',desc:'Cycle through subtitle tracks',defaults:['v'],repeat:false},
  {id:'cycleAudio',category:'Audio & Subtitles',label:'Next Audio Track',desc:'Cycle through audio tracks',defaults:['a'],repeat:false},
  {id:'subtitleDelayDown',category:'Audio & Subtitles',label:'Subtitle Delay -100ms',desc:'Show subtitles earlier',defaults:['z'],repeat:true},
  {id:'subtitleDelayUp',category:'Audio & Subtitles',label:'Subtitle Delay +100ms',desc:'Show subtitles later',defaults:['x'],repeat:true},
  {id:'fullscreen',category:'Window & Tools',label:'Fullscreen',desc:'Enter or leave fullscreen',defaults:['f'],repeat:false},
  {id:'pip',category:'Window & Tools',label:'Picture-in-Picture',desc:'Enter or leave picture-in-picture',defaults:['p'],repeat:false},
  {id:'moreTools',category:'Window & Tools',label:'More Tools Menu',desc:'Open or close the More Tools menu',defaults:['s'],repeat:false},
  {id:'fileInfoStats',category:'Window & Tools',label:'File Info & Stats',desc:'Show or hide file/stream details and playback stats',defaults:['i'],repeat:false},
  {id:'openStream',category:'Window & Tools',label:'Open Stream URL',desc:'Paste and play an internet stream link',defaults:['ctrl+o','ctrl+n'],repeat:false},
  {id:'close',category:'Window & Tools',label:'Close Menu / Exit Fullscreen',desc:'Close the open menu or dialog, or leave fullscreen',defaults:['escape'],repeat:false},
  ...Array.from({length:10},(_,i)=>({id:'seekPercent'+i,category:'Jump To',label:'Seek to '+(i*10)+'%',desc:'Jump to '+(i*10)+'% of the video',defaults:[String(i)],repeat:true}))
];
const DEFAULT_SHORTCUTS=Object.fromEntries(SHORTCUT_ACTIONS.map(a=>[a.id,[...a.defaults]]));
function normalizeShortcutKey(key){
  const k=String(key||'').toLowerCase();
  if(k===' '||k==='spacebar') return 'space';
  if(k==='esc') return 'escape';
  return k;
}
function shortcutFromEvent(e){
  if(!e || ['control','shift','alt','meta'].includes(normalizeShortcutKey(e.key))) return null;
  const parts=[];
  if(e.ctrlKey||e.metaKey) parts.push('ctrl'); // Ctrl on Windows, Cmd on macOS
  if(e.altKey) parts.push('alt');
  if(e.shiftKey) parts.push('shift');
  parts.push(normalizeShortcutKey(e.key));
  return parts.join('+');
}
function formatShortcut(binding){
  return String(binding||'').split('+').map(part=>{
    const names={ctrl:'Ctrl',alt:'Alt',shift:'Shift',space:'Space',escape:'Esc',arrowleft:'←',arrowright:'→',arrowup:'↑',arrowdown:'↓'};
    return names[part] || (part.length===1 ? part.toUpperCase() : part.replace(/^\w/,c=>c.toUpperCase()));
  }).join('+');
}
function normalizeShortcuts(input){
  const out={};
  for(const action of SHORTCUT_ACTIONS){
    const raw=input && Array.isArray(input[action.id]) ? input[action.id] : action.defaults;
    out[action.id]=[...new Set(raw.map(x=>String(x||'').trim().toLowerCase()).filter(Boolean))];
  }
  return out;
}
function findShortcutConflict(shortcuts,binding,exceptActionId){
  const normalized=normalizeShortcuts(shortcuts);
  for(const action of SHORTCUT_ACTIONS){
    if(action.id!==exceptActionId && normalized[action.id].includes(binding)) return action;
  }
  return null;
}

// ---- Color Tuning presets (built-in + user-saved, persisted in settings) ----
const COLOR_KEYS=['brightness','contrast','saturation','gamma','hue','sharpness','temp','tint','black','white'];
const COLOR_PRESETS={
  Natural:{brightness:0,contrast:0,saturation:0,gamma:0,hue:0,sharpness:0,temp:0,tint:0,black:0,white:0},
  Vivid:{brightness:2,contrast:12,saturation:28,gamma:0,hue:0,sharpness:20,temp:0,tint:0,black:4,white:4},
  Cinema:{brightness:-2,contrast:8,saturation:-12,gamma:6,hue:0,sharpness:10,temp:18,tint:0,black:8,white:0},
  'Anime Pop':{brightness:3,contrast:10,saturation:22,gamma:-4,hue:0,sharpness:35,temp:-6,tint:0,black:2,white:6},
  Soft:{brightness:4,contrast:-10,saturation:-14,gamma:8,hue:0,sharpness:-15,temp:12,tint:4,black:0,white:0}};
function normalizeColor(c){
  const out={};
  for(const k of COLOR_KEYS){
    const v=c&&typeof c==='object'?Number(c[k]):NaN;
    const lo=(k==='black'||k==='white')?0:-100;
    out[k]=Number.isFinite(v)?Math.max(lo,Math.min(100,Math.round(v))):0;
  }
  return out;
}
function colorEquals(a,b){ const x=normalizeColor(a),y=normalizeColor(b); return COLOR_KEYS.every(k=>x[k]===y[k]); }
// User presets: [{id,name,color}]. Names are unique (case-insensitive) and
// may not shadow a built-in or 'Custom'; ids stay stable across renames.
function normalizeColorPresets(list){
  if(!Array.isArray(list)) return [];
  const taken=new Set([...Object.keys(COLOR_PRESETS),'custom'].map(n=>n.toLowerCase()));
  const ids=new Set(); const out=[];
  for(const item of list){
    if(!item||typeof item!=='object') continue;
    const name=String(item.name||'').trim().slice(0,40);
    if(!name||taken.has(name.toLowerCase())) continue;
    taken.add(name.toLowerCase());
    let id=String(item.id||'').trim().slice(0,64);
    if(!id||ids.has(id)) id='custom-'+name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');
    let base=id,n=2; while(ids.has(id)) id=base+'-'+(n++);
    ids.add(id);
    out.push({id,name,color:normalizeColor(item.color)});
    if(out.length>=50) break;
  }
  return out;
}
// Name of the preset (built-in first, then user) whose values match exactly,
// honouring `preferred` when several presets share the same values.
function matchingColorPresetName(color,presets,preferred){
  const user=normalizeColorPresets(presets);
  const all=[...Object.entries(COLOR_PRESETS).map(([name,c])=>({name,color:c})),...user];
  const pref=all.find(p=>p.name===preferred);
  if(pref&&colorEquals(color,pref.color)) return pref.name;
  const hit=all.find(p=>colorEquals(color,p.color));
  return hit?hit.name:'Custom';
}
function findColorPreset(name,presets){
  if(Object.prototype.hasOwnProperty.call(COLOR_PRESETS,name))
    return {name,color:{...COLOR_PRESETS[name]},builtin:true};
  const hit=normalizeColorPresets(presets).find(p=>p.name===name);
  return hit?{...hit,color:{...hit.color},builtin:false}:null;
}

const DEFAULTS = {
  theme:'standard', iconStyle:'filled', iconTheme:'material', accent:'#ff0000', uiTheme:'oled', palette:'youtube', volume:100, muted:false, speed:1, loop:false,
  autoNext:true, resumePlayback:true, autoSkipRemembered:true, sleepTimer:0, showClock:true, showEndTime:true,
  aspect:'fit', crop:'off', zoom:1, sharpness:'mitchell', smooth:false, smoothMethod:'oversample',
  ambient:false, ambientBlur:50, stats:false, hdrStyle:'auto', hdrAutoBrightness:true, hdrPeak:1000,
  deband:'light', dither:'fruit',
  leveling:false, levelingStrength:'medium', overdrive:false, soundPreset:'flat', surround:false, audioSync:0,
  nm4k:'off', customShaders:[], userShaders:[],
  subPreset:'youtube', subFont:'Roboto', subSize:42, subOutline:1.5, subBox:75, subPos:100, subDelay:0, subBold:false, subColor:'#ffffff', subOutlineColor:'#000000', subBoxColor:'#000000', subtitleLanguage:'eng', openSubtitlesApiKey:'',
  recent:[], customFonts:[], externalSubs:{}, playback:{resume:{},skipPrefs:{}}, shortcuts:JSON.parse(JSON.stringify(DEFAULT_SHORTCUTS)),
  remoteEnabled:true, remoteCode:'', // phone remote (LAN WebSocket, pairing code generated by main)
  color:{brightness:0,contrast:0,saturation:0,gamma:0,hue:0,sharpness:0,temp:0,tint:0,black:0,white:0},
  colorPreset:'Natural', colorPresets:[] // user-saved Color Tuning presets (persisted; never wiped by tab reset)
};
const NM4K = {
  off:[],
  fast:['Anime4K_Clamp_Highlights.glsl','Anime4K_Restore_CNN_M.glsl','Anime4K_Upscale_CNN_x2_M.glsl','Anime4K_AutoDownscalePre_x2.glsl','Anime4K_AutoDownscalePre_x4.glsl','Anime4K_Upscale_CNN_x2_S.glsl'],
  hq:['Anime4K_Clamp_Highlights.glsl','Anime4K_Restore_CNN_VL.glsl','Anime4K_Upscale_CNN_x2_VL.glsl','Anime4K_AutoDownscalePre_x2.glsl','Anime4K_AutoDownscalePre_x4.glsl','Anime4K_Upscale_CNN_x2_M.glsl']
};
const SUB_PRESETS = {
  youtube:{font:'Roboto',size:42,outline:0,box:75,color:'#ffffff',bold:false,override:'force'},
  netflix:{font:'Inter',size:44,outline:2.5,box:0,color:'#ffffff',bold:true,override:'force'},
  crunchyroll:{font:'Roboto',size:40,outline:3,box:0,color:'#ffffff',bold:true,override:'force'},
  fansub:{font:'Roboto',size:42,outline:1.5,box:0,color:'#ffffff',bold:false,override:'no'}
};
function hexA(hex, alphaPct){ // -> mpv #AARRGGBB
  const a = Math.round(Math.max(0,Math.min(100,alphaPct))/100*255).toString(16).padStart(2,'0');
  return '#' + a + hex.replace('#','');
}
function audioFilterChain(s){
  const parts=[];
  if (s.leveling){
    const m={light:'f=500:g=15:m=5',medium:'f=250:g=31:m=10',strong:'f=150:g=31:m=20'}[s.levelingStrength]||'f=250:g=31:m=10';
    parts.push('dynaudnorm=' + m + ':p=0.95');
  }
  const eq={
    flat:[],
    bass:[['60','6'],['120','4'],['250','1']],
    vocal:[['300','-2'],['1000','2'],['3000','4'],['6000','2']],
    cinema:[['60','5'],['120','3'],['1000','-1'],['4000','2'],['10000','3']]
  }[s.soundPreset]||[];
  for (const [f,g] of eq) parts.push(`equalizer=f=${f}:t=o:w=1:g=${g}`);
  if (s.surround) parts.push(SURROUND_FILTER); // v3.0.2: was stereotools=mode=lr>ms:bal_in=0.6 -> 'Option not found' + M/S-encoded output
  return parts.join(',');
}
// v3.0.2: widen the stereo image by boosting the side channel; softclip guards against clipping.
// (FFmpeg stereotools option names: slev/mlev/softclip/balance_in ... — NOT bal_in.)
const SURROUND_FILTER='lavfi=[stereotools=slev=1.6:softclip=1]';
// Crop to aspect ratio r, centred, for ANY source aspect: whichever dimension exceeds the target is cut.
// Old form crop=iw:iw/r failed ("height too big") on sources wider than r (e.g. 2.39:1 -> 1.85).
// min(a,b) is written as (a+b-abs(a-b))/2 so the expression contains no commas (commas break mpv's vf parser).
function cropFilter(r){
  if(!(r>1 && r<10)) return '';
  return `lavfi=[crop=w=(iw+ih*${r}-abs(iw-ih*${r}))/2:h=(ih+iw/${r}-abs(ih-iw/${r}))/2]`;
}
// Which time "Skip <chapter>" should seek to. Falls back to the end of the file when an ending/preview
// is the LAST chapter (there is no next chapter to jump to). null = no skip button.
function skipTarget(chapters,index,duration,type){
  const ch=chapters&&chapters[index]; if(!ch||!(ch.time>=0)) return null;
  const next=chapters[index+1];
  if(next&&typeof next.time==='number'&&next.time>ch.time) return next.time;
  if((type==='ending'||type==='preview')&&duration>ch.time+1) return duration;
  return null;
}
// Controls auto-hide unless the user is in the middle of something. The skip pill and stats overlay are
// NOT blockers: they live outside the control bars and stay visible while the bars hide.
function canAutoHideControls(ui){
  return !!(ui&&ui.hasFile&&!ui.paused&&!ui.panelOpen&&!ui.settingsOpen&&!ui.streamOpen&&!ui.menuOpen);
}
// Returns list of [property, value] to set on mpv for the given settings.
// shaderDir: absolute path to bundled shaders folder; userShaderDir for custom .glsl
function settingsToProps(s, shaderDir, userShaderDir){
  const P=[];
  const set=(k,v)=>P.push([k,v]);
  set('volume', s.volume); set('mute', !!s.muted); set('speed', s.speed);
  set('loop-file', s.loop ? 'inf' : 'no');
  // aspect / zoom
  const aspectMap={fit:[-1,0,'yes'],fill:[-1,1,'yes'],stretch:[-1,0,'no'],'16:9':[16/9,0,'yes'],'4:3':[4/3,0,'yes'],'21:9':[21/9,0,'yes'],'2.39:1':[2.39,0,'yes'],'1:1':[1,0,'yes']};
  const a=aspectMap[s.aspect]||aspectMap.fit;
  set('video-aspect-override', a[0]); set('panscan', a[1]); set('keepaspect', a[2]);
  set('video-zoom', Math.log2(Math.max(0.25, s.zoom||1)));
  // crop black bars (auto handled separately by screenshot analysis in main)
  // video filters: crop + color tuning share one vf chain (lavfi wrapper —
  // plain escaped-comma crop strings are a fatal parse error in mpv, proven)
  const vfParts=[];
  if (s.crop!=='off' && s.crop!=='auto') { const f=cropFilter(parseFloat(s.crop)); if (f) vfParts.push(f); }
  const c = normalizeColor(s.color);
  set('brightness',c.brightness); set('contrast',c.contrast); set('saturation',c.saturation);
  set('gamma',c.gamma); set('hue',c.hue); set('sharpen',c.sharpness/20); // mpv sharpen ~ -1..1+ scale
  const lavfi=[];
  if (c.temp) lavfi.push('colortemperature=temperature=' + Math.round(6500 - c.temp*25)); // + = warmer
  if (c.tint) lavfi.push('colorbalance=gm=' + (-c.tint*0.003).toFixed(3)); // + = magenta, - = green
  if (c.black || c.white) { const lo=Math.round(c.black*0.5), hi=Math.round(255-c.white*0.5);
    lavfi.push(`lutyuv=y='clip((val-${lo})*255/${Math.max(1,hi-lo)},0,255)'`); }
  if (lavfi.length) vfParts.push('lavfi=[' + lavfi.join(',') + ']');
  set('vf', vfParts.join(','));
  // sharpness / scaling
  set('scale', s.sharpness); set('cscale', s.sharpness==='bilinear'?'bilinear':'mitchell');
  set('scale-antiring', s.sharpness==='spline36'||s.sharpness==='lanczos' ? 0.6 : 0);
  // smooth video
  set('interpolation', s.smooth?'yes':'no');
  set('video-sync', s.smooth?'display-resample':'audio');
  set('tscale', s.smoothMethod||'oversample');
  // ambient mode (gpu-next border background)
  set('border-background', s.ambient?'blur':'none');
  // HDR
  set('tone-mapping', s.hdrStyle||'auto');
  set('hdr-compute-peak', s.hdrAutoBrightness ? 'yes' : 'auto'); // v3.0.0: 'hdr-peak' is not an mpv option (silently ignored)
  set('target-peak', s.hdrAutoBrightness ? 'auto' : (s.hdrPeak||1000));
  // color banding / dither
  const deb={off:null,light:[1,24,12,0],medium:[2,35,16,0],strong:[4,64,20,8]}[s.deband];
  if (deb){ set('deband','yes'); set('deband-iterations',deb[0]); set('deband-threshold',deb[1]); set('deband-range',deb[2]); set('deband-grain',deb[3]); }
  else set('deband','no');
  set('dither', s.dither||'fruit'); set('dither-depth','auto');
  // audio
  set('volume-max', s.overdrive?200:130);
  set('af', audioFilterChain(s));
  set('audio-delay', (s.audioSync||0)/1000);
  // subtitles
  const preset = SUB_PRESETS[s.subPreset]||SUB_PRESETS.youtube;
  set('sub-ass-override', preset.override);
  set('embeddedfonts','yes');
  if (preset.override==='force'){
    set('sub-font', s.subFont||preset.font);
    set('sub-font-size', s.subSize||preset.size);
    set('sub-border-size', s.subOutline!=null?s.subOutline:preset.outline);
    set('sub-border-style', (s.subBox>0)?'background-box':'outline-and-shadow');
    set('sub-back-color', hexA(s.subBoxColor||'#000000', s.subBox!=null?s.subBox:preset.box));
    set('sub-border-color', hexA(s.subOutlineColor||'#000000',100));
    set('sub-color', hexA(s.subColor||preset.color,100));
    set('sub-bold', s.subBold?'yes':'no');
    set('sub-shadow-offset', 1);
  }
  set('sub-pos', s.subPos!=null?s.subPos:100);
  set('sub-delay', (s.subDelay||0)/1000);
  // shaders: NM4K preset + individual toggles + user shaders
  const join=(dir,f)=> dir ? (dir.replace(/[\\/]+$/,'') + '/' + f) : ('~~/shaders/'+f);
  let shaders=(NM4K[s.nm4k]||[]).map(f=>join(shaderDir,f));
  for (const f of (s.customShaders||[])) { const p=join(shaderDir,f); if(!shaders.includes(p)) shaders.push(p); }
  for (const f of (s.userShaders||[])) shaders.push(join(userShaderDir,f));
  set('glsl-shaders', shaders);
  return P;
}
const STREAM_PROTOCOLS=['http:','https:','rtsp:','rtmp:','rtmps:','udp:','srt:'];
function normalizeStreamUrl(input){
  let text=String(input||'').trim();
  if(!text || /\s/.test(text)) return null;
  // Convenient paste form: example.com/live.m3u8 (but never turn a Windows
  // drive path such as D:\\Anime\\file.mkv into a URL).
  if(!/^[a-z][a-z0-9+.-]*:/i.test(text)){
    if(!/^(?:localhost|(?:[a-z0-9-]+\.)+[a-z]{2,})(?::\d+)?(?:[/?#]|$)/i.test(text)) return null;
    text='https://'+text;
  }
  let url;
  try{ url=new URL(text); }catch{ return null; }
  if(!STREAM_PROTOCOLS.includes(url.protocol.toLowerCase()) || !url.hostname) return null;
  return url.href;
}
function isStreamUrl(value){ return !!normalizeStreamUrl(value) && /^[a-z][a-z0-9+.-]*:\/\//i.test(String(value||'').trim()); }
function streamLabel(value){
  const normalized=normalizeStreamUrl(value);
  if(!normalized) return cleanTitle(value);
  const url=new URL(normalized);
  const parts=url.pathname.split('/').filter(Boolean);
  let leaf=parts.length?parts[parts.length-1]:'';
  try{ leaf=decodeURIComponent(leaf); }catch{}
  if(/^(watch|live|embed|video)$/i.test(leaf)) leaf='';
  const title=leaf?cleanTitle(leaf):'';
  return title && title!=='M4K' ? title : url.hostname.replace(/^www\./i,'');
}
function recentLabel(value){ return isStreamUrl(value)?streamLabel(value):cleanTitle(value); }
function addRecent(list,item,limit){
  const value=String(item||'').trim();
  if(!value) return Array.isArray(list)?[...list]:[];
  return [value,...(Array.isArray(list)?list:[]).filter(x=>x!==value)].slice(0,limit||12);
}
// Only strip REAL media extensions: the old /\.[a-z0-9]{2,4}$/ also ate '.E05' or '.2024' from names like 'Show.E05'.
const KNOWN_EXT_RE=/\.(mkv|mp4|avi|mov|webm|m4v|ts|wmv|flv|mpg|mpeg|3gp|m2ts|mts|ogv|ogm|rmvb|vob|divx|asf|f4v|srt|ass|ssa|vtt|sub|smi|ttml|mp3|flac|aac|m4a|ogg|opus|wav|mka|m3u8|m3u|mpd|ism|f4m|mxf|wtv|y4m|ivf|mk3d|ac3|eac3|dts|wma|ape|wv|tta)$/i;
function stripExt(s){ return String(s).replace(KNOWN_EXT_RE,''); }
function cleanTitle(name){
  if(!name) return 'M4K';
  if(isStreamUrl(name)) return streamLabel(name);
  let t=stripExt(String(name).split(/[\\/]/).pop());
  t=t.replace(/[\[\(][^\]\)]*[\]\)]/g,' ').replace(/[._]+/g,' ')
     .replace(/\b(1080p|720p|480p|2160p|4k|x264|x265|hevc|h264|h265|web[- ]?dl|webrip|bluray|bdrip|aac|flac|10bit|multi|dual audio|esubs?|subs?)\b/gi,' ')
     .replace(/\s{2,}/g,' ').trim();
  return t||'M4K';
}
function fmtTime(sec){
  if(sec==null||!isFinite(sec)||sec<0) sec=0;
  sec=Math.floor(sec); const h=Math.floor(sec/3600),m=Math.floor(sec%3600/60),s=sec%60;
  const mm=h?String(m).padStart(2,'0'):String(m), ss=String(s).padStart(2,'0');
  return h?`${h}:${mm}:${ss}`:`${mm}:${ss}`;
}
function middleTruncate(str,max){
  str=String(str||''); max=max||56;
  if(str.length<=max) return str;
  const keep=max-1, head=Math.ceil(keep*0.55), tail=keep-head;
  return str.slice(0,head)+'…'+str.slice(str.length-tail);
}
// Parse episode info from a filename: SxxExx, 1x05, EP/Episode N, E05,
// ' - 05', [05], trailing numbers. Returns {season,episode,chip,title}.
function parseEpisode(name){
  const file=String(name||'').split(/[\\/]/).pop();
  let base=stripExt(file);
  let season=null, episode=null, m=null;
  const patterns=[
    /(?<![A-Za-z0-9])S(\d{1,2})[ ._-]*E(\d{1,3})(?![0-9])/i,
    /(?<![A-Za-z0-9])(\d{1,2})x(\d{1,3})(?![0-9])/,
    /(?<![A-Za-z0-9])EP(?:ISODE)?[ ._-]*(\d{1,3})(?![0-9])/i,
    /(?<![A-Za-z0-9])E(\d{1,3})(?![0-9])/i,
    /\[(\d{1,3})\]/,
    /\s-\s(\d{1,3})(?:v\d)?\b/,
    /[ ._-](\d{1,3})(?:v\d)?(?:[ ._-]|$)/
  ];
  for(let i=0;i<patterns.length;i++){
    m=base.match(patterns[i]);
    if(!m) continue;
    if(i===0||i===1){ season=parseInt(m[1],10); episode=parseInt(m[2],10); }
    else episode=parseInt(m[1],10);
    if(episode>=1900) { episode=null; season=null; m=null; continue; } // a year, not an episode
    break;
  }
  let title=base;
  if(m) title=title.replace(m[0],' ');
  title=title.replace(/[\[\(][^\]\)]*[\]\)]/g,' ')
    .replace(/[._]+/g,' ')
    .replace(/\b(1080p|720p|480p|2160p|4k|x264|x265|hevc|h264|h265|web[- ]?dl|webrip|bluray|bdrip|aac|flac|10bit|multi|dual audio|esubs?|subs?|season\s*\d+)\b/gi,' ')
    .replace(/\s*-\s*$/,'').replace(/^\s*-\s*/,'')
    .replace(/\s{2,}/g,' ').trim();
  if(!title) title=cleanTitle(file);
  const chip=episode==null?null:((season!=null?'S'+String(season).padStart(2,'0'):'')+'E'+String(episode).padStart(2,'0'));
  return {season,episode,chip,title,file};
}
const EPISODE_VIDEO_EXTS=['mkv','mp4','avi','mov','webm','m4v','ts','wmv','flv','3gp','m2ts','ogv','rmvb','vob'];
function isEpisodeVideo(name){
  const ext=String(name||'').split('.').pop().toLowerCase();
  return EPISODE_VIDEO_EXTS.includes(ext); // no .mp3/.mpg/.mpeg audio-ish clutter
}
const SUB_EXTS=['srt','ass','ssa','vtt','sub','smi','ttml'];
const FONT_EXTS=['ttf','otf','ttc'];
const VIDEO_EXTS=['mkv','mp4','avi','mov','webm','m4v','ts','wmv','flv','mpg','mpeg','3gp','m2ts','ogv','rmvb','vob'];

// ---- resume / continue watching / remembered skips ----
function normalizePlayback(input){
  const src=input&&typeof input==='object'?input:{};
  return {
    resume:src.resume&&typeof src.resume==='object'&&!Array.isArray(src.resume)?src.resume:{},
    skipPrefs:src.skipPrefs&&typeof src.skipPrefs==='object'&&!Array.isArray(src.skipPrefs)?src.skipPrefs:{}
  };
}
function isFinished(pos,dur){ return !!(dur>0 && pos>0 && (pos/dur>=0.95 || dur-pos<=20)); }
function resumeEntry(path,pos,dur,title,updated){
  if(!path || !(pos>10) || !(dur>0) || isFinished(pos,dur)) return null;
  return {path:String(path),pos:Math.round(pos*10)/10,dur:Math.round(dur*10)/10,
    title:String(title||recentLabel(path)),updated:updated||Date.now()};
}
function continueItems(playback,limit){
  const resume=normalizePlayback(playback).resume;
  return Object.values(resume)
    .filter(e=>e&&e.path&&e.pos>10&&e.dur>0&&!isFinished(e.pos,e.dur))
    .map(e=>({...e,progress:Math.max(0,Math.min(1,e.pos/e.dur)),remaining:Math.max(0,e.dur-e.pos)}))
    .sort((a,b)=>(b.updated||0)-(a.updated||0))
    .slice(0,limit||8);
}
function seriesKey(path,title){
  const info=parseEpisode(title||path||'');
  let base=(info.title||cleanTitle(title||path||'')).toLowerCase()
    .replace(/[^a-z0-9]+/g,' ').trim();
  if(!base) base=recentLabel(path||'').toLowerCase();
  if(isStreamUrl(path)){
    try{ return new URL(path).hostname.replace(/^www\./,'')+'|'+base; }catch{}
  }
  const parts=String(path||'').split(/[\\/]/).filter(Boolean);
  const folder=parts.length>1?parts[parts.length-2].toLowerCase():'';
  return (folder?folder+'|':'')+base;
}
function chapterSkipType(title){
  const t=String(title||'');
  if(/opening|intro|\bop\b/i.test(t)) return 'opening';
  if(/ending|outro|\bed\b|credits/i.test(t)) return 'ending';
  if(/recap/i.test(t)) return 'recap';
  if(/preview/i.test(t)) return 'preview';
  return null;
}
function naturalCompare(a,b){ return String(a).localeCompare(String(b),undefined,{numeric:true,sensitivity:'base'}); }
function sortQueue(files){
  return [...new Set((files||[]).filter(Boolean))].sort(naturalCompare);
}
function subtitleSearchQuery(path,title){
  const info=parseEpisode(title||path||'');
  return {query:info.title||cleanTitle(title||path||''),season:info.season,episode:info.episode,chip:info.chip};
}

// ---- Default player registration (Settings -> General, in-app) ----
// Pure reg.exe argument construction, unit-tested. HKCU only, no admin.
// Windows protects the final UserChoice, so after registering we open
// Default Apps for Rabby's one pick — registration makes M4K appear there.
const DEFAULT_PLAYER_EXTS=['mkv','mp4','avi','mov','webm','m4v','ts','wmv','flv','mpg','mpeg','3gp'];
function defaultPlayerRegCommands(exePath){
  const cmds=[
    ['add','HKCU\\Software\\Classes\\M4K.Video','/ve','/d','M4K Video','/f'],
    ['add','HKCU\\Software\\Classes\\M4K.Video\\DefaultIcon','/ve','/d','"'+exePath+'",0','/f'],
    ['add','HKCU\\Software\\Classes\\M4K.Video\\shell\\open\\command','/ve','/d','"'+exePath+'" "%1"','/f'],
    ['add','HKCU\\Software\\M4K\\Capabilities','/v','ApplicationName','/d','M4K','/f'],
    ['add','HKCU\\Software\\M4K\\Capabilities','/v','ApplicationDescription','/d','M4K - modern anime video player','/f']
  ];
  for(const ext of DEFAULT_PLAYER_EXTS){
    cmds.push(['add','HKCU\\Software\\M4K\\Capabilities\\FileAssociations','/v','.'+ext,'/d','M4K.Video','/f']);
    cmds.push(['add','HKCU\\Software\\Classes\\.'+ext+'\\OpenWithProgids','/v','M4K.Video','/d','','/f']);
  }
  cmds.push(['add','HKCU\\Software\\RegisteredApplications','/v','M4K','/d','Software\\M4K\\Capabilities','/f']);
  return cmds;
}
function removeDefaultPlayerRegCommands(){
  const cmds=[
    ['delete','HKCU\\Software\\Classes\\M4K.Video','/f'],
    ['delete','HKCU\\Software\\M4K','/f'],
    ['delete','HKCU\\Software\\RegisteredApplications','/v','M4K','/f']
  ];
  for(const ext of DEFAULT_PLAYER_EXTS)
    cmds.push(['delete','HKCU\\Software\\Classes\\.'+ext+'\\OpenWithProgids','/v','M4K.Video','/f']);
  return cmds;
}
// Parse `reg query ... /v ProgId` output -> ProgId string or null.
function parseRegProgId(output){
  const m=String(output||'').match(/ProgId\s+REG_SZ\s+(\S+)/);
  return m?m[1]:null;
}
// Playback Settings tabs -> setting keys each tab owns (Reset All per tab).
const TAB_RESET_KEYS={
  general:['theme','iconTheme','iconStyle','uiTheme','palette','accent','autoNext','resumePlayback','autoSkipRemembered','sleepTimer','loop','showClock','showEndTime','stats','shortcuts'],
  video:['aspect','crop','zoom','sharpness','smooth','smoothMethod','color','colorPreset','ambient','ambientBlur','hdrStyle','hdrAutoBrightness','hdrPeak','deband','dither'],
  audio:['leveling','levelingStrength','overdrive','soundPreset','surround','audioSync','subDelay','subPreset','subFont','subSize','subOutline','subBox','subPos','subBold','subColor','subOutlineColor','subBoxColor','subtitleLanguage'],
  filters:['nm4k','customShaders','userShaders']
};
// Reset only one tab's keys to defaults (deep-copied); other tabs untouched.
function resetTabSettings(settings,tab){
  const out={...settings};
  for(const k of (TAB_RESET_KEYS[tab]||[])){
    const d=DEFAULTS[k];
    out[k]=d&&typeof d==='object'?JSON.parse(JSON.stringify(d)):d;
  }
  return out;
}
// Bounds for a JS total-travel drag: start bounds + TOTAL pointer travel
// (idempotent — queued/coalesced totals can never double-apply).
function applyDragTotal(start,kind,dx,dy,aspect){
  const b={...start};
  if(kind==='caption'){ b.x+=dx; b.y+=dy; return b; }
  // Minimums MUST equal the BrowserWindow minWidth/minHeight (560x380). With smaller values here Electron clamped the
  // size but x/y were computed for the unclamped one, so dragging the left/top edge made the window slide away.
  const MINW=560, MINH=380;
  if(kind.includes('e')) b.width=Math.max(MINW,start.width+dx);
  if(kind.includes('s')) b.height=Math.max(MINH,start.height+dy);
  if(kind.includes('w')) b.width=Math.max(MINW,start.width-dx);
  if(kind.includes('n')) b.height=Math.max(MINH,start.height-dy);
  if(aspect){ if(kind==='n'||kind==='s') b.width=Math.max(MINW,Math.round(b.height*aspect));
              else b.height=Math.max(MINH,Math.round(b.width/aspect)); }
  // anchor the OPPOSITE edge after the aspect correction (corner drags used to drift)
  if(kind.includes('w')) b.x=start.x+(start.width-b.width);
  if(kind.includes('n')) b.y=start.y+(start.height-b.height);
  return b;
}
function isTypingTarget(t){ // range/checkbox/button focus must NOT block shortcuts (v2.9.2: volume slider ate Space/arrows)
  if(!t) return false; if(t.isContentEditable) return true;
  if(t.tagName==='TEXTAREA'||t.tagName==='SELECT') return true;
  if(t.tagName==='INPUT') return !/^(range|checkbox|radio|button|submit|reset|file|color)$/.test(String(t.type||'text').toLowerCase());
  return false; }
return {isTypingTarget,DEFAULTS,COLOR_KEYS,COLOR_PRESETS,normalizeColor,normalizeColorPresets,colorEquals,matchingColorPresetName,findColorPreset,TAB_RESET_KEYS,resetTabSettings,NM4K,SUB_PRESETS,settingsToProps,audioFilterChain,cleanTitle,fmtTime,hexA,VIDEO_EXTS,SUB_EXTS,FONT_EXTS,parseEpisode,middleTruncate,isEpisodeVideo,EPISODE_VIDEO_EXTS,DEFAULT_PLAYER_EXTS,defaultPlayerRegCommands,removeDefaultPlayerRegCommands,parseRegProgId,applyDragTotal,STREAM_PROTOCOLS,normalizeStreamUrl,isStreamUrl,streamLabel,recentLabel,addRecent,SHORTCUT_ACTIONS,DEFAULT_SHORTCUTS,normalizeShortcutKey,shortcutFromEvent,formatShortcut,normalizeShortcuts,findShortcutConflict,normalizePlayback,isFinished,resumeEntry,continueItems,seriesKey,chapterSkipType,naturalCompare,sortQueue,subtitleSearchQuery,cropFilter,SURROUND_FILTER,skipTarget,canAutoHideControls};
});
