import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileText,
  HeartHandshake,
  Link as LinkIcon,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Send,
  ShieldAlert,
  Trash2,
  Upload,
  UserMinus,
  UserPlus,
  Users,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  CollabInviteLink,
  CollabSubtask,
  CollabTask,
  ExpenseType,
  PublicUserSummary,
  SharedMoneyEntry,
  UserProfile,
} from '../types';
import { apiRequest, ApiError, fetchProtectedBlobUrl, fileToBase64 } from '../utils/api';
import { formatRupiah, formatShortIndonesianDate, formatShortTime, toLocalDateStr } from '../utils/format';
import { ConfirmDialog } from './ConfirmDialog';

type InnerTab = 'subtasks' | 'money' | 'comments' | 'members';

interface CollabTaskDetailProps {
  task: CollabTask;
  currentUser: UserProfile;
  initialInnerTab?: InnerTab;
  onBack: () => void;
  onTaskUpdated: (task: CollabTask) => void;
  onTaskDeleted: (taskId: string) => void;
  onLeftTask: (taskId: string) => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function CollabTaskDetail({
  task,
  currentUser,
  initialInnerTab = 'subtasks',
  onBack,
  onTaskUpdated,
  onTaskDeleted,
  onLeftTask,
}: CollabTaskDetailProps) {
  const [innerTab, setInnerTab] = useState<InnerTab>(initialInnerTab);
  const [feedback, setFeedback] = useState<{ tone: 'error' | 'success' | 'self_harm'; text: string } | null>(null);

  // Task edit / delete
  const [showEditTask, setShowEditTask] = useState(false);
  const [editTitle, setEditTitle] = useState(task.title);
  const [editDesc, setEditDesc] = useState(task.description);
  const [editRequireProof, setEditRequireProof] = useState(task.requireProof);
  const [editBusy, setEditBusy] = useState(false);
  const [confirmDeleteTask, setConfirmDeleteTask] = useState(false);
  const [deleteTaskBusy, setDeleteTaskBusy] = useState(false);

  // Sub-tasks state
  const [newSubTitle, setNewSubTitle] = useState('');
  const [newSubAssignee, setNewSubAssignee] = useState('');
  const [addingSub, setAddingSub] = useState(false);
  const [subDeleteTarget, setSubDeleteTarget] = useState<CollabSubtask | null>(null);

  // Proof submission modal
  const [submitTarget, setSubmitTarget] = useState<CollabSubtask | null>(null);
  const [proofMode, setProofMode] = useState<'none' | 'link' | 'file'>('none');
  const [proofUrl, setProofUrl] = useState('');
  const [proofNote, setProofNote] = useState('');
  const [proofFileObj, setProofFileObj] = useState<File | null>(null);
  const [submittingProof, setSubmittingProof] = useState(false);
  const proofFileInputRef = useRef<HTMLInputElement>(null);

  // Reject reason modal
  const [rejectTarget, setRejectTarget] = useState<CollabSubtask | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [reviewingId, setReviewingId] = useState<string | null>(null);

  // Shared money state (creator only edit/delete)
  const [moneyType, setMoneyType] = useState<ExpenseType>('income');
  const [moneyAmount, setMoneyAmount] = useState('');
  const [moneyNote, setMoneyNote] = useState('');
  const [moneyContributor, setMoneyContributor] = useState(currentUser.displayName);
  const [editingMoney, setEditingMoney] = useState<SharedMoneyEntry | null>(null);
  const [moneyDeleteTarget, setMoneyDeleteTarget] = useState<SharedMoneyEntry | null>(null);
  const [moneyBusy, setMoneyBusy] = useState(false);
  const [showMoneyForm, setShowMoneyForm] = useState(false);

  // Comments
  const [commentText, setCommentText] = useState('');
  const [sendingComment, setSendingComment] = useState(false);

  // Members & invite search + one-time invite links
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PublicUserSummary[]>([]);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [invitingId, setInvitingId] = useState<string | null>(null);
  const [kickTarget, setKickTarget] = useState<{ userId: string; displayName: string } | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [memberBusy, setMemberBusy] = useState(false);
  const [inviteLinks, setInviteLinks] = useState<CollabInviteLink[]>([]);
  const [inviteMaxUses, setInviteMaxUses] = useState(1);
  const [generatedLink, setGeneratedLink] = useState<{
    id: string;
    url: string;
    code: string;
    expiresAt: number;
    maxUses: number;
  } | null>(null);
  const [creatingLink, setCreatingLink] = useState(false);
  const [copiedField, setCopiedField] = useState<'url' | 'code' | null>(null);
  const [proofPreviewUrl, setProofPreviewUrl] = useState<{ url: string; name: string; isPdf: boolean } | null>(null);

  useEffect(() => {
    setInnerTab(initialInnerTab);
  }, [initialInnerTab, task.id]);

  useEffect(() => {
    setEditTitle(task.title);
    setEditDesc(task.description);
    setEditRequireProof(task.requireProof);
  }, [task.id, task.title, task.description, task.requireProof]);

  useEffect(() => {
    if (!task.isCreator || innerTab !== 'members') return;
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      setSearchingUsers(true);
      try {
        const res = await apiRequest<{ users: PublicUserSummary[] }>(
          `/api/collab/users/search?q=${encodeURIComponent(q)}`,
        );
        setSearchResults(res.users);
      } catch {
        setSearchResults([]);
      } finally {
        setSearchingUsers(false);
      }
    }, 280);
    return () => window.clearTimeout(timer);
  }, [searchQuery, task.isCreator, innerTab]);

  useEffect(() => {
    if (!task.isCreator || innerTab !== 'members') return;
    let active = true;
    apiRequest<{ links: CollabInviteLink[] }>(`/api/collab/tasks/${task.id}/invite-links`)
      .then((res) => {
        if (active) setInviteLinks(res.links);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [task.id, task.isCreator, innerTab]);

  useEffect(() => {
    return () => {
      if (proofPreviewUrl) URL.revokeObjectURL(proofPreviewUrl.url);
    };
  }, [proofPreviewUrl]);

  const acceptedMembers = task.members.filter((m) => m.status === 'accepted');
  const pendingApprovalCount = task.subtasks.filter((s) => s.status === 'pending_approval').length;

  const deadlineLabel = task.deadlineMs
    ? `${formatShortIndonesianDate(toLocalDateStr(new Date(task.deadlineMs)))}, ${formatShortTime(task.deadlineMs)}`
    : null;

  const priorityMeta =
    task.priority === 'high'
      ? { label: 'Tinggi', cls: 'bg-[var(--status-danger-bg)] text-[var(--status-danger)]' }
      : task.priority === 'low'
        ? { label: 'Rendah', cls: 'bg-[var(--bg-surface-2)] text-[var(--text-secondary)]' }
        : { label: 'Sedang', cls: 'bg-[var(--status-warning-bg)] text-[var(--status-warning)]' };

  const handleSaveTaskMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTitle.trim()) return;
    setEditBusy(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ task: CollabTask }>(`/api/collab/tasks/${task.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: editTitle.trim(),
          description: editDesc.trim(),
          requireProof: editRequireProof,
        }),
      });
      onTaskUpdated(res.task);
      setShowEditTask(false);
      setFeedback({ tone: 'success', text: 'Detail task collab berhasil diperbarui.' });
    } catch (err) {
      setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Gagal memperbarui task.' });
    } finally {
      setEditBusy(false);
    }
  };

  const handleDeleteTask = async () => {
    setDeleteTaskBusy(true);
    try {
      await apiRequest(`/api/collab/tasks/${task.id}`, { method: 'DELETE' });
      onTaskDeleted(task.id);
    } catch (err) {
      setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Gagal menghapus task.' });
      setConfirmDeleteTask(false);
    } finally {
      setDeleteTaskBusy(false);
    }
  };

  const handleAddSubtask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubTitle.trim()) return;
    setAddingSub(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ task: CollabTask }>(`/api/collab/tasks/${task.id}/subtasks`, {
        method: 'POST',
        body: JSON.stringify({
          title: newSubTitle.trim(),
          assigneeId: newSubAssignee || null,
        }),
      });
      onTaskUpdated(res.task);
      setNewSubTitle('');
      setNewSubAssignee('');
    } catch (err) {
      setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Gagal menambah sub-task.' });
    } finally {
      setAddingSub(false);
    }
  };

  const handleDeleteSubtask = async () => {
    if (!subDeleteTarget) return;
    try {
      await apiRequest(`/api/collab/tasks/${task.id}/subtasks/${subDeleteTarget.id}`, {
        method: 'DELETE',
      });
      const res = await apiRequest<{ task: CollabTask }>(`/api/collab/tasks/${task.id}`);
      onTaskUpdated(res.task);
      setSubDeleteTarget(null);
    } catch (err) {
      setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Gagal menghapus sub-task.' });
      setSubDeleteTarget(null);
    }
  };

  const openSubmitModal = (sub: CollabSubtask) => {
    setSubmitTarget(sub);
    setProofMode(task.requireProof ? 'link' : 'none');
    setProofUrl(sub.proofUrl ?? '');
    setProofNote(sub.proofNote ?? '');
    setProofFileObj(null);
    setFeedback(null);
  };

  const handleSubmitSubtask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!submitTarget) return;
    setSubmittingProof(true);
    setFeedback(null);
    try {
      let proofFile: string | null = null;
      let proofName: string | null = null;
      let finalProofType: 'link' | 'file' | null = null;
      let finalProofUrl: string | null = null;

      if (proofMode === 'file' && proofFileObj) {
        if (proofFileObj.size > 5 * 1024 * 1024) {
          throw new Error('Ukuran berkas bukti maksimal 5 MB.');
        }
        const dataBase64 = await fileToBase64(proofFileObj);
        const uploaded = await apiRequest<{ filename: string; originalName: string }>(
          `/api/collab/tasks/${task.id}/subtasks/${submitTarget.id}/proof`,
          {
            method: 'POST',
            body: JSON.stringify({ dataBase64, originalName: proofFileObj.name }),
          },
        );
        proofFile = uploaded.filename;
        proofName = uploaded.originalName;
        finalProofType = 'file';
      } else if (proofMode === 'link' && proofUrl.trim()) {
        finalProofType = 'link';
        finalProofUrl = proofUrl.trim();
      }

      if (task.requireProof && !finalProofUrl && !proofFile) {
        throw new Error('Task ini mewajibkan bukti (tautan atau unggahan foto/PDF).');
      }

      const res = await apiRequest<{ task: CollabTask }>(
        `/api/collab/tasks/${task.id}/subtasks/${submitTarget.id}/submit`,
        {
          method: 'POST',
          body: JSON.stringify({
            proofType: finalProofType,
            proofUrl: finalProofUrl,
            proofFile,
            proofName,
            proofNote: proofNote.trim() || null,
          }),
        },
      );
      onTaskUpdated(res.task);
      setSubmitTarget(null);
      setFeedback({
        tone: 'success',
        text: task.isCreator
          ? 'Sub-task langsung disetujui.'
          : 'Sub-task dikirim dan menunggu persetujuan pembuat.',
      });
    } catch (err) {
      setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Gagal mengirim sub-task.' });
    } finally {
      setSubmittingProof(false);
    }
  };

  const handleReviewSubtask = async (subId: string, decision: 'approve' | 'reject', reason?: string) => {
    setReviewingId(subId);
    setFeedback(null);
    try {
      const res = await apiRequest<{ task: CollabTask }>(
        `/api/collab/tasks/${task.id}/subtasks/${subId}/review`,
        {
          method: 'POST',
          body: JSON.stringify({ decision, reason }),
        },
      );
      onTaskUpdated(res.task);
      if (decision === 'reject') {
        setRejectTarget(null);
        setRejectReason('');
      }
      setFeedback({
        tone: 'success',
        text: decision === 'approve' ? 'Sub-task disetujui.' : 'Sub-task ditolak dan dikembalikan untuk dikerjakan ulang.',
      });
    } catch (err) {
      setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Gagal memproses review.' });
    } finally {
      setReviewingId(null);
    }
  };

  const openMoneyCreate = () => {
    setEditingMoney(null);
    setMoneyType('income');
    setMoneyAmount('');
    setMoneyNote('');
    setMoneyContributor(currentUser.displayName);
    setShowMoneyForm(true);
  };

  const openMoneyEdit = (entry: SharedMoneyEntry) => {
    setEditingMoney(entry);
    setMoneyType(entry.type);
    setMoneyAmount(String(entry.amount));
    setMoneyNote(entry.note);
    setMoneyContributor(entry.contributorName);
    setShowMoneyForm(true);
  };

  const handleSaveMoney = async (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = parseInt(moneyAmount.replace(/[^\d]/g, ''), 10);
    if (Number.isNaN(numeric) || numeric <= 0) {
      setFeedback({ tone: 'error', text: 'Masukkan nominal yang valid.' });
      return;
    }
    if (!moneyNote.trim()) {
      setFeedback({ tone: 'error', text: 'Keterangan wajib diisi.' });
      return;
    }
    setMoneyBusy(true);
    setFeedback(null);
    try {
      const res = editingMoney
        ? await apiRequest<{ task: CollabTask }>(
            `/api/collab/tasks/${task.id}/money/${editingMoney.id}`,
            {
              method: 'PATCH',
              body: JSON.stringify({
                type: moneyType,
                amount: numeric,
                note: moneyNote.trim(),
                contributorName: moneyContributor.trim() || currentUser.displayName,
              }),
            },
          )
        : await apiRequest<{ task: CollabTask }>(`/api/collab/tasks/${task.id}/money`, {
            method: 'POST',
            body: JSON.stringify({
              type: moneyType,
              amount: numeric,
              note: moneyNote.trim(),
              contributorName: moneyContributor.trim() || currentUser.displayName,
            }),
          });
      onTaskUpdated(res.task);
      setShowMoneyForm(false);
      setEditingMoney(null);
      setMoneyAmount('');
      setMoneyNote('');
    } catch (err) {
      setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Gagal menyimpan Uang Bersama.' });
    } finally {
      setMoneyBusy(false);
    }
  };

  const handleDeleteMoney = async () => {
    if (!moneyDeleteTarget) return;
    setMoneyBusy(true);
    try {
      const res = await apiRequest<{ task: CollabTask }>(
        `/api/collab/tasks/${task.id}/money/${moneyDeleteTarget.id}`,
        { method: 'DELETE' },
      );
      onTaskUpdated(res.task);
      setMoneyDeleteTarget(null);
    } catch (err) {
      setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Gagal menghapus catatan.' });
      setMoneyDeleteTarget(null);
    } finally {
      setMoneyBusy(false);
    }
  };

  const handleSendComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = commentText.trim();
    if (!clean) return;
    setSendingComment(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ task: CollabTask }>(`/api/collab/tasks/${task.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ text: clean }),
      });
      onTaskUpdated(res.task);
      setCommentText('');
    } catch (err) {
      if (err instanceof ApiError && err.data.safetyStatus === 'self_harm') {
        setFeedback({ tone: 'self_harm', text: err.message });
      } else {
        setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Gagal mengirim komentar.' });
      }
    } finally {
      setSendingComment(false);
    }
  };

  const handleInviteMember = async (identifier: string) => {
    setInvitingId(identifier);
    setFeedback(null);
    try {
      const res = await apiRequest<{ task: CollabTask }>(`/api/collab/tasks/${task.id}/invite`, {
        method: 'POST',
        body: JSON.stringify({ identifier }),
      });
      onTaskUpdated(res.task);
      setSearchQuery('');
      setSearchResults([]);
      setFeedback({ tone: 'success', text: 'Undangan berhasil dikirim.' });
    } catch (err) {
      setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Gagal mengirim undangan.' });
    } finally {
      setInvitingId(null);
    }
  };

  const handleKickMember = async () => {
    if (!kickTarget) return;
    setMemberBusy(true);
    setFeedback(null);
    try {
      await apiRequest(`/api/collab/tasks/${task.id}/members/${kickTarget.userId}`, {
        method: 'DELETE',
      });
      const res = await apiRequest<{ task: CollabTask }>(`/api/collab/tasks/${task.id}`);
      onTaskUpdated(res.task);
      setKickTarget(null);
      setFeedback({ tone: 'success', text: `${kickTarget.displayName} dikeluarkan. Riwayat kontribusinya tetap tersimpan.` });
    } catch (err) {
      setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Gagal mengeluarkan anggota.' });
      setKickTarget(null);
    } finally {
      setMemberBusy(false);
    }
  };

  const handleCreateInviteLink = async () => {
    setCreatingLink(true);
    setFeedback(null);
    try {
      const safeMaxUses = Math.max(1, Math.min(50, Math.round(inviteMaxUses || 1)));
      const res = await apiRequest<{ link: CollabInviteLink & { code: string } }>(
        `/api/collab/tasks/${task.id}/invite-link`,
        {
          method: 'POST',
          body: JSON.stringify({ maxUses: safeMaxUses }),
        },
      );
      const url = `${window.location.origin}/?invite=${encodeURIComponent(res.link.code)}`;
      setGeneratedLink({
        id: res.link.id,
        code: res.link.code,
        url,
        expiresAt: res.link.expiresAt,
        maxUses: res.link.maxUses ?? safeMaxUses,
      });
      setInviteLinks((prev) => [
        {
          id: res.link.id,
          preview: res.link.preview,
          expiresAt: res.link.expiresAt,
          maxUses: res.link.maxUses ?? safeMaxUses,
          useCount: 0,
          createdAt: res.link.createdAt,
        },
        ...prev,
      ]);
      setFeedback({
        tone: 'success',
        text: `Kode undangan dibuat (berlaku 24 jam, maks ${res.link.maxUses ?? safeMaxUses} penggunaan).`,
      });
    } catch (err) {
      setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Gagal membuat kode undangan.' });
    } finally {
      setCreatingLink(false);
    }
  };

  const handleRevokeInviteLink = async (linkId: string) => {
    setFeedback(null);
    try {
      await apiRequest(`/api/collab/tasks/${task.id}/invite-links/${linkId}`, { method: 'DELETE' });
      setInviteLinks((prev) => prev.filter((l) => l.id !== linkId));
      if (generatedLink?.id === linkId) setGeneratedLink(null);
      setFeedback({ tone: 'success', text: 'Tautan undangan berhasil dicabut.' });
    } catch (err) {
      setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Gagal mencabut tautan undangan.' });
    }
  };

  const handleOpenProofFile = async (filename: string, name: string | null) => {
    setFeedback(null);
    try {
      const url = await fetchProtectedBlobUrl(`/api/uploads/${filename}`);
      const isPdf = filename.toLowerCase().endsWith('.pdf');
      setProofPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev.url);
        return { url, name: name || 'Bukti', isPdf };
      });
    } catch (err) {
      setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Gagal membuka berkas bukti.' });
    }
  };

  const handleLeaveTask = async () => {
    setMemberBusy(true);
    try {
      await apiRequest(`/api/collab/tasks/${task.id}/members/${currentUser.id}`, {
        method: 'DELETE',
      });
      onLeftTask(task.id);
    } catch (err) {
      setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Gagal keluar dari task.' });
      setConfirmLeave(false);
    } finally {
      setMemberBusy(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      {/* Back button + Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex h-10 min-h-[44px] items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={1.75} />
          <span>Kembali ke To-Do List</span>
        </button>

        {task.isCreator && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowEditTask((v) => !v)}
              className="inline-flex h-10 min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Edit</span>
            </button>
            <button
              type="button"
              onClick={() => setConfirmDeleteTask(true)}
              className="inline-flex h-10 min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--status-danger)]/40 bg-[var(--status-danger-bg)] px-3 text-xs font-semibold text-[var(--status-danger)] hover:opacity-90"
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Hapus</span>
            </button>
          </div>
        )}
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          role="alert"
          className={`flex items-start justify-between gap-3 rounded-2xl border px-4 py-3 text-xs font-medium ${
            feedback.tone === 'self_harm'
              ? 'border-[var(--status-success)]/40 bg-[var(--status-success-bg)] text-[var(--text-primary)]'
              : feedback.tone === 'success'
                ? 'border-[var(--status-success)]/40 bg-[var(--status-success-bg)] text-[var(--status-success)]'
                : 'border-[var(--status-danger)]/40 bg-[var(--status-danger-bg)] text-[var(--status-danger)]'
          }`}
        >
          <div className="flex items-start gap-2">
            {feedback.tone === 'self_harm' ? (
              <HeartHandshake className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-success)]" />
            ) : feedback.tone === 'error' ? (
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span className="whitespace-pre-line leading-relaxed">{feedback.text}</span>
          </div>
          <button
            type="button"
            aria-label="Tutup pesan"
            onClick={() => setFeedback(null)}
            className="shrink-0 opacity-70 hover:opacity-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Collab Header Card */}
      <div className="theme-transition rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-lg bg-[var(--accent-soft-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent-text)]">
                Collab
              </span>
              <span className={`rounded-lg px-2 py-0.5 text-[11px] font-semibold ${priorityMeta.cls}`}>
                {priorityMeta.label}
              </span>
              {task.requireProof && (
                <span className="rounded-lg bg-[var(--status-warning-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--status-warning)]">
                  Wajib Bukti
                </span>
              )}
            </div>
            <h1 className="mt-2 break-words text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
              {task.title}
            </h1>
            {task.description && (
              <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-[var(--text-secondary)]">
                {task.description}
              </p>
            )}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border-subtle)] pt-4">
          <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--text-secondary)]">
            {deadlineLabel && (
              <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                <Calendar className="h-4 w-4 text-[var(--text-muted)]" strokeWidth={1.75} />
                <span>{deadlineLabel}</span>
              </span>
            )}
            <div className="flex items-center gap-2">
              <div className="flex -space-x-2">
                {acceptedMembers.slice(0, 5).map((m) => (
                  <div
                    key={m.userId}
                    title={`${m.displayName} (${m.publicId})`}
                    className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-[var(--bg-surface)] bg-[var(--accent-soft-bg)] text-[10px] font-bold text-[var(--accent-text)]"
                  >
                    {getInitials(m.displayName)}
                  </div>
                ))}
                {acceptedMembers.length > 5 && (
                  <div className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-[var(--bg-surface)] bg-[var(--bg-surface-2)] text-[10px] font-bold text-[var(--text-secondary)]">
                    +{acceptedMembers.length - 5}
                  </div>
                )}
              </div>
              <span>{acceptedMembers.length} anggota</span>
            </div>
          </div>

          <div className="w-full sm:w-52">
            <div className="mb-1 flex items-center justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Progres Disetujui</span>
              <span className="font-mono font-bold text-[var(--text-primary)] tabular-nums">
                {task.approvedSubtasks}/{task.totalSubtasks} ({task.progressPct}%)
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-[var(--bg-surface-2)]">
              <div
                className="h-full rounded-full bg-[var(--status-success)] transition-[width] duration-300"
                style={{ width: `${Math.min(100, Math.max(0, task.progressPct))}%` }}
              />
            </div>
          </div>
        </div>

        {/* Inline Edit Task Form */}
        {showEditTask && task.isCreator && (
          <form onSubmit={handleSaveTaskMeta} className="mt-4 flex flex-col gap-3 rounded-xl border border-[var(--accent-border)] bg-[var(--bg-canvas)] p-4">
            <input
              type="text"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              placeholder="Judul task collab"
              className="h-10 rounded-xl border border-[var(--border-input)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent-ring)] focus:outline-none"
            />
            <textarea
              rows={2}
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
              placeholder="Deskripsi task (opsional)"
              className="rounded-xl border border-[var(--border-input)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent-ring)] focus:outline-none"
            />
            <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={editRequireProof}
                onChange={(e) => setEditRequireProof(e.target.checked)}
                className="h-4 w-4 accent-[var(--accent)]"
              />
              <span>Wajibkan anggota melampirkan bukti (foto/berkas/tautan)</span>
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowEditTask(false)}
                className="h-10 rounded-xl border border-[var(--border-subtle)] px-4 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={editBusy || !editTitle.trim()}
                className="h-10 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                {editBusy ? 'Menyimpan...' : 'Simpan'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Inner Tabs */}
      <div
        role="tablist"
        aria-label="Bagian task collab"
        className="flex flex-wrap gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1"
      >
        {(
          [
            {
              id: 'subtasks' as const,
              label: `Sub-task (${task.subtasks.length})${pendingApprovalCount > 0 && task.isCreator ? ` · ${pendingApprovalCount}!` : ''}`,
              icon: CheckCircle2,
            },
            { id: 'money' as const, label: 'Uang Bersama', icon: Wallet },
            { id: 'comments' as const, label: `Komentar (${task.comments.length})`, icon: MessageSquare },
            { id: 'members' as const, label: `Anggota (${acceptedMembers.length})`, icon: Users },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = innerTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setInnerTab(tab.id)}
              className={`inline-flex h-10 min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold whitespace-nowrap transition-colors ${
                active
                  ? 'bg-[var(--accent-soft-bg)] text-[var(--accent-text)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* SUB-TASKS TAB */}
      {innerTab === 'subtasks' && (
        <div className="flex flex-col gap-4">
          {task.isCreator && (
            <form
              onSubmit={handleAddSubtask}
              className="flex flex-col gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:flex-row sm:items-center"
            >
              <input
                type="text"
                value={newSubTitle}
                onChange={(e) => setNewSubTitle(e.target.value)}
                placeholder="Tambah sub-task baru..."
                className="h-10 flex-1 rounded-xl border border-[var(--border-input)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-ring)] focus:outline-none"
              />
              <select
                value={newSubAssignee}
                onChange={(e) => setNewSubAssignee(e.target.value)}
                aria-label="Penanggung jawab sub-task"
                className="h-10 rounded-xl border border-[var(--border-input)] bg-[var(--bg-canvas)] px-3 text-xs text-[var(--text-primary)] focus:border-[var(--accent-ring)] focus:outline-none"
              >
                <option value="">Siapa saja</option>
                {acceptedMembers.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.displayName}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={addingSub || !newSubTitle.trim()}
                className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                <Plus className="h-4 w-4" strokeWidth={1.75} />
                <span>Tambah</span>
              </button>
            </form>
          )}

          {task.subtasks.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--border-input)] bg-[var(--bg-surface)] p-6 text-center text-sm text-[var(--text-secondary)]">
              Belum ada sub-task. {task.isCreator ? 'Tambahkan pembagian tugas di atas.' : 'Menunggu pembuat task menambah sub-task.'}
            </div>
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              {task.subtasks.map((sub) => {
                const assignee = task.members.find((m) => m.userId === sub.assigneeId);
                const statusBadge =
                  sub.status === 'approved'
                    ? { label: 'Disetujui', cls: 'bg-[var(--status-success-bg)] text-[var(--status-success)]' }
                    : sub.status === 'pending_approval'
                      ? { label: 'Menunggu', cls: 'bg-[var(--status-warning-bg)] text-[var(--status-warning)]' }
                      : sub.status === 'rejected'
                        ? { label: 'Ditolak', cls: 'bg-[var(--status-danger-bg)] text-[var(--status-danger)]' }
                        : { label: 'Belum', cls: 'bg-[var(--bg-surface-2)] text-[var(--text-secondary)]' };

                const canSubmit = sub.status === 'todo' || sub.status === 'rejected';
                const canReview = task.isCreator && sub.status === 'pending_approval';

                return (
                  <li key={sub.id} className="flex flex-col gap-3 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`rounded-lg px-2 py-0.5 text-[11px] font-semibold ${statusBadge.cls}`}>
                            {statusBadge.label}
                          </span>
                          {assignee && (
                            <span className="text-[11px] text-[var(--text-muted)]">
                              Untuk: {assignee.displayName}
                            </span>
                          )}
                        </div>
                        <p className="mt-1.5 text-sm font-semibold text-[var(--text-primary)]">{sub.title}</p>

                        {sub.submitterName && sub.submittedAt && (
                          <p className="mt-1 text-xs text-[var(--text-muted)]">
                            Dikirim oleh {sub.submitterName} · {formatShortTime(sub.submittedAt)}
                          </p>
                        )}

                        {sub.proofNote && (
                          <p className="mt-1 text-xs italic text-[var(--text-secondary)]">
                            “{sub.proofNote}”
                          </p>
                        )}

                        {(sub.proofUrl || sub.proofFile) && (
                          <div className="mt-2 flex flex-wrap gap-2">
                            {sub.proofUrl && (
                              <a
                                href={sub.proofUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft-bg)] px-2.5 text-xs font-medium text-[var(--accent-text)] hover:underline"
                              >
                                <LinkIcon className="h-3.5 w-3.5" />
                                <span>Tautan Bukti</span>
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                            {sub.proofFile && (
                              <button
                                type="button"
                                onClick={() => void handleOpenProofFile(sub.proofFile!, sub.proofName)}
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft-bg)] px-2.5 text-xs font-medium text-[var(--accent-text)] hover:underline"
                              >
                                <FileText className="h-3.5 w-3.5" />
                                <span>{sub.proofName || 'Lihat Bukti'}</span>
                                <ExternalLink className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        )}

                        {sub.status === 'rejected' && sub.rejectReason && (
                          <div className="mt-2 rounded-xl border border-[var(--status-danger)]/35 bg-[var(--status-danger-bg)] px-3 py-2 text-xs text-[var(--status-danger)]">
                            <strong>Alasan ditolak:</strong> {sub.rejectReason}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {canSubmit && (
                          <button
                            type="button"
                            onClick={() => openSubmitModal(sub)}
                            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span>{sub.status === 'rejected' ? 'Kirim Ulang' : 'Selesai'}</span>
                          </button>
                        )}
                        {canReview && (
                          <>
                            <button
                              type="button"
                              disabled={reviewingId === sub.id}
                              onClick={() => void handleReviewSubtask(sub.id, 'approve')}
                              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[var(--status-success)] px-3 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>Setujui</span>
                            </button>
                            <button
                              type="button"
                              disabled={reviewingId === sub.id}
                              onClick={() => {
                                setRejectTarget(sub);
                                setRejectReason('');
                              }}
                              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[var(--status-danger)]/40 bg-[var(--status-danger-bg)] px-3 text-xs font-semibold text-[var(--status-danger)] hover:opacity-90 disabled:opacity-50"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              <span>Tolak</span>
                            </button>
                          </>
                        )}
                        {task.isCreator && (
                          <button
                            type="button"
                            aria-label={`Hapus sub-task ${sub.title}`}
                            onClick={() => setSubDeleteTarget(sub)}
                            className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger)]"
                          >
                            <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* UANG BERSAMA TAB */}
      {innerTab === 'money' && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[var(--text-secondary)]">
              Pencatatan dana bersama saja — terpisah dari Uang Saku pribadi.
              {!task.isCreator && ' Hanya pembuat task yang dapat mengubah catatan ini.'}
            </p>
            {task.isCreator && (
              <button
                type="button"
                onClick={openMoneyCreate}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
              >
                <Plus className="h-4 w-4" strokeWidth={1.75} />
                <span>Catat Dana</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 divide-y divide-[var(--border-subtle)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <div className="p-4">
              <div className="text-xs text-[var(--text-muted)]">Saldo Bersama</div>
              <div
                className={`mt-1 font-mono text-lg font-bold tabular-nums ${
                  task.sharedMoney.balance < 0 ? 'text-[var(--status-danger)]' : 'text-[var(--text-primary)]'
                }`}
              >
                {formatRupiah(task.sharedMoney.balance)}
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs text-[var(--text-muted)]">Total Masuk</div>
              <div className="mt-1 font-mono text-lg font-bold text-[var(--status-success)] tabular-nums">
                {formatRupiah(task.sharedMoney.totalIncome)}
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs text-[var(--text-muted)]">Total Keluar</div>
              <div className="mt-1 font-mono text-lg font-bold text-[var(--status-danger)] tabular-nums">
                {formatRupiah(task.sharedMoney.totalExpense)}
              </div>
            </div>
          </div>

          {showMoneyForm && task.isCreator && (
            <form
              onSubmit={handleSaveMoney}
              className="flex flex-col gap-3 rounded-2xl border border-[var(--accent-border)] bg-[var(--bg-surface)] p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-[var(--text-primary)]">
                  {editingMoney ? 'Ubah Catatan Uang Bersama' : 'Catat Uang Bersama'}
                </span>
                <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5">
                  <button
                    type="button"
                    onClick={() => setMoneyType('income')}
                    className={`rounded-md px-3 py-1 text-xs font-semibold ${
                      moneyType === 'income'
                        ? 'bg-[var(--status-success)] text-white'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    Masuk
                  </button>
                  <button
                    type="button"
                    onClick={() => setMoneyType('expense')}
                    className={`rounded-md px-3 py-1 text-xs font-semibold ${
                      moneyType === 'expense'
                        ? 'bg-[var(--status-danger)] text-white'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    Keluar
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <input
                  type="text"
                  inputMode="numeric"
                  value={moneyAmount}
                  onChange={(e) => setMoneyAmount(e.target.value)}
                  placeholder="Nominal (Rp)"
                  className="h-10 rounded-xl border border-[var(--border-input)] bg-[var(--bg-canvas)] px-3 font-mono text-sm text-[var(--text-primary)] focus:border-[var(--accent-ring)] focus:outline-none"
                />
                <input
                  type="text"
                  value={moneyNote}
                  onChange={(e) => setMoneyNote(e.target.value)}
                  placeholder="Keterangan"
                  className="h-10 rounded-xl border border-[var(--border-input)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent-ring)] focus:outline-none"
                />
                <input
                  type="text"
                  value={moneyContributor}
                  onChange={(e) => setMoneyContributor(e.target.value)}
                  placeholder="Nama penyumbang/pencatat"
                  className="h-10 rounded-xl border border-[var(--border-input)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent-ring)] focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowMoneyForm(false);
                    setEditingMoney(null);
                  }}
                  className="h-10 rounded-xl border border-[var(--border-subtle)] px-4 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={moneyBusy}
                  className="h-10 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  {moneyBusy ? 'Menyimpan...' : 'Simpan'}
                </button>
              </div>
            </form>
          )}

          {task.sharedMoney.entries.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--border-input)] bg-[var(--bg-surface)] p-6 text-center text-sm text-[var(--text-secondary)]">
              Belum ada catatan Uang Bersama pada task ini.
            </div>
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              {task.sharedMoney.entries.map((entry) => {
                const isIncome = entry.type === 'income';
                return (
                  <li key={entry.id} className="flex items-center gap-3 px-4 py-3">
                    <div
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                        isIncome
                          ? 'bg-[var(--status-success-bg)] text-[var(--status-success)]'
                          : 'bg-[var(--status-danger-bg)] text-[var(--status-danger)]'
                      }`}
                    >
                      {isIncome ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-[var(--text-primary)]">{entry.note}</div>
                      <div className="text-xs text-[var(--text-muted)]">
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
                    {task.isCreator && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          aria-label={`Ubah catatan ${entry.note}`}
                          onClick={() => openMoneyEdit(entry)}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                        >
                          <Pencil className="h-4 w-4" strokeWidth={1.75} />
                        </button>
                        <button
                          type="button"
                          aria-label={`Hapus catatan ${entry.note}`}
                          onClick={() => setMoneyDeleteTarget(entry)}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger)]"
                        >
                          <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* COMMENTS TAB */}
      {innerTab === 'comments' && (
        <div className="flex flex-col gap-4">
          <form
            onSubmit={handleSendComment}
            className="flex items-center gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3"
          >
            <input
              type="text"
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder="Tulis komentar untuk tim..."
              className="h-10 flex-1 rounded-xl border border-[var(--border-input)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-ring)] focus:outline-none"
            />
            <button
              type="submit"
              disabled={sendingComment || !commentText.trim()}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Kirim</span>
            </button>
          </form>

          {task.comments.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--border-input)] bg-[var(--bg-surface)] p-6 text-center text-sm text-[var(--text-secondary)]">
              Belum ada komentar diskusi.
            </div>
          ) : (
            <ul className="flex flex-col gap-2">
              {task.comments.map((c) => (
                <li
                  key={c.id}
                  className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[var(--text-primary)]">{c.authorName}</span>
                    <span className="font-mono text-[var(--text-muted)] tabular-nums">
                      {formatShortTime(c.createdAt)}
                    </span>
                  </div>
                  <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-[var(--text-secondary)]">
                    {c.text}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* MEMBERS TAB */}
      {innerTab === 'members' && (
        <div className="flex flex-col gap-4">
          {task.isCreator && (
            <>
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                <label className="mb-2 block text-xs font-semibold text-[var(--text-secondary)]">
                  Undang Anggota (Nama Tampilan atau ID SP-...)
                </label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Contoh: SP-4821907 atau nama..."
                    className="h-10 w-full rounded-xl border border-[var(--border-input)] bg-[var(--bg-canvas)] pl-9 pr-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-ring)] focus:outline-none"
                  />
                </div>
                {searchingUsers && (
                  <p className="mt-2 text-xs text-[var(--text-muted)]">Mencari anggota...</p>
                )}
                {searchResults.length > 0 && (
                  <ul className="mt-3 divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
                    {searchResults.map((u) => {
                      const existing = task.members.find((m) => m.userId === u.id);
                      const alreadyActive = existing && (existing.status === 'accepted' || existing.status === 'pending');
                      return (
                        <li key={u.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold text-[var(--text-primary)]">
                              {u.displayName}
                            </div>
                            <div className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                              ID: {u.publicId}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={Boolean(alreadyActive) || invitingId === u.id}
                            onClick={() => void handleInviteMember(u.id)}
                            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
                          >
                            <UserPlus className="h-3.5 w-3.5" />
                            <span>
                              {existing?.status === 'accepted'
                                ? 'Bergabung'
                                : existing?.status === 'pending'
                                  ? 'Menunggu'
                                  : invitingId === u.id
                                    ? 'Mengirim...'
                                    : 'Undang'}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Invite Codes & Links (24 hours, configurable max uses, revocable) */}
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-[var(--text-primary)]">
                      Kode & Tautan Undangan
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      Berlaku 24 jam, dapat dibatasi jumlah pemakaian, dan bisa dicabut kapan saja.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      aria-label="Batas jumlah penggunaan"
                      value={inviteMaxUses}
                      onChange={(e) => setInviteMaxUses(Number(e.target.value))}
                      className="h-9 rounded-xl border border-[var(--border-input)] bg-[var(--bg-canvas)] px-2.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-ring)] focus:outline-none"
                    >
                      <option value={1}>1x pakai</option>
                      <option value={3}>Maks 3x</option>
                      <option value={5}>Maks 5x</option>
                      <option value={10}>Maks 10x</option>
                      <option value={25}>Maks 25x</option>
                    </select>
                    <button
                      type="button"
                      disabled={creatingLink}
                      onClick={() => void handleCreateInviteLink()}
                      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
                    >
                      <LinkIcon className="h-3.5 w-3.5" />
                      <span>{creatingLink ? 'Membuat...' : 'Buat Kode'}</span>
                    </button>
                  </div>
                </div>

                {generatedLink && (
                  <div className="mt-3 flex flex-col gap-2 rounded-xl border border-[var(--accent-border)] bg-[var(--accent-soft-bg)] p-3">
                    <div className="text-[11px] font-semibold text-[var(--accent-text)]">
                      Salin sekarang (hanya ditampilkan sekali · maks {generatedLink.maxUses}x pakai):
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        aria-label="Kode undangan"
                        value={generatedLink.code}
                        className="h-9 flex-1 rounded-lg border border-[var(--border-input)] bg-[var(--bg-canvas)] px-2.5 font-mono text-[11px] text-[var(--text-primary)]"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(generatedLink.code);
                            setCopiedField('code');
                            window.setTimeout(() => setCopiedField(null), 1800);
                          } catch {
                            // Ignore
                          }
                        }}
                        className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--accent-border)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--accent-text)]"
                      >
                        {copiedField === 'code' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        <span>{copiedField === 'code' ? 'Disalin' : 'Salin Kode'}</span>
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        aria-label="Tautan undangan"
                        value={generatedLink.url}
                        className="h-9 flex-1 rounded-lg border border-[var(--border-input)] bg-[var(--bg-canvas)] px-2.5 font-mono text-[11px] text-[var(--text-primary)]"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(generatedLink.url);
                            setCopiedField('url');
                            window.setTimeout(() => setCopiedField(null), 1800);
                          } catch {
                            // Ignore
                          }
                        }}
                        className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 text-xs font-semibold text-white"
                      >
                        {copiedField === 'url' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        <span>{copiedField === 'url' ? 'Disalin' : 'Salin Tautan'}</span>
                      </button>
                    </div>
                  </div>
                )}

                {inviteLinks.length > 0 && (
                  <ul className="mt-3 divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
                    {inviteLinks.map((lnk) => (
                      <li key={lnk.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                        <div className="min-w-0">
                          <div className="truncate font-mono font-semibold text-[var(--text-primary)]">
                            {lnk.preview}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)]">
                            Dipakai {lnk.useCount}/{lnk.maxUses} · Kedaluwarsa:{' '}
                            {formatShortIndonesianDate(toLocalDateStr(new Date(lnk.expiresAt)))},{' '}
                            {formatShortTime(lnk.expiresAt)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleRevokeInviteLink(lnk.id)}
                          className="h-8 shrink-0 rounded-lg border border-[var(--status-danger)]/40 bg-[var(--status-danger-bg)] px-2.5 text-[11px] font-semibold text-[var(--status-danger)] hover:opacity-90"
                        >
                          Cabut
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}

          <ul className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            {task.members.map((m) => {
              const statusBadge =
                m.role === 'creator'
                  ? { label: 'Pembuat', cls: 'bg-[var(--accent-soft-bg)] text-[var(--accent-text)]' }
                  : m.status === 'accepted'
                    ? { label: 'Diterima', cls: 'bg-[var(--status-success-bg)] text-[var(--status-success)]' }
                    : m.status === 'pending'
                      ? { label: 'Menunggu', cls: 'bg-[var(--status-warning-bg)] text-[var(--status-warning)]' }
                      : m.status === 'declined'
                        ? { label: 'Ditolak', cls: 'bg-[var(--status-danger-bg)] text-[var(--status-danger)]' }
                        : { label: 'Dikeluarkan', cls: 'bg-[var(--bg-surface-2)] text-[var(--text-muted)]' };

              return (
                <li key={m.userId} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft-bg)] text-xs font-bold text-[var(--accent-text)]">
                      {getInitials(m.displayName)}
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-[var(--text-primary)]">
                        {m.displayName}
                      </div>
                      <div className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                        ID: {m.publicId}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className={`rounded-lg px-2 py-0.5 text-[11px] font-semibold ${statusBadge.cls}`}>
                      {statusBadge.label}
                    </span>
                    {task.isCreator && m.role !== 'creator' && (m.status === 'accepted' || m.status === 'pending') && (
                      <button
                        type="button"
                        aria-label={`Keluarkan ${m.displayName}`}
                        onClick={() => setKickTarget({ userId: m.userId, displayName: m.displayName })}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger)]"
                      >
                        <UserMinus className="h-4 w-4" strokeWidth={1.75} />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          {!task.isCreator && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setConfirmLeave(true)}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-[var(--status-danger)]/40 bg-[var(--status-danger-bg)] px-4 text-xs font-semibold text-[var(--status-danger)] hover:opacity-90"
              >
                <UserMinus className="h-4 w-4" />
                <span>Keluar dari Task</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Submit Proof Modal */}
      {submitTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submittingProof) setSubmitTarget(null);
          }}
        >
          <form
            onSubmit={handleSubmitSubtask}
            className="animate-modal-pop w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-2xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-bold text-[var(--text-primary)]">
                Kirim Progres Sub-task
              </h2>
              <button
                type="button"
                onClick={() => setSubmitTarget(null)}
                aria-label="Tutup modal"
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mb-4 text-sm text-[var(--text-secondary)]">{submitTarget.title}</p>

            <div className="mb-3 flex gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-1">
              {(!task.requireProof ? (['none', 'link', 'file'] as const) : (['link', 'file'] as const)).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setProofMode(m)}
                  className={`h-9 flex-1 rounded-lg text-xs font-semibold ${
                    proofMode === m
                      ? 'bg-[var(--accent-soft-bg)] text-[var(--accent-text)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {m === 'none' ? 'Tanpa Bukti' : m === 'link' ? 'Tautan' : 'Unggah Berkas'}
                </button>
              ))}
            </div>

            {proofMode === 'link' && (
              <input
                type="url"
                required={task.requireProof}
                value={proofUrl}
                onChange={(e) => setProofUrl(e.target.value)}
                placeholder="https://..."
                className="mb-3 h-10 w-full rounded-xl border border-[var(--border-input)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent-ring)] focus:outline-none"
              />
            )}

            {proofMode === 'file' && (
              <div className="mb-3 rounded-xl border border-dashed border-[var(--border-input)] bg-[var(--bg-canvas)] p-3">
                <input
                  ref={proofFileInputRef}
                  type="file"
                  accept=".png,.jpg,.jpeg,.webp,.gif,.pdf,image/*,application/pdf"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0] ?? null;
                    setProofFileObj(f);
                  }}
                />
                <button
                  type="button"
                  onClick={() => proofFileInputRef.current?.click()}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  <Upload className="h-4 w-4" />
                  <span>{proofFileObj ? proofFileObj.name : 'Pilih foto atau PDF (maks 5 MB)'}</span>
                </button>
              </div>
            )}

            <textarea
              rows={2}
              value={proofNote}
              onChange={(e) => setProofNote(e.target.value)}
              placeholder="Catatan pengerjaan (opsional)"
              className="mb-4 w-full rounded-xl border border-[var(--border-input)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent-ring)] focus:outline-none"
            />

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSubmitTarget(null)}
                className="h-10 rounded-xl border border-[var(--border-subtle)] px-4 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submittingProof || (task.requireProof && proofMode === 'file' && !proofFileObj)}
                className="h-10 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                {submittingProof ? 'Mengirim...' : 'Kirim Progres'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reject Reason Modal */}
      {rejectTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) setRejectTarget(null);
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (rejectReason.trim().length < 3) return;
              void handleReviewSubtask(rejectTarget.id, 'reject', rejectReason.trim());
            }}
            className="animate-modal-pop w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-2xl"
          >
            <h2 className="text-base font-bold text-[var(--text-primary)]">Tolak Sub-task</h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Tuliskan alasan penolakan untuk <strong>{rejectTarget.title}</strong> agar anggota dapat memperbaikinya.
            </p>
            <textarea
              required
              minLength={3}
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Contoh: Lampiran belum lengkap, tambahkan slide kesimpulan."
              className="mt-3 w-full rounded-xl border border-[var(--border-input)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent-ring)] focus:outline-none"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="h-10 rounded-xl border border-[var(--border-subtle)] px-4 text-xs font-semibold text-[var(--text-secondary)]"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={rejectReason.trim().length < 3 || reviewingId === rejectTarget.id}
                className="h-10 rounded-xl bg-[var(--status-danger)] px-4 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
              >
                Tolak & Kembalikan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirm Dialogs */}
      {confirmDeleteTask && (
        <ConfirmDialog
          title="Hapus Task Collab?"
          description={`Task "${task.title}", semua sub-task, komentar, dan catatan Uang Bersama di dalamnya akan dihapus permanen.`}
          confirmLabel="Hapus Permanen"
          loading={deleteTaskBusy}
          onConfirm={() => void handleDeleteTask()}
          onCancel={() => setConfirmDeleteTask(false)}
        />
      )}

      {subDeleteTarget && (
        <ConfirmDialog
          title="Hapus Sub-task?"
          description={`Sub-task "${subDeleteTarget.title}" akan dihapus dari daftar.`}
          confirmLabel="Hapus"
          onConfirm={() => void handleDeleteSubtask()}
          onCancel={() => setSubDeleteTarget(null)}
        />
      )}

      {moneyDeleteTarget && (
        <ConfirmDialog
          title="Hapus Catatan Uang Bersama?"
          description={`Catatan "${moneyDeleteTarget.note}" sebesar ${formatRupiah(moneyDeleteTarget.amount)} akan dihapus.`}
          confirmLabel="Hapus"
          loading={moneyBusy}
          onConfirm={() => void handleDeleteMoney()}
          onCancel={() => setMoneyDeleteTarget(null)}
        />
      )}

      {kickTarget && (
        <ConfirmDialog
          title={`Keluarkan ${kickTarget.displayName}?`}
          description="Anggota ini tidak akan dapat membuka task lagi, tetapi riwayat kontribusinya tetap tersimpan."
          confirmLabel="Keluarkan"
          tone="warning"
          loading={memberBusy}
          onConfirm={() => void handleKickMember()}
          onCancel={() => setKickTarget(null)}
        />
      )}

      {confirmLeave && (
        <ConfirmDialog
          title="Keluar dari Task Collab?"
          description={`Kamu akan keluar dari "${task.title}". Riwayat kontribusimu tetap tercatat.`}
          confirmLabel="Keluar"
          tone="warning"
          loading={memberBusy}
          onConfirm={() => void handleLeaveTask()}
          onCancel={() => setConfirmLeave(false)}
        />
      )}

      {proofPreviewUrl && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) setProofPreviewUrl(null);
          }}
        >
          <div className="flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
              <span className="truncate text-sm font-bold text-[var(--text-primary)]">
                {proofPreviewUrl.name}
              </span>
              <button
                type="button"
                aria-label="Tutup pratinjau"
                onClick={() => setProofPreviewUrl(null)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex min-h-[260px] flex-1 items-center justify-center overflow-auto bg-[var(--bg-canvas)] p-4">
              {proofPreviewUrl.isPdf ? (
                <iframe
                  src={proofPreviewUrl.url}
                  title={proofPreviewUrl.name}
                  className="h-[70dvh] w-full rounded-lg border border-[var(--border-subtle)]"
                />
              ) : (
                <img
                  src={proofPreviewUrl.url}
                  alt={proofPreviewUrl.name}
                  className="max-h-[70dvh] w-auto rounded-lg object-contain"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
