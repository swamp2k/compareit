import type { Env } from "../env";
import type { ChatMessage, Comparison } from "../../shared/types";
import { runAgent } from "../lib/agent";
import { providerFor } from "../providers/registry";
import { resolveClientConfig, resolveModel } from "../lib/keys";
import { chatSystem } from "../prompts";
import { sseResponse } from "../lib/sse";

export function handleChat(request: Request, env: Env): Response {
  return sseResponse(async (emit) => {
    const body = (await request.json()) as {
      comparison?: Comparison;
      messages?: ChatMessage[];
      provider?: string;
    };
    const comparison = body.comparison;
    const messages = body.messages ?? [];

    if (!comparison) throw new Error("No comparison to chat about yet.");
    if (messages.length === 0) throw new Error("Ask a question first.");

    const provider = providerFor(body.provider ?? comparison.usage?.provider);
    const clientConfig = await resolveClientConfig(env, provider);

    await runAgent(env, {
      provider,
      model: resolveModel(env, provider.models.chat, clientConfig),
      clientConfig,
      // The comparison sits in the cached system prefix, so a long chat only
      // pays full price for it once.
      system: chatSystem(JSON.stringify(comparison)),
      userMessage: renderHistory(messages),
      maxTokens: 8000,
      effort: "medium",
      maxSearches: 4,
      emit,
      streamText: true,
      metadata: { app: "compareit", route: "chat", provider: provider.id },
    });
  });
}

/**
 * Flattens the chat history into one user turn.
 *
 * The agent loop owns the message array (it appends assistant turns and tool
 * results as it researches), so prior turns are passed as transcript text
 * rather than as separate messages.
 */
function renderHistory(messages: ChatMessage[]): string {
  if (messages.length === 1) return messages[0].content;

  const past = messages
    .slice(0, -1)
    .map((m) => `${m.role === "user" ? "User" : "You"}: ${m.content}`)
    .join("\n\n");
  const latest = messages[messages.length - 1].content;

  return `Earlier in this conversation:\n\n${past}\n\n---\n\nUser: ${latest}`;
}
