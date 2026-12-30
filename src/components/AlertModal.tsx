import { BellRing, Clock, Volume2, X } from 'lucide-react';
import type { ActiveAlert } from '../types';

interface AlertModalProps {
  alert: ActiveAlert;
  onDismiss: () => void;
  onSnooze: () => void;
  onReplaySound: () => void;
  onCompleteTask?: () => void;
}

export function AlertModal({
  alert,
  onDismiss,
  onSnooze,
  onReplaySound,
  onCompleteTask,
}: AlertModalProps) {
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="alert-modal-title"
      aria-describedby="alert-modal-desc"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
    >
      <div className="animate-modal-pop theme-transition w-full max-w-md overflow-hidden rounded-3xl border border-[var(--accent-border)] bg-[var(--bg-surface)] shadow-2xl">
        <div className="theme-transition flex items-center justify-between bg-[var(--accent)] px-6 py-4">
          <div className="flex items-center gap-2.5 text-white">
            <BellRing className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            <span className="text-sm font-extrabold tracking-tight">
              {alert.kind === 'timer'
                ? 'Timer Fokus Selesai'
                : alert.kind === 'test'
                  ? 'Simulasi Alarm'
                  : 'Pengingat Task Tiba'}
            </span>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Tutup peringatan"
            className="rounded-lg p-1 text-white/80 transition-colors hover:bg-black/15 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6">
          <h2 id="alert-modal-title" className="text-xl font-extrabold tracking-tight text-[var(--text-primary)]">
            {alert.title}
          </h2>
          <div className="mt-1.5 flex items-center gap-1.5 font-mono text-xs font-semibold text-[var(--accent-text)] tabular-nums">
            <Clock className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>{alert.timeLabel}</span>
          </div>

          <p id="alert-modal-desc" className="mt-4 text-sm leading-relaxed text-[var(--text-secondary)]">
            {alert.message}
          </p>

          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
            {alert.kind === 'task' && onCompleteTask && (
              <button
                type="button"
                onClick={onCompleteTask}
                className="inline-flex h-11 flex-1 items-center justify-center rounded-xl bg-[var(--status-success)] px-5 text-sm font-semibold text-white transition-opacity hover:opacity-90 whitespace-nowrap"
              >
                Tandai Selesai
              </button>
            )}

            {alert.kind === 'task' && (
              <button
                type="button"
                onClick={onSnooze}
                className="inline-flex h-11 items-center justify-center rounded-xl border border-[var(--border-input)] bg-[var(--bg-surface-2)] px-4 text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] whitespace-nowrap"
              >
                Tunda 5 Menit
              </button>
            )}

            {alert.kind !== 'task' && (
              <button
                type="button"
                onClick={onDismiss}
                className="inline-flex h-11 flex-1 items-center justify-center rounded-xl bg-[var(--accent)] px-5 text-sm font-semibold text-white hover:bg-[var(--accent-hover)] whitespace-nowrap"
              >
                Oke, Mengerti
              </button>
            )}

            <button
              type="button"
              onClick={onReplaySound}
              className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-[var(--accent-border)] bg-[var(--accent-soft-bg)] px-4 text-sm font-semibold text-[var(--accent-text)] hover:bg-[var(--accent)] hover:text-white whitespace-nowrap"
            >
              <Volume2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>Bunyi</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
