import { seal, sealBonus, sealDice, sealNeed, type Seal } from "./capture";
import type { ItemEntry, MoveEntry, SpeciesEntry } from "./data";
import { coverage, abilityFx, heldFx, moveFx, remedy, SCENE, type Coverage, type Hazard, type MoveFx, type Op, type Passive, type Remedy, type Stat, type Status, type Terrain, type Weather } from "./effects";
import { ATTRIBUTES, label, moveDice, RANK_POINTS, pokemonStats, rankIndex, type Pokemon, type PokemonStats } from "./rules";
import type { PokeroleSettings, Rank } from "./settings";
import type { Dex } from "./table";
import { effectiveness, type PkType } from "./types";

// The battle, one against one (docs/PIANO_POKEROLE.md, chapter 4; rulebook pp. 54–95). Pure code: a state, a
// choice and the dice come in, the new state and what happened come out. The state is plain JSON.
//
// It works through a stack of small tasks ("roll", "react", "resolve"…) and stops when someone must choose:
// `ask` says who, and lists every legal choice. Whoever answers, a person or the server, answers the same way.

export const MAX_ACTIONS = 5;
const HEAL_CAP = 3;
/** Successes on its loyalty for a stronger one to listen. */
const OBEYS = 3;
/** Nobody can win any more, or nobody wants to: the referee calls it a draw. */
export const MAX_ROUNDS = 60;

export interface Dice {
  dice(n: number): number[];
  /** One of n, from 0. */
  pick(n: number): number;
}
export const randomDice = (rng: () => number): Dice => ({
  dice: (n) => Array.from({ length: n }, () => 1 + Math.floor(rng() * 6)),
  pick: (n) => Math.floor(rng() * n),
});

export type Side = 0 | 1;
const other = (s: Side): Side => (s === 0 ? 1 : 0);

// ---------- what does not change ----------

export interface BookMove {
  id: string; name: string; type: PkType; category: string; power: string; accuracy: MoveEntry["accuracy"]; damage: string; effect: string;
  fx: MoveFx; coverage: Coverage;
}
/** What the place adds to the battle (rulebook p. 94). */
export const CHALLENGES = {
  nebbia: "Si vede poco: 1 successo in meno a chi attacca",
  fango: "Fango: Destrezza −1 e nessuno può andarsene, tranne chi vola",
  sottacqua: "Sott'acqua: chi non è di tipo Acqua trattiene il respiro, sempre più a fatica",
  incendio: "In fiamme: a fine round si rischia di scottarsi",
  scariche: "Scariche elettriche: mosse Elettro più forti",
  fiori: "Fiori incantevoli: nessuno schiva",
  discarica: "Aria malsana: a fine round si rischia il veleno",
  mine: "Trappole nascoste: chi entra in campo subisce 1 danno",
  piattaforme: "Piattaforme elevate: a fine round chi perde l'equilibrio cade, tranne chi vola",
  sorgente: "Una sorgente: chi spende un'azione recupera PS, una volta sola",
  cimitero: "Luogo spaventoso: si può sempre scappare, tranne gli Spettro",
  irrigatori: "Irrigatori: chi è in campo diventa di tipo Acqua",
  distorto: "Spazio distorto: ogni mossa colpisce chi capita",
  prova: "Prova di forza: niente strumenti, schivate o contrasti",
} as const;
export type Challenge = keyof typeof CHALLENGES;
export const CHALLENGE_IDS = Object.keys(CHALLENGES) as [Challenge, ...Challenge[]];
export interface Place { challenges: Challenge[]; /** Cover for whoever takes it: 0 none, 1–3 more defence. */ cover: 0 | 1 | 2 | 3 }

export interface Book {
  moves: Record<string, BookMove>;
  abilities: Record<string, { name: string; effect: string; fx: Passive | null }>;
  items: Record<string, { name: string; effect: string; berry: boolean; fx: Passive | null; remedy: Remedy | null; seal?: Seal | null }>;
}

/** The game data of a battle, read once at its start: a correction counts from the next battle on. */
export function makeBook(dex: Dex): Book {
  const moves: Book["moves"] = {};
  for (const m of Object.values(dex.moves)) {
    const fx = moveFx(m);
    moves[m.id] = { id: m.id, name: m.name, type: m.type as PkType, category: m.category, power: m.power, accuracy: m.accuracy, damage: m.damage, effect: m.effect, fx, coverage: coverage(m, fx) };
  }
  return {
    moves,
    abilities: Object.fromEntries(Object.values(dex.abilities).map((a) => [a.id, { name: a.name, effect: a.effect, fx: abilityFx(a) }])),
    items: Object.fromEntries(Object.values(dex.items).map((i: ItemEntry) => [i.id, { name: i.name, effect: i.effect ?? i.description, berry: i.id.startsWith("bacca"), fx: heldFx(i), remedy: remedy(i), seal: seal(i) }])),
  };
}

// ---------- the state ----------

export interface Mon {
  id: string; side: Side;
  /** Whose it is: the place of its team in `teams`. */
  team: number;
  name: string; species: string; types: PkType[]; portrait: string | null; sprite: string | null; rank: Rank; nature: string; weight: number;
  happiness: number; loyalty: number; stats: PokemonStats; moves: string[]; ability: string | null; held: string | null;
  hp: number; max: number; will: number; will_max: number;
  /** What anyone could suppose from its species and rank: the opponent reasons with this. */
  guess: { defense: number; special_defense: number; forza: number; speciale: number; hp: number };

  init: number; score: number;
  acts: number; done: boolean; hold: boolean;
  /** Moves of this round, of the one before, and of the whole battle. */
  used: string[]; before: string[]; ever: string[]; last: string | null;
  times: Record<string, number>;
  dodges: number; clashed: boolean; reacted: number; unready: number;
  status: Partial<Record<Status, { n: number; got: number; more?: number }>>;
  up: Partial<Record<Stat, number>>; down: Partial<Record<Stat, number>>;
  /** From its ability, on top of the others. */
  own: Partial<Record<Stat, number>>;
  stack: Record<string, number>;
  blur: number;
  /** Lasting effects: rounds left (SCENE = until it leaves). */
  marks: Record<string, number>;
  disabled: string | null;
  torment: string[];
  pain_off: number; luck: boolean; fate: boolean; fated: boolean;
  lock: number;
  boosted: { type: PkType; dice: number } | null;
  shield: { move: string; reduce: number; plain: boolean; endure: boolean } | null;
  shields: { round: number; streak: number };
  charge: { move: string; net: number; crit: boolean; at?: string[] } | null;
  recharge: number;
  frenzy: { move: string; n: number } | null;
  healed: number;
  hurt: boolean; hurt_by: string | null; hits: string[]; missed: boolean;
  took: { dice: number; category: string } | null;
  since: number;
  once: string[]; count: Record<string, number>;
  leftovers: number;
  flinched: number;
  yawn: number; wish: number;
  /** Ranks above its trainer's, two at most; and whether it listens, this round. */
  gap?: number; heard?: { round: number; listens: boolean };
  /** A wild one that has left for good: chased away, run off, caught. */
  gone?: boolean;
  /** A wild one that will try to run off when the round ends. */
  flees?: boolean;
  /** Not a Pokémon: the trainer, who has come into the field. */
  human?: boolean;
  /** Behind something: 1–3 more defence, 4 = nothing gets through until it falls apart. */
  cover?: { level: number; hp: number };
  /** It has seen where to hide, and still has to get there. */
  spotted?: boolean;
  /** Who stands in front of it, taking its blows. */
  guard?: string;
  /** Dice given by who helped, for its next roll to hit. */
  helped?: number;
}

export interface Trainer {
  name: string;
  /** Acume + Medicina, Destrezza + Atletica. */
  medicine: number; athletics: number;
  /** Destrezza or Forza + Lancio, for the Balls. */
  throwing?: number;
  /** What it takes to come into the field in person. */
  body?: Body;
}
/** A trainer's own numbers (trainerStats, rules.ts). */
export interface Body {
  rank: Rank; nature: string; hp: number; max: number; initiative: number; defense: number; special_defense: number; evasion: number;
  attributes: Record<string, number>; social: Record<string, number>; skills: Record<string, number>;
}
interface Ground {
  hazards: Partial<Record<Hazard, boolean>>;
  screens: Partial<Record<"fisica" | "speciale" | "stati" | "nebbia", number>>;
}
interface Team {
  name: string;
  side: Side;
  /** null: a wild one, nobody gives it orders. */
  trainer: Trainer | null;
  /** Those in the field, at most `slots`. */
  active: string[];
  slots: number;
  acts: number; swaps: number; moved: boolean;
  /** Who goes in when the round ends, for whom. */
  next: Record<string, string>;
  flee: boolean;
  /** Its trainer has left, and everyone else fights on. */
  gone?: boolean;
  /** The trainer comes in, or goes back, between one round and the next. */
  step?: "in" | "out";
  bag: { id: string; qty: number; doses: number | null }[];
  /** Balls that did not hold but are still good: picked up at the end. */
  thrown?: string[];
}

export interface Play {
  by: string; side: Side; move: string;
  /** 0 = an action of its own turn; otherwise the number of the reaction. */
  level: number; late: boolean;
  /** Who it answers. */
  to: string | null;
  net: number; crit: boolean; stopped: boolean;
  hits: number; hit: number; landed: number;
  charged: boolean;
  /** Who it is aimed at, and who of them got out of its way. Without it, whoever stands in front. */
  at?: string[]; out?: string[];
  /** With several clashing, only the hardest blow reaches the attacker (rulebook p. 75). */
  clash?: { by: string; move: string; n: number };
}
/** One a move may be aimed at, and what it would do to them. */
export interface Aim { id: string; damage: number | null; eff: number | null; ally?: boolean }

type Task =
  | { t: "start" } | { t: "round" } | { t: "next" } | { t: "end" } | { t: "after_end" }
  | { t: "turn"; mon: string }
  | { t: "roll"; play: Play }
  | { t: "react"; play: Play; mon?: string }
  | { t: "resolve"; play: Play }
  | { t: "late"; by: string; move: string; level: number; at?: string[]; mon?: string }
  | { t: "send"; team: number; how: "round" | "move" | "entry"; from: string | null };

export type Option =
  | { type: "move"; move: string; dice: number; need: number; minus: number; damage: number | null; eff: number | null; hits: number; coverage: Coverage; level?: number; why?: string;
      /** Those to choose among, when there is a choice: `max` of them at most. Without it nobody chooses. */
      targets?: Aim[]; max?: number }
  | { type: "hold" } | { type: "finish" }
  | { type: "switch"; to: string; when: "now" | "end"; costs?: boolean; why?: string }
  | { type: "item"; item: string; targets: string[]; max: number }
  | { type: "flames"; dice: number; need: number } | { type: "ice"; move: string; dice: number }
  | { type: "flee"; why?: string } | { type: "leave" }
  | { type: "ball"; item: string; dice: number; need: number; seal: number | null; wants: number; bonus: number;
      /** With several wild ones: what it takes for each. */
      foes?: { id: string; need: number; seal: number | null; wants: number; bonus: number }[] }
  | { type: "help"; targets: string[]; dice: number; why?: string } | { type: "guard"; targets: string[]; dice: number; need: number; why?: string }
  | { type: "search"; dice: number; need: number } | { type: "hide"; level: number } | { type: "spring" }
  | { type: "step"; way: "in" | "out" }
  | { type: "take" }
  | { type: "dodge"; dice: number; need: number; minus: number }
  | { type: "clash"; move: string; dice: number; need: number; minus: number; eff: number | null }
  | { type: "will"; use: "pain" | "luck" | "fate" };

export interface Ask {
  side: Side;
  /** Who answers. */
  team: number;
  kind: "act" | "react" | "late" | "send";
  mon: string | null;
  options: Option[];
  /** It does not listen: whoever answers for the trainer cannot choose for it (`letBe`, arena.ts). */
  unruly?: boolean;
  /** What is coming, for a reaction. */
  play?: { by: string; move: string; net: number; crit: boolean; level: number };
}
export interface Choice {
  type: Option["type"]; move?: string; hits?: number; to?: string; when?: "now" | "end"; item?: string; target?: string; qty?: number; use?: "pain" | "luck" | "fate";
  /** Who a move is aimed at. */
  at?: string[];
  way?: "in" | "out";
}

export interface Event {
  round: number;
  kind: "round" | "roll" | "hit" | "heal" | "faint" | "enter" | "status" | "info" | "over";
  text: string;
  side?: Side;
  mon?: string;
  dice?: number[];
  /** Of a hit or a cure: how many HP, and the type of the move. The page shows them on whoever they fall. */
  n?: number;
  type?: string;
  /** A line only this side may read. */
  only?: Side;
}

export interface Battle {
  kind: "wild" | "trainer";
  settings: PokeroleSettings;
  round: number; turn: number;
  sides: [Ground, Ground];
  /** The first is of side 0 and the second of side 1; their companions come after. */
  teams: Team[];
  mons: Record<string, Mon>;
  /** Who played last: the turn goes on from there. */
  last: string | null;
  weather: { kind: Weather; left: number } | null;
  terrain: { kind: Terrain; left: number } | null;
  mute: Partial<Record<PkType, number>>;
  tasks: Task[];
  ask: Ask | null;
  over: { winner: Side | null; why: string } | null;
  /** What the place asks of everyone. */
  place?: Place;
  spring?: boolean;
  /** What the place and the hour add to the Ball of the dark. */
  dark?: number;
  /** The wild ones caught, with which Ball and by whom; `fainted`: when it was already down. */
  caught?: { mon: string; item: string; fainted: boolean; team: number }[];
}

export interface MonInput {
  id: string; pokemon: Pick<Pokemon, "attributes" | "social" | "skills" | "rank" | "nature" | "nickname" | "moves" | "happiness" | "loyalty">;
  species: SpeciesEntry; ability: string | null; held: string | null; hp?: number; will?: number;
  /** What it was already suffering from. */
  status?: Status[];
  /** Ranks above its trainer's (growth.ts). */
  gap?: number;
}
export interface TeamInput {
  name: string; trainer: Trainer | null; mons: MonInput[]; bag?: Team["bag"];
  /** Without it, the first team is of side 0 and the second of side 1. */
  side?: Side;
  /** How many it fields together. */
  slots?: number;
  /** Its trainer fights beside them from the start. */
  inside?: boolean;
}

/** A battle saved when there was one team, and one in the field, on each side. */
export function modern(b: Battle): Battle {
  if (b.teams) return b;
  const old = b as unknown as {
    sides: (Omit<Team, "active" | "next" | "side" | "slots"> & Ground & { active: string | null; next: string | null })[];
    last: Side | null; caught?: { mon: string; item: string; fainted: boolean }; tasks: Record<string, unknown>[]; ask: Ask | null; mons: Record<string, Mon>;
  };
  const teams = old.sides.map(({ hazards: _h, screens: _s, active, next, ...t }, i): Team => ({ ...t, side: i as Side, slots: 1, active: active ? [active] : [], next: active && next ? { [active]: next } : {} }));
  const mons = Object.fromEntries(Object.entries(old.mons).map(([id, m]) => [id, { ...m, team: m.side, ...(teams[m.side]!.flee && !teams[m.side]!.trainer ? { flees: true } : {}) }]));
  return {
    ...b, teams, mons, sides: old.sides.map(({ hazards, screens }) => ({ hazards, screens })) as [Ground, Ground],
    last: old.last === null ? null : (teams[old.last]!.active[0] ?? null),
    tasks: old.tasks.map((t) => (t.t === "send" ? { ...t, team: t.side } : t)) as Task[],
    ask: old.ask && { ...old.ask, team: old.ask.side },
    ...(old.caught ? { caught: [{ ...old.caught, team: 0 }] } : {}),
  };
}

/** Damage of poison, HP of the ice: how a problem already there begins. */
const STARTS: Partial<Record<Status, number>> = { congelamento: 5, veleno: 2, intossicazione: 2 };

const mid = ([a, b]: readonly number[], share: number) => Math.round(a! + (b! - a!) * share);

function makeMon(i: MonInput, side: Side, team: number, book: Book, settings: PokeroleSettings): Mon {
  const p = i.pokemon;
  const s = i.species;
  const stats = pokemonStats(p, s, settings);
  const fx = i.ability ? book.abilities[i.ability]?.fx : null;
  const willMax = stats.will + (fx?.will ?? 0);
  if (fx?.strength_by_rank) stats.attributes.forza! += rankIndex(p.rank) >= rankIndex("esperto") ? 2 : 1;
  // Half-way between what the species starts with and its limit, further on the higher the rank.
  const share = 0.25 + rankIndex(p.rank) * 0.1;
  const vit = mid(s.attributes.vitalita, share);
  const status = Object.fromEntries((i.status ?? []).map((k) => [k, { n: STARTS[k] ?? 1, got: 0 }]));
  return {
    id: i.id, side, team, name: p.nickname || s.full_name, species: s.full_name, types: s.types as PkType[], portrait: s.portrait, sprite: s.sprite, rank: p.rank, nature: p.nature, weight: s.weight_kg ?? 0,
    happiness: p.happiness, loyalty: p.loyalty, stats, moves: p.moves.filter((m) => book.moves[m]), ability: i.ability, held: i.held,
    hp: i.hp ?? stats.hp, max: stats.hp, will: i.will ?? willMax, will_max: willMax,
    guess: { defense: vit, special_defense: settings.special_defense === "percezione" ? mid(s.attributes.percezione, share) : vit, forza: mid(s.attributes.forza, share), speciale: mid(s.attributes.speciale, share), hp: s.hp + vit },
    init: 0, score: stats.initiative + (i.held ? (book.items[i.held]?.fx?.initiative ?? 0) : 0),
    acts: 0, done: false, hold: false, used: [], before: [], ever: [], last: null, times: {}, dodges: 0, clashed: false, reacted: 0, unready: 0,
    status, up: {}, down: {}, own: {}, stack: {}, blur: 0, marks: {}, disabled: null, torment: [], pain_off: 0, luck: false, fate: false, fated: false, lock: 0, boosted: null,
    shield: null, shields: { round: 0, streak: 0 }, charge: null, recharge: 0, frenzy: null, healed: 0, hurt: false, hurt_by: null, hits: [], missed: false, took: null, since: 0,
    once: [], count: {}, leftovers: 0, flinched: 0, yawn: 0, wish: 0, ...(i.gap ? { gap: i.gap } : {}),
  };
}

