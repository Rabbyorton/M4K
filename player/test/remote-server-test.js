// M4K remote-server unit tests: real RFC6455 handshake + frames over a raw
// socket with a fake client (no ws dependency). Run directly or via run-tests.
'use strict';
const assert = require('assert');
const net = require('net');
const http = require('http');
const crypto = require('crypto');
const { createRemoteServer, encodeFrame, FrameParser, acceptKey,
  generatePairingCode, isPairingCode, codeMatches } = require('../src/remote-server');

// Minimal fake WebSocket client: manual upgrade + masked frames.
function fakeClient(port, query = '') {
  return new Promise((resolve, reject) => {
    const key = crypto.randomBytes(16).toString('base64');
    const sock = net.connect(port, '127.0.0.1');
    const parser = new FrameParser(4 * 1024 * 1024);
    const client = { sock, messages: [], rawFrames: [], waiters: [], closed: false, accept: null };
    let head = Buffer.alloc(0), upgraded = false;
    const deliver = (obj) => {
      client.messages.push(obj);
      client.waiters = client.waiters.filter(w => !w(obj));
    };
    client.waitFor = (pred, ms = 3000) => new Promise((res, rej) => {
      const hit = client.messages.find(pred);
      if (hit) return res(hit);
      const timer = setTimeout(() => rej(new Error('timeout waiting for message; got ' +
        JSON.stringify(client.messages.map(m => m.type)))), ms);
      client.waiters.push((obj) => { if (pred(obj)) { clearTimeout(timer); res(obj); return true; } return false; });
    });
    client.send = (obj) => sock.write(encodeFrame(JSON.stringify(obj), { mask: true }));
    client.sendRaw = (buf) => sock.write(buf);
    sock.on('connect', () => {
      sock.write('GET /' + query + ' HTTP/1.1\r\nHost: 127.0.0.1:' + port + '\r\n' +
        'Upgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ' + key +
        '\r\nSec-WebSocket-Version: 13\r\n\r\n');
    });
    sock.on('data', (chunk) => {
      if (!upgraded) {
        head = Buffer.concat([head, chunk]);
        const end = head.indexOf('\r\n\r\n');
        if (end < 0) return;
        const headers = head.subarray(0, end).toString();
        assert.ok(headers.startsWith('HTTP/1.1 101'), 'upgrade 101: ' + headers.split('\r\n')[0]);
        const m = headers.match(/Sec-WebSocket-Accept: (\S+)/i);
        client.accept = m && m[1];
        assert.strictEqual(client.accept, acceptKey(key), 'Sec-WebSocket-Accept matches RFC6455');
        upgraded = true;
        resolve(client);
        chunk = head.subarray(end + 4);
        if (!chunk.length) return;
      }
      for (const f of parser.push(chunk)) {
        client.rawFrames.push(f);
        if (f.opcode === 0x1) deliver(JSON.parse(f.payload.toString('utf8')));
        if (f.opcode === 0x8) client.closed = true;
      }
    });
    sock.on('close', () => { client.closed = true; });
    sock.on('error', (e) => { if (!upgraded) reject(e); });
  });
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function runRemoteTests(ok) {
  ok = ok || ((c, m) => assert.ok(c, m));
  // RFC6455 accept-key known vector (RFC 6455 §1.3)
  ok(acceptKey('dGhlIHNhbXBsZSBub25jZQ==') === 's3pPLMBiTxaQ9kYGzzhZRbK+xOo=', 'acceptKey RFC vector');
  ok(isPairingCode(generatePairingCode()) && isPairingCode('001234') && !isPairingCode('12345'), 'pairing code shape');
  ok(codeMatches('001234', '001234') && codeMatches(1234, '001234') && !codeMatches('123456', '001234'), 'codeMatches incl numeric pad');

  // Frame codec round-trip: small, 16-bit length, masked, fragmented parse
  {
    const p = new FrameParser();
    const big = 'x'.repeat(500);
    const frames = p.push(Buffer.concat([
      encodeFrame('hi', { mask: Buffer.from([1, 2, 3, 4]) }),
      encodeFrame(big, { mask: true }),
      encodeFrame('part1', { mask: true, fin: false }),
      encodeFrame('part2', { mask: true, opcode: 0x0 })
    ]));
    ok(frames.length === 4 && frames[0].payload.toString() === 'hi' && frames[0].masked, 'frame codec small masked');
    ok(frames[1].payload.toString() === big, 'frame codec 16-bit length');
    ok(!frames[2].fin && frames[3].opcode === 0x0, 'frame codec fragmentation markers');
    // split TCP chunks reassemble
    const wire = encodeFrame('{"type":"ping"}', { mask: true });
    const p2 = new FrameParser();
    ok(p2.push(wire.subarray(0, 3)).length === 0 && p2.push(wire.subarray(3))[0].payload.toString() === '{"type":"ping"}',
      'frame parser split chunks');
  }

  const commands = [], mouse = [];
  let fakeState = { title: 'Frieren - 12', position: 754, duration: 1420, paused: false,
    volume: 85, muted: false, speed: 1, fullscreen: false, episodes: [] };
  const remote = createRemoteServer({ port: 0, code: '001234',
    getState: () => fakeState,
    onCommand: (msg) => {
      commands.push(msg);
      if (msg.command === 'screenshot') return { reply: { type: 'screenshot', ok: true, name: 'x.png', thumbBase64: 'AAAA' } };
      if (msg.command === 'bogus') throw new Error('unknown-command');
      return { echoed: msg.command };
    },
    onMouse: (msg) => { mouse.push(msg); return {}; } });
  const info = await remote.start();
  ok(info.running && info.port > 0 && info.code === '001234', 'server starts on ephemeral port');

  // Plain HTTP discovery (no code leaked)
  const httpBody = await new Promise((res, rej) => {
    http.get({ host: '127.0.0.1', port: info.port, path: '/' }, (r) => {
      let b = ''; r.on('data', d => b += d); r.on('end', () => res(b));
    }).on('error', rej);
  });
  ok(JSON.parse(httpBody).app === 'M4K' && !httpBody.includes('001234'), 'HTTP discovery without code');

  const c = await fakeClient(info.port);
  const hello = await c.waitFor(m => m.type === 'hello');
  ok(hello.app === 'M4K' && hello.protocol === 1 && hello.authRequired === true, 'hello shape');

  // Command before auth is rejected, handler not called
  c.send({ type: 'command', id: 1, command: 'toggle' });
  const unauth = await c.waitFor(m => m.type === 'error' && m.id === 1);
  ok(unauth.error === 'unauthorized' && commands.length === 0, 'unauthorized command rejected');

  // Wrong code, then right code -> auth-ok + immediate state
  c.send({ type: 'auth', code: '999999' });
  ok((await c.waitFor(m => m.type === 'auth-error')).error === 'wrong-code', 'wrong code auth-error');
  c.send({ type: 'auth', code: '001234', device: 'Test Phone' });
  await c.waitFor(m => m.type === 'auth-ok');
  const st = await c.waitFor(m => m.type === 'state');
  ok(st.title === 'Frieren - 12' && st.position === 754 && st.protocol === 1, 'state pushed after auth');
  ok(remote.clients === 1, 'authed client counted');

  // Command dispatch + ack + state re-push; >125-byte payload (16-bit length)
  c.send({ type: 'command', id: 7, command: 'seek', position: 900, pad: 'y'.repeat(300) });
  const ack = await c.waitFor(m => m.type === 'ack' && m.id === 7);
  ok(ack.ok === true && ack.command === 'seek' && ack.echoed === 'seek', 'command ack shape');
  ok(commands.at(-1).position === 900, 'command fields reach handler');
  fakeState = { ...fakeState, position: 900 };
  remote.broadcastState();
  ok((await c.waitFor(m => m.type === 'state' && m.position === 900)).position === 900, 'broadcastState push');

  // Screenshot reply + unknown command error
  c.send({ type: 'command', id: 8, command: 'screenshot' });
  const shot = await c.waitFor(m => m.type === 'screenshot');
  ok(shot.ok && shot.id === 8 && shot.thumbBase64 === 'AAAA', 'screenshot reply shape');
  c.send({ type: 'command', id: 9, command: 'bogus' });
  const err = await c.waitFor(m => m.type === 'error' && m.id === 9);
  ok(err.ok === false && err.error === 'unknown-command', 'command error shape');

  // Mouse: no ack without id, ack with id
  const before = c.messages.length;
  c.send({ type: 'mouse', action: 'move', dx: 12, dy: -4 });
  c.send({ type: 'mouse', id: 10, action: 'click', button: 'left' });
  const mack = await c.waitFor(m => m.type === 'ack' && m.id === 10);
  ok(mack.action === 'click', 'mouse ack when id given');
  ok(mouse.length === 2 && mouse[0].dx === 12 && mouse[0].dy === -4, 'mouse move reaches handler');
  ok(!c.messages.slice(before).some(m => m.type === 'ack' && m.action === 'move'), 'mouse move not acked without id');

  // Fragmented client message + ping frame -> pong frame
  const frag = Buffer.concat([
    encodeFrame('{"type":"command","id":11,"command":"tog', { mask: true, fin: false }),
    encodeFrame('gle"}', { mask: true, opcode: 0x0 })]);
  c.sendRaw(frag);
  ok((await c.waitFor(m => m.type === 'ack' && m.id === 11)).command === 'toggle', 'fragmented message reassembled');
  c.sendRaw(encodeFrame('hb', { mask: true, opcode: 0x9 }));
  await sleep(120);
  ok(c.rawFrames.some(f => f.opcode === 0xa && f.payload.toString() === 'hb'), 'ping frame answered with pong');
  c.send({ type: 'ping', id: 12 });
  ok((await c.waitFor(m => m.type === 'pong')).id === 12, 'JSON ping/pong');

  // Query-code pairing in one step
  const c2 = await fakeClient(info.port, '?code=001234');
  await c2.waitFor(m => m.type === 'auth-ok');
  ok(remote.clients === 2, 'query code pairs immediately');

  // Regenerate disconnects everyone and rotates the code
  const newCode = remote.regenerateCode();
  ok(isPairingCode(newCode) && newCode !== '001234', 'regenerate rotates code');
  await sleep(200);
  ok(c.closed && c2.closed && remote.clients === 0, 'regenerate disconnects paired clients');

  // Unmasked client frame = protocol close
  const c3 = await fakeClient(info.port);
  await c3.waitFor(m => m.type === 'hello');
  c3.sendRaw(encodeFrame('{"type":"ping"}')); // server-style unmasked frame
  await sleep(200);
  ok(c3.closed, 'unmasked client frame closed');

  remote.stop();
  await sleep(50);
  ok(!remote.getInfo().running, 'server stops');
}

if (require.main === module) {
  let n = 0;
  runRemoteTests((c, m) => { assert.ok(c, m); n++; })
    .then(() => console.log(`M4K remote tests: ${n} passed`))
    .catch((e) => { console.error(e); process.exit(1); });
}
module.exports = { runRemoteTests };
