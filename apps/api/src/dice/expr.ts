// Dice expressions (plan 10.4): NdM, dM, d%, kh/kl, integers with + and -, @group.field references,
// optional success counting (Nd10>=7). The server never guesses a modifier: an unknown reference is an error.

import type { Rng } from "./rng";

export class DiceError extends Error {
  constructor(
    message: string,
    public code: "syntax" | "unknown_ref" | "limits",
  ) {
    super(message);
  }
}

export type Term =
  | { kind: "int"; sign: 1 | -1; value: number }
  | { kind: "ref"; sign: 1 | -1; ref: string }
  | {
      kind: "dice";
      sign: 1 | -1;
      count: number;
      sides: number;
      keep?: { mode: "kh" | "kl"; n: number };
      success?: { op: ">=" | ">"; target: number };
    };

export interface ParseOptions {
  /** Nd10>=7 is allowed only when the game's dice_system counts successes. */
  allowSuccessCount?: boolean;
}

const MAX_LEN = 200;
const MAX_TERMS = 20;
const MAX_DICE = 100;
const MAX_SIDES = 1000;

/** Parses an expression into terms. Throws DiceError with an Italian message on bad input. */
export function parseDice(input: string, opts: ParseOptions = {}): Term[] {
  const src = input.trim();
  if (!src) throw new DiceError("Espressione vuota", "syntax");
  if (src.length > MAX_LEN) throw new DiceError("Espressione troppo lunga", "limits");
  const re = /\s*([+-])?\s*(?:(\d*)[dD](\d+|%)(?:(kh|kl|KH|KL)(\d+))?(?:(>=|>)(\d+))?|@([A-Za-z_][\w]*(?:\.[\w]+)*)|(\d+))\s*/y;
  const terms: Term[] = [];
  let pos = 0;
  while (pos < src.length) {
    re.lastIndex = pos;
    const m = re.exec(src);
    if (!m || m[0].length === 0) throw new DiceError(`Non capisco «${src.slice(pos, pos + 12)}»`, "syntax");
    const signChar = m[1];
    if (terms.length > 0 && !signChar) throw new DiceError(`Manca + o - prima di «${m[0].trim()}»`, "syntax");
    const sign: 1 | -1 = signChar === "-" ? -1 : 1;
    if (m[3] !== undefined) {
      const count = m[2] ? Number(m[2]) : 1;
      const sides = m[3] === "%" ? 100 : Number(m[3]);
      if (count < 1 || count > MAX_DICE) throw new DiceError(`Da 1 a ${MAX_DICE} dadi per gruppo`, "limits");
      if (sides < 2 || sides > MAX_SIDES) throw new DiceError(`Dadi da 2 a ${MAX_SIDES} facce`, "limits");
      const term: Term = { kind: "dice", sign, count, sides };
      if (m[4]) {
        const n = Number(m[5]);
        if (n < 1 || n > count) throw new DiceError(`${m[4].toLowerCase()}${n}: si tengono da 1 a ${count} dadi`, "limits");
        term.keep = { mode: m[4].toLowerCase() as "kh" | "kl", n };
      }
      if (m[6]) {
        if (!opts.allowSuccessCount) throw new DiceError("Il conteggio dei successi non è previsto da questo gioco", "syntax");
        term.success = { op: m[6] as ">=" | ">", target: Number(m[7]) };
      }
      terms.push(term);
    } else if (m[8] !== undefined) {
      terms.push({ kind: "ref", sign, ref: m[8].toLowerCase() });
    } else {
      terms.push({ kind: "int", sign, value: Number(m[9]) });
    }
    if (terms.length > MAX_TERMS) throw new DiceError(`Al massimo ${MAX_TERMS} termini`, "limits");
    pos = re.lastIndex;
  }
  return terms;
}

export interface DiceGroup {
  count: number;
  sides: number;
  rolls: number[];
  kept: number[];
}

export interface RollResult {
  expression: string;
  /** "1d20 (12) + 5": every die shown, references replaced by their values. */
  resolved: string;
  total: number;
  dice: DiceGroup[];
}

/** Looks up an @reference; undefined means it does not exist. */
export type RefResolver = (ref: string) => number | undefined;

const noRefs: RefResolver = () => undefined;

export function rollDice(expression: string, rng: Rng, resolve: RefResolver = noRefs, opts: ParseOptions = {}): RollResult {
  const terms = parseDice(expression, opts);
  // References are resolved before any die is rolled: a broken expression consumes no randomness.
  const refValues = new Map<string, number>();
  for (const t of terms) {
    if (t.kind !== "ref") continue;
    const v = resolve(t.ref);
    if (v === undefined || !Number.isFinite(v)) throw new DiceError(`Riferimento inesistente: @${t.ref}`, "unknown_ref");
    refValues.set(t.ref, v);
  }
  let total = 0;
  const dice: DiceGroup[] = [];
  const parts: string[] = [];
  for (const t of terms) {
    let value: number;
    let shown: string;
    if (t.kind === "int") {
      value = t.value;
      shown = String(t.value);
    } else if (t.kind === "ref") {
      value = refValues.get(t.ref)!;
      shown = String(value);
    } else {
      const rolls = Array.from({ length: t.count }, () => rng.die(t.sides));
      let kept = rolls;
      if (t.keep) {
        const sorted = [...rolls].sort((a, b) => (t.keep!.mode === "kh" ? b - a : a - b));
        kept = sorted.slice(0, t.keep.n);
      }
      dice.push({ count: t.count, sides: t.sides, rolls, kept });
      const label = `${t.count}d${t.sides}${t.keep ? `${t.keep.mode}${t.keep.n}` : ""}`;
      if (t.success) {
        const { op, target } = t.success;
        value = kept.filter((r) => (op === ">=" ? r >= target : r > target)).length;
        shown = `${label}${op}${target} (${rolls.join(", ")}: ${value} successi)`;
      } else {
        value = kept.reduce((a, b) => a + b, 0);
        shown = t.keep ? `${label} (${rolls.join(", ")} → ${kept.join(", ")})` : `${label} (${rolls.join(", ")})`;
      }
    }
    total += t.sign * value;
    parts.push(parts.length === 0 ? (t.sign < 0 ? `-${shown}` : shown) : `${t.sign < 0 ? "-" : "+"} ${shown}`);
  }
  return { expression: expression.trim(), resolved: parts.join(" "), total, dice };
}

/** True if the text is a well-formed dice expression (references allowed, not resolved). */
export function isDiceExpression(text: string, opts: ParseOptions = {}): boolean {
  try {
    parseDice(text, opts);
    return true;
  } catch {
    return false;
  }
}
