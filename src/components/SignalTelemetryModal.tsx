import React, { useEffect, useState } from 'react';
import { Activity, Cpu, Disc3, Headphones, Radio, ShieldCheck, Sliders, X } from 'lucide-react';
import { dspPipeline } from '../audio/dspPipeline';
import { SignalTelemetry, Track } from '../types/music';
import { getStreamHealth, successRate } from '../services/streamHealth';
import { getCoverFailures } from '../services/artwork';

interface SignalTelemetryModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentTrack: Track | null;
  automixEnabled: boolean;
  automixDuration: number;
}

export const SignalTelemetryModal: React.FC<SignalTelemetryModalProps> = ({
  isOpen,
  onClose,
  currentTrack,
  automixEnabled,
  automixDuration,
}) => {
  const [telemetry, setTelemetry] = useState<SignalTelemetry>(() =>
    dspPipeline.getTelemetry(currentTrack ?? undefined)
  );

  useEffect(() => {
    if (!isOpen) return;
    let rafId = 0;
    const update = () => {
      setTelemetry(dspPipeline.getTelemetry(currentTrack ?? undefined));
      rafId = requestAnimationFrame(update);
    };
    rafId = requestAnimationFrame(update);
    return () => cancelAnimationFrame(rafId);
  }, [isOpen, currentTrack]);

  if (!isOpen) return null;

  const nodes = [
    {
      title: `Dual-Deck Source (Deck ${telemetry.activeDeck})`,
      detail: `${telemetry.trackFormat} • ${telemetry.trackBitrateKbps} kbps • ${telemetry.automixStyle} ${telemetry.loudnessNormalization ? '• Blend Trim' : ''}`,
      active: true,
      badge: telemetry.isCrossfading
        ? `CROSSFADING (${Math.round(telemetry.deckAGain * 100)}% A / ${Math.round(telemetry.deckBGain * 100)}% B)`
        : automixEnabled
        ? `Automix V2 (${automixDuration}s)`
        : 'Direct Pass',
      icon: Disc3,
    },
    {
      title: '10-Band Parametric Equalizer',
      detail: '10x BiquadFilterNode (peaking, Q=1.41, 32Hz–16kHz)',
      active: telemetry.eqActive,
      badge: telemetry.eqActive ? 'Shaping Active' : 'Unity (Flat 0dB)',
      icon: Sliders,
    },
    {
      title: `Mid-Side Vocal Matrix ("Sing" • ${telemetry.singMethod === 'bandLimited' ? '150Hz–10kHz' : 'Full-Spectrum'})`,
      detail: 'ChannelSplitterNode(2) → Phase-Invert Gain(-1) → ChannelMergerNode(2)',
      active: telemetry.singMode !== 'off',
      badge:
        telemetry.singMode === 'instrumental'
          ? 'Instrumental Isolation'
          : telemetry.singMode === 'soft'
          ? 'Soft Reduction (-9dB)'
          : 'Bypassed',
      icon: Radio,
    },
    {
      title: 'Spatial / Atmos Engine',
      detail: 'Haas 12ms DelayNode + 1.6s Stereo ConvolverNode Impulse Response',
      active: telemetry.spatialEnabled,
      badge: telemetry.spatialEnabled ? 'Haas + Reverb Active' : 'Bypassed',
      icon: Headphones,
    },
    {
      title: 'FFT Analyser & Peak Limiter',
      detail: `AnalyserNode (1024 FFT) → DynamicsCompressorNode (Reduction: ${telemetry.compressorReductionDb.toFixed(1)} dB)`,
      active: true,
      badge: `${telemetry.sampleRate} Hz • ${telemetry.channelCount}ch Out`,
      icon: ShieldCheck,
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-md p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-3xl border border-white/15 bg-zinc-950/95 text-white shadow-2xl overflow-hidden srn-modal-scale"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center"
              style={{ background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }}
            >
              <Cpu className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold tracking-tight">Live Signal Path &amp; Telemetry</h2>
              <p className="text-xs text-zinc-400">
                Real-time Web Audio API DSP graph inspection
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-full hover:bg-white/10 text-zinc-400 hover:text-white transition"
            aria-label="Close telemetry modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          {/* Hardware / Engine Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-white/5 border border-white/10 p-3">
              <div className="text-[11px] uppercase tracking-wider text-zinc-400">Context Rate</div>
              <div className="text-lg font-mono font-semibold mt-0.5">
                {(telemetry.sampleRate / 1000).toFixed(1)} kHz
              </div>
              <div className="text-[11px] text-emerald-400">{telemetry.contextState}</div>
            </div>
            <div className="rounded-2xl bg-white/5 border border-white/10 p-3">
              <div className="text-[11px] uppercase tracking-wider text-zinc-400">Source Bitrate</div>
              <div className="text-lg font-mono font-semibold mt-0.5">
                {telemetry.trackBitrateKbps || '—'} kbps
              </div>
              <div className="text-[11px] text-zinc-400 truncate">{telemetry.trackFormat}</div>
            </div>
            <div className="rounded-2xl bg-white/5 border border-white/10 p-3">
              <div className="text-[11px] uppercase tracking-wider text-zinc-400">Base Latency</div>
              <div className="text-lg font-mono font-semibold mt-0.5">
                {telemetry.baseLatencyMs.toFixed(1)} ms
              </div>
              <div className="text-[11px] text-zinc-400">{telemetry.channelCount} ch Stereo</div>
            </div>
            <div className="rounded-2xl bg-white/5 border border-white/10 p-3">
              <div className="text-[11px] uppercase tracking-wider text-zinc-400">Speed / Pitch</div>
              <div className="text-lg font-mono font-semibold mt-0.5">
                {telemetry.playbackRate.toFixed(2)}x
              </div>
              <div className="text-[11px] text-zinc-400">
                {telemetry.preservesPitch ? 'Pitch Locked' : 'Varispeed'}
              </div>
            </div>
          </div>

          {/* Dual Deck Live Gain Bar */}
          <div className="rounded-2xl bg-white/5 border border-white/10 p-4">
            <div className="flex items-center justify-between text-xs text-zinc-300 mb-2">
              <span className="flex items-center gap-1.5 font-medium">
                <Activity className="w-4 h-4 text-[var(--ink-primary)]" />
                Dual-Deck Equal-Power Crossfader Bus
              </span>
              <span className="font-mono text-zinc-400">
                Deck A: {Math.round(telemetry.deckAGain * 100)}% | Deck B: {Math.round(telemetry.deckBGain * 100)}%
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-75"
                  style={{
                    width: `${Math.round(telemetry.deckAGain * 100)}%`,
                    background: 'var(--ink-primary)',
                  }}
                />
              </div>
              <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-75"
                  style={{
                    width: `${Math.round(telemetry.deckBGain * 100)}%`,
                    background: 'var(--ink-secondary)',
                  }}
                />
              </div>
            </div>
          </div>

          {/* Signal Chain Diagram */}
          <div className="space-y-2.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Active AudioNode Signal Chain
            </div>
            {nodes.map((node, idx) => {
              const Icon = node.icon;
              return (
                <div key={node.title} className="relative">
                  <div
                    className={`flex items-center justify-between gap-3 rounded-2xl border p-3.5 transition ${
                      node.active
                        ? 'bg-white/[0.07] border-white/20'
                        : 'bg-white/[0.02] border-white/5 opacity-70'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                        style={{
                          background: node.active ? 'var(--ink-primary)' : 'rgba(255,255,255,0.08)',
                          color: node.active ? 'var(--ink-on-primary)' : '#a1a1aa',
                        }}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-medium truncate">{node.title}</div>
                        <div className="text-xs text-zinc-400 truncate font-mono">{node.detail}</div>
                      </div>
                    </div>
                    <span
                      className={`text-[11px] px-2.5 py-1 rounded-full font-medium shrink-0 ${
                        node.active
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                          : 'bg-white/5 text-zinc-400 border border-white/10'
                      }`}
                    >
                      {node.badge}
                    </span>
                  </div>
                  {idx < nodes.length - 1 && (
                    <div className="ml-7 h-2.5 w-0.5 bg-white/15" />
                  )}
                </div>
              );
            })}
          </div>

          {(() => {
            const info = dspPipeline.getPathInfo();
            const pathLabel =
              info.path === 'effects' ? 'Effects chain (EQ / Spatial / Sing / Automix)' : info.path === 'loud' ? 'Loud & clear chain' : 'Plain player (no processing)';
            const rows: [string, string][] = currentTrack
              ? [
                  ['Song', `${currentTrack.title} — ${currentTrack.artist}`],
                  ['Source', currentTrack.sourceLabel || currentTrack.album || 'unknown'],
                  ['Format', `${currentTrack.format} · ${currentTrack.bitrateKbps} kbps`],
                  ['Stream length', info.streamSeconds ? `${info.streamSeconds}s (song ${currentTrack.duration}s)` : 'not loaded'],
                  ['Stream host', info.host || 'none'],
                  ['Audio route', pathLabel],
                  ['Audio engine', info.contextState],
                  ['Video id', currentTrack.ytVideoId ? 'yes' : 'no'],
                ]
              : [];
            const coverFails = getCoverFailures();
            const coverByHost = new Map<string, number>();
            for (const f of coverFails) coverByHost.set(f.host, (coverByHost.get(f.host) ?? 0) + 1);
            const coverLine = [...coverByHost.entries()].map(([h, n]) => `${h} x${n}`).join(', ') || 'none';
            const report = [...rows, ['Cover failures', coverLine] as [string, string], ...getStreamHealth().map((e): [string, string] => [e.source, `${e.ok} ok / ${e.fail} failed`])]
              .map(([k, v]) => `${k}: ${v}`)
              .join('\n');
            return (
              <div className="mt-5 rounded-2xl border border-white/10 bg-white/[0.03] p-3.5">
                <div className="flex items-center justify-between mb-2">
                  <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-zinc-400">This song</div>
                  <button
                    onClick={() => void navigator.clipboard?.writeText(report).catch(() => {})}
                    className="text-[11px] font-semibold rounded-full bg-white/10 px-3 py-1 active:scale-95"
                  >
                    Copy report
                  </button>
                </div>
                {rows.length === 0 ? (
                  <div className="text-xs text-zinc-500">Play a song to see where it comes from.</div>
                ) : (
                  <dl className="space-y-1 text-xs">
                    <div className="flex justify-between gap-3">
                      <dt className="text-zinc-400 shrink-0">Cover failures</dt>
                      <dd className="text-zinc-100 text-right truncate">{coverLine}</dd>
                    </div>
                    {rows.map(([k, v]) => (
                      <div key={k} className="flex justify-between gap-3">
                        <dt className="text-zinc-400 shrink-0">{k}</dt>
                        <dd className="text-zinc-100 text-right truncate">{v}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </div>
            );
          })()}

          <div className="mt-5 rounded-2xl border border-white/10 bg-white/[0.03] p-3.5">
            <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-zinc-400 mb-2">
              Audio sources this session
            </div>
            {getStreamHealth().length === 0 ? (
              <div className="text-xs text-zinc-500">
                Nothing looked up yet. Play an online song and the sources it tried will be listed here.
              </div>
            ) : (
              <ul className="space-y-1.5">
                {getStreamHealth().map((entry) => {
                  const pct = Math.round(successRate(entry) * 100);
                  return (
                    <li key={entry.source} className="flex items-center justify-between gap-3 text-xs">
                      <span className="truncate text-zinc-200">{entry.source}</span>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[11px] ${
                          entry.ok === 0
                            ? 'bg-rose-500/20 text-rose-300'
                            : pct >= 60
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {entry.ok} ok · {entry.fail} failed
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
