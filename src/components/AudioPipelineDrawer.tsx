import React from 'react';
import {
  Activity,
  AudioLines,
  Cpu,
  Headphones,
  Mic2,
  RotateCcw,
  Shuffle,
  Sliders,
  Sparkles,
  X,
} from 'lucide-react';
import { EQ_FREQUENCIES, EQ_LABELS, EQ_PRESETS, dspPipeline } from '../audio/dspPipeline';
import { AppSettings, AutomixStyle, EqPresetName, SingMethod, SingMode } from '../types/music';
import { SpectrumVisualizer } from './SpectrumVisualizer';

interface AudioPipelineDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  settings: AppSettings;
  isPlaying: boolean;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onToggleAutoplaySimilar?: () => void;
  onOpenTelemetry: () => void;
  onTestCrossfadeNow: () => void;
  hasNextTrack: boolean;
}

export const AudioPipelineDrawer: React.FC<AudioPipelineDrawerProps> = ({
  isOpen,
  onClose,
  settings,
  isPlaying,
  onUpdateSettings,
  onToggleAutoplaySimilar,
  onOpenTelemetry,
  onTestCrossfadeNow,
  hasNextTrack,
}) => {
  if (!isOpen) return null;

  const isLight = settings.theme === 'light';
  const surfaceClass = isLight
    ? 'bg-white/95 text-zinc-900 border-zinc-200'
    : settings.theme === 'oled'
    ? 'bg-black/95 text-white border-white/15'
    : 'bg-zinc-950/95 text-white border-white/15';
  const cardClass = isLight
    ? 'bg-zinc-100/80 border-zinc-200'
    : 'bg-white/[0.05] border-white/10';
  const mutedText = isLight ? 'text-zinc-500' : 'text-zinc-400';

  const handlePresetClick = (preset: Exclude<EqPresetName, 'Custom'>) => {
    const gains = [...EQ_PRESETS[preset]];
    dspPipeline.setEqGains(gains);
    onUpdateSettings({ eqPreset: preset, eqGains: gains });
  };

  const handleBandChange = (idx: number, value: number) => {
    const next = [...settings.eqGains];
    next[idx] = value;
    dspPipeline.setEqGains(next);
    onUpdateSettings({ eqPreset: 'Custom', eqGains: next });
  };

  const singOptions: { id: SingMode; label: string; desc: string }[] = [
    { id: 'off', label: 'Off', desc: 'Unaltered stereo' },
    { id: 'soft', label: 'Soft Reduction', desc: 'Attenuates center vocals ~9dB' },
    { id: 'instrumental', label: 'Instrumental', desc: 'Pure L−R / R−L mid-cancel' },
  ];

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/55 backdrop-blur-sm" onClick={onClose}>
      <div
        className={`w-full max-w-xl h-full border-l backdrop-blur-2xl shadow-2xl flex flex-col srn-drawer-right ${surfaceClass}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-500/15 shrink-0">
          <div className="flex items-center gap-3">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center"
              style={{ background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }}
            >
              <Sliders className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold">Audio DSP Pipeline</h2>
              <p className={`text-xs ${mutedText}`}>Real-time Web Audio Graph Processing</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={onOpenTelemetry}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition ${
                isLight
                  ? 'border-zinc-300 hover:bg-zinc-100'
                  : 'border-white/15 hover:bg-white/10'
              }`}
            >
              <Cpu className="w-3.5 h-3.5 text-[var(--ink-primary)]" />
              Signal Telemetry
            </button>
            <button
              onClick={onClose}
              className="p-2 rounded-full hover:bg-zinc-500/15 transition"
              aria-label="Close DSP drawer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Live 60fps Analyser */}
          <div className={`rounded-2xl border p-4 ${cardClass}`}>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold uppercase tracking-wider flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-[var(--ink-primary)]" />
                Live 60fps FFT Spectrum
              </span>
              <span className={`text-[11px] font-mono ${mutedText}`}>2048-pt AnalyserNode</span>
            </div>
            <SpectrumVisualizer isPlaying={isPlaying} height={84} barCount={44} />
          </div>

          {/* 10-Band Parametric Equalizer */}
          <div className={`rounded-2xl border p-4 space-y-4 ${cardClass}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  <AudioLines className="w-4 h-4 text-[var(--ink-primary)]" />
                  10-Band Parametric EQ
                </h3>
                <p className={`text-xs ${mutedText}`}>
                  10× BiquadFilterNode (peaking Q=1.41, −12dB to +12dB)
                </p>
              </div>
              <button
                onClick={() => handlePresetClick('Flat')}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border ${
                  isLight ? 'border-zinc-300 hover:bg-zinc-200' : 'border-white/15 hover:bg-white/10'
                }`}
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            </div>

            {/* Presets */}
            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(EQ_PRESETS) as Exclude<EqPresetName, 'Custom'>[]).map((preset) => {
                const active = settings.eqPreset === preset;
                return (
                  <button
                    key={preset}
                    onClick={() => handlePresetClick(preset)}
                    className="px-3 py-1 rounded-full text-xs font-medium transition border"
                    style={
                      active
                        ? {
                            background: 'var(--ink-primary)',
                            color: 'var(--ink-on-primary)',
                            borderColor: 'var(--ink-primary)',
                          }
                        : {
                            borderColor: isLight ? 'rgba(0,0,0,0.14)' : 'rgba(255,255,255,0.14)',
                          }
                    }
                  >
                    {preset}
                  </button>
                );
              })}
              {settings.eqPreset === 'Custom' && (
                <span className="px-3 py-1 rounded-full text-xs font-medium bg-[var(--ink-secondary)]/20 text-[var(--ink-secondary)] border border-[var(--ink-secondary)]/40">
                  Custom Curve
                </span>
              )}
            </div>

            {/* 10 Vertical Sliders */}
            <div className="grid grid-cols-10 gap-1.5 pt-2">
              {EQ_FREQUENCIES.map((freq, idx) => {
                const gain = settings.eqGains[idx] ?? 0;
                return (
                  <div key={freq} className="flex flex-col items-center gap-1.5">
                    <span className={`text-[10px] font-mono ${mutedText}`}>
                      {gain > 0 ? `+${gain.toFixed(0)}` : gain.toFixed(0)}
                    </span>
                    <div className="h-28 flex items-center justify-center">
                      <input
                        type="range"
                        min={-12}
                        max={12}
                        step={0.5}
                        value={gain}
                        onChange={(e) => handleBandChange(idx, parseFloat(e.target.value))}
                        aria-label={`${EQ_LABELS[idx]} Hz gain`}
                        className="srn-slider w-24 -rotate-90 origin-center"
                        style={{
                          background: `linear-gradient(to right, var(--ink-primary) ${
                            ((gain + 12) / 24) * 100
                          }%, ${isLight ? '#d4d4d8' : 'rgba(255,255,255,0.18)'} ${
                            ((gain + 12) / 24) * 100
                          }%)`,
                        }}
                      />
                    </div>
                    <span className={`text-[10px] font-mono font-medium ${mutedText}`}>
                      {EQ_LABELS[idx]}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Sing Method (Band-Limited 150Hz–10kHz vs Original Full-Spectrum) */}
            <div className="pt-1 space-y-1.5">
              <div className={`text-[11px] font-medium ${mutedText}`}>
                Sing Engine Method
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    {
                      id: 'bandLimited',
                      label: 'Band-Limited (150Hz–10kHz)',
                      desc: 'Preserves kick, bass & hi-hats',
                    },
                    {
                      id: 'original',
                      label: 'Original Full-Spectrum',
                      desc: 'Classic flat L−R center cut',
                    },
                  ] as { id: SingMethod; label: string; desc: string }[]
                ).map((m) => {
                  const active = settings.singMethod === m.id;
                  return (
                    <button
                      key={m.id}
                      onClick={() => {
                        dspPipeline.setSingMethod(m.id);
                        onUpdateSettings({ singMethod: m.id });
                      }}
                      className={`rounded-xl p-2 text-left border transition ${
                        active ? 'border-[var(--ink-primary)] bg-[var(--ink-primary)]/15' : 'opacity-75 hover:opacity-100'
                      }`}
                      style={
                        !active
                          ? { borderColor: isLight ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.12)' }
                          : undefined
                      }
                    >
                      <div className="text-[11px] font-semibold">{m.label}</div>
                      <div className="text-[10px] opacity-75">{m.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Sing Karaoke Mode (Mid-Side Vocal Canceller) */}
          <div className={`rounded-2xl border p-4 space-y-3 ${cardClass}`}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  <Mic2 className="w-4 h-4 text-[var(--ink-primary)]" />
                  &ldquo;Sing&rdquo; Mid-Side Vocal Canceller
                </h3>
                <p className={`text-xs ${mutedText}`}>
                  ChannelSplitter(2) + Phase-Inverting Gain(−1) + ChannelMerger cancels center-panned lead vocals live.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {singOptions.map((opt) => {
                const active = settings.singMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    onClick={() => {
                      dspPipeline.setSingMode(opt.id);
                      onUpdateSettings({ singMode: opt.id });
                    }}
                    className={`rounded-xl p-2.5 text-left border transition ${
                      active ? 'shadow-sm' : 'opacity-80 hover:opacity-100'
                    }`}
                    style={
                      active
                        ? {
                            background: 'var(--ink-primary)',
                            color: 'var(--ink-on-primary)',
                            borderColor: 'var(--ink-primary)',
                          }
                        : {
                            borderColor: isLight ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.12)',
                          }
                    }
                  >
                    <div className="text-xs font-semibold">{opt.label}</div>
                    <div className="text-[10px] opacity-80 leading-tight mt-0.5">{opt.desc}</div>
                  </button>
                );
              })}
            </div>

            {/* Sing Method (Band-Limited 150Hz–10kHz vs Original Full-Spectrum) */}
            <div className="pt-1 space-y-1.5">
              <div className={`text-[11px] font-medium ${mutedText}`}>
                Sing Engine Method
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    {
                      id: 'bandLimited',
                      label: 'Band-Limited (150Hz–10kHz)',
                      desc: 'Preserves kick, bass & hi-hats',
                    },
                    {
                      id: 'original',
                      label: 'Original Full-Spectrum',
                      desc: 'Classic flat L−R center cut',
                    },
                  ] as { id: SingMethod; label: string; desc: string }[]
                ).map((m) => {
                  const active = settings.singMethod === m.id;
                  return (
                    <button
                      key={m.id}
                      onClick={() => {
                        dspPipeline.setSingMethod(m.id);
                        onUpdateSettings({ singMethod: m.id });
                      }}
                      className={`rounded-xl p-2 text-left border transition ${
                        active ? 'border-[var(--ink-primary)] bg-[var(--ink-primary)]/15' : 'opacity-75 hover:opacity-100'
                      }`}
                      style={
                        !active
                          ? { borderColor: isLight ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.12)' }
                          : undefined
                      }
                    >
                      <div className="text-[11px] font-semibold">{m.label}</div>
                      <div className="text-[10px] opacity-75">{m.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Spatial / Atmos Wide Mode */}
          <div className={`rounded-2xl border p-4 flex items-center justify-between gap-4 ${cardClass}`}>
            <div className="space-y-0.5">
              <h3 className="text-sm font-semibold flex items-center gap-2">
                <Headphones className="w-4 h-4 text-[var(--ink-primary)]" />
                Spatial / Atmos Wide Mode
              </h3>
              <p className={`text-xs ${mutedText}`}>
                Haas-effect 12ms side-channel DelayNode + 1.6s stereo ConvolverNode ambience.
              </p>
            </div>
            <button
              onClick={() => {
                const next = !settings.spatialEnabled;
                dspPipeline.setSpatialEnabled(next);
                onUpdateSettings({ spatialEnabled: next });
              }}
              className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${
                settings.spatialEnabled ? '' : isLight ? 'bg-zinc-300' : 'bg-white/15'
              }`}
              style={settings.spatialEnabled ? { background: 'var(--ink-primary)' } : undefined}
              role="switch"
              aria-checked={settings.spatialEnabled}
              aria-label="Toggle Spatial Atmos Wide Mode"
            >
              <span
                className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                  settings.spatialEnabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Smart Infinite Autoplay */}
          <div className={`rounded-2xl border p-4 flex items-center justify-between gap-4 ${cardClass}`}>
            <div className="space-y-0.5">
              <h3 className="text-sm font-semibold flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[var(--ink-primary)]" />
                Smart Autoplay
              </h3>
              <p className={`text-xs ${mutedText}`}>
                Continuously plays vibe-matched similar songs after your queue ends.
              </p>
            </div>
            <button
              onClick={() => {
                if (onToggleAutoplaySimilar) onToggleAutoplaySimilar();
                else onUpdateSettings({ autoplaySimilar: !settings.autoplaySimilar });
              }}
              className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${
                settings.autoplaySimilar ? '' : isLight ? 'bg-zinc-300' : 'bg-white/15'
              }`}
              style={settings.autoplaySimilar ? { background: 'var(--ink-primary)' } : undefined}
              role="switch"
              aria-checked={settings.autoplaySimilar}
              aria-label="Toggle Smart Autoplay"
            >
              <span
                className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                  settings.autoplaySimilar ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Automix Dual-Deck Crossfader */}
          <div className={`rounded-2xl border p-4 space-y-3 ${cardClass}`}>
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  <Shuffle className="w-4 h-4 text-[var(--ink-primary)]" />
                  Automix Dual-Deck Crossfader
                </h3>
                <p className={`text-xs ${mutedText}`}>
                  Equal-power cos/sin crossfade between Deck A and Deck B.
                </p>
              </div>
              <button
                onClick={() => onUpdateSettings({ automixEnabled: !settings.automixEnabled })}
                className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${
                  settings.automixEnabled ? '' : isLight ? 'bg-zinc-300' : 'bg-white/15'
                }`}
                style={settings.automixEnabled ? { background: 'var(--ink-primary)' } : undefined}
                role="switch"
                aria-checked={settings.automixEnabled}
                aria-label="Toggle Automix"
              >
                <span
                  className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    settings.automixEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className={mutedText}>Crossfade Overlap Duration</span>
                <span className="font-mono font-semibold">{settings.automixDuration}s</span>
              </div>
              <input
                type="range"
                min={2}
                max={10}
                step={1}
                value={settings.automixDuration}
                onChange={(e) => onUpdateSettings({ automixDuration: parseInt(e.target.value, 10) })}
                className="srn-slider w-full"
                style={{
                  background: `linear-gradient(to right, var(--ink-primary) ${
                    ((settings.automixDuration - 2) / 8) * 100
                  }%, ${isLight ? '#d4d4d8' : 'rgba(255,255,255,0.18)'} ${
                    ((settings.automixDuration - 2) / 8) * 100
                  }%)`,
                }}
              />
            </div>

            {/* Automix V2 Transition Style */}
            <div className="space-y-1.5">
              <div className={`text-xs ${mutedText}`}>Automix V2 Transition Style</div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'filterSweep', label: 'Filter Sweep' },
                    { id: 'bassSwap', label: 'Bass Swap' },
                    { id: 'equalPower', label: 'Equal Power' },
                  ] as { id: AutomixStyle; label: string }[]
                ).map((st) => {
                  const active = settings.automixStyle === st.id;
                  return (
                    <button
                      key={st.id}
                      onClick={() => {
                        dspPipeline.setAutomixStyle(st.id);
                        onUpdateSettings({ automixStyle: st.id });
                      }}
                      className="py-1.5 px-2 rounded-xl text-[11px] font-semibold border transition"
                      style={
                        active
                          ? {
                              background: 'var(--ink-primary)',
                              color: 'var(--ink-on-primary)',
                              borderColor: 'var(--ink-primary)',
                            }
                          : { borderColor: isLight ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.12)' }
                      }
                    >
                      {st.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Loudness Normalization & Blend Trim */}
            <div className="flex items-center justify-between gap-3 pt-1">
              <div>
                <div className="text-xs font-medium">Loudness Normalization &amp; Blend Trim</div>
                <div className={`text-[10px] ${mutedText}`}>
                  Applies −14 LUFS headroom &amp; 1/√(in+out) crossfade trim
                </div>
              </div>
              <button
                onClick={() => {
                  const next = !settings.loudnessNormalization;
                  dspPipeline.setLoudnessNormalization(next);
                  onUpdateSettings({ loudnessNormalization: next });
                }}
                className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${
                  settings.loudnessNormalization ? '' : isLight ? 'bg-zinc-300' : 'bg-white/15'
                }`}
                style={settings.loudnessNormalization ? { background: 'var(--ink-primary)' } : undefined}
                role="switch"
                aria-checked={settings.loudnessNormalization}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    settings.loudnessNormalization ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <button
              disabled={!hasNextTrack}
              onClick={onTestCrossfadeNow}
              className="w-full py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 border transition disabled:opacity-40"
              style={{
                borderColor: 'var(--ink-primary)',
                color: 'var(--ink-primary)',
              }}
            >
              <Sparkles className="w-3.5 h-3.5" />
              Trigger Automix V2 Transition Now
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
