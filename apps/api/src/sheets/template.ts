// Sheet templates (plan 7.1): one versioned JSON per game describing the fields of a character sheet.
// Numbers live only in the database; the prompt gets them from render.ts, never from an LLM summary.

import { z } from "zod";

import { isDiceExpression } from "../dice/expr";

const Key = z.string().regex(/^[a-z][a-z0-9_]*$/, "chiave: minuscole, cifre e _, inizia con una lettera").max(40);
const FieldType = z.enum(["int", "number", "text", "longtext", "bool", "dice"]);
const PromptMode = z.enum(["full", "short", "names_only", "retrieval", "hidden"]);
/** A limit is a number or the key of another field ("hp_max", "derivati.hp_max"). */
const Limit = z.union([z.number(), z.string().regex(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)?$/)]);

const Field = z.object({
  key: Key,
  label: z.string().min(1).max(60),
  type: FieldType,
  min: Limit.optional(),
  max: Limit.optional(),
  prompt: PromptMode.default("full"),
  /** Changes during play (HP, SAN, ammo): lives in the match's character_state. */
  dynamic: z.boolean().optional(),
  /** For dynamic fields: the field whose sheet value is the starting value when the sheet has none. */
  init_from: z.string().optional(),
  /** For dynamic fields: the starting value when neither the sheet nor init_from has one (Luck 50). */
  default: z.union([z.number(), z.string(), z.boolean()]).optional(),
  /** Computed by the server: + - * / ( ) floor ceil round min max over other fields. */
  derived: z.string().max(200).optional(),
  /**
   * Computed by the server from a table: the first row whose `upto` is at least the value of `of`
   * ("str + siz"); `upto: null` is the last row. For values that are not numbers ("+1D4").
   */
  table: z
    .object({
      of: z.string().max(200),
      rows: z.array(z.object({ upto: z.number().nullable(), value: z.union([z.number(), z.string()]) })).min(1).max(40),
    })
    .optional(),
  /** For derived fields: the sheet prints this value too, so the import compares it. */
  verify: z.boolean().optional(),
});

const Group = z.object({
  key: Key,
  label: z.string().min(1).max(60),
  type: z.literal("list").optional(),
  fields: z.array(Field).optional(),
  item_fields: z.array(Field).optional(),
  prompt: PromptMode.optional(),
});

export const TemplateSchema = z.object({
  dice_system: z.enum(["d20", "d100_levels", "pool"]),
  /** "group.field" of the character's name and, optionally, of a one-line concept (occupation, class). */
  name_field: z.string(),
  concept_field: z.string().optional(),
  groups: z.array(Group).min(1),
});

export type SheetTemplate = z.infer<typeof TemplateSchema>;
export type TemplateField = z.infer<typeof Field>;
export type TemplateGroup = z.infer<typeof Group>;
export type SheetData = Record<string, Record<string, unknown> | Record<string, unknown>[]>;

export interface SheetIssue {
  path: string;
  code:
    | "type_mismatch"
    | "out_of_range"
    | "unknown_field"
    | "missing_value"
    | "not_found_in_source"
    | "form_override"
    | "derived_mismatch"
    | "derived_not_in_source";
  message: string;
}

