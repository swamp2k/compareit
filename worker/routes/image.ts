import type { Env } from "../env";

const MAX_BYTES = 6 * 1024 * 1024;

/**
 * Proxies and caches product images in R2.
 *
 * Manufacturer and retailer CDNs frequently block hotlinking or omit CORS
 * headers, so a verification photo loaded straight from its source often just
 * shows a broken icon — exactly where a broken image is least acceptable.
 */
export async function handleImage(request: Request, env: Env): Promise<Response> {
  const raw = new URL(request.url).searchParams.get("u");
  if (!raw) return new Response("Missing image URL.", { status: 400 });

  let target: URL;
  try {
    target = new URL(raw);
  } catch {
    return new Response("Invalid image URL.", { status: 400 });
  }
  if (!isPublicHttpUrl(target)) {
    return new Response("Unsupported image URL.", { status: 400 });
  }

  const key = `img/${await sha256(target.toString())}`;

  const cached = await env.IMAGES.get(key);
  if (cached) {
    return new Response(cached.body, {
      headers: {
        "content-type": cached.httpMetadata?.contentType ?? "image/jpeg",
        "cache-control": "public, max-age=2592000, immutable",
      },
    });
  }

  let upstream: Response;
  try {
    upstream = await fetch(target.toString(), {
      headers: {
        "user-agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36",
        accept: "image/avif,image/webp,image/png,image/jpeg,*/*",
        referer: `${target.protocol}//${target.host}/`,
      },
      redirect: "follow",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return new Response("Image could not be fetched.", { status: 502 });
  }

  const contentType = upstream.headers.get("content-type") ?? "";
  if (!upstream.ok || !contentType.startsWith("image/")) {
    return new Response("Not an image.", { status: 415 });
  }

  const bytes = await upstream.arrayBuffer();
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) {
    return new Response("Image too large or empty.", { status: 413 });
  }

  await env.IMAGES.put(key, bytes, { httpMetadata: { contentType } });

  return new Response(bytes, {
    headers: {
      "content-type": contentType,
      "cache-control": "public, max-age=2592000, immutable",
    },
  });
}

function isPublicHttpUrl(url: URL): boolean {
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal")) return false;
  if (/^(10|127)\./.test(host)) return false;
  if (/^192\.168\./.test(host)) return false;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return false;
  if (/^169\.254\./.test(host)) return false;
  if (host === "[::1]" || host === "::1") return false;
  return true;
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
