// Tura Belge — PowerPoint (.pptx) sunusunu PDF'e çevirir: her slayt bir sayfa.
// Amaç birebir PowerPoint görünümü değil; ders slaytlarını kalemle not almaya, vurgulamaya,
// imzalamaya ve ders kaydıyla eşlemeye uygun, okunur ve yerleşimi korunmuş bir kopya.
// Çizilenler: arka plan (düz/geçişli/resim), şekiller (hazır ve özel geometri), çizgi ve oklar,
// yazılar (yer tutucu kalıtımı, madde imleri, numaralar, hizalama, otomatik sığdırma),
// resimler (kırpma, döndürme, aynalama), gruplar, tablolar ve SmartArt çizimleri.
// Grafikler (chart) için yer gösterilir. Yazılar gerçek metin olarak yazılır (aranabilir).
// SPDX-License-Identifier: AGPL-3.0-or-later
import { strFromU8, unzipSync } from 'fflate';
import fontkit from '@pdf-lib/fontkit';
import {
  PDFDocument,
  rgb,
  clip,
  concatTransformationMatrix,
  endPath,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  setCharacterSqueeze,
  LineCapStyle,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from 'pdf-lib';

/** 1 pt = 12700 EMU */
const EMU = 12700;
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
type X = Element;

// ------------------------------------------------------------------ XML yardımcıları
const kids = (e: X | null | undefined, n?: string): X[] => (e ? Array.from(e.children).filter((c) => !n || c.localName === n) : []);
const kid = (e: X | null | undefined, n: string): X | null => (e ? (Array.from(e.children).find((c) => c.localName === n) ?? null) : null);
const at = (e: X | null | undefined, ...p: string[]): X | null => p.reduce<X | null>((a, n) => kid(a, n), e ?? null);
const num = (e: X | null | undefined, a: string): number | undefined => {
  const v = e?.getAttribute(a);
  if (v == null || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};
/** Zincirde (en özelden en genele) ilk tanımlı nitelik */
const pick = (chain: (X | null | undefined)[], a: string): string | undefined => {
  for (const e of chain) {
    const v = e?.getAttribute(a);
    if (v != null) return v;
  }
  return undefined;
};
/** Zincirde verilen adlardan birini taşıyan ilk alt öğe */
const pickKid = (chain: (X | null | undefined)[], names: string[]): X | null => {
  for (const e of chain) {
    if (!e) continue;
    for (const c of Array.from(e.children)) if (names.includes(c.localName)) return c;
  }
  return null;
};
const truthy = (v: string | undefined) => v === '1' || v === 'true' || v === 'on';

// ------------------------------------------------------------------ paket (ZIP)
interface Rel {
  type: string;
  target: string;
  external: boolean;
}
type Rels = Map<string, Rel>;

function resolvePath(base: string, target: string) {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/');
  parts.pop();
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg && seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

class Pkg {
  private xmls = new Map<string, X | null>();
  private relCache = new Map<string, Rels>();
  private files: Record<string, Uint8Array>;
  constructor(files: Record<string, Uint8Array>) {
    this.files = files;
  }
  bytes(p: string): Uint8Array | null {
    return this.files[p] ?? this.files[decodeURIComponent(p)] ?? null;
  }
  xml(p: string): X | null {
    if (this.xmls.has(p)) return this.xmls.get(p)!;
    const b = this.bytes(p);
    let el: X | null = null;
    if (b) {
      const d = new DOMParser().parseFromString(strFromU8(b), 'application/xml');
      el = d.getElementsByTagName('parsererror').length ? null : d.documentElement;
    }
    this.xmls.set(p, el);
    return el;
  }
  rels(p: string): Rels {
    const c = this.relCache.get(p);
    if (c) return c;
    const i = p.lastIndexOf('/');
    const r = this.xml(p ? `${p.slice(0, i)}/_rels/${p.slice(i + 1)}.rels` : '_rels/.rels');
    const m: Rels = new Map();
    for (const e of kids(r, 'Relationship')) {
      const external = e.getAttribute('TargetMode') === 'External';
      const t = e.getAttribute('Target') ?? '';
      m.set(e.getAttribute('Id') ?? '', { type: e.getAttribute('Type') ?? '', target: external ? t : resolvePath(p, t), external });
    }
    this.relCache.set(p, m);
    return m;
  }
}
const relOfType = (rels: Rels, suffix: string) => [...rels.values()].find((r) => r.type.endsWith(suffix) && !r.external)?.target;

// ------------------------------------------------------------------ renkler
interface RGBA {
  r: number;
  g: number;
  b: number;
  a: number;
}
const hex = (h: string | null | undefined, a = 1): RGBA | null => {
  if (!h || !/^[0-9a-f]{6}$/i.test(h)) return null;
  const n = parseInt(h, 16);
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255, a };
};
const PRESET: Record<string, string> = {
  black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF', yellow: 'FFFF00',
  gray: '808080', grey: '808080', darkGray: 'A9A9A9', lightGray: 'D3D3D3', orange: 'FFA500', navy: '000080',
  purple: '800080', silver: 'C0C0C0', maroon: '800000', teal: '008080', cyan: '00FFFF', magenta: 'FF00FF',
  darkBlue: '00008B', darkRed: '8B0000', darkGreen: '006400', lime: '00FF00', olive: '808000', brown: 'A52A2A',
};
const clamp = (v: number) => Math.min(1, Math.max(0, v));
function toHsl(c: RGBA) {
  const max = Math.max(c.r, c.g, c.b);
  const min = Math.min(c.r, c.g, c.b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === c.r ? (c.g - c.b) / d + (c.g < c.b ? 6 : 0) : max === c.g ? (c.b - c.r) / d + 2 : (c.r - c.g) / d + 4;
    h /= 6;
  }
  return { h, s, l };
}
function fromHsl(h: number, s: number, l: number, a: number): RGBA {
  if (s === 0) return { r: l, g: l, b: l, a };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return { r: f(h + 1 / 3), g: f(h), b: f(h - 1 / 3), a };
}
const toL = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const toS = (l: number) => clamp(l <= 0.0031308 ? l * 12.92 : 1.055 * Math.pow(l, 1 / 2.4) - 0.055);
function applyMods(c0: RGBA, el: X): RGBA {
  let c = { ...c0 };
  for (const m of kids(el)) {
    const v = (num(m, 'val') ?? 0) / 100000;
    switch (m.localName) {
      case 'alpha':
        c.a = v;
        break;
      case 'alphaMod':
        c.a *= v;
        break;
      // Açma/koyulaştırma doğrusal ışık uzayında yapılır (PowerPoint gibi)
      case 'tint':
        c = { r: toS(toL(c.r) + (1 - toL(c.r)) * (1 - v)), g: toS(toL(c.g) + (1 - toL(c.g)) * (1 - v)), b: toS(toL(c.b) + (1 - toL(c.b)) * (1 - v)), a: c.a };
        break;
      case 'shade':
        c = { r: toS(toL(c.r) * v), g: toS(toL(c.g) * v), b: toS(toL(c.b) * v), a: c.a };
        break;
      case 'lumMod':
      case 'lumOff':
      case 'satMod': {
        const h = toHsl(c);
        if (m.localName === 'lumMod') h.l *= v;
        else if (m.localName === 'lumOff') h.l += v;
        else h.s *= v;
        c = fromHsl(h.h, clamp(h.s), clamp(h.l), c.a);
        break;
      }
      case 'inv':
        c = { r: 1 - c.r, g: 1 - c.g, b: 1 - c.b, a: c.a };
        break;
      case 'gray': {
        const y = 0.3 * c.r + 0.59 * c.g + 0.11 * c.b;
        c = { r: y, g: y, b: y, a: c.a };
        break;
      }
    }
  }
  return { r: clamp(c.r), g: clamp(c.g), b: clamp(c.b), a: clamp(c.a) };
}

interface Theme {
  colors: Record<string, string>;
  major: string;
  minor: string;
  /** Çizgi stili kalınlıkları (EMU), lnRef idx 1..3 */
  lnW: number[];
  /** Dolgu stilleri (fillRef idx 1..) ve arka plan dolguları (bgRef idx 1001..) */
  fills: X[];
  bgFills: X[];
}
interface Ctx {
  theme: Theme;
  /** bg1 → lt1 gibi renk eşlemesi */
  map: Record<string, string>;
  /** Stil başvurusundaki yer tutucu renk (phClr) */
  ph: RGBA | null;
}

function colorOf(el: X | null | undefined, cx: Ctx): RGBA | null {
  if (!el) return null;
  let base: RGBA | null = null;
  switch (el.localName) {
    case 'srgbClr':
      base = hex(el.getAttribute('val'));
      break;
    case 'sysClr':
      base = hex(el.getAttribute('lastClr')) ?? hex(el.getAttribute('val') === 'window' ? 'FFFFFF' : '000000');
      break;
    case 'schemeClr': {
      const v = el.getAttribute('val') ?? '';
      if (v === 'phClr') base = cx.ph ? { ...cx.ph } : null;
      else base = hex(cx.theme.colors[cx.map[v] ?? v]);
      break;
    }
    case 'prstClr':
      base = hex(PRESET[el.getAttribute('val') ?? '']);
      break;
    case 'scrgbClr': {
      const g = (n: number | undefined) => Math.pow(clamp((n ?? 0) / 100000), 1 / 2.2);
      base = { r: g(num(el, 'r')), g: g(num(el, 'g')), b: g(num(el, 'b')), a: 1 };
      break;
    }
    case 'hslClr':
      base = fromHsl((num(el, 'hue') ?? 0) / 21600000, (num(el, 'sat') ?? 0) / 100000, (num(el, 'lum') ?? 0) / 100000, 1);
      break;
  }
  return base ? applyMods(base, el) : null;
}
/** Dolgu öğesinin (solidFill, fillRef…) ilk renk çocuğu */
const firstColor = (e: X | null | undefined, cx: Ctx) => colorOf(kids(e)[0], cx);
const scheme = (name: string, cx: Ctx) => hex(cx.theme.colors[cx.map[name] ?? name]) ?? { r: 0, g: 0, b: 0, a: 1 };

function readTheme(el: X | null): Theme {
  const colors: Record<string, string> = {
    dk1: '000000', lt1: 'FFFFFF', dk2: '44546A', lt2: 'E7E6E6',
    accent1: '4472C4', accent2: 'ED7D31', accent3: 'A5A5A5', accent4: 'FFC000', accent5: '5B9BD5', accent6: '70AD47',
    hlink: '0563C1', folHlink: '954F72',
  };
  for (const c of kids(at(el, 'themeElements', 'clrScheme'))) {
    const v = kids(c)[0];
    const h = v?.localName === 'srgbClr' ? v.getAttribute('val') : v?.localName === 'sysClr' ? v.getAttribute('lastClr') : null;
    if (h) colors[c.localName] = h;
  }
  const fs = at(el, 'themeElements', 'fontScheme');
  const lnW = kids(at(el, 'themeElements', 'fmtScheme', 'lnStyleLst'), 'ln').map((l) => num(l, 'w') ?? 9525);
  return {
    colors,
    major: at(fs, 'majorFont', 'latin')?.getAttribute('typeface') || 'Calibri Light',
    minor: at(fs, 'minorFont', 'latin')?.getAttribute('typeface') || 'Calibri',
    lnW: lnW.length ? lnW : [6350, 12700, 19050],
    fills: kids(at(el, 'themeElements', 'fmtScheme', 'fillStyleLst')),
    bgFills: kids(at(el, 'themeElements', 'fmtScheme', 'bgFillStyleLst')),
  };
}

// ------------------------------------------------------------------ dolgu ve çizgi
type Fill =
  | { kind: 'none' }
  | { kind: 'solid'; c: RGBA }
  | { kind: 'grad'; stops: { pos: number; c: RGBA }[]; ang: number }
  | { kind: 'img'; path: string; opacity: number };

/** Tek bir dolgu öğesi (solidFill, gradFill…); dolgu öğesi değilse undefined */
function fillEl(f: X, cx: Ctx, rels?: Rels): Fill | undefined {
  {
    switch (f.localName) {
      case 'noFill':
        return { kind: 'none' };
      case 'solidFill': {
        const c = firstColor(f, cx);
        return c ? { kind: 'solid', c } : { kind: 'none' };
      }
      case 'gradFill': {
        const stops = kids(kid(f, 'gsLst'), 'gs')
          .map((gs) => ({ pos: (num(gs, 'pos') ?? 0) / 100000, c: firstColor(gs, cx) }))
          .filter((s): s is { pos: number; c: RGBA } => !!s.c)
          .sort((a, b) => a.pos - b.pos);
        if (!stops.length) return { kind: 'none' };
        const lin = kid(f, 'lin');
        return { kind: 'grad', stops, ang: lin ? (num(lin, 'ang') ?? 0) / 60000 : 90 };
      }
      case 'blipFill': {
        const blip = kid(f, 'blip');
        const id = blip?.getAttributeNS(R_NS, 'embed') ?? blip?.getAttribute('r:embed');
        const path = id ? rels?.get(id)?.target : undefined;
        const amt = num(kid(blip, 'alphaModFix'), 'amt');
        return path ? { kind: 'img', path, opacity: amt != null ? amt / 100000 : 1 } : { kind: 'none' };
      }
      case 'pattFill': {
        const c = firstColor(kid(f, 'fgClr'), cx);
        return c ? { kind: 'solid', c } : { kind: 'none' };
      }
      case 'grpFill':
        return { kind: 'none' };
    }
  }
  return undefined;
}
/** Dolgu tanımı; kapsayıcıda dolgu yoksa undefined (kalıtım sürer) */
function fillOf(container: X | null | undefined, cx: Ctx, rels?: Rels): Fill | undefined {
  for (const f of kids(container)) {
    const r = fillEl(f, cx, rels);
    if (r) return r;
  }
  return undefined;
}
/** Tema stil başvurusu (fillRef/bgRef): temadaki dolgu stili, phClr = başvurunun rengi */
function refFill(ref: X | null, list: X[], base: number, cx: Ctx): Fill | undefined {
  const idx = num(ref, 'idx') ?? 0;
  if (!ref || idx <= 0) return undefined;
  const c = firstColor(ref, cx);
  const st = list[idx - base];
  const f = st ? fillEl(st, { ...cx, ph: c }) : undefined;
  return f && f.kind !== 'img' ? f : c ? { kind: 'solid', c } : undefined;
}

/** Geçişin ortalama rengi (geçiş çizilemeyen şekillerde) */
const avgColor = (stops: { c: RGBA }[]): RGBA => {
  const n = stops.length;
  const s = stops.reduce((a, x) => ({ r: a.r + x.c.r, g: a.g + x.c.g, b: a.b + x.c.b, a: a.a + x.c.a }), { r: 0, g: 0, b: 0, a: 0 });
  return { r: s.r / n, g: s.g / n, b: s.b / n, a: s.a / n };
};
const gradAt = (stops: { pos: number; c: RGBA }[], t: number): RGBA => {
  if (t <= stops[0].pos) return stops[0].c;
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1];
    const b = stops[i];
    if (t <= b.pos) {
      const k = b.pos === a.pos ? 0 : (t - a.pos) / (b.pos - a.pos);
      return { r: a.c.r + (b.c.r - a.c.r) * k, g: a.c.g + (b.c.g - a.c.g) * k, b: a.c.b + (b.c.b - a.c.b) * k, a: a.c.a + (b.c.a - a.c.a) * k };
    }
  }
  return stops[stops.length - 1].c;
};

