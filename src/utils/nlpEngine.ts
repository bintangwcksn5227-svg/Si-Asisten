import type { ExpenseType, PersonalTask, TimerMode, WalletEntry } from '../types';
import {
  formatRupiah,
  formatShortIndonesianDate,
  formatShortTime,
  toLocalDateStr,
  toLocalTimeStr,
} from './format';

export type NLPResult =
  | {
      intent: 'add_task';
      reply: string;
      task: {
        title: string;
        deadlineMs: number;
        dateStr: string;
        timeStr: string;
        reminders: Array<{ id: string; unit: 'minute'; value: number; fireAt: number }>;
      };
    }
  | {
      intent: 'add_wallet';
      reply: string;
      entry: { type: ExpenseType; amount: number; note: string };
    }
  | {
      intent: 'add_wallet_batch';
      reply: string;
      entries: Array<{ type: ExpenseType; amount: number; note: string }>;
      totalExpense: number;
      totalIncome: number;
      netChange: number;
    }
  | {
      intent: 'timer_control';
      action: 'start' | 'pause' | 'reset' | 'set_mode';
      mode?: TimerMode;
      durationMinutes?: number;
      reply: string;
    }
  | {
      intent: 'query_tasks';
      reply: string;
    }
  | {
      intent: 'query_wallet';
      reply: string;
    }
  | {
      intent: 'delete_last_task';
      reply: string;
    }
  | {
      intent: 'test_alarm';
      reply: string;
    }
  | {
      intent: 'chat';
      reply: string;
    };

const MONTH_MAP: Record<string, number> = {
  januari: 0, jan: 0, februari: 1, feb: 1, maret: 2, mar: 2,
  april: 3, apr: 3, mei: 4, juni: 5, jun: 5, juli: 6, jul: 6,
  agustus: 7, agu: 7, ags: 7, september: 8, sep: 8, sept: 8,
  oktober: 9, okt: 9, november: 10, nov: 10, desember: 11, des: 11,
};

const DAY_NAME_MAP: Record<string, number> = {
  minggu: 0, ahad: 0, senin: 1, selasa: 2, rabu: 3,
  kamis: 4, jumat: 5, "jum'at": 5, sabtu: 6,
};

const INCOME_KEYWORDS = [
  'dapat', 'dapet', 'terima', 'dikasih', 'pemasukan', 'masuk',
  'nabung', 'tabung', 'gaji', 'bonus', 'kiriman', 'transfer masuk',
  'uang saku', 'uang jajan', 'saku', 'saldo awal', 'tambah saldo',
  'tambah uang', 'top up', 'topup', 'refund', 'cashback', 'nemu', 'dibayar',
];

const EXPENSE_KEYWORDS = [
  'jajan', 'beli', 'bayar', 'ongkos', 'makan', 'minum', 'kopi', 'es teh',
  'teh', 'bakso', 'mie', 'nasi', 'snack', 'roti', 'grab', 'gojek', 'ojol',
  'ojek', 'maxim', 'bensin', 'parkir', 'pulsa', 'kuota', 'paket', 'print',
  'fotokopi', 'buku', 'atk', 'pulpen', 'pengeluaran', 'keluar', 'habis',
  'abis', 'kepake', 'terpakai', 'bayarin', 'traktir', 'donasi', 'sedekah',
  'tiket', 'nonton', 'game', 'langganan', 'listrik', 'laundry', 'belanja',
];

