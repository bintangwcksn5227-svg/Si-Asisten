import crypto from 'crypto';
import express, { Router, type Request, type Response } from 'express';
import fs from 'fs';
import { checkUserInput, SELF_HARM_SUPPORT_MESSAGE } from '../shared/safety.ts';
import {
  generateProfileToken,
  hashToken,
  mapProfileRow,
  requireProfile,
  timingSafeHexEqual,
  validateDisplayName,
  type AuthedRequest,
} from './auth.ts';
import {
  checkRateLimit,
  createNotification,
  db,
  generateUniquePublicId,
  makeId,
  resolveSafeUploadPath,
  runTransaction,
} from './db.ts';

export const apiRouter = Router();

const ALLOWED_THEMES = new Set(['dark', 'light', 'blue', 'purple', 'green']);
const ALLOWED_PRIORITIES = new Set(['low', 'medium', 'high']);
const INVITE_LINK_TTL_MS = 24 * 60 * 60 * 1000; // 24 jam

const AUDIO_MAGIC_VALIDATORS: Array<{ mime: string; ext: string; check: (b: Buffer) => boolean }> = [
  {
    mime: 'audio/mpeg',
    ext: '.mp3',
    check: (b) =>
      (b.length >= 3 && b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) ||
      (b.length >= 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0),
  },
  {
    mime: 'audio/wav',
    ext: '.wav',
    check: (b) =>
      b.length >= 12 &&
      b.subarray(0, 4).toString('ascii') === 'RIFF' &&
      b.subarray(8, 12).toString('ascii') === 'WAVE',
  },
  {
    mime: 'audio/ogg',
    ext: '.ogg',
    check: (b) => b.length >= 4 && b.subarray(0, 4).toString('ascii') === 'OggS',
  },
];

