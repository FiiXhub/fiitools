import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Code2,
  Eye,
  FileArchive,
  FileCode2,
  FolderGit2,
  FolderOpen,
  GitBranch,
  Globe,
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
import type { BuildRecord } from "../types/build";
import type { SaasUser } from "../types/saas";
import { DualTargetPreviewCard } from "./DualTargetPreviewCard";
import { formatUploadErrorMessage, uploadProjectArchive } from "../lib/zipOptimizer";
import {
  DEFAULT_HTML_TEMPLATE,
  analyzeHtmlCodeForWebToApk,
  analyzeLiveUrlForWebToApk,
  analyzeWebsiteZip,
  generateWebToExeArchive,
  renderDefaultIconPreviewDataUrl,
  suggestPackageId,
  validateAppName,
  validatePackageId,
  validateVersionName,
  validateWebsiteUrl,
  type ExeDesktopFeaturesConfig,
  type ExeWindowConfig,
  type ExeWindowMode,
  type WebSourceMode,
  type ZipAnalysisResult,
} from "../lib/webToExeGenerator";
import { PreBuildValidationCard } from "./PreBuildValidationCard";
import { BuildHistoryBento } from "./BuildHistoryBento";
import { LogInspectorBento } from "./LogInspectorBento";
import { ModernSelect } from "./ModernSelect";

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