function cleanSpaces(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function capitalizeFirst(text: string): string {
  if (!text) return '';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const MONEY_TOKEN_SOURCE =
  '(?:\\b(?:ceban|seban|goceng|seceng|seribu|gopek|goban|noceng|cepek|seratus\\s*ribu)\\b|(?:rp\\.?\\s*)?\\d+(?:[.,]\\d+)?\\s*(?:jt|juta|rb|ribu|k)\\b|rp\\.?\\s*(?:\\d{1,3}(?:[.,]\\d{3})+|\\d{3,})|\\b\\d{1,3}(?:[.,]\\d{3})+\\b|\\b\\d{3,8}\\b)';

export function parseMoneyToken(token: string): number | null {
  const lower = token.toLowerCase().trim();
  const slangMap: Array<{ regex: RegExp; value: number }> = [
    { regex: /^(ceban|seban)$/i, value: 10000 },
    { regex: /^goceng$/i, value: 5000 },
    { regex: /^(seceng|seribu)$/i, value: 1000 },
    { regex: /^gopek$/i, value: 500 },
    { regex: /^goban$/i, value: 50000 },
    { regex: /^noceng$/i, value: 2000 },
    { regex: /^(cepek|seratus\s*ribu)$/i, value: 100000 },
  ];
  for (const s of slangMap) {
    if (s.regex.test(lower)) return s.value;
  }

  const jtMatch = lower.match(/^(?:rp\.?\s*)?(\d+(?:[.,]\d+)?)\s*(?:jt|juta)$/i);
  if (jtMatch) {
    const num = parseFloat(jtMatch[1].replace(',', '.'));
    return !Number.isNaN(num) && num > 0 ? Math.round(num * 1_000_000) : null;
  }

  const rbMatch = lower.match(/^(?:rp\.?\s*)?(\d+(?:[.,]\d+)?)\s*(?:rb|ribu|k)$/i);
  if (rbMatch) {
    const num = parseFloat(rbMatch[1].replace(',', '.'));
    return !Number.isNaN(num) && num > 0 ? Math.round(num * 1_000) : null;
  }

  const cleanedDigits = lower.replace(/^rp\.?\s*/i, '').replace(/[.,]/g, '');
  const num = parseInt(cleanedDigits, 10);
  if (!Number.isNaN(num) && num >= 500) {
    return num;
  }
  return null;
}

export function extractMoneyAmount(raw: string): { amount: number; matched: string } | null {
  const lower = raw.toLowerCase();

  const slangPatterns: Array<{ regex: RegExp; value: number }> = [
    { regex: /\b(ceban|seban)\b/i, value: 10000 },
    { regex: /\b(goceng)\b/i, value: 5000 },
    { regex: /\b(seceng|seribu)\b/i, value: 1000 },
    { regex: /\b(gopek)\b/i, value: 500 },
    { regex: /\b(goban)\b/i, value: 50000 },
    { regex: /\b(noceng)\b/i, value: 2000 },
    { regex: /\b(cepek|seratus\s*ribu)\b/i, value: 100000 },
  ];
  for (const s of slangPatterns) {
    const m = lower.match(s.regex);
    if (m) return { amount: s.value, matched: m[0] };
  }

  const jtMatch = lower.match(/(?:rp\.?\s*)?(\d+(?:[.,]\d+)?)\s*(?:jt|juta)\b/i);
  if (jtMatch) {
    const num = parseFloat(jtMatch[1].replace(',', '.'));
    if (!Number.isNaN(num) && num > 0) {
      return { amount: Math.round(num * 1_000_000), matched: jtMatch[0] };
    }
  }

  const rbMatch = lower.match(/(?:rp\.?\s*)?(\d+(?:[.,]\d+)?)\s*(?:rb|ribu|k)\b/i);
  if (rbMatch) {
    const num = parseFloat(rbMatch[1].replace(',', '.'));
    if (!Number.isNaN(num) && num > 0) {
      return { amount: Math.round(num * 1_000), matched: rbMatch[0] };
    }
  }

  const rpMatch = lower.match(/rp\.?\s*(\d{1,3}(?:[.,]\d{3})+|\d{3,})/i);
  if (rpMatch) {
    const num = parseInt(rpMatch[1].replace(/[.,]/g, ''), 10);
    if (!Number.isNaN(num) && num > 0) return { amount: num, matched: rpMatch[0] };
  }

  const thousandMatch = lower.match(/\b(\d{1,3}(?:[.,]\d{3})+)\b/);
  if (thousandMatch) {
    const num = parseInt(thousandMatch[1].replace(/[.,]/g, ''), 10);
    if (!Number.isNaN(num) && num >= 500) return { amount: num, matched: thousandMatch[0] };
  }

  const plainMatch = lower.match(/\b(\d{3,8})\b/);
  if (plainMatch) {
    const num = parseInt(plainMatch[1], 10);
    if (!Number.isNaN(num) && num >= 500) return { amount: num, matched: plainMatch[0] };
  }

  return null;
}

function classifyWalletType(text: string, fallbackType: ExpenseType): ExpenseType {
  const lower = text.toLowerCase();
  const isIncome = INCOME_KEYWORDS.some((kw) => lower.includes(kw));
  const isExpense = EXPENSE_KEYWORDS.some((kw) => lower.includes(kw));
  if (isIncome && !isExpense) return 'income';
  if (isExpense && !isIncome) return 'expense';
  if (isIncome && isExpense) {
    if (/\b(dikasih|dapat|dapet|terima|kiriman|pemasukan|nabung|gaji|bonus|tambah)\b/.test(lower)) {
      return 'income';
    }
    return 'expense';
  }
  return fallbackType;
}

function cleanWalletNote(rawNote: string, type: ExpenseType): string {
  let note = rawNote.replace(
    /\b(tolong|dong|ya|deh|nih|catat|catetin|tulis|masukin|tambahin|tambah|sebesar|senilai|seharga|harga|sejumlah|nominal|catat\s*keluar|catat\s*masuk|pengeluaran\s*hari\s*ini|hari\s*ini|tadi|barusan)\b/gi,
    ' ',
  );
  note = note.replace(/^(?:dan|sama|plus|serta|lalu|trus|terus)\b\s*/i, '');
  note = note.replace(/^[\s,.:;-]+|[\s,.:;-]+$/g, '');
  note = cleanSpaces(note);

  if (!note || /^(dapat|dapet|terima|dikasih|masuk|keluar|pengeluaran|pemasukan)$/i.test(note)) {
    return type === 'income' ? 'Pemasukan uang saku' : 'Pengeluaran harian';
  }
  note = note.replace(/^(dapat|dapet|terima)\s+(?=uang\s*saku|pemasukan|gaji|bonus|kiriman)/i, '');
  return capitalizeFirst(cleanSpaces(note));
}

function splitMultiExpenseSegments(raw: string): string[] {
  const stripped = raw
    .replace(/^(?:tolong\s+)?(?:catat|catetin|tulis|masukin)\s+(?:pengeluaran|pemasukan|jajan|uang\s*saku)\s*[:,-]?\s*/i, '')
    .replace(/^(?:pengeluaran|pemasukan|jajan\s+hari\s+ini)\s*[:]\s*/i, '');

  const delimParts = stripped
    .split(/(?:\s*(?:,(?!\d{3}\b)|;|\n|\+|&)\s*|\s+\b(?:dan|sama|plus|serta|lalu|trus|terus)\b\s+)/i)
    .map((p) => p.trim())
    .filter(Boolean);
  if (delimParts.length > 1) return delimParts;

  const pairRegex = new RegExp(`([^\\d]+?)\\s*(${MONEY_TOKEN_SOURCE})`, 'gi');
  const pairMatches: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = pairRegex.exec(stripped)) !== null) {
    const label = match[1].trim();
    const moneyTok = match[2].trim();
    if (label && parseMoneyToken(moneyTok) !== null) {
      pairMatches.push(`${label} ${moneyTok}`);
    }
  }
  return pairMatches.length > 1 ? pairMatches : [raw];
}

