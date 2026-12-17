// Netlify Edge Function: mengubah potongan audio menjadi teks + waktu tiap kalimat dengan Google Gemini.
// Kunci disimpan di Environment variable GEMINI_API_KEY (tidak pernah terlihat di browser).

const MODELS = ['gemini-3.8-flash', 'gemini-flash-latest', 'gemini-3.1-flash-lite'];
// Kunci & alamat Gemini disuntikkan otomatis oleh Netlify AI Gateway (tanpa API key milik sendiri).
const baseUrl = () => (Netlify.env.get('GOOGLE_GEMINI_BASE_URL') || 'https://generativelanguage.googleapis.com').replace(/\/$/, '');
const THINKING = [{ thinkingLevel: 'minimal' }, { thinkingBudget: 0 }, null];
const env = (k) => Netlify.env.get(k);

function json(obj, status = 200, retryAfter) {
  const headers = { 'content-type': 'application/json' };
  if (retryAfter) headers['retry-after'] = String(retryAfter);
  return new Response(JSON.stringify(obj), { status, headers });
}

function toBase64(buf) {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function retryDelay(data) {
  const d = (data?.error?.details || []).find((x) => x.retryDelay)?.retryDelay;
  return d ? Math.ceil(parseFloat(d)) : 30;
}

async function callGemini(model, key, body) {
  const r = await fetch(`${baseUrl()}/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  let data = {};
  try { data = await r.json(); } catch {}
  return { r, data, msg: data?.error?.message || `Gemini error ${r.status}` };
}

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'Gunakan metode POST.' }, 405);

  const key = env('GEMINI_API_KEY');
  if (!key) return json({ error: 'Netlify AI Gateway belum aktif. Pastikan proyek sudah pernah di-deploy ke produksi dan fitur AI tidak dimatikan di pengaturan tim Netlify.' }, 500);
  const pass = env('APP_PASSWORD');
  if (pass && req.headers.get('x-app-password') !== pass) return json({ error: 'Kata sandi aplikasi salah.' }, 401);

  let form;
  try { form = await req.formData(); } catch { return json({ error: 'Data audio tidak terbaca.' }, 400); }
  const file = form.get('file');
  if (!file || typeof file === 'string') return json({ error: 'File audio tidak ditemukan.' }, 400);

  const baseMime = (file.type || 'audio/webm').split(';')[0];
  const mimes = [baseMime];
  if (baseMime === 'audio/webm') mimes.push('video/webm');
  if (baseMime === 'audio/mp4' || baseMime === 'audio/x-m4a') mimes.push('video/mp4', 'audio/aac');
  const data64 = toBase64(await file.arrayBuffer());

  const dur = Number(form.get('duration')) || 0;
  const ctx = String(form.get('prompt') || '').slice(0, 600);
  const instruction =
    `Transkripsikan rekaman rapat ini dalam bahasa Indonesia, kata demi kata sesuai yang diucapkan (jangan diringkas, jangan diterjemahkan). ` +
    `Bagi menjadi kalimat/potongan pendek dan beri waktu mulai serta selesai dalam DETIK sejak awal audio` +
    (dur ? ` (panjang audio sekitar ${Math.round(dur)} detik)` : '') +
    `. Jangan menambahkan kata yang tidak diucapkan. Jika tidak ada ucapan sama sekali, kembalikan array kosong.` +
    (ctx ? ` Istilah dan nama yang mungkin muncul: ${ctx}` : '');

  const schema = {
    type: 'ARRAY',
    items: { type: 'OBJECT', properties: { start: { type: 'NUMBER' }, end: { type: 'NUMBER' }, text: { type: 'STRING' } }, required: ['start', 'text'] },
  };

  const models = [env('GEMINI_MODEL'), ...MODELS].filter(Boolean);
  let lastError = 'Tidak ada model Gemini yang tersedia.';

  for (const model of [...new Set(models)]) {
    for (const mime of mimes) {
      let res;
      for (const tc of THINKING) {
        const body = {
          contents: [{ role: 'user', parts: [{ inline_data: { mime_type: mime, data: data64 } }, { text: instruction }] }],
          generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: schema },
        };
        if (tc) body.generationConfig.thinkingConfig = tc;
        res = await callGemini(model, key, body);
        if (!(res.r.status === 400 && /thinking/i.test(res.msg))) break;
      }
      const { r, data, msg } = res;
      if (r.ok) {
        const raw = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
        let segs;
        try { segs = JSON.parse(raw); } catch { segs = raw ? [{ start: 0, end: dur, text: raw }] : []; }
        if (!Array.isArray(segs)) segs = [];
        segs = segs
          .filter((s) => s && String(s.text || '').trim())
          .map((s) => ({ start: Math.max(0, Number(s.start) || 0), end: Number(s.end) || Number(s.start) || 0, text: String(s.text).trim() }));
        return json({ text: segs.map((s) => s.text).join(' '), segments: segs, model });
      }
      lastError = msg;
      if (r.status === 429) return json({ error: 'Batas gratis Gemini tercapai: ' + msg }, 429, retryDelay(data));
      if (r.status === 403 || r.status === 401) return json({ error: 'Akses Gemini ditolak (cek sisa kredit Netlify): ' + msg }, 500);
      if (r.status === 404) break; // model tidak ada → coba model berikutnya
      if (r.status === 400 && /mime|unsupported|format|invalid argument/i.test(msg)) continue; // coba tipe file lain
      if (r.status >= 500) return json({ error: msg }, 502);
      break;
    }
  }
  return json({ error: lastError }, 500);
};

export const config = { path: '/api/transcribe' };
