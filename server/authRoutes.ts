import crypto from "node:crypto";
import type { Express, Request, Response } from "express";
import nodemailer from "nodemailer";
import {
  DEVICE_COOKIE_NAME,
  EMAIL_OTP_VERIFIED_COOKIE_NAME,
  GMAIL_VERIFY_COOKIE_NAME,
  OTP_CHALLENGE_COOKIE_NAME,
  OTP_EXPIRY_MS,
  OTP_EXPIRY_SECONDS,
  OTP_RESET_COOKIE_NAME,
  OWNER_ADMIN_EMAIL,
  SAAS_COOKIE_NAME,
  computeOtpHmac,
  escapeJsonForInlineScript,
  getClientIp,
  hashIpForAudit,
  parseCookieMap,
  resolveOrMintDeviceId,
  resolveSaasSession,
  sanitizeGoogleAvatarUrl,
  sealEmailOtpVerifiedToken,
  sealGmailVerificationToken,
  sealOtpChallenge,
  sealSaasSession,
  signOAuthState,
  unsealEmailOtpVerifiedToken,
  unsealGmailVerificationToken,
  unsealOtpChallenge,
  validateStrongPassword,
  verifyOAuthStateDetails,
  verifyOtpHmacTimingSafe,
} from "./security.ts";
import {
  OTP_MAX_PER_WINDOW,
  OAuthAccountConflictError,
  authenticateEmailUserDetailed,
  checkOtpSendQuota,
  clearLoginFailures,
  findUserByEmail,
  getLoginLockoutStatus,
  getPlanById,
  getProviderConflictMessage,
  getUserById,
  isDeviceOrIpBlockedForNewStarter,
  recordAuditLog,
  recordLoginFailure,
  recordOtpSendAttempt,
  registerEmailUser,
  updateUserPasswordByEmail,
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

function getEmailOtpMailerConfig() {
  const gmailUser = cleanEnvCredential(process.env.GMAIL_SMTP_USER);
  const gmailAppPassword = cleanEnvCredential(process.env.GMAIL_SMTP_APP_PASSWORD).replace(
    /\s+/g,
    ""
  );
  const configured = Boolean(gmailUser && gmailAppPassword);
  const provider: "gmail_smtp" | null = configured ? "gmail_smtp" : null;

  return {
    configured,
    provider,
    gmailUser,
    gmailAppPassword,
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

function isGmailDomain(email: string): boolean {
  const domain = email.trim().toLowerCase().split("@")[1] || "";
  return domain === "gmail.com" || domain === "googlemail.com";
}

function buildOtpEmailContent(input: {
  name: string;
  toEmail: string;
  otpCode: string;
  purpose: "register" | "reset_password";
  appBaseUrl: string;
}) {
  const safeName = input.name.replace(/[<>&"]/g, "") || "Developer";
  const safeEmail = input.toEmail.replace(/[<>&"]/g, "");
  const safeAppUrl = /^https?:\/\//i.test(input.appBaseUrl)
    ? input.appBaseUrl
    : "https://fiitools.web.id";
  const isReset = input.purpose === "reset_password";
  const subject = isReset
    ? `${input.otpCode} — Kode OTP Reset Kata Sandi FiiTools`
    : `${input.otpCode} — Kode Verifikasi Pendaftaran FiiTools`;
  const kicker = isReset ? "PEMULIHAN KATA SANDI" : "VERIFIKASI AKUN BARU";
  const heading = isReset
    ? "Verifikasi Reset Kata Sandi"
    : "Konfirmasi Pendaftaran Akun";
  const lead = isReset
    ? "Kami menerima permintaan untuk mengatur ulang kata sandi akun FiiTools Anda. Gunakan kode verifikasi berikut untuk melanjutkan proses pemulihan akun:"
    : "Terima kasih telah mendaftar di FiiTools SaaS. Gunakan kode verifikasi berikut untuk mengonfirmasi alamat email Anda:";

  const text = [
    `FiiTools SaaS — ${heading}`,
    ``,
    `Halo ${safeName},`,
    lead,
    ``,
    `Kode OTP Anda: ${input.otpCode}`,
    `Masa berlaku: 5 menit`,
    `Akun tujuan: ${safeEmail}`,
    ``,
    `Jangan bagikan kode ini kepada siapa pun. Abaikan email ini jika Anda tidak merasa melakukan permintaan ini.`,
    `${safeAppUrl}`,
  ].join("\n");

  const html = `
<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${subject}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f5f7;font-family:'Plus Jakarta Sans','DM Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#111216;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f4f5f7;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:520px;background-color:#ffffff;border:1px solid #e2e4ea;border-radius:20px;overflow:hidden;box-shadow:0 10px 30px rgba(17,18,22,0.06);">
          <!-- Luxury Top Crimson Accent & Obsidian Brand Bar -->
          <tr>
            <td style="height:4px;background-color:#b91c1c;font-size:0;line-height:0;">&nbsp;</td>
          </tr>
          <tr>
            <td style="background-color:#111216;padding:20px 28px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td align="left" valign="middle">
                    <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                      <tr>
                        <td style="width:34px;height:34px;background-color:#b91c1c;border-radius:10px;text-align:center;vertical-align:middle;font-family:'Plus Jakarta Sans',sans-serif;font-size:17px;font-weight:800;color:#ffffff;">
                          F
                        </td>
                        <td style="padding-left:12px;vertical-align:middle;">
                          <div style="font-size:15px;font-weight:700;color:#ffffff;letter-spacing:-0.01em;line-height:1.2;">
                            FiiTools SaaS
                          </div>
                          <div style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;color:#cbd0dc;line-height:1.3;">
                            fiitools.web.id
                          </div>
                        </td>
                      </tr>
                    </table>
                  </td>
                  <td align="right" valign="middle">
                    <span style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10px;font-weight:700;letter-spacing:0.08em;color:#fca5a5;">
                      ${kicker}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Main Content -->
          <tr>
            <td style="padding:28px 28px 24px 28px;">
              <h1 style="margin:0 0 10px 0;font-size:20px;font-weight:700;color:#111216;letter-spacing:-0.02em;line-height:1.3;">
                ${heading}
              </h1>
              <p style="margin:0 0 22px 0;font-size:13px;line-height:1.65;color:#5a606e;">
                Halo <strong style="color:#111216;">${safeName}</strong>, ${lead}
              </p>

              <!-- Bento OTP Box (1-Tap Auto-Select for Fast Copy) -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f8f9fb;border:1px solid #e2e4ea;border-radius:16px;">
                <tr>
                  <td align="center" style="padding:22px 20px 18px 20px;">
                    <div style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10px;font-weight:700;letter-spacing:0.12em;color:#5a606e;text-transform:uppercase;margin-bottom:12px;">
                      Kode Verifikasi 6 Digit
                    </div>
                    <div style="display:inline-block;background-color:#ffffff;border:1px solid #cbd0dc;border-radius:12px;padding:12px 26px;">
                      <code style="font-family:'JetBrains Mono',ui-monospace,SFMono-Regular,Menlo,monospace;font-size:32px;font-weight:800;letter-spacing:10px;color:#111216;user-select:all;-webkit-user-select:all;-moz-user-select:all;cursor:pointer;">${input.otpCode}</code>
                    </div>
                    <div style="margin-top:14px;">
                      <span style="display:inline-block;background-color:#fef2f2;border:1px solid #fecaca;border-radius:8px;padding:6px 12px;font-size:11px;font-weight:600;color:#b91c1c;">
                        Ketuk / klik 2x angka di atas untuk menyalin cepat
                      </span>
                    </div>
                  </td>
                </tr>
              </table>

              <!-- Session & Expiry Info Grid -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-top:18px;border-top:1px solid #e2e4ea;border-bottom:1px solid #e2e4ea;">
                <tr>
                  <td style="padding:11px 0;font-size:12px;color:#5a606e;border-bottom:1px solid #f1f2f5;">
                    Masa Berlaku Kode
                  </td>
                  <td align="right" style="padding:11px 0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;font-weight:700;color:#b91c1c;border-bottom:1px solid #f1f2f5;">
                    5 Menit
                  </td>
                </tr>
                <tr>
                  <td style="padding:11px 0;font-size:12px;color:#5a606e;">
                    Email Tujuan
                  </td>
                  <td align="right" style="padding:11px 0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;font-weight:600;color:#111216;">
                    ${safeEmail}
                  </td>
                </tr>
              </table>

              <!-- Primary Workspace Action -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-top:22px;">
                <tr>
                  <td align="center">
                    <a href="${safeAppUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background-color:#b91c1c;color:#ffffff;text-decoration:none;font-size:13px;font-weight:600;padding:12px 24px;border-radius:12px;">
                      Kembali ke Workspace FiiTools
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Footer Notice -->
          <tr>
            <td style="background-color:#f8f9fb;border-top:1px solid #e2e4ea;padding:16px 28px;">
              <p style="margin:0;font-size:11px;line-height:1.55;color:#5a606e;">
                Demi keamanan akun Anda, jangan pernah membagikan kode OTP ini kepada siapa pun. Apabila Anda tidak mengajukan permintaan ini, silakan abaikan email ini.
              </p>
              <p style="margin:8px 0 0 0;font-size:11px;color:#8b92a1;">
                FiiTools SaaS &middot; fiitools.web.id
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `.trim();

  return { subject, text, html };
}

async function sendTransactionalOtpEmail(input: {
  mailer: ReturnType<typeof getEmailOtpMailerConfig>;
  toEmail: string;
  name: string;
  otpCode: string;
  purpose: "register" | "reset_password";
  appBaseUrl: string;
}): Promise<void> {
  const { subject, text, html } = buildOtpEmailContent({
    name: input.name,
    toEmail: input.toEmail,
    otpCode: input.otpCode,
    purpose: input.purpose,
    appBaseUrl: input.appBaseUrl,
  });

  if (input.mailer.provider === "gmail_smtp") {
    const transporter = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: {
        user: input.mailer.gmailUser,
        pass: input.mailer.gmailAppPassword,
      },
    });
    await transporter.sendMail({
      from: `FiiTools SaaS <${input.mailer.gmailUser}>`,
      to: input.toEmail,
      subject,
      text,
      html,
    });
    return;
  }

  throw new Error(
    "Pengirim OTP Gmail SMTP (GMAIL_SMTP_USER & GMAIL_SMTP_APP_PASSWORD) belum dikonfigurasi di server."
  );
}

function sendOAuthPopupOrRedirectError(
  res: Response,
  statusCode: number,
  provider: "google" | "github",
  message: string,
  customEventType?: string
) {
  const eventType =
    customEventType || (provider === "google" ? "SAAS_OAUTH_ERROR" : "GITHUB_OAUTH_ERROR");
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
  // 1. OAuth & Email OTP capability status (clientId strictly restricted to verified Owner)
  app.get("/api/auth/providers", (req: Request, res: Response) => {
    const google = getGoogleOAuthConfig(req);
    const github = getGitHubOAuthConfig(req);
    const otpMailer = getEmailOtpMailerConfig();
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
      emailOtpEnabled: otpMailer.configured,
      otpMailerProvider: otpMailer.provider,
      otpExpiresSeconds: OTP_EXPIRY_SECONDS,
      otpMaxPerWindow: OTP_MAX_PER_WINDOW,
      authRequiredForProduction: true,
    });
  });

  // 1a. Collision pre-check before Email/Gmail registration or sign-in
  app.post("/api/auth/check-email", async (req: Request, res: Response) => {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const flowRaw = typeof req.body?.flow === "string" ? req.body.flow : "register";
    const flow = flowRaw === "login" ? "email_login" : "email_register";

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      res.status(400).json({ error: "Format alamat email tidak valid." });
      return;
    }

    if (email === OWNER_ADMIN_EMAIL) {
      res.json({
        exists: true,
        provider: "google",
        conflict: true,
        conflictMessage: `Akun Owner (${OWNER_ADMIN_EMAIL}) wajib masuk menggunakan tombol Google terverifikasi.`,
      });
      return;
    }

    try {
      const existing = await findUserByEmail(email);
      if (!existing) {
        res.json({
          exists: false,
          provider: null,
          conflict: false,
          conflictMessage: null,
          isGmail: isGmailDomain(email),
        });
        return;
      }

      const conflict =
        flow === "email_register" || existing.primary_provider !== "email";

      res.json({
        exists: true,
        provider: existing.primary_provider,
        conflict,
        conflictMessage: conflict
          ? getProviderConflictMessage(existing.primary_provider, flow)
          : null,
        isGmail: isGmailDomain(email),
      });
    } catch {
      res.status(500).json({ error: "Gagal memeriksa ketersediaan email." });
    }
  });

  // 1b. Read temporary verified Gmail session (supports mobile redirect return /?gmail_verify=1)
  app.get("/api/auth/gmail-verify-session", (req: Request, res: Response) => {
    const cookies = parseCookieMap(req.headers.cookie);
    const raw = cookies[GMAIL_VERIFY_COOKIE_NAME];
    if (!raw) {
      res.json({ verified: false });
      return;
    }
    const payload = unsealGmailVerificationToken(raw);
    if (!payload) {
      res.setHeader("Set-Cookie", buildSessionCookie(req, GMAIL_VERIFY_COOKIE_NAME, "", 0));
      res.json({ verified: false });
      return;
    }
    res.json({
      verified: true,
      email: payload.email,
      name: payload.name,
      avatarUrl: payload.avatarUrl,
      verificationToken: raw,
    });
  });

  // 1c. Request 6-digit OTP to email (Gmail SMTP App Password; rate-limited per user)
  app.post("/api/auth/register/request-otp", async (req: Request, res: Response) => {
    const existingSession = resolveSaasSession(req);
    if (existingSession) {
      res.status(409).json({
        error: `Anda masih masuk sebagai ${existingSession.email}. Keluar terlebih dahulu sebelum mendaftar akun baru.`,
      });
      return;
    }

    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      res.status(400).json({ error: "Format alamat email tidak valid." });
      return;
    }
    if (email === OWNER_ADMIN_EMAIL) {
      res.status(409).json({
        error: `Akun Owner (${OWNER_ADMIN_EMAIL}) dilindungi dan hanya dapat masuk melalui Google.`,
      });
      return;
    }

    const did = resolveOrMintDeviceId(req);
    const ipHash = hashIpForAudit(getClientIp(req));

    try {
      const existing = await findUserByEmail(email);
      if (existing) {
        res.status(409).json({
          conflictProvider: existing.primary_provider,
          error: getProviderConflictMessage(existing.primary_provider, "email_register"),
        });
        return;
      }

      await isDeviceOrIpBlockedForNewStarter({
        email,
        deviceHash: did.deviceHash,
        ipHash,
        isNewDevice: did.isNew,
      });

      const mailer = getEmailOtpMailerConfig();
      if (!mailer.configured) {
        res.status(422).json({
          code: "OTP_MAILER_NOT_CONFIGURED",
          fallbackGoogleAvailable: getGoogleOAuthConfig(req).configured,
          error:
            "Pengiriman OTP Gmail SMTP (GMAIL_SMTP_USER & GMAIL_SMTP_APP_PASSWORD) belum dikonfigurasi di server. Gunakan tombol 'Autentikasi Google & Baca Foto' untuk verifikasi resmi melalui Google.",
        });
        return;
      }

      const quota = await checkOtpSendQuota(email, "register");
      if (!quota.allowed) {
        res.status(429).json({
          error: quota.reason || "Batas pengiriman OTP tercapai. Tunggu beberapa saat.",
          retryAfterSeconds: quota.retryAfterSeconds,
          remainingQuota: quota.remainingInWindow,
          maxQuota: quota.maxPerWindow,
        });
        return;
      }

      const otpCode = String(crypto.randomInt(100000, 1000000));
      const nonce = crypto.randomBytes(12).toString("hex");
      const expiresAt = Date.now() + OTP_EXPIRY_MS;
      const challengeToken = sealOtpChallenge({
        email,
        otpHmac: computeOtpHmac(email, otpCode, nonce, "register"),
        nonce,
        attemptsLeft: 5,
        purpose: "register",
        exp: expiresAt,
      });

      await sendTransactionalOtpEmail({
        mailer,
        toEmail: email,
        name: name || email.split("@")[0],
        otpCode,
        purpose: "register",
        appBaseUrl: getAppBaseUrl(req),
      });

      const updatedQuota = await recordOtpSendAttempt({
        email,
        purpose: "register",
        ipHash,
        userAgent: typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : null,
      });

      res.setHeader(
        "Set-Cookie",
        buildSessionCookie(req, OTP_CHALLENGE_COOKIE_NAME, challengeToken, OTP_EXPIRY_SECONDS)
      );
      res.json({
        ok: true,
        otpChallengeToken: challengeToken,
        expiresInSeconds: OTP_EXPIRY_SECONDS,
        expiresAt,
        resendCooldownSeconds: 60,
        remainingQuota: updatedQuota.remainingInWindow,
        maxQuota: OTP_MAX_PER_WINDOW,
        mailerProvider: mailer.provider,
      });
    } catch (err) {
      const status = err instanceof OAuthAccountConflictError ? err.statusCode : 500;
      res.status(status).json({
        error: err instanceof Error ? err.message : "Gagal mengirim kode verifikasi OTP.",
      });
    }
  });

  // 1c-2. Verify 6-digit registration OTP first (Step 1 -> issues 15-min emailVerifiedToken for profile & password step)
  app.post("/api/auth/register/verify-otp", async (req: Request, res: Response) => {
    const existingSession = resolveSaasSession(req);
    if (existingSession) {
      res.status(409).json({
        error: `Anda masih masuk sebagai ${existingSession.email}. Keluar terlebih dahulu sebelum mendaftar akun baru.`,
      });
      return;
    }

    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const otpCode = typeof req.body?.otpCode === "string" ? req.body.otpCode.trim() : "";
    const bodyOtpToken =
      typeof req.body?.otpChallengeToken === "string" ? req.body.otpChallengeToken.trim() : "";

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      res.status(400).json({ error: "Format alamat email tidak valid." });
      return;
    }
    if (!/^\d{6}$/.test(otpCode)) {
      res.status(400).json({ error: "Masukkan 6 digit kode OTP yang dikirim ke email Anda." });
      return;
    }

    const cookies = parseCookieMap(req.headers.cookie);
    const otpTokenRaw = bodyOtpToken || cookies[OTP_CHALLENGE_COOKIE_NAME] || "";
    const challenge = otpTokenRaw ? unsealOtpChallenge(otpTokenRaw) : null;

    if (!challenge || challenge.email !== email || challenge.purpose === "reset_password") {
      res.status(400).json({
        error: "Sesi kode OTP tidak ditemukan atau telah kedaluwarsa (berlaku 5 menit). Minta kode OTP baru.",
      });
      return;
    }

    if (challenge.attemptsLeft <= 0) {
      res.setHeader("Set-Cookie", buildSessionCookie(req, OTP_CHALLENGE_COOKIE_NAME, "", 0));
      res.status(429).json({
        error: "Batas percobaan kode OTP habis. Silakan minta kode OTP baru.",
      });
      return;
    }

    const matched = verifyOtpHmacTimingSafe(
      email,
      otpCode,
      challenge.nonce,
      challenge.otpHmac,
      "register"
    );
    if (!matched) {
      const remaining = Math.max(0, challenge.attemptsLeft - 1);
      const rotated = sealOtpChallenge({ ...challenge, attemptsLeft: remaining });
      res.setHeader(
        "Set-Cookie",
        buildSessionCookie(
          req,
          OTP_CHALLENGE_COOKIE_NAME,
          remaining > 0 ? rotated : "",
          remaining > 0 ? OTP_EXPIRY_SECONDS : 0
        )
      );
      res.status(400).json({
        otpChallengeToken: remaining > 0 ? rotated : null,
        error:
          remaining > 0
            ? `Kode OTP tidak cocok. Sisa percobaan: ${remaining} kali.`
            : "Kode OTP salah dan batas percobaan habis. Silakan minta kode baru.",
      });
      return;
    }

    const emailVerifiedToken = sealEmailOtpVerifiedToken({
      email,
      exp: Date.now() + 15 * 60 * 1000,
    });

    res.setHeader("Set-Cookie", [
      buildSessionCookie(req, OTP_CHALLENGE_COOKIE_NAME, "", 0),
      buildSessionCookie(req, EMAIL_OTP_VERIFIED_COOKIE_NAME, emailVerifiedToken, 900),
    ]);

    res.json({
      ok: true,
      email,
      emailVerifiedToken,
      expiresInSeconds: 900,
    });
  });

  // 1d. Email + Password Registration (Step 2 after OTP verification, or direct fallback when SMTP unconfigured)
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
    const confirmPassword =
      typeof req.body?.confirmPassword === "string" ? req.body.confirmPassword : undefined;
    const otpCode = typeof req.body?.otpCode === "string" ? req.body.otpCode.trim() : "";
    const bodyOtpToken =
      typeof req.body?.otpChallengeToken === "string" ? req.body.otpChallengeToken.trim() : "";
    const bodyEmailVerifiedToken =
      typeof req.body?.emailVerifiedToken === "string" ? req.body.emailVerifiedToken.trim() : "";
    const bodyGmailVerifyToken =
      typeof req.body?.gmailVerificationToken === "string"
        ? req.body.gmailVerificationToken.trim()
        : "";

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      res.status(400).json({ error: "Format alamat email tidak valid." });
      return;
    }
    if (name.length < 2 || name.length > 64) {
      res.status(400).json({ error: "Nama lengkap harus antara 2 hingga 64 karakter." });
      return;
    }

    const passwordCheck = validateStrongPassword(password);
    if (!passwordCheck.valid) {
      res.status(400).json({ error: passwordCheck.error || "Kata sandi belum memenuhi syarat." });
      return;
    }
    if (confirmPassword !== undefined && confirmPassword !== password) {
      res.status(400).json({ error: "Konfirmasi kata sandi tidak cocok." });
      return;
    }

    const cookies = parseCookieMap(req.headers.cookie);
    const emailVerifiedRaw =
      bodyEmailVerifiedToken || cookies[EMAIL_OTP_VERIFIED_COOKIE_NAME] || "";
    const gmailTokenRaw = bodyGmailVerifyToken || cookies[GMAIL_VERIFY_COOKIE_NAME] || "";
    const otpTokenRaw = bodyOtpToken || cookies[OTP_CHALLENGE_COOKIE_NAME] || "";

    const did = resolveOrMintDeviceId(req);
    const ipHash = hashIpForAudit(getClientIp(req));

    try {
      const existing = await findUserByEmail(email);
      if (existing) {
        res.status(409).json({
          conflictProvider: existing.primary_provider,
          error: getProviderConflictMessage(existing.primary_provider, "email_register"),
        });
        return;
      }

      await isDeviceOrIpBlockedForNewStarter({
        email,
        deviceHash: did.deviceHash,
        ipHash,
        isNewDevice: did.isNew,
      });

      let verifiedAvatarUrl: string | null = null;
      let verificationUsed: "google" | "otp" | "direct" = "direct";

      if (emailVerifiedRaw) {
        const verifiedProof = unsealEmailOtpVerifiedToken(emailVerifiedRaw);
        if (!verifiedProof || verifiedProof.email !== email) {
          res.status(400).json({
            error: "Sesi verifikasi OTP email telah kedaluwarsa. Ulangi verifikasi OTP.",
          });
          return;
        }
        verificationUsed = "otp";
      } else if (gmailTokenRaw) {
        const gmailProof = unsealGmailVerificationToken(gmailTokenRaw);
        if (!gmailProof || gmailProof.email !== email) {
          res.status(400).json({
            error: "Token verifikasi Google tidak cocok atau sudah kedaluwarsa.",
          });
          return;
        }
        verifiedAvatarUrl = gmailProof.avatarUrl;
        verificationUsed = "google";
      } else if (otpCode || otpTokenRaw) {
        if (!/^\d{6}$/.test(otpCode)) {
          res.status(400).json({ error: "Masukkan 6 digit kode OTP yang dikirim ke email Anda." });
          return;
        }
        const challenge = otpTokenRaw ? unsealOtpChallenge(otpTokenRaw) : null;
        if (!challenge || challenge.email !== email || challenge.purpose === "reset_password") {
          res.status(400).json({
            error: "Sesi kode OTP tidak ditemukan atau telah kedaluwarsa (berlaku 5 menit). Minta kode OTP baru.",
          });
          return;
        }
        if (challenge.attemptsLeft <= 0) {
          res.setHeader("Set-Cookie", buildSessionCookie(req, OTP_CHALLENGE_COOKIE_NAME, "", 0));
          res.status(429).json({
            error: "Batas percobaan kode OTP habis. Silakan minta kode OTP baru.",
          });
          return;
        }

        const matched = verifyOtpHmacTimingSafe(
          email,
          otpCode,
          challenge.nonce,
          challenge.otpHmac,
          "register"
        );
        if (!matched) {
          const remaining = Math.max(0, challenge.attemptsLeft - 1);
          const rotated = sealOtpChallenge({ ...challenge, attemptsLeft: remaining });
          res.setHeader(
            "Set-Cookie",
            buildSessionCookie(
              req,
              OTP_CHALLENGE_COOKIE_NAME,
              remaining > 0 ? rotated : "",
              remaining > 0 ? OTP_EXPIRY_SECONDS : 0
            )
          );
          res.status(400).json({
            otpChallengeToken: remaining > 0 ? rotated : null,
            error:
              remaining > 0
                ? `Kode OTP salah. Sisa percobaan: ${remaining} kali.`
                : "Kode OTP salah dan percobaan habis. Silakan minta kode baru.",
          });
          return;
        }
        verificationUsed = "otp";
      } else if (getEmailOtpMailerConfig().configured) {
        res.status(400).json({
          requireVerification: true,
          error: "Selesaikan verifikasi kode OTP 6 digit yang dikirim ke email Anda terlebih dahulu.",
        });
        return;
      }

      const saasUser = await registerEmailUser({
        email,
        name,
        password,
        avatarUrl: verifiedAvatarUrl,
      });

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
          verificationUsed,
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
        buildSessionCookie(req, GMAIL_VERIFY_COOKIE_NAME, "", 0),
        buildSessionCookie(req, OTP_CHALLENGE_COOKIE_NAME, "", 0),
        buildSessionCookie(req, EMAIL_OTP_VERIFIED_COOKIE_NAME, "", 0),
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

  // 1e. Email + Password Login (with 3-attempt lockout & OTP reset prompt)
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
    const ua = typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : null;

    try {
      const lockout = await getLoginLockoutStatus(email);
      if (lockout.locked) {
        const mins = Math.max(1, Math.ceil(lockout.retryAfterSeconds / 60));
        res.status(423).json({
          locked: true,
          lockedUntil: lockout.lockedUntil,
          retryAfterSeconds: lockout.retryAfterSeconds,
          attemptsRemaining: 0,
          maxAttempts: lockout.maxAttempts,
          suggestPasswordReset: true,
          error: `Akun dikunci sementara setelah ${lockout.maxAttempts}x salah kata sandi. Tunggu sekitar ${mins} menit atau gunakan Reset Kata Sandi via OTP.`,
        });
        return;
      }

      const authResult = await authenticateEmailUserDetailed({ email, password });
      if (authResult.status === "conflict") {
        res.status(409).json({ error: authResult.message });
        return;
      }
      if (authResult.status === "banned") {
        res.status(403).json({ error: "Akun ini sedang dinonaktifkan oleh Owner." });
        return;
      }
      if (authResult.status === "not_found") {
        await recordAuditLog({
          actorEmail: email,
          action: "auth.login.email_unknown",
          ipHash,
          userAgent: ua,
          severity: "info",
        });
        res.status(401).json({
          error: "Alamat email belum terdaftar atau kata sandi tidak sesuai.",
        });
        return;
      }

      if (authResult.status === "wrong_password") {
        const failureStatus = await recordLoginFailure({
          email,
          userId: authResult.user.id,
          ipHash,
          userAgent: ua,
        });

        if (failureStatus.locked) {
          const mins = Math.max(1, Math.ceil(failureStatus.retryAfterSeconds / 60));
          res.status(423).json({
            locked: true,
            lockedUntil: failureStatus.lockedUntil,
            retryAfterSeconds: failureStatus.retryAfterSeconds,
            failedAttempts: failureStatus.failedAttempts,
            attemptsRemaining: 0,
            maxAttempts: failureStatus.maxAttempts,
            suggestPasswordReset: true,
            error: `Terlalu banyak percobaan (${failureStatus.maxAttempts}x salah kata sandi). Akun dikunci selama ${mins} menit. Silakan reset kata sandi Anda via OTP atau tunggu hingga kunci berakhir.`,
          });
          return;
        }

        res.status(401).json({
          locked: false,
          failedAttempts: failureStatus.failedAttempts,
          attemptsRemaining: failureStatus.attemptsRemaining,
          maxAttempts: failureStatus.maxAttempts,
          error: `Kata sandi tidak sesuai. Sisa percobaan: ${failureStatus.attemptsRemaining} dari ${failureStatus.maxAttempts} sebelum akun terkunci sementara.`,
        });
        return;
      }

      const saasUser = authResult.user;
      await clearLoginFailures({
        email,
        userId: saasUser.id,
        ipHash,
        reason: "login_success",
      });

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
        userAgent: ua,
        severity: "info",
      });

      res.setHeader("Set-Cookie", buildSessionCookie(req, SAAS_COOKIE_NAME, sessionToken));
      res.json({
        token: sessionToken,
        user: buildPublicUserView(saasUser, Boolean(existingSession?.githubAccessToken)),
      });
    } catch (err) {
      const status = err instanceof OAuthAccountConflictError ? err.statusCode : 403;
      res.status(status).json({
        error: err instanceof Error ? err.message : "Gagal masuk dengan email.",
      });
    }
  });

  // 1f. Forgot Password - Request OTP (rate-limited per user + 5-min expiry via Gmail SMTP)
  app.post("/api/auth/forgot-password/request-otp", async (req: Request, res: Response) => {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      res.status(400).json({ error: "Format alamat email tidak valid." });
      return;
    }
    if (email === OWNER_ADMIN_EMAIL) {
      res.status(409).json({
        error: `Akun Owner (${OWNER_ADMIN_EMAIL}) dilindungi dan wajib masuk melalui tombol Google.`,
      });
      return;
    }

    const ipHash = hashIpForAudit(getClientIp(req));
    const ua = typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : null;

    try {
      const existing = await findUserByEmail(email);
      if (!existing) {
        res.status(404).json({
          error: "Alamat email ini belum terdaftar di FiiTools SaaS.",
        });
        return;
      }
      if (existing.primary_provider !== "email" && !existing.password_hash) {
        res.status(409).json({
          conflictProvider: existing.primary_provider,
          error: getProviderConflictMessage(existing.primary_provider, "email_login"),
        });
        return;
      }
      if (existing.is_banned) {
        res.status(403).json({ error: "Akun ini sedang dinonaktifkan oleh Owner." });
        return;
      }

      const mailer = getEmailOtpMailerConfig();
      if (!mailer.configured) {
        res.status(422).json({
          code: "OTP_MAILER_NOT_CONFIGURED",
          error:
            "Layanan pengiriman OTP Reset Kata Sandi (Gmail SMTP) belum dikonfigurasi di server. Hubungi Owner FiiTools untuk mengaktifkan GMAIL_SMTP_USER & GMAIL_SMTP_APP_PASSWORD.",
        });
        return;
      }

      const quota = await checkOtpSendQuota(email, "reset_password");
      if (!quota.allowed) {
        res.status(429).json({
          error: quota.reason || "Batas pengiriman OTP reset sandi tercapai. Tunggu beberapa saat.",
          retryAfterSeconds: quota.retryAfterSeconds,
          remainingQuota: quota.remainingInWindow,
          maxQuota: quota.maxPerWindow,
        });
        return;
      }

      const otpCode = String(crypto.randomInt(100000, 1000000));
      const nonce = crypto.randomBytes(12).toString("hex");
      const expiresAt = Date.now() + OTP_EXPIRY_MS;
      const challengeToken = sealOtpChallenge({
        email,
        otpHmac: computeOtpHmac(email, otpCode, nonce, "reset_password"),
        nonce,
        attemptsLeft: 5,
        purpose: "reset_password",
        exp: expiresAt,
      });

      await sendTransactionalOtpEmail({
        mailer,
        toEmail: email,
        name: existing.name || email.split("@")[0],
        otpCode,
        purpose: "reset_password",
        appBaseUrl: getAppBaseUrl(req),
      });

      const updatedQuota = await recordOtpSendAttempt({
        email,
        purpose: "reset_password",
        ipHash,
        userAgent: ua,
      });

      res.setHeader(
        "Set-Cookie",
        buildSessionCookie(req, OTP_RESET_COOKIE_NAME, challengeToken, OTP_EXPIRY_SECONDS)
      );
      res.json({
        ok: true,
        otpChallengeToken: challengeToken,
        expiresInSeconds: OTP_EXPIRY_SECONDS,
        expiresAt,
        resendCooldownSeconds: 60,
        remainingQuota: updatedQuota.remainingInWindow,
        maxQuota: OTP_MAX_PER_WINDOW,
        mailerProvider: mailer.provider,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Gagal mengirim OTP reset kata sandi.",
      });
    }
  });

  // 1g. Forgot Password - Verify OTP & Set New Password (also unlocks 3x wrong-password lockout)
  app.post("/api/auth/forgot-password/reset", async (req: Request, res: Response) => {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const otpCode = typeof req.body?.otpCode === "string" ? req.body.otpCode.trim() : "";
    const newPassword = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";
    const confirmPassword =
      typeof req.body?.confirmPassword === "string" ? req.body.confirmPassword : undefined;
    const bodyOtpToken =
      typeof req.body?.otpChallengeToken === "string" ? req.body.otpChallengeToken.trim() : "";

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      res.status(400).json({ error: "Format alamat email tidak valid." });
      return;
    }
    if (!/^\d{6}$/.test(otpCode)) {
      res.status(400).json({ error: "Masukkan 6 digit kode OTP yang dikirim ke email Anda." });
      return;
    }
    const passwordCheck = validateStrongPassword(newPassword);
    if (!passwordCheck.valid) {
      res.status(400).json({ error: passwordCheck.error || "Kata sandi baru belum memenuhi syarat." });
      return;
    }
    if (confirmPassword !== undefined && confirmPassword !== newPassword) {
      res.status(400).json({ error: "Konfirmasi kata sandi baru tidak cocok." });
      return;
    }

    const cookies = parseCookieMap(req.headers.cookie);
    const tokenRaw = bodyOtpToken || cookies[OTP_RESET_COOKIE_NAME] || "";
    const challenge = tokenRaw ? unsealOtpChallenge(tokenRaw) : null;

    if (!challenge || challenge.email !== email || challenge.purpose !== "reset_password") {
      res.status(400).json({
        error:
          "Kode OTP reset tidak ditemukan atau sudah kedaluwarsa (berlaku 5 menit). Minta kode OTP baru.",
      });
      return;
    }

    if (challenge.attemptsLeft <= 0) {
      res.setHeader("Set-Cookie", buildSessionCookie(req, OTP_RESET_COOKIE_NAME, "", 0));
      res.status(429).json({
        error: "Batas percobaan kode OTP habis. Silakan minta kode OTP reset baru.",
      });
      return;
    }

    const matched = verifyOtpHmacTimingSafe(
      email,
      otpCode,
      challenge.nonce,
      challenge.otpHmac,
      "reset_password"
    );
    if (!matched) {
      const remaining = Math.max(0, challenge.attemptsLeft - 1);
      const rotated = sealOtpChallenge({ ...challenge, attemptsLeft: remaining });
      res.setHeader(
        "Set-Cookie",
        buildSessionCookie(
          req,
          OTP_RESET_COOKIE_NAME,
          remaining > 0 ? rotated : "",
          remaining > 0 ? OTP_EXPIRY_SECONDS : 0
        )
      );
      res.status(400).json({
        otpChallengeToken: remaining > 0 ? rotated : null,
        error:
          remaining > 0
            ? `Kode OTP reset salah. Sisa percobaan: ${remaining} kali.`
            : "Kode OTP salah dan percobaan habis. Silakan minta kode baru.",
      });
      return;
    }

    const ipHash = hashIpForAudit(getClientIp(req));
    const ua = typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : null;

    try {
      const updated = await updateUserPasswordByEmail({
        email,
        newPassword,
        ipHash,
        userAgent: ua,
      });
      if (!updated) {
        res.status(404).json({ error: "Akun pengguna tidak ditemukan." });
        return;
      }

      res.setHeader("Set-Cookie", buildSessionCookie(req, OTP_RESET_COOKIE_NAME, "", 0));
      res.json({
        ok: true,
        unlocked: true,
        message:
          "Kata sandi baru berhasil disimpan dan kunci akun telah dibuka. Silakan masuk dengan kata sandi baru Anda.",
      });
    } catch (err) {
      const status = err instanceof OAuthAccountConflictError ? err.statusCode : 500;
      res.status(status).json({
        error: err instanceof Error ? err.message : "Gagal memperbarui kata sandi.",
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

  const buildGoogleAuthParams = (req: Request, clientId: string, callbackUrl: string) => {
    const rawIntent = typeof req.query.intent === "string" ? req.query.intent.trim() : "";
    const intent =
      rawIntent === "verify_gmail_register" ? "verify_gmail_register" : "login";
    const rawHint =
      typeof req.query.login_hint === "string" ? req.query.login_hint.trim().toLowerCase() : "";
    const validHint = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(rawHint) ? rawHint : undefined;

    const state = signOAuthState(
      "google",
      crypto.randomBytes(16).toString("hex"),
      Date.now() + 10 * 60 * 1000,
      intent,
      intent === "verify_gmail_register" ? validHint : undefined
    );

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: callbackUrl,
      response_type: "code",
      scope: "openid email profile",
      access_type: "online",
      prompt: "select_account",
      state,
    });

    if (validHint) {
      params.set("login_hint", validHint);
    }
    return params;
  };

  // 3a. Direct Google OAuth initiation (302 redirect — immune to popup blockers)
  app.get("/api/auth/google", (req: Request, res: Response) => {
    const google = getGoogleOAuthConfig(req);
    if (!google.configured) {
      sendOAuthPopupOrRedirectError(
        res,
        500,
        "google",
        `Login Google belum aktif di server. Pastikan GOOGLE_OAUTH_CLIENT_ID & GOOGLE_OAUTH_CLIENT_SECRET terpasang.`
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

    const params = buildGoogleAuthParams(req, google.clientId, google.callbackUrl);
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

    const params = buildGoogleAuthParams(req, google.clientId, google.callbackUrl);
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

    const stateDetails = state
      ? verifyOAuthStateDetails(state, "google")
      : { valid: false, intent: "login" as const };
    if (!code || !state || !stateDetails.valid) {
      sendOAuthPopupOrRedirectError(
        res,
        400,
        "google",
        "Sesi otorisasi Google OAuth tidak valid atau telah kedaluwarsa. Silakan coba lagi."
      );
      return;
    }

    const isVerifyRegisterIntent = stateDetails.intent === "verify_gmail_register";
    const google = getGoogleOAuthConfig(req);
    if (!google.configured) {
      sendOAuthPopupOrRedirectError(
        res,
        500,
        "google",
        "GOOGLE_OAUTH_CLIENT_ID atau GOOGLE_OAUTH_CLIENT_SECRET belum dikonfigurasi di server.",
        isVerifyRegisterIntent ? "SAAS_GMAIL_VERIFY_ERROR" : undefined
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
            "Gagal menukar kode otorisasi Google."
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

      const normalizedGoogleEmail = profile.email.trim().toLowerCase();
      const safeAvatarUrl = sanitizeGoogleAvatarUrl(profile.picture);
      const did = resolveOrMintDeviceId(req);
      const ipHash = hashIpForAudit(getClientIp(req));

      // Special Flow: Verify Gmail & read Google profile photo for Email/Password registration
      if (isVerifyRegisterIntent) {
        if (stateDetails.loginHint && stateDetails.loginHint !== normalizedGoogleEmail) {
          throw new OAuthAccountConflictError(
            `Akun Google yang dipilih (${normalizedGoogleEmail}) berbeda dengan Gmail yang Anda masukkan (${stateDetails.loginHint}). Pilih akun Google yang sama.`,
            409
          );
        }

        const existingUser = await findUserByEmail(normalizedGoogleEmail);
        if (existingUser) {
          throw new OAuthAccountConflictError(
            getProviderConflictMessage(existingUser.primary_provider, "email_register"),
            409
          );
        }
        if (normalizedGoogleEmail === OWNER_ADMIN_EMAIL) {
          throw new OAuthAccountConflictError(
            `Akun Owner (${OWNER_ADMIN_EMAIL}) dilindungi dan wajib masuk langsung lewat tombol Google.`,
            409
          );
        }

        await isDeviceOrIpBlockedForNewStarter({
          email: normalizedGoogleEmail,
          deviceHash: did.deviceHash,
          ipHash,
          isNewDevice: did.isNew,
        });

        const verificationToken = sealGmailVerificationToken({
          email: normalizedGoogleEmail,
          name: profile.name || normalizedGoogleEmail.split("@")[0],
          avatarUrl: safeAvatarUrl,
          googleSub: profile.sub,
          exp: Date.now() + 15 * 60 * 1000,
        });

        res.setHeader("Set-Cookie", [
          buildSessionCookie(req, GMAIL_VERIFY_COOKIE_NAME, verificationToken, 900),
          buildSessionCookie(req, DEVICE_COOKIE_NAME, did.deviceCookieToken, 31536000),
        ]);

        const postData = escapeJsonForInlineScript({
          type: "SAAS_GMAIL_VERIFIED",
          email: normalizedGoogleEmail,
          name: profile.name || normalizedGoogleEmail.split("@")[0],
          avatarUrl: safeAvatarUrl,
          verificationToken,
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
                    window.location.replace("/?gmail_verify=1");
                  }
                })();
              </script>
              <p>Verifikasi Gmail dan foto profil Google berhasil. Kembali ke FiiTools...</p>
              <p><a href="/?gmail_verify=1">Lanjutkan Pendaftaran</a></p>
            </body>
          </html>
        `);
        return;
      }

      const existingSession = resolveSaasSession(req);

      const saasUser = await upsertOAuthUser({
        email: normalizedGoogleEmail,
        name: profile.name || normalizedGoogleEmail.split("@")[0],
        avatarUrl: safeAvatarUrl,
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
      sendOAuthPopupOrRedirectError(
        res,
        status,
        "google",
        msg,
        isVerifyRegisterIntent ? "SAAS_GMAIL_VERIFY_ERROR" : undefined
      );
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
      buildSessionCookie(req, GMAIL_VERIFY_COOKIE_NAME, "", 0),
      buildSessionCookie(req, OTP_CHALLENGE_COOKIE_NAME, "", 0),
      buildSessionCookie(req, EMAIL_OTP_VERIFIED_COOKIE_NAME, "", 0),
      buildSessionCookie(req, OTP_RESET_COOKIE_NAME, "", 0),
    ]);
    res.json({ ok: true });
  });
}