interface Line {
  c: RGBA;
  w: number;
  dash?: number[];
  head?: string;
  tail?: string;
}
const DASH: Record<string, number[]> = {
  dash: [4, 3], sysDash: [3, 1], dot: [1, 2], sysDot: [1, 1], lgDash: [8, 3],
  dashDot: [4, 3, 1, 3], lgDashDot: [8, 3, 1, 3], lgDashDotDot: [8, 3, 1, 3, 1, 3], sysDashDot: [3, 1, 1, 1],
};
function lineOf(lnChain: (X | null)[], styleEl: X | null, cx: Ctx): Line | null {
  const ln = lnChain.find((l) => !!l) ?? null;
  let c: RGBA | null = null;
  let w = num(ln, 'w');
  if (ln) {
    const f = fillOf(ln, cx);
    if (f?.kind === 'none') return null;
    if (f?.kind === 'solid') c = f.c;
    else if (f?.kind === 'grad') c = f.stops[0].c;
  }
  if (!c) {
    const ref = kid(styleEl, 'lnRef');
    const idx = num(ref, 'idx') ?? 0;
    if (ref && idx > 0) {
      c = firstColor(ref, cx);
      w ??= cx.theme.lnW[Math.min(idx, cx.theme.lnW.length) - 1];
    }
  }
  if (!c) return null;
  const pw = Math.max(0.25, (w ?? 9525) / EMU);
  const dashName = kid(ln, 'prstDash')?.getAttribute('val') ?? 'solid';
  const head = kid(ln, 'headEnd')?.getAttribute('type') ?? undefined;
  const tail = kid(ln, 'tailEnd')?.getAttribute('type') ?? undefined;
  return {
    c,
    w: pw,
    dash: DASH[dashName]?.map((d) => d * pw),
    head: head && head !== 'none' ? head : undefined,
    tail: tail && tail !== 'none' ? tail : undefined,
  };
}

// ------------------------------------------------------------------ geometri (SVG yolu, kutunun içinde, y aşağı)
const f2 = (n: number) => (Math.round(n * 100) / 100).toString();
const P = (...xs: (string | number)[]) => xs.map((x) => (typeof x === 'number' ? f2(x) : x)).join(' ');

/** Açık (dolgusuz) yollar: çizgiler, bağlayıcılar, ayraçlar */
const OPEN = /^(line|straightConnector1|bentConnector\d|curvedConnector\d|arc|leftBracket|rightBracket|leftBrace|rightBrace|bracketPair|bracePair)$/;

function ellipseArc(w: number, h: number, st: number, sw: number) {
  const rx = w / 2;
  const ry = h / 2;
  const a0 = (st * Math.PI) / 180;
  const a1 = ((st + sw) * Math.PI) / 180;
  const x0 = rx + rx * Math.cos(a0);
  const y0 = ry + ry * Math.sin(a0);
  const x1 = rx + rx * Math.cos(a1);
  const y1 = ry + ry * Math.sin(a1);
  return { x0, y0, x1, y1, rx, ry, large: Math.abs(sw) > 180 ? 1 : 0, sweep: sw > 0 ? 1 : 0 };
}

function presetPath(prst: string, w: number, h: number, av: Record<string, number>): string {
  const m = Math.min(w, h);
  const adj = (k: string, d: number) => (av[k] ?? d) / 100000;
  const rr = (r: number) =>
    r <= 0
      ? P('M', 0, 0, 'H', w, 'V', h, 'H', 0, 'Z')
      : P('M', r, 0, 'H', w - r, 'A', r, r, 0, 0, 1, w, r, 'V', h - r, 'A', r, r, 0, 0, 1, w - r, h, 'H', r, 'A', r, r, 0, 0, 1, 0, h - r, 'V', r, 'A', r, r, 0, 0, 1, r, 0, 'Z');
  const ell = P('M', 0, h / 2, 'A', w / 2, h / 2, 0, 1, 1, w, h / 2, 'A', w / 2, h / 2, 0, 1, 1, 0, h / 2, 'Z');
  switch (prst) {
    case 'roundRect':
    case 'flowChartAlternateProcess':
    case 'round2SameRect':
    case 'round1Rect':
    case 'wedgeRoundRectCallout':
      return rr(Math.min(m / 2, m * adj('adj', prst === 'flowChartAlternateProcess' ? 16667 : 16667)));
    case 'flowChartTerminator':
      return rr(m / 2);
    case 'ellipse':
    case 'flowChartConnector':
    case 'wedgeEllipseCallout':
    case 'cloud':
    case 'cloudCallout':
    case 'donut':
    case 'smileyFace':
    case 'sun':
    case 'moon':
      return ell;
    case 'triangle': {
      const ax = w * adj('adj', 50000);
      return P('M', ax, 0, 'L', w, h, 'H', 0, 'Z');
    }
    case 'rtTriangle':
      return P('M', 0, 0, 'L', w, h, 'H', 0, 'Z');
    case 'diamond':
    case 'flowChartDecision':
      return P('M', w / 2, 0, 'L', w, h / 2, 'L', w / 2, h, 'L', 0, h / 2, 'Z');
    case 'parallelogram':
    case 'flowChartInputOutput': {
      const o = Math.min(w, m * adj('adj', 25000));
      return P('M', o, 0, 'H', w, 'L', w - o, h, 'H', 0, 'Z');
    }
    case 'trapezoid': {
      const o = Math.min(w / 2, m * adj('adj', 25000));
      return P('M', 0, h, 'L', o, 0, 'H', w - o, 'L', w, h, 'Z');
    }
    case 'pentagon':
      return P('M', w / 2, 0, 'L', w, h * 0.38, 'L', w * 0.81, h, 'H', w * 0.19, 'L', 0, h * 0.38, 'Z');
    case 'homePlate': {
      const o = Math.min(w, m * adj('adj', 50000));
      return P('M', 0, 0, 'H', w - o, 'L', w, h / 2, 'L', w - o, h, 'H', 0, 'Z');
    }
    case 'chevron': {
      const o = Math.min(w / 2, m * adj('adj', 50000));
      return P('M', 0, 0, 'H', w - o, 'L', w, h / 2, 'L', w - o, h, 'H', 0, 'L', o, h / 2, 'Z');
    }
    case 'hexagon': {
      const o = Math.min(w / 2, m * adj('adj', 25000));
      return P('M', o, 0, 'H', w - o, 'L', w, h / 2, 'L', w - o, h, 'H', o, 'L', 0, h / 2, 'Z');
    }
    case 'octagon': {
      const o = Math.min(m / 2, m * adj('adj', 29289));
      return P('M', o, 0, 'H', w - o, 'L', w, o, 'V', h - o, 'L', w - o, h, 'H', o, 'L', 0, h - o, 'V', o, 'Z');
    }
    case 'plus':
    case 'mathPlus': {
      const o = m * adj('adj', 25000);
      return P('M', o, 0, 'H', w - o, 'V', o, 'H', w, 'V', h - o, 'H', w - o, 'V', h, 'H', o, 'V', h - o, 'H', 0, 'V', o, 'H', o, 'Z');
    }
    case 'rightArrow':
    case 'notchedRightArrow':
    case 'stripedRightArrow': {
      const t = h * adj('adj1', 50000);
      const hl = Math.min(w, m * adj('adj2', 50000));
      const y1 = (h - t) / 2;
      return P('M', 0, y1, 'H', w - hl, 'V', 0, 'L', w, h / 2, 'L', w - hl, h, 'V', h - y1, 'H', 0, 'Z');
    }
    case 'leftArrow': {
      const t = h * adj('adj1', 50000);
      const hl = Math.min(w, m * adj('adj2', 50000));
      const y1 = (h - t) / 2;
      return P('M', w, y1, 'H', hl, 'V', 0, 'L', 0, h / 2, 'L', hl, h, 'V', h - y1, 'H', w, 'Z');
    }
    case 'upArrow': {
      const t = w * adj('adj1', 50000);
      const hl = Math.min(h, m * adj('adj2', 50000));
      const x1 = (w - t) / 2;
      return P('M', x1, h, 'V', hl, 'H', 0, 'L', w / 2, 0, 'L', w, hl, 'H', w - x1, 'V', h, 'Z');
    }
    case 'downArrow': {
      const t = w * adj('adj1', 50000);
      const hl = Math.min(h, m * adj('adj2', 50000));
      const x1 = (w - t) / 2;
      return P('M', x1, 0, 'V', h - hl, 'H', 0, 'L', w / 2, h, 'L', w, h - hl, 'H', w - x1, 'V', 0, 'Z');
    }
    case 'leftRightArrow': {
      const t = h * adj('adj1', 50000);
      const hl = Math.min(w / 2, m * adj('adj2', 50000));
      const y1 = (h - t) / 2;
      return P('M', 0, h / 2, 'L', hl, 0, 'V', y1, 'H', w - hl, 'V', 0, 'L', w, h / 2, 'L', w - hl, h, 'V', h - y1, 'H', hl, 'V', h, 'Z');
    }
    case 'star5':
    case 'star4':
    case 'star6':
    case 'star7':
    case 'star8':
    case 'star10':
    case 'star12': {
      const n = Number(prst.slice(4)) || 5;
      const inner = n === 4 ? 0.38 : n === 5 ? 0.38 : 0.6;
      const pts: string[] = [];
      for (let i = 0; i < n * 2; i++) {
        const r = i % 2 ? inner : 1;
        const a = -Math.PI / 2 + (i * Math.PI) / n;
        pts.push(P(i ? 'L' : 'M', w / 2 + (w / 2) * r * Math.cos(a), h / 2 + (h / 2) * r * Math.sin(a)));
      }
      return pts.join(' ') + ' Z';
    }
    case 'heart':
      return P('M', w / 2, h * 0.25, 'C', w / 2, 0, 0, 0, 0, h * 0.3, 'C', 0, h * 0.6, w / 2, h * 0.8, w / 2, h, 'C', w / 2, h * 0.8, w, h * 0.6, w, h * 0.3, 'C', w, 0, w / 2, 0, w / 2, h * 0.25, 'Z');
    case 'flowChartDocument':
      return P('M', 0, 0, 'H', w, 'V', h * 0.83, 'C', w * 0.7, h * 0.6, w * 0.3, h * 1.1, 0, h * 0.9, 'Z');
    case 'frame': {
      const o = m * adj('adj1', 12500);
      return P('M', 0, 0, 'H', w, 'V', h, 'H', 0, 'Z', 'M', o, o, 'V', h - o, 'H', w - o, 'V', o, 'Z');
    }
    case 'pie': {
      const e = ellipseArc(w, h, (av.adj1 ?? 0) / 60000, (((av.adj2 ?? 16200000) - (av.adj1 ?? 0)) / 60000 + 360) % 360 || 360);
      return P('M', w / 2, h / 2, 'L', e.x0, e.y0, 'A', e.rx, e.ry, 0, e.large, 1, e.x1, e.y1, 'Z');
    }
    case 'wedgeRectCallout': {
      const px = w / 2 + w * adj('adj1', -20833);
      const py = h / 2 + h * adj('adj2', 62500);
      const body = P('M', 0, 0, 'H', w, 'V', h, 'H', 0, 'Z');
      if (py > h) return body + ' ' + P('M', w * 0.3, h, 'L', px, py, 'L', w * 0.5, h, 'Z');
      if (py < 0) return body + ' ' + P('M', w * 0.3, 0, 'L', px, py, 'L', w * 0.5, 0, 'Z');
      if (px < 0) return body + ' ' + P('M', 0, h * 0.3, 'L', px, py, 'L', 0, h * 0.6, 'Z');
      return body + ' ' + P('M', w, h * 0.3, 'L', px, py, 'L', w, h * 0.6, 'Z');
    }
    // ----- açık yollar
    case 'line':
    case 'straightConnector1':
      return P('M', 0, 0, 'L', w, h);
    case 'bentConnector2':
      return P('M', 0, 0, 'H', w, 'V', h);
    case 'bentConnector3':
    case 'bentConnector4':
    case 'bentConnector5': {
      const x = w * adj('adj1', 50000);
      return P('M', 0, 0, 'H', x, 'V', h, 'H', w);
    }
    case 'curvedConnector2':
    case 'curvedConnector3':
    case 'curvedConnector4':
    case 'curvedConnector5':
      return P('M', 0, 0, 'C', w / 2, 0, w / 2, h, w, h);
    case 'arc': {
      const st = (av.adj1 ?? 16200000) / 60000;
      const en = (av.adj2 ?? 0) / 60000;
      const e = ellipseArc(w, h, st, ((en - st + 360) % 360) || 360);
      return P('M', e.x0, e.y0, 'A', e.rx, e.ry, 0, e.large, 1, e.x1, e.y1);
    }
    case 'rightBracket':
      return P('M', 0, 0, 'Q', w, 0, w, h * 0.1, 'V', h * 0.9, 'Q', w, h, 0, h);
    case 'leftBracket':
      return P('M', w, 0, 'Q', 0, 0, 0, h * 0.1, 'V', h * 0.9, 'Q', 0, h, w, h);
    case 'rightBrace':
      return P('M', 0, 0, 'Q', w / 2, 0, w / 2, h * 0.1, 'V', h * 0.4, 'Q', w / 2, h / 2, w, h / 2, 'Q', w / 2, h / 2, w / 2, h * 0.6, 'V', h * 0.9, 'Q', w / 2, h, 0, h);
    case 'leftBrace':
      return P('M', w, 0, 'Q', w / 2, 0, w / 2, h * 0.1, 'V', h * 0.4, 'Q', w / 2, h / 2, 0, h / 2, 'Q', w / 2, h / 2, w / 2, h * 0.6, 'V', h * 0.9, 'Q', w / 2, h, w, h);
    case 'bracketPair': {
      const o = m * 0.1;
      return P('M', o, 0, 'Q', 0, 0, 0, o, 'V', h - o, 'Q', 0, h, o, h, 'M', w - o, 0, 'Q', w, 0, w, o, 'V', h - o, 'Q', w, h, w - o, h);
    }
    case 'bracePair': {
      const o = m * 0.1;
      return P('M', o * 2, 0, 'Q', o, 0, o, o, 'V', h / 2 - o, 'L', 0, h / 2, 'L', o, h / 2 + o, 'V', h - o, 'Q', o, h, o * 2, h, 'M', w - o * 2, 0, 'Q', w - o, 0, w - o, o, 'V', h / 2 - o, 'L', w, h / 2, 'L', w - o, h / 2 + o, 'V', h - o, 'Q', w - o, h, w - o * 2, h);
    }
    default:
      return P('M', 0, 0, 'H', w, 'V', h, 'H', 0, 'Z');
  }
}

