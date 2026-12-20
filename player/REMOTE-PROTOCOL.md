# M4K Remote protocol (player side, for the Android client)

Transport: WebSocket (RFC 6455), text frames, one JSON object per message.
Server: `ws://<PC-LAN-IP>:47811/` (any path). If 47811 is busy the player
tries 47812…47820 — the actual port/address/code are shown in
M4K **Settings → General → Phone Remote**. Plain `GET http://<ip>:47811/`
returns `{"app":"M4K","remote":true,"protocol":1,"port":47811}` (discovery
check, no code). Server sends a WS ping frame every 25 s; answer with pong
(OkHttp does automatically). Dead clients are dropped after ~65 s silence.

## Pairing / auth

Pairing code: 6 digits, persistent across restarts, shown in Settings.
Regenerating it disconnects all paired phones. Auth timeout 30 s,
5 wrong attempts = connection closed (1008).

On connect, server → client:

```json
{"type":"hello","app":"M4K","protocol":1,"authRequired":true}
```

Client → server (code as string, leading zeros matter; `device` optional):

```json
{"type":"auth","code":"001234","device":"Pixel 8"}
```

Server → client on success, immediately followed by a full `state` message:

```json
{"type":"auth-ok","protocol":1}
```

On failure (connection stays open for retry, up to 5 attempts):

```json
{"type":"auth-error","ok":false,"error":"wrong-code"}
```

One-step alternative: connect to `ws://<ip>:47811/?code=001234` — server
sends `hello`, then `auth-ok` + `state` (or `auth-error`).

Any `command`/`mouse` before auth gets
`{"type":"error","ok":false,"error":"unauthorized"}` (plus `id` if sent).
`{"type":"ping","id":1}` → `{"type":"pong","id":1}` works before auth too.

## State push (server → client)

Sent: right after auth (full), after every command (light), on any playback
change (position throttled to 2/s), and every 1 s while paired (light).
**Full vs light:** full state includes `episodes[].thumbBase64`; light
pushes omit the `thumbBase64` key entirely — absent key means "keep the
thumb you already cached for that path", `null` (full state only) means
"not generated yet". New thumbs also arrive as `episode-thumb` messages.

```json
{
  "type": "state",
  "protocol": 1,
  "app": "M4K",
  "version": "3.0.2",
  "title": "Frieren - 12",
  "fileName": "[SubsPlease] Frieren - 12 (1080p).mkv",
  "path": "D:\\Anime\\[SubsPlease] Frieren - 12 (1080p).mkv",
  "hasFile": true,
  "loaded": true,
  "position": 754.32,
  "duration": 1420.0,
  "paused": false,
  "volume": 85,
  "muted": false,
  "speed": 1.0,
  "fullscreen": false,
  "pip": false,
  "maximized": false,
  "sid": 1,
  "aid": 1,
  "subTracks": [
    {"id":1,"title":"English","lang":"eng","codec":"ass","selected":true,"external":false}
  ],
  "audioTracks": [
    {"id":1,"title":"","lang":"jpn","codec":"aac","selected":true,"external":false}
  ],
  "chapters": [{"title":"Opening","time":0},{"title":"Episode","time":90}],
  "chapterIndex": 1,
  "episodes": [
    {"index":0,"path":"D:\\Anime\\Frieren - 11.mkv","name":"Frieren - 11.mkv",
     "title":"Frieren","chip":"E11","season":null,"episode":11,
     "current":false,"thumbBase64":"/9j/4AAQ..."},
    {"index":1,"path":"D:\\Anime\\Frieren - 12.mkv","name":"Frieren - 12.mkv",
     "title":"Frieren","chip":"E12","season":null,"episode":12,
     "current":true,"thumbBase64":null}
  ],
  "episodeIndex": 1,
  "sleepMinutes": 0,
  "sleepRemainingSec": null,
  "clients": 1
}
```

Field notes: `position`/`duration` seconds (float). `volume` 0–200.
`speed` 0.25–3. `sid`/`aid` 0 = off/none. `chip` may be `null`.
`episodes` = sibling videos in the current folder (or the dropped queue),
natural-sorted; empty for streams/no file. `thumbBase64` is a small JPEG
(192 px wide), base64 **without** `data:` prefix; generated in the
background for up to the first 80 episodes, current episode first.
`sleepRemainingSec` is only non-null for a remote-set sleep timer.

Episode thumb arriving after the state push:

```json
{"type":"episode-thumb","index":1,"path":"D:\\Anime\\Frieren - 12.mkv","thumbBase64":"/9j/4AAQ..."}
```

## Commands (client → server)

