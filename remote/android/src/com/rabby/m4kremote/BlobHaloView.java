package com.rabby.m4kremote;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RadialGradient;
import android.graphics.Shader;
import android.os.SystemClock;
import android.view.View;

/** Expressive morphing blob halo behind the play button.
 *  Playing: bubble continuously morphs/moves (sum of sines per control
 *  point, smooth closed spline) with a breathing pulse, ~60fps via
 *  postInvalidateOnAnimation, only while attached+visible+playing.
 *  Paused: eases to a calm still blob and stops invalidating. */
public final class BlobHaloView extends View {
    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint glow = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path path = new Path();
    private boolean playing = false;
    private float energy = 0f;      // 0 calm .. 1 alive, eased
    private long lastFrameMs = 0;
    private double phase = 0;

    public BlobHaloView(Context c) {
        super(c);
        setBackgroundColor(android.graphics.Color.TRANSPARENT);
        setWillNotDraw(false);
    }

    public void setPlaying(boolean p) {
        if (playing == p) { if (p) invalidate(); return; }
        playing = p;
        lastFrameMs = SystemClock.uptimeMillis();
        invalidate();
    }
    public boolean isPlaying() { return playing; }

    @Override protected void onDetachedFromWindow() {
        super.onDetachedFromWindow();
        lastFrameMs = 0;
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        long now = SystemClock.uptimeMillis();
        float dt = lastFrameMs == 0 ? 0.016f
                : Math.min(0.05f, (now - lastFrameMs) / 1000f);
        lastFrameMs = now;
        float target = playing ? 1f : 0f;
        // ease energy ~0.8s in, ~1.2s out: smooth start/stop, no snap
        float rate = playing ? 1.6f : 1.1f;
        energy += (target - energy) * Math.min(1f, dt * rate * 2.2f);
        if (Math.abs(target - energy) < 0.002f) energy = target;
        phase += dt * (0.35 + 1.15 * energy); // morph speed follows energy

        float w = getWidth(), h = getHeight();
        if (w <= 0 || h <= 0) return;
        float cx = w / 2f, cy = h / 2f;
        // Keep blob + glow fully inside view bounds with feathered alpha
        // reaching zero BEFORE any edge: no square clipping in any theme
        // (v1.6 glow radius exceeded half-height and was cut square,
        // clearly visible on Light).
        float baseR = Math.min(w, h) * 0.392f; // ~58dp in 148dp canvas: clearly larger than 92dp button
        double t = phase;

        // soft outer glow, breathing with energy, multi-stop feather
        float maxGlowR = Math.min(w, h) / 2f - 1f;
        float glowR = Math.min(maxGlowR, baseR * (1.26f + 0.04f * energy
                * (float) Math.sin(t * 2.1)));
        int peak = (int) (48 + 42 * energy); // soft halo, not a glow blob
        glow.setShader(new RadialGradient(cx, cy, glowR,
                new int[]{Ui.withAlpha(Ui.ACCENT, peak),
                        Ui.withAlpha(Ui.ACCENT, (int) (peak * 0.55f)),
                        Ui.withAlpha(Ui.ACCENT_DEEP, (int) (peak * 0.18f)),
                        Ui.withAlpha(Ui.ACCENT_DEEP, 0)},
                new float[]{0f, 0.5f, 0.78f, 1f}, Shader.TileMode.CLAMP));
        canvas.drawCircle(cx, cy, glowR, glow);

        // morphing blob: 9 control points, radius = layered sines
        int n = 9;
        float[] xs = new float[n], ys = new float[n];
        for (int i = 0; i < n; i++) {
            double a = (Math.PI * 2 * i) / n;
            double wob = Math.sin(t * 1.7 + i * 1.93) * 0.062
                    + Math.sin(t * 2.6 + i * 3.71) * 0.042
                    + Math.sin(t * 0.9 - i * 1.13) * 0.048;
            // calm shape keeps a gentle organic asymmetry, alive adds wobble
            double calm = Math.sin(i * 2.4) * 0.045;
            double r = baseR * (1 + calm + wob * energy
                    + 0.035 * energy * Math.sin(t * 2.1));
            // whole-blob drift while playing (bubble wandering)
            double dx = Math.sin(t * 0.83) * baseR * 0.045 * energy;
            double dy = Math.cos(t * 1.07) * baseR * 0.045 * energy;
            xs[i] = (float) (cx + dx + Math.cos(a) * r);
            ys[i] = (float) (cy + dy + Math.sin(a) * r * 0.94);
        }
        path.reset();
        // closed Catmull-Rom -> cubic spline through control points
        for (int i = 0; i < n; i++) {
            int p0 = (i - 1 + n) % n, p1 = i, p2 = (i + 1) % n, p3 = (i + 2) % n;
            if (i == 0) path.moveTo(xs[p1], ys[p1]);
            float c1x = xs[p1] + (xs[p2] - xs[p0]) / 6f;
            float c1y = ys[p1] + (ys[p2] - ys[p0]) / 6f;
            float c2x = xs[p2] - (xs[p3] - xs[p1]) / 6f;
            float c2y = ys[p2] - (ys[p3] - ys[p1]) / 6f;
            path.cubicTo(c1x, c1y, c2x, c2y, xs[p2], ys[p2]);
        }
        path.close();
        fill.setShader(new android.graphics.LinearGradient(
                cx - baseR, cy - baseR, cx + baseR, cy + baseR,
                new int[]{Ui.withAlpha(Ui.ACCENT2, 105),
                        Ui.withAlpha(Ui.ACCENT, 88),
                        Ui.withAlpha(Ui.ACCENT_DEEP, 62)},
                new float[]{0f, 0.55f, 1f}, Shader.TileMode.CLAMP));
        canvas.drawPath(path, fill);

        if (playing || energy > 0.002f) postInvalidateOnAnimation();
        else lastFrameMs = 0; // calm + still: zero redraw cost when paused
    }
}
