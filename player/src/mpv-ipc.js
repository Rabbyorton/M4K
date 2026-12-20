// M4K mpv JSON IPC client (named pipe on Windows, unix socket elsewhere)
'use strict';
const net = require('net');
const { StringDecoder } = require('string_decoder');
const { EventEmitter } = require('events');

function buildMessage(command, requestId) {
  const msg = { command };
  if (requestId != null) msg.request_id = requestId;
  return JSON.stringify(msg) + '\n';
}
const OBSERVE = ['time-pos','duration','pause','volume','mute','speed','media-title','path','filename',
  'track-list','chapter-list','chapter','sid','aid','sub-visibility','loop-file','eof-reached','idle-active',
  'width','height','video-codec','audio-codec','container-fps','estimated-vf-fps','avsync','frame-drop-count',
  'vo-drop-frame-count','demuxer-cache-time','video-bitrate','audio-bitrate','file-size','file-format','audio-params','cache-speed','percent-pos',
  'sub-delay','audio-delay','video-params','seekable','paused-for-cache','cache-buffering-state','vo-configured','current-vo'];

class MpvIpc extends EventEmitter {
  constructor(pipePath) { super(); this.pipePath = pipePath; this.sock = null; this.buf = ''; this.rid = 0; this.pending = new Map(); this.connected = false; this.queue = []; this.closedFlag = false; this.decoder = new StringDecoder('utf8'); }
  connect(retries = 60) {
    const attempt = (n) => { if (this.closedFlag) return;
      const sock = net.connect(this.pipePath);
      sock.on('connect', () => { if (this.closedFlag) { sock.destroy(); return; }
        this.sock = sock; this.connected = true; this.emit('connected');
        const q = this.queue; this.queue = []; q.forEach(c => this.send(c)); // flush clicks made before pipe was ready
        OBSERVE.forEach((p, i) => this.send(['observe_property', i + 1, p]));
      });
      sock.on('data', (d) => this._data(d));
      sock.on('error', () => { if (!this.connected && n > 0) setTimeout(() => attempt(n - 1), 150); else this.emit('error'); });
      sock.on('close', () => { if (this.sock !== sock) return; const was = this.connected; this.connected = false; this.sock = null; this._failPending('closed'); if (was) this.emit('closed'); });
    };
    attempt(retries);
  }
  _data(d) {
    this.buf += this.decoder.write(d); if (this.buf.length > 4000000) this.buf = this.buf.slice(-1000000);
    let i;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i); this.buf = this.buf.slice(i + 1);
      if (!line.trim()) continue;
      let msg; try { msg = JSON.parse(line); } catch { continue; }
      if (!msg || typeof msg !== 'object' || Array.isArray(msg)) continue; // v3.0.2: a 'null' line used to throw inside the socket handler
      if (msg.event) this.emit('event', msg);
      else if (msg.request_id != null && this.pending.has(msg.request_id)) {
        const { resolve } = this.pending.get(msg.request_id); this.pending.delete(msg.request_id); resolve(msg);
      }
    }
  }
  send(command) { if (this.sock && this.connected) this.sock.write(buildMessage(command));
    else if (this.queue.length < 80) this.queue.push(command); } // queue instead of dropping button presses
  request(command) {
    return new Promise((resolve) => {
      if (!this.sock || !this.connected) return resolve({ error: 'not connected' });
      const id = ++this.rid;
      const timer = setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); resolve({ error: 'timeout' }); } }, 4000);
      this.pending.set(id, { resolve: (m) => { clearTimeout(timer); resolve(m); } }); // v3.0.2: no timer left per request
      this.sock.write(buildMessage(command, id));
    });
  }
  setProp(name, value) {
    if (!this.sock || !this.connected) { this.send(['set_property', name, value]); return; } // queued until pipe is ready
    // v3.0.0: previously fire-and-forget, so an invalid option name/value failed silently forever.
    this.request(['set_property', name, value]).then(r => {
      if (r && r.error && r.error !== 'success') this.emit('prop-error', { name, value, error: r.error });
    });
  }
  getProp(name) { return this.request(['get_property', name]).then(r => r.data); }
  command(...args) { this.send(args); }
  _failPending(error) { for (const { resolve } of this.pending.values()) resolve({ error }); this.pending.clear(); } // callers never wait 4s on a dead pipe
  close() { this.closedFlag = true; this.queue = []; this._failPending('closed'); if (this.sock) this.sock.destroy(); }
}
module.exports = { MpvIpc, buildMessage, OBSERVE };
