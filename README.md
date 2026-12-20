# M4K — Player + Remote

[![License: GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-blue.svg)](LICENSE) [Third-party notices](THIRD-PARTY-NOTICES.txt)

<p align="center"><img src="docs/screenshots/icon.png" width="160" alt="M4K icon"></p>

A beautiful, highly customizable video player for Windows, with a full remote control for your Android phone. Designed for anime, made for everyone.

M4K is a fast video player built on the mpv engine. It plays virtually any video or audio format you throw at it, and it's polished for binge-watching: open one episode and M4K builds the playlist from the same folder, remembers where you stopped, and moves on to the next one. Then sit back and control everything from your phone.

## Made for anime, great for everything

Anime lovers get the details they care about: styled subtitles, custom fonts, shaders, episode lists and auto-next. But nothing is locked to anime. Movies, TV shows, home videos, music and network streams all play with the same smooth engine and the same clean interface.

| App | Platform | Version |
|---|---|---|
| M4K Player | Windows 10 or 11, 64-bit | v3.2.4 |
| M4K Remote | Android 8.0 or newer | v2.2 |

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


---

## Requirements

| Component | Requirement |
| --- | --- |
| M4K Player | Windows 10 or 11, 64-bit, current release **v3.2.4** |
| M4K Remote | Android 8.0 or newer phone, current release **v2.2** |
| Remote connection | Phone and PC on the **same Wi-Fi / local network (LAN)** |
| Graphics | A capable GPU is recommended for NM4K **HQ**, HDR styles, ambient mode, and other shaders. Use NM4K **Fast** or **Off** on weaker or integrated graphics. |
| Downloads | Player installer is about 81.8 MB; Remote APK is about 2.44 MB |

No account is needed to pair the Remote: open **Settings → General → Phone Remote** in the Player, then enter the PC IP address and 6-digit pairing code shown there in the Android app.

Building from source has additional tooling requirements — see [BUILD-REQUIREMENTS.md](BUILD-REQUIREMENTS.md).

## Download integrity (SHA-256 checksums)

