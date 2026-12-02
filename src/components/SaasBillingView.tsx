import React, { useEffect, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Instagram,
  Mail,
  MessageCircle,
  ShieldCheck,
} from "lucide-react";
import type {
  OwnerContactInfo,
  PlanId,
  SaasInvoice,
  SaasPlanInfo,
  SaasUser,
} from "../types/saas";

import { ModernSelect } from "./ModernSelect";

interface SaasBillingViewProps {
  currentUser: SaasUser | null;
  authHeaders: () => Record<string, string>;
  onOpenAuthModal: () => void;
}

function formatRupiah(amount: number): string {
  if (amount <= 0) return "Gratis";
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(amount);
}

const OWNER_ARCHITECTURE_STEPS = [
  {
    step: "01",
    title: "Dual OAuth Identity & Owner RBAC",
    desc: "Login resmi Google & GitHub dengan verifikasi state CSRF, enkripsi sesi AES-256-GCM, serta isolasi hak akses Owner Admin.",
  },
  {
    step: "02",
    title: "API Gateway, Rate Limiter & Kuota SaaS",
    desc: "Setiap permintaan dibatasi rate-limiter jendela geser, header CSP/nosniff ketat, validasi kepemilikan tenant, dan kuota build bulanan otomatis.",
  },
  {
    step: "03",
    title: "Signed URL Storage & Zip-Slip Sandbox",
    desc: "Browser mengunggah proyek langsung ke bucket privat terisolasi via Signed URL disertai pemindaian traversal path sebelum dikompilasi.",
  },
  {
    step: "04",
    title: "CI/CD Node 22 + Gradle JDK 21 Runner",
    desc: "Runner cloud mengekstrak arsip, mengompilasi proyek Vite/React secara otomatis bila diperlukan, membangun Android APK, serta menandatangani APK release.",
  },
  {
    step: "05",
    title: "Real-Time SSE & Sinkronisasi Live",
    desc: "Status antrean build, aktivasi paket invoice, dan log tersiar instan ke dashboard tanpa perlu memuat ulang halaman.",
  },
];

const USER_WORKFLOW_STEPS = [
  {
    step: "01",
    title: "Masuk Instan Google / GitHub",
    desc: "Satu klik masuk atau daftar akun pribadi. Setiap pengguna memiliki workspace, kuota, dan riwayat APK terisolasi.",
  },
  {
    step: "02",
    title: "Build File .APK Langsung",
    desc: "Unggah arsip .zip proyek Android (Gradle/Kotlin/Flutter) untuk dikompilasi langsung menjadi file aplikasi .apk siap pasang.",
  },
  {
    step: "03",
    title: "Konverter Web ke .APK",
    desc: "Ubah URL website live, repositori GitHub, kode HTML, atau proyek Vite/React menjadi aplikasi Android .apk lengkap dengan ikon.",
  },
  {
    step: "04",
    title: "Kompilasi Cloud & Notifikasi",
    desc: "Pantau progres build secara real-time. Dapatkan tautan unduhan APK, QR instalasi HP, dan opsi pasang via kabel USB.",
  },
  {
    step: "05",
    title: "Upgrade Paket & Aktivasi Cepat",
    desc: "Buat invoice upgrade Pro atau Studio Enterprise kapan saja saat membutuhkan kapasitas arsip dan kuota build lebih besar.",
  },
];

