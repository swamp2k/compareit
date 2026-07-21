import type { Comparison } from "../../shared/types";

export function comparisonTitle(comparison: Comparison): string {
  return comparison.products.map((p) => p.name).join(" vs ");
}

function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 80) || "comparison"
  );
}

export function toMarkdown(c: Comparison): string {
  const names = c.products.map((p) => p.name);
  const out: string[] = [];

  out.push(`# ${comparisonTitle(c)}`, "");
  out.push(
    `*${c.category || "Comparison"} · ${c.depth} depth · generated ${new Date(c.generatedAt).toLocaleString()}*`,
    "",
  );

  out.push("## Products", "");
  for (const p of c.products) {
    const meta = [p.brand, p.model, p.variant, p.year].filter(Boolean).join(" · ");
    out.push(`- **${p.name}** — ${meta}`);
    if (p.keyIdentifiers.length) out.push(`  - ${p.keyIdentifiers.join("; ")}`);
    if (p.sourceUrl) out.push(`  - Source: ${p.sourceUrl}`);
  }
  out.push("");

  if (c.verdict?.summary) {
    out.push("## Summary", "", c.verdict.summary, "");
  }

  for (const section of c.sections) {
    out.push(`## ${section.title}`, "");
    out.push(`| | ${names.map(escapeCell).join(" | ")} |`);
    out.push(`|---|${names.map(() => "---").join("|")}|`);
    for (const row of section.rows) {
      const cells = row.values.map((value, i) =>
        escapeCell(row.winner === i ? `**${value}**` : value),
      );
      // The note rides in the label cell — a note-only row would need one empty
      // cell per product and renders as a broken row in most markdown viewers.
      const label = row.note
        ? `**${escapeCell(row.label)}**<br>_${escapeCell(row.note)}_`
        : `**${escapeCell(row.label)}**`;
      out.push(`| ${label} | ${cells.join(" | ")} |`);
    }
    out.push("");
  }

  if (c.prices.length) {
    out.push("## Price", "");
    for (const price of c.prices) {
      const name = names[price.productIndex] ?? `Product ${price.productIndex + 1}`;
      const amount =
        price.amount === null ? "no price found" : `${formatNumber(price.amount)} ${price.currency}`;
      const bits = [amount, price.retailer, price.asOf ? `seen ${price.asOf}` : null]
        .filter(Boolean)
        .join(" · ");
      out.push(`- **${name}**: ${bits}${price.url ? ` — ${price.url}` : ""}`);
      if (price.note) out.push(`  - ${price.note}`);
    }
    out.push("");
  }

  if (c.reviews.length) {
    out.push("## Aggregated reviews", "");
    for (const review of c.reviews) {
      const name = names[review.productIndex] ?? `Product ${review.productIndex + 1}`;
      const score =
        review.score !== null ? ` — ${review.score}${review.scale ? `/${review.scale}` : ""}` : "";
      out.push(`### ${name}${score}${review.sampleSize ? ` (${review.sampleSize})` : ""}`, "");
      if (review.summary) out.push(review.summary, "");
      if (review.pros.length) out.push(...review.pros.map((p) => `- 👍 ${p}`));
      if (review.cons.length) out.push(...review.cons.map((p) => `- 👎 ${p}`));
      if (review.sources.length) {
        out.push(
          "",
          `Sources: ${review.sources
            .map((s) => `${s.name}${s.language ? ` (${s.language})` : ""}${s.url ? ` — ${s.url}` : ""}`)
            .join("; ")}`,
        );
      }
      out.push("");
    }
  }

  if (c.verdict?.perProduct?.length) {
    out.push("## Verdict", "");
    for (const entry of c.verdict.perProduct) {
      const name = names[entry.productIndex] ?? `Product ${entry.productIndex + 1}`;
      out.push(`### ${name}`, "", `**Best for:** ${entry.bestFor}`, "");
      if (entry.pros.length) out.push(...entry.pros.map((p) => `- 👍 ${p}`));
      if (entry.cons.length) out.push(...entry.cons.map((p) => `- 👎 ${p}`));
      out.push("");
    }
    if (c.verdict.recommendation) out.push(`**Recommendation:** ${c.verdict.recommendation}`, "");
  }

  if (c.sources.length) {
    out.push("## Sources", "");
    out.push(...c.sources.map((s) => `- [${s.title || s.url}](${s.url})`));
    out.push("");
  }

  return out.join("\n");
}

