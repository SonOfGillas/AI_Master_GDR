import { expected } from "./opponent";
import type { Effect, Risk } from "./banter";
import { seal, sealBonus, sealDice, sealNeed, type Seal } from "./capture";
import { TYPES, type ItemEntry, type MoveEntry, type SpeciesEntry } from "./data";
import { coverage, abilityFx, heldFx, itemText, moveFx, remedy, SCENE, type Coverage, type FieldKind, type Hazard, type MoveFx, type Op, type Passive, type Remedy, type Special, type Stat, type Trait, type Status, type Terrain, type Weather } from "./effects";
import { ATTRIBUTES, label, moveDice, RANK_POINTS, pokemonStats, rankIndex, type Pokemon, type PokemonStats, damageTraits } from "./rules";
import { RANKS, type PokeroleSettings, type Rank } from "./settings";
import type { Dex } from "./table";
import { baseOf, bondOf, crystalOf, isMade, isMax, isStone, isZeta, maxId, maxMove, MEGA_STONE, TERA_CRYSTAL, zetaId, zetaMove } from "./powers";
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
  fx: MoveFx; coverage: Coverage; icons?: string[];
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
export interface Place { challenges: Challenge[]; /** Cover for whoever takes it: 0 none, 1–3 more defence. */ cover: 0 | 1 | 2 | 3;
  /** Where it is (PLACES, encounters.ts): some moves draw on it. */
  habitat?: string;
  /** A stadium, or a place of the League: here a Pokémon can grow out of all measure. */
  arena?: boolean;
  /** A medal or the League is at stake: nobody touches the bag. */
  official?: boolean }
/** What the surroundings lend to a move: their types, and the problem they cause (rulebook p. 546). */
const AROUND: Record<string, { types: PkType[]; status: Status | "forza" }> = {
  citta: { types: ["acciaio", "elettro"], status: "paralisi" }, pianura: { types: ["erba"], status: "sonno" }, foresta: { types: ["coleottero", "veleno"], status: "veleno" }, acqua: { types: ["acqua"], status: "forza" },
  montagna: { types: ["roccia", "lotta"], status: "tentennamento" }, grotta: { types: ["roccia", "lotta"], status: "tentennamento" }, deserto: { types: ["terra", "fuoco"], status: "bruciatura" }, vulcano: { types: ["fuoco", "terra"], status: "bruciatura" },
  ghiaccio: { types: ["ghiaccio"], status: "congelamento" },
};
const ON_TERRAIN: Record<Terrain, { types: PkType[]; status: Status }> = {
  elettrico: { types: ["elettro"], status: "paralisi" }, erboso: { types: ["erba"], status: "sonno" }, nebbioso: { types: ["folletto"], status: "infatuazione" }, psichico: { types: ["psico"], status: "confusione" },
};

export interface Book {
  moves: Record<string, BookMove>;
  abilities: Record<string, { name: string; effect: string; fx: Passive | null }>;
  items: Record<string, { name: string; effect: string; berry: boolean; fx: Passive | null; remedy: Remedy | null; seal?: Seal | null;
    /** Dice it adds when it is thrown. */
    thrown?: number }>;
  /** The shapes those of this battle can take. */
  forms?: Record<string, FormEntry>;
  /** The Mega evolutions someone here could reach, and what they start from. */
  megas?: Record<string, FormEntry>;
}
export type FormEntry = Pick<SpeciesEntry, "id" | "num" | "name" | "form" | "full_name" | "types" | "attributes" | "hp" | "abilities" | "portrait" | "sprite" | "weight_kg" | "stage">;
/** The power of a move the rulebook leaves to the Narrator: that of the strongest common blows. */
const POWER_TOLD = "4";

/** The game data of a battle, read once at its start: a correction counts from the next battle on. */
export function makeBook(dex: Dex): Book {
  const moves: Book["moves"] = {};
  for (const x of Object.values(dex.moves)) {
    const m = x.power === "*" && x.damage.endsWith("+ *") ? { ...x, power: POWER_TOLD, damage: x.damage.replace("*", POWER_TOLD) } : x;
    const fx = moveFx(m);
    moves[m.id] = { id: m.id, name: m.name, type: m.type as PkType, category: m.category, power: m.power, accuracy: m.accuracy, damage: m.damage, effect: m.effect, fx, coverage: coverage(m, fx), ...(m.icons ? { icons: m.icons } : {}) };
  }
  const abilities: Book["abilities"] = Object.fromEntries(Object.values(dex.abilities).map((a) => [a.id, { name: a.name, effect: a.effect, fx: abilityFx(a) }]));
  // Those with more than one shape, if something here makes them change.
  const sings = Object.values(moves).some((m) => m.fx.modes === "forma");
  const shapes = new Map<number, SpeciesEntry[]>();
  for (const s of Object.values(dex.species)) if (s.num !== null && s.stage !== "mega" && s.abilities.length) shapes.set(s.num, [...(shapes.get(s.num) ?? []), s]);
  const forms = [...shapes.values()].filter((all) => all.length > 1 && (sings || all.some((s) => s.abilities.some((a) => abilities[a]?.fx?.is?.includes("form"))))).flat();
  const entry = ({ id, num, name, form, full_name, types, attributes, hp, abilities: can, portrait, sprite, weight_kg, stage }: SpeciesEntry): FormEntry => ({ id, num, name, form, full_name, types, attributes, hp, abilities: can, portrait, sprite, weight_kg, stage });
  const mega = Object.values(dex.species).filter((s) => s.stage === "mega" && s.num !== null);
  const megas = mega.length ? Object.values(dex.species).filter((s) => mega.some((x) => x.num === s.num)) : [];
  return {
    moves,
    ...(megas.length ? { megas: Object.fromEntries(megas.map((x) => [x.id, entry(x)])) } : {}),
    ...(forms.length ? { forms: Object.fromEntries(forms.map(({ id, num, name, form, full_name, types, attributes, hp, abilities: can, portrait, sprite, weight_kg, stage }) => [id, { id, num, name, form, full_name, types, attributes, hp, abilities: can, portrait, sprite, weight_kg, stage }])) } : {}),
    abilities,
    items: Object.fromEntries(Object.values(dex.items).map((i: ItemEntry) => [i.id, { name: i.name, effect: itemText(i) ?? i.description, berry: i.id.startsWith("bacca"), fx: heldFx(i), remedy: remedy(i), seal: seal(i), thrown: !i.id.startsWith("bacca") ? 4 : /non comune/i.test(i.rarity ?? "") ? 2 : /rara/i.test(i.rarity ?? "") ? 3 : 1 }])),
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
  charge: { move: string; net: number; crit: boolean; at?: string[]; wait?: boolean } | null;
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
  /** One alone against many: actions a round that cost it nothing, and those left. */
  boss?: { extra: number; left: number };
  bulky?: boolean;
  gap?: number; heard?: { round: number; listens: boolean; /** Its orders got lost among those of so many. */ lost?: number };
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
  // ---- phase 8: optional, for the battles saved before ----
  /** It will not evolve any more. */
  final?: boolean;
  /** A double that takes the blows. */
  decoy?: { hp: number; defense: number; special_defense: number };
  /** Rounds before it falls, by a song; the difficulty of holding on, by a grudge. */
  perish?: number; rancor?: number;
  /** What it must repeat, and how far it has got. */
  echo?: { moves: string[]; at: number };
  /** A blow kept for whoever touches it; the pain it is storing up. */
  shell?: string; bide?: { left: number; dmg: number };
  /** Who has snatched, for this round, what heals and shields it. */
  robbed?: string;
  /** What it chose for the move it is making. */
  mode?: string;
  cheered?: number; tuned?: Stat | "elusione"; lowered?: number; ate?: number; struck?: number; will_lost?: boolean;
  /** Whom it holds with its own body. */
  grips?: string;
  /** Thrown: picked up at the end. */
  lost?: string;
  trap?: { dice: number; type?: PkType };
  /** What it held when it all began. */
  kit?: string | null;
  /** Its number and shape, and what it takes to work out another one. */
  num?: number | null; form?: string;
  grown?: Pick<Pokemon, "attributes" | "social" | "skills"> & { rank: Rank; max: number };
  /** A second ability, from the one it has joined; and, of that one, that it is part of another. */
  also?: string; joined?: string;
  /** The layer of ice left; the round it began to feel the cold. */
  ice?: number; chill?: number;
  /** What it has caught, and will spit at whoever strikes it. */
  prey?: "difesa" | "paralisi";
  mood?: string;
  /** What its type follows now, when it follows something. */
  suit?: string;
  sex?: 0 | 1;
  /** Newcomers it has its eye on. */
  spots?: string[];
  swing?: { up: Stat; down: Stat };
  gloom?: boolean;
  /** Half of its HP gone: it goes back into its ball. */
  bolts?: boolean;
  /** The only move it uses; the one its scarf, or what else it wears, was tied for. */
  only?: string; choice?: string;
  /** What it trains with its weights. */
  load?: Stat;
  /** Who it looks like. */
  guise?: string;
  hue?: number;
  /** Poisoned by whom; whose it was before it changed sides. */
  snare?: string; origin?: { side: Side; team: number };
  // ---- phase 9 (powers.ts) ----
  /** What it was before its Mega evolution: that is how it will be again. */
  mega?: { form: string; hp: number; will: number; status: Mon["status"]; fell?: boolean };
  /** Its crystal type, and those it was born with; the first blow after it is the strongest. */
  tera?: { type: PkType; was: PkType[]; first: boolean };
  /** Grown out of all measure: until which round, the HP it has more, the moves it had. */
  max_form?: { until: number; extra: number; plus: number; giant: boolean; moves: string[] };
  /** The next roll is made twice; what it gets back when it gives its all. */
  redo?: boolean; trusts?: boolean;
  /** Down, but still on its feet until the round ends. */
  stands?: boolean;
  /** What it really is, while something makes it different; it comes back when it leaves the field. */
  self?: Pick<Mon, "types" | "ability" | "moves" | "stats" | "portrait" | "sprite" | "weight">;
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
  /** What the referee has seen, in an official battle. */
  fouls?: string[];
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
  gear?: Gear;
}
/** What its trainer wears (powers.ts), and what of it has gone in this battle. */
export interface Gear {
  mega?: { left: number; spent: number };
  /** `free`: today's has not been used; otherwise it costs Will to both, and this is the trainer's. */
  zeta?: { free: boolean; will: number; used?: string; paid?: number };
  max?: { used?: string };
  tera?: { used?: string };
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
  /** What was chosen for it; the power decided by a die. */
  mode?: string; power?: number;
  /** Successes over what was needed. */
  margin?: number;
  /** It answers another reaction. */
  over?: boolean;
  /** Its time has come: it was put aside in an earlier round. */
  due?: boolean;
  /** Sent back to who used it. */
  back?: boolean;
  /** Danced after someone else. */
  borrowed?: boolean;
  /** The blow is held back (rulebook p. 77). */
  soft?: Soft[];
  /** Made while asleep. */
  dreamt?: boolean;
}
/** Holding a blow back: half the damage, no added effects on who is hit, no dice for a critical hit. */
export const SOFT = ["half", "clean", "plain"] as const;
export type Soft = (typeof SOFT)[number];
/** One a move may be aimed at, and what it would do to them. `foul`: on this one the rules of the League forbid it. */
export interface Aim { id: string; damage: number | null; eff: number | null; ally?: boolean; foul?: boolean }

/** In an official battle a Pokémon may have one of these at a time (rulebook p. 16). Confusion and the like are conditions, not problems. */
export const PROBLEMS: readonly Status[] = ["bruciatura", "paralisi", "congelamento", "veleno", "intossicazione", "sonno"];
/** What the referee does each time (p. 16): the last one ends the battle. */
export const FOULS = ["ammonizione", "multa di 5000 ₽, si paga a fine lotta", "squalifica"] as const;
export const FINE = 5_000;
const FOUL_ITEM = "Vietato dalla Lega senza l'accordo di tutti";
const FOUL_STATUS = "Vietato dalla Lega: aggiunge un secondo problema di stato";

type Task =
  | { t: "start" } | { t: "round" } | { t: "next" } | { t: "end" } | { t: "after_end" }
  | { t: "back"; mon: string } | { t: "turn"; mon: string }
  | { t: "ambush"; mon: string }
  | { t: "roll"; play: Play }
  | { t: "react"; play: Play; mon?: string }
  | { t: "resolve"; play: Play }
  | { t: "late"; by: string; move: string; level: number; at?: string[]; mon?: string }
  | { t: "send"; team: number; how: "round" | "move" | "entry"; from: string | null };

export type Option =
  | { type: "move"; move: string; dice: number; need: number; minus: number; damage: number | null; eff: number | null; hits: number; coverage: Coverage; level?: number; why?: string;
      /** Those to choose among, when there is a choice: `max` of them at most. Without it nobody chooses. */
      targets?: Aim[]; max?: number;
      /** Something else to choose, when the move asks for it. */
      modes?: { id: string; text: string }[];
      /** It spends something of the trainer's: nobody chooses it for them. */
      power?: boolean;
      /** Against the rules of an official battle, though it can be done: why. */
      foul?: string }
  | { type: "hold" } | { type: "finish" }
  | { type: "switch"; to: string; when: "now" | "end"; costs?: boolean; why?: string }
  | { type: "item"; item: string; targets: string[]; max: number; /** The trainer's Medicine, and the successes it takes. */ dice?: number; need?: number; why?: string; foul?: string }
  | { type: "flames"; dice: number; need: number } | { type: "ice"; move: string; dice: number }
  | { type: "flee"; why?: string } | { type: "leave" }
  | { type: "ball"; item: string; dice: number; need: number; seal: number | null; wants: number; bonus: number;
      /** With several wild ones: what it takes for each. */
      foes?: { id: string; need: number; seal: number | null; wants: number; bonus: number }[] }
  | { type: "help"; targets: string[]; dice: number; why?: string } | { type: "guard"; targets: string[]; dice: number; need: number; why?: string }
  | { type: "grab"; targets: string[]; dice: number; need: number }
  | { type: "search"; dice: number; need: number } | { type: "hide"; level: number } | { type: "spring" }
  | { type: "step"; way: "in" | "out" }
  | { type: "take" }
  | { type: "dodge"; dice: number; need: number; minus: number }
  | { type: "clash"; move: string; dice: number; need: number; minus: number; eff: number | null }
  | { type: "will"; use: "pain" | "luck" | "fate" }
  /** Something it may change in itself, for nothing: its shape, its type, what it is ready to risk. */
  | { type: "form"; modes: { id: string; text: string; power?: boolean }[] };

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
  mode?: string;
  soft?: Soft[];
}

/** What one will do in that round, action by action, as long as things stay as they were when it was chosen. */
export interface Booking {
  round: number; choices: Choice[];
  /** The first one in front and the pain at the time: with another one there, or in worse shape, it is asked again. */
  foe: string | null; pain: number;
  /** Why it was not played, for its trainer. */
  dropped?: string;
}

export interface Swap { at: number; was: number }
/** A piece of a number. `of`: a value of this one, that only its player may read; the others see `as`, all in one. */
export interface Part { text: string; by: number; of?: string; as?: string }
/** Where a roll comes from: the dice, piece by piece, then what becomes of the successes. */
export interface Calc { pool: Part[]; out: Part[]; need?: number }

/** Each line is what has changed since the one before: the pieces always add up to the number itself. */
class Tally {
  parts: Part[] = [];
  at = 0;
  mark(text: string, now: number, more: { of?: string; as?: string } = {}) {
    if (now !== this.at) this.parts.push({ text, by: now - this.at, ...more });
    this.at = now;
  }
  add(parts: Part[], sign = 1) {
    for (const p of parts) this.mark(p.text, this.at + sign * p.by, { ...(p.of ? { of: p.of } : {}), ...(p.as ? { as: p.as } : {}) });
  }
}
interface Why { pool: Tally; minus: Tally; need?: number }
const OWN = "Attributo, abilità e altro";
const named = (stat: string) => ({ difesa_speciale: "Difesa speciale", volonta: "Volontà" })[stat] ?? label(stat);

export interface Event {
  round: number;
  kind: "round" | "roll" | "hit" | "heal" | "faint" | "enter" | "status" | "info" | "over" | "said" | "foul" | "luck";
  text: string;
  side?: Side;
  mon?: string;
  dice?: number[];
  /** The die that had failed and was rolled again: its place among the dice, and what it showed before. */
  swap?: Swap;
  /** How the dice and the result were reached, for who wants to see it. */
  calc?: Calc;
  /** Of a hit or a cure: how many HP, and the type of the move. The page shows them on whoever they fall. */
  n?: number;
  type?: string;
  /** HP left after a hit, a cure or a fall: for the page that shows them one after the other. */
  hp?: number;
  /** It goes back into its Ball. */
  back?: boolean;
  /** Words of a player: the place of their team. */
  by?: number;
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
  /** `by`: it lasts as long as this one stays. */
  weather: { kind: Weather; left: number; by?: string } | null;
  terrain: { kind: Terrain; left: number } | null;
  mute: Partial<Record<PkType, number>>;
  /** What holds for everyone: rounds left. */
  field?: Partial<Record<FieldKind, number>>;
  /** Blows that arrive when the next round starts. */
  later?: Play[];
  /** Who has fallen, when; whether someone has already avenged them. */
  falls?: { mon: string; side: Side; round: number; avenged?: boolean }[];
  /** Items used up so far. */
  spent?: { item: string; side: Side; /** From a bag, not from its hands. */ bag?: boolean }[];
  /** The round in which each trainer last tried something of their own (banter.ts). */
  tried?: Record<number, number>;
  /** The other side would stop here: who has already said yes. */
  /** Someone the story needs: they never give up. */
  steadfast?: boolean;
  /** One against one, and as agreed it ends when one of the two is down to this many PS. */
  stop?: number;
  offer?: { text: string; yes: number[] };
  /** How its trainer goes on, after what has happened. */
  mood?: "attacca" | "difende";
  /** Actions chosen ahead, by Pokémon (arena.ts plays them). An empty list: taken back. */
  booked?: Record<string, Booking>;
  /** Of this round: those who have played before a companion who came first, and are skipped when it is their turn. */
  ahead?: string[];
  tasks: Task[];
  ask: Ask | null;
  over: { winner: Side | null; why: string } | null;
  /** What the place asks of everyone. */
  place?: Place;
  spring?: boolean;
  /** Taken by surprise: it cannot answer. */
  ambushed?: string;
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
  /** Against several players (balance.ts): times its HP, and how many actions a round cost it nothing. */
  bulk?: number;
  boss?: number;
}
export interface TeamInput {
  name: string; trainer: Trainer | null; mons: MonInput[]; bag?: Team["bag"];
  /** Without it, the first team is of side 0 and the second of side 1. */
  side?: Side;
  /** How many it fields together. */
  slots?: number;
  /** Its trainer fights beside them from the start. */
  inside?: boolean;
  /** The first one tries to catch them unaware. */
  ambush?: boolean;
  gear?: Gear;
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

/** What anyone could suppose of one of this kind and rank: half-way between what it starts with and its limit, further on the higher the rank. */
function guessed(s: Pick<SpeciesEntry, "attributes" | "hp">, rank: Rank, settings: PokeroleSettings): Mon["guess"] {
  const share = 0.25 + rankIndex(rank) * 0.1;
  const vit = mid(s.attributes.vitalita, share);
  return { defense: vit, special_defense: settings.special_defense === "percezione" ? mid(s.attributes.percezione, share) : vit, forza: mid(s.attributes.forza, share), speciale: mid(s.attributes.speciale, share), hp: s.hp + vit };
}
/** The points it has grown by, inside the limits of another shape: what does not fit goes where there is most room. */
function refit(points: Record<string, number>, s: Pick<SpeciesEntry, "attributes">): Record<string, number> {
  const room = (a: (typeof ATTRIBUTES)[number]) => s.attributes[a][1] - s.attributes[a][0];
  const out = Object.fromEntries(ATTRIBUTES.map((a) => [a, Math.min(points[a] ?? 0, room(a))]));
  let left = ATTRIBUTES.reduce((n, a) => n + (points[a] ?? 0) - out[a]!, 0);
  for (; left > 0; left--) {
    const a = [...ATTRIBUTES].sort((x, y) => room(y) - out[y]! - (room(x) - out[x]!))[0]!;
    if (room(a) <= out[a]!) break;
    out[a]!++;
  }
  return out;
}
/** The same name, but for a slip of the pen: the rulebook has a few. */
function alike(a: string, b: string): boolean {
  const left = [...a.toLowerCase().replace(/[^a-zà-ù]/g, "")];
  let over = 0;
  for (const c of b.toLowerCase().replace(/[^a-zà-ù]/g, "")) {
    const i = left.indexOf(c);
    if (i < 0) over++;
    else left.splice(i, 1);
  }
  return left.length + over <= 1;
}
/** Its species, without the shape. */
const kindOf = (m: Mon) => m.species.replace(/ \(.*/, "");

const mid = ([a, b]: readonly number[], share: number) => Math.round(a! + (b! - a!) * share);

function makeMon(i: MonInput, side: Side, team: number, book: Book, settings: PokeroleSettings): Mon {
  const p = i.pokemon;
  const s = i.species;
  const stats = pokemonStats(p, s, settings);
  const fx = i.ability ? book.abilities[i.ability]?.fx : null;
  const willMax = stats.will + (fx?.will ?? 0);
  if (i.bulk) stats.hp = Math.max(1, Math.round(stats.hp * i.bulk));
  const guess = guessed(s, p.rank, settings);
  if (i.bulk) guess.hp = Math.max(1, Math.round(guess.hp * i.bulk));
  if (fx?.strength_by_rank) stats.attributes.forza! += rankIndex(p.rank) >= rankIndex("esperto") ? 2 : 1;
  const status = Object.fromEntries((i.status ?? []).map((k) => [k, { n: STARTS[k] ?? 1, got: 0 }]));
  return {
    id: i.id, side, team, name: p.nickname || s.full_name, species: s.full_name, types: s.types as PkType[], portrait: s.portrait, sprite: s.sprite, rank: p.rank, nature: p.nature, weight: s.weight_kg ?? 0,
    happiness: p.happiness, loyalty: p.loyalty, stats, moves: p.moves.filter((m) => book.moves[m]), ability: i.ability, held: i.held,
    hp: i.hp ?? stats.hp, max: stats.hp, will: i.will ?? willMax, will_max: willMax,
    guess, ...(i.boss ? { boss: { extra: i.boss, left: i.boss } } : {}), ...(i.bulk && i.bulk >= 1.5 ? { bulky: true } : {}),
    init: 0, score: stats.initiative + (i.held ? (book.items[i.held]?.fx?.initiative ?? 0) : 0),
    acts: 0, done: false, hold: false, used: [], before: [], ever: [], last: null, times: {}, dodges: 0, clashed: false, reacted: 0, unready: 0,
    status, up: {}, down: {}, own: {}, stack: {}, blur: 0, marks: {}, disabled: null, torment: [], pain_off: 0, luck: false, fate: false, fated: false, lock: 0, boosted: null,
    shield: null, shields: { round: 0, streak: 0 }, charge: null, recharge: 0, frenzy: null, healed: 0, hurt: false, hurt_by: null, hits: [], missed: false, took: null, since: 0,
    once: [], count: {}, leftovers: 0, flinched: 0, yawn: 0, wish: 0, kit: i.held, ...(s.stage === "finale" || s.stage === "mega" ? { final: true } : {}), ...(i.gap ? { gap: i.gap } : {}), num: s.num,
    ...(book.forms?.[s.id] ?? book.megas?.[s.id] ? { form: s.id, grown: { attributes: p.attributes, social: p.social, skills: p.skills, rank: p.rank, max: stats.hp } } : {}),
    ...(fx?.ice && s.full_name.toLowerCase().includes(fx.ice.word) ? { ice: fx.ice.hp } : {}),
  };
}

/** The one manoeuvre that hurts, for whoever has no moves of its own: any body can do it. */
export const SCUFFLE = "~scontro";
/** The same from afar, for who is better at that. */
export const SCUFFLE_FAR = "~scontro-speciale";
export const isScuffle = (id: string) => id === SCUFFLE || id === SCUFFLE_FAR;
const scuffle = (far = false): BookMove => {
  const how = far ? { id: SCUFFLE_FAR, category: "speciale", accuracy: { text: "Destrezza + Incanalare", traits: ["destrezza"], skills: ["incanalare"] }, damage: "Speciale + 0" }
    : { id: SCUFFLE, category: "fisica", accuracy: { text: "Destrezza + Rissa o Lancio", traits: ["destrezza"], skills: ["rissa", "lancio"] }, damage: "Forza + 0" };
  const m = { ...how, name: "Scontro", type: "normale" as PkType, power: "0", effect: "Bersaglio Singolo." };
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
    up: {}, down: {}, own: {}, stack: {}, blur: 0, marks: Object.fromEntries(Object.entries(m.marks).filter(([k]) => k.startsWith("!"))), disabled: null, torment: [], lock: 0, boosted: null, shield: null, charge: null, frenzy: null, yawn: 0, wish: 0, took: null, ever: [], last: null, before: [], used: [], times: {},
    cover: undefined, spotted: undefined, guard: undefined, helped: undefined, decoy: undefined, perish: undefined, rancor: undefined, echo: undefined, shell: undefined, bide: undefined, robbed: undefined, mode: undefined, cheered: undefined, tuned: undefined, grips: undefined,
    mood: undefined, suit: undefined, spots: undefined, swing: undefined, gloom: undefined, bolts: undefined, only: undefined, choice: undefined, guise: undefined, prey: undefined, chill: undefined, snare: undefined,
  });
  for (const s of ["confusione", "tentennamento", "infatuazione"] as const) delete m.status[s];
  if (m.self) Object.assign(m, m.self);
  delete m.self;
  shrink(m);
}
/** Back to its size: what it had more of goes first, then its own HP stay as they are. */
function shrink(m: Mon) {
  const x = m.max_form;
  if (!x) return;
  delete m.max_form;
  m.max -= x.plus;
  if (m.hp > 0) m.hp = Math.min(m.max, Math.max(1, m.hp - x.extra));
  m.moves = x.moves;
  if (m.self) m.self.moves = x.moves;
}
/** To call before changing what one is. */
function keep(m: Mon) {
  m.self ??= structuredClone({ types: m.types, ability: m.ability, moves: m.moves, stats: m.stats, portrait: m.portrait, sprite: m.sprite, weight: m.weight });
}

