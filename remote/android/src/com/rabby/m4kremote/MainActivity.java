package com.rabby.m4kremote;

import android.app.Activity;
import android.app.Dialog;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Outline;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.util.Base64;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.Window;
import android.view.WindowManager;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewOutlineProvider;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.SeekBar;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * M4K Remote v1.5. Implements REMOTE-PROTOCOL.md exactly:
 *   ws://<PC>:47811/  <- {"type":"hello"}  -> {"type":"auth","code","device"}
 *   <- {"type":"auth-ok"} + full state   |   {"type":"auth-error"}
 *   -> {"type":"command","id":n,"command":"seek","position":900} etc:
 *      play pause toggle seek{position} seekRel{delta} volume{value 0-200}
 *      mute{value} speed{value} subTrack{id} audioTrack{id} episode{index}
 *      next prev skipOpening skipEnding fullscreen pip screenshot
 *      sleep{minutes} state
 *   <- {"type":"ack"|"error",...} then light state; screenshot reply carries
 *      thumbBase64. Light state omits episodes[].thumbBase64 = keep cache;
 *      {"type":"episode-thumb"} updates one thumb.
 *   -> {"type":"mouse","action":"move|click|double|right|scroll|
 *        dragStart|dragEnd","dx","dy","button"}
 *   Discovery: HTTP GET http://<ip>:47811/ -> {"app":"M4K","remote":true,...}
 *   (subnet scan, fallback ports 47812-47820; see Discovery).
 */
public final class MainActivity extends Activity {
    private static final String PREFS = "m4kremote";
    private final Handler ui = new Handler(Looper.getMainLooper());
    private SharedPreferences prefs;

    // pairing / connection
    private String host = "", pcName = "", code = "";
    private int port = Discovery.WS_PORT;
    private String connStatus = "disconnected"; // connecting|connected|disconnected|error
    private boolean authed = false;

    // playback state (mirrors PC)
    private String title = "", subtitle = "";
    private boolean playing = false, muted = false;
    private double position = 0, duration = 0, volume = 100, speed = 1.0; // volume 0-200
    private int episodeIndex = -1, sid = 0, aid = 0, sleepMinutes = 0;
    private boolean fullscreen = false, pip = false;
    private int cmdId = 0;
    /** Episode thumbs by path (fallback index): light state omits
     *  thumbBase64, meaning keep what is cached here. */
    private final Map<String, String> episodeThumbs = new HashMap<String, String>();
    private long stateAtMs = 0;
    private String thumbKey = "";
    private String currentPath = "";
    private long lastHeroReqMs = 0;
    private final java.util.Set<View> hapticViews =
            java.util.Collections.newSetFromMap(new java.util.IdentityHashMap<View, Boolean>());
    private JSONArray episodes = new JSONArray();
    private JSONArray subTracks = new JSONArray();
    private JSONArray audioTracks = new JSONArray();
    private String episodesSig = "";
    private final Map<String, Bitmap> thumbCache = new HashMap<String, Bitmap>();

    // views
    private FrameLayout root;
    private LinearLayout[] pages = new LinearLayout[4];
    private LinearLayout[] navItems = new LinearLayout[4];
    private int currentTab = 0;
    private TextView headerStatus, titleView, metaChip, posView, durView, volView, hdBadge;
    private SeekBar volSeek;
    private boolean volDragging = false;
    private LinearLayout settingsBody;
    private int settingsScreen = 0; // 0 = Remote App, 1 = Player
    private final Map<String, Boolean> expandedSections = new HashMap<String, Boolean>();
    private LinearLayout waitingCard;
    private long lastRediscoverMs = 0;
    private boolean rediscovering = false;
    private ImageView thumbView, thumbPlaceholder, playIcon, muteIcon;
    private BlobHaloView blobHalo;
    private View statusDot;
    private SeekBar seekBar;
    private boolean seekDragging = false;
    private JSONObject playerSettingsMsg;
    private LinearLayout playerSettingsBox;
    private TextView holdSeekValue;
    private int volKeyDirection = 0;
    private boolean volKeyHolding = false;
    private final Runnable volKeyHold = new Runnable() {
        public void run() {
            if (volKeyDirection == 0) return;
            volKeyHolding = true;
            RemoteService svc = RemoteService.get();
            if (svc != null) svc.holdSeekTick(volKeyDirection);
            ui.postDelayed(this, 200);
        }
    };
    private LinearLayout episodesList, settingsConnCard;
    private TextView episodesEmpty, settingsStatus, speedLabel;
    private FrameLayout pairingOverlay;
    private TextView pairingStatus;
    private LinearLayout discoveredList;
    private EditText ipInput, codeInput;

    private final Runnable ticker = new Runnable() {
        public void run() {
            refreshSeek();
            ui.postDelayed(this, 500);
        }
    };

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        if (!prefs.getBoolean("v20calm", false))
            prefs.edit().putBoolean("v20calm", true)
                    .putInt("theme", 0).putInt("accent", 1).apply();
        Ui.applyTheme(prefs.getInt("theme", 0), prefs.getInt("accent", 1));
        host = prefs.getString("host", "");
        pcName = prefs.getString("pcName", "");
        code = prefs.getString("code", "");
        port = prefs.getInt("port", Discovery.WS_PORT);
        applyEdgeToEdge();
        if (Build.VERSION.SDK_INT >= 33) {
            try { requestPermissions(new String[]{
                    "android.permission.POST_NOTIFICATIONS"}, 1); }
            catch (Throwable ignored) {}
        }
        // Foreground service owns the connection: minimized / screen-off
        // the remote stays connected and volume keys keep working.
        RemoteService.start(this);
        RemoteService.setUiListener(new RemoteService.Listener() {
            public void onStatus(final String status, final String detail) {
                ui.post(new Runnable() { public void run() { onWsStatus(status, detail); } });
            }
            public void onMessage(final String text) {
                ui.post(new Runnable() { public void run() { onWsMessage(text); } });
            }
        });
        buildUi();
        ui.post(ticker);
        RemoteService svc = RemoteService.get();
        if (svc != null) {
            connStatus = svc.connStatus; authed = svc.authed;
            host = svc.host; pcName = svc.pcName; code = svc.code; port = svc.port;
            if (svc.lastState() != null) applyState(svc.lastState());
            refreshHeader(); refreshSettingsConn();
        }
        if (!host.isEmpty() && code.length() == 6
                && !prefs.getBoolean("batteryPromptShown", false)
                && !batteryUnrestricted()) {
            prefs.edit().putBoolean("batteryPromptShown", true).apply();
            ui.postDelayed(new Runnable() { public void run() {
                showBatterySheet();
            } }, 1200);
        }
        if (host.isEmpty() || code.length() != 6) showPairing(true);
        else if (svc != null && !authed) svc.connect();
        if (authed) cmd("getSettings", null);
    }


    /** SheetSage2 native-app feel: bars take the app background,
     *  content edge-to-edge with inset padding. */
    private void applyEdgeToEdge() {
        Window w = getWindow();
        w.setStatusBarColor(android.graphics.Color.TRANSPARENT);
        w.setNavigationBarColor(android.graphics.Color.TRANSPARENT);
        w.setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(Ui.BG));
        if (Build.VERSION.SDK_INT >= 30) w.setDecorFitsSystemWindows(false);
        int vis = w.getDecorView().getSystemUiVisibility();
        vis |= View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
        if (Ui.theme == 3) vis |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
                | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        else vis &= ~(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
                | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        w.getDecorView().setSystemUiVisibility(vis);
    }

    /** Physical volume keys while app is open: short press = volume
     *  step, hold = seek (custom step in Settings). Screen-off is
     *  handled by the service MediaSession VolumeProvider. */
    @Override public boolean dispatchKeyEvent(KeyEvent e) {
        int kc = e.getKeyCode();
        if (kc == KeyEvent.KEYCODE_VOLUME_UP || kc == KeyEvent.KEYCODE_VOLUME_DOWN) {
            int dir = kc == KeyEvent.KEYCODE_VOLUME_UP ? 1 : -1;
            if (e.getAction() == KeyEvent.ACTION_DOWN && e.getRepeatCount() == 0) {
                volKeyDirection = dir;
                volKeyHolding = false;
                ui.removeCallbacks(volKeyHold);
                ui.postDelayed(volKeyHold, 400);
                return true;
            }
            if (e.getAction() == KeyEvent.ACTION_UP) {
                ui.removeCallbacks(volKeyHold);
                if (!volKeyHolding) {
                    RemoteService svc = RemoteService.get();
                    if (svc != null && svc.authed) svc.volumeStep(dir);
                    else toastNotConnected();
                }
                volKeyDirection = 0;
                volKeyHolding = false;
                return true;
            }
            return true;
        }
        return super.dispatchKeyEvent(e);
    }

    @Override protected void onResume() {
        super.onResume();
        // One-time pairing is remembered permanently: every open / return
        // to the app reconnects by itself, no code entry again.
        RemoteService svc = RemoteService.get();
        if (svc != null) {
            connStatus = svc.connStatus; authed = svc.authed;
            if (!host.isEmpty() && code.length() == 6 && !authed
                    && !"connecting".equals(connStatus)) svc.connect();
            if (svc.lastState() != null) applyState(svc.lastState());
            if (authed) cmd("state", null);
            refreshHeader();
        }
    }

    @Override protected void onPause() {
        super.onPause();
        // Minimizing must never disconnect: foreground service owns the
        // socket; re-assert it and heal any half-open connection now.
        RemoteService.start(this);
        RemoteService svc = RemoteService.get();
        if (svc != null) svc.ensureConnected();
    }

    @Override protected void onDestroy() {
        ui.removeCallbacks(ticker);
        ui.removeCallbacks(volKeyHold);
        RemoteService.setUiListener(null); // service keeps running
        super.onDestroy();
    }

    // ------------------------------------------------------------- UI build

    private void buildUi() {
        thumbKey = ""; // new hero view must receive the cached bitmap again
        root = new FrameLayout(this);
        root.setBackgroundColor(Ui.BG);
        root.addView(new WaveBackgroundView(this), new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        root.addView(col, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        final LinearLayout colRef = col;
        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            public android.view.WindowInsets onApplyWindowInsets(View v,
                    android.view.WindowInsets insets) {
                colRef.setPadding(insets.getSystemWindowInsetLeft(),
                        insets.getSystemWindowInsetTop(),
                        insets.getSystemWindowInsetRight(),
                        insets.getSystemWindowInsetBottom());
                return insets;
            }
        });

        // header
        LinearLayout header = new LinearLayout(this);
        header.setOrientation(LinearLayout.HORIZONTAL);
        header.setGravity(Gravity.CENTER_VERTICAL);
        header.setPadding(Ui.dp(this, 20), Ui.dp(this, 10), Ui.dp(this, 20), Ui.dp(this, 4));
        ImageView logoBox = new ImageView(this);
        logoBox.setImageResource(R.drawable.ic_launcher);
        logoBox.setScaleType(ImageView.ScaleType.CENTER_INSIDE);
        header.addView(logoBox, new LinearLayout.LayoutParams(Ui.dp(this, 42), Ui.dp(this, 42)));
        TextView appName = Ui.text(this, "  M4K Remote", 20, Ui.TEXT, true);
        header.addView(appName);
        View spacer = new View(this);
        header.addView(spacer, new LinearLayout.LayoutParams(0, 1, 1f));
        LinearLayout pill = new LinearLayout(this);
        pill.setOrientation(LinearLayout.HORIZONTAL);
        pill.setGravity(Gravity.CENTER);
        pill.setBackground(Ui.glass(999, this));
        pill.setPadding(Ui.dp(this, 12), Ui.dp(this, 7), Ui.dp(this, 12), Ui.dp(this, 7));
        statusDot = new View(this);
        statusDot.setBackground(Ui.rounded(Ui.RED, 999, this));
        pill.addView(statusDot, new LinearLayout.LayoutParams(Ui.dp(this, 8), Ui.dp(this, 8)));
        headerStatus = Ui.text(this, "Not connected", 13, Ui.MUTED, true);
        headerStatus.setSingleLine(true);
        LinearLayout.LayoutParams hsLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        hsLp.setMargins(Ui.dp(this, 7), 0, 0, 0);
        pill.addView(headerStatus, hsLp);
        TextView chev = Ui.text(this, "  \u2304", 13, Ui.MUTED, true);
        pill.addView(chev);
        header.addView(pill);
        col.addView(header);

        // pages
        FrameLayout content = new FrameLayout(this);
        col.addView(content, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        pages[0] = buildRemotePage();
        pages[1] = buildEpisodesPage();
        pages[2] = buildTouchpadPage();
        pages[3] = buildSettingsPage();
        for (int i = 0; i < pages.length; i++) {
            LinearLayout p = pages[i];
            View wrapper;
            if (i == 0) {
                wrapper = p; // Remote: compact, one page, never scrolls
            } else {
                ScrollView sv = new ScrollView(this);
                sv.setFillViewport(true);
                sv.setVerticalScrollBarEnabled(false);
                sv.setOverScrollMode(View.OVER_SCROLL_NEVER);
                sv.addView(p);
                wrapper = sv;
            }
            content.addView(wrapper, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            p.setTag(wrapper);
        }

        col.addView(buildBottomNav());
        setContentView(root);
        installHaptics(root);
        selectTab(0);
        refreshHeader();
        refreshSettingsConn();
    }

    private LinearLayout page() {
        LinearLayout p = new LinearLayout(this);
        p.setOrientation(LinearLayout.VERTICAL);
        p.setPadding(Ui.dp(this, 20), Ui.dp(this, 4), Ui.dp(this, 20), Ui.dp(this, 6));
        return p;
    }

    private LinearLayout buildBottomNav() {
        LinearLayout outer = new LinearLayout(this);
        outer.setOrientation(LinearLayout.HORIZONTAL);
        outer.setPadding(Ui.dp(this, 14), Ui.dp(this, 2), Ui.dp(this, 14), Ui.dp(this, 8));
        LinearLayout nav = new LinearLayout(this);
        nav.setOrientation(LinearLayout.HORIZONTAL);
        nav.setBackground(Ui.glass(24, this));
        nav.setPadding(Ui.dp(this, 8), Ui.dp(this, 6), Ui.dp(this, 8), Ui.dp(this, 8));
        outer.addView(nav, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        int[] icons = {R.drawable.ic_remote, R.drawable.ic_playlist,
                R.drawable.ic_touchpad, R.drawable.ic_settings};
        String[] labels = {"Remote", "Episodes", "Touchpad", "Settings"};
        for (int i = 0; i < 4; i++) {
            final int idx = i;
            LinearLayout item = new LinearLayout(this);
            item.setOrientation(LinearLayout.VERTICAL);
            item.setGravity(Gravity.CENTER);
            item.setClickable(true);
            item.setFocusable(true);
            FrameLayout iconPill = new FrameLayout(this);
            iconPill.addView(Ui.icon(this, icons[i], 24, Ui.MUTED),
                    new FrameLayout.LayoutParams(Ui.dp(this, 24), Ui.dp(this, 24),
                            Gravity.CENTER));
            item.addView(iconPill, new LinearLayout.LayoutParams(
                    Ui.dp(this, 56), Ui.dp(this, 32)));
            TextView label = Ui.text(this, labels[i], 12, Ui.MUTED, true);
            label.setSingleLine(true);
            label.setGravity(Gravity.CENTER);
            item.addView(label, Ui.lpMargins(this, ViewGroup.LayoutParams.WRAP_CONTENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT, 0, 3, 0, 0));
            View underline = new View(this);
            underline.setBackground(Ui.rounded(Ui.ACCENT, 999, this));
            underline.setVisibility(View.INVISIBLE);
            item.addView(underline, Ui.lpMargins(this, Ui.dp(this, 28), Ui.dp(this, 3), 0, 4, 0, 0));
            item.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) { selectTab(idx); }
            });
            navItems[i] = item;
            nav.addView(item, new LinearLayout.LayoutParams(0, Ui.dp(this, 62), 1f));
        }
        return outer;
    }

    private void selectTab(int idx) {
        currentTab = idx;
        if (idx == 1 && authed) { episodesSig = ""; cmd("state", null); refreshEpisodes(); }
        if (idx == 3 && authed) cmd("getSettings", null);
        for (int i = 0; i < 4; i++) {
            View sv = (View) pages[i].getTag();
            if (sv != null) sv.setVisibility(i == idx ? View.VISIBLE : View.GONE);
            boolean sel = i == idx;
            FrameLayout iconPill = (FrameLayout) navItems[i].getChildAt(0);
            iconPill.setBackground(sel ? Ui.rounded(Ui.PRIMARY_CONTAINER, 999, this) : null);
            ((ImageView) iconPill.getChildAt(0)).setColorFilter(sel ? Ui.ACCENT : Ui.MUTED);
            ((TextView) navItems[i].getChildAt(1)).setTextColor(sel ? Ui.ACCENT : Ui.MUTED);
            if (navItems[i].getChildCount() > 2)
                navItems[i].getChildAt(2).setVisibility(sel ? View.VISIBLE : View.INVISIBLE);
        }
    }

    private LinearLayout buildRemotePage() {
        LinearLayout p = page();

        // Waiting-for-PC card: paired once, connects by itself when the
        // player opens. Hidden as soon as we are authed.
        waitingCard = new LinearLayout(this);
        waitingCard.setOrientation(LinearLayout.HORIZONTAL);
        waitingCard.setGravity(Gravity.CENTER_VERTICAL);
        waitingCard.setBackground(Ui.rounded(Ui.PRIMARY_CONTAINER, 20, this));
        waitingCard.setPadding(Ui.dp(this, 16), Ui.dp(this, 14), Ui.dp(this, 12), Ui.dp(this, 14));
        waitingCard.addView(Ui.icon(this, R.drawable.ic_wifi, 24, Ui.PRIMARY));
        LinearLayout waitTexts = new LinearLayout(this);
        waitTexts.setOrientation(LinearLayout.VERTICAL);
        waitTexts.addView(Ui.text(this, "Waiting for PC…", 15, Ui.TEXT, true));
        TextView waitSub = Ui.text(this, "Open M4K Player — this remote connects automatically.", 13, Ui.MUTED, false);
        waitSub.setMaxLines(2);
        waitTexts.addView(waitSub, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, 0, 3, 0, 0));
        LinearLayout.LayoutParams wtLp = new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        wtLp.setMargins(Ui.dp(this, 12), 0, Ui.dp(this, 8), 0);
        waitingCard.addView(waitTexts, wtLp);
        View reconnectBtn = Ui.chip(this, 0, "Reconnect", Ui.SURFACE3, Ui.PRIMARY);
        reconnectBtn.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { RemoteService svc = RemoteService.get();
                        if (svc != null) svc.connect(); }
        });
        waitingCard.addView(reconnectBtn);
        waitingCard.setVisibility(View.GONE);
        p.addView(waitingCard, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, 0, 0, 0, 16));

        // Netflix-style hero card: episode image fills, gradient scrim,
        // HD badge top-right, meta chip bottom-left. Weight fills tall
        // screens so there is no dead space at the bottom.
        FrameLayout thumbFrame = new FrameLayout(this);
        thumbFrame.setBackground(Ui.glass(24, this));
        thumbFrame.setMinimumHeight(Ui.dp(this, 176));
        thumbFrame.setClipToOutline(true);
        thumbFrame.setOutlineProvider(new ViewOutlineProvider() {
            public void getOutline(View v, Outline o) {
                o.setRoundRect(0, 0, v.getWidth(), v.getHeight(), Ui.dp(MainActivity.this, 24));
            }
        });
        thumbView = new ImageView(this);
        thumbView.setScaleType(ImageView.ScaleType.CENTER_CROP);
        thumbFrame.addView(thumbView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        thumbPlaceholder = Ui.icon(this, R.drawable.ic_movie, 64, Ui.OUTLINE);
        FrameLayout.LayoutParams ph = new FrameLayout.LayoutParams(
                Ui.dp(this, 64), Ui.dp(this, 64), Gravity.CENTER);
        thumbFrame.addView(thumbPlaceholder, ph);
        hdBadge = Ui.text(this, "", 12, android.graphics.Color.WHITE, true);
        hdBadge.setBackground(Ui.rounded(android.graphics.Color.argb(140, 10, 8, 30), 999, this));
        hdBadge.setPadding(Ui.dp(this, 10), Ui.dp(this, 5), Ui.dp(this, 10), Ui.dp(this, 5));
        hdBadge.setVisibility(View.GONE);
        FrameLayout.LayoutParams hdLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.TOP | Gravity.END);
        hdLp.setMargins(0, Ui.dp(this, 12), Ui.dp(this, 12), 0);
        thumbFrame.addView(hdBadge, hdLp);
        // bottom gradient scrim over the image (hero feel, chip readable)
        View scrim = new View(this);
        scrim.setBackground(new android.graphics.drawable.GradientDrawable(
                android.graphics.drawable.GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{android.graphics.Color.TRANSPARENT,
                        android.graphics.Color.argb(150, 2, 2, 12)}));
        FrameLayout.LayoutParams scrimLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(this, 84), Gravity.BOTTOM);
        thumbFrame.addView(scrim, scrimLp);
        LinearLayout.LayoutParams heroLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1.15f);
        p.addView(thumbFrame, heroLp);

        titleView = Ui.text(this, "Nothing playing", 21, Ui.TEXT, true);
        titleView.setMaxLines(2);
        titleView.setEllipsize(android.text.TextUtils.TruncateAt.END);
        titleView.setLineSpacing(0, 1.15f);
        p.addView(titleView, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, 2, 12, 2, 0));
        // Clean meta chip only (S01 E05 · 1080p) — never the raw filename.
        metaChip = Ui.text(this, "", 12, Ui.PRIMARY, true);
        metaChip.setSingleLine(true);
        metaChip.setGravity(Gravity.CENTER);
        metaChip.setBackground(Ui.rounded(android.graphics.Color.argb(150, 10, 8, 30), 999, this));
        metaChip.setTextColor(android.graphics.Color.WHITE);
        metaChip.setPadding(Ui.dp(this, 12), Ui.dp(this, 5), Ui.dp(this, 12), Ui.dp(this, 5));
        metaChip.setVisibility(View.GONE);
        FrameLayout.LayoutParams metaLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM | Gravity.START);
        metaLp.setMargins(Ui.dp(this, 14), 0, 0, Ui.dp(this, 12));
        thumbFrame.addView(metaChip, metaLp);

        // seek bar + times
        seekBar = styledSeek();
        seekBar.setMax(1000);
        seekBar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            public void onProgressChanged(SeekBar s, int prog, boolean fromUser) {
                if (fromUser) {
                    if (prog % 10 == 0) hapticTick(s);
                    if (duration > 0) posView.setText(Ui.fmtTime(duration * prog / 1000.0));
                }
            }
            public void onStartTrackingTouch(SeekBar s) { seekDragging = true; }
            public void onStopTrackingTouch(SeekBar s) {
                seekDragging = false;
                if (duration > 0) {
                    double target = duration * s.getProgress() / 1000.0;
                    position = target; stateAtMs = System.currentTimeMillis();
                    cmd("seek", target);
                }
            }
        });
        p.addView(seekBar, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, 0, 10, 0, 0));
        LinearLayout times = new LinearLayout(this);
        posView = Ui.text(this, "0:00", 13, Ui.MUTED, false);
        durView = Ui.text(this, "0:00", 13, Ui.MUTED, false);
        times.addView(posView);
        View sp = new View(this);
        times.addView(sp, new LinearLayout.LayoutParams(0, 1, 1f));
        times.addView(durView);
        p.addView(times, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, 4, 0, 4, 0));

        // Transport with a LARGE halo canvas behind the whole row.
        // The halo is never squeezed into the button's own bounds:
        // full page width x 148dp, blob ~116dp across vs 92dp button,
        // glow feathers to alpha 0 before every canvas edge.
        FrameLayout transport = new FrameLayout(this);
        transport.setClipChildren(false);
        transport.setClipToPadding(false);
        blobHalo = new BlobHaloView(this);
        blobHalo.setPlaying(playing);
        transport.addView(blobHalo, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(this, 148),
                Gravity.CENTER));
        LinearLayout transportRow = new LinearLayout(this);
        transportRow.setOrientation(LinearLayout.HORIZONTAL);
        transportRow.setGravity(Gravity.CENTER);
        transportRow.setClipChildren(false);
        transportRow.setClipToPadding(false);
        transportRow.addView(skipButton(R.drawable.ic_replay10, "-10"));
        View playBtn = playPauseButton();
        LinearLayout.LayoutParams playLp = new LinearLayout.LayoutParams(
                Ui.dp(this, 116), Ui.dp(this, 116));
        playLp.setMargins(Ui.dp(this, 14), 0, Ui.dp(this, 14), 0);
        transportRow.addView(playBtn, playLp);
        transportRow.addView(skipButton(R.drawable.ic_forward10, "+10"));
        transport.addView(transportRow, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(this, 148),
                Gravity.CENTER));
        p.addView(transport, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                Ui.dp(this, 148), 0, 4, 0, 0));

        // Row 1: Skip Opening | Next Episode — two glass pills, pink icons
        LinearLayout row1 = chipRow();
        View skipOp = glassPill(R.drawable.ic_skip_next, "Skip Opening");
        skipOp.setOnClickListener(clickCmd("skipOpening", null, "Skipping opening"));
        row1.addView(skipOp, chipLp(0));
        View nextEp = glassPill(R.drawable.ic_skip_next, "Next Episode");
        nextEp.setOnClickListener(clickCmd("next", null, "Next episode"));
        row1.addView(nextEp, chipLp(12));
        p.addView(row1, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, 0, 16, 0, 0));

        // Row 2: segmented glass bar Subtitles | Audio | Full Screen
        LinearLayout seg = segmentedBar();
        seg.addView(segment(R.drawable.ic_subtitles, "Subtitles", new View.OnClickListener() {
            public void onClick(View v) { showTrackDialog(true); }
        }), chipLp(0));
        seg.addView(divider());
        seg.addView(segment(R.drawable.ic_audio, "Audio", new View.OnClickListener() {
            public void onClick(View v) { showTrackDialog(false); }
        }), chipLp(0));
        seg.addView(divider());
        seg.addView(segment(R.drawable.ic_fullscreen, "Full Screen",
                clickCmd("fullscreen", null, null)), chipLp(0));
        p.addView(seg, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                Ui.dp(this, 60), 0, 12, 0, 0));

        // Row 3: volume slider pill — speaker | slider | % | divider | ...
        LinearLayout volPill = segmentedBar();
        volPill.setPadding(Ui.dp(this, 16), 0, Ui.dp(this, 10), 0);
        FrameLayout muteBtn = new FrameLayout(this);
        muteBtn.setClickable(true);
        muteIcon = Ui.icon(this, R.drawable.ic_volume, 24, Ui.TEXT);
        muteBtn.addView(muteIcon, new FrameLayout.LayoutParams(
                Ui.dp(this, 24), Ui.dp(this, 24), Gravity.CENTER));
        muteBtn.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                muted = !muted;
                cmd("mute", muted);
                refreshVolume();
            }
        });
        volPill.addView(muteBtn, new LinearLayout.LayoutParams(Ui.dp(this, 40), Ui.dp(this, 48)));
        volSeek = styledSeek();
        volSeek.setMax(200);
        volSeek.setProgress(100);
        volSeek.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            public void onProgressChanged(SeekBar sb, int prog, boolean fromUser) {
                if (!fromUser) return;
                if (prog % 5 == 0) hapticTick(sb);
                volume = prog;
                muted = false;
                if (volView != null) volView.setText(prog + "%");
            }
            public void onStartTrackingTouch(SeekBar sb) { volDragging = true; }
            public void onStopTrackingTouch(SeekBar sb) {
                volDragging = false;
                volume = sb.getProgress();
                cmd("volume", sb.getProgress());
                refreshVolume();
            }
        });
        LinearLayout.LayoutParams vsLp = new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        vsLp.setMargins(Ui.dp(this, 8), 0, Ui.dp(this, 4), 0);
        volPill.addView(volSeek, vsLp);
        volView = Ui.text(this, "100%", 12, Ui.MUTED, true);
        volView.setSingleLine(true);
        volView.setGravity(Gravity.CENTER);
        volPill.addView(volView, new LinearLayout.LayoutParams(
                Ui.dp(this, 44), ViewGroup.LayoutParams.WRAP_CONTENT));
        volPill.addView(divider());
        FrameLayout moreBtn = new FrameLayout(this);
        moreBtn.setBackground(Ui.ripple(Ui.GLASS2, 999, this));
        moreBtn.setClickable(true);
        TextView dots = Ui.text(this, "\u2026", 22, Ui.TEXT, true);
        dots.setGravity(Gravity.CENTER);
        moreBtn.addView(dots, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER));
        moreBtn.setContentDescription("More controls");
        moreBtn.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { showMoreSheet(); }
        });
        LinearLayout.LayoutParams moreLp = new LinearLayout.LayoutParams(
                Ui.dp(this, 52), Ui.dp(this, 48));
        moreLp.setMargins(Ui.dp(this, 8), 0, 0, 0);
        volPill.addView(moreBtn, moreLp);
        p.addView(volPill, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                Ui.dp(this, 64), 0, 12, 0, 0));
        return p;
    }

    private boolean hapticsOn() {
        return prefs == null || prefs.getBoolean("haptics", true);
    }
    private void hapticTick(View v) {
        if (!hapticsOn()) return;
        try { v.performHapticFeedback(android.view.HapticFeedbackConstants.CLOCK_TICK); }
        catch (Throwable ignored) {}
    }
    private void hapticTap(View v) {
        if (!hapticsOn()) return;
        try { v.performHapticFeedback(
                android.view.HapticFeedbackConstants.VIRTUAL_KEY,
                android.view.HapticFeedbackConstants.FLAG_IGNORE_VIEW_SETTING); }
        catch (Throwable ignored) {}
    }
    /** Every button/control gets haptic feedback on touch-down.
     *  Touch listener returns false so clicks/sliders work normally;
     *  SeekBars keep their tick feedback instead of a tap. */
    private void installHaptics(View rootView) {
        if (rootView == null) return;
        if (rootView.isClickable() && !(rootView instanceof SeekBar)
                && !hapticViews.contains(rootView)) {
            hapticViews.add(rootView);
            rootView.setOnTouchListener(new View.OnTouchListener() {
                public boolean onTouch(View v, android.view.MotionEvent e) {
                    if (e.getAction() == android.view.MotionEvent.ACTION_DOWN)
                        hapticTap(v);
                    return false;
                }
            });
        }
        if (rootView instanceof ViewGroup) {
            ViewGroup g = (ViewGroup) rootView;
            for (int i = 0; i < g.getChildCount(); i++)
                installHaptics(g.getChildAt(i));
        }
    }
    private SeekBar styledSeek() {
        SeekBar s = new SeekBar(this);
        android.content.res.ColorStateList tint =
                android.content.res.ColorStateList.valueOf(Ui.ACCENT);
        s.setProgressTintList(tint);
        s.setThumbTintList(tint);
        s.setProgressBackgroundTintList(android.content.res.ColorStateList.valueOf(
                Ui.TRACK));
        android.graphics.drawable.GradientDrawable thumb =
                Ui.rounded(Ui.ACCENT, 999, this);
        thumb.setSize(Ui.dp(this, 15), Ui.dp(this, 15));
        s.setThumb(thumb);
        s.setSplitTrack(false);
        return s;
    }

    private LinearLayout chipRow() {
        LinearLayout r = new LinearLayout(this);
        r.setOrientation(LinearLayout.HORIZONTAL);
        r.setGravity(Gravity.CENTER);
        return r;
    }

    private LinearLayout.LayoutParams chipLp(float leftDp) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        lp.setMargins(Ui.dp(this, leftDp), 0, 0, 0);
        return lp;
    }

    private View glassPill(int iconRes, String label) {
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER);
        row.setBackground(Ui.rippleGlass(18, this));
        row.setMinimumHeight(Ui.dp(this, 56));
        row.setClickable(true); row.setFocusable(true);
        row.addView(Ui.icon(this, iconRes, 22, Ui.ACCENT));
        TextView t = Ui.text(this, "  " + label, 15, Ui.TEXT, true);
        t.setSingleLine(true);
        row.addView(t);
        return row;
    }
    private LinearLayout segmentedBar() {
        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setBackground(Ui.glass(18, this));
        bar.setPadding(Ui.dp(this, 6), 0, Ui.dp(this, 6), 0);
        return bar;
    }
    private View divider() {
        View d = new View(this);
        d.setBackgroundColor(Ui.DIVIDER);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                Math.max(1, Ui.dp(this, 1)), Ui.dp(this, 30));
        lp.gravity = Gravity.CENTER_VERTICAL;
        d.setLayoutParams(lp);
        return d;
    }
    private View segment(int iconRes, String label, View.OnClickListener click) {
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER);
        row.setBackground(Ui.ripple(android.graphics.Color.TRANSPARENT, 999, this));
        row.setMinimumHeight(Ui.dp(this, 52));
        row.setClickable(true); row.setFocusable(true);
        row.addView(Ui.icon(this, iconRes, 21, Ui.TEXT));
        TextView t = Ui.text(this, "  " + label, 14, Ui.TEXT, true);
        t.setSingleLine(true);
        row.addView(t);
        row.setOnClickListener(click);
        return row;
    }

    private View skipButton(int iconRes, final String label) {
        FrameLayout b = new FrameLayout(this);
        b.setBackground(Ui.rippleGlass(999, this));
        b.setClickable(true);
        b.setFocusable(true);
        final int delta = label.startsWith("-") ? -10 : 10;
        SkipIconView icon = new SkipIconView(this, delta > 0, Ui.TEXT);
        b.addView(icon, new FrameLayout.LayoutParams(Ui.dp(this, 46), Ui.dp(this, 46),
                Gravity.CENTER));
        b.setLayoutParams(new LinearLayout.LayoutParams(Ui.dp(this, 86), Ui.dp(this, 74)));
        b.setContentDescription(delta < 0 ? "Back 10 seconds" : "Forward 10 seconds");
        b.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                position = Math.max(0, currentPosition() + delta);
                stateAtMs = System.currentTimeMillis();
                cmd("seekRel", delta);
                refreshSeek();
            }
        });
        return b;
    }

    private View playPauseButton() {
        FrameLayout wrap = new FrameLayout(this);
        wrap.setClipChildren(false);
        wrap.setClipToPadding(false);
        // Blob halo lives in the large transport canvas behind this
        // button (see buildRemotePage), never inside these bounds.
        FrameLayout b = new FrameLayout(this);
        b.setBackground(Ui.rounded(Ui.ACCENT, 999, this));
        // Oval outline so elevation shadow is round, never a square box
        // (visible on Light theme in v1.6); halo supplies the soft glow.
        b.setOutlineProvider(new android.view.ViewOutlineProvider() {
            public void getOutline(View view, android.graphics.Outline outline) {
                outline.setOval(0, 0, view.getWidth(), view.getHeight());
            }
        });
        b.setClipToOutline(true);
        b.setElevation(0); // NO shadow: it rendered as a square box; halo is the glow
        if (Build.VERSION.SDK_INT >= 28) {
            b.setOutlineAmbientShadowColor(Ui.ACCENT);
            b.setOutlineSpotShadowColor(Ui.ACCENT);
        }
        b.setClickable(true);
        playIcon = Ui.icon(this, R.drawable.ic_play, 42, Ui.ON_PRIMARY);
        b.addView(playIcon, new FrameLayout.LayoutParams(
                Ui.dp(this, 42), Ui.dp(this, 42), Gravity.CENTER));
        wrap.addView(b, new FrameLayout.LayoutParams(
                Ui.dp(this, 92), Ui.dp(this, 92), Gravity.CENTER));
        b.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                position = currentPosition();
                stateAtMs = System.currentTimeMillis();
                playing = !playing;
                cmd(playing ? "play" : "pause", null);
                refreshPlayIcon();
            }
        });
        return wrap;
    }

    /** SheetSage2-style sheet row: icon left, label, value right, all centered. */
    private View sheetRow(int iconRes, String label, String value) {
        LinearLayout b = new LinearLayout(this);
        b.setOrientation(LinearLayout.HORIZONTAL);
        b.setGravity(Gravity.CENTER_VERTICAL);
        b.setBackground(Ui.ripple(Ui.SURFACE2, 18, this));
        b.setPadding(Ui.dp(this, 16), 0, Ui.dp(this, 16), 0);
        b.setMinimumHeight(Ui.dp(this, 56));
        b.setClickable(true);
        b.setFocusable(true);
        b.addView(Ui.icon(this, iconRes, 24, Ui.PRIMARY));
        TextView t = Ui.text(this, label, 15, Ui.TEXT, true);
        t.setSingleLine(true);
        LinearLayout.LayoutParams tLp = new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        tLp.setMargins(Ui.dp(this, 14), 0, Ui.dp(this, 8), 0);
        b.addView(t, tLp);
        if (value != null && !value.isEmpty()) {
            TextView v = Ui.text(this, value, 13, Ui.MUTED, false);
            v.setSingleLine(true);
            b.addView(v);
        }
        return b;
    }


    // ------------------------------------------------- SheetSage2 bottom sheets

    /** Modern bottom sheet: rounded top, drag handle, themed surface.
     *  Returns the content container to fill; dialog dismisses on
     *  outside tap / back. */
    private LinearLayout sheetContent(final Dialog dialog, String title) {
        LinearLayout sheet = new LinearLayout(this);
        sheet.setOrientation(LinearLayout.VERTICAL);
        sheet.setBackground(Ui.roundedTop(Ui.SURFACE, 28, this));
        sheet.setPadding(Ui.dp(this, 20), Ui.dp(this, 10), Ui.dp(this, 20), Ui.dp(this, 22));
        View handle = new View(this);
        handle.setBackground(Ui.rounded(Ui.OUTLINE, 999, this));
        LinearLayout.LayoutParams hLp = new LinearLayout.LayoutParams(
                Ui.dp(this, 44), Ui.dp(this, 5));
        hLp.gravity = Gravity.CENTER_HORIZONTAL;
        sheet.addView(handle, hLp);
        sheet.addView(Ui.text(this, title, 19, Ui.TEXT, true),
                Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT, 2, 16, 2, 12));
        return sheet;
    }

    private Dialog showSheet(String title, LinearLayout[] contentOut) {
        final Dialog dialog = new Dialog(this);
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        LinearLayout sheet = sheetContent(dialog, title);
        ScrollView sv = new ScrollView(this);
        sv.setVerticalScrollBarEnabled(false);
        sv.setOverScrollMode(View.OVER_SCROLL_NEVER);
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        sv.addView(content);
        int maxH = getResources().getDisplayMetrics().heightPixels * 62 / 100;
        sheet.addView(sv, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        dialog.setContentView(sheet);
        sheet.post(new Runnable() { public void run() { installHaptics(sheet); } });
        Window w = dialog.getWindow();
        if (w != null) {
            w.setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(
                    android.graphics.Color.TRANSPARENT));
            w.setGravity(Gravity.BOTTOM);
            WindowManager.LayoutParams lp = w.getAttributes();
            lp.width = WindowManager.LayoutParams.MATCH_PARENT;
            lp.height = WindowManager.LayoutParams.WRAP_CONTENT;
            lp.dimAmount = 0.55f;
            w.addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);
            w.setAttributes(lp);
        }
        sv.post(new Runnable() {
            public void run() {
                if (sv.getHeight() > maxH) {
                    ViewGroup.LayoutParams lp = sv.getLayoutParams();
                    lp.height = maxH;
                    sv.setLayoutParams(lp);
                }
            }
        });
        contentOut[0] = content;
        dialog.show();
        return dialog;
    }

    /** Choice row for sheets: label left, check right when selected. */
    private View choiceRow(String label, String sub, boolean selected) {
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setBackground(Ui.ripple(selected ? Ui.PRIMARY_CONTAINER : Ui.SURFACE2, 18, this));
        row.setPadding(Ui.dp(this, 16), Ui.dp(this, 12), Ui.dp(this, 16), Ui.dp(this, 12));
        row.setMinimumHeight(Ui.dp(this, 54));
        row.setClickable(true);
        row.setFocusable(true);
        LinearLayout texts = new LinearLayout(this);
        texts.setOrientation(LinearLayout.VERTICAL);
        TextView t = Ui.text(this, label, 15, selected ? Ui.PRIMARY : Ui.TEXT, true);
        t.setSingleLine(true);
        t.setEllipsize(android.text.TextUtils.TruncateAt.END);
        texts.addView(t);
        if (sub != null && !sub.isEmpty()) {
            TextView st = Ui.text(this, sub, 12, Ui.MUTED, false);
            st.setSingleLine(true);
            texts.addView(st, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT, 0, 2, 0, 0));
        }
        row.addView(texts, new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        if (selected) row.addView(Ui.icon(this, R.drawable.ic_check, 22, Ui.PRIMARY));
        return row;
    }

    private void showMoreSheet() {
        LinearLayout[] out = new LinearLayout[1];
        final Dialog dialog = showSheet("More controls", out);
        LinearLayout sheet = out[0];
        Object[][] rows = {
                {R.drawable.ic_skip_prev, "Previous episode", "", "prev", "Previous episode"},
                {R.drawable.ic_skip_next, "Skip ending", "", "skipEnding", "Skipping ending"},
                {R.drawable.ic_speed, "Playback speed",
                        speed == Math.floor(speed) ? (int) speed + "\u00d7" : speed + "\u00d7",
                        "__speed", null},
                {R.drawable.ic_pip, "Picture in picture", pip ? "On" : "", "pip", null},
                {R.drawable.ic_camera, "Screenshot", "", "screenshot", "Taking screenshot\u2026"},
        };
        for (Object[] r : rows) {
            View row = sheetRow((Integer) r[0], (String) r[1], (String) r[2]);
            final String cmdName = (String) r[3];
            final String toast = (String) r[4];
            row.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) {
                    dialog.dismiss();
                    if ("__speed".equals(cmdName)) { showSpeedDialog(); return; }
                    if (cmd(cmdName, null) && toast != null) toast(toast);
                }
            });
            sheet.addView(row, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT, 0, 0, 0, 10));
        }
        View sleep = sheetRow(R.drawable.ic_moon, "Sleep timer",
                sleepMinutes == 0 ? "Off" : sleepMinutes + " min");
        sleep.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { dialog.dismiss(); confirmSleep(); }
        });
        sheet.addView(sleep, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, 0, 0, 0, 0));
    }

    private View.OnClickListener clickCmd(final String cmd, final Object value,
                                          final String toast) {
        return new View.OnClickListener() {
            public void onClick(View v) {
                if (cmd(cmd, value) && toast != null) toast(toast);
            }
        };
    }

    // ------------------------------------------------------------- episodes

    private LinearLayout buildEpisodesPage() {
        LinearLayout p = page();
        p.addView(Ui.text(this, "Episodes", 22, Ui.TEXT, true));
        episodesEmpty = Ui.text(this,
                "No episode list from the PC yet.\nPlay something in M4K Player and it will appear here.",
                14, Ui.MUTED, false);
        p.addView(episodesEmpty, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, 0, 14, 0, 0));
        episodesList = new LinearLayout(this);
        episodesList.setOrientation(LinearLayout.VERTICAL);
        p.addView(episodesList, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, 0, 12, 0, 0));
        return p;
    }

    private void refreshEpisodes() {
        // Signature excludes thumbBase64 (light state omits it); cached
        // thumbs are folded in so episode-thumb arrivals trigger a redraw.
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < episodes.length(); i++) {
            JSONObject ep = episodes.optJSONObject(i);
            if (ep == null) continue;
            String thumb = episodeThumbs.get(thumbKeyFor(ep, i));
            sb.append(ep.optInt("index", i)).append('|')
              .append(ep.optString("path", "")).append('|')
              .append(ep.optString("title", "")).append('|')
              .append(ep.optString("chip", "")).append('|')
              .append(ep.optBoolean("current", false)).append('|')
              .append(thumb == null ? 0 : thumb.length()).append(';');
        }
        String sig = sb.toString() + playing;
        if (sig.equals(episodesSig)) return;
        episodesSig = sig;
        episodesList.removeAllViews();
        episodesEmpty.setVisibility(episodes.length() == 0 ? View.VISIBLE : View.GONE);
        for (int i = 0; i < episodes.length(); i++) {
            final JSONObject ep = episodes.optJSONObject(i);
            if (ep == null) continue;
            final int index = ep.optInt("index", i);
            boolean current = ep.optBoolean("current", false)
                    || index == episodeIndex;

            LinearLayout row = new LinearLayout(this);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setGravity(Gravity.CENTER_VERTICAL);
            row.setBackground(Ui.ripple(current ? Ui.PRIMARY_CONTAINER : Ui.SURFACE, 18, this));
            row.setPadding(Ui.dp(this, 10), Ui.dp(this, 10), Ui.dp(this, 12), Ui.dp(this, 10));
            row.setClickable(true);

            FrameLayout tf = new FrameLayout(this);
            tf.setBackground(Ui.rounded(Ui.SURFACE3, 12, this));
            tf.setClipToOutline(true);
            tf.setOutlineProvider(new ViewOutlineProvider() {
                public void getOutline(View v, Outline o) {
                    o.setRoundRect(0, 0, v.getWidth(), v.getHeight(),
                            Ui.dp(MainActivity.this, 12));
                }
            });
            ImageView iv = new ImageView(this);
            iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
            tf.addView(iv, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            String thumbB64 = episodeThumbs.get(thumbKeyFor(ep, i));
            Bitmap bmp = decodeThumb(thumbB64, "ep" + index);
            if (bmp != null) {
                iv.setImageBitmap(bmp);
            } else {
                ImageView ph = Ui.icon(this, R.drawable.ic_movie, 26, Ui.OUTLINE);
                tf.addView(ph, new FrameLayout.LayoutParams(Ui.dp(this, 26),
                        Ui.dp(this, 26), Gravity.CENTER));
            }
            row.addView(tf, new LinearLayout.LayoutParams(Ui.dp(this, 96), Ui.dp(this, 54)));

            LinearLayout texts = new LinearLayout(this);
            texts.setOrientation(LinearLayout.VERTICAL);
            String chip = ep.isNull("chip") ? "" : ep.optString("chip", "");
            String t = ep.optString("title", "");
            if (t.isEmpty()) t = ep.optString("name", "Episode " + (index + 1));
            t = cleanTitle(t);
            if (t.isEmpty()) t = "Episode " + (index + 1);
            TextView tv = Ui.text(this, t, 15, current ? Ui.PRIMARY : Ui.TEXT, true);
            tv.setMaxLines(2);
            tv.setEllipsize(android.text.TextUtils.TruncateAt.END);
            texts.addView(tv);
            String meta = current ? "Now playing"
                    : (chip.isEmpty() ? episodeChip(ep.optString("name", "")) : chip);
            if (!meta.isEmpty()) {
                TextView mv = Ui.text(this, meta, 13,
                        current ? Ui.PRIMARY : Ui.MUTED, false);
                mv.setMaxLines(1);
                texts.addView(mv);
            }
            LinearLayout.LayoutParams tlp = new LinearLayout.LayoutParams(0,
                    ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
            tlp.setMargins(Ui.dp(this, 14), 0, Ui.dp(this, 8), 0);
            row.addView(texts, tlp);
            row.addView(Ui.icon(this, current && playing
                    ? R.drawable.ic_pause : R.drawable.ic_play,
                    24, current ? Ui.PRIMARY : Ui.MUTED));

            row.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) {
                    if (cmd("episode", index)) {
                        toast("Playing episode");
                        selectTab(0);
                    }
                }
            });
            installHaptics(row);
            episodesList.addView(row, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT, 0, 0, 0, 10));
        }
    }

    private static String thumbKeyFor(JSONObject ep, int fallbackIndex) {
        String path = ep.optString("path", "");
        return path.isEmpty() ? "idx:" + ep.optInt("index", fallbackIndex) : path;
    }


    // ------------------------------------------------------------- touchpad

    private LinearLayout buildTouchpadPage() {
        LinearLayout p = page();
        p.addView(Ui.text(this, "Touchpad", 22, Ui.TEXT, true));
        p.addView(Ui.text(this,
                "Drag to move  ·  tap to click  ·  double-tap\n"
                        + "Two-finger tap = right click  ·  two-finger swipe = scroll\n"
                        + "Long-press, then drag = hold and drag",
                13, Ui.MUTED, false),
                Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT, 0, 8, 0, 0));

        TouchpadView pad = new TouchpadView(this);
        pad.setListener(new TouchpadView.Listener() {
            public void onMouse(String action, double dx, double dy, String button) {
                sendMouse(action, dx, dy, button);
            }
        });
        int h = getResources().getDisplayMetrics().heightPixels * 46 / 100;
        p.addView(pad, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT, h, 0, 16, 0, 0));

        LinearLayout row = chipRow();
        View left = Ui.chip(this, R.drawable.ic_mouse, "Left click", Ui.SURFACE3, Ui.TEXT);
        left.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { sendMouse("click", 0, 0, "left"); }
        });
        row.addView(left, chipLp(0));
        View right = Ui.chip(this, R.drawable.ic_mouse, "Right click", Ui.SURFACE3, Ui.TEXT);
        right.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { sendMouse("right", 0, 0, ""); }
        });
        row.addView(right, chipLp(10));
        p.addView(row, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, 0, 14, 0, 0));
        return p;
    }

    private void sendMouse(String action, double dx, double dy, String button) {
        try {
            JSONObject o = new JSONObject();
            o.put("type", "mouse");
            o.put("action", action);
            o.put("dx", dx);
            o.put("dy", dy);
            if (button != null && !button.isEmpty()) o.put("button", button);
            RemoteService svc = RemoteService.get();
            if ((svc == null || !svc.sendRaw(o)) && !"move".equals(action) && !"scroll".equals(action))
                toastNotConnected();
        } catch (Throwable ignored) {}
    }

    // ------------------------------------------------------------- settings

    private LinearLayout buildSettingsPage() {
        LinearLayout p = page();
        p.addView(Ui.text(this, "Settings", 22, Ui.TEXT, true));
        // Two separate screens: Remote App Settings | Player Settings
        LinearLayout seg = segmentedBar();
        seg.setPadding(Ui.dp(this, 5), Ui.dp(this, 5), Ui.dp(this, 5), Ui.dp(this, 5));
        String[] segLabels = {"Remote App", "Player"};
        for (int i = 0; i < 2; i++) {
            final int idx = i;
            boolean sel = settingsScreen == i;
            LinearLayout opt = new LinearLayout(this);
            opt.setOrientation(LinearLayout.HORIZONTAL);
            opt.setGravity(Gravity.CENTER);
            opt.setBackground(sel ? Ui.gradient(Ui.ACCENT, Ui.ACCENT2, 999, this)
                    : Ui.ripple(android.graphics.Color.TRANSPARENT, 999, this));
            opt.setMinimumHeight(Ui.dp(this, 46));
            opt.setClickable(true); opt.setFocusable(true);
            opt.addView(Ui.icon(this, i == 0 ? R.drawable.ic_remote : R.drawable.ic_movie,
                    19, sel ? android.graphics.Color.WHITE : Ui.MUTED));
            TextView t = Ui.text(this, "  " + segLabels[i] + " Settings", 14,
                    sel ? android.graphics.Color.WHITE : Ui.MUTED, true);
            t.setSingleLine(true);
            opt.addView(t);
            opt.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) {
                    if (settingsScreen == idx) return;
                    settingsScreen = idx;
                    buildUi(); selectTab(3); refreshAll(); refreshHeader();
                    if (idx == 1 && authed) cmd("getSettings", null);
                }
            });
            seg.addView(opt, chipLp(i == 0 ? 0 : 6));
        }
        p.addView(seg, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, 0, 14, 0, 0));
        settingsBody = new LinearLayout(this);
        settingsBody.setOrientation(LinearLayout.VERTICAL);
        p.addView(settingsBody);
        if (settingsScreen == 0) {
            buildRemoteSettingsSections(settingsBody);
        } else {
            playerSettingsBox = new LinearLayout(this);
            playerSettingsBox.setOrientation(LinearLayout.VERTICAL);
            settingsBody.addView(playerSettingsBox);
            rebuildPlayerSettings();
        }
        return p;
    }

    private void buildRemoteSettingsSections(LinearLayout p) {

        settingsConnCard = card(p, "Connection");
        settingsStatus = Ui.text(this, "", 14, Ui.MUTED, false);
        settingsConnCard.addView(settingsStatus);
        LinearLayout btnRow = chipRow();
        View change = Ui.chip(this, R.drawable.ic_wifi, "Change PC / code",
                Ui.PRIMARY_CONTAINER, Ui.PRIMARY);
        change.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { showPairing(false); }
        });
        btnRow.addView(change, chipLp(0));
        View disc = Ui.chip(this, R.drawable.ic_wifi, "Reconnect now", Ui.SURFACE3, Ui.TEXT);
        disc.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                if (host.isEmpty() || code.length() != 6) showPairing(true);
                else { RemoteService svc = RemoteService.get(); if (svc != null) svc.connect(); }
            }
        });
        btnRow.addView(disc, chipLp(10));
        settingsConnCard.addView(btnRow, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, 0, 14, 0, 0));
        View forget = Ui.chip(this, 0, "Forget this PC", Ui.SURFACE2, Ui.RED);
        forget.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                host = ""; code = ""; pcName = "";
                RemoteService svc = RemoteService.get();
                if (svc != null) svc.forget();
                authed = false;
                connStatus = "disconnected";
                refreshHeader();
                refreshSettingsConn();
                toast("PC forgotten");
            }
        });
        settingsConnCard.addView(forget, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, 0, 10, 0, 0));
        // Background survival: battery unrestricted + autostart
        boolean unrestricted = batteryUnrestricted();
        View battery = Ui.chip(this, R.drawable.ic_wifi,
                unrestricted ? "Battery: unrestricted \u2713"
                        : "Allow unrestricted battery (stay connected)",
                unrestricted ? Ui.SURFACE2 : Ui.PRIMARY_CONTAINER,
                unrestricted ? Ui.MUTED : Ui.PRIMARY);
        battery.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { requestBatteryExemption(); }
        });
        settingsConnCard.addView(battery, Ui.lpMargins(this,
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, 0, 10, 0, 0));
        View autostart = Ui.chip(this, R.drawable.ic_settings,
                "Autostart permission", Ui.SURFACE2, Ui.TEXT);
        autostart.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { openAutostartSettings(); }
        });
        settingsConnCard.addView(autostart, Ui.lpMargins(this,
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, 0, 10, 0, 0));
        settingsConnCard.addView(Ui.text(this,
                "Allow Autostart and set battery usage to "
                        + "\u201cNo restrictions\u201d so minimizing never disconnects.",
                12, Ui.MUTED, false),
                Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT, 2, 10, 2, 0));

        LinearLayout themeCard = card(p, "Theme");
        LinearLayout themes = chipRow();
        for (int i = 0; i < Ui.THEME_NAMES.length; i++) {
            final int idx = i;
            boolean sel = Ui.theme == i;
            View chip = Ui.chip(this, sel ? R.drawable.ic_check : 0, Ui.THEME_NAMES[i],
                    sel ? Ui.PRIMARY_CONTAINER : Ui.SURFACE3,
                    sel ? Ui.PRIMARY : Ui.TEXT);
            chip.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) {
                    Ui.applyTheme(idx, Ui.accent);
                    prefs.edit().putInt("theme", idx).putInt("accent", Ui.accent).apply();
                    int tab = currentTab;
                    applyEdgeToEdge();
                    buildUi();
                    selectTab(tab);
                    refreshAll();
                    refreshHeader();
                    rebuildPlayerSettings();
                }
            });
            themes.addView(chip, chipLp(i == 0 ? 0 : 8));
        }
        themeCard.addView(themes);
        // Accent palettes — same six as the player
        themeCard.addView(Ui.text(this, "Accent", 14, Ui.TEXT, true),
                Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT, 0, 16, 0, 10));
        LinearLayout accentRow1 = chipRow();
        LinearLayout accentRow2 = chipRow();
        for (int i = 0; i < Ui.ACCENT_NAMES.length; i++) {
            final int idx = i;
            boolean sel = Ui.accent == i;
            LinearLayout chip = new LinearLayout(this);
            chip.setOrientation(LinearLayout.HORIZONTAL);
            chip.setGravity(Gravity.CENTER);
            chip.setBackground(Ui.ripple(sel ? Ui.PRIMARY_CONTAINER : Ui.SURFACE3, 999, this));
            chip.setPadding(Ui.dp(this, 10), 0, Ui.dp(this, 10), 0);
            chip.setMinimumHeight(Ui.dp(this, 44));
            chip.setClickable(true);
            View dot = new View(this);
            dot.setBackground(Ui.rounded(Ui.ACCENT_COLORS[i], 999, this));
            chip.addView(dot, new LinearLayout.LayoutParams(Ui.dp(this, 16), Ui.dp(this, 16)));
            TextView lab = Ui.text(this, "  " + Ui.ACCENT_NAMES[i], 13,
                    sel ? Ui.PRIMARY : Ui.TEXT, true);
            lab.setSingleLine(true);
            chip.addView(lab);
            chip.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) {
                    Ui.applyTheme(Ui.theme, idx);
                    prefs.edit().putInt("accent", idx).apply();
                                int tab = currentTab;
                    applyEdgeToEdge();
                    buildUi();
                    selectTab(tab);
                    refreshAll();
                    refreshHeader();
                    rebuildPlayerSettings();
                }
            });
            (i < 3 ? accentRow1 : accentRow2).addView(chip, chipLp(i % 3 == 0 ? 0 : 8));
        }
        themeCard.addView(accentRow1);
        themeCard.addView(accentRow2, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, 0, 8, 0, 0));
        themeCard.addView(Ui.text(this, "SheetSage2 themes · player accent palettes",
                13, Ui.MUTED, false),
                Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT, 0, 10, 0, 0));

        LinearLayout remoteCard = card(p, "Volume buttons");
        remoteCard.addView(Ui.text(this,
                "Short press: player volume step. Hold: seek forward/back. "
                        + "Works with the screen off while connected.",
                13, Ui.MUTED, false));
        LinearLayout holdRow = new LinearLayout(this);
        holdRow.setOrientation(LinearLayout.HORIZONTAL);
        holdRow.setGravity(Gravity.CENTER_VERTICAL);
        holdRow.addView(Ui.text(this, "Hold-to-seek speed", 15, Ui.TEXT, true),
                new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        holdSeekValue = Ui.text(this, holdSeekLabel(), 14, Ui.PRIMARY, true);
        holdRow.addView(holdSeekValue);
        remoteCard.addView(holdRow, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, 0, 14, 0, 10));
        SeekBar holdSlider = styledSeek();
        holdSlider.setMax(199); // 50 ms .. 10 s, step 50 ms
        int holdMs = Math.max(50, Math.min(10000, prefs.getInt("holdSeekMs", 2000)));
        holdSlider.setProgress((holdMs - 50) / 50);
        holdSlider.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            public void onProgressChanged(SeekBar sb, int prog, boolean fromUser) {
                if (!fromUser) return;
                hapticTick(sb);
                int ms = 50 + prog * 50;
                prefs.edit().putInt("holdSeekMs", ms).apply();
                if (holdSeekValue != null) holdSeekValue.setText(holdSeekLabel());
            }
            public void onStartTrackingTouch(SeekBar sb) {}
            public void onStopTrackingTouch(SeekBar sb) {
                toast("Hold-to-seek: " + holdSeekLabel());
            }
        });
        remoteCard.addView(holdSlider, Ui.lpMargins(this,
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT,
                0, 2, 0, 0));
        LinearLayout holdScale = new LinearLayout(this);
        holdScale.addView(Ui.text(this, "50 ms", 11, Ui.MUTED, false));
        View hsp = new View(this);
        holdScale.addView(hsp, new LinearLayout.LayoutParams(0, 1, 1f));
        holdScale.addView(Ui.text(this, "10 s / tick", 11, Ui.MUTED, false));
        remoteCard.addView(holdScale);

        LinearLayout feedback = card(p, "Feedback");
        LinearLayout hRow = new LinearLayout(this);
        hRow.setOrientation(LinearLayout.HORIZONTAL);
        hRow.setGravity(Gravity.CENTER_VERTICAL);
        hRow.setBackground(Ui.ripple(Ui.GLASS2, 18, this));
        hRow.setPadding(Ui.dp(this, 16), Ui.dp(this, 14), Ui.dp(this, 16), Ui.dp(this, 14));
        hRow.setClickable(true); hRow.setFocusable(true);
        LinearLayout hTexts = new LinearLayout(this);
        hTexts.setOrientation(LinearLayout.VERTICAL);
        hTexts.addView(Ui.text(this, "Haptic feedback", 15, Ui.TEXT, true));
        hTexts.addView(Ui.text(this, "Every button, control and slider vibrates",
                13, Ui.MUTED, false),
                Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT, 0, 3, 0, 0));
        hRow.addView(hTexts, new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        final boolean hOn = hapticsOn();
        FrameLayout track = new FrameLayout(this);
        track.setBackground(Ui.rounded(hOn ? Ui.ACCENT : Ui.SURFACE3, 999, this));
        View knob = new View(this);
        knob.setBackground(Ui.rounded(android.graphics.Color.WHITE, 999, this));
        FrameLayout.LayoutParams kLp = new FrameLayout.LayoutParams(
                Ui.dp(this, 22), Ui.dp(this, 22),
                Gravity.CENTER_VERTICAL | (hOn ? Gravity.END : Gravity.START));
        kLp.setMargins(Ui.dp(this, 3), 0, Ui.dp(this, 3), 0);
        track.addView(knob, kLp);
        hRow.addView(track, new LinearLayout.LayoutParams(Ui.dp(this, 52), Ui.dp(this, 28)));
        hRow.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                prefs.edit().putBoolean("haptics", !hOn).apply();
                if (!hOn) hapticTap(v);
                int tab = currentTab;
                buildUi(); selectTab(tab); refreshAll(); refreshHeader();
            }
        });
        feedback.addView(hRow);

        LinearLayout about = card(p, "About");
        about.addView(Ui.text(this,
                "M4K Remote 1.5\nPair once — reconnects automatically every time.\n"
                        + "WebSocket port 47811  ·  HTTP discovery on the same port",
                14, Ui.MUTED, false));
    }

    /** Collapsible dropdown section: tap header to open/close.
     *  Returns the body to fill. State survives rebuilds. */
    private LinearLayout card(LinearLayout parent, final String heading) {
        LinearLayout outer = new LinearLayout(this);
        outer.setOrientation(LinearLayout.VERTICAL);
        outer.setBackground(Ui.glass(24, this));
        final LinearLayout body = new LinearLayout(this);
        body.setOrientation(LinearLayout.VERTICAL);
        body.setPadding(Ui.dp(this, 18), Ui.dp(this, 2), Ui.dp(this, 18), Ui.dp(this, 18));
        Boolean saved = expandedSections.get(heading);
        final boolean[] open = {saved != null ? saved
                : (heading.equals("Connection") || heading.equals("Player · General")
                        || heading.equals("M4K Player settings"))};
        LinearLayout header = new LinearLayout(this);
        header.setOrientation(LinearLayout.HORIZONTAL);
        header.setGravity(Gravity.CENTER_VERTICAL);
        header.setPadding(Ui.dp(this, 18), Ui.dp(this, 16), Ui.dp(this, 14), Ui.dp(this, 16));
        header.setClickable(true); header.setFocusable(true);
        header.addView(Ui.text(this, heading, 16, Ui.TEXT, true),
                new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        final TextView chev = Ui.text(this, open[0] ? "\u2304" : "\u203a", 20, Ui.ACCENT2, true);
        chev.setGravity(Gravity.CENTER);
        header.addView(chev, new LinearLayout.LayoutParams(Ui.dp(this, 36),
                ViewGroup.LayoutParams.WRAP_CONTENT));
        body.setVisibility(open[0] ? View.VISIBLE : View.GONE);
        header.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                open[0] = !open[0];
                expandedSections.put(heading, open[0]);
                body.setVisibility(open[0] ? View.VISIBLE : View.GONE);
                chev.setText(open[0] ? "\u2304" : "\u203a");
                hapticTick(v);
            }
        });
        outer.addView(header);
        outer.addView(body);
        parent.addView(outer, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, 0, 14, 0, 0));
        return body;
    }

    private boolean batteryUnrestricted() {
        try {
            android.os.PowerManager pm = (android.os.PowerManager)
                    getSystemService(Context.POWER_SERVICE);
            return pm == null || Build.VERSION.SDK_INT < 23
                    || pm.isIgnoringBatteryOptimizations(getPackageName());
        } catch (Throwable t) { return true; }
    }

    private void requestBatteryExemption() {
        try {
            android.content.Intent i = new android.content.Intent(
                    android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                    android.net.Uri.parse("package:" + getPackageName()));
            startActivity(i);
        } catch (Throwable t) {
            try {
                startActivity(new android.content.Intent(
                        android.provider.Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
            } catch (Throwable ignored) { toast("Open Settings \u2192 Battery \u2192 M4K Remote \u2192 No restrictions"); }
        }
    }

    private void openAutostartSettings() {
        // OEM autostart manager where available; fall back to app details.
        String[][] targets = {
            {"com.miui.securitycenter",
             "com.miui.permcenter.autostart.AutoStartManagementActivity"},
            {"com.miui.securitycenter",
             "com.miui.appmanager.ApplicationsDetailsActivity"}};
        for (String[] t : targets) {
            try {
                android.content.Intent i = new android.content.Intent();
                i.setComponent(new android.content.ComponentName(t[0], t[1]));
                i.putExtra("package_name", getPackageName());
                startActivity(i);
                return;
            } catch (Throwable ignored) {}
        }
        try {
            startActivity(new android.content.Intent(
                    android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    android.net.Uri.parse("package:" + getPackageName())));
        } catch (Throwable ignored) {}
    }

    private void showBatterySheet() {
        LinearLayout[] out = new LinearLayout[1];
        final Dialog dialog = showSheet("Stay connected in background", out);
        out[0].addView(Ui.text(this,
                "Some phones disconnect background apps when they are minimized. "
                        + "Allow unrestricted battery so the connection, volume keys "
                        + "and touchpad keep working with the screen off.",
                14, Ui.MUTED, false));
        View allow = Ui.chip(this, R.drawable.ic_check, "Allow unrestricted battery",
                Ui.PRIMARY, Ui.ON_PRIMARY);
        allow.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { dialog.dismiss(); requestBatteryExemption(); }
        });
        out[0].addView(allow, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, 0, 16, 0, 0));
        View auto = Ui.chip(this, R.drawable.ic_settings, "Autostart permission",
                Ui.SURFACE2, Ui.TEXT);
        auto.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { dialog.dismiss(); openAutostartSettings(); }
        });
        out[0].addView(auto, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, 0, 10, 0, 0));
    }

    private void refreshSettingsConn() {
        if (settingsStatus == null) return;
        String pc = host.isEmpty() ? "No PC paired"
                : (pcName.isEmpty() ? host : pcName + "  ·  " + host) + ":" + port;
        settingsStatus.setText(pc + "\n" + statusText());
    }

    private String statusText() {
        if ("connected".equals(connStatus))
            return authed ? "Connected" : "Connected, waiting for PC to accept code…";
        if ("connecting".equals(connStatus) || "error".equals(connStatus))
            return host.isEmpty() ? "Not paired yet"
                    : "Waiting for PC — connects automatically when M4K Player opens.";
        return host.isEmpty() ? "Not paired yet" : "Waiting for PC…";
    }

    private void refreshHeader() {
        if (headerStatus == null) return;
        int dot = Ui.RED;
        String label = "Not connected";
        if ("connected".equals(connStatus) && authed) {
            dot = Ui.GREEN;
            label = pcName.isEmpty() ? host : pcName;
        } else if (!host.isEmpty() && code.length() == 6) {
            dot = Ui.AMBER;
            label = "Waiting for PC…";
        } else if ("connecting".equals(connStatus)) {
            dot = Ui.AMBER;
            label = "Connecting…";
        }
        statusDot.setBackground(Ui.rounded(dot, 999, this));
        headerStatus.setText(label);
        if (waitingCard != null)
            waitingCard.setVisibility(!authed && !host.isEmpty()
                    && code.length() == 6 ? View.VISIBLE : View.GONE);
    }

    private String holdSeekLabel() {
        int ms = prefs.getInt("holdSeekMs", 2000);
        return ms < 1000 ? ms + " ms / tick"
                : (ms % 1000 == 0 ? (ms / 1000) + " s / tick"
                        : (ms / 1000.0) + " s / tick");
    }

    // ------------------------------------------ player settings (remote)

    private JSONObject ps() {
        return playerSettingsMsg == null ? null
                : playerSettingsMsg.optJSONObject("settings");
    }

    private void rebuildPlayerSettings() {
        if (playerSettingsBox == null || settingsScreen != 1) return;
        playerSettingsBox.removeAllViews();
        JSONObject st = ps();
        if (st == null) {
            LinearLayout c = card(playerSettingsBox, "M4K Player settings");
            c.addView(Ui.text(this, authed
                    ? "Loading player settings…"
                    : "Connect to your PC to control every player setting from here.",
                    14, Ui.MUTED, false));
            View load = Ui.chip(this, R.drawable.ic_settings, "Load player settings",
                    Ui.PRIMARY_CONTAINER, Ui.PRIMARY);
            load.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) { cmd("getSettings", null); }
            });
            c.addView(load, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT, 0, 12, 0, 0));
            return;
        }

        // ---- General
        LinearLayout g = card(playerSettingsBox, "Player · General");
        enumRow(g, "Player style", "theme",
                new String[][]{{"standard","Standard"},{"horizon","Horizon Cinema"},
                {"modern-compact","Modern Compact"},{"modern-mini","Modern Mini"},
                {"minimal-seekbar","Minimal Seekbar"},{"glass-cinema","Glass Cinema"},
                {"art-clean","Art Clean"},{"plyr-minimal","Plyr Minimal"},
                {"fluent","Fluent"},{"material-you","Material You"},
                {"neon-oled","Neon OLED"},{"light-simple","Light Simple"}});
        enumRow(g, "Theme", "uiTheme", new String[][]{{"dark","Dark"},
                {"oled","OLED"},{"dusk","Dusk"},{"light","Light"}});
        enumRow(g, "Palette", "palette", new String[][]{{"youtube","YouTube Red"},
                {"orion","Orion"},{"ocean","Ocean"},{"forest","Forest"},
                {"sunset","Sunset"},{"rose","Rose"}});
        enumRow(g, "Icon theme", "iconTheme",
                new String[][]{{"material","Material"},{"fluent","Fluent"}});
        enumRow(g, "Icon style", "iconStyle", new String[][]{{"filled","Filled"},
                {"outline","Outline"},{"mixed","Mixed"}});
        boolRow(g, "Auto-next episode", "autoNext");
        boolRow(g, "Resume playback", "resumePlayback");
        boolRow(g, "Remember skip opening/ending", "autoSkipRemembered");
        boolRow(g, "Loop", "loop");
        boolRow(g, "Show clock", "showClock");
        boolRow(g, "Show end time", "showEndTime");
        boolRow(g, "Stats overlay", "stats");
        stepRow(g, "Sleep timer (min)", "sleepTimer", 5, 0, 1440, false);
        actionRow(g, R.drawable.ic_list, "Keyboard shortcuts", "View", new Runnable() {
            public void run() { showShortcutsSheet(); }
        });
        resetRow(g, "general");

        // ---- Pairing + default player
        LinearLayout pair = card(playerSettingsBox, "Player · Phone Remote & Default");
        JSONObject remote = playerSettingsMsg.optJSONObject("remote");
        String remoteInfo = remote == null ? ""
                : "Code " + remote.optString("code", "")
                + "  ·  Port " + remote.optInt("port", 47811)
                + "  ·  " + remote.optInt("clients", 0) + " phone(s) connected";
        pair.addView(Ui.text(this, remoteInfo, 13, Ui.MUTED, false));
        boolRow(pair, "Phone Remote enabled", "remoteEnabled");
        actionRow(pair, R.drawable.ic_wifi, "Regenerate pairing code",
                "Disconnects phones", new Runnable() {
            public void run() { cmdRaw("regenerateRemoteCode", null, null); }
        });
        JSONObject dp = playerSettingsMsg.optJSONObject("defaultPlayer");
        String dpText = dp == null ? "Unknown"
                : (dp.optBoolean("isDefault", false) ? "M4K is the default player"
                : dp.optBoolean("registered", false) ? "Registered, not default yet"
                : "Not registered") + "  ·  " + dp.optString("detail", "");
        pair.addView(Ui.text(this, dpText, 13, Ui.MUTED, false),
                Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT, 0, 10, 0, 0));
        actionRow(pair, R.drawable.ic_check, "Make M4K default player",
                "Opens Windows Default Apps", new Runnable() {
            public void run() { cmdRaw("makeDefaultPlayer", null, null); }
        });
        actionRow(pair, R.drawable.ic_close, "Remove default-player registration",
                "", new Runnable() {
            public void run() { cmdRaw("removeDefaultPlayer", null, null); }
        });

        // ---- Video
        LinearLayout v = card(playerSettingsBox, "Player · Video");
        enumRow(v, "Aspect ratio", "aspect", new String[][]{{"fit","Fit"},
                {"fill","Fill"},{"stretch","Stretch"},{"16:9","16:9"},
                {"4:3","4:3"},{"21:9","21:9"},{"2.39:1","2.39:1"},{"1:1","1:1"}});
        enumRow(v, "Crop black bars", "crop", new String[][]{{"off","Off"},
                {"auto","Auto"},{"1.85","1.85:1"},{"2.00","2.00:1"},
                {"2.35","2.35:1"},{"2.39","2.39:1"}});
        stepRow(v, "Video zoom", "zoom", 0.05, 1, 3, true);
        enumRow(v, "Sharpness mode", "sharpness", new String[][]{
                {"spline36","Sharp (Best)"},{"lanczos","Sharp"},
                {"mitchell","Balanced"},{"bicubic","Smooth"},{"bilinear","Soft"}});
        boolRow(v, "Smooth video (60fps)", "smooth");
        enumRow(v, "Smoothing method", "smoothMethod", new String[][]{
                {"oversample","Precise"},{"mitchell","Balanced"},
                {"linear","Smooth"},{"bicubic","Sharp"}});
        boolRow(v, "Ambient mode", "ambient");
        enumNumRow(v, "Ambient blur", "ambientBlur", new double[][]{
                {20,0},{50,0},{80,0},{100,0}},
                new String[]{"Light","Medium","Heavy","Max"});
        enumRow(v, "HDR style", "hdrStyle", new String[][]{{"auto","Auto"},
                {"bt.2390","Balanced"},{"mobius","Soft"},{"hable","Cinema"},
                {"reinhard","Bright"},{"gamma","Vivid"},{"clip","Clip"}});
        boolRow(v, "HDR auto brightness", "hdrAutoBrightness");
        stepRow(v, "HDR peak (nits)", "hdrPeak", 50, 100, 2000, false);
        enumRow(v, "Fix color banding", "deband", new String[][]{{"off","Off"},
                {"light","Light"},{"medium","Medium"},{"strong","Strong"}});
        enumRow(v, "Dither", "dither", new String[][]{{"fruit","Balanced"},
                {"ordered","Uniform"},{"error-diffusion","Precise"},{"no","Off"}});
        actionRow(v, R.drawable.ic_settings, "Color tuning", colorPresetName(),
                new Runnable() { public void run() { showColorSheet(); } });
        resetRow(v, "video");

        // ---- Audio + subtitles
        LinearLayout a = card(playerSettingsBox, "Player · Audio & Subtitles");
        boolRow(a, "Volume leveling", "leveling");
        enumRow(a, "Leveling strength", "levelingStrength",
                new String[][]{{"light","Light"},{"medium","Medium"},{"strong","Strong"}});
        boolRow(a, "Volume overdrive (200%)", "overdrive");
        enumRow(a, "Sound preset", "soundPreset", new String[][]{{"flat","Flat"},
                {"bass","Bass"},{"vocal","Vocal"},{"cinema","Cinema"}});
        boolRow(a, "Surround effect", "surround");
        stepRow(a, "Audio sync (ms)", "audioSync", 100, -2000, 2000, false);
        enumRow(a, "Subtitle preset", "subPreset", new String[][]{
                {"youtube","YouTube"},{"netflix","Netflix"},
                {"crunchyroll","Crunchyroll"},{"fansub","Fansub Original"}});
        fontRow(a);
        stepRow(a, "Subtitle size", "subSize", 2, 10, 120, false);
        stepRow(a, "Subtitle outline", "subOutline", 0.5, 0, 10, true);
        stepRow(a, "Subtitle box opacity", "subBox", 5, 0, 100, false);
        stepRow(a, "Subtitle position", "subPos", 5, 0, 150, false);
        stepRow(a, "Subtitle delay (ms)", "subDelay", 100, -2000, 2000, false);
        boolRow(a, "Subtitle bold", "subBold");
        colorRow(a, "Subtitle text color", "subColor");
        colorRow(a, "Subtitle outline color", "subOutlineColor");
        colorRow(a, "Subtitle box color", "subBoxColor");
        enumRow(a, "Subtitle search language", "subtitleLanguage",
                new String[][]{{"eng","English"},{"ben","Bangla"},
                {"hin","Hindi"},{"jpn","Japanese"}});
        actionRow(a, R.drawable.ic_subtitles, "OpenSubtitles API key",
                st.optBoolean("openSubtitlesApiKeySet", false) ? "Saved" : "Not set",
                new Runnable() { public void run() { showApiKeySheet(); } });
        resetRow(a, "audio");

        // ---- Custom filters
        LinearLayout f = card(playerSettingsBox, "Player · Custom Filters");
        enumRow(f, "NM4K", "nm4k", new String[][]{{"off","Off"},
                {"fast","NM4K Fast"},{"hq","NM4K HQ"}});
        shaderRows(f, "customShaders",
                playerSettingsMsg.optJSONArray("bundledShaders"));
        f.addView(Ui.text(this, "Your shaders", 14, Ui.TEXT, true),
                Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT, 0, 14, 0, 4));
        shaderRows(f, "userShaders",
                playerSettingsMsg.optJSONArray("userShaderFiles"));
        resetRow(f, "filters");
    }

    private String colorPresetName() {
        JSONObject st = ps();
        JSONObject color = st == null ? null : st.optJSONObject("color");
        if (color == null) return "";
        String[][] presets = {
            {"Natural","0,0,0,0,0,0,0,0,0,0"},
            {"Vivid","2,12,28,0,0,20,0,0,4,4"},
            {"Cinema","-2,8,-12,6,0,10,18,0,8,0"},
            {"Anime Pop","3,10,22,-4,0,35,-6,0,2,6"},
            {"Soft","4,-10,-14,8,0,-15,12,4,0,0"}};
        String[] keys = {"brightness","contrast","saturation","gamma","hue",
                "sharpness","temp","tint","black","white"};
        for (String[] preset : presets) {
            String[] vals = preset[1].split(",");
            boolean match = true;
            for (int i = 0; i < keys.length; i++)
                if (color.optInt(keys[i], 0) != Integer.parseInt(vals[i])) match = false;
            if (match) return preset[0];
        }
        return "Custom";
    }

    private void showColorSheet() {
        final String[] keys = {"brightness","contrast","saturation","gamma","hue",
                "sharpness","temp","tint","black","white"};
        final String[] labels = {"Brightness","Contrast","Saturation","Gamma","Hue",
                "Sharpness","Color temperature","Tint","Black level","White level"};
        LinearLayout[] out = new LinearLayout[1];
        final Dialog dialog = showSheet("Color tuning", out);
        final JSONObject[][] presets = new JSONObject[1][];
        String[][] presetDefs = {
            {"Natural","0,0,0,0,0,0,0,0,0,0"},
            {"Vivid","2,12,28,0,0,20,0,0,4,4"},
            {"Cinema","-2,8,-12,6,0,10,18,0,8,0"},
            {"Anime Pop","3,10,22,-4,0,35,-6,0,2,6"},
            {"Soft","4,-10,-14,8,0,-15,12,4,0,0"}};
        for (final String[] preset : presetDefs) {
            View row = choiceRow(preset[0], "", preset[0].equals(colorPresetName()));
            row.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) {
                    try {
                        JSONObject color = new JSONObject();
                        String[] vals = preset[1].split(",");
                        for (int i = 0; i < keys.length; i++)
                            color.put(keys[i], Integer.parseInt(vals[i]));
                        cmdSetting("color", color);
                    } catch (Throwable ignored) {}
                    dialog.dismiss();
                }
            });
            out[0].addView(row, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT, 0, 0, 0, 8));
        }
        JSONObject st = ps();
        JSONObject color = st == null ? new JSONObject() : st.optJSONObject("color");
        if (color == null) color = new JSONObject();
        for (int i = 0; i < keys.length; i++) {
            final String key = keys[i];
            final int cur = color.optInt(key, 0);
            LinearLayout row = new LinearLayout(this);
            row.setOrientation(LinearLayout.VERTICAL);
            row.setPadding(Ui.dp(this, 4), Ui.dp(this, 8), Ui.dp(this, 4), Ui.dp(this, 2));
            LinearLayout top = new LinearLayout(this);
            top.setOrientation(LinearLayout.HORIZONTAL);
            top.setGravity(Gravity.CENTER_VERTICAL);
            top.addView(Ui.text(this, labels[i], 14, Ui.TEXT, true),
                    new LinearLayout.LayoutParams(0,
                            ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
            final TextView val = Ui.text(this, String.valueOf(cur), 14, Ui.ACCENT2, true);
            top.addView(val);
            row.addView(top);
            SeekBar slider = styledSeek();
            slider.setMax(40); // -100..100 step 5
            slider.setProgress((Math.max(-100, Math.min(100, cur)) + 100) / 5);
            slider.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
                public void onProgressChanged(SeekBar sb, int prog, boolean fromUser) {
                    if (!fromUser) return;
                    hapticTick(sb);
                    val.setText(String.valueOf(prog * 5 - 100));
                }
                public void onStartTrackingTouch(SeekBar sb) {}
                public void onStopTrackingTouch(SeekBar sb) {
                    setColorValue(key, sb.getProgress() * 5 - 100);
                }
            });
            row.addView(slider);
            out[0].addView(row);
        }
    }

    private void setColorValue(String key, int value) {
        try {
            JSONObject st = ps();
            JSONObject old = st == null ? null : st.optJSONObject("color");
            JSONObject color = old == null ? new JSONObject()
                    : new JSONObject(old.toString());
            color.put(key, Math.max(-100, Math.min(100, value)));
            // keep local copy in sync so next slider doesn't revert others
            if (st != null) st.put("color", color);
            cmdSetting("color", color);
        } catch (Throwable ignored) {}
    }

    private void showShortcutsSheet() {
        LinearLayout[] out = new LinearLayout[1];
        showSheet("Keyboard shortcuts", out);
        JSONObject st = ps();
        JSONObject shortcuts = st == null ? null : st.optJSONObject("shortcuts");
        JSONArray actions = playerSettingsMsg == null ? null
                : playerSettingsMsg.optJSONArray("shortcutActions");
        if (actions == null) {
            out[0].addView(Ui.text(this, "Load player settings first.", 14, Ui.MUTED, false));
            return;
        }
        String lastCat = "";
        for (int i = 0; i < actions.length(); i++) {
            JSONObject a = actions.optJSONObject(i);
            if (a == null) continue;
            String cat = a.optString("category", "");
            if (!cat.equals(lastCat)) {
                lastCat = cat;
                out[0].addView(Ui.text(this, cat, 13, Ui.PRIMARY, true),
                        Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                                ViewGroup.LayoutParams.WRAP_CONTENT, 2, 14, 2, 6));
            }
            JSONArray binds = shortcuts == null ? null
                    : shortcuts.optJSONArray(a.optString("id", ""));
            StringBuilder b = new StringBuilder();
            if (binds != null) for (int j = 0; j < binds.length(); j++) {
                if (b.length() > 0) b.append("  ·  ");
                b.append(binds.optString(j, ""));
            }
            View row = sheetRow(R.drawable.ic_keyboard, a.optString("label", ""),
                    b.toString());
            row.setClickable(false);
            out[0].addView(row, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT, 0, 0, 0, 8));
        }
        out[0].addView(Ui.text(this,
                "Change bindings in M4K Player Settings → General → Shortcuts.",
                12, Ui.MUTED, false),
                Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT, 2, 10, 2, 0));
    }

    private void showApiKeySheet() {
        LinearLayout[] out = new LinearLayout[1];
        final Dialog dialog = showSheet("OpenSubtitles API key", out);
        final EditText input = input("Paste API key (blank clears)",
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        out[0].addView(input, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        View save = Ui.chip(this, R.drawable.ic_check, "Save key",
                Ui.PRIMARY, Ui.ON_PRIMARY);
        save.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                cmdSetting("openSubtitlesApiKey", input.getText().toString().trim());
                dialog.dismiss();
            }
        });
        out[0].addView(save, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, 0, 14, 0, 0));
    }

    // ---- generic player-setting rows

    private View settingRowShell(String label, String value) {
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setBackground(Ui.ripple(Ui.SURFACE2, 18, this));
        row.setPadding(Ui.dp(this, 16), Ui.dp(this, 10), Ui.dp(this, 12), Ui.dp(this, 10));
        row.setMinimumHeight(Ui.dp(this, 54));
        row.setClickable(true);
        row.setFocusable(true);
        TextView t = Ui.text(this, label, 15, Ui.TEXT, true);
        t.setSingleLine(true);
        t.setEllipsize(android.text.TextUtils.TruncateAt.END);
        row.addView(t, new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        if (value != null && !value.isEmpty()) {
            TextView v = Ui.text(this, value, 13, Ui.PRIMARY, true);
            v.setSingleLine(true);
            row.addView(v);
        }
        return row;
    }

    private void addSettingRow(LinearLayout parent, View row) {
        parent.addView(row, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, 0, 0, 0, 8));
    }

    private void enumRow(LinearLayout parent, final String label, final String key,
                         final String[][] options) {
        JSONObject st = ps();
        String cur = st == null ? "" : st.optString(key, "");
        String curLabel = cur;
        for (String[] o : options) if (o[0].equals(cur)) curLabel = o[1];
        View row = settingRowShell(label, curLabel);
        row.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                LinearLayout[] out = new LinearLayout[1];
                final Dialog dialog = showSheet(label, out);
                JSONObject st2 = ps();
                String cur2 = st2 == null ? "" : st2.optString(key, "");
                for (final String[] o : options) {
                    View r = choiceRow(o[1], "", o[0].equals(cur2));
                    r.setOnClickListener(new View.OnClickListener() {
                        public void onClick(View v2) {
                            cmdSetting(key, o[0]);
                            dialog.dismiss();
                        }
                    });
                    out[0].addView(r, Ui.lpMargins(MainActivity.this,
                            ViewGroup.LayoutParams.MATCH_PARENT,
                            ViewGroup.LayoutParams.WRAP_CONTENT, 0, 0, 0, 8));
                }
            }
        });
        addSettingRow(parent, row);
    }

    private void enumNumRow(LinearLayout parent, final String label, final String key,
                            final double[][] values, final String[] labels) {
        JSONObject st = ps();
        double cur = st == null ? 0 : st.optDouble(key, 0);
        String curLabel = String.valueOf((int) cur);
        for (int i = 0; i < values.length; i++)
            if (values[i][0] == cur) curLabel = labels[i];
        View row = settingRowShell(label, curLabel);
        row.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                LinearLayout[] out = new LinearLayout[1];
                final Dialog dialog = showSheet(label, out);
                for (int i = 0; i < values.length; i++) {
                    final double val = values[i][0];
                    View r = choiceRow(labels[i], "", val == cur);
                    r.setOnClickListener(new View.OnClickListener() {
                        public void onClick(View v2) {
                            cmdSetting(key, val);
                            dialog.dismiss();
                        }
                    });
                    out[0].addView(r, Ui.lpMargins(MainActivity.this,
                            ViewGroup.LayoutParams.MATCH_PARENT,
                            ViewGroup.LayoutParams.WRAP_CONTENT, 0, 0, 0, 8));
                }
            }
        });
        addSettingRow(parent, row);
    }

    private void boolRow(LinearLayout parent, String label, final String key) {
        JSONObject st = ps();
        final boolean cur = st != null && st.optBoolean(key, false);
        LinearLayout row = (LinearLayout) settingRowShell(label, "");
        // SheetSage2-style switch pill
        FrameLayout track = new FrameLayout(this);
        track.setBackground(Ui.rounded(cur ? Ui.PRIMARY : Ui.SURFACE3, 999, this));
        View knob = new View(this);
        knob.setBackground(Ui.rounded(cur ? Ui.ON_PRIMARY : Ui.MUTED, 999, this));
        FrameLayout.LayoutParams kLp = new FrameLayout.LayoutParams(
                Ui.dp(this, 22), Ui.dp(this, 22),
                Gravity.CENTER_VERTICAL | (cur ? Gravity.END : Gravity.START));
        kLp.setMargins(Ui.dp(this, 3), 0, Ui.dp(this, 3), 0);
        track.addView(knob, kLp);
        row.addView(track, new LinearLayout.LayoutParams(Ui.dp(this, 52), Ui.dp(this, 28)));
        row.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { cmdSetting(key, !cur); }
        });
        addSettingRow(parent, row);
    }

    /** Numeric player setting as a haptic slider (no +/- steppers).
     *  Value sends on release; ticks vibrate while dragging. */
    private void stepRow(LinearLayout parent, String label, final String key,
                         final double step, final double min, final double max,
                         final boolean decimal) {
        JSONObject st = ps();
        final double cur = st == null ? min : st.optDouble(key, min);
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.VERTICAL);
        row.setBackground(Ui.rounded(Ui.GLASS2, 18, this));
        row.setPadding(Ui.dp(this, 16), Ui.dp(this, 12), Ui.dp(this, 16), Ui.dp(this, 8));
        LinearLayout top = new LinearLayout(this);
        top.setOrientation(LinearLayout.HORIZONTAL);
        top.setGravity(Gravity.CENTER_VERTICAL);
        TextView t = Ui.text(this, label, 15, Ui.TEXT, true);
        t.setSingleLine(true);
        t.setEllipsize(android.text.TextUtils.TruncateAt.END);
        top.addView(t, new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        final TextView val = Ui.text(this, fmtStepVal(cur, decimal), 14, Ui.ACCENT2, true);
        val.setSingleLine(true);
        top.addView(val);
        row.addView(top);
        final int steps = Math.max(1, (int) Math.round((max - min) / step));
        SeekBar slider = styledSeek();
        slider.setMax(steps);
        slider.setProgress((int) Math.round((Math.max(min, Math.min(max, cur)) - min) / step));
        slider.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            public void onProgressChanged(SeekBar sb, int prog, boolean fromUser) {
                if (!fromUser) return;
                hapticTick(sb);
                val.setText(fmtStepVal(min + prog * step, decimal));
            }
            public void onStartTrackingTouch(SeekBar sb) {}
            public void onStopTrackingTouch(SeekBar sb) {
                double v = min + sb.getProgress() * step;
                v = Math.round(v * 1000) / 1000.0;
                cmdSetting(key, decimal ? v : Math.round(v));
            }
        });
        row.addView(slider, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, 0, 4, 0, 0));
        addSettingRow(parent, row);
    }

    private String fmtStepVal(double v, boolean decimal) {
        return decimal ? String.valueOf(Math.round(v * 100) / 100.0)
                : String.valueOf((int) Math.round(v));
    }

    private void actionRow(LinearLayout parent, int icon, String label, String value,
                           final Runnable action) {
        View row = sheetRow(icon, label, value);
        row.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { action.run(); }
        });
        addSettingRow(parent, row);
    }

    private void resetRow(LinearLayout parent, final String tab) {
        View row = sheetRow(R.drawable.ic_close, "Reset this section", "");
        row.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                LinearLayout[] out = new LinearLayout[1];
                final Dialog dialog = showSheet("Reset " + tab + " settings?", out);
                out[0].addView(Ui.text(MainActivity.this,
                        "Only this section returns to defaults on the PC.",
                        14, Ui.MUTED, false));
                View confirm = Ui.chip(MainActivity.this, R.drawable.ic_check,
                        "Reset", Ui.PRIMARY, Ui.ON_PRIMARY);
                confirm.setOnClickListener(new View.OnClickListener() {
                    public void onClick(View v2) {
                        cmdRaw("resetSettingsTab", "tab", tab);
                        dialog.dismiss();
                    }
                });
                out[0].addView(confirm, Ui.lpMargins(MainActivity.this,
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT, 0, 16, 0, 0));
            }
        });
        addSettingRow(parent, row);
    }

    private void fontRow(LinearLayout parent) {
        JSONObject st = ps();
        String cur = st == null ? "Roboto" : st.optString("subFont", "Roboto");
        java.util.List<String[]> opts = new java.util.ArrayList<String[]>();
        opts.add(new String[]{"Roboto", "Roboto"});
        opts.add(new String[]{"Inter", "Inter"});
        opts.add(new String[]{"Noto Sans", "Noto Sans"});
        opts.add(new String[]{"Georgia", "Georgia"});
        JSONArray fonts = playerSettingsMsg == null ? null
                : playerSettingsMsg.optJSONArray("customFonts");
        if (fonts != null) for (int i = 0; i < fonts.length(); i++) {
            JSONObject f = fonts.optJSONObject(i);
            if (f != null && !f.optString("name", "").isEmpty())
                opts.add(new String[]{f.optString("name", ""),
                        f.optString("name", "") + " (custom)"});
        }
        enumRow(parent, "Subtitle font", "subFont",
                opts.toArray(new String[0][]));
    }

    private void colorRow(LinearLayout parent, final String label, final String key) {
        JSONObject st = ps();
        final String cur = st == null ? "#ffffff" : st.optString(key, "#ffffff");
        LinearLayout row = (LinearLayout) settingRowShell(label, cur);
        View swatch = new View(this);
        try {
            swatch.setBackground(Ui.roundedStroke(
                    android.graphics.Color.parseColor(cur), Ui.OUTLINE, 8, this));
        } catch (Throwable t) {
            swatch.setBackground(Ui.rounded(Ui.SURFACE3, 8, this));
        }
        LinearLayout.LayoutParams sLp = new LinearLayout.LayoutParams(
                Ui.dp(this, 28), Ui.dp(this, 28));
        sLp.setMargins(Ui.dp(this, 10), 0, Ui.dp(this, 4), 0);
        row.addView(swatch, sLp);
        row.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                final String[][] colors = {
                    {"#ffffff","White"},{"#ffff00","Yellow"},{"#00ffff","Cyan"},
                    {"#ffd9a0","Warm"},{"#ff9ec4","Pink"},{"#9dffb0","Green"},
                    {"#000000","Black"},{"#ff4d4d","Red"}};
                LinearLayout[] out = new LinearLayout[1];
                final Dialog dialog = showSheet(label, out);
                for (final String[] c : colors) {
                    View r = choiceRow(c[1], c[0], c[0].equalsIgnoreCase(cur));
                    r.setOnClickListener(new View.OnClickListener() {
                        public void onClick(View v2) {
                            cmdSetting(key, c[0]);
                            dialog.dismiss();
                        }
                    });
                    out[0].addView(r, Ui.lpMargins(MainActivity.this,
                            ViewGroup.LayoutParams.MATCH_PARENT,
                            ViewGroup.LayoutParams.WRAP_CONTENT, 0, 0, 0, 8));
                }
            }
        });
        addSettingRow(parent, row);
    }

    private void shaderRows(LinearLayout parent, final String key, JSONArray files) {
        if (files == null || files.length() == 0) {
            parent.addView(Ui.text(this, "None found.", 13, Ui.MUTED, false),
                    Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                            ViewGroup.LayoutParams.WRAP_CONTENT, 2, 4, 2, 8));
            return;
        }
        JSONObject st = ps();
        JSONArray enabled = st == null ? null : st.optJSONArray(key);
        for (int i = 0; i < files.length(); i++) {
            final String file = files.optString(i, "");
            if (file.isEmpty()) continue;
            boolean on = false;
            if (enabled != null) for (int j = 0; j < enabled.length(); j++)
                if (file.equals(enabled.optString(j, ""))) on = true;
            final boolean curOn = on;
            String label = file.replace("Anime4K_", "").replace(".glsl", "")
                    .replace('_', ' ');
            LinearLayout row = (LinearLayout) settingRowShell(label, on ? "On" : "");
            row.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) {
                    try {
                        JSONObject st2 = ps();
                        JSONArray old = st2 == null ? null : st2.optJSONArray(key);
                        JSONArray next = new JSONArray();
                        if (old != null) for (int j = 0; j < old.length(); j++) {
                            String f = old.optString(j, "");
                            if (!f.isEmpty() && !f.equals(file)) next.put(f);
                        }
                        if (!curOn) next.put(file);
                        cmdSetting(key, next);
                    } catch (Throwable ignored) {}
                }
            });
            addSettingRow(parent, row);
        }
    }

    // ------------------------------------------------------------- pairing

    private void showPairing(final boolean firstRun) {
        if (pairingOverlay != null) root.removeView(pairingOverlay);
        pairingOverlay = new FrameLayout(this);
        pairingOverlay.setBackgroundColor(Ui.BG);
        pairingOverlay.setClickable(true);

        ScrollView sv = new ScrollView(this);
        LinearLayout p = page();
        p.setPadding(Ui.dp(this, 24), Ui.dp(this, 36), Ui.dp(this, 24), Ui.dp(this, 32));
        sv.addView(p);
        pairingOverlay.addView(sv, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        FrameLayout logoWrap = new FrameLayout(this);
        // transparent logo, same as header/player icon: no background
        ImageView logo = new ImageView(this);
        logo.setImageResource(R.drawable.ic_launcher);
        logo.setScaleType(ImageView.ScaleType.CENTER_INSIDE);
        logoWrap.addView(logo, new FrameLayout.LayoutParams(Ui.dp(this, 72),
                Ui.dp(this, 72), Gravity.CENTER));
        p.addView(logoWrap, new LinearLayout.LayoutParams(Ui.dp(this, 88), Ui.dp(this, 88)));
        p.addView(Ui.text(this, "Pair with your PC", 26, Ui.TEXT, true),
                Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT, 0, 20, 0, 0));
        p.addView(Ui.text(this,
                "In M4K Player on your PC open Settings \u2192 General \u2192 Phone Remote. "
                        + "It shows the PC address and a 6-digit code. "
                        + "Phone and PC must be on the same Wi-Fi.",
                14, Ui.MUTED, false),
                Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT, 0, 8, 0, 0));

        p.addView(Ui.text(this, "Found on your Wi-Fi", 15, Ui.TEXT, true),
                Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT, 0, 24, 0, 0));
        discoveredList = new LinearLayout(this);
        discoveredList.setOrientation(LinearLayout.VERTICAL);
        p.addView(discoveredList, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, 0, 10, 0, 0));
        View discoverBtn = Ui.chip(this, R.drawable.ic_search, "Search again",
                Ui.SURFACE3, Ui.TEXT);
        discoverBtn.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { runDiscovery(); }
        });
        p.addView(discoverBtn, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, 0, 4, 0, 0));

        p.addView(Ui.text(this, "PC IP address", 15, Ui.TEXT, true),
                Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT, 0, 24, 0, 0));
        ipInput = input("192.168.1.10", InputType.TYPE_CLASS_TEXT
                | InputType.TYPE_TEXT_VARIATION_URI);
        ipInput.setText(host);
        p.addView(ipInput, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, 0, 8, 0, 0));
        p.addView(Ui.text(this, "6-digit code from M4K Player", 15, Ui.TEXT, true),
                Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT, 0, 18, 0, 0));
        codeInput = input("123456", InputType.TYPE_CLASS_NUMBER);
        codeInput.setText(code);
        codeInput.setLetterSpacing(0.35f);
        p.addView(codeInput, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, 0, 8, 0, 0));

        pairingStatus = Ui.text(this, "", 14, Ui.RED, false);
        p.addView(pairingStatus, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, 0, 14, 0, 0));

        View connectBtn = Ui.chip(this, R.drawable.ic_check, "Connect", Ui.PRIMARY, Ui.ON_PRIMARY);
        connectBtn.setPadding(Ui.dp(this, 14), Ui.dp(this, 16), Ui.dp(this, 14), Ui.dp(this, 16));
        connectBtn.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                String ip = ipInput.getText().toString().trim();
                String c = codeInput.getText().toString().trim();
                // tolerate "192.168.1.10:47811" pasted into the IP field
                if (ip.contains(":")) {
                    String[] parts = ip.split(":", 2);
                    ip = parts[0].trim();
                    try { port = Integer.parseInt(parts[1].trim()); }
                    catch (Throwable ignored) { port = Discovery.WS_PORT; }
                }
                if (ip.isEmpty()) { pairingStatus.setText("Enter your PC's IP address, or tap a found PC above."); return; }
                if (!c.matches("\\d{6}")) { pairingStatus.setText("The code is exactly 6 digits."); return; }
                host = ip;
                code = c;
                pairingStatus.setTextColor(Ui.MUTED);
                pairingStatus.setText("Connecting to " + host + "…");
                authed = false;
                RemoteService.start(MainActivity.this);
                RemoteService svc = RemoteService.get();
                if (svc != null) svc.setPairing(host, port, code, pcName);
            }
        });
        p.addView(connectBtn, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, 0, 10, 0, 0));

        if (!firstRun) {
            View cancel = Ui.chip(this, 0, "Cancel", Ui.SURFACE2, Ui.TEXT);
            cancel.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) { hidePairing(); }
            });
            p.addView(cancel, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT, 0, 10, 0, 0));
        }

        root.addView(pairingOverlay, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        runDiscovery();
    }

    private EditText input(String hint, int type) {
        EditText e = new EditText(this);
        e.setHint(hint);
        e.setHintTextColor(Ui.OUTLINE);
        e.setTextColor(Ui.TEXT);
        e.setTextSize(17);
        e.setSingleLine(true);
        e.setInputType(type);
        e.setBackground(Ui.roundedStroke(Ui.SURFACE, Ui.OUTLINE, 16, this));
        e.setPadding(Ui.dp(this, 16), Ui.dp(this, 14), Ui.dp(this, 16), Ui.dp(this, 14));
        return e;
    }

    private void hidePairing() {
        Discovery.cancel();
        if (pairingOverlay != null) {
            root.removeView(pairingOverlay);
            pairingOverlay = null;
        }
    }

    private void runDiscovery() {
        if (discoveredList == null) return;
        discoveredList.removeAllViews();
        final TextView searching = Ui.text(this, "Searching…", 14, Ui.MUTED, false);
        discoveredList.addView(searching);
        final List<String> foundIps = new ArrayList<String>();
        Discovery.discover(this, new Discovery.Listener() {
            public void onFound(final String name, final String ip, final int p) {
                ui.post(new Runnable() {
                    public void run() {
                        if (pairingOverlay == null || discoveredList == null) return;
                        if (foundIps.contains(ip)) return;
                        foundIps.add(ip);
                        if (searching.getParent() != null)
                            discoveredList.removeView(searching);
                        LinearLayout row = new LinearLayout(MainActivity.this);
                        row.setOrientation(LinearLayout.HORIZONTAL);
                        row.setGravity(Gravity.CENTER_VERTICAL);
                        row.setBackground(Ui.ripple(Ui.SURFACE, 18, MainActivity.this));
                        row.setPadding(Ui.dp(MainActivity.this, 16), Ui.dp(MainActivity.this, 14),
                                Ui.dp(MainActivity.this, 16), Ui.dp(MainActivity.this, 14));
                        row.setClickable(true);
                        row.addView(Ui.icon(MainActivity.this, R.drawable.ic_computer, 26, Ui.PRIMARY));
                        LinearLayout texts = new LinearLayout(MainActivity.this);
                        texts.setOrientation(LinearLayout.VERTICAL);
                        texts.addView(Ui.text(MainActivity.this, name, 16, Ui.TEXT, true));
                        texts.addView(Ui.text(MainActivity.this, ip, 13, Ui.MUTED, false));
                        LinearLayout.LayoutParams tlp = new LinearLayout.LayoutParams(0,
                                ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
                        tlp.setMargins(Ui.dp(MainActivity.this, 14), 0, 0, 0);
                        row.addView(texts, tlp);
                        row.addView(Ui.icon(MainActivity.this, R.drawable.ic_check, 22,
                                ip.equals(host) ? Ui.PRIMARY : Ui.OUTLINE));
                        row.setOnClickListener(new View.OnClickListener() {
                            public void onClick(View v) {
                                pcName = name;
                                port = p;
                                if (ipInput != null) ipInput.setText(ip);
                                if (codeInput != null) codeInput.requestFocus();
                                toast(name + " selected — now enter the code");
                            }
                        });
                        discoveredList.addView(row, Ui.lpMargins(MainActivity.this,
                                ViewGroup.LayoutParams.MATCH_PARENT,
                                ViewGroup.LayoutParams.WRAP_CONTENT, 0, 0, 0, 10));
                        // convenience: prefill first found PC if field is empty
                        if (ipInput != null && ipInput.getText().toString().trim().isEmpty()) {
                            ipInput.setText(ip);
                            pcName = name;
                            port = p;
                        }
                    }
                });
            }
            public void onDone(final int found) {
                ui.post(new Runnable() {
                    public void run() {
                        if (found == 0 && pairingOverlay != null
                                && searching.getParent() != null) {
                            searching.setText("No PC found automatically. Enter the address "
                                    + "from M4K Settings \u2192 General \u2192 Phone Remote below.");
                        }
                    }
                });
            }
        });
    }

    // ------------------------------------------------------------- titles

    /** Clean display title: no extension, underscores, bracket tags or
     *  trailing season/episode junk. "Show_Name_[Hindi]_1080P_S01_E05.mp4"
     *  -> "Show Name". */
    static String cleanTitle(String raw) {
        if (raw == null) return "";
        String t = raw.trim();
        t = t.replaceAll("(?i)\\.(mkv|mp4|avi|mov|webm|m4v|ts|wmv|flv)$", "");
        t = t.replace('_', ' ');
        t = t.replaceAll("\\[[^\\]]*\\]", " ");
        t = t.replaceAll("\\([^)]*(?i:1080p|720p|480p|2160p|4k|x264|x265|hevc|bluray|web[- ]?dl)[^)]*\\)", " ");
        // cut at S01E05 / S01 E05 / season-episode marker
        java.util.regex.Matcher m = java.util.regex.Pattern
                .compile("(?i)\\bS\\d{1,2}[ ._-]*E\\d{1,3}\\b").matcher(t);
        if (m.find()) t = t.substring(0, m.start());
        t = t.replaceAll("(?i)\\b(1080p|720p|480p|2160p|4k|x264|x265|hevc|h\\.?264|h\\.?265|bluray|web[- ]?dl|hdr|aac|dts)\\b", " ");
        t = t.replaceAll("[\\s\\-–—·.|]+$", "");
        t = t.replaceAll("^[\\s\\-–—·.|]+", "");
        t = t.replaceAll("\\s{2,}", " ").trim();
        return t;
    }

    /** Meta chip text: "S01 E05 · 1080p" from any title/filename, or "". */
    static String episodeChip(String raw) {
        if (raw == null) return "";
        raw = raw.replace('_', ' ');
        StringBuilder sb = new StringBuilder();
        java.util.regex.Matcher m = java.util.regex.Pattern
                .compile("(?i)\\bS(\\d{1,2})[ ._-]*E(\\d{1,3})\\b").matcher(raw);
        if (m.find()) {
            sb.append(String.format("S%02d E%02d",
                    Integer.parseInt(m.group(1)), Integer.parseInt(m.group(2))));
        }
        java.util.regex.Matcher q = java.util.regex.Pattern
                .compile("(?i)\\b(2160p|1080p|720p|480p)\\b").matcher(raw);
        if (q.find()) {
            if (sb.length() > 0) sb.append("  ·  ");
            sb.append(q.group(1).toLowerCase());
        }
        return sb.toString();
    }

    // ------------------------------------------------------------- protocol

    private boolean cmd(String name, Object value) {
        RemoteService svc = RemoteService.get();
        if (svc == null || !svc.cmd(name, value)) {
            toastNotConnected();
            return false;
        }
        return true;
    }

    /** Player settings command with structured value. */
    private boolean cmdSetting(String key, Object value) {
        try {
            JSONObject o = new JSONObject();
            o.put("type", "command");
            o.put("command", "setSetting");
            o.put("key", key);
            o.put("value", value == null ? JSONObject.NULL : value);
            RemoteService svc = RemoteService.get();
            if (svc == null || !svc.sendRaw(o)) { toastNotConnected(); return false; }
            return true;
        } catch (Throwable t) { return false; }
    }

    private boolean cmdRaw(String command, String field, Object value) {
        try {
            JSONObject o = new JSONObject();
            o.put("type", "command");
            o.put("command", command);
            if (field != null) o.put(field, value);
            RemoteService svc = RemoteService.get();
            if (svc == null || !svc.sendRaw(o)) { toastNotConnected(); return false; }
            return true;
        } catch (Throwable t) { return false; }
    }

    private void toastNotConnected() {
        toast(host.isEmpty() ? "Pair with your PC first (Settings)"
                : "Not connected to PC yet");
    }

    private void toast(String s) {
        Toast.makeText(this, s, Toast.LENGTH_SHORT).show();
    }

    private void onWsStatus(String status, String detail) {
        connStatus = status;
        RemoteService svc = RemoteService.get();
        if (svc != null) {
            authed = svc.authed; host = svc.host; pcName = svc.pcName;
            code = svc.code; port = svc.port;
        }
        if (!"connected".equals(status)) authed = false;
        if ("error".equals(status) && pairingOverlay != null && pairingStatus != null) {
            pairingStatus.setTextColor(Ui.RED);
            pairingStatus.setText("Can't reach " + host + ":" + port
                    + " — check Phone Remote is on in M4K Settings and both are on the same Wi-Fi. Retrying…");
        }
        refreshHeader();
        refreshSettingsConn();
    }

    private void onWsMessage(String text) {
        try {
            JSONObject o = new JSONObject(text);
            String type = o.optString("type", "");
            if ("hello".equals(type)) return; // service auths
            if ("auth-ok".equals(type)) {
                authed = true;
                hidePairing();
                cmd("getSettings", null);
                toast("Connected to " + (pcName.isEmpty() ? host : pcName));
                refreshHeader();
                refreshSettingsConn();
                return;
            }
            if ("auth-error".equals(type)) {
                authed = false;
                connStatus = "disconnected";
                showPairing(false);
                if (pairingStatus != null) {
                    pairingStatus.setTextColor(Ui.RED);
                    pairingStatus.setText("Wrong code — check the 6-digit code in "
                            + "M4K Settings → General → Phone Remote.");
                }
                refreshHeader();
                refreshSettingsConn();
                return;
            }
            if ("settings".equals(type)) {
                playerSettingsMsg = o;
                rebuildPlayerSettings();
                return;
            }
            if ("state".equals(type)) {
                if (!authed) { // state only flows after auth
                    authed = true;
                    hidePairing();
                    refreshHeader();
                    refreshSettingsConn();
                }
                applyState(o);
                return;
            }
            if ("hero-thumb".equals(type)) {
                String thumb = o.isNull("thumbBase64") ? null
                        : o.optString("thumbBase64", null);
                String path = o.optString("path", "");
                if (thumb != null && !thumb.isEmpty()
                        && (path.isEmpty() || path.equals(currentPath)
                            || currentPath.isEmpty())) {
                    if (!path.isEmpty()) episodeThumbs.put(path, thumb);
                    setNowThumb(thumb);
                }
                return;
            }
            if ("episode-thumb".equals(type)) {
                String thumb = o.isNull("thumbBase64") ? null
                        : o.optString("thumbBase64", null);
                if (thumb != null && !thumb.isEmpty()) {
                    String path = o.optString("path", "");
                    String key = path.isEmpty()
                            ? "idx:" + o.optInt("index", -1) : path;
                    episodeThumbs.put(key, thumb);
                    if (o.optInt("index", -2) == episodeIndex
                            || (!path.isEmpty() && path.equals(currentPath)))
                        setNowThumb(thumb);
                    refreshEpisodes();
                }
                return;
            }
            if ("screenshot".equals(type)) {
                showScreenshot(o);
                return;
            }
            if ("error".equals(type)) {
                String err = o.optString("error", "");
                if ("unauthorized".equals(err)) {
                    if (authed) toast("PC says not paired — re-enter the code");
                } else if (!err.isEmpty()) {
                    toast(friendlyError(err));
                }
                return;
            }
            // "ack" and "pong": nothing to do, a light state follows commands.
        } catch (Throwable ignored) {
            // non-JSON frame: ignore, keep connection
        }
    }

    private static String friendlyError(String err) {
        if ("no-next-episode".equals(err)) return "No next episode";
        if ("no-prev-episode".equals(err)) return "No previous episode";
        if ("no-opening-chapter".equals(err)) return "No opening chapter found";
        if ("no-ending-chapter".equals(err)) return "No ending chapter found";
        if ("episode-not-found".equals(err)) return "Episode not found on PC";
        if ("mouse-not-available".equals(err)) return "Mouse control not available on PC";
        if ("bad-position".equals(err)) return "Bad seek position";
        if ("unknown-setting".equals(err) || "bad-setting-value".equals(err)
                || "bad-setting".equals(err)) return "Player rejected that setting";
        if ("unknown-command".equals(err)) return "Update M4K Player for this feature";
        return err;
    }

    private void showScreenshot(JSONObject o) {
        String name = o.optString("name", "");
        Bitmap bmp = decodeThumb(o.optString("thumbBase64", ""), "shot");
        if (bmp == null) {
            toast("Screenshot saved on PC" + (name.isEmpty() ? "" : ": " + name));
            return;
        }
        LinearLayout[] out = new LinearLayout[1];
        final Dialog dialog = showSheet("Screenshot saved on PC", out);
        ImageView iv = new ImageView(this);
        iv.setImageBitmap(bmp);
        iv.setAdjustViewBounds(true);
        iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
        out[0].addView(iv, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(this, 180)));
        out[0].addView(Ui.text(this, name.isEmpty() ? "Pictures/M4K" : name + "  \u00b7  Pictures/M4K",
                13, Ui.MUTED, false),
                Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT, 2, 12, 2, 14));
        View ok = Ui.chip(this, R.drawable.ic_check, "Done", Ui.PRIMARY, Ui.ON_PRIMARY);
        ok.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { dialog.dismiss(); }
        });
        out[0].addView(ok, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
    }

    private void applyState(JSONObject o) {
        String rawTitle = o.optString("title", "");
        String fileName = o.optString("fileName", "");
        title = cleanTitle(rawTitle.isEmpty() ? fileName : rawTitle);
        subtitle = episodeChip(rawTitle + " " + fileName);
        playing = !o.optBoolean("paused", true);
        duration = o.optDouble("duration", 0);
        position = o.optDouble("position", 0);
        stateAtMs = System.currentTimeMillis();
        volume = Math.max(0, Math.min(200, o.optDouble("volume", volume)));
        muted = o.optBoolean("muted", false);
        speed = o.optDouble("speed", 1.0);
        fullscreen = o.optBoolean("fullscreen", false);
        pip = o.optBoolean("pip", false);
        sid = o.optInt("sid", 0);
        aid = o.optInt("aid", 0);
        episodeIndex = o.optInt("episodeIndex", -1);
        currentPath = o.optString("path", currentPath);
        sleepMinutes = o.optInt("sleepMinutes", 0);
        if (o.optJSONArray("episodes") != null) episodes = o.optJSONArray("episodes");
        if (o.optJSONArray("subTracks") != null) subTracks = o.optJSONArray("subTracks");
        if (o.optJSONArray("audioTracks") != null) audioTracks = o.optJSONArray("audioTracks");

        // Merge thumbs: full state carries thumbBase64 (or null = not yet
        // generated); light state omits the key = keep the cached thumb.
        String nowThumb = null;
        if (o.has("heroThumbBase64") && !o.isNull("heroThumbBase64")) {
            String hero = o.optString("heroThumbBase64", "");
            if (!hero.isEmpty()) {
                nowThumb = hero;
                String hp = o.optString("heroPath", currentPath);
                if (!hp.isEmpty()) episodeThumbs.put(hp, hero);
                if (!currentPath.isEmpty()) episodeThumbs.put(currentPath, hero);
            }
        }
        for (int i = 0; i < episodes.length(); i++) {
            JSONObject ep = episodes.optJSONObject(i);
            if (ep == null) continue;
            if (ep.has("thumbBase64") && !ep.isNull("thumbBase64")) {
                String thumb = ep.optString("thumbBase64", "");
                if (!thumb.isEmpty()) episodeThumbs.put(thumbKeyFor(ep, i), thumb);
            }
            if (nowThumb == null && (ep.optBoolean("current", false)
                    || ep.optInt("index", i) == episodeIndex)) {
                nowThumb = episodeThumbs.get(thumbKeyFor(ep, i));
            }
        }
        if (nowThumb == null && !title.isEmpty()) {
            for (int i = 0; i < episodes.length() && nowThumb == null; i++) {
                JSONObject ep = episodes.optJSONObject(i);
                if (ep != null) nowThumb = episodeThumbs.get(thumbKeyFor(ep, i));
            }
            if (nowThumb == null && !episodeThumbs.isEmpty())
                nowThumb = episodeThumbs.values().iterator().next();
        }
        if (nowThumb != null) {
            setNowThumb(nowThumb);
        } else if (title.isEmpty() || !o.optBoolean("hasFile", true)) {
            thumbView.setImageBitmap(null);
            thumbPlaceholder.setVisibility(View.VISIBLE);
            thumbKey = "";
        }
        refreshAll();
    }

    private void setNowThumb(String b64) {
        if (b64 == null) return;
        if (b64.equals(thumbKey) && thumbView != null
                && thumbView.getDrawable() != null) return;
        Bitmap bmp = decodeThumb(b64, "now");
        if (bmp != null) {
            thumbKey = b64;
            thumbView.setImageBitmap(bmp);
            thumbPlaceholder.setVisibility(View.GONE);
        }
    }


    private Bitmap decodeThumb(String b64, String cacheKey) {
        if (b64 == null || b64.isEmpty()) return null;
        String key = cacheKey + ":" + b64.length() + ":" + b64.hashCode();
        Bitmap cached = thumbCache.get(key);
        if (cached != null) return cached;
        try {
            String s = b64;
            int comma = s.indexOf(',');
            if (s.startsWith("data:") && comma > 0) s = s.substring(comma + 1);
            byte[] bytes = Base64.decode(s, Base64.DEFAULT);
            Bitmap bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
            if (bmp != null && isNearBlack(bmp)) return null; // black frame: keep placeholder + retry
            if (bmp != null) {
                if (thumbCache.size() > 60) thumbCache.clear();
                thumbCache.put(key, bmp);
            }
            return bmp;
        } catch (Throwable t) {
            return null;
        }
    }

    private static boolean isNearBlack(Bitmap bmp) {
        try {
            Bitmap small = Bitmap.createScaledBitmap(bmp, 16, 9, true);
            long sum = 0; int n = 0;
            for (int y = 0; y < 9; y++) for (int x = 0; x < 16; x++) {
                int c = small.getPixel(x, y);
                sum += (299 * android.graphics.Color.red(c)
                        + 587 * android.graphics.Color.green(c)
                        + 114 * android.graphics.Color.blue(c)) / 1000;
                n++;
            }
            return n > 0 && (sum / n) < 14;
        } catch (Throwable t) { return false; }
    }

    // ------------------------------------------------------------- refresh

    private double currentPosition() {
        double p = position;
        if (playing && stateAtMs > 0)
            p += (System.currentTimeMillis() - stateAtMs) / 1000.0 * speed;
        if (duration > 0) p = Math.min(p, duration);
        return Math.max(0, p);
    }

    private void refreshAll() {
        if (thumbView != null && thumbView.getDrawable() == null
                && !title.isEmpty()) {
            String cached = currentPath.isEmpty() ? null
                    : episodeThumbs.get(currentPath);
            if (cached == null) {
                for (int i = 0; i < episodes.length(); i++) {
                    JSONObject ep = episodes.optJSONObject(i);
                    if (ep != null && (ep.optBoolean("current", false)
                            || ep.optInt("index", i) == episodeIndex)) {
                        cached = episodeThumbs.get(thumbKeyFor(ep, i));
                        break;
                    }
                }
            }
            if (cached != null) setNowThumb(cached);
            else if (authed && System.currentTimeMillis() - lastHeroReqMs > 5000) {
                lastHeroReqMs = System.currentTimeMillis();
                cmd("state", null); // full state carries current thumb
            }
        }
        titleView.setText(title.isEmpty() ? "Nothing playing" : title);
        if (metaChip != null) {
            metaChip.setText(subtitle);
            metaChip.setVisibility(subtitle.isEmpty() ? View.GONE : View.VISIBLE);
        }
        if (hdBadge != null) {
            String res = "";
            java.util.regex.Matcher m = java.util.regex.Pattern
                    .compile("(?i)(2160p|1080p|720p|480p)").matcher(subtitle);
            if (m.find()) res = m.group(1).toLowerCase();
            hdBadge.setText(res.isEmpty() ? "" : "HD  " + res);
            hdBadge.setVisibility(res.isEmpty() ? View.GONE : View.VISIBLE);
        }
        refreshPlayIcon();
        refreshSeek();
        refreshVolume();
        if (speedLabel != null)
            speedLabel.setText(speed == Math.floor(speed)
                    ? "Speed " + (int) speed + "×" : "Speed " + speed + "×");
        refreshEpisodes();
    }

    private void refreshPlayIcon() {
        if (blobHalo != null) blobHalo.setPlaying(playing);
        if (playIcon != null)
            playIcon.setImageResource(playing ? R.drawable.ic_pause : R.drawable.ic_play);
    }

    private void refreshSeek() {
        if (seekBar == null || seekDragging) return;
        double p = currentPosition();
        posView.setText(Ui.fmtTime(p));
        durView.setText(duration > 0
                ? "-" + Ui.fmtTime(Math.max(0, duration - p)) + "  /  " + Ui.fmtTime(duration)
                : "0:00");
        seekBar.setProgress(duration > 0 ? (int) (1000 * p / duration) : 0);
    }

    private void stepVolume(int delta) {
        volume = Math.max(0, Math.min(200, volume + delta));
        muted = false;
        cmd("volume", (int) Math.round(volume));
        refreshVolume();
    }

    private void refreshVolume() {
        if (volView != null) volView.setText((int) Math.round(volume) + "%");
        if (volSeek != null && !volDragging)
            volSeek.setProgress((int) Math.round(Math.max(0, Math.min(200, volume))));
        if (muteIcon != null) {
            muteIcon.setImageResource(muted ? R.drawable.ic_volume_off : R.drawable.ic_volume);
            muteIcon.setColorFilter(muted ? Ui.RED : Ui.TEXT);
        }
    }

    // ------------------------------------------------------------- dialogs

    private void showTrackDialog(final boolean subs) {
        final JSONArray tracks = subs ? subTracks : audioTracks;
        final String cmdName = subs ? "subTrack" : "audioTrack";
        int currentId = subs ? sid : aid;
        LinearLayout[] out = new LinearLayout[1];
        final Dialog dialog = showSheet(subs ? "Subtitles" : "Audio", out);
        LinearLayout sheet = out[0];
        View off = choiceRow("Off", "", currentId == 0);
        off.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { cmd(cmdName, 0); dialog.dismiss(); }
        });
        sheet.addView(off, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, 0, 0, 0, 8));
        for (int i = 0; i < tracks.length(); i++) {
            JSONObject t = tracks.optJSONObject(i);
            final int id = t == null ? i + 1 : t.optInt("id", i + 1);
            String title = t == null ? "" : t.optString("title", "");
            String lang = t == null ? "" : t.optString("lang", "");
            String codec = t == null ? "" : t.optString("codec", "");
            String label = !title.isEmpty() ? title
                    : (!lang.isEmpty() ? lang.toUpperCase() : "Track " + (i + 1));
            StringBuilder sub = new StringBuilder();
            if (!title.isEmpty() && !lang.isEmpty()) sub.append(lang.toUpperCase());
            if (!codec.isEmpty()) { if (sub.length() > 0) sub.append("  \u00b7  "); sub.append(codec); }
            if (t != null && t.optBoolean("external", false)) {
                if (sub.length() > 0) sub.append("  \u00b7  ");
                sub.append("external");
            }
            boolean selected = t != null && (t.optBoolean("selected", false) || id == currentId);
            View row = choiceRow(label, sub.toString(), selected);
            row.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) { cmd(cmdName, id); dialog.dismiss(); }
            });
            sheet.addView(row, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT, 0, 0, 0, 8));
        }
        if (tracks.length() == 0) {
            sheet.addView(Ui.text(this, "No tracks in this file.", 14, Ui.MUTED, false),
                    Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                            ViewGroup.LayoutParams.WRAP_CONTENT, 2, 6, 2, 6));
        }
    }

    private void showSpeedDialog() {
        final double[] speeds = {0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0, 3.0};
        LinearLayout[] out = new LinearLayout[1];
        final Dialog dialog = showSheet("Playback speed", out);
        for (final double sp : speeds) {
            View row = choiceRow(sp + "\u00d7", sp == 1.0 ? "Normal" : "",
                    Math.abs(sp - speed) < 0.01);
            row.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) {
                    speed = sp;
                    position = currentPosition();
                    stateAtMs = System.currentTimeMillis();
                    cmd("speed", speed);
                    refreshAll();
                    dialog.dismiss();
                }
            });
            out[0].addView(row, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT, 0, 0, 0, 8));
        }
    }

    /** sleep{minutes}: PC sleep timer, 0 = off. */
    private void confirmSleep() {
        final int[] options = {0, 15, 30, 45, 60, 90, 120};
        LinearLayout[] out = new LinearLayout[1];
        final Dialog dialog = showSheet("Sleep timer", out);
        for (final int opt : options) {
            View row = choiceRow(opt == 0 ? "Off" : opt + " minutes", "",
                    opt == sleepMinutes);
            row.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) {
                    sleepMinutes = opt;
                    if (cmd("sleep", sleepMinutes))
                        toast(sleepMinutes == 0 ? "Sleep timer off"
                                : "PC will sleep in " + sleepMinutes + " min");
                    dialog.dismiss();
                }
            });
            out[0].addView(row, Ui.lpMargins(this, ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT, 0, 0, 0, 8));
        }
    }

}
