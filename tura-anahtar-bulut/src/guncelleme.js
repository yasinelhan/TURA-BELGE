// Model güncellemeleri: her gün (cron) ve panelden "Şimdi kontrol et" ile.
// 1) OpenRouter'ın herkese açık kataloğu: piyasaya çıkan hemen her model burada görünür.
// 2) Anahtarı olan her sağlayıcının kendi model listesi: yeni gelen / kaldırılan modeller.
// 3) Yollarda artık bulunmayan model var mı?
// Bulunanlar panelde bildirim olur; ayarlanmışsa telefona (ntfy) / Discord / Slack'e gönderilir.

import { kasaStub, yapilandirma, onbellegiBosalt, hataOzeti } from "./yonlendirici.js";

export async function modelListesiGetir(s, anahtar) {
  const h = new Headers({ "User-Agent": "TURA-Anahtar-Bulut", Accept: "application/json" });
  if (anahtar) { h.set("Authorization", "Bearer " + anahtar); if (s.anahtarBasligi) h.set(s.anahtarBasligi, anahtar); }
  for (const [k, v] of Object.entries(s.basliklar || {})) h.set(k, v);
  const y = await fetch(s.modellerAdresi || s.adres.replace(/\/+$/, "") + "/models", { headers: h, signal: AbortSignal.timeout(12000) });
  const t = await y.text();
  if (!y.ok) { const e = new Error(y.status + " " + hataOzeti(t)); e.kod = y.status; throw e; }
  const j = JSON.parse(t);
  const l = Array.isArray(j) ? j : j.data || j.models || [];
  return [...new Set(l.map((d) => String(d.id ?? d.name ?? d).replace(/^models\//, "")).filter(Boolean))].sort();
}

/** /models'i olmayan sağlayıcılar için: küçük bir sohbet isteğiyle anahtarı dener. */
export async function kucukDeneme(s, anahtar, model) {
  const h = new Headers({ "Content-Type": "application/json", Authorization: "Bearer " + anahtar });
  if (s.anahtarBasligi) h.set(s.anahtarBasligi, anahtar);
  for (const [k, v] of Object.entries(s.basliklar || {})) h.set(k, v);
  const y = await fetch(s.adres.replace(/\/+$/, "") + "/chat/completions", { method: "POST", headers: h, signal: AbortSignal.timeout(20000),
    body: JSON.stringify({ model, messages: [{ role: "user", content: "Merhaba" }], max_tokens: 5 }) });
  if (!y.ok) { const e = new Error(y.status + " " + hataOzeti(await y.text())); e.kod = y.status; throw e; }
}

function fiyat(p) {
  const n = Number(p);
  return Number.isFinite(n) ? Math.round(n * 1e6 * 100) / 100 : null; // $ / milyon token
}

async function openrouterKatalogu(env) {
  const y = await fetch(env.KATALOG_ADRESI || "https://openrouter.ai/api/v1/models", { headers: { "User-Agent": "TURA-Anahtar-Bulut" }, signal: AbortSignal.timeout(20000) });
  if (!y.ok) throw new Error("OpenRouter kataloğu alınamadı (" + y.status + ")");
  const { data } = await y.json();
  return (data || []).map((m) => {
    const giris = m.architecture?.input_modalities || [];
    const girdi = fiyat(m.pricing?.prompt), cikti = fiyat(m.pricing?.completion);
    return { id: m.id, ad: m.name || m.id, sirket: String(m.id).split("/")[0], baglam: m.context_length || null,
      ucretsiz: String(m.id).endsWith(":free") || (girdi === 0 && cikti === 0), girdi, cikti,
      gorsel: giris.includes("image"), ses: giris.includes("audio"), olusturma: m.created ? m.created * 1000 : null,
      aciklama: String(m.description || "").slice(0, 300) };
  });
}

export async function bildirimGonder(adres, baslik, metin) {
  if (!adres) return;
  let istek;
  if (adres.includes("discord.com/api/webhooks")) istek = { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: `**${baslik}**\n${metin}`.slice(0, 1900) }) };
  else if (adres.includes("hooks.slack.com")) istek = { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: `*${baslik}*\n${metin}` }) };
  else { // ntfy.sh: başlık RFC 2047 ile (Türkçe harfler için)
    const b = new TextEncoder().encode(baslik);
    const baslikB64 = btoa(String.fromCharCode(...b));
    istek = { headers: { Title: `=?UTF-8?B?${baslikB64}?=`, Tags: "robot", "Content-Type": "text/plain; charset=utf-8" }, body: metin };
  }
  await fetch(adres, { method: "POST", ...istek, signal: AbortSignal.timeout(10000) }).catch(() => {});
}

