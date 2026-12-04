// Tura Asistan — modele bağlanma. Bağlantı dilleri: Ollama, OpenAI uyumlu sohbet (ChatGPT, Groq, OpenRouter,
// DeepSeek, LM Studio, Open WebUI, AnythingLLM, Jan…), Anthropic (Claude API), Google Gemini ve
// claude.ai içindeki Claude (yapıtın "sample" yeteneği). Cevaplar akış hâlinde gelir.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { isNative } from '../lib/native';
import { __, N_ } from '../i18n';
import { inClaudeViewer, providerOf, type AiSettings, type Provider } from './settings';

export interface ChatMsg {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ModelInfo {
  id: string;
  /** Listede gösterilen ad (yoksa id) */
  label?: string;
  /** Bayt cinsinden boyut (Ollama bildirir) */
  size?: number;
}

export interface ModelCaps {
  thinking: boolean;
  vision: boolean;
}

export type AiErrorKind = 'network' | 'mixed' | 'auth' | 'notfound' | 'limit' | 'server' | 'empty' | 'busy';

export class AiError extends Error {
  kind: AiErrorKind;
  constructor(kind: AiErrorKind, message: string) {
    super(message);
    this.kind = kind;
  }
}

const prov = (s: AiSettings) => providerOf(s.provider);
const base = (s: AiSettings) => s.url.trim().replace(/\/+$/, '');

function headers(s: AiSettings): Record<string, string> {
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  const key = s.key.trim();
  const d = prov(s).dialect;
  if (d === 'anthropic') {
    h['x-api-key'] = key;
    h['anthropic-version'] = '2023-06-01';
    // Anthropic, anahtarı kullanıcının kendisinin girdiği tarayıcı uygulamalarına bu başlıkla izin verir
    h['anthropic-dangerous-direct-browser-access'] = 'true';
  } else if (d !== 'gemini' && key) h.Authorization = `Bearer ${key}`;
  return h;
}

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|.*\.localhost)$/i;

/** https sayfasından http adresine (bu cihaz dışında) tarayıcı bağlanmaya izin vermez; mobil uygulamada izinli */
export function mixedContentBlocked(url: string): boolean {
  if (typeof location === 'undefined' || location.protocol !== 'https:' || isNative()) return false;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' && !LOCAL.test(u.hostname);
  } catch {
    return false;
  }
}

function networkError(s: AiSettings): AiError {
  const p = prov(s);
  if (inClaudeViewer())
    return new AiError('network', __('Bu claude.ai sayfası dış adreslere bağlanamıyor. “Claude (claude.ai hesabın)” seçeneğini kullan ya da Tura Belge’yi kendi adresinde aç.'));
  if (p.group === 'cloud')
    return new AiError('network', __('{0} sunucusuna ulaşılamadı. İnternet bağlantını kontrol et; reklam engelleyici ya da okul/iş ağı bu adresi engelliyor olabilir.', [__(p.name)]));
  return new AiError('network', __('Bağlanılamadı. Program açık mı, adres doğru mu? Tarayıcıdan bağlanma izni verilmemiş de olabilir (ayrıntılar “Bağlantı” penceresinde).'));
}

function busyError(s: AiSettings, status?: number): AiError {
  return new AiError(
    'busy',
    __('{0} şu an çok yoğun{1}. Bu, servisin kendi tarafında geçici bir durum; anahtarında ya da ayarlarında sorun yok. Biraz sonra tekrar dene ya da Bağlantı ayarlarından başka bir model seç.', [
      __(prov(s).name),
      status ? ` (${status})` : '',
    ]),
  );
}
const isBusyText = (t: string) => /overloaded|high demand|UNAVAILABLE|try again later/i.test(t);

