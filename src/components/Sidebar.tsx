import {
  Check,
  CheckSquare,
  Menu,
  MoreVertical,
  Palette,
  Pencil,
  Pin,
  PinOff,
  Search,
  Settings,
  SquarePen,
  Timer,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { AppPage, ChatSession, ThemeId } from '../types';
import { groupChatSessions } from '../utils/chatHistory';
import { formatTimerDisplay } from '../utils/format';
import { getThemeOption, THEME_OPTIONS } from '../utils/themes';
import { ConfirmDialog } from './ConfirmDialog';

interface SidebarProps {
  activePage: AppPage;
  activeSessionId: string;
  sessions: ChatSession[];
  activeTaskCount: number;
  pendingInviteCount: number;
  timerRunning: boolean;
  timerRemainingSec: number;
  collapsed: boolean;
  mobileOpen: boolean;
  theme: ThemeId;
  nowMs: number;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
  onSelectPage: (page: AppPage) => void;
  onNewChat: () => void;
  onSelectSession: (id: string) => void;
  onRenameSession: (id: string, newTitle: string) => void;
  onTogglePinSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
  onSelectTheme: (theme: ThemeId) => void;
  onOpenSettings: () => void;
}

export function Sidebar({
  activePage,
  activeSessionId,
  sessions,
  activeTaskCount,
  pendingInviteCount,
  timerRunning,
  timerRemainingSec,
  collapsed,
  mobileOpen,
  theme,
  nowMs,
  onToggleCollapse,
  onCloseMobile,
  onSelectPage,
  onNewChat,
  onSelectSession,
  onRenameSession,
  onTogglePinSession,
  onDeleteSession,
  onSelectTheme,
  onOpenSettings,
}: SidebarProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<ChatSession | null>(null);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);

  const menuRef = useRef<HTMLDivElement>(null);
  const themeMenuRef = useRef<HTMLDivElement>(null);
  const currentTheme = getThemeOption(theme);

  const groups = useMemo(
    () => groupChatSessions(sessions, searchQuery, nowMs),
    [sessions, searchQuery, nowMs],
  );

  useEffect(() => {
    if (!openMenuId) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenuId(null);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuId(null);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [openMenuId]);

  useEffect(() => {
    if (!themeMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (themeMenuRef.current && !themeMenuRef.current.contains(e.target as Node)) {
        setThemeMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setThemeMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [themeMenuOpen]);

  const startRename = (session: ChatSession) => {
    setOpenMenuId(null);
    setRenamingId(session.id);
    setRenameDraft(session.title);
  };

  const commitRename = () => {
    if (renamingId && renameDraft.trim()) {
      onRenameSession(renamingId, renameDraft.trim());
    }
    setRenamingId(null);
    setRenameDraft('');
  };

  const navItems: Array<{
    id: AppPage;
    label: string;
    icon: React.ReactNode;
    badge?: string | number | null;
  }> = [
    {
      id: 'todo',
      label: 'To-Do List',
      icon: <CheckSquare className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} aria-hidden="true" />,
      badge: activeTaskCount + pendingInviteCount > 0 ? activeTaskCount + pendingInviteCount : null,
    },
    {
      id: 'timer',
      label: 'Timer Fokus',
      icon: <Timer className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} aria-hidden="true" />,
      badge: timerRunning ? formatTimerDisplay(timerRemainingSec) : null,
    },
    {
      id: 'wallet',
      label: 'Uang Saku',
      icon: <Wallet className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} aria-hidden="true" />,
    },
    {
      id: 'shared_money',
      label: 'Uang Bersama',
      icon: <Users className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} aria-hidden="true" />,
    },
  ];

  const renderSidebarContent = (isDrawer: boolean) => {
    const isNarrow = !isDrawer && collapsed;
    return (
      <div className="flex h-full min-h-0 flex-col bg-[var(--bg-sidebar)] text-[var(--text-primary)]">
        {/* Top Row */}
        <div
          className={`flex h-16 shrink-0 items-center px-3 ${
            isNarrow ? 'justify-center' : 'justify-between'
          }`}
        >
          {!isNarrow && (
            <button
              type="button"
              onClick={() => {
                onNewChat();
                if (isDrawer) onCloseMobile();
              }}
              className="truncate px-2 text-base font-bold tracking-tight text-[var(--text-primary)]"
            >
              Si Pencatat
            </button>
          )}
          <button
            type="button"
            onClick={isDrawer ? onCloseMobile : onToggleCollapse}
            aria-label={isDrawer ? 'Tutup menu' : isNarrow ? 'Perluas sidebar' : 'Ciutkan sidebar'}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            {isDrawer ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {/* Exact Menu Order: Percakapan Baru, To-Do List, Timer Fokus, Uang Saku, Uang Bersama */}
        <div className="flex shrink-0 flex-col gap-1 px-3 pb-3">
          <button
            type="button"
            onClick={() => {
              onNewChat();
              if (isDrawer) onCloseMobile();
            }}
            title="Percakapan Baru"
            className={`theme-transition flex h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold ${
              activePage === 'chat'
                ? 'bg-[var(--accent-soft-bg)] text-[var(--accent-text)]'
                : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
            } ${isNarrow ? 'justify-center px-0' : ''}`}
          >
            <SquarePen className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
            {!isNarrow && <span className="truncate">Percakapan Baru</span>}
          </button>

          {navItems.map((item) => {
            const isActive = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={item.label}
                onClick={() => {
                  onSelectPage(item.id);
                  if (isDrawer) onCloseMobile();
                }}
                className={`theme-transition flex h-11 items-center rounded-xl text-sm font-medium ${
                  isActive
                    ? 'bg-[var(--accent-soft-bg)] font-semibold text-[var(--accent-text)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                } ${isNarrow ? 'justify-center px-0' : 'justify-between gap-2 px-3'}`}
              >
                <span className="flex min-w-0 items-center gap-3">
                  {item.icon}
                  {!isNarrow && <span className="truncate">{item.label}</span>}
                </span>
                {!isNarrow && item.badge !== null && item.badge !== undefined && (
                  <span
                    className={`shrink-0 rounded-lg px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                      isActive
                        ? 'bg-[var(--accent)]/25 text-[var(--accent-text)]'
                        : 'bg-[var(--bg-surface-2)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* History Search & Grouped List */}
        {!isNarrow ? (
          <>
            <div className="shrink-0 border-t border-[var(--border-subtle)] px-3 pt-3 pb-2">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                  strokeWidth={1.75}
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari riwayat..."
                  aria-label="Cari riwayat obrolan"
                  className="h-10 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] pl-9 pr-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-ring)] focus:outline-none"
                />
              </div>
            </div>

            <div className="pane-scroll min-h-0 flex-1 overflow-y-auto px-3 pb-3">
              {groups.length === 0 ? (
                <p className="px-2 py-4 text-xs text-[var(--text-muted)]">
                  {searchQuery ? 'Tidak ada riwayat yang cocok.' : 'Belum ada riwayat obrolan.'}
                </p>
              ) : (
                <div className="flex flex-col gap-4">
                  {groups.map((group) => (
                    <div key={group.key}>
                      <div className="mb-1 px-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                        {group.label}
                      </div>
                      <div className="flex flex-col gap-0.5">
                        {group.items.map((session) => {
                          const selected =
                            activePage === 'chat' && activeSessionId === session.id;
                          const menuOpen = openMenuId === session.id;
                          const isRenaming = renamingId === session.id;

                          if (isRenaming) {
                            return (
                              <form
                                key={session.id}
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  commitRename();
                                }}
                                className="px-1 py-1"
                              >
                                <input
                                  type="text"
                                  autoFocus
                                  value={renameDraft}
                                  onChange={(e) => setRenameDraft(e.target.value)}
                                  onBlur={commitRename}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Escape') {
                                      setRenamingId(null);
                                      setRenameDraft('');
                                    }
                                  }}
                                  className="h-10 w-full rounded-xl border border-[var(--accent-ring)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] focus:outline-none"
                                />
                              </form>
                            );
                          }

                          return (
                            <div key={session.id} className="group relative flex items-center">
                              <button
                                type="button"
                                onClick={() => {
                                  onSelectSession(session.id);
                                  if (isDrawer) onCloseMobile();
                                }}
                                className={`flex h-10 w-full min-w-0 items-center gap-2 rounded-xl pl-2.5 pr-9 text-left text-xs transition-colors ${
                                  selected
                                    ? 'bg-[var(--accent-soft-bg)] font-semibold text-[var(--accent-text)]'
                                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                                }`}
                              >
                                {session.pinned && (
                                  <Pin className="h-3 w-3 shrink-0 text-[var(--accent-text)]" />
                                )}
                                <span className="truncate">{session.title}</span>
                              </button>

                              <button
                                type="button"
                                aria-label={`Opsi untuk ${session.title}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setOpenMenuId((cur) => (cur === session.id ? null : session.id));
                                }}
                                className={`absolute right-1 inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] ${
                                  menuOpen || selected
                                    ? 'opacity-100'
                                    : 'opacity-0 focus:opacity-100 group-hover:opacity-100'
                                }`}
                              >
                                <MoreVertical className="h-3.5 w-3.5" />
                              </button>

                              {menuOpen && (
                                <div
                                  ref={menuRef}
                                  className="absolute right-0 top-10 z-40 w-44 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 shadow-xl"
                                >
                                  <button
                                    type="button"
                                    onClick={() => startRename(session)}
                                    className="flex h-10 w-full items-center gap-2 rounded-lg px-2.5 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                                  >
                                    <Pencil className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                                    <span>Ganti Nama</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      onTogglePinSession(session.id);
                                    }}
                                    className="flex h-10 w-full items-center gap-2 rounded-lg px-2.5 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                                  >
                                    {session.pinned ? (
                                      <>
                                        <PinOff className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                                        <span>Lepas Sematan</span>
                                      </>
                                    ) : (
                                      <>
                                        <Pin className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                                        <span>Sematkan</span>
                                      </>
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      setDeleteTarget(session);
                                    }}
                                    className="flex h-10 w-full items-center gap-2 rounded-lg px-2.5 text-xs text-[var(--status-danger)] hover:bg-[var(--status-danger-bg)]"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                    <span>Hapus</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="flex-1" />
        )}

        {/* Bottom Footer: Pengaturan & Tema */}
        <div
          className={`flex shrink-0 flex-col gap-1 border-t border-[var(--border-subtle)] p-3 ${
            isNarrow ? 'items-center' : ''
          }`}
        >
          <button
            type="button"
            title="Pengaturan"
            onClick={() => {
              onOpenSettings();
              if (isDrawer) onCloseMobile();
            }}
            className={`flex h-11 items-center gap-3 rounded-xl text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] ${
              isNarrow ? 'w-11 justify-center px-0' : 'w-full px-3'
            }`}
          >
            <Settings className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
            {!isNarrow && <span className="truncate">Pengaturan</span>}
          </button>

          <div ref={themeMenuRef} className="relative w-full">
            <button
              type="button"
              title={`Tema: ${currentTheme.label}`}
              aria-expanded={themeMenuOpen}
              onClick={() => setThemeMenuOpen((o) => !o)}
              className={`flex h-11 items-center gap-3 rounded-xl text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] ${
                isNarrow ? 'mx-auto w-11 justify-center px-0' : 'w-full justify-between px-3'
              }`}
            >
              <span className="flex min-w-0 items-center gap-3">
                <Palette className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
                {!isNarrow && <span className="truncate">Tema: {currentTheme.label}</span>}
              </span>
              {!isNarrow && (
                <span
                  className="h-3.5 w-3.5 shrink-0 rounded-full border border-[var(--border-subtle)]"
                  style={{ backgroundColor: currentTheme.swatchAccent }}
                />
              )}
            </button>

            {themeMenuOpen && (
              <div
                className={`absolute z-50 w-52 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 shadow-xl ${
                  isNarrow ? 'bottom-0 left-14' : 'bottom-12 left-0'
                }`}
              >
                <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  Pilih Tema Warna
                </div>
                {THEME_OPTIONS.map((opt) => {
                  const selected = theme === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        onSelectTheme(opt.id);
                        setThemeMenuOpen(false);
                      }}
                      className={`flex h-10 w-full items-center justify-between gap-2 rounded-lg px-2.5 text-xs ${
                        selected
                          ? 'bg-[var(--accent-soft-bg)] font-semibold text-[var(--accent-text)]'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <span
                          className="h-3.5 w-3.5 rounded-full border border-[var(--border-subtle)]"
                          style={{ backgroundColor: opt.swatchAccent }}
                        />
                        <span>{opt.label}</span>
                      </span>
                      {selected && <Check className="h-3.5 w-3.5" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      <aside
        className={`hidden shrink-0 border-r border-[var(--border-subtle)] transition-[width] duration-200 lg:block ${
          collapsed ? 'w-[72px]' : 'w-[280px]'
        }`}
      >
        {renderSidebarContent(false)}
      </aside>

      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-black/60 backdrop-blur-xs lg:hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget) onCloseMobile();
          }}
        >
          <aside className="animate-drawer-in h-full w-[280px] max-w-[85vw] border-r border-[var(--border-subtle)] shadow-2xl">
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      {deleteTarget && (
        <ConfirmDialog
          title="Hapus Riwayat Obrolan?"
          description={`Percakapan "${deleteTarget.title}" akan dihapus permanen dari akunmu.`}
          confirmLabel="Hapus"
          tone="danger"
          onConfirm={() => {
            onDeleteSession(deleteTarget.id);
            setDeleteTarget(null);
          }}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </>
  );
}
