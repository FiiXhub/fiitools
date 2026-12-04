import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Loader2,
  Smartphone,
  Terminal,
  Usb,
  X,
} from "lucide-react";
import type { BuildRecord } from "../types/build";
import {
  classifyUsbInstallError,
  installApkViaUsb,
  isWebUsbSupported,
  type UsbInstallErrorDetail,
  type UsbInstallStage,
} from "../lib/usbInstaller";

interface UsbInstallModalProps {
  build: BuildRecord | null;
  onClose: () => void;
}

const STAGE_LABELS: Record<UsbInstallStage, string> = {
  idle: "Siap menghubungkan perangkat Android via USB.",
  selecting: "Pilih perangkat Android pada jendela browser...",
  connecting: "Mengambil alih antarmuka USB ADB...",
  authorizing: "Menunggu Anda menekan 'Allow' pada layar HP (maks. 45 detik)...",
  downloading: "Mengunduh arsip .apk dari penyimpanan cloud...",
  installing: "Mengirim & memasang APK ke perangkat Android...",
  success: "Aplikasi berhasil dipasang ke perangkat Android Anda.",
  error: "Pemasangan APK melalui USB gagal.",
};

const PIPELINE_STEPS = [
  { id: 1, label: "Pilih HP" },
  { id: 2, label: "Otorisasi USB" },
  { id: 3, label: "Unduh APK" },
  { id: 4, label: "Pasang" },
] as const;

