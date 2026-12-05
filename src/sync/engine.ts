// Tura Belge — cihazlar arası eşitleme
// Kitaplıktaki belgeler, klasörler ve (sitede) LaTeX projeleri, aynı eşitleme kodunu kullanan cihazlar arasında taşınır.
// Belgeler cihazda şifrelenip ara depoya bırakılır; öteki cihazlar istedikleri zaman alır.
//
// Döngü: önce çek (başkalarının değişiklikleri uygulanır), sonra gönder (bu cihazın değişiklikleri).
// Aynı belge iki cihazda birden değiştiyse hiçbir şey kaybolmaz: öteki sürüm "çakışan kopya" olarak eklenir.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { createStore, get, set, del } from 'idb-keyval';
import { deleteDoc, deleteFolder, getMeta, listDocs, listFolders, loadDocBytes, newDocId, saveDoc, saveFolder, type DocMeta } from '../lib/storage';
import { isNative } from '../lib/native';
import { __ } from '../i18n';
import { deriveKeys, digest, newCode, normalizeCode, openJson, randomHex, sealJson, formatCode, toB64, fromB64 } from './kod';
import { call, download, PART, serverUrl, SyncError, upload, type Api } from './api';
import { SYNC_URL } from '../config';
export { serverUrl } from './api';
import { deleteProject, getProject, listProjects, newId as newTexId, saveProject, type TexProject } from '../tex/store';

// ------------------------------------------------------------------ durum
export interface SyncConf {
  code: string;
  url: string;
  deviceId: string;
  deviceName: string;
  /** Ortak bilgisayar: çıkışta bu cihazdaki eşitlenmiş kopyalar silinir */
  shared: boolean;
  lastSeq: number;
  lastSync?: number;
  joinedAt: number;
}
interface Rec {
  /** Eşitlendiği andaki imza (içerik özeti + ad + klasör…) */
  sig: string;
  seq: number;
  hash?: string;
  blob?: string | null;
  parts?: number;
  /** Eşitlendiği andaki DocMeta.updatedAt ve boyut (özeti yeniden hesaplamamak için) */
  at?: number;
  size?: number;
}
interface State {
  conf: SyncConf | null;
  recs: Record<string, Rec>;
}

let store: ReturnType<typeof createStore> | null = null;
const idb = () => (store ??= createStore('tura-belge-esitleme', 'durum'));
let stateP: Promise<State> | null = null;
async function load(): Promise<State> {
  stateP ??= get<State>('durum', idb())
    .then((s) => s ?? { conf: null, recs: {} })
    .catch(() => ({ conf: null, recs: {} }));
  return stateP;
}
async function saveState(s: State) {
  stateP = Promise.resolve(s);
  await set('durum', s, idb());
}

export type SyncPhase = 'off' | 'idle' | 'busy' | 'error' | 'offline';
export interface SyncStatus {
  phase: SyncPhase;
  /** Kullanıcıya gösterilecek kısa açıklama */
  msg?: string;
  progress?: { done: number; total: number };
  lastSync?: number;
  /** Son eşitlemede gelen ve giden belge sayısı */
  got?: number;
  sent?: number;
}
let status: SyncStatus = { phase: 'off' };
const listeners = new Set<(s: SyncStatus) => void>();
const changeListeners = new Set<() => void>();
function setStatus(s: Partial<SyncStatus>) {
  status = { ...status, ...s };
  for (const f of listeners) f(status);
}
export const syncStatus = () => status;
export function onSyncStatus(f: (s: SyncStatus) => void) {
  listeners.add(f);
  return () => listeners.delete(f);
}
/** Kitaplıkta bir şey değişti (yeni, güncellenen ya da silinen belge) */
export function onSyncChanged(f: () => void) {
  changeListeners.add(f);
  return () => changeListeners.delete(f);
}
const changed = () => {
  for (const f of changeListeners) f();
};

/** Belge açıkken başka cihazdan gelen değişiklik uygulanmaz (düzenleyici kendi kopyasıyla çalışır) */
let openDocIds = new Set<string>();
/** Açık belgeler (yan yana iki belge açık olabilir) */
export function setOpenDoc(ids: string | null | (string | null)[]) {
  openDocIds = new Set((Array.isArray(ids) ? ids : [ids]).filter((x): x is string => !!x));
}

