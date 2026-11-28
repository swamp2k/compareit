import type { Env } from "../env";
import type { Candidate, Comparison, Depth } from "../../shared/types";
import { runAgent } from "../lib/agent";
import { extractJson } from "../lib/extract";
import { providerFor } from "../providers/registry";
import { resolveClientConfig, resolveModel } from "../lib/keys";
import { DEPTH_SPEC, compareSystem, compareUserMessage } from "../prompts";
import { sseResponse } from "../lib/sse";

type RawComparison = Omit<Comparison, "depth" | "products" | "generatedAt" | "usage">;

export function handleCompare(request: Request, env: Env): Response {
  return sseResponse(async (emit) => {
    const body = (await request.json()) as {
      products?: Candidate[];
      depth?: Depth;
      provider?: string;
    };
    const products = body.products ?? [];
    const depth: Depth = body.depth ?? "normal";

    if (products.length < 2) throw new Error("Confirm at least two products before comparing.");
    if (products.length > 5) throw new Error("Compare at most five products at a time.");
    if (!(depth in DEPTH_SPEC)) throw new Error(`Unknown comparison depth "${depth}".`);

    const spec = DEPTH_SPEC[depth];
    const provider = providerFor(body.provider);
    const clientConfig = await resolveClientConfig(env, provider);
    const model = resolveModel(env, provider.models.compare[depth], clientConfig);

    emit({
      type: "status",
      message: `Researching ${products.length} products at ${depth} depth with ${provider.label}…`,
    });

    const { text, usage } = await runAgent(env, {
      provider,
      model,
      clientConfig,
      system: compareSystem(depth, products.length),
      userMessage: compareUserMessage(products, depth),
      maxTokens: spec.maxTokens,
      effort: spec.effort,
      maxSearches: spec.maxSearches,
      emit,
      metadata: { app: "compareit", route: "compare", provider: provider.id, depth },
    });

    emit({ type: "status", message: "Assembling the comparison…" });

    const raw = extractJson<RawComparison>(text);
    const comparison: Comparison = {
      category: raw.category ?? "",
      depth,
      products,
      sections: sanitizeSections(raw.sections ?? [], products.length),
      prices: Array.isArray(raw.prices) ? raw.prices : [],
      reviews: Array.isArray(raw.reviews) ? raw.reviews : [],
      verdict: raw.verdict ?? { summary: "", perProduct: [], recommendation: "" },
      sources: Array.isArray(raw.sources) ? raw.sources : [],
      generatedAt: new Date().toISOString(),
      usage,
    };

    emit({ type: "comparison", comparison });
  });
}

/** Guarantees every row has exactly one value per product, so the table can't
 *  silently shift a column and attribute a spec to the wrong product. */
function sanitizeSections(sections: Comparison["sections"], count: number): Comparison["sections"] {
  return sections
    .filter((section) => Array.isArray(section?.rows))
    .map((section) => ({
      title: section.title ?? "",
      rows: section.rows.map((row) => {
        const values = Array.isArray(row.values) ? row.values.map(String) : [];
        while (values.length < count) values.push("—");
        return {
          label: row.label ?? "",
          values: values.slice(0, count),
          winner:
            typeof row.winner === "number" && row.winner >= 0 && row.winner < count
              ? row.winner
              : null,
          note: row.note ?? null,
        };
      }),
    }));
}
