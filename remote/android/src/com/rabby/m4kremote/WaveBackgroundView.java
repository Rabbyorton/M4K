package com.rabby.m4kremote;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Shader;
import android.view.View;

/** v2.0 calm background: plain quiet surface, very subtle vertical
 *  shade only. No waves, no coloured glow (the only alive element
 *  is the soft blob halo around the play button). */
public final class WaveBackgroundView extends View {
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    public WaveBackgroundView(Context c) { super(c); setClickable(false); }

    @Override protected void onDraw(Canvas cv) {
        int w = getWidth(), h = getHeight();
        if (w == 0 || h == 0) return;
        int top = Ui.theme == 1 ? Color.BLACK : Ui.BG;
        int bottom = Ui.theme == 1 ? Color.BLACK : Ui.SURFACE;
        paint.setShader(new LinearGradient(0, 0, 0, h, top, bottom,
                Shader.TileMode.CLAMP));
        cv.drawRect(0, 0, w, h, paint);
        paint.setShader(null);
    }
}
