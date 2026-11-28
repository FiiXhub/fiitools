import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { getServiceSupabaseClient } from "@/lib/supabase";

const MAX_ZIP_BYTES = 250 * 1024 * 1024; // 250 MB

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const fileName = typeof body?.fileName === "string" ? body.fileName.trim() : "";
    const fileSize = typeof body?.fileSize === "number" ? body.fileSize : 0;

    if (!fileName || !fileName.toLowerCase().endsWith(".zip")) {
      return NextResponse.json(
        { error: "Hanya file arsip .zip proyek Android yang diperbolehkan." },
        { status: 400 }
      );
    }

    if (fileSize <= 0 || fileSize > MAX_ZIP_BYTES) {
      return NextResponse.json(
        { error: "Ukuran file harus lebih dari 0 byte dan maksimal 250 MB." },
        { status: 400 }
      );
    }

    const sanitizedName = fileName
      .replace(/[^a-zA-Z0-9._-]/g, "_")
      .slice(0, 64);

    const objectPath = `uploads/${Date.now()}-${crypto.randomUUID()}-${sanitizedName}`;
    const supabase = getServiceSupabaseClient();

    const { data, error } = await supabase.storage
      .from("build-inputs")
      .createSignedUploadUrl(objectPath);

    if (error || !data) {
      return NextResponse.json(
        { error: error?.message || "Gagal membuat Signed Upload URL." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      signedUrl: data.signedUrl,
      token: data.token,
      path: data.path,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Terjadi kesalahan server.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
