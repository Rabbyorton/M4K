# M4K — Player + Remote

<p align="center"><img src="docs/screenshots/icon.png" width="160" alt="M4K icon"></p>

A beautiful, highly customizable video player for Windows, with a full remote control for your Android phone. Designed for anime, made for everyone.

M4K is a fast video player built on the mpv engine. It plays virtually any video or audio format you throw at it, and it's polished for binge-watching: open one episode and M4K builds the playlist from the same folder, remembers where you stopped, and moves on to the next one. Then sit back and control everything from your phone.

## Made for anime, great for everything

Anime lovers get the details they care about: styled subtitles, custom fonts, shaders, episode lists and auto-next. But nothing is locked to anime. Movies, TV shows, home videos, music and network streams all play with the same smooth engine and the same clean interface.

| App | Platform | Version |
|---|---|---|
| M4K Player | Windows 11 (x64) | v3.2.4 |
| M4K Remote | Android | v2.2 |

---

## M4K Player (Windows)

Modern YouTube-style player powered by mpv underneath — proper ASS subtitles,
chapters, high-quality scaling, and NM4K upscaling, with a clean modern UI.

![M4K Player main window](docs/screenshots/player-main.png)

![Welcome / Continue Watching](docs/screenshots/player-welcome.png)

### Highlights

- **12 player styles** — Standard, Horizon Cinema, Modern Compact/Mini,
  Minimal Seekbar, Glass Cinema, Art Clean, Plyr Minimal, Fluent,
  Material You, Neon OLED, Light Simple
- **Themes** — Dark / OLED / Dusk / Light × Orion / Ocean / Forest / Sunset /
  Rose / YouTube Red, applied live everywhere
- **Episodes & chapters** — thumbnail episode list, chapter segments on the
  seekbar, hover mini-player preview, Skip Opening / Ending, auto-next
  countdown, Continue Watching / resume
- **Subtitles** — track select, custom subtitle files and fonts, styling
  presets, size/outline/box/position/delay, custom colors, subtitle search
- **Audio** — track select, volume leveling + strength, sound presets,
  surround, audio sync
- **Video** — aspect ratio, crop black bars, zoom, sharpness, smooth video,
  ambient mode, HDR styles, deband/dither, **Color Tuning** with savable,
  renameable custom presets that persist across episodes
- **Custom Filters** — NM4K Off / Fast / HQ plus individual shader toggles
  and your own `.glsl` shaders; also in the right-click menu as a cascading
  submenu with separated Presets / Individual Shaders zones

![Custom Filters cascading submenu](docs/screenshots/player-custom-filters.png)

![Episodes panel](docs/screenshots/player-episodes.png)

![Settings](docs/screenshots/player-settings.png)

- **More** — PiP, fullscreen, screenshot gallery, sleep timer, Open Stream
  URL, customizable keyboard shortcuts.

### Install

Download `M4K-Setup.exe` from Releases and run it
(per-user install, no admin). Settings are preserved on upgrade.
To make double-clicking any video open M4K: **Settings → General →
Default Player → Make M4K Default Player**, then pick M4K once in the
Windows Default Apps page.

---

## M4K Remote (Android)

Control M4K Player from your phone over Wi-Fi. Pair once with the code in
**Player Settings → General → Phone Remote** — it is remembered and
reconnects automatically, even if the PC's IP changes.

<p align="center">
  <img src="docs/screenshots/remote-main.jpg" width="145" alt="M4K Remote main screen"> <img src="docs/screenshots/remote-episodes.jpg" width="145" alt="M4K Remote episodes"> <img src="docs/screenshots/remote-touchpad.jpg" width="145" alt="M4K Remote touchpad"> <img src="docs/screenshots/remote-settings.jpg" width="145" alt="M4K Remote settings"> <img src="docs/screenshots/remote-player-settings.jpg" width="145" alt="M4K Remote player settings">
</p>

### Highlights

- **Now playing hero card** — episode artwork, clean title, S01 E07 chip,
  seekbar, −10 / play-pause / +10 with an animated blob halo (alive while
  playing, calm when paused)
- Skip Opening, Next Episode, Subtitles / Audio / Full Screen, volume,
  speed, PiP, screenshot, sleep timer
- **Episodes tab** — thumbnail list, tap to play
- **Touchpad tab** — control the PC mouse: move, tap, double-tap,
  right-click, scroll, drag
- **Full player settings from the phone** — General / Video / Audio /
  Custom Filters, themes, color tuning, subtitles, default player
- **Physical volume buttons** — short press = volume step, hold = seek
  forward/backward (hold-to-seek speed customizable, ms to seconds),
  works minimized and with the screen off
- Background foreground service + media notification, haptic feedback on
  every button (toggle in Settings), same Dark/OLED/Dusk/Light × accent
  themes as the player, collapsible settings sections.

### Install

Download `M4K-Remote-v2.2.apk` from Releases and install it. Allow the
notification permission and unrestricted battery / Autostart when asked, so
minimizing never disconnects.

---

## Build from source

Full PC guide: **[BUILD-REQUIREMENTS.md](BUILD-REQUIREMENTS.md)**
(Node 20/22 LTS, NSIS 3, JDK 17, Android SDK 34).

```bat
cd player
npm install
npm test
npm run package
"C:\Program Files (x86)\NSIS\makensis.exe" installer\m4k-setup.nsi

cd ..\remote\android
build-apk-windows.bat
```

`mpv.exe` is not in this repo (153 MB) — BUILD-REQUIREMENTS.md section 3
says where to download the Windows x64 build and where to put it
(`player\resources\mpv\`).

## Layout

```
player/   M4K Player — Electron + mpv (Windows)
remote/   M4K Remote — Android (Java, no Gradle)
docs/     Screenshots
```
