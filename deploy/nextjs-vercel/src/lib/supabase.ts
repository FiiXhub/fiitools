import { createClient } from "@supabase/supabase-js";

export type BuildStatus = "queued" | "building" | "success" | "failed";
export type BuildType = "debug" | "release";

export interface BuildRecord {
  id: string;
  project_name: string;
  version_name: string;
  build_type: BuildType;
  input_file_path: string;
  output_apk_url: string | null;
  github_run_id: number | null;
  status: BuildStatus;
  error_log: string | null;
  created_at: string;
  updated_at: string;
}

export function getPublicSupabaseClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL dan NEXT_PUBLIC_SUPABASE_ANON_KEY wajib disetel.");
  }
  return createClient(url, anonKey);
}

export function getServiceSupabaseClient() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error("SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY wajib disetel di server.");
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
