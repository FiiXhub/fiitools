import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { getServiceSupabaseClient } from "@/lib/supabase";

const APK_MARKER = "/storage/v1/object/public/apk-outputs/";

function safeCompareSecret(received: string, expected: string): boolean {
  const a = Buffer.from(received, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function POST(req: NextRequest) {
  const secret = process.env.BUILD_WEBHOOK_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "BUILD_WEBHOOK_SECRET belum dikonfigurasi." }, { status: 500 });
  }

  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

  if (!token || !safeCompareSecret(token, secret)) {
    return NextResponse.json({ error: "Unauthorized cleanup request." }, { status: 401 });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const rawDays = typeof body?.retention_days === "number" ? body.retention_days : 7;
    const retentionDays = Math.min(Math.max(Math.floor(rawDays), 1), 365);

    const cutoffIso = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString();
    const staleInputCutoffMs = Date.now() - 2 * 60 * 60 * 1000;

    const supabase = getServiceSupabaseClient();

    // 1. Hapus file APK di bucket apk-outputs yang lebih tua dari retentionDays
    const { data: expiredBuilds, error: fetchError } = await supabase
      .from("builds")
      .select("id, output_apk_url")
      .not("output_apk_url", "is", null)
      .lt("created_at", cutoffIso)
      .limit(200);

    if (fetchError) {
      return NextResponse.json({ error: fetchError.message }, { status: 500 });
    }

    const apkPathsToDelete: string[] = [];
    const expiredIds: string[] = [];

    for (const row of expiredBuilds || []) {
      expiredIds.push(row.id);
      if (typeof row.output_apk_url === "string" && row.output_apk_url.includes(APK_MARKER)) {
        const objPath = decodeURIComponent(row.output_apk_url.split(APK_MARKER, 2)[1]);
        if (objPath && !objPath.includes("..")) {
          apkPathsToDelete.push(objPath);
        }
      }
    }

    let deletedApkCount = 0;
    if (apkPathsToDelete.length > 0) {
      const { error: removeErr } = await supabase.storage
        .from("apk-outputs")
        .remove(apkPathsToDelete);
      if (!removeErr) {
        deletedApkCount = apkPathsToDelete.length;
      }
    }

    if (expiredIds.length > 0) {
      await supabase
        .from("builds")
        .update({ output_apk_url: null })
        .in("id", expiredIds);
    }

    // 2. Hapus unggahan sementara yatim di bucket build-inputs (> 2 jam)
    let deletedInputsCount = 0;
    const { data: inputItems } = await supabase.storage
      .from("build-inputs")
      .list("uploads", { limit: 200 });

    if (inputItems && inputItems.length > 0) {
      const staleInputs = inputItems
        .filter((item) => {
          const ts = item.created_at || item.updated_at;
          return item.name && ts && new Date(ts).getTime() < staleInputCutoffMs;
        })
        .map((item) => `uploads/${item.name}`);

      if (staleInputs.length > 0) {
        const { error: rmInputsErr } = await supabase.storage
          .from("build-inputs")
          .remove(staleInputs);
        if (!rmInputsErr) {
          deletedInputsCount = staleInputs.length;
        }
      }
    }

    return NextResponse.json({
      ok: true,
      retentionDays,
      deletedApkCount,
      clearedBuildRows: expiredIds.length,
      deletedInputsCount,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Gagal membersihkan artefak.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