```json
{"type":"command","id":7,"command":"seek","position":900}
```

`id` is optional (any JSON value) and echoed back. Reply is one of:

```json
{"type":"ack","ok":true,"id":7,"command":"seek"}
{"type":"error","ok":false,"id":7,"command":"seek","error":"bad-position"}
```

…followed by a light `state` push. Some acks carry extra fields (noted).

| command | extra fields | ack extras / errors |
|---|---|---|
| `play` | — | |
| `pause` | — | |
| `toggle` | — | |
| `seek` | `position` (sec, ≥0) | |
| `seekRel` | `delta` (sec, ±; `seconds` also accepted) | |
| `volume` | `value` 0–200 **or** `delta` ± | `volume` (applied, clamped) |
| `mute` | `value` bool optional (omit = toggle) | `muted` |
| `speed` | `value` 0.25–3 **or** `delta` ± | `speed` (applied, clamped) |
| `subTrack` | `id` (track id; `0`/`"no"` = off) | `id` |
| `audioTrack` | `id` (track id; `0`/`"no"` = off) | `id` |
| `episode` | `index` **or** `path` (must be in `episodes`) | `index`,`path` / `episode-not-found` |
| `next` | — | `no-next-episode` |
| `prev` | — | `no-prev-episode` |
| `skipOpening` | — | `skippedTo` (sec) / `no-opening-chapter` |
| `skipEnding` | — | `skippedTo` (sec) / `no-ending-chapter` |
| `fullscreen` | `value` bool optional (omit = toggle) | `fullscreen` |
| `pip` (alias `PiP`) | `value` bool optional (omit = toggle) | `pip` |
| `screenshot` | — | see below |
| `sleep` | `minutes` 0–1440 (0 = off) | `sleepMinutes` |
| `state` | — | replies with a full `state` message (with your `id`) instead of ack |

`skipOpening`/`skipEnding` seek to the end of that chapter (the first such
chapter not already passed) and record the remembered-skip preference,
exactly like the on-screen Skip pill.

Screenshot reply (saved to Pictures/M4K on the PC; thumb is 288 px JPEG):

```json
{"type":"screenshot","ok":true,"id":8,"name":"M4K-2026-12-20T12-00-00-000Z.png","thumbBase64":"/9j/4AAQ..."}
```

## Mouse (client → server)

Controls the real Windows cursor. **Acked only if `id` is present** (move
is a stream — don't wait for acks). Errors reply like command errors with
`action` instead of `command`; `mouse-not-available` on non-Windows.

```json
{"type":"mouse","action":"move","dx":12,"dy":-4}
{"type":"mouse","id":10,"action":"click","button":"left"}
```

| action | fields |
|---|---|
| `move` | `dx`,`dy` physical pixels, relative (±4000 clamp) |
| `click` | `button`: `left` (default) / `right` / `middle` |
| `double` (alias `doubleClick`) | `button` optional |
| `right` (alias `rightClick`) | — |
| `middle` | — |
| `scroll` | `dy` >0 = scroll down, `dx` >0 = scroll right; 1.0 = one wheel notch, fractions allowed |
| `dragStart` | `button` optional — press and hold; then send `move`s |
| `dragEnd` | `button` optional — release |

Mouse ack: `{"type":"ack","ok":true,"id":10,"action":"click"}`.
No state push follows mouse messages.

## Player settings (v3.2)

All player settings are controllable from the phone:

| command | fields | reply |
|---|---|---|
| `getSettings` | — | `settings` message (below) |
| `setSetting` | `key`, `value` | `settings` message; validated whitelist (enums/ranges/bools/strings/color object/shader arrays/shortcuts), unknown keys → `unknown-setting` |
| `resetSettingsTab` | `tab`: general/video/audio/filters | `settings` message |
| `defaultPlayerStatus` | — | `settings` message |
| `makeDefaultPlayer` | — | registers + opens Windows Default Apps |
| `removeDefaultPlayer` | — | removes registration |
| `regenerateRemoteCode` | — | new code; paired phones disconnect |

`settings` message: `{type:"settings", version, settings:{...all keys
except recent/externalSubs/playback/remoteCode, openSubtitlesApiKeySet},
shortcutActions:[{id,category,label,desc}], bundledShaders,
userShaderFiles, customFonts, remote:{enabled,code,port,clients},
defaultPlayer:{registered,isDefault,detail}}`.


Hero thumbnail: full `state` carries `heroPath` + `heroThumbBase64` (current file, independent of episode list); async `{"type":"hero-thumb","path":...,"thumbBase64":...}` pushes when generated. `state` command triggers generation/retry.
