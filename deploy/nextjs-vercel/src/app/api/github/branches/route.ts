import { NextRequest, NextResponse } from "next/server";
import { resolveSessionFromNextRequest, validateRepoParams } from "@/lib/githubOAuth";

export async function GET(req: NextRequest) {
  const owner = req.nextUrl.searchParams.get("owner")?.trim() || "";
  const repo = req.nextUrl.searchParams.get("repo")?.trim() || "";

  if (!validateRepoParams(owner, repo)) {
    return NextResponse.json({ error: "Parameter owner atau repo tidak valid." }, { status: 400 });
  }

  const session = resolveSessionFromNextRequest(req);
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "FiiTools-APK-Builder",
  };
  if (session) {
    headers.Authorization = `Bearer ${session.accessToken}`;
  }

  try {
    const ghRes = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches?per_page=100`,
      { headers, cache: "no-store" }
    );
    if (!ghRes.ok) {
      return NextResponse.json(
        { error: `Gagal mengambil daftar branch (${ghRes.status}).` },
        { status: ghRes.status }
      );
    }
    const list = (await ghRes.json()) as Array<{ name: string }>;
    return NextResponse.json({ branches: list.map((b) => b.name) });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Gagal mengambil daftar branch GitHub." },
      { status: 502 }
    );
  }
}
