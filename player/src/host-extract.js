// Embedded native parent host (m4k-parent.exe) extraction.
//
// The host exe ships INSIDE app.asar (assets/host/m4k-parent.exe) so an
// app.asar-only update carries it too — no separate resources/host file
// needs to be placed. At runtime the main process extracts it to
// <userData>/host/m4k-parent.exe (sha256-checked, atomic tmp+rename) and
// spawns it from there. If the embedded bytes are unavailable, fall back
// to an external resources/host/m4k-parent.exe when present.
'use strict';
const crypto = require('crypto');
const path = require('path');

function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }

// opts: { embeddedPath, externalPath, userDataDir, fsImpl?, log? }
// Returns { path, source, sha256 } or null when no host is available.
// source: 'extracted' | 'extracted-cached' | 'extracted-stale' | 'external'
function ensureHostExe(opts) {
  const f = opts.fsImpl || require('fs');
  const log = opts.log || (() => {});
  const target = path.join(opts.userDataDir, 'host', 'm4k-parent.exe');

  let embedded = null;
  try {
    if (opts.embeddedPath && f.existsSync(opts.embeddedPath))
      embedded = f.readFileSync(opts.embeddedPath);
  } catch (e) { log('embedded host read failed', e.message); }

  if (embedded && embedded.length) {
    const want = sha256(embedded);
    // Already extracted and identical: spawn the cached copy.
    try {
      if (f.existsSync(target) && sha256(f.readFileSync(target)) === want)
        return { path: target, source: 'extracted-cached', sha256: want };
    } catch (e) { log('extracted host check failed', e.message); }
    // Atomic write: tmp file in the same directory, then rename over.
    const dir = path.dirname(target);
    const tmp = path.join(dir, 'm4k-parent.exe.tmp-' + process.pid);
    try {
      f.mkdirSync(dir, { recursive: true });
      try { // v3.0.2: leftovers from a crashed earlier run (other pids) would pile up forever
        if (f.readdirSync) for (const n of f.readdirSync(dir)) if (n.startsWith('m4k-parent.exe.tmp-') && path.join(dir, n) !== tmp) { try { f.unlinkSync(path.join(dir, n)); } catch {} }
      } catch {}
      f.writeFileSync(tmp, embedded);
      if (sha256(f.readFileSync(tmp)) !== want)
        throw new Error('extracted host hash mismatch after write');
      try {
        f.renameSync(tmp, target);
      } catch (e) {
        // Target may be a running/locked older host on Windows. Keep it
        // rather than failing: it is still a working host.
        try { f.unlinkSync(tmp); } catch {}
        if (f.existsSync(target)) {
          log('host extract rename failed, keeping existing copy', e.message);
          return { path: target, source: 'extracted-stale', sha256: null }; // v3.0.2: the kept file is NOT the embedded build, don't claim its hash
        }
        throw e;
      }
      log('parent host extracted from app.asar', { target, bytes: embedded.length, sha256: want });
      return { path: target, source: 'extracted', sha256: want };
    } catch (e) {
      try { f.unlinkSync(tmp); } catch {}
      log('parent host extraction failed', e.message);
      // fall through to external copy
    }
  }

  if (opts.externalPath && f.existsSync(opts.externalPath))
    return { path: opts.externalPath, source: 'external', sha256: null };
  return null;
}

module.exports = { ensureHostExe, sha256 };
