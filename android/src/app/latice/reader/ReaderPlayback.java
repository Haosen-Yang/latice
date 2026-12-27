package app.latice.reader;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.webkit.WebView;

/**
 * One audio-focus lease for the whole listening session, never one per sentence.
 * Kept alive while paused so the headphone play key resumes the same passage.
 */
final class ReaderPlayback {
    interface Commands {
        void control(String action);
    }

    static final AudioAttributes ATTRIBUTES = new AudioAttributes.Builder()
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .build();

    private static final long ACTIONS = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE
            | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_SKIP_TO_NEXT
            | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_STOP;
    private final WebView web;
    private final Context context;
    private final AudioManager audio;
    private final AudioFocusRequest focus;
    private final Commands commands;
    private MediaSession session;
    private String title="", chapter="";
    private boolean listening, watching, closed, foregroundRequested;
    private long deadline;

    private final BroadcastReceiver unplugged = new BroadcastReceiver() {
        @Override public void onReceive(Context context,Intent intent) {
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction()) && listening)
                dispatch("pause");
        }
    };
    private final MediaSession.Callback buttons = new MediaSession.Callback() {
        @Override public void onPlay() { dispatch("play"); }
        @Override public void onPause() { dispatch("pause"); }
        @Override public void onStop() { dispatch("stop"); }
        @Override public void onSkipToNext() { dispatch("next"); }
        @Override public void onSkipToPrevious() { dispatch("previous"); }
    };
    private final Runnable expiry = this::checkTimer;

    ReaderPlayback(WebView web, Commands commands) {
        this.web = web;
        this.commands = commands;
        context = web.getContext().getApplicationContext();
        audio = context.getSystemService(AudioManager.class);
        focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(ATTRIBUTES)
                .setWillPauseWhenDucked(true)
                .setOnAudioFocusChangeListener(change -> {
                    if (change < 0 && listening) dispatch("pause");
                }).build();
    }

    private void dispatch(String action) {
        if (!closed && session != null && session.isActive()) commands.control(action);
    }

    private void checkTimer() {
        web.removeCallbacks(expiry);
        if (deadline <= 0 || closed) return;
        long remaining = deadline - System.currentTimeMillis();
        if (remaining <= 0) {
            deadline = 0;
            dispatch("sleep");
        } else web.postDelayed(expiry,remaining);
    }

    boolean acquire() {
        if (closed) return false;
        if (listening) return true;
        if (audio == null || audio.requestAudioFocus(focus) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED)
            return false;
        listening = true;
        if (!watching) {
            IntentFilter filter = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
            if (Build.VERSION.SDK_INT >= 33)
                context.registerReceiver(unplugged,filter,Context.RECEIVER_NOT_EXPORTED);
            else context.registerReceiver(unplugged,filter);
            watching = true;
        }
        return true;
    }

    private void releaseFocus() {
        if (listening) {
            listening = false;
            audio.abandonAudioFocusRequest(focus);
        }
        if (watching) {
            watching = false;
            context.unregisterReceiver(unplugged);
        }
    }

    private void publish(int state,float rate) {
        session.setPlaybackState(new PlaybackState.Builder().setActions(ACTIONS)
                .setState(state,PlaybackState.PLAYBACK_POSITION_UNKNOWN,rate).build());
    }

    void pause() {
        releaseFocus();
        if (session != null) publish(PlaybackState.STATE_PAUSED,0);
        foregroundRequested = false;
    }

    void update(String state,String book,String section,double rate,long until) {
        if (closed) return;
        if ("stopped".equals(state)) {
            stop();
            return;
        }
        if (session == null) {
            session = new MediaSession(context,"latice");
            session.setCallback(buttons);
            session.setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS);
        }
        // Metadata is limited to book and chapter. Never publish selected text or notes.
        if (!title.equals(book) || !chapter.equals(section)) {
            title = book;
            chapter = section;
            session.setMetadata(new MediaMetadata.Builder()
                    .putString(MediaMetadata.METADATA_KEY_TITLE,section)
                    .putString(MediaMetadata.METADATA_KEY_ARTIST,book)
                    .putString(MediaMetadata.METADATA_KEY_ALBUM,"latice").build());
        }
        if ("playing".equals(state)) publish(PlaybackState.STATE_PLAYING,(float)rate);
        else pause();
        if (!session.isActive()) session.setActive(true);
        if ("playing".equals(state) && !foregroundRequested) {
            foregroundRequested = ListeningService.begin(context, session.getSessionToken());
        }
        deadline = until;
        checkTimer();
    }

    void stop() {
        deadline = 0;
        web.removeCallbacks(expiry);
        releaseFocus();
        if (session != null) {
            publish(PlaybackState.STATE_STOPPED,0);
            session.setActive(false);
            session.release();
            session = null;
            foregroundRequested = false;
            title = chapter = "";
        }
    }

    void close() {
        closed = true;
        stop();
    }
}
