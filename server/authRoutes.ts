import crypto from "node:crypto";
import type { Express, Request, Response } from "express";
import {
  DEVICE_COOKIE_NAME,
  OWNER_ADMIN_EMAIL,
  SAAS_COOKIE_NAME,
  escapeJsonForInlineScript,
  getClientIp,
  hashIpForAudit,
  resolveOrMintDeviceId,
  resolveSaasSession,
  sealSaasSession,
  signOAuthState,
  verifyOAuthStateDetails,
} from "./security.ts";
import {
  OAuthAccountConflictError,
  authenticateEmailUser,
  getPlanById,
  getUserById,
  isDeviceOrIpBlockedForNewStarter,
  recordAuditLog,
  registerEmailUser,
  upsertOAuthUser,
} from "./saasStore.ts";

export function isHttpsRequest(req?: Request): boolean {
  if (!req) {
    return process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL);
  }
  const xfProto = req.headers["x-forwarded-proto"];
  const proto =
    typeof xfProto === "string"
      ? xfProto.split(",")[0].trim().toLowerCase()
      : req.protocol?.toLowerCase();
  if (proto === "https") return true;
  if (req.secure) return true;
  const host = getRequestHost(req);
  if (host && !host.startsWith("localhost") && !host.startsWith("127.0.0.1")) {
    return process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL);
  }
  return false;
}

function getRequestHost(req?: Request): string {
  if (!req) return "";
  const xfHost = req.headers["x-forwarded-host"];
  const raw =
    typeof xfHost === "string"
      ? xfHost.split(",")[0].trim()
      : Array.isArray(xfHost) && xfHost.length > 0
      ? xfHost[0].trim()
      : req.headers.host || "";
  return raw.replace(/\/+$/, "");
}

