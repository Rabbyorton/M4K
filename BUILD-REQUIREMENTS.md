# M4K — Build Everything on Your PC

Complete source for **M4K Player v3.2.4** (`player/`) and **M4K Remote v2.2**
(`remote/`). Everything needed to rebuild both apps is in this zip except
`mpv.exe` (153 MB — section 3 says where to get it and where to put it).
The small native host `m4k-parent.exe` IS included (already compiled), and
the Android signing keystore IS included (section 6 — keep it private).

```
M4K-ALL-BUILD-FILES/
  BUILD-REQUIREMENTS.md   <- this file
  player/                 <- M4K Player (Electron + mpv), v3.2.4
  remote/                 <- M4K Remote (Android, Java, no Gradle), v2.2
```

---

## 1. What to install on your Windows PC (one time)

| Tool | Version | Needed for | Get it from |
|---|---|---|---|
| Node.js LTS | 20 or 22 (64-bit) | Player (Electron 33.2.1) | https://nodejs.org |
| NSIS | 3.x | Player installer `M4K-Setup.exe` | https://nsis.sourceforge.io/Download |
| JDK (Temurin) | 17 | Remote APK | https://adoptium.net (Temurin 17 LTS) |
| Android SDK command-line tools | platform **android-34** + build-tools **34.0.0** | Remote APK | https://developer.android.com/studio#command-line-tools-only |
| MinGW-w64 (optional) | any recent | Only if you want to recompile the native host yourself | https://www.mingw-w64.org — or use MSYS2 |
| Python 3 (optional) | 3.10+ | Only to regenerate the icon (`player/assets/icon/make-icon.py`) | https://www.python.org |

Disk space: ~2 GB free (Node modules + Electron download + Android SDK).
Internet needed on first build (npm + Electron + SDK downloads).

After installing, check in a new terminal:

```bat
node -v
npm -v
java -version
```

### Android SDK setup (one time)

1. Unzip the command-line tools to e.g. `C:\Android\cmdline-tools\latest\`
   (the folder must contain `bin\sdkmanager.bat`).
2. Install the exact packages the build script uses:

```bat
set ANDROID_HOME=C:\Android
C:\Android\cmdline-tools\latest\bin\sdkmanager.bat --sdk_root=C:\Android "platforms;android-34" "build-tools;34.0.0"
```

3. Set environment variables (Windows Settings → Environment Variables):
   - `ANDROID_HOME` = `C:\Android`
   - `JAVA_HOME` = your JDK 17 folder, e.g. `C:\Program Files\Eclipse Adoptium\jdk-17...`

(Installing Android Studio also works — it bundles the SDK and a JDK; then
point `ANDROID_HOME` at `%LOCALAPPDATA%\Android\Sdk`.)

---

## 2. Build M4K Player (Windows)

All commands in `cmd` or PowerShell, from the `player\` folder:

```bat
cd player
npm install
npm test
npm run package
```

- `npm install` downloads Electron 33.2.1, @electron/packager, resedit,
  koffi (versions pinned in `package.json` / `package-lock.json`).
- `npm test` runs the unit tests (`test\run-tests.js`). All must pass.
- `npm run package` runs `package.js`: builds
  `dist-pack\M4K-win32-x64\M4K.exe`, embeds the icon + version metadata,
  embeds `assets\host\m4k-parent.exe` inside `app.asar`, and copies
  `resources\mpv\` and `resources\host\` next to the exe.
  **Before this step, `resources\mpv\mpv.exe` must exist (section 3).**

Then build the installer:

```bat
"C:\Program Files (x86)\NSIS\makensis.exe" installer\m4k-setup.nsi
```

Output: `dist-pack\M4K-Setup.exe`. Zip that single file to share it, e.g.
`M4K-Setup-v3.2.4.zip`.

Quick run without packaging (development):

```bat
npm start
```

Optional click harness (drives the UI automatically):
`npm run click-test`

### Bumping the player version

Change the version in **all three** places, then rebuild:

1. `player\package.json` → `"version"`
2. `player\installer\m4k-setup.nsi` → `!define VERSION` and `VIProductVersion`
3. `player\src\renderer\index.html` → welcome version text

### Native host (m4k-parent.exe) — usually skip

The compiled host is included at `player\resources\host\m4k-parent.exe`
(and copied into `assets\host\` by `package.js`). You only need MinGW-w64
if you edit `player\native\m4k-parent.cpp`. Rebuild with:

```bat
x86_64-w64-mingw32-windres native\m4k-parent.rc -O coff -o %TEMP%\m4k-parent-res.o
x86_64-w64-mingw32-g++ -O2 -mwindows -static -s -o resources\host\m4k-parent.exe native\m4k-parent.cpp %TEMP%\m4k-parent-res.o -ldwmapi
```

(`native\build-parent.sh` is the same thing for Linux/MSYS2 shells.)

---

## 3. mpv.exe — the one file not in this zip

`player\resources\mpv\mpv.exe` (153 MB) is excluded to keep this zip small.
Get a Windows x64 mpv build and put **only `mpv.exe`** there
(keep the included `portable_config\` folder as-is — mpv.conf, fonts,
Anime4K shaders):

- Official downloads page: https://mpv.io/installation/ → Windows builds
  (shinchiro's builds are the standard ones linked there).
- Download the **x86_64** build, unzip, copy `mpv.exe` to
  `player\resources\mpv\mpv.exe` (next to `PUT-MPV-EXE-HERE.txt`, then you
  can delete that txt).

M4K was built/tested with mpv **0.42.0**; newer x64 builds should also work.
Do not use the `mpv.com`/console variants — it must be `mpv.exe`.

---

## 4. Build M4K Remote (Android APK)

No Gradle — the build is `aapt2 + javac + d8 + zipalign + apksigner`,
Java only, minSdk 26, targetSdk 34.

On Windows, from the `remote\android\` folder, run the included helper
(it uses your `ANDROID_HOME` and `JAVA_HOME`):

```bat
cd remote\android
build-apk-windows.bat
```

Output: `remote\dist\M4K-Remote-v2.2.apk`, signed and verified.

On Linux/macOS the original script does the same thing — edit the
`ROOT/SDK/JAVA_HOME` paths at the top of `remote/android/build-apk.sh`
to point at your SDK/JDK first, then:

```bash
cd remote/android && bash build-apk.sh
```

### Bumping the remote version

Change in **all** places, then rebuild:

1. `remote\android\AndroidManifest.xml` → `android:versionCode` (+1 every
   release) and `android:versionName`
2. `remote\android\build-apk-windows.bat` and `build-apk.sh` → output APK
   filename version

---

## 5. Folder map

```
player/
  src/            main.js, win32.js, geometry.js, mpv-ipc.js, remote-server.js,
                  host-extract.js, shared.js, preload.js, renderer/ (UI)
  assets/         fonts, icon (m4k.svg master + m4k.ico + PNGs), host exe
  native/         m4k-parent.cpp/.rc (single-parent host), build scripts
  resources/
    host/         m4k-parent.exe (compiled, included)
    mpv/          portable_config/ (mpv.conf, fonts, shaders) + mpv.exe (you add)
  installer/      m4k-setup.nsi (NSIS installer)
  test/           run-tests.js, click-test.js, remote-server-test.js, screenshot.js
  package.js      packaging script (icon embed + host embed + verify)
  package.json    Electron 33.2.1, koffi, resedit, @electron/packager
  REMOTE-PROTOCOL.md   phone-remote protocol both apps speak