/** Özel geometri (custGeom) → SVG yolu */
function customPath(cg: X, w: number, h: number): { d: string; open: boolean } | null {
  const out: string[] = [];
  let open = true;
  for (const path of kids(at(cg, 'pathLst'), 'path')) {
    const pw = num(path, 'w') || w * EMU || 1;
    const ph = num(path, 'h') || h * EMU || 1;
    const sx = w / pw;
    const sy = h / ph;
    let cur = { x: 0, y: 0 };
    const pt = (e: X | null) => {
      const x = num(e, 'x');
      const y = num(e, 'y');
      if (x == null || y == null) throw new Error('gd');
      return { x: x * sx, y: y * sy };
    };
    try {
      for (const c of kids(path)) {
        switch (c.localName) {
          case 'moveTo':
            cur = pt(kid(c, 'pt'));
            out.push(P('M', cur.x, cur.y));
            break;
          case 'lnTo':
            cur = pt(kid(c, 'pt'));
            out.push(P('L', cur.x, cur.y));
            break;
          case 'cubicBezTo': {
            const p = kids(c, 'pt').map(pt);
            if (p.length === 3) {
              out.push(P('C', p[0].x, p[0].y, p[1].x, p[1].y, p[2].x, p[2].y));
              cur = p[2];
            }
            break;
          }
          case 'quadBezTo': {
            const p = kids(c, 'pt').map(pt);
            if (p.length === 2) {
              out.push(P('Q', p[0].x, p[0].y, p[1].x, p[1].y));
              cur = p[1];
            }
            break;
          }
          case 'arcTo': {
            const wr = (num(c, 'wR') ?? 0) * sx;
            const hr = (num(c, 'hR') ?? 0) * sy;
            const st = ((num(c, 'stAng') ?? 0) / 60000) * (Math.PI / 180);
            const sw = ((num(c, 'swAng') ?? 0) / 60000) * (Math.PI / 180);
            const cxp = cur.x - wr * Math.cos(st);
            const cyp = cur.y - hr * Math.sin(st);
            const end = { x: cxp + wr * Math.cos(st + sw), y: cyp + hr * Math.sin(st + sw) };
            if (wr > 0 && hr > 0) out.push(P('A', wr, hr, 0, Math.abs(sw) > Math.PI ? 1 : 0, sw > 0 ? 1 : 0, end.x, end.y));
            cur = end;
            break;
          }
          case 'close':
            out.push('Z');
            open = false;
            break;
        }
      }
    } catch {
      return null;
    }
  }
  return out.length ? { d: out.join(' '), open } : null;
}

// ------------------------------------------------------------------ yazı tipleri
type Variant = 'regular' | 'bold' | 'italic' | 'boldItalic';
const FONT_FILES: Record<Variant, string> = {
  regular: 'NotoSans-Regular.ttf',
  bold: 'NotoSans-Bold.ttf',
  italic: 'NotoSans-Italic.ttf',
  boldItalic: 'NotoSans-BoldItalic.ttf',
};
class Fonts {
  private m = new Map<Variant, Promise<PDFFont>>();
  private doc: PDFDocument;
  private base: string;
  constructor(doc: PDFDocument, base: string) {
    this.doc = doc;
    this.base = base;
  }
  get(v: Variant): Promise<PDFFont> {
    let p = this.m.get(v);
    if (!p) {
      // Not: fontkit alt kümelemesi Noto Sans'ta bozuk glif üretiyor; yazı tipi tam gömülür (yalnızca kullanılanlar)
      p = fetch(this.base + FONT_FILES[v])
        .then((r) => {
          if (!r.ok) throw new Error('font');
          return r.arrayBuffer();
        })
        .then((b) => this.doc.embedFont(b, { subset: false }));
      this.m.set(v, p);
    }
    return p;
  }
}
/**
 * Noto Sans çoğu sunu yazı tipinden geniştir; satırlar aslındaki gibi kırılsın diye harfler
 * yatayda sıkıştırılır (Calibri gibi dar yazı tiplerinde daha çok).
 */
function squeezeFor(face: string) {
  const f = face.toLowerCase();
  if (/narrow|condensed|compressed|bahnschrift|agency|impact/.test(f)) return 0.8;
  if (/calibri|candara|corbel|aptos narrow/.test(f)) return 0.87;
  if (/times|cambria|georgia|garamond|book antiqua|palatino|minion|constantia|baskerville|serif/.test(f)) return 0.9;
  if (/arial|helvetica|liberation sans|roboto|segoe|aptos|open sans|noto/.test(f)) return 0.95;
  if (/verdana|tahoma|century gothic|trebuchet|lucida|gill sans|franklin|montserrat/.test(f)) return 1;
  return 0.93;
}
const hasGlyph = (font: PDFFont, ch: string) => {
  try {
    const f = (font as unknown as { embedder?: { font?: { hasGlyphForCodePoint?: (c: number) => boolean } } }).embedder?.font;
    return f?.hasGlyphForCodePoint ? f.hasGlyphForCodePoint(ch.codePointAt(0)!) : true;
  } catch {
    return true;
  }
};
const SYMBOL_FONT = /wingdings|symbol|webdings|marlett/i;
const SYMBOL_MAP: Record<string, string> = { '§': '▪', 'ü': '✓', 'Ø': '➢', 'q': '❑', 'v': '❖', 'n': '■', 'l': '●', 'o': '○', 'w': '◆', 'à': '→', 'è': '➔' };

function autoNum(type: string, n: number) {
  const m = /^(arabic|alphaLc|alphaUc|romanLc|romanUc)(Period|ParenR|ParenBoth|Plain|Minus)?/.exec(type);
  const kind = m?.[1] ?? 'arabic';
  const suf = m?.[2] ?? 'Period';
  const roman = (k: number) => {
    const t: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
    let s = '';
    for (const [v, r] of t)
      while (k >= v) {
        s += r;
        k -= v;
      }
    return s;
  };
  const alpha = (k: number) => {
    let s = '';
    while (k > 0) {
      k--;
      s = String.fromCharCode(97 + (k % 26)) + s;
      k = Math.floor(k / 26);
    }
    return s;
  };
  let v = kind === 'arabic' ? String(n) : kind.startsWith('alpha') ? alpha(n) : roman(n);
  if (kind.endsWith('Uc')) v = v.toUpperCase();
  return suf === 'ParenR' ? `${v})` : suf === 'ParenBoth' ? `(${v})` : suf === 'Plain' ? v : suf === 'Minus' ? `-${v}-` : `${v}.`;
}

// ------------------------------------------------------------------ yazı yerleşimi
interface RunSt {
  font: PDFFont;
  size: number;
  c: RGBA;
  u: boolean;
  s: boolean;
  base: number;
  sq: number;
}
interface Tok {
  t: string;
  st: RunSt;
  w: number;
  sp: boolean;
  br?: boolean;
}
interface Bullet {
  t: string;
  st: RunSt;
  w: number;
}
interface LLine {
  toks: Tok[];
  x: number;
  w: number;
  size: number;
  h: number;
  top: number;
  bullet?: { b: Bullet; x: number };
  algn: string;
  last: boolean;
}

export interface TextSpec {
  body: X;
  /** Biçim kalıtım zinciri (lstStyle): en özelden en genele; gövdenin kendi lstStyle'ı eklenir */
  lst: (X | null)[];
  /** bodyPr zinciri (kendi bodyPr dahil) */
  bodyPr: (X | null)[];
  /** Şekil stilinden gelen yazı rengi */
  fontColor: RGBA | null;
  /** lst zincirinin sonundaki genel (asıl şablon / sunu) stillerin sayısı; şekil stilinin rengi bunlardan önce gelir */
  nGlobal: number;
  /** Başlık yer tutucusu mu (varsayılan yazı tipi: başlık yazı tipi) */
  major: boolean;
  slideNum: number;
  /** Tablo hücresi gibi dış iç boşluk tanımı (EMU) */
  insets?: { l?: number; t?: number; r?: number; b?: number; anchor?: string };
}

interface Env {
  page: PDFPage;
  H: number;
  doc: PDFDocument;
  fonts: Fonts;
  pkg: Pkg;
  images: Map<string, Promise<PDFImage | null>>;
}

async function runStyle(chain: (X | null | undefined)[], spec: TextSpec, cx: Ctx, env: Env, scale: number, hlink: boolean): Promise<RunSt> {
  const size = (Number(pick(chain, 'sz') ?? 1800) / 100) * scale;
  const bold = truthy(pick(chain, 'b'));
  const italic = truthy(pick(chain, 'i'));
  const u = pick(chain, 'u');
  const st = pick(chain, 'strike');
  const base = Number(pick(chain, 'baseline') ?? 0) / 100000;
  let c: RGBA | null = null;
  const globalAt = chain.length - spec.nGlobal;
  for (let i = 0; i < chain.length; i++) {
    if (i === globalAt && spec.fontColor) {
      c = spec.fontColor;
      break;
    }
    const e = chain[i];
    const f = fillOf(e, cx);
    if (f?.kind === 'solid') c = f.c;
    else if (f?.kind === 'grad') c = f.stops[0].c;
    else if (f?.kind === 'none') c = { r: 0, g: 0, b: 0, a: 0 };
    if (f) break;
  }
  const explicit = !!c;
  if (hlink && !kid(chain[0], 'solidFill')) c = scheme('hlink', cx);
  c ??= spec.fontColor ?? scheme('tx1', cx);
  let face = '';
  for (const e of chain) {
    const t = kid(e, 'latin')?.getAttribute('typeface');
    if (t) {
      face = t;
      break;
    }
  }
  if (face.startsWith('+mj') || (!face && spec.major)) face = cx.theme.major;
  else if (!face || face.startsWith('+mn')) face = cx.theme.minor;
  const v: Variant = bold && italic ? 'boldItalic' : bold ? 'bold' : italic ? 'italic' : 'regular';
  return {
    font: await env.fonts.get(v),
    size: base ? size * 0.66 : size,
    c,
    u: (!!u && u !== 'none') || (hlink && !explicit),
    s: !!st && st !== 'noStrike',
    base,
    sq: squeezeFor(face),
  };
}
const widthOf = (t: string, st: RunSt) => st.font.widthOfTextAtSize(t, st.size) * st.sq;
// eslint-disable-next-line no-control-regex -- denetim karakterleri bilerek ayıklanır
const clean = (t: string) => t.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').replace(/\t/g, '    ');

