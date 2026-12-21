// Custom characters (Riccardo, 21/12/2026: "un'interfaccia per creare i personaggi custom").
// The rules of a game's character creation live in the campaign's database, written from its rulebook
// (never in the public repository): characteristics and how they are generated, age, occupations with
// their skills and points, personal interest points. This module is the generic engine: it rolls the
// dice once (the draft keeps them, so a reload never rerolls), then turns the player's choices into a
// sheet of the campaign's template, checking every total.

import { z } from "zod";

import { isDiceExpression, rollDice } from "../dice/expr";
import type { Rng } from "../dice/rng";
import { baseValue, type RollableSkill } from "./rollables";
import { computeDerived, evalDerived, type SheetData, type SheetTemplate } from "./template";

const Key = z.string().regex(/^[a-z][a-z0-9_]*$/).max(40);
const Path = z.string().regex(/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/);
const Formula = z.string().min(1).max(200);
const Dice = z.string().min(2).max(40).refine(isDiceExpression, "espressione di dadi non valida");
const Int = z.number().int();

const OccupationSkill = z.union([
  z.string().min(1).max(80),
  z.object({ choose: Int.min(1).max(10), of: z.array(z.string().min(1).max(80)).min(1).max(30) }),
  z.object({ any: Int.min(1).max(10) }),
]);

export const CreationRulesSchema = z.object({
  /** Group of the template that holds the characteristics ("caratteristiche"). */
  group: Key,
  characteristics: z.array(z.object({ key: Key, label: z.string().min(1).max(20), dice: Dice, times: Int.min(1).max(20).default(1) })).min(1).max(12),
  methods: z.object({
    roll: z.boolean().default(true),
    point_buy: z.object({ total: Int.min(1), min: Int.min(0), max: Int.min(1) }).nullable().default(null),
    fixed_set: z.array(Int.min(0)).nullable().default(null),
  }),
  luck: z.object({ field: Path, dice: Dice, times: Int.min(1).max(20).default(1) }).nullable().default(null),
  age: z
    .object({
      field: Path,
      min: Int.min(0),
      max: Int.min(1),
      brackets: z
        .array(
          z.object({
            from: Int,
            to: Int,
            /** Points the player takes away, split as they like among these characteristics. */
            deduct: z.object({ points: Int.min(0), among: z.array(Key).min(1) }).nullable().default(null),
            /** Fixed reductions. */
            reduce: z.array(z.object({ key: Key, points: Int.min(0) })).default([]),
            /** Improvement checks: a d100 over the current value adds `gain`, up to `max`. */
            improve: z.object({ key: Key, checks: Int.min(0).max(10), gain: Dice, max: Int.min(1) }).nullable().default(null),
            /** Luck rolled this many times, the best kept. */
            luck_rolls: Int.min(1).max(5).default(1),
          }),
        )
        .default([]),
    })
    .nullable()
    .default(null),
  /** Starting values of other fields, as formulas over the sheet ("derivati.san": "pow"). */
  start_values: z.record(Path, Formula).default({}),
  occupations: z
    .array(
      z.object({
        name: z.string().min(1).max(80),
        name_it: z.string().max(80).nullable().default(null),
        note: z.string().max(300).nullable().default(null),
        skills: z.array(OccupationSkill).max(20),
        credit: z.tuple([Int.min(0), Int.min(0)]),
        /** Occupation skill points: "edu * 4", "edu * 2 + max(dex, str) * 2". */
        points: Formula,
      }),
    )
    .min(1)
    .max(300),
  personal: z.object({ points: Formula, excluded: z.array(z.string().max(80)).default([]) }),
  /** The skill that measures wealth, inside the occupation's range ("Credit Rating"). */
  credit_skill: z.string().min(1).max(80),
  /** Highest starting value of a skill (99, or 75 with the optional cap). */
  skill_max: Int.min(1).max(1000).default(99),
  skills_group: Key,
  combat: z
    .object({
      group: Key,
      /** Skills whose name starts with one of these go to the combat list ("Fighting", "Firearms", "Dodge"). */
      prefixes: z.array(z.string().min(1).max(40)).default([]),
      /** Always on the sheet, even at base value, with the name and damage the combat list uses. */
      always: z.array(z.object({ skill: z.string().min(1).max(80), name: z.string().min(1).max(80), damage: z.string().max(40).nullable().default(null) })).default([]),
    })
    .nullable()
    .default(null),
  /** Template groups the player writes freely: background, equipment. */
  text_groups: z.array(Key).default([]),
});

export type CreationRules = z.infer<typeof CreationRulesSchema>;
export type Method = "roll" | "point_buy" | "fixed_set";

