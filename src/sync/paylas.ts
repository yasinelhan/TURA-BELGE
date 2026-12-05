// Tura Belge — arkadaşla paylaşım bağlantısı
// Bir belge için tek kullanımlık bir grup kurulur; bağlantıdaki kod (#al=…) yalnızca alıcının tarayıcısında kalır.
// Koddan grup kimliği, okuma jetonu ve şifreleme anahtarı türetilir: sunucu belgenin adını da içeriğini de göremez.
// Gönderen ayrıca rastgele bir yazma jetonu tutar; bağlantıyı yalnızca o kaldırabilir. Süre (1/7/30 gün) dolunca
// sunucu grubu kendiliğinden siler.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { createStore, get, set } from 'idb-keyval';
import { WEB_URL } from '../config';
import { __ } from '../i18n';
import { getMeta, loadDocBytes, newDocId, saveDoc, type DocMeta } from '../lib/storage';
import { call, download, serverUrl, SyncError, upload, type Api } from './api';
import { checkCode, deriveKeys, digest, newCode, normalizeCode, openJson, randomHex, sealJson } from './kod';

export type ShareDays = 1 | 7 | 30;

/** Bu cihazdan paylaşılanlar (kaldırabilmek için yazma jetonu saklanır) */
export interface ShareRec {
  code: string;
  write: string;
  base: string;
  docId: string;
  name: string;
  until: number;
  createdAt: number;
}

/** Bağlantıdaki şifreli üst bilgi */
export interface ShareInfo {
  t: 'p';
  name: string;
  kind?: DocMeta['kind'];
  size: number;
  hash: string;
  from?: string;
  createdAt: number;
}

const KEY = 'p:belge';
let store: ReturnType<typeof createStore> | null = null;
const idb = () => (store ??= createStore('tura-belge-esitleme', 'durum'));

export const shareUrl = (code: string) => `${WEB_URL}#al=${normalizeCode(code)}`;

