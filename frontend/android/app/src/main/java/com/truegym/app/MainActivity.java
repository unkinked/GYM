package com.truegym.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(TrueGymSecurityPlugin.class);
        registerPlugin(TrueGymBackgroundPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
