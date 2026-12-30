import type { ItemEntry, MoveEntry, SpeciesEntry } from "./data";
import { atLeast } from "./opponent";
import {
  fillPoints, knownMoves, label, moveLimit, pointProblems, pokemonRoom, pokemonStats, RANK_POINTS, rankIndex, trainerBudget, trainerProblems, trainerStats,
  type Pokemon, type Points, type Spread, type Trainer,
} from "./rules";
import { RANKS, type PokeroleSettings, type Rank } from "./settings";

// How a Pokémon grows (rulebook pp. 109–116; docs/PIANO_POKEROLE.md, 3.6): what its training points buy, and what
// each thing asks for. Pure code: it receives the Pokémon and the species, and returns the Pokémon as it becomes.

const bad = (text: string) => new Error(`bad_request: ${text}`);
const pts = (n: number) => (n === 1 ? "1 Punto Allenamento" : `${n} Punti Allenamento`);

/** To reach a rank, from the one before. */
export const RANK_COST: Record<Rank, number> = { iniziale: 0, principiante: 5, standard: 15, avanzato: 25, esperto: 30, asso: 35, maestro: 40, campione: 50 };
/** To give all its points out again, at its rank. */
export const RETRAIN_COST: Record<Rank, number> = { iniziale: 1, principiante: 10, standard: 20, avanzato: 25, esperto: 30, asso: 35, maestro: 40, campione: 45 };
export const EVOLUTION_COST = { rapido: 10, medio: 30, lento: 50 } as const;
/** The further along it is, the harder to teach: base, middle, last stage. */
const STAGE = { base: 0, intermedio: 1, finale: 2, mega: 2, sconosciuto: 2 } as const;
const OWN_RANK = [2, 4, 6] as const;
const LOWER_RANK = [1, 2, 3] as const;
const FROM_THE_PAST = [5, 5, 10] as const;
const PER_RANK_BEYOND = [5, 15, 20] as const;
/** Happiness and loyalty together, to go past its limits. */
export const TRUST = 7;

export const nextRank = (r: Rank): Rank | null => RANKS[rankIndex(r) + 1] ?? null;

/** 0 = does as it is told, 1 = when it feels like it, 2 = never: how far its rank is above the trainer's. */
export const gapOf = (trainer: Rank, mon: Rank) => Math.min(2, Math.max(0, rankIndex(mon) - rankIndex(trainer))) as 0 | 1 | 2;

/** Its HP and will when its values change: what it was missing it still misses. */
function carry(p: Pokemon, before: SpeciesEntry, next: Pokemon, after: SpeciesEntry, settings: PokeroleSettings): Pokemon {
  const [a, z] = [pokemonStats(p, before, settings), pokemonStats(next, after, settings)];
  return { ...next, hp: p.hp <= 0 ? p.hp : Math.min(z.hp, Math.max(1, p.hp + z.hp - a.hp)), will: Math.min(z.will, Math.max(0, p.will + z.will - a.will)) };
}

// ---------- up a rank ----------

export interface Step { to: Rank; cost: number; why: string | null }

export function rankStep(p: Pokemon, trainer: Rank): Step | null {
  const to = nextRank(p.rank);
  if (!to) return null;
  const cost = RANK_COST[to];
  const why = rankIndex(to) > rankIndex(trainer) ? "prima deve salire di rango il suo allenatore" : p.training < cost ? `servono ${pts(cost)}, ne ha ${p.training}` : null;
  return { to, cost, why };
}

/** The moves it still knows at this rank: the one learned past its limits is no longer special once it gets there. */
const settled = (p: Pokemon, s: SpeciesEntry): Pokemon => (p.beyond && knownMoves(s, p.rank).includes(p.beyond) ? { ...p, beyond: null } : p);

/** How many moves of its list come for free with a new rank. */
export function freeMoves(p: Pick<Pokemon, "moves">, s: SpeciesEntry, attributes: Points, rank: Rank): { room: number; from: string[] } {
  const from = knownMoves(s, rank).filter((id) => !p.moves.includes(id));
  return { room: Math.min(Math.max(0, moveLimit(s, attributes) - p.moves.length), from.length), from };
}

