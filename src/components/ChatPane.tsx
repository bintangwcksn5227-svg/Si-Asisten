import {
  ArrowUpRight,
  HeartHandshake,
  Loader2,
  Lock,
  RotateCcw,
  Send,
  ShieldAlert,
  WifiOff,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ChatMessage, PanelTab } from '../types';
import { getTimeGreeting } from '../utils/chatHistory';
import { formatShortTime } from '../utils/format';

interface ChatPaneProps {
  messages: ChatMessage[];
  nowMs: number;
  isOnline: boolean;
  lockedRemainingSec: number;
  rateLimitRemainingSec?: number;
  isReplying: boolean;
  typingStatusLabel?: string | null;
  onSendMessage: (text: string) => void;
  onRetryMessage: (retryText: string) => void;
  onNavigateTab: (tab: PanelTab) => void;
}

const SUGGESTION_CHIPS = [
  'Ingatkan 2 menit lagi kumpulkan tugas Fisika',
  'Dapat uang saku 50rb',
  'Mulai timer fokus 25 menit',
];

function formatCountdownMMSS(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function renderFormattedParagraph(text: string) {
  const segments = text.split(/(\*\*[^*]+\*\*)/g);
  return segments.map((seg, i) => {
    if (seg.startsWith('**') && seg.endsWith('**') && seg.length > 4) {
      return (
        <strong key={i} className="font-semibold text-[var(--text-primary)]">
          {seg.slice(2, -2)}
        </strong>
      );
    }
    return <span key={i}>{seg}</span>;
  });
}

export function ChatPane({
  messages,
  nowMs,
  isOnline,
  lockedRemainingSec,
  rateLimitRemainingSec = 0,
  isReplying,
  typingStatusLabel,
  onSendMessage,
  onRetryMessage,
  onNavigateTab,
}: ChatPaneProps) {
  const [input, setInput] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const isLocked = lockedRemainingSec > 0;
  const isRateLimited = rateLimitRemainingSec > 0;
  const isSendBlocked = isLocked || isRateLimited || isReplying || !isOnline;
  const isEmpty = messages.length === 0;

  useEffect(() => {
    if (!isEmpty || isReplying) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isEmpty, isReplying]);

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isSendBlocked) return;
    const trimmed = input.trim();
    if (!trimmed) return;
    onSendMessage(trimmed);
    setInput('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    e.target.style.height = 'auto';
    e.target.style.height = `${Math.min(e.target.scrollHeight, 140)}px`;
  };

  const greeting = getTimeGreeting(new Date(nowMs));

  const renderLockoutBanner = () => {
    if (!isLocked) return null;
    return (
      <div
        role="alert"
        className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--status-danger)]/40 bg-[var(--status-danger-bg)] px-4 py-3 text-sm text-[var(--status-danger)]"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="font-medium">
            Kolom input dikunci sementara karena pelanggaran berulang.
          </span>
        </div>
        <span className="shrink-0 rounded-lg bg-black/20 px-2.5 py-1 font-mono text-xs font-bold tabular-nums">
          {formatCountdownMMSS(lockedRemainingSec)}
        </span>
      </div>
    );
  };

  const renderOfflineBanner = () => {
    if (isOnline) return null;
    return (
      <div
        role="status"
        className="flex items-center gap-2.5 rounded-2xl border border-[var(--status-warning)]/40 bg-[var(--status-warning-bg)] px-4 py-3 text-sm text-[var(--status-warning)]"
      >
        <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="font-medium">
          Kamu sedang offline. Pengiriman pesan AI dinonaktifkan hingga koneksi kembali.
        </span>
      </div>
    );
  };

  const renderRateLimitBanner = () => {
    if (!isRateLimited) return null;
    return (
      <div
        role="alert"
        className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--status-warning)]/40 bg-[var(--status-warning-bg)] px-4 py-3 text-sm text-[var(--status-warning)]"
      >
        <span className="font-medium">
          Kamu mengirim pesan terlalu cepat atau kuota sedang penuh. Tunggu sebentar sebelum mengirim lagi.
        </span>
        <span className="shrink-0 rounded-lg bg-black/20 px-2.5 py-1 font-mono text-xs font-bold tabular-nums">
          {formatCountdownMMSS(rateLimitRemainingSec)}
        </span>
      </div>
    );
  };

  const renderComposer = () => (
    <div className="flex w-full flex-col gap-2">
      {renderLockoutBanner()}
      {renderRateLimitBanner()}
      {renderOfflineBanner()}
      <form
        onSubmit={handleSubmit}
        className={`theme-transition flex w-full flex-col gap-2 rounded-2xl border p-3 pl-4 shadow-sm ${
          isLocked || isRateLimited || !isOnline
            ? 'border-[var(--status-danger)]/30 bg-[var(--bg-surface-2)] opacity-80'
            : 'border-[var(--border-input)] bg-[var(--bg-surface)] focus-within:border-[var(--accent-ring)]'
        }`}
      >
        <textarea
          ref={textareaRef}
          rows={isEmpty ? 2 : 1}
          value={input}
          disabled={isLocked || isRateLimited || !isOnline}
          onChange={handleTextareaChange}
          onKeyDown={handleKeyDown}
          placeholder={
            isLocked
              ? `Input dikunci sementara (${formatCountdownMMSS(lockedRemainingSec)})...`
              : isRateLimited
                ? `Tunggu ${formatCountdownMMSS(rateLimitRemainingSec)} sebelum mengirim lagi...`
                : !isOnline
                  ? 'Perangkat sedang offline...'
                  : 'Tulis task, catatan jajan, mulai fokus, atau ajak ngobrol...'
          }
          aria-label="Tulis pesan untuk asisten"
          className="max-h-36 min-h-[44px] w-full resize-none bg-transparent py-1.5 text-[15px] leading-[1.6] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none disabled:cursor-not-allowed"
        />
        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="hidden text-xs text-[var(--text-secondary)] sm:inline">
            Ramah, santai, sopan · Perintah cepat langsung tercatat
          </span>
          <button
            type="submit"
            disabled={!input.trim() || isSendBlocked}
            aria-label="Kirim pesan"
            className="ml-auto inline-flex h-10 min-h-[40px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-sm font-semibold text-white hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:bg-[var(--bg-surface-2)] disabled:text-[var(--text-muted)]"
          >
            {isReplying ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            )}
            <span>{isReplying ? 'Mengirim' : 'Kirim'}</span>
          </button>
        </div>
      </form>
    </div>
  );

  // Welcome Home State (Gemini-style centered)
  if (isEmpty) {
    return (
      <section
        aria-label="Asisten Obrolan Si Pencatat"
        className="pane-scroll flex h-full w-full flex-col items-center justify-center overflow-y-auto px-4 py-8 sm:px-6"
      >
        <div className="flex w-full max-w-2xl flex-col items-center gap-8">
          <div className="text-center">
            <h1 className="text-balance text-3xl font-extrabold tracking-tight text-[var(--text-primary)] sm:text-5xl">
              {greeting}
            </h1>
            <p className="mt-3 text-base text-[var(--text-secondary)] sm:text-lg">
              Mau tambah task, catat uang saku, mulai timer fokus, atau ngobrol santai?
            </p>
          </div>

          {renderComposer()}

          <div
            aria-label="Contoh perintah cepat"
            className="flex w-full flex-wrap items-center justify-center gap-2"
          >
            {SUGGESTION_CHIPS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={isSendBlocked}
                onClick={() => onSendMessage(prompt)}
                className="theme-transition inline-flex min-h-[44px] items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2 text-left text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft-bg)] hover:text-[var(--accent-text)] disabled:opacity-50 sm:text-sm"
              >
                {prompt}
              </button>
            ))}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Percakapan Si Pencatat"
      className="flex h-full min-h-0 w-full flex-col bg-[var(--bg-canvas)]"
    >
      <div className="pane-scroll min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
          {messages.map((msg) => {
            const isUser = msg.role === 'user';
            const isReminder = msg.kind === 'reminder_triggered';
            const isSafetyWarning = msg.kind === 'safety_warning';
            const isSelfHarmSupport = msg.kind === 'self_harm_support';
            const isChatError = msg.kind === 'chat_error';
            const strike = msg.meta?.strike ?? 1;
            const isSevere = strike >= 2;
            const paragraphs = msg.text.split(/\n{2,}/).filter(Boolean);

            if (isChatError) {
              return (
                <div key={msg.id} className="animate-msg-in flex flex-col items-start">
                  <div
                    role="alert"
                    className="max-w-[90%] rounded-2xl border border-[var(--status-danger)]/40 bg-[var(--status-danger-bg)] px-4 py-3.5 text-[15px] leading-[1.6] text-[var(--text-primary)]"
                  >
                    <div className="mb-1.5 flex flex-wrap items-center gap-2">
                      <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--status-danger)]" />
                      <span className="text-xs font-bold text-[var(--status-danger)]">
                        {msg.meta?.title ?? 'Gagal Memproses Pesan'}
                      </span>
                      {msg.meta?.errorCode && (
                        <span className="rounded-md bg-[var(--status-danger)]/20 px-1.5 py-0.5 font-mono text-[11px] font-bold text-[var(--status-danger)]">
                          {msg.meta.errorCode}
                        </span>
                      )}
                    </div>
                    <p className="whitespace-pre-line">{msg.text}</p>
                    {msg.meta?.retryText && (
                      <button
                        type="button"
                        disabled={isSendBlocked}
                        onClick={() => onRetryMessage(msg.meta!.retryText!)}
                        className="mt-3 inline-flex h-10 items-center gap-2 rounded-xl border border-[var(--status-danger)]/40 bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--status-danger)] hover:opacity-90 disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Coba Lagi</span>
                      </button>
                    )}
                  </div>
                  <span className="mt-1 px-1 text-[11px] text-[var(--text-muted)] tabular-nums">
                    Status Koneksi · {formatShortTime(msg.timestamp)}
                  </span>
                </div>
              );
            }

            if (isSafetyWarning) {
              return (
                <div key={msg.id} className="animate-msg-in flex flex-col items-start">
                  <div
                    role="alert"
                    className={`max-w-[90%] rounded-2xl border px-4 py-3.5 text-[15px] leading-[1.6] text-[var(--text-primary)] ${
                      isSevere
                        ? 'border-[var(--status-danger)]/40 bg-[var(--status-danger-bg)]'
                        : 'border-[var(--status-warning)]/40 bg-[var(--status-warning-bg)]'
                    }`}
                  >
                    <div className="mb-1.5 flex items-center gap-2">
                      <ShieldAlert
                        className={`h-4 w-4 shrink-0 ${
                          isSevere ? 'text-[var(--status-danger)]' : 'text-[var(--status-warning)]'
                        }`}
                      />
                      <span
                        className={`text-xs font-bold ${
                          isSevere ? 'text-[var(--status-danger)]' : 'text-[var(--status-warning)]'
                        }`}
                      >
                        {strike >= 3 ? 'Input Dikunci (3/3)' : `Peringatan Keamanan (${strike}/3)`}
                      </span>
                    </div>
                    <p className="whitespace-pre-line">{msg.text}</p>
                    <p className="mt-2 text-xs text-[var(--text-secondary)]">
                      Pesan tersebut telah dihapus dari riwayat dan tidak dikirim ke AI.
                    </p>
                  </div>
                  <span className="mt-1 px-1 text-[11px] text-[var(--text-muted)] tabular-nums">
                    Sistem Keamanan · {formatShortTime(msg.timestamp)}
                  </span>
                </div>
              );
            }

            if (isSelfHarmSupport) {
              return (
                <div key={msg.id} className="animate-msg-in flex flex-col items-start">
                  <div className="max-w-[90%] rounded-2xl border border-[var(--status-success)]/40 bg-[var(--status-success-bg)] px-4 py-4 text-[15px] leading-[1.6] text-[var(--text-primary)]">
                    <div className="mb-2 flex items-center gap-2 text-xs font-bold text-[var(--status-success)]">
                      <HeartHandshake className="h-4 w-4 shrink-0" />
                      <span>Kamu Tidak Sendirian</span>
                    </div>
                    <div className="flex flex-col gap-2">
                      {paragraphs.map((para, idx) => (
                        <p key={idx} className="whitespace-pre-line">
                          {renderFormattedParagraph(para)}
                        </p>
                      ))}
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--status-success)]/30 bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm">
                      <span className="font-semibold text-[var(--status-success)]">
                        Layanan Bantuan Indonesia:
                      </span>
                      <a
                        href="https://healing119.id"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold underline underline-offset-2"
                      >
                        Healing119.id
                      </a>
                      <span className="text-[var(--text-muted)]">·</span>
                      <span className="font-mono font-bold text-[var(--text-primary)]">
                        119 ext. 8
                      </span>
                    </div>
                  </div>
                  <span className="mt-1 px-1 text-[11px] text-[var(--text-muted)] tabular-nums">
                    Si Pencatat · {formatShortTime(msg.timestamp)}
                  </span>
                </div>
              );
            }

            return (
              <div
                key={msg.id}
                className={`animate-msg-in flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`theme-transition max-w-[85%] break-words rounded-2xl px-4 py-3 text-[15px] leading-[1.6] ${
                    isUser
                      ? 'rounded-br-md bg-[var(--accent)] text-white'
                      : isReminder
                        ? 'rounded-bl-md border border-[var(--accent-border)] bg-[var(--accent-soft-bg)] text-[var(--text-primary)]'
                        : 'rounded-bl-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                  }`}
                >
                  {isReminder && (
                    <div className="mb-1 text-xs font-bold text-[var(--accent-text)]">
                      Pengingat Berbunyi
                    </div>
                  )}

                  <div className="flex flex-col gap-2">
                    {paragraphs.map((para, idx) => (
                      <p key={idx} className="whitespace-pre-line">
                        {isUser ? para : renderFormattedParagraph(para)}
                      </p>
                    ))}
                  </div>

                  {msg.meta?.targetTab && (
                    <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-3">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-[var(--text-primary)]">
                          {msg.meta.title}
                        </div>
                        {msg.meta.subtitle && (
                          <div className="truncate font-mono text-xs text-[var(--text-secondary)] tabular-nums">
                            {msg.meta.subtitle}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigateTab(msg.meta!.targetTab!)}
                        className="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl border border-[var(--accent-border)] bg-[var(--accent-soft-bg)] px-3 text-xs font-semibold text-[var(--accent-text)] hover:bg-[var(--accent)] hover:text-white whitespace-nowrap"
                      >
                        <span>Lihat</span>
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                <span className="mt-1 px-1 text-[11px] text-[var(--text-muted)] tabular-nums">
                  {isUser ? 'Kamu' : 'Si Pencatat'} · {formatShortTime(msg.timestamp)}
                </span>
              </div>
            );
          })}

          {(isReplying || Boolean(typingStatusLabel)) && typingStatusLabel !== '' && (
            <div className="animate-msg-in flex flex-col items-start">
              <div className="inline-flex items-center gap-2 rounded-2xl rounded-bl-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 text-sm text-[var(--text-secondary)]">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-text)]" />
                <span>{typingStatusLabel ?? 'Si Pencatat sedang mengetik...'}</span>
              </div>
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </div>

      {/* Bottom Sticky Composer */}
      <div className="shrink-0 px-4 pb-4 pt-2 sm:px-6 sm:pb-6">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-2">
          <div className="no-scrollbar flex flex-nowrap items-center gap-2 overflow-x-auto">
            {SUGGESTION_CHIPS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={isSendBlocked}
                onClick={() => onSendMessage(prompt)}
                className="inline-flex h-10 shrink-0 items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft-bg)] hover:text-[var(--accent-text)] disabled:opacity-50 whitespace-nowrap"
              >
                {prompt}
              </button>
            ))}
          </div>

          {renderComposer()}
        </div>
      </div>
    </section>
  );
}
