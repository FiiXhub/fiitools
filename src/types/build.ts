export type BuildStatus = "queued" | "building" | "success" | "failed";
export type BuildType = "debug" | "release";
export type BuildSourceType =
  | "gradle_zip"
  | "web_url"
  | "web_github"
  | "web_html"
  | "web_zip"
  | "exe_zip"
  | "exe_web_url"
  | "exe_web_github"
  | "exe_web_html"
  | "exe_web_zip";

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

export function isExeBuild(
  build: Pick<BuildRecord, "source_type" | "input_file_path" | "output_apk_url">
): boolean {
  const st = (build.source_type || "").trim().toLowerCase();
  if (st.startsWith("exe_")) {
    return true;
  }
  const inputPath = (build.input_file_path || "").toLowerCase();
  if (
    inputPath.includes("-win-electron.zip") ||
    inputPath.includes("-win-portable") ||
    inputPath.includes("-exe-project.zip")
  ) {
    return true;
  }
  const outUrl = (build.output_apk_url || "").toLowerCase().split("?")[0];
  if (outUrl.endsWith(".exe")) {
    return true;
  }
  return false;
}

export function isWebToExeBuild(
  build: Pick<BuildRecord, "source_type" | "input_file_path">
): boolean {
  const st = (build.source_type || "").trim().toLowerCase();
  if (
    st === "exe_web_url" ||
    st === "exe_web_github" ||
    st === "exe_web_html" ||
    st === "exe_web_zip"
  ) {
    return true;
  }
  const inputPath = (build.input_file_path || "").toLowerCase();
  return inputPath.includes("-win-electron.zip");
}

export function isWebToApkBuild(
  build: Pick<BuildRecord, "source_type" | "input_file_path" | "output_apk_url">
): boolean {
  if (isExeBuild(build)) return false;
  const st = (build.source_type || "").trim().toLowerCase();
  if (
    st === "web_url" ||
    st === "web_github" ||
    st === "web_html" ||
    st === "web_zip" ||
    st === "url" ||
    st === "github" ||
    st === "html" ||
    st === "zip"
  ) {
    return true;
  }
  const inputPath = (build.input_file_path || "").toLowerCase();
  if (inputPath.includes("-android-webview.zip") || inputPath.includes("-android-webview.")) {
    return true;
  }
  return false;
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
