import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  LogOut,
  Mail,
  ShieldCheck,
  Sparkles,
  UserCheck,
  X,
} from "lucide-react";
import {
  isEmbeddedIframe,
  launchGmailVerifyWithGoogle,
  launchOAuthLogin,
  prefetchOAuthUrls,
  type GmailVerifySuccessPayload,
  type OAuthProvider,
} from "../lib/oauthClient";
import type { AuthProvidersStatus, SaasUser } from "../types/saas";

interface EmailCheckResult {
  exists: boolean;
  provider: "google" | "github" | "email" | null;
  conflict: boolean;
  conflictMessage: string | null;
  isGmail?: boolean;
}

interface LockoutState {
  lockedUntilMs: number;
  message: string;
}

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  providers: AuthProvidersStatus | null;
  defaultMode?: "login" | "register";
  currentUser?: SaasUser | null;
  onLogout?: () => Promise<void> | void;
  authError?: string | null;
  onClearAuthError?: () => void;
  onRefreshSession?: () => void;
  onRefreshProviders?: () => void;
  onAuthSuccess?: (token: string, user: SaasUser) => void;
  onOpenLegal?: (page: "privacy" | "terms") => void;
  initialVerifiedGmail?: GmailVerifySuccessPayload | null;
  onConsumeInitialVerifiedGmail?: () => void;
}

function formatCountdownSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  onClose,
  providers,
  defaultMode = "login",
  currentUser,
  onLogout,
  authError,
  onClearAuthError,
  onRefreshSession,
  onRefreshProviders,
  onAuthSuccess,
  onOpenLegal,
  initialVerifiedGmail,
  onConsumeInitialVerifiedGmail,
}) => {
  const [loadingProvider, setLoadingProvider] = useState<OAuthProvider | null>(null);
  const [switchingAccount, setSwitchingAccount] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [prefetchedUrls, setPrefetchedUrls] = useState<Partial<Record<OAuthProvider, string>>>({});

  const [authMethodTab, setAuthMethodTab] = useState<"oauth" | "email">(
    defaultMode === "register" ? "email" : "oauth"
  );
  const [emailFormMode, setEmailFormMode] = useState<"login" | "register" | "forgot">(defaultMode);
  const [emailInput, setEmailInput] = useState("");
  const [nameInput, setNameInput] = useState("");
  const [passwordInput, setPasswordInput] = useState("");
  const [confirmPasswordInput, setConfirmPasswordInput] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [emailSubmitting, setEmailSubmitting] = useState(false);

  // Email collision & Google photo verification states
  const [emailCheck, setEmailCheck] = useState<EmailCheckResult | null>(null);
  const [checkingEmail, setCheckingEmail] = useState(false);
  const [verifyingGooglePhoto, setVerifyingGooglePhoto] = useState(false);
  const [verifiedGmail, setVerifiedGmail] = useState<GmailVerifySuccessPayload | null>(null);

  // Registration 6-digit OTP states (with 5-min expiry & 60s cooldown & quota)
  const [otpChallengeToken, setOtpChallengeToken] = useState<string | null>(null);
  const [otpSentToEmail, setOtpSentToEmail] = useState<string | null>(null);
  const [otpCodeInput, setOtpCodeInput] = useState("");
  const [requestingOtp, setRequestingOtp] = useState(false);
  const [otpExpiresAtMs, setOtpExpiresAtMs] = useState<number | null>(null);
  const [otpCooldownUntilMs, setOtpCooldownUntilMs] = useState<number | null>(null);
  const [otpRemainingQuota, setOtpRemainingQuota] = useState<number | null>(null);

  // Forgot Password 6-digit OTP states
  const [resetOtpToken, setResetOtpToken] = useState<string | null>(null);
  const [resetOtpSentToEmail, setResetOtpSentToEmail] = useState<string | null>(null);
  const [resetOtpCode, setResetOtpCode] = useState("");
  const [requestingResetOtp, setRequestingResetOtp] = useState(false);
  const [resetOtpExpiresAtMs, setResetOtpExpiresAtMs] = useState<number | null>(null);
  const [resetCooldownUntilMs, setResetCooldownUntilMs] = useState<number | null>(null);
  const [resetRemainingQuota, setResetRemainingQuota] = useState<number | null>(null);

  // Wrong-password 3x lockout state
  const [attemptsWarning, setAttemptsWarning] = useState<string | null>(null);
  const [lockoutState, setLockoutState] = useState<LockoutState | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const cleanupRef = useRef<(() => void) | undefined>(undefined);
  const verifyCleanupRef = useRef<(() => void) | undefined>(undefined);

  useEffect(() => {
    if (!open) {
      cleanupRef.current?.();
      verifyCleanupRef.current?.();
      return;
    }

    setErrorMsg(null);
    setSuccessMsg(null);
    setAttemptsWarning(null);
    setLoadingProvider(null);
    setEmailFormMode(defaultMode);
    if (defaultMode === "register" && initialVerifiedGmail) {
      setAuthMethodTab("email");
    } else if (defaultMode === "login") {
      setAuthMethodTab("oauth");
    }

    if (!providers) {
      onRefreshProviders?.();
    }
    if (isEmbeddedIframe()) {
      prefetchOAuthUrls().then(setPrefetchedUrls);
    }

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
      cleanupRef.current?.();
      verifyCleanupRef.current?.();
    };
  }, [defaultMode, initialVerifiedGmail, onClose, onRefreshProviders, open, providers]);

  // Shared 1-second timer for OTP validity, resend cooldowns, and lockout wait
  useEffect(() => {
    const needsTick =
      open &&
      Boolean(
        otpExpiresAtMs ||
          otpCooldownUntilMs ||
          resetOtpExpiresAtMs ||
          resetCooldownUntilMs ||
          lockoutState
      );
    if (!needsTick) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [open, otpExpiresAtMs, otpCooldownUntilMs, resetOtpExpiresAtMs, resetCooldownUntilMs, lockoutState]);

  // Clear expired lockout automatically when countdown reaches 0
  useEffect(() => {
    if (lockoutState && nowMs >= lockoutState.lockedUntilMs) {
      setLockoutState(null);
      setErrorMsg(null);
    }
  }, [lockoutState, nowMs]);

  // Apply verified Gmail payload recovered from redirect
  useEffect(() => {
    if (!open || !initialVerifiedGmail) return;
    setAuthMethodTab("email");
    setEmailFormMode("register");
    setEmailInput(initialVerifiedGmail.email);
    setNameInput((prev) => prev.trim() || initialVerifiedGmail.name);
    setVerifiedGmail(initialVerifiedGmail);
    setEmailCheck(null);
    setErrorMsg(null);
    onConsumeInitialVerifiedGmail?.();
  }, [initialVerifiedGmail, onConsumeInitialVerifiedGmail, open]);

  if (!open || typeof document === "undefined") return null;

  const emailEnabled = providers?.emailAuthEnabled !== false;
  const emailOtpEnabled = Boolean(providers?.emailOtpEnabled);
  const googleConfigured = providers?.google.configured !== false;
  const maxOtpQuota = providers?.otpMaxPerWindow || 3;
  const displayedError = errorMsg || authError || null;
  const normalizedEmail = emailInput.trim().toLowerCase();
  const isGmailAddress =
    normalizedEmail.endsWith("@gmail.com") || normalizedEmail.endsWith("@googlemail.com");
  const isVerifiedForCurrentEmail =
    Boolean(verifiedGmail) && verifiedGmail?.email.toLowerCase() === normalizedEmail;
  const isOtpSentForCurrentEmail =
    Boolean(otpChallengeToken) && otpSentToEmail?.toLowerCase() === normalizedEmail;
  const isResetOtpSentForCurrentEmail =
    Boolean(resetOtpToken) && resetOtpSentToEmail?.toLowerCase() === normalizedEmail;

  const regCooldownSec = otpCooldownUntilMs
    ? Math.max(0, Math.ceil((otpCooldownUntilMs - nowMs) / 1000))
    : 0;
  const regOtpValidSec = otpExpiresAtMs
    ? Math.max(0, Math.ceil((otpExpiresAtMs - nowMs) / 1000))
    : 0;
  const resetCooldownSec = resetCooldownUntilMs
    ? Math.max(0, Math.ceil((resetCooldownUntilMs - nowMs) / 1000))
    : 0;
  const resetOtpValidSec = resetOtpExpiresAtMs
    ? Math.max(0, Math.ceil((resetOtpExpiresAtMs - nowMs) / 1000))
    : 0;
  const lockoutSec = lockoutState
    ? Math.max(0, Math.ceil((lockoutState.lockedUntilMs - nowMs) / 1000))
    : 0;

  const oauthDisabled =
    loadingProvider !== null ||
    Boolean(currentUser) ||
    switchingAccount ||
    emailSubmitting ||
    verifyingGooglePhoto ||
    requestingOtp ||
    requestingResetOtp;

  const runEmailCollisionCheck = async (
    targetEmail: string,
    mode: "login" | "register"
  ): Promise<EmailCheckResult | null> => {
    const clean = targetEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean)) {
      setEmailCheck(null);
      return null;
    }
    setCheckingEmail(true);
    try {
      const res = await fetch("/api/auth/check-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: clean, flow: mode }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as EmailCheckResult;
      setEmailCheck(data);
      return data;
    } catch {
      return null;
    } finally {
      setCheckingEmail(false);
    }
  };

  const startOAuth = async (provider: OAuthProvider) => {
    if (currentUser) {
      setErrorMsg(
        `Anda masih masuk sebagai ${currentUser.email}. Klik "Keluar untuk Ganti Akun" terlebih dahulu sebelum masuk dengan akun lain.`
      );
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);
    onClearAuthError?.();
    cleanupRef.current?.();
    cleanupRef.current = await launchOAuthLogin(provider, {
      providers,
      prefetchedUrls,
      onStartLoading: (p) => setLoadingProvider(p),
      onStopLoading: () => setLoadingProvider(null),
      onSessionRefresh: () => onRefreshSession?.(),
      onError: (msg) => {
        setLoadingProvider(null);
        setErrorMsg(msg);
      },
    });
  };

  const handleStartGoogleVerifyPhoto = async () => {
    if (currentUser) {
      setErrorMsg(
        `Anda masih masuk sebagai ${currentUser.email}. Keluar dahulu sebelum mendaftarkan akun baru.`
      );
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);
    onClearAuthError?.();

    if (normalizedEmail) {
      const check = await runEmailCollisionCheck(normalizedEmail, "register");
      if (check?.conflict && check.conflictMessage) {
        setErrorMsg(check.conflictMessage);
        return;
      }
    }

    verifyCleanupRef.current?.();
    verifyCleanupRef.current = await launchGmailVerifyWithGoogle({
      providers,
      loginHint: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalizedEmail)
        ? normalizedEmail
        : undefined,
      onStartLoading: () => setVerifyingGooglePhoto(true),
      onStopLoading: () => setVerifyingGooglePhoto(false),
      onVerified: (payload) => {
        setVerifiedGmail(payload);
        setEmailInput(payload.email);
        setNameInput((prev) => prev.trim() || payload.name);
        setEmailCheck(null);
        setErrorMsg(null);
      },
      onError: (msg) => {
        setErrorMsg(msg);
      },
    });
  };

  const handleRequestRegisterOtp = async () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalizedEmail)) {
      setErrorMsg("Masukkan alamat email yang valid terlebih dahulu.");
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);
    onClearAuthError?.();
    setRequestingOtp(true);
    try {
      const res = await fetch("/api/auth/register/request-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: normalizedEmail,
          name: nameInput.trim(),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        otpChallengeToken?: string;
        expiresInSeconds?: number;
        expiresAt?: number;
        resendCooldownSeconds?: number;
        remainingQuota?: number;
        retryAfterSeconds?: number;
        error?: string;
      };
      if (typeof data.remainingQuota === "number") {
        setOtpRemainingQuota(data.remainingQuota);
      }
      if (typeof data.retryAfterSeconds === "number" && data.retryAfterSeconds > 0) {
        setOtpCooldownUntilMs(Date.now() + data.retryAfterSeconds * 1000);
      }
      if (!res.ok || !data.otpChallengeToken) {
        throw new Error(data.error || "Gagal mengirim kode OTP.");
      }

      const expMs = data.expiresAt || Date.now() + (data.expiresInSeconds || 300) * 1000;
      setOtpChallengeToken(data.otpChallengeToken);
      setOtpSentToEmail(normalizedEmail);
      setOtpExpiresAtMs(expMs);
      setOtpCooldownUntilMs(Date.now() + (data.resendCooldownSeconds || 60) * 1000);
      setOtpCodeInput("");
      setSuccessMsg(`Kode OTP 6 digit telah dikirim ke ${normalizedEmail} (berlaku 5 menit).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal meminta kode OTP.");
    } finally {
      setRequestingOtp(false);
    }
  };

  const handleRequestResetOtp = async () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalizedEmail)) {
      setErrorMsg("Masukkan alamat email akun FiiTools yang terdaftar terlebih dahulu.");
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);
    onClearAuthError?.();
    setRequestingResetOtp(true);
    try {
      const res = await fetch("/api/auth/forgot-password/request-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: normalizedEmail }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        otpChallengeToken?: string;
        expiresInSeconds?: number;
        expiresAt?: number;
        resendCooldownSeconds?: number;
        remainingQuota?: number;
        retryAfterSeconds?: number;
        error?: string;
      };
      if (typeof data.remainingQuota === "number") {
        setResetRemainingQuota(data.remainingQuota);
      }
      if (typeof data.retryAfterSeconds === "number" && data.retryAfterSeconds > 0) {
        setResetCooldownUntilMs(Date.now() + data.retryAfterSeconds * 1000);
      }
      if (!res.ok || !data.otpChallengeToken) {
        throw new Error(data.error || "Gagal mengirim OTP reset kata sandi.");
      }

      const expMs = data.expiresAt || Date.now() + (data.expiresInSeconds || 300) * 1000;
      setResetOtpToken(data.otpChallengeToken);
      setResetOtpSentToEmail(normalizedEmail);
      setResetOtpExpiresAtMs(expMs);
      setResetCooldownUntilMs(Date.now() + (data.resendCooldownSeconds || 60) * 1000);
      setResetOtpCode("");
      setSuccessMsg(
        `Kode OTP reset kata sandi dikirim ke ${normalizedEmail}. Berlaku selama 5 menit.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal mengirim OTP reset kata sandi.");
    } finally {
      setRequestingResetOtp(false);
    }
  };

  const openForgotPasswordMode = (prefillEmail?: string) => {
    if (prefillEmail) setEmailInput(prefillEmail);
    setAuthMethodTab("email");
    setEmailFormMode("forgot");
    setErrorMsg(null);
    setSuccessMsg(null);
    setAttemptsWarning(null);
    setEmailCheck(null);
    setPasswordInput("");
    setConfirmPasswordInput("");
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (currentUser) {
      setErrorMsg(
        `Anda masih masuk sebagai ${currentUser.email}. Klik "Keluar untuk Ganti Akun" terlebih dahulu.`
      );
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);
    onClearAuthError?.();

    if (emailFormMode === "forgot") {
      if (!isResetOtpSentForCurrentEmail || !resetOtpToken) {
        await handleRequestResetOtp();
        return;
      }
      if (!/^\d{6}$/.test(resetOtpCode.trim())) {
        setErrorMsg("Masukkan 6 digit kode OTP yang dikirim ke email Anda.");
        return;
      }
      if (passwordInput.length < 8) {
        setErrorMsg("Kata sandi baru minimal 8 karakter.");
        return;
      }
      if (confirmPasswordInput !== passwordInput) {
        setErrorMsg("Konfirmasi kata sandi baru tidak cocok.");
        return;
      }

      setEmailSubmitting(true);
      try {
        const res = await fetch("/api/auth/forgot-password/reset", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: normalizedEmail,
            otpCode: resetOtpCode.trim(),
            otpChallengeToken: resetOtpToken,
            newPassword: passwordInput,
            confirmPassword: confirmPasswordInput,
          }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          message?: string;
          otpChallengeToken?: string | null;
          error?: string;
        };
        if (data.otpChallengeToken !== undefined) {
          setResetOtpToken(data.otpChallengeToken);
        }
        if (!res.ok) {
          throw new Error(data.error || "Gagal menyimpan kata sandi baru.");
        }

        setLockoutState(null);
        setAttemptsWarning(null);
        setResetOtpToken(null);
        setResetOtpCode("");
        setResetOtpExpiresAtMs(null);
        setPasswordInput("");
        setConfirmPasswordInput("");
        setEmailFormMode("login");
        setSuccessMsg(
          data.message ||
            "Kata sandi berhasil diperbarui & kunci akun dibuka. Silakan masuk dengan sandi baru."
        );
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Gagal memperbarui kata sandi.");
      } finally {
        setEmailSubmitting(false);
      }
      return;
    }

    const check = await runEmailCollisionCheck(normalizedEmail, emailFormMode);
    if (check?.conflict && check.conflictMessage) {
      setErrorMsg(check.conflictMessage);
      return;
    }

    if (
      emailFormMode === "register" &&
      isGmailAddress &&
      googleConfigured &&
      !isVerifiedForCurrentEmail &&
      !isOtpSentForCurrentEmail
    ) {
      setErrorMsg(
        "Untuk mendaftar dengan Gmail, selesaikan Verifikasi Google (untuk baca foto profil) atau kirim kode OTP email terlebih dahulu."
      );
      return;
    }

    setEmailSubmitting(true);
    try {
      const endpoint =
        emailFormMode === "register" ? "/api/auth/register" : "/api/auth/login";
      const payload =
        emailFormMode === "register"
          ? {
              email: normalizedEmail,
              name: nameInput.trim(),
              password: passwordInput,
              ...(isVerifiedForCurrentEmail && verifiedGmail
                ? { gmailVerificationToken: verifiedGmail.verificationToken }
                : {}),
              ...(isOtpSentForCurrentEmail && otpChallengeToken
                ? {
                    otpCode: otpCodeInput.trim(),
                    otpChallengeToken,
                  }
                : {}),
            }
          : {
              email: normalizedEmail,
              password: passwordInput,
            };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        error?: string;
        token?: string;
        user?: SaasUser;
        otpChallengeToken?: string | null;
        locked?: boolean;
        lockedUntil?: number | null;
        retryAfterSeconds?: number;
        attemptsRemaining?: number;
        maxAttempts?: number;
      };
      if (data.otpChallengeToken !== undefined && emailFormMode === "register") {
        setOtpChallengeToken(data.otpChallengeToken);
      }
      if (!res.ok) {
        if (emailFormMode === "login") {
          if (data.locked) {
            const until =
              typeof data.lockedUntil === "number" && data.lockedUntil > Date.now()
                ? data.lockedUntil
                : Date.now() + (data.retryAfterSeconds || 900) * 1000;
            setLockoutState({
              lockedUntilMs: until,
              message:
                data.error ||
                "Akun dikunci sementara setelah 3x salah kata sandi. Reset kata sandi via OTP atau tunggu beberapa saat.",
            });
            setAttemptsWarning(null);
            setErrorMsg(null);
            return;
          }
          if (typeof data.attemptsRemaining === "number") {
            const maxAtt = data.maxAttempts || 3;
            setAttemptsWarning(
              `Kata sandi salah. Sisa percobaan: ${data.attemptsRemaining} dari ${maxAtt} sebelum akun dikunci sementara.`
            );
            setErrorMsg(null);
            return;
          }
        }
        throw new Error(data.error || "Gagal memproses autentikasi email.");
      }

      setAttemptsWarning(null);
      setLockoutState(null);
      if (data.token && data.user && onAuthSuccess) {
        onAuthSuccess(data.token, data.user);
      } else {
        onRefreshSession?.();
        onClose();
      }
      setPasswordInput("");
      setOtpCodeInput("");
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Autentikasi email gagal. Silakan coba lagi."
      );
    } finally {
      setEmailSubmitting(false);
    }
  };

  const handleSwitchAccount = async () => {
    if (!onLogout) return;
    setSwitchingAccount(true);
    setErrorMsg(null);
    onClearAuthError?.();
    try {
      await onLogout();
    } finally {
      setSwitchingAccount(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-[#111216]/50 p-3 sm:p-5 backdrop-blur-xs overscroll-contain"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={onClose}
    >
      <div
        className="bento-enter flex max-h-[92vh] w-full max-w-[840px] flex-col overflow-hidden rounded-3xl border border-[#e2e4ea] bg-white shadow-2xl md:grid md:grid-cols-12"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Left / Top Brand Showcase Panel — Aligned 100% with FiiTools Light Bento & Crimson Theme */}
        <div className="relative flex flex-col justify-between border-b border-[#e2e4ea] bg-[#f8f9fb] bg-[linear-gradient(to_right,rgba(17,18,22,0.035)_1px,transparent_1px),linear-gradient(to_bottom,rgba(17,18,22,0.035)_1px,transparent_1px)] bg-[size:24px_24px] p-5 text-[#111216] sm:p-6 md:col-span-5 md:border-b-0 md:border-r md:p-7">
          <div>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/assets/aistudio/20261024_132559_326aee7b.png"
                  alt="Logo FiiTools"
                  referrerPolicy="no-referrer"
                  className="h-10 w-10 rounded-2xl border border-[#e2e4ea] bg-white object-contain p-0.5 shadow-xs"
                />
                <div>
                  <p className="font-display text-base font-bold tracking-tight text-[#111216]">
                    FiiTools SaaS
                  </p>
                  <p className="font-mono-tabular text-[11px] font-medium text-[#5a606e]">
                    fiitools.web.id
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Tutup dialog akun"
                className="bento-btn-secondary flex h-9 w-9 items-center justify-center p-0 text-[#5a606e] hover:text-[#111216] md:hidden"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 md:mt-7">
              <p className="font-mono-tabular text-[11px] font-bold text-[#b91c1c]">
                WORKSPACE BUILD PRIBADI
              </p>
              <h3 className="font-display mt-1.5 text-lg font-bold leading-snug text-[#111216] text-balance sm:text-xl">
                Kompilasi Web ke .APK &amp; .EXE dalam Satu Dashboard.
              </h3>
              <p className="mt-2 hidden text-xs leading-relaxed text-[#5a606e] md:block">
                Simpan riwayat build, pantau progres secara langsung, dan hubungkan repository Anda
                dengan kuota paket Starter gratis.
              </p>
            </div>
          </div>

          <div className="mt-6 hidden space-y-3 border-t border-[#e2e4ea] pt-5 text-xs text-[#111216] md:block">
            <div className="flex items-center gap-2.5">
              <Sparkles className="h-4 w-4 shrink-0 text-[#b91c1c]" aria-hidden="true" />
              <span>Gratis 5 build APK / bulan di paket Starter</span>
            </div>
            <div className="flex items-center gap-2.5">
              <Layers className="h-4 w-4 shrink-0 text-[#b91c1c]" aria-hidden="true" />
              <span>Workspace &amp; unggahan terisolasi per akun</span>
            </div>
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#16a34a]" aria-hidden="true" />
              <span>Proteksi sandi 3x salah, OTP 5 menit, &amp; anti-bentrok</span>
            </div>
          </div>
        </div>

        {/* Right Interactive Auth Workspace */}
        <div className="flex flex-1 flex-col overflow-y-auto bg-white p-5 sm:p-6 md:col-span-7 md:p-7">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2
                id="auth-modal-title"
                className="font-display text-lg font-bold text-[#111216] sm:text-xl"
              >
                {authMethodTab === "oauth"
                  ? "Masuk atau Daftar Cepat"
                  : emailFormMode === "register"
                  ? "Daftar Akun Baru"
                  : emailFormMode === "forgot"
                  ? "Reset Kata Sandi via OTP"
                  : "Masuk dengan Email"}
              </h2>
              <p className="mt-1 text-xs text-[#5a606e]">
                {authMethodTab === "oauth"
                  ? "Pilih Google atau GitHub untuk langsung masuk ke ruang kerja Anda."
                  : emailFormMode === "register"
                  ? "Daftarkan alamat Gmail Anda dengan verifikasi Google atau OTP 6 digit."
                  : emailFormMode === "forgot"
                  ? "Kami akan mengirim kode OTP 6 digit (berlaku 5 menit) ke email terdaftar Anda."
                  : "Masukkan email dan kata sandi akun FiiTools yang sudah terdaftar."}
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup dialog akun"
              className="bento-btn-secondary hidden h-9 w-9 shrink-0 items-center justify-center p-0 text-[#5a606e] hover:text-[#111216] md:flex"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {currentUser && (
            <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950">
              <p className="font-semibold">Sesi Akun Aktif Terdeteksi</p>
              <p className="mt-1 leading-relaxed text-amber-900">
                Anda sedang masuk sebagai{" "}
                <span className="font-mono-tabular font-semibold">{currentUser.email}</span>. Keluar
                terlebih dahulu jika ingin beralih ke akun lain.
              </p>
              {onLogout && (
                <button
                  type="button"
                  disabled={switchingAccount}
                  onClick={handleSwitchAccount}
                  className="bento-btn-secondary mt-2.5 inline-flex min-h-[38px] items-center gap-1.5 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#111216] disabled:opacity-60"
                >
                  <LogOut className="h-3.5 w-3.5 text-[#b91c1c]" aria-hidden="true" />
                  <span>{switchingAccount ? "Mengeluarkan Sesi..." : "Keluar untuk Ganti Akun"}</span>
                </button>
              )}
            </div>
          )}

          {emailEnabled && (
            <div className="mt-5 grid grid-cols-2 rounded-2xl border border-[#e2e4ea] bg-[#f4f5f7] p-1">
              <button
                type="button"
                onClick={() => {
                  setAuthMethodTab("oauth");
                  setErrorMsg(null);
                  setSuccessMsg(null);
                  setAttemptsWarning(null);
                  setEmailCheck(null);
                }}
                className={`min-h-[40px] cursor-pointer rounded-xl text-xs font-semibold transition-all ${
                  authMethodTab === "oauth"
                    ? "bg-white text-[#111216] shadow-xs"
                    : "text-[#5a606e] hover:text-[#111216]"
                }`}
              >
                Google / GitHub
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMethodTab("email");
                  setErrorMsg(null);
                }}
                className={`inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition-all ${
                  authMethodTab === "email"
                    ? "bg-white text-[#111216] shadow-xs"
                    : "text-[#5a606e] hover:text-[#111216]"
                }`}
              >
                <Mail className="h-3.5 w-3.5 text-[#b91c1c]" aria-hidden="true" />
                <span>Gmail &amp; Sandi</span>
              </button>
            </div>
          )}

          {authMethodTab === "oauth" ? (
            <div className="mt-5 space-y-3">
              <button
                type="button"
                disabled={oauthDisabled}
                onClick={() => startOAuth("google")}
                className="group flex min-h-[54px] w-full cursor-pointer items-center justify-between rounded-2xl border border-[#e2e4ea] bg-white px-4 py-3 text-sm font-semibold text-[#111216] transition-all hover:border-[#b91c1c] hover:bg-[#f8f9fb] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-55"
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
                      ? "Membuka Akun Google..."
                      : "Lanjutkan dengan Google"}
                  </span>
                </span>
                <ArrowRight
                  className="h-4 w-4 text-[#5a606e] transition-transform group-hover:translate-x-0.5 group-hover:text-[#b91c1c]"
                  aria-hidden="true"
                />
              </button>

              <button
                type="button"
                disabled={oauthDisabled}
                onClick={() => startOAuth("github")}
                className="group flex min-h-[54px] w-full cursor-pointer items-center justify-between rounded-2xl border border-[#111216] bg-[#111216] px-4 py-3 text-sm font-semibold text-white transition-all hover:bg-[#1f2229] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-55"
              >
                <span className="flex items-center gap-3">
                  <svg className="h-5 w-5 shrink-0 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.56-.29-5.25-1.28-5.25-5.69 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.1 11.1 0 0 1 5.8 0c2.21-1.49 3.18-1.18 3.18-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.42-2.7 5.39-5.27 5.68.41.36.78 1.06.78 2.14 0 1.55-.01 2.8-.01 3.18 0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5z" />
                  </svg>
                  <span>
                    {loadingProvider === "github"
                      ? "Membuka Akun GitHub..."
                      : "Lanjutkan dengan GitHub"}
                  </span>
                </span>
                <span className="text-[11px] font-medium text-white/75">+ Akses Repo</span>
              </button>

              {emailEnabled && (
                <div className="pt-2 text-center">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMethodTab("email");
                      setEmailFormMode("register");
                      setErrorMsg(null);
                      setSuccessMsg(null);
                    }}
                    className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 text-xs font-semibold text-[#5a606e] transition-colors hover:text-[#b91c1c]"
                  >
                    <span>Atau daftar manual dengan Gmail &amp; Sandi</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          ) : (
            <form onSubmit={handleEmailSubmit} className="mt-4 space-y-3.5">
              {/* Header switcher inside Email tab */}
              {emailFormMode === "forgot" ? (
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#111216]">
                    <KeyRound className="h-3.5 w-3.5 text-[#b91c1c]" aria-hidden="true" />
                    <span>Pemulihan Kata Sandi OTP</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setEmailFormMode("login");
                      setErrorMsg(null);
                      setSuccessMsg(null);
                    }}
                    className="inline-flex cursor-pointer items-center gap-1 font-semibold text-[#b91c1c] hover:underline"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Kembali ke Masuk</span>
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#111216]">
                    {emailFormMode === "login"
                      ? "Masuk Akun Email"
                      : "Pendaftaran Akun Starter Gratis"}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const nextMode = emailFormMode === "login" ? "register" : "login";
                      setEmailFormMode(nextMode);
                      setErrorMsg(null);
                      setSuccessMsg(null);
                      setAttemptsWarning(null);
                      setEmailCheck(null);
                      if (normalizedEmail) {
                        void runEmailCollisionCheck(normalizedEmail, nextMode);
                      }
                    }}
                    className="cursor-pointer font-semibold text-[#b91c1c] hover:underline"
                  >
                    {emailFormMode === "login"
                      ? "Belum punya akun? Daftar"
                      : "Sudah punya akun? Masuk"}
                  </button>
                </div>
              )}

              {emailFormMode === "register" && (
                <div>
                  <label
                    htmlFor="auth-name-input"
                    className="block text-xs font-semibold text-[#111216]"
                  >
                    Nama Lengkap
                  </label>
                  <input
                    id="auth-name-input"
                    type="text"
                    required
                    minLength={2}
                    maxLength={64}
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    placeholder="Nama Developer / Studio"
                    className="mt-1.5 min-h-[42px] w-full rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] px-3.5 py-2 text-xs text-[#111216] transition-colors focus:border-[#b91c1c] focus:bg-white focus:outline-none"
                  />
                </div>
              )}

              <div>
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="auth-email-input"
                    className="block text-xs font-semibold text-[#111216]"
                  >
                    Alamat Gmail / Email
                  </label>
                  {checkingEmail && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-[#5a606e]">
                      <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                      <span>Memeriksa...</span>
                    </span>
                  )}
                </div>
                <input
                  id="auth-email-input"
                  type="email"
                  required
                  value={emailInput}
                  onChange={(e) => {
                    setEmailInput(e.target.value);
                    setEmailCheck(null);
                    setErrorMsg(null);
                    setAttemptsWarning(null);
                  }}
                  onBlur={() => {
                    if (normalizedEmail && emailFormMode !== "forgot") {
                      void runEmailCollisionCheck(normalizedEmail, emailFormMode);
                    }
                  }}
                  placeholder="nama@gmail.com"
                  className="mt-1.5 min-h-[42px] w-full rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] px-3.5 py-2 text-xs text-[#111216] transition-colors focus:border-[#b91c1c] focus:bg-white focus:outline-none"
                />
              </div>

              {/* Real-Time Anti-Collision Guidance Banner */}
              {emailFormMode !== "forgot" && emailCheck?.conflict && emailCheck.conflictMessage && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950">
                  <p className="font-semibold">Akun Sudah Terdaftar dengan Metode Lain</p>
                  <p className="mt-1 leading-relaxed text-amber-900">
                    {emailCheck.conflictMessage}
                  </p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {emailCheck.provider === "google" && (
                      <button
                        type="button"
                        onClick={() => void startOAuth("google")}
                        className="bento-btn-primary min-h-[38px] px-3.5 py-1.5 text-xs font-semibold"
                      >
                        Masuk Langsung via Google
                      </button>
                    )}
                    {emailCheck.provider === "github" && (
                      <button
                        type="button"
                        onClick={() => void startOAuth("github")}
                        className="bento-btn-primary min-h-[38px] px-3.5 py-1.5 text-xs font-semibold"
                      >
                        Masuk Langsung via GitHub
                      </button>
                    )}
                    {emailCheck.provider === "email" && emailFormMode === "register" && (
                      <button
                        type="button"
                        onClick={() => {
                          setEmailFormMode("login");
                          setEmailCheck(null);
                          setErrorMsg(null);
                        }}
                        className="bento-btn-secondary min-h-[38px] bg-white px-3.5 py-1.5 text-xs font-semibold"
                      >
                        Pindah ke Tab Masuk Email
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Register Verification, Google Photo Reader & Transactional Gmail SMTP OTP */}
              {emailFormMode === "register" && !emailCheck?.conflict && (
                <div className="space-y-3 rounded-2xl border border-[#e2e4ea] bg-[#f8f9fb] p-3.5">
                  {isVerifiedForCurrentEmail && verifiedGmail ? (
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        {verifiedGmail.avatarUrl ? (
                          <img
                            src={verifiedGmail.avatarUrl}
                            alt={verifiedGmail.name || verifiedGmail.email}
                            referrerPolicy="no-referrer"
                            className="h-11 w-11 shrink-0 rounded-full border-2 border-[#16a34a] object-cover"
                          />
                        ) : (
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#16a34a] text-sm font-bold text-white">
                            {(verifiedGmail.name || verifiedGmail.email).slice(0, 1).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-[#16a34a]">
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Gmail &amp; Foto Google Terverifikasi</span>
                          </div>
                          <p className="font-mono-tabular truncate text-[11px] font-semibold text-[#111216]">
                            {verifiedGmail.email}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setVerifiedGmail(null)}
                        className="shrink-0 cursor-pointer text-[11px] font-semibold text-[#5a606e] hover:text-[#b91c1c]"
                      >
                        Ganti
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-start gap-2.5">
                        <UserCheck
                          className="mt-0.5 h-4 w-4 shrink-0 text-[#b91c1c]"
                          aria-hidden="true"
                        />
                        <div className="min-w-0 text-[11px] leading-relaxed text-[#5a606e]">
                          <p className="font-semibold text-[#111216]">
                            {isGmailAddress
                              ? "Verifikasi Gmail & Baca Foto Profil Google"
                              : "Verifikasi Kepemilikan Email"}
                          </p>
                          <p className="mt-0.5">
                            {isGmailAddress
                              ? "Verifikasi akun Google Anda (untuk membaca foto profil) atau kirim OTP 6 digit dengan masa berlaku 5 menit."
                              : "Verifikasi kepemilikan email sebelum membuat kata sandi akun baru."}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-col gap-2 sm:flex-row">
                        {googleConfigured && (
                          <button
                            type="button"
                            disabled={oauthDisabled}
                            onClick={handleStartGoogleVerifyPhoto}
                            className="bento-btn-secondary flex min-h-[42px] flex-1 items-center justify-center gap-2 bg-white px-3.5 py-2 text-xs font-semibold text-[#111216] hover:border-[#b91c1c] disabled:opacity-55"
                          >
                            {verifyingGooglePhoto ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#b91c1c]" />
                            ) : (
                              <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                                <path
                                  fill="#EA4335"
                                  d="M12 10.2v3.9h5.4c-.2 1.2-1.4 3.6-5.4 3.6-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.1 14.6 2 12 2 6.5 2 2 6.5 2 12s4.5 10 10 10c5.8 0 9.6-4.1 9.6-9.8 0-.7-.1-1.3-.2-2H12z"
                                />
                              </svg>
                            )}
                            <span className="whitespace-nowrap">
                              {verifyingGooglePhoto
                                ? "Memverifikasi..."
                                : "Autentikasi Google & Foto"}
                            </span>
                          </button>
                        )}

                        {emailOtpEnabled && (
                          <button
                            type="button"
                            disabled={oauthDisabled || !normalizedEmail || regCooldownSec > 0}
                            onClick={handleRequestRegisterOtp}
                            className="bento-btn-secondary flex min-h-[42px] items-center justify-center gap-1.5 bg-white px-3.5 py-2 text-xs font-semibold text-[#111216] whitespace-nowrap disabled:opacity-55"
                          >
                            {requestingOtp && (
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#b91c1c]" />
                            )}
                            <span>
                              {regCooldownSec > 0
                                ? `Tunggu ${regCooldownSec}d`
                                : isOtpSentForCurrentEmail
                                ? "Kirim Ulang OTP"
                                : "Kirim OTP Email"}
                            </span>
                          </button>
                        )}
                      </div>

                      {emailOtpEnabled && otpRemainingQuota !== null && (
                        <p className="font-mono-tabular text-[11px] text-[#5a606e]">
                          Sisa kuota kirim OTP periode ini: {otpRemainingQuota}/{maxOtpQuota} kali
                        </p>
                      )}

                      {isOtpSentForCurrentEmail && (
                        <div className="border-t border-[#e2e4ea] pt-2.5">
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <label
                              htmlFor="auth-otp-input"
                              className="font-semibold text-[#111216]"
                            >
                              Kode OTP 6-Digit
                            </label>
                            <span
                              className={`font-mono-tabular inline-flex items-center gap-1 font-semibold ${
                                regOtpValidSec > 0 ? "text-[#b91c1c]" : "text-[#dc2626]"
                              }`}
                            >
                              <Clock className="h-3 w-3" aria-hidden="true" />
                              {regOtpValidSec > 0
                                ? `Berlaku ${formatCountdownSeconds(regOtpValidSec)}`
                                : "Kedaluwarsa"}
                            </span>
                          </div>
                          <input
                            id="auth-otp-input"
                            type="text"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            maxLength={6}
                            required
                            value={otpCodeInput}
                            onChange={(e) =>
                              setOtpCodeInput(e.target.value.replace(/\D/g, "").slice(0, 6))
                            }
                            placeholder="123456"
                            className="font-mono-tabular mt-1.5 min-h-[42px] w-full rounded-xl border border-[#e2e4ea] bg-white px-3.5 py-2 text-center text-sm font-bold tracking-[0.35em] text-[#111216] focus:border-[#b91c1c] focus:outline-none"
                          />
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* Forgot Password Step-by-Step Card */}
              {emailFormMode === "forgot" && (
                <div className="space-y-3 rounded-2xl border border-[#e2e4ea] bg-[#f8f9fb] p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] text-[#5a606e]">
                      <p className="font-semibold text-[#111216]">Kirim OTP Reset ke Gmail / Email</p>
                      <p className="font-mono-tabular mt-0.5">
                        Maks {maxOtpQuota}x kirim per 15 menit · Masa berlaku 5 menit
                        {resetRemainingQuota !== null
                          ? ` · Sisa: ${resetRemainingQuota}/${maxOtpQuota}`
                          : ""}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={oauthDisabled || !normalizedEmail || resetCooldownSec > 0}
                      onClick={handleRequestResetOtp}
                      className="bento-btn-secondary inline-flex min-h-[38px] items-center gap-1.5 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#111216] whitespace-nowrap disabled:opacity-55"
                    >
                      {requestingResetOtp && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#b91c1c]" />
                      )}
                      <span>
                        {resetCooldownSec > 0
                          ? `Kirim Ulang (${resetCooldownSec}d)`
                          : isResetOtpSentForCurrentEmail
                          ? "Kirim Ulang OTP"
                          : "Kirim Kode OTP"}
                      </span>
                    </button>
                  </div>

                  {isResetOtpSentForCurrentEmail && (
                    <div className="space-y-3 border-t border-[#e2e4ea] pt-3">
                      <div>
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <label
                            htmlFor="reset-otp-input"
                            className="font-semibold text-[#111216]"
                          >
                            Kode OTP 6-Digit
                          </label>
                          <span
                            className={`font-mono-tabular inline-flex items-center gap-1 font-semibold ${
                              resetOtpValidSec > 0 ? "text-[#b91c1c]" : "text-[#dc2626]"
                            }`}
                          >
                            <Clock className="h-3 w-3" aria-hidden="true" />
                            {resetOtpValidSec > 0
                              ? `Berlaku ${formatCountdownSeconds(resetOtpValidSec)}`
                              : "Kedaluwarsa — minta kode baru"}
                          </span>
                        </div>
                        <input
                          id="reset-otp-input"
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          maxLength={6}
                          required
                          value={resetOtpCode}
                          onChange={(e) =>
                            setResetOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                          }
                          placeholder="123456"
                          className="font-mono-tabular mt-1.5 min-h-[42px] w-full rounded-xl border border-[#e2e4ea] bg-white px-3.5 py-2 text-center text-sm font-bold tracking-[0.35em] text-[#111216] focus:border-[#b91c1c] focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="reset-new-password"
                          className="block text-xs font-semibold text-[#111216]"
                        >
                          Kata Sandi Baru
                        </label>
                        <div className="relative mt-1.5">
                          <input
                            id="reset-new-password"
                            type={showPassword ? "text" : "password"}
                            required
                            minLength={8}
                            value={passwordInput}
                            onChange={(e) => setPasswordInput(e.target.value)}
                            placeholder="Minimal 8 karakter"
                            className="min-h-[42px] w-full rounded-xl border border-[#e2e4ea] bg-white py-2 pl-3.5 pr-10 text-xs text-[#111216] focus:border-[#b91c1c] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            aria-label={
                              showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"
                            }
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-[#5a606e] hover:text-[#111216]"
                          >
                            {showPassword ? (
                              <EyeOff className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <Eye className="h-4 w-4" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="reset-confirm-password"
                          className="block text-xs font-semibold text-[#111216]"
                        >
                          Ulangi Kata Sandi Baru
                        </label>
                        <div className="relative mt-1.5">
                          <input
                            id="reset-confirm-password"
                            type={showConfirmPassword ? "text" : "password"}
                            required
                            minLength={8}
                            value={confirmPasswordInput}
                            onChange={(e) => setConfirmPasswordInput(e.target.value)}
                            placeholder="Ketik ulang kata sandi baru"
                            className="min-h-[42px] w-full rounded-xl border border-[#e2e4ea] bg-white py-2 pl-3.5 pr-10 text-xs text-[#111216] focus:border-[#b91c1c] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowConfirmPassword((prev) => !prev)}
                            aria-label={
                              showConfirmPassword
                                ? "Sembunyikan konfirmasi kata sandi"
                                : "Tampilkan konfirmasi kata sandi"
                            }
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-[#5a606e] hover:text-[#111216]"
                          >
                            {showConfirmPassword ? (
                              <EyeOff className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <Eye className="h-4 w-4" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Standard Password Field for Login & Register */}
              {emailFormMode !== "forgot" && (
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="auth-password-input"
                      className="block text-xs font-semibold text-[#111216]"
                    >
                      Kata Sandi
                    </label>
                    {emailFormMode === "login" && (
                      <button
                        type="button"
                        onClick={() => openForgotPasswordMode(emailInput)}
                        className="cursor-pointer text-[11px] font-semibold text-[#b91c1c] hover:underline"
                      >
                        Lupa kata sandi?
                      </button>
                    )}
                  </div>
                  <div className="relative mt-1.5">
                    <input
                      id="auth-password-input"
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={8}
                      disabled={emailFormMode === "login" && lockoutSec > 0}
                      value={passwordInput}
                      onChange={(e) => setPasswordInput(e.target.value)}
                      placeholder="Minimal 8 karakter"
                      className="min-h-[42px] w-full rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] py-2 pl-3.5 pr-10 text-xs text-[#111216] transition-colors focus:border-[#b91c1c] focus:bg-white focus:outline-none disabled:opacity-60"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-[#5a606e] hover:text-[#111216]"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>
              )}

              {/* 3x Wrong Password Lockout Alert with Reset Password CTA & Live Countdown */}
              {emailFormMode === "login" && lockoutState && lockoutSec > 0 && (
                <div className="rounded-2xl border border-red-200 bg-red-50 p-3.5 text-xs text-[#991b1b]">
                  <div className="flex items-start gap-2.5">
                    <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#b91c1c]" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-[#111216]">Akun Dikunci Sementara (3x Salah Sandi)</p>
                      <p className="mt-1 leading-relaxed text-[#5a606e]">{lockoutState.message}</p>
                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono-tabular inline-flex items-center gap-1.5 text-xs font-bold text-[#b91c1c]">
                          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Tunggu {formatCountdownSeconds(lockoutSec)}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => openForgotPasswordMode(emailInput)}
                          className="bento-btn-primary inline-flex min-h-[38px] items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold"
                        >
                          <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Reset Kata Sandi via OTP</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Remaining Password Attempts Warning (Attempt 1 & 2) */}
              {emailFormMode === "login" && attemptsWarning && !lockoutState && (
                <div className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#d97706]" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="leading-relaxed">{attemptsWarning}</p>
                    <button
                      type="button"
                      onClick={() => openForgotPasswordMode(emailInput)}
                      className="mt-1.5 cursor-pointer text-[11px] font-semibold text-[#b91c1c] hover:underline"
                    >
                      Lupa kata sandi? Reset dengan OTP
                    </button>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={
                  oauthDisabled ||
                  Boolean(emailCheck?.conflict && emailFormMode !== "forgot") ||
                  (emailFormMode === "login" && lockoutSec > 0)
                }
                className="bento-btn-primary flex min-h-[46px] w-full items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-55"
              >
                {emailSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                <span>
                  {emailSubmitting
                    ? "Memproses..."
                    : emailFormMode === "forgot"
                    ? isResetOtpSentForCurrentEmail
                      ? "Simpan Sandi Baru & Buka Akun"
                      : "Kirim Kode OTP Reset"
                    : emailFormMode === "register"
                    ? "Selesaikan Pendaftaran Starter"
                    : "Masuk ke Workspace"}
                </span>
              </button>
            </form>
          )}

          {successMsg && (
            <div className="mt-4 flex items-start gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-[#16a34a]">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="break-words leading-relaxed">{successMsg}</span>
            </div>
          )}

          {displayedError && (
            <div className="mt-4 flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 p-3.5 text-xs text-[#dc2626]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="break-words leading-relaxed">{displayedError}</span>
            </div>
          )}

          <p className="mt-auto pt-5 text-[11px] leading-relaxed text-[#5a606e]">
            Dengan masuk atau mendaftar, Anda menyetujui{" "}
            {onOpenLegal ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenLegal("terms");
                  }}
                  className="cursor-pointer font-semibold text-[#111216] hover:text-[#b91c1c] hover:underline"
                >
                  Syarat &amp; Ketentuan
                </button>{" "}
                serta{" "}
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenLegal("privacy");
                  }}
                  className="cursor-pointer font-semibold text-[#111216] hover:text-[#b91c1c] hover:underline"
                >
                  Kebijakan Privasi
                </button>{" "}
                FiiTools SaaS.
              </>
            ) : (
              "Syarat & Ketentuan serta Kebijakan Privasi FiiTools SaaS."
            )}
          </p>
        </div>
      </div>
    </div>,
    document.body
  );
};
