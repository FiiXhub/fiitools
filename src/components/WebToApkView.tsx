import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Code2,
  Eye,
  FileArchive,
  FileCode2,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Loader2,
  Monitor,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Upload,
} from "lucide-react";
import type { BuildRecord, BuildType } from "../types/build";
import { formatUploadErrorMessage, uploadProjectArchive } from "../lib/zipOptimizer";
import {
  DEFAULT_HTML_TEMPLATE,
  analyzeWebsiteZip,
  generateWebToApkArchive,
  renderDefaultIconPreviewDataUrl,
  suggestPackageId,
  validateAppName,
  validatePackageId,
  validateVersionName,
  type AndroidPermissionsConfig,
  type ScreenOrientation,
  type WebSourceMode,
  type WebViewFeaturesConfig,
  type ZipAnalysisResult,
} from "../lib/webToApkGenerator";

const MAX_WEBSITE_ZIP_BYTES = 200 * 1024 * 1024;

interface WebToApkViewProps {
  onBuildCreated: (build: BuildRecord) => void;
}

export const WebToApkView: React.FC<WebToApkViewProps> = ({ onBuildCreated }) => {
  const htmlFileInputRef = useRef<HTMLInputElement | null>(null);
  const zipFileInputRef = useRef<HTMLInputElement | null>(null);
  const iconFileInputRef = useRef<HTMLInputElement | null>(null);

  const [sourceMode, setSourceMode] = useState<WebSourceMode>("html");
  const [htmlCode, setHtmlCode] = useState<string>(DEFAULT_HTML_TEMPLATE);
  const [htmlFileName, setHtmlFileName] = useState<string | null>(null);
  const [htmlPaneMode, setHtmlPaneMode] = useState<"split" | "code" | "preview">("split");
  const [previewViewport, setPreviewViewport] = useState<"mobile" | "desktop">("mobile");

  const [websiteZipFile, setWebsiteZipFile] = useState<File | null>(null);
  const [zipAnalysis, setZipAnalysis] = useState<ZipAnalysisResult | null>(null);
  const [analyzingZip, setAnalyzingZip] = useState(false);
  const [zipDragActive, setZipDragActive] = useState(false);
  const [entryFile, setEntryFile] = useState<string>("index.html");

  const [appName, setAppName] = useState<string>("Aplikasi Web Saya");
  const [packageId, setPackageId] = useState<string>("id.web.fiitools.aplikasiwebsaya");
  const [packageTouched, setPackageTouched] = useState<boolean>(false);
  const [versionName, setVersionName] = useState<string>("1.0.0");
  const [versionCode, setVersionCode] = useState<number>(1);
  const [buildType, setBuildType] = useState<BuildType>("debug");
  const [createRelease, setCreateRelease] = useState<boolean>(false);

  const [iconFile, setIconFile] = useState<File | null>(null);
  const [iconPreviewUrl, setIconPreviewUrl] = useState<string>("");

  const [orientation, setOrientation] = useState<ScreenOrientation>("sensor");
  const [features, setFeatures] = useState<WebViewFeaturesConfig>({
    fullscreen: false,
    pullToRefresh: true,
    backNavigation: true,
    fileUpload: true,
    openExternalLinksExternally: true,
  });
  const [permissions, setPermissions] = useState<AndroidPermissionsConfig>({
    camera: false,
    location: false,
    microphone: false,
    storage: false,
  });

  const [submitting, setSubmitting] = useState<boolean>(false);
  const [stageText, setStageText] = useState<string>("Menyiapkan build...");
  const [progressPct, setProgressPct] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Render live icon preview (either uploaded image or default canvas badge)
  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;

    if (iconFile) {
      objectUrl = URL.createObjectURL(iconFile);
      setIconPreviewUrl(objectUrl);
    } else {
      renderDefaultIconPreviewDataUrl(appName)
        .then((url) => {
          if (active) setIconPreviewUrl(url);
        })
        .catch(() => {
          if (active) setIconPreviewUrl("");
        });
    }

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [iconFile, appName]);

  const appNameError = useMemo(() => validateAppName(appName), [appName]);
  const packageIdError = useMemo(() => validatePackageId(packageId), [packageId]);
  const versionNameError = useMemo(() => validateVersionName(versionName), [versionName]);

  const handleAppNameChange = (value: string) => {
    setAppName(value);
    if (!packageTouched) {
      setPackageId(suggestPackageId(value));
    }
  };

  const handleHtmlUpload = async (file: File | null) => {
    setErrorMsg(null);
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".html") && !lower.endsWith(".htm")) {
      setErrorMsg("Format ditolak. Pilih file berkekstensi .html atau .htm.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setErrorMsg("Ukuran file .html tunggal maksimal 10 MB.");
      return;
    }
    const content = await file.text();
    setHtmlCode(content);
    setHtmlFileName(file.name);
    if (appName === "Aplikasi Web Saya") {
      const base = file.name.replace(/\.(html?|HTML?)$/, "").replace(/[_-]+/g, " ").trim();
      if (base.length >= 2) {
        const titleCase = base.slice(0, 40);
        setAppName(titleCase);
        if (!packageTouched) {
          setPackageId(suggestPackageId(titleCase));
        }
      }
    }
  };

  const handlePickWebsiteZip = async (file: File | null) => {
    setErrorMsg(null);
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".zip")) {
      setErrorMsg("Format ditolak. Hanya arsip website .zip yang diperbolehkan.");
      return;
    }
    if (file.size <= 0 || file.size > MAX_WEBSITE_ZIP_BYTES) {
      setErrorMsg("Ukuran arsip .zip harus lebih dari 0 byte dan maksimal 200 MB.");
      return;
    }

    setWebsiteZipFile(file);
    setAnalyzingZip(true);
    setZipAnalysis(null);

    try {
      const result = await analyzeWebsiteZip(file);
      setZipAnalysis(result);
      if (result.entryFile) {
        setEntryFile(result.entryFile);
      }
      if (appName === "Aplikasi Web Saya") {
        const base = file.name.replace(/\.zip$/i, "").replace(/[_-]+/g, " ").trim();
        if (base.length >= 2) {
          const suggestedName = base.slice(0, 40);
          setAppName(suggestedName);
          if (!packageTouched) {
            setPackageId(suggestPackageId(suggestedName));
          }
        }
      }
    } finally {
      setAnalyzingZip(false);
    }
  };

  const handlePickIcon = (file: File | null) => {
    setErrorMsg(null);
    if (!file) return;
    if (!file.type.startsWith("image/") && !/\.(png|jpe?g|webp|svg)$/i.test(file.name)) {
      setErrorMsg("Ikon harus berupa berkas gambar (PNG, JPG, WebP, atau SVG).");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setErrorMsg("Ukuran gambar ikon maksimal 10 MB.");
      return;
    }
    setIconFile(file);
  };

  const sourceReady =
    sourceMode === "html"
      ? htmlCode.trim().length > 0
      : Boolean(websiteZipFile && !analyzingZip && zipAnalysis?.valid);

  const canSubmit =
    !submitting &&
    sourceReady &&
    !appNameError &&
    !packageIdError &&
    !versionNameError;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (appNameError) {
      setErrorMsg(appNameError);
      return;
    }
    if (packageIdError) {
      setErrorMsg(packageIdError);
      return;
    }
    if (versionNameError) {
      setErrorMsg(versionNameError);
      return;
    }
    if (!sourceReady) {
      setErrorMsg(
        sourceMode === "html"
          ? "Masukkan kode HTML atau unggah file .html terlebih dahulu."
          : zipAnalysis?.error || "Unggah arsip website .zip yang memuat index.html terlebih dahulu."
      );
      return;
    }

    try {
      setSubmitting(true);
      setProgressPct(8);
      setStageText("Mempersiapkan proyek Android WebView...");

      const synthesized = await generateWebToApkArchive(
        {
          sourceMode,
          htmlCode,
          websiteZipFile,
          entryFile,
          appName,
          packageId,
          versionName,
          versionCode,
          buildType,
          createRelease,
          iconFile,
          orientation,
          features,
          permissions,
        },
        (stage) => setStageText(stage)
      );

      setProgressPct(25);
      const inputFilePath = await uploadProjectArchive(
        synthesized.file,
        (uploadPct) => {
          setProgressPct(25 + Math.round(uploadPct * 0.65));
        },
        (stage) => setStageText(stage)
      );

      setProgressPct(94);
      setStageText("Memicu runner GitHub Actions untuk kompilasi APK...");

      const triggerRes = await fetch("/api/builds/trigger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          project_name: synthesized.ciProjectName,
          version_name: versionName.trim(),
          build_type: buildType,
          input_file_path: inputFilePath,
          create_release: createRelease,
        }),
      });
      const triggerData = await triggerRes.json();
      if (!triggerRes.ok) {
        throw new Error(triggerData.error || "Gagal memicu kompilasi APK.");
      }

      setProgressPct(100);
      onBuildCreated(triggerData.build as BuildRecord);
    } catch (err) {
      const raw = err instanceof Error ? err.message : "Gagal mengonversi website ke APK.";
      setErrorMsg(formatUploadErrorMessage(raw));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Top Overview & 2-Option Selector */}
      <section className="bento-card p-6 lg:col-span-12">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl">
            <p className="text-xs font-medium text-[#5a606e]">
              WebViewAssetLoader HTTPS · Gradle 8.11.1 + Kotlin 2.0 · Compile SDK 35
            </p>
            <h1 className="font-display mt-2 text-2xl font-bold tracking-tight text-[#111216] sm:text-3xl">
              Konversi Website menjadi Android .APK
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[#5a606e]">
              Pilih sumber kode HTML atau bundel statis <span className="font-mono-tabular">.zip</span>,
              atur identitas serta izin Android secara lengkap, lalu kompilasi langsung menjadi file
              <span className="font-mono-tabular"> .apk</span> siap unduh atau pasang via USB.
            </p>
          </div>

          {/* 2-Option Source Switcher */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:w-[480px] shrink-0">
            <button
              type="button"
              onClick={() => {
                setSourceMode("html");
                setErrorMsg(null);
              }}
              className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition-colors ${
                sourceMode === "html"
                  ? "border-[#b91c1c] bg-red-50/40"
                  : "border-[#e2e4ea] bg-[#f8f9fb] hover:border-[#cfd4de]"
              }`}
            >
              <div
                className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                  sourceMode === "html"
                    ? "bg-[#b91c1c] text-white"
                    : "border border-[#e2e4ea] bg-white text-[#111216]"
                }`}
              >
                <FileCode2 className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <span className="block text-xs font-bold text-[#111216]">1. Mode HTML</span>
                <span className="mt-0.5 block text-[11px] leading-snug text-[#5a606e]">
                  Editor kode langsung &amp; unggah file <span className="font-mono-tabular">.html</span>
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setSourceMode("zip");
                setErrorMsg(null);
              }}
              className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition-colors ${
                sourceMode === "zip"
                  ? "border-[#b91c1c] bg-red-50/40"
                  : "border-[#e2e4ea] bg-[#f8f9fb] hover:border-[#cfd4de]"
              }`}
            >
              <div
                className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                  sourceMode === "zip"
                    ? "bg-[#b91c1c] text-white"
                    : "border border-[#e2e4ea] bg-white text-[#111216]"
                }`}
              >
                <FileArchive className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <span className="block text-xs font-bold text-[#111216]">2. Mode FILE.ZIP</span>
                <span className="mt-0.5 block text-[11px] leading-snug text-[#5a606e]">
                  Bundel website (<span className="font-mono-tabular">index.html</span>, CSS, JS, aset)
                </span>
              </div>
            </button>
          </div>
        </div>
      </section>

      {/* Left Column: Source Input Workspace (HTML or ZIP) */}
      <section className="bento-card flex flex-col p-6 lg:col-span-7">
        {sourceMode === "html" ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-[#111216]">
                  Opsi 1: Editor HTML &amp; Unggah Berkas
                </h2>
                <p className="mt-0.5 text-xs text-[#5a606e]">
                  {htmlFileName
                    ? `Sumber file: ${htmlFileName} · ${(new Blob([htmlCode]).size / 1024).toFixed(1)} KB`
                    : `Editor aktif · ${(new Blob([htmlCode]).size / 1024).toFixed(1)} KB`}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="bento-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-xs font-semibold whitespace-nowrap">
                  <Upload className="h-3.5 w-3.5 text-[#b91c1c]" aria-hidden="true" />
                  <span>Unggah .html</span>
                  <input
                    ref={htmlFileInputRef}
                    type="file"
                    accept=".html,.htm,text/html"
                    className="sr-only"
                    onChange={(e) => handleHtmlUpload(e.target.files?.[0] || null)}
                  />
                </label>

                <button
                  type="button"
                  onClick={() => {
                    setHtmlCode(DEFAULT_HTML_TEMPLATE);
                    setHtmlFileName(null);
                  }}
                  className="bento-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Template Contoh</span>
                </button>
              </div>
            </div>

            {/* View Mode Controls */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-b border-[#e2e4ea] pb-3">
              <div className="inline-flex rounded-xl bg-[#f4f5f7] p-1">
                {(
                  [
                    { id: "split", label: "Split", icon: Layers },
                    { id: "code", label: "Kode HTML", icon: Code2 },
                    { id: "preview", label: "Pratinjau", icon: Eye },
                  ] as const
                ).map((m) => {
                  const Icon = m.icon;
                  const active = htmlPaneMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setHtmlPaneMode(m.id)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                        active
                          ? "bg-white text-[#111216] shadow-xs"
                          : "text-[#5a606e] hover:text-[#111216]"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>

              {htmlPaneMode !== "code" && (
                <div className="inline-flex rounded-xl bg-[#f4f5f7] p-1">
                  <button
                    type="button"
                    onClick={() => setPreviewViewport("mobile")}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                      previewViewport === "mobile"
                        ? "bg-white text-[#111216] shadow-xs"
                        : "text-[#5a606e]"
                    }`}
                  >
                    <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>HP</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewViewport("desktop")}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                      previewViewport === "desktop"
                        ? "bg-white text-[#111216] shadow-xs"
                        : "text-[#5a606e]"
                    }`}
                  >
                    <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Lebar</span>
                  </button>
                </div>
              )}
            </div>

            <div
              className={`mt-4 grid flex-1 gap-4 ${
                htmlPaneMode === "split" ? "grid-cols-1 xl:grid-cols-2" : "grid-cols-1"
              }`}
            >
              {htmlPaneMode !== "preview" && (
                <div className="flex flex-col">
                  <label htmlFor="web2apk-html-editor" className="sr-only">
                    Editor Kode HTML
                  </label>
                  <textarea
                    id="web2apk-html-editor"
                    value={htmlCode}
                    onChange={(e) => setHtmlCode(e.target.value)}
                    spellCheck={false}
                    placeholder="<!DOCTYPE html>..."
                    className="font-mono-tabular min-h-[460px] w-full flex-1 resize-y rounded-2xl border border-[#e2e4ea] bg-[#111216] p-4 text-xs leading-relaxed text-[#e5e7eb] focus:border-[#b91c1c] focus:outline-none"
                  />
                </div>
              )}

              {htmlPaneMode !== "code" && (
                <div className="flex min-h-[460px] flex-col items-center justify-center rounded-2xl border border-[#e2e4ea] bg-[#f8f9fb] p-3">
                  <div
                    className={`overflow-hidden rounded-2xl border border-[#d6dae3] bg-white shadow-xs transition-all ${
                      previewViewport === "mobile" ? "h-[440px] w-full max-w-[330px]" : "h-[440px] w-full"
                    }`}
                  >
                    <iframe
                      title="Pratinjau HTML WebView"
                      sandbox="allow-scripts allow-forms allow-modals"
                      srcDoc={htmlCode}
                      className="h-full w-full border-0 bg-white"
                    />
                  </div>
                </div>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-[#111216]">
                  Opsi 2: Bundel Website Statis (FILE.ZIP)
                </h2>
                <p className="mt-0.5 text-xs text-[#5a606e]">
                  Kompres folder website Anda ke <span className="font-mono-tabular">.zip</span>.
                  Struktur folder terluar dirapikan otomatis ke <span className="font-mono-tabular">assets/www/</span>.
                </p>
              </div>
              {websiteZipFile && (
                <button
                  type="button"
                  onClick={() => {
                    setWebsiteZipFile(null);
                    setZipAnalysis(null);
                    if (zipFileInputRef.current) zipFileInputRef.current.value = "";
                  }}
                  className="bento-btn-secondary px-3 py-1.5 text-xs font-semibold"
                >
                  Ganti File
                </button>
              )}
            </div>

            <div
              className="mt-4"
              onDragOver={(e) => {
                e.preventDefault();
                setZipDragActive(true);
              }}
              onDragLeave={() => setZipDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setZipDragActive(false);
                handlePickWebsiteZip(e.dataTransfer.files?.[0] || null);
              }}
            >
              <label
                htmlFor="web2apk-zip-input"
                className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed px-6 py-10 text-center transition-colors ${
                  zipDragActive
                    ? "border-[#b91c1c] bg-red-50/40"
                    : "border-[#cfd4de] bg-[#f8f9fb] hover:border-[#b91c1c]"
                }`}
              >
                <FileArchive className="h-8 w-8 text-[#b91c1c]" aria-hidden="true" />
                <span className="mt-3 text-sm font-semibold text-[#111216]">
                  {websiteZipFile
                    ? websiteZipFile.name
                    : "Tarik & lepas atau pilih FILE.ZIP website Anda"}
                </span>
                <span className="font-mono-tabular mt-1 text-xs text-[#5a606e]">
                  {websiteZipFile
                    ? `${(websiteZipFile.size / (1024 * 1024)).toFixed(2)} MB · Arsip website dipilih`
                    : "Mendukung HTML, CSS, JavaScript, ES Modules, Gambar, Font & Media (maks. 200 MB)"}
                </span>
                <input
                  id="web2apk-zip-input"
                  ref={zipFileInputRef}
                  type="file"
                  accept=".zip,application/zip"
                  className="sr-only"
                  onChange={(e) => handlePickWebsiteZip(e.target.files?.[0] || null)}
                />
              </label>
            </div>

            {analyzingZip && (
              <div className="mt-4 flex items-center gap-2.5 rounded-2xl border border-[#e2e4ea] bg-[#f8f9fb] p-4 text-xs font-medium text-[#111216]">
                <Loader2 className="h-4 w-4 animate-spin text-[#b91c1c]" aria-hidden="true" />
                <span>Memindai struktur arsip &amp; memverifikasi keamanan Zip-Slip...</span>
              </div>
            )}

            {zipAnalysis && !analyzingZip && (
              <div className="mt-4 space-y-3">
                {!zipAnalysis.valid && zipAnalysis.error && (
                  <div className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 p-4 text-xs font-medium text-[#dc2626]">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{zipAnalysis.error}</span>
                  </div>
                )}

                {zipAnalysis.warnings.map((warn, idx) => (
                  <div
                    key={idx}
                    className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs font-medium text-amber-800"
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{warn}</span>
                  </div>
                ))}

                {zipAnalysis.valid && (
                  <div className="rounded-2xl border border-[#e2e4ea] bg-[#f8f9fb] p-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#16a34a]">
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        <span>Bundel Website Valid &amp; Aman</span>
                      </div>
                      {zipAnalysis.strippedRootFolder && (
                        <span className="font-mono-tabular rounded-lg border border-[#e2e4ea] bg-white px-2.5 py-1 text-[11px] font-medium text-[#111216]">
                          Auto-unwrap folder: {zipAnalysis.strippedRootFolder}/
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      <div className="rounded-xl border border-[#e2e4ea] bg-white p-3">
                        <span className="text-[11px] text-[#5a606e]">Total Berkas</span>
                        <p className="font-mono-tabular mt-1 text-base font-bold text-[#111216]">
                          {zipAnalysis.totalFiles}
                        </p>
                      </div>
                      <div className="rounded-xl border border-[#e2e4ea] bg-white p-3">
                        <span className="text-[11px] text-[#5a606e]">Halaman HTML</span>
                        <p className="font-mono-tabular mt-1 text-base font-bold text-[#111216]">
                          {zipAnalysis.breakdown.html}
                        </p>
                      </div>
                      <div className="rounded-xl border border-[#e2e4ea] bg-white p-3">
                        <span className="text-[11px] text-[#5a606e]">CSS / JS</span>
                        <p className="font-mono-tabular mt-1 text-base font-bold text-[#111216]">
                          {zipAnalysis.breakdown.css + zipAnalysis.breakdown.js}
                        </p>
                      </div>
                      <div className="rounded-xl border border-[#e2e4ea] bg-white p-3">
                        <span className="text-[11px] text-[#5a606e]">Media &amp; Font</span>
                        <p className="font-mono-tabular mt-1 text-base font-bold text-[#111216]">
                          {zipAnalysis.breakdown.media}
                        </p>
                      </div>
                    </div>

                    {zipAnalysis.htmlCandidates.length > 0 && (
                      <div>
                        <label
                          htmlFor="web2apk-entry-select"
                          className="block text-xs font-semibold text-[#111216]"
                        >
                          Halaman Awal (Entry Point)
                        </label>
                        <select
                          id="web2apk-entry-select"
                          value={entryFile}
                          onChange={(e) => setEntryFile(e.target.value)}
                          className="font-mono-tabular mt-1.5 w-full rounded-xl border border-[#e2e4ea] bg-white px-3 py-2 text-xs text-[#111216] focus:border-[#b91c1c] focus:outline-none"
                        >
                          {zipAnalysis.htmlCandidates.map((cand) => (
                            <option key={cand} value={cand}>
                              {cand}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div>
                      <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#111216]">
                        <FolderOpen className="h-3.5 w-3.5 text-[#5a606e]" aria-hidden="true" />
                        <span>Pratinjau Isi Bundel ({zipAnalysis.samplePaths.length} teratas)</span>
                      </div>
                      <div className="font-mono-tabular max-h-48 overflow-auto rounded-xl border border-[#e2e4ea] bg-white p-3 text-[11px] leading-relaxed text-[#5a606e]">
                        {zipAnalysis.samplePaths.map((p) => (
                          <div key={p} className="truncate">
                            /assets/www/{p}
                          </div>
                        ))}
                        {zipAnalysis.totalFiles > zipAnalysis.samplePaths.length && (
                          <div className="mt-1 text-[#111216]">
                            ... +{zipAnalysis.totalFiles - zipAnalysis.samplePaths.length} berkas lainnya
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {!websiteZipFile && (
              <div className="mt-4 rounded-2xl border border-[#e2e4ea] bg-[#f8f9fb] p-4 text-xs leading-relaxed text-[#5a606e]">
                <p className="font-semibold text-[#111216]">Tips agar konversi FILE.ZIP bebas error:</p>
                <ul className="mt-1.5 list-disc space-y-1 pl-4">
                  <li>Pastikan terdapat berkas <span className="font-mono-tabular">index.html</span> di dalam arsip.</li>
                  <li>Boleh mengompres folder induk (misal <span className="font-mono-tabular">dist.zip</span>), sistem otomatis merapikan jalur aset.</li>
                  <li>Mendukung ES Modules, Tailwind, Canvas/WebGL, Fetch lokal, dan <span className="font-mono-tabular">localStorage</span> berkat origin HTTPS virtual.</li>
                </ul>
              </div>
            )}
          </>
        )}
      </section>

      {/* Right Column: Android App Configuration & Build Trigger */}
      <section className="bento-card p-6 lg:col-span-5">
        <h2 className="font-display text-lg font-bold text-[#111216]">
          Konfigurasi Aplikasi Android
        </h2>
        <p className="mt-1 text-xs text-[#5a606e]">
          Identitas, ikon launcher, orientasi layar, fitur WebView, dan izin sistem.
        </p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {/* App Name & Package ID */}
          <div>
            <label htmlFor="web2apk-app-name" className="block text-xs font-semibold text-[#111216]">
              Nama Aplikasi
            </label>
            <input
              id="web2apk-app-name"
              type="text"
              required
              minLength={2}
              maxLength={50}
              value={appName}
              onChange={(e) => handleAppNameChange(e.target.value)}
              placeholder="Misal: Toko FiiShop"
              className="mt-1.5 w-full rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] px-3.5 py-2.5 text-sm text-[#111216] focus:border-[#b91c1c] focus:bg-white focus:outline-none"
            />
            {appNameError && (
              <p className="mt-1 text-[11px] font-medium text-[#dc2626]">{appNameError}</p>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="web2apk-package-id" className="block text-xs font-semibold text-[#111216]">
                Package ID (Application ID)
              </label>
              <button
                type="button"
                onClick={() => {
                  setPackageTouched(false);
                  setPackageId(suggestPackageId(appName));
                }}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#b91c1c] hover:underline"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                <span>Saran Otomatis</span>
              </button>
            </div>
            <input
              id="web2apk-package-id"
              type="text"
              required
              value={packageId}
              onChange={(e) => {
                setPackageTouched(true);
                setPackageId(e.target.value.toLowerCase());
              }}
              placeholder="com.perusahaan.namaapp"
              className="font-mono-tabular mt-1.5 w-full rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] px-3.5 py-2.5 text-xs text-[#111216] focus:border-[#b91c1c] focus:bg-white focus:outline-none"
            />
            {packageIdError ? (
              <p className="mt-1 text-[11px] font-medium text-[#dc2626]">{packageIdError}</p>
            ) : (
              <p className="mt-1 text-[11px] text-[#16a34a]">
                Format Package ID valid &amp; bebas kata kunci terlarang.
              </p>
            )}
          </div>

          {/* Version Name, Code & Build Variant */}
          <div className="grid grid-cols-12 gap-3">
            <div className="col-span-5">
              <label htmlFor="web2apk-version-name" className="block text-xs font-semibold text-[#111216]">
                Versi
              </label>
              <input
                id="web2apk-version-name"
                type="text"
                required
                value={versionName}
                onChange={(e) => setVersionName(e.target.value)}
                placeholder="1.0.0"
                className="font-mono-tabular mt-1.5 w-full rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] px-3 py-2 text-xs text-[#111216] focus:border-[#b91c1c] focus:bg-white focus:outline-none"
              />
            </div>
            <div className="col-span-3">
              <label htmlFor="web2apk-version-code" className="block text-xs font-semibold text-[#111216]">
                Code
              </label>
              <input
                id="web2apk-version-code"
                type="number"
                min={1}
                max={999999}
                value={versionCode}
                onChange={(e) => setVersionCode(Math.max(1, Number(e.target.value) || 1))}
                className="font-mono-tabular mt-1.5 w-full rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] px-3 py-2 text-xs text-[#111216] focus:border-[#b91c1c] focus:bg-white focus:outline-none"
              />
            </div>
            <div className="col-span-4">
              <span className="block text-xs font-semibold text-[#111216]">Varian</span>
              <div className="mt-1.5 grid grid-cols-2 rounded-xl bg-[#f4f5f7] p-1">
                {(["debug", "release"] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setBuildType(v)}
                    className={`rounded-lg py-1.5 text-[11px] font-semibold capitalize transition-colors ${
                      buildType === v
                        ? "bg-white text-[#111216] shadow-xs"
                        : "text-[#5a606e] hover:text-[#111216]"
                    }`}
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>
          </div>
          {versionNameError && (
            <p className="text-[11px] font-medium text-[#dc2626]">{versionNameError}</p>
          )}

          {/* App Icon & Orientation */}
          <div className="rounded-2xl border border-[#e2e4ea] bg-[#f8f9fb] p-3.5">
            <div className="flex items-center gap-3.5">
              <div className="h-14 w-14 shrink-0 overflow-hidden rounded-2xl border border-[#e2e4ea] bg-white">
                {iconPreviewUrl ? (
                  <img
                    src={iconPreviewUrl}
                    alt="Pratinjau Ikon Aplikasi"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-[#8b92a1]">
                    <ImageIcon className="h-5 w-5" />
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-[#111216]">Ikon Aplikasi Launcher</p>
                <p className="mt-0.5 truncate text-[11px] text-[#5a606e]">
                  {iconFile ? iconFile.name : "Ikon inisial default FiiTools (PNG/JPG/WebP/SVG)"}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <label className="bento-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold">
                    <ImageIcon className="h-3 w-3 text-[#b91c1c]" aria-hidden="true" />
                    <span>Pilih Ikon</span>
                    <input
                      ref={iconFileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/svg+xml"
                      className="sr-only"
                      onChange={(e) => handlePickIcon(e.target.files?.[0] || null)}
                    />
                  </label>
                  {iconFile && (
                    <button
                      type="button"
                      onClick={() => {
                        setIconFile(null);
                        if (iconFileInputRef.current) iconFileInputRef.current.value = "";
                      }}
                      className="text-[11px] font-semibold text-[#5a606e] hover:text-[#111216]"
                    >
                      Reset Default
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div>
            <span className="block text-xs font-semibold text-[#111216]">Orientasi Layar</span>
            <div className="mt-1.5 grid grid-cols-3 rounded-xl bg-[#f4f5f7] p-1">
              {(
                [
                  { id: "sensor", label: "Otomatis" },
                  { id: "portrait", label: "Potret" },
                  { id: "landscape", label: "Lanskap" },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setOrientation(item.id)}
                  className={`rounded-lg py-1.5 text-xs font-semibold transition-colors ${
                    orientation === item.id
                      ? "bg-white text-[#111216] shadow-xs"
                      : "text-[#5a606e] hover:text-[#111216]"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {/* Built-in WebView Capabilities */}
          <div className="rounded-2xl border border-[#e2e4ea] bg-[#f8f9fb] p-3.5 space-y-2">
            <span className="block text-xs font-semibold text-[#111216]">
              Fitur WebView Bawaan
            </span>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {(
                [
                  { key: "fullscreen", label: "Layar Penuh (Imersif)" },
                  { key: "pullToRefresh", label: "Pull-to-Refresh" },
                  { key: "backNavigation", label: "Navigasi Tombol Back" },
                  { key: "fileUpload", label: "Upload File (<input>)" },
                  { key: "openExternalLinksExternally", label: "Buka Link Luar di Browser" },
                ] as const
              ).map((item) => (
                <label
                  key={item.key}
                  className="flex cursor-pointer items-center gap-2 text-xs text-[#111216]"
                >
                  <input
                    type="checkbox"
                    checked={features[item.key]}
                    onChange={(e) =>
                      setFeatures((prev) => ({ ...prev, [item.key]: e.target.checked }))
                    }
                    className="h-3.5 w-3.5 rounded border-[#cfd4de] accent-[#b91c1c]"
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Android Permissions */}
          <div className="rounded-2xl border border-[#e2e4ea] bg-[#f8f9fb] p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#111216]">Izin Android</span>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#16a34a]">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                INTERNET Aktif
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { key: "camera", label: "Kamera" },
                  { key: "location", label: "Lokasi (GPS)" },
                  { key: "microphone", label: "Mikrofon" },
                  { key: "storage", label: "Penyimpanan / Galeri" },
                ] as const
              ).map((item) => (
                <label
                  key={item.key}
                  className="flex cursor-pointer items-center gap-2 text-xs text-[#111216]"
                >
                  <input
                    type="checkbox"
                    checked={permissions[item.key]}
                    onChange={(e) =>
                      setPermissions((prev) => ({ ...prev, [item.key]: e.target.checked }))
                    }
                    className="h-3.5 w-3.5 rounded border-[#cfd4de] accent-[#b91c1c]"
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[#5a606e]">
            <input
              type="checkbox"
              checked={createRelease}
              onChange={(e) => setCreateRelease(e.target.checked)}
              className="h-4 w-4 rounded border-[#cfd4de] accent-[#b91c1c]"
            />
            <span>Terbitkan file .apk ke GitHub Releases setelah kompilasi sukses</span>
          </label>

          {submitting && (
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#5a606e]">
                <span className="truncate">{stageText}</span>
                <span className="font-mono-tabular shrink-0 text-[#111216]">{progressPct}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-[#e2e4ea]">
                <div
                  className="h-full bg-[#b91c1c] transition-all duration-150"
                  style={{ width: `${progressPct}%` }}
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
            disabled={!canSubmit}
            className="bento-btn-primary flex w-full items-center justify-center gap-2 px-4 py-3 text-sm font-semibold whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b91c1c]"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Upload className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{submitting ? "Merakit & Mengirim ke Runner..." : "Buat Proyek & Build APK"}</span>
          </button>
        </form>
      </section>
    </div>
  );
};
