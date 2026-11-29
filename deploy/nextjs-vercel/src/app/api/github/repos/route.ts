import { NextRequest, NextResponse } from "next/server";
import { resolveSessionFromNextRequest } from "@/lib/githubOAuth";

export async function GET(req: NextRequest) {
  const session = resolveSessionFromNextRequest(req);
  if (!session) {
    return NextResponse.json({ error: "Akun GitHub belum terhubung." }, { status: 401 });
  }

  try {
    const ghRes = await fetch(
      "https://api.github.com/user/repos?sort=updated&per_page=100&affiliation=owner,collaborator,organization_member",
      {
        headers: {
          Authorization: `Bearer ${session.accessToken}`,
          Accept: "application/vnd.github+json",
          "User-Agent": "FiiTools-APK-Builder",
        },
        cache: "no-store",
      }
    );

    if (!ghRes.ok) {
      const errText = await ghRes.text();
      return NextResponse.json(
        { error: `Gagal memuat daftar repository (${ghRes.status}): ${errText.slice(0, 200)}` },
        { status: ghRes.status }
      );
    }

    const rawList = (await ghRes.json()) as Array<{
      id: number;
      name: string;
      full_name: string;
      private: boolean;
      default_branch: string;
      description: string | null;
      language: string | null;
      updated_at: string;
      html_url: string;
      size: number;
      owner: { login: string };
    }>;

    const repos = rawList.map((r) => ({
      id: r.id,
      name: r.name,
      full_name: r.full_name,
      owner: r.owner.login,
      private: r.private,
      default_branch: r.default_branch || "main",
      description: r.description,
      language: r.language,
      updated_at: r.updated_at,
      html_url: r.html_url,
      size: r.size,
    }));

    return NextResponse.json({ repos });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Gagal menghubungi GitHub API." },
      { status: 502 }
    );
  }
}
