// TURA YZ istemcisi — TURA Anahtar'a (bulut ya da bu bilgisayar) bağlanan küçük kitaplık.
// Tarayıcıda, Capacitor'da, Electron'da ve Node 18+'da çalışır. Bağımlılık yok.
//
// Bulut (uygulamalara gömülen tek anahtar):
//   const yz = new TuraYZ({ adres: "https://tura-anahtar.….workers.dev/v1", uygulamaAnahtari: "tura_ua_…" });
//   const cevap = await yz.sohbet("Merhaba");          // iş otomatik seçilir
// Bu bilgisayardaki TURA Anahtar:
//   const yz = await TuraYZ.bul();                      // masaüstünde jeton gerekmez
//
// Nahle · TURA Anahtar 0.2

export class TuraHata extends Error {
  constructor(mesaj, kod, tip, ayrinti) {
    super(mesaj);
    this.name = "TuraHata";
    this.kod = kod;       // HTTP durum kodu (0: TURA Anahtar'a ulaşılamadı)
    this.tip = tip;       // "calismiyor", "tura_jeton", "tura_saglayici_yok", …
    this.ayrinti = ayrinti;
  }
}

const VARSAYILAN_ADRES = "http://127.0.0.1:42790/v1";

export class TuraYZ {
  /**
   * @param {{adres?: string, jeton?: string, yol?: string, zamanAsimiMs?: number}} s
   */
  /**
   * @param {{adres?: string, jeton?: string, uygulamaAnahtari?: string, yol?: string, zamanAsimiMs?: number,
   *          depo?: {getItem(k:string): string|null|Promise<string|null>, setItem(k:string, v:string): any, removeItem(k:string): any}}} s
   *   uygulamaAnahtari: bulut panelinden alınan gömülü anahtar (tura_ua_…). Verilirse cihaz jetonu kendiliğinden alınır.
   *   depo: cihaz jetonunun saklanacağı yer (varsayılan: localStorage; Capacitor'da Preferences önerilir).
   */
  constructor(s = {}) {
    this.adres = (s.adres || VARSAYILAN_ADRES).replace(/\/+$/, "");
    this.jeton = s.jeton || "";
    this.uygulamaAnahtari = s.uygulamaAnahtari || "";
    this.depo = s.depo || (typeof localStorage !== "undefined" ? localStorage : bellekDepo());
    this.yol = s.yol || "otomatik";
    this.zamanAsimiMs = s.zamanAsimiMs ?? 180_000;
    /** Son isteğe hangi sağlayıcının cevap verdiği (bilgi amaçlı; uygulamanın bilmesi gerekmez). */
    this.son = null;
  }

  /**
   * TURA Anahtar'ı bulur. Node/Electron ana sürecinde jeton verilmezse
   * %APPDATA%\TURA Anahtar\baglanti.json dosyasından okur.
   * Çalışmıyorsa null döner (uygulama kendi eski yoluna dönebilir).
   */
  static async bul(s = {}) {
    let { adres, jeton } = s;
    if (!jeton && TuraYZ.nodeMu()) {
      const b = await TuraYZ.baglantiDosyasi();
      if (b) { adres = adres || b.adres; jeton = b.jeton; }
    }
    const yz = new TuraYZ({ ...s, adres, jeton });
    return (await yz.hazirMi()) && yz.jeton ? yz : null;
  }

  static nodeMu() {
    return typeof process !== "undefined" && !!process.versions?.node && typeof window === "undefined";
  }

  static async baglantiDosyasi() {
    try {
      const fsAdi = "node:fs/promises", yolAdi = "node:path", osAdi = "node:os";
      const [fs, path, os] = await Promise.all([import(/* @vite-ignore */ fsAdi), import(/* @vite-ignore */ yolAdi), import(/* @vite-ignore */ osAdi)]);
      const adaylar = [];
      if (process.env.APPDATA) adaylar.push(path.join(process.env.APPDATA, "TURA Anahtar", "baglanti.json"));
      adaylar.push(path.join(os.homedir(), ".config", "tura-anahtar", "baglanti.json"));
      adaylar.push(path.join(os.homedir(), "Library", "Application Support", "tura-anahtar", "baglanti.json"));
      for (const a of adaylar) {
        try { return JSON.parse(await fs.readFile(a, "utf8")); } catch {}
      }
    } catch {}
    return null;
  }

  /** TURA Anahtar çalışıyor mu? (jeton gerekmez) */
  async hazirMi() {
    for (const u of [this.adres + "/tura/saglik", this.adres.replace(/\/v1$/, "") + "/tura/saglik"]) {
      try {
        const r = await fetch(u, { signal: AbortSignal.timeout(this.adres.includes("127.0.0.1") ? 1500 : 6000) });
        if (r.ok && String((await r.json()).ad || "").startsWith("TURA Anahtar")) return true;
      } catch {}
    }
    return false;
  }

