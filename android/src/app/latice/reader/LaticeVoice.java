package app.latice.reader;

import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import java.util.ArrayList;
import java.util.Locale;
import java.util.Set;
import org.json.JSONArray;

/** Use installed speech voices. Do not send a document to a network-only voice. */
final class LaticeVoice extends UtteranceProgressListener {
    private final WebView web;
    private ReaderPlayback playback;
    private final ArrayList<Voice> voices = new ArrayList<>();
    private TextToSpeech engine;
    private boolean closed, ready;
    private int token;
    private float speed;
    private Voice selected;
    private Clip current, ahead;
    private final Runnable timeout = () -> {
        if (current != null) fail(current.serial);
    };

    // The speech engine can start a queued sentence before the WebView sees
    // onDone. A distinct token prevents stale callbacks after skip or replay.
    private final class Clip {
        final int serial;
        final String id, text, lang, name;
        final float rate;
        boolean pending, queued, done, success;
        int word = -1;
        long sent;
        Clip(int serial,String text,String lang,String name,float rate,boolean pending) {
            this.serial = serial;
            this.id = Integer.toString(++token);
            this.text = text;
            this.lang = lang;
            this.name = name;
            this.rate = rate;
            this.pending = pending;
        }
    }

    LaticeVoice(WebView web) {
        this.web = web;
    }

    private ReaderPlayback controls() {
        // Do not obtain audio services or build a focus request at app startup.
        if (playback == null) playback = new ReaderPlayback(web,this::command);
        return playback;
    }

    private void command(String action) {
        if (closed) return;
        if ("pause".equals(action)) {
            cancelCurrent();
            playback.pause();
        } else if ("stop".equals(action) || "sleep".equals(action)) {
            cancelCurrent();
            playback.stop();
        }
        web.evaluateJavascript("window.laticeSpeechControl && window.laticeSpeechControl('"+action+"')",null);
    }

    @JavascriptInterface public void media(String state,String book,String title,double rate,double until) {
        if (state == null || book == null || title == null || book.length()>512 || title.length()>512
                || !(rate >= .5 && rate <= 2)) return;
        web.post(() -> {
            if (closed) return;
            // A timer can expire between two JS utterances after the engine
            // has already promoted the queued sentence. Stop that ticket too.
            if ("paused".equals(state) || "stopped".equals(state)) cancelCurrent();
            if (playback != null || !"stopped".equals(state))
                controls().update(state,book,title,rate,(long)until);
        });
    }

    @JavascriptInterface public void prepare() {
        web.post(() -> {
            if (ready && current == null) refreshVoices();
            else init();
        });
    }

