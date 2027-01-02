// Learning from experience (Call of Cthulhu, rulebook p. 94; Riccardo, 02/01/2027: "esclusivamente a conclusione dello
// scenario"). A skill used with success gets a tick; when the scenario is over the player rolls 1d100 for each: over the
// present value, or over 95, it gains 1d10 points for good. The ticks are read from the rolls of the match, never
// written: an undone turn, or a roll turned by Luck later on, needs no repairing.

import type { Rng } from "../dice/rng";
import { baseValue, skillOnSheet, type RollableCatalog } from "../sheets/rollables";
import { findRollable, itemValueField, nameKey, slug, type SheetData, type SheetTemplate, type StateMap } from "../sheets/template";

/** Kinds of the two messages: for the players, never for the Master (`recentLines`). */
export const GROWTH_OFFER = "growth_offer";
export const GROWTH_ROLL = "growth_roll";

/** A skill brought to 90 or more in this phase gives back 2d6 Sanity (p. 94). */
export const MASTERY = 90;

/** Neither ever gets a tick (pp. 61, 94). */
const NEVER = /credit rating|valore di credito|cthulhu mythos|miti di cthulhu/i;

/** "Science (any)" at its base value: nobody knows which science it was. */
const ANY_OF = /\((speciali[sz]ations?|any|qualsiasi|altre)\)/i;

/** A roll of a player, as it counts for a tick. */
export interface Use {
  ref: string; label: string;
  /** Bonus dice less penalty dice: with one in hand, nothing is learnt. */
  net: number;
  level: string | null;
  /** In an opposed roll only the winner learns. */
  lost?: boolean;
}
export const learns = (u: Use) => u.net <= 0 && !u.lost && !NEVER.test(u.label) && !!u.level && u.level !== "failure" && u.level !== "fumble";

export interface Row { group: string; name: string }
export interface Tick { name: string; value: number; /** Where it is on the sheet; none: never had points, it goes there when it grows. */ rows: Row[] }

const DAMAGE = /^(damage|danno|dmg)/i;
const BRAWL = new Set(["brawl", "rissa", "fighting_brawl", "combattere_rissa"]);
const NOT_A_HAND = /^(dodge|schivare)$|firearm|armi da fuoco|^\.\d|pistol|revolver|rifle|shotgun|gun\b|carbine|fucil|moschett|mitra|gauge|calib|automatic|throw|lanci|bow\b|\barco\b/i;

/** Every line of the sheet that is the same skill: "Brawl" among the weapons, and the knife that uses its value. */
function rowsOf(t: SheetTemplate, data: SheetData, name: string, value: number): Row[] {
  const all = t.groups.flatMap((g) => {
    const vf = g.type === "list" ? itemValueField(g) : undefined;
    if (!vf) return [];
    const arms = g.item_fields!.some((f) => DAMAGE.test(f.key) || DAMAGE.test(f.label));
    return ((data[g.key] as Record<string, unknown>[] | undefined) ?? []).flatMap((i) => {
      const n = i[nameKey(g)];
      return typeof n === "string" && typeof i[vf.key] === "number" ? [{ group: g.key, name: n, value: i[vf.key] as number, arms }] : [];
    });
  });
  const brawl = all.find((r) => BRAWL.has(slug(r.name)));
  const hand = (r: { name: string; value: number; arms: boolean }) => BRAWL.has(slug(r.name)) || (r.arms && !!brawl && r.value === brawl.value && !NOT_A_HAND.test(r.name) && !/^(fighting|combattere)\b/i.test(r.name));
  const me = all.find((r) => slug(r.name) === slug(name));
  const same = brawl && me && me.value === value && hand(me) ? [brawl, ...all.filter((r) => r !== brawl && hand(r))] : all.filter((r) => slug(r.name) === slug(name));
  return same.map(({ group, name: n }) => ({ group, name: n }));
}

