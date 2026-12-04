// Tura Belge — kitaplığı yedekleme ve geri yükleme (.turayedek)
// Yedek, düz bir ZIP dosyasıdır: belgeler (PDF, not, tablo; ders kayıtları PDF'in içinde),
// klasörler, LaTeX projeleri ve birkaç ayar (kayıtlı imzalar gibi). Yapay zekâ anahtarları
// güvenlik için yedeğe konmaz. Geri yüklerken var olan kitaplıkla birleştirilir: aynı belgenin
// yenisi kalır, hiçbir belge silinmez.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { Unzip, UnzipInflate, Zip, ZipDeflate, ZipPassThrough, strFromU8, strToU8 } from 'fflate';
import { getMeta, listDocs, listFolders, loadDocBytes, saveDoc, saveFolder, type DocMeta, type Folder } from '../lib/storage';
import { APP_VERSION } from '../config';

const MANIFEST = 'tura-yedek.json';
/** Yedeğe konan ayarlar (localStorage anahtarları) */
const SETTINGS = ['tura-belge:imzalar', 'tura-belge:imza-arka-plan', 'tura-belge:md-pdf', 'tura-belge:office'];

interface Manifest {
  bicim: 'tura-yedek';
  surum: 1;
  uygulama: string;
  tarih: number;
  belgeler: Omit<DocMeta, 'linkedFile' | 'fileModified' | 'fileBehind'>[];
  klasorler: Folder[];
}

export interface BackupProgress {
  done: number;
  total: number;
  name?: string;
}

type TexFileJson = string | { b64: string };
const u8ToB64 = (u: Uint8Array) => {
  let s = '';
  for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
  return btoa(s);
};

/** Bütün kitaplığı tek dosyada toplar */
export async function exportBackup(onProgress?: (p: BackupProgress) => void): Promise<{ blob: Blob; count: number }> {
  const docs = await listDocs();
  const folders = await listFolders();
  const manifest: Manifest = {
    bicim: 'tura-yedek',
    surum: 1,
    uygulama: APP_VERSION,
    tarih: Date.now(),
    belgeler: docs.map(({ linkedFile: _l, fileModified: _m, fileBehind: _b, ...rest }) => rest),
    klasorler: folders,
  };
  const parts: Uint8Array[] = [];
  let finish!: () => void;
  let fail!: (e: unknown) => void;
  const done = new Promise<void>((ok, no) => ((finish = ok), (fail = no)));
  const zip = new Zip((err, chunk, final) => {
    if (err) return fail(err);
    parts.push(chunk);
    if (final) finish();
  });
  const add = (name: string, data: Uint8Array, deflate: boolean) => {
    const f = deflate ? new ZipDeflate(name, { level: 6 }) : new ZipPassThrough(name);
    zip.add(f);
    f.push(data, true);
  };
  add(MANIFEST, strToU8(JSON.stringify(manifest)), true);
  let i = 0;
  for (const d of docs) {
    onProgress?.({ done: i++, total: docs.length, name: d.name });
    const bytes = await loadDocBytes(d.id);
    if (bytes) add(`belgeler/${d.id}`, new Uint8Array(bytes), d.kind === 'md');
    await new Promise((r) => setTimeout(r, 0)); // arayüz donmasın
  }
  // LaTeX projeleri ve kullanıcı şablonları
  try {
    const tex = await import('../tex/store');
    const enc = (files: Record<string, string | Uint8Array>) => Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? v : ({ b64: u8ToB64(v) } as TexFileJson)]));
    const projects = (await tex.listProjects()).map((p) => ({ ...p, files: enc(p.files) }));
    const templates = (await tex.listUserTemplates()).map((t) => ({ ...t, files: enc(t.files) }));
    if (projects.length || templates.length) add('latex.json', strToU8(JSON.stringify({ projects, templates })), true);
  } catch {
    /* LaTeX deposu yoksa geçilir */
  }
  const settings: Record<string, string> = {};
  for (const k of SETTINGS) {
    const v = localStorage.getItem(k);
    if (v) settings[k] = v;
  }
  add('ayarlar.json', strToU8(JSON.stringify(settings)), true);
  zip.end();
  await done;
  onProgress?.({ done: docs.length, total: docs.length });
  return { blob: new Blob(parts as BlobPart[], { type: 'application/zip' }), count: docs.length };
}

export const backupFileName = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `Tura Belge yedeği ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.turayedek`;
};

export interface RestoreResult {
  added: number;
  updated: number;
  skipped: number;
  folders: number;
  tex: number;
}

export class BackupError extends Error {}

