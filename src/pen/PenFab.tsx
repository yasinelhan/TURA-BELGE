// Tura Kalem — kalemi açan yuvarlak düğme. Sürüklenerek istenen yere taşınır; yeri cihazda hatırlanır.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useRef, useState, type ReactNode } from 'react';

const KEY = 'tura-kalem:dugme';
/** Bu kadar pikselden az kayma tıklama sayılır */
const SLOP = 6;

interface Pos {
  /** Düğmenin sol üst köşesi, görüntüleyicinin genişlik/yüksekliğine oranı (0–1) */
  x: number;
  y: number;
}

function load(): Pos | null {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Pos | null;
    return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? p : null;
  } catch {
    return null;
  }
}

export function PenFab({ onOpen, label, title, children }: { onOpen: () => void; label: string; title: string; children: ReactNode }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<Pos | null>(load);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ id: number; sx: number; sy: number; left: number; top: number; moved: boolean } | null>(null);
  /** Sürükleme bittiğinde ardından gelen "click" kalemi açmasın */
  const suppress = useRef(false);

  // Görüntüleyici küçülünce düğme dışarıda kalmasın
  const [, force] = useState(0);
  useEffect(() => {
    const parent = ref.current?.parentElement;
    if (!parent || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => force((n) => n + 1));
    ro.observe(parent);
    return () => ro.disconnect();
  }, []);

  const place = (p: Pos) => {
    const parent = ref.current?.parentElement;
    const el = ref.current;
    if (!parent || !el) return undefined;
    const W = parent.clientWidth;
    const H = parent.clientHeight;
    const w = el.offsetWidth || 56;
    const h = el.offsetHeight || 56;
    return {
      left: Math.round(Math.min(Math.max(8, p.x * W), Math.max(8, W - w - 8))),
      top: Math.round(Math.min(Math.max(8, p.y * H), Math.max(8, H - h - 8))),
    };
  };

  const style = pos ? place(pos) : undefined;

  return (
    <button
      ref={ref}
      type="button"
      className={dragging ? 'pen-fab pen-fab--drag' : 'pen-fab'}
      style={style ? { left: style.left, top: style.top, right: 'auto', bottom: 'auto' } : undefined}
      aria-label={label}
      title={title}
      onPointerDown={(e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        const el = ref.current!;
        const parent = el.parentElement!.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        drag.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, left: r.left - parent.left, top: r.top - parent.top, moved: false };
        el.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId) return;
        const dx = e.clientX - d.sx;
        const dy = e.clientY - d.sy;
        if (!d.moved && Math.hypot(dx, dy) < SLOP) return;
        if (!d.moved) {
          d.moved = true;
          setDragging(true);
        }
        const parent = ref.current!.parentElement!;
        setPos({ x: (d.left + dx) / parent.clientWidth, y: (d.top + dy) / parent.clientHeight });
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        drag.current = null;
        if (!d || d.id !== e.pointerId) return;
        if (d.moved) {
          suppress.current = true;
          setDragging(false);
          setPos((p) => {
            try {
              if (p) localStorage.setItem(KEY, JSON.stringify(p));
            } catch {
              /* depolama kapalı olabilir */
            }
            return p;
          });
        }
      }}
      onPointerCancel={() => {
        drag.current = null;
        setDragging(false);
      }}
      onClick={() => {
        if (suppress.current) {
          suppress.current = false;
          return;
        }
        onOpen();
      }}
    >
      {children}
    </button>
  );
}