export interface ParsedScheduleTime {
  target: Date;
  matchedFragments: string[];
  hasExplicitTime: boolean;
  isRelative: boolean;
}

export function extractScheduleTime(raw: string, now: Date): ParsedScheduleTime | null {
  const lower = raw.toLowerCase();
  const matchedFragments: string[] = [];

  const compoundRelMatch = lower.match(
    /(?:dalam\s+)?(\d+)\s*(?:jam)\s*(?:dan\s+)?(\d+)\s*(?:menit|mnt)\s*(?:lagi|ke\s*depan)?/i,
  );
  if (compoundRelMatch) {
    const hrs = parseInt(compoundRelMatch[1], 10);
    const mins = parseInt(compoundRelMatch[2], 10);
    return {
      target: new Date(now.getTime() + (hrs * 60 + mins) * 60_000),
      matchedFragments: [compoundRelMatch[0]],
      hasExplicitTime: true,
      isRelative: true,
    };
  }

  const halfHourMatch = lower.match(/\b(?:setengah|stgh|1\/2)\s*jam\s*(?:lagi|ke\s*depan)\b/i);
  if (halfHourMatch) {
    return {
      target: new Date(now.getTime() + 30 * 60_000),
      matchedFragments: [halfHourMatch[0]],
      hasExplicitTime: true,
      isRelative: true,
    };
  }

  const relMatch = lower.match(
    /(?:dalam\s+)?(\d+(?:[.,]\d+)?)\s*(detik|dtk|menit|mnt|min|jam|hari)\s*(?:lagi|ke\s*depan)\b/i,
  );
  if (relMatch) {
    const val = parseFloat(relMatch[1].replace(',', '.'));
    const unit = relMatch[2].toLowerCase();
    const ms =
      unit === 'detik' || unit === 'dtk'
        ? val * 1_000
        : unit === 'jam'
          ? val * 3_600_000
          : unit === 'hari'
            ? val * 86_400_000
            : val * 60_000;
    if (ms > 0) {
      return {
        target: new Date(now.getTime() + ms),
        matchedFragments: [relMatch[0]],
        hasExplicitTime: true,
        isRelative: true,
      };
    }
  }

  const dalamMatch = lower.match(/\bdalam\s+(\d+)\s*(detik|dtk|menit|mnt|jam)\b/i);
  if (dalamMatch) {
    const val = parseInt(dalamMatch[1], 10);
    const unit = dalamMatch[2].toLowerCase();
    const ms =
      unit === 'detik' || unit === 'dtk'
        ? val * 1_000
        : unit === 'jam'
          ? val * 3_600_000
          : val * 60_000;
    return {
      target: new Date(now.getTime() + ms),
      matchedFragments: [dalamMatch[0]],
      hasExplicitTime: true,
      isRelative: true,
    };
  }

  const soonMatch = lower.match(/\b(sebentar|bentar)\s*lagi\b/i);
  if (soonMatch) {
    return {
      target: new Date(now.getTime() + 5 * 60_000),
      matchedFragments: [soonMatch[0]],
      hasExplicitTime: true,
      isRelative: true,
    };
  }

  const target = new Date(now);
  target.setSeconds(0, 0);
  let dateExplicit = false;

  if (/\blusa\b/.test(lower)) {
    target.setDate(now.getDate() + 2);
    matchedFragments.push('lusa');
    dateExplicit = true;
  } else if (/\bbesok\b/.test(lower)) {
    target.setDate(now.getDate() + 1);
    matchedFragments.push('besok');
    dateExplicit = true;
  } else if (/\bhari\s*ini\b/.test(lower)) {
    matchedFragments.push(lower.match(/hari\s*ini/)?.[0] ?? 'hari ini');
    dateExplicit = true;
  } else if (/\bminggu\s*depan\b/.test(lower)) {
    target.setDate(now.getDate() + 7);
    matchedFragments.push('minggu depan');
    dateExplicit = true;
  } else {
    const idDateMatch = lower.match(
      /\b(?:tanggal|tgl\.?\s*)?(\d{1,2})\s+(januari|jan|februari|feb|maret|mar|april|apr|mei|juni|jun|juli|jul|agustus|agu|ags|september|sep|sept|oktober|okt|november|nov|desember|des)(?:\s+(\d{4}))?\b/i,
    );
    if (idDateMatch) {
      const day = parseInt(idDateMatch[1], 10);
      const monthIdx = MONTH_MAP[idDateMatch[2].toLowerCase()];
      let year = idDateMatch[3] ? parseInt(idDateMatch[3], 10) : now.getFullYear();
      if (!idDateMatch[3] && new Date(year, monthIdx, day).getTime() < now.getTime() - 86_400_000) {
        year += 1;
      }
      target.setFullYear(year, monthIdx, day);
      matchedFragments.push(idDateMatch[0]);
      dateExplicit = true;
    } else {
      const slashDateMatch = lower.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
      if (slashDateMatch) {
        const day = parseInt(slashDateMatch[1], 10);
        const month = parseInt(slashDateMatch[2], 10) - 1;
        let year = slashDateMatch[3] ? parseInt(slashDateMatch[3], 10) : now.getFullYear();
        if (year < 100) year += 2000;
        if (month >= 0 && month <= 11 && day >= 1 && day <= 31) {
          target.setFullYear(year, month, day);
          matchedFragments.push(slashDateMatch[0]);
          dateExplicit = true;
        }
      } else {
        const dayMatch = lower.match(/\b(?:hari\s+)?(senin|selasa|rabu|kamis|jumat|jum'at|sabtu|minggu|ahad)\b/i);
        if (dayMatch) {
          const desiredDay = DAY_NAME_MAP[dayMatch[1].toLowerCase()];
          let diff = desiredDay - now.getDay();
          if (diff <= 0) diff += 7;
          target.setDate(now.getDate() + diff);
          matchedFragments.push(dayMatch[0]);
          dateExplicit = true;
        }
      }
    }
  }

  let hours: number | null = null;
  let minutes = 0;
  let period: string | null = null;

  const hhmmMatch = lower.match(
    /\b(?:(?:jam|pukul|pkl\.?)\s*)?([01]?\d|2[0-3])[:.]([0-5]\d)(?:\s*(pagi|siang|sore|malam|mlm|wib|wita|wit))?\b/i,
  );
  if (hhmmMatch) {
    hours = parseInt(hhmmMatch[1], 10);
    minutes = parseInt(hhmmMatch[2], 10);
    period = hhmmMatch[3]?.toLowerCase() ?? null;
    matchedFragments.push(hhmmMatch[0]);
  }

  if (hours === null) {
    const simpleHourMatch = lower.match(
      /\b(?:jam|pukul|pkl\.?)\s*([01]?\d|2[0-3])(?:\s*(pagi|siang|sore|malam|mlm))?\b/i,
    );
    if (simpleHourMatch) {
      hours = parseInt(simpleHourMatch[1], 10);
      minutes = 0;
      period = simpleHourMatch[2]?.toLowerCase() ?? null;
      matchedFragments.push(simpleHourMatch[0]);
    }
  }

  if (hours === null && (dateExplicit || /\b(ingatkan|ingetin|pasang\s*alarm)\b/.test(lower))) {
    if (/\bpagi\b/.test(lower)) { hours = 8; matchedFragments.push('pagi'); }
    else if (/\bsiang\b/.test(lower)) { hours = 12; matchedFragments.push('siang'); }
    else if (/\bsore\b/.test(lower)) { hours = 16; matchedFragments.push('sore'); }
    else if (/\b(malam|mlm)\b/.test(lower)) { hours = 19; matchedFragments.push('malam'); }
  }

  if (hours === null) return null;

  if (period === 'malam' || period === 'mlm') {
    if (hours === 12) hours = 0;
    else if (hours >= 1 && hours <= 11) hours += 12;
  } else if (period === 'sore' && hours >= 1 && hours <= 11) {
    hours += 12;
  } else if (period === 'siang' && hours >= 1 && hours <= 5) {
    hours += 12;
  } else if (period === 'pagi' && hours === 12) {
    hours = 0;
  }

  target.setHours(hours, minutes, 0, 0);
  if (!dateExplicit && target.getTime() <= now.getTime()) {
    target.setDate(target.getDate() + 1);
  }

  return { target, matchedFragments, hasExplicitTime: true, isRelative: false };
}

function tryParseWallet(raw: string, existingWallet: WalletEntry[]): NLPResult | null {
  const lower = raw.toLowerCase();
  const hasReminderLead =
    /\b(ingatkan|ingetin|ingat|alarm|to-?do|task|tugas)\b/.test(lower) &&
    !/\b(catat|uang saku|saldo|pengeluaran|pemasukan)\b/.test(lower);
  const hasRelativeTime =
    /\b(\d+\s*(?:detik|dtk|menit|mnt|jam)\s*(?:lagi|ke\s*depan)|jam\s*\d{1,2}[:.]\d{2})\b/.test(lower);
  if (hasReminderLead || hasRelativeTime) return null;

  const isIncomeGlobal = INCOME_KEYWORDS.some((kw) => lower.includes(kw));
  const isExpenseGlobal = EXPENSE_KEYWORDS.some((kw) => lower.includes(kw));
  const hasExplicitCatat = /\b(catat|catetin|tulis|masukin|tambah)\b/.test(lower);
  const hasMoneyMarker = /\b(rp|ribu|rb|k|jt|juta|ceban|goceng|goban|seceng|uang)\b/i.test(lower);

  const segments = splitMultiExpenseSegments(raw);
  const isMultiCandidate = segments.length > 1;
  if (!isIncomeGlobal && !isExpenseGlobal && !(hasExplicitCatat && hasMoneyMarker) && !isMultiCandidate) {
    return null;
  }

  const prevBalance = existingWallet.reduce(
    (sum, cur) => (cur.type === 'income' ? sum + cur.amount : sum - cur.amount),
    0,
  );

  if (isMultiCandidate) {
    const defaultType: ExpenseType = isIncomeGlobal && !isExpenseGlobal ? 'income' : 'expense';
    const parsedEntries: Array<{ type: ExpenseType; amount: number; note: string }> = [];
    for (const seg of segments) {
      const money = extractMoneyAmount(seg);
      if (!money) continue;
      const entryType = classifyWalletType(seg, defaultType);
      const rawNote = seg.replace(new RegExp(escapeRegex(money.matched), 'i'), ' ');
      parsedEntries.push({
        type: entryType,
        amount: money.amount,
        note: cleanWalletNote(rawNote, entryType),
      });
    }

    if (parsedEntries.length >= 2) {
      const totalExpense = parsedEntries
        .filter((e) => e.type === 'expense')
        .reduce((s, e) => s + e.amount, 0);
      const totalIncome = parsedEntries
        .filter((e) => e.type === 'income')
        .reduce((s, e) => s + e.amount, 0);
      const netChange = totalIncome - totalExpense;
      const updatedBalance = prevBalance + netChange;
      const lines = parsedEntries.map(
        (e) => `• ${e.note} — ${e.type === 'income' ? '+' : '-'}${formatRupiah(e.amount)}`,
      );
      return {
        intent: 'add_wallet_batch',
        reply: `${parsedEntries.length} catatan uang saku sudah disimpan:\n\n${lines.join('\n')}\n\nSisa saldo sekarang: ${formatRupiah(updatedBalance)}.`,
        entries: parsedEntries,
        totalExpense,
        totalIncome,
        netChange,
      };
    }
  }

  const money = extractMoneyAmount(raw);
  if (!money) return null;

  const type = classifyWalletType(raw, isIncomeGlobal && !isExpenseGlobal ? 'income' : 'expense');
  const rawNote = raw.replace(new RegExp(escapeRegex(money.matched), 'i'), ' ');
  const note = cleanWalletNote(rawNote, type);
  const updatedBalance = type === 'income' ? prevBalance + money.amount : prevBalance - money.amount;

  return {
    intent: 'add_wallet',
    reply:
      type === 'income'
        ? `Pemasukan "${note}" sebesar ${formatRupiah(money.amount)} sudah dicatat di Uang Saku. Saldo sekarang: ${formatRupiah(updatedBalance)}.`
        : `Pengeluaran "${note}" sebesar ${formatRupiah(money.amount)} sudah dicatat di Uang Saku. Sisa saldo: ${formatRupiah(updatedBalance)}.`,
    entry: { type, amount: money.amount, note },
  };
}

function tryParseTask(raw: string, now: Date): NLPResult | null {
  const lower = raw.toLowerCase();
  if (/\b(timer|pomodoro|fokus belajar|istirahat dulu|stop timer|jeda timer|reset timer)\b/.test(lower)) {
    return null;
  }

  const parsed = extractScheduleTime(raw, now);
  if (!parsed) return null;

  let title = raw;
  for (const frag of parsed.matchedFragments) {
    title = title.replace(new RegExp(escapeRegex(frag), 'i'), ' ');
  }
  title = title.replace(
    /\b(tolong|bisa|dong|ya|yah|deh|sih|nih|please|pls|ingatkan\s+saya|ingatkan\s+aku|ingetin\s+aku|ingatkan|ingetin|ingat|buatkan\s+task|buat\s+task|tambah\s+task|pasang\s+alarm|alarm|reminder|pengingat|to-?do|untuk|buat|nanti|ntar|pas|pada|di|saat|supaya|biar|gw|gue|aku|saya)\b/gi,
    ' ',
  );
  title = cleanSpaces(title.replace(/^[\s,.:;!?-]+|[\s,.:;!?-]+$/g, ''));
  title = title.length >= 2 ? capitalizeFirst(title) : 'Task terjadwal';

  const dateStr = toLocalDateStr(parsed.target);
  const timeStr = toLocalTimeStr(parsed.target);
  const dateLabel = formatShortIndonesianDate(dateStr);
  const exactDisplay = `${dateLabel}, ${timeStr}`;

  return {
    intent: 'add_task',
    reply: `Task "${title}" sudah masuk ke To-Do List dengan tenggat ${exactDisplay}. Pengingat akan berbunyi tepat waktu.`,
    task: {
      title,
      deadlineMs: parsed.target.getTime(),
      dateStr,
      timeStr,
      reminders: [
        {
          id: `rem_${Date.now()}`,
          unit: 'minute',
          value: 0,
          fireAt: parsed.target.getTime(),
        },
      ],
    },
  };
}

function tryParseTimer(raw: string): NLPResult | null {
  const lower = raw.toLowerCase();
  if (/\b(jeda|pause|berhenti|stop)\b/.test(lower) && /\b(timer|fokus|pomodoro|belajar)\b/.test(lower)) {
    return {
      intent: 'timer_control',
      action: 'pause',
      reply: 'Timer fokus dijeda. Lanjutkan lagi saat sudah siap.',
    };
  }
  if (/\b(reset|ulang|ulangi)\b/.test(lower) && /\b(timer|fokus|pomodoro|belajar)\b/.test(lower)) {
    return {
      intent: 'timer_control',
      action: 'reset',
      reply: 'Timer fokus direset ke durasi awal.',
    };
  }

  const isTimerRequest =
    /\b(timer|pomodoro|mode\s*fokus|fokus\s*belajar|mulai\s*fokus|mulai\s*belajar|istirahat\s*\d+\s*menit)\b/.test(lower);
  if (!isTimerRequest) return null;

  if (/\bistirahat\b/.test(lower)) {
    const isLong = /\b(15|panjang)\b/.test(lower);
    const mode: TimerMode = isLong ? 'long_break' : 'short_break';
    const mins = isLong ? 15 : 5;
    return {
      intent: 'timer_control',
      action: 'set_mode',
      mode,
      durationMinutes: mins,
      reply: `Mode istirahat ${mins} menit dimulai. Rehat sejenak ya.`,
    };
  }

  const customMinMatch = lower.match(/(\d{1,3})\s*(?:menit|mnt|min)/);
  const mins = customMinMatch
    ? Math.max(1, Math.min(120, parseInt(customMinMatch[1], 10)))
    : 25;

  return {
    intent: 'timer_control',
    action: 'start',
    mode: 'focus',
    durationMinutes: mins,
    reply: `Timer fokus ${mins} menit dimulai sekarang. Selamat belajar.`,
  };
}

export function processLocalNLP(
  input: string,
  tasks: PersonalTask[],
  wallet: WalletEntry[],
  now = new Date(),
): NLPResult {
  const raw = cleanSpaces(input);
  const lower = raw.toLowerCase();

  if (/\b(tes|test|coba|simulasi)\s*(alarm|peringatan|notif|notifikasi|bunyi|ding)\b/.test(lower)) {
    return {
      intent: 'test_alarm',
      reply: 'Tes alarm sedang dibunyikan. Tekan Tutup pada pop-up untuk menghentikannya.',
    };
  }

  if (/\b(hapus|batalkan|batalin|cancel|delete)\s+(task|to-?do|pengingat|alarm)\s*(terakhir|barusan|tadi)\b/.test(lower)) {
    return { intent: 'delete_last_task', reply: '' };
  }

  if (
    /\b(cek|lihat|tampilkan|daftar|list|apa\s*saja|ada\s*apa)\b/.test(lower) &&
    /\b(task|to-?do|pengingat|alarm|tugas)\b/.test(lower)
  ) {
    const active = tasks
      .filter((t) => !t.completed)
      .sort((a, b) => (a.deadlineMs ?? Infinity) - (b.deadlineMs ?? Infinity));
    if (active.length === 0) {
      return {
        intent: 'query_tasks',
        reply: 'Belum ada task aktif di To-Do List saat ini.',
      };
    }
    const preview = active
      .slice(0, 5)
      .map((item, idx) => {
        const due = item.deadlineMs
          ? ` (${formatShortIndonesianDate(toLocalDateStr(new Date(item.deadlineMs)))}, ${formatShortTime(item.deadlineMs)})`
          : '';
        return `${idx + 1}. ${item.title}${due}`;
      })
      .join('\n');
    return {
      intent: 'query_tasks',
      reply: `Ada ${active.length} task aktif di To-Do List:\n${preview}`,
    };
  }

  if (
    /\b(cek|lihat|berapa|sisa|total|rekap|ringkasan)\b/.test(lower) &&
    /\b(saldo|uang|duit|pengeluaran|pemasukan|saku|jajan)\b/.test(lower)
  ) {
    const totalIncome = wallet.filter((w) => w.type === 'income').reduce((a, c) => a + c.amount, 0);
    const totalExpense = wallet.filter((w) => w.type === 'expense').reduce((a, c) => a + c.amount, 0);
    const balance = totalIncome - totalExpense;
    if (wallet.length === 0) {
      return {
        intent: 'query_wallet',
        reply: 'Belum ada catatan di Uang Saku. Coba tulis "Dapat uang saku 50rb".',
      };
    }
    return {
      intent: 'query_wallet',
      reply: `Ringkasan uang sakumu saat ini:\n• Sisa saldo: ${formatRupiah(balance)}\n• Total pemasukan: ${formatRupiah(totalIncome)}\n• Total pengeluaran: ${formatRupiah(totalExpense)}`,
    };
  }

  const timerRes = tryParseTimer(raw);
  if (timerRes) return timerRes;

  const taskRes = tryParseTask(raw, now);
  if (taskRes) return taskRes;

  const walletRes = tryParseWallet(raw, wallet);
  if (walletRes) return walletRes;

  return { intent: 'chat', reply: '' };
}
