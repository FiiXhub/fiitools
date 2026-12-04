import type { Express, Request, Response } from "express";
import dns from "node:dns/promises";
import net from "node:net";
import { createRateLimiter } from "./security.ts";

const MAX_PREVIEW_HTML_BYTES = 1_500_000;
const MAX_REDIRECTS = 3;

function isPrivateOrReservedIp(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) {
    const parts = ip.split(".").map((p) => Number(p));
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  if (family === 6) {
    const normalized = ip.toLowerCase();
    if (
      normalized === "::" ||
      normalized === "::1" ||
      normalized.startsWith("fe80:") ||
      normalized.startsWith("fc") ||
      normalized.startsWith("fd") ||
      normalized.startsWith("ff")
    ) {
      return true;
    }
    // IPv4-mapped IPv6 e.g. ::ffff:127.0.0.1
    const v4Mapped = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (v4Mapped) {
      return isPrivateOrReservedIp(v4Mapped[1]);
    }
    return false;
  }

  return true;
}

async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  const trimmed = rawUrl.trim();
  const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error("Format URL website tidak valid.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Hanya protokol http:// atau https:// yang diizinkan.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("URL dengan kredensial tersemat tidak diizinkan.");
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    !host.includes(".")
  ) {
    throw new Error("Domain lokal atau internal tidak dapat dipratinjau dari cloud.");
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error("Alamat IP privat/lokal diblokir demi keamanan.");
    }
    return parsed;
  }

  const resolved = await dns.lookup(host, { all: true, verbatim: true });
  if (!resolved.length) {
    throw new Error("Domain tidak dapat ditemukan di DNS.");
  }
  for (const record of resolved) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new Error("Domain mengarah ke jaringan privat yang tidak diizinkan.");
    }
  }

  return parsed;
}

function escapeHtmlAttr(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function extractMetaTitle(html: string, fallbackHost: string): string {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!match?.[1]) return fallbackHost;
  return match[1].replace(/\s+/g, " ").trim().slice(0, 120) || fallbackHost;
}

function extractMetaDescription(html: string): string {
  const match =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["'][^>]*>/i) ||
    html.match(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["'][^>]*>/i) ||
    html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']*)["'][^>]*>/i);
  return match?.[1]?.trim().slice(0, 240) || "";
}

function extractFaviconUrl(html: string, baseUrl: URL): string {
  const match = html.match(
    /<link[^>]+rel=["'](?:shortcut )?icon["'][^>]+href=["']([^"']+)["'][^>]*>/i
  );
  if (match?.[1]) {
    try {
      return new URL(match[1].trim(), baseUrl).toString();
    } catch {
      // ignore invalid href
    }
  }
  return new URL("/favicon.ico", baseUrl.origin).toString();
}

function prepareSandboxedPreviewHtml(rawHtml: string, finalUrl: URL): string {
  // Strip restrictive frame meta tags inside HTML so srcDoc renders cleanly
  let cleaned = rawHtml
    .replace(/<meta[^>]+http-equiv=["'](?:X-Frame-Options|Content-Security-Policy)["'][^>]*>/gi, "")
    .replace(/<base[^>]*>/gi, "");

  const baseHref = escapeHtmlAttr(`${finalUrl.origin}${finalUrl.pathname.replace(/[^/]*$/, "")}`);
  const originShim = `<script>(function(){try{var p=history.pushState,r=history.replaceState;history.pushState=function(){try{return p.apply(history,arguments)}catch(e){}};history.replaceState=function(){try{return r.apply(history,arguments)}catch(e){}};}catch(e){}})();</script>`;
  const injectedHeadContent = `<base href="${baseHref}" target="_blank" />${originShim}`;

  if (/<head[^>]*>/i.test(cleaned)) {
    cleaned = cleaned.replace(/<head([^>]*)>/i, `<head$1>${injectedHeadContent}`);
  } else if (/<html[^>]*>/i.test(cleaned)) {
    cleaned = cleaned.replace(/<html([^>]*)>/i, `<html$1><head>${injectedHeadContent}</head>`);
  } else {
    cleaned = `<!doctype html><html><head>${injectedHeadContent}</head><body>${cleaned}</body></html>`;
  }

  return cleaned;
}

async function readLimitedText(res: globalThis.Response, limitBytes: number): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return await res.text();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > limitBytes) {
        await reader.cancel();
        break;
      }
      chunks.push(value);
    }
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function registerPreviewRoutes(app: Express): void {
  const previewLimiter = createRateLimiter({
    bucketName: "live_preview",
    windowMs: 60_000,
    maxRequests: 30,
  });

  app.get("/api/preview/inspect", previewLimiter, async (req: Request, res: Response) => {

    const rawUrl = typeof req.query.url === "string" ? req.query.url : "";
    if (!rawUrl.trim()) {
      res.status(400).json({ ok: false, error: "Parameter URL wajib diisi." });
      return;
    }

    try {
      let currentUrl = await assertSafePublicUrl(rawUrl);
      let upstream: globalThis.Response | null = null;

      for (let i = 0; i <= MAX_REDIRECTS; i += 1) {
        const response = await fetch(currentUrl.toString(), {
          method: "GET",
          redirect: "manual",
          signal: AbortSignal.timeout(9000),
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36",
            Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7",
          },
        });

        if (response.status >= 300 && response.status < 400) {
          const location = response.headers.get("location");
          if (!location) {
            upstream = response;
            break;
          }
          const nextUrl = new URL(location, currentUrl);
          currentUrl = await assertSafePublicUrl(nextUrl.toString());
          continue;
        }

        upstream = response;
        break;
      }

      if (!upstream) {
        res.status(502).json({
          ok: false,
          error: "Terlalu banyak pengalihan URL pada situs tujuan.",
        });
        return;
      }

      if (!upstream.ok) {
        res.json({
          ok: false,
          reachable: false,
          httpStatus: upstream.status,
          finalUrl: currentUrl.toString(),
          title: currentUrl.hostname,
          error: `Situs mengembalikan status HTTP ${upstream.status}. Saat dikompilasi ke .APK/.EXE, pengguna membuka situs langsung dari perangkat.`,
        });
        return;
      }

      const contentType = (upstream.headers.get("content-type") || "").toLowerCase();
      if (!contentType.includes("text/html") && !contentType.includes("application/xhtml")) {
        res.json({
          ok: false,
          reachable: true,
          httpStatus: upstream.status,
          finalUrl: currentUrl.toString(),
          title: currentUrl.hostname,
          error: `Tipe respons (${contentType || "non-HTML"}) tidak dapat ditampilkan sebagai pratinjau halaman web.`,
        });
        return;
      }

      const rawHtml = await readLimitedText(upstream, MAX_PREVIEW_HTML_BYTES);
      const title = extractMetaTitle(rawHtml, currentUrl.hostname);
      const description = extractMetaDescription(rawHtml);
      const favicon = extractFaviconUrl(rawHtml, currentUrl);
      const preparedHtml = prepareSandboxedPreviewHtml(rawHtml, currentUrl);

      res.json({
        ok: true,
        reachable: true,
        httpStatus: upstream.status,
        finalUrl: currentUrl.toString(),
        title,
        description,
        favicon,
        html: preparedHtml,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        reachable: false,
        error:
          err instanceof Error
            ? err.message
            : "Gagal mengambil pratinjau URL website.",
      });
    }
  });
}
