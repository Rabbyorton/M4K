package com.rabby.m4kremote;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.view.View;

/** Replay/forward-10 drawn as one unit: circular arrow + "10" with the
 *  text measured and placed dead-center of the circle (never offset). */
public final class SkipIconView extends View {
    private final boolean forward;
    private final Paint stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint text = new Paint(Paint.ANTI_ALIAS_FLAG);

    public SkipIconView(Context c, boolean forward, int color) {
        super(c);
        this.forward = forward;
        stroke.setStyle(Paint.Style.STROKE);
        stroke.setStrokeCap(Paint.Cap.ROUND);
        stroke.setColor(color);
        fill.setStyle(Paint.Style.FILL);
        fill.setColor(color);
        text.setColor(color);
        text.setTextAlign(Paint.Align.CENTER);
        text.setTypeface(android.graphics.Typeface.create(
                "sans-serif-medium", android.graphics.Typeface.NORMAL));
        setClickable(false);
    }

    @Override protected void onDraw(Canvas cv) {
        float w = getWidth(), h = getHeight();
        if (w == 0 || h == 0) return;
        float cx = w / 2f, cy = h / 2f;
        float r = Math.min(w, h) * 0.36f;
        stroke.setStrokeWidth(Math.max(2f, r * 0.16f));
        RectF oval = new RectF(cx - r, cy - r, cx + r, cy + r);
        // Arc opening at top, arrowhead at the top pointing in travel dir.
        if (forward) cv.drawArc(oval, -55, 295, false, stroke);
        else cv.drawArc(oval, 235, -295, false, stroke);
        float ax = cx + (forward ? r * 0.57f : -r * 0.57f);
        float ay = cy - r * 0.82f;
        float s = r * 0.52f;
        Path head = new Path();
        if (forward) {
            head.moveTo(ax + s * 0.75f, ay - s * 0.15f);
            head.lineTo(ax - s * 0.55f, ay - s * 0.72f);
            head.lineTo(ax - s * 0.30f, ay + s * 0.62f);
        } else {
            head.moveTo(ax - s * 0.75f, ay - s * 0.15f);
            head.lineTo(ax + s * 0.55f, ay - s * 0.72f);
            head.lineTo(ax + s * 0.30f, ay + s * 0.62f);
        }
        head.close();
        cv.drawPath(head, fill);
        text.setTextSize(r * 0.78f);
        Paint.FontMetrics fm = text.getFontMetrics();
        float baseline = cy - (fm.ascent + fm.descent) / 2f;
        cv.drawText("10", cx, baseline, text);
    }
}
