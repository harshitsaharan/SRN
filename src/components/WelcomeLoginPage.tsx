import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Disc3,
  Eye,
  EyeOff,
  KeyRound,
  Layers,
  Lock,
  Pause,
  Play,
  Radio,
  Search,
  Sparkles,
  User,
  Volume2,
  X,
} from 'lucide-react';
import { validatePasswordStrength } from '../services/accountAuth';
import { AudioQualityTier, DataNetworkMode, GlassStyle, Track } from '../types/music';
import { SrnLogo } from './SrnLogo';

import {
  createLocalProfileId,
  deleteProfileFromRegistry,
  isValidEmail,
  loadSavedProfiles,
  saveProfileToRegistry,
  type UserProfile,
} from '../storage/profileRegistry';
export {
  deleteProfileFromRegistry,
  loadSavedProfiles,
  saveProfileToRegistry,
  type UserProfile,
};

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
  initialProfile?: UserProfile | null;
  initialName?: string;
  initialAccent?: string;
  initialGlassStyle?: GlassStyle;
  initialAudioQuality?: AudioQualityTier;
  initialDataMode?: DataNetworkMode;
  initialInkMode?: 'auto' | 'manual';
  initialFavoriteArtists?: string[];
  previewTrack?: Track | null;
  profileMode?: 'create' | 'edit';
  required?: boolean;
  onComplete: (profile: UserProfile, rawPassword?: string) => void;
  onCancel?: () => void;
  onOpenSignIn?: () => void;
}

const TOTAL_STEPS = 5;

