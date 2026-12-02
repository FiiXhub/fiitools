import JSZip from "jszip";
import {
  DEFAULT_HTML_TEMPLATE,
  analyzeHtmlCodeForWebToApk,
  analyzeLiveUrlForWebToApk,
  analyzeWebsiteZip,
  renderDefaultIconPreviewDataUrl,
  sanitizeCiProjectName,
  suggestPackageId,
  validateAppName,
  validatePackageId,
  validateVersionName,
  validateWebsiteUrl,
  type WebSourceMode,
  type ZipAnalysisResult,
} from "./webToApkGenerator";

export {
  DEFAULT_HTML_TEMPLATE,
  analyzeHtmlCodeForWebToApk,
  analyzeLiveUrlForWebToApk,
  analyzeWebsiteZip,
  renderDefaultIconPreviewDataUrl,
  sanitizeCiProjectName,
  suggestPackageId,
  validateAppName,
  validatePackageId,
  validateVersionName,
  validateWebsiteUrl,
  type WebSourceMode,
  type ZipAnalysisResult,
};

export type ExeWindowMode = "normal" | "maximized" | "fullscreen";

export interface ExeWindowConfig {
  mode: ExeWindowMode;
  width: number;
  height: number;
  resizable: boolean;
  hideMenuBar: boolean;
  frameless: boolean;
  alwaysOnTop: boolean;
}

export interface ExeDesktopFeaturesConfig {
  singleInstanceLock: boolean;
  openExternalLinksExternally: boolean;
  persistCookies: boolean;
  allowDownloads: boolean;
  allowDevTools: boolean;
  hardwareAcceleration: boolean;
  userAgentMode: "desktop" | "custom";
  customUserAgent: string;
}

export interface WebToExeConfig {
  sourceMode: WebSourceMode;
  websiteUrl: string;
  htmlCode: string;
  websiteZipFile: File | null;
  targetSubfolder?: string;
  entryFile: string;
  appName: string;
  appId: string;
  versionName: string;
  createRelease: boolean;
  iconFile: File | null;
  windowConfig: ExeWindowConfig;
  features: ExeDesktopFeaturesConfig;
}

const IGNORED_WEB_BLOAT_DIRS = new Set([
  "node_modules",
  ".git",
  ".gradle",
  ".cxx",
  "dist_exe",
  ".next",
  ".nuxt",
  ".svelte-kit",
  ".cache",
  "coverage",
  "__macosx",
]);

const SYSTEM_JUNK_BASENAMES = new Set([
  ".ds_store",
  "thumbs.db",
  "desktop.ini",
  "__macosx",
]);

const BUNDLED_BINARY_EXCLUDE_RE = /\.(apk|aab|ipa|exe|msi|dmg|appimage)$/i;

function isIgnoredEntry(normalizedPath: string): boolean {
  const parts = normalizedPath.split("/").filter(Boolean);
  if (parts.length === 0) return true;
  if (parts.some((seg) => IGNORED_WEB_BLOAT_DIRS.has(seg.toLowerCase()))) return true;
  const last = parts[parts.length - 1].toLowerCase();
  if (SYSTEM_JUNK_BASENAMES.has(last)) return true;
  if (BUNDLED_BINARY_EXCLUDE_RE.test(last)) return true;
  return false;
}

