import { Loader2, Menu, Users, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  checkUserInput,
  filterAssistantOutput,
  getWarningMessageForStrike,
  hasGreetingInMessage,
  SELF_HARM_SUPPORT_MESSAGE,
  stripLeadingGreeting,
} from '../shared/safety';
import { AlertModal } from './components/AlertModal';
import { ChatPane } from './components/ChatPane';
import { DisplayNameDialog } from './components/DisplayNameDialog';
import { FocusTimerPanel } from './components/FocusTimerPanel';
import { NotificationBell } from './components/NotificationBell';
import { SettingsModal } from './components/SettingsModal';
import { SharedMoneyPanel } from './components/SharedMoneyPanel';
import { Sidebar } from './components/Sidebar';
import { TodoPanel } from './components/TodoPanel';
import { WalletPanel } from './components/WalletPanel';
import type {
  ActiveAlert,
  AlarmSoundId,
  AppNotification,
  AppPage,
  ChatMessage,
  ChatSession,
  CollabInvite,
  CollabInvitePreview,
  CollabTask,
  DeviceIdentity,
  ExpenseType,
  LocalPrefs,
  PanelTab,
  PersonalNote,
  PersonalTask,
  SharedMoneySummary,
  TaskPriority,
  TaskReminder,
  ThemeId,
  TimerMode,
  UnifiedBackupFile,
  UserProfile,
  WalletEntry,
} from './types';
import { ApiError, apiRequest, fetchProtectedBlobUrl, getAuthHeaders } from './utils/api';
import { deriveSessionTitle, panelTabToAppPage } from './utils/chatHistory';
import { formatClock, formatShortTime, toLocalDateStr } from './utils/format';
import {
  clearAllLocalData,
  clearStoredProfileAuth,
  ensureDeviceIdentity,
  loadLocalChats,
  loadLocalNotes,
  loadLocalPrefs,
  loadLocalTasks,
  loadLocalWallet,
  saveDeviceIdentity,
  saveLocalChats,
  saveLocalNotes,
  saveLocalPrefs,
  saveLocalTasks,
  saveLocalWallet,
} from './utils/localStore';
import { processLocalNLP } from './utils/nlpEngine';
import {
  configureAlarmSound,
  playDingSound,
  stopNotificationSound,
  unlockAudio,
} from './utils/sound';
import {
  setSoundscapeMode as applySoundscapeMode,
  setSoundscapeVolume as applySoundscapeVolume,
  stopSoundscape,
  type SoundscapeMode,
} from './utils/soundscape';
import { getThemeOption, isValidThemeId } from './utils/themes';

const THEME_STORAGE_KEY = 'sipencatat_theme_v2';
const CHAT_TIMEOUT_MS = 65_000;
const LOCKOUT_MS = 2 * 60 * 1000;

const TIMER_DURATIONS_SEC: Record<TimerMode, number> = {
  focus: 25 * 60,
  short_break: 5 * 60,
  long_break: 15 * 60,
};

interface PendingCollabAction {
  kind: 'create_task';
  payload: {
    title: string;
    description: string;
    priority: TaskPriority;
    deadlineMs: number | null;
    requireProof: boolean;
    reminders: TaskReminder[];
    subtasks: string[];
  };
}

interface PendingAcceptInviteAction {
  kind: 'accept_invite';
  code: string;
}

type QueuedCollabAction = PendingCollabAction | PendingAcceptInviteAction;

