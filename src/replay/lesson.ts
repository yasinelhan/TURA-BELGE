// Tura Belge — ders kayıtları: ses PDF'in içine ek dosya olarak konur, kalem izleri kaydın anlarına bağlanır
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Ses, PDF'in "ekler" bölümüne gömülür (EmbeddedFiles); böylece belgeyle birlikte taşınır, başka PDF
// programlarında da ek olarak görünür ve indirilebilir. Hangi ekin Tura ders kaydı olduğu, ekin
// açıklamasındaki küçük JSON'dan anlaşılır.
import type { PluginRegistry, AnnotationPlugin, ScrollPlugin } from '@embedpdf/react-pdf-viewer';
import type { PdfAttachmentObject, PdfDocumentObject } from '@embedpdf/models';
import { ViewerBridge, type PenCustom } from '../pen/viewerBridge';

export interface LessonMeta {
  tura: 'kayit';
  v: 1;
  id: string;
  /** Süre (ms) */
  dur: number;
  /** Kaydın başladığı tarih (ms) */
  at: number;
  mime: string;
}
export interface Lesson {
  meta: LessonMeta;
  att: PdfAttachmentObject;
}

interface EngineApi {
  getAttachments(doc: PdfDocumentObject): { toPromise(): Promise<PdfAttachmentObject[]> };
  addAttachment(doc: PdfDocumentObject, p: { name: string; description: string; mimeType: string; data: ArrayBuffer }): { toPromise(): Promise<boolean> };
  removeAttachment(doc: PdfDocumentObject, a: PdfAttachmentObject): { toPromise(): Promise<boolean> };
  readAttachmentContent(doc: PdfDocumentObject, a: PdfAttachmentObject): { toPromise(): Promise<ArrayBuffer> };
}

const engineOf = (r: PluginRegistry) => r.getEngine() as unknown as EngineApi;
const docOf = (r: PluginRegistry, docId: string) =>
  (r.getStore().getState() as unknown as { core: { documents: Record<string, { document?: PdfDocumentObject | null }> } }).core.documents[docId]?.document ?? null;

const parseMeta = (d: string): LessonMeta | null => {
  try {
    const m = JSON.parse(d) as LessonMeta;
    return m?.tura === 'kayit' && m.id ? m : null;
  } catch {
    return null;
  }
};

export async function listLessons(r: PluginRegistry, docId: string): Promise<Lesson[]> {
  const doc = docOf(r, docId);
  if (!doc) return [];
  const atts = await engineOf(r).getAttachments(doc).toPromise().catch(() => [] as PdfAttachmentObject[]);
  return atts
    .map((att) => ({ att, meta: parseMeta(att.description ?? '') }))
    .filter((x): x is Lesson => !!x.meta)
    .sort((a, b) => a.meta.at - b.meta.at);
}

const ext = (mime: string) => (/mp4|aac/.test(mime) ? 'm4a' : /ogg/.test(mime) ? 'ogg' : 'webm');

export async function addLesson(r: PluginRegistry, docId: string, blob: Blob, meta: LessonMeta): Promise<void> {
  const doc = docOf(r, docId);
  if (!doc) throw new Error('doc');
  const d = new Date(meta.at);
  const p = (n: number) => String(n).padStart(2, '0');
  const name = `Tura ders kaydı ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}.${ext(meta.mime)}`;
  const ok = await engineOf(r)
    .addAttachment(doc, { name, description: JSON.stringify(meta), mimeType: meta.mime, data: await blob.arrayBuffer() })
    .toPromise();
  if (!ok) throw new Error('attach');
}

export async function readLesson(r: PluginRegistry, docId: string, l: Lesson): Promise<Blob> {
  const doc = docOf(r, docId);
  if (!doc) throw new Error('doc');
  const buf = await engineOf(r).readAttachmentContent(doc, l.att).toPromise();
  return new Blob([buf], { type: l.meta.mime });
}

export async function removeLesson(r: PluginRegistry, docId: string, l: Lesson): Promise<void> {
  const doc = docOf(r, docId);
  if (!doc) throw new Error('doc');
  await engineOf(r).removeAttachment(doc, l.att).toPromise();
}

