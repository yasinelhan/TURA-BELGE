// Tura Belge — imza oluştururken "Yükle": fotoğraftaki imzanın arka planını kaldırma
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Görüntüleyicinin "İmza oluştur → Yükle" sekmesine bir seçenek eklenir. Seçenek açıkken seçilen
// (ya da sürüklenen) fotoğraf önce burada işlenir: kâğıt, gölge ve çizgiler saydamlaşır, yalnızca
// mürekkep kalır, görsel imzanın çevresinden kırpılır; sonra görüntüleyiciye bu PNG verilir.
// Seçenek kapalıyken görsel olduğu gibi (fotoğraf olarak) eklenir.
import { __ } from '../i18n';

export type InkColor = 'orijinal' | 'siyah' | 'lacivert';
const PREF = 'tura-belge:imza-arka-plan';
interface Pref {
  on: boolean;
  color: InkColor;
}
const readPref = (): Pref => {
  try {
    return { on: false, color: 'orijinal', ...(JSON.parse(localStorage.getItem(PREF) || '{}') as Partial<Pref>) };
  } catch {
    return { on: false, color: 'orijinal' };
  }
};
const savePref = (p: Pref) => {
  try {
    localStorage.setItem(PREF, JSON.stringify(p));
  } catch {
    /* depolama kapalı olabilir */
  }
};

const INK: Record<Exclude<InkColor, 'orijinal'>, [number, number, number]> = { siyah: [22, 22, 30], lacivert: [24, 44, 140] };
const MAX_SIDE = 1600;

/**
 * Arka planı kaldırır. Kâğıdın aydınlığı fotoğrafta yer yer değiştiği (gölge, ışık) için her bölgenin
 * kendi kâğıt parlaklığı kestirilir; mürekkep, çevresindeki kâğıda göre belirgin biçimde koyu olan yerdir.
 */
export async function removeBackground(src: Blob, color: InkColor = 'orijinal'): Promise<Blob> {
  const bmp = await createImageBitmap(src);
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k));
  const h = Math.max(1, Math.round(bmp.height * k));
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff'; // saydam PNG'lerde saydam yer kâğıt sayılır
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const n = w * h;
  const lum = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) lum[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];

  // Bölge bölge kâğıt parlaklığı: her karede parlaklığın üst %20'sinin alt sınırı (mürekkep az yer kaplar)
  const T = Math.max(16, Math.round(Math.max(w, h) / 24));
  const gx = Math.ceil(w / T);
  const gy = Math.ceil(h / T);
  const grid = new Float32Array(gx * gy);
  const hist = new Uint32Array(256);
  for (let by = 0; by < gy; by++)
    for (let bx = 0; bx < gx; bx++) {
      hist.fill(0);
      let cnt = 0;
      const x1 = Math.min(w, (bx + 1) * T);
      const y1 = Math.min(h, (by + 1) * T);
      for (let y = by * T; y < y1; y++) for (let x = bx * T; x < x1; x++, cnt++) hist[lum[y * w + x] | 0]++;
      let acc = 0;
      let v = 255;
      const want = cnt * 0.2;
      for (; v > 0; v--) {
        acc += hist[v];
        if (acc >= want) break;
      }
      grid[by * gx + bx] = Math.max(v, 40);
    }
  // Karelerin arası yumuşak geçsin (çift doğrusal ara değer)
  const bg = (x: number, y: number) => {
    const fx = Math.min(gx - 1, Math.max(0, x / T - 0.5));
    const fy = Math.min(gy - 1, Math.max(0, y / T - 0.5));
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const x1 = Math.min(gx - 1, x0 + 1);
    const y1 = Math.min(gy - 1, y0 + 1);
    const tx = fx - x0;
    const ty = fy - y0;
    const a = grid[y0 * gx + x0] * (1 - tx) + grid[y0 * gx + x1] * tx;
    const b = grid[y1 * gx + x0] * (1 - tx) + grid[y1 * gx + x1] * tx;
    return a * (1 - ty) + b * ty;
  };

  // Mürekkep: kâğıda göre en az %18 koyu; %45 ve üstü koyulukta tam opak, arası yumuşak (kenarlar tırtıklı olmasın)
  const LO = 0.18;
  const HI = 0.45;
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  const fixed = color === 'orijinal' ? null : INK[color];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const j = i * 4;
      const dark = 1 - lum[i] / bg(x, y);
      let a = (dark - LO) / (HI - LO);
      a = a <= 0 ? 0 : a >= 1 ? 1 : a * a * (3 - 2 * a);
      if (a > 0.25) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      if (fixed) {
        d[j] = fixed[0];
        d[j + 1] = fixed[1];
        d[j + 2] = fixed[2];
      } else if (a > 0) {
        // Fotoğraftaki mürekkep soluk görünür: rengi korunur, biraz koyulaştırılır
        const s = 0.78;
        d[j] *= s;
        d[j + 1] *= s;
        d[j + 2] *= s;
      }
      d[j + 3] = Math.round(a * 255);
    }
  ctx.putImageData(img, 0, 0);
  if (maxX < 0) throw new Error(__('Görselde imza bulunamadı'));

  // İmzanın çevresinden kırp (biraz pay bırakarak)
  const pad = Math.round(Math.max(maxX - minX, maxY - minY) * 0.04) + 4;
  const cx = Math.max(0, minX - pad);
  const cy = Math.max(0, minY - pad);
  const cw = Math.min(w, maxX + pad + 1) - cx;
  const ch = Math.min(h, maxY + pad + 1) - cy;
  const out = document.createElement('canvas');
  out.width = cw;
  out.height = ch;
  out.getContext('2d')!.drawImage(cv, cx, cy, cw, ch, 0, 0, cw, ch);
  return new Promise((res, rej) => out.toBlob((b) => (b ? res(b) : rej(new Error('PNG'))), 'image/png'));
}

