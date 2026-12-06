import React, { useEffect, useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Cpu,
  Download,
  HardDrive,
  Infinity as InfinityIcon,
  KeyRound,
  Moon,
  Palette,
  PlayCircle,
  Search,
  Sliders,
  Trash2,
  User,
  Volume2,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { AppSettings, AudioQualityTier } from '../types/music';

interface SettingsPageProps {
  isOpen: boolean;
  settings: AppSettings;
  userName?: string | null;
  offlineCount?: number;
  offlineBytes?: number;
  onClose: () => void;
  onOpenProfile?: () => void;
  onOpenPassStudio: () => void;
  onOpenPlaybackDsp: () => void;
  onOpenAppearance: () => void;
  onOpenSleepTimer: () => void;
  onOpenTelemetry: () => void;
  onClearOfflineCache?: () => Promise<void> | void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onToggleAutoplaySimilar?: () => void;
}

const QUALITY_OPTIONS: { id: AudioQualityTier; label: string; desc: string }[] = [
  {
    id: 'studio',
    label: 'Studio Spatial 320K',
    desc: 'Wide stereo DSP headroom, compressor & loudness normalization',
  },
  {
    id: 'high',
    label: 'Hi-Res Direct 320K',
    desc: 'Direct uncolored 320kbps AAC catalog playback',
  },
  {
    id: 'saver',
    label: 'Smooth Balanced',
    desc: 'Fast startup & lighter mobile data consumption',
  },
];

export const SettingsPage: React.FC<SettingsPageProps> = ({
  isOpen,
  settings,
  userName,
  offlineCount = 0,
  offlineBytes = 0,
  onClose,
  onOpenProfile,
  onOpenPassStudio,
  onOpenPlaybackDsp,
  onOpenAppearance,
  onOpenSleepTimer,
  onOpenTelemetry,
  onClearOfflineCache,
  onUpdateSettings,
  onToggleAutoplaySimilar,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [audioQualityOpen, setAudioQualityOpen] = useState(false);
  const [confirmClearCache, setConfirmClearCache] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (showIOSGuide) {
        setShowIOSGuide(false);
      } else if (audioQualityOpen) {
        setAudioQualityOpen(false);
      } else {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, showIOSGuide, audioQualityOpen, onClose]);

  const formattedCacheMb = `${(offlineBytes / (1024 * 1024)).toFixed(1)} MB`;
  const q = searchQuery.trim().toLowerCase();

  const categories = useMemo(
    () => [
      ...(onOpenProfile
        ? [
            {
              id: 'profile',
              label: 'My Profile',
              subtitle: 'Followers, Following, Avatar & Sharing',
              icon: User,
              onClick: () => {
                onClose();
                onOpenProfile();
              },
            },
          ]
        : []),
      {
        id: 'pass',
        label: 'SRN Pass',
        subtitle: userName ? `Pass holder: ${userName}` : 'Listener card & profile customization',
        icon: KeyRound,
        onClick: () => {
          onClose();
          onOpenPassStudio();
        },
      },
      {
        id: 'quality',
        label: 'Audio quality',
        subtitle:
          settings.audioQuality === 'studio'
            ? 'Studio Spatial 320K'
            : settings.audioQuality === 'high'
            ? 'Hi-Res Direct 320K'
            : 'Smooth Balanced',
        icon: Volume2,
        onClick: () => setAudioQualityOpen(true),
      },
      {
        id: 'playback',
        label: 'Playback',
        subtitle: `Autoplay ${settings.autoplaySimilar ? 'ON' : 'OFF'} • 10-Band EQ, Sing & Automix V2`,
        icon: PlayCircle,
        onClick: () => {
          onClose();
          onOpenPlaybackDsp();
        },
      },
      {
        id: 'appearance',
        label: 'Appearance',
        subtitle: `${settings.glassStyle === 'liquid' ? 'Liquid Glass' : 'Frosted Glass'} • Ink Engine & Backup`,
        icon: Palette,
        onClick: () => {
          onClose();
          onOpenAppearance();
        },
      },
      {
        id: 'sleep',
        label: 'Sleep timer',
        subtitle: 'Auto-pause after duration or track',
        icon: Moon,
        onClick: () => {
          onClose();
          onOpenSleepTimer();
        },
      },
      {
        id: 'telemetry',
        label: 'Signal telemetry',
        subtitle: 'Web Audio API live pipeline diagnostics',
        icon: Cpu,
        onClick: () => {
          onClose();
          onOpenTelemetry();
        },
      },
    ],
    [
      onClose,
      onOpenAppearance,
      onOpenPassStudio,
      onOpenPlaybackDsp,
      onOpenProfile,
      onOpenSleepTimer,
      onOpenTelemetry,
      settings.audioQuality,
      settings.autoplaySimilar,
      settings.glassStyle,
      userName,
    ]
  );

  const filteredCategories = useMemo(() => {
    if (!q) return categories;
    return categories.filter(
      (c) =>
        c.label.toLowerCase().includes(q) ||
        c.subtitle.toLowerCase().includes(q)
    );
  }, [categories, q]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-40 bg-black text-white overflow-y-auto px-4 sm:px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-28 srn-fade-in">
      <div className="max-w-xl mx-auto space-y-6">
        <div className="space-y-3 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-full liquid-glass-pill flex items-center justify-center text-white active:scale-90 transition"
            aria-label="Back from Settings"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <h1 className="text-[32px] leading-tight font-black tracking-tight">
            Settings
          </h1>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-white/45 absolute left-4 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search settings"
            className="w-full pl-11 pr-9 py-3 rounded-full bg-white/[0.08] border border-white/10 text-sm text-white placeholder:text-white/45 outline-none focus:border-white/30 transition"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-full hover:bg-white/10"
              aria-label="Clear settings search"
            >
              <X className="w-4 h-4 text-white/60" />
            </button>
          )}
        </div>

        <section className="space-y-2.5">
          <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-white/45 px-1">
            SMART AUTOPLAY
          </div>
          <div className="rounded-3xl bg-white/[0.06] border border-white/10 px-4 py-3.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-semibold">Autoplay</div>
              <div className="text-[11px] text-white/50">
                Keep playing vibe-matched songs automatically when music ends
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                if (onToggleAutoplaySimilar) onToggleAutoplaySimilar();
                else onUpdateSettings({ autoplaySimilar: !settings.autoplaySimilar });
              }}
              className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${
                settings.autoplaySimilar ? 'bg-emerald-500' : 'bg-white/20'
              }`}
              role="switch"
              aria-checked={settings.autoplaySimilar}
              aria-label="Toggle Autoplay in Settings"
            >
              <span
                className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                  settings.autoplaySimilar ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </section>

        <section className="space-y-2.5">
          <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-white/45 px-1">
            CATEGORIES
          </div>

          <div className="rounded-3xl bg-white/[0.06] border border-white/10 divide-y divide-white/[0.07] overflow-hidden">
            {filteredCategories.length === 0 ? (
              <div className="p-6 text-center text-xs text-white/50">
                No settings match &ldquo;{searchQuery}&rdquo;
              </div>
            ) : (
              filteredCategories.map((cat) => {
                const Icon = cat.icon;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={cat.onClick}
                    className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-white/[0.05] transition"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <Icon className="w-5 h-5 text-white/85 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold">{cat.label}</div>
                        <div className="text-[11px] text-white/50 truncate">{cat.subtitle}</div>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-white/40 shrink-0" />
                  </button>
                );
              })
            )}
          </div>
        </section>

        <section className="space-y-2.5">
          <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-white/45 px-1">
            SMART PLAYBACK
          </div>
          <div className="rounded-3xl bg-white/[0.06] border border-white/10 overflow-hidden">
            <button
              type="button"
              onClick={() => onUpdateSettings({ autoplaySimilar: !settings.autoplaySimilar })}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-white/[0.05] transition"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <InfinityIcon className="w-5 h-5 text-[var(--ink-primary)] shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold">Infinite Autoplay</div>
                  <div className="text-[11px] text-white/50">
                    Automatically queue similar tracks when your music finishes
                  </div>
                </div>
              </div>
              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold shrink-0 transition ${
                  settings.autoplaySimilar
                    ? ''
                    : 'bg-white/10 text-white/55 border border-white/10'
                }`}
                style={
                  settings.autoplaySimilar
                    ? { background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }
                    : undefined
                }
              >
                {settings.autoplaySimilar ? 'ON' : 'OFF'}
              </span>
            </button>
          </div>
        </section>

        <section className="space-y-2.5">
          <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-white/45 px-1">
            OFFLINE STORAGE
          </div>
          <div className="rounded-3xl bg-white/[0.06] border border-white/10 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3.5 min-w-0">
              <HardDrive className="w-5 h-5 text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-semibold">Offline Cached Music</div>
                <div className="text-[11px] text-white/55 tabular-nums">
                  {offlineCount} {offlineCount === 1 ? 'track' : 'tracks'} saved · {formattedCacheMb}
                </div>
              </div>
            </div>
            {onClearOfflineCache && offlineCount > 0 && (
              confirmClearCache ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmClearCache(false);
                      void onClearOfflineCache();
                    }}
                    className="min-h-[36px] rounded-full bg-rose-500 px-3 py-1.5 text-xs font-extrabold text-white"
                  >
                    Confirm Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearCache(false)}
                    className="min-h-[36px] rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearCache(true)}
                  className="min-h-[36px] inline-flex items-center gap-1.5 rounded-full bg-white/10 hover:bg-rose-500/25 hover:text-rose-200 px-3.5 py-1.5 text-xs font-bold transition"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear Cache
                </button>
              )
            )}
          </div>
        </section>

        {!Capacitor.isNativePlatform() && !isInstalled && (isInstallable || isIOS) && (
          <section className="space-y-2.5">
            <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-white/45 px-1">
              WEB APP INSTALL
            </div>
            <div className="rounded-3xl bg-white/[0.06] border border-white/10 p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <Download className="w-5 h-5 text-[var(--ink-primary)] shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold">Install SRN App</div>
                  <div className="text-[11px] text-white/55">
                    Launch full-screen with offline cached playback
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (isInstallable) {
                    void install();
                  } else if (isIOS) {
                    setShowIOSGuide(true);
                  }
                }}
                className="min-h-[40px] rounded-full px-4 py-2 text-xs font-extrabold shrink-0"
                style={{ background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }}
              >
                {isIOS ? 'How to Install' : 'Install App'}
              </button>
            </div>
          </section>
        )}
      </div>

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-5"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl liquid-glass-sheet p-5 space-y-3 text-white srn-modal-scale"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-base font-black">Install on iPhone / iPad</h2>
            <p className="text-xs text-white/75 leading-relaxed">
