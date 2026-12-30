import { z } from "zod";

import type { MoveEntry, SpeciesEntry } from "./data";
import { RANKS, type PokeroleSettings, type Rank } from "./settings";

// Building a trainer and a Pokémon (rulebook pp. 22–50): points, limits, what is worked out from them. Pure code.

export const ATTRIBUTES = ["forza", "destrezza", "vitalita", "speciale", "percezione"] as const;
/** People have no Special. */
export const TRAINER_ATTRIBUTES = ["forza", "destrezza", "vitalita", "percezione"] as const;
export const SOCIAL = ["grinta", "classe", "bellezza", "grazia", "acume"] as const;

export const TRAINER_SKILLS = {
  Combattimento: ["rissa", "lancio", "armi", "evasione"],
  Sopravvivenza: ["allerta", "atletica", "natura", "furtivita"],
  Sociali: ["empatia", "etichetta", "intimidire", "esibire"],
  Conoscenza: ["artigianato", "storia", "medicina", "scienza"],
} as const;
export const POKEMON_SKILLS = {
  Combattimento: ["rissa", "incanalare", "contrasto", "evasione"],
  Sopravvivenza: ["allerta", "atletica", "natura", "furtivita"],
  Sociali: ["fascino", "etichetta", "intimidire", "esibire"],
} as const;

export const NATURES = [
  "allegra", "ardente", "ardita", "audace", "birbona", "calma", "cauta", "decisa", "docile", "fiacca", "furba", "gentile", "ingenua",
  "lesta", "mite", "modesta", "placida", "quieta", "ritrosa", "scaltra", "schiva", "seria", "sicura", "timida", "vivace",
] as const;

/** Points an age gives (p. 41). */
export const AGES = {
  bambino: { attributes: 0, social: 0 },
  adolescente: { attributes: 2, social: 2 },
  adulto: { attributes: 4, social: 4 },
  anziano: { attributes: 3, social: 6 },
} as const;

/** Points a rank gives, in all and not on top of the one before (pp. 30, 31, 41); `targets` = most targets of a move. */
export const RANK_POINTS: Record<Rank, { attributes: number; social: number; skills: number; skill_limit: number; targets: number }> = {
  iniziale: { attributes: 0, social: 0, skills: 5, skill_limit: 1, targets: 1 },
  principiante: { attributes: 2, social: 2, skills: 10, skill_limit: 2, targets: 2 },
  standard: { attributes: 4, social: 4, skills: 14, skill_limit: 3, targets: 3 },
  avanzato: { attributes: 6, social: 6, skills: 17, skill_limit: 4, targets: 4 },
  esperto: { attributes: 8, social: 8, skills: 19, skill_limit: 5, targets: 5 },
  asso: { attributes: 10, social: 10, skills: 20, skill_limit: 5, targets: 6 },
  maestro: { attributes: 10, social: 10, skills: 22, skill_limit: 5, targets: 8 },
  campione: { attributes: 14, social: 14, skills: 25, skill_limit: 5, targets: 10 },
};

export const HUMAN = { hp: 4, start: 1, limit: 5 } as const;
export const START_MONEY = 2_000;
export const TEAM_SIZE = 6;

export const rankIndex = (r: Rank) => RANKS.indexOf(r);
const top = (r: Rank) => rankIndex(r) >= rankIndex("maestro");
/** Master and Champion: 3 more to HP, will, initiative and defences, 2 more dice to every skill roll. */
const extra = (r: Rank) => (top(r) ? { traits: 3, dice: 2 } : { traits: 0, dice: 0 });
/** A Champion's attributes may go 2 over the limit. */
const over = (r: Rank) => (r === "campione" ? 2 : 0);

export type Points = Record<string, number>;
/** Points given out, by kind: spent, not final values. */
export interface Spread { attributes: Points; social: Points; skills: Points }
const sum = (p: Points) => Object.values(p).reduce((a, b) => a + b, 0);
export const PointsSchema = z.record(z.string().max(20), z.number().int().min(0).max(12));

/** Goals one may have at a time. */
export const GOALS_MAX = 8;

