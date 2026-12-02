package com.auris.musicplayer;

import android.Manifest;
import android.app.DownloadManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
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
        configureWebViewAudio();
    }

    @Override
    public void onResume() {
        super.onResume();
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().resumeTimers();
        }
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
                            // Minimize instead of killing process so background audio continues
                            moveTaskToBack(true);
                        }
                    }
                );
            }
        });
    }
}
