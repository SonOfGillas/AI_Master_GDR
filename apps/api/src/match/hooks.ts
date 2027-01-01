import { z } from "zod";

// When the players lose the thread (Riccardo, 29/12/2026: "se i player non stanno riuscendo ad agganciarsi alla storia
// ... devi ripianificare la sessione per fare in modo che i giocatori siano forzatamente coinvolti nella trama in
// qualche altro modo. Puoi tipo mettere dei flag per quando i giocatori perdono delle interazioni importanti"). In
// both games. The planner says, turn by turn, whether the story moves and what has been missed; the server counts, and
// has the next scenes prepared again; that preparation decides what comes back, how, and what draws them in. Secret.

/** Turns in a row without a step in the story before it is planned again. */
export const STILL_MOST = 4;
/** Turns between two of these preparations: the first one needs the time to happen. */
export const RESCUE_GAP = 4;
/** Turns the event that draws them in may wait. */
const PUSH_WAIT = 2;
const KEEP = 12;

export interface Hook { id: string; what: string; turn: number; state: "perso" | "recupera" | "lascia" | "recuperato"; how: string; /** The admin's own word is not changed by the Master. */ by: "master" | "admin" }
export interface Drift { hooks: Hook[]; /** Turns without a step forward. */ still: number; /** What is about to happen to them, and turns gone by since. */ push: { what: string; age: number; /** The beat of the threads it brings. */ beat?: string } | null; next: number }
export const NO_DRIFT: Drift = { hooks: [], still: 0, push: null, next: 1 };

const text = (n: number) => z.coerce.string().trim().transform((x) => (x.length > n ? `${x.slice(0, n - 1).trimEnd()}…` : x)).catch("").default("");
/** In the turn's plan. Without it the turn counts as a step forward: nothing is prepared again by mistake. */
export const PlotSchema = z.preprocess((v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {}), z.object({ passo: z.enum(["avanti", "fermo"]).catch("avanti").default("avanti"), perso: text(300), ripreso: text(60) }));
export type Plot = z.infer<typeof PlotSchema>;
/** In the preparation. */
export const RescueSchema = z.preprocess((v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {}), z.object({
  agganci: z.preprocess((v) => (Array.isArray(v) ? v : []), z.array(z.unknown())).transform((xs) => xs.flatMap((x) => {
    const r = z.object({ id: text(12), decisione: z.enum(["recupera", "lascia"]), come: text(400) }).safeParse(x);
    return r.success && r.data.id ? [r.data] : [];
  }).slice(0, KEEP)),
  evento: text(500),
  tappa: text(20),
}));
export type Rescue = z.infer<typeof RescueSchema>;

const words = (t: string) => new Set(t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[a-z]{4,}/g) ?? []);
/** Said again in other words. */
const same = (a: string, b: string) => {
  const [x, y] = [words(a), words(b)];
  const n = [...x].filter((w) => y.has(w)).length;
  return n > 0 && n / Math.min(x.size, y.size) >= 0.6;
};
const open = (h: Hook) => h.state === "perso" || h.state === "recupera";

/** After a turn of the story. `lived`: the beats that have happened in it (links.ts): a step forward, whatever the plan says. */
export function afterTurn(d: Drift, plot: Plot, turn: number, lived: string[] = []): Drift {
  let next = d.next;
  const back = (h: Hook) => open(h) && ((!!plot.ripreso && (h.id.toLowerCase() === plot.ripreso.toLowerCase().replace(/[[\]]/g, "") || same(h.what, plot.ripreso))) || lived.some((x) => same(h.what, x)));
  const recovered = d.hooks.some(back);
  let hooks = d.hooks.map((h) => (back(h) ? { ...h, state: "recuperato" as const } : h));
  if (plot.perso && !lived.some((x) => same(plot.perso, x)) && !hooks.some((h) => same(h.what, plot.perso))) hooks = [...hooks, { id: `a${next++}`, what: plot.perso, turn, state: "perso", how: "", by: "master" }];
  const moved = plot.passo === "avanti" || recovered || lived.length > 0;
  // The settled ones are the first to be forgotten.
  while (hooks.length > KEEP) hooks.splice(Math.max(0, hooks.findIndex((h) => !open(h))), 1);
  // An event that has not worked, or never came, makes room for another one.
  return { hooks, still: moved ? 0 : d.still + 1, push: d.push && !moved && d.push.age < PUSH_WAIT + 2 ? { ...d.push, age: d.push.age + 1 } : null, next };
}

