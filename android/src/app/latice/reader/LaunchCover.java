package app.latice.reader;

import android.app.Activity;
import android.content.res.Resources;
import android.content.res.ColorStateList;
import android.graphics.drawable.Animatable2;
import android.graphics.drawable.AnimatedVectorDrawable;
import android.graphics.drawable.Drawable;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.animation.PathInterpolator;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.Button;
import android.widget.ProgressBar;

/** One render-thread animation, with a separate hand-off to the first painted shelf. */
final class LaunchCover extends FrameLayout {
    private final AnimatedVectorDrawable mark;
    private final ImageView artwork;
    private final Runnable closed, reload;
    private final Runnable finish = () -> dismiss(false);
    private final Runnable showProgress = () -> slowStart(false);
    private final Runnable showRetry = () -> slowStart(true);
    private final int ink;
    private View hint;
    private boolean started, unfolded, painted, skipped, fading, removed;

    LaunchCover(Activity activity, boolean dark, Runnable reload, Runnable closed) {
        super(activity);
        this.reload = reload;
        this.closed = closed;
        ink = dark ? 0xfff9f9fb : 0xff202124;
        setBackgroundColor(dark ? 0xff09090a : 0xffffffff);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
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
        postDelayed(showProgress, 1800);
        postDelayed(showRetry, 12000);
    }

    private void slowStart(boolean retry) {
        if (removed || fading) return;
        // The animator callback and first paint can arrive in either order.
        // A late callback must never leave an already painted shelf covered.
        unfolded = true;
        if (painted) { revealIfReady(); return; }
        if (hint != null) removeView(hint);
        if (retry) {
            Button button = new Button(getContext());
            button.setAllCaps(false);
            button.setTextColor(ink);
            button.setText(InterfaceLanguage.strings(getContext()).getString(R.string.reload_library));
            button.setBackgroundResource(android.R.drawable.list_selector_background);
            button.setOnClickListener(v -> {
                if (removed || painted) return;
                slowStart(false);
                postDelayed(showRetry, 12000);
                reload.run();
            });
            hint = button;
        } else {
            ProgressBar spinner = new ProgressBar(getContext(), null, android.R.attr.progressBarStyleSmall);
            spinner.setIndeterminateTintList(ColorStateList.valueOf(ink));
            hint = spinner;
        }
        addView(hint);
    }

    // A timeout is useful only after the shelf has been laid out. Timing out
    // the WebView startup itself can expose a completely empty white window.
    void shelfCommitted() {
        removeCallbacks(showRetry);
        if (hint instanceof Button) hint.setVisibility(INVISIBLE);
        postDelayed(finish, 2400);
    }

    @Override protected void onMeasure(int widthSpec, int heightSpec) {
        int w = MeasureSpec.getSize(widthSpec), h = MeasureSpec.getSize(heightSpec);
        setMeasuredDimension(w, h);
        float density = getResources().getDisplayMetrics().density;
        int size = Math.round(Math.max(102 * density, Math.min(138 * density, .24f * Math.min(w, h))));
        artwork.measure(MeasureSpec.makeMeasureSpec(size, MeasureSpec.EXACTLY),
                MeasureSpec.makeMeasureSpec(Math.round(size * 176f / 156), MeasureSpec.EXACTLY));
        if (hint != null) {
            int cap = hint instanceof Button ? Math.round(48 * density) : Math.round(18 * density);
            hint.measure(MeasureSpec.makeMeasureSpec(hint instanceof Button ? w : cap, MeasureSpec.AT_MOST),
                    MeasureSpec.makeMeasureSpec(cap, MeasureSpec.EXACTLY));
        }
    }

    @Override protected void onLayout(boolean changed, int l, int t, int r, int b) {
        int w = artwork.getMeasuredWidth(), h = artwork.getMeasuredHeight();
        int x = (getWidth() - w) / 2, y = Math.round(getHeight() * .48f - h * .5f);
        artwork.layout(x, y, x + w, y + h);
        if (hint != null) {
            int left = (getWidth() - hint.getMeasuredWidth()) / 2;
            int top = Math.min(y + h + Math.round(24 * getResources().getDisplayMetrics().density),
                    getHeight() - hint.getMeasuredHeight());
            hint.layout(left, top, left + hint.getMeasuredWidth(), top + hint.getMeasuredHeight());
        }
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
                .withEndAction(finish).start();
    }

    @Override protected void onDetachedFromWindow() {
        removed = true;
        removeCallbacks(finish);
        removeCallbacks(showProgress);
        removeCallbacks(showRetry);
        animate().cancel();
        mark.clearAnimationCallbacks();
        mark.stop();
        super.onDetachedFromWindow();
        closed.run();
    }
}
