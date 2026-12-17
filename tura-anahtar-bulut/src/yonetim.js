// Yönetim paneli API'si: parola ile giriş, imzalı oturum jetonu (12 saat).

import { json, hata, ipAdresi, SURUM } from "./ortak.js";
import { kasaStub, yapilandirma, onbellegiBosalt, ilet, hataOzeti } from "./yonlendirici.js";
import { imzala, imzaDogrula, esitMi, ozet } from "./guvenlik.js";
import { UYGULAMA_SABLONLARI } from "./saglayicilar.js";
import { sohbetIsle } from "./sohbet.js";
import { guncellemeKontrol, modelListesiGetir, kucukDeneme, bildirimGonder } from "./guncelleme.js";

const OTURUM_MS = 12 * 3600e3;

export async function yonetim(istek, env, ctx, url) {
  const yol = url.pathname;
  // Panel aynı kökenden çalışır; başka kökenden yönetim isteği kabul edilmez.
  const koken = istek.headers.get("Origin");
  if (koken && koken !== url.origin) return hata(403, "yasak", "Yasak köken.");

  if (yol === "/yonetim/kurulum")
    return json({ surum: SURUM, parolaVar: !!env.YONETICI_PAROLASI, kasaAnahtariVar: (env.KASA_ANAHTARI || "").length >= 16 });

  if (yol === "/yonetim/giris" && istek.method === "POST") {
    if (!env.YONETICI_PAROLASI || (env.KASA_ANAHTARI || "").length < 16)
      return hata(503, "kurulum", "Sunucu kurulmamış: YONETICI_PAROLASI ve KASA_ANAHTARI gizli değişkenleri gerekli.");
    const k = kasaStub(env);
    if (!(await k.girisDene(ipAdresi(istek)))) return hata(429, "cok_deneme", "Çok fazla deneme. 15 dakika sonra yeniden deneyin.");
    const { parola } = await istek.json().catch(() => ({}));
    if (!esitMi(await ozet(String(parola || "")), await ozet(env.YONETICI_PAROLASI))) {
      await new Promise((r) => setTimeout(r, 600));
      return hata(401, "parola", "Parola yanlış.");
    }
    const bitis = Date.now() + OTURUM_MS;
    return json({ jeton: await imzala(env.KASA_ANAHTARI, "ty1", { bitis }), bitis });
  }

  if (!yol.startsWith("/yonetim/api/")) return hata(404, "yok", "Yok.");
  const oturum = await imzaDogrula(env.KASA_ANAHTARI, "ty1", (istek.headers.get("Authorization") || "").replace(/^Bearer\s+/i, ""));
  if (!oturum || oturum.bitis < Date.now()) return hata(401, "oturum", "Oturum süresi doldu; yeniden giriş yapın.");

  const k = kasaStub(env);
  const p = yol.slice("/yonetim/api/".length).split("/").map(decodeURIComponent);
  const m = istek.method;
  const govde = m === "POST" || m === "PUT" ? await istek.json().catch(() => ({})) : null;
  const tamam = () => { onbellegiBosalt(); return json({ tamam: true }); };

  try {
    switch (`${m} ${p[0]}${p[1] !== undefined ? "/:" : ""}${p[2] ? "/" + p[2] : ""}${p[3] !== undefined ? "/:" : ""}`) {
      case "GET durum":
        return json({ surum: SURUM, adres: url.origin + "/v1", ...(await k.durumOzeti()) });
      case "GET saglayicilar":
        return json(await k.saglayicilar());
      case "POST saglayicilar":
        await k.saglayiciEkle(govde); return tamam();
      case "PUT saglayicilar/:":
        await k.saglayiciGuncelle(p[1], govde); return tamam();
      case "DELETE saglayicilar/:":
        await k.saglayiciSil(p[1]); return tamam();
      case "POST saglayicilar/:/anahtar":
        { const r = await k.anahtarEkle(p[1], govde); onbellegiBosalt(); return json({ tamam: true, ...r }); }
      case "PUT saglayicilar/:/anahtar/:":
        await k.anahtarGuncelle(p[1], p[3], govde); return tamam();
      case "DELETE saglayicilar/:/anahtar/:":
        await k.anahtarSil(p[1], p[3]); return tamam();
      case "POST saglayicilar/:/dene":
        return json(await saglayiciDene(env, p[1]));
      case "GET yollar":
        return json(await k.yollar());
      case "PUT yollar":
        await k.yollariKaydet(govde); return tamam();
      case "POST yollar/:":
        if (p[1] === "varsayilan") { await k.yollariSifirla(); return tamam(); }
        break;
      case "POST yollar/:/dene":
        return json(await yolDene(env, ctx, p[1]));
      case "GET uygulamalar":
        return json({ uygulamalar: await k.uygulamalar(), sablonlar: UYGULAMA_SABLONLARI, adres: url.origin + "/v1" });
      case "POST uygulamalar":
        { const r = await k.uygulamaEkle(govde); onbellegiBosalt(); return json({ ...r, adres: url.origin + "/v1" }); }
      case "PUT uygulamalar/:":
        await k.uygulamaGuncelle(p[1], govde); return tamam();
      case "DELETE uygulamalar/:":
        await k.uygulamaSil(p[1]); return tamam();
      case "POST uygulamalar/:/yenile":
        { const r = await k.uygulamaYenile(p[1]); onbellegiBosalt(); return json({ ...r, adres: url.origin + "/v1" }); }
      case "GET uygulamalar/:/cihazlar":
        return json(await k.cihazlar(p[1]));
      case "POST cihaz/:":
        await k.cihazIptal(p[1], !!govde.iptal); return tamam();
      case "GET kayitlar":
        return json(await k.kayitlar(400));
      case "GET kullanim":
        return json(await k.kullanim(14));
      case "GET ayarlar":
        return json(await k.ayarlar());
      case "PUT ayarlar":
        await k.ayarlariKaydet(govde); return tamam();
      case "POST sohbet":
        return await panelSohbet(env, ctx, govde);
      case "GET katalog":
        return json(await k.katalog());
      case "GET bildirimler":
        return json(await k.bildirimler(150));
      case "POST bildirimler/:":
        await k.bildirimOku(p[1]); return json({ tamam: true });
      case "POST kontrol":
        return json(await guncellemeKontrol(env));
      case "POST bildirim-dene":
        { const a = await k.ayarlar(); if (!a.bildirimAdresi) throw new Error("Önce bildirim adresini kaydedin.");
          await bildirimGonder(a.bildirimAdresi, "TURA Anahtar · deneme", "Bildirimler çalışıyor. Yeni bir model çıkınca buraya haber gelecek."); return json({ tamam: true }); }
      case "POST yedek/:":
        if (p[1] === "al") return json(await k.disaAktar());
        if (p[1] === "yukle") { await k.iceAktar(govde.veri, !!govde.birlestir); return tamam(); }
        break;
    }
  } catch (e) {
    return hata(400, "hata", String(e?.message || e).replace(/^Error:\s*/, ""));
  }
  return hata(404, "yok", "Böyle bir yönetim ucu yok.");
}