export function raise(p: Pokemon, s: SpeciesEntry, trainer: Rank, spread: Spread, learn: string[], settings: PokeroleSettings): Pokemon {
  const step = rankStep(p, trainer);
  if (!step) throw bad("è già al rango più alto");
  if (step.why) throw bad(step.why);
  const problems = pointProblems(spread, s, step.to);
  // A new rank adds: what was already there is only moved by training it again.
  for (const k of ["attributes", "social", "skills"] as const) for (const [name, n] of Object.entries(p[k])) if (n > (spread[k][name] ?? 0)) problems.push(`${label(name)} non può scendere: per cambiare i punti già dati serve un riallenamento`);
  const free = freeMoves(p, s, spread.attributes, step.to);
  const unknown = learn.filter((id) => !free.from.includes(id));
  if (new Set(learn).size !== learn.length || unknown.length) problems.push("Mosse: scegli tra quelle della sua lista che non conosce ancora");
  else if (learn.length !== free.room) problems.push(`Mosse: ${free.room === 1 ? "può impararne 1 gratis" : `può impararne ${free.room} gratis`}, ne hai scelte ${learn.length}`);
  if (problems.length) throw bad(problems.join("; "));
  const next = settled({ ...p, ...spread, rank: step.to, moves: [...p.moves, ...learn], training: p.training - step.cost }, s);
  return carry(p, s, next, s, settings);
}

// ---------- moves ----------

export type Source = "lista" | "passato" | "limiti" | "macchina";
export interface Lesson { id: string; source: Source; rank: Rank | null; cost: number; why: string | null; /** The machine it comes from. */ item?: string }

/** Everything it could learn now, and at what price: its list, what only its earlier forms knew, one move past its rank. */
export function lessons(p: Pokemon, s: SpeciesEntry, past: SpeciesEntry[]): Lesson[] {
  const at = STAGE[s.stage];
  const mine = rankIndex(p.rank);
  const lowest = (list: SpeciesEntry["moves"]) => {
    const out = new Map<string, Rank>();
    for (const [id, r] of list) if (!out.has(id) || rankIndex(r) < rankIndex(out.get(id)!)) out.set(id, r);
    return out;
  };
  const own = lowest(s.moves);
  const out = new Map<string, Lesson>();
  // The cheapest way counts, among those that can be taken; then the cheapest of all.
  const offer = (l: Omit<Lesson, "why">, why: string | null) => {
    if (p.moves.includes(l.id)) return;
    const full = { ...l, why: why ?? (p.training < l.cost ? `servono ${pts(l.cost)}, ne ha ${p.training}` : null) };
    const old = out.get(l.id);
    if (!old || (!!old.why && !full.why) || (!!old.why === !!full.why && full.cost < old.cost)) out.set(l.id, full);
  };
  const trust = p.happiness + p.loyalty;
  for (const [id, r] of own) {
    const gap = rankIndex(r) - mine;
    if (gap <= 0) offer({ id, source: "lista", rank: r, cost: (gap === 0 ? OWN_RANK : LOWER_RANK)[at] }, null);
    else offer({ id, source: "limiti", rank: r, cost: PER_RANK_BEYOND[at] * gap }, trust >= TRUST ? null : `Felicità e Lealtà insieme devono arrivare a ${TRUST}: ora sono ${trust}`);
  }
  for (const [id, r] of lowest(past.flatMap((x) => x.moves))) if (!own.has(id) && rankIndex(r) <= mine) offer({ id, source: "passato", rank: r, cost: FROM_THE_PAST[at] }, null);
  return [...out.values()];
}

/** With a machine or a disc, the same for everyone. */
export const MACHINE_COST = 5;
export interface Machine { power: "supporto" | "base" | "potente"; /** A disc is good for one lesson only. */ once: boolean }
/** "MT - …" with "1 - 3": what it teaches is told by the power it allows. */
export function machineOf(i: Pick<ItemEntry, "name" | "effect">): Machine | null {
  const kind = /^([MD])T\b/.exec(i.name)?.[1];
  const from = /^\d+/.exec(i.effect ?? "-");
  return kind ? { power: !from ? "supporto" : Number(from[0]) >= 4 ? "potente" : "base", once: kind === "D" } : null;
}
/** Nothing above its rank, where its species says at which rank a move is learned (p. 114). */
export const machineLessons = (p: Pokemon, s: Pick<SpeciesEntry, "moves">, item: string, moves: string[]): Lesson[] =>
  moves.filter((id) => !p.moves.includes(id)).map((id) => {
    const ranks = s.moves.filter(([x]) => x === id).map(([, r]) => rankIndex(r));
    const high = ranks.length > 0 && Math.min(...ranks) > rankIndex(p.rank);
    return { id, source: "macchina", rank: null, cost: MACHINE_COST, item, why: high ? `la sua specie la impara dal rango ${label(RANKS[Math.min(...ranks)]!)}` : p.training < MACHINE_COST ? `servono ${pts(MACHINE_COST)}, ne ha ${p.training}` : null };
  });

