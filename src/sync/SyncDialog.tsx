// Tura Belge — "Cihazları eşitle" penceresi: kod oluştur / koda bağlan, QR, cihazlar, yedekle / geri yükle
// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useMemo, useRef, useState } from 'react';
import qrcode from 'qrcode-generator';
import { __, locale } from '../i18n';
import { downloadFile } from '../lib/download';
import { SYNC_URL } from '../config';
import { checkCode, formatCode, normalizeCode } from './kod';
import {
  createGroup,
  getConf,
  joinGroup,
  leaveGroup,
  listDevices,
  renewCode,
  serverUrl,
  setDeviceName,
  suggestedDeviceName,
  syncErrorText,
  syncNow,
  type Device,
  type SyncConf,
} from './engine';
import { backupFileName, exportBackup, importBackup, type BackupProgress } from './yedek';
import { useSyncStatus } from './SyncButton';

const ago = (t?: number) => {
  if (!t) return __('henüz eşitlenmedi');
  const s = Math.round((Date.now() - t) / 1000);
  const rtf = new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' });
  if (s < 45) return __('az önce');
  if (s < 3600) return rtf.format(-Math.round(s / 60), 'minute');
  if (s < 86400) return rtf.format(-Math.round(s / 3600), 'hour');
  return rtf.format(-Math.round(s / 86400), 'day');
};

function QrCode({ text }: { text: string }) {
  const svg = useMemo(() => {
    const q = qrcode(0, 'M');
    q.addData(text);
    q.make();
    return q.createSvgTag({ cellSize: 5, margin: 3, scalable: true });
  }, [text]);
  return <div className="syncdlg__qr" role="img" aria-label={__('Eşitleme kodunun QR karesi')} dangerouslySetInnerHTML={{ __html: svg }} />;
}

/** Kamerayla QR okur (tarayıcının yerleşik okuyucusu, yoksa jsQR) */
function QrScanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let live = true;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        type BD = { detect(s: CanvasImageSource): Promise<{ rawValue: string }[]> };
        const Ctor = (window as unknown as { BarcodeDetector?: { new (o: { formats: string[] }): BD; getSupportedFormats?: () => Promise<string[]> } }).BarcodeDetector;
        const formats: string[] = (await Ctor?.getSupportedFormats?.().catch((): string[] => [])) ?? [];
        const native = Ctor && formats.includes('qr_code') ? new Ctor({ formats: ['qr_code'] }) : null;
        const jsQR = native ? null : (await import('jsqr')).default;
        const c = document.createElement('canvas');
        const g = c.getContext('2d', { willReadFrequently: true })!;
        const tick = async () => {
          if (!live) return;
          let text: string | undefined;
          if (v.readyState >= 2) {
            if (native) text = (await native.detect(v).catch(() => []))[0]?.rawValue;
            else if (jsQR) {
              const w = Math.min(640, v.videoWidth);
              const h = Math.round((v.videoHeight * w) / (v.videoWidth || 1));
              c.width = w;
              c.height = h;
              g.drawImage(v, 0, 0, w, h);
              text = jsQR(g.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' })?.data;
            }
          }
          if (text && checkCode(text)) {
            onCode(formatCode(text));
            return;
          }
          raf = requestAnimationFrame(() => void tick());
        };
        void tick();
      } catch {
        setErr(__('Kamera açılamadı. Kodu elle yazabilirsin.'));
      }
    })();
    return () => {
      live = false;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onCode]);
  return (
    <div className="syncdlg__scan">
      {err ? <p className="alert">{err}</p> : <video ref={video} playsInline muted aria-label={__('Kamera görüntüsü')} />}
      <p className="muted">{__('Öteki cihazda “Kodu göster”e dokunup çıkan QR karesini kameraya tut.')}</p>
      <button className="btn btn--ghost btn--sm" onClick={onClose}>
        {__('Vazgeç')}
      </button>
    </div>
  );
}

