# compareit research service

Search and page fetching, self-hosted. This is what the Worker calls instead of
a paid search API.

## Why it exists

Two reasons, and the second is the important one.

1. **Cost.** Anthropic's built-in `web_search` bills about $10 per 1,000
   queries. An Extreme comparison issues ~20, so search alone was roughly $0.20
   a run — comparable to the model cost.

2. **Blocking.** Every page this app most needs is hostile to datacenter IPs.
   Measured from a Cloudflare Worker:

   | Page | Result |
   |---|---|
   | sonos.com | 403 |
   | bosch-home.com | 401 |
   | elgiganten.dk | 429 |
   | Review/press coverage | 200 |

   From a home connection those mostly return 200. No amount of money fixes
   this; a residential IP does. That is why the service lives on your own
   hardware rather than on Cloudflare.

A real browser is used rather than plain HTTP because most retail product pages
render prices and specs client-side.

## What it exposes

| Route | Body | Returns |
|---|---|---|
| `POST /search` | `{query, count}` | `{results: [{title, url, snippet}]}` |
| `POST /fetch` | `{url, maxChars}` | `{url, title, ogImage, content}` |
| `GET /health` | — | service status and SearXNG reachability |

Both POST routes require `Authorization: Bearer $RESEARCH_TOKEN`.

## Setup on Unraid

```bash
cp .env.example .env
# generate the two secrets
openssl rand -hex 32   # -> RESEARCH_TOKEN
openssl rand -hex 32   # -> SEARXNG_SECRET

docker compose up -d --build
curl -H "Authorization: Bearer $RESEARCH_TOKEN" http://localhost:8080/health
```

`/health` reports whether SearXNG is answering. If it says `http 403`, the JSON
API is not enabled — check that `search.formats` in `searxng/settings.yml`
includes `json`. This is the standard first stumble and the error SearXNG
returns does not say so.

## Connecting it to the Worker

Create a Cloudflare Tunnel (Zero Trust → Networks → Tunnels), put its token in
`.env`, and point the tunnel's public hostname at `http://fetcher:8080`. Then on
the Worker side:

```bash
npx wrangler secret put RESEARCH_URL     # https://research.yourdomain.com
npx wrangler secret put RESEARCH_TOKEN   # same value as in .env
```

If you also protect that hostname with Cloudflare Access, create a service token
and add `ACCESS_CLIENT_ID` / `ACCESS_CLIENT_SECRET` as Worker secrets — the
Worker sends them automatically when both are present.

Nothing is exposed to the internet: `cloudflared` dials out, so there is no port
forwarding and no inbound firewall rule.

## Notes

- `shm_size: 1gb` is required. Chromium crashes with Docker's default 64 MB.
- The fetcher blocks images, fonts and media. `og:image` comes from the meta
  tag, so the bytes are never needed.
- Google is left enabled in SearXNG but is not the only engine. It works from a
  residential IP and will start serving CAPTCHAs if leaned on too hard, so
  results are aggregated across several engines.
