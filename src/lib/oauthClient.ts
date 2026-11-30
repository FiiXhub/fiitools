import type { AuthProvidersStatus } from "../types/saas";

export type OAuthProvider = "google" | "github";

export interface OAuthLaunchHandlers {
  providers: AuthProvidersStatus | null;
  prefetchedUrls?: Partial<Record<OAuthProvider, string>>;
  onStartLoading: (provider: OAuthProvider) => void;
  onStopLoading: () => void;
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

function watchPopupClosure(
  popup: Window,
  onClosed: () => void
): () => void {
  let active = true;
  const cleanup = () => {
    if (!active) return;
    active = false;
    window.clearInterval(pollTimer);
    window.clearTimeout(safetyTimer);
    window.removeEventListener("message", onMessage);
  };

  const onMessage = (event: MessageEvent) => {
    if (!getAllowedOAuthOrigin(event.origin || "")) return;
    const t = event.data && typeof event.data === "object" ? event.data.type : null;
    if (
      t === "SAAS_OAUTH_SUCCESS" ||
      t === "GITHUB_OAUTH_SUCCESS" ||
      t === "SAAS_OAUTH_ERROR" ||
      t === "GITHUB_OAUTH_ERROR"
    ) {
      cleanup();
      onClosed();
    }
  };

  window.addEventListener("message", onMessage);

  const pollTimer = window.setInterval(() => {
    try {
      if (popup.closed) {
        cleanup();
        onClosed();
      }
    } catch {
      // Ignore cross-origin frame access checks while navigating provider pages
    }
  }, 400);

  const safetyTimer = window.setTimeout(() => {
    cleanup();
    onClosed();
  }, 180000);

  return cleanup;
}

export async function launchOAuthLogin(
  provider: OAuthProvider,
  handlers: OAuthLaunchHandlers
): Promise<(() => void) | undefined> {
  const { providers, prefetchedUrls, onStartLoading, onStopLoading, onError } = handlers;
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

  // Top-level browser (production fiitools.web.id / localhost): open /api/auth/<provider> synchronously inside click gesture
  if (!isEmbeddedIframe()) {
    onStartLoading(provider);
    const popup = window.open(
      `/api/auth/${provider}`,
      `fiitools_${provider}_oauth`,
      "width=560,height=680"
    );

    if (!popup || popup.closed || typeof popup.closed === "undefined") {
      // Fallback seamlessly to full-page redirect when popup blockers block popups
      window.location.assign(`/api/auth/${provider}`);
      return undefined;
    }

    return watchPopupClosure(popup, onStopLoading);
  }

  // Iframe preview context: open provider authorization URL directly (never container route)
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
  if (!popup || popup.closed || typeof popup.closed === "undefined") {
    onStopLoading();
    onError(
      `Popup ${label} diblokir oleh browser. Izinkan popup untuk situs ini lalu klik tombol masuk lagi.`
    );
    return undefined;
  }

  return watchPopupClosure(popup, onStopLoading);
}
