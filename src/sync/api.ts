// Tura Belge — eşitleme sunucusuyla konuşma (eşitleme ve paylaşım bağlantıları ortak kullanır)
// SPDX-License-Identifier: AGPL-3.0-or-later
import { SYNC_URL } from '../config';
import { open, randomHex, seal, type Keys } from './kod';

/** Kullanılacak sunucu: eşitleme ayarı > tarayıcıda elle girilen > derlemedeki varsayılan */
export const serverUrl = (conf?: { url?: string } | null) => (conf?.url || localStorage.getItem('tura-belge:esitleme-sunucu') || SYNC_URL || '').replace(/\/+$/, '');

// ------------------------------------------------------------------ sunucu
export class SyncError extends Error {
  code: string;
  status: number;
  constructor(code: string, status: number) {
    super(code);
    this.code = code;
    this.status = status;
  }
}
export interface Api {
  base: string;
  keys: Keys;
}
export async function call<T>(api: Api, path: string, init: RequestInit = {}, auth = true): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${api.base}/v1/g/${api.keys.group}${path}`, {
      ...init,
      headers: { ...(auth ? { Authorization: `Bearer ${api.keys.token}` } : {}), ...(init.body && !(init.body instanceof Uint8Array) ? { 'Content-Type': 'application/json' } : {}), ...(init.headers ?? {}) },
      cache: 'no-store',
    });
  } catch {
    throw new SyncError('ag', 0);
  }
  if (!res.ok) {
    const j = (await res.json().catch(() => ({}))) as { hata?: string; seq?: number };
    const e = new SyncError(j.hata ?? `http-${res.status}`, res.status);
    throw e;
  }
  if (res.status === 204) return undefined as T;
  const ct = res.headers.get('Content-Type') ?? '';
  return (ct.includes('json') ? res.json() : res.arrayBuffer()) as Promise<T>;
}

export const PART = 1_500_000;

export async function upload(api: Api, bytes: ArrayBuffer, onPart?: () => void): Promise<{ blob: string; parts: number }> {
  const blob = randomHex(16);
  const u = new Uint8Array(bytes);
  const parts = Math.max(1, Math.ceil(u.length / PART));
  for (let i = 0; i < parts; i++) {
    const body = await seal(api.keys.key, u.subarray(i * PART, (i + 1) * PART), `${blob}:${i}`);
    await retry(() => call(api, `/parca/${blob}/${i}`, { method: 'PUT', body, headers: { 'Content-Type': 'application/octet-stream' } }));
    onPart?.();
  }
  return { blob, parts };
}
export async function download(api: Api, blob: string, parts: number, size: number, onPart?: () => void): Promise<ArrayBuffer> {
  const out = new Uint8Array(size);
  let at = 0;
  for (let i = 0; i < parts; i++) {
    const raw = await retry(() => call<ArrayBuffer>(api, `/parca/${blob}/${i}`));
    const plain = await open(api.keys.key, new Uint8Array(raw), `${blob}:${i}`);
    out.set(plain, at);
    at += plain.length;
    onPart?.();
  }
  return out.buffer.slice(0, at);
}
export async function retry<T>(fn: () => Promise<T>, n = 3): Promise<T> {
  for (let k = 0; ; k++) {
    try {
      return await fn();
    } catch (e) {
      const st = (e as SyncError).status ?? 0;
      if (k >= n - 1 || (st >= 400 && st < 500)) throw e;
      await new Promise((r) => setTimeout(r, 800 * (k + 1)));
    }
  }
}

