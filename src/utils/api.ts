import { loadStoredProfileAuth } from './localStore';

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;

  constructor(message: string, status: number, data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export function getAuthHeaders(extra?: HeadersInit): Headers {
  const headers = new Headers(extra);
  headers.set('X-Requested-With', 'SiPencatat');
  const stored = loadStoredProfileAuth();
  if (stored?.token) {
    headers.set('Authorization', `Bearer ${stored.token}`);
  }
  return headers;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = getAuthHeaders(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...options,
    headers,
    cache: 'no-store',
  });

  const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
  const data = contentType.includes('application/json')
    ? ((await res.json().catch(() => ({}))) as Record<string, unknown>)
    : {};

  if (!res.ok) {
    const msg =
      typeof data.error === 'string' && data.error
        ? data.error
        : `Permintaan gagal (${res.status}). Coba lagi.`;
    throw new ApiError(msg, res.status, data);
  }

  return data as T;
}

export async function fetchProtectedBlobUrl(path: string): Promise<string> {
  const res = await fetch(path, {
    headers: getAuthHeaders(),
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new ApiError(`Gagal memuat berkas (${res.status}).`, res.status);
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Gagal membaca berkas.'));
    reader.readAsDataURL(file);
  });
}