// The Pension (p. 117): the rulebook gives the points, not the price. Ours, a day.
export const PENSION = { price: 300, points: 6, away: 5, glad: 3 } as const;
const DAY = 1_440;
/** What a stay has come to: whole days, those one can pay for, and what they leave. */
export function pensionOf(p: Pokemon, now: number, money: number) {
  const days = Math.max(0, Math.floor((now - (p.pension?.since ?? now)) / DAY));
  const paid = Math.min(days, Math.floor(money / PENSION.price));
  const alone = Math.max(0, Math.floor((now - (p.pension?.seen ?? now)) / DAY));
  return { days, paid, cost: paid * PENSION.price, points: paid * PENSION.points, happiness: Math.min(5 - p.happiness, paid ? 1 + Math.floor(paid / PENSION.glad) : 0), loyalty: Math.min(p.loyalty, Math.floor(alone / PENSION.away)) };
}

export function learn(p: Pokemon, s: SpeciesEntry, lesson: Lesson, forget: string | null): Pokemon {
  if (lesson.why) throw bad(lesson.why);
  if (forget !== null && !p.moves.includes(forget)) throw bad("non conosce la mossa da dimenticare");
  // One move at a time goes past the limits: the one before is lost.
  const gone = new Set([forget, lesson.source === "limiti" ? p.beyond : null].filter((x) => x));
  const kept = p.moves.filter((id) => !gone.has(id));
  const limit = moveLimit(s, p.attributes);
  if (kept.length >= limit) throw bad(`conosce già ${p.moves.length} mosse su ${limit}: scegli quale dimenticare`);
  const beyond = lesson.source === "limiti" ? lesson.id : p.beyond && gone.has(p.beyond) ? null : (p.beyond ?? null);
  return { ...p, moves: [...kept, lesson.id], beyond, training: p.training - lesson.cost };
}

export function forget(p: Pokemon, id: string): Pokemon {
  if (!p.moves.includes(id)) throw bad("non conosce questa mossa");
  if (p.moves.length < 2) throw bad("almeno una mossa deve restargli");
  return { ...p, moves: p.moves.filter((x) => x !== id), beyond: p.beyond === id ? null : (p.beyond ?? null) };
}

// ---------- training again ----------

export function retrain(p: Pokemon, s: SpeciesEntry, spread: Spread, drop: string[], settings: PokeroleSettings): Pokemon {
  const cost = p.free_retrain ? 0 : RETRAIN_COST[p.rank];
  if (p.training < cost) throw bad(`servono ${pts(cost)}, ne ha ${p.training}`);
  const problems = pointProblems(spread, s, p.rank);
  const kept = p.moves.filter((id) => !drop.includes(id));
  const over = kept.length - moveLimit(s, spread.attributes);
  if (over > 0) problems.push(`Mosse: con questa Percezione deve dimenticarne ${over}`);
  if (!kept.length) problems.push("Mosse: almeno una deve restargli");
  if (problems.length) throw bad(problems.join("; "));
  const next = { ...p, ...spread, moves: kept, beyond: p.beyond && kept.includes(p.beyond) ? p.beyond : null, free_retrain: false, training: p.training - cost };
  return carry(p, s, next, s, settings);
}

// ---------- evolution ----------

export type Light = "giorno" | "tramonto" | "notte";
type Need =
  | { kind: "points"; n: number } | { kind: "bond"; key: "happiness" | "loyalty"; n: number } | { kind: "social"; key: string; n: number }
  | { kind: "move"; name: string } | { kind: "peak"; key: string | null } | { kind: "light"; at: Light } | { kind: "choice"; text: string } | { kind: "trade"; held: boolean } | { kind: "never" }
  /** An item, the form it comes from, or something that has to happen in the story: only the data can tell. */
  | { kind: "word"; word: string };

const ATTRIBUTE = { for: "forza", des: "destrezza", vit: "vitalita", spe: "speciale", per: "percezione" } as Record<string, string>;
/** The book says only that there is more than one way: each form has its own. */
const VARIES = /^((metodi|mele) differenti|oggetto|attributo al massimo)$/i;

