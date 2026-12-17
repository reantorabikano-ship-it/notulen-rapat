// Netlify Edge Function: menyusun notulen dengan Google Gemini.

const MODELS = ['gemini-flash-latest', 'gemini-2.5-flash', 'gemini-flash-lite-latest'];
const env = (k) => Netlify.env.get(k);

function json(obj, status = 200, retryAfter) {
  const headers = { 'content-type': 'application/json' };
  if (retryAfter) headers['retry-after'] = String(retryAfter);
  return new Response(JSON.stringify(obj), { status, headers });
}

function retryDelay(data) {
  const d = (data?.error?.details || []).find((x) => x.retryDelay)?.retryDelay;
  return d ? Math.ceil(parseFloat(d)) : 30;
}

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'Gunakan metode POST.' }, 405);

  const key = env('GEMINI_API_KEY');
  if (!key) return json({ error: 'GEMINI_API_KEY belum diatur di Netlify (Environment variables), atau situs belum di-deploy ulang.' }, 500);
  const pass = env('APP_PASSWORD');
  if (pass && req.headers.get('x-app-password') !== pass) return json({ error: 'Kata sandi aplikasi salah.' }, 401);

  let body;
  try { body = await req.json(); } catch { return json({ error: 'Permintaan tidak valid.' }, 400); }

  if (body.ping) {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', { headers: { 'x-goog-api-key': key } });
    if (r.ok) return json({ ok: true });
    let d = {};
    try { d = await r.json(); } catch {}
    return json({ error: 'Kunci Gemini (GEMINI_API_KEY) tidak valid: ' + (d?.error?.message || r.status) }, 500);
  }

  const messages = Array.isArray(body.messages) ? body.messages : null;
  if (!messages) return json({ error: 'Pesan kosong.' }, 400);
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
  const contents = messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: String(m.content) }] }));

  const models = [env('GEMINI_MODEL'), ...MODELS].filter(Boolean);
  let lastError = 'Tidak ada model Gemini yang tersedia.';

  for (const model of [...new Set(models)]) {
    const payload = {
      contents,
      generationConfig: { temperature: 0.2, maxOutputTokens: 8192, thinkingConfig: { thinkingBudget: 0 } },
    };
    if (system) payload.systemInstruction = { parts: [{ text: system }] };

    let r, data, msg;
    for (let attempt = 0; attempt < 2; attempt++) {
      r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      data = {};
      try { data = await r.json(); } catch {}
      msg = data?.error?.message || `Gemini error ${r.status}`;
      if (r.status === 400 && /thinking/i.test(msg) && payload.generationConfig.thinkingConfig) {
        delete payload.generationConfig.thinkingConfig;
        continue;
      }
      break;
    }

    if (r.ok) {
      const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
      if (text) return json({ text, model });
      lastError = 'Gemini tidak memberi jawaban (mungkin terblokir filter keamanan).';
      continue;
    }
    lastError = msg;
    if (r.status === 429) return json({ error: 'Batas gratis Gemini tercapai: ' + msg }, 429, retryDelay(data));
    if (r.status === 403 || r.status === 401) return json({ error: 'Kunci Gemini ditolak: ' + msg }, 500);
    if (r.status === 404) continue;
    if (r.status >= 500) return json({ error: msg }, 502);
    return json({ error: msg }, r.status);
  }
  return json({ error: lastError }, 500);
};

export const config = { path: '/api/summarize' };
