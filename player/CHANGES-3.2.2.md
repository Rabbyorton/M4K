# M4K 3.2.2

## Bug fixed: Color Tuning preset reset on the next episode
Root cause: mpv resets per-file properties (brightness/contrast/saturation/
gamma/hue/sharpen, the `vf` chain, `glsl-shaders`, `af`, …) when a new file
loads. M4K deduped property pushes (`appliedProps`), so the saved values were
never re-sent after the first file — the preset looked reset from episode 2
on (and on the first file at launch, where settings were applied before
`file-loaded`). Now every `file-loaded` force-reapplies all saved settings,
so colour tuning, Custom Filters and every other saved setting apply on
every episode and every launch.

## Settings persist permanently
- Explicit Save buttons (Save Preset, Save Key, filter select, …) save
  immediately instead of sitting in the 120 ms debounce.
- Main process writes `settings.json` synchronously (tmp + fsync + rename)
  on every settings save, remote setting change and tab reset.
- Closing Playback Settings flushes any pending save.

## New: your own Color Tuning presets
Settings → Video → Color Tuning: tune the sliders, type a name, **Save
Preset**. Your preset appears in the Preset dropdown, is persisted in
settings, and can be selected, renamed (Rename) or deleted (Delete).
Saving with an empty name auto-names it (My Preset, My Preset 2, …);
saving over your own preset's name updates it. Reset Video resets the
selection to Natural but never deletes your saved presets.

## New: Custom Filters presets in the right-click menu
Right-click (and More Tools) now has a **Custom Filters** section —
Off / NM4K Fast / NM4K HQ — direct select with a check on the active one,
saved immediately. No need to open Playback Settings.

## Icon: transparent TV everywhere
The regenerated transparent TV icon (`assets/icon/m4k.ico` + PNGs) is used
for: M4K.exe (embedded, verified byte-for-byte against m4k.ico at package
time), window/taskbar (multi-size ICO + `setIcon` PNG, AppUserModelId
`M4K.Player`), installer + uninstaller, Desktop/Start Menu shortcuts,
Apps-list DisplayIcon, video file association DefaultIcon, the native
parent host (rebuilt — it still carried the old icon), and the welcome
screen logo. UI look otherwise unchanged.
