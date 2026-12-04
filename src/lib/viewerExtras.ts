// Tura Belge — görüntüleyiciye eklenen komutlar: seçili metni asistana sor, çevir, internette ara
// SPDX-License-Identifier: AGPL-3.0-or-later
import type { AnnotationPlugin, CommandsPlugin, PluginRegistry, SelectionPlugin, UIPlugin } from '@embedpdf/react-pdf-viewer';
import { PdfAnnotationSubtype, PdfBlendMode } from '@embedpdf/models';
import { __ } from '../i18n';
import { NOTE_COLOR, emptyNote, type NoteRef } from '../notes/noteData';

const TURKISH = /[çğıöşüÇĞİÖŞÜ]/;

/** Seçili metin ve bulunduğu sayfa (1'den başlar) */
export interface PickedText {
  text: string;
  page: number;
}
/** Düzenleyicinin seçim menüsüne verdiği işler (asistan paneli) */
export interface SelectionHandlers {
  ask: (t: PickedText) => void;
  translate: (t: PickedText) => void;
  /** Not kartını aç (ses, bağlantı, not) */
  openNote: (ref: NoteRef) => void;
}

async function picked(registry: PluginRegistry, documentId: string): Promise<PickedText | null> {
  const scope = registry.getPlugin<SelectionPlugin>('selection')?.provides().forDocument(documentId);
  if (!scope) return null;
  const text = await selectedText(registry, documentId);
  if (!text) return null;
  const page = (scope.getFormattedSelection()[0]?.pageIndex ?? 0) + 1;
  return { text, page };
}

async function selectedText(registry: PluginRegistry, documentId: string): Promise<string> {
  const scope = registry.getPlugin<SelectionPlugin>('selection')?.provides().forDocument(documentId);
  if (!scope) return '';
  const parts = await scope.getSelectedText().toPromise();
  return parts.join(' ').replace(/\s+/g, ' ').trim().slice(0, 4000);
}