/** Parses and checks a template. Throws Error("bad_request: …") with every problem found. */
export function parseTemplate(raw: unknown): SheetTemplate {
  const r = TemplateSchema.safeParse(raw);
  if (!r.success) {
    throw new Error(`bad_request: modello non valido: ${r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  }
  const t = r.data;
  const problems: string[] = [];
  const groupKeys = new Set<string>();
  for (const g of t.groups) {
    if (groupKeys.has(g.key)) problems.push(`gruppo ripetuto: ${g.key}`);
    groupKeys.add(g.key);
    const isList = g.type === "list";
    if (isList && !g.item_fields?.length) problems.push(`${g.key}: una lista ha bisogno di item_fields`);
    if (!isList && !g.fields?.length) problems.push(`${g.key}: un gruppo ha bisogno di fields`);
    const fields = (isList ? g.item_fields : g.fields) ?? [];
    const keys = new Set(fields.map((f) => f.key));
    if (keys.size !== fields.length) problems.push(`${g.key}: chiavi di campo ripetute`);
    for (const f of fields) {
      if (f.derived && f.table) problems.push(`${g.key}.${f.key}: derived e table insieme`);
      if (f.table) {
        const ups = f.table.rows.map((r) => r.upto);
        if (ups.slice(0, -1).some((u) => u === null) || ups.some((u, i) => i > 0 && u !== null && ups[i - 1]! >= u)) {
          problems.push(`${g.key}.${f.key}: le righe della tabella devono crescere, e solo l'ultima può avere upto null`);
        }
        for (const r of f.table.rows) {
          if ((f.type === "int" || f.type === "number") && typeof r.value !== "number") problems.push(`${g.key}.${f.key}: «${r.value}» non è un numero`);
        }
      }
      const formula = f.derived ?? f.table?.of;
      if (formula) {
        try {
          for (const name of derivedNames(formula)) {
            if (!keys.has(name) && !(isList ? false : scalarPath(t, g.key, name)) && !(name.includes(".") && fieldByPath(t, name))) {
              problems.push(`${g.key}.${f.key}: il calcolo usa «${name}», che non esiste`);
            }
          }
        } catch (err) {
          problems.push(`${g.key}.${f.key}: calcolo non valido (${(err as Error).message})`);
        }
      }
      if (f.init_from && !resolveFieldKey(t, g.key, f.init_from)) {
        problems.push(`${g.key}.${f.key}: init_from «${f.init_from}» non esiste`);
      }
      for (const lim of [f.min, f.max]) {
        if (typeof lim === "string" && !resolveFieldKey(t, g.key, lim)) problems.push(`${g.key}.${f.key}: limite «${lim}» non esiste`);
      }
      if (f.dynamic && isList) problems.push(`${g.key}.${f.key}: i campi delle liste non possono essere dinamici`);
    }
  }
  for (const [name, path] of [["name_field", t.name_field], ["concept_field", t.concept_field]] as const) {
    if (path === undefined) continue;
    const f = fieldByPath(t, path);
    if (!f || (f.type !== "text" && f.type !== "longtext")) problems.push(`${name}: «${path}» deve essere un campo di testo`);
  }
  if (problems.length) throw new Error(`bad_request: modello non valido: ${problems.join("; ")}`);
  return t;
}

/** Scalar field at "group.field" (not list items). */
export function fieldByPath(t: SheetTemplate, path: string): TemplateField | undefined {
  const [g, f] = path.split(".");
  const group = t.groups.find((x) => x.key === g && x.type !== "list");
  return group?.fields?.find((x) => x.key === f);
}

/**
 * A name in a derived expression: "group.field", a key of the same group, or a key that exists in
 * exactly one other group ("con" from "caratteristiche").
 */
export function scalarPath(t: SheetTemplate, groupKey: string, name: string): string | undefined {
  if (name.includes(".")) return fieldByPath(t, name) ? name : undefined;
  if (fieldByPath(t, `${groupKey}.${name}`)) return `${groupKey}.${name}`;
  const hits = t.groups.filter((g) => g.type !== "list" && g.fields?.some((f) => f.key === name));
  return hits.length === 1 ? `${hits[0]!.key}.${name}` : undefined;
}

/** "hp_max" (same group) or "derivati.hp_max" → "group.field", if it exists. */
function resolveFieldKey(t: SheetTemplate, groupKey: string, key: string): string | undefined {
  const path = key.includes(".") ? key : `${groupKey}.${key}`;
  return fieldByPath(t, path) ? path : undefined;
}

