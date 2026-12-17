"use strict";
// TURA Anahtar · bulut yönetim paneli

const $ = (s, k = document) => k.querySelector(s);
const $$ = (s, k = document) => [...k.querySelectorAll(s)];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ucretAd = { ucretsiz: "Ücretsiz katman", ucretli: "Ücretli", karisik: "Ücretsiz + ücretli", ozel: "Özel", yerel: "Bilgisayarım (tünel)" };
const turAd = { sohbet: "Sohbet", ses: "Sesten yazıya", gomme: "Gömme (arama)" };
const ADRES = location.origin + "/v1";

// ——— oturum ———
let oturum = JSON.parse(sessionStorage.getItem("ty") || "null");
if (oturum && oturum.bitis < Date.now()) oturum = null;

async function api(yol, yontem = "GET", govde) {
  const r = await fetch("/yonetim/api/" + yol, {
    method: yontem,
    headers: { Authorization: "Bearer " + (oturum?.jeton || ""), ...(govde !== undefined ? { "Content-Type": "application/json" } : {}) },
    body: govde !== undefined ? JSON.stringify(govde) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && j?.error?.type === "oturum") { cikisYap(); throw new Error("Oturum süresi doldu."); }
  if (!r.ok) throw new Error(j?.error?.message || "İstek başarısız (" + r.status + ")");
  return j;
}

async function girisEkrani() {
  document.body.classList.add("girissiz");
  clearInterval(yenileme);
  const k = await fetch("/yonetim/kurulum").then((r) => r.json()).catch(() => ({}));
  $("#icerik").innerHTML = `<div class="kart giris"><img src="logo.png" alt=""><h1>TURA Anahtar</h1><p class="alt" style="margin:4px 0 0">Yapay zekâ merkezi · yönetim</p>
    ${k.parolaVar && k.kasaAnahtariVar ? `<form id="girisForm"><input type="password" id="parola" placeholder="Yönetici parolası" autocomplete="current-password" autofocus><button class="dg ana">Giriş</button></form>`
      : `<div class="uyari" style="text-align:left;margin-top:16px">Sunucu henüz kurulmamış. Cloudflare'de iki gizli değişken gerekli: <code>YONETICI_PAROLASI</code> ve <code>KASA_ANAHTARI</code>. Ayrıntılar OKU-BENI'de.</div>`}
    <p class="kucuk soluk" id="girisHata"></p></div>`;
  const f = $("#girisForm");
  if (f) f.onsubmit = async (e) => {
    e.preventDefault();
    const r = await fetch("/yonetim/giris", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ parola: $("#parola").value }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { $("#girisHata").textContent = j?.error?.message || "Giriş olmadı."; $("#parola").select(); return; }
    oturum = j; sessionStorage.setItem("ty", JSON.stringify(j));
    document.body.classList.remove("girissiz");
    git("ozet");
  };
}
function cikisYap() { oturum = null; sessionStorage.removeItem("ty"); girisEkrani(); }
$("#cikis").onclick = cikisYap;

// ——— küçük yardımcılar ———
let bildirimZaman;
function bildir(metin, hata = false) {
  const b = $("#bildirim");
  b.textContent = metin; b.className = hata ? "hata" : ""; b.hidden = false;
  clearTimeout(bildirimZaman); bildirimZaman = setTimeout(() => (b.hidden = true), hata ? 6000 : 2800);
}
async function dene(f, basari) {
  try { const r = await f(); if (basari) bildir(basari); return r; }
  catch (e) { bildir(e.message, true); throw e; }
}
function pencere(html) {
  $("#pencere").innerHTML = html; $("#perde").hidden = false;
  $$("[data-kapat]", $("#pencere")).forEach((b) => (b.onclick = pencereKapat));
  kopyalaDugmeleri($("#pencere"));
}
function pencereKapat() { $("#perde").hidden = true; $("#pencere").innerHTML = ""; if (sayfa === "uygulamalar") uygulamalar(); }
$("#perde").addEventListener("click", (e) => { if (e.target.id === "perde") pencereKapat(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#perde").hidden) pencereKapat(); });
function kopyalaDugmeleri(kok = document) {
  $$("pre", kok).forEach((p) => {
    if (p.querySelector(".kopya")) return;
    const b = document.createElement("button");
    b.className = "dg kucuk kopya"; b.textContent = "Kopyala";
    b.onclick = () => { navigator.clipboard.writeText(p.querySelector("code").textContent); bildir("Kopyalandı"); };
    p.appendChild(b);
  });
}
const sure = (ms) => (ms < 1000 ? ms + " ms" : (ms / 1000).toFixed(1) + " sn");
const saat = (t) => new Date(t).toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
function onceki(t) {
  if (!t) return "hiç";
  const s = (Date.now() - t) / 1000;
  if (s < 60) return "az önce"; if (s < 3600) return Math.floor(s / 60) + " dk önce";
  if (s < 86400) return Math.floor(s / 3600) + " sa önce"; return new Date(t).toLocaleDateString("tr-TR");
}

// ——— sayfalar ———
let sayfa = "ozet", yenileme;
const sayfalar = { ozet, sohbet, saglayicilar, modeller, yollar, uygulamalar, kullanim, kayitlar, bildirimler, ayarlar };
$$("#menu button").forEach((b) => (b.onclick = () => git(b.dataset.sayfa)));
function git(s) {
  sayfa = s;
  $$("#menu button").forEach((b) => b.classList.toggle("secili", b.dataset.sayfa === s));
  clearInterval(yenileme);
  $("#icerik").scrollTop = 0;
  $("#icerik").classList.toggle("sohbet-modu", s === "sohbet");
  sayfalar[s]().catch((e) => ($("#icerik").innerHTML = `<div class="bos">${esc(e.message)}</div>`));
  if (s === "ozet" || s === "kayitlar") yenileme = setInterval(() => { if (!document.hidden && $("#perde").hidden) sayfalar[s]().catch(() => {}); }, 8000);
}

function kayitSatirlari(l) {
  if (!l.length) return `<tr><td colspan="7" class="soluk">Henüz istek yok.</td></tr>`;
  return l.map((k) => {
    const ok = k.kod >= 200 && k.kod < 300;
    const gercek = (k.denemeler || []).filter((d) => d.kod || d.sureMs);
    const den = (k.denemeler || []).map((d) => `<span class="${d.sonuc === "tamam" ? "ok" : "no"}">${esc(d.saglayici)}${d.model ? ":" + esc(d.model) : ""} → ${esc(d.sonuc)}</span>`).join("");
    return `<tr><td>${saat(k.zaman)}</td><td>${esc(k.uygulama)}${k.cihaz ? ` <span class="soluk kucuk">#${esc(k.cihaz)}</span>` : ""}</td><td>${esc(turAd[k.uc] || k.uc)}${k.akis ? " · akış" : ""}</td>
      <td><code>${esc(k.yol)}</code>${k.neden ? `<div class="kucuk soluk">otomatik: ${esc(k.neden)}</div>` : ""}</td>
      <td>${ok ? `<b>${esc(k.saglayici)}</b> <span class="soluk">${esc(k.model)}</span>` : `<span style="color:var(--kirmizi)">${k.kod}</span>`}</td>
      <td class="sag">${sure(k.sureMs)}</td><td class="sag">${gercek.length > 1 && ok ? `<span class="rozet r-karisik" title="İlk sağlayıcı olmadı, yedeğe geçildi">yedek</span>` : ""}</td></tr>
      ${(k.denemeler || []).length > 1 || !ok ? `<tr><td></td><td colspan="6" class="denemeler">${den || "denenecek sağlayıcı yoktu"}</td></tr>` : ""}`;
  }).join("");
}
const kayitTablosu = (l) => `<table><thead><tr><th>Zaman</th><th>Uygulama</th><th>Uç</th><th>Yol</th><th>Cevap veren</th><th class="sag">İlk yanıt</th><th></th></tr></thead><tbody>${kayitSatirlari(l)}</tbody></table>`;

async function ozet() {
  const d = await api("durum");
  $("#surum").textContent = "bulut · sürüm " + d.surum;
  sayaciGuncelle(d.okunmamis);
  const sg = d.saglayicilar;
  const anahtarli = sg.some((s) => s.anahtarlar.length);
  const hazir = sg.filter((s) => s.acik && s.anahtarlar.some((a) => a.acik && !a.kalanSn)).length;
  const adimlar = [
    [anahtarli, `<a href="#" data-git="saglayicilar">Sağlayıcılar</a>'dan anahtar ekleyin (Groq ve Gemini ücretsiz; ne kadar çok, o kadar sağlam).`],
    [d.son.length > 0, `<a href="#" data-git="yollar">Yollar</a>'da “Dene”ye basın; hangi sağlayıcının cevap verdiğini görün.`],
    [d.uygulamaSayisi > 0, `<a href="#" data-git="uygulamalar">Uygulamalar</a>'dan TURA Belge'yi ekleyin; verilen tek anahtarı uygulamaya gömün.`],
  ];
  $("#icerik").innerHTML = `
    <h1>Özet</h1>
    <p class="alt">Bütün uygulamalar yapay zekâya tek adresten ulaşır: <code>${esc(d.adres)}</code>. İş otomatik olarak en ucuz yeterli yola gider; bir sağlayıcı sınıra takılırsa ya da yanıt vermezse sessizce sıradakine geçilir.</p>
    ${d.yolUyarilari?.length ? `<div class="uyari">Yollarda artık bulunmayan ${d.yolUyarilari.length} model var (${d.yolUyarilari.slice(0, 3).map((u) => esc(u.saglayici + ":" + u.model)).join(", ")}…). Bu adımlar atlanıyor. <a href="#" data-git="yollar">Yolları düzelt</a></div>` : ""}
    ${d.okunmamis ? `<div class="uyari" style="background:#E7F4F2;border-color:#A9D8D2"><b>${d.okunmamis} yeni bildirim</b> — yeni modeller ya da değişiklikler var. <a href="#" data-git="bildirimler">Gör</a></div>` : ""}
    ${adimlar.every((a) => a[0]) ? "" : `<div class="kart" style="margin-bottom:18px"><h2>İlk adımlar</h2><ol class="adim-l">${adimlar.map(([t, m]) => `<li class="${t ? "tamam" : ""}">${m}</li>`).join("")}</ol></div>`}
    <div class="dort">
      <div class="kart"><div class="sayi">${d.bugun.istek}</div><div class="sayi-ad">istek (bugün)</div></div>
      <div class="kart"><div class="sayi">${d.bugun.basarili}</div><div class="sayi-ad">başarılı</div></div>
      <div class="kart"><div class="sayi">${d.bugun.yedege}</div><div class="sayi-ad">yedeğe geçerek kurtarılan</div></div>
      <div class="kart"><div class="sayi">${d.aktifCihaz}</div><div class="sayi-ad">cihaz (son 24 saat)</div></div>
    </div>
    <div class="kart"><h2>Sağlayıcılar <span class="kucuk soluk" style="font-weight:400">· ${hazir} tanesi hazır</span></h2><div class="satir">${sg.map((s) => {
      let n = "gri", t = "anahtar yok";
      const acik = s.anahtarlar.filter((a) => a.acik);
      if (!s.acik) t = "kapalı";
      else if (s.bekleme) { n = "sari"; t = s.bekleme; }
      else if (acik.length && acik.every((a) => a.kalanSn)) { n = "kirmizi"; t = "bütün anahtarlar beklemede"; }
      else if (acik.length) { n = "yesil"; t = acik.filter((a) => !a.kalanSn).length + " anahtar hazır"; }
      return `<span class="rozet" style="background:#fff;border:1px solid var(--cizgi);font-weight:500;display:inline-flex;gap:6px;align-items:center;padding:5px 10px" title="${esc(t)}"><span class="nokta ${n}"></span>${esc(s.ad)}</span>`;
    }).join("")}</div></div>
    <div class="kart bolum"><div class="ust"><h2>Son istekler</h2><button class="dg kucuk" data-git="kayitlar">Tümü</button></div>${kayitTablosu(d.son)}</div>`;
  $$("[data-git]").forEach((a) => (a.onclick = (e) => { e.preventDefault(); git(a.dataset.git); }));
}

// ——— Sağlayıcılar ———
let sgFiltre = "hepsi";
async function saglayicilar() {
  const l = await api("saglayicilar");
  const f = { hepsi: () => true, ucretsiz: (s) => s.ucret === "ucretsiz" || s.ucret === "karisik", ucretli: (s) => s.ucret === "ucretli", yerel: (s) => s.ucret === "yerel", ozel: (s) => s.ozel };
  $("#icerik").innerHTML = `
    <div class="ust"><div><h1>Sağlayıcılar</h1>
      <p class="alt">Anahtarları bir kez yazın; sunucuda şifreli durur, bir daha gösterilmez ve uygulamalara hiç gitmez. Bir sağlayıcıya birden çok anahtar ekleyebilirsiniz: biri sınıra takılınca öbürü kullanılır. Listede olmayan bir model için OpenRouter anahtarı yeterli; listede olmayan bir şirket için “+ Özel sağlayıcı”.</p></div>
      <button class="dg" id="ozelEkle">+ Özel sağlayıcı</button></div>
    <div class="sekmeler">${[["hepsi", "Tümü"], ["ucretsiz", "Ücretsiz"], ["ucretli", "Ücretli"], ["yerel", "Bilgisayarım"], ["ozel", "Özel"]].map(([k, a]) => `<button class="dg ${sgFiltre === k ? "secili" : ""}" data-f="${k}">${a}</button>`).join("")}</div>
    <div class="izgara">${l.filter(f[sgFiltre]).map(sgKart).join("") || `<div class="bos">Bu grupta sağlayıcı yok.</div>`}</div>`;
  $$("[data-f]").forEach((b) => (b.onclick = () => { sgFiltre = b.dataset.f; saglayicilar(); }));
  $("#ozelEkle").onclick = ozelSaglayiciPenceresi;
  $$(".sg").forEach((k) => sgBagla(k, l.find((s) => s.id === k.dataset.id)));
}

function sgKart(s) {
  const anahtarlar = s.anahtarlar.map((a) => {
    const n = !a.acik ? "gri" : a.kalanSn > 0 ? (String(a.durum).includes("reddedildi") ? "kirmizi" : "sari") : "yesil";
    const durum = !a.acik ? "kapalı" : a.kalanSn > 0 ? `${a.durum} · ${Math.ceil(a.kalanSn / 60)} dk` : `hazır · ${a.basarili} başarılı`;
    return `<li data-kid="${esc(a.id)}"><span class="nokta ${n}"></span><span class="ad">${esc(a.etiket)}</span><code class="soluk">${esc(a.maske)}</code>
      <span class="durum ara">${esc(durum)}</span>
      <button class="dg kucuk" data-ak="ac">${a.acik ? "Kapat" : "Aç"}</button><button class="dg kucuk tehlike" data-ak="sil">Sil</button></li>`;
  }).join("");
  return `<div class="kart sg ${s.acik ? "" : "kapali"}" data-id="${esc(s.id)}">
    <div class="sg-ust"><div><h3>${esc(s.ad)}</h3><div class="satir" style="margin-top:5px"><span class="rozet r-${esc(s.ucret)}">${esc(ucretAd[s.ucret] || s.ucret)}</span><code class="soluk kucuk">${esc(s.id)}</code></div></div>
      <label class="anah" title="Bu sağlayıcıyı kullan"><input type="checkbox" data-acik ${s.acik ? "checked" : ""}><span></span></label></div>
    <div class="sg-not">${esc(s.not)}${s.bekleme ? `<br><span style="color:var(--tugla)">Şu an: ${esc(s.bekleme)}</span>` : ""}</div>
    ${s.anahtarlar.length ? `<ul class="anahtar-l">${anahtarlar}</ul>` : `<div class="kucuk soluk">Henüz anahtar yok.</div>`}
    <div class="anahtar-girdi"><input type="password" placeholder="API anahtarını yapıştırın" data-deger autocomplete="off" spellcheck="false"><input type="text" placeholder="Etiket (isteğe bağlı)" data-etiket><button class="dg ana" data-ekle>Ekle</button></div>
    <div class="satir" style="margin-top:10px">
      <button class="dg kucuk" data-dene ${s.anahtarlar.length || s.anahtarGerekmez ? "" : "disabled"}>Dene ve modelleri getir</button>
      ${s.anahtarSayfasi ? `<a class="dg kucuk" href="${esc(s.anahtarSayfasi)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none">Anahtar al ↗</a>` : ""}
      <span class="ara"></span>${s.modeller?.length ? `<span class="kucuk soluk">${s.modeller.length} model biliniyor</span>` : ""}</div>
    <div data-sonuc></div>
    <details><summary>Adres${s.ozel ? " ve silme" : ""}</summary><div class="satir" style="margin-top:8px"><input type="text" class="ara" value="${esc(s.adres)}" data-adres><button class="dg kucuk" data-adreskaydet>Kaydet</button>${s.ozel ? `<button class="dg kucuk tehlike" data-sgsil>Sil</button>` : ""}</div></details>
  </div>`;
}

function sgBagla(k, s) {
  const id = s.id;
  $("[data-acik]", k).onchange = (e) => dene(() => api("saglayicilar/" + id, "PUT", { acik: e.target.checked }), s.ad + (e.target.checked ? " açıldı" : " kapatıldı")).then(saglayicilar, saglayicilar);
  const ekle = $("[data-ekle]", k), girdi = $("[data-deger]", k);
  const yap = async () => {
    if (!girdi.value.trim()) return girdi.focus();
    ekle.disabled = true;
    try {
      await dene(() => api("saglayicilar/" + id + "/anahtar", "POST", { deger: girdi.value, etiket: $("[data-etiket]", k).value }));
      bildir("Anahtar şifrelenip kaydedildi. Deneniyor…");
      await saglayicilar();
      $(`.sg[data-id="${id}"] [data-dene]`)?.click();
    } catch { ekle.disabled = false; }
  };
  ekle.onclick = yap;
  girdi.onkeydown = (e) => { if (e.key === "Enter") yap(); };
  $$("[data-kid]", k).forEach((li) => {
    const kid = li.dataset.kid, a = s.anahtarlar.find((x) => x.id === kid);
    $('[data-ak="ac"]', li).onclick = () => dene(() => api(`saglayicilar/${id}/anahtar/${kid}`, "PUT", { acik: !a.acik })).then(saglayicilar);
    $('[data-ak="sil"]', li).onclick = () => { if (confirm(`"${a.etiket}" anahtarı silinsin mi?`)) dene(() => api(`saglayicilar/${id}/anahtar/${kid}`, "DELETE"), "Silindi").then(saglayicilar); };
  });
  $("[data-dene]", k).onclick = async (e) => {
    const b = e.target, kutu = $("[data-sonuc]", k);
    b.disabled = true; b.textContent = "Deneniyor…";
    try {
      const r = await api("saglayicilar/" + id + "/dene", "POST", {});
      kutu.innerHTML = `<div class="dene-sonuc">${r.sonuclar.map((x) => `<div><span class="nokta ${x.tamam ? "yesil" : "kirmizi"}"></span> ${esc(x.etiket)}: ${esc(x.mesaj)}</div>`).join("") || "Açık anahtar yok."}
        ${r.modeller?.length ? `<details><summary>Modeller (${r.modeller.length})</summary><div class="kucuk kod" style="max-height:160px;overflow:auto;margin-top:6px">${r.modeller.map(esc).join("<br>")}</div></details>` : ""}</div>`;
    } catch (err) { kutu.innerHTML = `<div class="dene-sonuc" style="color:var(--kirmizi)">${esc(err.message)}</div>`; }
    b.disabled = false; b.textContent = "Dene ve modelleri getir";
  };
  $("[data-adreskaydet]", k).onclick = () => dene(() => api("saglayicilar/" + id, "PUT", { adres: $("[data-adres]", k).value }), "Adres kaydedildi").then(saglayicilar);
  const sil = $("[data-sgsil]", k);
  if (sil) sil.onclick = () => { if (confirm(s.ad + " ve anahtarları silinsin mi?")) dene(() => api("saglayicilar/" + id, "DELETE"), "Silindi").then(saglayicilar); };
}

function ozelSaglayiciPenceresi() {
  pencere(`<h2>Özel sağlayıcı ekle</h2>
    <p class="alt">OpenAI uyumlu (<code>/chat/completions</code>) her hizmet eklenebilir: başka bir bulut, kurum sunucusu, vLLM…</p>
    <div class="ikili">
      <label class="alan">Görünen ad<input type="text" id="oAd" placeholder="Örn. Kurum sunucusu"></label>
      <label class="alan">Kısa ad (model adında kullanılır)<input type="text" id="oId" placeholder="örn. kurum"></label>
      <label class="alan" style="grid-column:1/-1">Adres (https://…/v1)<input type="text" id="oAdres" placeholder="https://ornek.com/v1"></label>
    </div>
    <div class="satir" style="margin-top:16px;justify-content:flex-end"><button class="dg" data-kapat>Vazgeç</button><button class="dg ana" id="oKaydet">Ekle</button></div>`);
  $("#oKaydet").onclick = () => dene(() => api("saglayicilar", "POST", { id: $("#oId").value, ad: $("#oAd").value || $("#oId").value, adres: $("#oAdres").value }), "Eklendi")
    .then(() => { $("#perde").hidden = true; sgFiltre = "ozel"; saglayicilar(); });
}

// ——— Yollar ———
let yolTaslak = null, sgListe = [];
async function yollar() {
  [yolTaslak, sgListe] = await Promise.all([api("yollar"), api("saglayicilar")]);
  yolCiz();
}
const sgHazir = (id) => { const s = sgListe.find((x) => x.id === id); return s && s.acik && s.anahtarlar.some((a) => a.acik); };
function yolCiz() {
  const dl = sgListe.map((s) => `<datalist id="m-${esc(s.id)}">${(s.modeller || []).map((m) => `<option value="${esc(m)}">`).join("")}</datalist>`).join("");
  $("#icerik").innerHTML = `
    <div class="ust"><div><h1>Yollar</h1>
      <p class="alt">Uygulama “hangi yapay zekâ” diye sormaz; ya işi söyler (<code>tura/hizli</code>, <code>tura/gorsel</code>…) ya da hiçbir şey söylemez ve <b>otomatik</b> seçim yapılır. Her yol, sırayla denenecek sağlayıcıların listesidir. Anahtarı olmayan adım sessizce atlanır.</p></div>
      <div class="satir"><button class="dg" id="sifirla">Varsayılana dön</button><button class="dg" id="yolEkle">+ Yeni yol</button><button class="dg ana" id="yolKaydet">Kaydet</button></div></div>
    <div class="kart" style="margin-bottom:14px"><h2><span class="yol-ad">tura/otomatik</span> nasıl seçer?</h2>
      <ul class="kucuk" style="margin:0;padding-left:18px;line-height:1.8">
        <li>İstekte görsel varsa (el yazısı, fotoğraf, taranmış sayfa) → <code>gorsel</code></li>
        <li>60 bin karakterden uzunsa (büyük belge) → <code>uzun</code></li>
        <li>“kanıtla, adım adım, kod yaz, analiz et, karşılaştır…” gibi zor iş sözcükleri varsa → <code>akilli</code></li>
        <li>Kısa ve basitse (600 karakterden az, ya da kısa cevap istenmiş) → <code>hizli</code> (en ucuz, en hızlı)</li>
        <li>Diğer her şey → <code>genel</code></li>
      </ul></div>
    ${dl}
    ${yolTaslak.map((y, i) => `<div class="kart yol" data-i="${i}">
      <div class="ust"><div class="satir"><span class="yol-ad">tura/</span><input type="text" value="${esc(y.ad)}" data-yad style="width:150px">
        <select data-ytur>${Object.entries(turAd).map(([k, a]) => `<option value="${k}" ${y.tur === k ? "selected" : ""}>${a}</option>`).join("")}</select></div>
        <div class="satir"><button class="dg kucuk" data-ydene>Dene</button><button class="dg kucuk tehlike" data-ysil>Yolu sil</button></div></div>
      <input type="text" value="${esc(y.aciklama)}" data-yacik placeholder="Ne için?" style="width:100%;margin-top:8px">
      <ol class="adimlar">${y.adimlar.map((a, j) => `<li data-j="${j}" class="${sgHazir(a.saglayici) ? "" : "hazir-degil"}">
        <select data-asg>${sgListe.map((s) => `<option value="${esc(s.id)}" ${s.id === a.saglayici ? "selected" : ""}>${esc(s.ad)}${sgHazir(s.id) ? "" : " (anahtar yok)"}</option>`).join("")}</select>
        <input type="text" value="${esc(a.model)}" data-amodel list="m-${esc(a.saglayici)}" placeholder="model adı">
        <span class="satir" style="gap:4px"><button class="dg kucuk" data-yukari ${j === 0 ? "disabled" : ""}>↑</button><button class="dg kucuk" data-asagi ${j === y.adimlar.length - 1 ? "disabled" : ""}>↓</button><button class="dg kucuk tehlike" data-asil>✕</button></span></li>`).join("")}</ol>
      <button class="dg kucuk" data-aekle>+ Adım ekle</button>
      <div data-ysonuc></div></div>`).join("")}`;

  const oku = () => $$(".yol").forEach((k) => {
    const y = yolTaslak[k.dataset.i];
    y.ad = $("[data-yad]", k).value.trim(); y.tur = $("[data-ytur]", k).value; y.aciklama = $("[data-yacik]", k).value;
    $$("[data-j]", k).forEach((li) => (y.adimlar[li.dataset.j] = { saglayici: $("[data-asg]", li).value, model: $("[data-amodel]", li).value.trim() }));
  });
  $$(".yol").forEach((k) => {
    const i = +k.dataset.i, y = yolTaslak[i];
    $("[data-ysil]", k).onclick = () => { if (confirm("tura/" + y.ad + " silinsin mi? (Kaydet'e basınca kesinleşir)")) { oku(); yolTaslak.splice(i, 1); yolCiz(); } };
    $("[data-aekle]", k).onclick = () => { oku(); y.adimlar.push({ saglayici: sgListe.find((s) => sgHazir(s.id))?.id || "groq", model: "" }); yolCiz(); };
    $$("[data-j]", k).forEach((li) => {
      const j = +li.dataset.j;
      $("[data-asil]", li).onclick = () => { oku(); y.adimlar.splice(j, 1); yolCiz(); };
      $("[data-yukari]", li).onclick = () => { oku(); [y.adimlar[j - 1], y.adimlar[j]] = [y.adimlar[j], y.adimlar[j - 1]]; yolCiz(); };
      $("[data-asagi]", li).onclick = () => { oku(); [y.adimlar[j + 1], y.adimlar[j]] = [y.adimlar[j], y.adimlar[j + 1]]; yolCiz(); };
      $("[data-asg]", li).onchange = (e) => { $("[data-amodel]", li).setAttribute("list", "m-" + e.target.value); $("[data-amodel]", li).value = ""; };
    });
    $("[data-ydene]", k).onclick = async (e) => {
      oku();
      const b = e.target, kutu = $("[data-ysonuc]", k);
      b.disabled = true; b.textContent = "Kaydedip deniyor…";
      try {
        await api("yollar", "PUT", yolTaslak);
        const r = await api("yollar/" + encodeURIComponent(y.ad) + "/dene", "POST", {});
        const den = (r.denemeler || []).map((d) => `<div class="kucuk"><span class="nokta ${d.sonuc === "tamam" ? "yesil" : d.sonuc.startsWith("atlandı") ? "gri" : "kirmizi"}"></span> ${esc(d.saglayici)}${d.model ? ":" + esc(d.model) : ""}${d.anahtar ? " (" + esc(d.anahtar) + ")" : ""} → ${esc(d.sonuc)}${d.sureMs ? " · " + sure(d.sureMs) : ""}</div>`).join("");
        kutu.innerHTML = `<div class="dene-sonuc">${r.basarili ? `<b style="color:var(--yesil)">Cevap verdi: ${esc(r.saglayici)} · ${esc(r.model)}</b> (${sure(r.sureMs)})<div style="margin:6px 0">“${esc(r.cevap)}”</div>` : `<b style="color:var(--kirmizi)">Hiçbir adım cevap veremedi.</b>${r.denemeler?.length ? "" : " Bu yoldaki sağlayıcılara anahtar ekleyin."}`}${den}</div>`;
      } catch (err) { kutu.innerHTML = `<div class="dene-sonuc" style="color:var(--kirmizi)">${esc(err.message)}</div>`; }
      b.disabled = false; b.textContent = "Dene";
    };
  });
  $("#yolEkle").onclick = () => { oku(); yolTaslak.push({ ad: "yeni-yol-" + (yolTaslak.length + 1), tur: "sohbet", aciklama: "", adimlar: [] }); yolCiz(); $("#icerik").scrollTop = 1e6; };
  $("#yolKaydet").onclick = () => { oku(); dene(() => api("yollar", "PUT", yolTaslak), "Yollar kaydedildi").then(yollar); };
  $("#sifirla").onclick = () => { if (confirm("Yollar varsayılana dönsün mü?")) dene(() => api("yollar/varsayilan", "POST", {}), "Varsayılan yollar yüklendi").then(yollar); };
}

// ——— Uygulamalar ———
function ornekKod(anahtar, tur) {
  const a = esc(anahtar || (tur === "gomulu" ? "tura_ua_…" : "tura_us_…"));
  if (tur === "sunucu") return `
  <h3 style="margin-top:14px">Sunucudan kullanım</h3>
  <p class="kucuk soluk">Bu anahtar yalnızca sizin sunucunuzda (Worker, backend) durur; uygulamaya ya da web sayfasına konmaz.</p>
  <pre><code>const yz = new TuraYZ({ adres: "${esc(ADRES)}", jeton: "${a}" });
const cevap = await yz.sohbet("Bu metni özetle: …");</code></pre>
  <pre><code>curl ${esc(ADRES)}/chat/completions \\
  -H "Authorization: Bearer ${a}" -H "Content-Type: application/json" \\
  -d '{"model":"tura/otomatik","messages":[{"role":"user","content":"Merhaba"}]}'</code></pre>`;
  return `
  <h3 style="margin-top:14px">Uygulamaya gömme</h3>
  <p class="kucuk soluk"><code>tura-yz.js</code> dosyasını uygulamaya koyun. İlk açılışta cihaz kendine özel bir jeton alır; sonra her şey kendiliğinden yürür.</p>
  <pre><code>import { TuraYZ } from "./tura-yz.js";

export const yz = new TuraYZ({
  adres: "${esc(ADRES)}",
  uygulamaAnahtari: "${a}",
});

// İş otomatik seçilir (kısa → hızlı, zor → akıllı, görsel → görsel okuyan model)
const ozet = await yz.sohbet("Bu sayfayı üç maddede özetle: …");

// Akış hâlinde
await yz.sohbet(mesajlar, { parca: (t) => kutu.textContent += t });

// Sesten yazıya
const metin = await yz.yaziyaCevir(sesBlob, { dil: "tr" });

// Belgede anlamsal arama için gömme
const vektor = await yz.gomme("aranan cümle");

// El yazısı / fotoğraf okuma
const okunan = await yz.gorselOku(resimDataUrl, "Bu el yazısını aynen yaz.");</code></pre>
  <p class="kucuk soluk">Bu anahtar uygulamanın içinden çıkarılabilir; bu yüzden tek başına bir şey yapamaz: yalnızca cihaz jetonu almaya yarar ve her cihazın günlük hakkı, her ağın günlük kayıt sınırı vardır. Kötüye kullanılırsa “Anahtarı yenile” ile değiştirip uygulamanın yeni sürümüne koyarsınız.</p>`;
}

async function uygulamalar() {
  const d = await api("uygulamalar");
  $("#icerik").innerHTML = `
    <div class="ust"><div><h1>Uygulamalar</h1>
      <p class="alt">Her uygulama tek bir anahtar alır. Gerçek yapay zekâ anahtarları hiçbir zaman uygulamaya gitmez. Uygulamayı kapatmak ya da silmek onu hemen keser.</p></div>
      <button class="dg ana" id="uygEkle">+ Uygulama ekle</button></div>
    ${d.uygulamalar.length ? `<div class="izgara">${d.uygulamalar.map((u) => `<div class="kart ${u.acik ? "" : "sg kapali"}" data-uid="${esc(u.id)}">
      <div class="sg-ust"><div><h3>${esc(u.ad)}</h3>
        <div class="satir" style="margin-top:5px"><span class="rozet r-${u.tur}">${u.tur === "gomulu" ? "Uygulamaya gömülü" : "Sunucuda"}</span><code class="soluk kucuk">${u.tur === "gomulu" ? "tura_ua_" : "tura_us_"}…${esc(u.ucu)}</code></div></div>
        <label class="anah" title="Açık/kapalı"><input type="checkbox" data-uacik ${u.acik ? "checked" : ""}><span></span></label></div>
      <div class="kucuk soluk" style="margin:8px 0">Bugün <b>${u.bugun}</b> istek${u.tur === "gomulu" ? ` · <b>${u.cihazSayisi}</b> cihaz · son: ${onceki(u.sonKullanim)}` : ""}</div>
      <div class="ikili">
        ${u.tur === "gomulu" ? `<label class="alan">Cihaz başına günlük istek<input type="number" min="0" value="${u.cihazGunluk}" data-cg></label>` : ""}
        <label class="alan">Toplam günlük (0 = sınırsız)<input type="number" min="0" value="${u.toplamGunluk}" data-tg></label>
      </div>
      <label class="satir kucuk" style="margin-top:8px"><input type="checkbox" data-ucretli ${u.ucretliIzin ? "checked" : ""}> Ücretli sağlayıcıları da kullanabilsin</label>
      <label class="alan" style="margin-top:8px">İzinli kökenler (web/uygulama adresleri; boş = hepsi)<textarea rows="2" data-kok>${esc((u.kokenler || []).join("\n"))}</textarea></label>
      <div class="satir" style="margin-top:10px"><button class="dg kucuk ana" data-kaydet>Kaydet</button><button class="dg kucuk" data-kod>Bağlantı kodu</button>${u.tur === "gomulu" ? `<button class="dg kucuk" data-cihazlar>Cihazlar</button>` : ""}<span class="ara"></span><button class="dg kucuk" data-yenile>Anahtarı yenile</button><button class="dg kucuk tehlike" data-usil>Sil</button></div>
    </div>`).join("")}</div>` : `<div class="kart bos">Henüz uygulama yok. “+ Uygulama ekle” ile TURA Belge'yi ekleyin.</div>`}`;

  $("#uygEkle").onclick = () => uygulamaPenceresi(d.sablonlar);
  $$("[data-uid]").forEach((k) => {
    const id = k.dataset.uid, u = d.uygulamalar.find((x) => x.id === id);
    $("[data-uacik]", k).onchange = (e) => dene(() => api("uygulamalar/" + id, "PUT", { acik: e.target.checked }), e.target.checked ? "Açıldı" : "Kapatıldı: bu uygulama artık yapay zekâya erişemez").then(uygulamalar);
    $("[data-kaydet]", k).onclick = () => dene(() => api("uygulamalar/" + id, "PUT", {
      kokenler: $("[data-kok]", k).value.split(/\s+/).filter(Boolean), toplamGunluk: +$("[data-tg]", k).value,
      ...($("[data-cg]", k) ? { cihazGunluk: +$("[data-cg]", k).value } : {}), ucretliIzin: $("[data-ucretli]", k).checked }), "Kaydedildi");
    $("[data-kod]", k).onclick = () => pencere(`<h2>${esc(u.ad)} · bağlantı kodu</h2><p class="alt">Anahtar güvenlik için yalnızca oluşturulduğunda gösterilir. Kaybettiyseniz “Anahtarı yenile” deyin.</p>${ornekKod("", u.tur)}<div class="satir" style="justify-content:flex-end"><button class="dg" data-kapat>Kapat</button></div>`);
    const cb = $("[data-cihazlar]", k);
    if (cb) cb.onclick = () => cihazPenceresi(u);
    $("[data-yenile]", k).onclick = async () => {
      if (!confirm(u.ad + " için yeni anahtar üretilsin mi?\n\nEski anahtar hemen geçersiz olur" + (u.tur === "gomulu" ? " ve bütün cihazların jetonları düşer: eski sürüm uygulamalar yapay zekâya erişemez, yeni anahtarı uygulamanın yeni sürümüne koymanız gerekir." : "."))) return;
      const r = await dene(() => api("uygulamalar/" + id + "/yenile", "POST", {}));
      anahtarPenceresi(u.ad, r.anahtar, u.tur);
    };
    $("[data-usil]", k).onclick = () => { if (confirm(u.ad + " silinsin mi? Bu uygulama yapay zekâya erişemez.")) dene(() => api("uygulamalar/" + id, "DELETE"), "Silindi").then(uygulamalar); };
  });
}

async function cihazPenceresi(u) {
  const l = await api("uygulamalar/" + u.id + "/cihazlar");
  pencere(`<h2>${esc(u.ad)} · cihazlar</h2><p class="alt">Son kullanan 200 cihaz. Kötüye kullanan bir cihazı kapatabilirsiniz.</p>
    <table><thead><tr><th>Cihaz</th><th>İlk</th><th>Son</th><th class="sag">İstek</th><th></th></tr></thead><tbody>
    ${l.map((c) => `<tr><td><code>${esc(c.cihaz.slice(0, 10))}…</code></td><td>${onceki(c.ilk)}</td><td>${onceki(c.son)}</td><td class="sag">${c.istek}</td>
      <td class="sag"><button class="dg kucuk ${c.iptal ? "" : "tehlike"}" data-cihaz="${esc(c.cihaz)}" data-iptal="${c.iptal ? 0 : 1}">${c.iptal ? "Aç" : "Kapat"}</button></td></tr>`).join("") || `<tr><td colspan="5" class="soluk">Henüz cihaz yok.</td></tr>`}
    </tbody></table><div class="satir" style="justify-content:flex-end;margin-top:12px"><button class="dg" data-kapat>Kapat</button></div>`);
  $$("[data-cihaz]").forEach((b) => (b.onclick = () => dene(() => api("cihaz/" + encodeURIComponent(b.dataset.cihaz), "POST", { iptal: b.dataset.iptal === "1" }), "Güncellendi").then(() => cihazPenceresi(u))));
}

function uygulamaPenceresi(sablonlar) {
  pencere(`<h2>Uygulama ekle</h2>
    <div class="satir" style="margin-bottom:12px">${Object.keys(sablonlar).map((a) => `<button class="dg" data-sablon="${esc(a)}">${esc(a)}</button>`).join("")}<button class="dg" data-sablon="">Diğer</button></div>
    <label class="alan">Ad<input type="text" id="uAd" placeholder="Örn. TURA Belge"></label>
    <div class="secim" style="margin:12px 0">
      <label><input type="radio" name="uTur" value="gomulu" checked hidden><b>Uygulamaya gömülecek</b>Android, iOS, web, masaüstü uygulamasının içine konur. Her cihaz kendi jetonunu alır; cihaz başına günlük hak uygulanır.</label>
      <label><input type="radio" name="uTur" value="sunucu" hidden><b>Sunucuda tutulacak</b>Yalnızca sizin sunucunuzda/arka ucunuzda durur, kullanıcıya hiç gitmez. Cihaz sınırı yok, yalnızca uygulama toplamı.</label>
    </div>
    <div class="ikili">
      <label class="alan" id="cgAlan">Cihaz başına günlük istek<input type="number" id="uCg" value="100" min="0"></label>
      <label class="alan">Toplam günlük (0 = sınırsız)<input type="number" id="uTg" value="3000" min="0"></label>
    </div>
    <label class="satir kucuk" style="margin-top:8px"><input type="checkbox" id="uUcretli"> Ücretli sağlayıcıları da kullanabilsin (kapalıysa yalnızca ücretsizler)</label>
    <label class="alan" style="margin-top:10px">İzinli kökenler (her satıra bir; boş = hepsi)<textarea id="uKok" rows="3" placeholder="capacitor://localhost&#10;https://yasinelhan.github.io"></textarea></label>
    <div class="satir" style="margin-top:14px;justify-content:flex-end"><button class="dg" data-kapat>Vazgeç</button><button class="dg ana" id="uKaydet">Oluştur</button></div>`);
  $$('input[name="uTur"]').forEach((r) => (r.onchange = () => ($("#cgAlan").style.visibility = r.value === "sunucu" && r.checked ? "hidden" : "visible")));
  $$("[data-sablon]").forEach((b) => (b.onclick = () => { $("#uAd").value = b.dataset.sablon; $("#uKok").value = (sablonlar[b.dataset.sablon] || []).join("\n"); }));
  $("#uKaydet").onclick = async () => {
    const tur = $('input[name="uTur"]:checked').value;
    const r = await dene(() => api("uygulamalar", "POST", { ad: $("#uAd").value, tur, cihazGunluk: +$("#uCg").value, toplamGunluk: +$("#uTg").value,
      ucretliIzin: $("#uUcretli").checked, kokenler: $("#uKok").value.split(/\s+/).filter(Boolean) }));
    anahtarPenceresi(r.uygulama.ad, r.anahtar, tur);
  };
}

function anahtarPenceresi(ad, anahtar, tur) {
  pencere(`<h2>${esc(ad)} için anahtar</h2>
    <p class="alt" style="margin-bottom:10px">Bu anahtarı şimdi kopyalayın; <b>bir daha gösterilmez</b>.</p>
    <div class="jeton">${esc(anahtar)}</div>
    <div class="satir" style="margin:8px 0 4px"><button class="dg ana" id="jKopya">Anahtarı kopyala</button><span class="kucuk soluk">Adres: <code>${esc(ADRES)}</code></span></div>
    ${ornekKod(anahtar, tur)}
    <div class="satir" style="justify-content:flex-end"><button class="dg" data-kapat>Tamam, kopyaladım</button></div>`);
  $("#jKopya").onclick = () => { navigator.clipboard.writeText(anahtar); bildir("Anahtar kopyalandı"); };
}


function sayaciGuncelle(n) {
  const b = $("#bildirimSayac");
  b.hidden = !n; b.textContent = n > 99 ? "99+" : n;
}

// ——— basit Markdown (güvenli: önce kaçış) ———
function md(metin) {
  const parcalar = String(metin || "").split(/```(\w*)\n?([\s\S]*?)(?:```|$)/g);
  let out = "";
  for (let i = 0; i < parcalar.length; i += 3) {
    const duz = esc(parcalar[i])
      .replace(/^### (.*)$/gm, "<h3>$1</h3>").replace(/^## (.*)$/gm, "<h3>$1</h3>").replace(/^# (.*)$/gm, "<h3>$1</h3>")
      .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/`([^`\n]+)`/g, "<code>$1</code>")
      .replace(/^\s*[-*•] (.*)$/gm, "• $1");
    out += duz.split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`).join("");
    if (parcalar[i + 2] !== undefined) out += `<pre><code>${esc(parcalar[i + 2])}</code></pre>`;
  }
  return out;
}

// ——— Sohbet ———
let konusma = JSON.parse(sessionStorage.getItem("konusma") || "[]");
let ekGorsel = null, sohbetMeşgul = false;
const konusmaKaydet = () => { try { sessionStorage.setItem("konusma", JSON.stringify(konusma.slice(-40))); } catch {} };

async function hedefListesi() {
  const [yl, sg] = await Promise.all([api("yollar"), api("saglayicilar")]);
  const l = ["tura/otomatik", ...yl.filter((y) => y.tur === "sohbet").map((y) => "tura/" + y.ad)];
  for (const s of sg) if (s.acik && (s.anahtarlar.some((a) => a.acik) || s.anahtarGerekmez)) for (const m of s.modeller || []) if (!/embed|whisper|tts|guard|rerank/i.test(m)) l.push(s.id + ":" + m);
  return l;
}

async function sohbet() {
  const hedefler = await hedefListesi().catch(() => ["tura/otomatik"]);
  $("#icerik").innerHTML = `
    <div class="ust"><div><h1>Sohbet</h1><p class="alt" style="margin-bottom:10px">Bir görev yazın: merkez işe bakıp uygun yapay zekâya gönderir, cevabı buraya getirir. Zor işlerde önce istemi düzgünce hazırlar. API'leri ve yolları da buradan denersiniz.</p></div>
      <button class="dg" id="yeniSohbet">Yeni sohbet</button></div>
    <div class="sohbet-ust">
      <label class="kucuk soluk">Hedef</label>
      <input type="text" id="hedef" list="hedefListe" value="${esc(sessionStorage.getItem("hedef") || "tura/otomatik")}" spellcheck="false">
      <datalist id="hedefListe">${hedefler.map((h) => `<option value="${esc(h)}">`).join("")}</datalist>
      <label class="kucuk soluk" style="margin-left:8px">İstemi hazırla</label>
      <select id="hazirla"><option value="">Zor işlerde (otomatik)</option><option value="1">Her zaman</option><option value="0">Hiçbir zaman</option></select>
      <span class="ara"></span>
      <button class="dg" id="karsilastirAc" title="Aynı görevi birden çok yapay zekâya gönder">⇄ Karşılaştır</button>
    </div>
    <div class="mesajlar" id="mesajlar"></div>
    <div id="ekOnizleme" class="ek-onizleme" hidden></div>
    <div class="girdi-alani">
      <label class="dg" title="Görsel ekle (el yazısı, fotoğraf…)" style="cursor:pointer">📎<input type="file" id="gorselSec" accept="image/*" hidden></label>
      <textarea id="mesaj" rows="1" placeholder="Görevinizi yazın… (Enter: gönder, Shift+Enter: yeni satır)"></textarea>
      <button class="dg ana" id="gonder">Gönder</button>
    </div>`;
  $("#hazirla").value = sessionStorage.getItem("hazirla") || "";
  mesajlariCiz();
  const ta = $("#mesaj");
  ta.oninput = () => { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight, 220) + "px"; };
  ta.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); gonder(); } };
  $("#gonder").onclick = gonder;
  $("#hedef").onchange = () => sessionStorage.setItem("hedef", $("#hedef").value);
  $("#hazirla").onchange = () => sessionStorage.setItem("hazirla", $("#hazirla").value);
  $("#yeniSohbet").onclick = () => { konusma = []; konusmaKaydet(); mesajlariCiz(); };
  $("#karsilastirAc").onclick = () => karsilastirPenceresi(hedefler);
  $("#gorselSec").onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    if (f.size > 4e6) return bildir("Görsel 4 MB'tan küçük olmalı", true);
    ekGorsel = await new Promise((r) => { const o = new FileReader(); o.onload = () => r(o.result); o.readAsDataURL(f); });
    $("#ekOnizleme").hidden = false; $("#ekOnizleme").innerHTML = `📎 ${esc(f.name)} eklendi · <a href="#" id="ekKaldir">kaldır</a>`;
    $("#ekKaldir").onclick = (ev) => { ev.preventDefault(); ekGorsel = null; $("#ekOnizleme").hidden = true; };
  };
  ta.focus();
}

