import React, { useState } from 'react';
import { Clock, Disc3, Moon, PowerOff, X } from 'lucide-react';

interface SleepTimerModalProps {
  isOpen: boolean;
  onClose: () => void;
  deadlineMs: number | null;
  remainingSeconds: number | null;
  afterCurrentTrack: boolean;
  onStartMinutes: (minutes: number) => void;
  onStartAfterTrack: () => void;
  onCancel: () => void;
}

const PRESETS = [15, 30, 45, 60];

export const SleepTimerModal: React.FC<SleepTimerModalProps> = ({
  isOpen,
  onClose,
  deadlineMs,
  remainingSeconds,
  afterCurrentTrack,
  onStartMinutes,
  onStartAfterTrack,
  onCancel,
}) => {
  const [customMinutes, setCustomMinutes] = useState('20');

  if (!isOpen) return null;

  const isRunning = deadlineMs !== null || afterCurrentTrack;

  const formatCountdown = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-3xl border border-white/15 bg-zinc-950/95 text-white p-6 space-y-5 shadow-2xl srn-modal-scale"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center"
              style={{ background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }}
            >
              <Moon className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold">Sleep Timer</h2>
              <p className="text-xs text-zinc-400">Auto-pause playback cleanly</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-full hover:bg-white/10 text-zinc-400 hover:text-white"
            aria-label="Close sleep timer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isRunning && (
          <div className="rounded-2xl bg-white/[0.06] border border-white/15 p-4 flex items-center justify-between">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-zinc-400">Active Timer</div>
              <div className="text-lg font-mono font-bold text-[var(--ink-primary)]">
                {afterCurrentTrack
                  ? 'After current track'
                  : remainingSeconds !== null
                  ? formatCountdown(remainingSeconds)
                  : 'Armed'}
              </div>
            </div>
            <button
              onClick={() => {
                onCancel();
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/20 text-rose-300 border border-rose-500/30 text-xs font-semibold hover:bg-rose-500/30 transition"
            >
              <PowerOff className="w-3.5 h-3.5" />
              Cancel
            </button>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          {PRESETS.map((mins) => (
            <button
              key={mins}
              onClick={() => {
                onStartMinutes(mins);
                onClose();
              }}
              className="flex items-center justify-center gap-2 py-3 rounded-2xl bg-white/5 hover:bg-white/12 border border-white/10 text-sm font-semibold transition"
            >
              <Clock className="w-4 h-4 text-[var(--ink-primary)]" />
              {mins} minutes
            </button>
          ))}
        </div>

        <button
          onClick={() => {
            onStartAfterTrack();
            onClose();
          }}
          className={`w-full py-3 px-4 rounded-2xl border text-sm font-semibold flex items-center justify-center gap-2 transition ${
            afterCurrentTrack
              ? 'border-[var(--ink-primary)] bg-[var(--ink-primary)]/20 text-[var(--ink-primary)]'
              : 'bg-white/5 hover:bg-white/12 border-white/10'
          }`}
        >
          <Disc3 className="w-4 h-4" />
          Pause after current track ends
        </button>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const parsed = parseInt(customMinutes, 10);
            if (Number.isFinite(parsed) && parsed > 0 && parsed <= 480) {
              onStartMinutes(parsed);
              onClose();
            }
          }}
          className="flex gap-2 pt-1"
        >
          <input
            type="number"
            min={1}
            max={480}
            value={customMinutes}
            onChange={(e) => setCustomMinutes(e.target.value)}
            className="flex-1 px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-xs font-mono text-white"
            aria-label="Custom sleep timer minutes"
          />
          <button
            type="submit"
            className="px-4 py-2 rounded-xl text-xs font-semibold"
            style={{ background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }}
          >
            Set Custom
          </button>
        </form>
      </div>
    </div>
  );
};
