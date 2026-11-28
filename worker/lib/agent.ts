import Anthropic from "@anthropic-ai/sdk";
import type { Env } from "../env";
import type { RunUsage, StreamEvent } from "../../shared/types";
import type { ModelSpec, ProviderSpec, Usage } from "../providers/registry";
import { addTurnCost, emptyUsage } from "../providers/registry";
import type { ProviderClientConfig } from "./keys";
import { fetchPage, isResearchConfigured, webSearch } from "./research";

export type Effort = "low" | "medium" | "high" | "xhigh";

const CLIENT_WEB_SEARCH_TOOL: Anthropic.Messages.Tool = {
  name: "web_search",
  description:
    "Search the web. Returns titles, URLs and short snippets. Snippets are " +
    "rarely enough on their own — follow up with fetch_page on the URLs that " +
    "look authoritative.",
  input_schema: {
    type: "object",
    properties: {
      query: { type: "string", description: "The search query." },
      count: {
        type: "integer",
        description: "How many results to return (1-8, default 6).",
      },
    },
    required: ["query"],
  },
};

const FETCH_PAGE_TOOL: Anthropic.Messages.Tool = {
  name: "fetch_page",
  description:
    "Fetch one web page and return its readable text plus its main image URL. " +
    "Use this to read specs, prices and reviews properly rather than guessing " +
    "from a search snippet.",
  input_schema: {
    type: "object",
    properties: {
      url: { type: "string", description: "Absolute URL of the page to read." },
    },
    required: ["url"],
  },
};

export interface AgentOptions {
  provider: ProviderSpec;
  model: ModelSpec;
  clientConfig: ProviderClientConfig;
  system: string;
  userMessage: string;
  maxTokens: number;
  effort: Effort;
  /** Stop offering tools once this many searches have run. */
  maxSearches: number;
  emit?: (event: StreamEvent) => void;
  /** Stream assistant prose to the client (chat does; the JSON-producing
   *  routes only report progress). */
  streamText?: boolean;
  /** Optional metadata tagged onto AI Gateway logs via `cf-aig-metadata`. */
  metadata?: Record<string, string | number | boolean>;
}

export interface AgentResult {
  text: string;
  usage: RunUsage;
}

/** Tool results older than this many turns are replaced with a stub. */
const KEEP_FULL_RESULTS_FOR_TURNS = 3;
const MAX_TURNS = 24;

