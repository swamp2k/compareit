export interface Env {
  /** Fallback provider keys, used until keys are set in the admin settings.
   *  Set with: wrangler secret put ANTHROPIC_API_KEY */
  ANTHROPIC_API_KEY?: string;
  DEEPSEEK_API_KEY?: string;

  /** Self-hosted search/scrape service, e.g. https://research.example.com */
  RESEARCH_URL?: string;
  RESEARCH_TOKEN?: string;

  /** Cloudflare Access service token, when the research hostname sits behind Access. */
  ACCESS_CLIENT_ID?: string;
  ACCESS_CLIENT_SECRET?: string;

  DB: D1Database;
  IMAGES: R2Bucket;
  ASSETS: Fetcher;
}