function normalizeZipEntry(rawName: string): { ok: boolean; normalized: string } {
  if (rawName.includes("\\") || rawName.startsWith("/")) {
    return { ok: false, normalized: rawName };
  }
  const normalized = rawName.replace(/^\/+/, "");
  if (normalized.split("/").some((p) => p === "..")) {
    return { ok: false, normalized };
  }
  return { ok: true, normalized };
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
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

async function generateDesktopIconPng(
  iconFile: File | null,
  appName: string
): Promise<Uint8Array> {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context tidak tersedia untuk membuat ikon aplikasi.");
  }

  ctx.clearRect(0, 0, size, size);

  if (iconFile) {
    const img = await loadImageFromFile(iconFile);
    const scale = Math.max(size / img.width, size / img.height);
    const drawW = img.width * scale;
    const drawH = img.height * scale;
    const dx = (size - drawW) / 2;
    const dy = (size - drawH) / 2;
    ctx.drawImage(img, dx, dy, drawW, drawH);
    return canvasToPngBytes(canvas);
  }

  const words = appName.trim().split(/\s+/).filter(Boolean);
  const initials =
    words.length >= 2
      ? `${words[0][0]}${words[1][0]}`.toUpperCase()
      : (words[0]?.slice(0, 2) || "FT").toUpperCase();

  const pad = 12;
  const r = 48;
  ctx.beginPath();
  ctx.moveTo(pad + r, pad);
  ctx.lineTo(size - pad - r, pad);
  ctx.quadraticCurveTo(size - pad, pad, size - pad, pad + r);
  ctx.lineTo(size - pad, size - pad - r);
  ctx.quadraticCurveTo(size - pad, size - pad, size - pad - r, size - pad);
  ctx.lineTo(pad + r, size - pad);
  ctx.quadraticCurveTo(pad, size - pad, pad, size - pad - r);
  ctx.lineTo(pad, pad + r);
  ctx.quadraticCurveTo(pad, pad, pad + r, pad);
  ctx.closePath();

  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, "#111216");
  grad.addColorStop(1, "#b91c1c");
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.font = "700 94px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(initials, size / 2, size * 0.52);

  return canvasToPngBytes(canvas);
}

