import type { AuthProvidersStatus } from "../types/saas";

export type OAuthProvider = "google" | "github";

export interface OAuthLaunchHandlers {
  providers: AuthProvidersStatus | null;
  prefetchedUrls?: Partial<Record<OAuthProvider, string>>;
  onStartLoading: (provider: OAuthProvider) => void;
  onStopLoading: () => void;
  onSessionRefresh?: () => void;
  onError: (message: string) => void;
}

export function isEmbeddedIframe(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function isAndroidApkWebView(): boolean {
  if (typeof window === "undefined") return false;
  const hasBridge = typeof (window as unknown as { AndroidBlobBridge?: unknown }).AndroidBlobBridge !== "undefined";
  const ua = typeof navigator !== "undefined" ? navigator.userAgent || "" : "";
  return hasBridge || /; wv\)/i.test(ua);
}

export function getAllowedOAuthOrigin(origin: string): boolean {
  if (!origin || typeof window === "undefined") return false;
  return (
    origin === window.location.origin ||
    origin.endsWith(".run.app") ||
    origin.includes("localhost") ||
    origin === "https://fiitools.web.id" ||
    origin === "https://www.fiitools.web.id" ||
    origin.endsWith(".fiitools.web.id")
  );
}

export async function prefetchOAuthUrls(): Promise<Partial<Record<OAuthProvider, string>>> {
  const out: Partial<Record<OAuthProvider, string>> = {};
  const fetchOne = async (provider: OAuthProvider) => {
    const controller = new AbortController();
    const tid = window.setTimeout(() => controller.abort(), 6000);
    try {
      const res = await fetch(`/api/auth/${provider}/url`, { signal: controller.signal });
      if (!res.ok) return;
      const data = (await res.json()) as { configured?: boolean; url?: string | null };
      if (data.configured && data.url) {
        out[provider] = data.url;
      }
    } catch {
      // Fallback handled on click
    } finally {
      window.clearTimeout(tid);
    }
  };
  await Promise.all([fetchOne("google"), fetchOne("github")]);
  return out;
}

export interface GmailVerifySuccessPayload {
  email: string;
  name: string;
  avatarUrl: string | null;
  verificationToken: string;
}

export interface GmailVerifyHandlers {
  providers: AuthProvidersStatus | null;
  loginHint?: string;
  onStartLoading: () => void;
  onStopLoading: () => void;
  onVerified: (payload: GmailVerifySuccessPayload) => void;
  onError: (message: string) => void;
}

function isOAuthResultEventType(t: unknown): boolean {
  return (
    t === "SAAS_OAUTH_SUCCESS" ||
    t === "GITHUB_OAUTH_SUCCESS" ||
    t === "SAAS_OAUTH_ERROR" ||
    t === "GITHUB_OAUTH_ERROR" ||
    t === "SAAS_GMAIL_VERIFIED" ||
    t === "SAAS_GMAIL_VERIFY_ERROR"
  );
}

function watchPopupClosure(
  onClosed: () => void,
  onSessionRefresh?: () => void
): () => void {
  let active = true;
  let channel: BroadcastChannel | null = null;
  let focusDebounceTimer: number | null = null;

  const cleanup = () => {
    if (!active) return;
    active = false;
    if (focusDebounceTimer !== null) {
      window.clearTimeout(focusDebounceTimer);
      focusDebounceTimer = null;
    }
    window.clearTimeout(safetyTimer);
    window.removeEventListener("message", onMessage);
    window.removeEventListener("fiitools:oauth-resumed", onApkResume);
    window.removeEventListener("focus", onWindowFocus);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    try {
      channel?.close();
    } catch {
      // ignore
    }
  };

  const finishFromPopup = (needsRefresh: boolean) => {
    cleanup();
    onClosed();
    if (needsRefresh) {
      onSessionRefresh?.();
    }
  };

  const onMessage = (event: MessageEvent) => {
    if (!getAllowedOAuthOrigin(event.origin || "")) return;
    const t = event.data && typeof event.data === "object" ? event.data.type : null;
    if (isOAuthResultEventType(t)) {
      finishFromPopup(false);
    }
  };

  const onApkResume = () => {
    finishFromPopup(true);
  };

  const scheduleFocusRecovery = () => {
    if (!active || focusDebounceTimer !== null) return;
    // Wait briefly for BroadcastChannel / postMessage before checking session on focus return
    focusDebounceTimer = window.setTimeout(() => {
      if (active) {
        finishFromPopup(true);
      }
    }, 650);
  };

  const onWindowFocus = () => {
    scheduleFocusRecovery();
  };

  const onVisibilityChange = () => {
    if (document.visibilityState === "visible") {
      scheduleFocusRecovery();
    }
  };

  window.addEventListener("message", onMessage);
  window.addEventListener("fiitools:oauth-resumed", onApkResume);
  window.addEventListener("focus", onWindowFocus);
  document.addEventListener("visibilitychange", onVisibilityChange);

  try {
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel("fiitools_oauth");
      channel.onmessage = (ev: MessageEvent) => {
        const t = ev.data && typeof ev.data === "object" ? ev.data.type : null;
        if (isOAuthResultEventType(t)) {
          finishFromPopup(true);
        }
      };
    }
  } catch {
    // BroadcastChannel optional
  }

  const safetyTimer = window.setTimeout(() => {
    finishFromPopup(true);
  }, 120000);

  return cleanup;
}

