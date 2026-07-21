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

   | Depth | What you get |
   |---|---|
   | Fast | Everyday overview — the handful of attributes that actually decide it |
   | Normal | The full practical comparison, every relevant axis |
   | Detailed | …plus aggregated reviews, searched in any language, presented in English |
   | Extreme | …plus the internals: VRM topology, drum and motor design, suspension damping, engine specs |

   Price is always included, preferring pricerunner.dk, in DKK, with the source
   URL and the date it was seen.

4. **Use it** — share via an unlisted link, export to PDF / Markdown / text / CSV
   / JSON, or chat with the model about the comparison it just produced.

## Stack

- **Frontend** — React 19 + Vite, no UI framework, no external fonts or CDNs
- **API** — a single Cloudflare Worker (`worker/`) serving `/api/*` and the SPA
- **Model** — Claude Opus 4.8 with server-side web search and web fetch, so every
  spec, price and review comes from a page that exists rather than from memory
- **D1** — shared comparisons (22-char unguessable slug, no password)
- **R2** — cached product images; retailer CDNs block hotlinking, and a broken
  photo on the verification screen defeats the whole point

## Setup

```bash
npm install

# One-time Cloudflare resources (already created for this account):
#   wrangler d1 create compareit
#   wrangler r2 bucket create compareit-images
npm run db:remote      # apply the schema to D1
npm run db:local       # and to the local dev database

# Your Anthropic API key — never commit it:
cp .dev.vars.example .dev.vars   # then edit it, for local dev
npx wrangler secret put ANTHROPIC_API_KEY   # for production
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

## Cost

Every comparison is live research, so it costs real tokens: roughly a few cents
at Fast depth up to a few tens of cents at Extreme, where the model may run
dozens of searches and read component-level documentation.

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
