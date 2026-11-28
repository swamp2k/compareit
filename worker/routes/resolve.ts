import type { Env } from "../env";
import type { Candidate, ResolveResult } from "../../shared/types";
import { runAgent } from "../lib/agent";
import { extractJson } from "../lib/extract";
import { providerFor } from "../providers/registry";
import { resolveClientConfig, resolveModel } from "../lib/keys";
import { resolveSystem, resolveUserMessage } from "../prompts";
import { fetchPage, pageImage } from "../lib/research";
import { looksLikeUrl, normalizeUrl } from "../lib/scrape";
import { sseResponse } from "../lib/sse";

interface RawResolve {
  candidates: Partial<Candidate>[];
  notes?: string | null;
}

export function handleResolve(request: Request, env: Env): Response {
  return sseResponse(async (emit) => {
    const body = (await request.json()) as { query?: string; provider?: string };
    const query = (body.query ?? "").trim();
    if (!query) throw new Error("Enter a product name or paste a link.");

    const provider = providerFor(body.provider);
    const clientConfig = await resolveClientConfig(env, provider);

    const fromUrl = looksLikeUrl(query);
    let pageTitle: string | null = null;
    let pageText: string | null = null;
    let pageUrl: string | null = null;
    let ogImage: string | null = null;

    if (fromUrl) {
      pageUrl = normalizeUrl(query);
      emit({ type: "status", message: `Reading ${hostOf(pageUrl)}…` });
      try {
        const page = await fetchPage(env, pageUrl, 6000);
        pageTitle = page.title;
        pageText = page.content;
        pageUrl = page.url;
        ogImage = page.ogImage;
        emit({
          type: "status",
          message: page.title ? `Found "${truncate(page.title, 70)}"` : "Page read.",
        });
      } catch (err) {
        emit({
          type: "status",
          message: `Couldn't read that page (${err instanceof Error ? err.message : "unknown error"}). Identifying from the URL instead.`,
        });
      }
    }

    emit({ type: "status", message: "Verifying the product…" });

    const { text } = await runAgent(env, {
      provider,
      model: resolveModel(env, provider.models.resolve, clientConfig),
      clientConfig,
      system: resolveSystem(),
      userMessage: resolveUserMessage({ query, fromUrl, pageTitle, pageText, pageUrl }),
      maxTokens: 16000,
      effort: "medium",
      maxSearches: 5,
      emit,
      metadata: { app: "compareit", route: "resolve", provider: provider.id },
    });

    let raw: RawResolve;
    try {
      raw = extractJson<RawResolve>(text);
    } catch {
      const fallback = text.replace(/<\/?result>/gi, "").trim();
      raw = {
        candidates: [],
        notes: fallback
          ? truncate(fallback, 500)
          : "Couldn't identify a matching product. Try adding a brand or model number.",
      };
    }
    const candidates = (raw.candidates ?? []).map((c, i) => normalize(c, i, ogImage));

    emit({ type: "status", message: "Fetching product photos…" });
    await attachImages(env, candidates);

    const result: ResolveResult = {
      query,
      fromUrl,
      scrapedTitle: pageTitle,
      candidates,
      notes:
        candidates.length === 0
          ? (raw.notes ?? "No matching product found.")
          : (raw.notes ?? null),
    };

    emit({ type: "resolved", result });
  });
}

/**
 * Backfills product photos by scraping og:image.
 *
 * The model can't see a direct image URL in a search snippet and correctly
 * declines to guess one, so the photo is scraped rather than asked for. Several
 * pages are tried per candidate because brand shops and large retailers answer
 * automated fetches with 401/403/429 while review and press coverage of the
 * same product answers normally.
 */
async function attachImages(env: Env, candidates: Candidate[]): Promise<void> {
  await Promise.all(
    candidates.map(async (candidate) => {
      if (candidate.imageUrl) return;

      const pages = [...candidate.imageSources, candidate.sourceUrl]
        .filter((url): url is string => Boolean(url))
        .slice(0, 4);

      const found = await Promise.all(pages.map((url) => pageImage(env, url)));
      candidate.imageUrl = found.find(Boolean) ?? null;
    }),
  );
}

function normalize(c: Partial<Candidate>, index: number, fallbackImage: string | null): Candidate {
  return {
    id: `${Date.now().toString(36)}-${index}-${Math.random().toString(36).slice(2, 8)}`,
    name: c.name ?? "Unknown product",
    brand: c.brand ?? "",
    model: c.model ?? "",
    variant: c.variant ?? null,
    year: c.year ?? null,
    releaseDate: c.releaseDate ?? null,
    category: c.category ?? "",
    keyIdentifiers: Array.isArray(c.keyIdentifiers) ? c.keyIdentifiers.slice(0, 6) : [],
    disambiguation: c.disambiguation ?? null,
    imageUrl: c.imageUrl ?? (index === 0 ? fallbackImage : null),
    sourceUrl: c.sourceUrl ?? null,
    imageSources: Array.isArray(c.imageSources) ? c.imageSources.slice(0, 4) : [],
    confidence: typeof c.confidence === "number" ? clamp(c.confidence) : 0.5,
  };
}

const clamp = (n: number) => Math.max(0, Math.min(1, n));

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