/** Yapıştırılan metinden kodu bulur: tam bağlantı, "#al=…" ya da yalnızca kod */
export function parseShareLink(text: string): string | null {
  const m = /[#&?]al=([0-9A-Za-z-]{16,40})/.exec(text);
  const c = m ? m[1] : text.trim();
  return checkCode(c) ? normalizeCode(c) : null;
}

export async function listShares(): Promise<ShareRec[]> {
  const all = ((await get<ShareRec[]>('paylasimlar', idb()).catch(() => undefined)) ?? []).filter((s) => s.until > Date.now());
  return all.sort((a, b) => b.createdAt - a.createdAt);
}
async function saveShares(list: ShareRec[]) {
  await set(
    'paylasimlar',
    list.filter((s) => s.until > Date.now()),
    idb(),
  );
}

export interface ShareProgress {
  done: number;
  total: number;
}

/** Belgeyi şifreleyip sunucuya bırakır, bağlantıyı döndürür */
export async function shareDoc(docId: string, days: ShareDays, from: string | undefined, onProgress?: (p: ShareProgress) => void): Promise<ShareRec> {
  const meta = await getMeta(docId);
  const bytes = await loadDocBytes(docId);
  if (!meta || !bytes) throw new SyncError('belge-yok', 0);
  const base = serverUrl();
  if (!base) throw new SyncError('sunucu-yok', 0);
  // Önce sunucunun sürümüne bakılır: eski sunucu okuma jetonunu tanımaz (bağlantı açılamazdı) ve boşuna grup kurulmasın
  const srv = (await fetch(`${base}/v1`, { cache: 'no-store' })
    .then((r) => r.json())
    .catch(() => null)) as { surum?: number } | null;
  if (!srv) throw new SyncError('ag', 0);
  if ((srv.surum ?? 1) < 2) throw new SyncError('sunucu-eski', 0);
  const code = normalizeCode(newCode());
  const keys = await deriveKeys(code);
  const write = randomHex(24);
  const api: Api = { base, keys: { ...keys, token: write } };
  const r = await call<{ surum?: number; bitis?: number }>(api, '/kur', { method: 'POST', body: JSON.stringify({ okuma: keys.token, omur: days }) });
  // Eski sunucu okuma jetonunu tanımaz: bağlantı açılamazdı
  if ((r?.surum ?? 1) < 2) throw new SyncError('sunucu-eski', 0);
  const total = Math.max(1, Math.ceil(bytes.byteLength / 1_500_000));
  let done = 0;
  onProgress?.({ done, total });
  const up = await upload(api, bytes, () => onProgress?.({ done: ++done, total }));
  const info: ShareInfo = { t: 'p', name: meta.name, kind: meta.kind, size: bytes.byteLength, hash: await digest(bytes), from: from?.trim() || undefined, createdAt: Date.now() };
  await call(api, '/kaydet', {
    method: 'POST',
    body: JSON.stringify({ anahtar: KEY, sonra: 0, ust: await sealJson(keys.key, info, `ust:${KEY}`), blob: up.blob, parca: up.parts, boyut: bytes.byteLength }),
  });
  const rec: ShareRec = { code, write, base, docId, name: meta.name, until: r?.bitis ?? Date.now() + days * 86_400_000, createdAt: Date.now() };
  await saveShares([rec, ...(await listShares())]);
  return rec;
}

/** Paylaşımı bitirir: sunucudaki kopya hemen silinir, bağlantı artık açılmaz */
export async function revokeShare(code: string): Promise<void> {
  const list = await listShares();
  const rec = list.find((s) => s.code === code);
  if (rec) {
    const keys = await deriveKeys(rec.code);
    await call({ base: rec.base, keys: { ...keys, token: rec.write } }, '', { method: 'DELETE' }).catch((e: SyncError) => {
      // Süresi dolmuş ya da zaten silinmiş: yine de listeden çıkar
      if (e.status !== 404 && e.status !== 410 && e.status !== 403) throw e;
    });
  }
  await saveShares(list.filter((s) => s.code !== code));
}

export interface IncomingShare {
  info: ShareInfo;
  until?: number;
  blob: string;
  parts: number;
  size: number;
  api: Api;
}

/** Bağlantıdaki belgenin adını ve boyutunu getirir (henüz indirmez) */
export async function peekShare(code: string): Promise<IncomingShare> {
  const base = serverUrl();
  if (!base) throw new SyncError('sunucu-yok', 0);
  const keys = await deriveKeys(code);
  const api: Api = { base, keys };
  const r = await call<{ ogeler: { anahtar: string; ust: string | null; blob: string | null; parca: number | null; boyut: number | null; silindi: number }[]; bitis?: number }>(
    api,
    '/degisiklik?sonra=0',
  );
  const it = r.ogeler.find((o) => o.anahtar === KEY && !o.silindi);
  if (!it?.ust || !it.blob) throw new SyncError('grup-yok', 404);
  const info = await openJson<ShareInfo>(keys.key, it.ust, `ust:${KEY}`);
  return { info, until: r.bitis, blob: it.blob, parts: it.parca ?? 1, size: it.boyut ?? info.size, api };
}

/** Belgeyi indirip kitaplığa ekler; yeni belgenin kimliğini döndürür */
export async function receiveShare(s: IncomingShare, folderId?: string, onProgress?: (p: ShareProgress) => void): Promise<string> {
  let done = 0;
  onProgress?.({ done, total: s.parts });
  const bytes = await download(s.api, s.blob, s.parts, s.size, () => onProgress?.({ done: ++done, total: s.parts }));
  if ((await digest(bytes)) !== s.info.hash) throw new SyncError('ozet', 0);
  const now = Date.now();
  const meta: DocMeta = { id: newDocId(), name: s.info.name, size: bytes.byteLength, createdAt: now, updatedAt: now, kind: s.info.kind, folderId };
  await saveDoc(meta, bytes);
  return meta.id;
}

export function shareErrorText(err: unknown): string {
  const e = err as SyncError;
  if (e?.code === 'ag') return __('Sunucuya ulaşılamadı. İnternet bağlantını denetle.');
  if (e?.status === 410 || e?.status === 404 || e?.code === 'grup-yok' || e?.code === 'sure-doldu') return __('Bu bağlantının süresi dolmuş ya da paylaşan kişi kaldırmış.');
  if (e?.code === 'jeton') return __('Bağlantı doğrulanamadı. Tamamını kopyaladığından emin ol.');
  if (e?.code === 'sunucu-eski') return __('Eşitleme sunucusu eski sürümde; paylaşım bağlantısı için sunucunun yeniden kurulması gerekiyor (GitHub → Actions → “Eşitleme sunucusu” → Run workflow).');
  if (e?.code === 'kota') return __('Sunucudaki yer doldu.');
  if (e?.code === 'ozet') return __('İndirilen belge bozuk geldi. Yeniden dene.');
  if (e?.code === 'sunucu-yok') return __('Sunucu ayarlanmamış.');
  return __('Bir sorun çıktı ({0})', [e?.code ?? String(err)]);
}
