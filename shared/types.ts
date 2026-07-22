/** Types shared between the Worker API and the React SPA. */

export type Depth = "fast" | "normal" | "detailed" | "extreme";

export type ProviderId = "anthropic" | "deepseek";

export interface ProviderOption {
  id: ProviderId;
  label: string;
  /** False when no API key is configured for it, or the admin has not granted
   *  this user access to it. */
  available: boolean;
  reason?: string;
}

/** Token and money spent producing one result. */
export interface RunUsage {
  provider: ProviderId;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  searches: number;
  pageFetches: number;
  costUsd: number;
}

export const DEPTHS: { id: Depth; label: string; blurb: string }[] = [
  { id: "fast", label: "Fast", blurb: "Everyday quick overview — the handful of things that actually decide it." },
  { id: "normal", label: "Normal", blurb: "The full practical comparison with real detail on every relevant axis." },
  { id: "detailed", label: "Detailed", blurb: "Everything in Normal, plus aggregated owner and press reviews from any language." },
  { id: "extreme", label: "Extreme", blurb: "All of the above, plus the nitty-gritty internals — components, materials, tolerances." },
];

/** One candidate product returned by verification. Never assume a candidate is
 *  the right one: the user confirms every pick. */
export interface Candidate {
  id: string;
  name: string;
  brand: string;
  model: string;
  /** Trim / configuration / edition, if the product line has them. */
  variant: string | null;
  /** Model year or generation, e.g. "2023" or "Gen 4". */
  year: string | null;
  releaseDate: string | null;
  category: string;
  /** Short phrases that tell this candidate apart from its siblings. */
  keyIdentifiers: string[];
  /** Why this one might be confused with another candidate. */
  disambiguation: string | null;
  imageUrl: string | null;
  sourceUrl: string | null;
  /** Extra pages that likely show this product, tried in turn when scraping a
   *  photo — brand and retailer pages routinely block automated fetches. */
  imageSources: string[];
  confidence: number;
}

export interface ResolveResult {
  query: string;
  /** True when the input was a URL that we scraped before identifying. */
  fromUrl: boolean;
  scrapedTitle: string | null;
  candidates: Candidate[];
  /** Set when nothing could be identified with confidence. */
  notes: string | null;
}

export interface Row {
  label: string;
  /** One entry per product, index-aligned with `products`. */
  values: string[];
  /** Index of the product that wins this row, or null when it's a wash or
   *  not a "better/worse" attribute at all. */
  winner: number | null;
  note: string | null;
}

export interface Section {
  title: string;
  rows: Row[];
}

export interface PriceEntry {
  productIndex: number;
  amount: number | null;
  currency: string;
  retailer: string | null;
  url: string | null;
  asOf: string | null;
  note: string | null;
}

export interface ReviewEntry {
  productIndex: number;
  score: number | null;
  scale: number | null;
  sampleSize: string | null;
  summary: string;
  pros: string[];
  cons: string[];
  sources: { name: string; url: string | null; language: string | null }[];
}

export interface VerdictPerProduct {
  productIndex: number;
  bestFor: string;
  pros: string[];
  cons: string[];
}

export interface Verdict {
  summary: string;
  perProduct: VerdictPerProduct[];
  recommendation: string;
}

export interface Comparison {
  category: string;
  depth: Depth;
  products: Candidate[];
  sections: Section[];
  prices: PriceEntry[];
  reviews: ReviewEntry[];
  verdict: Verdict;
  sources: { title: string; url: string }[];
  generatedAt: string;
  usage?: RunUsage;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

/** Server-sent event payloads emitted by /api/compare and /api/chat. */
export type StreamEvent =
  | { type: "status"; message: string }
  | { type: "tool"; name: string; detail: string }
  | { type: "thinking"; text: string }
  | { type: "text"; text: string }
  | { type: "progress"; chars: number }
  | { type: "usage"; usage: RunUsage }
  | { type: "resolved"; result: ResolveResult }
  | { type: "comparison"; comparison: Comparison }
  | { type: "done" }
  | { type: "error"; message: string };
