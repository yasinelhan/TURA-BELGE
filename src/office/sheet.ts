// Tura Belge — Excel çalışma kitapları: açma/kaydetme (exceljs, MIT), CSV, sayı biçimleri,
// küçük bir formül hesaplayıcı (öğrencilerin en çok kullandığı işlevler) ve dışa aktarım.
// Hesaplanamayan formüllerin Excel'in kaydettiği sonucu korunur; dosya Excel'de açılınca
// her şey yeniden hesaplanır (fullCalcOnLoad).
// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Cell, CellValue, Workbook, Worksheet } from 'exceljs';
import { locale } from '../i18n';

type ExcelMod = typeof import('exceljs');
let modP: Promise<ExcelMod> | null = null;
/** exceljs büyük bir kitaplık; yalnızca tablo açılınca yüklenir */
export function excel(): Promise<ExcelMod> {
  modP ??= import('exceljs').then((m) => ((m as unknown as { default?: ExcelMod }).default ?? m) as ExcelMod);
  return modP;
}

export async function loadWorkbook(bytes: ArrayBuffer): Promise<Workbook> {
  const X = await excel();
  const wb = new X.Workbook();
  await wb.xlsx.load(bytes);
  if (!wb.worksheets.length) wb.addWorksheet('Sayfa1');
  return wb;
}

export async function saveWorkbook(wb: Workbook): Promise<ArrayBuffer> {
  // Excel açarken bütün formülleri yeniden hesaplasın
  wb.calcProperties = { ...(wb.calcProperties ?? {}), fullCalcOnLoad: true };
  const buf = (await wb.xlsx.writeBuffer()) as ArrayBuffer | Uint8Array;
  if (buf instanceof ArrayBuffer) return buf;
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
}

export async function newWorkbook(): Promise<Workbook> {
  const X = await excel();
  const wb = new X.Workbook();
  wb.addWorksheet('Sayfa1');
  return wb;
}

