package com.rabby.m4kremote;

import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.view.Gravity;
import android.view.View;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * SheetSage2-style theme tokens + small view builders.
 * Four base themes (Dark / OLED / Dusk / Light) x six accent palettes.
 * Every custom-UI token below is derived in applyTheme(), so changing
 * theme or accent recolors the wave, play button, seekbars, pills, nav.
 * Fields are mutable so Settings theme choice can rebuild the UI.
 */
public final class Ui {
    public static int BG, SURFACE, SURFACE2, SURFACE3, PRIMARY_CONTAINER,
            ON_PRIMARY, TEXT, MUTED, OUTLINE;
    public static final int GREEN = Color.parseColor("#6FE3A5");
    public static final int RED = Color.parseColor("#FF8A8A");
    public static final int AMBER = Color.parseColor("#FFD9A0");
    public static int PRIMARY, ACCENT, ACCENT2, ACCENT_DEEP, WAVE_A, WAVE_B,
            GLASS, GLASS2, TRACK, DIVIDER;
    /** Player palettes, exact hex from M4K app.js PALETTES. */
    public static final String[] ACCENT_NAMES =
            {"Orion", "Ocean", "Forest", "Sunset", "Rose", "YouTube Red"};
    public static final String[] ACCENT_KEYS =
            {"orion", "ocean", "forest", "sunset", "rose", "youtube"};
    // v2.0 calm accents: one soft accent, never flashy/saturated.
    public static final int[] ACCENT_COLORS = {
            Color.parseColor("#A78BFA"), Color.parseColor("#7DB4EA"),
            Color.parseColor("#7FC8A9"), Color.parseColor("#EFA96B"),
            Color.parseColor("#E88CA0"), Color.parseColor("#E57373")};
    /** Secondary is a near neighbour only; no two-colour glow. */
    public static final int[] ACCENT_SECONDARY = {
            Color.parseColor("#93A7E8"), Color.parseColor("#8FC3D9"),
            Color.parseColor("#8FC7B4"), Color.parseColor("#E8B27D"),
            Color.parseColor("#D9A0B4"), Color.parseColor("#D98A7D")};
    public static int accent = 1; // Ocean soft blue default (v2 sketch)

    public static final String[] THEME_NAMES = {"Dark", "OLED", "Dusk", "Light"};
    public static int theme = 0; // Dark default (v2 sketch)

    static { applyTheme(0, 1); }

    public static void applyTheme(int idx) { applyTheme(idx, accent); }

    public static void applyTheme(int idx, int accentIdx) {
        theme = Math.max(0, Math.min(3, idx));
        accent = Math.max(0, Math.min(ACCENT_COLORS.length - 1, accentIdx));
        int base = ACCENT_COLORS[accent];
        int secondary = ACCENT_SECONDARY[accent];
        boolean light = theme == 3;
        // Base surfaces are tinted by the chosen accent, so Dark/OLED/
        // Dusk/Light each visibly change with every palette.
        switch (theme) {
            case 0: // Dark: quiet neutral surfaces (sketch #101418/#1B222B)
                BG = c("#101418"); SURFACE = c("#171E26");
                SURFACE2 = c("#1B222B"); SURFACE3 = c("#232E3A");
                TEXT = c("#E8EDF2"); MUTED = c("#8B98A8");
                OUTLINE = c("#2A333F");
                break;
            case 2: // Dusk: soft lifted night, still quiet
                BG = c("#16141D"); SURFACE = c("#1D1A28");
                SURFACE2 = c("#232030"); SURFACE3 = c("#2C283E");
                TEXT = c("#E9E7F2"); MUTED = c("#A09BB2");
                OUTLINE = c("#332E47");
                break;
            case 3: // Light
                BG = c("#F4F6F8"); SURFACE = c("#FFFFFF");
                SURFACE2 = c("#EAF0F5"); SURFACE3 = c("#DCE7F0");
                TEXT = c("#16222E"); MUTED = c("#627180");
                OUTLINE = c("#CBD8E3");
                break;
            default: // OLED: TRUE pure black, near-black neutral surfaces
                BG = c("#000000"); SURFACE = c("#07090C");
                SURFACE2 = c("#0E1218"); SURFACE3 = c("#161D26");
                TEXT = c("#EEF2F6"); MUTED = c("#8B98A8");
                OUTLINE = c("#222B36");
                break;
        }
        PRIMARY = light ? darken(base, 0.82f) : lighten(base, 0.18f);
        PRIMARY_CONTAINER = blend(BG, base, light ? 0.20f : 0.24f);
        ON_PRIMARY = luminance(PRIMARY) > 0.55 ? Color.parseColor("#101418") : Color.WHITE;
        // Custom-UI tokens: play button / seekbar / pills / nav / wave.
        ACCENT = light ? darken(base, 0.92f) : base;
        ACCENT2 = light ? base : lighten(base, 0.10f);
        ACCENT_DEEP = darken(base, 0.70f);
        WAVE_A = base;
        WAVE_B = secondary;
        // Calm solid surfaces (kept token names): no glass sheen/glow.
        GLASS = SURFACE2;
        GLASS2 = SURFACE3;
        TRACK = withAlpha(MUTED, 80);
        DIVIDER = withAlpha(MUTED, 55);
        OUTLINE = withAlpha(OUTLINE, light ? 190 : 170);
    }

