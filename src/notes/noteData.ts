// Tura Belge — not kartı: bir PDF bölgesine eklenen not, bağlantılar (video dahil) ve ses kayıtları
// Veriler notun içinde (PDF'teki /EPDFCustom alanında) saklanır; böylece dosyayla birlikte taşınır.
// Not yazısı ve bağlantılar ayrıca notun yorum metnine yazılır: başka PDF programlarında da okunur.
// SPDX-License-Identifier: AGPL-3.0-or-later
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { PdfAnnotationObject } from '@embedpdf/models';
import { __ } from '../i18n';

export interface NoteLink {
  url: string;
  /** İsteğe bağlı kısa ad */
  title?: string;
}
export interface NoteAudio {
  id: string;
  mime: string;
  /** Süre (sn) */
  dur: number;
  /** Kayıt zamanı (ms) */
  at: number;
  /** Base64 ses verisi */
  data: string;
}
export interface NoteData {
  v: 1;
  note: string;
  links: NoteLink[];
  audio: NoteAudio[];
}
export interface NoteRef {
  pageIndex: number;
  id: string;
}

/** Not kartı vurgusunun rengi (sarı vurgulardan ayrılsın) */
export const NOTE_COLOR = '#58C4D3';
/** Bir ses kaydının en uzun süresi (sn): PDF şişmesin */
export const MAX_REC_SEC = 300;

export const emptyNote = (): NoteData => ({ v: 1, note: '', links: [], audio: [] });

export function noteOf(o: PdfAnnotationObject | undefined): NoteData | null {
  const tn = (o as any)?.custom?.tn;
  if (!tn || typeof tn !== 'object') return null;
  return { v: 1, note: String(tn.note ?? ''), links: Array.isArray(tn.links) ? tn.links : [], audio: Array.isArray(tn.audio) ? tn.audio : [] };
}

export const hasContent = (n: NoteData | null) => !!n && (!!n.note.trim() || n.links.length > 0 || n.audio.length > 0);

export const fmtDur = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

/** Yorum metni: not + bağlantılar + ses kayıtlarının özeti (başka programlarda da görünsün) */
export function contentsOf(n: NoteData): string {
  const lines: string[] = [];
  if (n.note.trim()) lines.push(n.note.trim());
  for (const l of n.links) lines.push(`${isVideo(l.url) ? '▶' : '🔗'} ${l.title ? `${l.title}: ` : ''}${l.url}`);
  if (n.audio.length)
    lines.push(`🎙 ${__('{0} sesli not ({1}) — Tura Belge ile dinlenir', [n.audio.length, fmtDur(n.audio.reduce((a, x) => a + x.dur, 0))])}`);
  return lines.join('\n');
}

/** Yazılan adresi düzeltir (https:// ekler); geçersizse null */
export function normalizeUrl(raw: string): string | null {
  let s = raw.trim();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s;
  try {
    const u = new URL(s);
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) return null;
    return u.href;
  } catch {
    return null;
  }
}

export function isVideo(url: string): boolean {
  try {
    const u = new URL(url);
    return /(^|\.)(youtube\.com|youtu\.be|vimeo\.com|dailymotion\.com|twitch\.tv)$/.test(u.hostname) || /\.(mp4|webm|mov|m4v)$/i.test(u.pathname);
  } catch {
    return false;
  }
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export const audioSrc = (a: NoteAudio) => `data:${a.mime};base64,${a.data}`;
