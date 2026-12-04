import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";

export const OWNER_ADMIN_EMAIL = (
  process.env.OWNER_ADMIN_EMAIL || "fiihostdev@gmail.com"
)
  .trim()
  .toLowerCase();

export const SAAS_COOKIE_NAME = "fiitools_saas_session";
export const DEVICE_COOKIE_NAME = "fiitools_did";

const EPHEMERAL_SAAS_KEY = crypto.randomBytes(32);

export function getSaasCryptoKey(): Buffer {
  const raw =
    process.env.SAAS_SESSION_SECRET ||
    process.env.BUILD_WEBHOOK_SECRET ||
    process.env.GITHUB_OAUTH_CLIENT_SECRET ||
    process.env.GOOGLE_OAUTH_CLIENT_SECRET ||
    "";
  if (!raw) {
    return EPHEMERAL_SAAS_KEY;
  }
  return crypto.createHash("sha256").update(`fiitools-saas:${raw}`, "utf8").digest();
}

export function getClientIp(req: Request): string {
  const xff = req.headers["x-forwarded-for"];
  const raw =
    typeof xff === "string"
      ? xff.split(",")[0].trim()
      : Array.isArray(xff) && xff.length > 0
      ? xff[0].trim()
      : req.ip || req.socket.remoteAddress || "unknown";
  return raw;
}

export function hashIpForAudit(ip: string): string {
  return crypto
    .createHmac("sha256", getSaasCryptoKey())
    .update(ip)
    .digest("hex")
    .slice(0, 16);
}

