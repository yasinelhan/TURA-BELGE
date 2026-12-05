// Tura Belge — QR karesi çizme ve kamerayla okuma (eşitleme kodu, paylaşım bağlantısı)
// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useMemo, useRef, useState } from 'react';
import qrcode from 'qrcode-generator';
import { __ } from '../i18n';

export function QrCode({ text, label }: { text: string; label: string }) {
  const svg = useMemo(() => {
    const q = qrcode(0, 'M');
    q.addData(text);
    q.make();
    return q.createSvgTag({ cellSize: 5, margin: 3, scalable: true });
  }, [text]);
  return <div className="syncdlg__qr" role="img" aria-label={label} dangerouslySetInnerHTML={{ __html: svg }} />;
}

/** Kamerayla QR okur (tarayıcının yerleşik okuyucusu, yoksa jsQR) */
export function QrScanner({ accept, onCode, onClose, hint }: { accept: (text: string) => string | null; onCode: (code: string) => void; onClose: () => void; hint: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState<string | null>(null);
  // Kamera yalnızca bir kez açılsın; güncel işleyiciler ref'ten okunur
  const cb = useRef({ accept, onCode });
  useEffect(() => {
    cb.current = { accept, onCode };
  });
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
          const ok = text ? cb.current.accept(text) : null;
          if (ok) {
            cb.current.onCode(ok);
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
  }, []);
  return (
    <div className="syncdlg__scan">
      {err ? <p className="alert">{err}</p> : <video ref={video} playsInline muted aria-label={__('Kamera görüntüsü')} />}
      <p className="muted">{hint}</p>
      <button className="btn btn--ghost btn--sm" onClick={onClose}>
        {__('Vazgeç')}
      </button>
    </div>
  );
}
