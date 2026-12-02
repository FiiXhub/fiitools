import JSZip from "jszip";
import type { BuildType } from "../types/build";

export type ValidationSeverity = "pass" | "warn" | "error";

export interface ValidationCheck {
  id: string;
  label: string;
  severity: ValidationSeverity;
  message: string;
  solution?: string;
}

export type AndroidDetectedKind =
  | "android-gradle"
  | "web"
  | "flutter"
  | "react-native"
  | "unknown";

export interface AndroidProjectAnalysis {
  canBuild: boolean;
  status: "ready" | "warning" | "blocked";
  detectedKind: AndroidDetectedKind;
  suggestedRedirectMode?: "web2apk" | null;
  summary: string;
  strippedRootFolder: string | null;
  activeRootLabel: string;
  totalFiles: number;
  estimatedSizeBytes: number;
  hasCacheFolders: boolean;
  applicationId: string | null;
  gradleVersion: string | null;
  hasGradleWrapperJar: boolean;
  hasGradlew: boolean;
  checks: ValidationCheck[];
}

export interface AnalyzeAndroidOptions {
  buildType: BuildType;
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
  "build",
  ".next",
  ".nuxt",
  ".svelte-kit",
  ".cache",
  "coverage",
  "__macosx",
]);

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
  if ((lower.endsWith(".apk") || lower.endsWith(".aab")) && !lower.includes("/src/")) {
    return true;
  }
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

