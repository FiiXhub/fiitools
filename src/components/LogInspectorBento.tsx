import React, { useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Loader2,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import type { BuildRecord } from "../types/build";

interface LogInspectorBentoProps {
  build: BuildRecord | null;
  title?: string;
  subtitle?: string;
  emptyMessage?: string;
}

function sanitizeArchiveName(inputPath: string): string {
  const clean = (inputPath || "").split("?")[0];
  const fileOnly = clean.split("/").pop() || "archive.zip";
  return fileOnly.replace(/^\d{10,}-[a-f0-9-]{6,}-/i, "") || fileOnly;
}

function formatApkArtifactName(build: BuildRecord): string {
  if (build.output_apk_url) {
    const tail = build.output_apk_url.split("?")[0].split("/").pop();
    if (tail && tail.toLowerCase().endsWith(".apk")) {
      return tail;
    }
  }
  const slug =
    build.project_name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "app";
  return `${slug}-${build.version_name}-${build.build_type}.apk`;
}

function formatSourceKind(sourceType?: string): string {
  const st = (sourceType || "").toLowerCase();
  if (st === "web_url" || st === "url") return "Web ke .APK (URL Live)";
  if (st === "web_github" || st === "github") return "Web ke .APK (Repo GitHub)";
  if (st === "web_html" || st === "html") return "Web ke .APK (Kode HTML)";
  if (st === "web_zip" || st === "zip") return "Web ke .APK (Arsip ZIP)";
  return "Build File .APK Langsung (Gradle)";
}

function formatStatusLabel(status: BuildRecord["status"]): string {
  if (status === "success") return "Sukses · APK Siap Diunduh";
  if (status === "building") return "Sedang Dikompilasi di Runner Cloud";
  if (status === "failed") return "Kompilasi Gagal";
  return "Dalam Antrean Build";
}

function formatTimestampId(iso: string): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function isSafeDownloadUrl(url: string | null): boolean {
  if (!url) return false;
  return url.startsWith("https://") || url.startsWith("http://") || url.startsWith("/api/");
}

/**
 * Redacts internal cloud storage endpoints, internal bucket UUID paths, runner URLs,
 * and credentials so logs remain safe to view and share.
 */
export function sanitizeBuildLogText(raw: string): string {
  return raw
    .replace(/https?:\/\/[a-z0-9-]+\.supabase\.co[^\s"')]+/gi, "[FiiTools Cloud Storage]")
    .replace(/https?:\/\/api\.github\.com[^\s"')]+/gi, "[FiiTools CI Runner]")
    .replace(/uploads\/[a-f0-9-]{8,}\//gi, "")
    .replace(/(?:Bearer|ghp_|gho_|ghs_|github_pat_|sk_[a-z0-9_]+)[a-zA-Z0-9._-]+/gi, "[REDACTED_TOKEN]");
}

export const LogInspectorBento: React.FC<LogInspectorBentoProps> = ({
  build,
  title = "Inspeksi Log & Jejak Build",
  subtitle,
  emptyMessage = "Pilih baris build di atas untuk memeriksa tahapan kompilasi Gradle dan rincian log yang aman.",
}) => {
  const [copied, setCopied] = useState(false);

  const safeTrace = useMemo(() => {
    if (!build) return "";

    const apkName = formatApkArtifactName(build);
    const archiveName = sanitizeArchiveName(build.input_file_path);
    const gradleTask = `./gradlew assemble${build.build_type === "release" ? "Release" : "Debug"}`;
    const refCode = build.id.slice(0, 8).toUpperCase();

    const headerLines = [
      `Referensi Build : #${refCode}`,
      `Proyek          : ${build.project_name} (v${build.version_name})`,
      `Pipeline Mode   : ${formatSourceKind(build.source_type)}`,
      `Tugas Gradle    : ${gradleTask}`,
      `Arsip Masukan   : ${archiveName}`,
      `Status          : ${formatStatusLabel(build.status)}`,
      `Berkas APK      : ${
        build.status === "success" && build.output_apk_url
          ? `${apkName} (Tersimpan terenkripsi, siap diunduh)`
          : build.status === "failed"
          ? "Tidak dihasilkan karena proses build gagal"
          : "Sedang diproses oleh runner cloud"
      }`,
      `Pembaruan Akhir : ${formatTimestampId(build.updated_at)}`,
    ];

    if (build.error_log && build.error_log.trim()) {
      const cleanedError = sanitizeBuildLogText(build.error_log.trim());
      return `${headerLines.join("\n")}\n\nCatatan Runner & Diagnostik:\n${cleanedError}`;
    }

    const stageSummary =
      build.status === "success"
        ? "Seluruh tahap validasi arsip, kompilasi JDK 21, dan penandatanganan APK selesai tanpa error."
        : build.status === "building"
        ? "Runner JDK 21 sedang mengeksekusi kompilasi Gradle dan mengemas berkas .apk..."
        : build.status === "failed"
        ? "Kompilasi terhenti di runner cloud. Periksa struktur build.gradle / dependensi proyek Anda."
        : "Menunggu giliran antrean eksekusi pada runner FiiTools Cloud.";

    return `${headerLines.join("\n")}\n\nRingkasan Eksekusi:\n${stageSummary}`;
  }, [build]);

  const handleCopyLog = () => {
    if (!safeTrace) return;
    navigator.clipboard.writeText(safeTrace);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const canDownload = Boolean(
    build && build.status === "success" && isSafeDownloadUrl(build.output_apk_url)
  );

  const stages = useMemo(() => {
    if (!build) return [];
    const s = build.status;
    return [
      { label: "Validasi Arsip", state: "done" as const },
      {
        label: "Antrean Cloud",
        state: s === "queued" ? ("active" as const) : ("done" as const),
      },
      {
        label: "Kompilasi Gradle",
        state:
          s === "queued"
            ? ("pending" as const)
            : s === "building"
            ? ("active" as const)
            : s === "failed"
            ? ("failed" as const)
            : ("done" as const),
      },
      {
        label: "APK Siap Unduh",
        state: s === "success" ? ("done" as const) : s === "failed" ? ("failed" as const) : ("pending" as const),
      },
    ];
  }, [build]);

  return (
    <section
      aria-labelledby="inspector-bento-heading"
      className="bento-card p-6 lg:col-span-12"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <Terminal className="h-4 w-4 text-[#b91c1c]" aria-hidden="true" />
            <h2 id="inspector-bento-heading" className="font-display text-base font-bold text-[#111216]">
              {title}
            </h2>
          </div>
          {subtitle && <p className="mt-0.5 text-xs text-[#5a606e]">{subtitle}</p>}
        </div>

        {build && (
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#16a34a]">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Log Tersanitasi</span>
            </span>
            <span className="text-[#cfd4de]" aria-hidden="true">·</span>
            <span className="font-mono-tabular text-xs font-semibold text-[#5a606e]">
              #{build.id.slice(0, 8).toUpperCase()}
            </span>

            {canDownload && build.output_apk_url && (
              <a
                href={build.output_apk_url}
                download
                className="bento-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Unduh .APK</span>
              </a>
            )}

            <button
              type="button"
              onClick={handleCopyLog}
              className="bento-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold whitespace-nowrap"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#16a34a]" aria-hidden="true" />
                  <span>Log Tersalin</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Salin Log</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>

      {build ? (
        <div className="mt-4 space-y-3">
          {/* 4-Step Pipeline Progress Strip */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {stages.map((stage, idx) => (
              <div
                key={stage.label}
                className="flex items-center justify-between gap-2 rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] px-3 py-2"
              >
                <span className="truncate text-xs font-medium text-[#111216]">
                  <span className="font-mono-tabular mr-1.5 text-[#5a606e]">0{idx + 1}.</span>
                  {stage.label}
                </span>
                {stage.state === "done" && (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#16a34a]" aria-hidden="true" />
                )}
                {stage.state === "active" && (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#d97706]" aria-hidden="true" />
                )}
                {stage.state === "failed" && (
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[#dc2626]" aria-hidden="true" />
                )}
                {stage.state === "pending" && (
                  <Clock className="h-3.5 w-3.5 shrink-0 text-[#8b92a1]" aria-hidden="true" />
                )}
              </div>
            ))}
          </div>

          <pre className="font-mono-tabular max-h-72 overflow-auto rounded-2xl border border-[#1f2430] bg-[#0f172a] p-4 text-xs leading-relaxed text-[#e2e8f0]">
            {safeTrace}
          </pre>
        </div>
      ) : (
        <div className="mt-4 rounded-2xl border border-[#e2e4ea] bg-[#f8f9fb] px-4 py-8 text-center text-xs text-[#5a606e]">
          {emptyMessage}
        </div>
      )}
    </section>
  );
};
