import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Code2,
  Eye,
  FileArchive,
  FileCode2,
  FolderGit2,
  FolderOpen,
  GitBranch,
  Globe,
  HelpCircle,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  LogOut,
  Monitor,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Smartphone,
  Upload,
} from "lucide-react";
import type { BuildRecord, BuildType } from "../types/build";
import type { SaasUser } from "../types/saas";
import { DualTargetPreviewCard } from "./DualTargetPreviewCard";
import { formatUploadErrorMessage, uploadProjectArchive } from "../lib/zipOptimizer";
import {
  DEFAULT_HTML_TEMPLATE,
  analyzeHtmlCodeForWebToApk,
  analyzeLiveUrlForWebToApk,
  analyzeWebsiteZip,
  generateWebToApkArchive,
  renderDefaultIconPreviewDataUrl,
  suggestPackageId,
  validateAppName,
  validatePackageId,
  validateVersionName,
  validateWebsiteUrl,
  type AndroidPermissionsConfig,
  type ScreenOrientation,
  type StatusBarIconStyle,
  type WebSourceMode,
  type WebViewFeaturesConfig,
  type WebViewUserAgentMode,
  type ZipAnalysisResult,
} from "../lib/webToApkGenerator";
import { PreBuildValidationCard } from "./PreBuildValidationCard";
import { BuildHistoryBento } from "./BuildHistoryBento";
import { LogInspectorBento } from "./LogInspectorBento";
import { ModernSelect } from "./ModernSelect";
import { DeepLinkInfoModal } from "./DeepLinkInfoModal";
import { ApkLoginGuideCard } from "./ApkLoginGuideCard";

const MAX_WEBSITE_ZIP_BYTES = 200 * 1024 * 1024;

interface GitHubUser {
  login: string;
  name: string | null;
  avatar_url: string;
  html_url: string;
}

interface GitHubRepo {
  id: number;
  name: string;
  full_name: string;
  owner: string;
  private: boolean;
  default_branch: string;
  description: string | null;
  language: string | null;
  updated_at: string;
  html_url: string;
  size: number;
}

interface GitHubFolderOption {
  path: string;
  hasIndexHtml: boolean;
  hasPackageJson: boolean;
}

interface WebToApkViewProps {
  onBuildCreated: (build: BuildRecord) => void;
  saasUser?: SaasUser | null;
  saasAuthHeaders?: () => Record<string, string>;
  builds?: BuildRecord[];
  loadingBuilds?: boolean;
  buildsError?: string | null;
  selectedBuild?: BuildRecord | null;
  realtimeActive?: boolean;
  notificationsEnabled?: boolean;
  notificationPermission?: NotificationPermission | "unsupported";
  onToggleNotifications?: () => void;
  onSelectBuild?: (id: string) => void;
  onRefreshBuilds?: () => void;
  onInstallUsb?: (build: BuildRecord) => void;
  onOpenQr?: (build: BuildRecord) => void;
  onSyncBuild?: (build: BuildRecord) => void;
  onCancelBuild?: (build: BuildRecord) => void;
  onDeleteBuild?: (build: BuildRecord) => void;
  onDownloadBuild?: (build: BuildRecord) => void;
  busyBuildId?: string | null;
  onSwitchToDirectApk?: () => void;
  controlledSourceMode?: WebSourceMode;
  hideOverviewAndHistory?: boolean;
}

