// The people of the story with a plan of their own, as in Call of Cthulhu (Riccardo, 1/1/2027: "fai delle agende
// complete anche su Pokérole"): steps with an hour, which off stage are done when that hour comes, whether or not the
// trainers follow them. The mechanic is the shared one (match/npcs.ts): here only the hours of this world and its words.
import { addMinutes } from "../../match/clock";
import { nextNpcPlans, renderNpcPlans, samePerson, type Acts, type NpcPlan } from "../../match/npcs";
import type { Weave } from "../../match/threads";
import type { Plan } from "./plan";
import { sayTime } from "./time";

/** By key, as the shared mechanic reads them: `piani_png.<name>`. */
export type Agendas = Record<string, NpcPlan>;

// The clock here counts minutes from the first midnight; the shared one compares dates. Day 1 is an invented one.
const DAY_ONE = Date.UTC(2000, 0, 1);
export const stamp = (minutes: number) => new Date(DAY_ONE + Math.round(minutes) * 60_000).toISOString().slice(0, 16);
export const minutesOf = (time: string) => (Date.parse(`${time}:00Z`) - DAY_ONE) / 60_000;
export const sayStamp = (time: string) => sayTime((Date.parse(`${time}:00Z`) - DAY_ONE) / 60_000);

/** "Giorno 2, ore 14:00"; an hour alone is the next time it strikes. Unreadable: "". */
export function readDeadline(said: unknown, now: string): string {
  const m = /(?:(\d{1,3})\D+)?\b([01]?\d|2[0-4]):([0-5]\d)/.exec(typeof said === "string" ? said : "");
  if (!m) return "";
  const at = Number(m[2]) * 60 + Number(m[3]);
  if (m[1]) return stamp((Math.max(1, Number(m[1])) - 1) * 1_440 + at);
  const today = addMinutes(`${now.slice(0, 10)}T00:00`, at);
  return today > now ? today : addMinutes(today, 1_440);
}
/** The model's answer with the hours of its steps as the shared mechanic wants them. */
export function withDeadlines(raw: unknown, now: string): unknown {
  const all = (raw as { agende?: unknown } | null)?.agende;
  if (!Array.isArray(all)) return raw;
  return { ...(raw as object), agende: all.map((a) => (a && Array.isArray(a.piano) ? { ...a, piano: a.piano.map((x: unknown) => (x && typeof x === "object" ? { ...x, entro: readDeadline((x as { entro?: unknown }).entro, now) } : x)) } : a)) };
}

const trainers = (text: string) => text.replace(/\bai PG\b/g, "agli allenatori").replace(/\bi PG\b/g, "gli allenatori");
/** The <piani_png> block. */
export const agendasText = (all: Agendas, turn: number, o: { present?: string[]; named?: string[]; weave?: Weave } = {}) => trainers(renderNpcPlans(all, [], turn, { ...o, say: sayStamp }));

/** What the plan of a turn has them do, in the words of the shared mechanic: before the players, or away. */
export function actsOf(said: Plan["agende"], present: string[]): Acts {
  const here = (x: Plan["agende"][number]) => !x.bloccato && present.some((n) => samePerson(n, x.chi));
  return {
    iniziative: said.filter(here).map((x) => ({ chi: x.chi, vuole: "", fa: x.fa, ruolo: "per_se" as const, prova: undefined, cosa_cambia: "", se_fallisce: "", prossimo_passo: "", passo_compiuto: x.passo_compiuto })),
    fuori_scena: said.filter((x) => !here(x)), png: [],
  };
}
/** The agendas after a turn. `now`: the hour everybody has reached. */
export function afterPlay(all: Agendas, said: Plan["agende"], turn: number, o: { now: number; present: string[]; called: (said: string) => string; weave: Weave; stage: { nome: string; thread?: string }[] }): Agendas {
  return changed(all, nextNpcPlans(all, actsOf(said, o.present), {}, [], turn, { ...o, now: stamp(o.now) }));
}
/** null = forgotten. */
export const changed = (all: Agendas, next: Record<string, NpcPlan | null>): Agendas =>
  Object.fromEntries(Object.entries({ ...all, ...next }).filter((x): x is [string, NpcPlan] => x[1] !== null));
