// TURA Anahtar Bulut — bütün yapay zekâ anahtarlarını tutan, işi uygun
// sağlayıcıya dağıtan ve TURA uygulamalarına tek bir anahtar veren geçit.
// Cloudflare Workers + Durable Object (SQLite). Nahle · 2026

import { ilet, yapilandirma, kasaStub } from "./yonlendirici.js";
import { json, hata, ipAdresi, SURUM } from "./ortak.js";
import { imzala, imzaDogrula, ozet } from "./guvenlik.js";
import { yonetim } from "./yonetim.js";
import { sohbetIsle } from "./sohbet.js";
import { guncellemeKontrol } from "./guncelleme.js";

export { Kasa } from "./kasa.js";

export default {
  async fetch(istek, env, ctx) {
    const url = new URL(istek.url);
    const yol = url.pathname;
    try {
      if (yol.startsWith("/v1/")) return await v1(istek, env, ctx, url);
      if (yol.startsWith("/yonetim/")) return await yonetim(istek, env, ctx, url);
      return env.ASSETS.fetch(istek);
    } catch (e) {
      console.error(e);
      return hata(500, "tura_sunucu", e?.message || "Sunucu hatası");
    }
  },
  // Her gün: yeni model / kaldırılan model / yol uyarısı kontrolü
  async scheduled(olay, env, ctx) {
    ctx.waitUntil(guncellemeKontrol(env).catch((e) => console.error("güncelleme:", e)));
  },
};

// ——— CORS ———

function corsEkle(yanit, koken) {
  if (!koken) return yanit;
  const h = new Headers(yanit.headers);
  h.set("Access-Control-Allow-Origin", koken);
  h.append("Vary", "Origin");
  h.set("Access-Control-Expose-Headers", "X-Tura-Saglayici, X-Tura-Model, X-Tura-Yol, X-Tura-Deneme, X-Tura-Kalan, X-Tura-Hazirlandi");
  return new Response(yanit.body, { status: yanit.status, statusText: yanit.statusText, headers: h });
}

function kokenIzinli(cfg, koken) {
  if (!koken) return true;
  return cfg.uygulamalar.some((u) => u.acik && (u.kokenler.includes(koken) || u.kokenler.includes("*")));
}

// ——— /v1: uygulamaların kullandığı OpenAI uyumlu uçlar ———

async function v1(istek, env, ctx, url) {
  const yol = url.pathname;
  const koken = istek.headers.get("Origin");

  if (yol === "/v1/tura/saglik")
    return json({ ad: "TURA Anahtar Bulut", surum: SURUM, hazir: true }, 200, { "Access-Control-Allow-Origin": "*" });

  const cfg = await yapilandirma(env);
  const izinli = kokenIzinli(cfg, koken);

  if (istek.method === "OPTIONS") {
    if (!izinli) return new Response("Köken izinli değil", { status: 403 });
    return new Response(null, { status: 204, headers: {
      "Access-Control-Allow-Origin": koken || "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": istek.headers.get("Access-Control-Request-Headers") || "authorization, content-type",
      "Access-Control-Max-Age": "600", Vary: "Origin" } });
  }
  if (!izinli) return hata(403, "tura_koken", "Bu köken izinli değil: " + koken);

  const yanit = await v1Ic(istek, env, ctx, url, cfg, koken);
  return corsEkle(yanit, koken);
}