export async function getConf(): Promise<SyncConf | null> {
  return (await load()).conf;
}

// ------------------------------------------------------------------ üst bilgiler
interface DocInfo {
  t: 'd';
  id: string;
  name: string;
  kind?: DocMeta['kind'];
  folderId?: string;
  cover?: number;
  createdAt: number;
  updatedAt: number;
  size: number;
  hash: string;
  from: string;
}
interface FolderInfo {
  t: 'f';
  id: string;
  name: string;
  createdAt: number;
}
/** LaTeX projesi (dosyaları şifreli içerikte) */
interface TexInfo {
  t: 't';
  id: string;
  name: string;
  updatedAt: number;
  size: number;
  hash: string;
  from: string;
}
type TexJson = Omit<TexProject, 'files'> & { files: Record<string, string | { b64: string }> };
const enc8 = new TextEncoder();
/** Projeyi gönderilecek baytlara çevirir (ikili dosyalar base64) */
function texBytes(p: TexProject): ArrayBuffer {
  const j: TexJson = { ...p, files: Object.fromEntries(Object.entries(p.files).map(([k, v]) => [k, typeof v === 'string' ? v : { b64: toB64(v) }])) };
  return enc8.encode(JSON.stringify(j)).buffer as ArrayBuffer;
}
function texFrom(bytes: ArrayBuffer): TexProject {
  const j = JSON.parse(new TextDecoder().decode(bytes)) as TexJson;
  return { ...j, files: Object.fromEntries(Object.entries(j.files).map(([k, v]) => [k, typeof v === 'string' ? v : fromB64(v.b64)])) };
}
// Proje başına son özet (her eşitlemede tüm projeleri yeniden özetlememek için)
const texHashCache = new Map<string, { at: number; name: string; hash: string; bytes: ArrayBuffer }>();
async function texHash(p: TexProject) {
  const c = texHashCache.get(p.id);
  if (c && c.at === p.updatedAt && c.name === p.name) return c;
  const bytes = texBytes(p);
  const v = { at: p.updatedAt, name: p.name, hash: await digest(bytes), bytes };
  texHashCache.set(p.id, v);
  return v;
}
const texSig = (hash: string, name: string) => `t|${hash}|${name}`;

const docSig = (hash: string, m: { name: string; kind?: string; folderId?: string; cover?: number }) => `${hash}|${m.name}|${m.kind ?? 'pdf'}|${m.folderId ?? ''}|${m.cover ?? ''}`;
const folderSig = (f: { name: string }) => `f|${f.name}`;

interface Item {
  anahtar: string;
  seq: number;
  ust: string | null;
  blob: string | null;
  parca: number | null;
  boyut: number | null;
  silindi: number;
}

// ------------------------------------------------------------------ eşitleme
let running: Promise<void> | null = null;
let again = false;

/** Şimdi eşitle. pushOnly: yalnızca bu cihazın değişikliklerini gönder (ör. uygulama arka plana geçerken) */
export function syncNow(opts: { pushOnly?: boolean } = {}): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        again = false;
        await runOnce(opts.pushOnly ?? false);
      } while (again);
    } finally {
      running = null;
    }
  })();
  return running;
}

let lastPing = 0;
let pingName = '';

