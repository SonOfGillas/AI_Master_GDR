// Deterministic render of a sheet for the prompt (plan 7.4): compact, stable order, numbers exact.

import type { SheetData, SheetTemplate, StateMap, TemplateField, TemplateGroup } from "./template";

export type RenderMode = "full" | "short";

function fmt(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "boolean") return v ? "sì" : "no";
  return String(v);
}

function included(f: TemplateField, mode: RenderMode): boolean {
  if (f.prompt === "hidden" || f.prompt === "retrieval") return false;
  if (mode === "short") return f.prompt === "short" || !!f.dynamic;
  return true;
}

function scalarLine(t: SheetTemplate, g: TemplateGroup, data: SheetData, state: StateMap, mode: RenderMode): string | null {
  const obj = data[g.key] as Record<string, unknown>;
  const parts: string[] = [];
  const long: string[] = [];
  for (const f of g.fields!) {
    const path = `${g.key}.${f.key}`;
    // Name and concept are already in the first line.
    if (!included(f, mode) || path === t.name_field || path === t.concept_field) continue;
    let value = fmt(path in state ? state[path] : obj[f.key]);
    if (value === null) continue;
    // "PF 12/16": a dynamic value with an upper limit taken from another field.
    if (f.dynamic && typeof f.max === "string") {
      const maxPath = f.max.includes(".") ? f.max : `${g.key}.${f.max}`;
      const [mg, mf] = maxPath.split(".");
      const max = fmt((data[mg!] as Record<string, unknown>)?.[mf!]);
      if (max !== null) value = `${value}/${max}`;
    }
    if (f.type === "longtext") long.push(`${f.label}: ${value}`);
    else parts.push(`${f.label} ${value}`);
  }
  const lines: string[] = [];
  if (parts.length) lines.push(`${g.label}: ${parts.join(" · ")}`);
  lines.push(...long);
  return lines.length ? lines.join("\n") : null;
}

function listLines(g: TemplateGroup, data: SheetData, mode: RenderMode): string | null {
  const items = data[g.key] as Record<string, unknown>[];
  if (!items.length) return null;
  const groupMode = g.prompt ?? "full";
  if (groupMode === "hidden" || groupMode === "retrieval") return null;
  const fields = g.item_fields!;
  const nameField = fields.find((f) => f.type === "text");
  const names = items.map((it) => fmt(nameField ? it[nameField.key] : null)).filter((n): n is string => !!n);
  if (mode === "short" && groupMode !== "short") return null;
  if (groupMode === "names_only") return `${g.label}: ${names.join(", ")}`;
  // "Brawl 80 (40/16), danno 1D3+1D6": main values, derived values in brackets, then the rest.
  const rows = items.map((it) => {
    const main: string[] = [];
    const derived: string[] = [];
    const rest: string[] = [];
    for (const f of fields) {
      if (f === nameField || !included(f, "full")) continue;
      const v = fmt(it[f.key]);
      if (v === null) continue;
      if (f.derived) derived.push(v); // half and fifth in brackets; tables (damage bonus) are plain values
      else if (f.type === "int" || f.type === "number") main.push(v);
      else rest.push(`${f.label.toLowerCase()} ${v}`);
    }
    const name = nameField ? fmt(it[nameField.key]) ?? "?" : "?";
    return `${name} ${main.join(" ")}${derived.length ? ` (${derived.join("/")})` : ""}${rest.length ? `, ${rest.join(", ")}` : ""}`.trim();
  });
  return `${g.label}: ${rows.join("; ")}`;
}

/**
 * Renders a character sheet. `full` is the active PC (fields full, short, names_only), `short` the other
 * PCs (fields short plus current dynamic values). Same input, same text: the prompt cache stays valid.
 */
export function renderSheet(
  t: SheetTemplate,
  data: SheetData,
  state: StateMap,
  opts: { mode: RenderMode; name: string; concept?: string | null; verified: boolean },
): string {
  const head = `${opts.name}${opts.concept ? `, ${opts.concept}` : ""}${opts.verified ? "" : " (scheda non verificata)"}`;
  const lines = [head];
  for (const g of t.groups) {
    const block = g.type === "list" ? listLines(g, data, opts.mode) : scalarLine(t, g, data, state, opts.mode);
    if (block) lines.push(block);
  }
  return lines.join("\n");
}

export interface ViewField {
  key: string;
  label: string;
  type: TemplateField["type"];
  value: unknown;
  /** The upper limit of a dynamic value ("PF 12/16"), resolved to a number. */
  max: number | null;
  dynamic: boolean;
  computed: boolean;
  /** Only the limit of a dynamic value (hp_max for hp): the page shows it with that value. */
  is_limit: boolean;
}

export interface ViewGroup {
  key: string;
  label: string;
  kind: "fields" | "list";
  fields?: ViewField[];
  columns?: { key: string; label: string; type: TemplateField["type"]; computed: boolean }[];
  rows?: Record<string, unknown>[];
}

/**
 * The sheet for its player's eyes (the match page): every group and field in template order, dynamic
 * values from the match state, limits resolved. Unlike the prompt render, nothing is left out.
 */
export function sheetView(t: SheetTemplate, data: SheetData, state: StateMap): { dice_system: SheetTemplate["dice_system"]; groups: ViewGroup[] } {
  const limit = (g: TemplateGroup, f: TemplateField): number | null => {
    if (typeof f.max === "number") return f.max;
    if (typeof f.max !== "string") return null;
    const path = f.max.includes(".") ? f.max : `${g.key}.${f.max}`;
    const [mg, mf] = path.split(".");
    const v = Number(path in state ? state[path] : (data[mg!] as Record<string, unknown> | undefined)?.[mf!]);
    return Number.isFinite(v) ? v : null;
  };
  const limits = new Set(
    t.groups.flatMap((g) => (g.fields ?? []).filter((f) => f.dynamic && typeof f.max === "string").map((f) => (String(f.max).includes(".") ? String(f.max) : `${g.key}.${f.max}`))),
  );
  const groups: ViewGroup[] = t.groups.map((g) => {
    if (g.type === "list") {
      const fields = g.item_fields!;
      return {
        key: g.key, label: g.label, kind: "list",
        columns: fields.map((f) => ({ key: f.key, label: f.label, type: f.type, computed: !!(f.derived || f.table) })),
        rows: ((data[g.key] as Record<string, unknown>[] | undefined) ?? []).map((it) => Object.fromEntries(fields.map((f) => [f.key, it[f.key] ?? null]))),
      };
    }
    const obj = (data[g.key] as Record<string, unknown> | undefined) ?? {};
    return {
      key: g.key, label: g.label, kind: "fields",
      fields: g.fields!.map((f) => {
        const path = `${g.key}.${f.key}`;
        return {
          key: f.key, label: f.label, type: f.type, value: (path in state ? state[path] : obj[f.key]) ?? null,
          max: f.dynamic ? limit(g, f) : null, dynamic: !!f.dynamic, computed: !!(f.derived || f.table), is_limit: limits.has(path),
        };
      }),
    };
  });
  return { dice_system: t.dice_system, groups };
}
