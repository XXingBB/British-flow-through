package xyz.ynova.bft;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(BftSpeechPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
