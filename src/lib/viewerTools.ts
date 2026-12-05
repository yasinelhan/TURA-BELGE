// Tura Belge — belge içi sekmeler ve araç çubukları:
// Görüntüle | Not al (işaretleme, Şekiller/Ekle/Form/Karart menüleri, sayfa ve belge araçları — hepsi tek çubukta, simge)
// Dönüştürüp kaydetme (görsel, vektör, sıkıştırma, Word, Markdown…) belge menüsünde (☰)
// SPDX-License-Identifier: AGPL-3.0-or-later
import type { AnnotationPlugin, CommandsPlugin, PluginRegistry, UIPlugin } from '@embedpdf/react-pdf-viewer';
import { __, N_ } from '../i18n';
import { penBus } from '../pen/penBus';

/** Düzenleyicinin (React) belge içi komutlara verdiği işler */
export interface DocActions {
  openTool: (toolId: string) => void;
  addPage: () => void;
  deletePage: () => void;
  /** İndir / farklı kaydet (pdf, docx, md, html, txt) */
  saveAs: (format: 'pdf' | 'docx' | 'md' | 'html' | 'txt') => void;
  /** PDF'in yazısını Markdown notu olarak aç */
  openMarkdown: () => void;
  /** Paylaş (cihaz destekliyorsa) */
  share?: () => void;
  /** Parolalı belgenin parolasını kaldır */
  removePassword?: () => void;
  /** Sesle yaz: konuşulanı sayfaya metin kutusu olarak ekle */
  dictate?: () => void;
  /** Ders kaydı: kaydet, dinle (kalem izleri kayda bağlanır) */
  lesson?: () => void;
}

/** Sayfa ayarları menüsündeki (sayfa simgesi) sayfa araçları: [araç kimliği, kısa ad] */
export const PAGE_TOOLS: [string, string][] = [
  ['sayfalar', N_('Sırala ve döndür')],
  ['bol', N_('Böl / ayıkla')],
  ['birlestir', N_('Birleştir')],
  ['filigran', 'Filigran'],
  ['sayfa-numarasi', N_('Sayfa numarası')],
];
/** Not al çubuğunda simge olarak duran belge araçları */
export const DOC_TOOLS: [string, string][] = [['ocr', N_('Yazıyı tanı')]];
/** Belge menüsünde (☰), indirme seçeneklerinin yanında: dönüştürüp kaydeden araçlar */
export const SAVE_TOOLS: [string, string][] = [
  ['pdften-gorsel', N_('Görsel olarak kaydet (PNG/JPG)…')],
  ['vektor', N_('Vektöre çevirip kaydet…')],
  ['sikistir', N_('Sıkıştırıp kaydet…')],
];

