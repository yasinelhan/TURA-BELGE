// TURA YZ istemcisi — tür tanımları (TypeScript projeleri için)

export type TuraMesaj = { role: "system" | "user" | "assistant" | "tool"; content: any; [k: string]: any };

export declare class TuraHata extends Error {
  kod: number;
  tip?: string;
  ayrinti?: unknown;
}

export interface TuraDepo {
  getItem(k: string): string | null | Promise<string | null>;
  setItem(k: string, v: string): unknown;
  removeItem(k: string): unknown;
}

export interface TuraSecenek {
  /** Bulut: "https://tura-anahtar.….workers.dev/v1"; yerel: "http://127.0.0.1:42790/v1" (varsayılan) */
  adres?: string;
  /** Sunucu anahtarı (tura_us_…) ya da yerel uygulama jetonu */
  jeton?: string;
  /** Uygulamaya gömülen anahtar (tura_ua_…); cihaz jetonu kendiliğinden alınır */
  uygulamaAnahtari?: string;
  /** Varsayılan yol: "otomatik" */
  yol?: string;
  zamanAsimiMs?: number;
  /** Cihaz jetonunun saklanacağı yer (varsayılan localStorage) */
  depo?: TuraDepo;
}

export interface TuraSohbetSecenek {
  /** "otomatik" (varsayılan) | "hizli" | "genel" | "akilli" | "uzun" | "gorsel" ya da panelde tanımlı başka bir yol */
  yol?: string;
  /** Yolun yerine doğrudan sağlayıcı:model, örn. "groq:llama-3.3-70b-versatile" */
  model?: string;
  sistem?: string;
  parca?: (t: string) => void;
  sinyal?: AbortSignal;
  [k: string]: any;
}

export declare class TuraYZ {
  constructor(s?: TuraSecenek);
  adres: string;
  jeton: string;
  uygulamaAnahtari: string;
  yol: string;
  son: { saglayici: string | null; model: string | null; yol: string | null; deneme: number; kalan: number | null } | null;
  sonYanit?: any;
  static bul(s?: TuraSecenek): Promise<TuraYZ | null>;
  static nodeMu(): boolean;
  static baglantiDosyasi(): Promise<{ adres: string; jeton: string; surum: string } | null>;
  hazirMi(): Promise<boolean>;
  sohbet(girdi: string | TuraMesaj[], s?: TuraSohbetSecenek): Promise<string>;
  akis(girdi: string | TuraMesaj[], s?: Omit<TuraSohbetSecenek, "parca">): AsyncGenerator<string>;
  yaziyaCevir(ses: Blob | Uint8Array | ArrayBuffer, s?: { dil?: string; istem?: string; dosyaAdi?: string; yol?: string; model?: string; sinyal?: AbortSignal }): Promise<string>;
  gorselOku(resim: string | Blob, istem?: string, s?: TuraSohbetSecenek): Promise<string>;
  gomme(metin: string, s?: { yol?: string; model?: string; sinyal?: AbortSignal }): Promise<number[]>;
  gomme(metin: string[], s?: { yol?: string; model?: string; sinyal?: AbortSignal }): Promise<number[][]>;
  modeller(): Promise<Array<{ id: string; owned_by: string; tura_tur?: string; tura_aciklama?: string }>>;
}

export default TuraYZ;
