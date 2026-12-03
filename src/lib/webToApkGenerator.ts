import JSZip from "jszip";
import type { BuildType } from "../types/build";
import type { ValidationCheck } from "./projectValidator";

export type WebSourceMode = "url" | "github" | "html" | "zip";
export type ScreenOrientation = "sensor" | "portrait" | "landscape";
export type DetectedProjectKind = "static" | "node-web" | "android-gradle";
export type WebViewUserAgentMode = "mobile" | "desktop" | "custom";
export type StatusBarIconStyle = "dark" | "light";

export interface WebViewFeaturesConfig {
  fullscreen: boolean;
  pullToRefresh: boolean;
  backNavigation: boolean;
  fileUpload: boolean;
  openExternalLinksExternally: boolean;
  enableZoom?: boolean;
  offlineCacheMode?: boolean;
  keepScreenOn?: boolean;
  blockScreenshots?: boolean;
  userAgentMode?: WebViewUserAgentMode;
  customUserAgent?: string;
}

export interface AndroidPermissionsConfig {
  camera: boolean;
  location: boolean;
  microphone: boolean;
  storage: boolean;
  notifications?: boolean;
  vibrate?: boolean;
}

export interface WebToApkConfig {
  sourceMode: WebSourceMode;
  websiteUrl: string;
  htmlCode: string;
  websiteZipFile: File | null;
  targetSubfolder?: string;
  entryFile: string;
  appName: string;
  packageId: string;
  versionName: string;
  versionCode: number;
  buildType: BuildType;
  createRelease: boolean;
  iconFile: File | null;
  orientation: ScreenOrientation;
  minSdk?: 24 | 26 | 29;
  deepLinkScheme?: string;
  themeColor?: string;
  statusBarStyle?: StatusBarIconStyle;
  enableSplashScreen?: boolean;
  features: WebViewFeaturesConfig;
  permissions: AndroidPermissionsConfig;
}

export interface ZipAnalysisResult {
  valid: boolean;
  error: string | null;
  warnings: string[];
  checks: ValidationCheck[];
  suggestedRedirectMode?: "console" | null;
  projectKind: DetectedProjectKind;
  frameworkHint: string;
  prebuiltOutputDir: string | null;
  hasBackendRoutes: boolean;
  entryFile: string | null;
  htmlCandidates: string[];
  strippedRootFolder: string | null;
  totalFiles: number;
  totalUncompressedBytes: number;
  breakdown: {
    html: number;
    css: number;
    js: number;
    media: number;
    other: number;
  };
  samplePaths: string[];
}

const JAVA_KOTLIN_KEYWORDS = new Set([
  "abstract", "as", "assert", "boolean", "break", "byte", "case", "catch", "char",
  "class", "const", "continue", "default", "do", "double", "else", "enum", "extends",
  "false", "final", "finally", "float", "for", "fun", "goto", "if", "implements",
  "import", "in", "instanceof", "int", "interface", "is", "long", "native", "new",
  "null", "object", "package", "private", "protected", "public", "return", "short",
  "static", "strictfp", "super", "switch", "synchronized", "this", "throw", "throws",
  "transient", "true", "try", "typealias", "typeof", "val", "var", "void",
  "volatile", "when", "while",
]);

const SYSTEM_JUNK_BASENAMES = new Set([
  ".ds_store",
  "thumbs.db",
  "desktop.ini",
  "__macosx",
]);

export const DEFAULT_HTML_TEMPLATE = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>Aplikasi Web Saya</title>
  <style>
    :root {
      color-scheme: light;
      --bg: #f4f5f7;
      --card: #ffffff;
      --ink: #111216;
      --muted: #5a606e;
      --accent: #b91c1c;
      --border: #e2e4ea;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: system-ui, -apple-system, sans-serif;
      background: var(--bg);
      color: var(--ink);
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }
    .card {
      width: 100%;
      max-width: 420px;
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 20px;
      padding: 24px;
      box-shadow: 0 8px 24px rgba(17, 18, 22, 0.06);
    }
    .tag {
      display: inline-block;
      font-size: 12px;
      font-weight: 700;
      color: var(--accent);
      margin-bottom: 10px;
    }
    h1 { font-size: 22px; line-height: 1.25; margin-bottom: 10px; }
    p { font-size: 14px; line-height: 1.6; color: var(--muted); margin-bottom: 18px; }
    .btn {
      width: 100%;
      border: 0;
      border-radius: 12px;
      background: var(--accent);
      color: #fff;
      font-size: 14px;
      font-weight: 600;
      padding: 13px 16px;
      cursor: pointer;
    }
    .counter {
      margin-top: 14px;
      text-align: center;
      font-size: 13px;
      color: var(--muted);
    }
  </style>
</head>
<body>
  <main class="card">
    <span class="tag">FiiTools WebView Ready</span>
    <h1>Halo dari Aplikasi Android Anda!</h1>
    <p>Halaman HTML ini berjalan di dalam aplikasi Android dengan dukungan penuh JavaScript, Pull-to-Refresh, dan tombol Back.</p>
    <button class="btn" id="tapBtn">Uji Interaksi Tombol</button>
    <div class="counter" id="counter">Belum diklik</div>
  </main>
  <script>
    let count = 0;
    const btn = document.getElementById("tapBtn");
    const out = document.getElementById("counter");
    btn.addEventListener("click", () => {
      count += 1;
      out.textContent = "Tombol ditekan " + count + " kali";
    });
  </script>
