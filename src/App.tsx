import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import { FolderOpen, Layers } from "lucide-react";
import { BentoHeader, type ActiveView } from "./components/BentoHeader";
import { MobileBottomNav } from "./components/MobileBottomNav";
import { ModernSelect, type ModernSelectOption } from "./components/ModernSelect";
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
import { OwnerSocialIcons } from "./components/OwnerSocialIcons";
import { SupportTicketsView, type SupportTicket } from "./components/SupportTicketsView";
import { TemplateGalleryView } from "./components/TemplateGalleryView";
import {
  isExeBuild,
  isWebToApkBuild,
  isWebToExeBuild,
  type BuildRecord,
  type BuildStatus,
  type ConfigStatus,
} from "./types/build";
import type { AuthProvidersStatus, SaasUser } from "./types/saas";
import type { WebSourceMode } from "./lib/webToApkGenerator";
import {
  getAllowedOAuthOrigin,
  type GmailVerifySuccessPayload,
} from "./lib/oauthClient";

const NOTIFICATION_PREF_KEY = "fiitools_notifications_enabled";

type BuilderMode = "console" | "web2apk" | "exe" | "web2exe";
type StudioSourceMode = "zip" | "github" | "url" | "html";

const BUILDER_MODE_OPTIONS: Array<ModernSelectOption<BuilderMode>> = [
  {
    value: "console",
    label: "1. Build .APK Langsung",
    hint: "Android Gradle",
    description: "Kompilasi source code Android (.ZIP / GitHub) menjadi .apk",
  },
  {
    value: "web2apk",
    label: "2. Build Web to .APK",
    hint: "WebView Android",
    description: "Ubah URL Website, HTML, ZIP Web, atau repo GitHub ke .apk",
  },
  {
    value: "exe",
    label: "3. Build .EXE Langsung",
    hint: "Windows Electron",
    description: "Kemas proyek Electron (.ZIP / GitHub) menjadi Portable .exe",
  },
  {
    value: "web2exe",
    label: "4. Build Web to .EXE",
    hint: "Desktop Portable",
    description: "Ubah URL Website, HTML, ZIP Web, atau repo GitHub ke .exe",
  },
];

const SOURCE_OPTIONS_BY_PIPELINE: Record<
  BuilderMode,
  Array<ModernSelectOption<StudioSourceMode>>
> = {
  console: [
    {
      value: "zip",
      label: "1. Upload File .ZIP Android (Gradle)",
      hint: "Arsip .zip",
      description: "Unggah source proyek Android Studio / Gradle secara langsung",
    },
    {
      value: "github",
      label: "2. Hubungkan Repository GitHub",
      hint: "Repo Publik / Privat",
      description: "Ambil source proyek Android langsung dari akun atau URL GitHub",
    },
  ],
  web2apk: [
    {
      value: "url",
      label: "1. URL Website Live",
      hint: "Rekomendasi Full-Stack",
      description: "Bungkus URL website online agar tampilan & API berjalan 100% live",
    },
    {
      value: "github",
      label: "2. Hubungkan GitHub",
      hint: "Vite / React / HTML",
      description: "Baca repository web akun GitHub atau URL repo publik secara langsung",
    },
    {
      value: "html",
      label: "3. Mode HTML",
      hint: "Single-File",
      description: "Tulis kode di editor langsung atau unggah berkas .html",
    },
    {
      value: "zip",
      label: "4. Mode FILE.ZIP",
      hint: "Statis / Node 22",
      description: "Bundel website HTML statis atau proyek Vite / React dalam arsip .zip",
    },
  ],
  exe: [
    {
      value: "zip",
      label: "1. Upload File .ZIP Electron",
      hint: "Arsip .zip",
      description: "Unggah proyek Electron desktop (package.json + entry main) menjadi .exe",
    },
    {
      value: "github",
      label: "2. Hubungkan Repository GitHub",
      hint: "Repo Publik / Privat",
      description: "Ambil proyek Electron langsung dari repository GitHub Anda",
    },
  ],
  web2exe: [
    {
      value: "url",
      label: "1. URL Website Live",
      hint: "Rekomendasi Full-Stack",
      description: "Kemas website live Anda ke aplikasi desktop Windows Portable .exe",
    },
    {
      value: "github",
      label: "2. Hubungkan GitHub",
      hint: "Vite / React / HTML",
      description: "Ambil repository web GitHub dan kompilasi ke Windows Portable .exe",
    },
    {
      value: "html",
      label: "3. Mode HTML",
      hint: "Single-File",
      description: "Tulis kode HTML di editor atau unggah .html menjadi aplikasi desktop",
    },
    {
      value: "zip",
      label: "4. Mode FILE.ZIP",
      hint: "Statis / Node 22",
      description: "Bundel web statis atau proyek Vite / React .zip ke Windows Portable .exe",
    },
  ],
};

