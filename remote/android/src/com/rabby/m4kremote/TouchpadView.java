package com.rabby.m4kremote;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.os.Handler;
import android.os.Looper;
import android.os.Vibrator;
import android.view.MotionEvent;
import android.view.View;

/**
 * Touchpad surface.
 *  1-finger drag        -> mouse move (dx,dy, scaled, fractional-accumulated)
 *  tap                  -> left click
 *  double tap           -> double
 *  2-finger tap         -> right
 *  2-finger vertical swipe -> scroll (dy)
 *  long-press then drag -> dragStart / move / dragEnd
 */
public final class TouchpadView extends View {
    public interface Listener {
        void onMouse(String action, double dx, double dy, String button);
    }

    private Listener listener;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Paint dotPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint ringPaint = new Paint(Paint.ANTI_ALIAS_FLAG);

    private float downX, downY, lastX, lastY, last2Y;
    private long downTime, lastTapTime;
    private boolean moved, twoFinger, twoMoved, dragging, longPressFired;
    private float accumX, accumY, accumScroll;
    private float touchX = -1, touchY = -1;
    private static final float SCALE = 1.7f;

    private final Runnable longPress = new Runnable() {
        public void run() {
            if (moved || twoFinger) return;
            longPressFired = true;
            dragging = true;
            emit("dragStart", 0, 0, "left");
            try {
                Vibrator v = (Vibrator) getContext().getSystemService(Context.VIBRATOR_SERVICE);
                if (v != null) v.vibrate(35);
            } catch (Throwable ignored) {}
            invalidate();
        }
    };

    public TouchpadView(Context c) {
        super(c);
        setBackground(Ui.roundedStroke(Ui.SURFACE, Ui.OUTLINE, 28, c));
        dotPaint.setColor(Ui.PRIMARY);
        ringPaint.setColor(Ui.PRIMARY);
        ringPaint.setStyle(Paint.Style.STROKE);
        ringPaint.setStrokeWidth(Ui.dp(c, 2));
    }

    public void setListener(Listener l) { listener = l; }

    private void emit(String action, double dx, double dy, String button) {
        if (listener != null) listener.onMouse(action, dx, dy, button);
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        // faint centre guide dots
        dotPaint.setAlpha(36);
        float cx = getWidth() / 2f, cy = getHeight() / 2f, step = Ui.dp(getContext(), 36);
        for (float x = cx - step * 2; x <= cx + step * 2; x += step)
            for (float y = cy - step * 2; y <= cy + step * 2; y += step)
                canvas.drawCircle(x, y, Ui.dp(getContext(), 2), dotPaint);
        if (touchX >= 0) {
            ringPaint.setAlpha(dragging ? 255 : 150);
            canvas.drawCircle(touchX, touchY, Ui.dp(getContext(), dragging ? 30 : 22), ringPaint);
            dotPaint.setAlpha(200);
            canvas.drawCircle(touchX, touchY, Ui.dp(getContext(), 4), dotPaint);
        }
    }

    @Override public boolean onTouchEvent(MotionEvent e) {
        int action = e.getActionMasked();
        float slop = Ui.dp(getContext(), 10);
        switch (action) {
            case MotionEvent.ACTION_DOWN:
                downX = lastX = e.getX();
                downY = lastY = e.getY();
                touchX = e.getX(); touchY = e.getY();
                downTime = System.currentTimeMillis();
                moved = false; twoFinger = false; twoMoved = false;
                dragging = false; longPressFired = false;
                accumX = accumY = accumScroll = 0;
                handler.postDelayed(longPress, 450);
                getParent().requestDisallowInterceptTouchEvent(true);
                invalidate();
                return true;

            case MotionEvent.ACTION_POINTER_DOWN:
                if (e.getPointerCount() >= 2) {
                    twoFinger = true;
                    handler.removeCallbacks(longPress);
                    if (dragging) { emit("dragEnd", 0, 0, "left"); dragging = false; }
                    last2Y = (e.getY(0) + e.getY(1)) / 2f;
                    lastX = (e.getX(0) + e.getX(1)) / 2f;
                    lastY = last2Y;
                }
                return true;

            case MotionEvent.ACTION_MOVE:
                if (twoFinger && e.getPointerCount() >= 2) {
                    float cy = (e.getY(0) + e.getY(1)) / 2f;
                    float dy = cy - last2Y;
                    last2Y = cy;
                    if (Math.abs(cy - downY) > slop) twoMoved = true;
                    // Protocol: scroll dy>0 = scroll down, 1.0 = one notch,
                    // fractions allowed. Natural scrolling: fingers up
                    // (dy<0) scrolls down (content follows fingers).
                    double notches = -dy / Ui.dp(getContext(), 14);
                    if (Math.abs(notches) >= 0.02) emit("scroll", 0, notches, "");
                    touchX = (e.getX(0) + e.getX(1)) / 2f;
                    touchY = cy;
                } else if (e.getPointerCount() == 1) {
                    float x = e.getX(), y = e.getY();
                    touchX = x; touchY = y;
                    if (Math.abs(x - downX) > slop || Math.abs(y - downY) > slop) {
                        if (!moved) handler.removeCallbacks(longPress);
                        moved = true;
                    }
                    if (moved || dragging) {
                        accumX += (x - lastX) * SCALE;
                        accumY += (y - lastY) * SCALE;
                        int dx = Math.round(accumX), dy = Math.round(accumY);
                        if (dx != 0 || dy != 0) {
                            accumX -= dx; accumY -= dy;
                            emit("move", dx, dy, "");
                        }
                    }
                    lastX = x; lastY = y;
                }
                invalidate();
                return true;

            case MotionEvent.ACTION_POINTER_UP:
                // one of two fingers lifted: swallow the rest of the gesture
                lastX = e.getX(0); lastY = e.getY(0);
                return true;

            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_CANCEL: {
                handler.removeCallbacks(longPress);
                long dt = System.currentTimeMillis() - downTime;
                boolean cancelled = action == MotionEvent.ACTION_CANCEL;
                if (dragging) {
                    emit("dragEnd", 0, 0, "left");
                    dragging = false;
                } else if (!cancelled && twoFinger && !twoMoved && dt < 350) {
                    emit("right", 0, 0, "");
                } else if (!cancelled && !twoFinger && !moved && dt < 300) {
                    long now = System.currentTimeMillis();
                    if (now - lastTapTime < 350) {
                        emit("double", 0, 0, "left");
                        lastTapTime = 0;
                    } else {
                        emit("click", 0, 0, "left");
                        lastTapTime = now;
                    }
                }
                touchX = touchY = -1;
                twoFinger = false;
                invalidate();
                return true;
            }
            default:
                return super.onTouchEvent(e);
        }
    }
}
