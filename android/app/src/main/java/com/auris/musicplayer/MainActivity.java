package com.auris.musicplayer;

import android.Manifest;
import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;
import java.lang.ref.WeakReference;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static volatile WeakReference<MainActivity> activeInstance = new WeakReference<>(null);

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        activeInstance = new WeakReference<>(this);
        EdgeToEdge.enable(this);
        configureWebViewAudio();
        registerHardwareBackHandler();
        requestNotificationPermissionIfNeeded();
    }

    private void requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1001);
            }
        }
    }

    @Override
    public void onStart() {
        super.onStart();
        activeInstance = new WeakReference<>(this);
        configureWebViewAudio();
    }

    @Override
    public void onResume() {
        super.onResume();
        activeInstance = new WeakReference<>(this);
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().resumeTimers();
        }
    }

    public static void dispatchMediaAction(final String action, final long value) {
        MainActivity activity = activeInstance.get();
        if (activity == null) return;
        activity.runOnUiThread(() -> {
            WebView webView = activity.getBridge() != null ? activity.getBridge().getWebView() : null;
            if (webView == null) return;
            String safeAction = action.replace("'", "");
            webView.evaluateJavascript(
                "(function(){if(window.__srnMediaAction){window.__srnMediaAction('" + safeAction + "', " + value + ");}})()",
                null
            );
        });
    }

    public static void dispatchNativeAuthResult(final String provider, final String jsonPayload) {
        MainActivity activity = activeInstance.get();
        if (activity == null) return;
        activity.runOnUiThread(() -> {
            WebView webView = activity.getBridge() != null ? activity.getBridge().getWebView() : null;
            if (webView == null) return;
            String safeProvider = JSONObject.quote(provider != null ? provider : "");
            String safePayload = JSONObject.quote(jsonPayload != null ? jsonPayload : "{}");
            webView.evaluateJavascript(
                "(function(){if(window.__srnNativeAuthResult){window.__srnNativeAuthResult(" + safeProvider + ", " + safePayload + ");}})()",
                null
            );
        });
    }

    public static void dispatchNativeAuthCancelled(final String provider) {
        MainActivity activity = activeInstance.get();
        if (activity == null) return;
        activity.runOnUiThread(() -> {
            WebView webView = activity.getBridge() != null ? activity.getBridge().getWebView() : null;
            if (webView == null) return;
            String safeProvider = JSONObject.quote(provider != null ? provider : "");
            webView.evaluateJavascript(
                "(function(){if(window.__srnNativeAuthCancelled){window.__srnNativeAuthCancelled(" + safeProvider + ");}})()",
                null
            );
        });
    }

    private boolean enqueueSystemDownload(String url, String fileName, String title) {
        if (url == null || (!url.startsWith("http://") && !url.startsWith("https://"))) {
            return false;
        }
        try {
            DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
            if (dm == null) return false;
            String safeName = (fileName != null && !fileName.trim().isEmpty())
                ? fileName.replaceAll("[<>:\"/\\\\|?*\\x00-\\x1F]", "_")
                : URLUtil.guessFileName(url, null, "audio/mp4");
            DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
            req.setTitle((title != null && !title.trim().isEmpty()) ? title : safeName);
            req.setDescription("Downloading audio to Downloads/SRN");
            req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            req.setAllowedOverMetered(true);
            req.setAllowedOverRoaming(true);
            req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, "SRN/" + safeName);
            dm.enqueue(req);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private void pushMediaServiceUpdate(
        String title,
        String artist,
        String album,
        String coverUrl,
        boolean isPlaying,
        long positionMs,
        long durationMs,
        float playbackRate
    ) {
        Intent svc = new Intent(this, SrnMediaService.class);
        svc.setAction(SrnMediaService.ACTION_UPDATE);
        svc.putExtra("title", title != null ? title : "SRN");
        svc.putExtra("artist", artist != null ? artist : "");
        svc.putExtra("album", album != null ? album : "SRN");
        svc.putExtra("coverUrl", coverUrl != null ? coverUrl : "");
        svc.putExtra("isPlaying", isPlaying);
        svc.putExtra("positionMs", Math.max(0L, positionMs));
        svc.putExtra("durationMs", Math.max(0L, durationMs));
        svc.putExtra("playbackRate", playbackRate > 0 ? playbackRate : 1.0f);
        try {
            if (isPlaying && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(svc);
            } else {
                startService(svc);
            }
        } catch (Exception ignored) {
            // Fallback gracefully if background launch restriction triggers
        }
    }

    private void configureWebViewAudio() {
        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            WebSettings settings = webView.getSettings();
            // Allow dual-deck Automix V2 crossfades and continuous playlist playback
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
            settings.setDomStorageEnabled(true);
            settings.setDatabaseEnabled(true);
            webView.addJavascriptInterface(new Object() {
                @JavascriptInterface
                public boolean downloadTrack(String url, String fileName, String title) {
                    return enqueueSystemDownload(url, fileName, title);
                }

                @JavascriptInterface
                public void updateMediaSession(
                    String title,
                    String artist,
                    String album,
                    String coverUrl,
                    boolean isPlaying,
                    long positionMs,
                    long durationMs,
                    float playbackRate
                ) {
                    runOnUiThread(() ->
                        pushMediaServiceUpdate(title, artist, album, coverUrl, isPlaying, positionMs, durationMs, playbackRate)
                    );
                }

                @JavascriptInterface
                public void openNativeLogin(String provider) {
                    runOnUiThread(() -> {
                        Intent intent = new Intent(MainActivity.this, SrnLoginActivity.class);
                        intent.putExtra(SrnLoginActivity.EXTRA_PROVIDER, provider);
                        startActivity(intent);
                    });
                }

                @JavascriptInterface
                public void clearNativeCookies(String provider) {
                    runOnUiThread(() -> {
                        CookieManager cm = CookieManager.getInstance();
                        cm.removeAllCookies(null);
                        cm.flush();
                    });
                }

                @JavascriptInterface
                public void stopMediaSession() {
                    runOnUiThread(() -> {
                        Intent stop = new Intent(MainActivity.this, SrnMediaService.class);
                        stop.setAction(SrnMediaService.ACTION_STOP);
                        try {
                            startService(stop);
                        } catch (Exception ignored) {}
                    });
                }
            }, "SrnNative");
            webView.setDownloadListener((url, userAgent, contentDisposition, mimetype, contentLength) -> {
                String guessed = URLUtil.guessFileName(url, contentDisposition, mimetype);
                enqueueSystemDownload(url, guessed, guessed);
            });
        }
    }

    private void registerHardwareBackHandler() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView == null) {
                    moveTaskToBack(true);
                    return;
                }
                webView.evaluateJavascript(
                    "(function(){return window.__srnHandleBack ? !!window.__srnHandleBack() : false;})()",
                    value -> {
                        if (!"true".equals(value)) {
                            // Minimize instead of killing process so background audio & lock screen controls continue
                            moveTaskToBack(true);
                        }
                    }
                );
            }
        });
    }
}
