package app.latice.reader;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpRetryException;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.ProviderException;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLException;
import org.json.JSONException;
import org.json.JSONObject;

/** Only progress and the explicitly selected backup objects for an authenticated space. */
public final class LaticeDav {
    private static final int LIMIT = 2 * 1024 * 1024;
    private static final String DEFAULT_ROOT = "https://dav.jianguoyun.com/dav/";
    private static final String KEYSTORE = "AndroidKeyStore";
    private static final String ALIAS = "latice.dav.v1";
    private final WebView web;
    private final SharedPreferences credentials;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private volatile boolean closed;
    private final Context context;
    private static final String QUEUE = "conditional-progress";
    private static final String DELIVERY = "last-delivery";
    private static final String RETRY = "pending-retry";
    private static final ExecutorService staging = Executors.newSingleThreadExecutor();
    private static final Object queueLock = new Object();
    private static volatile long generation;

    LaticeDav(WebView web) {
        this(web.getContext(), web);
        // Jobs may be lost across a reboot. Stage an existing conditional
        // request again, without retaining passwords in JobScheduler extras.
        staging.execute(() -> {
            if (credentials.contains(QUEUE)) DavProgressJob.schedule(context);
        });
    }

    private LaticeDav(Context context, WebView web) {
        this.web = web;
        this.context = context.getApplicationContext();
        credentials = context.getSharedPreferences("dav-credentials", Context.MODE_PRIVATE);
    }

    // Queue only already-serialized progress, never credentials, arbitrary
    // URLs, backup objects or an unconditional write. Authentication still
    // requires a previously accepted and stored space in run().
    private static boolean conditional(JSONObject q) {
        String tag = q.optString("etag");
        return "put".equals(q.optString("action")) && !q.has("password") && !q.has("backup")
            && q.has("body") && tag.length() >= 2 && tag.length() <= 1024 && tag.startsWith("\"")
            && tag.endsWith("\"") && tag.indexOf('\n') < 0 && tag.indexOf('\r') < 0;
    }

    @JavascriptInterface public void stageProgress(String raw) {
        if (closed || raw == null || raw.length() > LIMIT * 2 + 16384) return;
        final long number;
        synchronized (queueLock) { number = ++generation; }
        staging.execute(() -> {
            if (number != generation) return;
            try {
                if (raw.isEmpty()) {
                    if (credentials.contains(QUEUE)) {
                        credentials.edit().remove(QUEUE).remove(RETRY).commit();
                        DavProgressJob.cancel(context);
                    }
                    return;
                }
                if (!conditional(new JSONObject(raw))) return;
                save(QUEUE, raw);
                credentials.edit().remove(RETRY).apply();
                if (number == generation) DavProgressJob.schedule(context);
            } catch (Exception unavailable) {
                // Foreground sync retains the dirty position for the next launch.
            }
        });
    }

    @JavascriptInterface public String progressState() {
        if (!credentials.contains(QUEUE)) return "idle";
        return credentials.getBoolean(RETRY, false) ? "retry" : "pending";
    }

    @JavascriptInterface public String lastDelivery() {
        String result = credentials.getString(DELIVERY, "");
        if (!result.isEmpty()) credentials.edit().remove(DELIVERY).apply();
        return result;
    }

    private boolean retry(long attempt) {
        synchronized (queueLock) {
            if (attempt == generation && credentials.contains(QUEUE))
                credentials.edit().putBoolean(RETRY, true).apply();
        }
        return true;
    }

    static boolean deliver(Context context) {
        LaticeDav dav = new LaticeDav(context, null);
        final long attempt = generation;
        String outcome = "retry";
        try {
            String raw = dav.load(QUEUE);
            if (raw.isEmpty()) return false;
            JSONObject request = new JSONObject(raw);
            if (!conditional(request)) return false;
            JSONObject response = new JSONObject();
            if (attempt != generation) return true;
            dav.run(request, response);
            int status = response.optInt("status");
            if (status == 429 || status == 408 || status == 423 || status == 500 ||
                    status == 502 || status == 503 || status == 504)
                return dav.retry(attempt);
            if (status >= 200 && status < 300) outcome = "ok";
            else if (status == 412) outcome = "changed";
        } catch (SSLException certificate) {
            // Let the foreground UI explain certificate errors.
        } catch (IOException transientFailure) {
            return dav.retry(attempt);
        } catch (GeneralSecurityException | JSONException | RuntimeException invalid) {
            // Retry through a normal verified GET in the foreground.
        } finally {
            dav.close();
        }
        synchronized (queueLock) {
            if (attempt != generation) return true;
            dav.credentials.edit().remove(QUEUE).remove(RETRY)
                .putString(DELIVERY, System.currentTimeMillis() + "/" + outcome).apply();
        }
        return false;
    }