export const TrainerDraft = z.object({
  name: z.string().trim().min(1).max(60),
  idea: z.string().trim().min(1).max(120),
  background: z.string().trim().max(2_000).default(""),
  age: z.enum(["bambino", "adolescente", "adulto", "anziano"]),
  nature: z.enum(NATURES),
  // Points spent, not final values: everything starts at 1 (skills at 0).
  attributes: PointsSchema,
  social: PointsSchema,
  skills: PointsSchema,
  goals: z.array(z.string().trim().min(1).max(160)).max(GOALS_MAX).default([]),
});
export type TrainerDraft = z.infer<typeof TrainerDraft>;

export const PokemonDraft = z.object({
  species: z.string().max(80),
  nickname: z.string().trim().max(40).default(""),
  nature: z.enum(NATURES),
  attributes: PointsSchema,
  social: PointsSchema,
  skills: PointsSchema,
  moves: z.array(z.string().max(80)).max(20),
});
export type PokemonDraft = z.infer<typeof PokemonDraft>;

export interface Trainer extends TrainerDraft {
  rank: Rank;
  money: number;
  hp: number;
  will: number;
  badges: string[];
  /** The goals already reached, by their place in the list. */
  goals_done: number[];
  // Since phase 6.
  /** Reached at the ranks before. */
  past_goals?: string[];
  /** What the Master would suggest as the next ones. */
  goal_ideas?: string[];
  // Goals proposed from the story (goals.ts).
  /** Waiting for an answer: why it comes from what they did, and the turn it was made at. */
  goal_offer?: { text: string; why: string; at: number } | null;
  /** The last turn at which the Master thought of one. */
  goal_at?: number;
  /** Things of the story they carry (keys, letters, clues): not items of the rulebook, only what the Master gives and takes. */
  keepsakes?: { name: string; what: string }[];
  /** The one move each machine of theirs teaches, chosen the first time it is used; one for each copy. */
  machines?: Record<string, string[]>;
  /** Among `goals`, those accepted: they count like the others, and never make the climb longer. */
  story_goals?: string[];
  goals_refused?: string[];
  /** The rank `goal_ideas` were thought for. */
  ideas_for?: Rank;
  /** Gone today of what it wears (powers.ts): charges of the key stone, Z-Moves. A new day gives them back. */
  spent?: { mega?: number; zeta?: number };
  /** The sprite its player chose, with who drew it. */
  face?: import("./people").Face | null;
  /** The ready-made character it was (adventures.ts). */
  premade?: string;
}
export interface Pokemon extends PokemonDraft {
  rank: Rank;
  hp: number;
  will: number;
  happiness: number;
  loyalty: number;
  training: number;
  status: string[];
  held: string | null;
  /** Where it comes from: "iniziale", "dono"… */
  origin: string;
  // Since phase 6: rows written before do not have them.
  /** The ability it fights with, when its species has more than one. */
  ability?: string | null;
  /** The one move it learned past its rank (growth.ts). */
  beyond?: string | null;
  /** It has just evolved: its points may be given out again for free, once. */
  free_retrain?: boolean;
  /** What its evolution asks of the story has happened. */
  evo_ready?: boolean;
  /** The species it has been, first to last. */
  past?: string[];
  /** Contests won (contest.ts). */
  ribbons?: string[];
  /** At the Pension (p. 117), in minutes of the story's clock: since when, and the last visit. */
  pension?: { since: number; seen: number };
}

/** The ability it fights with: the chosen one, or the first of its species. */
export const abilityOf = (p: Pick<Pokemon, "ability">, s: SpeciesEntry): string | null => (p.ability && s.abilities.includes(p.ability) ? p.ability : (s.abilities[0] ?? null));

const LABELS: Record<string, string> = {
  vitalita: "Vitalità", furtivita: "Furtività",
};
export const label = (k: string) => LABELS[k] ?? k.charAt(0).toUpperCase() + k.slice(1);

/**
 * Points of one kind: only the known names, none over its room, and all of them spent as long as there is
 * room (a small Pokémon may have less room than points).
 */
function checkPoints(what: string, spent: Points, budget: number, room: Points): string[] {
  const out: string[] = [];
  for (const [k, n] of Object.entries(spent)) {
    if (!(k in room)) out.push(`${what}: «${k}» non esiste`);
    else if (n > room[k]!) out.push(`${what}: ${label(k)} supera il limite di ${n - room[k]!}`);
  }
  const due = Math.min(budget, sum(room));
  const used = sum(spent);
  if (used > due) out.push(`${what}: hai usato ${used} punti su ${due}`);
  else if (used < due) out.push(`${what}: restano ${due - used} punti da distribuire`);
  return out;
}

