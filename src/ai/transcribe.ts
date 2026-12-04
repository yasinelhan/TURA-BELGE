// Tura Belge — ses kaydını yazıya çevirme (bağlı yapay zekâ servisiyle)
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Gemini: ses, isteğin içinde (WAV) gönderilir ve dökümü istenir (ücretsiz katman yeterli).
// Groq ve OpenAI: Whisper uç noktası (/audio/transcriptions). Groq'un ücretsiz katmanı vardır.
// Diğer servisler (Claude, Ollama…) ses almaz; bu durumda canTranscribe false döner.
import { call, AiError } from './client';
import { getAi, type AiSettings } from './settings';
import { getLang, __ } from '../i18n';

const WHISPER: Record<string, string> = { groq: 'whisper-large-v3-turbo', openai: 'whisper-1' };

/** Bu bağlantı ses kaydını yazıya çevirebilir mi */
export function canTranscribe(s: AiSettings = getAi()): boolean {
  if (!s.key.trim()) return false;
  return s.provider === 'gemini' || s.provider in WHISPER;
}

/** Gemini için: kaydı 16 kHz tek kanallı WAV'a çevirir (WebM/Opus her sürümde kabul edilmiyor) */
async function toWav(audio: Blob): Promise<Blob> {
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AC();
  let decoded: AudioBuffer;
  try {
    decoded = await ctx.decodeAudioData(await audio.arrayBuffer());
  } finally {
    void ctx.close().catch(() => undefined);
  }
  const rate = 16000;
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * rate)), rate);
  const src = off.createBufferSource();
  src.buffer = decoded;
  src.connect(off.destination);
  src.start();
  const pcm = (await off.startRendering()).getChannelData(0);
  const buf = new ArrayBuffer(44 + pcm.length * 2);
  const v = new DataView(buf);
  const str = (o: number, t: string) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + pcm.length * 2, true);
  str(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
  return new Blob([buf], { type: 'audio/wav' });
}

const b64 = (blob: Blob) =>
  new Promise<string>((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => no(r.error);
    r.readAsDataURL(blob);
  });

/** Ses kaydını yazıya çevirir. `lang`: kaydın dili (varsayılan arayüz dili) */
export async function transcribe(audio: Blob, opts: { lang?: 'tr' | 'en'; signal?: AbortSignal } = {}): Promise<string> {
  const s = getAi();
  const lang = opts.lang ?? (getLang() === 'en' ? 'en' : 'tr');
  if (!canTranscribe(s))
    throw new AiError('notfound', __('Ses kaydını yazıya çevirmek için Asistan bağlantısında Google Gemini, Groq ya da OpenAI seçili olmalı.'));
  if (s.provider === 'gemini') {
    const wav = await toWav(audio);
    const prompt =
      lang === 'tr'
        ? 'Bu ses kaydını söylendiği gibi Türkçe olarak yazıya dök. Noktalama işaretlerini ekle. Yalnızca dökümü yaz; başlık, açıklama ya da tırnak ekleme. Konuşma yoksa boş bırak.'
        : 'Transcribe this audio verbatim in English with punctuation. Output only the transcript, no headings or comments. If there is no speech, output nothing.';
    const res = await call(s, `/models/${encodeURIComponent(s.model || 'gemini-flash-latest')}:generateContent`, {
      method: 'POST',
      signal: opts.signal,
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }, { inline_data: { mime_type: 'audio/wav', data: await b64(wav) } }] }],
        generationConfig: { temperature: 0 },
      }),
    });
    const j = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    return (j.candidates?.[0]?.content?.parts ?? [])
      .map((p) => p.text ?? '')
      .join('')
      .trim();
  }
  const ext = /mp4|aac/.test(audio.type) ? 'm4a' : /ogg/.test(audio.type) ? 'ogg' : 'webm';
  const fd = new FormData();
  fd.append('file', new File([audio], `kayit.${ext}`, { type: audio.type || 'audio/webm' }));
  fd.append('model', WHISPER[s.provider]);
  fd.append('language', lang);
  fd.append('response_format', 'json');
  const res = await call(s, '/audio/transcriptions', { method: 'POST', body: fd, signal: opts.signal });
  const j = (await res.json()) as { text?: string };
  return (j.text ?? '').trim();
}
