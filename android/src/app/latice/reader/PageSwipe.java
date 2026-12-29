package app.latice.reader;

import android.os.SystemClock;
import android.view.MotionEvent;
import android.view.VelocityTracker;
import android.view.View;
import android.view.ViewConfiguration;
import java.util.concurrent.atomic.AtomicReference;

/** Observe finger history without consuming WebView touches or sending frame callbacks. */
final class PageSwipe {
    private VelocityTracker tracker;
    private float downX, downY;
    private long lastMove;
    private int width;
    // MotionEvent and VelocityTracker belong to the UI thread. Only the final,
    // immutable sample crosses to the JavascriptInterface thread.
    private final AtomicReference<Release> release = new AtomicReference<>();

    void observe(MotionEvent event, View view) {
        int action = event.getActionMasked();
        if (action == MotionEvent.ACTION_DOWN) {
            reset();
            if (event.getToolType(0) != MotionEvent.TOOL_TYPE_FINGER || view.getWidth() <= 0) return;
            width = view.getWidth();
            downX = event.getX();
            downY = event.getY();
            tracker = VelocityTracker.obtain();
            tracker.addMovement(event);
            return;
        }
        if (tracker == null) return;
        if (event.getPointerCount() != 1 || action == MotionEvent.ACTION_CANCEL ||
                event.getToolType(0) != MotionEvent.TOOL_TYPE_FINGER || view.getWidth() != width) {
            reset();
            return;
        }
        if (action == MotionEvent.ACTION_MOVE) {
            // Android includes historical points that a busy renderer can coalesce.
            tracker.addMovement(event);
            lastMove = event.getEventTime();
        } else if (action == MotionEvent.ACTION_UP) {
            long up = event.getEventTime();
            float dx = downX - event.getX();
            if (lastMove > 0 && up - lastMove < 85 && Math.abs(dx) > Math.abs(downY - event.getY())) {
                ViewConfiguration limits = ViewConfiguration.get(view.getContext());
                if (Math.abs(dx) > limits.getScaledTouchSlop()) {
                    // Compute once, using the last MOVE before UP clears the velocity.
                    tracker.computeCurrentVelocity(1000, limits.getScaledMaximumFlingVelocity());
                    float vx = -tracker.getXVelocity(event.getPointerId(0));
                    if (Math.abs(vx) < limits.getScaledMinimumFlingVelocity()) vx = 0;
                    release.set(new Release(up, up - event.getDownTime(), width, dx, vx));
                }
            }
            recycle();
        }
    }

    double consume(double dx, double elapsed, double cssWidth, double fallback) {
        Release sample = release.getAndSet(null);
        if (sample == null || SystemClock.uptimeMillis() - sample.up > 500 ||
                Math.abs(elapsed - sample.elapsed) > 32 || !(cssWidth > 0)) return fallback;
        double scale = cssWidth / sample.width;
        if (Math.abs(dx - sample.dx * scale) > 4) return fallback;
        return sample.vx * scale / 1000;
    }

    void reset() {
        recycle();
        release.set(null);
    }

    private void recycle() {
        if (tracker != null) tracker.recycle();
        tracker = null;
        lastMove = 0;
    }

    private static final class Release {
        final long up, elapsed;
        final int width;
        final float dx, vx;
        Release(long up, long elapsed, int width, float dx, float vx) {
            this.up = up;
            this.elapsed = elapsed;
            this.width = width;
            this.dx = dx;
            this.vx = vx;
        }
    }
}
