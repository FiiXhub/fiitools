"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Bell,
  BellOff,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  FileArchive,
  Loader2,
  Search,
  Terminal,
  Upload,
  Usb,
  XCircle,
} from "lucide-react";
import { UsbInstallModal } from "@/components/UsbInstallModal";
import { WebToApkPanel } from "@/components/WebToApkPanel";
import { BuildRecord, BuildStatus, BuildType, getPublicSupabaseClient } from "@/lib/supabase";
import {
  formatUploadErrorMessage,
  uploadProjectArchive,
} from "@/lib/zipOptimizer";

const NOTIFICATION_PREF_KEY = "fiitools_notifications_enabled";

const MAX_BYTES = 250 * 1024 * 1024;

export default function FiiToolsDashboard() {
  const [activeTab, setActiveTab] = useState<"console" | "web2apk">("console");
  const [builds, setBuilds] = useState<BuildRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | BuildStatus>("all");
  const [searchQuery, setSearchQuery] = useState("");

  // Upload & Build Form
  const [projectName, setProjectName] = useState("");
  const [versionName, setVersionName] = useState("1.0.0");
  const [buildType, setBuildType] = useState<BuildType>("debug");
  const [createRelease, setCreateRelease] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [usbInstallBuild, setUsbInstallBuild] = useState<BuildRecord | null>(null);
  const [notificationPermission, setNotificationPermission] = useState<
    NotificationPermission | "unsupported"
  >("default");
  const [notificationsEnabled, setNotificationsEnabled] = useState(false);

  const prevStatusMapRef = useRef<Map<string, BuildStatus>>(new Map());
  const seededRef = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof Notification === "undefined") {
      setNotificationPermission("unsupported");
      return;
    }
    setNotificationPermission(Notification.permission);
    try {
      setNotificationsEnabled(window.localStorage.getItem(NOTIFICATION_PREF_KEY) === "true");
    } catch {
      // Ignore storage errors
    }
  }, []);

  const notifyTransition = useCallback(
    (build: BuildRecord, prevStatus: BuildStatus | undefined) => {
      if (
        prevStatus !== "building" ||
        (build.status !== "success" && build.status !== "failed")
      ) {
        return;
      }
      if (
        !notificationsEnabled ||
        typeof Notification === "undefined" ||
        Notification.permission !== "granted"
      ) {
        return;
      }
      const ok = build.status === "success";
      const n = new Notification(
        ok ? "FiiTools · Build APK Selesai" : "FiiTools · Build APK Gagal",
        {
          body: ok
            ? `${build.project_name} (v${build.version_name} · ${build.build_type}) siap diunduh.`
            : `${build.project_name} (v${build.version_name} · ${build.build_type}) gagal dikompilasi.`,
          icon: "/fiitools-logo.png",
          tag: `fiitools-build-${build.id}-${build.status}`,
        }
      );
      n.onclick = () => {
        window.focus();
        setSelectedId(build.id);
        n.close();
      };
    },
    [notificationsEnabled]
  );

  useEffect(() => {
    const map = prevStatusMapRef.current;
    if (!seededRef.current) {
      if (!loading) {
        builds.forEach((b) => map.set(b.id, b.status));
        seededRef.current = true;
      }
      return;
    }
    for (const b of builds) {
      const prev = map.get(b.id);
      if (prev && prev !== b.status) {
        notifyTransition(b, prev);
      }
      map.set(b.id, b.status);
    }
  }, [builds, loading, notifyTransition]);

  const handleToggleNotifications = async () => {
    if (typeof Notification === "undefined") {
      setNotificationPermission("unsupported");
      return;
    }
    if (Notification.permission === "default") {
      const perm = await Notification.requestPermission();
      setNotificationPermission(perm);
      const granted = perm === "granted";
      setNotificationsEnabled(granted);
      try {
        window.localStorage.setItem(NOTIFICATION_PREF_KEY, String(granted));
      } catch {
        // Ignore
      }
      return;
    }
    setNotificationPermission(Notification.permission);
    if (Notification.permission === "granted") {
      setNotificationsEnabled((prev) => {
        const next = !prev;
        try {
          window.localStorage.setItem(NOTIFICATION_PREF_KEY, String(next));
        } catch {
          // Ignore
        }
        return next;
      });
    }
  };

  useEffect(() => {
    const supabase = getPublicSupabaseClient();

    const loadInitial = async () => {
      const { data } = await supabase
        .from("builds")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(50);

      if (data) {
        setBuilds(data as BuildRecord[]);
        if (data.length > 0) setSelectedId((prev) => prev || data[0].id);
      }
      setLoading(false);
    };

    loadInitial();

    const channel = supabase
      .channel("fiitools-builds-realtime")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "builds" },
        (payload) => {
          if (payload.eventType === "INSERT") {
            const incoming = payload.new as BuildRecord;
            setBuilds((prev) => [incoming, ...prev.filter((b) => b.id !== incoming.id)]);
            setSelectedId(incoming.id);
          } else if (payload.eventType === "UPDATE") {
            const updated = payload.new as BuildRecord;
            setBuilds((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
          } else if (payload.eventType === "DELETE") {
            const deletedId = (payload.old as { id: string }).id;
            setBuilds((prev) => prev.filter((b) => b.id !== deletedId));
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  // Safety-net polling saat ada build berstatus queued/building agar UI tidak tertinggal bila Realtime terputus
  useEffect(() => {
    const hasActiveBuild = builds.some(
      (b) => b.status === "queued" || b.status === "building"
    );
    if (!hasActiveBuild) return;

    const timer = window.setInterval(async () => {
      try {
        const res = await fetch("/api/builds", { cache: "no-store" });
        const data = await res.json();
        if (res.ok && Array.isArray(data.builds)) {
          setBuilds(data.builds as BuildRecord[]);
        }
      } catch {
        // Ignore transient network errors
      }
    }, 15000);

    return () => window.clearInterval(timer);
  }, [builds]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!selectedFile) {
      setFormError("Pilih file arsip .zip proyek Android terlebih dahulu.");
      return;
    }
    if (!selectedFile.name.toLowerCase().endsWith(".zip")) {
      setFormError("Hanya arsip .zip yang didukung.");
      return;
    }
    if (selectedFile.size > MAX_BYTES) {
      setFormError("Ukuran file melebihi batas 250 MB.");
      return;
    }

    try {
      setSubmitting(true);
      setUploadProgress(0);

      const inputFilePath = await uploadProjectArchive(
        selectedFile,
        setUploadProgress,
        () => {}
      );

      // 3. Catat ke Supabase DB & Trigger GitHub Actions
      const trigRes = await fetch("/api/builds/trigger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          project_name: projectName,
          version_name: versionName,
          build_type: buildType,
          input_file_path: inputFilePath,
          create_release: createRelease,
        }),
      });
      const trigData = await trigRes.json();
      if (!trigRes.ok) throw new Error(trigData.error || "Gagal memicu build.");

      setSelectedFile(null);
      setProjectName("");
      setUploadProgress(0);
    } catch (err) {
      const raw = err instanceof Error ? err.message : "Gagal memproses build.";
      setFormError(formatUploadErrorMessage(raw));
    } finally {
      setSubmitting(false);
    }
  };

  const filteredBuilds = useMemo(() => {
    return builds.filter((b) => {
      const matchStatus = statusFilter === "all" || b.status === statusFilter;
      const q = searchQuery.trim().toLowerCase();
      const matchSearch =
        !q ||
        b.project_name.toLowerCase().includes(q) ||
        b.id.toLowerCase().includes(q) ||
        b.status.toLowerCase().includes(q) ||
        b.version_name.toLowerCase().includes(q);
      return matchStatus && matchSearch;
    });
  }, [builds, statusFilter, searchQuery]);

  const selectedBuild = useMemo(
    () => builds.find((b) => b.id === selectedId) || filteredBuilds[0] || null,
    [builds, selectedId, filteredBuilds]
  );

  const metrics = useMemo(() => {
    const total = builds.length;
    const successCount = builds.filter((b) => b.status === "success").length;
    const activeCount = builds.filter((b) => b.status === "queued" || b.status === "building").length;
    const finished = builds.filter((b) => b.status === "success" || b.status === "failed");
    const rate = finished.length > 0 ? Math.round((successCount / finished.length) * 100) : 0;
    return { total, successCount, activeCount, rate };
  }, [builds]);

  const copyText = (id: string, value: string) => {
    navigator.clipboard.writeText(value);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  return (
    <div className="min-h-screen px-4 py-6 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-[1360px] space-y-4">
        <header className="flex items-center justify-between gap-8 rounded-3xl border border-[#e2e4ea] bg-white px-6 py-4">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab("console");
            }}
            className="flex items-center gap-3 whitespace-nowrap shrink-0"
          >
            <img
              src="/fiitools-logo.png"
              alt="Logo FiiTools"
              className="h-9 w-9 rounded-xl object-contain"
            />
            <span className="font-display text-lg font-bold tracking-tight text-[#111216]">
              FiiTools
            </span>
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#5a606e]">
            <button
              type="button"
              onClick={() => setActiveTab("console")}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                activeTab === "console"
                  ? "text-[#111216] underline decoration-[#b91c1c] decoration-2 underline-offset-8"
                  : "hover:text-[#111216]"
              }`}
            >
              Build Console
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("web2apk")}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                activeTab === "web2apk"
                  ? "text-[#111216] underline decoration-[#b91c1c] decoration-2 underline-offset-8"
                  : "hover:text-[#111216]"
              }`}
            >
              Web ke APK
            </button>
            <a
              href="#history"
              onClick={() => setActiveTab("console")}
              className="whitespace-nowrap shrink-0 hover:text-[#111216]"
            >
              Riwayat APK
            </a>
            <a
              href="#inspector"
              onClick={() => setActiveTab("console")}
              className="whitespace-nowrap shrink-0 hover:text-[#111216]"
            >
              Inspeksi Log
            </a>
          </nav>

          <a
            href="#upload"
            onClick={() => setActiveTab("console")}
            className="inline-flex items-center gap-2 rounded-xl bg-[#b91c1c] px-4 py-2 text-xs font-semibold text-white transition-transform active:scale-[0.98] whitespace-nowrap shrink-0 hover:bg-[#991b1b] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b91c1c]"
          >
            Unggah Proyek
          </a>
        </header>

        <div className="flex md:hidden items-center gap-1 rounded-2xl border border-[#e2e4ea] bg-white p-1">
          <button
            type="button"
            onClick={() => setActiveTab("console")}
            className={`flex-1 rounded-xl py-2 text-xs font-semibold ${
              activeTab === "console" ? "bg-[#111216] text-white" : "text-[#5a606e]"
            }`}
          >
            Build Console
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("web2apk")}
            className={`flex-1 rounded-xl py-2 text-xs font-semibold ${
              activeTab === "web2apk" ? "bg-[#111216] text-white" : "text-[#5a606e]"
            }`}
          >
            Web ke APK
          </button>
        </div>

        {activeTab === "web2apk" ? (
          <WebToApkPanel
            onBuildCreated={(build) => {
              setBuilds((prev) => [build, ...prev.filter((b) => b.id !== build.id)]);
              setSelectedId(build.id);
              setActiveTab("console");
            }}
          />
        ) : (
        <main className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <section className="rounded-3xl border border-[#e2e4ea] bg-white p-6 lg:col-span-8">
            <p className="text-xs font-medium text-[#5a606e]">
              fiitools.web.id · Vercel App Router · Supabase Realtime · GitHub Actions
            </p>
            <h1 className="font-display mt-2 max-w-2xl text-3xl font-bold tracking-tight text-[#111216] text-balance">
              Kompilasi Android APK otomatis dari arsip proyek dalam satu grid terpadu.
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[#5a606e]">
              Unggah file .zip proyek Gradle langsung ke Supabase Storage melalui Signed URL, picu
              runner JDK 21 dan Android SDK secara terisolasi, lalu pantau status hingga unduh .apk
              secara real-time.
            </p>
          </section>

          <section className="grid grid-cols-2 rounded-3xl border border-[#e2e4ea] bg-white lg:col-span-4">
            <div className="border-b border-r border-[#e2e4ea] p-5">
              <span className="text-xs font-medium text-[#5a606e]">Total Build</span>
              <p className="font-mono-tabular mt-2 text-2xl font-semibold text-[#111216]">
                {metrics.total}
              </p>
            </div>
            <div className="border-b border-[#e2e4ea] p-5">
              <span className="text-xs font-medium text-[#5a606e]">Rasio Sukses</span>
              <p className="font-mono-tabular mt-2 text-2xl font-semibold text-[#16a34a]">
                {metrics.rate}%
              </p>
            </div>
            <div className="border-r border-[#e2e4ea] p-5">
              <span className="text-xs font-medium text-[#5a606e]">Antrean Aktif</span>
              <p className="font-mono-tabular mt-2 text-2xl font-semibold text-[#d97706]">
                {metrics.activeCount}
              </p>
            </div>
            <div className="p-5">
              <span className="text-xs font-medium text-[#5a606e]">APK Tersedia</span>
              <p className="font-mono-tabular mt-2 text-2xl font-semibold text-[#111216]">
                {metrics.successCount}
              </p>
            </div>
          </section>

          <section id="upload" className="rounded-3xl border border-[#e2e4ea] bg-white p-6 lg:col-span-5">
            <h2 className="font-display text-lg font-bold text-[#111216]">
              Konfigurasi & Unggah Proyek
            </h2>
            <p className="mt-1 text-xs text-[#5a606e]">
              Maksimal 250 MB (.zip). Diunggah langsung ke bucket build-inputs.
            </p>

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#111216]">Nama Proyek</label>
                <input
                  type="text"
                  required
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  placeholder="Misal: FiiTools Scanner"
                  className="mt-1.5 w-full rounded-xl border border-[#e2e4ea] bg-[#f9fafb] px-3.5 py-2.5 text-sm text-[#111216] focus:border-[#b91c1c] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#111216]">Versi</label>
                  <input
                    type="text"
                    required
                    value={versionName}
                    onChange={(e) => setVersionName(e.target.value)}
                    placeholder="1.0.0"
                    className="font-mono-tabular mt-1.5 w-full rounded-xl border border-[#e2e4ea] bg-[#f9fafb] px-3.5 py-2.5 text-sm text-[#111216] focus:border-[#b91c1c] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#111216]">Varian Build</label>
                  <div className="mt-1.5 grid grid-cols-2 rounded-xl bg-[#f4f5f7] p-1">
                    {(["debug", "release"] as const).map((type) => (
                      <button
                        key={type}
                        type="button"
                        onClick={() => setBuildType(type)}
                        className={`rounded-lg py-2 text-xs font-semibold capitalize transition-colors ${
                          buildType === type
                            ? "bg-white text-[#111216] shadow-xs"
                            : "text-[#5a606e] hover:text-[#111216]"
                        }`}
                      >
                        {type}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-[#cfd4de] bg-[#f9fafb] px-4 py-6 text-center hover:border-[#b91c1c]">
                <FileArchive className="h-6 w-6 text-[#b91c1c]" />
                <span className="mt-2 text-sm font-medium text-[#111216]">
                  {selectedFile ? selectedFile.name : "Pilih arsip .zip proyek Android"}
                </span>
                <span className="mt-1 text-xs text-[#5a606e]">
                  {selectedFile
                    ? `${(selectedFile.size / (1024 * 1024)).toFixed(2)} MB`
                    : "Harus memuat build.gradle(.kts) atau gradlew"}
                </span>
                <input
                  type="file"
                  accept=".zip,application/zip"
                  className="hidden"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                />
              </label>

              <label className="flex items-center gap-2.5 text-xs text-[#5a606e]">
                <input
                  type="checkbox"
                  checked={createRelease}
                  onChange={(e) => setCreateRelease(e.target.checked)}
                  className="h-4 w-4 rounded border-[#cfd4de] accent-[#b91c1c]"
                />
                Lampirkan juga ke GitHub Releases saat kompilasi sukses
              </label>

              {submitting && (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs font-medium text-[#5a606e]">
                    <span>Mengunggah ke Supabase Storage</span>
                    <span className="font-mono-tabular">{uploadProgress}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-[#e2e4ea]">
                    <div
                      className="h-full bg-[#b91c1c] transition-all duration-150"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                </div>
              )}

              {formError && (
                <p className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                  {formError}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#b91c1c] px-4 py-3 text-sm font-semibold text-white transition-transform active:scale-[0.98] disabled:opacity-50 hover:bg-[#991b1b]"
              >
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                {submitting ? "Memproses Build..." : "Unggah & Jalankan Build APK"}
              </button>
            </form>
          </section>

          <section id="history" className="rounded-3xl border border-[#e2e4ea] bg-white p-6 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-[#111216]">
                  Riwayat Build Real-Time
                </h2>
                <p className="text-xs text-[#5a606e]">
                  Terhubung langsung ke Supabase Realtime untuk status otomatis.
                </p>
              </div>
              <button
                type="button"
                onClick={handleToggleNotifications}
                disabled={
                  notificationPermission === "unsupported" || notificationPermission === "denied"
                }
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold whitespace-nowrap ${
                  notificationsEnabled && notificationPermission === "granted"
                    ? "border-[#b91c1c] bg-red-50/70 text-[#b91c1c]"
                    : "border-[#e2e4ea] bg-white text-[#111216] hover:bg-[#f4f5f7]"
                }`}
              >
                {notificationsEnabled && notificationPermission === "granted" ? (
                  <Bell className="h-3.5 w-3.5" />
                ) : (
                  <BellOff className="h-3.5 w-3.5" />
                )}
                <span>
                  {notificationsEnabled && notificationPermission === "granted"
                    ? "Notifikasi Aktif"
                    : "Aktifkan Notifikasi"}
                </span>
              </button>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <div className="relative min-w-[200px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#5a606e]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama proyek, versi, status, atau ID..."
                  className="w-full rounded-xl border border-[#e2e4ea] bg-[#f9fafb] py-2 pl-8 pr-3 text-xs text-[#111216] focus:border-[#b91c1c] focus:outline-none"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as "all" | BuildStatus)}
                aria-label="Filter status build"
                className="rounded-xl border border-[#e2e4ea] bg-[#f9fafb] px-3 py-2 text-xs font-semibold text-[#111216] focus:border-[#b91c1c] focus:outline-none"
              >
                <option value="all">Semua Status</option>
                <option value="queued">Queued</option>
                <option value="building">Building</option>
                <option value="success">Success</option>
                <option value="failed">Failed</option>
              </select>
            </div>

            <div className="mt-4 divide-y divide-[#e2e4ea]">
              {loading ? (
                <div className="py-10 text-center text-xs text-[#5a606e]">Memuat riwayat build...</div>
              ) : filteredBuilds.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#5a606e]">
                  Belum ada riwayat build yang sesuai filter.
                </div>
              ) : (
                filteredBuilds.map((item) => (
                  <div
                    key={item.id}
                    onClick={() => setSelectedId(item.id)}
                    className={`flex cursor-pointer flex-wrap items-center justify-between gap-3 py-3.5 px-2 transition-colors hover:bg-[#f9fafb] ${
                      selectedBuild?.id === item.id ? "bg-[#f9fafb]" : ""
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#111216]">
                        {item.project_name}
                      </p>
                      <p className="font-mono-tabular mt-0.5 text-xs text-[#5a606e]">
                        v{item.version_name} · {item.build_type} · {item.id.slice(0, 8)}
                      </p>
                    </div>

                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                        {item.status === "success" && (
                          <CheckCircle2 className="h-3.5 w-3.5 text-[#16a34a]" />
                        )}
                        {item.status === "failed" && (
                          <XCircle className="h-3.5 w-3.5 text-[#dc2626]" />
                        )}
                        {item.status === "building" && (
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#d97706]" />
                        )}
                        {item.status === "queued" && (
                          <Clock className="h-3.5 w-3.5 text-[#5a606e]" />
                        )}
                        <span className="capitalize">{item.status}</span>
                      </span>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          copyText(item.id, item.id);
                        }}
                        className="rounded-lg border border-[#e2e4ea] bg-white px-2.5 py-1.5 text-xs font-medium text-[#111216] hover:bg-[#f4f5f7]"
                      >
                        {copiedId === item.id ? "Tersalin" : <Copy className="h-3.5 w-3.5" />}
                      </button>

                      {item.status === "success" && item.output_apk_url && (
                        <>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setUsbInstallBuild(item);
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#b91c1c] bg-white px-3 py-1.5 text-xs font-semibold text-[#b91c1c] whitespace-nowrap hover:bg-red-50/70"
                          >
                            <Usb className="h-3.5 w-3.5" />
                            Install USB
                          </button>

                          <a
                            href={item.output_apk_url}
                            onClick={(e) => e.stopPropagation()}
                            download
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#111216] px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap hover:bg-[#b91c1c]"
                          >
                            <Download className="h-3.5 w-3.5" />
                            Unduh APK
                          </a>
                        </>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>

          <section id="inspector" className="rounded-3xl border border-[#e2e4ea] bg-white p-6 lg:col-span-12">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <Terminal className="h-4 w-4 text-[#b91c1c]" />
                <h2 className="font-display text-base font-bold text-[#111216]">
                  Inspeksi Log & Metadata Build
                </h2>
              </div>
              {selectedBuild && (
                <span className="font-mono-tabular text-xs text-[#5a606e]">
                  ID: {selectedBuild.id}
                </span>
              )}
            </div>

            {selectedBuild ? (
              <pre className="font-mono-tabular mt-4 max-h-64 overflow-auto rounded-2xl border border-[#e2e4ea] bg-[#111216] p-4 text-xs leading-relaxed text-[#e5e7eb]">
                {selectedBuild.error_log ||
                  `Proyek: ${selectedBuild.project_name} (${selectedBuild.version_name})\nVarian: assemble${selectedBuild.build_type === "release" ? "Release" : "Debug"}\nStatus: ${selectedBuild.status}\nInput: ${selectedBuild.input_file_path}\nRun ID: ${selectedBuild.github_run_id ?? "Menunggu runner GitHub Actions"}\nOutput APK: ${selectedBuild.output_apk_url ?? "Belum tersedia"}`}
              </pre>
            ) : (
              <p className="mt-4 text-xs text-[#5a606e]">
                Pilih salah satu riwayat build untuk melihat metadata dan cuplikan error log Gradle.
              </p>
            )}
          </section>
        </main>
        )}
      </div>

      <UsbInstallModal
        build={usbInstallBuild}
        onClose={() => setUsbInstallBuild(null)}
      />
    </div>
  );
}
