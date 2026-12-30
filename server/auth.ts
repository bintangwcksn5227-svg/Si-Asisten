import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db.ts';

export interface SafeProfile {
  id: string;
  publicId: string;
  displayName: string;
  theme: string;
  soundscapeVol: number;
  alarmSoundId: string;
  customAlarmFile: string | null;
  customAlarmName: string | null;
  createdAt: number;
}

export interface AuthedRequest extends Request {
  profile?: SafeProfile;
}

/** Generate a 256-bit cryptographically random secret token (well above 128-bit minimum). */
export function generateProfileToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

/** Deterministic SHA-256 hash of a high-entropy token (safe across server restarts). */
export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function timingSafeHexEqual(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

export function validateDisplayName(raw: string): {
  valid: boolean;
  normalized: string;
  message?: string;
} {
  const normalized = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (normalized.length < 3 || normalized.length > 20) {
    return {
      valid: false,
      normalized,
      message: 'Nama panggilan harus 3–20 karakter.',
    };
  }
  return { valid: true, normalized };
}

export function validateUsername(raw: string): {
  valid: boolean;
  normalized: string;
  message?: string;
} {
  const normalized = String(raw ?? '').trim().toLowerCase();
  if (!/^[a-z0-9._]{3,24}$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      message: 'Username 3–24 karakter, hanya huruf kecil, angka, titik, atau garis bawah.',
    };
  }
  return { valid: true, normalized };
}

export function mapProfileRow(row: Record<string, unknown>): SafeProfile {
  return {
    id: String(row.id),
    publicId: String(row.public_id),
    displayName: String(row.display_name),
    theme: String(row.theme ?? 'dark'),
    soundscapeVol: Number(row.soundscape_vol ?? 0.55),
    alarmSoundId: String(row.alarm_sound_id ?? 'plankton'),
    customAlarmFile: row.custom_alarm_file ? String(row.custom_alarm_file) : null,
    customAlarmName: row.custom_alarm_name ? String(row.custom_alarm_name) : null,
    createdAt: Number(row.created_at),
  };
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = String(req.headers.authorization ?? '').trim();
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token.length >= 20 && token.length <= 200) return token;
  }
  const alt = String(req.headers['x-profile-token'] ?? '').trim();
  if (alt.length >= 20 && alt.length <= 200) return alt;
  return null;
}

export function loadProfileFromRequest(req: AuthedRequest): SafeProfile | null {
  if (req.profile) return req.profile;

  const rawToken = extractBearerToken(req);
  if (!rawToken) return null;

  const tokenHash = hashToken(rawToken);
  const row = db.prepare('SELECT * FROM users WHERE token_hash = ?').get(tokenHash) as
    | Record<string, unknown>
    | undefined;

  if (!row || !timingSafeHexEqual(String(row.token_hash), tokenHash)) return null;

  const profile = mapProfileRow(row);
  req.profile = profile;
  return profile;
}

export function requireProfile(req: AuthedRequest, res: Response, next: NextFunction): void {
  const profile = loadProfileFromRequest(req);
  if (!profile) {
    res.status(401).json({ error: 'Akses collab belum aktif atau kunci tidak valid. Buat atau gabung ke task collab terlebih dahulu.' });
    return;
  }
  next();
}

const DEFAULT_ALLOWED_ORIGINS =
  'https://*.run.app,https://*.ai.studio,http://localhost,http://127.0.0.1';

const ORIGIN_REJECTED_MESSAGE =
  'Alamat aplikasi belum diizinkan. Buka lewat alamat resmi atau hubungi pembuat aplikasi.';

interface OriginRule {
  protocol: string;
  hostnamePattern: string;
  port: string;
  isWildcardSubdomain: boolean;
  suffix?: string;
}

function parseOriginRule(rawEntry: string): OriginRule | null {
  const entry = rawEntry.trim();
  if (!entry || entry === '*') return null;

  // Reject bare wildcards like https://* or http://*
  const wildcardMatch = entry.match(/^(https?):\/\/\*\.([^/:]+)(?::(\d+))?\/?$/i);
  if (wildcardMatch) {
    const protocol = `${wildcardMatch[1].toLowerCase()}:`;
    const baseDomain = wildcardMatch[2].toLowerCase();
    const port = wildcardMatch[3] ?? '';
    // Require at least one dot in base domain (e.g. run.app, ai.studio) so *.app / *.com are rejected
    if (!baseDomain.includes('.') || baseDomain.startsWith('.') || baseDomain.endsWith('.')) {
      return null;
    }
    return {
      protocol,
      hostnamePattern: `*.${baseDomain}`,
      port,
      isWildcardSubdomain: true,
      suffix: `.${baseDomain}`,
    };
  }

  try {
    const parsed = new URL(entry);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname || parsed.hostname === '*' || parsed.hostname.includes('*')) return null;
    return {
      protocol: parsed.protocol.toLowerCase(),
      hostnamePattern: parsed.hostname.toLowerCase(),
      port: parsed.port,
      isWildcardSubdomain: false,
    };
  } catch {
    return null;
  }
}

