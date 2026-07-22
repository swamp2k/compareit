import type { Env } from "../env";
import type { ProviderSpec } from "../providers/registry";
import { PROVIDERS } from "../providers/registry";
import type { ProviderOption } from "../../shared/types";

/**
 * Resolves the API key for a provider.
 *
 * Keys will move into the admin settings page (encrypted in D1) in a later
 * step; until then they come from Worker secrets. Both paths land here so the
 * call sites never change.
 */
export async function resolveKey(env: Env, spec: ProviderSpec): Promise<string> {
  const key = (env as unknown as Record<string, string | undefined>)[spec.keyName];
  if (!key) {
    throw new Error(
      `No API key configured for ${spec.label}. ` +
        `Set it with: wrangler secret put ${spec.keyName}`,
    );
  }
  return key;
}

export function providerOptions(env: Env): ProviderOption[] {
  const bag = env as unknown as Record<string, string | undefined>;
  return Object.values(PROVIDERS).map((spec) => ({
    id: spec.id,
    label: spec.label,
    available: Boolean(bag[spec.keyName]),
    reason: bag[spec.keyName] ? undefined : "no API key configured",
  }));
}
