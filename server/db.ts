import crypto from 'crypto';
import fs from 'fs';
import { DatabaseSync } from 'node:sqlite';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const DATA_DIR = path.resolve(__dirname, '..', 'data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const DB_PATH = path.join(DATA_DIR, 'sipencatat.db');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;
`);

// Safely migrate legacy auth-based `users` table to anonymous profile schema
function migrateLegacyUsersIfNeeded() {
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'users'")
    .get() as { name: string } | undefined;

  if (!tables) return;

  const cols = db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
  const colNames = new Set(cols.map((c) => c.name));
  const hasLegacyCols =
    colNames.has('email') || colNames.has('password_hash') || !colNames.has('token_hash');

  if (!hasLegacyCols) return;

  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    db.exec(`
      DROP TABLE IF EXISTS email_delivery_logs;
      DROP TABLE IF EXISTS verification_codes;
      DROP TABLE IF EXISTS trusted_devices;
      DROP TABLE IF EXISTS sessions;

      CREATE TABLE users_new (
        id TEXT PRIMARY KEY,
        public_id TEXT UNIQUE NOT NULL,
        display_name TEXT NOT NULL,
        username TEXT UNIQUE NOT NULL,
        token_hash TEXT UNIQUE NOT NULL,
        theme TEXT NOT NULL DEFAULT 'dark',
        soundscape_vol REAL NOT NULL DEFAULT 0.55,
        alarm_sound_id TEXT NOT NULL DEFAULT 'plankton',
        custom_alarm_file TEXT,
        custom_alarm_name TEXT,
        created_at INTEGER NOT NULL
      );

      DROP TABLE users;
      ALTER TABLE users_new RENAME TO users;
    `);
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}

migrateLegacyUsersIfNeeded();

db.exec(`
  PRAGMA foreign_keys = ON;

  DROP TABLE IF EXISTS email_delivery_logs;
  DROP TABLE IF EXISTS verification_codes;
  DROP TABLE IF EXISTS trusted_devices;
  DROP TABLE IF EXISTS sessions;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    public_id TEXT UNIQUE NOT NULL,
    display_name TEXT NOT NULL,
    username TEXT UNIQUE NOT NULL,
    token_hash TEXT UNIQUE NOT NULL,
    theme TEXT NOT NULL DEFAULT 'dark',
    soundscape_vol REAL NOT NULL DEFAULT 0.55,
    alarm_sound_id TEXT NOT NULL DEFAULT 'plankton',
    custom_alarm_file TEXT,
    custom_alarm_name TEXT,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS rate_limits (
    bucket TEXT PRIMARY KEY,
    count INTEGER NOT NULL,
    reset_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS collab_tasks (
    id TEXT PRIMARY KEY,
    creator_id TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    priority TEXT NOT NULL DEFAULT 'medium',
    deadline_ms INTEGER,
    require_proof INTEGER NOT NULL DEFAULT 0,
    reminders_json TEXT NOT NULL DEFAULT '[]',
    archived INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (creator_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS collab_members (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member',
    status TEXT NOT NULL DEFAULT 'pending',
    invited_by TEXT NOT NULL,
    invited_at INTEGER NOT NULL,
    responded_at INTEGER,
    removed_at INTEGER,
    UNIQUE(task_id, user_id),
    FOREIGN KEY (task_id) REFERENCES collab_tasks(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS collab_invite_links (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL,
    code_hash TEXT UNIQUE NOT NULL,
    code_preview TEXT NOT NULL,
    created_by TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    max_uses INTEGER NOT NULL DEFAULT 1,
    use_count INTEGER NOT NULL DEFAULT 0,
    used_by TEXT,
    used_at INTEGER,
    revoked_at INTEGER,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (task_id) REFERENCES collab_tasks(id) ON DELETE CASCADE,
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS collab_subtasks (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL,
    title TEXT NOT NULL,
    assignee_id TEXT,
    status TEXT NOT NULL DEFAULT 'todo',
    submitted_by TEXT,
    submitted_at INTEGER,
    proof_type TEXT,
    proof_url TEXT,
    proof_file TEXT,
    proof_name TEXT,
    proof_note TEXT,
    reviewed_by TEXT,
    reviewed_at INTEGER,
    reject_reason TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (task_id) REFERENCES collab_tasks(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS collab_shared_money (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL,
    type TEXT NOT NULL,
    amount INTEGER NOT NULL,
    note TEXT NOT NULL,
    contributor_name TEXT NOT NULL DEFAULT '',
    contributor_user_id TEXT,
    created_by TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (task_id) REFERENCES collab_tasks(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS collab_comments (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    author_name TEXT NOT NULL,
    text TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (task_id) REFERENCES collab_tasks(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    task_id TEXT,
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS uploaded_files (
    filename TEXT PRIMARY KEY,
    owner_user_id TEXT NOT NULL,
    scope TEXT NOT NULL,
    task_id TEXT,
    mime_type TEXT NOT NULL,
    original_name TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_users_token_hash ON users(token_hash);
  CREATE INDEX IF NOT EXISTS idx_collab_members_user ON collab_members(user_id);
  CREATE INDEX IF NOT EXISTS idx_collab_members_task ON collab_members(task_id);
  CREATE INDEX IF NOT EXISTS idx_collab_invite_links_task ON collab_invite_links(task_id);
  CREATE INDEX IF NOT EXISTS idx_collab_subtasks_task ON collab_subtasks(task_id);
  CREATE INDEX IF NOT EXISTS idx_collab_money_task ON collab_shared_money(task_id);
  CREATE INDEX IF NOT EXISTS idx_collab_comments_task ON collab_comments(task_id);
  CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read);
`);

// Ensure existing collab_invite_links tables have max_uses and use_count columns
try {
  const linkCols = db
    .prepare('PRAGMA table_info(collab_invite_links)')
    .all() as Array<{ name: string }>;
  const linkColNames = new Set(linkCols.map((c) => c.name));
  if (!linkColNames.has('max_uses')) {
    db.exec('ALTER TABLE collab_invite_links ADD COLUMN max_uses INTEGER NOT NULL DEFAULT 1;');
  }
  if (!linkColNames.has('use_count')) {
    db.exec('ALTER TABLE collab_invite_links ADD COLUMN use_count INTEGER NOT NULL DEFAULT 0;');
  }
} catch {
  // Ignore if already migrated
}

export function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(6).toString('hex')}`;
}

export function generateUniquePublicId(): string {
  const stmt = db.prepare('SELECT 1 FROM users WHERE public_id = ?');
  for (let i = 0; i < 30; i++) {
    const num = crypto.randomInt(1_000_000, 10_000_000);
    const candidate = `SP-${num}`;
    if (!stmt.get(candidate)) return candidate;
  }
  return `SP-${Date.now().toString().slice(-7)}`;
}

export function runTransaction<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback failure
    }
    throw err;
  }
}

export function checkRateLimit(bucket: string, maxRequests: number, windowMs: number): {
  allowed: boolean;
  retryAfterSec: number;
  remaining: number;
} {
  const now = Date.now();
  const existing = db.prepare('SELECT count, reset_at FROM rate_limits WHERE bucket = ?').get(bucket) as
    | { count: number; reset_at: number }
    | undefined;

  if (!existing || existing.reset_at <= now) {
    db.prepare(
      'INSERT INTO rate_limits (bucket, count, reset_at) VALUES (?, ?, ?) ON CONFLICT(bucket) DO UPDATE SET count = ?, reset_at = ?',
    ).run(bucket, 1, now + windowMs, 1, now + windowMs);
    return { allowed: true, retryAfterSec: 0, remaining: Math.max(0, maxRequests - 1) };
  }

  if (existing.count >= maxRequests) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((existing.reset_at - now) / 1000)),
      remaining: 0,
    };
  }

  const nextCount = existing.count + 1;
  db.prepare('UPDATE rate_limits SET count = ? WHERE bucket = ?').run(nextCount, bucket);
  return { allowed: true, retryAfterSec: 0, remaining: Math.max(0, maxRequests - nextCount) };
}

export function createNotification(
  userId: string,
  kind: string,
  title: string,
  body: string,
  taskId?: string | null,
): void {
  db.prepare(
    'INSERT INTO notifications (id, user_id, kind, title, body, task_id, is_read, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)',
  ).run(makeId('ntf'), userId, kind, title, body, taskId ?? null, Date.now());
}

export function resolveSafeUploadPath(filename: string): string | null {
  if (!filename || !/^[a-zA-Z0-9._-]{8,120}$/.test(filename)) return null;
  const resolved = path.resolve(UPLOADS_DIR, path.basename(filename));
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) return null;
  return resolved;
}
