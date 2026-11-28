import type { Env } from "../env";
import { scrape } from "./scrape";

export function isResearchConfigured(env: Env): boolean {
  return Boolean(env.RESEARCH_URL?.trim());
}

export interface SearchHit {
  title: string;
  url: string;
  snippet: string;
}

export interface PageContent {
  url: string;
  title: string | null;
  ogImage: string | null;
  /** Readable page text, already trimmed by the fetcher. */
  content: string;
}

/**
 * Client for the self-hosted search/scrape service.
 *
 * Everything the model learns about the world comes through here. It runs on
 * the user's own hardware for two reasons: search APIs bill per query, and —
 * more importantly — a residential IP is not blocked by the retail and
 * manufacturer sites this app depends on. Fetching sonos.com, bosch-home.com or
 * elgiganten.dk from a Cloudflare Worker returns 403/401/429; from a home
 * connection it returns the page.
 */

function serviceUrl(env: Env, path: string): string {
  const base = env.RESEARCH_URL?.replace(/\/$/, "");
  if (!base) {
    throw new Error(
      "The search service is not configured. Set RESEARCH_URL (and RESEARCH_TOKEN) " +
        "to point at your self-hosted search/scrape container.",
    );
  }
  return `${base}${path}`;
}

function headers(env: Env): Record<string, string> {
  const out: Record<string, string> = { "content-type": "application/json" };
  if (env.RESEARCH_TOKEN) out.authorization = `Bearer ${env.RESEARCH_TOKEN}`;
  // Cloudflare Access service token, when the tunnel hostname is behind Access.
  if (env.ACCESS_CLIENT_ID && env.ACCESS_CLIENT_SECRET) {
    out["CF-Access-Client-Id"] = env.ACCESS_CLIENT_ID;
    out["CF-Access-Client-Secret"] = env.ACCESS_CLIENT_SECRET;
  }
  return out;
}

async function call<T>(env: Env, path: string, body: unknown, timeoutMs: number): Promise<T> {
  const response = await fetch(serviceUrl(env, path), {
    method: "POST",
    headers: headers(env),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(
      `Search service returned HTTP ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ""}`,
    );
  }
  return (await response.json()) as T;
}

/** Result count is capped hard: every hit is re-billed on every later turn of
 *  the research loop, so a generous page of results is expensive twice over. */
export async function webSearch(
  env: Env,
  query: string,
  count = 6,
): Promise<SearchHit[]> {
  const data = await call<{ results: SearchHit[] }>(
    env,
    "/search",
    { query, count: Math.min(count, 8) },
    30_000,
  );
  return (data.results ?? []).slice(0, Math.min(count, 8)).map((hit) => ({
    title: (hit.title ?? "").slice(0, 200),
    url: hit.url,
    snippet: (hit.snippet ?? "").slice(0, 400),
  }));
}

export async function fetchPage(
  env: Env,
  url: string,
  maxChars = 12_000,
): Promise<PageContent> {
  if (!isResearchConfigured(env)) {
    const page = await scrape(url);
    return {
      url: page.url,
      title: page.title,
      ogImage: page.ogImage,
      content: page.text.slice(0, maxChars),
    };
  }
  const data = await call<PageContent>(env, "/fetch", { url, maxChars }, 60_000);
  return {
    url: data.url ?? url,
    title: data.title ?? null,
    ogImage: data.ogImage ?? null,
    content: (data.content ?? "").slice(0, maxChars),
  };
}

/** Best-effort og:image lookup used to put a photo on the verification screen. */
export async function pageImage(env: Env, url: string): Promise<string | null> {
  try {
    return (await fetchPage(env, url, 500)).ogImage;
  } catch {
    return null;
  }
}
