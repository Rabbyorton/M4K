package com.rabby.m4kremote;

import android.util.Base64;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.Charset;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Minimal RFC 6455 WebSocket client over a plain Socket. No dependencies.
 * Client frames are masked (required), server frames may be fragmented;
 * ping is answered with pong; a ping keepalive is sent every 25 s.
 * Reconnects with 1s -> 5s backoff until disconnect() or stopReconnect().
 */
public final class WsClient {
    public interface Listener {
        /** status: connecting | connected | disconnected | error ; detail may be "" */
        void onStatus(String status, String detail);
        void onMessage(String text);
    }

    private static final Charset UTF8 = Charset.forName("UTF-8");
    private static final int MAX_PAYLOAD = 16 * 1024 * 1024;
    private static final String GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

    private final Listener listener;
    private final SecureRandom random = new SecureRandom();
    private final ExecutorService sendExec = Executors.newSingleThreadExecutor();
    private volatile boolean wantConnected = false;
    private volatile boolean reconnectAllowed = true;
    private volatile Socket socket;
    private volatile OutputStream out;
    private volatile boolean open = false;
    private String host = "";
    private int port = 47811;
    @SuppressWarnings("unused") private String code = ""; // auth is sent by MainActivity on hello
    private Thread thread;

    public WsClient(Listener listener) { this.listener = listener; }

    public synchronized void connect(String host, int port, String code) {
        this.host = host == null ? "" : host.trim();
        this.port = port;
        this.code = code == null ? "" : code.trim();
        wantConnected = true;
        reconnectAllowed = true;
        closeSocket();
        if (thread == null || !thread.isAlive()) {
            thread = new Thread(new Runnable() {
                public void run() { loop(); }
            }, "m4k-ws");
            thread.setDaemon(true);
            thread.start();
        }
    }

    /** User-initiated disconnect: no reconnect. */
    public synchronized void disconnect() {
        wantConnected = false;
        reconnectAllowed = false;
        closeSocket();
        listener.onStatus("disconnected", "");
    }

    /** e.g. auth rejected: keep socket down, do not hammer with a wrong code. */
    public void stopReconnect() {
        reconnectAllowed = false;
        wantConnected = false;
        closeSocket();
    }

    public boolean isOpen() { return open; }
    public boolean wantConnected() { return wantConnected; }
    /** Watchdog: drop a half-open socket so the loop reconnects now. */
    public void forceReconnect() {
        if (!wantConnected) return;
        reconnectAllowed = true;
        closeSocket();
        if (thread == null || !thread.isAlive()) {
            thread = new Thread(new Runnable() {
                public void run() { loop(); }
            }, "m4k-ws");
            thread.setDaemon(true);
            thread.start();
        }
    }

    /** Queue a text frame. Returns false if not currently open. */
    public boolean send(final String text) {
        if (!open) return false;
        sendExec.execute(new Runnable() {
            public void run() {
                try { writeFrame(1, text.getBytes(UTF8)); }
                catch (Throwable t) { closeSocket(); }
            }
        });
        return true;
    }

    private void loop() {
        int backoffMs = 1000;
        while (wantConnected) {
            try {
                listener.onStatus("connecting", host + ":" + port);
                runOnce();
                backoffMs = 1000;
            } catch (Throwable t) {
                if (wantConnected) {
                    String m = t.getMessage();
                    listener.onStatus("error", m == null ? t.toString() : m);
                }
            } finally {
                open = false;
                closeSocket();
            }
            if (!wantConnected || !reconnectAllowed) break;
            listener.onStatus("disconnected", "retrying");
            try { Thread.sleep(backoffMs); } catch (InterruptedException e) { break; }
            backoffMs = Math.min(backoffMs * 2, 5000);
        }
        open = false;
    }

    private void runOnce() throws Exception {
        Socket s = new Socket();
        socket = s;
        s.connect(new InetSocketAddress(host, port), 3000);
        s.setTcpNoDelay(true);
        try { s.setKeepAlive(true); } catch (Throwable ignored) {}
        // Dead-connection detection: ping every 15 s elicits a pong, so
        // 50 s of silence means the socket is half-open (OEM battery saver / Wi-Fi
        // power save) -> throw, loop reconnects with backoff.
        try { s.setSoTimeout(50000); } catch (Throwable ignored) {}
        InputStream in = new BufferedInputStream(s.getInputStream(), 65536);
        out = s.getOutputStream();

        byte[] keyBytes = new byte[16];
        random.nextBytes(keyBytes);
        String key = Base64.encodeToString(keyBytes, Base64.NO_WRAP);
        String req = "GET / HTTP/1.1\r\n"
                + "Host: " + host + ":" + port + "\r\n"
                + "Upgrade: websocket\r\n"
                + "Connection: Upgrade\r\n"
                + "Sec-WebSocket-Key: " + key + "\r\n"
                + "Sec-WebSocket-Version: 13\r\n"
                + "User-Agent: M4K-Remote/1.3 Android\r\n\r\n";
        out.write(req.getBytes(UTF8));
        out.flush();

        String headers = readHeaders(in);
        String first = headers.split("\r\n", 2)[0];
        if (!first.contains("101")) throw new IOException("Handshake failed: " + first);
        // Verify Sec-WebSocket-Accept when the server sends it.
        String accept = headerValue(headers, "sec-websocket-accept");
        if (accept != null) {
            MessageDigest sha1 = MessageDigest.getInstance("SHA-1");
            String expected = Base64.encodeToString(
                    sha1.digest((key + GUID).getBytes(UTF8)), Base64.NO_WRAP);
            if (!expected.equals(accept.trim()))
                throw new IOException("Handshake failed: bad Sec-WebSocket-Accept");
        }

        open = true;
        listener.onStatus("connected", host + ":" + port);
        // Per REMOTE-PROTOCOL.md the server speaks first:
        //   <- {"type":"hello",...}   then client sends
        //   -> {"type":"auth","code":"001234","device":"..."}
        // MainActivity sends auth when hello arrives (also on reconnect).

        Thread keepalive = new Thread(new Runnable() {
            public void run() {
                while (open && wantConnected) {
                    try { Thread.sleep(15000); } catch (InterruptedException e) { return; }
                    if (!open) return;
                    try { writeFrame(9, new byte[0]); }
                    catch (Throwable t) { closeSocket(); return; }
                }
            }
        }, "m4k-ws-ping");
        keepalive.setDaemon(true);
        keepalive.start();

        readFrames(in);
    }

