import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { OWNER_ADMIN_EMAIL, hashPassword, verifyPassword } from "./security.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const LOCAL_SAAS_FILE = process.env.VERCEL
  ? path.join(os.tmpdir(), "fiitools-data", "saas-store.json")
  : path.resolve(__dirname, "..", ".data", "saas-store.json");

export type PlanId = "starter" | "pro" | "enterprise";

export interface SaasPlan {
  id: PlanId;
  name: string;
  price_idr: number;
  monthly_build_limit: number;
  max_zip_mb: number;
  allow_private_github: boolean;
  allow_release_signing: boolean;
  priority_queue: boolean;
  tagline: string;
}

export const SAAS_PLANS: SaasPlan[] = [
  {
    id: "starter",
    name: "Starter (Gratis)",
    price_idr: 0,
    monthly_build_limit: 5,
    max_zip_mb: 50,
    allow_private_github: false,
    allow_release_signing: true,
    priority_queue: false,
    tagline: "Untuk uji coba proyek HTML, URL Live, & repo publik",
  },
  {
    id: "pro",
    name: "Pro Developer",
    price_idr: 99000,
    monthly_build_limit: 100,
    max_zip_mb: 200,
    allow_private_github: true,
    allow_release_signing: true,
    priority_queue: true,
    tagline: "Untuk developer aktif dengan GitHub Private & auto-build Node 22",
  },
  {
    id: "enterprise",
    name: "Studio Enterprise",
    price_idr: 299000,
    monthly_build_limit: 10000,
    max_zip_mb: 250,
    allow_private_github: true,
    allow_release_signing: true,
    priority_queue: true,
    tagline: "Untuk agensi & tim produksi APK skala besar tanpa batas wajar",
  },
];

export interface SaasUserRecord {
  id: string;
  email: string;
  name: string;
  avatar_url: string | null;
  primary_provider: "google" | "github" | "email";
  github_login: string | null;
  password_hash?: string | null;
  role: "owner" | "user";
  plan_id: PlanId;
  subscription_status: "active" | "past_due" | "canceled";
  monthly_build_limit: number;
  monthly_builds_used: number;
  quota_reset_at: string;
  is_banned: boolean;
  last_login_at: string;
  created_at: string;
}

export interface SaasInvoiceRecord {
  id: string;
  user_id: string;
  user_email: string;
  plan_id: PlanId;
  amount_idr: number;
  payment_method: string;
  external_ref: string;
  status: "pending" | "paid" | "failed" | "expired";
  paid_at: string | null;
  created_at: string;
}

export interface SecurityAuditRecord {
  id: string;
  user_id: string | null;
  actor_email: string | null;
  action: string;
  ip_hash: string | null;
  user_agent: string | null;
  severity: "info" | "warn" | "critical";
  metadata: Record<string, unknown>;
  created_at: string;
}

export class OAuthAccountConflictError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 409) {
    super(message);
    this.name = "OAuthAccountConflictError";
    this.statusCode = statusCode;
  }
}

function maskEmailAddress(email: string): string {
  const parts = email.trim().toLowerCase().split("@");
  if (parts.length !== 2) return "***";
  const [local, domain] = parts;
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}

interface LocalOAuthLink {
  provider: "google" | "github";
  providerSubject: string;
  userId: string;
}

interface LocalDeviceClaim {
  deviceHash: string;
  ipHash: string;
  userId: string;
  emailMasked: string;
  createdAt: string;
}

interface LocalSaasStore {
  users: SaasUserRecord[];
  invoices: SaasInvoiceRecord[];
  auditLogs: SecurityAuditRecord[];
  oauthLinks: LocalOAuthLink[];
  deviceClaims: LocalDeviceClaim[];
}

function getSupabaseClient(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function nextMonthResetIso(): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0)).toISOString();
}

function readLocalStore(): LocalSaasStore {
  try {
    if (!fs.existsSync(LOCAL_SAAS_FILE)) {
      return { users: [], invoices: [], auditLogs: [], oauthLinks: [], deviceClaims: [] };
    }
    const parsed = JSON.parse(fs.readFileSync(LOCAL_SAAS_FILE, "utf8")) as Partial<LocalSaasStore>;
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      invoices: Array.isArray(parsed.invoices) ? parsed.invoices : [],
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
      oauthLinks: Array.isArray(parsed.oauthLinks) ? parsed.oauthLinks : [],
      deviceClaims: Array.isArray(parsed.deviceClaims) ? parsed.deviceClaims : [],
    };
  } catch {
    return { users: [], invoices: [], auditLogs: [], oauthLinks: [], deviceClaims: [] };
  }
}

function writeLocalStore(data: LocalSaasStore) {
  try {
    fs.mkdirSync(path.dirname(LOCAL_SAAS_FILE), { recursive: true });
    fs.writeFileSync(LOCAL_SAAS_FILE, JSON.stringify(data, null, 2), "utf8");
  } catch {
    // Read-only filesystem fallback
  }
}

