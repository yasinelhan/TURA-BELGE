// Tura Belge — yazı tanıma (OCR): Tesseract.js, tamamen cihazda çalışır
// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Worker } from 'tesseract.js';
import { degrees, type PDFDocument, type PDFPage } from 'pdf-lib';
import { __, N_ } from '../../i18n';

export type OcrLang = 'tur+eng' | 'tur' | 'eng';
export const OCR_LANGS: { v: OcrLang; t: string }[] = [
  { v: 'tur+eng', t: N_('Türkçe + İngilizce') },
  { v: 'tur', t: N_('Türkçe') },
  { v: 'eng', t: N_('İngilizce') },
];

export type OcrProgress = (p: { phase: 'yukleniyor' | 'taniyor'; progress: number }) => void;

/** Bir Tesseract işçisi ve o an onu dinleyen ilerleme bildirimi */
interface Slot {
  worker: Promise<Worker>;
  listen: OcrProgress | null;
}
let pool: { lang: OcrLang; slots: Slot[] } | null = null;

/**
 * Sayfadaki ışık eşit değilse (gölge, telefonla çekilmiş sayfa) yazıyı kâğıttan ayırmak için
 * bölgesel eşik (Sauvola) kullanılır; Tesseract'ın varsayılanı (Otsu) tek eşik kullanır ve
 * gölgeli yerlerdeki yazıyı siyah lekeye çevirir.
 */
const THRESHOLD = '2';

/** Dosya sunuluyor mu? HEAD desteklenmiyorsa GET ile yalnızca başlıklara bakılır (gövde okunmaz) */
async function probe(url: string): Promise<'ok' | 'missing' | 'offline'> {
  const good = (r: Response) => r.ok && !(r.headers.get('content-type') ?? '').includes('text/html');
  try {
    const head = await fetch(url, { method: 'HEAD' });
    if (good(head)) return 'ok';
  } catch {
    /* aşağıda GET ile denenir */
  }
  try {
    const res = await fetch(url);
    void res.body?.cancel().catch(() => undefined);
    return good(res) ? 'ok' : 'missing';
  } catch {
    return 'offline';
  }
}

/**
 * Dil verisinin nereden okunacağı; dönen değer: veri .gz mi.
 * Dil verileri normalde Tesseract'ın kendisi tarafından .gz olarak indirilir. .gz sunamayan
 * ortamlarda (Claude yapıtı) aynı veri base64 olarak .json içinde gelir; bu durumda veri,
 * Tesseract'ın kendi önbelleğine (idb-keyval varsayılan deposu, "./<dil>.traineddata")
 * önceden yazılır ve Tesseract onu oradan okur.
 * Android paketleyicisi (aapt) .gz uzantılı dosyaları paketlerken açar ve uzantıyı siler:
 * uygulamada veri "tur.traineddata" olarak durur (önceki sürümlerde yazı tanıma bu yüzden Android'de çalışmıyordu).
 */
async function prepareLangs(base: string, codes: string[]): Promise<boolean> {
  const first = codes[0];
  const gz = await probe(`${base}lang/${first}.traineddata.gz`);
  // Ağ yoksa (çevrimdışı) Tesseract kendi önbelleğinden okur
  if (gz === 'ok' || gz === 'offline') return true;
  if ((await probe(`${base}lang/${first}.traineddata`)) === 'ok') return false;
  const { get, set } = await import('idb-keyval');
  for (const code of codes) {
    const key = `./${code}.traineddata`;
    if (await get(key).catch(() => undefined)) continue;
    const js = await fetch(`${base}lang/${code}.traineddata.json`).catch(() => null);
    if (!js?.ok) throw new Error(__('Yazı tanıma dil verisi yüklenemedi.'));
    const bin = atob((await js.json()).gz as string);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    await set(key, out);
  }
  return true;
}

/**
 * Mobil uygulamada pakete yalnızca iki çekirdek konur (SIMD'li ve SIMD'siz; ~3,7 MB'lık "relaxed SIMD" çekirdeği yer
 * kaplamasın diye çıkarıldı). Tesseract.js kendisi seçerse olmayan dosyayı isteyebileceği için seçim burada yapılır.
 */
async function corePath(base: string): Promise<string> {
  if (import.meta.env.MODE !== 'native') return base + 'core';
  const simd = WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
  return `${base}core/tesseract-core-${simd ? 'simd-lstm' : 'lstm'}.wasm.js`;
}

