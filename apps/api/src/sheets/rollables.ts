// The catalogue of every possible check (Riccardo, 19/12/2026): characteristics and all the skills of the
// rulebook with their base value. Sheets list only improved skills; any other skill rolls at its base.

import { isDiceExpression } from "../dice/expr";
import { numberInText } from "./checks";
import { evalDerived, findRollable, slug, type Rollable, type SheetData, type SheetTemplate, type StateMap } from "./template";

export interface RollableStat {
  nome: string;
  nome_it: string | null;
  uso: string | null;
}

export interface RollableSkill extends RollableStat {
  /** "25", or a formula over characteristics ("DEX/2", "EDU"), or null. */
  base: string | null;
}

/** A table or a duration to roll on: "Table VII: Bouts of Madness—Real Time", 1D10. */
export interface RollableTable extends RollableStat {
  dadi: string;
  /** Rolled together with the table ("1D10 rounds"), so one roll says what happens and for how long. */
  durata?: { dadi: string; unita: string } | null;
  /** What each result means, in a few words ("1–1: Amnesia…"). Local data only, never in the repository. */
  righe?: { da: number; a: number; testo: string }[] | null;
}

/** The row of `table` for a rolled `total`. */
export function tableRow(table: RollableTable, total: number): string | null {
  return table.righe?.find((r) => total >= r.da && total <= r.a)?.testo ?? null;
}

export interface RollableIssue {
  nome: string;
  message: string;
}

export interface RollableCatalog {
  caratteristiche: RollableStat[];
  tabelle: RollableTable[];
  abilita: RollableSkill[];
  issues: RollableIssue[];
  sources: { doc_id: string; page_from: number; page_to: number }[];
  created_at: string;
  approved_at: string | null;
}

const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/** Cleans the LLM output (or the admin's edit): names required, bases numbers or formulas, checked on the source. */
export function normalizeRollables(raw: unknown, material: string): Pick<RollableCatalog, "caratteristiche" | "abilita" | "tabelle" | "issues"> {
  const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const issues: RollableIssue[] = [];
  const list = (v: unknown) => (Array.isArray(v) ? v : []).filter((x): x is Record<string, unknown> => !!x && typeof x === "object");
  const seen = new Set<string>();
  const stat = (x: Record<string, unknown>): RollableStat | null => {
    const nome = str(x.nome, 80);
    if (!nome || seen.has(slug(nome))) return null;
    seen.add(slug(nome));
    return { nome, nome_it: str(x.nome_it, 80), uso: str(x.uso, 120) };
  };
  const caratteristiche = list(src.caratteristiche).map(stat).filter((x): x is RollableStat => !!x);
  const abilita: RollableSkill[] = [];
  for (const x of list(src.abilita)) {
    const s = stat(x);
    if (!s) continue;
    let base = x.base === null || x.base === undefined ? null : String(x.base).replace(/%/g, "").trim() || null;
    if (base !== null && /^(none|null|varies|variabile|—|-)$/i.test(base)) base = null;
    if (base !== null && /^\d{1,3}$/.test(base)) {
      const n = Number(base);
      if (material && !numberInText(material, n) && !material.includes(base.padStart(2, "0"))) {
        issues.push({ nome: s.nome, message: `valore base ${base} non trovato nelle pagine` });
      }
    } else if (base !== null) {
      base = base.replace(/\bhalf\s+(\w+)/i, "$1/2").replace(/^equals\s+/i, "").toUpperCase();
      // A formula may only use the characteristics of the catalogue ("DEX/2", "EDU").
      const known = new Set(caratteristiche.map((c) => c.nome.toLowerCase()));
      try {
        evalDerived(base.toLowerCase(), (n) => {
          if (!known.has(n) && !["floor", "ceil", "round", "min", "max"].includes(n)) throw new Error(n);
          return 1;
        });
      } catch {
        issues.push({ nome: s.nome, message: `valore base «${base}» non è un numero né una formula` });
        base = null;
      }
    }
    abilita.push({ ...s, base });
  }
  const tabelle: RollableTable[] = [];
  for (const x of list(src.tabelle)) {
    const s = stat(x);
    if (!s) continue;
    const dadi = typeof x.dadi === "string" ? x.dadi.replace(/\s+/g, "").toLowerCase() : "";
    if (!isDiceExpression(dadi)) {
      issues.push({ nome: s.nome, message: `«${String(x.dadi ?? "")}» non è un tiro di dadi` });
      continue;
    }
    const d = x.durata && typeof x.durata === "object" ? (x.durata as Record<string, unknown>) : null;
    const durDice = typeof d?.dadi === "string" ? d.dadi.replace(/\s+/g, "").toLowerCase() : "";
    const durata = d && isDiceExpression(durDice) ? { dadi: durDice, unita: str(d.unita, 30) ?? "" } : null;
    if (d && !durata) issues.push({ nome: s.nome, message: `durata «${String(d.dadi ?? "")}» non è un tiro di dadi` });
    const righe = list(x.righe)
      .map((r) => ({ da: Number(r.da), a: Number(r.a ?? r.da), testo: str(r.testo, 400) ?? "" }))
      .filter((r) => Number.isInteger(r.da) && Number.isInteger(r.a) && r.a >= r.da && r.testo)
      .slice(0, 100);
    tabelle.push({ ...s, dadi, durata, righe: righe.length ? righe : null });
  }
  return { caratteristiche, abilita, tabelle, issues };
}

