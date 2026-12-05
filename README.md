# Tura Belge

**Tura ailesinin ilk uygulaması.** Öğrenciler için açık kaynak bir ofis aracı: PDF görüntüleme, not alma, imza, belge tarama, yazı tanıma, vektöre çevirme ve LaTeX. Tamamen cihazda çalışır, internetsiz de açılır. NAHLE tarafından geliştirilmektedir.

## Özellikler

- **Tura Asistan (yapay zeka):** belgede bir kelime ya da cümle seçince **✨ Asistana sor** çıkar; yanda açılan panelde *Açıkla · Nereden geliyor? · Örnek ver · Özetle · Çevir* ya da serbest soru. Kitaplıkta her klasörde **“Asistana sor”** kartı: o klasördeki bütün PDF ve notlara dayanarak sohbet. Cevaplar önce notlara dayanır ve **[1]** gibi kaynak numaraları verir (tıklayınca belge o sayfada açılır); notlarda eksik kalan yeri (ör. adı geçen ama açıklanmayan bir yöntem, gerekçesiz bir formül) modelin kendi bilgisiyle açıklar ve bunu **“Notlarında yok:”** diye ayrı renkte belirtir. Formüller KaTeX ile çizilir; sohbet Markdown notu olarak klasöre kaydedilebilir. **Bağlantı seçenekleri:** claude.ai içinde açıkken kullanıcının kendi Claude hesabı (kurulumsuz); kullanıcının kendi API anahtarıyla **Google Gemini** (ücretsiz katman, önerilen), **Groq** ve **OpenRouter** (ücretsiz katman), **OpenAI (ChatGPT)**, **Anthropic (Claude API)**, **DeepSeek**; bilgisayarda ücretsiz çalışan **Ollama**, **LM Studio**, **Open WebUI**, **AnythingLLM**, **Jan** ya da herhangi bir OpenAI uyumlu adres; isteğe bağlı ekip sunucusu. Servis yoğunsa (ör. Gemini “503 / model is overloaded”) birkaç saniye arayla kendiliğinden yeniden denenir; Gemini'de yine olmazsa anahtarın erişebildiği başka bir Flash / Flash-Lite modeline geçilir ve cevabın altında hangi modelin cevapladığı yazar. Başarısız cevapta **Tekrar dene** düğmesi var. Notlar yalnızca seçilen servise gider
- **Çeviri:** seçili metin önce tarayıcının cihaz içi çevirmeniyle (Chrome/Edge masaüstü, ücretsiz, internetsiz) çevrilir; yoksa bağlı model çevirir, kısa ifadelerde anlamını ve örnek cümleyi de verir
- **Türkçe ve İngilizce:** dil üst çubuktaki **TR | EN** düğmesiyle değişir (ilk açılışta tarayıcının dili). Kaynakta metinler Türkçe yazılır, İngilizceleri `src/i18n/en.ts` sözlüğündedir
- **Markdown notları:** .md dosyalarını aç ya da “+ Yeni not” ile yaz; **Görüntüle** (biçimli okuma, yapılacak kutuları tıklanır), **Düzenle** (biçim çubuğu, yan yana canlı önizleme) ve **Not al · İmzala** (notun PDF kopyası açılır: kalem, vurgu, şekil, imza; aynı kopyaya sonra da dönülür, not değiştiyse yeni kopya önerilir). Not adı ilk başlıktan kendiliğinden alınır; otomatik kaydedilir, asıl .md dosyasına geri yazılır
- **Farklı kaydet:** İndir düğmesinin yanındaki ok ile **PDF, Word (.docx), Markdown (.md), web sayfası (.html), düz metin (.txt)**. PDF’ten Word/Markdown’a çevirmede yazı başlık, paragraf, liste ve kalın/eğik biçimleriyle aktarılır; Markdown’dan PDF’e çevirme vektördür (Noto yazı tipleri gömülü, Türkçe karakterler tam). “Markdown notu olarak aç” ve “PDF olarak aç” ile iki biçim arasında gidip gelinir
- **Yeni defter:** kitaplıktaki **+ Yeni defter** ile kalemle yazmak için boş bir defter açılır: ad, desen (düz, çizgili, kareli, noktalı), kâğıt (A4, A4 yatay, A5), sayfa rengi ve sayfa sayısı seçilir; defter kalem açık olarak açılır, seçimler hatırlanır
- **Yan yana iki belge:** belgenin üst çubuğundaki **Yan yana** düğmesiyle yanına ikinci bir belge açılır (ör. solda slayt, sağda defter); ikisinde de kalemle yazılır, not alınır, her biri ayrı kaydedilir. Aradaki ayraç sürüklenerek boyutlandırılır (çift tıklayınca eşitlenir); dikey ekranda belgeler üst üste durur. Bölmenin ✕ düğmesi yalnızca o belgeyi kaydedip kapatır. Seçme penceresinden yeni defter ya da not da açılabilir
- **Kitaplıkta arama:** kitaplığın üstündeki arama kutusu belge adlarında, sayfalardaki yazıda ve notlarda arar; sonuçlar sayfa numarası ve geçtiği cümleyle listelenir, dokununca belge o sayfada açılır. **Bunları da tara** ile taranmış sayfalar ve kalemle yazılan el yazısı da yazı tanımayla dizine eklenir (yalnızca istenince, bu cihazda; belge değişince yalnızca değişen sayfalar yeniden tanınır)
- **Arkadaşla paylaşım bağlantısı:** belgenin ⋯ menüsündeki **Bağlantıyla paylaş** belgeyi cihazda şifreleyip bir bağlantı üretir (1, 7 ya da 30 gün açık; süre seçilir). Bağlantı kopyalanır, paylaşım ekranıyla gönderilir ya da QR karesiyle gösterilir; açan kişi belgeyi kendi kitaplığına ekler. Anahtar bağlantının `#` sonrasındadır, sunucuya gitmez; alan kişi yalnızca indirebilir. **Paylaşımı kaldır** ile bağlantı hemen geçersiz olur. Kitaplıktaki **↓ Bağlantıdan al** ile yapıştırılan bağlantı ya da okutulan QR açılır
- **Defter kapları:** kitaplıktaki her belge deri görünümlü, dikişli ve kayışlı bir defter kabıyla görünür; renk her yeni belgeye sırayla kendiliğinden verilir
- **Tek ince çubuk ve iki sekme:** geniş ekranda (tablet, bilgisayar) belgenin bütün üst çubuğu tek satırdır: geri, belge adı, **Görüntüle · Not al** sekmeleri, görüntüleyicinin simgeleri, sekmenin araçları, kayıt noktası ve Asistan — yazı alanı olabildiğince büyük kalır. Dikey tablette ya da Asistan paneli açıkken Not al araçları altta ikinci ince satıra geçer; telefonda sekmeler açılır listedir. **Not al** sekmesinde araçlar simge olarak tek çubukta: not biçimi, işaretleme, Şekiller/Ekle/Form/Karart menüleri ve yazıyı tanı (adı üzerine gelince görünür; sığmayanlar yana kaydırılır, fare tekerleği de kaydırır). **Geri al / yinele** sağ üst köşede, her sekmede (kalem çubuğunda da). Vurgu, altını çiz, üstünü çiz ve zikzak araçlarından biri seçiliyken altta **renk çubuğu** çıkar (6 hazır renk + istediğin renk; seçim menüsündeki işaretleme düğmeleri de bu rengi kullanır). Altını/üstünü çizme ve zikzak kaydedilen PDF'teki gibi ince (1 pt) görünür; zikzak harflerin altına iner, yazıyı örtmez. Yorumlar paneli kaldırıldı (her kalem izi ayrı yorum gibi listeleniyordu); bir bölgeye not, ses ve bağlantı eklemek için **Not kartı** var. **Sayfa ayarları** menüsünde (sayfa simgesi) sayfa ekle/sil, sırala-döndür, böl, birleştir, filigran ve sayfa numarası; sayfa düzeni ve döndürmeyle bir arada. Kayıt durumu yalnızca renkli bir nokta. **İndir, Paylaş, Farklı kaydet** (Word, Markdown, HTML, TXT, Markdown notu olarak aç) ve **dönüştürüp kaydet** (görsel olarak PNG/JPG, vektöre çevir, sıkıştır) belge menüsünde (☰), Yazdır, Güvenlik ve Ekran görüntüsüyle bir arada. Bütün araçlar belgenin içinden kullanılır; aracın sonucu aynı belgenin yerine geçer, “Belgeye dön” ile kalınan sayfaya ve sekmeye dönülür
- **Not al:** vurgula, altını/üstünü çiz, metin kutusu, yorum, açıklama balonu; tek dokunuşla açılan menüler: **Şekiller** (dikdörtgen, daire, çizgi, ok, çokgen), **Ekle** (görsel, imza, damga, sayfa ekle, sayfa sil), **Form** (metin alanı, onay kutusu, seçenek, liste) ve **Karart**
- **Sayfa ekle / sil:** belgenin içinden boş sayfa ekle; nereye (bu sayfadan önce/sonra, en sona), kâğıt (bu sayfa gibi, A4, A4 yatay, A5), desen (düz, çizgili, kareli, noktalı), **sayfa rengi** (hazır renkler, yeşil/kara tahta ya da istediğin renk) ve adet seçilir. Tek sayfa ya da aralık (ör. 2, 5-7) silinir
- **Not kartı (ses, bağlantı, not):** metni seçip **Not kartı**'na dokununca o bölge açık mavi vurgulanır ve yanda bir kart açılır: yazılı not, **sesli not** (mikrofonla kayıt, çalma), **bağlantılar ve videolar** (YouTube vb. ▶ simgesiyle). Vurguya sonradan dokununca kart kendiliğinden açılır; herhangi bir nota (vurgu, yorum, şekil) de not menüsünden kart eklenebilir. Hepsi PDF'in içinde saklanır (sesler düşük bit hızında: 1 dakika ≈ 180 KB), dosyayla birlikte taşınır; not ve bağlantılar yorum metnine de yazıldığı için başka PDF programlarında da okunur
- **Tura Kalem (el yazısı):** basınca duyarlı kalem (M-Pencil, Apple Pencil, S Pen, Wacom); yazı vektör olarak kaydedilir. **Beş kalem:** tükenmez, dolma (mürekkepli), kurşun, keçeli ve fosforlu. **Silgi** kalem gibi çalışır: boyutu ayarlanır (küçük/orta/büyük ya da kaydırıcıyla), dokunduğu yeri siler (çizgiyi böler) ya da istersen bütün çizgiyi; silgi halkası ekranda görünür. Her kalemin **uç kalınlığı**, **basınç hassasiyeti** (bastırdıkça ne kadar kalınlaşsın), **titreme düzeltme**, **mürekkep yoğunluğu** ve **uç biçimi** (yuvarlak ya da keski: hat yazısı, fosforlunun düz ucu) ayrı ayrı ayarlanır; örnek çizgiyle önizlenir ve cihazda hatırlanır. **50 renklik skala**, özel renk ve son kullanılan renkler. Kalem düğmesi yalnızca simgedir ve sürüklenerek istenen yere taşınır; açılan **kalem/silgi çubuğu da soldaki tutamaçtan sürüklenir** (çift dokunuş eski yerine döndürür; ikisinin de yeri hatırlanır, çubuk üstteyken ayar pencereleri aşağı açılır). Kalem kullanılınca parmak ve avuç içi yazmaz, yalnızca sayfayı kaydırır; yazarken sayfa kaymaz. Kalem açıkken yazılara dokunmak onları seçmez (görüntüleyicinin not menüsü çıkmaz); seçim yalnızca kementle yapılır. İz, sayfa yakınlaştırılmış olsa da kalemin değdiği andan itibaren eğriyi izler (önceden kısa izler ve iz başları büyük yarım daire gibi, ucu da kaleme bağlı kısa bir çubuk gibi çiziliyordu: çizim kütüphanesinin sabit eşikleri sayfa biriminde çok büyük kalıyordu; hesap artık 20 kat ince birimle yapılıyor). Canlı iz, kalemin girdisiyle aynı ekran karesinde ve kaydedilecek izle aynı biçimde çizilir (kalem kalkınca iz yerinden oynamaz); kalem ucunun titremesi girişte uyarlanır bir süzgeçle (One-Euro) alınır: yavaş harekette güçlü, hızlı yazarken hafif (titreme düzeltme ayarı süzgecin gücünü belirler). Yazarken sayfa kayarsa (ör. parmakla fırlatma) kalem inince durdurulur ve noktalar sayfanın o anki yerine göre hesaplanır, iz kaymaz. Kalem açıkken araç çubuğundaki düğmeler (geri al, sekmeler…) kalemle de çalışır. silgi halkası yalnızca silerken görünür ve silgi her karede bir kez işlendiği için takılmaz. Yazarken otomatik kayıt bekler, kalem durunca ve tarayıcı boştayken yapılır. Silgi (kalemin arka ucu da siler), **Bölge kopyala:** sayfadaki bir grafiğin, şeklin ya da yazının çevresine dikdörtgen çizince o bölge resim olarak panoya alınır; aynı belgede başka bir sayfaya ya da başka bir belgeye **Yapıştır** ile konur, seçili geldiği için hemen taşınıp büyütülebilir (Not al çubuğunda da “Bölge kopyala” ve “Yapıştır” var). **kement** ile seçip taşıma, boyutlandırma, renk değiştirme ve **kopyala / kes / yapıştır** (Ctrl+C, X, V da çalışır; yapıştırılanlar o an açık sayfaya konur ve hemen taşınabilir, başka sayfaya ya da başka belgeye de yapıştırılabilir). **Güzelleştir:** titremeyi alır; kabaca çizilen çizgi, daire ve dikdörtgeni düzgün şekle çevirir. **El yazısını tanı:** yazıyı metne çevirir ya da kopyalar (yazı, harf boyuna göre Tesseract'ın en iyi okuduğu ölçüye getirilir; büyük harflerle yazılan kelimeler artık karışmıyor); kalem kapatılınca o oturumda yazılan sayfaların el yazısı tanınıp nota eklenir (Acrobat gibi uygulamalarda notlarda aranabilir)
- **İmzala:** imzanı çiz, yaz ya da görsel yükle; paraf ekle; imzaların cihazda saklanır. **Yükle**'de **Arka planı kaldır** seçeneği: kâğıda atılmış imzanın fotoğrafında kâğıt, gölge ve çizgiler silinir, imza kırpılır (mürekkep kendi renginde, siyah ya da lacivert); seçenek kapalıyken görsel olduğu gibi eklenir
- **Sesle yaz:** konuşulanlar yazıya döner. Markdown notunda (biçim çubuğundaki mikrofon), Not kartında, Asistan'a soru yazarken ve PDF'te (Not al → **Sesle yaz**: metin kutusu olarak sayfaya eklenir). Önce tarayıcının canlı konuşma tanıması (Chrome, Edge, Safari, iPhone/iPad), Android uygulamasında cihazın konuşma tanıma ekranı; ikisi de yoksa kayıt bağlı yapay zekâ (Gemini, Groq, OpenAI) ile yazıya çevrilir. Not kartındaki sesli notlar da **Yazıya çevir** ile nota yazılır
- **Ders kaydı (ses + kalem):** derste kaydı başlat ve kalemle not almaya devam et; her kalem izi kaydın o anına bağlanır. Dinlerken yazılar kayıtla birlikte belirir (henüz yazılmamışlar soluk), az önce yazılanın çevresi parlar; **bir yazıya dokununca kayıt o ana gider**. Duraklat/sürdür, 10 saniye geri, hız (1×–2×), zaman çubuğunda yazı işaretleri; **Yazıyı takip et** açıkken kayıt ilerledikçe ya da ileri/geri alınınca sayfa o anda yazılan yere kayar. Ses belgenin **içine** eklenir (1 saat ≈ 14 MB); belge nereye giderse kayıt da onunla gider. Kayıt sürerken ekran kapanmaz; Android uygulamasında kayıt, bildirim alanında “Ders kaydı sürüyor” gösteren bir ön plan hizmetiyle ekran kapansa ya da başka uygulamaya geçilse de sürer
- **Word, Excel, PowerPoint:** Office dosyalarını aç ya da sürükleyip bırak; asıl dosya değişmez, kitaplıkta bir kopya oluşur (aynı dosya yeniden açılınca bu kopya açılır). **Word (.docx)** düzenlenebilir Markdown notu olur: başlıklar, listeler, tablolar, kalın/eğik ve resimler aktarılır; İndir menüsünden yeniden Word, PDF ya da Markdown olarak alınır. **PowerPoint (.pptx)** her slaytı bir sayfa olan PDF olur: arka planlar, şekiller, yazılar (madde imleri, numaralar, otomatik sığdırma), resimler, tablolar, SmartArt ve grafikler (sütun, çubuk, çizgi, alan, pasta) çizilir, yazılar aranabilir; üzerine kalemle not alınır, ders kaydı yapılır. **Excel (.xlsx) ve CSV** tablo olarak açılır: sayfa sekmeleri, hücre düzenleme, formül çubuğu, sık kullanılan formüller hesaplanır (TOPLA/SUM, ORTALAMA/AVERAGE, EĞER/IF, YUVARLA/ROUND, EĞERSAY/COUNTIF, ETOPLA/SUMIF, MİN, MAK, BAĞ_DEĞ_SAY… Türkçe adlar ve “;” ayırıcı da yazılabilir), Σ ile hızlı toplam, satır/sütun ekle-sil (formüller ve birleştirilmiş hücreler kayar), geri al, Excel'den kopyala-yapıştır; **Excel, CSV ya da PDF** olarak kaydedilir, “PDF olarak aç” ile tabloya kalemle not alınır, imzalanır. “+ Yeni tablo” ile boş tablo. Eski .doc/.xls/.ppt dosyaları için ne yapılacağı söylenir
- **Cihazları eşitle (tablet ↔ bilgisayar):** kitaplıktaki **Eşitle** düğmesi. Bir cihazda **eşitleme kodu** oluşturulur (ör. `TURA-7K3F9-QX2M4-PLW8E-R5TNB`); öteki cihazlara bu kod bir kez yazılır ya da QR karesi okutulur. Sonra belgeler, notlar, tablolar, ders kayıtları, klasörler ve (web sitesinde) **LaTeX projeleri** kendiliğinden eşitlenir: açılışta, belgeden çıkınca, internet gelince ve iki dakikada bir. Hesap gerekmez. Belgeler cihazda **şifrelenir** (AES-GCM, anahtar koddan türetilir); ara depo (Cloudflare Workers, `sunucu/esitleme`) adlarını da içeriklerini de göremez. Aynı belge iki cihazda birden değiştiyse hiçbir şey kaybolmaz, öteki sürüm “(… cihazından)” kopyası olarak eklenir. Ortak bilgisayar için “gruptan çık ve bu cihazdaki kopyaları sil”, kod ele geçerse **Kodu yenile**
- **Kitaplığı yedekle / geri yükle:** bütün kitaplık (belgeler, notlar, tablolar, ders kayıtları, klasörler, LaTeX projeleri, kayıtlı imzalar) tek bir `.turayedek` dosyasına alınır; geri yüklerken kitaplıkla birleştirilir, hiçbir belge silinmez. Yapay zekâ anahtarları güvenlik için yedeğe konmaz
- **Parolayı kaldır:** parolalı ya da izinleri kısıtlı PDF açılınca parolayı kaldırma önerilir (belge menüsünde de var); belge bundan sonra parolasız kaydedilir
- **Seçili metin:** asistana sor, çevir (Türkçe ↔ İngilizce) ve internette ara; belgede arama
- **Karart:** gizli bilgiyi kalıcı olarak sil
- **Belge tara:** kamerayla çek ya da fotoğraf seç; kâğıdın kenarları otomatik bulunur, köşeler büyüteçle elle düzeltilebilir, perspektif düzeltilir, gölge temizlenir (Belge, Orijinal, Gri, Siyah-beyaz). Çok sayfalı A4 PDF
- **Yazı tanıma (OCR):** taranmış sayfadaki Türkçe ve İngilizce yazı tanınır; sayfalar çok çekirdekli cihazlarda aynı anda birkaç işçiyle tanınır, sayfa görüntüsü gri tonlu ve sıkıştırmasız hazırlanır (4 sayfalık örnekte 8,7 sn → 4,7 sn), gölgeli ve eşit aydınlanmamış sayfalar bölgesel eşikle (Sauvola) daha doğru okunur (hata oranı %21 → %10); PDF'e görünmez metin katmanı eklenir, böylece arama, seçme ve kopyalama çalışır. Tanınan metin kopyalanabilir ya da .txt indirilebilir
- **Vektöre çevir:** pikselli (taranmış, fotoğraf) sayfalardaki yazı, çizim ve el yazısı kenarlarından çıkarılıp düzgün eğrilere çevrilir; istenildiği kadar yakınlaştırılsa da keskin kalır. Kalem renkleri korunur. Gerçek fotoğraflar vektöre çevrilemeyeceği için arka planda görüntü olarak kalır. Tek sayfa SVG olarak da indirilebilir
- **PDF araçları:** sayfaları düzenle (sürükle-bırak, döndürme, silme, çoğaltma, boş sayfa), birleştir, böl ve ayıkla, sıkıştır, görselden PDF, PDF'ten görsel, filigran, sayfa numarası. Üst çubuktaki “PDF araçları” sayfasında ve açık belgenin sekmelerinde
- **LaTeX ile oluştur (web sitesinde):** hazır Türkçe şablonlarla (ödev, rapor, özgeçmiş, dilekçe, staj, sınav…) LaTeX yaz, canlı önizlemeyle PDF al; derleme tarayıcıda yapılır (BusyTeX, TeX Live). LaTeX motoru (~125 MB) yalnızca **web sitesinde** bulunur, mobil uygulama büyümesin diye uygulamadaki LaTeX kartı siteyi açar. Derlenen PDF “Tura Belge’de aç” ile kitaplığa eklenir; eşitleme açıksa tablete de gelir
- **Kitaplığım:** açılışta ilk görünen ekran. İlk kart A4 sayfa biçiminde **“+”**: dokun ve PDF seç ya da PDF'i üstüne sürükleyip bırak (birden çok PDF bırakılırsa hepsi kitaplığa eklenir; açık klasör varsa oraya). Belgeleri klasörlere ayır (ders notları bir yere, hikâye kitapları bir yere); dosyalar cihazda farklı yerlerde olsa da uygulamada bir arada
- **Asıl dosyaya kaydetme:** cihazdan açılan PDF'teki değişiklikler aynı dosyaya yazılır: çalışırken bu cihazdaki kopyaya kaydedilir, asıl dosyaya belgeden çıkarken (ya da uygulama arka plana geçerken) bir kez yazılır; açık olan belge esas alınır, "hangi sürüm kalsın" sorusu çıkmaz. OneDrive ya da Google Drive klasöründen açılan dosya diğer cihazlarda da güncel olur. Çıkarken dosyaya yazılamadıysa (izin verilmemiş ya da dosya salt okunur) pencere açılır: **Kaydet ve çık** izni isteyip dosyaya yazar; dosya salt okunursa **Farklı kaydet ve çık** yeni bir dosyaya kaydeder. Değişiklikler her durumda Kitaplığım'daki kopyada da durur
- **Paylaş:** Android, iPhone/iPad ve Windows paylaşım penceresiyle
- **Gizlilik:** dosyalar hiçbir sunucuya gönderilmez; arayüz yazı tipleri (Montserrat, Open Sans) uygulamanın içinde gelir, Google'a ya da başka bir CDN'e istek gitmez (asistanı kullanırsan soruyla ilgili not parçaları yalnızca senin bağladığın modele gider; **Cihazları eşitle**'yi açarsan belgeler cihazda şifrelenip öyle ara depoya bırakılır, anahtar yalnızca senin cihazlarında durur). PDF motoru (PDFium), tarama (OpenCV), yazı tanıma (Tesseract) ve LaTeX (TeX Live) WebAssembly olarak cihazda çalışır
- **Çevrimdışı çalışır (PWA)**; **mobil uygulama** (Android, iPhone/iPad) için aşağıya bakın

## Çalıştırma

Gereken: [Node.js](https://nodejs.org) 20 veya üstü.

```bash
npm install        # bağımlılıkları kurar; yazı tiplerini, tarama ve yazı tanıma motorlarını public/vendor'a kopyalar
npm run tex:indir  # (isteğe bağlı) LaTeX motorunu indirir: --paket temel|genis|tam
npm run dev        # geliştirme sunucusu: http://localhost:5173
npm run build      # yayın için dist/ klasörünü üretir
npm run preview    # dist/ klasörünü yerelde dener
```

`dist/` klasörü düz statik dosyalardan oluşur; GitHub Pages, Netlify, Cloudflare Pages ya da herhangi bir web sunucusunda yayınlanabilir. Yollar göreli olduğu için alt klasörde de çalışır.

- PWA (kurulum ve çevrimdışı çalışma) yalnızca **HTTPS** üzerinden ya da `localhost`'ta etkinleşir.
- Büyük motorlar ilk kullanımda indirilip ayrı önbelleğe alınır, sonra internetsiz çalışır: tarama ~13 MB, yazı tanıma ~7 MB (çekirdek + Türkçe + İngilizce), LaTeX ~120 MB (temel paket).
- LaTeX motorunun `genis` ve `tam` paketleri tek dosyada 100 MB'ı aşar; GitHub Pages yalnızca `temel` paketi taşır, ötekiler için kendi sunucunuz gerekir.

## Tura Asistan’ı bağlama

Belgede **Asistan** → **Bağla**. “Asistan bağlantısı” penceresinde üç yol var:

**1. Hazır bağlantı (kurulum yok)**
- **Claude (claude.ai hesabın):** Tura Belge claude.ai içinde (canlı demo, Claude masaüstü uygulaması) açıkken görünür ve varsayılandır. Cevaplar kullanıcının kendi Claude hesabının kullanımından düşer; ilk soruda claude.ai izin ister. Bunun için yapıta `sample` yeteneği bildirilmiştir.
- **Tura sunucusu:** ekip bir sunucu kurduysa (aşağıya bakın) derlemede tanımlanır ve kullanıcı hiçbir şey ayarlamadan kullanır.

**2. İnternetten, API anahtarıyla** — anahtarı al, pencereye yapıştır, model kendiliğinden seçilir:

| Servis | Ücret | Anahtar |
|---|---|---|
| Google Gemini (önerilen) | Kartsız ücretsiz katman (günlük/dakikalık sınırlı; ücretsiz katmanda Google verileri ürün geliştirmede kullanabilir) | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) |
| Groq | Kartsız ücretsiz katman (dakikalık sınır düşük) | [console.groq.com/keys](https://console.groq.com/keys) |
| OpenRouter | `:free` modeller ücretsiz (günlük sınırlı) | [openrouter.ai/settings/keys](https://openrouter.ai/settings/keys) |
| OpenAI (ChatGPT) | Kullandıkça ödenir (ChatGPT Plus API’yi kapsamaz) | [platform.openai.com/api-keys](https://platform.openai.com/api-keys) |
| Anthropic (Claude API) | Kullandıkça ödenir (Claude Pro API’yi kapsamaz) | [console.anthropic.com](https://console.anthropic.com/settings/keys) |
| DeepSeek | Çok ucuz, kullandıkça ödenir | [platform.deepseek.com](https://platform.deepseek.com/api_keys) |

Anahtar yalnızca kullanıcının cihazında saklanır ve istekler doğrudan o servise gider (Tura Belge’nin sunucusu yoktur). Mistral gibi tarayıcıdan doğrudan isteğe izin vermeyen servisler listede yok. claude.ai canlı demosu dış adreslere bağlanamadığı için bu servisler orada çalışmaz; uygulamayı kendi adresinde ya da mobil uygulamada açınca çalışır.

**3. Bilgisayarımda (ücretsiz, notlar bilgisayardan çıkmaz)**

1. [Ollama](https://ollama.com/download)’yı kur ve bir model indir: `ollama pull gemma4:e4b` (8 GB bellekte `gemma4:e2b` ya da `qwen3.5:4b`; 16 GB ve üstünde `qwen3.5:9b` ya da `gemma4:12b`).
2. Tura Belge’yi `localhost`’tan (ör. `npm run dev`) ya da mobil uygulamadan açıyorsan ek ayar gerekmez. Başka bir adreste yayınladıysan (ör. GitHub Pages) Ollama’ya o adresten bağlanma izni ver: `OLLAMA_ORIGINS=https://kullanici.github.io` (Windows: `setx`, macOS: `launchctl setenv`, Linux: systemd `Environment=`), sonra Ollama’yı yeniden başlat. Pencere bu komutları o anki adresle hazır gösterir.

- **LM Studio:** sunucuyu başlat, “Enable CORS”u aç; adres `http://localhost:1234/v1`.
- **Open WebUI:** Ayarlar → Hesap → API anahtarı; adres `http://localhost:3000/api`.
- **AnythingLLM:** Ayarlar → Geliştirici API → anahtar; adres `http://localhost:3001/api/v1/openai`; model listesinde çalışma alanları görünür.
- **Telefon:** bilgisayarda `OLLAMA_HOST=0.0.0.0`, iki cihaz aynı Wi-Fi’de; mobil uygulamada adres `http://<bilgisayarın-IP’si>:11434`. (Web sürümü güvenlik gereği başka cihazdaki `http` adresine bağlanamaz.)
- Open Notebook ve SurfSense gibi araçlar da arkada Ollama gibi bir model kullanır; Tura Belge’yi aynı Ollama’ya bağlamak yeterlidir.

### Ekip sunucusu (isteğe bağlı, “Tura sunucusu”)

Bütün kullanıcıların kurulumsuz kullanması için ekip OpenAI uyumlu bir sunucu kurabilir; derlemede şu değişkenler verilince pencerede “Hazır bağlantı” olarak görünür ve varsayılan olur:

```
VITE_TURA_AI_URL=https://yz.ornek.org/v1   # OpenAI uyumlu adres (https olmalı)
VITE_TURA_AI_MODEL=gemma4:e4b              # varsayılan model
VITE_TURA_AI_KEY=...                       # isteğe bağlı: HERKESE AÇIK, sınırlı bir anahtar
VITE_TURA_AI_NAME=Kmu hiTechTeam sunucusu   # pencerede görünen ad
```

Dikkat edilmesi gerekenler:
- Uygulama açık kaynak ve tarayıcıda çalıştığı için **derlemeye konan anahtar herkes tarafından okunabilir.** Asıl hesabın (Open WebUI yöneticisi, Gemini/OpenAI anahtarı) anahtarını asla koyma. Sunucuda kullanıcı ya da IP başına günlük istek sınırı, bütçe sınırı ve yalnızca sohbet uç noktalarına izin ver. [LiteLLM proxy](https://github.com/BerriAI/litellm) (sanal anahtar, bütçe, hız sınırı) bunun için uygundur. Open WebUI kullanılacaksa ayrı, yetkisiz bir kullanıcı aç ve “API Key Endpoint Restrictions” ile yalnızca `/api/models` ve `/api/chat/completions`’a izin ver.
- Arkada kendi bilgisayarındaki Ollama varsa: bilgisayar sürekli açık ve https ile erişilebilir olmalı (ör. Cloudflare Tunnel); bir ekran kartı aynı anda birkaç öğrenciye cevap yazar, kalabalıkta sıra oluşur.
- Arkada ücretli bir API varsa bütün kullanıcıların kullanımını sen ödersin; ücretsiz katmanın sınırı (ör. Gemini’nin günlük isteği) bütün kullanıcılar arasında paylaşılır ve hızla dolar.
- Öğrencilerin notları sunucudan geçeceği için kişisel verilerin korunması (KVKK) yükümlülükleri doğar: aydınlatma metni, kayıt tutmama ya da saklama süresi. CORS’u yalnızca Tura Belge’nin adresine aç.

Asistan, klasördeki belgelerin yazısını cihazda sayfa sayfa çıkarıp önbelleğe alır (`src/ai/sources.ts`), soruyla en ilgili parçaları sözcük temelli aramayla (BM25, Türkçe eklere dayanıklı kök eşleştirme) seçer ve kaynak numaralarıyla modele verir. Sohbetler ve bağlantı ayarı yalnızca bu cihazda saklanır.

## Asıl dosyaya kaydetme (OneDrive klasörü)

Xodo'daki gibi: dosyayı OneDrive klasöründen aç, not al; değişiklikler (otomatik kayıtla) aynı dosyaya yazılır, OneDrive uygulaması da dosyayı diğer cihazlara eşitler. Tura Belge OneDrive'a bağlanmaz, hesap istemez; yalnızca cihazdaki dosyayı yerinde günceller.

| Cihaz | Durum |
|---|---|
| Windows, macOS, Linux, ChromeOS: Chrome veya Edge | ✅ Çalışır. Uygulama olarak kurulursa Dosya Gezgini'nde PDF'e sağ tık → **Birlikte aç → Tura Belge**. |
| Android: **Tura Belge uygulaması** | ✅ Dosyalar, OneDrive, Drive: **Birlikte aç / Düzenle → Tura Belge** ya da uygulamada "Dosya seç". Yazma izni veren dosyalarda değişiklikler aynı dosyaya yazılır. |
| iPhone, iPad: **Tura Belge uygulaması** | ✅ Dosyalar uygulamasından yerinde açma (iCloud Drive, OneDrive, Drive sağlayıcıları). |
| Android Chrome 132+ (tarayıcı) | ⚠️ Tarayıcı destekliyor; dosyayı sunan uygulamaya bağlı. |
| iPhone/iPad tarayıcıları, Firefox | ❌ Tarayıcı izin vermiyor; dosya kopyası açılır. Mobil uygulama kullanın. |

Nasıl çalışır: `src/lib/fileLink.ts` (web: File System Access API) ve `src/lib/native.ts` (mobil: yerel TuraDosya eklentisi) aynı arayüzü sunar. Çalışırken her değişiklikten birkaç saniye sonra (kalemle yazarken değil, durunca) PDF bu cihazdaki kopyaya kaydedilir; asıl dosyaya belgeden çıkarken ve uygulama arka plana geçerken yazılır (büyük PDF'lerde yazma sırasında takılma olmasın). Açık olan belge esas alınır: dosya o arada başka yerde değişmiş olsa da çıkarken bu sürüm yazılır. Uygulama kapanıp asıl dosyaya yazılamadıysa, belge yeniden açıldığında bu cihazdaki yeni kopya açılır ve çıkarken dosyaya yazılır.

## Mobil uygulama (Android, iPhone/iPad)

Web uygulaması [Capacitor](https://capacitorjs.com) ile aynı kodla mobil uygulamaya dönüşür. Projeler `android/` ve `ios/` klasörlerindedir.

```bash
npm run mobil:hazirla   # web uygulamasını dist-native/'e derler ve yerel projelere kopyalar
npm run mobil:android   # + Android Studio'da açar (Run ▶ ile telefona/emülatöre kurulur)
npm run mobil:ios       # + Xcode'da açar (yalnızca macOS)
```

Gerekenler: Android için [Android Studio](https://developer.android.com/studio) (JDK 21 ve Android SDK 36 birlikte gelir); iOS için macOS'ta Xcode 16+.

Mobilde ek olarak:

- **Birlikte aç / Paylaş → Tura Belge:** başka uygulamadaki PDF doğrudan açılır.
- **Yerinde kaydetme:** `android/app/src/main/java/com/nahle/turabelge/TuraDosyaPlugin.java` (Android depolama erişim çerçevesi, kalıcı okuma/yazma izni) ve `native/tura-dosya/ios/…/TuraDosyaPlugin.swift` (güvenlik kapsamlı yer imleri, NSFileCoordinator).
- **İndir:** sistemin "Farklı kaydet" ekranı (İndirilenler, Drive, OneDrive…). **Paylaş:** WhatsApp, e-posta…
- **Kamera:** tarama için telefonun kamerası (“Kamerayla çek” doğrudan kamerayı açar; Android 11+ için `AndroidManifest.xml`’de `IMAGE_CAPTURE` sorgusu tanımlı).
- **Güncelleme:** APK’lar depodaki sabit test anahtarıyla (`android/app/tura-debug.keystore`) imzalanır; böylece yeni APK eskisinin üstüne kurulur ve kitaplık korunur. Bu anahtardan önce derlenmiş bir APK kuruluysa bir kereliğine eski uygulamayı kaldırmak gerekir. Play Store için ayrı, gizli bir yayın anahtarı gerekir.
- **Uygulama simgesi ve açılış ekranı:** Tura logosundan üretilir (Android uyarlanabilir ve temalı simge, iOS AppIcon, açılış ekranları). Logo değişirse: `python3 scripts/uygulama-simgeleri.py` (Pillow gerekir).
- LaTeX mobil uygulamada yoktur: LaTeX kartı web sitesini açar (motor ~120 MB; uygulamayı büyütmesin diye). Projeler eşitleme koduyla bilgisayarlar arasında taşınır.

> **Not:** Yerel eklentiler bu depoda derlenip cihazda denenmedi (derleme ortamında Android SDK ve Xcode yoktu). İlk derlemede küçük düzeltmeler gerekebilir.
>
### Huawei tabletler (HarmonyOS 4.x)

HarmonyOS 2–4 (ör. HarmonyOS 4.3) Android uygulamalarını çalıştırır; Tura Belge Google Play hizmetlerine ihtiyaç duymaz. Kurulum:

1. Projeyi GitHub'a yükleyin; **Actions → Android APK → Run workflow** (`.github/workflows/android-apk.yml`). Birkaç dakika sonra sayfanın altındaki **tura-belge-apk** dosyasını indirin. (Ya da bilgisayarda Android Studio ile `npm run mobil:android`.)
2. APK'yı tablete aktarın (USB, Huawei Share ya da bulut), dosyaya dokunun ve kurulum sırasında çıkan uyarıdan bilinmeyen kaynaktan yüklemeye izin verin. HarmonyOS'ta **Saf mod** açıksa kurulumu engeller; Ayarlar'da arayıp geçici olarak kapatmak gerekebilir.
3. M-Pencil basınç bilgisi uygulama içindeki tarayıcı bileşeni üzerinden gelir; ilk kalem dokunuşunda "Yalnızca kalem" kendiliğinden açılır.

HarmonyOS NEXT / 5 ise Android uygulaması çalıştırmaz; orada tarayıcıdan (PWA) kullanılır.

## Proje yapısı

```
src/
  App.tsx                 Uygulama kabuğu: Kitaplığım, PDF araçları, LaTeX ve düzenleyici arası geçiş, belge açma
  components/
    Home.tsx              Ana ekran: Kitaplığım ve dosya bırakma
    Library.tsx           Kitaplığım: "+" PDF ekle kartı, klasörler, kapak resimleri, taşıma
    Editor.tsx            Düzenleyici: EmbedPDF görüntüleyici, otomatik kayıt, asıl dosya, paylaş, indir
    PageDialogs.tsx       Belge içi "Sayfa ekle" (renk, desen, boyut) ve "Sayfa sil" pencereleri
    DocTabs.tsx           Üst çubuktaki belge sekmeleri
    SaveMenu.tsx          İndir + Farklı kaydet menüsü
    Notebook.tsx          Kitaplıktaki deri defter kapları
  md/MdEditor.tsx         Markdown görüntüleyici ve düzenleyici
  ai/                     Tura Asistan
    settings.ts           Bağlantı ayarları: claude.ai, ekip sunucusu, Gemini, Groq, OpenRouter, OpenAI, Anthropic, DeepSeek, Ollama, LM Studio, Open WebUI, AnythingLLM, Jan
    client.ts             Modele bağlanma: Ollama, OpenAI uyumlu, Anthropic, Gemini ve claude.ai (sample) lehçeleri; akış, model süzme, hata mesajları
    sources.ts            Belge yazısını sayfa sayfa çıkarma (önbellekli), BM25 arama, kaynak numaraları
    prompt.ts             İstem: önce notlar, eksikse genel bilgi (“Notlarında yok:”), hızlı sorular, çeviri
    translate.ts          Tarayıcının cihaz içi çevirmeni (Translator API), dil tahmini
    AssistantPanel.tsx    Sohbet paneli: seçili metin, hızlı düğmeler, kaynak düğmeleri, not olarak kaydet
    AssistantPage.tsx     Klasör sayfası (#asistan-<klasör>)
    AiSettingsDialog.tsx  “Asistan bağlantısı” penceresi ve kurulum adımları
    chats.ts              Sohbetlerin cihazda saklanması
  convert/                Biçim dönüştürme: markdown.ts (marked), mathView.ts (formüller, KaTeX), pdfToMd.ts (PDF yazı parçalarından yapı),
                          mdToPdf.ts (pdfmake), mdToDocx.ts (docx), exporters.ts (Farklı kaydet)
  i18n/                   Dil desteği: index.ts (__(), dil seçimi), en.ts (İngilizce sözlük), tr.ts (görüntüleyicinin Türkçesi)
    TopNav.tsx, Brand.tsx Üst çubuk, Tura logosu ve NAHLE imzası
  lib/
    viewerConfig.ts       Görüntüleyici ayarları: Tura teması, Türkçe, yerel WASM ve yazı tipleri
    viewerExtras.ts       Seçili metin menüsü: asistana sor, çevir, internette ara
    viewerTools.ts        Belge içi sekmeler: Not al çubuğu (menüler, sayfa ve belge araçları simge olarak), tek satır düzeni, belge menüsüne indir/farklı kaydet/dönüştür
    pageEdit.ts           Renkli/desenli boş sayfa ekleme, sayfa silme (pdf-lib)
    storage.ts            Belgeler, klasörler, kapaklar, dosya tutamaçları (IndexedDB)
    fileLink.ts           Asıl dosyaya kaydetme (web)
    native.ts             Mobil uygulama köprüsü: yerinde açma/kaydetme, farklı kaydet, paylaş
    download.ts           İndirme
    thumbs.ts             Kapak resimleri
    turkishText.ts        Metin kutularında Türkçe karakter düzeltmesi
  i18n/tr.ts              Görüntüleyicinin Türkçe çevirisi
  pen/                    Tura Kalem
    PenLayer.tsx          Kalem araç çubuğu ve girdi: kalem türleri, renk skalası, ayarlar, basınç, avuç içi engelleme, silgi, kement, tanıma
    clipboard.ts          Kement panosu: kopyala, kes, yapıştır (belgeler arasında da); bölge kopyala resimleri de burada
    filter.ts             Kalem ucu titremesi için uyarlanır süzgeç (One-Euro)
    penBus.ts             Görüntüleyicinin çubuğundan kaleme komutlar (bölge kopyala, yapıştır)
  office/                 Word, Excel, PowerPoint
    detect.ts             Dosya türünü tanıma
    importOffice.ts       Office dosyasını kitaplık belgesine çevirme (asıl dosya değişmez)
    docxToMd.ts           Word → Markdown notu (mammoth, turndown)
    pptxToPdf.ts          PowerPoint → PDF: slayt çizici (şekil, yazı, resim, tablo, SmartArt, grafik; pdf-lib)
    sheet.ts              Excel/CSV: açma-kaydetme (exceljs), sayı biçimleri, formül hesaplayıcı, satır/sütun kaydırma, PDF/CSV
    SheetEditor.tsx       Tablo düzenleyici
  replay/                 Ders kaydı
    recBus.ts             Kaydın saati: kalem izleri kaydın hangi anında yazıldı
    lesson.ts             Kayıtları PDF'e gömme/okuma, dinlerken yazıları kayıtla birlikte gösterme
    LessonPanel.tsx       Kayıt listesi, kayıt çubuğu, dinleme çubuğu
  sync/                   Cihazlar arası eşitleme ve yedek
    kod.ts                Eşitleme kodu, anahtar türetme (HKDF), şifreleme (AES-GCM)
    engine.ts             Eşitleme döngüsü: çek, uygula, gönder; çakışan kopya; otomatik eşitleme
    yedek.ts              Kitaplığı yedekleme / geri yükleme (.turayedek, akışlı ZIP)
    SyncDialog.tsx        "Cihazları eşitle" penceresi: kod, QR, cihazlar, yedek
  notes/
    noteData.ts           Not kartı verisi (not, bağlantılar, ses kayıtları; notun /EPDFCustom alanında)
    NoteCard.tsx          Not kartı penceresi: yazılı not, sesli not kaydı/çalma, bağlantı ve video
    recorder.ts           Mikrofonla ses kaydı (MediaRecorder, düşük bit hızı)
    useBarDrag.ts         Kalem çubuğunu tutamaçtan sürükleme, yeri hatırlama
    penSettings.ts        Kalem türleri, renk skalası, kullanıcı ayarları (cihazda saklanır)
    geometry.ts           Basınca göre kalınlık (perfect-freehand), keski uç, sadeleştirme, şekil tanıma, güzelleştirme
    viewerBridge.ts       Ekran noktası → sayfa noktası, notları ekleme/güncelleme
    handwriting.ts        El yazısını temiz görüntüye çizip Tesseract ile okuma
  tools/                  PDF araçları (#araclar, #arac-<ad>)
    ScanTool.tsx          Belge tara: kamera, köşe düzeltme (büyüteçli), filtreler, vektör/fotoğraf çıktı
    OcrTool.tsx           Yazı tanıma: aranabilir PDF, metni kopyala/indir
    VectorTool.tsx        Vektöre çevir: önce/sonra karşılaştırması, SVG
    OrganizeTool.tsx, MergeTool.tsx, SplitTool.tsx, CompressTool.tsx,
    ImagesToPdfTool.tsx, PdfToImagesTool.tsx, StampTools.tsx
    lib/scan.ts           Kenar bulma, perspektif, gölge temizleme (OpenCV.js)
    lib/ocr.ts            Tesseract.js işçisi, görünmez metin katmanı
    lib/ocrPdf.ts         PDF'i sayfa sayfa tanıma
    lib/vectorize.ts      Mürekkep ayırma, renk kümeleri, fotoğraf bölgeleri, arka plan
    lib/bezier.ts         Kenarı köşe/eğri olarak Bézier'e çevirme (Potrace yöntemi, sıfırdan yazıldı)
    lib/vectorPdf.ts      Vektör PDF oluşturma
    lib/pdfOps.ts         PDF işlemleri (pdf-lib)
    lib/render.ts         Sayfa görüntüsü ve metin (PDFium, ayrı işçide)
  tex/                    LaTeX ile oluştur: düzenleyici (CodeMirror), derleyici (BusyTeX), şablonlar, projeler (#tex)
  config.ts               Kaynak kod adresi ve sürüm
native/tura-dosya/        iOS yerel eklentisi (Swift Package)
android/, ios/            Capacitor mobil projeleri
scripts/
  copy-vendor.mjs         Yazı tiplerini, OpenCV.js'i, Tesseract dosyalarını ve KaTeX'i public/vendor'a kopyalar
  tex-assets.mjs          LaTeX motorunu public/tex/busytex'e indirir
  uygulama-simgeleri.py   Android/iOS uygulama simgelerini ve açılış ekranlarını Tura logosundan üretir
```

## Bilinen sınırlamalar

- **Vektöre çevirme** yazıları yeniden yazmaz, şekillerini eğriye çevirir: çok düşük çözünürlüklü kaynakta (≈150 dpi altı) küçük harflerin ince ayrıntıları ve nokta işaretleri kaba çıkabilir. Fotoğraflar arka planda görüntü olarak kalır. Çok açık kurşun kalem izleri vektöre alınmaz, arka planda kalır.
- **Yazı tanıma** basılı metinde iyidir. **El yazısı** tanıma, düzgün ve ayrık yazıda iyi, bitişik el yazısında zayıftır (Tesseract basılı yazı için eğitilmiş); sonuç düzeltilebilir bir pencerede gösterilir. Google ML Kit Digital Ink gibi hazır modeller Google Play hizmetleri olmayan Huawei cihazlarda güvenilir çalışmayabileceği için cihazda çalışan açık kaynak bir el yazısı modeli araştırılıyor.
- **Tura Kalem izleri** PDF'e dolu çokgen not olarak kaydedilir (basınçla değişen kalınlık böylece her uygulamada görünür); seçiliyken görüntüleyici çevresine mavi bir seçim parıltısı çizer. Kurşun kalem dokulu değil, yarı saydam gri çizer.
- **Sayfa ekle / sil** belgeyi yeniden kurar: o ana kadarki notlar korunur ama “Geri al” geçmişi sıfırlanır.
- **PDF → Word/Markdown** yazıyı yapısıyla aktarır; tablolar, görseller ve PDF’e eklenen notlar (kalem, vurgu) aktarılmaz. Taranmış PDF’te önce “Yazıyı tanı” gerekir. Markdown’daki matematik ($…$) uygulamada formül olarak çizilir ama PDF/Word/HTML’e aktarılırken LaTeX yazısı olarak kalır.
- **Office dosyaları** birebir Office görünümüyle açılmaz. Word notunda sayfa düzeni, üst/alt bilgi, metin kutuları ve yorumlar aktarılmaz; denklemler ve EMF/WMF çizimleri atlanır. PowerPoint'te yazı tipi olarak Noto Sans kullanılır (satır kırılımları aslına yakın tutulur); animasyonlar, video, 3B ve WordArt efektleri, gölgeler, bazı özel şekiller ve grafik türleri çizilmez ya da sadeleşir. Excel'de grafikler, pivot tablolar, koşullu biçim ve veri doğrulama gösterilmez; hesaplanamayan formüllerin (ör. DÜŞEYARA/VLOOKUP) Excel'in kaydettiği sonucu görünür, dosya Excel'de açılınca hepsi yeniden hesaplanır. Parolalı Office dosyaları açılmaz. Tam Office uyumluluğu için ileride OnlyOffice'in tarayıcıda çalışan sürümü (AGPL, ≈50 MB) değerlendirilebilir.
- **Eşitleme** bütün belgeyi gönderir (değişen kısmı değil): ders kaydı eklenmiş büyük PDF'ler mobil veride zaman alır. Aynı belge iki cihazda aynı anda düzenlenirse sürümler birleştirilmez, ikisi de ayrı belge olarak kalır. Ara depo Cloudflare'in ücretsiz planındadır (günde 100.000 istek, toplam 5 GB, grup başına 2 GB); 60 gün kullanılmayan grubun verisi silinir; kalıcı yedek için `.turayedek` kullanılmalı. Eşitleme kodunu bilen herkes kitaplığa erişebilir.
- **Tura Asistan** kullanıcının bağladığı modelin bilgisi (yerel modelde bilgisayarının gücü) kadar iyidir; küçük modeller yanlış ya da eksik cevap verebilir. Asistan sözcük temelli arar: eşanlamlı ama farklı kelimeyle yazılmış yeri kaçırabilir. Taranmış PDF’lerin yazısı ancak “Yazıyı tanı”dan sonra okunur; çizimler, el yazısı notlar ve görseller okunmaz. Tarayıcının cihaz içi çevirmeni yalnızca Chrome/Edge masaüstünde vardır. claude.ai canlı demosunda yalnızca “Claude (claude.ai hesabın)” çalışır; diğer servisler ve yerel model için uygulama kendi adresinde açılmalı (gömülü sayfa dış adreslere bağlanamaz).
- **Dil değişimi** ana ekranda ya da araçlar sayfasında yapılır; LaTeX şablonlarının içeriği Türkçedir.
- **Metin kutusu ve Türkçe karakterler:** PDF motoru metin kutusu görünümünü Helvetica ile üretiyor; bu yazı tipinde ı, ğ, ş, İ yok. `src/lib/turkishText.ts` dışa aktarırken görünümü gömülü Noto Sans ile yeniden yazar (dosya ~300 KB büyür).
- **Ekrana çizilen imza görsel imzadır;** 5070 sayılı Kanun'daki güvenli elektronik imza değildir.
- **Birleştirme ve bölme** sayfaları ve notları korur; yer imleri ve form alanları taşınmaz. **Vektöre çevrilen** sayfalarda eski notlar ve bağlantılar korunmaz (sayfa yeniden çizilir).
- İmza yazı tipleri (yazarak imza) Google Fonts'tan yükleniyor; arayüz yazı tipleri 0.13.0'dan beri uygulamanın içinde.
- **Yan yana** görünümde iki belge iki ayrı PDF motoruyla açılır; belleği az (≤3 GB) tabletlerde büyük iki belge yavaşlatabilir. Aynı anda tek ders kaydı yapılır.
- **Paylaşım bağlantısı** bilen herkese açıktır (süresi dolana ya da kaldırılana kadar); bağlantıyı yalnızca güvendiğin kişiye gönder.
- **Kitaplıkta arama** sözcük temellidir; el yazısı aramasının başarısı yazının okunaklılığına bağlıdır (Tesseract basılı yazı için eğitilmiş).
- claude.ai içindeki canlı demoda dosya seçici, asıl dosyaya kaydetme ve LaTeX motoru yoktur (gömülü sayfa sınırları).

## Yol haritası

| Aşama | İçerik | Durum |
|---|---|---|
| 0.1 | PDF açma, not alma, imza, karartma, otomatik kayıt, PWA | ✅ |
| 0.2 | PDF araçları | ✅ |
| 0.3 | Asıl dosyaya kaydetme, Kitaplığım (klasörler), paylaş, seçili metni çevir/ara, LaTeX düzenleyici | ✅ |
| 0.4 | Belge tarama, yazı tanıma (aranabilir PDF), vektöre çevirme, Android/iOS uygulama iskeleti | ✅ |
| 0.5 | Tura Kalem: basınca duyarlı kalem, avuç içi engelleme, kement ile seçip taşıma/boyutlandırma/renk, güzelleştirme ve şekil düzeltme, el yazısı tanıma; GitHub'da APK derleme | ✅ |
| 0.6 | Kitaplık önde (“+” sayfa kartı), belge içi sekmeler (Not al menüleri, Sayfalar, PDF araçları), renkli/desenli sayfa ekleme ve sayfa silme, beş kalem türü, basınç/uç ayarları, 50 renklik skala, “LaTeX ile oluştur” | ✅ |
| 0.7 | Markdown notları (görüntüle/düzenle), PDF/Word/Markdown/HTML/TXT olarak kaydetme ve dönüştürme, sekmeler üst çubukta, kalem gibi silgi, deri defter kapları, Türkçe/İngilizce | ✅ |
| 0.9.0 | “Kaydet ve çık” asıl dosyaya yazıp çıkıyor (salt okunur dosyada “Farklı kaydet ve çık”), Android'de yazma kipi yedekleri; Markdown'da sürekli geri gelen “Hangisi kalsın?” çubuğu kalktı, izin verilince hemen kaydediliyor; Markdown için “Not al · İmzala”; parolayı kaldırma; imza fotoğrafında arka planı kaldırma; sesle yazma ve sesli notu yazıya çevirme; daha hızlı ve daha doğru OCR; kalıcı depolama isteği ve “yer kalmadı” uyarısı | ✅ |
| 0.13.1 | Paylaşım bağlantısı oluşturmadan önce sunucunun sürümüne bakılır: eski sunucuda boşuna grup kurulmaz, ne yapılacağı söylenir | ✅ |
| 0.13.0 | Yeni defter; yan yana iki belge (ikisi de düzenlenebilir); kitaplıkta arama (taranmış sayfalar ve el yazısı isteğe bağlı); şifreli paylaşım bağlantısı (1/7/30 gün); LaTeX projelerinin eşitlenmesi; Android'de ders kaydı ekran kapalıyken sürer; el yazısı tanıma iyileşti; arayüz yazı tipleri gömülü (Google'a istek yok); mobil paket küçüldü (LaTeX kodu ve gereksiz OCR çekirdeği çıkarıldı) | ✅ |
| 0.12.0 | LaTeX web sitesinde (GitHub Pages; uygulama siteye yönlendirir); ders kaydında “Yazıyı takip et”; Android'de yazı tanıma düzeltmesi (dil verisi bulunamıyordu); web sitesi ve APK iş akışı düzeltmeleri | ✅ |
| 0.11.0 | Cihazları eşitle: hesapsız, kodla (QR ile de) eşleşen cihazlar arasında uçtan uca şifreli eşitleme (Cloudflare Workers ara deposu, `sunucu/esitleme`); kitaplığı yedekle / geri yükle (.turayedek) | ✅ |
| 0.10.0 | Ders kaydı (ses + kalem eşlemesi, yazıya dokununca o ana gitme); Word'ü düzenlenebilir not, PowerPoint'i not alınabilir PDF, Excel/CSV'yi formül hesaplayan tablo olarak açma; Excel/CSV/PDF olarak kaydetme | ✅ |
| 0.8.7 | Kalemde yarım daire ve "uca bağlı çubuk" hatası giderildi, bölgeyi resim olarak kopyala ve başka sayfaya/belgeye yapıştır, işaretleme araçlarında renk çubuğu, daha ince altını/üstünü çizme ve zikzak | ✅ |
| 0.8.6 | Asıl dosyaya yalnızca çıkarken yazma (sürüm sorusu yok), kalem titremesi süzgeci, kayan iz düzeltmesi, kalem çubuğunda geri al/yinele, yorumlar paneli kaldırıldı, sayfa ekleme sayısı kolay girilir (−/+ ve 2·5·10), Görüntüle'de el yazısına dokununca menü çıkmaz | ✅ |
| 0.8.5 | Not kartı (sesli not, bağlantı/video, not; PDF'in içinde), geri al/yinele sağ üstte, sayfa araçları Sayfa ayarları menüsünde, kalem açıkken dokunarak seçme yok (yalnızca kement), daha az gecikmeli kalem, takılmayan silgi, yazarken ertelenen otomatik kayıt | ✅ |
| 0.8.4 | Asistan: servis yoğunken (503) otomatik yeniden deneme, Gemini'de yedek modele geçiş, “Tekrar dene” düğmesi; satır sonu ayarı (.gitattributes) | ✅ |
| 0.8.3 | Tek ince üst çubuk (Tura Belge ve görüntüleyici çubukları birleşik), PDF araçları Not al sekmesinde simge olarak, Görsel/Vektör/Sıkıştır belge menüsünde, kement ile kopyala-kes-yapıştır, kalem çubuğu sürüklenebilir | ✅ |
| 0.8.2 | Tablet düzeltmeleri: üst çubukta kayıt durumu yalnızca nokta, Sayfalar + PDF araçları tek sekmede simge olarak, İndir/Farklı kaydet belge menüsünde, sürüklenebilir kalem düğmesi, “Kamerayla çek” kamerayı açar, bağlı dosyalar daha hızlı açılır, uygulama simgesi Tura logosu, kredi hatalarında açık mesaj, LaTeX “Yakında” | ✅ |
| 0.8.1 | Asistan bağlantıları: Gemini, Groq, OpenRouter, ChatGPT, Claude API, DeepSeek (kullanıcının anahtarıyla), claude.ai içinde kurulumsuz Claude, ekip sunucusu ön ayarı | ✅ |
| 0.8 | Tura Asistan: seçili metne ve klasördeki notlara dayalı soru-cevap, kaynak numaraları, notlarda eksik kalanı açıklama, formüller (KaTeX), çeviri; ücretsiz yerel modeller (Ollama, LM Studio, Open WebUI, AnythingLLM, Jan) | ✅ |
| 0.9 | Asistan: anlamca arama (yerel gömme modeli), formül/şekil alanını görsel olarak sorma, el yazısı notları okuma; PDF → Word’de tablo ve görseller; LaTeX ile oluşturma | sırada |
| sonra | İsteğe bağlı Stirling-PDF sunucusu, nitelikli e-imza, internetsiz tarayıcı içi model | |

## Lisans

Tura Belge, **GNU Affero Genel Kamu Lisansı sürüm 3 veya sonrası (AGPL-3.0-or-later)** ile lisanslanmıştır; tam metin [LICENSE](LICENSE) dosyasındadır.

Kısaca: kodu kullanabilir, değiştirebilir ve dağıtabilirsiniz; ancak değiştirilmiş bir sürümü dağıtır **ya da internette hizmet olarak sunarsanız**, kaynak kodunu da aynı lisansla kullanıcılara açmanız gerekir. Uygulamayı yayınlarken `src/config.ts` içindeki `SOURCE_URL` değerine deponun adresini yazın; alt bilgide kaynak kod bağlantısı görünür.

Kullanılan açık kaynak bileşenler ve lisansları: [THIRD-PARTY.md](THIRD-PARTY.md).

Tura ve NAHLE adları ile logoları ekibe aittir; lisans, kodu kapsar, marka kullanım hakkı vermez.
