import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import { BentoHeader, type ActiveView } from "./components/BentoHeader";
import { BuildUploadBento } from "./components/BuildUploadBento";
import { BuildHistoryBento } from "./components/BuildHistoryBento";
import { LogInspectorBento } from "./components/LogInspectorBento";
import { BlueprintsView } from "./components/BlueprintsView";
import { DomainSetupView } from "./components/DomainSetupView";
import { UsbInstallModal } from "./components/UsbInstallModal";
import { WebToApkView } from "./components/WebToApkView";
import type { BuildRecord, BuildStatus, ConfigStatus } from "./types/build";

const NOTIFICATION_PREF_KEY = "fiitools_notifications_enabled";

function getInitialPermission(): NotificationPermission | "unsupported" {
  if (typeof window === "undefined" || typeof Notification === "undefined") {
    return "unsupported";
  }
  return Notification.permission;
}

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>("console");
  const [builds, setBuilds] = useState<BuildRecord[]>([]);
  const [loadingBuilds, setLoadingBuilds] = useState(true);
  const [buildsError, setBuildsError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [usbInstallBuild, setUsbInstallBuild] = useState<BuildRecord | null>(null);
  const [configStatus, setConfigStatus] = useState<ConfigStatus | null>(null);
  const [notificationPermission, setNotificationPermission] = useState<
    NotificationPermission | "unsupported"
  >(getInitialPermission);
  const [notificationsEnabled, setNotificationsEnabled] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem(NOTIFICATION_PREF_KEY) === "true";
    } catch {
      return false;
    }
  });

  const projectInputRef = useRef<HTMLInputElement | null>(null);
  const prevStatusMapRef = useRef<Map<string, BuildStatus>>(new Map());
  const hasSeededStatusMapRef = useRef(false);

  const notifyStatusTransition = useCallback(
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

      const isSuccess = build.status === "success";
      const title = isSuccess
        ? "FiiTools · Build APK Selesai"
        : "FiiTools · Build APK Gagal";
      const body = isSuccess
        ? `${build.project_name} (v${build.version_name} · ${build.build_type}) berhasil dikompilasi dan siap diunduh.`
        : `${build.project_name} (v${build.version_name} · ${build.build_type}) gagal dikompilasi. Klik untuk periksa log.`;

      const notification = new Notification(title, {
        body,
        icon: "/assets/aistudio/20261024_132559_326aee7b.png",
        tag: `fiitools-build-${build.id}-${build.status}`,
      });
      notification.onclick = () => {
        window.focus();
        setSelectedId(build.id);
        setActiveView("console");
        notification.close();
      };
    },
    [notificationsEnabled]
  );

  // Track status transitions across all update sources (Realtime, polling, refresh)
  useEffect(() => {
    const prevMap = prevStatusMapRef.current;
    if (!hasSeededStatusMapRef.current) {
      if (!loadingBuilds) {
        for (const b of builds) {
          prevMap.set(b.id, b.status);
        }
        hasSeededStatusMapRef.current = true;
      }
      return;
    }

    for (const b of builds) {
      const prevStatus = prevMap.get(b.id);
      if (prevStatus && prevStatus !== b.status) {
        notifyStatusTransition(b, prevStatus);
      }
      prevMap.set(b.id, b.status);
    }
  }, [builds, loadingBuilds, notifyStatusTransition]);

  const handleToggleNotifications = async () => {
    if (typeof Notification === "undefined") {
      setNotificationPermission("unsupported");
      return;
    }

    if (Notification.permission === "default") {
      const result = await Notification.requestPermission();
      setNotificationPermission(result);
      const granted = result === "granted";
      setNotificationsEnabled(granted);
      try {
        window.localStorage.setItem(NOTIFICATION_PREF_KEY, String(granted));
      } catch {
        // Ignore storage errors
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
          // Ignore storage errors
        }
        return next;
      });
    }
  };

  const loadBuilds = useCallback(async () => {
    try {
      setBuildsError(null);
      const res = await fetch("/api/builds");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal memuat riwayat build.");
      const list = Array.isArray(data.builds) ? (data.builds as BuildRecord[]) : [];
      setBuilds(list);
      if (list.length > 0) {
        setSelectedId((prev) => prev || list[0].id);
      }
    } catch (err) {
      setBuildsError(err instanceof Error ? err.message : "Gagal memuat data.");
    } finally {
      setLoadingBuilds(false);
    }
  }, []);

  useEffect(() => {
    loadBuilds();
    fetch("/api/config-status")
      .then((res) => res.json())
      .then((data: ConfigStatus) => setConfigStatus(data))
      .catch(() => setConfigStatus(null));
  }, [loadBuilds]);

  // Safety-net polling while builds are queued/building so UI never stays stale if Realtime drops
  useEffect(() => {
    const hasActiveBuild = builds.some(
      (b) => b.status === "queued" || b.status === "building"
    );
    if (!hasActiveBuild) {
      return;
    }
    const timer = window.setInterval(() => {
      loadBuilds();
    }, 15000);
    return () => window.clearInterval(timer);
  }, [builds, loadBuilds]);

  // Subscribe to Supabase Realtime when public config is available
  useEffect(() => {
    if (!configStatus?.publicSupabaseUrl || !configStatus?.publicSupabaseAnonKey) {
      return;
    }

    const client = createClient(
      configStatus.publicSupabaseUrl,
      configStatus.publicSupabaseAnonKey
    );

    const channel = client
      .channel("fiitools-builds-live")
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
      client.removeChannel(channel);
    };
  }, [configStatus?.publicSupabaseUrl, configStatus?.publicSupabaseAnonKey]);

  const handleStartBuild = () => {
    setActiveView("console");
    setTimeout(() => {
      projectInputRef.current?.focus();
      document.getElementById("upload-bento")?.scrollIntoView({ behavior: "smooth" });
    }, 50);
  };

  const handleBuildCreated = (build: BuildRecord) => {
    setBuilds((prev) => [build, ...prev.filter((b) => b.id !== build.id)]);
    setSelectedId(build.id);
  };

  const handleWebBuildCreated = (build: BuildRecord) => {
    handleBuildCreated(build);
    setActiveView("console");
  };

  const selectedBuild = useMemo(
    () => builds.find((b) => b.id === selectedId) || builds[0] || null,
    [builds, selectedId]
  );

  const metrics = useMemo(() => {
    const total = builds.length;
    const successCount = builds.filter((b) => b.status === "success").length;
    const activeCount = builds.filter(
      (b) => b.status === "queued" || b.status === "building"
    ).length;
    const completed = builds.filter(
      (b) => b.status === "success" || b.status === "failed"
    );
    const successRate =
      completed.length > 0 ? Math.round((successCount / completed.length) * 100) : 0;

    const durationsMs = completed
      .map((b) => new Date(b.updated_at).getTime() - new Date(b.created_at).getTime())
      .filter((ms) => ms > 0);
    const avgSec =
      durationsMs.length > 0
        ? Math.round(durationsMs.reduce((acc, v) => acc + v, 0) / durationsMs.length / 1000)
        : 0;

    return { total, successCount, activeCount, successRate, avgSec };
  }, [builds]);

  return (
    <div className="min-h-screen px-4 py-5 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-[1360px] space-y-4">
        <BentoHeader
          activeView={activeView}
          onChangeView={setActiveView}
          onStartBuild={handleStartBuild}
        />

        {/* Mobile navigation selector */}
        <div className="flex md:hidden items-center gap-1 rounded-2xl border border-[#e2e4ea] bg-white p-1">
          {(
            [
              { id: "console", label: "Console" },
              { id: "web2apk", label: "Web ke APK" },
              { id: "blueprints", label: "Blueprints" },
              { id: "setup", label: "Setup" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveView(tab.id)}
              className={`flex-1 rounded-xl py-2 text-[11px] font-semibold whitespace-nowrap ${
                activeView === tab.id
                  ? "bg-[#111216] text-white"
                  : "text-[#5a606e]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <main id="console">
          {activeView === "console" && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              {/* Brand & Pipeline Overview Bento */}
              <section className="bento-card flex flex-col justify-between p-6 lg:col-span-8">
                <div>
                  <p className="text-xs font-medium text-[#5a606e]">
                    fiitols.web.id · Vercel Next.js · Supabase Storage & Realtime · GitHub Actions
                  </p>
                  <h1 className="font-display mt-2.5 max-w-2xl text-2xl font-bold tracking-tight text-[#111216] text-balance sm:text-3xl">
                    Pipeline CI/CD Android APK terpadu dalam arsitektur Full Bento Grid.
                  </h1>
                  <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-[#5a606e]">
                    Unggah arsip proyek Gradle langsung ke Supabase Storage lewat Signed URL tanpa
                    batas payload serverless, kompilasi otomatis via runner JDK 21, dan unduh file
                    .apk hasil build secara real-time.
                  </p>
                </div>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-[#e2e4ea] pt-4 text-xs text-[#5a606e]">
                  <span>
                    Mode penyimpanan:{" "}
                    <strong className="font-semibold text-[#111216]">
                      {configStatus?.supabaseConfigured
                        ? "Supabase Cloud"
                        : "Pratinjau Lokal Terisolasi"}
                    </strong>{" "}
                    · Runner:{" "}
                    <strong className="font-semibold text-[#111216]">
                      {configStatus?.githubActionsConfigured
                        ? "GitHub Actions Aktif"
                        : "Siap Dihubungkan"}
                    </strong>
                  </span>

                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setActiveView("blueprints")}
                      className="font-semibold text-[#b91c1c] hover:underline whitespace-nowrap"
                    >
                      Lihat Kode Next.js, SQL & YAML
                    </button>
                  </div>
                </div>
              </section>

              {/* Live Metrics 2x2 Bento */}
              <section
                aria-label="Ringkasan metrik build"
                className="bento-card grid grid-cols-2 lg:col-span-4"
              >
                <div className="border-b border-r border-[#e2e4ea] p-5">
                  <span className="text-xs font-medium text-[#5a606e]">Total Build</span>
                  <p className="font-mono-tabular mt-2 text-2xl font-bold text-[#111216]">
                    {metrics.total}
                  </p>
                </div>
                <div className="border-b border-[#e2e4ea] p-5">
                  <span className="text-xs font-medium text-[#5a606e]">Rasio Sukses</span>
                  <p className="font-mono-tabular mt-2 text-2xl font-bold text-[#16a34a]">
                    {metrics.successRate}%
                  </p>
                </div>
                <div className="border-r border-[#e2e4ea] p-5">
                  <span className="text-xs font-medium text-[#5a606e]">Antrean Aktif</span>
                  <p className="font-mono-tabular mt-2 text-2xl font-bold text-[#d97706]">
                    {metrics.activeCount}
                  </p>
                </div>
                <div className="p-5">
                  <span className="text-xs font-medium text-[#5a606e]">Rata-rata Durasi</span>
                  <p className="font-mono-tabular mt-2 text-2xl font-bold text-[#111216]">
                    {metrics.avgSec > 0 ? `${metrics.avgSec}d` : "—"}
                  </p>
                </div>
              </section>

              <BuildUploadBento
                onBuildCreated={handleBuildCreated}
                inputRef={projectInputRef}
              />

              <BuildHistoryBento
                builds={builds}
                loading={loadingBuilds}
                error={buildsError}
                selectedId={selectedBuild?.id || null}
                realtimeActive={Boolean(configStatus?.supabaseRealtimeConfigured)}
                notificationsEnabled={notificationsEnabled}
                notificationPermission={notificationPermission}
                onToggleNotifications={handleToggleNotifications}
                onSelect={setSelectedId}
                onRefresh={loadBuilds}
                onFocusUpload={handleStartBuild}
                onInstallUsb={setUsbInstallBuild}
              />

              <LogInspectorBento build={selectedBuild} />
            </div>
          )}

          {activeView === "web2apk" && (
            <WebToApkView onBuildCreated={handleWebBuildCreated} />
          )}
          {activeView === "blueprints" && <BlueprintsView />}
          {activeView === "setup" && <DomainSetupView configStatus={configStatus} />}
        </main>

        <footer className="flex flex-wrap items-center justify-between gap-4 px-2 py-2 text-xs text-[#5a606e]">
          <span>FiiTools · fiitols.web.id</span>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => setActiveView("blueprints")}
              className="hover:text-[#111216]"
            >
              Skema SQL & Workflow
            </button>
            <button
              type="button"
              onClick={() => setActiveView("setup")}
              className="hover:text-[#111216]"
            >
              Panduan Domain & Secrets
            </button>
          </div>
        </footer>
      </div>

      <UsbInstallModal
        build={usbInstallBuild}
        onClose={() => setUsbInstallBuild(null)}
      />
    </div>
  );
}