export function getPlanById(planId: string): SaasPlan {
  return SAAS_PLANS.find((p) => p.id === planId) || SAAS_PLANS[0];
}

export async function upsertOAuthUser(input: {
  email: string;
  name: string;
  avatarUrl: string | null;
  provider: "google" | "github";
  providerSubject: string;
  githubLogin?: string | null;
  deviceHash?: string | null;
  ipHash?: string | null;
  isNewDevice?: boolean;
}): Promise<SaasUserRecord> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const isOwner = normalizedEmail === OWNER_ADMIN_EMAIL;
  const now = new Date().toISOString();
  const supabase = getSupabaseClient();

  if (supabase) {
    let existing: SaasUserRecord | null = null;

    // 1. Check verified provider identity link first (handles GitHub primary email changes)
    try {
      const { data: linkedIdentity } = await supabase
        .from("oauth_identities")
        .select("user_id")
        .eq("provider", input.provider)
        .eq("provider_subject", input.providerSubject)
        .maybeSingle();

      if (linkedIdentity?.user_id) {
        const { data: linkedUser } = await supabase
          .from("users")
          .select("*")
          .eq("id", linkedIdentity.user_id)
          .maybeSingle();
        if (linkedUser) {
          existing = linkedUser as SaasUserRecord;
        }
      }
    } catch {
      // Fallback to email lookup below
    }

    // 2. Fallback to case-insensitive email match
    if (!existing) {
      const { data: emailMatch, error: fetchErr } = await supabase
        .from("users")
        .select("*")
        .ilike("email", normalizedEmail)
        .maybeSingle();

      if (fetchErr) {
        throw new Error(`Supabase users query error: ${fetchErr.message}`);
      }
      if (emailMatch) {
        existing = emailMatch as SaasUserRecord;
      }
    }

    if (existing) {
      const updates: Record<string, unknown> = {
        name: input.name || existing.name,
        avatar_url: input.avatarUrl || existing.avatar_url,
        last_login_at: now,
        role: isOwner ? "owner" : existing.role,
      };
      if (isOwner && existing.plan_id !== "enterprise") {
        updates.plan_id = "enterprise";
        updates.monthly_build_limit = 10000;
      }
      if (input.githubLogin) {
        updates.github_login = input.githubLogin;
      }
      const { data: updated, error } = await supabase
        .from("users")
        .update(updates)
        .eq("id", existing.id)
        .select("*")
        .single();
      if (error || !updated) {
        throw new Error(error?.message || "Gagal memperbarui akun SaaS.");
      }

      try {
        await supabase.from("oauth_identities").upsert(
          {
            user_id: updated.id,
            provider: input.provider,
            provider_subject: input.providerSubject,
            email: normalizedEmail,
            handle: input.githubLogin || null,
          },
          { onConflict: "provider,provider_subject" }
        );
      } catch {
        // Non-fatal identity link log
      }

      return updated as SaasUserRecord;
    }

    // 3. Anti-abuse check before minting a brand new free Starter account
    if (!isOwner && (input.deviceHash || input.ipHash)) {
      try {
        const { data: claims } = await supabase
          .from("audit_logs")
          .select("user_id, actor_email, ip_hash, metadata, created_at")
          .eq("action", "auth.register.device_claim")
          .order("created_at", { ascending: false })
          .limit(200);

        const list = Array.isArray(claims) ? claims : [];
        const matchedDeviceClaim = input.deviceHash
          ? list.find((c) => {
              const meta = (c.metadata || {}) as Record<string, unknown>;
              return meta.deviceHash === input.deviceHash && c.user_id;
            })
          : null;

        if (matchedDeviceClaim) {
          const meta = (matchedDeviceClaim.metadata || {}) as Record<string, unknown>;
          const hint =
            typeof meta.emailMasked === "string"
              ? meta.emailMasked
              : matchedDeviceClaim.actor_email
              ? maskEmailAddress(String(matchedDeviceClaim.actor_email))
              : "akun lain";

          await recordAuditLog({
            actorEmail: normalizedEmail,
            action: "auth.anti_abuse.duplicate_starter",
            ipHash: input.ipHash || null,
            severity: "warn",
            metadata: {
              reason: "device_already_registered",
              existingUserId: matchedDeviceClaim.user_id,
              provider: input.provider,
            },
          });

          throw new OAuthAccountConflictError(
            `Pendaftaran akun Starter baru ditolak: perangkat/browser ini sudah terhubung dengan akun ${hint}. Satu perangkat hanya diizinkan memiliki 1 akun Starter gratis. Masuk kembali menggunakan akun awal Anda.`,
            409
          );
        }

        if (input.ipHash) {
          const cutoff24h = Date.now() - 24 * 60 * 60 * 1000;
          const cutoffCooldown = Date.now() - 30 * 60 * 1000;
          const sameIpRecent = list.filter(
            (c) =>
              c.ip_hash === input.ipHash &&
              new Date(String(c.created_at || 0)).getTime() >= cutoff24h
          );
          const recentImmediate =
            Boolean(input.isNewDevice) &&
            sameIpRecent.some(
              (c) => new Date(String(c.created_at || 0)).getTime() >= cutoffCooldown
            );

          if (sameIpRecent.length >= 2 || recentImmediate) {
            await recordAuditLog({
              actorEmail: normalizedEmail,
              action: "auth.anti_abuse.duplicate_starter",
              ipHash: input.ipHash,
              severity: "warn",
              metadata: {
                reason: "ip_starter_cooldown",
                recentCount: sameIpRecent.length,
                provider: input.provider,
              },
            });

            throw new OAuthAccountConflictError(
              "Pendaftaran akun Starter berulang dari jaringan yang sama terdeteksi. Gunakan akun FiiTools yang sudah Anda miliki terlebih dahulu.",
              409
            );
          }
        }
      } catch (err) {
        if (err instanceof OAuthAccountConflictError) {
          throw err;
        }
        // Fail open only if audit_logs query itself failed unexpectedly
      }
    }

    const defaultPlan = getPlanById(isOwner ? "enterprise" : "starter");
    const { data: created, error: createErr } = await supabase
      .from("users")
      .insert({
        email: normalizedEmail,
        name: input.name || normalizedEmail.split("@")[0],
        avatar_url: input.avatarUrl,
        primary_provider: input.provider,
        github_login: input.githubLogin || null,
        role: isOwner ? "owner" : "user",
        plan_id: defaultPlan.id,
        subscription_status: "active",
        monthly_build_limit: defaultPlan.monthly_build_limit,
        monthly_builds_used: 0,
        quota_reset_at: nextMonthResetIso(),
        is_banned: false,
        last_login_at: now,
      })
      .select("*")
      .single();

    if (createErr || !created) {
      throw new Error(createErr?.message || "Gagal mendaftarkan pengguna SaaS.");
    }

    try {
      await supabase.from("oauth_identities").upsert(
        {
          user_id: created.id,
          provider: input.provider,
          provider_subject: input.providerSubject,
          email: normalizedEmail,
          handle: input.githubLogin || null,
        },
        { onConflict: "provider,provider_subject" }
      );
    } catch {
      // Non-fatal identity link log
    }

    if (!isOwner && (input.deviceHash || input.ipHash)) {
      await recordAuditLog({
        userId: created.id,
        actorEmail: normalizedEmail,
        action: "auth.register.device_claim",
        ipHash: input.ipHash || null,
        severity: "info",
        metadata: {
          deviceHash: input.deviceHash || null,
          emailMasked: maskEmailAddress(normalizedEmail),
          provider: input.provider,
        },
      });
    }

    return created as SaasUserRecord;
  }

  // Local store fallback
  const store = readLocalStore();
  let idx = -1;
  const linked = store.oauthLinks.find(
    (l) => l.provider === input.provider && l.providerSubject === input.providerSubject
  );
  if (linked) {
    idx = store.users.findIndex((u) => u.id === linked.userId);
  }
  if (idx === -1) {
    idx = store.users.findIndex((u) => u.email.toLowerCase() === normalizedEmail);
  }

  if (idx >= 0) {
    const existing = store.users[idx];
    const updated: SaasUserRecord = {
      ...existing,
      name: input.name || existing.name,
      avatar_url: input.avatarUrl || existing.avatar_url,
      github_login: input.githubLogin || existing.github_login,
      role: isOwner ? "owner" : existing.role,
      plan_id: isOwner ? "enterprise" : existing.plan_id,
      monthly_build_limit: isOwner ? 10000 : existing.monthly_build_limit,
      last_login_at: now,
    };
    store.users[idx] = updated;
    if (
      !store.oauthLinks.some(
        (l) => l.provider === input.provider && l.providerSubject === input.providerSubject
      )
    ) {
      store.oauthLinks.push({
        provider: input.provider,
        providerSubject: input.providerSubject,
        userId: updated.id,
      });
    }
    writeLocalStore(store);
    return updated;
  }

  // Local store anti-abuse duplicate Starter registration guard
  if (!isOwner && (input.deviceHash || input.ipHash)) {
    const existingDeviceClaim = input.deviceHash
      ? store.deviceClaims.find((c) => c.deviceHash === input.deviceHash)
      : undefined;
    if (existingDeviceClaim) {
      await recordAuditLog({
        actorEmail: normalizedEmail,
        action: "auth.anti_abuse.duplicate_starter",
        ipHash: input.ipHash || null,
        severity: "warn",
        metadata: {
          reason: "device_already_registered",
          existingUserId: existingDeviceClaim.userId,
          provider: input.provider,
        },
      });
      throw new OAuthAccountConflictError(
        `Pendaftaran akun Starter baru ditolak: perangkat/browser ini sudah terhubung dengan akun ${existingDeviceClaim.emailMasked}. Satu perangkat hanya diizinkan memiliki 1 akun Starter gratis. Masuk kembali menggunakan akun awal Anda.`,
        409
      );
    }

    if (input.ipHash) {
      const cutoff24h = Date.now() - 24 * 60 * 60 * 1000;
      const cutoffCooldown = Date.now() - 30 * 60 * 1000;
      const sameIpRecent = store.deviceClaims.filter(
        (c) => c.ipHash === input.ipHash && new Date(c.createdAt).getTime() >= cutoff24h
      );
      const recentImmediate =
        Boolean(input.isNewDevice) &&
        sameIpRecent.some((c) => new Date(c.createdAt).getTime() >= cutoffCooldown);
      if (sameIpRecent.length >= 2 || recentImmediate) {
        await recordAuditLog({
          actorEmail: normalizedEmail,
          action: "auth.anti_abuse.duplicate_starter",
          ipHash: input.ipHash,
          severity: "warn",
          metadata: {
            reason: "ip_starter_cooldown",
            recentCount: sameIpRecent.length,
            provider: input.provider,
          },
        });
        throw new OAuthAccountConflictError(
          "Pendaftaran akun Starter berulang dari jaringan yang sama terdeteksi. Gunakan akun FiiTools yang sudah Anda miliki terlebih dahulu.",
          409
        );
      }
    }
  }

  const defaultPlan = getPlanById(isOwner ? "enterprise" : "starter");
  const created: SaasUserRecord = {
    id: crypto.randomUUID(),
    email: normalizedEmail,
    name: input.name || normalizedEmail.split("@")[0],
    avatar_url: input.avatarUrl,
    primary_provider: input.provider,
    github_login: input.githubLogin || null,
    role: isOwner ? "owner" : "user",
    plan_id: defaultPlan.id,
    subscription_status: "active",
    monthly_build_limit: defaultPlan.monthly_build_limit,
    monthly_builds_used: 0,
    quota_reset_at: nextMonthResetIso(),
    is_banned: false,
    last_login_at: now,
    created_at: now,
  };
  store.users.unshift(created);
  store.oauthLinks.push({
    provider: input.provider,
    providerSubject: input.providerSubject,
    userId: created.id,
  });
  if (!isOwner && (input.deviceHash || input.ipHash)) {
    store.deviceClaims.unshift({
      deviceHash: input.deviceHash || "",
      ipHash: input.ipHash || "",
      userId: created.id,
      emailMasked: maskEmailAddress(normalizedEmail),
      createdAt: now,
    });
  }
  writeLocalStore(store);
  return created;
}