    synchronized void close() {
        closed = true;
        worker.shutdownNow();
    }

    @JavascriptInterface public synchronized void request(String raw) {
        if (closed || raw == null || raw.length() > LIMIT * 6 + 16384) return;
        worker.execute(() -> {
            JSONObject reply = new JSONObject();
            try {
                JSONObject input = new JSONObject(raw);
                Object id = input.get("id");
                if (!(id instanceof String || id instanceof Number)) return;
                reply.put("id", id);
                run(input, reply);
            } catch (SocketTimeoutException ex) {
                fail(reply, "网盘响应超时，请稍后重试。");
            } catch (SSLException ex) {
                fail(reply, "无法建立安全连接，请检查网盘地址或证书。");
            } catch (GeneralSecurityException | ProviderException ex) {
                fail(reply, "无法访问系统密钥库，请重新输入应用密码。");
            } catch (IOException ex) {
                fail(reply, "无法连接网盘，请检查网络和 WebDAV 目录。");
            } catch (IllegalArgumentException | JSONException ex) {
                fail(reply, "请检查网盘地址、账号和同步设置。");
            }
            if (closed) return;
            // Pass even untrusted server input as JSON data, never JavaScript source.
            String payload = JSONObject.quote(reply.toString()).replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
            web.post(() -> {
                if (!closed) web.evaluateJavascript(
                    "window.laticeDavReply && window.laticeDavReply(JSON.parse(" + payload + "))", null);
            });
        });
    }

    private static void fail(JSONObject reply, String message) {
        try {
            reply.put("status", 0);
            reply.put("error", message);
        } catch (JSONException impossible) { throw new IllegalStateException(impossible); }
    }

