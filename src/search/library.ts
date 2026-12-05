// Tura Belge — kitaplıkta arama
// Belgelerin seçilebilir yazısı (asistanın önbelleği) her zaman aranır. Taranmış sayfalar ve el yazısı ise
// yalnızca kullanıcı "tara" deyince yazı tanımayla dizine eklenir; sonuçlar bu cihazda saklanır.
// Sayfa başına imza tutulur: belge değişince yalnızca kalem izi değişen sayfalar yeniden tanınır.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { createStore, del, get, set } from 'idb-keyval';
import type { PdfAnnotationObject } from '@embedpdf/models';
import type { PDFDict as PdfDict } from 'pdf-lib';
import { docText, fold } from '../ai/sources';
import { inkScale, type P2 } from '../pen/geometry';
import { listDocs, loadDocBytes, type DocMeta } from '../lib/storage';

const VERSION = 1;

export type HitSource = 'metin' | 'tarama' | 'yazi' | 'ad';

interface OcrPage {
  n: number;
  src: 'tarama' | 'yazi';
  sig: string;
  text: string;
}
interface OcrIndex {
  v: number;
  at: number;
  pages: OcrPage[];
}

export interface SearchHit {
  doc: DocMeta;
  /** PDF'te sayfa, notta bölüm (yoksa yalnızca adla eşleşme) */
  n?: number;
  title?: string;
  src: HitSource;
  /** Eşleşen yerin çevresi: [önce, eşleşen, sonra] */
  snippet?: [string, string, string];
  score: number;
}

let store: ReturnType<typeof createStore> | null = null;
const idb = () => (store ??= createStore('tura-belge-arama', 'tanima'));
const memo = new Map<string, OcrIndex | null>();

async function getIndex(id: string): Promise<OcrIndex | null> {
  if (memo.has(id)) return memo.get(id)!;
  const r = (await get<OcrIndex>(id, idb()).catch(() => undefined)) ?? null;
  const ok = r && r.v === VERSION ? r : null;
  memo.set(id, ok);
  return ok;
}
export async function forgetIndex(id: string) {
  memo.delete(id);
  await del(id, idb()).catch(() => undefined);
}

/** Yazı tanıma dizinine alınabilecek ama henüz alınmamış (ya da sonradan değişmiş) PDF'ler */
export async function staleDocs(docs?: DocMeta[]): Promise<DocMeta[]> {
  const list = (docs ?? (await listDocs())).filter((d) => !d.kind || d.kind === 'pdf');
  const out: DocMeta[] = [];
  for (const d of list) {
    const ix = await getIndex(d.id);
    if (!ix || ix.at !== d.updatedAt) out.push(d);
  }
  return out;
}

// ------------------------------------------------------------------ arama

const words = (q: string) =>
  fold(q)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 2);

/** Katlanmış metinde bir sözcüğün yeri; katlama harf sayısını değiştirmediği için konum özgün metne de uyar */
function snippetOf(text: string, folded: string, w: string): [string, string, string] {
  const i = folded.indexOf(w);
  const a = Math.max(0, i - 70);
  const b = Math.min(text.length, i + w.length + 90);
  const clean = (s: string) => s.replace(/\s+/g, ' ');
  return [(a > 0 ? '…' : '') + clean(text.slice(a, i)).trimStart(), text.slice(i, i + w.length), clean(text.slice(i + w.length, b)).trimEnd() + (b < text.length ? '…' : '')];
}

/** Tek bir metinde bütün sözcükler geçiyor mu; puan: geçiş sayısı */
function matchText(text: string, ws: string[]): { score: number; snippet: [string, string, string] } | null {
  const f = fold(text);
  // fold() Türkçe harfleri tek harfe indirir; uzunluk değişirse (nadir: birleşik işaretler) konum kayabilir
  const same = f.length === text.length;
  let score = 0;
  for (const w of ws) {
    let k = f.indexOf(w);
    if (k < 0) return null;
    while (k >= 0 && score < 50) {
      score++;
      k = f.indexOf(w, k + w.length);
    }
  }
  const snippet: [string, string, string] = same ? snippetOf(text, f, ws[0]) : ['', text.slice(0, 160), ''];
  return { score, snippet };
}