function metaHtml(m) {
  if (!m) return "";
  const gercek = (m.denemeler || []).filter((d) => d.kod || d.sureMs);
  return `<div class="msj-meta"><span>yol: <b>${esc(m.yol || "-")}</b>${m.neden ? " (" + esc(m.neden) + ")" : ""}</span>
    ${m.saglayici ? `<span>cevap: <b>${esc(m.saglayici)}</b> · ${esc(m.model)}</span>` : ""}
    ${m.sureMs ? `<span>${sure(m.sureMs)}</span>` : ""}
    ${gercek.length > 1 ? `<span class="rozet r-karisik" title="${esc(gercek.map((d) => d.saglayici + ": " + d.sonuc).join("\n"))}">yedeğe geçildi</span>` : ""}</div>
    ${m.hazirlananIstem ? `<details><summary>Hazırlanan istem (${esc(m.hazirlayan)})</summary><pre><code>${esc(m.hazirlananIstem)}</code></pre></details>` : ""}`;
}

function mesajHtml(m) {
  if (m.tur === "karsilastir")
    return `<div class="karsilastir">${m.cevaplar.map((c) => `<div class="msj yz ${c.hata ? "hata" : ""}"><div class="kucuk" style="margin-bottom:6px"><b>${esc(c.hedef)}</b></div>${c.hata ? esc(c.hata) : md(c.metin)}${metaHtml(c.meta)}</div>`).join("")}</div>`;
  if (m.role === "user") {
    const metin = typeof m.content === "string" ? m.content : m.content.find((p) => p.type === "text")?.text || "";
    const gorsel = Array.isArray(m.content) ? m.content.find((p) => p.type === "image_url")?.image_url?.url : null;
    return `<div class="msj kullanici">${esc(metin)}${gorsel ? `<img src="${esc(gorsel)}" alt="">` : ""}</div>`;
  }
  return `<div class="msj yz ${m.hata ? "hata" : ""}${m.yaziyor ? " yaziyor" : ""}">${m.hata ? esc(m.hata) : md(m.content)}${metaHtml(m.meta)}</div>`;
}