export async function registerEmailUser(input: {
  email: string;
  name: string;
  password: string;
}): Promise<SaasUserRecord> {
  const normalizedEmail = input.email.trim().toLowerCase();
  if (normalizedEmail === OWNER_ADMIN_EMAIL) {
    throw new Error(
      `Akun Owner (${OWNER_ADMIN_EMAIL}) dilindungi dan hanya dapat masuk melalui Google OAuth terverifikasi.`
    );
  }
  const cleanName = input.name.trim().slice(0, 64);
  const passwordHash = hashPassword(input.password);
  const now = new Date().toISOString();
  const starter = getPlanById("starter");
  const supabase = getSupabaseClient();

  if (supabase) {
    const { data: existing } = await supabase
      .from("users")
      .select("id")
      .ilike("email", normalizedEmail)
      .maybeSingle();
    if (existing) {
      throw new Error("Email ini sudah terdaftar. Silakan masuk atau gunakan Google/GitHub.");
    }

    const { data: created, error } = await supabase
      .from("users")
      .insert({
        email: normalizedEmail,
        name: cleanName,
        avatar_url: null,
        primary_provider: "email",
        github_login: null,
        password_hash: passwordHash,
        role: "user",
        plan_id: starter.id,
        subscription_status: "active",
        monthly_build_limit: starter.monthly_build_limit,
        monthly_builds_used: 0,
        quota_reset_at: nextMonthResetIso(),
        is_banned: false,
        last_login_at: now,
      })
      .select("*")
      .single();

    if (error || !created) {
      throw new Error(error?.message || "Gagal mendaftarkan akun baru.");
    }
    return created as SaasUserRecord;
  }

  const store = readLocalStore();
  if (store.users.some((u) => u.email.toLowerCase() === normalizedEmail)) {
    throw new Error("Email ini sudah terdaftar. Silakan masuk atau gunakan Google/GitHub.");
  }

  const created: SaasUserRecord = {
    id: crypto.randomUUID(),
    email: normalizedEmail,
    name: cleanName,
    avatar_url: null,
    primary_provider: "email",
    github_login: null,
    password_hash: passwordHash,
    role: "user",
    plan_id: starter.id,
    subscription_status: "active",
    monthly_build_limit: starter.monthly_build_limit,
    monthly_builds_used: 0,
    quota_reset_at: nextMonthResetIso(),
    is_banned: false,
    last_login_at: now,
    created_at: now,
  };
  store.users.unshift(created);
  writeLocalStore(store);
  return created;
}

