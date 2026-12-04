// Tura Belge — belgenin üst çubuğundaki sekmeler (geniş ekranda sekme, telefonda açılır liste)
// SPDX-License-Identifier: AGPL-3.0-or-later
import { __ } from '../i18n';

export interface DocTab {
  id: string;
  label: string;
  /** Sıkışık (tek satır) çubukta gösterilen simge */
  icon?: string;
}

export function DocTabs({
  tabs,
  active,
  onPick,
  label,
  compact = false,
}: {
  tabs: DocTab[];
  active: string;
  onPick: (id: string) => void;
  label: string;
  /** Tek satırlık birleşik çubuk: simge + kısa ad (dar yerde yalnızca simge) */
  compact?: boolean;
}) {
  return (
    <>
      <nav className={compact ? 'doctabs doctabs--compact' : 'doctabs'} aria-label={label}>
        {tabs.map((t) => (
          <button
            key={t.id}
            className={active === t.id ? 'doctabs__tab doctabs__tab--on' : 'doctabs__tab'}
            aria-current={active === t.id ? 'page' : undefined}
            aria-label={compact ? __(t.label) : undefined}
            title={compact ? __(t.label) : undefined}
            onClick={() => onPick(t.id)}
          >
            {compact && t.icon && (
              <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true">
                <path d={t.icon} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
            <span className="doctabs__label">{__(t.label)}</span>
          </button>
        ))}
      </nav>
      {!compact && (
        <label className="doctabs__pick">
          <span className="sr-only">{label}</span>
          <select value={active} onChange={(e) => onPick(e.target.value)}>
            {tabs.map((t) => (
              <option key={t.id} value={t.id}>
                {__(t.label)}
              </option>
            ))}
          </select>
        </label>
      )}
    </>
  );
}
