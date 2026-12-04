// Tura Kalem — kementle seçilenleri kopyala / kes / yapıştır (uygulama içi pano; belgeler arasında da çalışır)
// SPDX-License-Identifier: AGPL-3.0-or-later
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useSyncExternalStore } from 'react';
import { PdfAnnotationSubtype, type PdfAnnotationObject } from '@embedpdf/models';

export interface ClipItem {
  annotation: PdfAnnotationObject;
  /** Damga (görsel) notlarının görüntü verisi */
  ctx?: unknown;
}

interface Clip {
  items: ClipItem[];
  /** Kopyalandığı sayfa */
  page: number;
  /** Her sayfaya kaç kez yapıştırıldı: üst üste binmesin diye her seferinde biraz kaydırılır */
  count: Record<number, number>;
}

let clip: Clip | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export function setClip(items: ClipItem[], page: number, cut: boolean) {
  // Kesilen ilk yapıştırmada aynı yere, kopyalanan ise biraz kayık konur
  clip = items.length ? { items, page, count: { [page]: cut ? 0 : 1 } } : null;
  emit();
}

export const getClip = () => clip;

/** Panodaki öge sayısı (değişince bileşen yeniden çizilir) */
export function useClipCount(): number {
  return useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => clip?.items.length ?? 0,
    () => 0,
  );
}

/** Bir sonraki yapıştırmanın kayması (pt) */
export function nextOffset(page: number): number {
  if (!clip) return 0;
  const n = clip.count[page] ?? 0;
  clip.count[page] = n + 1;
  return n * 16;
}

type R = { origin: { x: number; y: number }; size: { width: number; height: number } };
const mvR = (r: R | undefined, dx: number, dy: number): R | undefined =>
  r && { origin: { x: r.origin.x + dx, y: r.origin.y + dy }, size: { ...r.size } };
const mvP = (p: { x: number; y: number }, dx: number, dy: number) => ({ x: p.x + dx, y: p.y + dy });

/** Notların kapladığı alan (sayfa dışına taşmasın diye) */
export function boundsOf(list: PdfAnnotationObject[]) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const o of list) {
    const r = o.rect;
    x0 = Math.min(x0, r.origin.x);
    y0 = Math.min(y0, r.origin.y);
    x1 = Math.max(x1, r.origin.x + r.size.width);
    y1 = Math.max(y1, r.origin.y + r.size.height);
  }
  return { x0, y0, x1, y1 };
}

/** Notun kopyası: yeni kimlik, yeni sayfa, kaydırılmış konum */
export function moved(o: PdfAnnotationObject, pageIndex: number, dx: number, dy: number, author: string): PdfAnnotationObject {
  const c: any = structuredClone(o);
  c.id = crypto.randomUUID();
  c.pageIndex = pageIndex;
  c.rect = mvR(c.rect, dx, dy);
  if (c.unrotatedRect) c.unrotatedRect = mvR(c.unrotatedRect, dx, dy);
  if (Array.isArray(c.vertices)) c.vertices = c.vertices.map((p: any) => mvP(p, dx, dy));
  if (Array.isArray(c.inkList)) c.inkList = c.inkList.map((s: any) => ({ ...s, points: s.points.map((p: any) => mvP(p, dx, dy)) }));
  if (c.linePoints) c.linePoints = { start: mvP(c.linePoints.start, dx, dy), end: mvP(c.linePoints.end, dx, dy) };
  if (Array.isArray(c.segmentRects)) c.segmentRects = c.segmentRects.map((r: R) => mvR(r, dx, dy));
  if (Array.isArray(c.calloutLine)) c.calloutLine = c.calloutLine.map((p: any) => mvP(p, dx, dy));
  // Tura Kalem izinin orta çizgisi de taşınır (güzelleştirme/tanıma doğru yerde çalışsın)
  if (c.custom?.tura === 'kalem' && Array.isArray(c.custom.p)) {
    c.custom = {
      ...c.custom,
      p: c.custom.p.map(([x, y, pr]: number[]) => [x + dx, y + dy, pr]),
      b: [c.custom.b[0] + dx, c.custom.b[1] + dy, c.custom.b[2], c.custom.b[3]],
    };
  }
  delete c.inReplyToId;
  delete c.modified;
  c.author = author || c.author;
  c.created = new Date();
  return c;
}

/** Yapıştırılamayacak not türleri (bağlantı, form alanı, yanıt) */
export const copyable = (o: PdfAnnotationObject) =>
  o.type !== PdfAnnotationSubtype.LINK && o.type !== PdfAnnotationSubtype.WIDGET && o.type !== PdfAnnotationSubtype.POPUP && !(o as any).inReplyToId;