/** The one manoeuvre that hurts, for whoever has no moves of its own: any body can do it. */
export const SCUFFLE = "~scontro";
const scuffle = (): BookMove => {
  const m = { id: SCUFFLE, name: "Scontro", type: "normale" as PkType, category: "fisica", power: "0", accuracy: { text: "Destrezza + Rissa o Lancio", traits: ["destrezza"], skills: ["rissa", "lancio"] }, damage: "Forza + 0", effect: "Bersaglio Singolo." };
  const fx = { ...moveFx(m), neutral: true };
  return { ...m, fx, coverage: "automatica" };
};

function makeHuman(name: string, b: Body, side: Side, team: number): Mon {
  const stats = { attributes: { speciale: 0, ...b.attributes }, limits: {}, social: b.social, skills: b.skills, hp: b.max, hp_from: "vitalita", will: 0, initiative: b.initiative, defense: b.defense, special_defense: b.special_defense, evasion: b.evasion, clash: 0, move_limit: 0, targets: 1 } as unknown as PokemonStats;
  return {
    id: `trainer${team}`, side, team, name, species: "", types: [], portrait: null, sprite: null, rank: b.rank, nature: b.nature, weight: 60, happiness: 5, loyalty: 5, stats, moves: [SCUFFLE], ability: null, held: null,
    hp: b.hp, max: b.max, will: 0, will_max: 0, guess: { defense: 2, special_defense: 2, forza: 2, speciale: 0, hp: 6 },
    init: 0, score: b.initiative, acts: 0, done: false, hold: false, used: [], before: [], ever: [], last: null, times: {}, dodges: 0, clashed: false, reacted: 0, unready: 0,
    status: {}, up: {}, down: {}, own: {}, stack: {}, blur: 0, marks: {}, disabled: null, torment: [], pain_off: 0, luck: false, fate: false, fated: false, lock: 0, boosted: null,
    shield: null, shields: { round: 0, streak: 0 }, charge: null, recharge: 0, frenzy: null, healed: 0, hurt: false, hurt_by: null, hits: [], missed: false, took: null, since: 0,
    once: [], count: {}, leftovers: 0, flinched: 0, yawn: 0, wish: 0, human: true,
  };
}

/** Two with the same name are told apart: by a letter, or by whose they are. */
function tellApart(mons: Mon[], teams: Team[]) {
  for (const m of mons) if (!m.human) {
    const same = mons.filter((x) => !x.human && x.side === m.side && x.species === m.species && x.name.replace(/ ([A-Z]|di .+)$/, "") === m.name);
    if (same.length < 2) continue;
    const own = new Map<number, number>();
    const many = new Set(same.map((x) => x.team)).size > 1;
    for (const x of same) {
      const n = own.get(x.team) ?? 0;
      own.set(x.team, n + 1);
      const more = same.filter((y) => y.team === x.team).length > 1;
      x.name = `${x.name}${more ? ` ${String.fromCharCode(65 + n)}` : ""}${many ? ` di ${teams[x.team]!.name}` : ""}`;
    }
  }
}

/** What leaves with it when it goes back into its ball. */
function rest(m: Mon) {
  Object.assign(m, {
    up: {}, down: {}, own: {}, stack: {}, blur: 0, marks: {}, disabled: null, torment: [], lock: 0, boosted: null, shield: null, charge: null, frenzy: null, yawn: 0, wish: 0, took: null, ever: [], last: null, before: [], used: [], times: {},
    cover: undefined, spotted: undefined, guard: undefined, helped: undefined,
  });
  for (const s of ["confusione", "tentennamento", "infatuazione"] as const) delete m.status[s];
}