function mesajlariCiz() {
  const k = $("#mesajlar"); if (!k) return;
  if (!konusma.length) {
    const ornekler = ["Bir lise öğrencisine fotosentezi 5 maddede anlat.", "Şu cümleyi İngilizceye çevir: Yarın sabah toplantımız var.", "Bir sayının asal olup olmadığını bulan Python kodu yaz ve adım adım açıkla.", "Osmanlı'da medrese eğitimini, dönemlere göre karşılaştırarak derinlemesine analiz et."];
    k.innerHTML = `<div class="oneriler">${ornekler.map((o) => `<button class="dg">${esc(o)}</button>`).join("")}</div>`;
    $$(".oneriler button", k).forEach((b) => (b.onclick = () => { $("#mesaj").value = b.textContent; gonder(); }));
    return;
  }
  k.innerHTML = konusma.map(mesajHtml).join("");
  k.scrollTop = k.scrollHeight;
}

function sohbetGecmisi() {
  return konusma.filter((m) => m.tur !== "karsilastir" && !m.hata && !m.yaziyor).map((m) => ({ role: m.role, content: m.content }));
}

function hazirlaDegeri() { const v = $("#hazirla")?.value; return v === "1" ? true : v === "0" ? false : undefined; }

async function gonder() {
  if (sohbetMeşgul) return;
  const metin = $("#mesaj").value.trim();
  if (!metin && !ekGorsel) return;
  const icerik = ekGorsel ? [{ type: "text", text: metin || "Bu görselde ne var? Yazı varsa aynen yaz." }, { type: "image_url", image_url: { url: ekGorsel } }] : metin;
  konusma.push({ role: "user", content: icerik });
  ekGorsel = null; $("#ekOnizleme").hidden = true; $("#mesaj").value = ""; $("#mesaj").style.height = "auto";
  const cevap = { role: "assistant", content: "", yaziyor: true, meta: null };
  konusma.push(cevap); mesajlariCiz();
  sohbetMeşgul = true; $("#gonder").disabled = true;
  const bas = Date.now();
  try {
    const r = await fetch("/yonetim/api/sohbet", { method: "POST", headers: { Authorization: "Bearer " + oturum.jeton, "Content-Type": "application/json" },
      body: JSON.stringify({ model: $("#hedef").value.trim() || "tura/otomatik", messages: sohbetGecmisi(), stream: true, tura_hazirla: hazirlaDegeri() }) });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw Object.assign(new Error(j?.error?.message || "İstek başarısız (" + r.status + ")"), { meta: j.tura }); }
    if (!(r.headers.get("content-type") || "").includes("event-stream")) {
      const j = await r.json(); cevap.content = j.choices?.[0]?.message?.content || ""; cevap.meta = j.tura;
    } else {
      const okuyucu = r.body.getReader(), coz = new TextDecoder();
      let tampon = "", ciz = 0;
      while (true) {
        const { value, done } = await okuyucu.read(); if (done) break;
        tampon += coz.decode(value, { stream: true });
        let i;
        while ((i = tampon.search(/\r?\n\r?\n/)) >= 0) {
          const blok = tampon.slice(0, i); tampon = tampon.slice(i).replace(/^\r?\n\r?\n/, "");
          const olay = (blok.match(/^event:\s*(.*)$/m) || [])[1];
          const veri = blok.split(/\r?\n/).filter((x) => x.startsWith("data:")).map((x) => x.slice(5).trim()).join("\n");
          if (!veri || veri === "[DONE]") continue;
          try {
            const j = JSON.parse(veri);
            if (olay === "tura") cevap.meta = j;
            else { const t = j.choices?.[0]?.delta?.content || j.choices?.[0]?.delta?.reasoning_content && "" || ""; cevap.content += t; }
          } catch {}
        }
        if (Date.now() - ciz > 80) { ciz = Date.now(); mesajlariCiz(); }
      }
    }
    cevap.content = cevap.content.replace(/<think>[\s\S]*?<\/think>\s*/g, "");
    if (!cevap.content) cevap.content = "(boş cevap)";
  } catch (e) { cevap.hata = e.message; cevap.meta = e.meta; }
  if (cevap.meta) cevap.meta.sureMs = Date.now() - bas;
  cevap.yaziyor = false; sohbetMeşgul = false; $("#gonder").disabled = false;
  konusmaKaydet(); mesajlariCiz();
}