</body>
</html>
`;

export function validateWebsiteUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return "URL Website wajib diisi (contoh: https://fiidownloaders.my.id).";
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return "URL harus menggunakan protokol https:// atau http://.";
    }
    if (!parsed.hostname || parsed.hostname.length < 3 || !parsed.hostname.includes(".")) {
      return "Hostname URL tidak valid (contoh: https://domainanda.com).";
    }
    return null;
  } catch {
    return "Format URL tidak valid. Pastikan diawali https:// atau http://.";
  }
}

export function suggestPackageId(appName: string): string {
  const cleaned = appName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 24);
  let slug = cleaned || "webapp";
  if (/^[0-9]/.test(slug) || JAVA_KOTLIN_KEYWORDS.has(slug)) {
    slug = `app${slug}`;
  }
  return `id.web.fiitools.${slug}`;
}

export function validatePackageId(packageId: string): string | null {
  const trimmed = packageId.trim();
  if (!trimmed) {
    return "Package ID wajib diisi (contoh: com.perusahaan.aplikasi).";
  }
  if (trimmed.length > 100) {
    return "Package ID maksimal 100 karakter.";
  }
  const segments = trimmed.split(".");
  if (segments.length < 2) {
    return "Package ID minimal terdiri dari 2 segmen yang dipisahkan titik (contoh: com.namaapp.android).";
  }
  for (const seg of segments) {
    if (!/^[a-z][a-z0-9_]*$/.test(seg)) {
      return `Segmen "${seg}" tidak valid. Gunakan huruf kecil, angka, atau underscore dan harus diawali huruf kecil.`;
    }
    if (JAVA_KOTLIN_KEYWORDS.has(seg)) {
      return `Segmen "${seg}" merupakan kata kunci terlarang Java/Kotlin. Ganti dengan kata lain (misal: ${seg}app).`;
    }
  }
  return null;
}

export function validateAppName(appName: string): string | null {
  const trimmed = appName.trim();
  if (trimmed.length < 2 || trimmed.length > 50) {
    return "Nama Aplikasi harus 2 hingga 50 karakter.";
  }
  return null;
}

export function validateVersionName(versionName: string): string | null {
  const trimmed = versionName.trim();
  if (!/^[a-zA-Z0-9._\-]{1,32}$/.test(trimmed)) {
    return "Version Name tidak valid (gunakan format seperti 1.0.0 atau 2.1.0-beta).";
  }
  return null;
}

export function sanitizeCiProjectName(appName: string): string {
  const cleaned = appName
    .trim()
    .replace(/[^a-zA-Z0-9._\-\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 64);
  if (cleaned.length >= 2) {
    return cleaned;
  }
  return "FiiToolsWebApp";
}

function escapeAndroidXmlText(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, '\\"')
    .replace(/'/g, "\\'")
    .replace(/\r?\n/g, " ");
}

function escapeKotlinString(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\$/g, "\\$")
    .replace(/\r?\n/g, " ");
}

const IGNORED_WEB_BLOAT_DIRS = new Set([
  "node_modules",
  ".git",
  ".gradle",
  ".cxx",
  ".next",
  ".nuxt",
  ".svelte-kit",
  ".cache",
  "coverage",
  "__macosx",
]);

const BUNDLED_BINARY_EXCLUDE_RE = /\.(apk|aab|ipa|exe|msi|dmg|appimage)$/i;

function isIgnoredSystemZipEntry(normalizedPath: string): boolean {
  const parts = normalizedPath.split("/").filter(Boolean);
  if (parts.length === 0) return true;
  if (parts.some((seg) => IGNORED_WEB_BLOAT_DIRS.has(seg.toLowerCase()))) return true;
  const last = parts[parts.length - 1].toLowerCase();
  if (SYSTEM_JUNK_BASENAMES.has(last)) return true;
  if (BUNDLED_BINARY_EXCLUDE_RE.test(last)) return true;
  return false;
}

function normalizeAndValidateZipEntry(rawName: string): {
  ok: boolean;
  normalized: string;
  reason?: string;
} {
  if (rawName.includes("\\")) {
    return {
      ok: false,
      normalized: rawName,
      reason: `Path mengandung backslash tidak aman: ${rawName}`,
    };
  }
  const normalized = rawName.replace(/^\/+/, "");
  const parts = normalized.split("/");
  if (parts.some((p) => p === "..") || rawName.startsWith("/")) {
    return {
      ok: false,
      normalized,
      reason: `Potensi Zip-Slip path traversal terdeteksi pada: ${rawName}`,
    };
  }
  return { ok: true, normalized };
}

function detectFrameworkFromPackageJson(pkgText: string): {
  hasBuildScript: boolean;
  label: string;
} {
  try {
    const pkg = JSON.parse(pkgText) as {
      scripts?: Record<string, string>;
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const allDeps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
    const hasBuildScript = Boolean(pkg.scripts && typeof pkg.scripts.build === "string");

    if (allDeps.next) return { hasBuildScript, label: "Next.js" };
    if (allDeps.vite && allDeps.react) return { hasBuildScript, label: "Vite + React" };
    if (allDeps.vite && allDeps.vue) return { hasBuildScript, label: "Vite + Vue" };
    if (allDeps.vite) return { hasBuildScript, label: "Vite" };
    if (allDeps.astro) return { hasBuildScript, label: "Astro" };
    if (allDeps["react-scripts"]) return { hasBuildScript, label: "Create React App" };
    if (allDeps.svelte || allDeps["@sveltejs/kit"]) return { hasBuildScript, label: "Svelte" };
    return { hasBuildScript, label: "Node.js Web App" };
  } catch {
    return { hasBuildScript: false, label: "Node.js Web App" };
  }
}

export async function analyzeWebsiteZip(
  file: File,
  targetSubfolder?: string,
  maxZipMb?: number
): Promise<ZipAnalysisResult> {
  const emptyFail = (
    error: string,
    check: ValidationCheck,
    options?: {
      warnings?: string[];
      suggestedRedirectMode?: "console" | null;
      projectKind?: DetectedProjectKind;
    }
  ): ZipAnalysisResult => ({
    valid: false,
    error,
    warnings: options?.warnings || [],
    checks: [check],
    suggestedRedirectMode: options?.suggestedRedirectMode || null,
    projectKind: options?.projectKind || "static",
    frameworkHint: "Tidak siap build",
    prebuiltOutputDir: null,
    hasBackendRoutes: false,
    entryFile: null,
    htmlCandidates: [],
    strippedRootFolder: null,
    totalFiles: 0,
    totalUncompressedBytes: 0,
    breakdown: { html: 0, css: 0, js: 0, media: 0, other: 0 },
    samplePaths: [],
  });

  try {
    const zip = await JSZip.loadAsync(file);
    const entries = Object.values(zip.files);

    const fileItems: Array<{ normalized: string; size: number; compressedSize: number; entry: JSZip.JSZipObject }> = [];
    const warnings: string[] = [];
    const checks: ValidationCheck[] = [];
    let skippedBloatCount = 0;
    let keptCompressedBytes = 0;

    for (const entry of entries) {
      if (entry.dir) continue;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const rawEntryName = ((entry as any).unsafeOriginalName as string | undefined) || entry.name;
      const checked = normalizeAndValidateZipEntry(rawEntryName);
      if (!checked.ok) {
        return emptyFail(checked.reason || "Struktur path arsip .zip tidak aman.", {
          id: "zip-slip",
          label: "Keamanan Path ZIP",
          severity: "error",
          message: checked.reason || "Arsip mengandung karakter path berbahaya.",
          solution:
            "Kompres ulang folder website secara langsung tanpa path relatif '..' atau backslash (\\).",
        });
      }
      if (isIgnoredSystemZipEntry(checked.normalized)) {
        skippedBloatCount += 1;
        continue;
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const internalData = (entry as any)._data;
      const uncompressedSize =
        typeof internalData?.uncompressedSize === "number" ? internalData.uncompressedSize : 0;
      const compressedSize =
        typeof internalData?.compressedSize === "number" ? internalData.compressedSize : 0;
      keptCompressedBytes += compressedSize > 0 ? compressedSize : Math.round(uncompressedSize * 0.45);

      fileItems.push({
        normalized: checked.normalized,
        size: uncompressedSize,
        compressedSize,
        entry,
      });
    }

    if (fileItems.length === 0) {
      return emptyFail("Arsip .zip kosong atau tidak memuat file website yang valid.", {
        id: "zip-empty",
        label: "Isi Arsip Website",
        severity: "error",
        message: "Tidak ditemukan file website di dalam arsip (arsip kosong atau hanya berisi node_modules/file sistem).",
        solution: "Pastikan arsip .zip berisi file index.html atau source proyek web (package.json + src/).",
      });
    }

    if (skippedBloatCount > 0) {
      checks.push({
        id: "bloat-pruned",
        label: "Filter Otomatis node_modules & Cache",
        severity: "pass",
        message: `${skippedBloatCount.toLocaleString("id-ID")} berkas dependensi/cache (node_modules/, .git/, .cache/) otomatis diabaikan & tidak diunggah ke server.`,
      });
    }

    // Check plan ZIP size limit against effective source size after excluding node_modules/.git/caches
    const limitMb = maxZipMb || 200;
    const rawSizeMb = file.size / (1024 * 1024);
    const effectiveBytes =
      skippedBloatCount > 0 && keptCompressedBytes > 0
        ? Math.min(file.size, keptCompressedBytes + 65536)
        : file.size;
    const effectiveSizeMb = effectiveBytes / (1024 * 1024);

    if (effectiveBytes > limitMb * 1024 * 1024) {
      return emptyFail(
        `Ukuran arsip sumber bersih (${effectiveSizeMb.toFixed(1)} MB) melebihi batas paket Anda (${limitMb} MB).`,
        {
          id: "size-over-limit",
          label: "Ukuran Arsip & Kuota Paket",
          severity: "error",
          message: `Ukuran sumber bersih ${effectiveSizeMb.toFixed(1)} MB masih melebihi batas unggahan paket saat ini (${limitMb} MB).`,
          solution:
            "Kompres aset video/gambar besar di dalam proyek web Anda atau upgrade ke paket dengan kuota lebih besar.",
        }
      );
    }

    // Auto-detect single wrapping root directory (e.g. dist/, owner-repo-sha/, site/)
    let strippedRootFolder: string | null = null;
    const firstSegments = new Set<string>();
    let allInSubdir = true;

    for (const item of fileItems) {
      const idx = item.normalized.indexOf("/");
      if (idx <= 0) {
        allInSubdir = false;
        break;
      }
      firstSegments.add(item.normalized.slice(0, idx));
    }

    if (allInSubdir && firstSegments.size === 1) {
      strippedRootFolder = Array.from(firstSegments)[0];
    }

    const cleanSubfolder = (targetSubfolder || "")
      .trim()
      .replace(/\\/g, "/")
      .replace(/^\/+|\/+$/g, "");
    const subfolderPrefix = cleanSubfolder ? `${cleanSubfolder}/` : "";

    const rawStrippedItems = fileItems.map((item) => ({
      path: strippedRootFolder
        ? item.normalized.slice(strippedRootFolder.length + 1)
        : item.normalized,
      size: item.size,
      entry: item.entry,
    }));

    const strippedItems = subfolderPrefix
      ? rawStrippedItems
          .filter((item) => item.path.startsWith(subfolderPrefix))
          .map((item) => ({
            ...item,
            path: item.path.slice(subfolderPrefix.length),
          }))
      : rawStrippedItems;

    if (strippedItems.length === 0) {
      const msg = cleanSubfolder
        ? `Folder "${cleanSubfolder}" kosong atau tidak ditemukan di dalam arsip.`
        : "Arsip .zip kosong atau tidak memuat file website yang valid.";
      return emptyFail(msg, {
        id: "missing-subfolder",
        label: "Folder Target Website",
        severity: "error",
        message: msg,
        solution: "Pilih folder root atau subfolder yang memuat index.html maupun package.json proyek web Anda.",
      });
    }

    checks.push({
      id: "zip-integrity",
      label: "Integritas & Keamanan ZIP",
      severity: "pass",
      message:
        skippedBloatCount > 0 && rawSizeMb > effectiveSizeMb + 0.5
          ? `${strippedItems.length} berkas web siap diproses (~${effectiveSizeMb.toFixed(2)} MB sumber bersih dari ${rawSizeMb.toFixed(1)} MB mentah, bebas Zip-Slip).`
          : `${strippedItems.length} berkas berhasil dipindai (${effectiveSizeMb.toFixed(2)} MB, bebas Zip-Slip).`,
    });

    const breakdown = { html: 0, css: 0, js: 0, media: 0, other: 0 };
    let totalUncompressedBytes = 0;
    const htmlCandidates: string[] = [];

    for (const item of strippedItems) {
      totalUncompressedBytes += item.size;
      const lower = item.path.toLowerCase();
      if (lower.endsWith(".html") || lower.endsWith(".htm")) {
        breakdown.html += 1;
        htmlCandidates.push(item.path);
      } else if (lower.endsWith(".css")) {
        breakdown.css += 1;
      } else if (lower.endsWith(".js") || lower.endsWith(".mjs")) {
        breakdown.js += 1;
      } else if (/\.(png|jpe?g|webp|gif|svg|ico|woff2?|ttf|otf|mp3|mp4|webm|ogg)$/.test(lower)) {
        breakdown.media += 1;
      } else {
        breakdown.other += 1;
      }
    }

    const hasGradle = strippedItems.some((i) => {
      const lower = i.path.toLowerCase();
      return (
        lower === "build.gradle" ||
        lower === "build.gradle.kts" ||
        lower.endsWith("/build.gradle") ||
        lower.endsWith("/build.gradle.kts")
      );
    });
    const hasAndroidManifest = strippedItems.some((i) =>
      i.path.toLowerCase().endsWith("androidmanifest.xml")
    );

    const pkgEntry = strippedItems.find((i) => i.path === "package.json");
    const hasBackendRoutes = strippedItems.some(
      (i) =>
        i.path === "server.ts" ||
        i.path === "server.js" ||
        /^src\/app\/api\//.test(i.path) ||
        /^app\/api\//.test(i.path) ||
        /^pages\/api\//.test(i.path)
    );

    // Detect Android Gradle native project mistakenly uploaded into Web ke .APK
    if (hasGradle && hasAndroidManifest && !pkgEntry && breakdown.html === 0) {
      return emptyFail(
        "Arsip ini adalah proyek Android Studio Gradle native (bukan website HTML/Vite/React).",
        {
          id: "wrong-menu-android",
          label: "Jenis Proyek Tidak Sesuai Mode Web ke .APK",
          severity: "error",
          message:
            "Terdeteksi file Gradle Android (build.gradle) dan AndroidManifest.xml tanpa kode website. Menu 'Web ke .APK' membungkus proyek web/HTML, bukan mengompilasi ulang source Android native.",
          solution:
            "Pindahkan arsip ini ke Menu 01: 'Build File .APK Langsung' agar Gradle Android proyek Anda langsung dikompilasi menjadi APK.",
        },
        { suggestedRedirectMode: "console", projectKind: "android-gradle" }
      );
    }

    if (hasGradle) {
      warnings.push(
        "Arsip ini juga memuat file build.gradle Android. Jika Anda ingin mengompilasi proyek Android native secara langsung, gunakan menu Build File .APK Langsung."
      );
    }

    // Check if pre-built static output exists (dist/index.html, out/index.html, build/index.html)
    let prebuiltOutputDir: string | null = null;
    for (const dir of ["dist", "out", "build"]) {
      const candidate = strippedItems.find((i) => i.path === `${dir}/index.html`);
      if (candidate) {
        const htmlTxt = await candidate.entry.async("text");
        if (!/\/src\/(?:main|index)\.(tsx|ts|jsx|vue)/i.test(htmlTxt)) {
          prebuiltOutputDir = dir;
          break;
        }
      }
    }

    // Check root index.html for raw uncompiled Vite/TSX script tags
    const rootIndexEntry = strippedItems.find((i) => i.path === "index.html");
    let rootIndexRawSource = false;
    if (rootIndexEntry) {
      const rootHtmlTxt = await rootIndexEntry.entry.async("text");
      if (
        /\/src\/[^"']+\.(tsx|ts|jsx|vue|svelte)/i.test(rootHtmlTxt) ||
        rootHtmlTxt.includes("@vite/client")
      ) {
        rootIndexRawSource = true;
      }
    }

    if (pkgEntry) {
      const pkgTxt = await pkgEntry.entry.async("text");
      const fw = detectFrameworkFromPackageJson(pkgTxt);

      if (prebuiltOutputDir) {
        const msg = `Folder hasil build "${prebuiltOutputDir}/" sudah tersedia dan akan langsung dipaketkan ke dalam APK (cepat & tanpa instalasi Node).`;
        warnings.push(msg);
        checks.push({
          id: "prebuilt-dist",
          label: `Output Statis ${fw.label}`,
          severity: "pass",
          message: msg,
        });
        return {
          valid: true,
          error: null,
          warnings,
          checks,
          suggestedRedirectMode: null,
          projectKind: "static",
          frameworkHint: `${fw.label} (Pre-built ${prebuiltOutputDir}/)`,
          prebuiltOutputDir,
          hasBackendRoutes,
          entryFile: "index.html",
          htmlCandidates: ["index.html"],
          strippedRootFolder,
          totalFiles: strippedItems.length,
          totalUncompressedBytes,
          breakdown,
          samplePaths: strippedItems
            .filter((i) => i.path.startsWith(`${prebuiltOutputDir}/`))
            .slice(0, 30)
            .map((i) => i.path),
        };
      }

      if (fw.hasBuildScript) {
        if (hasBackendRoutes) {
          const warnMsg = `Proyek ${fw.label} ini memiliki rute server/API backend (server.ts / api/). APK statis tidak menjalankan server Node.js internal; jika website sudah online, gunakan 'Opsi 1: URL Website Live' agar semua fitur API berjalan 100%.`;
          warnings.push(warnMsg);
          checks.push({
            id: "backend-routes-warn",
            label: "Rute Backend / Server API Terdeteksi",
            severity: "warn",
            message: warnMsg,
            solution:
              "Deploy backend/website Anda ke hosting/Vercel lalu masukkan URL live-nya di Opsi 1 (URL Website Live), atau pastikan seluruh fitur berjalan di sisi klien (SPA statis).",
          });
        } else {
          const infoMsg = `Proyek sumber ${fw.label} siap dikompilasi otomatis ("npm install && npm run build") di runner Node 22 CI agar tidak terjadi layar putih.`;
          warnings.push(infoMsg);
          checks.push({
            id: "node-autobuild",
            label: `Auto-Build ${fw.label}`,
            severity: "pass",
            message: infoMsg,
          });
        }

        return {
          valid: true,
          error: null,
          warnings,
          checks,
          suggestedRedirectMode: null,
          projectKind: "node-web",
          frameworkHint: `${fw.label} (Auto-Build CI)`,
          prebuiltOutputDir: null,
          hasBackendRoutes,
          entryFile: "index.html",
          htmlCandidates: htmlCandidates.length > 0 ? htmlCandidates : ["index.html"],
          strippedRootFolder,
          totalFiles: strippedItems.length,
          totalUncompressedBytes,
          breakdown,
          samplePaths: strippedItems.slice(0, 30).map((i) => i.path),
        };
      }

      if (rootIndexRawSource || breakdown.html === 0) {
        return emptyFail(
          `Proyek ${fw.label} tidak memiliki script "build" di package.json dan belum memiliki folder hasil build (dist/ / build/ / out/).`,
          {
            id: "missing-build-script",
            label: "Script Build di package.json",
            severity: "error",
            message: `Ditemukan package.json (${fw.label}), tetapi tidak ada perintah "scripts.build" dan tidak ada folder dist/index.html yang siap pakai. Runner CI membutuhkan "npm run build" untuk menghasilkan halaman HTML statis.`,
            solution:
              'Tambahkan script `"build": "vite build"` (atau command build framework Anda) ke dalam `package.json`, atau jalankan build secara lokal lalu kompres folder `dist/` menjadi .zip.',
          },
          { projectKind: "node-web" }
        );
      }
    }

    if (rootIndexRawSource && !pkgEntry) {
      return emptyFail(
        "File index.html merujuk skrip mentah TSX/JSX (/src/main.tsx) tanpa package.json untuk dikompilasi.",
        {
          id: "raw-tsx-no-pkg",
          label: "Kode Mentah Vite/React Tanpa package.json",
          severity: "error",
          message:
            "File index.html Anda memuat skrip pengembangan mentah (/src/main.tsx / @vite/client) tanpa file package.json, sehingga browser WebView Android tidak dapat mengeksekusinya dan akan menampilkan layar putih.",
          solution:
            "Sertakan package.json lengkap proyek agar FiiTools mengompilasinya otomatis, atau jalankan 'npm run build' di komputer Anda lalu unggah isi folder 'dist/' sebagai .zip.",
        }
      );
    }

    // Standard static HTML website
    let entryFile: string | null = null;
    const exactIndex = strippedItems.find((i) => i.path === "index.html");
    if (exactIndex) {
      entryFile = "index.html";
      checks.push({
        id: "entry-html-ok",
        label: "Halaman Utama (index.html)",
        severity: "pass",
        message: "Ditemukan index.html di root arsip sebagai halaman pembuka WebView.",
      });
    } else {
      const ciIndex = strippedItems.find((i) => i.path.toLowerCase() === "index.html");
      if (ciIndex) {
        entryFile = ciIndex.path;
        const msg = `Ditemukan "${ciIndex.path}" dengan huruf kapital. Disarankan menggunakan "index.html" huruf kecil agar tautan relatif konsisten.`;
        warnings.push(msg);
        checks.push({
          id: "entry-html-case",
          label: "Penamaan File Utama",
          severity: "warn",
          message: msg,
          solution: `Ubah nama file "${ciIndex.path}" menjadi "index.html" huruf kecil.`,
        });
      } else {
        const rootHtmls = htmlCandidates.filter((p) => !p.includes("/"));
        if (rootHtmls.length > 0) {
          entryFile = rootHtmls[0];
          const msg = `"index.html" tidak ditemukan di root arsip. Entry point otomatis diarahkan ke "${entryFile}".`;
          warnings.push(msg);
          checks.push({
            id: "entry-html-alt",
            label: "Halaman Pembuka Alternatif",
            severity: "warn",
            message: msg,
            solution: "Anda dapat memilih file HTML lain pada dropdown 'Halaman Awal (Entry Point)' di bawah.",
          });
        } else if (htmlCandidates.length > 0) {
          entryFile = htmlCandidates[0];
          const msg = `"index.html" tidak ditemukan di root arsip. Entry point menggunakan "${entryFile}".`;
          warnings.push(msg);
          checks.push({
            id: "entry-html-nested",
            label: "Lokasi index.html di Subfolder",
            severity: "warn",
            message: msg,
            solution: "Pilih subfolder proyek yang benar agar asset CSS/JS relatif termuat akurat.",
          });
        }
      }
    }

    if (!entryFile) {
      return emptyFail(
        "Tidak ditemukan file .html (index.html) maupun package.json proyek web di dalam arsip.",
        {
          id: "missing-html-and-pkg",
          label: "File Entry Website (.html / package.json)",
          severity: "error",
          message:
            "Arsip .zip ini tidak memiliki file index.html maupun package.json, sehingga tidak ada halaman yang bisa ditampilkan di aplikasi Android.",
          solution:
            "Pastikan arsip .zip berisi file index.html pada root folder (atau package.json lengkap untuk proyek React/Vite/Next).",
        }
      );
    }

    return {
      valid: true,
      error: null,
      warnings,
      checks,
      suggestedRedirectMode: null,
      projectKind: hasGradle ? "android-gradle" : "static",
      frameworkHint: "Website Statis (HTML/CSS/JS)",
      prebuiltOutputDir: null,
      hasBackendRoutes,
      entryFile,
      htmlCandidates,
      strippedRootFolder,
      totalFiles: strippedItems.length,
      totalUncompressedBytes,
      breakdown,
      samplePaths: strippedItems.slice(0, 30).map((i) => i.path),
    };
  } catch (err) {
    const errMsg =
      err instanceof Error
        ? `Gagal membaca file .zip: ${err.message}`
        : "File .zip korup atau tidak valid.";
    return emptyFail(errMsg, {
      id: "zip-unreadable",
      label: "Pembacaan Arsip ZIP",
      severity: "error",
      message: errMsg,
      solution: "Kompres ulang folder website ke format .zip standar tanpa kata sandi.",
    });
  }
}

export function analyzeLiveUrlForWebToApk(rawUrl: string): {
  canBuild: boolean;
  status: "ready" | "warning" | "blocked";
  summary: string;
  checks: ValidationCheck[];
} {
  const err = validateWebsiteUrl(rawUrl);
  if (err) {
    return {
      canBuild: false,
      status: "blocked",
      summary: err,
      checks: [
        {
          id: "url-format",
          label: "Validasi URL Website",
          severity: "error",
          message: err,
          solution: "Masukkan URL website publik lengkap dengan awalan https:// (misal https://domainanda.com).",
        },
      ],
    };
  }

  const parsed = new URL(rawUrl.trim());
  const host = parsed.hostname.toLowerCase();
  const isLocalHost =
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "0.0.0.0" ||
    /^192\.168\./.test(host) ||
    /^10\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host);

  const checks: ValidationCheck[] = [];

  if (isLocalHost) {
    checks.push({
      id: "url-local-ip",
      label: "Aksesibilitas Jaringan Ponsel",
      severity: "warn",
      message: `URL mengarah ke alamat lokal/LAN (${host}). Aplikasi APK hanya dapat membuka URL ini bila HP terhubung ke jaringan Wi-Fi/host yang sama dan gagal dibuka oleh pengguna luar.`,
      solution: "Deploy website Anda ke domain HTTPS publik agar APK dapat diakses dari mana saja.",
    });
  } else {
    checks.push({
      id: "url-public-ok",
      label: "Hostname Publik Valid",
      severity: "pass",
      message: `Domain "${parsed.hostname}" siap dimuat dengan hardware-accelerated WebView & Cookie Session.`,
    });
  }

  if (parsed.protocol === "http:") {
    checks.push({
      id: "url-http-warn",
      label: "Protokol HTTP (Cleartext)",
      severity: "warn",
      message:
        "URL memakai protokol http:// tanpa enkripsi TLS. FiiTools mengaktifkan dukungan cleartext, namun beberapa API web modern (Kamera, GPS, Login OAuth) mewajibkan HTTPS.",
      solution: "Gunakan alamat https:// jika website Anda sudah memiliki sertifikat SSL.",
    });
  } else {
    checks.push({
      id: "url-https-ok",
      label: "Enkripsi HTTPS & App Links",
      severity: "pass",
      message: "Protokol HTTPS terdeteksi; mendukung penuh OAuth, unduhan Blob, GPS, dan Deep Linking.",
    });
  }

  const hasWarn = checks.some((c) => c.severity === "warn");
  return {
    canBuild: true,
    status: hasWarn ? "warning" : "ready",
    summary: hasWarn
      ? "URL dapat dibungkus menjadi APK dengan catatan aksesibilitas/keamanan di bawah."
      : "URL website valid dan siap dikompilasi menjadi aplikasi Android .APK.",
    checks,
  };
}

export function analyzeHtmlCodeForWebToApk(htmlCode: string): {
  canBuild: boolean;
  status: "ready" | "warning" | "blocked";
  summary: string;
  checks: ValidationCheck[];
} {
  const trimmed = htmlCode.trim();
  if (!trimmed) {
    return {
      canBuild: false,
      status: "blocked",
      summary: "Kode HTML masih kosong.",
      checks: [
        {
          id: "html-empty",
          label: "Konten HTML",
          severity: "error",
          message: "Editor HTML kosong sehingga halaman awal WebView Android tidak memiliki konten.",
          solution: "Ketik kode HTML Anda, klik 'Template Contoh', atau unggah file .html dari komputer.",
        },
      ],
    };
  }

  if (/<\?php\b/i.test(trimmed)) {
    return {
      canBuild: false,
      status: "blocked",
      summary: "Kode PHP tidak dapat dijalankan secara offline di dalam WebView Android.",
      checks: [
        {
          id: "html-php-blocked",
          label: "Sintaks Server PHP Terdeteksi",
          severity: "error",
          message:
            "Terdeteksi tag `<?php ... ?>` di editor HTML. Android WebView hanya menjalankan HTML/CSS/JavaScript di sisi perangkat, bukan interpreter PHP server.",
          solution:
            "Upload website PHP Anda ke server/hosting terlebih dahulu, lalu masukkan URL live-nya melalui 'Opsi 1: URL Website Live'.",
        },
      ],
    };
  }

  if (/^\s*import\s+[\w*{}\s,]+\s+from\s+['"]react['"]/m.test(trimmed)) {
    return {
      canBuild: false,
      status: "blocked",
      summary: "Kode mentah React JSX/TSX harus dikompilasi terlebih dahulu.",
      checks: [
        {
          id: "html-raw-jsx",
          label: "Kode Sumber React/TypeScript Mentah",
          severity: "error",
          message:
            "Anda menempelkan modul React ES (`import ... from 'react'`) langsung ke Mode HTML. Browser WebView tidak dapat menjalankan sintaks JSX mentah tanpa bundler.",
          solution:
            "Gunakan 'Opsi 4: Mode FILE.ZIP' atau 'Opsi 2: Hubungkan GitHub' agar runner Node 22 mengompilasi proyek React Anda.",
        },
      ],
    };
  }

  const hasViewport = /name=["']viewport["']/i.test(trimmed);
  const checks: ValidationCheck[] = [
    {
      id: "html-structure-ok",
      label: "Berkas HTML Siap WebView",
      severity: "pass",
      message: `${trimmed.length.toLocaleString("id-ID")} karakter HTML siap dibundel ke assets/www/index.html.`,
    },
  ];
  if (!hasViewport) {
    checks.push({
      id: "html-no-viewport",
      label: "Tag Meta Viewport Mobile",
      severity: "warn",
      message: "Tag `<meta name=\"viewport\">` belum terdeteksi; tampilan di layar HP mungkin terlihat terlalu kecil.",
      solution:
        'Tambahkan `<meta name="viewport" content="width=device-width, initial-scale=1.0">` di dalam `<head>`.',
    });
  }

  return {
    canBuild: true,
    status: hasViewport ? "ready" : "warning",
    summary: hasViewport
      ? "Kode HTML siap dikemas menjadi aplikasi Android offline."
      : "Kode HTML siap dikemas dengan saran penambahan meta viewport mobile.",
    checks,
  };
}

