import React, { useMemo, useState } from "react";
import {
  ArrowLeft,
  BatteryCharging,
  CheckCircle2,
  Globe,
  Maximize2,
  Minus,
  Monitor,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Wifi,
  X,
} from "lucide-react";

export type PreviewTargetTab = "apk" | "exe" | "both";
export type PreviewSampleId = "saas-dashboard" | "storefront" | "media-utility";

interface PreviewPreset {
  id: PreviewSampleId;
  label: string;
  appName: string;
  packageId: string;
  themeColor: string;
  domainLabel: string;
  headline: string;
  subtitle: string;
  metrics: Array<{ label: string; value: string }>;
  ctaLabel: string;
}

const PREVIEW_PRESETS: PreviewPreset[] = [
  {
    id: "saas-dashboard",
    label: "Portal SaaS",
    appName: "FiiCloud Workspace",
    packageId: "id.web.fiitools.workspace",
    themeColor: "#111216",
    domainLabel: "app.fiicloud.id",
    headline: "Kontrol Operasional Bisnis Real-Time",
    subtitle: "Pantau transaksi, antrean laporan, dan sinkronisasi sesi otomatis antar perangkat.",
    metrics: [
      { label: "Sesi Aktif", value: "1.284" },
      { label: "Waktu Muat", value: "0.4d" },
      { label: "Sinkronisasi", value: "Cloud" },
    ],
    ctaLabel: "Buka Laporan Harian",
  },
  {
    id: "storefront",
    label: "Toko & Katalog",
    appName: "Katalog Atelier ID",
    packageId: "com.atelier.catalog",
    themeColor: "#B91C1C",
    domainLabel: "atelier-shop.id",
    headline: "Koleksi Kurasi Edisi Terbatas",
    subtitle: "Pengalaman checkout cepat dengan notifikasi promo, riwayat pesanan, dan resi otomatis.",
    metrics: [
      { label: "Produk Ready", value: "340+" },
      { label: "Checkout", value: "1-Tap" },
      { label: "Pembayaran", value: "QRIS" },
    ],
    ctaLabel: "Lihat Katalog Terbaru",
  },
  {
    id: "media-utility",
    label: "Tool Utilitas Web",
    appName: "FiiDownloaders App",
    packageId: "id.my.fiidownloaders",
    themeColor: "#0F172A",
    domainLabel: "fiidownloaders.my.id",
    headline: "Konversi & Unduh Media HD Seketika",
    subtitle: "Unduhan otomatis masuk ke folder Downloads HP/PC via Blob Bridge & Cookie Session.",
    metrics: [
      { label: "Format", value: "MP4/MP3" },
      { label: "Penyimpanan", value: "Lokal" },
      { label: "Engine", value: "Native" },
    ],
    ctaLabel: "Mulai Unduhan Baru",
  },
];

export function sanitizeSafePreviewUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    if (!parsed.hostname || !parsed.hostname.includes(".")) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function isLightHex(hex: string): boolean {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62;
}

interface DualTargetPreviewCardProps {
  embeddedMode?: "apk" | "exe";
  sourceUrl?: string;
  appName?: string;
  packageOrAppId?: string;
  versionName?: string;
  themeColor?: string;
  statusBarStyle?: "light" | "dark";
  iconPreviewUrl?: string;
  fullscreen?: boolean;
  backNavigation?: boolean;
  windowWidth?: number;
  windowHeight?: number;
  frameless?: boolean;
  hideMenuBar?: boolean;
}

