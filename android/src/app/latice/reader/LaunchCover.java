package app.latice.reader;

import android.app.Activity;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.os.Looper;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.animation.PathInterpolator;
import android.widget.FrameLayout;
import android.widget.ImageView;
import java.io.IOException;
import java.io.InputStream;

/** A short, native book opening while the shelf loads underneath. */
final class LaunchCover extends FrameLayout {
    private final Activity activity;
    private final float density;
    private final Page left, right, paper;
    private final FrameLayout turn;
    private final ImageView name;
    private final Runnable begin = this::openBook;
    private final Runnable timeout = () -> dismiss(false);
    private boolean started, fading, removed;

    LaunchCover(Activity activity, boolean dark) {
        super(activity);
        this.activity = activity;
        density = getResources().getDisplayMetrics().density;
        setBackgroundColor(dark ? 0xff09090a : 0xffffffff);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        left = new Page(activity, -1, dark);
        right = new Page(activity, 1, dark);
        paper = new Page(activity, 0, dark);
        turn = new FrameLayout(activity);
        turn.addView(paper);
        name = new ImageView(activity);
        try (InputStream stream = activity.getAssets().open("www/latice-type.png")) {
            name.setImageBitmap(BitmapFactory.decodeStream(stream));
            name.setColorFilter(dark ? 0xfff6f6fa : 0xff171719, PorterDuff.Mode.SRC_IN);
        } catch (IOException ignored) {
            // A missing optional wordmark must never prevent opening the library.
        }
        addView(left);
        addView(right);
        addView(turn);
        addView(name);
        fold(left, 74);
        fold(right, -74);
        turn.setCameraDistance(720 * density);
        turn.setRotationY(-30);
        paper.setAlpha(0);
        name.setAlpha(0f);
        name.setTranslationY(7 * density);
    }

    private void fold(View wing, float angle) {
        wing.setCameraDistance(720 * density);
        wing.setRotationY(angle);
        wing.setScaleX(.95f);
        wing.setScaleY(.95f);
        wing.setTranslationY(9 * density);
        wing.setAlpha(.44f);
    }

    @Override public boolean dispatchTouchEvent(MotionEvent event) {
        return false; // The WebView owns the tap-to-skip gesture.
    }

