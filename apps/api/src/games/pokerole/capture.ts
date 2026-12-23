import type { Mon } from "./battle";
import type { ItemEntry } from "./data";
import type { Rank } from "./settings";

// Catching a wild Pokémon (rulebook pp. 103–104 and the Balls' table): what each Ball is worth, how many
// successes the seal needs, what a weakened Pokémon adds. Pure code.

export interface Seal {
  dice: number;
  /** What changes the dice: the target's weight or Dexterity, the dark, the rounds gone by. */
  by: "weight" | "speed" | "dark" | "timer" | null;
  /** It never fails. */
  sure: boolean;
  /** Who is caught with it starts a little happier. */
  happy: boolean;
}

/** null: not a Ball. The special ones are known by what their text talks about. */
export function seal(i: Pick<ItemEntry, "effect" | "description">): Seal | null {
  const effect = (i.effect ?? "").toLowerCase();
  const d = /^(\d+) dadi/.exec(effect);
  const sure = /^cattura automatica/.test(effect);
  if (!d && !sure && !/^varia/.test(effect)) return null;
  const text = i.description.toLowerCase();
  const by = sure ? null : /\d+ ?kg/.test(text) ? "weight" : /round/.test(text) ? "timer" : /buio|notte/.test(text) ? "dark" : /destrezza/.test(text) ? "speed" : null;
  return { dice: d ? Number(d[1]) : 0, by, sure, happy: /felicit/.test(text) };
}

/** Successes for each rank; the rulebook stops at Ace, two more above it. */
const NEED: Record<Rank, number> = { iniziale: 3, principiante: 4, standard: 6, avanzato: 8, esperto: 9, asso: 10, maestro: 12, campione: 12 };
export const sealNeed = (r: Rank) => NEED[r];

/** Successes given by its state: none once it has fainted. */
export function sealBonus(m: Pick<Mon, "hp" | "max" | "status">): number {
  if (m.hp <= 0) return 0;
  return (m.hp <= 1 ? 2 : m.hp <= Math.floor(m.max / 2) ? 1 : 0) + Object.keys(m.status).length;
}

/** The dice of this Ball, here and now. `dark`: what the place and the hour add to the Ball of the dark. */
export function sealDice(s: Seal, m: Pick<Mon, "weight">, speed: number, round: number, dark: number): number {
  const add = s.by === "weight" ? Math.min(5, Math.floor(m.weight / 25)) : s.by === "dark" ? dark : s.by === "speed" ? Math.min(9, speed) : s.by === "timer" ? -2 * (Math.max(1, round) - 1) : 0;
  return Math.max(1, s.dice + add);
}
