// Tura Belge — ders kaydı: kaydederken kalemle yaz, dinlerken yazılar kayıtla birlikte belirsin
// SPDX-License-Identifier: AGPL-3.0-or-later
import { backgroundRecording } from '../lib/native';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PluginRegistry } from '@embedpdf/react-pdf-viewer';
import { __ } from '../i18n';
import { recBus } from './recBus';
import { addLesson, listLessons, readLesson, removeLesson, ReplayView, type Lesson } from './lesson';

/** Belgeden çıkarken süren kayıt kaydedilsin diye düzenleyici buradan çağırır */
/** Belge kapanırken süren kaydı bitirmek için (belge kimliğiyle; yan yana iki belge açık olabilir) */
export const lessonBus = new Map<string, () => Promise<void>>();

const fmt = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
};
const SPEEDS = [1, 1.25, 1.5, 2];

interface Props {
  registry: PluginRegistry;
  docId: string;
  host: HTMLElement;
  /** Panel açık mı (araç çubuğundaki "Ders kaydı") */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Belgeye kayıt eklendi/silindi: kaydedilmeli */
  onChanged: () => Promise<void>;
  onToast: (m: string) => void;
  /** Arka plan kaydı bildiriminde gösterilir */
  docName?: string;
}

type Rec = {
  id: string;
  at: number;
  r: Awaited<ReturnType<typeof import('../notes/recorder').startRecording>>;
  paused: boolean;
};

