export function pad2(n: number): string {
  return String(Math.floor(Math.abs(n))).padStart(2, '0');
}

export function toLocalDateStr(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function toLocalTimeStr(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function formatClock(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

export function formatShortTime(timestamp: number): string {
  const d = new Date(timestamp);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function formatIndonesianDate(date: Date): string {
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

export function formatShortIndonesianDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const target = new Date(y, (m || 1) - 1, d || 1);
  const now = new Date();
  const todayStr = toLocalDateStr(now);
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const tomorrowStr = toLocalDateStr(tomorrow);

  if (dateStr === todayStr) return 'Hari ini';
  if (dateStr === tomorrowStr) return 'Besok';

  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(target);
}

export function formatRupiah(amount: number): string {
  const sign = amount < 0 ? '-' : '';
  const absVal = Math.abs(Math.round(amount));
  const formatted = new Intl.NumberFormat('id-ID').format(absVal);
  return `${sign}Rp${formatted}`;
}

export function formatCountdown(targetTime: number, nowMs: number): string {
  const diffSec = Math.floor((targetTime - nowMs) / 1000);
  if (diffSec <= 0) return 'Sekarang';

  if (diffSec < 60) return `${diffSec} dtk lagi`;

  const mins = Math.floor(diffSec / 60);
  if (mins < 60) {
    const secs = diffSec % 60;
    return mins < 10 ? `${mins} mnt ${pad2(secs)} dtk lagi` : `${mins} mnt lagi`;
  }

  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours < 24) {
    return remMins > 0 ? `${hours} jam ${remMins} mnt lagi` : `${hours} jam lagi`;
  }

  const days = Math.floor(hours / 24);
  return `${days} hari lagi`;
}

export function formatTimerDisplay(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${pad2(mins)}:${pad2(secs)}`;
}