    private String readHeaders(InputStream in) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        int matched = 0; // progress matching \r\n\r\n
        long deadline = System.currentTimeMillis() + 8000;
        while (matched < 4) {
            if (System.currentTimeMillis() > deadline)
                throw new IOException("Handshake timed out");
            int b = in.read();
            if (b < 0) throw new IOException("PC closed during handshake");
            buf.write(b);
            if (buf.size() > 16384) throw new IOException("Handshake headers too large");
            if ((matched % 2 == 0 && b == '\r') || (matched % 2 == 1 && b == '\n')) matched++;
            else matched = (b == '\r') ? 1 : 0;
        }
        return new String(buf.toByteArray(), UTF8);
    }

    private static String headerValue(String headers, String name) {
        for (String line : headers.split("\r\n")) {
            int i = line.indexOf(':');
            if (i > 0 && line.substring(0, i).trim().equalsIgnoreCase(name))
                return line.substring(i + 1);
        }
        return null;
    }

    private void readFrames(InputStream in) throws IOException {
        ByteArrayOutputStream fragment = null;
        while (wantConnected) {
            int b0 = in.read();
            if (b0 < 0) throw new IOException("PC closed connection");
            int b1 = readByte(in);
            boolean fin = (b0 & 0x80) != 0;
            int opcode = b0 & 0x0F;
            boolean masked = (b1 & 0x80) != 0;
            long len = b1 & 0x7F;
            if (len == 126) len = (readByte(in) << 8) | readByte(in);
            else if (len == 127) {
                len = 0;
                for (int i = 0; i < 8; i++) len = (len << 8) | readByte(in);
            }
            if (len < 0 || len > MAX_PAYLOAD) throw new IOException("Frame too large: " + len);
            byte[] mask = new byte[4];
            if (masked) readFully(in, mask, 4);
            byte[] payload = new byte[(int) len];
            readFully(in, payload, (int) len);
            if (masked) for (int i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];

            switch (opcode) {
                case 0: // continuation
                    if (fragment == null) fragment = new ByteArrayOutputStream();
                    fragment.write(payload, 0, payload.length);
                    if (fragment.size() > MAX_PAYLOAD) throw new IOException("Message too large");
                    if (fin) {
                        listener.onMessage(new String(fragment.toByteArray(), UTF8));
                        fragment = null;
                    }
                    break;
                case 1: // text
                case 2: // binary (treated as text; protocol is JSON)
                    if (fin) {
                        listener.onMessage(new String(payload, UTF8));
                    } else {
                        fragment = new ByteArrayOutputStream();
                        fragment.write(payload, 0, payload.length);
                    }
                    break;
                case 8: // close
                    try { writeFrame(8, new byte[0]); } catch (Throwable ignored) {}
                    throw new IOException("PC closed connection");
                case 9: // ping -> pong
                    writeFrame(10, payload);
                    break;
                default: // pong and anything else: ignore
                    break;
            }
        }
    }

    private synchronized void writeFrame(int opcode, byte[] payload) throws IOException {
        OutputStream o = out;
        if (o == null) throw new IOException("not connected");
        byte[] mask = new byte[4];
        random.nextBytes(mask);
        ByteArrayOutputStream h = new ByteArrayOutputStream();
        h.write(0x80 | opcode);
        int len = payload.length;
        if (len < 126) {
            h.write(0x80 | len);
        } else if (len <= 0xFFFF) {
            h.write(0x80 | 126);
            h.write((len >> 8) & 0xFF);
            h.write(len & 0xFF);
        } else {
            h.write(0x80 | 127);
            for (int i = 7; i >= 0; i--) h.write((int) ((len >> (8 * i)) & 0xFF));
        }
        h.write(mask, 0, 4);
        o.write(h.toByteArray());
        byte[] masked = new byte[len];
        for (int i = 0; i < len; i++) masked[i] = (byte) (payload[i] ^ mask[i & 3]);
        o.write(masked);
        o.flush();
    }

    private int readByte(InputStream in) throws IOException {
        int b = in.read();
        if (b < 0) throw new IOException("PC closed connection");
        return b;
    }

    private void readFully(InputStream in, byte[] buf, int len) throws IOException {
        int off = 0;
        while (off < len) {
            int n = in.read(buf, off, len - off);
            if (n < 0) throw new IOException("PC closed connection");
            off += n;
        }
    }

    private void closeSocket() {
        open = false;
        Socket s = socket;
        socket = null;
        out = null;
        if (s != null) try { s.close(); } catch (Throwable ignored) {}
    }

    static String jsonEscape(String s) {
        return s.replace("\\", "\\\\").replace("\"", "\\\"");
    }
}
