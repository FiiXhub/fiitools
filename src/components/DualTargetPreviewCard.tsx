import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  BatteryCharging,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  Loader2,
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
export type PreviewContentChoice = "custom-url" | PreviewSampleId;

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

interface InspectedSiteState {
  status: "idle" | "loading" | "ready" | "error";
  requestedUrl: string;
  finalUrl?: string;
  title?: string;
  description?: string;
  favicon?: string;
  html?: string;
  error?: string;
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
  sourceUrl = "",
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

  // Live Preview starts CLOSED until the user clicks "Live Preview"
  const [isPreviewOpen, setIsPreviewOpen] = useState<boolean>(false);
  const [targetTab, setTargetTab] = useState<PreviewTargetTab>(
    embeddedMode ? embeddedMode : "apk"
  );
  const [contentChoice, setContentChoice] = useState<PreviewContentChoice>(
    embeddedMode && sourceUrl.trim() ? "custom-url" : "saas-dashboard"
  );
  const [customUrlInput, setCustomUrlInput] = useState<string>("");
  const [urlError, setUrlError] = useState<string | null>(null);
  const [inspectedSite, setInspectedSite] = useState<InspectedSiteState>({
    status: "idle",
    requestedUrl: "",
  });

  const [apkAccent, setApkAccent] = useState<string>("#B91C1C");
  const [exeFrameless, setExeFrameless] = useState<boolean>(false);
  const [exeShowMenu, setExeShowMenu] = useState<boolean>(false);
  const [simToast, setSimToast] = useState<string | null>(null);
  const [simRoute, setSimRoute] = useState<"home" | "detail">("home");

  const activePreset = useMemo(() => {
    const fallback = PREVIEW_PRESETS[0];
    if (contentChoice === "custom-url") return fallback;
    return PREVIEW_PRESETS.find((p) => p.id === contentChoice) || fallback;
  }, [contentChoice]);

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

  const fetchLivePreviewUrl = useCallback(async (rawTarget: string) => {
    const safeUrl = sanitizeSafePreviewUrl(rawTarget);
    if (!safeUrl) {
      setUrlError("Masukkan alamat URL https:// atau http:// yang valid terlebih dahulu (misal: https://fiitools.web.id).");
      return false;
    }

    setUrlError(null);
    setInspectedSite({ status: "loading", requestedUrl: safeUrl });

    try {
      const res = await fetch(`/api/preview/inspect?url=${encodeURIComponent(safeUrl)}`);
      const data = (await res.json()) as {
        ok?: boolean;
        finalUrl?: string;
        title?: string;
        description?: string;
        favicon?: string;
        html?: string;
        error?: string;
      };

      if (!res.ok || !data.ok || !data.html) {
        setInspectedSite({
          status: "error",
          requestedUrl: safeUrl,
          finalUrl: data.finalUrl || safeUrl,
          title: data.title || new URL(safeUrl).hostname,
          error:
            data.error ||
            "Situs membatasi pengambilan pratinjau langsung di browser, namun tetap berjalan penuh di hasil kompilasi .APK / .EXE.",
        });
        return true;
      }

      setInspectedSite({
        status: "ready",
        requestedUrl: safeUrl,
        finalUrl: data.finalUrl || safeUrl,
        title: data.title || new URL(safeUrl).hostname,
        description: data.description,
        favicon: data.favicon,
        html: data.html,
      });
      return true;
    } catch {
      setInspectedSite({
        status: "error",
        requestedUrl: safeUrl,
        finalUrl: safeUrl,
        title: new URL(safeUrl).hostname,
        error: "Koneksi ke situs target gagal atau timeout saat mengambil pratinjau.",
      });
      return true;
    }
  }, []);

  // Automatically clear error if embedded URL changes
  useEffect(() => {
    if (embeddedMode && sourceUrl.trim()) {
      setUrlError(null);
    }
  }, [embeddedMode, sourceUrl]);