function readOne(text: string): Need[] {
  const t = text.trim().replace(/\.$/, "");
  let m: RegExpExecArray | null;
  if ((m = /^(felicit[aà]|lealt[aà])\s+(\d)$/i.exec(t))) return [{ kind: "bond", key: /^f/i.test(m[1]!) ? "happiness" : "loyalty", n: Number(m[2]) }];
  if ((m = /^(grinta|classe|bellezza|grazia|acume)\s+(\d)$/i.exec(t))) return [{ kind: "social", key: m[1]!.toLowerCase(), n: Number(m[2]) }];
  if ((m = /^(?:conoscendo|usando)\s+(.+)$/i.exec(t))) return [{ kind: "move", name: m[1]! }];
  if ((m = /^massimizzando\s+(\w{3})\w*$/i.exec(t))) return [{ kind: "peak", key: ATTRIBUTE[m[1]!.toLowerCase()] ?? null }];
  if (/^attributo al massimo$/i.test(t)) return [{ kind: "peak", key: null }];
  if ((m = /^scambio( tenendo un oggetto)?$/i.exec(t))) return [{ kind: "trade", held: !!m[1] }];
  if ((m = /^(?:allenarsi (?:di|al)|luce) (giorno|tramonto|notte|solare|lunare)$/i.exec(t))) return [{ kind: "light", at: ({ solare: "giorno", lunare: "notte" } as Record<string, Light>)[m[1]!.toLowerCase()] ?? (m[1]!.toLowerCase() as Light) }];
  if (/^(solo se|essendo) (femmina|maschio)$/i.test(t)) return [{ kind: "choice", text: `solo se è ${/femmina/i.test(t) ? "femmina" : "maschio"}` }];
  if ((m = /^natura (estroversa|introversa)$/i.exec(t))) return [{ kind: "choice", text: `se ha un carattere ${m[1]!.toLowerCase().replace(/a$/, "o")}` }];
  if (/^(non si evolve|solo .+ si evolve)$/i.test(t)) return [{ kind: "never" }];
  if ((m = /^(.+) di (notte|giorno)$/i.exec(t))) return [{ kind: "word", word: m[1]! }, { kind: "light", at: m[2]!.toLowerCase() as Light }];
  return [{ kind: "word", word: t }];
}
/** What the printed line asks: all of these, each in one of its ways. */
export const readNeeds = (how: string): Need[][] =>
  how.split(/\s*&\s*|\.\s+/).filter((x) => x.trim()).flatMap((part) => (part.includes("/") ? [part.split("/").flatMap(readOne)] : readOne(part).map((n) => [n])));

/** What only says which of its forms it becomes: the way there is still its own. */
const onlyBranch = (needs: Need[][], source: string) => needs.every((alt) => alt.every((n) => n.kind === "choice" || n.kind === "light" || (n.kind === "word" && same(n.word, source))));

const REGIONS = ["alola", "galar", "hisui", "paldea"];
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const regional = (s: SpeciesEntry) => (s.form && REGIONS.includes(s.form.toLowerCase()) ? s.form.toLowerCase() : "");
export const related = (x: SpeciesEntry, y: SpeciesEntry) => x.num !== null && y.num !== null && x.num !== y.num && y.family.includes(x.num) && (x.family.length <= 1 || x.family.includes(y.num));
const ORDER: Record<SpeciesEntry["stage"], number> = { base: 0, intermedio: 1, finale: 2, sconosciuto: 3, mega: 9 };

/** The forms it can become, one step ahead. `family`: every species of its line. `region`: where the story takes place. */
export function nextForms(x: SpeciesEntry, family: SpeciesEntry[], region: string): SpeciesEntry[] {
  if (x.stage !== "base" && x.stage !== "intermedio") return [];
  const all = family.filter((y) => y.stage !== "mega" && ORDER[y.stage] > ORDER[x.stage] && related(x, y));
  const mine = regional(x);
  const fit = all.filter((y) => {
    const twins = all.filter((z) => z.num === y.num);
    const r = regional(y);
    if (mine) return r === mine || (!r && !twins.some((z) => regional(z) === mine));
    // A form of another region: only there, and only if its earlier form has no one of its own.
    if (r) return r === region.trim().toLowerCase() && !family.some((z) => z.num === x.num && regional(z) === r);
    // Beside the plain one, the other forms are not reached by evolving.
    return !y.form || !twins.some((z) => !z.form);
  });
  // Two ways of standing of the same one, with nothing to tell them apart: it is the first.
  const first = fit.filter((y) => !y.form || regional(y) || y.evolution_how || fit.find((z) => z.num === y.num)!.id === y.id);
  const middle = first.filter((y) => y.stage === "intermedio");
  // What lies past the middle form comes after it.
  return x.stage === "base" && middle.length ? first.filter((y) => y.stage === "intermedio" || !middle.some((m) => related(m, y))) : first;
}

