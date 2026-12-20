// What a player can write after /roll, for the suggestions in the chat (Riccardo, 19/12/2026): every
// characteristic, skill (with points or at base value), attack with its damage, and plain dice.

import { isDiceExpression } from "../dice/expr";
import { baseSkills, findCatalogSkill, type RollableCatalog } from "./rollables";
import { findRollable, slug, type Rollable, type SheetData, type SheetTemplate, type StateMap } from "./template";

export type OptionKind = "caratteristica" | "abilita" | "attacco" | "danno" | "tabella" | "dadi";

export interface RollOption {
  kind: OptionKind;
  /** What the menu shows: "Furtività (Stealth)". */
  label: string;
  /** What goes after "/roll ". */
  insert: string;
  value: number | null;
  /** A d100 check: difficulty and bonus/penalty dice apply. */
  check: boolean;
  /** At base value: the character has no points in it. */
  base: boolean;
  detail: string;
}

const PLAIN_DICE: Record<string, string[]> = {
  d100_levels: ["1d100", "1d10", "1d8", "1d6", "1d4", "1d3", "2d6", "1d20"],
  d20: ["1d20", "1d20+@", "2d20kh1", "2d20kl1", "1d12", "1d10", "1d8", "1d6", "1d4"],
  pool: ["1d10", "1d6"],
};

const CHAR_GROUP = /caratterist|characteristic|attribut|statistic/i;
const ALWAYS_STAT = /^(luck|fortuna|san|sanit|sanity)/i;
const DAMAGE = /^(damage|danno|dmg)/i;
const DAMAGE_BONUS = /^(damage_bonus|bonus_al_danno|bonus_danno|db)$|bonus al danno|damage bonus/i;
/** Attack skills without a weapon on the sheet: "Fighting (Sword)", "Firearms (Handgun)". */
const ATTACK_SKILL = /^(fighting|firearms|combattere|armi da fuoco)\b/i;
const NO_BONUS = /^(0|\+0|none|nessuno|—|-)$/i;

/** The sheet's damage bonus ("+1D4", "0", "-1"), or null. */
export function damageBonusOf(t: SheetTemplate, data: SheetData): string | null {
  const dbField = t.groups.filter((g) => g.type !== "list").flatMap((g) => g.fields!.map((f) => ({ g, f }))).find(({ f }) => DAMAGE_BONUS.test(f.key) || DAMAGE_BONUS.test(f.label));
  const v = dbField ? (data[dbField.g.key] as Record<string, unknown> | undefined)?.[dbField.f.key] : null;
  return v === null || v === undefined ? null : String(v);
}

/** "1D3+DB" with DB +1D4 becomes "1d3+1d4"; null when it is not a dice expression ("½DB", "stun"). */
export function damageExpression(raw: string, damageBonus: string | null): string | null {
  let s = raw.trim().replace(/\s+/g, "");
  s = s.replace(/([+-]?)(DB|BD)\b/gi, () => {
    if (!damageBonus || NO_BONUS.test(damageBonus.trim())) return "";
    const b = damageBonus.trim().replace(/\s+/g, "");
    return b.startsWith("-") ? b : `+${b.replace(/^\+/, "")}`;
  });
  s = s.replace(/^\+/, "").toLowerCase();
  return s && isDiceExpression(s) ? s : null;
}