export const SaasBillingView: React.FC<SaasBillingViewProps> = ({
  currentUser,
  authHeaders,
  onOpenAuthModal,
}) => {
  const [plans, setPlans] = useState<SaasPlanInfo[]>([]);
  const [ownerContact, setOwnerContact] = useState<OwnerContactInfo | null>(null);
  const [invoices, setInvoices] = useState<SaasInvoice[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<string>("QRIS Instant");
  const [submittingPlan, setSubmittingPlan] = useState<PlanId | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    fetch("/api/saas/plans")
      .then((r) => r.json())
      .then((data: { plans?: SaasPlanInfo[]; ownerContact?: OwnerContactInfo }) => {
        if (Array.isArray(data.plans)) setPlans(data.plans);
        if (data.ownerContact) setOwnerContact(data.ownerContact);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!currentUser) {
      setInvoices([]);
      return;
    }
    fetch("/api/saas/invoices", { headers: authHeaders() })
      .then((r) => r.json())
      .then((data: { invoices?: SaasInvoice[] }) => {
        if (Array.isArray(data.invoices)) setInvoices(data.invoices);
      })
      .catch(() => {});
  }, [currentUser, authHeaders]);

  const handleCheckout = async (planId: PlanId) => {
    setFeedback(null);
    if (!currentUser) {
      onOpenAuthModal();
      return;
    }
    if (planId === "starter" || planId === currentUser.planId) return;

    setSubmittingPlan(planId);
    try {
      const res = await fetch("/api/saas/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...authHeaders(),
        },
        body: JSON.stringify({ planId, paymentMethod }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Gagal membuat tagihan upgrade.");
      }
      const created = data.invoice as SaasInvoice;
      setInvoices((prev) => [created, ...prev]);
      setFeedback({
        type: "ok",
        text: `Invoice ${created.external_ref} (${formatRupiah(created.amount_idr)} · ${created.payment_method}) berhasil dibuat. Konfirmasi pembayaran via WhatsApp Owner untuk aktivasi instan.`,
      });
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Gagal memproses upgrade paket.",
      });
    } finally {
      setSubmittingPlan(null);
    }
  };

  const handleCancelInvoice = async (invoiceId: string) => {
    setFeedback(null);
    setCancellingId(invoiceId);
    try {
      const res = await fetch(`/api/saas/invoices/${encodeURIComponent(invoiceId)}/cancel`, {
        method: "POST",
        headers: authHeaders(),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Gagal membatalkan tagihan.");
      }
      const updated = data.invoice as SaasInvoice;
      setInvoices((prev) => prev.map((inv) => (inv.id === updated.id ? updated : inv)));
      setFeedback({
        type: "ok",
        text: `Invoice ${updated.external_ref} telah dibatalkan.`,
      });
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Gagal membatalkan tagihan.",
      });
    } finally {
      setCancellingId(null);
    }
  };

  const quotaPct = currentUser
    ? Math.min(100, Math.round((currentUser.monthlyBuildUsed / currentUser.monthlyBuildLimit) * 100))
    : 0;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* User Quota & Subscription Summary */}
      <section className="bento-card p-6 lg:col-span-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#5a606e]">
              Langganan SaaS · Kuota Bulanan · Tagihan Otomatis
            </p>
            <h1 className="font-display mt-2 text-2xl font-bold tracking-tight text-[#111216]">
              Paket, Kuota &amp; Alur Full-Stack FiiTools SaaS
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-[#5a606e]">
              Kelola kapasitas kompilasi APK bulanan, akses repository GitHub private, serta ikuti
              alur produksi full-stack dari autentikasi hingga rilis APK.
            </p>
          </div>
          {!currentUser && (
            <button
              type="button"
              onClick={onOpenAuthModal}
              className="bento-btn-primary px-4 py-2.5 text-xs font-semibold whitespace-nowrap shrink-0"
            >
              Masuk Google / GitHub
            </button>
          )}
        </div>

        {currentUser && (
          <div className="mt-5 grid grid-cols-1 gap-4 border-t border-[#e2e4ea] pt-5 sm:grid-cols-3">
            <div>
              <span className="text-xs text-[#5a606e]">Akun Aktif</span>
              <p className="mt-1 truncate text-sm font-bold text-[#111216]">{currentUser.email}</p>
              <p className="mt-0.5 text-xs text-[#5a606e]">
                {currentUser.isOwner ? "Owner / Admin" : "Member"} · Login via{" "}
                {currentUser.provider.toUpperCase()}
              </p>
            </div>
            <div>
              <span className="text-xs text-[#5a606e]">Paket Saat Ini</span>
              <p className="mt-1 text-sm font-bold text-[#111216]">{currentUser.planName}</p>
              <p className="font-mono-tabular mt-0.5 text-xs text-[#5a606e]">
                Maks arsip {currentUser.maxZipMb} MB ·{" "}
                {currentUser.allowPrivateGithub ? "Repo Private Aktif" : "Repo Publik"}
              </p>
            </div>
            <div>
              <div className="flex items-center justify-between text-xs text-[#5a606e]">
                <span>Kuota Build Bulan Ini</span>
                <span className="font-mono-tabular font-semibold text-[#111216]">
                  {currentUser.isOwner
                    ? `${currentUser.monthlyBuildUsed} / Unlimited`
                    : `${currentUser.monthlyBuildUsed} / ${currentUser.monthlyBuildLimit}`}
                </span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#e2e4ea]">
                <div
                  className="h-full bg-[#b91c1c] transition-all"
                  style={{ width: `${currentUser.isOwner ? 12 : quotaPct}%` }}
                />
              </div>
              <p className="font-mono-tabular mt-1 text-[11px] text-[#5a606e]">
                Reset: {new Date(currentUser.quotaResetAt).toLocaleDateString("id-ID")}
              </p>
            </div>
          </div>
        )}
      </section>

      {/* Owner & Developer Support Bento */}
      <section className="bento-card p-6 lg:col-span-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[#b91c1c]" aria-hidden="true" />
          <h2 className="font-display text-base font-bold text-[#111216]">
            Kontak Owner &amp; Pengembang
          </h2>
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-[#5a606e]">
          Hubungi pengembang resmi FiiTools untuk aktivasi paket Pro/Enterprise, integrasi custom,
          atau dukungan teknis.
        </p>

        <div className="mt-4 divide-y divide-[#e2e4ea] border-t border-b border-[#e2e4ea] text-xs">
          <a
            href={ownerContact?.whatsappUrl || "https://wa.me/62895386427676"}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between py-2.5 hover:text-[#b91c1c]"
          >
            <span className="flex items-center gap-2 font-medium text-[#111216]">
              <MessageCircle className="h-3.5 w-3.5 text-[#16a34a]" aria-hidden="true" />
              WhatsApp Official
            </span>
            <span className="font-mono-tabular flex items-center gap-1 font-semibold">
              {ownerContact?.whatsapp || "0895386427676"}
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </span>
          </a>
          <a
            href={`mailto:${ownerContact?.email || "fiihostdev@gmail.com"}`}
            className="flex items-center justify-between py-2.5 hover:text-[#b91c1c]"
          >
            <span className="flex items-center gap-2 font-medium text-[#111216]">
              <Mail className="h-3.5 w-3.5 text-[#b91c1c]" aria-hidden="true" />
              Gmail Admin
            </span>
            <span className="font-mono-tabular font-semibold">
              {ownerContact?.email || "fiihostdev@gmail.com"}
            </span>
          </a>
          <a
            href={ownerContact?.tiktokUrl || "https://www.tiktok.com/@fiicruzh"}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between py-2.5 hover:text-[#b91c1c]"
          >
            <span className="font-medium text-[#111216]">TikTok</span>
            <span className="font-mono-tabular flex items-center gap-1 font-semibold">
              @{ownerContact?.tiktok || "fiicruzh"}
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </span>
          </a>
          <a
            href={ownerContact?.instagramUrl || "https://www.instagram.com/fiicruzh"}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between py-2.5 hover:text-[#b91c1c]"
          >
            <span className="flex items-center gap-2 font-medium text-[#111216]">
              <Instagram className="h-3.5 w-3.5 text-[#5a606e]" aria-hidden="true" />
              Instagram
            </span>
            <span className="font-mono-tabular flex items-center gap-1 font-semibold">
              @{ownerContact?.instagram || "fiicruzh"}
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </span>
          </a>
        </div>
      </section>

      {feedback && (
        <div
          className={`lg:col-span-12 rounded-2xl border p-4 text-xs font-medium ${
            feedback.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-[#16a34a]"
              : "border-red-200 bg-red-50 text-[#dc2626]"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* 3 SaaS Pricing Cards */}
      {plans.map((plan) => {
        const isCurrent = currentUser?.planId === plan.id;
        return (
          <section
            key={plan.id}
            className={`bento-card flex flex-col justify-between p-6 lg:col-span-4 ${
              plan.id === "pro" ? "border-[#b91c1c]" : ""
            }`}
          >
            <div>
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-bold text-[#111216]">{plan.name}</h3>
                {isCurrent && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#16a34a]">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Aktif
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-[#5a606e]">{plan.tagline}</p>
              <p className="font-mono-tabular mt-4 text-2xl font-bold text-[#111216]">
                {formatRupiah(plan.price_idr)}
                {plan.price_idr > 0 && (
                  <span className="text-xs font-normal text-[#5a606e]"> / bulan</span>
                )}
              </p>

              <dl className="mt-5 divide-y divide-[#e2e4ea] border-t border-[#e2e4ea] text-xs">
                <div className="flex justify-between py-2.5">
                  <dt className="text-[#5a606e]">Kuota Build Bulanan</dt>
                  <dd className="font-mono-tabular font-semibold text-[#111216]">
                    {plan.id === "enterprise" ? "Unlimited (10.000)" : `${plan.monthly_build_limit} APK`}
                  </dd>
                </div>
                <div className="flex justify-between py-2.5">
                  <dt className="text-[#5a606e]">Ukuran Maks Arsip</dt>
                  <dd className="font-mono-tabular font-semibold text-[#111216]">
                    {plan.max_zip_mb} MB
                  </dd>
                </div>
                <div className="flex justify-between py-2.5">
                  <dt className="text-[#5a606e]">GitHub Repository Private</dt>
                  <dd className="font-semibold text-[#111216]">
                    {plan.allow_private_github ? "Didukung" : "Publik Saja"}
                  </dd>
                </div>
                <div className="flex justify-between py-2.5">
                  <dt className="text-[#5a606e]">Release APK Auto-Sign</dt>
                  <dd className="font-semibold text-[#111216]">
                    {plan.allow_release_signing ? "Aktif" : "Tidak"}
                  </dd>
                </div>
              </dl>
            </div>

            <button
              type="button"
              disabled={isCurrent || plan.id === "starter" || submittingPlan === plan.id}
              onClick={() => handleCheckout(plan.id)}
              className={`mt-6 inline-flex w-full items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold whitespace-nowrap disabled:opacity-50 ${
                plan.id === "pro" ? "bento-btn-primary" : "bento-btn-secondary"
              }`}
            >
              <span>
                {isCurrent
                  ? "Paket Aktif Anda"
                  : plan.id === "starter"
                  ? "Paket Dasar Gratis"
                  : submittingPlan === plan.id
                  ? "Membuat Invoice..."
                  : "Upgrade Paket"}
              </span>
              {!isCurrent && plan.id !== "starter" && (
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          </section>
        );
      })}

      {/* User Invoices History & Payment Selector */}
      {currentUser && (
        <section className="bento-card p-6 lg:col-span-12">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-[#b91c1c]" aria-hidden="true" />
              <h2 className="font-display text-base font-bold text-[#111216]">
                Riwayat Tagihan &amp; Metode Pembayaran Upgrade
              </h2>
            </div>

            <div className="flex items-center gap-2.5">
              <span className="text-xs font-semibold text-[#5a606e]">Kanal Checkout:</span>
              <div className="w-56">
                <ModernSelect<string>
                  id="saas-payment-method"
                  ariaLabel="Pilih metode pembayaran upgrade"
                  size="sm"
                  align="right"
                  value={paymentMethod}
                  onChange={setPaymentMethod}
                  options={[
                    { value: "QRIS Instant", label: "QRIS Instant", description: "Scan semua e-wallet & m-banking" },
                    { value: "Transfer Bank BCA / BRI / Mandiri", label: "Transfer Bank", description: "BCA / BRI / Mandiri" },
                    { value: "E-Wallet DANA / OVO / GoPay", label: "E-Wallet", description: "DANA / OVO / GoPay" },
                  ]}
                />
              </div>
            </div>
          </div>

          {invoices.some((inv) => inv.status === "pending") && (
            <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-950">
              <p className="font-semibold">Panduan Konfirmasi Pembayaran Pending</p>
              <p className="mt-1 leading-relaxed text-amber-900">
                Klik <strong>Konfirmasi WA</strong> pada baris tagihan di bawah untuk mengirim kode
                referensi invoice ke WhatsApp resmi Owner (
                <span className="font-mono-tabular font-semibold">
                  {ownerContact?.whatsapp || "0895386427676"}
                </span>
                ). Paket dan kuota akan langsung aktif otomatis setelah verifikasi lunas.
              </p>
            </div>
          )}

          {invoices.length === 0 ? (
            <p className="mt-3 text-xs text-[#5a606e]">
              Belum ada tagihan upgrade paket. Pilih paket Pro atau Studio Enterprise di atas untuk
              membuat invoice resmi.
            </p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#e2e4ea] text-[#5a606e]">
                    <th className="py-2.5 pr-4 font-semibold">Referensi</th>
                    <th className="py-2.5 pr-4 font-semibold">Paket</th>
                    <th className="py-2.5 pr-4 font-semibold">Metode</th>
                    <th className="py-2.5 pr-4 font-semibold">Nominal</th>
                    <th className="py-2.5 pr-4 font-semibold">Status</th>
                    <th className="py-2.5 pr-4 font-semibold">Dibuat</th>
                    <th className="py-2.5 text-right font-semibold">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e2e4ea]">
                  {invoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-[#f8f9fb]">
                      <td className="font-mono-tabular py-2.5 pr-4 font-semibold text-[#111216]">
                        {inv.external_ref}
                      </td>
                      <td className="py-2.5 pr-4 uppercase">{inv.plan_id}</td>
                      <td className="py-2.5 pr-4 text-[#5a606e]">{inv.payment_method}</td>
                      <td className="font-mono-tabular py-2.5 pr-4 font-semibold text-[#111216]">
                        {formatRupiah(inv.amount_idr)}
                      </td>
                      <td className="py-2.5 pr-4">
                        <span
                          className={`font-semibold ${
                            inv.status === "paid"
                              ? "text-[#16a34a]"
                              : inv.status === "pending"
                              ? "text-[#d97706]"
                              : "text-[#5a606e]"
                          }`}
                        >
                          {inv.status === "paid"
                            ? "Lunas · Aktif"
                            : inv.status === "pending"
                            ? "Menunggu Pembayaran"
                            : inv.status === "expired"
                            ? "Dibatalkan"
                            : inv.status}
                        </span>
                      </td>
                      <td className="font-mono-tabular py-2.5 pr-4 text-[#5a606e]">
                        {new Date(inv.created_at).toLocaleString("id-ID")}
                      </td>
                      <td className="py-2.5 text-right">
                        {inv.status === "pending" && (
                          <div className="inline-flex items-center gap-3">
                            <a
                              href={`https://wa.me/62895386427676?text=${encodeURIComponent(
                                `Halo Owner FiiTools, mohon aktivasi invoice ${inv.external_ref} (${inv.plan_id.toUpperCase()} - ${formatRupiah(inv.amount_idr)} via ${inv.payment_method}) untuk akun ${currentUser.email}.`
                              )}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-semibold text-[#b91c1c] hover:underline whitespace-nowrap"
                            >
                              Konfirmasi WA
                            </a>
                            <button
                              type="button"
                              disabled={cancellingId === inv.id}
                              onClick={() => handleCancelInvoice(inv.id)}
                              className="font-semibold text-[#5a606e] hover:text-[#dc2626] whitespace-nowrap disabled:opacity-50"
                            >
                              {cancellingId === inv.id ? "Membatalkan..." : "Batalkan"}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Workflow / Architecture Section (Owner sees internal infra; SaaS users see clean workflow) */}
      <section className="bento-card p-6 lg:col-span-12">
        <h2 className="font-display text-lg font-bold text-[#111216]">
          {currentUser?.isOwner
            ? "Arsitektur & Alur Kerja Full-Stack SaaS (Owner View)"
            : "Alur Kerja Workspace FiiTools SaaS"}
        </h2>
        <p className="mt-1 text-xs text-[#5a606e]">
          {currentUser?.isOwner
            ? "Struktur produksi FiiTools dari gerbang autentikasi hingga keamanan data & distribusi APK secara real-time."
            : "Lima langkah cepat mengubah proyek Android atau website Anda menjadi file .apk siap pasang."}
        </p>

        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-5">
          {(currentUser?.isOwner ? OWNER_ARCHITECTURE_STEPS : USER_WORKFLOW_STEPS).map((item) => (
            <div
              key={item.step}
              className="border-t border-[#e2e4ea] pt-3"
            >
              <span className="font-mono-tabular text-xs font-bold text-[#b91c1c]">
                {item.step}.
              </span>
              <h3 className="mt-1 text-xs font-bold text-[#111216]">{item.title}</h3>
              <p className="mt-1.5 text-[11px] leading-relaxed text-[#5a606e]">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