/** Bir kayda bağlı kalem izleri */
interface Stamped {
  page: number;
  t0: number;
  t1: number;
  d: string;
  /** Sınır kutusu (pt): x, y, w, h */
  b: [number, number, number, number];
}

/**
 * Dinlerken sayfaların üstüne çizilen katman:
 *  - "Yazılışı göster" açıkken henüz yazılmamış izler soluk görünür, kayıt o ana gelince belirir
 *  - son 1,5 saniyede yazılan izlerin çevresi hafifçe parlar (o an nereye yazıldığı görülür)
 *  - bir ize dokununca kayıt o izin yazıldığı ana gider
 */
export class ReplayView {
  private bridge: ViewerBridge;
  private strokes: Stamped[] = [];
  private timer: number | undefined;
  private now = 0;
  private writing = true;
  private host: HTMLElement;
  private onSeek: (ms: number) => void;
  private onDown = (e: PointerEvent) => this.tap(e);
  /** Kullanıcı kendisi kaydırdıysa bir süre kendiliğinden kaydırılmaz */
  private userAt = 0;
  private onUser = () => (this.userAt = Date.now());
  private scroll: ReturnType<NonNullable<ReturnType<ScrollPlugin['provides']>>['forDocument']> | null = null;
  private followed: Stamped | null = null;

  constructor(registry: PluginRegistry, host: HTMLElement, recId: string, onSeek: (ms: number) => void, docId?: string) {
    this.bridge = new ViewerBridge(registry, host);
    this.host = host;
    this.onSeek = onSeek;
    try {
      const sc = registry.getPlugin<ScrollPlugin>('scroll')?.provides();
      this.scroll = sc && docId ? sc.forDocument(docId) : null;
    } catch {
      this.scroll = null;
    }
    for (const ev of ['wheel', 'touchmove', 'keydown'] as const) host.addEventListener(ev, this.onUser, { capture: true, passive: true });
    const ann = registry.getPlugin<AnnotationPlugin>('annotation')?.provides();
    const all = (ann as unknown as { getAnnotations?: () => { object: Record<string, unknown> }[] })?.getAnnotations?.() ?? [];
    for (const t of all) {
      const o = t.object as { pageIndex: number; vertices?: { x: number; y: number }[]; custom?: PenCustom };
      const rt = o.custom?.rt;
      if (!rt || rt[0] !== recId || !o.vertices?.length) continue;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      let d = '';
      for (const [i, v] of o.vertices.entries()) {
        d += (i ? 'L' : 'M') + v.x.toFixed(1) + ' ' + v.y.toFixed(1);
        minX = Math.min(minX, v.x);
        minY = Math.min(minY, v.y);
        maxX = Math.max(maxX, v.x);
        maxY = Math.max(maxY, v.y);
      }
      this.strokes.push({ page: o.pageIndex, t0: rt[1], t1: rt[2], d: d + 'Z', b: [minX, minY, maxX - minX, maxY - minY] });
    }
    this.strokes.sort((a, b) => a.t0 - b.t0);
    host.addEventListener('pointerdown', this.onDown, true);
    // Kaydırınca yeni çizilen sayfalara da katman eklensin
    this.timer = window.setInterval(() => this.draw(), 400);
  }

  /** Bu kayda bağlı iz sayısı */
  get count() {
    return this.strokes.length;
  }
  /** İzlerin yazıldığı anlar (zaman çizelgesinde işaret için) */
  get marks() {
    return this.strokes.map((s) => s.t0);
  }

  set(nowMs: number, writing: boolean) {
    this.now = nowMs;
    this.writing = writing;
    this.draw();
  }

