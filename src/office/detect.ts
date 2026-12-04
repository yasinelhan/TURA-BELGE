// Tura Belge — Office dosyalarını tanıma (Word, Excel, PowerPoint, CSV)
// Ağır dönüştürücüler burada yüklenmez; yalnızca ad ve içerik imzasına bakılır.
// SPDX-License-Identifier: AGPL-3.0-or-later

export type OfficeType = 'docx' | 'xlsx' | 'pptx' | 'csv';

/** Tura Belge'nin açabildiği Office uzantıları (eski ikili biçimler de tanınır ki açıklama gösterilsin) */
export const OFFICE_RE = /\.(docx|docm|dotx|xlsx|xlsm|xltx|pptx|pptm|ppsx|potx|csv|tsv|doc|xls|ppt|pps)$/i;

export const OFFICE_MIME: Record<OfficeType, Record<string, string[]>> = {
  docx: { 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'] },
  xlsx: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'] },
  pptx: { 'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['.pptx', '.ppsx'] },
  csv: { 'text/csv': ['.csv'] },
};

/** Dosya adından Office türü; eski ikili biçimler (doc/xls/ppt) için 'legacy' */
export function officeType(name: string): OfficeType | 'legacy' | null {
  const ext = /\.([a-z]+)$/i.exec(name)?.[1]?.toLowerCase();
  switch (ext) {
    case 'docx':
    case 'docm':
    case 'dotx':
      return 'docx';
    case 'xlsx':
    case 'xlsm':
    case 'xltx':
      return 'xlsx';
    case 'pptx':
    case 'pptm':
    case 'ppsx':
    case 'potx':
      return 'pptx';
    case 'csv':
    case 'tsv':
      return 'csv';
    case 'doc':
    case 'xls':
    case 'ppt':
    case 'pps':
      return 'legacy';
    default:
      return null;
  }
}

/** ZIP (Office Open XML) dosyası mı */
export const isZipBytes = (b: ArrayBuffer) => {
  const u = new Uint8Array(b, 0, Math.min(4, b.byteLength));
  return u[0] === 0x50 && u[1] === 0x4b && u[2] === 0x03 && u[3] === 0x04;
};

/** Uzantıyı atılmış Office dosya adı */
export const officeBaseName = (name: string) => name.replace(OFFICE_RE, '');