const flat = (groups: Record<string, readonly string[]>) => Object.values(groups).flat();
const roomOf = (keys: readonly string[], n: number): Points => Object.fromEntries(keys.map((k) => [k, n]));

export function trainerBudget(age: keyof typeof AGES, rank: Rank) {
  const r = RANK_POINTS[rank];
  return { attributes: AGES[age].attributes + r.attributes, social: AGES[age].social + r.social, skills: r.skills, skill_limit: r.skill_limit };
}

/** What is wrong with a new trainer; nothing = fine. */
export function trainerProblems(t: TrainerDraft, rank: Rank): string[] {
  const b = trainerBudget(t.age, rank);
  const room = HUMAN.limit + over(rank) - HUMAN.start;
  return [
    ...checkPoints("Attributi", t.attributes, b.attributes, roomOf(TRAINER_ATTRIBUTES, room)),
    ...checkPoints("Attributi sociali", t.social, b.social, roomOf(SOCIAL, HUMAN.limit - HUMAN.start)),
    ...checkPoints("Abilità", t.skills, b.skills, roomOf(flat(TRAINER_SKILLS), b.skill_limit)),
  ];
}

/** Room above the species' starting value, for each attribute. */
export const attributeRoom = (s: SpeciesEntry, rank: Rank): Points =>
  Object.fromEntries(ATTRIBUTES.map((a) => [a, s.attributes[a][1] + over(rank) - s.attributes[a][0]]));

/** The moves a Pokémon knows at most: Percezione + 3. */
export const moveLimit = (s: SpeciesEntry, attributes: Points) => s.attributes.percezione[0] + (attributes.percezione ?? 0) + 3;

/** The moves of its list it can already have at a rank. */
export const knownMoves = (s: SpeciesEntry, rank: Rank) => [...new Set(s.moves.filter(([, r]) => rankIndex(r) <= rankIndex(rank)).map(([id]) => id))];

/** Room for each point of a Pokémon at a rank. */
export const pokemonRoom = (s: SpeciesEntry, rank: Rank): Spread => ({
  attributes: attributeRoom(s, rank), social: roomOf(SOCIAL, HUMAN.limit - HUMAN.start), skills: roomOf(flat(POKEMON_SKILLS), RANK_POINTS[rank].skill_limit),
});
/** What is wrong with how its points are given out. */
export function pointProblems(p: Spread, s: SpeciesEntry, rank: Rank): string[] {
  const b = RANK_POINTS[rank];
  const room = pokemonRoom(s, rank);
  return [
    ...checkPoints("Attributi del Pokémon", p.attributes, b.attributes, room.attributes),
    ...checkPoints("Attributi sociali del Pokémon", p.social, b.social, room.social),
    ...checkPoints("Abilità del Pokémon", p.skills, b.skills, room.skills),
  ];
}

export function pokemonProblems(p: PokemonDraft, s: SpeciesEntry, rank: Rank): string[] {
  const out = pointProblems(p, s, rank);
  const can = knownMoves(s, rank);
  const due = Math.min(moveLimit(s, p.attributes), can.length);
  if (new Set(p.moves).size !== p.moves.length) out.push("Mosse: una mossa è ripetuta");
  const bad = p.moves.filter((m) => !can.includes(m));
  if (bad.length) out.push(`Mosse: non le può ancora conoscere: ${bad.join(", ")}`);
  if (p.moves.length > due) out.push(`Mosse: ne può conoscere ${due}, ne hai scelte ${p.moves.length}`);
  else if (p.moves.length < due) out.push(`Mosse: ne può conoscere ancora ${due - p.moves.length}`);
  return out;
}

// ---------- what is worked out ----------

const plus = (base: Record<string, number>, spent: Points) => Object.fromEntries(Object.entries(base).map(([k, v]) => [k, v + (spent[k] ?? 0)]));

