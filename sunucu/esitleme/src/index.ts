// Tura Belge — eşitleme sunucusu (şifreli ara depo)
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Cihazlar aynı eşitleme koduyla bir "grup" oluşturur. Kod cihazdan hiç çıkmaz: grup kimliği,
// erişim jetonu ve şifreleme anahtarı koddan türetilir. Sunucu yalnızca şifrelenmiş veri görür;
// belgelerin adını da içeriğini de okuyamaz.
//
// Her grup bir Durable Object'tir (kendi SQLite veritabanı). Tablolar:
//   kayit  — her belge/klasörün son hâli: sıra no, şifreli üst bilgi, parça kimliği
//   parca  — şifreli dosya parçaları (en çok ~1,5 MB)
//   cihaz  — gruba bağlı cihazlar (adları şifreli)
//   ayar   — jeton özeti, sayaçlar, son kullanım
//
// Uç noktalar (hepsi Authorization: Bearer <jeton> ister, /durum hariç):
//   GET    /v1/g/:grup/durum                → { var: bool }
//   POST   /v1/g/:grup/kur                  → grubu oluşturur (jetonu sahiplenir)
//                                            { okuma?, omur? } verilirse paylaşım grubudur: "okuma" jetonu
//                                            yalnızca okuyabilir, grup "omur" gün sonra (1–30) kendiliğinden silinir
//   GET    /v1/g/:grup/degisiklik?sonra=N   → { seq, ogeler: [...], devam }
//   PUT    /v1/g/:grup/parca/:blob/:i       → şifreli parça yükler
//   GET    /v1/g/:grup/parca/:blob/:i       → şifreli parçayı verir
//   POST   /v1/g/:grup/kaydet               → { anahtar, sonra, ust, blob, parca, boyut, silindi } → { seq } | 409
//   POST   /v1/g/:grup/cihaz                → { id, ad } cihaz kaydı / son görülme
//   GET    /v1/g/:grup/cihaz                → cihaz listesi
//   DELETE /v1/g/:grup                      → grubun bütün verisini siler
// Okuma jetonuyla yalnızca /degisiklik ve parça indirme yapılabilir.
import { DurableObject } from 'cloudflare:workers';

interface Env {
  GRUP: DurableObjectNamespace<Grup>;
  KOTA_MB?: string;
  UNUT_GUN?: string;
}

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400',
};
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS } });
const hata = (status: number, kod: string) => json({ hata: kod }, status);

const GRUP_RE = /^[0-9a-f]{32}$/;
const BLOB_RE = /^[0-9a-f]{32}$/;
/** Tek parçanın en büyük boyutu (şifreli). SQLite satır sınırı 2 MB. */
const PARCA_MAX = 1_900_000;
/** Bir dosyanın en çok parça sayısı (~1,5 MB × 400 ≈ 600 MB) */
const PARCA_SAYI_MAX = 400;
const UST_MAX = 64 * 1024;
const GUN = 86_400_000;

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const url = new URL(req.url);
    if (url.pathname === '/' || url.pathname === '/v1') return json({ tura: 'esitleme', surum: 2 });
    const m = /^\/v1\/g\/([^/]+)(\/.*)?$/.exec(url.pathname);
    if (!m) return hata(404, 'yok');
    const grup = m[1];
    if (!GRUP_RE.test(grup)) return hata(400, 'grup');
    const stub = env.GRUP.get(env.GRUP.idFromName(grup));
    return stub.fetch(req);
  },
};

