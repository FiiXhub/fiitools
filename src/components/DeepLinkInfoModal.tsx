import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowRight,
  Check,
  Copy,
  Globe,
  Info,
  KeyRound,
  ShieldCheck,
  Smartphone,
  Sparkles,
  X,
} from "lucide-react";

interface DeepLinkInfoModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentScheme?: string;
  packageId?: string;
}

export const DeepLinkInfoModal: React.FC<DeepLinkInfoModalProps> = ({
  isOpen,
  onClose,
  currentScheme,
  packageId,
}) => {
  const [copiedUri, setCopiedUri] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === "undefined") return null;

  const normalizedScheme = (currentScheme || "fiicloud")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9.-]/g, "") || "fiicloud";
  const fullCallbackUri = `${normalizedScheme}://auth`;
  const effectivePackageId = (packageId || "id.web.fiitools.app").trim() || "id.web.fiitools.app";

  const handleCopyUri = () => {
    navigator.clipboard.writeText(fullCallbackUri);
    setCopiedUri(true);
    window.setTimeout(() => setCopiedUri(false), 1600);
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-[#111216]/55 p-3 sm:p-5 backdrop-blur-xs overscroll-contain"
      role="dialog"
      aria-modal="true"
      aria-labelledby="deeplink-modal-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-[#e2e4ea] bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Modal Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#e2e4ea] bg-white px-5 py-4 sm:px-6">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-red-50 text-[#b91c1c]">
              <Sparkles className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2
                id="deeplink-modal-title"
                className="font-display text-base font-bold text-[#111216] sm:text-lg"
              >
                Panduan Skema Deep Link &amp; Login Native
              </h2>
              <p className="mt-0.5 text-xs text-[#5a606e]">
                Cara kerja alamat kembali aplikasi dan menghubungkan Login Google di dalam .APK
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panduan skema deep link"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] text-[#5a606e] transition-colors hover:bg-[#f0f2f5] hover:text-[#111216]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5 text-xs leading-relaxed text-[#5a606e] sm:px-6">
          {/* Live URI Preview Bar */}
          <div className="flex flex-col justify-between gap-3 rounded-2xl border border-[#e2e4ea] bg-[#f8f9fb] p-4 sm:flex-row sm:items-center">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-[#5a606e]">
                Pratinjau Alamat Callback Aktif Aplikasi Anda
              </p>
              <p className="font-mono-tabular mt-1 truncate text-sm font-bold text-[#111216]">
                {fullCallbackUri}
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopyUri}
              className="bento-btn-secondary inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 bg-white px-3.5 py-2 text-xs font-semibold whitespace-nowrap"
            >
              {copiedUri ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#16a34a]" aria-hidden="true" />
                  <span>Tersalin</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Salin URI</span>
                </>
              )}
            </button>
          </div>

          {/* Highlight Rule: Auto-filtered prefix */}
          <div className="rounded-2xl border border-red-200 bg-red-50/60 p-4 text-red-950">
            <div className="flex items-start gap-2.5">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#b91c1c]" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-semibold text-[#111216]">
                  Kenapa karakter <span className="font-mono-tabular">://</span> tidak perlu diketik?
                </p>
                <p className="text-xs leading-relaxed text-[#5a606e]">
                  Kolom input hanya menerima huruf kecil, angka, titik, atau tanda hubung (
                  <span className="font-mono-tabular font-medium text-[#111216]">a-z, 0-9, ., -</span>
                  ) agar aman untuk konfigurasi Android. FiiTools{" "}
                  <strong className="text-[#111216]">otomatis menambahkan akhiran</strong>{" "}
                  <span className="font-mono-tabular font-semibold text-[#b91c1c]">://auth</span> di
                  belakang nama awalan yang Anda tulis.
                </p>
              </div>
            </div>
          </div>

          {/* 3-Step Visual Flow Diagram */}
          <div>
            <h3 className="font-display text-sm font-bold text-[#111216]">
              Cara Kerja Saat Pengguna Menekan Login Google di HP
            </h3>
            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <div className="rounded-2xl border border-[#e2e4ea] bg-white p-3.5">
                <div className="flex items-center gap-2 text-[#111216]">
                  <Smartphone className="h-4 w-4 text-[#b91c1c]" aria-hidden="true" />
                  <span className="font-semibold">1. Dari Dalam APK</span>
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed">
                  Pengguna menekan tombol login dan diarahkan ke jendela akun Google yang aman.
                </p>
              </div>
              <div className="rounded-2xl border border-[#e2e4ea] bg-white p-3.5">
                <div className="flex items-center gap-2 text-[#111216]">
                  <Globe className="h-4 w-4 text-[#b91c1c]" aria-hidden="true" />
                  <span className="font-semibold">2. Pilih Akun Google</span>
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed">
                  Setelah menyetujui login, Google mengirim sinyal selesai melalui callback.
                </p>
              </div>
              <div className="rounded-2xl border border-[#e2e4ea] bg-white p-3.5">
                <div className="flex items-center gap-2 text-[#111216]">
                  <ArrowRight className="h-4 w-4 text-[#16a34a]" aria-hidden="true" />
                  <span className="font-semibold">3. Pulang Otomatis</span>
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed">
                  Skema <span className="font-mono-tabular font-semibold text-[#111216]">{fullCallbackUri}</span>{" "}
                  memulangkan pengguna langsung kembali ke dalam APK.
                </p>
              </div>
            </div>
          </div>

          {/* Step-by-step How to Fill */}
          <div className="space-y-2 border-t border-[#e2e4ea] pt-4">
            <h3 className="font-display text-sm font-bold text-[#111216]">
              Langkah Pengisian yang Benar
            </h3>
            <ol className="list-decimal space-y-1.5 pl-4">
              <li>
                Ketik nama pendek unik aplikasi Anda tanpa spasi atau simbol, misalnya{" "}
                <span className="font-mono-tabular font-semibold text-[#111216]">fiicloud</span> atau{" "}
                <span className="font-mono-tabular font-semibold text-[#111216]">tokoku</span>.
              </li>
              <li>
                Sistem otomatis menyusunnya menjadi{" "}
                <span className="font-mono-tabular font-semibold text-[#111216]">
                  {fullCallbackUri}
                </span>
                .
              </li>
              <li>
                Jika website tujuan memakai alur kembali via browser, daftarkan URI{" "}
                <span className="font-mono-tabular font-semibold text-[#111216]">
                  {fullCallbackUri}
                </span>{" "}
                pada daftar Redirect URI di pengaturan autentikasi website Anda.
              </li>
            </ol>
          </div>

          {/* Native Android Google Account Picker Guide */}
          <div className="space-y-2.5 border-t border-[#e2e4ea] pt-4">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-[#b91c1c]" aria-hidden="true" />
              <h3 className="font-display text-sm font-bold text-[#111216]">
                Ingin Muncul Pop-Up Akun Google Bawaan HP?
              </h3>
            </div>
            <p>
              Secara bawaan, setelah pengguna login Google 1 kali di dalam APK, sesi login tersimpan
              otomatis agar tidak perlu login ulang saat aplikasi dibuka kembali. Untuk memunculkan
              pop-up pilihan akun Google bawaan perangkat Android secara langsung, pemilik website
              perlu:
            </p>
            <div className="rounded-2xl border border-[#e2e4ea] bg-[#f8f9fb] p-3.5 space-y-2">
              <div className="flex items-start gap-2">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#16a34a]" aria-hidden="true" />
                <div className="space-y-1 text-[11px]">
                  <p className="font-semibold text-[#111216]">
                    1. Daftarkan Android OAuth Client ID di Google Cloud Console
                  </p>
                  <p>
                    Buka menu <strong>Credentials → Create Credentials → OAuth client ID → Android</strong>,
                    lalu isi Package Name{" "}
                    <span className="font-mono-tabular font-semibold text-[#111216]">
                      {effectivePackageId}
                    </span>{" "}
                    dan kode sidik jari <strong>SHA-1</strong> dari keystore APK Anda.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-2 border-t border-[#e2e4ea] pt-2">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#16a34a]" aria-hidden="true" />
                <div className="space-y-1 text-[11px]">
                  <p className="font-semibold text-[#111216]">
                    2. Terima Token Login di Backend Website
                  </p>
                  <p>
                    Pastikan backend website memproses token identitas (
                    <span className="font-mono-tabular">idToken</span>) yang dikirim oleh aplikasi.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Sticky Modal Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-[#e2e4ea] bg-[#f8f9fb] px-5 py-3.5 sm:px-6">
          <p className="text-[11px] text-[#5a606e]">
            Boleh dikosongkan jika website tidak memakai redirect deep link khusus.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="bento-btn-primary min-h-[42px] shrink-0 px-5 py-2 text-xs font-semibold whitespace-nowrap"
          >
            Saya Mengerti
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
