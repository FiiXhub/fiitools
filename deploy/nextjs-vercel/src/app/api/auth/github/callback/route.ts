import { NextRequest, NextResponse } from "next/server";
import {
  escapeJsonForInlineScript,
  getAppBaseUrl,
  getOAuthCredentials,
  sealGitHubSession,
  verifyStateToken,
  type GitHubUserSummary,
} from "@/lib/githubOAuth";

export async function GET(req: NextRequest) {
  const url = req.nextUrl;
  const code = url.searchParams.get("code")?.trim() || "";
  const state = url.searchParams.get("state")?.trim() || "";
  const oauthErr = url.searchParams.get("error")?.trim() || "";

  if (oauthErr) {
    const payload = escapeJsonForInlineScript({
      type: "GITHUB_OAUTH_ERROR",
      error: `Otorisasi GitHub dibatalkan: ${oauthErr}`,
    });
    return new NextResponse(
      `<!DOCTYPE html><html><body><script>if(window.opener){window.opener.postMessage(${payload},"*");window.close();}</script><p>Otorisasi dibatalkan.</p></body></html>`,
      { status: 400, headers: { "Content-Type": "text/html; charset=utf-8" } }
    );
  }

  if (!code || !state || !verifyStateToken(state)) {
    const payload = escapeJsonForInlineScript({
      type: "GITHUB_OAUTH_ERROR",
      error: "Sesi otorisasi OAuth tidak valid atau telah kedaluwarsa.",
    });
    return new NextResponse(
      `<!DOCTYPE html><html><body><script>if(window.opener){window.opener.postMessage(${payload},"*");window.close();}</script><p>Sesi OAuth kedaluwarsa.</p></body></html>`,
      { status: 400, headers: { "Content-Type": "text/html; charset=utf-8" } }
    );
  }

  const { clientId, clientSecret, configured } = getOAuthCredentials();
  if (!configured) {
    return new NextResponse(
      "GITHUB_OAUTH_CLIENT_ID atau GITHUB_OAUTH_CLIENT_SECRET belum disetel.",
      { status: 500, headers: { "Content-Type": "text/plain; charset=utf-8" } }
    );
  }

  try {
    const callbackUrl = `${getAppBaseUrl()}/api/auth/github/callback`;
    const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        redirect_uri: callbackUrl,
      }),
    });

    const tokenJson = (await tokenRes.json()) as {
      access_token?: string;
      error?: string;
      error_description?: string;
    };

    if (!tokenRes.ok || !tokenJson.access_token) {
      throw new Error(tokenJson.error_description || tokenJson.error || "Gagal menukar kode OAuth.");
    }

    const userRes = await fetch("https://api.github.com/user", {
      headers: {
        Authorization: `Bearer ${tokenJson.access_token}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "FiiTools-APK-Builder",
      },
    });
    const userData = (await userRes.json()) as {
      login?: string;
      name?: string | null;
      avatar_url?: string;
      html_url?: string;
    };

    if (!userRes.ok || !userData.login) {
      throw new Error("Gagal membaca profil akun GitHub.");
    }

    const user: GitHubUserSummary = {
      login: userData.login,
      name: userData.name || null,
      avatar_url: userData.avatar_url || "",
      html_url: userData.html_url || `https://github.com/${userData.login}`,
    };

    const sessionToken = sealGitHubSession({
      accessToken: tokenJson.access_token,
      user,
      exp: Date.now() + 8 * 60 * 60 * 1000,
    });

    const postData = escapeJsonForInlineScript({
      type: "GITHUB_OAUTH_SUCCESS",
      sessionToken,
      user,
    });

    const response = new NextResponse(
      `<!DOCTYPE html><html><body style="font-family:system-ui,sans-serif;padding:24px;"><script>if(window.opener){window.opener.postMessage(${postData},"*");window.close();}else{window.location.href="/";}</script><p>Akun GitHub terhubung.</p></body></html>`,
      { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } }
    );

    response.headers.set(
      "Set-Cookie",
      `fiitools_gh_session=${encodeURIComponent(sessionToken)}; Path=/; Max-Age=28800; HttpOnly; Secure; SameSite=None; Partitioned`
    );
    return response;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gagal menghubungkan akun GitHub.";
    const errData = escapeJsonForInlineScript({
      type: "GITHUB_OAUTH_ERROR",
      error: msg,
    });
    return new NextResponse(
      `<!DOCTYPE html><html><body><script>if(window.opener){window.opener.postMessage(${errData},"*");window.close();}</script><p>${msg.replace(/[<>&]/g, "")}</p></body></html>`,
      { status: 500, headers: { "Content-Type": "text/html; charset=utf-8" } }
    );
  }
}
