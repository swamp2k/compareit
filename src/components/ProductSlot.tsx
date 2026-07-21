import type { Candidate, ResolveResult } from "../../shared/types";
import { proxiedImage } from "../lib/api";
import { ActivityLog, type Activity } from "./ActivityLog";

export type SlotStatus = "empty" | "resolving" | "choosing" | "confirmed" | "error";

export interface Slot {
  key: string;
  query: string;
  status: SlotStatus;
  result: ResolveResult | null;
  chosen: Candidate | null;
  activity: Activity[];
  error: string | null;
}

interface Props {
  slot: Slot;
  index: number;
  busy: boolean;
  canRemove: boolean;
  onQueryChange: (value: string) => void;
  onSubmit: () => void;
  onChoose: (candidate: Candidate) => void;
  onReset: () => void;
  onRemove: () => void;
}

export function ProductSlot({
  slot,
  index,
  busy,
  canRemove,
  onQueryChange,
  onSubmit,
  onChoose,
  onReset,
  onRemove,
}: Props) {
  const locked = slot.status === "resolving" || busy;

  return (
    <section className={`slot slot--${slot.status}`}>
      <header className="slot__head">
        <span className="slot__badge">{index + 1}</span>

        {slot.status === "confirmed" && slot.chosen ? (
          <ConfirmedHeader candidate={slot.chosen} onReset={onReset} />
        ) : (
          <>
            <input
              className="slot__input"
              value={slot.query}
              placeholder={
                index === 0
                  ? "Product name, or paste a link…"
                  : "Something to compare it against…"
              }
              disabled={locked}
              spellCheck={false}
              onChange={(e) => onQueryChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !locked) {
                  e.preventDefault();
                  onSubmit();
                }
              }}
              aria-label={`Product ${index + 1}`}
            />
            {slot.status === "resolving" ? (
              <span className="slot__spinner" aria-label="Verifying" />
            ) : canRemove ? (
              <button className="btn btn--ghost btn--icon" onClick={onRemove} title="Remove this row">
                ✕
              </button>
            ) : null}
          </>
        )}
      </header>

      {slot.status === "resolving" && <ActivityLog items={slot.activity} compact />}

      {slot.status === "error" && (
        <p className="slot__error">
          {slot.error}
          <button className="btn btn--link" onClick={onSubmit}>
            Try again
          </button>
        </p>
      )}

      {slot.status === "choosing" && slot.result && (
        <CandidatePicker result={slot.result} onChoose={onChoose} />
      )}
    </section>
  );
}

function ConfirmedHeader({ candidate, onReset }: { candidate: Candidate; onReset: () => void }) {
  const image = proxiedImage(candidate.imageUrl);
  return (
    <div className="confirmed">
      {image ? (
        <img className="confirmed__img" src={image} alt="" loading="lazy" />
      ) : (
        <div className="confirmed__img confirmed__img--empty" aria-hidden="true">
          ?
        </div>
      )}
      <div className="confirmed__body">
        <strong className="confirmed__name">{candidate.name}</strong>
        <span className="confirmed__meta">
          {[candidate.year, candidate.variant, candidate.category].filter(Boolean).join(" · ")}
        </span>
      </div>
      <button className="btn btn--ghost" onClick={onReset}>
        Change
      </button>
    </div>
  );
}

function CandidatePicker({
  result,
  onChoose,
}: {
  result: ResolveResult;
  onChoose: (candidate: Candidate) => void;
}) {
  if (!result.candidates.length) {
    return <p className="slot__error">{result.notes ?? "No product matched that."}</p>;
  }

  const ambiguous = result.candidates.length > 1;

  return (
    <div className="picker">
      <p className="picker__prompt">
        {ambiguous
          ? `${result.candidates.length} products match that. Which one do you mean?`
          : "Is this the right one?"}
      </p>
      <div className="picker__grid">
        {result.candidates.map((candidate) => {
          const image = proxiedImage(candidate.imageUrl);
          return (
            <button
              key={candidate.id}
              className="card"
              onClick={() => onChoose(candidate)}
              type="button"
            >
              <div className="card__media">
                {image ? (
                  <img src={image} alt={candidate.name} loading="lazy" />
                ) : (
                  <span className="card__noimage">no photo found</span>
                )}
              </div>
              <div className="card__body">
                <strong className="card__name">{candidate.name}</strong>
                <div className="card__tags">
                  {candidate.year && <span className="tag tag--year">{candidate.year}</span>}
                  {candidate.variant && <span className="tag">{candidate.variant}</span>}
                  <span className={`tag tag--conf tag--conf-${confidenceBand(candidate.confidence)}`}>
                    {Math.round(candidate.confidence * 100)}% match
                  </span>
                </div>
                {candidate.keyIdentifiers.length > 0 && (
                  <ul className="card__ids">
                    {candidate.keyIdentifiers.slice(0, 4).map((id, i) => (
                      <li key={i}>{id}</li>
                    ))}
                  </ul>
                )}
                {candidate.disambiguation && (
                  <p className="card__disambig">
                    <span aria-hidden="true">⚠ </span>
                    {candidate.disambiguation}
                  </p>
                )}
                {candidate.sourceUrl && (
                  <span
                    className="card__source"
                    onClick={(e) => {
                      e.stopPropagation();
                      window.open(candidate.sourceUrl!, "_blank", "noopener");
                    }}
                  >
                    {hostOf(candidate.sourceUrl)}
                  </span>
                )}
              </div>
              <span className="card__pick">Confirm</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function confidenceBand(value: number): "high" | "mid" | "low" {
  if (value >= 0.75) return "high";
  if (value >= 0.45) return "mid";
  return "low";
}

function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return url;
  }
}