export function buildSessionCookie(
  req: Request,
  name: string,
  value: string,
  maxAgeSeconds = 86400
): string {
  const encoded = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly`;
  if (isHttpsRequest(req)) {
    return `${encoded}; Secure; SameSite=None; Partitioned`;
  }
  return `${encoded}; SameSite=Lax`;
}

export function getAppBaseUrl(req?: Request): string {
  const reqHost = getRequestHost(req);
  if (reqHost) {
    const proto = isHttpsRequest(req) ? "https" : "http";
    return `${proto}://${reqHost}`;
  }

  const configured = (process.env.APP_URL || "").trim().replace(/\/+$/, "");
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured;
  }

  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`;
  }

  return "http://localhost:3000";
}

function cleanEnvCredential(raw: string | undefined): string {
  return (raw || "").trim().replace(/^["']+|["']+$/g, "").trim();
}

export function getGoogleOAuthConfig(req?: Request) {
  const clientId = cleanEnvCredential(process.env.GOOGLE_OAUTH_CLIENT_ID);
  const clientSecret = cleanEnvCredential(process.env.GOOGLE_OAUTH_CLIENT_SECRET);
  return {
    clientId,
    clientSecret,
    configured: Boolean(clientId && clientSecret),
    callbackUrl: `${getAppBaseUrl(req)}/api/auth/google/callback`,
  };
}

export function getGitHubOAuthConfig(req?: Request) {
  const clientId = cleanEnvCredential(process.env.GITHUB_OAUTH_CLIENT_ID);
  const clientSecret = cleanEnvCredential(process.env.GITHUB_OAUTH_CLIENT_SECRET);
  return {
    clientId,
    clientSecret,
    configured: Boolean(clientId && clientSecret),
    callbackUrl: `${getAppBaseUrl(req)}/api/auth/github/callback`,
  };
}

export function isAnyAuthProviderConfigured(): boolean {
  return getGoogleOAuthConfig().configured || getGitHubOAuthConfig().configured;
}

export function buildPublicUserView(
  user: Awaited<ReturnType<typeof getUserById>>,
  sessionHasGithubToken: boolean
) {
  if (!user) return null;
  const plan = getPlanById(user.plan_id);
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    avatarUrl: user.avatar_url,
    provider: user.primary_provider,
    githubLogin: user.github_login,
    githubConnected: sessionHasGithubToken,
    role: user.role,
    isOwner: user.role === "owner" && user.email.toLowerCase() === OWNER_ADMIN_EMAIL,
    planId: user.plan_id,
    planName: plan.name,
    maxZipMb: plan.max_zip_mb,
    allowPrivateGithub: plan.allow_private_github || user.role === "owner",
    monthlyBuildUsed: user.monthly_builds_used,
    monthlyBuildLimit: user.monthly_build_limit,
    quotaResetAt: user.quota_reset_at,
    isBanned: user.is_banned,
  };
}

function sendOAuthPopupOrRedirectError(
  res: Response,
  statusCode: number,
  provider: "google" | "github",
  message: string
) {
  const eventType = provider === "google" ? "SAAS_OAUTH_ERROR" : "GITHUB_OAUTH_ERROR";
  const payload = escapeJsonForInlineScript({
    type: eventType,
    provider,
    error: message,
  });
  const redirectTarget = escapeJsonForInlineScript(`/?auth_error=${encodeURIComponent(message)}`);
  const safeText = message.replace(/[<>&]/g, "");

  res.status(statusCode).setHeader("Content-Type", "text/html; charset=utf-8").send(`
    <!DOCTYPE html>
    <html lang="id">
      <head><meta charset="utf-8"><title>Autentikasi Gagal</title></head>
      <body style="font-family:system-ui,-apple-system,sans-serif;padding:24px;color:#111216;">
        <script>
          (function() {
            var payload = ${payload};
            try {
              if (typeof BroadcastChannel !== "undefined") {
                var bc = new BroadcastChannel("fiitools_oauth");
                bc.postMessage(payload);
                bc.close();
              }
            } catch (e) {}
            var handledOpener = false;
            try {
              if (window.opener && !window.opener.closed) {
                window.opener.postMessage(payload, window.location.origin);
                handledOpener = true;
                window.close();
              }
            } catch (e) {}
            if (!handledOpener) {
              if (window.name && window.name.indexOf("fiitools_") === 0) {
                setTimeout(function() { window.close(); }, 150);
              }
              window.location.replace(${redirectTarget});
            }
          })();
        </script>
        <p>${safeText}</p>
        <p><a href="/">Kembali ke FiiTools</a></p>
      </body>
    </html>
  `);
}

export function registerAuthRoutes(app: Express) {
  // 1. OAuth Provider availability + callback URLs (clientId strictly restricted to verified Owner)
  app.get("/api/auth/providers", (req: Request, res: Response) => {
    const google = getGoogleOAuthConfig(req);
    const github = getGitHubOAuthConfig(req);
    const session = resolveSaasSession(req);
    const isOwner = Boolean(
      session &&
        session.role === "owner" &&
        session.email.toLowerCase() === OWNER_ADMIN_EMAIL
    );
    res.json({
      google: {
        configured: google.configured,
        callbackUrl: google.callbackUrl,
        ...(isOwner ? { clientId: google.clientId || null } : {}),
      },
      github: {
        configured: github.configured,
        callbackUrl: github.callbackUrl,
        ...(isOwner ? { clientId: github.clientId || null } : {}),
      },
      emailAuthEnabled: true,
      authRequiredForProduction: true,
    });
  });

  // 1b. Email + Password Registration
  app.post("/api/auth/register", async (req: Request, res: Response) => {
    const existingSession = resolveSaasSession(req);
    if (existingSession) {
      res.status(409).json({
        error: `Anda masih masuk sebagai ${existingSession.email}. Keluar terlebih dahulu sebelum mendaftar akun baru.`,
      });
      return;
    }

    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      res.status(400).json({ error: "Format alamat email tidak valid." });
      return;
    }
    if (name.length < 2 || name.length > 64) {
      res.status(400).json({ error: "Nama lengkap harus antara 2 hingga 64 karakter." });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: "Kata sandi minimal 8 karakter." });
      return;
    }

    const did = resolveOrMintDeviceId(req);
    const ipHash = hashIpForAudit(getClientIp(req));

    try {
      await isDeviceOrIpBlockedForNewStarter({
        email,
        deviceHash: did.deviceHash,
        ipHash,
        isNewDevice: did.isNew,
      });

      const saasUser = await registerEmailUser({ email, name, password });

      await recordAuditLog({
        userId: saasUser.id,
        actorEmail: saasUser.email,
        action: "auth.register.device_claim",
        ipHash,
        userAgent: req.headers["user-agent"],
        severity: "info",
        metadata: {
          deviceHash: did.deviceHash,
          emailMasked: saasUser.email.replace(/^(..).*(@.*)$/, "$1***$2"),
          provider: "email",
        },
      });

      const sessionToken = sealSaasSession({
        userId: saasUser.id,
        email: saasUser.email,
        name: saasUser.name,
        avatarUrl: saasUser.avatar_url,
        provider: "email",
        role: saasUser.role,
        githubAccessToken: null,
        githubLogin: null,
        exp: Date.now() + 24 * 60 * 60 * 1000,
      });

      res.setHeader("Set-Cookie", [
        buildSessionCookie(req, SAAS_COOKIE_NAME, sessionToken),
        buildSessionCookie(req, DEVICE_COOKIE_NAME, did.deviceCookieToken, 31536000),
      ]);

      res.status(201).json({
        token: sessionToken,
        user: buildPublicUserView(saasUser, false),
      });
    } catch (err) {
      const status = err instanceof OAuthAccountConflictError ? err.statusCode : 400;
      res.status(status).json({
        error: err instanceof Error ? err.message : "Gagal mendaftarkan akun baru.",
      });
    }
  });

  // 1c. Email + Password Login
  app.post("/api/auth/login", async (req: Request, res: Response) => {
    const existingSession = resolveSaasSession(req);
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";

    if (!email || !password) {
      res.status(400).json({ error: "Email dan kata sandi wajib diisi." });
      return;
    }

    if (existingSession && existingSession.email.toLowerCase() !== email) {
      res.status(409).json({
        error: `Anda masih masuk sebagai ${existingSession.email}. Silakan keluar terlebih dahulu sebelum beralih akun.`,
      });
      return;
    }

    const ipHash = hashIpForAudit(getClientIp(req));
    try {
      const saasUser = await authenticateEmailUser({ email, password });
      if (!saasUser) {
        await recordAuditLog({
          actorEmail: email,
          action: "auth.login.email_failed",
          ipHash,
          userAgent: req.headers["user-agent"],
          severity: "warn",
        });
        res.status(401).json({ error: "Email atau kata sandi tidak sesuai." });
        return;
      }

      const sessionToken = sealSaasSession({
        userId: saasUser.id,
        email: saasUser.email,
        name: saasUser.name,
        avatarUrl: saasUser.avatar_url,
        provider: saasUser.primary_provider,
        role: saasUser.role,
        githubAccessToken: existingSession?.githubAccessToken || null,
        githubLogin: existingSession?.githubLogin || saasUser.github_login,
        exp: Date.now() + 24 * 60 * 60 * 1000,
      });

      await recordAuditLog({
        userId: saasUser.id,
        actorEmail: saasUser.email,
        action: "auth.login.email",
        ipHash,
        userAgent: req.headers["user-agent"],
        severity: "info",
      });

      res.setHeader("Set-Cookie", buildSessionCookie(req, SAAS_COOKIE_NAME, sessionToken));
      res.json({
        token: sessionToken,
        user: buildPublicUserView(saasUser, Boolean(existingSession?.githubAccessToken)),
      });
    } catch (err) {
      res.status(403).json({
        error: err instanceof Error ? err.message : "Gagal masuk dengan email.",
      });
    }
  });

  // 2. Current authenticated SaaS profile
  app.get("/api/auth/me", async (req: Request, res: Response) => {
    const session = resolveSaasSession(req);
    if (!session) {
      res.json({ authenticated: false, user: null });
      return;
    }

    try {
      const dbUser = await getUserById(session.userId);
      if (!dbUser || dbUser.is_banned) {
        res.json({ authenticated: false, user: null });
        return;
      }

      res.json({
        authenticated: true,
        user: buildPublicUserView(dbUser, Boolean(session.githubAccessToken)),
      });
    } catch {
      res.json({ authenticated: false, user: null });
    }
  });

  // 3a. Direct Google OAuth initiation (302 redirect — immune to popup blockers)
  app.get("/api/auth/google", (req: Request, res: Response) => {
    const google = getGoogleOAuthConfig(req);
    if (!google.configured) {
      sendOAuthPopupOrRedirectError(
        res,
        500,
        "google",
        `Login Google belum aktif di server. Pastikan GOOGLE_OAUTH_CLIENT_ID & GOOGLE_OAUTH_CLIENT_SECRET terpasang dan Callback URL: ${google.callbackUrl}`
      );
      return;
    }

    const did = resolveOrMintDeviceId(req);
    if (did.isNew) {
      res.setHeader(
        "Set-Cookie",
        buildSessionCookie(req, DEVICE_COOKIE_NAME, did.deviceCookieToken, 31536000)
      );
    }

    const state = signOAuthState(
      "google",
      crypto.randomBytes(16).toString("hex"),
      Date.now() + 10 * 60 * 1000,
      "login"
    );

    const params = new URLSearchParams({
      client_id: google.clientId,
      redirect_uri: google.callbackUrl,
      response_type: "code",
      scope: "openid email profile",
      access_type: "online",
      prompt: "select_account",
      state,
    });

    res.redirect(302, `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
  });

  // 3b. Google OAuth URL generator (JSON API)
  app.get("/api/auth/google/url", (req: Request, res: Response) => {
    const google = getGoogleOAuthConfig(req);
    if (!google.configured) {
      res.json({
        configured: false,
        url: null,
        callbackUrl: google.callbackUrl,
      });
      return;
    }

    const did = resolveOrMintDeviceId(req);
    if (did.isNew) {
      res.setHeader(
        "Set-Cookie",
        buildSessionCookie(req, DEVICE_COOKIE_NAME, did.deviceCookieToken, 31536000)
      );
    }

    const state = signOAuthState(
      "google",
      crypto.randomBytes(16).toString("hex"),
      Date.now() + 10 * 60 * 1000,
      "login"
    );

    const params = new URLSearchParams({
      client_id: google.clientId,
      redirect_uri: google.callbackUrl,
      response_type: "code",
      scope: "openid email profile",
      access_type: "online",
      prompt: "select_account",
      state,
    });

    res.json({
      configured: true,
      url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
      callbackUrl: google.callbackUrl,
    });
  });

  // 4. Google OAuth callback handler
  const handleGoogleCallback = async (req: Request, res: Response) => {
    const code = typeof req.query.code === "string" ? req.query.code.trim() : "";
    const state = typeof req.query.state === "string" ? req.query.state.trim() : "";
    const oauthErr = typeof req.query.error === "string" ? req.query.error.trim() : "";

    if (oauthErr) {
      sendOAuthPopupOrRedirectError(res, 400, "google", `Login Google dibatalkan: ${oauthErr}`);
      return;
    }

    const stateDetails = state ? verifyOAuthStateDetails(state, "google") : { valid: false, intent: "login" as const };
    if (!code || !state || !stateDetails.valid) {
      sendOAuthPopupOrRedirectError(
        res,
        400,
        "google",
        "Sesi otorisasi Google OAuth tidak valid atau telah kedaluwarsa. Silakan coba lagi."
      );
      return;
    }

    const google = getGoogleOAuthConfig(req);
    if (!google.configured) {
      sendOAuthPopupOrRedirectError(
        res,
        500,
        "google",
        "GOOGLE_OAUTH_CLIENT_ID atau GOOGLE_OAUTH_CLIENT_SECRET belum dikonfigurasi di server."
      );
      return;
    }

    try {
      const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: google.clientId,
          client_secret: google.clientSecret,
          redirect_uri: google.callbackUrl,
          grant_type: "authorization_code",
        }),
      });

      const tokenJson = (await tokenRes.json()) as {
        access_token?: string;
        error?: string;
        error_description?: string;
      };

      if (!tokenRes.ok || !tokenJson.access_token) {
        throw new Error(
          tokenJson.error_description ||
            tokenJson.error ||
            `Gagal menukar kode OAuth Google (callback: ${google.callbackUrl}).`
        );
      }

      const userInfoRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      });

      const profile = (await userInfoRes.json()) as {
        sub?: string;
        email?: string;
        email_verified?: boolean;
        name?: string;
        picture?: string;
      };

      if (!userInfoRes.ok || !profile.sub || !profile.email || !profile.email_verified) {
        throw new Error("Email Google belum terverifikasi atau gagal membaca profil Google.");
      }

      const did = resolveOrMintDeviceId(req);
      const ipHash = hashIpForAudit(getClientIp(req));
      const existingSession = resolveSaasSession(req);

      const saasUser = await upsertOAuthUser({
        email: profile.email,
        name: profile.name || profile.email.split("@")[0],
        avatarUrl: profile.picture || null,
        provider: "google",
        providerSubject: profile.sub,
        deviceHash: did.deviceHash,
        ipHash,
        isNewDevice: did.isNew,
      });

      if (saasUser.is_banned) {
        throw new OAuthAccountConflictError("Akun ini dinonaktifkan oleh Owner SaaS.", 403);
      }

      if (existingSession && existingSession.userId !== saasUser.id) {
        await recordAuditLog({
          userId: existingSession.userId,
          actorEmail: existingSession.email,
          action: "auth.conflict.active_session",
          ipHash,
          userAgent: req.headers["user-agent"],
          severity: "warn",
          metadata: { attemptedProvider: "google", attemptedEmail: saasUser.email },
        });
        sendOAuthPopupOrRedirectError(
          res,
          409,
          "google",
          `Anda saat ini masih masuk sebagai ${existingSession.email}. Silakan klik Keluar (Logout) terlebih dahulu sebelum beralih ke akun ${saasUser.email}.`
        );
        return;
      }

      // Preserve existing GitHub repo token if same user already connected GitHub in this browser
      const sessionToken = sealSaasSession({
        userId: saasUser.id,
        email: saasUser.email,
        name: saasUser.name,
        avatarUrl: saasUser.avatar_url,
        provider: "google",
        role: saasUser.role,
        githubAccessToken: existingSession?.githubAccessToken || null,
        githubLogin: existingSession?.githubLogin || saasUser.github_login,
        exp: Date.now() + 24 * 60 * 60 * 1000,
      });

      await recordAuditLog({
        userId: saasUser.id,
        actorEmail: saasUser.email,
        action: "auth.login.google",
        ipHash,
        userAgent: req.headers["user-agent"],
        severity: saasUser.role === "owner" ? "warn" : "info",
        metadata: { role: saasUser.role },
      });

      res.setHeader("Set-Cookie", [
        buildSessionCookie(req, SAAS_COOKIE_NAME, sessionToken),
        buildSessionCookie(req, DEVICE_COOKIE_NAME, did.deviceCookieToken, 31536000),
      ]);

      const postData = escapeJsonForInlineScript({
        type: "SAAS_OAUTH_SUCCESS",
        provider: "google",
        sessionToken,
        user: buildPublicUserView(saasUser, Boolean(existingSession?.githubAccessToken)),
      });

      res.status(200).setHeader("Content-Type", "text/html; charset=utf-8").send(`
        <!DOCTYPE html>
        <html lang="id">
          <body style="font-family:system-ui,-apple-system,sans-serif;padding:24px;color:#111216;">
            <script>
              (function() {
                var payload = ${postData};
                try {
                  if (typeof BroadcastChannel !== "undefined") {
                    var bc = new BroadcastChannel("fiitools_oauth");
                    bc.postMessage(payload);
                    bc.close();
                  }
                } catch (e) {}
                var handledOpener = false;
                try {
                  if (window.opener && !window.opener.closed) {
                    window.opener.postMessage(payload, window.location.origin);
                    handledOpener = true;
                    window.close();
                  }
                } catch (e) {}
                if (!handledOpener) {
                  if (window.name && window.name.indexOf("fiitools_") === 0) {
                    setTimeout(function() { window.close(); }, 150);
                  }
                  window.location.replace("/?auth_login=1");
                }
              })();
            </script>
            <p>Login Google berhasil. Mengalihkan ke workspace FiiTools...</p>
            <p><a href="/?auth_login=1">Lanjutkan ke Workspace</a></p>
          </body>
        </html>
      `);
    } catch (err) {
      const status = err instanceof OAuthAccountConflictError ? err.statusCode : 500;
      const msg = err instanceof Error ? err.message : "Gagal masuk menggunakan Google.";
      sendOAuthPopupOrRedirectError(res, status, "google", msg);
    }
  };

  app.get(["/api/auth/google/callback", "/api/auth/google/callback/"], handleGoogleCallback);

  // 5. Logout unified SaaS + GitHub sessions
  app.post("/api/auth/logout", async (req: Request, res: Response) => {
    const session = resolveSaasSession(req);
    if (session) {
      await recordAuditLog({
        userId: session.userId,
        actorEmail: session.email,
        action: "auth.logout",
        ipHash: hashIpForAudit(getClientIp(req)),
        userAgent: req.headers["user-agent"],
        severity: "info",
      });
    }
    res.setHeader("Set-Cookie", [
      buildSessionCookie(req, SAAS_COOKIE_NAME, "", 0),
      buildSessionCookie(req, "fiitools_gh_session", "", 0),
    ]);
    res.json({ ok: true });
  });
}
