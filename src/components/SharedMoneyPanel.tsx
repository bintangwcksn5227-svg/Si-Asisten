import { ArrowDownLeft, ArrowUpRight, ExternalLink, Users } from 'lucide-react';
import type { SharedMoneySummary } from '../types';
import { formatRupiah, formatShortTime } from '../utils/format';

interface SharedMoneyPanelProps {
  summary: SharedMoneySummary;
  onOpenCollabMoney: (taskId: string) => void;
}

export function SharedMoneyPanel({ summary, onOpenCollabMoney }: SharedMoneyPanelProps) {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
          Uang Bersama
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Ringkasan pencatatan dana dari semua Task Collab yang kamu ikuti. Terpisah dari Uang Saku pribadi.
        </p>
      </div>

      {/* Grand Summary */}
      <div className="theme-transition grid grid-cols-1 divide-y divide-[var(--border-subtle)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-[var(--text-muted)]">Saldo Gabungan</div>
          <div
            className={`mt-1 font-mono text-xl font-bold tabular-nums ${
              summary.balance < 0 ? 'text-[var(--status-danger)]' : 'text-[var(--text-primary)]'
            }`}
          >
            {formatRupiah(summary.balance)}
          </div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-[var(--text-muted)]">Total Masuk</div>
          <div className="mt-1 font-mono text-xl font-bold text-[var(--status-success)] tabular-nums">
            {formatRupiah(summary.totalIncome)}
          </div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-[var(--text-muted)]">Total Keluar</div>
          <div className="mt-1 font-mono text-xl font-bold text-[var(--status-danger)] tabular-nums">
            {formatRupiah(summary.totalExpense)}
          </div>
        </div>
      </div>

      {/* Per-Collab Group Ledgers */}
      {summary.groups.length === 0 ? (
        <div className="flex items-center gap-4 rounded-2xl border border-dashed border-[var(--border-input)] bg-[var(--bg-surface)] p-6">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-surface-2)] text-[var(--text-muted)]">
            <Users className="h-5 w-5" strokeWidth={1.75} />
          </div>
          <div>
            <h2 className="text-sm font-bold text-[var(--text-primary)]">Belum ada Task Collab</h2>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Buat Task Collab di menu To-Do List atau terima undangan teman untuk melihat Uang Bersama.
            </p>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {summary.groups.map((group) => (
            <div
              key={group.taskId}
              className="theme-transition overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] p-4 sm:p-5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="truncate text-base font-bold text-[var(--text-primary)]">
                      {group.title}
                    </h2>
                    <span
                      className={`rounded-lg px-2 py-0.5 text-[10px] font-semibold ${
                        group.isCreator
                          ? 'bg-[var(--accent-soft-bg)] text-[var(--accent-text)]'
                          : 'bg-[var(--bg-surface-2)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {group.isCreator ? 'Dikelola olehmu' : 'Hanya lihat'}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-3 font-mono text-xs tabular-nums">
                    <span className="text-[var(--text-primary)]">
                      Saldo: <strong>{formatRupiah(group.balance)}</strong>
                    </span>
                    <span className="text-[var(--status-success)]">
                      +{formatRupiah(group.totalIncome)}
                    </span>
                    <span className="text-[var(--status-danger)]">
                      -{formatRupiah(group.totalExpense)}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onOpenCollabMoney(group.taskId)}
                  className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-[var(--accent-border)] bg-[var(--accent-soft-bg)] px-3.5 text-xs font-semibold text-[var(--accent-text)] hover:bg-[var(--accent)] hover:text-white"
                >
                  <span>{group.isCreator ? 'Kelola di Task' : 'Buka Task'}</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </button>
              </div>

              {group.entries.length === 0 ? (
                <div className="px-4 py-4 text-xs text-[var(--text-muted)] sm:px-5">
                  Belum ada catatan transaksi dana pada task ini.
                </div>
              ) : (
                <ul className="divide-y divide-[var(--border-subtle)]">
                  {group.entries.slice(0, 5).map((entry) => {
                    const isIncome = entry.type === 'income';
                    return (
                      <li key={entry.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                        <div
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                            isIncome
                              ? 'bg-[var(--status-success-bg)] text-[var(--status-success)]'
                              : 'bg-[var(--status-danger-bg)] text-[var(--status-danger)]'
                          }`}
                        >
                          {isIncome ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium text-[var(--text-primary)]">
                            {entry.note}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)]">
                            {entry.contributorName || 'Anggota'} · {formatShortTime(entry.createdAt)}
                          </div>
                        </div>
                        <div
                          className={`shrink-0 font-mono text-sm font-bold tabular-nums ${
                            isIncome ? 'text-[var(--status-success)]' : 'text-[var(--status-danger)]'
                          }`}
                        >
                          {isIncome ? '+' : '-'}
                          {formatRupiah(entry.amount)}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