export async function launchOAuthLogin(
  provider: OAuthProvider,
  handlers: OAuthLaunchHandlers
): Promise<(() => void) | undefined> {
  const { providers, prefetchedUrls, onStartLoading, onStopLoading, onSessionRefresh, onError } =
    handlers;
  const label = provider === "google" ? "Google" : "GitHub";
  const expectedCallback = `${window.location.origin}/api/auth/${provider}/callback`;

  if (providers && providers[provider] && providers[provider].configured === false) {
    const missingEnv =
      provider === "google"
        ? "GOOGLE_OAUTH_CLIENT_ID & GOOGLE_OAUTH_CLIENT_SECRET"
        : "GITHUB_OAUTH_CLIENT_ID & GITHUB_OAUTH_CLIENT_SECRET";
    onError(
      `Login ${label} belum aktif di server. Pastikan ${missingEnv} terpasang dengan Callback URL: ${providers[provider].callbackUrl || expectedCallback}`
    );
    return undefined;
  }

  // Native .apk WebView: always navigate directly in-frame so MainActivity intercepts OAuth to Chrome Custom Tabs
  // and delivers the App Link callback back to WebView with HttpOnly cookies preserved.
  if (!isEmbeddedIframe() && isAndroidApkWebView()) {
    onStartLoading(provider);
    const onApkResumed = () => {
      window.removeEventListener("fiitools:oauth-resumed", onApkResumed);
      window.clearTimeout(apkSafetyTimer);
      onStopLoading();
      onSessionRefresh?.();
    };
    window.addEventListener("fiitools:oauth-resumed", onApkResumed);
    const apkSafetyTimer = window.setTimeout(() => {
      window.removeEventListener("fiitools:oauth-resumed", onApkResumed);
      onStopLoading();
    }, 20000);
    window.location.assign(`/api/auth/${provider}`);
    return () => {
      window.removeEventListener("fiitools:oauth-resumed", onApkResumed);
      window.clearTimeout(apkSafetyTimer);
    };
  }

  // Top-level browser (production fiitools.web.id / localhost): use full same-tab OAuth redirect.
  // Eliminates popup blockers and Cross-Origin-Opener-Policy (COOP) window.closed console errors completely.
  if (!isEmbeddedIframe()) {
    onStartLoading(provider);
    window.location.assign(`/api/auth/${provider}`);
    return undefined;
  }

  // Iframe preview context: open provider authorization URL in popup without polling popup.closed
  let targetUrl = prefetchedUrls?.[provider] || null;
  if (!targetUrl) {
    onStartLoading(provider);
    const controller = new AbortController();
    const tid = window.setTimeout(() => controller.abort(), 7000);
    try {
      const res = await fetch(`/api/auth/${provider}/url`, { signal: controller.signal });
      if (!res.ok) {
        throw new Error(`Server OAuth merespons HTTP ${res.status}.`);
      }
      const data = (await res.json()) as {
        configured?: boolean;
        url?: string | null;
        callbackUrl?: string;
      };
      if (!data.configured || !data.url) {
        throw new Error(
          `Login ${label} belum aktif di server (Callback: ${data.callbackUrl || expectedCallback}).`
        );
      }
      targetUrl = data.url;
    } catch (err) {
      onStopLoading();
      onError(
        err instanceof Error
          ? err.message
          : `Gagal menghubungi endpoint autentikasi ${label}.`
      );
      return undefined;
    } finally {
      window.clearTimeout(tid);
    }
  } else {
    onStartLoading(provider);
  }

  const popup = window.open(
    targetUrl,
    `fiitools_${provider}_oauth`,
    "width=560,height=680"
  );
  if (!popup) {
    onStopLoading();
    onError(
      `Popup ${label} diblokir oleh browser. Izinkan popup untuk situs ini lalu klik tombol masuk lagi.`
    );
    return undefined;
  }

  return watchPopupClosure(onStopLoading, onSessionRefresh);
}

