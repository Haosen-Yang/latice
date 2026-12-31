package app.latice.reader;

import android.content.Context;
import android.content.Intent;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.content.res.Resources;
import android.graphics.drawable.Icon;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicReference;

/** Generic launch actions. Never expose book titles, note text or file paths to the launcher. */
final class HomeActions {
    private static final String PREFIX = "app.latice.reader.shortcut.";
    private static final String[] KEYS = {"resume", "note", "ink"};
    private static final int[] LABELS = {R.string.quick_resume, R.string.quick_note, R.string.quick_ink};
    private static final int[] ICONS = {R.drawable.quick_resume, R.drawable.quick_note, R.drawable.quick_ink};
    private final AtomicReference<String> pending = new AtomicReference<>("");
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private String published;

    boolean receive(Intent intent) {
        if (intent == null || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0)
            return false;
        for (String action : KEYS) {
            if ((PREFIX + action).equals(intent.getAction())) {
                pending.set(action);
                return true;
            }
        }
        return false;
    }

    String consume() {
        return pending.getAndSet("");
    }

    // Called on the UI thread. ShortcutManager calls may involve launcher IPC.
    void refresh(Context context) {
        Context app = context.getApplicationContext();
        if (!worker.isShutdown()) worker.execute(() -> publish(app));
    }

    private void publish(Context app) {
        ShortcutManager manager = app.getSystemService(ShortcutManager.class);
        if (manager == null) return;
        Resources strings = InterfaceLanguage.strings(app);
        String locale = strings.getConfiguration().getLocales().get(0).toLanguageTag();
        if (locale.equals(published)) return;
        try {
            List<ShortcutInfo> existing = manager.getDynamicShortcuts();
            List<ShortcutInfo> actions = new ArrayList<>();
            boolean changed = existing.size() != KEYS.length;
            for (int i = 0; i < KEYS.length; i++) {
                String key = KEYS[i];
                String label = strings.getString(LABELS[i]);
                Intent intent = new Intent(app, MainActivity.class).setAction(PREFIX + key)
                        .setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                actions.add(new ShortcutInfo.Builder(app, key)
                        .setShortLabel(label).setRank(i)
                        .setIcon(Icon.createWithResource(app, ICONS[i]))
                        .setIntent(intent).build());
                boolean matches = false;
                for (ShortcutInfo old : existing) {
                    if (key.equals(old.getId()) && old.getRank() == i && label.contentEquals(old.getShortLabel()))
                        matches = true;
                }
                if (!matches) changed = true;
            }
            if (!changed || manager.setDynamicShortcuts(actions)) published = locale;
        } catch (IllegalStateException | SecurityException | IllegalArgumentException unavailable) {
            // The user may still be locked or the launcher may disallow shortcuts.
        }
    }

    void close() {
        worker.shutdown();
    }
}