export function toPlainText(c: Comparison): string {
  const names = c.products.map((p) => p.name);
  const out: string[] = [];
  const rule = (char: string, length = 72) => char.repeat(length);

  out.push(comparisonTitle(c), rule("="), "");
  out.push(`${c.category || "Comparison"} | ${c.depth} depth | ${new Date(c.generatedAt).toLocaleString()}`, "");

  if (c.verdict?.summary) out.push("SUMMARY", rule("-"), c.verdict.summary, "");

  for (const section of c.sections) {
    out.push(section.title.toUpperCase(), rule("-"));
    for (const row of section.rows) {
      out.push(`  ${row.label}`);
      row.values.forEach((value, i) => {
        const mark = row.winner === i ? " *" : "  ";
        out.push(`   ${mark} ${names[i]}: ${value}`);
      });
      if (row.note) out.push(`      note: ${row.note}`);
    }
    out.push("");
  }

  if (c.prices.length) {
    out.push("PRICE", rule("-"));
    for (const price of c.prices) {
      const amount =
        price.amount === null ? "no price found" : `${formatNumber(price.amount)} ${price.currency}`;
      out.push(
        `  ${names[price.productIndex] ?? price.productIndex}: ${amount}` +
          `${price.retailer ? ` (${price.retailer})` : ""}${price.asOf ? ` seen ${price.asOf}` : ""}`,
      );
      if (price.url) out.push(`      ${price.url}`);
    }
    out.push("");
  }

  if (c.verdict?.recommendation) {
    out.push("RECOMMENDATION", rule("-"), c.verdict.recommendation, "");
  }

  if (c.sources.length) {
    out.push("SOURCES", rule("-"));
    out.push(...c.sources.map((s) => `  ${s.title || s.url}\n      ${s.url}`));
  }

  return out.join("\n");
}

export function toCsv(c: Comparison): string {
  const names = c.products.map((p) => p.name);
  const rows: string[][] = [["Section", "Attribute", ...names, "Winner", "Note"]];

  for (const section of c.sections) {
    for (const row of section.rows) {
      rows.push([
        section.title,
        row.label,
        ...row.values,
        row.winner !== null ? (names[row.winner] ?? "") : "",
        row.note ?? "",
      ]);
    }
  }

  for (const price of c.prices) {
    const cells = names.map((_, i) =>
      i === price.productIndex
        ? price.amount === null
          ? "—"
          : `${price.amount} ${price.currency}`
        : "",
    );
    rows.push(["Price", names[price.productIndex] ?? "", ...cells, "", price.url ?? ""]);
  }

  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}

function csvCell(value: string): string {
  const text = String(value ?? "");
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function escapeCell(value: string): string {
  return String(value ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
}

function formatNumber(n: number): string {
  return new Intl.NumberFormat("da-DK").format(n);
}

export type ExportFormat = "md" | "txt" | "csv" | "json" | "pdf";

export function download(comparison: Comparison, format: ExportFormat): void {
  if (format === "pdf") {
    // The print stylesheet renders the comparison as a clean document; the
    // browser's own "Save as PDF" is more reliable than shipping a PDF library.
    window.print();
    return;
  }

  const base = slugify(comparisonTitle(comparison));
  const { content, type, extension } = {
    md: { content: toMarkdown(comparison), type: "text/markdown", extension: "md" },
    txt: { content: toPlainText(comparison), type: "text/plain", extension: "txt" },
    csv: { content: toCsv(comparison), type: "text/csv", extension: "csv" },
    json: {
      content: JSON.stringify(comparison, null, 2),
      type: "application/json",
      extension: "json",
    },
  }[format];

  const blob = new Blob([content], { type: `${type};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${base}.${extension}`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
