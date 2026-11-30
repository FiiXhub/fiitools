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

function isOAuthResultEventType(t: unknown): boolean {
  return (
    t === "SAAS_OAUTH_SUCCESS" ||
    t === "GITHUB_OAUTH_SUCCESS" ||
    t === "SAAS_OAUTH_ERROR" ||
    t === "GITHUB_OAUTH_ERROR"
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