interface Laid {
  lines: LLine[];
  height: number;
}

/** Paragrafları satırlara böler; W = yazı alanı genişliği (sarma yoksa Infinity) */
async function layout(spec: TextSpec, cx: Ctx, env: Env, W: number, scale: number, lnRed: number): Promise<Laid> {
  const own = kid(spec.body, 'lstStyle');
  const lst = [own, ...spec.lst];
  const lines: LLine[] = [];
  const counters: number[] = [];
  let y = 0;
  const paras = kids(spec.body, 'p');
  for (let pi = 0; pi < paras.length; pi++) {
    const p = paras[pi];
    const pPr = kid(p, 'pPr');
    const lvl = Math.min(8, num(pPr, 'lvl') ?? 0);
    const tag = `lvl${lvl + 1}pPr`;
    const pChain = [pPr, ...lst.map((ls) => kid(ls, tag))];
    const rBase = pChain.map((e) => kid(e, 'defRPr'));
    const algn = pick(pChain, 'algn') ?? 'l';
    const marL = Number(pick(pChain, 'marL') ?? 0) / EMU;
    const indent = Number(pick(pChain, 'indent') ?? 0) / EMU;
    const lnSpc = pickKid(pChain, ['lnSpc']);
    const lnPct = (num(kid(lnSpc, 'spcPct'), 'val') ?? 100000) / 100000;
    const lnPts = num(kid(lnSpc, 'spcPts'), 'val');
    const spc = (name: string, size: number) => {
      const e = pickKid(pChain, [name]);
      const pts = num(kid(e, 'spcPts'), 'val');
      if (pts != null) return (pts / 100) * scale;
      const pct = num(kid(e, 'spcPct'), 'val');
      return pct != null ? (pct / 100000) * size * 1.2 : 0;
    };

    // Satırlar (run) → parçalar
    const toks: Tok[] = [];
    let firstSt: RunSt | null = null;
    for (const r of kids(p)) {
      if (r.localName === 'br') {
        const st = await runStyle([kid(r, 'rPr'), ...rBase], spec, cx, env, scale, false);
        toks.push({ t: '', st, w: 0, sp: false, br: true });
        firstSt ??= st;
        continue;
      }
      if (r.localName !== 'r' && r.localName !== 'fld') continue;
      const rPr = kid(r, 'rPr');
      let text = kid(r, 't')?.textContent ?? '';
      if (r.localName === 'fld' && r.getAttribute('type') === 'slidenum') text = String(spec.slideNum);
      if (!text) continue;
      const st = await runStyle([rPr, ...rBase], spec, cx, env, scale, !!kid(rPr, 'hlinkClick'));
      firstSt ??= st;
      for (const part of clean(text).split(/(\s+)/)) {
        if (!part) continue;
        const sp = /^\s+$/.test(part);
        toks.push({ t: part, st, w: widthOf(part, st), sp });
      }
    }
    const endSt = await runStyle([kid(p, 'endParaRPr'), ...rBase], spec, cx, env, scale, false);
    const baseSt = firstSt ?? endSt;
    const hasText = toks.some((t) => !t.sp && !t.br);

    // Madde imi / numara
    let bullet: Bullet | null = null;
    const bu = pickKid(pChain, ['buNone', 'buChar', 'buAutoNum', 'buBlip']);
    if (hasText && bu && bu.localName !== 'buNone') {
      const szPct = (num(pickKid(pChain, ['buSzPct']), 'val') ?? 100000) / 100000;
      const buClr = firstColor(pickKid(pChain, ['buClr']), cx);
      const reg = await env.fonts.get('regular');
      let t = '•';
      if (bu.localName === 'buChar') {
        const ch = bu.getAttribute('char') ?? '•';
        const face = pickKid(pChain, ['buFont'])?.getAttribute('typeface') ?? '';
        t = SYMBOL_FONT.test(face) ? (SYMBOL_MAP[ch] ?? '•') : ch;
        if (!hasGlyph(reg, t)) t = '•';
      } else if (bu.localName === 'buAutoNum') {
        counters[lvl] = (counters[lvl] || (num(bu, 'startAt') ?? 1) - 1) + 1;
        counters.length = lvl + 1;
        t = autoNum(bu.getAttribute('type') ?? 'arabicPeriod', counters[lvl]);
      }
      const st: RunSt = { ...baseSt, font: bu.localName === 'buAutoNum' ? baseSt.font : reg, size: baseSt.size * szPct, c: buClr ?? baseSt.c, u: false, s: false, base: 0, sq: bu.localName === 'buAutoNum' ? baseSt.sq : 1 };
      bullet = { t, st, w: widthOf(t, st) };
    }
    if (!bu || bu.localName !== 'buAutoNum') counters.length = Math.min(counters.length, lvl);

    // Satırlara böl
    const bulletX = marL + indent;
    const firstX = bullet ? (indent < 0 ? Math.max(marL, bulletX + bullet.w + 2) : bulletX + bullet.w + Math.max(2, baseSt.size * 0.3)) : marL + indent;
    const paraLines: { toks: Tok[]; x: number; w: number }[] = [];
    let cur = { toks: [] as Tok[], x: Math.max(0, firstX), w: 0 };
    const trim = (l: typeof cur) => {
      while (l.toks.length && l.toks[l.toks.length - 1].sp) l.w -= l.toks.pop()!.w;
    };
    const push = () => {
      trim(cur);
      paraLines.push(cur);
      cur = { toks: [], x: Math.max(0, marL), w: 0 };
    };
    for (const tk of toks) {
      if (tk.br) {
        push();
        continue;
      }
      const lim = W - cur.x;
      if (tk.sp && !cur.toks.length && paraLines.length) continue;
      if (!tk.sp && cur.w + tk.w > lim && cur.toks.some((t) => !t.sp)) push();
      if (!tk.sp && tk.w > W - cur.x) {
        // kutudan geniş tek kelime: harf harf bölünür
        let chunk = '';
        for (const ch of tk.t) {
          const cand = chunk + ch;
          if (chunk && cur.w + widthOf(cand, tk.st) > W - cur.x) {
            cur.toks.push({ ...tk, t: chunk, w: widthOf(chunk, tk.st) });
            cur.w += widthOf(chunk, tk.st);
            push();
            chunk = ch;
          } else chunk = cand;
        }
        if (chunk) {
          const w = widthOf(chunk, tk.st);
          cur.toks.push({ ...tk, t: chunk, w });
          cur.w += w;
        }
        continue;
      }
      cur.toks.push(tk);
      cur.w += tk.w;
    }
    push();

    // Yükseklikler
    const firstSize = Math.max(baseSt.size, ...(paraLines[0]?.toks.map((t) => t.st.size) ?? [0]));
    if (pi > 0) y += spc('spcBef', firstSize);
    paraLines.forEach((l, li) => {
      const size = l.toks.length ? Math.max(...l.toks.map((t) => t.st.size)) : endSt.size;
      const h = lnPts != null ? (lnPts / 100) * scale : size * 1.2 * lnPct * (1 - lnRed);
      lines.push({
        toks: l.toks,
        x: l.x,
        w: l.w,
        size,
        h,
        top: y,
        bullet: li === 0 && bullet ? { b: bullet, x: Math.max(0, bulletX) } : undefined,
        algn,
        last: li === paraLines.length - 1,
      });
      y += h;
    });
    y += spc('spcAft', firstSize);
  }
  return { lines, height: y };
}

