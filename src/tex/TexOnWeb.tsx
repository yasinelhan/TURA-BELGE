// Tura TeX — mobil uygulamada LaTeX sayfası: düzenleyici web sitesinde açılır
// SPDX-License-Identifier: AGPL-3.0-or-later
import { TopNav } from '../components/TopNav';
import { WEB_URL } from '../config';
import { __ } from '../i18n';

/** Mobil uygulamada: LaTeX motoru uygulamayı büyütmesin diye LaTeX web sitesinde çalışır */
export function TexOnWeb({ onNavigate }: { onNavigate: (hash: string) => void }) {
  return (
    <div className="home">
      <TopNav active="araclar" onNavigate={onNavigate} />
      <main className="tools-main">
        <h1 className="tools-title">{__('LaTeX ile oluştur')}</h1>
        <div className="texweb">
          <p>{__('LaTeX düzenleyici Tura Belge’nin web sitesinde çalışır; böylece LaTeX motoru (yaklaşık 125 MB) uygulamayı büyütmez.')}</p>
          <ol>
            <li>{__('Siteyi aç ve LaTeX ile ödevini, raporunu ya da dilekçeni yaz; hazır Türkçe şablonlar var.')}</li>
            <li>{__('Derledikten sonra “Tura Belge’de aç” de: PDF sitedeki kitaplığına eklenir.')}</li>
            <li>{__('İki cihazda aynı eşitleme kodunu kullanıyorsan PDF buraya da gelir; üzerine kalemle not alabilir, imzalayabilirsin.')}</li>
          </ol>
          <a className="btn btn--primary" href={`${WEB_URL}#tex`} target="_blank" rel="noopener noreferrer">
            {__('LaTeX’i web sitesinde aç ↗')}
          </a>
          <button className="btn btn--ghost" onClick={() => onNavigate('araclar')}>
            {__('Tüm araçlar')}
          </button>
        </div>
      </main>
    </div>
  );
}