export async function authenticateEmailUser(input: {
  email: string;
  password: string;
}): Promise<SaasUserRecord | null> {
  const normalizedEmail = input.email.trim().toLowerCase();
  if (normalizedEmail === OWNER_ADMIN_EMAIL) {
    throw new Error(
      `Akun Owner (${OWNER_ADMIN_EMAIL}) wajib masuk menggunakan tombol Google OAuth terverifikasi.`
    );
  }

  const now = new Date().toISOString();
  const supabase = getSupabaseClient();
  if (supabase) {
    const { data: found } = await supabase
      .from("users")
      .select("*")
      .ilike("email", normalizedEmail)
      .maybeSingle();
    const rec = found as SaasUserRecord | null;
    if (!rec || !rec.password_hash || !verifyPassword(input.password, rec.password_hash)) {
      return null;
    }
    if (rec.is_banned) {
      throw new Error("Akun ini sedang dinonaktifkan oleh Owner.");
    }
    const { data: updated } = await supabase
      .from("users")
      .update({ last_login_at: now })
      .eq("id", rec.id)
      .select("*")
      .single();
    return (updated as SaasUserRecord) || rec;
  }

  const store = readLocalStore();
  const idx = store.users.findIndex((u) => u.email.toLowerCase() === normalizedEmail);
  if (idx === -1) return null;
  const rec = store.users[idx];
  if (!rec.password_hash || !verifyPassword(input.password, rec.password_hash)) {
    return null;
  }
  if (rec.is_banned) {
    throw new Error("Akun ini sedang dinonaktifkan oleh Owner.");
  }
  store.users[idx] = { ...rec, last_login_at: now };
  writeLocalStore(store);
  return store.users[idx];
}