function karsilastirPenceresi(hedefler) {
  const vars = ["tura/genel", "tura/akilli", hedefler.find((h) => h.includes(":")) || "tura/hizli"];
  pencere(`<h2>Karşılaştır</h2><p class="alt">Aynı görevi aynı anda en çok 4 yapay zekâya gönderir; cevaplar yan yana gelir. Hangi işte hangisinin iyi olduğunu görüp yolları ona göre sıralarsınız.</p>
    <textarea id="kMetin" rows="4" placeholder="Görev…">${esc($("#mesaj")?.value || "")}</textarea>
    <div style="display:grid;gap:6px;margin-top:10px">${[0, 1, 2, 3].map((i) => `<input type="text" class="kHedef" list="hedefListe2" value="${esc(vars[i] || "")}" placeholder="boş bırakılabilir">`).join("")}</div>
    <datalist id="hedefListe2">${hedefler.map((h) => `<option value="${esc(h)}">`).join("")}</datalist>
    <div class="satir" style="margin-top:14px;justify-content:flex-end"><button class="dg" data-kapat>Vazgeç</button><button class="dg ana" id="kGonder">Gönder</button></div>`);
  $("#kGonder").onclick = async () => {
    const metin = $("#kMetin").value.trim(); if (!metin) return;
    const hedefLer = $$(".kHedef").map((x) => x.value.trim()).filter(Boolean);
    $("#perde").hidden = true;
    const kayit = { tur: "karsilastir", cevaplar: hedefLer.map((h) => ({ hedef: h, metin: "…", meta: null })) };
    konusma.push({ role: "user", content: metin }, kayit); mesajlariCiz();
    await Promise.all(hedefLer.map(async (h, i) => {
      const bas = Date.now(), c = kayit.cevaplar[i];
      try {
        const r = await fetch("/yonetim/api/sohbet", { method: "POST", headers: { Authorization: "Bearer " + oturum.jeton, "Content-Type": "application/json" },
          body: JSON.stringify({ model: h, messages: [{ role: "user", content: metin }], tura_hazirla: hazirlaDegeri() }) });
        const j = await r.json();
        if (!r.ok) throw new Error(j?.error?.message || r.status);
        c.metin = (j.choices?.[0]?.message?.content || "(boş)").replace(/<think>[\s\S]*?<\/think>\s*/g, ""); c.meta = { ...j.tura, sureMs: Date.now() - bas };
      } catch (e) { c.hata = e.message; }
      mesajlariCiz();
    }));
    konusmaKaydet();
  };
}