/** Whether the next scenes must be thought again now. */
export const adrift = (d: Drift): boolean => !d.push && (d.still >= STILL_MOST || d.hooks.some((h) => h.state === "perso" && h.by === "master"));

/** What the preparation has decided. The admin's own decisions stay. */
export function rescued(d: Drift, r: Rescue): Drift {
  const hooks = d.hooks.map((h) => {
    const said = r.agganci.find((x) => x.id.toLowerCase().replace(/[[\]]/g, "") === h.id);
    if (!said || !open(h)) return h;
    return h.by === "admin" ? { ...h, how: h.how || (h.state === "recupera" ? said.come : "") } : { ...h, state: said.decisione, how: said.come };
  });
  return { ...d, hooks, push: r.evento ? { what: r.evento, age: 0, ...(r.tappa ? { beat: r.tappa } : {}) } : d.push };
}

/** The admin says what becomes of one. */
export function decide(d: Drift, id: string, decision: "recupera" | "lascia", how: string): Drift | null {
  const h = d.hooks.find((x) => x.id === id);
  return h ? { ...d, hooks: d.hooks.map((x) => (x === h ? { ...h, state: decision, how: how.trim().slice(0, 400), by: "admin" } : x)) } : null;
}

const end = (t: string) => t.replace(/[.\s]+$/, "");
/** For the turn's planner. `of`: the thread a missed thing belongs to (links.ts). */
export function hooksForTurn(d: Drift, of: (what: string) => string = () => ""): string[] {
  return [
    ...(d.push ? [`${d.push.age >= PUSH_WAIT ? "SUCCEDE IN QUESTO TURNO, non si rimanda più" : `DA FAR SUCCEDERE ENTRO ${PUSH_WAIT - d.push.age + 1} TURNI, ovunque siano i giocatori e qualunque cosa facciano`}: ${end(d.push.what)}.${d.push.beat ? ` È il modo in cui arriva la tappa [${d.push.beat}] di <copione>: una cosa sola, non due.` : ""}`] : []),
    ...d.hooks.filter((h) => h.state === "recupera").map((h) => `- [${h.id}] perso, da recuperare${((f) => (f ? ` per il filone [${f}]` : ""))(of(h.what))}: ${end(h.what)}.${h.how ? ` Come: ${end(h.how)}.` : ""}`),
    ...d.hooks.filter((h) => h.state === "lascia").slice(-4).map((h) => `- [${h.id}] perso per sempre, non riproporlo: ${end(h.what)}.${h.how ? ` Conseguenza: ${end(h.how)}.` : ""}`),
    ...(d.still >= 2 ? [`La storia è ferma da ${d.still} turni.`] : []),
  ];
}
/** For who prepares the next scenes. */
export function hooksForPrep(d: Drift, of: (what: string) => string = () => ""): string[] {
  const list = d.hooks.filter((h) => h.state !== "recuperato");
  return [
    ...(d.still ? [`Da ${d.still} turni la storia non fa un passo: i giocatori non stanno trovando l'aggancio.`] : []),
    ...list.map((h) => `- [${h.id}]${((f) => (f ? ` (filone ${f})` : ""))(of(h.what))} ${end(h.what)}. ${h.by === "admin" ? `Deciso da chi conduce il tavolo: ${h.state === "recupera" ? "va recuperato" : "è perso"}${h.how ? `, così: ${end(h.how)}` : ""}` : h.state === "perso" ? "Da decidere" : `Deciso: ${h.state}${h.how ? `, ${end(h.how)}` : ""}`}.`),
  ];
}

/** Why the scenes are prepared again. */
export const RESCUE_TASK = "I giocatori stanno perdendo il filo della storia: leggi <agganci_persi>. Ripensa le prossime scene perché ne siano coinvolti per forza, da dove sono adesso, e compila \"aggancio\".";