export async function getUserById(userId: string): Promise<SaasUserRecord | null> {
  const supabase = getSupabaseClient();
  if (supabase) {
    try {
      const { data, error } = await supabase.from("users").select("*").eq("id", userId).maybeSingle();
      if (!error && data) return data as SaasUserRecord;
    } catch {
      // Supabase unavailable or table missing
    }
  }
  const store = readLocalStore();
  return store.users.find((u) => u.id === userId) || null;
}

const pendingQuotaBuilds = new Set<string>();
const chargedQuotaBuilds = new Set<string>();

export async function checkBuildQuotaEligibility(
  userId: string,
  activeBuildsCount = 0
): Promise<{
  allowed: boolean;
  reason?: string;
  user?: SaasUserRecord;
}> {
  const user = await getUserById(userId);
  if (!user) {
    return { allowed: false, reason: "Akun pengguna tidak ditemukan." };
  }
  if (user.is_banned) {
    return { allowed: false, reason: "Akun ini sedang dinonaktifkan oleh Owner." };
  }

  const now = new Date();
  let used = user.monthly_builds_used;
  let resetAt = user.quota_reset_at;
  let periodRolledOver = false;
  if (now.getTime() > new Date(resetAt).getTime()) {
    used = 0;
    resetAt = nextMonthResetIso();
    periodRolledOver = true;
  }

  if (periodRolledOver) {
    const supabase = getSupabaseClient();
    if (supabase) {
      await supabase
        .from("users")
        .update({ monthly_builds_used: 0, quota_reset_at: resetAt })
        .eq("id", user.id);
    } else {
      const store = readLocalStore();
      const idx = store.users.findIndex((u) => u.id === user.id);
      if (idx >= 0) {
        store.users[idx] = {
          ...store.users[idx],
          monthly_builds_used: 0,
          quota_reset_at: resetAt,
        };
        writeLocalStore(store);
      }
    }
  }

  const projectedUsed = used + Math.max(0, activeBuildsCount);
  if (user.role !== "owner" && projectedUsed >= user.monthly_build_limit) {
    const activeNote =
      activeBuildsCount > 0 && used < user.monthly_build_limit
        ? ` (${activeBuildsCount} build sedang berjalan di antrean)`
        : "";
    return {
      allowed: false,
      reason: `Kuota build bulanan paket ${user.plan_id.toUpperCase()} (${user.monthly_build_limit} build) telah mencapai batas${activeNote}. Upgrade paket di menu Paket & Kuota atau tunggu antrean selesai.`,
      user: { ...user, monthly_builds_used: used, quota_reset_at: resetAt },
    };
  }

  return {
    allowed: true,
    user: { ...user, monthly_builds_used: used, quota_reset_at: resetAt },
  };
}

export async function markBuildQuotaPending(
  userId: string,
  buildId: string
): Promise<void> {
  if (!userId || !buildId) return;
  pendingQuotaBuilds.add(buildId);
  await recordAuditLog({
    userId,
    action: "quota.pending",
    severity: "info",
    metadata: { buildId },
  });
}

async function hasAuditBuildAction(
  action: "quota.pending" | "quota.charged",
  buildId: string
): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (supabase) {
    try {
      const { data } = await supabase
        .from("audit_logs")
        .select("id")
        .eq("action", action)
        .filter("metadata->>buildId", "eq", buildId)
        .limit(1);
      if (Array.isArray(data) && data.length > 0) {
        return true;
      }
    } catch {
      // Fallback below
    }
    return false;
  }
  const store = readLocalStore();
  return store.auditLogs.some(
    (entry) => entry.action === action && entry.metadata?.buildId === buildId
  );
}

