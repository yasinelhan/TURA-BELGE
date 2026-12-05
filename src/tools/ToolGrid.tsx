// Tura Belge — araç kartları (ana ekranda ve araçlar sayfasında)
// SPDX-License-Identifier: AGPL-3.0-or-later
import { TOOLS, type ToolInfo } from './registry';
import { ToolIcon } from './ToolIcon';
import { __ } from '../i18n';

export function ToolGrid({ tools = TOOLS, onPick }: { tools?: ToolInfo[]; onPick: (id: string) => void }) {
  return (
    <ul className="toolgrid">
      {tools.map((t) =>
        t.soon ? (
          <li key={t.id}>
            <div className="toolcard toolcard--soon" aria-disabled="true">
              <span className="toolcard__icon">
                <ToolIcon path={t.icon} />
              </span>
              <span className="toolcard__text">
                <b>
                  {__(t.title)} <i className="toolcard__soon">{__('Yakında')}</i>
                </b>
                <span>{__(t.desc)}</span>
              </span>
            </div>
          </li>
        ) : t.href ? (
          <li key={t.id}>
            <a className="toolcard" href={t.href} target="_blank" rel="noopener noreferrer">
              <span className="toolcard__icon">
                <ToolIcon path={t.icon} />
              </span>
              <span className="toolcard__text">
                <b>
                  {__(t.title)} <i className="toolcard__soon toolcard__web">{__('Web sitesi ↗')}</i>
                </b>
                <span>{__(t.desc)}</span>
              </span>
            </a>
          </li>
        ) : (
        <li key={t.id}>
          <a
            className="toolcard"
            href={`#${t.route ?? `arac-${t.id}`}`}
            onClick={(e) => {
              e.preventDefault();
              onPick(t.id);
            }}
          >
            <span className="toolcard__icon">
              <ToolIcon path={t.icon} />
            </span>
            <span className="toolcard__text">
              <b>{__(t.title)}</b>
              <span>{__(t.desc)}</span>
            </span>
          </a>
        </li>
        ),
      )}
    </ul>
  );
}
