import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  Candidate,
  Comparison,
  Depth,
  ProviderId,
  ProviderOption,
  StreamEvent,
} from "../shared/types";
import { DEPTHS } from "../shared/types";
import {
  loadProviders,
  loadShared,
  resolveProduct,
  runComparison,
  unwrapError,
} from "./lib/api";
import { ActivityLog, type Activity } from "./components/ActivityLog";
import { toolActivity } from "./lib/activity";
import { ProductSlot, type Slot } from "./components/ProductSlot";
import { ComparisonView } from "./components/ComparisonView";
import { ChatPanel } from "./components/ChatPanel";

const MAX_SLOTS = 5;

function emptySlot(): Slot {
  return {
    key: crypto.randomUUID(),
    query: "",
    status: "empty",
    result: null,
    chosen: null,
    activity: [],
    error: null,
  };
}

export default function App() {
  const sharedSlug = useMemo(() => {
    const match = window.location.pathname.match(/^\/c\/([A-Za-z0-9]{8,64})\/?$/);
    return match ? match[1] : null;
  }, []);

  const [slots, setSlots] = useState<Slot[]>([emptySlot(), emptySlot()]);
  const [depth, setDepth] = useState<Depth>("normal");
  const [providers, setProviders] = useState<ProviderOption[]>([]);
  const [provider, setProvider] = useState<ProviderId>("anthropic");
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [comparing, setComparing] = useState(false);
  const [compareLog, setCompareLog] = useState<Activity[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loadingShared, setLoadingShared] = useState(Boolean(sharedSlug));
  const abortRef = useRef<AbortController | null>(null);

  /* ---------------------------------------------------------- provider list */

  useEffect(() => {
    if (sharedSlug) return;
    void loadProviders().then((options) => {
      setProviders(options);
      // Default to the first provider that actually has a key configured.
      const usable = options.find((option) => option.available);
      if (usable) setProvider(usable.id);
    });
  }, [sharedSlug]);

  /* ------------------------------------------------- shared comparison link */

  useEffect(() => {
    if (!sharedSlug) return;
    loadShared(sharedSlug)
      .then(setComparison)
      .catch((err) => setError(unwrapError(err)))
      .finally(() => setLoadingShared(false));
  }, [sharedSlug]);

  /* ------------------------------------------------------------ slot wiring */

  const patchSlot = useCallback((key: string, patch: Partial<Slot>) => {
    setSlots((current) =>
      current.map((slot) => (slot.key === key ? { ...slot, ...patch } : slot)),
    );
  }, []);

  const pushActivity = useCallback((key: string, entry: Activity) => {
    setSlots((current) =>
      current.map((slot) =>
        slot.key === key ? { ...slot, activity: [...slot.activity, entry].slice(-40) } : slot,
      ),
    );
  }, []);

  const resolveSlot = useCallback(
    async (key: string) => {
      const slot = slots.find((s) => s.key === key);
      if (!slot || !slot.query.trim()) return;

      patchSlot(key, { status: "resolving", activity: [], error: null, result: null, chosen: null });

      try {
        await resolveProduct(slot.query, provider, (event) => {
          if (event.type === "status") pushActivity(key, { kind: "status", text: event.message });
          else if (event.type === "tool") pushActivity(key, toolActivity(event.name, event.detail));
          else if (event.type === "resolved") {
            patchSlot(key, {
              result: event.result,
              status: event.result.candidates.length ? "choosing" : "error",
              error: event.result.candidates.length ? null : event.result.notes,
            });
          } else if (event.type === "error") {
            patchSlot(key, { status: "error", error: event.message });
          }
        });
      } catch (err) {
        patchSlot(key, { status: "error", error: unwrapError(err) });
      }

      // A stream that ends without emitting anything shouldn't strand the row.
      setSlots((current) =>
        current.map((s) =>
          s.key === key && s.status === "resolving"
            ? { ...s, status: "error", error: "The verification stream ended unexpectedly." }
            : s,
        ),
      );
    },
    [slots, provider, patchSlot, pushActivity],
  );

  const resolveAll = useCallback(() => {
    const pending = slots.filter((s) => s.query.trim() && s.status !== "confirmed");
    if (!pending.length) return;
    setError(null);
    for (const slot of pending) void resolveSlot(slot.key);
  }, [slots, resolveSlot]);

  /* ------------------------------------------------------------- comparison */

  const confirmed = slots.filter((s): s is Slot & { chosen: Candidate } => Boolean(s.chosen));
  const anyResolving = slots.some((s) => s.status === "resolving");
  const anyPending = slots.some((s) => s.query.trim() && s.status !== "confirmed");
  const canCompare = confirmed.length >= 2 && !anyPending && !comparing;

  const startComparison = useCallback(async () => {
    const products = confirmed.map((s) => s.chosen);
    if (products.length < 2) return;

    const controller = new AbortController();
    abortRef.current = controller;

    setComparing(true);
    setCompareLog([]);
    setComparison(null);
    setError(null);

    const push = (entry: Activity) => setCompareLog((current) => [...current, entry].slice(-200));

    try {
      await runComparison(
        products,
        depth,
        provider,
        (event: StreamEvent) => {
          if (event.type === "status") push({ kind: "status", text: event.message });
          else if (event.type === "tool") push(toolActivity(event.name, event.detail));
          else if (event.type === "thinking") push({ kind: "thinking", text: event.text });
          else if (event.type === "usage")
            push({
              kind: "status",
              text: `Done — ${event.usage.searches} searches, ${event.usage.pageFetches} pages read, ~$${event.usage.costUsd.toFixed(3)}`,
            });
          else if (event.type === "comparison") setComparison(event.comparison);
          else if (event.type === "error") setError(event.message);
        },
        controller.signal,
      );
    } catch (err) {
      setError(unwrapError(err));
    } finally {
      setComparing(false);
      abortRef.current = null;
    }
  }, [confirmed, depth, provider]);

  function cancel() {
    abortRef.current?.abort();
  }

  function startOver() {
    abortRef.current?.abort();
    setComparison(null);
    setCompareLog([]);
    setError(null);
    setSlots([emptySlot(), emptySlot()]);
    if (window.location.pathname !== "/") window.history.pushState({}, "", "/");
  }

  /* ------------------------------------------------------------------ views */

  if (sharedSlug) {
    return (
      <Shell>
        {loadingShared && <p className="notice">Loading comparison…</p>}
        {error && <p className="notice notice--error">{error}</p>}
        {comparison && (
          <>
            <p className="notice no-print">
              You're viewing a shared comparison.{" "}
              <a href="/">Make your own →</a>
            </p>
            <ComparisonView comparison={comparison} readOnly />
            <ChatPanel comparison={comparison} />
          </>
        )}
      </Shell>
    );
  }

  if (comparison) {
    return (
      <Shell>
        <button className="btn btn--ghost no-print" onClick={startOver}>
          ← New comparison
        </button>
        <ComparisonView comparison={comparison} />
        <ChatPanel comparison={comparison} />
      </Shell>
    );
  }

  if (comparing) {
    return (
      <Shell>
        <section className="working">
          <h2>
            Comparing {confirmed.length} products
            <span className="working__depth">{depth}</span>
          </h2>
          <p className="working__hint">
            Every fact is being looked up live.{" "}
            {depth === "extreme"
              ? "Extreme goes to component level — expect five to ten minutes."
              : depth === "detailed"
                ? "Aggregating reviews across languages takes a few minutes."
                : depth === "normal"
                  ? "This usually takes two to four minutes."
                  : "This usually takes under a minute."}
          </p>
          <div className="working__lineup">
            {confirmed.map((slot) => (
              <span key={slot.key} className="pill">
                {slot.chosen.name}
              </span>
            ))}
          </div>
          <ActivityLog items={compareLog} />
          {error && <p className="notice notice--error">{error}</p>}
          <button className="btn btn--ghost" onClick={cancel}>
            Cancel
          </button>
        </section>
      </Shell>
    );
  }

  return (
    <Shell>
      <header className="hero">
        <h1>
          compare<span>it</span>
        </h1>
        <p>
          Name two things — or paste their links. Every product gets verified against a photo
          and its exact model year before anything is compared.
        </p>
      </header>

      <div className="slots">
        {slots.map((slot, index) => (
          <ProductSlot
            key={slot.key}
            slot={slot}
            index={index}
            busy={false}
            canRemove={slots.length > 2}
            onQueryChange={(value) =>
              patchSlot(slot.key, {
                query: value,
                status: slot.status === "error" ? "empty" : slot.status,
              })
            }
            onSubmit={() => void resolveSlot(slot.key)}
            onChoose={(candidate) =>
              patchSlot(slot.key, { chosen: candidate, status: "confirmed" })
            }
            onReset={() =>
              patchSlot(slot.key, { chosen: null, status: slot.result ? "choosing" : "empty" })
            }
            onRemove={() => setSlots((current) => current.filter((s) => s.key !== slot.key))}
          />
        ))}
      </div>

      <div className="actions">
        {slots.length < MAX_SLOTS && (
          <button
            className="btn btn--ghost"
            onClick={() => setSlots((current) => [...current, emptySlot()])}
          >
            + Add another
          </button>
        )}

        {/* Stays visible (disabled) so the primary action is never a surprise. */}
        {slots.some((s) => s.status !== "confirmed") && (
          <button
            className="btn btn--primary"
            onClick={resolveAll}
            disabled={anyResolving || !anyPending}
          >
            {anyResolving ? "Verifying…" : "Go"}
          </button>
        )}
      </div>

      {confirmed.length >= 2 && (
        <section className="launch">
          <div className="launch__depth">
            <label htmlFor="depth">How deep?</label>
            <select
              id="depth"
              value={depth}
              onChange={(e) => setDepth(e.target.value as Depth)}
            >
              {DEPTHS.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
            <p className="launch__blurb">{DEPTHS.find((d) => d.id === depth)?.blurb}</p>
          </div>

          {providers.length > 1 && (
            <div className="launch__depth">
              <label htmlFor="provider">Which AI?</label>
              <select
                id="provider"
                value={provider}
                onChange={(e) => setProvider(e.target.value as ProviderId)}
              >
                {providers.map((option) => (
                  <option key={option.id} value={option.id} disabled={!option.available}>
                    {option.label}
                    {option.available ? "" : ` — ${option.reason}`}
                  </option>
                ))}
              </select>
            </div>
          )}
          <button className="btn btn--primary btn--large" onClick={startComparison} disabled={!canCompare}>
            Compare {confirmed.length} products
          </button>
          {anyPending && (
            <p className="launch__warn">Finish verifying every row first.</p>
          )}
        </section>
      )}

      {error && <p className="notice notice--error">{error}</p>}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="app">
      <main className="app__main">{children}</main>
      <footer className="app__footer no-print">
        <span>compareit</span>
        <span>Facts are researched live and cited — always sanity-check a price before buying.</span>
      </footer>
    </div>
  );
}
