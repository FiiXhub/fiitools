import React, { useMemo, useState } from "react";
import {
  AlertCircle,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Filter,
  Loader2,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { isExeBuild, type BuildRecord } from "../types/build";

interface LogInspectorBentoProps {
  build: BuildRecord | null;
  title?: string;
  subtitle?: string;
  emptyMessage?: string;
  onOpenQr?: (build: BuildRecord) => void;
  onSyncBuild?: (build: BuildRecord) => void;
  onCancelBuild?: (build: BuildRecord) => void;
  onDownloadBuild?: (build: BuildRecord) => void;
  busyBuildId?: string | null;
}

function sanitizeArchiveName(inputPath: string): string {
  const clean = (inputPath || "").split("?")[0];
  const fileOnly = clean.split("/").pop() || "archive.zip";
  return fileOnly.replace(/^\d{10,}-[a-f0-9-]{6,}-/i, "") || fileOnly;
}

function formatArtifactName(build: BuildRecord): string {
  const exe = isExeBuild(build);
  if (build.output_apk_url) {
    const tail = build.output_apk_url.split("?")[0].split("/").pop();
    if (tail && (tail.toLowerCase().endsWith(".apk") || tail.toLowerCase().endsWith(".exe"))) {
      return tail;
    }
  }
  const slug =
    String(build.project_name || "app")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "app";
  return exe
    ? `${slug}-${build.version_name || "1.0.0"}-win-portable.exe`
    : `${slug}-${build.version_name || "1.0.0"}-${build.build_type || "debug"}.apk`;
}

function formatSourceKind(sourceType?: string): string {
  const st = (sourceType || "").toLowerCase();
  if (st === "exe_zip") return "Build File .EXE Langsung (Electron Portable)";
  if (st === "exe_web_url") return "Web ke .EXE (URL Live)";
  if (st === "exe_web_github") return "Web ke .EXE (Repo GitHub)";
  if (st === "exe_web_html") return "Web ke .EXE (Kode HTML)";
  if (st === "exe_web_zip") return "Web ke .EXE (Arsip ZIP)";
  if (st === "web_url" || st === "url") return "Web ke .APK (URL Live)";
  if (st === "web_github" || st === "github") return "Web ke .APK (Repo GitHub)";
  if (st === "web_html" || st === "html") return "Web ke .APK (Kode HTML)";
  if (st === "web_zip" || st === "zip") return "Web ke .APK (Arsip ZIP)";
  return "Build File .APK Langsung (Gradle)";
}

function formatStatusLabel(status: BuildRecord["status"], isExe: boolean): string {
  const ext = isExe ? "EXE" : "APK";
  if (status === "success") return `Sukses · ${ext} Siap Diunduh`;
  if (status === "building") return "Sedang Dikompilasi di Server Fii";
  if (status === "failed") return "Kompilasi Gagal";
  return "Dalam Antrean Server Fii";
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

function classifyLogLine(line: string): "error" | "warn" | "ok" | "header" | "normal" {
  const trimmed = line.trim();
  if (
    /ERESOLVE|ERR_ELECTRON|electron-builder.*error|Cannot find module|npm ERR!|FAILURE:|Execution failed|> Task .* FAILED|npm error|ERROR:|Exception:|e:\s|could not resolve|Conflicting peer|tidak ditemukan|gagal/i.test(
      trimmed
    )
  ) {
    return "error";
  }
  if (/warn|warning|dibatalkan|--legacy-peer-deps|signtool/i.test(trimmed)) {
    return "warn";
  }
  if (/BUILD SUCCESSFUL|sukses|siap diunduh|ditemukan|selesai|Electron Portable/i.test(trimmed)) {
    return "ok";
  }
  if (
    /^(Referensi Build|Proyek|Pipeline Mode|Tugas Gradle|Target Windows|Tugas Electron|Arsip Masukan|Status|Berkas APK|Berkas EXE|Pembaruan Akhir)\s*:/.test(
      trimmed
    )
  ) {
    return "header";
  }
  return "normal";
}

/**
 * Redacts internal cloud storage endpoints, internal bucket UUID paths, runner URLs,
 * and credentials so logs remain safe to view and share.
 */
export function sanitizeBuildLogText(raw: string): string {
  return raw
    .replace(/https?:\/\/[a-z0-9-]+\.supabase\.co[^\s"')]+/gi, "[Cloud Fii Storage]")
    .replace(/https?:\/\/api\.github\.com[^\s"')]+/gi, "[Server Fii]")
    .replace(/https?:\/\/(?:www\.)?github\.com\/[^/\s]+\/[^/\s]+\/actions\/runs\/[^\s"')]+/gi, "[Server Fii Build Log]")
    .replace(/GitHub Actions/gi, "Server Fii")
    .replace(/GitHub Run/gi, "Proses Server Fii")
    .replace(/Supabase Storage/gi, "Cloud Fii Storage")
    .replace(/Supabase/gi, "Cloud Fii")
    .replace(/uploads\/[a-f0-9-]{8,}\//gi, "")
    .replace(/(?:Bearer|ghp_|gho_|ghs_|github_pat_|sk_[a-z0-9_]+)[a-zA-Z0-9._-]+/gi, "[REDACTED_TOKEN]");
}

export const LogInspectorBento: React.FC<LogInspectorBentoProps> = ({
  build,
  title = "Inspeksi Log & Jejak Build",
  subtitle,
  emptyMessage = "Pilih baris build di atas untuk memeriksa tahapan kompilasi Gradle dan rincian log yang aman.",
  onOpenQr,
  onSyncBuild,
  onCancelBuild,
  onDownloadBuild,
  busyBuildId = null,
}) => {
  const [copied, setCopied] = useState(false);
  const [errorsOnly, setErrorsOnly] = useState(false);

  const isExe = Boolean(build && isExeBuild(build));

  const safeTrace = useMemo(() => {
    if (!build) return "";

    const exe = isExeBuild(build);
    const artifactName = formatArtifactName(build);
    const archiveName = sanitizeArchiveName(build.input_file_path || "");
    const refCode = String(build.id || "").slice(0, 8).toUpperCase();

    const headerLines = [
      `Referensi Build : #${refCode}`,
      `Proyek          : ${build.project_name || "Proyek"} (v${build.version_name || "1.0.0"})`,
      `Pipeline Mode   : ${formatSourceKind(build.source_type)}`,
      exe
        ? `Target Windows  : Electron Portable (win-x64 .exe)`
        : `Tugas Gradle    : ./gradlew assemble${build.build_type === "release" ? "Release" : "Debug"}`,
      `Arsip Masukan   : ${archiveName}`,
      `Status          : ${formatStatusLabel(build.status, exe)}`,
      `${exe ? "Berkas EXE" : "Berkas APK"}      : ${
        build.status === "success" && build.output_apk_url
          ? `${artifactName} (Tersimpan terenkripsi di Cloud Fii, siap diunduh)`
          : build.status === "failed"
          ? "Tidak dihasilkan karena proses build gagal"
          : "Sedang diproses oleh Server Fii"
      }`,
      `Pembaruan Akhir : ${formatTimestampId(build.updated_at)}`,
    ];

    if (build.error_log && build.error_log.trim()) {
      const cleanedError = sanitizeBuildLogText(build.error_log.trim());
      return `${headerLines.join("\n")}\n\nCatatan Server Fii & Diagnostik:\n${cleanedError}`;
    }

    const stageSummary = exe
      ? build.status === "success"
        ? "Seluruh tahap validasi arsip, kompilasi Node 22, dan pengemasan Electron Portable (.exe) selesai di Server Fii tanpa error."
        : build.status === "building"
        ? "Server Fii Windows sedang mengemas Electron Portable x64 (.exe)..."
        : build.status === "failed"
        ? "Pengemasan Electron terhenti di Server Fii Windows. Periksa package.json, script build, atau file entry Electron."
        : "Menunggu giliran antrean eksekusi pada Server Fii Windows."
      : build.status === "success"
      ? "Seluruh tahap validasi arsip, kompilasi JDK 21, dan penandatanganan APK selesai di Server Fii tanpa error."
      : build.status === "building"
      ? "Server Fii JDK 21 sedang mengeksekusi kompilasi Gradle dan mengemas berkas .apk..."
      : build.status === "failed"
      ? "Kompilasi terhenti di Server Fii. Periksa struktur build.gradle / dependensi proyek Anda."
      : "Menunggu giliran antrean eksekusi pada Server Fii.";

    return `${headerLines.join("\n")}\n\nRingkasan Eksekusi:\n${stageSummary}`;
  }, [build]);

  const parsedLines = useMemo(() => {
    if (!safeTrace) return [];
    return safeTrace.split("\n").map((line, index) => ({
      index,
      text: line,
      kind: classifyLogLine(line),
    }));
  }, [safeTrace]);

  const criticalCount = useMemo(
    () => parsedLines.filter((l) => l.kind === "error").length,
    [parsedLines]
  );

  const visibleLines = useMemo(() => {
    if (!errorsOnly || criticalCount === 0) return parsedLines;
    return parsedLines.filter((l) => l.kind === "header" || l.kind === "error" || l.kind === "warn");
  }, [criticalCount, errorsOnly, parsedLines]);

  const handleCopyLog = () => {
    if (!safeTrace) return;
    navigator.clipboard.writeText(safeTrace);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const canDownload = Boolean(
    build && build.status === "success" && isSafeDownloadUrl(build.output_apk_url)
  );
  const isActiveJob = Boolean(build && (build.status === "queued" || build.status === "building"));
  const isBusy = Boolean(build && busyBuildId === build.id);

  const stages = useMemo(() => {
    if (!build) return [];
    const s = build.status;
    const exe = isExeBuild(build);
    return [
      { label: "Validasi Arsip", state: "done" as const },
      {
        label: "Antrean Server Fii",
        state: s === "queued" ? ("active" as const) : ("done" as const),
      },
      {
        label: exe ? "Kompilasi Electron" : "Kompilasi Gradle",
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
        label: exe ? "EXE Siap Unduh" : "APK Siap Unduh",
        state: s === "success" ? ("done" as const) : s === "failed" ? ("failed" as const) : ("pending" as const),
      },
    ];
  }, [build]);

  return (
    <section
      aria-labelledby="inspector-bento-heading"
      className="bento-card min-w-0 p-4 sm:p-6 lg:col-span-12"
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
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#16a34a]">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Log Tersanitasi</span>
            </span>
            <span className="text-[#cfd4de]" aria-hidden="true">·</span>
            <span className="font-mono-tabular text-xs font-semibold text-[#5a606e]">
              #{build.id.slice(0, 8).toUpperCase()}
            </span>

            {criticalCount > 0 && (
              <button
                type="button"
                onClick={() => setErrorsOnly((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                  errorsOnly
                    ? "border-[#b91c1c] bg-red-50 text-[#b91c1c]"
                    : "border-[#e2e4ea] bg-white text-[#111216] hover:bg-[#f8f9fb]"
                }`}
              >
                <Filter className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {errorsOnly ? "Tampilkan Semua" : `Fokus Error (${criticalCount})`}
                </span>
              </button>
            )}

            {isActiveJob && onSyncBuild && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onSyncBuild(build)}
                className="bento-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold whitespace-nowrap disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isBusy ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
                <span>Sync Status</span>
              </button>
            )}

            {isActiveJob && onCancelBuild && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onCancelBuild(build)}
                className="bento-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#dc2626] hover:bg-red-50 whitespace-nowrap disabled:opacity-50"
              >
                <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Batalkan</span>
              </button>
            )}

            {canDownload && build.output_apk_url && (
              <>
                {!isExe && onOpenQr && (
                  <button
                    type="button"
                    onClick={() => onOpenQr(build)}
                    className="bento-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold whitespace-nowrap"
                  >
                    <QrCode className="h-3.5 w-3.5 text-[#b91c1c]" aria-hidden="true" />
                    <span>QR HP</span>
                  </button>
                )}

                {onDownloadBuild ? (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => onDownloadBuild(build)}
                    className="bento-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                  >
                    {isBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>{isExe ? "Unduh .EXE" : "Unduh .APK"}</span>
                  </button>
                ) : (
                  <a
                    href={build.output_apk_url}
                    download
                    className="bento-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isExe ? "Unduh .EXE" : "Unduh .APK"}</span>
                  </a>
                )}
              </>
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

          <pre className="font-mono-tabular max-h-80 overflow-auto rounded-2xl border border-[#1f2430] bg-[#0f172a] p-4 text-xs leading-relaxed text-[#e2e8f0]">
            {visibleLines.map((line) => (
              <span
                key={line.index}
                className={`block whitespace-pre-wrap break-words ${
                  line.kind === "error"
                    ? "rounded bg-red-950/60 px-1.5 py-0.5 text-red-300 font-semibold"
                    : line.kind === "warn"
                    ? "text-amber-300"
                    : line.kind === "ok"
                    ? "text-emerald-300"
                    : line.kind === "header"
                    ? "text-slate-300"
                    : "text-slate-200"
                }`}
              >
                {line.text || " "}
              </span>
            ))}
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
