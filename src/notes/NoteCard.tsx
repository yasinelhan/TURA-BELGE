// Tura Belge — not kartı: seçilen bölgeye yazılı not, bağlantı/video ve sesli not
// SPDX-License-Identifier: AGPL-3.0-or-later
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef, useState } from 'react';
import type { AnnotationPlugin, PluginRegistry } from '@embedpdf/react-pdf-viewer';
import type { PdfAnnotationObject } from '@embedpdf/models';
import { __ } from '../i18n';
import { openExternal } from '../lib/viewerExtras';
import {
  MAX_REC_SEC,
  audioSrc,
  contentsOf,
  emptyNote,
  fmtDur,
  hostOf,
  isVideo,
  normalizeUrl,
  noteOf,
  type NoteAudio,
  type NoteData,
  type NoteRef,
} from './noteData';
import { canRecord, startRecording, type Recording } from './recorder';
import { MicButton } from '../components/MicButton';
import { canTranscribe, transcribe } from '../ai/transcribe';

const I = {
  kapat: 'M6 6l12 12M18 6L6 18',
  mik: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21',
  dur: 'M7 7h10v10H7z',
  oynat: 'M8 5.5v13l10.5-6.5z',
  bekle: 'M8 5h3v14H8zM13 5h3v14h-3z',
  sil: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
  bag: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  video: 'M3.5 6.5h12v11h-12zM15.5 10.5l5-3v9l-5-3',
  dis: 'M14 4h6v6M20 4l-8 8M18 14v5H5V6h5',
};

