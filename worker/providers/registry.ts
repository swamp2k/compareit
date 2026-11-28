import type { Depth, ProviderId } from "../../shared/types";

export type AliasEnvKey = "CF_AI_MODEL_FAST" | "CF_AI_MODEL_SMART" | "CF_AI_MODEL_DEEP";

export interface ModelSpec {
  id: string;
  /** USD per million tokens. */
  input: number;
  output: number;
  /** Price of a cache *read*; omitted when the provider doesn't report one. */
  cachedInput?: number;
  /** Model-level overrides (fall back to provider capabilities when omitted). */
  adaptiveThinking?: boolean;
  effort?: boolean;
  /** Env var name for a Cloudflare AI Gateway model alias (e.g. custom/fast). */
  aliasEnv?: AliasEnvKey;
}

export interface ProviderSpec {
  id: ProviderId;
  label: string;
  /** Anthropic's own API when undefined. DeepSeek exposes an
   *  Anthropic-compatible surface, so one client serves both. */
  baseURL?: string;
  /** Provider slug on Cloudflare AI Gateway. When set and AI Gateway is
   *  configured, requests route through the gateway using stored BYOK
   *  credentials. */
  aiGatewaySlug?: string;
  /** Column in the `provider_keys` table / name of the fallback secret. */
  keyName: string;
  capabilities: {
    /** `output_config.effort` — Anthropic only. */
    effort: boolean;
    /** `thinking: {type: "adaptive"}` — Anthropic only; DeepSeek selects
     *  thinking by model instead. */
    adaptiveThinking: boolean;
    /** Explicit `cache_control` breakpoints. DeepSeek caches automatically
     *  and ignores the field. */
    cacheControl: boolean;
  };
  models: {
    resolve: ModelSpec;
    chat: ModelSpec;
    compare: Record<Depth, ModelSpec>;
  };
}

/* Anthropic list prices, USD per MTok. Sonnet 5 is on introductory pricing
 * ($2/$10) through 2026-08-31, after which it reverts to $3/$15 — update these
 * numbers then or the cost estimates will read low. */
const HAIKU: ModelSpec = {
  id: "claude-haiku-4-5",
  input: 1,
  output: 5,
  cachedInput: 0.1,
  adaptiveThinking: false,
  effort: false,
  aliasEnv: "CF_AI_MODEL_FAST",
};
const SONNET: ModelSpec = {
  id: "claude-sonnet-5",
  input: 2,
  output: 10,
  cachedInput: 0.2,
  aliasEnv: "CF_AI_MODEL_SMART",
};
const OPUS: ModelSpec = {
  id: "claude-opus-4-8",
  input: 5,
  output: 25,
  cachedInput: 0.5,
  aliasEnv: "CF_AI_MODEL_DEEP",
};

/* DeepSeek. `deepseek-chat` / `deepseek-reasoner` are retired on 2026-07-24 —
 * these v4 names are the current ones. */
const DS_FLASH: ModelSpec = { id: "deepseek-v4-flash", input: 0.14, output: 0.28, cachedInput: 0.0028 };
const DS_PRO: ModelSpec = { id: "deepseek-v4-pro", input: 0.435, output: 0.87, cachedInput: 0.003625 };

/**
 * Models are tiered by task, not picked once globally.
 *
 * Identification and chat are search-and-structure work that a small model
 * handles well; the comparison write-up is where judgement actually shows. An
 * earlier build used Opus for all three and cost roughly five times what this
 * does for no visible gain outside Extreme.
 */
export const PROVIDERS: Record<ProviderId, ProviderSpec> = {
  anthropic: {
    id: "anthropic",
    label: "Claude",
    aiGatewaySlug: "anthropic",
    keyName: "ANTHROPIC_API_KEY",
    capabilities: { effort: true, adaptiveThinking: true, cacheControl: true },
    models: {
      resolve: HAIKU,
      chat: HAIKU,
      compare: { fast: SONNET, normal: SONNET, detailed: SONNET, extreme: OPUS },
    },
  },
  deepseek: {
    id: "deepseek",
    label: "DeepSeek",
    baseURL: "https://api.deepseek.com/anthropic",
    keyName: "DEEPSEEK_API_KEY",
    capabilities: { effort: false, adaptiveThinking: false, cacheControl: false },
    models: {
      resolve: DS_FLASH,
      chat: DS_FLASH,
      compare: { fast: DS_FLASH, normal: DS_PRO, detailed: DS_PRO, extreme: DS_PRO },
    },
  },
};

export function providerFor(id: string | undefined): ProviderSpec {
  const spec = PROVIDERS[(id ?? "anthropic") as ProviderId];
  if (!spec) throw new Error(`Unknown provider "${id}".`);
  return spec;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  searches: number;
  pageFetches: number;
  costUsd: number;
}

export function emptyUsage(): Usage {
  return {
    inputTokens: 0,
    outputTokens: 0,
    cachedInputTokens: 0,
    searches: 0,
    pageFetches: 0,
    costUsd: 0,
  };
}

/** Prices one turn and folds it into the running total. */
export function addTurnCost(
  usage: Usage,
  model: ModelSpec,
  turn: { input: number; output: number; cachedRead: number; cacheWrite: number },
): void {
  usage.inputTokens += turn.input + turn.cacheWrite;
  usage.outputTokens += turn.output;
  usage.cachedInputTokens += turn.cachedRead;

  const perToken = 1 / 1_000_000;
  usage.costUsd +=
    turn.input * model.input * perToken +
    // Cache writes bill at 1.25x input on Anthropic; harmless for providers
    // that never report them.
    turn.cacheWrite * model.input * 1.25 * perToken +
    turn.cachedRead * (model.cachedInput ?? model.input) * perToken +
    turn.output * model.output * perToken;
}
