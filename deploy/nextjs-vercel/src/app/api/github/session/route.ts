import { NextRequest, NextResponse } from "next/server";
import { resolveSessionFromNextRequest } from "@/lib/githubOAuth";

export async function GET(req: NextRequest) {
  const session = resolveSessionFromNextRequest(req);
  if (!session) {
    return NextResponse.json({ connected: false, user: null });
  }
  return NextResponse.json({ connected: true, user: session.user });
}
