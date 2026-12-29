// A divided party (Riccardo, 29/12/2026): each group has its own place, hour and answers, and the word goes from one to
// the other (match/alternate.ts). The story keeps one scene under way; those of the other groups wait here.
import type { Active, Stretch } from "./scenes";
import type { Purpose } from "../../match/stakes";
import { placeWords, samePlace } from "../../match/planner";

export interface Scene { luogo: string; momento: string; meteo: string; presenti: string[]; ambiente: string | null; centro: boolean; negozio: boolean; hours: number }
/** What belongs to where a group is. */
export interface Stage { scene: Scene; clock: number; stretch: Stretch; purposes: Purpose[]; active: Active[]; /** The area on the map. */ here: number | null }
/** `last`: when it was last answered. `row`: how many answers in a row. */
export interface Word { last: number; row: number }
export interface Side extends Stage, Word { who: string[] }

export const sameSpot = (a: string, b: string) => placeWords(a).size > 0 && samePlace(placeWords(a), placeWords(b));

/** With the trainers in several places the plan may write them all together: the scene is in one of them. */
export function onePlace(luogo: string, places: string[]): string {
  const apart = places.some((p) => !sameSpot(p, places[0]!));
  return !luogo || !apart ? luogo : (places.find((p) => p === luogo) ?? places.find((p) => sameSpot(p, luogo)) ?? places[0]!);
}

/** A place somebody has just reached: who is there is decided by their next turn. */
export const newScene = (from: Scene, luogo: string): Scene => ({
  ...from, luogo, presenti: [], centro: /centro pok/i.test(luogo), negozio: /negozio|emporio|bottega|market\b/i.test(luogo),
});

/** Two groups that meet: the later hour holds, and what each had with it. */
export function join<S extends Stage>(a: S, b: Stage): S {
  const late = b.clock > a.clock ? b : a;
  return {
    ...a, clock: late.clock, stretch: late.stretch,
    scene: { ...a.scene, momento: late.scene.momento, hours: late.scene.hours, presenti: [...new Set([...a.scene.presenti, ...b.scene.presenti])], centro: a.scene.centro || b.scene.centro, negozio: a.scene.negozio || b.scene.negozio },
    purposes: [...a.purposes, ...b.purposes.filter((p) => !a.purposes.some((x) => x.name === p.name))],
    active: [...a.active, ...b.active.filter((m) => !a.active.some((x) => x.id === m.id && x.who === m.who))],
  };
}
