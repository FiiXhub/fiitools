import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  FileArchive,
  FolderGit2,
  FolderOpen,
  GitBranch,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  Search,
  Upload,
} from "lucide-react";
import type { BuildRecord, BuildType } from "../types/build";
import type { SaasUser } from "../types/saas";
import { formatUploadErrorMessage, uploadProjectArchive } from "../lib/zipOptimizer";
import {
  analyzeAndroidProjectZip,
  prepareAndroidZipForUpload,
  type AndroidProjectAnalysis,
} from "../lib/projectValidator";
import { PreBuildValidationCard } from "./PreBuildValidationCard";
import { ModernSelect } from "./ModernSelect";
import { ApkLoginGuideCard } from "./ApkLoginGuideCard";

const MAX_BYTES = 250 * 1024 * 1024;

type DirectSourceMode = "zip" | "github";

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
  hasIndexHtml?: boolean;
  hasPackageJson?: boolean;
  hasGradle?: boolean;
  hasManifest?: boolean;
}

interface BuildUploadBentoProps {
  onBuildCreated: (build: BuildRecord) => void;
  onSwitchToWebToApk?: () => void;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  saasUser?: SaasUser | null;
  authHeaders?: () => Record<string, string>;
  controlledSourceMode?: DirectSourceMode;
  colSpanClass?: string;
}

