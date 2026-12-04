// Tura Kalem — araç çubuğunu tutamaçtan sürükleyerek taşıma; yeri cihazda hatırlanır
// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';

const KEY = 'tura-kalem:cubuk';
const SLOP = 4;
const EDGE = 8;

interface Pos {
  /** Çubuğun yatay ortası ve üst kenarı, görüntüleyicinin genişlik/yüksekliğine oranı (0–1) */
  cx: number;
  y: number;
}

function load(): Pos | null {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Pos | null;
    return p && Number.isFinite(p.cx) && Number.isFinite(p.y) ? p : null;
  } catch {
    return null;
  }
}
function save(p: Pos | null) {
  try {
    if (p) localStorage.setItem(KEY, JSON.stringify(p));
    else localStorage.removeItem(KEY);
  } catch {
    /* depolama kapalı olabilir */
  }
}

/**
 * Çubuk serbestçe taşınır (genişliği değişse de ortası yerinde kalır).
 * `upper`: çubuk ekranın üst yarısındaysa açılır pencereler aşağı doğru açılır.
 */
export function useBarDrag(bar: RefObject<HTMLElement | null>, open: boolean) {
  const [pos, setPos] = useState<Pos | null>(load);
  const [dragging, setDragging] = useState(false);
  const [, force] = useState(0);
  const drag = useRef<{ id: number; sx: number; sy: number; cx: number; top: number; moved: boolean } | null>(null);

  // Açılınca ve boyut değişince sınırlar içinde kalsın
  useLayoutEffect(() => {
    if (open) force((n) => n + 1);
  }, [open]);
  useEffect(() => {
    const el = bar.current;
    const parent = el?.parentElement;
    if (!open || !el || !parent || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => force((n) => n + 1));
    ro.observe(el);
    ro.observe(parent);
    return () => ro.disconnect();
  }, [open, bar]);

  const el = bar.current;
  const parent = el?.parentElement;
  let style: CSSProperties | undefined;
  let upper = false;
  if (pos && el && parent) {
    const W = parent.clientWidth;
    const H = parent.clientHeight;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const left = Math.round(Math.min(Math.max(EDGE, pos.cx * W - w / 2), Math.max(EDGE, W - w - EDGE)));
    const top = Math.round(Math.min(Math.max(EDGE, pos.y * H), Math.max(EDGE, H - h - EDGE)));
    style = { left, top, bottom: 'auto', translate: 'none' };
    upper = top + h / 2 < H / 2;
  }

  const startAt = () => {
    const e = bar.current!;
    const pr = e.parentElement!.getBoundingClientRect();
    const r = e.getBoundingClientRect();
    return { cx: r.left - pr.left + r.width / 2, top: r.top - pr.top };
  };
  const setFrom = (cx: number, top: number) => {
    const p = bar.current?.parentElement;
    if (!p) return null;
    const next = { cx: cx / p.clientWidth, y: top / p.clientHeight };
    setPos(next);
    return next;
  };

  const grip = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (!bar.current) return;
      e.preventDefault();
      e.stopPropagation();
      const s = startAt();
      drag.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, cx: s.cx, top: s.top, moved: false };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const d = drag.current;
      if (!d || d.id !== e.pointerId) return;
      const dx = e.clientX - d.sx;
      const dy = e.clientY - d.sy;
      if (!d.moved && Math.hypot(dx, dy) < SLOP) return;
      if (!d.moved) {
        d.moved = true;
        setDragging(true);
      }
      setFrom(d.cx + dx, d.top + dy);
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      const d = drag.current;
      drag.current = null;
      if (!d || d.id !== e.pointerId) return;
      setDragging(false);
      if (d.moved) setPos((p) => (save(p), p));
    },
    onPointerCancel: () => {
      drag.current = null;
      setDragging(false);
    },
    /** Çift dokunuş: eski yerine (alt orta) döner */
    onDoubleClick: () => {
      save(null);
      setPos(null);
    },
    /** Klavyeyle de taşınabilir */
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      const step = e.shiftKey ? 48 : 16;
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (e.key === 'Home' || e.key === 'Escape') {
        e.preventDefault();
        save(null);
        setPos(null);
        return;
      }
      if (!d || !bar.current) return;
      e.preventDefault();
      const s = startAt();
      save(setFrom(s.cx + d[0], s.top + d[1]));
    },
  };

  return { style, upper, dragging, grip, moved: !!pos };
}
