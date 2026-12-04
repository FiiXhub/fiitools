import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import QRCode from "qrcode";
import { Check, Copy, Download, QrCode, Smartphone, X } from "lucide-react";
import type { BuildRecord } from "../types/build";

interface ApkQrModalProps {
  build: BuildRecord | null;
  onClose: () => void;
}

export const ApkQrModal: React.FC<ApkQrModalProps> = ({ build, onClose }) => {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const downloadUrl = build?.output_apk_url
    ? build.output_apk_url.startsWith("/") && typeof window !== "undefined"
      ? `${window.location.origin}${build.output_apk_url}`
      : build.output_apk_url
    : "";

  useEffect(() => {
    if (!build || !downloadUrl) {
      setQrDataUrl(null);
      setQrError(null);
      return;
    }

    let cancelled = false;
    setQrError(null);
    QRCode.toDataURL(downloadUrl, {
      width: 240,
      margin: 1,
      errorCorrectionLevel: "M",
      color: {
        dark: "#111216",
        light: "#FFFFFF",
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) {
          setQrError("Gagal membuat QR Code untuk URL unduhan APK.");
          setQrDataUrl(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [build, downloadUrl]);

  useEffect(() => {
    if (!build) return;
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
  }, [build, onClose]);

  if (!build || typeof document === "undefined") return null;

  const handleCopyLink = () => {
    if (!downloadUrl) return;
    navigator.clipboard.writeText(downloadUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-[#111216]/55 p-4 backdrop-blur-xs overflow-y-auto overscroll-contain"
      role="dialog"
      aria-modal="true"
      aria-labelledby="apk-qr-modal-title"
      onClick={onClose}
    >
      <div
        className="my-auto w-full max-w-md rounded-3xl border border-[#e2e4ea] bg-white p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-50 text-[#b91c1c]">
              <QrCode className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id="apk-qr-modal-title" className="font-display text-lg font-bold text-[#111216]">
                Scan QR Pasang di HP Android
              </h2>
              <p className="font-mono-tabular mt-0.5 text-xs text-[#5a606e]">
                {build.project_name} · v{build.version_name} · {build.build_type}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog QR APK"
            className="rounded-lg p-1.5 text-[#5a606e] hover:bg-[#f4f5f7] hover:text-[#111216]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5 flex flex-col items-center justify-center rounded-2xl border border-[#e2e4ea] bg-[#f8f9fb] p-5">
          {qrError ? (
            <p className="text-xs font-medium text-[#dc2626]">{qrError}</p>
          ) : qrDataUrl ? (
            <div className="rounded-2xl border border-[#e2e4ea] bg-white p-3 shadow-xs">
              <img
                src={qrDataUrl}
                alt={`QR Code unduh APK ${build.project_name}`}
                className="h-52 w-52 object-contain"
              />
            </div>
          ) : (
            <div className="h-52 w-52 animate-pulse rounded-2xl bg-[#e2e4ea]" />
          )}

          <div className="mt-4 flex items-center gap-1.5 text-xs font-medium text-[#5a606e]">
            <Smartphone className="h-3.5 w-3.5 text-[#b91c1c]" aria-hidden="true" />
            <span>Arahkan kamera HP atau Google Lens ke QR untuk langsung mengunduh .apk</span>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={handleCopyLink}
            disabled={!downloadUrl}
            className="bento-btn-secondary inline-flex min-h-[42px] items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold disabled:opacity-50"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#16a34a]" aria-hidden="true" />
                <span>Tautan Tersalin</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Salin Link .APK</span>
              </>
            )}
          </button>

          {downloadUrl ? (
            <a
              href={downloadUrl}
              download
              className="bento-btn-primary inline-flex min-h-[42px] items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Unduh Langsung</span>
            </a>
          ) : (
            <button
              type="button"
              disabled
              className="bento-btn-primary inline-flex min-h-[42px] items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold opacity-50"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>APK Belum Siap</span>
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
