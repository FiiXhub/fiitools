import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import { ArrowRight, CheckCircle2, FileArchive, Globe, Monitor } from "lucide-react";
import { BentoHeader, type ActiveView } from "./components/BentoHeader";
import { MobileBottomNav } from "./components/MobileBottomNav";
import { LandingPageView } from "./components/LandingPageView";
import { BuildUploadBento } from "./components/BuildUploadBento";
import { ExeUploadBento } from "./components/ExeUploadBento";
import { BuildHistoryBento } from "./components/BuildHistoryBento";
import { LogInspectorBento } from "./components/LogInspectorBento";
import { BlueprintsView } from "./components/BlueprintsView";
import { DomainSetupView } from "./components/DomainSetupView";
import { UsbInstallModal } from "./components/UsbInstallModal";
import { ApkQrModal } from "./components/ApkQrModal";
import { WebToApkView } from "./components/WebToApkView";
import { WebToExeView } from "./components/WebToExeView";
import { AuthModal } from "./components/AuthModal";
import { SaasBillingView } from "./components/SaasBillingView";
import { AdminSaasView } from "./components/AdminSaasView";
import { AccountSettingsView } from "./components/AccountSettingsView";
import { LegalView } from "./components/LegalView";
import {
  isExeBuild,
  isWebToApkBuild,
  isWebToExeBuild,
  type BuildRecord,
  type BuildStatus,
  type ConfigStatus,
} from "./types/build";
import type { AuthProvidersStatus, SaasUser } from "./types/saas";
import { getAllowedOAuthOrigin } from "./lib/oauthClient";

const NOTIFICATION_PREF_KEY = "fiitools_notifications_enabled";

const VIEW_TO_PATH: Record<ActiveView, string> = {
  console: "/",
  web2apk: "/web-to-apk",
  exe: "/exe",
  web2exe: "/web-to-exe",
  saas: "/pricing",
  account: "/account",
  privacy: "/privacy",
  terms: "/terms",
  admin: "/admin",
  blueprints: "/blueprints",
  setup: "/setup",
};

function resolveInitialViewFromPath(): ActiveView {
  if (typeof window === "undefined") return "console";
  const path = window.location.pathname.toLowerCase().replace(/\/+$/, "") || "/";
  if (path === "/apk") return "console";
  if (path === "/web-to-apk") return "web2apk";
  if (path === "/exe") return "exe";
  if (path === "/web-to-exe") return "web2exe";
  if (path === "/pricing") return "saas";
  if (path === "/account") return "account";
  if (path === "/privacy") return "privacy";
  if (path === "/terms") return "terms";
  if (path === "/admin") return "admin";
  if (path === "/blueprints") return "blueprints";
  if (path === "/setup") return "setup";
  return "console";
}

function getInitialPermission(): NotificationPermission | "unsupported" {
  if (typeof window === "undefined" || typeof Notification === "undefined") {
    return "unsupported";
  }
  return Notification.permission;
}