    @Override protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        if (removed) {
            setVisibility(GONE);
            return;
        }
        postDelayed(timeout, 4300);
    }

    @Override protected void onMeasure(int widthSpec, int heightSpec) {
        int w = MeasureSpec.getSize(widthSpec), h = MeasureSpec.getSize(heightSpec);
        setMeasuredDimension(w, h);
        int word = Math.round(Math.max(102 * density, Math.min(138 * density, .24f * Math.min(w, h))));
        int half = Math.round(word * .41f);
        int bookHeight = Math.round(half * 100f / 60);
        int x = MeasureSpec.makeMeasureSpec(half, MeasureSpec.EXACTLY);
        int y = MeasureSpec.makeMeasureSpec(bookHeight, MeasureSpec.EXACTLY);
        left.measure(x, y);
        right.measure(x, y);
        turn.measure(x, y);
        name.measure(MeasureSpec.makeMeasureSpec(word, MeasureSpec.EXACTLY),
                MeasureSpec.makeMeasureSpec(Math.round(word * 50f / 156), MeasureSpec.EXACTLY));
    }

    @Override protected void onLayout(boolean changed, int l, int t, int r, int b) {
        int spine = getWidth() / 2, half = left.getMeasuredWidth();
        int h = left.getMeasuredHeight(), gap = Math.round(13 * density);
        int top = Math.round(getHeight() * .48f - (h + gap + name.getMeasuredHeight()) * .5f);
        left.layout(spine - half, top, spine, top + h);
        right.layout(spine, top, spine + half, top + h);
        turn.layout(spine, top, spine + half, top + h);
        left.setPivotX(half);
        left.setPivotY(h * .5f);
        right.setPivotX(0);
        right.setPivotY(h * .5f);
        turn.setPivotX(0);
        turn.setPivotY(h * .585f);
        int x = spine - name.getMeasuredWidth() / 2;
        int y = top + h + gap;
        name.layout(x, y, x + name.getMeasuredWidth(), y + name.getMeasuredHeight());
        if (!started && !removed && getWidth() > 0 && getHeight() > 0) {
            started = true;
            postOnAnimation(begin);
        }
    }

    private void openBook() {
        if (removed || fading) return;
        if (activity.isDestroyed() || activity.isFinishing()) {
            dismiss(false);
            return;
        }
        unfold(left, 0);
        unfold(right, 36);
        // Separate opacity ramps let the sheet brighten and disappear during
        // one uninterrupted pivot. No drawing or UI-thread frame callbacks.
        turn.animate().rotationY(-180).setStartDelay(118).setDuration(420)
                .setInterpolator(new PathInterpolator(.34f, .03f, .22f, 1)).start();
        paper.animate().alpha(.88f).setStartDelay(118).setDuration(109).start();
        turn.animate().alpha(0).setStartDelay(362).setDuration(176)
                .setInterpolator(new PathInterpolator(.28f, 0, .2f, 1)).start();
        name.animate().alpha(1).translationY(0).setStartDelay(214).setDuration(365)
                .setInterpolator(new PathInterpolator(.2f, .68f, .24f, 1)).start();
    }

    private void unfold(View wing, long delay) {
        wing.animate().rotationY(0).scaleX(1).scaleY(1).translationY(0).alpha(1)
                .setStartDelay(delay).setDuration(520)
                .setInterpolator(new PathInterpolator(.18f, .68f, .24f, 1)).start();
    }

    void dismiss(boolean animate) {
        if (Looper.myLooper() != Looper.getMainLooper()) {
            activity.runOnUiThread(() -> dismiss(animate));
            return;
        }
        if (removed) return;
        if (animate && isAttachedToWindow() && !activity.isDestroyed() && !activity.isFinishing()) {
            if (fading) return;
            fading = true;
            animate().alpha(0).setDuration(168).setInterpolator(new PathInterpolator(.28f, 0, .2f, 1))
                    .withEndAction(timeout).start();
            return;
        }
        removed = true;
        if (getParent() instanceof ViewGroup) ((ViewGroup) getParent()).removeView(this);
    }

    @Override protected void onDetachedFromWindow() {
        removed = true;
        removeCallbacks(begin);
        removeCallbacks(timeout);
        animate().cancel();
        left.animate().cancel();
        right.animate().cancel();
        turn.animate().cancel();
        paper.animate().cancel();
        name.animate().cancel();
        super.onDetachedFromWindow();
    }

    /** The 120 x 100 SVG split at its spine, each half in 60 x 100 units. */
    private static final class Page extends View {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final int side;
        private final boolean dark;

        Page(Activity activity, int side, boolean dark) {
            super(activity);
            this.side = side;
            this.dark = dark;
            setLayerType(LAYER_TYPE_HARDWARE, null);
        }

        @Override protected void onDraw(Canvas canvas) {
            canvas.save();
            canvas.scale(getWidth() / 60f, getHeight() / 100f);
            if (side == 0) {
                canvas.translate(0, 23);
                canvas.skew(0, -.32f);
                paint.setColor(dark ? 0xdbe8dac6 : 0xd4fff6e6);
                canvas.drawRoundRect(0, 0, 54, 71, 3, 3, paint);
                paint.setColor(0xb8ffd5a3);
                canvas.drawRoundRect(52.7f, 2, 54, 69, .6f, .6f, paint);
            } else {
                canvas.translate(side < 0 ? 4 : 2, side < 0 ? 5.5f : 22.78f);
                canvas.skew(0, -.32f * side);
                for (int y = 0; y <= 38; y += 38) {
                    for (int x = 0; x <= 29; x += 29) {
                        paint.setColor(side > 0 && x == 29 && y == 0 ? 0xffff6c20 :
                                (dark ? 0xfff6f6fa : 0xff171719));
                        canvas.drawRoundRect(x, y, x + 25, y + 34, 4, 4, paint);
                    }
                }
            }
            canvas.restore();
        }
    }
}