    private boolean local(Voice voice) {
        return !voice.isNetworkConnectionRequired() &&
                (voice.getFeatures()==null || !voice.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED));
    }

    private void refreshVoices() {
        voices.clear();
        JSONArray choices = new JSONArray();
        Set<Voice> installed = engine.getVoices();
        if (installed != null) for (Voice v : installed) if (local(v)) voices.add(v);
        // The engine exposes a set. Keep automatic selection and the list stable
        // between launches, giving the better local voice first choice.
        voices.sort((a,b) -> {
            int order = Integer.compare(b.getQuality(),a.getQuality());
            return order != 0 ? order : a.getName().compareTo(b.getName());
        });
        for (Voice v : voices)
            choices.put(new JSONArray().put(v.getName()).put(v.getLocale().toLanguageTag()));
        web.evaluateJavascript("window.laticeVoices && window.laticeVoices(" + choices.toString() + ")", null);
    }

    private void init() {
        if (closed || engine != null) return;
        engine = new TextToSpeech(web.getContext().getApplicationContext(), status -> web.post(() -> {
            if (closed) return;
            if (status != TextToSpeech.SUCCESS) {
                engine.shutdown();
                engine = null;
                if (current != null) fail(current.serial);
                return;
            }
            ready = true;
            engine.setAudioAttributes(ReaderPlayback.ATTRIBUTES);
            engine.setOnUtteranceProgressListener(this);
            refreshVoices();
            if (current != null) play();
        }));
    }

    private Voice choose(Clip clip) {
        Locale locale = Locale.forLanguageTag(clip.lang);
        Voice best = null;
        int score = -1;
        for (Voice v : voices) {
            if (!clip.name.isEmpty()) {
                if (clip.name.equals(v.getName())) return v;
                continue;
            }
            if (!locale.getLanguage().equals(v.getLocale().getLanguage())) continue;
            int rank = v.getQuality() + (locale.getCountry().equals(v.getLocale().getCountry()) ? 1000 : 0);
            if (best == null || rank > score) {
                score = rank;
                best = v;
            }
        }
        return best;
    }

    private void arm() {
        web.removeCallbacks(timeout);
        if (current != null)
            web.postDelayed(timeout,Math.max(30000L,10000L+(long)(current.text.length()*900/current.rate)));
    }

    private void play() {
        Clip clip = current;
        Voice voice = choose(clip);
        if (voice == null || !controls().acquire() ||
                (selected != voice && engine.setVoice(voice) != TextToSpeech.SUCCESS) ||
                (speed != clip.rate && engine.setSpeechRate(clip.rate) != TextToSpeech.SUCCESS)) {
            fail(clip.serial);
            return;
        }
        selected = voice;
        speed = clip.rate;
        if (engine.speak(clip.text,TextToSpeech.QUEUE_FLUSH,null,clip.id) == TextToSpeech.ERROR) {
            fail(clip.serial);
            return;
        }
        clip.queued = true;
        arm();
        enqueue();
    }

    private void enqueue() {
        if (ahead == null || ahead.queued || !current.queued) return;
        if (engine.speak(ahead.text,TextToSpeech.QUEUE_ADD,null,ahead.id) == TextToSpeech.ERROR)
            ahead = null; // The WebView can still submit it normally.
        else ahead.queued = true;
    }

    @JavascriptInterface public void prefetch(int serial,String text) {
        web.post(() -> {
            if (closed || current == null || current.serial != serial || ahead != null || text == null ||
                    text.isEmpty() || text.length() > TextToSpeech.getMaxSpeechInputLength()) return;
            ahead = new Clip(serial+1,text,current.lang,current.name,current.rate,true);
            if (ready) enqueue();
        });
    }

    @JavascriptInterface public void speak(int serial,String text,String lang,String name,double rate) {
        web.post(() -> {
            if (closed) return;
            Clip clip = current;
            if (clip != null && clip.pending && clip.serial == serial && clip.text.equals(text) &&
                    clip.name.equals(name) && clip.lang.equals(lang) && clip.rate == (float)rate) {
                clip.pending = false;
                if (clip.done) finish(clip.id,clip.success);
                else {
                    arm();
                    if (clip.word >= 0) boundary(clip.id,clip.word);
                }
                return;
            }
            cancelCurrent();
            if (text == null || text.isEmpty() || text.length() > TextToSpeech.getMaxSpeechInputLength() ||
                    name == null || lang == null || !(rate >= .5 && rate <= 2)) {
                fail(serial);
                return;
            }
            current = new Clip(serial,text,lang,name,(float)rate,false);
            if (ready) play();
            else { web.postDelayed(timeout,12000); init(); }
        });
    }

    private void cancelCurrent() {
        boolean playing = current != null && current.queued;
        current = ahead = null;
        web.removeCallbacks(timeout);
        if (playing && ready) engine.stop();
    }

    @JavascriptInterface public void stop() { web.post(this::cancelCurrent); }

    private void signal(int serial,boolean ok) {
        web.evaluateJavascript("window.laticeSpeechEnd && window.laticeSpeechEnd(" + serial + "," + ok + ")",null);
    }

    private void fail(int serial) {
        cancelCurrent();
        if (playback != null) playback.stop();
        signal(serial,false);
    }

    private Clip identify(String id) {
        if (current != null && current.id.equals(id)) return current;
        if (ahead != null && ahead.id.equals(id)) return ahead;
        return null;
    }

    private void finish(String id,boolean ok) {
        Clip clip = identify(id);
        if (closed || clip == null) return;
        if (clip.pending) {
            clip.done = true;
            clip.success = ok;
        } else if (!ok) fail(clip.serial);
        else {
            current = ahead;
            ahead = null;
            arm();
            signal(clip.serial,true);
        }
    }

    private void boundary(String id,int word) {
        Clip clip = identify(id);
        if (closed || clip == null || word < 0 || word >= clip.text.length()) return;
        clip.word = word;
        // Some voices report every character. Limit bridge traffic while retaining
        // a near-current word for pause, voice changes and rate adjustments.
        long now = android.os.SystemClock.elapsedRealtime();
        if (clip.pending || now-clip.sent < 160) return;
        clip.sent = now;
        web.evaluateJavascript("window.laticeSpeechWord && window.laticeSpeechWord("+clip.serial+","+word+")",null);
    }

    @Override public void onStart(String id) {}
    @Override public void onRangeStart(String id,int start,int end,int frame) {
        web.post(() -> boundary(id,start));
    }
    @Override public void onDone(String id) { web.post(() -> finish(id,true)); }
    @Override public void onError(String id) { web.post(() -> finish(id,false)); }

    void close() {
        closed = true;
        cancelCurrent();
        if (playback != null) playback.close();
        if (engine != null) engine.shutdown();
        ready = false;
        engine = null;
    }
}