export interface SearchProgress {
  done: number;
  total: number;
}

/**
 * Kitaplıkta arar. Yazısı henüz çıkarılmamış belgeler bu sırada çıkarılır (sonra önbellekten gelir).
 * onPartial ile sonuçlar geldikçe bildirilir.
 */
export async function searchLibrary(
  query: string,
  docs: DocMeta[],
  opts: { signal?: AbortSignal; onPartial?: (hits: SearchHit[], p: SearchProgress) => void } = {},
): Promise<SearchHit[]> {
  const ws = words(query);
  if (!ws.length) return [];
  const hits: SearchHit[] = [];
  const sorted = [...docs].sort((a, b) => b.updatedAt - a.updatedAt);
  let done = 0;
  for (const d of sorted) {
    if (opts.signal?.aborted) break;
    const nameHit = matchText(d.name, ws);
    if (nameHit) hits.push({ doc: d, src: 'ad', score: 1000 + nameHit.score });
    const per: SearchHit[] = [];
    try {
      const t = await docText(d);
      for (const p of t.pages) {
        const m = matchText(p.text, ws);
        if (m) per.push({ doc: d, n: p.n, title: p.title, src: 'metin', snippet: m.snippet, score: m.score });
      }
    } catch {
      /* açılamayan belge atlanır */
    }
    const ix = await getIndex(d.id);
    for (const p of ix?.pages ?? []) {
      const m = matchText(p.text, ws);
      // Aynı sayfa hem metinde hem el yazısında eşleşebilir; ikisi de gösterilir (el yazısı ayrı bir bilgi)
      if (m && !(p.src === 'tarama' && per.some((h) => h.n === p.n))) per.push({ doc: d, n: p.n, src: p.src, snippet: m.snippet, score: m.score });
    }
    per.sort((a, b) => b.score - a.score || (a.n ?? 0) - (b.n ?? 0));
    hits.push(...per);
    done++;
    opts.onPartial?.(order(hits), { done, total: sorted.length });
  }
  return order(hits);
}

/** Belgeler toplam puanına göre, belge içindeki sayfalar sırayla */
function order(hits: SearchHit[]): SearchHit[] {
  const total = new Map<string, number>();
  for (const h of hits) total.set(h.doc.id, (total.get(h.doc.id) ?? 0) + h.score);
  return [...hits].sort((a, b) => (total.get(b.doc.id)! - total.get(a.doc.id)!) || (a.doc.id < b.doc.id ? -1 : a.doc.id > b.doc.id ? 1 : 0) || (a.src === 'ad' ? -1 : b.src === 'ad' ? 1 : (a.n ?? 0) - (b.n ?? 0)));
}

// ------------------------------------------------------------------ yazı tanıma dizini

type Pt = { x: number; y: number };
/** Kalem izi (Tura Kalem: dolu çokgen; başka uygulamalar: mürekkep çizgisi) — fosforlu kalem hariç */
function inkShapes(annots: PdfAnnotationObject[]): { poly?: Pt[]; lines?: Pt[][]; w?: number }[] {
  const out: { poly?: Pt[]; lines?: Pt[][]; w?: number }[] = [];
  for (const o of annots) {
    const a = o as PdfAnnotationObject & { vertices?: Pt[]; inkList?: { points: Pt[] }[]; custom?: { tura?: string; k?: string }; strokeWidth?: number; opacity?: number };
    if (a.custom?.k === 'fosforlu' || (a.opacity ?? 1) < 0.6) continue;
    if (a.custom?.tura === 'kalem' && a.vertices?.length) out.push({ poly: a.vertices });
    else if (a.inkList?.length) out.push({ lines: a.inkList.map((s) => s.points), w: a.strokeWidth || 1.5 });
  }
  return out;
}
const sigOf = (shapes: ReturnType<typeof inkShapes>) => {
  let h = 2166136261;
  const add = (p: Pt) => {
    h = Math.imul(h ^ Math.round(p.x * 10), 16777619);
    h = Math.imul(h ^ Math.round(p.y * 10), 16777619);
  };
  for (const s of shapes) {
    s.poly?.forEach(add);
    s.lines?.forEach((l) => l.forEach(add));
  }
  return `y${shapes.length}-${(h >>> 0).toString(36)}`;
};

