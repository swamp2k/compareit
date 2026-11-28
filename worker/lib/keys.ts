import type { Env } from "../env";
import type { ModelSpec, ProviderSpec } from "../providers/registry";
import { PROVIDERS } from "../providers/registry";
import type { ProviderOption } from "../../shared/types";

export interface ProviderClientConfig {
  apiKey: string | null;
  authToken?: string | null;
  baseURL?: string;
  defaultHeaders?: Record<string, string | null>;
  viaAiGateway: boolean;
  useAliases: boolean;
}

export function isAiGatewayConfigured(env: Env): boolean {
  return Boolean(env.CF_ACCOUNT_ID && env.CF_AI_GATEWAY_ID && env.CF_AIG_TOKEN);
}

export function hasAiGatewayAliases(env: Env): boolean {
  return Boolean(
    env.CF_AI_MODEL_FAST?.trim() ||
      env.CF_AI_MODEL_SMART?.trim() ||
      env.CF_AI_MODEL_DEEP?.trim(),
  );
}

export function resolveModel(
  env: Env,
  model: ModelSpec,
  clientConfig: ProviderClientConfig,
): ModelSpec {
  if (!clientConfig.useAliases || !model.aliasEnv) return model;
  const alias = env[model.aliasEnv]?.trim();
  return alias ? { ...model, id: alias } : model;
}

/**
 * Resolves the client configuration (credentials, baseURL, headers) for a provider.
 *
 * Providers with `aiGatewaySlug` route through Cloudflare AI Gateway using
 * stored BYOK credentials when `CF_ACCOUNT_ID`, `CF_AI_GATEWAY_ID`, and
 * `CF_AIG_TOKEN` are configured. When model aliases (`CF_AI_MODEL_*`) are set,
 * requests use `/accounts/{id}/ai/v1/messages` so `custom/*` aliases resolve
 * on the gateway; otherwise they use the provider-native gateway endpoint.
 */
export async function resolveClientConfig(
  env: Env,
  spec: ProviderSpec,
): Promise<ProviderClientConfig> {
  if (spec.aiGatewaySlug && isAiGatewayConfigured(env)) {
    if (hasAiGatewayAliases(env)) {
      return {
        apiKey: null,
        authToken: env.CF_AIG_TOKEN!,
        baseURL: `https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/ai`,
        defaultHeaders: {
          "cf-aig-gateway-id": env.CF_AI_GATEWAY_ID!,
          "x-api-key": null,
        },
        viaAiGateway: true,
        useAliases: true,
      };
    }

    return {
      apiKey: "placeholder",
      baseURL: `https://gateway.ai.cloudflare.com/v1/${env.CF_ACCOUNT_ID}/${env.CF_AI_GATEWAY_ID}/${spec.aiGatewaySlug}`,
      defaultHeaders: {
        "cf-aig-authorization": `Bearer ${env.CF_AIG_TOKEN}`,
        "x-api-key": null,
        Authorization: null,
      },
      viaAiGateway: true,
      useAliases: false,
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
    useAliases: false,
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