/** Finds a catalogue skill by its name or Italian name, ignoring "(any)"-style specialisations. */
export function findCatalogSkill(cat: Pick<RollableCatalog, "abilita">, query: string): RollableSkill | undefined {
  const q = slug(query);
  const bare = (s: string) => slug(s.replace(/\((speciali[sz]ations?|any|qualsiasi|altre|una qualsiasi)\)/i, ""));
  const spec = (s: string | null) => (s ? slug(s.match(/\(([^)]+)\)/)?.[1] ?? "") : "");
  return (
    cat.abilita.find((a) => slug(a.nome) === q || (a.nome_it && slug(a.nome_it) === q)) ??
    cat.abilita.find((a) => bare(a.nome) === q || (a.nome_it && bare(a.nome_it) === q)) ??
    // "Brawl" or "Rissa" alone: the specialisation's name.
    cat.abilita.find((a) => spec(a.nome) === q || spec(a.nome_it) === q)
  );
}

/** Base value of a skill: a number, or a formula evaluated on the character's values. */
export function baseValue(skill: RollableSkill, lookup: (name: string) => number | undefined): number | undefined {
  if (skill.base === null) return undefined;
  if (/^\d+$/.test(skill.base)) return Number(skill.base);
  const v = evalDerived(skill.base.toLowerCase(), (n) => lookup(n) ?? null);
  return v === null ? undefined : Math.floor(v);
}

// ---------------------------------------------------------------- per character (Riccardo, 19/12/2026)

const GENERIC = /\((speciali[sz]ations?|any|qualsiasi)\)/i;
const isGeneric = (s: RollableSkill) => GENERIC.test(s.nome);
const inner = (name: string) => name.match(/\(([^)]+)\)/)?.[1] ?? null;
const firstWord = (name: string) => slug(name.split(/[\s/,(]/)[0] ?? "");

/** Names on the sheet that are this catalogue skill: "Fighting (Brawl)" is also "Brawl" in the combat list. */
function sheetNamesFor(skill: RollableSkill): string[] {
  const names = [skill.nome, ...(skill.nome_it ? [skill.nome_it] : [])];
  const spec = inner(skill.nome);
  if (spec && !GENERIC.test(skill.nome) && !/^own$/i.test(spec)) names.push(spec);
  return names;
}

/** The sheet's value for a catalogue skill, if the character has points in it. */
export function skillOnSheet(t: SheetTemplate, data: SheetData, state: StateMap, skill: RollableSkill): Rollable | undefined {
  if (isGeneric(skill)) return undefined;
  for (const n of sheetNamesFor(skill)) {
    const found = findRollable(t, data, state, n);
    if (found) return found;
  }
  return undefined;
}

export interface BaseSkill {
  nome: string;
  nome_it: string | null;
  value: number;
}

/**
 * Every catalogue skill the character has no points in, at its base value computed on the sheet
 * (Dodge = half his DEX, Language (Own) = his EDU). A generic specialisation stays, as "(altre)" when
 * the sheet has one of its specialisations: the others are at the base value.
 */
export function baseSkills(cat: Pick<RollableCatalog, "abilita">, t: SheetTemplate, data: SheetData, state: StateMap): BaseSkill[] {
  const lookup = (n: string) => findRollable(t, data, state, n)?.value;
  const listNames = t.groups
    .filter((g) => g.type === "list")
    .flatMap((g) => (data[g.key] as Record<string, unknown>[]).map((i) => String(i.name ?? i.nome ?? "")));
  const out: BaseSkill[] = [];
  for (const skill of cat.abilita) {
    if (skillOnSheet(t, data, state, skill)) continue;
    const value = baseValue(skill, lookup);
    if (value === undefined) continue;
    let nome = skill.nome;
    if (isGeneric(skill)) {
      const has = listNames.some((n) => firstWord(n) === firstWord(skill.nome));
      nome = skill.nome.replace(GENERIC, has ? "(altre)" : "(qualsiasi)");
    }
    out.push({ nome, nome_it: skill.nome_it?.replace(GENERIC, "").trim() || null, value });
  }
  return out;
}

/** One line for the Master: "Abilità al valore base: Ascoltare (Listen) 20; Schivare (Dodge) 35; …". */
export function baseSkillsLine(skills: BaseSkill[]): string {
  if (!skills.length) return "";
  return `Abilità al valore base: ${skills.map((s) => `${s.nome_it && s.nome_it !== s.nome ? `${s.nome_it} (${s.nome})` : s.nome} ${s.value}`).join("; ")}`;
}
