import { shown } from "./outside";
import { z } from "zod";

import { newId } from "../../auth";
import type { Kind, PokeroleData } from "./data";
import { SCRIPT_MAX } from "./direction";
import type { Face } from "./people";
import { sections } from "./archive";
import { abilityOf, buildPokemon, knownMoves, PokemonDraft, pokemonProblems, pokemonStats, START_MONEY, TEAM_SIZE, TrainerDraft, trainerProblems, trainerStats, type Pokemon, type Trainer } from "./rules";
import { RANKS, type PokeroleSettings, type Rank } from "./settings";
import { dosesOf, pocketOf, type Dex, type Pack } from "./table";

// Adventures and ready-made characters of a game (docs/PIANO_POKEROLE.md, chapter 18): prepared once by the admin,
// used by any match. Their texts live only here, in the game's own storage: never in the repository. Players see
// the title, the introduction and the characters; notes and script are the Master's.

const Line = (n: number) => z.string().trim().max(n);
export const AdventureBody = z.object({
  title: Line(120).min(1),
  /** What the players may read before choosing a character. */
  intro: Line(2_000).default(""),
  /** How the Master should lead it. */
  notes: Line(3_000).default(""),
  /** The adventure itself. */
  script: Line(SCRIPT_MAX).default(""),
}).strict();
export type Adventure = z.infer<typeof AdventureBody> & { id: string };

const Count = z.number().int().min(0).max(5);
/** With only the species, or little more, the server gives it its points and moves for the rank. */
const Mon = PokemonDraft.extend({
  nature: PokemonDraft.shape.nature.optional(), attributes: PokemonDraft.shape.attributes.default({}), social: PokemonDraft.shape.social.default({}), skills: PokemonDraft.shape.skills.default({}), moves: PokemonDraft.shape.moves.default([]),
  rank: z.enum(RANKS).optional(), held: Line(80).nullable().default(null), ability: Line(80).nullable().default(null), happiness: Count.default(2), loyalty: Count.default(2),
});
export const PremadeBody = z.object({
  /** null: for every match of the game. */
  adventure: Line(80).nullable().default(null),
  /** One line for who is choosing. */
  blurb: Line(400).default(""),
  trainer: TrainerDraft.extend({ rank: z.enum(RANKS).optional(), money: z.number().int().min(0).max(1_000_000).default(START_MONEY), badges: z.array(Line(80).min(1)).max(8).default([]) }),
  team: z.array(Mon).min(1).max(TEAM_SIZE), box: z.array(Mon).max(30).default([]),
  bag: z.array(z.object({ item: Line(80).min(1), qty: z.number().int().min(1).max(99).default(1) })).max(60).default([]),
  face: Line(60).nullable().default(null),
}).strict();
export type PremadeInput = z.infer<typeof PremadeBody>;
type Built = PokemonDraft & Omit<z.infer<typeof Mon>, keyof PokemonDraft> & { rank: Rank };
type Stored = Omit<PremadeInput, "trainer" | "team" | "box"> & {
  trainer: PremadeInput["trainer"] & { rank: Rank }; team: Built[]; box: Built[]; warnings: string[];
};

export class PokeroleAdventures {
  constructor(private sql: SqlStorage, private data: PokeroleData, private face: (key: string) => Face | null) {}

  // ---------- adventures ----------

