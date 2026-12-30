import {
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  Circle,
  Flag,
  LayoutGrid,
  Link2,
  List,
  Pencil,
  Pin,
  PinOff,
  Plus,
  StickyNote,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type {
  CollabInvite,
  CollabInvitePreview,
  CollabTask,
  ExpenseType,
  PersonalNote,
  PersonalTask,
  ReminderUnit,
  TaskPriority,
  TaskReminder,
  UserProfile,
} from '../types';
import { ApiError, apiRequest } from '../utils/api';
import {
  formatCountdown,
  formatRupiah,
  formatShortIndonesianDate,
  formatShortTime,
  toLocalDateStr,
} from '../utils/format';
import { CollabTaskDetail } from './CollabTaskDetail';
import { ConfirmDialog } from './ConfirmDialog';

type StatusTab = 'active' | 'done' | 'all';
type KindFilter = 'all' | 'mandiri' | 'collab';
type PriorityFilter = 'all' | TaskPriority;
type DeadlineFilter = 'all' | 'today' | 'upcoming' | 'overdue' | 'none';
type ViewMode = 'list' | 'card';

interface CreateCollabPayload {
  title: string;
  description: string;
  priority: TaskPriority;
  deadlineMs: number | null;
  requireProof: boolean;
  reminders: TaskReminder[];
  subtasks: string[];
}

interface TodoPanelProps {
  currentUser: UserProfile | null;
  personalTasks: PersonalTask[];
  notes: PersonalNote[];
  collabTasks: CollabTask[];
  invites: CollabInvite[];
  nowMs: number;
  autoOpenNewSignal?: number;
  selectedCollabId: string | null;
  selectedCollabTab?: 'subtasks' | 'money' | 'comments' | 'members';
  onSelectCollab: (taskId: string | null, tab?: 'subtasks' | 'money' | 'comments' | 'members') => void;
  onRefreshAll: () => Promise<void>;
  onCollabUpdated: (task: CollabTask) => void;
  onCollabRemoved: (taskId: string) => void;
  onRespondInvite: (taskId: string, accept: boolean) => Promise<void>;
  onCreatePersonalTask: (input: {
    title: string;
    description: string;
    priority: TaskPriority;
    deadlineMs: number | null;
    reminders: TaskReminder[];
    financeType: ExpenseType | null;
    financeAmount: number | null;
    source: 'form' | 'chat';
  }) => void;
  onUpdatePersonalTask: (
    id: string,
    patch: {
      title?: string;
      description?: string;
      priority?: TaskPriority;
      deadlineMs?: number | null;
      reminders?: TaskReminder[];
      financeType?: ExpenseType | null;
      financeAmount?: number | null;
      completed?: boolean;
    },
  ) => void;
  onDeletePersonalTask: (id: string) => void;
  onAddNote: (content: string) => void;
  onTogglePinNote: (id: string) => void;
  onDeleteNote: (id: string) => void;
  onRequestCreateCollab: (payload: CreateCollabPayload) => Promise<boolean>;
  onOpenInvitePreview: (preview: CollabInvitePreview) => void;
}

const REMINDER_UNITS: Array<{ id: ReminderUnit; label: string; ms: number }> = [
  { id: 'minute', label: 'menit', ms: 60_000 },
  { id: 'hour', label: 'jam', ms: 3_600_000 },
  { id: 'day', label: 'hari', ms: 86_400_000 },
  { id: 'month', label: 'bulan', ms: 30 * 86_400_000 },
];

function toDatetimeLocalValue(ms: number | null): string {
  if (!ms) return '';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromDatetimeLocalValue(val: string): number | null {
  if (!val) return null;
  const ms = new Date(val).getTime();
  return Number.isFinite(ms) ? ms : null;
}

function priorityBadge(p: TaskPriority) {
  if (p === 'high') {
    return { label: 'Tinggi', cls: 'bg-[var(--status-danger-bg)] text-[var(--status-danger)]' };
  }
  if (p === 'low') {
    return { label: 'Rendah', cls: 'bg-[var(--bg-surface-2)] text-[var(--text-secondary)]' };
  }
  return { label: 'Sedang', cls: 'bg-[var(--status-warning-bg)] text-[var(--status-warning)]' };
}

export function TodoPanel({
  currentUser,
  personalTasks,
  notes,
  collabTasks,
  invites,
  nowMs,
  autoOpenNewSignal = 0,
  selectedCollabId,
  selectedCollabTab = 'subtasks',
  onSelectCollab,
  onRefreshAll,
  onCollabUpdated,
  onCollabRemoved,
  onRespondInvite,
  onCreatePersonalTask,
  onUpdatePersonalTask,
  onDeletePersonalTask,
  onAddNote,
  onTogglePinNote,
  onDeleteNote,
  onRequestCreateCollab,
  onOpenInvitePreview,
}: TodoPanelProps) {
  const [statusTab, setStatusTab] = useState<StatusTab>('active');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>('all');
  const [deadlineFilter, setDeadlineFilter] = useState<DeadlineFilter>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('list');

  // Task Modal (Create / Edit Mandiri or Create Collab)
  const [showModal, setShowModal] = useState(false);
  const [modalKind, setModalKind] = useState<'mandiri' | 'collab'>('mandiri');
  const [editingTask, setEditingTask] = useState<PersonalTask | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formPriority, setFormPriority] = useState<TaskPriority>('medium');
  const [formDeadline, setFormDeadline] = useState('');
  const [enableReminders, setEnableReminders] = useState(false);
  const [reminderRows, setReminderRows] = useState<Array<{ value: number; unit: ReminderUnit }>>([
    { value: 15, unit: 'minute' },
  ]);
  const [formFinanceType, setFormFinanceType] = useState<'none' | ExpenseType>('none');
  const [formFinanceAmount, setFormFinanceAmount] = useState('');
  const [formRequireProof, setFormRequireProof] = useState(false);
  const [collabSubtaskDrafts, setCollabSubtaskDrafts] = useState<string[]>(['']);
  const [formError, setFormError] = useState<string | null>(null);
  const [savingTask, setSavingTask] = useState(false);

  // Confirm dialogs
  const [deleteTaskTarget, setDeleteTaskTarget] = useState<PersonalTask | null>(null);
  const [pendingEditConfirm, setPendingEditConfirm] = useState(false);

  // Notes quick CRUD
  const [noteDraft, setNoteDraft] = useState('');

  // Join Collab by one-time invite link/code
  const [showJoinForm, setShowJoinForm] = useState(false);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [joiningLink, setJoiningLink] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joinCooldownSec, setJoinCooldownSec] = useState(0);

  useEffect(() => {
    if (joinCooldownSec <= 0) return;
    const t = window.setInterval(() => setJoinCooldownSec((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearInterval(t);
  }, [joinCooldownSec]);

  useEffect(() => {
    if (autoOpenNewSignal > 0) {
      openCreateModal('mandiri');
    }
  }, [autoOpenNewSignal]);

  const activeCollabTask = useMemo(
    () => (selectedCollabId ? collabTasks.find((t) => t.id === selectedCollabId) ?? null : null),
    [selectedCollabId, collabTasks],
  );

  const openCreateModal = (kind: 'mandiri' | 'collab' = 'mandiri') => {
    setEditingTask(null);
    setModalKind(kind);
    setFormTitle('');
    setFormDesc('');
    setFormPriority('medium');
    setFormDeadline('');
    setEnableReminders(false);
    setReminderRows([{ value: 15, unit: 'minute' }]);
    setFormFinanceType('none');
    setFormFinanceAmount('');
    setFormRequireProof(false);
    setCollabSubtaskDrafts(['']);
    setFormError(null);
    setShowModal(true);
  };

  const openEditMandiriModal = (task: PersonalTask) => {
    setEditingTask(task);
    setModalKind('mandiri');
    setFormTitle(task.title);
    setFormDesc(task.description);
    setFormPriority(task.priority);
    setFormDeadline(toDatetimeLocalValue(task.deadlineMs));
    const hasRem = task.reminders.length > 0;
    setEnableReminders(hasRem);
    setReminderRows(
      hasRem
        ? task.reminders.map((r) => ({ value: r.value, unit: r.unit }))
        : [{ value: 15, unit: 'minute' }],
    );
    setFormFinanceType(task.financeType ?? 'none');
    setFormFinanceAmount(task.financeAmount ? String(task.financeAmount) : '');
    setFormError(null);
    setShowModal(true);
  };

  const buildRemindersPayload = (deadlineMs: number | null): { ok: true; reminders: TaskReminder[] } | { ok: false; error: string } => {
    if (!enableReminders) return { ok: true, reminders: [] };
    if (!deadlineMs) {
      return { ok: false, error: 'Tenggat waktu wajib diisi jika pengingat diaktifkan.' };
    }
    const now = Date.now();
    const out: TaskReminder[] = [];
    for (let i = 0; i < reminderRows.length; i++) {
      const row = reminderRows[i];
      const unitInfo = REMINDER_UNITS.find((u) => u.id === row.unit) ?? REMINDER_UNITS[0];
      const safeVal = Math.max(0, Math.round(Number(row.value) || 0));
      const fireAt = deadlineMs - safeVal * unitInfo.ms;
      if (fireAt < now - 5_000) {
        return {
          ok: false,
          error: `Pengingat #${i + 1} (${safeVal} ${unitInfo.label} sebelum tenggat) sudah terlewat dari waktu sekarang.`,
        };
      }
      out.push({
        id: `rem_${Date.now()}_${i}`,
        unit: row.unit,
        value: safeVal,
        fireAt,
      });
    }
    return { ok: true, reminders: out };
  };

  const executeSaveTask = async () => {
    setFormError(null);
    const title = formTitle.trim();
    if (!title) {
      setFormError('Judul task wajib diisi.');
      return;
    }

    const deadlineMs = fromDatetimeLocalValue(formDeadline);
    const remResult = buildRemindersPayload(deadlineMs);
    if (!remResult.ok) {
      setFormError(remResult.error);
      return;
    }

    if (modalKind === 'mandiri') {
      let financeType: ExpenseType | null = null;
      let financeAmount: number | null = null;
      if (formFinanceType !== 'none') {
        const numeric = parseInt(formFinanceAmount.replace(/[^\d]/g, ''), 10);
        if (Number.isNaN(numeric) || numeric <= 0) {
          setFormError('Masukkan nominal angka yang valid untuk pencatatan Uang Saku.');
          return;
        }
        financeType = formFinanceType;
        financeAmount = numeric;
      }

      if (editingTask) {
        onUpdatePersonalTask(editingTask.id, {
          title,
          description: formDesc.trim(),
          priority: formPriority,
          deadlineMs,
          reminders: remResult.reminders,
          financeType,
          financeAmount,
        });
      } else {
        onCreatePersonalTask({
          title,
          description: formDesc.trim(),
          priority: formPriority,
          deadlineMs,
          reminders: remResult.reminders,
          financeType,
          financeAmount,
          source: 'form',
        });
      }
      setShowModal(false);
      setPendingEditConfirm(false);
      return;
    }

    // Create Collab Task (may open DisplayNameDialog if device isn't registered yet)
    setSavingTask(true);
    try {
      const subtasks = collabSubtaskDrafts.map((s) => s.trim()).filter(Boolean);
      const closedOrQueued = await onRequestCreateCollab({
        title,
        description: formDesc.trim(),
        priority: formPriority,
        deadlineMs,
        requireProof: formRequireProof,
        reminders: remResult.reminders,
        subtasks,
      });
      if (closedOrQueued) {
        setShowModal(false);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal membuat task collab.');
    } finally {
      setSavingTask(false);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (
      editingTask &&
      (editingTask.financeType || formFinanceType !== 'none') &&
      !pendingEditConfirm
    ) {
      setPendingEditConfirm(true);
      return;
    }
    void executeSaveTask();
  };

  const handleToggleComplete = (task: PersonalTask) => {
    onUpdatePersonalTask(task.id, { completed: !task.completed });
  };

  const handleConfirmDeleteTask = () => {
    if (!deleteTaskTarget) return;
    onDeletePersonalTask(deleteTaskTarget.id);
    setDeleteTaskTarget(null);
  };

  const handleAddNote = (e: React.FormEvent) => {
    e.preventDefault();
    const content = noteDraft.trim();
    if (!content) return;
    onAddNote(content);
    setNoteDraft('');
  };

  const handleTogglePinNote = (note: PersonalNote) => {
    onTogglePinNote(note.id);
  };

  const handleDeleteNote = (noteId: string) => {
    onDeleteNote(noteId);
  };

  const handleJoinByCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoinError(null);
    const raw = joinCodeInput.trim();
    if (!raw) return;

    let code = raw;
    try {
      if (raw.includes('invite=')) {
        const parsed = new URL(raw, window.location.origin);
        const param = parsed.searchParams.get('invite');
        if (param) code = param;
      }
    } catch {
      // Treat as raw code
    }

    setJoiningLink(true);
    try {
      const res = await apiRequest<{ preview: CollabInvitePreview }>('/api/collab/invite-preview', {
        method: 'POST',
        body: JSON.stringify({ code: code.trim() }),
      });
      setJoinCodeInput('');
      setShowJoinForm(false);
      onOpenInvitePreview(res.preview);
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        const retrySec = Number(err.data.retryAfterSec) || 60;
        setJoinCooldownSec(retrySec);
        setJoinError(err.message);
      } else {
        setJoinError(err instanceof Error ? err.message : 'Kode undangan tidak ditemukan atau tidak valid.');
      }
    } finally {
      setJoiningLink(false);
    }
  };

  const todayStr = toLocalDateStr(new Date(nowMs));

  const matchesDeadline = (deadlineMs: number | null) => {
    if (deadlineFilter === 'all') return true;
    if (deadlineFilter === 'none') return !deadlineMs;
    if (!deadlineMs) return false;
    const dateStr = toLocalDateStr(new Date(deadlineMs));
    if (deadlineFilter === 'today') return dateStr === todayStr;
    if (deadlineFilter === 'overdue') return deadlineMs < nowMs;
    if (deadlineFilter === 'upcoming') return deadlineMs >= nowMs;
    return true;
  };

  const filteredPersonal = useMemo(() => {
    return personalTasks
      .filter((t) => {
        if (statusTab === 'active' && t.completed) return false;
        if (statusTab === 'done' && !t.completed) return false;
        if (kindFilter === 'collab') return false;
        if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
        if (!matchesDeadline(t.deadlineMs)) return false;
        return true;
      })
      .sort((a, b) => {
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        return (a.deadlineMs ?? Infinity) - (b.deadlineMs ?? Infinity);
      });
  }, [personalTasks, statusTab, kindFilter, priorityFilter, deadlineFilter, todayStr, nowMs]);

  const filteredCollab = useMemo(() => {
    return collabTasks.filter((t) => {
      const isDone = t.totalSubtasks > 0 && t.approvedSubtasks === t.totalSubtasks;
      if (statusTab === 'active' && isDone) return false;
      if (statusTab === 'done' && !isDone) return false;
      if (kindFilter === 'mandiri') return false;
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (!matchesDeadline(t.deadlineMs)) return false;
      return true;
    });
  }, [collabTasks, statusTab, kindFilter, priorityFilter, deadlineFilter, todayStr, nowMs]);

  const highPriorities = useMemo(
    () => personalTasks.filter((t) => !t.completed && t.priority === 'high').slice(0, 5),
    [personalTasks],
  );

  const upcomingReminders = useMemo(() => {
    const items: Array<{ id: string; title: string; fireAt: number; kind: 'Mandiri' | 'Collab' }> = [];
    for (const t of personalTasks) {
      if (t.completed) continue;
      for (const r of t.reminders) {
        if (r.fireAt >= nowMs - 60_000 && !t.triggeredIds.includes(r.id)) {
          items.push({ id: `${t.id}_${r.id}`, title: t.title, fireAt: r.fireAt, kind: 'Mandiri' });
        }
      }
    }
    for (const c of collabTasks) {
      for (const r of c.reminders) {
        if (r.fireAt >= nowMs - 60_000) {
          items.push({ id: `${c.id}_${r.id}`, title: c.title, fireAt: r.fireAt, kind: 'Collab' });
        }
      }
    }
    return items.sort((a, b) => a.fireAt - b.fireAt).slice(0, 5);
  }, [personalTasks, collabTasks, nowMs]);

  if (activeCollabTask && currentUser) {
    return (
      <CollabTaskDetail
        task={activeCollabTask}
        currentUser={currentUser}
        initialInnerTab={selectedCollabTab}
        onBack={() => onSelectCollab(null)}
        onTaskUpdated={onCollabUpdated}
        onTaskDeleted={(id) => {
          onCollabRemoved(id);
          onSelectCollab(null);
        }}
        onLeftTask={(id) => {
          onCollabRemoved(id);
          onSelectCollab(null);
        }}
      />
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      {/* Page Header with Single Primary Action */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
            To-Do List
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Kelola Task Mandiri, catatan, pengingat, dan Task Collab tim dalam satu tempat.
          </p>
        </div>

        <button
          type="button"
          onClick={() => openCreateModal('mandiri')}
          className="inline-flex h-10 min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-sm font-semibold text-white hover:bg-[var(--accent-hover)] whitespace-nowrap"
        >
          <Plus className="h-4 w-4" strokeWidth={1.75} />
          <span>Tambah Task</span>
        </button>
      </div>

      {/* Pending Collab Invitations (minimal info only before accept) */}
      {invites.length > 0 && (
        <section className="rounded-2xl border border-[var(--status-warning)]/40 bg-[var(--status-warning-bg)] p-4">
          <h2 className="mb-3 text-xs font-bold uppercase tracking-wide text-[var(--status-warning)]">
            Undangan Task Collab Masuk ({invites.length})
          </h2>
          <div className="flex flex-col gap-2">
            {invites.map((inv) => (
              <div
                key={inv.taskId}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-[var(--text-primary)]">
                    {inv.title}
                  </div>
                  <div className="text-xs text-[var(--text-secondary)]">
                    Dari {inv.creatorName} ({inv.creatorPublicId}) · Isi task terbuka setelah diterima
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void onRespondInvite(inv.taskId, true)}
                    className="inline-flex h-10 items-center rounded-xl bg-[var(--status-success)] px-3.5 text-xs font-semibold text-white hover:opacity-90"
                  >
                    Terima
                  </button>
                  <button
                    type="button"
                    onClick={() => void onRespondInvite(inv.taskId, false)}
                    className="inline-flex h-10 items-center rounded-xl border border-[var(--status-danger)]/40 bg-[var(--status-danger-bg)] px-3.5 text-xs font-semibold text-[var(--status-danger)] hover:opacity-90"
                  >
                    Tolak
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Status Tabs + Filters + View Mode */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Status task"
          className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1"
        >
          {(
            [
              { id: 'active' as const, label: 'Aktif' },
              { id: 'done' as const, label: 'Selesai' },
              { id: 'all' as const, label: 'Semua' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={statusTab === tab.id}
              onClick={() => setStatusTab(tab.id)}
              className={`h-9 min-h-[38px] rounded-lg px-3.5 text-xs font-semibold transition-colors ${
                statusTab === tab.id
                  ? 'bg-[var(--accent-soft-bg)] text-[var(--accent-text)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value as KindFilter)}
            aria-label="Filter jenis task"
            className="h-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] focus:border-[var(--accent-ring)] focus:outline-none"
          >
            <option value="all">Semua Jenis</option>
            <option value="mandiri">Mandiri</option>
            <option value="collab">Collab</option>
          </select>
          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as PriorityFilter)}
            aria-label="Filter prioritas"
            className="h-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] focus:border-[var(--accent-ring)] focus:outline-none"
          >
            <option value="all">Semua Prioritas</option>
            <option value="high">Tinggi</option>
            <option value="medium">Sedang</option>
            <option value="low">Rendah</option>
          </select>
          <select
            value={deadlineFilter}
            onChange={(e) => setDeadlineFilter(e.target.value as DeadlineFilter)}
            aria-label="Filter tenggat"
            className="h-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] focus:border-[var(--accent-ring)] focus:outline-none"
          >
            <option value="all">Semua Tenggat</option>
            <option value="today">Hari ini</option>
            <option value="upcoming">Mendatang</option>
            <option value="overdue">Lewat</option>
            <option value="none">Tanpa tenggat</option>
          </select>
          <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-label="Tampilan daftar"
              className={`inline-flex h-9 w-9 items-center justify-center rounded-lg ${
                viewMode === 'list'
                  ? 'bg-[var(--accent-soft-bg)] text-[var(--accent-text)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <List className="h-4 w-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('card')}
              aria-label="Tampilan kartu"
              className={`inline-flex h-9 w-9 items-center justify-center rounded-lg ${
                viewMode === 'card'
                  ? 'bg-[var(--accent-soft-bg)] text-[var(--accent-text)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <LayoutGrid className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>
        </div>
      </div>

      {/* Task Mandiri Split Layout: Tasks Left (wide) | Priorities, Notes, Reminders Stacked Right */}
      {kindFilter !== 'collab' && (
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="flex flex-col gap-3 lg:col-span-8">
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Task Mandiri ({filteredPersonal.length})
            </h2>

            {filteredPersonal.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[var(--border-input)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
                Belum ada Task Mandiri di filter ini. Klik <strong>Tambah Task</strong> atau tulis di obrolan.
              </div>
            ) : (
              <div
                className={
                  viewMode === 'card'
                    ? 'grid grid-cols-1 gap-3 sm:grid-cols-2'
                    : 'divide-y divide-[var(--border-subtle)] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]'
                }
              >
                {filteredPersonal.map((task) => {
                  const pMeta = priorityBadge(task.priority);
                  const isOverdue = !task.completed && task.deadlineMs !== null && task.deadlineMs < nowMs;
                  return (
                    <div
                      key={task.id}
                      className={`flex items-start gap-3 p-4 transition-colors hover:bg-[var(--bg-hover)] ${
                        viewMode === 'card'
                          ? 'flex-col rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]'
                          : ''
                      }`}
                    >
                      <div className="flex w-full items-start gap-3">
                        <button
                          type="button"
                          onClick={() => void handleToggleComplete(task)}
                          aria-label={task.completed ? `Batalkan selesai ${task.title}` : `Tandai selesai ${task.title}`}
                          className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[var(--status-success)]"
                        >
                          {task.completed ? (
                            <CheckCircle2 className="h-5 w-5 text-[var(--status-success)]" strokeWidth={1.75} />
                          ) : (
                            <Circle className="h-5 w-5" strokeWidth={1.75} />
                          )}
                        </button>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`text-sm font-semibold ${
                                task.completed
                                  ? 'line-through text-[var(--text-muted)]'
                                  : 'text-[var(--text-primary)]'
                              }`}
                            >
                              {task.title}
                            </span>
                            <span className={`rounded-lg px-2 py-0.5 text-[10px] font-semibold ${pMeta.cls}`}>
                              {pMeta.label}
                            </span>
                            {task.financeType && task.financeAmount && (
                              <span
                                className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                                  task.financeType === 'income'
                                    ? 'bg-[var(--status-success-bg)] text-[var(--status-success)]'
                                    : 'bg-[var(--status-danger-bg)] text-[var(--status-danger)]'
                                }`}
                              >
                                <Wallet className="h-3 w-3" />
                                {task.financeType === 'income' ? '+' : '-'}
                                {formatRupiah(task.financeAmount)}
                              </span>
                            )}
                          </div>

                          {task.description && (
                            <p className="mt-1 line-clamp-2 text-xs text-[var(--text-secondary)]">
                              {task.description}
                            </p>
                          )}

                          <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-muted)]">
                            {task.deadlineMs && (
                              <span
                                className={`inline-flex items-center gap-1 font-mono tabular-nums ${
                                  isOverdue ? 'font-semibold text-[var(--status-danger)]' : ''
                                }`}
                              >
                                <Calendar className="h-3.5 w-3.5" strokeWidth={1.75} />
                                {formatShortIndonesianDate(toLocalDateStr(new Date(task.deadlineMs)))},{' '}
                                {formatShortTime(task.deadlineMs)}
                              </span>
                            )}
                            {task.reminders.length > 0 && (
                              <span className="inline-flex items-center gap-1">
                                <Bell className="h-3.5 w-3.5" strokeWidth={1.75} />
                                {task.reminders.length} pengingat
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            aria-label={`Edit task ${task.title}`}
                            onClick={() => openEditMandiriModal(task)}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-primary)]"
                          >
                            <Pencil className="h-4 w-4" strokeWidth={1.75} />
                          </button>
                          <button
                            type="button"
                            aria-label={`Hapus task ${task.title}`}
                            onClick={() => setDeleteTaskTarget(task)}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger)]"
                          >
                            <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right Column Stacked: Priorities, Notes, Reminders */}
          <div className="flex flex-col gap-4 lg:col-span-4">
            {/* Priorities */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                <Flag className="h-4 w-4 text-[var(--status-danger)]" strokeWidth={1.75} />
                <span>Prioritas Utama</span>
              </div>
              {highPriorities.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">Belum ada task prioritas tinggi.</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {highPriorities.map((t) => (
                    <li
                      key={t.id}
                      className="flex items-center justify-between gap-2 rounded-xl bg-[var(--bg-canvas)] px-3 py-2 text-xs"
                    >
                      <span className="truncate font-medium text-[var(--text-primary)]">{t.title}</span>
                      {t.deadlineMs && (
                        <span className="shrink-0 font-mono text-[10px] text-[var(--status-danger)] tabular-nums">
                          {formatShortTime(t.deadlineMs)}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Notes */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                <StickyNote className="h-4 w-4 text-[var(--accent-text)]" strokeWidth={1.75} />
                <span>Catatan Cepat</span>
              </div>
              <form onSubmit={handleAddNote} className="mb-3 flex gap-2">
                <input
                  type="text"
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  placeholder="Tulis catatan singkat..."
                  className="h-9 flex-1 rounded-xl border border-[var(--border-input)] bg-[var(--bg-canvas)] px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-ring)] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!noteDraft.trim()}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
                  aria-label="Tambah catatan"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </form>
              {notes.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">Belum ada catatan.</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {notes.slice(0, 6).map((note) => (
                    <li
                      key={note.id}
                      className="flex items-start justify-between gap-2 rounded-xl bg-[var(--bg-canvas)] px-3 py-2 text-xs"
                    >
                      <p className="whitespace-pre-line break-words text-[var(--text-secondary)]">
                        {note.content}
                      </p>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => void handleTogglePinNote(note)}
                          aria-label={note.pinned ? 'Lepas sematan catatan' : 'Sematkan catatan'}
                          className="rounded-lg p-1 text-[var(--text-muted)] hover:text-[var(--accent-text)]"
                        >
                          {note.pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteNote(note.id)}
                          aria-label="Hapus catatan"
                          className="rounded-lg p-1 text-[var(--text-muted)] hover:text-[var(--status-danger)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Reminders */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                <Bell className="h-4 w-4 text-[var(--status-warning)]" strokeWidth={1.75} />
                <span>Pengingat Terdekat</span>
              </div>
              {upcomingReminders.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">Belum ada pengingat aktif.</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {upcomingReminders.map((rem) => (
                    <li
                      key={rem.id}
                      className="flex items-center justify-between gap-2 rounded-xl bg-[var(--bg-canvas)] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-[var(--text-primary)]">{rem.title}</div>
                        <div className="text-[10px] text-[var(--text-muted)]">{rem.kind}</div>
                      </div>
                      <span className="shrink-0 font-mono text-[10px] font-semibold text-[var(--status-warning)] tabular-nums">
                        {formatCountdown(rem.fireAt, nowMs)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Task Collab Section */}
      {kindFilter !== 'mandiri' && (
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
              <Users className="h-4 w-4 text-[var(--accent-text)]" strokeWidth={1.75} />
              <span>Task Collab ({filteredCollab.length})</span>
            </h2>
            <button
              type="button"
              onClick={() => {
                setShowJoinForm((v) => !v);
                setJoinError(null);
              }}
              className="inline-flex h-9 min-h-[38px] items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-secondary)] hover:border-[var(--accent-border)] hover:text-[var(--accent-text)]"
            >
              <Link2 className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Gabung Task</span>
            </button>
          </div>

          {showJoinForm && (
            <form
              onSubmit={handleJoinByCode}
              className="flex flex-col gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
            >
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                Masukkan kode undangan atau tempel tautan undangan
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={joinCodeInput}
                  onChange={(e) => setJoinCodeInput(e.target.value)}
                  placeholder="Contoh: inv_... atau https://.../?invite=..."
                  className="h-10 min-w-[200px] flex-1 rounded-xl border border-[var(--border-input)] bg-[var(--bg-canvas)] px-3 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-ring)] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={joiningLink || joinCooldownSec > 0 || !joinCodeInput.trim()}
                  className="inline-flex h-10 items-center justify-center rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  {joiningLink
                    ? 'Memeriksa...'
                    : joinCooldownSec > 0
                      ? `Tunggu ${joinCooldownSec}d`
                      : 'Lihat Undangan'}
                </button>
              </div>
              {joinError && (
                <p role="alert" className="text-xs font-medium text-[var(--status-danger)]">
                  {joinError}
                </p>
              )}
            </form>
          )}

          {filteredCollab.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--border-input)] bg-[var(--bg-surface)] p-6 text-center text-sm text-[var(--text-secondary)]">
              Belum ada Task Collab. Klik <strong>Tambah Task</strong> lalu pilih <strong>Collab</strong> untuk mengundang tim, atau gunakan <strong>Gabung Task</strong>.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {filteredCollab.map((task) => {
                const pendingCount = task.subtasks.filter((s) => s.status === 'pending_approval').length;
                const acceptedCount = task.members.filter((m) => m.status === 'accepted').length;
                const pMeta = priorityBadge(task.priority);
                return (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => onSelectCollab(task.id, 'subtasks')}
                    className="theme-transition flex flex-col gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-left hover:border-[var(--accent-border)] hover:bg-[var(--bg-hover)]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-lg bg-[var(--accent-soft-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-text)]">
                            {task.isCreator ? 'Pembuat' : 'Anggota'}
                          </span>
                          <span className={`rounded-lg px-2 py-0.5 text-[10px] font-semibold ${pMeta.cls}`}>
                            {pMeta.label}
                          </span>
                          {task.isCreator && pendingCount > 0 && (
                            <span className="rounded-lg bg-[var(--status-warning-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--status-warning)]">
                              {pendingCount} menunggu
                            </span>
                          )}
                        </div>
                        <h3 className="mt-1.5 truncate text-base font-bold text-[var(--text-primary)]">
                          {task.title}
                        </h3>
                      </div>
                    </div>

                    <div className="w-full">
                      <div className="mb-1 flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                        <span>{task.approvedSubtasks}/{task.totalSubtasks} sub-task disetujui</span>
                        <span className="font-mono font-bold text-[var(--text-primary)] tabular-nums">
                          {task.progressPct}%
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-[var(--bg-surface-2)]">
                        <div
                          className="h-full rounded-full bg-[var(--status-success)] transition-[width]"
                          style={{ width: `${Math.min(100, Math.max(0, task.progressPct))}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                      <span>{acceptedCount} anggota</span>
                      {task.deadlineMs && (
                        <span className="font-mono tabular-nums">
                          {formatShortIndonesianDate(toLocalDateStr(new Date(task.deadlineMs)))},{' '}
                          {formatShortTime(task.deadlineMs)}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Unified Create / Edit Task Modal */}
      {showModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingTask) setShowModal(false);
          }}
        >
          <form
            onSubmit={handleFormSubmit}
            className="animate-modal-pop pane-scroll max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-2xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold text-[var(--text-primary)]">
                {editingTask ? 'Edit Task Mandiri' : 'Tambah Task Baru'}
              </h2>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                aria-label="Tutup modal"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {!editingTask && (
              <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-1">
                <button
                  type="button"
                  onClick={() => setModalKind('mandiri')}
                  className={`h-10 rounded-lg text-xs font-semibold ${
                    modalKind === 'mandiri'
                      ? 'bg-[var(--accent)] text-white'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Task Mandiri
                </button>
                <button
                  type="button"
                  onClick={() => setModalKind('collab')}
                  className={`h-10 rounded-lg text-xs font-semibold ${
                    modalKind === 'collab'
                      ? 'bg-[var(--accent)] text-white'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Task Collab
                </button>
              </div>
            )}

            <div className="flex flex-col gap-4">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[var(--text-secondary)]">
                  Judul Task
                </label>
                <input
                  type="text"
                  required
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder={modalKind === 'collab' ? 'Contoh: Presentasi Kelompok Fisika' : 'Contoh: Kumpulkan tugas Fisika'}
                  className="h-11 w-full rounded-xl border border-[var(--border-input)] bg-[var(--bg-canvas)] px-3.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent-ring)] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[var(--text-secondary)]">
                  Catatan / Deskripsi (opsional)
                </label>
                <textarea
                  rows={2}
                  value={formDesc}
                  onChange={(e) => setFormDesc(e.target.value)}
                  placeholder="Detail tambahan..."
                  className="w-full rounded-xl border border-[var(--border-input)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent-ring)] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[var(--text-secondary)]">
                    Prioritas
                  </label>
                  <select
                    value={formPriority}
                    onChange={(e) => setFormPriority(e.target.value as TaskPriority)}
                    className="h-11 w-full rounded-xl border border-[var(--border-input)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent-ring)] focus:outline-none"
                  >
                    <option value="low">Rendah</option>
                    <option value="medium">Sedang</option>
                    <option value="high">Tinggi</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[var(--text-secondary)]">
                    Tenggat {enableReminders ? '(wajib)' : '(opsional)'}
                  </label>
                  <input
                    type="datetime-local"
                    required={enableReminders}
                    value={formDeadline}
                    onChange={(e) => setFormDeadline(e.target.value)}
                    className="h-11 w-full rounded-xl border border-[var(--border-input)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent-ring)] focus:outline-none"
                  />
                </div>
              </div>

              {/* Optional Reminders */}
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
                <label className="flex items-center justify-between gap-2 text-xs font-semibold text-[var(--text-primary)]">
                  <span className="inline-flex items-center gap-2">
                    <Bell className="h-4 w-4 text-[var(--status-warning)]" />
                    Aktifkan Pengingat
                  </span>
                  <input
                    type="checkbox"
                    checked={enableReminders}
                    onChange={(e) => setEnableReminders(e.target.checked)}
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                </label>

                {enableReminders && (
                  <div className="mt-3 flex flex-col gap-2">
                    {reminderRows.map((row, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          type="number"
                          min={0}
                          max={365}
                          value={row.value}
                          onChange={(e) =>
                            setReminderRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, value: Number(e.target.value) } : r)),
                            )
                          }
                          className="h-9 w-20 rounded-lg border border-[var(--border-input)] bg-[var(--bg-surface)] px-2.5 font-mono text-xs text-[var(--text-primary)]"
                        />
                        <select
                          value={row.unit}
                          onChange={(e) =>
                            setReminderRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, unit: e.target.value as ReminderUnit } : r)),
                            )
                          }
                          className="h-9 flex-1 rounded-lg border border-[var(--border-input)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)]"
                        >
                          {REMINDER_UNITS.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.label} sebelum tenggat
                            </option>
                          ))}
                        </select>
                        {reminderRows.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setReminderRows((prev) => prev.filter((_, i) => i !== idx))}
                            aria-label="Hapus pengingat"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[var(--status-danger)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => setReminderRows((prev) => [...prev, { value: 1, unit: 'hour' }])}
                      className="mt-1 inline-flex w-fit items-center gap-1 text-xs font-semibold text-[var(--accent-text)] hover:underline"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Tambah waktu pengingat</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Mandiri Finance Link (Single Source of Truth with Uang Saku) */}
              {modalKind === 'mandiri' && (
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
                  <div className="mb-2 text-xs font-semibold text-[var(--text-primary)]">
                    Catat ke Uang Saku? (opsional)
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'none' as const, label: 'Tidak ada' },
                        { id: 'income' as const, label: 'Pemasukan' },
                        { id: 'expense' as const, label: 'Pengeluaran' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setFormFinanceType(opt.id)}
                        className={`h-9 rounded-lg border text-xs font-semibold ${
                          formFinanceType === opt.id
                            ? 'border-[var(--accent)] bg-[var(--accent-soft-bg)] text-[var(--accent-text)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  {formFinanceType !== 'none' && (
                    <div className="mt-3">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={formFinanceAmount}
                        onChange={(e) => setFormFinanceAmount(e.target.value)}
                        placeholder="Nominal (Rp), contoh: 50000"
                        className="h-10 w-full rounded-xl border border-[var(--border-input)] bg-[var(--bg-surface)] px-3 font-mono text-sm text-[var(--text-primary)] focus:border-[var(--accent-ring)] focus:outline-none"
                      />
                      <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                        Otomatis tersinkronisasi satu sumber data dengan menu Uang Saku.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Collab Options */}
              {modalKind === 'collab' && (
                <div className="flex flex-col gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
                  <label className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                    <input
                      type="checkbox"
                      checked={formRequireProof}
                      onChange={(e) => setFormRequireProof(e.target.checked)}
                      className="h-4 w-4 accent-[var(--accent)]"
                    />
                    <span>Wajibkan bukti pengerjaan (foto/berkas/tautan)</span>
                  </label>

                  <div>
                    <div className="mb-1.5 text-xs font-semibold text-[var(--text-secondary)]">
                      Sub-task Awal (opsional)
                    </div>
                    <div className="flex flex-col gap-2">
                      {collabSubtaskDrafts.map((val, idx) => (
                        <div key={idx} className="flex items-center gap-2">
                          <input
                            type="text"
                            value={val}
                            onChange={(e) =>
                              setCollabSubtaskDrafts((prev) =>
                                prev.map((item, i) => (i === idx ? e.target.value : item)),
                              )
                            }
                            placeholder={`Sub-task ${idx + 1}...`}
                            className="h-9 flex-1 rounded-lg border border-[var(--border-input)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)]"
                          />
                          {collabSubtaskDrafts.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setCollabSubtaskDrafts((prev) => prev.filter((_, i) => i !== idx))
                              }
                              aria-label="Hapus baris sub-task"
                              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[var(--status-danger)]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={() => setCollabSubtaskDrafts((prev) => [...prev, ''])}
                        className="inline-flex w-fit items-center gap-1 text-xs font-semibold text-[var(--accent-text)] hover:underline"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Tambah sub-task</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {formError && (
                <div
                  role="alert"
                  className="rounded-xl border border-[var(--status-danger)]/40 bg-[var(--status-danger-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--status-danger)]"
                >
                  {formError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="h-10 rounded-xl border border-[var(--border-subtle)] px-4 text-sm font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingTask}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-5 text-sm font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  <Check className="h-4 w-4" />
                  <span>{savingTask ? 'Menyimpan...' : editingTask ? 'Simpan' : 'Buat Task'}</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {pendingEditConfirm && editingTask && (
        <ConfirmDialog
          title="Perbarui Task & Uang Saku?"
          description="Perubahan pada task keuangan ini juga akan memperbarui catatan terkait di Uang Saku secara otomatis."
          confirmLabel="Ya, Simpan"
          tone="warning"
          loading={savingTask}
          onConfirm={() => void executeSaveTask()}
          onCancel={() => setPendingEditConfirm(false)}
        />
      )}

      {deleteTaskTarget && (
        <ConfirmDialog
          title="Hapus Task Mandiri?"
          description={
            deleteTaskTarget.financeType
              ? `Task "${deleteTaskTarget.title}" terhubung ke Uang Saku (${formatRupiah(deleteTaskTarget.financeAmount ?? 0)}). Menghapus task juga akan menghapus catatan di Uang Saku.`
              : `Task "${deleteTaskTarget.title}" akan dihapus permanen.`
          }
          confirmLabel="Hapus"
          tone="danger"
          onConfirm={() => handleConfirmDeleteTask()}
          onCancel={() => setDeleteTaskTarget(null)}
        />
      )}
    </div>
  );
}
