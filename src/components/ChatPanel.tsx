import { useEffect, useRef, useState } from "react";
import type { ChatMessage, Comparison } from "../../shared/types";
import { sendChat, unwrapError } from "../lib/api";
import { renderMarkdown } from "../lib/markdown";

const SUGGESTIONS = [
  "Which would you actually buy?",
  "What's the biggest downside of each?",
  "Is the price difference worth it?",
];

export function ChatPanel({ comparison }: { comparison: Comparison }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, streaming]);

  async function ask(question: string) {
    const text = question.trim();
    if (!text || streaming) return;

    const history: ChatMessage[] = [...messages, { role: "user", content: text }];
    setMessages([...history, { role: "assistant", content: "" }]);
    setDraft("");
    setStreaming(true);
    setError(null);

    try {
      await sendChat(comparison, history, (event) => {
        if (event.type === "text") {
          setMessages((current) => {
            const next = [...current];
            const last = next[next.length - 1];
            next[next.length - 1] = { ...last, content: last.content + event.text };
            return next;
          });
        } else if (event.type === "error") {
          setError(event.message);
        }
      });
    } catch (err) {
      setError(unwrapError(err));
    } finally {
      setStreaming(false);
      setMessages((current) => current.filter((m, i) => m.content || i !== current.length - 1));
    }
  }

  return (
    <section className="chat no-print">
      <h2>Ask about this comparison</h2>

      {messages.length === 0 && (
        <div className="chat__suggestions">
          {SUGGESTIONS.map((suggestion) => (
            <button key={suggestion} className="btn btn--chip" onClick={() => ask(suggestion)}>
              {suggestion}
            </button>
          ))}
        </div>
      )}

      <div className="chat__log">
        {messages.map((message, i) => (
          <div key={i} className={`bubble bubble--${message.role}`}>
            {message.role === "assistant" ? (
              message.content ? (
                renderMarkdown(message.content)
              ) : (
                <span className="bubble__typing" aria-label="Thinking">
                  <i />
                  <i />
                  <i />
                </span>
              )
            ) : (
              <p>{message.content}</p>
            )}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      {error && <p className="chat__error">{error}</p>}

      <form
        className="chat__form"
        onSubmit={(e) => {
          e.preventDefault();
          ask(draft);
        }}
      >
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Anything you want to dig into…"
          disabled={streaming}
          aria-label="Your question"
        />
        <button className="btn btn--primary" type="submit" disabled={streaming || !draft.trim()}>
          {streaming ? "…" : "Ask"}
        </button>
      </form>
    </section>
  );
}
