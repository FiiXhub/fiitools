import React, { useMemo, useState } from "react";
import {
  Ban,
  Bell,
  BellOff,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Loader2,
  QrCode,
  RefreshCw,
  Search,
  Trash2,
  Usb,
  X,
  XCircle,
} from "lucide-react";
import { isExeBuild, type BuildRecord, type BuildStatus } from "../types/build";
import { ModernSelect } from "./ModernSelect";

interface BuildHistoryBentoProps {
  builds: BuildRecord[];
  loading: boolean;
  error: string | null;
  selectedId: string | null;
  realtimeActive: boolean;
  notificationsEnabled: boolean;
  notificationPermission: NotificationPermission | "unsupported";
  onToggleNotifications: () => void;
  onSelect: (id: string) => void;
  onRefresh: () => void;
  onFocusUpload: () => void;
  onInstallUsb: (build: BuildRecord) => void;
  onOpenQr?: (build: BuildRecord) => void;
  onSyncBuild?: (build: BuildRecord) => void;
  onCancelBuild?: (build: BuildRecord) => void;
  onDeleteBuild?: (build: BuildRecord) => void;
  onDownloadBuild?: (build: BuildRecord) => void;
  busyBuildId?: string | null;
  title?: string;
  subtitle?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyActionLabel?: string;
  colSpanClass?: string;
}

function formatBuildSourceLabel(sourceType?: string): string {
  const st = (sourceType || "").toLowerCase();
  if (st === "exe_zip") return "Electron .EXE";
  if (st === "exe_web_url") return "Web URL -> .EXE";
  if (st === "exe_web_github") return "Web GitHub -> .EXE";
  if (st === "exe_web_html") return "Web HTML -> .EXE";
  if (st === "exe_web_zip") return "Web ZIP -> .EXE";
  if (st === "web_url" || st === "url") return "Web URL";
  if (st === "web_github" || st === "github") return "Web GitHub";
  if (st === "web_html" || st === "html") return "Web HTML";
  if (st === "web_zip" || st === "zip") return "Web ZIP";
  return "Gradle .APK";
}

function isSafeDownloadUrl(url: string | null): boolean {
  if (!url) return false;
  return url.startsWith("https://") || url.startsWith("http://") || url.startsWith("/api/");
}

