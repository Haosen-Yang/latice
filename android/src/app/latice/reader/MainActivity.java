package app.latice.reader;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.view.DisplayCutout;
import android.view.KeyEvent;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String ROOT = "https://" + HOST + "/index.html";
    private static final int OPEN = 11, SAVE = 12;
    private final Exporter files = new Exporter();
    private final IncomingDocuments incoming = new IncomingDocuments();
    private final HomeActions homeActions = new HomeActions();
    private final Runnable refreshActions = () -> homeActions.refresh(this);
    private final AtomicReference<String> pairing = new AtomicReference<>("");
    private final AtomicReference<String> readingBook = new AtomicReference<>("");
    private final AtomicReference<String> interrupted = new AtomicReference<>("");
    private long lastLoss = -1;
    private long boostUntil;
    private boolean requestingRate;
    private final Runnable returnToIdle = this::releaseRefresh;
    private LaticeDav dav;
    private LaticeAi ai;
    private WebView web;
    private FrameLayout root;
    private volatile LaunchCover launchCover;
    private BookLift lift;
    private boolean paused;
    private boolean limitedRam;
    private android.content.SharedPreferences visualPrefs;
    private String lastSystemLanguage;
    private LaticeVoice voice;
    private boolean volumeTurns;
    private boolean swipeTurns;
    private boolean immersiveReading;
    private final PageSwipe pageSwipe = new PageSwipe();
    private final AtomicReference<StylusButton> stylusButton = new AtomicReference<>();
    private int shelfColor;
    private volatile boolean systemDark;
    private int paperColor;
    private String lastCutout = "";
    private int held;
    private long lastRepeat;
    private ValueCallback<Uri[]> choosing;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        android.app.ActivityManager memory = (android.app.ActivityManager) getSystemService(ACTIVITY_SERVICE);
        limitedRam = memory.isLowRamDevice() || memory.getMemoryClass() <= 128;
        root = new FrameLayout(this);
        root.setOnApplyWindowInsetsListener(this::applyWindowInsets);
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 34) BackMotion.register(this);
        else if (Build.VERSION.SDK_INT >= 33) BackKey.register(this);
        visualPrefs = InterfaceLanguage.preferences(this);
        lastSystemLanguage = InterfaceLanguage.system().toLanguageTag();
        systemDark = isNight(getResources().getConfiguration());
        boolean dark = visualPrefs.getBoolean("automatic", true) ? systemDark : visualPrefs.getBoolean("dark", false);
        shelfColor = dark ? 0xff09090a : 0xffffffff;
        paintWindow();
        // Present the first native frame concurrently with navigation, before V8 starts.
        boolean motion = android.provider.Settings.Global.getFloat(getContentResolver(),
                android.provider.Settings.Global.ANIMATOR_DURATION_SCALE, 1f) != 0;
        Intent launch = getIntent();
        if (state == null && !homeActions.receive(launch) && !acceptPairing(launch))
            incoming.receive(this, launch, this::refreshIncoming);
        // Once queued, don't retain a second copy of the sender's text or
        // attachments for the lifetime of an open book.
        if (launch != null && (Intent.ACTION_SEND.equals(launch.getAction())
                || Intent.ACTION_SEND_MULTIPLE.equals(launch.getAction())))
            setIntent(new Intent(this, MainActivity.class).setAction(Intent.ACTION_MAIN));
        if (state == null && motion) {
            showLaunch(dark);
            // Submit the animated vector before WebView construction occupies the UI thread.
            root.postOnAnimation(() -> root.postOnAnimation(() -> root.post(this::startReader)));
        } else startReader();
    }

    private void startReader() {
        if (isFinishing() || isDestroyed() || web != null) return;
        web = new ReaderWebView(this);
        web.setBackgroundColor(shelfColor);
        root.addView(web, 0, new FrameLayout.LayoutParams(-1,-1));
        voice = new LaticeVoice(web);
        web.addJavascriptInterface(voice, "LaticeVoice");
        WebSettings prefs = web.getSettings();
        prefs.setJavaScriptEnabled(true);
        prefs.setDomStorageEnabled(true);
        prefs.setAllowFileAccess(false);
        prefs.setAllowContentAccess(false);
        prefs.setJavaScriptCanOpenWindowsAutomatically(false);
        prefs.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        prefs.setSupportMultipleWindows(false);
        web.setWebViewClient(new LibraryClient());
        web.setWebChromeClient(new Picker());
        web.addJavascriptInterface(files, "LaticeFiles");
        web.addJavascriptInterface(new ReadingControls(), "LaticeReading");
        dav = new LaticeDav(web);
        web.addJavascriptInterface(dav, "LaticeDav");
        ai = new LaticeAi(web);
        web.addJavascriptInterface(ai, "LaticeAi");
        web.loadUrl(ROOT);
        if (paused) web.onPause();
        final File cache = getCacheDir();
        new Thread(() -> {
            File[] stale = cache.listFiles();
            if (stale != null) for (File file : stale)
                if (file.getName().startsWith("latice-export-") && file.lastModified() < System.currentTimeMillis() - 86400000L)
                    file.delete();
        }, "latice-cache").start();
    }

    // Treat links as data. Only the bundled page may decide whether to pair.
    private boolean acceptPairing(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction()) ||
                (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return false;
        String link = intent.getDataString();
        if (link == null || link.length() > 4096 || !link.startsWith("latice://sync#") ||
                link.length() == "latice://sync#".length()) return false;
        pairing.set(link);
        return true;
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (homeActions.receive(intent)) {
            if (web != null) web.evaluateJavascript("window.dispatchEvent(new Event('latice-quick'))", null);
        } else if (acceptPairing(intent)) {
            if (web != null) web.evaluateJavascript("window.dispatchEvent(new Event('latice-pair'))", null);
        } else if (incoming.receive(this, intent, this::refreshIncoming)) refreshIncoming();
    }

    private void refreshIncoming() {
        runOnUiThread(() -> {
            if (web != null && !isFinishing() && !isDestroyed())
                web.evaluateJavascript("window.dispatchEvent(new Event('latice-incoming'))", null);
        });
    }

    private static String type(String name) {
        String ext = name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        switch (ext) {
            case "html": return "text/html";
            case "css": return "text/css";
            case "mjs": case "js": return "text/javascript";
            case "json": return "application/json";
            case "webmanifest": return "application/manifest+json";
            case "wasm": return "application/wasm";
            case "png": case "webp": case "gif": case "avif": return "image/" + ext;
            case "jpg": case "jpeg": return "image/jpeg";
            case "svg": return "image/svg+xml";
            case "otf": case "ttf": case "woff": case "woff2": return "font/" + ext;
            case "txt": return "text/plain";
            case "md": case "markdown": return "text/markdown";
            case "pdf": return "application/pdf";
            case "docx": return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
            case "epub": return "application/epub+zip";
            default: return "application/octet-stream";
        }
    }

    private static WebResourceResponse missing() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
    }

    private final class LibraryClient extends WebViewClient {
        @Override public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
            if (view != web) return true;
            // A renderer can be killed separately while the app is in the background.
            // Keep only the book identifier. Never automatically reopen the offending file.
            interrupted.set(readingBook.getAndSet(""));
            held = 0;
            volumeTurns = false;
            swipeTurns = false;
            immersiveReading = false;
            pageSwipe.reset();
            stylusButton.set(null);
            choosing = null;
            lastCutout = "";
            // Detaching the launch layer calls its completion listener
            // synchronously. Never send it to a renderer we have lost.
            web = null;
            stopLift();
            dismissLaunch(false);
            stopRefresh();
            files.cancel();
            ai.close();
            dav.close();
            voice.close();
            root.removeView(view);
            view.destroy();
            if (isFinishing() || isDestroyed()) return true;
            root.setPadding(0, 0, 0, 0);
            WindowManager.LayoutParams attrs = getWindow().getAttributes();
            attrs.screenBrightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE;
            getWindow().setAttributes(attrs);
            applyReaderBars();
            long now = android.os.SystemClock.uptimeMillis();
            boolean repeated = lastLoss >= 0 && now - lastLoss < 45000;
            lastLoss = now;
            if (!repeated) root.post(MainActivity.this::startReader);
            else {
                // A broken runtime or low-memory condition must not cause a restart loop.
                android.widget.Button retry = new android.widget.Button(MainActivity.this);
                retry.setText(InterfaceLanguage.strings(MainActivity.this).getString(R.string.reload_library));
                retry.setOnClickListener(v -> { root.removeView(v); startReader(); });
                root.addView(retry, new FrameLayout.LayoutParams(-2, -2, android.view.Gravity.CENTER));
            }
            return true;
        }

        @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
            // Keep the bridge exclusively on the bundled page.
            return !ROOT.equals(url);
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (!"https".equals(uri.getScheme())) return missing();
            if (!HOST.equals(uri.getAuthority())) return request.isForMainFrame() ? missing() : null;
            String path = uri.getPath();
            if (!"GET".equals(request.getMethod()) || path == null || !path.startsWith("/") ||
                    path.contains("..") || path.contains("\\") || path.contains("//") || path.indexOf(0) >= 0 ||
                    (request.isForMainFrame() && !"/index.html".equals(path))) return missing();
            String mime = type(path);
            Map<String,String> headers = new HashMap<>();
            headers.put("X-Content-Type-Options", "nosniff");
            headers.put("Cache-Control", path.startsWith("/assets/") && !mime.equals("text/html")
                    && path.matches("/assets/[^/]+-[A-Za-z0-9_-]{8}\\.[a-z0-9]+")
                    ? "private, max-age=31536000, immutable" : "no-store");
            if (mime.equals("text/html")) {
                headers.put("Content-Security-Policy", "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; " +
                    "worker-src 'self' blob:; font-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; " +
                    "img-src 'self' blob: data:; connect-src 'self' https: blob: data:; " +
                    "frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'");
            }
            try {
                return new WebResourceResponse(mime, mime.startsWith("text/") ? "UTF-8" : null,
                        200, "OK", headers, getAssets().open("www" + path));
            } catch (IOException e) { return missing(); }
        }
    }

    private final class Picker extends WebChromeClient {
        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                                   FileChooserParams params) {
            if (view != web || isFinishing() || isDestroyed()) {
                callback.onReceiveValue(null);
                return true;
            }
            // Only the confirmation button's dedicated input can retrieve a
            // pending grant. A photo or backup picker is always independent.
            String[] accept = params.getAcceptTypes();
            if (accept.length == 1 && accept[0] != null && accept[0].startsWith(IncomingDocuments.PICK)) {
                callback.onReceiveValue(incoming.select(accept[0]));
                return true;
            }
            if (choosing != null) choosing.onReceiveValue(null);
            choosing = callback;
            boolean image = accept.length > 0;
            for (String item : accept) {
                if (item == null || !item.startsWith("image/")) image = false;
            }
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(image ? "image/*" : "*/*")
                    .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
            try {
                startActivityForResult(intent, OPEN);
            } catch (ActivityNotFoundException e) {
                choosing = null;
                callback.onReceiveValue(null);
                toast(R.string.file_open_unavailable);
            }
            return true;
        }
    }

    private static boolean document(Uri uri) {
        return uri != null && "content".equals(uri.getScheme());
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        if (request == OPEN && choosing != null) {
            ArrayList<Uri> list = new ArrayList<>();
            ClipData clip = result == RESULT_OK && data != null ? data.getClipData() : null;
            if (clip != null) {
                for (int i = 0; i < clip.getItemCount(); i++) {
                    Uri item = clip.getItemAt(i).getUri();
                    if (document(item)) list.add(item);
                }
            } else if (document(uri)) list.add(uri);
            ValueCallback<Uri[]> reply = choosing;
            choosing = null;
            reply.onReceiveValue(list.isEmpty() ? null : list.toArray(new Uri[0]));
        }
        if (request == SAVE) files.writeTo(document(uri) ? uri : null);
    }

    private void toast(int message) {
        runOnUiThread(() -> Toast.makeText(getApplicationContext(),
                InterfaceLanguage.strings(this).getString(message), Toast.LENGTH_SHORT).show());
    }

    // Only a user-selected document can receive a copy. JavaScript has no access to local paths.
    public final class Exporter {
        private File file;
        private FileOutputStream stream;
        private int remaining;
        private String title;

        @JavascriptInterface public synchronized boolean begin(String name, int bytes) {
            if (file != null || name == null || name.isEmpty() || name.length() > 255 ||
                name.contains("/") || name.contains("\\") || name.indexOf(0) >= 0 ||
                bytes < 0 || bytes > 536870912) return false;
            try {
                file = File.createTempFile("latice-export-", ".tmp", getCacheDir());
                stream = new FileOutputStream(file);
                remaining = bytes;
                title = name;
                return true;
            } catch (IOException e) {
                cancel();
                return false;
            }
        }

        @JavascriptInterface public synchronized boolean append(String base64) {
            if (stream == null || base64 == null || base64.length() > 262144) return false;
            try {
                byte[] bytes = Base64.decode(base64, Base64.NO_WRAP);
                if (bytes.length > remaining) return false;
                stream.write(bytes);
                remaining -= bytes.length;
                return true;
            } catch (IOException | IllegalArgumentException e) { return false; }
        }

        @JavascriptInterface public synchronized boolean finish() {
            if (stream == null || remaining != 0) return false;
            try { stream.close(); } catch (IOException e) { return false; }
            stream = null;
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(type(title)).putExtra(Intent.EXTRA_TITLE, title);
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed()) { cancel(); return; }
                try { startActivityForResult(intent, SAVE); }
                catch (ActivityNotFoundException e) {
                    cancel();
                    toast(R.string.file_save_unavailable);
                }
            });
            return true;
        }

        @JavascriptInterface public synchronized void cancel() {
            if (stream != null) try { stream.close(); } catch (IOException ignored) {}
            if (file != null) file.delete();
            stream = null;
            file = null;
        }

        synchronized void writeTo(Uri destination) {
            if (file == null) return;
            if (destination == null) { cancel(); return; }
            final File source = file;
            file = null;
            new Thread(() -> {
                try (FileInputStream input = new FileInputStream(source);
                     OutputStream output = getContentResolver().openOutputStream(destination, "wt")) {
                    if (output == null) throw new IOException();
                    byte[] buffer = new byte[65536];
                    for (int count; (count = input.read(buffer)) != -1; ) output.write(buffer, 0, count);
                    output.flush();
                } catch (IOException | SecurityException e) {
                    toast(R.string.file_save_failed);
                    return;
                } finally { source.delete(); }
                toast(R.string.file_saved);
            }, "latice-export").start();
        }
    }

    // Keep the WebView (including a custom paper image) under the camera.
    // Only text and controls need the safe rectangle, not the page background.
    private WindowInsets applyWindowInsets(View view, WindowInsets insets) {
        if (!immersiveReading) {
            if (Build.VERSION.SDK_INT < 35) return view.onApplyWindowInsets(insets);
            android.graphics.Insets safe = insets.getInsets(WindowInsets.Type.systemBars()
                    | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
            return WindowInsets.CONSUMED;
        }
        int keyboard = Build.VERSION.SDK_INT >= 30 ? insets.getInsets(WindowInsets.Type.ime()).bottom
                : insets.getSystemWindowInsetBottom();
        view.setPadding(0, 0, 0, keyboard);
        if (Build.VERSION.SDK_INT >= 28) {
            DisplayCutout cutout = insets.getDisplayCutout();
            if (cutout == null && view.getRootWindowInsets() != null)
                cutout = view.getRootWindowInsets().getDisplayCutout();
            String edges = cutout == null ? "0,0,0,0" : cutout.getSafeInsetTop() + ","
                    + cutout.getSafeInsetRight() + "," + cutout.getSafeInsetBottom() + ","
                    + cutout.getSafeInsetLeft();
            if (!edges.equals(lastCutout)) {
                lastCutout = edges;
                web.evaluateJavascript("window.laticeCutout?.(" + edges + ")", null);
            }
            if (Build.VERSION.SDK_INT >= 30) return WindowInsets.CONSUMED;
            return insets.consumeDisplayCutout().consumeSystemWindowInsets();
        }
        return insets.consumeSystemWindowInsets();
    }

    private void paintWindow() {
        int color = immersiveReading ? paperColor : shelfColor;
        root.setBackgroundColor(color);
        if (!immersiveReading && web != null) web.setBackgroundColor(color);
        Window window = getWindow();
        window.setStatusBarColor(immersiveReading ? 0 : color);
        window.setNavigationBarColor(immersiveReading ? 0 : color);
        int luma = ((color >> 16) & 255) * 299 + ((color >> 8) & 255) * 587 + (color & 255) * 114;
        boolean light = luma > 155000;
        if (Build.VERSION.SDK_INT >= 30) {
            int flags = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            WindowInsetsController controller = window.getInsetsController();
            if (controller != null) controller.setSystemBarsAppearance(light ? flags : 0, flags);
        } else {
            View decor = window.getDecorView();
            int flags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            int appearance = decor.getSystemUiVisibility() & ~flags;
            decor.setSystemUiVisibility(light ? appearance | flags : appearance);
        }
    }

    private void applyReaderBars() {
        Window window = getWindow();
        // Restore the shelf behind the cutout before revealing system bars.
        // The WebView's separate theme callback may arrive one frame later.
        paintWindow();
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams layout = window.getAttributes();
            int mode = !immersiveReading ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT
                    : Build.VERSION.SDK_INT >= 35 ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                    : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            if (layout.layoutInDisplayCutoutMode != mode) {
                layout.layoutInDisplayCutoutMode = mode;
                window.setAttributes(layout);
            }
        }
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(!immersiveReading && Build.VERSION.SDK_INT < 35);
            WindowInsetsController bars = window.getInsetsController();
            if (bars != null) {
                bars.setSystemBarsBehavior(immersiveReading
                        ? WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                        : WindowInsetsController.BEHAVIOR_DEFAULT);
                if (immersiveReading) bars.hide(WindowInsets.Type.systemBars());
                else bars.show(WindowInsets.Type.systemBars());
            }
        } else {
            View decor = window.getDecorView();
            int mask = View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
            int before = decor.getSystemUiVisibility();
            int after = immersiveReading ? before | mask : before & ~mask;
            if (after != before) decor.setSystemUiVisibility(after);
        }
        root.requestApplyInsets();
    }

    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused && immersiveReading) applyReaderBars();
    }

    private void stopLift() {
        if (lift == null) return;
        lift.remove();
        lift = null;
    }

    public final class ReadingControls {
        private final WebView owner = web;
        @JavascriptInterface public String takeHomeAction() {
            if (owner != web) return "";
            String action = homeActions.consume();
            // A shortcut can be the first interaction after launch. In touch
            // mode Android may not yet have given the WebView input focus.
            if ("note".equals(action)) owner.post(() -> {
                if (owner == web && !owner.hasFocus()) owner.requestFocus();
            });
            return action;
        }
        @JavascriptInterface public void homeActionUnavailable(boolean empty) {
            if (owner == web) toast(empty ? R.string.quick_empty : R.string.quick_busy);
        }
        @JavascriptInterface public void noteInputReady() {
            // Programmatic DOM focus on a cold WebView can create the input
            // connection without showing the IME. Respect physical keyboards.
            owner.postOnAnimation(() -> {
                if (owner != web || paused || isFinishing() || !owner.hasWindowFocus()) return;
                if (!owner.hasFocus()) owner.requestFocus();
                android.view.inputmethod.InputMethodManager ime =
                        getSystemService(android.view.inputmethod.InputMethodManager.class);
                if (ime != null) ime.showSoftInput(owner, android.view.inputmethod.InputMethodManager.SHOW_IMPLICIT);
            });
        }
        @JavascriptInterface public String incomingDocuments() {
            return owner == web ? incoming.peek() : "";
        }
        @JavascriptInterface public void finishIncoming(int ticket) {
            if (owner == web) incoming.finish(ticket);
        }
        @JavascriptInterface public void excerptActions(boolean visible) {
            runOnUiThread(() -> {
                if (owner == web && !isDestroyed()) ((ReaderWebView) owner).excerptActions(visible);
            });
        }
        @JavascriptInterface public void shareText(String selection) {
            if (owner != web || selection == null || selection.isEmpty()) return;
            if (selection.length() > IncomingDocuments.TEXT_LIMIT) {
                toast(R.string.share_too_long);
                return;
            }
            runOnUiThread(() -> {
                if (owner != web || isFinishing() || isDestroyed() || !owner.hasWindowFocus()) return;
                Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain")
                        .putExtra(Intent.EXTRA_TEXT, selection);
                try {
                    startActivity(Intent.createChooser(send, null));
                } catch (android.content.ActivityNotFoundException | SecurityException unavailable) {
                    toast(R.string.share_unavailable);
                }
            });
        }
        @JavascriptInterface public String retryLabel() {
            return InterfaceLanguage.strings(MainActivity.this).getString(R.string.reload_library);
        }
        @JavascriptInterface public String systemLanguage() {
            return InterfaceLanguage.system().toLanguageTag();
        }
        @JavascriptInterface public String language() {
            return InterfaceLanguage.choice(visualPrefs);
        }
        @JavascriptInterface public boolean setLanguage(String tag) {
            if (owner != web || !InterfaceLanguage.select(visualPrefs, tag)) return false;
            root.post(refreshActions);
            return true;
        }
        @JavascriptInterface public String runtimeInfo() {
            android.content.pm.PackageInfo provider = WebView.getCurrentWebViewPackage();
            return "Android API " + Build.VERSION.SDK_INT + " · WebView " +
                (provider != null ? provider.versionName : "—");
        }
        @JavascriptInterface public void showDownloads() {
            runOnUiThread(() -> {
                if (owner != web || paused || isDestroyed()) return;
                try {
                    startActivity(new Intent(android.app.DownloadManager.ACTION_VIEW_DOWNLOADS));
                } catch (ActivityNotFoundException | SecurityException ignored) {
                    toast(R.string.find_installation_file);
                }
            });
        }
        @JavascriptInterface public void openedBook(String id) {
            if (id != null && id.length() < 1024) readingBook.set(id);
        }
        @JavascriptInterface public String takeInterruptedBook() {
            return interrupted.getAndSet("");
        }
        @JavascriptInterface public boolean lowMemory() { return limitedRam; }

        @JavascriptInterface public long freeSpace() {
            return getFilesDir().getUsableSpace();
        }
        @JavascriptInterface public void beginBook(int ticket, int rgb, double x, double y, double w, double h, int ms) {
            runOnUiThread(() -> {
                if (web != owner || paused || isDestroyed() || isFinishing() || !web.isAttachedToWindow()) return;
                stopLift();
                if (!android.animation.ValueAnimator.areAnimatorsEnabled()) return;
                pageSwipe.reset();
                stylusButton.set(null);
                requestSmoothMotion(true);
                lift = new BookLift(MainActivity.this, web, root, ticket, rgb, x, y, limitedRam ? 0 : w, h, ms,
                    () -> {
                        if (owner == web && !isDestroyed())
                            owner.evaluateJavascript("document.dispatchEvent(new CustomEvent('latice-cancel-book',{detail:"
                                    + ticket + "}))", null);
                    },
                    () -> { if (lift != null && lift.ticket == ticket) lift = null; });
            });
        }
        @JavascriptInterface public void finishBook(int ticket, boolean paint) {
            runOnUiThread(() -> {
                if (owner != web || lift == null || lift.ticket != ticket || isDestroyed()) return;
                if (!paint || paused || isFinishing()) { stopLift(); return; }
                BookLift current = lift;
                current.submitted();
                web.postVisualStateCallback(ticket, new WebView.VisualStateCallback() {
                    @Override public void onComplete(long requestId) {
                        if (lift == current) current.painted();
                    }
                });
            });
        }
        @JavascriptInterface public double pageVelocity(double dx, double elapsed, double width, double fallback) {
            return owner == web ? pageSwipe.consume(dx, elapsed, width, fallback) : fallback;
        }
        @JavascriptInterface public int stylusButton(double x, double y, double when) {
            if (owner != web) return 0;
            StylusButton button = stylusButton.getAndSet(null);
            return button == null ? 0 : button.match(x, y, when);
        }
        @JavascriptInterface public void fullscreen(boolean enabled) {
            runOnUiThread(() -> {
                if (owner != web || isFinishing() || isDestroyed()) return;
                if (enabled && !immersiveReading) paperColor = shelfColor;
                if (!enabled) {
                    pageSwipe.reset();
                    stylusButton.set(null);
                    stopRefresh();
                }
                immersiveReading = enabled;
                lastCutout = "";
                if (!enabled) root.setPadding(0, 0, 0, 0);
                applyReaderBars();
            });
        }
        // Keep the first animation independent of the WebView renderer. Only
        // the initial navigation can create this overlay, never a document.
        @JavascriptInterface public boolean beginIntro(boolean dark) {
            return launchCover != null;
        }
        @JavascriptInterface public boolean systemDark() {
            return MainActivity.this.systemDark;
        }
        @JavascriptInterface public void rememberAppearance(boolean dark, boolean automatic) {
            visualPrefs.edit().putBoolean("dark",dark).putBoolean("automatic",automatic).apply();
        }
        @JavascriptInterface public void tick() {
            runOnUiThread(() -> {
                if (owner == web && web.hasWindowFocus()) web.performHapticFeedback(android.view.HapticFeedbackConstants.VIRTUAL_KEY);
            });
        }
        @JavascriptInterface public boolean endIntro(boolean animate) {
            LaunchCover cover = launchCover;
            if (cover == null) return false;
            runOnUiThread(() -> {
                if (owner != web || launchCover != cover || isFinishing() || isDestroyed()) return;
                if (!animate) { dismissLaunch(false); return; }
                cover.shelfCommitted();
                // The shelf's DOM has committed. Let the WebView finish the
                // corresponding draw before revealing the live controls.
                web.postVisualStateCallback(1, new WebView.VisualStateCallback() {
                    @Override public void onComplete(long requestId) {
                        if (owner == web && launchCover == cover) cover.dismiss(true);
                    }
                });
            });
            return true;
        }


        @JavascriptInterface public String takePairingLink() {
            return pairing.getAndSet("");
        }
        @JavascriptInterface public void tint(int rgb) {
            runOnUiThread(() -> {
                if (owner != web || isFinishing() || isDestroyed()) return;
                if (immersiveReading) paperColor = 0xff000000 | rgb;
                else shelfColor = 0xff000000 | rgb;
                paintWindow();
            });
        }
        @JavascriptInterface public void apply(boolean keys, boolean awake, int brightness, boolean swipe) {
            runOnUiThread(() -> {
                if (owner != web || isFinishing() || isDestroyed()) return;
                volumeTurns = keys;
                swipeTurns = swipe;
                if (!swipe) pageSwipe.reset();
                web.setKeepScreenOn(awake);
                WindowManager.LayoutParams layout = getWindow().getAttributes();
                float level = brightness < 0 ? -1f : Math.max(0.03f, Math.min(1f, brightness / 100f));
                if (layout.screenBrightness != level) {
                    layout.screenBrightness = level;
                    getWindow().setAttributes(layout);
                }
            });
        }
    }

    @Override public boolean dispatchKeyEvent(KeyEvent event) {
        int code = event.getKeyCode();
        if (code != KeyEvent.KEYCODE_VOLUME_UP && code != KeyEvent.KEYCODE_VOLUME_DOWN)
            return super.dispatchKeyEvent(event);
        int key = code == KeyEvent.KEYCODE_VOLUME_UP ? 1 : 2;
        if (event.getAction() == KeyEvent.ACTION_UP && (held & key) != 0) {
            held &= ~key;
            return true;
        }
        if (event.getAction() == KeyEvent.ACTION_DOWN && hasWindowFocus()) {
            if (event.getRepeatCount() == 0) {
                held &= ~key;
                if (volumeTurns) held |= key;
            }
            if ((held & key) != 0) {
                if (volumeTurns && (event.getRepeatCount() == 0 || event.getEventTime() - lastRepeat >= 235)) {
                    lastRepeat = event.getEventTime();
                    requestSmoothMotion();
                    web.evaluateJavascript("window.laticeVolume?.(" + (key == 1 ? -1 : 1) + ")", null);
                }
                return true;
            }
        }
        return super.dispatchKeyEvent(event);
    }

    // Keep API-specific callbacks out of the class loaded on older WebViews.
    private static final class BackKey {
        static void register(MainActivity activity) {
            activity.getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, activity::onBackPressed);
        }
    }

    private static final class BackMotion implements android.window.OnBackAnimationCallback {
        private final MainActivity activity;
        private WebView start;
        private float offset, distance;

        private BackMotion(MainActivity activity) { this.activity = activity; }

        static void register(MainActivity activity) {
            activity.getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, new BackMotion(activity));
        }

        @Override public void onBackStarted(android.window.BackEvent event) {
            start = null;
            WebView view = activity.web;
            if (view == null || activity.paused || activity.launchCover != null ||
                    !android.animation.ValueAnimator.areAnimatorsEnabled()) return;
            activity.stopLift();
            activity.requestSmoothMotion();
            start = view;
            view.animate().cancel();
            offset = view.getTranslationX();
            distance = Math.min(view.getWidth() * .072f, 32f * view.getResources().getDisplayMetrics().density)
                    * (event.getSwipeEdge() == android.window.BackEvent.EDGE_LEFT ? 1 : -1);
        }

        @Override public void onBackProgressed(android.window.BackEvent event) {
            // One compositor translation. Never snapshot or scale the glyphs.
            if (start != null && start == activity.web && !activity.paused) {
                float t = Math.min(1f, Math.max(0f, event.getProgress()));
                start.setTranslationX(Math.round(offset + (distance - offset) * (2f - t) * t));
            }
        }

        @Override public void onBackCancelled() {
            if (start != null && start == activity.web)
                start.animate().translationX(0f).setDuration(162)
                        .setInterpolator(new android.view.animation.DecelerateInterpolator(1.65f)).start();
            start = null;
        }

        @Override public void onBackInvoked() {
            start = null;
            activity.onBackPressed();
        }
    }

    private void resetBackMotion() {
        if (web != null && web.getTranslationX() != 0f) {
            web.animate().cancel();
            web.setTranslationX(0f);
        }
    }

    @Override public void onBackPressed() {
        stopLift();
        if (web != null && web.getTranslationX() != 0f)
            web.animate().translationX(0f).setDuration(105)
                    .setInterpolator(new android.view.animation.DecelerateInterpolator(1.6f)).start();
        if (web == null) { moveTaskToBack(true); return; }
        web.evaluateJavascript("!!(window.laticeSystemBack && window.laticeSystemBack())", handled -> {
            if (!"true".equals(handled)) moveTaskToBack(true);
        });
    }

    private void showLaunch(boolean dark) {
        if (launchCover != null || isFinishing() || isDestroyed()) return;
        launchCover = new LaunchCover(this, dark, () -> {
            if (web != null && !isFinishing() && !isDestroyed()) web.reload();
        }, () -> {
            launchCover = null;
            if (web != null && !isFinishing() && !isDestroyed()) {
                web.evaluateJavascript("document.dispatchEvent(new Event('latice-intro-finished'))", null);
            }
        });
        root.addView(launchCover, new FrameLayout.LayoutParams(-1, -1));
    }

    // Prefer a seamless mode only during active reading gestures. Leave the
    // panel's idle rate, resolution and power policy under system control.
    private void requestSmoothMotion() { requestSmoothMotion(false); }

    private void requestSmoothMotion(boolean activeInteraction) {
        if (Build.VERSION.SDK_INT < 31 || paused || (!immersiveReading && !activeInteraction) || limitedRam) return;
        boostUntil = android.os.SystemClock.uptimeMillis() + 1250;
        if (requestingRate) return;
        android.view.Display display = root.getDisplay();
        if (display == null) return;
        android.view.Display.Mode current = display.getMode();
        float preferred = current.getRefreshRate();
        for (float rate : current.getAlternativeRefreshRates())
            if (rate > preferred && rate <= 120.1f) preferred = rate;
        if (preferred <= current.getRefreshRate() + 1) return;
        android.os.PowerManager power = (android.os.PowerManager)getSystemService(POWER_SERVICE);
        if (power.isPowerSaveMode() || power.getCurrentThermalStatus() >= android.os.PowerManager.THERMAL_STATUS_MODERATE) return;
        WindowManager.LayoutParams attrs = getWindow().getAttributes();
        if (attrs.preferredDisplayModeId != 0 || attrs.preferredRefreshRate != 0) return;
        attrs.preferredRefreshRate = preferred;
        getWindow().setAttributes(attrs);
        requestingRate = true;
        root.postDelayed(returnToIdle, 1250);
    }

    private void releaseRefresh() {
        long remaining = boostUntil - android.os.SystemClock.uptimeMillis();
        if (remaining > 0 && requestingRate) root.postDelayed(returnToIdle, remaining);
        else stopRefresh();
    }

    private void stopRefresh() {
        if (!requestingRate) return;
        root.removeCallbacks(returnToIdle);
        requestingRate = false;
        WindowManager.LayoutParams attrs = getWindow().getAttributes();
        attrs.preferredRefreshRate = 0;
        getWindow().setAttributes(attrs);
    }

    @Override public boolean dispatchTouchEvent(android.view.MotionEvent event) {
        // Let the topmost native view own the entire down, including its
        // Cancel/Retry buttons. Removing it here would tap the book below.
        if (lift != null || launchCover != null) return super.dispatchTouchEvent(event);
        if (swipeTurns && immersiveReading && !paused && web != null) pageSwipe.observe(event, web);
        int action = event.getActionMasked();
        if (action == android.view.MotionEvent.ACTION_DOWN || action == android.view.MotionEvent.ACTION_POINTER_DOWN) {
            int tool = event.getToolType(event.getActionIndex());
            boolean pen = tool == android.view.MotionEvent.TOOL_TYPE_STYLUS ||
                    tool == android.view.MotionEvent.TOOL_TYPE_ERASER;
            requestSmoothMotion(pen);
            // A palm may already be touching the screen when the nib arrives.
            if (pen && web != null) {
                if (!paused) stylusButton.set(StylusButton.capture(event, web));
                web.requestUnbufferedDispatch(event);
            }
        } else if (action == android.view.MotionEvent.ACTION_CANCEL) {
            stylusButton.set(null);
        } else if (requestingRate && action == android.view.MotionEvent.ACTION_MOVE) {
            boostUntil = android.os.SystemClock.uptimeMillis() + 1250;
        }
        return super.dispatchTouchEvent(event);
    }

    private void dismissLaunch(boolean animate) {
        if (launchCover == null) return;
        launchCover.dismiss(animate);
    }

    @Override public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (web != null && !isDestroyed() && (level == TRIM_MEMORY_RUNNING_LOW ||
                level == TRIM_MEMORY_RUNNING_CRITICAL || level >= TRIM_MEMORY_BACKGROUND)) {
            web.evaluateJavascript("window.dispatchEvent(new Event('latice-memory-pressure'))", null);
        }
    }

    @Override protected void onPause() {
        paused = true;
        pageSwipe.reset();
        stylusButton.set(null);
        resetBackMotion();
        stopRefresh();
        stopLift();
        dismissLaunch(false);
        if (web != null) web.onPause();
        super.onPause();
    }

    private void checkSystemLanguage() {
        if (paused || web == null || isDestroyed()) return;
        String current = InterfaceLanguage.system().toLanguageTag();
        if (current.equals(lastSystemLanguage)) return;
        lastSystemLanguage = current;
        root.post(refreshActions);
        web.evaluateJavascript("window.dispatchEvent(new Event('languagechange'))", null);
    }

    private static boolean isNight(Configuration config) {
        return (config.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }

    @Override public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        boolean night = isNight(config);
        if (night != systemDark) {
            systemDark = night;
            if (web != null) web.evaluateJavascript("window.dispatchEvent(new Event('latice-color-scheme'))", null);
        }
        pageSwipe.reset();
        checkSystemLanguage();
    }

    @Override protected void onResume() {
        super.onResume();
        paused = false;
        if (web != null) web.onResume();
        checkSystemLanguage();
        root.removeCallbacks(refreshActions);
        root.postDelayed(refreshActions, 1800);
    }

    @Override protected void onDestroy() {
        root.removeCallbacks(refreshActions);
        homeActions.close();
        incoming.close();
        pageSwipe.reset();
        stopRefresh();
        if (choosing != null) choosing.onReceiveValue(null);
        files.cancel();
        stopLift();
        dismissLaunch(false);
        if (web == null) { super.onDestroy(); return; }
        web.removeJavascriptInterface("LaticeFiles");
        web.removeJavascriptInterface("LaticeReading");
        web.removeJavascriptInterface("LaticeDav");
        web.removeJavascriptInterface("LaticeAi");
        ai.close();
        web.removeJavascriptInterface("LaticeVoice");
        voice.close();
        dav.close();
        root.removeView(web);
        web.destroy();
        web = null;
        super.onDestroy();
    }
}
