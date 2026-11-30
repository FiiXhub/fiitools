import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  const ghToken = process.env.GITHUB_TOKEN || "";
  const ghOwner = process.env.GITHUB_OWNER || "";
  const ghRepo = process.env.GITHUB_REPO || "";

  return NextResponse.json({
    domain: "fiitools.web.id",
    supabaseConfigured: Boolean(url && serviceKey),
    supabaseRealtimeConfigured: Boolean(url && anonKey),
    githubActionsConfigured: Boolean(ghToken && ghOwner && ghRepo),
    publicSupabaseUrl: url && anonKey ? url : null,
    publicSupabaseAnonKey: url && anonKey ? anonKey : null,
  });
}
