package com.auris.musicplayer;

import android.content.Context;
import android.util.AttributeSet;
import android.view.View;
import com.getcapacitor.CapacitorWebView;

/**
 * Keeps Chromium WebView's active audio pipeline (AudioContext, HTMLAudioElement, and
 * background YouTube audio fallback) running when the screen turns off or the Activity enters
 * background while {@link SrnMediaService} is actively playing foreground media.
 */
public class SrnBackgroundWebView extends CapacitorWebView {

    public SrnBackgroundWebView(Context context, AttributeSet attrs) {
        super(context, attrs);
    }

    @Override
    protected void onWindowVisibilityChanged(int visibility) {
        if (
            visibility != View.VISIBLE &&
            isAttachedToWindow() &&
            getWindowToken() != null &&
            SrnMediaService.isKeepAliveActive()
        ) {
            super.onWindowVisibilityChanged(View.VISIBLE);
            return;
        }
        super.onWindowVisibilityChanged(visibility);
    }
}