export function slug(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

// ---------------------------------------------------------------- derived arithmetic (no eval)

type Num = number | null;

function derivedNames(expr: string): string[] {
  const names: string[] = [];
  evalDerived(expr, (n) => (names.push(n), 1));
  return names;
}

/** Evaluates a derived expression. Any null input gives null. Throws on syntax errors. */
export function evalDerived(expr: string, lookup: (name: string) => Num): Num {
  const tokens = expr.match(/\s*([A-Za-z_][\w.]*|\d+(?:\.\d+)?|[-+*/(),])\s*/gy);
  if (!tokens || tokens.join("").length !== expr.length) throw new Error(`simbolo non ammesso in «${expr}»`);
  const toks = tokens.map((s) => s.trim());
  let i = 0;
  let hasNull = false;
  const FUN: Record<string, (...a: number[]) => number> = {
    floor: Math.floor, ceil: Math.ceil, round: Math.round, min: Math.min, max: Math.max, sign: Math.sign,
  };
  const peek = () => toks[i];
  const take = (s?: string) => {
    const t = toks[i++];
    if (s !== undefined && t !== s) throw new Error(`atteso «${s}»`);
    if (t === undefined) throw new Error("espressione incompleta");
    return t;
  };
  const primary = (): number => {
    const t = take();
    if (t === "(") {
      const v = sum();
      take(")");
      return v;
    }
    if (t === "-") return -primary();
    if (/^\d/.test(t)) return Number(t);
    if (FUN[t] && peek() === "(") {
      take("(");
      const args = [sum()];
      while (peek() === ",") {
        take(",");
        args.push(sum());
      }
      take(")");
      return FUN[t]!(...args);
    }
    if (/^[A-Za-z_]/.test(t)) {
      const v = lookup(t);
      if (v === null || v === undefined) {
        hasNull = true;
        return 0;
      }
      return v;
    }
    throw new Error(`simbolo inatteso «${t}»`);
  };
  const product = (): number => {
    let v = primary();
    while (peek() === "*" || peek() === "/") {
      const op = take();
      const r = primary();
      v = op === "*" ? v * r : v / r;
    }
    return v;
  };
  const sum = (): number => {
    let v = product();
    while (peek() === "+" || peek() === "-") {
      const op = take();
      const r = product();
      v = op === "+" ? v + r : v - r;
    }
    return v;
  };
  const v = sum();
  if (i !== toks.length) throw new Error(`simbolo inatteso «${toks[i]}»`);
  return hasNull || !Number.isFinite(v) ? null : v;
}

// ---------------------------------------------------------------- validation

const INT_RE = /^\s*[+-]?\d+\s*%?\s*$/;

function coerce(f: TemplateField, v: unknown): { value: unknown; ok: boolean } {
  if (v === null || v === undefined || v === "") return { value: null, ok: true };
  switch (f.type) {
    case "int":
      if (typeof v === "number" && Number.isInteger(v)) return { value: v, ok: true };
      if (typeof v === "string" && INT_RE.test(v)) return { value: parseInt(v.replace(/[%\s+]/g, ""), 10), ok: true };
      return { value: null, ok: false };
    case "number":
      if (typeof v === "number" && Number.isFinite(v)) return { value: v, ok: true };
      if (typeof v === "string" && Number.isFinite(Number(v))) return { value: Number(v), ok: true };
      return { value: null, ok: false };
    case "bool":
      return typeof v === "boolean" ? { value: v, ok: true } : { value: null, ok: false };
    case "dice": {
      const s = String(v).trim();
      return isDiceExpression(s) ? { value: s, ok: true } : { value: null, ok: false };
    }
    default:
      return typeof v === "string" || typeof v === "number" ? { value: String(v).trim(), ok: true } : { value: null, ok: false };
  }
}

/**
 * Normalizes extracted data to the template: known fields only, coerced types, derived fields computed
 * by the server (the extracted value of a derived field is only compared, then replaced).
 */
export function normalizeSheet(t: SheetTemplate, raw: unknown): { data: SheetData; issues: SheetIssue[]; printedDerived: Map<string, unknown> } {
  const issues: SheetIssue[] = [];
  const printedDerived = new Map<string, unknown>();
  const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const data: SheetData = {};
  for (const key of Object.keys(src)) {
    if (!t.groups.some((g) => g.key === key)) issues.push({ path: key, code: "unknown_field", message: "gruppo non previsto dal modello: ignorato" });
  }
  const one = (fields: TemplateField[], obj: Record<string, unknown>, prefix: string) => {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(obj)) {
      if (!fields.some((f) => f.key === k)) issues.push({ path: `${prefix}.${k}`, code: "unknown_field", message: "campo non previsto: ignorato" });
    }
    for (const f of fields) {
      if (isComputed(f)) {
        if (obj[f.key] !== undefined && obj[f.key] !== null) printedDerived.set(`${prefix}.${f.key}`, obj[f.key]);
        continue;
      }
      const c = coerce(f, obj[f.key]);
      if (!c.ok) issues.push({ path: `${prefix}.${f.key}`, code: "type_mismatch", message: `atteso ${f.type}, trovato ${JSON.stringify(obj[f.key])}` });
      out[f.key] = c.value;
    }
    return out;
  };
  for (const g of t.groups) {
    const v = src[g.key];
    if (g.type === "list") {
      const items = Array.isArray(v) ? v : [];
      data[g.key] = items.map((item, i) => one(g.item_fields!, (item ?? {}) as Record<string, unknown>, `${g.key}[${i}]`));
    } else {
      data[g.key] = one(g.fields!, (v && typeof v === "object" && !Array.isArray(v) ? v : {}) as Record<string, unknown>, g.key);
    }
  }
  computeDerived(t, data);
  issues.push(...checkRanges(t, data));
  return { data, issues, printedDerived };
}