export async function chargeQuotaForSuccessfulBuild(
  userId: string,
  buildId: string,
  options?: { requirePending?: boolean }
): Promise<{
  charged: boolean;
  user: SaasUserRecord | null;
}> {
  if (!userId || !buildId) {
    return { charged: false, user: null };
  }

  if (chargedQuotaBuilds.has(buildId)) {
    return { charged: false, user: await getUserById(userId) };
  }

  const alreadyCharged = await hasAuditBuildAction("quota.charged", buildId);
  if (alreadyCharged) {
    chargedQuotaBuilds.add(buildId);
    pendingQuotaBuilds.delete(buildId);
    return { charged: false, user: await getUserById(userId) };
  }

  if (options?.requirePending && !pendingQuotaBuilds.has(buildId)) {
    const hasPending = await hasAuditBuildAction("quota.pending", buildId);
    if (!hasPending) {
      return { charged: false, user: await getUserById(userId) };
    }
  }

  const user = await getUserById(userId);
  if (!user) {
    return { charged: false, user: null };
  }

  chargedQuotaBuilds.add(buildId);
  pendingQuotaBuilds.delete(buildId);

  if (user.role === "owner") {
    await recordAuditLog({
      userId: user.id,
      actorEmail: user.email,
      action: "quota.charged",
      severity: "info",
      metadata: { buildId, ownerExempt: true },
    });
    return { charged: false, user };
  }

  const now = new Date();
  let used = user.monthly_builds_used;
  let resetAt = user.quota_reset_at;
  if (now.getTime() > new Date(resetAt).getTime()) {
    used = 0;
    resetAt = nextMonthResetIso();
  }
  const nextUsed = used + 1;

  let updatedUser: SaasUserRecord = {
    ...user,
    monthly_builds_used: nextUsed,
    quota_reset_at: resetAt,
  };

  const supabase = getSupabaseClient();
  if (supabase) {
    const { data: updated } = await supabase
      .from("users")
      .update({ monthly_builds_used: nextUsed, quota_reset_at: resetAt })
      .eq("id", user.id)
      .select("*")
      .single();
    if (updated) {
      updatedUser = updated as SaasUserRecord;
    }
  } else {
    const store = readLocalStore();
    const idx = store.users.findIndex((u) => u.id === user.id);
    if (idx >= 0) {
      store.users[idx] = updatedUser;
      writeLocalStore(store);
    }
  }

  await recordAuditLog({
    userId: user.id,
    actorEmail: user.email,
    action: "quota.charged",
    severity: "info",
    metadata: { buildId, monthlyBuildsUsed: nextUsed },
  });

  return { charged: true, user: updatedUser };
}

export async function reconcilePendingSuccessfulBuildsQuota(
  builds: Array<{ id: string; user_id?: string | null; status: string }>
): Promise<string[]> {
  const chargedUserIds = new Set<string>();
  for (const b of builds) {
    if (b.status !== "success" || !b.user_id) continue;
    if (chargedQuotaBuilds.has(b.id)) continue;
    const res = await chargeQuotaForSuccessfulBuild(b.user_id, b.id, {
      requirePending: true,
    });
    if (res.charged && res.user) {
      chargedUserIds.add(res.user.id);
    }
  }
  return Array.from(chargedUserIds);
}

export async function checkAndConsumeBuildQuota(userId: string): Promise<{
  allowed: boolean;
  reason?: string;
  user?: SaasUserRecord;
}> {
  return checkBuildQuotaEligibility(userId, 0);
}

export async function refundBuildQuota(_userId: string): Promise<void> {
  // No-op: quota is deducted strictly upon build success.
}

export async function listAllUsers(): Promise<SaasUserRecord[]> {
  const supabase = getSupabaseClient();
  if (supabase) {
    const { data } = await supabase
      .from("users")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200);
    return (data as SaasUserRecord[]) || [];
  }
  return readLocalStore().users;
}

export async function updateUserPlanByOwner(
  targetUserId: string,
  planId: PlanId
): Promise<SaasUserRecord | null> {
  const plan = getPlanById(planId);
  const supabase = getSupabaseClient();
  if (supabase) {
    const { data } = await supabase
      .from("users")
      .update({
        plan_id: plan.id,
        monthly_build_limit: plan.monthly_build_limit,
        subscription_status: "active",
      })
      .eq("id", targetUserId)
      .select("*")
      .maybeSingle();
    return (data as SaasUserRecord) || null;
  }

  const store = readLocalStore();
  const idx = store.users.findIndex((u) => u.id === targetUserId);
  if (idx === -1) return null;
  store.users[idx] = {
    ...store.users[idx],
    plan_id: plan.id,
    monthly_build_limit: plan.monthly_build_limit,
    subscription_status: "active",
  };
  writeLocalStore(store);
  return store.users[idx];
}

