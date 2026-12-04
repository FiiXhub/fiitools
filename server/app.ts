import { Readable } from "node:stream";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import express from "express";
import type { Request, Response } from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import AdmZip from "adm-zip";
import { createClient } from "@supabase/supabase-js";
import { registerGitHubRoutes } from "./githubOAuth.ts";
import { registerAuthRoutes } from "./authRoutes.ts";
import { registerPreviewRoutes } from "./previewRoutes.ts";
import { registerSaasRoutes } from "./saasRoutes.ts";
import {
  OWNER_ADMIN_EMAIL,
  broadcastSaasEvent,
  createRateLimiter,
  getClientIp,
  getSaasCryptoKey,
  hashIpForAudit,
  resolveSaasSession,
  securityHeadersMiddleware,
} from "./security.ts";
import {
  chargeQuotaForSuccessfulBuild,
  checkBuildQuotaEligibility,
  getPlanById,
  getUserById,
  markBuildQuotaPending,
  reconcilePendingSuccessfulBuildsQuota,
  recordAuditLog,
} from "./saasStore.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");

const MAX_ZIP_BYTES = 250 * 1024 * 1024;
const PROJECT_NAME_REGEX = /^[a-zA-Z0-9._\-\s]{2,64}$/;
const VERSION_NAME_REGEX = /^[a-zA-Z0-9._\-]{1,32}$/;
const SAFE_UPLOAD_PATH_REGEX = /^uploads\/(?:[a-f0-9-]{36}\/)?[a-zA-Z0-9._-]+$/;

const LOCAL_DATA_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), "fiitools-data")
  : path.resolve(ROOT_DIR, ".data");
const LOCAL_UPLOADS_DIR = path.resolve(LOCAL_DATA_DIR, "build-inputs");
const LOCAL_BUILDS_FILE = path.resolve(LOCAL_DATA_DIR, "builds.json");

const LOCAL_UPLOAD_SIGNING_KEY =
  process.env.BUILD_WEBHOOK_SECRET || crypto.randomBytes(32).toString("hex");

export type BuildStatus = "queued" | "building" | "success" | "failed";
export type BuildType = "debug" | "release";

export interface BuildRecord {
  id: string;
  user_id?: string | null;
  user_email?: string | null;
  source_type?: string;
  project_name: string;
  version_name: string;
  build_type: BuildType;
  input_file_path: string;
  output_apk_url: string | null;
  github_run_id: number | null;
  status: BuildStatus;
  error_log: string | null;
  created_at: string;
  updated_at: string;
}

function ensureLocalDirs() {
  try {
    fs.mkdirSync(LOCAL_UPLOADS_DIR, { recursive: true });
    if (!fs.existsSync(LOCAL_BUILDS_FILE)) {
      fs.writeFileSync(LOCAL_BUILDS_FILE, "[]", "utf8");
    }
  } catch {
    // Read-only filesystem fallback
  }
}

function readLocalBuilds(): BuildRecord[] {
  try {
    if (!fs.existsSync(LOCAL_BUILDS_FILE)) return [];
    const raw = fs.readFileSync(LOCAL_BUILDS_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as BuildRecord[]) : [];
  } catch {
    return [];
  }
}

function writeLocalBuilds(records: BuildRecord[]) {
  try {
    ensureLocalDirs();
    fs.writeFileSync(LOCAL_BUILDS_FILE, JSON.stringify(records, null, 2), "utf8");
  } catch {
    // Read-only filesystem fallback
  }
}

function getSupabaseEnv() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  return {
    url,
    serviceKey,
    anonKey,
    hasServerSupabase: Boolean(url && serviceKey),
    hasRealtimeSupabase: Boolean(url && anonKey),
  };
}

