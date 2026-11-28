import React, { useMemo, useState } from "react";
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Loader2,
  RefreshCw,
  Search,
  XCircle,
} from "lucide-react";
import type { BuildRecord, BuildStatus } from "../types/build";

interface BuildHistoryBentoProps {
  builds: BuildRecord[];
  loading: boolean;
  error: string | null;
  selectedId: string | null;
  realtimeActive: boolean;
  onSelect: (id: string) => void;
  onRefresh: () => void;
  onFocusUpload: () => void;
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
  onSelect,
  onRefresh,
  onFocusUpload,
}) => {
  const [statusFilter, setStatusFilter] = useState<"all" | BuildStatus>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filteredBuilds = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return builds.filter((b) => {
      const matchStatus = statusFilter === "all" || b.status === statusFilter;
      const matchQuery =
        !q ||
        b.project_name.toLowerCase().includes(q) ||
        b.version_name.toLowerCase().includes(q) ||
        b.id.toLowerCase().includes(q);
      return matchStatus && matchQuery;
    });
  }, [builds, statusFilter, searchQuery]);

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  return (
    <section
      aria-labelledby="history-bento-heading"
      className="bento-card flex flex-col p-6 lg:col-span-7"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="history-bento-heading" className="font-display text-lg font-bold text-[#111216]">
            Riwayat Build & Unduhan APK
          </h2>
          <p className="mt-0.5 text-xs text-[#5a606e]">
            {realtimeActive
              ? "Sinkronisasi Supabase Realtime aktif · Pembaruan otomatis"
              : "Penyimpanan persisten aktif · Siap dihubungkan ke Supabase Realtime"}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#5a606e]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari proyek atau ID..."
              aria-label="Cari riwayat build"
              className="w-44 rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] py-2 pl-8 pr-3 text-xs text-[#111216] placeholder:text-[#8b92a1] focus:border-[#b91c1c] focus:bg-white focus:outline-none sm:w-52"
            />
          </div>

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

      {/* Segmented status filter bar */}
      <div
        role="tablist"
        aria-label="Filter status build"
        className="mt-4 flex flex-wrap items-center gap-1 rounded-xl bg-[#f4f5f7] p-1"
      >
        {(
          [
            { id: "all", label: "Semua" },
            { id: "queued", label: "Queued" },
            { id: "building", label: "Building" },
            { id: "success", label: "Success" },
            { id: "failed", label: "Failed" },
          ] as const
        ).map((tab) => {
          const active = statusFilter === tab.id;
          return (
            <button
              key={tab.id}
              role="tab"
              aria-selected={active}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-[#b91c1c] ${
                active
                  ? "bg-white text-[#111216] shadow-xs"
                  : "text-[#5a606e] hover:text-[#111216]"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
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
              {builds.length === 0
                ? "Belum ada permintaan build APK"
                : "Tidak ada build yang cocok dengan filter"}
            </p>
            <p className="mt-1 max-w-sm text-xs leading-relaxed text-[#5a606e]">
              {builds.length === 0
                ? "Unggah arsip .zip proyek Android pada panel sebelah kiri untuk memulai build pertama."
                : "Ubah kata kunci pencarian atau pilih tab status lain untuk melihat riwayat."}
            </p>
            {builds.length === 0 && (
              <button
                type="button"
                onClick={onFocusUpload}
                className="bento-btn-primary mt-4 px-4 py-2 text-xs font-semibold"
              >
                Mulai Build Pertama
              </button>
            )}
          </div>
        ) : (
          filteredBuilds.map((item) => {
            const isSelected = selectedId === item.id;
            const canDownload =
              item.status === "success" && isSafeDownloadUrl(item.output_apk_url);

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
                className={`flex cursor-pointer flex-wrap items-center justify-between gap-3 rounded-xl px-3 py-3.5 transition-colors focus-visible:outline-2 focus-visible:outline-[#b91c1c] ${
                  isSelected ? "bg-[#f8f9fb]" : "hover:bg-[#f8f9fb]/70"
                }`}
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-[#111216]">
                    {item.project_name}
                  </p>
                  <p className="font-mono-tabular mt-0.5 truncate text-xs text-[#5a606e]">
                    v{item.version_name} · {item.build_type} · {item.id.slice(0, 8)} ·{" "}
                    {formatDateTime(item.created_at)}
                  </p>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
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
                    aria-label="Salin ID build"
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

                  {canDownload && item.output_apk_url && (
                    <a
                      href={item.output_apk_url}
                      download
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#111216] px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap transition-transform active:scale-[0.98] hover:bg-[#b91c1c]"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Unduh .apk</span>
                    </a>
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