function Icon({ d, size = 18 }: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function NoteCard({
  registry,
  target,
  onClose,
  onToast,
}: {
  registry: PluginRegistry;
  target: NoteRef;
  onClose: () => void;
  onToast: (m: string) => void;
}) {
  const ann = registry.getPlugin<AnnotationPlugin>('annotation')?.provides();
  const find = (): PdfAnnotationObject | undefined =>
    ann?.getAnnotations({ pageIndex: target.pageIndex }).find((t) => t.object.id === target.id)?.object;

  const [obj, setObj] = useState(find);
  const [data, setData] = useState<NoteData>(() => noteOf(obj) ?? emptyNote());
  const [text, setText] = useState(data.note);
  const [url, setUrl] = useState('');
  const [urlErr, setUrlErr] = useState('');
  const [rec, setRec] = useState<{ r: Recording; t0: number } | null>(null);
  const [now, setNow] = useState(0);
  const [level, setLevel] = useState(0);
  const [playing, setPlaying] = useState<string | null>(null);
  const [recErr, setRecErr] = useState('');
  const audio = useRef<HTMLAudioElement | null>(null);
  const dataRef = useRef(data);
  dataRef.current = data;
  const saveTimer = useRef(0);

  // Not silinirse kart kapanır; başka yerden değişirse güncellenir
  useEffect(() => {
    if (!ann) return;
    const off = ann.onStateChange?.(() => {
      const o = find();
      if (!o) {
        onClose();
        return;
      }
      setObj(o);
    });
    return () => {
      if (typeof off === 'function') off();
    };
  }, [target.id, target.pageIndex]); // eslint-disable-line react-hooks/exhaustive-deps

  // Başka bir nota geçilince içerik yenilenir
  useEffect(() => {
    const o = find();
    setObj(o);
    const n = noteOf(o) ?? emptyNote();
    setData(n);
    setText(n.note);
    setUrl('');
    setUrlErr('');
  }, [target.id, target.pageIndex]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Notu PDF'e yazar (yorum metni de güncellenir) */
  const write = (n: NoteData) => {
    setData(n);
    const o = find();
    if (!ann || !o) return;
    ann.updateAnnotation(target.pageIndex, target.id, {
      custom: { ...((o as any).custom ?? {}), tn: n },
      contents: contentsOf(n),
      modified: new Date(),
    } as any);
  };

  // Yazılan not kısa bir duraksamadan sonra kaydedilir; kart kapanırken de
  const flushText = () => {
    window.clearTimeout(saveTimer.current);
    if (text !== dataRef.current.note) write({ ...dataRef.current, note: text });
  };
  useEffect(() => {
    if (text === data.note) return;
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => write({ ...dataRef.current, note: text }), 700);
    return () => window.clearTimeout(saveTimer.current);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => {
    flushText();
    rec?.r.cancel();
    audio.current?.pause();
    onClose();
  };

  // Kayıt süresi ve ses düzeyi
  useEffect(() => {
    if (!rec) return;
    let raf = 0;
    const tick = () => {
      const t = (performance.now() - rec.t0) / 1000;
      setNow(t);
      setLevel(rec.r.level());
      if (t >= MAX_REC_SEC) void stopRec();
      else raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [rec]); // eslint-disable-line react-hooks/exhaustive-deps

  // Kart kapanırken (ya da başka nota geçerken) kayıt ve çalma durur
  useEffect(
    () => () => {
      audio.current?.pause();
    },
    [],
  );

  const startRec = async () => {
    setRecErr('');
    audio.current?.pause();
    setPlaying(null);
    try {
      const r = await startRecording();
      setRec({ r, t0: performance.now() });
    } catch (e) {
      setRecErr((e as Error).message);
    }
  };
  const stopRec = async () => {
    const cur = rec;
    if (!cur) return;
    setRec(null);
    try {
      const out = await cur.r.stop();
      if (out.dur < 0.6) return;
      const a: NoteAudio = { id: crypto.randomUUID(), mime: out.mime, dur: Math.round(out.dur * 10) / 10, at: Date.now(), data: out.data };
      write({ ...dataRef.current, note: text, audio: [...dataRef.current.audio, a] });
      onToast(__('Sesli not kaydedildi ({0})', [fmtDur(a.dur)]));
    } catch (e) {
      setRecErr(__('Kayıt kaydedilemedi: {0}', [(e as Error).message]));
    }
  };

  const play = (a: NoteAudio) => {
    if (playing === a.id) {
      audio.current?.pause();
      setPlaying(null);
      return;
    }
    audio.current?.pause();
    const el = new Audio(audioSrc(a));
    el.onended = () => setPlaying(null);
    el.onerror = () => {
      setPlaying(null);
      onToast(__('Bu ses kaydı bu cihazda çalınamadı'));
    };
    audio.current = el;
    setPlaying(a.id);
    void el.play().catch(() => setPlaying(null));
  };

  const addLink = () => {
    const u = normalizeUrl(url);
    if (!u) {
      setUrlErr(__('Geçerli bir adres yaz (ör. youtube.com/watch?v=…)'));
      return;
    }
    if (dataRef.current.links.some((l) => l.url === u)) {
      setUrl('');
      return;
    }
    write({ ...dataRef.current, note: text, links: [...dataRef.current.links, { url: u }] });
    setUrl('');
    setUrlErr('');
  };

  const quote = String((obj as any)?.custom?.text ?? '').trim();
  /** Sesle yazılan ya da yazıya çevrilen metin notun sonuna eklenir */
  const addText = (t: string) => setText((prev) => (prev && !/\s$/.test(prev) ? prev + ' ' : prev) + t);
  const [tx, setTx] = useState<string | null>(null);
  /** Kaydedilmiş sesli notu yazıya çevir (bağlı yapay zekâ ile) */
  const toText = async (a: { id: string; data: string; mime: string }) => {
    if (!canTranscribe()) {
      onToast(__('Sesli notu yazıya çevirmek için Asistan bağlantısında Google Gemini, Groq ya da OpenAI seçili olmalı.'));
      return;
    }
    setTx(a.id);
    try {
      const bin = atob(a.data);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const t = await transcribe(new Blob([bytes], { type: a.mime }));
      if (t) {
        addText(t);
        onToast(__('Sesli not yazıya çevrildi ve nota eklendi'));
      } else onToast(__('Kayıtta konuşma duyulmadı'));
    } catch (err) {
      onToast((err as Error).message || __('Yazıya çevrilemedi'));
    } finally {
      setTx(null);
    }
  };

  return (
    <aside className="notecard" role="dialog" aria-label={__('Not kartı')}>
      <header className="notecard__head">
        <b>{__('Not kartı')}</b>
        <button type="button" className="notecard__x" onClick={close} aria-label={__('Kapat')} title={__('Kapat')}>
          <Icon d={I.kapat} />
        </button>
      </header>
      {quote && <blockquote className="notecard__quote">{quote}</blockquote>}

      <div className="notecard__labelrow">
        <label className="notecard__label" htmlFor="notecard-text">
          {__('Not')}
        </label>
        <MicButton small onText={addText} onToast={onToast} />
      </div>
      <textarea
        id="notecard-text"
        className="notecard__text"
        value={text}
        placeholder={__('Bu bölüm için notun… (ör. formül nereden geliyor)')}
        onChange={(e) => setText(e.target.value)}
        onBlur={flushText}
        rows={3}
      />

      <section className="notecard__sec" aria-label={__('Sesli notlar')}>
        <h3>{__('Sesli notlar')}</h3>
        {data.audio.length > 0 && (
          <ul className="notecard__list">
            {data.audio.map((a, i) => (
              <li key={a.id} className="notecard__item">
                <button
                  type="button"
                  className={playing === a.id ? 'notecard__play notecard__play--on' : 'notecard__play'}
                  onClick={() => play(a)}
                  aria-label={playing === a.id ? __('Duraklat') : __('Dinle')}
                >
                  <Icon d={playing === a.id ? I.bekle : I.oynat} />
                </button>
                <span className="notecard__meta">
                  {__('Sesli not {0}', [i + 1])} · {fmtDur(a.dur)}
                  <small>{new Date(a.at).toLocaleDateString()}</small>
                </span>
                <button
                  type="button"
                  className="notecard__tx"
                  onClick={() => void toText(a)}
                  disabled={!!tx}
                  aria-label={__('Yazıya çevir')}
                  title={__('Yazıya çevir: konuşmayı nota yaz')}
                >
                  {tx === a.id ? __('Çevriliyor…') : __('Yazıya çevir')}
                </button>
                <button
                  type="button"
                  className="notecard__del"
                  onClick={() => write({ ...dataRef.current, note: text, audio: dataRef.current.audio.filter((x) => x.id !== a.id) })}
                  aria-label={__('Sesli notu sil')}
                  title={__('Sesli notu sil')}
                >
                  <Icon d={I.sil} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {rec ? (
          <div className="notecard__rec" role="status">
            <span className="notecard__dot" style={{ scale: String(0.8 + level * 0.8) }} aria-hidden="true" />
            <span>
              {__('Kaydediliyor')} {fmtDur(now)}
            </span>
            <button type="button" className="btn btn--primary btn--sm" onClick={() => void stopRec()}>
              <Icon d={I.dur} size={16} /> {__('Bitir')}
            </button>
          </div>
        ) : (
          <button type="button" className="btn btn--ghost btn--sm notecard__recbtn" onClick={() => void startRec()} disabled={!canRecord()}>
            <Icon d={I.mik} size={16} /> {__('Ses kaydet')}
          </button>
        )}
        {recErr && <p className="notecard__err">{recErr}</p>}
      </section>

      <section className="notecard__sec" aria-label={__('Bağlantılar ve videolar')}>
        <h3>{__('Bağlantılar ve videolar')}</h3>
        {data.links.length > 0 && (
          <ul className="notecard__list">
            {data.links.map((l) => (
              <li key={l.url} className="notecard__item">
                <button type="button" className="notecard__link" onClick={() => openExternal(l.url)} title={l.url}>
                  <Icon d={isVideo(l.url) ? I.video : I.bag} />
                  <span>
                    {l.title || hostOf(l.url)}
                    <small>{l.url.replace(/^https?:\/\/(www\.)?/, '')}</small>
                  </span>
                  <Icon d={I.dis} size={15} />
                </button>
                <button
                  type="button"
                  className="notecard__del"
                  onClick={() => write({ ...dataRef.current, note: text, links: dataRef.current.links.filter((x) => x.url !== l.url) })}
                  aria-label={__('Bağlantıyı sil')}
                  title={__('Bağlantıyı sil')}
                >
                  <Icon d={I.sil} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="notecard__add">
          <input
            className="input"
            type="url"
            inputMode="url"
            value={url}
            placeholder={__('Bağlantı ya da video adresi')}
            onChange={(e) => {
              setUrl(e.target.value);
              setUrlErr('');
            }}
            onKeyDown={(e) => e.key === 'Enter' && addLink()}
            aria-label={__('Bağlantı ya da video adresi')}
          />
          <button type="button" className="btn btn--ghost btn--sm" onClick={addLink} disabled={!url.trim()}>
            {__('Ekle')}
          </button>
        </div>
        {urlErr && <p className="notecard__err">{urlErr}</p>}
      </section>
      <p className="notecard__hint">{__('Not, bağlantılar ve ses kayıtları PDF’in içinde saklanır; dosyayla birlikte taşınır.')}</p>
    </aside>
  );
}
