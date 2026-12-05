# Tura Belge eşitleme sunucusu

Tablette başlayıp bilgisayarda devam etmek için cihazlar arasında **şifreli ara depo**. Cloudflare Workers'ın ücretsiz planında çalışır; ayrıca sunucu kiralamak gerekmez.

## Nasıl çalışır

- Bir cihazda **eşitleme kodu** oluşturulur (ör. `TURA-7K3F9-QX2M4-PLW8E-R5TNB`). Öteki cihazlara bu kod bir kez girilir ya da QR karesi okutulur.
- Kod cihazdan hiç çıkmaz. Ondan üç şey türetilir (HKDF-SHA-256):
  - **grup kimliği:** sunucudaki grubun adı;
  - **erişim jetonu:** sunucu bunun yalnızca özetini saklar;
  - **şifreleme anahtarı:** AES-GCM 256; sunucuya hiç gitmez.
- Belgeler, adları ve klasörler cihazda şifrelenir. Sunucu yalnızca okunamayan veri görür.
- Her grup kendi küçük SQLite veritabanı olan bir Durable Object'tir. Dosyalar 1,5 MB'lık şifreli parçalar hâlinde saklanır.
- Aynı belge iki cihazda birden değiştiyse hiçbir şey kaybolmaz: öteki sürüm "çakışan kopya" olarak eklenir.
- 60 gün hiç kullanılmayan grubun verisi kendiliğinden silinir (`UNUT_GUN`). Bu bir yedek değil, aktarma yeridir; kitaplığın kalıcı yedeği için uygulamadaki **Kitaplığı yedekle** kullanılır.

## Kurulum (bir kez, yaklaşık 10 dakika)

### 1. workers.dev alt alan adı

Cloudflare paneline gir: **Workers & Pages**. İlk kez giriyorsan bir alt alan adı seçmen istenir (ör. `nahle`). Sunucunun adresi `https://tura-esitleme.<alt-alan>.workers.dev` olur.

### 2. API anahtarı

1. Sağ üstte profil → **My Profile** → **API Tokens** → **Create Token**.
2. **Edit Cloudflare Workers** şablonunda **Use template**.
3. **Account Resources:** kendi hesabın. **Zone Resources:** "All zones" kalabilir.
4. **Continue to summary** → **Create Token**. Çıkan anahtarı kopyala; bir daha gösterilmez.

### 3. Hesap kimliği (Account ID)

**Workers & Pages** sayfasının sağ tarafındaki **Account ID** değerini kopyala.

### 4. GitHub'a gizli değişken olarak ekle

Depoda **Settings → Secrets and variables → Actions → New repository secret**:

| Ad | Değer |
|---|---|
| `CLOUDFLARE_API_TOKEN` | 2. adımdaki anahtar |
| `CLOUDFLARE_ACCOUNT_ID` | 3. adımdaki kimlik |

### 5. Sunucuyu yükle

GitHub'da **Actions → Eşitleme sunucusu → Run workflow**. `sunucu/esitleme` klasörü değişince bu iş kendiliğinden de çalışır. Bitince iş özetinde sunucunun adresi yazar.

Adresin çalıştığını tarayıcıda açarak denetle: `{"tura":"esitleme","surum":1}` yanıtı gelmeli.

### 6. Uygulamaya adresi tanıt

Depoda **Settings → Secrets and variables → Actions → Variables → New repository variable**:

| Ad | Değer |
|---|---|
| `TURA_ESITLEME_URL` | `https://tura-esitleme.<alt-alan>.workers.dev` |

Sonraki APK derlemeleri bu adresi kullanır. Adres derlemeye girmemişse uygulama, eşitleme penceresinde bir kez sorar.

## Sınırlar (Cloudflare ücretsiz plan)

| | Ücretsiz plan | Tura Belge'nin kullanımı |
|---|---|---|
| İstek | Günde 100.000 (Worker) + 100.000 (Durable Object) | Açık her cihaz 2 dakikada bir 1 istek; belge başına yükleme/indirme 1,5 MB'da 1 istek |
| Depolama | Hesap başına 5 GB | Grup başına en çok 2 GB (`KOTA_MB`) |
| Satır boyutu | 2 MB | Parçalar 1,5 MB |

Sınır aşılırsa o günün geri kalanında eşitleme durur. Belgeler cihazlarda kalır, ertesi gün eşitleme kaldığı yerden devam eder. Kullanıcı çok artarsa `KOTA_MB` düşürülebilir ya da Workers Paid plana (aylık 5 $) geçilebilir.

## Yerelde deneme

```bash
cd sunucu/esitleme
npm install
npx wrangler dev --port 8787
```

Uygulamada **Cihazları eşitle** penceresine sunucu adresi olarak `http://127.0.0.1:8787` yazılır.

## Uç noktalar

`Authorization: Bearer <jeton>` gerekir (`/durum` hariç).

| Yöntem | Yol | İş |
|---|---|---|
| GET | `/v1/g/:grup/durum` | Grup var mı |
| POST | `/v1/g/:grup/kur` | Grubu kurar (jetonu sahiplenir) ya da jetonu doğrular. `{ okuma, omur }` verilirse paylaşım grubu: okuma jetonu yalnızca indirebilir, grup `omur` gün (1–30) sonra silinir |
| GET | `/v1/g/:grup/degisiklik?sonra=N` | N'den sonraki değişiklikler (sıra numarasıyla) |
| PUT / GET | `/v1/g/:grup/parca/:blob/:i` | Şifreli parça yükle / al |
| POST | `/v1/g/:grup/kaydet` | Yeni sürüm ya da silme. Araya başka cihazın değişikliği girdiyse 409 döner |
| POST / GET | `/v1/g/:grup/cihaz` | Cihaz kaydı (adlar şifreli) / cihaz listesi |
| DELETE | `/v1/g/:grup/cihaz/:id` | Cihazı listeden çıkarır |
| DELETE | `/v1/g/:grup` | Grubun bütün verisini siler (kod yenilenirken) |

## Paylaşım bağlantıları (sürüm 2)

“Bağlantıyla paylaş” her paylaşım için ayrı, tek belgelik bir grup kurar. Bağlantıdaki kod (`#al=…`) yalnızca alıcının
tarayıcısında kalır; grup kimliği, **okuma jetonu** ve şifreleme anahtarı koddan türetilir. Gönderen ayrıca rastgele bir
**yazma jetonu** tutar: belgeyi yükleyen ve bağlantıyı kaldırabilen yalnızca odur. Okuma jetonuyla yalnızca
`/degisiklik` ve parça indirme yapılabilir (diğer her şey 403 `salt-okunur`). Süre dolunca grup ilk istekte ya da
zamanlayıcıyla silinir (410 `sure-doldu`). Uygulama `/kur` cevabındaki `surum: 2`'ye bakar; eski sunucuda paylaşım
yerine “sunucu güncel değil” der. Sunucu kodu değiştiği için GitHub'a yükleyince iş akışı sunucuyu yeniden kurar.

Lisans: AGPL-3.0-or-later. Sunucuyu kendin barındırıyorsan kaynak kodunu kullanıcılarına açman gerekir.
