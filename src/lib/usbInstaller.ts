import { Adb, AdbDaemonTransport } from "@yume-chan/adb";
import AdbWebCredentialStore from "@yume-chan/adb-credential-web";
import {
  AdbDaemonWebUsbDevice,
  AdbDaemonWebUsbDeviceManager,
  type AdbDaemonWebUsbConnection,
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

export type UsbErrorKind =
  | "busy"
  | "cancelled"
  | "unauthorized"
  | "security"
  | "install_failed"
  | "network"
  | "unsupported"
  | "unknown";

export interface UsbInstallErrorDetail {
  kind: UsbErrorKind;
  title: string;
  message: string;
  steps: string[];
}

export interface InstallApkViaUsbOptions {
  apkUrl: string;
  allowTest?: boolean;
  requestDowngrade?: boolean;
  grantRuntimePermissions?: boolean;
  onStage?: (stage: UsbInstallStage) => void;
  onProgress?: (percent: number, transferredBytes?: number, totalBytes?: number) => void;
  onDeviceName?: (name: string) => void;
}

const CHUNK_SIZE = 64 * 1024;
const AUTH_TIMEOUT_MS = 45_000;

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

export function classifyUsbInstallError(err: unknown): UsbInstallErrorDetail {
  if (err instanceof AdbDaemonWebUsbDevice.DeviceBusyError) {
    return {
      kind: "busy",
      title: "Port USB HP sedang dikunci aplikasi lain di komputer",
      message:
        "Meskipun USB Debugging di HP sudah aktif, sistem komputer (Windows/macOS/Linux) melarang Chrome memakai kabel USB karena sedang dipakai oleh proses ADB atau aplikasi HP lain.",
      steps: [
        "Tutup Android Studio, scrcpy, Samsung Smart Switch / DeX, atau tab browser lain yang terhubung ke HP (Android Studio akan menyalakan ulang adb.exe otomatis bila masih terbuka).",
        "Buka Terminal / Command Prompt lalu jalankan: adb kill-server",
        "Cabut kabel USB dari HP, tunggu 2 detik, lalu colok kembali (pilih mode File Transfer / MTP).",
        "Klik tombol 'Coba Hubungkan Ulang' di bawah.",
      ],
    };
  }

  if (err instanceof Error) {
    const msg = err.message || "";

    if (err.name === "NotFoundError" || msg.includes("Pemilihan perangkat USB dibatalkan")) {
      return {
        kind: "cancelled",
        title: "Pemilihan perangkat dibatalkan",
        message: "Tidak ada perangkat Android yang dipilih pada jendela browser.",
        steps: [
          "Klik 'Hubungkan HP & Pasang APK' lalu pilih nama HP Anda (mis. SAMSUNG_Android) dan tekan Connect.",
          "Bila nama HP tidak muncul di daftar, pastikan kabel mendukung transfer data dan USB Debugging aktif.",
        ],
      };
    }

    if (err.name === "SecurityError") {
      return {
        kind: "security",
        title: "Akses WebUSB diblokir browser",
        message: "Browser membatasi akses perangkat USB pada konteks halaman saat ini.",
        steps: [
          "Pastikan situs dibuka langsung lewat HTTPS (https://fiitools.web.id) di tab utama Chrome/Edge.",
          "Periksa ikon gembok/izin di address bar dan pastikan izin USB Devices tidak diblokir.",
        ],
      };
    }

    if (err.name === "NetworkError" || msg.includes("Unable to claim interface")) {
      return {
        kind: "busy",
        title: "Antarmuka USB gagal diklaim browser",
        message:
          "Koneksi USB terputus mendadak atau sedang dipegang oleh driver/proses ADB lain di komputer.",
        steps: [
          "Tutup Android Studio / Samsung Smart Switch dan jalankan `adb kill-server` di terminal.",
          "Cabut dan colok ulang kabel USB ke port langsung di komputer (hindari USB hub longgar).",
        ],
      };
    }

    if (msg.includes("INSTALL_FAILED_USER_RESTRICTED")) {
      return {
        kind: "install_failed",
        title: "Pemasangan dibatasi pengaturan keamanan HP",
        message:
          "Sistem HP menolak instalasi APK lewat USB (INSTALL_FAILED_USER_RESTRICTED).",
        steps: [
          "Buka Opsi Pengembang di HP, lalu aktifkan opsi 'Install via USB' atau 'USB Debugging (Security settings)' (khusus Xiaomi/HyperOS/OPPO/vivo/Realme).",
          "Pastikan layar HP dalam keadaan terbuka (tidak terkunci) saat pemasangan berlangsung.",
        ],
      };
    }

    if (msg.includes("INSTALL_FAILED_UPDATE_INCOMPATIBLE")) {
      return {
        kind: "install_failed",
        title: "Signature APK bentrok dengan aplikasi lama",
        message:
          "Aplikasi dengan Package ID yang sama sudah terpasang di HP menggunakan signing key berbeda.",
        steps: [
          "Hapus (uninstall) versi lama aplikasi tersebut dari HP Anda terlebih dahulu.",
          "Klik 'Coba Hubungkan Ulang' untuk memasang versi baru.",
        ],
      };
    }

    if (msg.includes("INSTALL_FAILED_VERSION_DOWNGRADE")) {
      return {
        kind: "install_failed",
        title: "Versi APK lebih lama dari yang terpasang",
        message:
          "Versi aplikasi di HP lebih tinggi daripada APK ini.",
        steps: [
          "Centang opsi 'Izinkan downgrade versi aplikasi (-d)' di atas, atau uninstall aplikasi lama di HP.",
          "Klik 'Coba Hubungkan Ulang'.",
        ],
      };
    }

    if (msg.includes("INSTALL_FAILED_INSUFFICIENT_STORAGE")) {
      return {
        kind: "install_failed",
        title: "Penyimpanan internal HP penuh",
        message: "Ruang penyimpanan di HP tidak mencukupi untuk memasang APK ini.",
        steps: ["Kosongkan minimal 200 MB ruang penyimpanan di HP lalu coba lagi."],
      };
    }

    if (msg.includes("INSTALL_FAILED_TEST_ONLY")) {
      return {
        kind: "install_failed",
        title: "APK bertanda test-only",
        message: "APK hasil kompilasi debug membutuhkan flag `-t` agar bisa dipasang.",
        steps: [
          "Centang opsi 'Izinkan build debug / test-only (-t)' di atas lalu coba lagi.",
        ],
      };
    }

    if (
      msg.toLowerCase().includes("unauthorized") ||
      msg.toLowerCase().includes("rejected") ||
      msg.includes("TIMEOUT_AUTH")
    ) {
      return {
        kind: "unauthorized",
        title: "Otorisasi RSA USB Debugging belum disetujui",
        message:
          "Browser menggunakan kunci RSA sendiri yang terpisah dari Android Studio/ADB komputer, sehingga HP meminta konfirmasi Allow baru.",
        steps: [
          "Buka kunci layar HP Anda dan perhatikan popup 'Allow USB debugging?'.",
          "Centang 'Always allow from this computer' lalu tekan Allow.",
          "Jika popup tidak muncul: masuk ke Opsi Pengembang > klik 'Revoke USB debugging authorizations', cabut-colok kabel USB, lalu coba lagi.",
        ],
      };
    }

    if (msg.includes("tidak mendukung WebUSB")) {
      return {
        kind: "unsupported",
        title: "Browser tidak mendukung WebUSB",
        message: msg,
        steps: [
          "Buka halaman ini menggunakan Google Chrome, Microsoft Edge, atau Brave versi terbaru.",
        ],
      };
    }

    if (msg.includes("Gagal mengunduh berkas APK")) {
      return {
        kind: "network",
        title: "Gagal mengunduh file APK",
        message: msg,
        steps: [
          "Periksa koneksi internet Anda atau unduh file .apk secara manual.",
        ],
      };
    }

    return {
      kind: "unknown",
      title: "Gagal memasang APK via USB",
      message: msg || "Terjadi kesalahan saat berkomunikasi dengan perangkat Android.",
      steps: [
        "Pastikan kabel USB terpasang stabil dan layar HP dalam keadaan menyala.",
        "Jalankan `adb kill-server` di komputer bila proses ADB lokal masih berjalan.",
      ],
    };
  }

  return {
    kind: "unknown",
    title: "Gagal memasang APK via USB",
    message: "Terjadi kesalahan tidak dikenal saat memasang APK melalui USB.",
    steps: ["Cabut dan pasang ulang kabel USB lalu coba kembali."],
  };
}

export function formatUsbInstallError(err: unknown): string {
  return classifyUsbInstallError(err).message;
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

function authenticateWithTimeout(
  serial: string,
  connection: AdbDaemonWebUsbConnection,
  credentialStore: AdbWebCredentialStore
): Promise<AdbDaemonTransport> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error("TIMEOUT_AUTH"));
    }, AUTH_TIMEOUT_MS);

    AdbDaemonTransport.authenticate({
      serial,
      connection,
      credentialStore,
    }).then(
      (transport) => {
        window.clearTimeout(timer);
        resolve(transport);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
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

  // 1. Langsung panggil requestDevice() dalam klik user agar gesture WebUSB selalu valid
  onStage?.("selecting");
  const device = await manager.requestDevice();
  if (!device) {
    throw new Error("Pemilihan perangkat USB dibatalkan.");
  }

  const deviceLabel = device.name || `Android (${device.serial})`;
  onDeviceName?.(deviceLabel);

  // 2. Pastikan tidak ada handle USB terbuka yang tertinggal sebelum connect()
  if (device.raw.opened) {
    await device.raw.close().catch(() => {});
    await new Promise((r) => window.setTimeout(r, 150));
  }

  onStage?.("connecting");
  let connection: AdbDaemonWebUsbConnection;
  try {
    connection = await device.connect();
  } catch (connectErr) {
    // Jika claimInterface gagal (misal DeviceBusyError), wajib tutup raw device agar tidak menggantung
    await device.raw.close().catch(() => {});
    throw connectErr;
  }

  let adb: Adb | null = null;
  try {
    // 3. Autentikasi RSA ADB (dengan batas waktu 45 detik agar tidak menggantung selamanya)
    onStage?.("authorizing");
    const credentialStore = new AdbWebCredentialStore("FiiTools");
    const transport = await authenticateWithTimeout(device.serial, connection, credentialStore);
    adb = new Adb(transport);

    // 4. Unduh file .apk setelah perangkat benar-benar terotorisasi
    onStage?.("downloading");
    onProgress?.(0, 0, 0);
    const apkBlob = await fetchApkBlobWithProgress(resolvedUrl, onProgress);

    if (apkBlob.size <= 0) {
      throw new Error("Berkas APK kosong atau gagal diunduh.");
    }

    // 5. Kirim & pasang .apk ke Android melalui PackageManager.installStream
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
      await device.raw.close().catch(() => {});
    }
  }
}
