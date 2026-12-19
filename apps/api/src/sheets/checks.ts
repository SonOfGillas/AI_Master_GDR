// Deterministic checks on an extracted sheet (plan 7.2): the LLM only maps text to fields, these
// checks decide what the admin must look at.

import {
  computeDerived,
  isComputed,
  normalizeSheet,
  slug,
  type SheetData,
  type SheetIssue,
  type SheetTemplate,
  type TemplateField,
} from "./template";

export interface ExtractionReport {
  issues: SheetIssue[];
  /** PDF form fields used (they win over the LLM). */
  form_fields_used: number;
  checked_at: string;
}

/** True if `n` appears in `text` as an isolated integer (not part of a longer number). */
export function numberInText(text: string, n: number): boolean {
  const s = String(Math.abs(n));
  return new RegExp(`(?<![\\d.])${s}(?![\\d])`).test(text);
}

/** The part of the source that talks about a list item: from its name to the end of that entry. */
function itemWindow(source: string, name: string): string {
  const i = source.toLowerCase().indexOf(name.toLowerCase());
  return i < 0 ? source : source.slice(i, i + name.length + 40);
}

/**
 * Normalizes `raw` to the template and checks it against the source text and the PDF form fields.
 * Returns the data to save (form fields applied, derived fields recomputed) and the report.
 */
export function checkSheet(
  t: SheetTemplate,
  raw: unknown,
  sourceText: string,
  formFields: Record<string, string> = {},
): { data: SheetData; report: ExtractionReport } {
  const { data, issues, printedDerived } = normalizeSheet(t, raw);

  // 1. PDF form fields are exact: a field named like a template field (key or label) wins.
  let formUsed = 0;
  const forms = new Map(Object.entries(formFields).map(([k, v]) => [slug(k), v]));
  for (const g of t.groups) {
    if (g.type === "list") continue;
    const obj = data[g.key] as Record<string, unknown>;
    for (const f of g.fields!) {
      if (isComputed(f)) continue;
      const formValue = forms.get(f.key) ?? forms.get(slug(f.label));
      if (formValue === undefined || formValue === "") continue;
      formUsed++;
      const v = f.type === "int" ? parseInt(formValue, 10) : f.type === "number" ? Number(formValue) : formValue.trim();
      if (Number.isNaN(v)) continue;
      if (obj[f.key] !== null && obj[f.key] !== v) {
        issues.push({ path: `${g.key}.${f.key}`, code: "form_override", message: `il modulo PDF dice ${v}, l'estrazione ${String(obj[f.key])}` });
      }
      obj[f.key] = v;
    }
  }
  if (formUsed) computeDerived(t, data);

  // 2. Every extracted number must appear in the source as an isolated integer.
  const numeric = (f: TemplateField) => (f.type === "int" || f.type === "number") && !isComputed(f);
  for (const g of t.groups) {
    if (g.type === "list") {
      const nameKey = g.item_fields!.find((f) => f.type === "text")?.key;
      (data[g.key] as Record<string, unknown>[]).forEach((item, i) => {
        const where = nameKey && typeof item[nameKey] === "string" ? itemWindow(sourceText, item[nameKey] as string) : sourceText;
        for (const f of g.item_fields!) {
          const v = item[f.key];
          if (typeof v !== "number") continue;
          const path = `${g.key}[${i}].${f.key}`;
          if (numeric(f) && !numberInText(sourceText, v)) {
            issues.push({ path, code: "not_found_in_source", message: `${v} non compare nel testo della scheda` });
          } else if (f.derived && f.verify && !numberInText(where, v)) {
            issues.push({ path, code: "derived_not_in_source", message: `calcolato ${v}, ma la scheda non lo riporta` });
          }
        }
      });
    } else {
      const obj = data[g.key] as Record<string, unknown>;
      for (const f of g.fields!) {
        const v = obj[f.key];
        if (typeof v !== "number") continue;
        const path = `${g.key}.${f.key}`;
        if (numeric(f) && !numberInText(sourceText, v)) {
          issues.push({ path, code: "not_found_in_source", message: `${v} non compare nel testo della scheda` });
        } else if (f.derived && f.verify && !numberInText(sourceText, v)) {
          issues.push({ path, code: "derived_not_in_source", message: `calcolato ${v}, ma la scheda non lo riporta` });
        }
      }
    }
  }

  // 3. Derived values the LLM read from the sheet are compared with the server's computation.
  for (const [path, printed] of printedDerived) {
    const m = /^(\w+)(?:\[(\d+)\])?\.(\w+)$/.exec(path);
    if (!m) continue;
    const container = m[2] !== undefined ? (data[m[1]!] as Record<string, unknown>[])[Number(m[2])] : (data[m[1]!] as Record<string, unknown>);
    const computed = container?.[m[3]!];
    if (computed === null || computed === undefined) continue;
    if (typeof computed === "number") {
      const p = typeof printed === "string" ? Number(printed.replace(/[–—−]/g, "-").replace(/[^\d.-]/g, "")) : printed;
      if (typeof p === "number" && p !== computed) {
        issues.push({ path, code: "derived_mismatch", message: `la scheda riporta ${String(printed)}, il calcolo dà ${computed}` });
      }
    } else if (sameText(printed) !== sameText(computed)) {
      issues.push({ path, code: "derived_mismatch", message: `la scheda riporta ${String(printed)}, il calcolo dà ${String(computed)}` });
    }
  }

  // 4. A number the sheet prints but the extraction left empty ("Luck: 60" with luck null).
  for (const g of t.groups) {
    if (g.type === "list") continue;
    const obj = data[g.key] as Record<string, unknown>;
    for (const f of g.fields!) {
      if (!numeric(f) || f.init_from || obj[f.key] !== null) continue;
      const seen = printedValue(sourceText, [f.key, f.key.replace(/_/g, " "), f.label]);
      if (seen) issues.push({ path: `${g.key}.${f.key}`, code: "missing_value", message: `vuoto, ma nel testo c'è «${seen}»` });
    }
  }

  return { data, report: { issues, form_fields_used: formUsed, checked_at: new Date().toISOString() } };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** "Luck: 60" for the names ["luck", "Fortuna"]: a name followed by a number, as a whole word. */
export function printedValue(text: string, names: string[]): string | null {
  for (const name of names) {
    if (name.trim().length < 2) continue;
    const m = text.match(new RegExp(`(?<![\\p{L}\\d])${escapeRe(name.trim())}\\s*[:=]?\\s*[+-]?\\d+`, "iu"));
    if (m) return m[0].replace(/\s+/g, " ");
  }
  return null;
}

/** "+1D4", "1d4" and " +1D4 " are the same damage bonus; "None", "nessuno" and "0" too. */
function sameText(v: unknown): string {
  const s = String(v ?? "").replace(/[–—−]/g, "-").replace(/\s+/g, "").toUpperCase().replace(/^\+/, "");
  return /^(NONE|NESSUNO|NULLO|0|\+0|-)$/.test(s) ? "0" : s;
}
