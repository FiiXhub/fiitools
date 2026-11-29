import { Adb, AdbDaemonTransport } from "@yume-chan/adb";
import AdbWebCredentialStore from "@yume-chan/adb-credential-web";
import {
  AdbDaemonWebUsbDevice,
  AdbDaemonWebUsbDeviceManager,
} from "@yume-chan/adb-daemon-webusb";
import { PackageManager, type PackageManagerInstallOptions } from "@yume-chan/android-bin";
import { ReadableStream } from "@yume-chan/stream-extra";

export type UsbInstallStage =
  | "idle"
  | "selecting"
  | "connecting"
  | "authorizing"
  | "downloading"
  | "installing"
  | "success"
  | "error";

export interface InstallApkViaUsbOptions {
  apkUrl: string;
  allowTest?: boolean;
  requestDowngrade?: boolean;
  grantRuntimePermissions?: boolean;
  onStage?: (stage: UsbInstallStage) => void;
  onProgress?: (percent: number, transferredBytes?: number, totalBytes?: number) => void;
  onDeviceName?: (name: string) => void;
}

const CHUNK_SIZE = 64 * 1024; // 64 KB chunks for smooth transfer progress

export function isWebUsbSupported(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }
  return "usb" in navigator && Boolean(AdbDaemonWebUsbDeviceManager.BROWSER);
}

function validateApkUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (
    !trimmed.startsWith("https://") &&
    !trimmed.startsWith("http://") &&
    !trimmed.startsWith("/api/")
  ) {
    throw new Error("URL berkas APK tidak valid atau tidak diizinkan.");
  }

  const parsed = new URL(trimmed, window.location.origin);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Protokol URL APK harus HTTP atau HTTPS.");
  }
  return parsed.toString();
}

export function formatUsbInstallError(err: unknown): string {
  if (err instanceof AdbDaemonWebUsbDevice.DeviceBusyError) {
    return "Perangkat USB sedang dikunci proses ADB lain di komputer Anda. Jalankan `adb kill-server` di terminal lalu coba hubungkan ulang.";
  }

  if (err instanceof Error) {
    const msg = err.message || "";

    if (err.name === "NotFoundError" || msg.includes("No device selected")) {
      return "Pemilihan perangkat USB dibatalkan. Klik tombol di bawah untuk memilih HP Anda.";
    }
    if (err.name === "SecurityError") {
      return "Akses WebUSB ditolak browser. Pastikan halaman dibuka lewat HTTPS dan tidak diblokir izin situs.";
    }
    if (err.name === "NetworkError" || msg.includes("Unable to claim interface")) {
      return "Gagal mengklaim antarmuka USB ADB. Pastikan `adb kill-server` sudah dijalankan di komputer dan kabel USB terpasang stabil.";
    }
    if (msg.includes("INSTALL_FAILED_USER_RESTRICTED")) {
      return "Pemasangan ditolak oleh sistem HP (INSTALL_FAILED_USER_RESTRICTED). Untuk Xiaomi/HyperOS/OPPO/vivo, aktifkan opsi 'Install via USB' dan 'USB Debugging (Security settings)' di Opsi Pengembang.";
    }
    if (msg.includes("INSTALL_FAILED_UPDATE_INCOMPATIBLE")) {
      return "Signature APK berbeda dengan aplikasi yang sudah terpasang (INSTALL_FAILED_UPDATE_INCOMPATIBLE). Hapus aplikasi lama di HP terlebih dahulu lalu pasang ulang.";
    }
    if (msg.includes("INSTALL_FAILED_VERSION_DOWNGRADE")) {
      return "Versi APK lebih rendah dari aplikasi yang sudah terpasang. Aktifkan opsi 'Izinkan downgrade versi (-d)' lalu coba lagi.";
    }
    if (msg.includes("INSTALL_FAILED_INSUFFICIENT_STORAGE")) {
      return "Penyimpanan internal HP penuh (INSTALL_FAILED_INSUFFICIENT_STORAGE). Kosongkan ruang penyimpanan terlebih dahulu.";
    }
    if (msg.includes("INSTALL_FAILED_TEST_ONLY")) {
      return "APK bertanda test-only. Aktifkan opsi 'Izinkan build test/debug (-t)' lalu coba lagi.";
    }
    if (msg.toLowerCase().includes("unauthorized") || msg.toLowerCase().includes("rejected")) {
      return "Otorisasi USB Debugging ditolak atau habis waktu. Centang 'Always allow from this computer' lalu tekan Allow pada layar HP.";
    }

    return msg || "Terjadi kesalahan saat memasang APK melalui USB.";
  }

  return "Terjadi kesalahan tidak dikenal saat memasang APK melalui USB.";
}

