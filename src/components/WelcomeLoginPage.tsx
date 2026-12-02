import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Disc3,
  Eye,
  EyeOff,
  Headphones,
  Layers,
  Lock,
  Pause,
  Play,
  Radio,
  Search,
  ShieldCheck,
  Sparkles,
  User,
  UserCheck,
  Volume2,
  X,
} from 'lucide-react';
import { AudioQualityTier, DataNetworkMode, GlassStyle, Track } from '../types/music';
import { SrnLogo } from './SrnLogo';

export interface UserProfile {
  id?: string;
  name: string;
  handle?: string;
  pin?: string;
  accentColor: string;
  passCode?: string;
  glassStyle?: GlassStyle;
  audioQuality?: AudioQualityTier;
  dataNetworkMode?: DataNetworkMode;
  inkMode?: 'auto' | 'manual';
  favoriteArtists?: string[];
  lastLoginAt?: number;
}

const PROFILES_STORAGE_KEY = 'srn_profiles_v1';

export function loadSavedProfiles(): UserProfile[] {
  try {
    const raw = localStorage.getItem(PROFILES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((p): p is UserProfile => Boolean(p && typeof p.name === 'string' && p.name.trim()));
  } catch {
    return [];
  }
}

export function saveProfileToRegistry(profile: UserProfile): UserProfile[] {
  const existing = loadSavedProfiles();
  const normalizedName = profile.name.trim().toLowerCase();
  const enriched: UserProfile = {
    ...profile,
    id: profile.id || `srn-${normalizedName.replace(/[^a-z0-9]/g, '') || 'listener'}`,
    handle:
      profile.handle ||
      `@${normalizedName.replace(/\s+/g, '').replace(/[^a-z0-9_]/g, '') || 'listener'}`,
    lastLoginAt: Date.now(),
  };
  const filtered = existing.filter(
    (p) =>
      p.id !== enriched.id &&
      p.name.trim().toLowerCase() !== normalizedName
  );
  const updated = [enriched, ...filtered].slice(0, 6);
  try {
    localStorage.setItem(PROFILES_STORAGE_KEY, JSON.stringify(updated));
  } catch {}
  return updated;
}

const VIBE_COLORS = [
  { label: 'Apple Red', hex: '#fa2d48' },
  { label: 'Crimson', hex: '#ff2e63' },
  { label: 'Violet', hex: '#8b5cf6' },
  { label: 'Cyan', hex: '#06b6d4' },
  { label: 'Amber', hex: '#f59e0b' },
];

const CURATED_ARTISTS: { name: string; tag: string; gradient: string }[] = [
  { name: 'Arijit Singh', tag: 'Hindi Soul', gradient: 'from-rose-500 to-amber-500' },
  { name: 'Diljit Dosanjh', tag: 'Punjabi Pop', gradient: 'from-violet-600 to-fuchsia-500' },
  { name: 'Karan Aujla', tag: 'Punjabi Hip-Hop', gradient: 'from-amber-500 to-red-600' },
  { name: 'Sidhu Moose Wala', tag: 'Legend', gradient: 'from-zinc-700 to-rose-700' },
  { name: 'Atif Aslam', tag: 'Romantic', gradient: 'from-sky-500 to-indigo-600' },
  { name: 'AP Dhillon', tag: 'Synth Trap', gradient: 'from-purple-600 to-pink-500' },
  { name: 'Shreya Ghoshal', tag: 'Melodic', gradient: 'from-pink-500 to-rose-400' },
  { name: 'The Weeknd', tag: 'After Hours', gradient: 'from-red-600 to-zinc-900' },
  { name: 'Pritam', tag: 'Bollywood', gradient: 'from-orange-500 to-yellow-500' },
  { name: 'XXXTENTACION', tag: 'Alt Rap', gradient: 'from-slate-700 to-cyan-700' },
  { name: 'Trippie Redd', tag: 'Rage / Melodic', gradient: 'from-indigo-600 to-rose-600' },
  { name: 'Shubh', tag: 'Punjabi Wave', gradient: 'from-emerald-500 to-teal-700' },
  { name: 'Yo Yo Honey Singh', tag: 'Party', gradient: 'from-fuchsia-600 to-orange-500' },
  { name: 'Eminem', tag: 'Lyricist', gradient: 'from-zinc-600 to-stone-900' },
  { name: 'Arjan Dhillon', tag: 'Poetic', gradient: 'from-teal-600 to-blue-700' },
];

const QUALITY_TIERS: {
  id: AudioQualityTier;
  title: string;
  desc: string;
  ceiling: string;
  rate: string;
}[] = [
  {
    id: 'studio',
    title: 'SRN Studio Spatial',
    desc: 'Wide stereo stage, 32-bit DSP limiter & loudness normalization',
    ceiling: '~320 kbps + DSP',
    rate: '~260 MB/hr',
  },
  {
    id: 'high',
    title: 'Hi-Res Direct 320K',
    desc: 'Direct AAC 320kbps catalog stream with flat uncolored tone',
    ceiling: '~320 kbps Direct',
    rate: '~150 MB/hr',
  },
  {
    id: 'saver',
    title: 'Smooth Balanced',
    desc: 'Fast buffering & lighter cellular footprint for travel',
    ceiling: '~128 kbps Adaptive',
    rate: '~60 MB/hr',
  },
];

function computePassCode(name: string): string {
  const clean = (name.trim() || 'SRN').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'SRN';
  let hash = 0;
  for (let i = 0; i < clean.length; i++) {
    hash = (hash * 31 + clean.charCodeAt(i)) >>> 0;
  }
  const partA = clean.slice(0, 3).padEnd(3, 'X');
  const partB = hash.toString(36).toUpperCase().slice(0, 3).padEnd(3, '9');
  return `${partA}-${partB}-26`;
}

function buildMatrixDots(seed: string): boolean[] {
  const dots: boolean[] = [];
  let h = 2166136261;
  const s = seed || 'SRN';
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  for (let i = 0; i < 25; i++) {
    h ^= i + 17;
    h = Math.imul(h, 16777619);
    dots.push(((h >>> 3) & 1) === 1);
  }
  return dots;
}

interface WelcomeLoginPageProps {
  initialName?: string;
  initialAccent?: string;
  initialGlassStyle?: GlassStyle;
  initialAudioQuality?: AudioQualityTier;
  initialDataMode?: DataNetworkMode;
  initialInkMode?: 'auto' | 'manual';
  initialFavoriteArtists?: string[];
  previewTrack?: Track | null;
  startMode?: 'login' | 'studio';
  onComplete: (profile: UserProfile) => void;
  onCancel?: () => void;
}

const TOTAL_STEPS = 5;

export const WelcomeLoginPage: React.FC<WelcomeLoginPageProps> = ({
  initialName = '',
  initialAccent = '#fa2d48',
  initialGlassStyle = 'liquid',
  initialAudioQuality = 'studio',
  initialDataMode = 'wifi',
  initialInkMode = 'auto',
  initialFavoriteArtists = [],
  previewTrack = null,
  startMode = 'login',
  onComplete,
  onCancel,
}) => {
  const [mode, setMode] = useState<'login' | 'studio'>(startMode);
  const [step, setStep] = useState(0);
  const [name, setName] = useState(initialName);
  const [pin, setPin] = useState('');
  const [pinLockEnabled, setPinLockEnabled] = useState(false);
  const [showPin, setShowPin] = useState(false);
  const [selectedSavedProfile, setSelectedSavedProfile] = useState<UserProfile | null>(null);
  const [savedProfiles, setSavedProfiles] = useState<UserProfile[]>(() => loadSavedProfiles());

  const [accent, setAccent] = useState(initialAccent);
  const [glassStyle, setGlassStyle] = useState<GlassStyle>(initialGlassStyle);
  const [audioQuality, setAudioQuality] = useState<AudioQualityTier>(initialAudioQuality);
  const [dataMode, setDataMode] = useState<DataNetworkMode>(initialDataMode);
  const [inkMode, setInkMode] = useState<'auto' | 'manual'>(initialInkMode);
  const [pickedArtists, setPickedArtists] = useState<string[]>(initialFavoriteArtists);
  const [artistQuery, setArtistQuery] = useState('');
  const [previewPlaying, setPreviewPlaying] = useState(true);
  const [error, setError] = useState('');
  const [entering, setEntering] = useState(false);

  useEffect(() => {
    setMode(startMode);
  }, [startMode]);

  const trimmed = name.trim();
  const displayName = trimmed || 'Listener';
  const liveHandle = `@${displayName.toLowerCase().replace(/\s+/g, '').replace(/[^a-z0-9_]/g, '') || 'listener'}`;
  const passCode = useMemo(() => computePassCode(displayName), [displayName]);
  const matrixDots = useMemo(() => buildMatrixDots(displayName), [displayName]);

  const matchedExisting = useMemo(() => {
    const clean = trimmed.toLowerCase();
    if (!clean) return null;
    return (
      savedProfiles.find(
        (p) =>
          p.name.trim().toLowerCase() === clean ||
          (p.handle && p.handle.toLowerCase() === clean)
      ) ?? null
    );
  }, [savedProfiles, trimmed]);

  const filteredArtists = useMemo(() => {
    const q = artistQuery.trim().toLowerCase();
    if (!q) return CURATED_ARTISTS;
    return CURATED_ARTISTS.filter(
      (a) => a.name.toLowerCase().includes(q) || a.tag.toLowerCase().includes(q)
    );
  }, [artistQuery]);

  const selectedTierMeta =
    QUALITY_TIERS.find((t) => t.id === audioQuality) ?? QUALITY_TIERS[0];

  const toggleArtist = (artistName: string) => {
    setPickedArtists((prev) =>
      prev.includes(artistName)
        ? prev.filter((a) => a !== artistName)
        : prev.length >= 12
        ? prev
        : [...prev, artistName]
    );
  };

  const commitLogin = (profile: UserProfile) => {
    setEntering(true);
    const updated = saveProfileToRegistry(profile);
    setSavedProfiles(updated);
    window.setTimeout(() => {
      onComplete(profile);
    }, 240);
  };

  const finishSetup = (overrideName?: string) => {
    const finalName = (overrideName ?? displayName).slice(0, 28) || 'Listener';
    const cleanPin = pin.replace(/\D/g, '').slice(0, 4);
    commitLogin({
      name: finalName,
      handle: `@${finalName.toLowerCase().replace(/\s+/g, '').replace(/[^a-z0-9_]/g, '') || 'listener'}`,
      pin: pinLockEnabled && cleanPin.length === 4 ? cleanPin : undefined,
      accentColor: accent,
      passCode: computePassCode(finalName),
      glassStyle,
      audioQuality,
      dataNetworkMode: dataMode,
      inkMode,
      favoriteArtists: pickedArtists,
    });
  };

  const handleQuickSignIn = () => {
    if (!trimmed) {
      setError('Enter your name or @handle to sign in (or tap Guest)');
      return;
    }

    const target = selectedSavedProfile || matchedExisting;
    const cleanPin = pin.replace(/\D/g, '').slice(0, 4);

    if (target?.pin && target.pin !== cleanPin) {
      setPinLockEnabled(true);
      setError(`Enter 4-digit PIN for ${target.name} to unlock`);
      return;
    }

    if (target) {
      commitLogin({
        ...target,
        accentColor: accent || target.accentColor,
      });
      return;
    }

    if (pinLockEnabled && cleanPin.length > 0 && cleanPin.length < 4) {
      setError('Studio PIN must be 4 digits');
      return;
    }

    finishSetup();
  };

  const handlePickSavedProfile = (profile: UserProfile) => {
    setError('');
    setName(profile.name);
    setAccent(profile.accentColor || '#fa2d48');
    if (profile.glassStyle) setGlassStyle(profile.glassStyle);
    if (profile.audioQuality) setAudioQuality(profile.audioQuality);
    if (profile.favoriteArtists) setPickedArtists(profile.favoriteArtists);

    if (profile.pin) {
      setSelectedSavedProfile(profile);
      setPinLockEnabled(true);
      setPin('');
    } else {
      commitLogin(profile);
    }
  };

  const handleNext = () => {
    if (step === 0 && !trimmed) {
      setError('Enter your name for your SRN Pass (or tap Skip)');
      return;
    }
    if (step < TOTAL_STEPS - 1) {
      setStep((s) => s + 1);
    } else {
      finishSetup();
    }
  };

  const StepIcon =
    step === 0
      ? User
      : step === 1
      ? Layers
      : step === 2
      ? Volume2
      : step === 3
      ? Sparkles
      : Check;

  return (
    <div
      data-glass={glassStyle}
      className={`fixed inset-0 z-50 flex flex-col justify-between px-4 sm:px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))] overflow-y-auto bg-[#04050b] text-white transition-opacity duration-300 ${
        entering ? 'opacity-0 scale-[1.02]' : 'srn-fade-in'
      }`}
    >
      {/* Animated Aurora Backdrop Orbs & Atmospheric Grid */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div
          className="absolute -top-24 -left-20 w-80 h-80 rounded-full blur-3xl opacity-45 srn-aura-orb"
          style={{ background: `radial-gradient(circle, ${accent}cc 0%, transparent 72%)` }}
        />
        <div
          className="absolute top-1/3 -right-24 w-80 h-80 rounded-full blur-3xl opacity-35 srn-aura-orb-reverse"
          style={{ background: 'radial-gradient(circle, rgba(139,92,246,0.85) 0%, transparent 70%)' }}
        />
        <div
          className="absolute -bottom-24 left-1/4 w-72 h-72 rounded-full blur-3xl opacity-25 srn-aura-orb"
          style={{ background: 'radial-gradient(circle, rgba(6,182,212,0.8) 0%, transparent 72%)' }}
        />
        <div
          className="absolute inset-0 opacity-[0.06]"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(255,255,255,0.22) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.22) 1px, transparent 1px)',
            backgroundSize: '42px 42px',
          }}
        />
      </div>

      {/* ========================================================
          MODE A: CINEMATIC LOGIN & ACCOUNT PORTAL
         ======================================================== */}
      {mode === 'login' ? (
        <div className="relative z-10 w-full max-w-md mx-auto flex-1 flex flex-col justify-between py-2">
          {/* Top Bar */}
          <div className="flex items-center justify-between">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/[0.07] border border-white/15 text-[10px] font-extrabold uppercase tracking-[0.2em] text-white/85">
              <span className="flex items-end gap-[2px] h-3">
                <span className="w-[2px] h-2 bg-rose-400 rounded-full srn-eq-bar" />
                <span className="w-[2px] h-3 bg-white rounded-full srn-eq-bar" style={{ animationDelay: '0.18s' }} />
                <span className="w-[2px] h-2.5 bg-cyan-300 rounded-full srn-eq-bar" style={{ animationDelay: '0.35s' }} />
              </span>
              <span>SRN Audio OS</span>
            </div>

            {onCancel ? (
              <button
                type="button"
                onClick={onCancel}
                className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/85 active:scale-90 transition"
                aria-label="Close login"
              >
                <X className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => finishSetup('Guest')}
                className="px-3 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 text-[11px] font-bold text-white/75 hover:text-white transition"
              >
                Guest Mode
              </button>
            )}
          </div>

          {/* Center Hero Stage */}
          <div className="my-auto py-4 space-y-5">
            {/* Hero Logo & Kinetic Title */}
            <div className="text-center space-y-3 srn-fade-in">
              <div className="relative inline-flex items-center justify-center">
                <div
                  className="absolute inset-[-14px] rounded-full blur-xl opacity-65 srn-breath-glow"
                  style={{ background: `radial-gradient(circle, ${accent}aa, rgba(6,182,212,0.45))` }}
                />
                <div className="relative p-2.5 rounded-[34px] liquid-glass-pill shadow-2xl srn-float-soft">
                  <SrnLogo size={72} animated playing />
                </div>
              </div>

              <div className="space-y-1">
                <h1 className="text-3xl sm:text-4xl font-black tracking-tight bg-gradient-to-r from-white via-rose-100 to-cyan-200 bg-clip-text text-transparent">
                  Sign in to SRN
                </h1>
                <p className="text-xs sm:text-sm text-white/65 max-w-xs mx-auto leading-relaxed">
                  320K catalog streaming, Spatial 10-band DSP &amp; Synced Lyrics crafted around your vibe.
                </p>
              </div>
            </div>

            {/* Saved On-Device Listener Quick Switcher */}
            {savedProfiles.length > 0 && (
              <div className="space-y-2 srn-fade-in srn-stagger-1">
                <div className="flex items-center justify-between px-1 text-[10px] font-bold uppercase tracking-widest text-white/55">
                  <span>Saved Listener Passes</span>
                  <span>1-Tap Sign In</span>
                </div>
                <div className="flex gap-2.5 overflow-x-auto pb-1">
                  {savedProfiles.map((p) => {
                    const isSelected = selectedSavedProfile?.name === p.name;
                    return (
                      <button
                        key={p.id || p.name}
                        type="button"
                        onClick={() => handlePickSavedProfile(p)}
                        className={`shrink-0 flex items-center gap-2.5 px-3 py-2 rounded-2xl border text-left srn-card-interactive ${
                          isSelected
                            ? 'bg-white/15 border-white/45 shadow-lg'
                            : 'bg-white/[0.06] border-white/12 hover:bg-white/[0.11]'
                        }`}
                      >
                        <div
                          className="w-8 h-8 rounded-full flex items-center justify-center font-black text-xs text-white shadow ring-1 ring-white/25"
                          style={{ background: p.accentColor || '#fa2d48' }}
                        >
                          {p.name[0]?.toUpperCase() || 'S'}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-bold flex items-center gap-1.5 truncate max-w-[110px]">
                            <span className="truncate">{p.name}</span>
                            {p.pin && <Lock className="w-3 h-3 text-amber-300 shrink-0" />}
                          </div>
                          <div className="text-[10px] font-mono text-white/50">
                            {p.passCode || computePassCode(p.name)}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Main Liquid Glass Login Card */}
            <div className="rounded-3xl liquid-glass-sheet srn-shimmer-card p-5 space-y-4 srn-fade-in srn-stagger-2">
              {/* Segmented Sign In vs Create New Studio Pass */}
              <div className="grid grid-cols-2 p-1 rounded-full bg-black/45 border border-white/12 text-xs font-bold">
                <div className="py-2 rounded-full bg-white text-black shadow text-center flex items-center justify-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>Quick Sign In</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setStep(0);
                    setMode('studio');
                  }}
                  className="py-2 rounded-full text-white/75 hover:text-white transition flex items-center justify-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Studio Setup</span>
                </button>
              </div>

              {/* Listener Name / Handle Input */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-semibold text-white/65 px-1">
                  <span>Listener Name or @handle</span>
                  <span className="font-mono text-[10px] text-white/45">{liveHandle}</span>
                </div>
                <div className="relative">
                  <User className="w-4 h-4 text-white/45 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    maxLength={28}
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      setSelectedSavedProfile(null);
                      if (error) setError('');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleQuickSignIn();
                    }}
                    placeholder="Enter your name (e.g. Saharan)..."
                    className="w-full pl-10 pr-4 py-3 rounded-2xl bg-black/40 border border-white/20 text-white placeholder:text-white/35 text-sm font-bold outline-none focus:border-white/60 transition"
                  />
                </div>
              </div>

              {/* Optional Studio PIN Lock */}
              <div className="space-y-2">
                <div className="flex items-center justify-between px-1">
                  <button
                    type="button"
                    onClick={() => {
                      setPinLockEnabled((v) => !v);
                      setError('');
                    }}
                    className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-white/70 hover:text-white transition"
                  >
                    <Lock className="w-3.5 h-3.5 text-white/60" />
                    <span>
                      {selectedSavedProfile?.pin || matchedExisting?.pin
                        ? 'Enter 4-digit Profile PIN'
                        : pinLockEnabled
                        ? 'Studio Pass PIN Lock (Enabled)'
                        : 'Protect with 4-digit PIN (Optional)'}
                    </span>
                  </button>
                  {!selectedSavedProfile?.pin && !matchedExisting?.pin && (
                    <span className="text-[10px] text-white/40 font-mono">
                      {pinLockEnabled ? 'LOCKED' : 'OPEN'}
                    </span>
                  )}
                </div>

                {(pinLockEnabled || selectedSavedProfile?.pin || matchedExisting?.pin) && (
                  <div className="relative srn-fade-in">
                    <ShieldCheck className="w-4 h-4 text-white/45 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPin ? 'text' : 'password'}
                      inputMode="numeric"
                      maxLength={4}
                      value={pin}
                      onChange={(e) => {
                        setPin(e.target.value.replace(/\D/g, '').slice(0, 4));
                        if (error) setError('');
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleQuickSignIn();
                      }}
                      placeholder="•••• (4-digit PIN)"
                      className="w-full pl-10 pr-10 py-2.5 rounded-2xl bg-black/40 border border-white/20 text-white tracking-[0.4em] font-mono text-sm outline-none focus:border-white/60 transition"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPin((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-white/50 hover:text-white p-1"
                      aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                    >
                      {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                )}
              </div>

              {error && (
                <div className="px-3 py-2 rounded-xl bg-rose-500/20 border border-rose-400/35 text-xs text-rose-200 font-semibold srn-fade-in">
                  {error}
                </div>
              )}

              {/* Accent Vibe Swatches */}
              <div className="flex items-center justify-between px-1 pt-0.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-white/55">
                  Vibe Glow
                </span>
                <div className="flex items-center gap-2">
                  {VIBE_COLORS.map((c) => {
                    const selected = accent.toLowerCase() === c.hex.toLowerCase();
                    return (
                      <button
                        key={c.hex}
                        type="button"
                        onClick={() => setAccent(c.hex)}
                        aria-label={c.label}
                        className={`w-6 h-6 rounded-full flex items-center justify-center transition-transform ${
                          selected ? 'scale-125 ring-2 ring-white shadow-lg' : 'opacity-70 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: c.hex }}
                      >
                        {selected && <Check className="w-3 h-3 text-white stroke-[3]" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Enter SRN CTA */}
              <button
                type="button"
                onClick={handleQuickSignIn}
                className="w-full py-3.5 px-5 rounded-full text-white font-extrabold text-sm shadow-xl flex items-center justify-center gap-2 srn-card-interactive"
                style={{
                  background: `linear-gradient(135deg, ${accent}, #8b5cf6)`,
                  boxShadow: `0 12px 28px -6px ${accent}99`,
                }}
              >
                <Headphones className="w-4 h-4" />
                <span>Enter SRN Studio</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Footer Studio Customizer Trigger */}
          <div className="text-center space-y-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setError('');
                setStep(0);
                setMode('studio');
              }}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-white/75 hover:text-white transition"
            >
              <Sparkles className="w-3.5 h-3.5 text-cyan-300" />
              <span>Customize Liquid Glass, Audio Engine &amp; Favorite Artists</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <div className="text-[10px] text-white/40 font-medium">
              Stored privately on this device • Zero tracking • Always free
            </div>
          </div>
        </div>
      ) : (
        /* ========================================================
           MODE B: 5-STEP SRN STUDIO & HOLOGRAPHIC PASS CUSTOMIZER
           ======================================================== */
        <div className="relative z-10 flex-1 flex flex-col justify-between">
          {/* Top Bar: Back + Stepped Progress Dots + Close/Skip */}
          <div className="w-full max-w-md mx-auto flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => {
                if (step > 0) {
                  setStep((s) => s - 1);
                } else {
                  setMode('login');
                }
              }}
              className="w-9 h-9 rounded-full flex items-center justify-center transition bg-white/10 hover:bg-white/20 text-white active:scale-90"
              aria-label="Back"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>

            {/* Interactive Progress Dots */}
            <div className="flex items-center gap-1.5" role="tablist" aria-label="Setup steps">
              {Array.from({ length: TOTAL_STEPS }).map((_, idx) => {
                const active = idx === step;
                const passed = idx < step;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      if (idx <= step || trimmed) setStep(idx);
                    }}
                    aria-label={`Step ${idx + 1}`}
                    className={`h-1.5 rounded-full transition-all duration-300 ${
                      active ? 'w-7 bg-white' : passed ? 'w-2 bg-white/70' : 'w-1.5 bg-white/25'
                    }`}
                  />
                );
              })}
            </div>

            {onCancel ? (
              <button
                type="button"
                onClick={onCancel}
                className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/80 transition"
                aria-label="Close setup"
              >
                <X className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => finishSetup('Listener')}
                className="px-2.5 py-1 rounded-full text-[11px] font-semibold text-white/60 hover:text-white transition"
              >
                Skip
              </button>
            )}
          </div>

          {/* Center Content Container */}
          <div className="w-full max-w-md mx-auto flex-1 flex flex-col justify-center py-4 space-y-5">
            {/* Badge Icon */}
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-full bg-white text-black flex items-center justify-center shadow-lg">
                <StepIcon className="w-5 h-5" />
              </div>
              <span className="text-[11px] font-bold uppercase tracking-widest px-2.5 py-1 rounded-full bg-white/10 text-white/75">
                SRN Studio Setup
              </span>
            </div>

            {/* STEP 0: Identity & Live SRN Listener Pass */}
            {step === 0 && (
              <div className="space-y-5 srn-fade-in">
                <div className="space-y-1.5">
                  <h1 className="text-3xl font-black tracking-tight leading-tight">
                    What should SRN call you?
                  </h1>
                  <p className="text-xs sm:text-sm text-white/65 leading-relaxed">
                    Stored locally on your device — personalizes your Home flow, greetings, and Listener Pass.
                  </p>
                </div>

                {/* Interactive Metallic SRN Listener Pass Card */}
                <div
                  className="relative rounded-3xl srn-shimmer-card p-5 shadow-2xl border border-white/25 flex gap-4 items-stretch"
                  style={{
                    background: `linear-gradient(135deg, #161426 0%, ${accent}cc 55%, #3b1d68 100%)`,
                  }}
                >
                  {/* Left Perforated Stub */}
                  <div className="pr-4 border-r border-dashed border-white/25 flex flex-col justify-between items-center shrink-0">
                    <span className="text-[9px] font-mono tracking-[0.22em] uppercase text-white/60 [writing-mode:vertical-rl] rotate-180">
                      SRN PASS
                    </span>
                    <div className="grid grid-cols-5 gap-1 my-2">
                      {matrixDots.map((on, idx) => (
                        <span
                          key={idx}
                          className={`w-1.5 h-1.5 rounded-[2px] ${
                            on ? 'bg-white/90' : 'bg-white/15'
                          }`}
                        />
                      ))}
                    </div>
                    <span className="text-[8px] font-mono text-white/55">THIS DEVICE</span>
                  </div>

                  {/* Main Pass Body */}
                  <div className="flex-1 min-w-0 flex flex-col justify-between gap-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <SrnLogo size={24} animated className="shrink-0" />
                        <span className="text-[11px] font-extrabold tracking-[0.2em] uppercase">
                          SRN AUDIO
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-white/65">{passCode}</span>
                    </div>

                    <div className="text-2xl font-black tracking-tight truncate drop-shadow">
                      {displayName}
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-[10px] pt-1">
                      <div>
                        <div className="uppercase tracking-wider text-white/55 text-[8px]">Pass No.</div>
                        <div className="font-mono font-bold truncate">{passCode}</div>
                      </div>
                      <div>
                        <div className="uppercase tracking-wider text-white/55 text-[8px]">Glass</div>
                        <div className="font-bold capitalize">{glassStyle}</div>
                      </div>
                      <div>
                        <div className="uppercase tracking-wider text-white/55 text-[8px]">Member</div>
                        <div className="font-bold">2026</div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Name Input */}
                <div className="space-y-2">
                  <input
                    type="text"
                    autoFocus
                    maxLength={28}
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (error) setError('');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleNext();
                    }}
                    placeholder="Enter your name (e.g. Saharan)..."
                    className="w-full px-4 py-3.5 rounded-2xl bg-white/[0.1] border border-white/20 text-white placeholder:text-white/40 text-sm font-bold outline-none focus:border-white/50 transition"
                  />
                  {error && <p className="text-xs text-rose-300 font-semibold">{error}</p>}
                </div>

                {/* Compact Accent Glow Dots */}
                <div className="flex items-center justify-between px-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-white/65">
                    Studio Accent
                  </span>
                  <div className="flex items-center gap-2.5">
                    {VIBE_COLORS.map((c) => {
                      const selected = accent.toLowerCase() === c.hex.toLowerCase();
                      return (
                        <button
                          key={c.hex}
                          type="button"
                          onClick={() => setAccent(c.hex)}
                          aria-label={c.label}
                          className={`w-7 h-7 rounded-full flex items-center justify-center transition-transform ${
                            selected ? 'scale-125 ring-2 ring-white shadow-lg' : 'opacity-70 hover:opacity-100'
                          }`}
                          style={{ backgroundColor: c.hex }}
                        >
                          {selected && <Check className="w-3.5 h-3.5 text-white stroke-[3]" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* STEP 1: Liquid Glass vs Frosted Glass Studio ("Make it yours") */}
            {step === 1 && (
              <div className="space-y-4 srn-fade-in">
                <div className="space-y-1">
                  <h1 className="text-3xl font-black tracking-tight">Make it yours</h1>
                  <p className="text-xs sm:text-sm text-white/65">
                    Choose between refractive <strong>Liquid Glass</strong> and silky <strong>Frosted Glass</strong> — applies live across SRN.
                  </p>
                </div>

                {/* Live Interactive Glass Preview Card */}
                <div
                  className={`rounded-3xl p-4 sm:p-5 space-y-4 transition-all duration-300 ${
                    glassStyle === 'liquid' ? 'srn-preview-liquid srn-shimmer-card' : 'srn-preview-frosted'
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px] font-extrabold tracking-[0.18em] uppercase">
                    <span className="text-white/75">NOW PLAYING</span>
                    <span className="px-2.5 py-0.5 rounded-full bg-black/45 border border-white/20 text-white">
                      {glassStyle === 'liquid' ? 'LIQUID GLASS' : 'FROSTED'}
                    </span>
                  </div>

                  <div className="flex items-center gap-3.5">
                    {previewTrack?.coverUrl ? (
                      <img
                        src={previewTrack.coverUrl}
                        alt={previewTrack.title}
                        className={`w-16 h-16 rounded-full object-cover shadow-xl ring-1 ring-white/20 srn-spin-slow ${
                          previewPlaying ? '' : 'srn-spin-paused'
                        }`}
                      />
                    ) : (
                      <div
                        className="w-16 h-16 rounded-2xl shadow-xl flex items-center justify-center ring-1 ring-white/20"
                        style={{ background: `linear-gradient(135deg, ${accent}, #4f46e5)` }}
                      >
                        <Disc3 className={`w-8 h-8 text-white srn-spin-slow ${previewPlaying ? '' : 'srn-spin-paused'}`} />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-base font-black truncate">
                        {previewTrack?.title || 'SRN Midnight Reference'}
                      </div>
                      <div className="text-xs text-white/65 truncate">
                        {previewTrack?.artist || '320kbps Spatial Mix'}
                      </div>
                    </div>
                  </div>

                  <div className="h-1 rounded-full bg-white/20 overflow-hidden">
                    <div
                      className="h-full w-2/5 rounded-full transition-colors"
                      style={{ backgroundColor: inkMode === 'manual' ? accent : '#ffffff' }}
                    />
                  </div>

                  <div className="flex items-center justify-center gap-6">
                    <Radio className="w-4 h-4 text-white/65" />
                    <button
                      type="button"
                      onClick={() => setPreviewPlaying((p) => !p)}
                      className="w-11 h-11 rounded-full bg-white text-black flex items-center justify-center shadow-lg active:scale-95 transition"
                      aria-label="Toggle preview playback"
                    >
                      {previewPlaying ? (
                        <Pause className="w-5 h-5 fill-current" />
                      ) : (
                        <Play className="w-5 h-5 fill-current ml-0.5" />
                      )}
                    </button>
                    <Sparkles className="w-4 h-4 text-white/65" />
                  </div>
                </div>

                {/* Liquid Glass vs Frosted Glass Switch Cards */}
                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => setGlassStyle('liquid')}
                    className={`w-full rounded-2xl p-3.5 flex items-center justify-between gap-3 text-left srn-card-interactive ${
                      glassStyle === 'liquid'
                        ? 'srn-preview-liquid ring-1 ring-white/40'
                        : 'bg-white/[0.06] border border-white/12 hover:bg-white/[0.1]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-bold">Liquid Glass</div>
                      <div className="text-[11px] text-white/65">
                        Specular edge sheen &amp; translucent depth across docks and players.
                      </div>
                    </div>
                    <div
                      className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 ${
                        glassStyle === 'liquid' ? 'bg-white' : 'bg-white/20'
                      }`}
                    >
                      <div
                        className={`w-5 h-5 rounded-full transition-transform ${
                          glassStyle === 'liquid' ? 'translate-x-5 bg-black' : 'translate-x-0 bg-white'
                        }`}
                      />
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setGlassStyle('frosted')}
                    className={`w-full rounded-2xl p-3.5 flex items-center justify-between gap-3 text-left srn-card-interactive ${
                      glassStyle === 'frosted'
                        ? 'srn-preview-frosted ring-1 ring-white/40'
                        : 'bg-white/[0.06] border border-white/12 hover:bg-white/[0.1]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-bold">Frosted Glass</div>
                      <div className="text-[11px] text-white/65">
                        Diffused matte satin blur for zero glare and buttery smooth FPS.
                      </div>
                    </div>
                    <div
                      className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 ${
                        glassStyle === 'frosted' ? 'bg-white' : 'bg-white/20'
                      }`}
                    >
                      <div
                        className={`w-5 h-5 rounded-full transition-transform ${
                          glassStyle === 'frosted' ? 'translate-x-5 bg-black' : 'translate-x-0 bg-white'
                        }`}
                      />
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setInkMode((m) => (m === 'auto' ? 'manual' : 'auto'))}
                    className="w-full rounded-2xl p-3.5 bg-white/[0.06] border border-white/12 hover:bg-white/[0.1] flex items-center justify-between gap-3 text-left srn-card-interactive"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-bold">Adaptive Artwork Ink</div>
                      <div className="text-[11px] text-white/65">
                        {inkMode === 'auto'
                          ? 'Buttons & glows automatically pull colors from album covers.'
                          : `Locked to your custom ${accent} studio accent.`}
                      </div>
                    </div>
                    <div
                      className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 ${
                        inkMode === 'auto' ? 'bg-white' : 'bg-white/20'
                      }`}
                    >
                      <div
                        className={`w-5 h-5 rounded-full transition-transform ${
                          inkMode === 'auto' ? 'translate-x-5 bg-black' : 'translate-x-0 bg-white'
                        }`}
                      />
                    </div>
                  </button>
                </div>
              </div>
            )}

            {/* STEP 2: Audio Sound Ceiling ("How should it sound?") */}
            {step === 2 && (
              <div className="space-y-4 srn-fade-in">
                <div className="space-y-1">
                  <h1 className="text-3xl font-black tracking-tight">How should it sound?</h1>
                  <p className="text-xs sm:text-sm text-white/65">
                    Pick your default SRN playback quality and DSP headroom.
                  </p>
                </div>

                {/* Data Ceiling Card + Wi-Fi / Mobile Toggle */}
                <div className="rounded-3xl liquid-glass-sheet p-4 sm:p-5 space-y-3.5">
                  <div>
                    <div className="text-2xl font-black tracking-tight">{selectedTierMeta.rate}</div>
                    <div className="text-xs text-white/65">{selectedTierMeta.ceiling}</div>
                  </div>

                  <div className="grid grid-cols-2 p-1 rounded-full bg-black/45 border border-white/15 text-xs font-bold">
                    <button
                      type="button"
                      onClick={() => setDataMode('wifi')}
                      className={`py-2 rounded-full transition ${
                        dataMode === 'wifi' ? 'bg-white text-black shadow' : 'text-white/65'
                      }`}
                    >
                      Wi-Fi
                    </button>
                    <button
                      type="button"
                      onClick={() => setDataMode('cellular')}
                      className={`py-2 rounded-full transition ${
                        dataMode === 'cellular' ? 'bg-white text-black shadow' : 'text-white/65'
                      }`}
                    >
                      Mobile data
                    </button>
                  </div>
                </div>

                {/* Quality Tier Selector Cards */}
                <div className="rounded-3xl liquid-glass-sheet divide-y divide-white/10 overflow-hidden">
                  {QUALITY_TIERS.map((tier) => {
                    const selected = audioQuality === tier.id;
                    return (
                      <button
                        key={tier.id}
                        type="button"
                        onClick={() => setAudioQuality(tier.id)}
                        className={`w-full p-4 flex items-center justify-between gap-3 text-left transition ${
                          selected ? 'bg-white/[0.1]' : 'hover:bg-white/[0.05]'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-bold">{tier.title}</div>
                          <div className="text-[11px] text-white/60 leading-snug">{tier.desc}</div>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0">
                          <span className="text-[11px] font-mono text-white/65">{tier.rate}</span>
                          <span
                            className={`w-6 h-6 rounded-full flex items-center justify-center border transition ${
                              selected ? 'bg-white text-black border-white' : 'border-white/25 bg-white/5'
                            }`}
                          >
                            {selected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* STEP 3: Favorite Artists Picker */}
            {step === 3 && (
              <div className="space-y-4 srn-fade-in">
                <div className="space-y-1">
                  <h1 className="text-3xl font-black tracking-tight">Who do you already love?</h1>
                  <p className="text-xs sm:text-sm text-white/65">
                    Pick a few favorites and SRN will personalize your Home spotlights &amp; mixes.
                  </p>
                </div>

                <div className="relative">
                  <Search className="w-4 h-4 text-white/45 absolute left-4 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={artistQuery}
                    onChange={(e) => setArtistQuery(e.target.value)}
                    placeholder="Search artists..."
                    className="w-full pl-10 pr-4 py-3 rounded-full bg-white/[0.1] border border-white/15 text-sm font-medium text-white placeholder:text-white/45 outline-none focus:border-white/45"
                  />
                </div>

                {pickedArtists.length > 0 && (
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex gap-1.5 overflow-x-auto pb-1">
                      {pickedArtists.map((a) => (
                        <button
                          key={a}
                          type="button"
                          onClick={() => toggleArtist(a)}
                          className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/15 border border-white/20 text-[11px] font-semibold"
                        >
                          <span>{a}</span>
                          <X className="w-3 h-3 opacity-70" />
                        </button>
                      ))}
                    </div>
                    <span className="shrink-0 text-white/60 font-mono">{pickedArtists.length} picked</span>
                  </div>
                )}

                <div className="grid grid-cols-3 gap-3 max-h-[250px] overflow-y-auto pr-1 py-1">
                  {filteredArtists.map((artist) => {
                    const picked = pickedArtists.includes(artist.name);
                    return (
                      <button
                        key={artist.name}
                        type="button"
                        onClick={() => toggleArtist(artist.name)}
                        className="flex flex-col items-center gap-1.5 text-center group"
                      >
                        <div
                          className={`relative w-20 h-20 rounded-full flex items-center justify-center bg-gradient-to-br ${artist.gradient} shadow-lg transition-transform ${
                            picked ? 'ring-2 ring-white scale-95' : 'opacity-85 group-hover:opacity-100 group-hover:scale-105'
                          }`}
                        >
                          <span className="text-xl font-black text-white/95 drop-shadow">
                            {artist.name
                              .split(' ')
                              .map((w) => w[0])
                              .slice(0, 2)
                              .join('')}
                          </span>
                          {picked && (
                            <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-white text-black flex items-center justify-center shadow">
                              <Check className="w-3.5 h-3.5 stroke-[3]" />
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] font-bold leading-tight line-clamp-1">
                          {artist.name}
                        </span>
                      </button>
                    );
                  })}

                  {artistQuery.trim().length >= 2 &&
                    !filteredArtists.some(
                      (a) => a.name.toLowerCase() === artistQuery.trim().toLowerCase()
                    ) && (
                      <button
                        type="button"
                        onClick={() => {
                          toggleArtist(artistQuery.trim());
                          setArtistQuery('');
                        }}
                        className="flex flex-col items-center gap-1.5 text-center"
                      >
                        <div className="w-20 h-20 rounded-full flex items-center justify-center bg-white/15 border border-dashed border-white/40">
                          <span className="text-xs font-extrabold px-2 truncate">
                            + Add
                          </span>
                        </div>
                        <span className="text-[11px] font-bold truncate max-w-full">
                          {artistQuery.trim()}
                        </span>
                      </button>
                    )}
                </div>
              </div>
            )}

            {/* STEP 4: Summary Screen ("You're all set") */}
            {step === 4 && (
              <div className="space-y-5 srn-fade-in">
                <div className="space-y-1.5">
                  <h1 className="text-3xl font-black tracking-tight">
                    You&apos;re all set, {displayName}
                  </h1>
                  <p className="text-xs sm:text-sm text-white/65">
                    Everything here can be changed anytime in Customisation Hub or your Account menu.
                  </p>
                </div>

                <div className="space-y-2.5 text-sm">
                  {[
                    { label: 'Sound', value: selectedTierMeta.title },
                    {
                      label: 'Glass',
                      value: glassStyle === 'liquid' ? 'Liquid Glass' : 'Frosted Glass',
                    },
                    {
                      label: 'Accent Engine',
                      value: inkMode === 'auto' ? 'Artwork Adaptive Ink' : 'Pinned Custom Ink',
                    },
                    {
                      label: 'Artists',
                      value:
                        pickedArtists.length > 0
                          ? `${pickedArtists.length} picked (${pickedArtists.slice(0, 2).join(', ')})`
                          : 'Global Trending Mix',
                    },
                  ].map((row) => (
                    <div
                      key={row.label}
                      className="rounded-full liquid-glass-pill px-5 py-3.5 flex items-center justify-between gap-3"
                    >
                      <span className="text-xs font-semibold text-white/60">{row.label}</span>
                      <span className="text-xs sm:text-sm font-extrabold truncate text-right">
                        {row.value}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Bottom Primary Pill CTA */}
          <div className="w-full max-w-md mx-auto pt-2 space-y-2">
            <button
              type="button"
              onClick={handleNext}
              className="w-full py-4 px-6 rounded-full bg-white text-black font-extrabold text-sm shadow-2xl flex items-center justify-center gap-2 hover:brightness-95 srn-card-interactive"
            >
              <span>
                {step === TOTAL_STEPS - 1
                  ? 'Start Listening'
                  : step === 3 && pickedArtists.length > 0
                  ? `Continue with ${pickedArtists.length}`
                  : 'Continue'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>

            {step === 3 && (
              <button
                type="button"
                onClick={() => setStep(4)}
                className="w-full py-1.5 text-center text-xs font-semibold text-white/60 hover:text-white transition"
              >
                Skip for now
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
