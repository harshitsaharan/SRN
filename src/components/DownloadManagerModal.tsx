import React from 'react';
import { Check, Download, Loader2, X, XCircle } from 'lucide-react';

export interface DownloadJob {
  id: string;
  title: string;
  artist: string;
  status: 'queued' | 'downloading' | 'started' | 'failed' | 'cancelled';
  message?: string;
}

interface DownloadManagerModalProps {
  isOpen: boolean;
  jobs: DownloadJob[];
  onClose: () => void;
  onClear: () => void;
  onCancel: () => void;
}

const STATUS_LABELS: Record<DownloadJob['status'], string> = {
  queued: 'Waiting',
  downloading: 'Preparing',
  started: 'Handed off',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

export const DownloadManagerModal: React.FC<DownloadManagerModalProps> = ({
  isOpen,
  jobs,
  onClose,
  onClear,
  onCancel,
}) => {
  if (!isOpen) return null;

  const startedCount = jobs.filter((job) => job.status === 'started').length;
  const failedCount = jobs.filter((job) => job.status === 'failed').length;
  const cancelledCount = jobs.filter((job) => job.status === 'cancelled').length;
  const busy = jobs.some((job) => job.status === 'queued' || job.status === 'downloading');

  return (
    <div
      className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/70 p-3 sm:p-6"
      onClick={onClose}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="download-manager-title"
        className="w-full max-w-lg max-h-[85vh] flex flex-col rounded-3xl border border-white/10 bg-zinc-950 text-white shadow-2xl srn-slide-up"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex items-center gap-3 p-5 border-b border-white/10">
          <span className="w-10 h-10 rounded-xl bg-[var(--ink-primary)]/15 text-[var(--ink-primary)] flex items-center justify-center">
            <Download className="w-5 h-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="download-manager-title" className="text-base font-extrabold">Download manager</h2>
            <p className="text-xs text-white/55">
              {startedCount} handed off{failedCount ? ` · ${failedCount} failed` : ''}
              {cancelledCount ? ` · ${cancelledCount} cancelled` : ''}
              {busy ? ' · Preparing downloads' : ''}
            </p>
            <p className="mt-1 text-[10px] leading-relaxed text-white/45">
              Handed off means your browser or Android Downloads accepted the request; check there for completion.
              Cancel stops queued jobs and browser preparation, but not Android transfers already started.
            </p>
          </div>
          <button onClick={onClose} className="p-2 rounded-full hover:bg-white/10" aria-label="Close download manager">
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="overflow-y-auto p-4 space-y-2">
          {jobs.length === 0 ? (
            <div className="py-10 text-center text-sm text-white/50">No recent downloads</div>
          ) : jobs.map((job) => (
            <div key={job.id} className="flex items-center gap-3 rounded-xl bg-white/[0.05] p-3">
              <div className="w-8 h-8 rounded-lg bg-white/[0.07] flex items-center justify-center shrink-0">
                {job.status === 'downloading' || job.status === 'queued' ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[var(--ink-primary)]" />
                ) : job.status === 'started' ? (
                  <Check className="w-4 h-4 text-emerald-400" />
                ) : (
                  <XCircle className="w-4 h-4 text-rose-400" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">{job.title}</div>
                <div className="truncate text-[11px] text-white/50">
                  {job.artist} · {job.message || STATUS_LABELS[job.status]}
                </div>
              </div>
              <span className="shrink-0 text-[10px] text-white/60">{STATUS_LABELS[job.status]}</span>
            </div>
          ))}
        </div>

        <footer className="flex justify-between gap-3 border-t border-white/10 p-4">
          <button
            onClick={onClear}
            disabled={busy || jobs.length === 0}
            className="rounded-full px-4 py-2 text-xs font-bold text-white/65 hover:bg-white/10 disabled:opacity-30"
          >
            Clear history
          </button>
          <div className="flex gap-2">
            {busy && (
              <button
                onClick={onCancel}
                className="rounded-full px-4 py-2 text-xs font-bold text-rose-300 hover:bg-rose-400/10"
              >
                Cancel remaining
              </button>
            )}
            <button
              onClick={onClose}
              className="rounded-full px-5 py-2 text-xs font-bold"
              style={{ background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }}
            >
              Done
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
};
