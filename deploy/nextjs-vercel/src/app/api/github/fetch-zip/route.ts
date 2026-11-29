import { NextRequest, NextResponse } from "next/server";
import {
  fetchGitHubArchiveSafe,
  resolveSessionFromNextRequest,
  validateBranchParam,
  validateRepoParams,
} from "@/lib/githubOAuth";

export async function POST(req: NextRequest) {
  let body: { owner?: string; repo?: string; branch?: string } = {};
  try {
    body = (await req.json()) as { owner?: string; repo?: string; branch?: string };
  } catch {
    return NextResponse.json({ error: "Body JSON tidak valid." }, { status: 400 });
  }

  const owner = typeof body.owner === "string" ? body.owner.trim() : "";
  const repo = typeof body.repo === "string" ? body.repo.trim() : "";
  const branch = typeof body.branch === "string" ? body.branch.trim() : "main";

  if (!validateRepoParams(owner, repo)) {
    return NextResponse.json({ error: "Nama owner atau repository GitHub tidak valid." }, { status: 400 });
  }
  if (!validateBranchParam(branch)) {
    return NextResponse.json({ error: "Nama branch GitHub tidak valid." }, { status: 400 });
  }

  const session = resolveSessionFromNextRequest(req);
  const zipballUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/zipball/${encodeURIComponent(branch)}`;

  try {
    const archiveRes = await fetchGitHubArchiveSafe(zipballUrl, session?.accessToken || null);
    if (!archiveRes.ok) {
      const msg =
        archiveRes.status === 404
          ? "Repository atau branch tidak ditemukan. Jika private, pastikan akun GitHub Anda terhubung."
          : `Gagal mengunduh arsip repository (${archiveRes.status}).`;
      return NextResponse.json({ error: msg }, { status: archiveRes.status });
    }

    const arrayBuf = await archiveRes.arrayBuffer();
    if (arrayBuf.byteLength > 180 * 1024 * 1024) {
      return NextResponse.json({ error: "Ukuran repository melebihi batas maksimal 180 MB." }, { status: 413 });
    }

    const safeFileBranch = branch.replace(/[^a-zA-Z0-9._-]/g, "-");
    return new NextResponse(arrayBuf, {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${repo}-${safeFileBranch}.zip"`,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Gagal mengunduh repository dari GitHub." },
      { status: 502 }
    );
  }
}
