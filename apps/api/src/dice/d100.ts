// Call of Cthulhu style checks (16.5, dice_system "d100_levels"): 1d100 under the value, levels of
// success, bonus and penalty dice on the tens. The planner picks the difficulty; the server compares.

import { DiceError, parseDice } from "./expr";
import type { Rng } from "./rng";

export type Level = "critical" | "extreme" | "hard" | "regular" | "failure" | "fumble";
export type Difficulty = "regular" | "hard" | "extreme";

const RANK: Record<Level, number> = { fumble: 0, failure: 1, regular: 2, hard: 3, extreme: 4, critical: 5 };
/** The order of the success levels, for opposed rolls. */
export const RANK_OF = RANK;
const NEEDED: Record<Difficulty, number> = { regular: 2, hard: 3, extreme: 4 };

export const LEVEL_IT: Record<Level, string> = {
  critical: "successo critico",
  extreme: "successo estremo",
  hard: "successo difficile",
  regular: "successo normale",
  failure: "fallimento",
  fumble: "fallimento disastroso",
};
export const DIFFICULTY_IT: Record<Difficulty, string> = { regular: "normale", hard: "difficile", extreme: "estrema" };

export interface D100Result {
  target: number;
  difficulty: Difficulty;
  /** Net bonus (>0) or penalty (<0) dice, at most 2 either way. */
  net: number;
  tens: number[];
  units: number;
  roll: number;
  level: Level;
  success: boolean;
  /** "1d100 (decine 2, 5; unità 3 → 23)". */
  resolved: string;
}

/** Level reached by `roll` against `target`, regardless of difficulty. */
export function levelOf(roll: number, target: number): Level {
  if (roll === 1) return "critical";
  if (roll <= Math.floor(target / 5)) return "extreme";
  if (roll <= Math.floor(target / 2)) return "hard";
  if (roll <= target) return "regular";
  if (target < 50 ? roll >= 96 : roll === 100) return "fumble";
  return "failure";
}

export function d100Check(
  rng: Rng,
  target: number,
  opts: { difficulty?: Difficulty; bonus?: number; penalty?: number } = {},
): D100Result {
  if (!Number.isInteger(target) || target < 0 || target > 200) throw new DiceError(`Valore non valido: ${target}`, "limits");
  const difficulty = opts.difficulty ?? "regular";
  // Bonus and penalty dice cancel one for one (rulebook p. 91).
  const net = Math.max(-2, Math.min(2, (opts.bonus ?? 0) - (opts.penalty ?? 0)));
  const units = rng.die(10) - 1;
  const tens = Array.from({ length: 1 + Math.abs(net) }, () => rng.die(10) - 1);
  const values = tens.map((t) => t * 10 + units || 100);
  const roll = net > 0 ? Math.min(...values) : net < 0 ? Math.max(...values) : values[0]!;
  const level = levelOf(roll, target);
  const success = level !== "fumble" && (level === "critical" || RANK[level] >= NEEDED[difficulty]);
  const tensText = tens.map((t) => String(t * 10).padStart(2, "0")).join(", ");
  const resolved = `1d100 (decine ${tensText}; unità ${units} → ${roll})`;
  return { target, difficulty, net, tens, units, roll, level, success, resolved };
}

/** Opposed checks compare levels; on a tie the higher value wins (rulebook p. 92). 0 = still tied. */
export function compareOpposed(a: D100Result, b: D100Result): -1 | 0 | 1 {
  const d = RANK[a.level] - RANK[b.level];
  if (d !== 0) return d > 0 ? 1 : -1;
  if (a.target !== b.target) return a.target > b.target ? 1 : -1;
  return 0;
}

/**
 * Reactions to an attack (rulebook pp. 103–106, 108). Melee: Dodge (a tie goes to the defender) or
 * Fight Back (a tie goes to the attacker; a better level means the defender lands the blow). Firearms:
 * no opposed roll; Dive for Cover is a Dodge roll that, if it succeeds, gives the shooter a penalty die.
 * The defender rolls first, then the attacker. Both failing means nobody is hurt.
 */
export type Reaction = "dodge" | "fight_back" | "cover" | "none";
export interface ReactionResult {
  defender: D100Result | null;
  attacker: D100Result;
  /** attacker: the attack lands; defender: the defender avoids it (or, fighting back, lands their own); none: nobody. */
  winner: "attacker" | "defender" | "none";
  defenderHits: boolean;
}
export function resolveReaction(
  rng: Rng, choice: Reaction, defenderValue: number | null, attackValue: number,
  o: { bonus?: number; penalty?: number; difficulty?: Difficulty } = {},
): ReactionResult {
  const defender = choice === "none" ? null : d100Check(rng, defenderValue!);
  const attacker = d100Check(rng, attackValue, { difficulty: o.difficulty, bonus: o.bonus ?? 0, penalty: (o.penalty ?? 0) + (choice === "cover" && defender!.success ? 1 : 0) });
  const a = attacker.success ? RANK[attacker.level] : 0;
  const d = defender?.success ? RANK[defender.level] : 0;
  if (choice === "dodge") return { defender, attacker, winner: !a && !d ? "none" : a > d ? "attacker" : "defender", defenderHits: false };
  if (choice === "fight_back") {
    if (d > a) return { defender, attacker, winner: "defender", defenderHits: true };
    return { defender, attacker, winner: a ? "attacker" : "none", defenderHits: false };
  }
  // cover and none: the shot lands if the (possibly penalised) attack succeeds.
  return { defender, attacker, winner: attacker.success ? "attacker" : choice === "cover" ? "defender" : "none", defenderHits: false };
}

/** SAN loss "1/1D6": what is lost on a success and on a failure. Both halves must be valid expressions. */
export function parseSanLoss(text: string): { success: string; failure: string } {
  const m = /^\s*([^/]+)\/([^/]+)\s*$/.exec(text);
  if (!m) throw new DiceError(`Perdita di SAN non valida: «${text}» (forma a/b, per esempio 1/1D6)`, "syntax");
  const success = m[1]!.trim();
  const failure = m[2]!.trim();
  parseDice(success);
  parseDice(failure);
  return { success, failure };
}

/** Whether `level` passes a check of `difficulty`. */
export function passes(level: Level, difficulty: Difficulty): boolean {
  return level !== "fumble" && (level === "critical" || RANK[level] >= NEEDED[difficulty]);
}

export const THRESHOLD: Record<Difficulty, (target: number) => number> = {
  regular: (t) => t,
  hard: (t) => Math.floor(t / 2),
  extreme: (t) => Math.floor(t / 5),
};

/**
 * Spending Luck (rulebook p. 99): 1 point lowers the roll by 1. Every level from the check's difficulty up
 * to extreme that the roll has not reached, with its cost. Criticals and fumbles cannot be bought off, and
 * a critical cannot be bought.
 */
export function luckOptions(roll: number, target: number, difficulty: Difficulty, level: Level): { level: Difficulty; cost: number }[] {
  if (level === "fumble" || level === "critical") return [];
  const out: { level: Difficulty; cost: number }[] = [];
  for (const l of ["regular", "hard", "extreme"] as Difficulty[]) {
    if (RANK[l] < NEEDED[difficulty] || RANK[l] <= RANK[level]) continue;
    const threshold = THRESHOLD[l](target);
    if (threshold < 1 || roll <= threshold) continue;
    out.push({ level: l, cost: roll - threshold });
  }
  return out;
}