async function runOnce(pushOnly: boolean) {
  const state = await load();
  const conf = state.conf;
  if (!conf) return setStatus({ phase: 'off', msg: undefined, progress: undefined });
  const base = serverUrl(conf);
  if (!base) return setStatus({ phase: 'error', msg: __('Eşitleme sunucusu ayarlanmamış') });
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return setStatus({ phase: 'offline', msg: __('İnternet yok; bağlantı gelince eşitlenecek') });
  const api: Api = { base, keys: await deriveKeys(conf.code) };
  setStatus({ phase: 'busy', msg: __('Eşitleniyor…'), progress: undefined });
  let got = 0;
  let sent = 0;
  try {
    // Son görülme (cihaz listesi için); sunucunun günlük istek sınırı için yarım saatte bir
    if (Date.now() - lastPing > 30 * 60_000 || pingName !== conf.deviceName) {
      lastPing = Date.now();
      pingName = conf.deviceName;
      void call(api, '/cihaz', { method: 'POST', body: JSON.stringify({ id: conf.deviceId, ad: await sealJson(api.keys.key, { name: conf.deviceName }, 'cihaz') }) }).catch(() => (lastPing = 0));
    }
    for (let round = 0; round < 4; round++) {
      if (!pushOnly) got += await pull(api, state);
      const r = await push(api, state);
      sent += r.sent;
      if (!r.conflict) break;
      if (pushOnly) break; // önce çekmek gerekiyor; sonraki tam eşitlemede
    }
    conf.lastSync = Date.now();
    await saveState(state);
    setStatus({ phase: 'idle', msg: undefined, progress: undefined, lastSync: conf.lastSync, got, sent });
  } catch (err) {
    await saveState(state).catch(() => undefined);
    const e = err as SyncError;
    console.warn('[Tura Belge] Eşitleme', err);
    const msg =
      e.code === 'ag'
        ? __('Sunucuya ulaşılamadı; bağlantı gelince yeniden denenecek')
        : e.code === 'jeton' || e.code === 'grup-yok'
          ? __('Bu eşitleme kodu artık geçerli değil (kod yenilenmiş ya da grup silinmiş olabilir). Yeni kodla yeniden bağlan.')
          : e.code === 'kota'
            ? __('Eşitleme alanı doldu; büyük belgeleri silip yeniden dene')
            : __('Eşitlenemedi ({0})', [e.code ?? String(err)]);
    setStatus({ phase: e.code === 'ag' ? 'offline' : 'error', msg, progress: undefined });
  }
  if (got) changed();
}

/** Başka cihazların değişikliklerini alıp uygular; uygulanan sayısını döndürür */
async function pull(api: Api, state: State): Promise<number> {
  const conf = state.conf!;
  let n = 0;
  for (;;) {
    const res = await call<{ seq: number; ogeler: Item[]; devam: boolean }>(api, `/degisiklik?sonra=${conf.lastSeq}`);
    for (const it of res.ogeler) {
      // Açık belgeye gelen değişiklik: belge kapanınca alınır (kayıt numarası ilerletilmez)
      if (openDocIds.has(it.anahtar.slice(2)) && (it.anahtar.startsWith('d:') || it.anahtar.startsWith('t:'))) {
        await saveState(state);
        return n;
      }
      if (await applyItem(api, state, it)) n++;
      conf.lastSeq = Math.max(conf.lastSeq, it.seq);
    }
    await saveState(state);
    if (!res.devam) break;
  }
  return n;
}

