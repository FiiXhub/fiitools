"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Loader2,
  Smartphone,
  Usb,
  X,
} from "lucide-react";
import type { BuildRecord } from "@/lib/supabase";
import {
  formatUsbInstallError,
  installApkViaUsb,
  isWebUsbSupported,
  type UsbInstallStage,
} from "@/lib/usbInstaller";

interface UsbInstallModalProps {
  build: BuildRecord | null;
  onClose: () => void;
}

const STAGE_LABELS: Record<UsbInstallStage, string> = {
  idle: "Siap menghubungkan perangkat Android via USB.",
  selecting: "Pilih perangkat Android pada jendela WebUSB browser...",
  connecting: "Membuka koneksi antarmuka USB ADB...",
  authorizing: "Menunggu konfirmasi 'Allow USB debugging' di layar HP Anda...",
  downloading: "Mengunduh arsip .apk dari penyimpanan cloud...",
  installing: "Mengirim & memasang APK ke perangkat Android...",
  success: "Aplikasi berhasil dipasang ke perangkat Android Anda.",
  error: "Pemasangan APK melalui USB gagal.",
};

function formatMegabytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0.0 MB";
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const UsbInstallModal: React.FC<UsbInstallModalProps> = ({ build, onClose }) => {
  const [webUsbSupported, setWebUsbSupported] = useState(true);
  const [stage, setStage] = useState<UsbInstallStage>("idle");
  const [progress, setProgress] = useState(0);
  const [transferredBytes, setTransferredBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState(0);
  const [deviceName, setDeviceName] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [allowTest, setAllowTest] = useState(false);
  const [requestDowngrade, setRequestDowngrade] = useState(false);
  const [grantRuntimePermissions, setGrantRuntimePermissions] = useState(false);

  const isBusy =
    stage === "selecting" ||
    stage === "connecting" ||
    stage === "authorizing" ||
    stage === "downloading" ||
    stage === "installing";

  useEffect(() => {
    setWebUsbSupported(isWebUsbSupported());
  }, []);

  useEffect(() => {
    if (!build) return;
    setStage("idle");
    setProgress(0);
    setTransferredBytes(0);
    setTotalBytes(0);
    setDeviceName(null);
    setErrorMessage(null);
    setAllowTest(build.build_type === "debug");
    setRequestDowngrade(false);
    setGrantRuntimePermissions(false);
  }, [build]);

  useEffect(() => {
    if (!build) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isBusy) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [build, isBusy, onClose]);

  if (!build || !build.output_apk_url) {
    return null;
  }

  const apkUrl = build.output_apk_url;

  const handleStartInstall = async () => {
    if (isBusy) return;
    setErrorMessage(null);
    setProgress(0);
    setTransferredBytes(0);
    setTotalBytes(0);

    try {
      await installApkViaUsb({
        apkUrl,
        allowTest,
        requestDowngrade,
        grantRuntimePermissions,
        onStage: setStage,
        onProgress: (pct, loaded, total) => {
          setProgress(pct);
          if (typeof loaded === "number") setTransferredBytes(loaded);
          if (typeof total === "number") setTotalBytes(total);
        },
        onDeviceName: setDeviceName,
      });
    } catch (err) {
      setStage("error");
      setErrorMessage(formatUsbInstallError(err));
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="usb-install-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#111216]/45 p-4 backdrop-blur-[2px]"
      onClick={() => {
        if (!isBusy) onClose();
      }}
    >
      <div
        className="w-full max-w-lg rounded-3xl border border-[#e2e4ea] bg-white p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#e2e4ea] pb-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] text-[#b91c1c]">
              <Usb className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="usb-install-modal-title"
                className="font-display text-lg font-bold text-[#111216]"
              >
                Install APK via USB
              </h2>
              <p className="font-mono-tabular mt-0.5 truncate text-xs text-[#5a606e]">
                {build.project_name} · v{build.version_name} · {build.build_type}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            aria-label="Tutup jendela install USB"
            className="rounded-xl border border-[#e2e4ea] p-2 text-[#5a606e] transition-colors hover:bg-[#f8f9fb] hover:text-[#111216] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {!webUsbSupported ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs leading-relaxed text-amber-900">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <div>
                  <p className="font-semibold">Browser tidak mendukung WebUSB ADB</p>
                  <p className="mt-1">
                    Fitur pemasangan langsung via USB membutuhkan browser berbasis Chromium
                    (Google Chrome, Microsoft Edge, atau Brave) yang dibuka lewat HTTPS.
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-[#e2e4ea] bg-white px-4 py-2 text-xs font-semibold text-[#111216] hover:bg-[#f4f5f7]"
              >
                Tutup
              </button>
              <a
                href={apkUrl}
                download
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#111216] px-4 py-2 text-xs font-semibold text-white hover:bg-[#b91c1c]"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Unduh .apk Manual</span>
              </a>
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-5">
            <div className="space-y-2 text-xs leading-relaxed text-[#5a606e]">
              <p className="font-semibold text-[#111216]">Persiapan sebelum menghubungkan HP:</p>
              <ol className="list-decimal space-y-1 pl-4">
                <li>
                  Aktifkan <strong className="text-[#111216]">USB Debugging</strong> pada menu Opsi
                  Pengembang di HP Android Anda.
                </li>
                <li>
                  Sambungkan kabel data USB ke komputer lalu tekan{" "}
                  <strong className="text-[#111216]">Allow</strong> bila muncul dialog otorisasi RSA
                  di layar HP.
                </li>
                <li>
                  Pastikan tidak ada proses ADB lokal yang mengunci port USB (jalankan{" "}
                  <code className="font-mono-tabular text-[#111216]">adb kill-server</code> bila
                  perangkat gagal terhubung).
                </li>
              </ol>
            </div>

            <div className="space-y-2 border-t border-[#e2e4ea] pt-4 text-xs text-[#5a606e]">
              <label className="flex cursor-pointer items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={allowTest}
                  disabled={isBusy}
                  onChange={(e) => setAllowTest(e.target.checked)}
                  className="h-4 w-4 rounded border-[#cfd4de] accent-[#b91c1c]"
                />
                <span>Izinkan build debug / test-only (-t)</span>
              </label>

              <label className="flex cursor-pointer items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={requestDowngrade}
                  disabled={isBusy}
                  onChange={(e) => setRequestDowngrade(e.target.checked)}
                  className="h-4 w-4 rounded border-[#cfd4de] accent-[#b91c1c]"
                />
                <span>Izinkan downgrade versi aplikasi (-d)</span>
              </label>

              <label className="flex cursor-pointer items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={grantRuntimePermissions}
                  disabled={isBusy}
                  onChange={(e) => setGrantRuntimePermissions(e.target.checked)}
                  className="h-4 w-4 rounded border-[#cfd4de] accent-[#b91c1c]"
                />
                <span>Berikan semua izin runtime otomatis (-g)</span>
              </label>
            </div>

            {(isBusy || stage === "success" || stage === "error") && (
              <div className="border-t border-[#e2e4ea] pt-4">
                {deviceName && (
                  <div className="mb-2.5 flex items-center gap-2 text-xs font-medium text-[#111216]">
                    <Smartphone className="h-3.5 w-3.5 text-[#5a606e]" aria-hidden="true" />
                    <span className="truncate">{deviceName}</span>
                  </div>
                )}

                {isBusy && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <span className="flex items-center gap-2 font-medium text-[#111216]">
                        <Loader2
                          className="h-3.5 w-3.5 shrink-0 animate-spin text-[#b91c1c]"
                          aria-hidden="true"
                        />
                        <span>{STAGE_LABELS[stage]}</span>
                      </span>
                      {(stage === "downloading" || stage === "installing") && (
                        <span className="font-mono-tabular shrink-0 font-semibold text-[#111216]">
                          {totalBytes > 0
                            ? `${progress}% · ${formatMegabytes(transferredBytes)} / ${formatMegabytes(totalBytes)}`
                            : transferredBytes > 0
                            ? formatMegabytes(transferredBytes)
                            : `${progress}%`}
                        </span>
                      )}
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-[#e2e4ea]">
                      <div
                        className="h-full bg-[#b91c1c] transition-all duration-150"
                        style={{
                          width:
                            stage === "downloading" || stage === "installing"
                              ? `${Math.max(4, progress)}%`
                              : "20%",
                        }}
                      />
                    </div>
                  </div>
                )}

                {stage === "success" && (
                  <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900">
                    <CheckCircle2
                      className="mt-0.5 h-4 w-4 shrink-0 text-[#16a34a]"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="font-semibold">{STAGE_LABELS.success}</p>
                      <p className="mt-0.5 text-emerald-800">
                        {build.project_name} v{build.version_name} ({formatMegabytes(totalBytes)})
                        siap dibuka di {deviceName || "perangkat Anda"}.
                      </p>
                    </div>
                  </div>
                )}

                {stage === "error" && errorMessage && (
                  <div className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 p-3.5 text-xs leading-relaxed text-red-800">
                    <AlertTriangle
                      className="mt-0.5 h-4 w-4 shrink-0 text-[#dc2626]"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="font-semibold text-[#dc2626]">Gagal memasang via USB</p>
                      <p className="mt-0.5">{errorMessage}</p>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={onClose}
                disabled={isBusy}
                className="rounded-xl border border-[#e2e4ea] bg-white px-4 py-2 text-xs font-semibold text-[#111216] whitespace-nowrap hover:bg-[#f4f5f7] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {stage === "success" ? "Selesai" : "Batal"}
              </button>

              {stage !== "success" && (
                <button
                  type="button"
                  onClick={handleStartInstall}
                  disabled={isBusy}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#b91c1c] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap transition-transform active:scale-[0.98] hover:bg-[#991b1b] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Usb className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {isBusy
                      ? "Memproses..."
                      : stage === "error"
                      ? "Coba Hubungkan Ulang"
                      : "Hubungkan HP & Pasang APK"}
                  </span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
