export type ExpenseType = 'income' | 'expense';
export type TaskPriority = 'low' | 'medium' | 'high';
export type ReminderUnit = 'minute' | 'hour' | 'day' | 'month';
export type AlarmSoundId = 'plankton' | 'chime' | 'digital' | 'soft' | 'custom';

export interface UserProfile {
  id: string;
  publicId: string;
  displayName: string;
  theme: ThemeId;
  soundscapeVol: number;
  alarmSoundId: AlarmSoundId;
  customAlarmFile: string | null;
  customAlarmName: string | null;
  createdAt: number;
}

export interface DeviceIdentity {
  publicId: string;
  token: string;
  displayName: string;
  registered: boolean;
}

export interface StoredProfileAuth {
  publicId: string;
  token: string;
}

export interface UnifiedBackupFile {
  version: 2;
  type: 'sipencatat_backup';
  exportedAt: number;
  device: {
    publicId: string;
    token: string;
    displayName: string;
    registered: boolean;
  };
  tasks: PersonalTask[];
  notes: PersonalNote[];
  walletEntries: WalletEntry[];
  chatSessions: ChatSession[];
  theme?: ThemeId;
  alarmSoundId?: AlarmSoundId;
  soundscapeVol?: number;
}

export interface LocalDataBackupFile {
  version: 1;
  type: 'sipencatat_local_data_backup';
  exportedAt: number;
  tasks: PersonalTask[];
  notes: PersonalNote[];
  walletEntries: WalletEntry[];
  chatSessions: ChatSession[];
  theme?: ThemeId;
  alarmSoundId?: AlarmSoundId;
  soundscapeVol?: number;
}

export interface LocalPrefs {
  alarmSoundId: AlarmSoundId;
  soundscapeVol: number;
  focusDate: string;
  focusSessions: number;
  focusMinutes: number;
}

export interface TaskReminder {
  id: string;
  unit: ReminderUnit;
  value: number;
  fireAt: number;
}

export interface PersonalTask {
  id: string;
  title: string;
  description: string;
  priority: TaskPriority;
  deadlineMs: number | null;
  completed: boolean;
  financeType: ExpenseType | null;
  financeAmount: number | null;
  reminders: TaskReminder[];
  triggeredIds: string[];
  source: string;
  createdAt: number;
  updatedAt: number;
}

export interface PersonalNote {
  id: string;
  content: string;
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface WalletEntry {
  id: string;
  type: ExpenseType;
  amount: number;
  note: string;
  source: string;
  linkedTaskId?: string | null;
  createdAt: number;
}

export interface PublicUserSummary {
  id: string;
  publicId: string;
  displayName: string;
}

export interface CollabMember {
  userId: string;
  publicId: string;
  displayName: string;
  role: 'creator' | 'member';
  status: 'pending' | 'accepted' | 'declined' | 'removed';
  invitedAt: number;
  respondedAt: number | null;
  removedAt: number | null;
}

export interface CollabInviteLink {
  id: string;
  code?: string;
  preview: string;
  expiresAt: number;
  maxUses: number;
  useCount: number;
  createdAt: number;
}

export interface CollabInvitePreview {
  code: string;
  taskTitle: string;
  creatorName: string;
  creatorPublicId: string;
  expiresAt: number;
  maxUses: number;
  remainingUses: number;
}

export type SubtaskStatus = 'todo' | 'pending_approval' | 'approved' | 'rejected';

export interface CollabSubtask {
  id: string;
  title: string;
  assigneeId: string | null;
  status: SubtaskStatus;
  submittedBy: string | null;
  submitterName: string | null;
  submittedAt: number | null;
  proofType: 'link' | 'file' | null;
  proofUrl: string | null;
  proofFile: string | null;
  proofName: string | null;
  proofNote: string | null;
  reviewedBy: string | null;
  reviewedAt: number | null;
  rejectReason: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface SharedMoneyEntry {
  id: string;
  taskId: string;
  type: ExpenseType;
  amount: number;
  note: string;
  contributorName: string;
  contributorUserId: string | null;
  createdBy: string;
  createdAt: number;
  updatedAt?: number;
}

export interface CollabComment {
  id: string;
  userId: string;
  authorName: string;
  text: string;
  createdAt: number;
}

export interface CollabTask {
  id: string;
  creatorId: string;
  isCreator: boolean;
  creator: PublicUserSummary | null;
  title: string;
  description: string;
  priority: TaskPriority;
  deadlineMs: number | null;
  requireProof: boolean;
  reminders: TaskReminder[];
  progressPct: number;
  totalSubtasks: number;
  approvedSubtasks: number;
  createdAt: number;
  updatedAt: number;
  members: CollabMember[];
  subtasks: CollabSubtask[];
  sharedMoney: {
    totalIncome: number;
    totalExpense: number;
    balance: number;
    entries: SharedMoneyEntry[];
  };
  comments: CollabComment[];
}

export interface CollabInvite {
  taskId: string;
  title: string;
  status: string;
  creatorName: string;
  creatorPublicId: string;
  invitedAt: number;
}

export interface SharedMoneySummary {
  totalIncome: number;
  totalExpense: number;
  balance: number;
  groups: Array<{
    taskId: string;
    title: string;
    isCreator: boolean;
    totalIncome: number;
    totalExpense: number;
    balance: number;
    entryCount: number;
    entries: SharedMoneyEntry[];
  }>;
}

export interface AppNotification {
  id: string;
  kind: string;
  title: string;
  body: string;
  taskId: string | null;
  isRead: boolean;
  createdAt: number;
}

export type ChatRole = 'user' | 'assistant';

export type ChatActionKind =
  | 'task_added'
  | 'expense_added'
  | 'reminder_triggered'
  | 'timer_action'
  | 'task_deleted'
  | 'safety_warning'
  | 'self_harm_support'
  | 'chat_error';

export type PanelTab = 'todo' | 'timer' | 'wallet' | 'shared_money';
export type AppPage = 'chat' | 'todo' | 'timer' | 'wallet' | 'shared_money';
export type ThemeId = 'dark' | 'light' | 'blue' | 'purple' | 'green';

export interface ChatMessage {
  id: string;
  role: ChatRole;
  text: string;
  timestamp: number;
  kind?: ChatActionKind;
  meta?: {
    title?: string;
    subtitle?: string;
    targetTab?: PanelTab;
    strike?: number;
    retryText?: string;
    errorCode?: string;
  };
}

export interface ChatSession {
  id: string;
  title: string;
  messages: ChatMessage[];
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
  violationCount?: number;
  lockedUntilMs?: number | null;
}

export type TimerMode = 'focus' | 'short_break' | 'long_break';

export interface ActiveAlert {
  id: string;
  taskId?: string;
  title: string;
  timeLabel: string;
  message: string;
  kind: 'task' | 'test' | 'timer';
}
