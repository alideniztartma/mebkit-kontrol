package tr.mebkit.kontrol;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle savedInstanceState) {
        registerPlugin(OfflineSpeech.class);
        super.onCreate(savedInstanceState);
    }
}