function getConfiguredOriginRules(): OriginRule[] {
  const rawList = process.env.ALLOWED_ORIGINS?.trim() || DEFAULT_ALLOWED_ORIGINS;
  const rules: OriginRule[] = [];
  for (const part of rawList.split(',')) {
    const rule = parseOriginRule(part);
    if (rule) rules.push(rule);
  }

  const appUrl = process.env.APP_URL?.trim();
  if (appUrl && appUrl !== 'MY_APP_URL') {
    const appRule = parseOriginRule(appUrl);
    if (appRule) rules.push(appRule);
  }

  return rules;
}

function isLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
}

function isSameOriginRequest(originUrl: URL, req: Request): boolean {
  const originHost = originUrl.host.toLowerCase();
  const originHostname = originUrl.hostname.toLowerCase();
  const originProto = originUrl.protocol.toLowerCase();

  const forwardedProtoRaw = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim().toLowerCase();
  const expectedProto = forwardedProtoRaw === 'https' || forwardedProtoRaw === 'http'
    ? `${forwardedProtoRaw}:`
    : `${req.protocol.toLowerCase()}:`;

  const candidates = new Set<string>();
  const forwardedHostRaw = String(req.headers['x-forwarded-host'] ?? '');
  for (const h of forwardedHostRaw.split(',')) {
    const trimmed = h.trim().toLowerCase();
    if (trimmed) candidates.add(trimmed);
  }
  const hostHeader = String(req.headers.host ?? '').trim().toLowerCase();
  if (hostHeader) candidates.add(hostHeader);

  if (!candidates.has(originHost)) return false;

  if (isLoopbackHost(originHostname)) {
    return originProto === 'http:' || originProto === 'https:';
  }
  return originProto === 'https:' || originProto === expectedProto;
}

function matchesAllowlist(originUrl: URL, rules: OriginRule[]): boolean {
  const originProto = originUrl.protocol.toLowerCase();
  const originHostname = originUrl.hostname.toLowerCase();
  const originPort = originUrl.port;

  for (const rule of rules) {
    if (originProto !== rule.protocol) continue;

    if (rule.isWildcardSubdomain && rule.suffix) {
      const portMatches = rule.port ? originPort === rule.port : originPort === '';
      if (
        portMatches &&
        originHostname.endsWith(rule.suffix) &&
        originHostname.length > rule.suffix.length
      ) {
        return true;
      }
      continue;
    }

    if (originHostname !== rule.hostnamePattern) continue;

    // Allow any dev port when an allowlist entry is bare http://localhost or http://127.0.0.1
    if (!rule.port && rule.protocol === 'http:' && isLoopbackHost(rule.hostnamePattern)) {
      return true;
    }

    if (originPort === rule.port) {
      return true;
    }
  }

  return false;
}

function applyCorsHeaders(res: Response, allowedOrigin: string): void {
  res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
  res.append('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, X-Requested-With, X-Profile-Token, Accept',
  );
  res.setHeader('Access-Control-Max-Age', '600');
}

export function verifyCsrfOrigin(req: Request, res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  const originHeader = req.headers.origin;
  const originRaw = Array.isArray(originHeader) ? originHeader[0] : originHeader;

  // Same-origin / direct requests without an Origin header are allowed
  if (!originRaw) {
    if (method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
    return;
  }

  const hostHeader = String(req.headers.host ?? '');
  const forwardedHost = String(req.headers['x-forwarded-host'] ?? '');

  let originUrl: URL;
  try {
    originUrl = new URL(String(originRaw));
    if (originUrl.protocol !== 'http:' && originUrl.protocol !== 'https:') {
      throw new Error('unsupported-scheme');
    }
  } catch {
    console.warn(
      `[ORIGIN_REJECTED] method=${method} path=${req.path} origin=${String(originRaw)} host=${hostHeader} xForwardedHost=${forwardedHost}`,
    );
    res.status(403).json({ error: ORIGIN_REJECTED_MESSAGE });
    return;
  }

  const allowed =
    isSameOriginRequest(originUrl, req) ||
    matchesAllowlist(originUrl, getConfiguredOriginRules());

  if (!allowed) {
    console.warn(
      `[ORIGIN_REJECTED] method=${method} path=${req.path} origin=${originUrl.origin} host=${hostHeader} xForwardedHost=${forwardedHost}`,
    );
    res.status(403).json({ error: ORIGIN_REJECTED_MESSAGE });
    return;
  }

  applyCorsHeaders(res, originUrl.origin);

  if (method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  next();
}

