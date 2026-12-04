// Tura Kalem — kalem ucunun titremesini alan uyarlanır süzgeç (One-Euro, Casiez vd. 2012).
// Yavaş hareketlerde güçlü yumuşatır (titreme gider), hızlı hareketlerde az yumuşatır (gecikme olmaz).
// Ekran pikseli üzerinde çalışır: titreme cihazın sayısallaştırıcısından gelir, yakınlaştırmadan bağımsızdır.
// SPDX-License-Identifier: AGPL-3.0-or-later

class OneEuro {
  private x: number | null = null;
  private dx = 0;
  private t = 0;
  private minCutoff: number;
  private beta: number;
  private dCutoff: number;
  constructor(minCutoff: number, beta: number, dCutoff = 1) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
  }
  private static alpha(cutoff: number, dt: number) {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }
  filter(v: number, tMs: number): number {
    if (this.x === null) {
      this.x = v;
      this.t = tMs;
      return v;
    }
    const dt = Math.max(0.001, (tMs - this.t) / 1000);
    this.t = tMs;
    const raw = (v - this.x) / dt;
    this.dx += OneEuro.alpha(this.dCutoff, dt) * (raw - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += OneEuro.alpha(cutoff, dt) * (v - this.x);
    return this.x;
  }
}

/** Kalem noktası süzgeci: konum (px) ve basınç */
export class InkFilter {
  private fx: OneEuro;
  private fy: OneEuro;
  private p: number | null = null;
  private pa: number;
  /** @param smooth Titreme düzeltme ayarı 0–1 (1: en güçlü) */
  constructor(smooth: number) {
    const s = Math.min(1, Math.max(0, smooth));
    // 0 → 13 Hz (neredeyse ham), 0,5 → 4 Hz, 1 → 1 Hz (yavaş harekette çok güçlü);
    // hız arttıkça süzgeç açılır (beta): hızlı yazarken iz kalemin ucundan geri kalmaz
    const minCutoff = 12 * (1 - s) * (1 - s) + 1;
    const beta = 0.1;
    this.fx = new OneEuro(minCutoff, beta);
    this.fy = new OneEuro(minCutoff, beta);
    this.pa = 0.6 - 0.35 * s;
  }
  push(x: number, y: number, pressure: number, tMs: number): [number, number, number] {
    this.p = this.p === null ? pressure : this.p + this.pa * (pressure - this.p);
    return [this.fx.filter(x, tMs), this.fy.filter(y, tMs), this.p];
  }
}
