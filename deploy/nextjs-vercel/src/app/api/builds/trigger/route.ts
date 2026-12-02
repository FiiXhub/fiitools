import { NextRequest, NextResponse } from "next/server";
import { getServiceSupabaseClient } from "@/lib/supabase";

const PROJECT_NAME_REGEX = /^[a-zA-Z0-9._\-\s]{2,64}$/;
const VERSION_NAME_REGEX = /^[a-zA-Z0-9._\-]{1,32}$/;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const projectName = typeof body?.project_name === "string" ? body.project_name.trim() : "";
    const versionName = typeof body?.version_name === "string" ? body.version_name.trim() : "";
    const buildType = body?.build_type === "release" ? "release" : body?.build_type === "debug" ? "debug" : null;
    const inputFilePath = typeof body?.input_file_path === "string" ? body.input_file_path.trim() : "";
    const createRelease = Boolean(body?.create_release);

    if (!PROJECT_NAME_REGEX.test(projectName)) {
      return NextResponse.json(
        { error: "Nama proyek harus 2-64 karakter alfanumerik, spasi, titik, atau tanda hubung." },
        { status: 400 }
      );
    }

    if (!VERSION_NAME_REGEX.test(versionName)) {
      return NextResponse.json(
        { error: "Version name tidak valid (contoh: 1.0.0 atau 2.4.1-rc1)." },
        { status: 400 }
      );
    }

    if (!buildType) {
      return NextResponse.json(
        { error: "build_type harus bernilai 'debug' atau 'release'." },
        { status: 400 }
      );
    }

    if (
      !inputFilePath.startsWith("uploads/") ||
      inputFilePath.includes("..") ||
      (!inputFilePath.endsWith(".zip") && !inputFilePath.endsWith(".manifest.json"))
    ) {
      return NextResponse.json(
        { error: "input_file_path tidak valid." },
        { status: 400 }
      );
    }

    const supabase = getServiceSupabaseClient();

    const rawSourceType = typeof body?.source_type === "string" ? body.source_type.trim().toLowerCase() : "gradle_zip";
    const isExeSource = rawSourceType.startsWith("exe_");

    // 1. Insert baris baru ke tabel `builds`
    const { data: buildRow, error: insertError } = await supabase
      .from("builds")
      .insert({
        source_type: rawSourceType || "gradle_zip",
        project_name: projectName,
        version_name: versionName,
        build_type: buildType,
        input_file_path: inputFilePath,
        status: "queued",
      })
      .select()
      .single();

    if (insertError || !buildRow) {
      return NextResponse.json(
        { error: insertError?.message || "Gagal menyimpan record build di Supabase." },
        { status: 500 }
      );
    }

    // 2. Trigger GitHub Actions workflow_dispatch
    const ghToken = process.env.GITHUB_TOKEN;
    const ghOwner = process.env.GITHUB_OWNER;
    const ghRepo = process.env.GITHUB_REPO;
    const ghApkWorkflow = process.env.GITHUB_WORKFLOW_FILE || "build-apk.yml";
    const rawExeWorkflow = (process.env.GITHUB_EXE_WORKFLOW_FILE || "build-exe.yml").trim();
    const ghExeWorkflow =
      !rawExeWorkflow || rawExeWorkflow.toLowerCase() === "build-apk.yml"
        ? "build-exe.yml"
        : rawExeWorkflow;
    const ghWorkflow = isExeSource ? ghExeWorkflow : ghApkWorkflow;
    const ghRef = process.env.GITHUB_REF || "main";

    if (!ghToken || !ghOwner || !ghRepo) {
      await supabase
        .from("builds")
        .update({
          status: "failed",
          error_log: "GITHUB_TOKEN, GITHUB_OWNER, atau GITHUB_REPO belum dikonfigurasi pada Vercel Environment Variables.",
        })
        .eq("id", buildRow.id);

      return NextResponse.json(
        { error: "Konfigurasi GitHub Actions di server belum lengkap." },
        { status: 500 }
      );
    }

    const dispatchUrl = `https://api.github.com/repos/${encodeURIComponent(ghOwner)}/${encodeURIComponent(ghRepo)}/actions/workflows/${encodeURIComponent(ghWorkflow)}/dispatches`;

    const ghRes = await fetch(dispatchUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${ghToken}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ref: ghRef,
        inputs: {
          build_id: buildRow.id,
          input_file_path: inputFilePath,
          build_type: buildType,
          version_name: versionName,
          project_name: projectName,
          create_release: String(createRelease),
        },
      }),
    });

    if (!ghRes.ok) {
      const errText = await ghRes.text();
      await supabase
        .from("builds")
        .update({
          status: "failed",
          error_log: `GitHub Actions dispatch gagal (${ghRes.status}): ${errText.slice(0, 500)}`,
        })
        .eq("id", buildRow.id);

      return NextResponse.json(
        { error: `Gagal memicu GitHub Actions (${ghRes.status}).` },
        { status: 502 }
      );
    }

    return NextResponse.json({ build: buildRow }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Terjadi kesalahan server.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
