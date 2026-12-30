import { refuse } from "./goals";
import type { Gear } from "./battle";
import { gearOf, gearText } from "./powers";
import type { Face } from "./people";
import { newId } from "../../auth";
import { coverage, itemText, moveFx, remedy } from "./effects";
import { iconsOf } from "./icons";
import { outsideOf, outsideView } from "./outside";
import { EVOLUTION_COST, gapOf, PENSION, pensionOf, rankStep, SESSION_WILL } from "./growth";
import type { ItemEntry, MoveEntry, SpeciesEntry } from "./data";
import {
  abilityOf, buildPokemon, GOALS_MAX, moveDice, pokemonProblems, pokemonStats, START_MONEY, TEAM_SIZE, trainerProblems, trainerStats,
  type Pokemon, type PokemonDraft, type Trainer, type TrainerDraft,
} from "./rules";
import type { PokeroleSettings, Rank } from "./settings";
import { matchups } from "./types";

// The trainers of a match, their Pokémon and their bags (docs/PIANO_POKEROLE.md, 3.2 and 3.3). Species, moves
// and items stay in the campaign: here only their ids, read again each time, so the admin's corrections count.

export type Pocket = "grande" | "piccola" | "pozioni";
type Place = "team" | "box";

/** The campaign's data asked for, by kind and id. */
export interface Dex {
  species: Record<string, SpeciesEntry>;
  moves: Record<string, MoveEntry>;
  abilities: Record<string, { id: string; name: string; description: string; effect: string }>;
  items: Record<string, ItemEntry>;
}

/** What the admin may put right on a Pokémon. */
export interface PokemonFix { hp?: number; will?: number; status?: string[]; happiness?: number; loyalty?: number; training?: number }

interface TrainerRow extends Record<string, SqlStorageValue> { id: string; data_json: string; created_at: string }
interface PokemonRow extends Record<string, SqlStorageValue> { id: string; trainer_id: string; place: Place; ord: number; data_json: string; created_at: string }
interface BagRow extends Record<string, SqlStorageValue> { trainer_id: string; item_id: string; pocket: Pocket; qty: number; doses: number | null }

const now = () => new Date().toISOString();
const bad = (text: string) => new Error(`bad_request: ${text}`);

/** "4 Unità": how many points a bottle heals. */
export const dosesOf = (i: ItemEntry) => {
  const m = /^(\d+)\s+unit/i.exec(i.effect ?? "");
  return m ? Number(m[1]) : null;
};
/** Where a new item goes: bottles in their own pocket, what is used in battle at hand, the rest in the big one. */
export const pocketOf = (i: ItemEntry): Pocket =>
  dosesOf(i) ? "pozioni" : /^(cura|recuper|riprende|cattura|varia|\d+ dadi)/i.test(i.effect ?? "") ? "piccola" : "grande";