/** Yedeği kitaplıkla birleştirir: olmayan belgeler eklenir, yedekteki daha yeniyse güncellenir */
export async function importBackup(file: Blob, onProgress?: (p: BackupProgress) => void): Promise<RestoreResult> {
  const res: RestoreResult = { added: 0, updated: 0, skipped: 0, folders: 0, tex: 0 };
  let manifest: Manifest | null = null;
  const early = new Map<string, Uint8Array>(); // bildirimden önce gelen belgeler (normalde olmaz)
  let queue: Promise<void> = Promise.resolve();
  let seen = 0;
  const metaOf = (id: string) => manifest?.belgeler.find((b) => b.id === id);

  const putDoc = async (id: string, data: Uint8Array) => {
    const m = metaOf(id);
    if (!m) return;
    onProgress?.({ done: ++seen, total: manifest!.belgeler.length, name: m.name });
    const local = await getMeta(id).catch(() => undefined);
    if (local && local.updatedAt >= m.updatedAt) {
      res.skipped++;
      return;
    }
    const bytes = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
    await saveDoc(
      { ...m, size: bytes.byteLength, linkedFile: local?.linkedFile, fileModified: local?.fileModified, fileBehind: local?.linkedFile ? true : undefined },
      bytes,
    );
    if (local) res.updated++;
    else res.added++;
  };
  const handle = async (name: string, data: Uint8Array) => {
    if (name === MANIFEST) {
      const m = JSON.parse(strFromU8(data)) as Manifest;
      if (m.bicim !== 'tura-yedek') throw new BackupError('bicim');
      manifest = m;
      const have = new Set((await listFolders()).map((f) => f.id));
      for (const f of m.klasorler) {
        if (have.has(f.id)) continue;
        await saveFolder(f);
        res.folders++;
      }
      for (const [id, d] of early) await putDoc(id, d);
      early.clear();
      return;
    }
    if (name.startsWith('belgeler/')) {
      const id = name.slice('belgeler/'.length);
      if (!manifest) early.set(id, data);
      else await putDoc(id, data);
      return;
    }
    if (name === 'latex.json') {
      const tex = await import('../tex/store');
      const dec = (files: Record<string, TexFileJson>) => Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? v : Uint8Array.from(atob(v.b64), (c) => c.charCodeAt(0))]));
      const j = JSON.parse(strFromU8(data)) as { projects: (Omit<import('../tex/store').TexProject, 'files'> & { files: Record<string, TexFileJson> })[]; templates: (Omit<import('../tex/store').UserTemplate, 'files'> & { files: Record<string, TexFileJson> })[] };
      for (const p of j.projects ?? []) {
        const cur = await tex.getProject(p.id);
        if (cur && cur.updatedAt >= p.updatedAt) continue;
        await tex.saveProject({ ...p, files: dec(p.files) });
        res.tex++;
      }
      const haveT = new Set((await tex.listUserTemplates()).map((t) => t.id));
      for (const t of j.templates ?? []) if (!haveT.has(t.id)) await tex.saveUserTemplate({ ...t, files: dec(t.files) });
      return;
    }
    if (name === 'ayarlar.json') {
      const s = JSON.parse(strFromU8(data)) as Record<string, string>;
      for (const [k, v] of Object.entries(s)) {
        if (!SETTINGS.includes(k)) continue;
        const cur = localStorage.getItem(k);
        if (!cur) localStorage.setItem(k, v);
        else if (k === 'tura-belge:md-pdf' || k === 'tura-belge:office') {
          // eşleme tabloları birleştirilir (bu cihazdakiler önde)
          try {
            localStorage.setItem(k, JSON.stringify({ ...JSON.parse(v), ...JSON.parse(cur) }));
          } catch {
            /* bozuk kayıt */
          }
        }
      }
    }
  };

  let failed: unknown = null;
  const uz = new Unzip((f) => {
    const chunks: Uint8Array[] = [];
    f.ondata = (err, d, final) => {
      if (err) {
        failed = err;
        return;
      }
      chunks.push(d);
      if (!final) return;
      const total = chunks.reduce((a, c) => a + c.length, 0);
      const all = chunks.length === 1 ? chunks[0] : new Uint8Array(total);
      if (chunks.length > 1) {
        let at = 0;
        for (const c of chunks) {
          all.set(c, at);
          at += c.length;
        }
      }
      queue = queue.then(() => handle(f.name, all)).catch((e) => {
        failed ??= e;
      });
    };
    f.start();
  });
  uz.register(UnzipInflate);
  const reader = file.stream().getReader();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    uz.push(value);
    await queue; // belleği sınırlı tutmak için yazmaların bitmesini bekle
    if (failed) break;
  }
  if (!failed) uz.push(new Uint8Array(0), true);
  await queue;
  if (failed) throw failed instanceof BackupError ? failed : new BackupError('bozuk');
  if (!manifest) throw new BackupError('bicim');
  return res;
}
