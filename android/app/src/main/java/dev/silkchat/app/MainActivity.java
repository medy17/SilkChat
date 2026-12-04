package dev.silkchat.app;

import android.os.Build;
import android.os.Bundle;
import android.view.View;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppChromePlugin.class);
        super.onCreate(savedInstanceState);

        // Chrome scales page text by the system font size; WebView renders it at 100% unless
        // told. A font size change recreates the activity, so this stays current.
        float fontScale = getResources().getConfiguration().fontScale;
        getBridge().getWebView().getSettings().setTextZoom(Math.round(fontScale * 100));

        hideStatusBar();
        fillToTopEdge();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        // Dialogs, the shade and other apps can bring the bar back; hide it again on return.
        if (hasFocus) hideStatusBar();
    }

    // The app uses the full height. A swipe from the top edge shows the status bar briefly
    // over the page, then it hides itself again.
    private void hideStatusBar() {
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        controller.hide(WindowInsetsCompat.Type.statusBars());
    }

    /**
     * Android 15+ draws apps edge to edge and Capacitor pads the WebView by the system bars and
     * the display cutout. With the status bar hidden, the top cutout padding would leave a band
     * above the page, so this replaces Capacitor's listener: the page reaches the top edge
     * (around the camera), and keeps clear of the navigation bar, side cutouts and keyboard.
     */
    private void fillToTopEdge() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) return;
        View container = (View) getBridge().getWebView().getParent();
        ViewCompat.setOnApplyWindowInsetsListener(container, (view, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars());
            Insets cutout = insets.getInsets(WindowInsetsCompat.Type.displayCutout());
            boolean keyboardVisible = insets.isVisible(WindowInsetsCompat.Type.ime());
            int bottom = keyboardVisible ? insets.getInsets(WindowInsetsCompat.Type.ime()).bottom : bars.bottom;
            view.setPadding(Math.max(bars.left, cutout.left), bars.top, Math.max(bars.right, cutout.right), bottom);
            // Zeroed rather than CONSUMED, which breaks WebView's inset recalculation
            // (https://issues.chromium.org/issues/461332423).
            return new WindowInsetsCompat.Builder(insets)
                .setInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout(), Insets.NONE)
                .build();
        });
        ViewCompat.requestApplyInsets(container);
    }
}