async function applyItem(api: Api, state: State, it: Item): Promise<boolean> {
  const key = it.anahtar;
  const rec = state.recs[key];
  if (rec && rec.seq >= it.seq) return false; // bu sürüm zaten bizde (kendi gönderdiğimiz)
  const [type, id] = [key[0], key.slice(2)];

  if (type === 'f') {
    const local = (await listFolders()).find((f) => f.id === id);
    const localChanged = !!local && (!rec || folderSig(local) !== rec.sig);
    if (it.silindi) {
      if (local && !localChanged) {
        await deleteFolder(id);
        delete state.recs[key];
        return true;
      }
      // burada değişen klasör kalır; silme kaydının numarası tutulur ki yeniden gönderilebilsin
      if (local) state.recs[key] = { sig: '', seq: it.seq };
      else delete state.recs[key];
      return false;
    }
    const info = await openJson<FolderInfo>(api.keys.key, it.ust!, `ust:${key}`);
    if (localChanged) {
      // iki yerde de yeniden adlandırıldı: bu cihazınki kalır, sonra gönderilir
      state.recs[key] = { sig: folderSig(info), seq: it.seq };
      return false;
    }
    await saveFolder({ id, name: info.name, createdAt: info.createdAt });
    state.recs[key] = { sig: folderSig(info), seq: it.seq };
    return true;
  }

  // LaTeX uygulamada yok (siteye yönlendirir); projeler tablete indirilmez
  if (type === 't') return isNative() ? false : applyTex(api, state, it, id);
  if (type !== 'd') return false;
  const local = await getMeta(id);
  let localSig: string | null = null;
  if (local) {
    const hash = rec && rec.at === local.updatedAt && rec.size === local.size && rec.hash ? rec.hash : await hashDoc(local);
    localSig = hash ? docSig(hash, local) : null;
  }
  const localChanged = !!local && (!rec || localSig !== rec.sig);

  if (it.silindi) {
    // Öteki cihazda silindi: burada değişmediyse silinir; değiştiyse belge kalır (yeniden gönderilir)
    if (local && !localChanged) {
      await deleteDoc(id);
      void import('../ai/sources').then((m) => m.forgetDocText(id)).catch(() => undefined);
      void import('../search/library').then((m) => m.forgetIndex(id)).catch(() => undefined);
      delete state.recs[key];
      return true;
    }
    // Burada değişen belge kalır; silme kaydının numarası tutulur ki yeni hâli gönderilebilsin
    if (local) state.recs[key] = { sig: '', seq: it.seq };
    else delete state.recs[key];
    return false;
  }

  const info = await openJson<DocInfo>(api.keys.key, it.ust!, `ust:${key}`);
  const sig = docSig(info.hash, info);
  if (local && localSig === sig) {
    state.recs[key] = { sig, seq: it.seq, hash: info.hash, blob: it.blob, parts: it.parca ?? 0, at: local.updatedAt, size: local.size };
    return false;
  }
  if (localChanged) {
    // İki cihazda da değişti: bu cihazdaki kalır, ötekinin sürümü yanına kopya olarak eklenir
    await saveConflictCopy(api, info, it);
    state.recs[key] = { sig, seq: it.seq, hash: info.hash, blob: it.blob, parts: it.parca ?? 0 };
    return true;
  }
  // Yalnızca öteki cihazda değişti: buradaki güncellenir
  const sameContent = !!local && !!rec && rec.hash === info.hash;
  const bytes = sameContent ? await loadDocBytes(id) : await fetchBytes(api, it, info);
  if (!bytes) return false;
  const meta: DocMeta = {
    id,
    name: info.name,
    size: bytes.byteLength,
    createdAt: info.createdAt,
    updatedAt: Math.max(info.updatedAt, local?.updatedAt ?? 0) + (local && !sameContent ? 1 : 0),
    folderId: info.folderId,
    kind: info.kind,
    cover: info.cover,
    // Bu cihazda bir dosyaya bağlıysa bağ korunur; dosya, belge açılıp kapanınca güncellenir
    linkedFile: local?.linkedFile,
    fileModified: local?.fileModified,
    fileBehind: local?.linkedFile && !sameContent ? true : local?.fileBehind,
  };
  await saveDoc(meta, bytes);
  if (!sameContent) void import('../ai/sources').then((m) => m.forgetDocText(id)).catch(() => undefined);
  state.recs[key] = { sig, seq: it.seq, hash: info.hash, blob: it.blob, parts: it.parca ?? 0, at: meta.updatedAt, size: meta.size };
  return true;
}

/** Başka cihazdan gelen LaTeX projesi */
async function applyTex(api: Api, state: State, it: Item, id: string): Promise<boolean> {
  const key = it.anahtar;
  const rec = state.recs[key];
  const local = await getProject(id);
  const localSig = local ? texSig((await texHash(local)).hash, local.name) : null;
  const localChanged = !!local && (!rec || localSig !== rec.sig);
  if (it.silindi) {
    if (local && !localChanged) {
      await deleteProject(id);
      delete state.recs[key];
      return true;
    }
    if (local) state.recs[key] = { sig: '', seq: it.seq };
    else delete state.recs[key];
    return false;
  }
  const info = await openJson<TexInfo>(api.keys.key, it.ust!, `ust:${key}`);
  const sig = texSig(info.hash, info.name);
  if (local && localSig === sig) {
    state.recs[key] = { sig, seq: it.seq, hash: info.hash, blob: it.blob, parts: it.parca ?? 0 };
    return false;
  }
  if (!it.blob || !it.parca) return false;
  const bytes = await download(api, it.blob, it.parca, it.boyut ?? info.size);
  if ((await digest(bytes)) !== info.hash) throw new SyncError('ozet', 0);
  const remote = texFrom(bytes);
  if (localChanged) {
    // İki cihazda da değişti: bu cihazdaki kalır, ötekinin sürümü kopya olarak eklenir
    await saveProject({ ...remote, id: newTexId('tex'), name: __('{0} ({1} cihazından)', [remote.name, info.from || __('öteki')]) });
  } else await saveProject(remote);
  state.recs[key] = { sig, seq: it.seq, hash: info.hash, blob: it.blob, parts: it.parca ?? 0 };
  return true;
}

