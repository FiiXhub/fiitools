import crypto from "node:crypto";
import type { Express, Request, Response } from "express";
import JSZip from "jszip";
import {
  DEVICE_COOKIE_NAME,
  SAAS_COOKIE_NAME,
  escapeJsonForInlineScript,
  getClientIp,
  hashIpForAudit,
  parseCookieMap,
  resolveOrMintDeviceId,
  resolveSaasSession,
  sealSaasSession,
  signOAuthState,
  unsealSaasSession,
  verifyOAuthStateDetails,
} from "./security.ts";
import {
  buildPublicUserView,
  buildSessionCookie,
  getGitHubOAuthConfig,
} from "./authRoutes.ts";
import {
  OAuthAccountConflictError,
  getPlanById,
  getUserById,
  recordAuditLog,
  upsertOAuthUser,
  type SaasUserRecord,
} from "./saasStore.ts";

export interface GitHubUserSummary {
  login: string;
  name: string | null;
  avatar_url: string;
  html_url: string;
}

const SAFE_OWNER_REGEX = /^[a-zA-Z0-9-]{1,39}$/;
const SAFE_REPO_REGEX = /^[a-zA-Z0-9._-]{1,100}$/;
const SAFE_BRANCH_REGEX = /^[a-zA-Z0-9._/-]{1,120}$/;

const ALLOWED_GITHUB_HOSTS = new Set([
  "api.github.com",
  "codeload.github.com",
  "github.com",
  "objects.githubusercontent.com",
]);

function validateRepoParams(owner: string, repo: string): boolean {
  return SAFE_OWNER_REGEX.test(owner) && SAFE_REPO_REGEX.test(repo) && repo !== "." && repo !== "..";
}

function validateBranchParam(branch: string): boolean {
  return Boolean(branch) && SAFE_BRANCH_REGEX.test(branch) && !branch.includes("..");
}

function resolveGitHubAccessToken(
  req: Request,
  expectedUserId?: string
): {
  accessToken: string | null;
  login: string | null;
} {
  const saas = resolveSaasSession(req);
  if (saas?.githubAccessToken && (!expectedUserId || saas.userId === expectedUserId)) {
    return {
      accessToken: saas.githubAccessToken,
      login: saas.githubLogin || null,
    };
  }
  const cookies = parseCookieMap(req.headers.cookie);
  const ghCookie = cookies.fiitools_gh_session;
  if (ghCookie) {
    const parsed = unsealSaasSession(ghCookie);
    if (
      parsed?.githubAccessToken &&
      (!expectedUserId || parsed.userId === expectedUserId) &&
      (!saas || parsed.userId === saas.userId)
    ) {
      return {
        accessToken: parsed.githubAccessToken,
        login: parsed.githubLogin || null,
      };
    }
  }
  return { accessToken: null, login: null };
}

async function requireActiveGitHubProxyUser(
  req: Request,
  res: Response
): Promise<{ user: SaasUserRecord; accessToken: string | null; login: string | null } | null> {
  const saas = resolveSaasSession(req);
  if (!saas) {
    res.status(401).json({ error: "Silakan login ke FiiTools terlebih dahulu untuk mengakses repository GitHub." });
    return null;
  }
  const dbUser = await getUserById(saas.userId);
  if (!dbUser || dbUser.is_banned) {
    res.status(403).json({ error: "Akun Anda tidak aktif atau dinonaktifkan oleh Owner." });
    return null;
  }
  const gh = resolveGitHubAccessToken(req, dbUser.id);
  return { user: dbUser, accessToken: gh.accessToken, login: gh.login };
}

async function verifyRepoPlanAccess(
  owner: string,
  repo: string,
  user: SaasUserRecord,
  accessToken: string | null
): Promise<{ ok: boolean; status?: number; error?: string }> {
  const plan = getPlanById(user.plan_id);
  const allowPrivate = plan.allow_private_github || user.role === "owner";
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "FiiTools-APK-Builder",
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  const metaRes = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
    { headers }
  );
  if (!metaRes.ok) {
    if (metaRes.status === 404) {
      return {
        ok: false,
        status: 404,
        error: "Repository tidak ditemukan. Jika private, pastikan akun GitHub Anda terhubung.",
      };
    }
    return {
      ok: false,
      status: metaRes.status,
      error: `Gagal memeriksa metadata repository GitHub (${metaRes.status}).`,
    };
  }
  const meta = (await metaRes.json()) as { private?: boolean };
  if (meta.private && !allowPrivate) {
    return {
      ok: false,
      status: 403,
      error: `Repository "${owner}/${repo}" bersifat Private. Paket ${plan.name} hanya mendukung repository publik — upgrade ke paket Pro atau Studio Enterprise untuk mengompilasi repo Private.`,
    };
  }
  return { ok: true };
}

