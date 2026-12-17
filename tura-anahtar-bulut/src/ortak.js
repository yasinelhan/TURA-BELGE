// Ortak yardımcılar

export const SURUM = "0.3.0";

export function json(v, durum = 200, ekBaslik = {}) {
  return new Response(JSON.stringify(v), { status: durum, headers: { "Content-Type": "application/json; charset=utf-8", ...ekBaslik } });
}
export function hata(durum, tip, mesaj, ek) {
  return json({ error: { message: mesaj, type: tip, code: tip, ...(ek ? { tura_denemeler: ek } : {}) } }, durum);
}
export const ipAdresi = (istek) => istek.headers.get("CF-Connecting-IP") || "yerel";