1. Tap the <strong>Share</strong> button in Safari&apos;s toolbar.<br />
2. Scroll down and tap <strong>Add to Home Screen</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full min-h-[40px] rounded-full bg-white text-black text-xs font-extrabold"
            >
              Got it
            </button>
          </div>
        </div>
      )}

      {audioQualityOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-5"
          onClick={() => setAudioQualityOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl liquid-glass-sheet p-5 space-y-4 text-white srn-modal-scale"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sliders className="w-4 h-4 text-[var(--ink-primary)]" />
                <h2 className="text-base font-extrabold">Audio Quality</h2>
              </div>
              <button
                type="button"
                onClick={() => setAudioQualityOpen(false)}
                className="p-1.5 rounded-full bg-white/10 hover:bg-white/20"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              {QUALITY_OPTIONS.map((opt) => {
                const selected = settings.audioQuality === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      const qualityPatch =
                        opt.id === 'studio'
                          ? { spatialEnabled: true, loudnessNormalization: true }
                          : opt.id === 'high'
                          ? { spatialEnabled: false, loudnessNormalization: true }
                          : { spatialEnabled: false, loudnessNormalization: false };
                      onUpdateSettings({ audioQuality: opt.id, ...qualityPatch });
                      setAudioQualityOpen(false);
                    }}
                    className={`w-full p-3.5 rounded-2xl text-left flex items-start justify-between gap-3 transition ${
                      selected
                        ? 'bg-white/[0.12] border border-white/25'
                        : 'bg-white/[0.04] hover:bg-white/[0.08] border border-transparent'
                    }`}
                  >
                    <div>
                      <div className="text-xs font-bold">{opt.label}</div>
                      <div className="text-[11px] text-white/60 leading-snug mt-0.5">{opt.desc}</div>
                    </div>
                    {selected && <Check className="w-4 h-4 text-white shrink-0 mt-0.5" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
