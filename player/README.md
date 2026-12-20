# M4K Player v3.0

Modern anime video player for Windows 11. Beautiful filled icons, fly-out menus,
full Playback Settings, NM4K upscaling, custom subtitle styling — powered by mpv
underneath for proper ASS subtitles, chapters and high-quality scaling.

## Start

1. Unzip anywhere (for example `D:\M4K`).
2. Double-click **M4K.exe**, then drag a video in — or use Open File.
3. To make double-clicking any video open M4K: inside the player go to
   **Settings → General → Default Player → Make M4K Default Player**.
   Windows then opens its Default Apps page — pick **M4K** there once
   (Windows requires that one pick; no app can set it silently).
   **Remove M4K Default** in the same card undoes it. The two .bat files
   beside M4K.exe are backup only, for if the app cannot start.

No install. Settings are saved in `settings.json` next to M4K.exe, so the whole
folder stays portable. Screenshots go to `Pictures\M4K`. Drop your own `.glsl`
shaders into the `shaders-custom` folder and toggle them in
Playback Settings → Custom Filters.

## What's inside

- Player themes: **Standard** and **Horizon Cinema** (floating pill controls)
- Appearance like SheetSage2: Theme **Dark / OLED / Dusk / Light** × Palette **YouTube Red / Orion / Ocean / Forest / Sunset / Rose** (default OLED + YouTube Red), applied live to panels, chips, switches, seekbar and icons
- Subtitle select + style: YouTube / Netflix / Crunchyroll / Fansub Original presets,
  font (Roboto, Inter, Noto Sans, Georgia), size, outline, box opacity, position, delay sync
- Audio track select, loop video, playback speed 0.25x–3x, picture-in-picture
- More tools: screenshot, copy timecode, copy stream URL, file info, stats overlay, sleep timer
- Video: aspect ratio, crop black bars (Off / Auto / 1.85 / 2.00 / 2.35 / 2.39), zoom to 3x,
  sharpness mode, smooth video + smoothing method, ambient mode + blur intensity,
  HDR style + auto brightness, fix color banding, gradient smoothing method
- Audio: volume leveling + strength, volume overdrive to 200%, sound presets
  Flat / Bass / Vocal / Cinema, surround effect, audio sync
- Custom Filters: **NM4K** Off / Fast / HQ plus individual shader toggles and your own .glsl files.
  NM4K Fast is the default for Intel iGPU. If a 1080p episode stutters, set NM4K Off
  in the gear menu; HQ is for stronger GPUs.
- Seekbar with chapter segments, buffered bar, hover mini-player thumbnail,
  Skip Opening / Ending pill, episodes-in-folder list, chapters list, recent files
- Drag & drop, double-click sides to seek ±10s, mouse wheel volume, right-click menu

## Keys

Space/K play-pause · J/L or ←/→ seek 10s · ↑/↓ volume · F fullscreen · M mute ·
C subtitles on/off · V cycle subtitles · A cycle audio · P picture-in-picture ·
I stats · [ ] speed · Z/X subtitle delay · 0–9 jump to 0–90%

## If the picture is ever black

M4K retries automatically with safer video settings. If it is still black,
send the two log files next to M4K.exe: **m4k-debug.log** and **m4k-mpv.log**.
They show exactly which video output was tried and why it failed.

## v2.2
- Hover timeline mini-player fixed: storyboard thumbnails are pre-generated in the
  background after a file loads (hover is instant); failures are logged in
  `m4k-debug.log` and the tooltip shows time only instead of a black box.
- Rounded window corners with soft shadow depth (square in fullscreen/maximized),
  smaller desktop-size icons.
- Custom subtitle font: Subtitles panel -> Font -> "Add custom font…" (.ttf/.otf),
  or drag-drop a font file onto the player. Fonts are copied to the portable
  `fonts` folder next to M4K.exe and registered with mpv via `sub-fonts-dir`.
- Custom subtitle file: Subtitles panel -> "Load subtitle file…"
  (.srt/.ass/.ssa/.vtt/.sub), or drag-drop a subtitle file onto the player.
  The last external subtitle is remembered per video.