export interface Draft {
  method: Method;
  age: number | null;
  /** Rolled characteristics (method "roll"): the dice and the value. */
  rolls: Record<string, { dice: number[]; value: number }> | null;
  luck: { rolls: number[]; value: number } | null;
  /** Improvement checks rolled up front, applied in order to the value the player ends up with. */
  improve: { d100: number; gain: number }[];
  created_at: string;
}

export interface Choices {
  name?: string;
  concept?: string;
  /** Method point_buy or fixed_set: the value of each characteristic. */
  characteristics?: Record<string, number>;
  /** Age deduction, split among the allowed characteristics. */
  age_deduct?: Record<string, number>;
  occupation?: string;
  /** The skills the player takes as occupation skills, specializations included ("Art and Craft (Photography)"). */
  occupation_skills?: string[];
  occupation_points?: Record<string, number>;
  personal_points?: Record<string, number>;
  /** "group.field" -> text, only in text_groups. */
  texts?: Record<string, string>;
}

export interface Built {
  data: SheetData;
  characteristics: Record<string, number>;
  occupation: { total: number; spent: number } | null;
  personal: { total: number; spent: number };
  skills: { name: string; base: number; occupation: number; personal: number; value: number }[];
  issues: string[];
}

/** Parses the rules; throws Error("bad_request: …") listing every problem. */
export function parseCreationRules(raw: unknown, template: SheetTemplate | null): CreationRules {
  const r = CreationRulesSchema.safeParse(raw);
  if (!r.success) throw new Error(`bad_request: regole di creazione non valide: ${r.error.issues.slice(0, 6).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  const rules = r.data;
  const problems: string[] = [];
  if (!rules.methods.roll && !rules.methods.point_buy && !rules.methods.fixed_set) problems.push("serve almeno un metodo per le caratteristiche");
  if (rules.methods.fixed_set && rules.methods.fixed_set.length !== rules.characteristics.length) problems.push("fixed_set deve avere un valore per caratteristica");
  if (template) {
    const groups = new Map(template.groups.map((g) => [g.key, g]));
    const has = (path: string) => {
      const [g, f] = path.split(".");
      return groups.get(g!)?.fields?.some((x) => x.key === f) ?? false;
    };
    const cg = groups.get(rules.group);
    if (!cg?.fields) problems.push(`il modello non ha il gruppo ${rules.group}`);
    else for (const c of rules.characteristics) if (!cg.fields.some((f) => f.key === c.key)) problems.push(`il modello non ha ${rules.group}.${c.key}`);
    if (rules.luck && !has(rules.luck.field)) problems.push(`il modello non ha ${rules.luck.field}`);
    if (rules.age && !has(rules.age.field)) problems.push(`il modello non ha ${rules.age.field}`);
    for (const p of Object.keys(rules.start_values)) if (!has(p)) problems.push(`il modello non ha ${p}`);
    if (groups.get(rules.skills_group)?.type !== "list") problems.push(`${rules.skills_group} non è una lista nel modello`);
    if (rules.combat && groups.get(rules.combat.group)?.type !== "list") problems.push(`${rules.combat.group} non è una lista nel modello`);
    for (const g of rules.text_groups) if (!groups.get(g)?.fields) problems.push(`il modello non ha il gruppo ${g}`);
  }
  if (problems.length) throw new Error(`bad_request: ${problems.join("; ")}`);
  return rules;
}

const rollTotal = (dice: string, times: number, rng: Rng) => {
  const r = rollDice(dice, rng);
  return { dice: r.dice.flatMap((g) => g.rolls), value: r.total * times };
};

export function bracketFor(rules: CreationRules, age: number | null) {
  if (!rules.age || age === null) return null;
  return rules.age.brackets.find((b) => age >= b.from && age <= b.to) ?? null;
}

/** Every die of a new character, rolled once: characteristics (method roll), Luck, improvement checks. */
export function startDraft(rules: CreationRules, method: Method, age: number | null, rng: Rng, at: string): Draft {
  if (method === "roll" && !rules.methods.roll) throw new Error("bad_request: questo gioco non tira le caratteristiche");
  if (method === "point_buy" && !rules.methods.point_buy) throw new Error("bad_request: questo gioco non ha i punti da distribuire");
  if (method === "fixed_set" && !rules.methods.fixed_set) throw new Error("bad_request: questo gioco non ha la serie di valori fissi");
  if (rules.age) {
    if (age === null || !Number.isInteger(age) || age < rules.age.min || age > rules.age.max) throw new Error(`bad_request: l'età va da ${rules.age.min} a ${rules.age.max}`);
  }
  const b = bracketFor(rules, age);
  const rolls = method === "roll" ? Object.fromEntries(rules.characteristics.map((c) => [c.key, rollTotal(c.dice, c.times, rng)])) : null;
  let luck: Draft["luck"] = null;
  if (rules.luck) {
    const tries = Array.from({ length: b?.luck_rolls ?? 1 }, () => rollTotal(rules.luck!.dice, rules.luck!.times, rng).value);
    luck = { rolls: tries, value: Math.max(...tries) };
  }
  const improve = b?.improve ? Array.from({ length: b.improve.checks }, () => ({ d100: rng.die(100), gain: rollDice(b.improve!.gain, rng).total })) : [];
  return { method, age: rules.age ? age : null, rolls, luck, improve, created_at: at };
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
const GENERIC = /\((speciali[sz]ations?|any|qualsiasi)\)/i;
const baseName = (s: string) => norm(s.replace(/\s*\(.*$/, ""));
const isGeneric = (s: string) => GENERIC.test(s) || !s.includes("(");

/** Does a skill the player took fit a skill of the occupation? "Art and Craft (any)" takes any specialization. */
export function skillFits(spec: string, name: string): boolean {
  if (norm(spec) === norm(name)) return true;
  return isGeneric(spec) && baseName(spec) === baseName(name);
}

/** The catalogue skill for a name, a specialization of a generic one included. */
export function catalogSkill(catalog: RollableSkill[], name: string): RollableSkill | undefined {
  const n = norm(name);
  return (
    catalog.find((s) => norm(s.nome) === n || (s.nome_it && norm(s.nome_it) === n)) ??
    catalog.find((s) => GENERIC.test(s.nome) && baseName(s.nome) === baseName(name)) ??
    catalog.find((s) => !s.nome.includes("(") && baseName(s.nome) === baseName(name))
  );
}

/** Fits the chosen skills into the occupation's slots: fixed ones first, then the choices, then "any". */
export function fitOccupation(occ: CreationRules["occupations"][number], chosen: string[], excluded: string[]): { ok: boolean; problem?: string } {
  const fixed = occ.skills.filter((s): s is string => typeof s === "string");
  const choices = occ.skills.filter((s): s is { choose: number; of: string[] } => typeof s === "object" && "choose" in s).map((c) => ({ ...c, left: c.choose }));
  let any = occ.skills.filter((s): s is { any: number } => typeof s === "object" && "any" in s).reduce((a, s) => a + s.any, 0);
  const freeFixed = [...fixed];
  const seen = new Set<string>();
  for (const name of chosen) {
    if (seen.has(norm(name))) return { ok: false, problem: `«${name}» è scelta due volte` };
    seen.add(norm(name));
    const i = freeFixed.findIndex((f) => skillFits(f, name));
    if (i >= 0) {
      freeFixed.splice(i, 1);
      continue;
    }
    const c = choices.find((x) => x.left > 0 && x.of.some((o) => skillFits(o, name)));
    if (c) {
      c.left--;
      continue;
    }
    if (any > 0 && !excluded.some((e) => skillFits(e, name))) {
      any--;
      continue;
    }
    return { ok: false, problem: `«${name}» non è un'abilità di ${occ.name}, o i posti a scelta sono finiti` };
  }
  return { ok: true };
}

function emptyData(t: SheetTemplate): SheetData {
  const data: SheetData = {};
  for (const g of t.groups) data[g.key] = g.type === "list" ? [] : Object.fromEntries(g.fields!.map((f) => [f.key, null]));
  return data;
}

function scalarLookup(t: SheetTemplate, data: SheetData) {
  return (name: string): number | null => {
    const read = (g: string, f: string) => {
      const v = (data[g] as Record<string, unknown> | undefined)?.[f];
      return typeof v === "number" ? v : null;
    };
    if (name.includes(".")) {
      const [g, f] = name.split(".");
      return read(g!, f!);
    }
    for (const g of t.groups) if (g.fields?.some((f) => f.key === name)) return read(g.key, name);
    return null;
  };
}

const setScalar = (data: SheetData, path: string, value: unknown) => {
  const [g, f] = path.split(".");
  (data[g!] as Record<string, unknown>)[f!] = value;
};

/**
 * Builds the sheet from the draft and the choices. Never throws on the player's mistakes: they are in
 * `issues`, so the page can show the sheet while it is being filled; a character is saved only without issues.
 */
export function buildCharacter(rules: CreationRules, t: SheetTemplate, catalog: RollableSkill[], draft: Draft, ch: Choices): Built {
  const issues: string[] = [];
  const data = emptyData(t);
  const keys = rules.characteristics.map((c) => c.key);
  const label = (k: string) => rules.characteristics.find((c) => c.key === k)?.label ?? k;

  // Characteristics: rolled, bought or from the fixed set.
  const chars: Record<string, number> = {};
  if (draft.method === "roll") for (const k of keys) chars[k] = draft.rolls?.[k]?.value ?? 0;
  else {
    const given = ch.characteristics ?? {};
    for (const k of keys) {
      const v = given[k];
      chars[k] = Number.isInteger(v) ? v! : 0;
      if (!Number.isInteger(v)) issues.push(`manca il valore di ${label(k)}`);
    }
    if (draft.method === "point_buy" && rules.methods.point_buy) {
      const pb = rules.methods.point_buy;
      const sum = keys.reduce((a, k) => a + chars[k]!, 0);
      if (sum > pb.total) issues.push(`hai distribuito ${sum} punti su ${pb.total}`);
      for (const k of keys) if (chars[k]! < pb.min || chars[k]! > pb.max) issues.push(`${label(k)} va da ${pb.min} a ${pb.max}`);
    }
    if (draft.method === "fixed_set" && rules.methods.fixed_set) {
      const want = [...rules.methods.fixed_set].sort((a, b) => a - b).join(",");
      if (keys.map((k) => chars[k]!).sort((a, b) => a - b).join(",") !== want) issues.push(`usa ogni valore della serie ${rules.methods.fixed_set.join(", ")} una volta sola`);
    }
  }

  // Age.
  const b = bracketFor(rules, draft.age);
  if (b?.deduct) {
    const d = ch.age_deduct ?? {};
    let total = 0;
    for (const [k, v] of Object.entries(d)) {
      if (!b.deduct.among.includes(k)) {
        issues.push(`l'età non toglie punti a ${label(k)}`);
        continue;
      }
      if (!Number.isInteger(v) || v < 0) {
        issues.push(`punti da togliere a ${label(k)} non validi`);
        continue;
      }
      total += v;
      chars[k] = chars[k]! - v;
    }
    if (total !== b.deduct.points) issues.push(`per l'età togli ${b.deduct.points} punti in tutto tra ${b.deduct.among.map(label).join(", ")} (ora ${total})`);
  }
  for (const r of b?.reduce ?? []) chars[r.key] = (chars[r.key] ?? 0) - r.points;
  if (b?.improve) {
    const k = b.improve.key;
    for (const check of draft.improve) if (check.d100 > (chars[k] ?? 0)) chars[k] = Math.min(b.improve.max, (chars[k] ?? 0) + check.gain);
  }
  for (const k of keys) if (chars[k]! < 1) issues.push(`${label(k)} non può scendere sotto 1`);
  for (const k of keys) setScalar(data, `${rules.group}.${k}`, chars[k]);

  // Identity.
  const name = (ch.name ?? "").trim().slice(0, 60);
  if (!name) issues.push("manca il nome");
  setScalar(data, t.name_field, name);
  if (t.concept_field) setScalar(data, t.concept_field, (ch.concept ?? "").trim().slice(0, 80) || null);
  if (rules.age) setScalar(data, rules.age.field, draft.age);
  if (rules.luck && draft.luck) setScalar(data, rules.luck.field, draft.luck.value);

  computeDerived(t, data);
  const lookup = scalarLookup(t, data);
  for (const [path, f] of Object.entries(rules.start_values)) {
    const v = evalDerived(f, lookup);
    setScalar(data, path, v === null ? null : Math.floor(v));
  }
  const evalPoints = (f: string) => Math.max(0, Math.floor(evalDerived(f, lookup) ?? 0));

  // Occupation.
  const occ = ch.occupation ? rules.occupations.find((o) => norm(o.name) === norm(ch.occupation!)) : undefined;
  if (!ch.occupation) issues.push("scegli un'occupazione");
  else if (!occ) issues.push(`occupazione sconosciuta: ${ch.occupation}`);
  const chosen = (ch.occupation_skills ?? []).map((s) => s.trim()).filter(Boolean);
  if (occ) {
    const fit = fitOccupation(occ, chosen, rules.personal.excluded);
    if (!fit.ok) issues.push(fit.problem!);
  }
  const occTotal = occ ? evalPoints(occ.points) : 0;
  const persTotal = evalPoints(rules.personal.points);
  const isOcc = (n: string) => skillFits(rules.credit_skill, n) || chosen.some((c) => norm(c) === norm(n));

  const points = new Map<string, { name: string; occupation: number; personal: number }>();
  const add = (bag: Record<string, number> | undefined, kind: "occupation" | "personal") => {
    for (const [n, v] of Object.entries(bag ?? {})) {
      if (!v) continue;
      if (!Number.isInteger(v) || v < 0) {
        issues.push(`punti non validi per ${n}`);
        continue;
      }
      const sk = catalogSkill(catalog, n);
      if (!sk) {
        issues.push(`abilità sconosciuta: ${n}`);
        continue;
      }
      if (GENERIC.test(n) || ((GENERIC.test(sk.nome) || !sk.nome.includes("(")) && sk.nome !== n.trim() && !/\([^)]*\S[^)]*\)\s*$/.test(n))) {
        issues.push(`scrivi la specializzazione di ${n}`);
        continue;
      }
      if (kind === "occupation" && !isOcc(n)) {
        issues.push(`${n} non è tra le abilità dell'occupazione: usa i punti degli interessi personali`);
        continue;
      }
      if (kind === "personal" && rules.personal.excluded.some((e) => skillFits(e, n))) {
        issues.push(`${n} non si può alzare con gli interessi personali`);
        continue;
      }
      const key = norm(n);
      const cur = points.get(key) ?? { name: n.trim(), occupation: 0, personal: 0 };
      cur[kind] += v;
      points.set(key, cur);
    }
  };
  add(ch.occupation_points, "occupation");
  add(ch.personal_points, "personal");
  const spentOcc = [...points.values()].reduce((a, p) => a + p.occupation, 0);
  const spentPers = [...points.values()].reduce((a, p) => a + p.personal, 0);
  if (spentOcc > occTotal) issues.push(`punti dell'occupazione: ${spentOcc} su ${occTotal}`);
  if (spentPers > persTotal) issues.push(`punti degli interessi personali: ${spentPers} su ${persTotal}`);

  // Skills on the sheet: those with points, the credit skill, and the combat ones always there.
  const charLookup = (n: string) => chars[n.toLowerCase()] ?? lookup(n.toLowerCase()) ?? undefined;
  const always = rules.combat?.always ?? [];
  for (const a of always) if (!points.has(norm(a.skill))) points.set(norm(a.skill), { name: a.skill, occupation: 0, personal: 0 });
  if (!points.has(norm(rules.credit_skill))) points.set(norm(rules.credit_skill), { name: rules.credit_skill, occupation: 0, personal: 0 });
  const skills: Built["skills"] = [];
  for (const p of points.values()) {
    const sk = catalogSkill(catalog, p.name);
    const base = sk ? (baseValue(sk, charLookup) ?? 0) : 0;
    const value = base + p.occupation + p.personal;
    if (value > rules.skill_max && p.occupation + p.personal > 0) issues.push(`${p.name} supera ${rules.skill_max}`);
    skills.push({ name: p.name, base, occupation: p.occupation, personal: p.personal, value });
  }
  const credit = skills.find((s) => skillFits(rules.credit_skill, s.name));
  if (occ && credit && (credit.value < occ.credit[0] || credit.value > occ.credit[1])) issues.push(`${rules.credit_skill} per ${occ.name} va da ${occ.credit[0]} a ${occ.credit[1]} (ora ${credit.value})`);

  const combatList = rules.combat ? (data[rules.combat.group] as Record<string, unknown>[]) : null;
  const skillList = data[rules.skills_group] as Record<string, unknown>[];
  for (const s of skills.sort((a, b) => a.name.localeCompare(b.name))) {
    const a = always.find((x) => norm(x.skill) === norm(s.name));
    const inCombat = rules.combat && (a || rules.combat.prefixes.some((pre) => norm(s.name).startsWith(norm(pre))));
    if (inCombat && combatList) combatList.push({ name: a?.name ?? s.name, value: s.value, ...(a ? { damage: a.damage } : {}) });
    else if (s.occupation + s.personal > 0 || s === credit) skillList.push({ name: s.name, value: s.value });
  }

  // Free texts.
  for (const [path, text] of Object.entries(ch.texts ?? {})) {
    const [g, f] = path.split(".");
    const group = t.groups.find((x) => x.key === g);
    const field = group?.fields?.find((x) => x.key === f);
    if (!group || !field || !rules.text_groups.includes(g!) || (field.type !== "text" && field.type !== "longtext")) continue;
    const v = String(text ?? "").trim().slice(0, field.type === "text" ? 200 : 2000);
    setScalar(data, path, v || null);
  }

  computeDerived(t, data);
  return {
    data,
    characteristics: chars,
    occupation: occ ? { total: occTotal, spent: spentOcc } : null,
    personal: { total: persTotal, spent: spentPers },
    skills,
    issues,
  };
}