async function saglayiciDene(env, id) {
  const cfg = await yapilandirma(env, true);
  const s = cfg.saglayicilar.find((x) => x.id === id);
  if (!s) throw new Error("Sağlayıcı yok.");
  const k = kasaStub(env);
  const sonuclar = [];
  let modeller = [];
  const anahtarlar = s.anahtarlar.length ? s.anahtarlar : s.anahtarGerekmez ? [{ id: "", etiket: "anahtarsız", deger: "" }] : [];
  for (const a of anahtarlar) {
    try {
      let l = [];
      try { l = await modelListesiGetir(s, a.deger); }
      catch (e) {
        if (!(e.kod === 404 || e.kod === 405) || !s.denemeModeli) throw e;
        await kucukDeneme(s, a.deger, s.denemeModeli); // model listesi olmayan sağlayıcı
      }
      if (l.length) modeller = l;
      sonuclar.push({ etiket: a.etiket, tamam: true, mesaj: l.length ? l.length + " model" : "anahtar çalışıyor" });
      await k.beklemeyiTemizle(s.id, a.id);
    } catch (e) {
      const m = e?.name === "TimeoutError" ? "zaman aşımı" : String(e?.message || e).slice(0, 140);
      sonuclar.push({ etiket: a.etiket, tamam: false, mesaj: m });
      if (a.id && (e.kod === 401 || e.kod === 403)) await k.bildir([{ tur: "anahtar", id: a.id, sureMs: 6 * 3600e3, neden: "anahtar reddedildi" }]);
    }
  }
  if (modeller.length) await k.modelleriKaydet(s.id, modeller);
  onbellegiBosalt();
  return { sonuclar, modeller };
}