async function sha256hex(s: string) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** Zamanlamaya dayalı tahmini önlemek için sabit süreli karşılaştırma */
function esit(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export class Grup extends DurableObject<Env> {
  private sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sema();
  }

  private sema() {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS ayar (k TEXT PRIMARY KEY, v TEXT);
      CREATE TABLE IF NOT EXISTS kayit (anahtar TEXT PRIMARY KEY, seq INTEGER NOT NULL, ust TEXT, blob TEXT, parca INTEGER, boyut INTEGER, silindi INTEGER NOT NULL DEFAULT 0, zaman INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS kayit_seq ON kayit(seq);
      CREATE TABLE IF NOT EXISTS parca (blob TEXT NOT NULL, i INTEGER NOT NULL, veri BLOB NOT NULL, zaman INTEGER NOT NULL, PRIMARY KEY (blob, i));
      CREATE TABLE IF NOT EXISTS cihaz (id TEXT PRIMARY KEY, ad TEXT, zaman INTEGER NOT NULL);
    `);
  }

  private ayar(k: string): string | null {
    const r = this.sql.exec<{ v: string }>('SELECT v FROM ayar WHERE k = ?', k).toArray()[0];
    return r ? r.v : null;
  }
  private ayarla(k: string, v: string | number) {
    this.sql.exec('INSERT INTO ayar (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', k, String(v));
  }
  private sayi(k: string) {
    return Number(this.ayar(k) ?? 0);
  }
  private kota() {
    return Number(this.env.KOTA_MB ?? 2048) * 1024 * 1024;
  }

  /** Paylaşım grubunun süresi dolduysa bütün veriyi siler */
  private async dolduysaSil(): Promise<boolean> {
    const bitis = this.sayi('bitis');
    if (!bitis || Date.now() < bitis) return false;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    this.sema();
    return true;
  }
  /** Bir sonraki temizlik: en geç bir gün sonra, paylaşım grubunda süre dolunca */
  private async alarmKur() {
    const bitis = this.sayi('bitis');
    await this.ctx.storage.setAlarm(bitis ? Math.min(Date.now() + GUN, bitis + 1000) : Date.now() + GUN);
  }

  /** Her gün bir kez: uzun süre kullanılmayan grubu, artık kullanılmayan parçaları ve eski silme kayıtlarını temizler */
  async alarm() {
    if (await this.dolduysaSil()) return;
    const unut = Number(this.env.UNUT_GUN ?? 60) * GUN;
    const son = this.sayi('son');
    if (son && Date.now() - son > unut) {
      await this.ctx.storage.deleteAll();
      this.sema();
      return;
    }
    // Kaydedilmeden yarım kalmış yüklemeler (bir günden eski)
    const sahipsiz = this.sql
      .exec<{ blob: string; boyut: number }>(
        'SELECT blob, SUM(length(veri)) AS boyut FROM parca WHERE zaman < ? AND blob NOT IN (SELECT blob FROM kayit WHERE blob IS NOT NULL) GROUP BY blob',
        Date.now() - GUN,
      )
      .toArray();
    for (const s of sahipsiz) this.parcaSil(s.blob);
    this.sql.exec('DELETE FROM kayit WHERE silindi = 1 AND zaman < ?', Date.now() - unut);
    await this.alarmKur();
  }

  private parcaSil(blob: string) {
    const r = this.sql.exec<{ b: number }>('SELECT SUM(length(veri)) AS b FROM parca WHERE blob = ?', blob).toArray()[0];
    this.sql.exec('DELETE FROM parca WHERE blob = ?', blob);
    this.ayarla('bayt', Math.max(0, this.sayi('bayt') - (r?.b ?? 0)));
  }

  async fetch(req: Request): Promise<Response> {
    try {
      return await this.yanit(req);
    } catch (err) {
      console.error(err);
      return hata(500, 'sunucu');
    }
  }

  private async yanit(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const yol = (/^\/v1\/g\/[^/]+(\/.*)?$/.exec(url.pathname)?.[1] ?? '/').replace(/\/$/, '') || '/';
    if (await this.dolduysaSil()) return hata(410, 'sure-doldu');
    const ozet = this.ayar('jeton');

    if (yol === '/durum' && req.method === 'GET') return json({ var: !!ozet, bitis: this.sayi('bitis') || undefined });

    const jeton = /^Bearer\s+(\S+)$/.exec(req.headers.get('Authorization') ?? '')?.[1];
    if (!jeton || jeton.length < 20) return hata(401, 'jeton');
    const verilen = await sha256hex(jeton);

    if (yol === '/kur' && req.method === 'POST') {
      if (ozet) return esit(ozet, verilen) ? json({ tamam: true, vardi: true, surum: 2 }) : hata(403, 'jeton');
      const g = ((await req.json().catch(() => null)) ?? {}) as { okuma?: string; omur?: number };
      const omur = Number(g.omur ?? 0);
      if (g.okuma !== undefined && (typeof g.okuma !== 'string' || g.okuma.length < 20 || g.okuma === jeton)) return hata(400, 'okuma');
      if (omur && !(omur >= 1 && omur <= 30)) return hata(400, 'omur');
      this.ayarla('jeton', verilen);
      if (g.okuma) this.ayarla('okuma', await sha256hex(g.okuma));
      if (omur) this.ayarla('bitis', Date.now() + Math.round(omur * GUN));
      this.ayarla('kuruldu', Date.now());
      this.ayarla('seq', 0);
      this.ayarla('bayt', 0);
      this.ayarla('son', Date.now());
      await this.alarmKur();
      return json({ tamam: true, vardi: false, surum: 2, bitis: this.sayi('bitis') || undefined });
    }
    if (!ozet) return hata(404, 'grup-yok');
    const okuma = this.ayar('okuma');
    const tam = esit(ozet, verilen);
    if (!tam && !(okuma && esit(okuma, verilen))) return hata(403, 'jeton');
    this.ayarla('son', Date.now());
    // Paylaşım bağlantısını alan kişi yalnızca indirebilir
    if (!tam && !(req.method === 'GET' && (yol === '/degisiklik' || yol.startsWith('/parca/')))) return hata(403, 'salt-okunur');

    // ---- değişiklikler
    if (yol === '/degisiklik' && req.method === 'GET') {
      const sonra = Math.max(0, Number(url.searchParams.get('sonra') ?? 0) || 0);
      const ogeler = this.sql
        .exec<{ anahtar: string; seq: number; ust: string | null; blob: string | null; parca: number | null; boyut: number | null; silindi: number }>(
          'SELECT anahtar, seq, ust, blob, parca, boyut, silindi FROM kayit WHERE seq > ? ORDER BY seq LIMIT 500',
          sonra,
        )
        .toArray();
      return json({ seq: this.sayi('seq'), ogeler, devam: ogeler.length === 500, bayt: this.sayi('bayt'), kota: this.kota(), bitis: this.sayi('bitis') || undefined });
    }

    // ---- parçalar
    const pm = /^\/parca\/([0-9a-f]{32})\/(\d{1,3})$/.exec(yol);
    if (pm) {
      const [, blob, si] = pm;
      const i = Number(si);
      if (!BLOB_RE.test(blob) || i >= PARCA_SAYI_MAX) return hata(400, 'parca');
      if (req.method === 'GET') {
        const r = this.sql.exec<{ veri: ArrayBuffer }>('SELECT veri FROM parca WHERE blob = ? AND i = ?', blob, i).toArray()[0];
        if (!r) return hata(404, 'parca-yok');
        return new Response(r.veri, { headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store', ...CORS } });
      }
      if (req.method === 'PUT') {
        const veri = await req.arrayBuffer();
        if (!veri.byteLength || veri.byteLength > PARCA_MAX) return hata(413, 'parca-boyut');
        const eski = this.sql.exec<{ b: number }>('SELECT length(veri) AS b FROM parca WHERE blob = ? AND i = ?', blob, i).toArray()[0]?.b ?? 0;
        const bayt = this.sayi('bayt') - eski + veri.byteLength;
        if (bayt > this.kota()) return hata(507, 'kota');
        this.sql.exec('INSERT OR REPLACE INTO parca (blob, i, veri, zaman) VALUES (?, ?, ?, ?)', blob, i, veri, Date.now());
        this.ayarla('bayt', bayt);
        return new Response(null, { status: 204, headers: CORS });
      }
      return hata(405, 'yontem');
    }

    // ---- kaydetme (yeni sürüm ya da silme)
    if (yol === '/kaydet' && req.method === 'POST') {
      const g = (await req.json()) as { anahtar?: string; sonra?: number; ust?: string; blob?: string | null; parca?: number; boyut?: number; silindi?: boolean };
      const anahtar = String(g.anahtar ?? '');
      if (!/^[a-z]:[A-Za-z0-9._-]{1,80}$/.test(anahtar)) return hata(400, 'anahtar');
      if (g.ust && g.ust.length > UST_MAX) return hata(413, 'ust');
      const simdiki = this.sql.exec<{ seq: number; blob: string | null }>('SELECT seq, blob FROM kayit WHERE anahtar = ?', anahtar).toArray()[0];
      // Bu cihaz son baktığından beri başka bir cihaz aynı belgeyi değiştirdiyse önce onu almalı
      if (simdiki && simdiki.seq > Number(g.sonra ?? 0)) return json({ hata: 'cakisma', seq: simdiki.seq }, 409);
      const blob = g.silindi ? null : (g.blob ?? null);
      const parca = blob ? Math.max(0, Number(g.parca ?? 0)) : 0;
      if (blob) {
        if (!BLOB_RE.test(blob) || parca > PARCA_SAYI_MAX) return hata(400, 'blob');
        const n = this.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM parca WHERE blob = ?', blob).toArray()[0]?.n ?? 0;
        if (n < parca) return hata(400, 'eksik-parca');
      }
      const seq = this.sayi('seq') + 1;
      this.sql.exec(
        `INSERT INTO kayit (anahtar, seq, ust, blob, parca, boyut, silindi, zaman) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(anahtar) DO UPDATE SET seq = excluded.seq, ust = excluded.ust, blob = excluded.blob, parca = excluded.parca,
           boyut = excluded.boyut, silindi = excluded.silindi, zaman = excluded.zaman`,
        anahtar,
        seq,
        g.silindi ? null : (g.ust ?? null),
        blob,
        parca,
        Math.max(0, Number(g.boyut ?? 0)),
        g.silindi ? 1 : 0,
        Date.now(),
      );
      this.ayarla('seq', seq);
      // Eski sürümün parçaları artık gerekmiyor
      if (simdiki?.blob && simdiki.blob !== blob) {
        const baska = this.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM kayit WHERE blob = ?', simdiki.blob).toArray()[0]?.n ?? 0;
        if (!baska) this.parcaSil(simdiki.blob);
      }
      return json({ seq });
    }

    // ---- cihazlar
    if (yol === '/cihaz') {
      if (req.method === 'POST') {
        const c = (await req.json()) as { id?: string; ad?: string };
        if (!c.id || !/^[A-Za-z0-9_-]{6,64}$/.test(c.id) || (c.ad && c.ad.length > 2000)) return hata(400, 'cihaz');
        this.sql.exec('INSERT INTO cihaz (id, ad, zaman) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET ad = excluded.ad, zaman = excluded.zaman', c.id, c.ad ?? null, Date.now());
        return json({ tamam: true });
      }
      if (req.method === 'GET') return json({ cihazlar: this.sql.exec('SELECT id, ad, zaman FROM cihaz ORDER BY zaman DESC').toArray() });
    }
    const cm = /^\/cihaz\/([A-Za-z0-9_-]{6,64})$/.exec(yol);
    if (cm && req.method === 'DELETE') {
      this.sql.exec('DELETE FROM cihaz WHERE id = ?', cm[1]);
      return json({ tamam: true });
    }

    // ---- grubu tamamen sil
    if (yol === '/' && req.method === 'DELETE') {
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      this.sema();
      return json({ tamam: true });
    }
    return hata(404, 'yok');
  }
}