async function v1Ic(istek, env, ctx, url, cfg, koken) {
  const yol = url.pathname;
  const jeton = (istek.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();

  // Gömülü uygulama anahtarıyla cihaz jetonu al
  if (yol === "/v1/tura/cihaz" && istek.method === "POST") {
    const oz = await ozet(jeton);
    const u = cfg.uygulamalar.find((x) => x.ozet === oz && x.tur === "gomulu");
    if (!u || !u.acik) return hata(401, "tura_uygulama", "Uygulama anahtarı geçersiz.");
    if (koken && u.kokenler.length && !u.kokenler.includes(koken) && !u.kokenler.includes("*")) return hata(403, "tura_koken", "Bu köken izinli değil.");
    const g = await istek.json().catch(() => ({}));
    const cihaz = String(g.cihaz || "");
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(cihaz)) return hata(400, "tura_cihaz", "Cihaz kimliği 16–64 karakter (harf, rakam, - _) olmalı.");
    const r = await kasaStub(env).cihazKaydi({ uygulamaId: u.id, ip: ipAdresi(istek) });
    if (!r.izin) return hata(429, "tura_kayit", r.neden);
    const cj = await imzala(env.KASA_ANAHTARI, "tc1", { u: u.id, c: cihaz, n: r.nesil, t: Date.now() });
    return json({ jeton: cj, gunlukHak: r.cihazGunluk || null });
  }

  // Kimlik: cihaz jetonu (gömülü uygulamalar) ya da sunucu anahtarı
  let uygulama = null, cihaz = null;
  if (jeton.startsWith("tc1.")) {
    const p = await imzaDogrula(env.KASA_ANAHTARI, "tc1", jeton);
    const u = p && cfg.uygulamalar.find((x) => x.id === p.u);
    if (!u || u.nesil !== p.n) return hata(401, "tura_cihaz", "Cihaz jetonu geçersiz ya da eskimiş; yeniden kayıt gerekli.");
    uygulama = u; cihaz = p.c;
  } else if (jeton.startsWith("tura_us_")) {
    const oz = await ozet(jeton);
    uygulama = cfg.uygulamalar.find((x) => x.ozet === oz && x.tur === "sunucu");
    if (!uygulama) return hata(401, "tura_jeton", "Sunucu anahtarı geçersiz.");
  } else if (jeton.startsWith("tura_ua_")) {
    return hata(401, "tura_cihaz", "Gömülü uygulama anahtarı doğrudan kullanılmaz: önce /v1/tura/cihaz ile cihaz jetonu alın (tura-yz.js bunu kendisi yapar).");
  } else {
    return hata(401, "tura_jeton", "Anahtar yok ya da geçersiz.");
  }
  if (koken && uygulama.kokenler.length && !uygulama.kokenler.includes(koken) && !uygulama.kokenler.includes("*"))
    return hata(403, "tura_koken", "Bu anahtar bu kökenden kullanılamaz: " + koken);

  if (yol === "/v1/models" && istek.method === "GET") {
    const l = cfg.yollar.map((y) => ({ id: "tura/" + y.ad, object: "model", owned_by: "tura", tura_tur: y.tur, tura_aciklama: y.aciklama }));
    l.unshift({ id: "tura/otomatik", object: "model", owned_by: "tura", tura_tur: "sohbet", tura_aciklama: "İşe bakıp en ucuz yeterli yolu seçer." });
    return json({ object: "list", data: l });
  }

  const uclar = {
    "/v1/chat/completions": ["sohbet", "/chat/completions"],
    "/v1/embeddings": ["gomme", "/embeddings"],
    "/v1/audio/transcriptions": ["ses", "/audio/transcriptions"],
    "/v1/audio/translations": ["ses", "/audio/translations"],
  };
  const uc = uclar[yol];
  if (!uc || istek.method !== "POST") return hata(404, "tura_yok", "Böyle bir uç yok: " + istek.method + " " + yol);
  const [tur, saglayiciUcu] = uc;

  // Kota (cihaz başına günlük, dakikalık; uygulama başına günlük)
  const kota = await kasaStub(env).kotaAl({ uygulamaId: uygulama.id, cihaz });
  if (!kota.izin) return hata(kota.kod || 429, kota.tip, kota.neden);

  let istenen = "", akis = false, yap, govdeJson = null;
  const bas = Date.now();
  if (tur === "sohbet") {
    govdeJson = await istek.json().catch(() => null);
    if (!govdeJson || typeof govdeJson !== "object" || !Array.isArray(govdeJson.messages)) return hata(400, "tura_govde", "Geçersiz istek: 'messages' dizisi gerekli.");
    istenen = String(govdeJson.model || "");
    akis = !!govdeJson.stream;
    const r = await sohbetIsle({ env, ctx, cfg, govde: govdeJson, uygulama });
    return sonlandir({ env, ctx, r, uygulama, cihaz, tur, istenen, akis, bas, kota });
  }
  if (tur === "ses") {
    const form = await istek.formData().catch(() => null);
    if (!form || !form.get("file")) return hata(400, "tura_govde", "multipart/form-data ve 'file' alanı bekleniyor.");
    istenen = String(form.get("model") || "");
    yap = (model) => {
      const f = new FormData();
      for (const [k, v] of form.entries()) if (k !== "model") f.append(k, v);
      f.append("model", model);
      return { govde: f, icerikTuru: null };
    };
  } else {
    govdeJson = await istek.json().catch(() => null);
    if (!govdeJson || typeof govdeJson !== "object") return hata(400, "tura_govde", "Geçersiz JSON.");
    istenen = String(govdeJson.model || "");
    akis = !!govdeJson.stream;
    for (const k of Object.keys(govdeJson)) if (k.startsWith("tura_")) delete govdeJson[k];
    yap = (model) => ({ govde: JSON.stringify({ ...govdeJson, model }), icerikTuru: "application/json" });
  }

  const r = await ilet({ env, ctx, cfg, tur, uc: saglayiciUcu, istenen, govdeJson, yap, uygulama });
  return sonlandir({ env, ctx, r, uygulama, cihaz, tur, istenen, akis, bas, kota });
}

function sonlandir({ env, ctx, r, uygulama, cihaz, tur, istenen, akis, bas, kota }) {
  const { yanit, sonuc, sonHata, hazirlik } = r;
  const kayit = { zaman: bas, uygulama: uygulama.ad, cihaz: cihaz ? cihaz.slice(0, 6) : "", uc: tur, istenen, yol: sonuc.yol, neden: sonuc.neden,
    saglayici: sonuc.saglayici, model: sonuc.model, kod: yanit ? sonuc.kod : sonHata?.kod && ![401, 403, 429].includes(sonHata.kod) ? sonHata.kod : 503,
    sureMs: Date.now() - bas, akis, denemeler: [...(hazirlik?.denemeler || []).map((d) => ({ ...d, sonuc: "istem hazırlama: " + d.sonuc })), ...sonuc.denemeler],
    hazirlandi: !!hazirlik };
  ctx.waitUntil(kasaStub(env).bildir([{ tur: "kayit", kayit }]).catch(() => {}));

  if (yanit) {
    if (kota.kalan != null) { const h = new Headers(yanit.headers); h.set("X-Tura-Kalan", String(kota.kalan)); return new Response(yanit.body, { status: yanit.status, headers: h }); }
    return yanit;
  }
  if (sonHata && ![401, 403, 429].includes(sonHata.kod))
    return new Response(sonHata.metin, { status: sonHata.kod, headers: { "Content-Type": "application/json", "X-Tura-Deneme": String(sonuc.denemeler.length) } });
  return hata(503, "tura_saglayici_yok", sonuc.denemeler.length
    ? `Şu an hiçbir yapay zekâ sağlayıcısı yanıt veremedi (yol: ${sonuc.yol}). Biraz sonra yeniden deneyin.`
    : `Bu iş için kullanılabilir sağlayıcı yok (yol: ${sonuc.yol}). Panelden anahtar ekleyin.`, sonuc.denemeler.map((d) => ({ saglayici: d.saglayici, sonuc: d.sonuc })));
}