export async function call(s: AiSettings, path: string, init: RequestInit = {}): Promise<Response> {
  let url = base(s) + path;
  if (prov(s).dialect === 'gemini') url += (url.includes('?') ? '&' : '?') + 'key=' + encodeURIComponent(s.key.trim());
  if (mixedContentBlocked(url))
    throw new AiError('mixed', __('Tarayıcı, güvenli (https) sayfadan başka bir cihazdaki http adresine bağlanmaya izin vermiyor. Bilgisayardaki modele telefondan bağlanmak için Tura Belge mobil uygulamasını kullan.'));
  let res: Response;
  try {
    const h = { ...headers(s), ...(init.headers as Record<string, string> | undefined) };
    // Dosya gönderiminde (ör. ses kaydı) tarayıcı sınır bilgisiyle kendi Content-Type'ını yazar
    if (typeof FormData !== 'undefined' && init.body instanceof FormData) delete h['Content-Type'];
    res = await fetch(url, { ...init, headers: h });
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
    throw networkError(s);
  }
  if (res.ok) return res;
  let detail = '';
  try {
    const body = await res.text();
    const j = JSON.parse(body) as { error?: string | { message?: string }; message?: string; detail?: string };
    detail = (typeof j.error === 'string' ? j.error : j.error?.message) ?? j.message ?? j.detail ?? '';
  } catch {
    /* gövde JSON değil */
  }
  detail = String(detail).slice(0, 300);
  const p = prov(s);
  // Ücretli servislerde kredi bitti / hiç yüklenmedi (Anthropic 400, OpenAI 429 insufficient_quota, OpenRouter 402…)
  if (/credit balance|insufficient[_ ]quota|insufficient credits|billing|payment required|purchase credits/i.test(detail) || res.status === 402) {
    const how: Record<string, string> = {
      anthropic: __('Claude API ücretlidir; Claude Pro aboneliği API kullanımını kapsamaz. console.anthropic.com → Plans & Billing bölümünden kredi yükleyebilirsin.'),
      openai: __('OpenAI API ücretlidir; ChatGPT Plus aboneliği API kullanımını kapsamaz. platform.openai.com → Billing bölümünden kredi yükleyebilirsin.'),
    };
    throw new AiError(
      'limit',
      __('{0} hesabında kullanılabilir kredi yok.', [__(p.name)]) + ' ' + (how[p.id] ?? '') + ' ' + __('Ücretsiz kullanmak için Bağlantı ayarlarından Google Gemini’yi seçebilirsin.'),
    );
  }
  if (res.status === 401 || res.status === 403 || /api[ _-]?key (not valid|invalid)|invalid[ _-]api[ _-]key|unauthori/i.test(detail))
    throw new AiError('auth', __('Bağlantı reddedildi: API anahtarı eksik ya da yanlış.'));
  if (res.status === 429)
    throw new AiError('limit', __('Kullanım sınırına ulaşıldı (ücretsiz katmanın dakikalık ya da günlük sınırı olabilir). Biraz bekleyip tekrar dene.'));
  if (res.status === 413) throw new AiError('limit', __('İstek bu model için fazla uzun. Bağlantı ayarlarından “Bağlam uzunluğu”nu küçült.'));
  // Servis geçici olarak yoğun (Gemini 503 UNAVAILABLE "overloaded / high demand", Anthropic 529…): otomatik yeniden denenir
  if (res.status === 503 || res.status === 529 || /overloaded|high demand|UNAVAILABLE/i.test(detail)) throw busyError(s, res.status);
  if (res.status === 404)
    throw new AiError('notfound', detail ? __('Bulunamadı: {0}', [detail]) : __('Adres bulunamadı. Bağlantı adresini kontrol et.'));
  throw new AiError('server', __('Model hata verdi ({0}){1}', [res.status, detail ? `: ${detail}` : '']));
}

// ------------------------------------------------------------------ claude.ai içindeki Claude

interface SampleFn {
  (input: { role: 'user' | 'assistant'; content: string }[], opts: Record<string, unknown>): Promise<{ text: string; truncated: boolean }>;
}
let samplePromise: Promise<SampleFn | null> | null = null;
function getSample(): Promise<SampleFn | null> {
  if (!inClaudeViewer()) return Promise.resolve(null);
  samplePromise ??= (window as unknown as { claude: { use: (n: string) => Promise<SampleFn | null> } }).claude
    .use('sample')
    .catch(() => null);
  return samplePromise;
}
/** claude.ai içindeki Claude bu görünümde kullanılabilir mi (en fazla ~10 sn sürer) */
export const claudeAvailable = async () => !!(await getSample());

const SAMPLE_ERRORS: Record<string, string> = {
  not_granted: N_('Claude’u kullanmaya izin verilmedi. Sayfayı yenileyip izin penceresinde “İzin ver”i seçebilirsin.'),
  sampling_disabled: N_('Bu hesapta bu sayfadan Claude kullanılamıyor.'),
  rate_limited: N_('Claude kullanım sınırına ulaşıldı. Biraz sonra tekrar dene.'),
  session_expired: N_('claude.ai oturumu sona ermiş; yeniden giriş yap.'),
  prompt_too_large: N_('İstek çok uzun. Bağlantı ayarlarından “Bağlam uzunluğu”nu küçült.'),
  refused: N_('Claude bu isteği yanıtlamadı.'),
  empty_completion: N_('Claude boş bir cevap döndürdü.'),
};

