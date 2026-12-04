// Tura Belge — Office dosyalarını Tura Belge belgelerine çevirir:
//   Word (.docx)        → düzenlenebilir Markdown notu (Word olarak geri kaydedilebilir)
//   PowerPoint (.pptx)  → her slaytı bir sayfa olan PDF (kalemle not, ders kaydı, imza)
//   Excel (.xlsx), CSV  → tablo (Excel olarak geri kaydedilebilir)
// Asıl dosya değiştirilmez; kitaplıkta bir kopya oluşur.
// SPDX-License-Identifier: AGPL-3.0-or-later
import type { DocKind } from '../lib/storage';
import { isZipBytes, officeBaseName, officeType } from './detect';

export class OfficeError extends Error {
  code: 'legacy' | 'broken' | 'empty';
  constructor(code: 'legacy' | 'broken' | 'empty') {
    super(code);
    this.code = code;
  }
}

export interface Imported {
  name: string;
  kind: DocKind;
  bytes: ArrayBuffer;
  /** Kullanıcıya gösterilecek kısa bilgi */
  note?: string;
}

const enc = new TextEncoder();

export async function importOffice(fileName: string, bytes: ArrayBuffer, onProgress?: (done: number, total: number) => void): Promise<Imported> {
  const type = officeType(fileName);
  const name = officeBaseName(fileName) || fileName;
  if (type === 'legacy') throw new OfficeError('legacy');
  if (type !== 'csv' && !isZipBytes(bytes)) throw new OfficeError(type ? 'broken' : 'legacy');
  try {
    switch (type) {
      case 'docx': {
        const { docxToMarkdown } = await import('./docxToMd');
        const r = await docxToMarkdown(bytes);
        if (!r.md.trim()) throw new OfficeError('empty');
        return { name, kind: 'md', bytes: enc.encode(r.md).buffer as ArrayBuffer, note: 'docx' };
      }
      case 'pptx': {
        const { pptxToPdf } = await import('./pptxToPdf');
        const r = await pptxToPdf(bytes, { title: name, onProgress });
        const out = r.pdf.buffer.slice(r.pdf.byteOffset, r.pdf.byteOffset + r.pdf.byteLength) as ArrayBuffer;
        return { name, kind: 'pdf', bytes: out, note: r.hidden ? `pptx:${r.hidden}` : 'pptx' };
      }
      case 'xlsx': {
        // Açılabildiği denetlenir (parolalı ya da bozuksa burada anlaşılır)
        const { loadWorkbook } = await import('./sheet');
        await loadWorkbook(bytes.slice(0));
        return { name, kind: 'sheet', bytes, note: 'xlsx' };
      }
      case 'csv': {
        const { csvToWorkbook, saveWorkbook } = await import('./sheet');
        let text: string;
        try {
          text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        } catch {
          text = new TextDecoder('windows-1254').decode(bytes); // Türkçe Windows
        }
        const wb = await csvToWorkbook(text, name);
        return { name, kind: 'sheet', bytes: await saveWorkbook(wb), note: 'csv' };
      }
      default:
        throw new OfficeError('broken');
    }
  } catch (err) {
    if (err instanceof OfficeError) throw err;
    console.error('[Tura Belge] Office dosyası çevrilemedi', err);
    throw new OfficeError('broken');
  }
}

/** Aynı dosya yeniden açılınca kitaplıktaki kopyası açılsın (ad + boyut + değişiklik zamanı) */
const KEY = 'tura-belge:office';
const readMap = (): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}') as Record<string, string>;
  } catch {
    return {};
  }
};
export const officeKey = (fileName: string, size: number, modified?: number) => `${fileName}|${size}|${modified ?? ''}`;
export const knownCopy = (key: string): string | undefined => readMap()[key];
export function rememberCopy(key: string, id: string) {
  try {
    const m = readMap();
    m[key] = id;
    // eski kayıtlar sınırlı tutulur
    const keys = Object.keys(m);
    for (const k of keys.slice(0, Math.max(0, keys.length - 300))) delete m[k];
    localStorage.setItem(KEY, JSON.stringify(m));
  } catch {
    /* depolama kapalı olabilir */
  }
}
