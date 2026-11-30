import crypto from "node:crypto";
import { NextRequest } from "next/server";

export interface GitHubUserSummary {
  login: string;
  name: string | null;
  avatar_url: string;
  html_url: string;
}

export interface SealedGitHubSessionPayload {
  accessToken: string;
  user: GitHubUserSummary;
  exp: number;
}

const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32);

export const SAFE_OWNER_REGEX = /^[a-zA-Z0-9-]{1,39}$/;
export const SAFE_REPO_REGEX = /^[a-zA-Z0-9._-]{1,100}$/;
export const SAFE_BRANCH_REGEX = /^[a-zA-Z0-9._/-]{1,120}$/;

const ALLOWED_GITHUB_HOSTS = new Set([
  "api.github.com",
  "codeload.github.com",
  "github.com",
  "objects.githubusercontent.com",
]);

function getSessionSecretKey(): Buffer {
  const raw =
    process.env.GITHUB_OAUTH_CLIENT_SECRET ||
    process.env.BUILD_WEBHOOK_SECRET ||
    "";
  if (!raw) {
    return EPHEMERAL_FALLBACK_KEY;
  }
  return crypto.createHash("sha256").update(raw, "utf8").digest();
}

export function getAppBaseUrl(): string {
  const configured = (process.env.APP_URL || "").trim().replace(/\/+$/, "");
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured;
  }
  return "https://fiitools.web.id";
}

export function getOAuthCredentials() {
  const clientId = (process.env.GITHUB_OAUTH_CLIENT_ID || "").trim();
  const clientSecret = (process.env.GITHUB_OAUTH_CLIENT_SECRET || "").trim();
  return {
    clientId,
    clientSecret,
    configured: Boolean(clientId && clientSecret),
  };
}

export function signStateToken(nonce: string, exp: number): string {
  const payload = `${nonce}.${exp}`;
  const sig = crypto
    .createHmac("sha256", getSessionSecretKey())
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyStateToken(state: string): boolean {
  const parts = state.split(".");
  if (parts.length !== 3) return false;
  const [nonce, expStr, sig] = parts;
  if (!nonce || !expStr || !sig) return false;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Date.now() > exp) return false;
  const expected = signStateToken(nonce, exp);
  const a = Buffer.from(state, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function sealGitHubSession(payload: SealedGitHubSessionPayload): string {
  const key = getSessionSecretKey();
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

export function unsealGitHubSession(token: string): SealedGitHubSessionPayload | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const iv = Buffer.from(parts[0], "base64url");
    const tag = Buffer.from(parts[1], "base64url");
    const encrypted = Buffer.from(parts[2], "base64url");
    const decipher = crypto.createDecipheriv("aes-256-gcm", getSessionSecretKey(), iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    const parsed = JSON.parse(decrypted.toString("utf8")) as SealedGitHubSessionPayload;
    if (
      !parsed ||
      typeof parsed.accessToken !== "string" ||
      !parsed.user?.login ||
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

export function resolveSessionFromNextRequest(req: NextRequest): SealedGitHubSessionPayload | null {
  const auth = req.headers.get("authorization") || "";
  if (auth.startsWith("Bearer ")) {
    const bearer = auth.slice(7).trim();
    const session = unsealGitHubSession(bearer);
    if (session) return session;
  }
  const cookieVal = req.cookies.get("fiitools_gh_session")?.value;
  if (cookieVal) {
    return unsealGitHubSession(cookieVal);
  }
  return null;
}

export function escapeJsonForInlineScript(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
}

export function validateRepoParams(owner: string, repo: string): boolean {
  return SAFE_OWNER_REGEX.test(owner) && SAFE_REPO_REGEX.test(repo) && repo !== "." && repo !== "..";
}

export function validateBranchParam(branch: string): boolean {
  return Boolean(branch) && SAFE_BRANCH_REGEX.test(branch) && !branch.includes("..");
}

export async function fetchGitHubArchiveSafe(
  archiveUrl: string,
  accessToken: string | null
): Promise<Response> {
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