export function SyncDialog({ onClose, onRestored }: { onClose: () => void; onRestored: () => void }) {
  const status = useSyncStatus();
  const [conf, setConf] = useState<SyncConf | null | undefined>(undefined);
  const [name, setName] = useState(suggestedDeviceName());
  const [shared, setShared] = useState(false);
  const [code, setCode] = useState('');
  const [url, setUrl] = useState(serverUrl() || '');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [showCode, setShowCode] = useState(false);
  const [scan, setScan] = useState(false);
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [confirm, setConfirm] = useState<'leave' | 'renew' | null>(null);
  const [bk, setBk] = useState<{ p?: BackupProgress; msg?: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const reload = async () => {
    const c = await getConf();
    setConf(c);
    if (c) {
      setName(c.deviceName);
      listDevices()
        .then(setDevices)
        .catch(() => setDevices(null));
    }
  };
  useEffect(() => {
    void reload();
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [busy, onClose]);
  // eşitleme bitince cihaz listesi ve son eşitleme yenilenir
  useEffect(() => {
    if (status.phase === 'idle' && conf) void reload();
  }, [status.phase, status.lastSync]); // eslint-disable-line react-hooks/exhaustive-deps

  const needUrl = !SYNC_URL;
  const run = async (label: string, fn: () => Promise<void>) => {
    setErr(null);
    setBusy(label);
    try {
      if (needUrl) {
        const u = url.trim().replace(/\/+$/, '');
        if (!/^https?:\/\//.test(u)) throw new Error(__('Eşitleme sunucusunun adresini yaz (https://… ile başlar).'));
        localStorage.setItem('tura-belge:esitleme-sunucu', u);
      }
      await fn();
      await reload();
    } catch (e) {
      setErr(e instanceof Error && !('code' in e) ? e.message : syncErrorText(e));
    } finally {
      setBusy(null);
    }
  };
  const create = () =>
    run(__('Kod oluşturuluyor…'), async () => {
      await createGroup(name, shared, needUrl ? url.trim() : undefined);
      setShowCode(true);
    });
  const join = (c = code) =>
    run(__('Bağlanılıyor…'), async () => {
      if (!checkCode(c)) throw new Error(__('Kod hatalı görünüyor. TURA- ile başlayan 20 karakterlik kodu denetle.'));
      await joinGroup(c, name, shared, needUrl ? url.trim() : undefined);
    });
  const leave = (drop: boolean) =>
    run(__('Çıkılıyor…'), async () => {
      setConfirm(null);
      await leaveGroup(drop);
      setDevices(null);
      if (drop) onRestored();
    });
  const renew = () =>
    run(__('Kod yenileniyor…'), async () => {
      setConfirm(null);
      await renewCode();
      setShowCode(true);
    });

  const backup = async () => {
    setBk({ msg: __('Yedek hazırlanıyor…') });
    try {
      const { blob, count } = await exportBackup((p) => setBk({ p, msg: __('Yedek hazırlanıyor…') }));
      const r = await downloadFile(backupFileName(), blob);
      setBk({
        msg:
          r === 'saved'
            ? __('Yedek kaydedildi: {0} belge, {1} MB. Yedeği bu cihazın dışında (bilgisayar, bellek, bulut) sakla.', [count, (blob.size / 1048576).toFixed(1)])
            : r === 'declined'
              ? __('Yedekleme iptal edildi')
              : __('Bu görünümde indirme kullanılamıyor'),
      });
    } catch (e) {
      console.error(e);
      setBk({ msg: __('Yedek oluşturulamadı') });
    }
  };
  const restore = async (f: File) => {
    setBk({ msg: __('Yedek okunuyor…') });
    try {
      const r = await importBackup(f, (p) => setBk({ p, msg: __('Geri yükleniyor…') }));
      setBk({ msg: __('Geri yüklendi: {0} yeni, {1} güncellenen belge; {2} belge zaten daha yeniydi. {3} klasör, {4} LaTeX projesi eklendi.', [r.added, r.updated, r.skipped, r.folders, r.tex]) });
      onRestored();
      if (conf) void syncNow();
    } catch (e) {
      console.error(e);
      setBk({ msg: __('Bu dosya bir Tura Belge yedeği değil ya da bozuk.') });
    }
  };

  const pct = status.progress ? Math.round((100 * status.progress.done) / Math.max(1, status.progress.total)) : null;

  return (
    <div className="dialog-veil" role="presentation" onClick={() => !busy && onClose()}>
      <div className="dialog syncdlg" role="dialog" aria-modal="true" aria-labelledby="syncdlg-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="syncdlg-title">{__('Cihazları eşitle')}</h2>

        {conf === undefined ? null : !conf ? (
          <>
            <p className="muted">
              {__('Tablette başla, bilgisayarda devam et: aynı eşitleme kodunu giren cihazlar kitaplığı paylaşır. Belgeler cihazda şifrelenir; sunucu adlarını da içeriklerini de göremez. Hesap gerekmez.')}
            </p>
            <label className="field">
              <span className="field__label">{__('Bu cihazın adı')}</span>
              <input className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder={__('ör. Evdeki tablet')} />
            </label>
            <label className="check">
              <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />
              <span>{__('Ortak bilgisayar (okul, kütüphane): çıkarken bu bilgisayardaki kopyaları silmeyi öner')}</span>
            </label>
            {needUrl && (
              <label className="field">
                <span className="field__label">{__('Eşitleme sunucusu')}</span>
                <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://tura-esitleme.….workers.dev" inputMode="url" spellCheck={false} />
              </label>
            )}
            <div className="syncdlg__two">
              <section>
                <h3>{__('İlk cihaz')}</h3>
                <p className="muted">{__('Bu cihazda bir kod oluştur; öteki cihazlarına bu kodu gireceksin.')}</p>
                <button className="btn btn--primary" disabled={!!busy} onClick={() => void create()}>
                  {__('Eşitleme kodu oluştur')}
                </button>
              </section>
              <section>
                <h3>{__('Kodun var mı?')}</h3>
                <p className="muted">{__('Öteki cihazda oluşturduğun kodu yaz ya da QR karesini okut.')}</p>
                <form
                  className="syncdlg__join"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void join();
                  }}
                >
                  <input
                    className="input syncdlg__codein"
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    placeholder="TURA-XXXXX-XXXXX-XXXXX-XXXXX"
                    aria-label={__('Eşitleme kodu')}
                    autoCapitalize="characters"
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <button className="btn btn--primary" type="submit" disabled={!!busy || normalizeCode(code).length < 20}>
                    {__('Bağlan')}
                  </button>
                </form>
                {typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && (
                  <button className="btn btn--ghost btn--sm" onClick={() => setScan(true)} disabled={!!busy}>
                    {__('QR okut')}
                  </button>
                )}
              </section>
            </div>
            {scan && (
              <QrScanner
                onClose={() => setScan(false)}
                onCode={(c) => {
                  setScan(false);
                  setCode(c);
                  void join(c);
                }}
              />
            )}
          </>
        ) : (
          <>
            <div className={`syncdlg__state syncdlg__state--${status.phase}`} role="status" aria-live="polite">
              <i aria-hidden="true" />
              <div>
                <b>
                  {status.phase === 'busy'
                    ? status.msg ?? __('Eşitleniyor…')
                    : status.phase === 'error' || status.phase === 'offline'
                      ? status.msg
                      : __('Son eşitleme: {0}', [ago(status.lastSync ?? conf.lastSync)])}
                </b>
                {status.phase === 'idle' && (status.got || status.sent) ? (
                  <small>{__('{0} belge alındı, {1} değişiklik gönderildi', [status.got ?? 0, status.sent ?? 0])}</small>
                ) : null}
                {pct !== null && <progress max={100} value={pct} aria-label={__('İlerleme')} />}
              </div>
              <button className="btn btn--primary btn--sm" disabled={status.phase === 'busy' || !!busy} onClick={() => void syncNow()}>
                {__('Şimdi eşitle')}
              </button>
            </div>

            <section className="syncdlg__code">
              <h3>{__('Eşitleme kodun')}</h3>
              <div className="syncdlg__coderow">
                <code>{showCode ? conf.code : `${conf.code.slice(0, 10)}-•••••-•••••-•••••`}</code>
                <button className="btn btn--ghost btn--sm" onClick={() => setShowCode((v) => !v)}>
                  {showCode ? __('Gizle') : __('Kodu göster')}
                </button>
                {showCode && (
                  <button className="btn btn--ghost btn--sm" onClick={() => void navigator.clipboard?.writeText(conf.code)}>
                    {__('Kopyala')}
                  </button>
                )}
              </div>
              {showCode && <QrCode text={conf.code} />}
              <p className="muted small">{__('Öteki cihazda “Cihazları eşitle → Kodun var mı?” bölümüne bu kodu yaz ya da QR karesini okut. Kodu bilen kitaplığına erişebilir; yalnızca kendi cihazlarına gir.')}</p>
            </section>

            <section>
              <h3>{__('Cihazlar')}</h3>
              <label className="field field--inline">
                <span className="field__label">{__('Bu cihazın adı')}</span>
                <input className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} onBlur={() => void setDeviceName(name)} />
              </label>
              {devices ? (
                <ul className="syncdlg__devices">
                  {devices.map((d) => (
                    <li key={d.id}>
                      <span>{d.name}</span>
                      <small>{d.me ? __('bu cihaz') : ago(d.at)}</small>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted small">{__('Cihaz listesi alınamadı.')}</p>
              )}
              <div className="syncdlg__actions">
                <button className="btn btn--ghost btn--sm" disabled={!!busy} onClick={() => setConfirm('leave')}>
                  {__('Bu cihazı gruptan çıkar')}
                </button>
                <button className="btn btn--ghost btn--sm" disabled={!!busy} onClick={() => setConfirm('renew')}>
                  {__('Kodu yenile')}
                </button>
              </div>
              {confirm === 'leave' && (
                <div className="syncdlg__confirm" role="alertdialog" aria-label={__('Gruptan çık')}>
                  <p>{__('Bu cihaz artık eşitlenmez. Bu cihazdaki belgeler ne olsun?')}</p>
                  <button className="btn btn--ghost btn--sm" onClick={() => setConfirm(null)}>
                    {__('Vazgeç')}
                  </button>
                  <button className={conf.shared ? 'btn btn--ghost btn--sm' : 'btn btn--primary btn--sm'} onClick={() => void leave(false)}>
                    {__('Bu cihazda kalsın')}
                  </button>
                  <button className={conf.shared ? 'btn btn--primary btn--sm' : 'btn btn--ghost btn--sm'} onClick={() => void leave(true)}>
                    {__('Bu cihazdan sil')}
                  </button>
                </div>
              )}
              {confirm === 'renew' && (
                <div className="syncdlg__confirm" role="alertdialog" aria-label={__('Kodu yenile')}>
                  <p>{__('Yeni bir kod oluşturulur ve eski kod geçersiz olur (ör. kodu başkası öğrendiyse). Öteki cihazlarına yeni kodu yeniden girmen gerekir.')}</p>
                  <button className="btn btn--ghost btn--sm" onClick={() => setConfirm(null)}>
                    {__('Vazgeç')}
                  </button>
                  <button className="btn btn--primary btn--sm" onClick={() => void renew()}>
                    {__('Kodu yenile')}
                  </button>
                </div>
              )}
            </section>
          </>
        )}

        {busy && (
          <p className="muted" role="status">
            {busy}
          </p>
        )}
        {err && (
          <p className="alert" role="alert">
            {err}
          </p>
        )}

        <section className="syncdlg__backup">
          <h3>{__('Yedek')}</h3>
          <p className="muted small">{__('Bütün kitaplığı (belgeler, notlar, tablolar, ders kayıtları, klasörler, LaTeX projeleri) tek dosyaya al. Geri yüklerken kitaplıkla birleştirilir; hiçbir belge silinmez.')}</p>
          <div className="syncdlg__actions">
            <button className="btn btn--ghost" onClick={() => void backup()} disabled={!!bk?.p && !bk.msg?.startsWith(__('Yedek kaydedildi'))}>
              {__('Kitaplığı yedekle')}
            </button>
            <button className="btn btn--ghost" onClick={() => fileRef.current?.click()}>
              {__('Yedekten geri yükle')}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".turayedek,application/zip"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void restore(f);
              }}
            />
          </div>
          {bk && (
            <p className="muted small" role="status">
              {bk.msg}
              {bk.p && bk.p.total ? ` ${bk.p.done}/${bk.p.total}` : ''}
            </p>
          )}
        </section>

        <div className="dialog__actions">
          <button className="btn btn--ghost" onClick={onClose} disabled={!!busy}>
            {__('Kapat')}
          </button>
        </div>
      </div>
    </div>
  );
}