const satir = (m) => `• ${m.ad} (${m.sirket})${m.ucretsiz ? " — ÜCRETSİZ" : m.girdi != null ? ` — $${m.girdi}/$${m.cikti} (1M)` : ""}${m.gorsel ? " · görsel" : ""}`;

export async function guncellemeKontrol(env) {
  const k = kasaStub(env);
  const ozet = { katalog: null, saglayicilar: [], uyarilar: [], bildirimler: 0, hatalar: [] };
  const bildirimler = [];

  // 1) Katalog
  try {
    const liste = await openrouterKatalogu(env);
    const r = await k.katalogGuncelle(liste);
    ozet.katalog = { toplam: r.toplam, yeni: r.yeni.length, ilk: r.ilk };
    if (r.yeni.length) {
      const ucretsiz = r.yeni.filter((m) => m.ucretsiz).length;
      bildirimler.push({ tur: "yeni-model", baslik: `${r.yeni.length} yeni model çıktı${ucretsiz ? ` (${ucretsiz} ücretsiz)` : ""}`,
        metin: r.yeni.slice(0, 40).map(satir).join("\n") + (r.yeni.length > 40 ? `\n… ve ${r.yeni.length - 40} tane daha` : "") +
          "\n\nHepsi OpenRouter anahtarıyla hemen kullanılabilir; panelde Modeller › Yola ekle." });
    }
    for (const sirket of r.yeniSirketler)
      bildirimler.push({ tur: "yeni-sirket", baslik: `Yeni yapay zekâ şirketi: ${sirket}`,
        metin: r.yeni.filter((m) => m.sirket === sirket).map(satir).join("\n") + "\n\nDoğrudan API anahtarı almak isteyebilirsiniz." });
  } catch (e) { ozet.hatalar.push("katalog: " + e.message); }

  // 2) Bağlı sağlayıcıların kendi listeleri
  const cfg = await yapilandirma(env, true);
  for (const s of cfg.saglayicilar) {
    if (!s.acik || s.ucret === "yerel" || (!s.anahtarlar.length && !s.anahtarGerekmez)) continue;
    try {
      let l = null, sonHata = null;
      for (const a of s.anahtarlar.length ? s.anahtarlar : [{ deger: "" }]) { // çalışan ilk anahtarla
        try { l = await modelListesiGetir(s, a.deger); break; } catch (e) { sonHata = e; }
      }
      if (!l) throw sonHata;
      const fark = await k.modelleriKaydet(s.id, l);
      ozet.saglayicilar.push({ id: s.id, model: l.length, yeni: fark.yeni.length, kaldirilan: fark.kaldirilan.length });
      if (fark.yeni.length) bildirimler.push({ tur: "saglayici-yeni", baslik: `${s.ad}: ${fark.yeni.length} yeni model`, metin: fark.yeni.map((m) => "• " + m).join("\n") });
      if (fark.kaldirilan.length) bildirimler.push({ tur: "saglayici-kaldirilan", baslik: `${s.ad}: ${fark.kaldirilan.length} model kaldırıldı`, metin: fark.kaldirilan.map((m) => "• " + m).join("\n") });
    } catch (e) { ozet.hatalar.push(s.id + ": " + e.message); }
  }

  // 3) Yollarda kaldırılmış model
  ozet.uyarilar = await k.yolUyarilari();
  if (ozet.uyarilar.length)
    bildirimler.push({ tur: "yol-uyari", baslik: `Yollarda artık bulunmayan ${ozet.uyarilar.length} model var`,
      metin: ozet.uyarilar.map((u) => `• tura/${u.yol} → ${u.saglayici}:${u.model}`).join("\n") + "\n\nBu adımlar atlanıyor; Yollar sayfasından güncelleyin." });

  for (const b of bildirimler) await k.bildirimEkle(b);
  ozet.bildirimler = bildirimler.length;
  if (bildirimler.length && cfg.ayarlar.bildirimAdresi)
    await bildirimGonder(cfg.ayarlar.bildirimAdresi, "TURA Anahtar: " + bildirimler.map((b) => b.baslik).join(" · ").slice(0, 120),
      bildirimler.map((b) => b.baslik + "\n" + b.metin).join("\n\n").slice(0, 3500));
  await k.kontrolZamani(Date.now());
  onbellegiBosalt();
  return ozet;
}