    private static int blend(int a, int b, float t) {
        return Color.rgb(
            Math.round(Color.red(a) + (Color.red(b) - Color.red(a)) * t),
            Math.round(Color.green(a) + (Color.green(b) - Color.green(a)) * t),
            Math.round(Color.blue(a) + (Color.blue(b) - Color.blue(a)) * t));
    }
    public static int withAlpha(int c, int alpha) {
        return Color.argb(Math.max(0, Math.min(255, alpha)),
                Color.red(c), Color.green(c), Color.blue(c));
    }
    private static int lighten(int c, float t) { return blend(c, Color.WHITE, t); }
    private static int darken(int c, float f) {
        return Color.rgb(Math.round(Color.red(c) * f),
                Math.round(Color.green(c) * f), Math.round(Color.blue(c) * f));
    }
    private static double luminance(int c) {
        return (0.299 * Color.red(c) + 0.587 * Color.green(c)
                + 0.114 * Color.blue(c)) / 255.0;
    }

    private static int c(String hex) { return Color.parseColor(hex); }


    private Ui() {}

    public static int dp(Context c, float v) {
        return Math.round(v * c.getResources().getDisplayMetrics().density);
    }

    public static GradientDrawable rounded(int color, float radiusDp, Context c) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(color);
        d.setCornerRadius(dp(c, radiusDp));
        return d;
    }

    public static GradientDrawable roundedStroke(int color, int stroke, float radiusDp, Context c) {
        GradientDrawable d = rounded(color, radiusDp, c);
        d.setStroke(Math.max(1, dp(c, 1)), stroke);
        return d;
    }

    public static GradientDrawable roundedTop(int color, float radiusDp, Context c) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(color);
        float r = dp(c, radiusDp);
        d.setCornerRadii(new float[]{r, r, r, r, 0, 0, 0, 0});
        return d;
    }

    public static GradientDrawable gradient(int a, int b, float radiusDp, Context c) {
        GradientDrawable d = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR, new int[]{a, b});
        d.setCornerRadius(dp(c, radiusDp));
        return d;
    }
    public static GradientDrawable gradientStroke(int a, int b, int stroke,
            float radiusDp, Context c) {
        GradientDrawable d = gradient(a, b, radiusDp, c);
        d.setStroke(Math.max(1, dp(c, 1)), stroke);
        return d;
    }
    /** Calm surface: solid fill + hairline stroke, no sheen. */
    public static GradientDrawable glass(float radiusDp, Context c) {
        return roundedStroke(GLASS, OUTLINE, radiusDp, c);
    }
    public static RippleDrawable rippleGlass(float radiusDp, Context c) {
        return new RippleDrawable(ColorStateList.valueOf(
                Color.argb(45, Color.red(ACCENT), Color.green(ACCENT), Color.blue(ACCENT))),
                glass(radiusDp, c), null);
    }
    public static RippleDrawable ripple(int bgColor, float radiusDp, Context c) {
        return new RippleDrawable(ColorStateList.valueOf(
                Color.argb(70, Color.red(PRIMARY), Color.green(PRIMARY), Color.blue(PRIMARY))),
                rounded(bgColor, radiusDp, c), null);
    }

    public static TextView text(Context c, String s, float sp, int color, boolean bold) {
        TextView t = new TextView(c);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(color);
        t.setIncludeFontPadding(false);
        if (bold) t.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        return t;
    }

    public static ImageView icon(Context c, int res, int sizeDp, int tint) {
        ImageView iv = new ImageView(c);
        iv.setImageResource(res);
        iv.setColorFilter(tint);
        iv.setScaleType(ImageView.ScaleType.CENTER_INSIDE);
        iv.setLayoutParams(new LinearLayout.LayoutParams(dp(c, sizeDp), dp(c, sizeDp)));
        return iv;
    }

    /** Tonal chip: icon + label pill. */
    public static LinearLayout chip(Context c, int iconRes, String label, int bg, int fg) {
        LinearLayout row = new LinearLayout(c);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER);
        row.setBackground(ripple(bg, 999, c));
        row.setPadding(dp(c, 12), 0, dp(c, 12), 0);
        row.setMinimumHeight(dp(c, 48));
        row.setClickable(true);
        row.setFocusable(true);
        if (iconRes != 0) {
            ImageView iv = icon(c, iconRes, 19, fg);
            row.addView(iv);
            View sp = new View(c);
            sp.setLayoutParams(new LinearLayout.LayoutParams(dp(c, 7), 1));
            row.addView(sp);
        }
        TextView labelView = text(c, label, 14, fg, true);
        labelView.setSingleLine(true);
        labelView.setGravity(Gravity.CENTER);
        row.addView(labelView);
        return row;
    }

    public static LinearLayout.LayoutParams lp(int w, int h) {
        return new LinearLayout.LayoutParams(w, h);
    }

    public static LinearLayout.LayoutParams lpMargins(Context c, int w, int h,
            float l, float t, float r, float b) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(w, h);
        p.setMargins(dp(c, l), dp(c, t), dp(c, r), dp(c, b));
        return p;
    }

    public static String fmtTime(double sec) {
        if (sec < 0 || Double.isNaN(sec)) sec = 0;
        long s = Math.round(sec);
        long h = s / 3600, m = (s % 3600) / 60, ss = s % 60;
        if (h > 0) return h + ":" + pad(m) + ":" + pad(ss);
        return m + ":" + pad(ss);
    }

    private static String pad(long v) { return v < 10 ? "0" + v : String.valueOf(v); }
}
