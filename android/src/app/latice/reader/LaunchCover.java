package app.latice.reader;

import android.app.Activity;
import android.content.res.Resources;
import android.graphics.drawable.Animatable2;
import android.graphics.drawable.AnimatedVectorDrawable;
import android.graphics.drawable.Drawable;
import android.view.MotionEvent;
import android.view.ViewGroup;
import android.view.animation.PathInterpolator;
import android.widget.FrameLayout;
import android.widget.ImageView;

/** One render-thread animation, with a separate hand-off to the first painted shelf. */
final class LaunchCover extends FrameLayout {
    private final AnimatedVectorDrawable mark;
    private final ImageView artwork;
    private final Runnable closed;
    private final Runnable timeout = () -> dismiss(false);
    private boolean started, unfolded, painted, skipped, fading, removed;

    LaunchCover(Activity activity, boolean dark, Runnable closed) {
        super(activity);
        this.closed = closed;
        setBackgroundColor(dark ? 0xff09090a : 0xffffffff);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        Resources.Theme palette = getResources().newTheme();
        palette.setTo(activity.getTheme());
        palette.applyStyle(dark ? R.style.LaunchDark : R.style.LaunchLight, true);
        mark = (AnimatedVectorDrawable) getResources().getDrawable(R.drawable.launch_open, palette);
        mark.registerAnimationCallback(new Animatable2.AnimationCallback() {
            @Override public void onAnimationEnd(Drawable drawable) {
                unfolded = true;
                revealIfReady();
            }
        });
        artwork = new ImageView(activity);
        artwork.setImageDrawable(mark);
        addView(artwork);
    }

    @Override protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        postDelayed(timeout, 4300);
    }

    @Override protected void onMeasure(int widthSpec, int heightSpec) {
        int w = MeasureSpec.getSize(widthSpec), h = MeasureSpec.getSize(heightSpec);
        setMeasuredDimension(w, h);
        float density = getResources().getDisplayMetrics().density;
        int size = Math.round(Math.max(102 * density, Math.min(138 * density, .24f * Math.min(w, h))));
        artwork.measure(MeasureSpec.makeMeasureSpec(size, MeasureSpec.EXACTLY),
                MeasureSpec.makeMeasureSpec(Math.round(size * 176f / 156), MeasureSpec.EXACTLY));
    }

    @Override protected void onLayout(boolean changed, int l, int t, int r, int b) {
        int w = artwork.getMeasuredWidth(), h = artwork.getMeasuredHeight();
        int x = (getWidth() - w) / 2, y = Math.round(getHeight() * .48f - h * .5f);
        artwork.layout(x, y, x + w, y + h);
        if (!started && !removed && getWidth() > 0 && getHeight() > 0) {
            started = true;
            mark.start();
        }
    }

    @Override public boolean onTouchEvent(MotionEvent event) {
        // A skip must never open whatever happens to be under the logo.
        if (event.getActionMasked() == MotionEvent.ACTION_DOWN) {
            skipped = true;
            revealIfReady();
        }
        return true;
    }

    void dismiss(boolean animate) {
        if (animate) {
            painted = true;
            revealIfReady();
        } else if (!removed && getParent() instanceof ViewGroup) {
            ((ViewGroup) getParent()).removeView(this);
        }
    }

    private void revealIfReady() {
        if (removed || !painted) return;
        if (skipped) { dismiss(false); return; }
        if (!unfolded || fading) return;
        fading = true;
        animate().alpha(0).setDuration(168).setInterpolator(new PathInterpolator(.28f, 0, .2f, 1))
                .withEndAction(timeout).start();
    }

    @Override protected void onDetachedFromWindow() {
        removed = true;
        removeCallbacks(timeout);
        animate().cancel();
        mark.clearAnimationCallbacks();
        mark.stop();
        super.onDetachedFromWindow();
        closed.run();
    }
}
