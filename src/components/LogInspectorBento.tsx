import React, { useState } from "react";
import { Check, Copy, Terminal } from "lucide-react";
import type { BuildRecord } from "../types/build";

interface LogInspectorBentoProps {
  build: BuildRecord | null;
  title?: string;
  subtitle?: string;
  emptyMessage?: string;
}

export const LogInspectorBento: React.FC<LogInspectorBentoProps> = ({
  build,
  title = "Inspeksi Log & Jejak Build",
  subtitle,
  emptyMessage = "Pilih baris build di atas untuk memeriksa detail proyek, ID antrean runner, dan ringkasan log kompilasi Gradle.",
}) => {
  const [copied, setCopied] = useState(false);

  const logText = build
    ? build.error_log ||
      [
        `Proyek       : ${build.project_name} (v${build.version_name})`,
        `Varian Task  : ./gradlew assemble${build.build_type === "release" ? "Release" : "Debug"}`,
        `Status       : ${build.status}`,
        `Input Path   : ${build.input_file_path}`,
        `GitHub Run   : ${build.github_run_id ?? "Menunggu runner GitHub Actions"}`,
        `Output APK   : ${build.output_apk_url ?? "Belum tersedia"}`,
        `Diperbarui   : ${build.updated_at}`,
      ].join("\n")
    : "";

  const handleCopyLog = () => {
    if (!logText) return;
    navigator.clipboard.writeText(logText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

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

        <div className="flex items-center gap-3">
          {build && (
            <span className="font-mono-tabular text-xs text-[#5a606e]">
              {build.id}
            </span>
          )}
          {build && (
            <button
              type="button"
              onClick={handleCopyLog}
              className="bento-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium whitespace-nowrap"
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
          )}
        </div>
      </div>

      {build ? (
        <pre className="font-mono-tabular mt-4 max-h-64 overflow-auto rounded-2xl border border-[#e2e4ea] bg-[#111216] p-4 text-xs leading-relaxed text-[#e5e7eb]">
          {logText}
        </pre>
      ) : (
        <div className="mt-4 rounded-2xl border border-[#e2e4ea] bg-[#f8f9fb] px-4 py-6 text-center text-xs text-[#5a606e]">
          {emptyMessage}
        </div>
      )}
    </section>
  );
};