/** One tick for each skill, however many times it was used. */
export function ticksOf(uses: Use[], t: SheetTemplate, data: SheetData, state: StateMap, cat: Pick<RollableCatalog, "abilita"> | null): Tick[] {
  const out = new Map<string, Tick>();
  for (const u of uses) {
    if (!learns(u)) continue;
    const [group, key] = u.ref.split(".") as [string, string | undefined];
    if (!key) continue;
    const skill = group === "base" ? cat?.abilita.find((s) => slug(s.nome) === key && !ANY_OF.test(s.nome)) : undefined;
    // Rolled at its base value: since then it may have got points.
    const found = group === "base" ? (skill ? skillOnSheet(t, data, state, skill) : undefined) : t.groups.find((g) => g.key === group)?.type === "list" ? findRollable(t, data, state, key) : undefined;
    if (found) {
      const rows = rowsOf(t, data, found.label, found.value);
      if (rows.length) out.set(`${rows[0]!.group}.${slug(rows[0]!.name)}`, { name: rows[0]!.name, value: found.value, rows });
    } else if (skill) {
      const value = baseValue(skill, (n) => findRollable(t, data, state, n)?.value);
      if (value !== undefined) out.set(`base.${key}`, { name: skill.nome, value, rows: [] });
    }
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** The list a skill without points goes into: the one of the skills, not of the weapons. */
export const skillList = (t: SheetTemplate) => t.groups.find((g) => g.type === "list" && itemValueField(g) && !g.item_fields!.some((f) => DAMAGE.test(f.key) || DAMAGE.test(f.label)));
/** How far a skill may go: what the sheet allows. */
function mostOf(t: SheetTemplate, group: string | undefined): number {
  const g = t.groups.find((x) => x.key === group);
  const max = g && itemValueField(g)?.max;
  return typeof max === "number" ? max : 999;
}

export interface Grown { name: string; roll: number; from: number; to: number; rows: Row[] }
export function grow(ticks: Tick[], t: SheetTemplate, rng: Rng): Grown[] {
  return ticks.map((k) => {
    const roll = rng.die(100);
    const learnt = roll > k.value || roll > 95;
    const to = learnt ? Math.max(k.value, Math.min(mostOf(t, k.rows[0]?.group ?? skillList(t)?.key), k.value + rng.die(10))) : k.value;
    return { name: k.name, roll, from: k.value, to, rows: k.rows };
  });
}

/** The sheet with the new values: every line of a skill moves together. */
export function withGrowth(t: SheetTemplate, data: SheetData, grown: Pick<Grown, "name" | "to" | "rows">[]): SheetData {
  const next = structuredClone(data) as Record<string, unknown>;
  for (const g of grown) {
    const rows = g.rows.length ? g.rows : [{ group: skillList(t)?.key ?? "", name: g.name }];
    for (const r of rows) {
      const group = t.groups.find((x) => x.key === r.group);
      const vf = group && itemValueField(group);
      if (!group || !vf) continue;
      const list = (next[group.key] ??= []) as Record<string, unknown>[];
      const at = list.find((i) => slug(String(i[nameKey(group)] ?? "")) === slug(r.name));
      if (at) at[vf.key] = g.to;
      else list.push({ [nameKey(group)]: r.name, [vf.key]: g.to });
    }
  }
  return next as SheetData;
}

export function growthText(who: string, grown: Grown[], sanity: number): string {
  const up = grown.filter((g) => g.to > g.from), same = grown.filter((g) => g.to === g.from);
  return `${who}, crescita delle abilità: ${[
    ...up.map((g) => `${g.name} ${g.from} → ${g.to} (1d100: ${g.roll})`),
    ...(same.length ? [`${same.map((g) => `${g.name} resta ${g.from} (${g.roll})`).join(", ")}`] : []),
  ].join("; ")}.${sanity ? ` Padronanza di un'abilità: +${sanity} Sanità.` : ""}`;
}