// ——— Modeller (katalog) ———
let mFiltre = { ara: "", tur: "hepsi", sirket: "" };
async function modeller() {
  const [l, d] = await Promise.all([api("katalog"), api("durum")]);
  const yeniSinir = Date.now() - 14 * 86400e3;
  const yeniMi = (m) => m.ilkGorulme > yeniSinir || (m.olusturma || 0) > yeniSinir;
  const sirketler = [...new Set(l.map((m) => m.sirket))].sort();
  const ciz = () => {
    const a = mFiltre.ara.toLowerCase();
    let f = l.filter((m) => (!a || (m.ad + " " + m.id).toLowerCase().includes(a)) && (!mFiltre.sirket || m.sirket === mFiltre.sirket)
      && (mFiltre.tur === "hepsi" || (mFiltre.tur === "ucretsiz" && m.ucretsiz) || (mFiltre.tur === "yeni" && yeniMi(m)) || (mFiltre.tur === "gorsel" && m.gorsel)));
    f.sort((x, y) => (y.olusturma || 0) - (x.olusturma || 0));
    const toplam = f.length; f = f.slice(0, 300);
    $("#mTablo").innerHTML = f.map((m) => `<tr><td><div class="ad">${esc(m.ad)}</div><code class="soluk kucuk">${esc(m.id)}</code></td><td>${esc(m.sirket)}</td>
      <td class="sag">${m.baglam ? Math.round(m.baglam / 1000) + "K" : "-"}</td>
      <td class="sag">${m.ucretsiz ? `<span class="rozet r-ucretsiz">ücretsiz</span>` : m.girdi != null ? `$${m.girdi} / $${m.cikti}` : "-"}</td>
      <td>${yeniMi(m) ? `<span class="rozet r-yeni">yeni</span> ` : ""}${m.gorsel ? `<span class="rozet r-gorsel">görsel</span>` : ""}</td>
      <td class="sag"><button class="dg kucuk" data-ekle="${esc(m.id)}">Yola ekle</button></td></tr>`).join("") || `<tr><td colspan="6" class="soluk">Sonuç yok.</td></tr>`;
    $("#mSayi").textContent = toplam > 300 ? `${toplam} modelden ilk 300` : `${toplam} model`;
    $$("[data-ekle]").forEach((b) => (b.onclick = () => yolaEklePenceresi("openrouter", b.dataset.ekle)));
  };
  $("#icerik").innerHTML = `
    <div class="ust"><div><h1>Modeller</h1>
      <p class="alt">Piyasadaki modellerin listesi (OpenRouter kataloğu: OpenAI, Google, Anthropic, Meta, DeepSeek, Qwen, Mistral, xAI…). Her gün 06:00'da kendiliğinden kontrol edilir; yeni model çıkınca bildirim gelir. Buradaki her model OpenRouter anahtarıyla hemen kullanılabilir; ucuz ya da ücretsiz olanları doğrudan sağlayıcıdan da bağlayabilirsiniz.</p></div>
      <div style="text-align:right"><button class="dg ana" id="kontrolEt">Şimdi kontrol et</button><div class="kucuk soluk" style="margin-top:6px">Son kontrol: ${d.sonKontrol ? onceki(d.sonKontrol) : "hiç"}</div></div></div>
    ${l.length ? "" : `<div class="uyari">Katalog henüz yüklenmedi. “Şimdi kontrol et”e basın (anahtar gerekmez).</div>`}
    <div class="satir" style="margin-bottom:12px">
      <input type="text" id="mAra" placeholder="Ara: gemini, claude, qwen…" value="${esc(mFiltre.ara)}" style="width:240px">
      <div class="sekmeler" style="margin:0">${[["hepsi", "Tümü"], ["ucretsiz", "Ücretsiz"], ["yeni", "Yeni (14 gün)"], ["gorsel", "Görsel okuyan"]].map(([k, a]) => `<button class="dg ${mFiltre.tur === k ? "secili" : ""}" data-mt="${k}">${a}</button>`).join("")}</div>
      <select id="mSirket"><option value="">Bütün şirketler</option>${sirketler.map((x) => `<option ${x === mFiltre.sirket ? "selected" : ""}>${esc(x)}</option>`).join("")}</select>
      <span class="ara"></span><span class="kucuk soluk" id="mSayi"></span></div>
    <div class="kart"><table class="model-tablo"><thead><tr><th>Model</th><th>Şirket</th><th class="sag">Bağlam</th><th class="sag">Fiyat ($/1M girdi/çıktı)</th><th></th><th></th></tr></thead><tbody id="mTablo"></tbody></table></div>`;
  ciz();
  $("#mAra").oninput = (e) => { mFiltre.ara = e.target.value; ciz(); };
  $("#mSirket").onchange = (e) => { mFiltre.sirket = e.target.value; ciz(); };
  $$("[data-mt]").forEach((b) => (b.onclick = () => { mFiltre.tur = b.dataset.mt; modeller(); }));
  $("#kontrolEt").onclick = async (e) => {
    e.target.disabled = true; e.target.textContent = "Kontrol ediliyor…";
    try {
      const r = await api("kontrol", "POST", {});
      bildir(`Katalog: ${r.katalog?.toplam ?? "?"} model${r.katalog?.yeni ? ", " + r.katalog.yeni + " yeni" : ""} · ${r.bildirimler} bildirim${r.hatalar.length ? " · " + r.hatalar.length + " hata" : ""}`, !!r.hatalar.length && !r.katalog);
      modeller();
    } catch (err) { bildir(err.message, true); e.target.disabled = false; e.target.textContent = "Şimdi kontrol et"; }
  };
}

