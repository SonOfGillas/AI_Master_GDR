import type { MoveEntry, SpeciesEntry } from "./data";
import { pokemonCheck, trainerCheck } from "./encounters";
import { label, RANK_POINTS, rankIndex, type Pokemon, type Trainer } from "./rules";
import type { PokeroleSettings, Rank } from "./settings";

// Beauty contests (docs/PIANO_POKEROLE.md, chapter 17). The rulebook names them and gives no rules: these are ours,
// on its dice. The server runs a contest whole, without any call to the model; the Master tells it afterwards.

/** One for each social attribute. */
export const CATEGORIES = ["grinta", "classe", "bellezza", "grazia", "acume"] as const;
export type Category = (typeof CATEGORIES)[number];
export const PHASES = ["Presentazione", "Esibizione", "Gran finale"] as const;
/** What the jury likes to see: a move of these types is worth two dice more. */
const LIKED: Record<Category, readonly string[]> = {
  grinta: ["lotta", "roccia", "terra", "acciaio"], classe: ["drago", "elettro", "fuoco", "buio"], bellezza: ["acqua", "ghiaccio", "volante", "erba"],
  grazia: ["folletto", "normale", "coleottero"], acume: ["psico", "spettro", "veleno"],
};
export const liked = (c: Category): readonly string[] => LIKED[c];
export const likedText = (c: Category) => LIKED[c].map(label).join(", ");
/** What each may show with: the Pokémon in the first phase, the trainer in the last. */
export const SHOWS = { pokemon: ["esibire", "fascino", "etichetta"], trainer: ["esibire", "empatia", "etichetta"] } as const;
/** A daring number: from this many successes on it is worth two more, below it nothing. */
export const DARING = 3;
const MAX_RIVALS = 3;
/** Who competes when the story has named nobody. */
const NAMES = ["Nives", "Tullio", "Orietta", "Fosco", "Delfina", "Egidio", "Morena", "Ippolito"];
/** What one who trains for contests has at that rank: half of the social points and most of the skill on what counts. */
const rivalDice = (rank: Rank) => 1 + Math.min(4, Math.ceil(RANK_POINTS[rank].social / 2)) + Math.ceil(RANK_POINTS[rank].skill_limit * 0.7);

interface Mark { rolled: number[]; score: number; what: string }
export interface Entry { pokemon: string; name: string; marks: Mark[]; out?: boolean }
export interface Contest {
  id: string; name: string; category: Category; rank: Rank; party: string[];
  entries: Record<string, Entry>;
  /** Rolled when it opens; the page sees them one phase at a time. */
  rivals: { name: string; mon: string; marks: number[] }[];
}

const net = (dice: number[]) => dice.filter((x) => x >= 4).length;
const roll = (n: number, rng: () => number) => Array.from({ length: Math.max(1, n) }, () => 1 + Math.floor(rng() * 6));

export function openContest(o: { id: string; name: string; category: Category; rank: Rank; party: string[]; rivals: { name?: string; mon: string }[] }, rng: () => number): Contest {
  const dice = rivalDice(o.rank);
  const from = Math.floor(rng() * NAMES.length);
  const rivals = o.rivals.slice(0, Math.max(1, Math.min(MAX_RIVALS, 4 - o.party.length))).map((r, i) => ({ name: r.name ?? NAMES[(from + i) % NAMES.length]!, mon: r.mon, marks: PHASES.map((_, phase) => net(roll(dice + (phase === 1 ? 1 : 0), rng))) }));
  return { id: o.id, name: o.name, category: o.category, rank: o.rank, party: o.party, entries: {}, rivals };
}

