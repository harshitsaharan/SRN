import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import React, { useEffect, useMemo, useState } from 'react';
import { Check, Download, Loader2, Share2, Sparkles, X } from 'lucide-react';
import { Track } from '../types/music';
import { generateLyricCardImage, LyricCardTheme } from '../utils/lyricCard';

interface LyricShareModalProps {
  isOpen: boolean;
  track: Track | null;
  activeLyricText: string | null;
  onClose: () => void;
  onNotify?: (message: string) => void;
}

const THEME_OPTIONS: { id: LyricCardTheme; label: string; swatch: string }[] = [
  { id: 'vibrant', label: 'Vibrant', swatch: 'linear-gradient(135deg, #ff375f, #2b0f2c)' },
  { id: 'obsidian', label: 'Obsidian', swatch: 'linear-gradient(135deg, #7b8cff, #09090d)' },
  { id: 'sunset', label: 'Sunset', swatch: 'linear-gradient(135deg, #f59e0b, #4c1d24)' },
  { id: 'minimal', label: 'Clean', swatch: 'linear-gradient(135deg, #ffffff, #dcdce4)' },
];

export const LyricShareModal: React.FC<LyricShareModalProps> = ({
  isOpen,
  track,
  activeLyricText,
  onClose,
  onNotify,
}) => {
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [customQuote, setCustomQuote] = useState('');
  const [theme, setTheme] = useState<LyricCardTheme>('vibrant');
  const [previewUrl, setPreviewUrl] = useState('');
  const [cardBlob, setCardBlob] = useState<Blob | null>(null);
  const [cardFilename, setCardFilename] = useState('srn-lyric-card.png');
  const [rendering, setRendering] = useState(false);

  const lyricLines = track?.lyrics ?? [];

  useEffect(() => {
    if (!isOpen || !track) return;
    if (lyricLines.length > 0) {
      const activeIdx = activeLyricText
        ? lyricLines.findIndex((l) => l.text === activeLyricText)
        : 0;
      const start = activeIdx >= 0 ? activeIdx : 0;
      const initial = [start];
      if (start + 1 < lyricLines.length) initial.push(start + 1);
      setSelectedIndices(initial);
      setCustomQuote('');
    } else {
      setSelectedIndices([]);
      setCustomQuote(`Listening to "${track.title}" by ${track.artist}`);
    }
  }, [isOpen, track?.id]);

  const activeLines = useMemo(() => {
    if (lyricLines.length > 0 && selectedIndices.length > 0) {
      return [...selectedIndices]
        .sort((a, b) => a - b)
        .map((idx) => lyricLines[idx]?.text)
        .filter((t): t is string => Boolean(t));
    }
    return customQuote
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 4);
  }, [customQuote, lyricLines, selectedIndices]);

  useEffect(() => {
    if (!isOpen || !track) return;
    let cancelled = false;
    setRendering(true);
    void generateLyricCardImage({
      track,
      lines: activeLines,
      theme,
    })
      .then((res) => {
        if (cancelled) return;
        setPreviewUrl(res.dataUrl);
        setCardBlob(res.blob);
        setCardFilename(res.filename);
      })
      .catch(() => {
        if (!cancelled) onNotify?.('Could not render lyric card');
      })
      .finally(() => {
        if (!cancelled) setRendering(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, track, activeLines, theme, onNotify]);

  if (!isOpen || !track) return null;

  const toggleLineIndex = (idx: number) => {
    setSelectedIndices((prev) => {
      if (prev.includes(idx)) {
        return prev.length > 1 ? prev.filter((item) => item !== idx) : prev;
      }
      if (prev.length >= 4) {
        return [...prev.slice(1), idx];
      }
      return [...prev, idx];
    });
  };

  const nativeBase64 = (): string => (previewUrl ? previewUrl.split(',')[1] ?? '' : '');

  /** Android app: the web "download" and file-share APIs do not exist in the WebView, so use the native plugins. */
  const nativeShare = async (): Promise<boolean> => {
    if (!Capacitor.isNativePlatform() || !previewUrl) return false;
    try {
      const written = await Filesystem.writeFile({
        path: `lyric-cards/${cardFilename}`,
        data: nativeBase64(),
        directory: Directory.Cache,
        recursive: true,
      });
      await Share.share({
        title: `${track.title} — ${track.artist}`,
        text: `${track.title} — ${track.artist}`,
        files: [written.uri],
        dialogTitle: 'Share lyric card',
      });
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // Closing the share sheet is not an error.
      if (/cancel|dismiss/i.test(message)) return true;
      onNotify?.('Could not open the share sheet');
      return false;
    }
  };

  const nativeSave = async (): Promise<boolean> => {
    if (!Capacitor.isNativePlatform() || !previewUrl) return false;
    try {
      const saved = await Filesystem.writeFile({
        path: `SRN/${cardFilename}`,
        data: nativeBase64(),
        directory: Directory.Documents,
        recursive: true,
      });
      onNotify?.(`Saved to Documents/SRN/${cardFilename}`);
      return Boolean(saved.uri);
    } catch {
      // No permission to write there: let the person pick a place from the share sheet instead.
      return nativeShare();
    }
  };

  const triggerDownload = () => {
    if (Capacitor.isNativePlatform()) {
      void nativeSave();
      return;
    }
    if (!previewUrl) return;
    const link = document.createElement('a');
    link.href = previewUrl;
    link.download = cardFilename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    onNotify?.('Lyric card saved as PNG');
  };

  const handleShare = async () => {
    if (Capacitor.isNativePlatform()) {
      await nativeShare();
      return;
    }
    if (!cardBlob) {
      triggerDownload();
      return;
    }
    try {
      const file = new File([cardBlob], cardFilename, { type: 'image/png' });
      const navWithFiles = navigator as Navigator & {
        canShare?: (data: ShareData) => boolean;
      };
      if (navigator.share && navWithFiles.canShare?.({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: `${track.title} — ${track.artist}`,
          text: activeLines.join(' '),
        });
        return;
      }
    } catch {
      // Fall back to download when file sharing is cancelled/unsupported
    }
    triggerDownload();
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-md p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Share Lyric Card"
        className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-3xl liquid-glass-sheet p-5 text-white space-y-4 srn-modal-scale"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--ink-primary)]" />
            <h2 className="text-base font-black">Share Lyric Card</h2>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-full bg-white/10 hover:bg-white/20"
            aria-label="Close lyric card studio"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
          {/* Card Preview */}
          <div className="sm:col-span-5 flex flex-col items-center gap-3">
            <div className="relative w-full max-w-[230px] aspect-[4/5] rounded-2xl overflow-hidden border border-white/15 bg-black/40 shadow-2xl">
              {previewUrl ? (
                <img src={previewUrl} alt="Lyric share card preview" className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full flex items-center justify-center">
                  <Loader2 className="w-6 h-6 animate-spin text-[var(--ink-primary)]" />
                </div>
              )}
              {rendering && previewUrl && (
                <div className="absolute top-2 right-2 rounded-full bg-black/70 p-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                </div>
              )}
            </div>

            {/* Theme Presets */}
            <div className="flex items-center gap-2">
              {THEME_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTheme(opt.id)}
                  className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold border transition ${
                    theme === opt.id
                      ? 'border-white bg-white/15 text-white'
                      : 'border-white/15 bg-white/[0.04] text-white/70 hover:text-white'
                  }`}
                >
                  <span
                    className="w-3 h-3 rounded-full border border-white/30 shrink-0"
                    style={{ background: opt.swatch }}
                  />
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Lyric Line Selector or Custom Quote */}
          <div className="sm:col-span-7 space-y-3">
            <div className="text-xs font-bold text-white/70">
              {lyricLines.length > 0
                ? 'Tap 1–4 lyric lines to feature on your card:'
                : 'Write a quote from this song:'}
            </div>

            {lyricLines.length > 0 ? (
              <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                {lyricLines.map((line, idx) => {
                  const selected = selectedIndices.includes(idx);
                  return (
                    <button
                      key={`${line.time}-${idx}`}
                      type="button"
                      onClick={() => toggleLineIndex(idx)}
                      className={`w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold transition border ${
                        selected
                          ? 'bg-[var(--ink-primary)]/20 border-[var(--ink-primary)] text-white'
                          : 'bg-white/[0.04] border-white/10 text-white/75 hover:bg-white/[0.08]'
                      }`}
                    >
                      <span className="leading-snug">{line.text}</span>
                      {selected && <Check className="w-3.5 h-3.5 text-[var(--ink-primary)] shrink-0" />}
                    </button>
                  );
                })}
              </div>
            ) : (
              <textarea
                rows={4}
                value={customQuote}
                onChange={(e) => setCustomQuote(e.target.value)}
                placeholder="Type your favorite lines..."
                className="w-full rounded-2xl bg-black/40 border border-white/15 p-3 text-xs text-white outline-none focus:border-white/40 resize-none"
              />
            )}

            <div className="grid grid-cols-2 gap-2.5 pt-2">
              <button
                type="button"
                onClick={triggerDownload}
                disabled={!previewUrl}
                className="flex items-center justify-center gap-2 rounded-2xl border border-white/15 bg-white/10 hover:bg-white/20 py-2.5 text-xs font-extrabold transition disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                Save PNG
              </button>
              <button
                type="button"
                onClick={() => void handleShare()}
                disabled={!previewUrl}
                className="flex items-center justify-center gap-2 rounded-2xl py-2.5 text-xs font-extrabold shadow-lg transition active:scale-95 disabled:opacity-50"
                style={{ background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }}
              >
                <Share2 className="w-4 h-4" />
                Share Image
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
