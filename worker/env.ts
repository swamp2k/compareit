export interface Env {
  /** Cloudflare AI Gateway (Anthropic BYOK).
   *  CF_ACCOUNT_ID and CF_AI_GATEWAY_ID live in wrangler.jsonc vars;
   *  set CF_AIG_TOKEN with: wrangler secret put CF_AIG_TOKEN
   *  (requires Account > AI Gateway > Run, plus Account > Workers AI > Read
   *  when using /ai/v1/messages model aliases). */
  CF_ACCOUNT_ID?: string;
  CF_AI_GATEWAY_ID?: string;
  CF_AIG_TOKEN?: string;

  /** Optional Cloudflare AI Gateway model aliases (e.g. custom/fast).
   *  When set alongside CF_ACCOUNT_ID, CF_AI_GATEWAY_ID, and CF_AIG_TOKEN,
   *  Anthropic calls use /accounts/{id}/ai/v1/messages with these aliases. */
  CF_AI_MODEL_FAST?: string;
  CF_AI_MODEL_SMART?: string;
  CF_AI_MODEL_DEEP?: string;

  /** Fallback provider keys, used when AI Gateway is not configured or for
   *  providers not routed through AI Gateway.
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