remote/
  android/
    src/com/rabby/m4kremote/   MainActivity, RemoteService, WsClient,
                               Discovery, Ui, BlobHaloView, SkipIconView, TouchpadView
    res/                       drawable icons, styles
    AndroidManifest.xml        versionCode 13 / versionName 2.2
    build-apk.sh               Linux/macOS build
    build-apk-windows.bat      Windows build (added for your PC)
    m4kremote.keystore         signing key — see section 6
```

---

## 6. Signing keystore — IMPORTANT, keep private

`remote\android\m4kremote.keystore` is the key that signed every
M4K Remote APK so far. **Android only installs an update if it is signed
with the same key.** So:

- Keep this exact file for all future builds. Back it up somewhere safe.
- Do not share it publicly — anyone with it can sign apps as you.
- The build scripts already contain its alias/passwords (that's how the
  APK gets signed automatically); if you ever change the password, update
  both build scripts to match.
- If the keystore is ever lost, the only fix is uninstalling the old app
  on the phone and installing a fresh-signed one (pairing/settings lost).

The player installer is not code-signed (NSIS only) — Windows SmartScreen
may show "unknown publisher" on first run; that's expected.

---

## 7. Troubleshooting

- **`npm install` fails / Electron download stalls** — retry; check
  antivirus isn't blocking `node_modules\electron`. Delete `node_modules`
  and re-run if it half-installed.
- **`package.js` says missing m4k-parent.exe** — it must be at
  `player\resources\host\m4k-parent.exe` (included in this zip).
- **Player opens but black screen** — `mpv.exe` missing/wrong build in
  `resources\mpv\`, or check `m4k-debug.log` / `m4k-mpv.log` next to M4K.exe.
- **`makensis` not found** — use the full path shown in section 2, or add
  the NSIS folder to PATH.
- **APK build: `aapt2`/`android.jar` not found** — `ANDROID_HOME` wrong or
  platform/build-tools 34 not installed (section 1).
- **APK build: javac errors** — `JAVA_HOME` must point at JDK **17**
  (not a JRE, not JDK 8/21-only setups without javac in PATH).
- **Phone says app not installed / signature mismatch** — APK was signed
  with a different keystore; rebuild with the included keystore, or
  uninstall the old app first.
