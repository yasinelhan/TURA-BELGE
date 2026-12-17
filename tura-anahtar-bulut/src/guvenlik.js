// Şifreleme ve imza yardımcıları (WebCrypto). Bütün gizler tek bir sunucu
// gizinden (KASA_ANAHTARI) HKDF ile türetilir.

const enc = new TextEncoder();
const dec = new TextDecoder();

export function b64u(buf) {
  const b = buf instanceof ArrayBuffer ? new Uint8Array(buf) : buf;
  let s = "";
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function b64uCoz(s) {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  const bin = atob(s);
  const b = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  return b;
}

const ABC = "abcdefghijkmnpqrstuvwxyz23456789";
export function yeniJeton(onek, uzunluk = 32) {
  const b = crypto.getRandomValues(new Uint8Array(uzunluk));
  let s = onek;
  for (const c of b) s += ABC[c % ABC.length];
  return s;
}
export const yeniKimlik = () => b64u(crypto.getRandomValues(new Uint8Array(6)));

export async function ozet(metin) {
  return b64u(await crypto.subtle.digest("SHA-256", enc.encode(metin)));
}

export function esitMi(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const x = enc.encode(a), y = enc.encode(b);
  let fark = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) fark |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return fark === 0;
}

const anahtarOnbellek = new Map();
async function turet(gizli, amac, kullanim) {
  const k = amac + "|" + gizli;
  if (anahtarOnbellek.has(k)) return anahtarOnbellek.get(k);
  if (!gizli || gizli.length < 16) throw new Error("KASA_ANAHTARI ayarlanmamış (wrangler secret put KASA_ANAHTARI)");
  const ham = await crypto.subtle.importKey("raw", enc.encode(gizli), "HKDF", false, ["deriveKey"]);
  const p = crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: enc.encode("TURA Anahtar Bulut"), info: enc.encode(amac) },
    ham,
    kullanim === "aes" ? { name: "AES-GCM", length: 256 } : { name: "HMAC", hash: "SHA-256", length: 256 },
    false,
    kullanim === "aes" ? ["encrypt", "decrypt"] : ["sign", "verify"],
  );
  anahtarOnbellek.set(k, p);
  return p;
}

// Sağlayıcı anahtarlarını depoda şifreli tutmak için
export async function sifrele(gizli, metin) {
  const k = await turet(gizli, "kasa", "aes");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const s = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, enc.encode(metin)));
  const out = new Uint8Array(12 + s.length);
  out.set(iv); out.set(s, 12);
  return b64u(out);
}
export async function coz(gizli, veri) {
  const k = await turet(gizli, "kasa", "aes");
  const b = b64uCoz(veri);
  return dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b.slice(0, 12) }, k, b.slice(12)));
}

// İmzalı jetonlar: "onek.yuk.imza"
export async function imzala(gizli, onek, yuk) {
  const k = await turet(gizli, "imza:" + onek, "hmac");
  const y = b64u(enc.encode(JSON.stringify(yuk)));
  const s = await crypto.subtle.sign("HMAC", k, enc.encode(onek + "." + y));
  return onek + "." + y + "." + b64u(s);
}
export async function imzaDogrula(gizli, onek, jeton) {
  if (typeof jeton !== "string") return null;
  const p = jeton.split(".");
  if (p.length !== 3 || p[0] !== onek || p[1].length > 600) return null;
  try {
    const k = await turet(gizli, "imza:" + onek, "hmac");
    const tamam = await crypto.subtle.verify("HMAC", k, b64uCoz(p[2]), enc.encode(p[0] + "." + p[1]));
    return tamam ? JSON.parse(dec.decode(b64uCoz(p[1]))) : null;
  } catch {
    return null;
  }
}

export function maskele(s) {
  return !s || s.length <= 10 ? "••••" : s.slice(0, 4) + "…" + s.slice(-4);
}
