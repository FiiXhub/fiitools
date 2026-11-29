import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  ShieldCheck,
  X,
} from "lucide-react";
import type { AuthProvidersStatus, SaasUser } from "../types/saas";

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  providers: AuthProvidersStatus | null;
  defaultMode?: "login" | "register";
  onAuthSuccess?: (sessionToken: string, user: SaasUser) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  onClose,
  providers,
}) => {
  const [loadingProvider, setLoadingProvider] = useState<"google" | "github" | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setErrorMsg(null);
    }
  }, [open]);

  if (!open) return null;

  const startOAuth = async (provider: "google" | "github") => {
    setErrorMsg(null);
    setLoadingProvider(provider);
    try {
      const endpoint =
        provider === "google" ? "/api/auth/google/url" : "/api/auth/github/url";
      const res = await fetch(endpoint);
      const data = (await res.json()) as {
        configured?: boolean;
        url?: string | null;
        callbackUrl?: string;
      };

      if (!data.configured || !data.url) {
        const missingEnv =
          provider === "google"
            ? "GOOGLE_OAUTH_CLIENT_ID & GOOGLE_OAUTH_CLIENT_SECRET"
            : "GITHUB_OAUTH_CLIENT_ID & GITHUB_OAUTH_CLIENT_SECRET";
        setErrorMsg(
          `Login ${provider === "google" ? "Google" : "GitHub"} belum aktif di server. Setel ${missingEnv} dengan Callback URL: ${data.callbackUrl || ""}`
        );
        return;
      }

      const popup = window.open(
        data.url,
        `fiitools_${provider}_oauth`,
        "width=560,height=680"
      );
      if (!popup) {
        setErrorMsg("Popup browser diblokir. Izinkan popup lalu coba login kembali.");
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal memulai proses autentikasi OAuth."
      );
    } finally {
      setLoadingProvider(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="my-auto w-full max-w-md rounded-2xl border border-[#e2e4ea] bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="auth-modal-title"
              className="font-display text-xl font-bold text-[#111216]"
            >
              Masuk / Daftar FiiTools SaaS
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#5a606e]">
              Pilih metode masuk resmi dengan Google atau GitHub untuk mengelola build APK,
              kuota paket, dan akses repository Anda.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog login"
            className="rounded-lg p-1.5 text-[#5a606e] hover:bg-[#f4f5f7] hover:text-[#111216]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* OAuth Buttons Only */}
        <div className="mt-5 space-y-3">
          <button
            type="button"
            disabled={loadingProvider !== null}
            onClick={() => startOAuth("google")}
            className="flex min-h-[48px] w-full items-center justify-between rounded-xl border border-[#e2e4ea] bg-white px-4 py-3 text-sm font-semibold text-[#111216] transition-colors hover:border-[#b91c1c] hover:bg-[#f8f9fb] disabled:opacity-60"
          >
            <span className="flex items-center gap-3">
              <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#EA4335"
                  d="M12 10.2v3.9h5.4c-.2 1.2-1.4 3.6-5.4 3.6-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.1 14.6 2 12 2 6.5 2 2 6.5 2 12s4.5 10 10 10c5.8 0 9.6-4.1 9.6-9.8 0-.7-.1-1.3-.2-2H12z"
                />
              </svg>
              <span>
                {loadingProvider === "google"
                  ? "Menghubungkan Google..."
                  : "Lanjutkan dengan Google"}
              </span>
            </span>
            <span className="text-[11px] font-medium text-[#5a606e]">
              {providers?.google.configured ? "Siap" : "Perlu Config"}
            </span>
          </button>

          <button
            type="button"
            disabled={loadingProvider !== null}
            onClick={() => startOAuth("github")}
            className="flex min-h-[48px] w-full items-center justify-between rounded-xl border border-[#111216] bg-[#111216] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#1f2229] disabled:opacity-60"
          >
            <span className="flex items-center gap-3">
              <svg className="h-5 w-5 shrink-0 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.56-.29-5.25-1.28-5.25-5.69 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.1 11.1 0 0 1 5.8 0c2.21-1.49 3.18-1.18 3.18-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.42-2.7 5.39-5.27 5.68.41.36.78 1.06.78 2.14 0 1.55-.01 2.8-.01 3.18 0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5z" />
              </svg>
              <span>
                {loadingProvider === "github"
                  ? "Menghubungkan GitHub..."
                  : "Lanjutkan dengan GitHub"}
              </span>
            </span>
            <span className="text-[11px] font-medium text-white/75">
              {providers?.github.configured ? "+ Baca Repo" : "Perlu Config"}
            </span>
          </button>
        </div>

        {errorMsg && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-[#dc2626]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="break-words">{errorMsg}</span>
          </div>
        )}

        <div className="mt-5 space-y-2 border-t border-[#e2e4ea] pt-4 text-[11px] text-[#5a606e]">
          <div className="flex items-center gap-1.5 font-semibold text-[#111216]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#16a34a]" aria-hidden="true" />
            <span>Perlindungan Sesi Terenkripsi AES-256-GCM</span>
          </div>
          <p className="leading-relaxed">
            Sesi login dikelola lewat cookie <span className="font-mono-tabular">HttpOnly</span> &amp;
            verifikasi state CSRF. Akses Administrator otomatis aktif untuk akun terverifikasi{" "}
            <span className="font-mono-tabular font-semibold text-[#111216]">
              fiihostdev@gmail.com
            </span>
            .
          </p>
          {providers && (!providers.google.configured || !providers.github.configured) && (
            <div className="rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] p-3">
              <div className="flex items-center gap-1.5 font-semibold text-[#111216]">
                <KeyRound className="h-3.5 w-3.5 text-[#b91c1c]" aria-hidden="true" />
                <span>Callback URL untuk OAuth Console:</span>
              </div>
              <p className="font-mono-tabular mt-1 break-all text-[10px]">
                Google: {providers.google.callbackUrl}
              </p>
              <p className="font-mono-tabular mt-0.5 break-all text-[10px]">
                GitHub: {providers.github.callbackUrl}
              </p>
            </div>
          )}
          {providers?.google.configured && providers?.github.configured && (
            <div className="flex items-center gap-1.5 text-[#16a34a]">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Google OAuth &amp; GitHub OAuth aktif siap digunakan.</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
