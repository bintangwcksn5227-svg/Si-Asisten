import { Bell, Check, CheckCheck, UserMinus, UserPlus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { AppNotification } from '../types';
import { formatShortTime } from '../utils/format';

interface NotificationBellProps {
  notifications: AppNotification[];
  unreadCount: number;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onOpenTask: (taskId: string) => void;
  onRespondInvite: (taskId: string, accept: boolean) => void;
}

export function NotificationBell({
  notifications,
  unreadCount,
  onMarkRead,
  onMarkAllRead,
  onOpenTask,
  onRespondInvite,
}: NotificationBellProps) {
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const getIcon = (kind: string) => {
    if (kind === 'invite' || kind === 'invite_accepted') {
      return <UserPlus className="h-4 w-4 text-[var(--accent-text)]" strokeWidth={1.75} />;
    }
    if (kind === 'approved') {
      return <Check className="h-4 w-4 text-[var(--status-success)]" strokeWidth={1.75} />;
    }
    if (kind === 'rejected' || kind === 'invite_declined') {
      return <X className="h-4 w-4 text-[var(--status-danger)]" strokeWidth={1.75} />;
    }
    if (kind === 'member_left' || kind === 'member_removed') {
      return <UserMinus className="h-4 w-4 text-[var(--status-warning)]" strokeWidth={1.75} />;
    }
    return <Bell className="h-4 w-4 text-[var(--status-warning)]" strokeWidth={1.75} />;
  };

  return (
    <div ref={panelRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`Notifikasi (${unreadCount} belum dibaca)`}
        aria-expanded={open}
        className="relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
      >
        <Bell className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
        {unreadCount > 0 && (
          <span className="absolute right-1.5 top-1.5 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[var(--status-danger)] px-1 font-mono text-[10px] font-bold text-white tabular-nums">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="animate-msg-in absolute right-0 top-12 z-50 w-[340px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
            <span className="text-sm font-bold text-[var(--text-primary)]">Notifikasi</span>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-text)] hover:underline"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                <span>Tandai semua dibaca</span>
              </button>
            )}
          </div>

          <div className="pane-scroll max-h-[380px] overflow-y-auto">
            {notifications.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-[var(--text-muted)]">
                Belum ada notifikasi.
              </div>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {notifications.map((n) => (
                  <li
                    key={n.id}
                    className={`px-4 py-3 transition-colors ${
                      n.isRead ? 'bg-transparent' : 'bg-[var(--accent-soft-bg)]/50'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div className="mt-0.5 shrink-0">{getIcon(n.kind)}</div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                            {n.title}
                          </span>
                          <span className="shrink-0 font-mono text-[10px] text-[var(--text-muted)] tabular-nums">
                            {formatShortTime(n.createdAt)}
                          </span>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                          {n.body}
                        </p>

                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          {n.kind === 'invite' && n.taskId && !n.isRead && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  onRespondInvite(n.taskId!, true);
                                  onMarkRead(n.id);
                                }}
                                className="inline-flex h-8 items-center rounded-lg bg-[var(--status-success)] px-3 text-[11px] font-semibold text-white hover:opacity-90"
                              >
                                Terima
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onRespondInvite(n.taskId!, false);
                                  onMarkRead(n.id);
                                }}
                                className="inline-flex h-8 items-center rounded-lg border border-[var(--status-danger)]/40 bg-[var(--status-danger-bg)] px-3 text-[11px] font-semibold text-[var(--status-danger)] hover:opacity-90"
                              >
                                Tolak
                              </button>
                            </>
                          )}
                          {n.taskId && n.kind !== 'invite' && (
                            <button
                              type="button"
                              onClick={() => {
                                onOpenTask(n.taskId!);
                                onMarkRead(n.id);
                                setOpen(false);
                              }}
                              className="text-[11px] font-semibold text-[var(--accent-text)] hover:underline"
                            >
                              Buka Task
                            </button>
                          )}
                          {!n.isRead && (
                            <button
                              type="button"
                              onClick={() => onMarkRead(n.id)}
                              className="ml-auto text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                            >
                              Sudah dibaca
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
