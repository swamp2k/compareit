import { useState } from "react";
import type { Comparison } from "../../shared/types";
import { createShareLink, unwrapError } from "../lib/api";
import { download, type ExportFormat } from "../lib/export";
import { ProductImage } from "./ProductImage";

const EXPORTS: { id: ExportFormat; label: string }[] = [
  { id: "pdf", label: "PDF" },
  { id: "md", label: "Markdown" },
  { id: "txt", label: "Text" },
  { id: "csv", label: "CSV" },
  { id: "json", label: "JSON" },
];

export function ComparisonView({
  comparison,
  readOnly,
}: {
  comparison: Comparison;
  readOnly?: boolean;
}) {
  const names = comparison.products.map((p) => p.name);

  return (
    <div className="result">
      <Toolbar comparison={comparison} readOnly={readOnly} />

      <ProductHeader comparison={comparison} />

      {comparison.verdict?.summary && (
        <section className="panel panel--summary">
          <h2>Summary</h2>
          <p className="summary__text">{comparison.verdict.summary}</p>
        </section>
      )}

      {comparison.sections.map((section, s) => (
        <section className="panel" key={s}>
          <h2>{section.title}</h2>
          <div className="tablewrap">
            <table className="ctable">
              <thead>
                <tr>
                  <th className="ctable__attr" scope="col">
                    <span className="visually-hidden">Attribute</span>
                  </th>
                  {names.map((name, i) => (
                    <th key={i} scope="col">
                      {name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {section.rows.map((row, r) => (
                  <tr key={r}>
                    <th scope="row" className="ctable__attr">
                      {row.label}
                      {row.note && <span className="ctable__note">{row.note}</span>}
                    </th>
                    {row.values.map((value, i) => (
                      <td key={i} className={row.winner === i ? "is-winner" : undefined}>
                        {row.winner === i && (
                          <span className="winner-dot" title="Better here" aria-label="Better here" />
                        )}
                        {value}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      {comparison.prices.length > 0 && (
        <section className="panel">
          <h2>Price</h2>
          <div className="prices">
            {comparison.prices.map((price, i) => (
              <div className="price" key={i}>
                <span className="price__name">
                  {names[price.productIndex] ?? `Product ${price.productIndex + 1}`}
                </span>
                <span className="price__amount">
                  {price.amount === null
                    ? "—"
                    : `${new Intl.NumberFormat("da-DK").format(price.amount)} ${price.currency}`}
                </span>
                <span className="price__meta">
                  {price.retailer ?? "unknown retailer"}
                  {price.asOf ? ` · seen ${price.asOf}` : ""}
                </span>
                {price.note && <span className="price__note">{price.note}</span>}
                {price.url && (
                  <a className="price__link" href={price.url} target="_blank" rel="noreferrer noopener">
                    View listing ↗
                  </a>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {comparison.reviews.length > 0 && (
        <section className="panel">
          <h2>What owners and reviewers say</h2>
          <div className="reviews">
            {comparison.reviews.map((review, i) => (
              <article className="review" key={i}>
                <header className="review__head">
                  <strong>{names[review.productIndex] ?? `Product ${review.productIndex + 1}`}</strong>
                  {review.score !== null && (
                    <span className="review__score">
                      {review.score}
                      {review.scale ? <small>/{review.scale}</small> : null}
                    </span>
                  )}
                  {review.sampleSize && <span className="review__sample">{review.sampleSize}</span>}
                </header>
                {review.summary && <p>{review.summary}</p>}
                <ProsCons pros={review.pros} cons={review.cons} />
                {review.sources.length > 0 && (
                  <p className="review__sources">
                    {review.sources.map((source, j) => (
                      <span key={j}>
                        {source.url ? (
                          <a href={source.url} target="_blank" rel="noreferrer noopener">
                            {source.name}
                          </a>
                        ) : (
                          source.name
                        )}
                        {source.language ? ` (${source.language})` : ""}
                        {j < review.sources.length - 1 ? " · " : ""}
                      </span>
                    ))}
                  </p>
                )}
              </article>
            ))}
          </div>
        </section>
      )}

      {comparison.verdict?.perProduct?.length > 0 && (
        <section className="panel">
          <h2>Verdict</h2>
          <div className="verdicts">
            {comparison.verdict.perProduct.map((entry, i) => (
              <article className="verdict" key={i}>
                <strong>{names[entry.productIndex] ?? `Product ${entry.productIndex + 1}`}</strong>
                <p className="verdict__bestfor">
                  <span className="label">Best for</span> {entry.bestFor}
                </p>
                <ProsCons pros={entry.pros} cons={entry.cons} />
              </article>
            ))}
          </div>
          {comparison.verdict.recommendation && (
            <p className="recommendation">
              <span className="label">Recommendation</span>
              {comparison.verdict.recommendation}
            </p>
          )}
        </section>
      )}

      {comparison.sources.length > 0 && (
        <section className="panel panel--sources">
          <h2>Sources</h2>
          <ul className="sources">
            {comparison.sources.map((source, i) => (
              <li key={i}>
                <a href={source.url} target="_blank" rel="noreferrer noopener">
                  {source.title || source.url}
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function ProsCons({ pros, cons }: { pros: string[]; cons: string[] }) {
  if (!pros?.length && !cons?.length) return null;
  return (
    <div className="proscons">
      {pros?.length > 0 && (
        <ul className="proscons__list proscons__list--pro">
          {pros.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </ul>
      )}
      {cons?.length > 0 && (
        <ul className="proscons__list proscons__list--con">
          {cons.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ProductHeader({ comparison }: { comparison: Comparison }) {
  return (
    <div className="lineup">
      {comparison.products.map((product, i) => {
        return (
          <div className="lineup__item" key={i}>
            <div className="lineup__media">
              <ProductImage url={product.imageUrl} alt={product.name} fallback="?" />
            </div>
            <div>
              <strong>{product.name}</strong>
              <span className="lineup__meta">
                {[product.year, product.variant].filter(Boolean).join(" · ")}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Toolbar({ comparison, readOnly }: { comparison: Comparison; readOnly?: boolean }) {
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function share() {
    if (shareUrl) {
      await copy(shareUrl);
      return;
    }
    setSharing(true);
    setError(null);
    try {
      const url = await createShareLink(comparison);
      setShareUrl(url);
      await copy(url);
    } catch (err) {
      setError(unwrapError(err));
    } finally {
      setSharing(false);
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      /* clipboard blocked — the link is still shown below */
    }
  }

  return (
    <div className="toolbar no-print">
      <div className="toolbar__meta">
        <span className="pill pill--depth">{comparison.depth}</span>
        {comparison.category && <span className="pill">{comparison.category}</span>}
        <span className="toolbar__time">
          {new Date(comparison.generatedAt).toLocaleString()}
        </span>
        {comparison.usage && (
          <span
            className="pill pill--cost"
            title={
              `${comparison.usage.model}\n` +
              `${comparison.usage.inputTokens.toLocaleString()} in · ` +
              `${comparison.usage.outputTokens.toLocaleString()} out · ` +
              `${comparison.usage.cachedInputTokens.toLocaleString()} cached\n` +
              `${comparison.usage.searches} searches · ${comparison.usage.pageFetches} pages read`
            }
          >
            ~${comparison.usage.costUsd.toFixed(3)}
          </span>
        )}
      </div>

      <div className="toolbar__actions">
        {!readOnly && (
          <button className="btn" onClick={share} disabled={sharing}>
            {sharing ? "Creating link…" : copied ? "Link copied ✓" : shareUrl ? "Copy link" : "Share"}
          </button>
        )}
        <div className="dropdown">
          <button className="btn">Export ▾</button>
          <div className="dropdown__menu">
            {EXPORTS.map((format) => (
              <button key={format.id} onClick={() => download(comparison, format.id)}>
                {format.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {shareUrl && (
        <p className="toolbar__share">
          Unlisted link — anyone with it can view this comparison:{" "}
          <a href={shareUrl}>{shareUrl}</a>
        </p>
      )}
      {error && <p className="toolbar__error">{error}</p>}
    </div>
  );
}
