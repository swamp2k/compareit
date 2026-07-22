import Anthropic from "@anthropic-ai/sdk";
import type { Env } from "../env";
import type { StreamEvent } from "../../shared/types";

export const MODEL = "claude-opus-4-8";

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export function client(env: Env): Anthropic {
  if (!env.ANTHROPIC_API_KEY) {
    throw new Error(
      "ANTHROPIC_API_KEY is not set. Run: wrangler secret put ANTHROPIC_API_KEY " +
        "(or add it to .dev.vars for local development).",
    );
  }
  return new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
}

/** Web search + web fetch, biased toward Danish retail so prices come back in DKK. */
export function researchTools(maxSearches: number): Anthropic.Messages.ToolUnion[] {
  return [
    {
      type: "web_search_20260209",
      name: "web_search",
      max_uses: maxSearches,
      user_location: {
        type: "approximate",
        country: "DK",
        timezone: "Europe/Copenhagen",
      },
    },
    {
      type: "web_fetch_20260209",
      name: "web_fetch",
      max_uses: Math.ceil(maxSearches / 2),
      max_content_tokens: 30_000,
    },
  ];
}

export interface AgentOptions {
  system: string;
  messages: Anthropic.MessageParam[];
  maxTokens: number;
  effort: Effort;
  tools?: Anthropic.Messages.ToolUnion[];
  /** Emits status/thinking/text events to the SSE stream, if streaming. */
  emit?: (event: StreamEvent) => void;
  /** Forward assistant prose to the client as it arrives (chat does, compare doesn't). */
  streamText?: boolean;
}

/**
 * Runs one model turn to completion, transparently resuming `pause_turn`
 * (server-side tools hit an iteration cap and hand the turn back rather than
 * finishing). Returns the concatenated assistant text across all continuations.
 */
export async function runAgent(env: Env, opts: AgentOptions): Promise<string> {
  const anthropic = client(env);
  const messages = [...opts.messages];
  const emit = opts.emit;

  let fullText = "";
  let searchCount = 0;

  for (let continuation = 0; continuation < 6; continuation++) {
    const stream = anthropic.messages.stream({
      model: MODEL,
      max_tokens: opts.maxTokens,
      system: [{ type: "text", text: opts.system, cache_control: { type: "ephemeral" } }],
      thinking: { type: "adaptive", display: "summarized" },
      output_config: { effort: opts.effort },
      tools: opts.tools,
      messages,
    });

    // index -> partial JSON for streaming server-tool inputs
    const toolInputs = new Map<number, { name: string; buf: string }>();

    for await (const event of stream) {
      if (event.type === "content_block_start") {
        const block = event.content_block as { type: string; name?: string; content?: unknown };
        if (block.type === "server_tool_use") {
          toolInputs.set(event.index, { name: block.name ?? "tool", buf: "" });
        } else if (block.type === "web_search_tool_result") {
          const content = block.content;
          // A successful search returns a list; an error returns one object.
          // Result titles say more about what's being researched than the query
          // does — and unlike the query, they survive the model batching its
          // searches through a variable inside the filtering sandbox.
          const detail = Array.isArray(content)
            ? [
                `${content.length} results`,
                ...content
                  .slice(0, 2)
                  .map((r) => (r as { title?: string }).title)
                  .filter(Boolean),
              ].join(" · ")
            : ((content as { error_code?: string })?.error_code ?? "no results");
          emit?.({ type: "tool", name: "search_result", detail });
        } else if (block.type === "web_fetch_tool_result") {
          const url = (block.content as { url?: string })?.url;
          emit?.({ type: "tool", name: "fetch_result", detail: url ?? "page read" });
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
          fullText += delta.text;
          if (opts.streamText) emit?.({ type: "text", text: delta.text });
          else emit?.({ type: "progress", chars: fullText.length });
        } else if (delta.type === "input_json_delta" && delta.partial_json) {
          const entry = toolInputs.get(event.index);
          if (entry) entry.buf += delta.partial_json;
        }
      } else if (event.type === "content_block_stop") {
        const entry = toolInputs.get(event.index);
        if (entry) {
          toolInputs.delete(event.index);
          for (const call of describeToolCall(entry.name, entry.buf)) {
            if (call.name === "web_search") searchCount++;
            emit?.(call);
          }
        }
      }
    }

    const message = await stream.finalMessage();

    if (message.stop_reason === "refusal") {
      const details = (message as { stop_details?: { explanation?: string } }).stop_details;
      throw new Error(
        `The model declined this request${details?.explanation ? `: ${details.explanation}` : "."}`,
      );
    }

    if (message.stop_reason === "pause_turn") {
      // Server tools hit their per-turn cap. Re-send to resume; do NOT add a
      // "continue" user message — the API resumes from the trailing tool block.
      messages.push({ role: "assistant", content: message.content });
      emit?.({ type: "status", message: `Still researching (${searchCount} searches so far)…` });
      continue;
    }

    if (message.stop_reason === "max_tokens") {
      throw new Error(
        "The response was cut off before it finished. Try a shallower comparison depth, " +
          "or compare fewer products at once.",
      );
    }

    return fullText;
  }

  throw new Error("Research did not converge after several continuations. Try a narrower comparison.");
}

/**
 * Turns one server-tool invocation into the events worth showing a user.
 *
 * The `_20260209` web tools run their dynamic result filtering inside a code
 * execution sandbox, so searches surface as `code_execution` blocks whose input
 * is a Python snippet. The real queries live inside that snippet — pulling them
 * out gives a readable trace instead of raw Python or nothing at all.
 */
function describeToolCall(
  name: string,
  buf: string,
): Extract<StreamEvent, { type: "tool" }>[] {
  if (!buf) return [];

  let parsed: { query?: string; url?: string; code?: string };
  try {
    parsed = JSON.parse(buf) as typeof parsed;
  } catch {
    return [];
  }

  if (parsed.query) return [{ type: "tool", name: "web_search", detail: parsed.query }];
  if (parsed.url) return [{ type: "tool", name: "web_fetch", detail: parsed.url }];

  if (parsed.code) {
    const queries = [...parsed.code.matchAll(/["']query["']\s*:\s*["']([^"']{3,160})["']/g)].map(
      (match) => match[1],
    );
    const urls = [...parsed.code.matchAll(/["']url["']\s*:\s*["'](https?:\/\/[^"']+)["']/g)].map(
      (match) => match[1],
    );
    const events: Extract<StreamEvent, { type: "tool" }>[] = [
      ...queries.map((query) => ({ type: "tool" as const, name: "web_search", detail: query })),
      ...urls.map((url) => ({ type: "tool" as const, name: "web_fetch", detail: url })),
    ];
    // A code block with no query or URL is filtering machinery, not research.
    return events;
  }

  return [{ type: "tool", name, detail: "" }];
}
