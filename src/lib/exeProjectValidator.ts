import JSZip from "jszip";
import type { ValidationCheck } from "./projectValidator";

export type ExeDetectedKind =
  | "electron"
  | "web"
  | "android-gradle"
  | "node-cli"
  | "unknown";

export interface ExeProjectAnalysis {
  canBuild: boolean;
  status: "ready" | "warning" | "blocked";
  detectedKind: ExeDetectedKind;
  suggestedRedirectMode?: "web2exe" | "apk" | null;
  summary: string;
  strippedRootFolder: string | null;
  activeRootLabel: string;
  totalFiles: number;
  estimatedSizeBytes: number;
  hasCacheFolders: boolean;
  electronVersion: string | null;
  hasElectronBuilder: boolean;
  mainEntry: string | null;
  packageName: string | null;
  packageVersion: string | null;
  checks: ValidationCheck[];
}

export interface AnalyzeExeOptions {
  maxZipMb?: number;
  targetSubfolder?: string;
}

const SYSTEM_JUNK_BASENAMES = new Set([
  ".ds_store",
  "thumbs.db",
  "desktop.ini",
  "__macosx",
]);

const IGNORED_BLOAT_DIRS = new Set([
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

const BINARY_EXCLUDE_RE = /\.(apk|aab|ipa|exe|msi|dmg|appimage)$/i;

const NATIVE_ADDON_MODULES = [
  "better-sqlite3",
  "sqlite3",
  "sharp",
  "canvas",
  "serialport",
  "ffi-napi",
  "robotjs",
  "node-pty",
  "keytar",
];

function isSystemJunkEntry(normalizedPath: string): boolean {
  const parts = normalizedPath.split("/").filter(Boolean);
  if (parts.length === 0) return true;
  if (parts[0].toLowerCase() === "__macosx") return true;
  if (parts.some((p) => p.toLowerCase() === ".git")) return true;
  const last = parts[parts.length - 1].toLowerCase();
  return SYSTEM_JUNK_BASENAMES.has(last);
}

function isBloatBuildOrDepEntry(normalizedPath: string): boolean {
  const parts = normalizedPath.split("/").filter(Boolean);
  if (parts.some((p) => IGNORED_BLOAT_DIRS.has(p.toLowerCase()))) return true;
  const lower = normalizedPath.toLowerCase();
  if (BINARY_EXCLUDE_RE.test(lower)) return true;
  return false;
}

function validateZipEntryPath(rawName: string): {
  ok: boolean;
  normalized: string;
  reason?: string;
} {
  if (rawName.includes("\\")) {
    return {
      ok: false,
      normalized: rawName,
      reason: `Path mengandung karakter backslash (\\) yang tidak aman: "${rawName}"`,
    };
  }
  const normalized = rawName.replace(/^\/+/, "");
  const parts = normalized.split("/");
  if (rawName.startsWith("/") || parts.some((p) => p === "..")) {
    return {
      ok: false,
      normalized,
      reason: `Terdeteksi potensi Zip-Slip path traversal pada entri: "${rawName}"`,
    };
  }
  return { ok: true, normalized };
}

function detectUnwrappedPrefix(paths: string[]): string | null {
  if (paths.length === 0) return null;
  const firstSegments = new Set<string>();
  for (const p of paths) {
    const idx = p.indexOf("/");
    if (idx <= 0) return null;
    firstSegments.add(p.slice(0, idx));
    if (firstSegments.size > 1) return null;
  }
  return firstSegments.size === 1 ? Array.from(firstSegments)[0] : null;
}

function parseSemverMajorMinor(spec: unknown): { major: number; minor: number } | null {
  if (typeof spec !== "string") return null;
  const match = spec.match(/(\d+)\.(\d+)/);
  if (!match) return null;
  return { major: Number(match[1]), minor: Number(match[2]) };
}

export async function analyzeExeProjectZip(
  input: File | ArrayBuffer | Uint8Array,
  options: AnalyzeExeOptions = {}
): Promise<ExeProjectAnalysis> {
  const fileName = input instanceof File ? input.name : "electron-project.zip";
  const byteSize =
    input instanceof File
      ? input.size
      : input instanceof ArrayBuffer
      ? input.byteLength
      : input.byteLength;

  const failQuick = (
    summary: string,
    check: ValidationCheck,
    detectedKind: ExeDetectedKind = "unknown",
    suggestedRedirectMode: "web2exe" | "apk" | null = null
  ): ExeProjectAnalysis => ({
    canBuild: false,
    status: "blocked",
    detectedKind,
    suggestedRedirectMode,
    summary,
    strippedRootFolder: null,
    activeRootLabel: "/",
    totalFiles: 0,
    estimatedSizeBytes: byteSize,
    hasCacheFolders: false,
    electronVersion: null,
    hasElectronBuilder: false,
    mainEntry: null,
    packageName: null,
    packageVersion: null,
    checks: [check],
  });

  if (byteSize <= 0) {
    return failQuick("File arsip .zip kosong (0 byte).", {
      id: "empty-file",
      label: "Ukuran & Integritas File",
      severity: "error",
      message: `File "${fileName}" berukuran 0 byte dan tidak berisi proyek desktop.`,
      solution: "Pastikan kompresi folder proyek ke .zip selesai sempurna sebelum diunggah.",
    });
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(input);
  } catch (err) {
    return failQuick("File arsip .zip rusak atau tidak dapat dibuka.", {
      id: "zip-corrupt",
      label: "Integritas Arsip ZIP",
      severity: "error",
      message:
        err instanceof Error
          ? `File "${fileName}" gagal dibaca sebagai arsip ZIP (${err.message}).`
          : `File "${fileName}" bukan arsip ZIP yang valid atau terenkripsi kata sandi.`,
      solution: "Kompres ulang folder proyek menjadi .zip standar tanpa password.",
    });
  }

  const fileItems: Array<{
    normalized: string;
    compressedSize: number;
    uncompressedSize: number;
    entry: JSZip.JSZipObject;
  }> = [];
  let hasCacheFolders = false;
  let skippedBloatCount = 0;
  let keptCompressedBytes = 0;

  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rawName = ((entry as any).unsafeOriginalName as string | undefined) || entry.name;
    const checked = validateZipEntryPath(rawName);
    if (!checked.ok) {
      return failQuick("Arsip ditolak karena struktur path tidak aman.", {
        id: "zip-slip",
        label: "Keamanan Path ZIP",
        severity: "error",
        message: checked.reason || "Struktur path arsip mengandung pola berbahaya.",
        solution:
          "Buat ulang file .zip langsung dari root folder proyek menggunakan alat zip standar tanpa path '..'.",
      });
    }

    if (isSystemJunkEntry(checked.normalized)) continue;
    if (isBloatBuildOrDepEntry(checked.normalized)) {
      hasCacheFolders = true;
      skippedBloatCount += 1;
      continue;
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const internalData = (entry as any)._data;
    const compressedSize =
      typeof internalData?.compressedSize === "number" ? internalData.compressedSize : 0;
    const uncompressedSize =
      typeof internalData?.uncompressedSize === "number" ? internalData.uncompressedSize : 0;
    keptCompressedBytes += compressedSize > 0 ? compressedSize : Math.round(uncompressedSize * 0.45);

    fileItems.push({
      normalized: checked.normalized,
      compressedSize,
      uncompressedSize,
      entry,
    });
  }

  if (fileItems.length === 0) {
    return failQuick("Arsip .zip tidak berisi file proyek desktop yang valid.", {
      id: "zip-empty",
      label: "Isi Arsip ZIP",
      severity: "error",
      message: "Tidak ditemukan berkas proyek di dalam arsip (hanya folder kosong, node_modules, atau cache).",
      solution: "Kompres folder proyek Electron yang berisi package.json, skrip main, dan aset aplikasi.",
    });
  }

  const strippedRootFolder = detectUnwrappedPrefix(fileItems.map((i) => i.normalized));
  const unwrappedItems = fileItems.map((item) => ({
    path: strippedRootFolder
      ? item.normalized.slice(strippedRootFolder.length + 1)
      : item.normalized,
    compressedSize: item.compressedSize,
    uncompressedSize: item.uncompressedSize,
    entry: item.entry,
  }));

  const cleanSubfolder = (options.targetSubfolder || "")
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "");
  const subfolderPrefix = cleanSubfolder ? `${cleanSubfolder}/` : "";

  const activeItems = subfolderPrefix
    ? unwrappedItems
        .filter((item) => item.path.startsWith(subfolderPrefix))
        .map((item) => ({
          path: item.path.slice(subfolderPrefix.length),
          compressedSize: item.compressedSize,
          uncompressedSize: item.uncompressedSize,
          entry: item.entry,
        }))
    : unwrappedItems;

  const activeRootLabel = cleanSubfolder
    ? `/${cleanSubfolder}`
    : strippedRootFolder
    ? `/${strippedRootFolder}`
    : "/";

  if (activeItems.length === 0) {
    return failQuick(`Folder target "${cleanSubfolder}" kosong atau tidak ditemukan.`, {
      id: "missing-subfolder",
      label: "Folder Target Proyek",
      severity: "error",
      message: `Subfolder "${cleanSubfolder}" tidak berisi berkas proyek desktop apa pun.`,
      solution: "Pilih root atau subfolder yang benar-benar memuat file package.json proyek Electron.",
    });
  }

  const checks: ValidationCheck[] = [];

  if (skippedBloatCount > 0) {
    checks.push({
      id: "bloat-pruned",
      label: "Filter Otomatis node_modules & Biner Lama",
      severity: "pass",
      message: `${skippedBloatCount.toLocaleString("id-ID")} berkas dependensi/cache/artefak lama (node_modules/, .git/, dist_exe/, *.exe) otomatis diabaikan sebelum kompilasi Windows.`,
    });
  }

  const maxMb = options.maxZipMb || 250;
  const rawFileMb = byteSize / (1024 * 1024);
  const effectiveBytes =
    skippedBloatCount > 0 && keptCompressedBytes > 0
      ? Math.min(byteSize, keptCompressedBytes + 65536)
      : byteSize;
  const effectiveMb = effectiveBytes / (1024 * 1024);

  if (effectiveBytes > maxMb * 1024 * 1024) {
    checks.push({
      id: "size-limit",
      label: "Ukuran Arsip & Kuota Paket",
      severity: "error",
      message: `Ukuran sumber bersih (${effectiveMb.toFixed(1)} MB) melebihi batas unggahan paket Anda saat ini (${maxMb} MB).`,
      solution: "Perkecil aset media di dalam proyek atau upgrade paket untuk kuota arsip lebih besar.",
    });
  } else {
    checks.push({
      id: "size-ok",
      label: "Integritas & Ukuran Arsip",
      severity: "pass",
      message:
        skippedBloatCount > 0 && rawFileMb > effectiveMb + 0.5
          ? `${activeItems.length} berkas sumber bersih (~${effectiveMb.toFixed(2)} MB dari ${rawFileMb.toFixed(1)} MB mentah, bebas Zip-Slip).`
          : `${activeItems.length} berkas siap diperiksa (${effectiveMb.toFixed(2)} MB, bebas Zip-Slip).`,
    });
  }

  const rootPkg = activeItems.find((i) => i.path.toLowerCase() === "package.json");
  const hasGradle = activeItems.some((i) => {
    const base = i.path.split("/").pop()?.toLowerCase();
    return base === "build.gradle" || base === "build.gradle.kts" || base === "gradlew";
  });
  const hasHtml = activeItems.some((i) => {
    const lower = i.path.toLowerCase();
    return lower.endsWith(".html") || lower.endsWith(".htm");
  });

  if (!rootPkg) {
    if (hasGradle) {
      return {
        canBuild: false,
        status: "blocked",
        detectedKind: "android-gradle",
        suggestedRedirectMode: "apk",
        summary: "Arsip ini berisi proyek Android Gradle (bukan proyek Windows Electron).",
        strippedRootFolder,
        activeRootLabel,
        totalFiles: activeItems.length,
        estimatedSizeBytes: byteSize,
        hasCacheFolders,
        electronVersion: null,
        hasElectronBuilder: false,
        mainEntry: null,
        packageName: null,
        packageVersion: null,
        checks: [
          ...checks,
          {
            id: "wrong-platform-android",
            label: "Proyek Android Terdeteksi",
            severity: "error",
            message:
              "Arsip memuat file Gradle Android tanpa package.json desktop. Gunakan menu APK untuk mengompilasi proyek Android.",
            solution: "Pindahkan ke navbar APK -> Build File .APK Langsung.",
          },
        ],
      };
    }

    if (hasHtml) {
      return {
        canBuild: false,
        status: "blocked",
        detectedKind: "web",
        suggestedRedirectMode: "web2exe",
        summary: "Arsip ini berisi berkas HTML web statis tanpa package.json proyek Electron.",
        strippedRootFolder,
        activeRootLabel,
        totalFiles: activeItems.length,
        estimatedSizeBytes: byteSize,
        hasCacheFolders,
        electronVersion: null,
        hasElectronBuilder: false,
        mainEntry: null,
        packageName: null,
        packageVersion: null,
        checks: [
          ...checks,
          {
            id: "wrong-mode-web2exe",
            label: "Gunakan Mode Web ke .EXE",
            severity: "error",
            message:
              "Tidak ditemukan package.json Electron di root proyek, melainkan file HTML web statis.",
            solution:
              "Pindahkan ke sub-mode '02 · Web ke .EXE' -> Mode FILE.ZIP agar FiiTools membungkus HTML Anda ke dalam Electron Portable .EXE secara otomatis.",
          },
        ],
      };
    }

    return {
      canBuild: false,
      status: "blocked",
      detectedKind: "unknown",
      suggestedRedirectMode: null,
      summary: "File package.json proyek desktop Electron tidak ditemukan di root arsip.",
      strippedRootFolder,
      activeRootLabel,
      totalFiles: activeItems.length,
      estimatedSizeBytes: byteSize,
      hasCacheFolders,
      electronVersion: null,
      hasElectronBuilder: false,
      mainEntry: null,
      packageName: null,
      packageVersion: null,
      checks: [
        ...checks,
        {
          id: "missing-package-json",
          label: "Berkas package.json Wajib",
          severity: "error",
          message:
            "Tidak ditemukan file `package.json` di root folder proyek. Runner Windows membutuhkan package.json dengan entry `main` dan dependensi Electron.",
          solution:
            "Pastikan Anda mengompres folder root proyek Electron (atau pilih subfolder yang tepat jika berasal dari monorepo GitHub).",
        },
      ],
    };
  }

  let parsedPkg: {
    name?: string;
    version?: string;
    main?: string;
    scripts?: Record<string, string>;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    build?: Record<string, unknown>;
  };

  try {
    const rawPkgText = await rootPkg.entry.async("text");
    parsedPkg = JSON.parse(rawPkgText) as typeof parsedPkg;
  } catch (err) {
    return failQuick(
      "Format JSON pada file package.json tidak valid.",
      {
        id: "invalid-package-json",
        label: "Validitas JSON package.json",
        severity: "error",
        message: `File package.json tidak dapat di-parse (${err instanceof Error ? err.message : "syntax error"}).`,
        solution: "Periksa tanda koma, kutip, dan kurung kurawal di dalam package.json proyek Anda.",
      },
      "unknown"
    );
  }

  const deps = parsedPkg.dependencies || {};
  const devDeps = parsedPkg.devDependencies || {};
  const allDeps: Record<string, string> = { ...deps, ...devDeps };
  const electronVersion = allDeps.electron || null;
  const hasElectronBuilder = Boolean(
    allDeps["electron-builder"] || parsedPkg.build
  );
  const mainEntry = typeof parsedPkg.main === "string" ? parsedPkg.main.trim() : null;
  const packageName = typeof parsedPkg.name === "string" ? parsedPkg.name.trim() : null;
  const packageVersion = typeof parsedPkg.version === "string" ? parsedPkg.version.trim() : null;
  const buildScript = parsedPkg.scripts?.build || "";

  // Check if user uploaded a standard web app (React/Vite/Next) into Direct EXE mode instead of Web ke .EXE
  const hasWebBundler = Boolean(
    allDeps.vite || allDeps.next || allDeps.astro || allDeps["react-scripts"] || allDeps["@sveltejs/kit"]
  );
  if (!electronVersion && !hasElectronBuilder && hasWebBundler) {
    return {
      canBuild: false,
      status: "blocked",
      detectedKind: "web",
      suggestedRedirectMode: "web2exe",
      summary: "Proyek ini adalah web app (Vite/React/Next) tanpa konfigurasi Electron.",
      strippedRootFolder,
      activeRootLabel,
      totalFiles: activeItems.length,
      estimatedSizeBytes: byteSize,
      hasCacheFolders,
      electronVersion: null,
      hasElectronBuilder: false,
      mainEntry,
      packageName,
      packageVersion,
      checks: [
        ...checks,
        {
          id: "web-project-in-direct-exe",
          label: "Proyek Web Tanpa Electron",
          severity: "error",
          message:
            "Terdeteksi package.json proyek web (Vite/React/Next) tanpa dependensi `electron`. Menu 'Build File .EXE Langsung' khusus untuk proyek Electron desktop.",
          solution:
            "Klik tombol pindah ke '02 · Web ke .EXE' agar FiiTools mengompilasi web Anda sekaligus membungkusnya menjadi Portable .EXE otomatis.",
        },
      ],
    };
  }

  if (!electronVersion) {
    checks.push({
      id: "missing-electron-dep",
      label: "Dependensi Electron",
      severity: "error",
      message:
        "Paket `electron` tidak tercantum pada dependencies maupun devDependencies di package.json.",
      solution:
        "Tambahkan `\"electron\": \"^33.3.1\"` pada `devDependencies` (atau gunakan menu 'Web ke .EXE' jika ini proyek web biasa).",
    });
  } else {
    checks.push({
      id: "electron-dep-ok",
      label: "Dependensi Electron",
      severity: "pass",
      message: `Electron (${electronVersion}) terdeteksi di package.json.`,
    });
  }

  if (deps.electron && !devDeps.electron) {
    checks.push({
      id: "electron-in-deps",
      label: "Lokasi Paket Electron",
      severity: "warn",
      message:
        "`electron` sebaiknya berada di `devDependencies`, bukan `dependencies` (runner akan tetap memproses, namun electron-builder menyarankan pemindahan ke devDependencies).",
      solution: "Pindahkan `\"electron\"` ke bagian `devDependencies` di package.json untuk ukuran .exe paling ramping.",
    });
  }

  if (!mainEntry) {
    checks.push({
      id: "missing-main-entry",
      label: "Entry Point Utama (main)",
      severity: "error",
      message:
        "Field `\"main\"` di package.json belum ditentukan sehingga Electron tidak tahu skrip utama proses desktop yang harus dijalankan.",
      solution: "Tambahkan `\"main\": \"main.js\"` (atau path file utama Electron Anda) pada package.json.",
    });
  } else {
    const cleanMain = mainEntry.replace(/^\.\//, "");
    const mainExists = activeItems.some(
      (i) => i.path === cleanMain || i.path.toLowerCase() === cleanMain.toLowerCase()
    );
    const hasCompilerScript =
      Boolean(buildScript) && !/electron-builder|electron-forge/i.test(buildScript);

    if (!mainExists && !hasCompilerScript) {
      checks.push({
        id: "main-file-missing",
        label: "Berkas Main Process Electron",
        severity: "error",
        message: `package.json menunjuk \`main: "${mainEntry}"\`, tetapi file tersebut tidak ditemukan di dalam arsip.`,
        solution: `Pastikan file "${cleanMain}" disertakan di arsip (atau terdapat script build TypeScript yang menghasilkannya).`,
      });
    } else {
      checks.push({
        id: "main-entry-ok",
        label: "Entry Point Utama Electron",
        severity: "pass",
        message: mainExists
          ? `Entry utama \`${cleanMain}\` tersedia di arsip.`
          : `Entry \`${cleanMain}\` akan dibentuk oleh script build (${buildScript}).`,
      });
    }
  }

  if (!allDeps["electron-builder"]) {
    checks.push({
      id: "builder-auto-fallback",
      label: "Konfigurasi Packaging Portable .EXE",
      severity: "warn",
      message:
        "`electron-builder` belum tercantum di package.json; runner Windows FiiTools akan menggunakan CLI `electron-builder --win portable` secara otomatis.",
      solution: "Opsional: tambahkan `electron-builder` ke devDependencies untuk kontrol versi penuh.",
    });
  } else {
    checks.push({
      id: "builder-ok",
      label: "Electron Builder Ready",
      severity: "pass",
      message: `electron-builder (${allDeps["electron-builder"]}) siap memaketkan Portable .exe (x64).`,
    });
  }

  // Check vite/esbuild peer dependency conflict inside electron-vite or hybrid projects
  const viteVer = parseSemverMajorMinor(allDeps.vite);
  const esbuildVer = parseSemverMajorMinor(allDeps.esbuild);
  if (viteVer && esbuildVer && viteVer.major >= 8 && esbuildVer.major === 0 && esbuildVer.minor < 27) {
    checks.push({
      id: "vite-esbuild-peer",
      label: "Resolusi Dependensi Vite / esbuild",
      severity: "warn",
      message: `Terdeteksi vite@${allDeps.vite} dengan esbuild@${allDeps.esbuild}. Runner Windows CI otomatis menerapkan --legacy-peer-deps agar instalasi tetap berhasil.`,
      solution: "Opsional: selaraskan versi esbuild ke ^0.27.0 jika ingin menjalankan npm ci ketat.",
    });
  }

  const nativeHits = NATIVE_ADDON_MODULES.filter((mod) => Boolean(allDeps[mod]));
  if (nativeHits.length > 0) {
    checks.push({
      id: "native-addons",
      label: "Modul Native Node.js (C++)",
      severity: "warn",
      message: `Proyek menggunakan modul native (${nativeHits.join(", ")}). Runner Windows akan mencoba kompilasi native saat build.`,
      solution: "Pastikan versi modul native mendukung Electron versi target Anda.",
    });
  }

  const hasIco = activeItems.some((i) => i.path.toLowerCase().endsWith(".ico"));
  const hasPngIcon = activeItems.some((i) =>
    /^(build\/)?icon\.png$/i.test(i.path)
  );
  if (!hasIco && !hasPngIcon) {
    checks.push({
      id: "icon-fallback",
      label: "Ikon Aplikasi Windows (.ICO)",
      severity: "warn",
      message: "Tidak ditemukan file .ico atau build/icon.png; runner akan menggunakan ikon standar Electron jika tidak disetel di package.json.",
      solution: "Tambahkan `build/icon.ico` atau `build/icon.png` (256x256 px) agar .exe memiliki ikon khusus.",
    });
  } else {
    checks.push({
      id: "icon-ok",
      label: "Ikon Aplikasi Windows",
      severity: "pass",
      message: hasIco ? "Berkas ikon .ico terdeteksi di arsip." : "Berkas icon.png terdeteksi (otomatis dikonversi ke .ico).",
    });
  }

  const hasErrors = checks.some((c) => c.severity === "error");
  const hasWarnings = checks.some((c) => c.severity === "warn");

  const summary = hasErrors
    ? "Proyek desktop belum dapat dikompilasi ke .EXE karena ada konfigurasi Electron wajib yang kurang."
    : hasWarnings
    ? "Proyek Electron siap dikompilasi ke Windows Portable .EXE dengan beberapa catatan."
    : "Struktur proyek Electron valid dan siap dikompilasi menjadi Windows Portable .EXE.";

  return {
    canBuild: !hasErrors,
    status: hasErrors ? "blocked" : hasWarnings ? "warning" : "ready",
    detectedKind: electronVersion ? "electron" : "node-cli",
    suggestedRedirectMode: null,
    summary,
    strippedRootFolder,
    activeRootLabel,
    totalFiles: activeItems.length,
    estimatedSizeBytes: byteSize,
    hasCacheFolders,
    electronVersion,
    hasElectronBuilder,
    mainEntry,
    packageName,
    packageVersion,
    checks,
  };
}

export async function prepareExeZipForUpload(
  file: File,
  analysis: ExeProjectAnalysis | null,
  targetSubfolder?: string
): Promise<File> {
  const cleanSub = (targetSubfolder || "")
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "");

  if (!cleanSub && !analysis?.strippedRootFolder && !analysis?.hasCacheFolders) {
    return file;
  }

  const loaded = await JSZip.loadAsync(file);
  const rootPrefix = analysis?.strippedRootFolder ? `${analysis.strippedRootFolder}/` : "";
  const fullPrefix = `${rootPrefix}${cleanSub ? `${cleanSub}/` : ""}`;

  const outZip = new JSZip();
  let added = 0;

  for (const [entryName, entry] of Object.entries(loaded.files)) {
    if (entry.dir) continue;
    const normalized = entryName.replace(/\\/g, "/");
    if (fullPrefix && !normalized.startsWith(fullPrefix)) continue;
    const relPath = fullPrefix ? normalized.slice(fullPrefix.length) : normalized;
    if (!relPath || isSystemJunkEntry(relPath) || isBloatBuildOrDepEntry(relPath)) continue;
    const content = await entry.async("uint8array");
    outZip.file(relPath, content);
    added += 1;
  }

  if (added === 0) {
    return file;
  }

  const blob = await outZip.generateAsync({
    type: "blob",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });

  const cleanFileName = file.name.toLowerCase().endsWith(".zip")
    ? file.name
    : `${file.name}.zip`;

  return new File([blob], cleanFileName, {
    type: "application/zip",
    lastModified: Date.now(),
  });
}
