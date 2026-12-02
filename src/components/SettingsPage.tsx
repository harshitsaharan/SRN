import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Cpu,
  Disc3,
  KeyRound,
  Moon,
  Palette,
  PlayCircle,
  Search,
  Sliders,
  User,
  Volume2,
  X,
} from 'lucide-react';
import { AppSettings, AudioQualityTier } from '../types/music';

export type CatalogueFeed = 'youtube' | 'spotify';

interface SettingsPageProps {
  isOpen: boolean;
  catalogueFeed: CatalogueFeed;
  settings: AppSettings;
  spotifyUserName?: string | null;
  userName?: string | null;
  onClose: () => void;
  onChangeCatalogueFeed: (feed: CatalogueFeed) => void;
  onOpenPassStudio: () => void;
  onOpenAccountSpotify: () => void;
  onOpenPlaybackDsp: () => void;
  onOpenAppearance: () => void;
  onOpenSleepTimer: () => void;
  onOpenTelemetry: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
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
  catalogueFeed,
  settings,
  spotifyUserName,
  userName,
  onClose,
  onChangeCatalogueFeed,
  onOpenPassStudio,
  onOpenAccountSpotify,
  onOpenPlaybackDsp,
  onOpenAppearance,
  onOpenSleepTimer,
  onOpenTelemetry,
  onUpdateSettings,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [catalogueModalOpen, setCatalogueModalOpen] = useState(false);
  const [audioQualityOpen, setAudioQualityOpen] = useState(false);

  const q = searchQuery.trim().toLowerCase();

  const categories = useMemo(
    () => [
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
        id: 'account',
        label: 'Account & social',
        subtitle: spotifyUserName
          ? `Spotify connected: ${spotifyUserName}`
          : 'Connect Spotify, switch accounts & ListenBrainz',
        icon: User,
        onClick: () => {
          onClose();
          onOpenAccountSpotify();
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
        subtitle: '10-Band EQ, Sing Karaoke, Automix V2 & speed',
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
      onOpenAccountSpotify,
      onOpenAppearance,
      onOpenPassStudio,
      onOpenPlaybackDsp,
      onOpenSleepTimer,
      onOpenTelemetry,
      settings.audioQuality,
      settings.glassStyle,
      spotifyUserName,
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

  const showCatalogueSection =
    !q ||
    'music catalogue spotify youtube music home search flow'.includes(q);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-40 bg-black text-white overflow-y-auto px-4 sm:px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-28 srn-fade-in">
      <div className="max-w-xl mx-auto space-y-6">
        {/* Top Back Button + Bold Settings Heading (Video Frame 00:01) */}
        <div className="space-y-3 pt-1">
          <button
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

        {/* Search Settings Pill */}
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
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-full hover:bg-white/10"
              aria-label="Clear settings search"
            >
              <X className="w-4 h-4 text-white/60" />
            </button>
          )}
        </div>

        {/* MUSIC CATALOGUE Section */}
        {showCatalogueSection && (
          <section className="space-y-2.5">
            <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-white/45 px-1">
              MUSIC CATALOGUE
            </div>

            <button
              onClick={() => setCatalogueModalOpen(true)}
              className="w-full rounded-2xl bg-white/[0.07] hover:bg-white/[0.11] border border-white/10 p-4 flex items-center justify-between gap-3 text-left transition active:scale-[0.99]"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <Disc3 className="w-5 h-5 text-white/85 shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-bold truncate">
                    Spotify or YouTube Music
                  </div>
                  <div className="text-xs text-white/75 font-semibold mt-0.5">
                    {catalogueFeed === 'spotify' ? 'Spotify' : 'YouTube Music'}
                  </div>
                  <div className="text-[11px] text-white/50 truncate">
                    Where Home and Search come from
                  </div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-white/40 shrink-0" />
            </button>

            <p className="text-[11px] text-white/50 leading-relaxed px-1">
              Where the homepage and the search come from. Flow, Autoplay and more like this come from the active catalogue feed.
            </p>
          </section>
        )}

        {/* CATEGORIES List Section */}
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
      </div>

      {/* Catalogue Picker Dialog (Video Frames 00:00 & 00:02) */}
      {catalogueModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-5"
          onClick={() => setCatalogueModalOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl liquid-glass-sheet p-5 space-y-4 text-white srn-modal-scale"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1">
              <h2 className="text-lg font-extrabold">Catalogue</h2>
              <p className="text-xs text-white/60">
                SRN switches Home &amp; discovery layout immediately.
              </p>
            </div>

            <div className="space-y-2">
              <button
                onClick={() => {
                  onChangeCatalogueFeed('youtube');
                  setCatalogueModalOpen(false);
                }}
                className={`w-full p-3.5 rounded-2xl text-left flex items-start justify-between gap-3 transition ${
                  catalogueFeed === 'youtube'
                    ? 'bg-white/[0.12] border border-white/25'
                    : 'bg-white/[0.04] hover:bg-white/[0.08] border border-transparent'
                }`}
              >
                <div className="space-y-0.5">
                  <div className="text-sm font-bold">YouTube Music</div>
                  <div className="text-[11px] text-white/60 leading-snug">
                    YouTube Music&apos;s own home and catalogue, and its feed for Flow.
                  </div>
                </div>
                {catalogueFeed === 'youtube' && (
                  <Check className="w-4 h-4 text-white shrink-0 mt-1" />
                )}
              </button>

              <button
                onClick={() => {
                  onChangeCatalogueFeed('spotify');
                  setCatalogueModalOpen(false);
                }}
                className={`w-full p-3.5 rounded-2xl text-left flex items-start justify-between gap-3 transition ${
                  catalogueFeed === 'spotify'
                    ? 'bg-white/[0.12] border border-white/25'
                    : 'bg-white/[0.04] hover:bg-white/[0.08] border border-transparent'
                }`}
              >
                <div className="space-y-0.5">
                  <div className="text-sm font-bold">Spotify</div>
                  <div className="text-[11px] text-white/60 leading-snug">
                    Spotify&apos;s own home and catalogue. Signed in, Flow also takes from what you play there.
                  </div>
                </div>
                {catalogueFeed === 'spotify' && (
                  <Check className="w-4 h-4 text-white shrink-0 mt-1" />
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Inline Audio Quality Selector Modal */}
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
