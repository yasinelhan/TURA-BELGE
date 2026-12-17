// Hazır sağlayıcılar ve varsayılan yollar (bulut sürümü).
// Hepsi OpenAI uyumlu uç nokta sunar. Model adları zamanla değişir; panelde
// "Dene" güncel listeyi çeker ve yollar oradan düzeltilir.

export const HAZIR_SAGLAYICILAR = [
  { id: "groq", ad: "Groq", adres: "https://api.groq.com/openai/v1", ucret: "ucretsiz",
    anahtarSayfasi: "https://console.groq.com/keys", not: "Çok hızlı; ücretsiz katmanda dakika/gün sınırı var. Whisper ile sesten yazıya." },
  { id: "gemini", ad: "Google Gemini", adres: "https://generativelanguage.googleapis.com/v1beta/openai", ucret: "ucretsiz",
    anahtarSayfasi: "https://aistudio.google.com/apikey", not: "Ücretsiz katman cömert; uzun bağlam, görsel/el yazısı okuma, gömme (arama)." },
  { id: "cerebras", ad: "Cerebras", adres: "https://api.cerebras.ai/v1", ucret: "ucretsiz",
    anahtarSayfasi: "https://cloud.cerebras.ai", not: "Saniyede binlerce token; ücretsiz katman var." },
  { id: "openrouter", ad: "OpenRouter", adres: "https://openrouter.ai/api/v1", ucret: "karisik",
    anahtarSayfasi: "https://openrouter.ai/settings/keys", not: "Tek anahtarla yüzlerce model. ':free' ile bitenler ve openrouter/free ücretsiz.",
    basliklar: { "HTTP-Referer": "https://nahle.com.tr", "X-Title": "TURA" } },
  { id: "mistral", ad: "Mistral", adres: "https://api.mistral.ai/v1", ucret: "ucretsiz",
    anahtarSayfasi: "https://console.mistral.ai/api-keys", not: "Ücretsiz deneme planı (Experiment) var; görsel okuyabilen modelleri var." },
  { id: "openai", ad: "OpenAI", adres: "https://api.openai.com/v1", ucret: "ucretli",
    anahtarSayfasi: "https://platform.openai.com/api-keys", not: "Ücretli. Whisper ve gömme de var." },
  { id: "anthropic", ad: "Anthropic Claude", adres: "https://api.anthropic.com/v1", ucret: "ucretli",
    anahtarSayfasi: "https://console.anthropic.com/settings/keys", not: "Ücretli. OpenAI uyumlu katmanı üzerinden.",
    basliklar: { "anthropic-version": "2023-06-01" }, anahtarBasligi: "x-api-key" },
  { id: "deepseek", ad: "DeepSeek", adres: "https://api.deepseek.com/v1", ucret: "ucretli",
    anahtarSayfasi: "https://platform.deepseek.com/api_keys", not: "Ücretli ama ucuz." },
  { id: "xai", ad: "xAI Grok", adres: "https://api.x.ai/v1", ucret: "ucretli",
    anahtarSayfasi: "https://console.x.ai", not: "Ücretli. (Groq ile karıştırmayın: bu Grok.)" },
  { id: "together", ad: "Together AI", adres: "https://api.together.xyz/v1", ucret: "ucretli",
    anahtarSayfasi: "https://api.together.ai/settings/api-keys", not: "Ücretli; açık modeller." },
  // ——— ek sağlayıcılar (0.3) ———
  { id: "github", ad: "GitHub Models", adres: "https://models.github.ai/inference", ucret: "ucretsiz",
    modellerAdresi: "https://models.github.ai/catalog/models",
    anahtarSayfasi: "https://github.com/settings/personal-access-tokens", not: "GitHub hesabıyla ücretsiz (günlük sınırlı): OpenAI, DeepSeek, Llama, Phi, Mistral… Anahtar: 'models: read' izinli kişisel erişim jetonu." },
  { id: "huggingface", ad: "Hugging Face", adres: "https://router.huggingface.co/v1", ucret: "karisik",
    anahtarSayfasi: "https://huggingface.co/settings/tokens", not: "Binlerce açık model, birçok altyapı üzerinden. Aylık küçük ücretsiz kredi." },
  { id: "sambanova", ad: "SambaNova", adres: "https://api.sambanova.ai/v1", ucret: "ucretsiz",
    anahtarSayfasi: "https://cloud.sambanova.ai/apis", not: "Çok hızlı; ücretsiz katman var (Llama, DeepSeek, Qwen)." },
  { id: "nvidia", ad: "NVIDIA NIM", adres: "https://integrate.api.nvidia.com/v1", ucret: "ucretsiz",
    anahtarSayfasi: "https://build.nvidia.com", not: "Geliştirici hesabına ücretsiz deneme kredisi; çok sayıda açık model." },
  { id: "chutes", ad: "Chutes", adres: "https://llm.chutes.ai/v1", ucret: "karisik",
    anahtarSayfasi: "https://chutes.ai", not: "Merkeziyetsiz altyapı; ucuz, bazı modeller ücretsiz." },
  { id: "cohere", ad: "Cohere", adres: "https://api.cohere.ai/compatibility/v1", ucret: "ucretsiz",
    anahtarSayfasi: "https://dashboard.cohere.com/api-keys", not: "Deneme anahtarı ücretsiz (sınırlı); Command modelleri, çok dilli gömme." },
  { id: "workersai", ad: "Cloudflare Workers AI", adres: "https://api.cloudflare.com/client/v4/accounts/HESAP_KIMLIGI/ai/v1", ucret: "ucretsiz", varsayilanKapali: true,
    anahtarSayfasi: "https://dash.cloudflare.com/profile/api-tokens", not: "Eşitleme sunucusunun hesabı. Günlük ücretsiz pay. Adresteki HESAP_KIMLIGI'ni değiştirin; jetonda 'Workers AI' izni olsun.",
    denemeModeli: "@cf/meta/llama-3.1-8b-instruct" },
  { id: "ollamabulut", ad: "Ollama Cloud", adres: "https://ollama.com/v1", ucret: "karisik",
    anahtarSayfasi: "https://ollama.com/settings/keys", not: "Ollama'nın bulut modelleri, kurulum gerektirmez; ücretsiz katman var." },
  { id: "yerelollama", ad: "Bilgisayarımdaki Ollama (tünel)", adres: "https://ollama.ALAN-ADINIZ.com/v1", ucret: "yerel", anahtarGerekmez: true, varsayilanKapali: true,
    anahtarSayfasi: "https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/", not: "Bulut, bilgisayarınızdaki 127.0.0.1'e ulaşamaz. Ollama'yı Cloudflare Tunnel ile bir https adresine açıp buraya yazın; bilgisayar açıkken kullanılır, kapalıysa atlanır. LM Studio için de aynısı." },
  { id: "fireworks", ad: "Fireworks AI", adres: "https://api.fireworks.ai/inference/v1", ucret: "ucretli",
    anahtarSayfasi: "https://fireworks.ai/account/api-keys", not: "Ücretli; hızlı açık modeller." },
  { id: "deepinfra", ad: "DeepInfra", adres: "https://api.deepinfra.com/v1/openai", ucret: "ucretli",
    anahtarSayfasi: "https://deepinfra.com/dash/api_keys", not: "Ücretli ama çok ucuz; açık modeller." },
  { id: "nebius", ad: "Nebius Token Factory", adres: "https://api.tokenfactory.nebius.com/v1", ucret: "ucretli",
    anahtarSayfasi: "https://tokenfactory.nebius.com", not: "Avrupa'da barındırma; açık modeller." },
  { id: "hyperbolic", ad: "Hyperbolic", adres: "https://api.hyperbolic.xyz/v1", ucret: "ucretli",
    anahtarSayfasi: "https://app.hyperbolic.xyz/settings", not: "Ucuz açık modeller." },
  { id: "perplexity", ad: "Perplexity", adres: "https://api.perplexity.ai", ucret: "ucretli", denemeModeli: "sonar",
    anahtarSayfasi: "https://www.perplexity.ai/account/api/keys", not: "İnternette arayıp kaynak gösteren cevaplar (sonar modelleri)." },
  { id: "moonshot", ad: "Moonshot Kimi", adres: "https://api.moonshot.ai/v1", ucret: "ucretli",
    anahtarSayfasi: "https://platform.moonshot.ai/console/api-keys", not: "Kimi modelleri; uzun bağlam, ajan işleri." },
  { id: "qwen", ad: "Alibaba Qwen", adres: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1", ucret: "ucretli",
    anahtarSayfasi: "https://modelstudio.console.alibabacloud.com", not: "Qwen modelleri (uluslararası bölge); yeni hesaplara deneme kotası." },
  { id: "zai", ad: "Z.ai GLM", adres: "https://api.z.ai/api/paas/v4", ucret: "ucretli",
    anahtarSayfasi: "https://z.ai/manage-apikey/apikey-list", not: "GLM modelleri; bazı hızlı modeller ücretsiz." },
  { id: "minimax", ad: "MiniMax", adres: "https://api.minimax.io/v1", ucret: "ucretli",
    anahtarSayfasi: "https://www.minimax.io/platform", not: "MiniMax modelleri." },
  { id: "vercel", ad: "Vercel AI Gateway", adres: "https://ai-gateway.vercel.sh/v1", ucret: "ucretli",
    anahtarSayfasi: "https://vercel.com/dashboard/ai-gateway", not: "Tek anahtarla birçok şirketin modeli (OpenRouter'a benzer)." },
];