/** Everything it may have been before. */
export function earlierForms(x: SpeciesEntry, family: SpeciesEntry[]): SpeciesEntry[] {
  const out: SpeciesEntry[] = [];
  const leads = (y: SpeciesEntry): boolean => [...REGIONS, ""].some((r) => nextForms(y, family, r).some((z) => z.id === x.id || (ORDER[z.stage] < ORDER[x.stage] && leads(z))));
  for (const y of family) if (y.id !== x.id && ORDER[y.stage] < ORDER[x.stage] && leads(y)) out.push(y);
  return out;
}

export interface Circumstances {
  /** Items of the data by the word the book uses for them. */
  items: Record<string, { id: string; name: string; price: number | null } | undefined>;
  /** Ids of what is in the bag. */
  owned: string[];
  moves: Record<string, MoveEntry>;
  light: Light | null;
  settings: PokeroleSettings;
}
export interface NeedCheck { text: string; ok: boolean; hint: string }
export interface Way { species: SpeciesEntry; needs: NeedCheck[]; cost: number; /** What it uses up: from the bag, or the one it carries. */ uses: string | null; ok: boolean }

/** The words of an evolution that may be items: to be looked up before `evolutions`. */
export function itemWords(x: SpeciesEntry, forms: SpeciesEntry[]): string[] {
  return [...new Set([x, ...forms].flatMap((s) => (s.evolution_how ? readNeeds(s.evolution_how).flat() : [])).flatMap((n) => (n.kind === "word" ? [n.word] : [])))];
}

/** What a form asks of this Pokémon, checked one by one. */
function wayTo(p: Pokemon, x: SpeciesEntry, y: SpeciesEntry, family: SpeciesEntry[], c: Circumstances): Way | null {
  const own = y.evolution_how && (y.stage !== "intermedio" || VARIES.test(x.evolution_how ?? "")) ? readNeeds(y.evolution_how) : [];
  const usual: Need[][] = [
    ...(x.evolution_time ? [[{ kind: "points", n: EVOLUTION_COST[x.evolution_time] } as Need]] : []),
    ...(x.evolution_how && !VARIES.test(x.evolution_how) ? readNeeds(x.evolution_how) : []),
  ];
  const asked = !own.length ? usual : onlyBranch(own, x.name) ? [...usual, ...own] : own;
  const st = pokemonStats(p, x, c.settings);
  const known = p.moves.map((id) => c.moves[id]?.name ?? "");
  let cost = 0;
  let uses: string | null = null;
  const ready = !!p.evo_ready;
  const story = (text: string): NeedCheck => ({ text, ok: ready, hint: ready ? "è successo" : "deve succedere nella storia" });
  const check = (n: Need): (NeedCheck & { cost?: number; item?: string }) | null => {
    switch (n.kind) {
      case "points": return { text: pts(n.n), ok: p.training >= n.n, hint: `ne ha ${p.training}`, cost: n.n };
      case "bond": return { text: `${n.key === "happiness" ? "Felicità" : "Lealtà"} ${n.n}`, ok: p[n.key] >= n.n, hint: `ora ${p[n.key]}` };
      case "social": return { text: `${label(n.key)} ${n.n}`, ok: st.social[n.key]! >= n.n, hint: `ora ${st.social[n.key]}` };
      case "move": return { text: `conoscere ${n.name}`, ok: known.some((k) => same(k, n.name)), hint: known.some((k) => same(k, n.name)) ? "la conosce" : "non la conosce" };
      case "peak": {
        const keys = n.key ? [n.key] : Object.keys(st.attributes);
        const ok = keys.some((k) => st.attributes[k]! >= st.limits[k]!);
        return { text: n.key ? `${label(n.key)} al massimo` : "un attributo al massimo", ok, hint: n.key ? `ora ${st.attributes[n.key]} su ${st.limits[n.key]}` : "" };
      }
      case "light": return { text: { giorno: "di giorno", tramonto: "al tramonto", notte: "di notte" }[n.at], ok: c.light === n.at, hint: c.light ? `adesso è ${c.light}` : "" };
      case "choice": return { text: n.text, ok: true, hint: "lo decidi tu" };
      case "trade": {
        const done = ready && (!n.held || !!p.held);
        return { text: n.held ? "uno scambio, mentre tiene uno strumento" : "uno scambio con un altro allenatore", ok: done, hint: ready ? (done ? "è successo" : "non tiene niente") : "deve succedere nella storia", ...(n.held && p.held ? { item: p.held } : {}) };
      }
      case "never": return null;
      case "word": {
        if (same(n.word, x.name)) return { text: "", ok: true, hint: "" };
        // The name of another form of the family: that way is not its own.
        if (family.some((f) => same(f.name, n.word))) return null;
        const i = c.items[n.word];
        if (!i) return story(n.word);
        const has = p.held === i.id || c.owned.includes(i.id);
        return { text: i.name, ok: has, hint: has ? (p.held === i.id ? "la tiene lui" : "è nella borsa") : i.price ? `nei negozi costa ${i.price.toLocaleString("it-IT")} ₽` : "si trova nella storia", item: i.id };
      }
    }
  };
  const needs: NeedCheck[] = [];
  for (const alt of asked) {
    const ways = alt.map(check).filter((w) => w !== null);
    if (!ways.length) return null;
    // Of the alternatives, the one that is already there; otherwise all of them are named.
    const best = ways.find((w) => w.ok);
    if (best) {
      cost += best.cost ?? 0;
      uses ??= best.item ?? null;
    } else cost += Math.min(...ways.map((w) => w.cost ?? 0));
    const shown = best ? [best] : ways;
    const text = shown.map((w) => w.text).filter(Boolean).join(" oppure ");
    if (text) needs.push({ text, ok: !!best, hint: shown.length === 1 ? shown[0]!.hint : "" });
  }
  // The book gives no way at all: it is the story's.
  if (!asked.length) needs.push(story("un momento speciale"));
  return { species: y, needs, cost, uses, ok: needs.every((n) => n.ok) };
}

