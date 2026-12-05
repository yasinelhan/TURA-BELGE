// Tura Belge — kitaplık arama sonuçları (belge adı, sayfa yazısı, taranmış sayfa, el yazısı)
// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useMemo, useRef, useState } from 'react';
import type { DocMeta } from '../lib/storage';
import { __, N_ } from '../i18n';
import { indexDocs, searchLibrary, staleDocs, type IndexProgress, type SearchHit, type SearchProgress } from './library';

const SRC: Record<SearchHit['src'], string> = { ad: N_('belge adı'), metin: N_('sayfa yazısı'), tarama: N_('taranmış sayfa'), yazi: N_('el yazısı') };

export function LibrarySearch({ query, docs, onOpen }: { query: string; docs: DocMeta[]; onOpen: (meta: DocMeta, page?: number) => void }) {
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [prog, setProg] = useState<SearchProgress | null>(null);
  const [stale, setStale] = useState<DocMeta[]>([]);
  const [indexing, setIndexing] = useState<IndexProgress | null>(null);
  const [indexMsg, setIndexMsg] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const stop = useRef<AbortController | null>(null);

  // Yazarken her harfte değil, kısa bir duraksamadan sonra aranır
  useEffect(() => {
    const ac = new AbortController();
    const t = window.setTimeout(() => {
      setProg({ done: 0, total: docs.length });
      void searchLibrary(query, docs, {
        signal: ac.signal,
        onPartial: (h, p) => {
          if (ac.signal.aborted) return;
          setHits(h);
          setProg(p);
        },
      }).then((h) => {
        if (ac.signal.aborted) return;
        setHits(h);
        setProg(null);
      });
    }, 220);
    return () => {
      ac.abort();
      window.clearTimeout(t);
    };
  }, [query, docs, round]);

  useEffect(() => {
    let live = true;
    void staleDocs(docs).then((s) => live && setStale(s));
    return () => {
      live = false;
    };
  }, [docs, round]);

  const runIndex = async () => {
    const ac = new AbortController();
    stop.current = ac;
    setIndexMsg(null);
    setIndexing({ doc: 0, docs: stale.length, name: '', page: 0, pages: 0 });
    try {
      const r = await indexDocs(stale, setIndexing, ac.signal);
      setIndexMsg(__('{0} sayfa tanındı. Artık taranmış sayfalarda ve el yazısında da aranıyor.', [r.pages]));
    } catch (e) {
      if ((e as DOMException)?.name !== 'AbortError') setIndexMsg(__('Yazı tanıma yapılamadı: {0}', [(e as Error).message]));
    } finally {
      setIndexing(null);
      stop.current = null;
      setRound((n) => n + 1);
    }
  };

  // Sonuçlar belge belge gruplanır
  const groups = useMemo(() => {
    const m = new Map<string, { doc: DocMeta; hits: SearchHit[] }>();
    for (const h of hits) {
      const g = m.get(h.doc.id) ?? { doc: h.doc, hits: [] };
      g.hits.push(h);
      m.set(h.doc.id, g);
    }
    return [...m.values()];
  }, [hits]);
  const pageHits = hits.filter((h) => h.src !== 'ad').length;

  return (
    <div className="libsearch">
      <p className="libsearch__status" role="status" aria-live="polite">
        {prog
          ? __('Aranıyor… {0}/{1} belge', [prog.done, prog.total])
          : hits.length
            ? __('{0} belgede {1} sonuç', [groups.length, pageHits || hits.length])
            : __('Sonuç yok.')}
      </p>

      {(stale.length > 0 || indexing || indexMsg) && (
        <div className="libsearch__ocr">
          {indexing ? (
            <>
              <span>
                {indexing.name
                  ? __('“{0}” ({1}/{2}): {3}/{4} sayfa tanınıyor…', [indexing.name, indexing.doc, indexing.docs, indexing.page, indexing.pages])
                  : __('Yazı tanıma hazırlanıyor…')}
              </span>
              <progress max={Math.max(1, indexing.docs)} value={indexing.doc - 1 + (indexing.pages ? indexing.page / indexing.pages : 0)} aria-label={__('İlerleme')} />
              <button className="btn btn--ghost btn--sm" onClick={() => stop.current?.abort()}>
                {__('Durdur')}
              </button>
            </>
          ) : stale.length > 0 ? (
            <>
              <span>
                {__('Taranmış sayfalar ve el yazısı henüz aranmıyor ({0} belge). Yazı tanıma bu cihazda yapılır; sayfa sayısına göre birkaç dakika sürebilir.', [stale.length])}
              </span>
              <button className="btn btn--primary btn--sm" onClick={() => void runIndex()}>
                {__('Bunları da tara')}
              </button>
            </>
          ) : (
            <span>{indexMsg}</span>
          )}
        </div>
      )}

      <ul className="libsearch__list">
        {groups.map((g) => (
          <li key={g.doc.id} className="libsearch__doc">
            <button className="libsearch__docname" onClick={() => onOpen(g.doc)}>
              <b>{g.doc.name}</b>
              <small>{g.doc.kind === 'md' ? __('Not') : g.doc.kind === 'sheet' ? __('Tablo') : 'PDF'}</small>
            </button>
            <ul>
              {g.hits
                .filter((h) => h.src !== 'ad')
                .slice(0, 6)
                .map((h, i) => (
                  <li key={`${h.n}-${h.src}-${i}`}>
                    <button className="libsearch__hit" onClick={() => onOpen(h.doc, h.n)}>
                      <span className="libsearch__where">
                        {g.doc.kind === 'md' ? (h.title ?? __('Bölüm {0}', [h.n ?? 1])) : g.doc.kind === 'sheet' ? (h.title ?? __('Sayfa {0}', [h.n ?? 1])) : __('Sayfa {0}', [h.n ?? 1])}
                        {h.src !== 'metin' && <em className={`libsearch__tag libsearch__tag--${h.src}`}>{__(SRC[h.src])}</em>}
                      </span>
                      {h.snippet && (
                        <span className="libsearch__snip">
                          {h.snippet[0]}
                          <mark>{h.snippet[1]}</mark>
                          {h.snippet[2]}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              {g.hits.filter((h) => h.src !== 'ad').length > 6 && <li className="muted small">{__('ve {0} sayfa daha', [g.hits.filter((h) => h.src !== 'ad').length - 6])}</li>}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}
