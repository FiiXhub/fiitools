import JSZip from "jszip";

export interface ZipOptimizationResult {
  file: File;
  wasOptimized: boolean;
  originalBytes: number;
  finalBytes: number;
  removedEntries: number;
}

const OPTIMIZE_THRESHOLD_BYTES = 45 * 1024 * 1024; // 45 MB (Supabase Free limit is 50 MB)

function shouldStripArchiveEntry(entryName: string): boolean {
  const normalized = entryName.replace(/\\/g, "/");
  const lower = normalized.toLowerCase();

  if (/(^|\/)\.gradle(\/|$)/.test(lower)) return true;
  if (/(^|\/)\.cxx(\/|$)/.test(lower)) return true;
  if (/(^|\/)\.git(\/|$)/.test(lower)) return true;
  if (/(^|\/)\.idea(\/|$)/.test(lower)) return true;
  if (/(^|\/)local\.properties$/.test(lower)) return true;
  if (!lower.includes("/src/") && /(^|\/)build(\/|$)/.test(lower)) return true;
  if (/\/outputs\/.*\.(apk|aab)$/.test(lower)) return true;

  return false;
}

export async function optimizeAndroidZipIfNeeded(
  file: File
): Promise<ZipOptimizationResult> {
  if (file.size <= OPTIMIZE_THRESHOLD_BYTES) {
    return {
      file,
      wasOptimized: false,
      originalBytes: file.size,
      finalBytes: file.size,
      removedEntries: 0,
    };
  }

  const loaded = await JSZip.loadAsync(file);
  const paths = Object.keys(loaded.files);
  let removedEntries = 0;

  for (const entryPath of paths) {
    if (shouldStripArchiveEntry(entryPath)) {
      loaded.remove(entryPath);
      removedEntries += 1;
    }
  }

  if (removedEntries === 0) {
    return {
      file,
      wasOptimized: false,
      originalBytes: file.size,
      finalBytes: file.size,
      removedEntries: 0,
    };
  }

  const blob = await loaded.generateAsync({
    type: "blob",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });

  const optimizedFile = new File([blob], file.name, {
    type: "application/zip",
    lastModified: Date.now(),
  });

  return {
    file: optimizedFile,
    wasOptimized: true,
    originalBytes: file.size,
    finalBytes: optimizedFile.size,
    removedEntries,
  };
}

export function formatUploadErrorMessage(rawMessage: string): string {
  const lower = rawMessage.toLowerCase();
  if (
    lower.includes("payload too large") ||
    lower.includes("maximum allowed size") ||
    lower.includes("413")
  ) {
    return "Ukuran arsip masih melebihi batas Supabase Storage (50 MB pada paket Free). Hapus aset/media besar dari proyek atau naikkan Global File Size Limit di Supabase Dashboard → Storage → Settings.";
  }
  return rawMessage;
}
