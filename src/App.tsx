import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import { BentoHeader, type ActiveView } from "./components/BentoHeader";
import { MobileBottomNav } from "./components/MobileBottomNav";
import { LandingPageView } from "./components/LandingPageView";
import { BuildUploadBento } from "./components/BuildUploadBento";
import { BuildHistoryBento } from "./components/BuildHistoryBento";
import { LogInspectorBento } from "./components/LogInspectorBento";
import { BlueprintsView } from "./components/BlueprintsView";
import { DomainSetupView } from "./components/DomainSetupView";
import { UsbInstallModal } from "./components/UsbInstallModal";
import { WebToApkView } from "./components/WebToApkView";
import { AuthModal } from "./components/AuthModal";
import { SaasBillingView } from "./components/SaasBillingView";
import { AdminSaasView } from "./components/AdminSaasView";
import type { BuildRecord, BuildStatus, ConfigStatus } from "./types/build";
import type { AuthProvidersStatus, SaasUser } from "./types/saas";
import { getAllowedOAuthOrigin } from "./lib/oauthClient";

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
  const [loadingBuilds, setLoadingBuilds] = useState(false);
  const [buildsError, setBuildsError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [usbInstallBuild, setUsbInstallBuild] = useState<BuildRecord | null>(null);
  const [configStatus, setConfigStatus] = useState<ConfigStatus | null>(null);
  const [currentUser, setCurrentUser] = useState<SaasUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [saasSessionToken, setSaasSessionToken] = useState<string | null>(null);
  const [providersStatus, setProvidersStatus] = useState<AuthProvidersStatus | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<"login" | "register">("login");
  const [authError, setAuthError] = useState<string | null>(null);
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
  const sessionTokenRef = useRef<string | null>(null);

  useEffect(() => {
    sessionTokenRef.current = saasSessionToken;
  }, [saasSessionToken]);

  const saasAuthHeaders = useCallback((): Record<string, string> => {
    if (!saasSessionToken) return {};
    return { Authorization: `Bearer ${saasSessionToken}` };
  }, [saasSessionToken]);

  const openAuthModal = useCallback((mode: "login" | "register" = "login") => {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  }, []);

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

  const refreshCurrentUser = useCallback(async (tokenOverride?: string | null) => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 7000);
    try {
      const tok =
        tokenOverride !== undefined ? tokenOverride : sessionTokenRef.current;
      const headers: Record<string, string> = tok
        ? { Authorization: `Bearer ${tok}` }
        : {};
      const res = await fetch("/api/auth/me", { headers, signal: controller.signal });
      clearTimeout(timeoutId);
      if (!res.ok) {
        setCurrentUser(null);
        return;
      }
      const data = (await res.json()) as {
        authenticated?: boolean;
        user?: SaasUser | null;
      };
      setCurrentUser(data.authenticated && data.user ? data.user : null);
    } catch {
      clearTimeout(timeoutId);
      setCurrentUser(null);
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const loadBuilds = useCallback(async () => {
    if (!currentUser) {
      setBuilds([]);
      setSelectedId(null);
      setLoadingBuilds(false);
      return;
    }
    setLoadingBuilds(true);
    try {
      setBuildsError(null);
      const res = await fetch("/api/builds", { headers: saasAuthHeaders() });
      const data = await res.json();
      if (res.status === 401) {
        setCurrentUser(null);
        setBuilds([]);
        return;
      }
      if (!res.ok) throw new Error(data.error || "Gagal memuat riwayat build.");
      const list = Array.isArray(data.builds) ? (data.builds as BuildRecord[]) : [];
      setBuilds(list);
      setSelectedId((prev) =>
        prev && list.some((item) => item.id === prev) ? prev : list[0]?.id || null
      );
    } catch (err) {
      setBuildsError(err instanceof Error ? err.message : "Gagal memuat data.");
    } finally {
      setLoadingBuilds(false);
    }
  }, [currentUser, saasAuthHeaders]);

  // Initial config, providers, OAuth redirect error & current session bootstrap (runs once)
  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const errParam = params.get("auth_error");
      if (errParam) {
        setAuthError(errParam);
        params.delete("auth_error");
        const remaining = params.toString();
        const nextUrl =
          window.location.pathname +
          (remaining ? `?${remaining}` : "") +
          window.location.hash;
        window.history.replaceState({}, "", nextUrl);
      }
    }

    fetch("/api/config-status")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("HTTP " + res.status))))
      .then((data: ConfigStatus) => setConfigStatus(data))
      .catch(() => setConfigStatus(null));

    fetch("/api/auth/providers")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("HTTP " + res.status))))
      .then((data: AuthProvidersStatus) => setProvidersStatus(data))
      .catch(() => setProvidersStatus(null));

    refreshCurrentUser(null);
  }, [refreshCurrentUser]);

  // Load tenant-isolated builds strictly when authenticated user changes
  useEffect(() => {
    if (!currentUser?.id) {
      setBuilds([]);
      setSelectedId(null);
      prevStatusMapRef.current.clear();
      hasSeededStatusMapRef.current = false;
      return;
    }
    prevStatusMapRef.current.clear();
    hasSeededStatusMapRef.current = false;
    loadBuilds();
  }, [currentUser?.id, loadBuilds]);

  const handleAuthSuccess = useCallback((token: string, user: SaasUser) => {
    prevStatusMapRef.current.clear();
    hasSeededStatusMapRef.current = false;
    sessionTokenRef.current = token;
    setBuilds([]);
    setSelectedId(null);
    setAuthError(null);
    setSaasSessionToken(token);
    setCurrentUser(user);
    setAuthLoading(false);
    setAuthModalOpen(false);
    setActiveView("console");
  }, []);

  // Listen to unified Google + GitHub OAuth popup messages
  useEffect(() => {
    const onOAuthMessage = (event: MessageEvent) => {
      if (!getAllowedOAuthOrigin(event.origin || "")) return;
      if (!event.data || typeof event.data !== "object") return;

      if (
        event.data.type === "SAAS_OAUTH_SUCCESS" ||
        event.data.type === "GITHUB_OAUTH_SUCCESS"
      ) {
        const token =
          typeof event.data.sessionToken === "string" ? event.data.sessionToken : null;
        const incomingUser =
          (event.data.saasUser as SaasUser | undefined) ||
          (event.data.type === "SAAS_OAUTH_SUCCESS"
            ? (event.data.user as SaasUser | undefined)
            : undefined);

        if (token && incomingUser) {
          handleAuthSuccess(token, incomingUser);
        } else {
          setAuthError(null);
          if (token) {
            sessionTokenRef.current = token;
            setSaasSessionToken(token);
          }
          if (incomingUser) setCurrentUser(incomingUser);
          else if (token) refreshCurrentUser(token);
          setAuthModalOpen(false);
        }
      } else if (
        event.data.type === "SAAS_OAUTH_ERROR" ||
        event.data.type === "GITHUB_OAUTH_ERROR"
      ) {
        const msg =
          typeof event.data.error === "string" && event.data.error.trim()
            ? event.data.error.trim()
            : "Autentikasi OAuth gagal. Silakan coba lagi.";
        setAuthError(msg);
      }
    };

    window.addEventListener("message", onOAuthMessage);
    return () => window.removeEventListener("message", onOAuthMessage);
  }, [handleAuthSuccess, refreshCurrentUser]);

  // Tenant-isolated Server-Sent Events (SSE) stream (active only while signed in)
  useEffect(() => {
    if (!currentUser || typeof EventSource === "undefined") return;
    const sseUrl = saasSessionToken
      ? `/api/events?token=${encodeURIComponent(saasSessionToken)}`
      : "/api/events";
    const es = new EventSource(sseUrl);

    const onBuildCreatedEvent = (ev: MessageEvent) => {
      try {
        const incoming = JSON.parse(ev.data) as BuildRecord;
        if (!currentUser.isOwner && incoming.user_id && incoming.user_id !== currentUser.id) {
          return;
        }
        setBuilds((prev) => [incoming, ...prev.filter((b) => b.id !== incoming.id)]);
      } catch {
        // ignore malformed event
      }
    };

    const onBuildUpdatedEvent = (ev: MessageEvent) => {
      try {
        const updated = JSON.parse(ev.data) as BuildRecord;
        if (!currentUser.isOwner && updated.user_id && updated.user_id !== currentUser.id) {
          return;
        }
        setBuilds((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
      } catch {
        // ignore malformed event
      }
    };

    const onAccountUpdatedEvent = () => {
      refreshCurrentUser();
    };

    es.addEventListener("build:created", onBuildCreatedEvent);
    es.addEventListener("build:updated", onBuildUpdatedEvent);
    es.addEventListener("user:updated", onAccountUpdatedEvent);
    es.addEventListener("invoice:paid", onAccountUpdatedEvent);

    return () => {
      es.close();
    };
  }, [currentUser, saasSessionToken, refreshCurrentUser]);

  // Safety-net polling while builds are queued/building
  useEffect(() => {
    if (!currentUser) return;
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
  }, [builds, currentUser, loadBuilds]);

  // Subscribe to tenant-scoped Supabase Realtime when authenticated
  useEffect(() => {
    if (
      !currentUser ||
      !configStatus?.publicSupabaseUrl ||
      !configStatus?.publicSupabaseAnonKey
    ) {
      return;
    }

    const client = createClient(
      configStatus.publicSupabaseUrl,
      configStatus.publicSupabaseAnonKey
    );

    const filterConfig = currentUser.isOwner
      ? { event: "*" as const, schema: "public", table: "builds" }
      : {
          event: "*" as const,
          schema: "public",
          table: "builds",
          filter: `user_id=eq.${currentUser.id}`,
        };

    const channel = client
      .channel(`fiitools-builds-live-${currentUser.id}`)
      .on("postgres_changes", filterConfig, (payload) => {
        if (payload.eventType === "INSERT") {
          const incoming = payload.new as BuildRecord;
          if (!currentUser.isOwner && incoming.user_id && incoming.user_id !== currentUser.id) {
            return;
          }
          setBuilds((prev) => [incoming, ...prev.filter((b) => b.id !== incoming.id)]);
          setSelectedId(incoming.id);
        } else if (payload.eventType === "UPDATE") {
          const updated = payload.new as BuildRecord;
          if (!currentUser.isOwner && updated.user_id && updated.user_id !== currentUser.id) {
            return;
          }
          setBuilds((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
        } else if (payload.eventType === "DELETE") {
          const deletedId = (payload.old as { id: string }).id;
          setBuilds((prev) => prev.filter((b) => b.id !== deletedId));
        }
      })
      .subscribe();

    return () => {
      client.removeChannel(channel);
    };
  }, [
    currentUser,
    configStatus?.publicSupabaseUrl,
    configStatus?.publicSupabaseAnonKey,
  ]);

  const handleStartBuild = () => {
    setActiveView("console");
    setTimeout(() => {
      projectInputRef.current?.focus();
      document.getElementById("upload-bento")?.scrollIntoView({ behavior: "smooth" });
    }, 50);
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    prevStatusMapRef.current.clear();
    hasSeededStatusMapRef.current = false;
    setSaasSessionToken(null);
    setCurrentUser(null);
    setBuilds([]);
    setSelectedId(null);
    setUsbInstallBuild(null);
    setActiveView("console");
  };

  const handleBuildCreated = (build: BuildRecord) => {
    setBuilds((prev) => [build, ...prev.filter((b) => b.id !== build.id)]);
    setSelectedId(build.id);
    refreshCurrentUser();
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
    <div className={`min-h-screen px-3.5 py-4 sm:px-6 lg:px-8 ${currentUser ? "pb-24 md:pb-6" : ""}`}>
      <div className="mx-auto max-w-[1360px] space-y-4">
        <BentoHeader
          activeView={activeView}
          onChangeView={setActiveView}
          currentUser={currentUser}
          onOpenAuthModal={openAuthModal}
          onLogout={handleLogout}
        />

        {authLoading ? (
          <div className="bento-card flex min-h-[340px] flex-col items-center justify-center p-8 text-center">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#e2e4ea] border-t-[#b91c1c]" />
            <p className="mt-3 text-xs font-medium text-[#5a606e]">
              Memeriksa sesi workspace FiiTools...
            </p>
          </div>
        ) : !currentUser ? (
          <main id="landing">
            <LandingPageView
              providers={providersStatus}
              authError={authError}
              onClearAuthError={() => setAuthError(null)}
              onOpenAuthModal={openAuthModal}
            />
          </main>
        ) : (
          <main id="console">
            {activeView === "console" && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                {/* Tenant Workspace Overview Bento */}
                <section className="bento-card flex flex-col justify-between p-6 lg:col-span-8">
                  <div>
                    <p className="text-xs font-medium text-[#5a606e]">
                      Workspace Pribadi: <strong className="text-[#111216]">{currentUser.email}</strong> ·{" "}
                      {currentUser.isOwner
                        ? "Owner SaaS Unlimited"
                        : `${currentUser.planName} (${currentUser.monthlyBuildUsed}/${currentUser.monthlyBuildLimit} build)`}
                    </p>
                    <h1 className="font-display mt-2.5 max-w-2xl text-2xl font-bold tracking-tight text-[#111216] text-balance sm:text-3xl">
                      Pipeline CI/CD Android APK terisolasi per akun dalam Full Bento Grid.
                    </h1>
                    <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-[#5a606e]">
                      Unggah arsip proyek Gradle langsung ke storage khusus akun Anda lewat Signed
                      URL, kompilasi otomatis via runner JDK 21, dan unduh file .apk hasil build
                      secara real-time.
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
                        onClick={() => setActiveView("web2apk")}
                        className="font-semibold text-[#b91c1c] hover:underline whitespace-nowrap"
                      >
                        Buka Konverter Web ke APK →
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
                  authHeaders={saasAuthHeaders}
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
              <WebToApkView
                onBuildCreated={handleWebBuildCreated}
                saasUser={currentUser}
                saasAuthHeaders={saasAuthHeaders}
              />
            )}
            {activeView === "saas" && (
              <SaasBillingView
                currentUser={currentUser}
                authHeaders={saasAuthHeaders}
                onOpenAuthModal={() => openAuthModal("login")}
              />
            )}
            {activeView === "admin" && currentUser.isOwner && (
              <AdminSaasView authHeaders={saasAuthHeaders} />
            )}
            {activeView === "blueprints" && <BlueprintsView />}
            {activeView === "setup" && (
              <DomainSetupView configStatus={configStatus} providers={providersStatus} />
            )}
          </main>
        )}

        <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-[#e2e4ea] px-2 pt-4 pb-2 text-xs text-[#5a606e]">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-semibold text-[#111216]">FiiTools SaaS · fiitools.web.id</span>
            <a
              href="https://wa.me/62895386427676"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[#111216]"
            >
              WA: 0895386427676
            </a>
            <a href="mailto:fiihostdev@gmail.com" className="hover:text-[#111216]">
              fiihostdev@gmail.com
            </a>
            <a
              href="https://www.tiktok.com/@fiicruzh"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[#111216]"
            >
              TikTok: @fiicruzh
            </a>
            <a
              href="https://www.instagram.com/fiicruzh"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[#111216]"
            >
              IG: @fiicruzh
            </a>
          </div>
          {currentUser && (
            <div className="flex items-center gap-5">
              <button
                type="button"
                onClick={() => setActiveView("saas")}
                className="hover:text-[#111216]"
              >
                Paket &amp; Alur SaaS
              </button>
              <button
                type="button"
                onClick={() => setActiveView("blueprints")}
                className="hover:text-[#111216]"
              >
                Skema SQL &amp; Workflow
              </button>
              <button
                type="button"
                onClick={() => setActiveView("setup")}
                className="hover:text-[#111216]"
              >
                Panduan Domain &amp; OAuth
              </button>
            </div>
          )}
        </footer>
      </div>

      {currentUser && (
        <MobileBottomNav
          activeView={activeView}
          onChangeView={setActiveView}
          currentUser={currentUser}
        />
      )}

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        providers={providersStatus}
        defaultMode={authModalMode}
        authError={authError}
        onClearAuthError={() => setAuthError(null)}
      />

      <UsbInstallModal
        build={usbInstallBuild}
        onClose={() => setUsbInstallBuild(null)}
      />
    </div>
  );
}