function parseGitHubRepoUrl(
  input: string
): { owner: string; repo: string; branch?: string; subfolder?: string } | null {
  const cleaned = input.trim().replace(/^https?:\/\/(www\.)?github\.com\//i, "").replace(/^github\.com\//i, "").replace(/\/+$/, "");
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

function sanitizeAutoProjectName(raw: string): string {
  const cleaned = raw
    .replace(/\.zip$/i, "")
    .replace(/[_]+/g, " ")
    .replace(/[^a-zA-Z0-9._\-\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 64);
  return cleaned.length >= 2 ? cleaned : "AndroidApp";
}

export const BuildUploadBento: React.FC<BuildUploadBentoProps> = ({
  onBuildCreated,
  onSwitchToWebToApk,
  inputRef,
  saasUser,
  authHeaders,
  controlledSourceMode,
  colSpanClass = "lg:col-span-5",
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [sourceMode, setSourceMode] = useState<DirectSourceMode>(controlledSourceMode || "zip");
  const [projectName, setProjectName] = useState("");
  const [versionName, setVersionName] = useState("1.0.0");
  const [buildType, setBuildType] = useState<BuildType>("debug");
  const [createRelease, setCreateRelease] = useState(false);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<AndroidProjectAnalysis | null>(null);
  const [dragActive, setDragActive] = useState(false);

  // GitHub direct import state
  const [ghSessionToken, setGhSessionToken] = useState<string | null>(null);
  const [ghUser, setGhUser] = useState<GitHubUser | null>(null);
  const [ghRepos, setGhRepos] = useState<GitHubRepo[]>([]);
  const [ghSearch, setGhSearch] = useState("");
  const [ghLoadingRepos, setGhLoadingRepos] = useState(false);
  const [ghSelectedRepo, setGhSelectedRepo] = useState<GitHubRepo | null>(null);
  const [ghBranches, setGhBranches] = useState<string[]>([]);
  const [ghBranch, setGhBranch] = useState("main");
  const [ghFolders, setGhFolders] = useState<GitHubFolderOption[]>([
    { path: "", hasGradle: false, hasManifest: false },
  ]);
  const [ghTargetSubfolder, setGhTargetSubfolder] = useState("");
  const [ghLoadingFolders, setGhLoadingFolders] = useState(false);
  const [ghPublicUrlInput, setGhPublicUrlInput] = useState("");
  const [ghPublicBranch, setGhPublicBranch] = useState("main");
  const [ghPublicFolders, setGhPublicFolders] = useState<GitHubFolderOption[]>([]);
  const [ghPublicUrlError, setGhPublicUrlError] = useState<string | null>(null);
  const [ghFetchingArchive, setGhFetchingArchive] = useState(false);
  const [ghOAuthNotice, setGhOAuthNotice] = useState<{
    configured: boolean;
    callbackUrl: string;
  } | null>(null);

  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStage, setUploadStage] = useState("Mengunggah arsip ke Signed URL");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const maxZipMb = saasUser?.isOwner ? 250 : saasUser?.maxZipMb || 250;

  const combinedAuthHeaders = useCallback((): Record<string, string> => {
    const base = authHeaders ? authHeaders() : {};
    if (ghSessionToken) {
      return { ...base, Authorization: `Bearer ${ghSessionToken}` };
    }
    return base;
  }, [authHeaders, ghSessionToken]);

  const runValidation = useCallback(
    async (file: File, nextBuildType: BuildType, subfolder?: string) => {
      setAnalyzing(true);
      try {
        const result = await analyzeAndroidProjectZip(file, {
          buildType: nextBuildType,
          maxZipMb,
          targetSubfolder: subfolder,
        });
        setAnalysis(result);
      } finally {
        setAnalyzing(false);
      }
    },
    [maxZipMb]
  );

  useEffect(() => {
    if (controlledSourceMode && controlledSourceMode !== sourceMode) {
      setSourceMode(controlledSourceMode);
      setErrorMsg(null);
      setGhPublicUrlError(null);
    }
  }, [controlledSourceMode, sourceMode]);

  // Re-validate automatically when Varian Gradle (debug/release) changes
  useEffect(() => {
    if (!selectedFile) return;
    void runValidation(
      selectedFile,
      buildType,
      sourceMode === "github" ? ghTargetSubfolder : undefined
    );
  }, [buildType, ghTargetSubfolder, runValidation, selectedFile, sourceMode]);

  const loadGitHubRepos = useCallback(
    async (tokenOverride?: string | null) => {
      setGhLoadingRepos(true);
      try {
        const base = authHeaders ? authHeaders() : {};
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
    [authHeaders, ghSessionToken]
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
    setGhFolders([{ path: "" }]);
    setGhTargetSubfolder("");

    if (!nextUserId) return;

    const hdrs = authHeaders ? authHeaders() : {};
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
  }, [authHeaders, loadGitHubRepos, saasUser?.id]);

  useEffect(() => {
    const processMsg = (payload: unknown) => {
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

    const handleWindowMsg = (event: MessageEvent) => {
      const origin = event.origin || "";
      const allowed =
        origin.endsWith(".run.app") ||
        origin.includes("localhost") ||
        origin.includes("fiitools.web.id") ||
        origin === window.location.origin;
      if (!allowed) return;
      processMsg(event.data);
    };

    window.addEventListener("message", handleWindowMsg);
    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        bc = new BroadcastChannel("fiitools_oauth");
        bc.onmessage = (ev) => processMsg(ev.data);
      }
    } catch {
      // Optional
    }

    return () => {
      window.removeEventListener("message", handleWindowMsg);
      try {
        bc?.close();
      } catch {
        // Ignore
      }
    };
  }, [loadGitHubRepos]);

  const handleConnectGitHub = async () => {
    setErrorMsg(null);
    setGhPublicUrlError(null);
    try {
      const hdrs = authHeaders ? authHeaders() : {};
      const res = await fetch("/api/auth/github/url?intent=connect_github", {
        headers: hdrs,
      });
      const data = (await res.json()) as {
        configured?: boolean;
        url?: string | null;
        callbackUrl?: string;
      };
      if (!data.configured || !data.url) {
        setErrorMsg(
          "GitHub OAuth belum terkonfigurasi untuk akun repositori privat. Anda tetap dapat memasukkan URL repository publik di kolom bawah."
        );
        return;
      }
      const win = window.open(data.url, "fiitools_github_oauth", "width=640,height=740");
      if (!win) {
        setErrorMsg("Popup browser diblokir. Izinkan popup untuk menghubungkan GitHub.");
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal memulai otorisasi GitHub.");
    }
  };

  const handleDisconnectGitHub = async () => {
    await fetch("/api/github/logout", { method: "POST" }).catch(() => {});
    setGhSessionToken(null);
    setGhUser(null);
    setGhRepos([]);
    setGhSelectedRepo(null);
    setGhBranches([]);
    setGhFolders([{ path: "" }]);
    setGhTargetSubfolder("");
  };

  const loadGitHubFolders = useCallback(
    async (owner: string, repo: string, branch: string, isPublic = false) => {
      setGhLoadingFolders(true);
      try {
        const res = await fetch(
          `/api/github/folders?owner=${encodeURIComponent(owner)}&repo=${encodeURIComponent(
            repo
          )}&branch=${encodeURIComponent(branch)}`,
          { headers: combinedAuthHeaders() }
        );
        const data = await res.json();
        if (res.ok && Array.isArray(data.folders)) {
          const list = data.folders as GitHubFolderOption[];
          if (isPublic) {
            setGhPublicFolders(list);
          } else {
            setGhFolders(list.length > 0 ? list : [{ path: "" }]);
          }
          // Auto-select first folder containing Gradle if root doesn't have Gradle
          const rootMeta = list.find((f) => f.path === "");
          const gradleSub = list.find((f) => f.path !== "" && f.hasGradle);
          if (rootMeta && !rootMeta.hasGradle && gradleSub) {
            setGhTargetSubfolder(gradleSub.path);
          } else {
            setGhTargetSubfolder("");
          }
        }
      } catch {
        // Fallback silently to root
      } finally {
        setGhLoadingFolders(false);
      }
    },
    [combinedAuthHeaders]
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
        `/api/github/branches?owner=${encodeURIComponent(repo.owner)}&repo=${encodeURIComponent(
          repo.name
        )}`,
        { headers: combinedAuthHeaders() }
      );
      const data = await res.json();
      if (res.ok && Array.isArray(data.branches) && data.branches.length > 0) {
        setGhBranches(data.branches as string[]);
      }
    } catch {
      // Fallback
    }

    void loadGitHubFolders(repo.owner, repo.name, defaultBranch, false);
  };

  const fetchAndValidateGitHubRepo = async (
    owner: string,
    repo: string,
    branch: string,
    subfolderOverride?: string,
    isPublic = false
  ) => {
    setErrorMsg(null);
    setGhFetchingArchive(true);
    setAnalysis(null);
    const activeFolder =
      subfolderOverride !== undefined ? subfolderOverride : ghTargetSubfolder;

    try {
      if (isPublic && ghPublicFolders.length === 0) {
        await loadGitHubFolders(owner, repo, branch, true);
      }

      const res = await fetch("/api/github/fetch-zip", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...combinedAuthHeaders(),
        },
        body: JSON.stringify({ owner, repo, branch, subfolder: activeFolder }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `Gagal mengambil repository (${res.status}).`);
      }

      const blob = await res.blob();
      const file = new File([blob], `${repo}-${branch}.zip`, {
        type: "application/zip",
        lastModified: Date.now(),
      });
      setSelectedFile(file);

      if (!projectName.trim()) {
        const hintName = activeFolder
          ? activeFolder.split("/").pop() || repo
          : repo;
        setProjectName(sanitizeAutoProjectName(hintName));
      }

      await runValidation(file, buildType, activeFolder);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal memuat arsip GitHub.");
    } finally {
      setGhFetchingArchive(false);
    }
  };

  const validateAndPickFile = (file: File | null) => {
    setErrorMsg(null);
    setAnalysis(null);
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".zip")) {
      setErrorMsg("Format ditolak. Hanya arsip proyek .zip yang diperbolehkan.");
      return;
    }
    if (file.size <= 0 || file.size > MAX_BYTES) {
      setErrorMsg("Ukuran arsip harus lebih dari 0 byte dan maksimal 250 MB.");
      return;
    }
    setSelectedFile(file);
    if (!projectName.trim()) {
      setProjectName(sanitizeAutoProjectName(file.name));
    }
    void runValidation(file, buildType);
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!selectedFile) {
      setErrorMsg(
        sourceMode === "github"
          ? "Ambil dan validasi repository GitHub terlebih dahulu sebelum menjalankan build."
          : "Pilih file arsip .zip proyek Android terlebih dahulu."
      );
      return;
    }

    if (analyzing) {
      setErrorMsg("Validasi proyek masih berlangsung. Mohon tunggu beberapa detik.");
      return;
    }

    if (analysis && !analysis.canBuild) {
      setErrorMsg(
        "Build dihentikan karena validasi pra-build menemukan error/kekurangan pada arsip proyek. Perbaiki sesuai 'Solusi Perbaikan' di bawah terlebih dahulu."
      );
      return;
    }

    try {
      setSubmitting(true);
      setUploadProgress(0);
      setUploadStage("Menyiapkan struktur arsip proyek Android...");

      const preparedFile = await prepareAndroidZipForUpload(
        selectedFile,
        analysis,
        sourceMode === "github" ? ghTargetSubfolder : undefined
      );

      const buildHeaders = authHeaders ? authHeaders() : combinedAuthHeaders();
      const inputFilePath = await uploadProjectArchive(
        preparedFile,
        setUploadProgress,
        setUploadStage,
        () => buildHeaders
      );

      setUploadStage("Memicu Server Fii JDK 21...");

      const triggerRes = await fetch("/api/builds/trigger", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...buildHeaders,
        },
        body: JSON.stringify({
          project_name: projectName.trim(),
          version_name: versionName.trim(),
          build_type: buildType,
          input_file_path: inputFilePath,
          create_release: createRelease,
          source_type: "gradle_zip",
        }),
      });
      const triggerData = await triggerRes.json();
      if (!triggerRes.ok) {
        throw new Error(triggerData.error || "Gagal memicu pipeline build.");
      }

      onBuildCreated(triggerData.build as BuildRecord);
      setProjectName("");
      setSelectedFile(null);
      setAnalysis(null);
      setUploadProgress(0);
      if (fileInputRef.current) fileInputRef.current.value = "";
    } catch (err) {
      const raw = err instanceof Error ? err.message : "Terjadi kegagalan saat memproses build.";
      setErrorMsg(formatUploadErrorMessage(raw));
    } finally {
      setSubmitting(false);
    }
  };

  const metadataSummary = useMemo(() => {
    if (!analysis) return [];
    const items: string[] = [
      `${analysis.totalFiles} berkas`,
      `${(analysis.estimatedSizeBytes / (1024 * 1024)).toFixed(2)} MB`,
      `Root: ${analysis.activeRootLabel}`,
    ];
    if (analysis.applicationId) items.push(analysis.applicationId);
    if (analysis.gradleVersion) items.push(`Gradle ${analysis.gradleVersion}`);
    return items;
  }, [analysis]);

  const canSubmit =
    !submitting &&
    !analyzing &&
    Boolean(selectedFile) &&
    Boolean(projectName.trim().length >= 2) &&
    Boolean(analysis?.canBuild);

  return (
    <section
      id="upload-bento"
      aria-labelledby="upload-bento-heading"
      className={`bento-card p-6 ${colSpanClass}`}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="upload-bento-heading" className="font-display text-lg font-bold text-[#111216]">
            Build File .APK Langsung
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-[#5a606e]">
            Unggah arsip <span className="font-mono-tabular">.zip</span> proyek Android Gradle atau ambil langsung dari
            repository GitHub Anda dengan validasi pra-build otomatis.
          </p>
        </div>
      </div>

      {!controlledSourceMode && (
        <div className="mt-4 grid grid-cols-2 rounded-xl bg-[#f4f5f7] p-1">
          <button
            type="button"
            onClick={() => {
              setSourceMode("zip");
              setErrorMsg(null);
              setGhPublicUrlError(null);
            }}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
              sourceMode === "zip"
                ? "bg-white text-[#111216] shadow-xs"
                : "text-[#5a606e] hover:text-[#111216]"
            }`}
          >
            <FileArchive className="h-3.5 w-3.5 text-[#b91c1c]" aria-hidden="true" />
            <span>1. Upload File .ZIP</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSourceMode("github");
              setErrorMsg(null);
              setGhPublicUrlError(null);
            }}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
              sourceMode === "github"
                ? "bg-white text-[#111216] shadow-xs"
                : "text-[#5a606e] hover:text-[#111216]"
            }`}
          >
            <FolderGit2 className="h-3.5 w-3.5 text-[#b91c1c]" aria-hidden="true" />
            <span>2. Repo GitHub</span>
          </button>
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
        <div>
          <label htmlFor="project-name-input" className="block text-xs font-semibold text-[#111216]">
            Nama Proyek
          </label>
          <input
            id="project-name-input"
            ref={inputRef}
            type="text"
            required
            minLength={2}
            maxLength={64}
            value={projectName}
            onChange={(e) => setProjectName(e.target.value)}
            placeholder="Misal: FiiTools Companion"
            className="mt-1.5 w-full rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] px-3.5 py-2.5 text-sm text-[#111216] placeholder:text-[#8b92a1] focus:border-[#b91c1c] focus:bg-white focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="version-input" className="block text-xs font-semibold text-[#111216]">
              Version Name
            </label>
            <input
              id="version-input"
              type="text"
              required
              maxLength={32}
              value={versionName}
              onChange={(e) => setVersionName(e.target.value)}
              placeholder="1.0.0"
              className="font-mono-tabular mt-1.5 w-full rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] px-3.5 py-2.5 text-sm text-[#111216] focus:border-[#b91c1c] focus:bg-white focus:outline-none"
            />
          </div>

          <div>
            <span className="block text-xs font-semibold text-[#111216]">Varian Gradle</span>
            <div className="mt-1.5 grid grid-cols-2 rounded-xl bg-[#f4f5f7] p-1">
              {(["debug", "release"] as const).map((variant) => {
                const active = buildType === variant;
                return (
                  <button
                    key={variant}
                    type="button"
                    onClick={() => setBuildType(variant)}
                    className={`rounded-lg py-2 text-xs font-semibold capitalize whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-[#b91c1c] ${
                      active
                        ? "bg-white text-[#111216] shadow-xs"
                        : "text-[#5a606e] hover:text-[#111216]"
                    }`}
                  >
                    {variant}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {sourceMode === "zip" ? (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              validateAndPickFile(e.dataTransfer.files?.[0] || null);
            }}
          >
            <label
              htmlFor="archive-upload-input"
              className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-4 py-6 text-center transition-colors ${
                dragActive
                  ? "border-[#b91c1c] bg-red-50/40"
                  : "border-[#cfd4de] bg-[#f8f9fb] hover:border-[#b91c1c]"
              }`}
            >
              <FileArchive className="h-6 w-6 text-[#b91c1c]" aria-hidden="true" />
              <span className="mt-2.5 text-sm font-semibold text-[#111216]">
                {selectedFile ? selectedFile.name : "Tarik & lepas atau pilih arsip .zip"}
              </span>
              <span className="font-mono-tabular mt-1 text-xs text-[#5a606e]">
                {selectedFile
                  ? `${(selectedFile.size / (1024 * 1024)).toFixed(2)} MB · Validasi otomatis aktif`
                  : "Berisi proyek Android (gradlew / build.gradle / AndroidManifest.xml)"}
              </span>
              <input
                id="archive-upload-input"
                ref={fileInputRef}
                type="file"
                accept=".zip,application/zip"
                className="sr-only"
                onChange={(e) => validateAndPickFile(e.target.files?.[0] || null)}
              />
            </label>
          </div>
        ) : (
          <div className="space-y-3 rounded-2xl border border-[#e2e4ea] bg-[#f8f9fb] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#111216]">
                {ghUser ? `Terhubung: @${ghUser.login}` : "Hubungkan Akun GitHub (Repo Publik & Privat)"}
              </span>
              {ghUser ? (
                <button
                  type="button"
                  onClick={handleDisconnectGitHub}
                  className="bento-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold"
                >
                  <LogOut className="h-3 w-3" aria-hidden="true" />
                  <span>Putus</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleConnectGitHub}
                  className="bento-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold whitespace-nowrap"
                >
                  <FolderGit2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Hubungkan GitHub</span>
                </button>
              )}
            </div>

            {ghOAuthNotice && !ghOAuthNotice.configured && !ghUser && (
              <p className="text-[11px] leading-relaxed text-[#5a606e]">
                OAuth GitHub opsional untuk repositori privat. Untuk repositori publik, langsung masukkan URL repo di bawah.
              </p>
            )}

            {ghUser && (
              <div className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#5a606e]" />
                    <input
                      type="text"
                      value={ghSearch}
                      onChange={(e) => setGhSearch(e.target.value)}
                      placeholder="Cari repo Android Anda..."
                      className="w-full rounded-xl border border-[#e2e4ea] bg-white py-1.5 pl-8 pr-3 text-xs text-[#111216] focus:border-[#b91c1c] focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadGitHubRepos()}
                    disabled={ghLoadingRepos}
                    aria-label="Muat ulang repository GitHub"
                    className="bento-btn-secondary p-1.5"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${ghLoadingRepos ? "animate-spin" : ""}`} />
                  </button>
                </div>

                <div className="max-h-44 divide-y divide-[#e2e4ea] overflow-auto rounded-xl border border-[#e2e4ea] bg-white">
                  {ghLoadingRepos ? (
                    <div className="p-4 text-center text-xs text-[#5a606e]">
                      Memuat daftar repository...
                    </div>
                  ) : filteredRepos.length === 0 ? (
                    <div className="p-4 text-center text-xs text-[#5a606e]">
                      Tidak ada repository yang cocok.
                    </div>
                  ) : (
                    filteredRepos.map((repo) => {
                      const active = ghSelectedRepo?.id === repo.id;
                      return (
                        <button
                          key={repo.id}
                          type="button"
                          onClick={() => void handleSelectGitHubRepo(repo)}
                          className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors ${
                            active ? "bg-red-50/70" : "hover:bg-[#f8f9fb]"
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate font-semibold text-[#111216]">
                                {repo.full_name}
                              </span>
                              {repo.private && (
                                <Lock className="h-3 w-3 shrink-0 text-[#5a606e]" aria-hidden="true" />
                              )}
                            </div>
                          </div>
                          <span className="font-mono-tabular shrink-0 text-[10px] text-[#5a606e]">
                            {repo.language || "Android"}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>

                {ghSelectedRepo && (
                  <div className="space-y-2.5 rounded-xl border border-[#e2e4ea] bg-white p-3">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="direct-gh-branch"
                          className="flex items-center gap-1 text-[11px] font-semibold text-[#111216]"
                        >
                          <GitBranch className="h-3 w-3 text-[#b91c1c]" />
                          <span>Branch</span>
                        </label>
                        <ModernSelect
                          id="direct-gh-branch"
                          ariaLabel="Branch GitHub"
                          mono
                          size="sm"
                          className="mt-1"
                          value={ghBranch}
                          options={ghBranches.map((br) => ({ value: br, label: br }))}
                          onChange={(nextBr) => {
                            setGhBranch(nextBr);
                            void loadGitHubFolders(
                              ghSelectedRepo.owner,
                              ghSelectedRepo.name,
                              nextBr,
                              false
                            );
                          }}
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="direct-gh-folder"
                          className="flex items-center gap-1 text-[11px] font-semibold text-[#111216]"
                        >
                          <FolderOpen className="h-3 w-3 text-[#b91c1c]" />
                          <span>Folder Android {ghLoadingFolders ? "(memindai...)" : ""}</span>
                        </label>
                        <ModernSelect
                          id="direct-gh-folder"
                          ariaLabel="Folder Android"
                          mono
                          size="sm"
                          className="mt-1"
                          value={ghTargetSubfolder}
                          options={ghFolders.map((folder) => {
                            const hints = [
                              folder.hasGradle ? "Gradle" : "",
                              folder.hasManifest ? "Manifest" : "",
                              folder.hasPackageJson ? "package.json" : "",
                            ]
                              .filter(Boolean)
                              .join(" · ");
                            const label = folder.path === "" ? "/ (Root Repo)" : `/${folder.path}`;
                            return {
                              value: folder.path,
                              label,
                              hint: hints || undefined,
                            };
                          })}
                          onChange={setGhTargetSubfolder}
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={ghFetchingArchive}
                      onClick={() =>
                        void fetchAndValidateGitHubRepo(
                          ghSelectedRepo.owner,
                          ghSelectedRepo.name,
                          ghBranch,
                          ghTargetSubfolder,
                          false
                        )
                      }
                      className="bento-btn-secondary inline-flex w-full items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold"
                    >
                      {ghFetchingArchive ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#b91c1c]" />
                      ) : (
                        <FolderGit2 className="h-3.5 w-3.5 text-[#b91c1c]" />
                      )}
                      <span>
                        {ghFetchingArchive
                          ? "Mengunduh & Memvalidasi Repo..."
                          : "Ambil & Validasi Repository"}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Direct Public GitHub URL input */}
            <div className="space-y-2 border-t border-[#e2e4ea] pt-2.5">
              <p className="text-[11px] font-semibold text-[#111216]">
                Atau URL Repository GitHub Publik
              </p>
              <div className="flex flex-wrap gap-1.5">
                <input
                  type="text"
                  value={ghPublicUrlInput}
                  onChange={(e) => {
                    setGhPublicUrlInput(e.target.value);
                    if (ghPublicUrlError) setGhPublicUrlError(null);
                  }}
                  placeholder="https://github.com/user/repo-android"
                  className="font-mono-tabular min-w-[160px] flex-1 rounded-xl border border-[#e2e4ea] bg-white px-2.5 py-1.5 text-xs text-[#111216] focus:border-[#b91c1c] focus:outline-none"
                />
                <input
                  type="text"
                  value={ghPublicBranch}
                  onChange={(e) => setGhPublicBranch(e.target.value)}
                  placeholder="main"
                  aria-label="Branch GitHub"
                  className="font-mono-tabular w-20 rounded-xl border border-[#e2e4ea] bg-white px-2.5 py-1.5 text-xs text-[#111216] focus:border-[#b91c1c] focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={ghLoadingFolders}
                  onClick={() => {
                    const parsed = parseGitHubRepoUrl(ghPublicUrlInput);
                    if (!parsed) {
                      setGhPublicUrlError("URL repository tidak valid. Contoh: https://github.com/user/repo");
                      return;
                    }
                    setGhPublicUrlError(null);
                    setErrorMsg(null);
                    const targetBr = parsed.branch || ghPublicBranch.trim() || "main";
                    if (parsed.branch) setGhPublicBranch(parsed.branch);
                    if (parsed.subfolder) setGhTargetSubfolder(parsed.subfolder);
                    void loadGitHubFolders(parsed.owner, parsed.repo, targetBr, true);
                  }}
                  className="bento-btn-secondary inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold"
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
                      setGhPublicUrlError("URL repository tidak valid. Contoh: https://github.com/user/repo");
                      return;
                    }
                    setGhPublicUrlError(null);
                    const targetBr = parsed.branch || ghPublicBranch.trim() || "main";
                    const targetFolder = parsed.subfolder ?? ghTargetSubfolder;
                    if (parsed.branch) setGhPublicBranch(parsed.branch);
                    if (parsed.subfolder) setGhTargetSubfolder(parsed.subfolder);
                    void fetchAndValidateGitHubRepo(
                      parsed.owner,
                      parsed.repo,
                      targetBr,
                      targetFolder,
                      true
                    );
                  }}
                  className="bento-btn-secondary inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold"
                >
                  {ghFetchingArchive ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#b91c1c]" />
                  ) : (
                    <FolderGit2 className="h-3.5 w-3.5 text-[#b91c1c]" />
                  )}
                  <span>Ambil &amp; Validasi</span>
                </button>
              </div>

              {ghPublicUrlError && (
                <p role="alert" className="text-[11px] font-medium text-[#dc2626]">
                  {ghPublicUrlError}
                </p>
              )}

              {ghPublicFolders.length > 0 && (
                <div>
                  <label
                    htmlFor="direct-gh-pub-folder"
                    className="block text-[11px] font-semibold text-[#111216]"
                  >
                    Subfolder Android di Repo Publik
                  </label>
                  <ModernSelect
                    id="direct-gh-pub-folder"
                    ariaLabel="Subfolder Android di Repo Publik"
                    mono
                    size="sm"
                    className="mt-1"
                    triggerClassName="bg-white"
                    value={ghTargetSubfolder}
                    options={ghPublicFolders.map((folder) => {
                      const hints = [
                        folder.hasGradle ? "Gradle" : "",
                        folder.hasManifest ? "Manifest" : "",
                        folder.hasPackageJson ? "package.json" : "",
                      ]
                        .filter(Boolean)
                        .join(" · ");
                      const label = folder.path === "" ? "/ (Root Repo)" : `/${folder.path}`;
                      return {
                        value: folder.path,
                        label,
                        hint: hints || undefined,
                      };
                    })}
                    onChange={setGhTargetSubfolder}
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {/* Pre-Build Validation Card */}
        {(analyzing || analysis) && (
          <PreBuildValidationCard
            loading={analyzing}
            loadingLabel="Memvalidasi struktur proyek Android (Gradle, Wrapper, Manifest, Signing)..."
            canBuild={Boolean(analysis?.canBuild)}
            status={analysis?.status || "blocked"}
            summary={analysis?.summary || ""}
            metadataItems={metadataSummary}
            checks={analysis?.checks || []}
            redirectLabel={
              analysis?.suggestedRedirectMode === "web2apk" && onSwitchToWebToApk
                ? "Pindahkan ke Menu Web ke .APK"
                : undefined
            }
            onRedirectAction={
              analysis?.suggestedRedirectMode === "web2apk" && onSwitchToWebToApk
                ? onSwitchToWebToApk
                : undefined
            }
          />
        )}

        <ApkLoginGuideCard packageId={analysis?.applicationId || undefined} />

        <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[#5a606e]">
          <input
            type="checkbox"
            checked={createRelease}
            onChange={(e) => setCreateRelease(e.target.checked)}
            className="h-4 w-4 rounded border-[#cfd4de] accent-[#b91c1c]"
          />
          <span>Simpan salinan arsip rilis permanen setelah build sukses</span>
        </label>

        {submitting && (
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#5a606e]">
              <span className="truncate">{uploadStage}</span>
              <span className="font-mono-tabular shrink-0 text-[#111216]">{uploadProgress}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-[#e2e4ea]">
              <div
                className="h-full bg-[#b91c1c] transition-all duration-150"
                style={{ width: `${uploadProgress}%` }}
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
          {submitting || analyzing ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Upload className="h-4 w-4" aria-hidden="true" />
          )}
          <span>
            {submitting
              ? "Mengunggah & Memicu Server Fii..."
              : analyzing
              ? "Memvalidasi Proyek..."
              : analysis && !analysis.canBuild
              ? "Perbaiki Error Validasi Sebelum Build"
              : "Mulai Build File .APK"}
          </span>
        </button>
      </form>
    </section>
  );
};