export interface Showing { skill?: string; move?: string; daring?: boolean }
/** The dice of a phase; null = that cannot be done there. */
export function showDice(c: Contest, phase: number, show: Showing, o: { pokemon: Pokemon; species: SpeciesEntry; trainer: Trainer; moves: Record<string, MoveEntry>; settings: PokeroleSettings }): { dice: number; minus: number; what: string } | null {
  if (phase === 1) {
    const m = show.move && o.pokemon.moves.includes(show.move) ? o.moves[show.move] : undefined;
    const base = m && pokemonCheck(o.pokemon, o.species, c.category, "esibire", o.settings);
    return base ? { ...base, dice: base.dice + (LIKED[c.category].includes(m!.type) ? 2 : 0), what: m!.name } : null;
  }
  const allowed: readonly string[] = phase ? SHOWS.trainer : SHOWS.pokemon;
  if (!show.skill || !allowed.includes(show.skill)) return null;
  const base = phase ? trainerCheck(o.trainer, c.category, show.skill, o.settings) : pokemonCheck(o.pokemon, o.species, c.category, show.skill, o.settings);
  // In the last phase the two move together: how well they get on is seen.
  const bond = phase ? Math.floor((o.pokemon.happiness + o.pokemon.loyalty) / 3) : 0;
  return base && { ...base, dice: base.dice + bond, what: label(show.skill) };
}

export function perform(d: { dice: number; minus: number; what: string }, o: { fate: boolean; daring: boolean }, rng: () => number): Mark {
  const rolled = roll(d.dice, rng);
  const n = Math.max(0, net(rolled) - d.minus) + (o.fate ? 1 : 0);
  return { rolled, score: !o.daring ? n : n >= DARING ? n + 2 : 0, what: o.daring ? `${d.what}, con un numero rischioso` : d.what };
}

export const finished = (e: Entry) => !!e.out || e.marks.length >= PHASES.length;
/** Over when everybody invited has done their part, or has said no. */
export const contestOver = (c: Contest) => c.party.every((id) => c.entries[id] && finished(c.entries[id])) && Object.values(c.entries).some((e) => !e.out);

export interface Rank3 { id: string | null; name: string; mon: string; score: number; place: number }
/** Best first. On equal terms the last phase counts, then a player comes before the others. */
export function ranking(c: Contest, names: Record<string, string>): Rank3[] {
  const rows = [
    ...Object.entries(c.entries).filter(([, e]) => !e.out).map(([id, e]) => ({ id: id as string | null, name: names[id] ?? "", mon: e.name, marks: e.marks.map((m) => m.score) })),
    ...c.rivals.map((r) => ({ id: null, name: r.name, mon: r.mon, marks: r.marks })),
  ].map((r) => ({ ...r, score: r.marks.reduce((a, b) => a + b, 0) }));
  rows.sort((a, b) => b.score - a.score || (b.marks[2] ?? 0) - (a.marks[2] ?? 0) || Number(b.id !== null) - Number(a.id !== null));
  return rows.map(({ marks: _, ...r }, i) => ({ ...r, place: i + 1 }));
}
export const purse = (place: number, rank: Rank) => (place === 1 ? 300 : place === 2 ? 100 : 0) * (rankIndex(rank) + 1);

/** For the page: one's own marks and, of the others, only the phases one has already done. */
export function contestView(c: Contest, who: string | null, names: Record<string, string>) {
  const mine = who ? c.entries[who] : undefined;
  const seen = mine ? (mine.out ? PHASES.length : mine.marks.length) : who && c.party.includes(who) ? 0 : Math.max(0, ...Object.values(c.entries).map((e) => e.marks.length));
  return {
    id: c.id, name: c.name, category: c.category, liked: likedText(c.category), rank: c.rank, phases: PHASES, invited: !!who && c.party.includes(who),
    mine: mine ? { pokemon: mine.pokemon, name: mine.name, out: !!mine.out, marks: mine.marks } : null,
    board: [
      ...Object.entries(c.entries).filter(([, e]) => !e.out).map(([id, e]) => ({ name: names[id] ?? "", mon: e.name, me: id === who, scores: e.marks.map((m) => m.score) })),
      ...c.rivals.map((r) => ({ name: r.name, mon: r.mon, me: false, scores: r.marks.slice(0, seen) })),
    ],
    waiting: c.party.filter((id) => !c.entries[id] || !finished(c.entries[id])).map((id) => names[id] ?? ""),
  };
}