export function LessonPanel({ registry, docId, docName, host, open, onOpenChange, onChanged, onToast }: Props) {
  const [lessons, setLessons] = useState<Lesson[] | null>(null);
  const [rec, setRec] = useState<Rec | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [busy, setBusy] = useState(false);
  const [play, setPlay] = useState<{ lesson: Lesson; url: string; count: number } | null>(null);
  const [now, setNow] = useState(0);
  const [playing, setPlaying] = useState(false);
  /** Kayıt ilerledikçe ya da ileri/geri alınınca sayfa yazılan yere kayar */
  const [follow, setFollow] = useState(() => localStorage.getItem('tura-belge:kayit-takip') !== '0');
  const followRef = useRef(follow);
  followRef.current = follow;
  const [speed, setSpeed] = useState(1);
  const [writing, setWriting] = useState(true);
  const audio = useRef<HTMLAudioElement | null>(null);
  const view = useRef<ReplayView | null>(null);
  const wake = useRef<{ release: () => Promise<void> } | null>(null);
  const recRef = useRef(rec);
  recRef.current = rec;

  const refresh = useCallback(async () => setLessons(await listLessons(registry, docId)), [registry, docId]);
  useEffect(() => {
    if (open && !lessons) void refresh();
  }, [open, lessons, refresh]);

  // ------------------------------------------------------------ kayıt
  const lockScreen = async () => {
    try {
      wake.current = (await (navigator as unknown as { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen')) ?? null;
    } catch {
      wake.current = null;
    }
  };
  const start = async () => {
    // Aynı anda tek kayıt: yan yana açık öteki belgede kayıt sürüyorsa önce o bitirilmeli
    if (recBus.recording) {
      onToast(__('Öteki belgede ders kaydı sürüyor; önce onu bitir.'));
      return;
    }
    const { startRecording } = await import('../notes/recorder');
    try {
      const r = await startRecording({ bitrate: 32000 });
      const id = crypto.randomUUID().slice(0, 8);
      recBus.start(id, docId);
      setRec({ id, at: Date.now(), r, paused: false });
      // Android: ekran kapanınca / başka uygulamaya geçince kayıt kesilmesin
      void backgroundRecording(true, docName);
      setElapsed(0);
      onOpenChange(false);
      void lockScreen();
      onToast(__('Kayıt başladı. Kalemle yazdıkların kaydın o anına bağlanır.'));
    } catch (err) {
      onToast((err as Error).message);
    }
  };
  useEffect(() => {
    if (!rec) return;
    const t = window.setInterval(() => {
      setElapsed(recBus.offset());
      setLevel(rec.paused ? 0 : rec.r.level());
    }, 200);
    // Ekran kapanınca kilit kalkar; geri gelince yeniden istenir
    const vis = () => document.visibilityState === 'visible' && void lockScreen();
    document.addEventListener('visibilitychange', vis);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', vis);
    };
  }, [rec]);

  const pause = () => {
    if (!rec) return;
    if (rec.paused) {
      rec.r.resume();
      recBus.resume();
    } else {
      rec.r.pause();
      recBus.pause();
    }
    setRec({ ...rec, paused: !rec.paused });
  };

  const finish = useCallback(async () => {
    const cur = recRef.current;
    if (!cur) return;
    recRef.current = null;
    setRec(null);
    const dur = recBus.offset();
    recBus.stop();
    void backgroundRecording(false);
    void wake.current?.release().catch(() => undefined);
    wake.current = null;
    setBusy(true);
    try {
      const { blob } = await cur.r.stopBlob();
      await addLesson(registry, docId, blob, { tura: 'kayit', v: 1, id: cur.id, dur, at: cur.at, mime: blob.type || 'audio/webm' });
      await onChanged();
      await refresh();
      onToast(__('Ders kaydı belgeye eklendi ({0})', [fmt(dur)]));
    } catch (err) {
      console.error(err);
      onToast(__('Kayıt belgeye eklenemedi'));
    } finally {
      setBusy(false);
    }
  }, [registry, docId, onChanged, onToast, refresh]);
  useEffect(() => {
    lessonBus.set(docId, finish);
    return () => {
      if (lessonBus.get(docId) === finish) lessonBus.delete(docId);
    };
  }, [finish, docId]);
  // Düzenleyici kapanırsa kayıt boşa gitmesin
  useEffect(
    () => () => {
      if (recRef.current) {
        recRef.current.r.cancel();
        recBus.stop();
        void backgroundRecording(false);
      }
    },
    [],
  );

  // ------------------------------------------------------------ dinleme
  const stopPlay = useCallback(() => {
    audio.current?.pause();
    audio.current = null;
    view.current?.destroy();
    view.current = null;
    setPlay((p) => {
      if (p) URL.revokeObjectURL(p.url);
      return null;
    });
    setPlaying(false);
  }, []);
  useEffect(() => () => stopPlay(), [stopPlay]);

  const listen = async (l: Lesson) => {
    stopPlay();
    setBusy(true);
    try {
      const url = URL.createObjectURL(await readLesson(registry, docId, l));
      const a = new Audio(url);
      a.preload = 'auto';
      a.playbackRate = speed;
      audio.current = a;
      const v = new ReplayView(
        registry,
        host,
        l.meta.id,
        (ms) => {
          a.currentTime = ms / 1000;
          setNow(ms);
          if (a.paused) void a.play().catch(() => undefined);
        },
        docId,
      );
      view.current = v;
      a.addEventListener('play', () => setPlaying(true));
      a.addEventListener('pause', () => setPlaying(false));
      a.addEventListener('ended', () => setPlaying(false));
      setNow(0);
      v.set(0, writing);
      if (followRef.current) v.follow(0, true);
      setPlay({ lesson: l, url, count: v.count });
      onOpenChange(false);
      if (!v.count) onToast(__('Bu kayıt sırasında kalemle yazı yazılmamış; yalnızca ses dinlenir.'));
      void a.play().catch(() => undefined);
    } catch (err) {
      console.error(err);
      onToast(__('Kayıt açılamadı'));
    } finally {
      setBusy(false);
    }
  };
  // Çalarken sayfadaki yazılar saniyede birkaç kez güncellenir
  useEffect(() => {
    if (!play) return;
    let raf = 0;
    let last = -1;
    const loop = () => {
      const a = audio.current;
      if (a) {
        const ms = a.currentTime * 1000;
        if (Math.abs(ms - last) > 60) {
          last = ms;
          setNow(ms);
          view.current?.set(ms, writing);
          // Yazının yapıldığı yer ekranda değilse sayfa oraya kayar
          if (followRef.current && !a.paused) view.current?.follow(ms);
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [play, writing]);

  const seek = (ms: number) => {
    const a = audio.current;
    if (!a) return;
    a.currentTime = Math.max(0, ms) / 1000;
    setNow(ms);
    view.current?.set(ms, writing);
    // Kayıt ileri/geri alınınca o anda yazılan yere gidilir
    if (followRef.current) view.current?.follow(Math.max(0, ms), true);
  };

  const del = async (l: Lesson) => {
    if (play?.lesson.meta.id === l.meta.id) stopPlay();
    setBusy(true);
    try {
      await removeLesson(registry, docId, l);
      await onChanged();
      await refresh();
      onToast(__('Ders kaydı silindi; kalemle yazılanlar duruyor'));
    } catch {
      onToast(__('Kayıt silinemedi'));
    } finally {
      setBusy(false);
    }
  };

  const dur = play?.lesson.meta.dur ?? 0;
  return (
    <>
      {open && !rec && (
        <aside className="lesson" role="dialog" aria-label={__('Ders kaydı')}>
          <header className="lesson__head">
            <b>{__('Ders kaydı')}</b>
            <button type="button" className="lesson__x" onClick={() => onOpenChange(false)} aria-label={__('Kapat')}>
              ×
            </button>
          </header>
          <p className="lesson__help">
            {__('Kaydı başlat ve kalemle not almaya devam et. Dinlerken yazıların kayıtla birlikte belirir; bir yazıya dokununca kayıt o ana gider.')}
          </p>
          <button type="button" className="btn btn--primary lesson__start" disabled={busy} onClick={() => void start()}>
            <span className="lesson__dot" aria-hidden="true" /> {__('Kaydı başlat')}
          </button>
          {lessons === null ? (
            <p className="lesson__muted">{__('Kayıtlar okunuyor…')}</p>
          ) : lessons.length === 0 ? (
            <p className="lesson__muted">{__('Bu belgede henüz ders kaydı yok.')}</p>
          ) : (
            <ul className="lesson__list">
              {lessons.map((l) => (
                <li key={l.meta.id}>
                  <span>
                    <b>{new Date(l.meta.at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</b>
                    <small>{fmt(l.meta.dur)}</small>
                  </span>
                  <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => void listen(l)}>
                    {__('Dinle')}
                  </button>
                  <button type="button" className="lesson__del" disabled={busy} onClick={() => void del(l)} aria-label={__('Kaydı sil')} title={__('Kaydı sil')}>
                    {__('Sil')}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="lesson__muted">{__('Ses belgenin içine eklenir (1 saat ≈ 14 MB); belge nereye giderse kayıt da onunla gider. Kayıt sürerken ekran açık kalsın.')}</p>
        </aside>
      )}

      {rec && (
        <div className={rec.paused ? 'recpill recpill--paused' : 'recpill'} role="status" aria-live="polite">
          <span className="recpill__dot" style={{ scale: String(0.8 + level * 0.9) }} aria-hidden="true" />
          <b>{rec.paused ? __('Duraklatıldı') : __('Kaydediliyor')}</b>
          <span className="recpill__time">{fmt(elapsed)}</span>
          <button type="button" className="btn btn--ghost btn--sm" onClick={pause}>
            {rec.paused ? __('Sürdür') : __('Duraklat')}
          </button>
          <button type="button" className="btn btn--primary btn--sm" onClick={() => void finish()}>
            {__('Bitir')}
          </button>
        </div>
      )}

      {play && (
        <div className="player" role="region" aria-label={__('Ders kaydını dinle')}>
          <button type="button" className="player__btn player__play" onClick={() => (playing ? audio.current?.pause() : void audio.current?.play())} aria-label={playing ? __('Duraklat') : __('Oynat')}>
            {playing ? '❚❚' : '▶'}
          </button>
          <button type="button" className="player__btn" onClick={() => seek(now - 10000)} aria-label={__('10 saniye geri')} title={__('10 saniye geri')}>
            −10
          </button>
          <div className="player__track">
            <input
              type="range"
              min={0}
              max={Math.max(1, dur)}
              step={250}
              value={Math.min(now, dur)}
              onChange={(e) => seek(Number(e.target.value))}
              aria-label={__('Kaydın konumu')}
            />
            <span className="player__marks" aria-hidden="true">
              {(view.current?.marks ?? []).map((m, i) => (
                <i key={i} style={{ left: `${(m / Math.max(1, dur)) * 100}%` }} />
              ))}
            </span>
          </div>
          <span className="player__time">
            {fmt(now)} / {fmt(dur)}
          </span>
          <button
            type="button"
            className="player__btn"
            onClick={() => {
              const s = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
              setSpeed(s);
              if (audio.current) audio.current.playbackRate = s;
            }}
            title={__('Hız')}
          >
            {speed}×
          </button>
          <label className="player__toggle" title={__('Henüz yazılmamış yazılar soluk görünür, kayıt o ana gelince belirir')}>
            <input
              type="checkbox"
              checked={writing}
              onChange={(e) => {
                setWriting(e.target.checked);
                view.current?.set(now, e.target.checked);
              }}
            />
            {__('Yazılışı göster')}
          </label>
          <label className="player__toggle" title={__('Kayıt ilerledikçe ya da ileri/geri alınınca sayfa o anda yazılan yere kayar')}>
            <input
              type="checkbox"
              checked={follow}
              onChange={(e) => {
                setFollow(e.target.checked);
                try {
                  localStorage.setItem('tura-belge:kayit-takip', e.target.checked ? '1' : '0');
                } catch {
                  /* depolama kapalı olabilir */
                }
                if (e.target.checked) view.current?.follow(now, true);
              }}
            />
            {__('Yazıyı takip et')}
          </label>
          <button type="button" className="player__btn" onClick={stopPlay} aria-label={__('Dinlemeyi kapat')} title={__('Dinlemeyi kapat')}>
            ×
          </button>
        </div>
      )}
    </>
  );
}
