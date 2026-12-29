package app.latice.reader;

import android.os.SystemClock;
import android.view.MotionEvent;
import android.view.View;

/** A single native pen down. Never retain MotionEvents across threads. */
final class StylusButton {
    private final int kind;
    private final double x, y;
    private final long when;

    private StylusButton(int kind, double x, double y, long when) {
        this.kind = kind;
        this.x = x;
        this.y = y;
        this.when = when;
    }

    static StylusButton capture(MotionEvent event, View web) {
        int index = event.getActionIndex();
        boolean tail = event.getToolType(index) == MotionEvent.TOOL_TYPE_ERASER;
        if (!tail && !event.isButtonPressed(MotionEvent.BUTTON_STYLUS_PRIMARY)) return null;
        if (web.getWidth() <= 0 || web.getHeight() <= 0) return null;
        int[] origin = new int[2];
        web.getLocationInWindow(origin);
        return new StylusButton(tail ? 2 : 1,
                (event.getX(index) - origin[0]) / web.getWidth(),
                (event.getY(index) - origin[1]) / web.getHeight(),
                System.currentTimeMillis() - (SystemClock.uptimeMillis() - event.getEventTime()));
    }

    // Only fill in missing WebView metadata for the same down, even if a
    // previous pen touch landed on a toolbar. An uncertain match is a pen.
    int match(double px, double py, double time) {
        return Math.abs(time - when) <= 28 && Math.abs(x - px) <= .01 && Math.abs(y - py) <= .01
                ? kind : 0;
    }
}
