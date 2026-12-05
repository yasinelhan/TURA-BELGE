// Tura Belge — genel ayarlar
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Kaynak kodun adresi (ör. https://github.com/ekip-adi/tura-belge).
 * AGPL-3.0 gereği, uygulamayı internette yayınlarken kullanıcılara kaynak koda
 * ulaşma yolu gösterilmelidir. Depo açılınca burayı doldurun; alt bilgide bağlantı çıkar.
 */
export const SOURCE_URL = '';

export const APP_VERSION = '0.12.0';

/**
 * "LaTeX ile oluştur" açık mı. LaTeX motoru (~125 MB) yalnızca web sitesinde bulunur; mobil uygulama
 * büyümesin diye uygulamadaki LaTeX kartı web sitesini açar (bkz. WEB_URL).
 */
export const TEX_ENABLED = true;

/**
 * Tura Belge'nin web sitesi (GitHub Pages). Mobil uygulama LaTeX gibi yalnızca sitede olan bölümler için buraya yönlendirir.
 * Derlerken VITE_TURA_WEB ile değiştirilebilir.
 */
export const WEB_URL: string = ((import.meta.env.VITE_TURA_WEB as string | undefined)?.trim() || 'https://yasinelhan.github.io/TURA-BELGE/').replace(/\/?$/, '/');

/**
 * Cihazlar arası eşitleme sunucusunun adresi (sunucu/esitleme klasöründeki Cloudflare Worker),
 * ör. https://tura-esitleme.kullanici.workers.dev. Derlerken VITE_TURA_ESITLEME ortam değişkeniyle verilir
 * (GitHub'da: depo ayarları → Variables → TURA_ESITLEME_URL); verilmezse NAHLE'nin sunucusu kullanılır.
 */
export const SYNC_URL: string = (import.meta.env.VITE_TURA_ESITLEME as string | undefined)?.trim() || 'https://tura-esitleme.elhanyasin36.workers.dev';
