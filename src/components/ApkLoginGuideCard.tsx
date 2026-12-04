import React, { useState } from "react";
import { Check, ChevronDown, Copy, HelpCircle, KeyRound, ShieldCheck } from "lucide-react";

interface ApkLoginGuideCardProps {
  packageId?: string;
  onOpenDeepLinkGuide?: () => void;
  defaultOpen?: boolean;
}

export const ApkLoginGuideCard: React.FC<ApkLoginGuideCardProps> = ({
  packageId,
  onOpenDeepLinkGuide,
  defaultOpen = false,
}) => {
  const [expanded, setExpanded] = useState(defaultOpen);
  const [copiedPkg, setCopiedPkg] = useState(false);

  const cleanPackageId = (packageId || "").trim();

  const handleCopyPackageId = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!cleanPackageId) return;
    try {
      await navigator.clipboard.writeText(cleanPackageId);
      setCopiedPkg(true);
      setTimeout(() => setCopiedPkg(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted contexts
    }
  };

  return (
    <div className="rounded-2xl border border-[#e2e4ea] bg-[#f8f9fb] p-3.5">
      <div className="flex items-start justify-between gap-2.5">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="flex flex-1 items-start gap-2.5 text-left"
        >
          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-xl border border-[#e2e4ea] bg-white text-[#b91c1c]">
            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-bold text-[#111216]">
              Panduan Website dengan Fitur Login Google / OAuth
            </span>
            <span className="mt-0.5 block text-[11px] leading-snug text-[#5a606e]">
              Baca sebelum build jika website Anda memakai tombol Login Google atau ingin memunculkan daftar akun HP.
            </span>
          </span>
          <ChevronDown
            className={`mt-1 h-4 w-4 shrink-0 text-[#5a606e] transition-transform ${
              expanded ? "rotate-180" : ""
            }`}
            aria-hidden="true"
          />
        </button>
      </div>

      {expanded && (
        <div className="mt-3 space-y-2.5 border-t border-[#e2e4ea] pt-3 text-[11px] leading-relaxed text-[#434956]">
          <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5 text-emerald-950">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" aria-hidden="true" />
            <div>
              <p className="font-semibold">Login Google Normal Sudah Otomatis Tersimpan</p>
              <p className="mt-0.5">
                Setelah pengguna login Google <strong>1x di dalam APK</strong>, sesi akun otomatis tersimpan di penyimpanan aplikasi sehingga tidak perlu login ulang saat APK ditutup dan dibuka kembali.
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-[#e2e4ea] bg-white p-3 space-y-2">
            <p className="font-semibold text-[#111216]">
              Jika ingin muncul pop-up &ldquo;Pilih Akun Google&rdquo; langsung dari HP (Google Play Services), pemilik website wajib menyiapkan 2 hal ini:
            </p>

            <ol className="list-decimal space-y-2 pl-4">
              <li>
                <span className="font-semibold text-[#111216]">
                  Daftarkan Android OAuth Client ID di Google Cloud Console:
                </span>{" "}
                Buka <strong>Google Cloud Console → APIs &amp; Services → Credentials → + Create Credentials → OAuth client ID → pilih Android</strong>, lalu isi:
                <ul className="mt-1 list-disc space-y-1 pl-4 text-[#5a606e]">
                  <li>
                    <strong>Package Name:</strong> masukkan persis ID aplikasi APK Anda
                    {cleanPackageId ? (
                      <span className="ml-1 inline-flex items-center gap-1 align-middle">
                        <code className="font-mono-tabular rounded border border-[#e2e4ea] bg-[#f8f9fb] px-1.5 py-0.5 text-[10px] font-semibold text-[#111216]">
                          {cleanPackageId}
                        </code>
                        <button
                          type="button"
                          onClick={handleCopyPackageId}
                          className="bento-btn-secondary inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold"
                          title="Salin Package Name"
                        >
                          {copiedPkg ? (
                            <Check className="h-2.5 w-2.5 text-[#16a34a]" />
                          ) : (
                            <Copy className="h-2.5 w-2.5" />
                          )}
                          <span>{copiedPkg ? "Tersalin" : "Salin"}</span>
                        </button>
                      </span>
                    ) : (
                      " (misalnya com.perusahaan.namaapp)."
                    )}
                  </li>
                  <li>
                    <strong>SHA-1 Keystore APK:</strong> kode sidik jari sertifikat penanda APK. Jika memakai keystore sendiri, cek dengan perintah{" "}
                    <code className="font-mono-tabular rounded bg-[#f4f5f7] px-1 py-0.5 text-[10px] text-[#111216]">
                      keytool -list -v -keystore nama.keystore
                    </code>{" "}
                    (atau cek bagian SHA-1 pada log kompilasi Server Fii setelah build).
                  </li>
                </ul>
              </li>

              <li>
                <span className="font-semibold text-[#111216]">
                  Proses Token Login Native di Backend Situs Tujuan:
                </span>{" "}
                Website Anda harus memiliki handler yang menerima <code className="font-mono-tabular">idToken</code> Google dari perangkat (misalnya lewat <code className="font-mono-tabular">signInWithIdToken</code> pada Supabase/Firebase Auth) agar pilihan akun HP otomatis masuk menjadi sesi login resmi di website.
              </li>
            </ol>

            {onOpenDeepLinkGuide && (
              <div className="pt-1 flex justify-end">
                <button
                  type="button"
                  onClick={onOpenDeepLinkGuide}
                  className="bento-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold"
                >
                  <HelpCircle className="h-3.5 w-3.5 text-[#b91c1c]" aria-hidden="true" />
                  <span>Buka Panduan Skema Deep Link</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