export const DualTargetPreviewCard: React.FC<DualTargetPreviewCardProps> = ({
  embeddedMode,
  sourceUrl,
  appName: controlledAppName,
  packageOrAppId: controlledPackageId,
  versionName = "1.0.0",
  themeColor: controlledThemeColor,
  statusBarStyle = "light",
  iconPreviewUrl,
  fullscreen = false,
  backNavigation = true,
  windowWidth = 1280,
  windowHeight = 800,
  frameless: controlledFrameless = false,
  hideMenuBar: controlledHideMenuBar = true,
}) => {
  const isStandalone = !embeddedMode;
  const [targetTab, setTargetTab] = useState<PreviewTargetTab>(
    embeddedMode ? embeddedMode : "both"
  );
  const [sampleId, setSampleId] = useState<PreviewSampleId>("saas-dashboard");
  const [customUrlInput, setCustomUrlInput] = useState<string>("");
  const [activeLiveUrl, setActiveLiveUrl] = useState<string | null>(null);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [apkAccent, setApkAccent] = useState<string>("#B91C1C");
  const [exeFrameless, setExeFrameless] = useState<boolean>(false);
  const [exeShowMenu, setExeShowMenu] = useState<boolean>(false);
  const [simToast, setSimToast] = useState<string | null>(null);
  const [simRoute, setSimRoute] = useState<"home" | "detail">("home");
  const [iframeReloadKey, setIframeReloadKey] = useState<number>(0);

  const activePreset = useMemo(
    () => PREVIEW_PRESETS.find((p) => p.id === sampleId) || PREVIEW_PRESETS[0],
    [sampleId]
  );

  const safeControlledUrl = useMemo(
    () => (sourceUrl ? sanitizeSafePreviewUrl(sourceUrl) : null),
    [sourceUrl]
  );

  const effectiveUrl = embeddedMode ? safeControlledUrl : activeLiveUrl;
  const effectiveAppName = (controlledAppName || "").trim() || activePreset.appName;
  const effectivePackageId =
    (controlledPackageId || "").trim() || activePreset.packageId;
  const effectiveThemeColor = controlledThemeColor || apkAccent || activePreset.themeColor;
  const effectiveFrameless = embeddedMode ? controlledFrameless : exeFrameless;
  const effectiveShowMenu = embeddedMode ? !controlledHideMenuBar : exeShowMenu;

  const showToast = (msg: string) => {
    setSimToast(msg);
    window.setTimeout(() => {
      setSimToast((prev) => (prev === msg ? null : prev));
    }, 2400);
  };

  const handleLoadCustomUrl = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customUrlInput.trim()) {
      setActiveLiveUrl(null);
      setUrlError(null);
      return;
    }
    const safe = sanitizeSafePreviewUrl(customUrlInput);
    if (!safe) {
      setUrlError("Masukkan alamat URL https:// atau http:// yang valid (contoh: https://fiitools.web.id).");
      return;
    }
    setUrlError(null);
    setActiveLiveUrl(safe);
    setIframeReloadKey((k) => k + 1);
  };

  const renderViewportContent = (platform: "apk" | "exe") => {
    if (effectiveUrl) {
      return (
        <iframe
          key={`${platform}-${effectiveUrl}-${iframeReloadKey}`}
          src={effectiveUrl}
          title={`Pratinjau ${platform === "apk" ? "Android APK" : "Windows EXE"}`}
          sandbox="allow-scripts allow-forms allow-same-origin"
          referrerPolicy="no-referrer"
          className="h-full w-full border-0 bg-white"
        />
      );
    }

    return (
      <div className="flex h-full flex-col justify-between overflow-y-auto bg-gradient-to-b from-[#f8f9fb] to-white p-4 text-left">
        <div>
          <div className="flex items-center justify-between gap-2 border-b border-[#e2e4ea] pb-2.5">
            <div className="flex items-center gap-2 min-w-0">
              {iconPreviewUrl ? (
                <img
                  src={iconPreviewUrl}
                  alt={effectiveAppName}
                  className="h-6 w-6 shrink-0 rounded-lg object-cover"
                />
              ) : (
                <div
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold text-white"
                  style={{ backgroundColor: effectiveThemeColor }}
                >
                  {effectiveAppName.slice(0, 1).toUpperCase()}
                </div>
              )}
              <span className="truncate text-xs font-bold text-[#111216]">
                {effectiveAppName}
              </span>
            </div>
            <span className="font-mono-tabular shrink-0 text-[10px] text-[#5a606e]">
              {activePreset.domainLabel}
            </span>
          </div>

          {simRoute === "home" ? (
            <div className="mt-3.5 space-y-3">
              <div>
                <p className="font-mono-tabular text-[10px] font-semibold text-[#b91c1c]">
                  {platform === "apk" ? "ANDROID WEBVIEW SHELL" : "WINDOWS ELECTRON DESKTOP"}
                </p>
                <h4 className="font-display mt-1 text-sm font-bold leading-snug text-[#111216]">
                  {activePreset.headline}
                </h4>
                <p className="mt-1 text-[11px] leading-relaxed text-[#5a606e]">
                  {activePreset.subtitle}
                </p>
              </div>

              <div
                className={`grid gap-2 ${
                  platform === "exe" ? "grid-cols-3" : "grid-cols-3"
                }`}
              >
                {activePreset.metrics.map((m) => (
                  <div
                    key={m.label}
                    className="rounded-xl border border-[#e2e4ea] bg-white px-2.5 py-2"
                  >
                    <p className="font-mono-tabular text-xs font-bold text-[#111216]">
                      {m.value}
                    </p>
                    <p className="mt-0.5 truncate text-[10px] text-[#5a606e]">
                      {m.label}
                    </p>
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  setSimRoute("detail");
                  showToast(
                    platform === "apk"
                      ? "Navigasi WebView tercatat di riwayat Back."
                      : "Membuka halaman detail di jendela desktop."
                  );
                }}
                className="bento-btn-primary w-full px-3 py-2 text-[11px] font-semibold"
              >
                {activePreset.ctaLabel}
              </button>
            </div>
          ) : (
            <div className="mt-3.5 space-y-3">
              <button
                type="button"
                onClick={() => setSimRoute("home")}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#b91c1c] hover:underline"
              >
                <ArrowLeft className="h-3 w-3" aria-hidden="true" />
                <span>Kembali ke Beranda</span>
              </button>
              <div className="rounded-xl border border-[#e2e4ea] bg-white p-3">
                <p className="text-xs font-bold text-[#111216]">
                  Status Sesi &amp; Bridge Native
                </p>
                <ul className="mt-2 space-y-1.5 text-[11px] text-[#5a606e]">
                  <li className="flex items-center gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#16a34a]" aria-hidden="true" />
                    <span>Cookie &amp; sesi login Google tersimpan persisten</span>
                  </li>
                  <li className="flex items-center gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#16a34a]" aria-hidden="true" />
                    <span>
                      {platform === "apk"
                        ? "Tombol Back Android kembali dalam aplikasi"
                        : `Resolusi target ${windowWidth}×${windowHeight} piksel siap`}
                    </span>
                  </li>
                </ul>
              </div>
            </div>
          )}
        </div>

        <div className="mt-3 flex items-center justify-between border-t border-[#e2e4ea] pt-2 text-[10px] text-[#5a606e]">
          <span className="truncate font-mono-tabular">{effectivePackageId}</span>
          <span className="shrink-0 font-mono-tabular">v{versionName}</span>
        </div>
      </div>
    );
  };

  const renderApkFrame = () => {
    const statusTextClass =
      statusBarStyle === "dark" || isLightHex(effectiveThemeColor)
        ? "text-[#111216]"
        : "text-white";

    return (
      <div className="flex flex-col items-center">
        <div className="mb-2.5 flex w-full max-w-[300px] items-center justify-between text-[11px] font-medium text-[#5a606e]">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#111216]">
            <Smartphone className="h-3.5 w-3.5 text-[#b91c1c]" aria-hidden="true" />
            <span>Android (.APK)</span>
          </span>
          <span className="font-mono-tabular">WebView · SDK 24+</span>
        </div>

        {/* Phone Hardware Frame */}
        <div className="relative w-full max-w-[300px] rounded-[34px] border-[6px] border-[#111216] bg-[#111216] p-1 shadow-[0_18px_40px_rgba(17,18,22,0.16)]">
          <div className="flex h-[430px] flex-col overflow-hidden rounded-[26px] bg-white">
            {/* Android Status Bar (hidden when fullscreen is enabled) */}
            {!fullscreen && (
              <div
                className={`flex shrink-0 items-center justify-between px-4 py-1.5 text-[10px] font-semibold transition-colors ${statusTextClass}`}
                style={{ backgroundColor: effectiveThemeColor }}
              >
                <span className="font-mono-tabular">09:41</span>
                <div className="h-2.5 w-10 rounded-full bg-black/25" aria-hidden="true" />
                <div className="flex items-center gap-1.5">
                  <Wifi className="h-3 w-3" aria-hidden="true" />
                  <BatteryCharging className="h-3.5 w-3.5" aria-hidden="true" />
                </div>
              </div>
            )}

            {/* Main App Viewport */}
            <div className="relative flex-1 overflow-hidden bg-white">
              {renderViewportContent("apk")}
              {simToast && (
                <div className="pointer-events-none absolute inset-x-3 bottom-3 rounded-xl bg-[#111216]/90 px-3 py-2 text-center text-[11px] font-medium text-white shadow-lg">
                  {simToast}
                </div>
              )}
            </div>

            {/* Android Native Navigation Bar */}
            <div className="flex shrink-0 items-center justify-between border-t border-[#e2e4ea] bg-[#f8f9fb] px-5 py-2 text-[10px] text-[#5a606e]">
              <button
                type="button"
                onClick={() => {
                  if (simRoute === "detail") {
                    setSimRoute("home");
                    showToast("Back 1x: kembali ke halaman sebelumnya.");
                  } else if (backNavigation) {
                    showToast("Di root aplikasi: tekan Back 2x untuk keluar.");
                  } else {
                    showToast("Navigasi Back dinonaktifkan.");
                  }
                }}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold text-[#111216] transition-colors hover:bg-[#e2e4ea]"
              >
                <ArrowLeft className="h-3 w-3" aria-hidden="true" />
                <span>Simulasi Back</span>
              </button>
              <span className="h-1 w-12 rounded-full bg-[#111216]/30" aria-hidden="true" />
              <button
                type="button"
                onClick={() => {
                  setIframeReloadKey((k) => k + 1);
                  showToast("WebView dimuat ulang.");
                }}
                aria-label="Muat ulang pratinjau Android"
                className="cursor-pointer rounded-md p-1 text-[#5a606e] hover:bg-[#e2e4ea] hover:text-[#111216]"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderExeFrame = () => {
    return (
      <div className="flex flex-col">
        <div className="mb-2.5 flex items-center justify-between text-[11px] font-medium text-[#5a606e]">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#111216]">
            <Monitor className="h-3.5 w-3.5 text-[#b91c1c]" aria-hidden="true" />
            <span>Windows Desktop (.EXE)</span>
          </span>
          <span className="font-mono-tabular">
            Electron x64 · {windowWidth}×{windowHeight}
          </span>
        </div>

        {/* Windows Desktop Application Frame */}
        <div className="flex h-[442px] flex-col overflow-hidden rounded-2xl border border-[#cfd4de] bg-white shadow-[0_18px_40px_rgba(17,18,22,0.12)]">
          {!effectiveFrameless ? (
            <div className="flex shrink-0 items-center justify-between border-b border-[#e2e4ea] bg-[#f4f5f7] px-3.5 py-2">
              <div className="flex items-center gap-2 min-w-0">
                {iconPreviewUrl ? (
                  <img
                    src={iconPreviewUrl}
                    alt={effectiveAppName}
                    className="h-4 w-4 shrink-0 rounded object-cover"
                  />
                ) : (
                  <span
                    className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-[9px] font-bold text-white"
                    style={{ backgroundColor: effectiveThemeColor }}
                  >
                    {effectiveAppName.slice(0, 1).toUpperCase()}
                  </span>
                )}
                <span className="truncate text-[11px] font-semibold text-[#111216]">
                  {effectiveAppName} — Windows Portable
                </span>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setIframeReloadKey((k) => k + 1);
                    showToast("Jendela .EXE dimuat ulang.");
                  }}
                  title="Muat Ulang Halaman"
                  className="rounded p-1 text-[#5a606e] hover:bg-[#e2e4ea] hover:text-[#111216]"
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                </button>
                <span className="inline-flex h-5 w-6 items-center justify-center rounded text-[#5a606e] hover:bg-[#e2e4ea]">
                  <Minus className="h-3 w-3" aria-hidden="true" />
                </span>
                <span className="inline-flex h-5 w-6 items-center justify-center rounded text-[#5a606e] hover:bg-[#e2e4ea]">
                  <Maximize2 className="h-2.5 w-2.5" aria-hidden="true" />
                </span>
                <span className="inline-flex h-5 w-6 items-center justify-center rounded text-[#5a606e] hover:bg-[#b91c1c] hover:text-white">
                  <X className="h-3 w-3" aria-hidden="true" />
                </span>
              </div>
            </div>
          ) : (
            <div className="flex shrink-0 items-center justify-between border-b border-[#e2e4ea] bg-[#111216] px-3.5 py-1.5 text-[10px] text-white/80">
              <span className="font-mono-tabular">Frameless Desktop Window</span>
              <span className="font-mono-tabular">{effectiveAppName}.exe</span>
            </div>
          )}

          {effectiveShowMenu && !effectiveFrameless && (
            <div className="flex shrink-0 items-center gap-4 border-b border-[#e2e4ea] bg-white px-3.5 py-1 text-[11px] text-[#5a606e]">
              <span>Berkas</span>
              <span>Tampilan</span>
              <span>Unduhan</span>
              <span>Bantuan</span>
            </div>
          )}

          <div className="relative flex-1 overflow-hidden bg-white">
            {renderViewportContent("exe")}
            {simToast && (
              <div className="pointer-events-none absolute right-3 bottom-3 rounded-xl bg-[#111216]/90 px-3 py-2 text-[11px] font-medium text-white shadow-lg">
                {simToast}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  if (embeddedMode) {
    return (
      <div className="rounded-2xl border border-[#e2e4ea] bg-[#f8f9fb] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-bold text-[#111216]">
              Pratinjau Langsung {embeddedMode === "apk" ? "Aplikasi Android (.APK)" : "Aplikasi Desktop (.EXE)"}
            </p>
            <p className="text-[11px] text-[#5a606e]">
              {effectiveUrl
                ? "Menampilkan website target langsung di dalam bingkai runtime."
                : "Masukkan URL website https:// di atas untuk melihat pratinjau langsung, atau uji simulasi interaktif di bawah."}
            </p>
          </div>
          {effectiveUrl && (
            <button
              type="button"
              onClick={() => setIframeReloadKey((k) => k + 1)}
              className="bento-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              <span>Muat Ulang</span>
            </button>
          )}
        </div>

        {embeddedMode === "apk" ? renderApkFrame() : renderExeFrame()}

        {effectiveUrl && (
          <p className="mt-2.5 text-[11px] leading-relaxed text-[#5a606e]">
            Catatan: Beberapa situs eksternal memblokir embed iframe browser (`X-Frame-Options`),
            namun tetap berjalan normal saat dikompilasi menjadi{" "}
            <strong className="text-[#111216]">
              {embeddedMode === "apk" ? ".APK Android" : ".EXE Windows"}
            </strong>
            .
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Control Toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[#e2e4ea] bg-[#f8f9fb] p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-[#e2e4ea] bg-white p-1">
            {(
              [
                { id: "both", label: "Berdampingan (APK + EXE)" },
                { id: "apk", label: "Android .APK" },
                { id: "exe", label: "Windows .EXE" },
              ] as const
            ).map((tab) => {
              const active = targetTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setTargetTab(tab.id)}
                  className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                    active
                      ? "bg-[#111216] text-white"
                      : "text-[#5a606e] hover:text-[#111216]"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="inline-flex rounded-xl border border-[#e2e4ea] bg-white p-1">
            {PREVIEW_PRESETS.map((preset) => {
              const active = !activeLiveUrl && sampleId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setActiveLiveUrl(null);
                    setUrlError(null);
                    setSampleId(preset.id);
                    setSimRoute("home");
                  }}
                  className={`cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? "bg-[#b91c1c] text-white font-semibold"
                      : "text-[#5a606e] hover:text-[#111216]"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        <form onSubmit={handleLoadCustomUrl} className="flex flex-1 flex-wrap items-center gap-2 lg:max-w-md">
          <div className="relative min-w-[200px] flex-1">
            <Globe
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#5a606e]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={customUrlInput}
              onChange={(e) => {
                setCustomUrlInput(e.target.value);
                if (urlError) setUrlError(null);
              }}
              placeholder="Uji URL situs Anda (https://...)"
              aria-label="Alamat website untuk pratinjau APK dan EXE"
              className="font-mono-tabular w-full rounded-xl border border-[#e2e4ea] bg-white py-2 pl-8 pr-3 text-xs text-[#111216] focus:border-[#b91c1c] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="bento-btn-secondary min-h-[36px] px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0"
          >
            Muat URL
          </button>
          {activeLiveUrl && (
            <button
              type="button"
              onClick={() => {
                setActiveLiveUrl(null);
                setCustomUrlInput("");
                setUrlError(null);
              }}
              className="text-xs font-semibold text-[#b91c1c] hover:underline whitespace-nowrap"
            >
              Reset Simulasi
            </button>
          )}
        </form>
      </div>

      {urlError && (
        <p className="text-xs font-medium text-[#dc2626]">{urlError}</p>
      )}

      {/* Quick Frame Options */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e4ea] pb-3 text-xs text-[#5a606e]">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-semibold text-[#111216]">Warna Status Bar APK:</span>
          {["#B91C1C", "#111216", "#0F172A"].map((hex) => (
            <button
              key={hex}
              type="button"
              aria-label={`Pilih warna status bar ${hex}`}
              onClick={() => setApkAccent(hex)}
              className={`h-5 w-5 cursor-pointer rounded-full border transition-transform ${
                apkAccent === hex ? "scale-110 border-[#111216] ring-2 ring-[#b91c1c]/30" : "border-[#d6dae3]"
              }`}
              style={{ backgroundColor: hex }}
            />
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={exeFrameless}
              onChange={(e) => setExeFrameless(e.target.checked)}
              className="h-3.5 w-3.5 accent-[#b91c1c]"
            />
            <span className="font-medium text-[#111216]">Mode Frameless (.EXE)</span>
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={exeShowMenu}
              disabled={exeFrameless}
              onChange={(e) => setExeShowMenu(e.target.checked)}
              className="h-3.5 w-3.5 accent-[#b91c1c]"
            />
            <span className={exeFrameless ? "opacity-50" : "font-medium text-[#111216]"}>
              Tampilkan Menu Bar (.EXE)
            </span>
          </label>
        </div>
      </div>

      {/* Dual Frames Canvas */}
      <div
        className={`grid gap-6 items-start ${
          targetTab === "both" ? "grid-cols-1 lg:grid-cols-12" : "grid-cols-1"
        }`}
      >
        {(targetTab === "apk" || targetTab === "both") && (
          <div className={targetTab === "both" ? "lg:col-span-5" : "mx-auto w-full max-w-[320px]"}>
            {renderApkFrame()}
          </div>
        )}

        {(targetTab === "exe" || targetTab === "both") && (
          <div className={targetTab === "both" ? "lg:col-span-7" : "mx-auto w-full max-w-[760px]"}>
            {renderExeFrame()}
          </div>
        )}
      </div>

      {activeLiveUrl && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] px-4 py-2.5 text-xs text-[#5a606e]">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#16a34a]" aria-hidden="true" />
            <span>
              Beberapa website mengaktifkan <code className="font-mono-tabular">X-Frame-Options</code> sehingga memblokir pratinjau iframe web, namun tetap berjalan penuh di hasil build <strong className="text-[#111216]">.APK</strong> dan <strong className="text-[#111216]">.EXE</strong>.
            </span>
          </span>
        </div>
      )}
    </div>
  );
};
