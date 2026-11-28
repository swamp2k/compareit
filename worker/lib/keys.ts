import type { Env } from "../env";
import type { ProviderSpec } from "../providers/registry";
import { PROVIDERS } from "../providers/registry";
import type { ProviderOption } from "../../shared/types";

export interface ProviderClientConfig {
  apiKey: string;
  baseURL?: string;
  defaultHeaders?: Record<string, string | null>;
  viaAiGateway: boolean;
}

export function isAiGatewayConfigured(env: Env): boolean {
  return Boolean(env.CF_ACCOUNT_ID && env.CF_AI_GATEWAY_ID && env.CF_AIG_TOKEN);
}

/**
 * Resolves the client configuration (credentials, baseURL, headers) for a provider.
 *
 * Providers with `aiGatewaySlug` route through Cloudflare AI Gateway using
 * stored BYOK credentials when `CF_ACCOUNT_ID`, `CF_AI_GATEWAY_ID`, and
 * `CF_AIG_TOKEN` are configured, falling back to direct provider secrets
 * otherwise.
 */
export async function resolveClientConfig(
  env: Env,
  spec: ProviderSpec,
): Promise<ProviderClientConfig> {
  if (spec.aiGatewaySlug && isAiGatewayConfigured(env)) {
    return {
      apiKey: "placeholder",
      baseURL: `https://gateway.ai.cloudflare.com/v1/${env.CF_ACCOUNT_ID}/${env.CF_AI_GATEWAY_ID}/${spec.aiGatewaySlug}`,
      defaultHeaders: {
        "cf-aig-authorization": `Bearer ${env.CF_AIG_TOKEN}`,
        "x-api-key": null,
        Authorization: null,
      },
      viaAiGateway: true,
    };
  }

  const key = (env as unknown as Record<string, string | undefined>)[spec.keyName];
  if (!key) {
    if (spec.aiGatewaySlug) {
      throw new Error(
        `No AI Gateway token or API key configured for ${spec.label}. ` +
          `Set CF_AIG_TOKEN (for AI Gateway BYOK) with: wrangler secret put CF_AIG_TOKEN, ` +
          `or set ${spec.keyName} with: wrangler secret put ${spec.keyName}`,
      );
    }
    throw new Error(
      `No API key configured for ${spec.label}. ` +
        `Set it with: wrangler secret put ${spec.keyName}`,
    );
  }

  return {
    apiKey: key,
    baseURL: spec.baseURL,
    viaAiGateway: false,
  };
}

export function providerOptions(env: Env): ProviderOption[] {
  const bag = env as unknown as Record<string, string | undefined>;
  const gatewayReady = isAiGatewayConfigured(env);

  return Object.values(PROVIDERS).map((spec) => {
    const available = (Boolean(spec.aiGatewaySlug) && gatewayReady) || Boolean(bag[spec.keyName]);
    return {
      id: spec.id,
      label: spec.label,
      available,
      reason: available
        ? undefined
        : spec.aiGatewaySlug
          ? "no AI Gateway token or API key configured"
          : "no API key configured",
    };
  });
}
