import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { getServiceSupabaseClient } from "@/lib/supabase";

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
    return NextResponse.json({ error: "Unauthorized callback." }, { status: 401 });
  }

  try {
    const body = await req.json();
    const buildId = typeof body?.build_id === "string" ? body.build_id.trim() : "";
    const status = body?.status;

    if (!buildId || !["queued", "building", "success", "failed"].includes(status)) {
      return NextResponse.json({ error: "Payload callback tidak valid." }, { status: 400 });
    }

    const supabase = getServiceSupabaseClient();
    const updateData: Record<string, unknown> = { status };

    if (typeof body?.output_apk_url === "string" && body.output_apk_url.startsWith("https://")) {
      updateData.output_apk_url = body.output_apk_url;
    }
    if (typeof body?.github_run_id === "number") {
      updateData.github_run_id = body.github_run_id;
    }
    if (typeof body?.error_log === "string") {
      updateData.error_log = body.error_log.slice(0, 12000);
    }

    const { error } = await supabase.from("builds").update(updateData).eq("id", buildId);
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Invalid callback body.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
