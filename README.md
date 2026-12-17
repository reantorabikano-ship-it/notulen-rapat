# Notulen Rapat AI

Aplikasi web untuk merekam rapat, menandai pembicara, mentranskripsi (Google Gemini), dan menyusun notulen dengan AI.

## Pengaturan di Netlify (Environment variables)
Tidak ada yang wajib. Gemini diakses lewat **Netlify AI Gateway** (otomatis, memakai kredit bulanan Netlify).
- `APP_PASSWORD` — opsional, kata sandi aplikasi
- `GEMINI_MODEL` — opsional, nama model Gemini jika model bawaan tidak tersedia

Setelah mengubah variabel, lakukan deploy ulang.