/** A field the server computes: a formula (derived) or a table. */
export const isComputed = (f: TemplateField) => !!(f.derived || f.table);

/** The value of a computed field; null when an input is missing or no row of the table fits. */
function computeField(f: TemplateField, lookup: (name: string) => Num): unknown {
  if (f.derived) return evalDerived(f.derived, lookup);
  const v = evalDerived(f.table!.of, lookup);
  if (v === null) return null;
  return f.table!.rows.find((r) => r.upto === null || v <= r.upto)?.value ?? null;
}

/** Fills every derived field in place, in template order (a derived field may use an earlier one). */
export function computeDerived(t: SheetTemplate, data: SheetData): void {
  const scalar = (path: string): Num => {
    const [g, f] = path.split(".");
    const v = (data[g!] as Record<string, unknown> | undefined)?.[f!];
    return typeof v === "number" ? v : null;
  };
  for (const g of t.groups) {
    if (g.type === "list") {
      for (const item of data[g.key] as Record<string, unknown>[]) {
        for (const f of g.item_fields!) {
          if (!isComputed(f)) continue;
          item[f.key] = computeField(f, (n) =>
            typeof item[n] === "number" ? (item[n] as number) : n in item ? null : scalar(scalarPath(t, g.key, n) ?? n),
          );
        }
      }
    } else {
      const obj = data[g.key] as Record<string, unknown>;
      for (const f of g.fields!) {
        if (!isComputed(f)) continue;
        obj[f.key] = computeField(f, (n) => scalar(scalarPath(t, g.key, n) ?? n));
      }
    }
  }
}

function limitValue(lim: number | string | undefined, groupKey: string, lookup: (path: string) => unknown): number | undefined {
  if (lim === undefined) return undefined;
  if (typeof lim === "number") return lim;
  const v = lookup(lim.includes(".") ? lim : `${groupKey}.${lim}`);
  return typeof v === "number" ? v : undefined;
}

function checkRanges(t: SheetTemplate, data: SheetData): SheetIssue[] {
  const issues: SheetIssue[] = [];
  const lookup = (path: string) => {
    const [g, f] = path.split(".");
    return (data[g!] as Record<string, unknown>)?.[f!];
  };
  const check = (f: TemplateField, v: unknown, path: string, groupKey: string) => {
    if (typeof v !== "number") return;
    const lo = limitValue(f.min, groupKey, lookup);
    const hi = limitValue(f.max, groupKey, lookup);
    if ((lo !== undefined && v < lo) || (hi !== undefined && v > hi)) {
      issues.push({ path, code: "out_of_range", message: `${v} fuori da ${lo ?? "…"}–${hi ?? "…"}` });
    }
  };
  for (const g of t.groups) {
    if (g.type === "list") {
      (data[g.key] as Record<string, unknown>[]).forEach((item, i) => g.item_fields!.forEach((f) => check(f, item[f.key], `${g.key}[${i}].${f.key}`, g.key)));
    } else {
      const obj = data[g.key] as Record<string, unknown>;
      g.fields!.forEach((f) => check(f, obj[f.key], `${g.key}.${f.key}`, g.key));
    }
  }
  return issues;
}

