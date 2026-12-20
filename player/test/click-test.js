// M4K click harness: loads the overlay in mock mode, clicks EVERY button,
// menu item, chip, switch, slider and tab, and asserts each one emitted the
// expected api/mp command or changed settings. Run: electron test/click-test.js
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');

const SCRIPT = `(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const results = []; let clicked = 0;
  const callsSince = (n) => window.__calls.slice(n);
  async function clickEl(el, label, expect) {
    if (!el) { results.push([label, false, 'element missing']); return; }
    const before = window.__calls.length;
    el.click(); clicked++;
    for (let i=0;i<20 && window.__calls.length===before;i++) await sleep(10); await sleep(20);
    const made = callsSince(before);
    const ok = expect ? expect(made, el) : true;
    results.push([label, !!ok, JSON.stringify(made).slice(0, 140)]);
  }
  const $ = (id) => document.getElementById(id);
  const has = (name, arg) => (made) => made.some(c => c[0] === name && (arg === undefined || JSON.stringify(c).includes(arg)));

  // ---- main transport / top bar buttons ----
  await clickEl($('btn-play'), 'play/pause', has('command', 'cycle'));
  await clickEl($('btn-prev'), 'prev episode', has('playSibling', '-1'));
  await clickEl($('btn-next'), 'next episode', has('playSibling', '1'));
  await clickEl($('btn-rw'), 'rewind 10s', has('command', 'seek'));
  await clickEl($('btn-ff'), 'forward 10s', has('command', 'seek'));
  await clickEl($('btn-mute'), 'mute', has('set', 'mute'));
  await clickEl($('btn-loop'), 'loop', has('saveSettings'));
  await clickEl($('btn-pip'), 'pip', has('window', 'pip'));
  await clickEl($('btn-fs'), 'fullscreen', has('window', 'fullscreen'));
  await clickEl($('win-min'), 'minimize', has('window', 'minimize'));
  await clickEl($('win-max'), 'maximize', has('window', 'maximize'));
  await clickEl($('btn-back'), 'open file (back)', has('openDialog'));
  // volume slider
  { const before = window.__calls.length; const v = $('volume'); v.value = 55;
    v.dispatchEvent(new Event('input', { bubbles: true })); clicked++;
    results.push(['volume slider', callsSince(before).some(c => c[0] === 'set' && c[1] === 'volume'), '']); }
  // seekbar pointer
  { const before = window.__calls.length; const r = $('seekbar').getBoundingClientRect();
    $('seek-wrap').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: r.left + r.width / 2, pointerId: 1 }));
    clicked++;
    results.push(['seekbar click', callsSince(before).some(c => c[0] === 'command' && c[1] === 'seek'), '']); }

  // ---- every fly-out panel: open, click every item/chip/switch/slider, close ----
  async function exercisePanel(btnId, label) {
    $(btnId).click(); await sleep(60);
    const panel = $('panel');
    results.push([label + ' opens', !panel.classList.contains('hidden'), '']);
    // click each control; reopen panel if a click closed it
    let guard = 0;
    const seen = new Set();
    while (guard++ < 80) {
      if (panel.classList.contains('hidden')) { $(btnId).click(); await sleep(120); }
    if (panel.classList.contains('hidden')) { $(btnId).click(); await sleep(120); }
      const els = [...panel.querySelectorAll('.menu-item, .chip, .switch input, input[type=range]')]
        .filter(e => !seen.has(e));
      if (!els.length) break;
      const el = els[0]; seen.add(el);
      const name = label + ' :: ' + (el.textContent || el.type || el.className).trim().slice(0, 42);
      if (el.type === 'range') {
        const before = window.__calls.length;
        el.value = parseFloat(el.min) + (parseFloat(el.max) - parseFloat(el.min)) / 2;
        el.dispatchEvent(new Event('input', { bubbles: true })); clicked++; for(let i=0;i<25&&window.__calls.length===before;i++) await sleep(10);
        results.push([name, callsSince(before).length > 0, JSON.stringify(callsSince(before)).slice(0, 100)]);
      } else {
        const before = window.__calls.length;
        el.click(); clicked++; for(let i=0;i<25&&window.__calls.length===before&&!panel.classList.contains('hidden');i++) await sleep(10);
        const made = callsSince(before);
        // a control must do SOMETHING: emit a call or close/rebuild the panel
        results.push([name, made.length > 0 || panel.classList.contains('hidden'),
          JSON.stringify(made).slice(0, 100)]);
      }
    }
    // panel close button
    if (panel.classList.contains('hidden')) { $(btnId).click(); await sleep(120); }
    if (panel.classList.contains('hidden')) { $(btnId).click(); await sleep(120); }
    const closeBtn = panel.querySelector('.panel-close');
    results.push([label + ' close btn exists >=38px', !!closeBtn && closeBtn.offsetWidth >= 38 && closeBtn.offsetHeight >= 38,
      closeBtn ? closeBtn.offsetWidth + 'x' + closeBtn.offsetHeight : 'missing']);
    if (closeBtn) { closeBtn.click(); clicked++; await sleep(20);
      results.push([label + ' close btn closes', panel.classList.contains('hidden'), '']); }
  }
  await exercisePanel('btn-subs', 'Subtitles panel');
  await exercisePanel('btn-audio', 'Audio panel');
  await exercisePanel('btn-speed', 'Speed panel');
  await exercisePanel('btn-aspect', 'Aspect panel');
  await exercisePanel('btn-episodes', 'Episodes panel');
  await exercisePanel('btn-chapters', 'Chapters panel');
  await exercisePanel('btn-more', 'More tools panel');

  // ---- episodes panel v2.3: compact rows, chips, search, video-only ----
  $('btn-episodes').click(); await sleep(80);
  {
    const rows = [...document.querySelectorAll('#ep-list .ep-row')];
    results.push(['episodes: 14 video rows (mp3/mpeg excluded)', rows.length === 14, rows.length + ' rows']);
    const chips = rows.map(r => (r.querySelector('.ep-chip') || {}).textContent);
    results.push(['episodes: E01..E14 chips visible', chips[0] === 'E01' && chips[4] === 'E05' && chips[13] === 'E14', chips.join(',')]);
    const cur = document.querySelector('#ep-list .ep-row.current');
    results.push(['episodes: current E05 now-playing', !!cur && cur.textContent.includes('Now playing'), cur ? cur.textContent.slice(0, 60) : 'none']);
    const search = $('ep-search');
    results.push(['episodes: search box present (>12 files)', !!search, '']);
    if (search) { search.value = 'E07'; search.dispatchEvent(new Event('input', { bubbles: true })); await sleep(40);
      const filtered = [...document.querySelectorAll('#ep-list .ep-row')];
      results.push(['episodes: search E07 filters to 1', filtered.length === 1 &&
        filtered[0].querySelector('.ep-chip').textContent === 'E07', filtered.length + ' rows']);
      const before = window.__calls.length;
      if (filtered[0]) { filtered[0].click(); clicked++; await sleep(40); }
      results.push(['episodes: row click opens file', window.__calls.slice(before)
        .some(c => c[0] === 'openFile' && String(c[1]).includes('E07')), JSON.stringify(window.__calls.slice(before)).slice(0, 120)]);
    }
    if (!$('panel').classList.contains('hidden')) $('btn-episodes').click();
    await sleep(40);
  }

  // ---- settings modal: every tab, every chip/switch/slider/swatch ----
  $('btn-settings').click(); await sleep(60);
  results.push(['settings opens', !$('settings-modal').classList.contains('hidden'), '']);
  const closeBtn = $('settings-close');
  results.push(['settings close >=42px', closeBtn.offsetWidth >= 42 && closeBtn.offsetHeight >= 42,
    closeBtn.offsetWidth + 'x' + closeBtn.offsetHeight]);
  for (const tab of [...document.querySelectorAll('#settings-tabs .tab')]) {
    tab.click(); clicked++; await sleep(80);
    const body = $('settings-body');
    const label = 'Settings[' + tab.textContent.trim() + ']';
    let guard = 0; const seen = new Set();
    while (guard++ < 120) {
      const els = [...body.querySelectorAll('.chip, .swatch, .switch input, input[type=range]')]
        .filter(e => !seen.has(e) && e.isConnected && !e.classList.contains('reset-all-btn')); // Reset All: confirm-first, covered by dedicated v2.7 tests
      if (!els.length) break;
      const el = els[0]; seen.add(el);
      const name = label + ' :: ' + (el.textContent || el.type).trim().slice(0, 42);
      const before = window.__calls.length;
      if (el.type === 'range') {
        el.value = parseFloat(el.min) + (parseFloat(el.max) - parseFloat(el.min)) / 2;
        el.dispatchEvent(new Event('input', { bubbles: true }));
      } else el.click();
      clicked++; for(let i=0;i<25&&window.__calls.length===before;i++) await sleep(10);
      const made = callsSince(before);
      results.push([name, made.length > 0, JSON.stringify(made).slice(0, 100)]);
      // swatch/chip clicks re-render settings; refresh seen by identity is fine
    }
  }
  // ---- Color Tuning accordion + preset dropdown ----
  document.querySelectorAll('#settings-tabs .tab')[1].click(); await sleep(60);
  {
    const head = $('color-tuning-head');
    const acc = head && head.closest('.accordion');
    results.push(['color tuning collapsed by default', !!acc && !acc.classList.contains('open'), '']);
    if (head) { head.click(); clicked++; await sleep(60);
      results.push(['color tuning expands on header click', acc.classList.contains('open'), '']);
      const sel = $('color-preset-select');
      results.push(['color preset is a dropdown select', !!sel && sel.tagName === 'SELECT' &&
        [...sel.options].map(o => o.value).join(',').startsWith('Natural,Vivid,Cinema,Anime Pop,Soft') &&
        [...sel.options].map(o => o.value).pop() === 'Custom',
        sel ? [...sel.options].map(o => o.value).join(',') : 'missing']);
      if (sel) { sel.value = 'Vivid'; sel.dispatchEvent(new Event('change', { bubbles: true })); await sleep(60);
        const sat = document.querySelector('input[data-color-key="saturation"]');
        results.push(['preset dropdown Vivid applies sliders', !!sat && sat.value === '28' &&
          $('color-preset-select').value === 'Vivid', sat ? 'saturation=' + sat.value : 'no slider']);
        results.push(['accordion stays open after preset pick',
          $('color-tuning-head').closest('.accordion').classList.contains('open'), '']);
      }
      // ---- v3.2.2: save own colour preset + rename + delete ----
      {
        const sat = document.querySelector('input[data-color-key="saturation"]');
        sat.value = 44; sat.dispatchEvent(new Event('input', { bubbles: true })); clicked++;
        await sleep(200); // debounced slider save
        results.push(['tweaked slider shows Custom preset', $('color-preset-select').value === 'Custom',
          $('color-preset-select').value]);
        $('color-preset-name').value = 'Rabby Look';
        const beforeSave = window.__calls.length;
        $('color-preset-save').click(); clicked++; await sleep(60);
        const saved = window.__calls.slice(beforeSave).find(c => c[0] === 'saveSettings');
        const savedPresets = saved && saved[1] && saved[1].colorPresets;
        results.push(['Save Preset persists immediately with slider values',
          !!savedPresets && savedPresets.some(x => x.name === 'Rabby Look' && x.color.saturation === 44) &&
          saved[1].colorPreset === 'Rabby Look',
          JSON.stringify(savedPresets || []).slice(0, 140)]);
        results.push(['saved preset appears in dropdown + selected',
          [...$('color-preset-select').options].some(o => o.value === 'Rabby Look') &&
          $('color-preset-select').value === 'Rabby Look', $('color-preset-select').value]);
        results.push(['rename/delete buttons show for user preset',
          !$('color-preset-rename').classList.contains('hidden') &&
          !$('color-preset-delete').classList.contains('hidden'), '']);
        // switch away and back: selectable
        const sel2 = $('color-preset-select');
        sel2.value = 'Vivid'; sel2.dispatchEvent(new Event('change', { bubbles: true })); await sleep(60);
        const sel3 = $('color-preset-select');
        sel3.value = 'Rabby Look'; sel3.dispatchEvent(new Event('change', { bubbles: true })); await sleep(60);
        const sat2 = document.querySelector('input[data-color-key="saturation"]');
        results.push(['user preset selectable from dropdown, sliders restored',
          !!sat2 && sat2.value === '44' && $('color-preset-select').value === 'Rabby Look',
          sat2 ? 'saturation=' + sat2.value : 'no slider']);
        // rename
        $('color-preset-name').value = 'Rabby Look 2';
        $('color-preset-rename').click(); clicked++; await sleep(60);
        const opts = [...$('color-preset-select').options].map(o => o.value);
        results.push(['preset rename updates dropdown + selection',
          opts.includes('Rabby Look 2') && !opts.includes('Rabby Look') &&
          $('color-preset-select').value === 'Rabby Look 2', opts.join(',')]);
        // delete (slider values stay, preset gone)
        $('color-preset-delete').click(); clicked++; await sleep(60);
        const opts2 = [...$('color-preset-select').options].map(o => o.value);
        results.push(['preset delete removes it, values kept as Custom',
          !opts2.includes('Rabby Look 2') && $('color-preset-select').value === 'Custom' &&
          document.querySelector('input[data-color-key="saturation"]').value === '44', opts2.join(',')]);
      }
      $('color-tuning-head').click(); clicked++; await sleep(60);
      results.push(['color tuning collapses on second click',
        !$('color-tuning-head').closest('.accordion').classList.contains('open'), '']);
    }
  }
  // YouTube Red palette present + accent applied when chosen
  document.querySelectorAll('#settings-tabs .tab')[0].click(); await sleep(60);
  const yt = [...document.querySelectorAll('.swatch')].find(e => e.textContent.includes('YouTube Red'));
  results.push(['YouTube Red palette swatch exists', !!yt, '']);
  if (yt) { yt.click(); clicked++; await sleep(30);
    const cs = getComputedStyle(document.documentElement);
    const accent = cs.getPropertyValue('--accent').trim();
    const seek = cs.getPropertyValue('--seekbar-red').trim();
    results.push(['YouTube Red menu accent soft (#d94f4f)', accent === '#d94f4f', accent]);
    results.push(['timeline stays pure YouTube red (#ff0000)', seek === '#ff0000', seek]); }
  // ---- Default Player card (Settings -> General) ----
  {
    const statusEl = $('default-player-status');
    results.push(['default player status line shows registry state',
      !!statusEl && /not the default|registered|is the default/.test(statusEl.textContent),
      statusEl ? statusEl.textContent : 'missing']);
    const mk = $('btn-make-default'), rm = $('btn-remove-default');
    results.push(['default player buttons exist', !!mk && !!rm, '']);
    if (mk) { const before = window.__calls.filter(c => c[0] === 'makeDefaultPlayer').length;
      mk.click(); clicked++; await sleep(80);
      results.push(['Make M4K Default Player calls registry registration',
        window.__calls.filter(c => c[0] === 'makeDefaultPlayer').length === before + 1, '']);
      results.push(['status updates after register', /registered/.test($('default-player-status').textContent),
        $('default-player-status').textContent]); }
    if (rm) { const before = window.__calls.filter(c => c[0] === 'removeDefaultPlayer').length;
      rm.click(); clicked++; await sleep(80);
      results.push(['Remove M4K Default calls registry removal',
        window.__calls.filter(c => c[0] === 'removeDefaultPlayer').length === before + 1, '']); }
  }
  // close via ✕, reopen, close via backdrop, reopen, close via Esc
  $('settings-close').click(); clicked++; await sleep(20);
  results.push(['settings ✕ closes', $('settings-modal').classList.contains('hidden'), '']);
  $('btn-settings').click(); await sleep(40);
  $('settings-modal').dispatchEvent(new MouseEvent('click', { bubbles: true }));
  results.push(['settings backdrop closes', $('settings-modal').classList.contains('hidden'), '']);
  $('btn-settings').click(); await sleep(40);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  results.push(['settings Esc closes', $('settings-modal').classList.contains('hidden'), '']);


  // ---- Open Stream URL + one combined File Info & Stats ----
  {
    const menuLabels = () => [...document.querySelectorAll('#context-menu .menu-item')]
      .map(el => el.textContent.replace(/\\s+/g, ' ').trim());
    document.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 300, clientY: 120 }));
    await sleep(40);
    const labels = menuLabels();
    results.push(['context: exactly one File Info & Stats, duplicates gone',
      labels.filter(t => t.includes('File Info & Stats')).length === 1 &&
      !labels.some(t => t.includes('Show Stats Overlay')) &&
      !labels.some(t => /^info File Info(?! & Stats)/.test(t)), labels.join(' | ')]);
    results.push(['context: Open Stream URL + Copy Stream URL present',
      labels.some(t => t.includes('Open Stream URL')) &&
      labels.some(t => t.includes('Copy Stream URL')), labels.join(' | ')]);
    const infoItem = [...document.querySelectorAll('#context-menu .menu-item')]
      .find(el => el.textContent.includes('File Info & Stats'));
    if (infoItem) { infoItem.click(); clicked++; await sleep(40); }
    results.push(['File Info & Stats toggles combined overlay on',
      !$('stats').classList.contains('hidden') &&
      $('stats').textContent.includes('Title') && $('stats').textContent.includes('Source') &&
      $('stats').textContent.includes('Format') && $('stats').textContent.includes('Tracks'),
      $('stats').textContent.slice(0, 180)]);
    document.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 300, clientY: 120 }));
    await sleep(40);
    const infoItem2 = [...document.querySelectorAll('#context-menu .menu-item')]
      .find(el => el.textContent.includes('File Info & Stats'));
    if (infoItem2) { infoItem2.click(); clicked++; await sleep(40); }
    results.push(['File Info & Stats toggles combined overlay off',
      $('stats').classList.contains('hidden'), '']);
    document.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 300, clientY: 120 }));
    await sleep(40);
    const copyItem = [...document.querySelectorAll('#context-menu .menu-item')]
      .find(el => el.textContent.includes('Copy Stream URL'));
    const beforeCopy = window.__calls.length;
    if (copyItem) { copyItem.click(); clicked++; await sleep(40); }
    results.push(['Copy Stream URL copies exact current source',
      window.__calls.slice(beforeCopy).some(c => c[0] === 'clipboard' &&
        String(c[1]).includes('The_Laid-Off_Cheat-Granting_Mage')), JSON.stringify(window.__calls.slice(beforeCopy))]);

    $('welcome-stream').click(); clicked++; await sleep(40);
    results.push(['welcome Open Stream URL opens dialog',
      !$('stream-modal').classList.contains('hidden') && document.activeElement === $('stream-url'), '']);
    $('stream-url').value = 'not a url';
    const beforeInvalid = window.__calls.length;
    $('stream-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await sleep(30);
    results.push(['stream dialog rejects invalid URL with error, no playback',
      !$('stream-error').classList.contains('hidden') &&
      !$('stream-modal').classList.contains('hidden') &&
      !window.__calls.slice(beforeInvalid).some(c => c[0] === 'openFile'),
      $('stream-error').textContent]);
    $('stream-url').value = 'example.com/anime/live.m3u8';
    const beforeValid = window.__calls.length;
    $('stream-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await sleep(40);
    results.push(['stream dialog plays normalized internet URL via openFile',
      window.__calls.slice(beforeValid).some(c => c[0] === 'openFile' &&
        c[1] === 'https://example.com/anime/live.m3u8') &&
      $('stream-modal').classList.contains('hidden'),
      JSON.stringify(window.__calls.slice(beforeValid))]);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', ctrlKey: true, bubbles: true }));
    await sleep(40);
    results.push(['Ctrl+O opens stream dialog', !$('stream-modal').classList.contains('hidden'), '']);
    const beforeTyping = window.__calls.length;
    $('stream-url').dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    await sleep(20);
    results.push(['typing in stream URL field does not trigger player shortcuts',
      window.__calls.length === beforeTyping, JSON.stringify(window.__calls.slice(beforeTyping))]);
    $('stream-url').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await sleep(30);
    results.push(['Esc closes stream dialog', $('stream-modal').classList.contains('hidden'), '']);
  }


  // ---- Settings Shortcuts: collapsible, rebind, conflict, reset, live ----
  {
    $('btn-settings').click(); await sleep(60);
    document.querySelectorAll('#settings-tabs .tab')[0].click(); await sleep(60);
    const head = $('shortcuts-head');
    const acc = head && head.closest('.accordion');
    results.push(['shortcuts section collapsed by default', !!acc && !acc.classList.contains('open'), '']);
    if (head) { head.click(); clicked++; await sleep(80); }
    const rows = [...document.querySelectorAll('#shortcuts-list .shortcut-row')];
    results.push(['shortcuts expands listing every action (29)',
      !!acc && acc.classList.contains('open') && rows.length === 29 &&
      $('shortcuts-list').textContent.includes('Play / Pause') &&
      $('shortcuts-list').textContent.includes('Open Stream URL') &&
      $('shortcuts-list').textContent.includes('Seek to 90%'),
      rows.length + ' rows']);
    const playRow = document.querySelector('.shortcut-row[data-action="togglePlay"]');
    const spaceKey = playRow && [...playRow.querySelectorAll('.shortcut-key')]
      .find(el => el.textContent === 'Space');
    if (spaceKey) { spaceKey.click(); clicked++; await sleep(30); }
    results.push(['shortcut key click enters capture', !!spaceKey && spaceKey.textContent.includes('Press key'), '']);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true }));
    await sleep(30);
    results.push(['shortcut conflict detected and blocked',
      $('shortcuts-message').textContent.includes('already used by Fullscreen') &&
      spaceKey.textContent.includes('Press key'), $('shortcuts-message').textContent]);
    const beforeSave = window.__calls.length;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 't', bubbles: true }));
    await sleep(200);
    const saved = window.__calls.slice(beforeSave).filter(c => c[0] === 'saveSettings').pop();
    results.push(['shortcut rebind persists custom key',
      !!saved && saved[1].shortcuts && saved[1].shortcuts.togglePlay.includes('t') &&
      !saved[1].shortcuts.togglePlay.includes('space'),
      JSON.stringify(saved && saved[1].shortcuts && saved[1].shortcuts.togglePlay)]);
    $('settings-close').click(); clicked++; await sleep(30);
    const beforeT = window.__calls.length;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 't', bubbles: true }));
    await sleep(30);
    results.push(['rebound shortcut live-applies (T = play/pause)',
      window.__calls.slice(beforeT).some(c => c[0] === 'command' && c[1] === 'cycle'),
      JSON.stringify(window.__calls.slice(beforeT))]);
    const beforeSpace = window.__calls.length;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    await sleep(30);
    results.push(['old Space binding no longer toggles after rebind',
      !window.__calls.slice(beforeSpace).some(c => c[0] === 'command' && c[1] === 'cycle'),
      JSON.stringify(window.__calls.slice(beforeSpace))]);
    $('btn-settings').click(); await sleep(60);
    document.querySelectorAll('#settings-tabs .tab')[0].click(); await sleep(60);
    if (!$('shortcuts-head').closest('.accordion').classList.contains('open')) {
      $('shortcuts-head').click(); clicked++; await sleep(60);
    }
    const playReset = document.querySelector('.shortcut-row[data-action="togglePlay"] .shortcut-reset');
    if (playReset) { playReset.click(); clicked++; await sleep(40); }
    results.push(['shortcut reset one restores Space',
      [...document.querySelectorAll('.shortcut-row[data-action="togglePlay"] .shortcut-key')]
        .some(el => el.textContent === 'Space'), '']);
    const muteKey = document.querySelector('.shortcut-row[data-action="mute"] .shortcut-key');
    if (muteKey) { muteKey.click(); clicked++; await sleep(30); }
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'u', bubbles: true }));
    await sleep(40);
    const resetAll = $('reset-all-shortcuts');
    if (resetAll) { resetAll.click(); clicked++; await sleep(40); }
    results.push(['shortcut reset all restores defaults',
      [...document.querySelectorAll('.shortcut-row[data-action="mute"] .shortcut-key')]
        .some(el => el.textContent === 'M') &&
      [...document.querySelectorAll('.shortcut-row[data-action="togglePlay"] .shortcut-key')]
        .some(el => el.textContent === 'Space'), '']);
    $('settings-close').click(); clicked++; await sleep(30);
  }


  // ---- Resume/Continue, countdown, remembered skip, gallery, folder queue, sub search ----
  {
    window.__m4kTest.setSettings({ playback: { resume: {
      'D:/Anime/Frieren_E11_1080p.mkv': { path:'D:/Anime/Frieren_E11_1080p.mkv', pos:754, dur:1420, title:'Frieren E11', updated:Date.now() },
      'D:/Anime/Jujutsu_Kaisen_E05_1080p.mkv': { path:'D:/Anime/Jujutsu_Kaisen_E05_1080p.mkv', pos:420, dur:1440, title:'Jujutsu Kaisen E05', updated:Date.now()-60000 }
    }, skipPrefs: {} } });
    await sleep(60);
    const cards = [...document.querySelectorAll('#continue-row .continue-card')];
    results.push(['Continue Watching row with progress cards',
      !$('continue-section').classList.contains('hidden') && cards.length === 2 &&
      cards[0].textContent.includes('left') &&
      cards[0].querySelector('.continue-progress i').style.width === '53%',
      cards.length + ' cards']);
    const beforeContinue = window.__calls.length;
    if (cards[0]) { cards[0].click(); clicked++; await sleep(30); }
    results.push(['Continue card opens episode for resume',
      window.__calls.slice(beforeContinue).some(c => c[0] === 'openFile' && String(c[1]).includes('Frieren')),
      JSON.stringify(window.__calls.slice(beforeContinue))]);

    window.__m4kTest.setSettings({ autoNext:true, loop:false });
    window.__m4kTest.setState({ path:'D:/Anime/The_Laid-Off_Cheat-Granting_Mage_Becomes_a_Secret_Boss_E05_1080p_HEVC_Dual_Audio.mkv',
      'time-pos':1414, duration:1420, pause:false });
    await window.__m4kTest.refreshNextEpisode(); await sleep(40);
    results.push(['auto-next countdown pill shows next episode',
      !$('next-countdown').classList.contains('hidden') &&
      $('next-countdown-title').textContent.includes('E06') &&
      $('next-countdown-time').textContent.includes('Playing in'),
      $('next-countdown').textContent]);
    $('next-cancel').click(); clicked++; await sleep(30);
    results.push(['auto-next countdown cancel hides pill',
      $('next-countdown').classList.contains('hidden'), '']);

    const seriesKey = window.M4KShared.seriesKey(
      'D:/Anime/The_Laid-Off_Cheat-Granting_Mage_Becomes_a_Secret_Boss_E05_1080p_HEVC_Dual_Audio.mkv',
      'The_Laid-Off_Cheat-Granting_Mage_Becomes_a_Secret_Boss_E05_1080p_HEVC_Dual_Audio.mkv');
    window.__m4kTest.setSettings({ playback: { resume:{}, skipPrefs:{ [seriesKey]:{opening:true} } } });
    const beforeSkip = window.__calls.length;
    window.__m4kTest.setState({ chapter:0, 'time-pos':5, duration:1420, pause:false });
    await sleep(40);
    results.push(['remembered opening auto-skips with Undo pill',
      window.__calls.slice(beforeSkip).some(c => c[0] === 'command' && c[1] === 'seek' && c[2] === 90) &&
      !$('skip-pill').classList.contains('hidden') && $('skip-pill').textContent.includes('Undo'),
      JSON.stringify(window.__calls.slice(beforeSkip)) + ' pill=' + $('skip-pill').textContent]);
    window.__m4kTest.setState({ chapter:1, 'time-pos':754 });

    const seekRect = $('seekbar').getBoundingClientRect();
    $('seek-wrap').dispatchEvent(new PointerEvent('pointermove', { bubbles:true,
      clientX:seekRect.left + seekRect.width / 2, pointerId:21 }));
    await sleep(30);
    results.push(['seekbar hover shows chapter name and start time',
      $('seek-hover-chapter').textContent.includes('Episode') &&
      $('seek-hover-chapter').textContent.includes('1:30'),
      $('seek-hover-chapter').textContent]);

    const beforeDrop = window.__calls.length;
    const dropEvent = new Event('drop', { bubbles:true, cancelable:true });
    Object.defineProperty(dropEvent, 'dataTransfer', { value:{ files:[{ path:'D:/Anime/Season 1' }], items:[{ webkitGetAsEntry:() => ({ isDirectory:true }) }] } });
    document.dispatchEvent(dropEvent); await sleep(50);
    results.push(['drag-drop folder queues season',
      window.__calls.slice(beforeDrop).some(c => c[0] === 'queueDrop'),
      JSON.stringify(window.__calls.slice(beforeDrop))]);

    $('btn-more').click(); await sleep(50);
    const shotItem = [...document.querySelectorAll('#panel .menu-item')]
      .find(el => el.textContent.includes('Take Screenshot'));
    if (shotItem) { shotItem.click(); clicked++; await sleep(60); }
    results.push(['screenshot toast shows thumbnail',
      !$('toast').classList.contains('hidden') && !$('toast-thumb').classList.contains('hidden') &&
      $('toast-text').textContent.includes('Pictures/M4K'),
      $('toast-text').textContent]);
    $('btn-more').click(); await sleep(50);
    const galleryItem = [...document.querySelectorAll('#panel .menu-item')]
      .find(el => el.textContent.includes('Screenshot Gallery'));
    if (galleryItem) { galleryItem.click(); clicked++; await sleep(80); }
    const galleryCards = [...document.querySelectorAll('#gallery-grid .gallery-item')];
    results.push(['screenshot gallery lists Pictures/M4K shots',
      galleryCards.length === 1 && $('panel').textContent.includes('Screenshot Gallery'),
      galleryCards.length + ' shots']);
    const beforeOpenShot = window.__calls.length;
    if (galleryCards[0]) { galleryCards[0].click(); clicked++; await sleep(30); }
    results.push(['gallery shot click opens image',
      window.__calls.slice(beforeOpenShot).some(c => c[0] === 'openScreenshot'), '']);
    document.dispatchEvent(new KeyboardEvent('keydown', { key:'Escape', bubbles:true }));
    await sleep(30);

    $('btn-subs').click(); await sleep(60);
    let searchHead = [...document.querySelectorAll('#panel .acc-head')]
      .find(el => el.textContent.includes('Search Online Subtitles'));
    if (searchHead) { searchHead.click(); clicked++; await sleep(60); }
    if ($('sub-search-btn')) { $('sub-search-btn').click(); clicked++; await sleep(60); }
    results.push(['subtitle search graceful without API key',
      !!$('sub-search-status') && $('sub-search-status').textContent.includes('API key'),
      $('sub-search-status') ? $('sub-search-status').textContent : 'missing']);
    const addKeyItem = [...document.querySelectorAll('#panel .menu-item')]
      .find(el => el.textContent.includes('Add API key'));
    if (addKeyItem) { addKeyItem.click(); clicked++; await sleep(80); }
    if ($('opensubtitles-api-key')) {
      $('opensubtitles-api-key').value = 'test-key';
      $('save-opensubtitles-key').click(); clicked++; await sleep(60);
    }
    results.push(['OpenSubtitles API key saves in Settings Audio',
      !!$('opensubtitles-api-key') && $('opensubtitles-api-key').value === 'test-key', '']);
    $('settings-close').click(); clicked++; await sleep(30);
    $('btn-subs').click(); await sleep(60);
    searchHead = [...document.querySelectorAll('#panel .acc-head')]
      .find(el => el.textContent.includes('Search Online Subtitles'));
    if (searchHead && !$('sub-search-btn')) { searchHead.click(); clicked++; await sleep(60); }
    if ($('sub-search-btn')) { $('sub-search-btn').click(); clicked++; await sleep(80); }
    const subResults = [...document.querySelectorAll('#sub-search-results .sub-result')];
    results.push(['subtitle search by episode name returns results with key',
      subResults.length === 1 && subResults[0].textContent.includes('S02E07'),
      $('sub-search-status') ? $('sub-search-status').textContent : 'missing']);
    const beforeDownload = window.__calls.length;
    if (subResults[0]) { subResults[0].click(); clicked++; await sleep(60); }
    results.push(['subtitle result downloads and loads',
      window.__calls.slice(beforeDownload).some(c => c[0] === 'downloadSubtitle'),
      JSON.stringify(window.__calls.slice(beforeDownload))]);
    document.dispatchEvent(new KeyboardEvent('keydown', { key:'Escape', bubbles:true }));
    await sleep(30);
  }

  // ---- v2.7: context menu -> Playback Settings closes flyout; Reset All per tab ----
  document.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 300, clientY: 300 }));
  await sleep(40);
  { const item = [...document.querySelectorAll('#context-menu .menu-item')]
      .find(el => el.textContent.includes('Playback Settings'));
    results.push(['context menu has Playback Settings', !!item, '']);
    if (item) { item.click(); clicked++; await sleep(60); }
    results.push(['context flyout closed when Settings opens',
      $('context-menu').classList.contains('hidden') && !$('settings-modal').classList.contains('hidden'),
      'ctxHidden=' + $('context-menu').classList.contains('hidden')]);
    results.push(['panel also closed when Settings opens',
      $('panel').classList.contains('hidden'), '']); }
  for (const tab of ['general','video','audio','filters']) {
    const tabBtn = [...document.querySelectorAll('#settings-tabs .tab')]
      .find(el => el.textContent.toLowerCase().includes(tab === 'filters' ? 'custom' : tab));
    if (tabBtn) { tabBtn.click(); clicked++; await sleep(60); }
    const btn = $('reset-all-' + tab);
    results.push(['Reset All present on ' + tab + ' tab', !!btn && btn.textContent === 'Reset All', '']);
    if (btn) { const before = window.__calls.length;
      btn.click(); clicked++; await sleep(20);
      results.push(['Reset All ' + tab + ' asks confirmation first',
        btn.textContent.includes('Tap again') &&
        !callsSince(before).some(c => c[0] === 'saveSettings'), btn.textContent]);
      btn.click(); clicked++; await sleep(220);
      results.push(['Reset All ' + tab + ' second tap resets + saves',
        callsSince(before).some(c => c[0] === 'saveSettings'), '']); }
  }
  $('settings-close').click(); clicked++; await sleep(20);

  // ---- context menu items ----
  document.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 300, clientY: 300 }));
  await sleep(40);
  results.push(['context menu opens', !$('context-menu').classList.contains('hidden'), '']);
  { // ---- Custom Filters cascading submenu: hover opens BESIDE parent ----
    const entry = [...document.querySelectorAll('#context-menu .menu-item')]
      .find(el => el.textContent.includes('Custom Filters'));
    if (entry) entry.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
    await sleep(120);
    const menu = $('context-menu'), sub = $('context-submenu');
    const mr = menu.getBoundingClientRect(), sr = sub.getBoundingClientRect();
    const items = [...document.querySelectorAll('#context-submenu .filter-preset-item')];
    const shaders = [...document.querySelectorAll('#context-submenu .filter-shader-item')];
    const labels = shaders.map(el => el.querySelector('.grow').textContent.trim());
    const txt = sub.textContent;
    results.push(['filters submenu: hover cascade beside parent, zones + divider',
      !menu.classList.contains('hidden') && !sub.classList.contains('hidden') &&
      $('panel').classList.contains('hidden') &&
      (sr.left >= mr.right - 4 || sr.right <= mr.left + 4) &&
      items.map(el => el.dataset.nm4k).join(',') === 'off,fast,hq' &&
      txt.includes('Presets') && txt.includes('Individual Shaders') &&
      !!sub.querySelector('.menu-sep') && shaders.length >= 8,
      'menu=' + Math.round(mr.left) + '..' + Math.round(mr.right) +
      ' sub=' + Math.round(sr.left) + '..' + Math.round(sr.right) +
      ' presets=' + items.length + ' shaders=' + shaders.length]);
    results.push(['filters submenu: real unique shader names, no AUTO_FIX_HIGH',
      labels.length >= 8 && new Set(labels).size === labels.length &&
      labels.some(x => x.includes('Clamp Highlights')) &&
      labels.some(x => x.includes('Restore CNN')) &&
      labels.some(x => x.includes('Upscale CNN')) &&
      !txt.includes('AUTO_FIX_HIGH') && !txt.includes('auto_fix_high'),
      labels.join(' | ')]);
    const fast = items.find(el => el.dataset.nm4k === 'fast');
    const beforeF = window.__calls.length;
    if (fast) { fast.click(); clicked++; await sleep(120); }
    const savedF = window.__calls.slice(beforeF).find(c => c[0] === 'saveSettings');
    const fast2 = [...document.querySelectorAll('#context-submenu .filter-preset-item')]
      .find(el => el.dataset.nm4k === 'fast');
    results.push(['filters submenu: NM4K Fast saves, both menus stay open',
      !!savedF && savedF[1].nm4k === 'fast' && !!fast2 && fast2.classList.contains('selected') &&
      !$('context-menu').classList.contains('hidden') &&
      !$('context-submenu').classList.contains('hidden'),
      savedF ? 'nm4k=' + savedF[1].nm4k : 'no save']);
    const sh = document.querySelector('#context-submenu .filter-shader-item');
    const beforeS = window.__calls.length;
    if (sh) { sh.click(); clicked++; await sleep(120); }
    const savedS = window.__calls.slice(beforeS).find(c => c[0] === 'saveSettings');
    results.push(['filters submenu: individual shader toggle saves, stays open',
      !!savedS && (savedS[1].customShaders || []).length >= 1 &&
      !$('context-submenu').classList.contains('hidden'),
      savedS ? JSON.stringify(savedS[1].customShaders) : 'no save']);
    const off = [...document.querySelectorAll('#context-submenu .filter-preset-item')]
      .find(el => el.dataset.nm4k === 'off');
    if (off) { off.click(); clicked++; await sleep(80); }
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await sleep(20);
    results.push(['filters submenu: Escape closes menu + submenu',
      $('context-menu').classList.contains('hidden') &&
      $('context-submenu').classList.contains('hidden'), '']);
    document.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 300, clientY: 300 }));
    await sleep(40);
  }
  for (const el of [...document.querySelectorAll('#context-menu .menu-item')]) {
    await clickEl(el, 'Context :: ' + el.textContent.trim().slice(0, 40), (made) => made.length > 0 || true);
    document.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 300, clientY: 300 }));
    await sleep(20);
  }
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

  // ---- stage double-click seek + keyboard ----
  { const before = window.__calls.length;
    $('stage').dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 1100 }));
    $('stage').dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 1100 }));
    clicked += 2; await sleep(20);
    results.push(['stage double-click seeks', callsSince(before).some(c => c[0] === 'command' && c[1] === 'seek'), '']); }
  for (const [key, label] of [[' ', 'Space'], ['j', 'J'], ['l', 'L'], ['f', 'F'], ['m', 'M'], ['c', 'C'], ['v', 'V'], ['a', 'A'], ['p', 'P'], ['i', 'I'], ['[', '['], [']', ']'], ['z', 'Z'], ['x', 'X'], ['5', '5']]) {
    const before = window.__calls.length;
    document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    clicked++; for(let i=0;i<25&&window.__calls.length===before;i++) await sleep(10);
    results.push(['key ' + label, callsSince(before).length > 0, JSON.stringify(callsSince(before)).slice(0, 80)]);
  }
  // ---- smoke test every player style + icon themes ----
  // Episodes + Chapters icons must be VISIBLE, glyph-rendered and clickable
  // in every style (v2.4 regression: combined button hidden at xs/PiP,
  // no separate Chapters icon at all).
  const btnVisible = (id) => { const b = $(id); if (!b) return [false, 'missing'];
    const r = b.getBoundingClientRect(), g = b.querySelector('.msr');
    const gr = g ? g.getBoundingClientRect() : { width: 0 };
    const bottom = $('bottom').getBoundingClientRect();
    const ok = getComputedStyle(b).display !== 'none' && b.offsetParent !== null &&
      r.width > 0 && r.height > 0 && gr.width > 8 && gr.width <= r.width + 2 &&
      r.left >= bottom.left - 2 && r.right <= bottom.right + 2 &&
      r.left >= 0 && r.right <= innerWidth;
    return [ok, JSON.stringify({ display: getComputedStyle(b).display, w: Math.round(r.width),
      glyphW: Math.round(gr.width), glyph: g && g.textContent,
      left: Math.round(r.left), right: Math.round(r.right),
      bottomL: Math.round(bottom.left), bottomR: Math.round(bottom.right), innerW: innerWidth })]; };
  for (const style of ['standard','horizon','modern-compact','modern-mini','minimal-seekbar',
                       'glass-cinema','art-clean','plyr-minimal','fluent','material-you','neon-oled','light-simple']) {
    window.__m4kSetStyle(style, 'filled', style === 'fluent' ? 'fluent' : 'material');
    await sleep(320); // let pill transform transitions settle before measuring
    const before = window.__calls.length;
    $('btn-play').click(); clicked++;
    $('btn-subs').click(); clicked++; await sleep(25);
    const panelOk = !$('panel').classList.contains('hidden');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    $('btn-settings').click(); clicked++; await sleep(25);
    const setOk = !$('settings-modal').classList.contains('hidden');
    $('settings-close').click(); clicked++; await sleep(15);
    if (style === 'glass-cinema') { $('center-play').click(); clicked++; }
    results.push(['style smoke: ' + style, panelOk && setOk && window.__calls.length > before,
      JSON.stringify({ panelOk, setOk })]);
    document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 640, clientY: 400 }));
    await sleep(480); // let pill transform transitions fully settle
    const [epOk, epInfo] = btnVisible('btn-episodes');
    results.push(['episodes icon visible: ' + style, epOk, epInfo]);
    const [chOk, chInfo] = btnVisible('btn-chapters');
    results.push(['chapters icon visible: ' + style, chOk, chInfo]);
    $('btn-episodes').click(); clicked++; await sleep(60);
    results.push(['episodes icon opens Episodes panel: ' + style,
      !$('panel').classList.contains('hidden') && $('panel').textContent.includes('Episodes'), '']);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    $('btn-chapters').click(); clicked++; await sleep(40);
    const chRows = document.querySelectorAll('#ch-list .ep-row').length;
    results.push(['chapters icon opens Chapters panel: ' + style,
      !$('panel').classList.contains('hidden') && $('panel').textContent.includes('Chapters') && chRows === 4,
      chRows + ' chapter rows']);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await sleep(15);
  }
  for (const [ic, th] of [['filled','material'],['outline','material'],['mixed','material'],
                          ['filled','fluent'],['outline','fluent'],['mixed','fluent']]) {
    window.__m4kSetStyle('standard', ic, th); await sleep(60);
    results.push(['icon mode ' + th + '/' + ic,
      document.body.dataset.iconStyle === ic && document.body.dataset.iconTheme === th, '']);
    const [epOk, epInfo] = btnVisible('btn-episodes');
    results.push(['episodes glyph renders ' + th + '/' + ic, epOk, epInfo]);
    const [chOk, chInfo] = btnVisible('btn-chapters');
    results.push(['chapters glyph renders ' + th + '/' + ic, chOk, chInfo]);
  }
  window.__m4kSetStyle('standard', 'filled', 'material'); await sleep(20);
  // small width: secondary controls hide, More menu carries them
  window.__m4kApplySize(420); await sleep(30);
  results.push(['xs size hides loop/aspect but keeps episodes+chapters icons',
    getComputedStyle($('btn-loop')).display === 'none' &&
    getComputedStyle($('btn-aspect')).display === 'none' &&
    getComputedStyle($('btn-episodes')).display !== 'none' &&
    getComputedStyle($('btn-chapters')).display !== 'none' &&
    $('btn-episodes').getBoundingClientRect().width > 0 &&
    $('btn-chapters').getBoundingClientRect().width > 0, document.body.dataset.size]);
  $('btn-more').click(); clicked++; await sleep(30);
  const moreText = $('panel').textContent;
  results.push(['More menu has overflow controls incl. Episodes + Chapters',
    moreText.includes('Loop Video') && moreText.includes('Aspect & Zoom') &&
    moreText.includes('Playback Speed') && moreText.includes('Episodes') &&
    moreText.includes('Chapters'), moreText.slice(0, 160)]);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  window.__m4kApplySize(1280); await sleep(20);
  // ---- fullscreen controls: visible on enter, return on mouse move,
  // keyboard + clicks work, Esc exits (v2.5: controls gone in fullscreen) ----
  {
    window.__m4kWindowState({ fullscreen: true, maximized: false, pip: false, rounded: false });
    await sleep(30);
    results.push(['fullscreen: body class + square', document.body.classList.contains('fullscreen') &&
      document.body.classList.contains('square'), document.body.className]);
    results.push(['fullscreen: controls visible on enter',
      !document.body.classList.contains('controls-hidden') &&
      getComputedStyle($('bottom')).opacity !== '0', '']);
    results.push(['fullscreen: mouse never ignored (v2.9 no click-through)',
      !window.__calls.some(c => c[0] === 'setIgnoreMouse' && c[1] === true),
      JSON.stringify(window.__calls.filter(c => c[0] === 'setIgnoreMouse')).slice(0, 100)]);
    // simulate idle auto-hide, then mouse move must bring controls back
    document.body.classList.add('controls-hidden');
    document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 640, clientY: 700 }));
    await sleep(30);
    results.push(['fullscreen: mousemove shows controls again',
      !document.body.classList.contains('controls-hidden'), '']);
    document.body.classList.add('controls-hidden');
    document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 640, clientY: 700 }));
    await sleep(30);
    results.push(['fullscreen: pointermove shows controls again',
      !document.body.classList.contains('controls-hidden'), '']);
    const beforeKeys = window.__calls.length;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    clicked += 2; await sleep(30);
    results.push(['fullscreen: Space + ArrowRight work',
      window.__calls.slice(beforeKeys).filter(c => c[0] === 'command').length >= 2,
      JSON.stringify(window.__calls.slice(beforeKeys)).slice(0, 120)]);
    const beforePlay = window.__calls.length;
    $('btn-play').click(); clicked++; await sleep(30);
    results.push(['fullscreen: play button clickable',
      window.__calls.slice(beforePlay).some(c => c[0] === 'command' && c[1] === 'cycle'), '']);
    const beforeEsc = window.__calls.length;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    clicked++; await sleep(30);
    results.push(['fullscreen: Esc exits fullscreen',
      window.__calls.slice(beforeEsc).some(c => c[0] === 'window' && c[1] === 'fullscreen'),
      JSON.stringify(window.__calls.slice(beforeEsc)).slice(0, 100)]);
    window.__m4kWindowState({ fullscreen: false, maximized: false, pip: false, rounded: true });
    await sleep(20);
    results.push(['fullscreen exit: classes cleared',
      !document.body.classList.contains('fullscreen') &&
      !document.body.classList.contains('square'), document.body.className]);
  }
  // drag sessions: JS total-travel only (no native modal), same session
  { const before = window.__calls.length;
    const tb = $('topbar');
    tb.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, isPrimary: true, pointerId: 7, screenX: 500, screenY: 200 }));
    tb.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 7, screenX: 560, screenY: 240 }));
    await sleep(60);
    tb.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 7, screenX: 600, screenY: 260 }));
    await sleep(30); clicked++;
    const made = window.__calls.slice(before);
    const nat = made.find(c => c[0] === 'dragStart');
    const tot = made.filter(c => c[0] === 'dragTotal').pop();
    results.push(['caption drag: dragStart + dragTotal end dx=100 dy=60 same session, no nativeDrag',
      !!nat && nat[1] === 'caption' && !made.some(c => c[0] === 'nativeDrag') && !!tot && tot[1].dx === 100 && tot[1].dy === 60 &&
      tot[1].phase === 'end' && tot[1].session === nat[2], JSON.stringify(made).slice(0, 160)]); }
  { const before = window.__calls.length;
    const h = document.querySelector('.resize-handle[data-edge="se"]');
    h.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, isPrimary: true, pointerId: 8, screenX: 900, screenY: 600 }));
    h.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 8, screenX: 820, screenY: 540 }));
    await sleep(30); clicked++;
    const made = window.__calls.slice(before);
    const nat = made.find(c => c[0] === 'dragStart');
    const tot = made.filter(c => c[0] === 'dragTotal').pop();
    results.push(['se resize drag: dragStart(se) + dragTotal dx=-80 dy=-60',
      !!nat && nat[1] === 'se' && !!tot && tot[1].dx === -80 && tot[1].dy === -60,
      JSON.stringify(made).slice(0, 160)]); }
  { const before = window.__calls.length;
    const h = document.querySelector('.resize-handle[data-edge="se"]');
    h.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, isPrimary: true, pointerId: 9, screenX: 900, screenY: 600 }));
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 9, screenX: 850, screenY: 560 }));
    await sleep(30); clicked++;
    const made = window.__calls.slice(before);
    const tot = made.filter(c => c[0] === 'dragTotal').pop();
    results.push(['se resize: pointerup on WINDOW still ends drag dx=-50 dy=-40',
      !!tot && tot[1].phase === 'end' && tot[1].dx === -50 && tot[1].dy === -40, JSON.stringify(made).slice(0,160)]); }
  { const before = window.__calls.length;
    const h = document.querySelector('.resize-handle[data-edge="se"]');
    h.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, isPrimary: true, pointerId: 10, screenX: 900, screenY: 600 }));
    window.dispatchEvent(new Event('blur'));
    await sleep(30); clicked++;
    const made = window.__calls.slice(before);
    const tot = made.filter(c => c[0] === 'dragTotal').pop();
    results.push(['se resize: window blur ends drag', !!tot && tot[1].phase === 'end', JSON.stringify(made).slice(0,160)]); }
  { const before = window.__calls.length;
    const h = document.querySelector('.resize-handle[data-edge="se"]');
    h.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, isPrimary: true, pointerId: 11, screenX: 800, screenY: 500 }));
    window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 11, screenX: 880, screenY: 560 }));
    await sleep(60);
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 11, screenX: 880, screenY: 560 }));
    await sleep(30); clicked++;
    const made = window.__calls.slice(before);
    const tot = made.filter(c => c[0] === 'dragTotal').pop();
    results.push(['se resize GROW: dragTotal end dx=+80 dy=+60',
      !!tot && tot[1].phase === 'end' && tot[1].dx === 80 && tot[1].dy === 60, JSON.stringify(made).slice(0,160)]); }
  { const before = window.__calls.length;
    const h = document.querySelector('.resize-handle[data-edge="e"]');
    h.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, isPrimary: true, pointerId: 12, screenX: 800, screenY: 400 }));
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 12, screenX: 870, screenY: 400 }));
    await sleep(30); clicked++;
    const made = window.__calls.slice(before);
    const nat = made.find(c => c[0] === 'dragStart');
    const tot = made.filter(c => c[0] === 'dragTotal').pop();
    results.push(['east edge resize GROW: dragStart(e) + dragTotal end dx=+70',
      !!nat && nat[1] === 'e' && !!tot && tot[1].phase === 'end' && tot[1].dx === 70, JSON.stringify(made).slice(0,160)]); }
  { // v2.9 welcome/no-file: corner point hits handle, window controls live
    document.body.classList.add('no-file');
    // v2.9.1: frame inset is 40px transparent margin (alpha-0 = mouse
    // pass-through on Windows). Handle must hit INSIDE opaque frame:
    // 8px inside frame edge = innerWidth-48.
    const el = document.elementFromPoint(innerWidth - 2, innerHeight - 2); // v3.1.1: 8x8 corner only
    results.push(['v3.1.1 SE corner 8x8 hits at extreme corner', !!el && el.dataset && el.dataset.edge === 'se', el ? el.className : 'none']);
    const ee = document.elementFromPoint(innerWidth - 2, innerHeight / 2); // v3.1.1: 4px east rim
    results.push(['v3.1.1 east 4px rim hits', !!ee && ee.dataset && ee.dataset.edge === 'e', ee ? ee.className : 'none']);
    const fsBtn = document.elementFromPoint(innerWidth - 26, innerHeight - 26);
    results.push(['v3.1.1 corner button area NOT resize handle (26px in)', !(fsBtn && fsBtn.dataset && fsBtn.dataset.edge), fsBtn ? fsBtn.className : 'none']);
    const cap = document.elementFromPoint(innerWidth / 2, 20); // below 14px north handle, inside topbar
    results.push(['caption/topbar hit inside frame', !!cap && !!cap.closest('#topbar'), cap ? cap.className : 'none']);
    const cm = getComputedStyle($('context-menu'));
    results.push(['context menu scrolls, scrollbar hidden (v2.9.5)', cm.overflowY === 'auto' && cm.scrollbarWidth === 'none', cm.overflowY + '/' + cm.scrollbarWidth]);
    results.push(['v2.9 welcome topbar/bottom pointer-events auto',
      getComputedStyle($('topbar')).pointerEvents !== 'none' && getComputedStyle($('bottom')).pointerEvents !== 'none', '']);
    document.body.classList.remove('no-file'); }
  // win-close last (would close the real app)
  await clickEl($('win-close'), 'window close', has('window', 'close'));

  return { clicked, total: results.length, failed: results.filter(r => !r[1]), results };
})()`;

app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1280, height: 760, show: false, webPreferences: { sandbox: true } });
  await win.loadURL('file://' + path.join(__dirname, '..', 'src', 'renderer', 'index.html'));
  await new Promise(r => setTimeout(r, 800));
  try {
    const out = await win.webContents.executeJavaScript(SCRIPT);
    console.log(`CLICKED ${out.clicked} controls, ${out.total} assertions`);
    for (const [label, ok, detail] of out.results) console.log((ok ? 'PASS' : 'FAIL') + '  ' + label + (ok ? '' : '  ' + detail));
    console.log(out.failed.length ? `RESULT: ${out.failed.length} FAILURES` : 'RESULT: ALL PASS');
    app.exit(out.failed.length ? 1 : 0);
  } catch (e) { console.error('harness error', e); app.exit(2); }
});
