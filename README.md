# compareit

Compare anything against anything — washing machines, motorcycles, motherboards,
underwear — with the comparison table generated to fit whatever is actually being
compared, and every product verified before a single spec is written down.

## Why the verification step exists

Most comparison sites quietly compare the wrong thing: the 2022 model against the
2023 one, the EU variant against the US one, the Pro against the plain. compareit
refuses to guess. You type a name (or paste a link); it searches, finds every
distinct product that name could mean, and shows you each one with a photo, its
model year, and the concrete details that tell it apart from its siblings. You
pick. Only then does it compare.

## How it works

1. **Enter** — a product name in each row, or a URL. A URL is fetched and its
   title, image and text are scraped, then run through the same identification.
2. **Verify** — each row resolves to one or more candidates. Ambiguity is shown,
   not resolved silently. You confirm one per row.
3. **Compare** — pick a depth, and the rows of the table are generated on the fly
   for that category:

   | Depth | What you get | Typical run |
   |---|---|---|
   | Fast | Everyday overview — the handful of attributes that actually decide it | under a minute |
   | Normal | The full practical comparison, every relevant axis | 2–4 min |
   | Detailed | …plus aggregated reviews, searched in any language, presented in English | ~5 min |
   | Extreme | …plus the internals: VRM topology, drum and motor design, suspension damping, engine specs | 5–10 min |

   Each depth carries both a hard search cap and a softer target stated in the
   prompt. Without the soft target the model spends whatever ceiling it is
   given — an early Extreme run went 35 tool calls deep over half an hour and
   had written 503 characters. Depth belongs in the output, not in the research
   phase.

   Price is always included, preferring pricerunner.dk, in DKK, with the source
   URL and the date it was seen.

4. **Use it** — share via an unlisted link, export to PDF / Markdown / text / CSV
   / JSON, or chat with the model about the comparison it just produced.

## Stack

- **Frontend** — React 19 + Vite, no UI framework, no external fonts or CDNs
- **API** — a single Cloudflare Worker (`worker/`) serving `/api/*` and the SPA
- **Models** — pluggable. Claude and DeepSeek today, both through the Anthropic
  Messages API shape (DeepSeek exposes an Anthropic-compatible endpoint), so one
  adapter serves both
- **Research** — `research-service/`, self-hosted, described below
- **D1** — shared comparisons (22-char unguessable slug, no password)
- **R2** — cached product images; retailer CDNs block hotlinking, and a broken
  photo on the verification screen defeats the whole point

### Search and scraping run on your own hardware

The Worker doesn't search the web — it calls a container you run at home. Two
reasons, and the second one is why it isn't optional:

1. Hosted search APIs bill per query. Anthropic's built-in search is ~$10 per
   1,000; an Extreme run issues about 20 of them.
2. **The pages this app needs block datacenter IPs.** From a Worker,
   `sonos.com` returns 403, `bosch-home.com` 401, `elgiganten.dk` 429, and
   PriceRunner is unreachable. From a home connection they return 200. No
   amount of money fixes that; a residential IP does.

`research-service/` is SearXNG plus a small Playwright-backed fetcher behind one
API, reached over a Cloudflare Tunnel. See its README.

### Models are tiered per task

Identification and chat are search-and-structure work; the comparison write-up
is where judgement shows. An earlier build used Opus 4.8 for all three and cost
roughly five times what the current tiering does, for no visible gain outside
Extreme.

| Task | Claude | DeepSeek |
|---|---|---|
| Verify product | Haiku 4.5 | v4-flash |
| Compare (fast/normal/detailed) | Sonnet 5 | v4-flash / v4-pro |
| Compare (extreme) | Opus 4.8 | v4-pro |
| Chat | Haiku 4.5 | v4-flash |

Every run reports its own token usage and estimated cost, shown on the finished
comparison and in the activity log.

## Setup

```bash
npm install

# One-time Cloudflare resources (already created for this account):
#   wrangler d1 create compareit
#   wrangler r2 bucket create compareit-images
npm run db:remote      # apply the schema to D1
npm run db:local       # and to the local dev database

# Cloudflare AI Gateway token for Anthropic BYOK (CF_ACCOUNT_ID,
# CF_AI_GATEWAY_ID, and CF_AI_MODEL_* aliases are set in wrangler.jsonc):
# Needs Account > AI Gateway > Run + Account > Workers AI > Read for aliases.
cp .dev.vars.example .dev.vars   # then edit it, for local dev
npx wrangler secret put CF_AIG_TOKEN   # for production
```

## Develop

```bash
npx wrangler dev     # Worker + API on :8787
npm run dev          # SPA on :5173, proxying /api to :8787
```

Or run the built SPA through the Worker exactly as production does:

```bash
npm run preview
```

## Deploy

```bash
npm run deploy
```

## Cost and abuse

Every comparison is live research, so it costs real tokens: roughly a few cents
at Fast depth up to a few tens of cents at Extreme, where the model may run
dozens of searches and read component-level documentation.

Because the deployed site is public and unauthenticated, the three endpoints that
spend credits are capped per IP per hour (see `worker/lib/ratelimit.ts`) —
40 resolves, 15 comparisons, 60 chat turns — returning `429` with `Retry-After`.
Crude, but it bounds what a stranger who finds the URL can spend. If you put this
somewhere findable, put Cloudflare Access or Turnstile in front of it as well.

## Routes

| Route | |
|---|---|
| `POST /api/resolve` | SSE — identify candidates from a name or URL |
| `POST /api/compare` | SSE — run the comparison, streaming its research trace |
| `POST /api/chat` | SSE — chat grounded in a finished comparison |
| `POST /api/share` | create an unlisted share link |
| `GET /api/share/:slug` | fetch a shared comparison |
| `GET /api/img?u=` | R2-cached image proxy |
| `GET /api/health` | liveness + whether the API key is configured |
