// Tura Belge — kullanıcının o an yazıp yazmadığı: ağır arka plan işleri (otomatik kayıt) yazarken bekler
// SPDX-License-Identifier: AGPL-3.0-or-later

/** Son kalem/silgi hareketinin zamanı (performance.now) */
export const activity = { pen: 0 };

export const markPen = () => {
  activity.pen = performance.now();
};

/** Kullanıcı son `ms` içinde yazdı mı */
export const writingRecently = (ms = 2000) => performance.now() - activity.pen < ms;

type IdleWin = Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };

/** Tarayıcı boşta kalınca (en geç `timeout` ms sonra) çalıştırır */
export function whenIdle(fn: () => void, timeout = 1000): () => void {
  const w = window as IdleWin;
  if (w.requestIdleCallback) {
    const id = w.requestIdleCallback(fn, { timeout });
    return () => w.cancelIdleCallback?.(id);
  }
  const t = window.setTimeout(fn, 50);
  return () => window.clearTimeout(t);
}
