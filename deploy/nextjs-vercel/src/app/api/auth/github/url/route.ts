import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  getAppBaseUrl,
  getOAuthCredentials,
  signStateToken,
} from "@/lib/githubOAuth";

export async function GET() {
  const { clientId, configured } = getOAuthCredentials();
  const callbackUrl = `${getAppBaseUrl()}/api/auth/github/callback`;

  if (!configured) {
    return NextResponse.json({
      configured: false,
      url: null,
      callbackUrl,
    });
  }

  const state = signStateToken(
    crypto.randomBytes(16).toString("hex"),
    Date.now() + 5 * 60 * 1000
  );
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: callbackUrl,
    scope: "repo read:user",
    state,
  });

  return NextResponse.json({
    configured: true,
    url: `https://github.com/login/oauth/authorize?${params.toString()}`,
    callbackUrl,
  });
}
