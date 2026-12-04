import React from "react";
import { CheckCircle2, Globe, KeyRound, ShieldCheck, XCircle } from "lucide-react";
import type { ConfigStatus } from "../types/build";
import type { AuthProvidersStatus } from "../types/saas";

interface DomainSetupViewProps {
  configStatus: ConfigStatus | null;
  providers?: AuthProvidersStatus | null;
}

export const DomainSetupView: React.FC<DomainSetupViewProps> = ({
  configStatus,
  providers,
}) => {
  const vercelEnvVars = [
    { key: "NEXT_PUBLIC_SUPABASE_URL", scope: "Client & Server", desc: "Endpoint proyek Supabase" },
    { key: "NEXT_PUBLIC_SUPABASE_ANON_KEY", scope: "Client & Server", desc: "Public anon key untuk Realtime SELECT" },
    { key: "SUPABASE_URL", scope: "Server Only", desc: "Endpoint proyek Supabase" },
    { key: "SUPABASE_SERVICE_ROLE_KEY", scope: "Server Only", desc: "Kunci privat Signed URL & database SaaS" },
    { key: "OWNER_ADMIN_EMAIL", scope: "Server Only", desc: "fiihostdev@gmail.com (Hak Owner SaaS)" },
    { key: "SAAS_SESSION_SECRET", scope: "Server Only", desc: "Kunci AES-256-GCM enkripsi sesi & state OAuth" },
    { key: "GOOGLE_OAUTH_CLIENT_ID", scope: "Server Only", desc: "Google Cloud OAuth Client ID untuk Login Google" },
    { key: "GOOGLE_OAUTH_CLIENT_SECRET", scope: "Server Only", desc: "Google Cloud OAuth Secret" },
    { key: "GITHUB_OAUTH_CLIENT_ID", scope: "Server Only", desc: "GitHub OAuth App Client ID (Login & Baca Repo)" },
    { key: "GITHUB_OAUTH_CLIENT_SECRET", scope: "Server Only", desc: "GitHub OAuth App Secret" },
    { key: "GITHUB_TOKEN", scope: "Server Only", desc: "Fine-Grained PAT (Actions R/W & Contents R/W)" },
    { key: "GITHUB_OWNER", scope: "Server Only", desc: "Username / organisasi pemilik repositori CI" },
    { key: "GITHUB_REPO", scope: "Server Only", desc: "Nama repositori yang memuat build-apk.yml & build-exe.yml" },
    { key: "GITHUB_WORKFLOW_FILE", scope: "Server Only", desc: "Nama file workflow Android (default: build-apk.yml)" },
    { key: "GITHUB_EXE_WORKFLOW_FILE", scope: "Server Only", desc: "Nama file workflow Windows (default: build-exe.yml)" },
    { key: "BUILD_WEBHOOK_SECRET", scope: "Server Only", desc: "Token Bearer verifikasi callback GitHub Actions" },
    { key: "ANDROID_APP_PACKAGE_NAME", scope: "Server Only", desc: "Package ID APK untuk App Links (/.well-known/assetlinks.json)" },
    { key: "ANDROID_SHA256_CERT_FINGERPRINTS", scope: "Server Only", desc: "SHA-256 keystore APK agar OAuth kembali ke app native" },
    { key: "GMAIL_SMTP_USER", scope: "Server Only", desc: "Alamat Gmail pengirim OTP & reset sandi (SMTP Gmail)" },
    { key: "GMAIL_SMTP_APP_PASSWORD", scope: "Server Only", desc: "App Password 16 digit akun Google (bukan sandi utama)" },
  ];

  const githubSecrets = [
    { key: "SUPABASE_URL", desc: "URL project Supabase untuk PATCH status & upload Storage" },
    { key: "SUPABASE_SERVICE_ROLE_KEY", desc: "Service role key untuk mengunduh build-inputs & mengunggah apk-outputs" },
    { key: "BUILD_WEBHOOK_SECRET", desc: "Harus sama dengan secret di Vercel" },
    { key: "FIITOOLS_CALLBACK_URL", desc: "https://fiitools.web.id/api/builds/callback" },
  ];

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <section className="bento-card p-6 lg:col-span-6">
        <div className="flex items-center gap-2.5">
          <Globe className="h-4 w-4 text-[#b91c1c]" aria-hidden="true" />
          <h1 className="font-display text-lg font-bold text-[#111216]">
            Konfigurasi Domain fiitools.web.id &amp; OAuth Callbacks
          </h1>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-[#5a606e]">
          Hubungkan domain apex <span className="font-mono-tabular">fiitools.web.id</span> pada
          dashboard Vercel Project → Settings → Domains, serta daftarkan Redirect URI resmi untuk
          Login Google &amp; GitHub.
        </p>

        <div className="mt-4 divide-y divide-[#e2e4ea] border-t border-b border-[#e2e4ea]">
          <div className="grid grid-cols-3 py-3 text-xs">
            <span className="font-semibold text-[#111216]">A Record (@)</span>
            <span className="font-mono-tabular text-[#5a606e]">fiitools.web.id</span>
            <span className="font-mono-tabular text-right font-semibold text-[#111216]">
              76.76.21.21
            </span>
          </div>
          <div className="grid grid-cols-3 py-3 text-xs">
            <span className="font-semibold text-[#111216]">CNAME (www)</span>
            <span className="font-mono-tabular text-[#5a606e]">www.fiitools.web.id</span>
            <span className="font-mono-tabular text-right font-semibold text-[#111216]">
              cname.vercel-dns.com
            </span>
          </div>
        </div>

        <h2 className="font-display mt-5 text-sm font-bold text-[#111216]">
          Callback URL Produksi (fiitools.web.id) &amp; Owner Admin
        </h2>
        <div className="mt-2 space-y-2 rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] p-3 text-[11px]">
          <p className="font-mono-tabular break-all text-[#111216]">
            <strong>Google Callback (Apex):</strong> https://fiitools.web.id/api/auth/google/callback
          </p>
          <p className="font-mono-tabular break-all text-[#111216]">
            <strong>Google Callback (WWW):</strong> https://www.fiitools.web.id/api/auth/google/callback
          </p>
          {providers?.google.clientId && (
            <p className="font-mono-tabular break-all text-[#111216]">
              <strong>Google Client ID Aktif di Server:</strong> {providers.google.clientId}
            </p>
          )}
          <p className="font-mono-tabular break-all text-[#111216]">
            <strong>GitHub Callback:</strong> https://fiitools.web.id/api/auth/github/callback
          </p>
          <p className="font-mono-tabular break-all text-[#b91c1c]">
            <strong>Owner Admin Email:</strong> fiihostdev@gmail.com
          </p>
        </div>
      </section>

      <section className="bento-card p-6 lg:col-span-6">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-4 w-4 text-[#b91c1c]" aria-hidden="true" />
          <h2 className="font-display text-lg font-bold text-[#111216]">
            Status Integrasi Runtime Saat Ini
          </h2>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-[#5a606e]">
          Menampilkan status ketersediaan variabel lingkungan server tanpa mengekspos nilai kunci.
        </p>

        <div className="mt-4 divide-y divide-[#e2e4ea] border-t border-b border-[#e2e4ea]">
          {[
            {
              label: "Login Google OAuth 2.0",
              ok: Boolean(providers?.google.configured),
              fallback: "Belum Disetel",
            },
            {
              label: "Login & Repo GitHub OAuth",
              ok: Boolean(providers?.github.configured),
              fallback: "Belum Disetel",
            },
            {
              label: "Pengiriman OTP Email (Gmail SMTP)",
              ok: Boolean(providers?.emailOtpEnabled),
              fallback: "Belum Disetel",
            },
            {
              label: "Supabase Server & Storage Service Role",
              ok: Boolean(configStatus?.supabaseConfigured),
              fallback: "Mode Pratinjau Lokal",
            },
            {
              label: "Supabase Realtime Public Client",
              ok: Boolean(configStatus?.supabaseRealtimeConfigured),
              fallback: "SSE Live Lokal Aktif",
            },
            {
              label: "GitHub Actions Workflow Dispatch",
              ok: Boolean(configStatus?.githubActionsConfigured),
              fallback: "Belum Disetel",
            },
            {
              label: "Android App Links (/.well-known/assetlinks.json)",
              ok: Boolean(configStatus?.assetLinksConfigured),
              fallback: "Opsional (Untuk .APK Native)",
            },
          ].map((row) => (
            <div key={row.label} className="flex items-center justify-between py-2.5 text-xs">
              <span className="font-medium text-[#111216]">{row.label}</span>
              <span className="inline-flex items-center gap-1.5 font-semibold">
                {row.ok ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 text-[#16a34a]" aria-hidden="true" />
                    <span className="text-[#16a34a]">Aktif</span>
                  </>
                ) : (
                  <>
                    <XCircle className="h-4 w-4 text-[#5a606e]" aria-hidden="true" />
                    <span className="text-[#5a606e]">{row.fallback}</span>
                  </>
                )}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="bento-card p-6 lg:col-span-7">
        <div className="flex items-center gap-2.5">
          <KeyRound className="h-4 w-4 text-[#b91c1c]" aria-hidden="true" />
          <h2 className="font-display text-base font-bold text-[#111216]">
            Environment Variables Vercel / Server
          </h2>
        </div>
        <div className="mt-4 divide-y divide-[#e2e4ea]">
          {vercelEnvVars.map((item) => (
            <div
              key={item.key}
              className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
            >
              <span className="font-mono-tabular font-semibold text-[#111216]">{item.key}</span>
              <span className="text-[#5a606e]">
                {item.scope} · {item.desc}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="bento-card p-6 lg:col-span-5">
        <h2 className="font-display text-base font-bold text-[#111216]">
          Secrets Repositori GitHub Actions
        </h2>
        <div className="mt-4 divide-y divide-[#e2e4ea]">
          {githubSecrets.map((item) => (
            <div key={item.key} className="py-2.5 text-xs">
              <p className="font-mono-tabular font-semibold text-[#111216]">{item.key}</p>
              <p className="mt-0.5 text-[#5a606e]">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
