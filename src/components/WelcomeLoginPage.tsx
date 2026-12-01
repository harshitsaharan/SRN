import React, { useState } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { SrnLogo } from './SrnLogo';

export interface UserProfile {
  name: string;
  accentColor: string;
}

const VIBE_COLORS = [
  { label: 'Apple Red', hex: '#fa2d48' },
  { label: 'Crimson', hex: '#ff2e63' },
  { label: 'Violet', hex: '#8b5cf6' },
  { label: 'Cyan', hex: '#06b6d4' },
  { label: 'Amber', hex: '#f59e0b' },
];

interface WelcomeLoginPageProps {
  initialName?: string;
  initialAccent?: string;
  onComplete: (profile: UserProfile) => void;
  onCancel?: () => void;
}

export const WelcomeLoginPage: React.FC<WelcomeLoginPageProps> = ({
  initialName = '',
  initialAccent = '#fa2d48',
  onComplete,
  onCancel,
}) => {
  const [name, setName] = useState(initialName);
  const [accent, setAccent] = useState(initialAccent);
  const [error, setError] = useState('');

  const trimmed = name.trim();
  const handleHandle = (trimmed || 'listener').toLowerCase().replace(/[^a-z0-9]/g, '') || 'listener';
  const initialLetter = (trimmed[0] || 'S').toUpperCase();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmed) {
      setError('Apna naam likhein (e.g. Harshit)');
      return;
    }
    onComplete({ name: trimmed.slice(0, 28), accentColor: accent });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col justify-center items-center px-5 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] overflow-y-auto bg-black text-white srn-fade-in"
      style={{
        backgroundImage: `radial-gradient(520px circle at 50% 10%, ${accent}33, transparent 62%)`,
      }}
    >
      <div className="w-full max-w-sm rounded-[2rem] liquid-glass-sheet p-6 sm:p-7 space-y-6">
        {/* Clean Brand + Live Avatar Badge */}
        <div className="flex flex-col items-center text-center space-y-2.5">
          <div className="flex items-center gap-3">
            <SrnLogo size={52} className="drop-shadow-xl" />
            <div
              className="w-[52px] h-[52px] rounded-2xl flex items-center justify-center text-xl font-black text-white shadow-xl border border-white/20 transition-colors"
              style={{ backgroundColor: accent }}
            >
              {initialLetter}
            </div>
          </div>

          <div className="space-y-1 pt-1">
            <h1 className="text-2xl font-black tracking-tight">
              {initialName ? 'Edit Profile' : 'Welcome to SRN'}
            </h1>
            <p className="text-xs text-white/55 font-medium">
              @{handleHandle} • 320kbps Online &amp; Synced Lyrics
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="space-y-2">
            <label htmlFor="srn-name-input" className="block text-[11px] font-bold uppercase tracking-wider text-white/60">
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
              placeholder="Enter your name..."
              className="w-full px-4 py-3.5 rounded-2xl bg-white/[0.07] border border-white/15 text-white placeholder:text-white/35 text-sm font-semibold outline-none focus:border-white/45 transition"
            />
            {error && <p className="text-xs text-rose-400 font-medium">{error}</p>}
          </div>

          {/* Compact Color Accent Dots */}
          <div className="flex items-center justify-between gap-3 px-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-white/60">
              Accent Glow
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
                      selected ? 'scale-115 ring-2 ring-white shadow-lg' : 'opacity-70 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: c.hex }}
                  >
                    {selected && <Check className="w-3.5 h-3.5 text-white stroke-[3]" />}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2 pt-1">
            <button
              type="submit"
              className="w-full py-3.5 px-5 rounded-full font-bold text-sm text-white shadow-xl flex items-center justify-center gap-2 transition hover:brightness-110 active:scale-[0.98]"
              style={{ backgroundColor: accent }}
            >
              <span>{initialName ? 'Save Profile' : 'Continue'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            {onCancel ? (
              <button
                type="button"
                onClick={onCancel}
                className="w-full py-2.5 rounded-full text-xs font-semibold text-white/60 hover:text-white hover:bg-white/5 transition"
              >
                Cancel
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onComplete({ name: 'Listener', accentColor: accent })}
                className="w-full py-2 rounded-full text-xs font-semibold text-white/50 hover:text-white/85 transition"
              >
                Skip for now
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
