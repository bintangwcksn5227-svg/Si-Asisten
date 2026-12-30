import { CloudRain, Pause, Play, RotateCcw, Volume2, VolumeX, Waves } from 'lucide-react';
import type { TimerMode } from '../types';
import { formatTimerDisplay } from '../utils/format';
import type { SoundscapeMode } from '../utils/soundscape';

interface FocusTimerPanelProps {
  mode: TimerMode;
  totalSeconds: number;
  remainingSeconds: number;
  isRunning: boolean;
  completedSessions: number;
  totalFocusMinutesToday: number;
  soundscapeMode: SoundscapeMode;
  soundscapeVolume: number;
  onSelectMode: (mode: TimerMode) => void;
  onToggleRun: () => void;
  onReset: () => void;
  onSelectSoundscape: (mode: SoundscapeMode) => void;
  onChangeSoundscapeVolume: (volume: number) => void;
}

const MODE_LABELS: Record<TimerMode, { label: string; subtitle: string }> = {
  focus: {
    label: 'Fokus 25 Menit',
    subtitle: 'Sesi belajar dalam tanpa gangguan',
  },
  short_break: {
    label: 'Istirahat 5 Menit',
    subtitle: 'Tarik napas & regangkan mata sebentar',
  },
  long_break: {
    label: 'Istirahat 15 Menit',
    subtitle: 'Jeda panjang sebelum sesi berikutnya',
  },
};

const SOUNDSCAPE_OPTIONS: Array<{
  id: SoundscapeMode;
  label: string;
  shortStatus: string;
  icon: typeof CloudRain;
}> = [
  {
    id: 'rain',
    label: 'Hujan Halus (White Noise)',
    shortStatus: 'Hujan halus aktif',
    icon: CloudRain,
  },
  {
    id: 'drone',
    label: 'Fokus Tenang (Soft Drone)',
    shortStatus: 'Soft drone aktif',
    icon: Waves,
  },
  {
    id: 'silent',
    label: 'Hening',
    shortStatus: 'Suara latar mati',
    icon: VolumeX,
  },
];

