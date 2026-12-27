package app.latice.reader;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.content.res.Resources;
import android.media.MediaMetadata;
import android.media.session.MediaController;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;

/** The existing TTS session owns playback. This service never holds an Activity,
 * WebView, book content, TTS engine, or a second queue of utterances. */
public final class ListeningService extends Service {
    private static final int ID = 731;
    private static final String CHANNEL = "latice.listen";
    private static final String TOKEN = "session";
    private final Handler handler = new Handler(Looper.getMainLooper());
    private MediaController controller;
    private boolean playing;
    private final Runnable idle = this::finish;
    private MediaController.Callback callback;
    private Resources strings;
    private final SharedPreferences.OnSharedPreferenceChangeListener language = (preferences, key) -> {
        if (InterfaceLanguage.KEY.equals(key)) updateLanguage();
    };

    static boolean begin(Context context, MediaSession.Token token) {
        try {
            context.startForegroundService(new Intent(context, ListeningService.class).putExtra(TOKEN, token));
            return true;
        } catch (IllegalStateException | SecurityException restricted) {
            // Background starts may be denied. The existing in-app player remains usable.
            return false;
        }
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public void onCreate() {
        super.onCreate();
        InterfaceLanguage.preferences(this).registerOnSharedPreferenceChangeListener(language);
        updateLanguage();
    }

    @Override public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        updateLanguage();
    }

    private void updateLanguage() {
        Resources next = InterfaceLanguage.strings(this);
        if (strings != null && next.getConfiguration().getLocales().equals(strings.getConfiguration().getLocales()))
            return;
        strings = next;
        NotificationChannel channel = new NotificationChannel(CHANNEL, strings.getString(R.string.listen),
                NotificationManager.IMPORTANCE_LOW);
        channel.setShowBadge(false);
        channel.setSound(null, null);
        getSystemService(NotificationManager.class).createNotificationChannel(channel);
        refresh();
    }

    private void disconnect() {
        handler.removeCallbacks(idle);
        if (controller != null) controller.unregisterCallback(callback);
        controller = null;
    }

    private void finish() {
        disconnect();
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    private PendingIntent action(String name) {
        Intent intent = new Intent(this, ListeningService.class).setAction(name)
                .putExtra(TOKEN, controller.getSessionToken());
        return PendingIntent.getService(this, ID, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private void refresh() {
        if (controller == null) return;
        PlaybackState state = controller.getPlaybackState();
        int status = state == null ? PlaybackState.STATE_NONE : state.getState();
        playing = status == PlaybackState.STATE_PLAYING;
        MediaMetadata info = controller.getMetadata();
        PendingIntent open = PendingIntent.getActivity(this, ID,
                new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification notification = new Notification.Builder(this, CHANNEL)
                .setSmallIcon(android.R.drawable.ic_media_play)
                .setContentIntent(open)
                .setContentTitle(info == null ? "latice" : info.getText(MediaMetadata.METADATA_KEY_TITLE))
                .setContentText(info == null ? strings.getString(R.string.listen) : info.getText(MediaMetadata.METADATA_KEY_ARTIST))
                .setShowWhen(false).setOnlyAlertOnce(true).setOngoing(playing)
                .setCategory(Notification.CATEGORY_TRANSPORT).setVisibility(Notification.VISIBILITY_PRIVATE)
                .setStyle(new Notification.MediaStyle().setMediaSession(controller.getSessionToken())
                        .setShowActionsInCompactView(0, 1, 2))
                .addAction(android.R.drawable.ic_media_previous, strings.getString(R.string.listen_previous), action("previous"))
                .addAction(playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                        strings.getString(playing ? R.string.listen_pause : R.string.listen_resume), action(playing ? "pause" : "play"))
                .addAction(android.R.drawable.ic_media_next, strings.getString(R.string.listen_next), action("next"))
                .addAction(android.R.drawable.ic_menu_close_clear_cancel, strings.getString(R.string.listen_stop), action("stop"))
                .build();
        try {
            startForeground(ID, notification);
        } catch (IllegalStateException | SecurityException restricted) {
            finish();
            return;
        }
        handler.removeCallbacks(idle);
        if (status == PlaybackState.STATE_STOPPED || status == PlaybackState.STATE_NONE) finish();
        else if (!playing) handler.postDelayed(idle, 120000L);
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        MediaSession.Token token = intent == null ? null : intent.getParcelableExtra(TOKEN);
        if (token == null) {
            if (controller == null) stopSelf(startId);
            return START_NOT_STICKY;
        }
        String action = intent.getAction();
        if (action == null) {
            disconnect();
            MediaController owner = new MediaController(this, token);
            controller = owner;
            callback = new MediaController.Callback() {
                @Override public void onSessionDestroyed() { if (controller == owner) finish(); }
                @Override public void onPlaybackStateChanged(PlaybackState state) {
                    if (controller == owner && state != null &&
                            (state.getState() == PlaybackState.STATE_STOPPED ||
                             playing != (state.getState() == PlaybackState.STATE_PLAYING))) refresh();
                }
                @Override public void onMetadataChanged(MediaMetadata info) {
                    if (controller == owner) refresh();
                }
            };
            owner.registerCallback(callback, handler);
            refresh();
        } else if (controller == null) stopSelf(startId);
        else if (token.equals(controller.getSessionToken())) {
            MediaController.TransportControls controls = controller.getTransportControls();
            switch (action) {
                case "play": controls.play(); break;
                case "pause": controls.pause(); break;
                case "stop": controls.stop(); break;
                case "previous": controls.skipToPrevious(); break;
                case "next": controls.skipToNext(); break;
            }
        }
        return START_NOT_STICKY;
    }

    @Override public void onDestroy() {
        InterfaceLanguage.preferences(this).unregisterOnSharedPreferenceChangeListener(language);
        disconnect();
        super.onDestroy();
    }
}
