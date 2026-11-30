import crypto from "node:crypto";
import type { Express, Request, Response } from "express";
import {
  OWNER_ADMIN_EMAIL,
  SAAS_COOKIE_NAME,
  escapeJsonForInlineScript,
  getClientIp,
  hashIpForAudit,
  resolveSaasSession,
  sealSaasSession,
  signOAuthState,
  verifyOAuthState,
} from "./security.ts";
import {
  authenticateEmailUser,
  getPlanById,
  getUserById,
  recordAuditLog,
  registerEmailUser,
  upsertOAuthUser,
} from "./saasStore.ts";

export function getAppBaseUrl(): string {
  const configured = (process.env.APP_URL || "").trim().replace(/\/+$/, "");
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured;
  }
  return "http://localhost:3000";
}

export function getGoogleOAuthConfig() {
  const clientId = (process.env.GOOGLE_OAUTH_CLIENT_ID || "").trim();
  const clientSecret = (process.env.GOOGLE_OAUTH_CLIENT_SECRET || "").trim();
  return {
    clientId,
    clientSecret,
    configured: Boolean(clientId && clientSecret),
    callbackUrl: `${getAppBaseUrl()}/api/auth/google/callback`,
  };
}

export function getGitHubOAuthConfig() {
  const clientId = (process.env.GITHUB_OAUTH_CLIENT_ID || "").trim();
  const clientSecret = (process.env.GITHUB_OAUTH_CLIENT_SECRET || "").trim();
  return {
    clientId,
    clientSecret,
    configured: Boolean(clientId && clientSecret),
    callbackUrl: `${getAppBaseUrl()}/api/auth/github/callback`,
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

export function registerAuthRoutes(app: Express) {
  // 1. OAuth Provider availability + exact callback URLs
  app.get("/api/auth/providers", (_req: Request, res: Response) => {
    const google = getGoogleOAuthConfig();
    const github = getGitHubOAuthConfig();
    res.json({
      google: { configured: google.configured, callbackUrl: google.callbackUrl },
      github: { configured: github.configured, callbackUrl: github.callbackUrl },
      emailAuthEnabled: true,
      authRequiredForProduction: google.configured || github.configured,
    });
  });

  // 2. Current authenticated SaaS profile
  app.get("/api/auth/me", async (req: Request, res: Response) => {
    const session = resolveSaasSession(req);
    if (!session) {
      res.json({ authenticated: false, user: null });
      return;
    }

    const dbUser = await getUserById(session.userId);
    if (!dbUser || dbUser.is_banned) {
      res.json({ authenticated: false, user: null });
      return;
    }

    res.json({
      authenticated: true,
      user: buildPublicUserView(dbUser, Boolean(session.githubAccessToken)),
    });
  });

  // 3. Google OAuth URL generator
  app.get("/api/auth/google/url", (_req: Request, res: Response) => {
    const google = getGoogleOAuthConfig();
    if (!google.configured) {
      res.json({
        configured: false,
        url: null,
        callbackUrl: google.callbackUrl,
      });
      return;
    }

    const state = signOAuthState(
      "google",
      crypto.randomBytes(16).toString("hex"),
      Date.now() + 5 * 60 * 1000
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
      const payload = escapeJsonForInlineScript({
        type: "SAAS_OAUTH_ERROR",
        provider: "google",
        error: `Login Google dibatalkan: ${oauthErr}`,
      });
      res.status(400).setHeader("Content-Type", "text/html; charset=utf-8").send(`
        <!DOCTYPE html><html><body><script>
          if (window.opener) { window.opener.postMessage(${payload}, "*"); window.close(); }
        </script><p>Login Google dibatalkan.</p></body></html>
      `);
      return;
    }

    if (!code || !state || !verifyOAuthState(state, "google")) {
      const payload = escapeJsonForInlineScript({
        type: "SAAS_OAUTH_ERROR",
        provider: "google",
        error: "Sesi otorisasi Google OAuth tidak valid atau telah kedaluwarsa.",
      });
      res.status(400).setHeader("Content-Type", "text/html; charset=utf-8").send(`
        <!DOCTYPE html><html><body><script>
          if (window.opener) { window.opener.postMessage(${payload}, "*"); window.close(); }
        </script><p>Sesi OAuth kedaluwarsa. Silakan ulangi login.</p></body></html>
      `);
      return;
    }

    const google = getGoogleOAuthConfig();
    if (!google.configured) {
      res.status(500).setHeader("Content-Type", "text/plain; charset=utf-8").send(
        "GOOGLE_OAUTH_CLIENT_ID atau GOOGLE_OAUTH_CLIENT_SECRET belum dikonfigurasi."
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
          tokenJson.error_description || tokenJson.error || "Gagal menukar kode OAuth Google."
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

      const saasUser = await upsertOAuthUser({
        email: profile.email,
        name: profile.name || profile.email.split("@")[0],
        avatarUrl: profile.picture || null,
        provider: "google",
        providerSubject: profile.sub,
      });

      if (saasUser.is_banned) {
        throw new Error("Akun ini dinonaktifkan oleh Owner SaaS.");
      }

      // Preserve existing GitHub repo token if user already connected GitHub in the same browser
      const existingSession = resolveSaasSession(req);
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
        ipHash: hashIpForAudit(getClientIp(req)),
        userAgent: req.headers["user-agent"],
        severity: saasUser.role === "owner" ? "warn" : "info",
        metadata: { role: saasUser.role },
      });

      res.setHeader(
        "Set-Cookie",
        `${SAAS_COOKIE_NAME}=${encodeURIComponent(sessionToken)}; Path=/; Max-Age=86400; HttpOnly; Secure; SameSite=None; Partitioned`
      );

      const postData = escapeJsonForInlineScript({
        type: "SAAS_OAUTH_SUCCESS",
        provider: "google",
        sessionToken,
        user: buildPublicUserView(saasUser, Boolean(existingSession?.githubAccessToken)),
      });

      res.status(200).setHeader("Content-Type", "text/html; charset=utf-8").send(`
        <!DOCTYPE html>
        <html>
          <body style="font-family:system-ui,sans-serif;padding:24px;color:#111216;">
            <script>
              if (window.opener) {
                window.opener.postMessage(${postData}, "*");
                window.close();
              } else {
                window.location.href = "/";
              }
            </script>
            <p>Login Google berhasil. Jendela ini akan tertutup otomatis.</p>
          </body>
        </html>
      `);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gagal masuk menggunakan Google.";
      const errData = escapeJsonForInlineScript({
        type: "SAAS_OAUTH_ERROR",
        provider: "google",
        error: msg,
      });
      res.status(500).setHeader("Content-Type", "text/html; charset=utf-8").send(`
        <!DOCTYPE html><html><body><script>
          if (window.opener) { window.opener.postMessage(${errData}, "*"); window.close(); }
        </script><p>${msg.replace(/[<>&]/g, "")}</p></body></html>
      `);
    }
  };

  app.get(["/api/auth/google/callback", "/api/auth/google/callback/"], handleGoogleCallback);

  // 5. Email & Password Account Registration (creates isolated tenant workspace)
  app.post("/api/auth/register", async (req: Request, res: Response) => {
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";

    if (name.length < 2 || name.length > 64) {
      res.status(400).json({ error: "Nama lengkap minimal 2 karakter (maks 64 karakter)." });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: "Format alamat email tidak valid." });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: "Kata sandi minimal 8 karakter." });
      return;
    }

    try {
      const saasUser = await registerEmailUser({ name, email, password });
      const sessionToken = sealSaasSession({
        userId: saasUser.id,
        email: saasUser.email,
        name: saasUser.name,
        avatarUrl: null,
        provider: "email",
        role: saasUser.role,
        exp: Date.now() + 24 * 60 * 60 * 1000,
      });

      await recordAuditLog({
        userId: saasUser.id,
        actorEmail: saasUser.email,
        action: "auth.register.email",
        ipHash: hashIpForAudit(getClientIp(req)),
        userAgent: req.headers["user-agent"],
        severity: "info",
      });

      res.setHeader(
        "Set-Cookie",
        `${SAAS_COOKIE_NAME}=${encodeURIComponent(sessionToken)}; Path=/; Max-Age=86400; HttpOnly; Secure; SameSite=None; Partitioned`
      );
      res.status(201).json({
        authenticated: true,
        sessionToken,
        user: buildPublicUserView(saasUser, false),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Gagal mendaftar akun.",
      });
    }
  });

  // 6. Email & Password Login
  app.post("/api/auth/login", async (req: Request, res: Response) => {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";

    if (!email || !password) {
      res.status(400).json({ error: "Masukkan email dan kata sandi." });
      return;
    }

    try {
      const saasUser = await authenticateEmailUser({ email, password });
      if (!saasUser) {
        await recordAuditLog({
          actorEmail: email,
          action: "auth.login_failed.email",
          ipHash: hashIpForAudit(getClientIp(req)),
          userAgent: req.headers["user-agent"],
          severity: "warn",
        });
        res.status(401).json({ error: "Email atau kata sandi salah." });
        return;
      }

      const existingSession = resolveSaasSession(req);
      const sessionToken = sealSaasSession({
        userId: saasUser.id,
        email: saasUser.email,
        name: saasUser.name,
        avatarUrl: saasUser.avatar_url,
        provider: "email",
        role: saasUser.role,
        githubAccessToken: existingSession?.githubAccessToken || null,
        githubLogin: existingSession?.githubLogin || saasUser.github_login,
        exp: Date.now() + 24 * 60 * 60 * 1000,
      });

      await recordAuditLog({
        userId: saasUser.id,
        actorEmail: saasUser.email,
        action: "auth.login.email",
        ipHash: hashIpForAudit(getClientIp(req)),
        userAgent: req.headers["user-agent"],
        severity: "info",
      });

      res.setHeader(
        "Set-Cookie",
        `${SAAS_COOKIE_NAME}=${encodeURIComponent(sessionToken)}; Path=/; Max-Age=86400; HttpOnly; Secure; SameSite=None; Partitioned`
      );
      res.json({
        authenticated: true,
        sessionToken,
        user: buildPublicUserView(saasUser, Boolean(existingSession?.githubAccessToken)),
      });
    } catch (err) {
      res.status(403).json({
        error: err instanceof Error ? err.message : "Gagal masuk ke akun.",
      });
    }
  });

  // Demo Login Route for Instant Testing & Owner Access (fiihostdev@gmail.com = Owner Admin)
  app.post("/api/auth/demo-login", async (req: Request, res: Response) => {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : OWNER_ADMIN_EMAIL;
    const name = email === OWNER_ADMIN_EMAIL ? "FiiHost Owner" : "Developer Penguji";
    const isOwner = email === OWNER_ADMIN_EMAIL;

    try {
      const saasUser = await upsertOAuthUser({
        email,
        name,
        avatarUrl: null,
        provider: "google",
        providerSubject: `demo-${email}`,
      });

      const sessionToken = sealSaasSession({
        userId: saasUser.id,
        email: saasUser.email,
        name: saasUser.name,
        avatarUrl: saasUser.avatar_url,
        provider: "google",
        role: saasUser.role,
        exp: Date.now() + 24 * 60 * 60 * 1000,
      });

      await recordAuditLog({
        userId: saasUser.id,
        actorEmail: saasUser.email,
        action: "auth.login.demo",
        ipHash: hashIpForAudit(getClientIp(req)),
        userAgent: req.headers["user-agent"],
        severity: isOwner ? "warn" : "info",
        metadata: { role: saasUser.role },
      });

      res.setHeader(
        "Set-Cookie",
        `${SAAS_COOKIE_NAME}=${encodeURIComponent(sessionToken)}; Path=/; Max-Age=86400; HttpOnly; Secure; SameSite=None; Partitioned`
      );
      res.json({
        authenticated: true,
        sessionToken,
        user: buildPublicUserView(saasUser, false),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Gagal demo login." });
    }
  });

  // 7. Logout unified SaaS + GitHub sessions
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
      `${SAAS_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`,
      `fiitools_gh_session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`,
    ]);
    res.json({ ok: true });
  });
}
