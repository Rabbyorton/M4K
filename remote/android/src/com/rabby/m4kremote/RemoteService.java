package com.rabby.m4kremote;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.MediaMetadata;
import android.media.VolumeProvider;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.app.AlarmManager;
import android.os.SystemClock;

import org.json.JSONArray;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONObject;

/**
 * Foreground service that owns the PC connection, so the remote keeps
 * working minimized and with the screen off (SheetSage2 EngineService
 * pattern). MediaSession + remote VolumeProvider routes the phone's
 * physical volume keys here even screen-off:
 *   short press  = player volume step
 *   long hold    = seek forward/back (step size from Settings,
 *                  holdSeekMs, custom milliseconds-to-seconds)
 */
public final class RemoteService extends Service {
    public interface Listener {
        void onStatus(String status, String detail);
        void onMessage(String text);
    }

    public static final String ACTION_START = "com.rabby.m4kremote.START";
    public static final String ACTION_PLAY = "com.rabby.m4kremote.PLAY";
    public static final String ACTION_PAUSE = "com.rabby.m4kremote.PAUSE";
    public static final String ACTION_NEXT = "com.rabby.m4kremote.NEXT";
    public static final String ACTION_PREV = "com.rabby.m4kremote.PREV";
    public static final String ACTION_STOP = "com.rabby.m4kremote.STOP";
    private static final String CHANNEL = "m4k_remote";
    private static final int NOTIF_ID = 47811;
    static final String PREFS = "m4kremote";

    private static RemoteService instance;
    private static Listener uiListener;

    private final Handler ui = new Handler(Looper.getMainLooper());
    private WsClient ws;
    private SharedPreferences prefs;
    private MediaSession session;
    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;

    String host = "", pcName = "", code = "";
    int port = Discovery.WS_PORT;
    String connStatus = "disconnected";
    boolean authed = false;
    private int cmdId = 0;
    private JSONObject lastState;
    private JSONArray lastGoodEpisodes = new JSONArray();
    private long lastRediscoverMs = 0;
    private boolean rediscovering = false;
    private int emptyEpisodesRetries = 0;
    private long lastMessageMs = 0;
    // Thumb cache owned by the service: pushes arriving while the UI is
    // minimized must not be dropped (that left the hero black on return).
    private final Map<String, String> thumbCache = new HashMap<String, String>();
    private String heroThumb = "", heroPath = "";
    private final Runnable watchdog = new Runnable() {
        public void run() {
            try { watchdogTick(); } catch (Throwable ignored) {}
            ui.postDelayed(this, 15000);
        }
    };

    // playback snapshot for notification / volume keys
    private String title = "M4K Remote";
    private boolean playing = false;
    private double volume = 100, position = 0, duration = 0, speed = 1;

    public static RemoteService get() { return instance; }
    public static void setUiListener(Listener l) { uiListener = l; }