export default function App() {
  const [activeView, setActiveViewState] = useState<ActiveView>(resolveInitialViewFromPath);
  const [builds, setBuilds] = useState<BuildRecord[]>([]);
  const [loadingBuilds, setLoadingBuilds] = useState(false);
  const [buildsError, setBuildsError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [usbInstallBuild, setUsbInstallBuild] = useState<BuildRecord | null>(null);
  const [qrBuild, setQrBuild] = useState<BuildRecord | null>(null);
  const [busyBuildId, setBusyBuildId] = useState<string | null>(null);
  const [configStatus, setConfigStatus] = useState<ConfigStatus | null>(null);
  const [currentUser, setCurrentUser] = useState<SaasUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [saasSessionToken, setSaasSessionToken] = useState<string | null>(null);
  const [providersStatus, setProvidersStatus] = useState<AuthProvidersStatus | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<"login" | "register">("login");
  const [authError, setAuthError] = useState<string | null>(null);

  const setActiveView = useCallback((nextView: ActiveView) => {
    setActiveViewState(nextView);
    if (typeof window !== "undefined") {
      const targetPath = VIEW_TO_PATH[nextView] || "/";
      if (window.location.pathname !== targetPath) {
        window.history.pushState({ view: nextView }, "", targetPath + window.location.search);
      }
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onPopState = () => {
      setActiveViewState(resolveInitialViewFromPath());
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);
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
  const exeProjectInputRef = useRef<HTMLInputElement | null>(null);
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
      const isExe = isExeBuild(build);
      const extLabel = isExe ? "EXE" : "APK";
      const variantLabel = isExe ? "Portable x64" : build.build_type;
      const title = isSuccess
        ? `FiiTools · Build ${extLabel} Selesai`
        : `FiiTools · Build ${extLabel} Gagal`;
      const body = isSuccess
        ? `${build.project_name} (v${build.version_name} · ${variantLabel}) berhasil dikompilasi dan siap diunduh.`
        : `${build.project_name} (v${build.version_name} · ${variantLabel}) gagal dikompilasi. Klik untuk periksa log.`;

      const notification = new Notification(title, {
        body,
        icon: "/assets/aistudio/20261024_132559_326aee7b.png",
        tag: `fiitools-build-${build.id}-${build.status}`,
      });
      notification.onclick = () => {
        window.focus();
        setSelectedId(build.id);
        if (isExe) {
          setActiveView(isWebToExeBuild(build) ? "web2exe" : "exe");
        } else {
          setActiveView(isWebToApkBuild(build) ? "web2apk" : "console");
        }
        notification.close();
      };
    },
    [notificationsEnabled, setActiveView]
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

  const refreshProviders = useCallback(() => {
    fetch("/api/auth/providers", { headers: saasAuthHeaders() })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("HTTP " + res.status))))
      .then((data: AuthProvidersStatus) => setProvidersStatus(data))
      .catch(() => setProvidersStatus(null));
  }, [saasAuthHeaders]);

  const refreshConfigStatus = useCallback(() => {
    fetch("/api/config-status", { headers: saasAuthHeaders() })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("HTTP " + res.status))))
      .then((data: ConfigStatus) => setConfigStatus(data))
      .catch(() => setConfigStatus(null));
  }, [saasAuthHeaders]);

  // Initial config, providers, OAuth redirect params (?auth_login=1 / ?auth_error=...) & session bootstrap
  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const errParam = params.get("auth_error");
      const loginFlag = params.get("auth_login");
      let urlChanged = false;

      if (errParam) {
        setAuthError(errParam);
        params.delete("auth_error");
        urlChanged = true;
      }
      if (loginFlag) {
        setAuthError(null);
        setAuthModalOpen(false);
        params.delete("auth_login");
        urlChanged = true;
      }
      if (urlChanged) {
        const remaining = params.toString();
        const nextUrl =
          window.location.pathname +
          (remaining ? `?${remaining}` : "") +
          window.location.hash;
        window.history.replaceState({}, "", nextUrl);
      }
    }

    refreshConfigStatus();
    refreshProviders();
    refreshCurrentUser(null);

    const failSafeTimer = window.setTimeout(() => {
      setAuthLoading(false);
    }, 8000);

    return () => {
      window.clearTimeout(failSafeTimer);
    };
  }, [refreshConfigStatus, refreshCurrentUser, refreshProviders]);

  // Enforce strict Owner-only view access on client state
  useEffect(() => {
    if (
      currentUser &&
      !currentUser.isOwner &&
      (activeView === "admin" || activeView === "blueprints" || activeView === "setup")
    ) {
      setActiveView("console");
    }
  }, [activeView, currentUser]);

  // Load tenant-isolated builds and scoped config strictly when authenticated user changes
  useEffect(() => {
    refreshConfigStatus();
    refreshProviders();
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
  }, [currentUser?.id, loadBuilds, refreshConfigStatus, refreshProviders]);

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

  // Listen to unified Google + GitHub OAuth popup & BroadcastChannel messages
  useEffect(() => {
    const processOAuthPayload = (payload: unknown) => {
      if (!payload || typeof payload !== "object") return;
      const data = payload as Record<string, unknown>;
      if (data.type === "SAAS_OAUTH_SUCCESS" || data.type === "GITHUB_OAUTH_SUCCESS") {
        const token = typeof data.sessionToken === "string" ? data.sessionToken : null;
        const incomingUser =
          (data.saasUser as SaasUser | undefined) ||
          (data.type === "SAAS_OAUTH_SUCCESS" ? (data.user as SaasUser | undefined) : undefined);

        if (token && incomingUser) {
          handleAuthSuccess(token, incomingUser);
        } else {
          setAuthError(null);
          if (token) {
            sessionTokenRef.current = token;
            setSaasSessionToken(token);
          }
          if (incomingUser) {
            setCurrentUser(incomingUser);
            setAuthLoading(false);
          } else {
            refreshCurrentUser(token ?? undefined);
          }
          setAuthModalOpen(false);
        }
      } else if (data.type === "SAAS_OAUTH_ERROR" || data.type === "GITHUB_OAUTH_ERROR") {
        const msg =
          typeof data.error === "string" && data.error.trim()
            ? data.error.trim()
            : "Autentikasi OAuth gagal. Silakan coba lagi.";
        setAuthError(msg);
      }
    };

    const onOAuthMessage = (event: MessageEvent) => {
      if (!getAllowedOAuthOrigin(event.origin || "")) return;
      processOAuthPayload(event.data);
    };

    window.addEventListener("message", onOAuthMessage);

    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        channel = new BroadcastChannel("fiitools_oauth");
        channel.onmessage = (ev: MessageEvent) => {
          processOAuthPayload(ev.data);
        };
      }
    } catch {
      // BroadcastChannel optional
    }

    return () => {
      window.removeEventListener("message", onOAuthMessage);
      try {
        channel?.close();
      } catch {
        // ignore
      }
    };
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

    const onBuildDeletedEvent = (ev: MessageEvent) => {
      try {
        const deleted = JSON.parse(ev.data) as { id?: string };
        if (deleted.id) {
          setBuilds((prev) => prev.filter((b) => b.id !== deleted.id));
        }
      } catch {
        // ignore malformed event
      }
    };

    const onAccountUpdatedEvent = () => {
      refreshCurrentUser();
    };

    es.addEventListener("build:created", onBuildCreatedEvent);
    es.addEventListener("build:updated", onBuildUpdatedEvent);
    es.addEventListener("build:deleted", onBuildDeletedEvent);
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
  const currentUserId = currentUser?.id || null;
  const currentUserIsOwner = Boolean(currentUser?.isOwner);

  useEffect(() => {
    if (
      !currentUserId ||
      !configStatus?.publicSupabaseUrl ||
      !configStatus?.publicSupabaseAnonKey
    ) {
      return;
    }

    const client = createClient(
      configStatus.publicSupabaseUrl,
      configStatus.publicSupabaseAnonKey
    );

    const filterConfig = currentUserIsOwner
      ? { event: "*" as const, schema: "public", table: "builds" }
      : {
          event: "*" as const,
          schema: "public",
          table: "builds",
          filter: `user_id=eq.${currentUserId}`,
        };

    const channel = client
      .channel(`fiitools-builds-live-${currentUserId}`)
      .on("postgres_changes", filterConfig, (payload) => {
        if (payload.eventType === "INSERT") {
          const incoming = payload.new as BuildRecord;
          if (!currentUserIsOwner && incoming.user_id && incoming.user_id !== currentUserId) {
            return;
          }
          setBuilds((prev) => [incoming, ...prev.filter((b) => b.id !== incoming.id)]);
          setSelectedId(incoming.id);
        } else if (payload.eventType === "UPDATE") {
          const updated = payload.new as BuildRecord;
          if (!currentUserIsOwner && updated.user_id && updated.user_id !== currentUserId) {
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
    currentUserId,
    currentUserIsOwner,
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

  const handleStartExeBuild = () => {
    setActiveView("exe");
    setTimeout(() => {
      exeProjectInputRef.current?.focus();
      document.getElementById("exe-upload-bento")?.scrollIntoView({ behavior: "smooth" });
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
    setQrBuild(null);
    setActiveView("console");
  };

  const handleBuildCreated = (build: BuildRecord) => {
    setBuilds((prev) => [build, ...prev.filter((b) => b.id !== build.id)]);
    setSelectedId(build.id);
    refreshCurrentUser();
  };

  const handleWebBuildCreated = (build: BuildRecord) => {
    handleBuildCreated(build);
  };

  const handleSyncBuild = useCallback(
    async (build: BuildRecord) => {
      setBusyBuildId(build.id);
      setBuildsError(null);
      try {
        const res = await fetch(`/api/builds/${encodeURIComponent(build.id)}/sync`, {
          method: "POST",
          headers: saasAuthHeaders(),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Gagal menyinkronkan status build.");
        }
        if (data.build) {
          const updated = data.build as BuildRecord;
          setBuilds((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
        }
      } catch (err) {
        setBuildsError(err instanceof Error ? err.message : "Gagal sinkronisasi status build.");
      } finally {
        setBusyBuildId(null);
      }
    },
    [saasAuthHeaders]
  );

  const handleCancelBuild = useCallback(
    async (build: BuildRecord) => {
      setBusyBuildId(build.id);
      setBuildsError(null);
      try {
        const res = await fetch(`/api/builds/${encodeURIComponent(build.id)}/cancel`, {
          method: "POST",
          headers: saasAuthHeaders(),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Gagal membatalkan build.");
        }
        if (data.build) {
          const updated = data.build as BuildRecord;
          setBuilds((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
        }
      } catch (err) {
        setBuildsError(err instanceof Error ? err.message : "Gagal membatalkan build.");
      } finally {
        setBusyBuildId(null);
      }
    },
    [saasAuthHeaders]
  );

  const handleDeleteBuild = useCallback(
    async (build: BuildRecord) => {
      setBusyBuildId(build.id);
      setBuildsError(null);
      try {
        const res = await fetch(`/api/builds/${encodeURIComponent(build.id)}`, {
          method: "DELETE",
          headers: saasAuthHeaders(),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Gagal menghapus riwayat build.");
        }
        setBuilds((prev) => prev.filter((b) => b.id !== build.id));
        setSelectedId((prev) => (prev === build.id ? null : prev));
        if (qrBuild?.id === build.id) setQrBuild(null);
        if (usbInstallBuild?.id === build.id) setUsbInstallBuild(null);
      } catch (err) {
        setBuildsError(err instanceof Error ? err.message : "Gagal menghapus riwayat build.");
      } finally {
        setBusyBuildId(null);
      }
    },
    [qrBuild?.id, saasAuthHeaders, usbInstallBuild?.id]
  );

  const directApkBuilds = useMemo(
    () => builds.filter((b) => !isExeBuild(b) && !isWebToApkBuild(b)),
    [builds]
  );

  const web2ApkBuilds = useMemo(
    () => builds.filter((b) => !isExeBuild(b) && isWebToApkBuild(b)),
    [builds]
  );

  const directExeBuilds = useMemo(
    () => builds.filter((b) => isExeBuild(b) && !isWebToExeBuild(b)),
    [builds]
  );

  const web2ExeBuilds = useMemo(
    () => builds.filter((b) => isExeBuild(b) && isWebToExeBuild(b)),
    [builds]
  );

  const selectedDirectBuild = useMemo(
    () =>
      directApkBuilds.find((b) => b.id === selectedId) ||
      directApkBuilds[0] ||
      null,
    [directApkBuilds, selectedId]
  );

  const selectedWebBuild = useMemo(
    () =>
      web2ApkBuilds.find((b) => b.id === selectedId) ||
      web2ApkBuilds[0] ||
      null,
    [web2ApkBuilds, selectedId]
  );

  const selectedDirectExeBuild = useMemo(
    () =>
      directExeBuilds.find((b) => b.id === selectedId) ||
      directExeBuilds[0] ||
      null,
    [directExeBuilds, selectedId]
  );

  const selectedWebExeBuild = useMemo(
    () =>
      web2ExeBuilds.find((b) => b.id === selectedId) ||
      web2ExeBuilds[0] ||
      null,
    [web2ExeBuilds, selectedId]
  );

  const directMetrics = useMemo(() => {
    const total = directApkBuilds.length;
    const successCount = directApkBuilds.filter((b) => b.status === "success").length;
    const activeCount = directApkBuilds.filter(
      (b) => b.status === "queued" || b.status === "building"
    ).length;
    const completed = directApkBuilds.filter(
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
  }, [directApkBuilds]);

  const directExeMetrics = useMemo(() => {
    const total = directExeBuilds.length;
    const successCount = directExeBuilds.filter((b) => b.status === "success").length;
    const activeCount = directExeBuilds.filter(
      (b) => b.status === "queued" || b.status === "building"
    ).length;
    const completed = directExeBuilds.filter(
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
  }, [directExeBuilds]);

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

        {activeView === "privacy" || activeView === "terms" ? (
          <main id="legal">
            <LegalView
              page={activeView}
              onChangePage={(p) => setActiveView(p)}
              onBack={() => setActiveView("console")}
            />
          </main>
        ) : authLoading ? (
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
              onRefreshSession={() => refreshCurrentUser()}
              onOpenAuthModal={openAuthModal}
              onOpenLegal={(page) => setActiveView(page)}
            />
          </main>
        ) : (
          <main id="console" className="space-y-4 bento-enter">
            {(activeView === "console" || activeView === "web2apk") && (
              <section
                aria-label="Pilih mode build APK"
                className="grid grid-cols-1 gap-3.5 sm:grid-cols-2"
              >
                <button
                  type="button"
                  aria-pressed={activeView === "console"}
                  onClick={() => setActiveView("console")}
                  className={`bento-card-interactive flex items-start justify-between gap-4 p-5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b91c1c] ${
                    activeView === "console"
                      ? "border-[#b91c1c] bg-white shadow-sm"
                      : "bg-[#fafbfc] hover:bg-white"
                  }`}
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div
                      className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                        activeView === "console"
                          ? "border-[#b91c1c] bg-[#b91c1c] text-white"
                          : "border-[#e2e4ea] bg-white text-[#111216]"
                      }`}
                    >
                      <FileArchive className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <span className="font-mono-tabular block text-[11px] font-semibold text-[#5a606e]">
                        01 · Mode Proyek Android
                      </span>
                      <h2 className="font-display mt-0.5 text-base font-bold text-[#111216]">
                        Build File .APK Langsung
                      </h2>
                      <p className="mt-1 text-xs leading-relaxed text-[#5a606e]">
                        Upload arsip proyek Android (.zip Gradle / Kotlin) atau ambil dari GitHub
                        untuk dikompilasi langsung menjadi aplikasi .apk.
                      </p>
                    </div>
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 text-xs font-semibold whitespace-nowrap ${
                      activeView === "console" ? "text-[#b91c1c]" : "text-[#5a606e]"
                    }`}
                  >
                    {activeView === "console" ? (
                      <>
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        <span>Aktif</span>
                      </>
                    ) : (
                      <>
                        <span>Buka</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </>
                    )}
                  </span>
                </button>

                <button
                  type="button"
                  aria-pressed={activeView === "web2apk"}
                  onClick={() => setActiveView("web2apk")}
                  className={`bento-card-interactive flex items-start justify-between gap-4 p-5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b91c1c] ${
                    activeView === "web2apk"
                      ? "border-[#b91c1c] bg-white shadow-sm"
                      : "bg-[#fafbfc] hover:bg-white"
                  }`}
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div
                      className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                        activeView === "web2apk"
                          ? "border-[#b91c1c] bg-[#b91c1c] text-white"
                          : "border-[#e2e4ea] bg-white text-[#111216]"
                      }`}
                    >
                      <Globe className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <span className="font-mono-tabular block text-[11px] font-semibold text-[#5a606e]">
                        02 · Konverter Instan WebView
                      </span>
                      <h2 className="font-display mt-0.5 text-base font-bold text-[#111216]">
                        Web ke .APK
                      </h2>
                      <p className="mt-1 text-xs leading-relaxed text-[#5a606e]">
                        Ubah URL website live, repo GitHub, kode HTML, atau bundel Vite/React ZIP
                        menjadi aplikasi Android .apk lengkap dengan ikon.
                      </p>
                    </div>
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 text-xs font-semibold whitespace-nowrap ${
                      activeView === "web2apk" ? "text-[#b91c1c]" : "text-[#5a606e]"
                    }`}
                  >
                    {activeView === "web2apk" ? (
                      <>
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        <span>Aktif</span>
                      </>
                    ) : (
                      <>
                        <span>Buka</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </>
                    )}
                  </span>
                </button>
              </section>
            )}

            {(activeView === "exe" || activeView === "web2exe") && (
              <section
                aria-label="Pilih mode build EXE"
                className="grid grid-cols-1 gap-3.5 sm:grid-cols-2"
              >
                <button
                  type="button"
                  aria-pressed={activeView === "exe"}
                  onClick={() => setActiveView("exe")}
                  className={`bento-card-interactive flex items-start justify-between gap-4 p-5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b91c1c] ${
                    activeView === "exe"
                      ? "border-[#b91c1c] bg-white shadow-sm"
                      : "bg-[#fafbfc] hover:bg-white"
                  }`}
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div
                      className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                        activeView === "exe"
                          ? "border-[#b91c1c] bg-[#b91c1c] text-white"
                          : "border-[#e2e4ea] bg-white text-[#111216]"
                      }`}
                    >
                      <Monitor className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <span className="font-mono-tabular block text-[11px] font-semibold text-[#5a606e]">
                        01 · Mode Proyek Windows Electron
                      </span>
                      <h2 className="font-display mt-0.5 text-base font-bold text-[#111216]">
                        Build File .EXE Langsung
                      </h2>
                      <p className="mt-1 text-xs leading-relaxed text-[#5a606e]">
                        Upload arsip proyek Electron (.zip) atau ambil dari GitHub untuk dikemas
                        menjadi aplikasi Windows Portable .exe mandiri.
                      </p>
                    </div>
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 text-xs font-semibold whitespace-nowrap ${
                      activeView === "exe" ? "text-[#b91c1c]" : "text-[#5a606e]"
                    }`}
                  >
                    {activeView === "exe" ? (
                      <>
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        <span>Aktif</span>
                      </>
                    ) : (
                      <>
                        <span>Buka</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </>
                    )}
                  </span>
                </button>

                <button
                  type="button"
                  aria-pressed={activeView === "web2exe"}
                  onClick={() => setActiveView("web2exe")}
                  className={`bento-card-interactive flex items-start justify-between gap-4 p-5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b91c1c] ${
                    activeView === "web2exe"
                      ? "border-[#b91c1c] bg-white shadow-sm"
                      : "bg-[#fafbfc] hover:bg-white"
                  }`}
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div
                      className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                        activeView === "web2exe"
                          ? "border-[#b91c1c] bg-[#b91c1c] text-white"
                          : "border-[#e2e4ea] bg-white text-[#111216]"
                      }`}
                    >
                      <Globe className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <span className="font-mono-tabular block text-[11px] font-semibold text-[#5a606e]">
                        02 · Konverter Instan Desktop
                      </span>
                      <h2 className="font-display mt-0.5 text-base font-bold text-[#111216]">
                        Web ke .EXE
                      </h2>
                      <p className="mt-1 text-xs leading-relaxed text-[#5a606e]">
                        Ubah URL website live, repo GitHub, kode HTML, atau bundel Vite/React ZIP
                        menjadi aplikasi Windows Portable .exe siap klik.
                      </p>
                    </div>
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 text-xs font-semibold whitespace-nowrap ${
                      activeView === "web2exe" ? "text-[#b91c1c]" : "text-[#5a606e]"
                    }`}
                  >
                    {activeView === "web2exe" ? (
                      <>
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        <span>Aktif</span>
                      </>
                    ) : (
                      <>
                        <span>Buka</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </>
                    )}
                  </span>
                </button>
              </section>
            )}

            {activeView === "console" && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 bento-enter">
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
                      Build File .APK Langsung dari Arsip Proyek Android Anda.
                    </h1>
                    <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-[#5a606e]">
                      Unggah arsip proyek Gradle langsung ke penyimpanan cloud pribadi akun Anda,
                      kompilasi otomatis via runner JDK 21, dan unduh file .apk hasil build secara
                      real-time.
                    </p>
                  </div>

                  <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-[#e2e4ea] pt-4 text-xs text-[#5a606e]">
                    <span>
                      Penyimpanan:{" "}
                      <strong className="font-semibold text-[#111216]">
                        {configStatus?.supabaseConfigured
                          ? "Cloud Terenkripsi"
                          : "Pratinjau Terisolasi"}
                      </strong>{" "}
                      · Mesin Build:{" "}
                      <strong className="font-semibold text-[#111216]">
                        {configStatus?.githubActionsConfigured
                          ? "Cloud Runner Aktif"
                          : "Siap Dihubungkan"}
                      </strong>
                    </span>

                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setActiveView("saas")}
                        className="font-semibold text-[#111216] hover:text-[#b91c1c] whitespace-nowrap"
                      >
                        Kelola Kuota
                      </button>
                      <span aria-hidden="true" className="text-[#cbd0dc]">·</span>
                      <button
                        type="button"
                        onClick={() => setActiveView("web2apk")}
                        className="font-semibold text-[#b91c1c] hover:underline whitespace-nowrap"
                      >
                        Pindah ke Web ke .APK →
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
                    <span className="text-xs font-medium text-[#5a606e]">Build Langsung .APK</span>
                    <p className="font-mono-tabular mt-2 text-2xl font-bold text-[#111216]">
                      {directMetrics.total}
                    </p>
                  </div>
                  <div className="border-b border-[#e2e4ea] p-5">
                    <span className="text-xs font-medium text-[#5a606e]">Rasio Sukses</span>
                    <p className="font-mono-tabular mt-2 text-2xl font-bold text-[#16a34a]">
                      {directMetrics.successRate}%
                    </p>
                  </div>
                  <div className="border-r border-[#e2e4ea] p-5">
                    <span className="text-xs font-medium text-[#5a606e]">Antrean Aktif</span>
                    <p className="font-mono-tabular mt-2 text-2xl font-bold text-[#d97706]">
                      {directMetrics.activeCount}
                    </p>
                  </div>
                  <div className="p-5">
                    <span className="text-xs font-medium text-[#5a606e]">Rata-rata Durasi</span>
                    <p className="font-mono-tabular mt-2 text-2xl font-bold text-[#111216]">
                      {directMetrics.avgSec > 0 ? `${directMetrics.avgSec}d` : "—"}
                    </p>
                  </div>
                </section>

                <BuildUploadBento
                  onBuildCreated={handleBuildCreated}
                  onSwitchToWebToApk={() => setActiveView("web2apk")}
                  inputRef={projectInputRef}
                  saasUser={currentUser}
                  authHeaders={saasAuthHeaders}
                />

                <BuildHistoryBento
                  builds={directApkBuilds}
                  loading={loadingBuilds}
                  error={buildsError}
                  selectedId={selectedDirectBuild?.id || null}
                  realtimeActive={Boolean(configStatus?.supabaseRealtimeConfigured)}
                  notificationsEnabled={notificationsEnabled}
                  notificationPermission={notificationPermission}
                  onToggleNotifications={handleToggleNotifications}
                  onSelect={setSelectedId}
                  onRefresh={loadBuilds}
                  onFocusUpload={handleStartBuild}
                  onInstallUsb={setUsbInstallBuild}
                  onOpenQr={setQrBuild}
                  onSyncBuild={handleSyncBuild}
                  onCancelBuild={handleCancelBuild}
                  onDeleteBuild={handleDeleteBuild}
                  busyBuildId={busyBuildId}
                  title="Riwayat Build & Unduhan APK (Build Langsung)"
                  subtitle="Menampilkan khusus kompilasi proyek Android Gradle (.ZIP / GitHub)"
                  emptyTitle="Belum ada build proyek Android langsung"
                  emptyDescription="Unggah file .zip proyek Android Gradle atau pilih repository GitHub pada panel sebelah kiri untuk memulai."
                  emptyActionLabel="Mulai Build .APK Pertama"
                />

                <LogInspectorBento
                  build={selectedDirectBuild}
                  title="Inspeksi Log & Jejak Build (Build Langsung)"
                  subtitle="Menampilkan ringkasan tugas Gradle, ID runner GitHub Actions & pesan error proyek Android"
                  emptyMessage="Pilih baris build Android langsung di atas untuk memeriksa log kompilasi Gradle dan status APK."
                  onOpenQr={setQrBuild}
                  onSyncBuild={handleSyncBuild}
                  onCancelBuild={handleCancelBuild}
                  busyBuildId={busyBuildId}
                />
              </div>
            )}

            {activeView === "web2apk" && (
              <div className="bento-enter">
                <WebToApkView
                  onBuildCreated={handleWebBuildCreated}
                  saasUser={currentUser}
                  saasAuthHeaders={saasAuthHeaders}
                  builds={web2ApkBuilds}
                  loadingBuilds={loadingBuilds}
                  buildsError={buildsError}
                  selectedBuild={selectedWebBuild}
                  realtimeActive={Boolean(configStatus?.supabaseRealtimeConfigured)}
                  notificationsEnabled={notificationsEnabled}
                  notificationPermission={notificationPermission}
                  onToggleNotifications={handleToggleNotifications}
                  onSelectBuild={setSelectedId}
                  onRefreshBuilds={loadBuilds}
                  onInstallUsb={setUsbInstallBuild}
                  onOpenQr={setQrBuild}
                  onSyncBuild={handleSyncBuild}
                  onCancelBuild={handleCancelBuild}
                  onDeleteBuild={handleDeleteBuild}
                  busyBuildId={busyBuildId}
                  onSwitchToDirectApk={() => setActiveView("console")}
                />
              </div>
            )}

            {activeView === "exe" && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 bento-enter">
                {/* Tenant EXE Workspace Overview Bento */}
                <section className="bento-card flex flex-col justify-between p-6 lg:col-span-8">
                  <div>
                    <p className="text-xs font-medium text-[#5a606e]">
                      Workspace Pribadi: <strong className="text-[#111216]">{currentUser.email}</strong> ·{" "}
                      {currentUser.isOwner
                        ? "Owner SaaS Unlimited"
                        : `${currentUser.planName} (${currentUser.monthlyBuildUsed}/${currentUser.monthlyBuildLimit} build)`}
                    </p>
                    <h1 className="font-display mt-2.5 max-w-2xl text-2xl font-bold tracking-tight text-[#111216] text-balance sm:text-3xl">
                      Build File .EXE Portable dari Proyek Electron Windows Anda.
                    </h1>
                    <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-[#5a606e]">
                      Unggah arsip proyek Electron (.zip) atau hubungkan repository GitHub untuk dikemas
                      menjadi satu file Windows Portable .exe x64 mandiri tanpa installer.
                    </p>
                  </div>

                  <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-[#e2e4ea] pt-4 text-xs text-[#5a606e]">
                    <span>
                      Penyimpanan:{" "}
                      <strong className="font-semibold text-[#111216]">
                        {configStatus?.supabaseConfigured
                          ? "Cloud Terenkripsi"
                          : "Pratinjau Terisolasi"}
                      </strong>{" "}
                      · Mesin Windows:{" "}
                      <strong className="font-semibold text-[#111216]">
                        {configStatus?.githubActionsConfigured
                          ? "Windows Runner Aktif"
                          : "Siap Dihubungkan"}
                      </strong>
                    </span>

                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setActiveView("saas")}
                        className="font-semibold text-[#111216] hover:text-[#b91c1c] whitespace-nowrap"
                      >
                        Kelola Kuota
                      </button>
                      <span aria-hidden="true" className="text-[#cbd0dc]">·</span>
                      <button
                        type="button"
                        onClick={() => setActiveView("web2exe")}
                        className="font-semibold text-[#b91c1c] hover:underline whitespace-nowrap"
                      >
                        Pindah ke Web ke .EXE →
                      </button>
                    </div>
                  </div>
                </section>

                {/* Live Metrics 2x2 Bento */}
                <section
                  aria-label="Ringkasan metrik build EXE"
                  className="bento-card grid grid-cols-2 lg:col-span-4"
                >
                  <div className="border-b border-r border-[#e2e4ea] p-5">
                    <span className="text-xs font-medium text-[#5a606e]">Build Langsung .EXE</span>
                    <p className="font-mono-tabular mt-2 text-2xl font-bold text-[#111216]">
                      {directExeMetrics.total}
                    </p>
                  </div>
                  <div className="border-b border-[#e2e4ea] p-5">
                    <span className="text-xs font-medium text-[#5a606e]">Rasio Sukses</span>
                    <p className="font-mono-tabular mt-2 text-2xl font-bold text-[#16a34a]">
                      {directExeMetrics.successRate}%
                    </p>
                  </div>
                  <div className="border-r border-[#e2e4ea] p-5">
                    <span className="text-xs font-medium text-[#5a606e]">Antrean Aktif</span>
                    <p className="font-mono-tabular mt-2 text-2xl font-bold text-[#d97706]">
                      {directExeMetrics.activeCount}
                    </p>
                  </div>
                  <div className="p-5">
                    <span className="text-xs font-medium text-[#5a606e]">Rata-rata Durasi</span>
                    <p className="font-mono-tabular mt-2 text-2xl font-bold text-[#111216]">
                      {directExeMetrics.avgSec > 0 ? `${directExeMetrics.avgSec}d` : "—"}
                    </p>
                  </div>
                </section>

                <ExeUploadBento
                  onBuildCreated={handleBuildCreated}
                  onSwitchToWebToExe={() => setActiveView("web2exe")}
                  onSwitchToApk={() => setActiveView("console")}
                  inputRef={exeProjectInputRef}
                  saasUser={currentUser}
                  authHeaders={saasAuthHeaders}
                />

                <BuildHistoryBento
                  builds={directExeBuilds}
                  loading={loadingBuilds}
                  error={buildsError}
                  selectedId={selectedDirectExeBuild?.id || null}
                  realtimeActive={Boolean(configStatus?.supabaseRealtimeConfigured)}
                  notificationsEnabled={notificationsEnabled}
                  notificationPermission={notificationPermission}
                  onToggleNotifications={handleToggleNotifications}
                  onSelect={setSelectedId}
                  onRefresh={loadBuilds}
                  onFocusUpload={handleStartExeBuild}
                  onInstallUsb={() => {}}
                  onSyncBuild={handleSyncBuild}
                  onCancelBuild={handleCancelBuild}
                  onDeleteBuild={handleDeleteBuild}
                  busyBuildId={busyBuildId}
                  title="Riwayat Build & Unduhan Windows (Build Langsung .EXE)"
                  subtitle="Menampilkan khusus kompilasi proyek Electron desktop (.ZIP / GitHub)"
                  emptyTitle="Belum ada build proyek Electron langsung"
                  emptyDescription="Unggah file .zip proyek Electron atau pilih repository GitHub pada panel sebelah kiri untuk memulai."
                  emptyActionLabel="Mulai Build .EXE Pertama"
                />

                <LogInspectorBento
                  build={selectedDirectExeBuild}
                  title="Inspeksi Log & Jejak Build (Build Langsung .EXE)"
                  subtitle="Menampilkan ringkasan Electron Builder, ID runner Windows & pesan error proyek"
                  emptyMessage="Pilih baris build Electron langsung di atas untuk memeriksa log packaging Portable .exe."
                  onSyncBuild={handleSyncBuild}
                  onCancelBuild={handleCancelBuild}
                  busyBuildId={busyBuildId}
                />
              </div>
            )}

            {activeView === "web2exe" && (
              <div className="bento-enter">
                <WebToExeView
                  onBuildCreated={handleWebBuildCreated}
                  saasUser={currentUser}
                  saasAuthHeaders={saasAuthHeaders}
                  builds={web2ExeBuilds}
                  loadingBuilds={loadingBuilds}
                  buildsError={buildsError}
                  selectedBuild={selectedWebExeBuild}
                  realtimeActive={Boolean(configStatus?.supabaseRealtimeConfigured)}
                  notificationsEnabled={notificationsEnabled}
                  notificationPermission={notificationPermission}
                  onToggleNotifications={handleToggleNotifications}
                  onSelectBuild={setSelectedId}
                  onRefreshBuilds={loadBuilds}
                  onSyncBuild={handleSyncBuild}
                  onCancelBuild={handleCancelBuild}
                  onDeleteBuild={handleDeleteBuild}
                  busyBuildId={busyBuildId}
                  onSwitchToDirectExe={() => setActiveView("exe")}
                />
              </div>
            )}
            {activeView === "saas" && (
              <div className="bento-enter">
                <SaasBillingView
                  currentUser={currentUser}
                  authHeaders={saasAuthHeaders}
                  onOpenAuthModal={() => openAuthModal("login")}
                />
              </div>
            )}
            {activeView === "account" && (
              <div className="bento-enter">
                <AccountSettingsView
                  currentUser={currentUser}
                  builds={builds}
                  configStatus={configStatus}
                  authHeaders={saasAuthHeaders}
                  notificationsEnabled={notificationsEnabled}
                  notificationPermission={notificationPermission}
                  onToggleNotifications={handleToggleNotifications}
                  onRefreshSession={() => refreshCurrentUser()}
                  onChangeView={setActiveView}
                  onLogout={handleLogout}
                />
              </div>
            )}
            {activeView === "admin" && currentUser.isOwner && (
              <div className="bento-enter">
                <AdminSaasView authHeaders={saasAuthHeaders} />
              </div>
            )}
            {activeView === "blueprints" && currentUser.isOwner && (
              <div className="bento-enter">
                <BlueprintsView authHeaders={saasAuthHeaders} />
              </div>
            )}
            {activeView === "setup" && currentUser.isOwner && (
              <div className="bento-enter">
                <DomainSetupView configStatus={configStatus} providers={providersStatus} />
              </div>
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
          <div className="flex flex-wrap items-center gap-5">
            {currentUser && (
              <>
                <button
                  type="button"
                  onClick={() => setActiveView("console")}
                  className="hover:text-[#111216]"
                >
                  APK
                </button>
                <button
                  type="button"
                  onClick={() => setActiveView("exe")}
                  className="hover:text-[#111216]"
                >
                  EXE
                </button>
                <button
                  type="button"
                  onClick={() => setActiveView("saas")}
                  className="hover:text-[#111216]"
                >
                  Paket &amp; Kuota
                </button>
                {currentUser.isOwner && (
                  <>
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
                  </>
                )}
              </>
            )}
            <button
              type="button"
              onClick={() => setActiveView("privacy")}
              className="hover:text-[#111216]"
            >
              Kebijakan Privasi
            </button>
            <button
              type="button"
              onClick={() => setActiveView("terms")}
              className="hover:text-[#111216]"
            >
              Syarat &amp; Ketentuan
            </button>
          </div>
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
        currentUser={currentUser}
        onLogout={handleLogout}
        authError={authError}
        onClearAuthError={() => setAuthError(null)}
        onRefreshSession={() => refreshCurrentUser()}
        onRefreshProviders={refreshProviders}
        onAuthSuccess={handleAuthSuccess}
        onOpenLegal={(page) => setActiveView(page)}
      />

      <UsbInstallModal
        build={usbInstallBuild}
        onClose={() => setUsbInstallBuild(null)}
      />

      <ApkQrModal
        build={qrBuild}
        onClose={() => setQrBuild(null)}
      />
    </div>
  );
}
