package app.latice.reader;

import android.app.Activity;
import android.content.res.ColorStateList;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Rect;
import android.graphics.drawable.RippleDrawable;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.PixelCopy;
import android.view.View;
import android.view.ViewGroup;
import android.view.animation.PathInterpolator;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

// RenderThread owns the movement. Only the tapped cover is copied, never
// a WebView-sized bitmap. No bitmap or pixel data leaves this view.
final class BookLift extends FrameLayout {
    final int ticket;
    private final View paper;
    private final ImageView cover;
    private boolean begun, ready, lifted, disposed, peeling, skipped, submitted;
    private final int duration;
    private final int viewportWidth, viewportHeight;
    private final int background;
    private final Runnable cancelOpening, closed;
    private LinearLayout waiting;
    private final Runnable release = this::remove;
    private final Runnable showWaiting = this::showWaiting;
    private final Runnable plain = () -> lift(null, 0, 0, 0, 0);

    BookLift(Activity activity, WebView web, FrameLayout host, int ticket, int color,
             double x, double y, double w, double h, int duration, Runnable cancelOpening, Runnable closed) {
        super(activity);
        this.ticket = ticket;
        this.cancelOpening = cancelOpening;
        this.closed = closed;
        this.duration = Math.max(158, Math.min(290, duration));
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        background = 0xff000000 | color;
        paper = new View(activity);
        paper.setBackgroundColor(background);
        paper.setAlpha(0);
        addView(paper, new LayoutParams(-1, -1));
        cover = new ImageView(activity);
        cover.setScaleType(ImageView.ScaleType.FIT_XY);
        cover.setCameraDistance(1450f * getResources().getDisplayMetrics().density);
        host.addView(this, new LayoutParams(-1, -1));
        // Fast opens never allocate or announce a loading indicator.
        postDelayed(showWaiting, 620);
        postDelayed(release, 2900);
        int width = viewportWidth = web.getWidth(), height = viewportHeight = web.getHeight();
        int left = (int)Math.round(x * width), top = (int)Math.round(y * height);
        int cw = (int)Math.round(w * width), ch = (int)Math.round(h * height);
        if (cw < 12 || ch < 12 || left < 0 || top < 0 ||
            left + (long)cw > width || top + (long)ch > height || !web.isAttachedToWindow()) {
            postOnAnimation(plain);
            return;
        }
        int[] loc = new int[2];
        web.getLocationInWindow(loc);
        Rect src = new Rect(loc[0]+left, loc[1]+top, loc[0]+left+cw, loc[1]+top+ch);
        float k = Math.min(1f, 920f / Math.max(cw, ch));
        Bitmap image = Bitmap.createBitmap(Math.max(1,Math.round(cw*k)), Math.max(1,Math.round(ch*k)), Bitmap.Config.ARGB_8888);
        postDelayed(plain, 64);
        try {
            PixelCopy.request(activity.getWindow(), src, image, status -> {
                if (status == PixelCopy.SUCCESS && !disposed && !begun) lift(image, left, top, cw, ch);
                else { image.recycle(); plain.run(); }
            }, new Handler(Looper.getMainLooper()));
        } catch (IllegalArgumentException e) {
            image.recycle();
            plain.run();
        }
    }

