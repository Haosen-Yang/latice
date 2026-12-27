package app.latice.reader;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.URI;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

/** Model completions and search requests. Never forward keys on redirects. */
public final class LaticeAi {
    private static final int LIMIT = 2 * 1024 * 1024;
    private final WebView web;
    private final ExecutorService pool = Executors.newFixedThreadPool(3);
    private final HashMap<Integer, Call> calls = new HashMap<>();
    private volatile boolean closed;

    LaticeAi(WebView web) { this.web = web; }

    private static URI https(String value) {
        URI uri = URI.create(value);
        if (!"https".equals(uri.getScheme()) || uri.getHost() == null || uri.getUserInfo() != null)
            throw new IllegalArgumentException();
        return uri;
    }

    @JavascriptInterface public boolean post(int id, String url, String auth, String body) {
        return submit(id, url, auth, body, false);
    }

    @JavascriptInterface public boolean postStream(int id, String url, String auth, String body) {
        return submit(id, url, auth, body, true);
    }

    private synchronized boolean submit(int id, String url, String auth, String body, boolean streaming) {
        if (closed || calls.size() >= 6 || calls.containsKey(id) || body == null || body.length() > LIMIT ||
                auth == null || auth.length() > 8192 || url == null || url.length() > 8192) return false;
        Call task = new Call();
        calls.put(id, task);
        pool.execute(() -> {
            int status = 0;
            String data;
            try {
                if (task.cancelled) return;
                HttpsURLConnection connection = (HttpsURLConnection) https(url).toURL().openConnection();
                task.connection = connection;
                if (task.cancelled) return;
                connection.setConnectTimeout(15000);
                connection.setReadTimeout(90000);
                connection.setInstanceFollowRedirects(false);
                connection.setUseCaches(false);
                connection.setRequestMethod("POST");
                connection.setDoOutput(true);
                connection.setRequestProperty("Accept", streaming ? "text/event-stream, application/json" : "application/json");
                connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                if (!auth.isEmpty()) connection.setRequestProperty("Authorization", auth);
                byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
                connection.setFixedLengthStreamingMode(bytes.length);
                try (OutputStream out = connection.getOutputStream()) { out.write(bytes); }
                int code = connection.getResponseCode();
                String type = connection.getContentType();
                if (code >= 300 && code < 400) data = "";
                else if (streaming && code >= 200 && code < 300 && type != null &&
                        type.toLowerCase(java.util.Locale.ROOT).contains("text/event-stream")) {
                    stream(id, task, connection.getInputStream());
                    data = "";
                }
                else data = read(code >= 400 ? connection.getErrorStream() : connection.getInputStream());
                status = code;
            } catch (SocketTimeoutException ex) {
                data = "连接超时，请稍后重试。";
            } catch (IOException | RuntimeException ex) {
                data = "无法连接服务，请检查网络和 HTTPS 接口地址。";
            } finally {
                if (task.connection != null) task.connection.disconnect();
                synchronized (LaticeAi.this) { calls.remove(id); }
            }
            if (closed || task.cancelled) return;
            String reply = "window.laticeAiReply?.(" + id + "," + status + "," +
                    JSONObject.quote(data).replace("\u2028","\\u2028").replace("\u2029","\\u2029") + ")";
            web.post(() -> { if (!closed) web.evaluateJavascript(reply, null); });
        });
        return true;
    }

    // InputStreamReader preserves UTF-8 characters split across packets. Batch
    // short deltas to avoid a Javascript bridge call per token. Android's UI
    // queue preserves their order relative to the terminal laticeAiReply.
    private void stream(int id, Call task, InputStream input) throws IOException {
        try (InputStreamReader reader = new InputStreamReader(input, StandardCharsets.UTF_8)) {
            StringBuilder batch = new StringBuilder();
            char[] chars = new char[4096];
            int count = 0, n;
            long last = 0;
            while (!closed && !task.cancelled && (n = reader.read(chars)) != -1) {
                count += n;
                if (count > LIMIT) throw new IOException();
                batch.append(chars, 0, n);
                long now = android.os.SystemClock.uptimeMillis();
                if (batch.length() < 8192 && now - last < 40) continue;
                if (Character.isHighSurrogate(batch.charAt(batch.length() - 1))) continue;
                dispatchChunk(id, task, batch.toString());
                batch.setLength(0);
                last = now;
            }
            if (batch.length() > 0) dispatchChunk(id, task, batch.toString());
        }
    }

    private void dispatchChunk(int id, Call task, String chunk) {
        if (closed || task.cancelled) return;
        String call = "window.laticeAiChunk?.(" + id + "," +
                JSONObject.quote(chunk).replace("\u2028","\\u2028").replace("\u2029","\\u2029") + ")";
        web.post(() -> { if (!closed && !task.cancelled) web.evaluateJavascript(call, null); });
    }

    private static String read(InputStream input) throws IOException {
        if (input == null) return "";
        try (InputStream in = input; ByteArrayOutputStream buffer = new ByteArrayOutputStream()) {
            byte[] bytes = new byte[8192];
            int n;
            while ((n = in.read(bytes)) != -1) {
                if (buffer.size() + n > LIMIT) throw new IOException();
                buffer.write(bytes, 0, n);
            }
            return buffer.toString("UTF-8");
        }
    }

    private static final class Call {
        volatile boolean cancelled;
        volatile HttpsURLConnection connection;
        void stop() {
            cancelled = true;
            HttpsURLConnection active = connection;
            // Some Android stacks block in disconnect. Never wait on the UI or JS thread.
            if (active != null) new Thread(active::disconnect, "latice-stop").start();
        }
    }

    @JavascriptInterface public synchronized void cancel(int id) {
        Call call = calls.get(id);
        if (call != null) call.stop();
    }

    @JavascriptInterface public void openSource(String value) {
        if (value == null || value.length() > 8192) return;
        final Uri target;
        try { target = Uri.parse(https(value).toASCIIString()); }
        catch (IllegalArgumentException ex) { return; }
        web.post(() -> {
            if (closed) return;
            try {
                web.getContext().startActivity(new Intent(Intent.ACTION_VIEW, target).addCategory(Intent.CATEGORY_BROWSABLE));
            } catch (ActivityNotFoundException | SecurityException ex) {
                Toast.makeText(web.getContext(), InterfaceLanguage.strings(web.getContext())
                        .getString(R.string.browser_required), Toast.LENGTH_SHORT).show();
            }
        });
    }

    synchronized void close() {
        closed = true;
        for (Call call : calls.values()) call.stop();
        pool.shutdownNow();
    }
}