export async function runAgent(env: Env, opts: AgentOptions): Promise<AgentResult> {
  const defaultHeaders: Record<string, string | null> = {
    ...(opts.clientConfig.defaultHeaders ?? {}),
  };
  if (opts.clientConfig.viaAiGateway && opts.metadata) {
    defaultHeaders["cf-aig-metadata"] = JSON.stringify(opts.metadata);
  }

  const client = new Anthropic({
    apiKey: opts.clientConfig.apiKey,
    authToken: opts.clientConfig.authToken ?? undefined,
    baseURL: opts.clientConfig.baseURL,
    ...(Object.keys(defaultHeaders).length > 0 ? { defaultHeaders } : {}),
  });

  const messages: Anthropic.MessageParam[] = [
    { role: "user", content: opts.userMessage },
  ];
  const usage: Usage = emptyUsage();
  const emit = opts.emit;
  const useAnthropicWebSearch = !isResearchConfigured(env) && opts.provider.id === "anthropic";
  let text = "";

  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const toolsExhausted = usage.searches >= opts.maxSearches;

    const params: Record<string, unknown> = {
      model: opts.model.id,
      max_tokens: opts.maxTokens,
      messages,
      system: opts.provider.capabilities.cacheControl
        ? [{ type: "text", text: opts.system, cache_control: { type: "ephemeral" } }]
        : opts.system,
    };
    // Withdrawing the tools is what actually ends the research phase — a model
    // that still has a search tool will keep reaching for it.
    if (!toolsExhausted) {
      if (useAnthropicWebSearch) {
        const remainingSearches = Math.max(1, opts.maxSearches - usage.searches);
        const serverSearchTool: Anthropic.Messages.WebSearchTool20250305 = {
          type: "web_search_20250305",
          name: "web_search",
          max_uses: remainingSearches,
          user_location: {
            type: "approximate",
            country: "DK",
            timezone: "Europe/Copenhagen",
          },
        };
        params.tools = [serverSearchTool, FETCH_PAGE_TOOL];
      } else {
        params.tools = [CLIENT_WEB_SEARCH_TOOL, FETCH_PAGE_TOOL];
      }
    }
    const supportsAdaptiveThinking =
      opts.model.adaptiveThinking ?? opts.provider.capabilities.adaptiveThinking;
    const supportsEffort = opts.model.effort ?? opts.provider.capabilities.effort;

    if (supportsAdaptiveThinking) {
      params.thinking = { type: "adaptive", display: "summarized" };
    }
    if (supportsEffort) {
      params.output_config = { effort: opts.effort };
    }

    const stream = client.messages.stream(params as never);
    const pendingInputs = new Map<number, string>();
    const serverToolInputs = new Map<number, { name: string; json: string }>();

    for await (const event of stream) {
      if (event.type === "content_block_start") {
        const block = event.content_block as { type: string; name?: string; content?: unknown };
        if (block.type === "tool_use") {
          pendingInputs.set(event.index, "");
        } else if (block.type === "server_tool_use") {
          serverToolInputs.set(event.index, { name: block.name ?? "web_search", json: "" });
        } else if (block.type === "web_search_tool_result" && Array.isArray(block.content)) {
          const items = block.content as Array<{ title?: string }>;
          emit?.({
            type: "tool",
            name: "search_result",
            detail: [`${items.length} results`, ...items.slice(0, 2).map((h) => h.title).filter(Boolean)].join(" · "),
          });
        }
      } else if (event.type === "content_block_delta") {
        const delta = event.delta as {
          type: string;
          text?: string;
          thinking?: string;
          partial_json?: string;
        };
        if (delta.type === "thinking_delta" && delta.thinking) {
          emit?.({ type: "thinking", text: delta.thinking });
        } else if (delta.type === "text_delta" && delta.text) {
          text += delta.text;
          if (opts.streamText) emit?.({ type: "text", text: delta.text });
          else emit?.({ type: "progress", chars: text.length });
        } else if (delta.type === "input_json_delta" && delta.partial_json) {
          if (pendingInputs.has(event.index)) {
            pendingInputs.set(event.index, (pendingInputs.get(event.index) ?? "") + delta.partial_json);
          }
          const serverInput = serverToolInputs.get(event.index);
          if (serverInput) {
            serverInput.json += delta.partial_json;
          }
        }
      } else if (event.type === "content_block_stop") {
        const serverInput = serverToolInputs.get(event.index);
        if (serverInput) {
          try {
            const parsed = JSON.parse(serverInput.json) as { query?: string };
            if (parsed?.query) {
              emit?.({ type: "tool", name: "web_search", detail: String(parsed.query) });
            }
          } catch {
            /* ignore partial/non-JSON server tool input */
          }
          serverToolInputs.delete(event.index);
        }
      }
    }

    const message = await stream.finalMessage();

    addTurnCost(usage, opts.model, {
      input: message.usage.input_tokens ?? 0,
      output: message.usage.output_tokens ?? 0,
      cachedRead: message.usage.cache_read_input_tokens ?? 0,
      cacheWrite: message.usage.cache_creation_input_tokens ?? 0,
    });

    const serverSearches = message.usage.server_tool_use?.web_search_requests ?? 0;
    if (serverSearches > 0) {
      usage.searches += serverSearches;
      // Anthropic built-in web_search bills $10 per 1,000 searches.
      usage.costUsd += serverSearches * 0.01;
    }

    if (message.stop_reason === "refusal") {
      throw new Error("The model declined this request.");
    }
    if (message.stop_reason === "max_tokens") {
      throw new Error(
        "The response was cut off before it finished. Try a shallower depth, or fewer products.",
      );
    }
    if (message.stop_reason === "pause_turn") {
      messages.push({ role: "assistant", content: message.content });
      continue;
    }

    const toolUses = message.content.filter(
      (block): block is Anthropic.ToolUseBlock => block.type === "tool_use",
    );

    if (message.stop_reason !== "tool_use" || toolUses.length === 0) {
      const finalUsage: RunUsage = {
        provider: opts.provider.id,
        model: opts.model.id,
        ...usage,
      };
      emit?.({ type: "usage", usage: finalUsage });
      return { text, usage: finalUsage };
    }

    messages.push({ role: "assistant", content: message.content });

    const results = await Promise.all(
      toolUses.map((toolUse) => executeTool(env, toolUse, usage, emit)),
    );
    messages.push({ role: "user", content: results });

    trimOldToolResults(messages);
  }

  throw new Error("Research did not converge. Try a narrower comparison or a shallower depth.");
}

