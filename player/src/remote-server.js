// M4K phone-remote server: minimal RFC 6455 WebSocket server over http/net.
// No new dependencies (there is no `ws` in node_modules). Text frames only,
// JSON messages. See REMOTE-PROTOCOL.md for the exact wire shapes.
//
//   const remote = createRemoteServer({ port, code, getState, onCommand, onMouse, log });
//   await remote.start(); remote.broadcastState(); remote.stop();
//
// Auth: client must send {"type":"auth","code":"123456"} (or connect with
// ?code=123456) before any command/mouse message is accepted.
'use strict';
const http = require('http');
const crypto = require('crypto');
const os = require('os');

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const DEFAULT_PORT = 47811;
const MAX_PAYLOAD = 1024 * 1024; // commands are tiny; episode thumbs go server->client
const AUTH_TIMEOUT_MS = 30000;
const MAX_AUTH_ATTEMPTS = 5;
const PING_INTERVAL_MS = 25000;
const DEAD_AFTER_MS = 65000;

function acceptKey(key) {
  return crypto.createHash('sha1').update(String(key) + WS_GUID).digest('base64');
}
function generatePairingCode() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}
function isPairingCode(v) { return typeof v === 'string' && /^\d{6}$/.test(v); }
function codeMatches(given, expected) {
  let g = given;
  if (typeof g === 'number' && Number.isFinite(g)) g = String(Math.trunc(g)).padStart(6, '0');
  if (!isPairingCode(g) || !isPairingCode(expected)) return false;
  return crypto.timingSafeEqual(Buffer.from(g), Buffer.from(expected));
}
function lanAddresses() {
  const out = [];
  let ifaces = {};
  try { ifaces = os.networkInterfaces(); } catch {}
  for (const list of Object.values(ifaces)) {
    for (const a of list || []) {
      if (a && a.family === 'IPv4' && !a.internal && a.address) out.push(a.address);
    }
  }
  // Private LAN ranges first (what the phone can actually reach).
  const rank = (ip) => /^192\.168\./.test(ip) ? 0 : /^10\./.test(ip) ? 1
    : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3;
  return [...new Set(out)].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

// Encode one frame. Server frames are unmasked; opts.mask (Buffer(4) or true)
// exists so tests / fake clients can produce legal client frames.
function encodeFrame(payload, opts = {}) {
  const opcode = opts.opcode == null ? 0x1 : opts.opcode;
  const fin = opts.fin === false ? 0 : 0x80;
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
  const maskKey = opts.mask ? (Buffer.isBuffer(opts.mask) ? opts.mask : crypto.randomBytes(4)) : null;
  let header;
  if (data.length < 126) {
    header = Buffer.alloc(2);
    header[1] = data.length;
  } else if (data.length <= 0xffff) {
    header = Buffer.alloc(4);
    header[1] = 126; header.writeUInt16BE(data.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[1] = 127; header.writeBigUInt64BE(BigInt(data.length), 2);
  }
  header[0] = fin | opcode;
  if (!maskKey) return Buffer.concat([header, data]);
  header[1] |= 0x80;
  const masked = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i++) masked[i] = data[i] ^ maskKey[i & 3];
  return Buffer.concat([header, maskKey, masked]);
}

// Incremental frame parser. push(chunk) -> [{fin, opcode, payload, masked}]
// Throws {closeCode, message} on protocol violations / oversized payloads.
class FrameParser {
  constructor(maxPayload = MAX_PAYLOAD) { this.buf = Buffer.alloc(0); this.maxPayload = maxPayload; }
  push(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    const frames = [];
    for (;;) {
      const b = this.buf;
      if (b.length < 2) break;
      const fin = !!(b[0] & 0x80), opcode = b[0] & 0x0f;
      const masked = !!(b[1] & 0x80);
      let len = b[1] & 0x7f, off = 2;
      if (len === 126) { if (b.length < off + 2) break; len = b.readUInt16BE(off); off += 2; }
      else if (len === 127) {
        if (b.length < off + 8) break;
        const big = b.readBigUInt64BE(off); off += 8;
        if (big > BigInt(this.maxPayload)) throw { closeCode: 1009, message: 'frame too large' };
        len = Number(big);
      }
      if (len > this.maxPayload) throw { closeCode: 1009, message: 'frame too large' };
      let maskKey = null;
      if (masked) { if (b.length < off + 4) break; maskKey = b.subarray(off, off + 4); off += 4; }
      if (b.length < off + len) break;
      let payload = b.subarray(off, off + len);
      if (maskKey) {
        payload = Buffer.from(payload);
        for (let i = 0; i < payload.length; i++) payload[i] ^= maskKey[i & 3];
      } else payload = Buffer.from(payload);
      this.buf = b.subarray(off + len);
      frames.push({ fin, opcode, payload, masked });
    }
    return frames;
  }
}

function createRemoteServer(opts = {}) {
  const log = opts.log || (() => {});
  const getState = opts.getState || (() => ({}));
  const onCommand = opts.onCommand || (() => { throw new Error('no command handler'); });
  const onMouse = opts.onMouse || (() => { throw new Error('mouse not available'); });
  const onClientsChanged = opts.onClientsChanged || (() => {});
  const onAuthed = opts.onAuthed || (() => {});
  let code = isPairingCode(opts.code) ? opts.code : generatePairingCode();
  let server = null, port = opts.port == null ? DEFAULT_PORT : opts.port;
  let pingTimer = null, nextClientId = 1;
  const clients = new Set();

  const authedCount = () => [...clients].filter(c => c.authed).length;
  function getInfo() {
    return { running: !!server, port, code, addresses: lanAddresses(),
      clients: authedCount(), connections: clients.size, protocol: 1 };
  }
  function sendJson(client, obj) {
    if (client.closed || client.sock.destroyed) return false;
    try { client.sock.write(encodeFrame(JSON.stringify(obj))); return true; } catch { return false; }
  }
  function stateMessage(full) { return { type: 'state', protocol: 1, ...getState(full) }; }
  function sendState(client, full = true) { try { sendJson(client, stateMessage(full)); } catch (e) { log('remote state failed', e.message); } }
  function broadcast(obj) { for (const c of clients) if (c.authed) sendJson(c, obj); }
  function broadcastState(full = false) { if (authedCount()) broadcast(stateMessage(full)); }

  function closeClient(client, closeCode, reason) {
    if (client.closed) return;
    client.closed = true;
    clearTimeout(client.authTimer);
    try {
      const payload = Buffer.alloc(2 + Buffer.byteLength(reason || ''));
      payload.writeUInt16BE(closeCode || 1000, 0);
      if (reason) payload.write(reason, 2);
      client.sock.write(encodeFrame(payload, { opcode: 0x8 }));
    } catch {}
    try { client.sock.end(); } catch {}
    setTimeout(() => { try { client.sock.destroy(); } catch {} }, 250).unref?.();
    clients.delete(client);
    onClientsChanged(getInfo());
  }

  async function handleMessage(client, text) {
    let msg;
    try { msg = JSON.parse(text); } catch { sendJson(client, { type: 'error', ok: false, error: 'bad-json' }); return; }
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
      sendJson(client, { type: 'error', ok: false, error: 'bad-message' }); return;
    }
    if (msg.type === 'ping') { sendJson(client, { type: 'pong', ...(msg.id != null ? { id: msg.id } : {}) }); return; }
    if (msg.type === 'auth') {
      if (client.authed) { sendJson(client, { type: 'auth-ok', protocol: 1 }); sendState(client); return; }
      if (codeMatches(msg.code, code)) {
        client.authed = true; client.device = typeof msg.device === 'string' ? msg.device.slice(0, 64) : '';
        clearTimeout(client.authTimer);
        log('remote client paired', { id: client.id, device: client.device, from: client.remoteAddress });
        sendJson(client, { type: 'auth-ok', protocol: 1 });
        sendState(client);
        onClientsChanged(getInfo()); onAuthed(client);
      } else {
        client.authAttempts++;
        log('remote auth FAILED', { from: client.remoteAddress, attempts: client.authAttempts });
        sendJson(client, { type: 'auth-error', ok: false, error: 'wrong-code' });
        if (client.authAttempts >= MAX_AUTH_ATTEMPTS) closeClient(client, 1008, 'too many attempts');
      }
      return;
    }
    if (!client.authed) {
      sendJson(client, { type: 'error', ok: false, error: 'unauthorized',
        ...(msg.id != null ? { id: msg.id } : {}) });
      return;
    }
    if (msg.type === 'command' || msg.type === 'mouse') {
      const isMouse = msg.type === 'mouse';
      try {
        const result = await (isMouse ? onMouse(msg, client) : onCommand(msg, client));
        if (result && result.reply) {
          sendJson(client, { ...result.reply, ...(msg.id != null ? { id: msg.id } : {}) });
        } else if (!isMouse || msg.id != null) {
          // Mouse moves are a stream: ack only when the client asked (id set).
          sendJson(client, { type: 'ack', ok: true,
            ...(msg.id != null ? { id: msg.id } : {}),
            ...(isMouse ? { action: msg.action } : { command: msg.command }),
            ...(result && typeof result === 'object' ? result : {}) });
        }
        if (!isMouse) sendState(client, false); // light push; full state on auth / explicit state command
      } catch (e) {
        sendJson(client, { type: 'error', ok: false, error: String((e && e.message) || e),
          ...(msg.id != null ? { id: msg.id } : {}),
          ...(isMouse ? { action: msg.action } : { command: msg.command }) });
      }
      return;
    }
    sendJson(client, { type: 'error', ok: false, error: 'unknown-type',
      ...(msg.id != null ? { id: msg.id } : {}) });
  }

  function onUpgrade(req, sock) {
    const key = req.headers['sec-websocket-key'];
    if (!key || String(req.headers.upgrade || '').toLowerCase() !== 'websocket') {
      sock.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n'); sock.destroy(); return;
    }
    sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
      'Sec-WebSocket-Accept: ' + acceptKey(key) + '\r\n\r\n');
    sock.setNoDelay(true);
    const client = { id: nextClientId++, sock, authed: false, authAttempts: 0, device: '',
      remoteAddress: sock.remoteAddress || '', lastSeen: Date.now(), closed: false,
      parser: new FrameParser(), fragOpcode: 0, fragParts: [], authTimer: null };
    clients.add(client);
    client.authTimer = setTimeout(() => { if (!client.authed) closeClient(client, 1008, 'auth timeout'); }, AUTH_TIMEOUT_MS);
    client.authTimer.unref?.();

    // Optional one-step pairing: ws://host:47811/?code=123456
    let queryCode = null;
    try { queryCode = new URL(req.url, 'http://localhost').searchParams.get('code'); } catch {}
    sendJson(client, { type: 'hello', app: 'M4K', protocol: 1, authRequired: true });
    if (queryCode != null) {
      if (codeMatches(queryCode, code)) {
        client.authed = true; clearTimeout(client.authTimer);
        log('remote client paired (query code)', { id: client.id, from: client.remoteAddress });
        sendJson(client, { type: 'auth-ok', protocol: 1 }); sendState(client);
        onClientsChanged(getInfo()); onAuthed(client);
      } else {
        sendJson(client, { type: 'auth-error', ok: false, error: 'wrong-code' });
      }
    }

    sock.on('data', (chunk) => {
      client.lastSeen = Date.now();
      let frames;
      try { frames = client.parser.push(chunk); }
      catch (e) { closeClient(client, e.closeCode || 1002, e.message || 'protocol error'); return; }
      for (const f of frames) {
        if (!f.masked) { closeClient(client, 1002, 'client frames must be masked'); return; }
        if (f.opcode === 0x8) { closeClient(client, 1000, ''); return; }
        if (f.opcode === 0x9) { try { sock.write(encodeFrame(f.payload, { opcode: 0xa })); } catch {} continue; }
        if (f.opcode === 0xa) continue;
        if (f.opcode === 0x1 || f.opcode === 0x2) {
          if (f.fin) { if (f.opcode === 0x1) handleMessage(client, f.payload.toString('utf8')); }
          else { client.fragOpcode = f.opcode; client.fragParts = [f.payload]; }
        } else if (f.opcode === 0x0) {
          client.fragParts.push(f.payload);
          const total = client.fragParts.reduce((n, p) => n + p.length, 0);
          if (total > MAX_PAYLOAD) { closeClient(client, 1009, 'message too large'); return; }
          if (f.fin) {
            const whole = Buffer.concat(client.fragParts);
            const op = client.fragOpcode; client.fragParts = []; client.fragOpcode = 0;
            if (op === 0x1) handleMessage(client, whole.toString('utf8'));
          }
        } else { closeClient(client, 1002, 'bad opcode'); return; }
      }
    });
    const drop = () => {
      if (client.closed) return;
      client.closed = true; clearTimeout(client.authTimer);
      clients.delete(client); onClientsChanged(getInfo());
    };
    sock.on('close', drop);
    sock.on('error', drop);
  }

  function start() {
    if (server) return Promise.resolve(getInfo());
    return new Promise((resolve, reject) => {
      const srv = http.createServer((req, res) => {
        // Plain HTTP = discovery/health check for the phone (no code leaked).
        const body = JSON.stringify({ app: 'M4K', remote: true, protocol: 1, port });
        res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
        res.end(body);
      });
      srv.on('upgrade', onUpgrade);
      srv.on('error', (e) => {
        if (e.code === 'EADDRINUSE' && port !== 0 && port < DEFAULT_PORT + 9) {
          port++; log('remote port busy, trying', port);
          server = null; start().then(resolve, reject);
        } else { server = null; reject(e); }
      });
      srv.listen(port, '0.0.0.0', () => {
        server = srv;
        port = srv.address().port;
        pingTimer = setInterval(() => {
          const now = Date.now();
          for (const c of [...clients]) {
            if (now - c.lastSeen > DEAD_AFTER_MS) { closeClient(c, 1001, 'dead'); continue; }
            try { c.sock.write(encodeFrame('', { opcode: 0x9 })); } catch {}
          }
        }, PING_INTERVAL_MS);
        pingTimer.unref?.();
        log('remote server listening', { port, addresses: lanAddresses() });
        resolve(getInfo());
      });
    });
  }

  function stop() {
    clearInterval(pingTimer); pingTimer = null;
    for (const c of [...clients]) closeClient(c, 1001, 'server stopping');
    if (server) { const s = server; server = null; s.close(); }
  }
  function setCode(newCode, disconnect = true) {
    if (!isPairingCode(newCode)) throw new Error('pairing code must be 6 digits');
    code = newCode;
    if (disconnect) for (const c of [...clients]) closeClient(c, 1008, 'pairing code changed');
    return code;
  }
  function regenerateCode() { return setCode(generatePairingCode(), true); }

  return { start, stop, getInfo, broadcast, broadcastState, sendState,
    setCode, regenerateCode, get code() { return code; },
    get port() { return port; }, get clients() { return authedCount(); } };
}

module.exports = { createRemoteServer, encodeFrame, FrameParser, acceptKey,
  generatePairingCode, isPairingCode, codeMatches, lanAddresses, DEFAULT_PORT };