// ---------------------------------------------------------------- dynamic state and references

export type StateMap = Record<string, unknown>;

/**
 * Every dynamic field with its starting value: the sheet's own (a pregen printing current HP), else
 * init_from's (HP from max HP), else the field's default.
 */
export function initialState(t: SheetTemplate, data: SheetData): StateMap {
  const out: StateMap = {};
  for (const g of t.groups) {
    if (g.type === "list") continue;
    const obj = data[g.key] as Record<string, unknown>;
    for (const f of g.fields!) {
      if (!f.dynamic) continue;
      const from = f.init_from ? (f.init_from.includes(".") ? f.init_from : `${g.key}.${f.init_from}`) : `${g.key}.${f.key}`;
      const [fg, ff] = from.split(".");
      out[`${g.key}.${f.key}`] = obj[f.key] ?? (data[fg!] as Record<string, unknown>)?.[ff!] ?? f.default ?? null;
    }
  }
  return out;
}

/** Current value: the match state for dynamic fields, else the sheet. */
function current(t: SheetTemplate, data: SheetData, state: StateMap, path: string): unknown {
  if (path in state) return state[path];
  const [g, f] = path.split(".");
  return (data[g!] as Record<string, unknown>)?.[f!];
}

/** Checks and clamps a new value for a dynamic field (7.3). Throws "bad_request: …" if not allowed. */
export function validateStateValue(t: SheetTemplate, data: SheetData, state: StateMap, path: string, value: unknown): unknown {
  const f = fieldByPath(t, path);
  if (!f) throw new Error(`bad_request: campo inesistente: ${path}`);
  if (!f.dynamic) throw new Error(`bad_request: ${path} non è un valore che cambia in gioco: si modifica la scheda`);
  const c = coerce(f, value);
  if (!c.ok) throw new Error(`bad_request: ${path}: atteso ${f.type}`);
  if (typeof c.value !== "number") return c.value;
  const groupKey = path.split(".")[0]!;
  const look = (p: string) => current(t, data, state, p);
  const lo = limitValue(f.min, groupKey, look);
  const hi = limitValue(f.max, groupKey, look);
  let v = c.value;
  if (lo !== undefined) v = Math.max(lo, v);
  if (hi !== undefined) v = Math.min(hi, v);
  return v;
}

/** Main number of a list item: its first int field that is not derived ("value" of a skill). */
export function itemValueField(g: TemplateGroup): TemplateField | undefined {
  return g.item_fields?.find((f) => (f.type === "int" || f.type === "number") && !isComputed(f));
}

/**
 * Resolves @group.field, @group.item (list item by name slug: its main number) or @group.item.field.
 * Returns undefined when it does not exist: the server never guesses (10.4).
 */
export function resolveRef(t: SheetTemplate, data: SheetData, state: StateMap, ref: string): number | undefined {
  const [gk, a, b] = ref.toLowerCase().split(".");
  const g = t.groups.find((x) => x.key === gk);
  if (!g || !a) return undefined;
  if (g.type === "list") {
    const item = (data[g.key] as Record<string, unknown>[]).find((it) => typeof it[nameKey(g)] === "string" && slug(it[nameKey(g)] as string) === a);
    if (!item) return undefined;
    const fk = b ?? itemValueField(g)?.key;
    const v = fk ? item[fk] : undefined;
    return typeof v === "number" ? v : undefined;
  }
  if (b) return undefined;
  const v = current(t, data, state, `${g.key}.${a}`);
  return typeof v === "number" ? v : undefined;
}

export function nameKey(g: TemplateGroup): string {
  return g.item_fields?.find((f) => f.type === "text")?.key ?? "name";
}

export interface Rollable {
  ref: string;
  label: string;
  value: number;
}

