package app.latice.reader;

import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.CancellationSignal;
import android.os.Process;
import android.provider.OpenableColumns;
import java.util.ArrayDeque;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/**
 * Route a user-selected document through WebView's normal file input. The UI
 * sees only an opaque batch id, count and display name, never a content URI.
 * A plain-text share without attachments is previewed separately as a note.
 * No directory access, permanent grants or temporary copies are needed.
 */
final class IncomingDocuments {
    static final String PICK = "application/x-latice-incoming-";
    // Leave headroom for Android's Binder transaction and the WebView bridge.
    static final int TEXT_LIMIT = 64 * 1024;
    private final ArrayDeque<Batch> queue = new ArrayDeque<>();
    private final ExecutorService names = Executors.newSingleThreadExecutor();
    private int sequence;

    private static final class Batch {
        final int id;
        final Uri[] files;
        final String text;
        final CancellationSignal lookup = new CancellationSignal();
        volatile String title = "";

        Batch(int id, LinkedHashSet<Uri> input, String text) {
            this.id = id;
            files = input.toArray(new Uri[0]);
            this.text = text;
        }
    }

    private static void add(LinkedHashSet<Uri> documents, Object value) {
        if (!(value instanceof Uri)) return;
        Uri uri = (Uri) value;
        if ("content".equals(uri.getScheme()) && uri.getAuthority() != null)
            documents.add(uri);
    }

    boolean receive(Context context, Intent intent, Runnable refresh) {
        if (intent == null || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0)
            return false;
        String action = intent.getAction();
        LinkedHashSet<Uri> documents = new LinkedHashSet<>();
        String text = null;
        try {
            if (Intent.ACTION_VIEW.equals(action)) {
                add(documents, intent.getData());
            } else if (Intent.ACTION_SEND.equals(action) || Intent.ACTION_SEND_MULTIPLE.equals(action)) {
                ClipData clip = intent.getClipData();
                if (clip != null) {
                    for (int i = 0; i < clip.getItemCount(); i++)
                        add(documents, clip.getItemAt(i).getUri());
                }
                if (documents.isEmpty()) {
                    if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
                        List<?> streams = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                        if (streams != null) for (Object stream : streams) add(documents, stream);
                    } else add(documents, intent.getParcelableExtra(Intent.EXTRA_STREAM));
                }
                // An attachment may have a caption. Keep it on the document path.
                if (documents.isEmpty() && Intent.ACTION_SEND.equals(action)
                        && "text/plain".equals(intent.getType()) && !intent.hasExtra(Intent.EXTRA_STREAM)) {
                    CharSequence chars = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
                    if (chars == null && clip != null && clip.getItemCount() == 1)
                        chars = clip.getItemAt(0).getText();
                    if (chars != null) {
                        // Empty string means over the limit. Never offer a truncated note.
                        if (chars.length() > TEXT_LIMIT) text = "";
                        else {
                            text = chars.toString();
                            if (text.codePoints().allMatch(c -> Character.isWhitespace(c)
                                    || Character.isSpaceChar(c) || c == 0xfeff || c == 0x200b)) return false;
                        }
                    }
                }
            }
        } catch (RuntimeException invalidExtra) {
            // A malformed external parcel must not prevent opening the shelf.
            return false;
        }
        if (documents.isEmpty() && text == null) return false;
        // A sender may forget its URI grant. Discard that request's handles
        // and let the user select files explicitly with the system picker.
        for (Uri file : documents) {
            if (context.checkUriPermission(file, Process.myPid(), Process.myUid(),
                    Intent.FLAG_GRANT_READ_URI_PERMISSION) != PackageManager.PERMISSION_GRANTED) {
                documents = new LinkedHashSet<>();
                break;
            }
        }
        Batch batch = new Batch(++sequence, documents, text);
        synchronized (this) { queue.addLast(batch); }
        // A cloud provider can be slow or omit metadata. Never hold up first paint.
        if (batch.files.length == 1) {
            Context app = context.getApplicationContext();
            names.execute(() -> {
                try (Cursor cursor = app.getContentResolver().query(batch.files[0],
                        new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null, batch.lookup)) {
                    if (cursor == null || !cursor.moveToFirst() || cursor.isNull(0)) return;
                    String name = cursor.getString(0);
                    if (name == null) return;
                    batch.title = name.substring(0, Math.min(256, name.length())).replaceAll("[\\p{Cc}\\p{Cf}]", "");
                } catch (RuntimeException unavailable) {
                    return;
                }
                if (!batch.lookup.isCanceled()) refresh.run();
            });
        }
        return true;
    }

    synchronized String peek() {
        Batch next = queue.peekFirst();
        if (next == null) return "";
        return "[" + next.id + "," + next.files.length + "," + JSONObject.quote(next.title)
                + (next.text == null ? "" : "," + JSONObject.quote(next.text)) + "]";
    }

    synchronized Uri[] select(String accept) {
        Batch next = queue.peekFirst();
        if (next == null || next.text != null || !(PICK + next.id).equals(accept)) return null;
        return next.files.clone();
    }

    synchronized void finish(int id) {
        if (!queue.isEmpty() && queue.getFirst().id == id) queue.removeFirst().lookup.cancel();
    }

    synchronized void close() {
        for (Batch batch : queue) batch.lookup.cancel();
        names.shutdownNow();
        queue.clear();
    }
}