export const TUR = { sohbet: "sohbet", ses: "ses", gomme: "gomme" };

export function varsayilanYollar() {
  const a = (saglayici, model) => ({ saglayici, model });
  return [
    { ad: "hizli", tur: "sohbet", aciklama: "Kısa, kolay işler: başlık önerisi, kısa cevap, düzeltme. En ucuz ve en hızlı.",
      adimlar: [a("groq", "llama-3.1-8b-instant"), a("cerebras", "gpt-oss-120b"), a("gemini", "gemini-flash-latest"), a("openrouter", "openrouter/free")] },
    { ad: "genel", tur: "sohbet", aciklama: "Günlük işler: özet, soru-cevap, yazım, çeviri.",
      adimlar: [a("groq", "llama-3.3-70b-versatile"), a("gemini", "gemini-flash-latest"), a("cerebras", "gpt-oss-120b"), a("mistral", "mistral-small-latest"), a("openrouter", "openrouter/free")] },
    { ad: "akilli", tur: "sohbet", aciklama: "Zor işler: akıl yürütme, matematik, kod, derin analiz.",
      adimlar: [a("gemini", "gemini-pro-latest"), a("groq", "openai/gpt-oss-120b"), a("cerebras", "gpt-oss-120b"), a("gemini", "gemini-flash-latest"), a("openrouter", "openrouter/free")] },
    { ad: "uzun", tur: "sohbet", aciklama: "Çok uzun belgeler (yüzlerce sayfa): büyük bağlamlı modeller.",
      adimlar: [a("gemini", "gemini-flash-latest"), a("gemini", "gemini-pro-latest"), a("openrouter", "openrouter/free")] },
    { ad: "gorsel", tur: "sohbet", aciklama: "Görsel içeren istekler: el yazısı, fotoğraf, taranmış sayfa okuma.",
      adimlar: [a("gemini", "gemini-flash-latest"), a("mistral", "mistral-small-latest"), a("openrouter", "openrouter/free"), a("openai", "gpt-4o-mini")] },
    { ad: "ses", tur: "ses", aciklama: "Sesten yazıya (Whisper).",
      adimlar: [a("groq", "whisper-large-v3-turbo"), a("groq", "whisper-large-v3"), a("openai", "whisper-1")] },
    { ad: "gomme", tur: "gomme", aciklama: "Metin gömme: belgede anlamsal arama, benzerlik.",
      adimlar: [a("gemini", "gemini-embedding-001"), a("mistral", "mistral-embed"), a("openai", "text-embedding-3-small")] },
  ];
}

// Uygulama şablonları: hazır izinli kökenler (CORS)
export const UYGULAMA_SABLONLARI = {
  "TURA Belge": ["app://tura", "https://yasinelhan.github.io", "capacitor://localhost", "https://localhost", "http://localhost:5173"],
  "TURA Odak": ["capacitor://localhost", "https://localhost", "http://localhost:5173"],
  "TURA Huzur": ["https://huzur.local", "http://127.0.0.1:42782"],
};
