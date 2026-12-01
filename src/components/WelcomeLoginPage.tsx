import React, { useState } from 'react';
import { ArrowRight, Headphones, Sparkles } from 'lucide-react';
import { SrnLogo } from './SrnLogo';

export interface UserProfile {
  name: string;
  accentColor: string;
}

const VIBE_COLORS = [
  { label: 'Crimson Pulse', hex: '#ff2e63' },
  { label: 'Royal Violet', hex: '#8b5cf6' },
  { label: 'Cyber Cyan', hex: '#06b6d4' },
  { label: 'Solar Amber', hex: '#f59e0b' },
];

interface WelcomeLoginPageProps {
  initialName?: string;
  initialAccent?: string;
  onComplete: (profile: UserProfile) => void;
  onCancel?: () => void;
}

export const WelcomeLoginPage: React.FC<WelcomeLoginPageProps> = ({
  initialName = '',
  initialAccent = '#ff2e63',
  onComplete,
  onCancel,
}) => {
  const [name, setName] = useState(initialName);
  const [accent, setAccent] = useState(initialAccent);
  const [error, setError] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = name.trim();
    if (!cleaned) {
      setError('Please enter your name to personalize SRN');
      return;
    }
    onComplete({ name: cleaned.slice(0, 28), accentColor: accent });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-5 overflow-y-auto bg-[#07080f] text-white"
      style={{
        backgroundImage: `radial-gradient(620px circle at 20% 15%, ${accent}38, transparent 60%), radial-gradient(540px circle at 85% 85%, rgba(139,92,246,0.28), transparent 60%)`,
      }}
    >
      <div className="w-full max-w-md rounded-[2rem] border border-white/15 bg-zinc-950/75 backdrop-blur-2xl p-6 sm:p-8 shadow-2xl space-y-6">
        {/* Brand Showcase */}
        <div className="flex flex-col items-center text-center space-y-3">
          <div className="relative">
            <div
              className="absolute -inset-3 rounded-full blur-xl opacity-50"
              style={{ background: accent }}
            />
            <SrnLogo size={76} className="relative drop-shadow-2xl" />
          </div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/10 text-[11px] font-bold tracking-widest uppercase">
            <Sparkles className="w-3 h-3" style={{ color: accent }} />
            SRN Pro Music Studio
          </div>
          <h1 className="text-3xl font-black tracking-tight">
            {initialName ? 'Edit Your Profile' : 'Welcome to SRN'}
          </h1>
          <p className="text-xs sm:text-sm text-zinc-400 max-w-xs">
            Unlimited 320kbps streaming, live synced lyrics, 10-band EQ &amp; Smart Shuffle tailored to you.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="space-y-2">
            <label htmlFor="srn-name-input" className="block text-xs font-bold uppercase tracking-wider text-zinc-300">
              Your Name
            </label>
            <input
              id="srn-name-input"
              type="text"
              autoFocus
              maxLength={28}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError('');
              }}
              placeholder="Enter your name (e.g. Harshit)..."
              className="w-full px-4 py-3.5 rounded-2xl bg-white/[0.07] border border-white/15 text-white placeholder:text-zinc-500 text-sm font-medium outline-none focus:ring-2 focus:border-transparent transition"
              style={{ '--tw-ring-color': accent } as React.CSSProperties}
            />
            {error && <p className="text-xs text-rose-400 font-medium">{error}</p>}
          </div>

          <div className="space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-zinc-300">
              Signature Glow Theme
            </div>
            <div className="grid grid-cols-2 gap-2">
              {VIBE_COLORS.map((c) => {
                const selected = accent === c.hex;
                return (
                  <button
                    key={c.hex}
                    type="button"
                    onClick={() => setAccent(c.hex)}
                    className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-xs font-semibold transition ${
                      selected
                        ? 'border-white bg-white/15 text-white shadow'
                        : 'border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/10'
                    }`}
                  >
                    <span
                      className="w-4 h-4 rounded-full shrink-0 shadow"
                      style={{ backgroundColor: c.hex }}
                    />
                    <span className="truncate">{c.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-2 pt-1">
            <button
              type="submit"
              className="w-full py-3.5 px-5 rounded-2xl font-bold text-sm text-white shadow-xl flex items-center justify-center gap-2 transition hover:brightness-110 active:scale-[0.98]"
              style={{
                background: `linear-gradient(135deg, ${accent} 0%, #8b5cf6 100%)`,
              }}
            >
              <Headphones className="w-4 h-4" />
              <span>{initialName ? 'Save Profile' : 'Enter SRN Player'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            {onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="w-full py-2.5 rounded-xl text-xs font-semibold text-zinc-400 hover:text-white hover:bg-white/5 transition"
              >
                Cancel
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
