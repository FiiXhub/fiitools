import React, { useRef, useState } from "react";
import { AlertCircle, FileArchive, Loader2, Upload } from "lucide-react";
import type { BuildRecord, BuildType } from "../types/build";
import {
  formatUploadErrorMessage,
  optimizeAndroidZipIfNeeded,
} from "../lib/zipOptimizer";

const MAX_BYTES = 250 * 1024 * 1024;

interface BuildUploadBentoProps {
  onBuildCreated: (build: BuildRecord) => void;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}

function uploadArchiveWithProgress(
  signedUrl: string,
  file: File,
  onProgress: (percent: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", signedUrl, true);
    xhr.setRequestHeader("Content-Type", file.type || "application/zip");
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
        return;
      }
      try {
        const parsed = JSON.parse(xhr.responseText);
        reject(new Error(parsed.error || `Upload gagal (${xhr.status})`));
      } catch {
        reject(new Error(`Upload gagal (${xhr.status})`));
      }
    };
    xhr.onerror = () => reject(new Error("Koneksi unggah arsip terputus."));
    xhr.send(file);
  });
}

export const BuildUploadBento: React.FC<BuildUploadBentoProps> = ({
  onBuildCreated,
  inputRef,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [projectName, setProjectName] = useState("");
  const [versionName, setVersionName] = useState("1.0.0");
  const [buildType, setBuildType] = useState<BuildType>("debug");
  const [createRelease, setCreateRelease] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStage, setUploadStage] = useState<string>("Mengunggah arsip ke Signed URL");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const validateAndPickFile = (file: File | null) => {
    setErrorMsg(null);
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".zip")) {
      setErrorMsg("Format ditolak. Hanya arsip proyek .zip yang diperbolehkan.");
      return;
    }
    if (file.size <= 0 || file.size > MAX_BYTES) {
      setErrorMsg("Ukuran arsip harus lebih dari 0 byte dan maksimal 250 MB.");
      return;
    }
    setSelectedFile(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!selectedFile) {
      setErrorMsg("Pilih file arsip .zip proyek Android terlebih dahulu.");
      return;
    }

    try {
      setSubmitting(true);
      setUploadProgress(0);
      setUploadStage("Menyiapkan arsip proyek...");

      let fileToUpload = selectedFile;
      if (selectedFile.size > 45 * 1024 * 1024) {
        setUploadStage("Memangkas cache build/ & .gradle/ sebelum unggah...");
        const opt = await optimizeAndroidZipIfNeeded(selectedFile);
        fileToUpload = opt.file;
        if (opt.wasOptimized) {
          const beforeMb = (opt.originalBytes / (1024 * 1024)).toFixed(1);
          const afterMb = (opt.finalBytes / (1024 * 1024)).toFixed(1);
          setUploadStage(`Arsip dirampingkan (${beforeMb} MB → ${afterMb} MB). Mengunggah...`);
        } else {
          setUploadStage("Mengunggah arsip ke Signed URL");
        }
      } else {
        setUploadStage("Mengunggah arsip ke Signed URL");
      }

      const signRes = await fetch("/api/builds/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: fileToUpload.name,
          fileSize: fileToUpload.size,
        }),
      });
      const signData = await signRes.json();
      if (!signRes.ok) {
        throw new Error(signData.error || "Gagal membuat Signed Upload URL.");
      }

      await uploadArchiveWithProgress(signData.signedUrl, fileToUpload, setUploadProgress);
      setUploadStage("Memicu GitHub Actions runner...");

      const triggerRes = await fetch("/api/builds/trigger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          project_name: projectName,
          version_name: versionName,
          build_type: buildType,
          input_file_path: signData.path,
          create_release: createRelease,
        }),
      });
      const triggerData = await triggerRes.json();
      if (!triggerRes.ok) {
        throw new Error(triggerData.error || "Gagal memicu pipeline build.");
      }

      onBuildCreated(triggerData.build as BuildRecord);
      setProjectName("");
      setSelectedFile(null);
      setUploadProgress(0);
      if (fileInputRef.current) fileInputRef.current.value = "";
    } catch (err) {
      const raw = err instanceof Error ? err.message : "Terjadi kegagalan saat memproses build.";
      setErrorMsg(formatUploadErrorMessage(raw));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      id="upload-bento"
      aria-labelledby="upload-bento-heading"
      className="bento-card p-6 lg:col-span-5"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="upload-bento-heading" className="font-display text-lg font-bold text-[#111216]">
            Konfigurasi & Unggah Proyek
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-[#5a606e]">
            Unggah langsung ke <span className="font-mono-tabular">build-inputs</span> · Cache{" "}
            <span className="font-mono-tabular">.gradle/</span> &amp;{" "}
            <span className="font-mono-tabular">build/</span> dipangkas otomatis bila &gt; 45 MB
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="mt-5 space-y-4">
        <div>
          <label htmlFor="project-name-input" className="block text-xs font-semibold text-[#111216]">
            Nama Proyek
          </label>
          <input
            id="project-name-input"
            ref={inputRef}
            type="text"
            required
            minLength={2}
            maxLength={64}
            value={projectName}
            onChange={(e) => setProjectName(e.target.value)}
            placeholder="Misal: FiiTools Companion"
            className="mt-1.5 w-full rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] px-3.5 py-2.5 text-sm text-[#111216] placeholder:text-[#8b92a1] focus:border-[#b91c1c] focus:bg-white focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="version-input" className="block text-xs font-semibold text-[#111216]">
              Version Name
            </label>
            <input
              id="version-input"
              type="text"
              required
              maxLength={32}
              value={versionName}
              onChange={(e) => setVersionName(e.target.value)}
              placeholder="1.0.0"
              className="font-mono-tabular mt-1.5 w-full rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] px-3.5 py-2.5 text-sm text-[#111216] focus:border-[#b91c1c] focus:bg-white focus:outline-none"
            />
          </div>

          <div>
            <span className="block text-xs font-semibold text-[#111216]">Varian Gradle</span>
            <div className="mt-1.5 grid grid-cols-2 rounded-xl bg-[#f4f5f7] p-1">
              {(["debug", "release"] as const).map((variant) => {
                const active = buildType === variant;
                return (
                  <button
                    key={variant}
                    type="button"
                    onClick={() => setBuildType(variant)}
                    className={`rounded-lg py-2 text-xs font-semibold capitalize whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-[#b91c1c] ${
                      active
                        ? "bg-white text-[#111216] shadow-xs"
                        : "text-[#5a606e] hover:text-[#111216]"
                    }`}
                  >
                    {variant}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            validateAndPickFile(e.dataTransfer.files?.[0] || null);
          }}
        >
          <label
            htmlFor="archive-upload-input"
            className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-4 py-6 text-center transition-colors ${
              dragActive
                ? "border-[#b91c1c] bg-red-50/40"
                : "border-[#cfd4de] bg-[#f8f9fb] hover:border-[#b91c1c]"
            }`}
          >
            <FileArchive className="h-6 w-6 text-[#b91c1c]" aria-hidden="true" />
            <span className="mt-2.5 text-sm font-semibold text-[#111216]">
              {selectedFile ? selectedFile.name : "Tarik & lepas atau pilih arsip .zip"}
            </span>
            <span className="font-mono-tabular mt-1 text-xs text-[#5a606e]">
              {selectedFile
                ? `${(selectedFile.size / (1024 * 1024)).toFixed(2)} MB · Siap diunggah`
                : "Berisi proyek Android (gradlew + build.gradle)"}
            </span>
            <input
              id="archive-upload-input"
              ref={fileInputRef}
              type="file"
              accept=".zip,application/zip"
              className="sr-only"
              onChange={(e) => validateAndPickFile(e.target.files?.[0] || null)}
            />
          </label>
        </div>

        <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[#5a606e]">
          <input
            type="checkbox"
            checked={createRelease}
            onChange={(e) => setCreateRelease(e.target.checked)}
            className="h-4 w-4 rounded border-[#cfd4de] accent-[#b91c1c]"
          />
          <span>Terbitkan file .apk ke GitHub Releases setelah build sukses</span>
        </label>

        {submitting && (
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#5a606e]">
              <span className="truncate">{uploadStage}</span>
              <span className="font-mono-tabular shrink-0 text-[#111216]">{uploadProgress}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-[#e2e4ea]">
              <div
                className="h-full bg-[#b91c1c] transition-all duration-150"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-[#dc2626]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="bento-btn-primary flex w-full items-center justify-center gap-2 px-4 py-3 text-sm font-semibold whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b91c1c]"
        >
          {submitting ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Upload className="h-4 w-4" aria-hidden="true" />
          )}
          <span>{submitting ? "Mengunggah & Memicu Runner..." : "Unggah & Jalankan Build APK"}</span>
        </button>
      </form>
    </section>
  );
};