async function panelSohbet(env, ctx, govde) {
  if (!govde || !Array.isArray(govde.messages)) throw new Error("messages gerekli.");
  const cfg = await yapilandirma(env);
  const bas = Date.now();
  const istenen = String(govde.model || "");
  const r = await sohbetIsle({ env, ctx, cfg, govde: { ...govde, tura_ayrinti: true }, uygulama: { id: "panel", ad: "Panel sohbet", ucretliIzin: true } });
  ctx.waitUntil(kasaStub(env).bildir([{ tur: "kayit", kayit: { zaman: bas, uygulama: "Panel sohbet", uc: "sohbet", istenen, yol: r.sonuc.yol, neden: r.sonuc.neden,
    saglayici: r.sonuc.saglayici, model: r.sonuc.model, kod: r.yanit ? r.sonuc.kod : 503, sureMs: Date.now() - bas, akis: !!govde.stream,
    denemeler: [...(r.hazirlik?.denemeler || []).map((d) => ({ ...d, sonuc: "istem hazırlama: " + d.sonuc })), ...r.sonuc.denemeler], hazirlandi: !!r.hazirlik } }]).catch(() => {}));
  if (r.yanit) return r.yanit;
  const mesaj = r.sonHata ? hataOzeti(r.sonHata.metin) : r.sonuc.denemeler.length ? "Hiçbir sağlayıcı yanıt veremedi." : "Bu yolda anahtarı olan sağlayıcı yok.";
  return json({ error: { message: mesaj, type: "tura_saglayici_yok" }, tura: { yol: r.sonuc.yol, neden: r.sonuc.neden, denemeler: r.sonuc.denemeler } }, r.sonHata?.kod || 503);
}

function sessizWav() {
  const n = 16000 * 2, b = new Uint8Array(44 + n), d = new DataView(b.buffer);
  const yaz = (o, s) => [...s].forEach((c, i) => (b[o + i] = c.charCodeAt(0)));
  yaz(0, "RIFF"); d.setUint32(4, 36 + n, true); yaz(8, "WAVEfmt "); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true);
  d.setUint32(24, 16000, true); d.setUint32(28, 32000, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); yaz(36, "data"); d.setUint32(40, n, true);
  return b;
}

async function yolDene(env, ctx, ad) {
  const cfg = await yapilandirma(env, true);
  const y = cfg.yollar.find((x) => x.ad === ad);
  if (!y) throw new Error("Yol yok.");
  let yap, uc = "/chat/completions", govdeJson = null;
  if (y.tur === "sohbet") {
    govdeJson = { messages: [{ role: "user", content: "Merhaba! Türkçe, tek kısa cümleyle kendini tanıt." }] };
    yap = (model) => ({ govde: JSON.stringify({ ...govdeJson, model }), icerikTuru: "application/json" });
  } else if (y.tur === "gomme") {
    uc = "/embeddings";
    yap = (model) => ({ govde: JSON.stringify({ model, input: "TURA Anahtar deneme" }), icerikTuru: "application/json" });
  } else {
    uc = "/audio/transcriptions";
    yap = (model) => {
      const f = new FormData();
      f.append("model", model);
      f.append("file", new File([sessizWav()], "sessizlik.wav", { type: "audio/wav" }));
      return { govde: f, icerikTuru: null };
    };
  }
  const bas = Date.now();
  const { yanit, sonuc } = await ilet({ env, ctx, cfg, tur: y.tur, uc, istenen: "tura/" + ad, govdeJson, yap, uygulama: { ad: "Panel", ucretliIzin: true } });
  let cevap = "";
  if (yanit) {
    try {
      const j = await yanit.json();
      cevap = j.choices?.[0]?.message?.content ?? (j.data?.[0]?.embedding ? j.data[0].embedding.length + " boyutlu vektör geldi" : j.text !== undefined ? `Ses yazıya çevrildi (sessiz deneme): "${j.text}"` : "");
    } catch {}
  }
  ctx.waitUntil(kasaStub(env).bildir([{ tur: "kayit", kayit: { zaman: bas, uygulama: "Panel (deneme)", uc: y.tur, istenen: "tura/" + ad, yol: sonuc.yol,
    saglayici: sonuc.saglayici, model: sonuc.model, kod: yanit ? sonuc.kod : 503, sureMs: Date.now() - bas, denemeler: sonuc.denemeler } }]));
  return { basarili: sonuc.basarili, saglayici: sonuc.saglayici, model: sonuc.model, denemeler: sonuc.denemeler, cevap: String(cevap).slice(0, 400), sureMs: Date.now() - bas };
}