type State = { plugins?: Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
type Item = Record<string, unknown> & { id: string; type: string };

const menuOpen = (state: State, documentId: string, menuId: string) =>
  state.plugins?.ui?.documents?.[documentId]?.openMenus?.[menuId] !== undefined;
const activeTool = (state: State, documentId: string): string | undefined =>
  state.plugins?.annotation?.documents?.[documentId]?.activeToolId ?? undefined;

const btn = (id: string, commandId: string, variant: 'icon' | 'icon-text' = 'icon'): Item => ({
  type: 'command-button',
  id,
  commandId,
  variant,
  categories: ['tura'],
});
const cmd = (commandId: string): Item => ({ type: 'command', id: `m-${commandId}`, commandId });
const div = (id: string): Item => ({ type: 'divider', id, orientation: 'vertical' });
const menuDiv = (id: string): Item => ({ type: 'divider', id });

/** Görüntüleyicinin arayüzünü Tura Belge düzenine getirir. */
export function setupDocumentUi(registry: PluginRegistry, actions: () => DocActions | null, opts: { canShare?: boolean } = {}) {
  const commands = registry.getPlugin<CommandsPlugin>('commands')?.provides();
  const ui = registry.getPlugin<UIPlugin>('ui')?.provides();
  const annotation = registry.getPlugin<AnnotationPlugin>('annotation')?.provides();
  if (!commands || !ui) return;

  // Eski "Şekiller" ve "PDF araçları" sekmeleri artık Not al'ın içinde (eski kayıtlardaki sekme bilgisi için)
  for (const id of ['mode:shapes', 'mode:insert'])
    commands.registerCommand({
      id,
      label: __('Not al'),
      categories: ['mode', 'mode-tura-alias'],
      action: ({ documentId }) => commands.execute('mode:annotate', documentId),
      active: () => false,
    });

  // Not al içindeki açılır menüler
  const MENUS: { id: string; label: string; icon: string; tools: string[] }[] = [
    { id: 'shapes', label: __('Şekiller'), icon: 'turaShapes', tools: ['square', 'circle', 'line', 'lineArrow', 'polygon', 'polyline'] },
    { id: 'insert', label: __('Ekle: görsel, imza, damga, sayfa'), icon: 'turaInsert', tools: ['stamp'] },
    { id: 'form', label: __('Form alanları'), icon: 'turaForm', tools: ['formTextField', 'formCheckbox', 'formRadioButton', 'formCombobox', 'formListbox'] },
    { id: 'redact', label: 'Karart', icon: 'turaRedact', tools: [] },
  ];
  for (const m of MENUS) {
    commands.registerCommand({
      id: `tura:menu-${m.id}`,
      label: m.label,
      icon: m.icon,
      categories: ['tura'],
      action: ({ documentId }) => ui.forDocument(documentId).toggleMenu(`tura-${m.id}-menu`, `tura:menu-${m.id}`, `tura-${m.id}-button`),
      active: ({ state, documentId }) => {
        const s = state as State;
        const t = activeTool(s, documentId);
        return menuOpen(s, documentId, `tura-${m.id}-menu`) || (!!t && m.tools.includes(t));
      },
    });
  }

  // Form araçları: alanı yerleştirip taşıyabilmek için form kilidi açılır
  const FORM: [string, string, string, string][] = [
    ['textfield', 'formTextField', __('Metin alanı'), 'formTextfield'],
    ['checkbox', 'formCheckbox', __('Onay kutusu'), 'formCheckbox'],
    ['radio', 'formRadioButton', __('Seçenek düğmesi'), 'formRadio'],
    ['select', 'formCombobox', __('Açılır liste'), 'formSelect'],
    ['listbox', 'formListbox', __('Liste kutusu'), 'formListbox'],
  ];
  for (const [key, tool, label, icon] of FORM) {
    commands.registerCommand({
      id: `tura:form-${key}`,
      label,
      icon,
      categories: ['tura', 'form'],
      action: ({ documentId }) => {
        const scope = annotation?.forDocument(documentId);
        if (!scope) return;
        if (scope.getActiveTool()?.id === tool) {
          scope.setActiveTool(null);
          return;
        }
        scope.setLocked({ type: 'none' } as never);
        scope.setActiveTool(tool);
      },
      active: ({ state, documentId }) => activeTool(state as State, documentId) === tool,
    });
  }

  // Bölgeyi resim olarak kopyala ve yapıştır (aynı belgede ya da başka bir belgede)
  commands.registerCommand({
    id: 'tura:copy-area',
    label: __('Bölge kopyala (resim olarak)'),
    icon: 'turaCopyArea',
    categories: ['tura'],
    action: ({ documentId }) => penBus.get(documentId)?.copyArea?.(),
  });
  commands.registerCommand({
    id: 'tura:dictate',
    label: __('Sesle yaz'),
    icon: 'turaMic',
    categories: ['tura'],
    action: () => actions()?.dictate?.(),
  });
  commands.registerCommand({
    id: 'tura:lesson',
    label: __('Ders kaydı (ses + kalem)'),
    icon: 'turaLesson',
    categories: ['tura'],
    action: () => actions()?.lesson?.(),
  });
  commands.registerCommand({
    id: 'tura:paste',
    label: __('Yapıştır'),
    icon: 'turaPaste',
    categories: ['tura'],
    action: ({ documentId }) => penBus.get(documentId)?.paste?.(),
  });

  commands.registerCommand({
    id: 'tura:page-add',
    label: __('Sayfa ekle'),
    icon: 'turaPageAdd',
    categories: ['tura'],
    action: () => actions()?.addPage(),
  });
  commands.registerCommand({
    id: 'tura:page-delete',
    label: __('Sayfa sil'),
    icon: 'turaPageDelete',
    categories: ['tura'],
    action: () => actions()?.deletePage(),
  });
  // Belge menüsü (☰): Yazdır, Güvenlik ve Ekran görüntüsünün yanında indir, paylaş ve farklı kaydet
  const SAVE: [string, string, string, () => void][] = [
    ['tura:save-pdf', __('İndir (PDF)'), 'turaDownload', () => actions()?.saveAs('pdf')],
    ['tura:share', __('Paylaş'), 'turaShare', () => actions()?.share?.()],
    ['tura:save-docx', __('Word olarak kaydet (.docx)'), 'turaSaveWord', () => actions()?.saveAs('docx')],
    ['tura:save-md', __('Markdown olarak kaydet (.md)'), 'turaSaveMd', () => actions()?.saveAs('md')],
    ['tura:save-html', __('Web sayfası olarak kaydet (.html)'), 'turaSaveHtml', () => actions()?.saveAs('html')],
    ['tura:save-txt', __('Düz metin olarak kaydet (.txt)'), 'turaSaveTxt', () => actions()?.saveAs('txt')],
    ['tura:open-md', __('Markdown notu olarak aç'), 'turaOpenMd', () => actions()?.openMarkdown()],
    ['tura:unlock', __('Parolayı kaldır'), 'turaUnlock', () => actions()?.removePassword?.()],
  ];
  for (const [cid, label, icon, run] of SAVE)
    commands.registerCommand({ id: cid, label, icon, categories: ['tura', 'document'], action: () => run() });

  for (const [id, label] of [...PAGE_TOOLS, ...DOC_TOOLS, ...SAVE_TOOLS]) {
    commands.registerCommand({
      id: `tura:tool-${id}`,
      label: __(label),
      icon: `turaTool-${id}`,
      categories: ['tura'],
      action: () => actions()?.openTool(id),
    });
  }

  // ---------------------------------------------------------------- şema
  const schema = ui.getSchema();
  const annot = schema.toolbars['annotation-toolbar'];
  const group = annot?.items.find((i) => i.id === 'annotation-tools') as (Item & { items: Item[] }) | undefined;
  const toolbars: Record<string, unknown> = {};
  const MARKUP_MORE = ['add-strikeout', 'add-underline', 'add-squiggly'];
  const TEXT_TOOLS = ['add-text', 'add-insert-text', 'add-replace-text', 'add-comment', 'add-callout'];

  const history: Item[] = [];
  if (annot && group) {
    // Tura Kalem zaten var: EmbedPDF'in kendi kalem ve fosforlu kalemi kaldırılır
    // Geri al / yinele sağ üst köşede (her sekmede); not biçimi araçların başında
    const HEAD = ['undo-button', 'redo-button', 'toggle-annotation-style'];
    const head = HEAD.map((id) => group.items.find((i) => i.id === id)).filter((i): i is Item => !!i);
    const items = group.items.filter(
      (i) => i.id !== 'add-ink' && i.id !== 'add-ink-highlighter' && !HEAD.includes(i.id) && i.id !== 'annotation-tools-divider-2',
    );
    const at = items.findIndex((i) => i.id === 'annotation-tools-divider-1');
    if (at >= 0) items.splice(at, 1);
    const style = head.filter((i) => i.id === 'toggle-annotation-style');
    if (style.length) items.unshift(...style, div('tura-head-div'));
    history.push(...head.filter((i) => i.id !== 'toggle-annotation-style'));
    const icons = (tools: [string, string][]) => tools.map(([t]) => btn(`tura-tool-${t}`, `tura:tool-${t}`));
    const menuButtons = [
      div('tura-note-div'),
      btn('tura-shapes-button', 'tura:menu-shapes'),
      btn('tura-insert-button', 'tura:menu-insert'),
      btn('tura-form-button', 'tura:menu-form'),
      btn('tura-redact-button', 'tura:menu-redact'),
      div('tura-clip-div'),
      btn('tura-copy-area', 'tura:copy-area'),
      btn('tura-paste', 'tura:paste'),
      btn('tura-dictate', 'tura:dictate'),
      btn('tura-lesson', 'tura:lesson'),
      div('tura-pages-div'),
      ...icons(DOC_TOOLS),
    ];
    items.push(...menuButtons);
    toolbars['annotation-toolbar'] = {
      ...annot,
      items: annot.items.map((i) => (i.id === 'annotation-tools' ? { ...group, items } : i)),
      responsive: {
        breakpoints: {
          xs: { maxWidth: 480, hide: [...MARKUP_MORE, ...TEXT_TOOLS], show: ['overflow-annotation-tools'] },
          sm: { minWidth: 480, maxWidth: 1500, hide: TEXT_TOOLS, show: ['overflow-annotation-tools', ...MARKUP_MORE] },
          md: { minWidth: 1500, hide: ['overflow-annotation-tools'], show: [...MARKUP_MORE, ...TEXT_TOOLS] },
        },
      },
    };
  }

  // Geri al / yinele: ana çubuğun sağında (arama ve yorumların yanında), her sekmede
  const main = schema.toolbars['main-toolbar'];
  if (main && history.length) {
    toolbars['main-toolbar'] = {
      ...main,
      items: (main.items as unknown as Item[]).map((i) =>
        i.id === 'right-group' ? { ...i, items: [...history, div('tura-history-div'), ...((i as Item & { items: Item[] }).items ?? [])] } : i,
      ),
    };
  }

  const docMenu = schema.menus['document-menu'];
  const pageMenu = schema.menus['page-settings-menu'];
  const oldMore = schema.menus['annotation-tools-menu'];
  const menus: Record<string, unknown> = {
    'tura-shapes-menu': {
      id: 'tura-shapes-menu',
      items: ['annotation:add-rectangle', 'annotation:add-circle', 'annotation:add-line', 'annotation:add-arrow', 'annotation:add-polygon', 'annotation:add-polyline'].map(cmd),
    },
    'tura-insert-menu': {
      id: 'tura-insert-menu',
      items: [cmd('insert:add-image'), cmd('insert:add-signature'), cmd('insert:add-rubber-stamp'), menuDiv('tura-insert-div'), cmd('tura:page-add'), cmd('tura:page-delete')],
    },
    'tura-form-menu': {
      id: 'tura-form-menu',
      items: [...FORM.map(([k]) => cmd(`tura:form-${k}`)), menuDiv('tura-form-div'), cmd('form:toggle-fill-mode')],
    },
    'tura-redact-menu': {
      id: 'tura-redact-menu',
      items: [cmd('redaction:redact-area'), cmd('redaction:redact-text'), menuDiv('tura-redact-div'), cmd('panel:toggle-redaction')],
    },
  };
  if (docMenu && !(docMenu.items as unknown as Item[]).some((i) => i.id === 'm-tura:save-pdf')) {
    menus['document-menu'] = {
      ...docMenu,
      items: [
        cmd('tura:save-pdf'),
        ...(opts.canShare ? [cmd('tura:share')] : []),
        menuDiv('tura-doc-div-1'),
        cmd('tura:save-docx'),
        cmd('tura:save-md'),
        cmd('tura:save-html'),
        cmd('tura:save-txt'),
        cmd('tura:open-md'),
        menuDiv('tura-doc-div-2'),
        ...SAVE_TOOLS.map(([t]) => cmd(`tura:tool-${t}`)),
        cmd('tura:lesson'),
        cmd('tura:unlock'),
        menuDiv('tura-doc-div-3'),
        ...(docMenu.items as unknown as Item[]),
      ],
    };
  }
  if (pageMenu && !(pageMenu.items as unknown as Item[]).some((i) => i.id === 'tura-pages-section')) {
    // Sayfa ayarları (sayfa simgesi): sayfa ekle/sil, sırala-döndür, böl, birleştir, filigran, sayfa numarası
    menus['page-settings-menu'] = {
      ...pageMenu,
      items: [
        {
          type: 'section',
          id: 'tura-pages-section',
          label: __('Sayfalar'),
          items: [cmd('tura:page-add'), cmd('tura:page-delete'), ...PAGE_TOOLS.map(([t]) => cmd(`tura:tool-${t}`))],
        },
        menuDiv('tura-pages-menu-div'),
        ...(pageMenu.items as unknown as Item[]),
      ],
    };
  }
  if (oldMore) {
    // Dar ekranda araç çubuğundan düşenler "Diğer araçlar" menüsünde
    const kept = (oldMore.items as unknown as Item[]).filter((i) => !String(i.id).includes('ink'));
    const extra = ['annotation:add-strikeout', 'annotation:add-underline', 'annotation:add-squiggly'].map((c) => ({
      type: 'command',
      id: c,
      commandId: c,
    }));
    menus['annotation-tools-menu'] = {
      ...oldMore,
      items: [...extra, ...kept],
      responsive: {
        breakpoints: {
          xs: { maxWidth: 480, show: extra.map((e) => e.id) },
          sm: { minWidth: 480, hide: extra.map((e) => e.id) },
        },
      },
    };
  }

  ui.mergeSchema({ toolbars, menus } as never);
  // Yeni öğelerin ekran genişliğine göre görünürlük kuralları da işlensin
  const plugin = registry.getPlugin('ui') as unknown as { invalidateStylesheet?: () => void; stylesheetInvalidated$?: { emit: () => void } };
  plugin.invalidateStylesheet?.();
  plugin.stylesheetInvalidated$?.emit();
}

// Dar ekranda belge araç çubukları sığmazsa yana kaydırılabilir; sekme seçici biraz daha geniş
const VIEWER_CSS = `
[data-epdf-i="mode-tabs"], [data-epdf-i="mode-select-button"], [data-epdf-i="overflow-tabs-button"] { display: none !important; }
/* Geniş ekranda tek ince çubuk: solda Tura Belge'nin geri/ad/sekme kümesi (üstte, ayrı katmanda — yeri --tura-lead kadar boş bırakılır),
   ardından görüntüleyicinin simgeleri ve sekmenin araçları, en sağda kayıt noktası ve Asistan (--tura-trail) */
@media (min-width: 700px) {
  div[data-epdf] { flex-direction: row; flex-wrap: wrap; align-content: flex-start; align-items: center; column-gap: 6px; background: var(--color-bg-surface, #fffcf6); }
  div[data-epdf]::before { content: ''; order: 0; flex: none; width: var(--tura-lead, 8px); height: 48px; }
  div[data-epdf] > [data-epdf-i="main-toolbar"] { display: contents; }
  div[data-epdf] > [data-epdf-i="main-toolbar"] > [data-epdf-i^="spacer"] { display: none; }
  div[data-epdf] > [data-epdf-i="main-toolbar"] > [data-epdf-i="right-group"] { order: 2; margin-left: auto; margin-right: calc(var(--tura-trail, 0px) + 8px); }
  div[data-epdf] > [data-epdf-i$="toolbar"]:not([data-epdf-i="main-toolbar"]) {
    order: 1; flex: 1 1 0; min-width: 0; height: 48px; padding: 0 22px 0 8px; border-bottom: 0; background: transparent;
    border-left: 1px solid var(--color-border-default, #e2d3b8); border-radius: 0;
  }
  /* Sağ kenarda solma: sığmayan simgelerin yana kaydırılabildiğini gösterir (ipuçlarını kesmemek için maske değil) */
  div[data-epdf] > [data-epdf-i$="toolbar"]:not([data-epdf-i="main-toolbar"])::after {
    content: ''; position: sticky; right: -22px; flex: none; align-self: stretch; width: 28px; margin-left: -6px; pointer-events: none;
    background: linear-gradient(to right, transparent, var(--color-bg-surface, #fffcf6) 80%);
  }
  div[data-epdf] > [data-epdf-i$="toolbar"]:not([data-epdf-i="main-toolbar"]) > [data-epdf-i^="spacer"] { display: none; }
  div[data-epdf] > #document-content { order: 4; flex: 0 0 100%; height: calc(100% - 49px); border-top: 1px solid var(--color-border-default, #e2d3b8); }
  div[data-epdf] { container: tura-bar / inline-size; }
  div[data-epdf]::before { border-right: 1px solid var(--color-border-default, #e2d3b8); }
}
/* Yer azsa (dikey tablet, yan panel açık) sekmenin araçları çubuğun altında ikinci ince satırda */
@container tura-bar (max-width: 1099px) {
  div[data-epdf] > [data-epdf-i$="toolbar"]:not([data-epdf-i="main-toolbar"]) {
    order: 3; flex: 0 0 100%; border-left: 0; border-top: 1px solid var(--color-border-default, #e2d3b8); padding-left: 10px;
  }
  div[data-epdf]:has(> [data-epdf-i$="toolbar"]:not([data-epdf-i="main-toolbar"])) > #document-content { height: calc(100% - 98px); }
}
/* Orta genişlikte yakınlaştırma tek simgede (açılır menü) — araçlara yer kalsın */
@media (min-width: 700px) and (max-width: 1399px) {
  [data-epdf-i="zoom-toolbar"] { display: none !important; }
  [data-epdf-i="zoom-menu-button"] { display: flex !important; }
}
/* Altını/üstünü çizme ve zikzak: kaydedilen PDF'teki gibi ince (1 pt) görünsün; zikzak harflerin altına iner, yazıyı örtmez */
div[style*="bottom: 0px"][style*="width: 100%"][style*="pointer-events: none"]:not([style*="repeat-x"]) { transform: scaleY(0.5); transform-origin: bottom; }
div[style*="top: 50%"][style*="translateY(-50%)"][style*="width: 100%"][style*="pointer-events: none"] { transform: translateY(-50%) scaleY(0.5) !important; }
div[style*="repeat-x"][style*="pointer-events: none"] { transform: translateY(35%) scaleY(0.6); transform-origin: bottom; }
/* Tura Kalem açıkken görüntüleyicinin not menüsü gizli (seçim yalnızca kementle; işlemler kalem çubuğunda) */
:host([data-tura-pen]) [data-epdf-i="annotation"] { display: none !important; }
[data-epdf-i="annotation-toolbar"] { overflow-x: auto; overscroll-behavior-x: contain; scrollbar-width: none; }
[data-epdf-i="annotation-toolbar"]::-webkit-scrollbar { display: none; }
@media (max-width: 480px) {
  [data-epdf-i="annotation-toolbar"] { padding-inline: 8px; }
  [data-epdf-i="annotation-tools"] { gap: 4px; }
  [data-epdf-i="main-toolbar"] { padding-inline: 6px; gap: 4px; }
}
`;

/** Görüntüleyicinin gölge DOM'una Tura Belge'nin küçük stil eklerini koyar */
export function styleViewer(host: HTMLElement | null) {
  const root = host?.querySelector('embedpdf-container')?.shadowRoot;
  if (!root || root.querySelector('style[data-tura]')) return;
  const style = document.createElement('style');
  style.setAttribute('data-tura', '');
  style.textContent = VIEWER_CSS;
  root.appendChild(style);
  // Fare tekerleği araç çubuğunu yana kaydırır (sığmayan simgeler için)
  root.addEventListener(
    'wheel',
    (e) => {
      const ev = e as WheelEvent;
      const bar = ev.composedPath().find((n) => (n as HTMLElement).dataset?.epdfI === 'annotation-toolbar') as HTMLElement | undefined;
      if (!bar || bar.scrollWidth <= bar.clientWidth || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) return;
      bar.scrollLeft += ev.deltaY;
      ev.preventDefault();
    },
    { passive: false },
  );
}