async function* claudeStream(s: AiSettings, messages: ChatMsg[], signal?: AbortSignal): AsyncGenerator<StreamPart> {
  const sample = await getSample();
  if (!sample) throw new AiError('notfound', __('Claude bu görünümde kullanılamıyor (yalnızca claude.ai içinde açılan Tura Belge’de çalışır).'));
  // Yapıtın Claude'unda sistem rolü yok: yönerge baştaki kullanıcı mesajı olur
  const turns = messages.map((m) => ({ role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const), content: m.content }));
  const queue: StreamPart[] = [];
  let wake: (() => void) | null = null;
  let done = false;
  let failure: unknown = null;
  const tier = ['quick', 'default', 'complex'].includes(s.model) ? s.model : 'default';
  sample(turns, {
    cache: false,
    modelTier: tier,
    signal,
    onText: ({ delta }: { delta: string }) => {
      queue.push({ type: 'text', text: delta });
      wake?.();
    },
  })
    .catch((e: { code?: string; message?: string }) => {
      if (e?.code === 'cancelled') failure = new DOMException('aborted', 'AbortError');
      else failure = new AiError(e?.code === 'rate_limited' ? 'limit' : 'server', e?.code && SAMPLE_ERRORS[e.code] ? __(SAMPLE_ERRORS[e.code]) : __('Claude cevap veremedi: {0}', [e?.message ?? e?.code ?? '?']));
    })
    .finally(() => {
      done = true;
      wake?.();
    });
  for (;;) {
    while (queue.length) yield queue.shift()!;
    if (done) break;
    await new Promise<void>((r) => (wake = r));
    wake = null;
  }
  while (queue.length) yield queue.shift()!;
  if (failure) throw failure;
}

// ------------------------------------------------------------------ Model listesi

/** Sürüm numarası (ör. "gemini-3.8-flash" → 3.8) */
const ver = (id: string) => Number(id.match(/(\d+(?:\.\d+)?)/)?.[1] ?? 0);

/** Sağlayıcıya göre gereksiz modelleri ayıklar, önerileni başa alır */
function rankModels(p: Provider, list: ModelInfo[], s: AiSettings): ModelInfo[] {
  let out = list;
  let score: (id: string) => number = () => 1;
  switch (p.id) {
    case 'openai':
      out = list.filter((m) => /^(gpt-|o\d|chatgpt-)/.test(m.id) && !/(audio|realtime|transcribe|tts|image|search|embed|moderation|instruct|codex|dall-e|whisper|computer|deep-research)/.test(m.id));
      score = (id) => (/mini/.test(id) && !/nano/.test(id) ? 0 : /nano/.test(id) ? 2 : 1);
      break;
    case 'anthropic':
      score = (id) => (/haiku/.test(id) ? 0 : /sonnet/.test(id) ? 1 : 2);
      break;
    case 'gemini':
      out = list.filter((m) => /^(gemini|gemma)/.test(m.id) && !/(image|tts|audio|live|embed|aqa|vision|robotics|computer|thinking-exp|native)/.test(m.id));
      score = (id) => (/^gemini-[\d.]+-flash$/.test(id) ? 0 : id === 'gemini-flash-latest' ? 1 : /flash-lite/.test(id) ? 3 : /flash/.test(id) ? 2 : /pro/.test(id) ? 4 : 5);
      break;
    case 'groq':
      out = list.filter((m) => !/(whisper|tts|guard|playai|orpheus|distil|compound)/i.test(m.id));
      score = (id) => (id === 'openai/gpt-oss-120b' ? 0 : /gpt-oss/.test(id) ? 1 : /qwen/.test(id) ? 2 : /llama/.test(id) ? 3 : 4);
      break;
    case 'openrouter':
      if (s.freeOnly !== false) out = list.filter((m) => m.id.endsWith(':free'));
      score = (id) => (/(deepseek|qwen|gemini|gpt-oss)/.test(id) ? 0 : /(llama|mistral|gemma)/.test(id) ? 1 : 2);
      break;
    case 'deepseek':
      score = (id) => (id === 'deepseek-chat' ? 0 : 1);
      break;
    default:
      return list;
  }
  return [...out].sort((a, b) => score(a.id) - score(b.id) || ver(b.id) - ver(a.id) || a.id.localeCompare(b.id));
}

