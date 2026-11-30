# Panduan Setup & Deployment FiiTools (`fiitools.web.id`)

## 1. Struktur Folder Proyek Next.js (Vercel)
Salin isi folder `deploy/nextjs-vercel/` ke repositori GitHub Anda (bersama `.github/workflows/build-apk.yml` dan logo `public/assets/aistudio/20261024_132559_326aee7b.png`):

```text
fiitools/
├── .github/
│   └── workflows/
│       └── build-apk.yml
├── public/
│   └── fiitools-logo.png
├── supabase/
│   └── schema.sql
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   └── builds/
│   │   │       ├── upload-url/route.ts
│   │       │       ├── trigger/route.ts
│   │       │       └── callback/route.ts
│   │   ├── globals.css
│   │   ├── layout.tsx
│   │   └── page.tsx
│   ├── components/
│   │   └── FiiToolsDashboard.tsx
│   └── lib/
│       └── supabase.ts
├── next.config.ts
└── package.json
```

---

## 2. Setup Supabase (Database, Realtime & Storage CORS)
1. Buka **Supabase Dashboard → SQL Editor**, jalankan seluruh isi `supabase/schema.sql`.
2. Pastikan tabel `public.builds` muncul pada **Database → Replication → supabase_realtime**.
3. Konfigurasi **Storage CORS** (Supabase Dashboard → Storage → Settings atau via Management API) untuk mengizinkan origin:
   - `https://fiitools.web.id`
   - `http://localhost:3000`
   Metode yang diizinkan: `GET, POST, PUT, HEAD, OPTIONS` dengan header `authorization, x-client-info, apikey, content-type, x-upsert`.

---

## 3. Environment Variables di Vercel
Tambahkan variabel berikut di **Vercel → Project → Settings → Environment Variables**:

| Nama Variabel | Scope | Keterangan |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Client & Server | URL project Supabase (`https://xxxx.supabase.co`) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Client & Server | Public anon key (dibatasi RLS read-only) |
| `SUPABASE_URL` | Server Only | URL project Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | Server Only | Rahasia! Dipakai `/api/builds/*` untuk Signed URL & insert |
| `GITHUB_TOKEN` | Server Only | Fine-Grained PAT (`Actions: Read and write`, `Contents: Read and write`) |
| `GITHUB_OWNER` | Server Only | Username / Organisasi pemilik repo |
| `GITHUB_REPO` | Server Only | Nama repositori GitHub |
| `GITHUB_WORKFLOW_FILE` | Server Only | `build-apk.yml` |
| `GITHUB_REF` | Server Only | Branch utama (`main`) |
| `BUILD_WEBHOOK_SECRET` | Server Only | Secret acak panjang untuk verifikasi callback GitHub Actions |

---

## 4. Secrets di GitHub Repository (`Settings → Secrets and variables → Actions`)
| Nama Secret | Keterangan |
|---|---|
| `SUPABASE_URL` | URL project Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | Service role key untuk update status & upload `.apk` ke `apk-outputs` |
| `BUILD_WEBHOOK_SECRET` | Sama persis dengan `BUILD_WEBHOOK_SECRET` di Vercel |
| `FIITOOLS_CALLBACK_URL` | `https://fiitools.web.id/api/builds/callback` |

---

## 5. Menghubungkan Domain `fiitools.web.id` di Vercel
1. Deploy project Next.js di Vercel.
2. Masuk ke **Vercel Project → Settings → Domains**, tambahkan `fiitools.web.id` dan `www.fiitools.web.id` (redirect `www` ke apex `fiitools.web.id`).
3. Pada panel DNS registrar domain `.web.id` Anda (Cloudflare / Niagahoster / Rumahweb / IDwebhost):
   - Tambahkan **A Record**: Host `@` → Value `76.76.21.21`
   - Tambahkan **CNAME Record**: Host `www` → Value `cname.vercel-dns.com`
4. Tunggu propagasi DNS dan penerbitan sertifikat SSL otomatis Let's Encrypt oleh Vercel (biasanya 1–10 menit) hingga status domain menjadi **Valid Configuration**.