async function fetchBytes(api: Api, it: Item, info: DocInfo): Promise<ArrayBuffer | null> {
  if (!it.blob || !it.parca) return null;
  let done = 0;
  setStatus({ msg: __('“{0}” alınıyor…', [info.name]), progress: { done: 0, total: it.parca } });
  const bytes = await download(api, it.blob, it.parca, it.boyut ?? info.size, () => setStatus({ progress: { done: ++done, total: it.parca! } }));
  if ((await digest(bytes)) !== info.hash) throw new SyncError('ozet', 0);
  return bytes;
}

async function saveConflictCopy(api: Api, info: DocInfo, it: Item) {
  const bytes = await fetchBytes(api, it, info);
  if (!bytes) return;
  const now = Date.now();
  await saveDoc(
    { id: newDocId(), name: __('{0} ({1} cihazından)', [info.name, info.from || __('öteki')]), size: bytes.byteLength, createdAt: now, updatedAt: now, folderId: info.folderId, kind: info.kind, cover: info.cover },
    bytes,
  );
}

const hashCache = new Map<string, string>();
async function hashDoc(m: DocMeta): Promise<string | null> {
  const k = `${m.id}|${m.updatedAt}|${m.size}`;
  const c = hashCache.get(k);
  if (c) return c;
  const bytes = await loadDocBytes(m.id);
  if (!bytes) return null;
  const h = await digest(bytes);
  hashCache.set(k, h);
  return h;
}

/** Bu cihazdaki değişiklikleri gönderir */
async function push(api: Api, state: State): Promise<{ sent: number; conflict: boolean }> {
  const conf = state.conf!;
  let sent = 0;
  let conflict = false;
  const commit = async (key: string, body: Record<string, unknown>, rec: Rec | undefined) => {
    try {
      const r = await call<{ seq: number }>(api, '/kaydet', { method: 'POST', body: JSON.stringify({ anahtar: key, sonra: rec?.seq ?? 0, ...body }) });
      return r.seq;
    } catch (e) {
      if ((e as SyncError).status === 409) {
        conflict = true;
        return null;
      }
      throw e;
    }
  };

  // Klasörler
  const folders = await listFolders();
  for (const f of folders) {
    const key = `f:${f.id}`;
    const rec = state.recs[key];
    const sig = folderSig(f);
    if (rec?.sig === sig) continue;
    const info: FolderInfo = { t: 'f', id: f.id, name: f.name, createdAt: f.createdAt };
    const seq = await commit(key, { ust: await sealJson(api.keys.key, info, `ust:${key}`) }, rec);
    if (seq) {
      state.recs[key] = { sig, seq };
      sent++;
    }
  }

  // Belgeler
  const docs = await listDocs();
  const pending: { m: DocMeta; hash: string; rec?: Rec }[] = [];
  for (const m of docs) {
    const key = `d:${m.id}`;
    const rec = state.recs[key];
    const hash = rec && rec.at === m.updatedAt && rec.size === m.size && rec.hash ? rec.hash : await hashDoc(m);
    if (!hash) continue;
    if (rec?.sig === docSig(hash, m)) continue;
    pending.push({ m, hash, rec });
  }
  const total = pending.reduce((a, p) => a + (p.rec?.hash === p.hash ? 0 : Math.max(1, Math.ceil(p.m.size / PART))), 0);
  let done = 0;
  for (const { m, hash, rec } of pending) {
    const key = `d:${m.id}`;
    let blob = rec?.hash === hash ? rec.blob : null;
    let parts = rec?.hash === hash ? (rec.parts ?? 0) : 0;
    if (!blob) {
      const bytes = await loadDocBytes(m.id);
      if (!bytes) continue;
      setStatus({ msg: __('“{0}” gönderiliyor…', [m.name]), progress: { done, total } });
      ({ blob, parts } = await upload(api, bytes, () => setStatus({ progress: { done: ++done, total } })));
    }
    const info: DocInfo = { t: 'd', id: m.id, name: m.name, kind: m.kind, folderId: m.folderId, cover: m.cover, createdAt: m.createdAt, updatedAt: m.updatedAt, size: m.size, hash, from: conf.deviceName };
    const seq = await commit(key, { ust: await sealJson(api.keys.key, info, `ust:${key}`), blob, parca: parts, boyut: m.size }, rec);
    if (seq) {
      state.recs[key] = { sig: docSig(hash, m), seq, hash, blob, parts, at: m.updatedAt, size: m.size };
      sent++;
      await saveState(state);
    }
  }

  // LaTeX projeleri (sitede yazılanlar; uygulamada da saklanır ki cihazlar arası taşınsın)
  const projects = isNative() ? [] : await listProjects().catch(() => [] as TexProject[]);
  for (const p of projects) {
    const key = `t:${p.id}`;
    const rec = state.recs[key];
    const { hash, bytes } = await texHash(p);
    const sig = texSig(hash, p.name);
    if (rec?.sig === sig) continue;
    let blob = rec?.hash === hash ? rec.blob : null;
    let parts = rec?.hash === hash ? (rec.parts ?? 0) : 0;
    if (!blob) ({ blob, parts } = await upload(api, bytes));
    const info: TexInfo = { t: 't', id: p.id, name: p.name, updatedAt: p.updatedAt, size: bytes.byteLength, hash, from: conf.deviceName };
    const seq = await commit(key, { ust: await sealJson(api.keys.key, info, `ust:${key}`), blob, parca: parts, boyut: bytes.byteLength }, rec);
    if (seq) {
      state.recs[key] = { sig, seq, hash, blob, parts };
      sent++;
      await saveState(state);
    }
  }

  // Bu cihazda silinenler
  const docIds = new Set(docs.map((d) => d.id));
  const folderIds = new Set(folders.map((f) => f.id));
  const texIds = new Set(projects.map((p) => p.id));
  for (const [key, rec] of Object.entries(state.recs)) {
    const id = key.slice(2);
    const gone = key.startsWith('d:') ? !docIds.has(id) : key.startsWith('f:') ? !folderIds.has(id) : key.startsWith('t:') ? !texIds.has(id) : false;
    if (!gone) continue;
    if (rec.sig === '') {
      // sunucuda zaten silinmiş
      delete state.recs[key];
      continue;
    }
    const seq = await commit(key, { silindi: true }, rec);
    if (seq) {
      delete state.recs[key];
      sent++;
    }
  }
  return { sent, conflict };
}