export function trainerStats(t: Pick<Trainer, "attributes" | "social" | "skills" | "rank">, settings: PokeroleSettings) {
  const attributes = plus(roomOf(TRAINER_ATTRIBUTES, HUMAN.start), t.attributes);
  const x = extra(t.rank);
  return {
    attributes,
    social: plus(roomOf(SOCIAL, HUMAN.start), t.social),
    skills: plus(roomOf(flat(TRAINER_SKILLS), 0), t.skills),
    hp: HUMAN.hp + attributes.vitalita! + x.traits,
    will: attributes.percezione! + 3 + x.traits,
    initiative: attributes.destrezza! + (t.skills.allerta ?? 0) + x.traits,
    defense: attributes.vitalita! + x.traits,
    special_defense: attributes[settings.special_defense]! + x.traits,
    evasion: attributes.destrezza! + (t.skills.evasione ?? 0) + x.dice,
  };
}

export function pokemonStats(p: Pick<Pokemon, "attributes" | "social" | "skills" | "rank">, s: SpeciesEntry, settings: PokeroleSettings) {
  const attributes = plus(Object.fromEntries(ATTRIBUTES.map((a) => [a, s.attributes[a][0]])), p.attributes);
  const x = extra(p.rank);
  // With separate defences the HP may grow with Percezione instead: the one with the higher limit, for good (p. 27).
  const hpFrom = settings.special_defense === "percezione" && s.attributes.percezione[1] > s.attributes.vitalita[1] ? "percezione" : "vitalita";
  const skills = plus(roomOf(flat(POKEMON_SKILLS), 0), p.skills);
  return {
    attributes,
    limits: Object.fromEntries(ATTRIBUTES.map((a) => [a, s.attributes[a][1] + over(p.rank)])),
    social: plus(roomOf(SOCIAL, HUMAN.start), p.social),
    skills,
    hp: s.hp + attributes[hpFrom]! + x.traits,
    hp_from: hpFrom,
    will: attributes.percezione! + 3 + x.traits,
    initiative: attributes.destrezza! + skills.allerta! + x.traits,
    defense: attributes.vitalita! + x.traits,
    special_defense: attributes[settings.special_defense]! + x.traits,
    evasion: attributes.destrezza! + skills.evasione! + x.dice,
    clash: Math.max(attributes.forza!, attributes.speciale!) + skills.contrasto! + x.dice,
    move_limit: attributes.percezione! + 3,
    targets: RANK_POINTS[p.rank].targets,
  };
}
export type PokemonStats = ReturnType<typeof pokemonStats>;

const DAMAGE_TRAITS: Record<string, string> = { forza: "forza", destrezza: "destrezza", speciale: "speciale", vitalità: "vitalita", vitalita: "vitalita", percezione: "percezione" };

/** The attributes a move's damage may come from: the best one counts. */
export const damageTraits = (damage: string): string[] =>
  (/^([\p{L}/]+)\s*\+/u.exec(damage)?.[1] ?? "").toLowerCase().split("/").flatMap((k) => DAMAGE_TRAITS[k] ?? []);

/**
 * The dice of a move in this Pokémon's hands. null where the rulebook gives no plain sum: the printed text
 * is shown instead. `variable`: the power depends on something the text explains.
 */
export function moveDice(m: MoveEntry, stats: PokemonStats, rank: Rank, types: readonly string[]) {
  const value = (k: string) => (k === "volonta" ? stats.will : (stats.attributes[k] ?? stats.social[k] ?? 0));
  const { traits, skills } = m.accuracy;
  const accuracy = traits?.length && skills?.length
    ? Math.max(...traits.map(value)) + Math.max(...skills.map((k) => stats.skills[k] ?? 0)) + extra(rank).dice
    : null;
  const d = /^([\p{L}/]+)\s*\+\s*(\d+)\s*(\*?)$/u.exec(m.damage);
  const from = d ? d[1]!.toLowerCase().split("/").map((k) => DAMAGE_TRAITS[k]) : [];
  const known = from.length > 0 && from.every((k) => k !== undefined);
  const stab = known && m.category !== "supporto" && types.includes(m.type) ? 1 : 0;
  return { accuracy, damage: known ? Math.max(...from.map((k) => value(k!))) + Number(d![2]) + stab : null, stab: stab > 0, variable: !!d?.[3] };
}

// ---------- a Pokémon built by the server ----------

