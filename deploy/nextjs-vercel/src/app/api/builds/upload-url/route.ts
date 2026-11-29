import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { getServiceSupabaseClient } from "@/lib/supabase";

const MAX_OBJECT_BYTES = 250 * 1024 * 1024; // 250 MB
const MAX_MANIFEST_BYTES = 1024 * 1024; // 1 MB

function isAllowedUploadFileName(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return (
    lower.endsWith(".zip") ||
    lower.endsWith(".part.bin") ||
    lower.endsWith(".manifest.json")
  );
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const fileName = typeof body?.fileName === "string" ? body.fileName.trim() : "";
    const fileSize = typeof body?.fileSize === "number" ? body.fileSize : 0;

    if (!fileName || !isAllowedUploadFileName(fileName)) {
      return NextResponse.json(
        { error: "Hanya file arsip .zip proyek Android yang diperbolehkan." },
        { status: 400 }
      );
    }

    const maxBytes = fileName.toLowerCase().endsWith(".manifest.json")
      ? MAX_MANIFEST_BYTES
      : MAX_OBJECT_BYTES;

    if (fileSize <= 0 || fileSize > maxBytes) {
      return NextResponse.json(
        { error: "Ukuran file melebihi batas yang diizinkan." },
        { status: 400 }
      );
    }

    const sanitizedName = fileName
      .replace(/[^a-zA-Z0-9._-]/g, "_")
      .slice(0, 80);

    const objectPath = `uploads/${Date.now()}-${crypto.randomUUID()}-${sanitizedName}`;
    const supabase = getServiceSupabaseClient();

    // Bersihkan sisa unggahan yatim (> 2 jam) secara best-effort agar bucket build-inputs tidak penuh
    const lowerName = fileName.toLowerCase();
    if (lowerName.endsWith(".zip") || lowerName.endsWith(".part-000.part.bin")) {
      try {
        const { data: items } = await supabase.storage
          .from("build-inputs")
          .list("uploads", { limit: 100 });
        if (items && items.length > 0) {
          const cutoffMs = Date.now() - 2 * 60 * 60 * 1000;
          const stalePaths = items
            .filter((item) => {
              const ts = item.created_at || item.updated_at;
              return item.name && ts && new Date(ts).getTime() < cutoffMs;
            })
            .map((item) => `uploads/${item.name}`);
          if (stalePaths.length > 0) {
            await supabase.storage.from("build-inputs").remove(stalePaths);
          }
        }
      } catch {
        // Jangan gagalkan upload baru jika pembersihan background gagal
      }
    }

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
