export interface Env {
  /** Set with: wrangler secret put ANTHROPIC_API_KEY */
  ANTHROPIC_API_KEY: string;
  DB: D1Database;
  IMAGES: R2Bucket;
  ASSETS: Fetcher;
}
