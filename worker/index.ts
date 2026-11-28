import type { Env } from "./env";
import { handleResolve } from "./routes/resolve";
import { handleCompare } from "./routes/compare";
import { handleChat } from "./routes/chat";
import { handleCreateShare, handleGetShare } from "./routes/share";
import { handleImage } from "./routes/image";
import { errorMessage, json } from "./lib/sse";
import { RateLimited, enforceLimit, sweepUsage } from "./lib/ratelimit";
import { hasAiGatewayAliases, isAiGatewayConfigured, providerOptions } from "./lib/keys";
import { isResearchConfigured } from "./lib/research";

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (!pathname.startsWith("/api/")) {
      // Everything else is the SPA (wrangler.jsonc sets single-page-application
      // handling, so /c/<slug> resolves to index.html).
      return env.ASSETS.fetch(request);
    }

    try {
      if (pathname === "/api/health") {
        return json({
          ok: true,
          providers: providerOptions(env),
          aiGateway: {
            configured: isAiGatewayConfigured(env),
            gatewayId: env.CF_AI_GATEWAY_ID ?? null,
            aliases: hasAiGatewayAliases(env)
              ? {
                  fast: env.CF_AI_MODEL_FAST ?? null,
                  smart: env.CF_AI_MODEL_SMART ?? null,
                  deep: env.CF_AI_MODEL_DEEP ?? null,
                }
              : null,
          },
          researchConfigured: isResearchConfigured(env),
          searchMode: isResearchConfigured(env) ? "research-service" : "anthropic-web-search",
        });
      }

      if (pathname === "/api/providers") {
        return json({ providers: providerOptions(env) });
      }

      if (pathname === "/api/img" && request.method === "GET") {
        return await handleImage(request, env);
      }

      if (pathname === "/api/resolve" && request.method === "POST") {
        await enforceLimit(request, env, "resolve");
        return handleResolve(request, env);
      }

      if (pathname === "/api/compare" && request.method === "POST") {
        await enforceLimit(request, env, "compare");
        ctx.waitUntil(sweepUsage(env));
        return handleCompare(request, env);
      }

      if (pathname === "/api/chat" && request.method === "POST") {
        await enforceLimit(request, env, "chat");
        return handleChat(request, env);
      }

      if (pathname === "/api/share" && request.method === "POST") {
        return await handleCreateShare(request, env);
      }

      const shared = pathname.match(/^\/api\/share\/([A-Za-z0-9]{8,64})$/);
      if (shared && request.method === "GET") {
        return await handleGetShare(env, shared[1]);
      }

      return json({ error: "Not found." }, 404);
    } catch (err) {
      if (err instanceof RateLimited) {
        return new Response(JSON.stringify({ error: err.message }), {
          status: 429,
          headers: {
            "content-type": "application/json; charset=utf-8",
            "retry-after": String(err.retryAfterSeconds),
          },
        });
      }
      return json({ error: errorMessage(err) }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