/**
 * Kalem izlerini beyaz kâğıda siyah çizer (sayfanın yazısı karışmasın diye yalnızca izler).
 * İzlerin kapladığı alan kırpılıp büyütülür: Tesseract ince ve küçük yazıyı kaçırıyor.
 */
async function inkImage(shapes: ReturnType<typeof inkShapes>): Promise<Blob> {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const grow = (p: Pt) => {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  };
  for (const s of shapes) {
    s.poly?.forEach(grow);
    s.lines?.forEach((l) => l.forEach(grow));
  }
  const k = inkScale(shapes.map((s) => (s.poly ?? s.lines!.flat()).map((p) => [p.x, p.y] as P2)), Math.max(1, x1 - x0, y1 - y0));
  const pad = 32;
  const W = Math.round((x1 - x0) * k) + pad * 2;
  const H = Math.round((y1 - y0) * k) + pad * 2;
  const X = (p: Pt) => (p.x - x0) * k + pad;
  const Y = (p: Pt) => (p.y - y0) * k + pad;
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), { width: W, height: H });
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#000';
  g.strokeStyle = '#000';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const s of shapes) {
    if (s.poly) {
      g.beginPath();
      s.poly.forEach((p, i) => (i ? g.lineTo(X(p), Y(p)) : g.moveTo(X(p), Y(p))));
      g.closePath();
      g.fill();
      // İnce kalem izleri biraz kalınlaştırılır
      g.lineWidth = 3;
      g.stroke();
    }
    for (const l of s.lines ?? []) {
      g.lineWidth = Math.max(3, (s.w ?? 1.5) * k);
      g.beginPath();
      l.forEach((p, i) => (i ? g.lineTo(X(p), Y(p)) : g.moveTo(X(p), Y(p))));
      g.stroke();
    }
  }
  if ('convertToBlob' in c) return (c as OffscreenCanvas).convertToBlob({ type: 'image/png' });
  return new Promise((res, rej) => (c as HTMLCanvasElement).toBlob((b) => (b ? res(b) : rej(new Error('png'))), 'image/png'));
}

/** Hangi sayfalarda görüntü var (taranmış sayfa adayı). Boş defter sayfası gibi yalnızca çizgi olan sayfalar tanınmaz. */
async function pagesWithImages(bytes: ArrayBuffer): Promise<Set<number> | null> {
  try {
    const { PDFDocument, PDFDict, PDFName, PDFStream } = await import('pdf-lib');
    const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false, throwOnInvalidObject: false });
    const out = new Set<number>();
    const IMAGE = PDFName.of('Image');
    const FORM = PDFName.of('Form');
    const XOBJECT = PDFName.of('XObject');
    const hasImage = (xo: PdfDict | undefined, depth: number): boolean =>
      !!xo &&
      xo.keys().some((k) => {
        const o = xo.lookup(k);
        const dict = o instanceof PDFStream ? o.dict : o instanceof PDFDict ? o : null;
        if (!dict) return false;
        const st = dict.get(PDFName.of('Subtype'));
        if (st === IMAGE) return true;
        // Form XObject: içindeki görüntülere de bakılır
        return st === FORM && depth < 2 && hasImage(dict.lookupMaybe(PDFName.of('Resources'), PDFDict)?.lookupMaybe(XOBJECT, PDFDict), depth + 1);
      });
    pdf.getPages().forEach((p, i) => {
      if (hasImage(p.node.Resources()?.lookupMaybe(XOBJECT, PDFDict), 0)) out.add(i);
    });
    return out;
  } catch {
    return null; // okunamadıysa: yazısız her sayfa taranmış sayılır
  }
}