// ------------------------------------------------------------------ CSV
/** Ayırıcıyı (virgül, noktalı virgül, sekme) ilk satırlardan tahmin eder */
function guessDelimiter(text: string) {
  const head = text.split(/\r?\n/).slice(0, 5).join('\n');
  const count = (d: string) => head.split(d).length;
  return [';', '\t', ','].reduce((best, d) => (count(d) > count(best) ? d : best), ',');
}
export function parseCsv(text: string, delim = guessDelimiter(text)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"' && !cell) q = true;
    else if (ch === delim) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** CSV metnini çalışma kitabına çevirir (sayılar sayı olur) */
export async function csvToWorkbook(text: string, name: string): Promise<Workbook> {
  const X = await excel();
  const wb = new X.Workbook();
  const ws = wb.addWorksheet(name.slice(0, 31).replace(/[\\/?*[\]:]/g, ' ') || 'Sayfa1');
  const rows = parseCsv(text.replace(/^\uFEFF/, ''));
  rows.forEach((r, i) => {
    r.forEach((v, j) => {
      const p = parseInput(v);
      if (p.value !== null) {
        const c = ws.getCell(i + 1, j + 1);
        c.value = p.value;
        if (p.numFmt) c.numFmt = p.numFmt;
      }
    });
  });
  if (rows.length) ws.getRow(1).font = { bold: true };
  autoWidths(ws);
  return wb;
}

/** Sütun genişliklerini içeriğe göre ayarlar (yalnızca genişliği tanımlı olmayanlar) */
export function autoWidths(ws: Worksheet) {
  const n = Math.min(ws.columnCount, 200);
  for (let c = 1; c <= n; c++) {
    const col = ws.getColumn(c);
    if (col.width) continue;
    let w = 8;
    col.eachCell?.({ includeEmpty: false }, (cell) => {
      w = Math.max(w, Math.min(50, display(cell).length + 2));
    });
    col.width = w;
  }
}

export function sheetToCsv(ws: Worksheet, delim = ','): string {
  const out: string[] = [];
  const nC = ws.columnCount;
  for (let r = 1; r <= ws.rowCount; r++) {
    const row: string[] = [];
    for (let c = 1; c <= nC; c++) {
      const s = display(ws.getCell(r, c), true);
      row.push(/["\n\r]/.test(s) || s.includes(delim) ? `"${s.replace(/"/g, '""')}"` : s);
    }
    out.push(row.join(delim));
  }
  return out.join('\r\n');
}

// ------------------------------------------------------------------ değer ve biçim
const isErr = (v: unknown): v is { error: string } => !!v && typeof v === 'object' && 'error' in (v as object);
/** Excel tarih seri numarası ↔ tarih (1900 sistemi) */
const EPOCH = Date.UTC(1899, 11, 30);
export const dateToSerial = (d: Date) => (d.getTime() - EPOCH) / 86400000;
export const serialToDate = (n: number) => new Date(EPOCH + Math.round(n * 86400000));

/** Hücrenin ham (biçimlenmemiş) değeri: sayı, yazı, mantıksal, tarih ya da hata */
export function rawValue(v: CellValue): number | string | boolean | Date | { error: string } | null {
  if (v == null) return null;
  if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean' || v instanceof Date) return v;
  if (isErr(v)) return { error: String(v.error) };
  const o = v as unknown as Record<string, unknown>;
  if ('richText' in o) return (o.richText as { text: string }[]).map((t) => t.text).join('');
  if ('hyperlink' in o) return String((o as { text?: unknown }).text ?? o.hyperlink);
  if ('formula' in o || 'sharedFormula' in o) {
    const r = o.result as CellValue | undefined;
    return r === undefined ? null : rawValue(r);
  }
  return null;
}

const DATE_FMT = /(^|[^"\\])(d{1,4}|m{1,5}|y{2,4}|h{1,2}|s{1,2})(?![^"]*")/i;
const boolText = (b: boolean) => (locale().startsWith('tr') ? (b ? 'DOĞRU' : 'YANLIŞ') : b ? 'TRUE' : 'FALSE');

/** Sayıyı hücre biçimine (numFmt) göre yazar; yaygın biçimler desteklenir */
export function formatNumber(n: number, numFmt?: string): string {
  const loc = locale();
  const fmt = (numFmt ?? 'General').split(';')[n < 0 && numFmt?.includes(';') ? 1 : 0] ?? 'General';
  if (!fmt || /^general$/i.test(fmt) || fmt === '@') {
    return new Intl.NumberFormat(loc, { maximumFractionDigits: Math.abs(n) >= 1e15 ? 0 : 10, useGrouping: false }).format(n);
  }
  const plain = fmt.replace(/\[[^\]]*\]/g, '');
  if (DATE_FMT.test(plain.replace(/"[^"]*"/g, '')) && !/[#0]/.test(plain.replace(/"[^"]*"/g, ''))) {
    const d = serialToDate(n);
    const hasTime = /h|s/i.test(plain);
    const hasDate = /d|y/i.test(plain) || (/m/i.test(plain) && !hasTime);
    return [hasDate ? d.toLocaleDateString(loc, { timeZone: 'UTC' }) : '', hasTime ? d.toLocaleTimeString(loc, { timeZone: 'UTC', hour: '2-digit', minute: '2-digit' }) : ''].filter(Boolean).join(' ');
  }
  const m = /([#0,]*0?[#0,]*)(?:\.([0#]+))?(%?)/.exec(plain.replace(/"[^"]*"/g, (s) => ' '.repeat(s.length)));
  const pct = plain.includes('%');
  const decimals = (m?.[2] ?? '').replace(/#/g, '').length;
  const maxDec = (m?.[2] ?? '').length;
  const group = /#,##|0,0/.test(plain);
  const v = pct ? n * 100 : n;
  const body = new Intl.NumberFormat(loc, { minimumFractionDigits: decimals, maximumFractionDigits: Math.max(decimals, maxDec), useGrouping: group }).format(Math.abs(v));
  // Para birimi ve yazılar: biçimin sayı dışındaki kısımları
  const lit = (s: string) => s.replace(/"([^"]*)"/g, '$1').replace(/\\(.)/g, '$1').replace(/[_*]./g, '').replace(/[#0,.%?]/g, '').trim();
  const idx = plain.search(/[#0]/);
  const end = plain.length - [...plain].reverse().join('').search(/[#0%]/);
  const pre = idx > 0 ? lit(plain.slice(0, idx)) : '';
  const post = end < plain.length ? lit(plain.slice(end)) : '';
  const sign = n < 0 && !(numFmt?.includes(';')) ? '-' : '';
  return `${sign}${pre}${pre && !/[$€£₺]$/.test(pre) ? ' ' : ''}${body}${pct ? '%' : ''}${post ? (/^[$€£₺]/.test(post) || /^[A-Za-zÇĞİÖŞÜçğıöşü]/.test(post) ? ' ' : '') + post : ''}`;
}

/** Hücrede görünen yazı */
export function display(cell: Cell, plain = false): string {
  // Birleştirilmiş alanın yalnızca ana hücresi yazılır (exceljs diğerlerinde de aynı değeri döndürür)
  if (cell.isMerged && cell.master && cell.master.address !== cell.address) return '';
  const v = rawValue(cell.value);
  if (v == null) return '';
  if (typeof v === 'number') return plain ? String(v) : formatNumber(v, cell.numFmt);
  if (typeof v === 'boolean') return boolText(v);
  if (v instanceof Date) {
    const f = cell.numFmt ?? '';
    if (plain) return v.toISOString().slice(0, /h|s/i.test(f) ? 16 : 10).replace('T', ' ');
    return formatNumber(dateToSerial(v), f && DATE_FMT.test(f) ? f : 'dd.mm.yyyy');
  }
  if (isErr(v)) return v.error;
  return v;
}

/** Hücrenin düzenleme kutusunda görünen içeriği: formül (=…) ya da değer */
export function editText(cell: Cell): string {
  const f = cell.formula;
  if (f) return `=${f}`;
  const v = rawValue(cell.value);
  if (v == null) return '';
  if (typeof v === 'number') {
    if (cell.numFmt?.includes('%')) return `${new Intl.NumberFormat(locale(), { maximumFractionDigits: 10, useGrouping: false }).format(v * 100)}%`;
    return new Intl.NumberFormat(locale(), { maximumFractionDigits: 10, useGrouping: false }).format(v);
  }
  if (v instanceof Date) return display(cell);
  return display(cell);
}

/** Türkçe Excel işlev adları → dosyada saklanan İngilizce adlar */
const TR_FN: Record<string, string> = {
  TOPLA: 'SUM', ORTALAMA: 'AVERAGE', EĞER: 'IF', YUVARLA: 'ROUND', MİN: 'MIN', MAK: 'MAX', BAĞ_DEĞ_SAY: 'COUNT',
  BAĞ_DEĞ_DOLU_SAY: 'COUNTA', BOŞLUKSAY: 'COUNTBLANK', EĞERSAY: 'COUNTIF', ETOPLA: 'SUMIF', ORTALAMAEĞER: 'AVERAGEIF',
  ÇARPIM: 'PRODUCT', KAREKÖK: 'SQRT', MUTLAK: 'ABS', TAMSAYI: 'INT', ORTANCA: 'MEDIAN', VE: 'AND', YADA: 'OR',
  DEĞİL: 'NOT', EĞERHATA: 'IFERROR', BİRLEŞTİR: 'CONCATENATE', UZUNLUK: 'LEN', BÜYÜKHARF: 'UPPER', KÜÇÜKHARF: 'LOWER',
  KIRP: 'TRIM', SOLDAN: 'LEFT', SAĞDAN: 'RIGHT', PARÇAAL: 'MID', YUKARIYUVARLA: 'ROUNDUP', AŞAĞIYUVARLA: 'ROUNDDOWN',
  KUVVET: 'POWER', STDSAPMA: 'STDEV', 'STDSAPMA.S': 'STDEV.S', VAR: 'VAR', DÜŞEYARA: 'VLOOKUP', YATAYARA: 'HLOOKUP',
  KAÇINCI: 'MATCH', İNDİS: 'INDEX', BUGÜN: 'TODAY', ŞİMDİ: 'NOW', METNEÇEVİR: 'TEXT', SAYIYAÇEVİR: 'VALUE', NSAT: 'TRUNC',
  İŞARET: 'SIGN', ÇOKETOPLA: 'SUMIFS', ÇOKEĞERSAY: 'COUNTIFS', BÜYÜK: 'LARGE', KÜÇÜK: 'SMALL', RANK: 'RANK',
};
/**
 * Yazılan formülü Excel'in dosyada beklediği biçime çevirir: Türkçe işlev adları İngilizceye,
 * Türkçe yazımdaki ";" ayırıcı "," olur ve ondalık virgül noktaya döner.
 */
export function localizeFormula(f: string): string {
  const parts = f.split(/("(?:[^"]|"")*")/);
  const semi = parts.some((p, i) => i % 2 === 0 && p.includes(';'));
  const noFn = !/\(/.test(f);
  return parts
    .map((p, i) => {
      if (i % 2) return p; // yazı sabiti
      let q = p.replace(/([A-Za-zÇĞİÖŞÜçğıöşü_.]+)\s*\(/g, (m, n: string) => {
        const en = TR_FN[n.toLocaleUpperCase('tr-TR')];
        return en ? `${en}(` : m;
      });
      if (semi || noFn) q = q.replace(/(\d),(\d)/g, '$1.$2');
      if (semi) q = q.replace(/;/g, ',');
      return q;
    })
    .join('');
}

/** Yazılan içeriği hücre değerine çevirir */
export function parseInput(s: string): { value: CellValue; numFmt?: string; formula?: string } {
  const t = s.trim();
  if (!t) return { value: null };
  if (t.startsWith('=') && t.length > 1) return { value: null, formula: localizeFormula(t.slice(1)) };
  const num = /^[-+]?(\d{1,3}(\.\d{3})+|\d+)(,\d+)?$/.test(t)
    ? Number(t.replace(/\./g, '').replace(',', '.')) // 1.234,5 (Türkçe)
    : /^[-+]?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/.test(t) && /,\d{3}/.test(t)
      ? Number(t.replace(/,/g, '')) // 1,234.5
      : /^[-+]?\d*[.,]?\d+(e[-+]?\d+)?$/i.test(t)
        ? Number(t.replace(',', '.'))
        : NaN;
  if (Number.isFinite(num)) return { value: num };
  const pct = /^([-+]?\d*[.,]?\d+)\s*%$/.exec(t);
  if (pct) return { value: Number(pct[1].replace(',', '.')) / 100, numFmt: pct[1].includes(',') || pct[1].includes('.') ? '0.00%' : '0%' };
  const d = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(t);
  if (d) {
    const dt = new Date(Date.UTC(Number(d[3]), Number(d[2]) - 1, Number(d[1])));
    if (!Number.isNaN(dt.getTime()) && Number(d[2]) <= 12) return { value: dt, numFmt: 'dd.mm.yyyy' };
  }
  if (/^(true|doğru)$/i.test(t)) return { value: true };
  if (/^(false|yanlış)$/i.test(t)) return { value: false };
  return { value: s };
}

// ------------------------------------------------------------------ adresler
export const colName = (c: number) => {
  let s = '';
  while (c > 0) {
    const m = (c - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    c = Math.floor((c - 1) / 26);
  }
  return s;
};
export const colNum = (s: string) => [...s.toUpperCase()].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0);

// ------------------------------------------------------------------ formül hesaplayıcı
class FErr {
  code: string;
  constructor(code: string) {
    this.code = code;
  }
}
class Unsupported extends Error {}
type V = number | string | boolean | null | FErr;
type Arg = V | V[];

type Tok = { t: 'num' | 'str' | 'ref' | 'fn' | 'op' | 'lp' | 'rp' | 'sep' | 'bool' | 'err'; v: string };
function tokenize(f: string): Tok[] {
  const out: Tok[] = [];
  const re =
    /\s+|("(?:[^"]|"")*")|(#[A-Z0-9/!?]+[!?]?)|((?:'(?:[^']|'')+'|[A-Za-z0-9_.\u00C0-\u024F]+)!)?(\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?)(?![\w(])|((?:'(?:[^']|'')+'|[A-Za-z0-9_.\u00C0-\u024F]+)!)?(\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?\d+:\$?\d+)(?![\w(])|(\d+(?:\.\d+)?(?:[eE][-+]?\d+)?|\.\d+)|(TRUE|FALSE)(?![\w(])|([A-Za-z_][A-Za-z0-9_.]*)\s*\(|(<>|<=|>=|[-+*/^&=<>%])|(\()|(\))|([,;])/gy;
  let m: RegExpExecArray | null;
  let i = 0;
  while (i < f.length) {
    re.lastIndex = i;
    m = re.exec(f);
    if (!m) throw new Unsupported(f);
    i = re.lastIndex;
    if (m[1]) out.push({ t: 'str', v: m[1].slice(1, -1).replace(/""/g, '"') });
    else if (m[2]) out.push({ t: 'err', v: m[2] });
    else if (m[4]) out.push({ t: 'ref', v: (m[3] ?? '') + m[4] });
    else if (m[6]) out.push({ t: 'ref', v: (m[5] ?? '') + m[6] });
    else if (m[7]) out.push({ t: 'num', v: m[7] });
    else if (m[8]) out.push({ t: 'bool', v: m[8] });
    else if (m[9]) out.push({ t: 'fn', v: m[9].toUpperCase().replace(/^_XLFN\./, '') });
    else if (m[10]) out.push({ t: 'op', v: m[10] });
    else if (m[11]) out.push({ t: 'lp', v: '(' });
    else if (m[12]) out.push({ t: 'rp', v: ')' });
    else if (m[13]) out.push({ t: 'sep', v: ',' });
  }
  return out;
}

const toNum = (v: V): number => {
  if (v instanceof FErr) throw v;
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v == null || v === '') return 0;
  const n = Number(String(v).replace(',', '.'));
  if (Number.isFinite(n)) return n;
  throw new FErr('#VALUE!');
};
const toStr = (v: V): string => {
  if (v instanceof FErr) throw v;
  if (v == null) return '';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return typeof v === 'number' ? String(Math.round(v * 1e10) / 1e10) : v;
};
const toBool = (v: V): boolean => {
  if (v instanceof FErr) throw v;
  if (typeof v === 'string') {
    if (/^true$/i.test(v)) return true;
    if (/^false$/i.test(v)) return false;
    throw new FErr('#VALUE!');
  }
  return !!toNum(v);
};
const flat = (args: Arg[]) => args.flatMap((a) => (Array.isArray(a) ? a : [a]));
/** Aralıktaki sayılar (yazı ve boşluklar atlanır); doğrudan verilen değerler sayıya çevrilir */
const nums = (args: Arg[]) => {
  const out: number[] = [];
  for (const a of args) {
    if (Array.isArray(a)) {
      for (const v of a) {
        if (v instanceof FErr) throw v;
        if (typeof v === 'number') out.push(v);
      }
    } else if (a !== null) out.push(toNum(a));
  }
  return out;
};
function criteria(c: V): (v: V) => boolean {
  const s = c instanceof FErr ? '' : String(c ?? '');
  const m = /^(<>|<=|>=|=|<|>)?(.*)$/.exec(s)!;
  const op = m[1] ?? '=';
  const rhs = m[2];
  const rn = Number(rhs.replace(',', '.'));
  const numeric = rhs !== '' && Number.isFinite(rn);
  const rx = !numeric && /[*?]/.test(rhs) ? new RegExp(`^${rhs.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i') : null;
  return (v) => {
    if (v instanceof FErr) return false;
    if (numeric) {
      if (typeof v !== 'number') return op === '<>';
      return op === '=' ? v === rn : op === '<>' ? v !== rn : op === '<' ? v < rn : op === '>' ? v > rn : op === '<=' ? v <= rn : v >= rn;
    }
    const vs = v == null ? '' : String(v);
    const eq = rx ? rx.test(vs) : vs.toLocaleLowerCase() === rhs.toLocaleLowerCase();
    return op === '<>' ? !eq : op === '=' ? eq : false;
  };
}
const round = (n: number, d: number, mode: 'r' | 'u' | 'd') => {
  const k = Math.pow(10, d);
  const x = Math.abs(n) * k;
  const r = mode === 'r' ? Math.round(x + 1e-9) : mode === 'u' ? Math.ceil(x - 1e-9) : Math.floor(x + 1e-9);
  return (Math.sign(n) * r) / k;
};

const FUNCS: Record<string, (a: Arg[]) => V> = {
  SUM: (a) => nums(a).reduce((s, x) => s + x, 0),
  TOPLA: (a) => FUNCS.SUM(a),
  AVERAGE: (a) => {
    const n = nums(a);
    if (!n.length) return new FErr('#DIV/0!');
    return n.reduce((s, x) => s + x, 0) / n.length;
  },
  ORTALAMA: (a) => FUNCS.AVERAGE(a),
  MIN: (a) => {
    const n = nums(a);
    return n.length ? Math.min(...n) : 0;
  },
  MAX: (a) => {
    const n = nums(a);
    return n.length ? Math.max(...n) : 0;
  },
  COUNT: (a) => flat(a).filter((v) => typeof v === 'number').length,
  COUNTA: (a) => flat(a).filter((v) => v !== null && v !== '').length,
  COUNTBLANK: (a) => flat(a).filter((v) => v === null || v === '').length,
  PRODUCT: (a) => nums(a).reduce((s, x) => s * x, 1),
  MEDIAN: (a) => {
    const n = nums(a).sort((x, y) => x - y);
    if (!n.length) return new FErr('#NUM!');
    const h = Math.floor(n.length / 2);
    return n.length % 2 ? n[h] : (n[h - 1] + n[h]) / 2;
  },
  'STDEV.S': (a) => {
    const n = nums(a);
    if (n.length < 2) return new FErr('#DIV/0!');
    const m = n.reduce((s, x) => s + x, 0) / n.length;
    return Math.sqrt(n.reduce((s, x) => s + (x - m) ** 2, 0) / (n.length - 1));
  },
  STDEV: (a) => FUNCS['STDEV.S'](a),
  'VAR.S': (a) => {
    const v = FUNCS['STDEV.S'](a);
    return typeof v === 'number' ? v * v : v;
  },
  VAR: (a) => FUNCS['VAR.S'](a),
  ROUND: (a) => round(toNum(a[0] as V), toNum((a[1] as V) ?? 0), 'r'),
  ROUNDUP: (a) => round(toNum(a[0] as V), toNum((a[1] as V) ?? 0), 'u'),
  ROUNDDOWN: (a) => round(toNum(a[0] as V), toNum((a[1] as V) ?? 0), 'd'),
  YUVARLA: (a) => FUNCS.ROUND(a),
  INT: (a) => Math.floor(toNum(a[0] as V)),
  TRUNC: (a) => round(toNum(a[0] as V), toNum((a[1] as V) ?? 0), 'd'),
  ABS: (a) => Math.abs(toNum(a[0] as V)),
  SIGN: (a) => Math.sign(toNum(a[0] as V)),
  SQRT: (a) => {
    const n = toNum(a[0] as V);
    return n < 0 ? new FErr('#NUM!') : Math.sqrt(n);
  },
  POWER: (a) => Math.pow(toNum(a[0] as V), toNum(a[1] as V)),
  MOD: (a) => {
    const d = toNum(a[1] as V);
    if (!d) return new FErr('#DIV/0!');
    const n = toNum(a[0] as V);
    return n - d * Math.floor(n / d);
  },
  PI: () => Math.PI,
  IF: (a) => (toBool(a[0] as V) ? ((a[1] as V) ?? true) : ((a[2] as V) ?? false)),
  EĞER: (a) => FUNCS.IF(a),
  IFERROR: (a) => (a[0] instanceof FErr ? (a[1] as V) : (a[0] as V)),
  AND: (a) => flat(a).every((v) => toBool(v)),
  OR: (a) => flat(a).some((v) => toBool(v)),
  NOT: (a) => !toBool(a[0] as V),
  CONCATENATE: (a) => flat(a).map(toStr).join(''),
  CONCAT: (a) => flat(a).map(toStr).join(''),
  LEN: (a) => toStr(a[0] as V).length,
  UPPER: (a) => toStr(a[0] as V).toLocaleUpperCase(locale()),
  LOWER: (a) => toStr(a[0] as V).toLocaleLowerCase(locale()),
  TRIM: (a) => toStr(a[0] as V).trim().replace(/\s+/g, ' '),
  LEFT: (a) => toStr(a[0] as V).slice(0, a.length > 1 ? toNum(a[1] as V) : 1),
  RIGHT: (a) => {
    const s = toStr(a[0] as V);
    const n = a.length > 1 ? toNum(a[1] as V) : 1;
    return n ? s.slice(-n) : '';
  },
  MID: (a) => toStr(a[0] as V).substr(toNum(a[1] as V) - 1, toNum(a[2] as V)),
  COUNTIF: (a) => (Array.isArray(a[0]) ? a[0] : [a[0]]).filter(criteria(a[1] as V)).length,
  SUMIF: (a) => {
    const rng = Array.isArray(a[0]) ? a[0] : [a[0]];
    const sum = a[2] === undefined ? rng : Array.isArray(a[2]) ? a[2] : [a[2]];
    const ok = criteria(a[1] as V);
    return rng.reduce<number>((s, v, i) => (ok(v) && typeof sum[i] === 'number' ? s + (sum[i] as number) : s), 0);
  },
  AVERAGEIF: (a) => {
    const rng = Array.isArray(a[0]) ? a[0] : [a[0]];
    const sum = a[2] === undefined ? rng : Array.isArray(a[2]) ? a[2] : [a[2]];
    const ok = criteria(a[1] as V);
    const hit = rng.map((v, i) => (ok(v) && typeof sum[i] === 'number' ? (sum[i] as number) : null)).filter((x): x is number => x !== null);
    return hit.length ? hit.reduce((s, x) => s + x, 0) / hit.length : new FErr('#DIV/0!');
  },
};

interface Ref {
  sheet: Worksheet;
  r1: number;
  c1: number;
  r2: number;
  c2: number;
}

/** Çalışma kitabındaki formülleri hesaplar; hesaplanamayanların eski sonucu kalır */
export class Calc {
  private wb: Workbook;
  private memo = new Map<string, V>();
  private busy = new Set<string>();
  constructor(wb: Workbook) {
    this.wb = wb;
  }

  private sheetBy(name: string | undefined, cur: Worksheet): Worksheet {
    if (!name) return cur;
    const n = name.replace(/^'|'$/g, '').replace(/''/g, "'");
    const ws = this.wb.worksheets.find((w) => w.name.toLocaleLowerCase() === n.toLocaleLowerCase());
    if (!ws) throw new FErr('#REF!');
    return ws;
  }
  private parseRef(s: string, cur: Worksheet): Ref {
    const bang = s.lastIndexOf('!');
    const sheet = this.sheetBy(bang >= 0 ? s.slice(0, bang) : undefined, cur);
    const body = (bang >= 0 ? s.slice(bang + 1) : s).replace(/\$/g, '');
    const [a, b = a] = body.split(':');
    const pa = /^([A-Za-z]*)(\d*)$/.exec(a)!;
    const pb = /^([A-Za-z]*)(\d*)$/.exec(b)!;
    const maxR = Math.max(sheet.rowCount, 1);
    const maxC = Math.max(sheet.columnCount, 1);
    const c1 = pa[1] ? colNum(pa[1]) : 1;
    const c2 = pb[1] ? colNum(pb[1]) : maxC;
    const r1 = pa[2] ? Number(pa[2]) : 1;
    const r2 = pb[2] ? Number(pb[2]) : maxR;
    return { sheet, r1: Math.min(r1, r2), c1: Math.min(c1, c2), r2: Math.min(Math.max(r1, r2), Math.max(maxR, r1)), c2: Math.min(Math.max(c1, c2), Math.max(maxC, c1)) };
  }

  /** Hücrenin değeri (formülse hesaplanır) */
  value(ws: Worksheet, r: number, c: number): V {
    const cell = ws.findCell(r, c);
    if (!cell) return null;
    const f = cell.formula;
    if (f) {
      const key = `${ws.id}:${r}:${c}`;
      if (this.memo.has(key)) return this.memo.get(key)!;
      if (this.busy.has(key)) return new FErr('#REF!'); // döngüsel başvuru
      this.busy.add(key);
      let out: V;
      try {
        out = this.evalFormula(f, ws);
      } catch (e) {
        if (e instanceof FErr) out = e;
        else {
          // desteklenmeyen işlev: Excel'in kaydettiği sonuç
          const r0 = rawValue(cell.value);
          out = r0 instanceof Date ? dateToSerial(r0) : r0 && typeof r0 === 'object' ? new FErr(r0.error) : r0;
          this.unsupported.add(key);
        }
      }
      this.busy.delete(key);
      this.memo.set(key, out);
      return out;
    }
    const v = rawValue(cell.value);
    if (v instanceof Date) return dateToSerial(v);
    if (v && typeof v === 'object') return new FErr(v.error);
    return v;
  }
  /** Hesaplanamayan formüller (anahtar: sayfa:satır:sütun) */
  unsupported = new Set<string>();

  evalFormula(f: string, ws: Worksheet): V {
    const toks = tokenize(f);
    let i = 0;
    const peek = () => toks[i];
    const next = () => toks[i++];
    const range = (s: string): V[] => {
      const r = this.parseRef(s, ws);
      if ((r.r2 - r.r1 + 1) * (r.c2 - r.c1 + 1) > 200000) throw new Unsupported('range');
      const out: V[] = [];
      for (let rr = r.r1; rr <= r.r2; rr++) for (let cc = r.c1; cc <= r.c2; cc++) out.push(this.value(r.sheet, rr, cc));
      return out;
    };
    const scalar = (a: Arg): V => (Array.isArray(a) ? (a[0] ?? null) : a);
    const cmp = (op: string, a: V, b: V): boolean => {
      if (a instanceof FErr) throw a;
      if (b instanceof FErr) throw b;
      let x: number | string = typeof a === 'number' ? a : typeof a === 'boolean' ? (a ? 1 : 0) : (a ?? '').toString().toLocaleLowerCase();
      let y: number | string = typeof b === 'number' ? b : typeof b === 'boolean' ? (b ? 1 : 0) : (b ?? '').toString().toLocaleLowerCase();
      if (a === null && typeof y === 'number') x = 0;
      if (b === null && typeof x === 'number') y = 0;
      if (typeof x !== typeof y) return op === '<>' ? true : op === '=' ? false : typeof x === 'number' ? op.includes('<') : op.includes('>');
      return op === '=' ? x === y : op === '<>' ? x !== y : op === '<' ? x < y : op === '>' ? x > y : op === '<=' ? x <= y : x >= y;
    };
    // öncelik: karşılaştırma < & < +- < */ < ^ < tekli - < %
    const expr = (): Arg => {
      let a = concat();
      while (peek()?.t === 'op' && ['=', '<>', '<', '>', '<=', '>='].includes(peek().v)) {
        const op = next().v;
        const b = concat();
        a = cmp(op, scalar(a), scalar(b));
      }
      return a;
    };
    const concat = (): Arg => {
      let a = add();
      while (peek()?.t === 'op' && peek().v === '&') {
        next();
        a = toStr(scalar(a)) + toStr(scalar(add()));
      }
      return a;
    };
    const add = (): Arg => {
      let a = mul();
      while (peek()?.t === 'op' && (peek().v === '+' || peek().v === '-')) {
        const op = next().v;
        const b = mul();
        a = op === '+' ? toNum(scalar(a)) + toNum(scalar(b)) : toNum(scalar(a)) - toNum(scalar(b));
      }
      return a;
    };
    const mul = (): Arg => {
      let a = pow();
      while (peek()?.t === 'op' && (peek().v === '*' || peek().v === '/')) {
        const op = next().v;
        const b = pow();
        if (op === '*') a = toNum(scalar(a)) * toNum(scalar(b));
        else {
          const d = toNum(scalar(b));
          if (!d) throw new FErr('#DIV/0!');
          a = toNum(scalar(a)) / d;
        }
      }
      return a;
    };
    const pow = (): Arg => {
      let a = unary();
      while (peek()?.t === 'op' && peek().v === '^') {
        next();
        a = Math.pow(toNum(scalar(a)), toNum(scalar(unary())));
      }
      return a;
    };
    const unary = (): Arg => {
      if (peek()?.t === 'op' && (peek().v === '-' || peek().v === '+')) {
        const op = next().v;
        const v = unary();
        return op === '-' ? -toNum(scalar(v)) : toNum(scalar(v));
      }
      let v = primary();
      while (peek()?.t === 'op' && peek().v === '%') {
        next();
        v = toNum(scalar(v)) / 100;
      }
      return v;
    };
    const primary = (): Arg => {
      const t = next();
      if (!t) throw new FErr('#VALUE!');
      switch (t.t) {
        case 'num':
          return Number(t.v);
        case 'str':
          return t.v;
        case 'bool':
          return t.v === 'TRUE';
        case 'err':
          throw new FErr(t.v);
        case 'ref': {
          const vals = range(t.v);
          return t.v.includes(':') ? vals : (vals[0] ?? null);
        }
        case 'lp': {
          const v = expr();
          if (next()?.t !== 'rp') throw new Unsupported(f);
          return v;
        }
        case 'fn': {
          const fn = FUNCS[t.v];
          if (!fn) throw new Unsupported(t.v);
          const args: Arg[] = [];
          if (peek()?.t === 'rp') next();
          else {
            for (;;) {
              if (peek()?.t === 'sep' || peek()?.t === 'rp') args.push(null);
              else {
                // IFERROR: hatayı değer olarak alır
                try {
                  args.push(expr());
                } catch (e) {
                  if (e instanceof FErr && (t.v === 'IFERROR' || t.v === 'IF')) {
                    args.push(e);
                    // ifadenin kalanını atla
                    let depth = 0;
                    while (i < toks.length && !(depth === 0 && (toks[i].t === 'sep' || toks[i].t === 'rp'))) {
                      if (toks[i].t === 'lp' || toks[i].t === 'fn') depth++;
                      if (toks[i].t === 'rp') depth--;
                      i++;
                    }
                  } else throw e;
                }
              }
              const s = next();
              if (s?.t === 'rp') break;
              if (s?.t !== 'sep') throw new Unsupported(f);
            }
          }
          if (t.v === 'IF' && args[0] instanceof FErr) throw args[0];
          const out = fn(args);
          if (out instanceof FErr) throw out;
          return out;
        }
        default:
          throw new Unsupported(f);
      }
    };
    const v = expr();
    if (i < toks.length) throw new Unsupported(f);
    const s = scalar(v);
    if (s instanceof FErr) throw s;
    return s;
  }

  /** Bütün formülleri hesaplayıp sonuçlarını hücrelere yazar */
  recalcAll() {
    this.memo.clear();
    this.unsupported.clear();
    for (const ws of this.wb.worksheets) {
      ws.eachRow({ includeEmpty: false }, (row) => {
        row.eachCell({ includeEmpty: false }, (cell) => {
          if (!cell.formula) return;
          const key = `${ws.id}:${Number(cell.row)}:${Number(cell.col)}`;
          const v = this.value(ws, Number(cell.row), Number(cell.col));
          if (this.unsupported.has(key)) return;
          const result = v instanceof FErr ? { error: v.code } : v === null ? undefined : v;
          const old = cell.value as unknown as Record<string, unknown>;
          cell.value = { ...old, result } as CellValue;
        });
      });
    }
  }
}

// ------------------------------------------------------------------ başvuru kaydırma (satır/sütun ekleme ve silme)
const REF_RE = /("(?:[^"]|"")*")|((?:'(?:[^']|'')+'|[A-Za-z0-9_.\u00C0-\u024F]+)!)?(\$?)([A-Za-z]{1,3})(\$?)(\d+)(?![\w(])/g;
/**
 * Formüldeki başvuruları kaydırır. axis: 'r' satır, 'c' sütun; at: eklenen/silinen konum (1'den);
 * delta: +1 ekleme, -1 silme. Silinen tek hücreye başvuru #REF! olur; aralık uçları daralır.
 */
export function shiftFormula(f: string, own: string, target: string, axis: 'r' | 'c', at: number, delta: 1 | -1): string {
  return f.replace(REF_RE, (m, str: string | undefined, pre: string | undefined, d1: string, col: string, d2: string, row: string, off: number, all: string) => {
    if (str) return m;
    const pre0 = pre;
    // Aralığın sonu (A1:B5'teki B5) başının sayfa önekini paylaşır
    if (!pre && all[off - 1] === ':') pre = /((?:'(?:[^']|'')+'|[A-Za-z0-9_.\u00C0-\u024F]+)!)?\$?[A-Za-z]{1,3}\$?\d+$/.exec(all.slice(0, off - 1))?.[1];
    const sheet = pre ? pre.slice(0, -1).replace(/^'|'$/g, '').replace(/''/g, "'") : own;
    if (sheet.toLocaleLowerCase() !== target.toLocaleLowerCase()) return m;
    let r = Number(row);
    let c = colNum(col);
    const v = axis === 'r' ? r : c;
    const before = all[off - 1] === ':';
    const after = all[off + m.length] === ':';
    let nv = v;
    if (delta > 0) nv = v >= at ? v + 1 : v;
    else if (v > at) nv = v - 1;
    else if (v === at) {
      if (after) nv = at; // aralığın başı: sonraki satır yukarı kayar
      else if (before) nv = at - 1; // aralığın sonu
      else return '#REF!';
      if (nv < 1) return '#REF!';
    }
    if (axis === 'r') r = nv;
    else c = nv;
    return `${pre0 ?? ''}${d1}${colName(c)}${d2}${r}`;
  });
}

/**
 * Satır/sütun ekleyip siler; birleştirilmiş hücreler de kaydırılır (exceljs bunları güncellemiyor).
 * delta +1: at konumuna boş satır/sütun eklenir; -1: at konumu silinir.
 */
export function spliceSheet(wb: Workbook, ws: Worksheet, axis: 'r' | 'c', at: number, delta: 1 | -1) {
  unshareFormulas(wb);
  const raw = (ws as unknown as { _merges?: Record<string, { model?: { top: number; left: number; bottom: number; right: number } }> })._merges ?? {};
  const merges = Object.values(raw)
    .map((m) => m.model)
    .filter((m): m is { top: number; left: number; bottom: number; right: number } => !!m)
    .map((m) => ({ ...m }));
  for (const m of merges) ws.unMergeCells(m.top, m.left, m.bottom, m.right);
  if (axis === 'r') {
    if (delta > 0) ws.spliceRows(at, 0, []);
    else ws.spliceRows(at, 1);
  } else if (delta > 0) ws.spliceColumns(at, 0, []);
  else ws.spliceColumns(at, 1);
  const mv = (v: number, end: boolean) => (delta > 0 ? (v >= at ? v + 1 : v) : v > at ? v - 1 : v === at && end ? v - 1 : v);
  for (const m of merges) {
    const n = axis === 'r' ? { ...m, top: mv(m.top, false), bottom: mv(m.bottom, true) } : { ...m, left: mv(m.left, false), right: mv(m.right, true) };
    if (n.bottom < n.top || n.right < n.left || (n.bottom === n.top && n.right === n.left)) continue;
    try {
      ws.mergeCells(n.top, n.left, n.bottom, n.right);
    } catch {
      /* çakışan birleştirme: atlanır */
    }
  }
  shiftAll(wb, ws, axis, at, delta);
}

/** Paylaşılan formülleri düz formüle çevirir (satır/sütun kaydırmadan önce) */
export function unshareFormulas(wb: Workbook) {
  for (const ws of wb.worksheets)
    ws.eachRow({ includeEmpty: false }, (row) =>
      row.eachCell({ includeEmpty: false }, (cell) => {
        const v = cell.value as unknown as Record<string, unknown> | null;
        if (v && typeof v === 'object' && ('sharedFormula' in v || 'shareType' in v)) {
          const f = cell.formula;
          if (f) cell.value = { formula: f, result: v.result } as CellValue;
        }
      }),
    );
}

export function shiftAll(wb: Workbook, target: Worksheet, axis: 'r' | 'c', at: number, delta: 1 | -1) {
  for (const ws of wb.worksheets)
    ws.eachRow({ includeEmpty: false }, (row) =>
      row.eachCell({ includeEmpty: false }, (cell) => {
        const f = cell.formula;
        if (!f) return;
        const nf = shiftFormula(f, ws.name, target.name, axis, at, delta);
        if (nf !== f) cell.value = { ...(cell.value as unknown as Record<string, unknown>), formula: nf } as CellValue;
      }),
    );
}

// ------------------------------------------------------------------ dışa aktarım
/** Kullanılan alan (boş kenar satır/sütunlar hariç) */
export function usedRange(ws: Worksheet) {
  let rMax = 0;
  let cMax = 0;
  ws.eachRow({ includeEmpty: false }, (row, r) =>
    row.eachCell({ includeEmpty: false }, (cell, c) => {
      if (display(cell) !== '') {
        rMax = Math.max(rMax, r);
        cMax = Math.max(cMax, c);
      }
    }),
  );
  return { rows: rMax, cols: cMax };
}

/** Yapay zekâ asistanı için: her sayfa sekmelerle ayrılmış düz metin */
export async function workbookText(bytes: ArrayBuffer, maxRows = 1500): Promise<{ title: string; text: string }[]> {
  const wb = await loadWorkbook(bytes);
  return wb.worksheets
    .filter((ws) => ws.state === 'visible' || !ws.state)
    .map((ws) => {
      const { rows, cols } = usedRange(ws);
      const lines: string[] = [];
      for (let r = 1; r <= Math.min(rows, maxRows); r++) {
        const vals: string[] = [];
        for (let c = 1; c <= cols; c++) vals.push(display(ws.getCell(r, c)).replace(/\s+/g, ' '));
        if (vals.some(Boolean)) lines.push(vals.join('\t'));
      }
      return { title: ws.name, text: lines.join('\n') };
    })
    .filter((s) => s.text.trim());
}

const hex6 = (argb?: string) => (argb && /^[0-9a-f]{8}$/i.test(argb) ? `#${argb.slice(2)}` : argb && /^[0-9a-f]{6}$/i.test(argb) ? `#${argb}` : undefined);

/** Bir sayfayı PDF tablosu olarak yazar (geniş tablolarda yatay sayfa) */
export async function sheetToPdf(ws: Worksheet, title: string): Promise<ArrayBuffer> {
  const { getPdfMake } = await import('../convert/mdToPdf');
  const pm = await getPdfMake();
  const { rows, cols } = usedRange(ws);
  const nC = Math.max(1, Math.min(cols, 60));
  const widths = Array.from({ length: nC }, (_, i) => Math.max(24, (ws.getColumn(i + 1).width ?? 9) * 5.6));
  const total = widths.reduce((a, b) => a + b, 0);
  const landscape = total > 483;
  const avail = landscape ? 770 : 483;
  // Dar tablolar sayfaya biraz büyütülerek, genişler küçültülerek sığdırılır
  const k = Math.min(1.35, avail / total);
  const fontSize = Math.max(6, Math.min(11, 9.5 * Math.sqrt(k)));
  const body: unknown[][] = [];
  for (let r = 1; r <= Math.max(1, rows); r++) {
    const row: unknown[] = [];
    for (let c = 1; c <= nC; c++) {
      const cell = ws.getCell(r, c);
      const v = rawValue(cell.value);
      const fl = cell.fill as { type?: string; pattern?: string; fgColor?: { argb?: string } } | undefined;
      const fill = fl?.type === 'pattern' && fl.pattern && fl.pattern !== 'none' ? fl.fgColor?.argb : undefined;
      row.push({
        text: display(cell),
        bold: !!cell.font?.bold,
        italics: !!cell.font?.italic,
        color: hex6(cell.font?.color?.argb),
        fillColor: hex6(fill),
        alignment: cell.alignment?.horizontal === 'center' ? 'center' : cell.alignment?.horizontal === 'right' || (typeof v === 'number' && !cell.alignment?.horizontal) ? 'right' : 'left',
      });
    }
    body.push(row);
  }
  const doc = {
    pageSize: 'A4',
    pageOrientation: landscape ? 'landscape' : 'portrait',
    pageMargins: [36, 40, 36, 44],
    info: { title, creator: 'Tura Belge', producer: 'Tura Belge' },
    defaultStyle: { font: 'Noto', fontSize, color: '#1d2340' },
    content: [
      { text: `${title} · ${ws.name}`, fontSize: 12, bold: true, color: '#14205a', margin: [0, 0, 0, 8] },
      {
        table: { headerRows: rows > 1 ? 1 : 0, widths: widths.map((w) => w * k), body },
        layout: { hLineColor: () => '#d7dbe6', vLineColor: () => '#d7dbe6', hLineWidth: () => 0.5, vLineWidth: () => 0.5, paddingLeft: () => 3, paddingRight: () => 3, paddingTop: () => 2, paddingBottom: () => 2 },
      },
    ],
    footer: (page: number, pages: number) => (pages > 1 ? { text: `${page} / ${pages}`, alignment: 'center', fontSize: 8, color: '#9aa0b4', margin: [0, 16, 0, 0] } : null),
  };
  const buf: Uint8Array = await pm.createPdf(doc).getBuffer();
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
}