function newSlot(lang: OcrLang): Slot {
  const slot: Slot = { worker: null as unknown as Promise<Worker>, listen: null };
  const base = new URL('vendor/tesseract/', document.baseURI).href;
  slot.worker = (async () => {
    const { createWorker, OEM, PSM } = await import('tesseract.js');
    slot.listen?.({ phase: 'yukleniyor', progress: 0 });
    const gzip = await prepareLangs(base, lang.split('+'));
    const w = await createWorker(lang.split('+'), OEM.LSTM_ONLY, {
      workerPath: base + 'worker.min.js',
      corePath: await corePath(base),
      langPath: base + 'lang',
      gzip,
      workerBlobURL: false,
      logger: (m) =>
        slot.listen?.({
          phase: m.status === 'recognizing text' ? 'taniyor' : 'yukleniyor',
          progress: typeof m.progress === 'number' ? m.progress : 0,
        }),
      errorHandler: () => undefined,
    });
    // Taranan sayfalar ~300 dpi; DPI bilgisi olmayan görsellerde Tesseract'ın yanlış tahminini önler
    await w.setParameters({ tessedit_pageseg_mode: PSM.AUTO, user_defined_dpi: '300', thresholding_method: THRESHOLD } as never);
    return w;
  })();
  return slot;
}

/** Bu cihazda aynı anda kaç sayfa tanınsın: her işçi ~80–120 MB bellek ve bir çekirdek kullanır */
export function ocrParallelism(): number {
  const cores = navigator.hardwareConcurrency || 2;
  const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 4;
  let n = cores >= 8 ? 3 : cores >= 4 ? 2 : 1;
  if (mem <= 2) n = 1;
  else if (mem <= 4) n = Math.min(n, 2);
  return n;
}

/** Bu dil için en az `n` işçi hazırlar (dil değiştiyse eskileri kapatılır) */
function getSlots(lang: OcrLang, n = 1): Slot[] {
  if (pool && pool.lang !== lang) {
    for (const s of pool.slots) s.worker.then((w) => w.terminate()).catch(() => undefined);
    pool = null;
  }
  if (!pool) pool = { lang, slots: [] };
  const p = pool;
  while (p.slots.length < n) {
    const slot = newSlot(lang);
    p.slots.push(slot);
    slot.worker.catch(() => {
      const i = p.slots.indexOf(slot);
      if (i >= 0) p.slots.splice(i, 1);
    });
  }
  return p.slots.slice(0, n);
}

export interface OcrResult {
  text: string;
  /** 0–100 */
  confidence: number;
  /** Yalnızca görünmez metin katmanı içeren tek sayfalık PDF */
  layer: Uint8Array;
}

/** Sayfa düzeni kipi: 3 = kendiliğinden (sayfa), 6 = tek metin bloğu (el yazısı seçimi), 11 = dağınık yazı (sayfadaki notlar) */
export type OcrLayout = 'sayfa' | 'blok' | 'dagnik';
const PSM: Record<OcrLayout, string> = { sayfa: '3', blok: '6', dagnik: '11' };

async function recognizeOn(slot: Slot, image: Blob, onProgress: OcrProgress | undefined, layout: OcrLayout | boolean): Promise<OcrResult> {
  const mode = layout === true ? 'blok' : layout === false ? 'sayfa' : layout;
  const block = mode !== 'sayfa';
  slot.listen = onProgress ?? null;
  try {
    const w = await slot.worker;
    // El yazısı gibi tek bir metin bloğu: sayfa düzeni çözümlemesi atlanır (PSM 6)
    if (block) await w.setParameters({ tessedit_pageseg_mode: PSM[mode] as never });
    const r = await w
      .recognize(image, { pdfTitle: 'Tura Belge', pdfTextOnly: true }, { text: true, pdf: true })
      .finally(() => (block ? w.setParameters({ tessedit_pageseg_mode: '3' as never }) : undefined));
    const pdf = r.data.pdf as unknown as ArrayLike<number> | null;
    if (!pdf) throw new Error(__('Metin katmanı oluşturulamadı.'));
    return { text: (r.data.text ?? '').trim(), confidence: r.data.confidence ?? 0, layer: Uint8Array.from(pdf) };
  } finally {
    slot.listen = null;
  }
}

/** Bir sayfa görüntüsündeki yazıyı tanır; aranabilir PDF için metin katmanını da üretir */
export async function ocrImage(
  image: Blob,
  lang: OcrLang,
  onProgress?: OcrProgress,
  opts: { block?: boolean; layout?: OcrLayout } = {},
): Promise<OcrResult> {
  const [slot] = getSlots(lang, 1);
  return recognizeOn(slot, image, onProgress, opts.layout ?? !!opts.block);
}