/** Finds what a player means by "Stealth", "spot hidden", "STR", "Forza": field keys, labels, item names. */
// Italian and English names of the same skill (live combat test, 20/12/2026: the Master asked for
// «Lotta» on an English sheet, eight times refused). Tried only when the name itself is not found.
const SKILL_SYNONYMS = [
  ["Fighting (Brawl)", "Brawl", "Fighting", "Combattere (Rissa)", "Rissa", "Lotta", "Combattere", "Corpo a corpo", "Pugno"],
  ["Dodge", "Schivare", "Schivata"],
  ["Firearms (Handgun)", "Handgun", "Firearms", "Armi da fuoco (Pistola)", "Pistola", "Armi da fuoco"],
  ["Firearms (Rifle/Shotgun)", "Rifle/Shotgun", "Armi da fuoco (Fucile)", "Fucile"],
  ["Listen", "Ascoltare"], ["Spot Hidden", "Individuare", "Osservare", "Notare"], ["Stealth", "Furtività", "Nascondersi"],
  ["Jump", "Saltare"], ["Climb", "Arrampicarsi", "Scalare"], ["Swim", "Nuotare"], ["Throw", "Lanciare"],
  ["Psychology", "Psicologia"], ["Persuade", "Persuadere"], ["Fast Talk", "Raggirare"], ["Intimidate", "Intimidire"], ["Charm", "Fascino"],
  ["First Aid", "Pronto Soccorso"], ["Medicine", "Medicina"], ["Library Use", "Biblioteca", "Usare biblioteche"], ["Track", "Seguire tracce"],
  // Characteristics (chase test, 20/12/2026: «Costituzione» on a sheet that says CON).
  ["CON", "Costituzione", "Constitution", "COS"], ["STR", "Forza", "Strength", "FOR"], ["DEX", "Destrezza", "Dexterity", "DES"],
  ["POW", "Potere", "Power", "POT"], ["SIZ", "Taglia", "Size", "TAG"], ["INT", "Intelligenza", "Intelligence", "Idea"], // The rulebook calls them by other names too (trial of 1/1/2027: a «Know» roll asked and that could not be made).
  ["EDU", "Istruzione", "Education", "IST", "Know", "Conoscenza", "Conoscenze", "Sapere"],
  ["APP", "Aspetto", "Appearance"], ["Luck", "Fortuna"], ["Drive Auto", "Guidare", "Guidare auto", "Guida"], ["MOV", "Movimento", "Move"], ["SAN", "Sanità", "Sanita", "Sanity", "Sanità mentale"],
];

export function findRollable(t: SheetTemplate, data: SheetData, state: StateMap, query: string): Rollable | undefined {
  const direct = findRollableExact(t, data, state, query);
  if (direct) return direct;
  const q = slug(query);
  const group = SKILL_SYNONYMS.find((g) => g.some((n) => slug(n) === q));
  for (const n of group ?? []) {
    if (slug(n) === q) continue;
    const hit = findRollableExact(t, data, state, n);
    if (hit) return hit;
  }
  return undefined;
}

function findRollableExact(t: SheetTemplate, data: SheetData, state: StateMap, query: string): Rollable | undefined {
  const q = slug(query);
  if (!q) return undefined;
  for (const g of t.groups) {
    if (g.type === "list") {
      const vf = itemValueField(g);
      if (!vf) continue;
      for (const item of data[g.key] as Record<string, unknown>[]) {
        const name = item[nameKey(g)];
        if (typeof name === "string" && slug(name) === q && typeof item[vf.key] === "number") {
          return { ref: `${g.key}.${q}`, label: name, value: item[vf.key] as number };
        }
      }
    } else {
      for (const f of g.fields!) {
        if (f.type !== "int" && f.type !== "number") continue;
        if (f.key === q || slug(f.label) === q) {
          const v = current(t, data, state, `${g.key}.${f.key}`);
          if (typeof v === "number") return { ref: `${g.key}.${f.key}`, label: f.label, value: v };
        }
      }
    }
  }
  return undefined;
}

/** Display name and concept read from the sheet. */
export function sheetIdentity(t: SheetTemplate, data: SheetData): { name: string | null; concept: string | null } {
  const get = (path?: string) => {
    if (!path) return null;
    const [g, f] = path.split(".");
    const v = (data[g!] as Record<string, unknown>)?.[f!];
    return typeof v === "string" && v.trim() ? v.trim() : null;
  };
  return { name: get(t.name_field), concept: get(t.concept_field) };
}