async function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Berkas gambar ikon tidak dapat dirender."));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error("Gagal membaca berkas ikon."));
    reader.readAsDataURL(file);
  });
}

function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("Gagal mengonversi ikon menjadi PNG."));
        return;
      }
      blob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)), reject);
    }, "image/png");
  });
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export async function renderDefaultIconPreviewDataUrl(appName: string): Promise<string> {
  const canvas = document.createElement("canvas");
  canvas.width = 192;
  canvas.height = 192;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  const words = appName.trim().split(/\s+/).filter(Boolean);
  const initials =
    words.length >= 2
      ? `${words[0][0]}${words[1][0]}`.toUpperCase()
      : (words[0]?.slice(0, 2) || "FT").toUpperCase();

  ctx.clearRect(0, 0, 192, 192);
  drawRoundedRectPath(ctx, 8, 8, 176, 176, 40);
  const grad = ctx.createLinearGradient(0, 0, 192, 192);
  grad.addColorStop(0, "#111216");
  grad.addColorStop(1, "#b91c1c");
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.font = "700 68px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(initials, 96, 100);

  return canvas.toDataURL("image/png");
}

async function generateMipmapIcons(
  iconFile: File | null,
  appName: string
): Promise<Array<{ density: string; square: Uint8Array; round: Uint8Array }>> {
  const densities = [
    { density: "mdpi", size: 48 },
    { density: "hdpi", size: 72 },
    { density: "xhdpi", size: 96 },
    { density: "xxhdpi", size: 144 },
    { density: "xxxhdpi", size: 192 },
  ];

  let img: HTMLImageElement | null = null;
  if (iconFile) {
    img = await loadImageFromFile(iconFile);
  }

  const words = appName.trim().split(/\s+/).filter(Boolean);
  const initials =
    words.length >= 2
      ? `${words[0][0]}${words[1][0]}`.toUpperCase()
      : (words[0]?.slice(0, 2) || "FT").toUpperCase();

  const results: Array<{ density: string; square: Uint8Array; round: Uint8Array }> = [];

  for (const d of densities) {
    const s = d.size;

    const renderVariant = async (isRound: boolean) => {
      const canvas = document.createElement("canvas");
      canvas.width = s;
      canvas.height = s;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        throw new Error("Canvas 2D context tidak tersedia untuk memproses ikon.");
      }

      ctx.clearRect(0, 0, s, s);
      ctx.save();
      if (isRound) {
        ctx.beginPath();
        ctx.arc(s / 2, s / 2, s * 0.46, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
      } else {
        const pad = s * 0.04;
        drawRoundedRectPath(ctx, pad, pad, s - pad * 2, s - pad * 2, s * 0.22);
        ctx.clip();
      }

      if (img) {
        const scale = Math.max(s / img.width, s / img.height);
        const drawW = img.width * scale;
        const drawH = img.height * scale;
        const dx = (s - drawW) / 2;
        const dy = (s - drawH) / 2;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, s, s);
        ctx.drawImage(img, dx, dy, drawW, drawH);
      } else {
        const grad = ctx.createLinearGradient(0, 0, s, s);
        grad.addColorStop(0, "#111216");
        grad.addColorStop(1, "#b91c1c");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, s, s);

        ctx.fillStyle = "#ffffff";
        ctx.font = `700 ${Math.round(s * 0.36)}px system-ui, -apple-system, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(initials, s / 2, s * 0.52);
      }
      ctx.restore();

      return canvasToPngBytes(canvas);
    };

    const [square, round] = await Promise.all([renderVariant(false), renderVariant(true)]);
    results.push({ density: d.density, square, round });
  }

  return results;
}

function deriveDeepLinkScheme(packageId: string): string {
  const clean = packageId.trim().toLowerCase();
  if (clean.includes("fiitools")) return "fiitools";
  const normalized = clean.replace(/[^a-z0-9.+-]/g, "");
  return /^[a-z]/.test(normalized) ? normalized : `app.${normalized}`;
}

function resolveAppLinkHosts(liveUrl: string | null): string[] {
  if (!liveUrl) return [];
  try {
    const parsed = new URL(liveUrl);
    const host = parsed.hostname.toLowerCase();
    if (!host || host === "localhost" || /^\d+\.\d+\.\d+\.\d+$/.test(host)) {
      return [];
    }
    const hosts = new Set<string>([host]);
    if (host.startsWith("www.")) {
      hosts.add(host.slice(4));
    } else if (host.split(".").length === 2 || host.endsWith(".web.id") || host.endsWith(".my.id")) {
      hosts.add(`www.${host}`);
    }
    return Array.from(hosts);
  } catch {
    return [];
  }
}

function normalizeHexColor(raw: string | undefined, fallback = "#B91C1C"): string {
  const cleaned = (raw || "").trim();
  return /^#[0-9a-fA-F]{6}$/.test(cleaned) ? cleaned.toUpperCase() : fallback;
}

function resolveEffectiveScheme(config: WebToApkConfig): string {
  const custom = (config.deepLinkScheme || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9.+-]/g, "");
  if (custom && /^[a-z]/.test(custom)) return custom;
  return deriveDeepLinkScheme(config.packageId);
}

function buildMainActivityKotlin(
  config: WebToApkConfig,
  resolvedEntryFile: string,
  liveUrl: string | null
): string {
  const pkg = config.packageId.trim();
  const cleanEntry = resolvedEntryFile.replace(/^\/+/, "");
  const isLiveUrlMode = Boolean(liveUrl);
  const safeEntryUrl = escapeKotlinString(
    liveUrl ? liveUrl : `https://appassets.androidplatform.net/assets/www/${cleanEntry}`
  );
  const parsedLiveHost = isLiveUrlMode ? new URL(liveUrl!).hostname.toLowerCase() : "appassets.androidplatform.net";
  const rootLiveHost = parsedLiveHost.startsWith("www.") ? parsedLiveHost.slice(4) : parsedLiveHost;
  const appHost = escapeKotlinString(parsedLiveHost);
  const appRootHost = escapeKotlinString(rootLiveHost);
  const deepLinkScheme = escapeKotlinString(resolveEffectiveScheme(config));
  const themeColor = escapeKotlinString(normalizeHexColor(config.themeColor, "#B91C1C"));
  const lightStatusBarIcons = (config.statusBarStyle || "dark") === "dark";
  const enableSplashScreen = config.enableSplashScreen !== false;
  const enableZoom = Boolean(config.features.enableZoom);
  const offlineCacheMode = Boolean(config.features.offlineCacheMode);
  const keepScreenOn = Boolean(config.features.keepScreenOn);
  const blockScreenshots = Boolean(config.features.blockScreenshots);
  const userAgentMode = config.features.userAgentMode || "mobile";
  const customUserAgent = escapeKotlinString((config.features.customUserAgent || "").trim());

  const requestedPermissionsList: string[] = [];
  if (config.permissions.camera) {
    requestedPermissionsList.push("Manifest.permission.CAMERA");
  }
  if (config.permissions.microphone) {
    requestedPermissionsList.push("Manifest.permission.RECORD_AUDIO");
  }
  if (config.permissions.location) {
    requestedPermissionsList.push("Manifest.permission.ACCESS_FINE_LOCATION");
    requestedPermissionsList.push("Manifest.permission.ACCESS_COARSE_LOCATION");
  }

  const runtimePermissionCheck = `
        val startupPerms = mutableListOf<String>(${requestedPermissionsList.join(", ")})
        if (${Boolean(config.permissions.notifications)} && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            startupPerms.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        val needed = startupPerms.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (needed.isNotEmpty()) {
            runtimePermissionLauncher.launch(needed.toTypedArray())
        }`;

  return `package ${pkg}

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Typeface
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.MediaStore
import android.util.Base64
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import androidx.webkit.WebViewAssetLoader
import java.io.File
import java.io.FileOutputStream

class MainActivity : AppCompatActivity() {

    companion object {
        private const val LOCAL_ASSET_HOST = "appassets.androidplatform.net"
        private const val LIVE_HOST = "${appHost}"
        private const val LIVE_ROOT_HOST = "${appRootHost}"
        private const val DEEP_LINK_SCHEME = "${deepLinkScheme}"
        private const val THEME_COLOR_HEX = "${themeColor}"
        private const val LIGHT_STATUS_BAR_ICONS = ${lightStatusBarIcons}
        private const val IS_LIVE_URL = ${isLiveUrlMode}
        private const val ENTRY_URL = "${safeEntryUrl}"
        private const val FEATURE_FULLSCREEN = ${config.features.fullscreen}
        private const val FEATURE_PULL_TO_REFRESH = ${config.features.pullToRefresh}
        private const val FEATURE_BACK_NAVIGATION = ${config.features.backNavigation}
        private const val FEATURE_FILE_UPLOAD = ${config.features.fileUpload}
        private const val FEATURE_OPEN_EXTERNAL_LINKS = ${config.features.openExternalLinksExternally}
        private const val FEATURE_ENABLE_ZOOM = ${enableZoom}
        private const val FEATURE_OFFLINE_CACHE = ${offlineCacheMode}
        private const val FEATURE_KEEP_SCREEN_ON = ${keepScreenOn}
        private const val FEATURE_BLOCK_SCREENSHOTS = ${blockScreenshots}
        private const val FEATURE_SPLASH_SCREEN = ${enableSplashScreen}
        private const val USER_AGENT_MODE = "${userAgentMode}"
        private const val CUSTOM_USER_AGENT = "${customUserAgent}"
        private const val PERM_CAMERA = ${config.permissions.camera}
        private const val PERM_MICROPHONE = ${config.permissions.microphone}
        private const val PERM_LOCATION = ${config.permissions.location}
    }

    private lateinit var rootContainer: FrameLayout
    private lateinit var swipeRefresh: SwipeRefreshLayout
    private lateinit var webView: WebView
    private lateinit var progressBar: ProgressBar
    private lateinit var errorOverlay: LinearLayout
    private lateinit var errorTitleView: TextView
    private lateinit var errorDescView: TextView
    private var splashOverlay: LinearLayout? = null
    private lateinit var assetLoader: WebViewAssetLoader

    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingWebPermissionRequest: PermissionRequest? = null
    private var pendingGeoOrigin: String? = null
    private var pendingGeoCallback: GeolocationPermissions.Callback? = null
    private var lastBackPressedMs: Long = 0L
    private var pendingCustomTabAuth: Boolean = false
    private val mainHandler = Handler(Looper.getMainLooper())

    @Volatile
    private var pullGestureEligible: Boolean = false
    @Volatile
    private var domReportsScrolledOrBlocked: Boolean = false
    @Volatile
    private var lastScrollActivityMs: Long = 0L
    private var touchDownX: Float = 0f
    private var touchDownY: Float = 0f
    private val touchSlopPx: Int by lazy { ViewConfiguration.get(this).scaledTouchSlop }

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = filePathCallback
        filePathCallback = null
        if (callback == null) return@registerForActivityResult

        try {
            var uris: Array<Uri>? = null
            val data = result.data
            if (result.resultCode == Activity.RESULT_OK && data != null) {
                val clip = data.clipData
                if (clip != null && clip.itemCount > 0) {
                    uris = Array(clip.itemCount) { idx -> clip.getItemAt(idx).uri }
                } else if (data.data != null) {
                    uris = arrayOf(data.data!!)
                }
            }
            callback.onReceiveValue(uris)
        } catch (_: Throwable) {
            callback.onReceiveValue(null)
        }
    }

    private val runtimePermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { grants ->
        val webReq = pendingWebPermissionRequest
        if (webReq != null) {
            pendingWebPermissionRequest = null
            val allowedResources = mutableListOf<String>()
            for (res in webReq.resources) {
                when (res) {
                    PermissionRequest.RESOURCE_VIDEO_CAPTURE -> {
                        if (grants[Manifest.permission.CAMERA] == true ||
                            ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
                        ) {
                            allowedResources.add(res)
                        }
                    }
                    PermissionRequest.RESOURCE_AUDIO_CAPTURE -> {
                        if (grants[Manifest.permission.RECORD_AUDIO] == true ||
                            ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
                        ) {
                            allowedResources.add(res)
                        }
                    }
                    else -> allowedResources.add(res)
                }
            }
            if (allowedResources.isNotEmpty()) {
                webReq.grant(allowedResources.toTypedArray())
            } else {
                webReq.deny()
            }
        }

        val geoCb = pendingGeoCallback
        val geoOrg = pendingGeoOrigin
        if (geoCb != null && geoOrg != null) {
            pendingGeoCallback = null
            pendingGeoOrigin = null
            val granted = grants[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
                grants[Manifest.permission.ACCESS_COARSE_LOCATION] == true ||
                ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            geoCb.invoke(geoOrg, granted, false)
        }
    }

    inner class AndroidBlobBridge {
        @JavascriptInterface
        fun saveBase64File(base64Data: String, fileName: String, mimeType: String) {
            try {
                if (base64Data.length > 28 * 1024 * 1024) {
                    runOnUiThread {
                        Toast.makeText(
                            this@MainActivity,
                            "Ukuran berkas terlalu besar untuk disimpan lewat Blob Bridge.",
                            Toast.LENGTH_LONG
                        ).show()
                    }
                    return
                }
                val cleanBase64 = base64Data.substringAfter(",")
                val bytes = Base64.decode(cleanBase64, Base64.DEFAULT)
                val safeName = fileName.replace(Regex("[^a-zA-Z0-9._-]"), "_").ifBlank {
                    "fiitools-\${System.currentTimeMillis()}"
                }
                val safeMime = mimeType.ifBlank { "application/octet-stream" }

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    val values = ContentValues().apply {
                        put(MediaStore.Downloads.DISPLAY_NAME, safeName)
                        put(MediaStore.Downloads.MIME_TYPE, safeMime)
                        put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
                    }
                    val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                    if (uri != null) {
                        contentResolver.openOutputStream(uri)?.use { it.write(bytes) }
                    }
                } else {
                    val dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
                    if (!dir.exists()) dir.mkdirs()
                    FileOutputStream(File(dir, safeName)).use { it.write(bytes) }
                }

                runOnUiThread {
                    Toast.makeText(
                        this@MainActivity,
                        "Unduhan disimpan ke Downloads: \$safeName",
                        Toast.LENGTH_LONG
                    ).show()
                }
            } catch (_: Throwable) {
                runOnUiThread {
                    Toast.makeText(
                        this@MainActivity,
                        "Gagal menyimpan berkas unduhan.",
                        Toast.LENGTH_SHORT
                    ).show()
                }
            }
        }
    }

    inner class AndroidScrollBridge {
        @JavascriptInterface
        fun onTouchStartState(blocked: Boolean) {
            domReportsScrolledOrBlocked = blocked
            if (blocked) {
                pullGestureEligible = false
            }
        }

        @JavascriptInterface
        fun onDomScroll() {
            lastScrollActivityMs = SystemClock.uptimeMillis()
            pullGestureEligible = false
        }
    }

    private inner class GuardedSwipeRefreshLayout(context: Context) : SwipeRefreshLayout(context) {
        override fun onInterceptTouchEvent(ev: MotionEvent): Boolean {
            if (!FEATURE_PULL_TO_REFRESH || !isEnabled) {
                pullGestureEligible = false
                return false
            }
            when (ev.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    touchDownX = ev.x
                    touchDownY = ev.y
                    val elapsedSinceScroll = SystemClock.uptimeMillis() - lastScrollActivityMs
                    val nativeAtTop = webView.scrollY == 0 && !webView.canScrollVertically(-1)
                    pullGestureEligible =
                        nativeAtTop &&
                        !domReportsScrolledOrBlocked &&
                        elapsedSinceScroll > 450L
                    return if (pullGestureEligible) super.onInterceptTouchEvent(ev) else false
                }
                MotionEvent.ACTION_MOVE -> {
                    if (!pullGestureEligible || domReportsScrolledOrBlocked || webView.scrollY > 0 || webView.canScrollVertically(-1)) {
                        pullGestureEligible = false
                        return false
                    }
                    val dx = kotlin.math.abs(ev.x - touchDownX)
                    val dy = ev.y - touchDownY
                    if (dy < -touchSlopPx || (dx > touchSlopPx && dx * 1.4f > kotlin.math.abs(dy))) {
                        pullGestureEligible = false
                        return false
                    }
                    return super.onInterceptTouchEvent(ev)
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    val res = if (pullGestureEligible) super.onInterceptTouchEvent(ev) else false
                    pullGestureEligible = false
                    return res
                }
            }
            return super.onInterceptTouchEvent(ev)
        }

        override fun onStartNestedScroll(child: View, target: View, nestedScrollAxes: Int): Boolean {
            if (!FEATURE_PULL_TO_REFRESH || !pullGestureEligible || domReportsScrolledOrBlocked || webView.scrollY > 0 || webView.canScrollVertically(-1)) {
                return false
            }
            return super.onStartNestedScroll(child, target, nestedScrollAxes)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        configureWindowBars()

        assetLoader = WebViewAssetLoader.Builder()
            .setDomain(LOCAL_ASSET_HOST)
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        rootContainer = FrameLayout(this).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(Color.WHITE)
        }

        if (!FEATURE_FULLSCREEN) {
            ViewCompat.setOnApplyWindowInsetsListener(rootContainer) { view, windowInsets ->
                val bars = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars())
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
                WindowInsetsCompat.CONSUMED
            }
        }

        webView = WebView(this).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setLayerType(View.LAYER_TYPE_HARDWARE, null)
            setBackgroundColor(Color.WHITE)
            overScrollMode = View.OVER_SCROLL_NEVER
            setOnScrollChangeListener { _, _, scrollY, _, oldScrollY ->
                if (scrollY != oldScrollY) {
                    lastScrollActivityMs = SystemClock.uptimeMillis()
                    if (scrollY > 0) {
                        pullGestureEligible = false
                    }
                }
            }
        }

        val density = resources.displayMetrics.density
        swipeRefresh = GuardedSwipeRefreshLayout(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
            setColorSchemeColors(Color.parseColor("#B91C1C"), Color.parseColor("#111216"))
            setDistanceToTriggerSync((165 * density).toInt())
            setSlingshotDistance((210 * density).toInt())
            isEnabled = FEATURE_PULL_TO_REFRESH
            setOnChildScrollUpCallback { _, _ ->
                !pullGestureEligible ||
                    domReportsScrolledOrBlocked ||
                    webView.scrollY > 0 ||
                    webView.canScrollVertically(-1) ||
                    (SystemClock.uptimeMillis() - lastScrollActivityMs) < 450L
            }
            setOnRefreshListener {
                errorOverlay.visibility = View.GONE
                webView.reload()
            }
            addView(webView)
        }

        progressBar = ProgressBar(
            this,
            null,
            android.R.attr.progressBarStyleHorizontal
        ).apply {
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                (3 * resources.displayMetrics.density).toInt().coerceAtLeast(4)
            )
            max = 100
            visibility = View.GONE
        }

        errorTitleView = TextView(this).apply {
            textSize = 17f
            setTextColor(Color.parseColor("#111216"))
            gravity = Gravity.CENTER
            text = "Halaman gagal dimuat"
        }

        errorDescView = TextView(this).apply {
            textSize = 13f
            setTextColor(Color.parseColor("#5A606E"))
            gravity = Gravity.CENTER
            setPadding(0, 16, 0, 32)
            text = "Periksa koneksi internet Anda lalu coba muat ulang."
        }

        val retryBtn = Button(this).apply {
            text = "Muat Ulang Halaman"
            setBackgroundColor(Color.parseColor("#B91C1C"))
            setTextColor(Color.WHITE)
            setPadding(48, 24, 48, 24)
            setOnClickListener {
                errorOverlay.visibility = View.GONE
                val target = webView.url
                if (!target.isNullOrBlank()) {
                    webView.loadUrl(target)
                } else {
                    webView.loadUrl(ENTRY_URL)
                }
            }
        }

        errorOverlay = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(Color.parseColor("#F4F5F7"))
            setPadding(48, 48, 48, 48)
            visibility = View.GONE
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
            addView(errorTitleView)
            addView(errorDescView)
            addView(retryBtn)
        }

        rootContainer.addView(swipeRefresh)
        rootContainer.addView(progressBar)
        rootContainer.addView(errorOverlay)

        if (FEATURE_SPLASH_SCREEN) {
            val splash = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER
                setBackgroundColor(Color.WHITE)
                setPadding(64, 64, 64, 64)
                layoutParams = FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT
                )
                val iconView = ImageView(this@MainActivity).apply {
                    setImageResource(R.mipmap.ic_launcher)
                    val sz = (84 * resources.displayMetrics.density).toInt()
                    layoutParams = LinearLayout.LayoutParams(sz, sz)
                }
                val titleView = TextView(this@MainActivity).apply {
                    text = getString(R.string.app_name)
                    textSize = 20f
                    typeface = Typeface.DEFAULT_BOLD
                    setTextColor(Color.parseColor("#111216"))
                    setPadding(0, 28, 0, 12)
                }
                val spinner = ProgressBar(this@MainActivity).apply {
                    isIndeterminate = true
                    indeterminateTintList = android.content.res.ColorStateList.valueOf(Color.parseColor(THEME_COLOR_HEX))
                }
                addView(iconView)
                addView(titleView)
                addView(spinner)
            }
            splashOverlay = splash
            rootContainer.addView(splash)
            mainHandler.postDelayed({ hideSplashOverlay() }, 3500L)
        }

        setContentView(rootContainer)

        configureWebView()
        registerBackHandler()
${runtimePermissionCheck}

        val initialDeepLink = resolveIncomingAppLink(intent)
        if (initialDeepLink != null) {
            webView.loadUrl(initialDeepLink)
        } else if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState)
        } else {
            if (!FEATURE_OFFLINE_CACHE) {
                webView.clearCache(true)
            }
            webView.clearFormData()
            webView.clearHistory()
            webView.loadUrl(ENTRY_URL)
        }
    }

    private fun hideSplashOverlay() {
        val splash = splashOverlay ?: return
        if (splash.visibility == View.GONE) return
        splash.animate()
            .alpha(0f)
            .setDuration(240L)
            .withEndAction {
                splash.visibility = View.GONE
            }
            .start()
    }

    private fun isNetworkAvailable(): Boolean {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return true
        val net = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(net) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        pendingCustomTabAuth = false
        val incomingUrl = resolveIncomingAppLink(intent)
        if (incomingUrl != null) {
            errorOverlay.visibility = View.GONE
            webView.loadUrl(incomingUrl)
        }
    }

    private fun isSameAppHost(host: String): Boolean {
        val h = host.lowercase()
        if (h.isBlank()) return false
        return h == LIVE_HOST.lowercase() ||
            h == LIVE_ROOT_HOST.lowercase() ||
            h == "www.\${LIVE_ROOT_HOST.lowercase()}" ||
            h.endsWith(".\${LIVE_ROOT_HOST.lowercase()}")
    }

    private fun resolveIncomingAppLink(incoming: Intent?): String? {
        if (incoming?.action != Intent.ACTION_VIEW) return null
        val data = incoming.data ?: return null
        val scheme = data.scheme?.lowercase() ?: ""
        val host = data.host?.lowercase() ?: ""
        if (scheme == DEEP_LINK_SCHEME.lowercase()) {
            return if (IS_LIVE_URL) {
                Uri.parse(ENTRY_URL).buildUpon().appendQueryParameter("auth_login", "1").build().toString()
            } else {
                ENTRY_URL
            }
        }
        if ((scheme == "https" || scheme == "http") &&
            (LOCAL_ASSET_HOST.equals(host, ignoreCase = true) || (IS_LIVE_URL && isSameAppHost(host)))
        ) {
            return data.toString()
        }
        return null
    }

    private fun configureWindowBars() {
        if (FEATURE_KEEP_SCREEN_ON) {
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
        if (FEATURE_BLOCK_SCREENSHOTS) {
            window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        if (FEATURE_FULLSCREEN) {
            WindowCompat.setDecorFitsSystemWindows(window, false)
            controller.systemBarsBehavior =
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            controller.hide(WindowInsetsCompat.Type.systemBars())
        } else {
            WindowCompat.setDecorFitsSystemWindows(window, true)
            if (!LIGHT_STATUS_BAR_ICONS) {
                @Suppress("DEPRECATION")
                window.statusBarColor = Color.parseColor(THEME_COLOR_HEX)
            }
            controller.isAppearanceLightStatusBars = LIGHT_STATUS_BAR_ICONS
        }
    }

    private fun resolveCanonicalMimeType(path: String): Pair<String, String?> {
        val lower = path.lowercase().substringBefore('?').substringBefore('#')
        return when {
            lower.endsWith(".html") || lower.endsWith(".htm") -> "text/html" to "UTF-8"
            lower.endsWith(".js") || lower.endsWith(".mjs") -> "application/javascript" to "UTF-8"
            lower.endsWith(".css") -> "text/css" to "UTF-8"
            lower.endsWith(".json") || lower.endsWith(".webmanifest") -> "application/json" to "UTF-8"
            lower.endsWith(".svg") -> "image/svg+xml" to "UTF-8"
            lower.endsWith(".xml") -> "application/xml" to "UTF-8"
            lower.endsWith(".txt") -> "text/plain" to "UTF-8"
            lower.endsWith(".png") -> "image/png" to null
            lower.endsWith(".jpg") || lower.endsWith(".jpeg") -> "image/jpeg" to null
            lower.endsWith(".webp") -> "image/webp" to null
            lower.endsWith(".gif") -> "image/gif" to null
            lower.endsWith(".ico") -> "image/x-icon" to null
            lower.endsWith(".woff2") -> "font/woff2" to null
            lower.endsWith(".woff") -> "font/woff" to null
            lower.endsWith(".ttf") -> "font/ttf" to null
            lower.endsWith(".otf") -> "font/otf" to null
            lower.endsWith(".wasm") -> "application/wasm" to null
            lower.endsWith(".mp4") -> "video/mp4" to null
            lower.endsWith(".webm") -> "video/webm" to null
            lower.endsWith(".mp3") -> "audio/mpeg" to null
            lower.endsWith(".ogg") -> "audio/ogg" to null
            else -> "application/octet-stream" to null
        }
    }

    private fun normalizeAssetResponse(
        response: WebResourceResponse?,
        assetPath: String
    ): WebResourceResponse? {
        if (response == null) return null
        val (mime, encoding) = resolveCanonicalMimeType(assetPath)
        response.mimeType = mime
        if (encoding != null) {
            response.encoding = encoding
        }
        val headers = HashMap(response.responseHeaders ?: emptyMap())
        headers["Access-Control-Allow-Origin"] = "*"
        headers["Cache-Control"] = "no-cache"
        response.responseHeaders = headers
        return response
    }

    private fun isExternalAppDomain(uri: Uri): Boolean {
        val host = uri.host?.lowercase() ?: return false
        return host == "wa.me" ||
            host == "api.whatsapp.com" ||
            host == "t.me" ||
            host == "play.google.com"
    }

    private fun isOAuthProviderUri(uri: Uri): Boolean {
        val host = uri.host?.lowercase() ?: return false
        val path = uri.path?.lowercase() ?: ""
        if (host == "accounts.google.com" || host == "oauth2.googleapis.com") return true
        if (host == "github.com" && (path.startsWith("/login") || path.startsWith("/sessions"))) return true
        if (host.endsWith(".supabase.co") && path.startsWith("/auth/")) return true
        if (host == "appleid.apple.com" || host == "login.microsoftonline.com") return true
        return false
    }

    private fun openCustomTab(uri: Uri) {
        pendingCustomTabAuth = true
        try {
            val customTabsIntent = CustomTabsIntent.Builder()
                .setShowTitle(true)
                .build()
            customTabsIntent.launchUrl(this, uri)
        } catch (_: Throwable) {
            openExternalUri(uri)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(webView, true)

        val settings: WebSettings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.allowFileAccess = false
        settings.allowContentAccess = true
        settings.javaScriptCanOpenWindowsAutomatically = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true
        settings.setSupportZoom(FEATURE_ENABLE_ZOOM)
        settings.builtInZoomControls = FEATURE_ENABLE_ZOOM
        settings.displayZoomControls = false
        settings.mixedContentMode = if (IS_LIVE_URL && ENTRY_URL.startsWith("http://", ignoreCase = true)) {
            WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
        } else {
            WebSettings.MIXED_CONTENT_NEVER_ALLOW
        }
        settings.cacheMode = when {
            IS_LIVE_URL && FEATURE_OFFLINE_CACHE -> {
                if (isNetworkAvailable()) WebSettings.LOAD_DEFAULT else WebSettings.LOAD_CACHE_ELSE_NETWORK
            }
            IS_LIVE_URL -> WebSettings.LOAD_DEFAULT
            else -> WebSettings.LOAD_NO_CACHE
        }
        settings.userAgentString = when (USER_AGENT_MODE) {
            "desktop" -> "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
            "custom" -> if (CUSTOM_USER_AGENT.isNotBlank()) CUSTOM_USER_AGENT else settings.userAgentString.replace("; wv", "")
            else -> settings.userAgentString.replace("; wv", "")
        }
        if (PERM_LOCATION) {
            settings.setGeolocationEnabled(true)
        }

        webView.addJavascriptInterface(AndroidBlobBridge(), "AndroidBlobBridge")
        webView.addJavascriptInterface(AndroidScrollBridge(), "AndroidScrollBridge")

        webView.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            if (url.startsWith("blob:") || url.startsWith("data:")) {
                val guessedName = URLUtil.guessFileName(url, contentDisposition, mimeType)
                val safeJsUrl = org.json.JSONObject.quote(url)
                val safeJsName = org.json.JSONObject.quote(guessedName)
                val safeJsMime = org.json.JSONObject.quote(mimeType)
                val js = """
                    (async function(){
                      try {
                        const r = await fetch($safeJsUrl);
                        const b = await r.blob();
                        const rd = new FileReader();
                        rd.onloadend = function() {
                          window.AndroidBlobBridge.saveBase64File(rd.result, $safeJsName, b.type || $safeJsMime);
                        };
                        rd.readAsDataURL(b);
                      } catch(e) {}
                    })();
                """.trimIndent()
                webView.evaluateJavascript(js, null)
                return@setDownloadListener
            }

            try {
                val request = DownloadManager.Request(Uri.parse(url)).apply {
                    setMimeType(mimeType)
                    val cookies = CookieManager.getInstance().getCookie(url)
                    if (!cookies.isNullOrEmpty()) addRequestHeader("Cookie", cookies)
                    addRequestHeader("User-Agent", userAgent)
                    val fileName = URLUtil.guessFileName(url, contentDisposition, mimeType)
                    setTitle(fileName)
                    setDescription("Mengunduh berkas...")
                    setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName)
                }
                val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
                dm.enqueue(request)
                Toast.makeText(this, "Unduhan dimulai...", Toast.LENGTH_SHORT).show()
            } catch (_: Throwable) {
                openExternalUri(Uri.parse(url))
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView?,
                request: WebResourceRequest
            ): WebResourceResponse? {
                if (IS_LIVE_URL) {
                    return super.shouldInterceptRequest(view, request)
                }

                val url = request.url
                if (!LOCAL_ASSET_HOST.equals(url.host, ignoreCase = true)) {
                    return super.shouldInterceptRequest(view, request)
                }

                val rawPath = url.path ?: "/"

                // 1. Direct path match under /assets/www/
                val directResp = assetLoader.shouldInterceptRequest(url)
                if (directResp != null) {
                    return normalizeAssetResponse(directResp, rawPath)
                }

                // 2. Remap root-relative URLs (e.g. /assets/index.js or /styles.css -> /assets/www/...)
                val mappedPath = when {
                    rawPath == "/" || rawPath.isEmpty() -> "/assets/www/${escapeKotlinString(cleanEntry)}"
                    rawPath.startsWith("/assets/www/") -> {
                        if (rawPath.endsWith("/")) "\${rawPath}index.html" else rawPath
                    }
                    else -> {
                        val trimmed = rawPath.trimStart('/')
                        if (rawPath.endsWith("/")) "/assets/www/\${trimmed}index.html" else "/assets/www/\$trimmed"
                    }
                }
                val remappedUri = url.buildUpon().path(mappedPath).build()
                val remappedResp = assetLoader.shouldInterceptRequest(remappedUri)
                if (remappedResp != null) {
                    return normalizeAssetResponse(remappedResp, mappedPath)
                }

                // 3. SPA route fallback for main-frame navigations without file extension
                if (request.isForMainFrame && !rawPath.substringAfterLast('/').contains('.')) {
                    val fallbackPath = "/assets/www/${escapeKotlinString(cleanEntry)}"
                    val fallbackUri = url.buildUpon().path(fallbackPath).build()
                    return normalizeAssetResponse(assetLoader.shouldInterceptRequest(fallbackUri), fallbackPath)
                }

                return null
            }

            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest
            ): Boolean {
                val uri = request.url
                val scheme = uri.scheme?.lowercase() ?: ""
                val host = uri.host?.lowercase() ?: ""

                if (LOCAL_ASSET_HOST.equals(host, ignoreCase = true)) {
                    return false
                }
                if (IS_LIVE_URL && isSameAppHost(host)) {
                    return false
                }
                val path = uri.path?.lowercase() ?: ""
                if (isOAuthProviderUri(uri) || path.contains("/auth/") || path.contains("/oauth")) {
                    return false
                }
                if (isExternalAppDomain(uri) || scheme == "tel" || scheme == "mailto" ||
                    scheme == "sms" || scheme == "geo" || scheme == "whatsapp" || scheme == "intent"
                ) {
                    openExternalUri(uri)
                    return true
                }
                if (scheme == "http" || scheme == "https") {
                    if (FEATURE_OPEN_EXTERNAL_LINKS) {
                        openExternalUri(uri)
                        return true
                    }
                    return false
                }
                return false
            }

            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                super.onPageStarted(view, url, favicon)
                pullGestureEligible = false
                domReportsScrolledOrBlocked = false
                errorOverlay.visibility = View.GONE
                progressBar.visibility = View.VISIBLE
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                progressBar.visibility = View.GONE
                hideSplashOverlay()
                if (swipeRefresh.isRefreshing) {
                    swipeRefresh.isRefreshing = false
                }
                injectScrollProtectionScript()
                CookieManager.getInstance().flush()
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest,
                error: WebResourceError
            ) {
                super.onReceivedError(view, request, error)
                if (request.isForMainFrame) {
                    progressBar.visibility = View.GONE
                    hideSplashOverlay()
                    if (swipeRefresh.isRefreshing) swipeRefresh.isRefreshing = false
                    errorTitleView.text = "Gagal Memuat Halaman"
                    errorDescView.text = "Keterangan: \${error.description ?: "Koneksi terputus"}. Tekan tombol di bawah untuk mencoba lagi."
                    errorOverlay.visibility = View.VISIBLE
                }
            }

            override fun onRenderProcessGone(
                view: WebView?,
                detail: RenderProcessGoneDetail?
            ): Boolean {
                errorTitleView.text = "Renderer WebView Dimulai Ulang"
                errorDescView.text = "Proses tampilan sempat berhenti. Tekan Muat Ulang untuk memulihkan aplikasi."
                errorOverlay.visibility = View.VISIBLE
                return true
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                progressBar.progress = newProgress
                if (newProgress >= 100) {
                    progressBar.visibility = View.GONE
                }
            }

            override fun onShowFileChooser(
                webView: WebView?,
                callback: ValueCallback<Array<Uri>>,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                if (!FEATURE_FILE_UPLOAD) {
                    callback.onReceiveValue(null)
                    return false
                }
                filePathCallback?.onReceiveValue(null)
                filePathCallback = callback

                val intent = try {
                    fileChooserParams?.createIntent() ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "*/*"
                    }
                } catch (_: Throwable) {
                    Intent(Intent.ACTION_GET_CONTENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "*/*"
                    }
                }

                if (fileChooserParams?.mode == FileChooserParams.MODE_OPEN_MULTIPLE) {
                    intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                }

                return try {
                    fileChooserLauncher.launch(intent)
                    true
                } catch (_: ActivityNotFoundException) {
                    filePathCallback?.onReceiveValue(null)
                    filePathCallback = null
                    Toast.makeText(
                        this@MainActivity,
                        "Tidak ada aplikasi pemilih berkas yang tersedia.",
                        Toast.LENGTH_SHORT
                    ).show()
                    false
                }
            }

            override fun onGeolocationPermissionsShowPrompt(
                origin: String,
                callback: GeolocationPermissions.Callback
            ) {
                if (!PERM_LOCATION) {
                    callback.invoke(origin, false, false)
                    return
                }
                val hasLoc = ContextCompat.checkSelfPermission(
                    this@MainActivity,
                    Manifest.permission.ACCESS_FINE_LOCATION
                ) == PackageManager.PERMISSION_GRANTED ||
                    ContextCompat.checkSelfPermission(
                        this@MainActivity,
                        Manifest.permission.ACCESS_COARSE_LOCATION
                    ) == PackageManager.PERMISSION_GRANTED

                if (hasLoc) {
                    callback.invoke(origin, true, false)
                } else {
                    pendingGeoOrigin = origin
                    pendingGeoCallback = callback
                    runtimePermissionLauncher.launch(
                        arrayOf(
                            Manifest.permission.ACCESS_FINE_LOCATION,
                            Manifest.permission.ACCESS_COARSE_LOCATION
                        )
                    )
                }
            }

            override fun onPermissionRequest(request: PermissionRequest) {
                runOnUiThread {
                    val toGrant = mutableListOf<String>()
                    val needAndroidPerms = mutableListOf<String>()

                    for (res in request.resources) {
                        when (res) {
                            PermissionRequest.RESOURCE_VIDEO_CAPTURE -> {
                                if (!PERM_CAMERA) continue
                                if (ContextCompat.checkSelfPermission(
                                        this@MainActivity,
                                        Manifest.permission.CAMERA
                                    ) == PackageManager.PERMISSION_GRANTED
                                ) {
                                    toGrant.add(res)
                                } else {
                                    needAndroidPerms.add(Manifest.permission.CAMERA)
                                }
                            }
                            PermissionRequest.RESOURCE_AUDIO_CAPTURE -> {
                                if (!PERM_MICROPHONE) continue
                                if (ContextCompat.checkSelfPermission(
                                        this@MainActivity,
                                        Manifest.permission.RECORD_AUDIO
                                    ) == PackageManager.PERMISSION_GRANTED
                                ) {
                                    toGrant.add(res)
                                } else {
                                    needAndroidPerms.add(Manifest.permission.RECORD_AUDIO)
                                }
                            }
                            else -> toGrant.add(res)
                        }
                    }

                    if (needAndroidPerms.isNotEmpty()) {
                        pendingWebPermissionRequest = request
                        runtimePermissionLauncher.launch(needAndroidPerms.toTypedArray())
                    } else if (toGrant.isNotEmpty()) {
                        request.grant(toGrant.toTypedArray())
                    } else {
                        request.deny()
                    }
                }
            }
        }
    }

    private fun injectScrollProtectionScript() {
        val js = """
            (function(){
              if (window.__fiitoolsScrollGuard) return;
              window.__fiitoolsScrollGuard = true;
              function hasScrolledContext(target) {
                try {
                  if ((window.scrollY || window.pageYOffset || 0) > 2) return true;
                  var se = document.scrollingElement || document.documentElement;
                  if (se && se.scrollTop > 2) return true;
                  if (document.body && document.body.scrollTop > 2) return true;
                  var el = target;
                  while (el && el !== document && el !== document.documentElement) {
                    if (el.nodeType === 1) {
                      var tag = (el.tagName || '').toLowerCase();
                      if (tag === 'input' || tag === 'textarea' || tag === 'select' || tag === 'canvas' || el.isContentEditable) {
                        return true;
                      }
                      if (el.scrollTop > 2 && el.scrollHeight > el.clientHeight + 2) {
                        var st = window.getComputedStyle(el);
                        var oy = st ? st.overflowY : '';
                        if (oy === 'auto' || oy === 'scroll' || oy === 'overlay') {
                          return true;
                        }
                      }
                    }
                    el = el.parentElement;
                  }
                } catch (e) {}
                return false;
              }
              document.addEventListener('touchstart', function(ev) {
                if (window.AndroidScrollBridge && window.AndroidScrollBridge.onTouchStartState) {
                  window.AndroidScrollBridge.onTouchStartState(hasScrolledContext(ev.target));
                }
              }, { capture: true, passive: true });
              document.addEventListener('scroll', function() {
                if (window.AndroidScrollBridge && window.AndroidScrollBridge.onDomScroll) {
                  window.AndroidScrollBridge.onDomScroll();
                }
              }, { capture: true, passive: true });
            })();
        """.trimIndent()
        webView.evaluateJavascript(js, null)
    }

    private fun openExternalUri(uri: Uri) {
        try {
            val intent = Intent(Intent.ACTION_VIEW, uri)
            startActivity(intent)
        } catch (_: Throwable) {
            Toast.makeText(this, "Tidak dapat membuka tautan eksternal.", Toast.LENGTH_SHORT).show()
        }
    }

    private fun registerBackHandler() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (FEATURE_BACK_NAVIGATION) {
                    if (webView.canGoBack()) {
                        webView.goBack()
                        return
                    }
                    webView.evaluateJavascript("(function() { if (window.location.hash && window.location.hash !== '#/' && window.location.hash !== '#') { window.location.hash = ''; return 'navigated'; } if (window.history.length > 1) { window.history.back(); return 'navigated'; } return 'exit'; })()") { res ->
                        val shouldExit = res == null || res.contains("exit") || res == "\"exit\""
                        if (shouldExit) {
                            runOnUiThread {
                                val now = System.currentTimeMillis()
                                if (now - lastBackPressedMs < 2000L) {
                                    isEnabled = false
                                    onBackPressedDispatcher.onBackPressed()
                                } else {
                                    lastBackPressedMs = now
                                    Toast.makeText(
                                        this@MainActivity,
                                        "Tekan sekali lagi untuk keluar",
                                        Toast.LENGTH_SHORT
                                    ).show()
                                }
                            }
                        }
                    }
                    return
                }
                val now = System.currentTimeMillis()
                if (now - lastBackPressedMs < 2000L) {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                } else {
                    lastBackPressedMs = now
                    Toast.makeText(
                        this@MainActivity,
                        "Tekan sekali lagi untuk keluar",
                        Toast.LENGTH_SHORT
                    ).show()
                }
            }
        })
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus && FEATURE_FULLSCREEN) {
            configureWindowBars()
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onPause() {
        webView.onPause()
        CookieManager.getInstance().flush()
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
        if (pendingCustomTabAuth) {
            pendingCustomTabAuth = false
            webView.evaluateJavascript(
                "window.dispatchEvent(new Event('fiitools:oauth-resumed'));",
                null
            )
        }
    }

    override fun onDestroy() {
        filePathCallback?.onReceiveValue(null)
        filePathCallback = null
        (webView.parent as? ViewGroup)?.removeView(webView)
        webView.destroy()
        super.onDestroy()
    }
}
`;
}

