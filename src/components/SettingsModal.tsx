import {
  AlertTriangle,
  Bell,
  Check,
  Copy,
  Download,
  Pencil,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { useRef, useState } from 'react';
import type {
  AlarmSoundId,
  DeviceIdentity,
  ThemeId,
  UnifiedBackupFile,
  UserProfile,
} from '../types';
import { apiRequest, fileToBase64 } from '../utils/api';
import { parseUnifiedBackup, triggerJsonDownload } from '../utils/localStore';
import { BUILTIN_ALARM_OPTIONS } from '../utils/sound';
import { THEME_OPTIONS } from '../utils/themes';
import { ConfirmDialog } from './ConfirmDialog';

interface SettingsModalProps {
  device: DeviceIdentity;
  serverDevice: UserProfile | null;
  theme: ThemeId;
  alarmSoundId: AlarmSoundId;
  onSelectTheme: (theme: ThemeId) => void;
  onUpdateDisplayName: (displayName: string) => Promise<void>;
  onChangeAlarmSound: (soundId: AlarmSoundId, customAlarmFile?: string | null, customAlarmName?: string | null) => void;
  onExportBackup: () => UnifiedBackupFile;
  onImportBackup: (data: UnifiedBackupFile, verifiedServer: UserProfile | null) => void;
  onTestAlert: (overrideId?: AlarmSoundId, overrideUrl?: string | null) => void;
  onResetAllData: () => Promise<void>;
  onClose: () => void;
}

export function SettingsModal({
  device,
  serverDevice,
  theme,
  alarmSoundId,
  onSelectTheme,
  onUpdateDisplayName,
  onChangeAlarmSound,
  onExportBackup,
  onImportBackup,
  onTestAlert,
  onResetAllData,
  onClose,
}: SettingsModalProps) {
  const [copiedId, setCopiedId] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(device.displayName);
  const [savingName, setSavingName] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);

  const [uploadingAlarm, setUploadingAlarm] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [notifPerm, setNotifPerm] = useState<string>(() =>
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission,
  );

  const [showExportWarning, setShowExportWarning] = useState(false);
  const [pendingImport, setPendingImport] = useState<UnifiedBackupFile | null>(null);
  const [importing, setImporting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);

  const alarmInputRef = useRef<HTMLInputElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const handleCopyId = async () => {
    try {
      await navigator.clipboard.writeText(device.publicId);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1800);
    } catch {
      // Ignore
    }
  };

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = nameDraft.replace(/\s+/g, ' ').trim();
    if (cleaned.length < 3 || cleaned.length > 20) {
      setNameError('Nama tampilan harus 3–20 karakter.');
      return;
    }
    setSavingName(true);
    setNameError(null);
    try {
      await onUpdateDisplayName(cleaned);
      setEditingName(false);
      setFeedback({ tone: 'ok', text: 'Nama tampilan diperbarui.' });
    } catch (err) {
      setNameError(err instanceof Error ? err.message : 'Gagal memperbarui nama.');
    } finally {
      setSavingName(false);
    }
  };

  const handleConfirmExport = () => {
    const backup = onExportBackup();
    const safeId = device.publicId.replace(/[^A-Z0-9-]/gi, '');
    triggerJsonDownload(`sipencatat-cadangan-${safeId}.json`, backup);
    setShowExportWarning(false);
    setFeedback({
      tone: 'ok',
      text: 'File cadangan berhasil diunduh. Simpan di tempat pribadi dan jangan bagikan ke siapa pun.',
    });
  };

  const handlePickImportFile = async (file: File | null) => {
    if (!file) return;
    setFeedback(null);
    try {
      const text = await file.text();
      const parsed = parseUnifiedBackup(text);
      if (!parsed.ok) {
        setFeedback({ tone: 'err', text: parsed.error });
        return;
      }
      setPendingImport(parsed.data);
    } catch {
      setFeedback({ tone: 'err', text: 'Gagal membaca file cadangan.' });
    } finally {
      if (importInputRef.current) importInputRef.current.value = '';
    }
  };

  const handleConfirmImport = async () => {
    if (!pendingImport) return;
    setImporting(true);
    setFeedback(null);
    try {
      let verifiedServer: UserProfile | null = null;
      if (pendingImport.device.registered) {
        const res = await apiRequest<{ device: UserProfile }>('/api/device/verify-import', {
          method: 'POST',
          body: JSON.stringify({
            publicId: pendingImport.device.publicId,
            token: pendingImport.device.token,
          }),
        });
        verifiedServer = res.device;
      }
      onImportBackup(pendingImport, verifiedServer);
      setPendingImport(null);
      setFeedback({ tone: 'ok', text: 'Cadangan berhasil dipulihkan di perangkat ini.' });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Gagal memulihkan cadangan.',
      });
    } finally {
      setImporting(false);
    }
  };

  const handleSelectBuiltinAlarm = async (soundId: AlarmSoundId) => {
    onChangeAlarmSound(soundId);
    if (device.registered) {
      await apiRequest('/api/device/me', {
        method: 'PATCH',
        body: JSON.stringify({ alarmSoundId: soundId }),
      }).catch(() => {});
    }
  };

  const handleUploadCustomAlarm = async (file: File | null) => {
    if (!file || !device.registered) return;
    if (file.size > 2 * 1024 * 1024) {
      setFeedback({ tone: 'err', text: 'Ukuran file suara alarm maksimal 2 MB.' });
      return;
    }
    setUploadingAlarm(true);
    setFeedback(null);
    try {
      const base64 = await fileToBase64(file);
      const res = await apiRequest<{ customAlarmFile: string; customAlarmName: string }>(
        '/api/settings/alarm-audio',
        {
          method: 'POST',
          body: JSON.stringify({ base64, originalName: file.name }),
        },
      );
      onChangeAlarmSound('custom', res.customAlarmFile, res.customAlarmName);
      setFeedback({ tone: 'ok', text: 'Suara alarm kustom berhasil disimpan.' });
    } catch (err) {
      setFeedback({ tone: 'err', text: err instanceof Error ? err.message : 'Gagal mengunggah suara.' });
    } finally {
      setUploadingAlarm(false);
      if (alarmInputRef.current) alarmInputRef.current.value = '';
    }
  };

  const handleRemoveCustomAlarm = async () => {
    if (!device.registered) return;
    try {
      await apiRequest('/api/settings/alarm-audio', { method: 'DELETE' });
      onChangeAlarmSound('plankton', null, null);
      setFeedback({ tone: 'ok', text: 'Suara alarm kustom dihapus.' });
    } catch {
      // Ignore
    }
  };

  const handleRequestNotif = async () => {
    if (typeof Notification === 'undefined') return;
    try {
      const res = await Notification.requestPermission();
      setNotifPerm(res);
    } catch {
      // Ignore
    }
  };

  const handleConfirmReset = async () => {
    setResetting(true);
    try {
      await onResetAllData();
      setConfirmReset(false);
    } finally {
      setResetting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-modal-pop pane-scroll max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-2xl">
        <div className="mb-5 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[var(--text-primary)]">Pengaturan</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Kelola tampilan, suara alarm, nama kolaborasi, dan cadangan perangkat.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengaturan"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {feedback && (
          <div
            role="status"
            className={`mb-4 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
              feedback.tone === 'ok'
                ? 'border-[var(--status-success)]/40 bg-[var(--status-success-bg)] text-[var(--status-success)]'
                : 'border-[var(--status-danger)]/40 bg-[var(--status-danger-bg)] text-[var(--status-danger)]'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="flex flex-col gap-5">
          {/* Device ID & Display Name */}
          <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
              Identitas Kolaborasi Perangkat
            </h3>

            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5">
                <div className="min-w-0">
                  <div className="text-[11px] text-[var(--text-muted)]">ID Perangkat (untuk undangan)</div>
                  <div className="font-mono text-sm font-bold text-[var(--text-primary)]">
                    {device.publicId}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyId()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-3 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                >
                  {copiedId ? <Check className="h-3.5 w-3.5 text-[var(--status-success)]" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedId ? 'Disalin' : 'Salin'}</span>
                </button>
              </div>

              {editingName ? (
                <form onSubmit={handleSaveName} className="flex flex-col gap-2">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      minLength={3}
                      maxLength={20}
                      value={nameDraft}
                      onChange={(e) => setNameDraft(e.target.value)}
                      placeholder="Nama tampilan (3–20 karakter)"
                      className="h-10 flex-1 rounded-xl border border-[var(--border-input)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent-ring)] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={savingName}
                      className="h-10 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
                    >
                      {savingName ? '...' : 'Simpan'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingName(false);
                        setNameDraft(device.displayName);
                        setNameError(null);
                      }}
                      className="h-10 rounded-xl border border-[var(--border-subtle)] px-3 text-xs font-semibold text-[var(--text-secondary)]"
                    >
                      Batal
                    </button>
                  </div>
                  {nameError && <p className="text-xs text-[var(--status-danger)]">{nameError}</p>}
                </form>
              ) : (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5">
                  <div className="min-w-0">
                    <div className="text-[11px] text-[var(--text-muted)]">Nama Tampilan Collab</div>
                    <div className="truncate text-sm font-semibold text-[var(--text-primary)]">
                      {device.displayName || 'Belum diatur (ditanyakan saat collab)'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setNameDraft(device.displayName);
                      setEditingName(true);
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-3 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>Ubah</span>
                  </button>
                </div>
              )}

              <div className="flex items-start gap-2.5 rounded-xl border border-[var(--status-warning)]/35 bg-[var(--status-warning-bg)] p-3 text-[11px] leading-relaxed text-[var(--status-warning)]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Data dan akses collab tersimpan di perangkat ini. Jika data browser terhapus tanpa cadangan, akses ke task collab hilang.
                </span>
              </div>
            </div>
          </section>

          {/* Unified Backup */}
          <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
            <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
              Cadangan Data & Akses Collab
            </h3>
            <p className="mb-3 text-xs text-[var(--text-muted)]">
              Simpan atau pindahkan semua catatan lokal beserta kunci akses kolaborasi dalam satu file JSON.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setShowExportWarning(true)}
                className="inline-flex h-10 flex-1 min-w-[160px] items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
              >
                <Download className="h-4 w-4" />
                <span>Ekspor Cadangan</span>
              </button>
              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                className="inline-flex h-10 flex-1 min-w-[160px] items-center justify-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                <Upload className="h-4 w-4" />
                <span>Impor Cadangan</span>
              </button>
              <input
                ref={importInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(e) => void handlePickImportFile(e.target.files?.[0] ?? null)}
              />
            </div>
          </section>

          {/* Theme */}
          <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
              Tema Tampilan
            </h3>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {THEME_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onSelectTheme(opt.id)}
                  className={`flex h-10 items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold ${
                    theme === opt.id
                      ? 'border-[var(--accent)] bg-[var(--accent-soft-bg)] text-[var(--accent-text)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span
                    className="h-3 w-3 rounded-full border"
                    style={{
                      backgroundColor: opt.swatchAccent,
                      borderColor: opt.swatchBg,
                    }}
                  />
                  <span>{opt.label}</span>
                </button>
              ))}
            </div>
          </section>

          {/* Alarm Sound */}
          <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                <Volume2 className="h-4 w-4 text-[var(--accent-text)]" />
                <span>Suara Alarm</span>
              </h3>
              <button
                type="button"
                onClick={() => onTestAlert(alarmSoundId)}
                className="h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-[11px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                Tes Alarm
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {BUILTIN_ALARM_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => void handleSelectBuiltinAlarm(opt.id)}
                  className={`h-10 rounded-xl border px-3 text-left text-xs font-semibold ${
                    alarmSoundId === opt.id
                      ? 'border-[var(--accent)] bg-[var(--accent-soft-bg)] text-[var(--accent-text)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {device.registered && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-xs">
                <div className="min-w-0 truncate text-[var(--text-secondary)]">
                  {serverDevice?.customAlarmName
                    ? `Kustom: ${serverDevice.customAlarmName}`
                    : 'Unggah suara kustom (MP3/WAV/OGG, maks 2 MB)'}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={uploadingAlarm}
                    onClick={() => alarmInputRef.current?.click()}
                    className="h-8 rounded-lg border border-[var(--border-subtle)] px-2.5 text-[11px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    {uploadingAlarm ? 'Mengunggah...' : 'Pilih Audio'}
                  </button>
                  {serverDevice?.customAlarmFile && (
                    <button
                      type="button"
                      onClick={() => void handleRemoveCustomAlarm()}
                      aria-label="Hapus audio kustom"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--status-danger)] hover:bg-[var(--status-danger-bg)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <input
                  ref={alarmInputRef}
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={(e) => void handleUploadCustomAlarm(e.target.files?.[0] ?? null)}
                />
              </div>
            )}

            <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5 text-xs">
              <span className="inline-flex items-center gap-2 text-[var(--text-secondary)]">
                <Bell className="h-4 w-4 text-[var(--status-warning)]" />
                Notifikasi Browser: <strong>{notifPerm === 'granted' ? 'Aktif' : notifPerm === 'denied' ? 'Diblokir' : 'Belum aktif'}</strong>
              </span>
              {notifPerm === 'default' && (
                <button
                  type="button"
                  onClick={() => void handleRequestNotif()}
                  className="h-8 rounded-lg bg-[var(--accent)] px-3 text-[11px] font-semibold text-white"
                >
                  Aktifkan
                </button>
              )}
            </div>
          </section>

          {/* Danger Zone: Reset device data */}
          <section className="rounded-2xl border border-[var(--status-danger)]/35 bg-[var(--status-danger-bg)] p-4">
            <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--status-danger)]">
              Hapus Data & Akses Collab
            </h3>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Menghapus seluruh catatan lokal serta mencabut akses perangkat ini dari semua Task Collab dan Uang Bersama.
            </p>
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="mt-3 inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--status-danger)] px-4 text-xs font-semibold text-white hover:opacity-90"
            >
              <Trash2 className="h-4 w-4" />
              <span>Hapus Data Perangkat</span>
            </button>
          </section>
        </div>
      </div>

      {showExportWarning && (
        <ConfirmDialog
          title="Peringatan Keamanan Cadangan"
          description="File cadangan ini memuat seluruh data pribadi sekaligus kunci akses rahasia untuk Task Collab kamu. JANGAN BAGIKAN file ini kepada siapa pun. Siapa pun yang memilikinya dapat mengakses task kolaborasimu."
          confirmLabel="Saya Mengerti, Unduh"
          tone="warning"
          onConfirm={handleConfirmExport}
          onCancel={() => setShowExportWarning(false)}
        />
      )}

      {pendingImport && (
        <ConfirmDialog
          title="Pulihkan Data dari Cadangan?"
          description={`Cadangan dari perangkat ${pendingImport.device.publicId} (${pendingImport.tasks.length} task, ${pendingImport.notes.length} catatan, ${pendingImport.walletEntries.length} transaksi, ${pendingImport.chatSessions.length} obrolan) akan menggantikan data dan kunci akses collab saat ini.`}
          confirmLabel="Ya, Pulihkan"
          tone="warning"
          loading={importing}
          onConfirm={() => void handleConfirmImport()}
          onCancel={() => setPendingImport(null)}
        />
      )}

      {confirmReset && (
        <ConfirmDialog
          title="Hapus Semua Data & Akses Collab?"
          description="Tindakan ini tidak dapat dibatalkan. Semua catatan lokal dihapus, task collab buatanmu akan terhapus bagi seluruh anggota, dan keanggotaan collab pada perangkat ini akan berakhir."
          confirmLabel="Ya, Hapus"
          tone="danger"
          loading={resetting}
          onConfirm={() => void handleConfirmReset()}
          onCancel={() => setConfirmReset(false)}
        />
      )}
    </div>
  );
}
