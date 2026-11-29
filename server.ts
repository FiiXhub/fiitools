import "dotenv/config";
import express from "express";
import type { Request, Response } from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import AdmZip from "adm-zip";
import { createClient } from "@supabase/supabase-js";
import { registerGitHubRoutes } from "./server/githubOAuth.ts";
import { isAnyAuthProviderConfigured, registerAuthRoutes } from "./server/authRoutes.ts";
import { registerSaasRoutes } from "./server/saasRoutes.ts";
import {
  OWNER_ADMIN_EMAIL,
  broadcastSaasEvent,
  createRateLimiter,
  getClientIp,
  hashIpForAudit,
  resolveSaasSession,
  securityHeadersMiddleware,
} from "./server/security.ts";
import {
  checkAndConsumeBuildQuota,
  getPlanById,
  getUserById,
  recordAuditLog,
} from "./server/saasStore.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MAX_ZIP_BYTES = 250 * 1024 * 1024;
const PROJECT_NAME_REGEX = /^[a-zA-Z0-9._\-\s]{2,64}$/;
const VERSION_NAME_REGEX = /^[a-zA-Z0-9._\-]{1,32}$/;
const SAFE_UPLOAD_PATH_REGEX = /^uploads\/(?:[a-f0-9-]{36}\/)?[a-zA-Z0-9._-]+$/;

const LOCAL_DATA_DIR = path.resolve(__dirname, ".data");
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
  const workflow = process.env.GITHUB_WORKFLOW_FILE || "build-apk.yml";
  const ref = process.env.GITHUB_REF || "main";
  return {
    token,
    owner,
    repo,
    workflow,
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
  hasManifest: boolean;
  blockedEntry: string | null;
  summary: string;
}

function inspectZipArchive(filePath: string): ArchiveInspectionResult {
  try {
    const zip = new AdmZip(filePath);
    const entries = zip.getEntries();
    const virtualRoot = "/sandbox-extract";

    let hasGradleWrapper = false;
    let hasBuildGradle = false;
    let hasManifest = false;

    for (const entry of entries) {
      const normalized = entry.entryName.replace(/\\/g, "/");
      if (normalized.startsWith("/") || normalized.includes("..")) {
        return {
          valid: false,
          entryCount: entries.length,
          hasGradleWrapper: false,
          hasBuildGradle: false,
          hasManifest: false,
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
          hasManifest: false,
          blockedEntry: entry.entryName,
          summary: `Arsip ditolak: path keluar dari direktori isolasi pada "${entry.entryName}".`,
        };
      }

      const lower = normalized.toLowerCase();
      if (lower === "gradlew" || lower.endsWith("/gradlew")) hasGradleWrapper = true;
      if (
        lower.endsWith("build.gradle") ||
        lower.endsWith("build.gradle.kts")
      ) {
        hasBuildGradle = true;
      }
      if (lower.endsWith("androidmanifest.xml")) hasManifest = true;
    }

    const parts = [
      `Verifikasi arsip selesai (${entries.length} entri, bebas Zip Slip).`,
      `gradlew: ${hasGradleWrapper ? "ditemukan" : "tidak ditemukan"}`,
      `build.gradle: ${hasBuildGradle ? "ditemukan" : "tidak ditemukan"}`,
      `AndroidManifest.xml: ${hasManifest ? "ditemukan" : "tidak ditemukan"}`,
    ];

    return {
      valid: true,
      entryCount: entries.length,
      hasGradleWrapper,
      hasBuildGradle,
      hasManifest,
      blockedEntry: null,
      summary: parts.join(" · "),
    };
  } catch (err) {
    return {
      valid: false,
      entryCount: 0,
      hasGradleWrapper: false,
      hasBuildGradle: false,
      hasManifest: false,
      blockedEntry: null,
      summary:
        err instanceof Error
          ? `File .zip korup atau tidak dapat dibaca: ${err.message}`
          : "File .zip tidak valid.",
    };
  }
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
    diskPath: path.resolve(__dirname, "supabase/schema.sql"),
  },
  {
    id: "supabase-cleanup-cron",
    title: "Jadwal PG Cron Pembersihan Artefak (> 7 Hari)",
    filePath: "supabase/cleanup_cron.sql",
    category: "Supabase",
    diskPath: path.resolve(__dirname, "supabase/cleanup_cron.sql"),
  },
  {
    id: "github-workflow",
    title: "Workflow Runner Android APK",
    filePath: ".github/workflows/build-apk.yml",
    category: "GitHub Actions",
    diskPath: path.resolve(__dirname, ".github/workflows/build-apk.yml"),
  },
  {
    id: "api-upload-url",
    title: "API Route Signed Upload URL",
    filePath: "src/app/api/builds/upload-url/route.ts",
    category: "Next.js API",
    diskPath: path.resolve(
      __dirname,
      "deploy/nextjs-vercel/src/app/api/builds/upload-url/route.ts"
    ),
  },
  {
    id: "api-trigger",
    title: "API Route Trigger GitHub Actions",
    filePath: "src/app/api/builds/trigger/route.ts",
    category: "Next.js API",
    diskPath: path.resolve(
      __dirname,
      "deploy/nextjs-vercel/src/app/api/builds/trigger/route.ts"
    ),
  },
  {
    id: "api-callback",
    title: "API Route Callback Webhook",
    filePath: "src/app/api/builds/callback/route.ts",
    category: "Next.js API",
    diskPath: path.resolve(
      __dirname,
      "deploy/nextjs-vercel/src/app/api/builds/callback/route.ts"
    ),
  },
  {
    id: "supabase-client",
    title: "Helper Client & Service Role Supabase",
    filePath: "src/lib/supabase.ts",
    category: "Next.js API",
    diskPath: path.resolve(__dirname, "deploy/nextjs-vercel/src/lib/supabase.ts"),
  },
  {
    id: "nextjs-dashboard",
    title: "Komponen Full Bento Grid Next.js",
    filePath: "src/components/FiiToolsDashboard.tsx",
    category: "Next.js UI",
    diskPath: path.resolve(
      __dirname,
      "deploy/nextjs-vercel/src/components/FiiToolsDashboard.tsx"
    ),
  },
  {
    id: "vercel-services",
    title: "Konfigurasi Multi-Service Vercel",
    filePath: "vercel.json",
    category: "Deployment",
    diskPath: path.resolve(__dirname, "vercel.json"),
  },
  {
    id: "deployment-guide",
    title: "Panduan Vercel, Secrets & Domain fiitols.web.id",
    filePath: "DEPLOYMENT.md",
    category: "Deployment",
    diskPath: path.resolve(__dirname, "deploy/nextjs-vercel/DEPLOYMENT.md"),
  },
];