export async function toggleUserBanByOwner(
  targetUserId: string
): Promise<SaasUserRecord | null> {
  const user = await getUserById(targetUserId);
  if (!user || user.role === "owner") return null;
  const nextBanned = !user.is_banned;

  const supabase = getSupabaseClient();
  if (supabase) {
    const { data } = await supabase
      .from("users")
      .update({ is_banned: nextBanned })
      .eq("id", targetUserId)
      .select("*")
      .maybeSingle();
    return (data as SaasUserRecord) || null;
  }

  const store = readLocalStore();
  const idx = store.users.findIndex((u) => u.id === targetUserId);
  if (idx === -1) return null;
  store.users[idx] = { ...store.users[idx], is_banned: nextBanned };
  writeLocalStore(store);
  return store.users[idx];
}

export async function createCheckoutInvoice(input: {
  user: SaasUserRecord;
  planId: PlanId;
  paymentMethod: string;
}): Promise<SaasInvoiceRecord> {
  const plan = getPlanById(input.planId);
  if (plan.id === "starter") {
    throw new Error("Paket Starter sudah gratis tanpa invoice.");
  }

  const ref = `FII-${Date.now().toString(36).toUpperCase()}-${crypto
    .randomBytes(3)
    .toString("hex")
    .toUpperCase()}`;

  const now = new Date().toISOString();
  const supabase = getSupabaseClient();

  if (supabase) {
    const { data, error } = await supabase
      .from("invoices")
      .insert({
        user_id: input.user.id,
        user_email: input.user.email,
        plan_id: plan.id,
        amount_idr: plan.price_idr,
        payment_method: input.paymentMethod.slice(0, 64) || "QRIS / Transfer Bank",
        external_ref: ref,
        status: "pending",
      })
      .select("*")
      .single();
    if (error || !data) {
      throw new Error(error?.message || "Gagal membuat invoice upgrade.");
    }
    return data as SaasInvoiceRecord;
  }

  const store = readLocalStore();
  const invoice: SaasInvoiceRecord = {
    id: crypto.randomUUID(),
    user_id: input.user.id,
    user_email: input.user.email,
    plan_id: plan.id,
    amount_idr: plan.price_idr,
    payment_method: input.paymentMethod.slice(0, 64) || "QRIS / Transfer Bank",
    external_ref: ref,
    status: "pending",
    paid_at: null,
    created_at: now,
  };
  store.invoices.unshift(invoice);
  writeLocalStore(store);
  return invoice;
}

export async function listInvoicesForUser(userId: string): Promise<SaasInvoiceRecord[]> {
  const supabase = getSupabaseClient();
  if (supabase) {
    const { data } = await supabase
      .from("invoices")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(50);
    return (data as SaasInvoiceRecord[]) || [];
  }
  return readLocalStore().invoices.filter((inv) => inv.user_id === userId);
}

export async function listAllInvoices(): Promise<SaasInvoiceRecord[]> {
  const supabase = getSupabaseClient();
  if (supabase) {
    const { data } = await supabase
      .from("invoices")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100);
    return (data as SaasInvoiceRecord[]) || [];
  }
  return readLocalStore().invoices;
}

export async function markInvoicePaidByOwner(
  invoiceId: string
): Promise<{ invoice: SaasInvoiceRecord; user: SaasUserRecord | null } | null> {
  const now = new Date().toISOString();
  const supabase = getSupabaseClient();

  if (supabase) {
    const { data: inv } = await supabase
      .from("invoices")
      .select("*")
      .eq("id", invoiceId)
      .maybeSingle();
    if (!inv) return null;

    const { data: updatedInv } = await supabase
      .from("invoices")
      .update({ status: "paid", paid_at: now })
      .eq("id", invoiceId)
      .select("*")
      .single();

    const updatedUser = await updateUserPlanByOwner(inv.user_id, inv.plan_id as PlanId);
    return {
      invoice: (updatedInv as SaasInvoiceRecord) || (inv as SaasInvoiceRecord),
      user: updatedUser,
    };
  }

  const store = readLocalStore();
  const idx = store.invoices.findIndex((i) => i.id === invoiceId);
  if (idx === -1) return null;
  store.invoices[idx] = { ...store.invoices[idx], status: "paid", paid_at: now };
  writeLocalStore(store);
  const updatedUser = await updateUserPlanByOwner(
    store.invoices[idx].user_id,
    store.invoices[idx].plan_id
  );
  return { invoice: store.invoices[idx], user: updatedUser };
}

export async function resetUserQuotaByOwner(
  targetUserId: string
): Promise<SaasUserRecord | null> {
  const nextReset = nextMonthResetIso();
  const supabase = getSupabaseClient();
  if (supabase) {
    const { data } = await supabase
      .from("users")
      .update({ monthly_builds_used: 0, quota_reset_at: nextReset })
      .eq("id", targetUserId)
      .select("*")
      .maybeSingle();
    return (data as SaasUserRecord) || null;
  }

  const store = readLocalStore();
  const idx = store.users.findIndex((u) => u.id === targetUserId);
  if (idx === -1) return null;
  store.users[idx] = {
    ...store.users[idx],
    monthly_builds_used: 0,
    quota_reset_at: nextReset,
  };
  writeLocalStore(store);
  return store.users[idx];
}

