import { seal, sealBonus, sealDice, sealNeed, type Seal } from "./capture";
import type { ItemEntry, MoveEntry, SpeciesEntry } from "./data";
import { coverage, abilityFx, heldFx, moveFx, remedy, SCENE, type Coverage, type Hazard, type MoveFx, type Op, type Passive, type Remedy, type Stat, type Status, type Terrain, type Weather } from "./effects";
import { ATTRIBUTES, label, moveDice, pokemonStats, rankIndex, type Pokemon, type PokemonStats } from "./rules";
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
  id: string; side: Side; name: string; species: string; types: PkType[]; portrait: string | null; sprite: string | null; rank: Rank; nature: string; weight: number;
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
  charge: { move: string; net: number; crit: boolean } | null;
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
}

export interface Trainer {
  name: string;
  /** Acume + Medicina, Destrezza + Atletica. */
  medicine: number; athletics: number;
  /** Destrezza or Forza + Lancio, for the Balls. */
  throwing?: number;
}
interface Team {
  name: string;
  /** null: a wild one, nobody gives it orders. */
  trainer: Trainer | null;
  active: string | null;
  acts: number; swaps: number; moved: boolean;
  /** Who goes in when the round ends. */
  next: string | null;
  flee: boolean;
  hazards: Partial<Record<Hazard, boolean>>;
  screens: Partial<Record<"fisica" | "speciale" | "stati" | "nebbia", number>>;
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
}

type Task =
  | { t: "start" } | { t: "round" } | { t: "next" } | { t: "end" } | { t: "after_end" }
  | { t: "turn"; mon: string }
  | { t: "roll"; play: Play }
  | { t: "react"; play: Play }
  | { t: "resolve"; play: Play }
  | { t: "late"; by: string; move: string; level: number }
  | { t: "send"; side: Side; how: "round" | "move" | "entry"; from: string | null };

export type Option =
  | { type: "move"; move: string; dice: number; need: number; minus: number; damage: number | null; eff: number | null; hits: number; coverage: Coverage; level?: number; why?: string }
  | { type: "hold" } | { type: "finish" }
  | { type: "switch"; to: string; when: "now" | "end"; costs?: boolean; why?: string }
  | { type: "item"; item: string; targets: string[]; max: number }
  | { type: "flames"; dice: number; need: number } | { type: "ice"; move: string; dice: number }
  | { type: "flee"; why?: string } | { type: "leave" }
  | { type: "ball"; item: string; dice: number; need: number; seal: number | null; wants: number; bonus: number }
  | { type: "take" }
  | { type: "dodge"; dice: number; need: number; minus: number }
  | { type: "clash"; move: string; dice: number; need: number; minus: number; eff: number | null }
  | { type: "will"; use: "pain" | "luck" | "fate" };

export interface Ask {
  side: Side;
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
  sides: [Team, Team];
  mons: Record<string, Mon>;
  last: Side | null;
  weather: { kind: Weather; left: number } | null;
  terrain: { kind: Terrain; left: number } | null;
  mute: Partial<Record<PkType, number>>;
  tasks: Task[];
  ask: Ask | null;
  over: { winner: Side | null; why: string } | null;
  /** What the place and the hour add to the Ball of the dark. */
  dark?: number;
  /** The wild one, caught with this Ball; `fainted`: when it was already down. */
  caught?: { mon: string; item: string; fainted: boolean };
}

export interface MonInput {
  id: string; pokemon: Pick<Pokemon, "attributes" | "social" | "skills" | "rank" | "nature" | "nickname" | "moves" | "happiness" | "loyalty">;
  species: SpeciesEntry; ability: string | null; held: string | null; hp?: number; will?: number;
  /** What it was already suffering from. */
  status?: Status[];
  /** Ranks above its trainer's (growth.ts). */
  gap?: number;
}
export interface TeamInput { name: string; trainer: Trainer | null; mons: MonInput[]; bag?: Team["bag"] }

/** Damage of poison, HP of the ice: how a problem already there begins. */
const STARTS: Partial<Record<Status, number>> = { congelamento: 5, veleno: 2, intossicazione: 2 };

const mid = ([a, b]: readonly number[], share: number) => Math.round(a! + (b! - a!) * share);