interface WebToExeViewProps {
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
  onSyncBuild?: (build: BuildRecord) => void;
  onCancelBuild?: (build: BuildRecord) => void;
  onDeleteBuild?: (build: BuildRecord) => void;
  onDownloadBuild?: (build: BuildRecord) => void;
  busyBuildId?: string | null;
  onSwitchToDirectExe?: () => void;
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

export const WebToExeView: React.FC<WebToExeViewProps> = ({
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
  onSyncBuild,
  onCancelBuild,
  onDeleteBuild,
  onDownloadBuild,
  busyBuildId = null,
  onSwitchToDirectExe,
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

  // Mode 2: GitHub OAuth & Repositories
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
  const [previewViewport, setPreviewViewport] = useState<"mobile" | "desktop">("desktop");

  // Mode 4 & GitHub fetched archive
  const [websiteZipFile, setWebsiteZipFile] = useState<File | null>(null);
  const [zipAnalysis, setZipAnalysis] = useState<ZipAnalysisResult | null>(null);
  const [analyzingZip, setAnalyzingZip] = useState(false);
  const [zipDragActive, setZipDragActive] = useState(false);
  const [entryFile, setEntryFile] = useState<string>("index.html");

  // Windows Desktop Config
  const [appName, setAppName] = useState<string>("");
  const [appId, setAppId] = useState<string>("");
  const [appIdTouched, setAppIdTouched] = useState<boolean>(false);
  const [versionName, setVersionName] = useState<string>("1.0.0");
  const [createRelease, setCreateRelease] = useState<boolean>(false);

  const [iconFile, setIconFile] = useState<File | null>(null);
  const [iconPreviewUrl, setIconPreviewUrl] = useState<string>("");

  const [windowConfig, setWindowConfig] = useState<ExeWindowConfig>({
    mode: "normal",
    width: 1280,
    height: 800,
    resizable: true,
    hideMenuBar: true,
    frameless: false,
    alwaysOnTop: false,
  });

  const [features, setFeatures] = useState<ExeDesktopFeaturesConfig>({
    singleInstanceLock: true,
    openExternalLinksExternally: true,
    persistCookies: true,
    allowDownloads: true,
    allowDevTools: false,
    hardwareAcceleration: true,
    userAgentMode: "desktop",
    customUserAgent: "",
  });

  const [submitting, setSubmitting] = useState<boolean>(false);
  const [stageText, setStageText] = useState<string>("Menyiapkan paket Electron...");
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
          void loadGitHubRepos(null);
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
        void loadGitHubRepos(token);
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
  const appIdError = useMemo(() => validatePackageId(appId), [appId]);
  const versionNameError = useMemo(() => validateVersionName(versionName), [versionName]);
  const websiteUrlError = useMemo(
    () => (sourceMode === "url" ? validateWebsiteUrl(websiteUrl) : null),
    [sourceMode, websiteUrl]
  );

  const handleAppNameChange = (value: string) => {
    setAppName(value);
    if (!appIdTouched) {
      setAppId(suggestPackageId(value));
    }
  };

  const handleWebsiteUrlChange = (val: string) => {
    setWebsiteUrl(val);
    try {
      const parsed = new URL(val.trim());
      const hostParts = parsed.hostname.replace(/^www\./, "").split(".");
      if (hostParts[0] && hostParts[0].length >= 2) {
        const cleanLabel = hostParts[0].replace(/[^a-zA-Z0-9]+/g, " ").trim();
        if (!appIdTouched && cleanLabel) {
          setAppName(cleanLabel);
          setAppId(suggestPackageId(cleanLabel));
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
          "GitHub OAuth App belum disetel di environment. Anda tetap dapat menggunakan URL repository publik GitHub di bawah."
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
      // fallback
    }

    void loadGitHubFolders(repo.owner, repo.name, defaultBranch, false);
  };

  const handleSubfolderSelectionChange = async (nextFolder: string) => {
    setGhTargetSubfolder(nextFolder);
    if (websiteZipFile && sourceMode === "github") {
      setAnalyzingZip(true);
      try {
        const result = await analyzeWebsiteZip(websiteZipFile, nextFolder, maxZipMb);
        setZipAnalysis(result);
        if (result.entryFile) {
          setEntryFile(result.entryFile);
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

      const result = await analyzeWebsiteZip(file, activeFolder, maxZipMb);
      setZipAnalysis(result);
      if (result.entryFile) {
        setEntryFile(result.entryFile);
      }

      const cleanSourceName = activeFolder
        ? activeFolder.split("/").pop() || repo
        : repo;
      const cleanTitle = cleanSourceName.replace(/[_-]+/g, " ").trim().slice(0, 40);
      if (cleanTitle.length >= 2) {
        setAppName(cleanTitle);
        if (!appIdTouched) {
          setAppId(suggestPackageId(cleanTitle));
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
      if (!appIdTouched) {
        setAppId(suggestPackageId(titleCase));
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
        if (!appIdTouched) {
          setAppId(suggestPackageId(suggestedName));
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

  const webExeMetrics = useMemo(() => {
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
    !appIdError &&
    !versionNameError;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (appNameError) return setErrorMsg(appNameError);
    if (appIdError) return setErrorMsg(appIdError);
    if (versionNameError) return setErrorMsg(versionNameError);
    if (sourceMode === "url" && websiteUrlError) return setErrorMsg(websiteUrlError);
    if (!sourceReady) {
      return setErrorMsg(
        sourceMode === "html"
          ? "Masukkan kode HTML atau unggah file .html terlebih dahulu."
          : sourceMode === "github"
          ? "Pilih repository GitHub dan klik 'Muat & Analisis' terlebih dahulu."
          : zipAnalysis?.error || "Unggah arsip website .zip yang valid terlebih dahulu."
      );
    }

    try {
      setSubmitting(true);
      setProgressPct(8);
      setStageText("Mempersiapkan proyek Electron Portable...");

      const synthesized = await generateWebToExeArchive(
        {
          sourceMode,
          websiteUrl,
          htmlCode,
          websiteZipFile,
          targetSubfolder: sourceMode === "github" ? ghTargetSubfolder : undefined,
          entryFile,
          appName,
          appId,
          versionName,
          createRelease,
          iconFile,
          windowConfig,
          features,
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
      setStageText("Memicu Server Fii Windows untuk kompilasi Portable .EXE...");

      const triggerRes = await fetch("/api/builds/trigger", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...buildAuthHeaders(),
        },
        body: JSON.stringify({
          project_name: synthesized.ciProjectName,
          version_name: versionName.trim(),
          build_type: "release",
          input_file_path: inputFilePath,
          create_release: createRelease,
          source_type: `exe_web_${sourceMode}`,
        }),
      });
      const triggerData = await triggerRes.json();
      if (!triggerRes.ok) {
        throw new Error(triggerData.error || "Gagal memicu kompilasi Portable .EXE.");
      }

      setProgressPct(100);
      onBuildCreated(triggerData.build as BuildRecord);
    } catch (err) {
      const raw = err instanceof Error ? err.message : "Gagal mengonversi website ke .EXE.";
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
              ? `Sumber web siap dikemas ke Windows Portable .EXE (${zipAnalysis.frameworkHint}).`
              : zipAnalysis.error || "Arsip website belum memenuhi syarat kompilasi .EXE."
          }
          metadataItems={metaItems}
          checks={zipAnalysis.checks || []}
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
                  htmlFor="web2exe-entry-select"
                  className="block text-xs font-semibold text-[#111216]"
                >
                  Halaman Awal (Entry Point)
                </label>
                <ModernSelect
                  id="web2exe-entry-select"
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
                    {zipAnalysis.projectKind === "node-web" ? `/web_source/${p}` : `/app_www/${p}`}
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
          {/* Top Overview + 2x2 Metrics */}
          <section className="bento-card flex flex-col justify-between p-6 lg:col-span-8">
            <div>
              <p className="text-xs font-medium text-[#5a606e]">
                Electron Portable x64 · Auto-Build Node 22 + Vite/React · Sandbox &amp; Cookie Persistence
              </p>
              <h1 className="font-display mt-2 text-2xl font-bold tracking-tight text-[#111216] sm:text-3xl">
                Konversi Website menjadi Aplikasi Windows Portable .EXE
              </h1>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#5a606e]">
                Bungkus <strong>URL Website Live</strong>, <strong>Repository GitHub</strong>,{" "}
                <strong>Kode HTML</strong>, atau bundel <strong>FILE.ZIP</strong> menjadi file tunggal
                Windows <span className="font-mono-tabular">.exe</span> mandiri tanpa proses instalasi.
              </p>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-[#e2e4ea] pt-4 text-xs text-[#5a606e]">
              <span>
                Mode terpisah khusus <strong>Web ke .EXE</strong> · Riwayat &amp; log terisolasi dari Build File .EXE Langsung.
              </span>
              {onSwitchToDirectExe && (
                <button
                  type="button"
                  onClick={onSwitchToDirectExe}
                  className="font-semibold text-[#b91c1c] hover:underline whitespace-nowrap"
                >
                  Pindah ke Build File .EXE Langsung →
                </button>
              )}
            </div>
          </section>

          <section
            aria-label="Ringkasan metrik Web ke EXE"
            className="bento-card grid grid-cols-2 lg:col-span-4"
          >
            <div className="border-b border-r border-[#e2e4ea] p-5">
              <span className="text-xs font-medium text-[#5a606e]">Build Web ke .EXE</span>
              <p className="font-mono-tabular mt-2 text-2xl font-bold text-[#111216]">
                {webExeMetrics.total}
              </p>
            </div>
            <div className="border-b border-[#e2e4ea] p-5">
              <span className="text-xs font-medium text-[#5a606e]">Rasio Sukses</span>
              <p className="font-mono-tabular mt-2 text-2xl font-bold text-[#16a34a]">
                {webExeMetrics.successRate}%
              </p>
            </div>
            <div className="border-r border-[#e2e4ea] p-5">
              <span className="text-xs font-medium text-[#5a606e]">Antrean Aktif</span>
              <p className="font-mono-tabular mt-2 text-2xl font-bold text-[#d97706]">
                {webExeMetrics.activeCount}
              </p>
            </div>
            <div className="p-5">
              <span className="text-xs font-medium text-[#5a606e]">Rata-rata Durasi</span>
              <p className="font-mono-tabular mt-2 text-2xl font-bold text-[#111216]">
                {webExeMetrics.avgSec > 0 ? `${webExeMetrics.avgSec}d` : "—"}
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
                Pilih Sumber Proyek Web ke .EXE
              </h2>
              <span className="text-xs text-[#5a606e]">
                Dikemas menjadi satu berkas Portable .exe yang langsung berjalan di Windows x64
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
                Membungkus website aktif Anda menjadi aplikasi desktop Windows mandiri lengkap dengan
                Cookie Session persisten, kontrol unduhan, dan halaman pemulihan saat offline.
              </p>
            </div>

            <div className="mt-5 space-y-4">
              <div>
                <label htmlFor="web2exe-live-url" className="block text-xs font-semibold text-[#111216]">
                  Alamat URL Website
                </label>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  <input
                    id="web2exe-live-url"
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
                summary={urlValidation.summary.replace(/\.APK/g, ".EXE").replace(/Android/g, "Windows")}
                checks={urlValidation.checks}
              />

              <DualTargetPreviewCard
                embeddedMode="exe"
                sourceUrl={websiteUrl}
                appName={appName}
                packageOrAppId={appId}
                versionName={versionName}
                iconPreviewUrl={iconPreviewUrl}
                windowWidth={windowConfig.width}
                windowHeight={windowConfig.height}
                frameless={windowConfig.frameless}
                hideMenuBar={windowConfig.hideMenuBar}
              />

              <div className="rounded-2xl border border-[#e2e4ea] bg-[#f8f9fb] p-4 space-y-2.5">
                <p className="text-xs font-semibold text-[#111216]">
                  Keunggulan Aplikasi Desktop Electron Portable (.EXE):
                </p>
                <ul className="list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-[#5a606e]">
                  <li>Satu berkas <span className="font-mono-tabular">.exe</span> mandiri — tinggal klik dua kali di Windows 10/11 tanpa wizard instalasi.</li>
                  <li>Sesi login dan cookie tersimpan aman antar sesi di profil Windows lokal pengguna.</li>
                  <li>Web React/Vite offline disajikan lewat server HTTP loopback internal sehingga routing dan aset selalu lancar.</li>
                  <li>Jika koneksi internet terputus, jendela menampilkan halaman pemulihan dengan tombol muat ulang.</li>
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
                  Opsi 2: Ambil Proyek Web dari GitHub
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
                    onClick={() => void loadGitHubRepos()}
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
                          onClick={() => void handleSelectGitHubRepo(repo)}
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
                      <label htmlFor="web2exe-gh-branch" className="flex items-center gap-1.5 text-xs font-semibold text-[#111216]">
                        <GitBranch className="h-3.5 w-3.5 text-[#b91c1c]" />
                        <span>Branch ({ghSelectedRepo.name})</span>
                      </label>
                      <ModernSelect
                        id="web2exe-gh-branch"
                        ariaLabel="Branch GitHub"
                        mono
                        className="mt-1.5"
                        value={ghBranch}
                        options={ghBranches.map((br) => ({ value: br, label: br }))}
                        onChange={(nextBranch) => {
                          setGhBranch(nextBranch);
                          void loadGitHubFolders(
                            ghSelectedRepo.owner,
                            ghSelectedRepo.name,
                            nextBranch,
                            false
                          );
                        }}
                      />
                    </div>

                    <div className="sm:col-span-4">
                      <label htmlFor="web2exe-gh-folder" className="flex items-center gap-1.5 text-xs font-semibold text-[#111216]">
                        <FolderOpen className="h-3.5 w-3.5 text-[#b91c1c]" />
                        <span>Folder Target {ghLoadingFolders ? "(memindai...)" : ""}</span>
                      </label>
                      <ModernSelect
                        id="web2exe-gh-folder"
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
                          void fetchAndInspectRepoArchive(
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
                  <label htmlFor="web2exe-gh-public-folder" className="block text-[11px] font-semibold text-[#111216]">
                    Pilih Folder Proyek di Repository Publik
                  </label>
                  <ModernSelect
                    id="web2exe-gh-public-folder"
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
                    onClick={() => setPreviewViewport("desktop")}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                      previewViewport === "desktop"
                        ? "bg-white text-[#111216] shadow-xs"
                        : "text-[#5a606e]"
                    }`}
                  >
                    <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Desktop</span>
                  </button>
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
                    <span>Kompak</span>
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
                  <label htmlFor="web2exe-html-editor" className="sr-only">
                    Editor Kode HTML
                  </label>
                  <textarea
                    id="web2exe-html-editor"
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
                    className={`flex flex-col overflow-hidden rounded-2xl border border-[#cfd4de] bg-white shadow-md transition-all ${
                      previewViewport === "mobile" ? "h-[440px] w-full max-w-[360px]" : "h-[440px] w-full"
                    }`}
                  >
                    {!windowConfig.frameless && (
                      <div className="flex shrink-0 items-center justify-between border-b border-[#e2e4ea] bg-[#f4f5f7] px-3 py-1.5 text-[11px] font-semibold text-[#111216]">
                        <span className="truncate">{appName || "Aplikasi Desktop"} — .EXE</span>
                        <span className="font-mono-tabular text-[10px] text-[#5a606e]">
                          {windowConfig.width}×{windowConfig.height}
                        </span>
                      </div>
                    )}
                    <iframe
                      title="Pratinjau HTML Desktop"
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
                summary={htmlValidation.summary.replace(/\.APK/g, ".EXE").replace(/Android/g, "Windows")}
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
                  Mendukung HTML statis maupun proyek mentah Vite/React/Astro (dikompilasi otomatis sebelum dikemas ke Portable .EXE).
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
                htmlFor="web2exe-zip-input"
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
                  id="web2exe-zip-input"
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

      {/* Right Column: Windows Desktop App Configuration & Build Trigger */}
      <section className="bento-card p-6 lg:col-span-5">
        <h2 className="font-display text-lg font-bold text-[#111216]">
          Konfigurasi Aplikasi Windows (.EXE)
        </h2>
        <p className="mt-1 text-xs text-[#5a606e]">
          Identitas desktop, ikon Windows (.ico otomatis), ukuran jendela, dan fitur runtime Electron.
        </p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="web2exe-app-name" className="block text-xs font-semibold text-[#111216]">
              Nama Aplikasi Windows
            </label>
            <input
              id="web2exe-app-name"
              type="text"
              required
              minLength={2}
              maxLength={50}
              value={appName}
              onChange={(e) => handleAppNameChange(e.target.value)}
              placeholder="Misal: FiiDownloaders Desktop"
              className="mt-1.5 w-full rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] px-3.5 py-2.5 text-sm text-[#111216] focus:border-[#b91c1c] focus:bg-white focus:outline-none"
            />
            {appNameError && (
              <p className="mt-1 text-[11px] font-medium text-[#dc2626]">{appNameError}</p>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="web2exe-app-id" className="block text-xs font-semibold text-[#111216]">
                App ID (Reverse Domain Identifier)
              </label>
              <button
                type="button"
                onClick={() => {
                  setAppIdTouched(false);
                  setAppId(suggestPackageId(appName));
                }}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#b91c1c] hover:underline"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                <span>Saran Otomatis</span>
              </button>
            </div>
            <input
              id="web2exe-app-id"
              type="text"
              required
              value={appId}
              onChange={(e) => {
                setAppIdTouched(true);
                setAppId(e.target.value.toLowerCase());
              }}
              placeholder="id.web.fiitools.appdesktop"
              className="font-mono-tabular mt-1.5 w-full rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] px-3.5 py-2.5 text-xs text-[#111216] focus:border-[#b91c1c] focus:bg-white focus:outline-none"
            />
            {appIdError ? (
              <p className="mt-1 text-[11px] font-medium text-[#dc2626]">{appIdError}</p>
            ) : (
              <p className="mt-1 text-[11px] text-[#16a34a]">
                Format App ID valid untuk Electron Builder.
              </p>
            )}
          </div>

          <div className="grid grid-cols-12 gap-3">
            <div className="col-span-5">
              <label htmlFor="web2exe-version-name" className="block text-xs font-semibold text-[#111216]">
                Versi
              </label>
              <input
                id="web2exe-version-name"
                type="text"
                required
                value={versionName}
                onChange={(e) => setVersionName(e.target.value)}
                placeholder="1.0.0"
                className="font-mono-tabular mt-1.5 w-full rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] px-3 py-2 text-xs text-[#111216] focus:border-[#b91c1c] focus:bg-white focus:outline-none"
              />
            </div>
            <div className="col-span-7">
              <span className="block text-xs font-semibold text-[#111216]">Target Kemasan</span>
              <div className="mt-1.5 flex items-center gap-2 rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] px-3 py-2 text-xs font-semibold text-[#111216]">
                <Monitor className="h-3.5 w-3.5 shrink-0 text-[#b91c1c]" aria-hidden="true" />
                <span className="truncate">Electron Portable x64 (.exe)</span>
              </div>
            </div>
          </div>
          {versionNameError && (
            <p className="text-[11px] font-medium text-[#dc2626]">{versionNameError}</p>
          )}

          {/* Icon Upload */}
          <div className="rounded-2xl border border-[#e2e4ea] bg-[#f8f9fb] p-3.5">
            <div className="flex items-center gap-3.5">
              <div className="h-14 w-14 shrink-0 overflow-hidden rounded-2xl border border-[#e2e4ea] bg-white">
                {iconPreviewUrl ? (
                  <img
                    src={iconPreviewUrl}
                    alt="Pratinjau Ikon Desktop"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-[#8b92a1]">
                    <ImageIcon className="h-5 w-5" />
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-[#111216]">Ikon Aplikasi Windows (.ico)</p>
                <p className="mt-0.5 truncate text-[11px] text-[#5a606e]">
                  {iconFile ? iconFile.name : "Dikonversi otomatis ke multi-resolusi .ico (PNG/JPG/WebP/SVG)"}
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

          {/* Window Configuration */}
          <div className="space-y-3 border-t border-[#e2e4ea] pt-4">
            <div>
              <span className="block text-xs font-semibold text-[#111216]">Mode Jendela Awal</span>
              <div className="mt-1.5 grid grid-cols-3 rounded-xl bg-[#f4f5f7] p-1">
                {(
                  [
                    { id: "normal", label: "Normal" },
                    { id: "maximized", label: "Maksimalkan" },
                    { id: "fullscreen", label: "Layar Penuh" },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() =>
                      setWindowConfig((prev) => ({ ...prev, mode: m.id as ExeWindowMode }))
                    }
                    className={`rounded-lg py-1.5 text-xs font-semibold transition-colors ${
                      windowConfig.mode === m.id
                        ? "bg-white text-[#111216] shadow-xs"
                        : "text-[#5a606e] hover:text-[#111216]"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="web2exe-win-width" className="block text-xs font-semibold text-[#111216]">
                  Lebar Jendela (px)
                </label>
                <input
                  id="web2exe-win-width"
                  type="number"
                  min={480}
                  max={3840}
                  value={windowConfig.width}
                  onChange={(e) =>
                    setWindowConfig((prev) => ({
                      ...prev,
                      width: Math.max(480, Math.min(3840, Number(e.target.value) || 1280)),
                    }))
                  }
                  className="font-mono-tabular mt-1.5 w-full rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] px-3 py-2 text-xs text-[#111216] focus:border-[#b91c1c] focus:bg-white focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="web2exe-win-height" className="block text-xs font-semibold text-[#111216]">
                  Tinggi Jendela (px)
                </label>
                <input
                  id="web2exe-win-height"
                  type="number"
                  min={360}
                  max={2160}
                  value={windowConfig.height}
                  onChange={(e) =>
                    setWindowConfig((prev) => ({
                      ...prev,
                      height: Math.max(360, Math.min(2160, Number(e.target.value) || 800)),
                    }))
                  }
                  className="font-mono-tabular mt-1.5 w-full rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] px-3 py-2 text-xs text-[#111216] focus:border-[#b91c1c] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { key: "resizable", label: "Bisa Ubah Ukuran" },
                  { key: "hideMenuBar", label: "Sembunyikan Menu Bar" },
                  { key: "frameless", label: "Tanpa Bingkai (Frameless)" },
                  { key: "alwaysOnTop", label: "Selalu Di Atas (Topmost)" },
                ] as const
              ).map((item) => (
                <label
                  key={item.key}
                  className="flex cursor-pointer items-center gap-2 text-xs text-[#111216]"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(windowConfig[item.key])}
                    onChange={(e) =>
                      setWindowConfig((prev) => ({ ...prev, [item.key]: e.target.checked }))
                    }
                    className="h-3.5 w-3.5 rounded border-[#cfd4de] accent-[#b91c1c]"
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Runtime Features */}
          <div className="space-y-3 border-t border-[#e2e4ea] pt-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#111216]">Fitur Runtime Desktop</span>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#16a34a]">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Sandbox &amp; Context Isolation Aktif
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {(
                [
                  { key: "singleInstanceLock", label: "Cegah Duplikasi Jendela" },
                  { key: "persistCookies", label: "Simpan Cookie & Login" },
                  { key: "openExternalLinksExternally", label: "Buka Link Luar di Browser" },
                  { key: "allowDownloads", label: "Izinkan Unduhan File" },
                  { key: "hardwareAcceleration", label: "Akselerasi GPU Desktop" },
                  { key: "allowDevTools", label: "Aktifkan DevTools (F12)" },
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
              <label htmlFor="web2exe-ua-mode" className="block text-xs font-semibold text-[#111216]">
                Mode User-Agent Desktop
              </label>
              <ModernSelect
                id="web2exe-ua-mode"
                ariaLabel="Mode User-Agent Desktop"
                className="mt-1.5"
                value={features.userAgentMode}
                options={[
                  {
                    value: "desktop",
                    label: "Electron / Chromium Desktop (Default)",
                    description: "Optimal untuk layout desktop penuh & aplikasi web modern",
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
                  placeholder="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ..."
                  className="font-mono-tabular mt-2 w-full rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] px-3 py-2 text-xs text-[#111216] focus:border-[#b91c1c] focus:bg-white focus:outline-none"
                />
              )}
            </div>
          </div>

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
            <span>{submitting ? "Merakit & Mengirim ke Server Fii..." : "Buat Proyek & Build Portable .EXE"}</span>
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
            onInstallUsb={() => {}}
            onSyncBuild={onSyncBuild}
            onCancelBuild={onCancelBuild}
            onDeleteBuild={onDeleteBuild}
            onDownloadBuild={onDownloadBuild}
            busyBuildId={busyBuildId}
            colSpanClass="lg:col-span-12"
            title="Riwayat Build & Unduhan Windows (Web ke .EXE)"
            subtitle="Menampilkan khusus hasil konversi URL Website, GitHub Web, HTML & FILE.ZIP Web menjadi Portable .exe"
            emptyTitle="Belum ada riwayat konversi Web ke .EXE"
            emptyDescription="Pilih sumber URL Website Live, Repo GitHub Web, HTML, atau FILE.ZIP pada form di atas untuk membuat aplikasi Windows Portable .exe pertama Anda."
            emptyActionLabel="Mulai Konversi Web ke .EXE"
          />

          <LogInspectorBento
            build={selectedBuild}
            title="Inspeksi Log & Jejak Build (Web ke .EXE)"
            subtitle="Log perakitan Electron Portable, kompilasi Node 22 / Vite, dan packaging Windows x64"
            emptyMessage="Pilih baris build Web ke .EXE di atas untuk memeriksa detail proyek Electron, run ID, dan log packaging .exe."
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