async function executeTool(
  env: Env,
  toolUse: Anthropic.ToolUseBlock,
  usage: Usage,
  emit?: (event: StreamEvent) => void,
): Promise<Anthropic.ToolResultBlockParam> {
  const input = (toolUse.input ?? {}) as { query?: string; count?: number; url?: string };

  try {
    if (toolUse.name === "web_search") {
      const query = (input.query ?? "").trim();
      if (!query) throw new Error("Empty query.");
      emit?.({ type: "tool", name: "web_search", detail: query });

      const hits = await webSearch(env, query, input.count ?? 6);
      usage.searches++;
      emit?.({
        type: "tool",
        name: "search_result",
        detail: [`${hits.length} results`, ...hits.slice(0, 2).map((h) => h.title)].join(" · "),
      });

      if (hits.length === 0) {
        return { type: "tool_result", tool_use_id: toolUse.id, content: "No results." };
      }
      // A compact list costs meaningfully fewer tokens than JSON, and this text
      // is re-sent on every subsequent turn.
      const body = hits
        .map((hit, i) => `${i + 1}. ${hit.title}\n   ${hit.url}\n   ${hit.snippet}`)
        .join("\n");
      return { type: "tool_result", tool_use_id: toolUse.id, content: body };
    }

    if (toolUse.name === "fetch_page") {
      const url = (input.url ?? "").trim();
      if (!url) throw new Error("Empty URL.");
      emit?.({ type: "tool", name: "web_fetch", detail: url });

      const page = await fetchPage(env, url);
      usage.pageFetches++;
      emit?.({ type: "tool", name: "fetch_result", detail: url });

      const header = [
        `URL: ${page.url}`,
        page.title ? `Title: ${page.title}` : null,
        page.ogImage ? `Main image: ${page.ogImage}` : null,
      ]
        .filter(Boolean)
        .join("\n");
      return {
        type: "tool_result",
        tool_use_id: toolUse.id,
        content: `${header}\n\n${page.content}`,
      };
    }

    throw new Error(`Unknown tool "${toolUse.name}".`);
  } catch (err) {
    // Hand the failure back rather than aborting: a blocked page is normal, and
    // the model should try a different source instead of the run dying.
    return {
      type: "tool_result",
      tool_use_id: toolUse.id,
      content: err instanceof Error ? err.message : String(err),
      is_error: true,
    };
  }
}

/**
 * Replaces the bodies of older tool results with a stub.
 *
 * Every tool result stays in the message history and is re-billed on every
 * later turn, so a long research loop pays for its early search results dozens
 * of times over. This was the single largest cost in an earlier build — one
 * runaway run spent more on re-reading stale results than on everything else
 * combined. The model has already extracted what it needed by the time a result
 * is a few turns old.
 */
function trimOldToolResults(messages: Anthropic.MessageParam[]): void {
  const cutoff = messages.length - KEEP_FULL_RESULTS_FOR_TURNS * 2;

  for (let i = 0; i < cutoff; i++) {
    const message = messages[i];
    if (message.role !== "user" || !Array.isArray(message.content)) continue;

    message.content = message.content.map((block) => {
      if (
        typeof block === "object" &&
        block.type === "tool_result" &&
        typeof block.content === "string" &&
        block.content.length > 200
      ) {
        return {
          ...block,
          content: "[earlier result omitted — already summarised in the reasoning above]",
        };
      }
      return block;
    });
  }
}