function getCurrentStepIndex(stage: UsbInstallStage): number {
  switch (stage) {
    case "selecting":
    case "connecting":
      return 1;
    case "authorizing":
      return 2;
    case "downloading":
      return 3;
    case "installing":
    case "success":
      return 4;
    default:
      return 0;
  }
}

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
  const [errorDetail, setErrorDetail] = useState<UsbInstallErrorDetail | null>(null);
  const [copiedCmd, setCopiedCmd] = useState<"kill" | "install" | null>(null);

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
    setErrorDetail(null);
    setCopiedCmd(null);
    setAllowTest(build.build_type === "debug");
    setRequestDowngrade(false);
    setGrantRuntimePermissions(false);
  }, [build]);

  useEffect(() => {
    if (!build) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isBusy) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [build, isBusy, onClose]);

  if (!build || !build.output_apk_url || typeof document === "undefined") {
    return null;
  }

  const apkUrl = build.output_apk_url;
  const apkFileName =
    apkUrl.split("/").pop()?.split("?")[0] ||
    `${build.project_name}-${build.version_name}-${build.build_type}.apk`;
  const activeStep = getCurrentStepIndex(stage);

  const handleCopyCommand = (key: "kill" | "install", text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedCmd(key);
    setTimeout(() => setCopiedCmd(null), 1500);
  };

  const handleStartInstall = async () => {
    if (isBusy) return;
    setErrorDetail(null);
    setProgress(0);
    setTransferredBytes(0);
    setTotalBytes(0);

    try {
      await installApkViaUsb({
        apkUrl,
        allowTest: build.build_type === "release" ? false : allowTest,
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
      setErrorDetail(classifyUsbInstallError(err));
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="usb-install-modal-title"
      className="fixed inset-0 z-[120] flex items-center justify-center bg-[#111216]/55 p-4 backdrop-blur-xs overscroll-contain"
      onClick={() => {
        if (!isBusy) onClose();
      }}
    >
      <div
        className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-[#e2e4ea] bg-white p-6 shadow-xl"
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
                className="bento-btn-secondary px-4 py-2 text-xs font-semibold"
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
            {/* Alur 4 tahap yang selalu terlihat jelas */}
            <div className="grid grid-cols-4 gap-2 border-b border-[#e2e4ea] pb-4">
              {PIPELINE_STEPS.map((step) => {
                const isDone = stage === "success" || (activeStep > step.id && stage !== "error");
                const isCurrent = activeStep === step.id && isBusy;
                return (
                  <div key={step.id} className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`font-mono-tabular flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[11px] font-bold ${
                          isDone
                            ? "bg-[#16a34a] text-white"
                            : isCurrent
                            ? "bg-[#b91c1c] text-white"
                            : "border border-[#e2e4ea] bg-[#f8f9fb] text-[#5a606e]"
                        }`}
                      >
                        {isDone ? "✓" : step.id}
                      </span>
                      <span
                        className={`truncate text-[11px] font-semibold ${
                          isDone || isCurrent ? "text-[#111216]" : "text-[#5a606e]"
                        }`}
                      >
                        {step.label}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Panduan ringkas & akurat sebelum menghubungkan */}
            <div className="space-y-2.5 text-xs leading-relaxed text-[#5a606e]">
              <p className="font-semibold text-[#111216]">Alur Wajib Agar Port USB Tidak Terkunci:</p>
              <ol className="list-decimal space-y-1.5 pl-4">
                <li>
                  <strong className="text-[#111216]">Di HP Android:</strong> aktifkan{" "}
                  <strong className="text-[#111216]">USB Debugging</strong>, hubungkan kabel data,
                  dan pilih mode <strong className="text-[#111216]">File Transfer (MTP)</strong>.
                </li>
                <li>
                  <strong className="text-[#111216]">Di Komputer (Wajib):</strong> tutup{" "}
                  <strong className="text-[#111216]">
                    Android Studio, scrcpy, Samsung Smart Switch / DeX
                  </strong>
                  , lalu hentikan proses ADB komputer agar Chrome tidak bentrok:
                  <div className="mt-1.5 flex items-center justify-between gap-2 rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] px-3 py-1.5">
                    <code className="font-mono-tabular text-[11px] text-[#111216]">
                      adb kill-server
                    </code>
                    <button
                      type="button"
                      onClick={() => handleCopyCommand("kill", "adb kill-server")}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#b91c1c] hover:underline whitespace-nowrap"
                    >
                      {copiedCmd === "kill" ? (
                        <>
                          <Check className="h-3 w-3 text-[#16a34a]" aria-hidden="true" />
                          <span>Tersalin</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" aria-hidden="true" />
                          <span>Salin Perintah</span>
                        </>
                      )}
                    </button>
                  </div>
                </li>
                <li>
                  <strong className="text-[#111216]">Otorisasi Browser:</strong> saat klik tombol di
                  bawah, pilih perangkat Anda dan tekan{" "}
                  <strong className="text-[#111216]">Allow</strong> jika layar HP meminta izin kunci
                  RSA baru untuk browser.
                </li>
              </ol>
            </div>

            {/* Opsi instalasi ADB */}
            <div className="space-y-2 border-t border-[#e2e4ea] pt-4 text-xs text-[#5a606e]">
              {build.build_type === "release" ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[11px] font-medium text-emerald-900">
                  Mode Release / Produksi aktif: hanya memasang 1 berkas aplikasi <span className="font-mono-tabular">.apk</span> rilis ini tanpa flag debug/test-only maupun berkas tambahan.
                </div>
              ) : (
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
              )}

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

            {/* Status / Progres / Error terstruktur */}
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
                              : stage === "authorizing"
                              ? "35%"
                              : "18%",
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

                {stage === "error" && errorDetail && (
                  <div className="space-y-3">
                    <div className="rounded-2xl border border-red-200 bg-red-50 p-3.5 text-xs leading-relaxed text-red-900">
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle
                          className="mt-0.5 h-4 w-4 shrink-0 text-[#dc2626]"
                          aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-[#dc2626]">{errorDetail.title}</p>
                          <p className="mt-1 text-red-800">{errorDetail.message}</p>
                          <ol className="mt-2 list-decimal space-y-1 pl-4 text-red-900">
                            {errorDetail.steps.map((stepText, idx) => (
                              <li key={idx}>{stepText}</li>
                            ))}
                          </ol>
                        </div>
                      </div>
                    </div>

                    {errorDetail.kind === "busy" && (
                      <div className="rounded-2xl border border-[#e2e4ea] bg-[#f8f9fb] p-3.5 text-xs">
                        <div className="flex items-center gap-2 font-semibold text-[#111216]">
                          <Terminal className="h-3.5 w-3.5 text-[#5a606e]" aria-hidden="true" />
                          <span>Alternatif Cepat: Jika ADB Lokal Sudah Terhubung</span>
                        </div>
                        <p className="mt-1 text-[#5a606e]">
                          Bila driver Windows/Samsung atau Android Studio tetap menahan port USB,
                          unduh file `.apk` lalu pasang lewat terminal komputer Anda:
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <a
                            href={apkUrl}
                            download
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[#111216] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#b91c1c]"
                          >
                            <Download className="h-3 w-3" aria-hidden="true" />
                            <span>Unduh .apk</span>
                          </a>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyCommand(
                                "install",
                                `adb install -r ${build.build_type !== "release" && allowTest ? "-t " : ""}${requestDowngrade ? "-d " : ""}${grantRuntimePermissions ? "-g " : ""}"${apkFileName}"`
                              )
                            }
                            className="bento-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold"
                          >
                            {copiedCmd === "install" ? (
                              <>
                                <Check className="h-3 w-3 text-[#16a34a]" aria-hidden="true" />
                                <span>Perintah Tersalin</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" aria-hidden="true" />
                                <span>Salin `adb install`</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={onClose}
                disabled={isBusy}
                className="bento-btn-secondary px-4 py-2 text-xs font-semibold whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50"
              >
                {stage === "success" ? "Selesai" : "Batal"}
              </button>

              {stage !== "success" && (
                <button
                  type="button"
                  onClick={handleStartInstall}
                  disabled={isBusy}
                  className="bento-btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-60"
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
    </div>,
    document.body
  );
};
