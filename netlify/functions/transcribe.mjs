// Netlify Function: mengirim potongan audio ke Groq Whisper dan mengembalikan teks + waktu tiap kalimat.
// Kunci Groq disimpan di Environment variable GROQ_API_KEY (tidak pernah terlihat di browser).

const env = (k) => globalThis.Netlify?.env?.get(k) ?? process.env[k];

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

  let form;
  try { form = await req.formData(); } catch { return json({ error: 'Data audio tidak terbaca.' }, 400); }
  const file = form.get('file');
  if (!file || typeof file === 'string') return json({ error: 'File audio tidak ditemukan.' }, 400);

  const out = new FormData();
  out.append('file', file, file.name || 'audio.webm');
  out.append('model', env('GROQ_STT_MODEL') || 'whisper-large-v3');
  out.append('language', String(form.get('language') || 'id').slice(0, 2));
  out.append('response_format', 'verbose_json');
  out.append('temperature', '0');
  const prompt = form.get('prompt');
  if (prompt) out.append('prompt', String(prompt).slice(0, 600));

  let r;
  try {
    r = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}` },
      body: out,
    });
  } catch {
    return json({ error: 'Server tidak bisa menghubungi Groq.' }, 502);
  }

  const txt = await r.text();
  let data = {};
  try { data = JSON.parse(txt); } catch {}
  if (!r.ok) return json({ error: data?.error?.message || `Groq error ${r.status}` }, r.status, r.headers.get('retry-after'));

  // Buang potongan yang kemungkinan besar hanya hening (Whisper kadang "berhalusinasi" saat sunyi)
  const segments = (data.segments || [])
    .filter((s) => !(s.no_speech_prob > 0.7 && s.avg_logprob < -0.6))
    .map((s) => ({ start: s.start, end: s.end, text: s.text }));

  return json({ text: segments.map((s) => s.text).join(' ').trim(), segments });
};

export const config = { path: '/api/transcribe' };