export const WelcomeLoginPage: React.FC<WelcomeLoginPageProps> = ({
  initialProfile = null,
  initialName = '',
  initialAccent = '#fa2d48',
  initialGlassStyle = 'liquid',
  initialAudioQuality = 'studio',
  initialDataMode = 'wifi',
  initialInkMode = 'auto',
  initialFavoriteArtists = [],
  previewTrack = null,
  profileMode = 'create',
  required = false,
  onComplete,
  onCancel,
  onOpenSignIn,
}) => {
  const [step, setStep] = useState(0);
  const [name, setName] = useState(initialProfile?.name ?? initialName);
  const [email, setEmail] = useState(initialProfile?.email ?? '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [requireLoginOnLaunch, setRequireLoginOnLaunch] = useState(
    initialProfile?.requireLoginOnLaunch ?? false
  );
  const [accent, setAccent] = useState(initialProfile?.accentColor ?? initialAccent);
  const [glassStyle, setGlassStyle] = useState<GlassStyle>(initialProfile?.glassStyle ?? initialGlassStyle);
  const [audioQuality, setAudioQuality] = useState<AudioQualityTier>(initialProfile?.audioQuality ?? initialAudioQuality);
  const [dataMode, setDataMode] = useState<DataNetworkMode>(initialProfile?.dataNetworkMode ?? initialDataMode);
  const [inkMode, setInkMode] = useState<'auto' | 'manual'>(initialProfile?.inkMode ?? initialInkMode);
  const [pickedArtists, setPickedArtists] = useState<string[]>(
    initialProfile?.favoriteArtists ?? initialFavoriteArtists
  );
  const [artistQuery, setArtistQuery] = useState('');
  const [previewPlaying, setPreviewPlaying] = useState(true);
  const [error, setError] = useState('');
  const [entering, setEntering] = useState(false);

  const trimmed = name.trim();
  const displayName = trimmed || 'Listener';
  const liveHandle = `@${displayName.toLowerCase().replace(/\s+/g, '').replace(/[^a-z0-9_]/g, '') || 'listener'}`;
  const passCode = useMemo(() => computePassCode(displayName), [displayName]);
  const matrixDots = useMemo(() => buildMatrixDots(displayName), [displayName]);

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
    const normalizedName = profile.name.trim().toLowerCase();
    const duplicateName = loadSavedProfiles().some((saved) => {
      if (saved.name.trim().toLowerCase() !== normalizedName) return false;
      if (profile.id && saved.id === profile.id) return false;
      return !initialProfile || !(
        (initialProfile.id && saved.id === initialProfile.id) ||
        (!initialProfile.id &&
          saved.name.trim().toLowerCase() === initialProfile.name.trim().toLowerCase())
      );
    });
    if (duplicateName) {
      setError('That display name is already used by another account on this device.');
      setEntering(false);
      return;
    }
    try {
      saveProfileToRegistry(profile);
    } catch {
      setError('Could not save this account. Check device storage and try again.');
      setEntering(false);
      return;
    }
    setEntering(true);
    window.setTimeout(() => {
      onComplete(profile, profileMode === 'create' ? password : undefined);
    }, 240);
  };

  const finishSetup = (overrideName?: string) => {
    const finalName = (overrideName ?? displayName).slice(0, 28) || 'Listener';
    commitLogin({
      ...(initialProfile ?? {}),
      id: initialProfile?.id ?? createLocalProfileId(),
      name: finalName,
      email: email.trim().toLowerCase() || undefined,
      handle: `@${finalName.toLowerCase().replace(/\s+/g, '').replace(/[^a-z0-9_]/g, '') || 'listener'}`,
      accentColor: accent,
      passCode: computePassCode(finalName),
      glassStyle,
      audioQuality,
      dataNetworkMode: dataMode,
      inkMode,
      favoriteArtists: pickedArtists,
      requireLoginOnLaunch: profileMode === 'create' ? requireLoginOnLaunch : initialProfile?.requireLoginOnLaunch,
    });
  };

  const handleNext = () => {
    if (step === 0) {
      if (!trimmed) {
        setError('Enter a display name for your account.');
        return;
      }
      if (profileMode === 'create') {
        if (!isValidEmail(email)) {
          setError('Enter a valid email address (for example, name@gmail.com).');
          return;
        }
        const pwErr = validatePasswordStrength(password);
        if (pwErr) {
          setError(pwErr);
          return;
        }
        if (password !== confirmPassword) {
          setError('Passwords do not match.');
          return;
        }
      }
    }
    if (error) setError('');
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

      {/* SRN Pass Studio Customizer */}
      <div className="relative z-10 flex-1 flex flex-col justify-between">
        {/* Top Bar: Back + Stepped Progress Dots + Close/Skip */}
        <div className="w-full max-w-md mx-auto flex items-center justify-between pt-2">
          <button
            type="button"
            onClick={() => {
              if (error) setError('');
              if (step > 0) {
                setStep((s) => s - 1);
              } else {
                onCancel?.();
              }
            }}
            disabled={required && step === 0}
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
                      if (idx <= step || trimmed) {
                        if (error) setError('');
                        setStep(idx);
                      }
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
            ) : !required ? (
              <button
                type="button"
                onClick={() => finishSetup('Listener')}
                className="px-2.5 py-1 rounded-full text-[11px] font-semibold text-white/60 hover:text-white transition"
              >
                Skip
              </button>
            ) : (
              <span className="text-[9px] font-bold uppercase tracking-wider text-white/45">
                Local profile required
              </span>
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
                {profileMode === 'create' ? 'Create your local profile' : 'Manage your profile'}
              </span>
            </div>

            {/* STEP 0: Identity & Live SRN Listener Pass */}
            {step === 0 && (
              <div className="space-y-5 srn-fade-in">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-3">
                    <div className="relative grid h-14 w-14 shrink-0 place-items-center rounded-full border border-white/20 bg-white/[0.08] shadow-[0_0_34px_var(--ink-glow)] srn-float-soft">
                      <div className="absolute inset-1 rounded-full border border-white/15 srn-logo-orbit" />
                      <Disc3 className="h-7 w-7 text-white srn-spin-slow" />
                    </div>
                    <div className="min-w-0">
                      <h1 className="text-3xl font-black tracking-tight leading-tight">
                        {profileMode === 'create' ? 'Your sound. Your space.' : 'Make it yours.'}
                      </h1>
                      <p className="mt-1 text-xs sm:text-sm text-white/65 leading-relaxed">
                        {profileMode === 'create'
                          ? 'Create a profile for this device and make SRN feel like yours.'
                          : 'Update your name, sound, and favorite artists.'}
                      </p>
                    </div>
                  </div>
                  {profileMode === 'create' && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[10px] leading-relaxed text-emerald-300/85 inline-flex items-center gap-1">
                        <Lock className="w-3 h-3" />
                        Password-protected with AES-256 encrypted local vault.
                      </p>
                      {onOpenSignIn && (
                        <button
                          type="button"
                          onClick={onOpenSignIn}
                          className="text-[11px] font-bold text-sky-300 hover:underline"
                        >
                          Sign In / Restore Backup
                        </button>
                      )}
                    </div>
                  )}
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
                              SRN PROFILE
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
                        <div className="uppercase tracking-wider text-white/55 text-[8px]">Scope</div>
                          <div className="font-bold">This device</div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Name & Credentials Input */}
                <div className="space-y-2.5">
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
                      if (e.key === 'Enter' && profileMode !== 'create') handleNext();
                    }}
                    placeholder="Choose a display name..."
                    className="w-full px-4 py-3 rounded-2xl bg-white/[0.1] border border-white/20 text-white placeholder:text-white/40 text-sm font-bold outline-none focus:border-white/50 transition"
                  />
                  {profileMode === 'create' && (
                    <>
                      <input
                        type="email"
                        maxLength={64}
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="Email address (e.g. name@gmail.com)"
                        className="w-full px-4 py-2.5 rounded-2xl bg-white/[0.08] border border-white/15 text-white placeholder:text-white/40 text-xs font-semibold outline-none focus:border-white/45 transition"
                      />
                      <div className="grid sm:grid-cols-2 gap-2">
                        <div className="relative">
                          <KeyRound className="w-3.5 h-3.5 text-white/45 absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            type={showPassword ? 'text' : 'password'}
                            value={password}
                            onChange={(e) => {
                              setPassword(e.target.value);
                              if (error) setError('');
                            }}
                            placeholder="Password (min 6 chars)"
                            className="w-full pl-9 pr-9 py-2.5 rounded-2xl bg-white/[0.08] border border-white/15 text-white placeholder:text-white/40 text-xs font-semibold outline-none focus:border-white/45 transition"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((v) => !v)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-white/45 hover:text-white"
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                          >
                            {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                        <input
                          type={showPassword ? 'text' : 'password'}
                          value={confirmPassword}
                          onChange={(e) => {
                            setConfirmPassword(e.target.value);
                            if (error) setError('');
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleNext();
                          }}
                          placeholder="Confirm password"
                          className="w-full px-4 py-2.5 rounded-2xl bg-white/[0.08] border border-white/15 text-white placeholder:text-white/40 text-xs font-semibold outline-none focus:border-white/45 transition"
                        />
                      </div>
                      <label className="flex items-center gap-2 px-1 text-[11px] text-white/75 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={requireLoginOnLaunch}
                          onChange={(e) => setRequireLoginOnLaunch(e.target.checked)}
                          className="rounded accent-emerald-400"
                        />
                        <span>Lock app and require login on every launch</span>
                      </label>
                    </>
                  )}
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
                          ? 'Buttons and UI highlights automatically adapt to album covers.'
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
            {error && step > 0 && (
              <p className="text-xs text-rose-300 font-semibold text-center">{error}</p>
            )}
            <button
              type="button"
              onClick={handleNext}
              className="w-full py-4 px-6 rounded-full bg-white text-black font-extrabold text-sm shadow-2xl flex items-center justify-center gap-2 hover:brightness-95 srn-card-interactive"
            >
              <span>
                {step === TOTAL_STEPS - 1
                  ? profileMode === 'create'
                    ? 'Create profile & start listening'
                    : 'Save profile'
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
    </div>
  );
};