function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export const BuildHistoryBento: React.FC<BuildHistoryBentoProps> = ({
  builds,
  loading,
  error,
  selectedId,
  realtimeActive,
  notificationsEnabled,
  notificationPermission,
  onToggleNotifications,
  onSelect,
  onRefresh,
  onFocusUpload,
  onInstallUsb,
  onOpenQr,
  onSyncBuild,
  onCancelBuild,
  onDeleteBuild,
  onDownloadBuild,
  busyBuildId = null,
  title = "Riwayat Build & Unduhan APK",
  subtitle,
  emptyTitle = "Belum ada permintaan build APK",
  emptyDescription = "Unggah arsip .zip atau ambil repo GitHub pada panel konfigurasi untuk memulai build pertama.",
  emptyActionLabel = "Mulai Build Pertama",
  colSpanClass = "lg:col-span-7",
}) => {
  const [statusFilter, setStatusFilter] = useState<"all" | BuildStatus>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filteredBuilds = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return builds.filter((b) => {
      const name = String(b.project_name || "").toLowerCase();
      const ver = String(b.version_name || "").toLowerCase();
      const st = String(b.status || "").toLowerCase();
      const bid = String(b.id || "").toLowerCase();
      const matchStatus = statusFilter === "all" || b.status === statusFilter;
      const matchQuery = !q || name.includes(q) || ver.includes(q) || st.includes(q) || bid.includes(q);
      return matchStatus && matchQuery;
    });
  }, [builds, statusFilter, searchQuery]);

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const hasActiveFilter = statusFilter !== "all" || searchQuery.trim().length > 0;

  const notificationLabel =
    notificationPermission === "unsupported"
      ? "Notifikasi N/A"
      : notificationPermission === "denied"
      ? "Notifikasi Diblokir"
      : notificationsEnabled && notificationPermission === "granted"
      ? "Notifikasi Aktif"
      : "Aktifkan Notifikasi";

  return (
    <section
      aria-labelledby="history-bento-heading"
      className={`bento-card flex min-w-0 flex-col p-4 sm:p-6 ${colSpanClass}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="history-bento-heading" className="font-display text-lg font-bold text-[#111216]">
            {title}
          </h2>
          <p className="mt-0.5 text-xs text-[#5a606e]">
            {subtitle ||
              (realtimeActive
                ? "Sinkronisasi Cloud Fii Real-Time aktif · Pembaruan otomatis"
                : "Penyimpanan Cloud Fii aktif · Pembaruan status terpantau")}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleNotifications}
            disabled={
              notificationPermission === "unsupported" || notificationPermission === "denied"
            }
            aria-pressed={notificationsEnabled && notificationPermission === "granted"}
            title={
              notificationPermission === "denied"
                ? "Izin notifikasi diblokir di pengaturan browser Anda"
                : "Aktifkan notifikasi browser saat build selesai atau gagal"
            }
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-[#b91c1c] disabled:cursor-not-allowed disabled:opacity-60 ${
              notificationsEnabled && notificationPermission === "granted"
                ? "border-[#b91c1c] bg-red-50/70 text-[#b91c1c]"
                : "border-[#e2e4ea] bg-white text-[#111216] hover:bg-[#f8f9fb]"
            }`}
          >
            {notificationsEnabled && notificationPermission === "granted" ? (
              <Bell className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <BellOff className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{notificationLabel}</span>
          </button>

          <button
            type="button"
            onClick={onRefresh}
            aria-label="Muat ulang riwayat build"
            className="bento-btn-secondary inline-flex items-center justify-center p-2 focus-visible:outline-2 focus-visible:outline-[#b91c1c]"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Search input + Status dropdown filter bar */}
      <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="relative min-w-0 w-full flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#5a606e]"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama proyek, versi, status, atau ID..."
            aria-label="Cari riwayat build berdasarkan nama proyek, versi, atau status"
            className="w-full rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] py-2 pl-8 pr-8 text-xs text-[#111216] placeholder:text-[#8b92a1] focus:border-[#b91c1c] focus:bg-white focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Hapus kata kunci pencarian"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5a606e] hover:text-[#111216]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex w-full items-center gap-2 sm:w-auto sm:shrink-0">
          <div className="min-w-0 flex-1 sm:w-44 sm:flex-none">
            <ModernSelect<"all" | BuildStatus>
              id="build-status-filter"
              ariaLabel="Filter berdasarkan status build"
              value={statusFilter}
              onChange={(val) => setStatusFilter(val)}
              align="right"
              options={[
                { value: "all", label: "Semua Status" },
                { value: "queued", label: "Queued", description: "Menunggu antrean" },
                { value: "building", label: "Building", description: "Sedang dikompilasi" },
                { value: "success", label: "Success", description: "Berkas siap diunduh" },
                { value: "failed", label: "Failed", description: "Gagal kompilasi" },
              ]}
            />
          </div>

          {hasActiveFilter && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setStatusFilter("all");
              }}
              className="bento-btn-secondary px-3 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Build rows list */}
      <div className="mt-4 flex-1 divide-y divide-[#e2e4ea]">
        {loading ? (
          <div className="space-y-3 py-4" aria-busy="true">
            {[1, 2, 3].map((row) => (
              <div key={row} className="flex items-center justify-between py-2">
                <div className="space-y-2">
                  <div className="h-4 w-40 animate-pulse rounded bg-[#e2e4ea]" />
                  <div className="h-3 w-56 animate-pulse rounded bg-[#f0f2f5]" />
                </div>
                <div className="h-8 w-24 animate-pulse rounded-xl bg-[#f0f2f5]" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="py-10 text-center">
            <p className="text-sm font-medium text-[#dc2626]">{error}</p>
            <button
              type="button"
              onClick={onRefresh}
              className="bento-btn-secondary mt-3 px-4 py-2 text-xs font-semibold"
            >
              Coba Lagi
            </button>
          </div>
        ) : filteredBuilds.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <p className="font-display text-sm font-semibold text-[#111216]">
              {builds.length === 0 ? emptyTitle : "Tidak ada build yang cocok dengan filter"}
            </p>
            <p className="mt-1 max-w-sm text-xs leading-relaxed text-[#5a606e]">
              {builds.length === 0
                ? emptyDescription
                : "Ubah kata kunci pencarian atau pilih status lain dari dropdown filter."}
            </p>
            {builds.length === 0 && (
              <button
                type="button"
                onClick={onFocusUpload}
                className="bento-btn-primary mt-4 px-4 py-2 text-xs font-semibold"
              >
                {emptyActionLabel}
              </button>
            )}
          </div>
        ) : (
          filteredBuilds.map((item) => {
            const isSelected = selectedId === item.id;
            const isExe = isExeBuild(item);
            const canDownload =
              item.status === "success" && isSafeDownloadUrl(item.output_apk_url);
            const isActiveJob = item.status === "queued" || item.status === "building";
            const isBusy = busyBuildId === item.id;
            const confirmingDelete = confirmDeleteId === item.id;

            return (
              <div
                key={item.id}
                onClick={() => onSelect(item.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelect(item.id);
                  }
                }}
                className={`flex min-w-0 cursor-pointer flex-col gap-3 rounded-xl px-3 py-3.5 transition-colors sm:flex-row sm:items-center sm:justify-between focus-visible:outline-2 focus-visible:outline-[#b91c1c] ${
                  isSelected ? "bg-[#f8f9fb]" : "hover:bg-[#f8f9fb]/70"
                }`}
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-[#111216]">
                    {item.project_name || "Proyek Tanpa Nama"}
                  </p>
                  <p className="font-mono-tabular mt-0.5 truncate text-xs text-[#5a606e]">
                    v{item.version_name || "1.0.0"} · {isExe ? "Portable x64" : item.build_type || "debug"} · {formatBuildSourceLabel(item.source_type)} ·{" "}
                    {String(item.id || "").slice(0, 8)} · {formatDateTime(item.created_at)}
                  </p>
                </div>

                <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                      item.status === "success"
                        ? "text-[#16a34a]"
                        : item.status === "failed"
                        ? "text-[#dc2626]"
                        : item.status === "building"
                        ? "text-[#d97706]"
                        : "text-[#5a606e]"
                    }`}
                  >
                    {item.status === "success" && (
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {item.status === "failed" && (
                      <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {item.status === "building" && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    )}
                    {item.status === "queued" && (
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span className="capitalize">{item.status}</span>
                  </span>

                  <button
                    type="button"
                    aria-label={isExe ? "Salin ID atau URL EXE" : "Salin ID atau URL APK"}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCopy(item.id, item.output_apk_url || item.id);
                    }}
                    className="bento-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap"
                  >
                    {copiedId === item.id ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#16a34a]" aria-hidden="true" />
                        <span>Tersalin</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span className="hidden sm:inline">Salin</span>
                      </>
                    )}
                  </button>

                  {isActiveJob && onSyncBuild && (
                    <button
                      type="button"
                      disabled={isBusy}
                      aria-label="Sinkronkan status build"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSyncBuild(item);
                      }}
                      className="bento-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${isBusy ? "animate-spin" : ""}`}
                        aria-hidden="true"
                      />
                      <span>Sync</span>
                    </button>
                  )}

                  {isActiveJob && onCancelBuild && (
                    <button
                      type="button"
                      disabled={isBusy}
                      aria-label="Batalkan antrean build"
                      onClick={(e) => {
                        e.stopPropagation();
                        onCancelBuild(item);
                      }}
                      className="bento-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#dc2626] hover:bg-red-50 whitespace-nowrap disabled:opacity-50"
                    >
                      <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Batalkan</span>
                    </button>
                  )}

                  {canDownload && item.output_apk_url && (
                    <>
                      {!isExe && onOpenQr && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenQr(item);
                          }}
                          className="bento-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap"
                        >
                          <QrCode className="h-3.5 w-3.5 text-[#b91c1c]" aria-hidden="true" />
                          <span>QR HP</span>
                        </button>
                      )}

                      {!isExe && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onInstallUsb(item);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[#b91c1c] bg-white px-3 py-1.5 text-xs font-semibold text-[#b91c1c] whitespace-nowrap transition-colors hover:bg-red-50/70 focus-visible:outline-2 focus-visible:outline-[#b91c1c]"
                        >
                          <Usb className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Install USB</span>
                        </button>
                      )}

                      {onDownloadBuild ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={(e) => {
                            e.stopPropagation();
                            onDownloadBuild(item);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#111216] px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap transition-transform active:scale-[0.98] hover:bg-[#b91c1c] disabled:opacity-50"
                        >
                          {isBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <span>{isExe ? "Unduh .exe" : "Unduh .apk"}</span>
                        </button>
                      ) : (
                        <a
                          href={item.output_apk_url}
                          download
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#111216] px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap transition-transform active:scale-[0.98] hover:bg-[#b91c1c]"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{isExe ? "Unduh .exe" : "Unduh .apk"}</span>
                        </a>
                      )}
                    </>
                  )}

                  {onDeleteBuild && (
                    confirmingDelete ? (
                      <div
                        className="inline-flex items-center gap-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setConfirmDeleteId(null);
                            onDeleteBuild(item);
                          }}
                          className="rounded-lg bg-[#dc2626] px-2.5 py-1.5 text-[11px] font-semibold text-white whitespace-nowrap hover:bg-red-700 disabled:opacity-50"
                        >
                          Ya, Hapus
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="bento-btn-secondary px-2 py-1.5 text-[11px] font-semibold whitespace-nowrap"
                        >
                          Batal
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        aria-label={`Hapus build ${item.project_name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmDeleteId(item.id);
                        }}
                        className="bento-btn-secondary inline-flex items-center justify-center p-1.5 text-[#5a606e] hover:text-[#dc2626] disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
};