export async function cancelInvoiceByActor(input: {
  invoiceId: string;
  actorUserId: string;
  isOwner: boolean;
}): Promise<SaasInvoiceRecord | null> {
  const supabase = getSupabaseClient();
  if (supabase) {
    const { data: inv } = await supabase
      .from("invoices")
      .select("*")
      .eq("id", input.invoiceId)
      .maybeSingle();
    if (!inv) return null;
    if (!input.isOwner && inv.user_id !== input.actorUserId) {
      return null;
    }
    if (inv.status !== "pending") {
      throw new Error("Hanya invoice berstatus pending yang dapat dibatalkan.");
    }
    const { data: updated } = await supabase
      .from("invoices")
      .update({ status: "expired" })
      .eq("id", input.invoiceId)
      .select("*")
      .single();
    return (updated as SaasInvoiceRecord) || null;
  }

  const store = readLocalStore();
  const idx = store.invoices.findIndex((i) => i.id === input.invoiceId);
  if (idx === -1) return null;
  const inv = store.invoices[idx];
  if (!input.isOwner && inv.user_id !== input.actorUserId) {
    return null;
  }
  if (inv.status !== "pending") {
    throw new Error("Hanya invoice berstatus pending yang dapat dibatalkan.");
  }
  store.invoices[idx] = { ...inv, status: "expired" };
  writeLocalStore(store);
  return store.invoices[idx];
}

export async function isDeviceOrIpBlockedForNewStarter(input: {
  email: string;
  deviceHash?: string | null;
  ipHash?: string | null;
  isNewDevice?: boolean;
}): Promise<void> {
  const normalizedEmail = input.email.trim().toLowerCase();
  if (normalizedEmail === OWNER_ADMIN_EMAIL) return;
  const supabase = getSupabaseClient();
  if (supabase) {
    const { data: claims } = await supabase
      .from("audit_logs")
      .select("user_id, actor_email, ip_hash, metadata, created_at")
      .eq("action", "auth.register.device_claim")
      .order("created_at", { ascending: false })
      .limit(200);
    const list = Array.isArray(claims) ? claims : [];
    const matched = input.deviceHash
      ? list.find((c) => {
          const meta = (c.metadata || {}) as Record<string, unknown>;
          return meta.deviceHash === input.deviceHash && c.user_id;
        })
      : null;
    if (matched) {
      const meta = (matched.metadata || {}) as Record<string, unknown>;
      const hint =
        typeof meta.emailMasked === "string"
          ? meta.emailMasked
          : matched.actor_email
          ? maskEmailAddress(String(matched.actor_email))
          : "akun lain";
      throw new OAuthAccountConflictError(
        `Pendaftaran akun Starter baru ditolak: browser ini sudah terhubung dengan akun ${hint}. Gunakan akun tersebut untuk masuk.`,
        409
      );
    }
    return;
  }

  const store = readLocalStore();
  if (input.deviceHash) {
    const existingClaim = store.deviceClaims.find((c) => c.deviceHash === input.deviceHash);
    if (existingClaim) {
      throw new OAuthAccountConflictError(
        `Pendaftaran akun Starter baru ditolak: browser ini sudah terhubung dengan akun ${existingClaim.emailMasked}. Gunakan akun tersebut untuk masuk.`,
        409
      );
    }
  }
}

export async function recordAuditLog(entry: {
  userId?: string | null;
  actorEmail?: string | null;
  action: string;
  ipHash?: string | null;
  userAgent?: string | null;
  severity?: "info" | "warn" | "critical";
  metadata?: Record<string, unknown>;
}) {
  const supabase = getSupabaseClient();
  const safeUa = (entry.userAgent || "").slice(0, 160) || null;
  const now = new Date().toISOString();

  if (supabase) {
    try {
      await supabase.from("audit_logs").insert({
        user_id: entry.userId || null,
        actor_email: entry.actorEmail || null,
        action: entry.action,
        ip_hash: entry.ipHash || null,
        user_agent: safeUa,
        severity: entry.severity || "info",
        metadata: entry.metadata || {},
      });
    } catch {
      // Best-effort audit logging
    }
    return;
  }

  const store = readLocalStore();
  const rec: SecurityAuditRecord = {
    id: crypto.randomUUID(),
    user_id: entry.userId || null,
    actor_email: entry.actorEmail || null,
    action: entry.action,
    ip_hash: entry.ipHash || null,
    user_agent: safeUa,
    severity: entry.severity || "info",
    metadata: entry.metadata || {},
    created_at: now,
  };
  store.auditLogs = [rec, ...store.auditLogs.slice(0, 199)];
  writeLocalStore(store);
}

export async function listAuditLogs(): Promise<SecurityAuditRecord[]> {
  const supabase = getSupabaseClient();
  if (supabase) {
    const { data } = await supabase
      .from("audit_logs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100);
    return (data as SecurityAuditRecord[]) || [];
  }
  return readLocalStore().auditLogs;
}
