package com.rabby.m4kremote;

import android.content.Context;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.Socket;
import java.nio.charset.Charset;
import java.util.ArrayList;
import java.util.Enumeration;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * PC auto-discovery per REMOTE-PROTOCOL.md: plain HTTP GET http://<ip>:47811/
 * returns {"app":"M4K","remote":true,"protocol":1,"port":47811} (no code).
 * There is no UDP broadcast in the protocol, so we scan the phone's /24
 * subnet for that HTTP endpoint (parallel, short timeouts). If nothing
 * answers on 47811, a second pass tries the player's fallback ports
 * 47812-47820. Manual IP[:port] entry always remains available.
 */
public final class Discovery {
    public interface Listener {
        void onFound(String name, String ip, int port);
        void onDone(int found);
    }

    public static final int WS_PORT = 47811;
    private static final Charset UTF8 = Charset.forName("UTF-8");
    private static final AtomicInteger GENERATION = new AtomicInteger(0);

    private Discovery() {}

    /** Stop any scan in flight (e.g. pairing screen closed). */
    public static void cancel() { GENERATION.incrementAndGet(); }

    public static void discover(final Context ctx, final Listener listener) {
        final int gen = GENERATION.incrementAndGet();
        new Thread(new Runnable() {
            public void run() {
                Set<String> seen = new HashSet<String>();
                try {
                    List<String> candidates = subnetCandidates(ctx);
                    scan(candidates, new int[]{WS_PORT}, 350, 48, gen, seen, listener);
                    if (seen.isEmpty() && gen == GENERATION.get()) {
                        // Player falls back to 47812..47820 when 47811 is busy.
                        scan(candidates,
                                new int[]{47812, 47813, 47814, 47815, 47816,
                                        47817, 47818, 47819, 47820},
                                250, 64, gen, seen, listener);
                    }
                } catch (Throwable ignored) {
                } finally {
                    if (gen == GENERATION.get()) listener.onDone(seen.size());
                }
            }
        }, "m4k-discover").start();
    }

    private static void scan(List<String> ips, int[] ports, final int timeoutMs,
                             int threads, final int gen, final Set<String> seen,
                             final Listener listener) throws InterruptedException {
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        for (final String ip : ips) {
            for (final int port : ports) {
                pool.execute(new Runnable() {
                    public void run() {
                        if (gen != GENERATION.get()) return;
                        int foundPort = check(ip, port, timeoutMs);
                        if (foundPort > 0) {
                            synchronized (seen) {
                                if (!seen.add(ip + ":" + foundPort)) return;
                            }
                            if (gen == GENERATION.get())
                                listener.onFound("M4K Player", ip, foundPort);
                        }
                    }
                });
            }
        }
        pool.shutdown();
        pool.awaitTermination(30, TimeUnit.SECONDS);
    }

    /** HTTP GET / on ip:port; returns the player's reported port or -1. */
    private static int check(String ip, int port, int timeoutMs) {
        Socket s = new Socket();
        try {
            s.connect(new InetSocketAddress(ip, port), timeoutMs);
            s.setSoTimeout(timeoutMs + 250);
            OutputStream out = s.getOutputStream();
            out.write(("GET / HTTP/1.0\r\nHost: " + ip + ":" + port
                    + "\r\nConnection: close\r\n\r\n").getBytes(UTF8));
            out.flush();
            InputStream in = s.getInputStream();
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            byte[] chunk = new byte[1024];
            int n;
            while (buf.size() < 8192 && (n = in.read(chunk)) > 0) buf.write(chunk, 0, n);
            String resp = new String(buf.toByteArray(), UTF8);
            int bodyAt = resp.indexOf("\r\n\r\n");
            if (bodyAt < 0) return -1;
            JSONObject o = new JSONObject(resp.substring(bodyAt + 4).trim());
            if (!"M4K".equals(o.optString("app", "")) || !o.optBoolean("remote", false))
                return -1;
            return o.optInt("port", port);
        } catch (Throwable t) {
            return -1;
        } finally {
            try { s.close(); } catch (Throwable ignored) {}
        }
    }

    /** All host addresses in the /24 around each local IPv4 address. */
    private static List<String> subnetCandidates(Context ctx) {
        Set<String> bases = new HashSet<String>();
        Set<String> own = new HashSet<String>();
        try {
            WifiManager wm = (WifiManager) ctx.getApplicationContext()
                    .getSystemService(Context.WIFI_SERVICE);
            if (wm != null) {
                WifiInfo info = wm.getConnectionInfo();
                int ip = info == null ? 0 : info.getIpAddress();
                if (ip != 0) {
                    String s = (ip & 0xFF) + "." + ((ip >> 8) & 0xFF) + "."
                            + ((ip >> 16) & 0xFF) + "." + ((ip >> 24) & 0xFF);
                    own.add(s);
                    bases.add(s.substring(0, s.lastIndexOf('.')));
                }
            }
        } catch (Throwable ignored) {}
        try {
            Enumeration<NetworkInterface> ifs = NetworkInterface.getNetworkInterfaces();
            while (ifs != null && ifs.hasMoreElements()) {
                NetworkInterface ni = ifs.nextElement();
                if (!ni.isUp() || ni.isLoopback()) continue;
                Enumeration<InetAddress> addrs = ni.getInetAddresses();
                while (addrs.hasMoreElements()) {
                    InetAddress a = addrs.nextElement();
                    if (a instanceof Inet4Address && a.isSiteLocalAddress()) {
                        String s = a.getHostAddress();
                        own.add(s);
                        bases.add(s.substring(0, s.lastIndexOf('.')));
                    }
                }
            }
        } catch (Throwable ignored) {}
        List<String> out = new ArrayList<String>();
        for (String base : bases) {
            for (int i = 1; i <= 254; i++) {
                String ip = base + "." + i;
                if (!own.contains(ip)) out.add(ip);
            }
        }
        return out;
    }
}
