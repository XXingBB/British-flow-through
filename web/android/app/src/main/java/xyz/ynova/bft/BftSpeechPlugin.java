package xyz.ynova.bft;

import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Locale;

@CapacitorPlugin(name = "BftSpeech")
public class BftSpeechPlugin extends Plugin {
    private static final long INIT_TIMEOUT_MS = 8_000L;
    private final Handler main = new Handler(Looper.getMainLooper());
    private TextToSpeech engine;
    private boolean ready;
    private boolean paused;
    private int engineVersion;
    private int requestVersion;
    private PluginCall activeCall;
    private String utteranceId;
    private Runnable playbackTimeout;

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "").trim();
        if (text.isEmpty() || text.length() > TextToSpeech.getMaxSpeechInputLength()) {
            call.reject("Invalid speech text");
            return;
        }
        main.post(() -> {
            if (paused) {
                call.resolve();
                return;
            }
            stopPlayback();
            activeCall = call;
            if (ready) play();
            else if (engine == null) startEngine();
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        main.post(() -> {
            stopPlayback();
            call.resolve();
        });
    }

    private void startEngine() {
        int version = ++engineVersion;
        engine = new TextToSpeech(getContext().getApplicationContext(), status -> main.post(() -> {
            if (version != engineVersion) return;
            if (status != TextToSpeech.SUCCESS) {
                failInitialization();
                return;
            }
            ready = true;
            engine.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override
                public void onStart(String id) {}

                @Override
                public void onDone(String id) {
                    main.post(() -> completePlayback(id, null));
                }

                @Override
                public void onError(String id) {
                    main.post(() -> completePlayback(id, "Speech engine could not play this text"));
                }

                @Override
                public void onStop(String id, boolean interrupted) {
                    main.post(() -> completePlayback(id, null));
                }
            });
            if (activeCall != null) play();
        }));
        main.postDelayed(() -> {
            if (version == engineVersion && !ready) failInitialization();
        }, INIT_TIMEOUT_MS);
    }

    private void failInitialization() {
        finish("Speech engine is unavailable");
        releaseEngine();
    }

    private void play() {
        String text = activeCall.getString("text", "").trim();
        Locale requested = Locale.forLanguageTag(activeCall.getString("lang", "en"));
        Locale accent = "en".equals(requested.getLanguage()) ? requested : Locale.ENGLISH;
        if (engine.setLanguage(accent) < TextToSpeech.LANG_AVAILABLE &&
            engine.setLanguage(Locale.US) < TextToSpeech.LANG_AVAILABLE &&
            engine.setLanguage(Locale.UK) < TextToSpeech.LANG_AVAILABLE) {
            finish("An English voice is unavailable");
            return;
        }
        float rate = activeCall.getFloat("rate", 1.0f);
        engine.setSpeechRate(Float.isFinite(rate) ? Math.max(0.5f, Math.min(2.0f, rate)) : 1.0f);

        String id = "bft-" + (++requestVersion);
        utteranceId = id;
        if (engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, id) != TextToSpeech.SUCCESS) {
            finish("Speech engine could not play this text");
            return;
        }
        // Some device engines omit completion callbacks when their service stops responding.
        playbackTimeout = () -> {
            completePlayback(id, "Speech engine timed out");
            engine.stop();
        };
        main.postDelayed(playbackTimeout, Math.max(20_000L, 10_000L + text.length() * 300L));
    }

    private void completePlayback(String id, String error) {
        if (id.equals(utteranceId)) finish(error);
    }

    private void finish(String error) {
        PluginCall call = activeCall;
        activeCall = null;
        utteranceId = null;
        if (playbackTimeout != null) main.removeCallbacks(playbackTimeout);
        playbackTimeout = null;
        if (call == null) return;
        if (error == null) call.resolve();
        else call.reject(error);
    }

    private void stopPlayback() {
        finish(null);
        if (ready) engine.stop();
    }

    private void releaseEngine() {
        ++engineVersion;
        ready = false;
        if (engine != null) engine.shutdown();
        engine = null;
    }

    @Override
    protected void handleOnResume() {
        paused = false;
    }

    @Override
    protected void handleOnPause() {
        paused = true;
        stopPlayback();
    }

    @Override
    protected void handleOnDestroy() {
        paused = true;
        stopPlayback();
        releaseEngine();
    }
}
