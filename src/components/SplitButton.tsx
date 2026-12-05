// Tura Belge — "Yan yana" düğmesi (düzenleyicilerin üst çubuğunda)
// SPDX-License-Identifier: AGPL-3.0-or-later
import { __ } from '../i18n';

export function SplitButton({ onClick, compact }: { onClick: () => void; compact?: boolean }) {
  return (
    <button className="btn btn--ghost editbar__split" onClick={onClick} aria-label={__('Yanına başka belge aç')} title={__('Yan yana: yanına başka bir belge aç (ör. solda slayt, sağda defter)')}>
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <rect x="3" y="4" width="18" height="16" rx="2.5" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M12 4v16" fill="none" stroke="currentColor" strokeWidth="2" />
      </svg>
      {!compact && <span className="hide-sm">{__('Yan yana')}</span>}
    </button>
  );
}