  get #depoAnahtari() { return "tura-yz:" + this.adres + ":" + this.uygulamaAnahtari.slice(-6); }

  /** Gömülü uygulama anahtarıyla bu cihaza özel jeton alır (bir kez; sonra depodan okunur). */
  async #jetonHazirla(yenile = false) {
    if (!this.uygulamaAnahtari || (this.jeton && !yenile)) return;
    if (!yenile) {
      const kayitli = await this.depo.getItem(this.#depoAnahtari);
      if (kayitli) { this.jeton = kayitli; return; }
    }
    let cihaz = await this.depo.getItem("tura-yz-cihaz");
    if (!cihaz) {
      const b = crypto.getRandomValues(new Uint8Array(18));
      cihaz = btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      await this.depo.setItem("tura-yz-cihaz", cihaz);
    }
    let r;
    try {
      r = await fetch(this.adres + "/tura/cihaz", {
        method: "POST", headers: { Authorization: "Bearer " + this.uygulamaAnahtari, "Content-Type": "application/json" },
        body: JSON.stringify({ cihaz }), signal: AbortSignal.timeout(15000),
      });
    } catch (e) { throw new TuraHata("Yapay zekâ sunucusuna ulaşılamıyor (internet?).", 0, "calismiyor", e); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new TuraHata(j?.error?.message || "Cihaz kaydı olmadı (" + r.status + ")", r.status, j?.error?.type);
    this.jeton = j.jeton;
    await this.depo.setItem(this.#depoAnahtari, j.jeton);
  }

  async #istek(yol, govde, sinyal, cokParcali = false, ikinci = false) {
    await this.#jetonHazirla();
    const zaman = AbortSignal.timeout(this.zamanAsimiMs);
    const signal = sinyal ? AbortSignal.any([sinyal, zaman]) : zaman;
    let r;
    try {
      r = await fetch(this.adres + yol, {
        method: govde === undefined ? "GET" : "POST",
        headers: { Authorization: "Bearer " + this.jeton, ...(cokParcali || govde === undefined ? {} : { "Content-Type": "application/json" }) },
        body: govde === undefined ? undefined : cokParcali ? govde : JSON.stringify(govde),
        signal,
      });
    } catch (e) {
      if (e?.name === "AbortError" || e?.name === "TimeoutError") throw new TuraHata(sinyal?.aborted ? "İptal edildi" : "Zaman aşımı", 0, sinyal?.aborted ? "iptal" : "zaman_asimi");
      throw new TuraHata(this.adres.includes("127.0.0.1") ? "TURA Anahtar çalışmıyor ya da ulaşılamıyor." : "Yapay zekâ sunucusuna ulaşılamıyor (internet?).", 0, "calismiyor", e);
    }
    this.son = { saglayici: r.headers.get("X-Tura-Saglayici"), model: r.headers.get("X-Tura-Model"), yol: r.headers.get("X-Tura-Yol"),
      deneme: +(r.headers.get("X-Tura-Deneme") || 0), kalan: r.headers.get("X-Tura-Kalan") == null ? null : +r.headers.get("X-Tura-Kalan") };
    if (!r.ok) {
      let j = {};
      try { j = await r.json(); } catch {}
      if (r.status === 401 && j?.error?.type === "tura_cihaz" && this.uygulamaAnahtari && !ikinci) {
        await this.depo.removeItem(this.#depoAnahtari);
        await this.#jetonHazirla(true);
        return this.#istek(yol, govde, sinyal, cokParcali, true);
      }
      throw new TuraHata(j?.error?.message || "Yapay zekâ isteği başarısız (" + r.status + ")", r.status, j?.error?.type || j?.error?.code, j?.error);
    }
    return r;
  }

  /**
   * Sohbet / metin üretimi.
   * @param {string | Array<{role: string, content: any}>} girdi  Düz metin ya da OpenAI biçiminde mesajlar
   * @param {{yol?: string, model?: string, sistem?: string, parca?: (t: string) => void, sinyal?: AbortSignal, [k: string]: any}} s
   *   yol: "genel" | "hizli" | "akilli" | "yerel" | kendi yolunuz.  model: doğrudan "groq:…" gibi (yolun yerine).
   *   parca verilirse cevap geldikçe parça parça çağrılır. Diğer alanlar (temperature, max_tokens, tools…) aynen iletilir.
   * @returns {Promise<string>} cevabın tamamı
   */
  async sohbet(girdi, s = {}) {
    const { yol, model, sistem, parca, sinyal, ...diger } = s;
    let mesajlar = typeof girdi === "string" ? [{ role: "user", content: girdi }] : girdi;
    if (sistem) mesajlar = [{ role: "system", content: sistem }, ...mesajlar];
    const govde = { ...diger, model: model || "tura/" + (yol || this.yol), messages: mesajlar };
    if (!parca) {
      const j = await (await this.#istek("/chat/completions", govde, sinyal)).json();
      this.sonYanit = j;
      return j.choices?.[0]?.message?.content ?? "";
    }
    govde.stream = true;
    const r = await this.#istek("/chat/completions", govde, sinyal);
    let tum = "";
    try {
      for await (const olay of sseOku(r.body)) {
        if (olay === "[DONE]") break;
        try {
          const j = JSON.parse(olay);
          if (j.error) throw new TuraHata(j.error.message || "Akış hatası", 502, "akis");
          const t = j.choices?.[0]?.delta?.content;
          if (t) { tum += t; parca(t); }
        } catch (e) { if (e instanceof TuraHata) throw e; }
      }
    } catch (e) {
      if (e instanceof TuraHata) throw e;
      if (sinyal?.aborted) throw new TuraHata("İptal edildi", 0, "iptal");
      throw new TuraHata("Akış yarıda kesildi", 0, "akis", e);
    }
    return tum;
  }

  /** Akışı async iterator olarak verir: for await (const t of yz.akis("…")) … */
  async *akis(girdi, s = {}) {
    const kuyruk = []; let bitti = false, hata = null, uyan;
    const p = this.sohbet(girdi, { ...s, parca: (t) => { kuyruk.push(t); uyan?.(); } })
      .catch((e) => (hata = e)).finally(() => { bitti = true; uyan?.(); });
    while (true) {
      if (kuyruk.length) { yield kuyruk.shift(); continue; }
      if (bitti) break;
      await new Promise((r) => (uyan = r)); uyan = null;
    }
    await p;
    if (hata) throw hata;
  }

  /**
   * Sesten yazıya (Whisper).
   * @param {Blob | Uint8Array | ArrayBuffer} ses
   * @param {{dil?: string, istem?: string, dosyaAdi?: string, yol?: string, model?: string, sinyal?: AbortSignal}} s
   */
  async yaziyaCevir(ses, s = {}) {
    const f = new FormData();
    const blob = ses instanceof Blob ? ses : new Blob([ses]);
    f.append("file", blob, s.dosyaAdi || (blob.type.includes("webm") ? "ses.webm" : blob.type.includes("mp4") ? "ses.m4a" : "ses.wav"));
    f.append("model", s.model || "tura/" + (s.yol || "ses"));
    if (s.dil) f.append("language", s.dil);
    if (s.istem) f.append("prompt", s.istem);
    f.append("response_format", "json");
    const j = await (await this.#istek("/audio/transcriptions", f, s.sinyal, true)).json();
    return j.text ?? "";
  }

  /**
   * Görsel okuma: el yazısı, fotoğraf, taranmış sayfa. Otomatik yolda görsel içeren istek "gorsel" yoluna gider.
   * @param {string | Blob} resim  data: URL'si, https adresi ya da Blob
   * @param {string} istem  Ne yapılsın? ("Bu el yazısını aynen yaz.")
   */
  async gorselOku(resim, istem = "Bu görseldeki yazıyı aynen yaz.", s = {}) {
    let url = resim;
    if (typeof Blob !== "undefined" && resim instanceof Blob) {
      const b = new Uint8Array(await resim.arrayBuffer());
      let ikili = "";
      for (let i = 0; i < b.length; i += 0x8000) ikili += String.fromCharCode(...b.subarray(i, i + 0x8000));
      url = "data:" + (resim.type || "image/png") + ";base64," + btoa(ikili);
    }
    return this.sohbet([{ role: "user", content: [{ type: "text", text: istem }, { type: "image_url", image_url: { url } }] }], s);
  }

  /**
   * Metin gömme (embedding).
   * @param {string | string[]} metin
   * @returns {Promise<number[] | number[][]>} tek metin için tek vektör, dizi için vektör dizisi
   */
  async gomme(metin, s = {}) {
    const j = await (await this.#istek("/embeddings", { model: s.model || "tura/" + (s.yol || "gomme"), input: metin }, s.sinyal)).json();
    const v = (j.data || []).map((d) => d.embedding);
    return Array.isArray(metin) ? v : v[0];
  }

  /** Kullanılabilir yollar ve modeller. */
  async modeller() {
    return (await (await this.#istek("/models")).json()).data;
  }
}

function bellekDepo() {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
}

async function* sseOku(govde) {
  const okuyucu = govde.getReader();
  const coz = new TextDecoder();
  let tampon = "";
  try {
    while (true) {
      const { value, done } = await okuyucu.read();
      if (done) break;
      tampon += coz.decode(value, { stream: true });
      let i;
      while ((i = tampon.search(/\r?\n\r?\n/)) >= 0) {
        const blok = tampon.slice(0, i);
        tampon = tampon.slice(i).replace(/^\r?\n\r?\n/, "");
        const veri = blok.split(/\r?\n/).filter((s) => s.startsWith("data:")).map((s) => s.slice(5).trimStart()).join("\n");
        if (veri) yield veri;
      }
    }
  } finally { okuyucu.releaseLock(); }
}

export default TuraYZ;
