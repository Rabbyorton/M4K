# M4K Remote (Android)

Phone remote for M4K Player. Manual APK build (no Gradle), same toolchain
as MixToPhone: aapt2 + javac + d8 + zipalign + apksigner, Java only.

Build: `android/build-apk.sh` → `dist/M4K-Remote-v2.1.apk`
(keystore `android/m4kremote.keystore`, created on first build — keep it,
updates must be signed with the same key).

Protocol: implements `youtube-mpv-player/m4k/REMOTE-PROTOCOL.md` exactly.
- `ws://<PC>:47811/` — server `hello`, client `auth {code, device}`,
  server `auth-ok` + full `state` (or `auth-error`).
- Commands `{"type":"command","id":n,"command":...}`:
  play/pause, seek{position}, seekRel{delta}, volume{value 0–200},
  mute{value}, speed{value}, subTrack{id} (0=off), audioTrack{id},
  episode{index}, next, prev, skipOpening, skipEnding, fullscreen, pip,
  screenshot (reply thumb shown in-app), sleep{minutes} timer, state.
- Mouse `{"type":"mouse","action":move|click|double|right|scroll|
  dragStart|dragEnd}` from the Touchpad tab.
- State: title/fileName, position/duration sec, paused, volume 0–200,
  muted, speed, sid/aid, subTracks/audioTracks, episodes[{index,title,
  chip,current,thumbBase64}], episodeIndex. Light state omits
  thumbBase64 = keep cached thumb; `episode-thumb` updates one thumb.
  Now-playing art = current episode thumb.
- Discovery: HTTP `GET http://<ip>:47811/` → `{"app":"M4K","remote":true}`
  scanned across the phone's /24 subnet, then fallback ports 47812–47820.
  Manual IP[:port] + 6-digit code also supported; pairing is remembered
  and reconnects with backoff (wrong code stops retry until Connect).

v1.2: foreground service + media notification (connection survives
minimize/screen-off), physical volume keys (short = volume step,
hold = seek, custom hold-seek ms in Settings), SheetSage2 bottom
sheets, compact one-page Remote (no volume slider), edge-to-edge,
Dark/OLED/Dusk/Light x Orion/Ocean/Forest/Sunset/Rose/YouTube Red,
full player settings (General/Video/Audio/Custom Filters) via
getSettings/setSetting protocol (player v3.2.0+).