/** Kullanılabilir modeller (AnythingLLM'de çalışma alanları, claude.ai'de hız seçenekleri) */
export async function listModels(s: AiSettings, signal?: AbortSignal): Promise<ModelInfo[]> {
  const p = prov(s);
  if (p.dialect === 'claude-ai') {
    if (!(await getSample())) throw new AiError('notfound', __('Claude bu görünümde kullanılamıyor (yalnızca claude.ai içinde açılan Tura Belge’de çalışır).'));
    return [
      { id: 'default', label: __('Dengeli (önerilen)') },
      { id: 'quick', label: __('Hızlı') },
      { id: 'complex', label: __('En güçlü (yavaş)') },
    ];
  }
  if (p.dialect === 'ollama') {
    const res = await call(s, '/api/tags', { signal });
    const j = (await res.json()) as { models?: { name: string; size?: number }[] };
    return (j.models ?? []).map((m) => ({ id: m.name, size: m.size })).sort((a, b) => a.id.localeCompare(b.id));
  }
  if (p.dialect === 'gemini') {
    const res = await call(s, '/models?pageSize=200', { signal });
    const j = (await res.json()) as { models?: { name: string; displayName?: string; supportedGenerationMethods?: string[] }[] };
    const list = (j.models ?? [])
      .filter((m) => (m.supportedGenerationMethods ?? ['generateContent']).includes('generateContent'))
      .map((m) => ({ id: m.name.replace(/^models\//, ''), label: m.displayName }));
    return rankModels(p, list, s);
  }
  const res = await call(s, '/models', { signal });
  const j = (await res.json()) as { data?: { id: string; display_name?: string }[] } | { id: string }[];
  const list = (Array.isArray(j) ? j : (j.data ?? []))
    .filter((m) => m && typeof m.id === 'string')
    .map((m) => ({ id: m.id, label: (m as { display_name?: string }).display_name }));
  return rankModels(p, list, s);
}

/** Modelin yetenekleri (yalnızca Ollama bildirir; diğerlerinde bilinmiyor sayılır) */
export async function modelCaps(s: AiSettings, signal?: AbortSignal): Promise<ModelCaps> {
  if (prov(s).dialect !== 'ollama' || !s.model) return { thinking: false, vision: false };
  try {
    const res = await call(s, '/api/show', { method: 'POST', body: JSON.stringify({ model: s.model }), signal });
    const j = (await res.json()) as { capabilities?: string[] };
    const c = j.capabilities ?? [];
    return { thinking: c.includes('thinking'), vision: c.includes('vision') };
  } catch {
    return { thinking: false, vision: false };
  }
}

export interface StreamPart {
  /** model: asıl model yoğun olduğu için cevabı başka bir model veriyor (text = o modelin adı) */
  type: 'text' | 'think' | 'model';
  text: string;
}

/** Satır satır okur (NDJSON ve SSE için) */
async function* lines(res: Response): AsyncGenerator<string> {
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) yield line;
    }
  }
  buf += dec.decode();
  if (buf.trim()) yield buf.trim();
}

/** SSE "data:" satırlarındaki JSON nesneleri */
async function* sseJson<T>(res: Response): AsyncGenerator<T> {
  for await (const line of lines(res)) {
    if (!line.startsWith('data:')) continue;
    const data = line.slice(5).trim();
    if (data === '[DONE]') return;
    try {
      yield JSON.parse(data) as T;
    } catch {
      /* yarım satır */
    }
  }
}

type StreamOpts = {
  signal?: AbortSignal;
  caps?: ModelCaps;
  temperature?: number;
  /** Servis yoğunken her yeni denemeden önce (model: denenecek model) */
  onRetry?: (model: string) => void;
};

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((ok, no) => {
    if (signal?.aborted) return no(new DOMException('Aborted', 'AbortError'));
    const t = setTimeout(ok, ms);
    signal?.addEventListener('abort', () => (clearTimeout(t), no(new DOMException('Aborted', 'AbortError'))), { once: true });
  });

/** Yoğun olduğu görülen modeller: bir süre önce yedeklerle denenir */
const busyUntil = new Map<string, number>();
const BUSY_MS = 5 * 60_000;

/** Gemini yoğunken denenecek yedek modeller (anahtarın erişebildiği listeden, en hafif/eski ve kararlı olanlar) */
async function geminiAlternatives(s: AiSettings, current: string, signal?: AbortSignal): Promise<string[]> {
  let ids: string[] = [];
  try {
    ids = (await listModels(s, signal)).map((m) => m.id);
  } catch {
    /* liste alınamazsa takma adlar denenir */
  }
  const ok = (id: string) => id !== current && /^gemini-[\d.]+-flash(-lite)?$|^gemini-flash(-lite)?-latest$/.test(id) && !/preview|exp/.test(id);
  let flash = ids.filter((id) => ok(id) && !/lite/.test(id));
  let lite = ids.filter((id) => ok(id) && /lite/.test(id));
  // "…-latest" en yeni sürümü gösterir: o da büyük olasılıkla aynı yoğun model, atlanır
  if (current === 'gemini-flash-latest') flash = flash.slice(1);
  if (current === 'gemini-flash-lite-latest') lite = lite.slice(1);
  // Önce bir önceki Flash sürümü, sonra en yeni Flash-Lite, sonra bir Flash daha
  const out = [flash[0], lite[0], flash[1], lite[1]].filter((x): x is string => !!x);
  for (const alias of ['gemini-flash-lite-latest', 'gemini-flash-latest']) if (alias !== current && !out.includes(alias)) out.push(alias);
  return [...new Set(out)].slice(0, 3);
}

/**
 * Sohbet: cevabı parça parça döndürür.
 * Servis yoğunsa (503) birkaç saniye arayla yeniden dener; Gemini'de olmazsa sıradaki modele geçer.
 */
export async function* chatStream(s: AiSettings, messages: ChatMsg[], opts: StreamOpts = {}): AsyncGenerator<StreamPart> {
  const p = prov(s);
  const model = s.model || p.model || '';
  if (p.dialect === 'claude-ai') {
    yield* chatStreamOnce(s, messages, opts);
    return;
  }
  let models = [model];
  let alts: string[] | null = null;
  if (p.dialect === 'gemini' && (busyUntil.get(model) ?? 0) > Date.now()) {
    alts = await geminiAlternatives(s, model, opts.signal);
    models = [...alts, model];
  }
  let first: unknown = null;
  for (let i = 0; i < models.length; i++) {
    const m = models[i];
    const fallback = m !== model;
    const delays = fallback ? [0, 2000] : [0, 1500, 4000];
    for (const d of delays) {
      if (d || i > 0) opts.onRetry?.(m);
      if (d) await sleep(d, opts.signal);
      let started = false;
      try {
        for await (const part of chatStreamOnce({ ...s, model: m }, messages, opts)) {
          if (!started) {
            started = true;
            if (fallback) yield { type: 'model', text: m };
          }
          yield part;
        }
        if (!fallback) busyUntil.delete(m);
        return;
      } catch (err) {
        // Cevap başladıktan sonra yeniden denenmez; yedek model sınıra takılır ya da yoksa sıradakine geçilir
        if (started || !(err instanceof AiError)) throw err;
        if (err.kind === 'busy') {
          first ??= err;
          continue;
        }
        if (fallback && (err.kind === 'limit' || err.kind === 'notfound' || err.kind === 'server')) break;
        throw err;
      }
    }
    if (p.dialect !== 'gemini') break;
    if (!fallback) busyUntil.set(m, Date.now() + BUSY_MS);
    if (!alts) {
      alts = await geminiAlternatives(s, model, opts.signal);
      models.push(...alts.filter((a) => !models.includes(a)));
    }
  }
  throw first ?? busyError(s);
}

async function* chatStreamOnce(s: AiSettings, messages: ChatMsg[], opts: StreamOpts = {}): AsyncGenerator<StreamPart> {
  const p = prov(s);
  const temperature = opts.temperature ?? 0.3;
  const model = s.model || p.model || '';

  if (p.dialect === 'claude-ai') {
    yield* claudeStream(s, messages, opts.signal);
    return;
  }

  if (p.dialect === 'ollama') {
    const body: Record<string, unknown> = { model, messages, stream: true, keep_alive: '20m', options: { num_ctx: s.ctx, temperature } };
    // Düşünebilen modellerde açıkça söylenir (söylenmezse model kendi varsayılanını kullanır)
    if (opts.caps?.thinking) body.think = s.think;
    const res = await call(s, '/api/chat', { method: 'POST', body: JSON.stringify(body), signal: opts.signal });
    for await (const line of lines(res)) {
      let j: { message?: { content?: string; thinking?: string }; error?: string; done?: boolean };
      try {
        j = JSON.parse(line);
      } catch {
        continue;
      }
      if (j.error) throw new AiError('server', j.error);
      if (j.message?.thinking) yield { type: 'think', text: j.message.thinking };
      if (j.message?.content) yield { type: 'text', text: j.message.content };
      if (j.done) return;
    }
    return;
  }

  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const turns = messages.filter((m) => m.role !== 'system');

  if (p.dialect === 'anthropic') {
    const res = await call(s, '/messages', {
      method: 'POST',
      body: JSON.stringify({ model, max_tokens: 4096, system, messages: turns, stream: true, temperature }),
      signal: opts.signal,
    });
    for await (const j of sseJson<{ type?: string; delta?: { type?: string; text?: string; thinking?: string }; error?: { message?: string } }>(res)) {
      if (j.type === 'error') throw isBusyText(j.error?.message ?? '') ? busyError(s) : new AiError('server', j.error?.message ?? 'error');
      if (j.type === 'content_block_delta') {
        if (j.delta?.type === 'text_delta' && j.delta.text) yield { type: 'text', text: j.delta.text };
        else if (j.delta?.type === 'thinking_delta' && j.delta.thinking) yield { type: 'think', text: j.delta.thinking };
      }
      if (j.type === 'message_stop') return;
    }
    return;
  }

  if (p.dialect === 'gemini') {
    const body = {
      ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
      contents: turns.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
      generationConfig: { temperature },
    };
    const res = await call(s, `/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, { method: 'POST', body: JSON.stringify(body), signal: opts.signal });
    for await (const j of sseJson<{
      candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
      promptFeedback?: { blockReason?: string };
      error?: { message?: string };
    }>(res)) {
      if (j.error) throw isBusyText(j.error.message ?? '') ? busyError(s) : new AiError('server', j.error.message ?? 'error');
      if (j.promptFeedback?.blockReason) throw new AiError('server', __('İstek model tarafından engellendi ({0}).', [j.promptFeedback.blockReason]));
      for (const part of j.candidates?.[0]?.content?.parts ?? []) if (part.text) yield { type: part.thought ? 'think' : 'text', text: part.text };
    }
    return;
  }

  // OpenAI uyumlu
  const send = (withTemp: boolean) =>
    call(s, '/chat/completions', {
      method: 'POST',
      body: JSON.stringify({ model, messages, stream: true, ...(withTemp ? { temperature } : {}) }),
      signal: opts.signal,
    });
  let res: Response;
  try {
    res = await send(!p.noTemperature);
  } catch (err) {
    // Bazı modeller sıcaklık ayarını kabul etmiyor: bir kez onsuz dene
    if (err instanceof AiError && err.kind === 'server' && /temperature/i.test(err.message) && !p.noTemperature) res = await send(false);
    else throw err;
  }
  // Akışı desteklemeyen sunucular tek seferde JSON döndürür
  if ((res.headers.get('content-type') ?? '').includes('application/json')) {
    const j = (await res.json()) as { choices?: { message?: { content?: string; reasoning_content?: string } }[] };
    const m = j.choices?.[0]?.message;
    if (m?.reasoning_content) yield { type: 'think', text: m.reasoning_content };
    if (m?.content) yield { type: 'text', text: m.content };
    return;
  }
  for await (const j of sseJson<{
    choices?: { delta?: { content?: string | null; reasoning_content?: string | null; reasoning?: string | null }; message?: { content?: string } }[];
    error?: string | { message?: string };
  }>(res)) {
    if (j.error) throw new AiError('server', typeof j.error === 'string' ? j.error : (j.error.message ?? 'error'));
    const d = j.choices?.[0]?.delta;
    const think = d?.reasoning_content ?? d?.reasoning;
    if (think) yield { type: 'think', text: think };
    const text = d?.content ?? j.choices?.[0]?.message?.content;
    if (text) yield { type: 'text', text };
  }
}

/** Bazı modeller düşüncelerini <think>…</think> içinde cevaba katar: görünen cevaptan ayıklanır */
export function visibleAnswer(raw: string): { text: string; thinking: boolean } {
  const open = raw.lastIndexOf('<think>');
  const close = raw.lastIndexOf('</think>');
  const thinking = open >= 0 && close < open;
  const text = raw
    .replace(/<think>[\s\S]*?<\/think>/g, '')
    .replace(/<think>[\s\S]*$/, '')
    .replace(/^\s+/, '');
  return { text, thinking };
}