async function yolaEklePenceresi(saglayici, model) {
  const yl = (await api("yollar")).filter((y) => y.tur === "sohbet");
  pencere(`<h2>Yola ekle</h2><p class="alt"><code>${esc(saglayici)}:${esc(model)}</code> hangi yola eklensin?</p>
    <div class="satir">${yl.map((y) => `<label class="dg" style="cursor:pointer"><input type="radio" name="yy" value="${esc(y.ad)}"> tura/${esc(y.ad)}</label>`).join("")}</div>
    <label class="satir kucuk" style="margin-top:10px"><input type="checkbox" id="yBasa"> Listenin başına koy (önce bu denensin)</label>
    <div class="satir" style="margin-top:14px;justify-content:flex-end"><button class="dg" data-kapat>Vazgeç</button><button class="dg ana" id="yEkle">Ekle</button></div>`);
  $("#yEkle").onclick = async () => {
    const ad = $('input[name="yy"]:checked')?.value; if (!ad) return bildir("Bir yol seçin", true);
    const tum = await api("yollar"); const y = tum.find((x) => x.ad === ad);
    const adim = { saglayici, model };
    if ($("#yBasa").checked) y.adimlar.unshift(adim); else y.adimlar.push(adim);
    await dene(() => api("yollar", "PUT", tum), `tura/${ad} yoluna eklendi`);
    $("#perde").hidden = true;
  };
}

