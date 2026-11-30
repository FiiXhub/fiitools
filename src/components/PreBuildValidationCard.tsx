import React from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import type { ValidationCheck } from "../lib/projectValidator";

interface PreBuildValidationCardProps {
  loading?: boolean;
  loadingLabel?: string;
  canBuild: boolean;
  status: "ready" | "warning" | "blocked";
  title?: string;
  summary: string;
  metadataItems?: string[];
  checks: ValidationCheck[];
  redirectLabel?: string;
  onRedirectAction?: () => void;
}

export const PreBuildValidationCard: React.FC<PreBuildValidationCardProps> = ({
  loading = false,
  loadingLabel = "Memeriksa struktur proyek, Gradle, AndroidManifest & kelengkapan berkas...",
  canBuild,
  status,
  summary,
  metadataItems = [],
  checks,
  redirectLabel,
  onRedirectAction,
}) => {
  if (loading) {
    return (
      <div className="flex items-center gap-2.5 rounded-2xl border border-[#e2e4ea] bg-[#f8f9fb] p-4 text-xs font-medium text-[#111216]">
        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#b91c1c]" aria-hidden="true" />
        <span>{loadingLabel}</span>
      </div>
    );
  }

  const headerContainerClass =
    status === "blocked" || !canBuild
      ? "border-red-200 bg-red-50/70"
      : status === "warning"
      ? "border-amber-200 bg-amber-50/70"
      : "border-emerald-200 bg-emerald-50/60";

  const statusHeading =
    status === "blocked" || !canBuild
      ? "Tidak Bisa Di-build — Perbaiki Masalah Berikut"
      : status === "warning"
      ? "Siap Build dengan Catatan Penting"
      : "Validasi Lulus · Siap Dikompilasi ke .APK";

  const statusHeadingColor =
    status === "blocked" || !canBuild
      ? "text-[#b91c1c]"
      : status === "warning"
      ? "text-amber-800"
      : "text-emerald-800";

  const errorCount = checks.filter((c) => c.severity === "error").length;
  const warnCount = checks.filter((c) => c.severity === "warn").length;

  return (
    <div className="space-y-3 rounded-2xl border border-[#e2e4ea] bg-[#f8f9fb] p-4">
      <div className={`rounded-xl border p-3.5 ${headerContainerClass}`}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-start gap-2.5 min-w-0">
            {status === "blocked" || !canBuild ? (
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#dc2626]" aria-hidden="true" />
            ) : status === "warning" ? (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            ) : (
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#16a34a]" aria-hidden="true" />
            )}
            <div className="min-w-0">
              <p className={`text-xs font-bold ${statusHeadingColor}`}>{statusHeading}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-[#111216]">{summary}</p>
            </div>
          </div>

          <span className="font-mono-tabular shrink-0 text-[11px] font-semibold text-[#5a606e]">
            {errorCount > 0
              ? `${errorCount} error`
              : warnCount > 0
              ? `${warnCount} peringatan`
              : `${checks.length} pemeriksaan lulus`}
          </span>
        </div>

        {metadataItems.length > 0 && (
          <p className="font-mono-tabular mt-2 border-t border-black/5 pt-2 text-[11px] text-[#5a606e]">
            {metadataItems.join(" · ")}
          </p>
        )}

        {redirectLabel && onRedirectAction && (
          <div className="mt-3">
            <button
              type="button"
              onClick={onRedirectAction}
              className="bento-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold"
            >
              <span>{redirectLabel}</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {checks.length > 0 && (
        <ul className="space-y-2">
          {checks.map((check) => {
            const isError = check.severity === "error";
            const isWarn = check.severity === "warn";
            return (
              <li
                key={check.id}
                className="rounded-xl border border-[#e2e4ea] bg-white p-3 text-xs"
              >
                <div className="flex items-start gap-2">
                  {isError ? (
                    <XCircle
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#dc2626]"
                      aria-hidden="true"
                    />
                  ) : isWarn ? (
                    <AlertTriangle
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600"
                      aria-hidden="true"
                    />
                  ) : (
                    <CheckCircle2
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#16a34a]"
                      aria-hidden="true"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#111216]">{check.label}</span>
                      <span
                        className={`font-mono-tabular text-[10px] font-bold uppercase ${
                          isError
                            ? "text-[#dc2626]"
                            : isWarn
                            ? "text-amber-700"
                            : "text-[#16a34a]"
                        }`}
                      >
                        {isError ? "Wajib Diperbaiki" : isWarn ? "Peringatan" : "Valid"}
                      </span>
                    </div>
                    <p className="mt-1 leading-relaxed text-[#5a606e]">{check.message}</p>
                    {check.solution && (
                      <div className="mt-2 rounded-lg border border-[#e2e4ea] bg-[#f8f9fb] px-2.5 py-2 text-[11px] leading-relaxed text-[#111216]">
                        <span className="font-semibold text-[#b91c1c]">Solusi Perbaikan: </span>
                        <span>{check.solution}</span>
                      </div>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
