package com.auris.musicplayer;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.Icon;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.util.Base64;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class SrnMediaService extends Service {
    public static final String CHANNEL_ID = "snr_media_playback_channel";
    public static final int NOTIFICATION_ID = 4109;

    public static final String ACTION_UPDATE = "com.auris.musicplayer.ACTION_UPDATE";
    public static final String ACTION_PREV = "com.auris.musicplayer.ACTION_PREV";
    public static final String ACTION_PLAY_PAUSE = "com.auris.musicplayer.ACTION_PLAY_PAUSE";
    public static final String ACTION_NEXT = "com.auris.musicplayer.ACTION_NEXT";
    public static final String ACTION_STOP = "com.auris.musicplayer.ACTION_STOP";

    private static volatile boolean keepAliveActive = false;

    public static boolean isKeepAliveActive() {
        return keepAliveActive;
    }

    private MediaSession mediaSession;
    private NotificationManager notificationManager;
    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;
    private boolean hasAudioFocus = false;
    private boolean pausedByTransientFocusLoss = false;
    private final ExecutorService imageExecutor = Executors.newSingleThreadExecutor();

    private String currentTitle = "SRN";
    private String currentArtist = "";
    private String currentAlbum = "SRN";
    private String currentCoverUrl = "";
    private Bitmap currentBitmap = null;
    private boolean currentPlaying = false;
    private boolean inForeground = false;
    private long currentPositionMs = 0L;
    private long currentDurationMs = 0L;
    private float currentPlaybackRate = 1.0f;

    private final AudioManager.OnAudioFocusChangeListener audioFocusListener = focusChange -> {
        if (focusChange == AudioManager.AUDIOFOCUS_LOSS) {
            hasAudioFocus = false;
            pausedByTransientFocusLoss = false;
            if (currentPlaying) {
                keepAliveActive = false;
                releasePowerLocks();
                MainActivity.dispatchMediaAction("pause", 0);
            }
        } else if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            pausedByTransientFocusLoss = currentPlaying;
            if (currentPlaying) {
                MainActivity.dispatchMediaAction("pause", 0);
            }
        } else if (focusChange == AudioManager.AUDIOFOCUS_GAIN) {
            hasAudioFocus = true;
            if (pausedByTransientFocusLoss) {
                pausedByTransientFocusLoss = false;
                keepAliveActive = true;
                acquirePowerLocks();
                MainActivity.dispatchMediaAction("play", 0);
            }
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        notificationManager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        initPowerLocks();
        createNotificationChannel();
        initMediaSession();
    }

    private void initPowerLocks() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "SRN::MediaPlaybackWakeLock");
                wakeLock.setReferenceCounted(false);
            }
        } catch (Exception ignored) {
            wakeLock = null;
        }
        try {
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm != null) {
                int mode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                    ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                    : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
                wifiLock = wm.createWifiLock(mode, "SRN::MediaPlaybackWifiLock");
                wifiLock.setReferenceCounted(false);
            }
        } catch (Exception ignored) {
            wifiLock = null;
        }
    }

    private void acquirePowerLocks() {
        try {
            if (wakeLock != null && !wakeLock.isHeld()) {
                wakeLock.acquire(6 * 60 * 60 * 1000L);
            }
        } catch (Exception ignored) {}
        try {
            if (wifiLock != null && !wifiLock.isHeld()) {
                wifiLock.acquire();
            }
        } catch (Exception ignored) {}
    }

    private void releasePowerLocks() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {}
        try {
            if (wifiLock != null && wifiLock.isHeld()) {
                wifiLock.release();
            }
        } catch (Exception ignored) {}
    }

    @SuppressWarnings("deprecation")
    private void requestPlaybackAudioFocus() {
        if (audioManager == null || hasAudioFocus) return;
        try {
            int res;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build();
                if (audioFocusRequest == null) {
                    audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                        .setAudioAttributes(attrs)
                        .setOnAudioFocusChangeListener(audioFocusListener)
                        .build();
                }
                res = audioManager.requestAudioFocus(audioFocusRequest);
            } else {
                res = audioManager.requestAudioFocus(
                    audioFocusListener,
                    AudioManager.STREAM_MUSIC,
                    AudioManager.AUDIOFOCUS_GAIN
                );
            }
            hasAudioFocus = (res == AudioManager.AUDIOFOCUS_REQUEST_GRANTED);
        } catch (Exception ignored) {}
    }

    @SuppressWarnings("deprecation")
    private void abandonPlaybackAudioFocus() {
        if (audioManager == null) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (audioFocusRequest != null) {
                    audioManager.abandonAudioFocusRequest(audioFocusRequest);
                }
            } else {
                audioManager.abandonAudioFocus(audioFocusListener);
            }
        } catch (Exception ignored) {}
        hasAudioFocus = false;
        pausedByTransientFocusLoss = false;
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && notificationManager != null) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "SRN Music Playback",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Lock screen and notification media controls for SRN");
            channel.setShowBadge(false);
            channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            notificationManager.createNotificationChannel(channel);
        }
    }

    private void initMediaSession() {
        mediaSession = new MediaSession(this, "SRNMediaSession");
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                keepAliveActive = true;
                acquirePowerLocks();
                requestPlaybackAudioFocus();
                MainActivity.dispatchMediaAction("play", 0);
            }

            @Override
            public void onPause() {
                keepAliveActive = false;
                releasePowerLocks();
                MainActivity.dispatchMediaAction("pause", 0);
            }

            @Override
            public void onSkipToNext() {
                MainActivity.dispatchMediaAction("next", 0);
            }

            @Override
            public void onSkipToPrevious() {
                MainActivity.dispatchMediaAction("prev", 0);
            }

            @Override
            public void onSeekTo(long pos) {
                currentPositionMs = Math.max(0L, pos);
                updatePlaybackState();
                MainActivity.dispatchMediaAction("seekto", currentPositionMs);
            }

            @Override
            public void onStop() {
                MainActivity.dispatchMediaAction("pause", 0);
            }
        });
        mediaSession.setActive(true);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) return START_NOT_STICKY;
        String action = intent.getAction();
        if (ACTION_PREV.equals(action)) {
            keepAliveActive = true;
            acquirePowerLocks();
            MainActivity.dispatchMediaAction("prev", 0);
            return START_STICKY;
        } else if (ACTION_PLAY_PAUSE.equals(action)) {
            boolean willPlay = !currentPlaying;
            keepAliveActive = willPlay;
            if (willPlay) {
                acquirePowerLocks();
                requestPlaybackAudioFocus();
            } else {
                releasePowerLocks();
            }
            MainActivity.dispatchMediaAction("toggle", 0);
            return START_STICKY;
        } else if (ACTION_NEXT.equals(action)) {
            keepAliveActive = true;
            acquirePowerLocks();
            MainActivity.dispatchMediaAction("next", 0);
            return START_STICKY;
        } else if (ACTION_STOP.equals(action)) {
            keepAliveActive = false;
            inForeground = false;
            releasePowerLocks();
            abandonPlaybackAudioFocus();
            stopForeground(true);
            if (mediaSession != null) mediaSession.setActive(false);
            stopSelf();
            return START_NOT_STICKY;
        }

        String title = intent.getStringExtra("title");
        String artist = intent.getStringExtra("artist");
        String album = intent.getStringExtra("album");
        String coverUrl = intent.getStringExtra("coverUrl");
        boolean isPlaying = intent.getBooleanExtra("isPlaying", false);
        long posMs = intent.getLongExtra("positionMs", 0L);
        long durMs = intent.getLongExtra("durationMs", 0L);
        float rate = intent.getFloatExtra("playbackRate", 1.0f);

        if (title != null) currentTitle = title;
        if (artist != null) currentArtist = artist;
        if (album != null) currentAlbum = album;
        currentPlaying = isPlaying;
        currentPositionMs = Math.max(0L, posMs);
        currentDurationMs = Math.max(0L, durMs);
        currentPlaybackRate = rate > 0 ? rate : 1.0f;

        keepAliveActive = currentPlaying;
        if (currentPlaying) {
            acquirePowerLocks();
            requestPlaybackAudioFocus();
        } else {
            releasePowerLocks();
        }

        if (coverUrl != null && !coverUrl.equals(currentCoverUrl)) {
            currentCoverUrl = coverUrl;
            loadCoverAsync(coverUrl);
        }

        SrnWidgetProvider.updateAll(this, currentTitle, currentArtist, currentPlaying);
        refreshMediaSessionAndNotification();
        return START_STICKY;
    }

    private void loadCoverAsync(final String coverUrl) {
        if (coverUrl == null || coverUrl.trim().isEmpty()) {
            currentBitmap = null;
            return;
        }
        imageExecutor.execute(() -> {
            Bitmap bmp = null;
            try {
                if (coverUrl.startsWith("data:image/")) {
                    int commaIdx = coverUrl.indexOf(',');
                    if (commaIdx > 0) {
                        byte[] decoded = Base64.decode(coverUrl.substring(commaIdx + 1), Base64.DEFAULT);
                        bmp = BitmapFactory.decodeByteArray(decoded, 0, decoded.length);
                    }
                } else if (coverUrl.startsWith("http://") || coverUrl.startsWith("https://")) {
                    HttpURLConnection conn = (HttpURLConnection) new URL(coverUrl).openConnection();
                    conn.setConnectTimeout(5000);
                    conn.setReadTimeout(5000);
                    conn.setDoInput(true);
                    conn.connect();
                    try (InputStream is = conn.getInputStream()) {
                        bmp = BitmapFactory.decodeStream(is);
                    } finally {
                        conn.disconnect();
                    }
                }
            } catch (Exception ignored) {
                bmp = null;
            }
            if (bmp != null && coverUrl.equals(currentCoverUrl)) {
                currentBitmap = bmp;
                refreshMediaSessionAndNotification();
            }
        });
    }

    private void updatePlaybackState() {
        if (mediaSession == null) return;
        long actions =
            PlaybackState.ACTION_PLAY |
            PlaybackState.ACTION_PAUSE |
            PlaybackState.ACTION_PLAY_PAUSE |
            PlaybackState.ACTION_SKIP_TO_NEXT |
            PlaybackState.ACTION_SKIP_TO_PREVIOUS |
            PlaybackState.ACTION_SEEK_TO |
            PlaybackState.ACTION_STOP;

        int state = currentPlaying ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED;
        float speed = currentPlaying ? currentPlaybackRate : 0f;

        PlaybackState pb = new PlaybackState.Builder()
            .setActions(actions)
            .setState(state, currentPositionMs, speed)
            .build();
        mediaSession.setPlaybackState(pb);
    }

    private void refreshMediaSessionAndNotification() {
        if (mediaSession == null) return;
        mediaSession.setActive(true);

        MediaMetadata.Builder meta = new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, currentTitle)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, currentArtist)
            .putString(MediaMetadata.METADATA_KEY_ALBUM, currentAlbum)
            .putLong(MediaMetadata.METADATA_KEY_DURATION, currentDurationMs);

        if (currentBitmap != null) {
            meta.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, currentBitmap);
        }
        mediaSession.setMetadata(meta.build());
        updatePlaybackState();

        Intent openAppIntent = new Intent(this, MainActivity.class);
        openAppIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        PendingIntent contentIntent = PendingIntent.getActivity(this, 0, openAppIntent, piFlags);

        PendingIntent prevIntent = PendingIntent.getService(
            this, 1, new Intent(this, SrnMediaService.class).setAction(ACTION_PREV), piFlags
        );
        PendingIntent playPauseIntent = PendingIntent.getService(
            this, 2, new Intent(this, SrnMediaService.class).setAction(ACTION_PLAY_PAUSE), piFlags
        );
        PendingIntent nextIntent = PendingIntent.getService(
            this, 3, new Intent(this, SrnMediaService.class).setAction(ACTION_NEXT), piFlags
        );

        int playPauseIcon = currentPlaying
            ? android.R.drawable.ic_media_pause
            : android.R.drawable.ic_media_play;
        String playPauseLabel = currentPlaying ? "Pause" : "Play";

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);

        Notification notif = builder
            .setSmallIcon(R.drawable.ic_snr_notif)
            .setLargeIcon(currentBitmap)
            .setContentTitle(currentTitle)
            .setContentText(currentArtist)
            .setSubText(currentAlbum)
            .setContentIntent(contentIntent)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOngoing(currentPlaying)
            .setOnlyAlertOnce(true)
            .addAction(
                new Notification.Action.Builder(
                    Icon.createWithResource(this, android.R.drawable.ic_media_previous),
                    "Previous",
                    prevIntent
                ).build()
            )
            .addAction(
                new Notification.Action.Builder(
                    Icon.createWithResource(this, playPauseIcon),
                    playPauseLabel,
                    playPauseIntent
                ).build()
            )
            .addAction(
                new Notification.Action.Builder(
                    Icon.createWithResource(this, android.R.drawable.ic_media_next),
                    "Next",
                    nextIntent
                ).build()
            )
            .setStyle(
                new Notification.MediaStyle()
                    .setMediaSession(mediaSession.getSessionToken())
                    .setShowActionsInCompactView(0, 1, 2)
            )
            .build();

        try {
            // Keep service in foreground across track transitions, buffering, and pauses so
            // Android 12+ never blocks resuming playback behind a locked screen.
            if (currentPlaying || !inForeground) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    startForeground(NOTIFICATION_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
                } else {
                    startForeground(NOTIFICATION_ID, notif);
                }
                inForeground = true;
            } else if (notificationManager != null) {
                notificationManager.notify(NOTIFICATION_ID, notif);
            }
        } catch (Exception ignored) {
            if (notificationManager != null) {
                notificationManager.notify(NOTIFICATION_ID, notif);
            }
        }
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        keepAliveActive = false;
        inForeground = false;
        releasePowerLocks();
        abandonPlaybackAudioFocus();
        stopForeground(true);
        if (mediaSession != null) mediaSession.setActive(false);
        stopSelf();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        keepAliveActive = false;
        inForeground = false;
        releasePowerLocks();
        abandonPlaybackAudioFocus();
        imageExecutor.shutdownNow();
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
