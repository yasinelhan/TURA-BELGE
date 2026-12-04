// Tura Belge — kitaplık üst çubuğundaki "Eşitle" düğmesi (eşitleme durumunu gösterir)
// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useState } from 'react';
import { __ } from '../i18n';
import { onSyncStatus, syncStatus, type SyncStatus } from './engine';

export function useSyncStatus(): SyncStatus {
  const [s, setS] = useState(syncStatus());
  useEffect(() => onSyncStatus(setS) as unknown as () => void, []);
  return s;
}

const SYNC_ICON = 'M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16m0 4v-4h-4';

/** Kitaplık üst çubuğundaki "Eşitle" düğmesi */
export function SyncButton({ onClick }: { onClick: () => void }) {
  const s = useSyncStatus();
  const label = s.phase === 'off' ? __('Eşitle') : s.phase === 'busy' ? __('Eşitleniyor…') : s.phase === 'error' ? __('Eşitleme sorunu') : s.phase === 'offline' ? __('Çevrimdışı') : __('Eşitlendi');
  return (
    <button className={`btn btn--ghost syncbtn syncbtn--${s.phase}`} onClick={onClick} title={s.msg ?? label} aria-label={`${__('Cihazları eşitle ve yedekle')} · ${label}`}>
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" className={s.phase === 'busy' ? 'syncbtn__spin' : undefined}>
        <path d={SYNC_ICON} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="hide-sm">{label}</span>
      {s.phase !== 'off' && <i className="syncbtn__dot" aria-hidden="true" />}
    </button>
  );
}