export interface IndexProgress {
  doc: number;
  docs: number;
  name: string;
  page: number;
  pages: number;
}

/**
 * Seçilen belgelerin taranmış sayfalarını ve el yazısını tanıyıp dizine ekler.
 * Daha önce tanınmış ve değişmemiş sayfalar yeniden tanınmaz.
 */
export async function indexDocs(docs: DocMeta[], onProgress?: (p: IndexProgress) => void, signal?: AbortSignal): Promise<{ pages: number }> {
  const [{ openRenderDoc }, ocr] = await Promise.all([import('../tools/lib/render'), import('../tools/lib/ocr')]);
  let recognized = 0;
  try {
    for (let di = 0; di < docs.length; di++) {
      const d = docs[di];
      if (signal?.aborted) break;
      const bytes = await loadDocBytes(d.id);
      if (!bytes) continue;
      const old = await getIndex(d.id);
      const reuse = new Map((old?.pages ?? []).map((p) => [`${p.n}|${p.sig}`, p]));
      const pages: OcrPage[] = [];
      const images = await pagesWithImages(bytes);
      const doc = await openRenderDoc(bytes);
      try {
        // Önce ne tanınacağı belirlenir (sayfa yazısı yoksa tarama; kalem izi varsa el yazısı)
        const jobs: { n: number; src: OcrPage['src']; sig: string; image: () => Promise<Blob | { image: Blob; layout: 'dagnik' }> }[] = [];
        for (let i = 0; i < doc.pageCount; i++) {
          const n = i + 1;
          const text = await doc.text(i).catch(() => '');
          if (text.replace(/\s/g, '').length < 15 && (!images || images.has(i))) {
            const sz = doc.sizePt(i);
            const sig = `t${Math.round(sz.w)}x${Math.round(sz.h)}`;
            const hit = reuse.get(`${n}|${sig}`);
            if (hit) pages.push(hit);
            else
              jobs.push({
                n,
                src: 'tarama',
                sig,
                image: async () => ocr.grayPgm(await doc.renderRaw(i, 200)),
              });
          }
          // Kalem izleri ayrıca, yalnız başlarına okunur (sayfadaki baskı yazıyla karışmasın)
          const shapes = inkShapes(await doc.annotations(i).catch(() => []));
          if (!shapes.length) continue;
          const sig = sigOf(shapes);
          const hit = reuse.get(`${n}|${sig}`);
          if (hit) pages.push(hit);
          // Sayfaya dağılmış notlar: "dağınık yazı" kipi (tek blok sanılınca satırlar kaçabiliyor)
          else jobs.push({ n, src: 'yazi', sig, image: async () => ({ image: await inkImage(shapes), layout: 'dagnik' }) });
        }
        let finished = 0;
        onProgress?.({ doc: di + 1, docs: docs.length, name: d.name, page: 0, pages: jobs.length });
        if (jobs.length) {
          await ocr.ocrQueue(
            'tur+eng',
            jobs.length,
            (k) => jobs[k].image(),
            (k, r) => {
              const j = jobs[k];
              const text = r.text.replace(/\s+\n/g, '\n').trim();
              if (text.replace(/\s/g, '').length >= 2 && r.confidence >= 20) pages.push({ n: j.n, src: j.src, sig: j.sig, text });
              else pages.push({ n: j.n, src: j.src, sig: j.sig, text: '' });
              recognized++;
              onProgress?.({ doc: di + 1, docs: docs.length, name: d.name, page: ++finished, pages: jobs.length });
            },
            undefined,
            signal,
          );
        }
      } finally {
        doc.close();
      }
      const ix: OcrIndex = { v: VERSION, at: d.updatedAt, pages: pages.sort((a, b) => a.n - b.n) };
      memo.set(d.id, ix);
      await set(d.id, ix, idb()).catch(() => undefined);
    }
  } finally {
    // Tanıma işçileri bellekte yer tutar; iş bitince kapatılır
    void ocr.closeOcr();
  }
  return { pages: recognized };
}