const STUDIO_OVERVIEW_META: Record<
  BuilderMode | "empty",
  {
    headline: string;
    description: string;
    runnerLabel: string;
    metricLabel: string;
    historyTitle: string;
    historySubtitle: string;
    emptyTitle: string;
    emptyDescription: string;
    logTitle: string;
    logSubtitle: string;
    logEmptyMessage: string;
  }
> = {
  empty: {
    headline: "Build Studio Terpadu untuk Aplikasi Android .APK & Windows Portable .EXE.",
    description:
      "Pilih Mode Pipeline Build Studio pada langkah pertama di bawah (Build .APK Langsung, Web to .APK, Build .EXE Langsung, atau Web to .EXE), lalu pilih sumber proyek Anda. Kuota build bulanan hanya berkurang jika kompilasi berhasil.",
    runnerLabel: "Cloud APK & Windows",
    metricLabel: "Total Build Workspace",
    historyTitle: "Riwayat Build & Unduhan Workspace",
    historySubtitle: "Menampilkan seluruh riwayat kompilasi .APK dan .EXE milik akun Anda secara real-time",
    emptyTitle: "Belum ada riwayat build di workspace",
    emptyDescription:
      "Pilih Mode Pipeline Build Studio di atas, tentukan sumber proyek Anda, lalu mulai kompilasi pertama Anda.",
    logTitle: "Inspeksi Log & Jejak Build",
    logSubtitle: "Menampilkan jejak kompilasi, ID antrean Server Fii, dan diagnostik error tersanitasi",
    logEmptyMessage:
      "Pilih salah satu baris build di atas untuk memeriksa rincian proses dan log kompilasi.",
  },
  console: {
    headline: "Build File .APK Langsung dari Arsip Proyek Android Anda.",
    description:
      "Unggah arsip proyek Gradle atau hubungkan repository GitHub, kompilasi otomatis via Server Fii JDK 21, dan unduh file .apk hasil build secara real-time.",
    runnerLabel: "Server Fii JDK 21",
    metricLabel: "Build Langsung .APK",
    historyTitle: "Riwayat Build & Unduhan APK (Build Langsung)",
    historySubtitle: "Menampilkan khusus kompilasi proyek Android Gradle (.ZIP / GitHub)",
    emptyTitle: "Belum ada build proyek Android langsung",
    emptyDescription:
      "Pilih sumber proyek (.ZIP atau GitHub) di atas lalu unggah proyek Android Gradle Anda untuk memulai.",
    logTitle: "Inspeksi Log & Jejak Build (Build Langsung .APK)",
    logSubtitle: "Menampilkan ringkasan tugas Gradle, ID antrean Server Fii & pesan error proyek Android",
    logEmptyMessage:
      "Pilih baris build Android langsung di atas untuk memeriksa log kompilasi Gradle dan status APK.",
  },
  web2apk: {
    headline: "Konversi Website menjadi Aplikasi Android .APK Native.",
    description:
      "Ubah URL Website Live, repository GitHub Web, kode HTML, atau bundel Vite/React .ZIP menjadi APK Android WebView lengkap dengan DownloadManager dan izin native.",
    runnerLabel: "Server Fii JDK 21",
    metricLabel: "Build Web ke .APK",
    historyTitle: "Riwayat Build & Unduhan APK (Web ke .APK)",
    historySubtitle: "Menampilkan khusus hasil konversi URL Website, GitHub Web, HTML & FILE.ZIP Web",
    emptyTitle: "Belum ada riwayat konversi Web ke .APK",
    emptyDescription:
      "Pilih sumber proyek di atas lalu isi URL Website, Repo GitHub, HTML, atau FILE.ZIP untuk membuat APK pertama Anda.",
    logTitle: "Inspeksi Log & Jejak Build (Web ke .APK)",
    logSubtitle: "Log perakitan aset WebView, build Node 22 / Vite, dan status kompilasi Gradle Server Fii",
    logEmptyMessage:
      "Pilih baris build Web ke .APK di atas untuk memeriksa detail proyek WebView, run ID, dan log kompilasi APK.",
  },
  exe: {
    headline: "Build File .EXE Portable dari Proyek Electron Windows Anda.",
    description:
      "Unggah arsip proyek Electron (.zip) atau hubungkan repository GitHub untuk dikemas menjadi satu file Windows Portable .exe x64 mandiri tanpa installer.",
    runnerLabel: "Server Fii Windows x64",
    metricLabel: "Build Langsung .EXE",
    historyTitle: "Riwayat Build & Unduhan Windows (Build Langsung .EXE)",
    historySubtitle: "Menampilkan khusus kompilasi proyek Electron desktop (.ZIP / GitHub)",
    emptyTitle: "Belum ada build proyek Electron langsung",
    emptyDescription:
      "Pilih sumber proyek (.ZIP atau GitHub) di atas lalu unggah proyek Electron Anda untuk memulai.",
    logTitle: "Inspeksi Log & Jejak Build (Build Langsung .EXE)",
    logSubtitle: "Menampilkan ringkasan Electron Builder, ID antrean Server Fii Windows & pesan error proyek",
    logEmptyMessage:
      "Pilih baris build Electron langsung di atas untuk memeriksa log packaging Portable .exe.",
  },
  web2exe: {
    headline: "Konversi Website menjadi Aplikasi Windows Portable .EXE.",
    description:
      "Bungkus URL Website Live, repository GitHub, kode HTML, atau bundel FILE.ZIP menjadi file tunggal Windows Portable .exe x64 mandiri tanpa proses instalasi.",
    runnerLabel: "Server Fii Windows x64",
    metricLabel: "Build Web ke .EXE",
    historyTitle: "Riwayat Build & Unduhan Windows (Web ke .EXE)",
    historySubtitle: "Menampilkan khusus hasil konversi URL Website, GitHub Web, HTML & FILE.ZIP Web menjadi Portable .exe",
    emptyTitle: "Belum ada riwayat konversi Web ke .EXE",
    emptyDescription:
      "Pilih sumber proyek di atas untuk membuat aplikasi Windows Portable .exe pertama Anda.",
    logTitle: "Inspeksi Log & Jejak Build (Web ke .EXE)",
    logSubtitle: "Log perakitan Electron Portable, kompilasi Node 22 / Vite, dan packaging Windows Server Fii",
    logEmptyMessage:
      "Pilih baris build Web ke .EXE di atas untuk memeriksa detail proyek Electron, run ID, dan log packaging .exe.",
  },
};

