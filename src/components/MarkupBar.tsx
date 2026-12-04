// Tura Belge — vurgu, altını çiz, üstünü çiz ve zikzak araçları seçiliyken renk çubuğu
// SPDX-License-Identifier: AGPL-3.0-or-later
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from 'react';
import type { AnnotationPlugin, PluginRegistry } from '@embedpdf/react-pdf-viewer';
import { __, N_ } from '../i18n';

const TOOLS: Record<string, { label: string; colors: string[] }> = {
  highlight: { label: N_('Vurgu'), colors: ['#FFE066', '#B8F28C', '#FFB3D1', '#9ED8FF', '#FFC58A', '#D5B8FF'] },
  underline: { label: N_('Altını çiz'), colors: ['#E44234', '#1D3FBF', '#14205A', '#1F9D6B', '#E8890C', '#8E44AD'] },
  strikeout: { label: N_('Üstünü çiz'), colors: ['#E44234', '#1D3FBF', '#14205A', '#1F9D6B', '#E8890C', '#8E44AD'] },
  squiggly: { label: N_('Zikzak'), colors: ['#E44234', '#1D3FBF', '#14205A', '#1F9D6B', '#E8890C', '#8E44AD'] },
};

/** Etkin işaretleme aracının rengini seçtirir (seçim menüsündeki işaretleme düğmeleri de bu rengi kullanır) */
export function MarkupBar({ registry }: { registry: PluginRegistry | null }) {
  const ann = registry?.getPlugin<AnnotationPlugin>('annotation')?.provides();
  const [tool, setTool] = useState<string | null>(null);
  const [color, setColor] = useState('');

  useEffect(() => {
    if (!ann) return;
    const read = () => {
      const t = (ann.getActiveTool() as any)?.id ?? null;
      setTool(t && TOOLS[t] ? t : null);
      if (t && TOOLS[t]) setColor(String((ann.getTool(t) as any)?.defaults?.strokeColor ?? '').toUpperCase());
    };
    read();
    const off = ann.onActiveToolChange?.(read);
    return () => {
      if (typeof off === 'function') off();
    };
  }, [ann]);

  if (!tool || !ann) return null;
  const info = TOOLS[tool];
  const pick = (c: string) => {
    ann.setToolDefaults(tool, { strokeColor: c, color: c } as any);
    setColor(c.toUpperCase());
  };
  return (
    <div className="mkbar" role="toolbar" aria-label={__('{0} rengi', [__(info.label)])}>
      <span className="mkbar__t">{__(info.label)}</span>
      {info.colors.map((c) => (
        <button
          key={c}
          type="button"
          className={color === c.toUpperCase() ? 'mkbar__dot mkbar__dot--on' : 'mkbar__dot'}
          style={{ background: c }}
          aria-label={__('Renk {0}', [c])}
          aria-pressed={color === c.toUpperCase()}
          onClick={() => pick(c)}
        />
      ))}
      <label className="mkbar__dot mkbar__custom" title={__('Başka renk')}>
        <span className="sr-only">{__('Başka renk')}</span>
        <input type="color" value={/^#[0-9A-F]{6}$/i.test(color) ? color : '#E44234'} onChange={(e) => pick(e.target.value)} />
      </label>
    </div>
  );
}
