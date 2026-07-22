import express from "express";
import { chromium } from "playwright";

/**
 * compareit research service.
 *
 * Runs on the user's own hardware and gives the Worker two things it cannot do
 * itself:
 *
 *  - search, via a local SearXNG instance, with no per-query API bill
 *  - page fetching from a residential IP, which is the whole point — the brand
 *    and retailer pages this app depends on (sonos.com, bosch-home.com,
 *    elgiganten.dk, pricerunner.dk) answer a datacenter fetch with 401/403/429
 *    and answer a home connection normally
 *
 * A real browser is used rather than plain HTTP because most retail product
 * pages render their specs and prices client-side.
 */

const PORT = Number(process.env.PORT ?? 8080);
const TOKEN = process.env.RESEARCH_TOKEN ?? "";
const SEARXNG_URL = (process.env.SEARXNG_URL ?? "http://searxng:8080").replace(/\/$/, "");
const NAV_TIMEOUT_MS = Number(process.env.NAV_TIMEOUT_MS ?? 25000);

if (!TOKEN) {
  console.warn("RESEARCH_TOKEN is not set — the service will accept unauthenticated requests.");
}

const app = express();
app.use(express.json({ limit: "256kb" }));

app.use((req, res, next) => {
  if (req.path === "/health") return next();
  if (!TOKEN) return next();
  const provided = (req.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (provided !== TOKEN) return res.status(401).json({ error: "Unauthorized." });
  next();
});

/* ------------------------------------------------------------------ browser */

let browserPromise = null;

async function getBrowser() {
  if (!browserPromise) {
    browserPromise = chromium.launch({
      args: [
        "--no-sandbox",
        "--disable-dev-shm-usage",
        "--disable-blink-features=AutomationControlled",
      ],
    });
    // A crashed browser must not poison every later request.
    browserPromise.then((browser) => {
      browser.on("disconnected", () => {
        browserPromise = null;
      });
    });
  }
  return browserPromise;
}

/* ------------------------------------------------------------------- search */

app.post("/search", async (req, res) => {
  const query = String(req.body?.query ?? "").trim();
  const count = Math.min(Math.max(Number(req.body?.count ?? 6), 1), 10);
  if (!query) return res.status(400).json({ error: "Missing query." });

  try {
    const url = new URL(`${SEARXNG_URL}/search`);
    url.searchParams.set("q", query);
    url.searchParams.set("format", "json");
    url.searchParams.set("safesearch", "0");

    const response = await fetch(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(20000),
    });

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      // The single most common misconfiguration, worth naming explicitly.
      const hint = response.status === 403
        ? " (is `search.formats` in settings.yml missing `json`?)"
        : "";
      throw new Error(`SearXNG returned HTTP ${response.status}${hint}. ${body.slice(0, 200)}`);
    }

    const data = await response.json();
    const results = (data.results ?? []).slice(0, count).map((r) => ({
      title: String(r.title ?? "").slice(0, 200),
      url: String(r.url ?? ""),
      snippet: String(r.content ?? "").slice(0, 400),
    }));

    res.json({ query, results });
  } catch (err) {
    console.error("search failed:", err.message);
    res.status(502).json({ error: `Search failed: ${err.message}` });
  }
});

/* -------------------------------------------------------------------- fetch */

app.post("/fetch", async (req, res) => {
  const url = String(req.body?.url ?? "").trim();
  const maxChars = Math.min(Math.max(Number(req.body?.maxChars ?? 12000), 200), 40000);

  if (!/^https?:\/\//i.test(url)) {
    return res.status(400).json({ error: "Missing or non-HTTP url." });
  }

  let context;
  try {
    const browser = await getBrowser();
    context = await browser.newContext({
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
        "(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
      locale: "da-DK",
      viewport: { width: 1366, height: 900 },
      // A residential IP alone is not enough. sonos.com returns 403 to a
      // default Playwright context and 200 once the request carries the client
      // hints a real Chrome sends — the mismatch between the UA string and the
      // missing sec-ch-ua headers is itself the tell.
      extraHTTPHeaders: {
        "accept-language": "da-DK,da;q=0.9,en-US;q=0.8,en;q=0.7",
        "sec-ch-ua":
          '"Chromium";v="125", "Google Chrome";v="125", "Not.A/Brand";v="24"',
        "sec-ch-ua-mobile": "?0",
        "sec-ch-ua-platform": '"Windows"',
        "upgrade-insecure-requests": "1",
      },
    });

    // The other half of the same fix: `navigator.webdriver` is true under
    // automation and is the first thing bot detection looks at.
    await context.addInitScript(() => {
      Object.defineProperty(navigator, "webdriver", { get: () => undefined });
    });

    // Images, fonts and media are pure cost here: og:image is read from the
    // meta tag, and we never render anything visually.
    await context.route("**/*", (route) => {
      const type = route.request().resourceType();
      if (type === "image" || type === "font" || type === "media") return route.abort();
      route.continue();
    });

    const page = await context.newPage();
    page.setDefaultTimeout(NAV_TIMEOUT_MS);

    const response = await page.goto(url, {
      waitUntil: "domcontentloaded",
      timeout: NAV_TIMEOUT_MS,
    });

    // Give client-rendered specs a moment to appear, but never hang on a page
    // that keeps a socket open forever.
    await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});

    const status = response?.status() ?? 0;
    if (status >= 400) {
      throw new Error(`Page returned HTTP ${status}.`);
    }

    const extracted = await page.evaluate(() => {
      const meta = (selector) =>
        document.querySelector(selector)?.getAttribute("content")?.trim() || null;

      const ogImage =
        meta('meta[property="og:image"]') ??
        meta('meta[name="og:image"]') ??
        meta('meta[name="twitter:image"]') ??
        document.querySelector("link[rel='image_src']")?.getAttribute("href") ??
        null;

      for (const node of document.querySelectorAll(
        "script, style, noscript, svg, nav, header, footer, aside, iframe, [aria-hidden='true']",
      )) {
        node.remove();
      }

      const main =
        document.querySelector("main") ??
        document.querySelector("article") ??
        document.querySelector("#content") ??
        document.body;

      return {
        title: meta('meta[property="og:title"]') ?? document.title?.trim() ?? null,
        ogImage,
        text: (main?.innerText ?? "").replace(/[ \t ]+/g, " ").replace(/\n{3,}/g, "\n\n").trim(),
      };
    });

    const absoluteImage = extracted.ogImage
      ? new URL(extracted.ogImage, page.url()).toString()
      : null;

    res.json({
      url: page.url(),
      title: extracted.title,
      ogImage: absoluteImage,
      content: extracted.text.slice(0, maxChars),
    });
  } catch (err) {
    console.error(`fetch failed for ${url}:`, err.message);
    res.status(502).json({ error: err.message });
  } finally {
    await context?.close().catch(() => {});
  }
});

/* ------------------------------------------------------------------- health */

app.get("/health", async (_req, res) => {
  let searxng = "unknown";
  try {
    const probe = await fetch(`${SEARXNG_URL}/search?q=test&format=json`, {
      signal: AbortSignal.timeout(8000),
    });
    searxng = probe.ok ? "ok" : `http ${probe.status}`;
  } catch (err) {
    searxng = err.message;
  }
  res.json({ ok: true, searxng, authRequired: Boolean(TOKEN) });
});

app.listen(PORT, () => console.log(`research service listening on :${PORT}`));

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, async () => {
    const browser = await browserPromise?.catch(() => null);
    await browser?.close().catch(() => {});
    process.exit(0);
  });
}