/** Shares points out one at a time, more often where the weight is higher; `from`: those already given out. */
function share(points: number, room: Points, weight: (k: string) => number, rng: () => number, from: Points = {}): Points {
  const out: Points = { ...from };
  for (let n = Math.min(points, sum(room)) - sum(from); n > 0; n--) {
    const open = Object.keys(room).filter((k) => (out[k] ?? 0) < room[k]!);
    let at = rng() * open.reduce((a, k) => a + weight(k), 0);
    const k = open.find((x) => (at -= weight(x)) < 0) ?? open[open.length - 1]!;
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

/** The way it attacks: what it can become, and the moves it has for it. Points go there more often. */
function leaning(s: SpeciesEntry, moves: Record<string, MoveEntry>, can: string[]) {
  const hits = (id: string) => moves[id]!.category !== "supporto" && moves[id]!.power !== "-";
  const special = (id: string) => moves[id]!.category.startsWith("speciale");
  const lean = (a: "forza" | "speciale") => s.attributes[a][1] + can.filter((id) => hits(id) && special(id) === (a === "speciale")).length;
  const main = lean("speciale") > lean("forza") ? "speciale" : "forza";
  return { hits, special, main, attribute: (k: string) => ({ [main]: 4, destrezza: 3, vitalita: 2, percezione: 2 } as Points)[k] ?? 0.3 };
}
/** The skills its moves are used with come first. */
function skillWeight(list: string[], moves: Record<string, MoveEntry>) {
  const uses: Points = {};
  for (const id of list) for (const k of moves[id]!.accuracy.skills ?? []) uses[k] = (uses[k] ?? 0) + 2;
  const base: Points = { evasione: 2, allerta: 1.5, contrasto: 1.5 };
  return (k: string) => (uses[k] ?? 0) + (base[k] ?? 0.3);
}

/** "Fai tu" for one that grows: what it has stays (within its room), the rest is given out as for a new one. */
export function fillPoints(p: Spread & { moves: string[] }, s: SpeciesEntry, moves: Record<string, MoveEntry>, rank: Rank, rng: () => number): Spread {
  const b = RANK_POINTS[rank];
  const room = pokemonRoom(s, rank);
  const kept = (spent: Points, r: Points): Points => Object.fromEntries(Object.entries(spent).map(([k, n]) => [k, Math.min(n, r[k] ?? 0)] as const).filter(([, n]) => n > 0));
  const list = p.moves.filter((id) => moves[id]);
  return {
    attributes: share(b.attributes, room.attributes, leaning(s, moves, list).attribute, rng, kept(p.attributes, room.attributes)),
    social: share(b.social, room.social, () => 1, rng, kept(p.social, room.social)),
    skills: share(b.skills, room.skills, skillWeight(list, moves), rng, kept(p.skills, room.skills)),
  };
}

/** "Fai tu", gifts, and later wild Pokémon: a sensible one of this species and rank, a little different each time. */
export function buildPokemon(s: SpeciesEntry, moves: Record<string, MoveEntry>, rank: Rank, rng: () => number): PokemonDraft {
  const b = RANK_POINTS[rank];
  const can = knownMoves(s, rank).filter((id) => moves[id]);
  const { hits, special, main, attribute } = leaning(s, moves, can);
  const attributes = share(b.attributes, attributeRoom(s, rank), attribute, rng);

  const limit = moveLimit(s, attributes);
  const rankOf = new Map(s.moves.map(([id, r]) => [id, rankIndex(r)]));
  const score = (id: string) =>
    (hits(id) ? 2 : 0) + (hits(id) && special(id) === (main === "speciale") ? 2 : 0) + (hits(id) && (s.types as string[]).includes(moves[id]!.type) ? 2 : 0) + (rankOf.get(id) ?? 0) * 0.5 + rng() * 2;
  const ranked = can.map((id) => [id, score(id)] as const).sort((a, z) => z[1] - a[1]).map(([id]) => id);
  const chosen = new Set(ranked.slice(0, limit));
  // Not only attacks: one supporting move, when it knows one and there is room.
  const support = ranked.find((id) => !hits(id));
  if (support && !chosen.has(support) && chosen.size > 2) {
    chosen.delete([...chosen].at(-1)!);
    chosen.add(support);
  }
  const list = can.filter((id) => chosen.has(id));

  return {
    species: s.id, nickname: "", nature: NATURES[Math.floor(rng() * NATURES.length)]!, attributes,
    social: share(b.social, roomOf(SOCIAL, HUMAN.limit - HUMAN.start), () => 1, rng),
    skills: share(b.skills, roomOf(flat(POKEMON_SKILLS), b.skill_limit), skillWeight(list, moves), rng),
    moves: list,
  };
}