export const evolutions = (p: Pokemon, x: SpeciesEntry, family: SpeciesEntry[], c: Circumstances): Way[] =>
  nextForms(x, family, c.settings.region).flatMap((y) => wayTo(p, x, y, family, c) ?? []);

/** What the Master has to know of its evolution: only what training alone, or its feelings, will not bring. */
export function evolutionNote(x: Pick<SpeciesEntry, "stage" | "evolution_how" | "evolution_time">): string {
  if (x.stage !== "base" && x.stage !== "intermedio") return "";
  if (!x.evolution_how) return x.evolution_time ? "" : "si evolve in un momento speciale della storia";
  if (VARIES.test(x.evolution_how)) return "si evolve in più modi";
  return readNeeds(x.evolution_how).flat().some((n) => n.kind === "word" || n.kind === "trade") ? `si evolve con: ${x.evolution_how.toLowerCase()}` : "";
}

/** It evolves: new body, same wounds. Its points stay where there is room and the rest is given out; once, it may change them for free. */
export function evolve(p: Pokemon, x: SpeciesEntry, way: Way, moves: Record<string, MoveEntry>, settings: PokeroleSettings, rng: () => number): { next: Pokemon; lost: string[] } {
  if (!way.ok) throw bad(`non può ancora evolversi: ${way.needs.filter((n) => !n.ok).map((n) => n.text).join(", ")}`);
  const y = way.species;
  const spread = fillPoints(p, y, moves, p.rank, rng);
  const limit = moveLimit(y, spread.attributes);
  const next: Pokemon = {
    ...p, ...spread, species: y.id, moves: p.moves.slice(0, limit), training: p.training - way.cost, held: way.uses !== null && way.uses === p.held ? null : p.held,
    ability: null, evo_ready: false, free_retrain: true, past: [...(p.past ?? []), x.id],
  };
  if (next.beyond && !next.moves.includes(next.beyond)) next.beyond = null;
  return { next: settled(carry(p, x, next, y, settings), y), lost: p.moves.slice(limit) };
}

// ---------- training sessions ----------

/** Hours of a session. */
export const SESSION_HOURS = 2;
export const SESSION_WILL = 2;
export const HARDEST = 5;

