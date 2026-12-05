// Tura Belge — PDF düzenleyici: görüntüleme, not alma, imza, otomatik kayıt, asıl dosyaya geri yazma
// SPDX-License-Identifier: AGPL-3.0-or-later
import { isNative, nativeShare } from '../lib/native';
import { PenLayer } from '../pen/PenLayer';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  PDFViewer,
  type AnnotationEvent,
  type AnnotationPlugin,
  type ExportCapability,
  type ExportPlugin,
  type HistoryPlugin,
  type CommandsPlugin,
  type PluginRegistry,
  type ScrollPlugin,
  type UIPlugin,
  type SignaturePlugin,
  deserializeEntries,
  serializeEntries,
} from '@embedpdf/react-pdf-viewer';
import { buildViewerConfig, type ViewerDoc } from '../lib/viewerConfig';
import { downloadPdf, isEmbedded, pdfFileName } from '../lib/download';
// (biçim dönüştürme: ../convert/exporters)
import { ensurePermission, writeHandle } from '../lib/fileLink';
import { containsFreeText, fixTurkishFreeText } from '../lib/turkishText';
import { whenIdle, writingRecently } from '../lib/activity';
import { addSelectionActions } from '../lib/viewerExtras';
import { installSignatureBgOption } from '../lib/signatureBg';
import { setupDocumentUi, styleViewer, type DocActions } from '../lib/viewerTools';
import { deletePages, insertBlankPages, type BlankPageOptions } from '../lib/pageEdit';
import { ToolError } from '../tools/lib/pdfOps';
import { AddPageDialog, DeletePageDialog } from './PageDialogs';
import { DocTabs } from './DocTabs';
import { NoTextError, exportPdfAs, formatInfo, pdfToMd, type ExportFormat } from '../convert/exporters';
import { downloadFile, safeFileName } from '../lib/download';
import { getMeta, listFolders } from '../lib/storage';
import type { SelectionHandlers } from '../lib/viewerExtras';
import { SparkIcon } from '../ai/SparkIcon';
import { useWide } from '../lib/useMedia';
import { SplitButton } from './SplitButton';
import { MarkupBar } from './MarkupBar';
import { DictatePanel } from './DictatePanel';
import { LessonPanel, lessonBus } from '../replay/LessonPanel';
import { PdfAnnotationSubtype } from '@embedpdf/models';
import { hasContent, noteOf, type NoteRef } from '../notes/noteData';

// Not kartı yalnızca açılınca yüklenir
const NoteCard = lazy(() => import('../notes/NoteCard').then((m) => ({ default: m.NoteCard })));
import type { AskRequest, CurrentDoc, JumpTarget } from '../ai/AssistantPanel';

// Asistan paneli (formül çizimi dahil) yalnızca açılınca yüklenir
const AssistantPanel = lazy(() => import('../ai/AssistantPanel').then((m) => ({ default: m.AssistantPanel })));

// İki sekme: Görüntüle | Not al (not, şekil, sayfa ve belge araçlarının hepsi Not al'da, simge olarak)
const MODES = [
  {
    id: 'mode:view',
    label: N_('Görüntüle'),
    icon: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  },
  {
    id: 'mode:annotate',
    label: N_('Not al'),
    icon: 'M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3',
  },
];
const FILL = { width: '100%', height: '100%' } as const;
/** Bu genişlikten itibaren üst çubuk ile görüntüleyicinin çubuğu tek satır */
const MERGED = 700;

import { BrandMark } from './Brand';
import { __, N_ } from '../i18n';

type SaveState = 'clean' | 'dirty' | 'saving' | 'saved' | 'error' | 'off';
/** Asıl dosyayla bağlantının durumu */
type Link = 'none' | 'ok' | 'need' | 'conflict' | 'external' | 'readonly';

interface EditorProps {
  doc: ViewerDoc;
  storageOk: boolean;
  author: string;
  /** fileBehind: bu cihazdaki kopya asıl dosyadan yeni (asıl dosyaya çıkarken yazılır) */
  onPersist: (doc: ViewerDoc, bytes: ArrayBuffer, fileModified?: number, fileBehind?: boolean) => Promise<void>;
  onRename: (name: string) => void;
  onClose: () => void;
  onOrganize: (doc: ViewerDoc, bytes: ArrayBuffer, tool?: string) => void;
  /** Belgenin yeni hâlini (ör. sayfa eklenmiş) aynı belge olarak yeniden açar */
  onReplace: (doc: ViewerDoc, bytes: ArrayBuffer) => Promise<void>;
  /** PDF'ten çıkarılan Markdown'ı yeni not olarak açar */
  onOpenMarkdown: (name: string, text: string) => Promise<void>;
  /** Asıl dosyanın güncel hâlini yeniden yükler */
  /** Kullanılmıyor: açık belge her zaman esas alınır (0.8.6) */
  onReloadFromFile?: (doc: ViewerDoc) => void;
  /** Asistanın gösterdiği kaynağı (başka bir belgeyi) o sayfada açar */
  onOpenDocAt: (t: JumpTarget) => void;
  /** Asistan sohbetini Markdown notu olarak kitaplığa ekler */
  onSaveNote: (name: string, text: string, folderId?: string) => Promise<void>;
  /** Yanına ikinci bir belge aç (yan yana görünüm) */
  onSplit?: () => void;
  /** Yan yana görünümde: geri düğmesi bu bölmeyi kapatır */
  inSplit?: boolean;
}

