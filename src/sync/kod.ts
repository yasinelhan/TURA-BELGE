// Tura Belge — eşitleme kodu ve şifreleme
// Kod (ör. TURA-7K3F9-QX2M4-PLW8E-R5TNB) cihazdan çıkmaz. Ondan üç şey türetilir:
//   grup kimliği  → sunucuda grubun adı (koddan geri hesaplanamaz)
//   jeton         → sunucuya "bu grubun üyesiyim" demek için
//   anahtar       → belgeleri cihazda şifrelemek için (AES-GCM 256); sunucuya hiç gitmez
// SPDX-License-Identifier: AGPL-3.0-or-later

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford Base32 (I, L, O, U yok)
const DATA_LEN = 19; // 95 bit rastgelelik
const enc = new TextEncoder();

const checkChar = (s: string) => {
  let sum = 0;
  for (let i = 0; i < s.length; i++) sum += (i + 1) * ALPHABET.indexOf(s[i]);
  return ALPHABET[sum % 32];
};

/** Yeni, rastgele bir eşitleme kodu */
export function newCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(DATA_LEN));
  const body = [...bytes].map((b) => ALPHABET[b & 31]).join('');
  return formatCode(body + checkChar(body));
}

/** Yazılan kodu sadeleştirir: büyük harf, O→0, I/L→1, ayırıcılar ve "TURA" öneki atılır */
export function normalizeCode(input: string): string {
  let s = input
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
    .replace(/U/g, 'V');
  if (s.startsWith('TVRA') && s.length === DATA_LEN + 5) s = s.slice(4);
  return s;
}

/** Kod geçerli mi (uzunluk ve denetim harfi) */
export function checkCode(input: string): boolean {
  const s = normalizeCode(input);
  if (s.length !== DATA_LEN + 1 || [...s].some((c) => !ALPHABET.includes(c))) return false;
  return checkChar(s.slice(0, DATA_LEN)) === s[DATA_LEN];
}

export const formatCode = (s: string) => {
  const n = normalizeCode(s);
  return `TURA-${n.match(/.{1,5}/g)!.join('-')}`;
};

export interface Keys {
  group: string;
  token: string;
  key: CryptoKey;
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const b64url = (b: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(b)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

/** Koddan grup kimliği, jeton ve şifreleme anahtarı */
export async function deriveKeys(code: string): Promise<Keys> {
  const material = await crypto.subtle.importKey('raw', enc.encode(normalizeCode(code)), 'HKDF', false, ['deriveBits', 'deriveKey']);
  const salt = enc.encode('tura-belge-esitleme-v1');
  const bits = (info: string, n: number) => crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode(info) }, material, n * 8);
  const [g, t] = await Promise.all([bits('grup', 16), bits('jeton', 32)]);
  const key = await crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode('anahtar') },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  return { group: hex(g), token: b64url(t), key };
}

/** Şifreler: çıktı = 12 baytlık IV + şifreli veri (doğrulama etiketi dahil) */
export async function seal(key: CryptoKey, data: Uint8Array, aad: string): Promise<Uint8Array<ArrayBuffer>> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(aad) }, key, data as Uint8Array<ArrayBuffer>));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv);
  out.set(ct, 12);
  return out;
}

/** Şifreyi açar; veri değiştirilmişse ya da anahtar yanlışsa hata verir */
export async function open(key: CryptoKey, data: Uint8Array, aad: string): Promise<Uint8Array<ArrayBuffer>> {
  const iv = data.slice(0, 12);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(aad) }, key, data.slice(12)));
}

export const toB64 = (u: Uint8Array) => {
  let s = '';
  for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
  return btoa(s);
};
export const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function sealJson(key: CryptoKey, obj: unknown, aad: string): Promise<string> {
  return toB64(await seal(key, enc.encode(JSON.stringify(obj)), aad));
}
export async function openJson<T>(key: CryptoKey, b64: string, aad: string): Promise<T> {
  return JSON.parse(new TextDecoder().decode(await open(key, fromB64(b64), aad))) as T;
}

/** İçerik özeti (SHA-256, onaltılık) */
export async function digest(bytes: ArrayBuffer): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', bytes));
}

export const randomHex = (n: number) => hex(crypto.getRandomValues(new Uint8Array(n)).buffer);