function buildAndroidManifestXml(
  config: WebToApkConfig,
  liveUrl: string | null = null
): string {
  const permissionLines: string[] = [
    `    <uses-permission android:name="android.permission.INTERNET" />`,
    `    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />`,
  ];

  if (config.permissions.camera) {
    permissionLines.push(`    <uses-permission android:name="android.permission.CAMERA" />`);
    permissionLines.push(
      `    <uses-feature android:name="android.hardware.camera" android:required="false" />`
    );
  }
  if (config.permissions.location) {
    permissionLines.push(
      `    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />`
    );
    permissionLines.push(
      `    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />`
    );
  }
  if (config.permissions.microphone) {
    permissionLines.push(`    <uses-permission android:name="android.permission.RECORD_AUDIO" />`);
    permissionLines.push(
      `    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />`
    );
  }
  if (config.permissions.storage) {
    permissionLines.push(
      `    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />`
    );
    permissionLines.push(
      `    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="28" />`
    );
    permissionLines.push(
      `    <uses-permission android:name="android.permission.READ_MEDIA_IMAGES" />`
    );
    permissionLines.push(
      `    <uses-permission android:name="android.permission.READ_MEDIA_VIDEO" />`
    );
  }

  if (config.permissions.notifications) {
    permissionLines.push(
      `    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />`
    );
  }
  if (config.permissions.vibrate) {
    permissionLines.push(
      `    <uses-permission android:name="android.permission.VIBRATE" />`
    );
  }

  const orientationAttr =
    config.orientation === "portrait"
      ? `android:screenOrientation="portrait"`
      : config.orientation === "landscape"
      ? `android:screenOrientation="landscape"`
      : `android:screenOrientation="unspecified"`;

  const deepLinkScheme = escapeAndroidXmlText(resolveEffectiveScheme(config));
  const appLinkHosts = resolveAppLinkHosts(liveUrl);
  const appLinkFilters =
    appLinkHosts.length > 0
      ? `
            <intent-filter android:autoVerify="true">
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
${appLinkHosts
  .map(
    (h) =>
      `                <data android:scheme="https" android:host="${escapeAndroidXmlText(h)}" />`
  )
  .join("\n")}
            </intent-filter>`
      : "";

  const allowsCleartext = Boolean(liveUrl && liveUrl.trim().toLowerCase().startsWith("http://"));

  return `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

${permissionLines.join("\n")}

    <queries>
        <intent>
            <action android:name="android.intent.action.GET_CONTENT" />
        </intent>
        <intent>
            <action android:name="android.media.action.IMAGE_CAPTURE" />
        </intent>
        <intent>
            <action android:name="android.intent.action.VIEW" />
            <data android:scheme="https" />
        </intent>
        <intent>
            <action android:name="android.support.customtabs.action.CustomTabsService" />
        </intent>
    </queries>

    <application
        android:allowBackup="false"
        android:hardwareAccelerated="true"
        android:icon="@mipmap/ic_launcher"
        android:roundIcon="@mipmap/ic_launcher_round"
        android:label="@string/app_name"
        android:supportsRtl="true"
        android:theme="@style/Theme.FiiWebApp"
        android:usesCleartextTraffic="${allowsCleartext ? "true" : "false"}">
        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:launchMode="singleTask"
            android:hardwareAccelerated="true"
            ${orientationAttr}
            android:configChanges="orientation|screenSize|screenLayout|keyboardHidden|smallestScreenSize|uiMode"
            android:windowSoftInputMode="adjustResize">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>${appLinkFilters}
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="${deepLinkScheme}" android:host="auth" />
                <data android:scheme="${deepLinkScheme}" android:host="oauth" />
            </intent-filter>
        </activity>
    </application>
</manifest>
`;
}