  private rows<T>(table: "pk_adventures" | "pk_premades"): (T & { id: string })[] {
    return this.sql.exec<{ id: string; data_json: string }>(`SELECT id, data_json FROM ${table} ORDER BY created_at, rowid`).toArray().map((r) => ({ ...(JSON.parse(r.data_json) as T), id: r.id }));
  }
  private save(table: "pk_adventures" | "pk_premades", id: string | null, data: unknown): string | null {
    const at = new Date().toISOString();
    if (id === null) {
      const made = newId();
      this.sql.exec(`INSERT INTO ${table} (id, data_json, created_at, updated_at) VALUES (?, ?, ?, ?)`, made, JSON.stringify(data), at, at);
      return made;
    }
    return this.sql.exec(`UPDATE ${table} SET data_json = ?, updated_at = ? WHERE id = ? RETURNING id`, JSON.stringify(data), at, id).toArray().length ? id : null;
  }
  /** For the admin: of the script, how long it is and how many sections the Master will find in it. */
  list() {
    return { adventures: this.rows<Adventure>("pk_adventures").map(({ script, ...a }) => ({ ...a, script: script.length, sections: script ? sections(script).length : 0 })), premades: this.cards(null) };
  }
  adventure(id: string): Adventure | null {
    return this.rows<Adventure>("pk_adventures").find((a) => a.id === id) ?? null;
  }
  putAdventure(id: string | null, a: z.infer<typeof AdventureBody>): string | null {
    return this.save("pk_adventures", id, a);
  }
  /** Its characters stay, for every match. */
  dropAdventure(id: string): boolean {
    if (!this.sql.exec("DELETE FROM pk_adventures WHERE id = ? RETURNING id", id).toArray().length) return false;
    for (const { id: who, ...p } of this.rows<Stored>("pk_premades")) if (p.adventure === id) this.save("pk_premades", who, { ...p, adventure: null });
    return true;
  }

  // ---------- characters ----------

  private dex(ids: Partial<Record<Kind, string[]>>): Dex {
    return JSON.parse(this.data.pick(ids)) as Dex;
  }
  premade(id: string): (Stored & { id: string }) | null {
    return this.rows<Stored>("pk_premades").find((p) => p.id === id) ?? null;
  }
  dropPremade(id: string): boolean {
    return this.sql.exec("DELETE FROM pk_premades WHERE id = ? RETURNING id", id).toArray().length > 0;
  }

  /**
   * Species, moves, items and abilities may be given by name. What does not exist is refused; what the rules of
   * creation would not allow is only pointed out: a character of a story may well be past them.
   */
  putPremade(id: string | null, x: PremadeInput, rank: Rank, rng: () => number = Math.random): { id: string; warnings: string[] } | { error: string } | null {
    const lost: string[] = [];
    const real = (kind: Kind, name: string) => {
      const found = this.data.entry(kind, name) ? name : this.data.named(kind, name);
      if (!found) lost.push(name);
      return found ?? name;
    };
    if (x.adventure && !this.adventure(x.adventure)) return { error: "questa avventura non esiste" };
    if (x.face && !this.face(x.face)) return { error: "questo volto non esiste" };
    const own = x.trainer.rank ?? rank;
    const mon = (m: PremadeInput["team"][number]) => ({ ...m, rank: m.rank ?? own, species: real("species", m.species), moves: [...new Set(m.moves.map((v) => real("moves", v)))], held: m.held && real("items", m.held), ability: m.ability && real("abilities", m.ability) });
    const given = [x.team.map(mon), x.box.map(mon)] as const;
    const bag = x.bag.map((b) => ({ ...b, item: real("items", b.item) }));
    if (lost.length) return { error: `non trovo tra i dati di gioco: ${[...new Set(lost)].join(", ")}` };
    const { species } = this.dex({ species: given.flat().map((m) => m.species) });
    const whole = (m: (typeof given)[0][number]): Built => {
      const s = species[m.species]!;
      const bare = !m.moves.length && !Object.keys(m.attributes).length && !Object.keys(m.skills).length;
      const made = bare || !m.nature ? buildPokemon(s, this.dex({ moves: knownMoves(s, m.rank) }).moves, m.rank, rng) : null;
      return { ...m, nature: m.nature ?? made!.nature, ...(bare ? { attributes: made!.attributes, social: made!.social, skills: made!.skills, moves: made!.moves } : {}) };
    };
    const [team, box] = [given[0].map(whole), given[1].map(whole)];
    const warnings = [
      ...trainerProblems(x.trainer, own),
      ...[...team, ...box].flatMap((m) => pokemonProblems(m, species[m.species]!, m.rank).map((w) => `${m.nickname || species[m.species]!.full_name}: ${w}`)),
      ...[...team, ...box].filter((m) => m.ability && !species[m.species]!.abilities.includes(m.ability)).map((m) => `${m.nickname || species[m.species]!.full_name}: la sua specie non ha questa abilità, userà la prima`),
    ];
    const made = this.save("pk_premades", id, { ...x, trainer: { ...x.trainer, rank: own }, team, box, bag, warnings } satisfies Stored);
    return made ? { id: made, warnings } : null;
  }