export interface SaasSessionPayload {
  userId: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  provider: "google" | "github" | "email";
  role: "owner" | "user";
  githubAccessToken?: string | null;
  githubLogin?: string | null;
  exp: number;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function sealSaasSession(payload: SaasSessionPayload): string {
  const key = getSaasCryptoKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    iv.toString("base64url"),
    tag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(".");
}

export function unsealSaasSession(token: string): SaasSessionPayload | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const iv = Buffer.from(parts[0], "base64url");
    const tag = Buffer.from(parts[1], "base64url");
    const encrypted = Buffer.from(parts[2], "base64url");
    const decipher = crypto.createDecipheriv("aes-256-gcm", getSaasCryptoKey(), iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    const parsed = JSON.parse(decrypted.toString("utf8")) as SaasSessionPayload;
    if (
      !parsed ||
      typeof parsed.userId !== "string" ||
      typeof parsed.email !== "string" ||
      typeof parsed.exp !== "number" ||
      Date.now() > parsed.exp
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookieMap(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function resolveSaasSession(req: Request): SaasSessionPayload | null {
  const authHeader = req.headers.authorization || "";
  if (authHeader.startsWith("Bearer ")) {
    const bearer = authHeader.slice(7).trim();
    const fromBearer = unsealSaasSession(bearer);
    if (fromBearer) return fromBearer;
  }
  const cookies = parseCookieMap(req.headers.cookie);
  const rawCookie = cookies[SAAS_COOKIE_NAME];
  if (rawCookie) {
    return unsealSaasSession(rawCookie);
  }
  return null;
}

export type OAuthFlowIntent = "login" | "connect_github" | "verify_gmail_register";

export const GMAIL_VERIFY_COOKIE_NAME = "fiitools_gmail_verify";
export const EMAIL_OTP_VERIFIED_COOKIE_NAME = "fiitools_email_otp_verified";
export const OTP_CHALLENGE_COOKIE_NAME = "fiitools_otp_challenge";
export const OTP_RESET_COOKIE_NAME = "fiitools_reset_otp_challenge";
export const OTP_EXPIRY_SECONDS = 300; // 5 menit masa berlaku OTP
export const OTP_EXPIRY_MS = OTP_EXPIRY_SECONDS * 1000;

export type OtpChallengePurpose = "register" | "reset_password";

export interface OtpChallengePayload {
  email: string;
  otpHmac: string;
  nonce: string;
  attemptsLeft: number;
  purpose?: OtpChallengePurpose;
  exp: number;
}

export interface EmailOtpVerifiedPayload {
  email: string;
  exp: number;
}

export interface GmailVerificationPayload {
  email: string;
  name: string;
  avatarUrl: string | null;
  googleSub: string;
  exp: number;
}

function sealGenericToken<T extends object>(payload: T): string {
  const key = getSaasCryptoKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    iv.toString("base64url"),
    tag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(".");
}

function unsealGenericToken<T extends { exp?: number }>(token: string): T | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const iv = Buffer.from(parts[0], "base64url");
    const tag = Buffer.from(parts[1], "base64url");
    const encrypted = Buffer.from(parts[2], "base64url");
    const decipher = crypto.createDecipheriv("aes-256-gcm", getSaasCryptoKey(), iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    const parsed = JSON.parse(decrypted.toString("utf8")) as T;
    if (!parsed || typeof parsed.exp !== "number" || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function computeOtpHmac(
  email: string,
  otpCode: string,
  nonce: string,
  purpose: OtpChallengePurpose = "register"
): string {
  return crypto
    .createHmac("sha256", getSaasCryptoKey())
    .update(`otp:${purpose}:${email.trim().toLowerCase()}:${nonce}:${otpCode.trim()}`)
    .digest("base64url");
}

export function verifyOtpHmacTimingSafe(
  email: string,
  otpCode: string,
  nonce: string,
  expectedHmac: string,
  purpose: OtpChallengePurpose = "register"
): boolean {
  const actual = computeOtpHmac(email, otpCode, nonce, purpose);
  const a = Buffer.from(actual, "utf8");
  const b = Buffer.from(expectedHmac, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function sealOtpChallenge(payload: OtpChallengePayload): string {
  return sealGenericToken({
    ...payload,
    purpose: payload.purpose || "register",
  });
}

export function unsealOtpChallenge(token: string): OtpChallengePayload | null {
  const parsed = unsealGenericToken<OtpChallengePayload>(token);
  if (
    !parsed ||
    typeof parsed.email !== "string" ||
    typeof parsed.otpHmac !== "string" ||
    typeof parsed.nonce !== "string" ||
    typeof parsed.attemptsLeft !== "number"
  ) {
    return null;
  }
  const purpose: OtpChallengePurpose =
    parsed.purpose === "reset_password" ? "reset_password" : "register";
  return {
    ...parsed,
    purpose,
  };
}

export function sanitizeGoogleAvatarUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== "https:") return null;
    return u.toString();
  } catch {
    return null;
  }
}

export function sealEmailOtpVerifiedToken(payload: EmailOtpVerifiedPayload): string {
  return sealGenericToken({
    email: payload.email.trim().toLowerCase(),
    exp: payload.exp,
  });
}

export function unsealEmailOtpVerifiedToken(token: string): EmailOtpVerifiedPayload | null {
  const parsed = unsealGenericToken<EmailOtpVerifiedPayload>(token);
  if (!parsed || typeof parsed.email !== "string") {
    return null;
  }
  return {
    email: parsed.email.trim().toLowerCase(),
    exp: parsed.exp,
  };
}

export function validateStrongPassword(password: string): { valid: boolean; error?: string } {
  if (typeof password !== "string" || password.length < 8) {
    return { valid: false, error: "Kata sandi minimal 8 karakter." };
  }
  if (password.length > 128) {
    return { valid: false, error: "Kata sandi maksimal 128 karakter." };
  }
  if (password !== password.trim()) {
    return {
      valid: false,
      error: "Kata sandi tidak boleh diawali atau diakhiri spasi.",
    };
  }
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password)) {
    return {
      valid: false,
      error: "Kata sandi wajib menggabungkan huruf besar dan huruf kecil (A–Z, a–z).",
    };
  }
  if (!/\d/.test(password)) {
    return {
      valid: false,
      error: "Kata sandi wajib mengandung minimal 1 angka (0–9).",
    };
  }
  return { valid: true };
}

export function sealGmailVerificationToken(payload: GmailVerificationPayload): string {
  return sealGenericToken(payload);
}

export function unsealGmailVerificationToken(token: string): GmailVerificationPayload | null {
  const parsed = unsealGenericToken<GmailVerificationPayload>(token);
  if (
    !parsed ||
    typeof parsed.email !== "string" ||
    typeof parsed.googleSub !== "string"
  ) {
    return null;
  }
  return {
    email: parsed.email.trim().toLowerCase(),
    name: typeof parsed.name === "string" ? parsed.name : "",
    avatarUrl: sanitizeGoogleAvatarUrl(parsed.avatarUrl),
    googleSub: parsed.googleSub,
    exp: parsed.exp,
  };
}

export function signOAuthState(
  provider: "google" | "github",
  nonce: string,
  exp: number,
  intent: OAuthFlowIntent = "login",
  loginHint?: string
): string {
  const encodedHint = loginHint
    ? Buffer.from(loginHint.trim().toLowerCase(), "utf8").toString("base64url")
    : "";
  const payload = encodedHint
    ? `${provider}.${intent}.${nonce}.${exp}.${encodedHint}`
    : `${provider}.${intent}.${nonce}.${exp}`;
  const sig = crypto
    .createHmac("sha256", getSaasCryptoKey())
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyOAuthStateDetails(
  state: string,
  expectedProvider: "google" | "github"
): { valid: boolean; intent: OAuthFlowIntent; loginHint?: string } {
  const parts = state.split(".");
  if (parts.length === 4) {
    const [provider, nonce, expStr, sig] = parts;
    if (provider !== expectedProvider || !nonce || !expStr || !sig) {
      return { valid: false, intent: "login" };
    }
    const exp = Number(expStr);
    if (!Number.isFinite(exp) || Date.now() > exp) {
      return { valid: false, intent: "login" };
    }
    const legacyPayload = `${provider}.${nonce}.${exp}`;
    const expectedSig = crypto
      .createHmac("sha256", getSaasCryptoKey())
      .update(legacyPayload)
      .digest("base64url");
    const a = Buffer.from(sig, "utf8");
    const b = Buffer.from(expectedSig, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { valid: false, intent: "login" };
    }
    return { valid: true, intent: "login" };
  }

  if (parts.length === 5) {
    const [provider, intentRaw, nonce, expStr, sig] = parts;
    const intent: OAuthFlowIntent =
      intentRaw === "connect_github"
        ? "connect_github"
        : intentRaw === "verify_gmail_register"
        ? "verify_gmail_register"
        : intentRaw === "login"
        ? "login"
        : ("" as OAuthFlowIntent);
    if (provider !== expectedProvider || !intent || !nonce || !expStr || !sig) {
      return { valid: false, intent: "login" };
    }
    const exp = Number(expStr);
    if (!Number.isFinite(exp) || Date.now() > exp) {
      return { valid: false, intent: "login" };
    }
    const expected = signOAuthState(expectedProvider, nonce, exp, intent);
    const a = Buffer.from(state, "utf8");
    const b = Buffer.from(expected, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { valid: false, intent: "login" };
    }
    return { valid: true, intent };
  }

  if (parts.length === 6) {
    const [provider, intentRaw, nonce, expStr, encodedHint, sig] = parts;
    const intent: OAuthFlowIntent =
      intentRaw === "connect_github"
        ? "connect_github"
        : intentRaw === "verify_gmail_register"
        ? "verify_gmail_register"
        : intentRaw === "login"
        ? "login"
        : ("" as OAuthFlowIntent);
    if (provider !== expectedProvider || !intent || !nonce || !expStr || !encodedHint || !sig) {
      return { valid: false, intent: "login" };
    }
    const exp = Number(expStr);
    if (!Number.isFinite(exp) || Date.now() > exp) {
      return { valid: false, intent: "login" };
    }
    let decodedHint = "";
    try {
      decodedHint = Buffer.from(encodedHint, "base64url").toString("utf8");
    } catch {
      return { valid: false, intent: "login" };
    }
    const expected = signOAuthState(expectedProvider, nonce, exp, intent, decodedHint);
    const a = Buffer.from(state, "utf8");
    const b = Buffer.from(expected, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { valid: false, intent: "login" };
    }
    return { valid: true, intent, loginHint: decodedHint || undefined };
  }

  return { valid: false, intent: "login" };
}

export function verifyOAuthState(
  state: string,
  expectedProvider: "google" | "github"
): boolean {
  return verifyOAuthStateDetails(state, expectedProvider).valid;
}

export function resolveOrMintDeviceId(req: Request): {
  deviceCookieToken: string;
  deviceHash: string;
  isNew: boolean;
} {
  const cookies = parseCookieMap(req.headers.cookie);
  const raw = cookies[DEVICE_COOKIE_NAME];
  if (raw) {
    const dotIdx = raw.indexOf(".");
    if (dotIdx > 0) {
      const id = raw.slice(0, dotIdx);
      const sig = raw.slice(dotIdx + 1);
      if (/^[a-f0-9-]{16,64}$/i.test(id)) {
        const expectedSig = crypto
          .createHmac("sha256", getSaasCryptoKey())
          .update(`did:${id}`)
          .digest("base64url");
        const a = Buffer.from(sig, "utf8");
        const b = Buffer.from(expectedSig, "utf8");
        if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
          return {
            deviceCookieToken: raw,
            deviceHash: hashIpForAudit(`did:${id}`),
            isNew: false,
          };
        }
      }
    }
  }

  const freshId = crypto.randomUUID();
  const sig = crypto
    .createHmac("sha256", getSaasCryptoKey())
    .update(`did:${freshId}`)
    .digest("base64url");
  return {
    deviceCookieToken: `${freshId}.${sig}`,
    deviceHash: hashIpForAudit(`did:${freshId}`),
    isNew: true,
  };
}

export function escapeJsonForInlineScript(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
}

// Security Headers Middleware (anti-XSS, anti-MIME-sniff, clickjacking safe for AI Studio iframe)
export function securityHeadersMiddleware(
  _req: Request,
  res: Response,
  next: NextFunction
) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(), payment=()"
  );
  res.setHeader(
    "Content-Security-Policy",
    "frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.googleusercontent.com https://fiitools.web.id https://*.fiitools.web.id"
  );
  if (process.env.NODE_ENV === "production") {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  next();
}

// Sliding-Window Rate Limiter (prevents brute-force, scraping & DDoS bursts)
interface RateBucket {
  timestamps: number[];
}

const rateBuckets = new Map<string, RateBucket>();

export function createRateLimiter(options: {
  bucketName: string;
  windowMs: number;
  maxRequests: number;
  onLimitExceeded?: (req: Request) => void;
}) {
  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const key = `${options.bucketName}:${hashIpForAudit(getClientIp(req))}`;
    let entry = rateBuckets.get(key);
    if (!entry) {
      entry = { timestamps: [] };
      rateBuckets.set(key, entry);
    }
    entry.timestamps = entry.timestamps.filter((t) => now - t < options.windowMs);
    if (entry.timestamps.length >= options.maxRequests) {
      options.onLimitExceeded?.(req);
      res.status(429).json({
        error: "Terlalu banyak permintaan dalam waktu singkat. Coba lagi beberapa detik.",
      });
      return;
    }
    entry.timestamps.push(now);

    if (rateBuckets.size > 5000) {
      for (const [k, v] of rateBuckets.entries()) {
        if (v.timestamps.length === 0 || now - v.timestamps[v.timestamps.length - 1] > options.windowMs) {
          rateBuckets.delete(k);
        }
      }
    }
    next();
  };
}

// Real-Time Server-Sent Events (SSE) Broadcast Hub (tenant-isolated)
interface SseClient {
  id: string;
  res: Response;
  userId: string | null;
  userEmail: string | null;
  role: "owner" | "user" | "guest";
}

const sseClients = new Map<string, SseClient>();

export function registerSseClient(client: SseClient) {
  sseClients.set(client.id, client);
}

export function unregisterSseClient(clientId: string) {
  sseClients.delete(clientId);
}

export function broadcastSaasEvent(
  eventName: string,
  payload: unknown,
  scope: "all" | "owner" = "all",
  targetUserId?: string | null
) {
  const serialized = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const [id, client] of sseClients.entries()) {
    if (client.role === "guest" || !client.userId) {
      continue;
    }
    if (scope === "owner" && client.role !== "owner") {
      continue;
    }
    if (targetUserId) {
      const isMatchingUser = client.userId === targetUserId;
      const isOwnerAdmin = client.role === "owner";
      if (!isMatchingUser && !isOwnerAdmin) {
        continue;
      }
    } else if (client.role !== "owner") {
      continue;
    }
    try {
      client.res.write(serialized);
    } catch {
      sseClients.delete(id);
    }
  }
}

export function getActiveSseCount(): number {
  return sseClients.size;
}
