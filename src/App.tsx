// Tura Belge — uygulama kabuğu
// SPDX-License-Identifier: AGPL-3.0-or-later
import { Fragment, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Home } from './components/Home';
import { BrandMark } from './components/Brand';
import {
  deleteDoc,
  deleteFolder,
  listFolders,
  moveDocToFolder,
  saveFolder,
  type Folder,
  findDocByHandle,
  getHandle,
  getMeta,
  listDocs,
  loadDocBytes,
  newDocId,
  saveDoc,
  saveHandle,
  storageAvailable,
  type DocMeta,
} from './lib/storage';
import { baseName, canLinkFiles, ensurePermission, handleModified, isMarkdownName, onLaunchFiles, pickPdfHandle, PickCancelled, readHandle } from './lib/fileLink';
import type { DocKind } from './lib/storage';
import { nextCover } from './components/Notebook';
import type { ViewerDoc } from './lib/viewerConfig';
import { ToolHost, type PdfInput, type ToolHostApi } from './tools/host';
import { __, useLang } from './i18n';
import { TEX_ENABLED } from './config';
import { isNative } from './lib/native';
import { isZipBytes, officeType } from './office/detect';
import { importOffice, knownCopy, OfficeError, officeKey, rememberCopy, type Imported } from './office/importOffice';
import { getConf, onSyncChanged, setOpenDoc, startAutoSync, syncNow } from './sync/engine';
import { SplitView } from './components/SplitView';

// PDF motoru ve araçlar büyük olduğu için yalnızca gerektiğinde yüklenir.
const Editor = lazy(() => import('./components/Editor').then((m) => ({ default: m.Editor })));
const ToolsView = lazy(() => import('./tools/ToolsView').then((m) => ({ default: m.ToolsView })));
// Mobil uygulamada LaTeX yalnızca web sitesinde çalışır: düzenleyici kodu pakete hiç girmez
const NATIVE_BUILD = import.meta.env.MODE === 'native';
const TexOnWeb = lazy(() => import('./tex/TexOnWeb').then((m) => ({ default: m.TexOnWeb })));
const TexHome = NATIVE_BUILD ? TexOnWeb : lazy(() => import('./tex/TexHome').then((m) => ({ default: m.TexHome })));
const TexEditor = NATIVE_BUILD ? null : lazy(() => import('./tex/TexEditor').then((m) => ({ default: m.TexEditor })));
const MdEditor = lazy(() => import('./md/MdEditor').then((m) => ({ default: m.MdEditor })));
const SheetEditor = lazy(() => import('./office/SheetEditor').then((m) => ({ default: m.SheetEditor })));
const DocPicker = lazy(() => import('./components/DocPicker').then((m) => ({ default: m.DocPicker })));
const NotebookDialog = lazy(() => import('./components/PageDialogs').then((m) => ({ default: m.NotebookDialog })));
const AssistantPage = lazy(() => import('./ai/AssistantPage').then((m) => ({ default: m.AssistantPage })));

const isPdfBytes = (bytes: ArrayBuffer) => new TextDecoder('latin1').decode(new Uint8Array(bytes.slice(0, 1024))).includes('%PDF');
/** Metin dosyası mı (Markdown): ilk bölümde boş bayt yok ve UTF-8 olarak okunabiliyor */
const isTextBytes = (bytes: ArrayBuffer) => {
  const head = new Uint8Array(bytes.slice(0, 4096));
  if (head.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(head.slice(0, Math.max(0, head.length - 4)));
    return true;
  } catch {
    return false;
  }
};

type Route =
  | { view: 'home' }
  | { view: 'tools'; tool: string | null }
  | { view: 'tex'; project: string | null }
  | { view: 'ai'; folder: string | null };

/** Paylaşım bağlantısıyla açıldıysa (#al=KOD) kodu alır ve adres çubuğundan siler (geçmişte kalmasın) */
function takeShareCode(): string | null {
  const m = /^#(?:.*&)?al=([0-9A-Za-z-]{16,40})/.exec(location.hash);
  if (!m) return null;
  history.replaceState(null, '', location.pathname + location.search);
  return m[1];
}