const PROOF_MAGIC_VALIDATORS: Array<{ mime: string; ext: string; check: (b: Buffer) => boolean }> = [
  {
    mime: 'image/png',
    ext: '.png',
    check: (b) =>
      b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  },
  {
    mime: 'image/jpeg',
    ext: '.jpg',
    check: (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  {
    mime: 'image/webp',
    ext: '.webp',
    check: (b) =>
      b.length >= 12 &&
      b.subarray(0, 4).toString('ascii') === 'RIFF' &&
      b.subarray(8, 12).toString('ascii') === 'WEBP',
  },
  {
    mime: 'image/gif',
    ext: '.gif',
    check: (b) =>
      b.length >= 6 &&
      (b.subarray(0, 6).toString('ascii') === 'GIF87a' ||
        b.subarray(0, 6).toString('ascii') === 'GIF89a'),
  },
  {
    mime: 'application/pdf',
    ext: '.pdf',
    check: (b) => b.length >= 5 && b.subarray(0, 5).toString('ascii') === '%PDF-',
  },
];

function getClientIp(req: Request): string {
  const fwd = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim();
  return fwd || req.ip || req.socket.remoteAddress || 'unknown';
}

function sendRateLimit429(res: Response, retryAfterSec: number, message?: string) {
  res.setHeader('Retry-After', String(retryAfterSec));
  res.status(429).json({
    error: message ?? `Terlalu banyak permintaan. Coba lagi dalam ${retryAfterSec} detik.`,
    retryAfterSec,
  });
}

function safeParseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function sanitizeText(raw: unknown, maxLen: number): string {
  // Strip ASCII control chars except newline/tab; React handles HTML escaping on render
  return String(raw ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

function sanitizeReminders(
  raw: unknown,
  deadlineMs: number | null,
  requireFuture: boolean,
):
  | { ok: true; reminders: Array<{ id: string; unit: string; value: number; fireAt: number }> }
  | { ok: false; error: string } {
  if (!Array.isArray(raw) || raw.length === 0) {
    return { ok: true, reminders: [] };
  }
  if (!deadlineMs || !Number.isFinite(deadlineMs)) {
    return { ok: false, error: 'Tenggat wajib diisi jika pengingat diaktifkan.' };
  }
  const now = Date.now();
  const unitMs: Record<string, number> = {
    minute: 60_000,
    hour: 3_600_000,
    day: 86_400_000,
    month: 30 * 86_400_000,
  };

  const out: Array<{ id: string; unit: string; value: number; fireAt: number }> = [];
  for (const item of raw.slice(0, 10)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const unit = String(obj.unit ?? 'minute');
    const value = Math.max(0, Math.floor(Number(obj.value ?? 0)));
    if (!(unit in unitMs)) continue;
    const computedFireAt =
      typeof obj.fireAt === 'number' && Number.isFinite(obj.fireAt) && value === 0
        ? obj.fireAt
        : deadlineMs - value * unitMs[unit];
    if (requireFuture && computedFireAt < now - 5_000) {
      return { ok: false, error: 'Waktu pengingat tidak boleh lebih awal dari saat ini.' };
    }
    out.push({
      id: typeof obj.id === 'string' && obj.id ? obj.id.slice(0, 48) : makeId('rem'),
      unit,
      value,
      fireAt: computedFireAt,
    });
  }
  return { ok: true, reminders: out };
}

function getCollabAccess(taskId: string, userId: string): {
  exists: boolean;
  task?: Record<string, unknown>;
  isCreator: boolean;
  isAcceptedMember: boolean;
  memberStatus: string | null;
} {
  const task = db.prepare('SELECT * FROM collab_tasks WHERE id = ?').get(taskId) as
    | Record<string, unknown>
    | undefined;
  if (!task) {
    return { exists: false, isCreator: false, isAcceptedMember: false, memberStatus: null };
  }
  const isCreator = String(task.creator_id) === userId;
  if (isCreator) {
    return { exists: true, task, isCreator: true, isAcceptedMember: true, memberStatus: 'accepted' };
  }
  const member = db
    .prepare('SELECT status FROM collab_members WHERE task_id = ? AND user_id = ?')
    .get(taskId, userId) as { status: string } | undefined;
  const status = member?.status ?? null;
  return {
    exists: true,
    task,
    isCreator: false,
    isAcceptedMember: status === 'accepted',
    memberStatus: status,
  };
}

function buildCollabTaskDetail(taskRow: Record<string, unknown>, viewerUserId: string) {
  const taskId = String(taskRow.id);
  const creatorRow = db
    .prepare('SELECT id, public_id, display_name, username FROM users WHERE id = ?')
    .get(String(taskRow.creator_id)) as Record<string, unknown> | undefined;

  const membersRaw = db
    .prepare(
      `SELECT m.*, u.public_id, u.display_name, u.username
       FROM collab_members m
       JOIN users u ON u.id = m.user_id
       WHERE m.task_id = ?
       ORDER BY m.role = 'creator' DESC, m.invited_at ASC`,
    )
    .all(taskId);

  const subtasksRaw = db
    .prepare(
      `SELECT s.*, u.display_name as submitter_name, u.public_id as submitter_public_id
       FROM collab_subtasks s
       LEFT JOIN users u ON u.id = s.submitted_by
       WHERE s.task_id = ?
       ORDER BY s.created_at ASC`,
    )
    .all(taskId);

  const moneyRaw = db
    .prepare('SELECT * FROM collab_shared_money WHERE task_id = ? ORDER BY created_at DESC')
    .all(taskId);

  const commentsRaw = db
    .prepare('SELECT * FROM collab_comments WHERE task_id = ? ORDER BY created_at ASC')
    .all(taskId);

  const totalSubtasks = subtasksRaw.length;
  const approvedSubtasks = subtasksRaw.filter((s) => String(s.status) === 'approved').length;
  const progressPct = totalSubtasks > 0 ? Math.round((approvedSubtasks / totalSubtasks) * 100) : 0;

  let totalIncome = 0;
  let totalExpense = 0;
  for (const m of moneyRaw) {
    const amt = Number(m.amount);
    if (String(m.type) === 'income') totalIncome += amt;
    else totalExpense += amt;
  }

  return {
    id: taskId,
    creatorId: String(taskRow.creator_id),
    isCreator: String(taskRow.creator_id) === viewerUserId,
    creator: creatorRow
      ? {
          id: String(creatorRow.id),
          publicId: String(creatorRow.public_id),
          displayName: String(creatorRow.display_name),
        }
      : null,
    title: String(taskRow.title),
    description: String(taskRow.description ?? ''),
    priority: String(taskRow.priority ?? 'medium'),
    deadlineMs:
      taskRow.deadline_ms !== null && taskRow.deadline_ms !== undefined
        ? Number(taskRow.deadline_ms)
        : null,
    requireProof: Number(taskRow.require_proof) === 1,
    reminders: safeParseJson<Array<{ id: string; unit: string; value: number; fireAt: number }>>(
      taskRow.reminders_json,
      [],
    ),
    progressPct,
    totalSubtasks,
    approvedSubtasks,
    createdAt: Number(taskRow.created_at),
    updatedAt: Number(taskRow.updated_at),
    members: membersRaw.map((m) => ({
      userId: String(m.user_id),
      publicId: String(m.public_id),
      displayName: String(m.display_name),
      role: String(m.role),
      status: String(m.status),
      invitedAt: Number(m.invited_at),
      respondedAt: m.responded_at ? Number(m.responded_at) : null,
      removedAt: m.removed_at ? Number(m.removed_at) : null,
    })),
    subtasks: subtasksRaw.map((s) => ({
      id: String(s.id),
      title: String(s.title),
      assigneeId: s.assignee_id ? String(s.assignee_id) : null,
      status: String(s.status),
      submittedBy: s.submitted_by ? String(s.submitted_by) : null,
      submitterName: s.submitter_name ? String(s.submitter_name) : null,
      submittedAt: s.submitted_at ? Number(s.submitted_at) : null,
      proofType: s.proof_type ? String(s.proof_type) : null,
      proofUrl: s.proof_url ? String(s.proof_url) : null,
      proofFile: s.proof_file ? String(s.proof_file) : null,
      proofName: s.proof_name ? String(s.proof_name) : null,
      proofNote: s.proof_note ? String(s.proof_note) : null,
      reviewedBy: s.reviewed_by ? String(s.reviewed_by) : null,
      reviewedAt: s.reviewed_at ? Number(s.reviewed_at) : null,
      rejectReason: s.reject_reason ? String(s.reject_reason) : null,
      createdAt: Number(s.created_at),
      updatedAt: Number(s.updated_at),
    })),
    sharedMoney: {
      totalIncome,
      totalExpense,
      balance: totalIncome - totalExpense,
      entries: moneyRaw.map((m) => ({
        id: String(m.id),
        taskId,
        type: String(m.type),
        amount: Number(m.amount),
        note: String(m.note),
        contributorName: String(m.contributor_name ?? ''),
        contributorUserId: m.contributor_user_id ? String(m.contributor_user_id) : null,
        createdBy: String(m.created_by),
        createdAt: Number(m.created_at),
        updatedAt: Number(m.updated_at),
      })),
    },
    comments: commentsRaw.map((c) => ({
      id: String(c.id),
      userId: String(c.user_id),
      authorName: String(c.author_name),
      text: String(c.text),
      createdAt: Number(c.created_at),
    })),
  };
}

// =========================================================
// LAZY DEVICE IDENTITY ROUTES (NO FORM / NO USERNAME)
// =========================================================
apiRouter.post('/device/register', (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const rl = checkRateLimit(`device_reg:${ip}`, 15, 60 * 60_000);
  if (!rl.allowed) {
    sendRateLimit429(
      res,
      rl.retryAfterSec,
      `Batas pendaftaran perangkat tercapai. Coba lagi dalam ${rl.retryAfterSec} detik.`,
    );
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const nameCheck = validateDisplayName(String(body.displayName ?? ''));
  if (!nameCheck.valid) {
    res.status(400).json({ error: nameCheck.message });
    return;
  }

  const rawToken = String(body.token ?? '').trim();
  const validClientToken = rawToken.length >= 22 && rawToken.length <= 200;
  const finalToken = validClientToken ? rawToken : generateProfileToken();
  const tokenHash = hashToken(finalToken);

  // Idempotent return if this token is already registered
  const existingByToken = db
    .prepare('SELECT * FROM users WHERE token_hash = ?')
    .get(tokenHash) as Record<string, unknown> | undefined;
  if (existingByToken) {
    if (String(existingByToken.display_name) !== nameCheck.normalized) {
      db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(
        nameCheck.normalized,
        String(existingByToken.id),
      );
      existingByToken.display_name = nameCheck.normalized;
    }
    res.json({
      ok: true,
      device: mapProfileRow(existingByToken),
      publicId: String(existingByToken.public_id),
      token: finalToken,
    });
    return;
  }

  let publicId = String(body.publicId ?? '').trim().toUpperCase();
  const validPublicId = /^SP-\d{7}$/.test(publicId);
  if (!validPublicId || db.prepare('SELECT 1 FROM users WHERE public_id = ?').get(publicId)) {
    publicId = generateUniquePublicId();
  }

  const userId = makeId('dev');
  const internalHandle = `dev_${publicId.toLowerCase().replace(/[^a-z0-9]/g, '')}_${crypto.randomBytes(3).toString('hex')}`;
  const now = Date.now();

  db.prepare(
    `INSERT INTO users (id, public_id, display_name, username, token_hash, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(userId, publicId, nameCheck.normalized, internalHandle, tokenHash, now);

  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>;
  res.status(201).json({
    ok: true,
    device: mapProfileRow(row),
    publicId,
    token: finalToken,
  });
});

apiRouter.post('/device/verify-import', (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const rl = checkRateLimit(`device_import:${ip}`, 15, 15 * 60_000);
  if (!rl.allowed) {
    sendRateLimit429(res, rl.retryAfterSec);
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const publicId = String(body.publicId ?? '').trim().toUpperCase();
  const token = String(body.token ?? '').trim();

  if (!/^SP-\d{7}$/.test(publicId) || token.length < 22 || token.length > 200) {
    res.status(400).json({ error: 'Berkas cadangan tidak valid.' });
    return;
  }

  const tokenHash = hashToken(token);
  const row = db.prepare('SELECT * FROM users WHERE public_id = ?').get(publicId) as
    | Record<string, unknown>
    | undefined;

  if (!row || !timingSafeHexEqual(String(row.token_hash), tokenHash)) {
    res.status(401).json({ error: 'Kunci akses collab tidak ditemukan atau tidak cocok.' });
    return;
  }

  res.json({
    ok: true,
    device: mapProfileRow(row),
  });
});

apiRouter.get('/device/me', requireProfile, (req: AuthedRequest, res: Response) => {
  res.json({ device: req.profile });
});

apiRouter.patch('/device/me', requireProfile, (req: AuthedRequest, res: Response) => {
  const profile = req.profile!;
  const body = (req.body ?? {}) as Record<string, unknown>;

  let displayName = profile.displayName;
  if (body.displayName !== undefined) {
    const check = validateDisplayName(String(body.displayName ?? ''));
    if (!check.valid) {
      res.status(400).json({ error: check.message });
      return;
    }
    displayName = check.normalized;
  }

  const theme =
    typeof body.theme === 'string' && ALLOWED_THEMES.has(body.theme) ? body.theme : profile.theme;
  const soundscapeVol =
    typeof body.soundscapeVol === 'number' && Number.isFinite(body.soundscapeVol)
      ? Math.max(0, Math.min(1, body.soundscapeVol))
      : profile.soundscapeVol;
  const alarmSoundId =
    typeof body.alarmSoundId === 'string' && /^[a-z0-9_-]{2,32}$/i.test(body.alarmSoundId)
      ? body.alarmSoundId
      : profile.alarmSoundId;

  db.prepare(
    `UPDATE users SET display_name = ?, theme = ?, soundscape_vol = ?, alarm_sound_id = ?
     WHERE id = ?`,
  ).run(displayName, theme, soundscapeVol, alarmSoundId, profile.id);

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(profile.id) as Record<
    string,
    unknown
  >;
  res.json({ ok: true, device: mapProfileRow(updated) });
});

apiRouter.delete('/device/me', requireProfile, (req: AuthedRequest, res: Response) => {
  const profile = req.profile!;

  runTransaction(() => {
    // Beri tahu anggota collab yang task-nya akan dihapus karena pembuat menghapus profil
    const ownedTasks = db
      .prepare('SELECT id, title FROM collab_tasks WHERE creator_id = ?')
      .all(profile.id) as Array<{ id: string; title: string }>;
    for (const task of ownedTasks) {
      const members = db
        .prepare("SELECT user_id FROM collab_members WHERE task_id = ? AND user_id != ? AND status = 'accepted'")
        .all(task.id, profile.id) as Array<{ user_id: string }>;
      for (const m of members) {
        createNotification(
          m.user_id,
          'member_removed',
          'Task Collab Ditutup',
          `Pembuat (${profile.displayName} · ${profile.publicId}) menghapus profil sehingga task "${task.title}" beserta Uang Bersama di dalamnya telah ditutup.`,
          null,
        );
      }
    }

    // Beri tahu pembuat task collab orang lain tempat pengguna menjadi anggota
    const joinedTasks = db
      .prepare(
        `SELECT t.id, t.title, t.creator_id
         FROM collab_members m
         JOIN collab_tasks t ON t.id = m.task_id
         WHERE m.user_id = ? AND t.creator_id != ? AND m.status = 'accepted'`,
      )
      .all(profile.id, profile.id) as Array<{ id: string; title: string; creator_id: string }>;
    for (const jt of joinedTasks) {
      createNotification(
        jt.creator_id,
        'member_left',
        'Anggota Menghapus Profil',
        `${profile.displayName} (${profile.publicId}) keluar dari "${jt.title}" karena menghapus profil. Riwayat kontribusinya tetap tersimpan.`,
        jt.id,
      );
    }

    // Hapus berkas alarm kustom milik profil ini
    if (profile.customAlarmFile) {
      const oldPath = resolveSafeUploadPath(profile.customAlarmFile);
      if (oldPath && fs.existsSync(oldPath)) {
        try {
          fs.unlinkSync(oldPath);
        } catch {
          // Ignore cleanup error
        }
      }
      db.prepare('DELETE FROM uploaded_files WHERE filename = ? AND owner_user_id = ?').run(
        profile.customAlarmFile,
        profile.id,
      );
    }

    db.prepare('DELETE FROM users WHERE id = ?').run(profile.id);
  });

  res.json({ ok: true });
});

// =========================================================
// ALARM AUDIO & UPLOADED PROOF FILES (TOKEN PROTECTED)
// =========================================================
apiRouter.post(
  '/settings/alarm-audio',
  requireProfile,
  express.json({ limit: '4mb' }),
  (req: AuthedRequest, res: Response) => {
    const profile = req.profile!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawBase64 = typeof body.dataBase64 === 'string' ? body.dataBase64 : '';
    const originalName = sanitizeText(body.originalName ?? 'alarm-custom', 80) || 'alarm-custom';

    if (!rawBase64) {
      res.status(400).json({ error: 'Berkas suara tidak boleh kosong.' });
      return;
    }

    const cleanedB64 = rawBase64.replace(/^data:[^;]+;base64,/i, '');
    const buffer = Buffer.from(cleanedB64, 'base64');
    if (buffer.length === 0) {
      res.status(400).json({ error: 'Berkas suara tidak valid.' });
      return;
    }
    if (buffer.length > 2 * 1024 * 1024) {
      res.status(413).json({ error: 'Ukuran berkas suara maksimal 2 MB.' });
      return;
    }

    const matched = AUDIO_MAGIC_VALIDATORS.find((v) => v.check(buffer));
    if (!matched) {
      res.status(400).json({ error: 'Format suara harus berupa MP3, WAV, atau OGG yang valid.' });
      return;
    }

    const filename = `alarm_${crypto.randomBytes(12).toString('hex')}${matched.ext}`;
    const targetPath = resolveSafeUploadPath(filename);
    if (!targetPath) {
      res.status(400).json({ error: 'Nama berkas tidak valid.' });
      return;
    }

    fs.writeFileSync(targetPath, buffer);

    if (profile.customAlarmFile) {
      const oldPath = resolveSafeUploadPath(profile.customAlarmFile);
      if (oldPath && fs.existsSync(oldPath)) {
        try {
          fs.unlinkSync(oldPath);
        } catch {
          // Ignore
        }
      }
      db.prepare('DELETE FROM uploaded_files WHERE filename = ? AND owner_user_id = ?').run(
        profile.customAlarmFile,
        profile.id,
      );
    }

    db.prepare(
      'INSERT INTO uploaded_files (filename, owner_user_id, scope, task_id, mime_type, original_name, size_bytes, created_at) VALUES (?, ?, ?, NULL, ?, ?, ?, ?)',
    ).run(filename, profile.id, 'alarm', matched.mime, originalName, buffer.length, Date.now());

    db.prepare(
      'UPDATE users SET custom_alarm_file = ?, custom_alarm_name = ?, alarm_sound_id = ? WHERE id = ?',
    ).run(filename, originalName, 'custom', profile.id);

    res.json({
      ok: true,
      filename,
      originalName,
      url: `/api/uploads/${filename}`,
    });
  },
);

apiRouter.delete('/settings/alarm-audio', requireProfile, (req: AuthedRequest, res: Response) => {
  const profile = req.profile!;
  if (profile.customAlarmFile) {
    const oldPath = resolveSafeUploadPath(profile.customAlarmFile);
    if (oldPath && fs.existsSync(oldPath)) {
      try {
        fs.unlinkSync(oldPath);
      } catch {
        // Ignore
      }
    }
    db.prepare('DELETE FROM uploaded_files WHERE filename = ? AND owner_user_id = ?').run(
      profile.customAlarmFile,
      profile.id,
    );
  }
  db.prepare(
    "UPDATE users SET custom_alarm_file = NULL, custom_alarm_name = NULL, alarm_sound_id = 'plankton' WHERE id = ?",
  ).run(profile.id);
  res.json({ ok: true });
});

apiRouter.get('/uploads/:filename', requireProfile, (req: AuthedRequest, res: Response) => {
  const profile = req.profile!;
  const filename = String(req.params.filename ?? '');
  const meta = db.prepare('SELECT * FROM uploaded_files WHERE filename = ?').get(filename) as
    | {
        filename: string;
        owner_user_id: string;
        scope: string;
        task_id: string | null;
        mime_type: string;
        original_name: string;
      }
    | undefined;

  if (!meta) {
    res.status(404).json({ error: 'Berkas tidak ditemukan.' });
    return;
  }

  if (meta.scope === 'alarm') {
    if (meta.owner_user_id !== profile.id) {
      res.status(403).json({ error: 'Tidak memiliki izin mengakses berkas ini.' });
      return;
    }
  } else if (meta.scope === 'proof' && meta.task_id) {
    const access = getCollabAccess(meta.task_id, profile.id);
    if (!access.isAcceptedMember) {
      res.status(403).json({ error: 'Tidak memiliki izin mengakses bukti task ini.' });
      return;
    }
  } else if (meta.owner_user_id !== profile.id) {
    res.status(403).json({ error: 'Tidak memiliki izin mengakses berkas ini.' });
    return;
  }

  const resolved = resolveSafeUploadPath(meta.filename);
  if (!resolved || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Berkas tidak ditemukan.' });
    return;
  }

  res.setHeader('Content-Type', meta.mime_type);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.sendFile(resolved);
});

// =========================================================
// COLLAB TASKS (STRICT SERVER-SIDE AUTHORIZATION)
// =========================================================
apiRouter.get('/collab/users/search', requireProfile, (req: AuthedRequest, res: Response) => {
  const profile = req.profile!;
  const ip = getClientIp(req);
  const rl = checkRateLimit(`search_u:${profile.id}`, 30, 60_000);
  const rlIp = checkRateLimit(`search_ip:${ip}`, 60, 60_000);
  if (!rl.allowed || !rlIp.allowed) {
    sendRateLimit429(res, Math.max(rl.retryAfterSec, rlIp.retryAfterSec));
    return;
  }

  const q = String(req.query.q ?? '').trim();
  if (q.length < 2) {
    res.json({ users: [] });
    return;
  }
  const like = `%${q.toLowerCase()}%`;
  const rows = db
    .prepare(
      `SELECT id, public_id, display_name
       FROM users
       WHERE id != ? AND (LOWER(public_id) LIKE ? OR LOWER(display_name) LIKE ?)
       LIMIT 12`,
    )
    .all(profile.id, like, like);

  res.json({
    users: rows.map((r) => ({
      id: String(r.id),
      publicId: String(r.public_id),
      displayName: String(r.display_name),
    })),
  });
});

apiRouter.get('/collab/tasks', requireProfile, (req: AuthedRequest, res: Response) => {
  const profile = req.profile!;
  const taskRows = db
    .prepare(
      `SELECT DISTINCT t.*
       FROM collab_tasks t
       LEFT JOIN collab_members m ON m.task_id = t.id AND m.user_id = ?
       WHERE t.creator_id = ? OR m.status = 'accepted'
       ORDER BY t.updated_at DESC`,
    )
    .all(profile.id, profile.id);

  // Pending invites ONLY expose minimal metadata (NO subtasks, description, money, comments)
  const pendingInvites = db
    .prepare(
      `SELECT m.task_id, m.status, m.invited_at, t.title, u.display_name as creator_name, u.public_id as creator_public_id
       FROM collab_members m
       JOIN collab_tasks t ON t.id = m.task_id
       JOIN users u ON u.id = t.creator_id
       WHERE m.user_id = ? AND m.status = 'pending'
       ORDER BY m.invited_at DESC`,
    )
    .all(profile.id);

  res.json({
    tasks: taskRows.map((row) => buildCollabTaskDetail(row, profile.id)),
    invites: pendingInvites.map((inv) => ({
      taskId: String(inv.task_id),
      title: String(inv.title),
      status: String(inv.status),
      creatorName: String(inv.creator_name),
      creatorPublicId: String(inv.creator_public_id),
      invitedAt: Number(inv.invited_at),
    })),
  });
});

apiRouter.post('/collab/tasks', requireProfile, (req: AuthedRequest, res: Response) => {
  const profile = req.profile!;
  const ip = getClientIp(req);
  const rlTok = checkRateLimit(`clb_create_u:${profile.id}`, 15, 15 * 60_000);
  const rlIp = checkRateLimit(`clb_create_ip:${ip}`, 30, 15 * 60_000);
  if (!rlTok.allowed || !rlIp.allowed) {
    sendRateLimit429(
      res,
      Math.max(rlTok.retryAfterSec, rlIp.retryAfterSec),
      `Batas pembuatan task collab tercapai. Coba lagi dalam ${Math.max(rlTok.retryAfterSec, rlIp.retryAfterSec)} detik.`,
    );
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const title = sanitizeText(body.title, 140);
  if (!title) {
    res.status(400).json({ error: 'Judul task collab wajib diisi.' });
    return;
  }
  const description = sanitizeText(body.description, 1500);
  const priorityRaw = String(body.priority ?? 'medium').toLowerCase();
  const priority = ALLOWED_PRIORITIES.has(priorityRaw) ? priorityRaw : 'medium';
  const deadlineMs =
    typeof body.deadlineMs === 'number' && Number.isFinite(body.deadlineMs) && body.deadlineMs > 0
      ? body.deadlineMs
      : null;
  const requireProof = body.requireProof ? 1 : 0;

  const remCheck = sanitizeReminders(body.reminders, deadlineMs, true);
  if (!remCheck.ok) {
    res.status(400).json({ error: remCheck.error });
    return;
  }

  const taskId = makeId('clb');
  const now = Date.now();
  const initialSubtasks = Array.isArray(body.subtasks) ? body.subtasks.slice(0, 30) : [];

  runTransaction(() => {
    db.prepare(
      `INSERT INTO collab_tasks (id, creator_id, title, description, priority, deadline_ms, require_proof, reminders_json, archived, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    ).run(
      taskId,
      profile.id,
      title,
      description,
      priority,
      deadlineMs,
      requireProof,
      JSON.stringify(remCheck.reminders),
      now,
      now,
    );

    db.prepare(
      `INSERT INTO collab_members (id, task_id, user_id, role, status, invited_by, invited_at, responded_at, removed_at)
       VALUES (?, ?, ?, 'creator', 'accepted', ?, ?, ?, NULL)`,
    ).run(makeId('mem'), taskId, profile.id, profile.id, now, now);

    for (const st of initialSubtasks) {
      const stTitle = sanitizeText(st, 160);
      if (!stTitle) continue;
      db.prepare(
        `INSERT INTO collab_subtasks (id, task_id, title, status, created_at, updated_at)
         VALUES (?, ?, ?, 'todo', ?, ?)`,
      ).run(makeId('sub'), taskId, stTitle, now, now);
    }
  });

  const saved = db.prepare('SELECT * FROM collab_tasks WHERE id = ?').get(taskId) as Record<
    string,
    unknown
  >;
  res.status(201).json({ task: buildCollabTaskDetail(saved, profile.id) });
});

apiRouter.get('/collab/tasks/:id', requireProfile, (req: AuthedRequest, res: Response) => {
  const profile = req.profile!;
  const access = getCollabAccess(String(req.params.id), profile.id);
  if (!access.exists) {
    res.status(404).json({ error: 'Task collab tidak ditemukan.' });
    return;
  }
  if (!access.isAcceptedMember) {
    res.status(403).json({
      error:
        access.memberStatus === 'pending'
          ? 'Terima undangan terlebih dahulu untuk melihat isi task ini.'
          : 'Kamu tidak memiliki izin untuk membuka task ini.',
    });
    return;
  }
  res.json({ task: buildCollabTaskDetail(access.task!, profile.id) });
});

apiRouter.patch('/collab/tasks/:id', requireProfile, (req: AuthedRequest, res: Response) => {
  const profile = req.profile!;
  const taskId = String(req.params.id);
  const access = getCollabAccess(taskId, profile.id);
  if (!access.exists) {
    res.status(404).json({ error: 'Task collab tidak ditemukan.' });
    return;
  }
  if (!access.isCreator) {
    res.status(403).json({ error: 'Hanya pembuat task yang dapat mengubah detail task collab.' });
    return;
  }
  const existing = access.task!;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const title =
    typeof body.title === 'string' && sanitizeText(body.title, 140)
      ? sanitizeText(body.title, 140)
      : String(existing.title);
  const description =
    typeof body.description === 'string'
      ? sanitizeText(body.description, 1500)
      : String(existing.description ?? '');
  const priorityRaw =
    typeof body.priority === 'string' ? body.priority.toLowerCase() : String(existing.priority);
  const priority = ALLOWED_PRIORITIES.has(priorityRaw) ? priorityRaw : String(existing.priority);
  const deadlineMs =
    body.deadlineMs === null
      ? null
      : typeof body.deadlineMs === 'number' && Number.isFinite(body.deadlineMs)
        ? body.deadlineMs
        : existing.deadline_ms !== null
          ? Number(existing.deadline_ms)
          : null;
  const requireProof =
    typeof body.requireProof === 'boolean'
      ? body.requireProof
        ? 1
        : 0
      : Number(existing.require_proof);

  db.prepare(
    'UPDATE collab_tasks SET title = ?, description = ?, priority = ?, deadline_ms = ?, require_proof = ?, updated_at = ? WHERE id = ?',
  ).run(title, description, priority, deadlineMs, requireProof, Date.now(), taskId);

  const saved = db.prepare('SELECT * FROM collab_tasks WHERE id = ?').get(taskId) as Record<
    string,
    unknown
  >;
  res.json({ task: buildCollabTaskDetail(saved, profile.id) });
});

apiRouter.delete('/collab/tasks/:id', requireProfile, (req: AuthedRequest, res: Response) => {
  const profile = req.profile!;
  const taskId = String(req.params.id);
  const access = getCollabAccess(taskId, profile.id);
  if (!access.exists) {
    res.status(404).json({ error: 'Task collab tidak ditemukan.' });
    return;
  }
  if (!access.isCreator) {
    res.status(403).json({ error: 'Hanya pembuat task yang dapat menghapus task ini.' });
    return;
  }
  db.prepare('DELETE FROM collab_tasks WHERE id = ?').run(taskId);
  res.json({ ok: true });
});

// Direct invite by userId / username / publicId (SP-XXXXXXX)
apiRouter.post('/collab/tasks/:id/invite', requireProfile, (req: AuthedRequest, res: Response) => {
  const profile = req.profile!;
  const ip = getClientIp(req);
  const rlTok = checkRateLimit(`invite_u:${profile.id}`, 20, 15 * 60_000);
  const rlIp = checkRateLimit(`invite_ip:${ip}`, 40, 15 * 60_000);
  if (!rlTok.allowed || !rlIp.allowed) {
    sendRateLimit429(
      res,
      Math.max(rlTok.retryAfterSec, rlIp.retryAfterSec),
      `Terlalu banyak undangan dikirim. Coba lagi dalam ${Math.max(rlTok.retryAfterSec, rlIp.retryAfterSec)} detik.`,
    );
    return;
  }

  const taskId = String(req.params.id);
  const access = getCollabAccess(taskId, profile.id);
  if (!access.exists) {
    res.status(404).json({ error: 'Task collab tidak ditemukan.' });
    return;
  }
  if (!access.isCreator) {
    res.status(403).json({ error: 'Hanya pembuat task yang dapat mengundang anggota.' });
    return;
  }

  const identifier = sanitizeText((req.body as Record<string, unknown> | undefined)?.identifier, 80);
  if (!identifier) {
    res.status(400).json({ error: 'Masukkan ID perangkat (SP-...) anggota.' });
    return;
  }

  const target = db
    .prepare(
      'SELECT id, display_name, public_id FROM users WHERE id = ? OR LOWER(public_id) = ?',
    )
    .get(identifier, identifier.toLowerCase()) as
    | { id: string; display_name: string; public_id: string }
    | undefined;

  if (!target) {
    res.status(404).json({ error: 'Perangkat tidak ditemukan. Pastikan ID (SP-...) benar.' });
    return;
  }
  if (target.id === profile.id) {
    res.status(400).json({ error: 'Kamu sudah menjadi pembuat task ini.' });
    return;
  }

  const existing = db
    .prepare('SELECT id, status FROM collab_members WHERE task_id = ? AND user_id = ?')
    .get(taskId, target.id) as { id: string; status: string } | undefined;

  const now = Date.now();
  if (existing) {
    if (existing.status === 'accepted') {
      res.status(409).json({ error: 'Anggota ini sudah bergabung di task ini.' });
      return;
    }
    if (existing.status === 'pending') {
      res.status(409).json({ error: 'Undangan sudah dikirim dan sedang menunggu jawaban.' });
      return;
    }
    db.prepare(
      "UPDATE collab_members SET status = 'pending', invited_by = ?, invited_at = ?, responded_at = NULL, removed_at = NULL WHERE id = ?",
    ).run(profile.id, now, existing.id);
  } else {
    db.prepare(
      "INSERT INTO collab_members (id, task_id, user_id, role, status, invited_by, invited_at) VALUES (?, ?, ?, 'member', 'pending', ?, ?)",
    ).run(makeId('mem'), taskId, target.id, profile.id, now);
  }

  createNotification(
    target.id,
    'invite',
    'Undangan Task Collab',
    `${profile.displayName} (${profile.publicId}) mengundangmu ke task "${String(access.task!.title)}".`,
    taskId,
  );

  const saved = db.prepare('SELECT * FROM collab_tasks WHERE id = ?').get(taskId) as Record<
    string,
    unknown
  >;
  res.status(201).json({ task: buildCollabTaskDetail(saved, profile.id) });
});

// One-time invite links (24h expiry, single use, revocable by creator)
apiRouter.get('/collab/tasks/:id/invite-links', requireProfile, (req: AuthedRequest, res: Response) => {
  const profile = req.profile!;
  const taskId = String(req.params.id);
  const access = getCollabAccess(taskId, profile.id);
  if (!access.exists) {
    res.status(404).json({ error: 'Task collab tidak ditemukan.' });
    return;
  }
  if (!access.isCreator) {
    res.status(403).json({ error: 'Hanya pembuat task yang dapat melihat tautan undangan.' });
    return;
  }

  const now = Date.now();
  const rows = db
    .prepare(
      `SELECT id, code_preview, expires_at, max_uses, use_count, created_at
       FROM collab_invite_links
       WHERE task_id = ? AND revoked_at IS NULL AND expires_at > ? AND use_count < max_uses
       ORDER BY created_at DESC`,
    )
    .all(taskId, now);

  res.json({
    links: rows.map((r) => ({
      id: String(r.id),
      preview: String(r.code_preview),
      expiresAt: Number(r.expires_at),
      maxUses: Number(r.max_uses ?? 1),
      useCount: Number(r.use_count ?? 0),
      createdAt: Number(r.created_at),
    })),
  });
});

apiRouter.post('/collab/tasks/:id/invite-link', requireProfile, (req: AuthedRequest, res: Response) => {
  const profile = req.profile!;
  const ip = getClientIp(req);
  const rlTok = checkRateLimit(`invlink_u:${profile.id}`, 15, 15 * 60_000);
  const rlIp = checkRateLimit(`invlink_ip:${ip}`, 30, 15 * 60_000);
  if (!rlTok.allowed || !rlIp.allowed) {
    sendRateLimit429(res, Math.max(rlTok.retryAfterSec, rlIp.retryAfterSec));
    return;
  }

  const taskId = String(req.params.id);
  const access = getCollabAccess(taskId, profile.id);
  if (!access.exists) {
    res.status(404).json({ error: 'Task collab tidak ditemukan.' });
    return;
  }
  if (!access.isCreator) {
    res.status(403).json({ error: 'Hanya pembuat task yang dapat membuat kode undangan.' });
    return;
  }

  const rawMaxUses = Number((req.body as Record<string, unknown> | undefined)?.maxUses ?? 1);
  const maxUses = Number.isFinite(rawMaxUses)
    ? Math.max(1, Math.min(50, Math.round(rawMaxUses)))
    : 1;

  const rawCode = `inv_${crypto.randomBytes(16).toString('base64url')}`;
  const codeHash = hashToken(rawCode);
  const preview = `${rawCode.slice(0, 8)}...${rawCode.slice(-4)}`;
  const now = Date.now();
  const expiresAt = now + INVITE_LINK_TTL_MS;
  const linkId = makeId('lnk');

  db.prepare(
    `INSERT INTO collab_invite_links (id, task_id, code_hash, code_preview, created_by, expires_at, max_uses, use_count, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`,
  ).run(linkId, taskId, codeHash, preview, profile.id, expiresAt, maxUses, now);

  res.status(201).json({
    link: {
      id: linkId,
      code: rawCode,
      preview,
      expiresAt,
      maxUses,
      useCount: 0,
      createdAt: now,
    },
  });
});

apiRouter.delete(
  '/collab/tasks/:id/invite-links/:linkId',
  requireProfile,
  (req: AuthedRequest, res: Response) => {
    const profile = req.profile!;
    const taskId = String(req.params.id);
    const linkId = String(req.params.linkId);
    const access = getCollabAccess(taskId, profile.id);
    if (!access.exists) {
      res.status(404).json({ error: 'Task collab tidak ditemukan.' });
      return;
    }
    if (!access.isCreator) {
      res.status(403).json({ error: 'Hanya pembuat task yang dapat mencabut kode undangan.' });
      return;
    }
    const info = db
      .prepare('UPDATE collab_invite_links SET revoked_at = ? WHERE id = ? AND task_id = ? AND revoked_at IS NULL')
      .run(Date.now(), linkId, taskId);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Kode undangan tidak ditemukan atau sudah dicabut.' });
      return;
    }
    res.json({ ok: true });
  },
);

function extractInviteCode(raw: unknown): string {
  let rawInput = sanitizeText(raw, 300);
  if (rawInput.includes('invite=')) {
    try {
      const parsed = new URL(rawInput);
      const fromUrl = parsed.searchParams.get('invite');
      if (fromUrl) rawInput = fromUrl.trim();
    } catch {
      const match = rawInput.match(/[?&]invite=([A-Za-z0-9_-]+)/);
      if (match) rawInput = match[1];
    }
  }
  return rawInput;
}

// Preview invite metadata ONLY (task title + creator name & short ID) before user clicks Terima/Tolak
apiRouter.post('/collab/invite-preview', (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const rlIp = checkRateLimit(`invprev_ip:${ip}`, 30, 15 * 60_000);
  if (!rlIp.allowed) {
    sendRateLimit429(res, rlIp.retryAfterSec);
    return;
  }

  const rawCode = extractInviteCode((req.body as Record<string, unknown> | undefined)?.code);
  if (!rawCode || !rawCode.startsWith('inv_') || rawCode.length < 16 || rawCode.length > 120) {
    res.status(400).json({ error: 'Kode undangan tidak valid.' });
    return;
  }

  const codeHash = hashToken(rawCode);
  const now = Date.now();
  const linkRow = db
    .prepare('SELECT * FROM collab_invite_links WHERE code_hash = ?')
    .get(codeHash) as Record<string, unknown> | undefined;

  if (!linkRow || !timingSafeHexEqual(String(linkRow.code_hash), codeHash)) {
    res.status(404).json({ error: 'Kode undangan tidak ditemukan.' });
    return;
  }
  if (linkRow.revoked_at) {
    res.status(410).json({ error: 'Kode undangan sudah dicabut oleh pembuat.' });
    return;
  }
  const maxUses = Math.max(1, Number(linkRow.max_uses ?? 1));
  const useCount = Math.max(0, Number(linkRow.use_count ?? 0));
  if (useCount >= maxUses || (linkRow.used_at && maxUses === 1)) {
    res.status(410).json({ error: 'Batas penggunaan kode undangan ini sudah habis.' });
    return;
  }
  if (Number(linkRow.expires_at) <= now) {
    res.status(410).json({ error: 'Kode undangan sudah kedaluwarsa (lebih dari 24 jam).' });
    return;
  }

  const taskRow = db
    .prepare(
      `SELECT t.title, u.display_name as creator_name, u.public_id as creator_public_id
       FROM collab_tasks t
       JOIN users u ON u.id = t.creator_id
       WHERE t.id = ?`,
    )
    .get(String(linkRow.task_id)) as
    | { title: string; creator_name: string; creator_public_id: string }
    | undefined;

  if (!taskRow) {
    res.status(404).json({ error: 'Task collab sudah tidak tersedia.' });
    return;
  }

  res.json({
    preview: {
      code: rawCode,
      taskTitle: taskRow.title,
      creatorName: taskRow.creator_name,
      creatorPublicId: taskRow.creator_public_id,
      expiresAt: Number(linkRow.expires_at),
      maxUses,
      remainingUses: Math.max(0, maxUses - useCount),
    },
  });
});

apiRouter.post('/collab/join-by-link', requireProfile, (req: AuthedRequest, res: Response) => {
  const profile = req.profile!;
  const ip = getClientIp(req);
  const rlTok = checkRateLimit(`joinlink_u:${profile.id}`, 20, 15 * 60_000);
  const rlIp = checkRateLimit(`joinlink_ip:${ip}`, 40, 15 * 60_000);
  if (!rlTok.allowed || !rlIp.allowed) {
    sendRateLimit429(res, Math.max(rlTok.retryAfterSec, rlIp.retryAfterSec));
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  if (body.accept === false) {
    res.json({ ok: true, declined: true });
    return;
  }

  const rawInput = extractInviteCode(body.code);
  if (!rawInput) {
    res.status(400).json({ error: 'Masukkan kode atau tautan undangan.' });
    return;
  }

  if (!rawInput.startsWith('inv_') || rawInput.length < 16 || rawInput.length > 120) {
    res.status(400).json({ error: 'Kode undangan tidak valid.' });
    return;
  }

  const codeHash = hashToken(rawInput);
  const now = Date.now();

  const result = runTransaction(() => {
    const linkRow = db
      .prepare('SELECT * FROM collab_invite_links WHERE code_hash = ?')
      .get(codeHash) as Record<string, unknown> | undefined;

    if (!linkRow || !timingSafeHexEqual(String(linkRow.code_hash), codeHash)) {
      return { ok: false as const, status: 404, error: 'Kode undangan tidak ditemukan.' };
    }
    if (linkRow.revoked_at) {
      return { ok: false as const, status: 410, error: 'Kode undangan sudah dicabut oleh pembuat.' };
    }
    const maxUses = Math.max(1, Number(linkRow.max_uses ?? 1));
    const useCount = Math.max(0, Number(linkRow.use_count ?? 0));
    if (useCount >= maxUses || (linkRow.used_at && maxUses === 1)) {
      return { ok: false as const, status: 410, error: 'Batas penggunaan kode undangan ini sudah habis.' };
    }
    if (Number(linkRow.expires_at) <= now) {
      return { ok: false as const, status: 410, error: 'Kode undangan sudah kedaluwarsa (lebih dari 24 jam).' };
    }

    const taskId = String(linkRow.task_id);
    const task = db.prepare('SELECT * FROM collab_tasks WHERE id = ?').get(taskId) as
      | Record<string, unknown>
      | undefined;
    if (!task) {
      return { ok: false as const, status: 404, error: 'Task collab sudah tidak tersedia.' };
    }
    if (String(task.creator_id) === profile.id) {
      return { ok: false as const, status: 400, error: 'Kamu adalah pembuat task ini.' };
    }

    const existingMember = db
      .prepare('SELECT id, status FROM collab_members WHERE task_id = ? AND user_id = ?')
      .get(taskId, profile.id) as { id: string; status: string } | undefined;

    if (existingMember?.status === 'accepted') {
      return { ok: false as const, status: 409, error: 'Kamu sudah bergabung di task ini.' };
    }

    const nextUseCount = useCount + 1;
    const isExhausted = nextUseCount >= maxUses;
    db.prepare(
      'UPDATE collab_invite_links SET use_count = ?, used_by = ?, used_at = ? WHERE id = ?',
    ).run(nextUseCount, profile.id, isExhausted ? now : null, String(linkRow.id));

    if (existingMember) {
      db.prepare(
        "UPDATE collab_members SET status = 'accepted', responded_at = ?, removed_at = NULL WHERE id = ?",
      ).run(now, existingMember.id);
    } else {
      db.prepare(
        "INSERT INTO collab_members (id, task_id, user_id, role, status, invited_by, invited_at, responded_at) VALUES (?, ?, ?, 'member', 'accepted', ?, ?, ?)",
      ).run(makeId('mem'), taskId, profile.id, String(linkRow.created_by), now, now);
    }

    createNotification(
      String(task.creator_id),
      'invite_accepted',
      'Bergabung lewat Tautan',
      `${profile.displayName} (${profile.publicId}) bergabung ke task "${String(task.title)}" lewat undangan.`,
      taskId,
    );

    return { ok: true as const, task };
  });

  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }

  res.json({ ok: true, task: buildCollabTaskDetail(result.task, profile.id) });
});

// Accept / Decline invitation
apiRouter.post('/collab/tasks/:id/respond', requireProfile, (req: AuthedRequest, res: Response) => {
  const profile = req.profile!;
  const taskId = String(req.params.id);
  const accept = Boolean((req.body as Record<string, unknown> | undefined)?.accept);

  const task = db.prepare('SELECT id, title, creator_id FROM collab_tasks WHERE id = ?').get(taskId) as
    | { id: string; title: string; creator_id: string }
    | undefined;
  if (!task) {
    res.status(404).json({ error: 'Task collab tidak ditemukan.' });
    return;
  }

  const mem = db
    .prepare('SELECT id, status FROM collab_members WHERE task_id = ? AND user_id = ?')
    .get(taskId, profile.id) as { id: string; status: string } | undefined;
  if (!mem || mem.status !== 'pending') {
    res.status(404).json({ error: 'Undangan aktif tidak ditemukan.' });
    return;
  }

  const nextStatus = accept ? 'accepted' : 'declined';
  db.prepare('UPDATE collab_members SET status = ?, responded_at = ? WHERE id = ?').run(
    nextStatus,
    Date.now(),
    mem.id,
  );

  createNotification(
    task.creator_id,
    accept ? 'invite_accepted' : 'invite_declined',
    accept ? 'Undangan Diterima' : 'Undangan Ditolak',
    `${profile.displayName} (${profile.publicId}) ${accept ? 'menerima' : 'menolak'} undangan task "${task.title}".`,
    taskId,
  );

  res.json({ ok: true, status: nextStatus });
});

// Kick member (creator) or leave task (self)
apiRouter.delete(
  '/collab/tasks/:id/members/:memberUserId',
  requireProfile,
  (req: AuthedRequest, res: Response) => {
    const profile = req.profile!;
    const taskId = String(req.params.id);
    const targetUserId = String(req.params.memberUserId);
    const access = getCollabAccess(taskId, profile.id);
    if (!access.exists) {
      res.status(404).json({ error: 'Task collab tidak ditemukan.' });
      return;
    }

    const isSelfLeave = targetUserId === profile.id;
    if (!isSelfLeave && !access.isCreator) {
      res.status(403).json({ error: 'Hanya pembuat task yang dapat mengeluarkan anggota.' });
      return;
    }
    if (isSelfLeave && access.isCreator) {
      res.status(400).json({ error: 'Pembuat task tidak dapat keluar sendiri. Hapus task jika ingin menutupnya.' });
      return;
    }

    const mem = db
      .prepare(
        `SELECT m.id, m.status, u.display_name, u.public_id
         FROM collab_members m
         JOIN users u ON u.id = m.user_id
         WHERE m.task_id = ? AND m.user_id = ?`,
      )
      .get(taskId, targetUserId) as
      | { id: string; status: string; display_name: string; public_id: string }
      | undefined;

    if (!mem || mem.status === 'removed') {
      res.status(404).json({ error: 'Anggota tidak ditemukan.' });
      return;
    }

    db.prepare("UPDATE collab_members SET status = 'removed', removed_at = ? WHERE id = ?").run(
      Date.now(),
      mem.id,
    );

    const taskTitle = String(access.task!.title);
    if (isSelfLeave) {
      createNotification(
        String(access.task!.creator_id),
        'member_left',
        'Anggota Keluar',
        `${mem.display_name} (${mem.public_id}) keluar dari task "${taskTitle}". Riwayat kontribusinya tetap tersimpan.`,
        taskId,
      );
    } else {
      createNotification(
        targetUserId,
        'member_removed',
        'Dikeluarkan dari Task Collab',
        `Kamu dikeluarkan oleh pembuat dari task "${taskTitle}". Riwayat kontribusimu tetap tercatat.`,
        null,
      );
    }

    res.json({ ok: true });
  },
);

// Sub-tasks CRUD & Approval Flow
apiRouter.post('/collab/tasks/:id/subtasks', requireProfile, (req: AuthedRequest, res: Response) => {
  const profile = req.profile!;
  const taskId = String(req.params.id);
  const access = getCollabAccess(taskId, profile.id);
  if (!access.exists) {
    res.status(404).json({ error: 'Task collab tidak ditemukan.' });
    return;
  }
  if (!access.isCreator) {
    res.status(403).json({ error: 'Hanya pembuat task yang dapat menambah sub-task.' });
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const title = sanitizeText(body.title, 160);
  if (!title) {
    res.status(400).json({ error: 'Judul sub-task wajib diisi.' });
    return;
  }
  const assigneeId = typeof body.assigneeId === 'string' && body.assigneeId ? body.assigneeId : null;
  const now = Date.now();
  db.prepare(
    "INSERT INTO collab_subtasks (id, task_id, title, assignee_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'todo', ?, ?)",
  ).run(makeId('sub'), taskId, title, assigneeId, now, now);
  db.prepare('UPDATE collab_tasks SET updated_at = ? WHERE id = ?').run(now, taskId);

  const saved = db.prepare('SELECT * FROM collab_tasks WHERE id = ?').get(taskId) as Record<
    string,
    unknown
  >;
  res.status(201).json({ task: buildCollabTaskDetail(saved, profile.id) });
});

apiRouter.delete(
  '/collab/tasks/:id/subtasks/:subId',
  requireProfile,
  (req: AuthedRequest, res: Response) => {
    const profile = req.profile!;
    const taskId = String(req.params.id);
    const access = getCollabAccess(taskId, profile.id);
    if (!access.exists) {
      res.status(404).json({ error: 'Task collab tidak ditemukan.' });
      return;
    }
    if (!access.isCreator) {
      res.status(403).json({ error: 'Hanya pembuat task yang dapat menghapus sub-task.' });
      return;
    }
    db.prepare('DELETE FROM collab_subtasks WHERE id = ? AND task_id = ?').run(
      String(req.params.subId),
      taskId,
    );
    res.json({ ok: true });
  },
);

// Upload proof file (image/pdf, max 5 MB)
apiRouter.post(
  '/collab/tasks/:id/subtasks/:subId/proof',
  requireProfile,
  express.json({ limit: '8mb' }),
  (req: AuthedRequest, res: Response) => {
    const profile = req.profile!;
    const taskId = String(req.params.id);
    const access = getCollabAccess(taskId, profile.id);
    if (!access.exists || !access.isAcceptedMember) {
      res.status(403).json({ error: 'Kamu tidak memiliki izin mengunggah bukti untuk task ini.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawBase64 = typeof body.dataBase64 === 'string' ? body.dataBase64 : '';
    const originalName = sanitizeText(body.originalName ?? 'bukti', 80) || 'bukti';
    if (!rawBase64) {
      res.status(400).json({ error: 'Berkas bukti kosong.' });
      return;
    }
    const cleanedB64 = rawBase64.replace(/^data:[^;]+;base64,/i, '');
    const buffer = Buffer.from(cleanedB64, 'base64');
    if (buffer.length === 0 || buffer.length > 5 * 1024 * 1024) {
      res.status(413).json({ error: 'Ukuran berkas bukti maksimal 5 MB.' });
      return;
    }

    const matched = PROOF_MAGIC_VALIDATORS.find((v) => v.check(buffer));
    if (!matched) {
      res.status(400).json({ error: 'Tipe berkas bukti harus berupa PNG, JPG, WEBP, GIF, atau PDF.' });
      return;
    }

    const filename = `proof_${crypto.randomBytes(12).toString('hex')}${matched.ext}`;
    const targetPath = resolveSafeUploadPath(filename);
    if (!targetPath) {
      res.status(400).json({ error: 'Nama berkas tidak valid.' });
      return;
    }
    fs.writeFileSync(targetPath, buffer);

    db.prepare(
      'INSERT INTO uploaded_files (filename, owner_user_id, scope, task_id, mime_type, original_name, size_bytes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(filename, profile.id, 'proof', taskId, matched.mime, originalName, buffer.length, Date.now());

    res.status(201).json({
      ok: true,
      filename,
      originalName,
      url: `/api/uploads/${filename}`,
      mimeType: matched.mime,
    });
  },
);

// Submit sub-task for approval
apiRouter.post(
  '/collab/tasks/:id/subtasks/:subId/submit',
  requireProfile,
  (req: AuthedRequest, res: Response) => {
    const profile = req.profile!;
    const taskId = String(req.params.id);
    const subId = String(req.params.subId);
    const access = getCollabAccess(taskId, profile.id);
    if (!access.exists) {
      res.status(404).json({ error: 'Task collab tidak ditemukan.' });
      return;
    }
    if (!access.isAcceptedMember) {
      res.status(403).json({ error: 'Hanya anggota yang sudah menerima undangan yang dapat mengirim progres.' });
      return;
    }

    const sub = db
      .prepare('SELECT * FROM collab_subtasks WHERE id = ? AND task_id = ?')
      .get(subId, taskId) as Record<string, unknown> | undefined;
    if (!sub) {
      res.status(404).json({ error: 'Sub-task tidak ditemukan.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const proofType =
      body.proofType === 'link' || body.proofType === 'file' ? String(body.proofType) : null;
    const proofUrl = typeof body.proofUrl === 'string' ? sanitizeText(body.proofUrl, 500) : null;
    const proofFile = typeof body.proofFile === 'string' ? sanitizeText(body.proofFile, 120) : null;
    const proofName = typeof body.proofName === 'string' ? sanitizeText(body.proofName, 80) : null;
    const proofNote = typeof body.proofNote === 'string' ? sanitizeText(body.proofNote, 400) : null;

    if (proofType === 'link' && proofUrl && !isValidHttpUrl(proofUrl)) {
      res.status(400).json({ error: 'Tautan bukti harus diawali http:// atau https://.' });
      return;
    }

    if (Number(access.task!.require_proof) === 1 && !proofUrl && !proofFile) {
      res.status(400).json({ error: 'Task ini mewajibkan bukti pengerjaan (foto/berkas atau tautan).' });
      return;
    }

    const now = Date.now();
    const nextStatus = access.isCreator ? 'approved' : 'pending_approval';

    db.prepare(
      `UPDATE collab_subtasks
       SET status = ?, submitted_by = ?, submitted_at = ?, proof_type = ?, proof_url = ?, proof_file = ?, proof_name = ?, proof_note = ?,
           reviewed_by = ?, reviewed_at = ?, reject_reason = NULL, updated_at = ?
       WHERE id = ? AND task_id = ?`,
    ).run(
      nextStatus,
      profile.id,
      now,
      proofType,
      proofUrl,
      proofFile,
      proofName,
      proofNote,
      access.isCreator ? profile.id : null,
      access.isCreator ? now : null,
      now,
      subId,
      taskId,
    );
    db.prepare('UPDATE collab_tasks SET updated_at = ? WHERE id = ?').run(now, taskId);

    if (!access.isCreator) {
      createNotification(
        String(access.task!.creator_id),
        'approval_request',
        'Menunggu Persetujuan',
        `${profile.displayName} (${profile.publicId}) menandai selesai sub-task "${String(sub.title)}" pada "${String(access.task!.title)}".`,
        taskId,
      );
    }

    const saved = db.prepare('SELECT * FROM collab_tasks WHERE id = ?').get(taskId) as Record<
      string,
      unknown
    >;
    res.json({ task: buildCollabTaskDetail(saved, profile.id) });
  },
);

// Creator approves or rejects sub-task
apiRouter.post(
  '/collab/tasks/:id/subtasks/:subId/review',
  requireProfile,
  (req: AuthedRequest, res: Response) => {
    const profile = req.profile!;
    const taskId = String(req.params.id);
    const subId = String(req.params.subId);
    const access = getCollabAccess(taskId, profile.id);
    if (!access.exists) {
      res.status(404).json({ error: 'Task collab tidak ditemukan.' });
      return;
    }
    if (!access.isCreator) {
      res.status(403).json({ error: 'Hanya pembuat task yang dapat menyetujui atau menolak sub-task.' });
      return;
    }

    const sub = db
      .prepare('SELECT * FROM collab_subtasks WHERE id = ? AND task_id = ?')
      .get(subId, taskId) as Record<string, unknown> | undefined;
    if (!sub) {
      res.status(404).json({ error: 'Sub-task tidak ditemukan.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const decision = body.decision === 'approve' ? 'approve' : body.decision === 'reject' ? 'reject' : '';
    if (!decision) {
      res.status(400).json({ error: 'Keputusan harus approve atau reject.' });
      return;
    }

    const reason = sanitizeText(body.reason, 400);
    if (decision === 'reject' && reason.length < 3) {
      res.status(400).json({ error: 'Alasan penolakan wajib diisi.' });
      return;
    }

    const now = Date.now();
    const nextStatus = decision === 'approve' ? 'approved' : 'rejected';

    db.prepare(
      'UPDATE collab_subtasks SET status = ?, reviewed_by = ?, reviewed_at = ?, reject_reason = ?, updated_at = ? WHERE id = ? AND task_id = ?',
    ).run(nextStatus, profile.id, now, decision === 'reject' ? reason : null, now, subId, taskId);
    db.prepare('UPDATE collab_tasks SET updated_at = ? WHERE id = ?').run(now, taskId);

    const submitterId = sub.submitted_by ? String(sub.submitted_by) : null;
    if (submitterId && submitterId !== profile.id) {
      createNotification(
        submitterId,
        decision === 'approve' ? 'approved' : 'rejected',
        decision === 'approve' ? 'Sub-task Disetujui' : 'Sub-task Ditolak',
        decision === 'approve'
          ? `Sub-task "${String(sub.title)}" pada "${String(access.task!.title)}" telah disetujui.`
          : `Sub-task "${String(sub.title)}" pada "${String(access.task!.title)}" ditolak: "${reason}". Silakan kerjakan ulang.`,
        taskId,
      );
    }

    const saved = db.prepare('SELECT * FROM collab_tasks WHERE id = ?').get(taskId) as Record<
      string,
      unknown
    >;
    res.json({ task: buildCollabTaskDetail(saved, profile.id) });
  },
);

// =========================================================
// UANG BERSAMA (CREATOR ONLY EDIT/DELETE)
// =========================================================
apiRouter.get('/collab/shared-money/summary', requireProfile, (req: AuthedRequest, res: Response) => {
  const profile = req.profile!;
  const tasks = db
    .prepare(
      `SELECT DISTINCT t.id, t.title, t.creator_id
       FROM collab_tasks t
       LEFT JOIN collab_members m ON m.task_id = t.id AND m.user_id = ?
       WHERE t.creator_id = ? OR m.status = 'accepted'
       ORDER BY t.updated_at DESC`,
    )
    .all(profile.id, profile.id) as Array<{ id: string; title: string; creator_id: string }>;

  let grandIncome = 0;
  let grandExpense = 0;
  const groups = tasks.map((t) => {
    const entries = db
      .prepare('SELECT * FROM collab_shared_money WHERE task_id = ? ORDER BY created_at DESC')
      .all(t.id);
    let totalIncome = 0;
    let totalExpense = 0;
    for (const e of entries) {
      const amt = Number(e.amount);
      if (String(e.type) === 'income') totalIncome += amt;
      else totalExpense += amt;
    }
    grandIncome += totalIncome;
    grandExpense += totalExpense;
    return {
      taskId: t.id,
      title: t.title,
      isCreator: t.creator_id === profile.id,
      totalIncome,
      totalExpense,
      balance: totalIncome - totalExpense,
      entryCount: entries.length,
      entries: entries.map((e) => ({
        id: String(e.id),
        taskId: t.id,
        type: String(e.type),
        amount: Number(e.amount),
        note: String(e.note),
        contributorName: String(e.contributor_name ?? ''),
        contributorUserId: e.contributor_user_id ? String(e.contributor_user_id) : null,
        createdBy: String(e.created_by),
        createdAt: Number(e.created_at),
      })),
    };
  });

  res.json({
    totalIncome: grandIncome,
    totalExpense: grandExpense,
    balance: grandIncome - grandExpense,
    groups,
  });
});

apiRouter.post('/collab/tasks/:id/money', requireProfile, (req: AuthedRequest, res: Response) => {
  const profile = req.profile!;
  const taskId = String(req.params.id);
  const access = getCollabAccess(taskId, profile.id);
  if (!access.exists) {
    res.status(404).json({ error: 'Task collab tidak ditemukan.' });
    return;
  }
  if (!access.isCreator) {
    res.status(403).json({ error: 'Hanya pembuat task yang boleh mencatat atau mengubah Uang Bersama.' });
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const type = body.type === 'income' ? 'income' : 'expense';
  const amount = Math.round(Number(body.amount ?? 0));
  const note = sanitizeText(body.note, 140);
  const contributorName = sanitizeText(body.contributorName ?? profile.displayName, 80);

  if (!Number.isFinite(amount) || amount <= 0) {
    res.status(400).json({ error: 'Nominal harus lebih dari 0.' });
    return;
  }
  if (!note) {
    res.status(400).json({ error: 'Keterangan wajib diisi.' });
    return;
  }

  const now = Date.now();
  db.prepare(
    `INSERT INTO collab_shared_money (id, task_id, type, amount, note, contributor_name, contributor_user_id, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    makeId('sm'),
    taskId,
    type,
    amount,
    note,
    contributorName,
    typeof body.contributorUserId === 'string' && body.contributorUserId
      ? body.contributorUserId
      : profile.id,
    profile.id,
    now,
    now,
  );
  db.prepare('UPDATE collab_tasks SET updated_at = ? WHERE id = ?').run(now, taskId);

  const saved = db.prepare('SELECT * FROM collab_tasks WHERE id = ?').get(taskId) as Record<
    string,
    unknown
  >;
  res.status(201).json({ task: buildCollabTaskDetail(saved, profile.id) });
});

apiRouter.patch(
  '/collab/tasks/:id/money/:entryId',
  requireProfile,
  (req: AuthedRequest, res: Response) => {
    const profile = req.profile!;
    const taskId = String(req.params.id);
    const entryId = String(req.params.entryId);
    const access = getCollabAccess(taskId, profile.id);
    if (!access.exists) {
      res.status(404).json({ error: 'Task collab tidak ditemukan.' });
      return;
    }
    if (!access.isCreator) {
      res.status(403).json({ error: 'Hanya pembuat task yang boleh mengubah catatan Uang Bersama.' });
      return;
    }
    const existing = db
      .prepare('SELECT * FROM collab_shared_money WHERE id = ? AND task_id = ?')
      .get(entryId, taskId) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Catatan Uang Bersama tidak ditemukan.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const type = body.type === 'income' || body.type === 'expense' ? body.type : String(existing.type);
    const amount =
      body.amount !== undefined ? Math.round(Number(body.amount)) : Number(existing.amount);
    const note =
      typeof body.note === 'string' && sanitizeText(body.note, 140)
        ? sanitizeText(body.note, 140)
        : String(existing.note);
    const contributorName =
      typeof body.contributorName === 'string'
        ? sanitizeText(body.contributorName, 80)
        : String(existing.contributor_name ?? '');

    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Nominal tidak valid.' });
      return;
    }

    db.prepare(
      'UPDATE collab_shared_money SET type = ?, amount = ?, note = ?, contributor_name = ?, updated_at = ? WHERE id = ? AND task_id = ?',
    ).run(type, amount, note, contributorName, Date.now(), entryId, taskId);

    const saved = db.prepare('SELECT * FROM collab_tasks WHERE id = ?').get(taskId) as Record<
      string,
      unknown
    >;
    res.json({ task: buildCollabTaskDetail(saved, profile.id) });
  },
);

apiRouter.delete(
  '/collab/tasks/:id/money/:entryId',
  requireProfile,
  (req: AuthedRequest, res: Response) => {
    const profile = req.profile!;
    const taskId = String(req.params.id);
    const access = getCollabAccess(taskId, profile.id);
    if (!access.exists) {
      res.status(404).json({ error: 'Task collab tidak ditemukan.' });
      return;
    }
    if (!access.isCreator) {
      res.status(403).json({ error: 'Hanya pembuat task yang boleh menghapus catatan Uang Bersama.' });
      return;
    }
    db.prepare('DELETE FROM collab_shared_money WHERE id = ? AND task_id = ?').run(
      String(req.params.entryId),
      taskId,
    );
    const saved = db.prepare('SELECT * FROM collab_tasks WHERE id = ?').get(taskId) as Record<
      string,
      unknown
    >;
    res.json({ task: buildCollabTaskDetail(saved, profile.id) });
  },
);

// =========================================================
// COLLAB COMMENTS (RATE LIMITED + SAFETY FILTER)
// =========================================================
apiRouter.post('/collab/tasks/:id/comments', requireProfile, (req: AuthedRequest, res: Response) => {
  const profile = req.profile!;
  const ip = getClientIp(req);
  const rlTok = checkRateLimit(`cmt_u:${profile.id}`, 15, 60_000);
  const rlIp = checkRateLimit(`cmt_ip:${ip}`, 30, 60_000);
  if (!rlTok.allowed || !rlIp.allowed) {
    sendRateLimit429(
      res,
      Math.max(rlTok.retryAfterSec, rlIp.retryAfterSec),
      `Terlalu banyak komentar dikirim. Coba lagi dalam ${Math.max(rlTok.retryAfterSec, rlIp.retryAfterSec)} detik.`,
    );
    return;
  }

  const taskId = String(req.params.id);
  const access = getCollabAccess(taskId, profile.id);
  if (!access.exists) {
    res.status(404).json({ error: 'Task collab tidak ditemukan.' });
    return;
  }
  if (!access.isAcceptedMember) {
    res.status(403).json({ error: 'Hanya anggota yang telah menerima undangan yang dapat berkomentar.' });
    return;
  }

  const text = sanitizeText((req.body as Record<string, unknown> | undefined)?.text, 1000);
  if (!text) {
    res.status(400).json({ error: 'Komentar tidak boleh kosong.' });
    return;
  }

  const safety = checkUserInput(text);
  if (safety.status === 'self_harm') {
    res.status(400).json({
      error: SELF_HARM_SUPPORT_MESSAGE,
      safetyStatus: 'self_harm',
    });
    return;
  }
  if (safety.status === 'blocked') {
    res.status(403).json({
      error: 'Komentar tidak dapat dikirim karena terdeteksi mengandung teks tersamar atau konten yang tidak diizinkan.',
      safetyStatus: 'blocked',
    });
    return;
  }

  db.prepare(
    'INSERT INTO collab_comments (id, task_id, user_id, author_name, text, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(makeId('cmt'), taskId, profile.id, `${profile.displayName} (${profile.publicId})`, text, Date.now());
  db.prepare('UPDATE collab_tasks SET updated_at = ? WHERE id = ?').run(Date.now(), taskId);

  const saved = db.prepare('SELECT * FROM collab_tasks WHERE id = ?').get(taskId) as Record<
    string,
    unknown
  >;
  res.status(201).json({ task: buildCollabTaskDetail(saved, profile.id) });
});

// =========================================================
// NOTIFICATIONS
// =========================================================
apiRouter.get('/notifications', requireProfile, (req: AuthedRequest, res: Response) => {
  const profile = req.profile!;
  const rows = db
    .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 60')
    .all(profile.id);
  const unreadCount = rows.filter((r) => Number(r.is_read) === 0).length;
  res.json({
    unreadCount,
    notifications: rows.map((r) => ({
      id: String(r.id),
      kind: String(r.kind),
      title: String(r.title),
      body: String(r.body),
      taskId: r.task_id ? String(r.task_id) : null,
      isRead: Number(r.is_read) === 1,
      createdAt: Number(r.created_at),
    })),
  });
});

apiRouter.post('/notifications/:id/read', requireProfile, (req: AuthedRequest, res: Response) => {
  const profile = req.profile!;
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(
    String(req.params.id),
    profile.id,
  );
  res.json({ ok: true });
});

apiRouter.post('/notifications/read-all', requireProfile, (req: AuthedRequest, res: Response) => {
  const profile = req.profile!;
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(profile.id);
  res.json({ ok: true });
});
