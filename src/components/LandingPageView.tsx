import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Check,
  Mail,
  MessageCircle,
  ShieldCheck,
} from "lucide-react";
import type {
  AuthProvidersStatus,
  OwnerContactInfo,
  SaasPlanInfo,
  SaasUser,
} from "../types/saas";

interface LandingPageViewProps {
  providers: AuthProvidersStatus | null;
  onAuthSuccess: (sessionToken: string, user: SaasUser) => void;
  onOpenAuthModal: (mode?: "login" | "register") => void;
}

const CAPABILITIES = [
  {
    num: "01",
    title: "Isolasi Workspace Multi-Tenant",
    desc: "Setiap akun mendapat folder unggahan terpisah (uploads/<user_id>/), kuota bulanan, serta riwayat build & stream SSE pribadi tanpa saling bertabrakan.",
  },
  {
    num: "02",
    title: "4 Mode Web ke APK Tanpa Layar Putih",
    desc: "Bungkus URL Website Live, Repository & Subfolder GitHub, kode/file HTML, atau bundel ZIP Vite/React dengan WebView hardware-accelerated & Strict MIME AssetLoader.",
  },
  {
    num: "03",
    title: "Signed URL + Auto-Chunk 35 MB",
    desc: "Kirim proyek hingga 250 MB melewati batas payload serverless. Cache .gradle/ dan build/ otomatis dirampingkan & dipindai dari eksploit Zip-Slip.",
  },
  {
    num: "04",
    title: "Runner JDK 21 & WebADB Install",
    desc: "Kompilasi Gradle debug/release otomatis di GitHub Actions runner dengan status real-time dan instalasi langsung ke HP lewat USB WebADB.",
  },
];

const WORKFLOW_STEPS = [
  {
    step: "01",
    title: "Masuk via Google atau GitHub",
    desc: "Masuk cepat lewat Google atau GitHub untuk membuka workspace pribadi Anda dengan aman.",
  },
  {
    step: "02",
    title: "Pilih Sumber & Atur Android",
    desc: "Pilih URL Website, GitHub Branch/Folder, HTML, atau Proyek ZIP, lalu atur Nama Aplikasi, Package ID, Ikon, Orientasi, dan Izin Android.",
  },
  {
    step: "03",
    title: "Pantau Real-Time & Unduh APK",
    desc: "Pantau progres kompilasi JDK 21 dari antrean hingga selesai secara langsung, lalu unduh file .apk atau pasang via USB.",
  },
];

function formatRupiah(amount: number): string {
  if (amount <= 0) return "Gratis";
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(amount);
}

