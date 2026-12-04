import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Check,
  Mail,
  ShieldCheck,
} from "lucide-react";
import { DualTargetPreviewCard } from "./DualTargetPreviewCard";
import { OwnerSocialIcons } from "./OwnerSocialIcons";
import {
  isEmbeddedIframe,
  launchOAuthLogin,
  prefetchOAuthUrls,
  type OAuthProvider,
} from "../lib/oauthClient";
import type {
  AuthProvidersStatus,
  OwnerContactInfo,
  SaasPlanInfo,
} from "../types/saas";

interface LandingPageViewProps {
  providers: AuthProvidersStatus | null;
  authError?: string | null;
  onClearAuthError?: () => void;
  onRefreshSession?: () => void;
  onOpenAuthModal: (mode?: "login" | "register") => void;
  onOpenLegal?: (page: "privacy" | "terms") => void;
}

const CAPABILITIES = [
  {
    num: "01",
    title: "Dual Build Engine .APK & .EXE",
    desc: "Kompilasi satu proyek web atau kode native menjadi aplikasi Android (.apk) berbasis JDK 21 sekaligus aplikasi Desktop Windows (.exe) portable x64 dalam satu studio.",
  },
  {
    num: "02",
    title: "4 Mode Sumber Tanpa Layar Putih",
    desc: "Bungkus URL Website Live, Repository & Subfolder GitHub, berkas HTML, atau arsip ZIP React/Vite lengkap dengan Cookie Session persisten & AssetLoader.",
  },
  {
    num: "03",
    title: "Isolasi Workspace Multi-Tenant",
    desc: "Setiap pengguna memperoleh direktori unggahan pribadi, riwayat kompilasi real-time, serta manajemen kuota bulanan yang terpisah dan aman.",
  },
  {
    num: "04",
    title: "Signed URL, WebADB & Electron x64",
    desc: "Unggah proyek hingga 250 MB lewat signed URL auto-chunk, instal .APK langsung ke ponsel lewat USB WebADB, atau jalankan .EXE tanpa instalasi.",
  },
];