async function fetchGitHubArchiveSafe(
  archiveUrl: string,
  accessToken: string | null
): Promise<globalThis.Response> {
  let currentUrl = archiveUrl;
  for (let hop = 0; hop < 4; hop += 1) {
    const parsed = new URL(currentUrl);
    if (parsed.protocol !== "https:" || !ALLOWED_GITHUB_HOSTS.has(parsed.hostname.toLowerCase())) {
      throw new Error("Host unduhan arsip tidak berada dalam allowlist GitHub.");
    }

    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "User-Agent": "FiiTools-APK-Builder",
    };
    if (accessToken && parsed.hostname.toLowerCase() === "api.github.com") {
      headers.Authorization = `Bearer ${accessToken}`;
    }

    const resp = await fetch(currentUrl, {
      method: "GET",
      headers,
      redirect: "manual",
    });

    if (resp.status >= 300 && resp.status < 400) {
      const loc = resp.headers.get("location");
      if (!loc) {
        throw new Error("Redirect lokasi arsip GitHub tidak valid.");
      }
      currentUrl = new URL(loc, currentUrl).toString();
      continue;
    }

    return resp;
  }
  throw new Error("Terlalu banyak pengalihan saat mengunduh arsip GitHub.");
}

function sendGitHubErrorResponse(res: Response, statusCode: number, message: string) {
  const payload = escapeJsonForInlineScript({
    type: "GITHUB_OAUTH_ERROR",
    provider: "github",
    error: message,
  });
  const redirectTarget = escapeJsonForInlineScript(`/?auth_error=${encodeURIComponent(message)}`);
  const safeText = message.replace(/[<>&]/g, "");
  res.status(statusCode).setHeader("Content-Type", "text/html; charset=utf-8").send(`
    <!DOCTYPE html>
    <html lang="id">
      <head><meta charset="utf-8"><title>Autentikasi GitHub Gagal</title></head>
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

export function registerGitHubRoutes(app: Express) {
  // 1a. Direct GitHub OAuth initiation (302 redirect — immune to popup blockers)
  app.get("/api/auth/github", (req: Request, res: Response) => {
    const github = getGitHubOAuthConfig(req);
    if (!github.configured) {
      sendGitHubErrorResponse(
        res,
        500,
        `Login GitHub belum aktif di server. Pastikan GITHUB_OAUTH_CLIENT_ID & GITHUB_OAUTH_CLIENT_SECRET terpasang dengan Callback URL: ${github.callbackUrl}`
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

    const intent = req.query.intent === "connect_github" ? "connect_github" : "login";
    const state = signOAuthState(
      "github",
      crypto.randomBytes(16).toString("hex"),
      Date.now() + 10 * 60 * 1000,
      intent
    );

    const params = new URLSearchParams({
      client_id: github.clientId,
      redirect_uri: github.callbackUrl,
      scope: "repo read:user user:email",
      state,
    });

    res.redirect(302, `https://github.com/login/oauth/authorize?${params.toString()}`);
  });

  // 1b. Provide OAuth authorization URL & callback details (JSON API)
  app.get("/api/auth/github/url", (req: Request, res: Response) => {
    const github = getGitHubOAuthConfig(req);
    if (!github.configured) {
      res.json({
        configured: false,
        url: null,
        callbackUrl: github.callbackUrl,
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

    const intent = req.query.intent === "connect_github" ? "connect_github" : "login";
    const state = signOAuthState(
      "github",
      crypto.randomBytes(16).toString("hex"),
      Date.now() + 10 * 60 * 1000,
      intent
    );

    const params = new URLSearchParams({
      client_id: github.clientId,
      redirect_uri: github.callbackUrl,
      scope: "repo read:user user:email",
      state,
    });

    res.json({
      configured: true,
      url: `https://github.com/login/oauth/authorize?${params.toString()}`,
      callbackUrl: github.callbackUrl,
    });
  });

  // 2. OAuth popup / redirect callback handler (issues unified SaaS + GitHub session)
  const handleOAuthCallback = async (req: Request, res: Response) => {
    const code = typeof req.query.code === "string" ? req.query.code.trim() : "";
    const state = typeof req.query.state === "string" ? req.query.state.trim() : "";
    const oauthErr = typeof req.query.error === "string" ? req.query.error.trim() : "";

    if (oauthErr) {
      sendGitHubErrorResponse(res, 400, `Otorisasi GitHub dibatalkan: ${oauthErr}`);
      return;
    }

    const stateCheck = state
      ? verifyOAuthStateDetails(state, "github")
      : { valid: false, intent: "login" as const };
    if (!code || !state || !stateCheck.valid) {
      sendGitHubErrorResponse(
        res,
        400,
        "Sesi otorisasi OAuth GitHub tidak valid atau telah kedaluwarsa. Silakan coba lagi."
      );
      return;
    }

    const github = getGitHubOAuthConfig(req);
    if (!github.configured) {
      sendGitHubErrorResponse(
        res,
        500,
        "GITHUB_OAUTH_CLIENT_ID atau GITHUB_OAUTH_CLIENT_SECRET belum disetel di server."
      );
      return;
    }

    try {
      const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          client_id: github.clientId,
          client_secret: github.clientSecret,
          code,
          redirect_uri: github.callbackUrl,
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
            `Gagal menukar kode OAuth GitHub (callback: ${github.callbackUrl}).`
        );
      }

      const userRes = await fetch("https://api.github.com/user", {
        headers: {
          Authorization: `Bearer ${tokenJson.access_token}`,
          Accept: "application/vnd.github+json",
          "User-Agent": "FiiTools-APK-Builder",
        },
      });
      const userData = (await userRes.json()) as {
        id?: number;
        login?: string;
        name?: string | null;
        avatar_url?: string;
        html_url?: string;
        email?: string | null;
      };

      if (!userRes.ok || !userData.login || !userData.id) {
        throw new Error("Gagal membaca profil akun GitHub.");
      }

      // Fetch verified primary email cleanly from GitHub emails endpoint
      let verifiedEmail: string | null = null;
      try {
        const emailsRes = await fetch("https://api.github.com/user/emails", {
          headers: {
            Authorization: `Bearer ${tokenJson.access_token}`,
            Accept: "application/vnd.github+json",
            "User-Agent": "FiiTools-APK-Builder",
          },
        });
        if (emailsRes.ok) {
          const emailList = (await emailsRes.json()) as Array<{
            email: string;
            primary: boolean;
            verified: boolean;
          }>;
          const primary = emailList.find((e) => e.primary && e.verified);
          const anyVerified = emailList.find((e) => e.verified);
          verifiedEmail = primary?.email || anyVerified?.email || null;
        }
      } catch {
        // Fallback handled below
      }

      const resolvedEmail =
        verifiedEmail ||
        `${userData.login.toLowerCase()}@users.noreply.github.com`;

      const did = resolveOrMintDeviceId(req);
      const ipHash = hashIpForAudit(getClientIp(req));
      const existingSession = resolveSaasSession(req);

      let saasUser = null;
      if (stateCheck.intent === "connect_github" && existingSession) {
        const activeUser = await getUserById(existingSession.userId);
        if (!activeUser || activeUser.is_banned) {
          throw new OAuthAccountConflictError("Sesi akun aktif tidak valid atau dinonaktifkan.", 403);
        }
        saasUser = activeUser;
      } else {
        saasUser = await upsertOAuthUser({
          email: resolvedEmail,
          name: userData.name || userData.login,
          avatarUrl: userData.avatar_url || null,
          provider: "github",
          providerSubject: String(userData.id),
          githubLogin: userData.login,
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
            metadata: { attemptedProvider: "github", attemptedGithubLogin: userData.login },
          });
          sendGitHubErrorResponse(
            res,
            409,
            `Anda saat ini masih masuk sebagai ${existingSession.email}. Silakan klik Keluar (Logout) terlebih dahulu sebelum masuk menggunakan akun GitHub (@${userData.login}).`
          );
          return;
        }
      }

      const githubSummary: GitHubUserSummary = {
        login: userData.login,
        name: userData.name || null,
        avatar_url: userData.avatar_url || "",
        html_url: userData.html_url || `https://github.com/${userData.login}`,
      };

      const sealedToken = sealSaasSession({
        userId: saasUser.id,
        email: saasUser.email,
        name: saasUser.name,
        avatarUrl: saasUser.avatar_url,
        provider: stateCheck.intent === "connect_github" ? saasUser.primary_provider : "github",
        role: saasUser.role,
        githubAccessToken: tokenJson.access_token,
        githubLogin: userData.login,
        exp: Date.now() + 24 * 60 * 60 * 1000,
      });

      await recordAuditLog({
        userId: saasUser.id,
        actorEmail: saasUser.email,
        action:
          stateCheck.intent === "connect_github"
            ? "github.connect"
            : "auth.login.github",
        ipHash,
        userAgent: req.headers["user-agent"],
        severity: saasUser.role === "owner" ? "warn" : "info",
        metadata: { githubLogin: userData.login, role: saasUser.role },
      });

      res.setHeader("Set-Cookie", [
        buildSessionCookie(req, SAAS_COOKIE_NAME, sealedToken),
        buildSessionCookie(req, "fiitools_gh_session", sealedToken),
        buildSessionCookie(req, DEVICE_COOKIE_NAME, did.deviceCookieToken, 31536000),
      ]);

      const postData = escapeJsonForInlineScript({
        type: "GITHUB_OAUTH_SUCCESS",
        provider: "github",
        intent: stateCheck.intent,
        sessionToken: sealedToken,
        user: githubSummary,
        saasUser: buildPublicUserView(saasUser, true),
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
            <p>Akun GitHub berhasil terhubung. Mengalihkan ke workspace FiiTools...</p>
            <p><a href="/?auth_login=1">Lanjutkan ke Workspace</a></p>
          </body>
        </html>
      `);
    } catch (err) {
      const status = err instanceof OAuthAccountConflictError ? err.statusCode : 500;
      const msg = err instanceof Error ? err.message : "Gagal menghubungkan akun GitHub.";
      sendGitHubErrorResponse(res, status, msg);
    }
  };

  app.get(["/api/auth/github/callback", "/api/auth/github/callback/"], handleOAuthCallback);

  // 3. Check active GitHub OAuth connection
  app.get("/api/github/session", async (req: Request, res: Response) => {
    const saas = resolveSaasSession(req);
    if (!saas) {
      res.json({ connected: false, user: null });
      return;
    }
    const dbUser = await getUserById(saas.userId);
    if (!dbUser || dbUser.is_banned) {
      res.json({ connected: false, user: null });
      return;
    }
    const gh = resolveGitHubAccessToken(req, dbUser.id);
    if (!gh.accessToken) {
      res.json({ connected: false, user: null });
      return;
    }
    res.json({
      connected: true,
      user: {
        login: gh.login || saas.githubLogin || dbUser.github_login || "github-user",
        name: dbUser.name || saas.name || null,
        avatar_url: dbUser.avatar_url || saas.avatarUrl || "",
        html_url: `https://github.com/${gh.login || dbUser.github_login || ""}`,
      },
    });
  });

  // 4. Disconnect GitHub OAuth session cookie
  app.post("/api/github/logout", (req: Request, res: Response) => {
    res.setHeader("Set-Cookie", buildSessionCookie(req, "fiitools_gh_session", "", 0));
    res.json({ ok: true });
  });

  // 5. List connected user's repositories
  app.get("/api/github/repos", async (req: Request, res: Response) => {
    const ctx = await requireActiveGitHubProxyUser(req, res);
    if (!ctx) return;
    const { accessToken } = ctx;
    if (!accessToken) {
      res.status(401).json({ error: "Akun GitHub belum terhubung." });
      return;
    }

    try {
      const ghRes = await fetch(
        "https://api.github.com/user/repos?sort=updated&per_page=100&affiliation=owner,collaborator,organization_member",
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: "application/vnd.github+json",
            "User-Agent": "FiiTools-APK-Builder",
          },
        }
      );

      if (!ghRes.ok) {
        const errText = await ghRes.text();
        res.status(ghRes.status).json({
          error: `Gagal memuat daftar repository (${ghRes.status}): ${errText.slice(0, 200)}`,
        });
        return;
      }

      const rawList = (await ghRes.json()) as Array<{
        id: number;
        name: string;
        full_name: string;
        private: boolean;
        default_branch: string;
        description: string | null;
        language: string | null;
        updated_at: string;
        html_url: string;
        size: number;
        owner: { login: string };
      }>;

      const repos = rawList.map((r) => ({
        id: r.id,
        name: r.name,
        full_name: r.full_name,
        owner: r.owner.login,
        private: r.private,
        default_branch: r.default_branch || "main",
        description: r.description,
        language: r.language,
        updated_at: r.updated_at,
        html_url: r.html_url,
        size: r.size,
      }));

      res.json({ repos });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Gagal menghubungi GitHub API.",
      });
    }
  });

  // 6. List branches of a repository
  app.get("/api/github/branches", async (req: Request, res: Response) => {
    const ctx = await requireActiveGitHubProxyUser(req, res);
    if (!ctx) return;

    const owner = typeof req.query.owner === "string" ? req.query.owner.trim() : "";
    const repo = typeof req.query.repo === "string" ? req.query.repo.trim() : "";

    if (!validateRepoParams(owner, repo)) {
      res.status(400).json({ error: "Parameter owner atau repo tidak valid." });
      return;
    }

    const { accessToken, user } = ctx;
    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "User-Agent": "FiiTools-APK-Builder",
    };
    if (accessToken) {
      headers.Authorization = `Bearer ${accessToken}`;
    }

    try {
      const accessCheck = await verifyRepoPlanAccess(owner, repo, user, accessToken);
      if (!accessCheck.ok) {
        res.status(accessCheck.status || 403).json({ error: accessCheck.error });
        return;
      }

      const ghRes = await fetch(
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches?per_page=100`,
        { headers }
      );
      if (!ghRes.ok) {
        res.status(ghRes.status).json({
          error: `Gagal mengambil daftar branch (${ghRes.status}).`,
        });
        return;
      }
      const list = (await ghRes.json()) as Array<{ name: string }>;
      res.json({ branches: list.map((b) => b.name) });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Gagal mengambil daftar branch GitHub.",
      });
    }
  });

  // 7. Browse folders inside a repository branch (for monorepo / subfolder APK target selection)
  app.get("/api/github/folders", async (req: Request, res: Response) => {
    const ctx = await requireActiveGitHubProxyUser(req, res);
    if (!ctx) return;

    const owner = typeof req.query.owner === "string" ? req.query.owner.trim() : "";
    const repo = typeof req.query.repo === "string" ? req.query.repo.trim() : "";
    const branch = typeof req.query.branch === "string" ? req.query.branch.trim() : "main";

    if (!validateRepoParams(owner, repo) || !validateBranchParam(branch)) {
      res.status(400).json({ error: "Parameter owner, repo, atau branch tidak valid." });
      return;
    }

    const { accessToken, user } = ctx;
    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "User-Agent": "FiiTools-APK-Builder",
    };
    if (accessToken) {
      headers.Authorization = `Bearer ${accessToken}`;
    }

    try {
      const accessCheck = await verifyRepoPlanAccess(owner, repo, user, accessToken);
      if (!accessCheck.ok) {
        res.status(accessCheck.status || 403).json({ error: accessCheck.error });
        return;
      }
      const treeUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`;
      const ghRes = await fetch(treeUrl, { headers });
      if (!ghRes.ok) {
        res.status(ghRes.status).json({
          error: `Gagal membaca struktur folder branch (${ghRes.status}).`,
        });
        return;
      }

      const data = (await ghRes.json()) as {
        tree?: Array<{ path: string; type: "blob" | "tree" }>;
      };
      const items = Array.isArray(data.tree) ? data.tree : [];

      const folderMeta = new Map<
        string,
        {
          path: string;
          hasIndexHtml: boolean;
          hasPackageJson: boolean;
          hasGradle: boolean;
          hasManifest: boolean;
        }
      >();
      const ensureMeta = (dir: string) => {
        const existing = folderMeta.get(dir);
        if (existing) return existing;
        const created = {
          path: dir,
          hasIndexHtml: false,
          hasPackageJson: false,
          hasGradle: false,
          hasManifest: false,
        };
        folderMeta.set(dir, created);
        return created;
      };
      ensureMeta("");

      for (const item of items) {
        if (!item.path || item.path.includes("node_modules/") || item.path.startsWith(".git/")) {
          continue;
        }
        if (item.type === "tree") {
          const depth = item.path.split("/").length;
          if (depth <= 3) {
            ensureMeta(item.path);
          }
        } else if (item.type === "blob") {
          const slashIdx = item.path.lastIndexOf("/");
          const dir = slashIdx === -1 ? "" : item.path.slice(0, slashIdx);
          const base = slashIdx === -1 ? item.path : item.path.slice(slashIdx + 1);
          const lowerBase = base.toLowerCase();

          if (lowerBase === "index.html" || lowerBase === "package.json") {
            const meta = ensureMeta(dir);
            if (lowerBase === "index.html") meta.hasIndexHtml = true;
            if (lowerBase === "package.json") meta.hasPackageJson = true;
          } else if (
            lowerBase === "gradlew" ||
            lowerBase === "build.gradle" ||
            lowerBase === "build.gradle.kts" ||
            lowerBase === "settings.gradle" ||
            lowerBase === "settings.gradle.kts"
          ) {
            const meta = ensureMeta(dir);
            meta.hasGradle = true;
            if (dir.endsWith("/app")) {
              ensureMeta(dir.slice(0, -4)).hasGradle = true;
            }
          } else if (lowerBase === "androidmanifest.xml") {
            const rootOrParent = item.path.includes("/app/src/")
              ? item.path.split("/app/src/")[0]
              : item.path.includes("/src/")
              ? item.path.split("/src/")[0]
              : dir;
            ensureMeta(rootOrParent).hasManifest = true;
          }
        }
      }

      const folders = Array.from(folderMeta.values())
        .sort((a, b) => {
          const scoreA =
            (a.hasGradle ? 4 : 0) +
            (a.hasManifest ? 3 : 0) +
            (a.hasIndexHtml ? 2 : 0) +
            (a.hasPackageJson ? 1 : 0);
          const scoreB =
            (b.hasGradle ? 4 : 0) +
            (b.hasManifest ? 3 : 0) +
            (b.hasIndexHtml ? 2 : 0) +
            (b.hasPackageJson ? 1 : 0);
          if (a.path === "") return -1;
          if (b.path === "") return 1;
          if (scoreB !== scoreA) return scoreB - scoreA;
          return a.path.localeCompare(b.path);
        })
        .slice(0, 60);

      res.json({ folders });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Gagal membaca folder repository GitHub.",
      });
    }
  });

  // 8. Download repository zipball cleanly via server proxy & strip bloat directories (node_modules, .git, caches) and stray binaries
  app.post("/api/github/fetch-zip", async (req: Request, res: Response) => {
    const ctx = await requireActiveGitHubProxyUser(req, res);
    if (!ctx) return;

    const owner = typeof req.body?.owner === "string" ? req.body.owner.trim() : "";
    const repo = typeof req.body?.repo === "string" ? req.body.repo.trim() : "";
    const branch = typeof req.body?.branch === "string" ? req.body.branch.trim() : "main";
    const rawSubfolder = typeof req.body?.subfolder === "string" ? req.body.subfolder : "";
    const cleanSubfolder = rawSubfolder
      .trim()
      .replace(/\\/g, "/")
      .replace(/^\/+|\/+$/g, "");

    if (!validateRepoParams(owner, repo)) {
      res.status(400).json({ error: "Nama owner atau repository GitHub tidak valid." });
      return;
    }
    if (!validateBranchParam(branch)) {
      res.status(400).json({ error: "Nama branch GitHub tidak valid." });
      return;
    }
    if (cleanSubfolder.includes("..")) {
      res.status(400).json({ error: "Path subfolder tidak valid." });
      return;
    }

    const { accessToken, user } = ctx;
    const zipballUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/zipball/${encodeURIComponent(branch)}`;

    try {
      const accessCheck = await verifyRepoPlanAccess(owner, repo, user, accessToken);
      if (!accessCheck.ok) {
        res.status(accessCheck.status || 403).json({ error: accessCheck.error });
        return;
      }

      const archiveRes = await fetchGitHubArchiveSafe(zipballUrl, accessToken);
      if (!archiveRes.ok) {
        const msg =
          archiveRes.status === 404
            ? "Repository atau branch tidak ditemukan. Jika private, pastikan akun GitHub Anda terhubung."
            : `Gagal mengunduh arsip repository (${archiveRes.status}).`;
        res.status(archiveRes.status).json({ error: msg });
        return;
      }

      const arrayBuf = await archiveRes.arrayBuffer();
      const rawBuffer = Buffer.from(arrayBuf);
      if (rawBuffer.length > 220 * 1024 * 1024) {
        res.status(413).json({
          error: "Ukuran repository melebihi batas maksimal 220 MB.",
        });
        return;
      }

      let finalBuffer = rawBuffer;
      let prunedCount = 0;

      try {
        const loaded = await JSZip.loadAsync(rawBuffer);
        const allFiles = Object.values(loaded.files).filter((f) => !f.dir);
        const firstSegs = new Set<string>();
        let allHaveRoot = allFiles.length > 0;
        for (const f of allFiles) {
          const norm = f.name.replace(/\\/g, "/");
          const idx = norm.indexOf("/");
          if (idx <= 0) {
            allHaveRoot = false;
            break;
          }
          firstSegs.add(norm.slice(0, idx));
        }
        const rootStrip = allHaveRoot && firstSegs.size === 1 ? `${Array.from(firstSegs)[0]}/` : "";
        const subPrefix = cleanSubfolder ? `${cleanSubfolder}/` : "";

        const BLOAT_DIRS = new Set([
          "node_modules",
          ".git",
          ".gradle",
          ".cxx",
          ".next",
          ".nuxt",
          ".svelte-kit",
          ".cache",
          "coverage",
          "__macosx",
        ]);
        const JUNK_FILES = new Set([".ds_store", "thumbs.db", "desktop.ini"]);
        const BINARY_EXCLUDE_RE = /\.(apk|aab|exe|msi|dmg|ipa)$/i;

        const outZip = new JSZip();
        let keptCount = 0;

        for (const entry of allFiles) {
          const norm = entry.name.replace(/\\/g, "/");
          if (norm.startsWith("/") || norm.includes("..")) continue;

          let rel = rootStrip && norm.startsWith(rootStrip) ? norm.slice(rootStrip.length) : norm;
          if (subPrefix) {
            if (!rel.startsWith(subPrefix)) continue;
            rel = rel.slice(subPrefix.length);
          }
          if (!rel) continue;

          const parts = rel.split("/").filter(Boolean);
          const hasBloatDir = parts.some((seg) => BLOAT_DIRS.has(seg.toLowerCase()));
          const lastSeg = parts[parts.length - 1]?.toLowerCase() || "";
          if (hasBloatDir || JUNK_FILES.has(lastSeg) || BINARY_EXCLUDE_RE.test(lastSeg)) {
            prunedCount += 1;
            continue;
          }

          const content = await entry.async("nodebuffer");
          outZip.file(rel, content);
          keptCount += 1;
        }

        if (keptCount > 0) {
          const generated = await outZip.generateAsync({
            type: "nodebuffer",
            compression: "DEFLATE",
            compressionOptions: { level: 6 },
          });
          finalBuffer = Buffer.from(generated);
        }
      } catch {
        // Fallback to raw zipball buffer if repack encounters an unsupported archive quirk
        finalBuffer = rawBuffer;
      }

      const safeFileBranch = branch.replace(/[^a-zA-Z0-9._-]/g, "-");
      res
        .status(200)
        .setHeader("Content-Type", "application/zip")
        .setHeader("X-FiiTools-Pruned-Files", String(prunedCount))
        .setHeader("Content-Disposition", `attachment; filename="${repo}-${safeFileBranch}.zip"`)
        .send(finalBuffer);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Gagal mengunduh repository dari GitHub.",
      });
    }
  });
}