export function rollOptions(t: SheetTemplate, data: SheetData, state: StateMap, cat: Pick<RollableCatalog, "caratteristiche" | "abilita" | "tabelle"> | null): RollOption[] {
  const out: RollOption[] = [];
  const seen = new Set<string>();
  const push = (o: RollOption) => {
    const k = `${o.kind}:${o.insert.toLowerCase()}`;
    if (!seen.has(k)) (seen.add(k), out.push(o));
  };
  const d100 = t.dice_system === "d100_levels";
  const checkDetail = (v: number) => (d100 ? `prova d100: riesci con ${v} o meno` : `valore ${v}`);

  // Characteristics: those of the catalogue, or the template's characteristics group plus Luck and Sanity.
  const stats = cat?.caratteristiche.length
    ? cat.caratteristiche.map((c) => ({ found: findRollable(t, data, state, c.nome), it: c.nome_it, en: c.nome }))
    : t.groups
        .filter((g) => g.type !== "list")
        .flatMap((g) =>
          g.fields!.filter((f) => (f.type === "int" || f.type === "number") && (CHAR_GROUP.test(`${g.key} ${g.label}`) || ALWAYS_STAT.test(f.key) || ALWAYS_STAT.test(f.label))).map((f) => ({ found: findRollable(t, data, state, f.key), it: f.label, en: f.key.toUpperCase() })),
        );
  for (const s of stats) {
    if (!s.found) continue;
    const name = s.found.label;
    const other = [s.it, s.en].find((x) => x && x.toLowerCase() !== name.toLowerCase());
    push({ kind: "caratteristica", label: other ? `${name} (${other})` : name, insert: name, value: s.found.value, check: d100, base: false, detail: checkDetail(s.found.value) });
  }

  // Lists: skills with points; an item with a damage is an attack, and gets a damage roll too.
  const dbField = t.groups.filter((g) => g.type !== "list").flatMap((g) => g.fields!.map((f) => ({ g, f }))).find(({ f }) => DAMAGE_BONUS.test(f.key) || DAMAGE_BONUS.test(f.label));
  const db = dbField ? (data[dbField.g.key] as Record<string, unknown>)?.[dbField.f.key] : null;
  for (const g of t.groups) {
    if (g.type !== "list") continue;
    const nameKey = g.item_fields!.find((f) => f.key === "name" || f.key === "nome")?.key ?? g.item_fields![0]!.key;
    const dmgKey = g.item_fields!.find((f) => DAMAGE.test(f.key) || DAMAGE.test(f.label))?.key;
    for (const item of data[g.key] as Record<string, unknown>[]) {
      const name = typeof item[nameKey] === "string" ? (item[nameKey] as string) : null;
      if (!name) continue;
      const found = findRollable(t, data, state, name);
      const dmg = dmgKey && typeof item[dmgKey] === "string" ? damageExpression(item[dmgKey] as string, typeof db === "string" ? db : null) : null;
      if (found) {
        const it = cat ? findCatalogSkill(cat, name)?.nome_it : null;
        const label = it && slug(it) !== slug(name) ? `${it} (${name})` : name;
        push({ kind: dmg || ATTACK_SKILL.test(name) ? "attacco" : "abilita", label, insert: name, value: found.value, check: d100, base: false, detail: dmg ? `per colpire: ${checkDetail(found.value)}` : checkDetail(found.value) });
      }
      if (dmg) push({ kind: "danno", label: `Danno: ${name}`, insert: dmg, value: null, check: false, base: false, detail: `tira ${dmg}${String(item[dmgKey!]).toUpperCase() !== dmg.toUpperCase() ? ` (sulla scheda: ${item[dmgKey!]})` : ""}` });
    }
  }

  // Skills without points, at base value (only with an approved catalogue).
  if (cat) {
    for (const s of baseSkills(cat, t, data, state)) {
      const insert = s.nome.replace(/\s*\((altre|qualsiasi)\)/, "");
      push({ kind: ATTACK_SKILL.test(s.nome) ? "attacco" : "abilita", label: s.nome_it && s.nome_it !== s.nome ? `${s.nome_it} (${s.nome})` : s.nome, insert, value: s.value, check: d100, base: true, detail: `valore base, nessun punto: ${checkDetail(s.value)}` });
    }
  }

  // Tables of the rulebook (bouts of madness): "/roll tabella <name>" rolls the result and its duration together.
  for (const x of cat?.tabelle ?? []) {
    const label = x.nome_it || x.nome;
    const dice = `${x.dadi}${x.durata ? ` + durata ${x.durata.dadi}${x.durata.unita ? ` ${x.durata.unita}` : ""}` : ""}`;
    push({ kind: "tabella", label: `${label}: ${dice}`, insert: `tabella ${label}`, value: null, check: false, base: false, detail: x.uso ?? x.nome });
  }

  for (const d of PLAIN_DICE[t.dice_system] ?? PLAIN_DICE.d100_levels!) {
    if (d.includes("@")) continue;
    push({ kind: "dadi", label: d, insert: d, value: null, check: false, base: false, detail: "dadi semplici, senza la scheda" });
  }
  return out;
}

/** The words after a d100 check: difficulty and bonus/penalty dice. */
export const CHECK_MODIFIERS = [
  { insert: "difficile", detail: "serve la metà del valore" },
  { insert: "estrema", detail: "serve un quinto del valore" },
  { insert: "bonus", detail: "un dado delle decine in più, tieni il migliore" },
  { insert: "bonus 2", detail: "due dadi bonus" },
  { insert: "penalità", detail: "un dado delle decine in più, tieni il peggiore" },
  { insert: "penalità 2", detail: "due dadi penalità" },
];

export type RollKind = "skill" | "characteristic" | "combat" | "luck" | "san" | "dice";

const LUCK_NAME = /^(luck|fortuna)$/i;
const SAN_NAME = /^(san|sanity|sanit[àa])$/i;
const COMBAT_NAME = /^(fighting|firearms|combattere|armi da fuoco|lotta|brawl|rissa|dodge|schivare)\b/i;

/**
 * What kind of check a d100 roll is, for Luck and pushing (rulebook pp. 84, 99): Luck and Sanity rolls
 * take neither; combat rolls (anything in a list with a damage, Fighting, Firearms, Dodge) take Luck
 * but cannot be pushed.
 */
export function rollKind(t: SheetTemplate, found: Rollable): RollKind {
  const key = found.ref.split(".").at(-1) ?? "";
  if (LUCK_NAME.test(found.label) || LUCK_NAME.test(key)) return "luck";
  if (SAN_NAME.test(found.label) || SAN_NAME.test(key)) return "san";
  if (COMBAT_NAME.test(found.label) || ATTACK_SKILL.test(found.label)) return "combat";
  const group = t.groups.find((g) => g.key === found.ref.split(".")[0]);
  if (group?.type === "list") return group.item_fields!.some((f) => DAMAGE.test(f.key) || DAMAGE.test(f.label)) ? "combat" : "skill";
  return group ? "characteristic" : "skill";
}

/** The match-state key of the Luck points ("derivati.luck"): a dynamic field named Luck or Fortuna. */
export function luckStateKey(t: SheetTemplate): string | null {
  for (const g of t.groups) {
    if (g.type === "list") continue;
    const f = g.fields!.find((x) => x.dynamic && (LUCK_NAME.test(x.key) || LUCK_NAME.test(x.label)));
    if (f) return `${g.key}.${f.key}`;
  }
  return null;
}