// ——— Bildirimler ———
async function bildirimler() {
  const l = await api("bildirimler");
  sayaciGuncelle(l.filter((b) => !b.okundu).length);
  $("#icerik").innerHTML = `<div class="ust"><div><h1>Bildirimler</h1><p class="alt">Yeni çıkan modeller, sağlayıcılara gelen ya da kaldırılan modeller ve yollardaki sorunlar. Ayarlar'dan telefonunuza da gönderilebilir.</p></div>
    <button class="dg" id="hepsiOkundu">Tümünü okundu say</button></div>
    ${l.map((b) => `<div class="kart bildirim ${b.okundu ? "" : "okunmamis"}" data-bid="${b.id}" style="margin-bottom:10px">
      <div class="ust"><h3>${esc(b.baslik)}</h3><span class="kucuk soluk">${saat(b.zaman)}</span></div><pre>${esc(b.metin)}</pre></div>`).join("") || `<div class="kart bos">Henüz bildirim yok. Modeller › Şimdi kontrol et.</div>`}`;
  $("#hepsiOkundu").onclick = () => dene(() => api("bildirimler/hepsi", "POST", {})).then(bildirimler);
  $$("[data-bid].okunmamis").forEach((k) => (k.onclick = () => api("bildirimler/" + k.dataset.bid, "POST", {}).then(bildirimler)));
}

// ——— Kullanım ———
async function kullanim() {
  const l = await api("kullanim");
  const gunler = {};
  for (let i = 13; i >= 0; i--) gunler[new Date(Date.now() + 3 * 3600e3 - i * 86400e3).toISOString().slice(0, 10)] = 0;
  const uyg = {}, sag = {};
  for (const r of l) {
    if (r.gun in gunler) gunler[r.gun] += r.istek;
    (uyg[r.uygulama] ||= { istek: 0, basarili: 0, yedege: 0 });
    uyg[r.uygulama].istek += r.istek; uyg[r.uygulama].basarili += r.basarili; uyg[r.uygulama].yedege += r.yedege;
    if (r.saglayici !== "-") sag[r.saglayici] = (sag[r.saglayici] || 0) + r.basarili;
  }
  const enCok = Math.max(1, ...Object.values(gunler));
  const tablo = (o, sutunlar) => Object.entries(o).sort((a, b) => (b[1].istek ?? b[1]) - (a[1].istek ?? a[1])).map(([k, v]) => `<tr><td>${esc(k)}</td>${sutunlar(v)}</tr>`).join("") || `<tr><td class="soluk" colspan="4">Veri yok.</td></tr>`;
  $("#icerik").innerHTML = `<h1>Kullanım</h1><p class="alt">Son 14 gün. Sayaçlar Türkiye saatiyle gece yarısı sıfırlanır.</p>
    <div class="kart"><h2>Günlük istek</h2><div class="cubuklar" style="margin-bottom:24px">${Object.entries(gunler).map(([g, n]) => `<div style="height:${Math.max(2, (n / enCok) * 100)}%" title="${g}: ${n}"><b>${n || ""}</b><span>${g.slice(8)}.${g.slice(5, 7)}</span></div>`).join("")}</div></div>
    <div class="izgara bolum">
      <div class="kart"><h2>Uygulamalara göre</h2><table><thead><tr><th>Uygulama</th><th class="sag">İstek</th><th class="sag">Başarılı</th><th class="sag">Yedeğe geçilen</th></tr></thead><tbody>
        ${tablo(uyg, (v) => `<td class="sag">${v.istek}</td><td class="sag">${v.basarili}</td><td class="sag">${v.yedege}</td>`)}</tbody></table></div>
      <div class="kart"><h2>Cevap veren sağlayıcılar</h2><table><thead><tr><th>Sağlayıcı</th><th class="sag">Başarılı cevap</th></tr></thead><tbody>
        ${tablo(sag, (v) => `<td class="sag">${v}</td>`)}</tbody></table></div>
    </div>`;
}

