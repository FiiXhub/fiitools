# Panduan Migrasi Penuh FiiTools SaaS ke Domain Sendiri (`fiitools.web.id`) & Gmail Anda

Dokumen ini berisi panduan teknis langkah demi langkah secara lengkap dan profesional untuk melepaskan FiiTools SaaS dari domain uji coba AI Studio (`*.run.app`) dan menghubungkannya langsung ke domain Anda **`fiitools.web.id`**, menggunakan akun Gmail utama **`fiihostdev@gmail.com`**, serta mengkonfigurasi Vercel, Supabase, dan OAuth tanpa dependensi luar.

---

## 1. Konfigurasi Domain Utama (`fiitools.web.id`) di Vercel

1. Buka dashboard proyek Anda di [Vercel](https://vercel.com) → Pilih Project FiiTools.
2. Masuk ke **Settings** → **Domains**.
3. Tambahkan domain utama Anda:
   - Ketik: `fiitools.web.id` (pilih *Redirect www to apex* atau sebaliknya).
   - Ketik: `www.fiitools.web.id`.
4. Atur DNS di penyedia domain Anda (Cloudflare, Niagahoster, Rumahweb, dll.):
   - **A Record**: `@` → `76.76.21.21` (atau IP Vercel Anda)
   - **CNAME Record**: `www` → `cname.vercel-dns.com`
5. Tunggu proses verifikasi SSL otomatis selesai (biasanya 1–5 menit).

---

## 2. Pengaturan Variabel Lingkungan (*Environment Variables*) di Vercel

Masuk ke Vercel Project → **Settings** → **Environment Variables**, lalu tambahkan variabel berikut untuk lingkungan **Production**:

| Variable Key | Nilai / Contoh | Keterangan |
|---|---|---|
| `APP_URL` | `https://fiitools.web.id` | **Wajib**: URL utama aplikasi untuk callback OAuth & redirect |
| `OWNER_ADMIN_EMAIL` | `fiihostdev@gmail.com` | **Wajib**: Email admin utama dengan hak akses Command Center Owner |
| `SAAS_SESSION_SECRET` | *(string acak 64 karakter hex)* | Kunci AES-256-GCM enkripsi cookie sesi & state OAuth |
| `BUILD_WEBHOOK_SECRET` | *(string acak 32 karakter hex)* | Token Bearer verifikasi callback dari GitHub Actions runner |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://xxxx.supabase.co` | Endpoint Supabase Project Anda |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `eyJ...` | Supabase Anon / Public Key untuk Realtime SELECT |
| `SUPABASE_URL` | `https://xxxx.supabase.co` | Endpoint Supabase (Server Side) |
| `SUPABASE_SERVICE_ROLE_KEY` | `eyJ...` | Supabase Service Role Key (Wajib untuk Signed URL & Storage) |
| `GOOGLE_OAUTH_CLIENT_ID` | `xxx.apps.googleusercontent.com` | Dari Google Cloud Console |
| `GOOGLE_OAUTH_CLIENT_SECRET` | `GOCSPX-xxx` | Dari Google Cloud Console |
| `GITHUB_OAUTH_CLIENT_ID` | `Iv1.xxx` | Dari GitHub Developer Settings (OAuth App) |
| `GITHUB_OAUTH_CLIENT_SECRET` | `xxx` | Dari GitHub Developer Settings (OAuth App) |
| `GITHUB_TOKEN` | `github_pat_xxx` | Fine-Grained Personal Access Token (Workflow R/W, Contents R/W) |
| `GITHUB_OWNER` | `FiiXhub` | Username atau Organisasi GitHub Anda |
| `GITHUB_REPO` | `fiitools` | Nama Repository GitHub yang memuat `build-apk.yml` |

---

## 3. Konfigurasi Google Cloud Console (OAuth 2.0)

1. Buka [Google Cloud Console](https://console.cloud.google.com/) → Pilih / Buat Project.
2. Masuk ke **APIs & Services** → **OAuth consent screen** (atur tipe *External*, isi nama app `FiiTools`, email support `fiihostdev@gmail.com`).
3. Masuk ke **Credentials** → **Create Credentials** → **OAuth client ID** (Pilih *Web application*).
4. Tambahkan **Authorized JavaScript Origins**:
   - `https://fiitools.web.id`
   - `https://www.fiitools.web.id`
5. Tambahkan **Authorized redirect URIs**:
   - `https://fiitools.web.id/api/auth/google/callback`
   - `https://www.fiitools.web.id/api/auth/google/callback`
6. Salin **Client ID** dan **Client Secret** ke variabel Vercel.

---

## 4. Konfigurasi GitHub OAuth App & Repository Secrets

### A. GitHub OAuth App (Untuk Login & Baca Repository Pengguna)
1. Buka [GitHub Developer Settings](https://github.com/settings/developers) → **OAuth Apps** → **New OAuth App**.
2. **Application name**: `FiiTools SaaS`
3. **Homepage URL**: `https://fiitools.web.id`
4. **Authorization callback URL**: `https://fiitools.web.id/api/auth/github/callback`
5. Salin *Client ID* dan buat *Client Secret*, masukkan ke Vercel.

### B. Repository Secrets (Untuk Runner GitHub Actions Kompilasi APK)
Buka Repository GitHub Anda (`FiiXhub/fiitools`) → **Settings** → **Secrets and variables** → **Actions**, lalu tambahkan Secret berikut:
- `SUPABASE_URL`: URL project Supabase Anda
- `SUPABASE_SERVICE_ROLE_KEY`: Service Role Key Supabase
- `BUILD_WEBHOOK_SECRET`: Token rahasia yang sama persis dengan di Vercel
- `FIITOOLS_CALLBACK_URL`: `https://fiitools.web.id/api/builds/callback`

---

## 5. Setup Database Supabase (`supabase/schema.sql`)

Buka SQL Editor di [Supabase Dashboard](https://supabase.com) Anda dan jalankan skrip migrasi dari file `/supabase/schema.sql` di proyek ini untuk membuat tabel `users`, `builds`, `invoices`, `audit_logs`, `oauth_identities`, serta mengaktifkan RLS (*Row Level Security*) multi-tenant isolation.

---

## 6. Android App Links & Deep Linking untuk `.apk` Native (OAuth Kembali ke Aplikasi)

Agar login Google & GitHub di dalam file `.apk` memakai **Chrome Custom Tabs** dan callback otomatis kembali ke aplikasi `.apk` (bukan terbuka di browser Chrome eksternal):

1. **Ambil SHA-256 Fingerprint Keystore APK Anda** (`debug` atau `release`):
   ```bash
   keytool -list -v -keystore your-release-key.jks -alias your-alias
   ```
   Salin baris `SHA256:` (format `AA:BB:CC:...`).
2. **Pasang Environment Variable di Vercel**:
   - `ANDROID_APP_PACKAGE_NAME`: misalnya `id.web.fiitools.app`
   - `ANDROID_SHA256_CERT_FINGERPRINTS`: tempel SHA-256 fingerprint Anda (pisahkan koma jika lebih dari satu keystore).
3. **Verifikasi Endpoint Digital Asset Links**:
   Pastikan `https://fiitools.web.id/.well-known/assetlinks.json` mengembalikan JSON valid dengan `package_name` dan `sha256_cert_fingerprints` Anda (`HTTP 200`, `Content-Type: application/json`).
4. **Konfigurasi Otomatis di Build `.apk` FiiTools**:
   Konverter Web ke APK FiiTools secara otomatis menyisipkan `android:launchMode="singleTask"`, `<intent-filter android:autoVerify="true">` untuk `/api/auth/` dan `/auth/`, Chrome Custom Tabs (`androidx.browser:browser`), serta `onNewIntent()` agar sesi login langsung aktif di dalam aplikasi Android.

