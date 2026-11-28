import React from "react";
import { CheckCircle2, Globe, KeyRound, ShieldCheck, XCircle } from "lucide-react";
import type { ConfigStatus } from "../types/build";

interface DomainSetupViewProps {
  configStatus: ConfigStatus | null;
}

export const DomainSetupView: React.FC<DomainSetupViewProps> = ({ configStatus }) => {
  const vercelEnvVars = [
    { key: "NEXT_PUBLIC_SUPABASE_URL", scope: "Client & Server", desc: "Endpoint proyek Supabase" },
    { key: "NEXT_PUBLIC_SUPABASE_ANON_KEY", scope: "Client & Server", desc: "Public anon key untuk Realtime SELECT" },
    { key: "SUPABASE_URL", scope: "Server Only", desc: "Endpoint proyek Supabase" },
    { key: "SUPABASE_SERVICE_ROLE_KEY", scope: "Server Only", desc: "Kunci privat Signed URL & insert tabel builds" },
    { key: "GITHUB_TOKEN", scope: "Server Only", desc: "Fine-Grained PAT (Actions R/W & Contents R/W)" },
    { key: "GITHUB_OWNER", scope: "Server Only", desc: "Username / organisasi pemilik repositori" },
    { key: "GITHUB_REPO", scope: "Server Only", desc: "Nama repositori yang memuat build-apk.yml" },
    { key: "BUILD_WEBHOOK_SECRET", scope: "Server Only", desc: "Token Bearer verifikasi callback GitHub Actions" },
  ];

  const githubSecrets = [
    { key: "SUPABASE_URL", desc: "URL project Supabase untuk PATCH status & upload Storage" },
    { key: "SUPABASE_SERVICE_ROLE_KEY", desc: "Service role key untuk mengunduh build-inputs & mengunggah apk-outputs" },
    { key: "BUILD_WEBHOOK_SECRET", desc: "Harus sama dengan secret di Vercel" },
    { key: "FIITOOLS_CALLBACK_URL", desc: "https://fiitols.web.id/api/builds/callback" },
  ];

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <section className="bento-card p-6 lg:col-span-6">
        <div className="flex items-center gap-2.5">
          <Globe className="h-4 w-4 text-[#b91c1c]" aria-hidden="true" />
          <h1 className="font-display text-lg font-bold text-[#111216]">
            Konfigurasi Domain fiitols.web.id & DNS
          </h1>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-[#5a606e]">
          Hubungkan domain apex <span className="font-mono-tabular">fiitols.web.id</span> pada
          dashboard Vercel Project → Settings → Domains, lalu pasang record DNS berikut di registrar
          Anda.
        </p>

        <div className="mt-4 divide-y divide-[#e2e4ea] border-t border-b border-[#e2e4ea]">
          <div className="grid grid-cols-3 py-3 text-xs">
            <span className="font-semibold text-[#111216]">A Record (@)</span>
            <span className="font-mono-tabular text-[#5a606e]">fiitols.web.id</span>
            <span className="font-mono-tabular text-right font-semibold text-[#111216]">
              76.76.21.21
            </span>
          </div>
          <div className="grid grid-cols-3 py-3 text-xs">
            <span className="font-semibold text-[#111216]">CNAME (www)</span>
            <span className="font-mono-tabular text-[#5a606e]">www.fiitols.web.id</span>
            <span className="font-mono-tabular text-right font-semibold text-[#111216]">
              cname.vercel-dns.com
            </span>
          </div>
        </div>

        <h2 className="font-display mt-6 text-sm font-bold text-[#111216]">
          Daftar Origin CORS Supabase Storage
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-[#5a606e]">
          Tambahkan origin berikut di pengaturan CORS Supabase Storage agar unggahan browser via
          Signed URL tidak terblokir:
        </p>
        <p className="font-mono-tabular mt-2 text-xs text-[#111216]">
          https://fiitols.web.id · https://www.fiitols.web.id · http://localhost:3000
        </p>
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
          <div className="flex items-center justify-between py-3 text-xs">
            <span className="font-medium text-[#111216]">Supabase Server & Storage Service Role</span>
            <span className="inline-flex items-center gap-1.5 font-semibold">
              {configStatus?.supabaseConfigured ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-[#16a34a]" aria-hidden="true" />
                  <span className="text-[#16a34a]">Terhubung</span>
                </>
              ) : (
                <>
                  <XCircle className="h-4 w-4 text-[#5a606e]" aria-hidden="true" />
                  <span className="text-[#5a606e]">Mode Pratinjau Lokal</span>
                </>
              )}
            </span>
          </div>
          <div className="flex items-center justify-between py-3 text-xs">
            <span className="font-medium text-[#111216]">Supabase Realtime Public Client</span>
            <span className="inline-flex items-center gap-1.5 font-semibold">
              {configStatus?.supabaseRealtimeConfigured ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-[#16a34a]" aria-hidden="true" />
                  <span className="text-[#16a34a]">Aktif</span>
                </>
              ) : (
                <>
                  <XCircle className="h-4 w-4 text-[#5a606e]" aria-hidden="true" />
                  <span className="text-[#5a606e]">Belum Disetel</span>
                </>
              )}
            </span>
          </div>
          <div className="flex items-center justify-between py-3 text-xs">
            <span className="font-medium text-[#111216]">GitHub Actions Workflow Dispatch</span>
            <span className="inline-flex items-center gap-1.5 font-semibold">
              {configStatus?.githubActionsConfigured ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-[#16a34a]" aria-hidden="true" />
                  <span className="text-[#16a34a]">Siap</span>
                </>
              ) : (
                <>
                  <XCircle className="h-4 w-4 text-[#5a606e]" aria-hidden="true" />
                  <span className="text-[#5a606e]">Belum Disetel</span>
                </>
              )}
            </span>
          </div>
        </div>
      </section>

      <section className="bento-card p-6 lg:col-span-7">
        <div className="flex items-center gap-2.5">
          <KeyRound className="h-4 w-4 text-[#b91c1c]" aria-hidden="true" />
          <h2 className="font-display text-base font-bold text-[#111216]">
            Environment Variables Vercel
          </h2>
        </div>
        <div className="mt-4 divide-y divide-[#e2e4ea]">
          {vercelEnvVars.map((item) => (
            <div key={item.key} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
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