export async function analyzeAndroidProjectZip(
  input: File | ArrayBuffer | Uint8Array,
  optionsOrFileName: AnalyzeAndroidOptions | string,
  maybeOptions?: AnalyzeAndroidOptions
): Promise<AndroidProjectAnalysis> {
  const fileName =
    typeof optionsOrFileName === "string"
      ? optionsOrFileName
      : input instanceof File
      ? input.name
      : "project.zip";
  const options: AnalyzeAndroidOptions =
    typeof optionsOrFileName === "string"
      ? maybeOptions || { buildType: "debug" }
      : optionsOrFileName;

  const byteSize =
    input instanceof File
      ? input.size
      : input instanceof ArrayBuffer
      ? input.byteLength
      : input.byteLength;

  const failQuick = (
    summary: string,
    check: ValidationCheck,
    detectedKind: AndroidDetectedKind = "unknown",
    suggestedRedirectMode: "web2apk" | null = null
  ): AndroidProjectAnalysis => ({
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
    applicationId: null,
    gradleVersion: null,
    hasGradleWrapperJar: false,
    hasGradlew: false,
    checks: [check],
  });

  if (byteSize <= 0) {
    return failQuick("File arsip .zip kosong (0 byte).", {
      id: "empty-file",
      label: "Ukuran & Integritas File",
      severity: "error",
      message: `File "${fileName}" berukuran 0 byte dan tidak berisi proyek Android.`,
      solution: "Pastikan proses kompresi folder proyek ke .zip sudah selesai sempurna sebelum memilih file.",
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
      solution:
        "Kompres ulang folder proyek Anda menjadi file .zip standar (tanpa enkripsi password / format .rar/.7z yang diganti ekstensi).",
    });
  }

  const fileItems: Array<{ normalized: string; compressedSize: number; uncompressedSize: number; entry: JSZip.JSZipObject }> = [];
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
          "Buat ulang file .zip langsung dari root folder proyek menggunakan alat zip standar tanpa path relatif '..'.",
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

    fileItems.push({ normalized: checked.normalized, compressedSize, uncompressedSize, entry });
  }

  if (fileItems.length === 0) {
    return failQuick("Arsip .zip tidak berisi file proyek yang valid.", {
      id: "zip-empty",
      label: "Isi Arsip ZIP",
      severity: "error",
      message: "Tidak ditemukan file di dalam arsip (hanya folder kosong, cache build, atau file sistem).",
      solution: "Kompres folder proyek Android yang berisi build.gradle, gradle.properties, app/, dan folder src/.",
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

  const activeRootLabel = cleanSubfolder ? `/${cleanSubfolder}` : strippedRootFolder ? `/${strippedRootFolder}` : "/";

  if (activeItems.length === 0) {
    return failQuick(`Folder target "${cleanSubfolder}" kosong atau tidak ditemukan.`, {
      id: "missing-subfolder",
      label: "Folder Target Proyek",
      severity: "error",
      message: `Subfolder "${cleanSubfolder}" tidak berisi berkas apa pun di dalam arsip/repository.`,
      solution: "Pilih folder root atau subfolder yang benar-benar memuat file build.gradle proyek Android.",
    });
  }

  const checks: ValidationCheck[] = [];

  if (skippedBloatCount > 0) {
    checks.push({
      id: "bloat-pruned",
      label: "Filter Otomatis node_modules, Cache & APK Lama",
      severity: "pass",
      message: `${skippedBloatCount.toLocaleString("id-ID")} berkas dependensi/cache/artefak lama (node_modules/, .gradle/, build/, *.apk) otomatis diabaikan & dipangkas sebelum kompilasi.`,
    });
  }

  // 1. Check plan max ZIP size using cleaned archive footprint when bloat directories were filtered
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
      solution:
        "Kompres aset media/video/font berukuran besar di dalam folder proyek atau upgrade ke paket dengan kuota lebih besar.",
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

  // Locate key project markers
  const lowerMap = new Map<string, { path: string; entry: JSZip.JSZipObject }>();
  for (const item of activeItems) {
    lowerMap.set(item.path.toLowerCase(), item);
  }

  const gradlewItems = activeItems.filter(
    (i) => i.path === "gradlew" || i.path.endsWith("/gradlew")
  );
  const settingsItems = activeItems.filter((i) => {
    const base = i.path.split("/").pop()?.toLowerCase();
    return base === "settings.gradle" || base === "settings.gradle.kts";
  });
  const buildGradleItems = activeItems.filter((i) => {
    const base = i.path.split("/").pop()?.toLowerCase();
    return base === "build.gradle" || base === "build.gradle.kts";
  });
  const gradlePropsItem = activeItems.find(
    (i) => i.path.toLowerCase() === "gradle.properties"
  );
  const manifestItems = activeItems.filter(
    (i) => i.path.split("/").pop()?.toLowerCase() === "androidmanifest.xml"
  );
  const pubspecItem = activeItems.find(
    (i) => i.path.toLowerCase() === "pubspec.yaml"
  );
  const pkgItem = activeItems.find((i) => i.path.toLowerCase() === "package.json");
  const indexHtmlItem = activeItems.find(
    (i) => i.path.toLowerCase() === "index.html"
  );
  const wrapperJarItem = activeItems.find((i) =>
    i.path.toLowerCase().endsWith("gradle/wrapper/gradle-wrapper.jar")
  );
  const wrapperPropsItem = activeItems.find((i) =>
    i.path.toLowerCase().endsWith("gradle/wrapper/gradle-wrapper.properties")
  );
  const tomlItems = activeItems.filter((i) =>
    i.path.toLowerCase().endsWith("libs.versions.toml")
  );

  // Determine if Web project uploaded into Menu 1 by mistake
  if (buildGradleItems.length === 0 && gradlewItems.length === 0 && settingsItems.length === 0) {
    const hasWebFiles = Boolean(pkgItem || indexHtmlItem || activeItems.some((i) => i.path.toLowerCase().endsWith(".html")));
    if (hasWebFiles) {
      return {
        canBuild: false,
        status: "blocked",
        detectedKind: "web",
        suggestedRedirectMode: "web2apk",
        summary: "Arsip ini berisi proyek Website (HTML/React/Vite), bukan proyek Android Studio Gradle.",
        strippedRootFolder,
        activeRootLabel,
        totalFiles: activeItems.length,
        estimatedSizeBytes: byteSize,
        hasCacheFolders,
        applicationId: null,
        gradleVersion: null,
        hasGradleWrapperJar: false,
        hasGradlew: false,
        checks: [
          ...checks,
          {
            id: "wrong-menu-web",
            label: "Jenis Proyek Tidak Cocok untuk Menu Ini",
            severity: "error",
            message:
              "Arsip Anda berisi kode Website (index.html / package.json), sedangkan menu 'Build File .APK Langsung' khusus untuk proyek Android native (build.gradle & AndroidManifest.xml).",
            solution:
              "Gunakan menu 'Web ke .APK' agar FiiTools membungkus proyek web Anda menjadi aplikasi Android .apk secara otomatis.",
          },
        ],
      };
    }

    if (pubspecItem) {
      return {
        canBuild: false,
        status: "blocked",
        detectedKind: "flutter",
        suggestedRedirectMode: null,
        summary: "Proyek Flutter tidak menemukan folder android/ atau Gradle.",
        strippedRootFolder,
        activeRootLabel,
        totalFiles: activeItems.length,
        estimatedSizeBytes: byteSize,
        hasCacheFolders,
        applicationId: null,
        gradleVersion: null,
        hasGradleWrapperJar: false,
        hasGradlew: false,
        checks: [
          ...checks,
          {
            id: "flutter-missing-android",
            label: "Struktur Proyek Flutter",
            severity: "error",
            message:
              "Ditemukan pubspec.yaml (Flutter) tanpa skrip Android Gradle. Selain itu, cloud runner FiiTools saat ini hanya mengeksekusi Gradle + JDK 21 tanpa Flutter SDK.",
            solution:
              "Jalankan 'flutter build apk --release' secara lokal pada proyek Flutter Anda, atau gunakan proyek Android native (Kotlin/Java/Gradle).",
          },
        ],
      };
    }

    return {
      canBuild: false,
      status: "blocked",
      detectedKind: "unknown",
      suggestedRedirectMode: null,
      summary: "Skrip Android Gradle (build.gradle / gradlew) tidak ditemukan di dalam arsip.",
      strippedRootFolder,
      activeRootLabel,
      totalFiles: activeItems.length,
      estimatedSizeBytes: byteSize,
      hasCacheFolders,
      applicationId: null,
      gradleVersion: null,
      hasGradleWrapperJar: false,
      hasGradlew: false,
      checks: [
        ...checks,
        {
          id: "missing-gradle-files",
          label: "Konfigurasi Gradle Android",
          severity: "error",
          message:
            "Tidak ditemukan file build.gradle, build.gradle.kts, settings.gradle, ataupun gradlew di dalam arsip.",
          solution:
            "Pastikan Anda mengompres folder root proyek Android (yang berisi file build.gradle dan folder app/), bukan hanya folder assets atau source parsial.",
        },
      ],
    };
  }

  // Read Gradle, TOML, Manifest, Package.json texts for deep verification
  const gradleTexts = await Promise.all(
    buildGradleItems.slice(0, 12).map(async (i) => ({
      path: i.path,
      text: await i.entry.async("text"),
    }))
  );
  const settingsTexts = await Promise.all(
    settingsItems.slice(0, 4).map(async (i) => ({
      path: i.path,
      text: await i.entry.async("text"),
    }))
  );
  const tomlTexts = await Promise.all(
    tomlItems.slice(0, 4).map(async (i) => ({
      path: i.path,
      text: await i.entry.async("text"),
    }))
  );

  const combinedGradleAndToml = [
    ...gradleTexts.map((g) => g.text),
    ...settingsTexts.map((s) => s.text),
    ...tomlTexts.map((t) => t.text),
  ].join("\n");

  // Check Flutter Gradle Plugin inside Android subfolder
  const usesFlutterPlugin =
    Boolean(pubspecItem) ||
    /dev\.flutter\.flutter-gradle-plugin|flutter\.gradle|FlutterPlugin|flutter\.compileSdkVersion/i.test(
      combinedGradleAndToml
    );

  let detectedKind: AndroidDetectedKind = "android-gradle";
  if (usesFlutterPlugin) {
    detectedKind = "flutter";
    checks.push({
      id: "flutter-sdk-unsupported",
      label: "Ketergantungan Flutter SDK",
      severity: "error",
      message:
        "Proyek ini bergantung pada Flutter Gradle Plugin / Flutter SDK (`flutter-gradle-plugin`), sementara cloud runner FiiTools menjalankan JDK 21 + Android SDK tanpa Flutter SDK.",
      solution:
        "Kompilasi proyek Flutter menggunakan perintah lokal `flutter build apk --release` di komputer Anda (atau CI khusus Flutter). Menu ini dikhususkan untuk proyek Android Gradle murni (Java/Kotlin/WebView/Capacitor standalone).",
    });
  }

  // Check React Native / Expo dependency without node_modules
  let isReactNative = false;
  if (pkgItem) {
    const pkgTxt = await pkgItem.entry.async("text");
    if (/"react-native"\s*:|"expo"\s*:/i.test(pkgTxt)) {
      isReactNative = true;
      detectedKind = "react-native";
      const hasNodeModules = activeItems.some((i) =>
        i.path.includes("node_modules/")
      );
      if (!hasNodeModules) {
        checks.push({
          id: "rn-missing-node-modules",
          label: "Dependensi React Native / Expo",
          severity: "warn",
          message:
            "Terdeteksi proyek React Native / Expo tanpa folder `node_modules/`. Sebagian besar skrip Gradle React Native gagal jika modul `@react-native/gradle-plugin` atau `node_modules` tidak tersedia saat build.",
          solution:
            "Pastikan dependensi `node_modules/react-native` tersedia atau bundel JavaScript sudah dipaketkan ke `assets/index.android.bundle` sebelum mengunggah, agar Gradle tidak gagal memanggil Node.",
        });
      }
    }
  }

  // Check Gradle depth relative to runner (build-apk.yml uses find -maxdepth 4)
  const shallowestGradleMarkerDepth = Math.min(
    ...[
      ...gradlewItems.map((i) => i.path.split("/").length),
      ...settingsItems.map((i) => i.path.split("/").length),
      ...buildGradleItems.map((i) => i.path.split("/").length),
    ]
  );
  if (!cleanSubfolder && shallowestGradleMarkerDepth > 3) {
    checks.push({
      id: "gradle-depth",
      label: "Kedalaman Direktori Proyek",
      severity: "warn",
      message: `File Gradle berada di subfolder yang cukup dalam (kedalaman ${shallowestGradleMarkerDepth} folder).`,
      solution:
        "Pilih subfolder proyek langsung (atau kompres langsung isi folder proyek root) agar runner langsung menemukan root Gradle.",
    });
  }

  // Check Gradle wrapper consistency
  let gradleVersion: string | null = null;
  if (wrapperPropsItem) {
    const propsText = await wrapperPropsItem.entry.async("text");
    const verMatch = propsText.match(/gradle-([0-9]+\.[0-9]+(?:\.[0-9]+)?)-(?:bin|all)\.zip/i);
    if (verMatch) {
      gradleVersion = verMatch[1];
      const major = Number(gradleVersion.split(".")[0]);
      if (Number.isFinite(major) && major < 7) {
        checks.push({
          id: "gradle-old-jdk21",
          label: "Kompatibilitas Versi Gradle dengan JDK 21",
          severity: "warn",
          message: `Proyek menggunakan Gradle versi ${gradleVersion}. Cloud runner memakai JDK 21 yang sering bermasalah dengan Gradle di bawah versi 7.3.`,
          solution:
            "Perbarui `distributionUrl` di `gradle/wrapper/gradle-wrapper.properties` ke Gradle 8.x bila terjadi error kompilasi Java.",
        });
      }
    }
  }

  const hasGradlew = gradlewItems.length > 0;
  const hasGradleWrapperJar = Boolean(wrapperJarItem);
  if (hasGradlew && !hasGradleWrapperJar) {
    checks.push({
      id: "missing-wrapper-jar",
      label: "Gradle Wrapper (gradlew vs gradle-wrapper.jar)",
      severity: "error",
      message:
        "File `gradlew` ditemukan, tetapi `gradle/wrapper/gradle-wrapper.jar` TIDAK ADA di dalam arsip! Saat build dijalankan, `./gradlew` akan langsung gagal dengan error 'Could not find or load main class org.gradle.wrapper.GradleWrapperMain'.",
      solution:
        "Sertakan file `gradle/wrapper/gradle-wrapper.jar` ke dalam arsip (atau hapus file `gradlew` & `gradlew.bat` agar server FiiTools otomatis memakai Gradle 8 bawaan runner).",
    });
  } else if (hasGradlew && hasGradleWrapperJar) {
    checks.push({
      id: "wrapper-ok",
      label: "Gradle Wrapper Lengkap",
      severity: "pass",
      message: `Skrip gradlew & gradle-wrapper.jar tersedia${gradleVersion ? ` (Gradle ${gradleVersion})` : ""}.`,
    });
  } else {
    checks.push({
      id: "no-gradlew-fallback",
      label: "Mode Runner Gradle Otomatis",
      severity: "pass",
      message: `Skrip gradlew tidak disertakan; cloud runner akan menyiapkan Gradle ${gradleVersion || "8.11.1"} secara otomatis.`,
    });
  }

  if (buildGradleItems.length === 0) {
    checks.push({
      id: "missing-build-gradle",
      label: "Skrip build.gradle(.kts)",
      severity: "error",
      message:
        "File `build.gradle` atau `build.gradle.kts` tidak ditemukan di dalam proyek maupun modul `:app`. Tanpa berkas ini Gradle tidak mengetahui target SDK, dependensi, atau modul APK yang harus dibangun.",
      solution:
        "Pastikan root proyek dan folder `app/` memiliki file `build.gradle` atau `build.gradle.kts` yang utuh sebelum diunggah.",
    });
  }

  if (!gradlePropsItem) {
    checks.push({
      id: "missing-gradle-properties",
      label: "Konfigurasi gradle.properties",
      severity: "warn",
      message:
        "File `gradle.properties` tidak ditemukan di root proyek Android. Tanpa `android.useAndroidX=true` dan konfigurasi JVM heap, sebagian proyek Android modern dapat gagal saat kompilasi resource.",
      solution:
        "Tambahkan file `gradle.properties` di root proyek dengan isi minimal `android.useAndroidX=true` dan `org.gradle.jvmargs=-Xmx2048m`.",
    });
  } else {
    const propsBody = await gradlePropsItem.entry.async("text");
    const hasAndroidX = /android\.useAndroidX\s*=\s*true/i.test(propsBody);
    checks.push(
      hasAndroidX
        ? {
            id: "gradle-properties-ok",
            label: "Konfigurasi gradle.properties",
            severity: "pass",
            message: "File gradle.properties ditemukan dengan android.useAndroidX=true.",
          }
        : {
            id: "gradle-properties-androidx",
            label: "Konfigurasi gradle.properties",
            severity: "warn",
            message:
              "File gradle.properties ditemukan, namun properti `android.useAndroidX=true` belum disetel.",
            solution: "Tambahkan `android.useAndroidX=true` di gradle.properties jika proyek menggunakan dependensi AndroidX.",
          }
    );
  }

  // Check com.android.application plugin vs library + applicationId / namespace
  const hasAppPlugin =
    /com\.android\.application/.test(combinedGradleAndToml) ||
    /libs\.plugins\.android\.application/.test(combinedGradleAndToml);
  const hasLibraryPluginOnly =
    !hasAppPlugin &&
    (/com\.android\.library/.test(combinedGradleAndToml) ||
      /libs\.plugins\.android\.library/.test(combinedGradleAndToml));

  let applicationId: string | null = null;
  for (const g of gradleTexts) {
    const appIdMatch =
      g.text.match(/applicationId\s*(?:=|\s)\s*["']([^"']+)["']/) ||
      g.text.match(/namespace\s*(?:=|\s)\s*["']([^"']+)["']/);
    if (appIdMatch) {
      applicationId = appIdMatch[1];
      break;
    }
  }

  if (hasLibraryPluginOnly) {
    checks.push({
      id: "library-only-plugin",
      label: "Plugin Aplikasi Android",
      severity: "error",
      message:
        "Hanya ditemukan plugin `com.android.library` (output berupa .aar), sedangkan `com.android.application` tidak ditemukan sehingga file `.apk` tidak akan pernah terbentuk.",
      solution:
        "Pastikan modul utama aplikasi (biasanya `app/build.gradle`) menggunakan plugin `com.android.application` dan memiliki `applicationId`.",
    });
  } else if (!hasAppPlugin) {
    checks.push({
      id: "missing-android-app-plugin",
      label: "Plugin Aplikasi Android",
      severity: "warn",
      message:
        "Deklarasi plugin `com.android.application` tidak terdeteksi langsung di `build.gradle(.kts)` atau `libs.versions.toml`.",
      solution:
        "Pastikan modul aplikasi Anda menerapkan plugin `com.android.application` agar task `assembleDebug`/`assembleRelease` menghasilkan file `.apk`.",
    });
  } else {
    checks.push({
      id: "app-plugin-ok",
      label: "Modul Aplikasi Android",
      severity: "pass",
      message: `Plugin com.android.application ditemukan${applicationId ? ` (${applicationId})` : ""}.`,
    });
  }

  // Check AndroidManifest.xml
  if (manifestItems.length === 0) {
    checks.push({
      id: "missing-manifest",
      label: "AndroidManifest.xml",
      severity: "error",
      message:
        "File `AndroidManifest.xml` tidak ditemukan di dalam arsip (umumnya di `app/src/main/AndroidManifest.xml`). Tanpa file ini, build Android gagal menyusun APK.",
      solution:
        "Pastikan folder `app/src/main/` beserta `AndroidManifest.xml` tidak terlewat saat mengompres proyek.",
    });
  } else {
    let hasLauncher = false;
    for (const mf of manifestItems.slice(0, 4)) {
      const xml = await mf.entry.async("text");
      if (
        xml.includes("android.intent.action.MAIN") ||
        xml.includes("android.intent.category.LAUNCHER")
      ) {
        hasLauncher = true;
        break;
      }
    }
    if (!hasLauncher) {
      checks.push({
        id: "manifest-no-launcher",
        label: "AndroidManifest.xml & Launcher Activity",
        severity: "warn",
        message:
          "File `AndroidManifest.xml` ditemukan, namun tidak terdeteksi Activity dengan intent MAIN / LAUNCHER.",
        solution:
          "Jika APK ini ditujukan sebagai aplikasi yang dapat dibuka user di HP, tambahkan `<intent-filter>` MAIN + LAUNCHER pada Activity utama.",
      });
    } else {
      checks.push({
        id: "manifest-ok",
        label: "AndroidManifest.xml",
        severity: "pass",
        message: `${manifestItems.length} file AndroidManifest.xml ditemukan lengkap dengan Launcher Activity.`,
      });
    }
  }

  // Check Firebase google-services.json if google-services plugin enabled
  const usesGoogleServices = /com\.google\.gms\.google-services|libs\.plugins\.google\.services/.test(
    combinedGradleAndToml
  );
  if (usesGoogleServices) {
    const hasGoogleServicesJson = activeItems.some(
      (i) => i.path.split("/").pop()?.toLowerCase() === "google-services.json"
    );
    if (!hasGoogleServicesJson) {
      checks.push({
        id: "missing-google-services",
        label: "Konfigurasi Firebase (google-services.json)",
        severity: "error",
        message:
          "Plugin `com.google.gms.google-services` aktif pada Gradle, tetapi file `google-services.json` tidak ditemukan di dalam arsip.",
        solution:
          "Unduh `google-services.json` dari Firebase Console dan simpan di folder `app/google-services.json`, atau hapus plugin google-services bila tidak digunakan.",
      });
    }
  }

  // Check Release Keystore / signingConfigs when buildType === "release"
  if (options.buildType === "release") {
    const missingKeystores: string[] = [];
    for (const g of gradleTexts) {
      const ksMatches = g.text.matchAll(
        /storeFile\s*(?:=|\s)[^\n]*["']([^"']+\.(?:jks|keystore))["']/gi
      );
      for (const m of ksMatches) {
        const rawRef = m[1].replace(/\\/g, "/");
        const baseName = rawRef.split("/").pop()?.toLowerCase() || "";
        if (!baseName || baseName === "debug.keystore") continue;
        const foundInZip = activeItems.some(
          (i) => i.path.split("/").pop()?.toLowerCase() === baseName
        );
        if (!foundInZip && !missingKeystores.includes(rawRef)) {
          missingKeystores.push(rawRef);
        }
      }
    }

    if (missingKeystores.length > 0) {
      checks.push({
        id: "missing-release-keystore",
        label: "Keystore Tanda Tangan Release",
        severity: "error",
        message: `Varian 'Release' dipilih, tetapi Gradle merujuk file keystore (${missingKeystores.join(
          ", "
        )}) yang tidak ada di dalam arsip .zip.`,
        solution:
          "Sertakan file keystore tersebut sesuai path di `signingConfigs.release`, atau ubah Varian Gradle menjadi `Debug` (APK tetap ditandatangani otomatis oleh server).",
      });
    } else {
      checks.push({
        id: "signing-ok",
        label: "Tanda Tangan APK (Signing)",
        severity: "pass",
        message:
          "Siap menandatangani APK Release (APK tanpa keystore custom akan ditandatangani otomatis via apksigner CI).",
      });
    }
  }

  const hasErrors = checks.some((c) => c.severity === "error");
  const hasWarnings = checks.some((c) => c.severity === "warn");

  const summary = hasErrors
    ? "Proyek belum dapat dikompilasi ke .APK karena ada berkas wajib atau konfigurasi yang kurang/bermasalah."
    : hasWarnings
    ? `Proyek ${isReactNative ? "React Native " : ""}Android siap dicoba build dengan beberapa catatan penting.`
    : "Struktur proyek Android Gradle valid dan siap dikompilasi menjadi file .APK.";

  return {
    canBuild: !hasErrors,
    status: hasErrors ? "blocked" : hasWarnings ? "warning" : "ready",
    detectedKind,
    suggestedRedirectMode: null,
    summary,
    strippedRootFolder,
    activeRootLabel,
    totalFiles: activeItems.length,
    estimatedSizeBytes: byteSize,
    hasCacheFolders,
    applicationId,
    gradleVersion,
    hasGradleWrapperJar,
    hasGradlew,
    checks,
  };
}

/**
 * Unwraps a single GitHub root folder (e.g. `owner-repo-sha/`) or extracts the chosen
 * `targetSubfolder` into a clean standalone ZIP so the CI runner finds `gradlew` / `build.gradle`
 * directly at root depth (`<= maxdepth 4`).
 */
export async function prepareAndroidZipForUpload(
  file: File,
  analysis: AndroidProjectAnalysis | null,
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