    public static void start(Context c) {
        Intent i = new Intent(c, RemoteService.class).setAction(ACTION_START);
        if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i);
        else c.startService(i);
    }

    @Override public void onCreate() {
        super.onCreate();
        instance = this;
        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        host = prefs.getString("host", "");
        pcName = prefs.getString("pcName", "");
        code = prefs.getString("code", "");
        port = prefs.getInt("port", Discovery.WS_PORT);
        Ui.applyTheme(prefs.getInt("theme", 1), prefs.getInt("accent", 4));
        heroPath = prefs.getString("heroPath", "");
        heroThumb = prefs.getString("heroThumb", "");
        if (!heroPath.isEmpty() && !heroThumb.isEmpty())
            thumbCache.put(heroPath, heroThumb);

        ws = new WsClient(new WsClient.Listener() {
            public void onStatus(final String status, final String detail) {
                ui.post(new Runnable() { public void run() { onWsStatus(status, detail); } });
            }
            public void onMessage(final String text) {
                ui.post(new Runnable() { public void run() { onWsMessage(text); } });
            }
        });
        setupMediaSession();
        acquireLocks();
        startForegroundCompat();
        ui.postDelayed(watchdog, 15000);
        if (!host.isEmpty() && code.length() == 6) connect();
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        String a = intent == null ? ACTION_START : intent.getAction();
        if (ACTION_PLAY.equals(a)) cmd("play", null);
        else if (ACTION_PAUSE.equals(a)) cmd("pause", null);
        else if (ACTION_NEXT.equals(a)) cmd("next", null);
        else if (ACTION_PREV.equals(a)) cmd("prev", null);
        else if (ACTION_STOP.equals(a)) {
            stopForeground(true);
            stopSelf();
            return START_NOT_STICKY;
        } else {
            // Every (re)start: re-assert foreground + locks, and heal a
            // dead/half-open connection (minimize, OEM freeze, Doze).
            startForegroundCompat();
            acquireLocks();
            ensureConnected();
        }
        updateNotification();
        return START_STICKY;
    }

    /** Some OEMs kill the service when the task is swiped away
     *  despite START_STICKY. Schedule a restart so the remote comes
     *  back by itself (paired connection is remembered). */
    @Override public void onTaskRemoved(Intent rootIntent) {
        try {
            Intent restart = new Intent(this, RemoteService.class)
                    .setAction(ACTION_START);
            int flags = PendingIntent.FLAG_ONE_SHOT;
            if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
            PendingIntent pi = PendingIntent.getService(this, 47812, restart, flags);
            AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
            if (am != null) am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP,
                    SystemClock.elapsedRealtime() + 1500, pi);
        } catch (Throwable ignored) {}
        super.onTaskRemoved(rootIntent);
    }

    private void startForegroundCompat() {
        try {
            if (Build.VERSION.SDK_INT >= 29)
                startForeground(NOTIF_ID, buildNotification(),
                        android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            else startForeground(NOTIF_ID, buildNotification());
        } catch (Throwable t) {
            try { startForeground(NOTIF_ID, buildNotification()); }
            catch (Throwable ignored) {}
        }
    }

    /** Heal connection: reconnect if down, force-reconnect if half-open. */
    public void ensureConnected() {
        if (host.isEmpty() || code.length() != 6 || ws == null) return;
        if (!ws.wantConnected()) { connect(); return; }
        if (!ws.isOpen() && !"connecting".equals(connStatus)) connect();
        else if (authed && lastMessageMs > 0
                && System.currentTimeMillis() - lastMessageMs > 70000)
            ws.forceReconnect();
    }

    private void watchdogTick() {
        acquireLocks(); // re-acquire if OEM battery saver/Doze dropped them
        ensureConnected();
        if (authed) cmd("state", null); // light keepalive + fresh state
    }

    @Override public void onDestroy() {
        ui.removeCallbacks(watchdog);
        if (ws != null) ws.disconnect();
        if (session != null) { session.setActive(false); session.release(); }
        releaseLocks();
        if (instance == this) instance = null;
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    // ---------------------------------------------------------- pairing

    public void setPairing(String newHost, int newPort, String newCode, String newPcName) {
        host = newHost; port = newPort; code = newCode;
        if (newPcName != null && !newPcName.isEmpty()) pcName = newPcName;
        prefs.edit().putString("host", host).putString("code", code)
                .putString("pcName", pcName).putInt("port", port).apply();
        authed = false;
        connect();
    }

    public void forget() {
        prefs.edit().remove("host").remove("code").remove("pcName").apply();
        host = ""; code = ""; pcName = "";
        authed = false;
        connStatus = "disconnected";
        if (ws != null) ws.disconnect();
        notifyUiStatus();
        updateNotification();
    }

    public void connect() {
        if (host.isEmpty() || code.length() != 6) return;
        connStatus = "connecting";
        notifyUiStatus();
        ws.connect(host, port, code);
    }

    public JSONObject lastState() { return lastState; }

    // ---------------------------------------------------------- commands

    public boolean cmd(String name, Object value) {
        try {
            JSONObject o = new JSONObject();
            o.put("type", "command");
            o.put("id", ++cmdId);
            o.put("command", name);
            if (value != null) {
                if ("seek".equals(name)) o.put("position", value);
                else if ("seekRel".equals(name)) o.put("delta", value);
                else if ("subTrack".equals(name) || "audioTrack".equals(name))
                    o.put("id", value);
                else if ("episode".equals(name)) o.put("index", value);
                else if ("sleep".equals(name)) o.put("minutes", value);
                else o.put("value", value);
            }
            return ws != null && ws.send(o.toString());
        } catch (Throwable t) { return false; }
    }

    public boolean sendRaw(JSONObject o) {
        return ws != null && ws.send(o.toString());
    }

    /** Short press: one volume step (5%). */
    public void volumeStep(int direction) {
        volume = Math.max(0, Math.min(200, volume + direction * 5));
        cmd("volume", (int) Math.round(volume));
        updateMediaSession();
    }

    /** Hold tick: seek by the user's custom hold-seek step. */
    public void holdSeekTick(int direction) {
        double stepSec = holdSeekMs() / 1000.0;
        cmd("seekRel", direction * stepSec);
    }

    public int holdSeekMs() {
        return Math.max(50, Math.min(60000, prefs.getInt("holdSeekMs", 2000)));
    }

    // ---------------------------------------------------------- ws events

    private void onWsStatus(String status, String detail) {
        connStatus = status;
        if (!"connected".equals(status)) authed = false;
        if ("error".equals(status) && !host.isEmpty() && code.length() == 6)
            maybeRediscover();
        notifyUiStatus();
        updateNotification();
    }

    private void notifyUiStatus() {
        Listener l = uiListener;
        if (l != null) l.onStatus(connStatus, "");
    }

    private void onWsMessage(String text) {
        lastMessageMs = System.currentTimeMillis();
        try {
            JSONObject o = new JSONObject(text);
            String type = o.optString("type", "");
            if ("hello".equals(type)) {
                if (code.length() == 6) {
                    JSONObject auth = new JSONObject();
                    auth.put("type", "auth");
                    auth.put("code", code);
                    auth.put("device", (Build.MANUFACTURER + " " + Build.MODEL).trim());
                    ws.send(auth.toString());
                }
                return; // UI does not need hello
            }
            if ("auth-ok".equals(type)) {
                authed = true;
                emptyEpisodesRetries = 0;
                cmd("state", null); // full state incl. episodes + thumbs
            } else if ("auth-error".equals(type)) {
                authed = false;
                ws.stopReconnect();
                connStatus = "disconnected";
                notifyUiStatus();
            } else if ("hero-thumb".equals(type) || "episode-thumb".equals(type)) {
                cacheThumbMessage(o, "hero-thumb".equals(type));
            } else if ("state".equals(type)) {
                authed = true;
                applyStateSnapshot(o);
                text = o.toString(); // may carry restored episodes
            }
            updateNotification();
            Listener l = uiListener;
            if (l != null) l.onMessage(text);
        } catch (Throwable ignored) {}
    }

    private void cacheThumbMessage(JSONObject o, boolean hero) {
        try {
            String thumb = o.isNull("thumbBase64") ? "" : o.optString("thumbBase64", "");
            String path = o.optString("path", "");
            if (thumb.isEmpty()) return;
            if (!path.isEmpty()) thumbCache.put(path, thumb);
            if (hero) {
                heroThumb = thumb; heroPath = path;
                prefs.edit().putString("heroPath", heroPath)
                        .putString("heroThumb", heroThumb).apply();
            }
            if (lastState != null) injectThumbs(lastState);
        } catch (Throwable ignored) {}
    }
    private void injectThumbs(JSONObject o) {
        try {
            JSONArray eps = o.optJSONArray("episodes");
            if (eps != null) for (int i = 0; i < eps.length(); i++) {
                JSONObject ep = eps.optJSONObject(i);
                if (ep == null) continue;
                String path = ep.optString("path", "");
                if (!ep.has("thumbBase64") || ep.isNull("thumbBase64")) {
                    String t = thumbCache.get(path);
                    if (t != null) ep.put("thumbBase64", t);
                } else {
                    String t = ep.optString("thumbBase64", "");
                    if (!t.isEmpty() && !path.isEmpty()) thumbCache.put(path, t);
                }
                if (ep.optBoolean("current", false)) {
                    String t = ep.optString("thumbBase64", "");
                    if (!t.isEmpty()) { heroThumb = t; heroPath = path; }
                }
            }
            if (o.has("heroThumbBase64") && !o.isNull("heroThumbBase64")) {
                String hero = o.optString("heroThumbBase64", "");
                if (!hero.isEmpty()) {
                    heroThumb = hero;
                    heroPath = o.optString("heroPath", o.optString("path", heroPath));
                    if (!heroPath.isEmpty()) thumbCache.put(heroPath, hero);
                    prefs.edit().putString("heroPath", heroPath)
                            .putString("heroThumb", heroThumb).apply();
                }
            }
            String cur = o.optString("path", "");
            String hero = (!cur.isEmpty() && cur.equals(heroPath)) ? heroThumb
                    : thumbCache.get(cur);
            if (hero != null && !hero.isEmpty()) {
                o.put("heroThumbBase64", hero);
                o.put("heroPath", cur);
            }
        } catch (Throwable ignored) {}
    }

    private void applyStateSnapshot(JSONObject o) {
        // Episodes regression guard: never let an empty episodes array
        // wipe a list we already have while a file is playing; ask the
        // PC again instead (full state) until the list arrives.
        JSONArray eps = o.optJSONArray("episodes");
        boolean hasFile = o.optBoolean("hasFile", false);
        if (eps != null && eps.length() > 0) {
            lastGoodEpisodes = eps;
            emptyEpisodesRetries = 0;
        } else if (hasFile) {
            if (lastGoodEpisodes.length() > 0) {
                try { o.put("episodes", lastGoodEpisodes); } catch (Throwable ignored) {}
            }
            if (emptyEpisodesRetries < 6) {
                emptyEpisodesRetries++;
                ui.postDelayed(new Runnable() {
                    public void run() { if (authed) cmd("state", null); }
                }, 2000);
            }
        }
        injectThumbs(o);
        lastState = o;
        String t = o.optString("title", "");
        if (!t.isEmpty()) title = t;
        playing = !o.optBoolean("paused", true);
        volume = Math.max(0, Math.min(200, o.optDouble("volume", volume)));
        position = o.optDouble("position", 0);
        duration = o.optDouble("duration", 0);
        speed = o.optDouble("speed", 1);
        updateMediaSession();
    }

    private void maybeRediscover() {
        long now = System.currentTimeMillis();
        if (rediscovering || now - lastRediscoverMs < 20000) return;
        lastRediscoverMs = now;
        rediscovering = true;
        ui.postDelayed(new Runnable() {
            public void run() {
                if (authed || host.isEmpty()) { rediscovering = false; return; }
                Discovery.discover(RemoteService.this, new Discovery.Listener() {
                    public void onFound(final String name, final String ip, final int p) {
                        ui.post(new Runnable() {
                            public void run() {
                                if (authed) return;
                                if (!ip.equals(host) || p != port) {
                                    host = ip; port = p;
                                    if (!name.isEmpty()) pcName = name;
                                    prefs.edit().putString("host", host)
                                            .putString("pcName", pcName)
                                            .putInt("port", port).apply();
                                    connect();
                                    notifyUiStatus();
                                }
                            }
                        });
                    }
                    public void onDone(int found) { rediscovering = false; }
                });
            }
        }, 6000);
    }

    // ---------------------------------------------------------- media session

    private void setupMediaSession() {
        session = new MediaSession(this, "M4KRemote");
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { cmd("play", null); }
            @Override public void onPause() { cmd("pause", null); }
            @Override public void onSkipToNext() { cmd("next", null); }
            @Override public void onSkipToPrevious() { cmd("prev", null); }
            @Override public void onSeekTo(long posMs) { cmd("seek", posMs / 1000.0); }
            @Override public void onStop() { cmd("pause", null); }
        });
        // Remote volume: hardware volume keys come here, screen off too.
        session.setPlaybackToRemote(new VolumeProvider(
                VolumeProvider.VOLUME_CONTROL_RELATIVE, 40, 20) {
            @Override public void onAdjustVolume(int direction) {
                onHardwareVolume(direction);
            }
        });
        session.setActive(true);
        updateMediaSession();
    }

    // Short press vs hold, from repeated onAdjustVolume calls:
    // first call arms a 400 ms timer; a repeat inside the window means
    // "held" -> cancel the volume step and seek on every repeat.
    private int pendingVolDirection = 0;
    private boolean holding = false;
    private final Runnable pendingVolumeStep = new Runnable() {
        public void run() {
            if (pendingVolDirection != 0 && !holding)
                volumeStep(pendingVolDirection);
            pendingVolDirection = 0;
            holding = false;
        }
    };

    private void onHardwareVolume(final int direction) {
        if (direction == 0) return;
        ui.post(new Runnable() {
            public void run() {
                if (pendingVolDirection == direction) {
                    // repeat while held: seek, no volume change
                    holding = true;
                    ui.removeCallbacks(pendingVolumeStep);
                    holdSeekTick(direction);
                    ui.postDelayed(pendingVolumeStep, 600); // reset after release
                } else {
                    pendingVolDirection = direction;
                    holding = false;
                    ui.removeCallbacks(pendingVolumeStep);
                    ui.postDelayed(pendingVolumeStep, 400);
                }
            }
        });
    }

    private void updateMediaSession() {
        if (session == null) return;
        try {
            session.setMetadata(new MediaMetadata.Builder()
                    .putString(MediaMetadata.METADATA_KEY_TITLE, title)
                    .putString(MediaMetadata.METADATA_KEY_ARTIST,
                            pcName.isEmpty() ? "M4K Player" : pcName)
                    .putLong(MediaMetadata.METADATA_KEY_DURATION,
                            (long) (duration * 1000))
                    .build());
            long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE
                    | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_SKIP_TO_NEXT
                    | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_SEEK_TO;
            session.setPlaybackState(new PlaybackState.Builder()
                    .setActions(actions)
                    .setState(playing ? PlaybackState.STATE_PLAYING
                                    : PlaybackState.STATE_PAUSED,
                            (long) (position * 1000), playing ? (float) speed : 0f)
                    .build());
        } catch (Throwable ignored) {}
    }

    // ---------------------------------------------------------- notification

    private PendingIntent actionIntent(String action, int req) {
        Intent i = new Intent(this, RemoteService.class).setAction(action);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getService(this, req, i, flags);
    }

    private Notification buildNotification() {
        NotificationManager nm = (NotificationManager)
                getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && nm != null
                && nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL,
                    "M4K Remote", NotificationManager.IMPORTANCE_LOW);
            ch.setDescription("Connection to M4K Player and playback controls");
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        }
        Intent open = new Intent(this, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent content = PendingIntent.getActivity(this, 0, open, flags);

        Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, CHANNEL)
                : new Notification.Builder(this);
        String sub = authed ? (playing ? "Playing" : "Paused")
                + "  ·  Vol " + (int) Math.round(volume) + "%"
                : (host.isEmpty() ? "Not paired" : "Waiting for PC…");
        b.setSmallIcon(R.drawable.ic_remote)
                .setContentTitle(title)
                .setContentText(sub)
                .setContentIntent(content)
                .setOngoing(true)
                .setShowWhen(false)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setCategory(Notification.CATEGORY_TRANSPORT)
                .addAction(R.drawable.ic_skip_prev, "Previous",
                        actionIntent(ACTION_PREV, 1))
                .addAction(playing ? R.drawable.ic_pause : R.drawable.ic_play,
                        playing ? "Pause" : "Play",
                        actionIntent(playing ? ACTION_PAUSE : ACTION_PLAY, 2))
                .addAction(R.drawable.ic_skip_next, "Next",
                        actionIntent(ACTION_NEXT, 3));
        if (Build.VERSION.SDK_INT >= 31)
            b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        if (session != null) {
            b.setStyle(new Notification.MediaStyle()
                    .setMediaSession(session.getSessionToken())
                    .setShowActionsInCompactView(0, 1, 2));
        }
        return b.build();
    }

    private void updateNotification() {
        try {
            NotificationManager nm = (NotificationManager)
                    getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(NOTIF_ID, buildNotification());
        } catch (Throwable ignored) {}
    }

    private void acquireLocks() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null && (wakeLock == null || !wakeLock.isHeld())) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,
                        "m4kremote:connection");
                wakeLock.setReferenceCounted(false);
                wakeLock.acquire();
            }
        } catch (Throwable ignored) {}
        try {
            WifiManager wm = (WifiManager) getApplicationContext()
                    .getSystemService(Context.WIFI_SERVICE);
            if (wm != null && (wifiLock == null || !wifiLock.isHeld())) {
                try {
                    wifiLock = wm.createWifiLock(
                            WifiManager.WIFI_MODE_FULL_LOW_LATENCY, "m4kremote:wifi");
                } catch (Throwable t) {
                    wifiLock = wm.createWifiLock(WifiManager.WIFI_MODE_FULL,
                            "m4kremote:wifi");
                }
                wifiLock.setReferenceCounted(false);
                wifiLock.acquire();
            }
        } catch (Throwable ignored) {}
    }

    public boolean batteryUnrestricted() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            return pm == null || Build.VERSION.SDK_INT < 23
                    || pm.isIgnoringBatteryOptimizations(getPackageName());
        } catch (Throwable t) { return true; }
    }

    private void releaseLocks() {
        try { if (wakeLock != null && wakeLock.isHeld()) wakeLock.release(); }
        catch (Throwable ignored) {}
        try { if (wifiLock != null && wifiLock.isHeld()) wifiLock.release(); }
        catch (Throwable ignored) {}
    }
}