function getGithubEnv() {
  const token = process.env.GITHUB_TOKEN || "";
  const owner = process.env.GITHUB_OWNER || "";
  const repo = process.env.GITHUB_REPO || "";
  const workflow =
    (process.env.GITHUB_WORKFLOW_FILE || "build-apk.yml")
      .trim()
      .replace(/^\.?\/?\.github\/workflows\//i, "") || "build-apk.yml";
  const rawExeWorkflow = (process.env.GITHUB_EXE_WORKFLOW_FILE || "build-exe.yml")
    .trim()
    .replace(/^\.?\/?\.github\/workflows\//i, "");
  const exeWorkflow =
    !rawExeWorkflow ||
    rawExeWorkflow.toLowerCase() === workflow.toLowerCase() ||
    rawExeWorkflow.toLowerCase() === "build-apk.yml"
      ? "build-exe.yml"
      : rawExeWorkflow;
  const ref = process.env.GITHUB_REF || "main";
  return {
    token,
    owner,
    repo,
    workflow,
    exeWorkflow,
    ref,
    configured: Boolean(token && owner && repo),
  };
}

function getServiceSupabase() {
  const { url, serviceKey, hasServerSupabase } = getSupabaseEnv();
  if (!hasServerSupabase) return null;
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function signLocalUploadToken(objectPath: string, expiresAtMs: number): string {
  const payload = `${objectPath}:${expiresAtMs}`;
  const sig = crypto
    .createHmac("sha256", LOCAL_UPLOAD_SIGNING_KEY)
    .update(payload)
    .digest("hex");
  return `${expiresAtMs}.${sig}`;
}

function verifyLocalUploadToken(objectPath: string, token: string): boolean {
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const expiresAtMs = Number(parts[0]);
  if (!Number.isFinite(expiresAtMs) || Date.now() > expiresAtMs) return false;

  const expected = signLocalUploadToken(objectPath, expiresAtMs);
  const a = Buffer.from(token, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function safeCompareSecret(received: string, expected: string): boolean {
  const a = Buffer.from(received, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function signBuildDownloadToken(buildId: string, userId: string, expiresAtMs: number): string {
  const payload = `${buildId}:${userId}:${expiresAtMs}`;
  const sig = crypto
    .createHmac("sha256", getSaasCryptoKey())
    .update(`dl:${payload}`)
    .digest("base64url");
  return `${userId}.${expiresAtMs}.${sig}`;
}

function verifyBuildDownloadToken(
  buildId: string,
  token: string
): { valid: boolean; userId?: string } {
  const parts = token.split(".");
  if (parts.length !== 3) return { valid: false };
  const [userId, expStr, sig] = parts;
  const exp = Number(expStr);
  if (!userId || !sig || !Number.isFinite(exp) || Date.now() > exp) {
    return { valid: false };
  }
  const expected = signBuildDownloadToken(buildId, userId, exp);
  if (!safeCompareSecret(token, expected)) {
    return { valid: false };
  }
  return { valid: true, userId };
}

function maybeParseAllowedGithubReleaseAssetUrl(
  rawUrl: string,
  gh: { owner: string; repo: string }
): { tag: string; assetName: string } | null {
  if (!gh.owner || !gh.repo) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" || parsed.hostname.toLowerCase() !== "github.com") {
      return null;
    }
    const prefix = `/${gh.owner}/${gh.repo}/releases/download/`;
    if (!parsed.pathname.toLowerCase().startsWith(prefix.toLowerCase())) {
      return null;
    }
    const rest = parsed.pathname.slice(prefix.length);
    const segments = rest.split("/").filter(Boolean);
    if (segments.length !== 2) return null;
    const tag = decodeURIComponent(segments[0]);
    const assetName = decodeURIComponent(segments[1]);
    if (!tag || !assetName || tag.includes("..") || assetName.includes("..")) {
      return null;
    }
    return { tag, assetName };
  } catch {
    return null;
  }
}

function sanitizeDownloadFilename(name: string, fallback: string): string {
  const cleaned = (name || "")
    .split("/")
    .pop()
    ?.replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 120);
  return cleaned || fallback;
}

function isAllowedUploadSuffix(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower.endsWith(".zip") ||
    lower.endsWith(".part.bin") ||
    lower.endsWith(".manifest.json")
  );
}

function resolveConfinedUploadPath(objectPath: string): string | null {
  if (
    !SAFE_UPLOAD_PATH_REGEX.test(objectPath) ||
    objectPath.includes("..") ||
    !isAllowedUploadSuffix(objectPath)
  ) {
    return null;
  }
  const relativeName = objectPath.slice("uploads/".length);
  const resolved = path.resolve(LOCAL_UPLOADS_DIR, relativeName);
  if (!resolved.startsWith(LOCAL_UPLOADS_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

interface ArchiveInspectionResult {
  valid: boolean;
  entryCount: number;
  hasGradleWrapper: boolean;
  hasBuildGradle: boolean;
  hasGradleProperties: boolean;
  hasManifest: boolean;
  hasPackageJson: boolean;
  hasElectronDependency: boolean;
  packageJsonPaths: string[];
  invalidPackageJsonError: string | null;
  webSourceMissingBuildScript: boolean;
  webSourceMissingToolError: string | null;
  webSourcePeerNote: string | null;
  blockedEntry: string | null;
  summary: string;
}

function parseSemverMajorMinor(spec: unknown): { major: number; minor: number } | null {
  if (typeof spec !== "string") return null;
  const match = spec.match(/(\d+)\.(\d+)/);
  if (!match) return null;
  return { major: Number(match[1]), minor: Number(match[2]) };
}

function inspectZipArchive(fileOrBuffer: string | Buffer): ArchiveInspectionResult {
  try {
    const zip = new AdmZip(fileOrBuffer);
    const entries = zip.getEntries();
    const virtualRoot = "/sandbox-extract";

    let hasGradleWrapper = false;
    let hasBuildGradle = false;
    let hasGradleProperties = false;
    let hasManifest = false;
    let hasPackageJson = false;
    let hasElectronDependency = false;
    const packageJsonPaths: string[] = [];
    let invalidPackageJsonError: string | null = null;
    let hasWebSourceTsxOrTs = false;
    let hasWebSourceDistIndex = false;
    let webSourceMissingBuildScript = false;
    let webSourceMissingToolError: string | null = null;
    let webSourcePeerNote: string | null = null;

    const packageEntriesToParse: Array<{ path: string; entry: AdmZip.IZipEntry }> = [];

    for (const entry of entries) {
      const normalized = entry.entryName.replace(/\\/g, "/");
      if (normalized.startsWith("/") || normalized.includes("..")) {
        return {
          valid: false,
          entryCount: entries.length,
          hasGradleWrapper: false,
          hasBuildGradle: false,
          hasGradleProperties: false,
          hasManifest: false,
          hasPackageJson: false,
          hasElectronDependency: false,
          packageJsonPaths: [],
          invalidPackageJsonError: null,
          webSourceMissingBuildScript: false,
          webSourceMissingToolError: null,
          webSourcePeerNote: null,
          blockedEntry: entry.entryName,
          summary: `Arsip ditolak: terdeteksi potensi Zip Slip path traversal pada entri "${entry.entryName}".`,
        };
      }

      const resolved = path.posix.resolve(virtualRoot, normalized);
      if (resolved !== virtualRoot && !resolved.startsWith(virtualRoot + "/")) {
        return {
          valid: false,
          entryCount: entries.length,
          hasGradleWrapper: false,
          hasBuildGradle: false,
          hasGradleProperties: false,
          hasManifest: false,
          hasPackageJson: false,
          hasElectronDependency: false,
          packageJsonPaths: [],
          invalidPackageJsonError: null,
          webSourceMissingBuildScript: false,
          webSourceMissingToolError: null,
          webSourcePeerNote: null,
          blockedEntry: entry.entryName,
          summary: `Arsip ditolak: path keluar dari direktori isolasi pada "${entry.entryName}".`,
        };
      }

      const lower = normalized.toLowerCase();
      const baseName = lower.split("/").pop() || lower;
      const inNodeModules = lower.split("/").includes("node_modules");

      if (baseName === "gradlew") hasGradleWrapper = true;
      if (baseName === "build.gradle" || baseName === "build.gradle.kts") {
        hasBuildGradle = true;
      }
      if (baseName === "gradle.properties") {
        hasGradleProperties = true;
      }
      if (baseName === "androidmanifest.xml") hasManifest = true;

      if (!entry.isDirectory && !inNodeModules) {
        if (baseName === "package.json") {
          hasPackageJson = true;
          packageJsonPaths.push(normalized);
          packageEntriesToParse.push({ path: normalized, entry });
        }
        if (
          (lower.includes("web_source/") || !hasBuildGradle) &&
          (lower.endsWith(".tsx") || lower.endsWith(".jsx") || lower.endsWith(".ts")) &&
          !lower.endsWith(".d.ts")
        ) {
          hasWebSourceTsxOrTs = true;
        }
        if (
          lower.endsWith("web_source/dist/index.html") ||
          lower.endsWith("web_source/build/index.html")
        ) {
          hasWebSourceDistIndex = true;
        }
      }
    }

    for (const pkgItem of packageEntriesToParse) {
      try {
        const rawText = pkgItem.entry.getData().toString("utf8");
        const parsed = JSON.parse(rawText) as {
          scripts?: Record<string, string>;
          dependencies?: Record<string, string>;
          devDependencies?: Record<string, string>;
        };
        const allDeps: Record<string, string> = {
          ...(parsed.dependencies || {}),
          ...(parsed.devDependencies || {}),
        };
        if (allDeps.electron) {
          hasElectronDependency = true;
        }
        const isWebSourcePkg = pkgItem.path.toLowerCase().includes("web_source/");
        if (isWebSourcePkg) {
          const buildScript = parsed.scripts?.build || "";
          if (hasWebSourceTsxOrTs && !hasWebSourceDistIndex && !buildScript.trim()) {
            webSourceMissingBuildScript = true;
          }
          if (buildScript.includes("vite") && !allDeps.vite) {
            webSourceMissingToolError = `Script build di ${pkgItem.path} memanggil Vite, tetapi paket "vite" belum tercantum di dependencies/devDependencies.`;
          } else if (buildScript.includes("next") && !allDeps.next) {
            webSourceMissingToolError = `Script build di ${pkgItem.path} memanggil Next.js, tetapi paket "next" belum tercantum di dependencies/devDependencies.`;
          } else if (buildScript.includes("astro") && !allDeps.astro) {
            webSourceMissingToolError = `Script build di ${pkgItem.path} memanggil Astro, tetapi paket "astro" belum tercantum di dependencies/devDependencies.`;
          }

          const viteVer = parseSemverMajorMinor(allDeps.vite);
          const esbuildVer = parseSemverMajorMinor(allDeps.esbuild);
          if (viteVer && esbuildVer && viteVer.major >= 8 && (esbuildVer.major === 0 && esbuildVer.minor < 27)) {
            webSourcePeerNote = `Terdeteksi vite@${allDeps.vite} & esbuild@${allDeps.esbuild} (CI otomatis menggunakan --legacy-peer-deps).`;
          }
        }
      } catch (jsonErr) {
        invalidPackageJsonError = `Format JSON pada ${pkgItem.path} tidak valid: ${
          jsonErr instanceof Error ? jsonErr.message : "Syntax error"
        }`;
        break;
      }
    }

    const parts =
      hasElectronDependency && !hasBuildGradle
        ? [
            `Verifikasi pra-build selesai (${entries.length} entri, bebas Zip-Slip).`,
            `package.json: ${packageJsonPaths.length} ditemukan`,
            `Engine: Electron Portable x64`,
            webSourcePeerNote,
          ].filter(Boolean)
        : [
            `Verifikasi pra-build selesai (${entries.length} entri, bebas Zip-Slip).`,
            `build.gradle: ${hasBuildGradle ? "ditemukan" : "tidak ditemukan"}`,
            `gradle.properties: ${hasGradleProperties ? "ditemukan" : "tidak ditemukan"}`,
            `gradlew: ${hasGradleWrapper ? "ditemukan" : "runner otomatis"}`,
            `AndroidManifest.xml: ${hasManifest ? "ditemukan" : "tidak ditemukan"}`,
            hasPackageJson ? `package.json: ${packageJsonPaths.length} ditemukan` : null,
            webSourcePeerNote,
          ].filter(Boolean);

    return {
      valid: true,
      entryCount: entries.length,
      hasGradleWrapper,
      hasBuildGradle,
      hasGradleProperties,
      hasManifest,
      hasPackageJson,
      hasElectronDependency,
      packageJsonPaths,
      invalidPackageJsonError,
      webSourceMissingBuildScript,
      webSourceMissingToolError,
      webSourcePeerNote,
      blockedEntry: null,
      summary: parts.join(" · "),
    };
  } catch (err) {
    return {
      valid: false,
      entryCount: 0,
      hasGradleWrapper: false,
      hasBuildGradle: false,
      hasGradleProperties: false,
      hasManifest: false,
      hasPackageJson: false,
      hasElectronDependency: false,
      packageJsonPaths: [],
      invalidPackageJsonError: null,
      webSourceMissingBuildScript: false,
      webSourceMissingToolError: null,
      webSourcePeerNote: null,
      blockedEntry: null,
      summary:
        err instanceof Error
          ? `File .zip korup atau tidak dapat dibaca: ${err.message}`
          : "File .zip tidak valid.",
    };
  }
}

function validatePrebuildInspection(
  inspection: ArchiveInspectionResult,
  sourceType: string
): string | null {
  if (!inspection.valid) {
    return inspection.summary;
  }
  if (inspection.invalidPackageJsonError) {
    return `Validasi Pra-Build Gagal: ${inspection.invalidPackageJsonError}`;
  }
  if (inspection.webSourceMissingBuildScript) {
    return "Validasi Pra-Build Gagal: Ditemukan kode sumber TypeScript/React di web_source/, tetapi script \"build\" belum didefinisikan di web_source/package.json.";
  }
  if (inspection.webSourceMissingToolError) {
    return `Validasi Pra-Build Gagal: ${inspection.webSourceMissingToolError}`;
  }

  if (sourceType.startsWith("exe_")) {
    if (!inspection.hasPackageJson) {
      return "Validasi Pra-Build Gagal: Arsip .zip tidak memiliki file package.json untuk proyek Windows Electron .EXE.";
    }
    if (!inspection.hasElectronDependency) {
      return "Validasi Pra-Build Gagal: File package.json ditemukan, tetapi dependensi 'electron' belum tercantum. Gunakan sub-mode Web ke .EXE jika proyek berupa HTML/Vite/React.";
    }
    return null;
  }

  if (!inspection.hasBuildGradle && !inspection.hasGradleProperties) {
    return "Validasi Pra-Build Gagal: Arsip .zip tidak memiliki file build.gradle(.kts) maupun gradle.properties. Pastikan Anda mengunggah folder proyek Android Gradle yang lengkap (atau gunakan menu Web ke .APK jika proyek berbentuk HTML/Vite/React).";
  }
  if (!inspection.hasBuildGradle) {
    return "Validasi Pra-Build Gagal: File gradle.properties ditemukan, tetapi build.gradle / build.gradle.kts tidak ada di dalam arsip .zip sehingga kompilasi APK tidak dapat dijalankan.";
  }
  if (sourceType === "gradle_zip" && !inspection.hasManifest) {
    return "Validasi Pra-Build Gagal: File AndroidManifest.xml tidak ditemukan di dalam arsip proyek Android (biasanya berada di app/src/main/AndroidManifest.xml).";
  }
  return null;
}

const BLUEPRINT_ALLOWLIST: Array<{
  id: string;
  title: string;
  filePath: string;
  category: "Supabase" | "GitHub Actions" | "Next.js API" | "Next.js UI" | "Deployment";
  diskPath: string;
}> = [
  {
    id: "supabase-schema",
    title: "Skema SQL Supabase, RLS & Storage",
    filePath: "supabase/schema.sql",
    category: "Supabase",
    diskPath: path.resolve(ROOT_DIR, "supabase/schema.sql"),
  },
  {
    id: "supabase-cleanup-cron",
    title: "Jadwal PG Cron Pembersihan Artefak (> 7 Hari)",
    filePath: "supabase/cleanup_cron.sql",
    category: "Supabase",
    diskPath: path.resolve(ROOT_DIR, "supabase/cleanup_cron.sql"),
  },
  {
    id: "github-workflow",
    title: "Workflow Runner Android APK",
    filePath: ".github/workflows/build-apk.yml",
    category: "GitHub Actions",
    diskPath: path.resolve(ROOT_DIR, ".github/workflows/build-apk.yml"),
  },
  {
    id: "github-exe-workflow",
    title: "Workflow Runner Windows .EXE (Electron Portable)",
    filePath: ".github/workflows/build-exe.yml",
    category: "GitHub Actions",
    diskPath: path.resolve(ROOT_DIR, ".github/workflows/build-exe.yml"),
  },
  {
    id: "api-upload-url",
    title: "API Route Signed Upload URL",
    filePath: "src/app/api/builds/upload-url/route.ts",
    category: "Next.js API",
    diskPath: path.resolve(ROOT_DIR, "deploy/nextjs-vercel/src/app/api/builds/upload-url/route.ts"),
  },
  {
    id: "api-trigger",
    title: "API Route Trigger GitHub Actions",
    filePath: "src/app/api/builds/trigger/route.ts",
    category: "Next.js API",
    diskPath: path.resolve(ROOT_DIR, "deploy/nextjs-vercel/src/app/api/builds/trigger/route.ts"),
  },
  {
    id: "api-callback",
    title: "API Route Callback Webhook",
    filePath: "src/app/api/builds/callback/route.ts",
    category: "Next.js API",
    diskPath: path.resolve(ROOT_DIR, "deploy/nextjs-vercel/src/app/api/builds/callback/route.ts"),
  },
  {
    id: "supabase-client",
    title: "Helper Client & Service Role Supabase",
    filePath: "src/lib/supabase.ts",
    category: "Next.js API",
    diskPath: path.resolve(ROOT_DIR, "deploy/nextjs-vercel/src/lib/supabase.ts"),
  },
  {
    id: "nextjs-dashboard",
    title: "Komponen Full Bento Grid Next.js",
    filePath: "src/components/FiiToolsDashboard.tsx",
    category: "Next.js UI",
    diskPath: path.resolve(ROOT_DIR, "deploy/nextjs-vercel/src/components/FiiToolsDashboard.tsx"),
  },
  {
    id: "vercel-services",
    title: "Konfigurasi Vercel",
    filePath: "vercel.json",
    category: "Deployment",
    diskPath: path.resolve(ROOT_DIR, "vercel.json"),
  },
  {
    id: "deployment-guide",
    title: "Panduan Vercel, Secrets & Domain fiitools.web.id",
    filePath: "DEPLOYMENT.md",
    category: "Deployment",
    diskPath: path.resolve(ROOT_DIR, "deploy/nextjs-vercel/DEPLOYMENT.md"),
  },
];

export async function createApiApp() {
  ensureLocalDirs();
  const app = express();
  app.set("trust proxy", true);
  app.use(securityHeadersMiddleware);

  // Rate limiting against brute-force, scraping & abuse
  const authLimiter = createRateLimiter({
    bucketName: "auth",
    windowMs: 60_000,
    maxRequests: 60,
    onLimitExceeded: (req) => {
      void recordAuditLog({
        action: "security.rate_limit.auth",
        ipHash: hashIpForAudit(getClientIp(req)),
        userAgent: req.headers["user-agent"],
        severity: "warn",
      });
    },
  });
  const strictAuthActionLimiter = createRateLimiter({
    bucketName: "auth_strict",
    windowMs: 60_000,
    maxRequests: 12,
    onLimitExceeded: (req) => {
      void recordAuditLog({
        action: "security.rate_limit.auth_strict",
        ipHash: hashIpForAudit(getClientIp(req)),
        userAgent: req.headers["user-agent"],
        severity: "warn",
        metadata: { path: req.originalUrl },
      });
    },
  });
  const buildLimiter = createRateLimiter({
    bucketName: "builds",
    windowMs: 60_000,
    maxRequests: 25,
    onLimitExceeded: (req) => {
      void recordAuditLog({
        action: "security.rate_limit.builds",
        ipHash: hashIpForAudit(getClientIp(req)),
        userAgent: req.headers["user-agent"],
        severity: "warn",
      });
    },
  });
  const githubLimiter = createRateLimiter({
    bucketName: "github",
    windowMs: 60_000,
    maxRequests: 60,
  });

  app.use("/api/auth/login", strictAuthActionLimiter);
  app.use("/api/auth/register", strictAuthActionLimiter);
  app.use("/api/auth/register/request-otp", strictAuthActionLimiter);
  app.use("/api/auth/register/verify-otp", strictAuthActionLimiter);
  app.use("/api/auth/forgot-password/request-otp", strictAuthActionLimiter);
  app.use("/api/auth/forgot-password/reset", strictAuthActionLimiter);
  app.use("/api/auth/check-email", strictAuthActionLimiter);
  app.use("/api/auth", authLimiter);
  app.use("/api/builds/trigger", buildLimiter);
  app.use("/api/builds/upload-url", buildLimiter);
  app.use("/api/github", githubLimiter);

  // Strict origin CORS for allowed FiiTools domains
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    const allowedOrigins = new Set<string>([
      "https://fiitools.web.id",
      "https://www.fiitools.web.id",
      "http://localhost:3000",
    ]);
    if (process.env.APP_URL) {
      allowedOrigins.add(process.env.APP_URL);
    }
    if (process.env.VERCEL_URL) {
      allowedOrigins.add(`https://${process.env.VERCEL_URL}`);
    }
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
      res.setHeader("Access-Control-Allow-Credentials", "true");
    }
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
  });

  // Raw binary upload route for local fallback Signed Upload URL
  app.put(
    "/api/builds/local-upload",
    express.raw({
      type: ["application/zip", "application/x-zip-compressed", "application/octet-stream"],
      limit: "250mb",
    }),
    (req: Request, res: Response) => {
      const objectPath = typeof req.query.path === "string" ? req.query.path : "";
      const token = typeof req.query.token === "string" ? req.query.token : "";

      if (!objectPath || !token || !verifyLocalUploadToken(objectPath, token)) {
        res.status(401).json({ error: "Signed upload token tidak valid atau kedaluwarsa." });
        return;
      }

      const confinedPath = resolveConfinedUploadPath(objectPath);
      if (!confinedPath) {
        res.status(400).json({ error: "Path unggahan tidak diizinkan." });
        return;
      }

      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({ error: "Body arsip .zip kosong." });
        return;
      }

      fs.mkdirSync(path.dirname(confinedPath), { recursive: true });
      fs.writeFileSync(confinedPath, req.body);
      if (objectPath.toLowerCase().endsWith(".zip")) {
        const inspection = inspectZipArchive(confinedPath);
        if (!inspection.valid) {
          fs.unlinkSync(confinedPath);
          void recordAuditLog({
            action: "security.zip_slip_blocked",
            ipHash: hashIpForAudit(getClientIp(req)),
            userAgent: req.headers["user-agent"],
            severity: "critical",
            metadata: { blockedEntry: inspection.blockedEntry, summary: inspection.summary },
          });
          res.status(400).json({ error: inspection.summary });
          return;
        }
        res.status(200).json({ ok: true, path: objectPath, inspection });
        return;
      }

      res.status(200).json({ ok: true, path: objectPath });
    }
  );

  // Verify Origin matches Host/X-Forwarded-Host on state-changing API requests when Origin header is present
  app.use("/api", (req, res, next) => {
    if (req.method === "POST" || req.method === "PUT" || req.method === "PATCH" || req.method === "DELETE") {
      const origin = req.headers.origin;
      if (origin) {
        try {
          const originHost = new URL(origin).host.toLowerCase();
          const xfHost = req.headers["x-forwarded-host"];
          const reqHost = (
            typeof xfHost === "string"
              ? xfHost.split(",")[0].trim()
              : Array.isArray(xfHost) && xfHost.length > 0
              ? xfHost[0].trim()
              : req.headers.host || ""
          ).toLowerCase();
          if (reqHost && originHost !== reqHost) {
            res.status(403).json({ error: "Cross-origin state-changing request ditolak." });
            return;
          }
        } catch {
          res.status(403).json({ error: "Header Origin tidak valid." });
          return;
        }
      }
    }
    next();
  });

  // Guard against already-parsed request streams in serverless runtimes
  app.use((req, _res, next) => {
    const anyReq = req as Request & { _body?: boolean };
    if (anyReq.body !== undefined && !Buffer.isBuffer(anyReq.body) && !anyReq._body) {
      anyReq._body = true;
    }
    next();
  });

  app.use(express.json({ limit: "2mb" }));
  registerAuthRoutes(app);
  registerGitHubRoutes(app);
  registerPreviewRoutes(app);
  registerSaasRoutes(app, async () => {
    const supabase = getServiceSupabase();
    if (supabase) {
      try {
        const { data } = await supabase.from("builds").select("status").limit(500);
        const list = data || [];
        return {
          totalBuilds: list.length,
          successBuilds: list.filter((b) => b.status === "success").length,
          activeBuilds: list.filter((b) => b.status === "queued" || b.status === "building").length,
        };
      } catch {
        return { totalBuilds: 0, successBuilds: 0, activeBuilds: 0 };
      }
    }
    const local = readLocalBuilds();
    return {
      totalBuilds: local.length,
      successBuilds: local.filter((b) => b.status === "success").length,
      activeBuilds: local.filter((b) => b.status === "queued" || b.status === "building").length,
    };
  });

  // Android Digital Asset Links for Verified App Links (.apk OAuth return without external browser)
  app.get("/.well-known/assetlinks.json", (_req: Request, res: Response) => {
    const pkg = (process.env.ANDROID_APP_PACKAGE_NAME || "id.web.fiitools.app").trim();
    const fingerprints = (process.env.ANDROID_SHA256_CERT_FINGERPRINTS || "")
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter((s) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(s));

    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=300");

    if (fingerprints.length === 0) {
      res.status(200).json([]);
      return;
    }

    res.status(200).json([
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: {
          namespace: "android_app",
          package_name: pkg,
          sha256_cert_fingerprints: fingerprints,
        },
      },
    ]);
  });

  // Runtime capability status (never exposes secrets; infra diagnostics scoped to Owner)
  app.get("/api/config-status", (req: Request, res: Response) => {
    const sb = getSupabaseEnv();
    const gh = getGithubEnv();
    const session = resolveSaasSession(req);
    const isOwner = Boolean(
      session &&
        session.role === "owner" &&
        session.email.toLowerCase() === OWNER_ADMIN_EMAIL
    );
    const shaList = isOwner
      ? (process.env.ANDROID_SHA256_CERT_FINGERPRINTS || "")
          .split(",")
          .map((s) => s.trim().toUpperCase())
          .filter((s) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(s))
      : [];
    res.json({
      domain: "fiitools.web.id",
      supabaseConfigured: sb.hasServerSupabase,
      supabaseRealtimeConfigured: sb.hasRealtimeSupabase,
      githubActionsConfigured: gh.configured,
      ...(isOwner
        ? {
            assetLinksConfigured: shaList.length > 0,
            githubExeWorkflow: gh.exeWorkflow,
          }
        : {}),
      publicSupabaseUrl: sb.hasRealtimeSupabase ? sb.url : null,
      publicSupabaseAnonKey: sb.hasRealtimeSupabase ? sb.anonKey : null,
    });
  });

  // List builds isolated strictly per authenticated tenant (Owner Admin sees all unless ?scope=mine)
  app.get("/api/builds", async (req: Request, res: Response) => {
    const session = resolveSaasSession(req);
    if (!session) {
      res.status(401).json({
        error: "Silakan login terlebih dahulu untuk melihat riwayat build APK Anda.",
      });
      return;
    }

    const dbUser = await getUserById(session.userId);
    if (!dbUser || dbUser.is_banned) {
      res.status(403).json({
        error: "Akun Anda tidak aktif atau dinonaktifkan oleh Owner.",
      });
      return;
    }

    const isVerifiedOwner =
      session.role === "owner" &&
      session.email.toLowerCase() === OWNER_ADMIN_EMAIL &&
      req.query.scope !== "mine";

    const supabase = getServiceSupabase();
    if (supabase) {
      let query = supabase
        .from("builds")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(50);

      if (!isVerifiedOwner) {
        query = query.eq("user_id", session.userId);
      }

      const { data, error } = await query;
      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }
      const rows = (data as BuildRecord[]) || [];
      const chargedUserIds = await reconcilePendingSuccessfulBuildsQuota(rows).catch(() => []);
      for (const uid of chargedUserIds) {
        const refreshed = await getUserById(uid).catch(() => null);
        if (refreshed) {
          broadcastSaasEvent("user:updated", refreshed, "all", uid);
        }
      }
      res.json({ builds: rows, source: "supabase" });
      return;
    }

    const allBuilds = readLocalBuilds().sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
    const builds = isVerifiedOwner
      ? allBuilds
      : allBuilds.filter((b) => b.user_id === session.userId);
    const chargedUserIds = await reconcilePendingSuccessfulBuildsQuota(builds).catch(() => []);
    for (const uid of chargedUserIds) {
      const refreshed = await getUserById(uid).catch(() => null);
      if (refreshed) {
        broadcastSaasEvent("user:updated", refreshed, "all", uid);
      }
    }
    res.json({ builds, source: "local" });
  });

  // Step 1: Generate User-Scoped Signed Upload URL
  app.post("/api/builds/upload-url", async (req: Request, res: Response) => {
    const session = resolveSaasSession(req);
    if (!session) {
      res.status(401).json({
        error: "Silakan login atau daftar terlebih dahulu untuk mengunggah arsip build.",
      });
      return;
    }

    const dbUser = await getUserById(session.userId);
    if (!dbUser || dbUser.is_banned) {
      res.status(403).json({ error: "Akun Anda tidak aktif atau dinonaktifkan oleh Owner." });
      return;
    }

    const fileName = typeof req.body?.fileName === "string" ? req.body.fileName.trim() : "";
    const fileSize = typeof req.body?.fileSize === "number" ? req.body.fileSize : 0;

    if (!fileName || !isAllowedUploadSuffix(fileName)) {
      res.status(400).json({ error: "Hanya file arsip .zip proyek yang diperbolehkan." });
      return;
    }

    const plan = getPlanById(dbUser.plan_id);
    const planMaxBytes =
      dbUser.role === "owner" ? MAX_ZIP_BYTES : Math.min(plan.max_zip_mb * 1024 * 1024, MAX_ZIP_BYTES);

    const maxBytes = fileName.toLowerCase().endsWith(".manifest.json")
      ? 1024 * 1024
      : planMaxBytes;

    if (fileSize <= 0 || fileSize > maxBytes) {
      res.status(413).json({
        error: `Ukuran file melebihi batas paket ${plan.name} (maks ${plan.max_zip_mb} MB). Upgrade paket jika butuh kapasitas lebih besar.`,
      });
      return;
    }

    const sanitizedName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 64);
    const userFolder = session.userId.replace(/[^a-f0-9-]/gi, "");
    const objectPath = `uploads/${userFolder}/${Date.now()}-${crypto.randomUUID()}-${sanitizedName}`;

    const supabase = getServiceSupabase();
    if (supabase) {
      const lowerName = fileName.toLowerCase();
      if (lowerName.endsWith(".zip") || lowerName.endsWith(".part-000.part.bin")) {
        try {
          const { data: items } = await supabase.storage
            .from("build-inputs")
            .list(`uploads/${userFolder}`, { limit: 100 });
          if (items && items.length > 0) {
            const cutoffMs = Date.now() - 2 * 60 * 60 * 1000;
            const stalePaths = items
              .filter((item) => {
                const ts = item.created_at || item.updated_at;
                return item.name && ts && new Date(ts).getTime() < cutoffMs;
              })
              .map((item) => `uploads/${userFolder}/${item.name}`);
            if (stalePaths.length > 0) {
              await supabase.storage.from("build-inputs").remove(stalePaths);
            }
          }
        } catch {
          // Best-effort cleanup
        }
      }

      const { data, error } = await supabase.storage
        .from("build-inputs")
        .createSignedUploadUrl(objectPath);

      if (error || !data) {
        res.status(500).json({ error: error?.message || "Gagal membuat Signed Upload URL." });
        return;
      }

      res.json({
        signedUrl: data.signedUrl,
        token: data.token,
        path: data.path,
        mode: "supabase",
      });
      return;
    }

    const expiresAtMs = Date.now() + 10 * 60 * 1000;
    const token = signLocalUploadToken(objectPath, expiresAtMs);
    const signedUrl = `/api/builds/local-upload?path=${encodeURIComponent(
      objectPath
    )}&token=${encodeURIComponent(token)}`;

    res.json({
      signedUrl,
      token,
      path: objectPath,
      mode: "local",
    });
  });

  // Step 2: Insert tenant-owned build row & trigger GitHub Actions
  app.post("/api/builds/trigger", async (req: Request, res: Response) => {
    const session = resolveSaasSession(req);
    if (!session) {
      res.status(401).json({
        error: "Silakan masuk atau daftar akun terlebih dahulu untuk memulai kompilasi APK.",
      });
      return;
    }

    const activeUser = await getUserById(session.userId);
    if (!activeUser || activeUser.is_banned) {
      res.status(403).json({
        error: "Akun Anda tidak aktif atau dinonaktifkan oleh Owner.",
      });
      return;
    }

    const projectName =
      typeof req.body?.project_name === "string" ? req.body.project_name.trim() : "";
    const versionName =
      typeof req.body?.version_name === "string" ? req.body.version_name.trim() : "";
    const buildType: BuildType | null =
      req.body?.build_type === "release"
        ? "release"
        : req.body?.build_type === "debug"
        ? "debug"
        : null;
    const inputFilePath =
      typeof req.body?.input_file_path === "string" ? req.body.input_file_path.trim() : "";
    const rawSourceType =
      typeof req.body?.source_type === "string"
        ? req.body.source_type.trim().toLowerCase()
        : "gradle_zip";
    type AllowedSourceType =
      | "gradle_zip"
      | "web_url"
      | "web_github"
      | "web_html"
      | "web_zip"
      | "exe_zip"
      | "exe_web_url"
      | "exe_web_github"
      | "exe_web_html"
      | "exe_web_zip";
    const sourceType: AllowedSourceType =
      rawSourceType === "web_url" || rawSourceType === "url"
        ? "web_url"
        : rawSourceType === "web_github" || rawSourceType === "github"
        ? "web_github"
        : rawSourceType === "web_html" || rawSourceType === "html"
        ? "web_html"
        : rawSourceType === "web_zip" || rawSourceType === "zip"
        ? "web_zip"
        : rawSourceType === "exe_zip"
        ? "exe_zip"
        : rawSourceType === "exe_web_url"
        ? "exe_web_url"
        : rawSourceType === "exe_web_github"
        ? "exe_web_github"
        : rawSourceType === "exe_web_html"
        ? "exe_web_html"
        : rawSourceType === "exe_web_zip"
        ? "exe_web_zip"
        : "gradle_zip";
    const createRelease = Boolean(req.body?.create_release);

    if (!PROJECT_NAME_REGEX.test(projectName)) {
      res.status(400).json({
        error: "Nama proyek harus 2-64 karakter alfanumerik, spasi, titik, atau tanda hubung.",
      });
      return;
    }

    if (!VERSION_NAME_REGEX.test(versionName)) {
      res.status(400).json({
        error: "Version name tidak valid (contoh: 1.0.0 atau 2.4.1-rc1).",
      });
      return;
    }

    if (!buildType) {
      res.status(400).json({ error: "build_type harus bernilai 'debug' atau 'release'." });
      return;
    }

    if (
      !SAFE_UPLOAD_PATH_REGEX.test(inputFilePath) ||
      inputFilePath.includes("..") ||
      (!inputFilePath.endsWith(".zip") && !inputFilePath.endsWith(".manifest.json"))
    ) {
      res.status(400).json({ error: "input_file_path tidak valid." });
      return;
    }

    const expectedPrefix = `uploads/${session.userId.replace(/[^a-f0-9-]/gi, "")}/`;
    if (!inputFilePath.startsWith(expectedPrefix)) {
      res.status(403).json({
        error: "Akses arsip ditolak: file unggahan bukan milik akun Anda.",
      });
      return;
    }

    const supabase = getServiceSupabase();
    const gh = getGithubEnv();

    if (supabase) {
      // Server-side pre-build inspection for uploaded ZIP or chunked manifest before consuming quota
      if (inputFilePath.endsWith(".zip")) {
        try {
          const { data: zipBlob, error: dlErr } = await supabase.storage
            .from("build-inputs")
            .download(inputFilePath);
          if (dlErr || !zipBlob) {
            res.status(400).json({
              error:
                "Arsip proyek tidak ditemukan di cloud storage. Silakan ulangi proses unggah sebelum memicu build.",
            });
            return;
          }
          if (zipBlob.size <= 80 * 1024 * 1024) {
            const buf = Buffer.from(await zipBlob.arrayBuffer());
            const inspection = inspectZipArchive(buf);
            const prebuildErr = validatePrebuildInspection(inspection, sourceType);
            if (prebuildErr) {
              res.status(400).json({ error: prebuildErr });
              return;
            }
          }
        } catch (err) {
          res.status(400).json({
            error:
              err instanceof Error
                ? `Gagal memverifikasi arsip pra-build: ${err.message}`
                : "Gagal memverifikasi arsip pra-build.",
          });
          return;
        }
      } else if (inputFilePath.endsWith(".manifest.json")) {
        try {
          const { data: manifestBlob, error: mErr } = await supabase.storage
            .from("build-inputs")
            .download(inputFilePath);
          if (mErr || !manifestBlob) {
            res.status(400).json({
              error: "Manifest unggahan tidak ditemukan di cloud storage. Silakan unggah ulang.",
            });
            return;
          }
          const manifestJson = JSON.parse(await manifestBlob.text()) as { parts?: unknown };
          const parts = Array.isArray(manifestJson.parts) ? manifestJson.parts : [];
          if (parts.length === 0 || parts.length > 64) {
            res.status(400).json({ error: "Struktur manifest chunked upload tidak valid atau melebihi batas." });
            return;
          }
          for (const part of parts) {
            if (
              typeof part !== "string" ||
              !SAFE_UPLOAD_PATH_REGEX.test(part) ||
              part.includes("..") ||
              !part.startsWith(expectedPrefix) ||
              !part.toLowerCase().endsWith(".part.bin")
            ) {
              res.status(403).json({
                error: "Bagian arsip pada manifest tidak sah atau bukan milik akun Anda.",
              });
              return;
            }
          }
        } catch {
          res.status(400).json({ error: "Format manifest unggahan tidak valid." });
          return;
        }
      }

      const { count: activeCountRaw } = await supabase
        .from("builds")
        .select("id", { count: "exact", head: true })
        .eq("user_id", session.userId)
        .in("status", ["queued", "building"]);

      const quota = await checkBuildQuotaEligibility(session.userId, activeCountRaw || 0);
      if (!quota.allowed) {
        res.status(402).json({ error: quota.reason || "Kuota build paket Anda telah habis." });
        return;
      }

      const baseInsertPayload = {
        user_id: session?.userId || null,
        user_email: session?.email || null,
        project_name: projectName,
        version_name: versionName,
        build_type: buildType,
        input_file_path: inputFilePath,
        status: "queued" as const,
      };

      let insertResult = await supabase
        .from("builds")
        .insert({
          ...baseInsertPayload,
          source_type: sourceType,
        })
        .select()
        .single();

      // Graceful fallback only if deployed Supabase table hasn't added source_type column yet
      if (
        insertResult.error &&
        insertResult.error.message.toLowerCase().includes("column") &&
        insertResult.error.message.toLowerCase().includes("source_type")
      ) {
        insertResult = await supabase
          .from("builds")
          .insert(baseInsertPayload)
          .select()
          .single();
      }

      const buildRow = insertResult.data
        ? { ...insertResult.data, source_type: insertResult.data.source_type || sourceType }
        : null;
      const insertError = insertResult.error;

      if (insertError || !buildRow) {
        const rawMsg = insertError?.message || "Gagal menyimpan record build di Cloud Fii.";
        const friendlyMsg =
          rawMsg.includes("builds_source_type_check")
            ? "Skema tabel 'builds' di Cloud Fii perlu diperbarui agar menerima tipe build Windows .EXE (builds_source_type_check). Jalankan ulang Skema SQL terbaru dari menu Blueprints Owner."
            : rawMsg;
        res.status(500).json({ error: friendlyMsg });
        return;
      }

      if (!gh.configured) {
        const msg =
          "Record tercatat di Cloud Fii (status queued), tetapi token Server Fii belum disetel untuk memicu kompilasi.";
        await supabase
          .from("builds")
          .update({ status: "failed", error_log: msg })
          .eq("id", buildRow.id);
        res.status(500).json({ error: msg });
        return;
      }

      const targetWorkflow = sourceType.startsWith("exe_") ? gh.exeWorkflow : gh.workflow;
      const dispatchUrl = `https://api.github.com/repos/${encodeURIComponent(
        gh.owner
      )}/${encodeURIComponent(gh.repo)}/actions/workflows/${encodeURIComponent(
        targetWorkflow
      )}/dispatches`;

      const ghRes = await fetch(dispatchUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${gh.token}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          ref: gh.ref,
          inputs: {
            build_id: buildRow.id,
            input_file_path: inputFilePath,
            build_type: buildType,
            version_name: versionName,
            project_name: projectName,
            create_release: String(createRelease),
          },
        }),
      });

      if (!ghRes.ok) {
        const errText = await ghRes.text();
        await supabase
          .from("builds")
          .update({
            status: "failed",
            error_log: `Server Fii dispatch (${targetWorkflow}) gagal (${ghRes.status}): ${errText.slice(0, 500)}`,
          })
          .eq("id", buildRow.id);

        const extraHint =
          ghRes.status === 404
            ? ` Pastikan file .github/workflows/${targetWorkflow} ada di branch "${gh.ref}" pada repo ${gh.owner}/${gh.repo}.`
            : "";
        res.status(502).json({
          error: `Gagal memicu Server Fii (${targetWorkflow}, status ${ghRes.status}).${extraHint} Kuota build Anda tidak berkurang.`,
        });
        return;
      }

      await markBuildQuotaPending(session.userId, buildRow.id);
      broadcastSaasEvent("build:created", buildRow, "all", session.userId);
      res.status(201).json({ build: buildRow });
      return;
    }

    const confinedPath = resolveConfinedUploadPath(inputFilePath);
    if (!confinedPath || !fs.existsSync(confinedPath)) {
      res.status(400).json({ error: "Arsip proyek tidak ditemukan di penyimpanan sementara." });
      return;
    }

    let zipToInspect = confinedPath;
    let assembledTempPath: string | null = null;

    if (inputFilePath.endsWith(".manifest.json")) {
      try {
        const manifestRaw = JSON.parse(fs.readFileSync(confinedPath, "utf8")) as {
          parts?: string[];
        };
        const parts = Array.isArray(manifestRaw.parts) ? manifestRaw.parts : [];
        if (parts.length === 0) {
          res.status(400).json({ error: "Manifest chunk upload kosong." });
          return;
        }
        assembledTempPath = path.resolve(
          LOCAL_UPLOADS_DIR,
          `assembled-${crypto.randomUUID()}.zip`
        );
        const buffers: Buffer[] = [];
        for (const partPath of parts) {
          if (!partPath.startsWith(expectedPrefix)) {
            res.status(403).json({ error: "Bagian arsip bukan milik akun Anda." });
            return;
          }
          const partResolved = resolveConfinedUploadPath(partPath);
          if (!partResolved || !fs.existsSync(partResolved)) {
            res.status(400).json({ error: `Bagian arsip hilang: ${partPath}` });
            return;
          }
          buffers.push(fs.readFileSync(partResolved));
        }
        fs.writeFileSync(assembledTempPath, Buffer.concat(buffers));
        zipToInspect = assembledTempPath;
      } catch {
        res.status(400).json({ error: "Manifest chunk upload tidak valid." });
        return;
      }
    }

    const inspection = inspectZipArchive(zipToInspect);
    if (assembledTempPath && fs.existsSync(assembledTempPath)) {
      fs.unlinkSync(assembledTempPath);
    }

    const prebuildError = validatePrebuildInspection(inspection, sourceType);
    if (prebuildError) {
      res.status(400).json({ error: prebuildError });
      return;
    }

    const existing = readLocalBuilds();
    const localActiveCount = existing.filter(
      (b) =>
        b.user_id === session.userId &&
        (b.status === "queued" || b.status === "building")
    ).length;

    const quota = await checkBuildQuotaEligibility(session.userId, localActiveCount);
    if (!quota.allowed) {
      res.status(402).json({ error: quota.reason || "Kuota build paket Anda telah habis." });
      return;
    }

    const now = new Date().toISOString();
    const record: BuildRecord = {
      id: crypto.randomUUID(),
      user_id: session.userId,
      user_email: session.email,
      source_type: sourceType,
      project_name: projectName,
      version_name: versionName,
      build_type: buildType,
      input_file_path: inputFilePath,
      output_apk_url: null,
      github_run_id: null,
      status: "queued",
      error_log: [
        inspection.summary,
        sourceType.startsWith("exe_")
          ? "Mode Pratinjau Lokal: arsip lulus verifikasi pra-build (Electron Portable & package.json valid) dan siap dikirim ke Server Fii Windows."
          : "Mode Pratinjau Lokal: arsip lulus verifikasi pra-build (build.gradle & struktur proyek valid) dan siap dikirim ke Server Fii JDK 21.",
      ].join("\n"),
      created_at: now,
      updated_at: now,
    };

    writeLocalBuilds([record, ...existing.slice(0, 199)]);
    await markBuildQuotaPending(session.userId, record.id);
    broadcastSaasEvent("build:created", record, "all", session.userId);

    res.status(201).json({ build: record, mode: "local" });
  });

  // Authenticated webhook callback from GitHub Actions runner
  app.post("/api/builds/callback", async (req: Request, res: Response) => {
    const secret = process.env.BUILD_WEBHOOK_SECRET;
    if (!secret) {
      res.status(500).json({ error: "BUILD_WEBHOOK_SECRET belum dikonfigurasi." });
      return;
    }

    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!token || !safeCompareSecret(token, secret)) {
      res.status(401).json({ error: "Unauthorized callback." });
      return;
    }

    const buildId = typeof req.body?.build_id === "string" ? req.body.build_id.trim() : "";
    const status = req.body?.status;

    if (!buildId || !["queued", "building", "success", "failed"].includes(status)) {
      res.status(400).json({ error: "Payload callback tidak valid." });
      return;
    }

    const supabase = getServiceSupabase();
    if (supabase) {
      const updateData: Record<string, unknown> = { status };
      if (typeof req.body?.output_apk_url === "string" && req.body.output_apk_url.startsWith("https://")) {
        updateData.output_apk_url = req.body.output_apk_url;
      }
      if (typeof req.body?.github_run_id === "number") {
        updateData.github_run_id = req.body.github_run_id;
      }
      if (typeof req.body?.error_log === "string") {
        updateData.error_log = req.body.error_log.slice(0, 12000);
      }

      const { data: updatedRow, error } = await supabase
        .from("builds")
        .update(updateData)
        .eq("id", buildId)
        .select()
        .maybeSingle();
      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }
      if (updatedRow) {
        if (status === "success" && updatedRow.user_id) {
          const charged = await chargeQuotaForSuccessfulBuild(updatedRow.user_id, updatedRow.id);
          if (charged.charged && charged.user) {
            broadcastSaasEvent("user:updated", charged.user, "all", updatedRow.user_id);
          }
        }
        broadcastSaasEvent("build:updated", updatedRow, "all", updatedRow.user_id || null);
      }
      res.json({ ok: true });
      return;
    }

    const builds = readLocalBuilds();
    const idx = builds.findIndex((b) => b.id === buildId);
    if (idx === -1) {
      res.status(404).json({ error: "Build ID tidak ditemukan." });
      return;
    }

    builds[idx] = {
      ...builds[idx],
      status,
      output_apk_url:
        typeof req.body?.output_apk_url === "string" &&
        req.body.output_apk_url.startsWith("https://")
          ? req.body.output_apk_url
          : builds[idx].output_apk_url,
      github_run_id:
        typeof req.body?.github_run_id === "number"
          ? req.body.github_run_id
          : builds[idx].github_run_id,
      error_log:
        typeof req.body?.error_log === "string"
          ? req.body.error_log.slice(0, 12000)
          : builds[idx].error_log,
      updated_at: new Date().toISOString(),
    };
    writeLocalBuilds(builds);
    if (status === "success" && builds[idx].user_id) {
      const charged = await chargeQuotaForSuccessfulBuild(builds[idx].user_id!, builds[idx].id);
      if (charged.charged && charged.user) {
        broadcastSaasEvent("user:updated", charged.user, "all", builds[idx].user_id);
      }
    }
    broadcastSaasEvent("build:updated", builds[idx], "all", builds[idx].user_id || null);
    res.json({ ok: true });
  });

  // Authenticated artifact cleanup endpoint (called by Supabase pg_cron or admin automation)
  app.post("/api/builds/cleanup", async (req: Request, res: Response) => {
    const secret = process.env.BUILD_WEBHOOK_SECRET;
    if (!secret) {
      res.status(500).json({ error: "BUILD_WEBHOOK_SECRET belum dikonfigurasi." });
      return;
    }

    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!token || !safeCompareSecret(token, secret)) {
      res.status(401).json({ error: "Unauthorized cleanup request." });
      return;
    }

    const rawDays = typeof req.body?.retention_days === "number" ? req.body.retention_days : 7;
    const retentionDays = Math.min(Math.max(Math.floor(rawDays), 1), 365);
    const cutoffIso = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString();

    const supabase = getServiceSupabase();
    if (!supabase) {
      res.json({ ok: true, mode: "local", deletedApkCount: 0 });
      return;
    }

    const { data: expiredBuilds, error: fetchError } = await supabase
      .from("builds")
      .select("id, output_apk_url")
      .not("output_apk_url", "is", null)
      .lt("created_at", cutoffIso)
      .limit(200);

    if (fetchError) {
      res.status(500).json({ error: fetchError.message });
      return;
    }

    const marker = "/storage/v1/object/public/apk-outputs/";
    const pathsToDelete: string[] = [];
    const expiredIds: string[] = [];

    for (const row of expiredBuilds || []) {
      expiredIds.push(row.id);
      if (typeof row.output_apk_url === "string" && row.output_apk_url.includes(marker)) {
        const objPath = decodeURIComponent(row.output_apk_url.split(marker, 2)[1]);
        if (objPath && !objPath.includes("..")) {
          pathsToDelete.push(objPath);
        }
      }
    }

    let deletedApkCount = 0;
    if (pathsToDelete.length > 0) {
      const { error: rmErr } = await supabase.storage.from("apk-outputs").remove(pathsToDelete);
      if (!rmErr) deletedApkCount = pathsToDelete.length;
    }
    if (expiredIds.length > 0) {
      await supabase.from("builds").update({ output_apk_url: null }).in("id", expiredIds);
    }

    res.json({ ok: true, retentionDays, deletedApkCount, clearedBuildRows: expiredIds.length });
  });

  // Serve internal infrastructure blueprints strictly to verified Owner Admin
  app.get("/api/blueprints", (req: Request, res: Response) => {
    const session = resolveSaasSession(req);
    if (
      !session ||
      session.role !== "owner" ||
      session.email.toLowerCase() !== OWNER_ADMIN_EMAIL
    ) {
      res.status(403).json({
        error: "Akses ditolak. Halaman Blueprints & Skema SQL hanya tersedia untuk Owner SaaS.",
      });
      return;
    }

    const items = BLUEPRINT_ALLOWLIST.map((entry) => {
      let content = "";
      try {
        content = fs.readFileSync(entry.diskPath, "utf8");
      } catch {
        content = "// File belum tersedia.";
      }
      return {
        id: entry.id,
        title: entry.title,
        filePath: entry.filePath,
        category: entry.category,
        content,
      };
    });
    res.json({ blueprints: items });
  });

  // Delete a tenant-owned build record and clean up its storage artifacts
  app.delete("/api/builds/:id", async (req: Request, res: Response) => {
    const session = resolveSaasSession(req);
    if (!session) {
      res.status(401).json({ error: "Silakan login terlebih dahulu untuk menghapus riwayat build." });
      return;
    }
    const dbUser = await getUserById(session.userId);
    if (!dbUser || dbUser.is_banned) {
      res.status(403).json({ error: "Akun Anda tidak aktif atau dinonaktifkan oleh Owner." });
      return;
    }

    const buildId = String(req.params.id || "").trim();
    if (!buildId) {
      res.status(400).json({ error: "Build ID tidak valid." });
      return;
    }

    const isVerifiedOwner =
      session.role === "owner" && session.email.toLowerCase() === OWNER_ADMIN_EMAIL;

    const supabase = getServiceSupabase();
    if (supabase) {
      const { data: row, error: fetchErr } = await supabase
        .from("builds")
        .select("*")
        .eq("id", buildId)
        .maybeSingle();

      if (fetchErr) {
        res.status(500).json({ error: fetchErr.message });
        return;
      }
      if (!row) {
        res.status(404).json({ error: "Riwayat build tidak ditemukan." });
        return;
      }
      if (!isVerifiedOwner && row.user_id !== session.userId) {
        res.status(403).json({ error: "Anda tidak memiliki izin menghapus build milik pengguna lain." });
        return;
      }

      if (typeof row.input_file_path === "string" && row.input_file_path.startsWith("uploads/")) {
        await supabase.storage.from("build-inputs").remove([row.input_file_path]).catch(() => {});
      }
      const marker = "/storage/v1/object/public/apk-outputs/";
      if (typeof row.output_apk_url === "string" && row.output_apk_url.includes(marker)) {
        const objPath = decodeURIComponent(row.output_apk_url.split(marker, 2)[1] || "");
        if (objPath && !objPath.includes("..")) {
          await supabase.storage.from("apk-outputs").remove([objPath]).catch(() => {});
        }
      }

      const { error: delErr } = await supabase.from("builds").delete().eq("id", buildId);
      if (delErr) {
        res.status(500).json({ error: delErr.message });
        return;
      }

      broadcastSaasEvent("build:deleted", { id: buildId }, "all", row.user_id || session.userId);
      void recordAuditLog({
        userId: session.userId,
        actorEmail: session.email,
        action: "build.deleted",
        ipHash: hashIpForAudit(getClientIp(req)),
        userAgent: req.headers["user-agent"],
        metadata: { buildId, projectName: row.project_name },
      });
      res.json({ ok: true, id: buildId });
      return;
    }

    const localBuilds = readLocalBuilds();
    const target = localBuilds.find((b) => b.id === buildId);
    if (!target) {
      res.status(404).json({ error: "Riwayat build tidak ditemukan." });
      return;
    }
    if (!isVerifiedOwner && target.user_id !== session.userId) {
      res.status(403).json({ error: "Anda tidak memiliki izin menghapus build milik pengguna lain." });
      return;
    }

    const confined = resolveConfinedUploadPath(target.input_file_path);
    if (confined && fs.existsSync(confined)) {
      try {
        fs.unlinkSync(confined);
      } catch {
        // Ignore cleanup failure
      }
    }

    writeLocalBuilds(localBuilds.filter((b) => b.id !== buildId));
    broadcastSaasEvent("build:deleted", { id: buildId }, "all", target.user_id || session.userId);
    void recordAuditLog({
      userId: session.userId,
      actorEmail: session.email,
      action: "build.deleted",
      ipHash: hashIpForAudit(getClientIp(req)),
      userAgent: req.headers["user-agent"],
      metadata: { buildId, projectName: target.project_name },
    });
    res.json({ ok: true, id: buildId });
  });

  // Manually sync status of a queued/building build against GitHub Actions workflow runs
  app.post("/api/builds/:id/sync", async (req: Request, res: Response) => {
    const session = resolveSaasSession(req);
    if (!session) {
      res.status(401).json({ error: "Silakan login terlebih dahulu untuk menyinkronkan status build." });
      return;
    }
    const dbUser = await getUserById(session.userId);
    if (!dbUser || dbUser.is_banned) {
      res.status(403).json({ error: "Akun Anda tidak aktif atau dinonaktifkan oleh Owner." });
      return;
    }

    const buildId = String(req.params.id || "").trim();
    const isVerifiedOwner =
      session.role === "owner" && session.email.toLowerCase() === OWNER_ADMIN_EMAIL;

    const supabase = getServiceSupabase();
    let row: BuildRecord | null = null;
    if (supabase) {
      const { data, error } = await supabase.from("builds").select("*").eq("id", buildId).maybeSingle();
      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }
      row = data as BuildRecord | null;
    } else {
      row = readLocalBuilds().find((b) => b.id === buildId) || null;
    }

    if (!row) {
      res.status(404).json({ error: "Build ID tidak ditemukan." });
      return;
    }
    if (!isVerifiedOwner && row.user_id !== session.userId) {
      res.status(403).json({ error: "Akses sinkronisasi build ditolak." });
      return;
    }

    const gh = getGithubEnv();
    if (!gh.configured) {
      res.json({
        build: row,
        synced: false,
        message: "Server Fii belum dikonfigurasi pada server.",
      });
      return;
    }

    const ghHeaders = {
      Authorization: `Bearer ${gh.token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    };

    try {
      let matchedRun: {
        id: number;
        status?: string;
        conclusion?: string | null;
        display_title?: string;
        name?: string;
        created_at?: string;
      } | null = null;

      if (row.github_run_id) {
        const runRes = await fetch(
          `https://api.github.com/repos/${encodeURIComponent(gh.owner)}/${encodeURIComponent(
            gh.repo
          )}/actions/runs/${row.github_run_id}`,
          { headers: ghHeaders }
        );
        if (runRes.ok) {
          matchedRun = (await runRes.json()) as typeof matchedRun;
        }
      } else {
        const targetWorkflow = (row.source_type || "").toLowerCase().startsWith("exe_")
          ? gh.exeWorkflow
          : gh.workflow;
        const runsRes = await fetch(
          `https://api.github.com/repos/${encodeURIComponent(gh.owner)}/${encodeURIComponent(
            gh.repo
          )}/actions/workflows/${encodeURIComponent(targetWorkflow)}/runs?per_page=15`,
          { headers: ghHeaders }
        );
        if (runsRes.ok) {
          const runsJson = (await runsRes.json()) as {
            workflow_runs?: Array<{
              id: number;
              status?: string;
              conclusion?: string | null;
              display_title?: string;
              name?: string;
              created_at?: string;
            }>;
          };
          const createdMs = new Date(row.created_at).getTime();
          matchedRun =
            (runsJson.workflow_runs || []).find((r) => {
              const title = `${r.display_title || ""} ${r.name || ""}`.toLowerCase();
              const matchesName =
                title.includes(row!.id.toLowerCase()) ||
                title.includes(row!.project_name.toLowerCase());
              const runMs = r.created_at ? new Date(r.created_at).getTime() : 0;
              return matchesName && (!runMs || runMs >= createdMs - 120_000);
            }) || null;
        }
      }

      if (!matchedRun) {
        res.json({
          build: row,
          synced: false,
          message: "Status build Server Fii untuk proyek ini belum ditemukan atau masih dalam antrean.",
        });
        return;
      }

      let nextStatus: BuildStatus = row.status;
      if (matchedRun.status === "queued" || matchedRun.status === "waiting" || matchedRun.status === "requested") {
        nextStatus = "queued";
      } else if (matchedRun.status === "in_progress") {
        nextStatus = "building";
      } else if (matchedRun.status === "completed") {
        nextStatus = matchedRun.conclusion === "success" ? "success" : "failed";
      }

      let nextLog = row.error_log;
      if (nextStatus === "failed" && matchedRun.conclusion && (!nextLog || !nextLog.includes("GitHub Actions"))) {
        const note = `Sinkronisasi GitHub Actions (#${matchedRun.id}): workflow berakhir dengan status "${matchedRun.conclusion}".`;
        nextLog = nextLog ? `${nextLog}\n${note}` : note;
      }

      let nextOutputUrl = row.output_apk_url;
      if (nextStatus === "success" && !nextOutputUrl && matchedRun.id) {
        const expectedTag = (row.source_type || "").toLowerCase().startsWith("exe_")
          ? `fiitools-exe-${row.id.slice(0, 8)}-${matchedRun.id}`
          : `fiitools-${row.id.slice(0, 8)}-${matchedRun.id}`;
        const relRes = await fetch(
          `https://api.github.com/repos/${encodeURIComponent(gh.owner)}/${encodeURIComponent(
            gh.repo
          )}/releases/tags/${encodeURIComponent(expectedTag)}`,
          { headers: ghHeaders }
        ).catch(() => null);
        if (relRes && relRes.ok) {
          const relJson = (await relRes.json()) as {
            assets?: Array<{ name?: string; browser_download_url?: string }>;
          };
          const matchedAsset = (relJson.assets || []).find((a) =>
            typeof a.name === "string" &&
            (a.name.toLowerCase().endsWith(".exe") || a.name.toLowerCase().endsWith(".apk")) &&
            typeof a.browser_download_url === "string"
          );
          if (matchedAsset?.browser_download_url) {
            nextOutputUrl = matchedAsset.browser_download_url;
          }
        }
      }

      const changed =
        nextStatus !== row.status ||
        matchedRun.id !== row.github_run_id ||
        nextLog !== row.error_log ||
        nextOutputUrl !== row.output_apk_url;

      if (changed) {
        if (supabase) {
          const { data: updated, error: upErr } = await supabase
            .from("builds")
            .update({
              status: nextStatus,
              github_run_id: matchedRun.id,
              error_log: nextLog,
              ...(nextOutputUrl ? { output_apk_url: nextOutputUrl } : {}),
            })
            .eq("id", buildId)
            .select()
            .single();
          if (upErr) {
            res.status(500).json({ error: upErr.message });
            return;
          }
          row = updated as BuildRecord;
        } else {
          const all = readLocalBuilds();
          const idx = all.findIndex((b) => b.id === buildId);
          if (idx !== -1) {
            all[idx] = {
              ...all[idx],
              status: nextStatus,
              github_run_id: matchedRun.id,
              error_log: nextLog,
              output_apk_url: nextOutputUrl,
              updated_at: new Date().toISOString(),
            };
            writeLocalBuilds(all);
            row = all[idx];
          }
        }
        broadcastSaasEvent("build:updated", row, "all", row.user_id || session.userId);
      }

      if (row.status === "success" && row.user_id) {
        const charged = await chargeQuotaForSuccessfulBuild(row.user_id, row.id);
        if (charged.charged && charged.user) {
          broadcastSaasEvent("user:updated", charged.user, "all", row.user_id);
        }
      }

      res.json({
        build: row,
        synced: true,
        message: `Status tersinkron dengan Server Fii #${matchedRun.id} (${nextStatus}).`,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Gagal menyinkronkan status dengan Server Fii.",
      });
    }
  });

  // Cancel a queued or building job
  app.post("/api/builds/:id/cancel", async (req: Request, res: Response) => {
    const session = resolveSaasSession(req);
    if (!session) {
      res.status(401).json({ error: "Silakan login terlebih dahulu untuk membatalkan build." });
      return;
    }
    const dbUser = await getUserById(session.userId);
    if (!dbUser || dbUser.is_banned) {
      res.status(403).json({ error: "Akun Anda tidak aktif atau dinonaktifkan oleh Owner." });
      return;
    }

    const buildId = String(req.params.id || "").trim();
    const isVerifiedOwner =
      session.role === "owner" && session.email.toLowerCase() === OWNER_ADMIN_EMAIL;

    const supabase = getServiceSupabase();
    let row: BuildRecord | null = null;
    if (supabase) {
      const { data, error } = await supabase.from("builds").select("*").eq("id", buildId).maybeSingle();
      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }
      row = data as BuildRecord | null;
    } else {
      row = readLocalBuilds().find((b) => b.id === buildId) || null;
    }

    if (!row) {
      res.status(404).json({ error: "Build ID tidak ditemukan." });
      return;
    }
    if (!isVerifiedOwner && row.user_id !== session.userId) {
      res.status(403).json({ error: "Anda tidak memiliki izin membatalkan build milik pengguna lain." });
      return;
    }
    if (row.status !== "queued" && row.status !== "building") {
      res.status(400).json({ error: "Hanya build berstatus queued atau building yang dapat dibatalkan." });
      return;
    }

    const gh = getGithubEnv();
    if (gh.configured && row.github_run_id) {
      await fetch(
        `https://api.github.com/repos/${encodeURIComponent(gh.owner)}/${encodeURIComponent(
          gh.repo
        )}/actions/runs/${row.github_run_id}/cancel`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${gh.token}`,
            Accept: "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
          },
        }
      ).catch(() => {});
    }

    const cancelNote = "Kompilasi dibatalkan oleh pengguna.";
    const nextLog = row.error_log ? `${row.error_log}\n${cancelNote}` : cancelNote;

    if (supabase) {
      const { data: updated, error: upErr } = await supabase
        .from("builds")
        .update({ status: "failed", error_log: nextLog })
        .eq("id", buildId)
        .select()
        .single();
      if (upErr) {
        res.status(500).json({ error: upErr.message });
        return;
      }
      row = updated as BuildRecord;
    } else {
      const all = readLocalBuilds();
      const idx = all.findIndex((b) => b.id === buildId);
      if (idx !== -1) {
        all[idx] = {
          ...all[idx],
          status: "failed",
          error_log: nextLog,
          updated_at: new Date().toISOString(),
        };
        writeLocalBuilds(all);
        row = all[idx];
      }
    }

    broadcastSaasEvent("build:updated", row, "all", row.user_id || session.userId);
    void recordAuditLog({
      userId: session.userId,
      actorEmail: session.email,
      action: "build.cancelled",
      ipHash: hashIpForAudit(getClientIp(req)),
      userAgent: req.headers["user-agent"],
      metadata: { buildId, projectName: row.project_name },
    });
    res.json({ build: row });
  });

  // Issue a short-lived signed download URL for completed build outputs (.apk / .exe)
  app.post("/api/builds/:id/download-token", async (req: Request, res: Response) => {
    const session = resolveSaasSession(req);
    if (!session) {
      res.status(401).json({ error: "Silakan login terlebih dahulu untuk mengunduh berkas." });
      return;
    }
    const dbUser = await getUserById(session.userId);
    if (!dbUser || dbUser.is_banned) {
      res.status(403).json({ error: "Akun Anda tidak aktif atau dinonaktifkan oleh Owner." });
      return;
    }

    const buildId = String(req.params.id || "").trim();
    const isVerifiedOwner =
      session.role === "owner" && session.email.toLowerCase() === OWNER_ADMIN_EMAIL;

    const supabase = getServiceSupabase();
    let row: BuildRecord | null = null;
    if (supabase) {
      const { data, error } = await supabase.from("builds").select("*").eq("id", buildId).maybeSingle();
      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }
      row = data as BuildRecord | null;
    } else {
      row = readLocalBuilds().find((b) => b.id === buildId) || null;
    }

    if (!row) {
      res.status(404).json({ error: "Build ID tidak ditemukan." });
      return;
    }
    if (!isVerifiedOwner && row.user_id !== session.userId) {
      res.status(403).json({ error: "Akses unduhan berkas ditolak." });
      return;
    }
    if (row.status !== "success" || !row.output_apk_url) {
      res.status(400).json({ error: "Berkas build belum siap diunduh." });
      return;
    }

    const expiresAtMs = Date.now() + 5 * 60 * 1000;
    const token = signBuildDownloadToken(row.id, session.userId, expiresAtMs);
    res.json({
      downloadUrl: `/api/builds/${encodeURIComponent(row.id)}/download?token=${encodeURIComponent(token)}`,
      expiresInSec: 300,
    });
  });

  // Authenticated download proxy for Supabase Storage or private GitHub Release assets
  app.get("/api/builds/:id/download", async (req: Request, res: Response) => {
    const buildId = String(req.params.id || "").trim();
    const tokenParam = typeof req.query.token === "string" ? req.query.token.trim() : "";

    let actorUserId: string | null = null;
    let isVerifiedOwner = false;

    const session = resolveSaasSession(req);
    if (session) {
      actorUserId = session.userId;
      isVerifiedOwner =
        session.role === "owner" && session.email.toLowerCase() === OWNER_ADMIN_EMAIL;
    } else if (tokenParam) {
      const verified = verifyBuildDownloadToken(buildId, tokenParam);
      if (!verified.valid || !verified.userId) {
        res.status(401).json({ error: "Tautan unduhan tidak valid atau sudah kedaluwarsa." });
        return;
      }
      actorUserId = verified.userId;
    } else {
      res.status(401).json({ error: "Silakan login terlebih dahulu untuk mengunduh berkas build." });
      return;
    }

    const actorUser = await getUserById(actorUserId);
    if (!actorUser || actorUser.is_banned) {
      res.status(403).json({ error: "Akun Anda tidak aktif atau dinonaktifkan oleh Owner." });
      return;
    }
    if (actorUser.role === "owner" && actorUser.email.toLowerCase() === OWNER_ADMIN_EMAIL) {
      isVerifiedOwner = true;
    }

    const supabase = getServiceSupabase();
    let row: BuildRecord | null = null;
    if (supabase) {
      const { data, error } = await supabase.from("builds").select("*").eq("id", buildId).maybeSingle();
      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }
      row = data as BuildRecord | null;
    } else {
      row = readLocalBuilds().find((b) => b.id === buildId) || null;
    }

    if (!row) {
      res.status(404).json({ error: "Build ID tidak ditemukan." });
      return;
    }
    if (!isVerifiedOwner && row.user_id !== actorUserId) {
      res.status(403).json({ error: "Akses unduhan berkas ditolak." });
      return;
    }
    if (row.status !== "success" || !row.output_apk_url) {
      res.status(400).json({ error: "Berkas hasil build belum tersedia." });
      return;
    }

    const isExe = (row.source_type || "").toLowerCase().startsWith("exe_");
    const defaultName = isExe
      ? `${row.project_name.replace(/[^a-zA-Z0-9._-]+/g, "-")}-${row.version_name}-win-portable.exe`
      : `${row.project_name.replace(/[^a-zA-Z0-9._-]+/g, "-")}-${row.version_name}-${row.build_type}.apk`;
    const gh = getGithubEnv();
    const ghReleaseTarget = maybeParseAllowedGithubReleaseAssetUrl(row.output_apk_url, gh);

    try {
      if (ghReleaseTarget) {
        if (!gh.configured) {
          res.status(500).json({ error: "Konfigurasi Server Fii tidak tersedia untuk mengambil artefak." });
          return;
        }
        const releaseRes = await fetch(
          `https://api.github.com/repos/${encodeURIComponent(gh.owner)}/${encodeURIComponent(
            gh.repo
          )}/releases/tags/${encodeURIComponent(ghReleaseTarget.tag)}`,
          {
            headers: {
              Authorization: `Bearer ${gh.token}`,
              Accept: "application/vnd.github+json",
              "X-GitHub-Api-Version": "2022-11-28",
            },
          }
        );
        if (!releaseRes.ok) {
          res.status(502).json({
            error: `Gagal mengambil metadata GitHub Release (${releaseRes.status}).`,
          });
          return;
        }
        const releaseJson = (await releaseRes.json()) as {
          assets?: Array<{ id?: number; name?: string; url?: string }>;
        };
        const asset = (releaseJson.assets || []).find(
          (a) => a.name === ghReleaseTarget.assetName && typeof a.url === "string"
        );
        if (!asset?.url) {
          res.status(404).json({ error: "Berkas artefak tidak ditemukan di GitHub Release." });
          return;
        }

        const assetRes = await fetch(asset.url, {
          headers: {
            Authorization: `Bearer ${gh.token}`,
            Accept: "application/octet-stream",
            "X-GitHub-Api-Version": "2022-11-28",
          },
          redirect: "follow",
        });

        if (!assetRes.ok || !assetRes.body) {
          res.status(502).json({
            error: `Gagal mengunduh artefak dari GitHub Release (${assetRes.status}).`,
          });
          return;
        }

        const safeName = sanitizeDownloadFilename(ghReleaseTarget.assetName, defaultName);
        res.setHeader("Content-Disposition", `attachment; filename="${safeName}"`);
        res.setHeader(
          "Content-Type",
          isExe
            ? "application/vnd.microsoft.portable-executable"
            : "application/vnd.android.package-archive"
        );
        const contentLen = assetRes.headers.get("content-length");
        if (contentLen) res.setHeader("Content-Length", contentLen);

        Readable.fromWeb(assetRes.body as unknown as WebReadableStream).pipe(res);
        return;
      }

      const sb = getSupabaseEnv();
      const sbBase = sb.url ? sb.url.replace(/\/+$/, "") : "";
      if (sbBase && row.output_apk_url.startsWith(`${sbBase}/storage/v1/object/`)) {
        const upstream = await fetch(row.output_apk_url);
        if (!upstream.ok || !upstream.body) {
          res.status(502).json({
            error: `Gagal mengambil berkas dari cloud storage (${upstream.status}).`,
          });
          return;
        }
        const urlName = decodeURIComponent(row.output_apk_url.split("?")[0].split("/").pop() || "");
        const safeName = sanitizeDownloadFilename(urlName, defaultName);
        res.setHeader("Content-Disposition", `attachment; filename="${safeName}"`);
        res.setHeader(
          "Content-Type",
          isExe
            ? "application/vnd.microsoft.portable-executable"
            : "application/vnd.android.package-archive"
        );
        const contentLen = upstream.headers.get("content-length");
        if (contentLen) res.setHeader("Content-Length", contentLen);

        Readable.fromWeb(upstream.body as unknown as WebReadableStream).pipe(res);
        return;
      }

      res.status(400).json({ error: "URL artefak hasil build tidak berada pada host yang diizinkan." });
    } catch (err) {
      if (!res.headersSent) {
        res.status(502).json({
          error: err instanceof Error ? err.message : "Gagal mengalirkan berkas unduhan.",
        });
      }
    }
  });

  return app;
}
