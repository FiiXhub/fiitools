export type BuildStatus = "queued" | "building" | "success" | "failed";
export type BuildType = "debug" | "release";

export interface BuildRecord {
  id: string;
  user_id?: string | null;
  user_email?: string | null;
  source_type?: string;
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

export interface ConfigStatus {
  domain: string;
  supabaseConfigured: boolean;
  supabaseRealtimeConfigured: boolean;
  githubActionsConfigured: boolean;
  assetLinksConfigured?: boolean;
  publicSupabaseUrl: string | null;
  publicSupabaseAnonKey: string | null;
}

export interface BlueprintItem {
  id: string;
  title: string;
  filePath: string;
  category: "Supabase" | "GitHub Actions" | "Next.js API" | "Next.js UI" | "Deployment";
  content: string;
}
