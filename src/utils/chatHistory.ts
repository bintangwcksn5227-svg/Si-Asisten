import type { AppPage, ChatSession, PanelTab } from '../types';

export function panelTabToAppPage(tab: PanelTab): AppPage {
  switch (tab) {
    case 'todo':
      return 'todo';
    case 'timer':
      return 'timer';
    case 'wallet':
      return 'wallet';
    case 'shared_money':
      return 'shared_money';
  }
}

export function deriveSessionTitle(firstUserText: string, maxLen = 34): string {
  const clean = firstUserText.replace(/\s+/g, ' ').trim();
  if (!clean) return 'Percakapan Baru';
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen).trimEnd()}...`;
}

export function getTimeGreeting(date: Date): string {
  const hour = date.getHours();
  if (hour >= 4 && hour < 11) return 'Selamat pagi!';
  if (hour >= 11 && hour < 15) return 'Selamat siang!';
  if (hour >= 15 && hour < 18) return 'Selamat sore!';
  return 'Selamat malam!';
}

export interface SessionGroup {
  key: 'pinned' | 'today' | 'yesterday' | 'last7' | 'older';
  label: string;
  items: ChatSession[];
}

function startOfLocalDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function groupChatSessions(
  sessions: ChatSession[],
  query: string,
  nowMs: number,
): SessionGroup[] {
  const q = query.trim().toLowerCase();

  // Only list sessions that have at least one message OR match query cleanly
  const visible = sessions.filter((s) => {
    if (s.messages.length === 0 && !q) return false;
    if (!q) return true;
    const inTitle = s.title.toLowerCase().includes(q);
    const inMessages = s.messages.some((m) => m.text.toLowerCase().includes(q));
    return inTitle || inMessages;
  });

  const sorted = [...visible].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.updatedAt - a.updatedAt;
  });

  const todayStart = startOfLocalDay(nowMs);
  const dayMs = 24 * 60 * 60 * 1000;
  const yesterdayStart = todayStart - dayMs;
  const last7Start = todayStart - 6 * dayMs;

  const pinned: ChatSession[] = [];
  const today: ChatSession[] = [];
  const yesterday: ChatSession[] = [];
  const last7: ChatSession[] = [];
  const older: ChatSession[] = [];

  for (const s of sorted) {
    if (s.pinned) {
      pinned.push(s);
    } else if (s.updatedAt >= todayStart) {
      today.push(s);
    } else if (s.updatedAt >= yesterdayStart) {
      yesterday.push(s);
    } else if (s.updatedAt >= last7Start) {
      last7.push(s);
    } else {
      older.push(s);
    }
  }

  const groups: SessionGroup[] = [];
  if (pinned.length > 0) groups.push({ key: 'pinned', label: 'Disematkan', items: pinned });
  if (today.length > 0) groups.push({ key: 'today', label: 'Hari Ini', items: today });
  if (yesterday.length > 0) groups.push({ key: 'yesterday', label: 'Kemarin', items: yesterday });
  if (last7.length > 0) groups.push({ key: 'last7', label: '7 Hari Terakhir', items: last7 });
  if (older.length > 0) groups.push({ key: 'older', label: 'Sebelumnya', items: older });
  return groups;
}
