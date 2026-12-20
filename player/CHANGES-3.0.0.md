# M4K 3.0.0 changes (untested on Windows — see notes in chat)
Window/shadow: no SetWindowRgn on host/overlay; DWM rounds host; CSS radius var --win-r (8px); no scrollbars; optional "d3d11Flip": false in settings.json
Bugs fixed:
- Drag&drop: File.path removed in Electron 32+ -> webUtils.getPathForFile via preload; folder drops now detected via DataTransferItem.webkitGetAsEntry
- Storyboard thumbnails: broken debounce (re-armed a 15s timer forever) -> real debounce
- Single instance: second launch could still open a window
- 'hdr-peak' is not an mpv option -> hdr-compute-peak
- Silent mpv property failures now logged ("mpv REJECTED property") in m4k-debug.log
- Thumbnail temp folders cleaned after 7 days
- mpv-get name validated; OpenSubtitles User-Agent uses real app version
- Installer: SHChangeNotify so Explorer drops the cached old icon; version 3.0.0