const WORKFLOW_STEPS = [
  {
    step: "01",
    title: "Masuk via Google, GitHub, atau OTP Email",
    desc: "Autentikasi instan satu klik lewat Google & GitHub OAuth, atau daftar menggunakan alamat email dengan verifikasi OTP 6 digit.",
  },
  {
    step: "02",
    title: "Pilih Target (.APK / .EXE) & Sumber Web",
    desc: "Masukkan URL situs aktif, pilih repository GitHub, tulis HTML, atau unggah bundel ZIP, lalu sesuaikan ikon, nama aplikasi, serta tampilan jendela.",
  },
  {
    step: "03",
    title: "Pratinjau, Pantau Build & Unduh Rilis",
    desc: "Uji tampilan aplikasi di bingkai pratinjau Android dan Desktop, pantau log kompilasi cloud secara langsung, lalu unduh file .apk atau .exe siap distribusi.",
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
  providers,
  authError,
  onClearAuthError,
  onRefreshSession,
  onOpenAuthModal,
  onOpenLegal,
}) => {
  const [loadingProvider, setLoadingProvider] = useState<OAuthProvider | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [prefetchedUrls, setPrefetchedUrls] = useState<Partial<Record<OAuthProvider, string>>>({});
  const [selectedCapability, setSelectedCapability] = useState<string>("01");
  const [selectedWorkflowStep, setSelectedWorkflowStep] = useState<string>("01");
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
  const cleanupRef = useRef<(() => void) | undefined>(undefined);

  useEffect(() => {
    fetch("/api/saas/plans")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("HTTP " + res.status))))
      .then((data: { plans?: SaasPlanInfo[]; ownerContact?: OwnerContactInfo }) => {
        if (Array.isArray(data.plans)) setPlans(data.plans);
        if (data.ownerContact) setOwnerContact(data.ownerContact);
      })
      .catch(() => {});

    if (isEmbeddedIframe()) {
      prefetchOAuthUrls().then(setPrefetchedUrls);
    }

    return () => {
      cleanupRef.current?.();
    };
  }, []);

  const displayedError = errorMsg || authError || null;

  const startOAuth = async (provider: OAuthProvider) => {
    setErrorMsg(null);
    onClearAuthError?.();
    cleanupRef.current?.();
    cleanupRef.current = await launchOAuthLogin(provider, {
      providers,
      prefetchedUrls,
      onStartLoading: (p) => setLoadingProvider(p),
      onStopLoading: () => setLoadingProvider(null),
      onSessionRefresh: () => onRefreshSession?.(),
      onError: (msg) => {
        setLoadingProvider(null);
        setErrorMsg(msg);
      },
    });
  };

  return (
    <div id="top" className="space-y-5">
      {/* HERO + EMBEDDED SAAS AUTH GATE */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-stretch">
        {/* Left: Luxury Editorial SaaS Value Proposition */}
        <div className="bento-card flex flex-col justify-between p-6 sm:p-9 lg:col-span-7">
          <div>
            <p className="font-mono-tabular text-xs font-medium text-[#5a606e]">
              <span>fiitools.web.id</span>
              <span aria-hidden="true" className="mx-2 text-[#b91c1c]">·</span>
              <span className="text-[#b91c1c] font-semibold">
                Build Studio Android .APK &amp; Windows .EXE
              </span>
            </p>

            <h1 className="font-display mt-4 text-3xl font-bold tracking-[-0.03em] text-[#111216] text-balance sm:text-[44px] sm:leading-[1.1] lg:text-[48px] lg:leading-[1.08]">
              Ubah Website &amp; Kode Menjadi Aplikasi{" "}
              <span className="font-editorial italic font-semibold text-[#b91c1c]">
                .APK &amp; .EXE
              </span>{" "}
              Siap Rilis.
            </h1>

            <p className="mt-5 max-w-2xl text-[15px] leading-[1.7] text-[#5a606e] sm:text-base">
              Satu ruang kerja terisolasi untuk membungkus URL Website aktif, proyek HTML/Vite,
              dan repository GitHub menjadi aplikasi mobile Android sekaligus aplikasi desktop
              Windows portable dengan alur kompilasi cloud yang presisi.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onOpenAuthModal("login")}
                className="bento-btn-primary inline-flex min-h-[48px] items-center gap-2 px-6 py-3 text-sm font-semibold whitespace-nowrap shrink-0"
              >
                <span>Buka Build Studio</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <a
                href="#preview"
                onClick={(e) => {
                  e.preventDefault();
                  document.getElementById("preview")?.scrollIntoView({ behavior: "smooth", block: "start" });
                }}
                className="bento-btn-secondary inline-flex min-h-[48px] items-center px-5 py-3 text-sm font-semibold whitespace-nowrap shrink-0"
              >
                Pratinjau App &amp; EXE
              </a>
            </div>
          </div>

          <div className="mt-8 grid grid-cols-3 gap-4 border-t border-[#e2e4ea] pt-5">
            <div>
              <p className="font-mono-tabular text-xl font-bold text-[#111216] sm:text-2xl">
                .APK + .EXE
              </p>
              <p className="mt-1 text-xs leading-snug text-[#5a606e]">
                Target Android &amp; Windows Desktop
              </p>
            </div>
            <div>
              <p className="font-mono-tabular text-xl font-bold text-[#111216] sm:text-2xl">
                4 Sumber
              </p>
              <p className="mt-1 text-xs leading-snug text-[#5a606e]">
                URL, GitHub, HTML, &amp; ZIP
              </p>
            </div>
            <div>
              <p className="font-mono-tabular text-xl font-bold text-[#b91c1c] sm:text-2xl">
                Cloud CI
              </p>
              <p className="mt-1 text-xs leading-snug text-[#5a606e]">
                Gradle JDK 21 &amp; Electron x64
              </p>
            </div>
          </div>
        </div>

        {/* Right: Embedded OAuth & Email OTP Gate Card */}
        <div
          id="auth-gate-card"
          className="bento-card flex flex-col justify-between p-6 sm:p-8 lg:col-span-5"
        >
          <div>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-mono-tabular text-[11px] font-semibold text-[#b91c1c]">
                  Akses Workspace Pribadi
                </p>
                <h2 className="font-display mt-1 text-xl font-bold tracking-tight text-[#111216]">
                  Masuk atau Daftar Akun
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#5a606e]">
                  Pendaftaran akun baru langsung mendapatkan kuota paket Starter gratis.
                </p>
              </div>
              <ShieldCheck className="mt-1 h-5 w-5 shrink-0 text-[#16a34a]" aria-hidden="true" />
            </div>

            <div className="mt-6 space-y-3">
              <button
                type="button"
                disabled={loadingProvider !== null}
                onClick={() => startOAuth("google")}
                className="group flex min-h-[52px] w-full cursor-pointer items-center justify-between rounded-xl border border-[#e2e4ea] bg-white px-5 py-3 text-sm font-semibold text-[#111216] transition-all hover:border-[#b91c1c] hover:bg-[#f8f9fb] active:scale-[0.99] disabled:opacity-60"
              >
                <span className="flex items-center gap-3 whitespace-nowrap">
                  <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#EA4335"
                      d="M12 10.2v3.9h5.4c-.2 1.2-1.4 3.6-5.4 3.6-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.1 14.6 2 12 2 6.5 2 2 6.5 2 12s4.5 10 10 10c5.8 0 9.6-4.1 9.6-9.8 0-.7-.1-1.3-.2-2H12z"
                    />
                  </svg>
                  <span>
                    {loadingProvider === "google"
                      ? "Membuka Login Google..."
                      : "Lanjutkan dengan Google"}
                  </span>
                </span>
                <ArrowRight
                  className="h-4 w-4 shrink-0 text-[#5a606e] transition-transform group-hover:translate-x-0.5 group-hover:text-[#b91c1c]"
                  aria-hidden="true"
                />
              </button>

              <button
                type="button"
                disabled={loadingProvider !== null}
                onClick={() => startOAuth("github")}
                className="group flex min-h-[52px] w-full cursor-pointer items-center justify-between rounded-xl border border-[#111216] bg-[#111216] px-5 py-3 text-sm font-semibold text-white transition-all hover:bg-[#1f2229] active:scale-[0.99] disabled:opacity-60"
              >
                <span className="flex items-center gap-3 whitespace-nowrap">
                  <svg className="h-5 w-5 shrink-0 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.56-.29-5.25-1.28-5.25-5.69 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.1 11.1 0 0 1 5.8 0c2.21-1.49 3.18-1.18 3.18-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.42-2.7 5.39-5.27 5.68.41.36.78 1.06.78 2.14 0 1.55-.01 2.8-.01 3.18 0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5z" />
                  </svg>
                  <span>
                    {loadingProvider === "github"
                      ? "Membuka Login GitHub..."
                      : "Lanjutkan dengan GitHub"}
                  </span>
                </span>
                <span className="text-xs font-semibold text-white/75 whitespace-nowrap">
                  + Akses Repo
                </span>
              </button>
            </div>

            {providers?.emailAuthEnabled !== false && (
              <button
                type="button"
                onClick={() => onOpenAuthModal("register")}
                className="bento-btn-secondary mt-3 flex min-h-[46px] w-full items-center justify-center gap-2 px-4 py-2 text-xs font-semibold whitespace-nowrap"
              >
                <Mail className="h-3.5 w-3.5 text-[#b91c1c]" aria-hidden="true" />
                <span>Daftar dengan Email &amp; OTP</span>
              </button>
            )}

            {displayedError && (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-[#dc2626]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="break-words">{displayedError}</span>
              </div>
            )}
          </div>

          <p className="mt-6 border-t border-[#e2e4ea] pt-4 text-xs leading-relaxed text-[#5a606e]">
            Akun, riwayat kompilasi, dan artefak build Anda terlindungi oleh enkripsi sesi.{" "}
            {onOpenLegal && (
              <>
                Baca{" "}
                <button
                  type="button"
                  onClick={() => onOpenLegal("privacy")}
                  className="cursor-pointer font-semibold text-[#111216] hover:text-[#b91c1c] hover:underline"
                >
                  Kebijakan Privasi
                </button>{" "}
                &amp;{" "}
                <button
                  type="button"
                  onClick={() => onOpenLegal("terms")}
                  className="cursor-pointer font-semibold text-[#111216] hover:text-[#b91c1c] hover:underline"
                >
                  Syarat Layanan
                </button>
                .
              </>
            )}
          </p>
        </div>
      </section>

      {/* SECTION 01-04: INTERACTIVE ARCHITECTURE BENTO GRID */}
      <section
        id="fitur"
        className="scroll-mt-24 md:scroll-mt-28 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4"
      >
        {CAPABILITIES.map((cap) => {
          const isSelected = selectedCapability === cap.num;
          return (
            <button
              key={cap.num}
              type="button"
              onClick={() => setSelectedCapability(cap.num)}
              aria-pressed={isSelected}
              className={`bento-card-interactive flex cursor-pointer flex-col justify-between p-6 text-left ${
                isSelected ? "border-[#b91c1c] bg-red-50/20 shadow-sm" : ""
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-tabular text-xs font-bold text-[#b91c1c]">
                    {cap.num}.
                  </span>
                  <span
                    className={`text-[11px] font-semibold transition-opacity ${
                      isSelected ? "text-[#b91c1c] opacity-100" : "text-[#5a606e] opacity-60"
                    }`}
                  >
                    {isSelected ? "Aktif" : "Pilih"}
                  </span>
                </div>
                <h3 className="font-display mt-2.5 text-base font-bold leading-snug text-[#111216]">
                  {cap.title}
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-[#5a606e]">{cap.desc}</p>
              </div>
            </button>
          );
        })}
      </section>

      {/* INTERACTIVE LIVE PREVIEW SHOWCASE: APP (.APK) & DESKTOP (.EXE) */}
      <section id="preview" className="scroll-mt-24 md:scroll-mt-28 bento-card p-6 sm:p-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-[#e2e4ea] pb-5">
          <div className="max-w-2xl">
            <p className="font-mono-tabular text-xs font-semibold text-[#b91c1c]">
              Pratinjau Interaktif Dual Target
            </p>
            <h2 className="font-display mt-1.5 text-2xl font-bold tracking-tight text-[#111216] text-balance sm:text-[30px]">
              Simulasikan Tampilan{" "}
              <span className="font-editorial italic font-semibold text-[#b91c1c]">
                Mobile .APK
              </span>{" "}
              &amp;{" "}
              <span className="font-editorial italic font-semibold text-[#b91c1c]">
                Desktop .EXE
              </span>
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-[#5a606e]">
              Pilih contoh template atau uji langsung URL website Anda untuk melihat bagaimana
              aplikasi tampil di ponsel Android maupun jendela desktop Windows sebelum build dimulai.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenAuthModal("register")}
            className="bento-btn-primary inline-flex min-h-[42px] items-center gap-1.5 px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
          >
            <span>Mulai Build Sekarang</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <DualTargetPreviewCard />
      </section>

      {/* SECTION WORKFLOW: INTERACTIVE 3-STEP TENANT PIPELINE */}
      <section id="alur" className="scroll-mt-24 md:scroll-mt-28 bento-card p-6 sm:p-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <p className="font-mono-tabular text-xs font-semibold text-[#b91c1c]">
              Alur Kerja Terpadu
            </p>
            <h2 className="font-display mt-1.5 text-2xl font-bold tracking-tight text-[#111216] text-balance sm:text-[28px]">
              Dari Proyek Web Menjadi File{" "}
              <span className="font-editorial italic font-semibold text-[#b91c1c]">
                .APK &amp; .EXE
              </span>{" "}
              Siap Pakai
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onOpenAuthModal("register")}
            className="bento-btn-secondary inline-flex min-h-[42px] items-center gap-1.5 px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
          >
            <span>Daftar Akun Gratis</span>
            <ArrowRight className="h-3.5 w-3.5 text-[#b91c1c]" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3">
          {WORKFLOW_STEPS.map((item) => {
            const active = selectedWorkflowStep === item.step;
            return (
              <button
                key={item.step}
                type="button"
                onClick={() => setSelectedWorkflowStep(item.step)}
                aria-pressed={active}
                className={`cursor-pointer rounded-2xl border p-5 text-left transition-all ${
                  active
                    ? "border-[#b91c1c] bg-white shadow-md"
                    : "border-[#e2e4ea] bg-[#f8f9fb] hover:border-[#cbd0dc] hover:bg-white"
                }`}
              >
                <span
                  className={`font-mono-tabular inline-flex h-7 w-7 items-center justify-center rounded-lg text-xs font-bold transition-colors ${
                    active ? "bg-[#b91c1c] text-white" : "bg-[#111216] text-white"
                  }`}
                >
                  {item.step}
                </span>
                <h3 className="font-display mt-3 text-sm font-bold text-[#111216]">
                  {item.title}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#5a606e]">{item.desc}</p>
              </button>
            );
          })}
        </div>
      </section>

      {/* SECTION PLANS: SAAS PRICING TIERS */}
      <section id="paket" className="scroll-mt-24 md:scroll-mt-28 bento-card p-6 sm:p-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-mono-tabular text-xs font-semibold text-[#b91c1c]">
              Paket &amp; Kuota SaaS
            </p>
            <h2 className="font-display mt-1.5 text-2xl font-bold tracking-tight text-[#111216] text-balance sm:text-[28px]">
              Mulai Gratis, Skalakan Kebutuhan Build{" "}
              <span className="font-editorial italic font-semibold text-[#b91c1c]">
                Mobile &amp; Desktop
              </span>
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onOpenAuthModal("login")}
            className="bento-btn-secondary min-h-[42px] px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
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
                  tagline: "Untuk uji coba proyek HTML, URL Live, & repo publik (.APK / .EXE)",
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
                  tagline: "Untuk agensi & tim produksi aplikasi .APK dan .EXE skala besar",
                },
              ]
          ).map((plan) => (
            <div
              key={plan.id}
              className={`bento-card-interactive flex flex-col justify-between rounded-2xl border p-6 ${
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
                      Paling Diminati
                    </span>
                  )}
                </div>
                <p className="font-mono-tabular mt-2.5 text-2xl font-bold text-[#111216]">
                  {formatRupiah(plan.price_idr)}
                  {plan.price_idr > 0 && (
                    <span className="text-xs font-normal text-[#5a606e]"> /bulan</span>
                  )}
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-[#5a606e]">{plan.tagline}</p>

                <ul className="mt-4 space-y-2 border-t border-[#e2e4ea] pt-4 text-xs text-[#111216]">
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 shrink-0 text-[#16a34a]" aria-hidden="true" />
                    <span>{plan.monthly_build_limit.toLocaleString("id-ID")} Build .APK &amp; .EXE / bulan</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 shrink-0 text-[#16a34a]" aria-hidden="true" />
                    <span>Maksimal arsip {plan.max_zip_mb} MB / build</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 shrink-0 text-[#16a34a]" aria-hidden="true" />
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
                onClick={() => onOpenAuthModal(plan.price_idr === 0 ? "register" : "login")}
                className={`mt-6 min-h-[44px] w-full rounded-xl px-4 py-2 text-xs font-semibold whitespace-nowrap ${
                  plan.id === "pro" ? "bento-btn-primary" : "bento-btn-secondary"
                }`}
              >
                {plan.price_idr === 0 ? "Mulai Gratis Sekarang" : `Pilih ${plan.name}`}
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* SECTION CONTACT: OWNER & DEVELOPER CHANNELS */}
      <section id="kontak" className="scroll-mt-24 md:scroll-mt-28 bento-card p-6 sm:p-8">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="font-mono-tabular text-xs font-semibold text-[#b91c1c]">
              Dukungan Resmi Pengembang
            </p>
            <h2 className="font-display mt-1 text-xl font-bold text-[#111216]">
              Hubungi Owner FiiTools SaaS
            </h2>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[#5a606e]">
              Konsultasi konversi aplikasi Android (.APK) dan Desktop Windows (.EXE) custom, aktivasi
              paket Pro/Enterprise, atau laporan teknis langsung dengan tim pengembang.
            </p>
          </div>

          <OwnerSocialIcons contact={ownerContact} size="md" className="shrink-0" />
        </div>
      </section>
    </div>
  );
};
