import type {
  AlarmSoundId,
  ChatSession,
  DeviceIdentity,
  LocalPrefs,
  PersonalNote,
  PersonalTask,
  StoredProfileAuth,
  ThemeId,
  UnifiedBackupFile,
  WalletEntry,
} from '../types';
import { isValidThemeId } from './themes';

const DEVICE_IDENTITY_KEY = 'sipencatat_device_identity_v1';
const LEGACY_PROFILE_AUTH_KEY = 'sipencatat_profile_auth_v1';
const TASKS_KEY = 'sipencatat_local_tasks_v1';
const NOTES_KEY = 'sipencatat_local_notes_v1';
const WALLET_KEY = 'sipencatat_local_wallet_v1';
const CHATS_KEY = 'sipencatat_local_chats_v1';
const PREFS_KEY = 'sipencatat_local_prefs_v1';
const PENDING_INVITE_KEY = 'sipencatat_pending_invite_v1';

export const DEFAULT_LOCAL_PREFS: LocalPrefs = {
  alarmSoundId: 'plankton',
  soundscapeVol: 0.5,
  focusDate: '',
  focusSessions: 0,
  focusMinutes: 0,
};

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

function generatePublicId(): string {
  const bytes = new Uint32Array(1);
  crypto.getRandomValues(bytes);
  const num = 1_000_000 + (bytes[0] % 9_000_000);
  return `SP-${num}`;
}

