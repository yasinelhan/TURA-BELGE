# TURA Anahtar Bulut 0.3.0

Yapay zekâ merkezi. Bütün yapay zekâ anahtarların (29 hazır sağlayıcı: Groq, Gemini, Cerebras, Mistral, OpenRouter, GitHub Models, Hugging Face, SambaNova, NVIDIA, OpenAI, Claude, DeepSeek, Kimi, Qwen, GLM… ve istediğin kadar özel sağlayıcı) burada, şifreli durur. Her uygulamana **tek bir anahtar** verir. Uygulama bir iş gönderir; merkez işe bakıp en ucuz yeterli yapay zekâyı seçer, cevabı geri verir. Bir sağlayıcı sınıra takılırsa ya da yanıt vermezse sessizce sıradakine geçer.

```
TURA Belge / TURA Odak / …  (Google Play, App Store, web, Windows)
        │  tek anahtar (tura_ua_…) → cihaza özel jeton
        ▼
TURA Anahtar Bulut   https://tura-anahtar.<hesap>.workers.dev/v1
  • iş seçimi: kısa → hızlı · zor → akıllı · görsel → görsel okuyan · çok uzun → uzun
  • yedeğe geçiş: 429 / 401 / 5xx / yanıtsızlık → sıradaki anahtar ya da sağlayıcı
  • cihaz başına günlük hak, uygulama başına günlük toplam, ücretli sağlayıcı izni
        ▼
Groq · Gemini · Cerebras · Mistral · OpenRouter · OpenAI · Claude · DeepSeek · …
```

Bilgisayarındaki **TURA Anahtar 0.1** (Windows programı) yerinde kalabilir; yalnızca kendi bilgisayarındaki araçlar için. Dağıttığın uygulamalar bu bulut sürümünü kullanır. İstemci kitaplığı (`istemci/tura-yz.js`) ikisiyle de çalışır.

## Senin yapacakların (sırayla)

1. **Yükle** (aşağıdaki Kurulum, ~10 dk): zip'i depoya aç, iki gizli değişkeni ekle, iş akışını çalıştır.
2. **Ücretsiz anahtarları al ve panele ekle** (her biri 1–2 dk; Sağlayıcılar sayfasındaki "Anahtar al ↗" bağlantıları doğrudan ilgili sayfayı açar):
   Groq · Google Gemini · Cerebras · Mistral · OpenRouter · GitHub Models · SambaNova · NVIDIA · Cohere · Hugging Face.
   OpenRouter anahtarı tek başına piyasadaki hemen her modele (Claude, GPT, Gemini, Llama, Qwen, DeepSeek, Grok…) kapı açar; ücretli modeller için hesabına küçük bir bakiye yüklemen yeter.
3. **Modeller › Şimdi kontrol et**: katalog yüklenir; bundan sonra her gün 06:00'da kendiliğinden kontrol edilir.
4. **Ayarlar › Bildirimler**: telefona ntfy uygulamasını kur, `https://ntfy.sh/<tahmin-edilmez-bir-ad>` yaz, "Deneme gönder". Yeni model çıkınca telefonuna gelir.
5. **Sohbet**: birkaç görev ver, "Karşılaştır" ile aynı soruyu 3–4 yapay zekâya sor; hangisi hangi işte iyi, gör ve yolların sırasını ona göre düzenle.
6. **Uygulamalar › + Uygulama ekle › TURA Belge › Uygulamaya gömülecek**: çıkan `tura_ua_…` anahtarını GitHub'da `TURA_UYGULAMA_ANAHTARI` gizli değişkeni olarak sakla; derleme iş akışları uygulamanın içine koyar.
7. TURA Belge'nin yapay zekâ kodunu `tura-yz.js`'e bağla (istersen Claude yapar) ve gizlilik politikasına "yapay zekâ içeriği sunucumuzdan ve seçilen sağlayıcıdan geçer, kaydedilmez" maddesini ekle.

## 0.3'te gelenler

