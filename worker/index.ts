import type { Env } from "./env";
import { handleResolve } from "./routes/resolve";
import { handleCompare } from "./routes/compare";
import { handleChat } from "./routes/chat";
import { handleCreateShare, handleGetShare } from "./routes/share";
import { handleImage } from "./routes/image";
import { errorMessage, json } from "./lib/sse";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (!pathname.startsWith("/api/")) {
      // Everything else is the SPA (wrangler.jsonc sets single-page-application
      // handling, so /c/<slug> resolves to index.html).
      return env.ASSETS.fetch(request);
    }

    try {
      if (pathname === "/api/health") {
        return json({ ok: true, hasApiKey: Boolean(env.ANTHROPIC_API_KEY) });
      }

      if (pathname === "/api/img" && request.method === "GET") {
        return await handleImage(request, env);
      }

      if (pathname === "/api/resolve" && request.method === "POST") {
        return handleResolve(request, env);
      }

      if (pathname === "/api/compare" && request.method === "POST") {
        return handleCompare(request, env);
      }

      if (pathname === "/api/chat" && request.method === "POST") {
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
      return json({ error: errorMessage(err) }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
