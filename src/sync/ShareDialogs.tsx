// Tura Belge — "Bağlantıyla paylaş" ve "Bağlantıdan al" pencereleri
// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useState } from 'react';
import { __, locale } from '../i18n';
import { shareText } from '../lib/native';
import { Field, Seg } from '../tools/ui';
import { QrCode, QrScanner } from './Qr';
import { listShares, parseShareLink, peekShare, receiveShare, revokeShare, shareDoc, shareErrorText, shareUrl, type IncomingShare, type ShareDays, type ShareProgress, type ShareRec } from './paylas';

const fmtDay = (t: number) => new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(t);
const fmtSize = (b: number) => (b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1)} MB`);
const NAME_KEY = 'tura-belge:paylas-ad';

function Progress({ p }: { p: ShareProgress | null }) {
  if (!p) return null;
  return <progress className="sharedlg__progress" max={p.total} value={p.done} aria-label={__('İlerleme')} />;
}

/** Bir belge için paylaşım bağlantısı oluşturur; varsa etkin bağlantıları gösterir */
export function ShareDialog({ docId, name, onClose }: { docId: string; name: string; onClose: () => void }) {
  const [days, setDays] = useState<ShareDays>(() => (Number(localStorage.getItem('tura-belge:paylas-sure')) as ShareDays) || 7);
  const [from, setFrom] = useState(() => localStorage.getItem(NAME_KEY) ?? '');
  const [busy, setBusy] = useState<ShareProgress | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [shares, setShares] = useState<ShareRec[]>([]);
  const [made, setMade] = useState<ShareRec | null>(null);
  const [copied, setCopied] = useState(false);
  const [qr, setQr] = useState(false);

  useEffect(() => {
    void listShares().then((l) => setShares(l.filter((s) => s.docId === docId)));
  }, [docId]);

  const create = async () => {
    setErr(null);
    setBusy({ done: 0, total: 1 });
    try {
      localStorage.setItem('tura-belge:paylas-sure', String(days));
      localStorage.setItem(NAME_KEY, from.trim());
    } catch {
      /* depolama kapalı */
    }
    try {
      const rec = await shareDoc(docId, days, from, setBusy);
      setMade(rec);
      setShares((l) => [rec, ...l]);
    } catch (e) {
      setErr(shareErrorText(e));
    } finally {
      setBusy(null);
    }
  };
  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setErr(__('Kopyalanamadı; bağlantıyı seçip elle kopyala.'));
    }
  };
  const send = async (url: string) => {
    const ok = await shareText(__('“{0}” belgesini Tura Belge ile paylaştım: {1}', [name, url]), name).catch(() => false);
    if (!ok) await copy(url);
  };
  const revoke = async (code: string) => {
    try {
      await revokeShare(code);
      setShares((l) => l.filter((s) => s.code !== code));
      if (made?.code === code) setMade(null);
    } catch (e) {
      setErr(shareErrorText(e));
    }
  };

  const url = made ? shareUrl(made.code) : '';
  return (
    <div className="dialog-veil" role="presentation" onClick={() => !busy && onClose()}>
      <div className="dialog sharedlg" role="dialog" aria-modal="true" aria-labelledby="share-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="share-title">{__('Bağlantıyla paylaş')}</h2>
        <p className="muted small">{__('“{0}” cihazında şifrelenir, bağlantıyı alan kişi kendi kitaplığına ekler. Sunucu belgenin adını da içeriğini de göremez; bağlantıyı bilen herkes indirebilir.', [name])}</p>

        {made ? (
          <div className="sharedlg__made">
            <label className="field">
              <span className="field__label">{__('Bağlantı')}</span>
              <input className="input sharedlg__url" readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
            </label>
            <div className="sharedlg__row">
              <button className="btn btn--primary" onClick={() => void send(url)}>
                {__('Gönder…')}
              </button>
              <button className="btn btn--ghost" onClick={() => void copy(url)}>
                {copied ? __('Kopyalandı ✓') : __('Kopyala')}
              </button>
              <button className="btn btn--ghost" aria-pressed={qr} onClick={() => setQr((v) => !v)}>
                {__('QR')}
              </button>
            </div>
            {qr && <QrCode text={url} label={__('Paylaşım bağlantısının QR karesi')} />}
            <p className="muted small">{__('{0} tarihine kadar açılır; sonra sunucudan kendiliğinden silinir.', [fmtDay(made.until)])}</p>
          </div>
        ) : (
          <div className="pgdlg__body">
            <Field label={__('Ne kadar süre açık kalsın?')} group>
              <Seg
                label={__('Süre')}
                value={String(days)}
                onChange={(v) => setDays(Number(v) as ShareDays)}
                options={[
                  { v: '1', t: __('1 gün') },
                  { v: '7', t: __('7 gün') },
                  { v: '30', t: __('30 gün') },
                ]}
              />
            </Field>
            <Field label={__('Adın (isteğe bağlı)')} hint={__('Alan kişi “… paylaştı” diye görür.')}>
              <input className="input" value={from} maxLength={40} placeholder={__('ör. Ayşe')} onChange={(e) => setFrom(e.target.value)} />
            </Field>
          </div>
        )}

        <Progress p={busy} />
        {err && (
          <p className="alert" role="alert">
            {err}
          </p>
        )}

        {shares.filter((s) => s.code !== made?.code).length > 0 && (
          <div className="sharedlg__list">
            <p className="field__label">{__('Bu belgenin açık bağlantıları')}</p>
            <ul>
              {shares
                .filter((s) => s.code !== made?.code)
                .map((s) => (
                  <li key={s.code}>
                    <span>{__('{0} tarihine kadar', [fmtDay(s.until)])}</span>
                    <button className="btn btn--ghost btn--sm" onClick={() => void copy(shareUrl(s.code))}>
                      {__('Kopyala')}
                    </button>
                    <button className="btn btn--ghost btn--sm popmenu__danger" onClick={() => void revoke(s.code)}>
                      {__('Kaldır')}
                    </button>
                  </li>
                ))}
            </ul>
          </div>
        )}

        <div className="dialog__actions">
          {made ? (
            <>
              <button className="btn btn--ghost popmenu__danger" onClick={() => void revoke(made.code)}>
                {__('Paylaşımı kaldır')}
              </button>
              <button className="btn btn--primary" onClick={onClose}>
                {__('Tamam')}
              </button>
            </>
          ) : (
            <>
              <button className="btn btn--ghost" onClick={onClose} disabled={!!busy}>
                {__('Vazgeç')}
              </button>
              <button className="btn btn--primary" onClick={() => void create()} disabled={!!busy}>
                {busy ? __('Hazırlanıyor…') : __('Bağlantı oluştur')}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** Paylaşım bağlantısındaki belgeyi kitaplığa ekler */
export function ReceiveDialog({ code: initial, folderId, onClose, onAdded }: { code?: string; folderId?: string; onClose: () => void; onAdded: (docId: string) => void }) {
  const [text, setText] = useState('');
  const [code, setCode] = useState<string | null>(initial ?? null);
  const [share, setShare] = useState<IncomingShare | null>(null);
  const [busy, setBusy] = useState<ShareProgress | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [scan, setScan] = useState(false);

  useEffect(() => {
    if (!code) return;
    let live = true;
    peekShare(code)
      .then((s) => live && setShare(s))
      .catch((e) => live && setErr(shareErrorText(e)));
    return () => {
      live = false;
    };
  }, [code]);

  const openCode = (c: string | null) => {
    setErr(null);
    setShare(null);
    setCode(c);
  };
  const tryText = (t: string) => {
    const c = parseShareLink(t);
    if (c) openCode(c);
    else setErr(__('Bu bir Tura Belge paylaşım bağlantısına benzemiyor.'));
  };
  const paste = async () => {
    try {
      const t = await navigator.clipboard.readText();
      setText(t);
      tryText(t);
    } catch {
      setErr(__('Pano okunamadı; bağlantıyı kutuya yapıştır.'));
    }
  };
  const add = async () => {
    if (!share) return;
    setErr(null);
    setBusy({ done: 0, total: share.parts });
    try {
      const id = await receiveShare(share, folderId, setBusy);
      onAdded(id);
    } catch (e) {
      setErr(shareErrorText(e));
      setBusy(null);
    }
  };

  return (
    <div className="dialog-veil" role="presentation" onClick={() => !busy && onClose()}>
      <div className="dialog sharedlg" role="dialog" aria-modal="true" aria-labelledby="recv-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="recv-title">{__('Bağlantıdan belge al')}</h2>
        {!code && !scan && (
          <>
            <p className="muted small">{__('Arkadaşının gönderdiği Tura Belge bağlantısını yapıştır ya da QR karesini okut.')}</p>
            <form
              className="sharedlg__row"
              onSubmit={(e) => {
                e.preventDefault();
                tryText(text);
              }}
            >
              <input className="input" autoFocus value={text} placeholder="https://…#al=…" aria-label={__('Paylaşım bağlantısı')} onChange={(e) => setText(e.target.value)} />
              <button type="submit" className="btn btn--primary" disabled={!text.trim()}>
                {__('Aç')}
              </button>
            </form>
            <div className="sharedlg__row">
              <button className="btn btn--ghost btn--sm" onClick={() => void paste()}>
                {__('Panodan yapıştır')}
              </button>
              <button className="btn btn--ghost btn--sm" onClick={() => setScan(true)}>
                {__('QR okut')}
              </button>
            </div>
          </>
        )}
        {scan && (
          <QrScanner
            accept={parseShareLink}
            hint={__('Arkadaşının ekranındaki QR karesini kameraya tut.')}
            onClose={() => setScan(false)}
            onCode={(c) => {
              setScan(false);
              openCode(c);
            }}
          />
        )}
        {code && !share && !err && <p className="muted">{__('Bağlantı açılıyor…')}</p>}
        {share && (
          <div className="sharedlg__doc">
            <b>{share.info.name}</b>
            <span className="muted small">
              {[
                share.info.kind === 'md' ? __('Not') : share.info.kind === 'sheet' ? __('Tablo') : 'PDF',
                fmtSize(share.size),
                share.info.from ? __('{0} paylaştı', [share.info.from]) : null,
                share.until ? __('{0} tarihine kadar açık', [fmtDay(share.until)]) : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
        )}
        <Progress p={busy} />
        {err && (
          <p className="alert" role="alert">
            {err}
          </p>
        )}
        <div className="dialog__actions">
          {code && err && !initial && (
            <button className="btn btn--ghost" onClick={() => openCode(null)}>
              {__('Başka bağlantı')}
            </button>
          )}
          <button className="btn btn--ghost" onClick={onClose} disabled={!!busy}>
            {__('Vazgeç')}
          </button>
          {share && (
            <button className="btn btn--primary" onClick={() => void add()} disabled={!!busy}>
              {busy ? __('İndiriliyor…') : __('Kitaplığıma ekle')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
