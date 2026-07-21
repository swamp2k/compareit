/**
 * Pulls the JSON payload out of a model response.
 *
 * The models are asked to wrap their answer in <result>…</result>. We accept a
 * fenced code block or a bare brace-balanced object as fallbacks, because a
 * single malformed wrapper shouldn't throw away a two-minute generation.
 */
export function extractJson<T = unknown>(text: string): T {
  const candidates = [
    between(text, "<result>", "</result>"),
    fencedBlock(text),
    balancedObject(text),
  ].filter((s): s is string => Boolean(s));

  let lastError: unknown = null;
  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate) as T;
    } catch (err) {
      lastError = err;
      // Models occasionally emit trailing commas; one repair attempt is cheap.
      try {
        return JSON.parse(candidate.replace(/,(\s*[}\]])/g, "$1")) as T;
      } catch {
        /* fall through to the next candidate */
      }
    }
  }

  const preview = text.slice(-600);
  throw new Error(
    `Could not parse a JSON result from the model response. ` +
      `Last parse error: ${lastError instanceof Error ? lastError.message : lastError}. ` +
      `Tail of response: ${preview}`,
  );
}

function between(text: string, open: string, close: string): string | null {
  const start = text.lastIndexOf(open);
  if (start === -1) return null;
  const end = text.indexOf(close, start + open.length);
  const body = end === -1 ? text.slice(start + open.length) : text.slice(start + open.length, end);
  return body.trim() || null;
}

function fencedBlock(text: string): string | null {
  const matches = [...text.matchAll(/```(?:json)?\s*\n([\s\S]*?)```/g)];
  const last = matches.at(-1);
  return last ? last[1].trim() : null;
}

/** Finds the outermost balanced `{…}` run, ignoring braces inside strings. */
function balancedObject(text: string): string | null {
  const start = text.indexOf("{");
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}
