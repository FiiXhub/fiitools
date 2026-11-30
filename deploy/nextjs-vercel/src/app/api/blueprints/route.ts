import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";

export const dynamic = "force-dynamic";

function readIfExists(targetPath: string, fallback: string): string {
  try {
    if (fs.existsSync(targetPath)) {
      return fs.readFileSync(targetPath, "utf8");
    }
  } catch {
    // Ignore read errors in serverless bundle
  }
  return fallback;
}

export async function GET() {
  const cwd = process.cwd();
  const repoRoot = path.resolve(cwd, "../..");

  const items = [
    {
      id: "supabase-schema",
      title: "Skema SQL Supabase, RLS & Storage",
      filePath: "supabase/schema.sql",
      category: "Supabase",
      content: readIfExists(
        path.resolve(repoRoot, "supabase/schema.sql"),
        "-- Lihat berkas supabase/schema.sql pada repositori GitHub FiiTools."
      ),
    },
    {
      id: "supabase-cleanup-cron",
      title: "Jadwal PG Cron Pembersihan Artefak (> 7 Hari)",
      filePath: "supabase/cleanup_cron.sql",
      category: "Supabase",
      content: readIfExists(
        path.resolve(repoRoot, "supabase/cleanup_cron.sql"),
        "-- Lihat berkas supabase/cleanup_cron.sql pada repositori GitHub FiiTools."
      ),
    },
    {
      id: "github-workflow",
      title: "Workflow Runner Android APK",
      filePath: ".github/workflows/build-apk.yml",
      category: "GitHub Actions",
      content: readIfExists(
        path.resolve(repoRoot, ".github/workflows/build-apk.yml"),
        "# Lihat berkas .github/workflows/build-apk.yml pada repositori GitHub FiiTools."
      ),
    },
    {
      id: "api-upload-url",
      title: "API Route Signed Upload URL",
      filePath: "src/app/api/builds/upload-url/route.ts",
      category: "Next.js API",
      content: readIfExists(
        path.resolve(cwd, "src/app/api/builds/upload-url/route.ts"),
        "// Lihat berkas src/app/api/builds/upload-url/route.ts"
      ),
    },
    {
      id: "api-trigger",
      title: "API Route Trigger GitHub Actions",
      filePath: "src/app/api/builds/trigger/route.ts",
      category: "Next.js API",
      content: readIfExists(
        path.resolve(cwd, "src/app/api/builds/trigger/route.ts"),
        "// Lihat berkas src/app/api/builds/trigger/route.ts"
      ),
    },
    {
      id: "api-callback",
      title: "API Route Callback Webhook",
      filePath: "src/app/api/builds/callback/route.ts",
      category: "Next.js API",
      content: readIfExists(
        path.resolve(cwd, "src/app/api/builds/callback/route.ts"),
        "// Lihat berkas src/app/api/builds/callback/route.ts"
      ),
    },
    {
      id: "supabase-client",
      title: "Helper Client & Service Role Supabase",
      filePath: "src/lib/supabase.ts",
      category: "Next.js API",
      content: readIfExists(
        path.resolve(cwd, "src/lib/supabase.ts"),
        "// Lihat berkas src/lib/supabase.ts"
      ),
    },
    {
      id: "deployment-guide",
      title: "Panduan Vercel, Secrets & Domain fiitools.web.id",
      filePath: "DEPLOYMENT.md",
      category: "Deployment",
      content: readIfExists(
        path.resolve(cwd, "DEPLOYMENT.md"),
        "# Lihat berkas DEPLOYMENT.md pada repositori GitHub FiiTools."
      ),
    },
  ];

  return NextResponse.json({ blueprints: items });
}