function createEmptySession(): ChatSession {
  const now = Date.now();
  return {
    id: `chat_${now}_${Math.random().toString(36).slice(2, 7)}`,
    title: 'Percakapan Baru',
    messages: [],
    pinned: false,
    createdAt: now,
    updatedAt: now,
    violationCount: 0,
    lockedUntilMs: null,
  };
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function applyThemeToDom(themeId: ThemeId) {
  const opt = getThemeOption(themeId);
  const root = document.documentElement;
  if (opt.isLight) {
    root.classList.add('light');
  } else {
    root.classList.remove('light');
  }
  if (opt.dataTheme) {
    root.setAttribute('data-theme', opt.dataTheme);
  } else {
    root.removeAttribute('data-theme');
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', opt.metaThemeColor);
}

function triggerBrowserNotification(title: string, body: string) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  try {
    new Notification(title, { body, icon: '/icon-192.png' });
  } catch {
    // Ignore
  }
}

const EMPTY_SHARED_MONEY: SharedMoneySummary = {
  totalIncome: 0,
  totalExpense: 0,
  balance: 0,
  groups: [],
};

const PAGE_TITLES: Record<AppPage, string> = {
  chat: 'Si Pencatat',
  todo: 'To-Do List',
  timer: 'Timer Fokus',
  wallet: 'Uang Saku',
  shared_money: 'Uang Bersama',
};

export function App() {
  // Automatic background device identity (NO startup form, lazy server registration)
  const [device, setDevice] = useState<DeviceIdentity>(() => ensureDeviceIdentity());
  const [serverDevice, setServerDevice] = useState<UserProfile | null>(null);

  const [theme, setTheme] = useState<ThemeId>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (isValidThemeId(saved)) return saved;
    } catch {
      // Ignore
    }
    return 'dark';
  });

  const [localPrefs, setLocalPrefs] = useState<LocalPrefs>(() => loadLocalPrefs());

  const [activePage, setActivePage] = useState<AppPage>('chat');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );

  // Local browser data (personal tasks, notes, wallet, chat history)
  const [sessions, setSessions] = useState<ChatSession[]>(() => {
    const loaded = loadLocalChats();
    return loaded.length > 0 ? loaded : [createEmptySession()];
  });
  const [activeSessionId, setActiveSessionId] = useState<string>(() => {
    const loaded = loadLocalChats();
    return loaded[0]?.id ?? '';
  });
  const [personalTasks, setPersonalTasks] = useState<PersonalTask[]>(() => loadLocalTasks());
  const [notes, setNotes] = useState<PersonalNote[]>(() => loadLocalNotes());
  const [walletEntries, setWalletEntries] = useState<WalletEntry[]>(() => loadLocalWallet());

  // Server-backed collaborative data (fetched only once device is registered)
  const [collabTasks, setCollabTasks] = useState<CollabTask[]>([]);
  const [collabInvites, setCollabInvites] = useState<CollabInvite[]>([]);
  const [sharedMoney, setSharedMoney] = useState<SharedMoneySummary>(EMPTY_SHARED_MONEY);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  // Selected collab task detail state
  const [selectedCollabId, setSelectedCollabId] = useState<string | null>(null);
  const [selectedCollabTab, setSelectedCollabTab] = useState<
    'subtasks' | 'money' | 'comments' | 'members'
  >('subtasks');

  // Invite preview modal (Accept / Decline before task contents are visible)
  const [invitePreview, setInvitePreview] = useState<CollabInvitePreview | null>(null);
  const [inviteActionBusy, setInviteActionBusy] = useState(false);
  const [inviteNotice, setInviteNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // One-time display name prompt for first collab action
  const [queuedCollabAction, setQueuedCollabAction] = useState<QueuedCollabAction | null>(null);
  const [registeringDevice, setRegisteringDevice] = useState(false);
  const [registerError, setRegisterError] = useState<string | null>(null);

  // Auto-open signals for PWA shortcuts
  const [todoNewSignal, setTodoNewSignal] = useState(0);
  const [walletNewSignal, setWalletNewSignal] = useState(0);

  // Chat streaming state & HTTP 429 cooldown
  const [isReplying, setIsReplying] = useState(false);
  const [typingStatusLabel, setTypingStatusLabel] = useState<string | null>(null);
  const [rateLimitRemainingSec, setRateLimitRemainingSec] = useState(0);
  const chatAbortRef = useRef<AbortController | null>(null);

  // Focus Timer state
  const [timerMode, setTimerMode] = useState<TimerMode>('focus');
  const [timerTotalSec, setTimerTotalSec] = useState(TIMER_DURATIONS_SEC.focus);
  const [timerRemainingSec, setTimerRemainingSec] = useState(TIMER_DURATIONS_SEC.focus);
  const [timerRunning, setTimerRunning] = useState(false);
  const [soundscapeMode, setSoundscapeModeState] = useState<SoundscapeMode>('silent');

  // Active alarm modal
  const [activeAlert, setActiveAlert] = useState<ActiveAlert | null>(null);
  const triggeredInMemoryRef = useRef<Set<string>>(new Set());
  const alarmBlobUrlRef = useRef<string | null>(null);

  // Keep activeSessionId valid
  useEffect(() => {
    if (sessions.length === 0) {
      const fresh = createEmptySession();
      setSessions([fresh]);
      setActiveSessionId(fresh.id);
      return;
    }
    if (!sessions.some((s) => s.id === activeSessionId)) {
      setActiveSessionId(sessions[0].id);
    }
  }, [sessions, activeSessionId]);

  // Persist local data & device identity
  useEffect(() => { saveLocalTasks(personalTasks); }, [personalTasks]);
  useEffect(() => { saveLocalNotes(notes); }, [notes]);
  useEffect(() => { saveLocalWallet(walletEntries); }, [walletEntries]);
  useEffect(() => { saveLocalChats(sessions); }, [sessions]);
  useEffect(() => { saveLocalPrefs(localPrefs); }, [localPrefs]);
  useEffect(() => { saveDeviceIdentity(device); }, [device]);

  // Apply theme immediately on mount & change
  useEffect(() => {
    applyThemeToDom(theme);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore
    }
  }, [theme]);

  // Tick down AI rate limit cooldown
  useEffect(() => {
    if (rateLimitRemainingSec <= 0) return;
    const t = window.setInterval(() => {
      setRateLimitRemainingSec((s) => Math.max(0, s - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [rateLimitRemainingSec]);

  // Configure alarm sound (protected custom audio blob URL if registered)
  useEffect(() => {
    let cancelled = false;
    const soundId = serverDevice?.alarmSoundId ?? localPrefs.alarmSoundId;
    const customFile = serverDevice?.customAlarmFile ?? null;

    if (device.registered && soundId === 'custom' && customFile) {
      void fetchProtectedBlobUrl(`/api/uploads/${customFile}`)
        .then((blobUrl) => {
          if (cancelled) {
            URL.revokeObjectURL(blobUrl);
            return;
          }
          if (alarmBlobUrlRef.current) URL.revokeObjectURL(alarmBlobUrlRef.current);
          alarmBlobUrlRef.current = blobUrl;
          configureAlarmSound('custom', blobUrl);
        })
        .catch(() => {
          if (!cancelled) configureAlarmSound('plankton', null);
        });
    } else {
      if (alarmBlobUrlRef.current) {
        URL.revokeObjectURL(alarmBlobUrlRef.current);
        alarmBlobUrlRef.current = null;
      }
      configureAlarmSound(soundId === 'custom' ? 'plankton' : soundId, null);
    }

    return () => {
      cancelled = true;
    };
  }, [device.registered, serverDevice?.alarmSoundId, serverDevice?.customAlarmFile, localPrefs.alarmSoundId]);

  useEffect(() => {
    return () => {
      if (alarmBlobUrlRef.current) {
        URL.revokeObjectURL(alarmBlobUrlRef.current);
        alarmBlobUrlRef.current = null;
      }
    };
  }, []);

  // Unlock audio on first pointer interaction
  useEffect(() => {
    const handler = () => unlockAudio();
    window.addEventListener('pointerdown', handler, { once: true });
    return () => window.removeEventListener('pointerdown', handler);
  }, []);

  // Online / offline listeners
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Parse URL query parameters (?invite=<code> preview + PWA shortcuts)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const inviteCode = params.get('invite');
    const page = params.get('page');
    const action = params.get('action');

    if (page === 'todo') {
      setActivePage('todo');
      if (action === 'new') setTodoNewSignal((n) => n + 1);
    } else if (page === 'timer') {
      setActivePage('timer');
      if (action === 'start') setTimerRunning(true);
    } else if (page === 'wallet') {
      setActivePage('wallet');
      if (action === 'new') setWalletNewSignal((n) => n + 1);
    } else if (page === 'shared_money') {
      setActivePage('shared_money');
    } else if (page === 'chat') {
      setActivePage('chat');
    }

    if (inviteCode && inviteCode.trim()) {
      const code = inviteCode.trim();
      void apiRequest<{ preview: CollabInvitePreview }>('/api/collab/invite-preview', {
        method: 'POST',
        body: JSON.stringify({ code }),
      })
        .then((res) => {
          setInvitePreview(res.preview);
        })
        .catch((err) => {
          setInviteNotice({
            type: 'err',
            text:
              err instanceof Error
                ? err.message
                : 'Kode undangan tidak valid, sudah dipakai, atau kedaluwarsa.',
          });
        });
    }

    if (inviteCode || page || action || params.get('new')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  const refreshNotifications = useCallback(async () => {
    try {
      const res = await apiRequest<{ unreadCount: number; notifications: AppNotification[] }>(
        '/api/notifications',
      );
      setNotifications(res.notifications);
      setUnreadCount(res.unreadCount);
    } catch {
      // Ignore transient poll error
    }
  }, []);

  const refreshCollabData = useCallback(async () => {
    const [collabRes, moneyRes, notifRes] = await Promise.all([
      apiRequest<{ tasks: CollabTask[]; invites: CollabInvite[] }>('/api/collab/tasks'),
      apiRequest<SharedMoneySummary>('/api/collab/shared-money/summary'),
      apiRequest<{ unreadCount: number; notifications: AppNotification[] }>('/api/notifications'),
    ]);
    setCollabTasks(collabRes.tasks);
    setCollabInvites(collabRes.invites);
    setSharedMoney(moneyRes);
    setNotifications(notifRes.notifications);
    setUnreadCount(notifRes.unreadCount);
  }, []);

  // Only contact the server on boot if this device was ALREADY registered for collab
  useEffect(() => {
    if (!device.registered) return;
    let active = true;
    (async () => {
      try {
        const res = await apiRequest<{ device: UserProfile }>('/api/device/me');
        if (!active) return;
        setServerDevice(res.device);
        if (!device.displayName && res.device.displayName) {
          setDevice((prev) => ({ ...prev, displayName: res.device.displayName }));
        }
        await refreshCollabData();
      } catch (err) {
        if (err instanceof ApiError && (err.status === 401 || err.status === 403 || err.status === 404)) {
          // Server record no longer exists — mark unregistered locally without wiping personal notes
          setServerDevice(null);
          setDevice((prev) => ({ ...prev, registered: false }));
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [device.registered, device.token, refreshCollabData]);

  // Poll notifications every 20s only while device is registered for collab
  useEffect(() => {
    if (!device.registered || !serverDevice) return;
    const id = window.setInterval(() => {
      void refreshNotifications();
    }, 20_000);
    const onFocus = () => void refreshNotifications();
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('focus', onFocus);
    };
  }, [device.registered, serverDevice?.id, refreshNotifications]);

  // Soundscape sync
  useEffect(() => {
    if (timerRunning && timerMode === 'focus' && soundscapeMode !== 'silent') {
      applySoundscapeMode(soundscapeMode, localPrefs.soundscapeVol);
    } else {
      stopSoundscape();
    }
    return () => stopSoundscape();
  }, [timerRunning, timerMode, soundscapeMode, localPrefs.soundscapeVol]);

  // Lazy device registration helper
  const registerDeviceWithServer = useCallback(
    async (displayName: string): Promise<UserProfile> => {
      const res = await apiRequest<{
        device: UserProfile;
        publicId: string;
        token: string;
      }>('/api/device/register', {
        method: 'POST',
        body: JSON.stringify({
          publicId: device.publicId,
          token: device.token,
          displayName,
        }),
      });
      const updatedIdentity: DeviceIdentity = {
        publicId: res.publicId,
        token: res.token,
        displayName: res.device.displayName,
        registered: true,
      };
      saveDeviceIdentity(updatedIdentity);
      setDevice(updatedIdentity);
      setServerDevice(res.device);
      return res.device;
    },
    [device.publicId, device.token],
  );

  const executeCreateCollabTask = useCallback(
    async (payload: PendingCollabAction['payload']) => {
      const res = await apiRequest<{ task: CollabTask }>('/api/collab/tasks', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      await refreshCollabData();
      setActivePage('todo');
      setSelectedCollabId(res.task.id);
      setSelectedCollabTab('members');
      setInviteNotice({
        type: 'ok',
        text: `Task Collab "${res.task.title}" dibuat. Buat kode undangan di tab Anggota.`,
      });
    },
    [refreshCollabData],
  );

  const executeAcceptInvite = useCallback(
    async (code: string) => {
      const res = await apiRequest<{ task: CollabTask }>('/api/collab/join-by-link', {
        method: 'POST',
        body: JSON.stringify({ code, accept: true }),
      });
      await refreshCollabData();
      setInvitePreview(null);
      setActivePage('todo');
      setSelectedCollabId(res.task.id);
      setSelectedCollabTab('subtasks');
      setInviteNotice({
        type: 'ok',
        text: `Berhasil bergabung ke Task Collab "${res.task.title}".`,
      });
    },
    [refreshCollabData],
  );

  const handleRequestCreateCollab = async (
    payload: PendingCollabAction['payload'],
  ): Promise<boolean> => {
    if (!device.registered || !serverDevice) {
      setRegisterError(null);
      setQueuedCollabAction({ kind: 'create_task', payload });
      return true; // Close task form modal while showing compact DisplayNameDialog
    }
    await executeCreateCollabTask(payload);
    return true;
  };

  const handleAcceptInvitePreview = async () => {
    if (!invitePreview) return;
    if (!device.registered || !serverDevice) {
      setRegisterError(null);
      setQueuedCollabAction({ kind: 'accept_invite', code: invitePreview.code });
      return;
    }
    setInviteActionBusy(true);
    try {
      await executeAcceptInvite(invitePreview.code);
    } catch (err) {
      setInviteNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal bergabung ke Task Collab.',
      });
      setInvitePreview(null);
    } finally {
      setInviteActionBusy(false);
    }
  };

  const handleDeclineInvitePreview = () => {
    if (invitePreview) {
      void apiRequest('/api/collab/join-by-link', {
        method: 'POST',
        body: JSON.stringify({ code: invitePreview.code, accept: false }),
      }).catch(() => {});
    }
    setInvitePreview(null);
  };

  const handleSubmitDisplayNameDialog = async (displayName: string) => {
    if (!queuedCollabAction) return;
    setRegisteringDevice(true);
    setRegisterError(null);
    try {
      await registerDeviceWithServer(displayName);
      const action = queuedCollabAction;
      setQueuedCollabAction(null);
      if (action.kind === 'create_task') {
        await executeCreateCollabTask(action.payload);
      } else {
        await executeAcceptInvite(action.code);
      }
    } catch (err) {
      setRegisterError(
        err instanceof Error ? err.message : 'Gagal mengaktifkan kolaborasi. Coba lagi.',
      );
    } finally {
      setRegisteringDevice(false);
    }
  };

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? sessions[0] ?? null,
    [sessions, activeSessionId],
  );

  const appendMessageLocal = useCallback(
    (sessionId: string, msg: ChatMessage, titleOverride?: string) => {
      setSessions((prev) =>
        prev.map((s) => {
          if (s.id !== sessionId) return s;
          const exists = s.messages.some((m) => m.id === msg.id);
          const nextMessages = exists
            ? s.messages.map((m) => (m.id === msg.id ? msg : m))
            : [...s.messages, msg];
          return {
            ...s,
            title: titleOverride ?? s.title,
            messages: nextMessages,
            updatedAt: Math.max(s.updatedAt, msg.timestamp),
          };
        }),
      );
    },
    [],
  );

  const fireAlarmAlert = useCallback(
    (alert: ActiveAlert, overrideId?: AlarmSoundId, overrideUrl?: string | null) => {
      setActiveAlert(alert);
      playDingSound(1, overrideId, overrideUrl);
      triggerBrowserNotification(alert.title, alert.message);
    },
    [],
  );

  // Local Personal Task CRUD (synced with WalletEntry single source of truth)
  const handleCreatePersonalTask = useCallback(
    (input: {
      title: string;
      description: string;
      priority: TaskPriority;
      deadlineMs: number | null;
      reminders: TaskReminder[];
      financeType: ExpenseType | null;
      financeAmount: number | null;
      source: 'form' | 'chat';
    }) => {
      const now = Date.now();
      const taskId = makeId('task');
      const task: PersonalTask = {
        id: taskId,
        title: input.title,
        description: input.description,
        priority: input.priority,
        deadlineMs: input.deadlineMs,
        completed: false,
        financeType: input.financeType,
        financeAmount: input.financeAmount,
        reminders: input.reminders,
        triggeredIds: [],
        source: input.source,
        createdAt: now,
        updatedAt: now,
      };
      setPersonalTasks((prev) => [task, ...prev]);

      if (input.financeType && input.financeAmount && input.financeAmount > 0) {
        const entry: WalletEntry = {
          id: makeId('wal'),
          type: input.financeType,
          amount: input.financeAmount,
          note: input.title,
          source: 'task',
          linkedTaskId: taskId,
          createdAt: now,
        };
        setWalletEntries((prev) => [entry, ...prev]);
      }
      return task;
    },
    [],
  );

  const handleUpdatePersonalTask = useCallback(
    (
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
    ) => {
      const now = Date.now();
      let updatedTask: PersonalTask | null = null;
      setPersonalTasks((prev) =>
        prev.map((t) => {
          if (t.id !== id) return t;
          updatedTask = { ...t, ...patch, updatedAt: now };
          return updatedTask;
        }),
      );

      if (
        patch.financeType !== undefined ||
        patch.financeAmount !== undefined ||
        patch.title !== undefined
      ) {
        setWalletEntries((prev) => {
          const existing = prev.find((w) => w.linkedTaskId === id);
          const nextType = patch.financeType !== undefined ? patch.financeType : updatedTask?.financeType ?? null;
          const nextAmt = patch.financeAmount !== undefined ? patch.financeAmount : updatedTask?.financeAmount ?? null;
          const nextTitle = patch.title !== undefined ? patch.title : updatedTask?.title ?? 'Task';

          if (!nextType || !nextAmt || nextAmt <= 0) {
            return existing ? prev.filter((w) => w.linkedTaskId !== id) : prev;
          }
          if (existing) {
            return prev.map((w) =>
              w.linkedTaskId === id ? { ...w, type: nextType, amount: nextAmt, note: nextTitle } : w,
            );
          }
          return [
            {
              id: makeId('wal'),
              type: nextType,
              amount: nextAmt,
              note: nextTitle,
              source: 'task',
              linkedTaskId: id,
              createdAt: now,
            },
            ...prev,
          ];
        });
      }
    },
    [],
  );

  const handleDeletePersonalTask = useCallback((id: string) => {
    setPersonalTasks((prev) => prev.filter((t) => t.id !== id));
    setWalletEntries((prev) => prev.filter((w) => w.linkedTaskId !== id));
  }, []);

  const handleAddNote = useCallback((content: string) => {
    const now = Date.now();
    setNotes((prev) => [{ id: makeId('note'), content, pinned: false, createdAt: now, updatedAt: now }, ...prev]);
  }, []);

  const handleTogglePinNote = useCallback((id: string) => {
    setNotes((prev) =>
      prev
        .map((n) => (n.id === id ? { ...n, pinned: !n.pinned, updatedAt: Date.now() } : n))
        .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt),
    );
  }, []);

  const handleDeleteNote = useCallback((id: string) => {
    setNotes((prev) => prev.filter((n) => n.id !== id));
  }, []);

  // 1-second live clock + local/collab reminders + focus timer ticker
  useEffect(() => {
    const interval = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);

      for (const task of personalTasks) {
        if (task.completed) continue;
        for (const rem of task.reminders) {
          const key = `p_${task.id}_${rem.id}`;
          if (
            rem.fireAt <= now &&
            now - rem.fireAt < 5 * 60_000 &&
            !task.triggeredIds.includes(rem.id) &&
            !triggeredInMemoryRef.current.has(key)
          ) {
            triggeredInMemoryRef.current.add(key);
            const nextTriggered = [...task.triggeredIds, rem.id];
            setPersonalTasks((prev) =>
              prev.map((t) => (t.id === task.id ? { ...t, triggeredIds: nextTriggered } : t)),
            );

            fireAlarmAlert({
              id: key,
              taskId: task.id,
              title: task.title,
              timeLabel: formatShortTime(rem.fireAt),
              message: `Waktunya mengerjakan "${task.title}".`,
              kind: 'task',
            });

            if (activeSessionId) {
              appendMessageLocal(activeSessionId, {
                id: `msg_rem_${Date.now()}`,
                role: 'assistant',
                text: `Pengingat tiba: **${task.title}** (${formatShortTime(rem.fireAt)}).`,
                timestamp: now,
                kind: 'reminder_triggered',
                meta: { title: task.title, subtitle: 'To-Do List', targetTab: 'todo' },
              });
            }
          }
        }
      }

      for (const cTask of collabTasks) {
        for (const rem of cTask.reminders) {
          const key = `c_${cTask.id}_${rem.id}`;
          if (
            rem.fireAt <= now &&
            now - rem.fireAt < 5 * 60_000 &&
            !triggeredInMemoryRef.current.has(key)
          ) {
            triggeredInMemoryRef.current.add(key);
            fireAlarmAlert({
              id: key,
              title: `[Collab] ${cTask.title}`,
              timeLabel: formatShortTime(rem.fireAt),
              message: `Pengingat untuk task kolaborasi "${cTask.title}".`,
              kind: 'test',
            });
          }
        }
      }

      if (timerRunning) {
        setTimerRemainingSec((prev) => {
          if (prev <= 1) {
            setTimerRunning(false);
            const mins = Math.round(timerTotalSec / 60);
            if (timerMode === 'focus') {
              const todayStr = toLocalDateStr(new Date(now));
              setLocalPrefs((cur) => ({
                ...cur,
                focusDate: todayStr,
                focusSessions: cur.focusDate === todayStr ? cur.focusSessions + 1 : 1,
                focusMinutes: cur.focusDate === todayStr ? cur.focusMinutes + mins : mins,
              }));
            }
            fireAlarmAlert({
              id: `timer_${now}`,
              title: timerMode === 'focus' ? 'Sesi Fokus Selesai' : 'Waktu Istirahat Selesai',
              timeLabel: formatShortTime(now),
              message:
                timerMode === 'focus'
                  ? `Keren! Kamu menyelesaikan sesi fokus ${mins} menit. Waktunya rehat sebentar.`
                  : 'Istirahat selesai. Siap lanjut fokus lagi?',
              kind: 'timer',
            });
            return timerTotalSec;
          }
          return prev - 1;
        });
      }
    }, 1000);

    return () => window.clearInterval(interval);
  }, [
    personalTasks,
    collabTasks,
    timerRunning,
    timerTotalSec,
    timerMode,
    activeSessionId,
    fireAlarmAlert,
    appendMessageLocal,
  ]);

  const handleSelectTheme = async (nextTheme: ThemeId) => {
    setTheme(nextTheme);
    if (device.registered) {
      setServerDevice((prev) => (prev ? { ...prev, theme: nextTheme } : prev));
      await apiRequest('/api/device/me', {
        method: 'PATCH',
        body: JSON.stringify({ theme: nextTheme }),
      }).catch(() => {});
    }
  };

  const handleUpdateDisplayName = async (displayName: string) => {
    setDevice((prev) => ({ ...prev, displayName }));
    if (device.registered) {
      const res = await apiRequest<{ device: UserProfile }>('/api/device/me', {
        method: 'PATCH',
        body: JSON.stringify({ displayName }),
      });
      setServerDevice(res.device);
    }
  };

  const handleExportBackup = (): UnifiedBackupFile => ({
    version: 2,
    type: 'sipencatat_backup',
    exportedAt: Date.now(),
    device: {
      publicId: device.publicId,
      token: device.token,
      displayName: device.displayName,
      registered: device.registered,
    },
    tasks: personalTasks,
    notes,
    walletEntries,
    chatSessions: sessions,
    theme,
    alarmSoundId: serverDevice?.alarmSoundId ?? localPrefs.alarmSoundId,
    soundscapeVol: localPrefs.soundscapeVol,
  });

  const handleImportBackup = (data: UnifiedBackupFile, verifiedServer: UserProfile | null) => {
    chatAbortRef.current?.abort();
    setIsReplying(false);
    setTypingStatusLabel(null);
    setSelectedCollabId(null);

    const nextIdentity: DeviceIdentity = {
      publicId: data.device.publicId,
      token: data.device.token,
      displayName: verifiedServer?.displayName || data.device.displayName,
      registered: Boolean(verifiedServer),
    };
    saveDeviceIdentity(nextIdentity);
    setDevice(nextIdentity);
    setServerDevice(verifiedServer);

    setPersonalTasks(data.tasks);
    setNotes(data.notes);
    setWalletEntries(data.walletEntries);
    if (data.chatSessions.length > 0) {
      setSessions(data.chatSessions);
      setActiveSessionId(data.chatSessions[0].id);
    }
    if (data.theme && isValidThemeId(data.theme)) {
      setTheme(data.theme);
    }
    if (data.alarmSoundId || typeof data.soundscapeVol === 'number') {
      setLocalPrefs((prev) => ({
        ...prev,
        alarmSoundId: data.alarmSoundId ?? prev.alarmSoundId,
        soundscapeVol: data.soundscapeVol ?? prev.soundscapeVol,
      }));
    }
    if (verifiedServer) {
      void refreshCollabData().catch(() => {});
    } else {
      setCollabTasks([]);
      setCollabInvites([]);
      setSharedMoney(EMPTY_SHARED_MONEY);
      setNotifications([]);
      setUnreadCount(0);
    }
  };

  const handleResetAllData = async () => {
    chatAbortRef.current?.abort();
    setIsReplying(false);
    setTypingStatusLabel(null);
    stopNotificationSound();
    stopSoundscape();
    if (device.registered) {
      await apiRequest('/api/device/me', { method: 'DELETE' }).catch(() => {});
    }
    clearStoredProfileAuth();
    clearAllLocalData();
    const freshDevice = ensureDeviceIdentity();
    setDevice(freshDevice);
    setServerDevice(null);
    const fresh = createEmptySession();
    setSessions([fresh]);
    setActiveSessionId(fresh.id);
    setPersonalTasks([]);
    setNotes([]);
    setWalletEntries([]);
    setCollabTasks([]);
    setCollabInvites([]);
    setSharedMoney(EMPTY_SHARED_MONEY);
    setNotifications([]);
    setUnreadCount(0);
    setSelectedCollabId(null);
    setShowSettings(false);
    setActivePage('chat');
  };

  const handleNewChat = () => {
    chatAbortRef.current?.abort();
    chatAbortRef.current = null;
    setIsReplying(false);
    setTypingStatusLabel(null);
    setActivePage('chat');
    const existingEmpty = sessions.find((s) => s.messages.length === 0);
    if (existingEmpty) {
      setActiveSessionId(existingEmpty.id);
      return;
    }
    const fresh = createEmptySession();
    setSessions((prev) => [fresh, ...prev]);
    setActiveSessionId(fresh.id);
  };

  const handleRenameSession = (id: string, newTitle: string) => {
    setSessions((prev) => prev.map((s) => (s.id === id ? { ...s, title: newTitle } : s)));
  };

  const handleTogglePinSession = (id: string) => {
    setSessions((prev) => prev.map((s) => (s.id === id ? { ...s, pinned: !s.pinned } : s)));
  };

  const handleDeleteSession = (id: string) => {
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== id);
      if (next.length === 0) {
        const fresh = createEmptySession();
        setActiveSessionId(fresh.id);
        return [fresh];
      }
      if (activeSessionId === id) {
        setActiveSessionId(next[0].id);
      }
      return next;
    });
  };

  const handleSendMessage = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || isReplying || !isOnline || rateLimitRemainingSec > 0) return;

    let session = activeSession;
    if (!session) {
      session = createEmptySession();
      setSessions([session]);
      setActiveSessionId(session.id);
    }
    const sid = session.id;
    const now = Date.now();
    if (session.lockedUntilMs && session.lockedUntilMs > now) return;

    // 1. Layer-1 Safety Filter
    const safety = checkUserInput(text);
    if (safety.status === 'self_harm') {
      const newTitle = session.messages.length === 0 ? deriveSessionTitle(text) : undefined;
      appendMessageLocal(sid, { id: `msg_u_${now}`, role: 'user', text, timestamp: now }, newTitle);
      appendMessageLocal(sid, {
        id: `msg_sh_${now + 1}`,
        role: 'assistant',
        text: SELF_HARM_SUPPORT_MESSAGE,
        timestamp: now + 1,
        kind: 'self_harm_support',
      });
      return;
    }

    if (safety.status === 'blocked') {
      const nextCount = (session.violationCount ?? 0) + 1;
      const lockedUntilMs = nextCount >= 3 ? now + LOCKOUT_MS : null;
      setSessions((prev) =>
        prev.map((s) => (s.id === sid ? { ...s, violationCount: nextCount, lockedUntilMs } : s)),
      );
      appendMessageLocal(sid, {
        id: `msg_warn_${now}`,
        role: 'assistant',
        text: getWarningMessageForStrike(Math.min(3, nextCount)),
        timestamp: now,
        kind: 'safety_warning',
        meta: { strike: Math.min(3, nextCount) },
      });
      return;
    }

    const userMsg: ChatMessage = { id: `msg_u_${now}`, role: 'user', text, timestamp: now };
    const derivedTitle = session.messages.length === 0 ? deriveSessionTitle(text) : undefined;
    appendMessageLocal(sid, userMsg, derivedTitle);

    // 2. Local NLP Fast Commands (works offline/locally without touching server)
    const nlp = processLocalNLP(text, personalTasks, walletEntries, new Date(now));
    if (nlp.intent !== 'chat') {
      let replyText = nlp.reply;
      let kind: ChatMessage['kind'];
      let meta: ChatMessage['meta'];

      try {
        if (nlp.intent === 'test_alarm') {
          fireAlarmAlert({
            id: `test_${now}`,
            title: 'Simulasi Alarm',
            timeLabel: formatShortTime(now),
            message: 'Suara dan notifikasi Si Pencatat berfungsi dengan baik.',
            kind: 'test',
          });
        } else if (nlp.intent === 'timer_control') {
          kind = 'timer_action';
          meta = { title: 'Timer Fokus', subtitle: 'Kontrol otomatis dari obrolan', targetTab: 'timer' };
          if (nlp.action === 'pause') {
            setTimerRunning(false);
          } else if (nlp.action === 'reset') {
            setTimerRunning(false);
            setTimerRemainingSec(timerTotalSec);
          } else {
            const nextMode = nlp.mode ?? 'focus';
            const secs = (nlp.durationMinutes ?? 25) * 60;
            setTimerMode(nextMode);
            setTimerTotalSec(secs);
            setTimerRemainingSec(secs);
            setTimerRunning(true);
          }
        } else if (nlp.intent === 'add_task') {
          const created = handleCreatePersonalTask({
            title: nlp.task.title,
            description: '',
            priority: 'medium',
            deadlineMs: nlp.task.deadlineMs,
            reminders: nlp.task.reminders,
            financeType: null,
            financeAmount: null,
            source: 'chat',
          });
          kind = 'task_added';
          meta = {
            title: created.title,
            subtitle: `${nlp.task.dateStr} · ${nlp.task.timeStr}`,
            targetTab: 'todo',
          };
        } else if (nlp.intent === 'add_wallet') {
          const entry: WalletEntry = {
            id: makeId('wal'),
            type: nlp.entry.type,
            amount: nlp.entry.amount,
            note: nlp.entry.note,
            source: 'chat',
            createdAt: now,
          };
          setWalletEntries((prev) => [entry, ...prev]);
          kind = 'expense_added';
          meta = {
            title: entry.note,
            subtitle: entry.type === 'income' ? 'Pemasukan tercatat' : 'Pengeluaran tercatat',
            targetTab: 'wallet',
          };
        } else if (nlp.intent === 'add_wallet_batch') {
          const created: WalletEntry[] = nlp.entries.map((e, i) => ({
            id: `${makeId('wal')}_${i}`,
            type: e.type,
            amount: e.amount,
            note: e.note,
            source: 'chat',
            createdAt: now + i,
          }));
          setWalletEntries((prev) => [...created.reverse(), ...prev]);
          kind = 'expense_added';
          meta = {
            title: `${created.length} Transaksi Dicatat`,
            subtitle: 'Tersimpan di Uang Saku',
            targetTab: 'wallet',
          };
        } else if (nlp.intent === 'delete_last_task') {
          const lastChatTask = personalTasks.find((t) => t.source === 'chat') ?? personalTasks[0];
          if (lastChatTask) {
            handleDeletePersonalTask(lastChatTask.id);
            replyText = `Task "${lastChatTask.title}" sudah dihapus dari To-Do List.`;
            kind = 'task_deleted';
          } else {
            replyText = 'Belum ada task yang bisa dihapus saat ini.';
          }
        } else if (nlp.intent === 'query_tasks') {
          meta = { title: 'Lihat To-Do List', targetTab: 'todo' };
        } else if (nlp.intent === 'query_wallet') {
          meta = { title: 'Lihat Uang Saku', targetTab: 'wallet' };
        }
      } catch (err) {
        replyText = err instanceof Error ? err.message : 'Gagal menjalankan perintah.';
        kind = 'chat_error';
      }

      appendMessageLocal(sid, {
        id: `msg_a_${Date.now()}`,
        role: 'assistant',
        text: replyText,
        timestamp: Date.now(),
        kind,
        meta,
      });
      return;
    }

    // 3. Streaming AI Chat (works immediately without registration; rate-limited per token & IP)
    const userGreeted = hasGreetingInMessage(text);
    const historySlice = [...session.messages, userMsg]
      .filter((m) => m.kind !== 'safety_warning' && m.kind !== 'chat_error')
      .slice(-12)
      .map((m) => ({ role: m.role, text: m.text }));

    const controller = new AbortController();
    chatAbortRef.current?.abort();
    chatAbortRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort('timeout'), CHAT_TIMEOUT_MS);

    const streamMsgId = `msg_ai_${Date.now()}`;
    let accumulated = '';
    let receivedFirstChunk = false;

    setIsReplying(true);
    setTypingStatusLabel('Si Pencatat sedang mengetik...');

    try {
      const headers = getAuthHeaders({
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      });
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          message: text,
          history: historySlice,
          context: {
            activeTaskCount: personalTasks.filter((t) => !t.completed).length,
            walletBalance: walletEntries.reduce(
              (acc, cur) => (cur.type === 'income' ? acc + cur.amount : acc - cur.amount),
              0,
            ),
          },
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errBody = (await response.json().catch(() => ({}))) as {
          error?: string;
          message?: string;
          retryAfterSec?: number;
        };
        if (response.status === 429) {
          const waitSec = Math.max(1, Number(errBody.retryAfterSec) || 60);
          setRateLimitRemainingSec(waitSec);
          throw new Error(
            errBody.message ||
              errBody.error ||
              `Batas pesan AI tercapai. Coba lagi dalam ${waitSec} detik.`,
          );
        }
        throw new Error(errBody.message || errBody.error || `Gagal menghubungi AI (${response.status}).`);
      }

      const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
      if (contentType.includes('text/event-stream') && response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          let sepIdx = buffer.indexOf('\n\n');
          while (sepIdx !== -1) {
            const rawBlock = buffer.slice(0, sepIdx);
            buffer = buffer.slice(sepIdx + 2);

            let eventType = 'message';
            const dataLines: string[] = [];
            for (const line of rawBlock.split('\n')) {
              if (line.startsWith('event:')) eventType = line.slice(6).trim();
              else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
            }
            const dataStr = dataLines.join('\n');
            if (dataStr) {
              try {
                const payload = JSON.parse(dataStr) as Record<string, unknown>;
                if (eventType === 'chunk' && typeof payload.text === 'string') {
                  accumulated += payload.text;
                  if (!receivedFirstChunk) {
                    receivedFirstChunk = true;
                    setTypingStatusLabel('');
                  }
                  const display = userGreeted ? accumulated : stripLeadingGreeting(accumulated);
                  appendMessageLocal(sid, {
                    id: streamMsgId,
                    role: 'assistant',
                    text: display,
                    timestamp: Date.now(),
                  });
                } else if (eventType === 'replace' && typeof payload.text === 'string') {
                  accumulated = payload.text;
                  appendMessageLocal(sid, {
                    id: streamMsgId,
                    role: 'assistant',
                    text: payload.text,
                    timestamp: Date.now(),
                  });
                } else if (eventType === 'error') {
                  throw new Error(
                    typeof payload.message === 'string'
                      ? payload.message
                      : 'Terjadi gangguan saat memproses jawaban.',
                  );
                }
              } catch (innerErr) {
                if (eventType === 'error') throw innerErr;
              }
            }
            sepIdx = buffer.indexOf('\n\n');
          }
        }
      } else {
        const json = (await response.json()) as { reply?: string };
        accumulated = json.reply ?? '';
      }

      if (!accumulated.trim()) {
        throw new Error('Respons AI kosong. Coba kirim ulang pesanmu.');
      }

      const safe = filterAssistantOutput(accumulated);
      const finalText = userGreeted ? safe.text : stripLeadingGreeting(safe.text);
      appendMessageLocal(sid, {
        id: streamMsgId,
        role: 'assistant',
        text: finalText || safe.text,
        timestamp: Date.now(),
      });
    } catch (err) {
      if (controller.signal.aborted && controller.signal.reason !== 'timeout') return;
      const isTimeout = controller.signal.reason === 'timeout';
      appendMessageLocal(sid, {
        id: `msg_err_${Date.now()}`,
        role: 'assistant',
        text: isTimeout
          ? 'Koneksi lambat atau terputus. Coba kirim lagi.'
          : err instanceof Error
            ? err.message
            : 'Gagal mendapatkan jawaban. Coba lagi.',
        timestamp: Date.now(),
        kind: 'chat_error',
        meta: {
          title: isTimeout ? 'Batas Waktu Habis' : 'Gagal Memproses Pesan',
          retryText: text,
        },
      });
    } finally {
      window.clearTimeout(timeoutId);
      if (chatAbortRef.current === controller) {
        chatAbortRef.current = null;
      }
      setIsReplying(false);
      setTypingStatusLabel(null);
    }
  };

  const handleRespondInvite = async (taskId: string, accept: boolean) => {
    try {
      await apiRequest(`/api/collab/tasks/${taskId}/respond`, {
        method: 'POST',
        body: JSON.stringify({ accept }),
      });
      await refreshCollabData();
      if (accept) {
        setActivePage('todo');
        setSelectedCollabId(taskId);
        setSelectedCollabTab('subtasks');
      }
    } catch {
      // Ignore
    }
  };

  const handleWalletAdd = (data: { type: ExpenseType; amount: number; note: string }) => {
    setWalletEntries((prev) => [
      { id: makeId('wal'), type: data.type, amount: data.amount, note: data.note, source: 'form', createdAt: Date.now() },
      ...prev,
    ]);
  };

  const handleWalletUpdate = (
    id: string,
    data: { type: ExpenseType; amount: number; note: string },
  ) => {
    const target = walletEntries.find((w) => w.id === id);
    setWalletEntries((prev) =>
      prev.map((w) => (w.id === id ? { ...w, type: data.type, amount: data.amount, note: data.note } : w)),
    );
    if (target?.linkedTaskId) {
      setPersonalTasks((prev) =>
        prev.map((t) =>
          t.id === target.linkedTaskId
            ? { ...t, title: data.note, financeType: data.type, financeAmount: data.amount, updatedAt: Date.now() }
            : t,
        ),
      );
    }
  };

  const handleWalletDelete = (id: string) => {
    const target = walletEntries.find((w) => w.id === id);
    setWalletEntries((prev) => prev.filter((w) => w.id !== id));
    if (target?.linkedTaskId) {
      setPersonalTasks((prev) =>
        prev.map((t) =>
          t.id === target.linkedTaskId
            ? { ...t, financeType: null, financeAmount: null, updatedAt: Date.now() }
            : t,
        ),
      );
    }
  };

  const activeTaskCount = personalTasks.filter((t) => !t.completed).length + collabTasks.length;
  const lockedRemainingSec =
    activeSession?.lockedUntilMs && activeSession.lockedUntilMs > nowMs
      ? Math.ceil((activeSession.lockedUntilMs - nowMs) / 1000)
      : 0;
  const todayStr = toLocalDateStr(new Date(nowMs));

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <Sidebar
        activePage={activePage}
        activeSessionId={activeSession?.id ?? ''}
        sessions={sessions}
        activeTaskCount={activeTaskCount}
        pendingInviteCount={collabInvites.length}
        timerRunning={timerRunning}
        timerRemainingSec={timerRemainingSec}
        collapsed={sidebarCollapsed}
        mobileOpen={mobileSidebarOpen}
        theme={theme}
        nowMs={nowMs}
        onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onSelectPage={(page) => {
          setActivePage(page);
          if (page !== 'todo') setSelectedCollabId(null);
        }}
        onNewChat={handleNewChat}
        onSelectSession={(id) => {
          setActiveSessionId(id);
          setActivePage('chat');
        }}
        onRenameSession={handleRenameSession}
        onTogglePinSession={handleTogglePinSession}
        onDeleteSession={handleDeleteSession}
        onSelectTheme={(t) => void handleSelectTheme(t)}
        onOpenSettings={() => setShowSettings(true)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-header)] px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Buka menu"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] lg:hidden"
            >
              <Menu className="h-5 w-5" strokeWidth={1.75} />
            </button>
            <span className="truncate text-base font-bold tracking-tight text-[var(--text-primary)]">
              {PAGE_TITLES[activePage]}
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <NotificationBell
              notifications={notifications}
              unreadCount={unreadCount}
              onMarkRead={(id) => {
                setNotifications((prev) =>
                  prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)),
                );
                setUnreadCount((c) => Math.max(0, c - 1));
                if (device.registered) {
                  void apiRequest(`/api/notifications/${id}/read`, { method: 'POST' }).catch(() => {});
                }
              }}
              onMarkAllRead={() => {
                setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
                setUnreadCount(0);
                if (device.registered) {
                  void apiRequest('/api/notifications/read-all', { method: 'POST' }).catch(() => {});
                }
              }}
              onOpenTask={(taskId) => {
                setActivePage('todo');
                setSelectedCollabId(taskId);
                setSelectedCollabTab('subtasks');
                if (device.registered) void refreshCollabData();
              }}
              onRespondInvite={(taskId, accept) => void handleRespondInvite(taskId, accept)}
            />

            <time className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs font-semibold text-[var(--text-primary)] tabular-nums sm:text-sm">
              {formatClock(new Date(nowMs))}
            </time>
          </div>
        </header>

        {inviteNotice && (
          <div
            role="status"
            className={`flex items-center justify-between gap-3 border-b px-4 py-2.5 text-xs font-medium sm:px-6 ${
              inviteNotice.type === 'ok'
                ? 'border-[var(--status-success)]/30 bg-[var(--status-success-bg)] text-[var(--status-success)]'
                : 'border-[var(--status-danger)]/30 bg-[var(--status-danger-bg)] text-[var(--status-danger)]'
            }`}
          >
            <span>{inviteNotice.text}</span>
            <button
              type="button"
              onClick={() => setInviteNotice(null)}
              aria-label="Tutup pemberitahuan"
              className="rounded-lg p-1 hover:opacity-75"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <main className="min-h-0 flex-1 overflow-hidden">
          {activePage === 'chat' ? (
            <ChatPane
              messages={activeSession?.messages ?? []}
              nowMs={nowMs}
              isOnline={isOnline}
              lockedRemainingSec={lockedRemainingSec}
              rateLimitRemainingSec={rateLimitRemainingSec}
              isReplying={isReplying}
              typingStatusLabel={typingStatusLabel}
              onSendMessage={(txt) => void handleSendMessage(txt)}
              onRetryMessage={(txt) => void handleSendMessage(txt)}
              onNavigateTab={(tab: PanelTab) => setActivePage(panelTabToAppPage(tab))}
            />
          ) : (
            <div className="pane-scroll h-full overflow-y-auto px-4 py-6 sm:px-8">
              {activePage === 'todo' && (
                <TodoPanel
                  currentUser={serverDevice}
                  personalTasks={personalTasks}
                  notes={notes}
                  collabTasks={collabTasks}
                  invites={collabInvites}
                  nowMs={nowMs}
                  autoOpenNewSignal={todoNewSignal}
                  selectedCollabId={selectedCollabId}
                  selectedCollabTab={selectedCollabTab}
                  onSelectCollab={(id, tab) => {
                    setSelectedCollabId(id);
                    if (tab) setSelectedCollabTab(tab);
                  }}
                  onRefreshAll={refreshCollabData}
                  onCollabUpdated={(updated) => {
                    setCollabTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
                    void apiRequest<SharedMoneySummary>('/api/collab/shared-money/summary')
                      .then(setSharedMoney)
                      .catch(() => {});
                  }}
                  onCollabRemoved={(removedId) => {
                    setCollabTasks((prev) => prev.filter((t) => t.id !== removedId));
                    void refreshCollabData();
                  }}
                  onRespondInvite={handleRespondInvite}
                  onCreatePersonalTask={handleCreatePersonalTask}
                  onUpdatePersonalTask={handleUpdatePersonalTask}
                  onDeletePersonalTask={handleDeletePersonalTask}
                  onAddNote={handleAddNote}
                  onTogglePinNote={handleTogglePinNote}
                  onDeleteNote={handleDeleteNote}
                  onRequestCreateCollab={handleRequestCreateCollab}
                  onOpenInvitePreview={(preview) => setInvitePreview(preview)}
                />
              )}

              {activePage === 'timer' && (
                <FocusTimerPanel
                  mode={timerMode}
                  totalSeconds={timerTotalSec}
                  remainingSeconds={timerRemainingSec}
                  isRunning={timerRunning}
                  completedSessions={localPrefs.focusDate === todayStr ? localPrefs.focusSessions : 0}
                  totalFocusMinutesToday={localPrefs.focusDate === todayStr ? localPrefs.focusMinutes : 0}
                  soundscapeMode={soundscapeMode}
                  soundscapeVolume={localPrefs.soundscapeVol}
                  onSelectMode={(mode) => {
                    setTimerRunning(false);
                    setTimerMode(mode);
                    setTimerTotalSec(TIMER_DURATIONS_SEC[mode]);
                    setTimerRemainingSec(TIMER_DURATIONS_SEC[mode]);
                  }}
                  onToggleRun={() => setTimerRunning((r) => !r)}
                  onReset={() => {
                    setTimerRunning(false);
                    setTimerRemainingSec(timerTotalSec);
                  }}
                  onSelectSoundscape={(m) => setSoundscapeModeState(m)}
                  onChangeSoundscapeVolume={(vol) => {
                    setLocalPrefs((prev) => ({ ...prev, soundscapeVol: vol }));
                    applySoundscapeVolume(vol);
                    if (device.registered) {
                      void apiRequest('/api/device/me', {
                        method: 'PATCH',
                        body: JSON.stringify({ soundscapeVol: vol }),
                      }).catch(() => {});
                    }
                  }}
                />
              )}

              {activePage === 'wallet' && (
                <WalletPanel
                  entries={walletEntries}
                  autoOpenFormSignal={walletNewSignal}
                  onAddEntry={handleWalletAdd}
                  onUpdateEntry={handleWalletUpdate}
                  onDeleteEntry={handleWalletDelete}
                />
              )}

              {activePage === 'shared_money' && (
                <SharedMoneyPanel
                  summary={sharedMoney}
                  onOpenCollabMoney={(taskId) => {
                    setActivePage('todo');
                    setSelectedCollabId(taskId);
                    setSelectedCollabTab('money');
                  }}
                />
              )}
            </div>
          )}
        </main>
      </div>

      {/* Invite Preview Card (Task title & creator name only before Terima/Tolak) */}
      {invitePreview && !queuedCollabAction && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget && !inviteActionBusy) handleDeclineInvitePreview();
          }}
        >
          <div className="animate-modal-pop w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft-bg)] text-[var(--accent-text)]">
                <Users className="h-5 w-5" strokeWidth={1.75} />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-base font-bold text-[var(--text-primary)]">
                  Undangan Task Collab
                </h2>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  Isi task baru terlihat setelah kamu menekan <strong>Terima</strong>.
                </p>
              </div>
            </div>

            <div className="mt-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
              <div className="text-[11px] text-[var(--text-muted)]">Nama Task</div>
              <div className="mt-0.5 text-sm font-bold text-[var(--text-primary)]">
                {invitePreview.taskTitle}
              </div>
              <div className="mt-2.5 text-[11px] text-[var(--text-muted)]">Pembuat</div>
              <div className="mt-0.5 text-xs font-semibold text-[var(--text-secondary)]">
                {invitePreview.creatorName}{' '}
                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                  ({invitePreview.creatorPublicId})
                </span>
              </div>
              <div className="mt-2 text-[11px] text-[var(--text-muted)]">
                Sisa kuota undangan: {invitePreview.remainingUses}/{invitePreview.maxUses}
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={inviteActionBusy}
                onClick={handleDeclineInvitePreview}
                className="h-10 rounded-xl border border-[var(--border-subtle)] px-4 text-sm font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              >
                Tolak
              </button>
              <button
                type="button"
                disabled={inviteActionBusy}
                onClick={() => void handleAcceptInvitePreview()}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--accent)] px-5 text-sm font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                {inviteActionBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>{inviteActionBusy ? 'Bergabung...' : 'Terima'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* One-time compact Display Name dialog for first collab action */}
      {queuedCollabAction && (
        <DisplayNameDialog
          title={
            queuedCollabAction.kind === 'create_task'
              ? 'Nama Tampilan untuk Kolaborasi'
              : 'Masukkan Nama Tampilan'
          }
          description={
            queuedCollabAction.kind === 'create_task'
              ? 'Supaya anggota tim bisa mengenalimu pada daftar anggota Task Collab.'
              : 'Supaya pembuat dan anggota lain bisa mengenalimu setelah bergabung.'
          }
          initialName={device.displayName}
          submitting={registeringDevice}
          error={registerError}
          onSubmit={(name) => void handleSubmitDisplayNameDialog(name)}
          onCancel={() => {
            setQueuedCollabAction(null);
            setRegisterError(null);
          }}
        />
      )}

      {/* Settings Modal */}
      {showSettings && (
        <SettingsModal
          device={device}
          serverDevice={serverDevice}
          theme={theme}
          alarmSoundId={serverDevice?.alarmSoundId ?? localPrefs.alarmSoundId}
          onSelectTheme={(t) => void handleSelectTheme(t)}
          onUpdateDisplayName={handleUpdateDisplayName}
          onChangeAlarmSound={(soundId, customAlarmFile, customAlarmName) => {
            setLocalPrefs((prev) => ({ ...prev, alarmSoundId: soundId }));
            setServerDevice((prev) =>
              prev
                ? {
                    ...prev,
                    alarmSoundId: soundId,
                    customAlarmFile: customAlarmFile !== undefined ? customAlarmFile : prev.customAlarmFile,
                    customAlarmName: customAlarmName !== undefined ? customAlarmName : prev.customAlarmName,
                  }
                : prev,
            );
          }}
          onExportBackup={handleExportBackup}
          onImportBackup={handleImportBackup}
          onTestAlert={(overrideId, overrideUrl) =>
            fireAlarmAlert(
              {
                id: `test_${Date.now()}`,
                title: 'Tes Alarm',
                timeLabel: formatShortTime(Date.now()),
                message: 'Pengaturan suara alarm berjalan normal.',
                kind: 'test',
              },
              overrideId,
              overrideUrl,
            )
          }
          onResetAllData={handleResetAllData}
          onClose={() => setShowSettings(false)}
        />
      )}

      {/* Alarm Modal */}
      {activeAlert && (
        <AlertModal
          alert={activeAlert}
          onDismiss={() => {
            stopNotificationSound();
            setActiveAlert(null);
          }}
          onSnooze={() => {
            stopNotificationSound();
            const alertTaskId = activeAlert.taskId;
            setActiveAlert(null);
            if (alertTaskId) {
              const target = personalTasks.find((t) => t.id === alertTaskId);
              if (target) {
                handleUpdatePersonalTask(alertTaskId, {
                  reminders: [
                    ...target.reminders,
                    { id: `snooze_${Date.now()}`, unit: 'minute', value: 0, fireAt: Date.now() + 5 * 60_000 },
                  ],
                });
              }
            }
          }}
          onReplaySound={() => playDingSound()}
          onCompleteTask={
            activeAlert.kind === 'task' && activeAlert.taskId
              ? () => {
                  const id = activeAlert.taskId!;
                  stopNotificationSound();
                  setActiveAlert(null);
                  handleUpdatePersonalTask(id, { completed: true });
                }
              : undefined
          }
        />
      )}
    </div>
  );
}

export default App;
