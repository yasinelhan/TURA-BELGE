// Tura Belge — Excel tablosu görüntüleyici ve düzenleyici: sayfa sekmeleri, hücre düzenleme,
// formül çubuğu, temel formüllerin hesaplanması, satır/sütun ekleme-silme, geri alma, yapıştırma;
// Excel, CSV ve PDF olarak kaydetme; "Not al · İmzala" için PDF kopyası.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { SplitButton } from '../components/SplitButton';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CellValue, Workbook, Worksheet } from 'exceljs';
import type { ViewerDoc } from '../lib/viewerConfig';
import { downloadFile, safeFileName } from '../lib/download';
import { BrandMark } from '../components/Brand';
import { __ } from '../i18n';
import { getMeta } from '../lib/storage';
import { Calc, colName, display, editText, loadWorkbook, parseCsv, parseInput, rawValue, saveWorkbook, sheetToCsv, sheetToPdf, spliceSheet } from './sheet';

type SaveState = 'clean' | 'dirty' | 'saving' | 'saved' | 'error' | 'off';

interface Props {
  doc: ViewerDoc;
  storageOk: boolean;
  onPersist: (doc: ViewerDoc, bytes: ArrayBuffer, fileModified?: number) => Promise<void>;
  onRename: (name: string) => void;
  onClose: () => void;
  /** Tablodan üretilen PDF'i PDF düzenleyicide açar */
  onOpenPdf: (name: string, bytes: ArrayBuffer, folderId?: string) => Promise<string | undefined>;
  /** Yanına ikinci bir belge aç */
  onSplit?: () => void;
  /** Yan yana görünümde: geri düğmesi bu bölmeyi kapatır */
  inSplit?: boolean;
}

/** Satır yüksekliği: dokunmatik ekranda parmakla seçilebilsin diye daha yüksek */
const ROW_H = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 34 : 28;
const HEAD_W = 48;
const AUTOSAVE_MS = 1200;
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

interface Pos {
  r: number;
  c: number;
}
interface UndoStep {
  sheet: number;
  cells: { r: number; c: number; v: CellValue; f?: string; bold?: boolean }[];
}

const colPx = (ws: Worksheet, c: number) => {
  const col = ws.getColumn(c);
  if (col.hidden) return 0;
  return Math.max(36, Math.min(480, Math.round((col.width ?? 9.14) * 7 + 5)));
};
/** Excel ARGB rengi (saydamlık baytı Excel'de de yok sayılır) */
const argb = (v?: string) => (v && /^[0-9a-f]{8}$/i.test(v) ? `#${v.slice(2)}` : v && /^[0-9a-f]{6}$/i.test(v) ? `#${v}` : undefined);
const clone = (v: CellValue): CellValue => (v == null ? null : (structuredClone(v) as CellValue));

