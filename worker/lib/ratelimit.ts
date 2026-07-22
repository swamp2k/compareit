import type { Env } from "../env";

/**
 * Per-IP hourly caps on the endpoints that cost money.
 *
 * The site is public and unauthenticated, and every resolve or compare spends
 * real Anthropic credits — without a cap, anyone who finds the URL can run up
 * the bill. This is deliberately crude (a counter per IP per hour in D1) but it
 * turns an unbounded liability into a bounded one.
 */
export const LIMITS = {
  resolve: 40,
  compare: 15,
  chat: 60,
} as const;

export type LimitedRoute = keyof typeof LIMITS;

export class RateLimited extends Error {
  constructor(public retryAfterSeconds: number) {
    super(
      "You've hit the hourly limit for this shared demo. " +
        "Try again in a little while, or run your own copy with your own API key.",
    );
    this.name = "RateLimited";
  }
}

export async function enforceLimit(
  request: Request,
  env: Env,
  route: LimitedRoute,
): Promise<void> {
  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  const hour = Math.floor(Date.now() / 3_600_000);
  const key = `${route}:${ip}:${hour}`;

  // Upsert-and-read in one statement so concurrent requests can't both see a
  // stale count and slip past the cap.
  const row = await env.DB.prepare(
    `INSERT INTO usage (key, count, hour) VALUES (?, 1, ?)
     ON CONFLICT(key) DO UPDATE SET count = count + 1
     RETURNING count`,
  )
    .bind(key, hour)
    .first<{ count: number }>();

  const count = row?.count ?? 1;
  if (count > LIMITS[route]) {
    const secondsIntoHour = Math.floor((Date.now() % 3_600_000) / 1000);
    throw new RateLimited(3600 - secondsIntoHour);
  }
}

/** Drops counters older than a day. Cheap enough to run opportunistically. */
export async function sweepUsage(env: Env): Promise<void> {
  const cutoff = Math.floor(Date.now() / 3_600_000) - 24;
  await env.DB.prepare("DELETE FROM usage WHERE hour < ?").bind(cutoff).run();
}