function drawRun(env: Env, text: string, x: number, baseY: number, st: RunSt, w: number) {
  if (!text || st.c.a <= 0) return;
  const { page, H } = env;
  const y = baseY - st.base * st.size * 1.5;
  page.pushOperators(pushGraphicsState(), setCharacterSqueeze(Math.round(st.sq * 100)));
  page.drawText(text, { x, y: H - y, size: st.size, font: st.font, color: rgb(st.c.r, st.c.g, st.c.b), opacity: st.c.a });
  page.pushOperators(popGraphicsState());
  const lw = Math.max(0.4, st.size * 0.06);
  if (st.u) page.drawLine({ start: { x, y: H - y - st.size * 0.12 }, end: { x: x + w, y: H - y - st.size * 0.12 }, thickness: lw, color: rgb(st.c.r, st.c.g, st.c.b), opacity: st.c.a });
  if (st.s) page.drawLine({ start: { x, y: H - y + st.size * 0.3 }, end: { x: x + w, y: H - y + st.size * 0.3 }, thickness: lw, color: rgb(st.c.r, st.c.g, st.c.b), opacity: st.c.a });
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const hasRuns = (body: X) => kids(body, 'p').some((p) => kids(p).some((r) => (r.localName === 'r' || r.localName === 'fld') && (kid(r, 't')?.textContent ?? '').trim()));

/**
 * Yazı gövdesini kutuya yerleştirir (kutu: pt, y aşağı). Çizim, dönüşümün içinde
 * yapılabilsin diye ayrı bir işlev olarak döner; height: gereken yükseklik (iç boşluklar dahil).
 */
async function prepText(env: Env, box: Rect, spec: TextSpec, cx: Ctx): Promise<{ height: number; paint: () => void } | null> {
  if (!hasRuns(spec.body)) return null;
  const bp = spec.bodyPr;
  const ins = spec.insets ?? {};
  const lIns = (ins.l ?? Number(pick(bp, 'lIns') ?? 91440)) / EMU;
  const tIns = (ins.t ?? Number(pick(bp, 'tIns') ?? 45720)) / EMU;
  const rIns = (ins.r ?? Number(pick(bp, 'rIns') ?? 91440)) / EMU;
  const bIns = (ins.b ?? Number(pick(bp, 'bIns') ?? 45720)) / EMU;
  const anchor = ins.anchor ?? pick(bp, 'anchor') ?? 't';
  const wrap = pick(bp, 'wrap') !== 'none';
  const fit = pickKid(bp, ['normAutofit', 'spAutoFit', 'noAutofit']);
  let scale = fit?.localName === 'normAutofit' ? (num(fit, 'fontScale') ?? 100000) / 100000 : 1;
  const lnRed = fit?.localName === 'normAutofit' ? (num(fit, 'lnSpcReduction') ?? 0) / 100000 : 0;
  const vert = pick(bp, 'vert') ?? 'horz';
  const turn = vert === 'vert' || vert === 'eaVert' ? 90 : vert === 'vert270' ? 270 : 0;
  // Dikey yazıda kutu 90° döndürülerek yatay yazılır
  const b: Rect = turn ? { x: box.x + box.w / 2 - box.h / 2, y: box.y + box.h / 2 - box.w / 2, w: box.h, h: box.w } : box;
  const W = Math.max(1, b.w - lIns - rIns);
  const Hh = b.h - tIns - bIns;
  let laid = await layout(spec, cx, env, wrap ? W : Infinity, scale, lnRed);
  // Otomatik sığdır: taşan yazı küçültülür (PowerPoint'in yaptığı gibi)
  if (fit?.localName === 'normAutofit') {
    for (let i = 0; i < 8 && laid.height > Hh + 0.5 && scale > 0.35; i++) {
      scale *= 0.9;
      laid = await layout(spec, cx, env, wrap ? W : Infinity, scale, lnRed);
    }
  }
  const top = anchor === 'ctr' ? b.y + tIns + (Hh - laid.height) / 2 : anchor === 'b' ? b.y + b.h - bIns - laid.height : b.y + tIns;
  const left = b.x + lIns;
  const areaW = wrap ? W : b.w - lIns - rIns;
  const draw = () => {
    for (const ln of laid.lines) {
      const baseY = top + ln.top + ln.size * 0.95 * Math.min(1, ln.h / (ln.size * 1.2) || 1);
      let x = ln.x;
      const free = areaW - ln.x - ln.w;
      if (ln.algn === 'ctr') x = ln.x + free / 2;
      else if (ln.algn === 'r') x = ln.x + free;
      const justify = (ln.algn === 'just' || ln.algn === 'dist') && !ln.last && free > 0;
      const spaces = justify ? ln.toks.filter((t) => t.sp).length : 0;
      const extra = spaces ? free / spaces : 0;
      if (ln.bullet) drawRun(env, ln.bullet.b.t, left + ln.bullet.x, baseY, ln.bullet.b.st, ln.bullet.b.w);
      // Aynı biçimdeki ardışık parçalar tek seferde yazılır
      let i = 0;
      while (i < ln.toks.length) {
        const t0 = ln.toks[i];
        let text = t0.t;
        let w = t0.w + (t0.sp ? extra : 0);
        let j = i + 1;
        if (!justify) {
          while (j < ln.toks.length && ln.toks[j].st === t0.st) {
            text += ln.toks[j].t;
            w += ln.toks[j].w;
            j++;
          }
        }
        if (!t0.sp || !justify) drawRun(env, text.replace(/\s+$/, (s) => (j < ln.toks.length ? s : '')), left + x, baseY, t0.st, w);
        x += w;
        i = j;
      }
    }
  };
  return { height: laid.height + tIns + bIns, paint: turn ? () => withXf(env, b, turn, false, false, draw) : draw };
}

// ------------------------------------------------------------------ dönüşüm (döndürme, aynalama)
function withXf(env: Env, box: Rect, rot: number, fh: boolean, fv: boolean, draw: () => void) {
  if (!rot && !fh && !fv) return draw();
  const cxp = box.x + box.w / 2;
  const cyp = env.H - (box.y + box.h / 2);
  const t = (-rot * Math.PI) / 180;
  const cos = Math.cos(t);
  const sin = Math.sin(t);
  const sx = fh ? -1 : 1;
  const sy = fv ? -1 : 1;
  const a = cos * sx;
  const b = sin * sx;
  const c = -sin * sy;
  const d = cos * sy;
  env.page.pushOperators(pushGraphicsState(), concatTransformationMatrix(a, b, c, d, cxp - (a * cxp + c * cyp), cyp - (b * cxp + d * cyp)));
  draw();
  env.page.pushOperators(popGraphicsState());
}

// ------------------------------------------------------------------ resimler
const IMG_MIME: Record<string, string> = { gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml', tif: 'image/tiff', tiff: 'image/tiff', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };

/** PDF'e doğrudan gömülemeyen biçimleri (GIF, BMP, WebP, SVG) tarayıcıda PNG'ye çevirir */
async function toPng(raw: Uint8Array, path: string): Promise<Uint8Array | null> {
  const mime = IMG_MIME[path.split('.').pop()?.toLowerCase() ?? ''];
  if (!mime || typeof document === 'undefined') return null;
  const url = URL.createObjectURL(new Blob([raw as BlobPart], { type: mime }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, 2400 / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round((img.naturalWidth || 800) * k));
    c.height = Math.max(1, Math.round((img.naturalHeight || 600) * k));
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/png'));
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function embedImage(env: Env, path: string): Promise<PDFImage | null> {
  let p = env.images.get(path);
  if (!p) {
    p = (async () => {
      const raw = env.pkg.bytes(path);
      if (!raw || raw.length < 8) return null;
      try {
        if (raw[0] === 0x89 && raw[1] === 0x50 && raw[2] === 0x4e) return await env.doc.embedPng(raw);
        if (raw[0] === 0xff && raw[1] === 0xd8) return await env.doc.embedJpg(raw);
      } catch {
        /* bozuk ya da desteklenmeyen alt biçim: tarayıcıyla denenir */
      }
      const png = await toPng(raw, path);
      return png ? env.doc.embedPng(png).catch(() => null) : null; // EMF/WMF/TIFF: çizilemez
    })();
    env.images.set(path, p);
  }
  return p;
}

// ------------------------------------------------------------------ boyama
const col = (c: RGBA) => rgb(c.r, c.g, c.b);

function paintGrad(env: Env, box: Rect, fill: { stops: { pos: number; c: RGBA }[]; ang: number }) {
  const { page, H } = env;
  page.pushOperators(pushGraphicsState(), rectangle(box.x, H - box.y - box.h, box.w, box.h), clip(), endPath());
  const ang = ((fill.ang % 360) + 360) % 360;
  const vertical = (ang >= 45 && ang < 135) || (ang >= 225 && ang < 315);
  const rev = ang >= 135 && ang < 315;
  const N = 48;
  for (let i = 0; i < N; i++) {
    const t = (i + 0.5) / N;
    const c = gradAt(fill.stops, rev ? 1 - t : t);
    if (vertical) page.drawRectangle({ x: box.x, y: H - box.y - (box.h * (i + 1)) / N - 0.3, width: box.w, height: box.h / N + 0.6, color: col(c), opacity: c.a });
    else page.drawRectangle({ x: box.x + (box.w * i) / N - 0.3, y: H - box.y - box.h, width: box.w / N + 0.6, height: box.h, color: col(c), opacity: c.a });
  }
  page.pushOperators(popGraphicsState());
}

function paintImage(env: Env, box: Rect, img: PDFImage, crop: { l: number; t: number; r: number; b: number } | null, opacity = 1) {
  const { page, H } = env;
  const l = crop?.l ?? 0;
  const t = crop?.t ?? 0;
  const r = crop?.r ?? 0;
  const b = crop?.b ?? 0;
  const fw = box.w / Math.max(0.01, 1 - l - r);
  const fh = box.h / Math.max(0.01, 1 - t - b);
  const cut = !!(l || t || r || b);
  if (cut) page.pushOperators(pushGraphicsState(), rectangle(box.x, H - box.y - box.h, box.w, box.h), clip(), endPath());
  page.drawImage(img, { x: box.x - l * fw, y: H - (box.y - t * fh) - fh, width: fw, height: fh, opacity });
  if (cut) page.pushOperators(popGraphicsState());
}

function paintPath(env: Env, box: Rect, d: string, fill: Fill | undefined, line: Line | null) {
  const o: Parameters<PDFPage['drawSvgPath']>[1] = { x: box.x, y: env.H - box.y };
  if (fill?.kind === 'solid' && fill.c.a > 0) {
    o.color = col(fill.c);
    o.opacity = fill.c.a;
  } else if (fill?.kind === 'grad') {
    const c = avgColor(fill.stops);
    o.color = col(c);
    o.opacity = c.a;
  }
  if (line && line.c.a > 0) {
    o.borderColor = col(line.c);
    o.borderWidth = line.w;
    o.borderOpacity = line.c.a;
    if (line.dash) o.borderDashArray = line.dash;
    o.borderLineCap = LineCapStyle.Round;
  }
  if (o.color || o.borderColor) env.page.drawSvgPath(d, o);
}

/** Bağlayıcı uçlarındaki oklar */
function paintArrows(env: Env, box: Rect, prst: string, line: Line) {
  const ends: { x: number; y: number; dx: number; dy: number; type: string }[] = [];
  const { w, h } = box;
  const straight = /^(line|straightConnector1)$/.test(prst);
  const bent2 = prst === 'bentConnector2';
  if (!straight && !/^(bentConnector\d|curvedConnector\d)$/.test(prst)) return;
  if (line.tail) ends.push(straight ? { x: w, y: h, dx: w, dy: h, type: line.tail } : bent2 ? { x: w, y: h, dx: 0, dy: 1, type: line.tail } : { x: w, y: h, dx: 1, dy: 0, type: line.tail });
  if (line.head) ends.push(straight ? { x: 0, y: 0, dx: -w, dy: -h, type: line.head } : { x: 0, y: 0, dx: -1, dy: 0, type: line.head });
  for (const e of ends) {
    const len = Math.hypot(e.dx, e.dy);
    if (!len) continue;
    const ux = e.dx / len;
    const uy = e.dy / len;
    const L = Math.max(5, line.w * 3.2);
    const bx = e.x - ux * L;
    const by = e.y - uy * L;
    const px = -uy * L * 0.45;
    const py = ux * L * 0.45;
    const d = e.type === 'oval' ? P('M', e.x, e.y, 'A', L / 2, L / 2, 0, 1, 1, bx, by, 'A', L / 2, L / 2, 0, 1, 1, e.x, e.y, 'Z') : P('M', e.x, e.y, 'L', bx + px, by + py, 'L', bx - px, by - py, 'Z');
    env.page.drawSvgPath(d, { x: box.x, y: env.H - box.y, color: col(line.c), opacity: line.c.a });
  }
}

function placeholderBox(env: Env, box: Rect, label: string, font: PDFFont) {
  const { page, H } = env;
  page.drawRectangle({ x: box.x, y: H - box.y - box.h, width: box.w, height: box.h, color: rgb(0.96, 0.96, 0.97), borderColor: rgb(0.75, 0.77, 0.82), borderWidth: 0.75, borderDashArray: [4, 3] });
  const size = Math.max(8, Math.min(14, box.h / 6));
  const tw = font.widthOfTextAtSize(label, size);
  page.drawText(label, { x: box.x + (box.w - tw) / 2, y: H - box.y - box.h / 2 - size / 3, size, font, color: rgb(0.45, 0.48, 0.55) });
}

// ------------------------------------------------------------------ katmanlar ve yer tutucular
interface Layer {
  path: string;
  root: X;
  rels: Rels;
  kind: 'slide' | 'layout' | 'master' | 'diagram';
  tree: X | null;
}
const mkLayer = (pkg: Pkg, path: string | undefined, kind: Layer['kind']): Layer | null => {
  const root = path ? pkg.xml(path) : null;
  return root && path ? { path, root, rels: pkg.rels(path), kind, tree: at(root, 'cSld', 'spTree') } : null;
};

interface SlideEnv extends Env {
  cx: Ctx;
  layer: Layer;
  layout: Layer | null;
  master: Layer | null;
  slideNum: number;
  defStyle: X | null;
  /** Tablo stilleri (ppt/tableStyles.xml) */
  tblStyles: X | null;
}

const phOf = (el: X) => {
  for (const nv of ['nvSpPr', 'nvPicPr', 'nvGraphicFramePr', 'nvCxnSpPr']) {
    const ph = at(el, nv, 'nvPr', 'ph');
    if (ph) return ph;
  }
  return null;
};
const normType = (t: string | null) => (!t || t === 'obj' || t === 'subTitle' ? 'body' : t === 'ctrTitle' ? 'title' : t);
function findPh(layer: Layer | null, ph: X, byIdx: boolean): X | null {
  if (!layer?.tree) return null;
  const all = kids(layer.tree).filter((e) => !!phOf(e));
  const idx = ph.getAttribute('idx');
  if (byIdx && idx != null) {
    const m = all.find((e) => phOf(e)!.getAttribute('idx') === idx);
    if (m) return m;
  }
  const type = normType(ph.getAttribute('type'));
  return all.find((e) => normType(phOf(e)!.getAttribute('type')) === type) ?? null;
}
function txStyle(se: SlideEnv, ph: X | null): X | null {
  const styles = at(se.master?.root, 'txStyles');
  if (!ph) return kid(styles, 'otherStyle');
  const t = normType(ph.getAttribute('type'));
  return kid(styles, t === 'title' ? 'titleStyle' : t === 'body' || t === 'pic' || t === 'tbl' || t === 'chart' ? 'bodyStyle' : 'otherStyle');
}

// ------------------------------------------------------------------ dönüşüm ve kutu
interface Tf {
  a: number;
  e: number;
  d: number;
  f: number;
}
interface XBox extends Rect {
  rot: number;
  fh: boolean;
  fv: boolean;
}
function boxOf(xfrm: X | null, tf: Tf): XBox | null {
  const off = kid(xfrm, 'off');
  const ext = kid(xfrm, 'ext');
  if (!off || !ext) return null;
  const x = num(off, 'x') ?? 0;
  const y = num(off, 'y') ?? 0;
  return {
    x: (tf.a * x + tf.e) / EMU,
    y: (tf.d * y + tf.f) / EMU,
    w: (tf.a * (num(ext, 'cx') ?? 0)) / EMU,
    h: (tf.d * (num(ext, 'cy') ?? 0)) / EMU,
    rot: (num(xfrm, 'rot') ?? 0) / 60000,
    fh: truthy(xfrm?.getAttribute('flipH') ?? undefined),
    fv: truthy(xfrm?.getAttribute('flipV') ?? undefined),
  };
}
const avOf = (g: X | null) => {
  const av: Record<string, number> = {};
  for (const gd of kids(kid(g, 'avLst'), 'gd')) {
    const m = /^val\s+(-?\d+)/.exec(gd.getAttribute('fmla') ?? '');
    if (m) av[gd.getAttribute('name') ?? ''] = Number(m[1]);
  }
  return av;
};

// ------------------------------------------------------------------ şekiller
async function drawSp(el: X, se: SlideEnv, tf: Tf) {
  if (truthy(at(el, 'nvSpPr', 'cNvPr')?.getAttribute('hidden') ?? undefined)) return;
  const ph = phOf(el);
  if (ph && se.layer.kind !== 'slide') return; // şablondaki yer tutucular çizilmez
  const lay = ph ? findPh(se.layout, ph, true) : null;
  const mas = ph ? findPh(se.master, (lay && phOf(lay)) || ph, false) : null;
  const chain = [el, lay, mas];
  const relsFor = [se.layer.rels, se.layout?.rels, se.master?.rels];
  const spPrs = chain.map((e) => kid(e, 'spPr'));
  const xfrm = spPrs.map((s) => kid(s, 'xfrm')).find((x) => !!kid(x, 'off')) ?? null;
  const box = boxOf(xfrm, tf);
  if (!box) return;
  const style = chain.map((e) => kid(e, 'style')).find((s) => !!s) ?? null;
  const cx = se.cx;

  // Geometri
  const geom = spPrs.map((s) => kid(s, 'prstGeom') ?? kid(s, 'custGeom')).find((g) => !!g) ?? null;
  const prst = geom?.localName === 'prstGeom' ? (geom.getAttribute('prst') ?? 'rect') : geom ? 'cust' : 'rect';
  let d: string;
  let open = OPEN.test(prst);
  if (geom?.localName === 'custGeom') {
    const r = customPath(geom, box.w, box.h);
    d = r?.d ?? presetPath('rect', box.w, box.h, {});
    open = r?.open ?? false;
  } else d = presetPath(prst, box.w, box.h, avOf(geom));

  // Dolgu ve çizgi
  let fill: Fill | undefined;
  for (let i = 0; i < 3 && !fill; i++) fill = fillOf(spPrs[i], cx, relsFor[i] ?? undefined);
  fill ??= refFill(kid(style, 'fillRef'), cx.theme.fills, 1, cx);
  if (open) fill = undefined;
  const line = lineOf(spPrs.map((s) => kid(s, 'ln')), style, cx);
  const img = fill?.kind === 'img' ? await embedImage(se, fill.path) : null;

  withXf(se, box, box.rot, box.fh, box.fv, () => {
    if (fill?.kind === 'img') {
      if (img) paintImage(se, box, img, null, fill.opacity);
      paintPath(se, box, d, undefined, line);
    } else if (fill?.kind === 'grad' && prst === 'rect' && !geom?.localName.startsWith('cust')) {
      paintGrad(se, box, fill);
      paintPath(se, box, d, undefined, line);
    } else paintPath(se, box, d, fill, line);
    if (line && open) paintArrows(se, box, prst, line);
  });

  // Yazı
  const tx = kid(el, 'txBody');
  if (!tx) return;
  const txX = kid(el, 'txXfrm'); // SmartArt: yazı kutusu şekilden ayrı
  const tbox = (txX && boxOf(txX, tf)) || box;
  const spec: TextSpec = {
    body: tx,
    lst: ph ? [kid(kid(lay, 'txBody'), 'lstStyle'), kid(kid(mas, 'txBody'), 'lstStyle'), txStyle(se, ph), se.defStyle] : [txStyle(se, null), se.defStyle],
    bodyPr: chain.map((e) => kid(kid(e, 'txBody'), 'bodyPr')),
    fontColor: firstColor(kid(style, 'fontRef'), cx),
    nGlobal: 2,
    major: !!ph && normType(ph.getAttribute('type')) === 'title',
    slideNum: se.slideNum,
  };
  const t = await prepText(se, tbox, spec, cx);
  if (t) withXf(se, tbox, txX ? tbox.rot : box.rot, false, false, t.paint);
}

async function drawPic(el: X, se: SlideEnv, tf: Tf) {
  if (truthy(at(el, 'nvPicPr', 'cNvPr')?.getAttribute('hidden') ?? undefined)) return;
  const ph = phOf(el);
  if (ph && se.layer.kind !== 'slide') return;
  const lay = ph ? findPh(se.layout, ph, true) : null;
  const mas = ph ? findPh(se.master, (lay && phOf(lay)) || ph, false) : null;
  const xfrm = [el, lay, mas].map((e) => kid(kid(e, 'spPr'), 'xfrm')).find((x) => !!kid(x, 'off')) ?? null;
  const box = boxOf(xfrm, tf);
  if (!box) return;
  const bf = kid(el, 'blipFill');
  const blip = kid(bf, 'blip');
  const id = blip?.getAttributeNS(R_NS, 'embed') || blip?.getAttribute('r:embed');
  const path = id ? se.layer.rels.get(id)?.target : undefined;
  const img = path ? await embedImage(se, path) : null;
  const sr = kid(bf, 'srcRect');
  const crop = sr ? { l: (num(sr, 'l') ?? 0) / 100000, t: (num(sr, 't') ?? 0) / 100000, r: (num(sr, 'r') ?? 0) / 100000, b: (num(sr, 'b') ?? 0) / 100000 } : null;
  const amt = num(kid(blip, 'alphaModFix'), 'amt');
  const line = lineOf([kid(kid(el, 'spPr'), 'ln')], kid(el, 'style'), se.cx);
  const geom = kid(kid(el, 'spPr'), 'prstGeom');
  withXf(se, box, box.rot, box.fh, box.fv, () => {
    if (img) paintImage(se, box, img, crop, amt != null ? amt / 100000 : 1);
    if (line) paintPath(se, box, presetPath(geom?.getAttribute('prst') ?? 'rect', box.w, box.h, avOf(geom)), undefined, line);
  });
}

async function drawGroup(el: X, se: SlideEnv, tf: Tf) {
  const x = at(el, 'grpSpPr', 'xfrm');
  const off = kid(x, 'off');
  const ext = kid(x, 'ext');
  const chOff = kid(x, 'chOff');
  const chExt = kid(x, 'chExt');
  let next = tf;
  if (off && ext && chOff && chExt) {
    const sx = (num(chExt, 'cx') || 0) > 0 ? (num(ext, 'cx') ?? 0) / num(chExt, 'cx')! : 1;
    const sy = (num(chExt, 'cy') || 0) > 0 ? (num(ext, 'cy') ?? 0) / num(chExt, 'cy')! : 1;
    const tx = (num(off, 'x') ?? 0) - (num(chOff, 'x') ?? 0) * sx;
    const ty = (num(off, 'y') ?? 0) - (num(chOff, 'y') ?? 0) * sy;
    next = { a: tf.a * sx, e: tf.a * tx + tf.e, d: tf.d * sy, f: tf.d * ty + tf.f };
  }
  await drawTree(el, se, next);
}

// ------------------------------------------------------------------ tablolar
type Side = 'left' | 'right' | 'top' | 'bottom' | 'insideH' | 'insideV';
interface TPart {
  fill?: Fill;
  bold?: boolean;
  color?: RGBA | null;
  bdr?: Partial<Record<Side, Line | null>>;
}
interface TParts {
  whole?: TPart;
  band1H?: TPart;
  band2H?: TPart;
  firstRow?: TPart;
  lastRow?: TPart;
  firstCol?: TPart;
  lastCol?: TPart;
}
const BUILTIN_ACCENT: Record<string, string> = {
  '{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}': 'accent1',
  '{21E4AEA4-8DFA-4A89-87EB-49C32662AFE8}': 'accent2',
  '{F5AB1C69-6EDB-4FF4-983F-18BD219EF322}': 'accent3',
  '{00A15C55-8517-42AA-B614-E9B94910E393}': 'accent4',
  '{7DF18680-E054-41AD-8BC1-D1AEF772440D}': 'accent5',
  '{93296810-A885-4BE3-A3E7-6D5BEEA58F35}': 'accent6',
  '{073A0DAA-6AF3-43AB-8588-CEC1D06C72B9}': 'dk1',
};
const NO_GRID = '{2D5ABB26-0587-4C30-8999-92F81FD0307C}';
const TABLE_GRID = '{5940675A-B579-460E-94D1-54222C63F5DA}';
const tint = (c: RGBA, k: number): RGBA => ({ r: c.r + (1 - c.r) * (1 - k), g: c.g + (1 - c.g) * (1 - k), b: c.b + (1 - c.b) * (1 - k), a: c.a });

function builtinParts(sid: string, cx: Ctx): TParts {
  const black: Line = { c: { r: 0, g: 0, b: 0, a: 1 }, w: 1 };
  if (sid === NO_GRID) return {};
  if (!sid || sid === TABLE_GRID || !BUILTIN_ACCENT[sid]) {
    if (sid && sid !== TABLE_GRID) {
      // Bilinmeyen yerleşik stil: en yaygın görünüm (Orta Stil 2 – Vurgu 1)
      return builtinParts('{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}', cx);
    }
    return { whole: { bdr: { left: black, right: black, top: black, bottom: black, insideH: black, insideV: black } } };
  }
  const a = scheme(BUILTIN_ACCENT[sid], cx);
  const white: Line = { c: scheme('lt1', cx), w: 1 };
  const all = { left: white, right: white, top: white, bottom: white, insideH: white, insideV: white };
  return {
    whole: { fill: { kind: 'solid', c: tint(a, 0.2) }, color: scheme('dk1', cx), bdr: all },
    band1H: { fill: { kind: 'solid', c: tint(a, 0.4) } },
    firstRow: { fill: { kind: 'solid', c: a }, bold: true, color: scheme('lt1', cx) },
    lastRow: { fill: { kind: 'solid', c: a }, bold: true, color: scheme('lt1', cx) },
    firstCol: { bold: true },
    lastCol: { bold: true },
  };
}

function txtColor(txt: X | null, cx: Ctx): RGBA | null {
  for (const c of kids(txt)) {
    const v = c.localName === 'fontRef' ? firstColor(c, cx) : colorOf(c, cx);
    if (v) return v;
  }
  return null;
}
function readParts(styleEl: X, cx: Ctx): TParts {
  const part = (name: string): TPart | undefined => {
    const p = kid(styleEl, name);
    if (!p) return undefined;
    const tc = kid(p, 'tcStyle');
    const txt = kid(p, 'tcTxStyle');
    let fill = fillOf(kid(tc, 'fill'), cx);
    fill ??= refFill(kid(tc, 'fillRef'), cx.theme.fills, 1, cx);
    const bdr: Partial<Record<Side, Line | null>> = {};
    for (const s of ['left', 'right', 'top', 'bottom', 'insideH', 'insideV'] as Side[]) {
      const e = kid(kid(tc, 'tcBdr'), s);
      if (!e) continue;
      bdr[s] = kid(e, 'ln') ? lineOf([kid(e, 'ln')], null, cx) : lineOf([null], kid(e, 'lnRef') ? e : null, cx);
    }
    const b = txt?.getAttribute('b');
    return { fill, bold: b ? b === 'on' : undefined, color: txtColor(txt, cx), bdr };
  };
  return { whole: part('wholeTbl'), band1H: part('band1H'), band2H: part('band2H'), firstRow: part('firstRow'), lastRow: part('lastRow'), firstCol: part('firstCol'), lastCol: part('lastCol') };
}

let BOLD_LST: X | null = null;
const boldLst = () =>
  (BOLD_LST ??= new DOMParser().parseFromString(
    `<a:lstStyle xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${Array.from({ length: 9 }, (_, i) => `<a:lvl${i + 1}pPr><a:defRPr b="1"/></a:lvl${i + 1}pPr>`).join('')}</a:lstStyle>`,
    'application/xml',
  ).documentElement);

async function drawTable(tbl: X, box: XBox, se: SlideEnv) {
  const cx = se.cx;
  const grid = kids(kid(tbl, 'tblGrid'), 'gridCol').map((c) => (num(c, 'w') ?? 0) / EMU);
  const sum = grid.reduce((a, b) => a + b, 0);
  if (!sum) return;
  const k = box.w > 0 ? box.w / sum : 1;
  const cols = grid.map((w) => w * k);
  const tblPr = kid(tbl, 'tblPr');
  const flag = (n: string) => truthy(tblPr?.getAttribute(n) ?? undefined);
  const sid = kid(tblPr, 'tableStyleId')?.textContent?.trim() ?? '';
  const styleEl = sid ? (kids(se.tblStyles, 'tblStyle').find((s) => s.getAttribute('styleId') === sid) ?? null) : null;
  const parts = styleEl ? readParts(styleEl, cx) : builtinParts(sid, cx);
  // Tablo kendi dolgusunu taşıyorsa (tblPr/solidFill) bütün tabloya uygulanır
  const tblFill = fillOf(tblPr, cx);
  const rows = kids(tbl, 'tr');
  const nR = rows.length;
  const nC = cols.length;
  const partsFor = (r: number, c: number) => {
    const out: (TPart | undefined)[] = [];
    if (flag('firstRow') && r === 0) out.push(parts.firstRow);
    else if (flag('lastRow') && r === nR - 1) out.push(parts.lastRow);
    if (flag('firstCol') && c === 0) out.push(parts.firstCol);
    else if (flag('lastCol') && c === nC - 1) out.push(parts.lastCol);
    if (flag('bandRow')) {
      const i = r - (flag('firstRow') ? 1 : 0);
      if (i >= 0) out.push(i % 2 === 0 ? parts.band1H : parts.band2H);
    }
    out.push(parts.whole);
    return out.filter((p): p is TPart => !!p);
  };

  interface Cell {
    r: number;
    c: number;
    rs: number;
    cs: number;
    tc: X;
    spec: TextSpec;
    fill?: Fill;
  }
  const cells: Cell[] = [];
  const rowH = rows.map((r) => ((num(r, 'h') ?? 0) / EMU) * k);
  for (let r = 0; r < nR; r++) {
    kids(rows[r], 'tc').forEach((tc, c) => {
      if (truthy(tc.getAttribute('hMerge') ?? undefined) || truthy(tc.getAttribute('vMerge') ?? undefined)) return;
      const cs = Math.max(1, num(tc, 'gridSpan') ?? 1);
      const rs = Math.max(1, num(tc, 'rowSpan') ?? 1);
      const ps = partsFor(r, c);
      const tcPr = kid(tc, 'tcPr');
      const bold = ps.find((p) => p.bold !== undefined)?.bold;
      const fill = fillOf(tcPr, cx) ?? ps.find((p) => p.fill)?.fill ?? tblFill;
      const body = kid(tc, 'txBody');
      const spec: TextSpec = {
        body: body ?? tc,
        lst: [...(bold ? [boldLst()] : []), txStyle(se, null), se.defStyle],
        bodyPr: [kid(body, 'bodyPr')],
        fontColor: ps.find((p) => p.color)?.color ?? null,
        nGlobal: 2,
        major: false,
        slideNum: se.slideNum,
        insets: { l: num(tcPr, 'marL') ?? 91440, r: num(tcPr, 'marR') ?? 91440, t: num(tcPr, 'marT') ?? 45720, b: num(tcPr, 'marB') ?? 45720, anchor: tcPr?.getAttribute('anchor') ?? 't' },
      };
      cells.push({ r, c, rs, cs, tc, spec, fill });
    });
  }
  // Satır yükseklikleri: yazı sığsın
  const wOf = (c: number, cs: number) => cols.slice(c, c + cs).reduce((a, b) => a + b, 0);
  for (const cell of cells) {
    if (cell.rs > 1 || !kid(cell.tc, 'txBody')) continue;
    const t = await prepText(se, { x: 0, y: 0, w: wOf(cell.c, cell.cs), h: rowH[cell.r] }, cell.spec, cx);
    if (t) rowH[cell.r] = Math.max(rowH[cell.r], t.height);
  }
  const colX = cols.map((_, i) => box.x + cols.slice(0, i).reduce((a, b) => a + b, 0));
  const rowY = rowH.map((_, i) => box.y + rowH.slice(0, i).reduce((a, b) => a + b, 0));
  const { page, H } = se;
  const paints: (() => void)[] = [];
  const lines: { x1: number; y1: number; x2: number; y2: number; l: Line }[] = [];
  for (const cell of cells) {
    const rect = { x: colX[cell.c], y: rowY[cell.r], w: wOf(cell.c, cell.cs), h: rowH.slice(cell.r, cell.r + cell.rs).reduce((a, b) => a + b, 0) };
    if (cell.fill?.kind === 'solid' && cell.fill.c.a > 0) page.drawRectangle({ x: rect.x, y: H - rect.y - rect.h, width: rect.w, height: rect.h, color: col(cell.fill.c), opacity: cell.fill.c.a });
    else if (cell.fill?.kind === 'grad') paintGrad(se, rect, cell.fill);
    if (kid(cell.tc, 'txBody')) {
      const t = await prepText(se, rect, cell.spec, cx);
      if (t) paints.push(t.paint);
    }
    // Kenarlıklar: hücrenin kendi tanımı, yoksa tablo stili
    const tcPr = kid(cell.tc, 'tcPr');
    const ps = partsFor(cell.r, cell.c);
    const styleLine = (s: Side) => {
      for (const p of ps) if (p.bdr && s in p.bdr) return p.bdr[s] ?? null;
      return null;
    };
    const side = (own: string, s: Side) => (kid(tcPr, own) ? lineOf([kid(tcPr, own)], null, cx) : styleLine(s));
    const lastC = cell.c + cell.cs >= nC;
    const lastR = cell.r + cell.rs >= nR;
    const L = side('lnL', cell.c === 0 ? 'left' : 'insideV');
    const R = side('lnR', lastC ? 'right' : 'insideV');
    const T = side('lnT', cell.r === 0 ? 'top' : 'insideH');
    const B = side('lnB', lastR ? 'bottom' : 'insideH');
    if (L) lines.push({ x1: rect.x, y1: rect.y, x2: rect.x, y2: rect.y + rect.h, l: L });
    if (R) lines.push({ x1: rect.x + rect.w, y1: rect.y, x2: rect.x + rect.w, y2: rect.y + rect.h, l: R });
    if (T) lines.push({ x1: rect.x, y1: rect.y, x2: rect.x + rect.w, y2: rect.y, l: T });
    if (B) lines.push({ x1: rect.x, y1: rect.y + rect.h, x2: rect.x + rect.w, y2: rect.y + rect.h, l: B });
  }
  for (const p of paints) p();
  for (const ln of lines) {
    if (ln.l.c.a <= 0) continue;
    page.drawLine({ start: { x: ln.x1, y: H - ln.y1 }, end: { x: ln.x2, y: H - ln.y2 }, thickness: ln.l.w, color: col(ln.l.c), opacity: ln.l.c.a });
  }
}


// ------------------------------------------------------------------ grafikler (önbellekteki değerlerden basit çizim)
interface Series {
  name: string;
  cats: string[];
  vals: (number | null)[];
  xs?: (number | null)[];
  color: RGBA;
  pts: Map<number, RGBA>;
}
const cache = (ref: X | null): { idx: number; v: string }[] => {
  const c = ref ? (ref.getElementsByTagNameNS('*', 'strCache')[0] ?? ref.getElementsByTagNameNS('*', 'numCache')[0] ?? ref.getElementsByTagNameNS('*', 'strLit')[0] ?? ref.getElementsByTagNameNS('*', 'numLit')[0]) : undefined;
  return kids(c ?? null, 'pt').map((p) => ({ idx: num(p, 'idx') ?? 0, v: kid(p, 'v')?.textContent ?? '' }));
};
function niceStep(range: number, n: number) {
  const raw = range / Math.max(1, n);
  const mag = Math.pow(10, Math.floor(Math.log10(raw || 1)));
  const f = raw / mag;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag;
}
const fmtNum = (v: number) => {
  const r = Math.round(v * 1000) / 1000;
  return Math.abs(r) >= 10000 ? r.toLocaleString() : String(r);
};

async function drawChart(path: string, box: Rect, se: SlideEnv) {
  const root = se.pkg.xml(path);
  const chart = kid(root, 'chart');
  const plot = kid(chart, 'plotArea');
  if (!plot) throw new Error('chart');
  const cx = se.cx;
  const font = await se.fonts.get('regular');
  const bold = await se.fonts.get('bold');
  const { page, H } = se;
  const ink = scheme('tx1', cx);
  const soft = { ...ink, a: 0.75 };
  // Grafiğin kendi yazı boyutu (txPr), yoksa PowerPoint'in varsayılanı 10 pt
  const txSz = num(root?.getElementsByTagNameNS('*', 'defRPr')[0] && kid(root, 'txPr') ? kid(root, 'txPr')!.getElementsByTagNameNS('*', 'defRPr')[0] : null, 'sz');
  const fs = Math.max(5, Math.min(txSz ? txSz / 100 : 10, box.h / 14));
  const text = (t: string, x: number, y: number, size = fs, f = font, c: RGBA = soft, align: 'l' | 'c' | 'r' = 'l') => {
    const w = f.widthOfTextAtSize(t, size);
    const x0 = align === 'c' ? x - w / 2 : align === 'r' ? x - w : x;
    page.drawText(t, { x: x0, y: H - y, size, font: f, color: col(c), opacity: c.a });
    return w;
  };
  const accent = (i: number) => scheme(`accent${(i % 6) + 1}`, cx);
  const groups = kids(plot).filter((e) => /Chart$/.test(e.localName));
  const g = groups[0];
  if (!g) throw new Error('chart');
  const type = g.localName;
  const series: Series[] = kids(g, 'ser').map((ser, i) => {
    const cats = cache(kid(ser, 'cat') ?? kid(ser, 'xVal'));
    const vals = cache(kid(ser, 'val') ?? kid(ser, 'yVal'));
    const n = Math.max(cats.length, vals.length);
    const catArr = Array.from({ length: n }, (_, k) => cats.find((c) => c.idx === k)?.v ?? String(k + 1));
    const valArr = Array.from({ length: n }, (_, k) => {
      const v = vals.find((c) => c.idx === k)?.v;
      return v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v);
    });
    const f = fillOf(kid(ser, 'spPr'), cx);
    const lnF = fillOf(kid(kid(ser, 'spPr'), 'ln'), cx);
    const c = f?.kind === 'solid' ? f.c : f?.kind === 'grad' ? f.stops[0].c : lnF?.kind === 'solid' && type === 'lineChart' ? lnF.c : accent(i);
    const pts = new Map<number, RGBA>();
    for (const dp of kids(ser, 'dPt')) {
      const pf = fillOf(kid(dp, 'spPr'), cx);
      if (pf?.kind === 'solid') pts.set(num(kid(dp, 'idx'), 'val') ?? 0, pf.c);
    }
    const name = cache(kid(ser, 'tx')).map((x) => x.v).join(' ') || kid(ser, 'tx')?.textContent?.trim() || `Seri ${i + 1}`;
    return { name, cats: catArr, vals: valArr, xs: type === 'scatterChart' ? catArr.map((v) => (Number.isFinite(Number(v)) ? Number(v) : null)) : undefined, color: c, pts };
  });
  if (!series.length) throw new Error('chart');

  // Başlık
  let top = box.y + fs * 0.6;
  const titleEl = kid(chart, 'title');
  const autoDel = truthy(kid(chart, 'autoTitleDeleted')?.getAttribute('val') ?? undefined);
  const titleText = titleEl ? Array.from(titleEl.getElementsByTagNameNS('*', 't')).map((t) => t.textContent).join('') || (series.length === 1 ? series[0].name : '') : !autoDel && series.length === 1 ? series[0].name : '';
  if (titleText) {
    text(titleText, box.x + box.w / 2, top + fs * 1.3, fs * 1.3, bold, ink, 'c');
    top += fs * 2.2;
  }
  // Gösterge
  const pie = type === 'pieChart' || type === 'doughnutChart' || type === 'pie3DChart';
  const legEl = kid(chart, 'legend');
  const legPos = kid(legEl, 'legendPos')?.getAttribute('val') ?? 'r';
  const legItems = pie ? series[0].cats.map((c, i) => ({ t: c, c: series[0].pts.get(i) ?? accent(i) })) : series.map((s) => ({ t: s.name, c: s.color }));
  let right = box.x + box.w - fs * 0.6;
  let bottom = box.y + box.h - fs * 0.4;
  if (legEl && legItems.length) {
    if (legPos === 'b' || legPos === 't') {
      const widths = legItems.map((it) => font.widthOfTextAtSize(it.t, fs) + fs * 1.8);
      let x = box.x + (box.w - widths.reduce((a, b) => a + b, 0)) / 2;
      const y = legPos === 'b' ? bottom - fs * 0.3 : top + fs;
      legItems.forEach((it, i) => {
        page.drawRectangle({ x, y: H - y - fs * 0.1, width: fs * 0.7, height: fs * 0.7, color: col(it.c) });
        text(it.t, x + fs, y + fs * 0.6);
        x += widths[i];
      });
      if (legPos === 'b') bottom -= fs * 2;
      else top += fs * 2;
    } else {
      const lw = Math.min(box.w * 0.35, Math.max(...legItems.map((it) => font.widthOfTextAtSize(it.t, fs))) + fs * 2);
      let y = box.y + box.h / 2 - (legItems.length * fs * 1.5) / 2;
      for (const it of legItems) {
        page.drawRectangle({ x: right - lw + fs * 0.4, y: H - y - fs * 0.75, width: fs * 0.7, height: fs * 0.7, color: col(it.c) });
        text(it.t, right - lw + fs * 1.4, y + fs * 0.05 + fs * 0.6);
        y += fs * 1.5;
      }
      right -= lw + fs * 0.5;
    }
  }

  if (pie) {
    const s = series[0];
    const vals = s.vals.map((v) => Math.max(0, v ?? 0));
    const total = vals.reduce((a, b) => a + b, 0) || 1;
    const r = Math.max(4, Math.min(right - box.x, bottom - top) / 2 - fs);
    const ccx = (box.x + right) / 2;
    const ccy = (top + bottom) / 2;
    let a0 = -90;
    vals.forEach((v, i) => {
      const sw = (v / total) * 360;
      if (sw <= 0) return;
      const c = s.pts.get(i) ?? accent(i);
      const p0 = { x: r * Math.cos((a0 * Math.PI) / 180), y: r * Math.sin((a0 * Math.PI) / 180) };
      const a1 = a0 + Math.min(sw, 359.99);
      const p1 = { x: r * Math.cos((a1 * Math.PI) / 180), y: r * Math.sin((a1 * Math.PI) / 180) };
      const d = P('M', 0, 0, 'L', p0.x, p0.y, 'A', r, r, 0, sw > 180 ? 1 : 0, 1, p1.x, p1.y, 'Z');
      page.drawSvgPath(d, { x: ccx, y: H - ccy, color: col(c), borderColor: col(scheme('lt1', cx)), borderWidth: 0.75 });
      a0 += sw;
    });
    if (type === 'doughnutChart') page.drawCircle({ x: ccx, y: H - ccy, size: r * 0.5, color: col(scheme('lt1', cx)) });
    return;
  }

  // Eksenler
  const horizontal = kid(g, 'barDir')?.getAttribute('val') === 'bar';
  const grouping = kid(g, 'grouping')?.getAttribute('val') ?? 'clustered';
  const stacked = grouping === 'stacked' || grouping === 'percentStacked';
  const pct = grouping === 'percentStacked';
  const n = Math.max(...series.map((s) => s.vals.length));
  let lo = 0;
  let hi = 0;
  if (stacked) {
    for (let k = 0; k < n; k++) {
      let pos = 0;
      let neg = 0;
      for (const s of series) {
        const v = s.vals[k] ?? 0;
        if (v >= 0) pos += v;
        else neg += v;
      }
      hi = Math.max(hi, pct ? 1 : pos);
      lo = Math.min(lo, pct ? 0 : neg);
    }
  } else
    for (const s of series)
      for (const v of s.vals)
        if (v != null) {
          hi = Math.max(hi, v);
          lo = Math.min(lo, v);
        }
  if (hi === lo) hi = lo + 1;
  const step = niceStep(hi - lo, 5);
  hi = Math.ceil(hi / step) * step;
  lo = Math.floor(lo / step) * step;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(v);
  const labelW = Math.max(...ticks.map((t) => font.widthOfTextAtSize(pct ? `${Math.round(t * 100)}%` : fmtNum(t), fs)));
  const catW = Math.max(...series[0].cats.map((c) => font.widthOfTextAtSize(c, fs)));
  const left = box.x + fs * 0.6 + (horizontal ? Math.min(catW, box.w * 0.3) : labelW) + fs * 0.5;
  const pb = bottom - fs * 1.8;
  const pt = top + fs * 0.5;
  const pw = right - left;
  const ph = pb - pt;
  if (pw <= 4 || ph <= 4) return;
  const grid = rgb(0.85, 0.85, 0.87);
  const scale = (v: number) => (v - lo) / (hi - lo);
  for (const t of ticks) {
    const label = pct ? `${Math.round(t * 100)}%` : fmtNum(t);
    if (horizontal) {
      const x = left + scale(t) * pw;
      page.drawLine({ start: { x, y: H - pt }, end: { x, y: H - pb }, thickness: 0.5, color: grid });
      text(label, x, pb + fs * 1.2, fs, font, soft, 'c');
    } else {
      const y = pb - scale(t) * ph;
      page.drawLine({ start: { x: left, y: H - y }, end: { x: right, y: H - y }, thickness: 0.5, color: grid });
      text(label, left - fs * 0.4, y + fs * 0.35, fs, font, soft, 'r');
    }
  }
  const band = (horizontal ? ph : pw) / n;
  const zero = scale(Math.max(lo, Math.min(hi, 0)));
  series[0].cats.forEach((c, k) => {
    if (horizontal) text(c, left - fs * 0.4, pt + band * (k + 0.5) + fs * 0.35, fs, font, soft, 'r');
    else {
      const every = Math.ceil((catW + fs) / Math.max(1, band));
      if (k % every === 0) text(c, left + band * (k + 0.5), pb + fs * 1.2, fs, font, soft, 'c');
    }
  });

  if (type === 'barChart' || type === 'bar3DChart') {
    const gap = (num(kid(g, 'gapWidth'), 'val') ?? 150) / 100;
    const slots = stacked ? 1 : series.length;
    const bw = band / (slots + gap);
    for (let k = 0; k < n; k++) {
      let posAcc = 0;
      let negAcc = 0;
      const tot = pct ? series.reduce((a, s) => a + Math.abs(s.vals[k] ?? 0), 0) || 1 : 1;
      series.forEach((s, si) => {
        let v = s.vals[k];
        if (v == null) return;
        if (pct) v /= tot;
        const from = stacked ? (v >= 0 ? posAcc : negAcc) : 0;
        const to = from + v;
        if (stacked) {
          if (v >= 0) posAcc = to;
          else negAcc = to;
        }
        const a = scale(Math.min(from, to));
        const b = scale(Math.max(from, to));
        const off = band * k + (band - bw * slots) / 2 + (stacked ? 0 : bw * si);
        const c = s.pts.get(k) ?? s.color;
        if (horizontal) page.drawRectangle({ x: left + a * pw, y: H - (pt + off + bw), width: (b - a) * pw, height: bw, color: col(c), opacity: c.a });
        else page.drawRectangle({ x: left + off, y: H - pb + a * ph, width: bw, height: (b - a) * ph, color: col(c), opacity: c.a });
      });
    }
  } else {
    // Çizgi, alan, nokta grafikleri
    const area = type === 'areaChart';
    const scatter = type === 'scatterChart';
    const xs = scatter ? series.flatMap((s) => s.xs ?? []).filter((v): v is number => v != null) : [];
    const xlo = xs.length ? Math.min(...xs) : 0;
    const xhi = xs.length ? Math.max(...xs) : 1;
    const acc = new Array(n).fill(0);
    series.forEach((s) => {
      const pts: { x: number; y: number }[] = [];
      s.vals.forEach((v, k) => {
        if (v == null) return;
        const val = stacked ? (acc[k] += v) : v;
        const x = scatter && s.xs?.[k] != null ? left + ((s.xs[k]! - xlo) / (xhi - xlo || 1)) * pw : left + band * (k + 0.5);
        pts.push({ x, y: pb - scale(val) * ph });
      });
      if (pts.length < 1) return;
      const d = pts.map((p, i) => P(i ? 'L' : 'M', p.x, p.y)).join(' ');
      if (area) {
        const z = pb - zero * ph;
        page.drawSvgPath(`${d} ${P('L', pts[pts.length - 1].x, z, 'L', pts[0].x, z, 'Z')}`, { x: 0, y: H, color: col(s.color), opacity: 0.85 * s.color.a });
      } else {
        if (!scatter || kid(kid(g, 'scatterStyle'), 'val') !== null) page.drawSvgPath(d, { x: 0, y: H, borderColor: col(s.color), borderWidth: Math.max(1, fs / 6), borderLineCap: LineCapStyle.Round });
        for (const p of pts) page.drawCircle({ x: p.x, y: H - p.y, size: Math.max(1.5, fs / 4), color: col(s.color) });
      }
    });
  }
  page.drawLine({ start: { x: left, y: H - pb + (horizontal ? 0 : zero * ph) }, end: { x: horizontal ? left : right, y: horizontal ? H - pt : H - pb + zero * ph }, thickness: 0.75, color: rgb(0.6, 0.6, 0.62) });
  if (horizontal) page.drawLine({ start: { x: left + zero * pw, y: H - pt }, end: { x: left + zero * pw, y: H - pb }, thickness: 0.75, color: rgb(0.6, 0.6, 0.62) });
}

// ------------------------------------------------------------------ çerçeveler (tablo, SmartArt, grafik, gömülü nesne)
async function drawFrame(el: X, se: SlideEnv, tf: Tf) {
  const ph = phOf(el);
  if (ph && se.layer.kind !== 'slide') return;
  const box = boxOf(kid(el, 'xfrm'), tf);
  if (!box) return;
  const gd = at(el, 'graphic', 'graphicData');
  const uri = gd?.getAttribute('uri') ?? '';
  if (uri.endsWith('/table')) {
    const tbl = kid(gd, 'tbl');
    if (tbl) await drawTable(tbl, box, se);
    return;
  }
  if (uri.endsWith('/diagram')) {
    const relIds = kid(gd, 'relIds');
    const dm = relIds?.getAttributeNS(R_NS, 'dm') || relIds?.getAttribute('r:dm');
    let drawing: string | undefined;
    const dmPath = dm ? se.layer.rels.get(dm)?.target : undefined;
    const dmx = dmPath ? se.pkg.xml(dmPath) : null;
    const rid = dmx?.getElementsByTagNameNS('*', 'dataModelExt')[0]?.getAttribute('relId');
    if (rid) drawing = se.layer.rels.get(rid)?.target;
    const dx = drawing ? se.pkg.xml(drawing) : null;
    const tree = kid(dx, 'spTree');
    if (dx && tree && drawing) {
      const layer: Layer = { path: drawing, root: dx, rels: se.pkg.rels(drawing), kind: 'diagram', tree };
      await drawTree(tree, { ...se, layer }, { a: 1, e: box.x * EMU, d: 1, f: box.y * EMU });
      return;
    }
  }
  // Gömülü nesnelerin (OLE: Excel tablosu, denklem…) önizleme resmi
  const pic = gd?.getElementsByTagNameNS('*', 'pic')[0];
  if (pic) {
    const p = pic.cloneNode(true) as X;
    const xf = at(p, 'spPr', 'xfrm');
    if (!xf) {
      // önizleme konumu çerçeveninkiyle aynıdır
      const sp = kid(p, 'spPr');
      if (sp) sp.insertBefore(kid(el, 'xfrm')!.cloneNode(true), sp.firstChild);
    }
    await drawPic(p, se, tf);
    return;
  }
  if (uri.includes('chart')) {
    const c = gd?.getElementsByTagNameNS('*', 'chart')[0];
    const rid = c?.getAttributeNS(R_NS, 'id') || c?.getAttribute('r:id');
    const path = rid ? se.layer.rels.get(rid)?.target : undefined;
    try {
      if (!path) throw new Error('chart');
      await drawChart(path, box, se);
    } catch {
      placeholderBox(se, box, 'Grafik', await se.fonts.get('regular'));
    }
  }
}

async function drawTree(tree: X, se: SlideEnv, tf: Tf) {
  for (const el of kids(tree)) {
    try {
      switch (el.localName) {
        case 'sp':
        case 'cxnSp':
          await drawSp(el, se, tf);
          break;
        case 'pic':
          await drawPic(el, se, tf);
          break;
        case 'grpSp':
          await drawGroup(el, se, tf);
          break;
        case 'graphicFrame':
          await drawFrame(el, se, tf);
          break;
        case 'AlternateContent': {
          const alt = kid(el, 'Fallback') ?? kid(el, 'Choice');
          if (alt) await drawTree(alt, se, tf);
          break;
        }
      }
    } catch (err) {
      console.warn('pptx: şekil çizilemedi', err);
    }
  }
}

// ------------------------------------------------------------------ slayt
function clrMapOf(master: Layer | null, ...over: (Layer | null)[]): Record<string, string> {
  const map: Record<string, string> = { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' };
  const base = kid(master?.root, 'clrMap');
  for (const a of Array.from(base?.attributes ?? [])) map[a.localName] = a.value;
  for (const l of over) {
    const o = at(l?.root, 'clrMapOvr', 'overrideClrMapping');
    for (const a of Array.from(o?.attributes ?? [])) map[a.localName] = a.value;
  }
  return map;
}

async function drawBackground(se: SlideEnv, layers: (Layer | null)[], W: number) {
  const box = { x: 0, y: 0, w: W, h: se.H };
  for (const L of layers) {
    const bg = at(L?.root, 'cSld', 'bg');
    if (!bg || !L) continue;
    const bgPr = kid(bg, 'bgPr');
    const fill = bgPr ? fillOf(bgPr, se.cx, L.rels) : refFill(kid(bg, 'bgRef'), se.cx.theme.bgFills, 1001, se.cx);
    if (!fill) continue;
    if (fill.kind === 'solid') se.page.drawRectangle({ x: 0, y: 0, width: W, height: se.H, color: col(fill.c), opacity: fill.c.a });
    else if (fill.kind === 'grad') paintGrad(se, box, fill);
    else if (fill.kind === 'img') {
      const img = await embedImage(se, fill.path);
      if (img) paintImage(se, box, img, null, fill.opacity);
    }
    return;
  }
}

export interface PptxResult {
  pdf: Uint8Array;
  slides: number;
  /** Gizli olduğu için atlanan slaytlar */
  hidden: number;
}

/** .pptx → PDF (her slayt bir sayfa) */
export async function pptxToPdf(bytes: ArrayBuffer, opts: { title?: string; onProgress?: (done: number, total: number) => void } = {}): Promise<PptxResult> {
  // Video, ses ve gömülü yazı tipleri açılmaz (bellek)
  const files = unzipSync(new Uint8Array(bytes), { filter: (f) => !/\.(mp4|m4v|mov|avi|wmv|mpe?g|mp3|wav|m4a|wma|ogg|webm|ttf|odttf|fntdata|bin)$/i.test(f.name) });
  const pkg = new Pkg(files);
  const presPath = relOfType(pkg.rels(''), '/officeDocument') ?? 'ppt/presentation.xml';
  const pres = pkg.xml(presPath);
  if (!pres) throw new Error('pptx');
  const sz = kid(pres, 'sldSz');
  const W = (num(sz, 'cx') ?? 12192000) / EMU;
  const H = (num(sz, 'cy') ?? 6858000) / EMU;
  const presRels = pkg.rels(presPath);
  const slidePaths = kids(kid(pres, 'sldIdLst'), 'sldId')
    .map((s) => presRels.get(s.getAttributeNS(R_NS, 'id') || s.getAttribute('r:id') || '')?.target)
    .filter((p): p is string => !!p);
  const defStyle = kid(pres, 'defaultTextStyle');
  const tsPath = relOfType(presRels, '/tableStyles');
  const tblStyles = tsPath ? pkg.xml(tsPath) : null;

  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  if (opts.title) doc.setTitle(opts.title);
  doc.setCreator('Tura Belge');
  doc.setProducer('Tura Belge');
  const fonts = new Fonts(doc, new URL('vendor/fonts/', document.baseURI).href);
  const images = new Map<string, Promise<PDFImage | null>>();
  let hidden = 0;
  let n = 0;
  for (let i = 0; i < slidePaths.length; i++) {
    const slide = mkLayer(pkg, slidePaths[i], 'slide');
    opts.onProgress?.(i, slidePaths.length);
    if (!slide) continue;
    if (slide.root.getAttribute('show') === '0') {
      hidden++;
      continue;
    }
    n++;
    const layout = mkLayer(pkg, relOfType(slide.rels, '/slideLayout'), 'layout');
    const master = mkLayer(pkg, layout ? relOfType(layout.rels, '/slideMaster') : undefined, 'master');
    const theme = readTheme(master ? pkg.xml(relOfType(master.rels, '/theme') ?? '') : null);
    const page = doc.addPage([W, H]);
    const se: SlideEnv = {
      page,
      H,
      doc,
      fonts,
      pkg,
      images,
      cx: { theme, map: clrMapOf(master, layout, slide), ph: null },
      layer: slide,
      layout,
      master,
      slideNum: i + 1,
      defStyle,
      tblStyles,
    };
    try {
      await drawBackground(se, [slide, layout, master], W);
      const showMaster = slide.root.getAttribute('showMasterSp') !== '0';
      if (showMaster && master?.tree && layout?.root.getAttribute('showMasterSp') !== '0') await drawTree(master.tree, { ...se, layer: master }, { a: 1, e: 0, d: 1, f: 0 });
      if (showMaster && layout?.tree) await drawTree(layout.tree, { ...se, layer: layout }, { a: 1, e: 0, d: 1, f: 0 });
      if (slide.tree) await drawTree(slide.tree, se, { a: 1, e: 0, d: 1, f: 0 });
    } catch (err) {
      console.warn('pptx: slayt çizilemedi', i + 1, err);
    }
  }
  opts.onProgress?.(slidePaths.length, slidePaths.length);
  if (!n) throw new Error('empty');
  return { pdf: await doc.save(), slides: n, hidden };
}
