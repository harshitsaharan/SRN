package com.auris.musicplayer;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.widget.RemoteViews;

public class SrnWidgetProvider extends AppWidgetProvider {
    private static final String PREFS = "srn_home_widget";
    private static final String KEY_TITLE = "title";
    private static final String KEY_ARTIST = "artist";
    private static final String KEY_PLAYING = "playing";

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] widgetIds) {
        for (int widgetId : widgetIds) {
            updateWidget(context, manager, widgetId);
        }
    }

    public static void updateAll(Context context, String title, String artist, boolean isPlaying) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String safeTitle = title == null ? "SRN" : title;
        String safeArtist = artist == null ? "" : artist;
        boolean changed =
            !safeTitle.equals(prefs.getString(KEY_TITLE, "SRN")) ||
            !safeArtist.equals(prefs.getString(KEY_ARTIST, "")) ||
            isPlaying != prefs.getBoolean(KEY_PLAYING, false);
        if (!changed) return;

        prefs
            .edit()
            .putString(KEY_TITLE, safeTitle)
            .putString(KEY_ARTIST, safeArtist)
            .putBoolean(KEY_PLAYING, isPlaying)
            .apply();

        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] widgetIds = manager.getAppWidgetIds(new ComponentName(context, SrnWidgetProvider.class));
        for (int widgetId : widgetIds) {
            updateWidget(context, manager, widgetId);
        }
    }

    private static void updateWidget(Context context, AppWidgetManager manager, int widgetId) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String title = prefs.getString(KEY_TITLE, "SRN");
        String artist = prefs.getString(KEY_ARTIST, "Tap to open your library");
        boolean isPlaying = prefs.getBoolean(KEY_PLAYING, false);

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.srn_music_widget);
        views.setTextViewText(R.id.widget_track_title, title);
        views.setTextViewText(R.id.widget_track_artist, artist);
        views.setImageViewResource(
            R.id.widget_play_pause,
            isPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play
        );
        views.setContentDescription(
            R.id.widget_play_pause,
            isPlaying ? "Pause playback" : "Start playback"
        );

        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        views.setOnClickPendingIntent(
            R.id.widget_previous,
            PendingIntent.getService(context, 21, serviceAction(context, SrnMediaService.ACTION_PREV), flags)
        );
        views.setOnClickPendingIntent(
            R.id.widget_play_pause,
            PendingIntent.getService(context, 22, serviceAction(context, SrnMediaService.ACTION_PLAY_PAUSE), flags)
        );
        views.setOnClickPendingIntent(
            R.id.widget_next,
            PendingIntent.getService(context, 23, serviceAction(context, SrnMediaService.ACTION_NEXT), flags)
        );

        Intent openApp = new Intent(context, MainActivity.class);
        openApp.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        views.setOnClickPendingIntent(
            R.id.widget_open,
            PendingIntent.getActivity(context, 24, openApp, flags)
        );
        manager.updateAppWidget(widgetId, views);
    }

    private static Intent serviceAction(Context context, String action) {
        return new Intent(context, SrnMediaService.class).setAction(action);
    }
}