function generateSecretToken(): string {
  const bytes = new Uint8Array(32); // 256-bit cryptographically random token
  crypto.getRandomValues(bytes);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/**
 * Loads the device's automatic background identity from localStorage,
 * migrating any legacy stored key or generating a fresh 256-bit secret identity.
 * Server registration happens lazily only when the user first uses collab features.
 */
export function ensureDeviceIdentity(): DeviceIdentity {
  const existing = safeReadJson<Partial<DeviceIdentity> | null>(DEVICE_IDENTITY_KEY, null);
  if (
    existing &&
    typeof existing.publicId === 'string' &&
    /^SP-\d{7}$/.test(existing.publicId) &&
    typeof existing.token === 'string' &&
    existing.token.length >= 22
  ) {
    return {
      publicId: existing.publicId,
      token: existing.token,
      displayName: typeof existing.displayName === 'string' ? existing.displayName : '',
      registered: Boolean(existing.registered),
    };
  }

  // Migrate legacy auth key seamlessly if present
  const legacy = safeReadJson<Partial<StoredProfileAuth> | null>(LEGACY_PROFILE_AUTH_KEY, null);
  if (
    legacy &&
    typeof legacy.publicId === 'string' &&
    /^SP-\d{7}$/.test(legacy.publicId) &&
    typeof legacy.token === 'string' &&
    legacy.token.length >= 22
  ) {
    const migrated: DeviceIdentity = {
      publicId: legacy.publicId,
      token: legacy.token,
      displayName: '',
      registered: true,
    };
    saveDeviceIdentity(migrated);
    return migrated;
  }

  const fresh: DeviceIdentity = {
    publicId: generatePublicId(),
    token: generateSecretToken(),
    displayName: '',
    registered: false,
  };
  saveDeviceIdentity(fresh);
  return fresh;
}

export function loadDeviceIdentity(): DeviceIdentity | null {
  const existing = safeReadJson<Partial<DeviceIdentity> | null>(DEVICE_IDENTITY_KEY, null);
  if (
    existing &&
    typeof existing.publicId === 'string' &&
    /^SP-\d{7}$/.test(existing.publicId) &&
    typeof existing.token === 'string' &&
    existing.token.length >= 22
  ) {
    return {
      publicId: existing.publicId,
      token: existing.token,
      displayName: typeof existing.displayName === 'string' ? existing.displayName : '',
      registered: Boolean(existing.registered),
    };
  }
  return null;
}

export function saveDeviceIdentity(identity: DeviceIdentity): void {
  safeWriteJson(DEVICE_IDENTITY_KEY, identity);
  safeWriteJson(LEGACY_PROFILE_AUTH_KEY, { publicId: identity.publicId, token: identity.token });
}

export function loadStoredProfileAuth(): StoredProfileAuth | null {
  const id = loadDeviceIdentity();
  if (!id) return null;
  return { publicId: id.publicId, token: id.token };
}

export function clearStoredProfileAuth(): void {
  try {
    localStorage.removeItem(DEVICE_IDENTITY_KEY);
    localStorage.removeItem(LEGACY_PROFILE_AUTH_KEY);
  } catch {
    // Ignore
  }
}

export function stashPendingInviteCode(code: string): void {
  try {
    sessionStorage.setItem(PENDING_INVITE_KEY, code);
  } catch {
    // Ignore
  }
}

export function popPendingInviteCode(): string | null {
  try {
    const val = sessionStorage.getItem(PENDING_INVITE_KEY);
    if (val) sessionStorage.removeItem(PENDING_INVITE_KEY);
    return val;
  } catch {
    return null;
  }
}

// Personal local data (tasks, notes, wallet, chat history, prefs)
export function loadLocalTasks(): PersonalTask[] {
  const list = safeReadJson<unknown>(TASKS_KEY, []);
  return Array.isArray(list) ? (list as PersonalTask[]) : [];
}

export function saveLocalTasks(tasks: PersonalTask[]): void {
  safeWriteJson(TASKS_KEY, tasks);
}

export function loadLocalNotes(): PersonalNote[] {
  const list = safeReadJson<unknown>(NOTES_KEY, []);
  return Array.isArray(list) ? (list as PersonalNote[]) : [];
}

export function saveLocalNotes(notes: PersonalNote[]): void {
  safeWriteJson(NOTES_KEY, notes);
}

export function loadLocalWallet(): WalletEntry[] {
  const list = safeReadJson<unknown>(WALLET_KEY, []);
  return Array.isArray(list) ? (list as WalletEntry[]) : [];
}

export function saveLocalWallet(entries: WalletEntry[]): void {
  safeWriteJson(WALLET_KEY, entries);
}

export function loadLocalChats(): ChatSession[] {
  const list = safeReadJson<unknown>(CHATS_KEY, []);
  return Array.isArray(list) ? (list as ChatSession[]) : [];
}

export function saveLocalChats(sessions: ChatSession[]): void {
  safeWriteJson(CHATS_KEY, sessions);
}

export function loadLocalPrefs(): LocalPrefs {
  const raw = safeReadJson<Partial<LocalPrefs>>(PREFS_KEY, {});
  const validAlarm: AlarmSoundId[] = ['plankton', 'chime', 'digital', 'soft', 'custom'];
  return {
    alarmSoundId: validAlarm.includes(raw.alarmSoundId as AlarmSoundId)
      ? (raw.alarmSoundId as AlarmSoundId)
      : 'plankton',
    soundscapeVol:
      typeof raw.soundscapeVol === 'number' && Number.isFinite(raw.soundscapeVol)
        ? Math.max(0, Math.min(1, raw.soundscapeVol))
        : 0.5,
    focusDate: typeof raw.focusDate === 'string' ? raw.focusDate : '',
    focusSessions:
      typeof raw.focusSessions === 'number' && Number.isFinite(raw.focusSessions)
        ? raw.focusSessions
        : 0,
    focusMinutes:
      typeof raw.focusMinutes === 'number' && Number.isFinite(raw.focusMinutes)
        ? raw.focusMinutes
        : 0,
  };
}

export function saveLocalPrefs(prefs: LocalPrefs): void {
  safeWriteJson(PREFS_KEY, prefs);
}

export function clearAllLocalData(): void {
  try {
    localStorage.removeItem(TASKS_KEY);
    localStorage.removeItem(NOTES_KEY);
    localStorage.removeItem(WALLET_KEY);
    localStorage.removeItem(CHATS_KEY);
    localStorage.removeItem(PREFS_KEY);
  } catch {
    // Ignore
  }
}

export function triggerJsonDownload(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function parseUnifiedBackup(
  rawText: string,
): { ok: true; data: UnifiedBackupFile } | { ok: false; error: string } {
  try {
    const obj = JSON.parse(rawText) as Record<string, unknown>;
    if (!obj || typeof obj !== 'object') {
      return { ok: false, error: 'Format file cadangan tidak dikenali.' };
    }

    const validAlarm: AlarmSoundId[] = ['plankton', 'chime', 'digital', 'soft', 'custom'];

    // New unified backup format (v2)
    if (obj.type === 'sipencatat_backup' && obj.device && typeof obj.device === 'object') {
      const dev = obj.device as Record<string, unknown>;
      if (
        typeof dev.publicId !== 'string' ||
        !/^SP-\d{7}$/.test(dev.publicId) ||
        typeof dev.token !== 'string' ||
        dev.token.length < 22
      ) {
        return { ok: false, error: 'Kunci akses collab di dalam file cadangan tidak valid.' };
      }
      return {
        ok: true,
        data: {
          version: 2,
          type: 'sipencatat_backup',
          exportedAt: typeof obj.exportedAt === 'number' ? obj.exportedAt : Date.now(),
          device: {
            publicId: dev.publicId,
            token: dev.token,
            displayName: typeof dev.displayName === 'string' ? dev.displayName : '',
            registered: Boolean(dev.registered),
          },
          tasks: Array.isArray(obj.tasks) ? (obj.tasks as PersonalTask[]) : [],
          notes: Array.isArray(obj.notes) ? (obj.notes as PersonalNote[]) : [],
          walletEntries: Array.isArray(obj.walletEntries) ? (obj.walletEntries as WalletEntry[]) : [],
          chatSessions: Array.isArray(obj.chatSessions) ? (obj.chatSessions as ChatSession[]) : [],
          theme: isValidThemeId(obj.theme) ? obj.theme : undefined,
          alarmSoundId: validAlarm.includes(obj.alarmSoundId as AlarmSoundId)
            ? (obj.alarmSoundId as AlarmSoundId)
            : undefined,
          soundscapeVol:
            typeof obj.soundscapeVol === 'number' && Number.isFinite(obj.soundscapeVol)
              ? Math.max(0, Math.min(1, obj.soundscapeVol))
              : undefined,
        },
      };
    }

    return { ok: false, error: 'Format file cadangan tidak dikenali. Gunakan file hasil Ekspor Cadangan.' };
  } catch {
    return { ok: false, error: 'File JSON rusak atau tidak dapat dibaca.' };
  }
}