  /** One more companion, built by the server for its rank. */
  addPokemon(id: string, name: string, rank: Rank, rng: () => number): { id: string; warnings: string[] } | { error: string } | null {
    const p = this.premade(id);
    if (!p) return null;
    if (p.team.length >= TEAM_SIZE) return { error: `la squadra ha già ${TEAM_SIZE} Pokémon` };
    const key = this.data.entry("species", name) ? name : this.data.named("species", name);
    const s = key ? this.dex({ species: [key] }).species[key] : undefined;
    if (!s) return { error: `non trovo «${name}» tra i Pokémon` };
    const { id: _, warnings: __, ...rest } = p;
    return this.putPremade(id, { ...rest, team: [...p.team, Mon.parse({ species: s.id, rank })] }, p.trainer.rank, rng);
  }

  /** What anybody at the table may see of them. `adventure`: those of that one, and those for everybody. */
  cards(adventure: string | null, only = false) {
    const all = this.rows<Stored>("pk_premades").filter((p) => !only || p.adventure === null || p.adventure === adventure);
    const { species } = this.dex({ species: all.flatMap((p) => p.team.map((m) => m.species)) });
    return all.map((p) => ({
      id: p.id, adventure: p.adventure, blurb: p.blurb, name: p.trainer.name, idea: p.trainer.idea, background: p.trainer.background, age: p.trainer.age, nature: p.trainer.nature, rank: p.trainer.rank,
      face: p.face ? this.face(p.face) : null, warnings: only ? [] : p.warnings,
      team: p.team.map((m) => { const s = species[m.species]; return { name: m.nickname || (s?.full_name ?? m.species), species: s?.full_name ?? m.species, types: s?.types ?? [], portrait: s?.portrait ?? null, rank: m.rank }; }),
    }));
  }

  /** Ready to sit at a table (table.ts, `bring`). */
  pack(id: string, settings: PokeroleSettings): Pack | null {
    const p = this.premade(id);
    if (!p) return null;
    const dex = this.dex({ species: [...p.team, ...p.box].map((m) => m.species), items: p.bag.map((b) => b.item) });
    const trainer: Trainer = { ...p.trainer, hp: 0, will: 0, goals_done: [], face: p.face ? this.face(p.face) : null };
    const st = trainerStats(trainer, settings);
    const mons = (list: Stored["team"], place: "team" | "box") => list.flatMap((m, ord) => {
      const s = dex.species[m.species];
      if (!s) return [];
      const pokemon: Pokemon = { ...m, hp: 0, will: 0, training: 0, status: [], ability: abilityOf(m, s), origin: "iniziale" };
      const ps = pokemonStats(pokemon, s, settings);
      return [{ place, ord, pokemon: { ...pokemon, hp: ps.hp, will: ps.will } }];
    });
    return {
      trainer: { ...trainer, hp: st.hp, will: st.will }, pokemon: [...mons(p.team, "team"), ...mons(p.box, "box")],
      bag: p.bag.flatMap((b) => { const i = dex.items[b.item]; const doses = i ? dosesOf(i) : null; return i ? [{ item: b.item, pocket: pocketOf(i), qty: b.qty, doses: doses && doses * b.qty }] : []; }),
    };
  }

  /** The creation page for a character that nobody plays yet: any species will do. */
  starter(species: string, rank: Rank, rng: () => number): string | null {
    const s = this.dex({ species: [species] }).species[species];
    if (!s) return null;
    const ids = knownMoves(s, rank);
    const dex = this.dex({ moves: ids, abilities: s.abilities });
    return JSON.stringify({ species: s, moves: ids.flatMap((id) => (dex.moves[id] ? [shown(dex.moves[id])] : [])), abilities: Object.values(dex.abilities), suggestion: buildPokemon(s, dex.moves, rank, rng) });
  }
}