async function kayitlar() {
  const l = await api("kayitlar");
  $("#icerik").innerHTML = `<h1>Kayıtlar</h1>
    <p class="alt">Son ${l.length} istek. Yalnızca hangi uygulamanın, hangi yolla, hangi sağlayıcıdan, ne kadar sürede cevap aldığı tutulur. Mesajlar, belgeler, sesler ve cevaplar hiçbir yere kaydedilmez.</p>
    <div class="kart">${kayitTablosu(l)}</div>`;
}

// ——— Ayarlar ———
async function ayarlar() {
  const [a, yl] = await Promise.all([api("ayarlar"), api("yollar")]);
  const sec = (tur, deger, otomatik) => (otomatik ? `<option value="otomatik" ${deger === "otomatik" ? "selected" : ""}>tura/otomatik (önerilen)</option>` : "") +
    yl.filter((y) => y.tur === tur).map((y) => `<option value="${esc(y.ad)}" ${y.ad === deger ? "selected" : ""}>tura/${esc(y.ad)}</option>`).join("");
  $("#icerik").innerHTML = `<h1>Ayarlar</h1><p class="alt">Değişiklikler hemen kaydedilir ve birkaç saniye içinde bütün sunuculara yayılır.</p>
    <div class="izgara">
      <div class="kart"><h2>Varsayılan yollar</h2>
        <p class="kucuk soluk" style="margin-top:0">Uygulama yol belirtmezse ya da tanınmayan bir model adı gönderirse.</p>
        <div style="display:grid;gap:10px">
          <label class="alan">Sohbet<select id="vSohbet">${sec("sohbet", a.varsayilanSohbet, true)}</select></label>
          <label class="alan">Sesten yazıya<select id="vSes">${sec("ses", a.varsayilanSes)}</select></label>
          <label class="alan">Gömme<select id="vGomme">${sec("gomme", a.varsayilanGomme)}</select></label>
        </div></div>
      <div class="kart"><h2>Akıllı yönlendirme</h2>
        <label class="satir" style="justify-content:space-between;margin:4px 0 10px">Zor işlerde istemi önce hazırla <span class="anah"><input type="checkbox" id="aHazirla" ${a.istemHazirla ? "checked" : ""}><span></span></span></label>
        <p class="kucuk soluk" style="margin-top:0;line-height:1.5">İş <code>akilli</code> yoluna gidecekse, önce daha ucuz bir model görevi rol, bağlam, amaç, adımlar ve çıktı biçimiyle yeniden yazar; sonra güçlü modele gönderilir. Kullanıcının özgün mesajı da eklenir, bilgi kaybolmaz.</p>
        <label class="alan">İstemi hazırlayan yol<select id="aHazirlayici">${yl.filter((y) => y.tur === "sohbet").map((y) => `<option value="${esc(y.ad)}" ${y.ad === a.hazirlayiciYol ? "selected" : ""}>tura/${esc(y.ad)}</option>`).join("")}</select></label>
      </div>
      <div class="kart"><h2>Bildirimler</h2>
        <p class="kucuk soluk" style="margin-top:0;line-height:1.5">Yeni model çıkınca telefonunuza haber gelsin: <b>ntfy</b> uygulamasını kurun (Play Store), kendinize tahmin edilmesi zor bir konu adı seçin ve aşağıya <code>https://ntfy.sh/konu-adiniz</code> yazın. Discord ya da Slack webhook adresi de olur.</p>
        <div class="satir"><input type="text" id="aBildirim" class="ara" placeholder="https://ntfy.sh/tura-anahtar-…" value="${esc(a.bildirimAdresi || "")}"><button class="dg" id="bildirimDene">Deneme gönder</button></div>
      </div>
      <div class="kart"><h2>Koruma</h2>
        <div style="display:grid;gap:10px">
          <label class="alan">Bir ağdan (IP) günde en çok yeni cihaz<input type="number" id="aIp" value="${a.ipCihazGunluk}" min="0"></label>
          <label class="alan">Bir cihazdan dakikada en çok istek<input type="number" id="aDk" value="${a.cihazDakika}" min="0"></label>
          <label class="alan">Sağlayıcının ilk yanıtı için bekleme (sn)<input type="number" id="aIlk" value="${a.ilkYanitSn}" min="10" max="300"></label>
        </div></div>
      <div class="kart"><h2>Yedek</h2>
        <p class="kucuk soluk" style="margin-top:0;line-height:1.5">Bütün sağlayıcılar, anahtarlar, yollar ve uygulamalar. Dosya <b>bu tarayıcıda</b> parolanızla şifrelenir (PBKDF2 600.000 tur + AES-256-GCM); parolasız açılmaz.</p>
        <div class="satir"><input type="password" id="yParola" placeholder="Yedek parolası (en az 10)" class="ara" autocomplete="new-password"><button class="dg ana" id="yAl">Yedek al</button></div>
        <div class="satir" style="margin-top:10px"><input type="file" id="yDosya" accept=".turaanahtar" class="ara kucuk"></div>
        <div class="satir" style="margin-top:6px"><input type="password" id="yParola2" placeholder="Yedeğin parolası" class="ara"><label class="kucuk satir" style="gap:4px"><input type="checkbox" id="yBirlestir" checked> Birleştir</label><button class="dg" id="yYukle">Geri yükle</button></div>
      </div>
      <div class="kart"><h2>Güvenlik</h2>
        <ul class="kucuk" style="padding-left:18px;line-height:1.7;margin:0">
          <li>Sağlayıcı anahtarları sunucuda <b>AES-256-GCM</b> ile şifreli; şifre anahtarı Cloudflare gizli değişkeninde (<code>KASA_ANAHTARI</code>).</li>
          <li>Uygulamalar gerçek anahtarları hiç görmez. Gömülü anahtar yalnızca cihaz jetonu almaya yarar.</li>
          <li>Her cihazın günlük ve dakikalık hakkı, her ağın günlük kayıt sınırı var. Kötüye kullanan cihaz tek tıkla kapatılır.</li>
          <li>Panel parolayla açılır; 15 dakikada 10 yanlış denemeden sonra kilitlenir. Oturum 12 saat sürer.</li>
          <li>Mesajlar, belgeler ve sesler kaydedilmez; yalnızca sağlayıcıya iletilir.</li>
        </ul></div>
    </div>`;
  const kaydet = () => dene(() => api("ayarlar", "PUT", { varsayilanSohbet: $("#vSohbet").value, varsayilanSes: $("#vSes").value, varsayilanGomme: $("#vGomme").value,
    ipCihazGunluk: +$("#aIp").value, cihazDakika: +$("#aDk").value, ilkYanitSn: +$("#aIlk").value,
    istemHazirla: $("#aHazirla").checked, hazirlayiciYol: $("#aHazirlayici").value, bildirimAdresi: $("#aBildirim").value.trim() }), "Kaydedildi");
  $$("#vSohbet,#vSes,#vGomme,#aIp,#aDk,#aIlk,#aHazirla,#aHazirlayici,#aBildirim").forEach((e) => (e.onchange = kaydet));
  $("#bildirimDene").onclick = async () => { await kaydet(); await dene(() => api("bildirim-dene", "POST", {}), "Deneme bildirimi gönderildi"); };
  $("#yAl").onclick = async () => {
    const parola = $("#yParola").value;
    if (parola.length < 10) return bildir("Parola en az 10 karakter olmalı", true);
    const veri = await dene(() => api("yedek/al", "POST", {}));
    const dosya = await yedekSifrele(parola, JSON.stringify(veri));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([dosya])); a.download = "TURA-Anahtar-Bulut-yedek-" + new Date().toISOString().slice(0, 10) + ".turaanahtar"; a.click();
    $("#yParola").value = ""; bildir("Yedek indirildi");
  };
  $("#yYukle").onclick = async () => {
    const f = $("#yDosya").files[0]; if (!f) return bildir("Önce yedek dosyasını seçin", true);
    let veri;
    try { veri = JSON.parse(await yedekCoz($("#yParola2").value, new Uint8Array(await f.arrayBuffer()))); }
    catch { return bildir("Parola yanlış ya da dosya bozuk", true); }
    if (!$("#yBirlestir").checked && !confirm("Birleştirme kapalı: mevcut her şey yedektekiyle değişecek. Devam?")) return;
    await dene(() => api("yedek/yukle", "POST", { veri, birlestir: $("#yBirlestir").checked }), "Yedek yüklendi");
    $("#yParola2").value = "";
  };
}

const BASLIK = new TextEncoder().encode("TURABULUT1\n");
async function yedekAnahtari(parola, tuz) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(parola), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: tuz, iterations: 600000 }, k, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function yedekSifrele(parola, metin) {
  const tuz = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const s = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await yedekAnahtari(parola, tuz), new TextEncoder().encode(metin)));
  const out = new Uint8Array(BASLIK.length + 28 + s.length);
  out.set(BASLIK); out.set(tuz, BASLIK.length); out.set(iv, BASLIK.length + 16); out.set(s, BASLIK.length + 28);
  return out;
}
async function yedekCoz(parola, b) {
  const o = BASLIK.length;
  if (new TextDecoder().decode(b.slice(0, o)) !== "TURABULUT1\n") throw new Error("biçim");
  const acik = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b.slice(o + 16, o + 28) }, await yedekAnahtari(parola, b.slice(o, o + 16)), b.slice(o + 28));
  return new TextDecoder().decode(acik);
}

// ——— başlat ———
if (oturum) { document.body.classList.remove("girissiz"); git("ozet"); }
else girisEkrani();
