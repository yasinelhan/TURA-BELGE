// Tura Belge — genel ayarlar
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Kaynak kodun adresi (ör. https://github.com/ekip-adi/tura-belge).
 * AGPL-3.0 gereği, uygulamayı internette yayınlarken kullanıcılara kaynak koda
 * ulaşma yolu gösterilmelidir. Depo açılınca burayı doldurun; alt bilgide bağlantı çıkar.
 */
export const SOURCE_URL = '';

export const APP_VERSION = '0.11.0';

/**
 * "LaTeX ile oluştur" açık mı. Derleme motoru her kurulumda bulunmadığı için şimdilik kapalı;
 * araçlarda "Yakında" olarak görünür. Motor (npm run tex:indir) ya da ilk kullanımda indirme hazır olunca true yapın.
 */
export const TEX_ENABLED = false;

/**
 * Cihazlar arası eşitleme sunucusunun adresi (sunucu/esitleme klasöründeki Cloudflare Worker),
 * ör. https://tura-esitleme.kullanici.workers.dev. Derlerken VITE_TURA_ESITLEME ortam değişkeniyle verilir
 * (GitHub'da: depo ayarları → Variables → TURA_ESITLEME_URL). Boşsa eşitleme penceresinde adres sorulur.
 */
export const SYNC_URL: string = (import.meta.env.VITE_TURA_ESITLEME as string | undefined)?.trim() || '';
