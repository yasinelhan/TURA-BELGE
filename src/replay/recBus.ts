// Tura Belge — ders kaydı sürerken kalem izlerine zaman damgası vermek için ortak durum
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Kayıt başlayınca `recBus.start(id)`; kalem her izi bitirdiğinde `recBus.stamp(başlangıç)` ile
// [kayıt kimliği, başlangıç ms, bitiş ms] alır ve izin ek verisine (custom.rt) yazar.
// Duraklatılan süre sayılmaz: damga, kaydın içindeki gerçek ana karşılık gelir.

export type RecStamp = [id: string, startMs: number, endMs: number];

interface Active {
  id: string;
  /** Kaydın yapıldığı belge (yan yana iki belge açıkken yalnızca onun izleri damgalanır) */
  docId?: string;
  /** Kaydın başladığı an (performance.now) */
  t0: number;
  /** Toplam duraklatma süresi */
  paused: number;
  /** Şu an duraklatıldıysa başladığı an */
  pauseAt: number | null;
}

let active: Active | null = null;
const listeners = new Set<() => void>();

export const recBus = {
  start(id: string, docId?: string) {
    active = { id, docId, t0: performance.now(), paused: 0, pauseAt: null };
    listeners.forEach((f) => f());
  },
  pause() {
    if (active && active.pauseAt === null) active.pauseAt = performance.now();
  },
  resume() {
    if (active && active.pauseAt !== null) {
      active.paused += performance.now() - active.pauseAt;
      active.pauseAt = null;
    }
  },
  stop() {
    active = null;
    listeners.forEach((f) => f());
  },
  get recording() {
    return !!active;
  },
  /** Kaydın yapıldığı belge */
  get docId() {
    return active?.docId;
  },
  /** Kaydın içindeki şu an (ms); kayıt yoksa -1 */
  offset(): number {
    if (!active) return -1;
    const now = active.pauseAt ?? performance.now();
    return Math.max(0, Math.round(now - active.t0 - active.paused));
  },
  /** İz için damga: başlangıcı (offset) iz başlarken alınmış olmalı */
  stamp(start: number, docId?: string): RecStamp | null {
    if (!active || start < 0) return null;
    if (active.docId && docId && active.docId !== docId) return null;
    return [active.id, start, Math.max(start, this.offset())];
  },
  on(f: () => void) {
    listeners.add(f);
    return () => void listeners.delete(f);
  },
};