/** Each has its own exercise and difficulty (Riccardo, 29/12/2026; rulebook p. 109 asks one task of each Pokémon). */
export interface Drill { id: string; dice: number; minus: number; gap: 0 | 1 | 2; difficulty: number }
export interface Session {
  /** Each one tries the task, twice at most. */
  tries: { id: string; difficulty: number; rolls: number[][]; ok: boolean; points: number }[];
  /** null: nobody made it, the session ends there. */
  coach: { rolled: number[]; net: number } | null;
}
const good = (dice: number[]) => dice.filter((x) => x >= 4).length;

/** Chance to do a task in one of its two tries. */
export const drillChance = (d: Pick<Drill, "dice" | "minus">, difficulty: number) => 1 - (1 - atLeast(d.dice, difficulty + d.minus)) ** 2;

/** All together, in the same two hours: the trainer rolls once for everybody, and each adds its own difficulty. */
export function trainTogether(drills: Drill[], coach: number, rng: () => number): Session {
  const dice = (n: number) => Array.from({ length: Math.max(1, n) }, () => 1 + Math.floor(rng() * 6));
  const tries = drills.map((d) => {
    const rolls: number[][] = [];
    let ok = false;
    while (!ok && rolls.length < 2) {
      const r = dice(d.dice);
      rolls.push(r);
      ok = Math.max(0, good(r) - d.minus) >= d.difficulty;
    }
    return { id: d.id, difficulty: d.difficulty, rolls, ok, points: 0 };
  });
  if (!tries.some((t) => t.ok)) return { tries, coach: null };
  const rolled = dice(coach);
  const net = good(rolled);
  for (const [i, t] of tries.entries()) if (t.ok) t.points = Math.floor((net + t.difficulty) / (drills[i]!.gap === 1 ? 2 : 1));
  return { tries, coach: { rolled, net } };
}

// ---------- the trainer ----------

/** Goals to reach to go up a rank: these at least, and as many as one has set oneself. */
export const GOALS_NEEDED = 3;

export function trainerStep(t: Trainer): Omit<Step, "cost"> | null {
  const to = nextRank(t.rank);
  if (!to) return null;
  // One accepted from the story is another way up, not another step: any of them will do.
  const own = t.goals.filter((g) => !(t.story_goals ?? []).includes(g)).length;
  const left = Math.max(GOALS_NEEDED, own) - t.goals_done.length;
  const why = t.goals.length < GOALS_NEEDED ? `servono almeno ${GOALS_NEEDED} traguardi: ne ha ${t.goals.length}` : left > 0 ? (left === 1 ? "manca ancora un traguardo" : `mancano ancora ${left} traguardi`) : null;
  return { to, why };
}

/** Points of the new rank, on top of those it has. The goals reached give way to new ones. */
export function raiseTrainer(t: Trainer, spread: Spread, goals: string[], settings: PokeroleSettings): Trainer {
  const step = trainerStep(t);
  if (!step) throw bad("è già al rango più alto");
  if (step.why) throw bad(step.why);
  const problems = trainerProblems({ ...t, ...spread }, step.to);
  for (const k of ["attributes", "social", "skills"] as const) for (const [name, n] of Object.entries(t[k])) if (n > (spread[k][name] ?? 0)) problems.push(`${label(name)} non può scendere`);
  if (goals.length < GOALS_NEEDED) problems.push(`Scegli almeno ${GOALS_NEEDED} traguardi nuovi`);
  if (problems.length) throw bad(problems.join("; "));
  const next: Trainer = { ...t, ...spread, rank: step.to, goals, goals_done: [], past_goals: [...(t.past_goals ?? []), ...t.goals.filter((_, i) => t.goals_done.includes(i))], goal_ideas: [], goal_offer: null, story_goals: [] };
  const [a, z] = [trainerStats(t, settings), trainerStats(next, settings)];
  return { ...next, hp: Math.max(1, t.hp + z.hp - a.hp), will: Math.max(0, t.will + z.will - a.will) };
}

/** What the page needs to give points out: how many in all, and the room of each. */
export const spreadRules = (s: SpeciesEntry, rank: Rank) => ({ rank, points: { attributes: RANK_POINTS[rank].attributes, social: RANK_POINTS[rank].social, skills: RANK_POINTS[rank].skills }, room: pokemonRoom(s, rank) });
export const trainerSpread = (t: Trainer, rank: Rank) => ({ rank, points: trainerBudget(t.age, rank) });
