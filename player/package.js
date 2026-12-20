// Package M4K for Windows x64 (run from Linux or Windows).
'use strict';
const packager = require('@electron/packager');
const fs = require('fs'), path = require('path');
const crypto = require('crypto');
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

// Embed the native parent host INSIDE app.asar (assets/host/) so an
// app.asar-only update carries it; main.js extracts it to userData/host/
// at runtime. resources/host is still shipped as an external fallback.
{
  const src = path.join(__dirname, 'resources', 'host', 'm4k-parent.exe');
  const dst = path.join(__dirname, 'assets', 'host', 'm4k-parent.exe');
  if (!fs.existsSync(src)) throw new Error('missing ' + src + ' — build native/m4k-parent first');
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  console.log('embedded host synced to assets/host:', fs.statSync(dst).size, 'bytes sha256', sha256(fs.readFileSync(dst)));
}

(async () => {
  const out = await packager({
    dir: '.',
    name: 'M4K',
    platform: 'win32',
    arch: 'x64',
    out: 'dist-pack',
    overwrite: true,
    prune: true,
    asar: { unpackDir: 'node_modules/{koffi,@koromix}' },
    extraResource: ['resources/mpv', 'resources/host'],
    ignore: [/^\/dist-pack/, /^\/test/, /^\/resources/, /^\/package\.js$/, /^\/reference/]
  });
  const dir = out[0];
  // Embed Rabby's app icon into M4K.exe (pure-JS resedit; no wine/rcedit
  // needed on Linux). Verified by reading the icon group back.
  {
    const { NtExecutable, NtExecutableResource, Data, Resource } = await import('resedit');
    const exePath = path.join(dir, 'M4K.exe');
    const exe = NtExecutable.from(fs.readFileSync(exePath));
    const res = NtExecutableResource.from(exe);
    const iconFile = Data.IconFile.from(fs.readFileSync(path.join(__dirname, 'assets', 'icon', 'm4k.ico')));
    // Replace the ONLY icon group (id 1, lang 1033 — what Explorer reads).
    // m4k.ico: BMP/DIB entries 16-64 + PNG 128/256 (all-PNG in v2.4 left
    // Explorer showing the Electron atom on Rabby's PC).
    Resource.IconGroupEntry.replaceIconsForResource(res.entries, 1, 1033, iconFile.icons.map(i => i.data));
    // Version metadata: no more 'Company: GitHub, Inc.' in Explorer tooltips.
    const version = require('./package.json').version;
    for (const vi of Resource.VersionInfo.fromEntries(res.entries)) {
      vi.setStringValues({ lang: 1033, codepage: 1200 }, {
        CompanyName: 'M4K', FileDescription: 'M4K Player', FileVersion: version,
        InternalName: 'M4K', LegalCopyright: 'M4K', OriginalFilename: 'M4K.exe',
        ProductName: 'M4K', ProductVersion: version });
      const [maj, min, pat] = version.split('.').map(Number);
      vi.setFileVersion(maj, min, pat, 0, 1033); vi.setProductVersion(maj, min, pat, 0, 1033);
      vi.outputToResourceEntries(res.entries);
    }
    res.outputResource(exe);
    fs.writeFileSync(exePath, Buffer.from(exe.generate()));
    // Verify by reading back: one group, sizes, entry formats, metadata.
    const check = NtExecutableResource.from(NtExecutable.from(fs.readFileSync(exePath)));
    const groups = Resource.IconGroupEntry.fromEntries(check.entries);
    const sizes = groups.flatMap(g => g.icons.map(i => i.width === 0 ? 256 : i.width)).sort((a, b) => a - b);
    if (groups.length !== 1 || groups[0].id !== 1 || sizes.join(',') !== '16,20,24,30,32,36,40,48,64,128,256')
      throw new Error('exe icon embed failed, groups/sizes: ' + groups.length + ' ' + sizes.join(','));
    // Byte-for-byte: every exe icon entry must equal the m4k.ico entry of
    // the same size (transparent TV artwork, not a stale cached icon).
    const icoBuf = fs.readFileSync(path.join(__dirname, 'assets', 'icon', 'm4k.ico'));
    const icoBySize = new Map();
    for (let i = 0, n = icoBuf.readUInt16LE(4); i < n; i++) {
      const o = 6 + i * 16, size = icoBuf[o] || 256;
      icoBySize.set(size, icoBuf.subarray(icoBuf.readUInt32LE(o + 12),
        icoBuf.readUInt32LE(o + 12) + icoBuf.readUInt32LE(o + 8)));
    }
    const groupIcons = groups[0].icons;
    for (const e of check.entries.filter(e => e.type === 3)) {
      const magic = Buffer.from(e.bin).subarray(0, 4);
      const isPng = magic.equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      const isBmp = magic.readUInt32LE(0) === 40; // BITMAPINFOHEADER
      if (!isPng && !isBmp) throw new Error('icon entry id ' + e.id + ' unknown format');
      console.log(' icon entry id', e.id, isPng ? 'PNG' : 'BMP', e.bin.byteLength || e.bin.length, 'bytes');
    }
    for (const gi of groupIcons) {
      const size = gi.width === 0 ? 256 : gi.width;
      const entry = check.entries.find(e => e.type === 3 && e.id === gi.iconID);
      if (!entry || !Buffer.from(entry.bin).equals(icoBySize.get(size)))
        throw new Error('exe icon ' + size + 'px does not match assets/icon/m4k.ico');
    }
    console.log('exe icon bytes verified identical to m4k.ico (sha256 ' + sha256(icoBuf) + ')');
    const strings = Resource.VersionInfo.fromEntries(check.entries)[0]
      .getStringValues({ lang: 1033, codepage: 1200 });
    if (strings.CompanyName !== 'M4K' || strings.FileDescription !== 'M4K Player')
      throw new Error('version metadata wrong: ' + JSON.stringify(strings));
    console.log('exe icon + metadata embedded + verified:', sizes.join('/'), strings.CompanyName);
  }
  // Verify the host exe bytes are really inside app.asar (not unpacked):
  // extract from the asar and compare hashes. Packaging fails loudly.
  {
    const asar = require('@electron/asar');
    const asarPath = path.join(dir, 'resources', 'app.asar');
    const want = sha256(fs.readFileSync(path.join(__dirname, 'assets', 'host', 'm4k-parent.exe')));
    const got = asar.extractFile(asarPath, 'assets/host/m4k-parent.exe');
    if (!got || sha256(got) !== want)
      throw new Error('embedded host missing/mismatched inside app.asar');
    const stat = asar.statFile(asarPath, 'assets/host/m4k-parent.exe');
    if (stat.unpacked) throw new Error('embedded host is asar.unpacked, must be inside asar');
    console.log('embedded host verified inside app.asar:', got.length, 'bytes sha256', want);
  }
  for (const f of ['README.md', 'Make M4K Default Player.bat', 'Remove M4K Default Player.bat'])
    fs.copyFileSync(f, path.join(dir, f));
  fs.mkdirSync(path.join(dir, 'shaders-custom'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'fonts'), { recursive: true }); // portable custom subtitle fonts
  console.log('packaged:', dir);
})().catch(e => { console.error(e); process.exit(1); });