// ------------------------------------------------------------------ grup işlemleri
const defaultName = () => {
  const ua = navigator.userAgent;
  if (/iPad|Tablet|SM-T|MatePad|HarmonyOS/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) return __('Tablet');
  if (/iPhone|Android.*Mobile/i.test(ua)) return __('Telefon');
  return __('Bilgisayar');
};
export const suggestedDeviceName = defaultName;

async function startWith(code: string, deviceName: string, shared: boolean, create: boolean, url?: string) {
  const base = (url || serverUrl()).replace(/\/+$/, '');
  if (!base) throw new SyncError('sunucu-yok', 0);
  const keys = await deriveKeys(code);
  const api: Api = { base, keys };
  if (create) await call(api, '/kur', { method: 'POST' });
  else {
    const d = await call<{ var: boolean }>(api, '/durum', {}, false);
    if (!d.var) throw new SyncError('grup-yok', 404);
    await call(api, '/kur', { method: 'POST' }); // jeton denetimi
  }
  const state: State = {
    conf: { code: formatCode(code), url: base === SYNC_URL.replace(/\/+$/, '') ? '' : base, deviceId: `c-${randomHex(8)}`, deviceName: deviceName.trim() || defaultName(), shared, lastSeq: 0, joinedAt: Date.now() },
    recs: {},
  };
  await saveState(state);
  setStatus({ phase: 'idle', msg: undefined });
}

/** Bu cihazda yeni bir eşitleme grubu kurar ve kodunu döndürür */
export async function createGroup(deviceName: string, shared = false, url?: string): Promise<string> {
  const code = newCode();
  await startWith(code, deviceName, shared, true, url);
  void syncNow();
  return code;
}

/** Başka cihazda oluşturulan koda bağlanır */
export async function joinGroup(code: string, deviceName: string, shared = false, url?: string): Promise<void> {
  await startWith(normalizeCode(code), deviceName, shared, false, url);
  await syncNow();
}