export async function createApp() {
  ensureLocalDirs();
  const app = express();
  app.set("trust proxy", true);
  app.use(securityHeadersMiddleware);

  // Rate limiting against brute-force, scraping & abuse
  const authLimiter = createRateLimiter({
    bucketName: "auth",
    windowMs: 60_000,
    maxRequests: 30,
    onLimitExceeded: (req) => {
      void recordAuditLog({
        action: "security.rate_limit.auth",
        ipHash: hashIpForAudit(getClientIp(req)),
        userAgent: req.headers["user-agent"],
        severity: "warn",
      });
    },
  });
  const buildLimiter = createRateLimiter({
    bucketName: "builds",
    windowMs: 60_000,
    maxRequests: 20,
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
    maxRequests: 50,
  });

  app.use("/api/auth", authLimiter);
  app.use("/api/builds/trigger", buildLimiter);
  app.use("/api/builds/upload-url", buildLimiter);
  app.use("/api/github", githubLimiter);

  // Strict origin CORS for allowed FiiTools domains
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    const allowedOrigins = new Set<string>([
      "https://fiitols.web.id",
      "https://www.fiitols.web.id",
      "http://localhost:3000",
    ]);
    if (process.env.APP_URL) {
      allowedOrigins.add(process.env.APP_URL);
    }
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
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

  app.use(express.json({ limit: "2mb" }));
  registerAuthRoutes(app);
  registerGitHubRoutes(app);
  registerSaasRoutes(app, async () => {
    const supabase = getServiceSupabase();
    if (supabase) {
      const { data } = await supabase.from("builds").select("status").limit(500);
      const list = data || [];
      return {
        totalBuilds: list.length,
        successBuilds: list.filter((b) => b.status === "success").length,
        activeBuilds: list.filter((b) => b.status === "queued" || b.status === "building").length,
      };
    }
    const local = readLocalBuilds();
    return {
      totalBuilds: local.length,
      successBuilds: local.filter((b) => b.status === "success").length,
      activeBuilds: local.filter((b) => b.status === "queued" || b.status === "building").length,
    };
  });

  // Helper for Vercel Services runtime binding (`api` -> `nextjs-vercel`)
  async function forwardToBoundNextjsService(
    req: Request,
    res: Response,
    targetPath: string
  ): Promise<boolean> {
    const boundBaseUrl = process.env.NEXTJS_VERCEL_URL;
    if (!boundBaseUrl) return false;

    const targetUrl = new URL(targetPath, boundBaseUrl);
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    const authHeader = req.headers.authorization;
    if (typeof authHeader === "string" && authHeader.length > 0) {
      headers.Authorization = authHeader;
    }

    const upstreamRes = await fetch(targetUrl, {
      method: req.method,
      headers,
      body:
        req.method === "GET" || req.method === "HEAD"
          ? undefined
          : JSON.stringify(req.body ?? {}),
    });

    const contentType = upstreamRes.headers.get("content-type") || "application/json";
    const text = await upstreamRes.text();
    res.status(upstreamRes.status).setHeader("Content-Type", contentType).send(text);
    return true;
  }

  // Public runtime capability status (booleans only, never exposes secrets)
  app.get("/api/config-status", async (req: Request, res: Response) => {
    if (await forwardToBoundNextjsService(req, res, "/api/config-status")) return;

    const sb = getSupabaseEnv();
    const gh = getGithubEnv();
    res.json({
      domain: "fiitols.web.id",
      supabaseConfigured: sb.hasServerSupabase,
      supabaseRealtimeConfigured: sb.hasRealtimeSupabase,
      githubActionsConfigured: gh.configured,
      publicSupabaseUrl: sb.hasRealtimeSupabase ? sb.url : null,
      publicSupabaseAnonKey: sb.hasRealtimeSupabase ? sb.anonKey : null,
    });
  });

  // List builds isolated strictly per authenticated tenant (Owner Admin sees all unless ?scope=mine)
  app.get("/api/builds", async (req: Request, res: Response) => {
    if (await forwardToBoundNextjsService(req, res, "/api/builds")) return;

    const session = resolveSaasSession(req);
    if (!session) {
      res.status(401).json({
        error: "Silakan login terlebih dahulu untuk melihat riwayat build APK Anda.",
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
      res.json({ builds: data || [], source: "supabase" });
      return;
    }

    const allBuilds = readLocalBuilds().sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
    const builds = isVerifiedOwner
      ? allBuilds
      : allBuilds.filter((b) => b.user_id === session.userId);
    res.json({ builds, source: "local" });
  });

  // Step 1: Generate User-Scoped Signed Upload URL
  app.post("/api/builds/upload-url", async (req: Request, res: Response) => {
    if (await forwardToBoundNextjsService(req, res, "/api/builds/upload-url")) return;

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
      res.status(400).json({ error: "Hanya file arsip .zip proyek Android yang diperbolehkan." });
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

    // Local preview Signed Upload URL (exercises the same client PUT progress flow)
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
    if (await forwardToBoundNextjsService(req, res, "/api/builds/trigger")) return;

    const session = resolveSaasSession(req);
    if (!session) {
      res.status(401).json({
        error: "Silakan masuk atau daftar akun terlebih dahulu untuk memulai kompilasi APK.",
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
    const sourceType =
      typeof req.body?.source_type === "string"
        ? req.body.source_type.trim().slice(0, 24)
        : "zip";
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

    // Enforce tenant path ownership (prevent cross-user path spoofing)
    const expectedPrefix = `uploads/${session.userId.replace(/[^a-f0-9-]/gi, "")}/`;
    if (!inputFilePath.startsWith(expectedPrefix)) {
      res.status(403).json({
        error: "Akses arsip ditolak: file unggahan bukan milik akun Anda.",
      });
      return;
    }

    const quota = await checkAndConsumeBuildQuota(session.userId);
    if (!quota.allowed) {
      res.status(402).json({ error: quota.reason || "Kuota build paket Anda telah habis." });
      return;
    }

    const supabase = getServiceSupabase();
    const gh = getGithubEnv();

    if (supabase) {
      const { data: buildRow, error: insertError } = await supabase
        .from("builds")
        .insert({
          user_id: session?.userId || null,
          user_email: session?.email || null,
          project_name: projectName,
          version_name: versionName,
          build_type: buildType,
          input_file_path: inputFilePath,
          status: "queued",
        })
        .select()
        .single();

      if (insertError || !buildRow) {
        res.status(500).json({
          error: insertError?.message || "Gagal menyimpan record build di Supabase.",
        });
        return;
      }

      if (!gh.configured) {
        const msg =
          "Record tercatat di Supabase (status queued), tetapi GITHUB_TOKEN / GITHUB_OWNER / GITHUB_REPO belum disetel untuk memicu runner GitHub Actions.";
        await supabase
          .from("builds")
          .update({ status: "failed", error_log: msg })
          .eq("id", buildRow.id);
        res.status(500).json({ error: msg });
        return;
      }

      const dispatchUrl = `https://api.github.com/repos/${encodeURIComponent(
        gh.owner
      )}/${encodeURIComponent(gh.repo)}/actions/workflows/${encodeURIComponent(
        gh.workflow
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
            error_log: `GitHub Actions dispatch gagal (${ghRes.status}): ${errText.slice(0, 500)}`,
          })
          .eq("id", buildRow.id);

        res.status(502).json({ error: `Gagal memicu GitHub Actions (${ghRes.status}).` });
        return;
      }

      broadcastSaasEvent("build:created", buildRow, "all", session.userId);
      res.status(201).json({ build: buildRow });
      return;
    }

    // Local preview persistence & genuine Zip archive validation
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
      status: inspection.valid && (inspection.hasGradleWrapper || inspection.hasBuildGradle) ? "queued" : "failed",
      error_log: [
        inspection.summary,
        inspection.hasGradleWrapper || inspection.hasBuildGradle
          ? "Mode Pratinjau Lokal: arsip siap dikirim ke runner GitHub Actions. Setel SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, dan GITHUB_TOKEN di Secrets untuk menjalankan kompilasi Gradle JDK 21 jarak jauh."
          : "Arsip tidak memiliki skrip gradlew maupun build.gradle(.kts) di dalam paket .zip, sehingga kompilasi Android Gradle tidak dapat dijalankan.",
      ].join("\n"),
      created_at: now,
      updated_at: now,
    };

    const existing = readLocalBuilds();
    writeLocalBuilds([record, ...existing.slice(0, 199)]);
    broadcastSaasEvent("build:created", record, "all", session.userId);

    res.status(201).json({ build: record, mode: "local" });
  });

  // Authenticated webhook callback from GitHub Actions runner
  app.post("/api/builds/callback", async (req: Request, res: Response) => {
    if (await forwardToBoundNextjsService(req, res, "/api/builds/callback")) return;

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
    broadcastSaasEvent("build:updated", builds[idx], "all", builds[idx].user_id || null);
    res.json({ ok: true });
  });

  // Authenticated artifact cleanup endpoint (called by Supabase pg_cron or admin automation)
  app.post("/api/builds/cleanup", async (req: Request, res: Response) => {
    if (await forwardToBoundNextjsService(req, res, "/api/builds/cleanup")) return;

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

  // Serve real generated blueprint files from explicit allowlist
  app.get("/api/blueprints", (_req: Request, res: Response) => {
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

  // Vite middleware in development or static dist/ in production
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: "spa",
    });

    // Prevent @vite/client from opening a doomed WebSocket on port 24678 behind reverse proxies
    app.get("/@vite/client", async (req: Request, res: Response, next) => {
      try {
        const result = await vite.transformRequest(req.originalUrl);
        if (result?.code) {
          const patched = result.code.replace(
            "transport.connect(createHMRHandler(handleMessage));",
            "/* HMR WebSocket disabled */"
          );
          res
            .status(200)
            .setHeader("Content-Type", "application/javascript; charset=utf-8")
            .send(patched);
          return;
        }
      } catch {
        // Fallback to Vite middleware if transform fails
      }
      next();
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distDir, "index.html"));
    });
  }

  return app;
}

export const appPromise = createApp();

async function startServer() {
  const app = await appPromise;
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`FiiTools server aktif di http://localhost:${PORT}`);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  startServer().catch((err) => {
    console.error("Gagal menjalankan server FiiTools:", err);
    process.exit(1);
  });
}