export async function launchGmailVerifyWithGoogle(
  handlers: GmailVerifyHandlers
): Promise<(() => void) | undefined> {
  const { providers, loginHint, onStartLoading, onStopLoading, onVerified, onError } = handlers;

  if (providers && providers.google && providers.google.configured === false) {
    onError("Verifikasi Google belum aktif di server. Hubungi administrator.");
    return undefined;
  }

  const queryParams = new URLSearchParams({ intent: "verify_gmail_register" });
  if (loginHint && loginHint.trim()) {
    queryParams.set("login_hint", loginHint.trim().toLowerCase());
  }

  // Top-level browser or APK WebView: redirect cleanly and recover verified Gmail via cookie on /?gmail_verify=1
  if (!isEmbeddedIframe()) {
    onStartLoading();
    window.location.assign(`/api/auth/google?${queryParams.toString()}`);
    return undefined;
  }

  onStartLoading();
  const controller = new AbortController();
  const tid = window.setTimeout(() => controller.abort(), 7000);
  let targetUrl = "";
  try {
    const res = await fetch(`/api/auth/google/url?${queryParams.toString()}`, {
      signal: controller.signal,
    });
    const data = (await res.json()) as { configured?: boolean; url?: string | null };
    if (!res.ok || !data.configured || !data.url) {
      throw new Error("Verifikasi Google belum tersedia di server.");
    }
    targetUrl = data.url;
  } catch (err) {
    onStopLoading();
    onError(err instanceof Error ? err.message : "Gagal menghubungi layanan Google.");
    return undefined;
  } finally {
    window.clearTimeout(tid);
  }

  let finished = false;
  let channel: BroadcastChannel | null = null;
  let focusDebounce: number | null = null;

  const cleanup = () => {
    if (finished) return;
    finished = true;
    if (focusDebounce !== null) window.clearTimeout(focusDebounce);
    window.clearTimeout(safetyTimer);
    window.removeEventListener("message", onMessage);
    window.removeEventListener("focus", scheduleCookieFallback);
    document.removeEventListener("visibilitychange", onVisibility);
    try {
      channel?.close();
    } catch {
      // ignore
    }
  };

  const handlePayload = (payload: unknown) => {
    if (!payload || typeof payload !== "object") return false;
    const data = payload as Record<string, unknown>;
    if (data.type === "SAAS_GMAIL_VERIFIED" && typeof data.email === "string") {
      cleanup();
      onStopLoading();
      onVerified({
        email: data.email,
        name: typeof data.name === "string" ? data.name : "",
        avatarUrl: typeof data.avatarUrl === "string" ? data.avatarUrl : null,
        verificationToken:
          typeof data.verificationToken === "string" ? data.verificationToken : "",
      });
      return true;
    }
    if (data.type === "SAAS_GMAIL_VERIFY_ERROR" || data.type === "SAAS_OAUTH_ERROR") {
      cleanup();
      onStopLoading();
      onError(
        typeof data.error === "string" && data.error.trim()
          ? data.error
          : "Verifikasi akun Google gagal."
      );
      return true;
    }
    return false;
  };

  const onMessage = (event: MessageEvent) => {
    if (!getAllowedOAuthOrigin(event.origin || "")) return;
    handlePayload(event.data);
  };

  const scheduleCookieFallback = () => {
    if (finished || focusDebounce !== null) return;
    focusDebounce = window.setTimeout(async () => {
      if (finished) return;
      try {
        const check = await fetch("/api/auth/gmail-verify-session");
        const json = (await check.json()) as {
          verified?: boolean;
          email?: string;
          name?: string;
          avatarUrl?: string | null;
          verificationToken?: string;
        };
        if (json.verified && json.email && json.verificationToken) {
          cleanup();
          onStopLoading();
          onVerified({
            email: json.email,
            name: json.name || "",
            avatarUrl: json.avatarUrl || null,
            verificationToken: json.verificationToken,
          });
          return;
        }
      } catch {
        // ignore
      }
      cleanup();
      onStopLoading();
    }, 700);
  };

  const onVisibility = () => {
    if (document.visibilityState === "visible") scheduleCookieFallback();
  };

  window.addEventListener("message", onMessage);
  window.addEventListener("focus", scheduleCookieFallback);
  document.addEventListener("visibilitychange", onVisibility);

  try {
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel("fiitools_oauth");
      channel.onmessage = (ev: MessageEvent) => {
        handlePayload(ev.data);
      };
    }
  } catch {
    // ignore
  }

  const safetyTimer = window.setTimeout(() => {
    cleanup();
    onStopLoading();
  }, 120000);

  const popup = window.open(
    targetUrl,
    "fiitools_google_verify",
    "width=540,height=660"
  );
  if (!popup) {
    cleanup();
    onStopLoading();
    onError("Popup diblokir oleh browser. Izinkan popup untuk verifikasi Gmail.");
    return undefined;
  }

  return cleanup;
}
