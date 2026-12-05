// Tura Belge — yan yana iki belge: bölmeler, aradaki sürüklenebilir ayraç
// Geniş ekranda (tablet yatay, bilgisayar) sol–sağ, dar ekranda üst–alt. Her bölme kendi belgesini ayrı kaydeder.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { __ } from '../i18n';
import { useMedia } from '../lib/useMedia';
import { setActivePane } from '../lib/pane';

const KEY = 'tura-belge:bolme-orani';
const clamp = (v: number) => Math.min(0.78, Math.max(0.22, v));
const loadRatio = () => {
  const v = Number(localStorage.getItem(KEY));
  return v > 0 && v < 1 ? clamp(v) : 0.5;
};

export function SplitView({ panes, picker }: { panes: { key: string; node: ReactNode }[]; picker?: ReactNode }) {
  const wide = useMedia('(min-width: 760px)');
  const [ratio, setRatio] = useState(loadRatio);
  const [dragging, setDragging] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const split = panes.length > 1;

  // Tek belgeye dönülünce kısayollar her yerde çalışsın
  useEffect(() => {
    if (!split) setActivePane(null);
  }, [split]);

  const save = (v: number) => {
    try {
      localStorage.setItem(KEY, String(Math.round(v * 1000) / 1000));
    } catch {
      /* depolama kapalı */
    }
  };
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = box.current;
    if (!el) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    setDragging(true);
    const r = el.getBoundingClientRect();
    let last = ratio;
    const move = (ev: PointerEvent) => {
      last = clamp(wide ? (ev.clientX - r.left) / r.width : (ev.clientY - r.top) / r.height);
      setRatio(last);
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      setDragging(false);
      save(last);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  };
  const key = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 0.1 : 0.04;
    const d = (wide ? { ArrowLeft: -step, ArrowRight: step } : { ArrowUp: -step, ArrowDown: step })[e.key as 'ArrowLeft'];
    if (d === undefined && e.key !== 'Home') return;
    e.preventDefault();
    const v = e.key === 'Home' ? 0.5 : clamp(ratio + d!);
    setRatio(v);
    save(v);
  };

  const cls = ['panes', split && 'panes--split', split && (wide ? 'panes--row' : 'panes--col'), dragging && 'panes--drag'].filter(Boolean).join(' ');
  const children: ReactNode[] = [];
  panes.forEach((p, i) => {
    if (i === 1)
      children.push(
        <div
          key="ayrac"
          className="panes__handle"
          role="separator"
          tabIndex={0}
          aria-orientation={wide ? 'vertical' : 'horizontal'}
          aria-label={__('Bölmeleri boyutlandır')}
          aria-valuemin={22}
          aria-valuemax={78}
          aria-valuenow={Math.round(ratio * 100)}
          title={__('Sürükleyerek boyutlandır · çift tıkla: eşit')}
          onPointerDown={drag}
          onKeyDown={key}
          onDoubleClick={() => (setRatio(0.5), save(0.5))}
        >
          <i aria-hidden="true" />
        </div>,
      );
    children.push(
      <section
        key={p.key}
        className="pane"
        // Son dokunulan bölme etkin: klavye kısayolları (kopyala/yapıştır…) yalnızca orada çalışır
        onPointerDownCapture={(e) => split && setActivePane(e.currentTarget)}
        onFocusCapture={(e) => split && setActivePane(e.currentTarget)}
      >
        {p.node}
      </section>,
    );
  });
  return (
    <div ref={box} className={cls} style={{ '--split': `${ratio * 100}%` } as CSSProperties}>
      {children}
      {picker}
    </div>
  );
}