export async function generateWebToApkArchive(
  config: WebToApkConfig,
  onProgress?: (stage: string) => void
): Promise<{ file: File; resolvedEntry: string; ciProjectName: string }> {
  const appErr = validateAppName(config.appName);
  if (appErr) throw new Error(appErr);

  const pkgErr = validatePackageId(config.packageId);
  if (pkgErr) throw new Error(pkgErr);

  const verErr = validateVersionName(config.versionName);
  if (verErr) throw new Error(verErr);

  const safePackageId = config.packageId.trim();
  const packagePath = safePackageId.replace(/\./g, "/");
  const safeVersionName = config.versionName.trim();
  const safeVersionCode = Math.max(1, Math.floor(Number(config.versionCode) || 1));
  const ciProjectName = sanitizeCiProjectName(config.appName);

  const outZip = new JSZip();
  let resolvedEntry = "index.html";
  let liveUrl: string | null = null;

  onProgress?.("Menyiapkan konten website...");

  if (config.sourceMode === "url") {
    const urlErr = validateWebsiteUrl(config.websiteUrl);
    if (urlErr) throw new Error(urlErr);
    liveUrl = config.websiteUrl.trim();
    // Provide clean offline fallback page inside assets/www just in case
    outZip.file("app/src/main/assets/www/index.html", DEFAULT_HTML_TEMPLATE);
  } else if (config.sourceMode === "html") {
    const html = config.htmlCode.trim();
    if (!html) {
      throw new Error("Kode HTML tidak boleh kosong.");
    }
    outZip.file("app/src/main/assets/www/index.html", html);
    resolvedEntry = "index.html";
  } else {
    if (!config.websiteZipFile) {
      throw new Error(
        config.sourceMode === "github"
          ? "Pilih repository GitHub dan muat arsipnya terlebih dahulu."
          : "Pilih arsip .zip website terlebih dahulu."
      );
    }
    const analysis = await analyzeWebsiteZip(config.websiteZipFile, config.targetSubfolder);
    if (!analysis.valid || !analysis.entryFile) {
      throw new Error(analysis.error || "Arsip proyek web .zip tidak valid.");
    }
    resolvedEntry = config.entryFile.trim() || analysis.entryFile;

    const srcZip = await JSZip.loadAsync(config.websiteZipFile);
    const rootPrefix = analysis.strippedRootFolder ? `${analysis.strippedRootFolder}/` : "";
    const cleanSubfolder = (config.targetSubfolder || "")
      .trim()
      .replace(/\\/g, "/")
      .replace(/^\/+|\/+$/g, "");
    const subfolderPrefix = cleanSubfolder ? `${cleanSubfolder}/` : "";
    const prebuiltPrefix = analysis.prebuiltOutputDir ? `${analysis.prebuiltOutputDir}/` : "";

    for (const entry of Object.values(srcZip.files)) {
      if (entry.dir) continue;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const rawEntryName = ((entry as any).unsafeOriginalName as string | undefined) || entry.name;
      const checked = normalizeAndValidateZipEntry(rawEntryName);
      if (!checked.ok) {
        throw new Error(checked.reason || "Path berbahaya terdeteksi dalam arsip .zip.");
      }
      if (isIgnoredSystemZipEntry(checked.normalized)) {
        continue;
      }

      let relPath =
        rootPrefix && checked.normalized.startsWith(rootPrefix)
          ? checked.normalized.slice(rootPrefix.length)
          : checked.normalized;

      if (subfolderPrefix) {
        if (!relPath.startsWith(subfolderPrefix)) continue;
        relPath = relPath.slice(subfolderPrefix.length);
      }

      if (!relPath) continue;

      if (analysis.projectKind === "node-web") {
        // Place full source under web_source/ so GitHub Actions compiles Vite/React/Astro first!
        const binaryData = await entry.async("uint8array");
        outZip.file(`web_source/${relPath}`, binaryData);
      } else if (prebuiltPrefix) {
        if (!relPath.startsWith(prebuiltPrefix)) continue;
        const assetRel = relPath.slice(prebuiltPrefix.length);
        if (!assetRel) continue;
        const binaryData = await entry.async("uint8array");
        outZip.file(`app/src/main/assets/www/${assetRel}`, binaryData);
      } else {
        const binaryData = await entry.async("uint8array");
        outZip.file(`app/src/main/assets/www/${relPath}`, binaryData);
      }
    }

    if (analysis.projectKind === "node-web") {
      // Placeholder index until CI builds web_source/ into app/src/main/assets/www/
      outZip.file(
        "app/src/main/assets/www/index.html",
        "<!DOCTYPE html><html><body><p>Sedang menyiapkan aset build...</p></body></html>"
      );
    }
  }

  onProgress?.("Merender ikon launcher Android (mdpi–xxxhdpi)...");
  const mipmaps = await generateMipmapIcons(config.iconFile, config.appName);
  for (const mm of mipmaps) {
    outZip.file(`app/src/main/res/mipmap-${mm.density}/ic_launcher.png`, mm.square);
    outZip.file(`app/src/main/res/mipmap-${mm.density}/ic_launcher_round.png`, mm.round);
  }

  onProgress?.("Menyusun proyek Gradle & Kotlin WebView...");

  outZip.file(
    "gradle/wrapper/gradle-wrapper.properties",
    `distributionBase=GRADLE_USER_HOME
distributionPath=wrapper/dists
distributionUrl=https\\://services.gradle.org/distributions/gradle-8.11.1-bin.zip
networkTimeout=10000
validateDistributionUrl=true
zipStoreBase=GRADLE_USER_HOME
zipStorePath=wrapper/dists
`
  );

  outZip.file(
    "gradle.properties",
    `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
android.enableJetifier=false
kotlin.code.style=official
android.nonTransitiveRClass=true
`
  );

  outZip.file(
    "settings.gradle.kts",
    `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "${escapeKotlinString(ciProjectName)}"
include(":app")
`
  );

  outZip.file(
    "build.gradle.kts",
    `plugins {
    id("com.android.application") version "8.7.3" apply false
    id("org.jetbrains.kotlin.android") version "2.0.21" apply false
}
`
  );

  const minSdkValue = config.minSdk === 26 || config.minSdk === 29 ? config.minSdk : 24;
  const resolvedThemeHex = normalizeHexColor(config.themeColor, "#B91C1C");

  outZip.file(
    "app/build.gradle.kts",
    `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "${safePackageId}"
    compileSdk = 35

    defaultConfig {
        applicationId = "${safePackageId}"
        minSdk = ${minSdkValue}
        targetSdk = 35
        versionCode = ${safeVersionCode}
        versionName = "${escapeKotlinString(safeVersionName)}"
    }

    buildTypes {
        release {
            isDebuggable = false
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    splits {
        abi {
            isEnable = false
        }
        density {
            isEnable = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    androidResources {
        noCompress += listOf("html", "htm", "js", "mjs", "css", "json", "svg", "woff", "woff2", "ttf", "wasm", "mp3", "mp4", "webm", "webp")
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.browser:browser:1.8.0")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("androidx.swiperefreshlayout:swiperefreshlayout:1.1.0")
    implementation("com.google.android.material:material:1.12.0")
}
`
  );

  outZip.file(
    "app/proguard-rules.pro",
    `-keepattributes *Annotation*,Signature,InnerClasses
-keep class ${safePackageId}.** { *; }
-keep class androidx.webkit.** { *; }
-keep class androidx.browser.** { *; }
-keep class androidx.swiperefreshlayout.** { *; }
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-dontwarn android.webkit.**
`
  );

  outZip.file("app/src/main/AndroidManifest.xml", buildAndroidManifestXml(config, liveUrl));

  outZip.file(
    "app/src/main/res/values/strings.xml",
    `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">${escapeAndroidXmlText(config.appName.trim())}</string>
</resources>
`
  );

  outZip.file(
    "app/src/main/res/values/themes.xml",
    `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="Theme.FiiWebApp" parent="Theme.Material3.DayNight.NoActionBar">
        <item name="colorPrimary">${resolvedThemeHex}</item>
        <item name="android:windowBackground">@android:color/white</item>
    </style>
</resources>
`
  );

  outZip.file(
    `app/src/main/java/${packagePath}/MainActivity.kt`,
    buildMainActivityKotlin(config, resolvedEntry, liveUrl)
  );

  onProgress?.("Mengemas arsip proyek Android (.zip)...");
  const blob = await outZip.generateAsync({
    type: "blob",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });

  const safeSlug =
    ciProjectName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "webapp";
  const file = new File([blob], `${safeSlug}-android-webview.zip`, {
    type: "application/zip",
    lastModified: Date.now(),
  });

  return { file, resolvedEntry, ciProjectName };
}
