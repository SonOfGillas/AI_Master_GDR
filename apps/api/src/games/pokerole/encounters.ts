import type { Pokemon, Trainer } from "./rules";
import { moveDice, pokemonStats, rankIndex, trainerStats, label, SOCIAL, TRAINER_ATTRIBUTES, TRAINER_SKILLS, POKEMON_SKILLS, ATTRIBUTES } from "./rules";
import type { MoveEntry, SpeciesEntry } from "./data";
import { RANKS, type PokeroleSettings, type Rank } from "./settings";

// What the story asks of the rules outside a battle (rulebook pp. 51–53 and 604–610): dice of a check, who is
// met where, how strong, what a won battle is worth. Pure code.

export const PLACES = ["citta", "pianura", "foresta", "montagna", "grotta", "deserto", "vulcano", "acqua", "ghiaccio"] as const;
export type Habitat = (typeof PLACES)[number];
const LIVES: Record<Habitat, string[]> = {
  citta: ["normale", "elettro", "volante", "buio", "veleno", "psico"],
  pianura: ["normale", "volante", "erba", "coleottero"],
  foresta: ["erba", "coleottero", "veleno", "normale"],
  montagna: ["roccia", "acciaio", "lotta", "volante"],
  grotta: ["roccia", "terra", "acciaio", "veleno", "buio"],
  deserto: ["terra", "roccia", "fuoco"],
  vulcano: ["fuoco", "terra", "drago"],
  acqua: ["acqua"],
  ghiaccio: ["ghiaccio", "acqua"],
};
/** The types met in a place; at night, in the wild, ghosts and fairies too. */
export const typesOf = (h: Habitat, night: boolean) => [...LIVES[h], ...(night && h !== "acqua" && h !== "vulcano" ? ["spettro", "folletto"] : [])];

export const LEVELS = ["facile", "normale", "impegnativo", "difficile", "estremo"] as const;
export type Level = (typeof LEVELS)[number];
const STEP: Record<Level, number> = { facile: -1, normale: 0, impegnativo: 0, difficile: 1, estremo: 2 };

/** The rank of who is met, from the strongest of the team that can still stand. A story never throws a Champion at beginners. */
export function foeRank(team: Pick<Pokemon, "rank" | "hp">[], level: Level): Rank {
  const able = team.filter((p) => p.hp > 0);
  const best = Math.max(0, ...(able.length ? able : team).map((p) => rankIndex(p.rank)));
  return RANKS[Math.min(RANKS.length - 1, Math.max(0, best + STEP[level]))]!;
}
/**
 * For players who fight together: from the one with the least strong team, so that nobody is there only to fall.
 * A pack that outnumbers them is of weaker ones: the numbers are already the hard part.
 */
export function groupRank(teams: Pick<Pokemon, "rank" | "hp">[][], level: Level, outnumbered = false): Rank {
  const least = Math.min(...teams.map((t) => rankIndex(foeRank(t, level))));
  return RANKS[Math.max(0, least - (outnumbered ? 1 : 0))]!;
}
/** How many the other trainer has: about as many as the player can send in; a hard one brings one more. */
export function foeCount(able: number, asked: number, level: Level): number {
  const most = Math.max(1, able + (rankLevel(level) >= 2 ? 1 : 0));
  return Math.min(6, Math.max(1, Math.min(asked, most)));
}
/**
 * A pack in the wild. The rulebook goes by numbers: fewer than the players is easy, as many is even, more is hard
 * (p. 70). Ours are of a lower rank when they are more (`groupRank`): one more than the players when it is easy,
 * twice as many otherwise, one on top when it is demanding. The hard ones are as strong as the team: few are enough.
 */
export function hordeCount(players: number, able: number, asked: number, level: Level): number {
  const most = Math.min(6, level === "facile" || rankLevel(level) > 2 ? players + 1 : players * 2 + (level === "impegnativo" ? 1 : 0), able + 1 + (rankLevel(level) >= 2 ? 1 : 0));
  return Math.max(1, Math.min(asked, most));
}
/**
 * Three players or more: how many are in front of them. How strong they are is decided when the battle starts, on who
 * goes in (balance.ts). A trainer has those the Master says, even one alone. null: fewer players, the usual rules.
 */
export function crowd(players: number, asked: number, level: Level, trainer: boolean): number | null {
  if (players < 3) return null;
  const cap = (n: number) => Math.min(6, Math.max(1, n));
  if (trainer || asked < 2) return cap(asked);
  return cap(level === "facile" ? Math.min(asked, players + 1) : level === "normale" ? Math.min(asked, players) : level === "difficile" ? Math.ceil(players * 1.5) : level === "impegnativo" ? players + 1 : players);
}
const rankLevel = (l: Level) => LEVELS.indexOf(l);