  private draw() {
    const pages = this.bridge.pages();
    for (const p of pages) {
      const size = this.bridge.pageSize(p.index);
      if (!size) continue;
      let svg = p.el.querySelector<SVGSVGElement>(':scope > svg.tura-replay');
      if (!svg) {
        svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('class', 'tura-replay');
        svg.setAttribute('preserveAspectRatio', 'none');
        svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:5;overflow:visible';
        p.el.appendChild(svg);
      }
      svg.setAttribute('viewBox', `0 0 ${size.w} ${size.h}`);
      let out = '';
      for (const s of this.strokes) {
        if (s.page !== p.index) continue;
        if (this.writing && s.t0 > this.now) out += `<path d="${s.d}" fill="#fff" fill-opacity="0.86"/>`;
        else if (this.now - s.t0 >= 0 && this.now - s.t0 < 1500)
          out += `<path d="${s.d}" fill="none" stroke="#3cc4d6" stroke-width="2.4" stroke-opacity="${(1 - (this.now - s.t0) / 1500).toFixed(2)}" stroke-linejoin="round"/>`;
      }
      if (svg.innerHTML !== out) svg.innerHTML = out;
    }
  }

  /**
   * Kaydın o anında yazılan (ya da en son yazılmış) yerin sayfada görünmesini sağlar.
   * force: kullanıcı kaydı ileri/geri aldıysa (son kaydırmasına bakılmadan, hemen gidilir).
   */
  follow(nowMs: number, force = false) {
    if (!this.scroll || !this.strokes.length) return;
    let s: Stamped | null = null;
    for (const x of this.strokes) {
      if (x.t0 <= nowMs) s = x;
      else break;
    }
    s ??= this.strokes[0];
    if (!force && (s === this.followed || Date.now() - this.userAt < 5000)) return;
    this.followed = s;
    if (force) this.userAt = 0;
    if (this.visible(s)) return;
    const [bx, by, bw, bh] = s.b;
    this.scroll.scrollToPage({ pageNumber: s.page + 1, pageCoordinates: { x: bx + bw / 2, y: by + bh / 2 }, alignX: 50, alignY: 40, behavior: force ? 'instant' : 'smooth' });
  }

  /** İz şu an ekranda (kenarlardan biraz içeride) görünüyor mu */
  private visible(s: Stamped): boolean {
    try {
      const m = this.scroll!.getMetrics().pageVisibilityMetrics.find((v) => v.pageNumber === s.page + 1);
      if (!m) return false;
      const { pageX, pageY, visibleWidth, visibleHeight } = m.original;
      const [bx, by, bw, bh] = s.b;
      const padX = Math.min(24, visibleWidth * 0.08);
      const padY = Math.min(36, visibleHeight * 0.1);
      return bx >= pageX + padX - bw * 0.5 && bx + bw <= pageX + visibleWidth - padX + bw * 0.5 && by >= pageY + padY && by + bh <= pageY + visibleHeight - padY;
    } catch {
      return true;
    }
  }

  private tap(e: PointerEvent) {
    const hit = this.bridge.pageAt(e.clientX, e.clientY);
    if (!hit) return;
    const [x, y] = this.bridge.toPage(hit, e.clientX, e.clientY);
    const pad = 6;
    let best: Stamped | null = null;
    let bestD = Infinity;
    for (const s of this.strokes) {
      if (s.page !== hit.index) continue;
      const [bx, by, bw, bh] = s.b;
      if (x < bx - pad || x > bx + bw + pad || y < by - pad || y > by + bh + pad) continue;
      const dist = Math.hypot(x - (bx + bw / 2), y - (by + bh / 2));
      if (dist < bestD) {
        bestD = dist;
        best = s;
      }
    }
    if (!best) return;
    e.preventDefault();
    e.stopPropagation();
    // Notability gibi: izin yazılmaya başladığı andan biraz önce (cümlenin başı duyulsun)
    this.onSeek(Math.max(0, best.t0 - 1500));
  }

  destroy() {
    window.clearInterval(this.timer);
    this.host.removeEventListener('pointerdown', this.onDown, true);
    for (const ev of ['wheel', 'touchmove', 'keydown'] as const) this.host.removeEventListener(ev, this.onUser, { capture: true });
    for (const p of this.bridge.pages()) p.el.querySelector(':scope > svg.tura-replay')?.remove();
  }
}