/** Gruptan çıkar. dropLocal: bu cihazdaki eşitlenmiş belgeleri de sil (ortak bilgisayar) */
export async function leaveGroup(dropLocal: boolean): Promise<void> {
  const state = await load();
  if (dropLocal) {
    for (const key of Object.keys(state.recs)) {
      if (key.startsWith('d:')) await deleteDoc(key.slice(2)).catch(() => undefined);
      if (key.startsWith('f:')) await deleteFolder(key.slice(2)).catch(() => undefined);
      if (key.startsWith('t:')) await deleteProject(key.slice(2)).catch(() => undefined);
    }
    changed();
  }
  const conf = state.conf;
  if (conf) {
    const base = serverUrl(conf);
    if (base) {
      const api: Api = { base, keys: await deriveKeys(conf.code) };
      await call(api, `/cihaz/${conf.deviceId}`, { method: 'DELETE' }).catch(() => undefined);
    }
  }
  await saveState({ conf: null, recs: {} });
  await del('durum', idb()).catch(() => undefined);
  stateP = null;
  setStatus({ phase: 'off', msg: undefined, progress: undefined, lastSync: undefined });
}

/** Kodu yeniler: eski grup silinir (eski kodu bilen cihazlar artık erişemez), kitaplık yeni gruba gönderilir */
export async function renewCode(): Promise<string> {
  const state = await load();
  const conf = state.conf;
  if (!conf) throw new SyncError('grup-yok', 0);
  const base = serverUrl(conf);
  const old: Api = { base, keys: await deriveKeys(conf.code) };
  await syncNow(); // son değişiklikler alınsın
  await call(old, '', { method: 'DELETE' }).catch(() => undefined);
  const code = newCode();
  await startWith(code, conf.deviceName, conf.shared, true, conf.url || undefined);
  await syncNow();
  return code;
}

export interface Device {
  id: string;
  name: string;
  at: number;
  me: boolean;
}
export async function listDevices(): Promise<Device[]> {
  const conf = await getConf();
  if (!conf) return [];
  const api: Api = { base: serverUrl(conf), keys: await deriveKeys(conf.code) };
  const r = await call<{ cihazlar: { id: string; ad: string | null; zaman: number }[] }>(api, '/cihaz');
  return Promise.all(
    r.cihazlar.map(async (c) => ({
      id: c.id,
      name: c.ad ? await openJson<{ name: string }>(api.keys.key, c.ad, 'cihaz').then((x) => x.name).catch(() => '?') : '?',
      at: c.zaman,
      me: c.id === conf.deviceId,
    })),
  );
}

export async function setDeviceName(name: string) {
  const state = await load();
  if (!state.conf) return;
  state.conf.deviceName = name.trim() || defaultName();
  await saveState(state);
}

/** Hata kodunu kullanıcı diline çevirir (bağlanma ekranı için) */
export function syncErrorText(err: unknown): string {
  const c = (err as SyncError)?.code;
  if (c === 'ag') return __('Eşitleme sunucusuna ulaşılamadı. İnternet bağlantını denetle.');
  if (c === 'grup-yok') return __('Bu koda bağlı bir eşitleme grubu bulunamadı. Kodu denetle; kod yenilendiyse yenisini gir.');
  if (c === 'jeton') return __('Kod doğrulanamadı.');
  if (c === 'sunucu-yok') return __('Eşitleme sunucusu ayarlanmamış.');
  return __('Bağlanılamadı ({0})', [c ?? String(err)]);
}

// ------------------------------------------------------------------ kendiliğinden eşitleme
let started = false;
/** Uygulama açılınca bir kez çağrılır: açılışta, internet gelince, uygulama öne gelince ve iki dakikada bir eşitler */
export function startAutoSync() {
  if (started || typeof window === 'undefined') return;
  started = true;
  const kick = (pushOnly = false) =>
    void getConf().then((c) => {
      if (c) void syncNow({ pushOnly: pushOnly || openDocIds.size > 0 });
    });
  window.addEventListener('online', () => kick());
  document.addEventListener('visibilitychange', () => kick(document.visibilityState === 'hidden'));
  window.setInterval(() => document.visibilityState === 'visible' && kick(), 120_000);
  void getConf().then((c) => {
    if (c) setStatus({ phase: 'idle', lastSync: c.lastSync });
    kick();
  });
}
