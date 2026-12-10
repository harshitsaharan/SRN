import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bot,
  Download,
  Eye,
  EyeOff,
  Layers,
  Monitor,
  Moon,
  Palette,
  Radio,
  Sparkles,
  Sun,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { AppSettings, GlassStyle, InkPalette, ShelfId, ThemeMode } from '../types/music';

interface CustomisationDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  settings: AppSettings;
  autoInkPalette: InkPalette;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onExportBackup?: () => void;
  onImportBackup?: (jsonText: string) => void | Promise<void>;
}

const SHELF_META: Record<ShelfId, { label: string; desc: string }> = {
  flow: { label: 'Flow Endless Mix', desc: 'Adaptive personal radio & taste engine' },
  quickPicks: { label: 'Quick Picks', desc: 'Instant audiophile library grid' },
  recent: { label: 'Recently Played', desc: 'Your latest listening sessions' },
  stats: { label: 'Replay & Telemetry Stats', desc: 'Top tracks, playtime & artist affinity' },
};

const COLOR_SWATCHES = ['#ff375f', '#38bdf8', '#a855f7', '#10b981', '#f59e0b', '#f43f5e'];

export const CustomisationDrawer: React.FC<CustomisationDrawerProps> = ({
  isOpen,
  onClose,
  settings,
  autoInkPalette,
  onUpdateSettings,
  onExportBackup,
  onImportBackup,
}) => {
  const backupFileRef = useRef<HTMLInputElement | null>(null);
  const [backupImporting, setBackupImporting] = useState(false);
  const [backupImportError, setBackupImportError] = useState('');
  if (!isOpen) return null;

  const isLight = settings.theme === 'light';
  const surfaceClass = isLight
    ? 'bg-white/95 text-zinc-900 border-zinc-200'
    : 'liquid-glass-sheet text-white border-white/15';
  const cardClass = isLight
    ? 'bg-zinc-100/80 border-zinc-200'
    : 'bg-white/[0.05] border-white/10';
  const mutedText = isLight ? 'text-zinc-500' : 'text-zinc-400';

  const themes: { id: ThemeMode; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'dark', label: 'Dark Glass', icon: Moon },
    { id: 'light', label: 'Daylight', icon: Sun },
    { id: 'oled', label: 'OLED Black', icon: Monitor },
  ];

  const moveShelf = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= settings.shelfOrder.length) return;
    const next = [...settings.shelfOrder];
    [next[idx], next[target]] = [next[target], next[idx]];
    onUpdateSettings({ shelfOrder: next });
  };

  const toggleShelfVisibility = (shelf: ShelfId) => {
    const exists = settings.hiddenShelves.includes(shelf);
    onUpdateSettings({
      hiddenShelves: exists
        ? settings.hiddenShelves.filter((s) => s !== shelf)
        : [...settings.hiddenShelves, shelf],
    });
  };

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/55 backdrop-blur-sm" onClick={onClose}>
      <div
        className={`w-full max-w-md h-full border-l backdrop-blur-2xl shadow-2xl flex flex-col srn-drawer-right ${surfaceClass}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-500/15">
          <div className="flex items-center gap-3">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center"
              style={{ background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }}
            >
              <Palette className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold">Customisation Hub</h2>
              <p className={`text-xs ${mutedText}`}>Automatic Ink, Themes &amp; Layout</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-full hover:bg-zinc-500/15 transition"
            aria-label="Close customisation drawer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Glass Material: Liquid Glass vs Frosted Glass */}
          <div className={`rounded-2xl border p-4 space-y-3 ${cardClass}`}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold flex items-center gap-2">
                <Layers className="w-4 h-4 text-[var(--ink-primary)]" />
                Glass Material
              </h3>
              <span className={`text-[11px] font-semibold capitalize ${mutedText}`}>
                {settings.glassStyle === 'liquid' ? 'Liquid Glass' : 'Frosted Glass'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {(
                [
                  {
                    id: 'liquid' as GlassStyle,
                    title: 'Liquid Glass',
                    desc: 'Specular refraction & glowing rim',
                  },
                  {
                    id: 'frosted' as GlassStyle,
                    title: 'Frosted Glass',
                    desc: 'Soft satin matte blur',
                  },
                ]
              ).map((g) => {
                const active = settings.glassStyle === g.id;
                return (
                  <button
                    key={g.id}
                    onClick={() => onUpdateSettings({ glassStyle: g.id })}
                    className={`rounded-xl p-3 border text-left transition ${
                      active ? 'ring-2 ring-[var(--ink-primary)]' : ''
                    } ${g.id === 'liquid' ? 'srn-preview-liquid' : 'srn-preview-frosted'} text-white`}
                  >
                    <div className="text-xs font-bold">{g.title}</div>
                    <div className="text-[10px] text-white/70 mt-0.5 leading-snug">{g.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Theme Mode */}
          <div className={`rounded-2xl border p-4 space-y-3 ${cardClass}`}>
            <h3 className="text-sm font-semibold">Surface Theme</h3>
            <div className="grid grid-cols-3 gap-2">
              {themes.map((t) => {
                const Icon = t.icon;
                const active = settings.theme === t.id;
                return (
                  <button
                    key={t.id}
                    onClick={() => onUpdateSettings({ theme: t.id })}
                    className="rounded-xl p-2.5 border flex flex-col items-center gap-1.5 text-xs font-medium transition"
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
                    <Icon className="w-4 h-4" />
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Automatic Ink vs Manual Hex Colors */}
          <div className={`rounded-2xl border p-4 space-y-4 ${cardClass}`}>
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[var(--ink-primary)]" />
                  Ink Color Engine
                </h3>
                <p className={`text-xs ${mutedText}`}>
                  Canvas pixel extraction with WCAG contrast calibration
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => onUpdateSettings({ inkMode: 'auto' })}
                className="py-2 px-3 rounded-xl text-xs font-semibold border transition"
                style={
                  settings.inkMode === 'auto'
                    ? {
                        background: 'var(--ink-primary)',
                        color: 'var(--ink-on-primary)',
                        borderColor: 'var(--ink-primary)',
                      }
                    : { borderColor: isLight ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.12)' }
                }
              >
                Automatic Artwork Ink
              </button>
              <button
                onClick={() => onUpdateSettings({ inkMode: 'manual' })}
                className="py-2 px-3 rounded-xl text-xs font-semibold border transition"
                style={
                  settings.inkMode === 'manual'
                    ? {
                        background: 'var(--ink-primary)',
                        color: 'var(--ink-on-primary)',
                        borderColor: 'var(--ink-primary)',
                      }
                    : { borderColor: isLight ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.12)' }
                }
              >
                Manual Pinned Hex
              </button>
            </div>

            {settings.inkMode === 'auto' ? (
              <div className="space-y-2 pt-1">
                <div className={`text-xs ${mutedText}`}>Extracted from current artwork:</div>
                <div className="flex items-center gap-3">
                  {[
                    { label: 'Primary', hex: autoInkPalette.primary },
                    { label: 'Secondary', hex: autoInkPalette.secondary },
                    { label: 'Lyrics', hex: autoInkPalette.lyrics },
                    { label: 'Tint Bg', hex: autoInkPalette.bg },
                  ].map((swatch) => (
                    <div key={swatch.label} className="flex flex-col items-center gap-1">
                      <div
                        className="w-9 h-9 rounded-xl border border-white/20 shadow-inner"
                        style={{ background: swatch.hex }}
                      />
                      <span className={`text-[10px] font-mono ${mutedText}`}>{swatch.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-3 pt-1">
                {(
                  [
                    { key: 'accent', label: 'Buttons & Accents' },
                    { key: 'seekbar', label: 'Seekbar & Progress' },
                    { key: 'lyrics', label: 'Active Lyrics Highlight' },
                  ] as const
                ).map((field) => (
                  <div key={field.key} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span>{field.label}</span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] opacity-75">
                          {settings.manualInk[field.key]}
                        </span>
                        <input
                          type="color"
                          value={settings.manualInk[field.key]}
                          onChange={(e) =>
                            onUpdateSettings({
                              manualInk: { ...settings.manualInk, [field.key]: e.target.value },
                            })
                          }
                          className="w-7 h-7 rounded-lg cursor-pointer border-0 bg-transparent"
                        />
                      </div>
                    </div>
                    <div className="flex gap-1.5">
                      {COLOR_SWATCHES.map((hex) => (
                        <button
                          key={hex}
                          onClick={() =>
                            onUpdateSettings({
                              manualInk: { ...settings.manualInk, [field.key]: hex },
                            })
                          }
                          className="w-6 h-6 rounded-full border border-white/25 transition hover:scale-110"
                          style={{ background: hex }}
                          aria-label={`Set ${field.label} to ${hex}`}
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Accessibility & Hardware */}
          <div className={`rounded-2xl border p-4 space-y-3 ${cardClass}`}>
            <h3 className="text-sm font-semibold">Motion &amp; Feedback</h3>
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-medium">Reduced Motion</div>
                <div className={`text-[11px] ${mutedText}`}>
                  Disables morphing &amp; ambient glow animations
                </div>
              </div>
              <button
                onClick={() => onUpdateSettings({ reducedMotion: !settings.reducedMotion })}
                className={`relative w-11 h-6 rounded-full transition-colors ${
                  settings.reducedMotion ? '' : isLight ? 'bg-zinc-300' : 'bg-white/15'
                }`}
                style={settings.reducedMotion ? { background: 'var(--ink-primary)' } : undefined}
                role="switch"
                aria-checked={settings.reducedMotion}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    settings.reducedMotion ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <div>
                <div className="text-xs font-medium flex items-center gap-1.5">
                  <Volume2 className="w-3.5 h-3.5 text-[var(--ink-primary)]" />
                  Classipod Wheel Click Sound
                </div>
                <div className={`text-[11px] ${mutedText}`}>
                  Synthesized tactile click when spinning the iPod wheel
                </div>
              </div>
              <button
                onClick={() => onUpdateSettings({ clickWheelSound: !settings.clickWheelSound })}
                className={`relative w-11 h-6 rounded-full transition-colors ${
                  settings.clickWheelSound ? '' : isLight ? 'bg-zinc-300' : 'bg-white/15'
                }`}
                style={settings.clickWheelSound ? { background: 'var(--ink-primary)' } : undefined}
                role="switch"
                aria-checked={settings.clickWheelSound}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    settings.clickWheelSound ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Home Shelves Order */}
          <div className={`rounded-2xl border p-4 space-y-3 ${cardClass}`}>
            <div>
              <h3 className="text-sm font-semibold">Home Shelves Order</h3>
              <p className={`text-xs ${mutedText}`}>Reorder or hide shelves on the Home screen</p>
            </div>
            <div className="space-y-2">
              {settings.shelfOrder.map((shelfId, idx) => {
                const hidden = settings.hiddenShelves.includes(shelfId);
                return (
                  <div
                    key={shelfId}
                    className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 ${
                      isLight ? 'bg-white border-zinc-200' : 'bg-black/25 border-white/10'
                    } ${hidden ? 'opacity-50' : ''}`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{SHELF_META[shelfId].label}</div>
                      <div className={`text-[10px] truncate ${mutedText}`}>{SHELF_META[shelfId].desc}</div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => moveShelf(idx, -1)}
                        disabled={idx === 0}
                        className="p-1.5 rounded-lg hover:bg-zinc-500/15 disabled:opacity-25"
                        aria-label="Move shelf up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => moveShelf(idx, 1)}
                        disabled={idx === settings.shelfOrder.length - 1}
                        className="p-1.5 rounded-lg hover:bg-zinc-500/15 disabled:opacity-25"
                        aria-label="Move shelf down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => toggleShelfVisibility(shelfId)}
                        className="p-1.5 rounded-lg hover:bg-zinc-500/15"
                        aria-label={hidden ? 'Show shelf' : 'Hide shelf'}
                      >
                        {hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* AI Guardrails & ListenBrainz Scrobbling */}
          <div className={`rounded-2xl border p-4 space-y-4 ${cardClass}`}>
            <h3 className="text-sm font-semibold">AI Guardrails &amp; Scrobbling</h3>

            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-medium flex items-center gap-1.5">
                  <Bot className="w-3.5 h-3.5 text-amber-400" />
                  AI Upload Strict Mode
                </div>
                <div className={`text-[11px] ${mutedText}`}>
                  Flags AI uploads with a badge and auto-skips them during playback
                </div>
              </div>
              <button
                onClick={() => onUpdateSettings({ aiStrictMode: !settings.aiStrictMode })}
                className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${
                  settings.aiStrictMode ? '' : isLight ? 'bg-zinc-300' : 'bg-white/15'
                }`}
                style={settings.aiStrictMode ? { background: 'var(--ink-primary)' } : undefined}
                role="switch"
                aria-checked={settings.aiStrictMode}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    settings.aiStrictMode ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="space-y-1.5 pt-1 border-t border-zinc-500/15">
              <label className="text-xs font-medium flex items-center gap-1.5">
                <Radio className="w-3.5 h-3.5 text-[var(--ink-primary)]" />
                ListenBrainz User Token (Optional)
              </label>
              <input
                type="password"
                value={settings.listenBrainzToken}
                onChange={(e) => onUpdateSettings({ listenBrainzToken: e.target.value })}
                placeholder="Paste ListenBrainz token to enable scrobbling..."
                className={`w-full px-3 py-2 rounded-xl border text-xs font-mono outline-none ${
                  isLight
                    ? 'bg-white border-zinc-300 text-zinc-900'
                    : 'bg-black/30 border-white/15 text-white'
                }`}
              />
              <p className={`text-[10px] ${mutedText}`}>
                {settings.listenBrainzToken.trim()
                  ? 'Connected — submits playing_now & completed listens to api.listenbrainz.org'
                  : 'Scrobbling remains paused until a token is provided'}
              </p>
            </div>
          </div>

          {/* Portable Backup Export / Import */}
          {(onExportBackup || onImportBackup) && (
            <div className={`rounded-2xl border p-4 space-y-3 ${cardClass}`}>
              <div>
                <h3 className="text-sm font-semibold">Settings &amp; Flow Backup</h3>
                <p className={`text-xs ${mutedText}`}>
                  Export or restore your settings, playlists, favorites, and Flow tuner
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {onExportBackup && (
                  <button
                    onClick={onExportBackup}
                    className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-semibold border transition ${
                      isLight ? 'border-zinc-300 hover:bg-zinc-200' : 'border-white/15 hover:bg-white/10'
                    }`}
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export JSON
                  </button>
                )}
                {onImportBackup && (
                  <>
                    <button
                      onClick={() => backupFileRef.current?.click()}
                      disabled={backupImporting}
                      aria-busy={backupImporting}
                      className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-semibold border transition ${
                        isLight
                          ? 'border-zinc-300 hover:bg-zinc-200 disabled:opacity-50'
                          : 'border-white/15 hover:bg-white/10 disabled:opacity-50'
                      }`}
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {backupImporting ? 'Restoring...' : 'Import JSON'}
                    </button>
                    <input
                      ref={backupFileRef}
                      type="file"
                      accept=".json,application/json"
                      className="hidden"
                      disabled={backupImporting}
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (!f || !onImportBackup) return;
                        setBackupImporting(true);
                        setBackupImportError('');
                        try {
                          await onImportBackup(await f.text());
                        } catch {
                          setBackupImportError('Could not read this backup file.');
                        } finally {
                          setBackupImporting(false);
                        }
                      }}
                    />
                  </>
                )}
              </div>
              {backupImporting && (
                <p role="status" className={`text-xs ${mutedText}`}>
                  Validating and restoring your backup...
                </p>
              )}
              {backupImportError && (
                <p role="alert" className="text-xs text-rose-500">
                  {backupImportError}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