const UPLOAD_SEL = 'input[type=file][accept*="image/png"][accept*="image/jpeg"]';
const REDISPATCH = '__turaBg';

/** Görüntüleyicinin gölge kökünü izler; imza "Yükle" sekmesi açılınca seçeneği ekler. Kaldırma işlevi döndürür. */
export function installSignatureBgOption(root: ShadowRoot, onToast: (msg: string) => void): () => void {
  let pref = readPref();

  const decorate = () => {
    const inputs = root.querySelectorAll<HTMLInputElement>(UPLOAD_SEL);
    if (!inputs.length) return;
    // Sekmenin bölmeleri (İmza, Paraf) tek bir satırda; seçenek o satırın altına bir kez eklenir
    const row = inputs[0].closest('.flex.gap-4') as HTMLElement | null;
    if (!row || row.nextElementSibling?.classList.contains('tura-sigbg')) return;
    const box = document.createElement('div');
    box.className = 'tura-sigbg';
    box.innerHTML = `
      <label class="tura-sigbg__on"><input type="checkbox"> <span><b>${__('Arka planı kaldır')}</b> ${__('(yalnızca imza kalsın)')}</span></label>
      <span class="tura-sigbg__color" role="radiogroup" aria-label="${__('Mürekkep rengi')}">
        <button type="button" data-c="orijinal">${__('Kendi rengi')}</button>
        <button type="button" data-c="siyah">${__('Siyah')}</button>
        <button type="button" data-c="lacivert">${__('Lacivert')}</button>
      </span>
      <small>${__('Kâğıda attığın imzanın fotoğrafını seç: kâğıt, gölge ve çizgiler silinir, imza kırpılır. Kapalıyken görsel olduğu gibi eklenir.')}</small>`;
    const cb = box.querySelector('input')!;
    const sync = () => {
      cb.checked = pref.on;
      box.classList.toggle('tura-sigbg--on', pref.on);
      box.querySelectorAll<HTMLButtonElement>('[data-c]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.c === pref.color)));
    };
    cb.addEventListener('change', () => {
      pref = { ...pref, on: cb.checked };
      savePref(pref);
      sync();
    });
    box.querySelectorAll<HTMLButtonElement>('[data-c]').forEach((b) =>
      b.addEventListener('click', () => {
        pref = { ...pref, color: b.dataset.c as InkColor };
        savePref(pref);
        sync();
      }),
    );
    sync();
    row.after(box);
  };

  /** İşlenmiş görseli görüntüleyicinin kendi dosya kutusuna verir */
  const feed = async (input: HTMLInputElement, file: File) => {
    if (/svg/i.test(file.type)) {
      onToast(__('SVG görselinin arka planı zaten saydam; olduğu gibi eklendi'));
    }
    let out: File = file;
    if (!/svg/i.test(file.type)) {
      try {
        const png = await removeBackground(file, pref.color);
        out = new File([png], file.name.replace(/\.[^.]+$/, '') + '-imza.png', { type: 'image/png' });
      } catch (err) {
        console.warn('[Tura Belge] imza arka planı kaldırılamadı', err);
        onToast((err as Error)?.message || __('Arka plan kaldırılamadı; görsel olduğu gibi eklendi'));
      }
    }
    const dt = new DataTransfer();
    dt.items.add(out);
    input.files = dt.files;
    const ev = new Event('change', { bubbles: true });
    (ev as unknown as Record<string, boolean>)[REDISPATCH] = true;
    input.dispatchEvent(ev);
  };

  const onChange = (e: Event) => {
    const input = e.target as HTMLInputElement;
    if (!pref.on || !(input instanceof HTMLInputElement) || !input.matches(UPLOAD_SEL)) return;
    if ((e as unknown as Record<string, boolean>)[REDISPATCH]) return;
    const file = input.files?.[0];
    if (!file) return;
    e.stopImmediatePropagation();
    void feed(input, file);
  };
  const onDrop = (e: DragEvent) => {
    if (!pref.on) return;
    const zone = (e.target as HTMLElement)?.closest?.('div[style*="height: 140px"]');
    const input = zone?.querySelector<HTMLInputElement>(UPLOAD_SEL);
    const file = e.dataTransfer?.files?.[0];
    if (!input || !file || !/^image\//.test(file.type)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    void feed(input, file);
  };

  if (!root.querySelector('style[data-tura-sigbg]')) {
    const st = document.createElement('style');
    st.setAttribute('data-tura-sigbg', '');
    st.textContent = SIGBG_CSS;
    root.appendChild(st);
  }
  const mo = new MutationObserver(decorate);
  mo.observe(root, { childList: true, subtree: true });
  root.addEventListener('change', onChange, true);
  root.addEventListener('drop', onDrop as EventListener, true);
  decorate();
  return () => {
    mo.disconnect();
    root.removeEventListener('change', onChange, true);
    root.removeEventListener('drop', onDrop as EventListener, true);
  };
}

/** Seçeneğin görünümü (görüntüleyicinin gölge köküne eklenir) */
export const SIGBG_CSS = `
.tura-sigbg{display:grid;gap:6px 12px;grid-template-columns:auto 1fr;align-items:center;padding:10px 12px;border:1px solid #e3cfad;border-radius:10px;background:#fffbf3;font-size:13px;color:#14205a}
.tura-sigbg__on{display:flex;gap:8px;align-items:center;cursor:pointer}
.tura-sigbg__on input{width:18px;height:18px;accent-color:#0b7a8f}
.tura-sigbg__color{display:flex;gap:6px;justify-self:end;opacity:.45;pointer-events:none}
.tura-sigbg--on .tura-sigbg__color{opacity:1;pointer-events:auto}
.tura-sigbg__color button{border:1px solid #e3cfad;background:#fff;border-radius:999px;padding:4px 10px;font:inherit;font-size:12px;color:#14205a;cursor:pointer}
.tura-sigbg__color button[aria-pressed=true]{background:#0b7a8f;border-color:#0b7a8f;color:#fff}
.tura-sigbg small{grid-column:1/-1;color:#5b6283;line-height:1.4}
`;