function makeMon(i: MonInput, side: Side, book: Book, settings: PokeroleSettings): Mon {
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
    id: i.id, side, name: p.nickname || s.full_name, species: s.full_name, types: s.types as PkType[], portrait: s.portrait, sprite: s.sprite, rank: p.rank, nature: p.nature, weight: s.weight_kg ?? 0,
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

/** What leaves with it when it goes back into its ball. */
function rest(m: Mon) {
  Object.assign(m, {
    up: {}, down: {}, own: {}, stack: {}, blur: 0, marks: {}, disabled: null, torment: [], lock: 0, boosted: null, shield: null, charge: null, frenzy: null, yawn: 0, wish: 0, took: null, ever: [], last: null, before: [], used: [], times: {},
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

export class Engine {
  readonly events: Event[] = [];
  constructor(readonly b: Battle, readonly book: Book, private dice: Dice) {}

  static start(kind: Battle["kind"], teams: [TeamInput, TeamInput], book: Book, settings: PokeroleSettings, dice: Dice, dark = 0): Engine {
    const mons: Record<string, Mon> = {};
    const sides = teams.map((t, side) => {
      for (const m of t.mons) mons[m.id] = makeMon(m, side as Side, book, settings);
      const first = t.mons.find((m) => mons[m.id]!.hp > 0);
      return { name: t.name, trainer: t.trainer, active: first?.id ?? null, acts: 0, swaps: 0, moved: false, next: null, flee: false, hazards: {}, screens: {}, bag: t.bag ?? [] };
    }) as [Team, Team];
    const e = new Engine({ kind, settings, round: 0, turn: 0, sides, mons, last: null, weather: null, terrain: null, mute: {}, tasks: [{ t: "start" }], ask: null, over: null, ...(dark ? { dark } : {}) }, book, dice);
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
  active(side: Side): Mon | null {
    const id = this.b.sides[side].active;
    return id ? this.mon(id) : null;
  }
  foeOf(m: Mon) {
    return this.active(other(m.side));
  }
  /** Its name, and whose it is when it is not the player's. */
  who(m: Mon) {
    return m.side === 0 ? m.name : `${m.name} ${this.b.kind === "wild" ? "selvatico" : "avversario"}`;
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
  aim(m: Mon, move: BookMove): { dice: number; minus: number } | null {
    const base = moveDice(this.entry(move), { ...m.stats, attributes: this.attributes(m) } as PokemonStats, m.rank, m.types).accuracy;
    if (base === null) return null;
    let dice = base + this.value(m, "precisione");
    if (move.fx.repeat > 1) dice += this.sum(m, "multi_accuracy");
    const foe = this.foeOf(m);
    const physical = move.category.startsWith("fisica");
    let low = move.fx.low + (physical ? this.sum(m, "low") : 0);
    if (low > 0) dice += this.sum(m, "low_dice");
    if (foe && move.fx.target === "foe") low += this.sum(foe, "blurred");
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

  choose(side: Side, c: Choice) {
    const a = this.b.ask;
    if (!a || a.side !== side) throw new Error("bad_request: non tocca a te scegliere");
    const o = a.options.find((x) =>
      x.type === c.type && (!("move" in x) || x.move === c.move) && (!("to" in x) || (x.to === c.to && x.when === (c.when ?? "now"))) && (!("item" in x) || (x.item === c.item && (!("targets" in x) || x.targets.includes(c.target ?? "")))) && (x.type !== "will" || x.use === c.use));
    if (!o) throw new Error("bad_request: questa scelta non è possibile adesso");
    if ("why" in o && o.why) throw new Error(`bad_request: ${o.why}`);
    if (o.type === "will") {
      this.spendWill(this.mon(a.mon!), o.use);
      this.again(a);
      return;
    }
    this.b.ask = null;
    const m = a.mon ? this.mon(a.mon) : null;
    if (a.kind === "act") this.act(m!, o, c);
    else if (a.kind === "react") this.react(m!, o);
    else if (a.kind === "late") {
      if (o.type === "move") {
        m!.reacted = this.b.turn;
        this.push({ t: "roll", play: this.play(m!, o.move, { level: this.lateLevel(m!, this.book.moves[o.move]!), late: true, to: a.play!.by }) });
      }
    } else if (o.type === "switch") this.sent(side, o.to);
    this.run();
  }

  /** The same question, after something small changed. */
  private again(a: Ask) {
    const top = this.b.tasks;
    if (a.kind === "act") this.askAct(this.mon(a.mon!));
    else if (a.kind === "react") {
      const t = top.at(-1);
      if (t?.t === "resolve") this.askReact(t.play);
    } else if (a.kind === "late" && a.play) this.askLate(a.play.by, a.play.move, a.play.level);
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
      case "react": return this.askReact(t.play);
      case "resolve": return this.resolve(t.play);
      case "late": return this.askLate(t.by, t.move, t.level);
      case "end": return this.endRound();
      case "after_end": return this.afterEnd();
      case "send": return this.askSend(t.side, t.how, t.from);
    }
  }

  // ---------- rounds and turns ----------

  private begin() {
    const [a, z] = [this.active(0), this.active(1)];
    if (!a || !z) {
      this.finish(a ? 0 : z ? 1 : null, "non c'è nessuno in grado di lottare");
      return;
    }
    this.say("info", this.b.kind === "wild" ? `${z.name} selvatico sbarra la strada: entra in campo ${a.name}.` : `${this.b.sides[1].name} sfida ${this.b.sides[0].name}.`);
    this.push({ t: "round" });
    this.enter(a, 1);
    this.enter(z, 1);
    this.initiative(a, z);
    this.entered(a);
    this.entered(z);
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
    return ([0, 1] as Side[]).flatMap((s) => this.active(s) ?? []).sort((x, y) => (y.marks.slow ? 0 : 1) - (x.marks.slow ? 0 : 1) || y.init - x.init || y.score - x.score || x.side - y.side);
  }

  private newRound() {
    const b = this.b;
    if (b.round >= MAX_ROUNDS) {
      this.finish(null, `dopo ${MAX_ROUNDS} round nessuno ha vinto`);
      return;
    }
    // An empty place is filled first.
    for (const side of [0, 1] as Side[]) {
      if (!b.sides[side].active) {
        this.push({ t: "send", side, how: "round", from: null }, { t: "round" });
        return;
      }
    }
    b.round++;
    b.last = null;
    this.say("round", `Round ${b.round}`);
    for (const s of b.sides) Object.assign(s, { acts: 0, swaps: 0, moved: false, flee: false, next: null });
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
    // The one after who played last.
    const at = b.last === null ? -1 : order.findIndex((m) => m.side === b.last);
    const next = [...order.slice(at + 1), ...order.slice(0, at + 1)].find((m) => !this.out(m))!;
    b.last = next.side;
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
      const play = this.play(m, c.move, { net: c.net, crit: c.crit, charged: true });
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
    if (!m.gap) return true;
    if (m.heard?.round !== this.b.round) {
      const first = !m.heard;
      const trainer = this.b.sides[m.side].name;
      const rolled = m.gap === 1 && m.loyalty >= OBEYS ? this.dice.dice(m.loyalty) : [];
      const n = rolled.filter((x) => x >= 4).length;
      m.heard = { round: this.b.round, listens: n >= OBEYS };
      if (rolled.length) this.say("roll", `${this.who(m)}, Lealtà: ${plural(n, "successo", "successi")} su ${OBEYS}: ${n >= OBEYS ? `per questo round ascolta ${trainer}` : `non ascolta ${trainer} e fa di testa sua`}.`, { dice: rolled, side: m.side, mon: m.id });
      else if (first) this.say("info", `${this.who(m)} non si fida di ${trainer} e fa di testa sua.`, { side: m.side, mon: m.id });
    }
    return m.heard.listens;
  }

  // ---------- choices of a turn ----------

  /** Why a move cannot be used now; null = it can. */
  usable(m: Mon, move: BookMove): string | null {
    const fx = move.fx;
    const foe = this.foeOf(m);
    if (!move.accuracy.traits?.length || !move.accuracy.skills?.length) return "la sua precisione si decide a voce: non è ancora automatica";
    if (move.coverage === "manuale") return "il suo effetto non è ancora automatico";
    if (fx.target === "ally") return "serve un alleato in campo";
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
    if (fx.effects.some((e) => e.op === "item" && e.what === "give") && (!m.held || foe?.held)) return "serve uno strumento da dare a chi non ne ha";
    if (foe && fx.dice?.startsWith("last") && this.damageDice(m, foe, move, false) === null) return "prima deve subire una mossa adatta";
    if (fx.dice === "difference" && foe && foe.max <= m.hp) return "ha troppi PS perché funzioni";
    const me = this.b.sides[m.side];
    if (move.category === "supporto" && fx.effects.length && fx.effects.every((e) => e.op === "switch")) {
      const who = fx.effects.some((e) => e.op === "switch" && e.who === "self") ? m.side : other(m.side);
      if (me.moved) return "un solo cambio con le mosse per round";
      if (!(who !== m.side && this.b.kind === "wild") && !this.bench(who).length) return "non c'è nessuno con cui fare il cambio";
    }
    return null;
  }

  private option(m: Mon, move: BookMove, level?: number): Extract<Option, { type: "move" }> {
    const why = this.usable(m, move);
    const foe = this.foeOf(m);
    const a = this.aim(m, move);
    const d = foe && move.category !== "supporto" ? this.damageDice(m, foe, move, false, { guess: true }) : null;
    return {
      type: "move", move: move.id, dice: a?.dice ?? 0, minus: a?.minus ?? 0, need: m.acts + 1, damage: d ? (d.fixed ?? d.dice) : null, eff: d && foe ? this.against(m, foe, move, { seen: true }) : 0,
      hits: Math.min(move.fx.repeat, MAX_ACTIONS - m.acts), coverage: move.coverage, ...(level ? { level } : {}), ...(why ? { why } : {}),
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
  bench(side: Side): Mon[] {
    return Object.values(this.b.mons).filter((x) => x.side === side && x.hp > 0 && x.id !== this.b.sides[side].active);
  }
  private blocked(m: Mon) {
    return !!(m.marks.block || m.marks.trap) && !this.has(m, "free") && !m.types.includes("spettro");
  }

  private askAct(m: Mon) {
    const team = this.b.sides[m.side];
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
    if (team.trainer) {
      const why = this.blocked(m) ? "è bloccato in campo" : undefined;
      const costs = team.swaps >= 2;
      for (const x of this.bench(m.side)) {
        if (!costs || team.acts < MAX_ACTIONS) options.push({ type: "switch", to: x.id, when: "now", ...(costs ? { costs } : {}), ...(why ? { why } : {}) });
        options.push({ type: "switch", to: x.id, when: "end", ...(why ? { why } : {}) });
      }
      if (team.acts < MAX_ACTIONS) for (const i of team.bag) {
        const r = this.book.items[i.id]?.remedy;
        if (!r || i.qty < 1) continue;
        const targets = (r.revives ? Object.values(this.b.mons).filter((x) => x.side === m.side && x.hp <= 0) : [m].filter((x) => (r.hp !== 0 && x.hp < x.max && !x.marks.no_heal && (r.free || x.healed < HEAL_CAP)) || r.cures.some((s) => x.status[s]))).map((x) => x.id);
        if (targets.length) options.push({ type: "item", item: i.id, targets, max: r.hp === "doses" ? Math.min(i.doses ?? 0, HEAL_CAP - m.healed, m.max - m.hp) : 1 });
      }
      if (team.acts < MAX_ACTIONS) options.push(...this.balls(m.side));
      if (this.b.kind === "wild") options.push({ type: "flee", ...(why ? { why } : {}) });
      options.push({ type: "leave" });
    }
    else if (this.b.kind === "wild" && !this.blocked(m)) options.push({ type: "flee" });
    options.push(...this.wills(m));
    this.b.ask = { side: m.side, kind: "act", mon: m.id, options, ...(this.listens(m) ? {} : { unruly: true }) };
  }

  private act(m: Mon, o: Option, c: Choice) {
    const team = this.b.sides[m.side];
    m.hold = false;
    if (m.frenzy && !(o.type === "move" && o.move === m.frenzy.move) && o.type !== "hold") this.calm(m);
    if (o.type === "move") {
      const play = this.play(m, o.move, { hits: Math.max(1, Math.min(c.hits ?? (this.book.moves[o.move]!.fx.repeat === 5 ? 1 : o.hits), o.hits)) });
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
        team.next = o.to;
        this.say("info", `${team.name} prepara un cambio per la fine del round.`, { side: m.side, only: m.side });
        return;
      }
      if (o.costs) team.acts++;
      team.swaps += 2;
      this.swap(m.side, o.to, { fresh: true });
    } else if (o.type === "item") this.useItem(m, o, c);
    else if (o.type === "ball") this.throwBall(m.side, o);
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
      team.flee = true;
      m.done = true;
      this.say("info", `${team.trainer ? team.name : this.who(m)} si prepara a scappare alla fine del round.`, { side: m.side });
    } else if (o.type === "leave") this.finish(other(m.side), `${team.name} lascia la lotta`);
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
    const team = this.b.sides[m.side];
    const item = this.book.items[o.item]!;
    const r = item.remedy!;
    const target = this.mon(c.target!);
    team.acts++;
    // The Pokémon stays still while it is treated; reviving one of the bench asks nothing of the one fighting.
    if (target.id === m.id) m.acts++;
    const rolled = this.dice.dice(Math.max(1, team.trainer!.medicine));
    const net = rolled.filter((x) => x >= 4).length;
    const ok = net >= team.acts;
    this.say("roll", `${team.name} usa ${item.name} su ${this.who(target)}. Medicina: ${plural(net, "successo", "successi")} su ${team.acts}${ok ? "" : ": non riesce a darglielo, e se lo tiene"}.`, { dice: rolled, side: m.side });
    if (!ok) return;
    const at = team.bag.findIndex((x) => x.id === o.item);
    const slot = team.bag[at]!;
    let hp = r.hp === "all" ? target.max : r.hp;
    if (hp === "doses") {
      hp = Math.max(1, Math.min(c.qty ?? o.max, o.max));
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
  private balls(side: Side, foe = this.active(other(side))): Extract<Option, { type: "ball" }>[] {
    const team = this.b.sides[side];
    if (this.b.kind !== "wild" || !team.trainer || !foe) return [];
    return team.bag.flatMap((i) => {
      const s = this.book.items[i.id]?.seal;
      if (!s || i.qty < 1) return [];
      return [{ type: "ball", item: i.id, dice: Math.max(1, team.trainer!.throwing ?? 1), need: foe.hp > 0 ? team.acts + 1 : 0, seal: s.sure ? null : sealDice(s, foe, this.value(foe, "destrezza"), this.b.round, this.b.dark ?? 0), wants: sealNeed(foe.rank), bonus: sealBonus(foe) }];
    });
  }

  private takeBall(side: Side, item: string) {
    const bag = this.b.sides[side].bag;
    const at = bag.findIndex((x) => x.id === item);
    if (--bag[at]!.qty <= 0) bag.splice(at, 1);
  }

  /** An action of the trainer: the throw, what the wild one does about it, the seal. */
  private throwBall(side: Side, o: Extract<Option, { type: "ball" }>) {
    const team = this.b.sides[side];
    const foe = this.active(other(side))!;
    const name = this.book.items[o.item]!.name;
    team.acts++;
    this.takeBall(side, o.item);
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
    if (!foe.status.sonno && !foe.status.congelamento && !foe.marks.seen && foe.acts < MAX_ACTIONS && foe.dodges < 1 && evade >= 2 * (net + minus)) {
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
    this.sealRoll(side, foe, o);
  }

  private sealRoll(side: Side, foe: Mon, o: Extract<Option, { type: "ball" }>) {
    const team = this.b.sides[side];
    const name = this.book.items[o.item]!.name;
    const rolled = o.seal === null ? [] : this.dice.dice(o.seal);
    const total = rolled.filter((x) => x >= 4).length + o.bonus;
    if (o.seal === null || total >= o.wants) {
      this.say("roll", o.seal === null ? `${name} si chiude e non si riapre.` : `La Ball trema… Sigillo: ${plural(total, "successo", "successi")} su ${o.wants}${o.bonus ? `, ${o.bonus} perché è indebolito` : ""}. Tiene!`, { dice: rolled, side });
      this.b.caught = { mon: foe.id, item: o.item, fainted: foe.hp <= 0 };
      if (this.b.over) this.say("over", `${foe.name} è catturato!`);
      else this.finish(side, `${foe.name} è catturato`);
      return;
    }
    const broken = total <= o.wants - 3;
    if (!broken) (team.thrown ??= []).push(o.item);
    this.say("roll", `La Ball trema… Sigillo: ${plural(total, "successo", "successi")} su ${o.wants}${o.bonus ? `, ${o.bonus} perché è indebolito` : ""}. ${foe.name} si libera${broken ? ", e la Ball si rompe" : ""}.`, { dice: rolled, side });
  }

  /** The wild one is down: what is left is to try with a Ball, without any help from its state. */
  afterBalls(): Extract<Option, { type: "ball" }>[] {
    const down = this.b.over?.winner === 0 && !this.b.caught ? Object.values(this.b.mons).find((m) => m.side === 1 && m.hp <= 0) : undefined;
    return down ? this.balls(0, down) : [];
  }
  sealFallen(item: string) {
    const o = this.afterBalls().find((x) => x.item === item);
    if (!o) throw new Error("bad_request: questa Ball adesso non si può lanciare");
    const foe = Object.values(this.b.mons).find((m) => m.side === 1)!;
    this.takeBall(0, item);
    this.say("info", `${this.b.sides[0].name} posa ${this.book.items[item]!.name} accanto a ${foe.name}, che è svenuto.`, { side: 0 });
    this.sealRoll(0, foe, o);
  }

  // ---------- playing a move ----------

  private play(m: Mon, move: string, over: Partial<Play> = {}): Play {
    return { by: m.id, side: m.side, move, level: 0, late: false, to: null, net: 0, crit: false, stopped: false, hits: 1, hit: 1, landed: 0, charged: false, ...over };
  }

  private inField(m: Mon) {
    return this.b.sides[m.side].active === m.id && m.hp > 0;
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
    const a = this.aim(m, move)!;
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
    let after: Task[] = next.length ? [] : [{ t: "late", by: m.id, move: move.id, level: p.level }];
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
      m.charge = { move: move.id, net: p.net, crit: p.crit };
      if (fx.charge.hidden) m.marks.hidden = SCENE;
      this.say("info", `${this.who(m)} raccoglie le forze${fx.charge.hidden ? " e sparisce dalla portata dell'avversario" : ""}: il colpo arriva al prossimo turno.`, { side: m.side, mon: m.id });
      return;
    }
    if (next.length) next[0] = { t: "roll", play: { ...p, hit: p.hit + 1, landed: p.landed + 1 } };
    p.landed++;
    this.push({ t: "react", play: p }, { t: "resolve", play: p }, ...next, ...after);
  }

  /** A confused Pokémon whose action fails hurts itself. */
  private fumble(m: Mon) {
    if (m.status.confusione && !m.marks.clear_head && m.hp > 0) this.hurt(m, 1, `${this.who(m)}, confuso, si colpisce da solo`);
  }

  // ---------- reactions ----------

  private aimsAt(p: Play): Mon | null {
    const fx = this.book.moves[p.move]!.fx;
    return fx.target === "foe" ? this.active(other(p.side)) : null;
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

  private askReact(p: Play) {
    const m = this.active(other(p.side));
    const by = this.mon(p.by);
    if (!this.canReact(m) || p.late) return;
    const move = this.book.moves[p.move]!;
    const target = this.aimsAt(p);
    const options: Option[] = [];
    if (target && !this.missesHidden(p, target) && p.level < 6) {
      const agile = m.marks.agile || this.passives(m).some((x) => x.agile && this.weather(m) && x.agile.includes(this.weather(m)!));
      const minus = this.pain(m) + this.troubles(m);
      if (!this.social(move) && !move.fx.sure && !m.marks.seen && m.dodges < (agile ? MAX_ACTIONS : 1)) {
        options.push({ type: "dodge", dice: Math.max(1, m.stats.evasion - m.stats.attributes.destrezza! + this.value(m, "destrezza")), need: p.net, minus });
      }
      const harms = move.category !== "supporto" && !move.fx.ignore_defence && move.fx.fixed === null && !this.social(move);
      if (harms && !m.clashed) for (const id of m.moves) {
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
      side: m.side, kind: "react", mon: m.id, options: [{ type: "take" }, ...options, ...this.wills(m)], ...(this.listens(m) ? {} : { unruly: true }),
      play: { by: p.by, move: p.move, net: p.net, crit: p.crit, level: p.level },
    };
  }
  private reactionLevel(m: Mon, move: BookMove): number {
    return Math.max(move.fx.reaction ?? 0, move.category === "supporto" && this.has(m, "quick") ? 1 : 0);
  }
  private lateLevel(m: Mon, move: BookMove): number {
    return move.fx.late ?? 0;
  }

  private react(m: Mon, o: Option) {
    if (o.type === "take") return;
    const top = this.b.tasks.at(-1);
    if (top?.t !== "resolve") throw new Error("engine: nothing to react to");
    const p = top.play;
    const by = this.mon(p.by);
    m.reacted = this.b.turn;
    m.hold = false;
    if (o.type === "move") {
      const level = this.reactionLevel(m, this.book.moves[o.move]!);
      this.push({ t: "roll", play: this.play(m, o.move, { level, to: p.by, hits: 1 }) });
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
      if (ok) p.stopped = true;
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
    p.stopped = true;
    const theirs = this.book.moves[p.move]!;
    const one = (user: Mon, t: Mon, x: BookMove) => {
      const e = this.against(user, t, x);
      return e === null ? 0 : Math.max(0, 1 + e);
    };
    const [a, z] = [one(m, by, mine), one(by, m, theirs)];
    this.hurt(by, a, `Lo scontro colpisce ${this.who(by)}`, undefined, m, mine);
    this.hurt(m, z, `Lo scontro colpisce ${this.who(m)}`, undefined, by, theirs);
  }

  /** After a move: may the other answer late? And then the first again, with a higher number. */
  private askLate(byId: string, moveId: string, level: number) {
    const by = this.mon(byId);
    const m = this.active(other(by.side));
    const move = this.book.moves[moveId]!;
    if (!this.canReact(m) || !this.inField(by)) return;
    const options = m.moves.map((id) => this.book.moves[id]!).filter((x) => {
      const n = this.lateLevel(m, x);
      if (!n || n <= level) return false;
      if (x.fx.only_reaction && move.category === "supporto") return false;
      return this.usable(m, { ...x, fx: { ...x.fx, only_reaction: false } }) === null;
    }).map((x) => ({ ...this.option(m, x, this.lateLevel(m, x)), why: undefined }));
    if (!options.length) return;
    this.b.ask = { side: m.side, kind: "late", mon: m.id, options: [{ type: "take" }, ...options, ...this.wills(m)], ...(this.listens(m) ? {} : { unruly: true }), play: { by: byId, move: moveId, net: 0, crit: false, level } };
  }

  // ---------- what a move does ----------

  private resolve(p: Play) {
    const m = this.mon(p.by);
    const move = this.book.moves[p.move]!;
    const fx = move.fx;
    delete m.marks.hidden;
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

    if (fx.shield) {
      m.shield = { move: move.id, reduce: fx.shield.reduce, plain: fx.shield.plain, endure: fx.shield.endure };
      this.say("info", `${this.who(m)} si protegge fino alla fine del round.`, { side: m.side, mon: m.id });
    }
    const t = this.aimsAt(p);
    if (fx.target === "foe" && !t) {
      this.say("info", "Non c'è più nessuno da colpire.");
      return;
    }
    if (t && this.missesHidden(p, t)) {
      this.say("info", `${this.who(t)} è fuori portata: ${move.name} va a vuoto.`, { side: t.side, mon: t.id });
      return;
    }
    let landed = true;
    let dealt = 0;
    if (t && move.category !== "supporto") {
      const d = this.damage(m, t, move, p);
      if (d === null) landed = false;
      else dealt = d;
    } else if (t && this.passives(t).some((x) => x.immune_tags && fx.tags.some((g) => x.immune_tags!.includes(g)))) landed = false;
    else if (t && fx.tags.includes("polvere") && t.types.includes("erba")) landed = false;
    if (!landed && t) {
      this.say("info", `Non ha nessun effetto su ${this.who(t)}.`, { side: t.side, mon: t.id });
      return;
    }
    // Added effects: a shield keeps out those aimed at who is behind it.
    const shielded = !!t && !!t.shield?.plain && !fx.ignore_shield && !this.has(m, "pierces");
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
      // Being sent away is not stopped by a shield (the example on p. 60).
      const hostile = e.op === "switch" ? false : "who" in e ? e.who === "foe" : ["trap", "block", "leech", "curse", "yawn", "seen", "taunt", "torment", "disable", "no_heal", "will", "item", "initiative", "ability", "hand_over"].includes(e.op);
      if (hostile && shielded) continue;
      this.apply(e, m, t, move, dealt);
    }
    if (fx.manual.length && p.hit === p.hits) this.say("info", `Da decidere a voce, per ora: «${fx.manual.join(". ")}».`);
    if (shielded && fx.effects.length && move.category !== "supporto") this.say("info", `La protezione di ${this.who(t!)} ferma gli altri effetti.`, { side: t!.side, mon: t!.id });
  }

  /** null = it does nothing to that target. */
  private damage(m: Mon, t: Mon, move: BookMove, p: Play): number | null {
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
      rolled = this.dice.dice(d.dice);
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
    this.say("faint", `${this.who(t)} non può più lottare.`, { side: t.side, mon: t.id });
    const b = this.b;
    t.status = {};
    const ends = this.passives(t).find((x) => x.ends)?.ends;
    b.sides[t.side].active = null;
    b.sides[t.side].next = null;
    rest(t);
    if (by && move && ends && this.contact(move) && by.hp > 0) this.hurt(by, ends, `${this.who(t)} esplode e ferisce ${this.who(by)}`);
    if (by && by.hp > 0) for (const x of this.passives(by)) if (x.knock_out && (by.count.knock_out ?? 0) < 3) {
      by.count.knock_out = (by.count.knock_out ?? 0) + 1;
      for (const s of x.knock_out) by.own[s] = (by.own[s] ?? 0) + 1;
      this.say("info", `${this.abilityName(by)}: la Forza di ${this.who(by)} aumenta.`, { side: by.side, mon: by.id });
    }
    const left = ([0, 1] as Side[]).map((s) => Object.values(b.mons).some((x) => x.side === s && x.hp > 0));
    if (left[0] && left[1]) return;
    // Both down with the same blow: a draw.
    if (!b.over) this.finish(left[0] ? 0 : left[1] ? 1 : null, left[0] || left[1] ? `${b.sides[left[0] ? 1 : 0].trainer ? `${b.sides[left[0] ? 1 : 0].name} non ha più Pokémon in grado di lottare` : `${t.name} è a terra`}` : "sono caduti insieme");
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
    const team = this.b.sides[t.side];
    const no = (why: string) => {
      this.say("info", `${this.who(t)} ${why}.`, { side: t.side, mon: t.id, dice });
      return false;
    };
    const natural: Partial<Record<Status, PkType[]>> = { bruciatura: ["fuoco"], paralisi: ["elettro"], congelamento: ["ghiaccio"], veleno: ["veleno", "acciaio"], intossicazione: ["veleno", "acciaio"] };
    if (natural[status]?.some((x) => t.types.includes(x))) return no(`è immune: non viene ${STATUS_NAME[status]}`);
    if (this.passives(t).some((x) => x.immune_status === "tutti" || x.immune_status?.includes(status))) return no("resiste, grazie alla sua abilità");
    if (this.weather(t) === "sole" && (status === "congelamento" || this.has(t, "sun_veil"))) return no("è al riparo da questo effetto, col sole");
    if (by && by.side !== t.side && (team.screens.stati || (this.b.terrain?.kind === "nebbioso" && status !== "tentennamento"))) return no("è protetto da questo effetto");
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
        const who = e.who === "all" ? [m, this.foeOf(m)] : [on];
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
    const mine = b.sides[by.side];
    if (mine.moved) return this.say("info", "Per questo round il cambio con una mossa è già stato fatto.");
    if (who !== by && this.blocked(who)) return this.say("info", `${this.who(who)} è bloccato e resta in campo.`, { side: who.side, mon: who.id });
    if (who !== by && who.hp <= 0) return;
    mine.moved = true;
    if (who !== by && b.kind === "wild" && who.side === 1) return this.finish(null, `${who.name} selvatico viene cacciato via`);
    const bench = this.bench(who.side);
    if (!b.sides[who.side].trainer || !bench.length) {
      if (b.kind === "wild" && who === by && who.side === 1) return this.finish(null, `${who.name} selvatico se ne va`);
      return this.say("info", `${this.who(who)} resta in campo: non c'è nessuno che prenda il suo posto.`, { side: who.side, mon: who.id });
    }
    this.push({ t: "send", side: who.side, how: "move", from: move.fx.effects.some((e) => e.op === "baton") ? `baton:${who.id}` : who.id });
  }

  private askSend(side: Side, how: "round" | "move" | "entry", from: string | null) {
    const bench = this.bench(side);
    if (!bench.length) return;
    // Kept for `sent`, which comes back with the answer.
    this.push({ t: "send", side, how, from });
    if (bench.length === 1) return this.sent(side, bench[0]!.id);
    this.b.ask = { side, kind: "send", mon: null, options: bench.map((m) => ({ type: "switch", to: m.id, when: "now" })) };
  }

  private sent(side: Side, to: string) {
    const t = this.b.tasks.pop();
    if (t?.t !== "send") throw new Error("engine: nobody was asked to send");
    if (t.how === "move") this.swap(side, to, { keeps: true, baton: !!t.from?.startsWith("baton:") });
    else {
      this.b.sides[side].active = to;
      const m = this.mon(to);
      this.enter(m, this.b.round + 1);
      this.initiative(m);
      this.entered(m);
    }
  }

  private swap(side: Side, to: string, o: { fresh?: boolean; keeps?: boolean; baton?: boolean }) {
    const old = this.active(side);
    const m = this.mon(to);
    this.b.sides[side].active = to;
    if (old) {
      this.say("info", `${this.b.sides[side].name} richiama ${old.name}.`, { side });
      if (o.baton) Object.assign(m, { up: { ...old.up }, down: {} });
      if (old.wish) m.wish = old.wish;
      rest(old);
    }
    this.enter(m, this.b.round + (o.fresh ? 1 : 0));
    if (o.keeps && old) {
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
    const foe = this.foeOf(m);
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
      if (e.foe && foe && foe.hp > 0) {
        this.say("info", `${a?.name} di ${this.who(m)}.`, { side: m.side, mon: m.id });
        this.boost(foe, e.foe.stats, e.foe.by, m);
      }
      if (e.halve_will && foe && foe.hp > 0 && !foe.once.includes("pressed")) {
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
      if (!over() && w === "sabbia" && !safe && !m.types.some((t) => ["roccia", "terra", "acciaio"].includes(t))) this.hurt(m, 1, `La sabbia ferisce ${this.who(m)}`);
      if (!over() && w === "bufera" && !safe && !m.types.includes("ghiaccio")) this.hurt(m, 1, `La grandine ferisce ${this.who(m)}`);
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
    for (const side of [0, 1] as Side[]) {
      const team = b.sides[side];
      const m = this.active(side);
      if (!m) continue;
      if (team.flee) {
        const foe = this.active(other(side));
        const mine = this.dice.dice(Math.max(1, team.trainer?.athletics ?? this.value(m, "destrezza") + (m.stats.skills.atletica ?? 0)));
        const theirs = foe ? this.dice.dice(Math.max(1, this.value(foe, "destrezza") + (foe.stats.skills.atletica ?? 0))) : [];
        const [x, y] = [mine, theirs].map((r) => r.filter((d) => d >= 4).length) as [number, number];
        const ok = !this.blocked(m) && (!foe || x > y);
        this.say("roll", `Fuga: ${plural(x, "successo", "successi")} contro ${y}. ${ok ? "Ce la fa!" : "Non ci riesce."}`, { dice: mine, side });
        if (ok) return this.finish(null, `${team.trainer ? team.name : this.who(m)} si allontana dalla lotta`);
      } else if (team.next && this.mon(team.next).hp > 0 && !this.blocked(m)) {
        team.active = team.next;
        this.say("info", `${team.name} richiama ${m.name}.`, { side });
        const wish = m.wish;
        rest(m);
        const n = this.mon(team.next);
        n.wish = wish;
        this.enter(n, b.round + 1);
        this.initiative(n);
        this.entered(n);
      }
    }
  }
}