function buildOfflineFallbackHtml(appName: string, targetUrl: string): string {
  const safeName = appName.replace(/[<>&"]/g, "");
  const safeUrl = targetUrl.replace(/[<>&"]/g, "");
  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>${safeName} - Koneksi Terputus</title>
  <style>
    body {
      margin: 0;
      font-family: "Segoe UI", system-ui, sans-serif;
      background: #f4f5f7;
      color: #111216;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
    }
    .card {
      max-width: 440px;
      width: 100%;
      background: #ffffff;
      border: 1px solid #e2e4ea;
      border-radius: 16px;
      padding: 28px;
      box-shadow: 0 12px 32px rgba(17, 18, 22, 0.08);
    }
    h1 { margin: 0 0 10px; font-size: 20px; }
    p { margin: 0 0 18px; font-size: 14px; line-height: 1.6; color: #5a606e; }
    code {
      display: block;
      margin-bottom: 18px;
      padding: 10px 12px;
      background: #f8f9fb;
      border: 1px solid #e2e4ea;
      border-radius: 10px;
      font-size: 12px;
      word-break: break-all;
    }
    button {
      width: 100%;
      border: 0;
      border-radius: 10px;
      background: #b91c1c;
      color: #fff;
      font-size: 14px;
      font-weight: 600;
      padding: 12px 16px;
      cursor: pointer;
    }
    button:hover { background: #991b1b; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Tidak Dapat Menghubungi Server</h1>
    <p><strong>${safeName}</strong> memerlukan koneksi internet aktif untuk memuat halaman berikut:</p>
    <code>${safeUrl}</code>
    <button onclick="window.location.href=${JSON.stringify(targetUrl)}">Muat Ulang Halaman</button>
  </div>
</body>
</html>`;
}

function buildElectronMainCjs(config: WebToExeConfig, liveUrl: string | null, entryFile: string): string {
  const safeAppName = config.appName.trim() || "FiiTools Desktop App";
  const runtimeCfg = {
    appName: safeAppName,
    liveUrl,
    entryFile: entryFile.replace(/^\/+/, "") || "index.html",
    windowConfig: config.windowConfig,
    features: config.features,
  };

  return `/* Auto-generated by FiiTools Portable EXE Engine */
const { app, BrowserWindow, Menu, shell } = require("electron");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const CONFIG = ${JSON.stringify(runtimeCfg, null, 2)};

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8"
};

if (!CONFIG.features.hardwareAcceleration) {
  app.disableHardwareAcceleration();
}

let mainWindow = null;
let staticServer = null;

function resolveAllowedHost(urlStr) {
  try {
    const h = new URL(urlStr).hostname.toLowerCase();
    return h.startsWith("www.") ? h.slice(4) : h;
  } catch {
    return "";
  }
}

const PRIMARY_HOST = CONFIG.liveUrl ? resolveAllowedHost(CONFIG.liveUrl) : "127.0.0.1";

function isSameAppUrl(targetUrl) {
  try {
    const parsed = new URL(targetUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    const h = parsed.hostname.toLowerCase();
    const norm = h.startsWith("www.") ? h.slice(4) : h;
    if (!CONFIG.liveUrl) {
      return h === "127.0.0.1" || h === "localhost";
    }
    return norm === PRIMARY_HOST;
  } catch {
    return false;
  }
}

function safeOpenExternal(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (["https:", "http:", "mailto:", "tel:"].includes(parsed.protocol)) {
      void shell.openExternal(rawUrl);
    }
  } catch {
    // ignore malformed URL
  }
}

function startLocalStaticServer() {
  return new Promise((resolve, reject) => {
    const wwwDir = path.resolve(__dirname, "..", "app_www");
    const server = http.createServer((req, res) => {
      try {
        const cleanReqUrl = (req.url || "/").split("?")[0];
        let relPath = decodeURIComponent(cleanReqUrl).replace(/^\\/+/, "");
        if (!relPath) relPath = CONFIG.entryFile || "index.html";

        let resolved = path.resolve(wwwDir, relPath);
        if (resolved !== wwwDir && !resolved.startsWith(wwwDir + path.sep)) {
          res.statusCode = 403;
          res.end("Forbidden");
          return;
        }

        if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
          const indexInDir = path.join(resolved, "index.html");
          if (fs.existsSync(indexInDir)) {
            resolved = indexInDir;
          } else {
            resolved = path.resolve(wwwDir, CONFIG.entryFile || "index.html");
          }
        }

        if (!fs.existsSync(resolved)) {
          res.statusCode = 404;
          res.end("Not Found");
          return;
        }

        const ext = path.extname(resolved).toLowerCase();
        res.setHeader("Content-Type", MIME_TYPES[ext] || "application/octet-stream");
        fs.createReadStream(resolved).pipe(res);
      } catch {
        res.statusCode = 500;
        res.end("Internal Error");
      }
    });

    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      staticServer = server;
      resolve(\`http://127.0.0.1:\${port}/\${CONFIG.entryFile || "index.html"}\`);
    });
  });
}

async function createMainWindow() {
  const wCfg = CONFIG.windowConfig;
  const fCfg = CONFIG.features;

  const iconCandidate = path.resolve(__dirname, "..", "build", "icon.ico");
  const iconPngCandidate = path.resolve(__dirname, "..", "build", "icon.png");
  const resolvedIcon = fs.existsSync(iconCandidate)
    ? iconCandidate
    : fs.existsSync(iconPngCandidate)
    ? iconPngCandidate
    : undefined;

  if (wCfg.hideMenuBar) {
    Menu.setApplicationMenu(null);
  }

  const partitionName = fCfg.persistCookies ? "persist:fiitools_app" : undefined;

  mainWindow = new BrowserWindow({
    title: CONFIG.appName,
    width: Math.max(480, Number(wCfg.width) || 1280),
    height: Math.max(360, Number(wCfg.height) || 800),
    resizable: Boolean(wCfg.resizable),
    frame: !wCfg.frameless,
    alwaysOnTop: Boolean(wCfg.alwaysOnTop),
    autoHideMenuBar: Boolean(wCfg.hideMenuBar),
    fullscreen: wCfg.mode === "fullscreen",
    backgroundColor: "#ffffff",
    icon: resolvedIcon,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      devTools: Boolean(fCfg.allowDevTools),
      partition: partitionName,
    },
  });

  if (wCfg.mode === "maximized") {
    mainWindow.maximize();
  }

  if (fCfg.userAgentMode === "custom" && fCfg.customUserAgent && fCfg.customUserAgent.trim()) {
    mainWindow.webContents.userAgent = fCfg.customUserAgent.trim();
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (fCfg.openExternalLinksExternally && !isSameAppUrl(url)) {
      safeOpenExternal(url);
      return { action: "deny" };
    }
    if (isSameAppUrl(url)) {
      mainWindow.loadURL(url);
    }
    return { action: "deny" };
  });

  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (fCfg.openExternalLinksExternally && !isSameAppUrl(url)) {
      event.preventDefault();
      safeOpenExternal(url);
    }
  });

  mainWindow.webContents.session.on("will-download", (event) => {
    if (!fCfg.allowDownloads) {
      event.preventDefault();
    }
  });

  mainWindow.webContents.on("did-fail-load", (_event, errorCode, _desc, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return;
    if (validatedURL && validatedURL.startsWith("http") && CONFIG.liveUrl) {
      const offlineHtml = path.resolve(__dirname, "offline.html");
      if (fs.existsSync(offlineHtml)) {
        void mainWindow.loadFile(offlineHtml);
      }
    }
  });

  if (CONFIG.liveUrl) {
    await mainWindow.loadURL(CONFIG.liveUrl);
  } else {
    const localUrl = await startLocalStaticServer();
    await mainWindow.loadURL(localUrl);
  }

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

if (CONFIG.features.singleInstanceLock) {
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
  } else {
    app.on("second-instance", () => {
      if (mainWindow) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.focus();
      }
    });
  }
}

app.whenReady().then(() => {
  void createMainWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createMainWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (staticServer) {
    try { staticServer.close(); } catch {}
    staticServer = null;
  }
  if (process.platform !== "darwin") {
    app.quit();
  }
});
`;
}

export async function generateWebToExeArchive(
  config: WebToExeConfig,
  onProgress?: (stage: string) => void
): Promise<{ file: File; ciProjectName: string }> {
  const appName = config.appName.trim() || "FiiTools Desktop App";
  const appId = config.appId.trim() || suggestPackageId(appName);
  const versionName = config.versionName.trim() || "1.0.0";
  const safeArtifactBase =
    appName
      .replace(/[^a-zA-Z0-9._-]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40) || "FiiToolsApp";

  const zip = new JSZip();

  onProgress?.("Membuat konfigurasi Electron Portable & ikon desktop...");

  const iconPng = await generateDesktopIconPng(config.iconFile, appName);
  zip.file("build/icon.png", iconPng);

  const packageJson = {
    name:
      appName
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, "-")
        .replace(/^-|-$/g, "") || "fiitools-desktop-app",
    version: versionName.replace(/[^0-9A-Za-z.-]/g, "") || "1.0.0",
    description: `${appName} — Generated by FiiTools Portable EXE Builder`,
    main: "electron/main.cjs",
    scripts: {
      start: "electron .",
      "build:exe": "electron-builder --win portable --x64",
    },
    devDependencies: {
      electron: "33.3.1",
      "electron-builder": "25.1.8",
    },
    build: {
      appId,
      productName: appName,
      directories: {
        output: "dist_exe",
        buildResources: "build",
      },
      files: ["electron/**/*", "app_www/**/*", "build/**/*", "package.json"],
      win: {
        target: [{ target: "portable", arch: ["x64"] }],
        icon: "build/icon.ico",
      },
      portable: {
        artifactName: `${safeArtifactBase}-\${version}-win-portable.exe`,
      },
    },
  };

  zip.file("package.json", JSON.stringify(packageJson, null, 2));

  let liveUrl: string | null = null;
  let resolvedEntryFile = config.entryFile || "index.html";

  if (config.sourceMode === "url") {
    const urlErr = validateWebsiteUrl(config.websiteUrl);
    if (urlErr) throw new Error(urlErr);
    liveUrl = config.websiteUrl.trim();
    zip.file("electron/offline.html", buildOfflineFallbackHtml(appName, liveUrl));
  } else if (config.sourceMode === "html") {
    const htmlContent = config.htmlCode.trim();
    if (!htmlContent) {
      throw new Error("Kode HTML tidak boleh kosong.");
    }
    zip.file("app_www/index.html", htmlContent);
    resolvedEntryFile = "index.html";
  } else {
    if (!config.websiteZipFile) {
      throw new Error("Arsip sumber web .zip belum dimuat.");
    }

    onProgress?.("Menganalisis & menyusun aset web untuk Electron...");
    const analysis = await analyzeWebsiteZip(config.websiteZipFile, config.targetSubfolder);
    if (!analysis.valid) {
      throw new Error(analysis.error || "Arsip website tidak valid.");
    }

    const loaded = await JSZip.loadAsync(config.websiteZipFile);
    const rootPrefix = analysis.strippedRootFolder ? `${analysis.strippedRootFolder}/` : "";
    const cleanSub = (config.targetSubfolder || "")
      .trim()
      .replace(/\\/g, "/")
      .replace(/^\/+|\/+$/g, "");
    const subPrefix = cleanSub ? `${cleanSub}/` : "";
    const combinedPrefix = `${rootPrefix}${subPrefix}`;

    if (analysis.projectKind === "node-web") {
      onProgress?.("Menyiapkan web_source/ agar dikompilasi otomatis sebelum packaging .EXE...");
      for (const [entryName, entry] of Object.entries(loaded.files)) {
        if (entry.dir) continue;
        const checked = normalizeZipEntry(entryName);
        if (!checked.ok) continue;
        if (isIgnoredEntry(checked.normalized)) continue;
        if (combinedPrefix && !checked.normalized.startsWith(combinedPrefix)) continue;
        const rel = combinedPrefix ? checked.normalized.slice(combinedPrefix.length) : checked.normalized;
        if (!rel) continue;
        const data = await entry.async("uint8array");
        zip.file(`web_source/${rel}`, data);
      }
      resolvedEntryFile = "index.html";
    } else {
      const prebuiltPrefix = analysis.prebuiltOutputDir ? `${analysis.prebuiltOutputDir}/` : "";
      for (const [entryName, entry] of Object.entries(loaded.files)) {
        if (entry.dir) continue;
        const checked = normalizeZipEntry(entryName);
        if (!checked.ok) continue;
        if (isIgnoredEntry(checked.normalized)) continue;
        if (combinedPrefix && !checked.normalized.startsWith(combinedPrefix)) continue;
        let rel = combinedPrefix ? checked.normalized.slice(combinedPrefix.length) : checked.normalized;
        if (prebuiltPrefix) {
          if (!rel.startsWith(prebuiltPrefix)) continue;
          rel = rel.slice(prebuiltPrefix.length);
        }
        if (!rel) continue;
        const data = await entry.async("uint8array");
        zip.file(`app_www/${rel}`, data);
      }
      resolvedEntryFile = analysis.entryFile || "index.html";
    }
  }

  zip.file("electron/main.cjs", buildElectronMainCjs(config, liveUrl, resolvedEntryFile));
  zip.file(
    "electron/fiitools_meta.json",
    JSON.stringify(
      {
        mode: config.sourceMode,
        appName,
        appId,
        versionName,
        generatedAt: new Date().toISOString(),
      },
      null,
      2
    )
  );

  onProgress?.("Mengemas arsip proyek Electron Portable (.zip)...");

  const blob = await zip.generateAsync({
    type: "blob",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });

  const ciProjectName = sanitizeCiProjectName(appName);
  const slug =
    ciProjectName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "app";

  const outFile = new File([blob], `${slug}-win-electron.zip`, {
    type: "application/zip",
    lastModified: Date.now(),
  });

  return { file: outFile, ciProjectName };
}
