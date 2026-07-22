import type {
  Candidate,
  ChatMessage,
  Comparison,
  Depth,
  ProviderId,
  ProviderOption,
  StreamEvent,
} from "../../shared/types";

/**
 * POSTs a request and consumes the Server-Sent Events it streams back.
 * EventSource can't POST, so we parse the frames ourselves.
 */
export async function streamPost(
  path: string,
  body: unknown,
  onEvent: (event: StreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });

  if (!response.ok || !response.body) {
    const text = await response.text().catch(() => "");
    let message = text;
    try {
      // Errors come back as JSON; show the message, not the envelope.
      message = (JSON.parse(text) as { error?: string }).error ?? text;
    } catch {
      /* not JSON — use the raw body */
    }
    throw new Error(message || `Request failed with HTTP ${response.status}.`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let boundary: number;
    while ((boundary = buffer.indexOf("\n\n")) !== -1) {
      const frame = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      for (const line of frame.split("\n")) {
        if (!line.startsWith("data: ")) continue;
        try {
          onEvent(JSON.parse(line.slice(6)) as StreamEvent);
        } catch {
          /* a partial frame we can safely skip */
        }
      }
    }
  }
}

export function resolveProduct(
  query: string,
  provider: ProviderId,
  onEvent: (event: StreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  return streamPost("/api/resolve", { query, provider }, onEvent, signal);
}

export function runComparison(
  products: Candidate[],
  depth: Depth,
  provider: ProviderId,
  onEvent: (event: StreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  return streamPost("/api/compare", { products, depth, provider }, onEvent, signal);
}

export function sendChat(
  comparison: Comparison,
  messages: ChatMessage[],
  onEvent: (event: StreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  return streamPost("/api/chat", { comparison, messages }, onEvent, signal);
}

export async function loadProviders(): Promise<ProviderOption[]> {
  try {
    const response = await fetch("/api/providers");
    const data = (await response.json()) as { providers?: ProviderOption[] };
    return data.providers ?? [];
  } catch {
    return [];
  }
}

export async function createShareLink(comparison: Comparison): Promise<string> {
  const response = await fetch("/api/share", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ comparison }),
  });
  const data = (await response.json()) as { url?: string; error?: string };
  if (!response.ok || !data.url) throw new Error(data.error ?? "Could not create a share link.");
  return data.url;
}

export async function loadShared(slug: string): Promise<Comparison> {
  const response = await fetch(`/api/share/${slug}`);
  const data = (await response.json()) as { comparison?: Comparison; error?: string };
  if (!response.ok || !data.comparison) throw new Error(data.error ?? "Comparison not found.");
  return data.comparison;
}

/** Routes remote images through the Worker's R2-backed proxy — most retailer
 *  CDNs refuse hotlinks, and a broken verification photo defeats the point. */
export function proxiedImage(url: string | null): string | null {
  if (!url) return null;
  if (url.startsWith("/api/")) return url;
  return `/api/img?u=${encodeURIComponent(url)}`;
}

export function unwrapError(err: unknown): string {
  if (err instanceof Error) {
    if (err.name === "AbortError") return "Cancelled.";
    return err.message;
  }
  return String(err);
}
