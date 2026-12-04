// Tura Belge — Word (.docx) belgesini düzenlenebilir Markdown notuna çevirir.
// mammoth (BSD-2) belgeyi anlamlı HTML'e çevirir (başlık, liste, tablo, kalın/eğik, görsel),
// turndown (MIT) bu HTML'i Markdown'a. Görseller notun içine gömülür (büyükleri küçültülür).
// SPDX-License-Identifier: AGPL-3.0-or-later
import mammoth from 'mammoth';
import TurndownService from 'turndown';
import { gfm } from 'turndown-plugin-gfm';

/** Not içinde taşınacak görselin en uzun kenarı ve küçültme eşiği */
const MAX_SIDE = 1600;
const MAX_BYTES = 350 * 1024;
const WEB_IMG = /^image\/(png|jpe?g|gif|webp)$/i;

const STYLE_MAP = [
  "p[style-name='Title'] => h1.title:fresh",
  "p[style-name='Konu Başlığı'] => h1.title:fresh",
  "p[style-name='Subtitle'] => h2:fresh",
  "p[style-name='Alt Konu Başlığı'] => h2:fresh",
  "p[style-name='Quote'] => blockquote > p:fresh",
  "p[style-name='Intense Quote'] => blockquote > p:fresh",
  "p[style-name='Alıntı'] => blockquote > p:fresh",
  "r[style-name='Strong'] => strong",
  "r[style-name='Emphasis'] => em",
  "p[style-name='Code'] => pre:separator('\\n')",
  "r[style-name='Code'] => code",
];

function b64ToBytes(b64: string) {
  const s = atob(b64);
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
}

function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => fail(r.error);
    r.readAsDataURL(b);
  });
}

/** Büyük görseli küçültür (en uzun kenar 1600 px, JPEG); küçükse olduğu gibi bırakır */
async function shrink(type: string, b64: string): Promise<string> {
  const raw = b64ToBytes(b64);
  const plain = `data:${type};base64,${b64}`;
  try {
    const bmp = await createImageBitmap(new Blob([raw], { type }));
    const big = Math.max(bmp.width, bmp.height);
    if (raw.byteLength <= MAX_BYTES && big <= MAX_SIDE) {
      bmp.close();
      return plain;
    }
    const k = Math.min(1, MAX_SIDE / big);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k));
    c.height = Math.max(1, Math.round(bmp.height * k));
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    const out = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.85));
    return out && out.size < raw.byteLength ? await blobToDataUrl(out) : plain;
  } catch {
    return plain;
  }
}

/** mammoth çıktısını Markdown'a uygun hâle getirir */
function tidy(html: string): string {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const body = doc.body;
  // Belgede "Konu Başlığı" (Title) varsa Başlık 1, 2… birer kademe aşağı iner (# başlık tek kalsın)
  if (body.querySelector('h1.title')) {
    body.querySelectorAll('h1:not(.title), h2, h3, h4, h5').forEach((h) => {
      const n = doc.createElement(`h${Number(h.tagName[1]) + 1}`);
      n.innerHTML = h.innerHTML;
      h.replaceWith(n);
    });
  }
  // Gösterilemeyen görseller (EMF/WMF vb.) atılır
  body.querySelectorAll('img').forEach((img) => {
    if (!img.getAttribute('src')) img.replaceWith(doc.createTextNode(''));
  });
  // Belge içi bağlantılar (dipnot okları, yer imleri) düz yazı olur; geri dönüş okları atılır
  body.querySelectorAll('a').forEach((a) => {
    const href = a.getAttribute('href') ?? '';
    if (!href || href.startsWith('#')) {
      if (/^↑$/.test(a.textContent?.trim() ?? '')) a.remove();
      else a.replaceWith(...Array.from(a.childNodes));
    }
  });
  // Tablolar: ilk satır başlık olur, hücre içindeki paragraflar tek satıra iner (GFM tablosu için)
  body.querySelectorAll('table').forEach((t) => {
    const rows = Array.from(t.querySelectorAll('tr'));
    rows.forEach((tr, ri) => {
      Array.from(tr.children).forEach((cell) => {
        const parts: string[] = [];
        const blocks = cell.querySelectorAll('p, li, h1, h2, h3, h4, h5, h6');
        if (blocks.length) blocks.forEach((b) => b.innerHTML.trim() && parts.push(b.innerHTML.trim()));
        else parts.push(cell.innerHTML.trim());
        const next = doc.createElement(ri === 0 ? 'th' : 'td');
        next.innerHTML = parts.join(' · ').replace(/\|/g, '&#124;');
        const span = Number(cell.getAttribute('colspan') || 1);
        cell.replaceWith(next);
        // Birleşik hücreler: GFM tablosunda karşılığı yok, boş hücreyle doldurulur
        for (let i = 1; i < span; i++) next.after(doc.createElement(ri === 0 ? 'th' : 'td'));
      });
    });
    // thead/tbody ayrımı yoksa da ilk satırın başlık sayılması için
    const head = rows[0];
    if (head && head.parentElement?.tagName !== 'THEAD') {
      const thead = doc.createElement('thead');
      t.insertBefore(thead, t.firstChild);
      thead.appendChild(head);
    }
  });
  return body.innerHTML;
}

export interface DocxResult {
  md: string;
  /** Dönüştürülemeyen öğe sayısı (bilgi için) */
  warnings: number;
}

/** .docx → Markdown */
export async function docxToMarkdown(bytes: ArrayBuffer): Promise<DocxResult> {
  const res = await mammoth.convertToHtml(
    { arrayBuffer: bytes },
    {
      styleMap: STYLE_MAP,
      convertImage: mammoth.images.imgElement(async (img) => {
        if (!WEB_IMG.test(img.contentType)) return { src: '' };
        return { src: await shrink(img.contentType, await img.read('base64')) };
      }),
    },
  );
  const td = new TurndownService({
    headingStyle: 'atx',
    bulletListMarker: '-',
    codeBlockStyle: 'fenced',
    emDelimiter: '*',
    strongDelimiter: '**',
    hr: '---',
  });
  td.use(gfm);
  let md = td.turndown(tidy(res.value));
  md = md
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^(\s*)-\s{2,}/gm, '$1- ')
    .replace(/^(\s*\d+\.)\s{2,}/gm, '$1 ')
    .trim();
  return { md: md + '\n', warnings: res.messages.filter((m) => m.type === 'warning').length };
}
