// What a scene is in the story, and what holds as long as it lasts (rulebook p. 32: a stretch of time in which the
// same things go on, as exploring a place, or a battle from start to end). The server decides when one ends and says
// so, naming what stops with it: players must never have to guess whether a move of theirs still works.
//
//   a scene ends  when the party goes to another area of the map, when it has lasted SCENE_HOURS, when the planner says
//                 that the situation is over, and when a battle begins (it is a scene of its own).
//   something short, which in a battle is counted in rounds, holds for SHORT minutes (p. 33).

/** No scene is longer than this: rest, a journey, a day that goes by. */
export const SCENE_HOURS = 6;
export const SHORT = 10;

export interface Stretch { n: number; at: number; area: string; /** The spot in it, at the last turn. */ place?: string; /** Free healing moves already used in it: once each. */ used?: string[] }
export const NO_STRETCH: Stretch = { n: 0, at: 0, area: "" };

/** Something a move has left behind. */
export interface Active {
  id: string; trainer: string; pokemon: string; who: string; move: string;
  /** What holds, in the players' words. */
  text: string;
  /** The scene it belongs to, 0 = none, only its time counts; `ends`: the minute at which it is over anyway. */
  scene: number; ends: number | null;
  /** It holds even if who made it goes back into the Ball: rain, a field, something done to others. */
  stays: boolean;
  /** Added to the rolls of who holds it. `on`: those it is on. */
  boosts?: Record<string, number>; on?: string[];
  /** HP it gives back every turn of the story. */
  regrow?: boolean;
}

export type Why = "posto" | "ore" | "situazione" | "lotta" | "ball" | "esausto" | "tempo" | "deciso";
const BECAUSE: Record<Why, string> = {
  posto: "vi siete spostati altrove", ore: `sono passate più di ${SCENE_HOURS} ore`, situazione: "la situazione è cambiata", lotta: "comincia una lotta",
  ball: "il Pokémon rientra nella Ball", esausto: "il Pokémon è esausto", tempo: "il tempo è passato", deciso: "si è interrotta",
};

/** Why the scene under way is over at the end of a turn; null = it goes on. */
export function sceneOver(s: Stretch, now: { area: string; place?: string; at: number; cut: boolean }): Why | null {
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  // The Master may call the area by another name without anybody having moved: the spot tells.
  const spot = (t = "") => t.split(/[,(]/)[0]!.trim().toLowerCase();
  const still = !!spot(s.place) && spot(s.place) === spot(now.place);
  if (now.area && s.area && !same(now.area, s.area) && !still) return "posto";
  if (now.at - s.at >= SCENE_HOURS * 60) return "ore";
  return now.cut ? "situazione" : null;
}

export interface Ended { why: Why; what: Active }
/** Each thing that stops, for the players: «Grinta Calda di Brumotto». */
export const nameOf = (a: Pick<Active, "move" | "who">) => `${a.move} di ${a.who}`;

/** What is told when something stops: one line for each reason. `scene`: the scene itself is over. */
export function endLines(ended: Ended[], extra: string[] = [], scene: Why | null = null): string[] {
  const by = new Map<Why, string[]>();
  for (const e of ended) by.set(e.why, [...(by.get(e.why) ?? []), nameOf(e.what)]);
  if (scene && extra.length) by.set(scene, [...(by.get(scene) ?? []), ...extra]);
  return [...by].map(([why, names]) => {
    const whole = why === scene;
    return `${whole ? `La scena è finita: ${BECAUSE[why]}. Non ${names.length > 1 ? "valgono" : "vale"} più` : `${names.length > 1 ? "Finiscono" : "Finisce"}, perché ${BECAUSE[why]}`}: ${names.join(", ")}.`;
  });
}

const left = (n: number) => (n > 90 ? `ancora ${Math.round(n / 60)} ore` : `ancora ${Math.max(1, n)} minuti`);
export const untilText = (a: Active, now: number) => (a.ends === null ? "fino a fine scena" : left(a.ends - now));
/** For who writes the story: what holds now. */
export const activeText = (list: Active[], now: number): string => list.map((a) => `- ${nameOf(a)}: ${a.text} (${untilText(a, now)})`).join("\n");

/** Points added to a roll by the moves that hold: never more than three each, as in a battle. `strike`: precision counts too. */
export function boostOf(list: Active[], pokemon: string, traits: readonly string[], strike = false): { by: number; from: string[] } {
  const on = (k: string) => list.filter((a) => a.on?.includes(pokemon) && a.boosts?.[k]);
  const sum = (k: string) => Math.min(3, on(k).reduce((n, a) => n + a.boosts![k]!, 0));
  const best = [...traits].sort((a, b) => sum(b) - sum(a)).slice(0, 1);
  const keys = [...best, ...(strike ? ["precisione"] : [])];
  return { by: keys.reduce((n, k) => n + sum(k), 0), from: [...new Set(keys.flatMap(on).map((a) => a.move))] };
}

/** Without those of a Pokémon that leaves: what it had on itself goes, what it did to the place stays. */
export function leaves(list: Active[], pokemon: string, why: Why): { kept: Active[]; ended: Ended[] } {
  const ended: Ended[] = [];
  const kept = list.flatMap((a) => {
    if (a.on) {
      if (!a.on.includes(pokemon)) return [a];
      const on = a.on.filter((x) => x !== pokemon);
      if (on.length) return [{ ...a, on }];
    } else if (a.pokemon !== pokemon || a.stays) return [a];
    ended.push({ why, what: a });
    return [];
  });
  return { kept, ended };
}