const VIEW_TO_PATH: Record<ActiveView, string> = {
  console: "/",
  web2apk: "/web-to-apk",
  exe: "/exe",
  web2exe: "/web-to-exe",
  saas: "/pricing",
  account: "/account",
  support: "/support",
  templates: "/templates",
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
  if (path === "/support") return "support";
  if (path === "/templates") return "templates";
  if (path === "/privacy") return "privacy";
  if (path === "/terms") return "terms";
  if (path === "/admin") return "admin";
  if (path === "/blueprints") return "blueprints";
  if (path === "/setup") return "setup";
  return "console";
}

function resolveInitialPipelineFromPath(): BuilderMode | "" {
  if (typeof window === "undefined") return "";
  const path = window.location.pathname.toLowerCase().replace(/\/+$/, "") || "/";
  if (path === "/apk") return "console";
  if (path === "/web-to-apk") return "web2apk";
  if (path === "/exe") return "exe";
  if (path === "/web-to-exe") return "web2exe";
  return "";
}

function getInitialPermission(): NotificationPermission | "unsupported" {
  if (typeof window === "undefined" || typeof Notification === "undefined") {
    return "unsupported";
  }
  return Notification.permission;
}

export default function App() {
  const [activeView, setActiveViewState] = useState<ActiveView>(resolveInitialViewFromPath);
  const [studioPipelineMode, setStudioPipelineMode] = useState<BuilderMode | "">(
    resolveInitialPipelineFromPath
  );
  const [studioSource, setStudioSource] = useState<StudioSourceMode | "">("");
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
  const [verifiedGmailSeed, setVerifiedGmailSeed] = useState<GmailVerifySuccessPayload | null>(null);
  const [supportTickets, setSupportTickets] = useState<SupportTicket[]>([
    {
      id: "t-1001",
      userId: "owner-id",
      userEmail: "babanglelang@gmail.com",
      userName: "Fii Owner",
      subject: "Panduan setup GITHUB_KEYSTORE_* secrets",
      category: "keystore",
      message: "Bagaimana cara menambahkan 4 secret ANDROID_KEYSTORE_* di repository GitHub agar rilis APK ditandatangani permanen?",
      status: "resolved",
      createdAt: new Date().toISOString(),
      adminReply: "Silakan ke menu Settings > Secrets and variables > Actions di repo GitHub Anda, lalu masukkan 4 secret base64 keystore rilis Anda.",
    },
  ]);

  const handleCreateTicket = (subject: string, category: SupportTicket["category"], message: string) => {
    if (!currentUser) return;
    const newT: SupportTicket = {
      id: `t-${Date.now()}`,
      userId: currentUser.id,
      userEmail: currentUser.email,
      userName: currentUser.name,
      subject,
      category,
      message,
      status: "open",
      createdAt: new Date().toISOString(),
    };
    setSupportTickets((prev) => [newT, ...prev]);
  };

  const handleAdminReplyTicket = (ticketId: string, reply: string, status: SupportTicket["status"]) => {
    setSupportTickets((prev) =>
      prev.map((t) => (t.id === ticketId ? { ...t, adminReply: reply, status } : t))
    );
  };

  const setActiveView = useCallback((nextView: ActiveView) => {
    setActiveViewState(nextView);
    if (nextView === "web2apk" || nextView === "exe" || nextView === "web2exe") {
      setStudioPipelineMode(nextView);
      setStudioSource("");
    }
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
      setStudioPipelineMode(resolveInitialPipelineFromPath());
      setStudioSource("");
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
  const currentUserRef = useRef<SaasUser | null>(null);
  const lastUserRefreshAtRef = useRef<number>(0);

  const currentUserId = currentUser?.id || null;
  const currentUserIsOwner = Boolean(currentUser?.isOwner);

  useEffect(() => {
    sessionTokenRef.current = saasSessionToken;
  }, [saasSessionToken]);

  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);

  const saasAuthHeaders = useCallback((): Record<string, string> => {
    const tok = sessionTokenRef.current;
    if (!tok) return {};
    return { Authorization: `Bearer ${tok}` };
  }, []);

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
        typeof Notification !== "function" ||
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

      // Android Chrome & WebViews forbid `new Notification()` (throws Illegal constructor)
      try {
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
      } catch {
        // Silently ignore on mobile browsers / WebViews where Notification constructor is disallowed
      }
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
    if (typeof Notification !== "function") {
      setNotificationPermission("unsupported");
      return;
    }

    try {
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
    } catch {
      setNotificationPermission("unsupported");
    }
  };

  const refreshCurrentUser = useCallback(async (tokenOverride?: string | null) => {
    const now = Date.now();
    if (
      tokenOverride === undefined &&
      currentUserRef.current &&
      now - lastUserRefreshAtRef.current < 2000
    ) {
      return;
    }
    lastUserRefreshAtRef.current = now;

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
      if (res.status === 401 || res.status === 403) {
        setCurrentUser(null);
        return;
      }
      if (!res.ok) {
        if (!currentUserRef.current) setCurrentUser(null);
        return;
      }
      const data = (await res.json()) as {
        authenticated?: boolean;
        user?: SaasUser | null;
      };
      if (data.authenticated && data.user) {
        const nextUser = data.user;
        setCurrentUser((prev) => {
          if (
            prev &&
            prev.id === nextUser.id &&
            prev.name === nextUser.name &&
            prev.avatarUrl === nextUser.avatarUrl &&
            prev.planId === nextUser.planId &&
            prev.monthlyBuildUsed === nextUser.monthlyBuildUsed &&
            prev.monthlyBuildLimit === nextUser.monthlyBuildLimit &&
            prev.githubConnected === nextUser.githubConnected &&
            prev.isOwner === nextUser.isOwner
          ) {
            return prev;
          }
          return nextUser;
        });
      } else {
        setCurrentUser(null);
      }
    } catch {
      clearTimeout(timeoutId);
      if (!currentUserRef.current) {
        setCurrentUser(null);
      }
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const loadBuilds = useCallback(
    async (silent = false) => {
      if (!currentUserId) {
        setBuilds([]);
        setSelectedId(null);
        setLoadingBuilds(false);
        return;
      }
      if (!silent) {
        setLoadingBuilds(true);
      }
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
        if (!silent) {
          setLoadingBuilds(false);
        }
      }
    },
    [currentUserId, saasAuthHeaders]
  );

  const loadBuildsRef = useRef(loadBuilds);
  const refreshCurrentUserRef = useRef(refreshCurrentUser);

  useEffect(() => {
    loadBuildsRef.current = loadBuilds;
  }, [loadBuilds]);

  useEffect(() => {
    refreshCurrentUserRef.current = refreshCurrentUser;
  }, [refreshCurrentUser]);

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
      const gmailVerifyFlag = params.get("gmail_verify");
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
      if (gmailVerifyFlag) {
        params.delete("gmail_verify");
        urlChanged = true;
        fetch("/api/auth/gmail-verify-session")
          .then((r) => (r.ok ? r.json() : null))
          .then(
            (
              json: {
                verified?: boolean;
                email?: string;
                name?: string;
                avatarUrl?: string | null;
                verificationToken?: string;
              } | null
            ) => {
              if (json?.verified && json.email && json.verificationToken) {
                setVerifiedGmailSeed({
                  email: json.email,
                  name: json.name || "",
                  avatarUrl: json.avatarUrl || null,
                  verificationToken: json.verificationToken,
                });
                setAuthModalMode("register");
                setAuthModalOpen(true);
              }
            }
          )
          .catch(() => {});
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
  }, [activeView, currentUser, setActiveView]);

  // Load tenant-isolated builds and scoped config strictly when authenticated user ID changes
  useEffect(() => {
    refreshConfigStatus();
    refreshProviders();
    if (!currentUserId) {
      setBuilds([]);
      setSelectedId(null);
      prevStatusMapRef.current.clear();
      hasSeededStatusMapRef.current = false;
      return;
    }
    prevStatusMapRef.current.clear();
    hasSeededStatusMapRef.current = false;
    void loadBuildsRef.current(false);
  }, [currentUserId, refreshConfigStatus, refreshProviders]);

  const handleAuthSuccess = useCallback(
    (token: string, user: SaasUser) => {
      prevStatusMapRef.current.clear();
      hasSeededStatusMapRef.current = false;
      sessionTokenRef.current = token;
      currentUserRef.current = user;
      setBuilds([]);
      setSelectedId(null);
      setAuthError(null);
      setSaasSessionToken(token);
      setCurrentUser(user);
      setAuthLoading(false);
      setAuthModalOpen(false);
      setStudioPipelineMode("");
      setStudioSource("");
      setActiveView("console");
    },
    [setActiveView]
  );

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
            void refreshCurrentUserRef.current(token ?? undefined);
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
  }, [handleAuthSuccess]);

  // Tenant-isolated Server-Sent Events (SSE) stream (stable per userId, no reconnect loop)
  useEffect(() => {
    if (!currentUserId || typeof EventSource === "undefined") return;
    const sseUrl = saasSessionToken
      ? `/api/events?token=${encodeURIComponent(saasSessionToken)}`
      : "/api/events";
    const es = new EventSource(sseUrl);

    const onBuildCreatedEvent = (ev: MessageEvent) => {
      try {
        const incoming = JSON.parse(ev.data) as BuildRecord;
        if (!currentUserIsOwner && incoming.user_id && incoming.user_id !== currentUserId) {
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
        if (!currentUserIsOwner && updated.user_id && updated.user_id !== currentUserId) {
          return;
        }
        let becameSuccess = false;
        setBuilds((prev) =>
          prev.map((b) => {
            if (b.id !== updated.id) return b;
            if (b.status !== "success" && updated.status === "success") {
              becameSuccess = true;
            }
            return updated;
          })
        );
        if (becameSuccess) {
          void refreshCurrentUserRef.current();
        }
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
      void refreshCurrentUserRef.current();
    };

    es.addEventListener("build:created", onBuildCreatedEvent);
    es.addEventListener("build:updated", onBuildUpdatedEvent);
    es.addEventListener("build:deleted", onBuildDeletedEvent);
    es.addEventListener("user:updated", onAccountUpdatedEvent);
    es.addEventListener("invoice:paid", onAccountUpdatedEvent);

    return () => {
      es.close();
    };
  }, [currentUserId, currentUserIsOwner, saasSessionToken]);

  // Silent safety-net polling while builds are queued/building (no skeleton flash)
  const hasActiveBuilds = useMemo(
    () => builds.some((b) => b.status === "queued" || b.status === "building"),
    [builds]
  );

  useEffect(() => {
    if (!currentUserId || !hasActiveBuilds) {
      return;
    }
    const timer = window.setInterval(() => {
      void loadBuildsRef.current(true);
    }, 15000);
    return () => window.clearInterval(timer);
  }, [currentUserId, hasActiveBuilds]);

  // Subscribe to tenant-scoped Cloud Fii Realtime when authenticated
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
          let becameSuccess = false;
          setBuilds((prev) =>
            prev.map((b) => {
              if (b.id !== updated.id) return b;
              if (b.status !== "success" && updated.status === "success") {
                becameSuccess = true;
              }
              return updated;
            })
          );
          if (becameSuccess) {
            void refreshCurrentUserRef.current();
          }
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
    setStudioPipelineMode("");
    setStudioSource("");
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
          if (updated.status === "success") {
            refreshCurrentUser();
          }
        }
      } catch (err) {
        setBuildsError(err instanceof Error ? err.message : "Gagal sinkronisasi status build.");
      } finally {
        setBusyBuildId(null);
      }
    },
    [refreshCurrentUser, saasAuthHeaders]
  );

  const handleDownloadBuild = useCallback(
    async (build: BuildRecord) => {
      if (!build.output_apk_url) return;
      setBusyBuildId(build.id);
      setBuildsError(null);
      try {
        const res = await fetch(`/api/builds/${encodeURIComponent(build.id)}/download-token`, {
          method: "POST",
          headers: saasAuthHeaders(),
        });
        const data = (await res.json()) as { downloadUrl?: string; error?: string };
        if (!res.ok || !data.downloadUrl) {
          throw new Error(data.error || "Gagal menyiapkan tautan unduhan.");
        }
        const anchor = document.createElement("a");
        anchor.href = data.downloadUrl;
        anchor.download = "";
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      } catch (err) {
        setBuildsError(err instanceof Error ? err.message : "Gagal mengunduh berkas build.");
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


  const studioVisibleBuilds = useMemo(() => {
    if (studioPipelineMode === "console") return directApkBuilds;
    if (studioPipelineMode === "web2apk") return web2ApkBuilds;
    if (studioPipelineMode === "exe") return directExeBuilds;
    if (studioPipelineMode === "web2exe") return web2ExeBuilds;
    return builds;
  }, [builds, directApkBuilds, directExeBuilds, studioPipelineMode, web2ApkBuilds, web2ExeBuilds]);

  const selectedStudioBuild = useMemo(
    () =>
      studioVisibleBuilds.find((b) => b.id === selectedId) ||
      studioVisibleBuilds[0] ||
      null,
    [selectedId, studioVisibleBuilds]
  );

  const studioMetrics = useMemo(() => {
    const list = studioVisibleBuilds;
    const total = list.length;
    const successCount = list.filter((b) => b.status === "success").length;
    const activeCount = list.filter(
      (b) => b.status === "queued" || b.status === "building"
    ).length;
    const completed = list.filter(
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
  }, [studioVisibleBuilds]);

  const isBuildStudioView =
    activeView === "console" ||
    activeView === "web2apk" ||
    activeView === "exe" ||
    activeView === "web2exe";

  const activeOverviewMeta = STUDIO_OVERVIEW_META[studioPipelineMode || "empty"];
  const activeSourceOptions = studioPipelineMode
    ? SOURCE_OPTIONS_BY_PIPELINE[studioPipelineMode]
    : [];

  return (
    <div
      className={`min-h-screen px-3.5 pb-6 pt-[74px] sm:px-6 md:pt-[92px] lg:px-8 ${
        currentUser ? "pb-24 md:pb-8" : ""
      }`}
    >
      <div className="mx-auto max-w-[1360px] space-y-4">
        <BentoHeader
          activeView={activeView}
          onChangeView={(next) => {
            if (next === "console") {
              setStudioPipelineMode("");
              setStudioSource("");
            }
            setActiveView(next);
          }}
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
            {isBuildStudioView && (
              <div className="space-y-4 bento-enter">
                {/* FOTO 1 (PALING ATAS): Overview Workspace Bento + Live 2x2 Metrics Bento */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  <section className="bento-card flex flex-col justify-between p-6 lg:col-span-8">
                    <div>
                      <p className="text-xs font-medium text-[#5a606e]">
                        Workspace Pribadi: <strong className="text-[#111216]">{currentUser.email}</strong> ·{" "}
                        {currentUser.isOwner
                          ? "Owner SaaS Unlimited"
                          : `${currentUser.planName} (${currentUser.monthlyBuildUsed}/${currentUser.monthlyBuildLimit} build sukses)`}
                      </p>
                      <h1 className="font-display mt-2.5 max-w-2xl text-2xl font-bold tracking-tight text-[#111216] text-balance sm:text-3xl">
                        {activeOverviewMeta.headline}
                      </h1>
                      <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-[#5a606e]">
                        {activeOverviewMeta.description}
                      </p>
                    </div>

                    <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-[#e2e4ea] pt-4 text-xs text-[#5a606e]">
                      <span>
                        Penyimpanan:{" "}
                        <strong className="font-semibold text-[#111216]">
                          {configStatus?.supabaseConfigured
                            ? "Cloud Fii Aktif"
                            : "Workspace Lokal"}
                        </strong>{" "}
                        · Mesin Build:{" "}
                        <strong className="font-semibold text-[#111216]">
                          {configStatus?.githubActionsConfigured
                            ? `${activeOverviewMeta.runnerLabel}`
                            : "Siap Dihubungkan"}
                        </strong>
                      </span>

                      <button
                        type="button"
                        onClick={() => setActiveView("saas")}
                        className="font-semibold text-[#111216] hover:text-[#b91c1c] whitespace-nowrap"
                      >
                        Kelola Kuota
                      </button>
                    </div>
                  </section>

                  <section
                    aria-label="Ringkasan metrik Build Studio"
                    className="bento-card grid grid-cols-2 lg:col-span-4"
                  >
                    <div className="border-b border-r border-[#e2e4ea] p-5">
                      <span className="text-xs font-medium text-[#5a606e]">
                        {activeOverviewMeta.metricLabel}
                      </span>
                      <p className="font-mono-tabular mt-2 text-2xl font-bold text-[#111216]">
                        {studioMetrics.total}
                      </p>
                    </div>
                    <div className="border-b border-[#e2e4ea] p-5">
                      <span className="text-xs font-medium text-[#5a606e]">Rasio Sukses</span>
                      <p className="font-mono-tabular mt-2 text-2xl font-bold text-[#16a34a]">
                        {studioMetrics.successRate}%
                      </p>
                    </div>
                    <div className="border-r border-[#e2e4ea] p-5">
                      <span className="text-xs font-medium text-[#5a606e]">Antrean Aktif</span>
                      <p className="font-mono-tabular mt-2 text-2xl font-bold text-[#d97706]">
                        {studioMetrics.activeCount}
                      </p>
                    </div>
                    <div className="p-5">
                      <span className="text-xs font-medium text-[#5a606e]">Rata-rata Durasi</span>
                      <p className="font-mono-tabular mt-2 text-2xl font-bold text-[#111216]">
                        {studioMetrics.avgSec > 0 ? `${studioMetrics.avgSec}d` : "—"}
                      </p>
                    </div>
                  </section>
                </div>

                {/* FOTO 2 (STEP 1): Mode Pipeline Build Studio — Default Kosong */}
                <section
                  aria-label="Langkah 1 Mode Pipeline Build Studio"
                  className="bento-card flex min-w-0 flex-col justify-between gap-3.5 px-5 py-4 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-mono-tabular block text-[11px] font-semibold uppercase tracking-wide text-[#b91c1c]">
                      1. Mode Pipeline Build Studio
                    </span>
                    <p className="mt-0.5 text-sm font-bold text-[#111216]">
                      {studioPipelineMode
                        ? BUILDER_MODE_OPTIONS.find((o) => o.value === studioPipelineMode)?.label
                        : "Pilih Mode Kompilasi (.APK / .EXE)"}
                    </p>
                    <p className="mt-0.5 text-xs text-[#5a606e]">
                      {studioPipelineMode
                        ? BUILDER_MODE_OPTIONS.find((o) => o.value === studioPipelineMode)?.description
                        : "Tentukan apakah Anda ingin membuild .APK langsung, Web to .APK, .EXE langsung, atau Web to .EXE."}
                    </p>
                  </div>

                  <div className="w-full min-w-0 shrink-0 sm:w-[390px]">
                    <ModernSelect<BuilderMode | "">
                      id="builder-mode-selector"
                      ariaLabel="Pilih Mode Pipeline Build Studio"
                      value={studioPipelineMode}
                      placeholder="-- Pilih Mode Pipeline Build Studio --"
                      options={BUILDER_MODE_OPTIONS}
                      onChange={(nextMode) => {
                        setStudioPipelineMode(nextMode);
                        setStudioSource("");
                        if (nextMode) {
                          setActiveView(nextMode);
                        }
                      }}
                      align="right"
                      icon={<Layers className="h-4 w-4 text-[#b91c1c]" aria-hidden="true" />}
                    />
                  </div>
                </section>

                {/* FOTO 3 (STEP 2): Pilih Sumber Proyek — Muncul HANYA setelah Mode Pipeline dipilih */}
                {studioPipelineMode !== "" && (
                  <section
                    aria-label="Langkah 2 Pilih Sumber Proyek"
                    className="bento-card flex min-w-0 flex-col justify-between gap-3.5 px-5 py-4 sm:flex-row sm:items-center bento-enter"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="font-mono-tabular block text-[11px] font-semibold uppercase tracking-wide text-[#b91c1c]">
                        2. Pilih Sumber Proyek
                      </span>
                      <p className="mt-0.5 text-sm font-bold text-[#111216]">
                        {studioSource
                          ? activeSourceOptions.find((o) => o.value === studioSource)?.label
                          : "Pilih Sumber Masukan Proyek"}
                      </p>
                      <p className="mt-0.5 text-xs text-[#5a606e]">
                        {studioSource
                          ? activeSourceOptions.find((o) => o.value === studioSource)?.description
                          : "Pilih asal file proyek (URL Website, GitHub, Kode HTML, atau Arsip .ZIP) untuk membuka form konfigurasi."}
                      </p>
                    </div>

                    <div className="w-full min-w-0 shrink-0 sm:w-[390px]">
                      <ModernSelect<StudioSourceMode | "">
                        id="project-source-selector"
                        ariaLabel="Pilih Sumber Proyek"
                        value={studioSource}
                        placeholder="-- Pilih Sumber Proyek --"
                        options={activeSourceOptions}
                        onChange={(nextSrc) => setStudioSource(nextSrc)}
                        align="right"
                        icon={<FolderOpen className="h-4 w-4 text-[#b91c1c]" aria-hidden="true" />}
                      />
                    </div>
                  </section>
                )}

                {/* STEP 3: Form Konfigurasi — Muncul HANYA setelah Mode Pipeline & Sumber Proyek dipilih */}
                {studioPipelineMode === "console" && studioSource !== "" && (
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 bento-enter">
                    <BuildUploadBento
                      controlledSourceMode={studioSource === "github" ? "github" : "zip"}
                      colSpanClass="lg:col-span-12"
                      onBuildCreated={handleBuildCreated}
                      onSwitchToWebToApk={() => {
                        setStudioPipelineMode("web2apk");
                        setStudioSource("zip");
                        setActiveView("web2apk");
                      }}
                      inputRef={projectInputRef}
                      saasUser={currentUser}
                      authHeaders={saasAuthHeaders}
                    />
                  </div>
                )}

                {studioPipelineMode === "web2apk" && studioSource !== "" && (
                  <div className="bento-enter">
                    <WebToApkView
                      controlledSourceMode={studioSource as WebSourceMode}
                      hideOverviewAndHistory
                      onBuildCreated={handleWebBuildCreated}
                      saasUser={currentUser}
                      saasAuthHeaders={saasAuthHeaders}
                    />
                  </div>
                )}

                {studioPipelineMode === "exe" && studioSource !== "" && (
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 bento-enter">
                    <ExeUploadBento
                      controlledSourceMode={studioSource === "github" ? "github" : "zip"}
                      colSpanClass="lg:col-span-12"
                      onBuildCreated={handleBuildCreated}
                      onSwitchToWebToExe={() => {
                        setStudioPipelineMode("web2exe");
                        setStudioSource("zip");
                        setActiveView("web2exe");
                      }}
                      onSwitchToApk={() => {
                        setStudioPipelineMode("console");
                        setStudioSource("zip");
                        setActiveView("console");
                      }}
                      inputRef={exeProjectInputRef}
                      saasUser={currentUser}
                      authHeaders={saasAuthHeaders}
                    />
                  </div>
                )}

                {studioPipelineMode === "web2exe" && studioSource !== "" && (
                  <div className="bento-enter">
                    <WebToExeView
                      controlledSourceMode={studioSource as WebSourceMode}
                      hideOverviewAndHistory
                      onBuildCreated={handleWebBuildCreated}
                      saasUser={currentUser}
                      saasAuthHeaders={saasAuthHeaders}
                    />
                  </div>
                )}

                {/* Riwayat Build & Inspeksi Log di bagian bawah */}
                <BuildHistoryBento
                  builds={studioVisibleBuilds}
                  loading={loadingBuilds}
                  error={buildsError}
                  selectedId={selectedStudioBuild?.id || null}
                  realtimeActive={Boolean(configStatus?.supabaseRealtimeConfigured)}
                  notificationsEnabled={notificationsEnabled}
                  notificationPermission={notificationPermission}
                  onToggleNotifications={handleToggleNotifications}
                  onSelect={setSelectedId}
                  onRefresh={() => void loadBuilds(false)}
                  onFocusUpload={() => {
                    if (!studioPipelineMode) {
                      document.getElementById("builder-mode-selector")?.focus();
                    } else if (!studioSource) {
                      document.getElementById("project-source-selector")?.focus();
                    } else {
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }
                  }}
                  onInstallUsb={setUsbInstallBuild}
                  onOpenQr={setQrBuild}
                  onSyncBuild={handleSyncBuild}
                  onCancelBuild={handleCancelBuild}
                  onDeleteBuild={handleDeleteBuild}
                  onDownloadBuild={handleDownloadBuild}
                  busyBuildId={busyBuildId}
                  colSpanClass="lg:col-span-12"
                  title={activeOverviewMeta.historyTitle}
                  subtitle={activeOverviewMeta.historySubtitle}
                  emptyTitle={activeOverviewMeta.emptyTitle}
                  emptyDescription={activeOverviewMeta.emptyDescription}
                  emptyActionLabel={
                    studioPipelineMode === "exe" || studioPipelineMode === "web2exe"
                      ? "Mulai Build .EXE Pertama"
                      : "Mulai Build Pertama"
                  }
                />

                <LogInspectorBento
                  build={selectedStudioBuild}
                  title={activeOverviewMeta.logTitle}
                  subtitle={activeOverviewMeta.logSubtitle}
                  emptyMessage={activeOverviewMeta.logEmptyMessage}
                  onOpenQr={setQrBuild}
                  onSyncBuild={handleSyncBuild}
                  onCancelBuild={handleCancelBuild}
                  onDownloadBuild={handleDownloadBuild}
                  busyBuildId={busyBuildId}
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
            {activeView === "support" && (
              <div className="bento-enter">
                <SupportTicketsView
                  currentUser={currentUser}
                  tickets={supportTickets}
                  onCreateTicket={handleCreateTicket}
                  onAdminReply={handleAdminReplyTicket}
                  onBackToConsole={() => {
                    setStudioPipelineMode("");
                    setStudioSource("");
                    setActiveView("console");
                  }}
                />
              </div>
            )}
            {activeView === "templates" && (
              <div className="bento-enter">
                <TemplateGalleryView
                  onSelectPipeline={(pipeline) => {
                    setStudioPipelineMode(pipeline);
                    setStudioSource("zip");
                    setActiveView(pipeline as ActiveView);
                  }}
                  onBackToConsole={() => {
                    setStudioPipelineMode("");
                    setStudioSource("");
                    setActiveView("console");
                  }}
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
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-semibold text-[#111216]">FiiTools SaaS · fiitools.web.id</span>
            <OwnerSocialIcons size="sm" />
          </div>
          <div className="flex flex-wrap items-center gap-5">
            {currentUser && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setStudioPipelineMode("");
                    setStudioSource("");
                    setActiveView("console");
                  }}
                  className="hover:text-[#111216]"
                >
                  Build Studio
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
          onChangeView={(next) => {
            if (next === "console") {
              setStudioPipelineMode("");
              setStudioSource("");
            }
            setActiveView(next);
          }}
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
        initialVerifiedGmail={verifiedGmailSeed}
        onConsumeInitialVerifiedGmail={() => setVerifiedGmailSeed(null)}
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
