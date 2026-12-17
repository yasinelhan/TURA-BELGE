// Sohbet isteklerinin işlenmesi: otomatik yol seçimi + zor işlerde "istemi hazırla".
// Zor bir iş geldiğinde önce hızlı/ucuz bir model, kullanıcının görevini güçlü
// modelin en iyi sonucu vereceği biçimde yeniden yazar (rol, bağlam, amaç, adımlar,
// çıktı biçimi). Sonra hazırlanan istem güçlü yola (akilli) gider. Kullanıcının
// özgün mesajı da sona eklenir: hiçbir bilgi kaybolmaz.

import { ilet, yolCoz } from "./yonlendirici.js";

const HAZIRLAYICI = `Sen deneyimli bir istem mühendisisin. Sana bir kullanıcının yapay zekâya vermek istediği görev ve varsa önceki konuşma gelecek.
Görevi CEVAPLAMA. Görevi, güçlü bir yapay zekânın en iyi sonucu vereceği açık ve eksiksiz bir isteme dönüştür.

Yeni istemde şunlar olsun (gereksiz olanı atla):
1. Rol: bu işi en iyi yapacak uzmanlık (ör. "Deneyimli bir matematik öğretmeni olarak…").
2. Bağlam: kullanıcının verdiği bütün bilgi, sayı, metin, kod ve koşullar; hiçbirini kısaltma, değiştirme ya da uydurma. Önceki konuşmadan gerekenleri ekle.
3. Amaç: tam olarak ne istendiği.
4. Yöntem: adım adım düşünmesi, varsayımlarını belirtmesi, sonucu kontrol etmesi gereken yerler.
5. Kısıtlar: uzunluk, ton, kaçınılacaklar, kullanıcının belirttiği her koşul.
6. Çıktı biçimi: başlıklar, liste, tablo, kod bloğu… işe uygun olan.
7. Dil: kullanıcının yazdığı dilde cevap istenmeli.

Yalnızca yeni istemi yaz; açıklama, giriş cümlesi ya da tırnak ekleme.`;

function metniAl(m) {
  if (typeof m.content === "string") return m.content;
  if (Array.isArray(m.content)) return m.content.map((p) => (p?.type === "text" ? p.text : p?.type ? `[${p.type}]` : "")).join(" ");
  return "";
}

async function istemHazirla({ env, ctx, cfg, govde, uygulama }) {
  const mesajlar = govde.messages || [];
  const sonIndeks = mesajlar.map((m) => m.role).lastIndexOf("user");
  if (sonIndeks < 0) return null;
  const son = mesajlar[sonIndeks];
  if (Array.isArray(son.content) && son.content.some((p) => p?.type && p.type !== "text")) return null; // görselli istekler olduğu gibi gider
  const ozgun = metniAl(son);
  if (ozgun.length < 8 || ozgun.length > 12000) return null;
  const gecmis = mesajlar.slice(Math.max(0, sonIndeks - 6), sonIndeks).map((m) => `${m.role === "assistant" ? "Yapay zekâ" : m.role === "system" ? "Sistem" : "Kullanıcı"}: ${metniAl(m).slice(0, 2000)}`).join("\n");
  const istek = { messages: [{ role: "system", content: HAZIRLAYICI },
    { role: "user", content: (gecmis ? `Önceki konuşma:\n${gecmis}\n\n` : "") + `Görev:\n${ozgun}` }], temperature: 0.2, max_tokens: 1500 };
  const { yanit, sonuc } = await ilet({ env, ctx, cfg, tur: "sohbet", uc: "/chat/completions", istenen: "tura/" + (cfg.ayarlar.hazirlayiciYol || "genel"),
    govdeJson: istek, yap: (model) => ({ govde: JSON.stringify({ ...istek, model }), icerikTuru: "application/json" }), uygulama });
  if (!yanit) return null;
  try {
    let t = (await yanit.json()).choices?.[0]?.message?.content || "";
    t = t.replace(/<think>[\s\S]*?<\/think>/g, "").replace(/^```[a-z]*\n?|```$/g, "").trim();
    if (t.length < 20) return null;
    const yeniMesajlar = [...mesajlar];
    yeniMesajlar[sonIndeks] = { ...son, content: `${t}\n\n---\nKullanıcının özgün mesajı (bütün bilgiler bundadır):\n${ozgun}` };
    return { mesajlar: yeniMesajlar, istem: t, hazirlayan: `${sonuc.saglayici}:${sonuc.model}`, denemeler: sonuc.denemeler };
  } catch { return null; }
}

/**
 * @returns {{ yanit: Response|null, sonuc, sonHata, hazirlik }}
 */
export async function sohbetIsle({ env, ctx, cfg, govde, uygulama }) {
  const istenen = String(govde.model || "");
  const ayrinti = !!govde.tura_ayrinti;
  const hazirlaIstek = govde.tura_hazirla;
  for (const k of Object.keys(govde)) if (k.startsWith("tura_")) delete govde[k];

  const secim = yolCoz(cfg, "sohbet", istenen, govde);
  const hedef = secim.yolAdi === "doğrudan" ? istenen : "tura/" + secim.yolAdi;
  const hazirla = hazirlaIstek ?? (cfg.ayarlar.istemHazirla !== false && secim.yolAdi === "akilli");

  let hazirlik = null;
  if (hazirla) {
    hazirlik = await istemHazirla({ env, ctx, cfg, govde, uygulama }).catch(() => null);
    if (hazirlik) govde = { ...govde, messages: hazirlik.mesajlar };
  }
  const r = await ilet({ env, ctx, cfg, tur: "sohbet", uc: "/chat/completions", istenen: hedef, govdeJson: govde,
    yap: (model) => ({ govde: JSON.stringify({ ...govde, model }), icerikTuru: "application/json" }), uygulama });
  r.sonuc.neden = secim.neden || r.sonuc.neden;
  r.hazirlik = hazirlik;
  if (!r.yanit) return r;

  const h = new Headers(r.yanit.headers);
  if (hazirlik) h.set("X-Tura-Hazirlandi", hazirlik.hazirlayan);
  const meta = { yol: r.sonuc.yol, neden: r.sonuc.neden, saglayici: r.sonuc.saglayici, model: r.sonuc.model,
    denemeler: r.sonuc.denemeler, hazirlananIstem: hazirlik?.istem || null, hazirlayan: hazirlik?.hazirlayan || null };

  if (!ayrinti) { r.yanit = new Response(r.yanit.body, { status: r.yanit.status, headers: h }); return r; }
  if ((h.get("content-type") || "").includes("event-stream")) {
    // Akışın başına bir "tura" olayı: hangi yol, hangi model, hazırlanan istem
    const { readable, writable } = new TransformStream();
    const yaz = writable.getWriter();
    const govdeAkis = r.yanit.body;
    ctx.waitUntil((async () => {
      await yaz.write(new TextEncoder().encode(`event: tura\ndata: ${JSON.stringify(meta)}\n\n`));
      yaz.releaseLock();
      await govdeAkis.pipeTo(writable);
    })().catch(() => {}));
    r.yanit = new Response(readable, { status: r.yanit.status, headers: h });
    return r;
  }
  const j = await r.yanit.json().catch(() => null);
  h.delete("content-length");
  r.yanit = new Response(JSON.stringify(j ? { ...j, tura: meta } : { tura: meta }), { status: r.yanit.status, headers: h });
  return r;
}
