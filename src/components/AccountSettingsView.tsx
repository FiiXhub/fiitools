import React, { useEffect, useState } from "react";
import {
  Bell,
  BellOff,
  CheckCircle2,
  FolderGit2,
  LogOut,
  ShieldCheck,
  Smartphone,
  UserCircle2,
} from "lucide-react";
import type { BuildRecord, ConfigStatus } from "../types/build";
import type { SaasUser } from "../types/saas";
import type { ActiveView } from "./BentoHeader";

interface AccountSettingsViewProps {
  currentUser: SaasUser;
  builds: BuildRecord[];
  configStatus: ConfigStatus | null;
  authHeaders: () => Record<string, string>;
  notificationsEnabled: boolean;
  notificationPermission: NotificationPermission | "unsupported";
  onToggleNotifications: () => void;
  onRefreshSession: () => void;
  onChangeView: (view: ActiveView) => void;
  onLogout: () => void;
}

export const AccountSettingsView: React.FC<AccountSettingsViewProps> = ({
  currentUser,
  builds,
  configStatus,
  authHeaders,
  notificationsEnabled,
  notificationPermission,
  onToggleNotifications,
  onRefreshSession,
  onChangeView,
  onLogout,
}) => {
  const [ghConnected, setGhConnected] = useState(currentUser.githubConnected);
  const [ghLogin, setGhLogin] = useState<string | null>(currentUser.githubLogin);
  const [ghBusy, setGhBusy] = useState(false);
  const [ghStatusMsg, setGhStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    setGhConnected(currentUser.githubConnected);
    setGhLogin(currentUser.githubLogin);
  }, [currentUser.githubConnected, currentUser.githubLogin]);

  useEffect(() => {
    fetch("/api/github/session", { headers: authHeaders() })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { connected?: boolean; user?: { login?: string } | null } | null) => {
        if (data && typeof data.connected === "boolean") {
          setGhConnected(data.connected);
          if (data.user?.login) setGhLogin(data.user.login);
        }
      })
      .catch(() => {});
  }, [authHeaders]);

  const handleConnectGithub = async () => {
    setGhBusy(true);
    setGhStatusMsg(null);
    try {
      const res = await fetch("/api/auth/github/url?intent=connect_github", {
        headers: authHeaders(),
      });
      const data = (await res.json()) as { configured?: boolean; url?: string | null };
      if (!data.configured || !data.url) {
        setGhStatusMsg("GitHub OAuth App belum dikonfigurasi pada server.");
        return;
      }
      const win = window.open(data.url, "fiitools_github_connect", "width=640,height=740");
      if (!win) {
        setGhStatusMsg("Popup diblokir browser. Izinkan popup untuk menghubungkan GitHub.");
        return;
      }
      setGhStatusMsg("Selesaikan otorisasi GitHub pada jendela popup, lalu status akan diperbarui.");
    } catch {
      setGhStatusMsg("Gagal memulai otorisasi GitHub.");
    } finally {
      setGhBusy(false);
    }
  };

  const handleDisconnectGithub = async () => {
    setGhBusy(true);
    setGhStatusMsg(null);
    try {
      await fetch("/api/github/logout", { method: "POST", headers: authHeaders() });
      setGhConnected(false);
      setGhLogin(null);
      setGhStatusMsg("Koneksi GitHub diputuskan dari sesi ini.");
      onRefreshSession();
    } finally {
      setGhBusy(false);
    }
  };

  const directCount = builds.filter(
    (b) => !b.source_type || b.source_type === "gradle_zip"
  ).length;
  const webCount = builds.length - directCount;
  const successCount = builds.filter((b) => b.status === "success").length;
  const quotaPct = currentUser.isOwner
    ? 8
    : Math.min(100, Math.round((currentUser.monthlyBuildUsed / currentUser.monthlyBuildLimit) * 100));

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 bento-enter">
      {/* Identity Card */}
      <section className="bento-card p-6 lg:col-span-7">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#e2e4ea] pb-5">
          <div className="flex items-center gap-4">
            {currentUser.avatarUrl ? (
              <img
                src={currentUser.avatarUrl}
                alt={currentUser.name}
                referrerPolicy="no-referrer"
                className="h-14 w-14 rounded-2xl border border-[#e2e4ea] object-cover"
              />
            ) : (
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#111216] text-lg font-bold text-white">
                {currentUser.name.slice(0, 1).toUpperCase()}
              </div>
            )}
            <div>
              <p className="font-mono-tabular text-[11px] font-semibold text-[#b91c1c]">
                PROFIL &amp; PENGATURAN AKUN
              </p>
              <h1 className="font-display mt-0.5 text-xl font-bold text-[#111216]">
                {currentUser.name}
              </h1>
              <p className="text-xs text-[#5a606e]">{currentUser.email}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onLogout}
            className="bento-btn-secondary inline-flex min-h-[40px] items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#dc2626] whitespace-nowrap hover:bg-red-50"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Keluar Akun</span>
          </button>
        </div>

        <dl className="mt-4 divide-y divide-[#e2e4ea] text-xs">
          <div className="flex items-center justify-between gap-3 py-3">
            <dt className="text-[#5a606e]">Tenant User ID</dt>
            <dd className="font-mono-tabular truncate font-semibold text-[#111216]">{currentUser.id}</dd>
          </div>
          <div className="flex items-center justify-between gap-3 py-3">
            <dt className="text-[#5a606e]">Metode Autentikasi Utama</dt>
            <dd className="font-semibold uppercase text-[#111216]">{currentUser.provider}</dd>
          </div>
          <div className="flex items-center justify-between gap-3 py-3">
            <dt className="text-[#5a606e]">Peran Akses Workspace</dt>
            <dd className="font-semibold text-[#111216]">
              {currentUser.isOwner ? "Owner SaaS Admin" : "Member Tenant Terisolasi"}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 py-3">
            <dt className="text-[#5a606e]">Paket Aktif &amp; Batas ZIP</dt>
            <dd className="font-mono-tabular font-semibold text-[#111216]">
              {currentUser.planName} · Maks {currentUser.maxZipMb} MB
            </dd>
          </div>
        </dl>
      </section>

      {/* Quota & Build Breakdown */}
      <section className="bento-card flex flex-col justify-between p-6 lg:col-span-5">
        <div>
          <div className="flex items-center gap-2">
            <UserCircle2 className="h-4 w-4 text-[#b91c1c]" aria-hidden="true" />
            <h2 className="font-display text-base font-bold text-[#111216]">
              Statistik Workspace &amp; Kuota
            </h2>
          </div>

          <div className="mt-4">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#5a606e]">Pemakaian Kuota Bulanan</span>
              <span className="font-mono-tabular font-semibold text-[#111216]">
                {currentUser.isOwner
                  ? `${currentUser.monthlyBuildUsed} / Unlimited`
                  : `${currentUser.monthlyBuildUsed} / ${currentUser.monthlyBuildLimit}`}
              </span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#e2e4ea]">
              <div className="h-full bg-[#b91c1c] transition-all" style={{ width: `${quotaPct}%` }} />
            </div>
            <p className="font-mono-tabular mt-1.5 text-[11px] text-[#5a606e]">
              Reset siklus: {new Date(currentUser.quotaResetAt).toLocaleDateString("id-ID")}
            </p>
          </div>

          <div className="mt-5 grid grid-cols-3 gap-2.5 border-t border-[#e2e4ea] pt-4 text-center">
            <div className="rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] p-3">
              <p className="font-mono-tabular text-lg font-bold text-[#111216]">{directCount}</p>
              <p className="mt-0.5 text-[11px] text-[#5a606e]">Gradle APK</p>
            </div>
            <div className="rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] p-3">
              <p className="font-mono-tabular text-lg font-bold text-[#111216]">{webCount}</p>
              <p className="mt-0.5 text-[11px] text-[#5a606e]">Web ke APK</p>
            </div>
            <div className="rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] p-3">
              <p className="font-mono-tabular text-lg font-bold text-[#16a34a]">{successCount}</p>
              <p className="mt-0.5 text-[11px] text-[#5a606e]">Sukses</p>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onChangeView("saas")}
          className="bento-btn-primary mt-5 min-h-[44px] w-full px-4 py-2.5 text-xs font-semibold whitespace-nowrap"
        >
          Kelola Paket &amp; Upgrade Kuota
        </button>
      </section>

      {/* GitHub Repository Connection */}
      <section className="bento-card p-6 lg:col-span-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <FolderGit2 className="mt-0.5 h-4 w-4 shrink-0 text-[#b91c1c]" aria-hidden="true" />
            <div>
              <h2 className="font-display text-base font-bold text-[#111216]">
                Integrasi Repository GitHub
              </h2>
              <p className="mt-1 text-xs text-[#5a606e]">
                Hubungkan GitHub agar bisa mengambil proyek Android Gradle maupun website langsung dari
                repository pribadi Anda.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] p-4">
          <div className="min-w-0 flex-1 text-xs">
            <p className="font-semibold text-[#111216]">
              {ghConnected
                ? `Terhubung${ghLogin ? ` sebagai @${ghLogin}` : ""}`
                : "Belum Terhubung"}
            </p>
            <p className="mt-0.5 text-[11px] text-[#5a606e]">
              {currentUser.allowPrivateGithub
                ? "Paket Anda mendukung repository publik & private."
                : "Paket Starter mendukung repository publik (upgrade ke Pro untuk repo private)."}
            </p>
          </div>

          {ghConnected ? (
            <button
              type="button"
              disabled={ghBusy}
              onClick={handleDisconnectGithub}
              className="bento-btn-secondary min-h-[40px] px-3.5 py-2 text-xs font-semibold text-[#dc2626] whitespace-nowrap disabled:opacity-50"
            >
              Putuskan Koneksi
            </button>
          ) : (
            <button
              type="button"
              disabled={ghBusy}
              onClick={handleConnectGithub}
              className="bento-btn-primary min-h-[40px] px-3.5 py-2 text-xs font-semibold whitespace-nowrap disabled:opacity-50"
            >
              Hubungkan GitHub
            </button>
          )}
        </div>

        {ghStatusMsg && (
          <p className="mt-2.5 text-xs font-medium text-[#5a606e]">{ghStatusMsg}</p>
        )}
      </section>

      {/* Notifications & Security Preferences */}
      <section className="bento-card p-6 lg:col-span-6">
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#16a34a]" aria-hidden="true" />
          <div>
            <h2 className="font-display text-base font-bold text-[#111216]">
              Notifikasi Build &amp; Keamanan Sesi
            </h2>
            <p className="mt-1 text-xs text-[#5a606e]">
              Atur notifikasi desktop real-time saat kompilasi APK selesai atau gagal, serta status
              infrastruktur workspace Anda.
            </p>
          </div>
        </div>

        <div className="mt-4 space-y-3">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] p-3.5">
            <div className="text-xs">
              <p className="font-semibold text-[#111216]">Notifikasi Browser Real-Time</p>
              <p className="mt-0.5 text-[11px] text-[#5a606e]">
                {notificationPermission === "unsupported"
                  ? "Browser Anda tidak mendukung Web Notification API."
                  : notificationPermission === "denied"
                  ? "Izin notifikasi diblokir pada pengaturan browser."
                  : notificationsEnabled
                  ? "Aktif · Memberi tahu otomatis ketika APK selesai dikompilasi."
                  : "Nonaktif · Aktifkan agar tidak ketinggalan hasil build."}
              </p>
            </div>
            <button
              type="button"
              disabled={
                notificationPermission === "unsupported" || notificationPermission === "denied"
              }
              onClick={onToggleNotifications}
              className="bento-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold whitespace-nowrap disabled:opacity-50"
            >
              {notificationsEnabled && notificationPermission === "granted" ? (
                <>
                  <Bell className="h-3.5 w-3.5 text-[#16a34a]" aria-hidden="true" />
                  <span>Aktif</span>
                </>
              ) : (
                <>
                  <BellOff className="h-3.5 w-3.5 text-[#5a606e]" aria-hidden="true" />
                  <span>Aktifkan</span>
                </>
              )}
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] p-3.5 text-xs">
            <div className="flex items-center gap-2">
              <Smartphone className="h-4 w-4 text-[#b91c1c]" aria-hidden="true" />
              <div>
                <p className="font-semibold text-[#111216]">Penyimpanan &amp; Server Build</p>
                <p className="text-[11px] text-[#5a606e]">
                  {configStatus?.supabaseConfigured ? "Cloud Fii Storage Aktif" : "Mode Lokal"} ·{" "}
                  {configStatus?.githubActionsConfigured ? "Server Fii Aktif" : "Server Fii Siap"}
                </p>
              </div>
            </div>
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#16a34a]" aria-hidden="true" />
          </div>
        </div>
      </section>
    </div>
  );
};
