// Kasa: tek bir Durable Object. Sağlayıcılar (anahtarlar şifreli), yollar,
// uygulamalar, ayarlar, kota sayaçları, anahtar beklemeleri ve kayıtlar burada.
// Worker'lar yapılandırmayı buradan alıp birkaç saniye önbellekte tutar;
// istekleri sağlayıcılara kendileri iletir (Kasa yalnızca hızlı işleri yapar).

import { DurableObject } from "cloudflare:workers";
import { HAZIR_SAGLAYICILAR, varsayilanYollar } from "./saglayicilar.js";
import { sifrele, coz, maskele, yeniJeton, yeniKimlik, ozet } from "./guvenlik.js";

const VARSAYILAN_AYARLAR = {
  varsayilanSohbet: "otomatik", varsayilanSes: "ses", varsayilanGomme: "gomme",
  ilkYanitSn: 60, ipCihazGunluk: 20, cihazDakika: 30,
  istemHazirla: true, hazirlayiciYol: "genel", bildirimAdresi: "", sonKontrol: 0,
};

// Türkiye saatine göre gün (sayaçlar gece yarısı sıfırlanır)
export const bugun = (t = Date.now()) => new Date(t + 3 * 3600e3).toISOString().slice(0, 10);

export class Kasa extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    ctx.blockConcurrencyWhile(async () => {
      this.sql.exec(`CREATE TABLE IF NOT EXISTS sayac(k TEXT PRIMARY KEY, n INTEGER NOT NULL, bitis INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS iptal(cihaz TEXT PRIMARY KEY, zaman INTEGER);
        CREATE TABLE IF NOT EXISTS cihaz(cihaz TEXT PRIMARY KEY, uygulama TEXT, ilk INTEGER, son INTEGER, istek INTEGER);
        CREATE TABLE IF NOT EXISTS kayit(id INTEGER PRIMARY KEY AUTOINCREMENT, zaman INTEGER, veri TEXT);
        CREATE TABLE IF NOT EXISTS istatistik(gun TEXT, uygulama TEXT, saglayici TEXT, istek INTEGER, basarili INTEGER, yedege INTEGER,
          PRIMARY KEY(gun, uygulama, saglayici));
        CREATE TABLE IF NOT EXISTS katalog(id TEXT PRIMARY KEY, veri TEXT, ilk INTEGER, son INTEGER);
        CREATE TABLE IF NOT EXISTS bildirim(id INTEGER PRIMARY KEY AUTOINCREMENT, zaman INTEGER, tur TEXT, baslik TEXT, metin TEXT, okundu INTEGER DEFAULT 0);`);
      this.v = (await ctx.storage.get("kasa")) || { saglayicilar: [], yollar: varsayilanYollar(), uygulamalar: [], ayarlar: {} };
      this.v.ayarlar = { ...VARSAYILAN_AYARLAR, ...this.v.ayarlar };
      this.hazirlariEkle();
      this.durum = (await ctx.storage.get("durum")) || { anahtar: {}, saglayici: {} };
      this.surum = ((await ctx.storage.get("surum")) || 0) + 1;
      if (!(await ctx.storage.getAlarm())) await ctx.storage.setAlarm(Date.now() + 3600e3);
    });
  }

  hazirlariEkle() {
    for (const h of HAZIR_SAGLAYICILAR) {
      const s = this.v.saglayicilar.find((x) => x.id === h.id);
      const sabit = { ad: h.ad, ucret: h.ucret, anahtarSayfasi: h.anahtarSayfasi, not: h.not, basliklar: h.basliklar, anahtarBasligi: h.anahtarBasligi,
        modellerAdresi: h.modellerAdresi, denemeModeli: h.denemeModeli, anahtarGerekmez: !!h.anahtarGerekmez };
      if (s) Object.assign(s, sabit);
      else { const { varsayilanKapali, ...geri } = h; this.v.saglayicilar.push({ ...geri, ...sabit, acik: !varsayilanKapali, ozel: false, anahtarlar: [], modeller: [] }); }
    }
  }

  async kaydet() {
    this.surum++;
    await this.ctx.storage.put({ kasa: this.v, surum: this.surum });
  }

  async alarm() {
    const simdi = Date.now();
    this.sql.exec("DELETE FROM sayac WHERE bitis < ?", simdi);
    this.sql.exec("DELETE FROM kayit WHERE id <= (SELECT MAX(id) FROM kayit) - 2000");
    this.sql.exec("DELETE FROM istatistik WHERE gun < ?", bugun(simdi - 60 * 86400e3));
    this.sql.exec("DELETE FROM cihaz WHERE son < ?", simdi - 120 * 86400e3);
    this.sql.exec("DELETE FROM bildirim WHERE zaman < ? AND okundu = 1", simdi - 90 * 86400e3);
    for (const t of ["anahtar", "saglayici"])
      for (const [k, d] of Object.entries(this.durum[t])) if ((d.bekle || 0) < simdi && !d.basarili && !d.hatali) delete this.durum[t][k];
    await this.ctx.storage.put("durum", this.durum);
    await this.ctx.storage.setAlarm(simdi + 3600e3);
  }

  artir(k, omurMs) {
    return this.sql.exec("INSERT INTO sayac(k,n,bitis) VALUES(?,1,?) ON CONFLICT(k) DO UPDATE SET n=n+1 RETURNING n", k, Date.now() + omurMs).one().n;
  }

  // ——— Worker'ın hızlı yolu ———

  /** Worker önbelleği için: çözülmüş anahtarlarla tam yapılandırma (yalnızca iç kullanım). */
  async yapilandirma() {
    const saglayicilar = [];
    for (const s of this.v.saglayicilar) {
      const anahtarlar = [];
      for (const a of s.anahtarlar) {
        if (!a.acik) continue;
        try { anahtarlar.push({ id: a.id, etiket: a.etiket, deger: await coz(this.env.KASA_ANAHTARI, a.sifreli) }); } catch {}
      }
      saglayicilar.push({ ...s, anahtarlar, modeller: s.modeller || [] });
    }
    return { surum: this.surum, saglayicilar, yollar: this.v.yollar, ayarlar: this.v.ayarlar, durum: this.durum,
      uygulamalar: this.v.uygulamalar.map(({ id, ad, tur, ozet, nesil, kokenler, acik, ucretliIzin }) => ({ id, ad, tur, ozet, nesil, kokenler, acik, ucretliIzin })) };
  }

  /** Her yapay zekâ isteğinden önce: kota ve iptal denetimi, sayaçlar. */
  kotaAl({ uygulamaId, cihaz }) {
    const u = this.v.uygulamalar.find((x) => x.id === uygulamaId);
    if (!u || !u.acik) return { izin: false, kod: 401, tip: "tura_uygulama", neden: "Uygulama kapalı ya da silinmiş." };
    const gun = bugun(), gunMs = 2 * 86400e3;
    if (cihaz && this.sql.exec("SELECT 1 FROM iptal WHERE cihaz=?", cihaz).toArray().length)
      return { izin: false, kod: 403, tip: "tura_cihaz_iptal", neden: "Bu cihazın erişimi kapatıldı." };
    const nU = this.artir(`g:${gun}:u:${u.id}`, gunMs);
    if (u.toplamGunluk > 0 && nU > u.toplamGunluk)
      return { izin: false, kod: 429, tip: "tura_kota", neden: "Uygulamanın bugünkü yapay zekâ hakkı doldu. Yarın yeniden deneyin." };
    if (cihaz) {
      const nC = this.artir(`g:${gun}:c:${cihaz}`, gunMs);
      if (u.cihazGunluk > 0 && nC > u.cihazGunluk)
        return { izin: false, kod: 429, tip: "tura_kota", neden: `Bugünkü yapay zekâ hakkınız (${u.cihazGunluk}) doldu. Yarın yeniden açılır.`, kalan: 0 };
      const nD = this.artir(`m:${Math.floor(Date.now() / 60e3)}:c:${cihaz}`, 120e3);
      if (this.v.ayarlar.cihazDakika > 0 && nD > this.v.ayarlar.cihazDakika)
        return { izin: false, kod: 429, tip: "tura_hiz", neden: "Çok hızlı istek gönderiliyor; bir dakika bekleyin." };
      this.sql.exec(`INSERT INTO cihaz(cihaz,uygulama,ilk,son,istek) VALUES(?,?,?,?,1)
        ON CONFLICT(cihaz) DO UPDATE SET son=excluded.son, istek=istek+1`, cihaz, u.id, Date.now(), Date.now());
      return { izin: true, kalan: u.cihazGunluk > 0 ? u.cihazGunluk - nC : null };
    }
    return { izin: true, kalan: u.toplamGunluk > 0 ? u.toplamGunluk - nU : null };
  }

  /** Gömülü uygulama anahtarıyla yeni cihaz kaydı: IP başına günlük sınır. */
  cihazKaydi({ uygulamaId, ip }) {
    const u = this.v.uygulamalar.find((x) => x.id === uygulamaId);
    if (!u || !u.acik || u.tur !== "gomulu") return { izin: false, neden: "Uygulama anahtarı geçersiz." };
    const n = this.artir(`g:${bugun()}:ip:${ip}`, 2 * 86400e3);
    if (this.v.ayarlar.ipCihazGunluk > 0 && n > this.v.ayarlar.ipCihazGunluk)
      return { izin: false, neden: "Bu ağdan bugün çok fazla yeni cihaz kaydı yapıldı." };
    return { izin: true, nesil: u.nesil, cihazGunluk: u.cihazGunluk };
  }

  girisDene(ip) {
    return this.artir(`giris:${Math.floor(Date.now() / 900e3)}:${ip}`, 1800e3) <= 10;
  }

  /** Worker'lardan gelen olaylar: anahtar beklemeleri, başarılar, kayıtlar. */
  async bildir(olaylar) {
    const simdi = Date.now();
    let durumDegisti = false;
    for (const o of olaylar) {
      if (o.tur === "anahtar" || o.tur === "saglayici") {
        const d = (this.durum[o.tur][o.id] ||= { basarili: 0, hatali: 0 });
        if (o.basarili) { d.basarili++; d.bekle = 0; }
        else { d.hatali++; d.bekle = simdi + (o.sureMs || 0); d.neden = o.neden; d.sonHata = o.neden; d.sonHataZamani = simdi; }
        durumDegisti = true;
      } else if (o.tur === "kayit") {
        const k = o.kayit;
        this.sql.exec("INSERT INTO kayit(zaman, veri) VALUES(?,?)", k.zaman, JSON.stringify(k));
        const ok = k.kod >= 200 && k.kod < 300 ? 1 : 0;
        this.sql.exec(`INSERT INTO istatistik(gun,uygulama,saglayici,istek,basarili,yedege) VALUES(?,?,?,1,?,?)
          ON CONFLICT(gun,uygulama,saglayici) DO UPDATE SET istek=istek+1, basarili=basarili+excluded.basarili, yedege=yedege+excluded.yedege`,
          bugun(k.zaman), k.uygulama || "?", k.saglayici || "-", ok, ok && k.denemeler?.filter((d) => d.kod && !String(d.sonuc).startsWith("istem hazırlama")).length > 1 ? 1 : 0);
      }
    }
    if (durumDegisti) await this.ctx.storage.put("durum", this.durum);
  }

  /** Sağlayıcının model listesini kaydeder; önceki listeye göre yeni ve kaldırılanları döndürür. */
  async modelleriKaydet(id, modeller) {
    const s = this.v.saglayicilar.find((x) => x.id === id);
    if (!s) return { yeni: [], kaldirilan: [] };
    const once = new Set(s.modeller || []), simdi = new Set(modeller);
    const fark = once.size
      ? { yeni: modeller.filter((m) => !once.has(m)), kaldirilan: [...once].filter((m) => !simdi.has(m)) }
      : { yeni: [], kaldirilan: [] };
    s.modeller = modeller; s.modelZamani = Date.now();
    await this.kaydet();
    return fark;
  }

  // ——— model kataloğu (OpenRouter'ın herkese açık listesi) ———

  katalogGuncelle(liste) {
    const simdi = Date.now();
    const ilk = this.sql.exec("SELECT COUNT(*) AS n FROM katalog").one().n === 0;
    const eskiSirketler = new Set(this.sql.exec("SELECT DISTINCT json_extract(veri,'$.sirket') AS s FROM katalog").toArray().map((r) => r.s));
    const yeni = [];
    for (const m of liste) {
      const var_ = this.sql.exec("SELECT ilk FROM katalog WHERE id=?", m.id).toArray()[0];
      this.sql.exec("INSERT INTO katalog(id,veri,ilk,son) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET veri=excluded.veri, son=excluded.son",
        m.id, JSON.stringify(m), var_ ? var_.ilk : ilk ? 0 : simdi, simdi); // ilk yüklemede "yeni" sayılmaz
      if (!var_ && !ilk) yeni.push(m);
    }
    // 3 gündür listede görünmeyenleri sil
    this.sql.exec("DELETE FROM katalog WHERE son < ?", simdi - 3 * 86400e3);
    const yeniSirketler = ilk ? [] : [...new Set(yeni.map((m) => m.sirket))].filter((x) => !eskiSirketler.has(x));
    return { ilk, yeni, yeniSirketler, toplam: liste.length };
  }

  katalog() {
    return this.sql.exec("SELECT veri, ilk FROM katalog").toArray().map((r) => ({ ...JSON.parse(r.veri), ilkGorulme: r.ilk }));
  }

  /** Yollardaki, sağlayıcının güncel listesinde artık bulunmayan modeller. */
  yolUyarilari() {
    const l = [];
    for (const y of this.v.yollar)
      for (const a of y.adimlar) {
        const s = this.v.saglayicilar.find((x) => x.id === a.saglayici);
        if (s && a.model && s.modeller?.length > 5 && !s.modeller.includes(a.model)) l.push({ yol: y.ad, saglayici: s.id, model: a.model });
      }
    return l;
  }

  bildirimEkle(b) {
    this.sql.exec("INSERT INTO bildirim(zaman,tur,baslik,metin) VALUES(?,?,?,?)", Date.now(), b.tur, String(b.baslik).slice(0, 200), String(b.metin || "").slice(0, 8000));
  }
  bildirimler(n = 100) { return this.sql.exec("SELECT * FROM bildirim ORDER BY id DESC LIMIT ?", n).toArray(); }
  bildirimOku(id) {
    if (id === "hepsi") this.sql.exec("UPDATE bildirim SET okundu=1");
    else this.sql.exec("UPDATE bildirim SET okundu=1 WHERE id=?", Number(id));
  }
  async kontrolZamani(t) { this.v.ayarlar.sonKontrol = t; await this.kaydet(); }

  // ——— Yönetim ———

  anahtarDurumu(a) {
    const d = this.durum.anahtar[a.id] || {};
    const kalan = Math.max(0, Math.round(((d.bekle || 0) - Date.now()) / 1000));
    return { id: a.id, etiket: a.etiket, maske: a.maske, acik: a.acik, eklendi: a.eklendi, basarili: d.basarili || 0, hatali: d.hatali || 0,
      sonHata: d.sonHata || "", kalanSn: kalan, durum: !a.acik ? "kapalı" : kalan > 0 ? d.neden : "hazır" };
  }

  saglayiciGorunumu(s) {
    const d = this.durum.saglayici[s.id] || {};
    const { anahtarlar, ...geri } = s;
    return { ...geri, anahtarlar: anahtarlar.map((a) => this.anahtarDurumu(a)), bekleme: (d.bekle || 0) > Date.now() ? d.neden : "" };
  }

  saglayicilar() { return this.v.saglayicilar.map((s) => this.saglayiciGorunumu(s)); }

  bul(id) {
    const s = this.v.saglayicilar.find((x) => x.id === id);
    if (!s) throw new Error("Sağlayıcı bulunamadı.");
    return s;
  }

  async saglayiciEkle({ id, ad, adres }) {
    id = String(id || "").toLowerCase().trim();
    if (!/^[a-z0-9][a-z0-9-]{0,30}$/.test(id) || !ADRES_RE.test(adres || "")) throw new Error("Kısa ad küçük harf/rakam/tire olmalı; adres https:// ile başlamalı.");
    if (this.v.saglayicilar.some((s) => s.id === id)) throw new Error("Bu kısa ad zaten var.");
    this.v.saglayicilar.push({ id, ad: ad || id, adres: adres.replace(/\/+$/, ""), acik: true, ozel: true, ucret: "ozel", not: "", anahtarlar: [], modeller: [] });
    await this.kaydet();
  }

  async saglayiciGuncelle(id, { acik, adres, ad }) {
    const s = this.bul(id);
    if (typeof acik === "boolean") s.acik = acik;
    if (typeof adres === "string" && ADRES_RE.test(adres)) s.adres = adres.replace(/\/+$/, "");
    if (s.ozel && ad) s.ad = String(ad).slice(0, 60);
    await this.kaydet();
  }

  async saglayiciSil(id) {
    const s = this.bul(id);
    if (!s.ozel) throw new Error("Hazır sağlayıcılar silinmez; kapatabilirsiniz.");
    this.v.saglayicilar = this.v.saglayicilar.filter((x) => x.id !== id);
    await this.kaydet();
  }

  async anahtarEkle(id, { deger, etiket }) {
    const s = this.bul(id);
    deger = String(deger || "").trim();
    if (deger.length < 8 || /\s/.test(deger)) throw new Error("Anahtar geçersiz görünüyor.");
    const oz = await ozet(deger);
    if (s.anahtarlar.some((a) => a.ozet === oz)) throw new Error("Bu anahtar zaten ekli.");
    const a = { id: yeniKimlik(), etiket: String(etiket || "Anahtar " + (s.anahtarlar.length + 1)).slice(0, 40), sifreli: await sifrele(this.env.KASA_ANAHTARI, deger),
      ozet: oz, maske: maskele(deger), acik: true, eklendi: Date.now() };
    s.anahtarlar.push(a);
    await this.kaydet();
    return { id: a.id };
  }

  async anahtarGuncelle(id, kid, { acik, etiket }) {
    const a = this.bul(id).anahtarlar.find((x) => x.id === kid);
    if (!a) throw new Error("Anahtar bulunamadı.");
    if (typeof acik === "boolean") a.acik = acik;
    if (etiket) a.etiket = String(etiket).slice(0, 40);
    if (this.durum.anahtar[kid]) this.durum.anahtar[kid].bekle = 0;
    await this.ctx.storage.put("durum", this.durum);
    await this.kaydet();
  }

  async anahtarSil(id, kid) {
    const s = this.bul(id);
    s.anahtarlar = s.anahtarlar.filter((a) => a.id !== kid);
    delete this.durum.anahtar[kid];
    await this.kaydet();
  }

  /** "Dene" başarılı olunca beklemeyi temizle. */
  async beklemeyiTemizle(saglayiciId, anahtarId) {
    if (anahtarId && this.durum.anahtar[anahtarId]) this.durum.anahtar[anahtarId].bekle = 0;
    if (this.durum.saglayici[saglayiciId]) this.durum.saglayici[saglayiciId].bekle = 0;
    await this.ctx.storage.put("durum", this.durum);
    this.surum++;
  }

  yollar() { return this.v.yollar; }

  async yollariKaydet(l) {
    if (!Array.isArray(l)) throw new Error("Geçersiz liste.");
    const gorulen = new Set();
    for (const y of l) {
      y.ad = String(y.ad || "").toLowerCase().trim().replace(/^tura\//, "");
      if (!/^[a-z0-9][a-z0-9-]{0,30}$/.test(y.ad) || gorulen.has(y.ad) || y.ad === "otomatik") throw new Error("Yol adı geçersiz ya da tekrar ediyor: " + y.ad);
      if (!["sohbet", "ses", "gomme"].includes(y.tur)) y.tur = "sohbet";
      y.aciklama = String(y.aciklama || "").slice(0, 200);
      y.adimlar = (y.adimlar || []).filter((a) => a.saglayici).map((a) => ({ saglayici: String(a.saglayici), model: String(a.model || "").trim() }));
      gorulen.add(y.ad);
    }
    this.v.yollar = l;
    await this.kaydet();
  }

  async yollariSifirla() { this.v.yollar = varsayilanYollar(); await this.kaydet(); }

  uygulamalar() {
    const gun = bugun();
    return this.v.uygulamalar.map(({ ozet: _, ...u }) => {
      const r = this.sql.exec("SELECT n FROM sayac WHERE k=?", `g:${gun}:u:${u.id}`).toArray()[0];
      const c = this.sql.exec("SELECT COUNT(*) AS n, MAX(son) AS son FROM cihaz WHERE uygulama=?", u.id).one();
      return { ...u, bugun: r ? r.n : 0, cihazSayisi: c.n, sonKullanim: c.son };
    });
  }

  async uygulamaEkle({ ad, tur, kokenler, cihazGunluk, toplamGunluk, ucretliIzin }) {
    ad = String(ad || "").trim().slice(0, 60);
    if (!ad) throw new Error("Uygulama adı gerekli.");
    tur = tur === "sunucu" ? "sunucu" : "gomulu";
    const anahtar = yeniJeton(tur === "gomulu" ? "tura_ua_" : "tura_us_");
    const u = { id: yeniKimlik(), ad, tur, ozet: await ozet(anahtar), ucu: anahtar.slice(-4), nesil: 1, kokenler: temizKokenler(kokenler), acik: true,
      cihazGunluk: tur === "gomulu" ? sayi(cihazGunluk, 100) : 0, toplamGunluk: sayi(toplamGunluk, 3000), ucretliIzin: !!ucretliIzin, eklendi: Date.now() };
    this.v.uygulamalar.push(u);
    await this.kaydet();
    const { ozet: _, ...gorunum } = u;
    return { uygulama: gorunum, anahtar };
  }

  async uygulamaGuncelle(id, g) {
    const u = this.v.uygulamalar.find((x) => x.id === id);
    if (!u) throw new Error("Uygulama bulunamadı.");
    if (g.ad) u.ad = String(g.ad).slice(0, 60);
    if (Array.isArray(g.kokenler)) u.kokenler = temizKokenler(g.kokenler);
    if (g.cihazGunluk !== undefined && u.tur === "gomulu") u.cihazGunluk = sayi(g.cihazGunluk, u.cihazGunluk);
    if (g.toplamGunluk !== undefined) u.toplamGunluk = sayi(g.toplamGunluk, u.toplamGunluk);
    if (typeof g.ucretliIzin === "boolean") u.ucretliIzin = g.ucretliIzin;
    if (typeof g.acik === "boolean") u.acik = g.acik;
    await this.kaydet();
  }

  async uygulamaSil(id) {
    this.v.uygulamalar = this.v.uygulamalar.filter((x) => x.id !== id);
    this.sql.exec("DELETE FROM cihaz WHERE uygulama=?", id);
    await this.kaydet();
  }

  /** Yeni anahtar: eski anahtar ve (gömülüyse) bütün cihaz jetonları geçersiz olur. */
  async uygulamaYenile(id) {
    const u = this.v.uygulamalar.find((x) => x.id === id);
    if (!u) throw new Error("Uygulama bulunamadı.");
    const anahtar = yeniJeton(u.tur === "gomulu" ? "tura_ua_" : "tura_us_");
    u.ozet = await ozet(anahtar);
    u.ucu = anahtar.slice(-4);
    u.nesil = (u.nesil || 1) + 1;
    await this.kaydet();
    return { anahtar };
  }

  cihazlar(uygulamaId) {
    return this.sql.exec(`SELECT c.cihaz, c.ilk, c.son, c.istek, (SELECT 1 FROM iptal i WHERE i.cihaz=c.cihaz) AS iptal
      FROM cihaz c WHERE uygulama=? ORDER BY son DESC LIMIT 200`, uygulamaId).toArray();
  }

  cihazIptal(cihaz, iptal) {
    if (iptal) this.sql.exec("INSERT OR REPLACE INTO iptal VALUES(?,?)", cihaz, Date.now());
    else this.sql.exec("DELETE FROM iptal WHERE cihaz=?", cihaz);
  }

  kayitlar(n = 300) {
    return this.sql.exec("SELECT veri FROM kayit ORDER BY id DESC LIMIT ?", n).toArray().map((r) => JSON.parse(r.veri));
  }

  kullanim(gunSayisi = 14) {
    const ilk = bugun(Date.now() - (gunSayisi - 1) * 86400e3);
    return this.sql.exec("SELECT * FROM istatistik WHERE gun >= ? ORDER BY gun", ilk).toArray();
  }

  durumOzeti() {
    const gun = bugun();
    const bugunku = this.sql.exec("SELECT COALESCE(SUM(istek),0) AS istek, COALESCE(SUM(basarili),0) AS basarili, COALESCE(SUM(yedege),0) AS yedege FROM istatistik WHERE gun=?", gun).one();
    const cihaz = this.sql.exec("SELECT COUNT(*) AS n FROM cihaz WHERE son > ?", Date.now() - 86400e3).one().n;
    const okunmamis = this.sql.exec("SELECT COUNT(*) AS n FROM bildirim WHERE okundu=0").one().n;
    return { bugun: bugunku, aktifCihaz: cihaz, saglayicilar: this.saglayicilar(), uygulamaSayisi: this.v.uygulamalar.length, son: this.kayitlar(8),
      okunmamis, sonKontrol: this.v.ayarlar.sonKontrol, yolUyarilari: this.yolUyarilari() };
  }

  ayarlar() { return this.v.ayarlar; }

  async ayarlariKaydet(a) {
    const s = this.v.ayarlar;
    for (const k of ["varsayilanSohbet", "varsayilanSes", "varsayilanGomme"]) if (typeof a[k] === "string") s[k] = a[k];
    s.ilkYanitSn = Math.max(10, Math.min(sayi(a.ilkYanitSn, s.ilkYanitSn), 300));
    s.ipCihazGunluk = sayi(a.ipCihazGunluk, s.ipCihazGunluk);
    s.cihazDakika = sayi(a.cihazDakika, s.cihazDakika);
    if (typeof a.istemHazirla === "boolean") s.istemHazirla = a.istemHazirla;
    if (typeof a.hazirlayiciYol === "string") s.hazirlayiciYol = a.hazirlayiciYol;
    if (typeof a.bildirimAdresi === "string") {
      if (a.bildirimAdresi && !/^https:\/\//.test(a.bildirimAdresi)) throw new Error("Bildirim adresi https:// ile başlamalı.");
      s.bildirimAdresi = a.bildirimAdresi.trim();
    }
    await this.kaydet();
  }

  /** Yedek: anahtarlar çözülmüş olarak yöneticiye gider; panel tarayıcıda parolayla şifreler. */
  async disaAktar() {
    const v = structuredClone(this.v);
    for (const s of v.saglayicilar) for (const a of s.anahtarlar) { a.deger = await coz(this.env.KASA_ANAHTARI, a.sifreli); delete a.sifreli; }
    return { tura: "anahtar-bulut", surum: 1, zaman: Date.now(), kasa: v };
  }

  async iceAktar(veri, birlestir) {
    if (veri?.tura !== "anahtar-bulut") throw new Error("Bu bir TURA Anahtar yedeği değil.");
    const gelen = veri.kasa;
    for (const s of gelen.saglayicilar)
      for (const a of s.anahtarlar) { a.sifreli = await sifrele(this.env.KASA_ANAHTARI, a.deger); a.ozet = await ozet(a.deger); delete a.deger; }
    if (!birlestir) { this.v = gelen; this.v.ayarlar = { ...VARSAYILAN_AYARLAR, ...gelen.ayarlar }; this.hazirlariEkle(); }
    else {
      for (const gs of gelen.saglayicilar) {
        const s = this.v.saglayicilar.find((x) => x.id === gs.id);
        if (!s) { this.v.saglayicilar.push(gs); continue; }
        for (const ga of gs.anahtarlar) if (!s.anahtarlar.some((a) => a.ozet === ga.ozet)) s.anahtarlar.push(ga);
      }
      for (const gu of gelen.uygulamalar) if (!this.v.uygulamalar.some((u) => u.ozet === gu.ozet)) this.v.uygulamalar.push(gu);
    }
    await this.kaydet();
  }
}

// https zorunlu; yalnızca yerel geliştirme için http://127.0.0.1 ve localhost
const ADRES_RE = /^(https:\/\/|http:\/\/(127\.0\.0\.1|localhost)[:/])/;

function temizKokenler(l) {
  return [...new Set((Array.isArray(l) ? l : []).map((k) => String(k).trim().replace(/\/+$/, "")).filter(Boolean))].slice(0, 30);
}
function sayi(v, vars) {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : vars;
}
