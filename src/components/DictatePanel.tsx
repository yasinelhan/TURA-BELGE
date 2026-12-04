// Tura Belge — PDF'e sesle yazma: konuşulanlar bir kutuda toplanır, "Sayfaya ekle" ile metin kutusu olur
// SPDX-License-Identifier: AGPL-3.0-or-later
import { useState } from 'react';
import { __ } from '../i18n';
import { MicButton } from './MicButton';

interface Props {
  page: number;
  onAdd: (text: string) => void;
  onClose: () => void;
  onToast: (m: string) => void;
}

export function DictatePanel({ page, onAdd, onClose, onToast }: Props) {
  const [text, setText] = useState('');
  return (
    <aside className="dictate" role="dialog" aria-label={__('Sesle yaz')}>
      <header className="dictate__head">
        <b>{__('Sesle yaz')}</b>
        <span>{__('Sayfa {0}', [page])}</span>
      </header>
      <div className="dictate__row">
        <textarea
          className="dictate__text"
          value={text}
          rows={4}
          placeholder={__('Mikrofona dokun ve konuş; yazılanları burada düzeltebilirsin.')}
          onChange={(e) => setText(e.target.value)}
          aria-label={__('Sesle yazılan metin')}
        />
        <MicButton onText={(t) => setText((v) => (v && !/\s$/.test(v) ? v + ' ' : v) + t)} onToast={onToast} />
      </div>
      <div className="dictate__actions">
        <button type="button" className="btn btn--ghost btn--sm" onClick={onClose}>
          {__('Vazgeç')}
        </button>
        <button type="button" className="btn btn--primary btn--sm" disabled={!text.trim()} onClick={() => onAdd(text.trim())}>
          {__('Sayfaya ekle')}
        </button>
      </div>
    </aside>
  );
}