    private static String directory(String url) {
        URI uri = URI.create(url.isEmpty() ? DEFAULT_ROOT : url);
        if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null ||
                uri.getRawUserInfo() != null || uri.getRawQuery() != null || uri.getRawFragment() != null)
            throw new IllegalArgumentException();
        // Preserve existing escapes such as the UTF-8 name of a Jianguoyun folder.
        String base = uri.toASCIIString();
        return base.endsWith("/") ? base : base + "/";
    }

    private void run(JSONObject q, JSONObject result) throws IOException, JSONException, GeneralSecurityException {
        String action = q.getString("action");
        if ("forget".equals(action) && !q.has("space") && !q.has("user") && !q.has("url")) {
            stageProgress("");
            if (credentials.edit().clear().commit()) result.put("status", 204);
            else fail(result, "未能清除本机凭据。");
            return;
        }
        String base = directory(q.optString("url", "").trim());
        String user = q.getString("user").trim();
        String space = q.getString("space");
        if (!space.matches("[0-9a-f]{32}") || user.isEmpty() || user.matches("(?s).*[:\\p{Cntrl}].*"))
            throw new IllegalArgumentException();
        String scope = base + "\n" + user + "\n" + space;
        String slot = Base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(
            scope.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
        if ("forget".equals(action)) {
            stageProgress("");
            if (credentials.edit().remove(slot).remove(DELIVERY).remove(QUEUE).remove(RETRY).commit()) result.put("status", 204);
            else fail(result, "未能清除本机凭据。");
            return;
        }
        boolean put = "put".equals(action);
        if (!put && !"get".equals(action)) throw new IllegalArgumentException();
        String supplied = q.optString("password", "");
        String password = supplied.isEmpty() ? load(slot) : supplied;
        if (password.isEmpty()) {
            fail(result, "请重新输入网盘应用密码。");
            return;
        }

        String key = q.optString("backup", "");
        boolean backup = !key.isEmpty();
        boolean index = "index".equals(key) || "library".equals(key);
        if (backup && ((!index && !key.matches("[0-9a-f]{64}")) || !supplied.isEmpty() ||
                (put && !index && !"*".equals(q.optString("etag")))))
            throw new IllegalArgumentException();
        URI file = URI.create(base + "latice-" + space + (backup ? "-backup-" + key : "") + ".json");
        HttpsURLConnection conn = (HttpsURLConnection) file.toURL().openConnection();
        try {
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(15000);
            conn.setUseCaches(false);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestMethod(put ? "PUT" : "GET");
            String auth = Base64.encodeToString((user + ":" + password).getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP);
            conn.setRequestProperty("Authorization", "Basic " + auth);
            conn.setRequestProperty("Accept", "application/json");
            if (put) {
                String tag = q.optString("etag", "");
                if (tag.isEmpty() || tag.length() > 1024 || tag.indexOf('\r') >= 0 || tag.indexOf('\n') >= 0) {
                    fail(result, "请先读取网盘文件的版本号。");
                    return;
                }
                if ("*".equals(tag)) conn.setRequestProperty("If-None-Match", "*");
                else if (tag.startsWith("date:") && tag.length() > 5)
                    conn.setRequestProperty("If-Unmodified-Since", tag.substring(5));
                else conn.setRequestProperty("If-Match", tag);
                byte[] bytes = q.getString("body").getBytes(StandardCharsets.UTF_8);
                if (bytes.length > LIMIT) {
                    fail(result, "网盘文件超过 2 MiB，未上传。");
                    return;
                }
                conn.setDoOutput(true);
                conn.setFixedLengthStreamingMode(bytes.length);
                conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                try (OutputStream sink = conn.getOutputStream()) {
                    sink.write(bytes);
                }
            }
            int status = conn.getResponseCode();
            result.put("status", status);
            boolean ok = status >= 200 && status < 300;
            if (ok) {
                String tag = conn.getHeaderField("ETag");
                String date = conn.getHeaderField("Last-Modified");
                if ((tag == null || tag.isEmpty() || tag.startsWith("W/")) && date != null) tag = "date:" + date;
                if (tag != null) result.put("etag", tag);
            }
            if (!put && ok) {
                try (InputStream stream = conn.getInputStream()) {
                    ByteArrayOutputStream body = new ByteArrayOutputStream();
                    byte[] buffer = new byte[16384];
                    for (int n; (n = stream.read(buffer)) != -1;) {
                        if (body.size() + n > LIMIT) {
                            fail(result, "网盘文件超过 2 MiB，已停止读取。");
                            return;
                        }
                        body.write(buffer, 0, n);
                    }
                    result.put("body", body.toString("UTF-8"));
                }
            }
            if (!put && (ok || status == 404) && !supplied.isEmpty() && !closed)
                save(slot, supplied);
        } catch (HttpRetryException retry) {
            // Some Android releases turn 401 and redirects on streaming PUTs
            // into an exception. Report the status without resending the body.
            result.put("status", retry.responseCode());
        } finally {
            conn.disconnect();
        }
    }

    private SecretKey key(boolean create) throws GeneralSecurityException, IOException {
        KeyStore store = KeyStore.getInstance(KEYSTORE);
        store.load(null);
        SecretKey existing = (SecretKey) store.getKey(ALIAS, null);
        if (existing != null) return existing;
        if (!create) throw new GeneralSecurityException();
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE);
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setKeySize(256)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .build());
        return generator.generateKey();
    }

    private void save(String slot, String password) throws GeneralSecurityException, IOException {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key(true));
        cipher.updateAAD(slot.getBytes(StandardCharsets.UTF_8));
        byte[] iv = cipher.getIV();
        if (iv.length != 12) throw new GeneralSecurityException();
        byte[] encrypted = cipher.doFinal(password.getBytes(StandardCharsets.UTF_8));
        byte[] stored = Arrays.copyOf(iv, iv.length + encrypted.length);
        System.arraycopy(encrypted, 0, stored, iv.length, encrypted.length);
        if (!credentials.edit().putString(slot, Base64.encodeToString(stored, Base64.NO_WRAP)).commit())
            throw new GeneralSecurityException();
    }

    private String load(String slot) throws GeneralSecurityException, IOException {
        String value = credentials.getString(slot, null);
        if (value == null) return "";
        byte[] stored = Base64.decode(value, Base64.NO_WRAP);
        if (stored.length < 29) throw new GeneralSecurityException();
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key(false), new GCMParameterSpec(128, stored, 0, 12));
        cipher.updateAAD(slot.getBytes(StandardCharsets.UTF_8));
        return new String(cipher.doFinal(stored, 12, stored.length - 12), StandardCharsets.UTF_8);
    }
}
