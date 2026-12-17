// Yönlendirici: isteğin hangi işe gittiğine karar verir (otomatik görev seçimi)
// ve yolun adımlarını sırayla dener. Sınır (429), reddedilen anahtar (401/403),
// sunucu hatası (5xx) ya da yanıtsızlıkta sessizce sıradakine geçer.

const ONBELLEK_MS = 10_000;
let onbellek = null; // { v, zaman }
const yerelBekleme = new Map(); // bu isolate'te hemen geçerli beklemeler: id → bitiş

export function kasaStub(env) {
  return env.KASA.get(env.KASA.idFromName("ana"));
}

export async function yapilandirma(env, taze = false) {
  if (!taze && onbellek && Date.now() - onbellek.zaman < ONBELLEK_MS) return onbellek.v;
  const v = await kasaStub(env).yapilandirma();
  onbellek = { v, zaman: Date.now() };
  return v;
}
export function onbellegiBosalt() { onbellek = null; }

function beklemede(cfg, tur, id) {
  const simdi = Date.now();
  return (yerelBekleme.get(id) || 0) > simdi || (cfg.durum?.[tur]?.[id]?.bekle || 0) > simdi;
}

// ——— otomatik görev seçimi ———

const ZOR = /(kanıtla|ispat|adım adım|türev|integral|denklem|algoritma|kod yaz|kodu|hata ayıkla|debug|analiz et|karşılaştır|derinlemesine|ayrıntılı|gerekçe|strateji|plan(ı|la)|prove|step by step|reason|refactor)/i;

function metinUzunlugu(mesajlar) {
  let n = 0, gorsel = false;
  for (const m of mesajlar || []) {
    if (typeof m.content === "string") n += m.content.length;
    else if (Array.isArray(m.content))
      for (const p of m.content) {
        if (p?.type === "text") n += (p.text || "").length;
        else if (p?.type === "image_url" || p?.type === "input_image" || p?.type === "image") gorsel = true;
      }
  }
  return { n, gorsel };
}

/** Sohbet isteğine bakıp en ucuz yeterli yolu seçer. */
export function gorevSec(govde) {
  const { n, gorsel } = metinUzunlugu(govde.messages);
  if (gorsel) return { yol: "gorsel", neden: "görsel var" };
  if (n > 60_000) return { yol: "uzun", neden: `${Math.round(n / 1000)} bin karakter` };
  const son = [...(govde.messages || [])].reverse().find((m) => m.role === "user");
  const sonMetin = typeof son?.content === "string" ? son.content : (son?.content || []).map((p) => p.text || "").join(" ");
  if (ZOR.test(sonMetin) || govde.reasoning_effort === "high") return { yol: "akilli", neden: "zor iş" };
  const azCikti = (govde.max_tokens ?? govde.max_completion_tokens ?? 9999) <= 300;
  if (!govde.tools && !govde.response_format && (n < 600 || (azCikti && n < 4000))) return { yol: "hizli", neden: "kısa iş" };
  return { yol: "genel", neden: "günlük iş" };
}

/**
 * model alanı: "tura/genel" → o yol; "groq:model" → doğrudan; "tura/otomatik",
 * boş ya da tanınmayan ad → (sohbette) otomatik seçim, diğerlerinde varsayılan yol.
 */