- **Sohbet** (panel): görev ver, merkez uygun yapay zekâya gönderir, cevap akış hâlinde gelir. Her cevabın altında hangi yol, hangi sağlayıcı ve model, ne kadar sürdüğü, yedeğe geçilip geçilmediği yazar. Hedef kutusundan `tura/otomatik`, bir yol ya da doğrudan `sağlayıcı:model` seçilir; böylece her API tek tek denenir. 📎 ile görsel eklenir (el yazısı, fotoğraf). **Karşılaştır**: aynı görev aynı anda 4 yapay zekâya gider, cevaplar yan yana gelir.
- **İstemi hazırla**: iş zor bulunup `akilli` yoluna gidecekse, önce daha ucuz bir model görevi rol, bağlam (bütün veriler aynen), amaç, yöntem, kısıtlar ve çıktı biçimiyle yeniden yazar; sonra güçlü modele gönderilir. Kullanıcının özgün mesajı da sona eklenir, hiçbir bilgi kaybolmaz. Hazırlanan istem sohbette "Hazırlanan istem" altında görünür. Ayarlar'dan açılıp kapanır; uygulamalar istek başına `tura_hazirla: true/false` gönderebilir.
- **Modeller**: piyasadaki hemen bütün modellerin kataloğu (OpenRouter'ın herkese açık listesi; anahtar gerekmez): şirket, bağlam, fiyat, ücretsiz/görsel rozetleri, arama ve süzgeçler, "Yola ekle".
- **Güncelleme kontrolü** (her gün 06:00 ve "Şimdi kontrol et"): yeni çıkan modeller, yeni bir yapay zekâ şirketi, anahtarın olan sağlayıcılara gelen ya da kaldırılan modeller, yollarda artık bulunmayan modeller. Bunlar Bildirimler sayfasında görünür ve ntfy, Discord ya da Slack'e gönderilir.
- **Bilgisayarındaki modeller**: bulut, bilgisayarının 127.0.0.1'ine ulaşamaz. Ollama'yı ya da LM Studio'yu Cloudflare Tunnel ile bir https adresine açıp "Bilgisayarımdaki Ollama (tünel)" sağlayıcısına yazarsan, bilgisayar açıkken kullanılır, kapalıyken atlanır. Kurulum gerektirmeyen seçenek: **Ollama Cloud**.
- 19 yeni sağlayıcı: GitHub Models, Hugging Face, SambaNova, NVIDIA NIM, Chutes, Cohere, Cloudflare Workers AI, Ollama Cloud, tünelli yerel Ollama, Fireworks, DeepInfra, Nebius, Hyperbolic, Perplexity, Moonshot Kimi, Alibaba Qwen, Z.ai GLM, MiniMax, Vercel AI Gateway.

## Kurulum (bir kez, ~10 dakika)

Eşitleme sunucusuyla aynı Cloudflare hesabı ve aynı GitHub iş akışı yöntemi kullanılır.

1. Zip'i TURA-BELGE deposunun köküne aç: `tura-anahtar-bulut/` klasörü ve `.github/workflows/tura-anahtar-bulut.yml` yerlerine oturur.
2. Bir kasa anahtarı üret: `node tura-anahtar-bulut/kurulum/anahtar-uret.mjs`. Çıktıyı güvenli bir yere (parola yöneticisi) kaydet. **Bu değer hiç değişmemeli:** değişirse kayıtlı anahtarlar çözülemez ve bütün cihaz jetonları düşer.
3. GitHub › Settings › Secrets and variables › Actions bölümüne iki gizli değişken ekle (`CLOUDFLARE_API_TOKEN` ve `CLOUDFLARE_ACCOUNT_ID` zaten var):
   - `TURA_YONETICI_PAROLASI`: panel parolası (uzun olsun)
   - `TURA_KASA_ANAHTARI`: 2. adımdaki değer
4. Actions › **TURA Anahtar bulut** › Run workflow.
5. Panel: `https://tura-anahtar.elhanyasin36.workers.dev/` (hesap alt alan adı eşitleme sunucusundakiyle aynı).

Bilgisayardan elle yüklemek istersen: `npm ci`, `npx wrangler login`, `npx wrangler secret put YONETICI_PAROLASI`, `npx wrangler secret put KASA_ANAHTARI`, `npx wrangler deploy`.

## İlk kullanım

1. **Sağlayıcılar**: anahtarları yapıştır. Anahtar hemen şifrelenir, denenir ve modeller çekilir. Ücretsiz başlangıç: Groq + Gemini + Cerebras + Mistral + OpenRouter. Aynı sağlayıcıya birden çok anahtar eklenebilir; sırayla kullanılırlar.
2. **Yollar**: her yolda “Dene”. Sırayı ↑↓ ile değiştir, “Kaydet”.
3. **Uygulamalar** › “+ Uygulama ekle” › TURA Belge › **Uygulamaya gömülecek**. Çıkan `tura_ua_…` anahtarını kopyala; bir daha gösterilmez.

## Uygulamaya bağlama

`istemci/tura-yz.js` dosyasını (TypeScript için `tura-yz.d.ts` ile birlikte) uygulamaya kopyala:

```js
import { TuraYZ } from "./tura-yz.js";

export const yz = new TuraYZ({
  adres: "https://tura-anahtar.elhanyasin36.workers.dev/v1",
  uygulamaAnahtari: "tura_ua_…",
});
```

İlk istekte cihaz kendine özel bir jeton alır ve saklar. Sonrası kendiliğinden yürür:

| TURA Belge'deki iş | Çağrı | Giden yol |
|---|---|---|
| Asistan, özet, soru-cevap | `yz.sohbet(metin)` ya da `yz.sohbet(mesajlar, { parca })` | otomatik: hizli / genel / akilli / uzun |
| Sesle yazma, ders kaydı | `yz.yaziyaCevir(sesBlob, { dil: "tr" })` | ses (Whisper) |
| El yazısı, taranmış sayfa, fotoğraf okuma (`src/ai/vision.ts`) | `yz.gorselOku(resim, "Bu el yazısını aynen yaz.")` | gorsel |
| Kitaplıkta anlamsal arama | `yz.gomme(metinler)` | gomme |
| Belirli bir iş | `yz.sohbet(m, { yol: "akilli" })` | o yol |

- Capacitor (Android/iOS) için jetonu `localStorage` yerine `@capacitor/preferences` ile saklamak daha sağlamdır: `depo: { getItem: async k => (await Preferences.get({ key: k })).value, setItem: (k, v) => Preferences.set({ key: k, value: v }), removeItem: k => Preferences.remove({ key: k }) }`.
- Hak dolunca `TuraHata` gelir: `e.tip === "tura_kota"`. Uygulama kullanıcıya “Bugünkü yapay zekâ hakkın doldu” der. Kalan hak `yz.son.kalan` içinde.
- OpenAI kitaplığını kullanan kod da çalışır, ancak önce cihaz jetonu alınmalıdır (`POST /v1/tura/cihaz`). En kolayı `tura-yz.js`.
- **Sunucuda tutulacak** anahtar (`tura_us_…`) yalnızca kendi sunucunda/arka ucunda kullanılır: `new TuraYZ({ adres, jeton: "tura_us_…" })`.

## Otomatik iş seçimi (`tura/otomatik`)

| Durum | Yol |
|---|---|
| Mesajda görsel var | `gorsel` |
| 60 bin karakterden uzun | `uzun` |
| “kanıtla, adım adım, kod yaz, analiz et, karşılaştır…” | `akilli` |
| 600 karakterden kısa ya da kısa cevap istenmiş (≤300 token) | `hizli` |
| Diğer | `genel` |

Panelde Ayarlar › Varsayılan yollar'dan kapatılabilir. Yolların içeriği Yollar sayfasından değiştirilir; uygulamanın kodu değişmez.

## Güvenlik

- **Gerçek anahtarlar uygulamaya hiç gitmez.** Sunucuda AES-256-GCM ile şifreli durur; şifre anahtarı Cloudflare gizli değişkenindedir.
- **Gömülü anahtar herkese açık sayılır.** APK açılıp okunabilir. Bu yüzden tek başına yapay zekâ çağıramaz; yalnızca cihaz jetonu almaya yarar. Zarar şu sınırlarla tavanlanır:
  - cihaz başına günlük hak (varsayılan 100) ve dakikalık hız sınırı (30),
  - bir ağdan (IP) günde en çok 20 yeni cihaz,
  - uygulama başına günlük toplam (varsayılan 3000),
  - “Ücretli sağlayıcıları da kullanabilsin” kapalıyken para harcatan sağlayıcılara hiç gidilmez.
- Kötüye kullanan cihaz Uygulamalar › Cihazlar'dan tek tıkla kapatılır. Anahtar ele geçerse “Anahtarı yenile” denir: eski anahtar ve bütün cihaz jetonları düşer, yeni anahtar uygulamanın yeni sürümüne konur.
- Panel parolayla açılır. 15 dakikada 10 yanlış denemeden sonra kilitlenir, oturum 12 saat sürer. Başka kökenden yönetim isteği reddedilir.
- Mesajlar, belgeler, sesler ve görseller **kaydedilmez**; yalnızca seçilen sağlayıcıya iletilir. Kayıtlarda yalnızca uygulama, yol, sağlayıcı, süre ve sonuç tutulur.
- Yedek (Ayarlar › Yedek al): dosya tarayıcıda parolayla şifrelenir (PBKDF2 600.000 tur + AES-256-GCM).

## Bilmen gerekenler

- **Ücretsiz katmanlar anahtar başınadır, kullanıcı başına değil.** Bütün kullanıcılar aynı Groq/Gemini sınırını paylaşır. Kullanıcı arttıkça daha çok anahtar ve sağlayıcı ekle, gerekirse ücretli plana geç. Her sağlayıcının ücretsiz katmanının başkalarına sunulan bir uygulamada kullanılmasına izin verip vermediğini kullanım koşullarından kontrol et.
- **Gizlilik metni**: kullanıcının yapay zekâya gönderdiği içerik bu sunucudan ve seçilen sağlayıcıdan geçer. Bunu gizlilik politikasına ve Google Play “Veri güvenliği” formuna yaz (KVKK).
- **Cloudflare ücretsiz planı**: günlük istek sayısı ve istek başına işlemci süresi sınırlıdır. Akışlı cevaplar ve sıradan istekler rahat sığar. Çok büyük görsellerde ya da belgelerde ücretli Workers planı gerekebilir.
- Varsayılan model adları Aralık 2026'ya göre. Bir model kaldırılırsa o adım 404 verir ve sıradakine geçilir. “Dene” ile güncel listeyi görüp yolu düzelt.
- Akış başladıktan sonra sağlayıcı koparsa yedeğe geçilemez.

## Geliştirme ve test

```
npm ci
cp .dev.vars.ornek .dev.vars        # yerel parola ve kasa anahtarı
python3 deneme/sahte-saglayicilar.py &   # 9101: hep 429, 9102: çalışan + sahte katalog, 9103: hep 500
echo 'KATALOG_ADRESI="http://127.0.0.1:9102/api/v1/models"' >> .dev.vars
npx wrangler dev --port 8787 --test-scheduled   # günlük kontrolü denemek için: curl "http://127.0.0.1:8787/__scheduled?cron=0+3+*+*+*"
bash deneme/uctan-uca.sh            # giriş, yedeğe geçiş, otomatik seçim, kota, köken, akış, ses, gömme, iptal, yenileme
```

Dosyalar: `src/index.js` (uçlar, kimlik, kota, günlük cron), `src/sohbet.js` (istem hazırlama), `src/guncelleme.js` (katalog, yeni model kontrolü, bildirim), `src/yonlendirici.js` (iş seçimi, yedeğe geçiş), `src/kasa.js` (Durable Object: kasa, sayaçlar, kayıtlar), `src/yonetim.js` (panel API'si), `src/guvenlik.js` (şifreleme, imzalı jetonlar), `panel/` (yönetim paneli).
