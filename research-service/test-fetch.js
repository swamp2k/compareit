/**
 * Checks the premise the whole architecture rests on: that pages which refuse a
 * Cloudflare Worker will serve a residential connection.
 *
 * Run from a machine on the connection the service will live on:
 *   node test-fetch.js
 */
import { chromium } from "playwright";

// Measured from the deployed Worker for comparison.
const CASES = [
  ["https://www.sonos.com/en-us/shop/era-300", "403 from Worker"],
  ["https://www.bosch-home.dk/produktliste/WGB256A0SN", "401 from Worker"],
  ["https://www.elgiganten.dk/product/lyd-billede/hoejttalere/sonos-era-300-hoejttaler-sort/451863", "429 from Worker"],
  ["https://www.pricerunner.dk/pl/35-3202759256/Bundkort/MSI-MAG-B650-TOMAHAWK-WIFI-Sammenlign-Priser", "never reachable from Worker"],
  ["https://www.techradar.com/reviews/sonos-era-300", "200 from Worker (control)"],
];

const browser = await chromium.launch({ args: ["--no-sandbox"] });
const context = await browser.newContext({
  userAgent:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
    "(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
  locale: "da-DK",
  viewport: { width: 1366, height: 900 },
});
await context.route("**/*", (route) => {
  const type = route.request().resourceType();
  if (type === "image" || type === "font" || type === "media") return route.abort();
  route.continue();
});

for (const [url, workerResult] of CASES) {
  const page = await context.newPage();
  try {
    const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});

    const info = await page.evaluate(() => {
      const meta = (s) => document.querySelector(s)?.getAttribute("content")?.trim() || null;
      for (const n of document.querySelectorAll("script,style,noscript,svg,nav,header,footer,aside")) n.remove();
      const main = document.querySelector("main") ?? document.querySelector("article") ?? document.body;
      return {
        title: meta('meta[property="og:title"]') ?? document.title,
        ogImage: meta('meta[property="og:image"]'),
        chars: (main?.innerText ?? "").trim().length,
      };
    });

    const status = response?.status() ?? 0;
    console.log(
      `${status === 200 ? "OK  " : "HMM "} ${String(status).padEnd(4)} ` +
        `img=${info.ogImage ? "yes" : "no "} text=${String(info.chars).padStart(6)}  ` +
        `${new URL(url).host.padEnd(24)} (was: ${workerResult})`,
    );
    if (info.title) console.log(`         ${info.title.slice(0, 90)}`);
  } catch (err) {
    console.log(`FAIL      ${new URL(url).host.padEnd(24)} ${err.message.split("\n")[0]}`);
  } finally {
    await page.close();
  }
}

await browser.close();