async function fetchApkBlobWithProgress(
  resolvedUrl: string,
  onProgress?: (percent: number, transferredBytes?: number, totalBytes?: number) => void
): Promise<Blob> {
  const response = await fetch(resolvedUrl);
  if (!response.ok) {
    throw new Error(`Gagal mengunduh berkas APK dari server (HTTP ${response.status}).`);
  }

  const contentLengthHeader = response.headers.get("content-length");
  const totalBytes = contentLengthHeader ? Number.parseInt(contentLengthHeader, 10) : 0;

  if (!response.body) {
    const blob = await response.blob();
    onProgress?.(100, blob.size, blob.size);
    return blob;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let loadedBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      const copy = new Uint8Array(value.byteLength);
      copy.set(value);
      chunks.push(copy);
      loadedBytes += copy.byteLength;
      if (totalBytes > 0) {
        const pct = Math.min(100, Math.round((loadedBytes / totalBytes) * 100));
        onProgress?.(pct, loadedBytes, totalBytes);
      } else {
        onProgress?.(0, loadedBytes, 0);
      }
    }
  }

  const blob = new Blob(chunks, {
    type: "application/vnd.android.package-archive",
  });
  onProgress?.(100, blob.size, blob.size);
  return blob;
}

export async function installApkViaUsb({
  apkUrl,
  allowTest = false,
  requestDowngrade = false,
  grantRuntimePermissions = false,
  onStage,
  onProgress,
  onDeviceName,
}: InstallApkViaUsbOptions): Promise<{ deviceName: string; totalBytes: number }> {
  const resolvedUrl = validateApkUrl(apkUrl);
  const manager = AdbDaemonWebUsbDeviceManager.BROWSER;

  if (!manager) {
    throw new Error(
      "Browser Anda tidak mendukung WebUSB. Gunakan Google Chrome, Microsoft Edge, atau Brave versi desktop/Android lewat HTTPS."
    );
  }

  // 1. Minta user memilih perangkat USB langsung dalam konteks klik tombol (transient user activation)
  onStage?.("selecting");
  const device = await manager.requestDevice();
  if (!device) {
    throw new Error("Pemilihan perangkat USB dibatalkan.");
  }

  const deviceLabel = device.name || `Android (${device.serial})`;
  onDeviceName?.(deviceLabel);

  // 2. Buka antarmuka USB & autentikasi RSA ADB
  onStage?.("connecting");
  const connection = await device.connect();

  let adb: Adb | null = null;
  try {
    onStage?.("authorizing");
    const credentialStore = new AdbWebCredentialStore("FiiTools");
    const transport = await AdbDaemonTransport.authenticate({
      serial: device.serial,
      connection,
      credentialStore,
    });
    adb = new Adb(transport);

    // 3. Unduh file .apk setelah perangkat terotorisasi
    onStage?.("downloading");
    onProgress?.(0, 0, 0);
    const apkBlob = await fetchApkBlobWithProgress(resolvedUrl, onProgress);

    if (apkBlob.size <= 0) {
      throw new Error("Berkas APK kosong atau gagal diunduh.");
    }

    // 4. Stream .apk ke PackageManager Android via @yume-chan/stream-extra ReadableStream
    onStage?.("installing");
    onProgress?.(0, 0, apkBlob.size);

    const totalSize = apkBlob.size;
    let offset = 0;

    const apkStream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (offset >= totalSize) {
          controller.close();
          return;
        }
        const nextEnd = Math.min(offset + CHUNK_SIZE, totalSize);
        const buffer = await apkBlob.slice(offset, nextEnd).arrayBuffer();
        const chunk = new Uint8Array(buffer);
        offset = nextEnd;

        const percent = Math.min(100, Math.round((offset / totalSize) * 100));
        onProgress?.(percent, offset, totalSize);
        controller.enqueue(chunk);
      },
    });

    const installOptions: Partial<PackageManagerInstallOptions> = {};
    if (allowTest) installOptions.allowTest = true;
    if (requestDowngrade) installOptions.requestDowngrade = true;
    if (grantRuntimePermissions) installOptions.grantRuntimePermissions = true;

    const pm = new PackageManager(adb);
    await pm.installStream(totalSize, apkStream, installOptions);

    onProgress?.(100, totalSize, totalSize);
    onStage?.("success");

    return { deviceName: deviceLabel, totalBytes: totalSize };
  } finally {
    if (adb) {
      await adb.close().catch(() => {});
    } else {
      await connection.writable.close().catch(() => {});
      await connection.readable.cancel().catch(() => {});
    }
  }
}