export function SheetEditor({ doc, storageOk, onPersist, onRename, onClose, onOpenPdf, onSplit, inSplit }: Props) {
  const [wb, setWb] = useState<Workbook | null>(null);
  const [fail, setFail] = useState(false);
  const [si, setSi] = useState(0);
  const [ver, setVer] = useState(0);
  const [sel, setSel] = useState<Pos>({ r: 1, c: 1 });
  const [edit, setEditState] = useState<{ text: string; bar: boolean } | null>(null);
  /** Düzenleme durumunun anlık kopyası: Enter ve odak kaybı aynı düzenlemeyi iki kez yazmasın */
  const editRef = useRef<{ text: string; bar: boolean } | null>(null);
  const setEdit = (e: { text: string; bar: boolean } | null) => {
    editRef.current = e;
    setEditState(e);
  };
  const [name, setName] = useState(doc.name);
  const [state, setState] = useState<SaveState>(storageOk ? 'clean' : 'off');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [view, setView] = useState({ top: 0, h: 600 });
  const [renaming, setRenaming] = useState<number | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const undo = useRef<UndoStep[]>([]);
  const timer = useRef<number | undefined>(undefined);
  const stateRef = useRef(state);
  stateRef.current = state;

  const flash = (m: string, ms = 3200) => {
    setToast(m);
    window.setTimeout(() => setToast((t) => (t === m ? null : t)), ms);
  };
  useEffect(() => {
    if (doc.notice) flash(doc.notice, 7000);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const bump = () => setVer((v) => v + 1);

  useEffect(() => {
    let live = true;
    loadWorkbook(doc.bytes.slice(0))
      .then((w) => {
        // Sonucu kaydedilmemiş formüller (ör. başka programlarda üretilen dosyalar) hesaplanır
        new Calc(w).recalcAll();
        if (live) setWb(w);
      })
      .catch((err) => {
        console.error('[Tura Belge] Tablo açılamadı', err);
        if (live) setFail(true);
      });
    return () => {
      live = false;
    };
  }, [doc.bytes]);

  const sheets = useMemo(() => (wb ? wb.worksheets.filter((w) => w.state !== 'veryHidden' && w.state !== 'hidden') : []), [wb, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const ws: Worksheet | undefined = sheets[Math.min(si, sheets.length - 1)];

  // ---------------------------------------------------------------- kaydetme
  const persist = useCallback(async () => {
    if (!storageOk || !wb) return;
    window.clearTimeout(timer.current);
    setState('saving');
    try {
      const bytes = await saveWorkbook(wb);
      await onPersist({ ...doc, name, kind: 'sheet' }, bytes);
      setState('saved');
    } catch (err) {
      console.error('[Tura Belge] Tablo kaydedilemedi', err);
      if ((err as Error)?.name === 'QuotaExceededError') flash(__('Cihazda yer kalmadı; tablo kaydedilemedi. Kitaplıktan kullanmadığın belgeleri silip yer aç.'));
      setState('error');
    }
  }, [storageOk, wb, onPersist, doc, name]);
  const persistRef = useRef(persist);
  persistRef.current = persist;
  const changed = () => {
    bump();
    if (!storageOk) return;
    setState('dirty');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void persistRef.current(), AUTOSAVE_MS);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (stateRef.current === 'dirty' || stateRef.current === 'saving') e.preventDefault();
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, []);
  // Yeni içe aktarılan (Word/Excel/CSV) belge ilk açılışta kitaplığa yazılır
  useEffect(() => {
    if (doc.dirty && wb) void persistRef.current();
  }, [doc.dirty, wb]);

  const back = async () => {
    if (edit) commit();
    if (stateRef.current === 'dirty') await persistRef.current();
    onClose();
  };
  const commitName = () => {
    const clean = name.trim() || __('Adsız tablo');
    setName(clean);
    if (clean !== doc.name) {
      onRename(clean);
      changed();
    }
  };

  // ---------------------------------------------------------------- hücre değişiklikleri
  const recalc = () => {
    if (wb) new Calc(wb).recalcAll();
  };
  const remember = (cells: Pos[]) => {
    if (!ws) return;
    undo.current.push({
      sheet: si,
      cells: cells.map(({ r, c }) => {
        const cell = ws.getCell(r, c);
        return { r, c, v: clone(cell.value), f: cell.numFmt, bold: cell.font?.bold };
      }),
    });
    if (undo.current.length > 100) undo.current.shift();
  };
  const writeCells = (items: { r: number; c: number; text: string }[]) => {
    if (!ws || !items.length) return;
    remember(items);
    for (const it of items) {
      const cell = ws.getCell(it.r, it.c);
      const p = parseInput(it.text);
      if (p.formula) cell.value = { formula: p.formula } as CellValue;
      else cell.value = p.value;
      if (p.numFmt && (!cell.numFmt || cell.numFmt === 'General')) cell.numFmt = p.numFmt;
    }
    recalc();
    changed();
  };
  const undoLast = () => {
    const step = undo.current.pop();
    const sh = step ? sheets[step.sheet] : undefined;
    if (!step || !sh) return flash(__('Geri alınacak bir şey yok'));
    for (const x of step.cells) {
      const cell = sh.getCell(x.r, x.c);
      cell.value = x.v;
      if (x.f) cell.numFmt = x.f;
      cell.font = { ...(cell.font ?? {}), bold: x.bold };
    }
    setSi(step.sheet);
    recalc();
    changed();
  };

  // ---------------------------------------------------------------- düzenleme
  const begin = (text?: string, bar = false) => {
    if (!ws) return;
    setEdit({ text: text ?? editText(ws.getCell(sel.r, sel.c)), bar });
  };
  const commit = (move?: Pos) => {
    const cur = editRef.current;
    if (!cur || !ws) return;
    setEdit(null);
    const before = editText(ws.getCell(sel.r, sel.c));
    if (cur.text !== before) writeCells([{ r: sel.r, c: sel.c, text: cur.text }]);
    if (move) go(move.r, move.c);
    gridRef.current?.focus({ preventScroll: true });
  };
  const cancel = () => {
    setEdit(null);
    gridRef.current?.focus({ preventScroll: true });
  };

  // ---------------------------------------------------------------- boyutlar ve görünür satırlar
  const nCols = ws ? Math.min(Math.max(ws.columnCount + 3, 12, sel.c + 2), 16384) : 12;
  const nRows = ws ? Math.max(ws.rowCount + 30, 60, sel.r + 10) : 60;
  const widths = useMemo(() => (ws ? Array.from({ length: nCols }, (_, i) => colPx(ws, i + 1)) : []), [ws, nCols, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const totalW = HEAD_W + widths.reduce((a, b) => a + b, 0);
  const first = Math.max(1, Math.floor(view.top / ROW_H) - 8);
  const last = Math.min(nRows, Math.ceil((view.top + view.h) / ROW_H) + 8);
  useLayoutEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const upd = () => setView({ top: el.scrollTop, h: el.clientHeight });
    upd();
    const ro = new ResizeObserver(upd);
    ro.observe(el);
    return () => ro.disconnect();
  }, [wb]);

  /** Birleştirilmiş hücreler: ana hücre → kapladığı alan; diğerleri gizlenir */
  const merges = useMemo(() => {
    const master = new Map<string, { rs: number; cs: number }>();
    const slave = new Map<string, boolean>(); // değer: ana hücreyle aynı satırda mı
    const raw = (ws as unknown as { _merges?: Record<string, { model?: { top: number; left: number; bottom: number; right: number } }> })?._merges ?? {};
    for (const m of Object.values(raw)) {
      const g = m.model;
      if (!g) continue;
      master.set(`${g.top}:${g.left}`, { rs: g.bottom - g.top + 1, cs: g.right - g.left + 1 });
      for (let r = g.top; r <= g.bottom; r++) for (let c = g.left; c <= g.right; c++) if (r !== g.top || c !== g.left) slave.set(`${r}:${c}`, r === g.top);
    }
    return { master, slave };
  }, [ws, ver]);

  const go = (r: number, c: number) => {
    const p = { r: Math.max(1, Math.min(1048576, r)), c: Math.max(1, Math.min(16384, c)) };
    setSel(p);
    const el = gridRef.current;
    if (!el) return;
    const y = (p.r - 1) * ROW_H;
    const head = ROW_H;
    if (y < el.scrollTop) el.scrollTop = y;
    else if (y + ROW_H + head > el.scrollTop + el.clientHeight) el.scrollTop = y + ROW_H + head - el.clientHeight;
    const x = widths.slice(0, p.c - 1).reduce((a, b) => a + b, 0);
    const w = widths[p.c - 1] ?? 80;
    if (x < el.scrollLeft) el.scrollLeft = x;
    else if (HEAD_W + x + w > el.scrollLeft + el.clientWidth) el.scrollLeft = HEAD_W + x + w - el.clientWidth;
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (edit || !ws) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key;
    if (mod && k.toLowerCase() === 'z') {
      e.preventDefault();
      undoLast();
      return;
    }
    if (mod && k.toLowerCase() === 's') {
      e.preventDefault();
      void persistRef.current();
      return;
    }
    if (mod && k.toLowerCase() === 'b') {
      e.preventDefault();
      toggleBold();
      return;
    }
    if (mod) return;
    const moves: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], Tab: [0, e.shiftKey ? -1 : 1] };
    if (moves[k]) {
      e.preventDefault();
      go(sel.r + moves[k][0], sel.c + moves[k][1]);
    } else if (k === 'Enter' || k === 'F2') {
      e.preventDefault();
      begin();
    } else if (k === 'Delete' || k === 'Backspace') {
      e.preventDefault();
      writeCells([{ r: sel.r, c: sel.c, text: '' }]);
    } else if (k === 'PageDown' || k === 'PageUp') {
      e.preventDefault();
      const n = Math.max(1, Math.floor(view.h / ROW_H) - 1);
      go(sel.r + (k === 'PageDown' ? n : -n), sel.c);
    } else if (k.length === 1 && !e.altKey) {
      e.preventDefault();
      begin(k);
    }
  };
  const onEditKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit({ r: sel.r + (e.shiftKey ? -1 : 1), c: sel.c });
    } else if (e.key === 'Tab') {
      e.preventDefault();
      commit({ r: sel.r, c: sel.c + (e.shiftKey ? -1 : 1) });
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancel();
    }
  };
  const onPaste = (e: React.ClipboardEvent) => {
    if (edit || !ws) return;
    const text = e.clipboardData.getData('text/plain');
    if (!text) return;
    e.preventDefault();
    const rows = text.includes('\t') || text.includes('\n') ? parseCsv(text.replace(/\r?\n$/, ''), '\t') : [[text]];
    const items: { r: number; c: number; text: string }[] = [];
    rows.forEach((row, i) => row.forEach((v, j) => items.push({ r: sel.r + i, c: sel.c + j, text: v })));
    if (items.length > 20000) return flash(__('Yapıştırılan alan çok büyük'));
    writeCells(items);
  };
  const onCopy = (e: React.ClipboardEvent) => {
    if (edit || !ws) return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', display(ws.getCell(sel.r, sel.c)));
  };

  // ---------------------------------------------------------------- araç çubuğu
  const toggleBold = () => {
    if (!ws) return;
    const cell = ws.getCell(sel.r, sel.c);
    remember([sel]);
    cell.font = { ...(cell.font ?? {}), bold: !cell.font?.bold };
    changed();
  };
  /** Σ: üstteki (yoksa soldaki) sayıların toplamı */
  const autoSum = () => {
    if (!ws) return;
    const isNum = (r: number, c: number) => typeof rawValue(ws.getCell(r, c).value) === 'number';
    let r0 = sel.r - 1;
    while (r0 >= 1 && isNum(r0, sel.c)) r0--;
    let f: string | null = null;
    if (r0 < sel.r - 1) f = `SUM(${colName(sel.c)}${r0 + 1}:${colName(sel.c)}${sel.r - 1})`;
    else {
      let c0 = sel.c - 1;
      while (c0 >= 1 && isNum(sel.r, c0)) c0--;
      if (c0 < sel.c - 1) f = `SUM(${colName(c0 + 1)}${sel.r}:${colName(sel.c - 1)}${sel.r})`;
    }
    if (!f) return flash(__('Toplanacak sayılar bulunamadı (hücrenin üstünde ya da solunda olmalı)'));
    writeCells([{ r: sel.r, c: sel.c, text: `=${f}` }]);
  };
  const structural = (fn: (w: Worksheet) => void, msg: string) => {
    if (!wb || !ws) return;
    try {
      fn(ws);
      undo.current = []; // satır/sütun değişikliği geri alınamaz
      recalc();
      changed();
      flash(msg);
    } catch (err) {
      console.error(err);
      flash(__('Bu işlem bu tabloda yapılamadı'));
    }
  };
  const insertRow = () => structural((w) => spliceSheet(wb!, w, 'r', sel.r, 1), __('Satır eklendi'));
  const deleteRow = () => structural((w) => spliceSheet(wb!, w, 'r', sel.r, -1), __('Satır silindi'));
  const insertCol = () => structural((w) => spliceSheet(wb!, w, 'c', sel.c, 1), __('Sütun eklendi'));
  const deleteCol = () => structural((w) => spliceSheet(wb!, w, 'c', sel.c, -1), __('Sütun silindi'));
  const addSheet = () => {
    if (!wb) return;
    let n = wb.worksheets.length + 1;
    while (wb.worksheets.some((w) => w.name === `${__('Sayfa')}${n}`)) n++;
    wb.addWorksheet(`${__('Sayfa')}${n}`);
    setSi(sheets.length);
    setSel({ r: 1, c: 1 });
    changed();
  };
  const renameSheet = (i: number, v: string) => {
    setRenaming(null);
    const sh = sheets[i];
    const clean = v.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31);
    if (!sh || !clean || clean === sh.name) return;
    if (wb?.worksheets.some((w) => w !== sh && w.name.toLocaleLowerCase() === clean.toLocaleLowerCase())) return flash(__('Bu adda bir sayfa zaten var'));
    // Diğer sayfalardaki formüller eski adı kullanıyorsa güncellenir
    const old = sh.name;
    const q = (s: string) => (/^[A-Za-z0-9_]+$/.test(s) ? s : `'${s.replace(/'/g, "''")}'`);
    for (const w of wb!.worksheets)
      w.eachRow({ includeEmpty: false }, (row) =>
        row.eachCell({ includeEmpty: false }, (cell) => {
          const f = cell.formula;
          if (f && f.includes('!')) {
            const nf = f.split(`${q(old)}!`).join(`${q(clean)}!`);
            if (nf !== f) cell.value = { ...(cell.value as unknown as Record<string, unknown>), formula: nf } as CellValue;
          }
        }),
      );
    sh.name = clean;
    changed();
  };

  // ---------------------------------------------------------------- dışa aktarım
  const exportAs = async (fmt: 'xlsx' | 'csv' | 'pdf') => {
    if (!wb || !ws) return;
    setMenu(false);
    if (edit) commit();
    setBusy(true);
    try {
      let blob: Blob;
      let file: string;
      if (fmt === 'xlsx') {
        blob = new Blob([await saveWorkbook(wb)], { type: XLSX_MIME });
        file = safeFileName(name, 'xlsx');
      } else if (fmt === 'csv') {
        blob = new Blob(['﻿' + sheetToCsv(ws, ';')], { type: 'text/csv;charset=utf-8' });
        file = safeFileName(sheets.length > 1 ? `${name} - ${ws.name}` : name, 'csv');
      } else {
        blob = new Blob([await sheetToPdf(ws, name)], { type: 'application/pdf' });
        file = safeFileName(sheets.length > 1 ? `${name} - ${ws.name}` : name, 'pdf');
      }
      const r = await downloadFile(file, blob);
      flash(r === 'saved' ? __('{0} kaydedildi', [file]) : r === 'declined' ? __('İndirme iptal edildi') : __('Bu görünümde indirme kullanılamıyor'));
    } catch (err) {
      console.error(err);
      flash(__('Dönüştürülemedi'));
    } finally {
      setBusy(false);
    }
  };
  const openPdf = async () => {
    if (!ws) return;
    setMenu(false);
    if (edit) commit();
    setBusy(true);
    try {
      if (stateRef.current === 'dirty') await persistRef.current();
      const folderId = (await getMeta(doc.id).catch(() => undefined))?.folderId;
      await onOpenPdf(`${name}${sheets.length > 1 ? ` - ${ws.name}` : ''} (PDF)`, await sheetToPdf(ws, name), folderId);
    } catch (err) {
      console.error(err);
      flash(__('PDF oluşturulamadı'));
      setBusy(false);
    }
  };
  useEffect(() => {
    if (!menu) return;
    const h = (e: PointerEvent) => !menuRef.current?.contains(e.target as Node) && setMenu(false);
    document.addEventListener('pointerdown', h);
    return () => document.removeEventListener('pointerdown', h);
  }, [menu]);

  // ---------------------------------------------------------------- görünüm
  const statusText: Record<SaveState, string> = {
    clean: __('Değişiklik yok'),
    dirty: __('Kaydedilmemiş değişiklikler'),
    saving: __('Kaydediliyor…'),
    saved: __('Bu cihaza kaydedildi'),
    error: __('Kaydedilemedi'),
    off: __('Otomatik kayıt kapalı — İndir ile kaydet'),
  };
  const selCell = ws?.getCell(sel.r, sel.c);
  const barText = edit ? edit.text : selCell ? editText(selCell) : '';
  const tools: { id: string; t: string; d: string; run: () => void; on?: boolean }[] = [
    { id: 'undo', t: __('Geri al (Ctrl+Z)'), d: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3', run: undoLast },
    { id: 'bold', t: __('Kalın (Ctrl+B)'), d: 'M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z', run: toggleBold, on: !!selCell?.font?.bold },
    { id: 'sum', t: __('Toplam (Σ): üstteki sayıları toplar'), d: 'M17 5H7l6 7-6 7h10', run: autoSum },
    { id: 'row+', t: __('Üste satır ekle'), d: 'M4 14h16M4 19h16M12 3v7M8.5 6.5h7', run: insertRow },
    { id: 'row-', t: __('Satırı sil'), d: 'M4 9h16v6H4zM9 12h6', run: deleteRow },
    { id: 'col+', t: __('Sola sütun ekle'), d: 'M14 4v16M19 4v16M3 12h7M6.5 8.5v7', run: insertCol },
    { id: 'col-', t: __('Sütunu sil'), d: 'M9 4h6v16H9zM12 9v6', run: deleteCol },
  ];

  return (
    <div className="editor sheetedit">
      <header className="editbar">
        <button className="btn btn--ghost editbar__back" onClick={() => void back()} aria-label={inSplit ? __('Bu bölmeyi kapat') : __('Belgelerime dön')}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path d={inSplit ? 'M6 6l12 12M18 6L6 18' : 'M15 5l-7 7 7 7'} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
          {!inSplit && <span className="hide-sm">{__('Belgelerim')}</span>}
        </button>
        <span className="hide-xs" style={{ display: 'contents' }}>
          <BrandMark size={22} />
        </span>
        <label className="editbar__name">
          <span className="sr-only">{__('Tablo adı')}</span>
          <input value={name} onChange={(e) => setName(e.target.value)} onBlur={commitName} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} spellCheck={false} />
        </label>
        <span className={`status status--${state}`} aria-live="polite" title={statusText[state]} aria-label={statusText[state]}>
          <i aria-hidden="true" />
          <span className="hide-sm">{statusText[state]}</span>
        </span>
        {onSplit && <SplitButton onClick={onSplit} />}
        <div className="savemenu" ref={menuRef}>
          <button className="btn btn--primary savemenu__main" onClick={() => void exportAs('xlsx')} disabled={busy || !wb} title={__('Excel dosyası olarak indir')}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M5 19h14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="hide-xs">{busy ? __('Hazırlanıyor…') : __('İndir')}</span>
          </button>
          <button className="btn btn--primary savemenu__more" aria-label={__('Farklı kaydet: biçim seç')} aria-haspopup="menu" aria-expanded={menu} disabled={busy || !wb} onClick={() => setMenu((v) => !v)}>
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          {menu && (
            <div className="popmenu savemenu__pop" role="menu">
              <p className="popmenu__label">{__('Farklı kaydet')}</p>
              <button role="menuitem" onClick={() => void exportAs('xlsx')}>
                <span className="savemenu__ext">.xlsx</span>
                Excel
                <small className="savemenu__note">{__('asıl biçim')}</small>
              </button>
              <button role="menuitem" onClick={() => void exportAs('csv')}>
                <span className="savemenu__ext">.csv</span>
                {__('CSV (bu sayfa)')}
              </button>
              <button role="menuitem" onClick={() => void exportAs('pdf')}>
                <span className="savemenu__ext">.pdf</span>
                {__('PDF (bu sayfa)')}
              </button>
              <hr />
              <button role="menuitem" onClick={() => void openPdf()}>
                <span className="savemenu__ext">↗</span>
                <span>
                  {__('PDF olarak aç')}
                  <small className="savemenu__hint">{__('Kalemle yazmak, vurgulamak, imzalamak için')}</small>
                </span>
              </button>
            </div>
          )}
        </div>
      </header>

      {fail ? (
        <div className="sheetedit__fail" role="alert">
          <p>{__('Bu Excel dosyası açılamadı. Dosya bozuk, parolalı ya da eski .xls biçiminde olabilir.')}</p>
          <button className="btn btn--primary" onClick={onClose}>
            {__('Belgelerime dön')}
          </button>
        </div>
      ) : !wb || !ws ? (
        <div className="sheetedit__fail" aria-busy="true">
          <p>{__('Tablo açılıyor…')}</p>
        </div>
      ) : (
        <>
          <div className="sheetedit__tools" role="toolbar" aria-label={__('Tablo araçları')}>
            {tools.map((a) => (
              <button key={a.id} className={a.on ? 'mdedit__tool mdedit__tool--on' : 'mdedit__tool'} title={a.t} aria-label={a.t} aria-pressed={a.on} onMouseDown={(e) => e.preventDefault()} onClick={a.run}>
                <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                  <path d={a.d} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            ))}
            <div className="sheetedit__bar">
              <span className="sheetedit__addr" aria-label={__('Seçili hücre')}>
                {colName(sel.c)}
                {sel.r}
              </span>
              <input
                ref={barRef}
                className="sheetedit__formula"
                aria-label={__('Hücre içeriği (formül için = ile başla)')}
                placeholder={__('Değer ya da formül, ör. =TOPLA(A1:A5)')}
                value={barText}
                onFocus={() => !edit && begin(undefined, true)}
                onChange={(e) => setEdit({ text: e.target.value, bar: true })}
                onKeyDown={onEditKey}
                onBlur={() => editRef.current?.bar && commit()}
                spellCheck={false}
              />
            </div>
          </div>

          <div
            className="sheetedit__grid"
            ref={gridRef}
            tabIndex={0}
            role="grid"
            aria-label={__('{0} sayfası', [ws.name])}
            aria-rowcount={nRows}
            aria-colcount={nCols}
            onScroll={(e) => {
              const el = e.currentTarget;
              setView({ top: el.scrollTop, h: el.clientHeight });
            }}
            onKeyDown={onKey}
            onPaste={onPaste}
            onCopy={onCopy}
          >
            <table className="sheetedit__table" style={{ width: totalW }}>
              <colgroup>
                <col style={{ width: HEAD_W }} />
                {widths.map((w, i) => (
                  <col key={i} style={{ width: w }} />
                ))}
              </colgroup>
              <thead>
                <tr style={{ height: ROW_H }}>
                  <th className="sheetedit__corner" aria-hidden="true" />
                  {widths.map((_, i) => (
                    <th key={i} className={sel.c === i + 1 ? 'sheetedit__ch sheetedit__ch--on' : 'sheetedit__ch'} scope="col">
                      {colName(i + 1)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {first > 1 && (
                  <tr className="sheetedit__spacer" style={{ height: (first - 1) * ROW_H }}>
                    <td colSpan={nCols + 1} />
                  </tr>
                )}
                {Array.from({ length: last - first + 1 }, (_, k) => first + k).map((r) => (
                  <tr key={r} style={{ height: ROW_H }}>
                    <th className={sel.r === r ? 'sheetedit__rh sheetedit__rh--on' : 'sheetedit__rh'} scope="row">
                      {r}
                    </th>
                    {widths.map((_, i) => {
                      const c = i + 1;
                      const key = `${r}:${c}`;
                      const inRow = merges.slave.get(key);
                      if (inRow === true) return null;
                      const span = merges.master.get(key);
                      const on = sel.r === r && sel.c === c;
                      const cell = ws.findCell(r, c);
                      if (on && edit && !edit.bar) {
                        return (
                          <td key={c} className="sheetedit__c sheetedit__c--on sheetedit__c--edit" colSpan={span?.cs}>
                            <input autoFocus className="sheetedit__in" value={edit.text} onChange={(e) => setEdit({ text: e.target.value, bar: false })} onKeyDown={onEditKey} onBlur={() => commit()} spellCheck={false} />
                          </td>
                        );
                      }
                      const text = cell && inRow === undefined ? display(cell) : '';
                      const v = cell ? rawValue(cell.value) : null;
                      const fl = cell?.fill as { type?: string; pattern?: string; fgColor?: { argb?: string } } | undefined;
                      const fill = fl?.type === 'pattern' && fl.pattern && fl.pattern !== 'none' ? fl.fgColor?.argb : undefined;
                      const h = cell?.alignment?.horizontal;
                      const style: React.CSSProperties = {
                        fontWeight: cell?.font?.bold ? 700 : undefined,
                        fontStyle: cell?.font?.italic ? 'italic' : undefined,
                        textDecoration: cell?.font?.underline ? 'underline' : cell?.font?.strike ? 'line-through' : undefined,
                        color: argb(cell?.font?.color?.argb),
                        background: argb(fill),
                        textAlign: h === 'center' || h === 'centerContinuous' ? 'center' : h === 'right' ? 'right' : h === 'left' ? 'left' : typeof v === 'number' || v instanceof Date ? 'right' : undefined,
                      };
                      const err = text.startsWith('#') && v && typeof v === 'object' && 'error' in v;
                      return (
                        <td
                          key={c}
                          className={`sheetedit__c${on ? ' sheetedit__c--on' : ''}${err ? ' sheetedit__c--err' : ''}${inRow === false ? ' sheetedit__c--merged' : ''}`}
                          colSpan={span?.cs}
                          style={style}
                          title={text.length > 12 ? text : undefined}
                          onPointerDown={(e) => {
                            if (edit) commit();
                            if (on && e.pointerType !== 'mouse') {
                              e.preventDefault();
                              begin();
                              return;
                            }
                            setSel({ r, c });
                          }}
                          onDoubleClick={() => begin()}
                        >
                          {text}
                        </td>
                      );
                    })}
                  </tr>
                ))}
                {last < nRows && (
                  <tr className="sheetedit__spacer" style={{ height: (nRows - last) * ROW_H }}>
                    <td colSpan={nCols + 1} />
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <nav className="sheetedit__tabs" aria-label={__('Sayfalar')}>
            {sheets.map((sh, i) =>
              renaming === i ? (
                <input key={sh.id} className="sheetedit__tabin" autoFocus defaultValue={sh.name} onBlur={(e) => renameSheet(i, e.target.value)} onKeyDown={(e) => (e.key === 'Enter' ? (e.target as HTMLInputElement).blur() : e.key === 'Escape' && setRenaming(null))} aria-label={__('Sayfa adı')} />
              ) : (
                <button
                  key={sh.id}
                  className={i === si ? 'sheetedit__tab sheetedit__tab--on' : 'sheetedit__tab'}
                  aria-current={i === si ? 'page' : undefined}
                  onClick={() => {
                    if (edit) commit();
                    if (i === si) return;
                    setSi(i);
                    setSel({ r: 1, c: 1 });
                    if (gridRef.current) gridRef.current.scrollTop = gridRef.current.scrollLeft = 0;
                  }}
                  onDoubleClick={() => setRenaming(i)}
                  title={__('Çift tıkla: adını değiştir')}
                >
                  {sh.name}
                </button>
              ),
            )}
            <button className="sheetedit__tab sheetedit__tab--add" onClick={addSheet} aria-label={__('Yeni sayfa ekle')} title={__('Yeni sayfa ekle')}>
              +
            </button>
          </nav>
        </>
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
