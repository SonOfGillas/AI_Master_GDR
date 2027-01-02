// Recovering Luck (Call of Cthulhu, rulebook p. 99, optional): now and then each player may make an improvement check
// for their Luck, 1d100 over the present score to gain 1d10. The rulebook says "after each session of play"; a game
// played by post has no sessions, so the server counts the turns (Riccardo, 02/01/2027: every 30, with no pause needed).

import type { Rng } from "../dice/rng";

export const LUCK_EVERY = 30;
export const LUCK_MOST = 99;
/** Kinds of the two messages: for the players, never for the Master (`recentLines`). */
export const LUCK_OFFER = "luck_offer";
export const LUCK_CHECK = "luck_check";

export interface LuckCheck { roll: number; gain: number; from: number; to: number }
export function luckCheck(have: number, rng: Rng): LuckCheck {
  const roll = rng.die(100);
  const to = roll > have ? Math.max(have, Math.min(LUCK_MOST, have + rng.die(10))) : have;
  return { roll, gain: to - have, from: have, to };
}
export const luckText = (who: string, c: LuckCheck) =>
  `${who}, recupero della Fortuna: 1d100 = ${c.roll}, ${c.roll > c.from ? `sopra ${c.from} → +${c.gain} (Fortuna ${c.from} → ${c.to}).` : `non supera ${c.from}: la Fortuna resta ${c.from}.`}`;
