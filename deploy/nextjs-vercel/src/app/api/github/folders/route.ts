import { NextRequest, NextResponse } from "next/server";
import {
  resolveSessionFromNextRequest,
  validateBranchParam,
  validateRepoParams,
} from "@/lib/githubOAuth";

export async function GET(req: NextRequest) {
  const owner = req.nextUrl.searchParams.get("owner")?.trim() || "";
  const repo = req.nextUrl.searchParams.get("repo")?.trim() || "";
  const branch = req.nextUrl.searchParams.get("branch")?.trim() || "main";

  if (!validateRepoParams(owner, repo) || !validateBranchParam(branch)) {
    return NextResponse.json(
      { error: "Parameter owner, repo, atau branch tidak valid." },
      { status: 400 }
    );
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
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
      { headers }
    );
    if (!ghRes.ok) {
      return NextResponse.json(
        { error: `Gagal membaca folder repository (${ghRes.status}).` },
        { status: ghRes.status }
      );
    }

    const data = (await ghRes.json()) as {
      tree?: Array<{ path: string; type: "blob" | "tree" }>;
    };
    const items = Array.isArray(data.tree) ? data.tree : [];

    const folderMeta = new Map<
      string,
      { path: string; hasIndexHtml: boolean; hasPackageJson: boolean }
    >();
    folderMeta.set("", { path: "", hasIndexHtml: false, hasPackageJson: false });

    for (const item of items) {
      if (!item.path || item.path.includes("node_modules/") || item.path.startsWith(".git/")) {
        continue;
      }
      if (item.type === "tree") {
        if (item.path.split("/").length <= 3 && !folderMeta.has(item.path)) {
          folderMeta.set(item.path, {
            path: item.path,
            hasIndexHtml: false,
            hasPackageJson: false,
          });
        }
      } else if (item.type === "blob") {
        const slashIdx = item.path.lastIndexOf("/");
        const dir = slashIdx === -1 ? "" : item.path.slice(0, slashIdx);
        const base = slashIdx === -1 ? item.path : item.path.slice(slashIdx + 1);
        if (base === "index.html" || base === "package.json") {
          const existing = folderMeta.get(dir) || {
            path: dir,
            hasIndexHtml: false,
            hasPackageJson: false,
          };
          if (base === "index.html") existing.hasIndexHtml = true;
          if (base === "package.json") existing.hasPackageJson = true;
          folderMeta.set(dir, existing);
        }
      }
    }

    const folders = Array.from(folderMeta.values())
      .sort((a, b) => {
        if (a.path === "") return -1;
        if (b.path === "") return 1;
        const scoreA = (a.hasIndexHtml ? 2 : 0) + (a.hasPackageJson ? 1 : 0);
        const scoreB = (b.hasIndexHtml ? 2 : 0) + (b.hasPackageJson ? 1 : 0);
        if (scoreB !== scoreA) return scoreB - scoreA;
        return a.path.localeCompare(b.path);
      })
      .slice(0, 60);

    return NextResponse.json({ folders });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Gagal membaca struktur folder." },
      { status: 502 }
    );
  }
}