const STATUS_NAME: Record<Status, string> = {
  bruciatura: "scottato", paralisi: "paralizzato", congelamento: "congelato", veleno: "avvelenato", intossicazione: "intossicato", sonno: "addormentato", confusione: "confuso", tentennamento: "esitante", infatuazione: "infatuato",
};
export const WEATHER_NAME: Record<Weather, string> = { sole: "Sole Cocente", pioggia: "Pioggia", sabbia: "Tempesta di Sabbia", neve: "Neve", bufera: "Bufera", desertico: "Caldo Desertico", temporale: "Temporale", vento: "Vento Misterioso" };
/** The great weathers: what they feed, what they put out, who they do not touch, and what it takes to stand them. */
const GREAT: Partial<Record<Weather, { feeds: PkType; kills?: PkType; no?: Status; stat: Stat; hurts: PkType | null; over: Weather[] }>> = {
  desertico: { feeds: "fuoco", kills: "acqua", no: "congelamento", stat: "vitalita", hurts: "fuoco", over: ["temporale"] },
  temporale: { feeds: "acqua", kills: "fuoco", no: "bruciatura", stat: "vitalita", hurts: "acqua", over: ["desertico"] },
  vento: { feeds: "volante", stat: "destrezza", hurts: null, over: ["desertico", "temporale"] },
};
const LOADS: Stat[] = ["forza", "speciale", "vitalita", "percezione", "difesa", "difesa_speciale", "precisione"];
const SWINGS: Stat[] = ["forza", "destrezza", "speciale", "difesa", "difesa_speciale", "precisione"];
/** What a held piece makes of who carries it: by its name. */
const MODULES: [RegExp, PkType][] = [[/piro|fuoco/, "fuoco"], [/gelo|crio|ghiaccio/, "ghiaccio"], [/idro|acqua/, "acqua"], [/volt|elettro/, "elettro"]];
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
const FIELD_NAME: Record<FieldKind, string> = {
  fortuna: "La fortuna aiuta tutti: 2 dadi opportunità in più", braci: "Il campo è coperto di braci: a fine round scottano chi sta a terra", gravita: "Tutto pesa di più: chi vola o salta colpisce a fatica", magica: "Gli strumenti non hanno più effetto",
  mirabile: "Le difese si confondono: conta la Percezione", distorta: "I più lenti agiscono per primi", plasma: "Le mosse Normale diventano Elettro",
};
export const FIELD_SHORT: Record<FieldKind, string> = { fortuna: "Fortuna", braci: "Braci", gravita: "Gravità", magica: "Strumenti spenti", mirabile: "Difese confuse", distorta: "Ordine rovesciato", plasma: "Plasma" };
/** Harm that comes from around, not from a blow: some never feel it. */
const UNHURT = /^(La sabbia|La grandine|La bruciatura|Il veleno|L'intossicazione|Le punte|Le rocce|Toccare|I semi|I germogli|Le braci|La protezione)/;
const exclusive = (move: BookMove) => move.fx.tags.includes("esclusiva");
const TUNES = ["forza", "destrezza", "speciale", "difesa", "difesa_speciale", "precisione", "elusione"] as const;

export class Engine {
  readonly events: Event[] = [];
  readonly b: Battle;
  constructor(b: Battle, readonly book: Book, private dice: Dice) {
    this.b = modern(b);
    book.moves[SCUFFLE] ??= scuffle();
    book.moves[SCUFFLE_FAR] ??= scuffle(true);
    // The moves made along the way are not in the book that was saved: they are made again from their names.
    if (this.b.teams.some((t) => t.gear)) for (const id of new Set(JSON.stringify(this.b).match(/~(max|z):[^"\\]+/g) ?? [])) this.made(id);
  }

  static start(kind: Battle["kind"], input: TeamInput[], book: Book, settings: PokeroleSettings, dice: Dice, dark = 0, place: Place | null = null): Engine {
    const mons: Record<string, Mon> = {};
    const teams = input.map((t, i): Team => {
      const side = t.side ?? (i === 1 ? 1 : 0);
      for (const m of t.mons) mons[m.id] = makeMon(m, side, i, book, settings);
      const slots = t.slots ?? 1;
      return { name: t.name, side, trainer: t.trainer, active: t.mons.filter((m) => mons[m.id]!.hp > 0).slice(0, slots).map((m) => m.id), slots, acts: 0, swaps: 0, moved: false, next: {}, flee: false, bag: t.bag ?? [], ...(t.gear ? { gear: structuredClone(t.gear) } : {}) };
    });
    for (const [i, t] of input.entries()) if (t.trainer?.body) {
      const h = makeHuman(t.name, t.trainer.body, teams[i]!.side, i);
      mons[h.id] = h;
      if (t.inside && kind === "wild" && h.hp > 0) teams[i]!.active.push(h.id);
    }
    tellApart(Object.values(mons), teams);
    if (input[0]?.ambush && teams[0]!.active[0]) mons[teams[0]!.active[0]]!.marks.ambush = SCENE;
    const e = new Engine({ ...(place && (place.cover || place.challenges.length || place.habitat || place.arena) ? { place } : {}), kind, settings, round: 0, turn: 0, sides: [{ hazards: {}, screens: {} }, { hazards: {}, screens: {} }], teams, mons, last: null, weather: null, terrain: null, mute: {}, tasks: [{ t: "start" }], ask: null, over: null, ...(dark ? { dark } : {}) }, book, dice);
    e.run();
    return e;
  }

  // ---------- small helpers ----------

  /** Dice rolled again: by the roll they belong to, and the lines that tell of them. */
  private swaps = new WeakMap<number[], Swap>();
  private calcs = new WeakMap<number[], Calc>();
  private lucks: Event[] = [];
  private say(kind: Event["kind"], text: string, more: Partial<Event> = {}) {
    // "la capopalestra" begins with a small letter: not a sentence.
    const hp = more.mon && (kind === "hit" || kind === "heal" || kind === "faint" || kind === "enter") ? this.b.mons[more.mon]?.hp : undefined;
    const swap = more.dice && this.swaps.get(more.dice);
    const calc = more.dice && this.calcs.get(more.dice);
    this.events.push({ round: this.b.round, kind, text: text.charAt(0).toUpperCase() + text.slice(1), ...more, ...(swap ? { swap } : {}), ...(calc ? { calc } : {}), ...(hp === undefined ? {} : { hp }) });
    // After the roll they are about.
    for (const x of this.lucks.splice(0)) this.events.push({ ...x, ...(more.only === undefined ? {} : { only: more.only }) });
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
    return h && h.cover?.level !== 4 && !this.b.teams[team]!.active.some((id) => this.mon(id).marks["!beside"]) ? h : null;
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
    return m.hp > 0 && !m.human && !m.gone && !m.joined && !this.team(m).gone;
  }
  private stands(side: Side) {
    return Object.values(this.b.mons).some((m) => m.side === side && this.standing(m));
  }
  /** Its name, and whose it is when it is not the player's. */
  who(m: Mon) {
    return m.side === 0 || m.human ? m.name : `${this.named(m)} ${this.b.kind === "wild" ? "selvatico" : "avversario"}`;
  }
  /** The name it goes by: that of the one it pretends to be, for those in front. */
  named(m: Mon) {
    return m.guise && m.side === 1 ? this.mon(m.guise).name : m.name;
  }
  private push(...tasks: Task[]) {
    // The first given is the first done.
    this.b.tasks.push(...tasks.reverse());
  }
  private echoing = false;
  /** The move whose effects are being applied. */
  private answering: Play | null = null;
  passives(m: Mon): Passive[] {
    const out: Passive[] = [];
    // Some take their abilities from all those in front.
    const mute = this.exists("gas") && m.hp > 0 && Object.values(this.b.mons).some((x) => x.side !== m.side && x.hp > 0 && this.book.abilities[x.ability ?? ""]?.fx?.is?.includes("gas") && this.team(x).active.includes(x.id));
    const own = m.ability ? this.book.abilities[m.ability]?.fx : null;
    // One of them answers to nobody; while another is there, nothing else holds.
    const hushed = this.present?.has("void") && !own?.is?.includes("void") && this.everyone().some((x) => x.hp > 0 && this.book.abilities[x.ability ?? ""]?.fx?.is?.includes("void"));
    const a = own?.is?.includes("any_type") || (!mute && !hushed && !m.marks.no_ability && !m.marks["!no_ability"]) ? own : null;
    if (a) out.push(a);
    const more = a && m.also ? this.book.abilities[m.also]?.fx : null;
    if (more) out.push(more);
    const i = m.held && !this.b.field?.magica && !a?.is?.includes("clumsy") ? this.book.items[m.held]?.fx : null;
    if (i && (!i.only || i.only.some((x) => alike(kindOf(m), x)))) out.push(i);
    return out;
  }
  /** What at least one ability or item of this battle has: the rest needs no looking for. */
  private present: Set<string> | null = null;
  private exists(k: Trait | "ruin" | "aura" | "bans" | "team"): boolean {
    if (!this.present) {
      this.present = new Set();
      for (const x of [...Object.values(this.book.abilities), ...Object.values(this.book.items)]) if (x.fx) {
        for (const t of x.fx.is ?? []) this.present.add(t);
        for (const f of ["ruin", "aura", "bans"] as const) if (x.fx[f]) this.present.add(f);
        if (x.fx.boost?.some((b) => b.team)) this.present.add("team");
      }
    }
    return this.present.has(k);
  }
  /** Its ability, or what it holds, is of this kind. */
  private trait(m: Mon, t: Trait) {
    return this.exists(t) && this.passives(m).some((p) => p.is?.includes(t));
  }
  /** The same for it or for a companion beside it. */
  private near(m: Mon, t: Trait) {
    return this.trait(m, t) || this.friends(m).some((x) => this.trait(x, t));
  }
  private everyone() {
    return [...this.field(0), ...this.field(1)];
  }
  /** Shields, decoys and cover do not stop its blows. */
  private pierces(m: Mon, move: BookMove) {
    return this.has(m, "pierces") || (this.contact(move) && this.trait(m, "close_pierces"));
  }
  private has(m: Mon, k: keyof Passive) {
    return this.passives(m).some((p) => p[k]);
  }
  private sum(m: Mon, k: "aim_dice" | "low_less" | "low" | "low_dice" | "multi_accuracy" | "chance" | "blurred" | "strong_plus") {
    return this.passives(m).reduce((n, p) => n + (p[k] ?? 0), 0);
  }
  weather(m?: Mon): Weather | null {
    if (m && this.passives(m).some((p) => p.immune_weather === "tutti")) return null;
    if (this.exists("void") && this.everyone().some((x) => this.trait(x, "void"))) return null;
    if (this.exists("no_weather") && this.everyone().some((x) => this.trait(x, "no_weather"))) return null;
    if (m && this.trait(m, "own_sun")) return "sole";
    if (m && ["sole", "pioggia", "bufera"].includes(this.b.weather?.kind ?? "") && this.trait(m, "umbrella")) return null;
    return this.b.weather?.kind ?? null;
  }
  /** The sky changes, unless something greater holds it. `by`: as long as this one stays. */
  private setWeather(kind: Weather, left: number, by?: Mon): boolean {
    const now = this.b.weather;
    if (this.exists("void") && this.everyone().some((x) => this.trait(x, "void"))) return this.fades();
    if (now && now.kind !== kind && GREAT[now.kind]) {
      const holder = now.by ? this.mon(now.by) : null;
      // Between two that bring their own, the one with more Will.
      const held = !GREAT[kind]?.over.includes(now.kind) || (kind !== "vento" && !!by && !!holder && this.inField(holder) && holder.will > by.will);
      if (held) {
        this.say("info", `${WEATHER_NAME[now.kind]}: niente riesce a cambiare il tempo.`);
        return false;
      }
    }
    this.b.weather = { kind, left, ...(by && GREAT[kind] ? { by: by.id } : {}) };
    return true;
  }
  private setTerrain(kind: Terrain, left: number): boolean {
    if (this.exists("void") && this.everyone().some((x) => this.trait(x, "void"))) return this.fades();
    this.b.terrain = { kind, left };
    return true;
  }
  private fades() {
    this.say("info", "Qualcosa in campo spegne l'effetto prima che cominci.");
    return false;
  }
  /** Asleep, or as good as asleep for whoever looks at it. */
  private sleeps(m: Mon) {
    return !!m.status.sonno || this.trait(m, "drowsy");
  }
  /** The small one that gives orders from inside the big one, and the big one. */
  private mateOf(m: Mon): Mon | null {
    if (!this.exists("commander")) return null;
    const word = this.passives(m).find((p) => p.mate)?.mate;
    return word ? (this.friends(m).find((x) => x.hp > 0 && alike(kindOf(x), word)) ?? null) : null;
  }
  private commands(m: Mon): Mon | null {
    return this.exists("commander") ? (this.friends(m).find((x) => this.trait(x, "commander") && this.mateOf(x)?.id === m.id) ?? null) : null;
  }
  private inShape(m: Mon, word: string) {
    return m.species.toLowerCase().includes(word);
  }
  /** Why, as it is now, it cannot make this move at all. */
  private barred(m: Mon, move: BookMove): string | null {
    const kills = GREAT[this.weather() ?? ("" as Weather)]?.kills;
    if (kills && move.category !== "supporto" && this.typeOf(m, move) === kills) return `${WEATHER_NAME[this.weather()!]}: le mosse ${label(kills)} non hanno effetto`;
    if (m.only && m.only !== move.id && this.trait(m, "one_move")) return `usa soltanto ${this.book.moves[m.only]?.name}`;
    if (this.exists("form")) for (const p of this.passives(m)) for (const x of p.stances ?? []) if (this.inShape(m, x.word) && x.support !== (move.category === "supporto")) return x.support ? "in questa forma solo mosse di supporto" : "in questa forma niente mosse di supporto";
    return null;
  }
  /** Physical or special; a few moves are whichever suits who uses them. */
  physical(m: Mon, move: BookMove): boolean {
    return move.fx.either ? this.value(m, "forza") > this.value(m, "speciale") : move.category.startsWith("fisica");
  }
  /** The types and the problem of the ground under their feet, or of the place around. */
  private around() {
    return this.b.terrain ? ON_TERRAIN[this.b.terrain.kind] : (AROUND[this.b.place?.habitat ?? ""] ?? AROUND.pianura!);
  }
  /** Its best attribute, by nature. */
  private highest(m: Mon): Stat {
    return (["forza", "destrezza", "speciale", "difesa", "difesa_speciale"] as Stat[]).sort((x, y) => this.base(m, y) - this.base(m, x))[0]!;
  }
  private abilityName(m: Mon) {
    return m.ability ? (this.book.abilities[m.ability]?.name ?? "") : "";
  }

  // ---------- numbers ----------

  /** `plain`: as if nothing had raised or lowered it. */
  value(m: Mon, stat: Stat, plain = false): number {
    // The two attributes the defences may come from change places.
    const odd = this.b.field?.mirabile && (stat === "difesa" || (stat === "difesa_speciale" && this.b.settings.special_defense !== "percezione")) ? (m.stats.attributes.percezione ?? 0) - (m.stats.attributes.vitalita ?? 0)
      : this.b.field?.mirabile && stat === "difesa_speciale" ? (m.stats.attributes.vitalita ?? 0) - (m.stats.attributes.percezione ?? 0) : 0;
    const base = odd + (stat === "difesa" ? m.stats.defense : stat === "difesa_speciale" ? m.stats.special_defense : stat === "precisione" ? 0 : (m.stats.attributes[stat] ?? 0));
    let add = plain ? 0 : (m.up[stat] ?? 0) - (m.down[stat] ?? 0) + (m.own[stat] ?? 0);
    if (stat === "difesa" && m.charge && this.book.moves[m.charge.move]?.fx.charge_guard) add++;
    const w = this.weather(m);
    let best = 0;
    for (const p of this.passives(m)) {
      for (const x of p.boost ?? []) {
        if (!x.stats.includes(stat)) continue;
        const partner = x.partner === "~cresce" ? !m.final : x.partner ? this.friends(m).some((f) => this.book.abilities[f.ability ?? ""]?.name.toLowerCase() === x.partner) : null;
        const on = (x.weather && w && x.weather.includes(w)) || (x.status && this.ailing(m)) || (x.terrain && this.b.terrain?.kind === x.terrain) || x.ailing?.some((k) => m.status[k]) || (x.half && m.hp <= Math.floor(m.max / 2)) || (x.light && m.kit && !m.held) || (partner ?? x.always);
        if (on && x.by < 0) add += x.by;
        else if (on) best = Math.max(best, x.by);
      }
      const t = p.top;
      if (t && ((t.weather && t.weather === w) || (t.terrain && this.b.terrain?.kind === t.terrain)) && this.highest(m) === stat) best = Math.max(best, stat === "destrezza" ? 2 : 1);
    }
    if (this.exists("team")) for (const f of this.friends(m)) for (const p of this.passives(f)) for (const x of p.boost ?? []) if (x.team && x.stats.includes(stat) && w && x.weather?.includes(w)) best = Math.max(best, x.by);
    if (this.exists("commander") && stat !== "precisione" && this.mateOf(m)) best += 2;
    if (this.exists("slow_start") && (stat === "forza" || stat === "destrezza") && this.b.round - m.since >= 3 && this.trait(m, "slow_start")) add += 2;
    if (m.max_form?.giant && stat !== "precisione" && stat !== "vitalita" && stat !== "percezione") best = Math.max(best, 2);
    if (m.gloom && (stat === "forza" || stat === "speciale")) add -= 2;
    for (const p of this.passives(m)) for (const x of p.shapes ?? []) if (x.stat === stat && this.inShape(m, x.word)) add += x.by;
    if (this.exists("weights") && this.trait(m, "weights") && stat === this.loadOf(m)) add += 2;
    add += best;
    if (this.exists("ruin") && m.hp > 0 && this.everyone().some((x) => x.id !== m.id && this.passives(x).some((p) => p.ruin === stat)) && !this.has(m, "ruin")) add -= 2;
    if (stat === "destrezza" && this.is("fango") && !this.flying(m)) add--;
    if (w === "sabbia" && stat === "difesa_speciale" && m.types.includes("roccia")) add++;
    if (w === "neve" && stat === "difesa" && m.types.includes("ghiaccio")) add++;
    if (stat === "precisione") return add;
    // Changes stop at 10 and at 1; who was already over 10 stays there.
    const n = add > 0 ? Math.max(base, m.mega ? base + add : cap(base + add)) : cap(base + add);
    return stat === "destrezza" && m.status.paralisi ? Math.max(0, n - 2) : n;
  }
  /** What a value is made of. */
  private pieces(m: Mon, stat: Stat, as = OWN, plain = false): Part[] {
    const t = new Tally();
    const by = { of: m.id, as };
    t.mark(named(stat), stat === "difesa" ? m.stats.defense : stat === "difesa_speciale" ? m.stats.special_defense : (m.stats.attributes[stat] ?? 0), by);
    t.mark("Abilità, strumenti e ambiente", this.value(m, stat, true), by);
    t.mark("Aumenti e riduzioni", this.value(m, stat, plain), by);
    return t.parts;
  }
  /** A roll of attribute and skill, for who wants to see where the dice come from. */
  private why(m: Mon, dice: number, minus: number, stat: Stat | null, skill?: string, need?: number): Why {
    const by = { of: m.id, as: OWN };
    const pool = new Tally();
    if (stat) pool.add(this.pieces(m, stat));
    if (skill) pool.mark(label(skill), pool.at + (m.stats.skills[skill] ?? 0), by);
    pool.mark(stat ? "Altri effetti" : "Volontà", dice, by);
    const less = new Tally();
    less.mark("Dolore", Math.min(minus, this.pain(m)));
    less.mark("Confusione o maledizione", minus);
    return { pool, minus: less, ...(need === undefined ? {} : { need }) };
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
  aim(m: Mon, move: BookMove, at?: Mon[], hit = 1, why?: Why): { dice: number; minus: number } | null {
    // One that is played exactly like the move it copies.
    if (move.fx.copy && !move.accuracy.traits?.length) {
      const real = this.copyable(m, move)[0];
      return real ? this.aim(m, real, at, 1, why) : { dice: 1, minus: 0 };
    }
    const will = move.fx.missing ? (m.count[`gave_${move.fx.missing}`] ? 5 : Math.max(0, 5 - (m.stats.social[move.fx.missing] ?? 0))) : m.stats.will;
    const how = move.fx.missing || move.fx.by_will ? { traits: ["volonta"], skills: ["-"] } : move.fx.either && !move.accuracy.traits?.length ? (this.physical(m, move) ? { traits: ["forza"], skills: ["rissa"] } : { traits: ["speciale"], skills: ["incanalare"] }) : null;
    const base = moveDice(how ? { ...this.entry(move), accuracy: { ...move.accuracy, ...how } } as MoveEntry : this.entry(move), { ...m.stats, will, attributes: this.attributes(m) } as PokemonStats, m.rank, m.types).accuracy;
    if (base === null) return null;
    if (why) {
      const read = (k: string) => (k === "volonta" ? will : k in m.stats.attributes ? this.value(m, k as Stat) : (m.stats.social[k] ?? 0));
      const best = (list: readonly string[], of: (k: string) => number) => [...list].sort((a, b) => of(b) - of(a))[0]!;
      const trait = best(how?.traits ?? move.accuracy.traits ?? [], read);
      const skill = best(how?.skills ?? move.accuracy.skills ?? [], (k) => m.stats.skills[k] ?? 0);
      const own = { of: m.id, as: OWN };
      if (trait in m.stats.attributes) why.pool.add(this.pieces(m, trait as Stat));
      else why.pool.mark(named(trait), read(trait), own);
      why.pool.mark(label(skill), why.pool.at + (m.stats.skills[skill] ?? 0), own);
      why.pool.mark("Grado", base, own);
      if (isMax(move.id) && move.category !== "supporto") why.pool.mark("Mossa Dynamax", base + 2);
    }
    let dice = base + (isMax(move.id) && move.category !== "supporto" ? 2 : 0) + this.value(m, "precisione") + this.sum(m, "aim_dice");
    if (move.fx.repeat > 1) dice += this.sum(m, "multi_accuracy");
    why?.pool.mark("Precisione, abilità e strumenti", dice, { of: m.id, as: OWN });
    const aimed = at ?? this.foes(m).slice(0, 1);
    const physical = this.physical(m, move);
    const sky = move.fx.low_on?.find((x) => x.weather.includes(this.weather(m)!));
    let low = Math.max(0, (sky ? sky.low : move.fx.low) - this.sum(m, "low_less")) + (move.fx.steps ? hit - 1 : 0) + (this.b.field?.gravita && move.type === "volante" && physical ? 2 : 0) + (physical ? this.sum(m, "low") : 0);
    why?.minus.mark("Mossa poco precisa", low);
    if (low > 0) dice += this.sum(m, "low_dice");
    why?.pool.mark("Abilità o strumento", dice, { of: m.id, as: OWN });
    // One roll for everyone: who is hard to see hides only itself.
    if (aimed.length && move.fx.target === "foe") low += Math.min(...aimed.map((x) => this.sum(x, "blurred") + (x.status.confusione && this.trait(x, "tangled") ? 1 : 0)));
    why?.minus.mark("Bersaglio difficile da colpire", low);
    if (move.fx.target === "foe" && this.is("nebbia")) low++;
    why?.minus.mark("Nebbia", low);
    if (move.fx.shield) low += 2 * this.streak(m);
    why?.minus.mark("Scudo usato di nuovo", low);
    if (m.marks.reckless) low -= Math.max(0, (sky ? sky.low : move.fx.low) - this.sum(m, "low_less"));
    why?.minus.mark("Attacco senza riserve", low);
    const pinch = this.passives(m).some((p) => p.pinch === move.type);
    const blur = this.has(m, "no_blur") || m.marks.keen ? 0 : m.blur;
    if (why) {
      why.pool.mark("Almeno 1 dado", Math.max(1, dice));
      why.minus.mark("Precisione ridotta", low + blur);
      why.minus.mark("Dolore", low + blur + (pinch ? 0 : this.pain(m)));
      why.minus.mark("Confusione o maledizione", low + blur + (pinch ? 0 : this.pain(m)) + this.troubles(m));
    }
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
    if (m.tera && /^tera(scoppio|cluster)$/.test(move.id)) return m.tera.type;
    if (move.fx.tags.includes("meteo")) return ({ sole: "fuoco", desertico: "fuoco", pioggia: "acqua", temporale: "acqua", sabbia: "roccia", neve: "ghiaccio", bufera: "ghiaccio", vento: "volante" } as const)[this.weather(m) ?? ("" as Weather)] ?? move.type;
    const { type_from: from, form_type: form } = move.fx;
    let type = move.type;
    if (from === "first") type = m.types[0] ?? type;
    else if (from === "second") type = m.types[1] ?? m.types[0] ?? type;
    else if (from === "terrain") type = this.b.terrain ? ON_TERRAIN[this.b.terrain.kind].types[0]! : type;
    else if (from === "place") type = this.around().types[0]!;
    else if (from === "module") type = MODULES.find(([re]) => re.test((this.book.items[m.held ?? ""]?.name ?? "").toLowerCase()))?.[1] ?? type;
    else if (from === "choice" && TYPES.includes(m.mode as PkType)) type = m.mode as PkType;
    if (form && (this.inShape(m, form.form) || m.mood === form.form)) type = form.type;
    for (const p of this.passives(m)) if (p.turns && (p.turns.from === "tutte" || (p.turns.from === "suono" ? move.fx.tags.includes("suono") : type === "normale"))) type = p.turns.to;
    if (type === "normale" && (this.b.field?.plasma || m.marks.plasma)) type = "elettro";
    return m.marks.electrified && move.category !== "supporto" ? "elettro" : type;
  }

  /**
   * How a move's type hits: -2..2, or null for nothing at all. `seen`: only by what can be seen, that is
   * without the target's ability until it has shown itself.
   */
  against(user: Mon, target: Mon, move: BookMove, o: { seen?: boolean } = {}): number | null {
    const fx = move.fx;
    if (fx.neutral) return 0;
    if (o.seen && target.guise) return this.against(user, { ...target, types: this.mon(target.guise).types, guise: undefined }, move, o);
    const type = this.typeOf(user, move);
    if (move.category !== "supporto" && GREAT[this.weather() ?? ("" as Weather)]?.kills === type) return null;
    if (target.max_form && (fx.finishes || fx.bonus.some((x) => x.when === "heavy" || x.when === "heavier"))) return null;
    if (fx.only_chosen && user.mode && !target.types.includes(user.mode as PkType)) return null;
    const force = !!fx.no_immunity || this.trait(target, "exposed") || (type === "terra" && this.trait(target, "weighed")) || this.trait(user, "breaks") || (type === "veleno" && this.trait(user, "corrodes"));
    if (!force && fx.zeta !== "blind" && (!o.seen || target.once.includes("known")) && this.passives(target).some((p) => p.immune?.includes(type) || (p.immune_tags && fx.tags.some((t) => p.immune_tags!.includes(t))))) return null;
    if (type === "terra" && target.marks.ground_free && !force) return null;
    if (fx.tags.includes("polvere") && target.types.includes("erba")) return null;
    let eff = effectiveness(type, target.types);
    if (eff === null) {
      const bare = target.types.filter((t) => effectiveness(type, [t]) !== null);
      const ghost = target.types.includes("spettro") && (this.has(user, "ghosts") || target.marks.unveiled);
      const ground = type === "terra" && target.marks.grounded;
      if (!ghost && !ground && !force && !(user.tera && target.tera)) return null;
      eff = bare.length ? effectiveness(type, bare)! : 0;
    }
    if (fx.super_on.some((t) => target.types.includes(t))) eff = Math.max(1, eff + 1);
    if (fx.also) {
      const more = effectiveness(fx.also, target.types);
      if (more === null) return null;
      eff += more;
    }
    if (type === "fuoco" && target.marks.tar) eff = Math.max(1, eff);
    if (fx.always_super || (user.tera && target.tera)) eff = Math.max(1, eff);
    if (eff > 0 && this.b.mute[type]) eff = 0;
    if (eff > 0 && target.types.includes("volante") && this.weather() === "vento") eff = 0;
    if (eff < 0 && this.trait(user, "tinted")) eff++;
    if (!o.seen && target.hp === target.max && this.trait(target, "shell_full")) eff = Math.min(-1, eff);
    return eff;
  }

  private rankDice(r: Rank) {
    return [1, 2, 4, 6, 8, 10, 10, 10][rankIndex(r)]!;
  }

  /** The damage roll; `fixed` when there is nothing to roll. `guess`: the defence anyone could suppose, for the opponent. */
  damageDice(user: Mon, target: Mon, move: BookMove, crit: boolean, o: { guess?: boolean; last?: boolean; hit?: number; power?: number; bare?: boolean; why?: Tally } = {}): { dice: number; fixed: number | null } | null {
    const fx = move.fx;
    if (fx.fixed !== null) return { dice: 0, fixed: fx.fixed };
    if (fx.finishes) return { dice: 0, fixed: (o.guess ? Math.max(1, Math.round((target.hp / target.max) * target.guess.hp)) : target.hp) + 1 };
    if (fx.bide || fx.gift) return null;
    const physical = this.physical(user, move);
    const type = this.typeOf(user, move);
    // A crystal does not take away what it was good at.
    const native = user.tera ? [...new Set([...user.types, ...user.tera.was])] : user.types;
    const stabbed = native.includes(type) ? 1 : 0;
    let n: number;
    const why = o.why;
    const own = { of: user.id, as: OWN };
    // What is of a kind that nobody has seen yet stays its own business.
    const shown = user.guise ? own : {};
    if (fx.dice) {
      if (fx.dice === "rank") n = this.rankDice(user.rank);
      else if (fx.dice === "half_left") n = Math.min(10, Math.floor((o.guess ? Math.round((target.hp / target.max) * target.guess.hp) : target.hp) / 2));
      else if (fx.dice === "their_max") n = o.guess ? target.guess.hp : target.max;
      else if (fx.dice === "their_left") n = (o.guess ? Math.round((target.hp / target.max) * target.guess.hp) : target.hp) + (Number(/\+ (\d)/.exec(move.damage)?.[1]) || 0);
      else if (fx.dice === "their_strength") n = (o.guess ? Math.max(target.guess.forza, target.guess.speciale) : Math.max(this.value(target, "forza"), this.value(target, "speciale"))) + (Number.parseInt(move.power, 10) || 0) + stabbed;
      else if (fx.dice === "difference") n = Math.min(10, Math.max(0, (o.guess ? target.guess.hp : target.max) - user.hp));
      else {
        const t = user.took;
        if (!t || (fx.dice === "last_physical" && t.category !== "fisica") || (fx.dice === "last_special" && t.category !== "speciale")) return null;
        n = t.dice + 2;
      }
    } else if (fx.power_dice) n = this.value(user, physical ? "forza" : "speciale") + (o.power ?? 3) + stabbed;
    else {
      const base = moveDice({ ...this.entry(move), type, ...(fx.either ? { damage: `Forza/Speciale + ${Number.parseInt(move.power, 10) || 0}` } : {}) }, { ...user.stats, attributes: this.attributes(user) } as PokemonStats, user.rank, native);
      if (base.damage === null) return null;
      n = base.damage;
      if (this.b.mute[type] || user.marks[`!spent_${type}`]) n -= Number.parseInt(move.power, 10) || 0;
    }
    if (move.category === "supporto") return null;
    if (why) {
      if (fx.dice) why.mark("Dadi della mossa", n, own);
      else {
        const from = fx.power_dice ? [physical ? "forza" : "speciale"] : fx.either ? ["forza", "speciale"] : damageTraits(move.damage);
        const trait = [...from].sort((a, b) => this.value(user, b as Stat) - this.value(user, a as Stat))[0] as Stat;
        why.add(this.pieces(user, trait));
        why.mark("Potenza della mossa", n - stabbed);
        why.mark("Stesso tipo del Pokémon", n, shown);
      }
    }

    for (const x of fx.bonus) {
      const times = this.times(x, user, target, move, !!o.last, !!o.guess);
      if (x.when === "bare_hands") n -= times * x.dice;
      else n += Math.sign(x.dice) * Math.min(x.max ?? 99, times * Math.abs(x.dice));
    }
    why?.mark("Effetto della mossa", n);
    if (fx.tags.includes("curl") && user.marks.curled) n++;
    if (fx.steps) n += (o.hit ?? 1) - 1;
    if (user.marks.edge && this.contact(move)) n++;
    why?.mark("Preparazione", n);
    n += user.cheered ?? 0;
    why?.mark("Incoraggiamento", n);
    const stab = native.includes(type) || this.trait(user, "protean");
    if (stab && !native.includes(type)) n++;
    if (user.tera) n += !user.tera.first ? 2 : !user.tera.was.includes(user.tera.type) ? 3 : type === user.tera.type ? 5 : 0;
    why?.mark("Teracristallo e tipo", n, shown);
    if (user.marks.spurred) n += 3;
    why?.mark("Legame", n);
    if (user.mode === "forza" && this.sheer(user, move)) n += 2;
    for (const p of this.passives(user)) if (p.choice && !isMade(move.id)) {
      const mine = user.choice ? user.choice === move.id : !p.choice.category || (p.choice.category === "fisica") === physical;
      if (!mine) n -= Math.min(3, Number.parseInt(move.power, 10) || 0);
      else n += p.choice.power ?? 0;
    }
    if (this.trait(user, "slower_dice") && this.times({ when: "slower", dice: 1 }, user, target, move, false)) n++;
    why?.mark("Abilità e strumenti", n, own);
    // What others spread around them; the same thing twice does not add up.
    const auras = new Map<string, number>();
    const turned = this.everyone().flatMap((x) => this.passives(x).flatMap((p) => p.inverts ?? []));
    if (this.exists("aura")) for (const x of this.everyone()) for (const p of this.passives(x)) for (const a of p.aura ?? []) {
      if (a.who !== "all" && (x.side !== user.side || (a.who === "allies" && x.id === user.id))) continue;
      if ((!a.types || a.types.includes(type)) && (!a.special || !physical)) auras.set(x.ability ?? "", x.id === user.id && turned.includes(this.abilityName(x).toLowerCase()) ? -a.by : a.by);
    }
    for (const by of auras.values()) n += by;
    why?.mark("Auree in campo", n);
    // Blind to whatever has changed in the one in front.
    if (this.trait(target, "unaware")) n += this.value(user, physical ? "forza" : "speciale", true) - this.value(user, physical ? "forza" : "speciale");
    why?.mark("Il bersaglio ignora i cambiamenti", n);
    for (const p of this.passives(user)) {
      for (const d of p.dice ?? []) {
        const ok = (!d.types || d.types.includes(type)) && (!d.tags || d.tags.some((t) => fx.tags.includes(t))) && (!d.power || (Number.parseInt(move.power, 10) || 99) <= d.power) && (!d.stab || stab)
          && (!d.recoil || fx.recoil) && (!d.contact || this.contact(move)) && (!d.physical || physical) && (!d.weather || this.weather(user) === d.weather) && (!d.multi || fx.repeat > 1) && (!d.name || move.name.toLowerCase().includes(d.name));
        if (ok) n += d.by;
      }
      if (p.pinch === type && user.hp <= Math.floor(user.max / 2)) n += 2;
    }
    if (user.marks[`fired_${type}`]) n++;
    if (this.trait(user, "ripe") && (fx.only_if?.some((k) => k === "berry" || k === "ate") || fx.effects.some((e) => e.op === "item" && e.what === "eat"))) n += 2;
    if (physical && user.sex !== undefined && target.sex !== undefined && this.trait(user, "rivalry")) n += user.sex === target.sex ? 1 : -1;
    why?.mark("Abilità e strumenti", n, own);
    if (user.boosted?.type === type) n += user.boosted.dice;
    why?.mark("Tipo potenziato", n);
    const w = this.weather(user);
    if ((w === "sole" && type === "fuoco") || (w === "pioggia" && type === "acqua") || (w === "neve" && type === "ghiaccio")) n++;
    if (GREAT[w ?? ("" as Weather)]?.feeds === type) n += 2;
    why?.mark("Meteo", n);
    const t = this.b.terrain?.kind;
    if ((t === "erboso" && type === "erba") || (t === "elettrico" && type === "elettro") || (t === "psichico" && type === "psico")) n++;
    if (t === "nebbioso" && type === "drago") n -= Number.parseInt(move.power, 10) || 0;
    why?.mark("Terreno", n);
    if (type === "elettro" && this.is("scariche")) n++;
    why?.mark("Luogo della lotta", n);
    if (target.cover && target.cover.level < 4 && !fx.ignore_shield && !fx.ignore_defence) n -= target.cover.level;
    why?.mark("Riparo del bersaglio", n);
    if (crit && !target.marks.no_crit) n += this.passives(user).find((p) => p.crit_dice)?.crit_dice ?? 2;
    why?.mark("Brutto colpo", n);
    if (!fx.ignore_defence && !o.bare) {
      const by = physical || fx.uses_defence ? "difesa" : "difesa_speciale";
      if (why) why.add(this.pieces(target, by, `${named(by)} del bersaglio`, this.trait(user, "unaware")), -1);
      n -= o.guess ? cap(target.guess[by === "difesa" ? "defense" : "special_defense"] + (target.up[by] ?? 0) - (target.down[by] ?? 0)) : this.value(target, by, this.trait(user, "unaware"));
    }
    why?.mark("Almeno 1 dado", Math.max(1, n));
    return { dice: Math.max(1, n), fixed: null };
  }

  private times(x: MoveFx["bonus"][number], u: Mon, t: Mon, move: BookMove, last: boolean, guess = false): number {
    const { when } = x;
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
      case "asleep": return Number(this.sleeps(t));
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
      case "their_lost_hp": return guess ? Math.round((1 - t.hp / t.max) * t.guess.hp) : t.max - t.hp;
      case "their_hp_over": return more(guess ? Math.round((t.hp / t.max) * t.guess.hp) : t.hp, 4);
      case "first": return Number(u.acts <= 1 && u.used.every((id) => id === move.id));
      case "sun": return Number(this.weather(u) === "sole");
      case "lowered": return Number(u.lowered === this.b.round);
      case "terrain": return Number(!!this.b.terrain && (!x.on || this.b.terrain.kind === x.on));
      case "weak": return Number((this.against(u, t, move, { seen: guess }) ?? 0) > 0);
      case "pair": return Number(Object.values(this.b.mons).some((m) => m.used.some((id) => this.book.moves[id]?.name === x.name)));
      case "low_will": return u.will <= 0 ? 4 : Number(u.will <= Math.floor(u.will_max / 2));
      case "unhappy": return more(5, u.happiness);
      case "avenge": return this.fallen(u).some((f) => !f.avenged && f.round >= this.b.round - 1) ? u.loyalty : 0;
      case "fallen": return this.fallen(u).length;
      case "struck": return u.struck ?? 0;
      case "maxed": return Number(!!t.max_form);
      case "thrown": return u.held ? (this.book.items[u.held]?.thrown ?? 4) : 0;
    }
  }

  /** Companions fallen in this battle. */
  private fallen(m: Mon) {
    return (this.b.falls ?? []).filter((f) => f.side === m.side && f.mon !== m.id);
  }

  /** Touches the target: physical, and not from afar. */
  contact(move: BookMove, by?: Mon) {
    if (by && this.trait(by, "far")) return false;
    return move.category.startsWith("fisica") && !move.fx.ranged;
  }

  // ---------- rolls ----------

  /** A roll of an action: successes left after what takes them away, and what remains certain. */
  private roll(m: Mon, dice: number, minus: number, sure = 0, why?: Why): { rolled: number[]; net: number } {
    let rolled = this.dice.dice(dice);
    if (m.redo) {
      delete m.redo;
      const again = this.dice.dice(dice);
      const good = (r: number[]) => r.filter((x) => x >= 4).length;
      this.say("info", `${this.who(m)} ce la mette tutta: ritira ogni dado e tiene il risultato migliore (${good(rolled)} e ${good(again)}).`, { side: m.side, mon: m.id });
      if (good(again) > good(rolled)) rolled = again;
    }
    const at = rolled.findIndex((x) => x < 4);
    if (at >= 0 && (m.luck || m.marks.charm)) {
      if (!m.luck) delete m.marks.charm;
      const was = rolled[at]!;
      const now = this.dice.dice(1)[0]!;
      rolled[at] = now;
      this.swaps.set(rolled, { at, was });
      this.lucks.push({ round: this.b.round, kind: "luck", side: m.side, mon: m.id, text: `${m.luck ? "Volontà" : "Portafortuna"} di ${this.who(m)}: ritira un dado fallito, da ${was} a ${now}. ${now >= 4 ? "Un successo in più!" : "Fallito di nuovo."}` });
    }
    let net = Math.max(0, rolled.filter((x) => x >= 4).length - minus) + sure;
    const out = new Tally();
    if (why) {
      out.mark("Dadi riusciti", rolled.filter((x) => x >= 4).length);
      out.add(why.minus.parts, -1);
      out.mark("Non si va sotto 0", net - sure);
      out.mark("Successi sicuri", net);
    }
    if (m.fate) {
      net++;
      m.fate = false;
    }
    if (why) {
      out.mark("Volontà: successo sicuro", net);
      this.calcs.set(rolled, { pool: why.pool.parts, out: out.parts, ...(why.need === undefined ? {} : { need: why.need }) });
    }
    return { rolled, net };
  }
  private sense(m: Mon) {
    const [dice, minus] = [this.value(m, "percezione"), this.pain(m) + this.troubles(m)];
    return this.roll(m, dice, minus, 0, this.why(m, dice, minus, "percezione"));
  }
  private lucky(n: number): { hit: boolean; rolled: number[] } {
    const rolled = this.dice.dice(n);
    return { hit: rolled.includes(6), rolled };
  }

  // ---------- the loop ----------

  /** The option a choice is about, if it can be made as things stand. */
  pick(a: Ask, c: Choice): Option {
    const o = a.options.find((x) =>
      x.type === c.type && (!("move" in x) || x.move === c.move) && (!("to" in x) || (x.to === c.to && x.when === (c.when ?? "now"))) && (x.type !== "step" || x.way === (c.way ?? x.way)) && (!("item" in x) || (x.item === c.item && (!("targets" in x) || ("why" in x && !!x.why) || x.targets.includes(c.target ?? "")))) && (x.type !== "will" || x.use === c.use));
    if (!o) throw new Error("bad_request: questa scelta non è possibile adesso");
    if ((o.type === "help" || o.type === "guard" || o.type === "grab") && !o.targets.includes(c.target ?? "")) throw new Error("bad_request: scegli su chi");
    if (o.type === "ball" && c.target !== undefined && !(o.foes ?? []).some((f) => f.id === c.target) && this.active(1)?.id !== c.target) throw new Error("bad_request: questo bersaglio non è possibile");
    if ("why" in o && o.why) throw new Error(`bad_request: ${o.why}`);
    if (o.type === "move" && c.at) {
      if (!Array.isArray(c.at) || c.at.some((id) => !(o.targets ?? []).some((t) => t.id === id) && this.foeOf(this.mon(a.mon!))?.id !== id)) throw new Error("bad_request: questo bersaglio non è possibile");
      if (o.max && new Set(c.at).size > o.max) throw new Error(`bad_request: al massimo ${o.max} bersagli`);
    }
    if (o.type === "move" && c.mode !== undefined && !o.modes?.some((x) => x.id === c.mode)) throw new Error("bad_request: questa variante non è possibile");
    if (o.type === "form" && !o.modes.some((x) => x.id === c.mode)) throw new Error("bad_request: scegli cosa cambiare");
    return o;
  }

  /** `team`: whose choice it is. */
  choose(team: number, c: Choice) {
    const a = this.b.ask;
    if (!a || a.team !== team) throw new Error("bad_request: non tocca a te scegliere");
    const o = this.pick(a, c);
    if (o.type === "form") {
      if (/^(mega|tera|max|legame):/.test(c.mode!)) this.empower(this.mon(a.mon!), c.mode!);
      else this.reshape(this.mon(a.mon!), c.mode!);
      if (this.b.over) this.b.ask = null;
      else this.again(a);
      return;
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
        const play = this.play(m!, o.move, { level: this.lateLevel(m!, this.book.moves[o.move]!), late: true, to: a.play!.by, ...(c.mode ? { mode: c.mode } : {}), at: this.aimed(m!, this.book.moves[o.move]!, c.at ?? [a.play!.by]) });
        this.holdBack(m!, play, c);
        this.push({ t: "roll", play });
      }
    } else if (o.type === "switch") this.sent(team, o.to);
    this.run();
  }

  /** What this one's blows would do to that one, on average, and the dice to land them (balance.ts). */
  threats(m: Mon, t: Mon): { move: string; dice: number; minus: number; hp: number }[] {
    return m.moves.flatMap((id) => {
      const move = this.book.moves[id]!;
      const a = move.category === "supporto" ? null : this.aim(m, move);
      const d = a && this.damageDice(m, t, move, false);
      return a && d ? [{ move: id, dice: a.dice, minus: a.minus, hp: (move.fx.repeat > 1 ? 1.5 : 1) * expected({ damage: d.fixed ?? d.dice, eff: this.against(m, t, move, { seen: true }) }, move) }] : [];
    });
  }
  /** The round a choice made now is for: the next one, when this one is over for it. */
  roundOf(m: Mon): number {
    return this.b.round + (this.out(m) ? 1 : 0);
  }
  /**
   * What this one could choose if it were its turn, after `queued`: asked of a copy, nothing happens here.
   * null = nothing can be chosen ahead: it sleeps, it is busy with something, or it may not listen.
   */
  foresee(id: string, queued: Choice[] = []): Ask | null {
    const now = this.b.mons[id];
    if (!now || this.b.over || !this.inField(now) || (now.gap ?? 0) > 1 || now.status.sonno || now.status.tentennamento || now.recharge > 0 || now.charge || now.frenzy) return null;
    const e = new Engine(JSON.parse(JSON.stringify({ ...this.b, booked: undefined })) as Battle, this.book, randomDice(Math.random));
    const m = e.mon(id);
    if (e.out(m)) Object.assign(m, { acts: 0, used: [], times: {}, done: false });
    m.hold = false;
    for (const c of queued) {
      if (c.type !== "hold") m.acts += Math.max(1, c.hits ?? 1);
      if (c.move) m.used.push(c.move);
    }
    if (m.acts >= MAX_ACTIONS) return null;
    m.heard = { round: e.b.round, listens: true };
    e.b.ask = null;
    e.askAct(m);
    return e.b.ask;
  }
  /** Something said or done that no rule needs to know of. */
  speak(text: string, more: Partial<Event> = {}) {
    this.say("said", text, more);
  }
  /** Enough of the other side is down for them to think of stopping; never where a medal is at stake. */
  yielding(): boolean {
    const theirs = Object.values(this.b.mons).filter((m) => m.side === 1 && !m.gone && !m.human);
    const sum = (f: (m: Mon) => number) => theirs.reduce((n, m) => n + f(m), 0);
    return !this.b.over && !this.b.steadfast && !this.b.place?.official && this.b.round >= 2 && sum((m) => m.hp) <= sum((m) => m.max) / 2;
  }
  /** Actions a trainer has used in this round, or why they cannot try anything now. */
  mayTry(team: number): { spent: number; why: string | null } {
    const t = this.b.teams[team]!;
    const spent = this.spent(team);
    const why = this.b.over || t.gone ? "la lotta è finita" : this.b.tried?.[team] === this.b.round ? "hai già tentato qualcosa in questo round" : spent >= MAX_ACTIONS ? "hai finito le azioni di questo round"
      : this.b.ask?.kind !== "act" || this.b.ambushed ? "aspetta che finisca questo scambio di colpi" : null;
    return { spent, why };
  }
  /** A trainer's own idea: it costs one of their actions, and does one of a few small things (rulebook pp. 24, 68). */
  attempt(team: number, t: { who: string; label: string; dice: number; minus: number; need: number; purpose: string; effect: Effect; on: string; risk: Risk; own: string; foe: string; win: string; lose: string; /** Against the rules of the League, as the Master sees it. */ foul?: string }): boolean {
    const { spent, why } = this.mayTry(team);
    if (why) throw new Error(`bad_request: ${why}`);
    const a = this.b.ask!;
    const on = this.b.mons[t.on];
    const ready = (id: string) => (this.b.mons[id] && this.inField(this.mon(id)) && this.mon(id).hp > 0 ? this.mon(id) : null);
    if (!["resa", "scena"].includes(t.effect) && !ready(t.on)) throw new Error(`bad_request: ${on ? `${on.name} non è più in campo` : "le cose sono cambiate"}: prova qualcos'altro`);
    if (t.effect === "resa" && !this.yielding()) throw new Error("bad_request: adesso non smetterebbero mai: prova qualcos'altro");
    const need = t.need + spent;
    const rolled = this.dice.dice(t.dice);
    const net = Math.max(0, rolled.filter((x) => x >= 4).length - t.minus);
    const ok = net >= need;
    this.spend(team);
    (this.b.tried ??= {})[team] = this.b.round;
    this.say("roll", `${t.who}${t.purpose ? `, ${t.purpose}` : ""}. ${t.label}: ${plural(net, "successo", "successi")} su ${need}${ok ? ": ci riesce" : ": non ci riesce"}.`, { dice: rolled, side: 0 });
    const told = ok ? t.win : t.lose;
    if (told) this.speak(told, { side: 0 });
    if (t.foul) this.foul(team, t.foul);
    if (ok) this.gain(t.effect, on);
    else {
      const m = t.risk === "scoperto" ? ready(t.own) : t.risk === "ira" ? ready(t.foe) : null;
      if (m) this.lend(m, t.risk === "ira" ? 1 : -1);
    }
    this.b.ask = null;
    this.again(a);
    return ok;
  }
  private lend(m: Mon, n: number) {
    m.helped = Math.max(-2, Math.min(6, (m.helped ?? 0) + n));
    if (!m.helped) delete m.helped;
    this.say("info", `${this.who(m)}: ${plural(Math.abs(n), "dado", "dadi")} in ${n > 0 ? "più" : "meno"} alla prossima Precisione.`, { side: m.side, mon: m.id });
  }
  private gain(effect: Effect, on: Mon | undefined) {
    if (effect === "resa") this.b.offer ??= { text: "", yes: [] };
    if (!on || effect === "resa" || effect === "scena") return;
    const at = { side: on.side, mon: on.id };
    if (effect === "slancio") this.lend(on, 2);
    else if (effect === "disturbo") this.lend(on, -2);
    else if (effect === "attira") {
      on.marks.lure = 1;
      this.say("info", `${this.who(on)} attira i colpi su di sé.`, at);
    } else if (effect === "riparo") {
      on.cover ??= { level: 1, hp: 3 };
      this.say("info", `${this.who(on)} è al riparo: difese +${on.cover.level}.`, at);
    } else {
      delete on.status.confusione;
      delete on.status.infatuazione;
      this.say("status", `${this.who(on)} torna in sé.`, at);
    }
  }
  /** One side's answer to those who would stop: all of `needed` have to agree. */
  /** Why this player cannot give up right now: never, but in the middle of an exchange of blows. */
  mayYield(team: number): string | null {
    return this.b.over || this.b.teams[team]!.gone ? "la lotta è finita" : ["act", "send"].includes(this.b.ask?.kind ?? "") && !this.b.ambushed ? null : "aspetta che finisca questo scambio di colpi";
  }
  /** A player gives up, on anyone's turn: the companions, if any, fight on; with nobody left it is lost. */
  giveUp(team: number) {
    const why = this.mayYield(team);
    if (why) throw new Error(`bad_request: ${why}`);
    const a = this.b.ask!;
    const wild = this.b.kind === "wild";
    this.speak(`${this.b.teams[team]!.name} ${wild ? "si ritira" : "si arrende"} e richiama i suoi Pokémon.`, { side: 0 });
    this.b.ask = null;
    const names = [...this.b.teams.filter((t) => t.side === 0 && t.gone).map((t) => t.name), this.b.teams[team]!.name];
    this.depart(team, 1, `${names.join(" e ")} ${names.length > 1 ? (wild ? "si ritirano" : "si arrendono") : wild ? "si ritira" : "si arrende"}`, true);
    if (this.b.over) return;
    if (a.team === team) this.run();
    else if (a.kind === "act") this.again(a);
    else this.b.ask = a;
  }
  settleOffer(team: number, yes: boolean, needed: number[]) {
    const o = this.b.offer;
    if (!o || this.b.over) throw new Error("stale: la proposta non c'è più");
    const name = this.b.teams[team]!.name;
    if (!yes) {
      delete this.b.offer;
      this.speak(`${name} rifiuta la resa: si continua.`, { side: 0 });
      return;
    }
    if (!o.yes.includes(team)) o.yes.push(team);
    if (needed.some((t) => !o.yes.includes(t))) return this.speak(`${name} accetterebbe la resa.`, { side: 0 });
    this.b.ask = null;
    this.finish(0, this.b.kind === "wild" ? "gli avversari si ritirano" : `${this.b.teams[1]!.name} si arrende`);
  }
  /** Companions who may play before the one who has to choose: nobody of the other side comes in between. */
  beside(): Mon[] {
    const a = this.b.ask;
    if (a?.kind !== "act" || a.side !== 0 || !a.mon || this.b.ambushed) return [];
    const order = this.order();
    const at = order.findIndex((m) => m.id === a.mon);
    if (at < 0) return [];
    const out: Mon[] = [];
    for (const m of [...order.slice(at + 1), ...order.slice(0, at)]) {
      if (this.out(m) || this.b.ahead?.includes(m.id)) continue;
      if (m.side !== 0) break;
      // Those before it in the order have to wait for the others to play again.
      out.push(m);
    }
    return out;
  }
  /** One of those plays now; then it is again up to whoever was choosing. */
  overtake(id: string) {
    const a = this.b.ask;
    if (!a?.mon || !this.beside().some((m) => m.id === id)) throw new Error("bad_request: non può agire adesso");
    this.b.ask = null;
    (this.b.ahead ??= []).push(id);
    this.b.turn++;
    this.mon(id).hold = false;
    this.push({ t: "turn", mon: id }, { t: "back", mon: a.mon });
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
      if (!this.b.over) this.settle();
    }
  }

  private do(t: Task) {
    switch (t.t) {
      case "start": return this.begin();
      case "round": return this.newRound();
      case "next": {
        const out = this.b.teams.findIndex((x) => !x.gone && (x.fouls?.length ?? 0) >= FOULS.length);
        if (out >= 0) this.depart(out, 1, `squalifica di ${this.b.teams[out]!.name}`);
        if (!this.b.over && this.b.stop) {
          const spent = this.b.teams.flatMap((x) => x.active.map((id) => this.mon(id))).filter((m) => !m.human && m.hp > 0 && m.hp <= this.b.stop!);
          if (spent.length) this.finish(new Set(spent.map((m) => m.side)).size > 1 ? null : other(spent[0]!.side), `${and(spent.map((m) => this.who(m)))} ${spent.length > 1 ? "sono arrivati" : "è arrivato"} al limite stabilito: ci si ferma qui, come d'accordo`);
        }
        return this.b.over ? undefined : this.nextTurn();
      }
      case "turn": return this.turn(this.mon(t.mon));
      case "back": {
        const m = this.mon(t.mon);
        this.b.turn++;
        return this.out(m) || !this.inField(m) ? undefined : this.turn(m);
      }
      case "ambush": return this.askAct(this.mon(t.mon), true);
      case "roll": return this.rollPlay(t.play);
      case "react": return this.askReact(t.play, t.mon);
      case "resolve": {
        this.resolve(t.play);
        return this.dances(t.play);
      }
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
    this.lurk(ours[0]!, theirs[0]!);
    this.initiative(...all);
    for (const m of all) if (m.hp > 0) this.entered(m);
  }

  /** Before anyone has seen it (rulebook p. 544): if it works, one action nobody it falls on can answer. */
  private lurk(m: Mon, foe: Mon) {
    if (!m.marks.ambush) return;
    delete m.marks.ambush;
    const sum = (x: Mon, a: Stat, k: string) => Math.max(1, this.value(x, a) + (x.stats.skills[k] ?? 0));
    const mine = this.roll(m, sum(m, "destrezza", "furtivita"), this.pain(m));
    const theirs = this.roll(foe, sum(foe, "percezione", "allerta"), 0);
    const ok = mine.net > theirs.net;
    this.say("roll", `${this.who(m)} tenta un'imboscata: ${plural(mine.net, "successo", "successi")} contro ${theirs.net}. ${ok ? `${this.who(foe)} non se ne accorge!` : `${this.who(foe)} se ne accorge.`}`, { dice: mine.rolled, side: m.side, mon: m.id });
    if (!ok) return;
    this.b.ambushed = foe.id;
    this.push({ t: "ambush", mon: m.id });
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
    (y.marks["!first"] ? 1 : 0) - (x.marks["!first"] ? 1 : 0) || (y.marks.fast ? 1 : 0) - (x.marks.fast ? 1 : 0) || (y.marks.slow ? 0 : 1) - (x.marks.slow ? 0 : 1) || (this.b.field?.distorta ? -1 : 1) * (y.init - x.init || y.score - x.score) || x.side - y.side || x.team - y.team || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0);

  private newRound() {
    const b = this.b;
    if (b.round >= MAX_ROUNDS) {
      this.finish(null, `dopo ${MAX_ROUNDS} round nessuno ha vinto`);
      return;
    }
    // An empty place is filled first.
    for (const [i, t] of b.teams.entries()) {
      if (!t.gone && t.active.filter((id) => !this.mon(id).human && !this.mon(id).origin).length < t.slots && this.bench(i).length) {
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
    delete b.ahead;
    for (const m of Object.values(b.mons)) if (m.boss) m.boss.left = m.boss.extra;
    delete b.ambushed;
    this.say("round", `Round ${b.round}`);
    for (const t of b.teams) Object.assign(t, { acts: 0, swaps: 0, moved: false, flee: false, next: {} });
    for (const m of Object.values(b.mons)) {
      Object.assign(m, { acts: 0, done: false, hold: false, before: m.used, used: [], times: {}, dodges: 0, clashed: false, luck: false, fate: false, fated: false, shield: null, healed: 0, hurt: false, hurt_by: null, hits: [], flinched: 0, struck: 0, robbed: undefined, echo: undefined });
      delete m.marks.clear_head;
      delete m.marks.rage;
      delete m.marks.reckless;
    }
    this.powered();
    this.push({ t: "next" });
    this.weathers();
    if (b.over) return;
    for (const m of this.order()) {
      if (["neve", "bufera"].includes(this.weather(m) ?? "")) m.chill ??= b.round;
      else delete m.chill;
      if (this.trait(m, "slow_start")) {
        if (b.round - m.since < 3) m.marks.slow = 1;
        else {
          delete m.marks.slow;
          m.marks.fast = 1;
          if (b.round - m.since === 3) this.say("status", `${this.abilityName(m)}: ${this.who(m)} si è svegliato del tutto, Forza e Destrezza +2.`, { side: m.side, mon: m.id });
        }
      }
      if (this.trait(m, "lazy") && (b.round - m.since) % 2 === 1) {
        const rolled = this.dice.dice(Math.max(1, m.loyalty));
        const n = rolled.filter((x) => x >= 4).length;
        this.say("roll", `${this.abilityName(m)}: Lealtà di ${this.who(m)}, ${plural(n, "successo", "successi")} su 2${n >= 2 ? "" : ": per questo round non si muove"}.`, { dice: rolled, side: m.side, mon: m.id });
        if (n < 2) [m.done, m.acts] = [true, MAX_ACTIONS];
      }
      if (this.trait(m, "late")) m.marks.slow = 1;
      if (this.trait(m, "quick_claw") && this.lucky(3).hit) {
        m.marks.fast = 1;
        this.say("info", `${this.abilityName(m)}: ${this.who(m)} scatta per primo.`, { side: m.side, mon: m.id });
      }
      if (m.wish) {
        const n = m.wish;
        m.wish = 0;
        this.heal(m, n, n > HEAL_CAP ? 5 : HEAL_CAP);
      }
      if (m.yawn && --m.yawn === 0) this.afflict(m, "sonno", 0, null);
      if (m.status.confusione) {
        const r = this.sense(m);
        if (r.net >= 2) m.marks.clear_head = 1;
        this.say("roll", `${this.who(m)} è confuso. Percezione: ${plural(r.net, "successo", "successi")} su 2: ${r.net >= 2 ? "per questo round agisce normalmente" : "le sue prove perdono successi"}.`, { dice: r.rolled, side: m.side, mon: m.id });
      }
    }
    // What was set in motion the round before arrives now, whoever is there.
    const due = b.later ?? [];
    delete b.later;
    for (const p of due) if (!b.over) {
      this.say("info", `${this.book.moves[p.move]!.name} arriva a segno.`, { side: p.side });
      this.resolve({ ...p, due: true });
    }
  }

  private nextTurn() {
    const b = this.b;
    if (!this.active(0) || !this.active(1)) return this.push({ t: "end" });
    const order = this.order();
    const free = order.filter((m) => !this.out(m));
    // Who held back was waiting for this: somebody has done something, so it may act now (rulebook p. 76).
    if (b.last !== null && !this.mon(b.last).hold) for (const m of free) if (m.id !== b.last) m.hold = false;
    // Everyone has finished, or is waiting for the other: the round is over.
    if (!free.length || free.every((m) => m.hold)) return this.push({ t: "end" });
    // The one after who played last, who may have fallen since.
    const last = b.last === null ? null : this.mon(b.last);
    const at = last ? order.filter((m) => m.id === last.id || this.before(m, last) < 0).length - 1 : -1;
    const turns = [...order.slice(at + 1), ...order.slice(0, at + 1)].filter((m) => !this.out(m));
    // Who has already played before its turn is passed over once.
    let next = turns[0]!;
    for (const m of turns) {
      next = m;
      if (!b.ahead?.includes(m.id)) break;
      b.ahead = b.ahead.filter((id) => id !== m.id);
    }
    b.last = next.id;
    b.turn++;
    this.push({ t: "turn", mon: next.id }, { t: "next" });
  }
  private out(m: Mon) {
    return m.done || m.acts >= MAX_ACTIONS || m.hp <= 0;
  }

  private turn(m: Mon) {
    // One alone against many: some of its actions cost it nothing.
    if (m.boss && m.boss.left > 0 && m.acts > 0) {
      m.boss.left--;
      m.acts--;
      m.used = [];
    }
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
      if (c.wait) {
        c.wait = false;
        this.say("info", `${this.who(m)} raccoglie ancora le forze.`, { side: m.side, mon: m.id });
        return;
      }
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
    const r = this.sense(m);
    s.got += r.net;
    const need = this.trait(m, "light_sleep") ? 2 : 5;
    const up = s.got >= need;
    this.say("roll", `${this.who(m)} dorme. Percezione: ${plural(r.net, "successo", "successi")}, in tutto ${s.got} su ${need}${up ? ": si sveglia" : ""}.`, { dice: r.rolled, side: m.side, mon: m.id });
    if (up) delete m.status.sonno;
    if (up) delete m.marks.nightmare;
    else if (m.marks.nightmare) {
      const d = this.dice.dice(1);
      this.hurt(m, 1, `L'incubo tormenta ${this.who(m)}`, d);
    }
  }

  /**
   * One stronger than its trainer (rulebook p. 115): with a rank of difference its loyalty decides, round by round,
   * whether it listens; with two it never does. Rolled the first time it matters in the round.
   */
  private listens(m: Mon): boolean {
    if (m.human) return true;
    if (this.exposed(m.team) && this.spent(m.team) >= MAX_ACTIONS) return false;
    const led = this.team(m).trainer ? this.team(m).active.filter((id) => !this.mon(id).human && this.mon(id).hp > 0).length : 0;
    // Three or more under the same voice: each has to make out its own order (rulebook p. 70).
    if (led > 2 && m.heard?.round !== this.b.round && (!m.gap || m.gap === 1)) {
      const r = this.sense(m);
      this.say("roll", `${this.who(m)} cerca di capire l'ordine tra ${led} Pokémon. Percezione: ${plural(r.net, "successo", "successi")} su ${led}${r.net >= led ? "" : ": fa di testa sua"}.`, { dice: r.rolled, side: m.side, mon: m.id });
      if (r.net < led || !m.gap) m.heard = { round: this.b.round, listens: r.net >= led, ...(r.net < led ? { lost: led } : {}) };
    }
    // Too much power for so thin a bond (p. 622): it has to find itself again, round by round.
    if (m.mega && !m.gap && bondOf(m) < 1 && m.heard?.round !== this.b.round) {
      const rolled = this.dice.dice(Math.max(1, m.happiness + m.loyalty));
      const n = rolled.filter((x) => x >= 4).length;
      m.heard = { round: this.b.round, listens: n >= 2 };
      this.say("roll", `Tanto potere travolge ${this.who(m)}. Felicità e Lealtà: ${plural(n, "successo", "successi")} su 2${n >= 2 ? ": resta in sé" : ": per questo round fa di testa sua"}.`, { dice: rolled, side: m.side, mon: m.id });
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
    if (fx.fallen || fx.bench) {
      const down = fx.fallen ? Object.values(this.b.mons).filter((x) => x.side === m.side && !x.human && !x.gone && x.hp <= 0 && (!fx.bench || x.team === m.team)) : [];
      return fx.bench ? [...this.friends(m), ...this.bench(m.team), ...down] : down;
    }
    if (fx.target === "self") return fx.many === "party" || fx.or_ally ? [m, ...this.friends(m)] : [];
    if (fx.target === "ally") return this.friends(m);
    // Who towers over the field stands before everyone else on its side.
    const giants = this.foes(m).filter((x) => x.max_form && x.hp > 0);
    if (giants.length) return fx.many === "random" || fx.many === "foes" ? giants : [...giants, ...this.friends(m)];
    // A blow may be aimed at a friend, too: seldom wise, sometimes useful.
    return fx.many === "random" || fx.many === "foes" ? this.foes(m) : [...this.foes(m), ...this.friends(m)];
  }
  /** Who it is aimed at in the end. `at`: what was asked for. */
  private aimed(m: Mon, move: BookMove, at: string[] = []): string[] {
    const fx = move.fx;
    const can = this.candidates(m, move);
    if (!can.length) return [];
    if (fx.many === "random") return [(can.length > 1 ? can[this.dice.pick(can.length)]! : can[0]!).id];
    const max = this.most(m, move);
    const asked = fx.area ? [] : can.filter((x) => at.includes(x.id));
    return (asked.length ? asked : fx.target === "foe" && !fx.area ? can.filter((x) => x.side !== m.side) : can).slice(0, max).map((x) => x.id);
  }

  private most(m: Mon, move: BookMove) {
    const { fx } = move;
    if (fx.many === "random") return 1;
    if (fx.many || fx.area) return this.reach(m);
    return fx.more_on && this.b.terrain?.kind === fx.more_on ? 2 : 1;
  }

  // ---------- moves that copy others ----------

  /** The moves this one could become, now. */
  private copyable(m: Mon, move: BookMove): BookMove[] {
    const { copy } = move.fx;
    if (!copy) return [];
    const good = (id: string) => {
      const x = this.book.moves[id];
      return x && !isMade(x.id) && x.id !== move.id && !x.fx.copy && !exclusive(x) && x.coverage !== "manuale" && !x.fx.only_reaction && !x.fx.asleep && (!copy.blows || x.category !== "supporto") ? [x] : [];
    };
    if (copy.from === "last") return this.foes(m).flatMap((f) => (f.last ? good(f.last) : []));
    if (copy.from === "own") return m.moves.flatMap(good);
    if (copy.from === "friend") return [...new Set([...Object.values(this.b.mons).filter((x) => x.side === m.side && x.id !== m.id && (x.team === m.team || this.team(x).active.includes(x.id))).flatMap((x) => x.moves)])].flatMap(good);
    return Object.keys(this.book.moves).flatMap(good).filter((x) => x.category !== "supporto");
  }
  private copied(m: Mon, move: BookMove, p: Play): BookMove | null {
    const all = this.copyable(m, move);
    const { from } = move.fx.copy!;
    if (!all.length) return null;
    if (from === "friend") return all.find((x) => x.id === p.mode) ?? all[0]!;
    if (from === "last") {
      const of = (p.at ?? []).map((id) => this.mon(id).last);
      return all.find((x) => of.includes(x.id)) ?? all[0]!;
    }
    if (from === "own") return all[this.dice.pick(all.length)]!;
    // Two dice: physical or special, and how strong. The nearest among those known here.
    const [kind, power] = [this.dice.dice(1), this.dice.dice(1)] as [number[], number[]];
    const wanted = kind[0]! >= 4 ? "speciale" : "fisica";
    const far = (x: BookMove) => Math.abs((Number.parseInt(x.power, 10) || 0) - power[0]!) + (x.category.startsWith(wanted) ? 0 : 10);
    const least = Math.min(...all.map(far));
    const near = all.filter((x) => far(x) === least);
    this.say("roll", `Il caso decide: mossa ${wanted}, potenza ${power[0]}.`, { side: m.side, mon: m.id, dice: [...kind, ...power] });
    return near[this.dice.pick(near.length)]!;
  }
  /** What a move asks to choose, besides whom it is aimed at. */
  private modes(m: Mon, move: BookMove): { id: string; text: string }[] {
    if (move.fx.modes === "tipo") return TYPES.map((t) => ({ id: t, text: `Tipo ${label(t)}` }));
    if (move.fx.modes === "forma") return this.siblings(m).length ? [{ id: "forma", text: "Se riesce, cambia forma" }, { id: "resta", text: "Resta nella sua forma" }] : [];
    if (move.fx.modes === "rinuncia") return m.count[`gave_${move.fx.missing}`] || !(m.stats.social[move.fx.missing!] ?? 0) ? [] : [{ id: "resta", text: "Così com'è" }, { id: "rinuncia", text: `Rinuncia per sempre ai suoi punti ${label(move.fx.missing!)}: la Precisione sale al massimo` }];
    if (move.fx.modes === "effetto") return [{ id: "1", text: "Rafforza chi la usa" }, { id: "2", text: "Indebolisce chi colpisce" }];
    if (this.sheer(m, move)) return [{ id: "forza", text: "Più forza: 2 dadi in più, senza effetti aggiuntivi" }, { id: "effetti", text: "Con i suoi effetti aggiuntivi" }];
    return move.fx.copy?.from === "friend" ? this.copyable(m, move).map((x) => ({ id: x.id, text: x.name })) : [];
  }
  /** It may give up what a blow adds, to strike harder. */
  private sheer(m: Mon, move: BookMove) {
    return move.category !== "supporto" && !move.fx.modes && !move.fx.copy && move.fx.effects.length > 0 && this.trait(m, "sheer");
  }
  /** Without a choice: the type that hurts the most, or the first that is there. */
  private defaultMode(m: Mon, move: BookMove, at: Mon[]): string | undefined {
    const all = this.modes(m, move);
    if (move.fx.modes !== "tipo") return all[0]?.id;
    const t = at[0];
    if (!t) return all[0]?.id;
    if (move.fx.only_chosen) return t.types[0] ?? all[0]?.id;
    return [...TYPES].sort((x, y) => (effectiveness(y, t.types) ?? -9) - (effectiveness(x, t.types) ?? -9))[0];
  }

  /** Why the target, as it is, makes the move fail. */
  private unfit(move: BookMove, t: Mon): boolean {
    const { vs } = move.fx;
    if (vs === "asleep") return !this.sleeps(t);
    if (vs === "item") return !t.held && !this.b.spent?.some((x) => x.side === t.side);
    if (vs === "light") return t.types.includes("volante") || t.weight > 200;
    return !!move.fx.once_each && !!t.count[`by_${move.id}`];
  }

  /** Why a move cannot be used now; null = it can. */
  usable(m: Mon, move: BookMove): string | null {
    const fx = move.fx;
    const foe = this.foeOf(m);
    if ((!move.accuracy.traits?.length || !move.accuracy.skills?.length) && !(fx.either || fx.missing || fx.by_will || fx.copy)) return "la sua precisione si decide a voce: non è ancora automatica";
    if (move.coverage === "manuale") return "il suo effetto non è ancora automatico";
    const no = this.barred(m, move);
    if (no) return no;
    if (fx.shield && m.marks.reckless) return "in questo round ha scelto di non difendersi";
    if (fx.fallen && !fx.bench && !this.candidates(m, move).length) return "nessun compagno è svenuto";
    if (fx.target === "ally" && !this.candidates(m, move).length) return fx.bench ? "non c'è un compagno da aiutare" : "serve un alleato in campo";
    if (fx.copy && !this.copyable(m, move).length) return "non c'è nessuna mossa da copiare";
    if (m.echo && m.echo.moves[m.echo.at] !== move.id) return m.echo.at < m.echo.moves.length ? `deve ripetere ${this.book.moves[m.echo.moves[m.echo.at]!]?.name}` : "ha finito di ripetere le sue azioni";
    if (this.exists("bans") && this.everyone().some((x) => this.passives(x).some((p) => p.bans?.includes(move.name.toLowerCase())))) return "l'abilità di qualcuno in campo la impedisce";
    if (m.marks["!gag"] && fx.tags.includes("suono")) return "non può usare mosse di suono";
    if (m.marks.toll && m.will < 1) return "ogni azione costa 1 Volontà, e non ne ha più";
    if (this.foes(m).some((x) => x.marks.sealing && x.moves.includes(move.id))) return "l'avversario gliela impedisce";
    if (fx.not_type && m.types.includes(fx.not_type)) return `non funziona se chi la usa è di tipo ${label(fx.not_type)}`;
    if ((fx.vs || fx.once_each) && foe && this.foes(m).every((x) => this.unfit(move, x))) return { asleep: "il bersaglio deve dormire", item: "il bersaglio non ha strumenti", light: "il bersaglio vola o pesa troppo" }[fx.vs ?? ("" as "item")] ?? "funziona una volta sola su ogni bersaglio";
    for (const k of fx.only_if ?? []) {
      const no = k === "terrain" ? !this.b.terrain && "serve un campo attivo"
        : k === "not_twice" ? m.before.includes(move.id) && "non due round di fila"
        : k === "not_final" ? !!m.final && "chi ha finito di evolversi non può usarla"
        : k === "snow" ? !["neve", "bufera"].includes(this.b.weather?.kind ?? "") && "serve la neve"
        : k === "berry" ? !(m.held && this.book.items[m.held]?.berry) && "serve una bacca da tenere"
        : k === "ate" ? m.ate !== this.b.round && "prima deve mangiare qualcosa in questo round"
        : k === "all_used" ? m.moves.some((id) => id !== move.id && !m.ever.includes(id)) && "prima deve usare tutte le altre mosse"
        : k === "half" ? m.hp > Math.floor(m.max / 2) && "ha ancora troppi PS"
        : k === "will" ? m.will < 1 && "serve Volontà" : false;
      if (no) return no;
    }
    if (fx.only_reaction) return "solo come risposta a un attacco";
    if (fx.asleep !== !!m.status.sonno && !(fx.asleep && this.trait(m, "drowsy"))) return fx.asleep ? "solo mentre dorme" : "sta dormendo";
    const again = m.frenzy?.move === move.id && m.frenzy.n < 3;
    const n = m.used.filter((x) => x === move.id).length;
    const often = this.trait(m, "one_move") || (fx.again_for && m.species.toLowerCase().startsWith(fx.again_for)) ? MAX_ACTIONS : fx.again;
    if (n >= often && !again) return m.frenzy?.move === move.id ? "la frenesia dura al massimo tre volte" : "già usata in questo round";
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
      return { id: t.id, damage: d ? (d.fixed ?? d.dice) : null, eff: d ? this.against(m, t, move, { seen: true }) : 0, ...(t.side === m.side ? { ally: true } : {}), ...(this.piles(m, move, t) ? { foul: true } : {}) };
    };
    const can = this.candidates(m, move);
    const foe = this.foeOf(m);
    const modes = why ? [] : this.modes(m, move);
    const first = foe && on(foe);
    return {
      type: "move", move: move.id, dice: a ? Math.max(1, a.dice + (m.helped ?? 0)) : 0, minus: a?.minus ?? 0, need: m.acts + 1, damage: first?.damage ?? null, eff: first ? first.eff : 0,
      hits: Math.min(move.fx.repeat, MAX_ACTIONS - m.acts), coverage: move.coverage, ...(level ? { level } : {}), ...(why ? { why } : {}),
      ...(can.length > 1 ? { targets: can.map(on), max: this.most(m, move) } : {}),
      ...(!why && can.some((t) => this.piles(m, move, t)) ? { foul: FOUL_STATUS } : {}),
      ...(modes.length ? { modes } : {}),
    };
  }

  /** In an official battle: it would add a problem to one that already has another. */
  private piles(m: Mon, move: BookMove, t: Mon): boolean {
    return !!this.b.place?.official && t.side !== m.side && move.fx.effects.some((e) => (e.op === "status" && e.who === "foe" && this.second(t, e.status)) || (e.op === "yawn" && this.second(t, "sonno")));
  }
  private second(t: Mon, status: Status): boolean {
    const same = (k: Status) => k === status || (status === "intossicazione" && k === "veleno");
    return PROBLEMS.includes(status) && !t.status[status] && PROBLEMS.some((k) => t.status[k] && !same(k));
  }
  /** Something the League forbids, seen by the referee: a warning, then a fine, then out (rulebook p. 16). */
  private foul(team: number, why: string) {
    const t = this.b.teams[team]!;
    if (!this.b.place?.official || this.b.over || !t.trainer || t.side !== 0 || t.gone) return;
    const n = (t.fouls ??= []).push(why);
    this.say("foul", `Irregolarità: ${why}. L'arbitro: ${FOULS[Math.min(n, FOULS.length) - 1]}.`, { side: 0 });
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
    for (const x of this.foes(m)) if (x.hp > 0) {
      if (this.trait(x, "traps") && !this.trait(m, "traps")) return true;
      if (this.trait(x, "traps_ground") && !this.flying(m)) return true;
      if (this.trait(x, "traps_steel") && m.types.includes("acciaio")) return true;
    }
    if (this.commands(m) || this.trait(m, "exposed")) return true;
    return !!(m.marks.block || m.marks.trap) || this.foes(m).some((x) => x.grips === m.id) || (this.is("fango") && !this.flying(m) && !m.human);
  }

  private askAct(m: Mon, ambush = false) {
    const team = this.team(m);
    const options: Option[] = [];
    if (ambush) {
      const moves = m.moves.map((id) => this.option(m, this.book.moves[id]!));
      this.b.ask = { side: m.side, team: m.team, kind: "act", mon: m.id, options: [...moves, { type: "finish" }, ...this.wills(m)] };
      return;
    }
    if (m.status.congelamento) {
      // Locked in the ice: the only thing to do is to break it.
      for (const id of m.moves) {
        const move = this.book.moves[id]!;
        const d = move.category === "supporto" ? null : this.iceDice(m, move);
        if ((d !== null || move.fx.thaws) && this.usable(m, move) === null) options.push({ type: "ice", move: id, dice: d ?? 1 });
      }
    } else {
      for (const id of m.moves) options.push(this.option(m, this.book.moves[id]!));
      // Any body can do it (p. 74): offered to whoever has a trainer to ask for it.
      if (m.side === 0 && !m.human && !m.origin && team.trainer) options.push(this.option(m, this.book.moves[(m.stats.attributes.speciale ?? 0) > (m.stats.attributes.forza ?? 0) ? SCUFFLE_FAR : SCUFFLE]!));
      if (m.status.bruciatura) options.push({ type: "flames", dice: Math.max(1, this.value(m, "destrezza") + (m.stats.skills.atletica ?? 0)), need: [4, 6, 8][m.status.bruciatura.n - 1]! - m.status.bruciatura.got });
      options.push({ type: "hold" });
    }
    options.push({ type: "finish" });
    const modes = this.shapes(m);
    if (modes.length) options.push({ type: "form", modes });
    const human = this.human(m.team);
    const spent = this.spent(m.team);
    const wild = this.b.kind === "wild";
    if (!m.status.congelamento) options.push(...this.manoeuvres(m));
    if (team.trainer) {
      const why = this.blocked(m) ? "è bloccato in campo" : undefined;
      if (!m.human && !m.origin) {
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
    const heeds = this.listens(m);
    if (heeds) {
      const more = this.powers(m);
      if (more.length && modes.length) modes.push(...more);
      else if (more.length) options.push({ type: "form", modes: more });
      if (!m.status.congelamento) options.push(...this.zetas(m));
    }
    this.b.ask = { side: m.side, team: m.team, kind: "act", mon: m.id, options, ...(heeds ? {} : { unruly: true }) };
  }

  /** The remedies of the bag, and who they would help. */
  private items(m: Mon): Option[] {
    const team = this.team(m);
    // In an official battle nobody should touch the bag (rulebook p. 16): the player can, and the referee sees it.
    const official = !!this.b.place?.official;
    if (this.b.field?.magica || (official && team.side === 1)) return [];
    const foul = official ? { foul: FOUL_ITEM } : {};
    const near = m.human ? this.friends(m).concat(m) : [m];
    return team.bag.flatMap((i): Option[] => {
      const r = this.book.items[i.id]?.remedy;
      if (!r || i.qty < 1) return [];
      const needs = (x: Mon) => (r.hp !== 0 && x.hp < x.max && !x.marks.no_heal && (r.free || x.healed < HEAL_CAP)) || r.cures.some((s) => x.status[s]);
      const targets = r.revives ? Object.values(this.b.mons).filter((x) => x.team === m.team && !x.human && x.hp <= 0 && !x.gone) : near.filter((x) => needs(x) && !x.marks["!no_items"]);
      const most = (x: Mon) => Math.min(i.doses ?? 0, HEAL_CAP - x.healed, x.max - x.hp);
      const roll = { dice: Math.max(1, team.trainer?.medicine ?? 0), need: this.spent(m.team) + 1 };
      if (targets.length) return [{ type: "item", item: i.id, targets: targets.map((x) => x.id), max: r.hp === "doses" ? Math.max(...targets.map(most)) : 1, ...roll, ...foul }];
      // It would help, but not now: said, instead of a medicine that vanishes from the list.
      const hurt = r.revives || !r.hp ? [] : near.filter((x) => x.hp < x.max);
      if (!hurt.length) return [];
      return [{ type: "item", item: i.id, targets: [], max: 1, ...roll, why: hurt.some((x) => x.healed >= HEAL_CAP) ? `in questo round ha già recuperato ${HEAL_CAP} PS, il massimo` : "adesso non può essere curato" }];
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
    const near = this.foes(m).filter((x) => !x.human).map((x) => x.id);
    if (near.length && this.team(m).trainer && !m.grips && !m.times["~grab"]) out.push({ type: "grab", targets: near, dice: Math.max(1, this.value(m, "forza") + Math.max(m.stats.skills.atletica ?? 0, m.stats.skills.rissa ?? 0)), need: m.acts + 1 });
    if (m.human && m.cover?.level !== 4) {
      if (m.spotted) out.push({ type: "hide", level: 4 });
      else out.push({ type: "search", dice: Math.max(1, this.value(m, "percezione") + (m.stats.skills.allerta ?? 0)), need: m.acts + 1 });
    }
    if (!m.human && this.b.place?.cover && !m.cover) out.push({ type: "hide", level: this.b.place.cover });
    if (this.is("sorgente") && !this.b.spring && m.hp < m.max) out.push({ type: "spring" });
    return out;
  }

  private holdBack(m: Mon, play: Play, c: Choice) {
    if (!c.soft?.length || this.book.moves[play.move]!.category === "supporto") return;
    play.soft = [...new Set(c.soft)];
    this.say("info", `${this.who(m)} si trattiene.`, { side: m.side, mon: m.id });
  }

  private act(m: Mon, o: Option, c: Choice, own = false) {
    const team = this.team(m);
    m.hold = false;
    if (o.type !== "hold" && o.type !== "finish") this.letGo(m);
    if (o.type !== "hold") for (const x of Object.values(this.b.mons)) if (x.guard === m.id) delete x.guard;
    // An order shouted from the middle of the field takes an action of who gives it.
    const boss = this.exposed(m.team);
    if (boss && !m.human && !own && !["hold", "finish", "switch", "leave", "flee", "step"].includes(o.type)) boss.acts++;
    if (m.frenzy && !(o.type === "move" && o.move === m.frenzy.move) && o.type !== "hold") this.calm(m);
    if (o.type === "move") {
      const play = this.play(m, o.move, { at: this.aimed(m, this.book.moves[o.move]!, c.at), hits: Math.max(1, Math.min(c.hits ?? (this.book.moves[o.move]!.fx.repeat === 5 ? 1 : o.hits), o.hits)) });
      if (c.mode) play.mode = c.mode;
      this.holdBack(m, play, c);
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
    else if (o.type === "grab" || o.type === "help" || o.type === "guard" || o.type === "search" || o.type === "hide" || o.type === "spring") this.manoeuvre(m, o, c);
    else if (o.type === "flames") {
      m.acts++;
      const s = m.status.bruciatura!;
      const r = this.roll(m, o.dice, this.pain(m) + this.troubles(m), 0, this.why(m, o.dice, this.pain(m) + this.troubles(m), "destrezza", "atletica"));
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

  private manoeuvre(m: Mon, o: Extract<Option, { type: "grab" | "help" | "guard" | "search" | "hide" | "spring" }>, c: Choice) {
    m.acts++;
    this.toll(m);
    const at = { side: m.side, mon: m.id };
    if (o.type === "grab") {
      m.times["~grab"] = 1;
      const t = this.mon(c.target!);
      const mine = this.roll(m, o.dice, this.pain(m) + this.troubles(m), 0, this.why(m, o.dice, this.pain(m) + this.troubles(m), "forza", (m.stats.skills.rissa ?? 0) > (m.stats.skills.atletica ?? 0) ? "rissa" : "atletica", o.need));
      const theirs = mine.net >= o.need ? this.roll(t, Math.max(1, this.value(t, "forza"), this.value(t, "destrezza")), this.pain(t) + this.troubles(t)) : null;
      const ok = !!theirs && theirs.net < mine.net;
      if (ok) m.grips = t.id;
      this.say("roll", `${this.who(m)} prova ad afferrare ${this.who(t)}: ${plural(mine.net, "successo", "successi")} ${theirs ? `contro ${theirs.net}` : `su ${o.need}`}${ok ? ". Lo tiene fermo, finché non fa altro" : ": non ci riesce"}.`, { ...at, dice: mine.rolled });
    } else if (o.type === "help") {
      m.times["~help"] = 1;
      const t = this.mon(c.target!);
      const r = this.dice.dice(o.dice);
      const n = r.filter((x) => x === 6).length;
      t.helped = Math.min(6, (t.helped ?? 0) + n);
      this.say("roll", `${this.who(m)} aiuta ${this.who(t)}: ${n ? `${plural(n, "dado", "dadi")} in più alla sua prossima Precisione` : "nessun 6, non basta"}.`, { ...at, dice: r });
    } else if (o.type === "guard") {
      m.times["~guard"] = 1;
      const t = this.mon(c.target!);
      const r = this.roll(m, o.dice, this.pain(m) + this.troubles(m), 0, this.why(m, o.dice, this.pain(m) + this.troubles(m), m.human ? "percezione" : null, undefined, o.need));
      const ok = r.net >= o.need;
      if (ok) t.guard = m.id;
      this.say("roll", `${this.who(m)} si mette davanti a ${this.who(t)}. Volontà: ${plural(r.net, "successo", "successi")} su ${o.need}${ok ? ": fino al suo prossimo turno i colpi arrivano a lui" : ": non fa in tempo"}.`, { ...at, dice: r.rolled });
    } else if (o.type === "search") {
      const r = this.roll(m, o.dice, this.pain(m) + this.troubles(m), 0, this.why(m, o.dice, this.pain(m) + this.troubles(m), "percezione", "allerta", o.need));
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

  /** Holding someone takes both arms. */
  private letGo(m: Mon) {
    if (!m.grips) return;
    this.say("info", `${this.who(m)} lascia la presa.`, { side: m.side, mon: m.id });
    delete m.grips;
  }
  /** Under some moves every action is paid with the Will. */
  private toll(m: Mon) {
    if (!m.marks.toll) return;
    m.will = Math.max(0, m.will - 1);
    this.say("info", `${this.who(m)} spende 1 punto Volontà per riuscire a muoversi.`, { side: m.side, mon: m.id });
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
    if (move.fx.thaws || (["fuoco", "acciaio", "lotta", "roccia"] as string[]).includes(move.type)) {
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
    this.foul(m.team, `${team.name} ha usato ${item.name} in una lotta ufficiale, senza un accordo`);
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
    (this.b.spent ??= []).push({ item: o.item, side: m.side, bag: true });
    target.ate = this.b.round;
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
    if (this.b.kind !== "wild" || this.b.field?.magica || !team.trainer || !foes.length) return [];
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
    const broken = total <= o.wants - 3 && !team.active.some((id) => this.trait(this.mon(id), "fetch"));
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
    let move = this.book.moves[p.move]!;
    let fx = move.fx;
    if (!this.inField(m) || m.acts >= MAX_ACTIONS || (m.marks.toll && m.will < 1)) return;
    // Struck by hesitation, or put to sleep, before it could go on.
    if (p.hit > 1 && (m.status.tentennamento || m.status.sonno || m.status.congelamento)) return;
    m.acts++;
    m.hold = false;
    if (p.hit === 1 && isZeta(move.id)) this.spendZeta(m, move);
    if (p.hit === 1) {
      m.used.push(move.id);
      m.ever.push(move.id);
      m.last = move.id;
    }
    if (p.hit === 1 && this.trait(m, "one_move")) m.only ??= move.id;
    if (p.hit === 1) for (const x of this.passives(m)) if (x.choice && !isScuffle(move.id) && (x.choice.category ? move.category !== "supporto" && (x.choice.category === "fisica") === this.physical(m, move) : true)) m.choice ??= move.id;
    m.times[move.id] = (m.times[move.id] ?? 0) + 1;
    this.toll(m);
    if (p.hit === 1) this.broods(m, move);
    if (m.echo && p.hit === 1) m.echo.at++;
    p.mode ??= this.defaultMode(m, move, this.targets(p));
    m.mode = p.mode;
    if (p.mode === "rinuncia" && fx.missing) {
      m.count[`gave_${fx.missing}`] = 1;
      this.say("info", `${this.who(m)} rinuncia ai suoi punti ${label(fx.missing)}.`, { side: m.side, mon: m.id });
    }
    if (m.marks.powder && this.typeOf(m, move) === "fuoco") {
      delete m.marks.powder;
      const d = this.dice.dice(Math.max(1, Number.parseInt(move.power, 10) || 1));
      this.hurt(m, Math.max(1, d.filter((x) => x >= 4).length), `La polvere scoppia addosso a ${this.who(m)}`, d);
      if (m.hp <= 0) return;
    }
    // From here on it is the move it copies; the accuracy is its own, unless it has none.
    const copy = move;
    const real = fx.copy ? this.copied(m, move, p) : null;
    if (fx.copy && !real) {
      this.say("info", `${this.who(m)} usa ${move.name}, ma non c'è nessuna mossa da copiare.`, { side: m.side, mon: m.id });
      return;
    }
    if (fx.target === "foe" && this.is("distorto") && p.hit === 1) {
      const all = [...this.foes(m), ...this.friends(m)];
      if (all.length > 1 && !fx.area && fx.many !== "foes") p.at = [all[this.dice.pick(all.length)]!.id];
    }
    if (this.contact(move)) {
      delete m.guard;
      if (m.cover && !m.human) delete m.cover;
    }
    const why: Why = { pool: new Tally(), minus: new Tally() };
    const a = this.aim(m, real && !copy.accuracy.traits?.length ? real : copy, this.targets(p), p.hit, why)!;
    if (real) {
      this.say("info", `${copy.name} diventa ${real.name}.`, { side: m.side, mon: m.id });
      [move, fx] = [real, real.fx];
      const { from, keep: stays, plus } = copy.fx.copy!;
      // Asked for one, or whoever the copied move reaches: the same target as far as it makes sense.
      p = { ...p, move: real.id, at: from === "own" ? [this.foes(m)[this.dice.pick(this.foes(m).length)]?.id ?? m.id] : this.aimed(m, real, p.at), ...(m.status.sonno ? { dreamt: true } : {}) };
      if (from === "own" && fx.target !== "foe") p.at = this.aimed(m, real);
      p.mode = this.defaultMode(m, real, this.targets(p));
      m.mode = p.mode;
      m.last = real.id;
      if (plus) m.cheered = Math.max(m.cheered ?? 0, plus);
      if (stays) {
        keep(m);
        m.moves = m.moves.map((id) => (id === copy.id ? real.id : id));
      }
    }
    if (m.helped) {
      a.dice = Math.max(1, a.dice + m.helped);
      why.pool.mark("Aiuto di un compagno", a.dice);
      delete m.helped;
    }
    const need = m.acts;
    if (fx.shield) m.shields = { round: this.b.round, streak: this.streak(m) + 1 };
    const lock = m.lock;
    if (fx.target === "foe") m.lock = 0;
    const paid = m.fate;
    const r = this.roll(m, a.dice, a.minus, fx.target === "foe" ? lock : 0, { ...why, need });
    const ok = r.net >= need;
    if (paid) this.trusted(m, r.net - need);
    p.net = r.net;
    p.margin = r.net - need;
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
    const sky = this.weather(m);
    if (fx.tags.includes("suono") && p.hit === 1 && this.trait(m, "spray")) this.boost(m, ["speciale"], 1, m);
    const waits = fx.charge && p.level === 0 && !(sky && fx.charge_skip?.includes(sky));
    if (waits && this.trait(m, "hastens")) this.uses(m, "non ha bisogno di caricarsi");
    else if (fx.charge && waits) {
      m.charge = { move: move.id, net: p.net, crit: p.crit, ...(p.at ? { at: p.at } : {}), ...(sky && fx.charge_slow?.includes(sky) ? { wait: true } : {}) };
      if (fx.charge_boost) this.boost(m, [fx.charge_boost], 1, m);
      if (fx.charge.hidden) m.marks.hidden = SCENE;
      this.say("info", `${this.who(m)} raccoglie le forze${fx.charge.hidden ? " e sparisce dalla portata dell'avversario" : ""}: il colpo arriva al prossimo turno.`, { side: m.side, mon: m.id });
      return;
    }
    // Someone draws upon itself what is meant for one alone.
    const lure = fx.target === "foe" && !fx.area && fx.many !== "foes" && !fx.straight && !this.trait(m, "straight") ? this.foes(m).find((x) => x.marks.lure) : undefined;
    if (lure && this.targets(p).some((t) => t.side !== m.side && t.id !== lure.id)) {
      p.at = [lure.id];
      this.say("info", `${this.who(lure)} attira il colpo su di sé.`, { side: lure.side, mon: lure.id });
    }
    // Whoever stands in front of a friend takes the blow.
    if (fx.target === "foe" && !fx.straight && !this.trait(m, "straight")) p.at = [...new Set(this.targets(p).map((t) => {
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
    if (move.fx.fallen || move.fx.bench) return p.at.map((id) => this.mon(id)).filter((m) => !m.gone);
    const here = p.at.map((id) => this.mon(id)).filter((m) => this.inField(m));
    if (here.length || move.fx.target !== "foe") return here;
    const heirs = this.foes(by);
    const same = p.at.map((id) => this.mon(id).team);
    return [heirs.find((m) => same.includes(m.team)) ?? heirs[0]].filter((m) => m !== undefined);
  }
  /** Out of reach: most moves find nobody. */
  private missesHidden(p: Play, t: Mon) {
    return !!t.marks.hidden && !this.book.moves[p.move]!.fx.through && !this.book.moves[p.move]!.fx.finds.some((n) => n === this.book.moves[t.charge?.move ?? ""]?.name) && this.book.moves[p.move]!.fx.fixed === null;
  }

  private canReact(m: Mon | null): m is Mon {
    return !!m && m.hp > 0 && this.b.ambushed !== m.id && m.acts < MAX_ACTIONS && m.reacted !== this.b.turn && !m.marks.open && !(m.marks.toll && m.will < 1) && !m.status.sonno && !m.status.congelamento && !m.status.tentennamento && m.recharge === 0;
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
      if (!m.max_form && !this.social(move) && !move.fx.sure && !this.trait(by, "no_dodge") && !(move.category === "supporto" ? this.trait(by, "support_sure") : this.near(by, "sure_all")) && !move.fx.low_on?.some((x) => x.sure && x.weather.includes(this.weather(by)!)) && !m.bide && !m.marks.seen && !m.marks.reckless && !this.is("fiori") && !this.is("prova") && m.dodges < (agile ? MAX_ACTIONS : 1)) {
        options.push({ type: "dodge", dice: Math.max(1, m.stats.evasion - m.stats.attributes.destrezza! + this.value(m, "destrezza") + (m.marks.evasive ? 1 : 0)), need: p.net, minus });
      }
      const harms = move.category !== "supporto" && !move.fx.ignore_defence && move.fx.fixed === null && !this.social(move);
      if (harms && !m.marks.reckless && !m.max_form && !move.fx.no_clash && !m.bide && !m.echo && !m.clashed && !m.human && !isScuffle(p.move) && !this.is("prova")) for (const id of m.moves) {
        const mine = this.book.moves[id]!;
        const frenzied = m.frenzy?.move === id && m.frenzy.n < 3;
        if (mine.category === "supporto" || this.barred(m, mine) || mine.fx.bide || mine.fx.gift || mine.fx.shell || mine.fx.finishes || (m.marks["!gag"] && mine.fx.tags.includes("suono")) || (m.used.includes(id) && !frenzied) || m.disabled === id || (move.fx.area && !mine.fx.area)) continue;
        const special = mine.category.startsWith("speciale");
        const x = this.value(m, special ? "speciale" : "forza");
        options.push({ type: "clash", move: id, dice: Math.max(1, x + m.stats.clash - Math.max(m.stats.attributes.forza!, m.stats.attributes.speciale!)), need: p.net, minus, eff: this.against(m, by, mine, { seen: true }) });
      }
    }
    for (const id of m.moves) {
      const mine = this.book.moves[id]!;
      const n = this.reactionLevel(m, mine);
      if (!n || n <= p.level) continue;
      if (mine.fx.target === "foe" && (this.trait(by, "regal") || this.near(by, "regal_all"))) continue;
      if (mine.fx.shield && !target) continue;
      if (this.usable(m, { ...mine, fx: { ...mine.fx, only_reaction: false } }) !== null || (mine.fx.only_reaction && move.category === "supporto")) continue;
      options.push({ ...this.option(m, mine, n), why: undefined });
    }
    if (!options.length && !(target && this.trait(m, "any_type"))) return;
    if (this.trait(m, "any_type")) options.push({ type: "form", modes: this.shapes(m).filter((x) => x.id.startsWith("tipo:")) });
    const heeds = this.listens(m);
    const more = heeds ? this.powers(m, options.some((o) => o.type === "clash") ? "clash" : "react") : [];
    const form = options.find((o) => o.type === "form");
    if (more.length && form?.type === "form") form.modes.push(...more);
    else if (more.length) options.push({ type: "form", modes: more });
    this.b.ask = {
      side: m.side, team: m.team, kind: "react", mon: m.id, options: [{ type: "take" }, ...options, ...this.wills(m)], ...(heeds ? {} : { unruly: true }),
      play: { by: p.by, move: p.move, net: p.net, crit: p.crit, level: p.level },
    };
  }
  private reactionLevel(m: Mon, move: BookMove): number {
    return Math.max(...this.passives(m).map((p) => (p.choice?.reaction && (m.choice ?? move.id) === move.id ? p.choice.reaction : 0)), move.fx.reaction ?? 0, move.fx.reaction_on && this.b.terrain?.kind === move.fx.reaction_on ? 1 : 0, move.type === "volante" && this.trait(m, "wing_first") ? 1 : 0, move.category === "supporto" && move.fx.effects.some((e) => e.op === "heal" || e.op === "cure") && this.trait(m, "cure_first") ? 1 : 0, move.category === "supporto" && this.has(m, "quick") ? 1 : 0);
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
    this.letGo(m);
    if (o.type === "move") {
      const level = this.reactionLevel(m, this.book.moves[o.move]!);
      const play = this.play(m, o.move, { level, to: p.by, hits: 1, ...(p.level > 0 ? { over: true } : {}), ...(c.mode ? { mode: c.mode } : {}), at: this.aimed(m, this.book.moves[o.move]!, c.at ?? [p.by]) });
      this.holdBack(m, play, c);
      this.push({ t: "roll", play });
      return;
    }
    if (o.type !== "dodge" && o.type !== "clash") return;
    m.acts++;
    this.toll(m);
    const paid = m.fate;
    const using = o.type === "clash" ? this.book.moves[o.move]! : null;
    const r = this.roll(m, o.dice, o.minus, 0, this.why(m, o.dice, o.minus, using ? (this.physical(m, using) ? "forza" : "speciale") : "destrezza", using ? "contrasto" : "evasione", p.net));
    const ok = r.net >= p.net && r.net > 0;
    if (paid) this.trusted(m, r.net - p.net);
    if (o.type === "dodge") {
      m.dodges++;
      if (m.frenzy) this.calm(m);
      this.say("roll", `${this.who(m)} prova a schivare: ${plural(r.net, "successo", "successi")} su ${p.net}${o.minus ? `, ${plural(o.minus, "tolto", "tolti")}` : ""}. ${ok ? "Schivata!" : "Non basta."}`, { dice: r.rolled, side: m.side, mon: m.id });
      if (ok) this.avoids(p, m);
      else this.fumble(m);
      // It saw the worst coming: this one costs nothing.
      const seen = this.book.moves[p.move]!;
      if (this.trait(m, "foresees") && (seen.fx.lethal || (this.against(by, m, seen) ?? 0) > 0)) m.acts--;
      return;
    }
    const mine = this.book.moves[o.move]!;
    m.clashed = true;
    if (this.trait(m, "one_move")) m.only ??= mine.id;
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
    let a = one(m, by, mine);
    const z = one(by, m, theirs);
    if (m.marks.in_full && a > 0) {
      delete m.marks.in_full;
      const d = this.damageDice(m, by, mine, false);
      const rolled = d && d.fixed === null ? this.dice.dice(d.dice) : [];
      const eff = this.against(m, by, mine) ?? 0;
      const n = d ? (d.fixed ?? rolled.filter((x) => x >= 4).length) : 0;
      a = Math.max(a, n > 0 ? n + eff : 0);
      this.say("roll", `${this.who(m)} mette nello scontro tutta la forza di ${mine.name}.`, { dice: rolled, side: m.side, mon: m.id });
    }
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
    if ((!this.inField(m) && !p.due) || p.stopped) return;
    if (!p.due && !p.back && (m.status.tentennamento || (m.status.sonno && !fx.asleep && !p.dreamt) || m.status.congelamento)) {
      // A reaction struck first: this action goes to waste, and with it the hesitation.
      delete m.status.tentennamento;
      this.say("info", `${this.who(m)} viene interrotto: ${move.name} non parte.`, { side: m.side, mon: m.id });
      return;
    }
    if (fx.frenzy && p.level === 0 && !p.borrowed) m.frenzy = { move: move.id, n: (m.frenzy?.move === move.id ? m.frenzy.n : 0) + 1 };
    if (fx.delayed && !p.due) {
      (this.b.later ??= []).push(p);
      this.say("info", `${this.who(m)} usa ${move.name}: arriverà all'inizio del prossimo round.`, { side: m.side, mon: m.id });
      return;
    }
    if (fx.recharge && !p.borrowed) m.recharge++;
    m.mode = p.mode;
    if (fx.shell) {
      m.shell = move.id;
      this.say("info", `${this.who(m)} aspetta chi oserà toccarlo.`, { side: m.side, mon: m.id });
      return;
    }
    if (fx.bide) {
      m.bide = { left: 2, dmg: 0 };
      this.say("info", `${this.who(m)} incassa e aspetta: restituirà i prossimi due colpi.`, { side: m.side, mon: m.id });
      return;
    }
    if (fx.tags.includes("curl") && move.category === "supporto") m.marks.curled = SCENE;

    this.answering = p;
    const all = this.targets(p);
    // Of a move for friends: those it is for. Otherwise it stays with who uses it.
    const mine = fx.target === "foe" ? [] : all;
    const helped = (mine.length ? mine : [m]).map((x) => (fx.shield && x.robbed ? this.mon(x.robbed) : x));
    if (fx.shield) for (const x of helped) {
      x.shield = { move: move.id, reduce: fx.shield.reduce, plain: fx.shield.plain, endure: fx.shield.endure };
      this.say("info", `${this.who(x)} ${x === m ? "si protegge" : "è protetto"} fino alla fine del round${fx.shield.reduce ? `: ogni colpo fa ${plural(fx.shield.reduce, "danno", "danni")} in meno` : ""}.`, { side: x.side, mon: x.id });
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
      if (this.unfit(move, t)) {
        this.say("info", `${move.name} non funziona su ${this.who(t)}.`, { side: t.side, mon: t.id });
        return false;
      }
      // A friend gets the good side of it.
      if (fx.heals_ally && t.side === m.side) {
        if (m.will < 1) this.say("info", `${this.who(m)} non ha più Volontà: l'effetto non si attiva.`, { side: m.side, mon: m.id });
        else {
          m.will--;
          this.heal(t, fx.heals_ally, HEAL_CAP);
        }
        return false;
      }
      if (move.category === "supporto" && !fx.shield && t.id !== m.id && this.trait(t, "no_support")) {
        this.say("info", `${this.abilityName(t)}: ${move.name} non ha effetto su ${this.who(t)}.`, { side: t.side, mon: t.id });
        return false;
      }
      if (move.category === "supporto" && (t.marks.mirror || this.trait(t, "reflects")) && t.side !== m.side && !p.back) {
        this.say("info", `${this.who(t)} rimanda indietro ${move.name}.`, { side: t.side, mon: t.id });
        this.resolve({ ...p, by: t.id, side: t.side, at: [m.id], out: [], back: true });
        return false;
      }
      if (!this.missesHidden(p, t)) return true;
      this.say("info", `${this.who(t)} è fuori portata: ${move.name} va a vuoto.`, { side: t.side, mon: t.id });
      return false;
    });
    if (aimed.length && !open.length) return;
    // The dice of the damage are rolled once: the best defended first, and for the others some more are added.
    for (const t of [...open]) {
      if (t.cover?.level !== 4 || fx.ignore_shield || fx.tags.includes("suono")) continue;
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
    // What stands before them takes the blow, and keeps everything else away. Sounds go around it.
    const behind = new Set(open.filter((t) => t.decoy && t.side !== m.side && !fx.through && !fx.tags.includes("suono") && !this.pierces(m, move)).map((t) => t.id));
    if (fx.power_dice) {
      const d = this.dice.dice(1);
      p.power = d[0]!;
      this.say("roll", `Potenza di ${move.name}: ${p.power}.`, { side: m.side, mon: m.id, dice: d });
    }
    const dealt = new Map<string, number>();
    for (const t of open.length > 1 ? [...open].sort((x, y) => dice(x) - dice(y)) : open) {
      if (this.b.over) return;
      let landed = true;
      t.count[`by_${move.id}`] = 1;
      if (move.category === "supporto" && behind.has(t.id)) {
        this.say("info", `${this.who(t)} è dietro al suo sostituto: ${move.name} non lo raggiunge.`, { side: t.side, mon: t.id });
        continue;
      }
      if (fx.cures_instead && t.status[fx.cures_instead]) {
        delete t.status[fx.cures_instead];
        this.say("heal", `${move.name} guarisce ${this.who(t)}.`, { side: t.side, mon: t.id });
        continue;
      }
      if (fx.gift) {
        if (this.dice.pick(2)) this.heal(t, 2, 99);
        else this.hurt(t, 2, `${move.name} scoppia addosso a ${this.who(t)}`, undefined, m, move);
        continue;
      }
      if (move.category !== "supporto") {
        const d = this.damage(m, t, move, p, pool);
        if (d === null) landed = false;
        else dealt.set(t.id, d);
      } else if (this.passives(t).some((x) => x.immune_tags && fx.tags.some((g) => x.immune_tags!.includes(g)))) landed = false;
      else if (fx.tags.includes("polvere") && t.types.includes("erba")) landed = false;
      if (landed) struck.push(t);
      else this.say("info", `Non ha nessun effetto su ${this.who(t)}.`, { side: t.side, mon: t.id });
    }
    if (move.category !== "supporto") {
      delete m.marks.electrified;
      delete m.marks.poised;
      delete m.cheered;
      delete m.marks.spurred;
      if (m.tera?.first && dealt.size && (!m.tera.was.includes(m.tera.type) || this.typeOf(m, move) === m.tera.type)) m.tera.first = false;
      for (const f of fx.bonus.some((x) => x.when === "avenge") ? this.fallen(m) : []) f.avenged = true;
    }
    if (open.length && !struck.length) return;
    if (fx.startles && p.over) for (const t of struck) if (!behind.has(t.id)) this.afflict(t, "tentennamento", 0, m);
    // Added effects: a shield keeps out those aimed at who is behind it.
    const shielded = new Set(struck.filter((t) => !!t.shield?.plain && !fx.ignore_shield && !this.pierces(m, move)).map((t) => t.id));
    for (const id of behind) shielded.add(id);
    const total = [...dealt.values()].reduce((n, x) => n + x, 0);
    if (total > 0 && m.hp > 0 && !m.prey && this.exists("form") && this.passives(m).some((x) => x.gulp?.includes(move.name.toLowerCase()))) {
      const low = m.hp <= Math.floor(m.max / 2);
      m.prey = low ? "paralisi" : "difesa";
      this.say("status", `${this.abilityName(m)}: ${this.who(m)} riemerge con una preda ${low ? "enorme " : ""}in bocca.`, { side: m.side, mon: m.id });
      const other = this.siblings(m)[0];
      if (low && other) this.become(m, other.id, { quiet: true });
    }
    let paid = true;
    const all_hits = p.hits >= Math.max(3, fx.repeat) && p.hit === p.hits && p.landed >= p.hits;
    // Falling comes last: what it leaves to the others comes before.
    for (const e of [...fx.effects].sort((x, y) => Number(x.op === "faint") - Number(y.op === "faint"))) {
      if (this.b.over) return;
      if (e.mode && e.mode !== p.mode) continue;
      if (p.mode === "forza" && this.sheer(m, move)) break;
      if ((e.if === "all_hits" && !all_hits) || (e.if === "ko" && !struck.some((t) => t.hp <= 0))) continue;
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
      if (mine.length && "who" in e && e.who === "self" && e.op === "special") {
        for (const x of mine) this.special(e.what, m, x, move);
        continue;
      }
      if (mine.length && !("front" in e && e.front) && (HELPS.has(e.op) || (e.op === "mark" && e.who === "self"))) {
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
      for (const t of struck.length ? struck : fx.target === "foe" ? [null] : this.foes(m).slice(0, 1)) {
        if (this.b.over) return;
        if (t && p.soft?.includes("clean")) continue;
        if (t && (!away || behind.has(t.id)) && shielded.has(t.id)) continue;
        if (t && e.if && ((e.if === "poisoned" && !t.status.veleno && !t.status.intossicazione) || (e.if === "raised" && !Object.values(t.up).some((n) => n > 0)) || (e.if === "hit_by" && m.hurt_by !== t.id))) continue;
        this.apply(e, m, t, move, t ? (dealt.get(t.id) ?? 0) : 0);
      }
    }
    if (struck.length) this.strongly(m, move);
    if (fx.manual.length && p.hit === p.hits) this.say("info", `Da decidere a voce, per ora: «${fx.manual.join(". ")}».`);
    if (fx.effects.length && move.category !== "supporto") for (const t of struck) if (shielded.has(t.id) && !behind.has(t.id)) this.say("info", `La protezione di ${this.who(t)} ferma gli altri effetti.`, { side: t.side, mon: t.id });
  }

  /** null = it does nothing to that target. */
  private damage(m: Mon, t: Mon, move: BookMove, p: Play, pool: number[] = []): number | null {
    const fx = move.fx;
    const eff = this.against(m, t, move);
    if (eff === null) {
      const type = this.typeOf(m, move);
      if (this.passives(t).some((x) => x.immune?.includes(type))) {
        this.say("info", `${this.book.abilities[t.ability ?? ""]?.fx?.immune?.includes(type) ? this.abilityName(t) : (this.book.items[t.held ?? ""]?.name ?? "La sua natura")} rende ${this.who(t)} immune.`, { side: t.side, mon: t.id });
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
    const crit = (p.crit || (this.trait(m, "merciless") && !!(t.status.veleno || t.status.intossicazione))) && !held && !this.has(t, "no_crit");
    const type = this.typeOf(m, move);
    if (this.trait(t, "super_only") && eff <= 0) {
      this.say("info", `${this.abilityName(t)}: ${move.name} non fa nulla a ${this.who(t)}.`, { side: t.side, mon: t.id });
      return null;
    }
    if (m.side === t.side && m.id !== t.id && this.trait(t, "friendly")) {
      this.say("info", `${this.abilityName(t)}: ${this.who(t)} evita il colpo del compagno.`, { side: t.side, mon: t.id });
      return null;
    }
    const spotted = !!m.spots?.includes(t.id);
    if (this.trait(m, "protean") && !isScuffle(move.id) && (m.types.length !== 1 || m.types[0] !== type)) {
      keep(m);
      m.types = [type];
      this.say("status", `${this.abilityName(m)}: ${this.who(m)} ora è di tipo ${label(type)}.`, { side: m.side, mon: m.id });
    }
    if (fx.steals_ups && Object.keys(t.up).length) {
      for (const [k, n] of Object.entries(t.up) as [Stat, number][]) m.up[k] = Math.max(m.up[k] ?? 0, n);
      t.up = {};
      this.say("status", `${this.who(m)} ruba gli aumenti di ${this.who(t)}.`, { side: m.side, mon: m.id });
    }
    const from_dice = new Tally();
    const out = new Tally();
    const d = this.damageDice(m, t, move, crit && !p.soft?.includes("plain"), { why: from_dice, hit: p.hit, power: p.power, bare: !!m.marks.poised && (p.margin ?? 0) >= 5, last: p.hits >= Math.max(3, fx.repeat) && p.hit === p.hits && p.landed >= p.hits });
    if (!d) return null;
    let n: number;
    let rolled: number[] = [];
    let hits = 0;
    if (d.fixed !== null) {
      n = d.fixed;
      out.mark("Danno fisso della mossa", n);
    } else {
      if (pool.length < d.dice) pool.push(...this.dice.dice(d.dice - pool.length));
      rolled = pool.slice(0, d.dice);
      const pinch = this.passives(m).some((x) => x.pinch === type);
      hits = Math.max(0, rolled.filter((x) => x >= 4).length - (pinch ? 0 : this.pain(m)));
      if (this.trait(m, "twice")) {
        const again = this.dice.dice(d.dice);
        const more = Math.max(0, again.filter((x) => x >= 4).length - (pinch ? 0 : this.pain(m)));
        if (more > hits) [hits, rolled] = [more, again];
      }
      out.mark("Dadi riusciti", rolled.filter((x) => x >= 4).length);
      out.mark("Dolore", hits);
      n = Math.max(1, hits);
      out.mark("Un colpo a segno fa almeno 1", n);
      // Always at least 1, but what is added for the type needs a success; a resistance can take it to nothing.
      if (eff > 0 && hits > 0) n += eff + this.sum(m, "strong_plus");
      if (eff < 0) n += eff;
      out.mark(eff > 1 ? "Estremamente efficace" : eff > 0 ? "Super efficace" : eff < -1 ? "Quasi per niente efficace" : "Non molto efficace", n);
      if (held) n = Math.floor(n / 2);
      out.mark("Infatuato: si trattiene", n);
      if ((this.weather(t) === "sole" && type === "acqua" && !fx.sun_proof) || (this.weather(t) === "pioggia" && type === "fuoco")) n--;
      out.mark("Meteo", n);
      for (const x of this.passives(t)) for (const l of x.less ?? []) {
        if ((!l.types || l.types.includes(type)) && (!l.tags || l.tags.some((g) => fx.tags.includes(g))) && (!l.category || move.category.startsWith(l.category)) && (!l.strong || eff > 0) && (!l.contact || this.contact(move, m)) && (!l.full || t.hp === t.max)) n -= l.by;
      }
      out.mark("Abilità o strumento del bersaglio", n);
      // Out of reach, but found all the same.
      if (t.marks.hidden) n += 2;
      if (t.marks.open) n += 2;
      if (fx.tags.includes("minimo") && t.marks.minimised) n += 2;
      out.mark("Bersaglio scoperto", n);
    }
    if (spotted) {
      m.spots = m.spots?.filter((id) => id !== t.id);
      n++;
      out.mark("Lo aspettava al varco", n);
    }
    const side = this.b.sides[t.side];
    const kind = this.physical(m, move) ? "fisica" : "speciale";
    delete t.marks.open;
    const over = fx.ignore_shield || this.pierces(m, move);
    if (!over && !fx.tags.includes("suono") && side.screens[kind]) n--;
    out.mark("Barriera del bersaglio", n);
    if (fx.bonus.some((x) => x.when === "screen")) {
      delete side.screens.fisica;
      delete side.screens.speciale;
    }
    const shield = !over ? t.shield : null;
    const stopped = shield?.reduce ? Math.min(Math.max(0, n), shield.reduce) : 0;
    n -= stopped;
    out.mark("Scudo attivo", n);
    if (p.soft?.includes("half")) n = Math.floor(n / 2);
    out.mark("Colpo trattenuto", n);
    n = Math.max(0, n);
    out.mark("Non si va sotto 0", n);
    if (n > 0 && this.trait(t, "phantom") && !t.once.includes("phantom")) {
      t.once.push("phantom");
      n = 0;
      this.say("info", `${this.abilityName(t)} assorbe il colpo al posto di ${this.who(t)}.`, { side: t.side, mon: t.id });
    }
    if (fx.spares) n = Math.min(n, Math.max(0, t.hp - 1));
    if (fx.dice === "difference") n = Math.min(n, Math.max(0, t.hp - m.hp));
    out.mark("Limite di questo colpo", n);
    this.calcs.set(rolled, { pool: from_dice.parts, out: out.parts });
    t.took = { dice: d.dice, category: kind };
    if (m.boosted?.type === type) m.boosted = null;
    const how = eff > 1 ? " Estremamente efficace!" : eff > 0 ? " Super efficace!" : eff < -1 ? " Quasi per niente efficace." : eff < 0 ? " Non molto efficace." : "";
    const kept = stopped ? ` La protezione ferma ${plural(stopped, "danno", "danni")}.` : "";
    if (t.cover && --t.cover.hp <= 0) {
      delete t.cover;
      this.say("info", `Il riparo di ${this.who(t)} va in pezzi.`, { side: t.side, mon: t.id });
    }
    this.hurt(t, n, `${crit ? "Brutto colpo! " : ""}${move.name} colpisce ${this.who(t)}`, rolled, m, move, how + kept);

    if (shield && this.contact(move) && m.hp > 0) {
      const c = this.book.moves[shield.move]!.fx.shield!;
      for (const e of c.contact) this.apply(e, t, m, this.book.moves[shield.move]!, 0);
      if (c.contact_dice) {
        const r = this.dice.dice(c.contact_dice);
        this.hurt(m, Math.max(1, r.filter((x) => x >= 4).length), `La protezione ferisce ${this.who(m)}`, r);
      }
    }
    if (fx.ignore_shield && t.shield) t.shield = null;
    if (eff > 0 && n > 0 && t.hp > 0 && this.trait(t, "insured")) this.boost(t, ["forza", "speciale"], 1, t);
    if (crit && n > 0 && t.hp > 0 && this.trait(t, "angry")) this.boost(t, ["forza"], 3, t);
    if ((fx.recoil || this.trait(m, "recoils")) && !this.has(m, "no_recoil") && !this.trait(m, "unhurt") && hits > 0 && m.hp > 0) {
      const r = this.dice.dice(hits);
      this.hurt(m, r.filter((x) => x >= 4).length, `Il contraccolpo ferisce ${this.who(m)}`, r);
    }
    return n;
  }

  /** Something hits it: HP down, what saves it, what it wakes up. */
  private hurt(t: Mon, n: number, text: string, dice?: number[], by?: Mon, move?: BookMove, tail = ""): void {
    if (t.hp <= 0 || this.b.over) return;
    if (!move && !by && UNHURT.test(text) && (this.trait(t, "unhurt") || (this.trait(t, "super_only") && /^(La sabbia|La grandine|Le punte|Le rocce)/.test(text)))) return;
    // The big one takes everything meant for the small one in its mouth.
    const mate = n > 0 ? this.mateOf(t) : null;
    if (mate) return this.hurt(mate, n, `${this.who(mate)} ripara ${this.who(t)} con il suo corpo. ${text}`, dice, by, move, tail);
    if (n > 0 && t.ice && !(t.decoy && by)) {
      const off = Math.min(t.ice, n);
      t.ice -= off;
      n -= off;
      this.say("hit", `${text}: il ghiaccio di ${this.who(t)} ferma ${plural(off, "danno", "danni")}${t.ice ? "" : " e si rompe"}.${tail}`, { side: t.side, mon: t.id, dice, n: 0 });
      if (!t.ice) {
        delete t.ice;
        const other = this.siblings(t)[0];
        if (other) this.become(t, other.id, { quiet: true });
      }
      if (n <= 0) {
        if (by && move) this.touched(t, by, move, 0);
        return;
      }
      [dice, tail] = [undefined, ""];
    }
    if (n <= 0) {
      this.say("hit", `${text}: nessun danno.${tail}`, { side: t.side, mon: t.id, dice });
      if (by && move) this.touched(t, by, move, 0);
      return;
    }
    if (by && move && t.decoy && by.side !== t.side && !move.fx.through && !move.fx.tags.includes("suono") && !this.pierces(by, move)) {
      t.decoy.hp -= n;
      const gone = t.decoy.hp <= 0;
      if (gone) delete t.decoy;
      this.say("hit", `Il sostituto di ${this.who(t)} prende il colpo${gone ? " e si dissolve" : ""}.${tail}`, { side: t.side, mon: t.id, dice, n: 0 });
      return;
    }
    if (t.max_form) t.max_form.extra = Math.max(0, t.max_form.extra - n);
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
    if (left <= 0 && t.marks["!bond5"] && !t.stands) {
      t.stands = true;
      saved = ` ${this.who(t)} dovrebbe cadere, ma resta in piedi fino alla fine del round.`;
    }
    if (t.stands) left = 1;
    t.hp = Math.max(0, left);
    this.say("hit", `${text}: ${plural(n, "danno", "danni")}.${tail}${saved}`, { side: t.side, mon: t.id, dice, n, ...(move ? { type: move.type } : {}) });
    if (by) {
      t.hurt = true;
      t.hurt_by = by.id;
      t.struck = (t.struck ?? 0) + 1;
      if (!by.hits.includes(t.id)) by.hits.push(t.id);
    }
    const had = Math.min(n, left + n);
    if (t.held && this.trait(t, "balloon")) this.uses(t, "scoppia");
    if (t.guise && by) {
      const was = this.who(t);
      delete t.guise;
      this.say("status", `L'illusione svanisce: ${t.side === 1 ? `non era ${was}, era ${this.who(t)}` : `ora tutti vedono ${t.name}`}.`, { side: t.side, mon: t.id });
    }
    if (t.hp > 0 && t.hp <= Math.floor(t.max / 2) && t.hp + n > Math.floor(t.max / 2)) this.halved(t);
    if (t.hp <= 0) this.faint(t, by, move, had);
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
      const c = t.charge ? this.book.moves[t.charge.move]!.fx : null;
      if (n > 0 && c?.charge_flinch) this.afflict(t, "tentennamento", 0, by);
      if (c?.charge_burn && this.contact(move)) this.afflict(by, "bruciatura", 2, t);
      if (n > 0 && t.marks.adapt && !isScuffle(move.id)) {
        delete t.marks.adapt;
        const type = this.typeOf(by, move);
        const safe = TYPES.filter((x) => (effectiveness(type, [x]) ?? -1) < 0);
        keep(t);
        if (safe.length) t.types = [...new Set([safe[this.dice.pick(safe.length)]!, ...t.types.slice(1)])];
        this.say("status", `${this.who(t)} si adatta: ora è di tipo ${t.types.map(label).join("/")}.`, { side: t.side, mon: t.id });
      }
      if (t.shell && this.physical(by, move) && by.hp > 0 && by.side !== t.side) {
        const trap = this.book.moves[t.shell]!;
        delete t.shell;
        this.damage(t, by, { ...trap, fx: { ...trap.fx, shell: false } }, this.play(t, trap.id));
      }
      if (t.bide && by.side !== t.side) {
        t.bide.left--;
        t.bide.dmg += n;
        if (t.bide.left <= 0) {
          const { dmg } = t.bide;
          delete t.bide;
          const r = dmg ? this.dice.dice(2 * dmg) : [];
          if (dmg && by.hp > 0) this.hurt(by, Math.max(1, r.filter((x) => x >= 4).length), `${this.who(t)} restituisce tutto a ${this.who(by)}`, r);
        }
      }
      this.whenHit(t, this.typeOf(by, move), move);
      if (n > 0 && t.marks.rage && (t.count.rage ?? 0) < 3) {
        t.count.rage = (t.count.rage ?? 0) + 1;
        t.up.forza = Math.max(t.up.forza ?? 0, 0) + 1;
        this.say("info", `L'ira di ${this.who(t)} cresce: Forza +1.`, { side: t.side, mon: t.id });
      }
    }
    if (t.prey && n > 0 && by.side !== t.side && by.hp > 0) {
      const what = t.prey;
      delete t.prey;
      const r = this.dice.dice(2);
      this.hurt(by, Math.max(1, r.filter((x) => x >= 4).length), `${this.who(t)} sputa la preda addosso a ${this.who(by)}`, r);
      if (by.hp > 0 && what === "difesa") this.boost(by, ["difesa"], -1, t);
      else if (by.hp > 0) this.afflict(by, "paralisi", 0, t);
      const base = t.hp > 0 && what === "paralisi" ? this.siblings(t)[0] : null;
      if (base) this.become(t, base.id, { quiet: true });
    }
    if (by.hp <= 0 || this.b.over) return;
    this.setsOff(t, by, move, n);
    if (!this.contact(move, by) || by.hp <= 0) return;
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

  /** What hitting it, or being hit by it, starts besides the damage. */
  private setsOff(t: Mon, by: Mon, move: BookMove, n: number) {
    if (n > 0 && t.hp > 0 && by.side !== t.side) {
      const kind = this.physical(by, move) ? "fisica" : "speciale";
      if (!t.shield?.plain && !this.has(t, "no_chance") && this.passives(by).some((p) => p.flinch === kind)) {
        const r = this.lucky(1 + this.sum(by, "chance"));
        if (r.hit) this.afflict(t, "tentennamento", 0, by, r.rolled);
      }
      // One leaves the field, once a round: who struck, or who was struck.
      const out = this.trait(t, "expels") ? by : this.trait(t, "ejects") ? t : null;
      if (out && t.count.button !== this.b.round && !out.origin && !out.human && this.inField(out) && this.bench(out.team).length) {
        t.count.button = this.b.round;
        this.say("info", `${this.book.items[t.held ?? ""]?.name}: ${this.who(out)} deve lasciare il campo.`, { side: out.side, mon: out.id });
        this.push({ t: "send", team: out.team, how: "move", from: out.id });
      }
    }
    const close = this.contact(move, by);
    const said = (m: Mon, text: string) => this.say("info", `${this.abilityName(m)}: ${text}.`, { side: m.side, mon: m.id });
    if (n > 0 && t.hp > 0) {
      if (this.trait(t, "dynamo") && (this.has(t, "immune_tags") ? move.fx.tags.includes("vento") : true) && !t.boosted) {
        t.boosted = { type: "elettro", dice: 2 };
        said(t, `${this.who(t)} si carica di elettricità`);
      }
      if (this.trait(t, "chameleon") && !isScuffle(move.id)) {
        const type = this.typeOf(by, move);
        if (t.types.length !== 1 || t.types[0] !== type) {
          keep(t);
          t.types = [type];
          said(t, `${this.who(t)} ora è di tipo ${label(type)}`);
        }
      }
      if (this.trait(t, "cursed") && !isScuffle(move.id) && by.disabled !== move.id && (t.count.cursed ?? 0) < 3 && this.lucky(3).hit) {
        t.count.cursed = (t.count.cursed ?? 0) + 1;
        by.disabled = move.id;
        said(t, `${move.name} di ${this.who(by)} è inibita`);
      }
    }
    // What hurts whoever carries it sticks to the one who touches it.
    if (close && t.held && !by.held && (this.book.items[t.held]?.fx?.each_round?.hp ?? 0) < 0) {
      [by.held, t.held] = [t.held, null];
      this.say("info", `${this.book.items[by.held]?.name} si attacca a ${this.who(by)}.`, { side: by.side, mon: by.id });
    }
    if (n > 0 && !by.held && t.held && by.side !== t.side && (this.trait(by, "robs") || (close && this.trait(by, "robs_close")))) this.item("steal", by, t);
    for (const [owner, foe] of [[t, by], [by, t]] as [Mon, Mon][]) for (const p of this.passives(owner)) {
      const x = p.on_hit;
      if (!x || (!x.any && !close) || owner.side === foe.side) continue;
      // Most answer a blow received; a few work both ways, or only when it is the one that touches.
      if (x.ability ? owner === t && !x.both : owner === by) continue;
      if (x.ability) {
        const fixed = (m: Mon) => /esclusiv/i.test(this.book.abilities[m.ability ?? ""]?.effect ?? "");
        if (foe.ability === owner.ability || fixed(foe) || foe.hp <= 0) continue;
        keep(owner);
        keep(foe);
        const mine = owner.ability;
        if (x.ability === "swap") owner.ability = foe.ability;
        foe.ability = mine;
        this.say("status", `${this.who(foe)} ora ha l'abilità ${this.abilityName(foe)}.`, { side: foe.side, mon: foe.id });
        break;
      }
      if (x.weather && this.b.weather?.kind !== x.weather && this.setWeather(x.weather, 4)) {
        said(owner, WEATHER_NAME[x.weather]);
      }
      if (x.terrain && this.b.terrain?.kind !== x.terrain && this.setTerrain(x.terrain, 4)) {
        said(owner, TERRAIN_NAME[x.terrain]);
      }
      if (x.hazard && !this.b.sides[foe.side].hazards[x.hazard]) {
        this.b.sides[foe.side].hazards[x.hazard] = true;
        said(owner, "delle trappole si spargono a terra");
      }
      if (x.burn) this.afflict(foe, "bruciatura", 1, owner);
      if (x.slows) for (const m of this.everyone()) if (m.id !== owner.id) this.boost(m, ["destrezza"], -1, owner);
      if (x.perish && !foe.perish) {
        foe.perish = 4;
        said(owner, `${this.who(foe)} cadrà tra 3 round, se resta in campo`);
      }
    }
  }

  private faint(t: Mon, by?: Mon, move?: BookMove, had = 0) {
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
    (b.falls ??= []).push({ mon: t.id, side: t.side, round: b.round });
    if (t.mega) t.mega.fell = true;
    const bound = !!t.marks.destiny && !!by && !!move && by.hp > 0 && !by.max_form;
    for (const x of Object.values(b.mons)) if (x.grips === t.id) delete x.grips;
    const ends = this.passives(t).find((x) => x.ends)?.ends ?? (this.trait(t, "backdraft") ? had : 0);
    const wide = this.trait(t, "backdraft");
    this.offField(t);
    rest(t);
    if (by && move && ends && (wide || this.contact(move, by)) && by.hp > 0) this.hurt(by, ends, `${this.who(t)} esplode e ferisce ${this.who(by)}`);
    if (bound && by.hp > 0) {
      by.hp = 0;
      this.say("hit", `${this.who(t)} trascina con sé ${this.who(by)}.`, { side: by.side, mon: by.id });
      this.faint(by);
      if (b.over) return;
    }
    if (by && by.hp > 0) for (const x of this.passives(by)) if (x.knock_out && (by.count.knock_out ?? 0) < 3) {
      by.count.knock_out = (by.count.knock_out ?? 0) + 1;
      const up = x.knock_out.map((k) => (k === "top" ? this.highest(by) : k));
      for (const k of up) by.own[k] = (by.own[k] ?? 0) + 1;
      this.say("info", `${this.abilityName(by)}: ${and(up.map(statName))} +1 per ${this.who(by)}.`, { side: by.side, mon: by.id });
    }
    const left = ([0, 1] as Side[]).map((s) => this.stands(s));
    if ((left[0] && left[1]) || b.over) return;
    // Both down with the same blow: a draw.
    if (!left[0] && !left[1]) return this.finish(null, "sono caduti insieme");
    const lost = b.teams.filter((x) => x.side === (left[0] ? 1 : 0));
    this.finish(left[0] ? 0 : 1, lost[0]!.trainer ? `${and(lost.map((x) => x.name))} non ${lost.length > 1 ? "hanno" : "ha"} più Pokémon in grado di lottare` : Object.values(this.b.mons).filter((x) => x.side === t.side).length > 1 ? "tutto il branco è a terra" : `${t.name} è a terra`);
  }

  // ---------- other shapes, and what follows something else ----------

  /** The other shapes of the same one, the nearest name first. */
  private siblings(m: Mon): FormEntry[] {
    const mine = this.book.forms?.[m.form ?? ""];
    if (!mine || !m.grown) return [];
    return Object.values(this.book.forms!).filter((x) => x.num === mine.num && x.id !== mine.id);
  }
  private shapeFor(m: Mon, word: string): FormEntry | null {
    const mine = this.book.forms?.[m.form ?? ""];
    const all = this.siblings(m);
    if (word === "~other") return all[0] ?? null;
    if (word === "~next") return all.filter((x) => mine && x.hp > mine.hp).sort((x, y) => x.hp - y.hp)[0] ?? null;
    const fit = all.filter((x) => x.full_name.toLowerCase().includes(word));
    // Of two that would do, the one from the same land.
    return (mine?.form ? fit.find((x) => x.form?.includes(mine.form!)) : null) ?? fit.sort((x, y) => x.full_name.length - y.full_name.length)[0] ?? null;
  }
  /** It becomes another shape: its points of growth inside the new limits, its wounds with it unless it heals. */
  private become(m: Mon, id: string, o: { full?: boolean; will?: boolean; rank?: number; most?: boolean; quiet?: boolean }) {
    const s = this.book.forms?.[id] ?? this.book.megas?.[id];
    if (!s || !m.grown) return;
    if (m.max_form) shrink(m);
    const was = this.who(m);
    // One with no name of its own goes by its species.
    if (m.name.startsWith(m.species)) m.name = s.full_name + m.name.slice(m.species.length);
    if (o.rank) m.rank = RANKS[Math.min(RANKS.length - 1, rankIndex(m.rank) + o.rank)]!;
    const stats = pokemonStats({ attributes: refit(m.grown.attributes, s), social: m.grown.social, skills: m.grown.skills, rank: m.rank }, s as SpeciesEntry, this.b.settings);
    const ability = s.abilities.includes(m.self?.ability ?? m.ability ?? "") ? (m.self ? m.self.ability : m.ability) : (s.abilities[0] ?? m.ability);
    const looks = { types: s.types as PkType[], stats, portrait: s.portrait, sprite: s.sprite, weight: s.weight_kg ?? m.weight, ability };
    Object.assign(m, looks, { species: s.full_name, form: s.id, guess: guessed(s, m.rank, this.b.settings) });
    if (m.self) Object.assign(m.self, structuredClone(looks));
    delete m.suit;
    const max = o.most ? Math.max(m.max, stats.hp) : stats.hp;
    const will = stats.will + (this.book.abilities[ability ?? ""]?.fx?.will ?? 0);
    m.hp = o.full ? max : o.most ? m.hp : Math.max(1, Math.min(max, m.hp + max - m.max));
    m.will = o.will ? will : Math.min(m.will, will);
    [m.max, m.will_max] = [max, will];
    if (o.will) m.status = {};
    if (!o.quiet) this.say("status", `${was} cambia forma: ${s.full_name}!${o.full ? " Torna in piena salute." : ""}`, { side: m.side, mon: m.id });
  }
  /** Half of its HP gone, or more. */
  private halved(m: Mon) {
    if (this.exists("form")) for (const p of this.passives(m)) if (p.form?.when === "half") {
      const s = this.inShape(m, p.form.word) ? null : this.shapeFor(m, p.form.word);
      if (s) return this.become(m, s.id, p.form);
    }
    if (this.exists("bolts") && this.trait(m, "bolts")) m.bolts = true;
  }
  /** Shapes that change when the round ends. */
  private changes(m: Mon) {
    if (this.exists("form")) for (const p of this.passives(m)) {
      if (p.form?.when === "half_end" && m.hp <= Math.floor(m.max / 2)) {
        const s = p.form.word !== "~next" && this.inShape(m, p.form.word) ? null : this.shapeFor(m, p.form.word);
        if (s) {
          this.become(m, s.id, p.form);
          break;
        }
      }
      if (p.moods) {
        m.mood = m.mood === p.moods[0] ? p.moods[1] : p.moods[0];
        this.say("status", `${this.abilityName(m)}: ${this.who(m)} ora è in Forma ${label(m.mood)}.`, { side: m.side, mon: m.id });
      }
      if (p.ice && !m.ice && m.chill !== undefined && m.chill <= this.b.round && ["neve", "bufera"].includes(this.weather(m) ?? "")) {
        const s = this.shapeFor(m, p.ice.word);
        if (s) this.become(m, s.id, { quiet: true });
        m.ice = p.ice.hp;
        this.say("status", `Il gelo ricopre di nuovo ${this.who(m)}.`, { side: m.side, mon: m.id });
      }
    }
    if (this.trait(m, "swing")) {
      if (m.swing) {
        m.own[m.swing.up] = (m.own[m.swing.up] ?? 0) - 1;
        m.own[m.swing.down] = (m.own[m.swing.down] ?? 0) + 1;
      }
      const down = SWINGS[this.dice.pick(SWINGS.length)]!;
      const rest = SWINGS.filter((x) => x !== down);
      m.swing = { down, up: rest[this.dice.pick(rest.length)]! };
      m.own[m.swing.up] = (m.own[m.swing.up] ?? 0) + 1;
      m.own[down] = (m.own[down] ?? 0) - 1;
      this.say("status", `${this.abilityName(m)}: ${this.who(m)}, ${statName(m.swing.up)} +1 e ${statName(down)} −1.`, { side: m.side, mon: m.id });
    }
  }
  /** What it holds has served its purpose. */
  private uses(m: Mon, what: string) {
    if (!m.held) return;
    this.say("info", `${this.book.items[m.held]?.name} di ${this.who(m)}: ${what}.`, { side: m.side, mon: m.id });
    (this.b.spent ??= []).push({ item: m.held, side: m.side });
    m.held = null;
  }
  private loadOf(m: Mon): Stat {
    return m.load ?? ((m.stats.attributes.forza ?? 0) >= (m.stats.attributes.speciale ?? 0) ? "forza" : "speciale");
  }
  /** Back in its ball: some come out of it different. */
  private withdrawn(m: Mon) {
    if (!this.exists("form") || m.hp <= 0) return;
    const f = this.book.abilities[m.ability ?? ""]?.fx?.form;
    const s = f?.when === "withdrawn" && !this.inShape(m, f.word) ? this.shapeFor(m, f.word) : null;
    // Nobody sees it until it comes back.
    if (s) this.become(m, s.id, { ...f, quiet: true });
  }
  /** One has just come in for another: who keeps an eye on it. */
  private watched(m: Mon) {
    if (this.exists("watchful")) for (const x of this.foes(m)) if (this.trait(x, "watchful")) x.spots = [...(x.spots ?? []), m.id];
  }
  /** What it may change in itself, for nothing. */
  private shapes(m: Mon): { id: string; text: string }[] {
    if (m.human) return [];
    const out: { id: string; text: string }[] = [];
    const early = m.acts === 0 && !m.used.length && this.b.ask?.kind !== "react";
    if (this.exists("form") && early) for (const p of this.passives(m)) {
      if (p.form && (p.form.when === "choice" || p.form.when === "start") && m.count.shaped !== this.b.round && !(p.form.when === "start" && this.inShape(m, p.form.word))) {
        const s = this.shapeFor(m, p.form.word);
        if (s) out.push({ id: `forma:${s.id}`, text: `Diventa ${s.full_name}${p.form.full ? ", in piena salute" : ""}` });
      }
      if (p.is?.includes("fuses") && !m.also) for (const s of this.siblings(m)) {
        const x = this.partner(m, s);
        if (x) out.push({ id: `unione:${x.id}:${s.id}`, text: `Si unisce a ${x.name}: ${s.full_name}` });
      }
    }
    if (early && this.trait(m, "reckless") && !m.marks.reckless && !m.dodges && !m.clashed && m.shields.round !== this.b.round) out.push({ id: "rischio", text: "Attacca senza difendersi: niente schivate, contrasti o scudi, ma nessuna sua mossa è imprecisa" });
    if (early && this.trait(m, "borrows") && !m.count.borrowed) for (const x of Object.values(this.b.mons)) {
      if (x.side !== m.side || x.id === m.id || x.human || !x.ability || (x.team !== m.team && !this.inField(x)) || /esclusiv/i.test(this.book.abilities[x.ability]?.effect ?? "")) continue;
      if (!out.some((o) => o.id === `abilita:${x.ability}`)) out.push({ id: `abilita:${x.ability}`, text: `Copia ${this.abilityName(x)} da ${x.name}` });
    }
    if (this.trait(m, "weights") && !m.load) for (const s of LOADS) out.push({ id: `peso:${s}`, text: `Con i pesi allena ${statName(s)}: +2` });
    if (this.trait(m, "any_type")) for (const t of TYPES) if (m.types.length !== 1 || m.types[0] !== t) out.push({ id: `tipo:${t}`, text: `Diventa di tipo ${label(t)}` });
    return out;
  }
  /** The companion it can become one with: the one its other shape takes its new type from, next to it in the Pokédex. */
  private partner(m: Mon, s: FormEntry): Mon | null {
    const fresh = s.types.filter((t) => !(m.self?.types ?? m.types).includes(t as PkType));
    return Object.values(this.b.mons).find((x) => x.team === m.team && x.id !== m.id && this.standing(x) && x.num != null && m.num != null && x.num !== m.num && Math.abs(x.num - m.num) <= 2 && x.types.length === 1 && fresh.includes(x.types[0]!)) ?? null;
  }
  private reshape(m: Mon, id: string) {
    const [what, a, b] = id.split(":") as [string, string, string];
    const on = { side: m.side, mon: m.id };
    if (what === "rischio") {
      m.marks.reckless = 1;
      this.say("status", `${this.abilityName(m)}: ${this.who(m)} attacca senza pensare a difendersi.`, on);
    } else if (what === "peso") {
      m.load = a as Stat;
      this.say("status", `${this.who(m)}: ${statName(m.load)} +2 grazie ai pesi.`, on);
    } else if (what === "tipo") {
      keep(m);
      m.types = [a as PkType];
      this.say("status", `${this.who(m)} ora è di tipo ${label(a)}.`, on);
    } else if (what === "abilita") {
      m.count.borrowed = 1;
      this.say("status", `${this.who(m)} copia ${this.book.abilities[a]?.name}.`, on);
      keep(m);
      m.ability = a;
    } else if (what === "forma") {
      m.count.shaped = this.b.round;
      const f = this.passives(m).find((p) => p.form && (p.form.when === "choice" || p.form.when === "start"))?.form;
      this.become(m, a, f ?? {});
    } else if (what === "unione") {
      const x = this.mon(a);
      const own = this.book.forms?.[m.form ?? ""]?.abilities.find((y) => !this.book.abilities[y]?.fx?.is?.includes("fuses"));
      this.offField(x);
      rest(x);
      x.joined = m.id;
      this.say("info", `${this.who(m)} e ${this.who(x)} si uniscono.`, on);
      this.become(m, b, {});
      const both = [...new Set([...m.moves, ...x.moves])];
      m.moves = both;
      if (m.self) m.self.moves = both;
      if (own) m.ability = own;
      if (m.self) m.self.ability = m.ability;
      m.also = x.ability ?? undefined;
      this.present = null;
    }
  }

  /** After each thing that happens: what follows the sky, the ground, or whoever is near. */
  private settle() {
    const b = this.b;
    if (b.weather?.by && !this.inField(this.mon(b.weather.by))) {
      b.weather = null;
      this.say("info", "Il tempo torna normale.");
    }
    for (const m of this.everyone()) {
      if (m.human || m.hp <= 0) continue;
      const on = { side: m.side, mon: m.id };
      if (this.exists("forecast") || this.exists("mimic") || this.exists("by_rom")) {
        const rom = this.trait(m, "by_rom") ? /\brom (\w+)/.exec((this.book.items[m.held ?? ""]?.name ?? "").toLowerCase())?.[1] : undefined;
        const w = this.trait(m, "forecast") ? this.weather(m) : null;
        const type = w ? ({ sole: "fuoco", desertico: "fuoco", pioggia: "acqua", temporale: "acqua", neve: "ghiaccio", bufera: "ghiaccio", sabbia: "roccia", vento: undefined } as Record<Weather, PkType | undefined>)[w]
          : this.trait(m, "mimic") && b.terrain ? ON_TERRAIN[b.terrain.kind].types[0] : TYPES.find((t) => t === rom);
        if (type !== m.suit) {
          keep(m);
          m.types = type ? [...new Set([type, ...(m.self!.types.length > 1 && this.trait(m, "mimic") ? m.self!.types.slice(1) : [])])] : [...m.self!.types];
          m.suit = type;
          if (type === undefined) delete m.suit;
          this.say("status", `${this.abilityName(m)}: ${this.who(m)} ora è di tipo ${m.types.map(label).join("/")}.`, on);
        }
      }
      // Nothing dulls a crystal.
      if (m.tera && (m.types.length !== 1 || m.types[0] !== m.tera.type)) m.types = [m.tera.type];
      if (this.exists("symbiosis") && m.held && !isStone(m.held) && this.trait(m, "symbiosis")) {
        const x = this.friends(m).find((f) => f.kit && !f.held && f.hp > 0 && !f.human);
        if (x) {
          [x.held, m.held] = [m.held, null];
          this.say("info", `${this.abilityName(m)}: ${this.who(m)} passa ${this.book.items[x.held]?.name ?? "il suo strumento"} a ${this.who(x)}.`, on);
          this.berries(x);
        }
      }
      if (m.origin && !m.status.veleno && !m.status.intossicazione) this.home(m, true);
      if (m.bolts) {
        delete m.bolts;
        if (b.kind === "wild" && m.side === 1) {
          this.away(m, null, `${this.abilityName(m)}: ${m.name} selvatico scappa`);
          return;
        }
        if (this.bench(m.team).length) {
          this.say("info", `${this.abilityName(m)}: ${this.who(m)} si ritira.`, on);
          this.push({ t: "send", team: m.team, how: "move", from: m.id });
          return;
        }
        // With nobody to take its place, for that team it ends there.
        this.depart(m.team, b.kind === "wild" ? null : other(m.side), `${this.abilityName(m)}: ${this.who(m)} si ritira, e non c'è nessuno al suo posto`);
        return;
      }
    }
  }
  /** Those who dance after someone else has. */
  private dances(p: Play) {
    if (!this.exists("dancer") || p.borrowed || p.stopped || this.b.over) return;
    const m = this.mon(p.by);
    const move = this.book.moves[p.move]!;
    if (!move.fx.tags.includes("danza") || m.last !== move.id) return;
    for (const x of this.everyone()) {
      if (x.id === m.id || x.hp <= 0 || x.human || x.count.danced === this.b.round || !this.trait(x, "dancer")) continue;
      x.count.danced = this.b.round;
      this.say("info", `${this.abilityName(x)}: ${this.who(x)} danza a sua volta.`, { side: x.side, mon: x.id });
      const play = this.play(x, move.id, { net: p.net, crit: p.crit, borrowed: true, at: this.aimed(x, move) });
      play.mode = this.defaultMode(x, move, this.targets(play));
      this.push({ t: "react", play }, { t: "resolve", play });
    }
  }
  /** Beaten down, before each action it has to find the will for it. */
  private broods(m: Mon, move: BookMove) {
    if (!this.trait(m, "gloomy")) return;
    if (m.hp > Math.floor(m.max / 2) || move.category === "supporto") return void delete m.gloom;
    const rolled = this.dice.dice(Math.max(1, m.loyalty));
    const n = rolled.filter((x) => x >= 4).length;
    m.gloom = n < 2;
    this.say("roll", `${this.abilityName(m)}: Lealtà di ${this.who(m)}, ${plural(n, "successo", "successi")} su 2${m.gloom ? ": Forza e Speciale −2 per questa azione" : ""}.`, { dice: rolled, side: m.side, mon: m.id });
  }
  /** The great weathers put everyone to the test when the round begins. */
  private weathers() {
    const kind = this.weather();
    const g = kind && GREAT[kind];
    if (!g) return;
    for (const m of this.order()) {
      if (m.hp <= 0 || m.types.includes(g.feeds) || m.cover?.level === 4 || this.weather(m) !== kind || this.value(m, g.stat) > 4 || (kind === "vento" && (m.marks.ground_free || this.passives(m).some((p) => p.immune?.includes("terra"))))) continue;
      const r = this.roll(m, Math.max(1, this.value(m, g.stat)), 0);
      this.say("roll", `${WEATHER_NAME[kind]}: ${this.who(m)} cerca di resistere. ${statName(g.stat)}: ${plural(r.net, "successo", "successi")} su 2.`, { dice: r.rolled, side: m.side, mon: m.id });
      if (r.net >= 2) continue;
      const eff = g.hurts ? effectiveness(g.hurts, m.types) : 0;
      this.hurt(m, eff === null ? 0 : Math.max(0, 2 + eff), `${WEATHER_NAME[kind]} travolge ${this.who(m)}`);
      if (this.b.over) return;
    }
  }
  /** The poison of the chain takes its mind: if its loyalty does not hold, it fights for who gave it. */
  private puppet(m: Mon) {
    const by = this.mon(m.snare!);
    delete m.snare;
    if (m.hp <= 0 || m.origin || m.human || !this.inField(by) || by.side === m.side || !(m.status.veleno || m.status.intossicazione)) return;
    const rolled = this.dice.dice(Math.max(1, m.loyalty));
    const n = rolled.filter((x) => x >= 4).length;
    this.say("roll", `Il veleno annebbia la mente di ${this.who(m)}. Lealtà: ${plural(n, "successo", "successi")} su 3${n >= 3 ? ": resiste" : ""}.`, { dice: rolled, side: m.side, mon: m.id });
    if (n >= 3) return;
    const [from, to] = [m.side, by.team];
    const was = this.who(m);
    this.offField(m);
    m.origin = { side: m.side, team: m.team };
    [m.side, m.team] = [by.side, to];
    this.b.teams[to]!.active.push(m.id);
    this.say("status", `${was} ora combatte per ${this.b.teams[to]!.trainer ? this.b.teams[to]!.name : this.who(by)}, finché il veleno non passa.`, { side: from, mon: m.id });
    if (!this.stands(from)) this.finish(by.side, `${was} passa dall'altra parte, e non resta nessuno a contrastare`);
  }
  /** Its mind is its own again. `field`: it goes back among its own. */
  private home(m: Mon, field: boolean) {
    const o = m.origin!;
    this.offField(m);
    delete m.origin;
    [m.side, m.team] = [o.side, o.team];
    const t = this.b.teams[o.team]!;
    if (!field || m.hp <= 0 || t.gone) return;
    this.say("status", `${this.who(m)} torna in sé.`, { side: m.side, mon: m.id });
    if (t.active.filter((id) => !this.mon(id).human).length < t.slots) t.active.push(m.id);
    else rest(m);
  }
  /** The Ball it comes back with, by its rank. */
  private brings(m: Mon): string | null {
    const all = Object.entries(this.book.items).filter(([, i]) => i.seal && !i.seal.by && !i.seal.sure && !i.seal.happy && /^[468] dadi/.test(i.effect)).sort((x, y) => x[1].seal!.dice - y[1].seal!.dice);
    const at = rankIndex(m.rank) >= rankIndex("asso") ? 2 : rankIndex(m.rank) >= rankIndex("avanzato") ? 1 : 0;
    return all[Math.min(at, all.length - 1)]?.[0] ?? null;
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
  private depart(team: number, winner: Side | null, why: string, said = false) {
    const t = this.b.teams[team]!;
    for (const m of t.active.map((id) => this.mon(id))) if (m.origin) this.home(m, true);
    t.gone = true;
    for (const id of t.active) rest(this.mon(id));
    t.active = [];
    if (!this.stands(t.side)) this.finish(winner, why);
    else if (!said) this.say("info", `${why}.`, { side: t.side });
  }

  /** Stopped from outside. */
  halt() {
    this.finish(null, "interrotta");
  }

  private finish(winner: Side | null, why: string) {
    for (const m of Object.values(this.b.mons)) if (m.origin) this.home(m, false);
    this.b.over = { winner, why };
    if (this.exists("fetch")) for (const t of this.b.teams) if (t.trainer && t.side === 0) {
      const dog = Object.values(this.b.mons).find((m) => this.b.teams[m.team] === t && m.since > 0 && this.book.abilities[m.ability ?? ""]?.fx?.is?.includes("fetch"));
      const ball = dog && this.brings(dog);
      if (!ball) continue;
      (t.thrown ??= []).push(ball);
      this.say("info", `${this.abilityName(dog)}: ${dog.name} riporta ${this.book.items[ball]!.name}.`, { side: t.side, mon: dog.id });
    }
    for (const m of Object.values(this.b.mons)) {
      shrink(m);
      if (m.stands) [m.hp, m.stands] = [0, false];
      if (m.mega) this.unmega(m, true);
    }
    // Back to the size it had: another shape may have had more room.
    for (const m of Object.values(this.b.mons)) if (m.grown) m.hp = Math.min(m.hp, m.grown.max);
    for (const m of Object.values(this.b.mons)) if (m.lost) {
      m.held ??= m.lost;
      delete m.lost;
    }
    if (this.b.place?.official) this.giveBack();
    this.b.ask = null;
    this.b.tasks = [];
    this.say("over", `La lotta è finita: ${why}.`);
  }

  /** After an official battle what was stolen, swapped or knocked off returns to whose it was (p. 130); what was used up does not. */
  private giveBack() {
    const all = Object.values(this.b.mons).filter((m) => !m.human);
    const left: Record<string, number> = {};
    for (const m of all) if (m.kit) left[m.kit] = (left[m.kit] ?? 0) + 1;
    for (const x of this.b.spent ?? []) if (!x.bag && left[x.item]) left[x.item]!--;
    for (const m of all) if (m.kit && m.held === m.kit && left[m.kit]) left[m.kit]!--;
    for (const m of all) if (m.held !== (m.kit ?? null)) {
      const back = m.kit && left[m.kit] ? m.kit : null;
      if (back) {
        left[back]!--;
        this.say("info", `${m.name} riprende ${this.book.items[back]?.name ?? "il suo strumento"}.`, { side: m.side, mon: m.id });
      }
      m.held = back;
    }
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

  private eaten(m: Mon) {
    if (m.held) (this.b.spent ??= []).push({ item: m.held, side: m.side });
    m.ate = this.b.round;
    if (this.trait(m, "ruminate") && !m.once.includes("chewed")) {
      // It comes up again: the same berry, once more.
      m.once.push("chewed");
      this.say("info", `${this.abilityName(m)}: ${this.who(m)} terrà da parte la bacca per un secondo boccone.`, { side: m.side, mon: m.id });
      return;
    }
    if (this.trait(m, "harvest")) m.lost = m.held ?? undefined;
    m.held = null;
  }
  /** A held berry is eaten by itself, when it helps (p. 123): no action. */
  private berries(m: Mon) {
    const i = m.held && !this.b.field?.magica && !m.marks["!no_items"] ? this.book.items[m.held] : null;
    const r = i?.berry ? i.remedy : null;
    if (!i || !r || m.hp <= 0 || this.foes(m).some((x) => x.hp > 0 && this.trait(x, "unnerves"))) return;
    const cure = r.cures.filter((s) => m.status[s]);
    const hp = typeof r.hp === "number" && r.hp > 0 && m.hp <= Math.floor(m.max / 2) && m.healed < HEAL_CAP && !m.marks.no_heal;
    if (!cure.length && !hp) return;
    this.eaten(m);
    this.say("info", `${this.who(m)} mangia ${i.name}.`, { side: m.side, mon: m.id });
    for (const s of cure) delete m.status[s];
    if (hp) this.heal(m, (r.hp as number) + (this.trait(m, "ripe") ? 1 : 0), HEAL_CAP);
    else if (this.trait(m, "cheeks")) this.heal(m, 2, HEAL_CAP);
  }

  /** `by` null: nobody did it to it (its own frenzy, a yawn already received). */
  private afflict(t: Mon, status: Status, degree: number, by: Mon | null, dice?: number[]): boolean {
    if (t.hp <= 0) return false;
    if (t.max_form && (status === "tentennamento" || status === "infatuazione")) {
      this.say("info", `${this.who(t)} è troppo grande per farci caso.`, { side: t.side, mon: t.id, dice });
      return false;
    }
    // Whoever gives it gets it back; once, so that two alike do not go on for ever.
    if (by && by.side !== t.side && !this.echoing && this.trait(t, "synced") && (!this.trait(t, "lead") || status === "infatuazione" || this.book.abilities[t.ability ?? ""]?.fx?.is?.includes("synced"))) {
      this.echoing = true;
      const done = this.afflict(t, status, degree, by, dice);
      if (done && by.hp > 0 && status !== "tentennamento") this.afflict(by, status, degree, t);
      this.echoing = false;
      return done;
    }
    const ground = this.b.sides[t.side];
    const no = (why: string) => {
      this.say("info", `${this.who(t)} ${why}.`, { side: t.side, mon: t.id, dice });
      return false;
    };
    const natural: Partial<Record<Status, PkType[]>> = { bruciatura: ["fuoco"], paralisi: ["elettro"], congelamento: ["ghiaccio"], veleno: ["veleno", "acciaio"], intossicazione: ["veleno", "acciaio"] };
    const forced = !!by && (this.trait(by, "breaks") || (this.trait(by, "corrodes") && (status === "veleno" || status === "intossicazione")));
    if (!forced && natural[status]?.some((x) => t.types.includes(x))) return no(`è immune: non viene ${STATUS_NAME[status]}`);
    if (this.passives(t).some((x) => x.immune_status === "tutti" || (x.form?.immune && this.inShape(t, x.form.word)) || x.immune_status?.includes(status))) return no("resiste, grazie alla sua abilità");
    if (by && by.id !== t.id && (this.near(t, "veil_status") || ((status === "veleno" || status === "intossicazione") && this.near(t, "veil_poison")))) return no("è protetto da un'abilità");
    if (GREAT[this.weather(t) ?? ("" as Weather)]?.no === status) return no(`è al riparo da questo effetto, con ${WEATHER_NAME[this.weather(t)!]}`);
    if (this.weather(t) === "sole" && (status === "congelamento" || this.has(t, "sun_veil"))) return no("è al riparo da questo effetto, col sole");
    if (by && by.side !== t.side && (ground.screens.stati || (this.b.terrain?.kind === "nebbioso" && status !== "tentennamento"))) return no("è protetto da questo effetto");
    if (this.b.terrain?.kind === "elettrico" && status === "sonno" && !t.types.includes("volante")) return no("non riesce ad addormentarsi sul campo elettrico");
    const old = t.status[status];
    if (status === "tentennamento") {
      if (t.flinched === this.b.round) return false;
      t.flinched = this.b.round;
      t.status.tentennamento = { n: 1, got: 0 };
      this.say("status", `${this.who(t)} tentenna.`, { side: t.side, mon: t.id, dice });
      if (this.trait(t, "steady") && !t.once.includes("steady")) {
        t.once.push("steady");
        this.boost(t, ["destrezza"], 1, t);
      }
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
      if (!this.trait(t, "poison_heals")) this.hurt(t, 2, `Il veleno ferisce ${this.who(t)}`);
      if (by && by.side !== t.side && this.trait(by, "daze")) this.afflict(t, "confusione", 0, by);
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
    if (by < 0 && foe && !this.echoing && this.trait(t, "reflects_downs")) {
      this.say("info", `${this.abilityName(t)} di ${this.who(t)} rimanda indietro l'effetto.`, { side: t.side, mon: t.id });
      this.echoing = true;
      this.boost(from, stats, by, t);
      this.echoing = false;
      return;
    }
    if (this.trait(t, "contrary")) by = -by;
    if (this.trait(t, "doubled")) by += Math.sign(by);
    if (by > 0 && !this.echoing) for (const x of this.foes(t)) if (x.hp > 0 && this.trait(x, "echoes")) {
      this.echoing = true;
      this.boost(x, stats, by, x);
      this.echoing = false;
    }
    for (const s of stats) {
      if (by < 0 && foe) {
        if (this.b.sides[t.side].screens.nebbia || this.near(t, "veil_stats") || (s === "precisione" && t.marks.keen) || this.passives(t).some((x) => x.keeps === "tutti" || x.keeps?.includes(s))) continue;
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
    if (done.length && by < 0) t.lowered = this.b.round;
    if (done.length && by < 0 && this.trait(t, "clears")) {
      t.down = {};
      this.uses(t, "ogni riduzione svanisce");
    }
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
      let n = e.chance + this.sum(m, "chance") + (this.b.field?.fortuna ? 2 : 0) - (t && t.side !== m.side && this.trait(t, "dull") ? 2 : 0);
      if (e.op === "status" && e.status === "congelamento" && (this.b.weather?.kind === "neve" || this.b.weather?.kind === "bufera")) n++;
      if (on && on !== m && this.has(on, "no_chance")) return;
      if (!on || on.hp <= 0) return;
      if (n <= 0) return;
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
      case "mark":
        if (!on || on.hp <= 0) return;
        mark(on, e.key, e.n ?? (e.key.startsWith("!") ? SCENE : rounds));
        return e.text ? this.say("status", `${this.who(on)}: ${e.text}.`, { side: on.side, mon: on.id }) : undefined;
      case "special": return this.special(e.what, m, on, move);
      case "field":
        (this.b.field ??= {})[e.kind] = rounds;
        return this.say("info", `${FIELD_NAME[e.kind]}.`);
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
        if (on && on.hp > 0) {
          const piled = on.side !== m.side && this.second(on, e.status);
          const done = this.afflict(on, e.status, e.degree ?? (e.status === "bruciatura" ? 1 : 0), e.who === "self" ? null : m, chance);
          if (done && piled) this.foul(m.team, `${m.name} ha dato a ${on.name} un secondo problema di stato`);
        }
        return;
      case "heal": {
        const w = this.weather(m);
        let hp = e.hp;
        if (e.weather && w) hp = w === "sole" ? 5 : 1;
        if (e.full_on && (e.full_on === w || e.full_on === this.b.terrain?.kind)) hp = 5;
        if (e.next) {
          m.wish = hp;
          return this.say("info", `Il desiderio di ${this.who(m)} si avvererà all'inizio del prossimo round.`, { side: m.side, mon: m.id });
        }
        this.heal(m.robbed ? this.mon(m.robbed) : m, hp, hp > HEAL_CAP ? 5 : HEAL_CAP);
        return;
      }
      case "each_round": mark(m, "regrow"); return this.say("status", `${this.who(m)} recupererà 1 PS alla fine di ogni round.`, { side: m.side, mon: m.id });
      case "drain":
        if (dealt >= 2 && m.hp > 0 && t && this.trait(t, "ooze")) return this.hurt(m, Math.floor(dealt / 2), `Ciò che ${this.who(m)} assorbe gli fa male`);
        if (dealt >= 2 && m.hp > 0) this.heal(m, Math.floor(dealt / 2), HEAL_CAP);
        return;
      case "weather":
        if (!this.setWeather(e.kind, rounds)) return;
        return this.say("info", `Cambia il tempo: ${WEATHER_NAME[e.kind]}.`);
      case "terrain":
        if (!this.setTerrain(e.kind, rounds)) return;
        if (e.kind === "nebbioso") for (const x of this.order()) x.status = {};
        return this.say("info", `Il terreno cambia: ${TERRAIN_NAME[e.kind]}.`);
      case "mute":
        this.b.mute[e.type] = rounds;
        return this.say("info", `Le mosse di tipo ${label(e.type)} perdono la loro potenza.`);
      case "screen":
        if (this.exists("void") && this.everyone().some((x) => this.trait(x, "void"))) return void this.fades();
        this.b.sides[m.side].screens[e.kind] = e.left ?? rounds;
        return this.say("info", `Il lato di ${this.who(m)} è protetto: ${{ fisica: "danni fisici −1", speciale: "danni speciali −1", stati: "nessun problema di stato", nebbia: "nessuna riduzione" }[e.kind]}.`, { side: m.side });
      case "hazard":
        if (this.exists("void") && this.everyone().some((x) => this.trait(x, "void"))) return void this.fades();
        this.b.sides[other(m.side)].hazards[e.kind] = true;
        if (e.all) this.b.sides[m.side].hazards[e.kind] = true;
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
        t.trap = e.dice ? { dice: e.dice > 0 || move.fx.super_on.some((x) => t.types.includes(x)) ? 3 : 2, type: e.type } : undefined;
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
        if (t.side !== m.side && this.second(t, "sonno")) this.foul(m.team, `${m.name} fa addormentare ${t.name}, che ha già un problema di stato`);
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
        if (!t || (e.by === -3 && t.will_lost)) return;
        if (e.by === -3) t.will_lost = true;
        e = { ...e, by: -Math.min(-e.by, t.will) };
        t.will = Math.max(0, t.will + e.by);
        t.pain_off = 0;
        t.luck = t.fate = false;
        return this.say("status", `${this.who(t)} perde ${-e.by} Volontà, e ciò che ne aveva ottenuto.`, { side: t.side, mon: t.id });
      case "item": return this.item(e.what, m, t);
      case "half_hp": {
        const r = this.dice.dice(Math.max(1, e.of === "left" ? m.hp : Math.floor((e.of === "max" ? m.max : m.hp) / 2)));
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
        keep(on);
        if (e.random) {
          const all = ["normale", "acqua", "fuoco", "erba", "elettro", "ghiaccio", "lotta", "veleno", "terra", "volante", "psico", "coleottero", "roccia", "spettro", "drago", "buio", "acciaio", "folletto"] as PkType[];
          on.types = [all[this.dice.pick(all.length)]!, ...on.types.slice(1)];
        } else if (e.lose) {
          const { lose } = e;
          on.types = on.types.filter((x) => x !== lose);
        }
        else if (e.set) on.types = [e.set];
        else if (e.add && !on.types.includes(e.add)) on.types = [...on.types.slice(0, 2), e.add];
        on.types = [...new Set(on.types)];
        return this.say("status", `${this.who(on)} ora è di tipo ${on.types.map(label).join("/") || "Neutrale"}.`, { side: on.side, mon: on.id });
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
      case "ability": {
        if (!t) return;
        const fixed = (x: Mon) => /esclusiv/i.test(this.book.abilities[x.ability ?? ""]?.effect ?? "");
        if (e.what === "off") {
          if (e.keep && fixed(t)) return this.say("info", `L'abilità di ${this.who(t)} non si può togliere.`, { side: t.side, mon: t.id });
          mark(t, e.keep ? "!no_ability" : "no_ability", SCENE);
          return this.say("status", `L'abilità di ${this.who(t)} non ha più effetto.`, { side: t.side, mon: t.id });
        }
        const wanted = e.name;
        const fresh = e.what === "set" ? Object.entries(this.book.abilities).find(([, a]) => a.name.toLowerCase() === wanted)?.[0] : undefined;
        if ((e.what === "set" ? fixed(t) || !fresh : fixed(t) || fixed(m))) return this.say("info", "Questa abilità non si può cambiare.");
        keep(m);
        keep(t);
        const [mine, theirs] = [m.ability, t.ability];
        if (e.what === "set") t.ability = fresh!;
        if (e.what === "copy" || e.what === "swap") m.ability = theirs;
        if (e.what === "give" || e.what === "swap") t.ability = mine;
        for (const x of e.what === "copy" ? [m] : e.what === "swap" ? [m, t] : [t]) this.say("status", `${this.who(x)} ora ha l'abilità ${this.abilityName(x) || "di nessuno"}.`, { side: x.side, mon: x.id });
        return;
      }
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

  /** One-off effects. `t`: who it falls on (who uses the move, when it is for itself). */
  private special(what: Special, m: Mon, t: Mon | null, move: BookMove) {
    const on = (x: Mon) => ({ side: x.side, mon: x.id });
    const b = this.b;
    switch (what) {
      case "clear_terrain": b.terrain = null; return this.say("info", "Il terreno torna normale.");
      case "block_all":
        for (const x of this.order()) x.marks.block = move.fx.rounds || SCENE;
        return this.say("status", "Nessuno può lasciare il campo.");
      case "swap_sides": b.sides.reverse(); return this.say("info", "Protezioni e trappole cambiano lato.");
      case "no_decoys":
        for (const x of Object.values(b.mons)) delete x.decoy;
        return;
      case "refund":
        m.acts = Math.max(0, m.acts - 1);
        m.reacted = -1;
        return;
      case "relieved":
        // Its own Will for its own HP: worth it only when nothing is wasted.
        if (m.will < 1 || m.max - m.hp < 2) return;
        m.will--;
        this.say("info", `${this.who(m)} spende 1 punto Volontà.`, on(m));
        this.heal(m, 2, HEAL_CAP);
        return;
      default:
    }
    if (!t) return;
    const foe = t === m ? this.foeOf(m) : t;
    switch (what) {
      case "other_form": {
        const next = this.siblings(m)[0];
        if (next && m.hp > 0) this.become(m, next.id, {});
        return;
      }
      case "snare":
        if ((t.status.veleno || t.status.intossicazione) && !t.human) t.snare = m.id;
        return;
      case "chef": {
        const cook = this.commands(m);
        if (!cook) return;
        cook.hue ??= this.dice.pick(3);
        this.say("info", `${this.who(cook)} è ${["arancione", "rosso", "giallo"][cook.hue]}.`, on(cook));
        return this.boost(m, [(["forza", "difesa", "destrezza"] as Stat[])[cook.hue]!], 1, m);
      }
      case "peace": {
        // It holds out with its own Will; otherwise there is nothing left to fight about.
        const net = this.answering?.net ?? 1;
        const r = this.roll(t, Math.max(1, t.stats.will), 0);
        const ok = r.net < net;
        this.say("roll", `${this.who(t)} esita davanti a quel gesto. Volontà: ${plural(r.net, "successo", "successi")} su ${net}${ok ? ": non vuole più lottare" : ", non si fida"}.`, { ...on(t), dice: r.rolled });
        if (!ok) return;
        if (b.kind === "wild") {
          if (t.side === 1) this.away(t, null, `${t.name} e ${this.who(m)} fanno amicizia, e nessuno ha più voglia di lottare`);
          return;
        }
        t.done = true;
        return this.say("status", `${this.who(t)} per questo round non attacca.`, on(t));
      }
      case "flip": {
        const { up, down } = t;
        t.up = down;
        t.down = up;
        return this.say("status", `${this.who(t)}: aumenti e riduzioni si rovesciano.`, on(t));
      }
      case "swap_mods":
        [m.up, t.up, m.down, t.down] = [t.up, m.up, t.down, m.down];
        return this.say("status", `${this.who(m)} e ${this.who(t)} si scambiano aumenti e riduzioni.`, on(t));
      case "swap_own":
        for (const [x, y] of [["forza", "difesa"], ["speciale", "difesa_speciale"]] as [Stat, Stat][]) {
          keep(m);
          const [p, q] = [this.base(m, x), this.base(m, y)];
          this.setBase(m, x, q);
          this.setBase(m, y, p);
        }
        return this.say("status", `${this.who(m)}: Forza e Speciale si scambiano con le difese.`, on(m));
      case "random_boost": {
        if (m.tuned && m.tuned !== "elusione") m.own[m.tuned] = (m.own[m.tuned] ?? 1) - 1;
        delete m.marks.evasive;
        m.tuned = TUNES[this.dice.pick(TUNES.length)]!;
        if (m.tuned === "elusione") m.marks.evasive = SCENE;
        else m.own[m.tuned] = (m.own[m.tuned] ?? 0) + 1;
        return this.say("status", `${this.who(m)}: ${m.tuned === "elusione" ? "Elusione" : statName(m.tuned)} +1.`, on(m));
      }
      case "raise_lowest": {
        const all = ["forza", "destrezza", "speciale", "percezione", "vitalita", "difesa", "difesa_speciale"] as Stat[];
        if (all.some((s) => this.value(m, s) > 6)) return this.say("info", `${this.who(m)} ha già un valore troppo alto: non succede nulla.`, on(m));
        const s = all.filter((x) => (m.up[x] ?? 0) < 2).sort((x, y) => this.value(m, x) - this.value(m, y))[0];
        if (s) this.boost(m, [s], 2, m);
        return;
      }
      case "copy_types":
        if (!foe) return;
        keep(m);
        m.types = [...foe.types];
        return this.say("status", `${this.who(m)} ora è di tipo ${m.types.map(label).join("/")}.`, on(m));
      case "place_type":
        keep(m);
        m.types = [...this.around().types];
        return this.say("status", `${this.who(m)} si confonde con ciò che ha intorno: ora è di tipo ${m.types.map(label).join("/")}.`, on(m));
      case "place_status": {
        const r = this.lucky(3 + this.sum(m, "chance") + (b.field?.fortuna ? 2 : 0));
        if (!r.hit) return this.say("roll", "Dadi opportunità: nessun 6.", { dice: r.rolled });
        const { status } = this.around();
        if (status === "forza") return this.boost(t, ["forza"], -2, m);
        this.afflict(t, status, 1, m, r.rolled);
        return;
      }
      case "transform": {
        if (!foe) return;
        keep(m);
        const { hp, will } = m.stats;
        m.stats = { ...structuredClone(foe.stats), hp, will };
        Object.assign(m, { types: [...(foe.tera?.was ?? foe.types)], ability: foe.ability, up: { ...foe.up }, down: { ...foe.down }, moves: [...(foe.max_form?.moves ?? foe.moves).filter((id) => id !== SCUFFLE), move.id], portrait: foe.portrait, sprite: foe.sprite, weight: foe.weight });
        return this.say("status", `${this.who(m)} prende l'aspetto di ${this.who(foe)}.`, on(m));
      }
      case "snatch": {
        for (const k of ["up", "down"] as const) for (const [s, n] of Object.entries(t[k]) as [Stat, number][]) m[k][s] = Math.max(m[k][s] ?? 0, n);
        [t.up, t.down] = [{}, {}];
        if (t.shield) [m.shield, t.shield] = [t.shield, null];
        if (t.decoy) {
          m.decoy = { hp: t.decoy.hp, defense: this.value(m, "difesa"), special_defense: this.value(m, "difesa_speciale") };
          delete t.decoy;
        }
        const [mine, theirs] = [b.sides[m.side], b.sides[t.side]];
        mine.screens = { ...mine.screens, ...theirs.screens };
        mine.hazards = { ...mine.hazards, ...theirs.hazards };
        [theirs.screens, theirs.hazards] = [{}, {}];
        t.robbed = m.id;
        return this.say("status", `${this.who(m)} porta via a ${this.who(t)} tutto ciò che lo aiutava.`, on(t));
      }
      case "hurt_self": return this.hurt(m, 2, `${this.who(m)} sacrifica parte di sé`);
      case "decoy":
        if (m.hp <= 0) return;
        m.decoy = { hp: 2, defense: this.value(m, "difesa"), special_defense: this.value(m, "difesa_speciale") };
        return this.say("status", `${this.who(m)} lascia al suo posto un sostituto.`, on(m));
      case "unveil":
        for (const k of ["agile", "minimised", "evasive"]) delete t.marks[k];
        return this.say("status", `${this.who(t)} non è più così sfuggente.`, on(t));
      case "echo": {
        const moves = t.before.filter((id) => this.book.moves[id]);
        if (!moves.length) return this.say("info", `${this.who(t)} non ha ancora nulla da ripetere.`, on(t));
        t.echo = { moves, at: 0 };
        return this.say("status", `${this.who(t)} deve ripetere le azioni del round scorso.`, on(t));
      }
      case "first":
        for (const x of this.field(t.side)) delete x.marks.fast;
        t.marks.fast = SCENE;
        return this.say("status", `${this.who(t)} agirà per primo.`, on(t));
      case "cheer":
        t.helped = Math.max(t.helped ?? 0, 2);
        t.cheered = Math.max(t.cheered ?? 0, 2);
        return this.say("status", `${this.who(t)} prende coraggio: +2 dadi alla prossima Precisione e ai prossimi danni.`, on(t));
      case "perish":
        if (t.perish) return;
        t.perish = 4;
        return this.say("status", `${this.who(t)} cadrà tra 3 round, se resta in campo.`, on(t));
      case "rancor":
        t.rancor = 1;
        return this.say("status", `Un rancore si attacca a ${this.who(t)}: a fine round dovrà resistere.`, on(t));
      case "tea": {
        const bag = this.team(t).bag;
        const berry = (id: string) => !!this.book.items[id]?.berry;
        this.team(t).bag = bag.filter((i) => !berry(i.id));
        if (t.held && berry(t.held)) this.eaten(t);
        return this.say("info", `${this.who(t)} mangia le sue bacche, senza trarne nulla.`, on(t));
      }
      case "eat": {
        const r = m.held ? this.book.items[m.held]?.remedy : null;
        if (!m.held) return;
        this.say("info", `${this.who(m)} mangia ${this.book.items[m.held]?.name}.`, on(m));
        this.eaten(m);
        return r ? this.use(m, r) : undefined;
      }
      case "recycle": {
        if ((m.count.recycle ?? 0) >= 3) return this.say("info", `${this.who(m)} non trova altro da riusare.`, on(m));
        const i = [...(b.spent ?? [])].reverse().map((x) => this.book.items[x.item]).find((x) => x?.remedy && ((x.remedy.hp && !x.remedy.revives && m.hp < m.max) || x.remedy.cures.some((s) => m.status[s])));
        if (!i) return this.say("info", `${this.who(m)} non trova nulla che gli serva.`, on(m));
        m.count.recycle = (m.count.recycle ?? 0) + 1;
        this.say("info", `${this.who(m)} recupera ${i.name} e lo usa ancora.`, on(m));
        return this.use(m, i.remedy!);
      }
      case "share_pain": {
        if (m.will < 1) return this.say("info", `${this.who(m)} non ha più Volontà: l'effetto non si attiva.`, on(m));
        m.will--;
        const n = Math.min(3, t.hp - 1);
        if (n <= 0) return;
        this.hurt(t, n, `${this.who(m)} condivide il dolore con ${this.who(t)}`, undefined, m);
        this.heal(m, n, HEAL_CAP);
        return;
      }
      case "revive":
        m.will = 0;
        t.hp = Math.min(t.max, 2);
        return this.say("heal", `${this.who(m)} dà tutta la sua Volontà: ${this.who(t)} riapre gli occhi.`, { ...on(t), n: t.hp });
      case "restore": {
        t.hp = t.max;
        t.status = {};
        this.say("heal", `${this.who(t)} torna in piena salute.`, { ...on(t), n: t.max });
        if (this.team(t).active.includes(t.id)) return;
        // It takes the place of who gave itself for it, with the actions that were left.
        const down = m.hp <= 0 || move.fx.effects.some((e) => e.op === "faint");
        this.swap(m, t.id, { keeps: true });
        if (down) {
          m.hp = 0;
          (b.falls ??= []).push({ mon: m.id, side: m.side, round: b.round });
          this.say("faint", `${this.who(m)} non può più lottare.`, on(m));
        }
        return;
      }
      default:
    }
  }
  /** The good a remedy does, whoever gave it. */
  private use(m: Mon, r: Remedy) {
    for (const s of r.cures) delete m.status[s];
    if (r.cures.length) this.say("heal", `${this.who(m)} sta meglio.`, { side: m.side, mon: m.id });
    const hp = r.hp === "all" ? m.max : r.hp === "doses" ? HEAL_CAP : r.hp;
    if (hp && !r.revives) this.heal(m, hp, HEAL_CAP);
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
    if (what === "spend") {
      if (!m.held || isStone(m.held)) return;
      this.say("info", `${this.who(m)} lancia ${this.book.items[m.held]?.name ?? "il suo strumento"}.`, { side: m.side, mon: m.id });
      if (this.book.items[m.held]?.berry) this.eaten(m);
      else {
        // It lies somewhere in the field: it comes back when the battle is over.
        m.lost = m.held;
        m.held = null;
      }
      return;
    }
    if (!t) return;
    if (what !== "eat" && (isStone(t.held) || isStone(m.held))) return this.say("info", "Una pietra come quella non cambia padrone durante una lotta.");
    if (t.held && what !== "eat" && t.side !== m.side && this.trait(t, "sticky")) return this.say("info", `${this.abilityName(t)}: lo strumento di ${this.who(t)} non si può togliere.`, { side: t.side, mon: t.id });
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
    if (who.origin) return this.say("info", `${this.who(who)} resta in campo.`, { side: who.side, mon: who.id });
    if (who !== by && who.max_form) return this.say("info", `${this.who(who)} è troppo grande per essere spostato.`, { side: who.side, mon: who.id });
    if (who !== by && this.blocked(who)) return this.say("info", `${this.who(who)} è bloccato e resta in campo.`, { side: who.side, mon: who.id });
    if (who !== by && who.hp <= 0) return;
    if (who !== by && this.trait(who, "rooted")) return this.say("info", `${this.abilityName(who)}: ${this.who(who)} non si lascia smuovere.`, { side: who.side, mon: who.id });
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
    if (old.marks.chased && old.hp > 0) {
      delete old.marks.chased;
      this.hurt(old, 2, `Il colpo raggiunge ${this.who(old)} mentre se ne va`);
      if (old.hp <= 0) return;
    }
    const decoy = o.keeps && old.decoy ? old.decoy : undefined;
    delete team.next[old.id];
    team.active = team.active.map((id) => (id === old.id ? to : id));
    if (this.b.last === old.id) this.b.last = to;
    this.say("info", `${team.name} richiama ${this.named(old)}.`, { side: old.side, mon: old.id, back: true });
    if (o.baton) Object.assign(m, { up: { ...old.up }, down: {} });
    if (old.wish) m.wish = old.wish;
    rest(old);
    this.withdrawn(old);
    if (decoy) m.decoy = decoy;
    this.enter(m, this.b.round + (o.fresh ? 1 : 0));
    this.watched(m);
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
    if (this.exists("disguise") && this.trait(m, "disguise")) {
      const others = Object.values(this.b.mons).filter((x) => x.team === m.team && x.id !== m.id && this.standing(x) && !this.team(x).active.includes(x.id));
      if (others.length && this.team(m).trainer) m.guise = others.at(-1)!.id;
    }
    if (this.exists("rivalry") && !m.human && m.sex === undefined) m.sex = m.side === 0 ? (([...m.id].reduce((n, c) => n + c.charCodeAt(0), 0) % 2) as 0 | 1) : (this.dice.pick(2) as 0 | 1);
    this.say("enter", `${this.who(m)} entra in campo.`, { side: m.side, mon: m.id });
  }

  /** Traps on the ground, and abilities that start on entering. */
  private entered(m: Mon) {
    if (this.is("irrigatori") && !m.human) m.types = ["acqua"];
    const boots = this.trait(m, "boots");
    if (this.is("mine") && !boots) this.hurt(m, 1, `Una trappola nascosta ferisce ${this.who(m)}`);
    if (m.hp <= 0 || m.human) return;
    const h = boots ? {} : this.b.sides[m.side].hazards;
    const grounded = !m.types.includes("volante") && !this.passives(m).some((p) => p.immune?.includes("terra"));
    if (h.punte && grounded) this.hurt(m, 1, `Le punte feriscono ${this.who(m)}`);
    if (h.rocce && m.hp > 0) this.hurt(m, Math.max(0, 1 + (effectiveness("roccia", m.types) ?? 0)), `Le rocce feriscono ${this.who(m)}`);
    if (h.fielepunte && grounded && m.hp > 0) this.afflict(m, this.lucky(1).hit ? "intossicazione" : "veleno", 0, null);
    if (h.rete && grounded && m.hp > 0) {
      m.down.destrezza = Math.max(1, m.down.destrezza ?? 0);
      this.say("status", `${this.who(m)}: Destrezza −1.`, { side: m.side, mon: m.id });
    }
    if (m.hp <= 0) return;
    if (this.trait(m, "void")) {
      const any = this.b.weather || this.b.terrain || this.b.field || this.b.sides.some((x) => Object.keys(x.hazards).length || Object.keys(x.screens).length);
      [this.b.weather, this.b.terrain] = [null, null];
      delete this.b.field;
      for (const x of this.b.sides) [x.hazards, x.screens] = [{}, {}];
      this.say("info", `${this.abilityName(m)}: ${any ? "ogni effetto in campo svanisce, e " : ""}finché ${this.who(m)} è qui nessun altro prende forma.`, { side: m.side, mon: m.id });
    }
    const a = m.ability ? this.book.abilities[m.ability] : null;
    if (a && !a.fx && m.side === 0) this.say("info", `L'abilità ${a.name} non è ancora automatica: «${a.effect}»`, { side: 0, only: 0 });
    for (const p of this.passives(m)) {
      const e = p.enter;
      if (!e) continue;
      if (e.self) {
        const n = e.self.fallen ? Math.min(3, this.fallen(m).length) : 1;
        const stats = e.self.better ? [...e.self.stats].sort((x, y) => this.value(m, y) - this.value(m, x)).slice(0, 1) : e.self.stats;
        if (n) this.boost(m, stats, e.self.by * n, m);
      }
      if (e.does) this.arrives(e.does, m);
      if (e.weather && this.setWeather(e.weather, SCENE, m)) {
        this.say("info", `${a?.name}: ${WEATHER_NAME[e.weather]}.`, { side: m.side, mon: m.id });
      }
      if (e.terrain && this.setTerrain(e.terrain, SCENE)) {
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

  // ---------- the advanced ways (powers.ts) ----------

  /** A move made from one it knows, put in the book under a name anyone can read back. */
  private made(id: string): BookMove | null {
    if (this.book.moves[id]) return this.book.moves[id]!;
    const base = this.book.moves[baseOf(id)];
    if (!base) return null;
    const blank = (text: string) => moveFx({ effect: text, damage: base.damage, category: base.category, power: base.power, accuracy: base.accuracy, name: "", type: base.type } as MoveEntry);
    const m = isMax(id) ? maxMove(base, blank) : zetaMove(base, this.mon(id.split(":")[1]!), blank);
    return (this.book.moves[id] = m);
  }

  /** How close it is to its trainer; only one of a team at the top, the others stay a step below. */
  bond(m: Mon): number {
    if (m.human || m.gap || m.origin || !this.team(m).trainer) return 0;
    const n = bondOf(m);
    if (!n) return 0;
    const near = (x: Mon) => x.happiness + x.loyalty;
    const mates = Object.values(this.b.mons).filter((x) => x.team === m.team && !x.human && !x.gap);
    const top = Math.max(...mates.map(bondOf));
    const first = mates.filter((x) => bondOf(x) === top).sort((x, y) => near(y) - near(x))[0]!;
    return n === top && first.id !== m.id ? n - 1 : n;
  }

  /** What it and its trainer can start now, besides its moves. `when`: on its own turn, or while something is coming. */
  private powers(m: Mon, when: "act" | "react" | "clash" = "act"): { id: string; text: string; power: true }[] {
    const t = this.team(m);
    if (m.human || !t.trainer) return [];
    const out: { id: string; text: string; power: true }[] = [];
    const add = (id: string, text: string) => out.push({ id, text, power: true });
    const g = t.gear;
    if (when === "act" && g?.mega && g.mega.left > 0 && m.held === MEGA_STONE && !m.mega && !m.max_form && m.final && m.will > 0 && m.grown) {
      for (const s of Object.values(this.book.megas ?? {})) if (s.stage === "mega" && s.num === m.num) add(`mega:${s.id}`, `Megaevoluzione: ${s.full_name}. 1 carica (ne restano ${g.mega.left}) e 1 Volontà`);
    }
    if (when === "act" && g?.max && !g.max.used && this.b.place?.arena && !m.acts && !m.used.length && !m.mega) add("max:", "Dynamax per 3 round: 6 PS in più e mosse Dynamax");
    if (g?.tera && !g.tera.used && m.held === TERA_CRYSTAL && m.will > 0) for (const x of TYPES) add(`tera:${x}`, `Teracristal ${label(x)}`);
    const bond = this.bond(m);
    const free = (n: number) => bond >= n && !m.count[`bond${n}`];
    if (free(1)) add("legame:1", "Legame 1: ritira tutti i dadi della prossima prova e tiene la migliore");
    if (when === "act" && free(2) && Object.keys(m.status).length) add("legame:2", "Legame 2: 5 dadi opportunità per liberarsi da ciò che lo affligge");
    if (when === "clash" && free(2)) add("legame:2:scontro", "Legame 2: se lo scontro riesce, colpisce con tutta la forza della mossa");
    if (when === "act" && free(3)) {
      add("legame:3", "Legame 3: la prossima mossa che va a segno ha 3 dadi di danno in più");
      add("legame:3:fiducia", "Legame 3: d'ora in poi la Volontà spesa per un successo torna, se la prova riesce con 3 in più");
    }
    if (when === "act" && free(4)) {
      add("legame:4", "Legame 4: d'ora in poi agisce per primo");
      if (this.human(m.team)) add("legame:4:fianco", "Legame 4: tu e lui fianco a fianco, dare ordini in campo non costa azioni");
    }
    if (when === "act" && free(5)) add("legame:5", "Legame 5: si trasforma. PS e Volontà pieni, niente problemi di stato, e a 0 PS resta in piedi fino a fine round");
    return out;
  }

  private empower(m: Mon, mode: string) {
    const [what, a, b] = mode.split(":") as [string, string, string | undefined];
    const g = this.team(m).gear;
    const on = { side: m.side, mon: m.id };
    const boss = this.team(m).name;
    if (what === "mega") {
      g!.mega!.left--;
      g!.mega!.spent++;
      m.will--;
      m.mega = { form: m.form!, hp: m.hp, will: m.will, status: structuredClone(m.status) };
      const was = this.who(m);
      this.become(m, a, { full: true, will: true, quiet: true });
      this.say("status", `La Pietrachiave di ${boss} risponde: ${was} megaevolve in ${m.species}! PS e Volontà tornano pieni.`, on);
    } else if (what === "tera") {
      g!.tera!.used = m.id;
      m.will--;
      m.tera = { type: a as PkType, was: [...m.types], first: true };
      m.types = [m.tera.type];
      const burst = this.book.moves.terascoppio ? ["terascoppio"] : [];
      m.moves = [...new Set([...m.moves, ...burst])];
      if (m.self) Object.assign(m.self, { types: [...m.types], moves: [...new Set([...m.self.moves, ...burst])] });
      this.say("status", `Una corona di cristallo avvolge ${this.who(m)}: ora è di tipo ${label(a)}, fino alla fine della lotta.`, on);
    } else if (what === "max") {
      g!.max!.used = m.id;
      // Those of the highest ranks take on the giant shape; which species can is left to the Narrator (p. 616).
      const giant = rankIndex(m.rank) >= rankIndex("asso");
      const plus = giant ? 12 : 6;
      const moves = [...m.moves];
      delete m.echo;
      m.charge = null;
      m.max_form = { until: this.b.round + 2, extra: plus, plus, giant, moves };
      m.max += plus;
      m.hp += plus;
      m.moves = [...new Set(moves.map((id) => this.made(maxId(this.book.moves[id]!))!))].filter((x, i, all) => all.findIndex((y) => y.name === "Dynabarriera") === i || x.name !== "Dynabarriera").map((x) => x.id);
      this.say("status", `${this.who(m)} cresce a dismisura: ${giant ? "Gigamax" : "Dynamax"}! ${plus} PS in più e mosse Dynamax per 3 round.`, on);
    } else {
      m.count[`bond${a}`] = 1;
      const say = (text: string) => this.say("status", `Il legame con ${boss}: ${text}`, on);
      if (a === "1") {
        m.redo = true;
        say(`${this.who(m)} ce la metterà tutta nella prossima prova.`);
      } else if (a === "2" && b) {
        m.marks.in_full = 1;
        say(`${this.who(m)} non si tirerà indietro nello scontro.`);
      } else if (a === "2") {
        const r = this.lucky(5);
        this.say("roll", `Il legame con ${boss}: ${this.who(m)} ${r.hit ? "si libera da tutto ciò che lo affliggeva" : "non riesce a liberarsi"}.`, { ...on, dice: r.rolled });
        if (r.hit) m.status = {};
      } else if (a === "3" && b) {
        m.trusts = true;
        say(`${this.who(m)} crede in ogni sua scelta.`);
      } else if (a === "3") {
        m.marks.spurred = SCENE;
        say(`${this.who(m)} metterà nel prossimo colpo tutto quello che ha.`);
      } else if (a === "4") {
        m.marks[b ? "!beside" : "!first"] = SCENE;
        say(b ? `${this.who(m)} e ${boss} lottano fianco a fianco.` : `${this.who(m)} sa già cosa gli verrà chiesto: d'ora in poi agisce per primo.`);
      } else {
        [m.hp, m.will, m.status] = [m.max, m.will_max, {}];
        m.marks["!bond5"] = SCENE;
        say(`${this.who(m)} si trasforma sotto gli occhi di tutti. È di nuovo al massimo delle forze.`);
      }
    }
  }

  /** The great moves its crystal makes of those it knows. */
  private zetas(m: Mon): Option[] {
    const z = this.team(m).gear?.zeta;
    const type = crystalOf(m.held);
    if (!z || !type || z.used || m.max_form || m.human || (!z.free && (m.will < 3 || z.will < 3))) return [];
    return m.moves.map((id) => this.book.moves[id]!).filter((x) => !isMade(x.id) && x.type === type && x.category !== "supporto" && !m.used.includes(x.id) && m.disabled !== x.id).map((x) => {
      const mine = this.made(zetaId(m.id, x.id))!;
      return { ...this.option(m, mine), power: true };
    });
  }
  private spendZeta(m: Mon, move: BookMove) {
    const z = this.team(m).gear!.zeta!;
    m.used.push(baseOf(move.id));
    z.used = m.id;
    this.say("info", `${this.team(m).name} e ${this.who(m)} si muovono come una cosa sola: il cristallo si accende.`, { side: m.side, mon: m.id });
    if (z.free) return;
    m.will -= 3;
    z.will -= 3;
    z.paid = 3;
    this.say("info", `La seconda Mossa Z del giorno costa 3 Volontà a entrambi.`, { side: m.side, mon: m.id });
  }
  /** Will well spent comes back, for whoever trusts that much. */
  private trusted(m: Mon, over: number) {
    if (!m.trusts || over < 3 || m.will >= m.will_max) return;
    m.will++;
    this.say("info", `La fiducia è ripagata: ${this.who(m)} recupera 1 Volontà.`, { side: m.side, mon: m.id });
  }
  /** What the great moves add, besides what any move could. */
  private strongly(m: Mon, move: BookMove) {
    const { cheers, zeta } = move.fx;
    if (cheers) for (const x of [m, ...this.friends(m)]) if (x.hp > 0) this.boost(x, [cheers], 1, m);
    if (zeta === "no_screens" && Object.keys(this.b.sides[other(m.side)].screens).length) {
      this.b.sides[other(m.side)].screens = {};
      this.say("info", "Le barriere davanti agli avversari vanno in frantumi.");
    }
    if (zeta === "no_terrain" && this.b.terrain) {
      this.b.terrain = null;
      this.say("info", "Il terreno torna normale.");
    }
  }
  /** At the start of a round: what goes on has its cost, and what has run out ends. */
  private powered() {
    for (const m of Object.values(this.b.mons)) {
      if (m.max_form && this.b.round > m.max_form.until) {
        shrink(m);
        this.say("status", `${this.who(m)} torna della sua misura.`, { side: m.side, mon: m.id });
      }
      if (!m.mega || m.hp <= 0 || !this.team(m).active.includes(m.id)) continue;
      const g = this.team(m).gear?.mega;
      if (g && g.left > 0) {
        g.left--;
        g.spent++;
      } else this.unmega(m);
    }
  }
  private unmega(m: Mon, quiet = false) {
    const was = m.mega!;
    const down = m.hp <= 0 || !!was.fell;
    delete m.mega;
    this.become(m, was.form, { quiet: true });
    Object.assign(m, { hp: down ? 0 : Math.min(was.hp, m.max), will: Math.min(was.will, m.will_max), status: down ? {} : was.status });
    if (!quiet) this.say("status", `La Pietrachiave è spenta: ${this.who(m)} torna com'era.`, { side: m.side, mon: m.id });
  }

  // ---------- the end of a round ----------

  /** What an ability does as soon as its owner is in. */
  private arrives(what: NonNullable<NonNullable<Passive["enter"]>["does"]>, m: Mon) {
    const foes = this.foes(m).filter((x) => x.hp > 0 && !x.human);
    const friends = this.friends(m).filter((x) => x.hp > 0 && !x.human);
    const said = (text: string) => this.say("info", `${this.abilityName(m)}: ${text}.`, { side: m.side, mon: m.id });
    if (what === "scan") {
      const seen = foes.filter((x) => x.held);
      for (const x of seen) said(`${this.who(x)} tiene ${this.book.items[x.held!]?.name ?? "uno strumento"}`);
      if (!m.held && seen[0]) this.item("steal", m, seen[0]);
    } else if (what === "clear_screens") {
      if (!this.b.sides.some((x) => Object.keys(x.screens).length)) return;
      for (const x of this.b.sides) x.screens = {};
      said("ogni campo di forza svanisce");
    } else if (what === "calm") {
      for (const x of friends) [x.up, x.down] = [{}, {}];
      if (friends.length) said("gli attributi dei compagni tornano normali");
    } else if (what === "copy_ups") {
      const from = friends.find((x) => Object.values(x.up).some((n) => n > 0));
      if (!from) return;
      for (const [k, n] of Object.entries(from.up) as [Stat, number][]) m.up[k] = Math.max(m.up[k] ?? 0, n);
      said(`${this.who(m)} copia gli aumenti di ${this.who(from)}`);
    } else if (what === "host") {
      const hurt = friends.filter((x) => x.hp < x.max).sort((x, y) => x.hp / x.max - y.hp / y.max)[0];
      if (!hurt || m.will < 1) return;
      m.will--;
      said(`${this.who(m)} accoglie ${this.who(hurt)}`);
      this.heal(hurt, 3, HEAL_CAP);
    } else if (what === "trace") {
      const some = foes.filter((x) => x.ability && x.ability !== m.ability && !/esclusiv/i.test(this.book.abilities[x.ability]?.effect ?? ""));
      if (!some.length) return;
      const from = some[this.dice.pick(some.length)]!;
      keep(m);
      said(`${this.who(m)} copia ${this.abilityName(from)} da ${this.who(from)}`);
      m.ability = from.ability;
    } else if (foes[0]) {
      const move = Object.values(this.book.moves)[0]!;
      this.special("transform", m, foes[0], move);
      m.moves = [...foes[0].moves];
    }
  }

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
      if (!over() && this.trait(m, "poison_heals") && (m.status.veleno || m.status.intossicazione)) {
        this.heal(m, 1, HEAL_CAP);
        m.count.antidote = (m.count.antidote ?? 0) + 1;
        if (m.count.antidote >= 3) {
          m.count.antidote = 0;
          delete m.status.veleno;
          delete m.status.intossicazione;
          this.say("heal", `${this.who(m)} ha assorbito tutto il veleno.`, { side: m.side, mon: m.id });
        }
      }
      if (!over() && m.status.veleno && !this.trait(m, "poison_heals")) this.hurt(m, 2, `Il veleno ferisce ${this.who(m)}`);
      if (!over() && m.status.intossicazione && !this.trait(m, "poison_heals")) {
        this.hurt(m, m.status.intossicazione.n, `L'intossicazione ferisce ${this.who(m)}`);
        if (m.status.intossicazione) m.status.intossicazione.n++;
      }
      if (!over() && m.marks.trap) {
        const r = this.dice.dice(m.trap?.dice ?? 2);
        const n = r.filter((x) => x >= 4).length;
        const eff = m.trap?.type ? (effectiveness(m.trap.type, m.types) ?? -9) : 0;
        this.hurt(m, eff <= -9 ? 0 : Math.max(0, Math.max(1, n) + (eff > 0 && !n ? 0 : eff)), `La morsa ferisce ${this.who(m)}`, r);
      }
      if (!over() && m.marks.leech) {
        const r = this.dice.dice(2);
        const n = Math.min(m.hp, Math.max(1, r.filter((x) => x >= 4).length));
        this.hurt(m, n, `I semi prosciugano ${this.who(m)}`, r);
        const foe = this.foeOf(m);
        if (foe && foe.hp > 0 && !b.over) this.heal(foe, n, HEAL_CAP);
      }
      if (!over() && m.marks.sapped) {
        const r = this.dice.dice(2);
        const n = Math.min(m.hp, Math.max(1, r.filter((x) => x >= 4).length));
        this.hurt(m, n, `I germogli prosciugano ${this.who(m)}`, r);
        const foe = this.foes(m)[0];
        if (foe && foe.hp > 0 && !b.over) this.heal(foe, n, HEAL_CAP);
      }
      if (!over() && b.field?.braci && this.against(m, m, { ...this.book.moves[SCUFFLE]!, type: "terra", fx: { ...this.book.moves[SCUFFLE]!.fx, neutral: false } }) !== null) {
        const r = this.dice.dice(2);
        const eff = effectiveness("fuoco", m.types) ?? 0;
        const n = r.filter((x) => x >= 4).length;
        this.hurt(m, Math.max(0, Math.max(1, n) + (eff > 0 && !n ? 0 : eff)), `Le braci scottano ${this.who(m)}`, r);
      }
      if (!over() && m.rancor) {
        const r = this.dice.dice(Math.max(1, m.loyalty));
        const n = r.filter((x) => x >= 4).length;
        const need = m.rancor++;
        this.say("roll", `${this.who(m)} resiste al rancore. Lealtà: ${plural(n, "successo", "successi")} su ${need}.`, { dice: r, side: m.side, mon: m.id });
        if (n < need) {
          m.hp = 0;
          this.faint(m);
        }
      }
      if (!over() && m.perish && --m.perish <= 0) {
        this.say("info", `Per ${this.who(m)} il canto è finito.`, { side: m.side, mon: m.id });
        m.hp = 0;
        this.faint(m);
      }
      if (!over() && m.status.sonno && this.everyone().some((x) => x.id !== m.id && this.trait(x, "nightmares"))) this.hurt(m, 1, `Un brutto sogno tormenta ${this.who(m)}`);
      for (const p of this.passives(m)) if (!over() && p.ails && !m.status[p.ails] && !m.status.intossicazione && !this.passives(m).some((x) => x.immune_status === "tutti" || x.immune_status?.includes(p.ails!))) this.afflict(m, p.ails, 1, null);
      if (!over() && this.trait(m, "nurse")) for (const x of this.friends(m)) {
        const ill = (Object.keys(x.status) as Status[]).filter((k) => k !== "tentennamento");
        if (!ill.length || !this.lucky(3).hit) continue;
        delete x.status[ill[this.dice.pick(ill.length)]!];
        this.say("heal", `${this.abilityName(m)}: ${this.who(x)} guarisce.`, { side: x.side, mon: x.id });
      }
      if (!over()) this.trials(m);
      if (!over()) this.changes(m);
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
        if (e.hp && e.hp < 0) this.hurt(m, -e.hp, `${(m.held && this.book.items[m.held]?.fx === p ? this.book.items[m.held]?.name : null) ?? this.abilityName(m)} ferisce ${this.who(m)}`);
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
    for (const m of this.everyone()) if (m.stands && !b.over) {
      delete m.stands;
      delete m.marks["!bond5"];
      m.hp = 0;
      this.faint(m);
    }
    if (b.over) return;
    const tick = (o: Record<string, number | undefined>) => {
      for (const [k, n] of Object.entries(o)) if (n !== undefined && n < SCENE) {
        if (n <= 1) delete o[k];
        else o[k] = n - 1;
      }
    };
    for (const s of b.sides) tick(s.screens as Record<string, number>);
    tick(b.mute as Record<string, number>);
    if (b.field) tick(b.field as Record<string, number>);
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
    for (const m of this.everyone()) if (m.snare && !b.over) this.puppet(m);
    if (b.over) return;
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
          this.say("info", `${team.name} richiama ${this.named(m)}.`, { side: team.side });
          if (m.marks.chased) {
            this.hurt(m, 2, `Il colpo raggiunge ${this.who(m)} mentre se ne va`);
            if (b.over) return;
          }
          const wish = m.wish;
          rest(m);
          this.withdrawn(m);
          const n = this.mon(to);
          n.wish = wish;
          this.enter(n, b.round + 1);
          this.watched(n);
          this.initiative(n);
          this.entered(n);
        }
      }
    }
  }

  /** The race at the end of the round: a trainer runs for the whole team, a wild one for itself. */
  private runAway(i: number, m: Mon) {
    const team = this.b.teams[i]!;
    if (m.marks.chased) {
      delete m.marks.chased;
      this.hurt(m, 2, `Il colpo raggiunge ${this.who(m)} mentre scappa`);
      if (this.b.over || m.hp <= 0) return;
    }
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
