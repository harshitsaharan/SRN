import React, { useEffect, useImperativeHandle, useRef } from 'react';

export interface HiddenYtHandle {
  loadVideo: (videoId: string, startSeconds?: number) => void;
  play: () => void;
  pause: () => void;
  seekTo: (seconds: number) => void;
  stop: () => void;
  setVolume: (vol0to1: number, muted: boolean) => void;
  setPlaybackRate: (rate: number) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
}

interface HiddenYtAudioEngineProps {
  onTimeUpdate: (time: number, duration: number) => void;
  onStateChange: (state: 'playing' | 'paused' | 'buffering') => void;
  onEnded: () => void;
  onError: (message: string) => void;
}

interface YtPlayerInstance {
  loadVideoById: (opts: { videoId: string; startSeconds?: number }) => void;
  cueVideoById: (opts: { videoId: string; startSeconds?: number }) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  setVolume: (volume: number) => void;
  mute: () => void;
  unMute: () => void;
  setPlaybackRate: (rate: number) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  destroy: () => void;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement | string,
        config: {
          height?: string | number;
          width?: string | number;
          videoId?: string;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (ev: { target: YtPlayerInstance }) => void;
            onStateChange?: (ev: { data: number; target: YtPlayerInstance }) => void;
            onError?: (ev: { data: number }) => void;
          };
        }
      ) => YtPlayerInstance;
      PlayerState?: {
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

/**
 * Persistent pre-initialized invisible YouTube IFrame Audio Engine.
 * Mounts once on app boot so songs needing YT fallback start almost instantaneously
 * in the background without rendering any visible video box on Home.
 */
export const HiddenYtAudioEngine = React.forwardRef<HiddenYtHandle, HiddenYtAudioEngineProps>(
  ({ onTimeUpdate, onStateChange, onEnded, onError }, ref) => {
    const mountRef = useRef<HTMLDivElement | null>(null);
    const playerRef = useRef<YtPlayerInstance | null>(null);
    const readyRef = useRef(false);
    const activeVideoRef = useRef<string | null>(null);
    const pendingVideoRef = useRef<{ videoId: string; startSeconds: number } | null>(null);
    const stallTimerRef = useRef<number | null>(null);
    const volumeStateRef = useRef<{ vol: number; muted: boolean; rate: number }>({
      vol: 0.85,
      muted: false,
      rate: 1,
    });

    const clearStallTimer = () => {
      if (stallTimerRef.current !== null) {
        window.clearTimeout(stallTimerRef.current);
        stallTimerRef.current = null;
      }
    };

    const armStallTimer = (videoId: string) => {
      clearStallTimer();
      stallTimerRef.current = window.setTimeout(() => {
        stallTimerRef.current = null;
        if (activeVideoRef.current !== videoId) return;
        callbacksRef.current.onError('Stream timed out');
      }, 12_000);
    };

    const callbacksRef = useRef({ onTimeUpdate, onStateChange, onEnded, onError });
    callbacksRef.current = { onTimeUpdate, onStateChange, onEnded, onError };

    useEffect(() => {
      let destroyed = false;

      const initPlayer = () => {
        if (destroyed || !mountRef.current || !window.YT?.Player || playerRef.current) return;
        try {
          playerRef.current = new window.YT.Player(mountRef.current, {
            width: 1,
            height: 1,
            playerVars: {
              autoplay: 0,
              controls: 0,
              disablekb: 1,
              fs: 0,
              iv_load_policy: 3,
              modestbranding: 1,
              playsinline: 1,
              rel: 0,
              enablejsapi: 1,
              ...(typeof window !== 'undefined' ? { origin: window.location.origin } : {}),
            },
            events: {
              onReady: (ev) => {
                if (destroyed) return;
                readyRef.current = true;
                const { vol, muted, rate } = volumeStateRef.current;
                ev.target.setVolume(Math.round(Math.max(0, Math.min(1, vol)) * 100));
                if (muted) ev.target.mute();
                else ev.target.unMute();
                try {
                  ev.target.setPlaybackRate(rate);
                } catch {}

                if (pendingVideoRef.current) {
                  const { videoId, startSeconds } = pendingVideoRef.current;
                  pendingVideoRef.current = null;
                  activeVideoRef.current = videoId;
                  ev.target.loadVideoById({ videoId, startSeconds });
                  ev.target.playVideo();
                }
              },
              onStateChange: (ev) => {
                if (destroyed || !activeVideoRef.current) return;
                const st = ev.data;
                if (st === 1) {
                  clearStallTimer();
                  try {
                    if (volumeStateRef.current.rate !== 1) {
                      ev.target.setPlaybackRate(volumeStateRef.current.rate);
                    }
                  } catch {}
                  callbacksRef.current.onStateChange('playing');
                } else if (st === 2) {
                  clearStallTimer();
                  callbacksRef.current.onStateChange('paused');
                } else if (st === 3) {
                  armStallTimer(activeVideoRef.current);
                  callbacksRef.current.onStateChange('buffering');
                } else if (st === 0) {
                  clearStallTimer();
                  callbacksRef.current.onEnded();
                }
              },
              onError: (ev) => {
                clearStallTimer();
                if (destroyed || !activeVideoRef.current) return;
                callbacksRef.current.onError(
                  typeof ev?.data === 'number'
                    ? `Stream unavailable (${ev.data})`
                    : 'Stream unavailable'
                );
              },
            },
          });
        } catch {
          // Ignore environments without external iframe script access
        }
      };

      if (window.YT?.Player) {
        initPlayer();
      } else {
        const prevReady = window.onYouTubeIframeAPIReady;
        window.onYouTubeIframeAPIReady = () => {
          prevReady?.();
          initPlayer();
        };
        if (!document.querySelector('script[data-srn-yt-api="1"]')) {
          const script = document.createElement('script');
          script.src = 'https://www.youtube.com/iframe_api';
          script.async = true;
          script.dataset.srnYtApi = '1';
          script.onerror = () => {
            if (!destroyed && activeVideoRef.current) {
              clearStallTimer();
              callbacksRef.current.onError('YouTube player unavailable');
            }
          };
          document.head.appendChild(script);
        }
      }

      // Sync elapsed playback time & duration while an active background YT stream is loaded
      const tickTimer = window.setInterval(() => {
        if (!readyRef.current || !playerRef.current || !activeVideoRef.current) return;
        try {
          const state = playerRef.current.getPlayerState();
          if (state === 1) {
            const cur = playerRef.current.getCurrentTime();
            const dur = playerRef.current.getDuration();
            if (Number.isFinite(cur)) {
              callbacksRef.current.onTimeUpdate(cur, Number.isFinite(dur) ? dur : 0);
            }
          }
        } catch {}
      }, 450);

      return () => {
        destroyed = true;
        clearStallTimer();
        window.clearInterval(tickTimer);
        try {
          playerRef.current?.destroy();
        } catch {}
        playerRef.current = null;
        readyRef.current = false;
      };
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        loadVideo: (videoId: string, startSeconds = 0) => {
          activeVideoRef.current = videoId;
          armStallTimer(videoId);
          if (readyRef.current && playerRef.current) {
            try {
              playerRef.current.loadVideoById({ videoId, startSeconds });
              playerRef.current.playVideo();
            } catch {}
          } else {
            pendingVideoRef.current = { videoId, startSeconds };
          }
        },
        play: () => {
          if (readyRef.current && playerRef.current && activeVideoRef.current) {
            armStallTimer(activeVideoRef.current);
            try {
              playerRef.current.playVideo();
            } catch {}
          }
        },
        pause: () => {
          clearStallTimer();
          if (readyRef.current && playerRef.current) {
            try {
              playerRef.current.pauseVideo();
            } catch {}
          }
        },
        seekTo: (seconds: number) => {
          const target = Math.max(0, seconds);
          if (pendingVideoRef.current) {
            pendingVideoRef.current.startSeconds = target;
          }
          if (readyRef.current && playerRef.current && activeVideoRef.current) {
            try {
              playerRef.current.seekTo(target, true);
            } catch {}
          }
        },
        stop: () => {
          clearStallTimer();
          activeVideoRef.current = null;
          pendingVideoRef.current = null;
          if (readyRef.current && playerRef.current) {
            try {
              playerRef.current.stopVideo();
            } catch {}
          }
        },
        setVolume: (vol0to1: number, muted: boolean) => {
          volumeStateRef.current.vol = vol0to1;
          volumeStateRef.current.muted = muted;
          if (readyRef.current && playerRef.current) {
            try {
              playerRef.current.setVolume(Math.round(Math.max(0, Math.min(1, vol0to1)) * 100));
              if (muted) playerRef.current.mute();
              else playerRef.current.unMute();
            } catch {}
          }
        },
        setPlaybackRate: (rate: number) => {
          volumeStateRef.current.rate = rate;
          if (readyRef.current && playerRef.current) {
            try {
              playerRef.current.setPlaybackRate(rate);
            } catch {}
          }
        },
        getCurrentTime: () => {
          if (readyRef.current && playerRef.current && activeVideoRef.current) {
            try {
              return playerRef.current.getCurrentTime() || 0;
            } catch {}
          }
          return 0;
        },
        getDuration: () => {
          if (readyRef.current && playerRef.current && activeVideoRef.current) {
            try {
              return playerRef.current.getDuration() || 0;
            } catch {}
          }
          return 0;
        },
      }),
      []
    );

    return (
      <div
        aria-hidden="true"
        className="fixed -left-[9999px] -top-[9999px] w-[1px] h-[1px] opacity-0 pointer-events-none overflow-hidden"
      >
        <div ref={mountRef} />
      </div>
    );
  }
);