// Yalnızca düz "#ad" biçimi kullanılır (Claude yapıt görünümüyle de uyumlu)
function parseHash(): Route {
  const h = decodeURIComponent(location.hash.replace(/^#/, ''));
  if (h === 'araclar') return { view: 'tools', tool: null };
  if (h.startsWith('arac-')) return { view: 'tools', tool: h.slice(5) };
  // LaTeX web sitesinde çalışır; mobil uygulamada LaTeX sayfası siteye yönlendirir
  if (h === 'tex' || h.startsWith('tex-')) return TEX_ENABLED ? { view: 'tex', project: h === 'tex' || isNative() ? null : h.slice(4) } : { view: 'tools', tool: null };
  if (h === 'asistan') return { view: 'ai', folder: null };
  if (h.startsWith('asistan-')) return { view: 'ai', folder: h.slice(8) };
  return { view: 'home' };
}

const AUTHOR = 'Ben';

/**
 * Tarayıcı, yer darlığında sitelerin verisini kendiliğinden silebilir ("en iyi çaba" depolama).
 * Kitaplıktaki belgeler silinmesin diye ilk kayıtta kalıcı depolama istenir (Chrome kurulu uygulamada sormadan verir).
 */
let persistAsked = false;
function askPersistentStorage() {
  if (persistAsked) return;
  persistAsked = true;
  void navigator.storage
    ?.persisted?.()
    .then((on) => (on ? true : navigator.storage.persist?.()))
    .catch(() => undefined);
}
const MAX_MB = 200;

function Loading({ text }: { text: string }) {
  return (
    <div className="loading">
      <BrandMark size={48} />
      <p>{text}</p>
    </div>
  );
}

export default function App() {
  const lang = useLang();
  const [docs, setDocs] = useState<DocMeta[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [storageOk, setStorageOk] = useState<boolean | null>(null);
  const [current, setCurrent] = useState<ViewerDoc | null>(null);
  // Yan yana ikinci belge (sağda / altta) ve onu seçme penceresi
  const [side, setSide] = useState<ViewerDoc | null>(null);
  const [pickSide, setPickSide] = useState<false | 'liste' | 'defter'>(false);
  // Önce paylaşım kodu alınır (adres çubuğundan silinir), sonra sayfa belirlenir
  const [incomingShare, setIncomingShare] = useState<string | null>(takeShareCode);
  const [route, setRoute] = useState<Route>(parseHash);
  const [preset, setPreset] = useState<PdfInput | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Belgeden bir araca geçildiyse "Belgeye dön" için belgenin o anki hâli
  const [returnDoc, setReturnDoc] = useState<{ doc: ViewerDoc; bytes: ArrayBuffer } | null>(null);

  const currentRef = useRef(current);
  const sideRef = useRef(side);
  useEffect(() => {
    currentRef.current = current;
    sideRef.current = side;
  });

  const refresh = useCallback(async () => {
    try {
      const [d, f] = await Promise.all([listDocs(), listFolders()]);
      setDocs(d);
      setFolders(f);
    } catch {
      setDocs([]);
    }
  }, []);

  const onMove = async (docId: string, folderId: string | undefined) => {
    await moveDocToFolder(docId, folderId);
    void refresh();
  };
  const onCreateFolder = async (name: string) => {
    const folder: Folder = { id: `f-${Date.now().toString(36)}`, name, createdAt: Date.now() };
    await saveFolder(folder);
    await refresh();
    return folder;
  };
  const onRenameFolder = async (folder: Folder, name: string) => {
    await saveFolder({ ...folder, name });
    void refresh();
  };
  const onDeleteFolder = async (folder: Folder) => {
    await deleteFolder(folder.id);
    void refresh();
  };

  useEffect(() => {
    storageAvailable().then((ok) => {
      setStorageOk(ok);
      if (ok) {
        void refresh();
        // Cihazlar arası eşitleme (kod girilmişse): açılışta, internet gelince, uygulama öne gelince
        startAutoSync();
      }
    });
    const offSync = onSyncChanged(() => void refresh());
    const onHash = () => {
      const code = takeShareCode();
      if (code) setIncomingShare(code);
      setRoute(parseHash());
    };
    window.addEventListener('hashchange', onHash);
    return () => {
      window.removeEventListener('hashchange', onHash);
      offSync();
    };
  }, [refresh]);

  // Açık belgeye başka cihazdan gelen değişiklik uygulanmaz; belge kapanınca eşitlenir
  // Açık LaTeX projesi de "açık belge" sayılır (düzenlerken başka cihazdan gelen sürüm üstüne yazılmasın)
  const openId = current?.id ?? (route.view === 'tex' ? route.project : null);
  const sideId = side?.id ?? null;
  useEffect(() => {
    setOpenDoc([openId, sideId]);
    if (!openId && !sideId) void getConf().then((c) => c && syncNow());
  }, [openId, sideId]);

  // Belge daha hızlı açılsın: düzenleyici kodu boşta beklerken önceden yüklenir
  useEffect(() => {
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    const run = () => {
      void import('./components/Editor').catch(() => undefined);
      void import('./md/MdEditor').catch(() => undefined);
    };
    const t = w.requestIdleCallback ? w.requestIdleCallback(run, { timeout: 4000 }) : window.setTimeout(run, 2000);
    return () => {
      if (!w.requestIdleCallback) window.clearTimeout(t);
    };
  }, []);

  // Ana ekrana dönülünce "Belgeye dön" bağlantısı unutulur
  useEffect(() => {
    if (route.view === 'home') setReturnDoc(null);
  }, [route.view]);

  const navigate = useCallback((hash: string) => {
    if (hash) {
      if (location.hash !== `#${hash}`) location.hash = hash;
    } else if (location.hash) {
      history.pushState(null, '', location.pathname + location.search);
    }
    setRoute(parseHash());
    window.scrollTo(0, 0);
  }, []);

  interface OpenOpts {
    id?: string;
    persist?: boolean;
    handle?: FileSystemFileHandle;
    fileModified?: number;
    dirty?: boolean;
    startPage?: number;
    startMode?: string;
    /** Yeni belge kitaplıkta bu klasöre konur */
    folderId?: string;
    /** Belge türü; verilmezse içerikten anlaşılır */
    kind?: DocKind;
    /** Açılınca gösterilecek bilgi */
    notice?: string;
    /** Yan yana görünümde ikinci bölmede aç */
    pane?: 'side';
  }
  const openBytes = useCallback(
    async (name: string, bytes: ArrayBuffer, opts: OpenOpts = {}) => {
      const { id = newDocId(), persist = true, handle, fileModified, dirty, startPage, startMode, folderId, notice, pane } = opts;
      // Belge öteki bölmede zaten açıksa ikinci kez açılmaz (iki düzenleyici aynı belgeye yazmasın)
      if (id === (pane === 'side' ? currentRef.current?.id : sideRef.current?.id)) return;
      const kind: DocKind | null = isPdfBytes(bytes) ? 'pdf' : opts.kind === 'md' && isTextBytes(bytes) ? 'md' : opts.kind === 'sheet' && isZipBytes(bytes) ? 'sheet' : null;
      if (!kind) {
        setError(__('Bu dosya açılamadı. Tura Belge PDF, Markdown, Word (.docx), Excel (.xlsx, .csv) ve PowerPoint (.pptx) dosyalarını açar.'));
        return;
      }
      setError(null);
      if (persist && storageOk) {
        const prev = await getMeta(id).catch(() => undefined);
        const now = Date.now();
        await saveDoc(
          {
            id,
            name,
            size: bytes.byteLength,
            createdAt: prev?.createdAt ?? now,
            updatedAt: now,
            linkedFile: handle?.name ?? prev?.linkedFile,
            fileModified: fileModified ?? prev?.fileModified,
            folderId: prev?.folderId ?? folderId,
            kind,
            cover: prev?.cover ?? nextCover(),
          },
          bytes.slice(0),
        );
        if (handle) await saveHandle(id, handle);
        void refresh();
      }
      setReturnDoc(null);
      (pane === 'side' ? setSide : setCurrent)((c) => ({ id, name, bytes, handle, fileModified, dirty, startPage, startMode, kind, notice, rev: (c?.id === id ? (c.rev ?? 0) : 0) + 1 }));
    },
    [storageOk, refresh],
  );

  /** Cihazdaki bir dosyayı (OneDrive klasörü vb.) bağlı olarak açar */
  const openHandle = useCallback(
    async (handle: FileSystemFileHandle, ask: boolean, folderId?: string) => {
      if (!(await ensurePermission(handle, 'read', ask))) {
        setError(__('“{0}” dosyasını okumak için izin verilmedi.', [handle.name]));
        return;
      }
      const file = await readHandle(handle);
      // Word, Excel, PowerPoint: kitaplıkta bir kopyaya çevrilir, asıl dosyaya yazılmaz
      if (officeType(handle.name)) {
        await openOffice(handle.name, file.bytes, folderId, file.modified);
        return;
      }
      // Yazma iznini hemen iste (tıklamanın hemen ardındaysak tarayıcı sorar)
      if (ask) await ensurePermission(handle, 'readwrite', true);
      const existing = storageOk ? await findDocByHandle(handle) : null;
      await openBytes(baseName(file.name), file.bytes, {
        id: existing ?? newDocId(),
        handle,
        fileModified: file.modified,
        folderId,
        kind: isMarkdownName(handle.name) ? 'md' : 'pdf',
      });
    },
    [openBytes, storageOk],
  );

  const onPickFile = async (folderId?: string) => {
    setBusy(true);
    try {
      await openHandle(await pickPdfHandle(), true, folderId);
    } catch (err) {
      if (!(err instanceof PickCancelled)) {
        console.error(err);
        setError(__('Dosya açılamadı.'));
      }
    } finally {
      setBusy(false);
    }
  };

  const onDropHandle = async (handle: FileSystemFileHandle, folderId?: string) => {
    setBusy(true);
    try {
      await openHandle(handle, true, folderId);
    } catch (err) {
      console.error(err);
      setError(__('Dosya açılamadı.'));
    } finally {
      setBusy(false);
    }
  };

  // Kurulu uygulama "Birlikte aç → Tura Belge" ile açıldıysa
  useEffect(() => {
    if (storageOk === null) return;
    onLaunchFiles((h) => void openHandle(h, false));
  }, [storageOk, openHandle]);

  const onOpenFile = async (file: File, folderId?: string) => {
    if (file.size > MAX_MB * 1024 * 1024) {
      setError(__('Dosya çok büyük (en fazla {0} MB).', [MAX_MB]));
      return;
    }
    setBusy(true);
    try {
      if (officeType(file.name)) await openOffice(file.name, await file.arrayBuffer(), folderId, file.lastModified);
      else await openBytes(baseName(file.name), await file.arrayBuffer(), { folderId, kind: isMarkdownName(file.name) ? 'md' : 'pdf' });
    } catch (err) {
      console.error(err);
      setError(__('Dosya okunamadı.'));
    } finally {
      setBusy(false);
    }
  };

  const onOpenStored = async (meta: DocMeta, startPage?: number, pane?: 'side') => {
    setBusy(true);
    try {
      const handle = await getHandle(meta.id);
      if (handle && (await ensurePermission(handle, 'read', true))) {
        try {
          // Asıl dosya esas alınır: başka cihazda değiştiyse güncel hâli açılır.
          // Önce yalnızca değiştirilme zamanına bakılır; değişmediyse bu cihazdaki kopya açılır
          // (mobilde dosyanın tamamını her açılışta yeniden okumak büyük PDF'lerde yavaştı).
          const [modified, stored] = await Promise.all([handleModified(handle), loadDocBytes(meta.id)]);
          await ensurePermission(handle, 'readwrite', true);
          // Bu cihazdaki kopyada asıl dosyaya yazılmamış değişiklik varsa o açılır (çıkarken dosyaya yazılır)
          if (stored && (modified === meta.fileModified || meta.fileBehind)) {
            await openBytes(meta.name, stored, { id: meta.id, handle, fileModified: modified, persist: false, kind: meta.kind, startPage, dirty: !!meta.fileBehind, pane });
            return;
          }
          const file = await readHandle(handle);
          await openBytes(meta.name, file.bytes, { id: meta.id, handle, fileModified: file.modified, kind: meta.kind, startPage, pane });
          return;
        } catch {
          setError(__('“{0}” asıl konumunda bulunamadı (taşınmış ya da silinmiş olabilir); bu tarayıcıdaki kopya açıldı.', [meta.linkedFile ?? meta.name]));
        }
      }
      const bytes = await loadDocBytes(meta.id);
      if (!bytes) throw new Error('missing');
      await openBytes(meta.name, bytes, { id: meta.id, persist: false, kind: meta.kind, startPage, pane });
    } catch {
      setError(__('Belge bu tarayıcıda bulunamadı.'));
      void refresh();
    } finally {
      setBusy(false);
    }
  };

  // ---------------------------------------------------------------- Office dosyaları
  const officeError = (fileName: string, err: unknown) => {
    const code = err instanceof OfficeError ? err.code : 'broken';
    setError(
      code === 'legacy'
        ? __('“{0}” eski Office biçiminde (.doc, .xls, .ppt). Dosyayı Word, Excel ya da PowerPoint’te açıp “Farklı kaydet” ile .docx, .xlsx ya da .pptx olarak kaydet, sonra yeniden dene.', [fileName])
        : code === 'empty'
          ? __('“{0}” içinde aktarılacak yazı bulunamadı.', [fileName])
          : __('“{0}” açılamadı. Dosya bozuk ya da parolalı olabilir.', [fileName]),
    );
  };
  const officeNotice = (r: Imported) => {
    if (r.note === 'docx') return __('Word belgesi düzenlenebilir not olarak açıldı; asıl dosya değişmez. Word olarak geri almak için İndir menüsünden Word’ü seç.');
    if (r.note?.startsWith('pptx')) {
      const hidden = Number(r.note.split(':')[1] ?? 0);
      return hidden
        ? __('Sunu PDF olarak açıldı (her slayt bir sayfa); {0} gizli slayt atlandı. Kalemle not alabilir, ders kaydı yapabilirsin.', [hidden])
        : __('Sunu PDF olarak açıldı (her slayt bir sayfa). Kalemle not alabilir, ders kaydı yapabilirsin.');
    }
    return __('Tablo açıldı; değişiklikler kitaplıktaki kopyaya kaydedilir. Excel dosyası için İndir’e bas.');
  };
  /** Word, Excel, PowerPoint ve CSV: kitaplıkta bir kopyaya çevrilip açılır (asıl dosya değişmez) */
  async function openOffice(fileName: string, bytes: ArrayBuffer, folderId?: string, modified?: number) {
    const key = officeKey(fileName, bytes.byteLength, modified);
    const known = storageOk ? knownCopy(key) : undefined;
    if (known) {
      const meta = await getMeta(known).catch(() => undefined);
      if (meta) {
        await onOpenStored(meta);
        return;
      }
    }
    try {
      const r = await importOffice(fileName, bytes);
      const id = newDocId();
      await openBytes(r.name, r.bytes, { id, kind: r.kind, folderId, notice: officeNotice(r) });
      if (storageOk) rememberCopy(key, id);
    } catch (err) {
      officeError(fileName, err);
    }
  }
  /** Boş bir el yazısı defteri: oluşturulur ve kalem açık olarak açılır */
  const onNewNotebook = async (o: { name: string; size: 'a4' | 'a4-yatay' | 'a5' | 'letter'; pattern: 'duz' | 'cizgili' | 'kareli' | 'noktali'; color: string; count: number }, folderId?: string, pane?: 'side') => {
    setBusy(true);
    try {
      const { newNotebook } = await import('./lib/pageEdit');
      await openBytes(o.name, await newNotebook({ ...o, title: o.name }), { kind: 'pdf', folderId, startMode: 'kalem', pane });
    } catch (err) {
      console.error(err);
      setError(__('Defter oluşturulamadı.'));
    } finally {
      setBusy(false);
    }
  };
  /** Boş bir tablo açar */
  const onNewSheet = async (folderId?: string) => {
    const { newWorkbook, saveWorkbook } = await import('./office/sheet');
    await openBytes(__('Yeni tablo'), await saveWorkbook(await newWorkbook()), { kind: 'sheet', folderId });
  };

  /** Asistanın gösterdiği kaynağı açar (PDF'te o sayfada, notta o bölümde) */
  const openDocAt = async (t: { docId: string; n: number }) => {
    const meta = await getMeta(t.docId).catch(() => undefined);
    if (!meta) {
      setError(__('Belge bu tarayıcıda bulunamadı.'));
      return;
    }
    await onOpenStored(meta, t.n);
  };

  /** Asistan sohbetini Markdown notu olarak kitaplığa ekler (açmadan) */
  const saveNote = async (name: string, text: string, folderId?: string) => {
    if (!storageOk) throw new Error('storage');
    const bytes = new TextEncoder().encode(text).buffer as ArrayBuffer;
    const now = Date.now();
    await saveDoc({ id: newDocId(), name, size: bytes.byteLength, createdAt: now, updatedAt: now, folderId, kind: 'md', cover: nextCover() }, bytes);
    void refresh();
  };

  // Düzenleyicideki "Yeni sürümü aç": asıl dosyanın güncel hâlini yükler
  const onReloadFromFile = async (doc: ViewerDoc, pane?: 'side') => {
    if (!doc.handle) return;
    try {
      const file = await readHandle(doc.handle);
      await openBytes(doc.name, file.bytes, { id: doc.id, handle: doc.handle, fileModified: file.modified, kind: doc.kind, pane });
    } catch {
      setError(__('Asıl dosya okunamadı.'));
    }
  };

  const onDelete = async (meta: DocMeta) => {
    await deleteDoc(meta.id);
    // Asistanın bu belge için tuttuğu yazı önbelleği ve sohbeti de silinir
    void import('./ai/sources').then((m) => m.forgetDocText(meta.id)).catch(() => undefined);
    void import('./search/library').then((m) => m.forgetIndex(meta.id)).catch(() => undefined);
    void import('./ai/chats').then((m) => m.saveChat(`doc:${meta.id}`, [])).catch(() => undefined);
    void refresh();
  };

  const onPersist = useCallback(async (doc: ViewerDoc, bytes: ArrayBuffer, fileModified?: number, fileBehind?: boolean) => {
    askPersistentStorage();
    const prev = await getMeta(doc.id).catch(() => undefined);
    const now = Date.now();
    await saveDoc(
      {
        id: doc.id,
        name: doc.name,
        size: bytes.byteLength,
        createdAt: prev?.createdAt ?? now,
        updatedAt: now,
        linkedFile: doc.handle?.name ?? prev?.linkedFile,
        fileModified: fileModified ?? prev?.fileModified,
        fileBehind: fileBehind || undefined,
        folderId: prev?.folderId,
        kind: doc.kind ?? prev?.kind,
        cover: prev?.cover,
      },
      bytes,
    );
  }, []);

  // Belgedeki "Sayfalar" ve "PDF araçları" sekmeleri: belgeyi ilgili araca taşır
  const onOrganize = (doc: ViewerDoc, bytes: ArrayBuffer, tool = 'sayfalar') => {
    setPreset({ name: doc.name, bytes, docId: storageOk ? doc.id : undefined });
    setCurrent(null);
    setReturnDoc({ doc: { ...doc, dirty: false }, bytes });
    navigate(`arac-${tool}`);
    void refresh();
  };

  /** Markdown metnini yeni not olarak kitaplığa ekleyip açar */
  const openMarkdown = useCallback(
    async (name: string, text: string, folderId?: string) => {
      await openBytes(name, new TextEncoder().encode(text).buffer as ArrayBuffer, { kind: 'md', folderId, dirty: false });
    },
    [openBytes],
  );
  const onNewNote = (folderId?: string) => void openMarkdown(__('Yeni not'), '', folderId);

  // Çok sayıda PDF bırakıldıysa hepsi kitaplığa eklenir (açılmaz)
  const onAddFiles = async (files: File[], folderId?: string) => {
    if (!storageOk) {
      if (files[0]) await onOpenFile(files[0], folderId);
      return;
    }
    setBusy(true);
    let added = 0;
    try {
      for (const f of files) {
        if (f.size > MAX_MB * 1024 * 1024) continue;
        let bytes = await f.arrayBuffer();
        let name = baseName(f.name);
        let kind: DocKind | null = isPdfBytes(bytes) ? 'pdf' : isMarkdownName(f.name) && isTextBytes(bytes) ? 'md' : null;
        const key = officeKey(f.name, bytes.byteLength, f.lastModified);
        const office = !!officeType(f.name);
        if (office) {
          if (knownCopy(key) && (await getMeta(knownCopy(key)!).catch(() => undefined))) {
            added++;
            continue;
          }
          try {
            const r = await importOffice(f.name, bytes);
            ({ bytes, name, kind } = r);
          } catch {
            continue;
          }
        }
        if (!kind) continue;
        const now = Date.now();
        const id = newDocId();
        await saveDoc({ id, name, size: bytes.byteLength, createdAt: now, updatedAt: now, folderId, kind, cover: nextCover() }, bytes);
        if (office) rememberCopy(key, id);
        added++;
      }
      setError(added < files.length ? __('{0} dosya açılamadığı ya da çok büyük olduğu için eklenmedi.', [files.length - added]) : null);
    } finally {
      setBusy(false);
      void refresh();
    }
  };

  const host = useMemo<ToolHostApi>(
    () => ({
      storageOk: !!storageOk,
      docs,
      loadStored: async (meta) => {
        const bytes = await loadDocBytes(meta.id);
        if (!bytes) throw new Error(__('Belge bulunamadı'));
        return { name: meta.name, bytes, docId: meta.id };
      },
      openInEditor: async (name, bytes, replaceId) => {
        const handle = replaceId ? await getHandle(replaceId) : undefined;
      const meta = replaceId ? await getMeta(replaceId) : undefined;
      await openBytes(name, bytes, { id: replaceId ?? newDocId(), handle, fileModified: meta?.fileModified, dirty: !!replaceId });
      },
      saveToDocs: async (name, bytes) => {
        const now = Date.now();
        await saveDoc({ id: newDocId(), name, size: bytes.byteLength, createdAt: now, updatedAt: now, cover: nextCover() }, bytes);
        void refresh();
      },
      goTool: (id) => navigate(id ? `arac-${id}` : 'araclar'),
      preset,
      clearPreset: () => setPreset(null),
      openMarkdown: (name, text) => openMarkdown(name, text),
      newNote: () => onNewNote(),
      backToDoc: returnDoc
        ? () => {
            const { doc, bytes } = returnDoc;
            void openBytes(doc.name, bytes, {
              id: doc.id,
              handle: doc.handle,
              fileModified: doc.fileModified,
              persist: false,
              startPage: doc.startPage,
              startMode: doc.startMode,
            });
          }
        : undefined,
    }),
    [storageOk, docs, openBytes, refresh, navigate, preset, returnDoc, openMarkdown], // eslint-disable-line react-hooks/exhaustive-deps
  );

  /** Bölmedeki belgenin düzenleyicisi. Yan yana açıkken her bölme kendi belgesini ayrı kaydeder. */
  const renderDoc = (d: ViewerDoc, pane: 'main' | 'side') => {
    const isSide = pane === 'side';
    const split = !!(current && side);
    const set = isSide ? setSide : setCurrent;
    const rename = (name: string) => set((c) => (c ? { ...c, name } : c));
    // Bölmeyi kapat: ikinci bölme kapanınca tek belgeye dönülür; ana bölme kapanınca ikinci belge tek başına kalır
    const close = () => {
      if (isSide) setSide(null);
      else if (side) {
        setCurrent(side);
        setSide(null);
      } else {
        setCurrent(null);
        navigate('');
      }
      void refresh();
    };
    const openPdf = async (name: string, bytes: ArrayBuffer, folderId?: string) => {
      const id = newDocId();
      await openBytes(name, bytes, { kind: 'pdf', id, folderId, pane: isSide ? 'side' : undefined });
      return storageOk ? id : undefined;
    };
    const splitProps = {
      onSplit: !split && storageOk ? () => setPickSide('liste') : undefined,
      inSplit: split,
    };
    if (d.kind === 'sheet')
      return (
        <Suspense fallback={<Loading text={__('Tablo açılıyor…')} />}>
          <SheetEditor key={`${d.id}:${d.rev ?? 0}`} doc={d} storageOk={!!storageOk} onPersist={onPersist} onRename={rename} onClose={close} onOpenPdf={openPdf} {...splitProps} />
        </Suspense>
      );
    if (d.kind === 'md')
      return (
        <Suspense fallback={<Loading text={__('Not açılıyor…')} />}>
          <MdEditor
            key={`${d.id}:${d.rev ?? 0}`}
            doc={d}
            storageOk={!!storageOk}
            onPersist={onPersist}
            onRename={rename}
            onClose={close}
            onOpenPdf={openPdf}
            onOpenStoredId={async (id) => {
              const meta = await getMeta(id).catch(() => undefined);
              if (!meta) return false;
              await onOpenStored(meta, undefined, isSide ? 'side' : undefined);
              return true;
            }}
            onOpenDocAt={(t) => void openDocAt(t)}
            onSaveNote={saveNote}
            {...splitProps}
          />
        </Suspense>
      );
    return (
      <Suspense fallback={<Loading text={__('Düzenleyici hazırlanıyor…')} />}>
        <Editor
          key={`${d.id}:${d.rev ?? 0}`}
          doc={d}
          storageOk={!!storageOk}
          author={AUTHOR}
          onPersist={onPersist}
          onRename={rename}
          onClose={close}
          onOrganize={(doc, bytes, tool) => {
            // Araçlara geçerken yan yana görünüm kapanır (öteki belge kaydedilmiş hâliyle kitaplıkta kalır)
            setSide(null);
            if (isSide) setCurrent(null);
            onOrganize(doc, bytes, tool);
          }}
          onReplace={(doc, bytes) =>
            openBytes(doc.name, bytes, {
              id: doc.id,
              handle: doc.handle,
              fileModified: doc.fileModified,
              dirty: true,
              startPage: doc.startPage,
              startMode: doc.startMode,
              pane: isSide ? 'side' : undefined,
            })
          }
          onOpenMarkdown={(name, text) => openMarkdown(name, text)}
          onReloadFromFile={(doc) => onReloadFromFile(doc, isSide ? 'side' : undefined)}
          onOpenDocAt={(t) => void openDocAt(t)}
          onSaveNote={saveNote}
          {...splitProps}
        />
      </Suspense>
    );
  };

  let body;
  if (current) {
    // Belgeler her zaman aynı kapta, kimlikleriyle çizilir: ikinci bölme kapanınca öteki düzenleyici yeniden kurulmaz
    const panes = [current, side].filter((x): x is ViewerDoc => !!x);
    body = (
      <SplitView
        panes={panes.map((d) => ({ key: d.id, node: renderDoc(d, d === side ? 'side' : 'main') }))}
        picker={
          pickSide === 'liste' ? (
            <Suspense fallback={null}>
              <DocPicker
                docs={docs.filter((x) => x.id !== current.id)}
                onCancel={() => setPickSide(false)}
                onPick={(meta) => {
                  setPickSide(false);
                  void onOpenStored(meta, undefined, 'side');
                }}
                onNewNotebook={() => setPickSide('defter')}
                onNewNote={() => {
                  setPickSide(false);
                  void openBytes(__('Yeni not'), new ArrayBuffer(0), { kind: 'md', dirty: false, pane: 'side' });
                }}
              />
            </Suspense>
          ) : pickSide === 'defter' ? (
            <Suspense fallback={null}>
              <NotebookDialog
                onCancel={() => setPickSide(false)}
                onSubmit={(o) => {
                  setPickSide(false);
                  void onNewNotebook(o, undefined, 'side');
                }}
              />
            </Suspense>
          ) : null
        }
      />
    );
  } else if (route.view === 'tools') {
    body = (
      <Suspense fallback={<Loading text={__('Araçlar hazırlanıyor…')} />}>
        <ToolsView toolId={route.tool} onNavigate={navigate} />
      </Suspense>
    );
  } else if (route.view === 'ai') {
    body = (
      <Suspense fallback={<Loading text={__('Asistan hazırlanıyor…')} />}>
        <AssistantPage
          key={route.folder ?? 'all'}
          folderId={route.folder}
          folders={folders}
          docs={docs}
          storageOk={!!storageOk}
          onNavigate={navigate}
          onJump={(t) => void openDocAt(t)}
          onSaveNote={saveNote}
        />
      </Suspense>
    );
  } else if (route.view === 'tex') {
    body = (
      <Suspense fallback={<Loading text={__('LaTeX düzenleyici hazırlanıyor…')} />}>
        {route.project && TexEditor ? <TexEditor key={route.project} projectId={route.project} onNavigate={navigate} /> : <TexHome onNavigate={navigate} />}
      </Suspense>
    );
  } else {
    body = (
      <Home
        docs={docs}
        storageOk={storageOk}
        busy={busy}
        error={error}
        onOpenFile={onOpenFile}
        onAddFiles={onAddFiles}
        onNewNote={onNewNote}
        onNewSheet={(f) => void onNewSheet(f)}
        onNewNotebook={(o, f) => void onNewNotebook(o, f)}
        onLibraryChanged={() => void refresh()}
        onPickFile={canLinkFiles() ? onPickFile : undefined}
        onDropHandle={canLinkFiles() ? onDropHandle : undefined}
        onOpenStored={onOpenStored}
        onDelete={onDelete}
        onNavigate={navigate}
        folders={folders}
        onMove={onMove}
        onCreateFolder={onCreateFolder}
        onRenameFolder={onRenameFolder}
        onDeleteFolder={onDeleteFolder}
        onAssistant={(folderId) => navigate(folderId ? `asistan-${folderId}` : 'asistan')}
        incomingShare={storageOk ? incomingShare : null}
        onIncomingDone={() => setIncomingShare(null)}
      />
    );
  }

  // Dil değişince arayüz baştan çizilir (açık belge yokken; dil seçimi üst çubukta)
  return (
    <ToolHost.Provider value={host}>
      <Fragment key={lang}>{body}</Fragment>
    </ToolHost.Provider>
  );
}
