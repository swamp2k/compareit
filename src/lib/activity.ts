import type { Activity } from "../components/ActivityLog";

/** Turns a raw tool event into a line a person would want to read. */
export function toolActivity(name: string, detail: string): Activity {
  switch (name) {
    case "web_search":
      return { kind: "tool", text: `Searching · ${detail}` };
    case "search_result":
      return { kind: "tool", text: `↳ ${detail}` };
    case "web_fetch":
      return { kind: "tool", text: `Reading · ${hostOf(detail)}` };
    case "fetch_result":
      return { kind: "tool", text: "↳ page read" };
    default:
      return { kind: "tool", text: detail ? `${name} · ${detail}` : name };
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return url;
  }
}