    private int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }

    private void showWaiting() {
        if (disposed || submitted || waiting != null) return;
        int ink = Color.luminance(background) > .22f ? 0xff202124 : 0xfff9f9fb;
        android.content.res.Resources strings = InterfaceLanguage.strings(getContext());
        waiting = new LinearLayout(getContext());
        waiting.setGravity(Gravity.CENTER);
        waiting.setBackgroundColor(background);
        ProgressBar spinner = new ProgressBar(getContext(), null, android.R.attr.progressBarStyleSmall);
        spinner.setIndeterminateTintList(ColorStateList.valueOf(ink));
        waiting.addView(spinner, dp(16), dp(16));
        TextView label = new TextView(getContext());
        label.setText(strings.getString(R.string.opening_book));
        label.setTextColor(ink);
        label.setTextSize(14);
        label.setPadding(dp(10), 0, dp(6), 0);
        label.setAccessibilityLiveRegion(ACCESSIBILITY_LIVE_REGION_POLITE);
        waiting.addView(label);
        Button cancel = new Button(getContext());
        cancel.setAllCaps(false);
        cancel.setText(strings.getString(R.string.cancel_opening));
        cancel.setTextColor(ink);
        cancel.setTextSize(15);
        cancel.setMinWidth(dp(56));
        cancel.setMinimumHeight(dp(48));
        cancel.setPadding(dp(12), 0, dp(12), 0);
        cancel.setBackground(new RippleDrawable(ColorStateList.valueOf((ink & 0xffffff) | 0x22000000), null, null));
        cancel.setOnClickListener(v -> {
            if (disposed || submitted) return;
            cancelOpening.run();
            remove();
        });
        waiting.addView(cancel);
        LayoutParams lp = new LayoutParams(-1, -2, Gravity.CENTER_HORIZONTAL | Gravity.BOTTOM);
        lp.bottomMargin = dp(16);
        addView(waiting, lp);
    }

    @Override public boolean onTouchEvent(MotionEvent event) {
        // Never forward a tap through the moving jacket to an invisible shelf
        // item or to the reader's page-turn zones. A tap skips just the motion.
        if (event.getActionMasked() == MotionEvent.ACTION_DOWN) {
            skipped = true;
            if (ready) postOnAnimation(release);
            else showWaiting();
        }
        return true;
    }

    void submitted() {
        submitted = true;
        removeCallbacks(showWaiting);
        if (waiting != null) waiting.setVisibility(GONE);
    }

    private void lift(Bitmap image, int left, int top, int w, int h) {
        if (begun || disposed) return;
        begun = true;
        removeCallbacks(plain);
        // Reveal only after the actual cover movement has landed. A wall
        // clock timeout used to start the peel one or two frames too early.
        if (image != null) {
            cover.setImageBitmap(image);
            LayoutParams lp = new LayoutParams(w, h);
            lp.leftMargin = left;
            lp.topMargin = top;
            lp.gravity = android.view.Gravity.TOP | android.view.Gravity.LEFT;
            cover.setPivotX(0);
            cover.setPivotY(h * .5f);
            addView(cover, 1, lp);
            // Read the final window bounds on the next frame, after layout.
            cover.postOnAnimation(() -> {
                if (disposed || peeling) return;
                int width = getWidth() > 0 ? getWidth() : viewportWidth;
                int height = getHeight() > 0 ? getHeight() : viewportHeight;
                float scale = Math.min(3.35f, Math.min(.85f * width / w, .74f * height / h));
                cover.animate().translationX((width - scale*w)*.5f - left)
                    .translationY((height-h)*.5f - top).scaleX(scale).scaleY(scale)
                    .setDuration(duration).setInterpolator(new PathInterpolator(.19f,.72f,.24f,1))
                    .withEndAction(this::land).start();
            });
            paper.animate().alpha(1f).setDuration(75).start();
        } else {
            paper.animate().alpha(1f).setDuration(66).withEndAction(this::land).start();
        }
    }

    private void land() {
        lifted = true;
        reveal();
    }

    void painted() {
        ready = true;
        if (skipped) { remove(); return; }
        reveal();
    }

    private void reveal() {
        if (!ready || !lifted || disposed || peeling) return;
        peeling = true;
        int turn = cover.getDrawable() == null ? 116 : Math.round(duration * .83f);
        if (cover.getDrawable() != null) {
            cover.animate().rotationY(-105f).alpha(0f).setDuration(turn)
                .setInterpolator(new PathInterpolator(.35f,.08f,.48f,1)).start();
        }
        paper.animate().alpha(0).setDuration(turn)
            .setInterpolator(new PathInterpolator(.38f,0,.27f,1)).withEndAction(release).start();
    }

    void remove() {
        if (disposed) return;
        disposed = true;
        removeCallbacks(release);
        removeCallbacks(showWaiting);
        removeCallbacks(plain);
        cover.animate().cancel();
        paper.animate().cancel();
        cover.setImageDrawable(null);
        if (getParent() instanceof ViewGroup) ((ViewGroup)getParent()).removeView(this);
        closed.run();
    }
}