/** Görüntüleyicinin belge yöneticisi (parola koruması) — paket türlerini dışa vermediği için yalnızca kullanılan kısım */
interface DocManagerApi {
  removeEncryption(documentId: string): { toPromise(): Promise<boolean> };
  onDocumentOpened(cb: (st: { id: string; document?: { isEncrypted?: boolean } | null }) => void): () => void;
}

const AUTOSAVE_MS = 2500;
const SIGNATURE_KEY = 'tura-belge:imzalar';

export function Editor({
  doc,
  storageOk,
  author,
  onPersist,
  onRename,
  onClose,
  onOrganize,
  onReplace,
  onOpenMarkdown,
  onOpenDocAt,
  onSaveNote,
  onSplit,
  inSplit,
}: EditorProps) {
  const handle = doc.handle;
  const canSave = storageOk || !!handle;
  // Görüntüleyici yalnızca belge değişince yeniden kurulur.
  const config = useMemo(() => buildViewerConfig(doc, author), [doc.id, doc.rev]); // eslint-disable-line react-hooks/exhaustive-deps
  const [registry, setRegistry] = useState<PluginRegistry | null>(null);
  const viewerRef = useRef<HTMLDivElement>(null);
  // Tek satırlık çubuk: düzenleyicinin (yan yana görünümde bölmenin) genişliğine göre
  const rootRef = useRef<HTMLDivElement>(null);
  const merged = useWide(rootRef, MERGED);
  const leadRef = useRef<HTMLDivElement>(null);
  const trailRef = useRef<HTMLDivElement>(null);
  const exportApi = useRef<ExportCapability | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const savingRef = useRef<Promise<void> | null>(null);
  const known = useRef<number | undefined>(doc.fileModified);
  const unsynced = useRef(false); // asıl dosyaya henüz yazılmamış değişiklik var mı
  const [state, setState] = useState<SaveState>(canSave ? 'clean' : 'off');
  const stateRef = useRef(state);
  stateRef.current = state;
  const [link, setLink] = useState<Link>(handle ? 'need' : 'none');
  const linkRef = useRef(link);
  linkRef.current = link;
  const [name, setName] = useState(doc.name);
  const [toast, setToast] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  /** Belge parolalı ya da izinleri kısıtlı (açıldıktan sonra parolayı kaldırma önerilir) */
  const [locked, setLocked] = useState<'yes' | 'hidden' | null>(null);
  /** Sesle yaz paneli (hangi sayfaya, 1'den) */
  const [dictate, setDictate] = useState<number | null>(null);
  /** Ders kaydı paneli */
  const [lessonOpen, setLessonOpen] = useState(false);
  /** Çıkış penceresinde kayıt sürüyor / asıl dosyaya yazılamadı */
  const [leaveBusy, setLeaveBusy] = useState(false);
  const [leaveFail, setLeaveFail] = useState(false);
  const [ready, setReady] = useState(false);
  const [pageDlg, setPageDlg] = useState<{
    kind: 'add' | 'delete';
    current: number;
    total: number;
  } | null>(null);
  const [pageBusy, setPageBusy] = useState(false);
  const [convBusy, setConvBusy] = useState<string | null>(null);
  const actionsRef = useRef<DocActions | null>(null);
  const dmRef = useRef<DocManagerApi | null>(null);
  const sigOff = useRef<(() => void) | null>(null);
  useEffect(() => () => sigOff.current?.(), []);
  const [mode, setMode] = useState('mode:view');
  const [aiOpen, setAiOpen] = useState(false);
  /** Açık not kartı (ses, bağlantı, not) */
  const [note, setNote] = useState<NoteRef | null>(null);
  /** En son kendiliğinden açılan not: kapatılınca seçim değişmeden yeniden açılmaz */
  const noteAuto = useRef<string | null>(null);
  const [aiReq, setAiReq] = useState<AskRequest | null>(null);
  const [folder, setFolder] = useState<{ id: string; name: string } | undefined>(undefined);
  const selRef = useRef<SelectionHandlers | null>(null);

  // Belgenin klasörü: asistan önce o klasördeki notlara dayanır
  useEffect(() => {
    if (!storageOk) return;
    let live = true;
    void (async () => {
      const meta = await getMeta(doc.id).catch(() => undefined);
      if (!meta?.folderId) return;
      const f = (await listFolders().catch(() => [])).find((x) => x.id === meta.folderId);
      if (live && f) setFolder({ id: f.id, name: f.name });
    })();
    return () => {
      live = false;
    };
  }, [doc.id, storageOk]);

  // İçinde not, bağlantı ya da ses olan bir nota dokununca not kartı kendiliğinden açılır
  useEffect(() => {
    const ann = registry?.getPlugin<AnnotationPlugin>('annotation')?.provides();
    if (!ann) return;
    const off = ann.onStateChange?.(() => {
      const sel = ann.getSelectedAnnotations?.() ?? [];
      const o = sel.length === 1 ? sel[0].object : undefined;
      if (!o) {
        noteAuto.current = null;
        return;
      }
      if (o.id === noteAuto.current) return;
      if (viewerRef.current?.querySelector('embedpdf-container')?.hasAttribute('data-tura-pen')) return;
      if (hasContent(noteOf(o))) {
        noteAuto.current = o.id;
        setNote({ pageIndex: o.pageIndex, id: o.id });
      }
    });
    return () => {
      if (typeof off === 'function') off();
    };
  }, [registry]);

  // Tek satırlık çubuk: Tura Belge'nin sol (geri, ad, sekmeler) ve sağ (kayıt, Asistan) kümelerinin yeri görüntüleyicide boş bırakılır
  useEffect(() => {
    const v = viewerRef.current;
    if (!v) return;
    if (!merged) {
      v.style.removeProperty('--tura-lead');
      v.style.removeProperty('--tura-trail');
      return;
    }
    const lead = leadRef.current;
    const trail = trailRef.current;
    if (!lead || !trail) return;
    const set = () => {
      const box = v.getBoundingClientRect();
      v.style.setProperty('--tura-lead', `${Math.ceil(lead.getBoundingClientRect().right - box.left) + 6}px`);
      v.style.setProperty('--tura-trail', `${Math.ceil(box.right - trail.getBoundingClientRect().left)}px`);
    };
    set();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(set);
    ro.observe(lead);
    ro.observe(trail);
    return () => ro.disconnect();
  }, [merged]);

  // Üst çubuktaki sekmeler görüntüleyicinin kipini izler
  useEffect(() => {
    const commands = registry?.getPlugin<CommandsPlugin>('commands')?.provides();
    if (!commands) return;
    const read = () => {
      try {
        setMode(MODES.find((m) => commands.resolve(m.id, doc.id).active)?.id ?? 'mode:view');
      } catch {
        /* belge henüz yüklenmedi */
      }
    };
    read();
    return commands.onCommandStateChanged((e) => {
      if (e.commandId.startsWith('mode:') && e.changes.active !== undefined) read();
    });
  }, [registry, doc.id]);
  const pickMode = (id: string) => {
    try {
      registry?.getPlugin<CommandsPlugin>('commands')?.provides().execute(id, doc.id);
    } catch {
      /* belge henüz yüklenmedi */
    }
  };

  const flash = useCallback((msg: string, ms = 3200) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), ms);
  }, []);
  // İçe aktarılan belge (ör. PowerPoint sunusu) için açılış bilgisi
  useEffect(() => {
    if (doc.notice) flash(doc.notice, 7000);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Açılışta yazma izni zaten verilmiş mi?
  useEffect(() => {
    if (!handle) return;
    ensurePermission(handle, 'readwrite', false).then((ok) => setLink(ok ? 'ok' : 'need'));
  }, [handle]);

  /** Belgenin güncel hâli. `fix`: metin kutularındaki ı, ğ, ş, İ, Ğ, Ş başka programlarda da görünsün (ağır iş; ara kayıtlarda atlanır) */
  const exportBytes = useCallback(async (fix = true): Promise<ArrayBuffer> => {
    if (!exportApi.current) throw new Error(__('Görüntüleyici hazır değil'));
    const raw = await exportApi.current.saveAsCopy().toPromise();
    return fix ? fixTurkishFreeText(raw, new URL('vendor/fonts/', document.baseURI).href) : raw;
  }, []);
  /** Son kayıt Türkçe düzeltmesi yapılmadan mı yazıldı (belgeden çıkarken tamamlanır) */
  const rawSaved = useRef(false);
  const idleCancel = useRef<() => void>(() => {});

  /** Kaydet: tarayıcı kopyası + (izin varsa ve çakışma yoksa) asıl dosya */
  const persistNow = useCallback(
    async (opts: { force?: boolean; final?: boolean } = {}) => {
      if (!canSave) return;
      window.clearTimeout(timer.current);
      const run = (async () => {
        setState('saving');
        try {
          // Asıl dosyaya (ör. OneDrive'daki PDF) yalnızca belgeden çıkarken, uygulama arka plana geçerken
          // ya da bu cihazda saklanamıyorsa yazılır; ara kayıtlar bu cihazdaki kopyaya gider (yazarken takılmasın).
          const toFile = !!handle && (!!opts.final || !!opts.force || !storageOk);
          // Ara kayıtlar hızlı: metin kutusu düzeltmesi belgeden çıkarken/indirirken yapılır
          const bytes = await exportBytes(!!opts.final || toFile);
          rawSaved.current = !opts.final && !toFile && containsFreeText(bytes);
          let fileModified = known.current;
          if (toFile && handle && (linkRef.current === 'ok' || linkRef.current === 'conflict' || linkRef.current === 'external')) {
            // Açık olan belge esas alınır: dosya başka yerde değişmiş olsa da bu sürüm yazılır
            fileModified = await writeHandle(handle, bytes);
            known.current = fileModified;
            unsynced.current = false;
            if (linkRef.current !== 'ok') setLink('ok');
          } else if (handle) unsynced.current = true;
          if (storageOk) await onPersist({ ...doc, name }, bytes, fileModified, !!handle && unsynced.current);
          setState((s) => (s === 'saving' ? 'saved' : s));
        } catch (err) {
          console.error('[Tura Belge] kayıt hatası', err);
          const n = (err as Error)?.name;
          if (n === 'QuotaExceededError') flash(__('Cihazda yer kalmadı; değişiklikler kaydedilemedi. Kitaplıktan kullanmadığın belgeleri silip yer aç ya da belgeyi indir.'));
          const code = (err as { code?: string })?.code;
          if (handle && (n === 'NotAllowedError' || n === 'SecurityError')) setLink((linkRef.current = 'need'));
          else if (handle && (n === 'NoModificationAllowedError' || code === 'PERMISSION' || code === 'WRITE')) setLink((linkRef.current = 'readonly'));
          setState('error');
        }
      })();
      savingRef.current = run;
      await run;
      savingRef.current = null;
    },
    [doc, name, exportBytes, onPersist, storageOk, canSave, handle],
  );

  const persistRef = useRef(persistNow);
  persistRef.current = persistNow;

  const markDirty = useCallback(() => {
    if (!canSave) return;
    unsynced.current = !!handle;
    setState('dirty');
    window.clearTimeout(timer.current);
    // Yazarken kayıt yapılmaz (kalem takılmasın); bir süre durunca, tarayıcı boştayken kaydedilir
    const tick = () => {
      if (writingRecently(3500)) timer.current = window.setTimeout(tick, 1200);
      else idleCancel.current = whenIdle(() => void persistRef.current(), 1200);
    };
    timer.current = window.setTimeout(tick, AUTOSAVE_MS);
  }, [canSave, handle]);

  const onReady = useCallback(
    (registry: PluginRegistry) => {
      exportApi.current = registry.getPlugin<ExportPlugin>('export')?.provides() ?? null;
      setRegistry(registry);
      if (import.meta.env.DEV) (window as unknown as { __tura: unknown }).__tura = registry;
      const annotations = registry.getPlugin<AnnotationPlugin>('annotation')?.provides();
      const history = registry.getPlugin<HistoryPlugin>('history')?.provides();
      annotations?.onAnnotationEvent((e: AnnotationEvent) => {
        if (e.type !== 'loaded' && e.committed) markDirty();
      });
      history?.onHistoryChange(() => markDirty());
      // Parolayla gelen belge: açıldıktan sonra parolayı kaldırma önerilir
      const dmPlugin = registry.getPlugin('document-manager') as unknown as { provides?: () => DocManagerApi } | null;
      const dm = dmPlugin?.provides?.();
      dmRef.current = dm ?? null;
      dm?.onDocumentOpened?.((st) => {
        if (st.id === doc.id && st.document?.isEncrypted) setLocked((l) => l ?? 'yes');
      });
      const opened = (registry.getStore().getState() as unknown as { core: { documents: Record<string, { document?: { isEncrypted?: boolean } | null }> } }).core
        .documents[doc.id];
      if (opened?.document?.isEncrypted) setLocked((l) => l ?? 'yes');
      try {
        addSelectionActions(registry, () => selRef.current);
      } catch (err) {
        console.warn('[Tura Belge] seçim menüsü eklenemedi', err);
      }
      try {
        setupDocumentUi(registry, () => actionsRef.current, {
          canShare: canShareRef.current,
        });
        styleViewer(viewerRef.current);
        window.setTimeout(() => styleViewer(viewerRef.current), 300);
        // İmza oluştur → Yükle: "Arka planı kaldır" seçeneği
        const sig = () => {
          const root = viewerRef.current?.querySelector('embedpdf-container')?.shadowRoot;
          if (root && !sigOff.current) sigOff.current = installSignatureBgOption(root, flash);
        };
        sig();
        window.setTimeout(sig, 300);
      } catch (err) {
        console.warn('[Tura Belge] belge araç çubukları kurulamadı', err);
      }
      // Sayfa ekleyip/silip ya da araçtan dönünce kalınan yere ve sekmeye dön
      if ((doc.startPage && doc.startPage > 1) || doc.startMode) {
        const scroll = registry.getPlugin<ScrollPlugin>('scroll')?.provides();
        const off = scroll?.onLayoutReady((e) => {
          if (e.documentId !== doc.id) return;
          off?.();
          if (doc.startPage && doc.startPage > 1)
            scroll!.forDocument(doc.id).scrollToPage({
              pageNumber: Math.min(doc.startPage, e.totalPages),
              behavior: 'instant',
            });
          if (doc.startMode && doc.startMode !== 'kalem') {
            try {
              registry.getPlugin<CommandsPlugin>('commands')?.provides().execute(doc.startMode, doc.id);
            } catch {
              /* sekme yoksa görüntüleme kipinde kalır */
            }
          }
        });
      }

      // İmzalar yalnızca bu tarayıcıda saklanır; her belgede yeniden çizmek gerekmez.
      const signatures = registry.getPlugin<SignaturePlugin>('signature')?.provides();
      if (signatures) {
        try {
          const saved = localStorage.getItem(SIGNATURE_KEY);
          if (saved) signatures.loadEntries(deserializeEntries(JSON.parse(saved)));
        } catch {
          /* depolama kapalı olabilir */
        }
        signatures.onEntriesChange((entries) => {
          try {
            localStorage.setItem(SIGNATURE_KEY, JSON.stringify(serializeEntries(entries)));
          } catch {
            /* depolama kapalı olabilir */
          }
        });
      }
      setReady(true);
      // Sayfa düzenlemeden gelen değişiklik hemen kaydedilsin
      if (doc.dirty) markDirty();
    },
    [markDirty, doc.dirty, doc.startPage, doc.startMode, doc.id],
  );

  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      idleCancel.current();
    },
    [],
  );

  // Uygulama arka plana geçerken (ekran kapanır, başka uygulamaya geçilir) bekleyen kayıt hemen ve eksiksiz yapılır
  useEffect(() => {
    const hide = () => {
      if (document.visibilityState !== 'hidden' || !canSave) return;
      const pending = stateRef.current === 'dirty';
      if ((pending || rawSaved.current || unsynced.current) && !savingRef.current) void persistRef.current({ final: true });
    };
    document.addEventListener('visibilitychange', hide);
    return () => document.removeEventListener('visibilitychange', hide);
  }, [canSave]);


  // Sekme kapanırken kaydedilmemiş değişiklik uyarısı
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (stateRef.current === 'dirty' || stateRef.current === 'saving' || unsynced.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, []);

  /** Asıl dosyaya yazma izni ister ve bekleyen değişiklikleri hemen asıl dosyaya yazar */
  const grant = async () => {
    if (!handle) return false;
    const ok = await ensurePermission(handle, 'readwrite', true);
    setLink(ok ? 'ok' : 'need');
    linkRef.current = ok ? 'ok' : 'need';
    if (!ok) return false;
    if (savingRef.current) await savingRef.current;
    // Önceki sürümde burada ara kayıt yapılıyordu: ara kayıt yalnızca bu cihazdaki kopyaya yazdığı için
    // "Kaydet ve çık" asıl dosyaya hiç yazmıyor, pencere de kapanmıyordu.
    if (unsynced.current || stateRef.current === 'dirty' || rawSaved.current) await persistRef.current({ final: true });
    if (!unsynced.current) flash(__('Değişiklikler asıl dosyaya kaydedildi'));
    return !unsynced.current;
  };

  const handleDownload = async () => {
    try {
      const bytes = await exportBytes();
      const r = await downloadPdf(name, bytes);
      if (r === 'saved') flash(__('PDF indirildi'));
      else if (r === 'declined') flash(__('İndirme iptal edildi'));
      else flash(__('Bu görünümde indirme kullanılamıyor'));
      return r;
    } catch (err) {
      console.error(err);
      flash(__('PDF hazırlanamadı'));
      return 'failed' as const;
    }
  };

  const noText = () => flash(__('Bu PDF’te seçilebilir yazı yok (taranmış olabilir). Önce “Not al → Yazıyı tanı” ile yazıları tanıt.'));

  /** Farklı kaydet: PDF dışındaki biçimler yazıdan (başlık, paragraf, liste) yeniden kurulur */
  const handleSaveAs = async (fmt: ExportFormat) => {
    if (fmt === 'pdf') return handleDownload();
    setConvBusy(__('{0} hazırlanıyor…', [formatInfo(fmt).label]));
    try {
      const r = await exportPdfAs(await exportBytes(), name, fmt, (p, t) => setConvBusy(__('{0} hazırlanıyor… {1}/{2}', [formatInfo(fmt).label, p, t])));
      const res = await downloadFile(safeFileName(name, formatInfo(fmt).ext), r.blob);
      if (res === 'saved')
        flash(
          r.empty
            ? __('{0} olarak kaydedildi · {1} taranmış sayfanın yazısı yok', [formatInfo(fmt).label, r.empty])
            : __('{0} olarak kaydedildi', [formatInfo(fmt).label]),
        );
      else flash(res === 'declined' ? __('İndirme iptal edildi') : __('Bu görünümde indirme kullanılamıyor'));
    } catch (err) {
      if (err instanceof NoTextError) noText();
      else {
        console.error(err);
        flash(__('Dönüştürülemedi'));
      }
    } finally {
      setConvBusy(null);
    }
  };

  /** PDF'in yazısını düzenlenebilir Markdown notu olarak açar */
  const openAsMarkdown = async () => {
    setConvBusy(__('Markdown’a çevriliyor…'));
    try {
      const r = await pdfToMd(await exportBytes(), (p, t) => setConvBusy(__('Markdown’a çevriliyor… {0}/{1}', [p, t])));
      if (stateRef.current === 'dirty' || stateRef.current === 'saving') await (savingRef.current ?? persistRef.current());
      await onOpenMarkdown(name, r.md);
    } catch (err) {
      if (err instanceof NoTextError) noText();
      else {
        console.error(err);
        flash(__('Markdown’a çevrilemedi'));
      }
      setConvBusy(null);
    }
  };

  // Paylaş (Android, iPhone/iPad, Windows paylaşım penceresi)
  const canShare = useMemo(() => {
    if (isNative()) return true;
    try {
      const nav = navigator as Navigator & {
        canShare?: (d: ShareData) => boolean;
      };
      return (
        !isEmbedded() &&
        !!nav.canShare?.({
          files: [new File([new Uint8Array(1)], 'a.pdf', { type: 'application/pdf' })],
        })
      );
    } catch {
      return false;
    }
  }, []);
  const canShareRef = useRef(canShare);
  canShareRef.current = canShare;
  const handleShare = async () => {
    try {
      const bytes = await exportBytes();
      const file = new File([bytes], pdfFileName(name), {
        type: 'application/pdf',
      });
      if (isNative()) await nativeShare(file.name, file);
      else await navigator.share({ files: [file], title: name });
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') flash(__('Paylaşılamadı'));
    }
  };

  const handleOrganize = async (tool = 'sayfalar') => {
    try {
      window.clearTimeout(timer.current);
      if (savingRef.current) await savingRef.current;
      const bytes = await exportBytes();
      if (storageOk) await onPersist({ ...doc, name }, bytes, known.current);
      onOrganize(
        {
          ...doc,
          name,
          fileModified: known.current,
          startPage: currentPage().current,
          startMode: currentMode(),
        },
        bytes,
        tool,
      );
    } catch (err) {
      console.error(err);
      flash(tool === 'sayfalar' ? __('Sayfa düzenleyici açılamadı') : __('Araç açılamadı'));
    }
  };

  /** Açık belge sekmesinin komutu (yeniden açınca aynı sekmeye dönmek için) */
  const currentMode = () => {
    const bar = registry?.getPlugin<UIPlugin>('ui')?.provides()?.forDocument(doc.id).getActiveToolbar('top', 'secondary');
    const modes: Record<string, string> = {
      'annotation-toolbar': 'mode:annotate',
    };
    return bar ? modes[bar] : undefined;
  };

  const currentPage = () => {
    const scroll = registry?.getPlugin<ScrollPlugin>('scroll')?.provides()?.forDocument(doc.id);
    return {
      current: Math.max(1, scroll?.getCurrentPage() ?? 1),
      total: scroll?.getTotalPages() ?? 1,
    };
  };

  /** Sayfa ekle/sil: güncel belgeyi (notlarla) alır, değiştirir ve aynı belge olarak yeniden açar */
  const applyPages = async (op: (bytes: ArrayBuffer) => Promise<ArrayBuffer>, startPage: number) => {
    setPageBusy(true);
    try {
      window.clearTimeout(timer.current);
      if (savingRef.current) await savingRef.current;
      const bytes = await op(await exportBytes());
      setPageDlg(null);
      await onReplace(
        {
          ...doc,
          name,
          fileModified: known.current,
          startPage,
          startMode: currentMode(),
        },
        bytes,
      );
    } catch (err) {
      console.error(err);
      flash(err instanceof ToolError ? err.message : __('Sayfalar değiştirilemedi'));
    } finally {
      setPageBusy(false);
    }
  };
  const addPages = (o: BlankPageOptions) => applyPages((b) => insertBlankPages(b, o, name), o.at + 1);
  const removePages = (pages: number[]) => applyPages((b) => deletePages(b, pages, name), Math.min(...pages) + 1);

  /** Parolayı kaldır: belge bundan sonra parolasız kaydedilir (bu cihazdaki kopya ve asıl dosya) */
  const removePassword = async () => {
    const st = (registry?.getStore().getState() as unknown as { core: { documents: Record<string, { document?: { isEncrypted?: boolean } | null }> } } | undefined)
      ?.core.documents[doc.id];
    if (!st?.document?.isEncrypted) {
      flash(__('Bu belgede parola ya da kısıtlama yok'));
      return;
    }
    try {
      const ok = await dmRef.current?.removeEncryption(doc.id).toPromise();
      if (!ok) throw new Error('removeEncryption');
      st.document.isEncrypted = false;
      setLocked(null);
      markDirty();
      await persistRef.current({ force: true });
      flash(canSave ? __('Parola kaldırıldı; belge artık parolasız kaydedildi') : __('Parola kaldırıldı; parolasız kopya için belgeyi indir'));
    } catch (err) {
      console.error(err);
      flash(__('Parola kaldırılamadı'));
    }
  };

  /** Sesle yazılan metni sayfanın görünen kısmına metin kutusu olarak ekler */
  const addDictated = (text: string, pageNo: number) => {
    const ann = registry?.getPlugin<AnnotationPlugin>('annotation')?.provides()?.forDocument(doc.id);
    const st = (registry?.getStore().getState() as unknown as {
      core: { documents: Record<string, { document?: { pages: { size: { width: number; height: number } }[] } | null }> };
    })?.core.documents[doc.id];
    const size = st?.document?.pages[pageNo - 1]?.size;
    if (!ann || !size) {
      flash(__('Metin eklenemedi'));
      return;
    }
    const fontSize = 12;
    const width = Math.min(size.width * 0.7, 420);
    const lines = Math.max(1, Math.ceil((text.length * fontSize * 0.52) / width)) + text.split('\n').length - 1;
    const height = Math.min(size.height * 0.8, lines * fontSize * 1.35 + 10);
    const id = crypto.randomUUID();
    ann.createAnnotation(pageNo - 1, {
      type: PdfAnnotationSubtype.FREETEXT,
      id,
      pageIndex: pageNo - 1,
      rect: { origin: { x: (size.width - width) / 2, y: Math.max(24, size.height * 0.12) }, size: { width, height } },
      contents: text,
      fontFamily: 4,
      fontSize,
      fontColor: '#1d3fbf',
      textAlign: 0,
      verticalAlign: 0,
      opacity: 1,
      flags: ['print'],
      author,
      created: new Date(),
    } as never);
    ann.selectAnnotation(pageNo - 1, id);
    setDictate(null);
    flash(__('Metin sayfaya eklendi; sürükleyip yerini değiştirebilirsin'));
  };

  actionsRef.current = {
    saveAs: (fmt) => void handleSaveAs(fmt),
    openMarkdown: () => void openAsMarkdown(),
    share: canShare ? () => void handleShare() : undefined,
    openTool: (id) => {
      if (id === 'donustur-word') void handleSaveAs('docx');
      else if (id === 'donustur-md') void openAsMarkdown();
      else void handleOrganize(id);
    },
    removePassword: () => void removePassword(),
    dictate: () => setDictate(currentPage().current),
    lesson: () => setLessonOpen((v) => !v),
    addPage: () => setPageDlg({ kind: 'add', ...currentPage() }),
    deletePage: () => setPageDlg({ kind: 'delete', ...currentPage() }),
  };

  // Seçim menüsü → asistan paneli
  const seq = useRef(0);
  selRef.current = {
    ask: (p) => {
      setAiOpen(true);
      setAiReq({
        seq: ++seq.current,
        kind: 'ask',
        quote: {
          text: p.text,
          where: __('{0} · s. {1}', [name, p.page]),
          docId: doc.id,
          page: p.page,
        },
      });
    },
    translate: (p) => {
      setAiOpen(true);
      setAiReq({
        seq: ++seq.current,
        kind: 'translate',
        quote: {
          text: p.text,
          where: __('{0} · s. {1}', [name, p.page]),
          docId: doc.id,
          page: p.page,
        },
      });
    },
    openNote: (ref) => {
      noteAuto.current = ref.id;
      setNote(ref);
    },
  };

  /** Asistanın kaynağına git: aynı belgedeyse sayfaya kaydır, değilse kaydedip o belgeyi aç */
  const jumpTo = async (t: JumpTarget) => {
    if (t.docId === doc.id && t.kind === 'pdf') {
      registry?.getPlugin<ScrollPlugin>('scroll')?.provides()?.forDocument(doc.id).scrollToPage({ pageNumber: t.n, behavior: 'smooth' });
      if ((rootRef.current?.clientWidth ?? 0) < 760) setAiOpen(false);
      return;
    }
    window.clearTimeout(timer.current);
    if (stateRef.current === 'dirty' || stateRef.current === 'saving') await (savingRef.current ?? persistRef.current());
    onOpenDocAt(t);
  };

  const getCurrent = useCallback(
    async (): Promise<CurrentDoc | null> =>
      // Kitaplıkta saklanamıyorsa (ör. gizli sekme) açık belgenin kendisi okunur
      storageOk
        ? null
        : {
            meta: { id: doc.id, name, kind: 'pdf', updatedAt: 0 },
            bytes: doc.bytes,
          },
    [storageOk, doc.id, doc.bytes, name],
  );

  const handleBack = async () => {
    // Süren ders kaydı önce belgeye eklenir
    await lessonBus.get(doc.id)?.();
    const pending = stateRef.current === 'dirty' || stateRef.current === 'saving';
    if (savingRef.current) await savingRef.current;
    // Çıkarken son hâl asıl dosyaya ve bu cihazdaki kopyaya eksiksiz yazılır
    if ((pending || rawSaved.current || unsynced.current) && canSave) await persistRef.current({ final: true });
    const fileBehind = !!handle && unsynced.current;
    if (fileBehind || (!canSave && ready)) {
      // İzin varken yazma yine de başarısız olduysa (salt okunur dosya) doğrudan "Farklı kaydet" seçeneği gösterilir
      setLeaveFail(fileBehind && linkRef.current === 'readonly');
      setConfirmLeave(true);
      return;
    }
    onClose();
  };

  const commitName = () => {
    const clean = name.trim() || __('Adsız belge');
    setName(clean);
    if (clean !== doc.name) {
      onRename(clean);
      if (storageOk) markDirty();
    }
  };

  const fileName = handle?.name ?? '';
  const statusText: Record<SaveState, string> = {
    clean: handle ? __('Bağlı dosya: {0}', [fileName]) : __('Değişiklik yok'),
    dirty: __('Kaydedilmemiş değişiklikler'),
    saving: __('Kaydediliyor…'),
    saved: handle && link === 'ok' ? __('Kaydedildi: {0}', [fileName]) : __('Bu cihaza kaydedildi'),
    error: 'Kaydedilemedi',
    off: __('Otomatik kayıt kapalı — İndir ile kaydet'),
  };

  const header = (
    <header className={merged ? 'editbar editbar--merged' : 'editbar'}>
      <div className="editbar__lead" ref={leadRef}>
        <button
          className="btn btn--ghost editbar__back"
          onClick={handleBack}
          aria-label={inSplit ? __('Bu bölmeyi kapat') : __('Belgelerime dön')}
          title={merged || inSplit ? (inSplit ? __('Bu bölmeyi kapat (kaydedilir)') : __('Belgelerime dön')) : undefined}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path d={inSplit ? 'M6 6l12 12M18 6L6 18' : 'M15 5l-7 7 7 7'} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
          {!merged && !inSplit && <span className="hide-sm">{__('Belgelerim')}</span>}
        </button>
        {!merged && (
          <span className="hide-xs" style={{ display: 'contents' }}>
            <BrandMark size={22} />
          </span>
        )}
        <label className="editbar__name">
          <span className="sr-only">{__('Belge adı')}</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={commitName}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            spellCheck={false}
          />
        </label>
        {ready && <DocTabs tabs={MODES} active={mode} onPick={pickMode} label={__('Belge sekmeleri')} compact={merged} />}
      </div>
      <div className="editbar__trail" ref={trailRef}>
        <span
          className={`status status--${state}${handle && link === 'ok' ? ' status--linked' : ''}`}
          aria-live="polite"
          title={statusText[state]}
          aria-label={statusText[state]}
        >
          <i aria-hidden="true" />
          <span className="hide-sm">{statusText[state]}</span>
        </span>
        {onSplit && <SplitButton onClick={onSplit} compact={merged} />}
        <button
          className={aiOpen ? 'btn btn--ghost editbar__ai editbar__ai--on' : 'btn btn--ghost editbar__ai'}
          onClick={() => {
            setAiReq(null);
            setAiOpen((v) => !v);
          }}
          aria-pressed={aiOpen}
          aria-label={__('Asistan')}
          title={__('Asistan: notlarına dayanarak sorularını yanıtlar')}
        >
          <SparkIcon />
          {!merged && <span className="hide-sm">{__('Asistan')}</span>}
        </button>
      </div>
    </header>
  );

  return (
    <div className="editor" ref={rootRef}>
      {!merged && header}

      {handle && link === 'need' && (
        <div className="linkbar" role="status">
          <span>
            <b>{fileName}</b> {__('dosyasındaki değişikliklerin aynı dosyaya (ör. OneDrive klasörüne) kaydedilmesi için izin ver.')}
          </span>
          <button className="btn btn--primary btn--sm" onClick={() => void grant()}>
            {__('Asıl dosyaya kaydetmeye izin ver')}
          </button>
        </div>
      )}
      {registry && viewerRef.current && (
        <LessonPanel
          registry={registry}
          docId={doc.id}
          docName={name}
          host={viewerRef.current}
          open={lessonOpen}
          onOpenChange={setLessonOpen}
          onChanged={async () => {
            markDirty();
            await persistRef.current({ force: true });
          }}
          onToast={flash}
        />
      )}
      {dictate !== null && (
        <DictatePanel page={dictate} onAdd={(t) => addDictated(t, dictate)} onClose={() => setDictate(null)} onToast={flash} />
      )}
      {locked === 'yes' && (
        <div className="linkbar" role="status">
          <span>{__('Bu belge parolayla korunuyor ya da izinleri kısıtlı. Parolayı kaldırırsan belge bundan sonra parolasız kaydedilir; açarken parola sorulmaz.')}</span>
          <button className="btn btn--primary btn--sm" onClick={() => void removePassword()}>
            {__('Parolayı kaldır')}
          </button>
          <button className="btn btn--ghost btn--sm" onClick={() => setLocked('hidden')}>
            {__('Parolalı kalsın')}
          </button>
        </div>
      )}
      {handle && link === 'readonly' && (
        <div className="linkbar linkbar--warn" role="alert">
          <span>
            <b>{fileName}</b>{' '}
            {__('bu konumda değiştirilemiyor (salt okunur). Değişiklikler yalnızca bu tarayıcıya kaydediliyor; “İndir” ile yeni bir kopya kaydedebilirsin.')}
          </span>
        </div>
      )}
      <div className="editor__main">
        <div className="viewer" ref={viewerRef}>
          {merged && header}
          <PDFViewer config={config} onReady={onReady} style={FILL} />
          <PenLayer docId={doc.id} registry={registry} host={viewerRef.current} author={author} onToast={flash} startOpen={doc.startMode === 'kalem'} />
          <MarkupBar registry={registry} />
          {note && registry && (
            <Suspense fallback={null}>
              <NoteCard registry={registry} target={note} onClose={() => setNote(null)} onToast={flash} />
            </Suspense>
          )}
        </div>
        {aiOpen && (
          <Suspense fallback={<aside className="aipanel aipanel--side aipanel--loading" aria-busy="true" />}>
            <AssistantPanel
              layout="side"
              storeKey={`doc:${doc.id}`}
              doc={{ id: doc.id, name, kind: 'pdf' }}
              folder={folder}
              getCurrent={getCurrent}
              request={aiReq}
              onClose={() => {
                setAiOpen(false);
                setAiReq(null);
              }}
              onJump={(t) => void jumpTo(t)}
              onSaveNote={onSaveNote}
            />
          </Suspense>
        )}
      </div>

      {pageDlg?.kind === 'add' && <AddPageDialog current={pageDlg.current} total={pageDlg.total} onCancel={() => setPageDlg(null)} onSubmit={addPages} />}
      {pageDlg?.kind === 'delete' && (
        <DeletePageDialog current={pageDlg.current} total={pageDlg.total} onCancel={() => setPageDlg(null)} onSubmit={removePages} />
      )}
      {(pageBusy || convBusy) && (
        <div className="toast" role="status">
          {pageBusy ? __('Sayfalar güncelleniyor…') : convBusy}
        </div>
      )}

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}

      {confirmLeave && (
        <div className="dialog-veil" role="presentation" onClick={() => !leaveBusy && setConfirmLeave(false)}>
          <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="leave-title" onClick={(e) => e.stopPropagation()}>
            <h2 id="leave-title">{__('Belgeden çıkılsın mı?')}</h2>
            {handle ? (
              leaveFail ? (
                <p>
                  <b>{fileName}</b> {__('dosyasına yazılamadı; dosya salt okunur ya da başka bir uygulamada açık olabilir.')}{' '}
                  {storageOk ? __('Değişikliklerin Kitaplığım’daki kopyada duruyor.') : ''} {__('İstersen yeni bir dosya olarak kaydedebilirsin.')}
                </p>
              ) : (
                <p>
                  {__('Son değişiklikler')} <b>{fileName}</b> {__('dosyasına henüz yazılmadı')}
                  {storageOk ? __('; bu cihazdaki kopyada duruyor.') : '.'}
                </p>
              )
            ) : (
              <p>{__('Bu görünümde otomatik kayıt kapalı. Çıkmadan önce belgeyi indirmezsen notların ve imzaların kaybolur.')}</p>
            )}
            <div className="dialog__actions">
              <button className="btn btn--ghost" disabled={leaveBusy} onClick={() => setConfirmLeave(false)}>
                {__('Vazgeç')}
              </button>
              <button className="btn btn--danger" disabled={leaveBusy} onClick={onClose}>
                {handle ? (storageOk ? __('Dosyaya yazmadan çık') : __('Kaydetmeden çık')) : __('İndirmeden çık')}
              </button>
              {handle && leaveFail ? (
                <button
                  className="btn btn--primary"
                  disabled={leaveBusy}
                  onClick={async () => {
                    setLeaveBusy(true);
                    const r = await handleDownload();
                    setLeaveBusy(false);
                    if (r === 'saved') onClose();
                  }}
                >
                  {__('Farklı kaydet ve çık')}
                </button>
              ) : (
                <button
                  className="btn btn--primary"
                  disabled={leaveBusy}
                  onClick={async () => {
                    setLeaveBusy(true);
                    try {
                      if (handle) {
                        if (await grant()) onClose();
                        else setLeaveFail(true);
                      } else {
                        const r = await handleDownload();
                        if (r === 'saved') onClose();
                        else setConfirmLeave(false);
                      }
                    } finally {
                      setLeaveBusy(false);
                    }
                  }}
                >
                  {leaveBusy ? __('Kaydediliyor…') : handle ? __('Kaydet ve çık') : __('İndir ve çık')}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
