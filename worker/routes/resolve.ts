import type { Env } from "../env";
import type { Candidate, ResolveResult, StreamEvent } from "../../shared/types";
import { runAgent, researchTools } from "../lib/anthropic";
import { extractJson } from "../lib/extract";
import { RESOLVE_SYSTEM, resolveUserMessage } from "../prompts";
import { looksLikeUrl, normalizeUrl, scrape } from "../lib/scrape";
import { sseResponse } from "../lib/sse";

interface RawResolve {
  candidates: Partial<Candidate>[];
  notes?: string | null;
}

export function handleResolve(request: Request, env: Env): Response {
  return sseResponse(async (emit) => {
    const body = (await request.json()) as { query?: string };
    const query = (body.query ?? "").trim();
    if (!query) throw new Error("Enter a product name or paste a link.");

    const fromUrl = looksLikeUrl(query);
    let pageTitle: string | null = null;
    let pageText: string | null = null;
    let pageUrl: string | null = null;
    let ogImage: string | null = null;

    if (fromUrl) {
      pageUrl = normalizeUrl(query);
      emit({ type: "status", message: `Reading ${hostOf(pageUrl)}…` });
      try {
        const page = await scrape(pageUrl);
        pageTitle = page.title;
        pageText = page.text;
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

    const text = await runAgent(env, {
      system: RESOLVE_SYSTEM,
      messages: [
        {
          role: "user",
          content: resolveUserMessage({ query, fromUrl, pageTitle, pageText, pageUrl }),
        },
      ],
      maxTokens: 16000,
      effort: "medium",
      tools: researchTools(5),
      emit,
    });

    const raw = extractJson<RawResolve>(text);
    const candidates = (raw.candidates ?? []).map((c, i) => normalize(c, i, ogImage));

    emit({ type: "status", message: "Fetching product photos…" });
    await attachImages(candidates);

    const result: ResolveResult = {
      query,
      fromUrl,
      scrapedTitle: pageTitle,
      candidates,
      notes: candidates.length === 0 ? (raw.notes ?? "No matching product found.") : (raw.notes ?? null),
    };

    emit({ type: "resolved", result } satisfies StreamEvent);
  });
}

/**
 * Backfills missing product photos by scraping og:image.
 *
 * Asking the model for image URLs doesn't work: it can't see a direct image URL
 * in a search snippet, so it correctly declines rather than guessing — and we
 * end up with no photo on the one screen whose entire job is visual
 * confirmation. Scraping is reliable, but only from the right pages: brand
 * shops and big retailers answer automated fetches with 401/403/429, while
 * review and press coverage of the same product answers normally. So we try
 * several pages per candidate and keep the first that yields an image.
 */
async function attachImages(candidates: Candidate[]): Promise<void> {
  await Promise.all(
    candidates.map(async (candidate) => {
      if (candidate.imageUrl) return;

      // The model is told to order imageSources most-scrapable first; sourceUrl
      // is the least likely to work, so it goes last.
      const pages = [...candidate.imageSources, candidate.sourceUrl]
        .filter((url): url is string => Boolean(url))
        .slice(0, 5);

      const found = await Promise.all(
        pages.map(async (url) => {
          try {
            return (await scrape(url)).ogImage;
          } catch {
            return null;
          }
        }),
      );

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
    // A scraped og:image is first-party evidence — prefer it when the model
    // didn't return one of its own.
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
