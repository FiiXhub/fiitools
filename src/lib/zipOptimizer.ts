import JSZip from "jszip";

export interface ZipOptimizationResult {
  file: File;
  wasOptimized: boolean;
  originalBytes: number;
  finalBytes: number;
  removedEntries: number;
}

const OPTIMIZE_THRESHOLD_BYTES = 40 * 1024 * 1024; // 40 MB
const SINGLE_UPLOAD_MAX_BYTES = 40 * 1024 * 1024; // 40 MB (safely below Supabase 50 MB Free limit)
const CHUNK_SIZE_BYTES = 35 * 1024 * 1024; // 35 MB per chunk

function shouldStripArchiveEntry(entryName: string): boolean {
  const normalized = entryName.replace(/\\/g, "/");
  const lower = normalized.toLowerCase();

  if (/(^|\/)\.gradle(\/|$)/.test(lower)) return true;
  if (/(^|\/)\.cxx(\/|$)/.test(lower)) return true;
  if (/(^|\/)\.git(\/|$)/.test(lower)) return true;
  if (/(^|\/)\.idea(\/|$)/.test(lower)) return true;
  if (/(^|\/)local\.properties$/.test(lower)) return true;
  if (!lower.includes("/src/") && /(^|\/)build(\/|$)/.test(lower)) return true;
  if (!lower.includes("/src/") && /\.(apk|aab)$/.test(lower)) return true;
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

function uploadBlobWithProgress(
  signedUrl: string,
  body: Blob,
  contentType: string,
  onProgress: (percent: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", signedUrl, true);
    xhr.setRequestHeader("Content-Type", contentType);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
        return;
      }
      try {
        const parsed = JSON.parse(xhr.responseText);
        reject(new Error(parsed.error || parsed.message || `Upload gagal (${xhr.status})`));
      } catch {
        reject(new Error(`Upload gagal (${xhr.status})`));
      }
    };
    xhr.onerror = () => reject(new Error("Koneksi unggah arsip terputus."));
    xhr.send(body);
  });
}

async function requestSignedUploadUrl(
  fileName: string,
  fileSize: number,
  authHeaders?: () => Record<string, string>
) {
  const res = await fetch("/api/builds/upload-url", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(authHeaders ? authHeaders() : {}),
    },
    body: JSON.stringify({ fileName, fileSize }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Gagal membuat Signed Upload URL.");
  }
  return data as { signedUrl: string; path: string };
}

export async function uploadProjectArchive(
  selectedFile: File,
  onProgress: (percent: number) => void,
  onStage: (stage: string) => void,
  authHeaders?: () => Record<string, string>
): Promise<string> {
  let fileToUpload = selectedFile;

  if (selectedFile.size > OPTIMIZE_THRESHOLD_BYTES) {
    onStage("Memangkas cache build/ & .gradle/ sebelum unggah...");
    const opt = await optimizeAndroidZipIfNeeded(selectedFile);
    fileToUpload = opt.file;
    if (opt.wasOptimized) {
      const beforeMb = (opt.originalBytes / (1024 * 1024)).toFixed(1);
      const afterMb = (opt.finalBytes / (1024 * 1024)).toFixed(1);
      onStage(`Arsip dirampingkan (${beforeMb} MB → ${afterMb} MB)...`);
    }
  }

  // Case 1: Single direct upload (<= 40 MB)
  if (fileToUpload.size <= SINGLE_UPLOAD_MAX_BYTES) {
    onStage("Mengunggah arsip ke Supabase Storage...");
    const sign = await requestSignedUploadUrl(
      fileToUpload.name,
      fileToUpload.size,
      authHeaders
    );
    await uploadBlobWithProgress(
      sign.signedUrl,
      fileToUpload,
      fileToUpload.type || "application/zip",
      onProgress
    );
    return sign.path;
  }

  // Case 2: Automatic 35 MB chunked upload (> 40 MB, works on Supabase Free 50 MB limit)
  const totalParts = Math.ceil(fileToUpload.size / CHUNK_SIZE_BYTES);
  const baseSafeName = fileToUpload.name
    .replace(/\.zip$/i, "")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 32);
  const partPaths: string[] = [];

  for (let i = 0; i < totalParts; i += 1) {
    const start = i * CHUNK_SIZE_BYTES;
    const end = Math.min(start + CHUNK_SIZE_BYTES, fileToUpload.size);
    const chunkBlob = fileToUpload.slice(start, end, "application/octet-stream");
    const partName = `${baseSafeName}.p${String(i + 1).padStart(3, "0")}.part.bin`;

    onStage(`Mengunggah bagian ${i + 1} dari ${totalParts} (35 MB/bagian)...`);
    const sign = await requestSignedUploadUrl(partName, chunkBlob.size, authHeaders);

    await uploadBlobWithProgress(
      sign.signedUrl,
      chunkBlob,
      "application/octet-stream",
      (chunkPct) => {
        const overall = Math.round(((i + chunkPct / 100) / totalParts) * 96);
        onProgress(overall);
      }
    );

    partPaths.push(sign.path);
  }

  onStage("Menyimpan indeks arsip...");
  const manifestBlob = new Blob(
    [
      JSON.stringify({
        version: 1,
        fileName: fileToUpload.name,
        totalSize: fileToUpload.size,
        parts: partPaths,
      }),
    ],
    { type: "application/octet-stream" }
  );

  const manifestSign = await requestSignedUploadUrl(
    `${baseSafeName}.manifest.json`,
    manifestBlob.size,
    authHeaders
  );

  await uploadBlobWithProgress(
    manifestSign.signedUrl,
    manifestBlob,
    "application/octet-stream",
    () => onProgress(100)
  );

  return manifestSign.path;
}

export function formatUploadErrorMessage(rawMessage: string): string {
  const lower = rawMessage.toLowerCase();
  if (
    lower.includes("payload too large") ||
    lower.includes("maximum allowed size") ||
    lower.includes("413")
  ) {
    return "Bagian unggahan melebihi batas Supabase Storage. Pastikan Global File Size Limit di Supabase Storage minimal 50 MB.";
  }
  return rawMessage;
}