// Yeni sekmede açar; düzenleyiciden asla ayrılmaz ("noopener" window.open'ı null döndürdüğü için bağlantıyla açılır)
export function openExternal(url: string) {
  const a = document.createElement('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Metin seçim menüsüne "Asistana sor", "Çevir" ve "İnternette ara" düğmelerini ekler */
export function addSelectionActions(registry: PluginRegistry, handlers: () => SelectionHandlers | null) {
  const commands = registry.getPlugin<CommandsPlugin>('commands')?.provides();
  const ui = registry.getPlugin<UIPlugin>('ui')?.provides();
  if (!commands || !ui) return;

  commands.registerCommand({
    id: 'tura:ask',
    label: __('Asistana sor'),
    icon: 'turaAsk',
    categories: ['selection', 'tura-ask'],
    action: async ({ documentId }) => {
      const p = await picked(registry, documentId);
      if (p) handlers()?.ask(p);
    },
  });
  commands.registerCommand({
    id: 'tura:translate',
    label: __('Çevir'),
    icon: 'turaTranslate',
    categories: ['selection', 'tura-translate'],
    action: async ({ documentId }) => {
      const p = await picked(registry, documentId);
      if (!p) return;
      const h = handlers();
      if (h) {
        h.translate(p);
        return;
      }
      // Türkçe metin İngilizceye, diğer diller Türkçeye çevrilir
      const target = TURKISH.test(p.text) ? 'en' : 'tr';
      openExternal(`https://translate.google.com/?sl=auto&tl=${target}&text=${encodeURIComponent(p.text)}&op=translate`);
    },
  });
  commands.registerCommand({
    id: 'tura:web-search',
    label: __('İnternette ara'),
    icon: 'turaWebSearch',
    categories: ['selection', 'tura-web-search'],
    action: async ({ documentId }) => {
      const text = await selectedText(registry, documentId);
      if (text) openExternal(`https://www.google.com/search?q=${encodeURIComponent(text.slice(0, 300))}`);
    },
  });

  // Not kartı: seçili metni vurgular ve karta ses, bağlantı ya da not eklenir
  commands.registerCommand({
    id: 'tura:note-new',
    label: __('Not kartı: ses, bağlantı, not'),
    icon: 'turaNoteCard',
    categories: ['selection', 'tura-note'],
    action: async ({ documentId }) => {
      const sel = registry.getPlugin<SelectionPlugin>('selection')?.provides().forDocument(documentId);
      const scope = registry.getPlugin<AnnotationPlugin>('annotation')?.provides().forDocument(documentId);
      if (!sel || !scope) return;
      const parts = sel.getFormattedSelection();
      if (!parts.length) return;
      const text = await selectedText(registry, documentId);
      let first: NoteRef | null = null;
      for (const g of parts) {
        const id = crypto.randomUUID();
        scope.createAnnotation(g.pageIndex, {
          id,
          type: PdfAnnotationSubtype.HIGHLIGHT,
          pageIndex: g.pageIndex,
          rect: g.rect,
          segmentRects: g.segmentRects,
          strokeColor: NOTE_COLOR,
          color: NOTE_COLOR,
          opacity: 0.45,
          blendMode: PdfBlendMode.Multiply,
          flags: ['print'],
          created: new Date(),
          custom: { text, tn: emptyNote() },
        } as never);
        first ??= { pageIndex: g.pageIndex, id };
      }
      sel.clear();
      if (first) {
        scope.selectAnnotation(first.pageIndex, first.id);
        handlers()?.openNote(first);
      }
    },
  });
  // Seçili nota (vurgu, yorum, şekil…) not kartı ekle / aç
  commands.registerCommand({
    id: 'tura:note-card',
    label: __('Not kartı: ses, bağlantı, not'),
    icon: 'turaNoteCard',
    categories: ['annotation', 'tura-note'],
    action: ({ documentId }) => {
      const scope = registry.getPlugin<AnnotationPlugin>('annotation')?.provides().forDocument(documentId);
      const o = scope?.getSelectedAnnotations()[0]?.object;
      if (o) handlers()?.openNote({ pageIndex: o.pageIndex, id: o.id });
    },
  });

  const annMenu = ui.getSchema().selectionMenus.annotation;
  if (annMenu && !annMenu.items.some((i) => i.id === 'tura-note-card')) {
    const at = annMenu.items.findIndex((i) => i.id === 'comment-button');
    const items = [...annMenu.items];
    items.splice(at + 1, 0, { type: 'command-button', id: 'tura-note-card', commandId: 'tura:note-card', variant: 'icon', categories: ['annotation'] } as never);
    ui.mergeSchema({ selectionMenus: { ...ui.getSchema().selectionMenus, annotation: { ...annMenu, items } } });
  }

  const menu = ui.getSchema().selectionMenus.selection;
  if (!menu || menu.items.some((i) => i.id === 'tura-ask')) return;
  ui.mergeSchema({
    selectionMenus: {
      ...ui.getSchema().selectionMenus,
      selection: {
        ...menu,
        items: [
          { type: 'command-button', id: 'tura-ask', commandId: 'tura:ask', variant: 'icon-text', categories: ['selection'] },
          { type: 'divider', id: 'tura-divider-0' },
          { type: 'command-button', id: 'tura-note-new', commandId: 'tura:note-new', variant: 'icon', categories: ['selection'] },
          ...menu.items,
          { type: 'divider', id: 'tura-divider' },
          { type: 'command-button', id: 'tura-translate', commandId: 'tura:translate', variant: 'icon', categories: ['selection'] },
          { type: 'command-button', id: 'tura-web-search', commandId: 'tura:web-search', variant: 'icon', categories: ['selection'] },
        ],
        visibilityDependsOn: menu.visibilityDependsOn
          ? { ...menu.visibilityDependsOn, itemIds: [...(menu.visibilityDependsOn.itemIds ?? []), 'tura-ask', 'tura-note-new', 'tura-translate', 'tura-web-search'] }
          : undefined,
      },
    },
  });
}
