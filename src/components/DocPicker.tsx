// Tura Belge — yan yana açılacak belgeyi seçme penceresi
// SPDX-License-Identifier: AGPL-3.0-or-later
import { useMemo, useState } from 'react';
import type { DocMeta } from '../lib/storage';
import { fold } from '../ai/sources';
import { __, locale } from '../i18n';
import { Cover } from './Library';

const fmtDate = (t: number) => new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short' }).format(t);

export function DocPicker({
  docs,
  onPick,
  onCancel,
  onNewNotebook,
  onNewNote,
}: {
  docs: DocMeta[];
  onPick: (meta: DocMeta) => void;
  onCancel: () => void;
  /** Yanına boş bir defter aç (ör. solda slayt, sağda defter) */
  onNewNotebook?: () => void;
  onNewNote?: () => void;
}) {
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const f = fold(q.trim());
    return [...docs].filter((d) => !f || fold(d.name).includes(f)).sort((a, b) => b.updatedAt - a.updatedAt);
  }, [docs, q]);
  return (
    <div className="dialog-veil" role="presentation" onClick={onCancel}>
      <div className="dialog pickdlg" role="dialog" aria-modal="true" aria-labelledby="pick-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="pick-title">{__('Yanına hangi belge açılsın?')}</h2>
        <p className="muted small">{__('İki belge yan yana açılır; ikisinde de kalemle yazabilir, not alabilirsin. Her biri ayrı kaydedilir.')}</p>
        <div className="pickdlg__new">
          {onNewNotebook && (
            <button className="btn btn--ghost btn--sm" onClick={onNewNotebook}>
              {__('+ Yeni defter')}
            </button>
          )}
          {onNewNote && (
            <button className="btn btn--ghost btn--sm" onClick={onNewNote}>
              {__('+ Yeni not')}
            </button>
          )}
        </div>
        <input className="input" type="search" autoFocus value={q} placeholder={__('Belge ara…')} aria-label={__('Belge ara')} onChange={(e) => setQ(e.target.value)} />
        <ul className="pickdlg__list">
          {list.map((d) => (
            <li key={d.id}>
              <button onClick={() => onPick(d)}>
                <Cover meta={d} className="cover cover--mini" />
                <span>
                  <b>{d.name}</b>
                  <small>
                    {d.kind === 'md' ? __('Not') : d.kind === 'sheet' ? __('Tablo') : 'PDF'} · {fmtDate(d.updatedAt)}
                  </small>
                </span>
              </button>
            </li>
          ))}
          {!list.length && <li className="muted">{docs.length ? __('Eşleşen belge yok.') : __('Kitaplıkta başka belge yok.')}</li>}
        </ul>
        <div className="dialog__actions">
          <button className="btn btn--ghost" onClick={onCancel}>
            {__('Vazgeç')}
          </button>
        </div>
      </div>
    </div>
  );
}
