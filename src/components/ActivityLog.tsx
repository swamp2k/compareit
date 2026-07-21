import { useEffect, useRef } from "react";

export interface Activity {
  kind: "status" | "tool" | "thinking";
  text: string;
}

/** Live trace of what the model is doing — searches, page reads, reasoning. */
export function ActivityLog({ items, compact }: { items: Activity[]; compact?: boolean }) {
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [items.length]);

  if (!items.length) return null;

  const visible = compact ? items.slice(-4) : items.slice(-60);

  return (
    <div className={`activity ${compact ? "activity--compact" : ""}`} aria-live="polite">
      {visible.map((item, i) => (
        <div key={i} className={`activity__line activity__line--${item.kind}`}>
          <span className="activity__icon" aria-hidden="true">
            {item.kind === "tool" ? "◆" : item.kind === "thinking" ? "·" : "▸"}
          </span>
          <span className="activity__text">{item.text}</span>
        </div>
      ))}
      <div ref={endRef} />
    </div>
  );
}
