/**
 * Sonos still 403s from a residential IP, so the block is headless detection
 * rather than the network. This tries the two cheap mitigations.
 */
import { chromium } from "playwright";

const TARGETS = [
  "https://www.sonos.com/en-us/shop/era-300",
  "https://www.bosch-home.dk/produkter/vaskemaskiner",
];

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36";

async function attempt(label, launchOptions, contextExtras = {}) {
  let browser;
  try {
    browser = await chromium.launch(launchOptions);
  } catch (err) {
    console.log(`${label.padEnd(34)} unavailable: ${err.message.split("\n")[0].slice(0, 70)}`);
    return;
  }

  const context = await browser.newContext({
    userAgent: UA,
    locale: "da-DK",
    viewport: { width: 1366, height: 900 },
    extraHTTPHeaders: {
      "accept-language": "da-DK,da;q=0.9,en;q=0.8",
      "sec-ch-ua": '"Chromium";v="125", "Google Chrome";v="125", "Not.A/Brand";v="24"',
      "sec-ch-ua-platform": '"Windows"',
      "upgrade-insecure-requests": "1",
    },
    ...contextExtras,
  });

  // The single most reliable tell: navigator.webdriver === true.
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "webdriver", { get: () => undefined });
  });

  for (const url of TARGETS) {
    const page = await context.newPage();
    try {
      const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
      const chars = await page.evaluate(() => document.body?.innerText?.trim().length ?? 0);
      console.log(
        `${label.padEnd(34)} ${String(response?.status() ?? 0).padEnd(5)} text=${String(chars).padStart(6)}  ${new URL(url).host}`,
      );
    } catch (err) {
      console.log(`${label.padEnd(34)} FAIL  ${new URL(url).host} ${err.message.split("\n")[0].slice(0, 50)}`);
    } finally {
      await page.close();
    }
  }
  await browser.close();
}

await attempt("bundled chromium (baseline)", { args: ["--no-sandbox"] });
await attempt("chromium + anti-automation flag", {
  args: ["--no-sandbox", "--disable-blink-features=AutomationControlled"],
});
await attempt("real Chrome channel", {
  channel: "chrome",
  args: ["--no-sandbox", "--disable-blink-features=AutomationControlled"],
});