export function yolCoz(cfg, tur, istenen, govde) {
  const ad = String(istenen || "").replace(/^tura\//, "");
  const y = cfg.yollar.find((x) => x.ad === ad && x.tur === tur);
  if (y && ad) return { yolAdi: y.ad, adimlar: y.adimlar };
  const i = String(istenen || "").indexOf(":");
  if (i > 0) {
    const s = cfg.saglayicilar.find((x) => x.id === istenen.slice(0, i));
    if (s) return { yolAdi: "doğrudan", adimlar: [{ saglayici: s.id, model: istenen.slice(i + 1) }] };
  }
  let vars = tur === "ses" ? cfg.ayarlar.varsayilanSes : tur === "gomme" ? cfg.ayarlar.varsayilanGomme : cfg.ayarlar.varsayilanSohbet;
  let neden = "";
  if (tur === "sohbet" && (vars === "otomatik" || ad === "otomatik")) ({ yol: vars, neden } = gorevSec(govde || {}));
  const v = cfg.yollar.find((x) => x.ad === vars && x.tur === tur) || cfg.yollar.find((x) => x.tur === tur);
  return v ? { yolAdi: v.ad, adimlar: v.adimlar, neden } : { yolAdi: "-", adimlar: [] };
}

// ——— iletme ———

function basliklar(s, anahtar, icerikTuru) {
  const h = new Headers();
  if (icerikTuru) h.set("Content-Type", icerikTuru);
  if (anahtar) {
    h.set("Authorization", "Bearer " + anahtar);
    if (s.anahtarBasligi) h.set(s.anahtarBasligi, anahtar);
  }
  for (const [k, v] of Object.entries(s.basliklar || {})) h.set(k, v);
  h.set("User-Agent", "TURA-Anahtar-Bulut/0.3");
  return h;
}

function beklemeSuresi(h, varsMs) {
  const v = h.get("retry-after");
  if (v) {
    const sn = Number(v);
    if (Number.isFinite(sn) && sn > 0) return Math.min(sn * 1000 + 1000, 86400e3);
    const t = Date.parse(v);
    if (t) return Math.min(Math.max(t - Date.now(), 0) + 1000, 86400e3);
  }
  return varsMs;
}

export function hataOzeti(metin) {
  try {
    const j = JSON.parse(metin);
    const e = Array.isArray(j) ? j[0]?.error : j.error;
    const m = typeof e === "string" ? e : e?.message || j.message;
    if (m) return String(m).slice(0, 160);
  } catch {}
  return String(metin || "").trim().slice(0, 160);
}

function otomatikModel(s, tur) {
  return (s.modeller || []).find((m) => /embed/i.test(m) === (tur === "gomme")) || "";
}

/**
 * @param o.yap  (model) => { govde, icerikTuru }  — her deneme için gövdeyi kurar
 * @returns { yanit: Response|null, sonuc }
 */
export async function ilet({ env, ctx, cfg, tur, uc, istenen, govdeJson, yap, uygulama }) {
  const { yolAdi, adimlar, neden } = yolCoz(cfg, tur, istenen, govdeJson);
  const sonuc = { yol: yolAdi, neden, denemeler: [], basarili: false, kod: 0, saglayici: "", model: "" };
  const olaylar = [];
  let sonHata = null;
  const ilkYanitMs = (cfg.ayarlar.ilkYanitSn || 60) * 1000;

  const bitir = (yanit) => {
    if (olaylar.length) ctx.waitUntil(kasaStub(env).bildir(olaylar).catch(() => {}));
    return { yanit, sonuc, sonHata };
  };

  for (const adim of adimlar) {
    const s = cfg.saglayicilar.find((x) => x.id === adim.saglayici);
    if (!s || !s.acik) continue;
    if (s.ucret === "ucretli" && !uygulama.ucretliIzin) continue;
    if (beklemede(cfg, "saglayici", s.id)) {
      sonuc.denemeler.push({ saglayici: s.id, model: adim.model, sonuc: "atlandı: kısa süre önce yanıt vermedi" });
      continue;
    }
    const model = adim.model || otomatikModel(s, tur);
    if (!model) continue;
    const anahtarlar = s.anahtarGerekmez && !s.anahtarlar.length ? [{ id: s.id + ":-", etiket: "anahtarsız", deger: "" }]
      : s.anahtarlar.filter((a) => !beklemede(cfg, "anahtar", a.id));
    if (!anahtarlar.length) {
      if (s.anahtarlar.length) sonuc.denemeler.push({ saglayici: s.id, model, sonuc: "atlandı: bütün anahtarlar beklemede" });
      continue;
    }
    // yük dağıtımı: anahtarları karıştır
    for (let i = anahtarlar.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [anahtarlar[i], anahtarlar[j]] = [anahtarlar[j], anahtarlar[i]]; }
    const { govde, icerikTuru } = yap(model);

    anahtarDongusu: for (const a of anahtarlar) {
      const bas = Date.now();
      const d = { saglayici: s.id, model, anahtar: a.etiket };
      const iptal = new AbortController();
      const zaman = setTimeout(() => iptal.abort(), ilkYanitMs);
      let y;
      try {
        y = await fetch(s.adres.replace(/\/+$/, "") + uc, { method: "POST", headers: basliklar(s, a.deger, icerikTuru), body: govde, signal: iptal.signal });
      } catch (e) {
        clearTimeout(zaman);
        d.sureMs = Date.now() - bas;
        d.sonuc = iptal.signal.aborted ? "zaman aşımı" : "bağlantı: " + String(e?.message || e).slice(0, 100);
        sonuc.denemeler.push(d);
        yerelBekleme.set(s.id, Date.now() + 20e3);
        olaylar.push({ tur: "saglayici", id: s.id, sureMs: 20e3, neden: d.sonuc });
        break anahtarDongusu;
      }
      clearTimeout(zaman);
      d.sureMs = Date.now() - bas;
      d.kod = y.status;
      if (y.ok) {
        d.sonuc = "tamam";
        sonuc.denemeler.push(d);
        Object.assign(sonuc, { basarili: true, kod: y.status, saglayici: s.id, model });
        olaylar.push({ tur: "anahtar", id: a.id, basarili: true });
        const h = new Headers();
        for (const k of ["content-type", "cache-control"]) if (y.headers.get(k)) h.set(k, y.headers.get(k));
        h.set("X-Tura-Saglayici", s.id);
        h.set("X-Tura-Model", model);
        h.set("X-Tura-Yol", yolAdi);
        h.set("X-Tura-Deneme", String(sonuc.denemeler.filter((x) => x.kod).length));
        return bitir(new Response(y.body, { status: y.status, headers: h }));
      }
      const metin = (await y.text()).slice(0, 65536);
      d.sonuc = y.status + " " + hataOzeti(metin);
      sonuc.denemeler.push(d);
      sonHata = { kod: y.status, metin };
      if (y.status === 429) {
        const ms = beklemeSuresi(y.headers, 60e3);
        yerelBekleme.set(a.id, Date.now() + ms);
        olaylar.push({ tur: "anahtar", id: a.id, sureMs: ms, neden: "sınır (429)" });
        continue;
      }
      if (y.status === 401 || y.status === 403) {
        yerelBekleme.set(a.id, Date.now() + 6 * 3600e3);
        olaylar.push({ tur: "anahtar", id: a.id, sureMs: 6 * 3600e3, neden: `anahtar reddedildi (${y.status})` });
        continue;
      }
      if (y.status === 402) {
        yerelBekleme.set(a.id, Date.now() + 3600e3);
        olaylar.push({ tur: "anahtar", id: a.id, sureMs: 3600e3, neden: "bakiye/kota yok (402)" });
        continue;
      }
      if (y.status >= 500 || y.status === 408) {
        yerelBekleme.set(s.id, Date.now() + 15e3);
        olaylar.push({ tur: "saglayici", id: s.id, sureMs: 15e3, neden: d.sonuc });
      }
      break anahtarDongusu; // 400/404/422/5xx: sıradaki adım
    }
  }
  return bitir(null);
}