Download only from the official [Releases](https://github.com/Rabbyorton/M4K/releases) page, and verify the SHA-256 checksum before installing:

| File | SHA-256 |
| --- | --- |
| `M4K-Setup-3.2.4-x64.exe` | `b0e31848f22dde5661feb4a09bef9bd83f94542822b22f0522665c0236b6f7eb` |
| `M4K-Remote-v2.2.apk` | `7abe5f1b021351a1ce8de5d5b0da80791f49781e293b0f781f2275e6dc62d0de` |

On Windows PowerShell, run:

```powershell
Get-FileHash .\M4K-Setup-3.2.4-x64.exe -Algorithm SHA256
```

If a checksum does not match exactly, **do not install the file**. Delete it and download it again from the official Releases page.

## Warnings

- **Windows SmartScreen:** M4K is not code-signed with a commercial certificate, so Windows SmartScreen may show an "unknown publisher" warning (More info → Run anyway). Only continue if you downloaded it from the official Releases page above **and** its SHA-256 checksum matches.
- **Android sideloading:** Installing the Remote APK outside an app store will prompt Android warnings and may require allowing installs from your browser/files app. Only allow this for the official APK after verifying its checksum, and turn the permission back off afterwards if you no longer need it.
- **Performance and heat:** NM4K HQ and stacked custom shaders are GPU-heavy. If playback stutters, fans spin up, or the PC gets hot, switch NM4K HQ → Fast → Off and disable individual shader toggles until playback is smooth.
- **Custom shaders:** Only load `.glsl` shaders from sources you trust, and remove a shader if it causes visual glitches or crashes.
- **Stream URLs:** Only open stream URLs from sources you trust.

## Security and privacy

- Treat the **6-digit pairing code like a password**. Do not share it, post screenshots containing it, or include it in public issues.
- Use the Remote only on a **trusted home/private LAN**. Do not port-forward the Remote connection or otherwise expose it to the internet.
- The Player–Remote connection is a local-network WebSocket connection (`ws://<PC-IP>:9876`); it is designed for your own LAN, not for public or shared Wi-Fi. Avoid pairing on public networks.
- A paired phone is powerful: it can control playback, episodes, settings, themes and filters, use the touchpad/mouse control, and request screenshots. Only pair phones you own and control, and close the Player (or stop using the Remote) when you are done.
- If Windows Firewall asks, allow M4K on **private** networks only so the phone can reach the PC; do not allow it on public networks.
- For builders: never commit signing keystores, keystore passwords, `local.properties`, or other secrets to this repository.

## Live sync (Player ⇄ Remote)

The Remote stays in **live sync** with the Player: now-playing title and artwork, play/pause state, seekbar position, episode list, and settings changes are reflected on the phone as they happen on the PC. Changes made from the phone — themes, player styles, Custom Filters / NM4K preset, subtitle and audio options, and other settings — are applied back to the Player live, so both screens stay in step.

Live sync is separate from **audio sync** (the subtitle/audio delay adjustment in the Player).

If the Remote looks stale or disconnects:

1. Confirm the phone and PC are on the same Wi-Fi/LAN (watch out for guest networks and VPNs).
2. Pairing is remembered and reconnects automatically even if the PC IP changes; if it does not, re-check the pairing code in **Settings → General → Phone Remote** and pair again.
3. Allow M4K through Windows Firewall on private networks, then reconnect from the app.

This README, the [live showcase](https://rabbyorton.github.io/M4K/), and the Releases page are kept in sync for current version numbers (Player v3.2.4 / Remote v2.2).

## NM4K upscaling and Custom Filters

**NM4K** is M4K's Anime4K-style shader upscaling preset in **Custom Filters**, available in the Player, in the right-click cascading submenu (Presets / Individual Shaders), and from the Remote:

- **Off** — no NM4K upscaling; lightest on the GPU and best for weak hardware or maximum battery life.
- **Fast** — balanced quality and performance for everyday watching.
- **HQ** — highest quality upscaling and sharpening; needs a stronger GPU, especially at higher resolutions.

Individual shader toggles can be combined with a preset, and you can add your own `.glsl` shaders. If HQ causes dropped frames, step down to Fast or Off rather than stacking more shaders.

## Changelog

### 2026-12-21 — Documentation, license, and showcase

- Added the full GNU GPLv3 [LICENSE](LICENSE) with copyright notice for Rabby Orton.
- Expanded this README with requirements, SHA-256 checksums, warnings, security/privacy guidance, live-sync and NM4K documentation, credits, and this changelog.
- Updated the showcase page in `docs/m4k-showcase.html`, served live via GitHub Pages.

### Current release — Player v3.2.4 / Remote v2.2

- Player: 12 player styles, themes applied live, episodes/chapters with Skip Opening/Ending and auto-next, subtitle styling and search, audio presets and sync, Color Tuning presets, NM4K Off/Fast/HQ Custom Filters, PiP, screenshot gallery, sleep timer, stream URLs, and customizable shortcuts.
- Remote: live-synced now playing and seekbar, episode and settings control, themes/styles/filters from the phone, touchpad/mouse control, screenshots to the phone, and sleep timer.

See the [Releases](https://github.com/Rabbyorton/M4K/releases) page for downloadable builds and their checksums.

## Credits

- **Created and maintained by Rabby Orton.**
- Playback engine: [mpv / libmpv](https://mpv.io/), which uses [FFmpeg](https://ffmpeg.org/) for decoding. mpv is free software licensed under GPLv2 or later (libmpv may be LGPL depending on build).
- Desktop app framework: [Electron](https://www.electronjs.org/).
- Native library bridge: [Koffi](https://koffi.dev/).
- Windows installer: [NSIS](https://nsis.sourceforge.io/).
- Android Remote: native Java app built with the Android SDK build-tools (no Gradle).
- Showcase hosting: GitHub Pages.

Third-party components remain under their own licenses; the M4K license below does not replace them.

## License

Copyright (C) 2026 Rabby Orton.

M4K is free software licensed under the **GNU General Public License v3** — see the full text in [LICENSE](LICENSE). It is distributed WITHOUT ANY WARRANTY, without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.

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
