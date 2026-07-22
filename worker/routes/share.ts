import type { Env } from "../env";
import type { Comparison } from "../../shared/types";
import { json } from "../lib/sse";

/** 22 random base62 chars ≈ 131 bits — an unlisted link nobody guesses. */
function makeSlug(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  const bytes = crypto.getRandomValues(new Uint8Array(22));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

/** An Extreme comparison of five products lands near 200 KB; 2 MB is generous
 *  headroom while still refusing to become anonymous blob storage. */
const MAX_SHARE_BYTES = 2 * 1024 * 1024;

export async function handleCreateShare(request: Request, env: Env): Promise<Response> {
  const raw = await request.text();
  if (raw.length > MAX_SHARE_BYTES) {
    return json({ error: "That comparison is too large to share." }, 413);
  }

  let body: { comparison?: Comparison };
  try {
    body = JSON.parse(raw) as typeof body;
  } catch {
    return json({ error: "Malformed request." }, 400);
  }

  const comparison = body.comparison;
  if (!comparison || !Array.isArray(comparison.products) || !Array.isArray(comparison.sections)) {
    return json({ error: "Nothing to share." }, 400);
  }

  const slug = makeSlug();
  const title = comparison.products.map((p) => p.name).join(" vs ");

  await env.DB.prepare(
    "INSERT INTO comparisons (id, slug, created_at, depth, title, data) VALUES (?, ?, ?, ?, ?, ?)",
  )
    .bind(
      crypto.randomUUID(),
      slug,
      Date.now(),
      comparison.depth,
      title.slice(0, 500),
      JSON.stringify(comparison),
    )
    .run();

  const url = new URL(request.url);
  return json({ slug, url: `${url.origin}/c/${slug}` });
}

export async function handleGetShare(env: Env, slug: string): Promise<Response> {
  const row = await env.DB.prepare("SELECT data, created_at FROM comparisons WHERE slug = ?")
    .bind(slug)
    .first<{ data: string; created_at: number }>();

  if (!row) return json({ error: "That comparison link doesn't exist." }, 404);

  return new Response(
    JSON.stringify({ comparison: JSON.parse(row.data), createdAt: row.created_at }),
    {
      headers: {
        "content-type": "application/json; charset=utf-8",
        // Shared comparisons are immutable once written.
        "cache-control": "public, max-age=300",
      },
    },
  );
}
