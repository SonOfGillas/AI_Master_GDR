// Rounds in a firearm (Riccardo, 20/12/2026: "metti anche qualcosa che controlli le munizioni nel
// caricatore delle armi da fuoco"). The server counts every shot; the rules on reloading are the
// rulebook's (p. 113): one round loads two shells into a handgun, rifle or shotgun, one round
// exchanges a clip.

import { MACHINE_GUN, volleySize, type FireMode } from "./attack";
import { normName } from "./memory";

export type Ammo = {
  arma: string;
  colpi: number;
  capienza: number;
  /** A clip or a magazine, changed whole in one round; otherwise two shells a round. */
  caricatore: boolean;
  /** A machine gun belt: changing it takes two rounds (p. 113). */
  nastro?: boolean;
  /** Rounds already spent changing the belt. */
  ricarica?: number;
};

export const ammoKey = (who: string) => `munizioni.${normName(who).replace(/ /g, "_")}`;

/** What a weapon holds when nothing else says so. */
export function defaultAmmo(arma: string, automatic: boolean): Omit<Ammo, "colpi" | "arma"> {
  const a = arma.toLowerCase();
  if (MACHINE_GUN.test(a)) return /\b(lewis)/.test(a) ? { capienza: 97, caricatore: true } : /\bbren\b/.test(a) ? { capienza: 30, caricatore: true } : { capienza: 250, caricatore: false, nastro: true };
  if (/\b(bar\b|browning automatic|m1918)/.test(a)) return { capienza: 20, caricatore: true };
  if (automatic || /\b(mitra|mitragliett|thompson|tommy|smg|submachine)/.test(a)) return { capienza: 20, caricatore: true };
  if (/\b(fucile a pompa|doppietta|shotgun|a canne mozze|calibro 12)/.test(a)) return { capienza: 2, caricatore: false };
  if (/\b(fucil|carabin|rifle|winchester)/.test(a)) return { capienza: 5, caricatore: false };
  if (/\b(automatic|semiautomatic|luger|colt 1911|\.45 automatic|m1911|mauser|browning|9 ?mm)/.test(a)) return { capienza: 8, caricatore: true };
  return { capienza: 6, caricatore: false }; // a revolver
}

/** The rounds a firing mode uses: one, two, three, or a volley (a tenth of the skill, at least 3). */
export function shotsFor(mode: FireMode, skill: number): number {
  return mode === "due_colpi" ? 2 : mode === "tre_colpi" ? 3 : mode === "raffica" ? volleySize(skill) : mode === "raffica_breve" ? 2 : 1;
}

/** The firing modes the rounds left allow: a burst needs at least two. */
export function modesWithAmmo(modes: FireMode[], rounds: number): FireMode[] {
  return modes.filter((m) => (m === "due_colpi" ? rounds >= 2 : m === "tre_colpi" ? rounds >= 3 : m === "raffica" ? rounds >= 3 : m === "raffica_breve" ? rounds >= 2 : rounds >= 1));
}

/** One round of reloading: a new clip fills it, shells go in two at a time. */
export function reloaded(a: Ammo): Ammo {
  if (a.nastro) return (a.ricarica ?? 0) >= 1 ? { ...a, colpi: a.capienza, ricarica: 0 } : { ...a, colpi: 0, ricarica: 1 };
  return { ...a, colpi: a.caricatore ? a.capienza : Math.min(a.capienza, a.colpi + 2) };
}

/** How the reload went, for the card. */
export const reloadText = (before: Ammo, after: Ammo) =>
  before.nastro ? (after.ricarica ? "cambia il nastro: serve ancora un round" : "nastro nuovo") : before.caricatore ? "caricatore nuovo" : "due colpi in un round";

export const ammoText = (a: Ammo) => `${a.colpi}/${a.capienza}`;
