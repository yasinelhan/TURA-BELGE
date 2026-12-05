// Tura Belge — mobil uygulamada (Android/iOS) dosyayı yerinde açma ve aynı dosyaya kaydetme
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Web'de File System Access API'nin FileSystemFileHandle'ı ne yapıyorsa, mobil uygulamada
// NativeFileHandle aynısını yerel "TuraDosya" eklentisiyle yapar. Böylece uygulamanın geri kalanı
// (otomatik kaydetme, çakışma uyarısı, kitaplık) iki ortamda da aynı kodla çalışır.
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { __ } from '../i18n';

export interface NativeFileInfo {
  uri: string;
  name: string;
  size: number;
  lastModified: number;
  writable?: boolean;
}

interface TuraDosyaPlugin {
  getLaunchFile(): Promise<Partial<NativeFileInfo>>;
  pick(): Promise<NativeFileInfo>;
  stat(o: { uri: string }): Promise<NativeFileInfo>;
  read(o: { uri: string }): Promise<NativeFileInfo & { data: string }>;
  write(o: { uri: string; data: string }): Promise<NativeFileInfo>;
  saveAs(o: { name: string; mime: string; data: string }): Promise<NativeFileInfo>;
  /** Android: dosyanın sonuna ekler (büyük dosyalar parça parça yazılsın diye) */
  append(o: { uri: string; data: string }): Promise<NativeFileInfo>;
  share(o: { name: string; mime: string; data: string } | { name?: string; text: string }): Promise<void>;
  /** Android: cihazın konuşma tanıma ekranı var mı / aç ve tanınan metni döndür */
  dictationAvailable(): Promise<{ available: boolean }>;
  dictate(o: { lang: string; prompt?: string }): Promise<{ text: string }>;
  addListener(event: 'dosyaAcildi', cb: (f: NativeFileInfo) => void): Promise<PluginListenerHandle>;
}

export const TuraDosya = registerPlugin<TuraDosyaPlugin>('TuraDosya');

export const isNative = () => Capacitor.isNativePlatform();

/** Android: ders kaydı sürerken ön plan hizmeti (ekran kapanınca da kayıt kesilmesin) */
const TuraKayit = registerPlugin<{
  baslat(o: { baslik: string; metin: string; kanal: string }): Promise<void>;
  durdur(): Promise<void>;
}>('TuraKayit');

/** Kayıt başlayınca/bitince çağrılır; web'de ve iOS'ta bir şey yapmaz */
export async function backgroundRecording(on: boolean, docName?: string): Promise<void> {
  if (Capacitor.getPlatform() !== 'android') return;
  try {
    if (on)
      await TuraKayit.baslat({
        baslik: __('Ders kaydı sürüyor'),
        metin: docName ? __('{0} · Ekran kapansa da kayıt devam eder.', [docName]) : __('Ekran kapansa da kayıt devam eder.'),
        kanal: __('Ders kaydı'),
      });
    else await TuraKayit.durdur();
  } catch {
    /* eski uygulama sürümü: eklenti yok, kayıt yine de sürer */
  }
}

const fromBase64 = (b64: string) => {
  // Yeni tarayıcılarda yerleşik (çok daha hızlı) çözücü
  const native = (Uint8Array as unknown as { fromBase64?: (s: string) => Uint8Array }).fromBase64;
  if (native) return native(b64) as Uint8Array<ArrayBuffer>;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
export const toBase64 = (blob: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });

/** IndexedDB'de saklanan biçim */
export interface StoredNativeHandle {
  __native: true;
  uri: string;
  name: string;
}

/** FileSystemFileHandle gibi davranan yerel dosya tutamacı */
export class NativeFileHandle {
  readonly kind = 'file' as const;
  readonly __native = true as const;
  readonly uri: string;
  readonly name: string;
  constructor(uri: string, name: string) {
    this.uri = uri;
    this.name = name;
  }

  static from(info: NativeFileInfo) {
    return new NativeFileHandle(info.uri, info.name || 'Belge.pdf');
  }

  async getFile(): Promise<File> {
    const r = await TuraDosya.read({ uri: this.uri });
    return new File([fromBase64(r.data)], r.name || this.name, { type: 'application/pdf', lastModified: r.lastModified || 0 });
  }

  async createWritable() {
    let parts: BlobPart[] = [];
    return {
      write: async (b: BlobPart) => {
        parts.push(b);
      },
      close: async () => {
        await TuraDosya.write({ uri: this.uri, data: await toBase64(new Blob(parts)) });
        parts = [];
      },
      abort: async () => {
        parts = [];
      },
    };
  }

  async queryPermission(): Promise<'granted'> {
    return 'granted';
  }
  async requestPermission(): Promise<'granted'> {
    return 'granted';
  }
  async isSameEntry(other: unknown): Promise<boolean> {
    return !!other && (other as { uri?: string }).uri === this.uri;
  }
  toStored(): StoredNativeHandle {
    return { __native: true, uri: this.uri, name: this.name };
  }
}

export const isStoredNative = (x: unknown): x is StoredNativeHandle => !!x && (x as StoredNativeHandle).__native === true;

const SAVE_CHUNK = 8 * 1024 * 1024;

/** Mobilde "İndir": sistemin "Farklı kaydet" ekranı */
export async function nativeSaveAs(filename: string, blob: Blob): Promise<'saved' | 'declined'> {
  const mime = blob.type || 'application/octet-stream';
  try {
    // Büyük dosyalar (ör. kitaplık yedeği) köprüden tek seferde geçirilirse bellek yetmeyebilir: parça parça yazılır
    if (blob.size > SAVE_CHUNK * 2 && Capacitor.getPlatform() === 'android') {
      const f = await TuraDosya.saveAs({ name: filename, mime, data: await toBase64(blob.slice(0, SAVE_CHUNK)) });
      for (let at = SAVE_CHUNK; at < blob.size; at += SAVE_CHUNK) await TuraDosya.append({ uri: f.uri, data: await toBase64(blob.slice(at, at + SAVE_CHUNK)) });
      return 'saved';
    }
    await TuraDosya.saveAs({ name: filename, mime, data: await toBase64(blob) });
    return 'saved';
  } catch (err) {
    if ((err as { code?: string })?.code === 'CANCELLED') return 'declined';
    throw err;
  }
}

/** Mobilde "Paylaş": WhatsApp, e-posta, Drive… */
/** Bir metni (ör. paylaşım bağlantısını) sistemin paylaşım ekranıyla gönderir. Desteklenmiyorsa false döner. */
export async function shareText(text: string, title?: string): Promise<boolean> {
  if (isNative()) {
    await TuraDosya.share({ name: title, text });
    return true;
  }
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text });
    } catch (e) {
      // Kullanıcı vazgeçti: sorun değil
      if ((e as DOMException)?.name !== 'AbortError') return false;
    }
    return true;
  }
  return false;
}

export async function nativeShare(filename: string, blob: Blob) {
  await TuraDosya.share({ name: filename, mime: blob.type || 'application/pdf', data: await toBase64(blob) });
}
