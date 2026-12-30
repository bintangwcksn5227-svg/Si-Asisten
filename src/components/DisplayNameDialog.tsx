import { Loader2, Users, X } from 'lucide-react';
import { useState } from 'react';

interface DisplayNameDialogProps {
  title: string;
  description: string;
  initialName?: string;
  submitting?: boolean;
  error?: string | null;
  onSubmit: (displayName: string) => void;
  onCancel: () => void;
}

export function DisplayNameDialog({
  title,
  description,
  initialName = '',
  submitting = false,
  error = null,
  onSubmit,
  onCancel,
}: DisplayNameDialogProps) {
  const [name, setName] = useState(initialName);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = name.replace(/\s+/g, ' ').trim();
    if (cleaned.length < 3 || cleaned.length > 20) {
      setLocalError('Nama tampilan harus 3–20 karakter.');
      return;
    }
    setLocalError(null);
    onSubmit(cleaned);
  };

  const shownError = localError || error;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onCancel();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="animate-modal-pop w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-2xl"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft-bg)] text-[var(--accent-text)]">
              <Users className="h-5 w-5" strokeWidth={1.75} />
            </div>
            <div>
              <h2 className="text-base font-bold text-[var(--text-primary)]">{title}</h2>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                {description}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onCancel}
            aria-label="Tutup"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <label className="mb-1.5 block text-xs font-semibold text-[var(--text-secondary)]">
          Nama Tampilan (3–20 karakter)
        </label>
        <input
          type="text"
          autoFocus
          required
          minLength={3}
          maxLength={20}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Contoh: Bintang atau Rani"
          className="h-11 w-full rounded-xl border border-[var(--border-input)] bg-[var(--bg-canvas)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-ring)] focus:outline-none"
        />
        <p className="mt-1.5 text-[11px] text-[var(--text-muted)]">
          Hanya dipakai untuk fitur kolaborasi. Bisa diganti kapan saja di Pengaturan.
        </p>

        {shownError && (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-[var(--status-danger)]/40 bg-[var(--status-danger-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--status-danger)]"
          >
            {shownError}
          </div>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            disabled={submitting}
            onClick={onCancel}
            className="h-10 rounded-xl border border-[var(--border-subtle)] px-4 text-sm font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--accent)] px-5 text-sm font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>{submitting ? 'Menyimpan...' : 'Lanjutkan'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
