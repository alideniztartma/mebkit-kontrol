package tr.mebkit.kontrol;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.PermissionState;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;

/** Only Android's on-device recognizer. Never falls back to the server recognizer. */
@CapacitorPlugin(name = "OfflineSpeech", permissions = {
    @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO })
})
public class OfflineSpeech extends Plugin {
    private final Handler main = new Handler(Looper.getMainLooper());
    private SpeechRecognizer recognizer;
    private PluginCall pending, permissionPending;
    private Runnable timer;

    @PluginMethod public void listen(PluginCall call) {
        if (Build.VERSION.SDK_INT < 31) {
            call.reject("Cihaz içi konuşma tanıma Android 12 ve üstünü gerektirir. Yazılı komut kullanabilirsin.");
            return;
        }
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            if (permissionPending != null) { call.reject("Mikrofon izni bekleniyor."); return; }
            permissionPending=call;requestPermissionForAlias("microphone", call, "microphoneResult");
            return;
        }
        getActivity().runOnUiThread(() -> begin(call));
    }

    @PermissionCallback private void microphoneResult(PluginCall call) {
        if (call == null || permissionPending != call) return;
        permissionPending=null;
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            call.reject("Mikrofon izni verilmedi."); return;
        }
        getActivity().runOnUiThread(() -> begin(call));
    }

    private void begin(PluginCall call) {
        if (pending != null) { call.reject("Zaten dinliyorum."); return; }
        if (Build.VERSION.SDK_INT < 31 || !SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext())) {
            call.reject("Bu cihazda çevrimdışı ses tanıma yok; Türkçe cihaz paketi veya yazılı komut kullan.");
            return;
        }
        try {
            recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext());
            pending = call;
            recognizer.setRecognitionListener(new RecognitionListener() {
                @Override public void onReadyForSpeech(Bundle params) {}
                @Override public void onBeginningOfSpeech() {}
                @Override public void onRmsChanged(float rmsdB) {}
                @Override public void onBufferReceived(byte[] buffer) {}
                @Override public void onEndOfSpeech() {}
                @Override public void onPartialResults(Bundle partial) {}
                @Override public void onEvent(int type, Bundle params) {}
                @Override public void onError(int error) {
                    String msg = error == SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE || error == SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED
                        ? "Türkçe çevrimdışı ses paketi hazır değil. Telefonun ses ayarlarını kontrol et."
                        : "Ses tanınamadı; tekrar dene veya yazılı komut kullan.";
                    finish(null, msg);
                }
                @Override public void onResults(Bundle results) {
                    ArrayList<String> words = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    finish(words, null);
                }
            });
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "tr-TR");
            intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
            intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false);
            intent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
            timer = () -> finish(null, "Dinleme süresi doldu.");
            main.postDelayed(timer, 12000);
            recognizer.startListening(intent);
        } catch (Exception ex) {
            if (pending == null) call.reject("Yerel tanıma başlatılamadı.");
            else finish(null, "Yerel tanıma başlatılamadı.");
        }
    }

    private void finish(ArrayList<String> words, String error) {
        PluginCall call = pending; pending = null;
        if (timer != null) { main.removeCallbacks(timer); timer = null; }
        if (recognizer != null) { try { recognizer.cancel(); recognizer.destroy(); } catch (Exception ignored) {} recognizer = null; }
        if (call == null) return;
        if (error != null) { call.reject(error); return; }
        JSArray matches = new JSArray(); if (words != null && !words.isEmpty()) matches.put(words.get(0));
        JSObject out = new JSObject(); out.put("matches", matches); call.resolve(out);
    }

    @PluginMethod public void cancel(PluginCall call) {
        getActivity().runOnUiThread(() -> { if(permissionPending!=null){permissionPending.reject("Dinleme durduruldu.");permissionPending=null;}finish(null, "Dinleme durduruldu."); call.resolve(); });
    }

    @Override protected void handleOnPause() {
        main.post(() -> finish(null, "Dinleme durduruldu."));
    }
    @Override protected void handleOnDestroy() {
        main.post(() -> finish(null, "Dinleme durduruldu."));
    }
}