/** Money of a won battle. The rulebook gives no figures: ours, so that a couple of wins pay for a good Ball. */
export const prizeMoney = (rank: Rank, size: number) => 150 * (rankIndex(rank) + 1) * size;

/** Training points of a battle (p. 111) for one Pokémon that fought at least a round. */
export function trainingPoints(o: { mine: Rank; strongest: Rank; foes: number; won: boolean; lost: boolean; standing: boolean }): number {
  if (!o.won && !o.lost) return 0;
  const gap = rankIndex(o.strongest) - rankIndex(o.mine);
  return Math.max(0, Math.min(3, gap + 1)) + (o.won ? (o.standing ? 2 : 1) : 1) + (o.foes > 1 ? 2 : 0);
}

// ---------- checks ----------

export const CHECK_ATTRIBUTES = [...ATTRIBUTES, ...SOCIAL] as const;
export const CHECK_SKILLS = [...new Set([...Object.values(TRAINER_SKILLS).flat(), ...Object.values(POKEMON_SKILLS).flat()])] as string[];
const dices = (r: Rank) => (rankIndex(r) >= rankIndex("maestro") ? 2 : 0);

/** "Vitalità" and "vitalita" are the same. */
export const keyOf = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z]+/g, "");

export interface Check { dice: number; minus: number; label: string }

/** What pain takes away from a roll (p. 66): nothing from those made with Vitality or Will. */
const painOf = (hp: number, max: number, attribute: string) => (attribute === "vitalita" ? 0 : hp <= 1 && max > 1 ? 3 : hp <= Math.floor(max / 2) ? 1 : 0);
/** A roll of Will alone (p. 28): to hold out against fear, anger, sorrow, temptation. */
const willCheck = (will: number): Check => ({ dice: will, minus: 0, label: "Volontà" });

export function trainerCheck(t: Trainer, attribute: string, skill: string, settings: PokeroleSettings): Check | null {
  const st = trainerStats(t, settings);
  if (attribute === "volonta") return willCheck(st.will);
  const a = (TRAINER_ATTRIBUTES as readonly string[]).includes(attribute) ? st.attributes[attribute]! : (SOCIAL as readonly string[]).includes(attribute) ? st.social[attribute]! : null;
  if (a === null || !(skill in st.skills)) return null;
  return { dice: a + st.skills[skill]! + dices(t.rank), minus: painOf(t.hp, st.hp, attribute), label: `${label(attribute)} + ${label(skill)}` };
}

/** A move used out of a battle, with the dice it has in one; null = its dice are not a plain sum. */
export function moveCheck(p: Pokemon, s: SpeciesEntry, m: MoveEntry, low: number, settings: PokeroleSettings): Check | null {
  if (p.hp <= 0) return null;
  const st = pokemonStats(p, s, settings);
  const { accuracy } = moveDice(m, st, p.rank, s.types);
  return accuracy === null ? null : { dice: accuracy, minus: painOf(p.hp, st.hp, m.accuracy.traits?.[0] ?? "") + low, label: `${m.name} (${m.accuracy.text})` };
}

/** A hurt Pokémon does worse outside a battle too. */
export function pokemonCheck(p: Pokemon, s: SpeciesEntry, attribute: string, skill: string, settings: PokeroleSettings): Check | null {
  if (p.hp <= 0) return null;
  const st = pokemonStats(p, s, settings);
  if (attribute === "volonta") return willCheck(st.will);
  const a = st.attributes[attribute] ?? st.social[attribute];
  if (a === undefined || !(skill in st.skills)) return null;
  return { dice: a + st.skills[skill]! + dices(p.rank), minus: painOf(p.hp, st.hp, attribute), label: `${label(attribute)} + ${label(skill)}` };
}

export type Outcome = "critico" | "riuscito" | "fallito" | "disastro";
/** Three short is a disaster (p. 52); two more than needed is worth something extra (ours, to reward a great roll). */
export const outcomeOf = (net: number, need: number): Outcome => (net >= need + 2 ? "critico" : net >= need ? "riuscito" : need - net >= 3 ? "disastro" : "fallito");
export const OUTCOME: Record<Outcome, string> = { critico: "riuscito alla grande", riuscito: "riuscito", fallito: "fallito", disastro: "fallito in modo disastroso" };