  const handleOpenLivePreview = async (overrideChoice?: PreviewContentChoice) => {
    const choiceToUse = overrideChoice ?? contentChoice;
    if (overrideChoice) {
      setContentChoice(overrideChoice);
    }

    if (choiceToUse === "custom-url") {
      const rawCandidate = embeddedMode ? sourceUrl : customUrlInput;
      if (!rawCandidate.trim()) {
        setUrlError(
          embeddedMode
            ? "Isi kolom Alamat URL Website terlebih dahulu, atau pilih salah satu contoh tampilan."
            : "Masukkan URL website https:// yang ingin diuji, atau pilih contoh tampilan."
        );
        return;
      }
      setIsPreviewOpen(true);
      await fetchLivePreviewUrl(rawCandidate);
      return;
    }

    setUrlError(null);
    setSimRoute("home");
    setIsPreviewOpen(true);
  };

  const renderViewportContent = (platform: "apk" | "exe") => {
    if (contentChoice === "custom-url") {
      if (inspectedSite.status === "loading") {
        return (
          <div className="flex h-full flex-col items-center justify-center bg-[#f8f9fb] p-5 text-center">
            <Loader2 className="h-7 w-7 animate-spin text-[#b91c1c]" aria-hidden="true" />
            <h4 className="font-display mt-3 text-sm text-[#111216]">
              Memuat Live Preview...
            </h4>
            <p className="mt-1 max-w-[240px] truncate text-xs text-[#5a606e]">
              {inspectedSite.requestedUrl}
            </p>
          </div>
        );
      }

      if (inspectedSite.status === "ready" && inspectedSite.html) {
        return (
          <iframe
            key={`${platform}-${inspectedSite.finalUrl}`}
            title={`Pratinjau ${platform === "apk" ? "Android APK" : "Windows EXE"}`}
            sandbox="allow-scripts allow-forms"
            referrerPolicy="no-referrer"
            srcDoc={inspectedSite.html}
            className="h-full w-full border-0 bg-white"
          />
        );
      }

      if (inspectedSite.status === "error") {
        return (
          <div className="flex h-full flex-col items-center justify-center bg-[#f8f9fb] p-5 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[#e2e4ea] bg-white text-[#b91c1c]">
              <Globe className="h-5 w-5" aria-hidden="true" />
            </div>
            <h4 className="font-display mt-3 text-sm text-[#111216]">
              {inspectedSite.title || "Situs Target Siap Dikompilasi"}
            </h4>
            <p className="mt-1.5 max-w-[280px] text-xs leading-relaxed text-[#5a606e]">
              {inspectedSite.error}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {inspectedSite.finalUrl && (
                <a
                  href={inspectedSite.finalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="bento-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs whitespace-nowrap"
                >
                  <span>Buka Tab Baru</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              )}
              <button
                type="button"
                onClick={() => handleOpenLivePreview("saas-dashboard")}
                className="bento-btn-primary px-3 py-1.5 text-xs whitespace-nowrap"
              >
                Lihat Contoh Simulasi
              </button>
            </div>
          </div>
        );
      }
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
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[11px] text-white"
                  style={{ backgroundColor: effectiveThemeColor }}
                >
                  {effectiveAppName.slice(0, 1).toUpperCase()}
                </div>
              )}
              <span className="truncate text-xs text-[#111216]">{effectiveAppName}</span>
            </div>
            <span className="shrink-0 text-[11px] text-[#5a606e]">
              {activePreset.domainLabel}
            </span>
          </div>

          {simRoute === "home" ? (
            <div className="mt-3.5 space-y-3">
              <div>
                <p className="font-subtitle text-sm text-[#b91c1c]">
                  {platform === "apk" ? "Android WebView Shell" : "Windows Electron Desktop"}
                </p>
                <h4 className="font-display mt-1 text-sm leading-snug text-[#111216]">
                  {activePreset.headline}
                </h4>
                <p className="mt-1 text-xs leading-relaxed text-[#5a606e]">
                  {activePreset.subtitle}
                </p>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {activePreset.metrics.map((m) => (
                  <div
                    key={m.label}
                    className="rounded-xl border border-[#e2e4ea] bg-white px-2.5 py-2"
                  >
                    <p className="text-xs text-[#111216]">{m.value}</p>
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
                className="bento-btn-primary w-full px-3 py-2 text-xs"
              >
                {activePreset.ctaLabel}
              </button>
            </div>
          ) : (
            <div className="mt-3.5 space-y-3">
              <button
                type="button"
                onClick={() => setSimRoute("home")}
                className="inline-flex cursor-pointer items-center gap-1 text-xs text-[#b91c1c] hover:underline"
              >
                <ArrowLeft className="h-3 w-3" aria-hidden="true" />
                <span>Kembali ke Beranda</span>
              </button>
              <div className="rounded-xl border border-[#e2e4ea] bg-white p-3">
                <p className="font-display text-xs text-[#111216]">
                  Status Sesi &amp; Bridge Native
                </p>
                <ul className="mt-2 space-y-1.5 text-xs text-[#5a606e]">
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

        <div className="mt-3 flex items-center justify-between border-t border-[#e2e4ea] pt-2 text-[11px] text-[#5a606e]">
          <span className="truncate">{effectivePackageId}</span>
          <span className="shrink-0">v{versionName}</span>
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
      <div className="flex w-full flex-col items-center">
        <div className="mb-2.5 flex w-full max-w-[300px] items-center justify-between gap-2 text-xs text-[#5a606e]">
          <span className="inline-flex items-center gap-1.5 text-[#111216]">
            <Smartphone className="h-3.5 w-3.5 shrink-0 text-[#b91c1c]" aria-hidden="true" />
            <span>Android (.APK)</span>
          </span>
          <span className="font-subtitle text-sm text-[#5a606e]">WebView · SDK 24+</span>
        </div>

        <div className="relative w-full max-w-[300px] rounded-[34px] border-[6px] border-[#111216] bg-[#111216] p-1 shadow-[0_18px_40px_rgba(17,18,22,0.16)]">
          <div className="flex h-[390px] flex-col overflow-hidden rounded-[26px] bg-white sm:h-[430px]">
            {!fullscreen && (
              <div
                className={`flex shrink-0 items-center justify-between px-4 py-1.5 text-[10px] transition-colors ${statusTextClass}`}
                style={{ backgroundColor: effectiveThemeColor }}
              >
                <span>09:41</span>
                <div className="h-2.5 w-10 rounded-full bg-black/25" aria-hidden="true" />
                <div className="flex items-center gap-1.5">
                  <Wifi className="h-3 w-3" aria-hidden="true" />
                  <BatteryCharging className="h-3.5 w-3.5" aria-hidden="true" />
                </div>
              </div>
            )}

            <div className="relative flex-1 overflow-hidden bg-white">
              {renderViewportContent("apk")}
              {simToast && (
                <div className="pointer-events-none absolute inset-x-3 bottom-3 rounded-xl bg-[#111216]/90 px-3 py-2 text-center text-xs text-white shadow-lg">
                  {simToast}
                </div>
              )}
            </div>

            <div className="flex shrink-0 items-center justify-between border-t border-[#e2e4ea] bg-[#f8f9fb] px-4 py-2 text-[11px] text-[#5a606e]">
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
                className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[#111216] transition-colors hover:bg-[#e2e4ea]"
              >
                <ArrowLeft className="h-3 w-3" aria-hidden="true" />
                <span>Back</span>
              </button>
              <span className="h-1 w-12 rounded-full bg-[#111216]/30" aria-hidden="true" />
              <button
                type="button"
                onClick={() => {
                  if (contentChoice === "custom-url") {
                    const urlTarget = embeddedMode ? sourceUrl : customUrlInput;
                    void fetchLivePreviewUrl(urlTarget);
                  } else {
                    showToast("Simulasi Android dimuat ulang.");
                  }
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
      <div className="flex w-full min-w-0 flex-col">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#5a606e]">
          <span className="inline-flex items-center gap-1.5 text-[#111216]">
            <Monitor className="h-3.5 w-3.5 shrink-0 text-[#b91c1c]" aria-hidden="true" />
            <span>Windows Desktop (.EXE)</span>
          </span>
          <span className="font-subtitle text-sm text-[#5a606e]">
            Electron x64 · {windowWidth}×{windowHeight}
          </span>
        </div>

        <div className="flex h-[370px] w-full flex-col overflow-hidden rounded-2xl border border-[#cfd4de] bg-white shadow-[0_18px_40px_rgba(17,18,22,0.12)] sm:h-[442px]">
          {!effectiveFrameless ? (
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#e2e4ea] bg-[#f4f5f7] px-3 py-2">
              <div className="flex items-center gap-2 min-w-0">
                {iconPreviewUrl ? (
                  <img
                    src={iconPreviewUrl}
                    alt={effectiveAppName}
                    className="h-4 w-4 shrink-0 rounded object-cover"
                  />
                ) : (
                  <span
                    className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-[9px] text-white"
                    style={{ backgroundColor: effectiveThemeColor }}
                  >
                    {effectiveAppName.slice(0, 1).toUpperCase()}
                  </span>
                )}
                <span className="truncate text-xs text-[#111216]">
                  {effectiveAppName} — Windows Portable
                </span>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (contentChoice === "custom-url") {
                      const urlTarget = embeddedMode ? sourceUrl : customUrlInput;
                      void fetchLivePreviewUrl(urlTarget);
                    } else {
                      showToast("Jendela .EXE dimuat ulang.");
                    }
                  }}
                  title="Muat Ulang Halaman"
                  className="rounded p-1 text-[#5a606e] hover:bg-[#e2e4ea] hover:text-[#111216]"
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                </button>
                <span className="hidden h-5 w-6 items-center justify-center rounded text-[#5a606e] sm:inline-flex">
                  <Minus className="h-3 w-3" aria-hidden="true" />
                </span>
                <span className="hidden h-5 w-6 items-center justify-center rounded text-[#5a606e] sm:inline-flex">
                  <Maximize2 className="h-2.5 w-2.5" aria-hidden="true" />
                </span>
                <button
                  type="button"
                  onClick={() => setIsPreviewOpen(false)}
                  aria-label="Tutup jendela pratinjau"
                  className="inline-flex h-5 w-6 cursor-pointer items-center justify-center rounded text-[#5a606e] hover:bg-[#b91c1c] hover:text-white"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : (
            <div className="flex shrink-0 items-center justify-between border-b border-[#e2e4ea] bg-[#111216] px-3.5 py-1.5 text-xs text-white/85">
              <span className="truncate">Frameless Desktop Window</span>
              <span className="truncate">{effectiveAppName}.exe</span>
            </div>
          )}

          {effectiveShowMenu && !effectiveFrameless && (
            <div className="flex shrink-0 flex-wrap items-center gap-4 border-b border-[#e2e4ea] bg-white px-3.5 py-1 text-xs text-[#5a606e]">
              <span>Berkas</span>
              <span>Tampilan</span>
              <span>Unduhan</span>
              <span>Bantuan</span>
            </div>
          )}

          <div className="relative flex-1 overflow-hidden bg-white">
            {renderViewportContent("exe")}
            {simToast && (
              <div className="pointer-events-none absolute right-3 bottom-3 rounded-xl bg-[#111216]/90 px-3 py-2 text-xs text-white shadow-lg">
                {simToast}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  // EMBEDDED BUILDER MODE (WebToApkView / WebToExeView)
  if (embeddedMode) {
    return (
      <div className="rounded-2xl border border-[#e2e4ea] bg-[#f8f9fb] p-4 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h3 className="font-display text-sm text-[#111216]">
              Live Preview {embeddedMode === "apk" ? "Aplikasi Android (.APK)" : "Aplikasi Windows (.EXE)"}
            </h3>
            <p className="font-subtitle mt-0.5 text-sm text-[#5a606e]">
              Pilih contoh tampilan atau URL website Anda, lalu klik Live Preview untuk menguji hasil runtime.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              if (isPreviewOpen) {
                setIsPreviewOpen(false);
              } else {
                void handleOpenLivePreview();
              }
            }}
            className={`${
              isPreviewOpen ? "bento-btn-secondary" : "bento-btn-primary"
            } inline-flex min-h-[42px] items-center justify-center gap-2 px-4 py-2 text-xs whitespace-nowrap shrink-0`}
          >
            {isPreviewOpen ? (
              <>
                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Tutup Live Preview</span>
              </>
            ) : (
              <>
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Buka Live Preview</span>
              </>
            )}
          </button>
        </div>

        {/* Picker: Target URL vs Contoh Tampilan */}
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: "custom-url", label: "URL Website Anda" },
              { id: "saas-dashboard", label: "Contoh: Portal SaaS" },
              { id: "storefront", label: "Contoh: Toko & Katalog" },
              { id: "media-utility", label: "Contoh: Tool Utilitas" },
            ] as const
          ).map((opt) => {
            const active = contentChoice === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setContentChoice(opt.id);
                  if (isPreviewOpen) {
                    void handleOpenLivePreview(opt.id);
                  }
                }}
                className={`cursor-pointer rounded-xl border px-3 py-1.5 text-xs whitespace-nowrap transition-colors ${
                  active
                    ? "border-[#b91c1c] bg-[#b91c1c] text-white"
                    : "border-[#e2e4ea] bg-white text-[#111216] hover:border-[#cbd0dc]"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {urlError && (
          <p className="text-xs text-[#dc2626]">{urlError}</p>
        )}

        {isPreviewOpen && (
          <div className="bento-enter border-t border-[#e2e4ea] pt-4">
            {embeddedMode === "apk" ? renderApkFrame() : renderExeFrame()}
          </div>
        )}
      </div>
    );
  }

  // STANDALONE LANDING PAGE MODE
  return (
    <div className="space-y-4">
      {/* On-Demand Launcher Bar */}
      <div className="rounded-2xl border border-[#e2e4ea] bg-[#f8f9fb] p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-end">
          {/* Step 1: Pilih Platform (.APK / .EXE / Keduanya) */}
          <div className="lg:col-span-5">
            <p className="font-subtitle mb-1.5 text-sm text-[#b91c1c]">
              1. Pilih Target Aplikasi
            </p>
            <div className="flex flex-wrap gap-1.5 rounded-xl border border-[#e2e4ea] bg-white p-1">
              {(
                [
                  { id: "apk", label: "Android .APK" },
                  { id: "exe", label: "Windows .EXE" },
                  { id: "both", label: "APK & EXE" },
                ] as const
              ).map((tab) => {
                const active = targetTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setTargetTab(tab.id)}
                    className={`flex-1 cursor-pointer rounded-lg px-3 py-2 text-xs whitespace-nowrap transition-colors ${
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
          </div>

          {/* Step 2: Pilih Contoh Tampilan atau URL Website */}
          <div className="lg:col-span-7">
            <p className="font-subtitle mb-1.5 text-sm text-[#b91c1c]">
              2. Pilih Contoh Tampilan atau Uji URL Website
            </p>
            <div className="flex flex-wrap gap-1.5 rounded-xl border border-[#e2e4ea] bg-white p-1">
              {(
                [
                  { id: "saas-dashboard", label: "Portal SaaS" },
                  { id: "storefront", label: "Toko & Katalog" },
                  { id: "media-utility", label: "Tool Utilitas" },
                  { id: "custom-url", label: "URL Website Live" },
                ] as const
              ).map((preset) => {
                const active = contentChoice === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setContentChoice(preset.id);
                      setUrlError(null);
                      setSimRoute("home");
                      if (isPreviewOpen && preset.id !== "custom-url") {
                        void handleOpenLivePreview(preset.id);
                      }
                    }}
                    className={`flex-1 cursor-pointer rounded-lg px-3 py-2 text-xs whitespace-nowrap transition-colors ${
                      active
                        ? "bg-[#b91c1c] text-white"
                        : "text-[#5a606e] hover:text-[#111216]"
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Custom URL field when "URL Website Live" is chosen + Primary Launch Action */}
        <div className="flex flex-col gap-3 border-t border-[#e2e4ea] pt-4 sm:flex-row sm:items-center sm:justify-between">
          {contentChoice === "custom-url" ? (
            <div className="relative flex-1">
              <Globe
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5a606e]"
                aria-hidden="true"
              />
              <input
                type="url"
                value={customUrlInput}
                onChange={(e) => {
                  setCustomUrlInput(e.target.value);
                  if (urlError) setUrlError(null);
                }}
                placeholder="Masukkan URL website Anda (contoh: https://fiitools.web.id)"
                aria-label="Alamat website untuk pratinjau APK dan EXE"
                className="w-full rounded-xl border border-[#e2e4ea] bg-white py-2.5 pl-9 pr-3 text-xs text-[#111216] focus:border-[#b91c1c] focus:outline-none"
              />
            </div>
          ) : (
            <p className="text-xs leading-relaxed text-[#5a606e]">
              Contoh terpilih:{" "}
              <span className="text-[#111216]">{activePreset.appName}</span>{" "}
              ({targetTab === "apk" ? "Android .APK" : targetTab === "exe" ? "Windows .EXE" : "Android .APK & Windows .EXE"}).
              Klik tombol di samping untuk membuka pratinjau interaktif.
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleOpenLivePreview()}
              className="bento-btn-primary inline-flex min-h-[44px] items-center justify-center gap-2 px-5 py-2.5 text-xs whitespace-nowrap"
            >
              <Eye className="h-4 w-4" aria-hidden="true" />
              <span>{isPreviewOpen ? "Muat Ulang Live Preview" : "Tampilkan Live Preview"}</span>
            </button>

            {isPreviewOpen && (
              <button
                type="button"
                onClick={() => setIsPreviewOpen(false)}
                className="bento-btn-secondary inline-flex min-h-[44px] items-center justify-center gap-1.5 px-4 py-2.5 text-xs whitespace-nowrap"
              >
                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Tutup</span>
              </button>
            )}
          </div>
        </div>

        {urlError && (
          <p className="text-xs text-[#dc2626]">{urlError}</p>
        )}
      </div>

      {/* Rendered ONLY after user explicitly clicks "Tampilkan Live Preview" */}
      {isPreviewOpen && (
        <div className="bento-enter space-y-4 rounded-2xl border border-[#e2e4ea] bg-white p-4 sm:p-6">
          {/* Quick Frame Options */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e4ea] pb-3 text-xs text-[#5a606e]">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-[#111216]">Warna Status Bar APK:</span>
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

            {(targetTab === "exe" || targetTab === "both") && (
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={exeFrameless}
                    onChange={(e) => setExeFrameless(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#b91c1c]"
                  />
                  <span className="text-[#111216]">Mode Frameless (.EXE)</span>
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={exeShowMenu}
                    disabled={exeFrameless}
                    onChange={(e) => setExeShowMenu(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#b91c1c]"
                  />
                  <span className={exeFrameless ? "opacity-50" : "text-[#111216]"}>
                    Menu Bar (.EXE)
                  </span>
                </label>
              </div>
            )}
          </div>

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
              <div className={targetTab === "both" ? "lg:col-span-7 min-w-0" : "mx-auto w-full max-w-[780px] min-w-0"}>
                {renderExeFrame()}
              </div>
            )}
          </div>

          {isStandalone && contentChoice === "custom-url" && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] px-4 py-2.5 text-xs text-[#5a606e]">
              <span className="inline-flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#16a34a]" aria-hidden="true" />
                <span>
                  Pratinjau URL Website diproses aman melalui server sandbox sehingga situs yang memasang header pembatas embed tetap dapat diperiksa tanpa error bingkai.
                </span>
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