export function FocusTimerPanel({
  mode,
  totalSeconds,
  remainingSeconds,
  isRunning,
  completedSessions,
  totalFocusMinutesToday,
  soundscapeMode,
  soundscapeVolume,
  onSelectMode,
  onToggleRun,
  onReset,
  onSelectSoundscape,
  onChangeSoundscapeVolume,
}: FocusTimerPanelProps) {
  const progress = totalSeconds > 0 ? Math.max(0, Math.min(1, remainingSeconds / totalSeconds)) : 0;
  const radius = 104;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);

  const strokeColor = mode === 'focus' ? 'var(--accent-ring)' : 'var(--text-primary)';
  const trackColor = mode === 'focus' ? 'var(--timer-track)' : 'var(--border-subtle)';

  const volumePercent = Math.round(soundscapeVolume * 100);
  const currentSoundMeta =
    SOUNDSCAPE_OPTIONS.find((item) => item.id === soundscapeMode) ?? SOUNDSCAPE_OPTIONS[2];

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col items-center gap-6">
      {/* Page Heading */}
      <div className="w-full text-center">
        <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
          Timer Fokus
        </h1>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          {completedSessions} sesi selesai · {totalFocusMinutesToday} menit hari ini
        </p>
      </div>

      {/* Mode Selector */}
      <div
        role="tablist"
        aria-label="Pilih mode timer fokus"
        className="theme-transition inline-flex w-full max-w-md items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-1"
      >
        {(
          [
            { id: 'focus', label: 'Fokus 25 mnt' },
            { id: 'short_break', label: 'Istirahat 5 mnt' },
            { id: 'long_break', label: 'Istirahat 15 mnt' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={mode === item.id}
            onClick={() => onSelectMode(item.id)}
            className={`min-h-[40px] flex-1 rounded-lg px-2 text-center text-xs font-semibold leading-tight transition-colors sm:whitespace-nowrap ${
              mode === item.id
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Large Centered Countdown Display */}
      <div className="theme-transition flex w-full flex-col items-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-8 sm:px-8 sm:py-10">
        <div className="relative flex aspect-square w-60 max-w-full items-center justify-center sm:w-72">
          <svg className="h-full w-full -rotate-90" viewBox="0 0 240 240" aria-hidden="true">
            <circle
              cx="120"
              cy="120"
              r={radius}
              fill="none"
              strokeWidth="12"
              style={{ stroke: trackColor, transition: 'stroke 220ms ease' }}
            />
            <circle
              cx="120"
              cy="120"
              r={radius}
              fill="none"
              strokeWidth="12"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              style={{
                stroke: strokeColor,
                transition: 'stroke-dashoffset 400ms linear, stroke 220ms ease',
              }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="font-mono text-5xl font-bold tracking-tight text-[var(--text-primary)] tabular-nums sm:text-6xl">
              {formatTimerDisplay(remainingSeconds)}
            </span>
            <span className="mt-2 text-xs font-semibold text-[var(--text-secondary)]">
              {MODE_LABELS[mode].label}
            </span>
            <span className="mt-0.5 text-xs text-[var(--text-muted)]">
              {isRunning ? 'Sedang berjalan' : 'Siap dimulai'}
            </span>
          </div>
        </div>

        <p className="mt-4 text-center text-sm text-[var(--text-muted)]">
          {MODE_LABELS[mode].subtitle}
        </p>

        {/* Primary Controls */}
        <div className="mt-6 flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleRun}
            className="theme-transition inline-flex min-h-[44px] h-11 min-w-[9.5rem] items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-6 text-sm font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)] whitespace-nowrap"
          >
            {isRunning ? (
              <>
                <Pause className="h-4 w-4" aria-hidden="true" />
                <span>Jeda</span>
              </>
            ) : (
              <>
                <Play className="h-4 w-4" aria-hidden="true" />
                <span>Mulai</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onReset}
            className="theme-transition inline-flex min-h-[44px] h-11 items-center justify-center gap-2 rounded-xl border border-[var(--border-input)] bg-transparent px-4 text-sm font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)] whitespace-nowrap"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Focus Soundscape Card (Web Audio API) */}
      <div className="theme-transition flex w-full flex-col gap-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {soundscapeMode === 'silent' ? (
              <VolumeX className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
            ) : (
              <Volume2 className="h-4 w-4 text-[var(--accent-text)]" aria-hidden="true" />
            )}
            <h2 className="text-sm font-bold text-[var(--text-primary)]">Focus Soundscape</h2>
          </div>
          <span className="text-xs font-medium text-[var(--text-muted)]">
            {currentSoundMeta.shortStatus}
          </span>
        </div>

        <div
          role="group"
          aria-label="Pilih suara latar belajar"
          className="flex flex-wrap gap-2"
        >
          {SOUNDSCAPE_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = soundscapeMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => onSelectSoundscape(opt.id)}
                className={`theme-transition inline-flex min-h-[44px] h-10 flex-auto items-center justify-center gap-2 rounded-xl border px-3 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)] whitespace-nowrap ${
                  active
                    ? 'border-[var(--accent-border)] bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'border-[var(--border-input)] bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3">
          <label
            htmlFor="soundscape-volume"
            className="shrink-0 text-xs font-medium text-[var(--text-muted)]"
          >
            Volume
          </label>
          <input
            id="soundscape-volume"
            type="range"
            min={0}
            max={100}
            step={1}
            value={volumePercent}
            onChange={(e) => onChangeSoundscapeVolume(Number(e.target.value) / 100)}
            className="h-2 w-full cursor-pointer accent-[var(--accent)]"
          />
          <span className="w-10 shrink-0 text-right font-mono text-xs font-semibold text-[var(--text-secondary)] tabular-nums">
            {volumePercent}%
          </span>
        </div>
      </div>
    </div>
  );
}
