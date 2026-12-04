// Tura Belge — not kartı için ses kaydı (mikrofon). Düşük bit hızı: kısa notlar PDF'i şişirmez.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { __ } from '../i18n';

export interface Recording {
  /** Kaydı bitirir; ses (base64), tür ve süre döner */
  stop: () => Promise<{ data: string; mime: string; dur: number }>;
  cancel: () => void;
  /** 0–1 arası ses düzeyi (dalga göstergesi için) */
  level: () => number;
  /** Duraklat / sürdür (desteklenmiyorsa bir şey yapmaz) */
  pause: () => void;
  resume: () => void;
  /** Ham kayıt (base64'e çevirmeden; uzun ders kayıtları için) */
  stopBlob: () => Promise<{ blob: Blob; dur: number }>;
}

const TYPES = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm'];

export function canRecord(): boolean {
  return typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
}

const toBase64 = (blob: Blob) =>
  new Promise<string>((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => no(r.error);
    r.readAsDataURL(blob);
  });

export async function startRecording(opts: { bitrate?: number } = {}): Promise<Recording> {
  if (!canRecord()) throw new Error(__('Bu cihazda ya da tarayıcıda ses kaydı desteklenmiyor.'));
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
  } catch (err) {
    const n = (err as Error)?.name;
    throw new Error(
      n === 'NotAllowedError' || n === 'SecurityError'
        ? __('Mikrofon izni verilmedi. Ayarlardan Tura Belge’ye mikrofon izni verip yeniden dene.')
        : n === 'NotFoundError'
          ? __('Mikrofon bulunamadı.')
          : __('Mikrofon açılamadı: {0}', [(err as Error)?.message ?? String(err)]),
    );
  }
  const mime = TYPES.find((t) => MediaRecorder.isTypeSupported?.(t)) ?? '';
  const rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: opts.bitrate ?? 24000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const t0 = performance.now();
  rec.start(1000);

  // Ses düzeyi (kayıt sürerken küçük gösterge)
  let analyser: AnalyserNode | null = null;
  let ctx: AudioContext | null = null;
  try {
    ctx = new AudioContext();
    analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    ctx.createMediaStreamSource(stream).connect(analyser);
  } catch {
    /* gösterge isteğe bağlı */
  }
  const buf = new Uint8Array(128);
  const end = () => {
    stream.getTracks().forEach((t) => t.stop());
    void ctx?.close().catch(() => {});
  };

  return {
    level: () => {
      if (!analyser) return 0;
      analyser.getByteTimeDomainData(buf);
      let peak = 0;
      for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
      return Math.min(1, peak / 64);
    },
    pause: () => {
      if (rec.state === 'recording') rec.pause?.();
    },
    resume: () => {
      if (rec.state === 'paused') rec.resume?.();
    },
    stopBlob: () =>
      new Promise((ok, no) => {
        rec.onstop = () => {
          end();
          try {
            const type = rec.mimeType || mime || 'audio/webm';
            ok({ blob: new Blob(chunks, { type: type.split(';')[0] }), dur: (performance.now() - t0) / 1000 });
          } catch (e) {
            no(e);
          }
        };
        if (rec.state !== 'inactive') rec.stop();
      }),
    cancel: () => {
      rec.onstop = null;
      if (rec.state !== 'inactive') rec.stop();
      end();
    },
    stop: () =>
      new Promise((ok, no) => {
        rec.onstop = async () => {
          end();
          try {
            const type = rec.mimeType || mime || 'audio/webm';
            const blob = new Blob(chunks, { type });
            ok({ data: await toBase64(blob), mime: type.split(';')[0], dur: (performance.now() - t0) / 1000 });
          } catch (e) {
            no(e);
          }
        };
        if (rec.state !== 'inactive') rec.stop();
      }),
  };
}
