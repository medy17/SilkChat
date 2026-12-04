package dev.silkchat.app;

import android.graphics.Color;
import android.os.Build;
import android.view.View;
import android.view.Window;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Colours the strips around the WebView (status bar, navigation bar, cutouts) to match the
 * page background, so the app reads as one surface. Icon contrast is set from JS through
 * Capacitor's SystemBars plugin.
 */
@CapacitorPlugin(name = "AppChrome")
public class AppChromePlugin extends Plugin {

    /**
     * The height the hidden status bar and the top cutout would take, in CSS px. The page runs
     * under it; floating controls use it (as --app-top-inset) to stay clear of the camera.
     */
    @PluginMethod
    public void getTopInset(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            WindowInsetsCompat insets = ViewCompat.getRootWindowInsets(getBridge().getWebView());
            int top = 0;
            if (insets != null) {
                top = Math.max(
                    insets.getInsetsIgnoringVisibility(WindowInsetsCompat.Type.statusBars()).top,
                    insets.getInsets(WindowInsetsCompat.Type.displayCutout()).top
                );
            }
            float density = getActivity().getResources().getDisplayMetrics().density;
            JSObject result = new JSObject();
            result.put("top", Math.round(top / density));
            call.resolve(result);
        });
    }

    @PluginMethod
    public void setBackground(PluginCall call) {
        String value = call.getString("color");
        int color;
        try {
            color = Color.parseColor(value);
        } catch (IllegalArgumentException | NullPointerException error) {
            call.reject("Invalid color: " + value);
            return;
        }

        getActivity().runOnUiThread(() -> {
            View webView = getBridge().getWebView();
            // On Android 15+ the WebView's parent is padded by the system bar insets and
            // shows through behind the bars.
            if (webView.getParent() instanceof View) {
                ((View) webView.getParent()).setBackgroundColor(color);
            }
            Window window = getActivity().getWindow();
            window.getDecorView().setBackgroundColor(color);
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
                window.setStatusBarColor(color);
                window.setNavigationBarColor(color);
            }
            call.resolve();
        });
    }
}
