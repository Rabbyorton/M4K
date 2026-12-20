# M4K 3.0.2 — second review pass (static review + unit tests + FFmpeg checks; NOT run on Windows, Electron or mpv)

## Bugs fixed
- **"Surround" audio was broken.** `stereotools=mode=lr>ms:bal_in=0.6`: `bal_in` is not a stereotools option (FFmpeg: "Option not found", checked on FFmpeg 6.1.1), so the audio filter could not initialise; and `lr>ms` is a mid/side *encode*, not a widener. Now `stereotools=slev=1.6:softclip=1` (verified on stereo and 5.1 input).
- **Crop 1.85 / 2.00 / 2.35 / 2.39 failed on videos wider than the ratio** (FFmpeg: "height '1038' too big" on 1920x804). New comma-free expression cuts whichever dimension exceeds the target. Verified on 20 source/target combinations.
- **"Skip Ending" missing when the ending is the last chapter.** Now seeks to the end of the file (which triggers finish / auto-next). Same for a last-chapter "preview".
- **Controls never auto-hid while stats or the skip pill were visible.** Neither blocks hiding any more (both already sit outside the bars).
- **3.0.1 regression:** the new extension whitelist missed stream manifests, so stream labels read "Anime E05 m3u8". Added m3u8/m3u/mpd and other media extensions.
- **Auto-crop retry loop:** when the screenshot failed or the file had no video (audio files), every 5 s resume save scheduled another `screenshot-to-file`. The attempt is now remembered per file.
- `mpv-ipc`: a `null`/array JSON line threw inside the socket handler; each request left a 4 s timer behind.
- `host-extract`: a kept (locked) old host no longer reports the embedded build's hash; stale `.tmp-<pid>` files from crashed runs are cleaned.
- `mpv.conf`: `save-position-on-quit=yes` removed (mpv's resume is off; it only wrote unused watch_later files).
- `package.json`: `@electron/asar` is required by package.js but was only a transitive dependency; now declared.
- Ambient mode shows a toast if this mpv build rejects `border-background*`.

## Tests
414 assertions (was 255). New ones run the real `sendProp`, `applySettings` and `onPlaybackEnded` code from source against stubs, run `MpvIpc` against a fake mpv socket, and evaluate the crop expressions numerically. Each new test was checked by reintroducing its bug.

## Still unverified (see reply)
mpv `--resume-playback` / `border-background` / `border-background-blur` on your mpv build; everything that needs Windows, Electron or mpv.