export const LandingPageView: React.FC<LandingPageViewProps> = ({
  onAuthSuccess,
  onOpenAuthModal,
}) => {
  const [loadingProvider, setLoadingProvider] = useState<"google" | "github" | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [plans, setPlans] = useState<SaasPlanInfo[]>([]);
  const [ownerContact, setOwnerContact] = useState<OwnerContactInfo>({
    email: "fiihostdev@gmail.com",
    whatsapp: "0895386427676",
    whatsappUrl: "https://wa.me/62895386427676",
    tiktok: "fiicruzh",
    tiktokUrl: "https://www.tiktok.com/@fiicruzh",
    instagram: "fiicruzh",
    instagramUrl: "https://www.instagram.com/fiicruzh",
  });

  useEffect(() => {
    fetch("/api/saas/plans")
      .then((res) => res.json())
      .then((data: { plans?: SaasPlanInfo[]; ownerContact?: OwnerContactInfo }) => {
        if (Array.isArray(data.plans)) setPlans(data.plans);
        if (data.ownerContact) setOwnerContact(data.ownerContact);
      })
      .catch(() => {});
  }, []);

  const startOAuth = async (provider: "google" | "github") => {
    setErrorMsg(null);
    setLoadingProvider(provider);
    try {
      const endpoint =
        provider === "google" ? "/api/auth/google/url" : "/api/auth/github/url";
      const res = await fetch(endpoint);
      const data = (await res.json()) as {
        configured?: boolean;
        url?: string | null;
        callbackUrl?: string;
      };
      if (!data.configured || !data.url) {
        setErrorMsg(
          `OAuth ${provider === "google" ? "Google" : "GitHub"} belum dikonfigurasi di server. Gunakan tombol Akses Instan di bawah untuk masuk sebagai Owner atau User.`
        );
        return;
      }
      const popup = window.open(
        data.url,
        `fiitools_${provider}_oauth`,
        "width=560,height=680"
      );
      if (!popup) {
        setErrorMsg("Popup browser diblokir. Izinkan popup atau gunakan tombol Akses Instan di bawah.");
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal memulai autentikasi OAuth.");
    } finally {
      setLoadingProvider(null);
    }
  };

  const handleDemoLogin = async (email: string) => {
    setErrorMsg(null);
    try {
      const res = await fetch("/api/auth/demo-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal masuk.");
      if (data.authenticated && data.sessionToken && data.user) {
        onAuthSuccess(data.sessionToken, data.user);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal demo login.");
    }
  };

  return (
    <div id="top" className="space-y-4">
      {/* HERO + EMBEDDED SAAS AUTH GATE (GOOGLE & GITHUB ONLY) */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Editorial SaaS Value Proposition */}
        <div className="bento-card flex flex-col justify-between p-6 sm:p-8 lg:col-span-7">
          <div>
            <p className="font-mono-tabular text-xs font-semibold text-[#b91c1c]">
              fiitols.web.id · Platform SaaS CI/CD &amp; Konversi Web ke Android .APK
            </p>
            <h1 className="font-display mt-3 text-3xl font-bold tracking-tight text-[#111216] text-balance sm:text-4xl lg:text-[42px] lg:leading-[1.12]">
              Ubah Website, HTML, &amp; Repository GitHub Menjadi Android .APK Siap Rilis.
            </h1>
            <p className="mt-4 max-w-xl text-sm leading-relaxed text-[#5a606e] sm:text-base">
              Platform SaaS build Android otomatis dengan ruang kerja terisolasi untuk setiap
              pengguna. Masuk dengan Google atau GitHub, kelola proyek Anda, dan kompilasi APK
              via cloud runner JDK 21 secara real-time.
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onOpenAuthModal("login")}
                className="bento-btn-primary inline-flex min-h-[48px] items-center gap-2 px-6 py-3 text-sm font-semibold"
              >
                <span>Mulai Sekarang (Google / GitHub)</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <a
                href="#paket"
                onClick={(e) => {
                  e.preventDefault();
                  document.getElementById("paket")?.scrollIntoView({ behavior: "smooth" });
                }}
                className="bento-btn-secondary inline-flex min-h-[48px] items-center px-5 py-3 text-sm font-semibold"
              >
                Lihat Paket SaaS
              </a>
            </div>
          </div>

          <div className="mt-8 grid grid-cols-3 gap-3 border-t border-[#e2e4ea] pt-5">
            <div>
              <p className="font-mono-tabular text-xl font-bold text-[#111216] sm:text-2xl">
                100%
              </p>
              <p className="mt-0.5 text-[11px] leading-snug text-[#5a606e]">
                Workspace &amp; Storage Terisolasi
              </p>
            </div>
            <div>
              <p className="font-mono-tabular text-xl font-bold text-[#111216] sm:text-2xl">
                4 Mode
              </p>
              <p className="mt-0.5 text-[11px] leading-snug text-[#5a606e]">
                URL, GitHub, HTML, ZIP
              </p>
            </div>
            <div>
              <p className="font-mono-tabular text-xl font-bold text-[#b91c1c] sm:text-2xl">
                JDK 21
              </p>
              <p className="mt-0.5 text-[11px] leading-snug text-[#5a606e]">
                Cloud Gradle Runner
              </p>
            </div>
          </div>
        </div>

        {/* Right: Embedded OAuth Card (Google & GitHub Only) */}
        <div
          id="auth-gate-card"
          className="bento-card flex flex-col justify-between p-6 sm:p-8 lg:col-span-5"
        >
          <div>
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-[#111216]">
                  Masuk / Daftar ke Workspace
                </h2>
                <p className="mt-0.5 text-xs text-[#5a606e]">
                  Pilih autentikasi aman dengan Google atau GitHub
                </p>
              </div>
              <ShieldCheck className="h-5 w-5 shrink-0 text-[#16a34a]" aria-hidden="true" />
            </div>

            <div className="mt-6 space-y-3">
              <button
                type="button"
                disabled={loadingProvider !== null}
                onClick={() => startOAuth("google")}
                className="flex min-h-[52px] w-full items-center justify-between rounded-xl border border-[#e2e4ea] bg-white px-5 py-3 text-sm font-semibold text-[#111216] transition-colors hover:border-[#b91c1c] hover:bg-[#f8f9fb] disabled:opacity-60"
              >
                <span className="flex items-center gap-3">
                  <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#EA4335"
                      d="M12 10.2v3.9h5.4c-.2 1.2-1.4 3.6-5.4 3.6-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.1 14.6 2 12 2 6.5 2 2 6.5 2 12s4.5 10 10 10c5.8 0 9.6-4.1 9.6-9.8 0-.7-.1-1.3-.2-2H12z"
                    />
                  </svg>
                  <span>
                    {loadingProvider === "google"
                      ? "Menghubungkan Google..."
                      : "Lanjutkan dengan Google"}
                  </span>
                </span>
                <span className="text-xs font-semibold text-[#b91c1c]">OAuth 2.0</span>
              </button>

              <button
                type="button"
                disabled={loadingProvider !== null}
                onClick={() => startOAuth("github")}
                className="flex min-h-[52px] w-full items-center justify-between rounded-xl border border-[#111216] bg-[#111216] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#1f2229] disabled:opacity-60"
              >
                <span className="flex items-center gap-3">
                  <svg className="h-5 w-5 shrink-0 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.56-.29-5.25-1.28-5.25-5.69 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.1 11.1 0 0 1 5.8 0c2.21-1.49 3.18-1.18 3.18-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.42-2.7 5.39-5.27 5.68.41.36.78 1.06.78 2.14 0 1.55-.01 2.8-.01 3.18 0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5z" />
                  </svg>
                  <span>
                    {loadingProvider === "github"
                      ? "Menghubungkan GitHub..."
                      : "Lanjutkan dengan GitHub"}
                  </span>
                </span>
                <span className="text-xs font-semibold text-white/75">+ Repo Access</span>
              </button>

              <div className="mt-4 border-t border-[#e2e4ea] pt-3.5">
                <p className="text-[11px] font-semibold text-[#5a606e] mb-2">
                  Akses Cepat (Instant Testing):
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleDemoLogin("fiihostdev@gmail.com")}
                    className="flex flex-col items-center justify-center rounded-xl border border-[#b91c1c] bg-red-50 p-2 text-center text-xs font-bold text-[#b91c1c] hover:bg-red-100 transition-colors"
                  >
                    <span>⚡ Owner Admin</span>
                    <span className="font-mono-tabular text-[10px] font-normal text-[#5a606e] truncate max-w-full">fiihostdev@gmail.com</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDemoLogin("developer@fiitools.web.id")}
                    className="flex flex-col items-center justify-center rounded-xl border border-[#111216] bg-[#111216] p-2 text-center text-xs font-bold text-white hover:bg-[#1f2229] transition-colors"
                  >
                    <span>👤 User Workspace</span>
                    <span className="font-mono-tabular text-[10px] font-normal text-white/75 truncate max-w-full">User Standar</span>
                  </button>
                </div>
              </div>
            </div>

            {errorMsg && (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-[#dc2626]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="break-words">{errorMsg}</span>
              </div>
            )}
          </div>

          <p className="mt-6 border-t border-[#e2e4ea] pt-4 text-xs leading-relaxed text-[#5a606e]">
            Autentikasi eksklusif dengan Google &amp; GitHub. Sesi aman terenkripsi AES-256-GCM.
            Owner SaaS: <strong className="text-[#111216]">fiihostdev@gmail.com</strong>.
          </p>
        </div>
      </section>

      {/* SECTION 01-04: CORE ARCHITECTURE BENTO GRID */}
      <section id="fitur" className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
        {CAPABILITIES.map((cap) => (
          <div key={cap.num} className="bento-card flex flex-col justify-between p-6">
            <div>
              <span className="font-mono-tabular text-xs font-bold text-[#b91c1c]">{cap.num}</span>
              <h3 className="font-display mt-2 text-base font-bold text-[#111216]">
                {cap.title}
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-[#5a606e]">{cap.desc}</p>
            </div>
          </div>
        ))}
      </section>

      {/* SECTION WORKFLOW: 3-STEP TENANT PIPELINE */}
      <section id="alur" className="bento-card p-6 sm:p-8">
        <div className="max-w-2xl">
          <p className="font-mono-tabular text-xs font-semibold text-[#b91c1c]">
            ALUR KERJA FULL-STACK SAAS
          </p>
          <h2 className="font-display mt-1.5 text-xl font-bold text-[#111216] sm:text-2xl">
            Dari Masuk Akun hingga File .APK Terinstall di HP
          </h2>
        </div>
        <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3">
          {WORKFLOW_STEPS.map((item) => (
            <div
              key={item.step}
              className="rounded-2xl border border-[#e2e4ea] bg-[#f8f9fb] p-5"
            >
              <span className="font-mono-tabular inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#111216] text-xs font-bold text-white">
                {item.step}
              </span>
              <h3 className="font-display mt-3 text-sm font-bold text-[#111216]">
                {item.title}
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#5a606e]">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* SECTION PLANS: SAAS PRICING TIERS */}
      <section id="paket" className="bento-card p-6 sm:p-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-mono-tabular text-xs font-semibold text-[#b91c1c]">
              PAKET &amp; KUOTA SAAS
            </p>
            <h2 className="font-display mt-1.5 text-xl font-bold text-[#111216] sm:text-2xl">
              Mulai Gratis, Skalakan Sesuai Kebutuhan Build
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onOpenAuthModal("login")}
            className="bento-btn-secondary min-h-[42px] px-4 py-2 text-xs font-semibold"
          >
            Masuk dengan Google / GitHub
          </button>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
          {(plans.length > 0
            ? plans
            : [
                {
                  id: "starter" as const,
                  name: "Starter (Gratis)",
                  price_idr: 0,
                  monthly_build_limit: 5,
                  max_zip_mb: 50,
                  allow_private_github: false,
                  allow_release_signing: true,
                  priority_queue: false,
                  tagline: "Untuk uji coba proyek HTML, URL Live, & repo publik",
                },
                {
                  id: "pro" as const,
                  name: "Pro Developer",
                  price_idr: 99000,
                  monthly_build_limit: 100,
                  max_zip_mb: 200,
                  allow_private_github: true,
                  allow_release_signing: true,
                  priority_queue: true,
                  tagline: "Untuk developer aktif dengan GitHub Private & auto-build Node 22",
                },
                {
                  id: "enterprise" as const,
                  name: "Studio Enterprise",
                  price_idr: 299000,
                  monthly_build_limit: 10000,
                  max_zip_mb: 250,
                  allow_private_github: true,
                  allow_release_signing: true,
                  priority_queue: true,
                  tagline: "Untuk agensi & tim produksi APK skala besar tanpa batas wajar",
                },
              ]
          ).map((plan) => (
            <div
              key={plan.id}
              className={`flex flex-col justify-between rounded-2xl border p-5 ${
                plan.id === "pro"
                  ? "border-[#b91c1c] bg-red-50/30"
                  : "border-[#e2e4ea] bg-[#f8f9fb]"
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-base font-bold text-[#111216]">{plan.name}</h3>
                  {plan.id === "pro" && (
                    <span className="font-mono-tabular text-[11px] font-bold text-[#b91c1c]">
                      POPULER
                    </span>
                  )}
                </div>
                <p className="font-mono-tabular mt-2 text-2xl font-bold text-[#111216]">
                  {formatRupiah(plan.price_idr)}
                  {plan.price_idr > 0 && (
                    <span className="text-xs font-normal text-[#5a606e]"> /bulan</span>
                  )}
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-[#5a606e]">{plan.tagline}</p>

                <ul className="mt-4 space-y-2 border-t border-[#e2e4ea] pt-4 text-xs text-[#111216]">
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 text-[#16a34a]" aria-hidden="true" />
                    <span>{plan.monthly_build_limit.toLocaleString("id-ID")} Build APK / bulan</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 text-[#16a34a]" aria-hidden="true" />
                    <span>Maksimal arsip {plan.max_zip_mb} MB / build</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 text-[#16a34a]" aria-hidden="true" />
                    <span>
                      {plan.allow_private_github
                        ? "GitHub Public + Private Repository"
                        : "GitHub Public Repository, URL & HTML"}
                    </span>
                  </li>
                </ul>
              </div>

              <button
                type="button"
                onClick={() => onOpenAuthModal("login")}
                className={`mt-5 min-h-[44px] w-full rounded-xl px-4 py-2 text-xs font-semibold ${
                  plan.id === "pro" ? "bento-btn-primary" : "bento-btn-secondary"
                }`}
              >
                {plan.price_idr === 0 ? "Mulai dengan Google/GitHub" : `Pilih ${plan.name}`}
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* SECTION CONTACT: OWNER & DEVELOPER CHANNELS */}
      <section id="kontak" className="bento-card p-6 sm:p-8">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="font-mono-tabular text-xs font-semibold text-[#b91c1c]">
              DUKUNGAN RESMI PENGEMBANG
            </p>
            <h2 className="font-display mt-1 text-xl font-bold text-[#111216]">
              Hubungi Owner FiiTools SaaS
            </h2>
            <p className="mt-1 text-xs text-[#5a606e]">
              Konsultasi konversi aplikasi Android custom, aktivasi paket Pro/Enterprise, atau
              laporan teknis langsung dengan tim developer.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <a
              href={ownerContact.whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="bento-btn-primary flex min-h-[44px] items-center justify-center gap-2 px-4 py-2 text-xs font-semibold whitespace-nowrap"
            >
              <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>WA {ownerContact.whatsapp}</span>
            </a>
            <a
              href={`mailto:${ownerContact.email}`}
              className="bento-btn-secondary flex min-h-[44px] items-center justify-center gap-2 px-4 py-2 text-xs font-semibold whitespace-nowrap"
            >
              <Mail className="h-3.5 w-3.5 text-[#b91c1c]" aria-hidden="true" />
              <span>{ownerContact.email}</span>
            </a>
            <a
              href={ownerContact.tiktokUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="bento-btn-secondary flex min-h-[44px] items-center justify-center gap-2 px-4 py-2 text-xs font-semibold whitespace-nowrap"
            >
              <span>TikTok @{ownerContact.tiktok}</span>
            </a>
            <a
              href={ownerContact.instagramUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="bento-btn-secondary flex min-h-[44px] items-center justify-center gap-2 px-4 py-2 text-xs font-semibold whitespace-nowrap"
            >
              <span>IG @{ownerContact.instagram}</span>
            </a>
          </div>
        </div>
      </section>
    </div>
  );
};