function parseGitHubRepoUrl(
  input: string
): { owner: string; repo: string; branch?: string; subfolder?: string } | null {
  const cleaned = input
    .trim()
    .replace(/^https?:\/\/(www\.)?github\.com\//i, "")
    .replace(/^github\.com\//i, "")
    .replace(/\/+$/, "");
  if (!cleaned) return null;
  const parts = cleaned.split("/").filter(Boolean);
  if (parts.length < 2) return null;
  const owner = parts[0];
  const repo = parts[1].replace(/\.git$/i, "");
  if (!/^[a-zA-Z0-9-]{1,39}$/.test(owner) || !/^[a-zA-Z0-9._-]{1,100}$/.test(repo)) {
    return null;
  }
  if (parts[2] === "tree" && parts[3]) {
    const branch = parts[3];
    const subfolder = parts.slice(4).join("/");
    return {
      owner,
      repo,
      branch,
      subfolder: subfolder || undefined,
    };
  }
  return { owner, repo };
}

export const WebToApkView: React.FC<WebToApkViewProps> = ({
  onBuildCreated,
  saasUser,
  saasAuthHeaders,
  builds = [],
  loadingBuilds = false,
  buildsError = null,
  selectedBuild = null,
  realtimeActive = false,
  notificationsEnabled = false,
  notificationPermission = "unsupported",
  onToggleNotifications = () => {},
  onSelectBuild = () => {},
  onRefreshBuilds = () => {},
  onInstallUsb = () => {},
  onOpenQr,
  onSyncBuild,
  onCancelBuild,
  onDeleteBuild,
  onDownloadBuild,
  busyBuildId = null,
  onSwitchToDirectApk,
  controlledSourceMode,
  hideOverviewAndHistory = false,
}) => {
  const maxZipMb = saasUser?.isOwner ? 200 : saasUser?.maxZipMb || 200;
  const sourceSectionRef = useRef<HTMLElement | null>(null);
  const htmlFileInputRef = useRef<HTMLInputElement | null>(null);
  const zipFileInputRef = useRef<HTMLInputElement | null>(null);
  const iconFileInputRef = useRef<HTMLInputElement | null>(null);

  const [sourceMode, setSourceMode] = useState<WebSourceMode>(controlledSourceMode || "url");

  // Mode 1: Live URL
  const [websiteUrl, setWebsiteUrl] = useState<string>("");

  // Mode 2: GitHub OAuth & Repositories (session token held strictly in memory)
  const [ghSessionToken, setGhSessionToken] = useState<string | null>(null);
  const [ghUser, setGhUser] = useState<GitHubUser | null>(null);
  const [ghRepos, setGhRepos] = useState<GitHubRepo[]>([]);
  const [ghSearch, setGhSearch] = useState<string>("");
  const [ghLoadingRepos, setGhLoadingRepos] = useState<boolean>(false);
  const [ghSelectedRepo, setGhSelectedRepo] = useState<GitHubRepo | null>(null);
  const [ghBranches, setGhBranches] = useState<string[]>([]);
  const [ghBranch, setGhBranch] = useState<string>("main");
  const [ghFolders, setGhFolders] = useState<GitHubFolderOption[]>([
    { path: "", hasIndexHtml: false, hasPackageJson: false },
  ]);
  const [ghTargetSubfolder, setGhTargetSubfolder] = useState<string>("");
  const [ghLoadingFolders, setGhLoadingFolders] = useState<boolean>(false);
  const [ghPublicUrlInput, setGhPublicUrlInput] = useState<string>("");
  const [ghPublicBranch, setGhPublicBranch] = useState<string>("main");
  const [ghPublicFolders, setGhPublicFolders] = useState<GitHubFolderOption[]>([]);
  const [ghPublicUrlError, setGhPublicUrlError] = useState<string | null>(null);
  const [ghFetchingArchive, setGhFetchingArchive] = useState<boolean>(false);
  const [ghOAuthNotice, setGhOAuthNotice] = useState<{
    configured: boolean;
    callbackUrl: string;
  } | null>(null);

  // Mode 3: HTML
  const [htmlCode, setHtmlCode] = useState<string>(DEFAULT_HTML_TEMPLATE);
  const [htmlFileName, setHtmlFileName] = useState<string | null>(null);
  const [htmlPaneMode, setHtmlPaneMode] = useState<"code" | "split" | "preview">("code");
  const [previewViewport, setPreviewViewport] = useState<"mobile" | "desktop">("mobile");

  // Mode 4 & GitHub fetched archive
  const [websiteZipFile, setWebsiteZipFile] = useState<File | null>(null);
  const [zipAnalysis, setZipAnalysis] = useState<ZipAnalysisResult | null>(null);
  const [analyzingZip, setAnalyzingZip] = useState(false);
  const [zipDragActive, setZipDragActive] = useState(false);
  const [entryFile, setEntryFile] = useState<string>("index.html");

  // Android Config
  const [appName, setAppName] = useState<string>("");
  const [packageId, setPackageId] = useState<string>("");
  const [packageTouched, setPackageTouched] = useState<boolean>(false);
  const [versionName, setVersionName] = useState<string>("1.0.0");
  const [versionCode, setVersionCode] = useState<number>(1);
  const [buildType, setBuildType] = useState<BuildType>("release");
  const [createRelease, setCreateRelease] = useState<boolean>(false);

  const [iconFile, setIconFile] = useState<File | null>(null);
  const [iconPreviewUrl, setIconPreviewUrl] = useState<string>("");

  const [orientation, setOrientation] = useState<ScreenOrientation>("sensor");
  const [minSdk, setMinSdk] = useState<24 | 26 | 29>(24);
  const [deepLinkScheme, setDeepLinkScheme] = useState<string>("");
  const [themeColor, setThemeColor] = useState<string>("#B91C1C");
  const [statusBarStyle, setStatusBarStyle] = useState<StatusBarIconStyle>("light");
  const [enableSplashScreen, setEnableSplashScreen] = useState<boolean>(true);
  const [showDeepLinkModal, setShowDeepLinkModal] = useState<boolean>(false);
  const [features, setFeatures] = useState<WebViewFeaturesConfig>({
    fullscreen: false,
    pullToRefresh: true,
    backNavigation: true,
    fileUpload: true,
    openExternalLinksExternally: true,
    enableZoom: false,
    offlineCacheMode: true,
    keepScreenOn: false,
    blockScreenshots: false,
    userAgentMode: "mobile",
    customUserAgent: "",
  });
  const [permissions, setPermissions] = useState<AndroidPermissionsConfig>({
    camera: false,
    location: false,
    microphone: false,
    storage: true,
    notifications: false,
    vibrate: false,
  });

  const [submitting, setSubmitting] = useState<boolean>(false);
  const [stageText, setStageText] = useState<string>("Menyiapkan build...");
  const [progressPct, setProgressPct] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const authHeaders = useCallback((): Record<string, string> => {
    const base = saasAuthHeaders ? saasAuthHeaders() : {};
    const h: Record<string, string> = { ...base };
    if (ghSessionToken) {
      h.Authorization = `Bearer ${ghSessionToken}`;
    }
    return h;
  }, [ghSessionToken, saasAuthHeaders]);

  const loadGitHubRepos = useCallback(
    async (tokenOverride?: string | null) => {
      setGhLoadingRepos(true);
      try {
        const base = saasAuthHeaders ? saasAuthHeaders() : {};
        const headers: Record<string, string> = { ...base };
        const tok = tokenOverride !== undefined ? tokenOverride : ghSessionToken;
        if (tok) headers.Authorization = `Bearer ${tok}`;
        const res = await fetch("/api/github/repos", { headers });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Gagal memuat daftar repository GitHub.");
        }
        setGhRepos(Array.isArray(data.repos) ? (data.repos as GitHubRepo[]) : []);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Gagal memuat repository GitHub.");
      } finally {
        setGhLoadingRepos(false);
      }
    },
    [ghSessionToken, saasAuthHeaders]
  );

  const lastLoadedUserIdRef = useRef<string | null>(null);

  // Reset tenant-scoped GitHub & archive state strictly when authenticated user ID changes
  useEffect(() => {
    const nextUserId = saasUser?.id || null;
    if (lastLoadedUserIdRef.current === nextUserId) {
      return;
    }
    lastLoadedUserIdRef.current = nextUserId;

    setGhSessionToken(null);
    setGhUser(null);
    setGhRepos([]);
    setGhSelectedRepo(null);
    setGhBranches([]);
    setGhFolders([{ path: "", hasIndexHtml: false, hasPackageJson: false }]);
    setGhTargetSubfolder("");
    setWebsiteZipFile(null);
    setZipAnalysis(null);

    if (!nextUserId) return;

    const hdrs = saasAuthHeaders ? saasAuthHeaders() : {};
    fetch("/api/github/session", { headers: hdrs })
      .then((r) => r.json())
      .then((data: { connected?: boolean; user?: GitHubUser | null }) => {
        if (data.connected && data.user) {
          setGhUser(data.user);
          loadGitHubRepos(null);
        }
      })
      .catch(() => {});

    fetch("/api/auth/github/url?intent=connect_github", { headers: hdrs })
      .then((r) => r.json())
      .then((data: { configured?: boolean; callbackUrl?: string }) => {
        if (typeof data.callbackUrl === "string") {
          setGhOAuthNotice({
            configured: Boolean(data.configured),
            callbackUrl: data.callbackUrl,
          });
        }
      })
      .catch(() => {});
  }, [loadGitHubRepos, saasAuthHeaders, saasUser?.id]);

  useEffect(() => {
    const processMessage = (payload: unknown) => {
      if (!payload || typeof payload !== "object") return;
      const data = payload as Record<string, unknown>;
      if (data.type === "GITHUB_OAUTH_SUCCESS") {
        const token = typeof data.sessionToken === "string" ? data.sessionToken : null;
        const user = data.user as GitHubUser | undefined;
        setErrorMsg(null);
        setGhSessionToken(token);
        if (user) setGhUser(user);
        loadGitHubRepos(token);
      } else if (data.type === "GITHUB_OAUTH_ERROR") {
        setErrorMsg(
          typeof data.error === "string" ? data.error : "Otorisasi GitHub gagal."
        );
      }
    };

    const handleMessage = (event: MessageEvent) => {
      const origin = event.origin || "";
      const allowedOrigin =
        origin.endsWith(".run.app") ||
        origin.includes("localhost") ||
        origin.includes("fiitools.web.id") ||
        origin === window.location.origin;

      if (!allowedOrigin) return;
      processMessage(event.data);
    };

    window.addEventListener("message", handleMessage);
    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        bc = new BroadcastChannel("fiitools_oauth");
        bc.onmessage = (ev) => processMessage(ev.data);
      }
    } catch {
      // Optional
    }

    return () => {
      window.removeEventListener("message", handleMessage);
      try {
        bc?.close();
      } catch {
        // Ignore
      }
    };
  }, [loadGitHubRepos]);

  // Icon preview generator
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
  const websiteUrlError = useMemo(
    () => (sourceMode === "url" ? validateWebsiteUrl(websiteUrl) : null),
    [sourceMode, websiteUrl]
  );

  const handleAppNameChange = (value: string) => {
    setAppName(value);
    if (!packageTouched) {
      setPackageId(suggestPackageId(value));
    }
  };

  const handleWebsiteUrlChange = (val: string) => {
    setWebsiteUrl(val);
    try {
      const parsed = new URL(val.trim());
      const hostParts = parsed.hostname.replace(/^www\./, "").split(".");
      if (hostParts[0] && hostParts[0].length >= 2) {
        const cleanLabel = hostParts[0].replace(/[^a-zA-Z0-9]+/g, " ").trim();
        if (!packageTouched && cleanLabel) {
          setAppName(cleanLabel);
          setPackageId(suggestPackageId(cleanLabel));
        }
      }
    } catch {
      // ignore partial typing
    }
  };

  const handleConnectGitHub = async () => {
    setErrorMsg(null);
    setGhPublicUrlError(null);
    try {
      const hdrs = saasAuthHeaders ? saasAuthHeaders() : {};
      const res = await fetch("/api/auth/github/url?intent=connect_github", {
        headers: hdrs,
      });
      const data = (await res.json()) as {
        configured?: boolean;
        url?: string | null;
        callbackUrl?: string;
      };
      if (data.callbackUrl) {
        setGhOAuthNotice({
          configured: Boolean(data.configured),
          callbackUrl: data.callbackUrl,
        });
      }
      if (!data.configured || !data.url) {
        setErrorMsg(
          `GitHub OAuth App belum disetel di environment (GITHUB_OAUTH_CLIENT_ID & GITHUB_OAUTH_CLIENT_SECRET). Anda tetap dapat menggunakan URL repository publik GitHub di bawah.`
        );
        return;
      }

      const authWin = window.open(
        data.url,
        "fiitools_github_oauth",
        "width=640,height=740"
      );
      if (!authWin) {
        setErrorMsg("Popup browser diblokir. Izinkan popup untuk menghubungkan akun GitHub.");
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal memulai OAuth GitHub.");
    }
  };

  const handleDisconnectGitHub = async () => {
    await fetch("/api/github/logout", { method: "POST" }).catch(() => {});
    setGhSessionToken(null);
    setGhUser(null);
    setGhRepos([]);
    setGhSelectedRepo(null);
    setGhBranches([]);
    setGhFolders([{ path: "", hasIndexHtml: false, hasPackageJson: false }]);
    setGhTargetSubfolder("");
  };

  const loadGitHubFolders = useCallback(
    async (owner: string, repo: string, branch: string, isPublic = false) => {
      setGhLoadingFolders(true);
      try {
        const res = await fetch(
          `/api/github/folders?owner=${encodeURIComponent(owner)}&repo=${encodeURIComponent(repo)}&branch=${encodeURIComponent(branch)}`,
          { headers: authHeaders() }
        );
        const data = await res.json();
        if (res.ok && Array.isArray(data.folders)) {
          const list = data.folders as GitHubFolderOption[];
          if (isPublic) {
            setGhPublicFolders(list);
          } else {
            setGhFolders(list.length > 0 ? list : [{ path: "", hasIndexHtml: false, hasPackageJson: false }]);
          }
          setGhTargetSubfolder("");
        }
      } catch {
        // Fallback to root folder
      } finally {
        setGhLoadingFolders(false);
      }
    },
    [authHeaders]
  );

  const handleSelectGitHubRepo = async (repo: GitHubRepo) => {
    const defaultBranch = repo.default_branch || "main";
    setGhSelectedRepo(repo);
    setGhBranch(defaultBranch);
    setGhBranches([defaultBranch]);
    setGhTargetSubfolder("");
    setErrorMsg(null);

    try {
      const res = await fetch(
        `/api/github/branches?owner=${encodeURIComponent(repo.owner)}&repo=${encodeURIComponent(repo.name)}`,
        { headers: authHeaders() }
      );
      const data = await res.json();
      if (res.ok && Array.isArray(data.branches) && data.branches.length > 0) {
        setGhBranches(data.branches as string[]);
      }
    } catch {
      // fallback to default branch
    }

    loadGitHubFolders(repo.owner, repo.name, defaultBranch, false);
  };

  const handleSubfolderSelectionChange = async (nextFolder: string) => {
    setGhTargetSubfolder(nextFolder);
    if (websiteZipFile && sourceMode === "github") {
      setAnalyzingZip(true);
      try {
        const analysis = await analyzeWebsiteZip(websiteZipFile, nextFolder, maxZipMb);
        setZipAnalysis(analysis);
        if (analysis.entryFile) {
          setEntryFile(analysis.entryFile);
        }
      } finally {
        setAnalyzingZip(false);
      }
    }
  };

  const fetchAndInspectRepoArchive = async (
    owner: string,
    repo: string,
    branch: string,
    subfolderOverride?: string,
    isPublic = false
  ) => {
    setErrorMsg(null);
    setGhFetchingArchive(true);
    setAnalyzingZip(true);
    setZipAnalysis(null);
    const activeFolder = subfolderOverride !== undefined ? subfolderOverride : ghTargetSubfolder;
    try {
      if (isPublic && ghPublicFolders.length === 0) {
        await loadGitHubFolders(owner, repo, branch, true);
      }

      const res = await fetch("/api/github/fetch-zip", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...authHeaders(),
        },
        body: JSON.stringify({ owner, repo, branch, subfolder: activeFolder }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `Gagal mengambil arsip repository (${res.status}).`);
      }

      const blob = await res.blob();
      const file = new File([blob], `${repo}-${branch}.zip`, {
        type: "application/zip",
        lastModified: Date.now(),
      });
      setWebsiteZipFile(file);

      const analysis = await analyzeWebsiteZip(file, activeFolder, maxZipMb);
      setZipAnalysis(analysis);
      if (analysis.entryFile) {
        setEntryFile(analysis.entryFile);
      }

      const cleanSourceName = activeFolder
        ? activeFolder.split("/").pop() || repo
        : repo;
      const cleanTitle = cleanSourceName.replace(/[_-]+/g, " ").trim().slice(0, 40);
      if (cleanTitle.length >= 2) {
        setAppName(cleanTitle);
        if (!packageTouched) {
          setPackageId(suggestPackageId(cleanTitle));
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal memuat repository GitHub.");
    } finally {
      setGhFetchingArchive(false);
      setAnalyzingZip(false);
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
    const base = file.name.replace(/\.(html?|HTML?)$/, "").replace(/[_-]+/g, " ").trim();
    if (base.length >= 2) {
      const titleCase = base.slice(0, 40);
      setAppName(titleCase);
      if (!packageTouched) {
        setPackageId(suggestPackageId(titleCase));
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
      const result = await analyzeWebsiteZip(file, undefined, maxZipMb);
      setZipAnalysis(result);
      if (result.entryFile) {
        setEntryFile(result.entryFile);
      }
      const base = file.name.replace(/\.zip$/i, "").replace(/[_-]+/g, " ").trim();
      if (base.length >= 2) {
        const suggestedName = base.slice(0, 40);
        setAppName(suggestedName);
        if (!packageTouched) {
          setPackageId(suggestPackageId(suggestedName));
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

  const filteredRepos = useMemo(() => {
    const q = ghSearch.trim().toLowerCase();
    if (!q) return ghRepos;
    return ghRepos.filter(
      (r) =>
        r.full_name.toLowerCase().includes(q) ||
        (r.description || "").toLowerCase().includes(q) ||
        (r.language || "").toLowerCase().includes(q)
    );
  }, [ghRepos, ghSearch]);

  const urlValidation = useMemo(() => analyzeLiveUrlForWebToApk(websiteUrl), [websiteUrl]);
  const htmlValidation = useMemo(() => analyzeHtmlCodeForWebToApk(htmlCode), [htmlCode]);

  const webMetrics = useMemo(() => {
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
    return { total, activeCount, successRate, avgSec };
  }, [builds]);

  const sourceReady =
    sourceMode === "url"
      ? urlValidation.canBuild
      : sourceMode === "html"
      ? htmlValidation.canBuild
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

    if (appNameError) return setErrorMsg(appNameError);
    if (packageIdError) return setErrorMsg(packageIdError);
    if (versionNameError) return setErrorMsg(versionNameError);
    if (sourceMode === "url" && websiteUrlError) return setErrorMsg(websiteUrlError);
    if (!sourceReady) {
      return setErrorMsg(
        sourceMode === "html"
          ? "Masukkan kode HTML atau unggah file .html terlebih dahulu."
          : sourceMode === "github"
          ? "Pilih repository GitHub dan klik 'Muat & Analisis Repository' terlebih dahulu."
          : zipAnalysis?.error || "Unggah arsip website .zip yang valid terlebih dahulu."
      );
    }

    try {
      setSubmitting(true);
      setProgressPct(8);
      setStageText("Mempersiapkan proyek Android WebView...");

      const synthesized = await generateWebToApkArchive(
        {
          sourceMode,
          websiteUrl,
          htmlCode,
          websiteZipFile,
          targetSubfolder: sourceMode === "github" ? ghTargetSubfolder : undefined,
          entryFile,
          appName,
          packageId,
          versionName,
          versionCode,
          buildType,
          createRelease,
          iconFile,
          orientation,
          minSdk,
          deepLinkScheme: deepLinkScheme.trim() || undefined,
          themeColor,
          statusBarStyle,
          enableSplashScreen,
          features,
          permissions,
        },
        (stage) => setStageText(stage)
      );

      setProgressPct(25);
      const buildAuthHeaders = saasAuthHeaders || authHeaders;
      const inputFilePath = await uploadProjectArchive(
        synthesized.file,
        (uploadPct) => setProgressPct(25 + Math.round(uploadPct * 0.65)),
        (stage) => setStageText(stage),
        buildAuthHeaders
      );

      setProgressPct(94);
      setStageText("Memicu Server Fii JDK 21 untuk kompilasi APK...");

      const triggerRes = await fetch("/api/builds/trigger", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...buildAuthHeaders(),
        },
        body: JSON.stringify({
          project_name: synthesized.ciProjectName,
          version_name: versionName.trim(),
          build_type: buildType,
          input_file_path: inputFilePath,
          create_release: createRelease,
          source_type: `web_${sourceMode}`,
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

  const renderZipAnalysisCard = () => {
    if (analyzingZip) {
      return (
        <div className="mt-4">
          <PreBuildValidationCard
            loading
            loadingLabel="Memindai struktur arsip web, mendeteksi framework, script build & keamanan Zip-Slip..."
            canBuild={false}
            status="blocked"
            summary=""
            checks={[]}
          />
        </div>
      );
    }

    if (!zipAnalysis) return null;

    const zipStatus: "ready" | "warning" | "blocked" = !zipAnalysis.valid
      ? "blocked"
      : zipAnalysis.checks.some((c) => c.severity === "warn") || zipAnalysis.warnings.length > 0
      ? "warning"
      : "ready";

    const metaItems: string[] = zipAnalysis.valid
      ? [
          zipAnalysis.frameworkHint,
          `${zipAnalysis.totalFiles} berkas`,
          `${zipAnalysis.breakdown.html} HTML`,
          `${zipAnalysis.breakdown.css + zipAnalysis.breakdown.js} CSS/JS`,
          zipAnalysis.strippedRootFolder ? `Root: ${zipAnalysis.strippedRootFolder}/` : "Root: /",
        ]
      : [];

    return (
      <div className="mt-4 space-y-3">
        <PreBuildValidationCard
          canBuild={zipAnalysis.valid}
          status={zipStatus}
          summary={
            zipAnalysis.valid
              ? `Sumber web siap dibungkus ke Android APK (${zipAnalysis.frameworkHint}).`
              : zipAnalysis.error || "Arsip website belum memenuhi syarat kompilasi APK."
          }
          metadataItems={metaItems}
          checks={zipAnalysis.checks || []}
          redirectLabel={
            zipAnalysis.suggestedRedirectMode === "console" && onSwitchToDirectApk
              ? "Pindahkan ke Menu Build File .APK Langsung"
              : undefined
          }
          onRedirectAction={
            zipAnalysis.suggestedRedirectMode === "console" && onSwitchToDirectApk
              ? onSwitchToDirectApk
              : undefined
          }
        />

        {zipAnalysis.valid && (
          <div className="space-y-4 rounded-2xl border border-[#e2e4ea] bg-[#f8f9fb] p-4">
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

            {zipAnalysis.projectKind === "static" && zipAnalysis.htmlCandidates.length > 0 && (
              <div>
                <label
                  htmlFor="web2apk-entry-select"
                  className="block text-xs font-semibold text-[#111216]"
                >
                  Halaman Awal (Entry Point)
                </label>
                <ModernSelect
                  id="web2apk-entry-select"
                  ariaLabel="Halaman Awal (Entry Point)"
                  mono
                  className="mt-1.5"
                  triggerClassName="bg-white"
                  value={entryFile}
                  options={zipAnalysis.htmlCandidates.map((cand) => ({
                    value: cand,
                    label: cand,
                  }))}
                  onChange={setEntryFile}
                />
              </div>
            )}

            <div>
              <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#111216]">
                <FolderOpen className="h-3.5 w-3.5 text-[#5a606e]" aria-hidden="true" />
                <span>Pratinjau Isi Proyek ({zipAnalysis.samplePaths.length} teratas)</span>
              </div>
              <div className="font-mono-tabular max-h-40 overflow-auto rounded-xl border border-[#e2e4ea] bg-white p-3 text-[11px] leading-relaxed text-[#5a606e]">
                {zipAnalysis.samplePaths.map((p) => (
                  <div key={p} className="truncate">
                    {zipAnalysis.projectKind === "node-web" ? `/web_source/${p}` : `/assets/www/${p}`}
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
    );
  };

  useEffect(() => {
    if (controlledSourceMode && controlledSourceMode !== sourceMode) {
      setSourceMode(controlledSourceMode);
      setErrorMsg(null);
      setGhPublicUrlError(null);
    }
  }, [controlledSourceMode, sourceMode]);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {!hideOverviewAndHistory && (
        <>
          {/* Top Overview + 2x2 Metrics for Menu 2 (Web ke .APK) */}
          <section className="bento-card flex flex-col justify-between p-6 lg:col-span-8">
            <div>
              <p className="text-xs font-medium text-[#5a606e]">
                Live WebView Engine · Auto-Build Node 22 + Vite/React · Strict MIME AssetLoader · DownloadManager
              </p>
              <h1 className="font-display mt-2 text-2xl font-bold tracking-tight text-[#111216] sm:text-3xl">
                Konversi Website menjadi Android .APK
              </h1>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#5a606e]">
                Pilih sumber website Anda: <strong>URL Website Live</strong> (untuk web full-stack seperti{" "}
                <span className="font-mono-tabular">fiidownloaders.my.id</span> agar semua API &amp; menu berjalan
                100%), <strong>Hubungkan GitHub</strong>, <strong>Mode HTML</strong>, atau <strong>FILE.ZIP</strong>.
              </p>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-[#e2e4ea] pt-4 text-xs text-[#5a606e]">
              <span>
                Mode terpisah khusus build <strong>Web ke .APK</strong> · Riwayat &amp; log di bawah terisolasi dari Build File .APK Langsung.
              </span>
              {onSwitchToDirectApk && (
                <button
                  type="button"
                  onClick={onSwitchToDirectApk}
                  className="font-semibold text-[#b91c1c] hover:underline whitespace-nowrap"
                >
                  Pindah ke Build File .APK Langsung →
                </button>
              )}
            </div>
          </section>

          <section
            aria-label="Ringkasan metrik Web ke APK"
            className="bento-card grid grid-cols-2 lg:col-span-4"
          >
            <div className="border-b border-r border-[#e2e4ea] p-5">
              <span className="text-xs font-medium text-[#5a606e]">Build Web ke .APK</span>
              <p className="font-mono-tabular mt-2 text-2xl font-bold text-[#111216]">
                {webMetrics.total}
              </p>
            </div>
            <div className="border-b border-[#e2e4ea] p-5">
              <span className="text-xs font-medium text-[#5a606e]">Rasio Sukses</span>
              <p className="font-mono-tabular mt-2 text-2xl font-bold text-[#16a34a]">
                {webMetrics.successRate}%
              </p>
            </div>
            <div className="border-r border-[#e2e4ea] p-5">
              <span className="text-xs font-medium text-[#5a606e]">Antrean Aktif</span>
              <p className="font-mono-tabular mt-2 text-2xl font-bold text-[#d97706]">
                {webMetrics.activeCount}
              </p>
            </div>
            <div className="p-5">
              <span className="text-xs font-medium text-[#5a606e]">Rata-rata Durasi</span>
              <p className="font-mono-tabular mt-2 text-2xl font-bold text-[#111216]">
                {webMetrics.avgSec > 0 ? `${webMetrics.avgSec}d` : "—"}
              </p>
            </div>
          </section>
        </>
      )}

      {!controlledSourceMode && (
        <section ref={sourceSectionRef} className="bento-card p-6 lg:col-span-12">
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-sm font-bold text-[#111216]">
                Pilih Sumber Proyek Web ke .APK
              </h2>
              <span className="text-xs text-[#5a606e]">
                Validasi otomatis berjalan sebelum arsip dikompilasi menjadi APK
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
              {(
                [
                  {
                    id: "url",
                    title: "1. URL Website Live",
                    desc: "Tampilan & API 100% live dari domain online",
                    icon: Globe,
                  },
                  {
                    id: "github",
                    title: "2. Hubungkan GitHub",
                    desc: "Baca repository akun GitHub Anda langsung",
                    icon: FolderGit2,
                  },
                  {
                    id: "html",
                    title: "3. Mode HTML",
                    desc: "Editor kode langsung & unggah file .html",
                    icon: FileCode2,
                  },
                  {
                    id: "zip",
                    title: "4. Mode FILE.ZIP",
                    desc: "Bundel statis atau proyek Vite / React .zip",
                    icon: FileArchive,
                  },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = sourceMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setSourceMode(opt.id);
                      setErrorMsg(null);
                      setGhPublicUrlError(null);
                    }}
                    className={`flex items-start gap-3 rounded-2xl border p-3.5 text-left transition-colors ${
                      active
                        ? "border-[#b91c1c] bg-red-50/40"
                        : "border-[#e2e4ea] bg-[#f8f9fb] hover:border-[#cfd4de]"
                    }`}
                  >
                    <div
                      className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                        active
                          ? "bg-[#b91c1c] text-white"
                          : "border border-[#e2e4ea] bg-white text-[#111216]"
                      }`}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <span className="block text-xs font-bold text-[#111216]">{opt.title}</span>
                      <span className="mt-0.5 block text-[11px] leading-snug text-[#5a606e]">
                        {opt.desc}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Left Column: Active Source Workspace */}
      <section className="bento-card flex flex-col p-6 lg:col-span-7">
        {sourceMode === "url" && (
          <>
            <div>
              <h2 className="font-display text-lg font-bold text-[#111216]">
                Opsi 1: URL Website Live (Rekomendasi Full-Stack)
              </h2>
              <p className="mt-0.5 text-xs text-[#5a606e]">
                Membungkus website aktif Anda ke APK Android native lengkap dengan Hardware Acceleration,
                Cookie Session, DownloadManager + Blob Bridge, Intent WhatsApp/Email, dan Pull-to-Refresh.
              </p>
            </div>

            <div className="mt-5 space-y-4">
              <div>
                <label htmlFor="web2apk-live-url" className="block text-xs font-semibold text-[#111216]">
                  Alamat URL Website
                </label>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  <input
                    id="web2apk-live-url"
                    type="url"
                    required
                    value={websiteUrl}
                    onChange={(e) => handleWebsiteUrlChange(e.target.value)}
                    placeholder="https://fiidownloaders.my.id"
                    className="font-mono-tabular min-w-[220px] flex-1 rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] px-3.5 py-2.5 text-sm text-[#111216] focus:border-[#b91c1c] focus:bg-white focus:outline-none"
                  />
                </div>
                {websiteUrlError && (
                  <p className="mt-1.5 text-xs font-medium text-[#dc2626]">{websiteUrlError}</p>
                )}
              </div>

              <PreBuildValidationCard
                canBuild={urlValidation.canBuild}
                status={urlValidation.status}
                summary={urlValidation.summary}
                checks={urlValidation.checks}
              />

              <DualTargetPreviewCard
                embeddedMode="apk"
                sourceUrl={websiteUrl}
                appName={appName}
                packageOrAppId={packageId}
                versionName={versionName}
                themeColor={themeColor}
                statusBarStyle={statusBarStyle}
                iconPreviewUrl={iconPreviewUrl}
                fullscreen={features.fullscreen}
                backNavigation={features.backNavigation}
              />

              <div className="rounded-2xl border border-[#e2e4ea] bg-[#f8f9fb] p-4 space-y-2.5">
                <p className="text-xs font-semibold text-[#111216]">
                  Kenapa Mode URL Live mencegah Layar Putih pada web seperti FiiDownloaders?
                </p>
                <ul className="list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-[#5a606e]">
                  <li>Seluruh backend API (pencarian, deteksi link, progres unduhan real-time) langsung tersambung ke server produksi Anda.</li>
                  <li>File hasil unduhan langsung masuk ke folder <span className="font-mono-tabular">Downloads</span> HP via Android DownloadManager &amp; JavaScript Blob Bridge.</li>
                  <li>Tautan eksternal seperti WhatsApp Chat, Gmail, dan Report Bug otomatis membuka aplikasi native Android terkait.</li>
                  <li>Jika jaringan pengguna terputus, tampil kartu pemulihan dengan tombol <strong>Muat Ulang Halaman</strong> (bukan layar putih kosong).</li>
                </ul>
              </div>
            </div>
          </>
        )}

        {sourceMode === "github" && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-[#111216]">
                  Opsi 2: Ambil Proyek Langsung dari GitHub
                </h2>
                <p className="mt-0.5 text-xs text-[#5a606e]">
                  Hubungkan akun GitHub untuk membaca repository (public &amp; private) atau muat URL repo publik.
                </p>
              </div>
              {ghUser ? (
                <div className="flex items-center gap-2.5">
                  <div className="flex items-center gap-2 rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] px-3 py-1.5">
                    {ghUser.avatar_url && (
                      <img
                        src={ghUser.avatar_url}
                        alt={ghUser.login}
                        className="h-5 w-5 rounded-full object-cover"
                      />
                    )}
                    <span className="text-xs font-semibold text-[#111216]">@{ghUser.login}</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleDisconnectGitHub}
                    className="bento-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Putus</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleConnectGitHub}
                  className="bento-btn-primary inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold whitespace-nowrap"
                >
                  <FolderGit2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Hubungkan Akun GitHub</span>
                </button>
              )}
            </div>

            {ghOAuthNotice && !ghOAuthNotice.configured && !ghUser && (
              <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
                <p className="font-semibold">Konfigurasi OAuth GitHub App diperlukan untuk akses repo Private:</p>
                <p className="mt-1">
                  Setel <span className="font-mono-tabular font-semibold">GITHUB_OAUTH_CLIENT_ID</span> &amp;{" "}
                  <span className="font-mono-tabular font-semibold">GITHUB_OAUTH_CLIENT_SECRET</span> dengan Callback URL:
                </p>
                <code className="font-mono-tabular mt-1.5 block break-all rounded-lg bg-white px-2.5 py-1.5 text-[11px] text-[#111216] border border-amber-200">
                  {ghOAuthNotice.callbackUrl}
                </code>
              </div>
            )}

            {ghUser && (
              <div className="mt-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#5a606e]" />
                    <input
                      type="text"
                      value={ghSearch}
                      onChange={(e) => setGhSearch(e.target.value)}
                      placeholder="Cari repository Anda..."
                      className="w-full rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] py-2 pl-8 pr-3 text-xs text-[#111216] focus:border-[#b91c1c] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => loadGitHubRepos()}
                    disabled={ghLoadingRepos}
                    className="bento-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${ghLoadingRepos ? "animate-spin" : ""}`} />
                    <span>Muat Ulang</span>
                  </button>
                </div>

                <div className="max-h-60 divide-y divide-[#e2e4ea] overflow-auto rounded-2xl border border-[#e2e4ea] bg-[#f8f9fb]">
                  {ghLoadingRepos ? (
                    <div className="p-6 text-center text-xs text-[#5a606e]">
                      Memuat daftar repository dari akun @{ghUser.login}...
                    </div>
                  ) : filteredRepos.length === 0 ? (
                    <div className="p-6 text-center text-xs text-[#5a606e]">
                      Tidak ada repository yang sesuai pencarian.
                    </div>
                  ) : (
                    filteredRepos.map((repo) => {
                      const active = ghSelectedRepo?.id === repo.id;
                      return (
                        <button
                          key={repo.id}
                          type="button"
                          onClick={() => handleSelectGitHubRepo(repo)}
                          className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                            active ? "bg-red-50/60" : "hover:bg-white"
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="truncate text-xs font-bold text-[#111216]">
                                {repo.full_name}
                              </span>
                              {repo.private && (
                                <span className="inline-flex items-center gap-1 rounded border border-[#e2e4ea] bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[#5a606e]">
                                  <Lock className="h-2.5 w-2.5" />
                                  Private
                                </span>
                              )}
                            </div>
                            {repo.description && (
                              <p className="mt-0.5 truncate text-[11px] text-[#5a606e]">
                                {repo.description}
                              </p>
                            )}
                          </div>
                          <div className="shrink-0 text-right">
                            <span className="font-mono-tabular block text-[11px] font-medium text-[#111216]">
                              {repo.language || "Web"}
                            </span>
                            <span className="font-mono-tabular block text-[10px] text-[#5a606e]">
                              {repo.default_branch}
                            </span>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>

                {ghSelectedRepo && (
                  <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[#e2e4ea] bg-white p-3.5 sm:grid-cols-12 sm:items-end">
                    <div className="sm:col-span-4">
                      <label htmlFor="gh-branch-select" className="flex items-center gap-1.5 text-xs font-semibold text-[#111216]">
                        <GitBranch className="h-3.5 w-3.5 text-[#b91c1c]" />
                        <span>Branch ({ghSelectedRepo.name})</span>
                      </label>
                      <ModernSelect
                        id="gh-branch-select"
                        ariaLabel="Branch GitHub"
                        mono
                        className="mt-1.5"
                        value={ghBranch}
                        options={ghBranches.map((br) => ({ value: br, label: br }))}
                        onChange={(nextBranch) => {
                          setGhBranch(nextBranch);
                          loadGitHubFolders(
                            ghSelectedRepo.owner,
                            ghSelectedRepo.name,
                            nextBranch,
                            false
                          );
                        }}
                      />
                    </div>

                    <div className="sm:col-span-4">
                      <label htmlFor="gh-folder-select" className="flex items-center gap-1.5 text-xs font-semibold text-[#111216]">
                        <FolderOpen className="h-3.5 w-3.5 text-[#b91c1c]" />
                        <span>Folder Target {ghLoadingFolders ? "(memindai...)" : ""}</span>
                      </label>
                      <ModernSelect
                        id="gh-folder-select"
                        ariaLabel="Folder Target GitHub"
                        mono
                        className="mt-1.5"
                        value={ghTargetSubfolder}
                        options={ghFolders.map((folder) => {
                          const hints = [
                            folder.hasPackageJson ? "package.json" : "",
                            folder.hasIndexHtml ? "index.html" : "",
                          ]
                            .filter(Boolean)
                            .join(", ");
                          const label = folder.path === "" ? "/ (Root Repo)" : `/${folder.path}`;
                          return {
                            value: folder.path,
                            label,
                            hint: hints || undefined,
                          };
                        })}
                        onChange={(val) => {
                          void handleSubfolderSelectionChange(val);
                        }}
                      />
                    </div>

                    <div className="sm:col-span-4">
                      <button
                        type="button"
                        disabled={ghFetchingArchive}
                        onClick={() =>
                          fetchAndInspectRepoArchive(
                            ghSelectedRepo.owner,
                            ghSelectedRepo.name,
                            ghBranch,
                            ghTargetSubfolder,
                            false
                          )
                        }
                        className="bento-btn-primary inline-flex w-full items-center justify-center gap-2 px-4 py-2 text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                      >
                        {ghFetchingArchive ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <FolderOpen className="h-3.5 w-3.5" />
                        )}
                        <span>Muat &amp; Analisis</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Always-available Public Repo URL Loader */}
            <div className="mt-4 rounded-2xl border border-[#e2e4ea] bg-[#f8f9fb] p-4">
              <p className="text-xs font-semibold text-[#111216]">
                Atau Muat Langsung dari URL Repository Publik GitHub
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <input
                  type="text"
                  value={ghPublicUrlInput}
                  onChange={(e) => {
                    setGhPublicUrlInput(e.target.value);
                    if (ghPublicUrlError) setGhPublicUrlError(null);
                  }}
                  placeholder="https://github.com/username/nama-repo"
                  className="font-mono-tabular min-w-[210px] flex-1 rounded-xl border border-[#e2e4ea] bg-white px-3 py-2 text-xs text-[#111216] focus:border-[#b91c1c] focus:outline-none"
                />
                <input
                  type="text"
                  value={ghPublicBranch}
                  onChange={(e) => setGhPublicBranch(e.target.value)}
                  placeholder="main"
                  aria-label="Branch"
                  className="font-mono-tabular w-24 rounded-xl border border-[#e2e4ea] bg-white px-3 py-2 text-xs text-[#111216] focus:border-[#b91c1c] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={ghLoadingFolders}
                  onClick={() => {
                    const parsed = parseGitHubRepoUrl(ghPublicUrlInput);
                    if (!parsed) {
                      setGhPublicUrlError("Format repo tidak valid. Contoh: https://github.com/user/repo");
                      return;
                    }
                    setGhPublicUrlError(null);
                    setErrorMsg(null);
                    const targetBr = parsed.branch || ghPublicBranch.trim() || "main";
                    if (parsed.branch) setGhPublicBranch(parsed.branch);
                    if (parsed.subfolder) setGhTargetSubfolder(parsed.subfolder);
                    void loadGitHubFolders(parsed.owner, parsed.repo, targetBr, true);
                  }}
                  className="bento-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-[#5a606e]" />
                  <span>Cek Folder</span>
                </button>
                <button
                  type="button"
                  disabled={ghFetchingArchive}
                  onClick={() => {
                    const parsed = parseGitHubRepoUrl(ghPublicUrlInput);
                    if (!parsed) {
                      setGhPublicUrlError("Format repo tidak valid. Contoh: https://github.com/user/repo");
                      return;
                    }
                    setGhPublicUrlError(null);
                    setErrorMsg(null);
                    const targetBr = parsed.branch || ghPublicBranch.trim() || "main";
                    const targetFolder = parsed.subfolder ?? ghTargetSubfolder;
                    if (parsed.branch) setGhPublicBranch(parsed.branch);
                    if (parsed.subfolder) setGhTargetSubfolder(parsed.subfolder);
                    void fetchAndInspectRepoArchive(
                      parsed.owner,
                      parsed.repo,
                      targetBr,
                      targetFolder,
                      true
                    );
                  }}
                  className="bento-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                >
                  {ghFetchingArchive ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#b91c1c]" />
                  ) : (
                    <FolderGit2 className="h-3.5 w-3.5 text-[#b91c1c]" />
                  )}
                  <span>Ambil Repo</span>
                </button>
              </div>
              {ghPublicUrlError && (
                <p role="alert" className="mt-2 text-xs font-medium text-[#dc2626]">
                  {ghPublicUrlError}
                </p>
              )}
              {ghPublicFolders.length > 0 && (
                <div className="mt-3">
                  <label htmlFor="gh-public-folder-select" className="block text-[11px] font-semibold text-[#111216]">
                    Pilih Folder Proyek di Repository Publik
                  </label>
                  <ModernSelect
                    id="gh-public-folder-select"
                    ariaLabel="Pilih Folder Proyek di Repository Publik"
                    mono
                    className="mt-1"
                    triggerClassName="bg-white"
                    value={ghTargetSubfolder}
                    options={ghPublicFolders.map((folder) => {
                      const hints = [
                        folder.hasPackageJson ? "package.json" : "",
                        folder.hasIndexHtml ? "index.html" : "",
                      ]
                        .filter(Boolean)
                        .join(", ");
                      const label = folder.path === "" ? "/ (Root Repo)" : `/${folder.path}`;
                      return {
                        value: folder.path,
                        label,
                        hint: hints || undefined,
                      };
                    })}
                    onChange={(val) => {
                      void handleSubfolderSelectionChange(val);
                    }}
                  />
                </div>
              )}
            </div>

            {renderZipAnalysisCard()}
          </>
        )}

        {sourceMode === "html" && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-[#111216]">
                  Opsi 3: Editor HTML &amp; Unggah Berkas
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

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-b border-[#e2e4ea] pb-3">
              <div className="inline-flex flex-wrap rounded-xl bg-[#f4f5f7] p-1">
                {(
                  [
                    { id: "code", label: "Kode HTML", icon: Code2 },
                    { id: "preview", label: "Live Preview", icon: Eye },
                    { id: "split", label: "Split Preview", icon: Layers },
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
                    className={`flex flex-col overflow-hidden bg-white transition-all ${
                      previewViewport === "mobile"
                        ? "h-[440px] w-full max-w-[310px] rounded-[28px] border-[5px] border-[#111216] shadow-lg"
                        : "h-[440px] w-full rounded-2xl border border-[#d6dae3] shadow-xs"
                    }`}
                  >
                    {previewViewport === "mobile" && !features.fullscreen && (
                      <div
                        className={`flex shrink-0 items-center justify-between px-4 py-1 text-[10px] font-semibold ${
                          statusBarStyle === "dark" ? "text-[#111216]" : "text-white"
                        }`}
                        style={{ backgroundColor: themeColor }}
                      >
                        <span className="font-mono-tabular">09:41</span>
                        <span className="truncate max-w-[140px]">{appName || "Aplikasi Android"}</span>
                        <span className="font-mono-tabular">APK</span>
                      </div>
                    )}
                    <iframe
                      title="Pratinjau HTML WebView"
                      sandbox="allow-scripts allow-forms allow-modals"
                      srcDoc={htmlCode}
                      className="h-full w-full flex-1 border-0 bg-white"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="mt-4">
              <PreBuildValidationCard
                canBuild={htmlValidation.canBuild}
                status={htmlValidation.status}
                summary={htmlValidation.summary}
                checks={htmlValidation.checks}
              />
            </div>
          </>
        )}

        {sourceMode === "zip" && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-[#111216]">
                  Opsi 4: Bundel Website atau Proyek Vite/React (FILE.ZIP)
                </h2>
                <p className="mt-0.5 text-xs text-[#5a606e]">
                  Mendukung HTML statis maupun proyek mentah Vite/React/Astro (dikompilasi otomatis di CI agar tidak layar putih).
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
                    ? `${(websiteZipFile.size / (1024 * 1024)).toFixed(2)} MB · Arsip dipilih`
                    : "HTML statis, hasil build dist/, atau kode sumber Vite/React (maks. 200 MB)"}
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

            {renderZipAnalysisCard()}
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
              placeholder="Misal: FiiDownloaders"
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

          <div className="space-y-3 border-t border-[#e2e4ea] pt-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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

              <div>
                <label htmlFor="web2apk-min-sdk" className="block text-xs font-semibold text-[#111216]">
                  Kompatibilitas Android (minSdk)
                </label>
                <ModernSelect
                  id="web2apk-min-sdk"
                  ariaLabel="Kompatibilitas Android (minSdk)"
                  className="mt-1.5"
                  value={String(minSdk) as "24" | "26" | "29"}
                  options={[
                    { value: "24", label: "Android 7.0+ (API 24)", hint: "Standar" },
                    { value: "26", label: "Android 8.0+ (API 26)", hint: "Modern" },
                    { value: "29", label: "Android 10+ (API 29)", hint: "Ketat" },
                  ]}
                  onChange={(val) => setMinSdk(Number(val) as 24 | 26 | 29)}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <span className="block text-xs font-semibold text-[#111216]">
                  Warna Tema &amp; Status Bar
                </span>
                <div className="mt-1.5 flex items-center gap-1.5">
                  {["#B91C1C", "#111216", "#2563EB", "#059669", "#7C3AED", "#EA580C"].map((hex) => {
                    const active = themeColor.toUpperCase() === hex;
                    return (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Pilih warna tema ${hex}`}
                        onClick={() => setThemeColor(hex)}
                        className={`h-7 w-7 shrink-0 rounded-lg border transition-transform ${
                          active ? "scale-105 border-[#111216] ring-2 ring-[#111216]/20" : "border-[#e2e4ea]"
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    );
                  })}
                  <input
                    type="color"
                    aria-label="Warna tema kustom"
                    value={themeColor}
                    onChange={(e) => setThemeColor(e.target.value.toUpperCase())}
                    className="h-7 w-8 cursor-pointer rounded-lg border border-[#e2e4ea] bg-white p-0.5"
                  />
                </div>
              </div>

              <div>
                <span className="block text-xs font-semibold text-[#111216]">
                  Gaya Ikon Status Bar
                </span>
                <div className="mt-1.5 grid grid-cols-2 rounded-xl bg-[#f4f5f7] p-1">
                  {(
                    [
                      { id: "light", label: "Ikon Putih" },
                      { id: "dark", label: "Ikon Gelap" },
                    ] as const
                  ).map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setStatusBarStyle(st.id)}
                      className={`rounded-lg py-1.5 text-xs font-semibold transition-colors ${
                        statusBarStyle === st.id
                          ? "bg-white text-[#111216] shadow-xs"
                          : "text-[#5a606e] hover:text-[#111216]"
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:items-end">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="web2apk-deeplink" className="block text-xs font-semibold text-[#111216]">
                    Skema Deep Link / OAuth Native
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowDeepLinkModal(true)}
                    className="bento-btn-secondary inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-[#111216] whitespace-nowrap hover:border-[#b91c1c] hover:text-[#b91c1c]"
                    title="Buka panduan cara mengisi Skema Deep Link"
                  >
                    <HelpCircle className="h-3.5 w-3.5 text-[#b91c1c]" aria-hidden="true" />
                    <span>Cara Isi</span>
                  </button>
                </div>
                <div className="mt-1.5 flex items-center overflow-hidden rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] focus-within:border-[#b91c1c] focus-within:bg-white">
                  <input
                    id="web2apk-deeplink"
                    type="text"
                    maxLength={32}
                    value={deepLinkScheme}
                    onChange={(e) => setDeepLinkScheme(e.target.value.toLowerCase().replace(/[^a-z0-9.-]/g, ""))}
                    placeholder={(packageId.split(".").pop() || "fiitools").replace(/[^a-z0-9]/g, "")}
                    className="font-mono-tabular min-w-0 flex-1 bg-transparent px-3 py-2 text-xs text-[#111216] placeholder:text-[#8b92a1] focus:outline-none"
                  />
                  <span className="font-mono-tabular shrink-0 border-l border-[#e2e4ea] bg-[#f4f5f7] px-2.5 py-2 text-[11px] font-semibold text-[#5a606e]">
                    ://auth
                  </span>
                </div>
              </div>

              <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] px-3 py-2 text-xs font-medium text-[#111216]">
                <input
                  type="checkbox"
                  checked={enableSplashScreen}
                  onChange={(e) => setEnableSplashScreen(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-[#cfd4de] accent-[#b91c1c]"
                />
                <span>Layar Splash Awal (Splash Screen)</span>
              </label>
            </div>

            <DeepLinkInfoModal
              isOpen={showDeepLinkModal}
              onClose={() => setShowDeepLinkModal(false)}
              currentScheme={
                deepLinkScheme ||
                (packageId.split(".").pop() || "fiitools").replace(/[^a-z0-9]/g, "")
              }
              packageId={packageId}
            />
          </div>

          <div className="space-y-3 border-t border-[#e2e4ea] pt-4">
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
                  { key: "enableZoom", label: "Pinch-to-Zoom Halaman" },
                  { key: "offlineCacheMode", label: "Cache Offline WebView" },
                  { key: "keepScreenOn", label: "Jaga Layar Tetap Menyala" },
                  { key: "blockScreenshots", label: "Blokir Screenshot (FLAG_SECURE)" },
                ] as const
              ).map((item) => (
                <label
                  key={item.key}
                  className="flex cursor-pointer items-center gap-2 text-xs text-[#111216]"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(features[item.key])}
                    onChange={(e) =>
                      setFeatures((prev) => ({ ...prev, [item.key]: e.target.checked }))
                    }
                    className="h-3.5 w-3.5 rounded border-[#cfd4de] accent-[#b91c1c]"
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>

            <div className="pt-1">
              <label htmlFor="web2apk-ua-mode" className="block text-xs font-semibold text-[#111216]">
                Mode User-Agent Browser Android
              </label>
              <ModernSelect
                id="web2apk-ua-mode"
                ariaLabel="Mode User-Agent Browser Android"
                className="mt-1.5"
                value={(features.userAgentMode || "mobile") as WebViewUserAgentMode}
                options={[
                  {
                    value: "mobile",
                    label: "Mobile Android WebView (Default)",
                    description: "Optimal untuk tampilan responsif & mobile web",
                  },
                  {
                    value: "desktop",
                    label: "Desktop Chrome (Tampilan PC)",
                    description: "Memaksa website merender layout desktop",
                  },
                  {
                    value: "custom",
                    label: "User-Agent Kustom",
                    description: "Gunakan string User-Agent buatan Anda sendiri",
                  },
                ]}
                onChange={(mode) =>
                  setFeatures((prev) => ({ ...prev, userAgentMode: mode }))
                }
              />
              {features.userAgentMode === "custom" && (
                <input
                  type="text"
                  value={features.customUserAgent || ""}
                  onChange={(e) =>
                    setFeatures((prev) => ({ ...prev, customUserAgent: e.target.value }))
                  }
                  placeholder="Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 ..."
                  className="font-mono-tabular mt-2 w-full rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] px-3 py-2 text-xs text-[#111216] focus:border-[#b91c1c] focus:bg-white focus:outline-none"
                />
              )}
            </div>
          </div>

          <div className="space-y-2.5 border-t border-[#e2e4ea] pt-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#111216]">Izin Android</span>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#16a34a]">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                INTERNET &amp; Unduhan Aktif
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { key: "camera", label: "Kamera" },
                  { key: "location", label: "Lokasi (GPS)" },
                  { key: "microphone", label: "Mikrofon" },
                  { key: "storage", label: "Penyimpanan / Unduhan" },
                  { key: "notifications", label: "Notifikasi (Android 13+)" },
                  { key: "vibrate", label: "Getar / Haptic" },
                ] as const
              ).map((item) => (
                <label
                  key={item.key}
                  className="flex cursor-pointer items-center gap-2 text-xs text-[#111216]"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(permissions[item.key])}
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

          <ApkLoginGuideCard
            packageId={packageId}
            onOpenDeepLinkGuide={() => setShowDeepLinkModal(true)}
          />

          <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[#5a606e]">
            <input
              type="checkbox"
              checked={createRelease}
              onChange={(e) => setCreateRelease(e.target.checked)}
              className="h-4 w-4 rounded border-[#cfd4de] accent-[#b91c1c]"
            />
            <span>Simpan salinan arsip rilis permanen setelah kompilasi sukses</span>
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
            <span>{submitting ? "Merakit & Mengirim ke Server Fii..." : "Buat Proyek & Build APK"}</span>
          </button>
        </form>
      </section>

      {!hideOverviewAndHistory && (
        <>
          <BuildHistoryBento
            builds={builds}
            loading={loadingBuilds}
            error={buildsError}
            selectedId={selectedBuild?.id || null}
            realtimeActive={realtimeActive}
            notificationsEnabled={notificationsEnabled}
            notificationPermission={notificationPermission}
            onToggleNotifications={onToggleNotifications}
            onSelect={onSelectBuild}
            onRefresh={onRefreshBuilds}
            onFocusUpload={() => {
              sourceSectionRef.current?.scrollIntoView({ behavior: "smooth" });
            }}
            onInstallUsb={onInstallUsb}
            onOpenQr={onOpenQr}
            onSyncBuild={onSyncBuild}
            onCancelBuild={onCancelBuild}
            onDeleteBuild={onDeleteBuild}
            onDownloadBuild={onDownloadBuild}
            busyBuildId={busyBuildId}
            colSpanClass="lg:col-span-12"
            title="Riwayat Build & Unduhan APK (Web ke .APK)"
            subtitle="Menampilkan khusus hasil konversi URL Website, GitHub Web, HTML & FILE.ZIP Web"
            emptyTitle="Belum ada riwayat konversi Web ke .APK"
            emptyDescription="Pilih sumber URL Website Live, Repo GitHub Web, HTML, atau FILE.ZIP pada form di atas untuk membuat aplikasi Android pertama Anda."
            emptyActionLabel="Mulai Konversi Web ke .APK"
          />

          <LogInspectorBento
            build={selectedBuild}
            title="Inspeksi Log & Jejak Build (Web ke .APK)"
            subtitle="Log perakitan aset WebView, build Node 22 / Vite, dan status kompilasi Gradle"
            emptyMessage="Pilih baris build Web ke .APK di atas untuk memeriksa detail proyek WebView, run ID, dan log kompilasi APK."
            onOpenQr={onOpenQr}
            onSyncBuild={onSyncBuild}
            onCancelBuild={onCancelBuild}
            onDownloadBuild={onDownloadBuild}
            busyBuildId={busyBuildId}
          />
        </>
      )}
    </div>
  );
};