/** Things of the story one can carry. */
const KEEPSAKES = 30;
/** «La chiave arrugginita» is «Chiave arrugginita». */
const thing = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/^(?:il|lo|la|i|gli|le|un|uno|una)\s+|^(?:l|un)['’]\s*/, "").replace(/[^a-z0-9]+/g, " ").trim();
const sameThing = (a: string, b: string) => thing(a) === thing(b);
/** What a Pokémon can carry: held items, and berries (p. 123). */
export const canHold = (i: ItemEntry) => i.held || i.id.startsWith("bacca");

/** A trainer with everything of theirs. */
export interface Pack {
  trainer: Trainer;
  pokemon: { place: Place; ord: number; pokemon: Pokemon }[];
  bag: { item: string; pocket: Pocket; qty: number; doses: number | null }[];
}

export class PokeroleTable {
  constructor(private sql: SqlStorage, private tx: <T>(f: () => T) => T) {}

  // ---------- reading ----------

  trainerOf(keyHash: string): string | null {
    return this.sql.exec<{ id: string }>("SELECT character_id AS id FROM seats WHERE player_key_hash = ? AND character_id IN (SELECT id FROM pk_trainers)", keyHash).toArray()[0]?.id ?? null;
  }

  private trainer(id: string): Trainer {
    const r = this.sql.exec<TrainerRow>("SELECT * FROM pk_trainers WHERE id = ?", id).toArray()[0];
    if (!r) throw new Error("not_found: allenatore");
    return JSON.parse(r.data_json) as Trainer;
  }

  private saveTrainer(id: string, t: Trainer) {
    this.sql.exec("UPDATE pk_trainers SET data_json = ?, updated_at = ? WHERE id = ?", JSON.stringify(t), now(), id);
  }

  private row(id: string): PokemonRow {
    const r = this.sql.exec<PokemonRow>("SELECT * FROM pk_pokemon WHERE id = ?", id).toArray()[0];
    if (!r) throw new Error("not_found: Pokémon");
    return r;
  }

  private rows(trainerId: string): PokemonRow[] {
    return this.sql.exec<PokemonRow>("SELECT * FROM pk_pokemon WHERE trainer_id = ? ORDER BY place DESC, ord, created_at", trainerId).toArray();
  }

  /** Whose Pokémon it is: the caller must be its trainer; null = the admin. */
  private own(pokemonId: string, trainerId: string | null): PokemonRow {
    const r = this.row(pokemonId);
    if (trainerId !== null && r.trainer_id !== trainerId) throw new Error("forbidden: questo Pokémon è di un altro allenatore");
    return r;
  }

  ownerOf(pokemonId: string): string {
    return this.row(pokemonId).trainer_id;
  }

  /** What the view needs from the campaign. */
  /** One of this species is already with the trainer, in the team or in the Box. */
  owns(trainerId: string, species: string): boolean {
    return this.sql.exec<PokemonRow>("SELECT * FROM pk_pokemon WHERE trainer_id = ?", trainerId).toArray().some((r) => (JSON.parse(r.data_json) as Pokemon).species === species);
  }

  wanted(viewer: string | null) {
    const species = new Set<string>();
    const items = new Set<string>();
    for (const r of this.sql.exec<PokemonRow>("SELECT * FROM pk_pokemon").toArray()) {
      if (r.place !== "team" && viewer !== null && r.trainer_id !== viewer) continue;
      const p = JSON.parse(r.data_json) as Pokemon;
      species.add(p.species);
      if (p.held) items.add(p.held);
    }
    for (const r of this.sql.exec<{ item_id: string; trainer_id: string }>("SELECT item_id, trainer_id FROM pk_bag").toArray()) if (viewer === null || r.trainer_id === viewer) items.add(r.item_id);
    for (const r of this.sql.exec<{ species_id: string }>("SELECT species_id FROM pk_dex").toArray()) species.add(r.species_id);
    return { species: [...species], items: [...items] };
  }

  /**
   * The table as this player sees it: their own trainer, team, box and bag in full; of the others what is seen
   * at the table, that is species, HP and status of the team. viewer null = the admin, who sees everything.
   */
  view(viewer: string | null, dex: Dex, settings: PokeroleSettings) {
    const seats = new Map(this.sql.exec<{ character_id: string; display_name: string }>("SELECT character_id, display_name FROM seats").toArray().map((s) => [s.character_id, s.display_name]));
    const trainers = this.sql.exec<TrainerRow>("SELECT * FROM pk_trainers ORDER BY created_at").toArray().map((r) => {
      const t = JSON.parse(r.data_json) as Trainer;
      const mine = viewer === null || r.id === viewer;
      const player = seats.get(r.id) ?? null;
      const rows = this.rows(r.id);
      const stats = trainerStats(t, settings);
      const team = rows.filter((x) => x.place === "team").map((x) => this.card(x, dex, settings, mine));
      if (!mine) return { id: r.id, player, mine, name: t.name, idea: t.idea, rank: t.rank, face: t.face ?? null, hp: { now: t.hp, max: stats.hp }, team };
      return {
        id: r.id, player, mine: viewer !== null, ...t, hp: { now: t.hp, max: stats.hp }, will: { now: t.will, max: stats.will }, stats,
        team, box: rows.filter((x) => x.place === "box").map((x) => this.card(x, dex, settings, true)), bag: this.bag(r.id, dex), gear: gearText(this.gear(r.id)).map((x) => x.text),
      };
    });
    const seen = this.sql.exec<{ species_id: string; seen_at: string; caught_at: string | null }>("SELECT * FROM pk_dex").toArray().flatMap((r) => {
      const s = dex.species[r.species_id];
      return s ? [{ id: s.id, num: s.num, name: s.full_name, types: s.types, region: s.region, portrait: s.portrait, sprite: s.sprite, caught: r.caught_at !== null, seen_at: r.seen_at }] : [];
    });
    seen.sort((a, b) => (a.num ?? 99_999) - (b.num ?? 99_999) || a.name.localeCompare(b.name));
    return { trainers, dex: seen };
  }

  private card(r: PokemonRow, dex: Dex, settings: PokeroleSettings, full: boolean) {
    const p = JSON.parse(r.data_json) as Pokemon;
    const s = dex.species[p.species];
    // An entry taken out of the data by a new import: the Pokémon stays, without what depended on it.
    if (!s) return { id: r.id, name: p.nickname || p.species, species: p.species, types: [], portrait: null, sprite: null, rank: p.rank, hp: { now: p.hp, max: p.hp }, status: p.status, missing: true };
    const stats = pokemonStats(p, s, settings);
    const seen = {
      id: r.id, name: p.nickname || s.full_name, species: s.full_name, num: s.num, types: s.types, portrait: s.portrait, sprite: s.sprite, rank: p.rank,
      hp: { now: p.hp, max: stats.hp }, status: p.status,
    };
    if (!full) return seen;
    const { rank } = this.trainer(r.trainer_id);
    // What its points are already enough for: the page shows it on the card. How it evolves in other ways, its own page says.
    const grows = { rank: rankStep(p, rank)?.why === null, evolution: !!p.evo_ready || (s.stage !== "finale" && !!s.evolution_time && !s.evolution_how && p.training >= EVOLUTION_COST[s.evolution_time]), retrain: !!p.free_retrain };
    return { ...seen, ...(p.ribbons?.length ? { ribbons: p.ribbons } : {}), will: { now: p.will, max: stats.will }, held: p.held && (dex.items[p.held]?.name ?? p.held), ...(p.pension ? { pension: true } : {}), points: p.training, grows, gap: gapOf(rank, p.rank) };
  }

  private bag(trainerId: string, dex: Dex) {
    return this.sql.exec<BagRow>("SELECT * FROM pk_bag WHERE trainer_id = ?", trainerId).toArray().map((r) => {
      const i = dex.items[r.item_id];
      return {
        id: r.item_id, name: i?.name ?? r.item_id, description: i?.description ?? "", effect: i ? itemText(i) : null, pocket: r.pocket, qty: r.qty, doses: r.doses,
        holdable: !!i && canHold(i), movable: r.pocket !== "pozioni", heals: !!i && !!remedy(i),
      };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }

  /** The team as it is, and what can be used in battle: for the battles. */
  fighters(trainerId: string) {
    return {
      trainer: this.trainer(trainerId),
      team: this.rows(trainerId).filter((r) => r.place === "team").map((r) => ({ id: r.id, pokemon: JSON.parse(r.data_json) as Pokemon })),
      bag: this.sql.exec<BagRow>("SELECT * FROM pk_bag WHERE trainer_id = ? AND pocket <> 'grande'", trainerId).toArray().map((r) => ({ id: r.item_id, qty: r.qty, doses: r.doses })),
      /** Out of reach in a battle, there for the story. */
      big: this.sql.exec<BagRow>("SELECT * FROM pk_bag WHERE trainer_id = ? AND pocket = 'grande'", trainerId).toArray().map((r) => ({ id: r.item_id, qty: r.qty })),
      /** What it wears, in whichever pocket it was put. */
      gear: this.gear(trainerId),
    };
  }

  private gear(trainerId: string): Gear | undefined {
    const has = new Set(this.sql.exec<{ item_id: string }>("SELECT DISTINCT item_id FROM pk_bag WHERE trainer_id = ? AND qty > 0", trainerId).toArray().map((r) => r.item_id));
    const t = this.trainer(trainerId);
    return gearOf([...has], t);
  }

  // ---------- growing (coach.ts) ----------

  /** One Pokémon, its trainer and what they have in the bag. */
  one(pokemonId: string, viewer: string | null): { trainer: Trainer; pokemon: Pokemon; owned: string[] } {
    const r = this.own(pokemonId, viewer);
    return {
      trainer: this.trainer(r.trainer_id), pokemon: JSON.parse(r.data_json) as Pokemon,
      owned: this.sql.exec<{ item_id: string }>("SELECT DISTINCT item_id FROM pk_bag WHERE trainer_id = ?", r.trainer_id).toArray().map((x) => x.item_id),
    };
  }

  /** What a machine of theirs already teaches, and whether a copy of it is still to be chosen. */
  machine(pokemonId: string, item: string): { bound: string[]; open: boolean } {
    const { trainer_id } = this.row(pokemonId);
    const qty = this.sql.exec<{ n: number }>("SELECT coalesce(sum(qty), 0) AS n FROM pk_bag WHERE trainer_id = ? AND item_id = ?", trainer_id, item).one().n;
    const bound = (this.trainer(trainer_id).machines?.[item] ?? []).slice(0, qty);
    return { bound, open: bound.length < qty };
  }
  bindMachine(pokemonId: string, item: string, move: string) {
    const { trainer_id } = this.row(pokemonId);
    const { bound, open } = this.machine(pokemonId, item);
    if (bound.includes(move)) return;
    if (!open) throw bad("questa macchina insegna già un'altra mossa");
    const t = this.trainer(trainer_id);
    this.saveTrainer(trainer_id, { ...t, machines: { ...t.machines, [item]: [...bound, move] } });
  }

  // ---------- things of the story ----------

  /** False when they already have it, or can carry no more. */
  keep(trainerId: string, name: string, what: string): boolean {
    const t = this.trainer(trainerId);
    const old = t.keepsakes ?? [];
    const at = old.findIndex((k) => sameThing(k.name, name));
    if (at < 0 && old.length >= KEEPSAKES) return false;
    // Something more is known of it: the card is written again, in silence.
    if (at >= 0) {
      if (what && what !== old[at]!.what) this.saveTrainer(trainerId, { ...t, keepsakes: old.map((k, i) => (i === at ? { ...k, what } : k)) });
      return false;
    }
    this.saveTrainer(trainerId, { ...t, keepsakes: [...old, { name, what }] });
    return true;
  }
  /** Its name, as it was written; null = they do not have it. */
  letGo(trainerId: string, name: string): string | null {
    const t = this.trainer(trainerId);
    const had = (t.keepsakes ?? []).find((k) => sameThing(k.name, name));
    if (had) this.saveTrainer(trainerId, { ...t, keepsakes: t.keepsakes!.filter((k) => k !== had) });
    return had?.name ?? null;
  }

  // ---------- the Pension (rulebook p. 117) ----------

  private nameOf = (p: Pokemon, dex: Dex) => p.nickname || dex.species[p.species]?.full_name || p.species;

  board(trainerId: string, pokemonId: string, now: number, dex: Dex): string {
    const p = JSON.parse(this.own(pokemonId, trainerId).data_json) as Pokemon;
    if (p.pension) throw bad("è già alla Pensione");
    return this.tx(() => {
      this.place(pokemonId, trainerId, "box", null);
      this.savePokemon(pokemonId, { ...p, pension: { since: now, seen: now } });
      return `${this.trainer(trainerId).name} lascia ${this.nameOf(p, dex)} alla Pensione: ${PENSION.price} ₽ al giorno, da pagare al ritiro.`;
    });
  }
  /** Seen now and then it does not feel left behind: what was lost until today stays lost. */
  visit(trainerId: string, pokemonId: string, now: number, dex: Dex): string {
    const p = this.boarded(trainerId, pokemonId);
    const { loyalty } = pensionOf(p, now, 0);
    this.savePokemon(pokemonId, { ...p, loyalty: p.loyalty - loyalty, pension: { ...p.pension!, seen: now } });
    return `${this.trainer(trainerId).name} va a trovare ${this.nameOf(p, dex)} alla Pensione${loyalty ? `: si era sentito solo, Lealtà −${loyalty}` : ""}.`;
  }
  /** Taken back: the days are paid, as many as the money allows, and only those have been worth something. */
  collect(trainerId: string, pokemonId: string, now: number, dex: Dex): string {
    const p = this.boarded(trainerId, pokemonId);
    const t = this.trainer(trainerId);
    const s = pensionOf(p, now, t.money);
    const { pension: _, ...rest } = p;
    const team = this.count(trainerId, "team") < TEAM_SIZE;
    this.tx(() => {
      this.saveTrainer(trainerId, { ...t, money: t.money - s.cost });
      this.savePokemon(pokemonId, { ...rest, training: p.training + s.points, happiness: p.happiness + s.happiness, loyalty: p.loyalty - s.loyalty });
      if (team) this.place(pokemonId, trainerId, "team", null);
    });
    const got = [s.points && `+${s.points} Punti Allenamento`, s.happiness && `Felicità +${s.happiness}`, s.loyalty && `Lealtà −${s.loyalty}`].filter(Boolean).join(", ");
    return `${t.name} riprende ${this.nameOf(p, dex)} dalla Pensione dopo ${s.days === 1 ? "1 giorno" : `${s.days} giorni`}${s.cost ? `, per ${s.cost} ₽` : ""}${s.paid < s.days ? ` (i soldi bastavano per ${s.paid})` : ""}${got ? `: ${got}` : ""}.${team ? "" : " La squadra è piena: va nel Box."}`;
  }
  private boarded(trainerId: string, pokemonId: string): Pokemon {
    const p = JSON.parse(this.own(pokemonId, trainerId).data_json) as Pokemon;
    if (!p.pension) throw bad("non è alla Pensione");
    return p;
  }
  /** Those at the Pension, and what each would come to today. */
  guests(trainerId: string, now: number) {
    const { money } = this.trainer(trainerId);
    return this.all(trainerId).flatMap(({ id, pokemon: p }) => (p.pension ? [{ id, ...pensionOf(p, now, money) }] : []));
  }

  /** The species the party has met. */
  species(): string[] {
    return this.sql.exec<{ species_id: string }>("SELECT species_id FROM pk_dex").toArray().map((r) => r.species_id);
  }

  /** Whether one of this species has been theirs, or only seen. */
  metOf(species: string): { caught: boolean } {
    const r = this.sql.exec<{ caught_at: string | null }>("SELECT caught_at FROM pk_dex WHERE species_id = ?", species).toArray()[0];
    if (!r) throw new Error("not_found: il gruppo non ha ancora incontrato questa specie");
    return { caught: r.caught_at !== null };
  }

  /** A page of the party's Pokédex: what one sees of a species, and the rest once one of it has been theirs. */
  dexPage(s: SpeciesEntry, line: SpeciesEntry[], dex: Dex) {
    const { caught } = this.metOf(s.id);
    const seen = new Set(this.species());
    return {
      id: s.id, num: s.num, name: s.full_name, types: s.types, region: s.region, category: s.category, description: s.description, height_m: s.height_m, weight_kg: s.weight_kg,
      portrait: s.portrait, matchups: matchups(s.types), caught,
      known: caught ? {
        attributes: s.attributes, hp: s.hp, rank: s.rank, any_move: !!s.any_move,
        abilities: s.abilities.flatMap((a) => dex.abilities[a] ?? []).map((a) => ({ id: a.id, name: a.name, effect: a.effect })),
        moves: s.moves.flatMap(([id, rank]) => (dex.moves[id] ? [{ id, rank, name: dex.moves[id].name, type: dex.moves[id].type, category: dex.moves[id].category, effect: dex.moves[id].effect, keywords: iconsOf({ ...dex.moves[id], fx: moveFx(dex.moves[id]) }) }] : [])),
        stage: s.stage, evolution_time: s.evolution_time, evolution_how: s.evolution_how,
        // Of the relatives never met, only that they exist.
        line: line.filter((x) => x.id !== s.id).map((x) => (seen.has(x.id) ? { id: x.id, name: x.full_name, types: x.types, portrait: x.portrait } : { id: null, name: null, types: [], portrait: null })),
      } : null,
    };
  }

  /** It has grown. `uses`: an item gone with it, from its hands or from the bag. */
  grow(pokemonId: string, next: Pokemon, uses: string | null) {
    this.tx(() => {
      const r = this.row(pokemonId);
      const before = JSON.parse(r.data_json) as Pokemon;
      if (uses && !(before.held === uses && next.held === null)) {
        const slot = this.sql.exec<{ pocket: Pocket }>("SELECT pocket FROM pk_bag WHERE trainer_id = ? AND item_id = ? ORDER BY pocket = 'grande' DESC LIMIT 1", r.trainer_id, uses).toArray()[0];
        if (!slot) throw bad("lo strumento che serve non è più nella borsa");
        this.takeItem(r.trainer_id, uses, slot.pocket, 1);
      }
      this.savePokemon(pokemonId, next);
      if (next.species !== before.species) this.met(next.species, true);
    });
  }

  promote(trainerId: string, next: Trainer) {
    this.saveTrainer(trainerId, next);
  }

  /** A move it does not know yet, as it would be in its hands. */
  lessonCard(id: string, dex: Dex, p: Pokemon, s: SpeciesEntry, settings: PokeroleSettings) {
    const card = this.moveCard(id, dex, pokemonStats(p, s, settings), p.rank, s);
    return "missing" in card ? null : card;
  }

  /** The ability it will fight with. */
  chooseAbility(pokemonId: string, viewer: string | null, ability: string, dex: Dex) {
    const r = this.own(pokemonId, viewer);
    const p = JSON.parse(r.data_json) as Pokemon;
    if (!dex.species[p.species]?.abilities.includes(ability)) throw bad("la sua specie non ha questa abilità");
    this.savePokemon(r.id, { ...p, ability });
  }

  /** The ids a sheet needs, then the sheet itself. */
  sheetNeeds(pokemonId: string, viewer: string | null) {
    const p = JSON.parse(this.own(pokemonId, viewer).data_json) as Pokemon;
    return { species: p.species, moves: p.moves, held: p.held };
  }

  sheet(pokemonId: string, viewer: string | null, dex: Dex, settings: PokeroleSettings) {
    const r = this.own(pokemonId, viewer);
    const p = JSON.parse(r.data_json) as Pokemon;
    const s = dex.species[p.species];
    if (!s) throw new Error("not_found: la specie di questo Pokémon non è più nei dati di gioco");
    const stats = pokemonStats(p, s, settings);
    return {
      id: r.id, trainer_id: r.trainer_id, place: r.place, name: p.nickname || s.full_name, nickname: p.nickname,
      species: { id: s.id, num: s.num, name: s.full_name, types: s.types, category: s.category, description: s.description, height_m: s.height_m, weight_kg: s.weight_kg, portrait: s.portrait, stage: s.stage, evolution_time: s.evolution_time, evolution_how: s.evolution_how },
      nature: p.nature, rank: p.rank, hp: { now: p.hp, max: stats.hp }, will: { now: p.will, max: stats.will }, status: p.status, happiness: p.happiness, loyalty: p.loyalty,
      training: p.training, free_retrain: !!p.free_retrain, beyond: p.beyond ?? null, gap: gapOf(this.trainer(r.trainer_id).rank, p.rank), origin: p.origin, since: r.created_at, stats, matchups: matchups(s.types),
      held: p.held ? { id: p.held, name: dex.items[p.held]?.name ?? p.held, effect: dex.items[p.held] ? itemText(dex.items[p.held]!) : null, description: dex.items[p.held]?.description ?? "" } : null,
      abilities: s.abilities.flatMap((a) => (dex.abilities[a] ? [{ id: a, chosen: a === abilityOf(p, s), name: dex.abilities[a].name, description: dex.abilities[a].description, effect: dex.abilities[a].effect }] : [])),
      moves: p.moves.map((id) => this.moveCard(id, dex, stats, p.rank, s)),
    };
  }

  private moveCard(id: string, dex: Dex, stats: ReturnType<typeof pokemonStats>, rank: Rank, s: SpeciesEntry) {
    const m = dex.moves[id];
    if (!m) return { id, name: id, missing: true };
    const fx = moveFx(m);
    return { id, name: m.name, type: m.type, category: m.category, power: m.power, accuracy_text: m.accuracy.text, damage_text: m.damage, effect: m.effect, flavour: m.flavour, dice: moveDice(m, stats, rank, s.types), coverage: coverage(m, fx), manual: fx.manual, keywords: iconsOf({ ...m, fx }), outside: outsideView(m, fx) };
  }

  // ---------- creation ----------

  /** Everything is checked first; then the seat, the trainer, the first Pokémon and the bag are written together. */
  create(keyHash: string, player: string, rank: Rank, t: TrainerDraft, p: PokemonDraft, purchases: { item: string; qty: number }[], dex: Dex, settings: PokeroleSettings): { id: string; message: string } {
    const s = dex.species[p.species];
    if (!s) throw bad("questo Pokémon non esiste");
    if (!s.starter) throw bad(`${s.full_name} non è tra i Pokémon consigliati per iniziare: chiedilo a chi gestisce il gioco`);
    const problems = [...trainerProblems(t, rank), ...pokemonProblems(p, s, rank)];
    let spent = 0;
    for (const { item, qty } of purchases) {
      const i = dex.items[item];
      if (!i || i.price === null) problems.push(`Acquisti: «${i?.name ?? item}» non è in vendita`);
      else spent += i.price * qty;
    }
    if (spent > START_MONEY) problems.push(`Acquisti: costano ${spent} ₽, ne hai ${START_MONEY}`);
    if (problems.length) throw bad(problems.join("; "));

    const id = newId();
    const at = now();
    const trainer: Trainer = { ...t, rank, money: START_MONEY - spent, hp: 0, will: 0, badges: [], goals_done: [] };
    const ts = trainerStats(trainer, settings);
    trainer.hp = ts.hp;
    trainer.will = ts.will;
    this.tx(() => {
      // Two taps, two devices: the second finds the seat taken.
      if (this.sql.exec("SELECT 1 FROM seats WHERE player_key_hash = ?", keyHash).toArray().length) throw new Error("already_seated: hai già un allenatore in questa partita");
      this.sql.exec("INSERT INTO pk_trainers (id, data_json, created_at, updated_at) VALUES (?, ?, ?, ?)", id, JSON.stringify(trainer), at, at);
      this.sql.exec("INSERT INTO seats (character_id, player_key_hash, display_name, claimed_at, last_seen_at) VALUES (?, ?, ?, ?, ?)", id, keyHash, player, at, at);
      for (const { item, qty } of purchases) this.addItem(id, dex.items[item]!, qty);
      this.addPokemon(id, p, s, rank, "iniziale", settings);
    });
    return { id, message: `${player} gioca ${t.name}, con ${p.nickname ? `${p.nickname} (${s.full_name})` : s.full_name}.` };
  }

  /** One's own trainer whole, to bring it into another match of the same game. */
  pack(keyHash: string): Pack | null {
    const id = this.trainerOf(keyHash);
    if (!id) return null;
    return {
      trainer: this.trainer(id),
      pokemon: this.rows(id).map((r) => ({ place: r.place, ord: r.ord, pokemon: JSON.parse(r.data_json) as Pokemon })),
      bag: this.sql.exec<BagRow>("SELECT * FROM pk_bag WHERE trainer_id = ?", id).toArray().map((r) => ({ item: r.item_id, pocket: r.pocket, qty: r.qty, doses: r.doses })),
    };
  }

  /** The ready-made characters somebody already plays here. */
  takenPremades(): string[] {
    return this.trainerIds().flatMap((id) => this.trainer(id).premade ?? []);
  }

  /** A trainer of another match sits down here: a copy, rested. The one left behind stays as it was. */
  bring(keyHash: string, player: string, from: string, x: Pack, dex: Dex, settings: PokeroleSettings, premade?: string): { id: string; message: string } {
    const id = newId();
    const at = now();
    const st = trainerStats(x.trainer, settings);
    this.tx(() => {
      if (this.sql.exec("SELECT 1 FROM seats WHERE player_key_hash = ?", keyHash).toArray().length) throw new Error("already_seated: hai già un allenatore in questa partita");
      if (premade && this.takenPremades().includes(premade)) throw new Error("stale: questo personaggio l'ha appena scelto qualcun altro");
      this.sql.exec("INSERT INTO pk_trainers (id, data_json, created_at, updated_at) VALUES (?, ?, ?, ?)", id, JSON.stringify({ ...x.trainer, premade, hp: st.hp, will: st.will } satisfies Trainer), at, at);
      this.sql.exec("INSERT INTO seats (character_id, player_key_hash, display_name, claimed_at, last_seen_at) VALUES (?, ?, ?, ?, ?)", id, keyHash, player, at, at);
      for (const { place, ord, pokemon: p } of x.pokemon) {
        const s = dex.species[p.species];
        const stats = s ? pokemonStats(p, s, settings) : null;
        this.sql.exec("INSERT INTO pk_pokemon (id, trainer_id, place, ord, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?)", newId(), id, place, ord, JSON.stringify({ ...p, hp: stats?.hp ?? p.hp, will: stats?.will ?? p.will, status: [] } satisfies Pokemon), at);
        this.met(p.species, true);
      }
      for (const i of x.bag) this.sql.exec("INSERT INTO pk_bag (trainer_id, item_id, pocket, qty, doses) VALUES (?, ?, ?, ?, ?)", id, i.item, i.pocket, i.qty, i.doses);
    });
    if (premade) return { id, message: `${player} gioca ${x.trainer.name}.` };
    return { id, message: `${player} gioca ${x.trainer.name}, che arriva da «${from}» con la sua squadra.` };
  }

  /** A new Pokémon goes to the team, or to the box when the team is full. */
  private addPokemon(trainerId: string, p: PokemonDraft, s: SpeciesEntry, rank: Rank, origin: string, settings: PokeroleSettings): { id: string; place: Place } {
    const id = newId();
    // Happiness and loyalty of a first Pokémon, and of a wild one: 2 (pp. 28, 44).
    const pokemon: Pokemon = { ...p, rank, hp: 0, will: 0, happiness: 2, loyalty: 2, training: 0, status: [], held: null, origin };
    const stats = pokemonStats(pokemon, s, settings);
    pokemon.hp = stats.hp;
    pokemon.will = stats.will;
    const place: Place = this.count(trainerId, "team") < TEAM_SIZE ? "team" : "box";
    this.sql.exec("INSERT INTO pk_pokemon (id, trainer_id, place, ord, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?)", id, trainerId, place, this.nextOrd(trainerId, place), JSON.stringify(pokemon), now());
    this.met(s.id, true);
    return { id, place };
  }

  /** Into the party's Pokédex; `caught`: it is one of theirs. */
  private met(species: string, caught: boolean) {
    this.sql.exec("INSERT INTO pk_dex (species_id, seen_at, caught_at) VALUES (?, ?, ?) ON CONFLICT (species_id) DO UPDATE SET caught_at = coalesce(caught_at, excluded.caught_at)", species, now(), caught ? now() : null);
  }

  private count(trainerId: string, place: Place): number {
    return this.sql.exec<{ n: number }>("SELECT count(*) AS n FROM pk_pokemon WHERE trainer_id = ? AND place = ?", trainerId, place).one().n;
  }

  private nextOrd(trainerId: string, place: Place): number {
    return this.sql.exec<{ n: number }>("SELECT coalesce(max(ord), -1) + 1 AS n FROM pk_pokemon WHERE trainer_id = ? AND place = ?", trainerId, place).one().n;
  }

  private addItem(trainerId: string, i: ItemEntry, qty: number, pocket: Pocket = pocketOf(i)) {
    const doses = dosesOf(i);
    this.sql.exec(
      `INSERT INTO pk_bag (trainer_id, item_id, pocket, qty, doses) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (trainer_id, item_id, pocket) DO UPDATE SET qty = qty + excluded.qty, doses = doses + excluded.doses`,
      trainerId, i.id, pocket, qty, doses && doses * qty,
    );
  }

  private takeItem(trainerId: string, itemId: string, pocket: Pocket, qty: number) {
    const r = this.sql.exec<BagRow>("SELECT * FROM pk_bag WHERE trainer_id = ? AND item_id = ? AND pocket = ?", trainerId, itemId, pocket).toArray()[0];
    if (!r || r.qty < qty) throw bad("non hai questo strumento in quella tasca");
    if (r.qty === qty) this.sql.exec("DELETE FROM pk_bag WHERE trainer_id = ? AND item_id = ? AND pocket = ?", trainerId, itemId, pocket);
    else this.sql.exec("UPDATE pk_bag SET qty = qty - ? WHERE trainer_id = ? AND item_id = ? AND pocket = ?", qty, trainerId, itemId, pocket);
  }

  /** The trainer goes, with their Pokémon, bag and seat: to start creation again. */
  remove(trainerId: string): string {
    const { name } = this.trainer(trainerId);
    this.tx(() => {
      this.sql.exec("DELETE FROM pk_pokemon WHERE trainer_id = ?", trainerId);
      this.sql.exec("DELETE FROM pk_bag WHERE trainer_id = ?", trainerId);
      this.sql.exec("DELETE FROM pk_trainers WHERE id = ?", trainerId);
      this.sql.exec("DELETE FROM seats WHERE character_id = ?", trainerId);
      this.sql.exec("DELETE FROM pk_dex WHERE species_id NOT IN (SELECT json_extract(data_json, '$.species') FROM pk_pokemon)");
    });
    return name;
  }

  // ---------- team, box, bag ----------

  /** Moves a Pokémon between team and box, or along the team (`index`). At least one stays in the team. */
  place(pokemonId: string, viewer: string | null, place: Place, index: number | null) {
    this.tx(() => {
      const r = this.own(pokemonId, viewer);
      if (r.place !== place) {
        if (place === "team" && (JSON.parse(r.data_json) as Pokemon).pension) throw bad("è alla Pensione: va ripreso da lì");
        if (place === "team" && this.count(r.trainer_id, "team") >= TEAM_SIZE) throw bad(`la squadra è piena: al massimo ${TEAM_SIZE} Pokémon. Prima mettine uno nel Box`);
        if (place === "box" && this.count(r.trainer_id, "team") <= 1) throw bad("in squadra deve restare almeno un Pokémon");
      }
      const others = this.rows(r.trainer_id).filter((x) => x.place === place && x.id !== r.id).map((x) => x.id);
      others.splice(index ?? others.length, 0, r.id);
      this.sql.exec("UPDATE pk_pokemon SET place = ? WHERE id = ?", place, r.id);
      others.forEach((id, i) => this.sql.exec("UPDATE pk_pokemon SET ord = ? WHERE id = ? AND ord <> ?", i, id, i));
    });
  }

  rename(pokemonId: string, viewer: string | null, nickname: string) {
    const r = this.own(pokemonId, viewer);
    this.savePokemon(r.id, { ...(JSON.parse(r.data_json) as Pokemon), nickname });
  }

  private savePokemon(id: string, p: Pokemon) {
    this.sql.exec("UPDATE pk_pokemon SET data_json = ? WHERE id = ?", JSON.stringify(p), id);
  }

  /** Gives it an item of the bag to carry, or takes it back (null). One at a time: the old one returns to the bag. */
  hold(pokemonId: string, viewer: string | null, item: string | null, dex: Dex) {
    this.tx(() => {
      const r = this.own(pokemonId, viewer);
      const p = JSON.parse(r.data_json) as Pokemon;
      if (p.held === item) return;
      if (p.pension) throw bad("è alla Pensione: va ripreso prima");
      if (item) {
        const i = dex.items[item];
        if (!i || !canHold(i)) throw bad("questo strumento non si può tenere");
        const from = this.sql.exec<{ pocket: Pocket }>("SELECT pocket FROM pk_bag WHERE trainer_id = ? AND item_id = ? LIMIT 1", r.trainer_id, item).toArray()[0];
        if (!from) throw bad("non hai questo strumento nella borsa");
        this.takeItem(r.trainer_id, item, from.pocket, 1);
      }
      if (p.held) {
        const old = dex.items[p.held];
        if (!old) throw bad("lo strumento che tiene non è più nei dati di gioco");
        this.addItem(r.trainer_id, old, 1);
      }
      this.savePokemon(r.id, { ...p, held: item });
    });
  }

  /** From one pocket to the other. Bottles keep their own. */
  move(trainerId: string, item: string, from: Pocket, to: Pocket, qty: number, dex: Dex) {
    if (from === to || from === "pozioni" || to === "pozioni") throw bad("le pozioni stanno nella loro tasca, il resto nella grande o nella piccola");
    const i = dex.items[item];
    if (!i) throw bad("strumento sconosciuto");
    this.tx(() => {
      this.takeItem(trainerId, item, from, qty);
      this.addItem(trainerId, i, qty, to);
    });
  }

  goal(trainerId: string, index: number, done: boolean) {
    const t = this.trainer(trainerId);
    if (index >= t.goals.length) throw bad("traguardo sconosciuto");
    // Room for something new: the Master need not wait to propose it.
    this.saveTrainer(trainerId, { ...t, ...(done ? { goal_at: -99 } : {}), goals_done: [...new Set([...t.goals_done.filter((i) => i !== index), ...(done ? [index] : [])])].sort((a, b) => a - b) });
  }

  addGoal(trainerId: string, text: string) {
    const t = this.trainer(trainerId);
    if (t.goals.length >= GOALS_MAX) throw bad(`al massimo ${GOALS_MAX} traguardi alla volta`);
    if (t.goals.some((g) => g.toLowerCase() === text.toLowerCase())) throw bad("questo traguardo c'è già");
    this.saveTrainer(trainerId, { ...t, goals: [...t.goals, text], goal_ideas: (t.goal_ideas ?? []).filter((x) => x !== text) });
  }

  // ---------- the admin's gifts ----------

  givePokemon(trainerId: string, species: string, rank: Rank, nickname: string, dex: Dex, settings: PokeroleSettings, rng: () => number): string {
    const t = this.trainer(trainerId);
    const s = dex.species[species];
    if (!s) throw bad("questo Pokémon non esiste");
    const { place } = this.tx(() => this.addPokemon(trainerId, { ...buildPokemon(s, dex.moves, rank, rng), nickname }, s, rank, "dono", settings));
    return `${t.name} riceve ${s.full_name}${place === "box" ? ", che va nel Box" : ""}.`;
  }

  giveItem(trainerId: string, item: string, qty: number, dex: Dex): string {
    const t = this.trainer(trainerId);
    const i = dex.items[item];
    if (!i) throw bad("questo strumento non esiste");
    this.addItem(trainerId, i, qty);
    return `${t.name} riceve ${i.name}${qty > 1 ? ` ×${qty}` : ""}.`;
  }

  /** Admin: puts right what is not as it should be. Values stay within what the Pokémon can have. */
  fixPokemon(pokemonId: string, fix: PokemonFix, dex: Dex, settings: PokeroleSettings): { trainer: string; text: string } {
    const r = this.row(pokemonId);
    const p = JSON.parse(r.data_json) as Pokemon;
    const s = dex.species[p.species];
    if (!s) throw bad("la sua specie non è più nei dati di gioco");
    const max = pokemonStats(p, s, settings);
    const within = (n: number, top: number) => Math.max(0, Math.min(top, n));
    const next: Pokemon = {
      ...p, hp: within(fix.hp ?? p.hp, Math.max(max.hp, p.hp)), will: within(fix.will ?? p.will, Math.max(max.will, p.will)), status: fix.status ? [...new Set(fix.status)] : p.status,
      happiness: fix.happiness ?? p.happiness, loyalty: fix.loyalty ?? p.loyalty, training: fix.training ?? p.training,
    };
    const name = p.nickname || s.full_name;
    const said = [
      next.hp !== p.hp && `PS ${next.hp}/${max.hp}`, next.will !== p.will && `Volontà ${next.will}/${max.will}`,
      next.status.join() !== p.status.join() && (next.status.join(", ") || "nessun problema di stato"),
      next.happiness !== p.happiness && `Felicità ${next.happiness}`, next.loyalty !== p.loyalty && `Lealtà ${next.loyalty}`, next.training !== p.training && `Punti Allenamento ${next.training}`,
    ].filter(Boolean);
    if (!said.length) throw bad(`${name} è già così`);
    this.savePokemon(r.id, next);
    return { trainer: r.trainer_id, text: `L'admin corregge ${name}: ${said.join(", ")}.` };
  }

  // ---------- God mode (god.ts): anything may be put right ----------

  /** The values given, as they are; HP and will stay within what the trainer can have. */
  amendTrainer(trainerId: string, patch: Partial<Trainer>, settings: PokeroleSettings) {
    const t = { ...this.trainer(trainerId), ...patch };
    const max = trainerStats(t, settings);
    this.saveTrainer(trainerId, { ...t, hp: Math.max(0, Math.min(max.hp, t.hp)), will: Math.max(0, Math.min(max.will, t.will)) });
  }
  amendPokemon(pokemonId: string, patch: Partial<Pokemon>, s: SpeciesEntry, settings: PokeroleSettings) {
    const p = { ...(JSON.parse(this.row(pokemonId).data_json) as Pokemon), ...patch };
    const max = pokemonStats(p, s, settings);
    this.savePokemon(pokemonId, { ...p, hp: Math.max(0, Math.min(max.hp, p.hp)), will: Math.max(0, Math.min(max.will, p.will)) });
    this.met(p.species, true);
  }
  /** Gone for good, or to another trainer. */
  dropPokemon(pokemonId: string) {
    this.leaves(pokemonId);
    this.sql.exec("DELETE FROM pk_pokemon WHERE id = ?", pokemonId);
  }
  handOver(pokemonId: string, to: string): Place {
    this.leaves(pokemonId);
    const { pension: _, ...p } = JSON.parse(this.row(pokemonId).data_json) as Pokemon;
    this.savePokemon(pokemonId, p);
    const place: Place = this.count(to, "team") < TEAM_SIZE ? "team" : "box";
    this.sql.exec("UPDATE pk_pokemon SET trainer_id = ?, place = ?, ord = ? WHERE id = ?", to, place, this.nextOrd(to, place), pokemonId);
    return place;
  }
  private leaves(pokemonId: string) {
    const r = this.row(pokemonId);
    if (r.place === "team" && this.count(r.trainer_id, "team") <= 1) throw bad("in squadra deve restare almeno un Pokémon");
  }
  /** All of one trainer's Pokémon, wherever they are. */
  all(trainerId: string): { id: string; place: Place; pokemon: Pokemon }[] {
    return this.rows(trainerId).map((r) => ({ id: r.id, place: r.place, pokemon: JSON.parse(r.data_json) as Pokemon }));
  }

  setFace(trainerId: string, face: Face | null) {
    this.saveTrainer(trainerId, { ...this.trainer(trainerId), face });
  }

  fixTrainer(trainerId: string, fix: { hp?: number; will?: number }, settings: PokeroleSettings): string {
    const t = this.trainer(trainerId);
    const max = trainerStats(t, settings);
    const next = { ...t, hp: Math.min(max.hp, fix.hp ?? t.hp), will: Math.min(max.will, fix.will ?? t.will) };
    const said = [next.hp !== t.hp && `PS ${next.hp}/${max.hp}`, next.will !== t.will && `Volontà ${next.will}/${max.will}`].filter(Boolean);
    if (!said.length) throw bad(`${t.name} è già così`);
    this.saveTrainer(trainerId, next);
    return `L'admin corregge ${t.name}: ${said.join(", ")}.`;
  }

  /** Admin: takes things out of the bag, whatever the pocket. */
  dropItem(trainerId: string, item: string, qty: number, dex: Dex): string {
    const t = this.trainer(trainerId);
    const i = dex.items[item];
    const rows = this.sql.exec<BagRow>("SELECT * FROM pk_bag WHERE trainer_id = ? AND item_id = ? ORDER BY pocket = 'grande' DESC", trainerId, item).toArray();
    const has = rows.reduce((n, r) => n + r.qty, 0);
    if (has < qty) throw bad(has ? `${t.name} ne ha solo ${has}` : `${t.name} non ha questo strumento`);
    this.tx(() => {
      let left = qty;
      for (const r of rows) {
        const n = Math.min(left, r.qty);
        if (!n) break;
        this.takeItem(trainerId, item, r.pocket, n);
        const full = i && dosesOf(i);
        // The bottles that go are full ones, as long as there are: the open one stays.
        if (full && r.doses !== null && n < r.qty) this.sql.exec("UPDATE pk_bag SET doses = ? WHERE trainer_id = ? AND item_id = ? AND pocket = ?", Math.max(1, r.doses - full * n), trainerId, item, r.pocket);
        left -= n;
      }
    });
    return `${t.name} non ha più ${i?.name ?? item}${qty > 1 ? ` ×${qty}` : ""}.`;
  }

  giveMoney(trainerId: string, amount: number): string {
    const t = this.trainer(trainerId);
    if (t.money + amount < 0) throw bad(`${t.name} ha solo ${t.money} ₽`);
    this.saveTrainer(trainerId, { ...t, money: t.money + amount });
    return amount < 0 ? `${t.name} paga ${-amount} ₽.` : `${t.name} riceve ${amount} ₽.`;
  }

  // ---------- the story (phase 5, story.ts) ----------

  trainerIds(): string[] {
    return this.sql.exec<{ id: string }>("SELECT id FROM pk_trainers ORDER BY created_at").toArray().map((r) => r.id);
  }

  /** Everything here, as text: put aside before a turn, so that undoing the turn undoes what it did. */
  snapshot(): string {
    const all = (t: string) => this.sql.exec(`SELECT * FROM ${t}`).toArray();
    return JSON.stringify({ pk_trainers: all("pk_trainers"), pk_pokemon: all("pk_pokemon"), pk_bag: all("pk_bag"), pk_dex: all("pk_dex"), pk_story: all("pk_story") });
  }
  restore(text: string) {
    const data = JSON.parse(text) as Record<string, Record<string, SqlStorageValue>[]>;
    // Who has sat down since keeps what is theirs.
    const then = JSON.stringify((data.pk_trainers ?? []).map((t) => t.id));
    for (const [table, rows] of Object.entries(data)) {
      const whose = table === "pk_trainers" ? "id" : table === "pk_pokemon" || table === "pk_bag" ? "trainer_id" : null;
      if (whose) this.sql.exec(`DELETE FROM ${table} WHERE ${whose} IN (SELECT value FROM json_each(?))`, then);
      else this.sql.exec(`DELETE FROM ${table}`);
      for (const r of rows) this.sql.exec(`INSERT OR REPLACE INTO ${table} (${Object.keys(r).join(", ")}) VALUES (${Object.keys(r).map(() => "?").join(", ")})`, ...Object.values(r));
    }
  }

  /** Time goes by: one HP every eight hours (rulebook, healing), and a point of will for each new day. */
  rest(hp: number, days: number, dex: Dex, settings: PokeroleSettings, only: string[] | null = null) {
    for (const id of this.trainerIds().filter((x) => !only || only.includes(x))) {
      const t = this.trainer(id);
      const st = trainerStats(t, settings);
      this.saveTrainer(id, { ...t, hp: Math.min(st.hp, t.hp + hp), will: Math.min(st.will, t.will + days), ...(days ? { spent: undefined } : {}) });
      for (const r of this.rows(id)) {
        const p = JSON.parse(r.data_json) as Pokemon;
        const s = dex.species[p.species];
        if (!s) continue;
        const m = pokemonStats(p, s, settings);
        const next = { ...p, hp: Math.max(p.hp, Math.min(m.hp, p.hp + hp)), will: Math.max(p.will, Math.min(m.will, p.will + days)) };
        if (next.hp !== p.hp || next.will !== p.will) this.savePokemon(r.id, next);
      }
    }
  }

  /** The Pokémon Center: the whole team as new, for free. Will comes back with time and victories, not here. */
  center(trainerId: string, dex: Dex, settings: PokeroleSettings): string {
    const t = this.trainer(trainerId);
    this.tx(() => {
      for (const r of this.rows(trainerId)) {
        const p = JSON.parse(r.data_json) as Pokemon;
        const s = dex.species[p.species];
        if (s) this.savePokemon(r.id, { ...p, hp: Math.max(p.hp, pokemonStats(p, s, settings).hp), status: [] });
      }
      this.saveTrainer(trainerId, { ...t, hp: Math.max(t.hp, trainerStats(t, settings).hp) });
    });
    return `${t.name} affida la squadra al Centro Pokémon: tutti di nuovo in forma.`;
  }

  buy(trainerId: string, item: string, qty: number, dex: Dex): string {
    const t = this.trainer(trainerId);
    const i = dex.items[item];
    if (!i || i.price === null) throw bad("questo strumento non è in vendita");
    const cost = i.price * qty;
    if (cost > t.money) throw bad(`servono ${cost} ₽ e ne hai ${t.money}`);
    this.tx(() => {
      this.saveTrainer(trainerId, { ...t, money: t.money - cost });
      this.addItem(trainerId, i, qty);
    });
    return `${t.name} compra ${i.name}${qty > 1 ? ` ×${qty}` : ""} per ${cost} ₽.`;
  }

  /** A medicine used in peace: no check, no limit per round, no more of the bottle than needed. */
  treat(trainerId: string, item: string, pokemonId: string, dex: Dex, settings: PokeroleSettings): string {
    const i = dex.items[item];
    const r = i && remedy(i);
    if (!i || !r) throw bad("questo strumento non si usa su un Pokémon");
    const row = this.own(pokemonId, trainerId);
    const p = JSON.parse(row.data_json) as Pokemon;
    const s = dex.species[p.species];
    if (!s) throw bad("la sua specie non è più nei dati di gioco");
    const slot = this.sql.exec<BagRow>("SELECT * FROM pk_bag WHERE trainer_id = ? AND item_id = ? ORDER BY pocket = 'grande' LIMIT 1", trainerId, item).toArray()[0];
    if (!slot) throw bad("non hai questo strumento nella borsa");
    const name = p.nickname || s.full_name;
    const max = pokemonStats(p, s, settings).hp;
    const cures = p.status.filter((x) => (r.cures as string[]).includes(x));
    if (r.revives ? p.hp > 0 : p.hp <= 0) throw bad(r.revives ? `${name} non è esausto` : `${name} è esausto: serve qualcosa che lo faccia riprendere`);
    if (!r.revives && p.hp >= max && !cures.length) throw bad(`${name} non ne ha bisogno`);
    const heal = r.hp === "all" ? max - p.hp : r.hp === "doses" ? Math.min(slot.doses ?? 0, max - p.hp) : Math.min(r.hp, max - p.hp);
    this.tx(() => {
      if (r.hp === "doses" && slot.doses !== null) {
        const doses = slot.doses - heal;
        // The bottles that are left are the full ones plus the one open.
        const qty = Math.ceil(doses / (dosesOf(i) ?? 1));
        if (qty > 0) this.sql.exec("UPDATE pk_bag SET qty = ?, doses = ? WHERE trainer_id = ? AND item_id = ? AND pocket = ?", qty, doses, trainerId, item, slot.pocket);
        else this.sql.exec("DELETE FROM pk_bag WHERE trainer_id = ? AND item_id = ? AND pocket = ?", trainerId, item, slot.pocket);
      } else this.takeItem(trainerId, item, slot.pocket, 1);
      this.savePokemon(row.id, { ...p, hp: p.hp + heal, status: p.status.filter((x) => !cures.includes(x)) });
    });
    return `${this.trainer(trainerId).name} usa ${i.name} su ${name}: ${[heal ? `recupera ${heal} PS` : "", cures.length ? "sta meglio" : ""].filter(Boolean).join(" e ") || "ecco fatto"}.`;
  }

  /** Half the price. A bottle already open is not bought back. */
  sell(trainerId: string, item: string, pocket: Pocket, qty: number, dex: Dex): string {
    const t = this.trainer(trainerId);
    const i = dex.items[item];
    if (!i || !i.price) throw bad("il negozio non compra questo strumento");
    const r = this.sql.exec<BagRow>("SELECT * FROM pk_bag WHERE trainer_id = ? AND item_id = ? AND pocket = ?", trainerId, item, pocket).toArray()[0];
    const per = dosesOf(i);
    if (per && r && (r.doses ?? 0) < per * r.qty && qty === r.qty) throw bad("una boccetta è già aperta: quella non si rivende");
    const got = Math.floor(i.price / 2) * qty;
    this.tx(() => {
      this.takeItem(trainerId, item, pocket, qty);
      if (per) this.sql.exec("UPDATE pk_bag SET doses = doses - ? WHERE trainer_id = ? AND item_id = ? AND pocket = ?", per * qty, trainerId, item, pocket);
      this.saveTrainer(trainerId, { ...t, money: t.money + got });
    });
    return `${t.name} vende ${i.name}${qty > 1 ? ` ×${qty}` : ""} per ${got} ₽.`;
  }

  /** What is left to spend, of the trainer or of one of the team. */
  /** What a move does to a Pokémon out of a battle, whoever's it is. Says what has changed; "" = nothing. */
  mend(pokemonId: string, o: { hp: number; cure: readonly string[] | "tutti" | null }, dex: Dex, settings: PokeroleSettings): string {
    const row = this.own(pokemonId, null);
    const p = JSON.parse(row.data_json) as Pokemon;
    const s = dex.species[p.species];
    if (!s || (p.hp <= 0 && o.hp < 99)) return "";
    const heal = Math.max(0, Math.min(o.hp, pokemonStats(p, s, settings).hp - p.hp));
    const left = o.cure ? p.status.filter((x) => o.cure !== "tutti" && !o.cure!.includes(x)) : p.status;
    if (!heal && left.length === p.status.length) return "";
    this.savePokemon(row.id, { ...p, hp: p.hp + heal, status: left });
    return `${p.nickname || s.full_name} ${[heal ? `recupera ${heal} PS` : "", left.length < p.status.length ? "guarisce dai suoi problemi di stato" : ""].filter(Boolean).join(" e ")}`;
  }
  /** Hurt in the story, by a roll gone wrong: never enough to put anybody out. How much it really took. */
  harm(trainerId: string, pokemonId: string | null, n: number): number {
    if (pokemonId) {
      const row = this.own(pokemonId, trainerId);
      const p = JSON.parse(row.data_json) as Pokemon;
      const lost = Math.max(0, Math.min(n, p.hp - 1));
      if (lost) this.savePokemon(row.id, { ...p, hp: p.hp - lost });
      return lost;
    }
    const t = this.trainer(trainerId);
    const lost = Math.max(0, Math.min(n, t.hp - 1));
    if (lost) this.saveTrainer(trainerId, { ...t, hp: t.hp - lost });
    return lost;
  }
  has(pokemonId: string): boolean {
    return this.sql.exec("SELECT 1 FROM pk_pokemon WHERE id = ?", pokemonId).toArray().length > 0;
  }
  faint(pokemonId: string) {
    const row = this.own(pokemonId, null);
    this.savePokemon(row.id, { ...(JSON.parse(row.data_json) as Pokemon), hp: 0 });
  }
  willOf(trainerId: string, pokemonId: string | null): number {
    return pokemonId ? (JSON.parse(this.own(pokemonId, trainerId).data_json) as Pokemon).will : this.trainer(trainerId).will;
  }
  /** A point back: a goal reached, a contest (p. 28). */
  regain(trainerId: string, settings: PokeroleSettings) {
    const t = this.trainer(trainerId);
    this.saveTrainer(trainerId, { ...t, will: Math.max(t.will, Math.min(trainerStats(t, settings).will, t.will + 1)) });
  }
  /** A contest over: the purse, a point of will for both, and the ribbon for who came first. */
  afterContest(trainerId: string, pokemonId: string, o: { money: number; ribbon: string | null }, dex: Dex, settings: PokeroleSettings) {
    this.saveTrainer(trainerId, { ...this.trainer(trainerId), money: this.trainer(trainerId).money + o.money });
    this.regain(trainerId, settings);
    const r = this.own(pokemonId, trainerId);
    const p = JSON.parse(r.data_json) as Pokemon;
    const s = dex.species[p.species];
    this.savePokemon(r.id, { ...p, will: s ? Math.max(p.will, Math.min(pokemonStats(p, s, settings).will, p.will + 1)) : p.will, ...(o.ribbon ? { ribbons: [...(p.ribbons ?? []), o.ribbon] } : {}) });
  }

  /** Will spent on a check, by the trainer or one of the team. */
  spendWill(trainerId: string, pokemonId: string | null) {
    const none = () => bad("non ha più punti Volontà");
    if (pokemonId) {
      const r = this.own(pokemonId, trainerId);
      const p = JSON.parse(r.data_json) as Pokemon;
      if (p.will < 1) throw none();
      this.savePokemon(r.id, { ...p, will: p.will - 1 });
      return;
    }
    const t = this.trainer(trainerId);
    if (t.will < 1) throw none();
    this.saveTrainer(trainerId, { ...t, will: t.will - 1 });
  }

  /** After a training session: points and will for who made it, will for who guided them, and the meal is gone. */
  trained(trainerId: string, made: { id: string; points: number }[], food: string | null, dex: Dex, settings: PokeroleSettings) {
    if (made.length) {
      const t = this.trainer(trainerId);
      this.saveTrainer(trainerId, { ...t, will: Math.max(t.will, Math.min(trainerStats(t, settings).will, t.will + SESSION_WILL)) });
    }
    for (const { id, points } of made) {
      const r = this.sql.exec<PokemonRow>("SELECT * FROM pk_pokemon WHERE id = ? AND trainer_id = ?", id, trainerId).toArray()[0];
      if (!r) continue;
      const p = JSON.parse(r.data_json) as Pokemon;
      const s = dex.species[p.species];
      this.savePokemon(id, { ...p, training: p.training + points, will: s ? Math.max(p.will, Math.min(pokemonStats(p, s, settings).will, p.will + SESSION_WILL)) : p.will });
    }
    const slot = food && this.sql.exec<{ pocket: Pocket }>("SELECT pocket FROM pk_bag WHERE trainer_id = ? AND item_id = ? ORDER BY pocket = 'grande' DESC LIMIT 1", trainerId, food).toArray()[0];
    if (food && slot) this.takeItem(trainerId, food, slot.pocket, 1);
  }

  /** What its evolution was waiting for in the story has happened. */
  ready(pokemonId: string) {
    this.savePokemon(pokemonId, { ...(JSON.parse(this.row(pokemonId).data_json) as Pokemon), evo_ready: true });
  }

  /** One step at most, within 0 and 5. Says what has changed; "" = nothing. */
  bond(pokemonId: string, happiness: number, loyalty: number): string {
    const p = JSON.parse(this.row(pokemonId).data_json) as Pokemon;
    const to = (n: number, by: number) => Math.min(5, Math.max(0, n + Math.sign(by)));
    const next = { ...p, happiness: to(p.happiness, happiness), loyalty: to(p.loyalty, loyalty) };
    const said = ([["Felicità", p.happiness, next.happiness], ["Lealtà", p.loyalty, next.loyalty]] as const).filter(([, a, z]) => a !== z).map(([name, a, z]) => `${name} ${z > a ? "+1" : "−1"}, ora ${z}`);
    if (said.length) this.savePokemon(pokemonId, next);
    return said.join("; ");
  }

  /** What the Master thought of at this turn, even if nothing: one goal to answer, or some for the next rank. */
  offerGoals(trainerId: string, turn: number, o: { offer?: { text: string; why: string }; ideas?: string[]; rank?: Rank }) {
    const t = this.trainer(trainerId);
    this.saveTrainer(trainerId, {
      ...t, goal_at: turn, ...(o.offer ? { goal_offer: { ...o.offer, at: turn } } : {}), ...(o.ideas?.length ? { goal_ideas: o.ideas.slice(0, 3), ideas_for: o.rank } : {}),
    });
  }
  /** `text`: what the player has read, so that a newer proposal is not answered by mistake. */
  answerGoal(trainerId: string, text: string, accept: boolean) {
    const t = this.trainer(trainerId);
    if (t.goal_offer?.text !== text) throw bad("questa proposta non c'è più");
    if (accept) this.addGoal(trainerId, text);
    const now = this.trainer(trainerId);
    this.saveTrainer(trainerId, { ...now, goal_offer: null, ...(accept ? { story_goals: [...(t.story_goals ?? []), text] } : { goals_refused: refuse(t, text) }) });
  }
  goalOffer(trainerId: string) {
    const o = this.trainer(trainerId).goal_offer;
    return o ? { text: o.text, why: o.why } : null;
  }
  seenCount(): number {
    return this.sql.exec<{ n: number }>("SELECT count(*) AS n FROM pk_dex").one().n;
  }

  seen(species: string[]) {
    for (const s of new Set(species)) this.met(s, false);
  }

  /** What a battle leaves: HP, will, problems, what they carried, the bag. */
  afterBattle(trainerId: string, o: { gear?: Gear; badge?: string; mons: { id: string; hp: number; will: number; status: string[]; held: string | null; training: number; /** Social traits given up for good, for a move that asks for them. */ gave?: string[] }[]; bag: { id: string; qty: number; doses: number | null }[]; carried: string[]; won: boolean; money: number; hp?: number }, settings: PokeroleSettings) {
    const t = this.trainer(trainerId);
    this.saveTrainer(trainerId, { ...t, ...(o.hp === undefined ? {} : { hp: o.hp }), money: t.money + o.money, will: Math.max(0, (o.won ? Math.max(t.will, Math.min(trainerStats(t, settings).will, t.will + 1)) : t.will) - (o.gear?.zeta?.paid ?? 0)),
      ...(o.gear?.mega?.spent || o.gear?.zeta?.used ? { spent: { mega: (t.spent?.mega ?? 0) + (o.gear.mega?.spent ?? 0), zeta: (t.spent?.zeta ?? 0) + (o.gear.zeta?.used ? 1 : 0) } } : {}),
      ...(o.badge && !t.badges.includes(o.badge) ? { badges: [...t.badges, o.badge] } : {}) });
    for (const m of o.mons) {
      const r = this.sql.exec<PokemonRow>("SELECT * FROM pk_pokemon WHERE id = ? AND trainer_id = ?", m.id, trainerId).toArray()[0];
      if (!r) continue;
      const p = JSON.parse(r.data_json) as Pokemon;
      this.savePokemon(r.id, { ...p, hp: m.hp, will: m.will, status: m.status, held: m.held, training: p.training + m.training, ...(m.gave?.length ? { social: { ...p.social, ...Object.fromEntries(m.gave.map((k) => [k, 0])) } } : {}) });
    }
    // Only what went into the battle: the big pocket stays as it is.
    for (const id of o.carried) {
      const left = o.bag.find((x) => x.id === id);
      if (left) this.sql.exec("UPDATE pk_bag SET qty = ?, doses = ? WHERE trainer_id = ? AND item_id = ? AND pocket <> 'grande'", left.qty, left.doses, trainerId, id);
      else this.sql.exec("DELETE FROM pk_bag WHERE trainer_id = ? AND item_id = ? AND pocket <> 'grande'", trainerId, id);
    }
  }

  /** A new companion, as it was met: caught, or because it chose to come along. */
  welcome(trainerId: string, draft: PokemonDraft, s: SpeciesEntry, rank: Rank, o: { origin: string; ability?: string | null; happiness: number; loyalty: number; hp?: number; will?: number; status?: string[] }, settings: PokeroleSettings): string {
    const { id, place } = this.addPokemon(trainerId, draft, s, rank, o.origin, settings);
    const p = JSON.parse(this.row(id).data_json) as Pokemon;
    this.savePokemon(id, { ...p, ability: o.ability ?? null, happiness: o.happiness, loyalty: o.loyalty, hp: o.hp ?? p.hp, will: o.will ?? p.will, status: o.status ?? [] });
    return `${s.full_name} è con ${this.trainer(trainerId).name}${place === "box" ? ": la squadra è piena, va nel Box" : ""}.`;
  }
}