/**
 * Birçok görüntüyü aynı anda birkaç işçiyle tanır (çok çekirdekli cihazlarda sayfa sayısı arttıkça belirgin hızlanır).
 * `next` sıradaki görüntüyü hazırlar (null: iş kalmadı); sonuçlar `done` ile sırası belirsiz gelir.
 */
export async function ocrQueue(
  lang: OcrLang,
  count: number,
  next: (k: number) => Promise<Blob | { image: Blob; layout: OcrLayout }>,
  done: (k: number, r: OcrResult) => void,
  onProgress?: (finished: number, current: number) => void,
  signal?: AbortSignal,
  workers = ocrParallelism(),
): Promise<void> {
  const slots = getSlots(lang, Math.max(1, Math.min(workers, count)));
  let k = 0;
  let finished = 0;
  const partial = new Map<Slot, number>();
  const report = () => onProgress?.(finished, [...partial.values()].reduce((a, b) => a + b, 0));
  await Promise.all(
    slots.map(async (slot) => {
      while (k < count) {
        if (signal?.aborted) throw new DOMException(__('İptal edildi'), 'AbortError');
        const mine = k++;
        const job = await next(mine);
        const r = await recognizeOn(
          slot,
          job instanceof Blob ? job : job.image,
          (p) => {
            partial.set(slot, p.phase === 'taniyor' ? p.progress : 0);
            report();
          },
          job instanceof Blob ? false : job.layout,
        );
        partial.delete(slot);
        finished++;
        done(mine, r);
        report();
      }
    }),
  );
}

/** Tanıma için sayfa görüntüsü: gri tonlu PGM. PNG gibi sıkıştırılmadığı için hazırlaması ve Tesseract'ın okuması çok hızlı. */
export function grayPgm(img: { data: Uint8ClampedArray | Uint8Array; width: number; height: number }): Blob {
  const { width: w, height: h, data } = img;
  const head = new TextEncoder().encode(`P5\n${w} ${h}\n255\n`);
  const out = new Uint8Array(head.length + w * h);
  out.set(head, 0);
  for (let i = 0, j = 0, o = head.length; i < w * h; i++, j += 4, o++) {
    // Saydam yer kâğıt (beyaz) sayılır
    const a = data[j + 3];
    const l = (data[j] * 77 + data[j + 1] * 150 + data[j + 2] * 29) >> 8;
    out[o] = a === 255 ? l : 255 - (((255 - l) * a) >> 8);
  }
  return new Blob([out], { type: 'image/x-portable-graymap' });
}

/** İşçileri kapatır (bellek iade edilir) */
export async function closeOcr() {
  const p = pool;
  pool = null;
  if (p) await Promise.all(p.slots.map((s) => s.worker.then((w) => w.terminate()).catch(() => undefined)));
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Tesseract'ın metin katmanını sayfaya yerleştirir. Metin görünmezdir (çizim kipi 3) ama
 * seçilebilir, aranabilir ve kopyalanabilir.
 * `box` verilmezse sayfanın görünen alanının (CropBox) tamamı kullanılır; sayfa döndürmesi hesaba katılır.
 */
export async function placeTextLayer(doc: PDFDocument, page: PDFPage, layer: Uint8Array, box?: Box) {
  const [emb] = await doc.embedPdf(layer, [0]);
  if (box) {
    page.drawPage(emb, box);
    return;
  }
  const cb = page.getCropBox();
  const r = (((page.getRotation().angle % 360) + 360) % 360) as 0 | 90 | 180 | 270;
  // Görünen (döndürülmüş) sayfaya göre çizilen katmanı, döndürmenin tersiyle kullanıcı uzayına taşı
  const place = {
    0: { x: cb.x, y: cb.y, width: cb.width, height: cb.height, rotate: 0 },
    90: { x: cb.x + cb.width, y: cb.y, width: cb.height, height: cb.width, rotate: 90 },
    180: { x: cb.x + cb.width, y: cb.y + cb.height, width: cb.width, height: cb.height, rotate: 180 },
    270: { x: cb.x, y: cb.y + cb.height, width: cb.height, height: cb.width, rotate: 270 },
  }[r];
  page.drawPage(emb, { x: place.x, y: place.y, width: place.width, height: place.height, rotate: degrees(place.rotate) });
}
