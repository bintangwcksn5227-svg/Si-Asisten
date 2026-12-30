import { ArrowDownLeft, ArrowUpRight, Link2, Pencil, Plus, Trash2, Wallet, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ExpenseType, WalletEntry } from '../types';
import { formatRupiah, formatShortTime } from '../utils/format';
import { ConfirmDialog } from './ConfirmDialog';

interface WalletPanelProps {
  entries: WalletEntry[];
  autoOpenFormSignal?: number;
  onAddEntry: (data: { type: ExpenseType; amount: number; note: string }) => void;
  onUpdateEntry: (id: string, data: { type: ExpenseType; amount: number; note: string }) => void;
  onDeleteEntry: (id: string) => void;
}

type WalletFilter = 'all' | 'income' | 'expense';

export function WalletPanel({
  entries,
  autoOpenFormSignal = 0,
  onAddEntry,
  onUpdateEntry,
  onDeleteEntry,
}: WalletPanelProps) {
  const [showForm, setShowForm] = useState(false);
  const [editingEntry, setEditingEntry] = useState<WalletEntry | null>(null);
  const [type, setType] = useState<ExpenseType>('expense');
  const [amountInput, setAmountInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<WalletFilter>('all');
  const [deleteTarget, setDeleteTarget] = useState<WalletEntry | null>(null);
  const [pendingLinkedEdit, setPendingLinkedEdit] = useState<{
    id: string;
    type: ExpenseType;
    amount: number;
    note: string;
  } | null>(null);

  const amountInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (autoOpenFormSignal > 0) {
      setEditingEntry(null);
      setType('expense');
      setAmountInput('');
      setNoteInput('');
      setShowForm(true);
      window.setTimeout(() => amountInputRef.current?.focus(), 60);
    }
  }, [autoOpenFormSignal]);

  const totalIncome = entries
    .filter((e) => e.type === 'income')
    .reduce((acc, cur) => acc + cur.amount, 0);
  const totalExpense = entries
    .filter((e) => e.type === 'expense')
    .reduce((acc, cur) => acc + cur.amount, 0);
  const balance = totalIncome - totalExpense;

  const filtered = entries
    .filter((e) => (filter === 'all' ? true : e.type === filter))
    .sort((a, b) => b.createdAt - a.createdAt);

  const openEdit = (item: WalletEntry) => {
    setEditingEntry(item);
    setType(item.type);
    setAmountInput(String(item.amount));
    setNoteInput(item.note);
    setError('');
    setShowForm(true);
    window.setTimeout(() => amountInputRef.current?.focus(), 60);
  };

  const resetForm = () => {
    setEditingEntry(null);
    setAmountInput('');
    setNoteInput('');
    setError('');
    setShowForm(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const numericVal = parseInt(amountInput.replace(/[^\d]/g, ''), 10);
    if (Number.isNaN(numericVal) || numericVal <= 0) {
      setError('Masukkan nominal angka yang valid.');
      return;
    }
    const cleanNote = noteInput.trim() || (type === 'income' ? 'Pemasukan uang saku' : 'Jajan harian');

    if (editingEntry) {
      if (editingEntry.linkedTaskId) {
        setPendingLinkedEdit({
          id: editingEntry.id,
          type,
          amount: numericVal,
          note: cleanNote,
        });
        return;
      }
      onUpdateEntry(editingEntry.id, { type, amount: numericVal, note: cleanNote });
    } else {
      onAddEntry({ type, amount: numericVal, note: cleanNote });
    }
    resetForm();
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
            Uang Saku
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Ringkasan saldo dan transaksi harianmu (terpisah dari Uang Bersama).
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            if (showForm && !editingEntry) {
              resetForm();
            } else {
              setEditingEntry(null);
              setType('expense');
              setAmountInput('');
              setNoteInput('');
              setError('');
              setShowForm(true);
              window.setTimeout(() => amountInputRef.current?.focus(), 60);
            }
          }}
          className="theme-transition inline-flex h-10 min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-sm font-semibold text-white hover:bg-[var(--accent-hover)] whitespace-nowrap"
        >
          <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          <span>Catat Transaksi</span>
        </button>
      </div>

      {/* 3-Column Financial Summary */}
      <div className="theme-transition grid grid-cols-1 divide-y divide-[var(--border-subtle)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-[var(--text-muted)]">Saldo</div>
          <div
            className={`mt-1 font-mono text-xl font-bold tabular-nums ${
              balance < 0 ? 'text-[var(--status-danger)]' : 'text-[var(--text-primary)]'
            }`}
          >
            {formatRupiah(balance)}
          </div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-[var(--text-muted)]">Pemasukan</div>
          <div className="mt-1 font-mono text-xl font-bold text-[var(--status-success)] tabular-nums">
            {formatRupiah(totalIncome)}
          </div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-[var(--text-muted)]">Pengeluaran</div>
          <div className="mt-1 font-mono text-xl font-bold text-[var(--status-danger)] tabular-nums">
            {formatRupiah(totalExpense)}
          </div>
        </div>
      </div>

      {/* Add / Edit Form */}
      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="animate-msg-in theme-transition rounded-2xl border border-[var(--accent-border)] bg-[var(--bg-surface)] p-4 sm:p-6"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              {editingEntry ? 'Edit Transaksi' : 'Catat Transaksi'}
            </h2>
            <div className="flex items-center gap-2">
              <div className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-1">
                <button
                  type="button"
                  onClick={() => setType('expense')}
                  className={`rounded-md px-3 py-1 text-xs font-semibold whitespace-nowrap ${
                    type === 'expense'
                      ? 'bg-[var(--status-danger)] text-white'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Pengeluaran
                </button>
                <button
                  type="button"
                  onClick={() => setType('income')}
                  className={`rounded-md px-3 py-1 text-xs font-semibold whitespace-nowrap ${
                    type === 'income'
                      ? 'bg-[var(--status-success)] text-white'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Pemasukan
                </button>
              </div>
              <button
                type="button"
                onClick={resetForm}
                aria-label="Tutup form"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="wallet-amount"
                className="mb-2 block text-xs font-semibold text-[var(--text-secondary)]"
              >
                Nominal (Rp)
              </label>
              <input
                ref={amountInputRef}
                id="wallet-amount"
                type="text"
                inputMode="numeric"
                value={amountInput}
                onChange={(e) => {
                  setAmountInput(e.target.value);
                  if (error) setError('');
                }}
                placeholder="Misal: 15000"
                className="h-11 w-full rounded-xl border border-[var(--border-input)] bg-[var(--bg-canvas)] px-3 font-mono text-sm text-[var(--text-primary)] tabular-nums placeholder:font-sans placeholder:text-[var(--text-muted)] focus:border-[var(--accent-ring)] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="wallet-note"
                className="mb-2 block text-xs font-semibold text-[var(--text-secondary)]"
              >
                Keterangan
              </label>
              <input
                id="wallet-note"
                type="text"
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder={type === 'income' ? 'Misal: Uang saku pagi' : 'Misal: Beli bakso'}
                className="h-11 w-full rounded-xl border border-[var(--border-input)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-ring)] focus:outline-none"
              />
            </div>
          </div>

          {error && <p className="mt-2 text-xs font-medium text-[var(--status-danger)]">{error}</p>}

          <div className="mt-4 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={resetForm}
              className="h-10 rounded-xl border border-[var(--border-input)] px-4 text-sm font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              Batal
            </button>
            <button
              type="submit"
              className="h-10 rounded-xl bg-[var(--accent)] px-4 text-sm font-semibold text-white hover:bg-[var(--accent-hover)]"
            >
              Simpan
            </button>
          </div>
        </form>
      )}

      {/* Filter Tabs */}
      <div
        role="tablist"
        aria-label="Filter riwayat uang saku"
        className="inline-flex w-fit items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1"
      >
        {(
          [
            { id: 'all', label: `Semua (${entries.length})` },
            { id: 'income', label: 'Masuk' },
            { id: 'expense', label: 'Keluar' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={filter === tab.id}
            onClick={() => setFilter(tab.id)}
            className={`min-h-[38px] rounded-lg px-3.5 text-xs font-semibold tabular-nums whitespace-nowrap ${
              filter === tab.id
                ? 'bg-[var(--accent-soft-bg)] text-[var(--accent-text)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Transaction List */}
      {filtered.length === 0 ? (
        <div className="flex items-center gap-4 rounded-2xl border border-dashed border-[var(--border-input)] bg-[var(--bg-surface)] p-6">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-surface-2)] text-[var(--text-muted)]">
            <Wallet className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Belum ada catatan uang saku
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-[var(--text-secondary)]">
              Klik Catat Transaksi di atas, buat Task keuangan di To-Do List, atau kirim di obrolan.
            </p>
          </div>
        </div>
      ) : (
        <ul className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          {filtered.map((item) => {
            const isIncome = item.type === 'income';
            return (
              <li
                key={item.id}
                className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-[var(--bg-hover)]"
              >
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                    isIncome
                      ? 'bg-[var(--status-success-bg)] text-[var(--status-success)]'
                      : 'bg-[var(--status-danger-bg)] text-[var(--status-danger)]'
                  }`}
                >
                  {isIncome ? (
                    <ArrowDownLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  ) : (
                    <ArrowUpRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="break-words text-sm font-semibold text-[var(--text-primary)]">
                      {item.note}
                    </span>
                    {item.linkedTaskId && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-soft-bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent-text)]">
                        <Link2 className="h-3 w-3" />
                        Dari Task
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-xs text-[var(--text-muted)] tabular-nums">
                    {isIncome ? 'Masuk' : 'Keluar'} · {formatShortTime(item.createdAt)} ·{' '}
                    {item.source === 'chat'
                      ? 'Dari obrolan'
                      : item.source === 'task'
                        ? 'Sinkron To-Do List'
                        : 'Input manual'}
                  </div>
                </div>

                <div
                  className={`shrink-0 font-mono text-sm font-bold tabular-nums ${
                    isIncome ? 'text-[var(--status-success)]' : 'text-[var(--status-danger)]'
                  }`}
                >
                  {isIncome ? '+' : '-'}
                  {formatRupiah(item.amount)}
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEdit(item)}
                    aria-label={`Edit catatan ${item.note}`}
                    className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-primary)]"
                  >
                    <Pencil className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(item)}
                    aria-label={`Hapus catatan ${item.note}`}
                    className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger)]"
                  >
                    <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {pendingLinkedEdit && (
        <ConfirmDialog
          title="Perbarui Catatan Terhubung?"
          description="Catatan ini berasal dari Task Mandiri. Perubahan jenis dan nominal juga akan memperbarui task tersebut di To-Do List."
          confirmLabel="Ya, Perbarui"
          tone="warning"
          onConfirm={() => {
            onUpdateEntry(pendingLinkedEdit.id, {
              type: pendingLinkedEdit.type,
              amount: pendingLinkedEdit.amount,
              note: pendingLinkedEdit.note,
            });
            setPendingLinkedEdit(null);
            resetForm();
          }}
          onCancel={() => setPendingLinkedEdit(null)}
        />
      )}

      {deleteTarget && (
        <ConfirmDialog
          title="Hapus Catatan Uang Saku?"
          description={
            deleteTarget.linkedTaskId
              ? `Catatan "${deleteTarget.note}" (${formatRupiah(deleteTarget.amount)}) terhubung ke Task Mandiri. Menghapusnya akan melepas nominal keuangan dari task terkait.`
              : `Catatan "${deleteTarget.note}" (${formatRupiah(deleteTarget.amount)}) akan dihapus permanen.`
          }
          confirmLabel="Hapus"
          tone="danger"
          onConfirm={() => {
            onDeleteEntry(deleteTarget.id);
            setDeleteTarget(null);
          }}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}
