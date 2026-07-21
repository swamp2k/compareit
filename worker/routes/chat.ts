import type { Env } from "../env";
import type { ChatMessage, Comparison } from "../../shared/types";
import { runAgent, researchTools } from "../lib/anthropic";
import { chatSystem } from "../prompts";
import { sseResponse } from "../lib/sse";

export function handleChat(request: Request, env: Env): Response {
  return sseResponse(async (emit) => {
    const body = (await request.json()) as {
      comparison?: Comparison;
      messages?: ChatMessage[];
    };
    const comparison = body.comparison;
    const messages = body.messages ?? [];

    if (!comparison) throw new Error("No comparison to chat about yet.");
    if (messages.length === 0) throw new Error("Ask a question first.");

    await runAgent(env, {
      // The comparison sits in the cached system prefix, so a long chat only
      // pays for it once.
      system: chatSystem(JSON.stringify(comparison)),
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
      maxTokens: 8000,
      effort: "medium",
      tools: researchTools(5),
      emit,
      streamText: true,
    });
  });
}
