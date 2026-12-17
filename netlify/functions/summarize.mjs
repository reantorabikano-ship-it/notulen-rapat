// Netlify Function: meneruskan permintaan ringkasan ke model obrolan Groq.
// Jika model utama tidak tersedia lagi, otomatis mencoba model cadangan.

const env = (k) => globalThis.Netlify?.env?.get(k) ?? process.env[k];
const MODELS = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b'];
const FAST = 'openai/gpt-oss-20b';

function json(obj, status = 200, retryAfter) {
  const headers = { 'content-type': 'application/json' };
  if (retryAfter) headers['retry-after'] = retryAfter;
  return new Response(JSON.stringify(obj), { status, headers });
}

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'Gunakan metode POST.' }, 405);

  const key = env('GROQ_API_KEY');
  if (!key) return json({ error: 'GROQ_API_KEY belum diatur di Netlify (Environment variables), atau situs belum di-deploy ulang.' }, 500);

  const pass = env('APP_PASSWORD');
  if (pass && req.headers.get('x-app-password') !== pass) return json({ error: 'Kata sandi aplikasi salah.' }, 401);

  let body;
  try { body = await req.json(); } catch { return json({ error: 'Permintaan tidak valid.' }, 400); }

  // Uji koneksi: periksa apakah kunci Groq valid
  if (body.ping) {
    const r = await fetch('https://api.groq.com/openai/v1/models', { headers: { Authorization: `Bearer ${key}` } });
    if (r.ok) return json({ ok: true });
    return json({ error: r.status === 401 ? 'Kunci Groq (GROQ_API_KEY) tidak valid.' : `Groq error ${r.status}` }, r.status === 401 ? 500 : r.status);
  }

  const messages = Array.isArray(body.messages) ? body.messages : null;
  if (!messages) return json({ error: 'Pesan kosong.' }, 400);
  const maxTokens = Math.min(Number(body.max_tokens) || 2500, 4000);

  let list = [env('GROQ_CHAT_MODEL'), ...MODELS].filter(Boolean);
  if (body.fast) list = [FAST, ...list];
  list = [...new Set(list)];

  let lastError = 'Tidak ada model Groq yang tersedia.';
  for (const model of list) {
    const payload = { model, messages, temperature: 0.2, max_tokens: maxTokens };
    if (model.startsWith('openai/gpt-oss')) payload.reasoning_effort = 'low';

    let r;
    try {
      r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
    } catch {
      return json({ error: 'Server tidak bisa menghubungi Groq.' }, 502);
    }

    const txt = await r.text();
    let data = {};
    try { data = JSON.parse(txt); } catch {}

    if (r.ok) {
      const content = (data?.choices?.[0]?.message?.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
      if (content) return json({ text: content, model });
      lastError = 'Model tidak memberi jawaban.';
      continue;
    }

    lastError = data?.error?.message || `Groq error ${r.status}`;
    // Model sudah tidak ada / tidak dikenal → coba model berikutnya
    if (r.status === 404 || (r.status === 400 && /model|decommission|not found|does not exist|reasoning/i.test(lastError))) continue;
    return json({ error: lastError }, r.status, r.headers.get('retry-after'));
  }
  return json({ error: lastError + ' Atur nama model di GROQ_CHAT_MODEL.' }, 500);
};

export const config = { path: '/api/summarize' };
