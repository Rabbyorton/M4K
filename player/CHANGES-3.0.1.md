# M4K 3.0.1 — full code review fixes (static review + unit tests; NOT run on Windows)

## Bugs that broke features
- **Auto-next never fired.** mpv runs with `--keep-open=yes`, which pauses on the last frame and never sends `end-file(eof)`. The countdown pill counted down and nothing happened; "finished" bookkeeping (resume cleanup) never ran either. Now driven by `eof-reached` (idempotent with the old event).
- **Window options swallowed by a `//` comment** (main.js createWindow): `backgroundColor`, `title`, `show:false` were all inside the comment. Window flashed before the UI loaded.
- **Renderer crash recovery left a dead UI**: `did-finish-load` used `once()`, so a reloaded renderer never received `init`. Now re-synced without restarting mpv.
- **Keyboard shortcuts could die completely**: clicking a shortcut then closing Settings (or switching tab) left capture mode armed and every key was swallowed. Cleared on close/tab switch.
- **Sleep timer re-armed on every launch** from the saved value and paused playback unexpectedly. Now per-session.
- **External subtitle not restored when re-opening a video** (stale `restoredSubFor`).
- **mpv's own resume fought M4K's resume** and ignored the "Resume Playback" switch (`--save-position-on-quit`). Now `--resume-playback=no`; M4K owns resume.
- **Auto-crop**: only cropped when the TOP bar existed; overwrote colour-tuning filters (and vice versa); re-measured an already-cropped picture; ran before the video was loaded. Fixed all four.
- **Hover thumbnails**: videos > ~40 min only had thumbnails for the first 40 min; hover index was off by half a slot; thumbnails silently skipped while another thumbnail job ran.
- **Resizing from the left/top edge made the window slide** at minimum size (shared.js min 480x300 vs window min 560x380); corner drags with aspect lock drifted.
- "Show.E05"-style names lost their episode number (extension regex ate `.E05`).
- Next/Previous episode could pick the wrong file when the path differed in slash style/case; sort order differed between main and renderer.

## Smoothness
- Every settings save (volume tick, slider tick, resume save every 5 s) re-sent ALL ~60 mpv properties incl. `vf`, `af`, `glsl-shaders` -> filter chains re-initialised => periodic hitching. Now only changed properties are sent.
- `time-pos` (per frame) and stats properties (avsync, drops, fps, bitrate) forwarded at 10 Hz / 0.5-1 Hz instead of per event; they no longer trigger a full UI re-render.
- Settings writes debounced (renderer 120 ms, disk 400 ms; flushed on quit).
- Seekbar drag uses keyframe seeks, one exact seek on release.
- Screenshot gallery decoded every screenshot ever taken on the main thread (which also keeps video glued to the UI); now newest 24, cached, yielding between images.
- Seekbar width cached (no forced layout every frame); icon theme only re-walked when it changes.
- mpv log read only from the tail; VO-fallback no longer restarts a working video output on a stray log line.
- A single stray exception no longer kills a running player.

## Misc
- Screenshot reports failure instead of "saved". IPC client resolves pending requests when the pipe dies (was a 4 s hang). Reset on Audio tab also resets subtitle colours.
- Installer: install dir always ends in `\M4K` (uninstaller does `RMDir /r $INSTDIR`); kills `m4k-parent.exe`; uninstall closes the app first.