const STATUS_NAME: Record<Status, string> = {
  bruciatura: "scottato", paralisi: "paralizzato", congelamento: "congelato", veleno: "avvelenato", intossicazione: "intossicato", sonno: "addormentato", confusione: "confuso", tentennamento: "esitante", infatuazione: "infatuato",
};
export const WEATHER_NAME: Record<Weather, string> = { sole: "Sole Cocente", pioggia: "Pioggia", sabbia: "Tempesta di Sabbia", neve: "Neve", bufera: "Bufera" };
export const TERRAIN_NAME: Record<Terrain, string> = { erboso: "Campo Erboso", elettrico: "Campo Elettrico", psichico: "Campo Psichico", nebbioso: "Campo Nebbioso" };
const STAT_NAME: Partial<Record<Stat, string>> = { difesa_speciale: "Difesa Speciale" };
const statName = (s: Stat) => STAT_NAME[s] ?? label(s);
const and = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} e ${xs.at(-1)}`);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const cap = (n: number) => (n > 10 ? 10 : n < 1 ? 1 : n);

/** Aimed at those a move strikes: each of them has it. */
const HOSTILE = new Set<Op["op"]>(["trap", "block", "leech", "curse", "yawn", "seen", "taunt", "torment", "disable", "no_heal", "will", "item", "initiative", "ability", "hand_over"]);
/** What a move for friends gives to each of them. */
const HELPS = new Set<Op["op"]>(["boost", "blur", "status", "heal", "each_round", "cure", "types", "focus", "lock", "agile", "charge_type"]);

export class Engine {
  readonly events: Event[] = [];
  readonly b: Battle;
  constructor(b: Battle, readonly book: Book, private dice: Dice) {
    this.b = modern(b);
    book.moves[SCUFFLE] ??= scuffle();
  }

  static start(kind: Battle["kind"], input: TeamInput[], book: Book, settings: PokeroleSettings, dice: Dice, dark = 0, place: Place | null = null): Engine {
    const mons: Record<string, Mon> = {};
    const teams = input.map((t, i): Team => {
      const side = t.side ?? (i === 1 ? 1 : 0);
      for (const m of t.mons) mons[m.id] = makeMon(m, side, i, book, settings);
      const slots = t.slots ?? 1;
      return { name: t.name, side, trainer: t.trainer, active: t.mons.filter((m) => mons[m.id]!.hp > 0).slice(0, slots).map((m) => m.id), slots, acts: 0, swaps: 0, moved: false, next: {}, flee: false, bag: t.bag ?? [] };
    });
    for (const [i, t] of input.entries()) if (t.trainer?.body) {
      const h = makeHuman(t.name, t.trainer.body, teams[i]!.side, i);
      mons[h.id] = h;
      if (t.inside && kind === "wild" && h.hp > 0) teams[i]!.active.push(h.id);
    }
    tellApart(Object.values(mons), teams);
    const e = new Engine({ ...(place && (place.cover || place.challenges.length) ? { place } : {}), kind, settings, round: 0, turn: 0, sides: [{ hazards: {}, screens: {} }, { hazards: {}, screens: {} }], teams, mons, last: null, weather: null, terrain: null, mute: {}, tasks: [{ t: "start" }], ask: null, over: null, ...(dark ? { dark } : {}) }, book, dice);
    e.run();
    return e;
  }

  // ---------- small helpers ----------

  private say(kind: Event["kind"], text: string, more: Partial<Event> = {}) {
    this.events.push({ round: this.b.round, kind, text, ...more });
  }
  mon(id: string): Mon {
    return this.b.mons[id]!;
  }
  /** Everyone in the field on one side, team by team. */
  field(side: Side): Mon[] {
    return this.b.teams.filter((t) => t.side === side).flatMap((t) => t.active.map((id) => this.mon(id)));
  }
  /** The first of them. */
  active(side: Side): Mon | null {
    return this.field(side)[0] ?? null;
  }
  foes(m: Mon): Mon[] {
    return this.field(other(m.side));
  }
  friends(m: Mon): Mon[] {
    return this.field(m.side).filter((x) => x.id !== m.id);
  }
  foeOf(m: Mon): Mon | null {
    return this.foes(m)[0] ?? null;
  }
  team(m: Mon): Team {
    return this.b.teams[m.team]!;
  }
  /** The trainer of a team, when in the field. */
  human(team: number): Mon | null {
    return this.b.teams[team]!.active.map((id) => this.mon(id)).find((m) => m.human) ?? null;
  }
  /** Out there, with nothing in front: orders, and everything else, cost actions. */
  private exposed(team: number): Mon | null {
    const h = this.human(team);
    return h && h.cover?.level !== 4 ? h : null;
  }
  /** Actions of a trainer this round: their own, when in the field. */
  private spent(team: number): number {
    return this.human(team)?.acts ?? this.b.teams[team]!.acts;
  }
  private spend(team: number, n = 1) {
    const h = this.human(team);
    if (h) h.acts += n;
    else this.b.teams[team]!.acts += n;
  }
  is(c: Challenge) {
    return !!this.b.place?.challenges.includes(c);
  }
  private flying(m: Mon) {
    return m.types.includes("volante") || !!m.marks.ground_free;
  }
  /** Still in the battle: in the field or on the bench. People do not count: without Pokémon it is lost. */
  private standing(m: Mon) {
    return m.hp > 0 && !m.human && !m.gone && !this.team(m).gone;
  }
  private stands(side: Side) {
    return Object.values(this.b.mons).some((m) => m.side === side && this.standing(m));
  }
  /** Its name, and whose it is when it is not the player's. */
  who(m: Mon) {
    return m.side === 0 || m.human ? m.name : `${m.name} ${this.b.kind === "wild" ? "selvatico" : "avversario"}`;
  }
  private push(...tasks: Task[]) {
    // The first given is the first done.
    this.b.tasks.push(...tasks.reverse());
  }
  passives(m: Mon): Passive[] {
    const out: Passive[] = [];
    const a = m.ability && !m.marks.no_ability ? this.book.abilities[m.ability]?.fx : null;
    if (a) out.push(a);
    const i = m.held ? this.book.items[m.held]?.fx : null;
    if (i) out.push(i);
    return out;
  }
  private has(m: Mon, k: keyof Passive) {
    return this.passives(m).some((p) => p[k]);
  }
  private sum(m: Mon, k: "low" | "low_dice" | "multi_accuracy" | "chance" | "blurred" | "strong_plus") {
    return this.passives(m).reduce((n, p) => n + (p[k] ?? 0), 0);
  }
  weather(m?: Mon): Weather | null {
    if (m && this.passives(m).some((p) => p.immune_weather === "tutti")) return null;
    return this.b.weather?.kind ?? null;
  }
  private abilityName(m: Mon) {
    return m.ability ? (this.book.abilities[m.ability]?.name ?? "") : "";
  }

  // ---------- numbers ----------

  value(m: Mon, stat: Stat): number {
    const base = stat === "difesa" ? m.stats.defense : stat === "difesa_speciale" ? m.stats.special_defense : stat === "precisione" ? 0 : (m.stats.attributes[stat] ?? 0);
    let add = (m.up[stat] ?? 0) - (m.down[stat] ?? 0) + (m.own[stat] ?? 0);
    const w = this.weather(m);
    let best = 0;
    for (const p of this.passives(m)) {
      for (const x of p.boost ?? []) {
        if (!x.stats.includes(stat)) continue;
        if ((x.weather && w && x.weather.includes(w)) || (x.status && this.ailing(m))) best = Math.max(best, x.by);
      }
    }
    add += best;
    if (stat === "destrezza" && this.is("fango") && !this.flying(m)) add--;
    if (w === "sabbia" && stat === "difesa_speciale" && m.types.includes("roccia")) add++;
    if (w === "neve" && stat === "difesa" && m.types.includes("ghiaccio")) add++;
    if (stat === "precisione") return add;
    // Changes stop at 10 and at 1; who was already over 10 stays there.
    const n = add > 0 ? Math.max(base, cap(base + add)) : cap(base + add);
    return stat === "destrezza" && m.status.paralisi ? Math.max(0, n - 2) : n;
  }
  private attributes(m: Mon) {
    return Object.fromEntries(ATTRIBUTES.map((a) => [a, this.value(m, a)]));
  }
  private ailing(m: Mon) {
    return (["bruciatura", "paralisi", "congelamento", "veleno", "intossicazione", "sonno"] as const).some((s) => m.status[s]);
  }

  /** Successes taken away by pain. */
  pain(m: Mon): number {
    const p = m.hp <= 1 ? 3 : m.hp <= Math.floor(m.max / 2) ? 1 : 0;
    return Math.max(0, p - m.pain_off);
  }
  /** Taken away from every roll of its actions. */
  private troubles(m: Mon): number {
    const r = rankIndex(m.rank);
    const confused = m.status.confusione && !m.marks.clear_head ? (r >= rankIndex("maestro") ? 3 : r >= rankIndex("avanzato") ? 2 : 1) : 0;
    return confused + (m.marks.curse ? 1 : 0);
  }

  /** The accuracy roll of a move: dice, and successes that go away. */
  aim(m: Mon, move: BookMove, at?: Mon[]): { dice: number; minus: number } | null {
    const base = moveDice(this.entry(move), { ...m.stats, attributes: this.attributes(m) } as PokemonStats, m.rank, m.types).accuracy;
    if (base === null) return null;
    let dice = base + this.value(m, "precisione");
    if (move.fx.repeat > 1) dice += this.sum(m, "multi_accuracy");
    const aimed = at ?? this.foes(m).slice(0, 1);
    const physical = move.category.startsWith("fisica");
    let low = move.fx.low + (physical ? this.sum(m, "low") : 0);
    if (low > 0) dice += this.sum(m, "low_dice");
    // One roll for everyone: who is hard to see hides only itself.
    if (aimed.length && move.fx.target === "foe") low += Math.min(...aimed.map((x) => this.sum(x, "blurred")));
    if (move.fx.target === "foe" && this.is("nebbia")) low++;
    if (move.fx.shield) low += 2 * this.streak(m);
    const pinch = this.passives(m).some((p) => p.pinch === move.type);
    const blur = this.has(m, "no_blur") ? 0 : m.blur;
    return { dice: Math.max(1, dice), minus: low + blur + (pinch ? 0 : this.pain(m)) + this.troubles(m) };
  }
  private entry(m: BookMove): MoveEntry {
    return m as unknown as MoveEntry;
  }
  /** Rounds in a row it has already shielded itself. */
  private streak(m: Mon) {
    return m.shields.round === this.b.round - 1 ? m.shields.streak : 0;
  }

  typeOf(m: Mon, move: BookMove): PkType {
    if (move.fx.tags.includes("meteo")) return ({ sole: "fuoco", pioggia: "acqua", sabbia: "roccia", neve: "ghiaccio", bufera: "ghiaccio" } as const)[this.weather(m) ?? ("" as Weather)] ?? move.type;
    return move.type;
  }

  /**
   * How a move's type hits: -2..2, or null for nothing at all. `seen`: only by what can be seen, that is
   * without the target's ability until it has shown itself.
   */
  against(user: Mon, target: Mon, move: BookMove, o: { seen?: boolean } = {}): number | null {
    const fx = move.fx;
    if (fx.neutral) return 0;
    const type = this.typeOf(user, move);
    if ((!o.seen || target.once.includes("known")) && this.passives(target).some((p) => p.immune?.includes(type) || (p.immune_tags && fx.tags.some((t) => p.immune_tags!.includes(t))))) return null;
    if (type === "terra" && target.marks.ground_free) return null;
    if (fx.tags.includes("polvere") && target.types.includes("erba")) return null;
    let eff = effectiveness(type, target.types);
    if (eff === null) {
      const bare = target.types.filter((t) => effectiveness(type, [t]) !== null);
      const ghost = target.types.includes("spettro") && (this.has(user, "ghosts") || target.marks.unveiled);
      const ground = type === "terra" && target.marks.grounded;
      if (!ghost && !ground) return null;
      eff = bare.length ? effectiveness(type, bare)! : 0;
    }
    if (fx.super_on.some((t) => target.types.includes(t))) eff = Math.max(1, eff + 1);
    if (fx.always_super) eff = Math.max(1, eff);
    if (eff > 0 && this.b.mute[type]) eff = 0;
    return eff;
  }

  private rankDice(r: Rank) {
    return [1, 2, 4, 6, 8, 10, 10, 10][rankIndex(r)]!;
  }

  /** The damage roll; `fixed` when there is nothing to roll. `guess`: the defence anyone could suppose, for the opponent. */
  damageDice(user: Mon, target: Mon, move: BookMove, crit: boolean, o: { guess?: boolean; last?: boolean } = {}): { dice: number; fixed: number | null } | null {
    const fx = move.fx;
    if (fx.fixed !== null) return { dice: 0, fixed: fx.fixed };
    const physical = move.category.startsWith("fisica");
    const type = this.typeOf(user, move);
    let n: number;
    if (fx.dice) {
      if (fx.dice === "rank") n = this.rankDice(user.rank);
      else if (fx.dice === "half_left") n = Math.min(10, Math.floor((o.guess ? Math.round((target.hp / target.max) * target.guess.hp) : target.hp) / 2));
      else if (fx.dice === "difference") n = Math.min(10, Math.max(0, (o.guess ? target.guess.hp : target.max) - user.hp));
      else {
        const t = user.took;
        if (!t || (fx.dice === "last_physical" && t.category !== "fisica") || (fx.dice === "last_special" && t.category !== "speciale")) return null;
        n = t.dice + 2;
      }
    } else {
      const base = moveDice({ ...this.entry(move), type }, { ...user.stats, attributes: this.attributes(user) } as PokemonStats, user.rank, user.types);
      if (base.damage === null) return null;
      n = base.damage;
      if (this.b.mute[type]) n -= Number.parseInt(move.power, 10) || 0;
    }
    if (move.category === "supporto") return null;

    for (const x of fx.bonus) {
      const times = this.times(x.when, user, target, move, !!o.last);
      if (x.when === "bare_hands") n -= times * x.dice;
      else n += Math.min(x.max ?? 99, times * x.dice);
    }
    if (fx.tags.includes("curl") && user.marks.curled) n++;
    const stab = user.types.includes(type);
    for (const p of this.passives(user)) {
      for (const d of p.dice ?? []) {
        const ok = (!d.types || d.types.includes(type)) && (!d.tags || d.tags.some((t) => fx.tags.includes(t))) && (!d.power || (Number.parseInt(move.power, 10) || 99) <= d.power) && (!d.stab || stab)
          && (!d.recoil || fx.recoil) && (!d.contact || this.contact(move)) && (!d.physical || physical) && (!d.weather || this.weather(user) === d.weather) && (!d.multi || fx.repeat > 1);
        if (ok) n += d.by;
      }
      if (p.pinch === type && user.hp <= Math.floor(user.max / 2)) n += 2;
    }
    if (user.marks[`fired_${type}`]) n++;
    if (user.boosted?.type === type) n += user.boosted.dice;
    const w = this.weather(user);
    if ((w === "sole" && type === "fuoco") || (w === "pioggia" && type === "acqua") || (w === "neve" && type === "ghiaccio")) n++;
    const t = this.b.terrain?.kind;
    if ((t === "erboso" && type === "erba") || (t === "elettrico" && type === "elettro") || (t === "psichico" && type === "psico")) n++;
    if (t === "nebbioso" && type === "drago") n -= Number.parseInt(move.power, 10) || 0;
    if (type === "elettro" && this.is("scariche")) n++;
    if (target.cover && target.cover.level < 4 && !fx.ignore_shield && !fx.ignore_defence) n -= target.cover.level;
    if (crit) n += this.passives(user).find((p) => p.crit_dice)?.crit_dice ?? 2;
    if (!fx.ignore_defence) {
      const by = physical || fx.uses_defence ? "difesa" : "difesa_speciale";
      n -= o.guess ? cap(target.guess[by === "difesa" ? "defense" : "special_defense"] + (target.up[by] ?? 0) - (target.down[by] ?? 0)) : this.value(target, by);
    }
    return { dice: Math.max(1, n), fixed: null };
  }

  private times(when: MoveFx["bonus"][number]["when"], u: Mon, t: Mon, move: BookMove, last: boolean): number {
    const more = (a: number, b: number) => Math.max(0, a - b);
    const ups = (m: Mon) => Object.values(m.up).reduce((a, x) => a + x, 0) + Object.values(m.own).reduce((a, x) => a + Math.max(0, x), 0);
    switch (when) {
      case "lost_hp": return u.max - u.hp;
      case "hit_it": return Number(u.hits.includes(t.id));
      case "hit_by_it": return Number(u.hurt_by === t.id);
      case "hurt": return Number(u.hurt);
      case "status": return Number(Object.keys(t.status).length > 0);
      case "poisoned": return Number(!!t.status.veleno || !!t.status.intossicazione);
      case "paralysed": return Number(!!t.status.paralisi);
      case "asleep": return Number(!!t.status.sonno);
      case "half": return Number(t.hp <= Math.floor(t.max / 2));
      case "faster": return more(this.value(u, "destrezza"), this.value(t, "destrezza"));
      case "slower": return more(this.value(t, "destrezza"), this.value(u, "destrezza"));
      case "weather": return Number(!!this.b.weather);
      case "snow": return Number(this.b.weather?.kind === "neve");
      case "holds": return Number(!!t.held);
      case "bare_hands": return Number(!!u.held);
      case "own_status": return Number(this.ailing(u));
      case "boosts": return ups(u);
      case "their_boosts": return ups(t);
      case "screen": return Number(!!this.b.sides[t.side].screens.fisica || !!this.b.sides[t.side].screens.speciale);
      case "happiness": return u.happiness;
      case "missed": return Number(u.missed);
      case "repeat": return more(u.times[move.id] ?? 0, 1);
      case "heavier": return Math.floor(more(u.weight, t.weight) / 50);
      case "heavy": return Math.floor(t.weight / 50);
      case "last_hit": return Number(last);
    }
  }

  /** Touches the target: physical, and not from afar. */
  contact(move: BookMove) {
    return move.category.startsWith("fisica") && !move.fx.ranged;
  }

  // ---------- rolls ----------

  /** A roll of an action: successes left after what takes them away, and what remains certain. */
  private roll(m: Mon, dice: number, minus: number, sure = 0): { rolled: number[]; net: number } {
    const rolled = this.dice.dice(dice);
    if (m.luck) {
      const i = rolled.findIndex((x) => x < 4);
      if (i >= 0) rolled[i] = this.dice.dice(1)[0]!;
    }
    let net = Math.max(0, rolled.filter((x) => x >= 4).length - minus) + sure;
    if (m.fate) {
      net++;
      m.fate = false;
    }
    return { rolled, net };
  }
  private lucky(n: number): { hit: boolean; rolled: number[] } {
    const rolled = this.dice.dice(n);
    return { hit: rolled.includes(6), rolled };
  }

  // ---------- the loop ----------

  /** `team`: whose choice it is. */
  choose(team: number, c: Choice) {
    const a = this.b.ask;
    if (!a || a.team !== team) throw new Error("bad_request: non tocca a te scegliere");
    const o = a.options.find((x) =>
      x.type === c.type && (!("move" in x) || x.move === c.move) && (!("to" in x) || (x.to === c.to && x.when === (c.when ?? "now"))) && (x.type !== "step" || x.way === (c.way ?? x.way)) && (!("item" in x) || (x.item === c.item && (!("targets" in x) || x.targets.includes(c.target ?? "")))) && (x.type !== "will" || x.use === c.use));
    if (!o) throw new Error("bad_request: questa scelta non è possibile adesso");
    if ((o.type === "help" || o.type === "guard") && !o.targets.includes(c.target ?? "")) throw new Error("bad_request: scegli un compagno");
    if (o.type === "ball" && c.target !== undefined && !(o.foes ?? []).some((f) => f.id === c.target) && this.active(1)?.id !== c.target) throw new Error("bad_request: questo bersaglio non è possibile");
    if ("why" in o && o.why) throw new Error(`bad_request: ${o.why}`);
    if (o.type === "move" && c.at) {
      if (!Array.isArray(c.at) || c.at.some((id) => !(o.targets ?? []).some((t) => t.id === id) && this.foeOf(this.mon(a.mon!))?.id !== id)) throw new Error("bad_request: questo bersaglio non è possibile");
      if (o.max && new Set(c.at).size > o.max) throw new Error(`bad_request: al massimo ${o.max} bersagli`);
    }
    if (o.type === "will") {
      this.spendWill(this.mon(a.mon!), o.use);
      this.again(a);
      return;
    }
    this.b.ask = null;
    const m = a.mon ? this.mon(a.mon) : null;
    if (a.kind === "act") this.act(m!, o, c, !!a.unruly);
    else if (a.kind === "react") this.react(m!, o, c);
    else if (a.kind === "late") {
      if (o.type === "move") {
        m!.reacted = this.b.turn;
        this.push({ t: "roll", play: this.play(m!, o.move, { level: this.lateLevel(m!, this.book.moves[o.move]!), late: true, to: a.play!.by, at: this.aimed(m!, this.book.moves[o.move]!, c.at ?? [a.play!.by]) }) });
      }
    } else if (o.type === "switch") this.sent(team, o.to);
    this.run();
  }

  /** The same question, after something small changed. */
  private again(a: Ask) {
    if (a.kind === "act") this.askAct(this.mon(a.mon!));
    else if (a.kind === "react") {
      const t = this.answered();
      if (t) this.askReact(t.play, a.mon!);
    } else if (a.kind === "late" && a.play) this.askLate(a.play.by, a.play.move, a.play.level, undefined, a.mon!);
  }

  private spendWill(m: Mon, use: "pain" | "luck" | "fate") {
    m.will--;
    if (use === "pain") m.pain_off++;
    else if (use === "luck") m.luck = true;
    else {
      m.fate = true;
      m.fated = true;
    }
    this.say("info", `${this.who(m)} spende 1 punto Volontà: ${{ pain: "resiste al dolore", luck: "tenta la sorte, un dado fallito si ritira in ogni prova del round", fate: "sfida il destino, un successo sicuro nella prossima prova" }[use]}.`, { side: m.side, mon: m.id });
  }

  private run() {
    let guard = 0;
    while (!this.b.ask && !this.b.over) {
      const t = this.b.tasks.pop();
      if (!t) throw new Error("engine: no task left");
      if (++guard > 5_000) throw new Error("engine: endless battle");
      this.do(t);
    }
  }

  private do(t: Task) {
    switch (t.t) {
      case "start": return this.begin();
      case "round": return this.newRound();
      case "next": return this.nextTurn();
      case "turn": return this.turn(this.mon(t.mon));
      case "roll": return this.rollPlay(t.play);
      case "react": return this.askReact(t.play, t.mon);
      case "resolve": return this.resolve(t.play);
      case "late": return this.askLate(t.by, t.move, t.level, t.at, t.mon);
      case "end": return this.endRound();
      case "after_end": return this.afterEnd();
      case "send": return this.askSend(t.team, t.how, t.from);
    }
  }

  // ---------- rounds and turns ----------

  private begin() {
    const [ours, theirs] = [this.field(0), this.field(1)];
    if (!ours.length || !theirs.length) {
      this.finish(ours.length ? 0 : theirs.length ? 1 : null, "non c'è nessuno in grado di lottare");
      return;
    }
    const names = (side: Side) => and(this.b.teams.filter((t) => t.side === side).map((t) => t.name));
    const [us, them] = [and(ours.map((m) => m.name)), and(theirs.map((m) => m.name))];
    this.say("info", this.b.kind === "wild"
      ? `${them} ${theirs.length > 1 ? "selvatici sbarrano" : "selvatico sbarra"} la strada: ${ours.length > 1 ? "entrano" : "entra"} in campo ${us}.`
      : `${names(1)} ${this.b.teams.filter((t) => t.side === 1).length > 1 ? "sfidano" : "sfida"} ${names(0)}.`);
    this.push({ t: "round" });
    const all = [...ours, ...theirs];
    for (const m of all) this.enter(m, 1);
    this.initiative(...all);
    for (const m of all) if (m.hp > 0) this.entered(m);
  }

  private initiative(...mons: Mon[]) {
    for (const m of mons) {
      const [d] = this.dice.dice(1);
      m.init = d! + m.score;
      this.say("roll", `Iniziativa di ${this.who(m)}: ${d} + ${m.score} = ${m.init}.`, { dice: [d!], side: m.side, mon: m.id });
    }
  }

  /** Those who fight, in order: higher initiative first, then the higher score, then chance decided once and for all. */
  order(): Mon[] {
    return ([0, 1] as Side[]).flatMap((s) => this.field(s)).sort(this.before);
  }
  private before = (x: Mon, y: Mon) =>
    (y.marks.slow ? 0 : 1) - (x.marks.slow ? 0 : 1) || y.init - x.init || y.score - x.score || x.side - y.side || x.team - y.team || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0);

  private newRound() {
    const b = this.b;
    if (b.round >= MAX_ROUNDS) {
      this.finish(null, `dopo ${MAX_ROUNDS} round nessuno ha vinto`);
      return;
    }
    // An empty place is filled first.
    for (const [i, t] of b.teams.entries()) {
      if (!t.gone && t.active.filter((id) => !this.mon(id).human).length < t.slots && this.bench(i).length) {
        this.push({ t: "send", team: i, how: "round", from: null }, { t: "round" });
        return;
      }
    }
    for (const [i, t] of b.teams.entries()) if (t.step === "in" && !t.gone) {
      const h = Object.values(b.mons).find((m) => m.human && m.team === i);
      delete t.step;
      if (!h || h.hp <= 0 || t.active.includes(h.id)) continue;
      t.active.push(h.id);
      h.since = b.round + 1;
      this.say("enter", `${t.name} scende in campo accanto ai suoi Pokémon.`, { side: t.side, mon: h.id });
      this.initiative(h);
    }
    b.round++;
    b.last = null;
    this.say("round", `Round ${b.round}`);
    for (const t of b.teams) Object.assign(t, { acts: 0, swaps: 0, moved: false, flee: false, next: {} });
    for (const m of Object.values(b.mons)) {
      Object.assign(m, { acts: 0, done: false, hold: false, before: m.used, used: [], times: {}, dodges: 0, clashed: false, luck: false, fate: false, fated: false, shield: null, healed: 0, hurt: false, hurt_by: null, hits: [], flinched: 0 });
      delete m.marks.clear_head;
      delete m.marks.rage;
    }
    this.push({ t: "next" });
    for (const m of this.order()) {
      if (m.wish) {
        const n = m.wish;
        m.wish = 0;
        this.heal(m, n, n > HEAL_CAP ? 5 : HEAL_CAP);
      }
      if (m.yawn && --m.yawn === 0) this.afflict(m, "sonno", 0, null);
      if (m.status.confusione) {
        const r = this.roll(m, this.value(m, "percezione"), this.troubles(m) + this.pain(m));
        if (r.net >= 2) m.marks.clear_head = 1;
        this.say("roll", `${this.who(m)} è confuso. Percezione: ${plural(r.net, "successo", "successi")} su 2: ${r.net >= 2 ? "per questo round agisce normalmente" : "le sue prove perdono successi"}.`, { dice: r.rolled, side: m.side, mon: m.id });
      }
    }
  }

  private nextTurn() {
    const b = this.b;
    if (!this.active(0) || !this.active(1)) return this.push({ t: "end" });
    const order = this.order();
    const free = order.filter((m) => !this.out(m));
    // Everyone has finished, or is waiting for the other: the round is over.
    if (!free.length || free.every((m) => m.hold)) return this.push({ t: "end" });
    // The one after who played last, who may have fallen since.
    const last = b.last === null ? null : this.mon(b.last);
    const at = last ? order.filter((m) => m.id === last.id || this.before(m, last) < 0).length - 1 : -1;
    const next = [...order.slice(at + 1), ...order.slice(0, at + 1)].find((m) => !this.out(m))!;
    b.last = next.id;
    b.turn++;
    this.push({ t: "turn", mon: next.id }, { t: "next" });
  }
  private out(m: Mon) {
    return m.done || m.acts >= MAX_ACTIONS || m.hp <= 0;
  }

  private turn(m: Mon) {
    if (m.status.tentennamento) {
      delete m.status.tentennamento;
      m.acts++;
      this.say("status", `${this.who(m)} tentenna e perde l'azione.`, { side: m.side, mon: m.id });
      return;
    }
    if (m.recharge > 0) {
      m.recharge--;
      m.acts++;
      this.say("info", `${this.who(m)} riprende fiato: spende l'azione ${m.acts} per ricaricarsi.`, { side: m.side, mon: m.id });
      return;
    }
    if (m.status.sonno && !m.moves.some((id) => this.book.moves[id]!.fx.asleep && this.usable(m, this.book.moves[id]!) === null)) return this.wake(m);
    if (m.charge) {
      const c = m.charge;
      m.acts++;
      m.hold = false;
      m.charge = null;
      const play = this.play(m, c.move, { net: c.net, crit: c.crit, charged: true, at: this.aimed(m, this.book.moves[c.move]!, c.at) });
      this.say("info", `${this.who(m)} scatena ${this.book.moves[c.move]!.name}.`, { side: m.side, mon: m.id });
      this.push({ t: "react", play }, { t: "resolve", play }, { t: "late", by: m.id, move: c.move, level: 0 });
      return;
    }
    this.askAct(m);
  }

  private wake(m: Mon) {
    m.acts++;
    const s = m.status.sonno!;
    const r = this.roll(m, this.value(m, "percezione"), this.pain(m) + this.troubles(m));
    s.got += r.net;
    const up = s.got >= 5;
    this.say("roll", `${this.who(m)} dorme. Percezione: ${plural(r.net, "successo", "successi")}, in tutto ${s.got} su 5${up ? ": si sveglia" : ""}.`, { dice: r.rolled, side: m.side, mon: m.id });
    if (up) delete m.status.sonno;
  }

  /**
   * One stronger than its trainer (rulebook p. 115): with a rank of difference its loyalty decides, round by round,
   * whether it listens; with two it never does. Rolled the first time it matters in the round.
   */
  private listens(m: Mon): boolean {
    if (m.human) return true;
    if (this.exposed(m.team) && this.spent(m.team) >= MAX_ACTIONS) return false;
    const led = this.team(m).trainer ? this.team(m).active.filter((id) => !this.mon(id).human).length : 0;
    // Three or more under the same voice: each has to make out its own order (rulebook p. 70).
    if (led > 2 && m.heard?.round !== this.b.round && (!m.gap || m.gap === 1)) {
      const r = this.roll(m, this.value(m, "percezione"), 0);
      this.say("roll", `${this.who(m)} cerca di capire l'ordine tra ${led} Pokémon. Percezione: ${plural(r.net, "successo", "successi")} su ${led}${r.net >= led ? "" : ": fa di testa sua"}.`, { dice: r.rolled, side: m.side, mon: m.id });
      if (r.net < led || !m.gap) m.heard = { round: this.b.round, listens: r.net >= led };
    }
    if (!m.gap) return m.heard?.round === this.b.round ? m.heard.listens : true;
    if (m.heard?.round !== this.b.round) {
      const first = !m.heard;
      const trainer = this.team(m).name;
      const rolled = m.gap === 1 && m.loyalty >= OBEYS ? this.dice.dice(m.loyalty) : [];
      const n = rolled.filter((x) => x >= 4).length;
      m.heard = { round: this.b.round, listens: n >= OBEYS };
      if (rolled.length) this.say("roll", `${this.who(m)}, Lealtà: ${plural(n, "successo", "successi")} su ${OBEYS}: ${n >= OBEYS ? `per questo round ascolta ${trainer}` : `non ascolta ${trainer} e fa di testa sua`}.`, { dice: rolled, side: m.side, mon: m.id });
      else if (first) this.say("info", `${this.who(m)} non si fida di ${trainer} e fa di testa sua.`, { side: m.side, mon: m.id });
    }
    return m.heard.listens;
  }

  // ---------- choices of a turn ----------

  /** Most targets a move may have, by the rank of who uses it (rulebook p. 73). */
  reach(m: Mon) {
    return RANK_POINTS[m.rank].targets;
  }
  /** Those a move could be aimed at: the enemies first. */
  candidates(m: Mon, move: BookMove): Mon[] {
    const fx = move.fx;
    if (fx.target === "field") return [];
    if (fx.target === "self") return fx.many === "party" || fx.or_ally ? [m, ...this.friends(m)] : [];
    if (fx.target === "ally") return this.friends(m);
    // A blow may be aimed at a friend, too: seldom wise, sometimes useful.
    return fx.many === "random" || fx.many === "foes" ? this.foes(m) : [...this.foes(m), ...this.friends(m)];
  }
  /** Who it is aimed at in the end. `at`: what was asked for. */
  private aimed(m: Mon, move: BookMove, at: string[] = []): string[] {
    const fx = move.fx;
    const can = this.candidates(m, move);
    if (!can.length) return [];
    if (fx.many === "random") return [(can.length > 1 ? can[this.dice.pick(can.length)]! : can[0]!).id];
    const max = fx.many || fx.area ? this.reach(m) : 1;
    const asked = fx.area ? [] : can.filter((x) => at.includes(x.id));
    return (asked.length ? asked : fx.target === "foe" && !fx.area ? can.filter((x) => x.side !== m.side) : can).slice(0, max).map((x) => x.id);
  }

  /** Why a move cannot be used now; null = it can. */
  usable(m: Mon, move: BookMove): string | null {
    const fx = move.fx;
    const foe = this.foeOf(m);
    if (!move.accuracy.traits?.length || !move.accuracy.skills?.length) return "la sua precisione si decide a voce: non è ancora automatica";
    if (move.coverage === "manuale") return "il suo effetto non è ancora automatico";
    if (fx.target === "ally" && !this.friends(m).length) return "serve un alleato in campo";
    if (fx.only_reaction) return "solo come risposta a un attacco";
    if (fx.asleep !== !!m.status.sonno) return fx.asleep ? "solo mentre dorme" : "sta dormendo";
    const again = m.frenzy?.move === move.id && m.frenzy.n < 3;
    const n = m.used.filter((x) => x === move.id).length;
    if (n >= fx.again && !again) return m.frenzy?.move === move.id ? "la frenesia dura al massimo tre volte" : "già usata in questo round";
    if (m.disabled === move.id) return "è inibita";
    if (m.marks.taunt && move.category === "supporto") return "provocato: niente mosse di supporto";
    if (m.marks.torment && m.torment.includes(move.id)) return "non può ripetere le mosse del round scorso";
    if (fx.first_round && m.since < this.b.round) return "solo nel primo round in campo";
    if (fx.needs && !m.ever.some((id) => this.book.moves[id]?.name === fx.needs)) return `prima serve ${fx.needs}`;
    if (fx.shield && m.used.some((id) => this.book.moves[id]?.fx.shield)) return "una sola protezione per round";
    if (fx.effects.some((e) => e.op === "item" && e.what === "give") && (!m.held || (foe && this.foes(m).every((x) => x.held)))) return "serve uno strumento da dare a chi non ne ha";
    if (foe && fx.dice?.startsWith("last") && this.damageDice(m, foe, move, false) === null) return "prima deve subire una mossa adatta";
    if (fx.dice === "difference" && foe && this.foes(m).every((x) => x.max <= m.hp)) return "ha troppi PS perché funzioni";
    const me = this.team(m);
    if (move.category === "supporto" && fx.effects.length && fx.effects.every((e) => e.op === "switch")) {
      const who = fx.effects.some((e) => e.op === "switch" && e.who === "self") ? m : foe;
      if (me.moved) return "un solo cambio con le mosse per round";
      if (who && !(who !== m && this.b.kind === "wild") && !this.bench(who.team).length) return "non c'è nessuno con cui fare il cambio";
    }
    return null;
  }

  private option(m: Mon, move: BookMove, level?: number): Extract<Option, { type: "move" }> {
    const why = this.usable(m, move);
    const a = this.aim(m, move);
    const on = (t: Mon): Aim => {
      const d = move.category !== "supporto" && t.id !== m.id ? this.damageDice(m, t, move, false, { guess: true }) : null;
      return { id: t.id, damage: d ? (d.fixed ?? d.dice) : null, eff: d ? this.against(m, t, move, { seen: true }) : 0, ...(t.side === m.side ? { ally: true } : {}) };
    };
    const can = this.candidates(m, move);
    const foe = this.foeOf(m);
    const first = foe && on(foe);
    return {
      type: "move", move: move.id, dice: a ? a.dice + (m.helped ?? 0) : 0, minus: a?.minus ?? 0, need: m.acts + 1, damage: first?.damage ?? null, eff: first ? first.eff : 0,
      hits: Math.min(move.fx.repeat, MAX_ACTIONS - m.acts), coverage: move.coverage, ...(level ? { level } : {}), ...(why ? { why } : {}),
      ...(can.length > 1 ? { targets: can.map(on), max: move.fx.many === "random" ? 1 : move.fx.many || move.fx.area ? this.reach(m) : 1 } : {}),
    };
  }

  private wills(m: Mon): Option[] {
    if (m.will < 1) return [];
    const out: Option[] = [];
    if (this.pain(m) > 0 && m.pain_off < 3) out.push({ type: "will", use: "pain" });
    if (!m.luck && !m.fated) out.push({ type: "will", use: "luck" });
    if (!m.fate && !m.luck) out.push({ type: "will", use: "fate" });
    return out;
  }
  /** Those of a team that could go in. */
  bench(team: number): Mon[] {
    return Object.values(this.b.mons).filter((x) => x.team === team && this.standing(x) && !this.b.teams[team]!.active.includes(x.id));
  }
  private blocked(m: Mon) {
    if (this.has(m, "free") || m.types.includes("spettro") || this.is("cimitero")) return false;
    return !!(m.marks.block || m.marks.trap) || (this.is("fango") && !this.flying(m) && !m.human);
  }

  private askAct(m: Mon) {
    const team = this.team(m);
    const options: Option[] = [];
    if (m.status.congelamento) {
      // Locked in the ice: the only thing to do is to break it.
      for (const id of m.moves) {
        const move = this.book.moves[id]!;
        const d = move.category === "supporto" ? null : this.iceDice(m, move);
        if (d !== null && this.usable(m, move) === null) options.push({ type: "ice", move: id, dice: d });
      }
    } else {
      for (const id of m.moves) options.push(this.option(m, this.book.moves[id]!));
      if (m.status.bruciatura) options.push({ type: "flames", dice: Math.max(1, this.value(m, "destrezza") + (m.stats.skills.atletica ?? 0)), need: [4, 6, 8][m.status.bruciatura.n - 1]! - m.status.bruciatura.got });
      options.push({ type: "hold" });
    }
    options.push({ type: "finish" });
    const human = this.human(m.team);
    const spent = this.spent(m.team);
    const wild = this.b.kind === "wild";
    if (!m.status.congelamento) options.push(...this.manoeuvres(m));
    if (team.trainer) {
      const why = this.blocked(m) ? "è bloccato in campo" : undefined;
      if (!m.human) {
        // In the field calling back and sending in are two actions; from their area the first swap is free.
        const costs = !!human || team.swaps >= 2;
        const promised = Object.values(team.next);
        for (const x of this.bench(m.team).filter((y) => !promised.includes(y.id))) {
          if (!costs || spent + (human ? 2 : 1) <= MAX_ACTIONS) options.push({ type: "switch", to: x.id, when: "now", ...(costs ? { costs } : {}), ...(why ? { why } : {}) });
          options.push({ type: "switch", to: x.id, when: "end", ...(why ? { why } : {}) });
        }
      }
      // In the field they do it on their own turn.
      if (spent < MAX_ACTIONS && (!human || m.human)) {
        if (!this.is("prova")) options.push(...this.items(m));
        options.push(...this.balls(m.team));
      }
      if (wild && !human && !team.step && Object.values(this.b.mons).some((x) => x.human && x.team === m.team && x.hp > 0)) options.push({ type: "step", way: "in" });
      if (m.human && team.step !== "out") options.push({ type: "step", way: "out" });
      if (wild) options.push({ type: "flee", ...(why ? { why } : {}) });
      options.push({ type: "leave" });
    }
    else if (wild && !this.blocked(m)) options.push({ type: "flee" });
    options.push(...this.wills(m));
    this.b.ask = { side: m.side, team: m.team, kind: "act", mon: m.id, options, ...(this.listens(m) ? {} : { unruly: true }) };
  }

  /** The remedies of the bag, and who they would help. */
  private items(m: Mon): Option[] {
    const team = this.team(m);
    const near = m.human ? this.friends(m).concat(m) : [m];
    return team.bag.flatMap((i): Option[] => {
      const r = this.book.items[i.id]?.remedy;
      if (!r || i.qty < 1) return [];
      const needs = (x: Mon) => (r.hp !== 0 && x.hp < x.max && !x.marks.no_heal && (r.free || x.healed < HEAL_CAP)) || r.cures.some((s) => x.status[s]);
      const targets = r.revives ? Object.values(this.b.mons).filter((x) => x.team === m.team && !x.human && x.hp <= 0 && !x.gone) : near.filter(needs);
      const most = (x: Mon) => Math.min(i.doses ?? 0, HEAL_CAP - x.healed, x.max - x.hp);
      return targets.length ? [{ type: "item", item: i.id, targets: targets.map((x) => x.id), max: r.hp === "doses" ? Math.max(...targets.map(most)) : 1 }] : [];
    });
  }

  /** What any body can do for another, and cover (rulebook pp. 76, 545). */
  private manoeuvres(m: Mon): Option[] {
    const out: Option[] = [];
    const friends = this.friends(m).map((x) => x.id);
    const rush = Math.max(this.value(m, "forza"), this.value(m, "destrezza")) + (m.stats.skills.rissa ?? 0);
    if (friends.length && this.team(m).trainer) {
      if (!m.times["~help"]) out.push({ type: "help", targets: friends, dice: Math.max(1, rush) });
      if (!m.times["~guard"]) out.push({ type: "guard", targets: friends, dice: Math.max(1, m.human ? this.value(m, "percezione") + 3 : m.stats.will), need: m.acts + 1, ...(m.loyalty <= 2 ? { why: "non ti è abbastanza leale per rischiare al posto di un altro" } : {}) });
    }
    if (m.human && m.cover?.level !== 4) {
      if (m.spotted) out.push({ type: "hide", level: 4 });
      else out.push({ type: "search", dice: Math.max(1, this.value(m, "percezione") + (m.stats.skills.allerta ?? 0)), need: m.acts + 1 });
    }
    if (!m.human && this.b.place?.cover && !m.cover) out.push({ type: "hide", level: this.b.place.cover });
    if (this.is("sorgente") && !this.b.spring && m.hp < m.max) out.push({ type: "spring" });
    return out;
  }

  private act(m: Mon, o: Option, c: Choice, own = false) {
    const team = this.team(m);
    m.hold = false;
    if (o.type !== "hold") for (const x of Object.values(this.b.mons)) if (x.guard === m.id) delete x.guard;
    // An order shouted from the middle of the field takes an action of who gives it.
    const boss = this.exposed(m.team);
    if (boss && !m.human && !own && !["hold", "finish", "switch", "leave", "flee", "step"].includes(o.type)) boss.acts++;
    if (m.frenzy && !(o.type === "move" && o.move === m.frenzy.move) && o.type !== "hold") this.calm(m);
    if (o.type === "move") {
      const play = this.play(m, o.move, { at: this.aimed(m, this.book.moves[o.move]!, c.at), hits: Math.max(1, Math.min(c.hits ?? (this.book.moves[o.move]!.fx.repeat === 5 ? 1 : o.hits), o.hits)) });
      this.push({ t: "roll", play });
    } else if (o.type === "hold") {
      m.hold = true;
      this.say("info", `${this.who(m)} trattiene l'azione.`, { side: m.side, mon: m.id });
    } else if (o.type === "finish") {
      m.done = true;
      this.say("info", `${this.who(m)} per questo round non attacca più.`, { side: m.side, mon: m.id });
    } else if (o.type === "switch") {
      if (o.when === "end") {
        m.done = true;
        team.next[m.id] = o.to;
        this.say("info", `${team.name} prepara un cambio per la fine del round.`, { side: m.side, only: m.side });
        return;
      }
      if (o.costs) this.spend(m.team, this.human(m.team) ? 2 : 1);
      team.swaps += 2;
      this.swap(m, o.to, { fresh: true });
    } else if (o.type === "item") this.useItem(m, o, c);
    else if (o.type === "ball") this.throwBall(m.team, o, c.target);
    else if (o.type === "step") this.step(m, o.way);
    else if (o.type === "help" || o.type === "guard" || o.type === "search" || o.type === "hide" || o.type === "spring") this.manoeuvre(m, o, c);
    else if (o.type === "flames") {
      m.acts++;
      const s = m.status.bruciatura!;
      const r = this.roll(m, o.dice, this.pain(m) + this.troubles(m));
      s.got += r.net;
      const need = [4, 6, 8][s.n - 1]!;
      const out = s.got >= need;
      this.say("roll", `${this.who(m)} si rotola a terra: ${plural(r.net, "successo", "successi")}, in tutto ${s.got} su ${need}${out ? ": le fiamme si spengono" : ""}.`, { dice: r.rolled, side: m.side, mon: m.id });
      if (out) delete m.status.bruciatura;
    } else if (o.type === "ice") this.hitIce(m, this.book.moves[o.move]!);
    else if (o.type === "flee") {
      if (team.trainer) team.flee = true;
      else m.flees = true;
      m.done = true;
      this.say("info", `${team.trainer ? team.name : this.who(m)} si prepara a scappare alla fine del round.`, { side: m.side });
    } else if (o.type === "leave") this.depart(m.team, other(m.side), `${team.name} lascia la lotta`);
  }

  private step(m: Mon, way: "in" | "out") {
    const team = this.team(m);
    team.step = way;
    this.say("info", way === "in" ? `${team.name} si prepara a scendere in campo all'inizio del prossimo round.` : `${team.name} si ritirerà alla fine del round.`, { side: m.side });
    if (way === "out") m.done = true;
    else this.push({ t: "turn", mon: m.id });
  }

  private manoeuvre(m: Mon, o: Extract<Option, { type: "help" | "guard" | "search" | "hide" | "spring" }>, c: Choice) {
    m.acts++;
    const at = { side: m.side, mon: m.id };
    if (o.type === "help") {
      m.times["~help"] = 1;
      const t = this.mon(c.target!);
      const r = this.dice.dice(o.dice);
      const n = r.filter((x) => x === 6).length;
      t.helped = Math.min(6, (t.helped ?? 0) + n);
      this.say("roll", `${this.who(m)} aiuta ${this.who(t)}: ${n ? `${plural(n, "dado", "dadi")} in più alla sua prossima Precisione` : "nessun 6, non basta"}.`, { ...at, dice: r });
    } else if (o.type === "guard") {
      m.times["~guard"] = 1;
      const t = this.mon(c.target!);
      const r = this.roll(m, o.dice, this.pain(m) + this.troubles(m));
      const ok = r.net >= o.need;
      if (ok) t.guard = m.id;
      this.say("roll", `${this.who(m)} si mette davanti a ${this.who(t)}. Volontà: ${plural(r.net, "successo", "successi")} su ${o.need}${ok ? ": fino al suo prossimo turno i colpi arrivano a lui" : ": non fa in tempo"}.`, { ...at, dice: r.rolled });
    } else if (o.type === "search") {
      const r = this.roll(m, o.dice, this.pain(m) + this.troubles(m));
      if (r.net >= o.need) m.spotted = true;
      this.say("roll", `${this.who(m)} cerca un riparo. Percezione: ${plural(r.net, "successo", "successi")} su ${o.need}${m.spotted ? ": ne ha trovato uno, ora deve arrivarci" : ": non ne vede"}.`, { ...at, dice: r.rolled });
    } else if (o.type === "hide") {
      delete m.spotted;
      m.cover = { level: o.level, hp: 3 };
      this.say("info", `${this.who(m)} si mette al riparo${o.level === 4 ? ", del tutto coperto" : `: difese +${o.level}`}.`, at);
    } else {
      this.b.spring = true;
      this.say("info", `${this.who(m)} raggiunge la sorgente.`, at);
      this.heal(m, HEAL_CAP, HEAL_CAP);
    }
  }

  /** Frenzy ends, and confuses. */
  private calm(m: Mon) {
    m.frenzy = null;
    this.say("info", `La frenesia di ${this.who(m)} si spegne.`, { side: m.side, mon: m.id });
    this.afflict(m, "confusione", 0, null);
  }

  private iceDice(m: Mon, move: BookMove): number | null {
    const base = moveDice(this.entry(move), { ...m.stats, attributes: this.attributes(m) } as PokemonStats, m.rank, m.types).damage;
    return base === null ? null : Math.max(1, base - (this.b.weather?.kind === "neve" ? 3 : 2));
  }
  private hitIce(m: Mon, move: BookMove) {
    m.acts++;
    m.used.push(move.id);
    const s = m.status.congelamento!;
    if ((["fuoco", "acciaio", "lotta", "roccia"] as string[]).includes(move.type)) {
      delete m.status.congelamento;
      this.say("hit", `${this.who(m)} usa ${move.name} contro il ghiaccio e lo manda in pezzi.`, { side: m.side, mon: m.id });
      return;
    }
    const rolled = this.dice.dice(this.iceDice(m, move)!);
    const n = Math.max(1, rolled.filter((x) => x >= 4).length - this.pain(m));
    s.n -= n;
    if (s.n <= 0) delete m.status.congelamento;
    this.say("roll", `${this.who(m)} usa ${move.name} contro il ghiaccio: ${plural(n, "danno", "danni")}. ${s.n <= 0 ? "Il blocco si rompe!" : `Al blocco restano ${s.n} PS.`}`, { dice: rolled, side: m.side, mon: m.id });
  }

  private useItem(m: Mon, o: Extract<Option, { type: "item" }>, c: Choice) {
    const team = this.team(m);
    const item = this.book.items[o.item]!;
    const r = item.remedy!;
    const target = this.mon(c.target!);
    this.spend(m.team);
    // The Pokémon stays still while it is treated; reviving one of the bench, or a trainer beside it, asks nothing of it.
    if (target.id === m.id && !m.human) m.acts++;
    const rolled = this.dice.dice(Math.max(1, team.trainer!.medicine));
    const net = rolled.filter((x) => x >= 4).length;
    const need = this.spent(m.team);
    const ok = net >= need;
    this.say("roll", `${team.name} usa ${item.name} su ${this.who(target)}. Medicina: ${plural(net, "successo", "successi")} su ${need}${ok ? "" : ": non riesce a darglielo, e se lo tiene"}.`, { dice: rolled, side: m.side });
    if (!ok) return;
    const at = team.bag.findIndex((x) => x.id === o.item);
    const slot = team.bag[at]!;
    let hp = r.hp === "all" ? target.max : r.hp;
    if (hp === "doses") {
      hp = Math.max(1, Math.min(c.qty ?? o.max, slot.doses ?? 0, HEAL_CAP - target.healed, target.max - target.hp));
      const per = Math.ceil(slot.doses! / slot.qty);
      slot.doses! -= hp;
      slot.qty = Math.ceil(slot.doses! / Math.max(1, per));
    } else slot.qty--;
    if (slot.qty <= 0) team.bag.splice(at, 1);
    for (const s of r.cures) delete target.status[s];
    if (r.cures.length) this.say("heal", `${this.who(target)} sta meglio.`, { side: target.side, mon: target.id });
    if (r.revives) {
      target.hp = Math.min(target.max, hp);
      this.say("heal", `${this.who(target)} si riprende, con ${target.hp} PS.`, { side: target.side, mon: target.id, only: target.side });
    } else if (hp) this.heal(target, hp, r.free ? 99 : HEAL_CAP);
  }

  // ---------- catching (rulebook pp. 103–104) ----------

  /** The Balls of the bag against the wild one in front. The page shows how it stands, never its HP. */
  private balls(of: number, down: Mon[] = []): Extract<Option, { type: "ball" }>[] {
    const team = this.b.teams[of]!;
    const foes = down.length ? down : this.field(team.side === 0 ? 1 : 0).filter((m) => !m.human);
    if (this.b.kind !== "wild" || !team.trainer || !foes.length) return [];
    return team.bag.flatMap((i) => {
      const s = this.book.items[i.id]?.seal;
      if (!s || i.qty < 1) return [];
      const on = (foe: Mon) => ({ need: foe.hp > 0 ? this.spent(of) + 1 : 0, seal: s.sure ? null : sealDice(s, foe, this.value(foe, "destrezza"), this.b.round, this.b.dark ?? 0), wants: sealNeed(foe.rank), bonus: sealBonus(foe) });
      return [{ type: "ball", item: i.id, dice: Math.max(1, team.trainer!.throwing ?? 1), ...on(foes[0]!), ...(foes.length > 1 ? { foes: foes.map((f) => ({ id: f.id, ...on(f) })) } : {}) }];
    });
  }

  private takeBall(of: number, item: string) {
    const bag = this.b.teams[of]!.bag;
    const at = bag.findIndex((x) => x.id === item);
    if (--bag[at]!.qty <= 0) bag.splice(at, 1);
  }

  /** An action of the trainer: the throw, what the wild one does about it, the seal. */
  private throwBall(of: number, o: Extract<Option, { type: "ball" }>, at?: string) {
    const team = this.b.teams[of]!;
    const side = team.side;
    const foe = at ? this.mon(at) : this.active(other(side))!;
    o = { ...o, ...(o.foes?.find((f) => f.id === foe.id) ?? {}) };
    const name = this.book.items[o.item]!.name;
    this.spend(of);
    this.takeBall(of, o.item);
    const rolled = this.dice.dice(o.dice);
    const net = rolled.filter((x) => x >= 4).length;
    const ok = net >= o.need;
    this.say("roll", `${team.name} lancia ${name} contro ${this.who(foe)}. Lancio: ${plural(net, "successo", "successi")} su ${o.need}${ok ? "" : ": lo manca"}.`, { dice: rolled, side });
    if (!ok) {
      (team.thrown ??= []).push(o.item);
      return;
    }
    // It dodges when it can and has a fair chance: not asleep, not frozen, once a round.
    const minus = this.pain(foe) + this.troubles(foe);
    const evade = Math.max(1, foe.stats.evasion - foe.stats.attributes.destrezza! + this.value(foe, "destrezza"));
    if (!foe.status.sonno && !foe.status.congelamento && !foe.marks.seen && foe.acts < MAX_ACTIONS && foe.dodges < 1 && !this.is("fiori") && !this.is("prova") && evade >= 2 * (net + minus)) {
      foe.acts++;
      foe.dodges++;
      const r = this.roll(foe, evade, minus);
      const away = r.net >= net && r.net > 0;
      this.say("roll", `${this.who(foe)} prova a scansare la Ball: ${plural(r.net, "successo", "successi")} su ${net}. ${away ? "La evita!" : "Non basta."}`, { dice: r.rolled, side: foe.side, mon: foe.id });
      if (away) {
        (team.thrown ??= []).push(o.item);
        return;
      }
    }
    this.sealRoll(of, foe, o);
  }

  private sealRoll(of: number, foe: Mon, o: Extract<Option, { type: "ball" }>) {
    const team = this.b.teams[of]!;
    const side = team.side;
    const name = this.book.items[o.item]!.name;
    const rolled = o.seal === null ? [] : this.dice.dice(o.seal);
    const total = rolled.filter((x) => x >= 4).length + o.bonus;
    if (o.seal === null || total >= o.wants) {
      this.say("roll", o.seal === null ? `${name} si chiude e non si riapre.` : `La Ball trema… Sigillo: ${plural(total, "successo", "successi")} su ${o.wants}${o.bonus ? `, ${o.bonus} perché è indebolito` : ""}. Tiene!`, { dice: rolled, side });
      (this.b.caught ??= []).push({ mon: foe.id, item: o.item, fainted: foe.hp <= 0, team: of });
      if (this.b.over) this.say("over", `${foe.name} è catturato!`);
      else this.away(foe, side, `${foe.name} è catturato`);
      return;
    }
    const broken = total <= o.wants - 3;
    if (!broken) (team.thrown ??= []).push(o.item);
    this.say("roll", `La Ball trema… Sigillo: ${plural(total, "successo", "successi")} su ${o.wants}${o.bonus ? `, ${o.bonus} perché è indebolito` : ""}. ${foe.name} si libera${broken ? ", e la Ball si rompe" : ""}.`, { dice: rolled, side });
  }

  /** The wild one is down: what is left is to try with a Ball, without any help from its state. */
  afterBalls(team = 0): Extract<Option, { type: "ball" }>[] {
    const taken = new Set(this.b.caught?.map((c) => c.mon));
    const down = this.b.over?.winner === 0 ? Object.values(this.b.mons).filter((m) => m.side === 1 && m.hp <= 0 && !taken.has(m.id)) : [];
    return down.length ? this.balls(team, down) : [];
  }
  sealFallen(item: string, team = 0, target?: string) {
    const o = this.afterBalls(team).find((x) => x.item === item);
    const taken = new Set(this.b.caught?.map((c) => c.mon));
    const foe = Object.values(this.b.mons).find((m) => m.side === 1 && m.hp <= 0 && !taken.has(m.id) && (!target || m.id === target));
    if (!o || !foe) throw new Error("bad_request: questa Ball adesso non si può lanciare");
    this.takeBall(team, item);
    this.say("info", `${this.b.teams[team]!.name} posa ${this.book.items[item]!.name} accanto a ${foe.name}, che è svenuto.`, { side: 0 });
    this.sealRoll(team, foe, { ...o, ...(o.foes?.find((f) => f.id === foe.id) ?? {}) });
  }

  // ---------- playing a move ----------

  private play(m: Mon, move: string, over: Partial<Play> = {}): Play {
    return { by: m.id, side: m.side, move, level: 0, late: false, to: null, net: 0, crit: false, stopped: false, hits: 1, hit: 1, landed: 0, charged: false, ...over };
  }

  private inField(m: Mon) {
    return this.team(m).active.includes(m.id) && m.hp > 0;
  }

  private rollPlay(p: Play) {
    const m = this.mon(p.by);
    const move = this.book.moves[p.move]!;
    const fx = move.fx;
    if (!this.inField(m) || m.acts >= MAX_ACTIONS) return;
    // Struck by hesitation, or put to sleep, before it could go on.
    if (p.hit > 1 && (m.status.tentennamento || m.status.sonno || m.status.congelamento)) return;
    m.acts++;
    m.hold = false;
    if (p.hit === 1) {
      m.used.push(move.id);
      m.ever.push(move.id);
      m.last = move.id;
    }
    m.times[move.id] = (m.times[move.id] ?? 0) + 1;
    if (fx.target === "foe" && this.is("distorto") && p.hit === 1) {
      const all = [...this.foes(m), ...this.friends(m)];
      if (all.length > 1 && !fx.area && fx.many !== "foes") p.at = [all[this.dice.pick(all.length)]!.id];
    }
    if (this.contact(move)) {
      delete m.guard;
      if (m.cover && !m.human) delete m.cover;
    }
    const a = this.aim(m, move, this.targets(p))!;
    if (m.helped) {
      a.dice += m.helped;
      delete m.helped;
    }
    const need = m.acts;
    if (fx.shield) m.shields = { round: this.b.round, streak: this.streak(m) + 1 };
    const lock = m.lock;
    if (fx.target === "foe") m.lock = 0;
    const r = this.roll(m, a.dice, a.minus, fx.target === "foe" ? lock : 0);
    const ok = r.net >= need;
    p.net = r.net;
    const sharp = fx.sharp || !!m.marks.focus || this.has(m, "sharp");
    p.crit = ok && (fx.always_crit || r.net - need >= (sharp ? (fx.sharp && this.has(m, "sharp") ? 1 : 2) : 3));
    const how = p.late ? "risponde con" : p.level ? "reagisce con" : "usa";
    this.say("roll", `${this.who(m)} ${how} ${move.name}${p.hits > 1 ? ` (colpo ${p.hit} di ${p.hits})` : ""}. Precisione: ${plural(r.net, "successo", "successi")} su ${need}${a.minus ? `, ${plural(a.minus, "tolto", "tolti")}` : ""}${ok ? "" : ": non riesce"}.`, { dice: r.rolled, side: m.side, mon: m.id });
    m.missed = !ok;
    const next: Task[] = p.hit < p.hits ? [{ t: "roll", play: { ...p, hit: p.hit + 1 } }] : [];
    let after: Task[] = next.length ? [] : [{ t: "late", by: m.id, move: move.id, level: p.level, ...(p.at ? { at: p.at } : {}) }];
    if (p.level && !p.late) {
      // A late answer to a reaction comes when the action it interrupted is over too (p. 60).
      const i = this.b.tasks.findIndex((t) => t.t === "resolve");
      if (i >= 0) {
        this.b.tasks.splice(i, 0, ...after);
        after = [];
      }
    }
    if (!ok) {
      this.push(...next, ...after);
      this.fumble(m);
      if (fx.miss_dice && m.hp > 0) {
        const d = this.dice.dice(fx.miss_dice);
        this.hurt(m, Math.max(1, d.filter((x) => x >= 4).length), `${this.who(m)} si fa male da solo`, d);
      }
      return;
    }
    if (fx.charge && p.level === 0) {
      m.charge = { move: move.id, net: p.net, crit: p.crit, ...(p.at ? { at: p.at } : {}) };
      if (fx.charge.hidden) m.marks.hidden = SCENE;
      this.say("info", `${this.who(m)} raccoglie le forze${fx.charge.hidden ? " e sparisce dalla portata dell'avversario" : ""}: il colpo arriva al prossimo turno.`, { side: m.side, mon: m.id });
      return;
    }
    // Whoever stands in front of a friend takes the blow.
    if (fx.target === "foe") p.at = [...new Set(this.targets(p).map((t) => {
      const g = t.guard && t.side !== m.side ? this.mon(t.guard) : null;
      if (!g || !this.inField(g)) return t.id;
      this.say("info", `${this.who(g)} si mette in mezzo al posto di ${this.who(t)}.`, { side: g.side, mon: g.id });
      return g.id;
    }))];
    if (next.length) next[0] = { t: "roll", play: { ...p, hit: p.hit + 1, landed: p.landed + 1 } };
    p.landed++;
    this.push({ t: "react", play: p }, { t: "resolve", play: p }, ...next, ...after);
  }

  /** A confused Pokémon whose action fails hurts itself. */
  private fumble(m: Mon) {
    if (m.status.confusione && !m.marks.clear_head && m.hp > 0) this.hurt(m, 1, `${this.who(m)}, confuso, si colpisce da solo`);
  }

  // ---------- reactions ----------

  /** Those it reaches as things stand: one who has left the field passes it on to whoever took the place. */
  private targets(p: Play): Mon[] {
    const by = this.mon(p.by);
    const move = this.book.moves[p.move]!;
    const front = this.active(other(p.side));
    if (!p.at) return move.fx.target === "foe" && front ? [front] : [];
    const here = p.at.map((id) => this.mon(id)).filter((m) => this.inField(m));
    if (here.length || move.fx.target !== "foe") return here;
    const heirs = this.foes(by);
    const same = p.at.map((id) => this.mon(id).team);
    return [heirs.find((m) => same.includes(m.team)) ?? heirs[0]].filter((m) => m !== undefined);
  }
  /** Out of reach: most moves find nobody. */
  private missesHidden(p: Play, t: Mon) {
    return !!t.marks.hidden && !this.book.moves[p.move]!.fx.finds.some((n) => n === this.book.moves[t.charge?.move ?? ""]?.name) && this.book.moves[p.move]!.fx.fixed === null;
  }

  private canReact(m: Mon | null): m is Mon {
    return !!m && m.hp > 0 && m.acts < MAX_ACTIONS && m.reacted !== this.b.turn && !m.status.sonno && !m.status.congelamento && !m.status.tentennamento && m.recharge === 0;
  }

  private social(move: BookMove) {
    return !!move.accuracy.traits?.some((t) => ["grinta", "classe", "bellezza", "grazia", "acume"].includes(t));
  }

  private askReact(p: Play, who?: string) {
    const by = this.mon(p.by);
    if (p.late) return;
    if (!who) {
      // Everyone it is aimed at may answer, the quickest first; if it touches none of them, whoever stands in front.
      const hit = this.targets(p).filter((x) => x.id !== p.by);
      const foes = hit.length ? hit : this.foes(by);
      for (const x of foes.sort(this.before).reverse()) this.push({ t: "react", play: p, mon: x.id });
      return;
    }
    const m = this.mon(who);
    if (!this.inField(m) || !this.canReact(m) || !this.inField(by)) return;
    const move = this.book.moves[p.move]!;
    const target = move.fx.target === "foe" && this.targets(p).some((x) => x.id === m.id) ? m : null;
    const options: Option[] = [];
    if (target && !this.missesHidden(p, target) && p.level < 6) {
      const agile = m.marks.agile || this.passives(m).some((x) => x.agile && this.weather(m) && x.agile.includes(this.weather(m)!));
      const minus = this.pain(m) + this.troubles(m);
      if (!this.social(move) && !move.fx.sure && !m.marks.seen && !this.is("fiori") && !this.is("prova") && m.dodges < (agile ? MAX_ACTIONS : 1)) {
        options.push({ type: "dodge", dice: Math.max(1, m.stats.evasion - m.stats.attributes.destrezza! + this.value(m, "destrezza")), need: p.net, minus });
      }
      const harms = move.category !== "supporto" && !move.fx.ignore_defence && move.fx.fixed === null && !this.social(move);
      if (harms && !m.clashed && !m.human && p.move !== SCUFFLE && !this.is("prova")) for (const id of m.moves) {
        const mine = this.book.moves[id]!;
        const frenzied = m.frenzy?.move === id && m.frenzy.n < 3;
        if (mine.category === "supporto" || (m.used.includes(id) && !frenzied) || m.disabled === id || (move.fx.area && !mine.fx.area)) continue;
        const special = mine.category.startsWith("speciale");
        const x = this.value(m, special ? "speciale" : "forza");
        options.push({ type: "clash", move: id, dice: Math.max(1, x + m.stats.clash - Math.max(m.stats.attributes.forza!, m.stats.attributes.speciale!)), need: p.net, minus, eff: this.against(m, by, mine, { seen: true }) });
      }
    }
    for (const id of m.moves) {
      const mine = this.book.moves[id]!;
      const n = this.reactionLevel(m, mine);
      if (!n || n <= p.level) continue;
      if (mine.fx.shield && !target) continue;
      if (this.usable(m, { ...mine, fx: { ...mine.fx, only_reaction: false } }) !== null || (mine.fx.only_reaction && move.category === "supporto")) continue;
      options.push({ ...this.option(m, mine, n), why: undefined });
    }
    if (!options.length) return;
    this.b.ask = {
      side: m.side, team: m.team, kind: "react", mon: m.id, options: [{ type: "take" }, ...options, ...this.wills(m)], ...(this.listens(m) ? {} : { unruly: true }),
      play: { by: p.by, move: p.move, net: p.net, crit: p.crit, level: p.level },
    };
  }
  private reactionLevel(m: Mon, move: BookMove): number {
    return Math.max(move.fx.reaction ?? 0, move.category === "supporto" && this.has(m, "quick") ? 1 : 0);
  }
  private lateLevel(m: Mon, move: BookMove): number {
    return move.fx.late ?? 0;
  }

  private react(m: Mon, o: Option, c: Choice) {
    if (o.type === "take") return;
    const top = this.answered();
    if (!top) throw new Error("engine: nothing to react to");
    const p = top.play;
    const by = this.mon(p.by);
    m.reacted = this.b.turn;
    m.hold = false;
    if (o.type === "move") {
      const level = this.reactionLevel(m, this.book.moves[o.move]!);
      this.push({ t: "roll", play: this.play(m, o.move, { level, to: p.by, hits: 1, at: this.aimed(m, this.book.moves[o.move]!, c.at ?? [p.by]) }) });
      return;
    }
    if (o.type !== "dodge" && o.type !== "clash") return;
    m.acts++;
    const r = this.roll(m, o.dice, o.minus);
    const ok = r.net >= p.net && r.net > 0;
    if (o.type === "dodge") {
      m.dodges++;
      if (m.frenzy) this.calm(m);
      this.say("roll", `${this.who(m)} prova a schivare: ${plural(r.net, "successo", "successi")} su ${p.net}${o.minus ? `, ${plural(o.minus, "tolto", "tolti")}` : ""}. ${ok ? "Schivata!" : "Non basta."}`, { dice: r.rolled, side: m.side, mon: m.id });
      if (ok) this.avoids(p, m);
      else this.fumble(m);
      return;
    }
    const mine = this.book.moves[o.move]!;
    m.clashed = true;
    m.used.push(mine.id);
    m.ever.push(mine.id);
    m.last = mine.id;
    if (m.frenzy?.move === mine.id) m.frenzy.n++;
    this.say("roll", `${this.who(m)} contrasta con ${mine.name}: ${plural(r.net, "successo", "successi")} su ${p.net}${o.minus ? `, ${plural(o.minus, "tolto", "tolti")}` : ""}. ${ok ? "Le due mosse si scontrano!" : "Non basta."}`, { dice: r.rolled, side: m.side, mon: m.id });
    if (!ok) return this.fumble(m);
    this.avoids(p, m);
    const theirs = this.book.moves[p.move]!;
    const one = (user: Mon, t: Mon, x: BookMove) => {
      const e = this.against(user, t, x);
      return e === null ? 0 : Math.max(0, 1 + e);
    };
    const [a, z] = [one(m, by, mine), one(by, m, theirs)];
    if (this.targets(p).length < 2) this.hurt(by, a, `Lo scontro colpisce ${this.who(by)}`, undefined, m, mine);
    else if (!p.clash || a > p.clash.n) p.clash = { by: m.id, move: mine.id, n: a };
    this.hurt(m, z, `Lo scontro colpisce ${this.who(m)}`, undefined, by, theirs);
  }

  /** The action a reaction answers: the one about to be done, under the questions still open. */
  private answered(): Extract<Task, { t: "resolve" }> | undefined {
    return this.b.tasks.filter((x): x is Extract<Task, { t: "resolve" }> => x.t === "resolve").at(-1);
  }
  private avoids(p: Play, m: Mon) {
    p.out = [...(p.out ?? []), m.id];
    if (this.targets(p).every((x) => p.out!.includes(x.id))) p.stopped = true;
  }

  /** After a move: may the other answer late? And then the first again, with a higher number. */
  private askLate(byId: string, moveId: string, level: number, at?: string[], who?: string) {
    const by = this.mon(byId);
    if (!who) {
      const hit = (at ?? []).map((id) => this.mon(id)).filter((x) => x.side !== by.side && this.inField(x));
      const foes = hit.length ? hit : this.foes(by);
      for (const x of foes.sort(this.before).reverse()) this.push({ t: "late", by: byId, move: moveId, level, mon: x.id });
      return;
    }
    const m = this.mon(who);
    if (!this.inField(m)) return;
    const move = this.book.moves[moveId]!;
    if (!this.canReact(m) || !this.inField(by)) return;
    const options = m.moves.map((id) => this.book.moves[id]!).filter((x) => {
      const n = this.lateLevel(m, x);
      if (!n || n <= level) return false;
      if (x.fx.only_reaction && move.category === "supporto") return false;
      return this.usable(m, { ...x, fx: { ...x.fx, only_reaction: false } }) === null;
    }).map((x) => ({ ...this.option(m, x, this.lateLevel(m, x)), why: undefined }));
    if (!options.length) return;
    this.b.ask = { side: m.side, team: m.team, kind: "late", mon: m.id, options: [{ type: "take" }, ...options, ...this.wills(m)], ...(this.listens(m) ? {} : { unruly: true }), play: { by: byId, move: moveId, net: 0, crit: false, level } };
  }

  // ---------- what a move does ----------

  private resolve(p: Play) {
    const m = this.mon(p.by);
    const move = this.book.moves[p.move]!;
    const fx = move.fx;
    delete m.marks.hidden;
    if (p.clash && this.inField(m)) this.hurt(m, p.clash.n, `Lo scontro più forte colpisce ${this.who(m)}`, undefined, this.mon(p.clash.by), this.book.moves[p.clash.move]);
    if (!this.inField(m) || p.stopped) return;
    if (m.status.tentennamento || (m.status.sonno && !fx.asleep) || m.status.congelamento) {
      // A reaction struck first: this action goes to waste, and with it the hesitation.
      delete m.status.tentennamento;
      this.say("info", `${this.who(m)} viene interrotto: ${move.name} non parte.`, { side: m.side, mon: m.id });
      return;
    }
    if (fx.frenzy && p.level === 0) m.frenzy = { move: move.id, n: (m.frenzy?.move === move.id ? m.frenzy.n : 0) + 1 };
    if (fx.recharge) m.recharge++;
    if (fx.tags.includes("curl") && move.category === "supporto") m.marks.curled = SCENE;

    const all = this.targets(p);
    // Of a move for friends: those it is for. Otherwise it stays with who uses it.
    const mine = fx.target === "foe" ? [] : all;
    const helped = mine.length ? mine : [m];
    if (fx.shield) for (const x of helped) {
      x.shield = { move: move.id, reduce: fx.shield.reduce, plain: fx.shield.plain, endure: fx.shield.endure };
      this.say("info", `${this.who(x)} ${x === m ? "si protegge" : "è protetto"} fino alla fine del round.`, { side: x.side, mon: x.id });
    }
    if (fx.target === "ally" && !mine.length) {
      this.say("info", "Non c'è più nessuno da aiutare.");
      return;
    }
    const aimed = fx.target === "foe" ? all.filter((x) => !p.out?.includes(x.id)) : [];
    if (fx.target === "foe" && !aimed.length) {
      this.say("info", "Non c'è più nessuno da colpire.");
      return;
    }
    const open = aimed.filter((t) => {
      if (!this.missesHidden(p, t)) return true;
      this.say("info", `${this.who(t)} è fuori portata: ${move.name} va a vuoto.`, { side: t.side, mon: t.id });
      return false;
    });
    if (aimed.length && !open.length) return;
    // The dice of the damage are rolled once: the best defended first, and for the others some more are added.
    for (const t of [...open]) {
      if (t.cover?.level !== 4 || fx.ignore_shield) continue;
      open.splice(open.indexOf(t), 1);
      if (move.category === "supporto") {
        this.say("info", `${this.who(t)} è al riparo: ${move.name} non lo raggiunge.`, { side: t.side, mon: t.id });
        continue;
      }
      const falls = --t.cover.hp <= 0;
      if (falls) delete t.cover;
      this.say("info", `${move.name} si abbatte sul riparo di ${this.who(t)}${falls ? " e lo distrugge" : ": regge ancora"}.`, { side: t.side, mon: t.id });
    }
    if (aimed.length && !open.length) return;
    const pool: number[] = [];
    const dice = (t: Mon) => this.damageDice(m, t, move, false)?.dice ?? 0;
    const struck: Mon[] = [];
    const dealt = new Map<string, number>();
    for (const t of open.length > 1 ? [...open].sort((x, y) => dice(x) - dice(y)) : open) {
      if (this.b.over) return;
      let landed = true;
      if (move.category !== "supporto") {
        const d = this.damage(m, t, move, p, pool);
        if (d === null) landed = false;
        else dealt.set(t.id, d);
      } else if (this.passives(t).some((x) => x.immune_tags && fx.tags.some((g) => x.immune_tags!.includes(g)))) landed = false;
      else if (fx.tags.includes("polvere") && t.types.includes("erba")) landed = false;
      if (landed) struck.push(t);
      else this.say("info", `Non ha nessun effetto su ${this.who(t)}.`, { side: t.side, mon: t.id });
    }
    if (open.length && !struck.length) return;
    // Added effects: a shield keeps out those aimed at who is behind it.
    const shielded = new Set(struck.filter((t) => !!t.shield?.plain && !fx.ignore_shield && !this.has(m, "pierces")).map((t) => t.id));
    const total = [...dealt.values()].reduce((n, x) => n + x, 0);
    let paid = true;
    for (const e of fx.effects) {
      if (this.b.over) return;
      const w = "will" in e && e.will === true;
      if (w) {
        if (m.will < 1) paid = false;
        else {
          m.will--;
          this.say("info", `${this.who(m)} spende 1 punto Volontà.`, { side: m.side, mon: m.id });
        }
      }
      if (!paid && w) {
        this.say("info", `${this.who(m)} non ha più Volontà: l'effetto non si attiva.`, { side: m.side, mon: m.id });
        continue;
      }
      // For friends: each of them has it, whatever the sentence calls them.
      if (mine.length && HELPS.has(e.op)) {
        for (const x of mine) this.apply("who" in e ? ({ ...e, who: "self" } as Op) : e, x, x, move, 0);
        continue;
      }
      // Being sent away is not stopped by a shield (the example on p. 60).
      const away = e.op === "switch";
      const hostile = away ? e.who === "foe" : "who" in e ? e.who === "foe" : HOSTILE.has(e.op);
      if (!hostile) {
        this.apply(e, m, struck[0] ?? null, move, total);
        continue;
      }
      for (const t of struck.length ? struck : [null]) {
        if (this.b.over) return;
        if (t && !away && shielded.has(t.id)) continue;
        this.apply(e, m, t, move, t ? (dealt.get(t.id) ?? 0) : 0);
      }
    }
    if (fx.manual.length && p.hit === p.hits) this.say("info", `Da decidere a voce, per ora: «${fx.manual.join(". ")}».`);
    if (fx.effects.length && move.category !== "supporto") for (const t of struck) if (shielded.has(t.id)) this.say("info", `La protezione di ${this.who(t)} ferma gli altri effetti.`, { side: t.side, mon: t.id });
  }

  /** null = it does nothing to that target. */
  private damage(m: Mon, t: Mon, move: BookMove, p: Play, pool: number[] = []): number | null {
    const fx = move.fx;
    const eff = this.against(m, t, move);
    if (eff === null) {
      const type = this.typeOf(m, move);
      if (this.passives(t).some((x) => x.immune?.includes(type))) {
        this.say("info", `${this.abilityName(t)} rende ${this.who(t)} immune.`, { side: t.side, mon: t.id });
        t.once.push("known");
        if (this.has(t, "absorbs")) this.heal(t, 1, HEAL_CAP);
        this.whenHit(t, type, move);
      }
      return null;
    }
    // In love with who stands in front: it holds back, unless it finds the strength.
    let held = false;
    if (t && m.status.infatuazione) {
      const r = this.roll(m, Math.max(1, Math.max(m.loyalty, this.value(m, "percezione"))), 0);
      held = r.net < 3;
      this.say("roll", `${this.who(m)} è infatuato: ${plural(r.net, "successo", "successi")} su 3${held ? ", si trattiene" : ", colpisce lo stesso"}.`, { dice: r.rolled, side: m.side, mon: m.id });
    }
    const crit = p.crit && !held && !this.has(t, "no_crit");
    const type = this.typeOf(m, move);
    const d = this.damageDice(m, t, move, crit, { last: p.hits >= Math.max(3, fx.repeat) && p.hit === p.hits && p.landed >= p.hits });
    if (!d) return null;
    let n: number;
    let rolled: number[] = [];
    let hits = 0;
    if (d.fixed !== null) n = d.fixed;
    else {
      if (pool.length < d.dice) pool.push(...this.dice.dice(d.dice - pool.length));
      rolled = pool.slice(0, d.dice);
      const pinch = this.passives(m).some((x) => x.pinch === type);
      hits = Math.max(0, rolled.filter((x) => x >= 4).length - (pinch ? 0 : this.pain(m)));
      n = Math.max(1, hits);
      // Always at least 1, but what is added for the type needs a success; a resistance can take it to nothing.
      if (eff > 0 && hits > 0) n += eff + this.sum(m, "strong_plus");
      if (eff < 0) n += eff;
      if (held) n = Math.floor(n / 2);
      if ((this.weather(t) === "sole" && type === "acqua") || (this.weather(t) === "pioggia" && type === "fuoco")) n--;
      for (const x of this.passives(t)) for (const l of x.less ?? []) {
        if ((!l.types || l.types.includes(type)) && (!l.tags || l.tags.some((g) => fx.tags.includes(g))) && (!l.category || move.category.startsWith(l.category)) && (!l.strong || eff > 0)) n -= l.by;
      }
      // Out of reach, but found all the same.
      if (t.marks.hidden) n += 2;
      if (fx.tags.includes("minimo") && t.marks.minimised) n += 2;
    }
    const side = this.b.sides[t.side];
    const kind = move.category.startsWith("fisica") ? "fisica" : "speciale";
    const over = fx.ignore_shield || this.has(m, "pierces");
    if (!over && !fx.tags.includes("suono") && side.screens[kind]) n--;
    if (fx.bonus.some((x) => x.when === "screen")) {
      delete side.screens.fisica;
      delete side.screens.speciale;
    }
    const shield = !over ? t.shield : null;
    if (shield?.reduce) n -= shield.reduce;
    n = Math.max(0, n);
    if (fx.spares) n = Math.min(n, Math.max(0, t.hp - 1));
    if (fx.dice === "difference") n = Math.min(n, Math.max(0, t.hp - m.hp));
    t.took = { dice: d.dice, category: kind };
    if (m.boosted?.type === type) m.boosted = null;
    const how = eff > 1 ? " Estremamente efficace!" : eff > 0 ? " Super efficace!" : eff < -1 ? " Quasi per niente efficace." : eff < 0 ? " Non molto efficace." : "";
    if (t.cover && --t.cover.hp <= 0) {
      delete t.cover;
      this.say("info", `Il riparo di ${this.who(t)} va in pezzi.`, { side: t.side, mon: t.id });
    }
    this.hurt(t, n, `${crit ? "Brutto colpo! " : ""}${move.name} colpisce ${this.who(t)}`, rolled, m, move, how);

    if (shield && this.contact(move) && m.hp > 0) {
      const c = this.book.moves[shield.move]!.fx.shield!;
      for (const e of c.contact) this.apply(e, t, m, this.book.moves[shield.move]!, 0);
      if (c.contact_dice) {
        const r = this.dice.dice(c.contact_dice);
        this.hurt(m, Math.max(1, r.filter((x) => x >= 4).length), `La protezione ferisce ${this.who(m)}`, r);
      }
    }
    if (fx.ignore_shield && t.shield) t.shield = null;
    if (fx.recoil && !this.has(m, "no_recoil") && hits > 0 && m.hp > 0) {
      const r = this.dice.dice(hits);
      this.hurt(m, r.filter((x) => x >= 4).length, `Il contraccolpo ferisce ${this.who(m)}`, r);
    }
    return n;
  }

  /** Something hits it: HP down, what saves it, what it wakes up. */
  private hurt(t: Mon, n: number, text: string, dice?: number[], by?: Mon, move?: BookMove, tail = "") {
    if (t.hp <= 0 || this.b.over) return;
    if (n <= 0) {
      this.say("hit", `${text}: nessun danno.${tail}`, { side: t.side, mon: t.id, dice });
      if (by && move) this.touched(t, by, move, 0);
      return;
    }
    let left = t.hp - n;
    let saved = "";
    if (left <= 0 && by) {
      if (t.shield?.endure) {
        t.shield.endure = false;
        saved = " Resiste con 1 PS!";
      } else {
        const p = this.passives(t).find((x) => x.survives && !t.once.includes("survives"));
        if (p) {
          t.once.push("survives");
          saved = ` ${this.abilityName(t) && this.book.abilities[t.ability!]?.fx?.survives ? this.abilityName(t) : "Il suo strumento"}: resta con 1 PS!`;
        }
      }
      if (saved) left = 1;
    }
    t.hp = Math.max(0, left);
    this.say("hit", `${text}: ${plural(n, "danno", "danni")}.${tail}${saved}`, { side: t.side, mon: t.id, dice, n, ...(move ? { type: move.type } : {}) });
    if (by) {
      t.hurt = true;
      t.hurt_by = by.id;
      if (!by.hits.includes(t.id)) by.hits.push(t.id);
    }
    if (t.hp <= 0) this.faint(t, by, move);
    if (by && move) this.touched(t, by, move, n);
    if (t.hp > 0) this.berries(t);
  }

  private whenHit(t: Mon, type: PkType, move: BookMove) {
    this.passives(t).forEach((x, i) => {
      const w = x.when_hit;
      if (!w || (w.types.length ? !w.types.includes(type) : !move.category.startsWith(w.category ?? "fisica"))) return;
      const k = `hit${i}`;
      if ((t.count[k] ?? 0) >= w.max) return;
      t.count[k] = (t.count[k] ?? 0) + 1;
      if (w.dice) t.marks[`fired_${type}`] = SCENE;
      else for (const s of w.stats) t.own[s] = (t.own[s] ?? 0) + w.by;
      this.say("info", `${this.abilityName(t)}: ${this.who(t)} ne esce più forte.`, { side: t.side, mon: t.id });
    });
  }

  /** What a blow sets off: abilities, items, rage. */
  private touched(t: Mon, by: Mon, move: BookMove, n: number) {
    if (t.hp > 0) {
      this.whenHit(t, this.typeOf(by, move), move);
      if (n > 0 && t.marks.rage && (t.count.rage ?? 0) < 3) {
        t.count.rage = (t.count.rage ?? 0) + 1;
        t.up.forza = Math.max(t.up.forza ?? 0, 0) + 1;
        this.say("info", `L'ira di ${this.who(t)} cresce: Forza +1.`, { side: t.side, mon: t.id });
      }
    }
    if (!this.contact(move) || by.hp <= 0) return;
    for (const x of this.passives(t)) {
      const c = x.contact;
      if (!c) continue;
      if (c.hp) this.hurt(by, c.hp, `Toccare ${this.who(t)} ferisce ${this.who(by)}`);
      if (c.boost && !t.once.includes("contact")) {
        t.once.push("contact");
        this.boost(by, c.boost.stats, c.boost.by, t);
      }
      if (c.status && by.hp > 0) {
        const r = this.lucky(c.chance);
        if (r.hit) this.afflict(by, c.status[this.dice.pick(c.status.length)]!, c.degree ?? 1, t, r.rolled);
      }
    }
    for (const x of this.passives(by)) if (x.touch && t.hp > 0) {
      const r = this.lucky(x.touch.chance);
      if (r.hit) this.afflict(t, x.touch.status, 1, by, r.rolled);
    }
  }

  private faint(t: Mon, by?: Mon, move?: BookMove) {
    if (t.human) {
      this.say("faint", `${this.who(t)} perde i sensi.`, { side: t.side, mon: t.id });
      this.offField(t);
      rest(t);
      // Who gave the orders is no longer a threat: the wild ones let that team be.
      return this.depart(t.team, other(t.side), `${t.name} è a terra e i suoi Pokémon lo portano al sicuro`);
    }
    this.say("faint", `${this.who(t)} non può più lottare.`, { side: t.side, mon: t.id });
    const b = this.b;
    t.status = {};
    const ends = this.passives(t).find((x) => x.ends)?.ends;
    this.offField(t);
    rest(t);
    if (by && move && ends && this.contact(move) && by.hp > 0) this.hurt(by, ends, `${this.who(t)} esplode e ferisce ${this.who(by)}`);
    if (by && by.hp > 0) for (const x of this.passives(by)) if (x.knock_out && (by.count.knock_out ?? 0) < 3) {
      by.count.knock_out = (by.count.knock_out ?? 0) + 1;
      for (const s of x.knock_out) by.own[s] = (by.own[s] ?? 0) + 1;
      this.say("info", `${this.abilityName(by)}: la Forza di ${this.who(by)} aumenta.`, { side: by.side, mon: by.id });
    }
    const left = ([0, 1] as Side[]).map((s) => this.stands(s));
    if ((left[0] && left[1]) || b.over) return;
    // Both down with the same blow: a draw.
    if (!left[0] && !left[1]) return this.finish(null, "sono caduti insieme");
    const lost = b.teams.filter((x) => x.side === (left[0] ? 1 : 0));
    this.finish(left[0] ? 0 : 1, lost[0]!.trainer ? `${and(lost.map((x) => x.name))} non ${lost.length > 1 ? "hanno" : "ha"} più Pokémon in grado di lottare` : Object.values(this.b.mons).filter((x) => x.side === t.side).length > 1 ? "tutto il branco è a terra" : `${t.name} è a terra`);
  }

  private offField(m: Mon) {
    const t = this.team(m);
    t.active = t.active.filter((id) => id !== m.id);
    delete t.next[m.id];
  }

  /** A wild one leaves for good; with nobody left on its side the battle is over. */
  private away(m: Mon, winner: Side | null, why: string) {
    m.gone = true;
    this.offField(m);
    if (this.stands(m.side)) this.say("info", `${why}.`, { side: m.side, mon: m.id });
    else this.finish(winner, why);
  }
  /** A trainer leaves with the whole team: the companions, if any, fight on. */
  private depart(team: number, winner: Side | null, why: string) {
    const t = this.b.teams[team]!;
    t.gone = true;
    for (const id of t.active) rest(this.mon(id));
    t.active = [];
    if (this.stands(t.side)) this.say("info", `${why}.`, { side: t.side });
    else this.finish(winner, why);
  }

  /** Stopped from outside. */
  halt() {
    this.finish(null, "interrotta");
  }

  private finish(winner: Side | null, why: string) {
    this.b.over = { winner, why };
    this.b.ask = null;
    this.b.tasks = [];
    this.say("over", `La lotta è finita: ${why}.`);
  }

  heal(m: Mon, n: number, limit: number): number {
    if (m.hp <= 0) return 0;
    if (m.marks.no_heal) {
      this.say("info", `${this.who(m)} non può recuperare PS.`, { side: m.side, mon: m.id });
      return 0;
    }
    const got = Math.max(0, Math.min(n, m.max - m.hp, limit - m.healed));
    m.hp += got;
    m.healed += got;
    this.say("heal", got ? `${this.who(m)} recupera ${got} PS.` : `${this.who(m)} non recupera altri PS.`, { side: m.side, mon: m.id, n: got });
    return got;
  }

  /** A held berry is eaten by itself, when it helps (p. 123): no action. */
  private berries(m: Mon) {
    const i = m.held ? this.book.items[m.held] : null;
    const r = i?.berry ? i.remedy : null;
    if (!i || !r || m.hp <= 0) return;
    const cure = r.cures.filter((s) => m.status[s]);
    const hp = typeof r.hp === "number" && r.hp > 0 && m.hp <= Math.floor(m.max / 2) && m.healed < HEAL_CAP && !m.marks.no_heal;
    if (!cure.length && !hp) return;
    m.held = null;
    this.say("info", `${this.who(m)} mangia ${i.name}.`, { side: m.side, mon: m.id });
    for (const s of cure) delete m.status[s];
    if (hp) this.heal(m, r.hp as number, HEAL_CAP);
  }

  /** `by` null: nobody did it to it (its own frenzy, a yawn already received). */
  private afflict(t: Mon, status: Status, degree: number, by: Mon | null, dice?: number[]): boolean {
    if (t.hp <= 0) return false;
    const ground = this.b.sides[t.side];
    const no = (why: string) => {
      this.say("info", `${this.who(t)} ${why}.`, { side: t.side, mon: t.id, dice });
      return false;
    };
    const natural: Partial<Record<Status, PkType[]>> = { bruciatura: ["fuoco"], paralisi: ["elettro"], congelamento: ["ghiaccio"], veleno: ["veleno", "acciaio"], intossicazione: ["veleno", "acciaio"] };
    if (natural[status]?.some((x) => t.types.includes(x))) return no(`è immune: non viene ${STATUS_NAME[status]}`);
    if (this.passives(t).some((x) => x.immune_status === "tutti" || x.immune_status?.includes(status))) return no("resiste, grazie alla sua abilità");
    if (this.weather(t) === "sole" && (status === "congelamento" || this.has(t, "sun_veil"))) return no("è al riparo da questo effetto, col sole");
    if (by && by.side !== t.side && (ground.screens.stati || (this.b.terrain?.kind === "nebbioso" && status !== "tentennamento"))) return no("è protetto da questo effetto");
    if (this.b.terrain?.kind === "elettrico" && status === "sonno" && !t.types.includes("volante")) return no("non riesce ad addormentarsi sul campo elettrico");
    const old = t.status[status];
    if (status === "tentennamento") {
      if (t.flinched === this.b.round) return false;
      t.flinched = this.b.round;
      t.status.tentennamento = { n: 1, got: 0 };
      this.say("status", `${this.who(t)} tentenna.`, { side: t.side, mon: t.id, dice });
      return true;
    }
    if (status === "bruciatura") {
      let n = degree || (old ? Math.min(3, old.n + 1) : 1);
      if (this.weather(t) === "pioggia") n = 1;
      if (old && old.n >= n) return no(`è già ${STATUS_NAME[status]}`);
      t.status.bruciatura = { n, got: old?.got ?? 0 };
      this.say("status", `${this.who(t)} è scottato: bruciatura di ${n}° grado.`, { side: t.side, mon: t.id, dice });
      this.hurt(t, n, `La bruciatura ferisce ${this.who(t)}`);
      return true;
    }
    if (status === "veleno" || status === "intossicazione") {
      if (t.status.intossicazione || (old && status === "veleno")) return no("è già avvelenato");
      delete t.status.veleno;
      t.status[status] = { n: 2, got: 0 };
      this.say("status", `${this.who(t)} è ${STATUS_NAME[status]}.`, { side: t.side, mon: t.id, dice });
      this.hurt(t, 2, `Il veleno ferisce ${this.who(t)}`);
      return true;
    }
    if (old) return no(`è già ${STATUS_NAME[status]}`);
    t.status[status] = { n: status === "congelamento" ? (this.b.weather?.kind === "neve" ? 7 : 5) : 1, got: 0 };
    if (["sonno", "congelamento"].includes(status)) {
      t.charge = null;
      delete t.marks.hidden;
    }
    this.say("status", `${this.who(t)} è ${STATUS_NAME[status]}.`, { side: t.side, mon: t.id, dice });
    this.berries(t);
    return true;
  }

  /** Attributes up or down: of the same kind only the largest counts, up and down each on its own. */
  private boost(t: Mon, stats: Stat[], by: number, from: Mon, stack?: { id: string; max: number }) {
    const foe = from.side !== t.side;
    const done: Stat[] = [];
    for (const s of stats) {
      if (by < 0 && foe) {
        if (this.b.sides[t.side].screens.nebbia || this.passives(t).some((x) => x.keeps === "tutti" || x.keeps?.includes(s))) continue;
      }
      const at = by > 0 ? t.up : t.down;
      const n = Math.abs(by);
      if (stack) {
        const k = `${stack.id}_${s}`;
        if ((t.stack[k] ?? 0) >= stack.max) continue;
        t.stack[k] = (t.stack[k] ?? 0) + 1;
        if (t.stack[k]! * n <= (at[s] ?? 0)) continue;
        at[s] = t.stack[k]! * n;
      } else {
        if ((at[s] ?? 0) >= n) continue;
        at[s] = n;
      }
      done.push(s);
    }
    this.say("status", done.length ? `${this.who(t)}: ${and(done.map(statName))} ${by > 0 ? "+" : "−"}${Math.abs(by)}.` : `${this.who(t)}: nessun cambiamento, ha già un effetto pari o maggiore.`, { side: t.side, mon: t.id });
    if (done.length && by < 0 && foe) for (const x of this.passives(t)) if (x.spite && !t.once.includes("spite")) {
      t.once.push("spite");
      for (const s of x.spite.stats) t.own[s] = (t.own[s] ?? 0) + x.spite.by;
      this.say("info", `${this.abilityName(t)}: ${this.who(t)} reagisce, ${and(x.spite.stats.map(statName))} +${x.spite.by}.`, { side: t.side, mon: t.id });
    }
  }

  private apply(e: Op, m: Mon, t: Mon | null, move: BookMove, dealt: number) {
    const on = "who" in e && e.who === "self" ? m : t;
    const rounds = move.fx.rounds || SCENE;
    let chance: number[] | undefined;
    if ("chance" in e && e.chance) {
      let n = e.chance + this.sum(m, "chance");
      if (e.op === "status" && e.status === "congelamento" && (this.b.weather?.kind === "neve" || this.b.weather?.kind === "bufera")) n++;
      if (on && on !== m && this.has(on, "no_chance")) return;
      if (!on || on.hp <= 0) return;
      const r = this.lucky(n);
      if (!r.hit) {
        this.say("roll", `${plural(n, "dado", "dadi")} opportunità: nessun 6.`, { dice: r.rolled });
        return;
      }
      chance = r.rolled;
    }
    const mark = (x: Mon | null, k: string, n = rounds) => {
      if (x && x.hp > 0) x.marks[k] = n;
    };
    switch (e.op) {
      case "boost": {
        const who = e.who === "all" ? [m, ...this.friends(m), ...this.foes(m)] : [on];
        for (const x of who) {
          if (!x || x.hp <= 0 || (e.type && !e.type.some((y) => x.types.includes(y)))) continue;
          this.boost(x, e.stats, e.sun && this.weather(m) === "sole" ? 2 * e.by : e.by, m, e.stack ? { id: move.id, max: e.stack } : undefined);
        }
        return;
      }
      case "blur":
        if (!on || on.hp <= 0) return;
        if (on.blur >= e.by) return this.say("info", `${this.who(on)} vede già poco.`, { side: on.side, mon: on.id });
        on.blur = e.by;
        return this.say("status", `${this.who(on)}: ${plural(e.by, "successo", "successi")} in meno in ogni prova di Precisione.`, { side: on.side, mon: on.id, dice: chance });
      case "status":
        if (on && on.hp > 0) this.afflict(on, e.status, e.degree ?? (e.status === "bruciatura" ? 1 : 0), e.who === "self" ? null : m, chance);
        return;
      case "heal": {
        const w = this.weather(m);
        let hp = e.hp;
        if (e.weather && w) hp = w === "sole" ? 5 : 1;
        if (e.next) {
          m.wish = hp;
          return this.say("info", `Il desiderio di ${this.who(m)} si avvererà all'inizio del prossimo round.`, { side: m.side, mon: m.id });
        }
        this.heal(m, hp, hp > HEAL_CAP ? 5 : HEAL_CAP);
        return;
      }
      case "each_round": mark(m, "regrow"); return this.say("status", `${this.who(m)} recupererà 1 PS alla fine di ogni round.`, { side: m.side, mon: m.id });
      case "drain":
        if (dealt >= 2 && m.hp > 0) this.heal(m, Math.floor(dealt / 2), HEAL_CAP);
        return;
      case "weather":
        this.b.weather = { kind: e.kind, left: rounds };
        return this.say("info", `Cambia il tempo: ${WEATHER_NAME[e.kind]}.`);
      case "terrain":
        this.b.terrain = { kind: e.kind, left: rounds };
        if (e.kind === "nebbioso") for (const x of this.order()) x.status = {};
        return this.say("info", `Il terreno cambia: ${TERRAIN_NAME[e.kind]}.`);
      case "mute":
        this.b.mute[e.type] = rounds;
        return this.say("info", `Le mosse di tipo ${label(e.type)} perdono la loro potenza.`);
      case "screen":
        this.b.sides[m.side].screens[e.kind] = rounds;
        return this.say("info", `Il lato di ${this.who(m)} è protetto: ${{ fisica: "danni fisici −1", speciale: "danni speciali −1", stati: "nessun problema di stato", nebbia: "nessuna riduzione" }[e.kind]}.`, { side: m.side });
      case "hazard":
        this.b.sides[other(m.side)].hazards[e.kind] = true;
        return this.say("info", `Il terreno dalla parte ${m.side === 0 ? "dell'avversario" : "tua"} si riempie di trappole.`, { side: other(m.side) });
      case "sweep": {
        for (const s of e.who === "all" ? ([0, 1] as Side[]) : [m.side]) {
          this.b.sides[s].hazards = {};
          if (e.who === "all") this.b.sides[s].screens = {};
        }
        this.b.terrain = null;
        delete m.marks.trap;
        delete m.marks.leech;
        return this.say("info", "Il campo viene ripulito.");
      }
      case "trap":
        if (!t || t.hp <= 0) return;
        if (t.marks.trap) return this.say("info", `${this.who(t)} è già intrappolato.`, { side: t.side, mon: t.id });
        mark(t, "trap");
        return this.say("status", `${this.who(t)} è intrappolato: danni alla fine di ogni round.`, { side: t.side, mon: t.id });
      case "block":
        if (!t || t.hp <= 0 || move.fx.effects.some((x) => x.op === "trap")) return;
        mark(t, "block");
        return this.say("status", `${this.who(t)} non può lasciare il campo.`, { side: t.side, mon: t.id });
      case "leech":
        if (!t || t.hp <= 0) return;
        if (t.types.includes("erba")) return this.say("info", `${this.who(t)} è immune.`, { side: t.side, mon: t.id });
        if (m.will < 1) return this.say("info", `${this.who(m)} non ha più Volontà: l'effetto non si attiva.`, { side: m.side, mon: m.id });
        if (t.marks.leech) return this.say("info", `${this.who(t)} è già coperto di semi.`, { side: t.side, mon: t.id });
        m.will--;
        mark(t, "leech");
        return this.say("status", `${this.who(m)} spende 1 punto Volontà: ${this.who(t)} perderà PS alla fine di ogni round.`, { side: t.side, mon: t.id });
      case "curse":
        mark(t, "curse");
        return t ? this.say("status", `${this.who(t)} è maledetto: 1 successo in meno in ogni prova.`, { side: t.side, mon: t.id }) : undefined;
      case "yawn":
        if (!t || t.yawn || t.status.sonno) return;
        t.yawn = 1;
        return this.say("status", `${this.who(t)} ha sonno: si addormenterà all'inizio del prossimo round.`, { side: t.side, mon: t.id });
      case "switch": return this.moveSwitch(e.who === "self" ? m : t, m, move);
      case "cure": {
        for (const x of e.who === "all" ? this.order() : [on]) {
          if (!x || x.hp <= 0) continue;
          const had = Object.keys(x.status).length;
          for (const s of e.what ?? (["bruciatura", "congelamento", "paralisi", "veleno", "intossicazione", "sonno"] as Status[])) delete x.status[s];
          if (Object.keys(x.status).length < had) this.say("heal", `${this.who(x)} guarisce dai suoi problemi di stato.`, { side: x.side, mon: x.id });
        }
        return;
      }
      case "reset":
        for (const x of e.who === "all" ? this.order() : [t]) if (x) {
          x.up = {};
          x.down = {};
          x.stack = {};
          x.blur = 0;
        }
        return this.say("info", "Aumenti e riduzioni si azzerano.");
      case "seen":
        mark(t, "seen");
        if (e.ghost) mark(t, "unveiled");
        return t ? this.say("status", `${this.who(t)} non può più schivare.`, { side: t.side, mon: t.id }) : undefined;
      case "agile":
        mark(m, "agile");
        if (move.fx.tags.includes("minimo")) mark(m, "minimised");
        return this.say("status", `${this.who(m)} può schivare fino a 5 volte per round.`, { side: m.side, mon: m.id });
      case "disable":
        if (!t?.last) return this.say("info", "Non c'è nessuna mossa da inibire.");
        t.disabled = t.last;
        return this.say("status", `${this.who(t)} non può più usare ${this.book.moves[t.last]!.name}.`, { side: t.side, mon: t.id });
      case "taunt": mark(t, "taunt"); return t ? this.say("status", `${this.who(t)} è provocato: niente mosse di supporto.`, { side: t.side, mon: t.id }) : undefined;
      case "torment":
        if (!t) return;
        mark(t, "torment");
        t.torment = [...new Set([...t.before, ...t.used])];
        return this.say("status", `${this.who(t)} non può ripetere le mosse appena usate.`, { side: t.side, mon: t.id });
      case "no_heal": mark(t, "no_heal"); return t ? this.say("status", `${this.who(t)} non può recuperare PS.`, { side: t.side, mon: t.id }) : undefined;
      case "charge_type": m.boosted = { type: e.type, dice: e.dice }; return this.say("status", `${this.who(m)} si carica: +${e.dice} dadi alla prossima mossa di tipo ${label(e.type)}.`, { side: m.side, mon: m.id });
      case "lock": m.lock = e.successes; return this.say("status", `${this.who(m)} prende la mira: +${e.successes} successi alla prossima mossa.`, { side: m.side, mon: m.id });
      case "will":
        if (!t) return;
        t.will = Math.max(0, t.will + e.by);
        t.pain_off = 0;
        t.luck = t.fate = false;
        return this.say("status", `${this.who(t)} perde ${-e.by} Volontà, e ciò che ne aveva ottenuto.`, { side: t.side, mon: t.id });
      case "item": return this.item(e.what, m, t);
      case "half_hp": {
        const r = this.dice.dice(Math.max(1, Math.floor(m.hp / 2)));
        return this.hurt(m, r.filter((x) => x >= 4).length, `${this.who(m)} si ferisce da solo`, r);
      }
      case "faint":
        if (m.hp > 0) {
          m.hp = 0;
          this.faint(m);
        }
        return;
      case "none": return this.say("info", "Non succede nulla.");
      case "types":
        if (!on) return;
        if (e.random) {
          const all = ["normale", "acqua", "fuoco", "erba", "elettro", "ghiaccio", "lotta", "veleno", "terra", "volante", "psico", "coleottero", "roccia", "spettro", "drago", "buio", "acciaio", "folletto"] as PkType[];
          on.types = [all[this.dice.pick(all.length)]!, ...on.types.slice(1)];
        } else if (e.set) on.types = [e.set];
        else if (e.add && !on.types.includes(e.add)) on.types = [...on.types.slice(0, 2), e.add];
        on.types = [...new Set(on.types)];
        return this.say("status", `${this.who(on)} ora è di tipo ${on.types.map(label).join("/")}.`, { side: on.side, mon: on.id });
      case "copy_mods":
        if (!t) return;
        m.up = { ...t.up };
        m.down = { ...t.down };
        return this.say("status", `${this.who(m)} prende aumenti e riduzioni di ${this.who(t)}.`, { side: m.side, mon: m.id });
      case "even":
        if (!t) return;
        for (const s of e.stats) {
          const [a, z] = [this.base(m, s), this.base(t, s)];
          this.setBase(m, s, e.swap ? z : Math.floor((a + z) / 2));
          this.setBase(t, s, e.swap ? a : Math.floor((a + z) / 2));
        }
        return this.say("status", `${and(e.stats.map(statName))} ${e.swap ? "scambiati" : "alla pari"} tra i due.`);
      case "ability": mark(t, "no_ability", SCENE); return t ? this.say("status", `L'abilità di ${this.who(t)} non ha più effetto.`, { side: t.side, mon: t.id }) : undefined;
      case "initiative": mark(t, "slow", SCENE); return t ? this.say("status", `${this.who(t)} agirà per ultimo.`, { side: t.side, mon: t.id }) : undefined;
      case "focus": mark(m, "focus", SCENE); return this.say("status", `${this.who(m)} si concentra: i brutti colpi sono più facili.`, { side: m.side, mon: m.id });
      case "rage": mark(m, "rage"); return;
      case "baton": return;
      case "ground":
        for (const x of e.who === "all" ? this.order() : [e.who === "self" ? m : t]) {
          if (!x) continue;
          delete x.marks[e.immune ? "grounded" : "ground_free"];
          mark(x, e.immune ? "ground_free" : "grounded", move.fx.rounds || 1);
        }
        return this.say("status", e.immune ? "Le mosse di tipo Terra non hanno più presa." : "Le mosse di tipo Terra colpiscono chiunque.");
      case "hand_over": {
        if (!t) return;
        const mine = (Object.keys(m.status) as Status[]).filter((s) => s !== "tentennamento");
        for (const s of mine) {
          const n = m.status[s]!.n;
          delete m.status[s];
          this.afflict(t, s, s === "bruciatura" ? n : 0, m);
        }
        return;
      }
    }
  }

  private base(m: Mon, s: Stat) {
    return s === "difesa" ? m.stats.defense : s === "difesa_speciale" ? m.stats.special_defense : m.stats.attributes[s]!;
  }
  private setBase(m: Mon, s: Stat, n: number) {
    if (s === "difesa") m.stats.defense = n;
    else if (s === "difesa_speciale") m.stats.special_defense = n;
    else m.stats.attributes[s] = n;
  }

  private item(what: Extract<Op, { op: "item" }>["what"], m: Mon, t: Mon | null) {
    if (!t) return;
    const name = (id: string) => this.book.items[id]?.name ?? "uno strumento";
    if (what === "give" || what === "swap") {
      if (!m.held && !t.held) return this.say("info", "Nessuno dei due tiene uno strumento.");
      [m.held, t.held] = [t.held, m.held];
      this.say("info", `${this.who(m)} e ${this.who(t)} si scambiano gli strumenti.`);
    } else if (!t.held) return;
    else if (what === "steal") {
      if (m.held) return;
      this.say("info", `${this.who(m)} ruba ${name(t.held)} a ${this.who(t)}.`, { side: t.side, mon: t.id });
      [m.held, t.held] = [t.held, null];
    } else if (what === "drop") {
      this.say("info", `${this.who(t)} perde ${name(t.held)}.`, { side: t.side, mon: t.id });
      t.held = null;
    } else {
      const i = this.book.items[t.held];
      if (!i?.berry) return;
      this.say("info", `${this.who(m)} mangia ${i.name} di ${this.who(t)}.`, { side: t.side, mon: t.id });
      t.held = null;
      for (const s of i.remedy?.cures ?? []) delete m.status[s];
      if (typeof i.remedy?.hp === "number" && i.remedy.hp > 0) this.heal(m, i.remedy.hp, HEAL_CAP);
      return;
    }
    this.berries(m);
    if (t.hp > 0) this.berries(t);
  }

  // ---------- coming and going ----------

  private moveSwitch(who: Mon | null, by: Mon, move: BookMove) {
    const b = this.b;
    if (!who) return;
    const mine = this.team(by);
    if (mine.moved) return this.say("info", "Per questo round il cambio con una mossa è già stato fatto.");
    if (who !== by && this.blocked(who)) return this.say("info", `${this.who(who)} è bloccato e resta in campo.`, { side: who.side, mon: who.id });
    if (who !== by && who.hp <= 0) return;
    mine.moved = true;
    if (who !== by && b.kind === "wild" && who.side === 1) return this.away(who, null, `${who.name} selvatico viene cacciato via`);
    const bench = this.bench(who.team);
    if (!this.team(who).trainer || !bench.length) {
      if (b.kind === "wild" && who === by && who.side === 1) return this.away(who, null, `${who.name} selvatico se ne va`);
      return this.say("info", `${this.who(who)} resta in campo: non c'è nessuno che prenda il suo posto.`, { side: who.side, mon: who.id });
    }
    this.push({ t: "send", team: who.team, how: "move", from: move.fx.effects.some((e) => e.op === "baton") ? `baton:${who.id}` : who.id });
  }

  private askSend(team: number, how: "round" | "move" | "entry", from: string | null) {
    const bench = this.bench(team);
    if (!bench.length) return;
    // Kept for `sent`, which comes back with the answer.
    this.push({ t: "send", team, how, from });
    if (bench.length === 1) return this.sent(team, bench[0]!.id);
    this.b.ask = { side: this.b.teams[team]!.side, team, kind: "send", mon: null, options: bench.map((m) => ({ type: "switch", to: m.id, when: "now" })) };
  }

  private sent(team: number, to: string) {
    const t = this.b.tasks.pop();
    if (t?.t !== "send") throw new Error("engine: nobody was asked to send");
    const old = t.how === "move" ? (t.from ?? "").replace(/^baton:/, "") : "";
    if (old && this.b.teams[team]!.active.includes(old)) this.swap(this.mon(old), to, { keeps: true, baton: !!t.from?.startsWith("baton:") });
    else {
      this.b.teams[team]!.active.push(to);
      const m = this.mon(to);
      this.enter(m, this.b.round + 1);
      this.initiative(m);
      this.entered(m);
    }
  }

  private swap(old: Mon, to: string, o: { fresh?: boolean; keeps?: boolean; baton?: boolean }) {
    const m = this.mon(to);
    const team = this.team(old);
    delete team.next[old.id];
    team.active = team.active.map((id) => (id === old.id ? to : id));
    if (this.b.last === old.id) this.b.last = to;
    this.say("info", `${team.name} richiama ${old.name}.`, { side: old.side });
    if (o.baton) Object.assign(m, { up: { ...old.up }, down: {} });
    if (old.wish) m.wish = old.wish;
    rest(old);
    this.enter(m, this.b.round + (o.fresh ? 1 : 0));
    if (o.keeps) {
      m.init = old.init;
      m.acts = old.acts;
      m.done = old.done;
      m.reacted = old.reacted;
    } else {
      this.initiative(m);
      // Come in half-way through a round: it can only be hit until the next one.
      if (o.fresh) m.acts = MAX_ACTIONS;
    }
    this.entered(m);
  }

  /** `since`: the first round in which it may act. */
  private enter(m: Mon, since: number) {
    m.since = since;
    this.say("enter", `${this.who(m)} entra in campo.`, { side: m.side, mon: m.id });
  }

  /** Traps on the ground, and abilities that start on entering. */
  private entered(m: Mon) {
    if (this.is("irrigatori") && !m.human) m.types = ["acqua"];
    if (this.is("mine")) this.hurt(m, 1, `Una trappola nascosta ferisce ${this.who(m)}`);
    if (m.hp <= 0 || m.human) return;
    const h = this.b.sides[m.side].hazards;
    const grounded = !m.types.includes("volante") && !this.passives(m).some((p) => p.immune?.includes("terra"));
    if (h.punte && grounded) this.hurt(m, 1, `Le punte feriscono ${this.who(m)}`);
    if (h.rocce && m.hp > 0) this.hurt(m, Math.max(0, 1 + (effectiveness("roccia", m.types) ?? 0)), `Le rocce feriscono ${this.who(m)}`);
    if (h.fielepunte && grounded && m.hp > 0) this.afflict(m, this.lucky(1).hit ? "intossicazione" : "veleno", 0, null);
    if (h.rete && grounded && m.hp > 0) {
      m.down.destrezza = Math.max(1, m.down.destrezza ?? 0);
      this.say("status", `${this.who(m)}: Destrezza −1.`, { side: m.side, mon: m.id });
    }
    if (m.hp <= 0) return;
    const a = m.ability ? this.book.abilities[m.ability] : null;
    if (a && !a.fx && m.side === 0) this.say("info", `L'abilità ${a.name} non è ancora automatica: «${a.effect}»`, { side: 0, only: 0 });
    for (const p of this.passives(m)) {
      const e = p.enter;
      if (!e) continue;
      if (e.weather) {
        this.b.weather = { kind: e.weather, left: SCENE };
        this.say("info", `${a?.name}: ${WEATHER_NAME[e.weather]}.`, { side: m.side, mon: m.id });
      }
      if (e.terrain) {
        this.b.terrain = { kind: e.terrain, left: SCENE };
        this.say("info", `${a?.name}: ${TERRAIN_NAME[e.terrain]}.`, { side: m.side, mon: m.id });
      }
      const foes = this.foes(m).filter((x) => x.hp > 0);
      if (e.foe && foes.length) {
        this.say("info", `${a?.name} di ${this.who(m)}.`, { side: m.side, mon: m.id });
        for (const foe of foes) this.boost(foe, e.foe.stats, e.foe.by, m);
      }
      if (e.halve_will) for (const foe of foes) if (!foe.once.includes("pressed")) {
        foe.once.push("pressed");
        foe.will = Math.floor(foe.will / 2);
        this.say("info", `${a?.name}: la Volontà di ${this.who(foe)} si dimezza.`, { side: m.side, mon: m.id });
      }
    }
    this.berries(m);
  }

  // ---------- the end of a round ----------

  private endRound() {
    const b = this.b;
    this.push({ t: "after_end" });
    const w = b.weather?.kind;
    for (const m of this.order()) {
      const over = () => m.hp <= 0 || !!b.over;
      if (m.frenzy) this.calm(m);
      const safe = this.passives(m).some((p) => p.immune_weather === "tutti" || (w && p.immune_weather?.includes(w)));
      if (!over() && w === "sabbia" && !safe && m.cover?.level !== 4 && !m.types.some((t) => ["roccia", "terra", "acciaio"].includes(t))) this.hurt(m, 1, `La sabbia ferisce ${this.who(m)}`);
      if (!over() && w === "bufera" && !safe && m.cover?.level !== 4 && !m.types.includes("ghiaccio")) this.hurt(m, 1, `La grandine ferisce ${this.who(m)}`);
      if (!over() && m.status.bruciatura) {
        const s = m.status.bruciatura;
        this.hurt(m, s.n + (s.more ?? 0), `La bruciatura ferisce ${this.who(m)}`);
        if (s.n === 3) s.more = (s.more ?? 0) + 1;
      }
      if (!over() && m.status.veleno) this.hurt(m, 2, `Il veleno ferisce ${this.who(m)}`);
      if (!over() && m.status.intossicazione) {
        this.hurt(m, m.status.intossicazione.n, `L'intossicazione ferisce ${this.who(m)}`);
        if (m.status.intossicazione) m.status.intossicazione.n++;
      }
      if (!over() && m.marks.trap) {
        const r = this.dice.dice(2);
        this.hurt(m, Math.max(1, r.filter((x) => x >= 4).length), `La morsa ferisce ${this.who(m)}`, r);
      }
      if (!over() && m.marks.leech) {
        const r = this.dice.dice(2);
        const n = Math.min(m.hp, Math.max(1, r.filter((x) => x >= 4).length));
        this.hurt(m, n, `I semi prosciugano ${this.who(m)}`, r);
        const foe = this.foeOf(m);
        if (foe && foe.hp > 0 && !b.over) this.heal(foe, n, HEAL_CAP);
      }
      if (!over()) this.trials(m);
      if (over()) continue;
      if (m.marks.regrow && m.hp < m.max) this.heal(m, 1, HEAL_CAP);
      if (b.terrain?.kind === "erboso" && m.hp < m.max) this.heal(m, 1, HEAL_CAP);
      this.passives(m).forEach((p) => {
        const e = p.each_round;
        if (!e || m.hp <= 0 || (e.weather && !(w && e.weather.includes(w)))) return;
        if (e.hp && e.hp > 0 && m.hp < m.max) {
          if (e.total) {
            if (m.leftovers >= e.total) return;
            if (++m.leftovers >= e.total) m.held = null;
          }
          this.heal(m, e.hp, HEAL_CAP);
        }
        if (e.hp && e.hp < 0) this.hurt(m, -e.hp, `${this.abilityName(m)} ferisce ${this.who(m)}`);
        if (e.stats && (m.count.each ?? 0) < (e.max ?? 1)) {
          m.count.each = (m.count.each ?? 0) + 1;
          for (const s of e.stats) m.own[s] = (m.own[s] ?? 0) + 1;
          this.say("status", `${this.abilityName(m)}: ${and(e.stats.map(statName))} +1 per ${this.who(m)}.`, { side: m.side, mon: m.id });
        }
        if (e.cure) {
          const mine = (Object.keys(m.status) as Status[]).filter((s) => s !== "tentennamento");
          if (!mine.length || (e.cure < 99 && !this.lucky(e.cure).hit)) return;
          if (e.cure >= 99) m.status = {};
          else delete m.status[mine[this.dice.pick(mine.length)]!];
          this.say("heal", `${this.abilityName(m)}: ${this.who(m)} guarisce.`, { side: m.side, mon: m.id });
        }
      });
    }
  }

  /** What the place asks at the end of each round. */
  private trials(m: Mon) {
    const at = { side: m.side, mon: m.id };
    if (this.is("sottacqua") && !m.types.includes("acqua")) {
      const need = 2 * this.b.round;
      const r = this.roll(m, Math.max(1, this.value(m, "vitalita")), 0);
      this.say("roll", `${this.who(m)} trattiene il respiro. Vitalità: ${plural(r.net, "successo", "successi")} su ${need}.`, { ...at, dice: r.rolled });
      if (r.net < need) {
        m.hp = 0;
        return this.faint(m);
      }
    }
    if (this.is("incendio") && !m.types.includes("fuoco")) {
      const r = this.lucky(3);
      if (r.hit) this.afflict(m, "bruciatura", 2, null, r.rolled);
    }
    if (m.hp > 0 && this.is("discarica")) {
      const r = this.lucky(3);
      if (r.hit && !m.status.veleno && !m.status.intossicazione) this.afflict(m, "veleno", 0, null, r.rolled);
    }
    if (m.hp > 0 && this.is("piattaforme") && !this.flying(m)) {
      const r = this.roll(m, Math.max(1, this.value(m, "destrezza") + (m.stats.skills.atletica ?? 0)), 0);
      this.say("roll", `${this.who(m)} cerca l'equilibrio: ${plural(r.net, "successo", "successi")} su 2.`, { ...at, dice: r.rolled });
      if (r.net < 2) this.hurt(m, 2, `La caduta ferisce ${this.who(m)}`);
    }
  }

  private afterEnd() {
    const b = this.b;
    const tick = (o: Record<string, number | undefined>) => {
      for (const [k, n] of Object.entries(o)) if (n !== undefined && n < SCENE) {
        if (n <= 1) delete o[k];
        else o[k] = n - 1;
      }
    };
    for (const s of b.sides) tick(s.screens as Record<string, number>);
    tick(b.mute as Record<string, number>);
    for (const m of this.order()) tick(m.marks);
    for (const k of ["weather", "terrain"] as const) {
      const x = b[k];
      if (!x || x.left >= SCENE) continue;
      if (--x.left <= 0) {
        this.say("info", k === "weather" ? "Il tempo torna normale." : "Il terreno torna normale.");
        b[k] = null;
      }
    }
    this.push({ t: "round" });
    for (const [i, team] of b.teams.entries()) {
      const h = team.step === "out" ? this.human(i) : null;
      if (team.step === "out") delete team.step;
      if (h) {
        this.offField(h);
        rest(h);
        this.say("info", `${team.name} torna al sicuro, dietro i suoi Pokémon.`, { side: team.side });
      }
      for (const m of team.active.map((id) => this.mon(id))) {
        if (b.over) return;
        if (!team.active.includes(m.id)) continue;
        const to = team.next[m.id];
        if (team.flee || m.flees) this.runAway(i, m);
        else if (to && this.mon(to).hp > 0 && !this.blocked(m)) {
          team.active = team.active.map((id) => (id === m.id ? to : id));
          this.say("info", `${team.name} richiama ${m.name}.`, { side: team.side });
          const wish = m.wish;
          rest(m);
          const n = this.mon(to);
          n.wish = wish;
          this.enter(n, b.round + 1);
          this.initiative(n);
          this.entered(n);
        }
      }
    }
  }

  /** The race at the end of the round: a trainer runs for the whole team, a wild one for itself. */
  private runAway(i: number, m: Mon) {
    const team = this.b.teams[i]!;
    const quick = (x: Mon) => Math.max(1, this.value(x, "destrezza") + (x.stats.skills.atletica ?? 0));
    team.flee = m.flees = false;
    // The fastest of those left behind is the one that gives chase.
    const foe = this.foes(m).sort((x, y) => quick(y) - quick(x))[0];
    const mine = this.dice.dice(team.trainer ? Math.max(1, team.trainer.athletics) : quick(m));
    const theirs = foe ? this.dice.dice(quick(foe)) : [];
    const [x, y] = [mine, theirs].map((r) => r.filter((d) => d >= 4).length) as [number, number];
    const ok = !(team.trainer ? team.active.some((id) => this.blocked(this.mon(id))) : this.blocked(m)) && (!foe || x > y);
    this.say("roll", `Fuga: ${plural(x, "successo", "successi")} contro ${y}. ${ok ? "Ce la fa!" : "Non ci riesce."}`, { dice: mine, side: team.side });
    if (!ok) return;
    const why = `${team.trainer ? team.name : this.who(m)} si allontana dalla lotta`;
    if (team.trainer) this.depart(i, null, why);
    else this.away(m, null, why);
  }
}
