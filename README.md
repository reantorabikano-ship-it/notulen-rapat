# Notulen Rapat AI

Aplikasi web untuk merekam rapat, menandai pembicara, mentranskripsi (Groq Whisper), dan menyusun notulen dengan AI.

## Pengaturan di Netlify (Environment variables)
- `GROQ_API_KEY` — kunci dari console.groq.com (wajib)
- `APP_PASSWORD` — kata sandi aplikasi buatan sendiri (disarankan)
- `GROQ_CHAT_MODEL` — opsional, nama model ringkasan jika model bawaan tidak tersedia
- `GROQ_STT_MODEL` — opsional, bawaan `whisper-large-v3`

Setelah mengubah variabel, lakukan deploy ulang.
