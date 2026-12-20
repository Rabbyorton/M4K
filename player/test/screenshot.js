'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path'), fs = require('fs');
const shots = [
  ['main-oled-youtube-red', ''],
  ['hover-thumb', '?panel=hover'],
  ['hover-thumb-closeup', '?panel=hover', {x:430,y:430,width:420,height:300}],
  ['settings-general-oled-youtube-red', '?panel=settings&tab=general'],
  ['settings-video-light-ocean', '?panel=settings&tab=video&ui=light&palette=ocean'],
  ['settings-audio-dusk-rose', '?panel=settings&tab=audio&ui=dusk&palette=rose'],
  ['settings-filters-dark-orion', '?panel=settings&tab=filters&ui=dark&palette=orion'],
  ['panel-subs', '?panel=subs'],
  ['panel-subs-colors', '?panel=subs&subopen=colors'],
  ['panel-audio', '?panel=audio'],
  ['panel-more', '?panel=more'],
  ['context-menu', '?panel=context'],
  ['context-filters-submenu', '?panel=context-filters'],
  ['stream-dialog', '?panel=stream'],
  ['settings-shortcuts', '?panel=settings&tab=general&shortcutopen=1&scroll=1280'],
  ['panel-episodes', '?panel=episodes'],
  ['horizon', '?theme=horizon'],
  ['windowed-rounded', '?panel=windowed'],
  ['panel-subs-custom', '?panel=subs'],
  ['settings-close-hover', '?panel=settings&tab=general&hoverclose=1'],
  ['style-standard', ''],
  ['style-horizon', '?theme=horizon'],
  ['style-modern-compact', '?theme=modern-compact'],
  ['style-modern-mini', '?theme=modern-mini'],
  ['style-minimal-seekbar', '?theme=minimal-seekbar'],
  ['style-glass-cinema', '?theme=glass-cinema'],
  ['style-art-clean', '?theme=art-clean'],
  ['style-plyr-minimal', '?theme=plyr-minimal'],
  ['style-fluent', '?theme=fluent&icontheme=fluent'],
  ['style-material-you', '?theme=material-you'],
  ['style-neon-oled', '?theme=neon-oled'],
  ['style-light-simple', '?theme=light-simple'],
  ['style-picker', '?panel=settings&tab=general'],
  ['icons-fluent', '?icontheme=fluent'],
  ['icons-outline', '?icons=outline'],
  ['icons-mixed', '?icons=mixed'],
  ['resize-420', '', {winW:420,winH:300}], ['resize-640', '', {winW:640,winH:400}],
  ['resize-900', '', {winW:900,winH:540}], ['resize-1280', '', {winW:1280,winH:760}],
  ['resize-glass-640', '?theme=glass-cinema', {winW:640,winH:400}],
  ['settings-color-tuning', '?panel=settings&tab=video&scroll=620&coloropen=1'],
  ['settings-color-collapsed', '?panel=settings&tab=video&scroll=430'],
  ['settings-color-expanded', '?panel=settings&tab=video&scroll=430&coloropen=1'],
  ['welcome', '?panel=welcome'],
  ['welcome-continue', '?panel=welcome'],
  ['next-countdown', '?panel=countdown'],
  ['shadow-closeup', '?panel=windowed', {x:0,y:420,width:560,height:340,winW:1360,winH:800}],
  ['windowed-rounded-soft', '?panel=windowed', {winW:1360,winH:800}],
  ['fullscreen-mock', '?panel=fullscreen', {winW:1600,winH:900}],
  ['welcome-small', '?panel=welcome', {winW:640,winH:420}]
];
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const outDir = path.join(__dirname, 'shots'); fs.mkdirSync(outDir, { recursive: true });
  const only = process.argv.slice(2);
  for (const [name, q, clip] of shots.filter(([n]) => !only.length || only.includes(n))) { const W = (clip && clip.winW) || 1280, H = (clip && clip.winH) || 760;
    const win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { sandbox: true } });
    await win.loadURL('file://' + path.join(__dirname, '..', 'src', 'renderer', 'index.html') + q);
    await new Promise(r => setTimeout(r, 700));
    const img = (clip && clip.width) ? await win.webContents.capturePage(clip) : await win.webContents.capturePage();
    fs.writeFileSync(path.join(outDir, name + '.png'), img.toPNG());
    console.log('shot', name); win.destroy(); await new Promise(r => setTimeout(r, 400));
  }
  app.quit();
});
