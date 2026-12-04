export type PlanId = "starter" | "pro" | "enterprise";

export interface SaasUser {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  provider: "google" | "github" | "email";
  githubLogin: string | null;
  githubConnected: boolean;
  role: "owner" | "user";
  isOwner: boolean;
  planId: PlanId;
  planName: string;
  maxZipMb: number;
  allowPrivateGithub: boolean;
  monthlyBuildUsed: number;
  monthlyBuildLimit: number;
  quotaResetAt: string;
  isBanned: boolean;
}

export interface AuthProvidersStatus {
  google: { configured: boolean; callbackUrl: string; clientId?: string | null };
  github: { configured: boolean; callbackUrl: string; clientId?: string | null };
  emailAuthEnabled?: boolean;
  emailOtpEnabled?: boolean;
  otpMailerProvider?: "gmail_smtp" | null;
  otpExpiresSeconds?: number;
  otpMaxPerWindow?: number;
  authRequiredForProduction: boolean;
}

export interface SaasPlanInfo {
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

export interface OwnerContactInfo {
  email: string;
  whatsapp: string;
  whatsappUrl: string;
  tiktok: string;
  tiktokUrl: string;
  instagram: string;
  instagramUrl: string;
}

export interface SaasInvoice {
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

export interface AdminUserRow {
  id: string;
  email: string;
  name: string;
  avatar_url: string | null;
  primary_provider: "google" | "github" | "email";
  github_login: string | null;
  role: "owner" | "user";
  plan_id: PlanId;
  monthly_build_limit: number;
  monthly_builds_used: number;
  is_banned: boolean;
  last_login_at: string;
  created_at: string;
}

export interface SecurityAuditRow {
  id: string;
  actor_email: string | null;
  action: string;
  ip_hash: string | null;
  severity: "info" | "warn" | "critical";
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface AdminOverviewResponse {
  summary: {
    totalUsers: number;
    proUsers: number;
    pendingInvoices: number;
    paidRevenueIdr: number;
    totalBuilds: number;
    successBuilds: number;
    activeBuilds: number;
    uptimeSeconds: number;
    activeRealtimeClients: number;
  };
  users: AdminUserRow[];
  invoices: SaasInvoice[];
  auditLogs: SecurityAuditRow[];
}
