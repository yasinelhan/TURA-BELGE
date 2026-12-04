// Tura Belge — sesle yazma düğmesi: konuşmayı yazıya çevirip bulunduğu yere ekler
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Sırayla şunlar denenir:
//  1. Tarayıcının canlı konuşma tanıması (Chrome, Edge, Safari; iPhone/iPad uygulaması): konuştukça yazar
//  2. Android uygulamasında cihazın konuşma tanıma ekranı (Google, Samsung, Huawei…)
//  3. Hiçbiri yoksa: ses kaydedilir, bağlı yapay zekâ (Gemini, Groq, OpenAI) yazıya çevirir
import { useEffect, useRef, useState } from 'react';
import { __, getLang } from '../i18n';
import { isNative, TuraDosya } from '../lib/native';
import { Capacitor } from '@capacitor/core';

interface SpeechRec {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}
type SpeechCtor = new () => SpeechRec;

const speechCtor = (): SpeechCtor | null => {
  const w = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor };
  // Android uygulamasının içindeki tarayıcı bileşeninde bu özellik görünür ama çalışmaz; orada cihazın ekranı kullanılır
  if (isNative() && Capacitor.getPlatform() === 'android') return null;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};
const androidNative = () => isNative() && Capacitor.getPlatform() === 'android';
const langTag = () => (getLang() === 'en' ? 'en-US' : 'tr-TR');

type State = 'idle' | 'live' | 'rec' | 'busy';

interface Props {
  /** Tanınan (kesinleşmiş) yazı parçası */
  onText: (text: string) => void;
  onToast?: (msg: string) => void;
  className?: string;
  /** Küçük düğme (araç çubuklarında) */
  small?: boolean;
}

export function MicButton({ onText, onToast, className, small }: Props) {
  const [state, setState] = useState<State>('idle');
  const [hint, setHint] = useState('');
  const rec = useRef<SpeechRec | null>(null);
  const recording = useRef<{ stop: () => Promise<{ data: string; mime: string; dur: number }>; cancel: () => void } | null>(null);
  const t0 = useRef(0);
  const tick = useRef<number | undefined>(undefined);
  const onTextRef = useRef(onText);
  onTextRef.current = onText;

  useEffect(
    () => () => {
      rec.current?.abort();
      recording.current?.cancel();
      window.clearInterval(tick.current);
    },
    [],
  );

  const say = (m: string) => {
    if (onToast) return onToast(m);
    setHint(m);
    window.setTimeout(() => setHint((h) => (h === m ? '' : h)), 6000);
  };

  const startLive = (Ctor: SpeechCtor) => {
    const r = new Ctor();
    r.lang = langTag();
    r.continuous = true;
    r.interimResults = true;
    r.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        const t = res[0]?.transcript ?? '';
        if (res.isFinal) onTextRef.current(t.trim());
        else interim += t;
      }
      setHint(interim.trim() || __('Dinleniyor…'));
    };
    r.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      say(
        e.error === 'not-allowed' || e.error === 'service-not-allowed'
          ? __('Mikrofon izni verilmedi. Tarayıcı ya da cihaz ayarlarından mikrofona izin ver.')
          : e.error === 'network'
            ? __('Konuşma tanıma internet gerektiriyor; bağlantıyı kontrol et.')
            : __('Konuşma tanınamadı ({0})', [e.error]),
      );
    };
    r.onend = () => {
      rec.current = null;
      setState('idle');
      setHint('');
    };
    rec.current = r;
    try {
      r.start();
      setState('live');
      setHint(__('Dinleniyor…'));
    } catch {
      rec.current = null;
      say(__('Konuşma tanıma başlatılamadı'));
    }
  };

  const startRecord = async () => {
    const { canTranscribe } = await import('../ai/transcribe');
    if (!canTranscribe()) {
      say(
        __('Bu cihazda konuşma tanıma yok. Asistan bağlantısında Google Gemini, Groq ya da OpenAI seçersen konuşmanı kaydedip yazıya çevirebilirim.'),
      );
      return;
    }
    const { startRecording } = await import('../notes/recorder');
    try {
      recording.current = await startRecording();
    } catch (err) {
      say((err as Error).message);
      return;
    }
    t0.current = performance.now();
    setState('rec');
    setHint(__('Konuş; bitince yeniden dokun'));
    tick.current = window.setInterval(() => {
      const s = Math.round((performance.now() - t0.current) / 1000);
      setHint(__('Kaydediliyor {0} · bitince dokun', [`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`]));
      if (s >= 300) void finishRecord();
    }, 500);
  };

  const finishRecord = async () => {
    window.clearInterval(tick.current);
    const r = recording.current;
    recording.current = null;
    if (!r) return;
    setState('busy');
    setHint(__('Yazıya çevriliyor…'));
    try {
      const { data, mime } = await r.stop();
      const bin = atob(data);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const { transcribe } = await import('../ai/transcribe');
      const text = await transcribe(new Blob([bytes], { type: mime }));
      if (text) onTextRef.current(text);
      else say(__('Kayıtta konuşma duyulmadı'));
    } catch (err) {
      say((err as Error).message || __('Yazıya çevrilemedi'));
    } finally {
      setState('idle');
      setHint('');
    }
  };

  const click = async () => {
    if (state === 'live') {
      rec.current?.stop();
      return;
    }
    if (state === 'rec') {
      void finishRecord();
      return;
    }
    if (state === 'busy') return;
    const Ctor = speechCtor();
    if (Ctor) {
      startLive(Ctor);
      return;
    }
    if (androidNative()) {
      try {
        const ok = await TuraDosya.dictationAvailable()
          .then((r) => r.available)
          .catch(() => false);
        if (ok) {
          setState('busy');
          setHint(__('Konuş…'));
          const r = await TuraDosya.dictate({ lang: langTag(), prompt: __('Konuş, Tura Belge yazsın') });
          if (r.text) onTextRef.current(r.text);
          return;
        }
      } catch (err) {
        if ((err as { code?: string })?.code !== 'CANCELLED') say((err as Error)?.message || __('Konuşma tanınamadı'));
        return;
      } finally {
        setState('idle');
        setHint('');
      }
    }
    await startRecord();
  };

  const label =
    state === 'live' || state === 'rec' ? __('Sesle yazmayı bitir') : state === 'busy' ? __('Yazıya çevriliyor…') : __('Sesle yaz (konuş, yazıya dönsün)');
  return (
    <span className={`mic${small ? ' mic--sm' : ''}${state !== 'idle' ? ` mic--${state}` : ''}${className ? ' ' + className : ''}`}>
      <button type="button" className="mic__btn" onClick={() => void click()} title={label} aria-label={label} aria-pressed={state === 'live' || state === 'rec'}>
        {state === 'live' || state === 'rec' ? (
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            <rect x="9" y="3" width="6" height="11" rx="3" />
            <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
          </svg>
        )}
      </button>
      {hint && (
        <span className="mic__hint" role="status" aria-live="polite">
          {hint}
        </span>
      )}
    </span>
  );
}
