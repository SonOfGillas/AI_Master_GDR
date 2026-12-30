import type { Gear } from "./battle";
import { TERA_CRYSTAL, gearText, isStone } from "./powers";
import { newId } from "../../auth";
import { CHALLENGES, Engine, FIELD_SHORT, makeBook, randomDice, isScuffle, TERRAIN_NAME, WEATHER_NAME, type Battle, type Book, type Booking, type Choice, type Event, type Mon, type Body, type MonInput, type Option, type Part, type Place, type Side, type TeamInput } from "./battle";
import { SCENE, type FieldKind, type Stat, type Status } from "./effects";
import { gapOf } from "./growth";
import { iconsOf } from "./icons";
import { decide, ordered, type Order } from "./opponent";
import { abilityOf, buildPokemon, knownMoves, label, rankIndex, trainerStats, type Pokemon, type PokemonDraft, type Trainer } from "./rules";
import { RANKS, type PokeroleSettings, type Rank } from "./settings";
import type { Dex } from "./table";

// The practice arena (docs/PIANO_POKEROLE.md, phase 4): a real battle against the server, on copies of the team
// at full health. Nothing of the match changes, neither HP nor items. No calls to the AI.
//
// Each choice of the player is a step, with its number: a second tap, or a page left open elsewhere, arrives
// with an old number and is refused. The latest steps keep the whole state, so a choice can be taken back.
//
// The story's battles (phase 5, story.ts) are kept the same way, with the real HP, items and Balls; what they
// leave behind is written on the team only when they are closed.

/** Steps one can go back. */
const KEEP = 20;
/** Lines of the battle's diary sent to the page. */
const LINES = 80;

export interface ArenaSetup {
  kind: "wild" | "trainer";
  rank: Rank;
  /** How many the other trainer has. */
  size: number;
  /** null = one at random. */
  species: string | null;
  team: { id: string; ability: string | null }[];
  reactions: Order;
  /** How many each side fields together; the trainer in the field too; what the place adds. */
  slots?: number;
  inside?: boolean;
  /** Try to catch a wild one unaware. */
  ambush?: boolean;
  place?: Place | null;
}

/** One of those who fight on the same side, with what they bring. */
export interface Fighter {
  id: string; trainer: Trainer; team: { id: string; pokemon: Pokemon }[]; bag: { id: string; qty: number; doses: number | null }[];
  order: { id: string; ability: string | null }[]; reactions: Order; slots?: number; inside?: boolean; ambush?: boolean; gear?: Gear;
}
/** Most Pokémon one player fields together; past two they may not make out the orders. */
export const MOST_SLOTS = 6;

const bad = (text: string) => new Error(`bad_request: ${text}`);
const now = () => new Date().toISOString();

interface BattleRow extends Record<string, SqlStorageValue> { id: string; trainer_id: string; team: number; reactions: Order; auto: number; book_json: string; meta_json: string | null; created_at: string; ended_at: string | null }
interface StepRow extends Record<string, SqlStorageValue> { seq: number; state_json: string | null; events_json: string; trainer_id: string | null }

/** What a Pokémon does by itself; the rest is up to its trainer. */
const ITS_OWN = new Set<string>(["move", "hold", "finish", "flames", "ice", "will", "take", "dodge", "clash", "hide", "spring", "form"]);

/** What can be chosen before one's turn: nothing that spends the trainer's things, or leaves. */
const BOOKABLE = new Set<string>(["move", "hold", "finish", "switch", "flames", "ice", "help", "guard", "grab"]);
/** Why something chosen ahead has to be asked again. */
function stale(e: Engine, m: Mon, b: Booking): string {
  if (e.pain(m) > b.pain) return `${m.name} è stato ferito, e i dadi sono cambiati`;
  const c = b.choices[0]!;
  const fx = c.move ? e.book.moves[c.move]?.fx : undefined;
  return fx && !c.at && fx.target === "foe" && !fx.many && !fx.area && b.foe && !e.foes(m).some((x) => x.id === b.foe) ? "davanti c'è un altro avversario" : "";
}

/** Without what only its trainer can start: stones, bracelets, the bond. */
const unpowered = (options: Option[]) => options.flatMap((o): Option[] => {
  if (o.type === "move" && o.power) return [];
  if (o.type !== "form") return [o];
  const modes = o.modes.filter((x) => !x.power);
  return modes.length ? [{ ...o, modes }] : [];
});

/** The ranks at which one usually meets the species a rank can face. */
export const facing = (rank: Rank) => RANKS.slice(0, rankIndex(rank) + 1);

/** An opponent, ready to fight. */
export interface Foe { species: string; rank: Rank; ability: string | null; draft: PokemonDraft; /** What it holds: a stone, for those who know how to use it. */ held?: string | null; /** One alone against many (balance.ts). */ bulk?: number; boss?: number }

/** A battle of the story: against whom, and what to remember of it. */
export interface StoryFight {
  foes: Foe[];
  /** null = a wild one. */
  opponent: string | null;
  /** What the one in front wears (powers.ts). */
  gear?: Gear;
  dark: number;
  meta: Record<string, unknown>;
}

export class PokeroleArena {
  constructor(private sql: SqlStorage, private tx: <T>(f: () => T) => T, private rng: () => number = Math.random, private kind: "arena" | "story" = "arena") {}

  private battle(trainerId: string): BattleRow | null {
    return this.sql.exec<BattleRow>("SELECT b.id, b.trainer_id, b.book_json, b.meta_json, b.created_at, b.ended_at, p.team, p.reactions, p.auto FROM pk_battles b JOIN pk_battle_players p ON p.battle_id = b.id WHERE p.trainer_id = ? AND b.kind = ? ORDER BY b.created_at DESC, b.rowid DESC LIMIT 1", trainerId, this.kind).toArray()[0] ?? null;
  }
  private step(id: string): StepRow {
    return this.sql.exec<StepRow>("SELECT seq, state_json, events_json, trainer_id FROM pk_battle_steps WHERE battle_id = ? ORDER BY seq DESC LIMIT 1", id).one();
  }

  private players(battleId: string) {
    return this.sql.exec<{ trainer_id: string; team: number; reactions: Order; auto: number }>("SELECT trainer_id, team, reactions, auto FROM pk_battle_players WHERE battle_id = ? ORDER BY team", battleId).toArray();
  }
  private engine(row: BattleRow, step: StepRow): Engine {
    return new Engine(JSON.parse(step.state_json!) as Battle, JSON.parse(row.book_json) as Book, randomDice(this.rng));
  }
  /** Everyone in the same battle as this one, and which team is whose. */
  company(trainerId: string): { id: string; team: number; auto: boolean }[] {
    const row = this.battle(trainerId);
    return row ? this.players(row.id).map((p) => ({ id: p.trainer_id, team: p.team, auto: !!p.auto })) : [];
  }
  /** Who has to choose now; once it is over, any of them can close it. */
  waiting(trainerId: string): string[] {
    const row = this.battle(trainerId);
    if (!row) return [];
    const { b } = this.engine(row, this.step(row.id));
    const all = this.players(row.id);
    return all.filter((p) => b.over || b.ask?.team === p.team).map((p) => p.trainer_id);
  }

  /** What to ask the campaign for, once the opponents' species are known. */
  needs(team: { pokemon: Pokemon }[], species: Dex["species"], opponents: string[], rank: Rank, bag: { id: string }[]) {
    const mine = team.map((x) => species[x.pokemon.species]).filter((s) => s !== undefined);
    const theirs = opponents.map((id) => species[id]).filter((s) => s !== undefined);
    return {
      // Again, for the other shapes they may take.
      species: [...new Set([...mine, ...theirs].map((s) => s.id))],
      moves: [...new Set([...team.flatMap((x) => x.pokemon.moves), ...theirs.flatMap((s) => knownMoves(s, rank))])],
      abilities: [...new Set([...mine, ...theirs].flatMap((s) => s.abilities))],
      items: [...new Set([...team.flatMap((x) => x.pokemon.held ?? []), ...bag.map((i) => i.id)])],
      // With whatever those moves call for by themselves.
      fight: true,
    };
  }

  /** Opponents of these species, each a little different. */
  foes(species: string[], rank: Rank, dex: Dex): Foe[] {
    return species.flatMap((id) => {
      const s = dex.species[id];
      if (!s) return [];
      return [{ species: id, rank, ability: s.abilities.length ? s.abilities[Math.floor(this.rng() * s.abilities.length)]! : null, draft: buildPokemon(s, dex.moves, rank, this.rng) }];
    });
  }

  /** The same battle, only to weigh it: nothing is kept, and nobody has rolled anything that counts. */
  trial(fighters: Fighter[], foes: Foe[], setup: { kind: "wild" | "trainer"; foes: number }, dex: Dex, settings: PokeroleSettings): Engine {
    const input = (id: string, pokemon: MonInput["pokemon"], species: string, held: string | null): MonInput[] => (dex.species[species] ? [{ id, pokemon, species: dex.species[species]!, ability: null, held }] : []);
    const uses = new Set([...fighters.flatMap((f) => f.team.flatMap((x) => x.pokemon.moves)), ...foes.flatMap((f) => f.draft.moves)]);
    const book = makeBook({ ...dex, moves: Object.fromEntries(Object.entries(dex.moves).filter(([id]) => uses.has(id))) });
    const [first, ...rest] = fighters.map((f): TeamInput => ({ name: f.trainer.name, side: 0, slots: f.slots ?? 1, trainer: { name: f.trainer.name, medicine: 2, athletics: 2 }, mons: f.order.flatMap(({ id }) => { const p = f.team.find((x) => x.id === id)!.pokemon; return p.hp > 0 ? input(id, p, p.species, null) : []; }) }));
    const theirs: TeamInput = { name: "", side: 1, slots: setup.kind === "wild" ? foes.length : setup.foes, trainer: setup.kind === "wild" ? null : { name: "", medicine: 2, athletics: 2 }, mons: foes.flatMap((f, i) => input(`foe${i}`, { ...f.draft, rank: f.rank, happiness: 2, loyalty: 2 }, f.species, null)) };
    return Engine.start(setup.kind, [first!, theirs, ...rest], book, settings, randomDice(Math.random));
  }

  start(fighters: Fighter[], opponents: string[], setup: Pick<ArenaSetup, "kind" | "rank" | "place"> & { foes?: number }, dex: Dex, settings: PokeroleSettings, story: StoryFight | null = null) {
    const input = (f: Fighter): MonInput[] => {
      const mine = f.order.map(({ id, ability }): MonInput => {
        const x = f.team.find((y) => y.id === id);
        if (!x) throw bad("in squadra non c'è questo Pokémon");
        const s = dex.species[x.pokemon.species];
        if (!s) throw bad(`${x.pokemon.nickname || x.pokemon.species}: la sua specie non è più nei dati di gioco`);
        if (ability !== null && !s.abilities.includes(ability)) throw bad(`${s.full_name} non ha questa abilità`);
        // In the arena they are at full health; in the story as they are.
        const real = story ? { hp: x.pokemon.hp, will: x.pokemon.will, status: x.pokemon.status as Status[] } : {};
        return { id, pokemon: x.pokemon, species: s, ability: ability ?? abilityOf(x.pokemon, s), held: x.pokemon.held, gap: gapOf(f.trainer.rank, x.pokemon.rank), ...real };
      });
      if (!mine.length) throw bad("scegli almeno un Pokémon");
      if (new Set(f.order.map((x) => x.id)).size !== f.order.length) throw bad("un Pokémon è ripetuto");
      if (story && !mine.some((m) => m.hp! > 0)) throw bad("nessuno della squadra è in grado di lottare: servono delle cure");
      return mine;
    };
    const mine = fighters.map(input);
    const theirs: MonInput[] = (story?.foes ?? this.foes(opponents, setup.rank, dex)).map((f, i) => {
      const s = dex.species[f.species];
      if (!s) throw bad("questo avversario non è nei dati di gioco");
      return { id: `foe${i}`, pokemon: { ...f.draft, rank: f.rank, happiness: 2, loyalty: 2, ...(f.held ? { happiness: 3, loyalty: 3 } : {}) }, species: s, ability: f.ability, held: f.held ?? null, ...(f.bulk ? { bulk: f.bulk } : {}), ...(f.boss ? { boss: f.boss } : {}) };
    });
    if (!theirs.length) throw bad("non ci sono avversari adatti nei dati di gioco");

    // Only what this battle uses.
    const uses = new Set([...mine.flat(), ...theirs].flatMap((m) => [...m.pokemon.moves, ...(m.held === TERA_CRYSTAL ? ["terascoppio"] : [])]));
    const book = makeBook({ ...dex, moves: Object.fromEntries(Object.entries(dex.moves).filter(([id]) => uses.has(id))) });
    const ours = fighters.map((f, i) => {
      const st = trainerStats(f.trainer, settings);
      const body: Body = {
        rank: f.trainer.rank, nature: f.trainer.nature, hp: story ? f.trainer.hp : st.hp, max: st.hp, initiative: st.initiative, defense: st.defense, special_defense: st.special_defense, evasion: st.evasion,
        attributes: st.attributes as Record<string, number>, social: st.social as Record<string, number>, skills: st.skills as Record<string, number>,
      };
      return {
        name: f.trainer.name, side: 0 as const, slots: Math.min(MOST_SLOTS, Math.max(1, f.slots ?? 1)), inside: !!f.inside && setup.kind === "wild", ambush: !!f.ambush && setup.kind === "wild", mons: mine[i]!,
        trainer: { name: f.trainer.name, medicine: st.social.acume! + (st.skills.medicina ?? 0), athletics: st.attributes.destrezza! + (st.skills.atletica ?? 0), throwing: Math.max(st.attributes.destrezza!, st.attributes.forza!) + (st.skills.lancio ?? 0), body },
        ...(f.gear ? { gear: f.gear } : {}),
        bag: f.bag.filter((x) => book.items[x.id]?.remedy || (story && book.items[x.id]?.seal)).map((x) => ({ ...x })),
      };
    });
    const [first, ...rest] = ours;
    const e = Engine.start(setup.kind, [
      first!,
      { name: setup.kind === "wild" ? theirs[0]!.species.full_name : (story?.opponent ?? "L'altro allenatore"), side: 1, slots: setup.kind === "wild" ? theirs.length : Math.max(1, setup.foes ?? 1), trainer: setup.kind === "wild" ? null : { name: "", medicine: 2, athletics: 2 }, ...(story?.gear ? { gear: story.gear } : {}), mons: theirs },
      ...rest,
    ], book, settings, randomDice(this.rng), story?.dark ?? 0, setup.place ?? null);
    const seats = fighters.map((f, i) => ({ trainer_id: f.id, team: i === 0 ? 0 : i + 1, reactions: f.reactions, auto: 0 }));
    this.advance(e, seats);

    const id = newId();
    this.tx(() => {
      for (const f of fighters) this.remove(f.id);
      this.sql.exec("INSERT INTO pk_battles (id, trainer_id, kind, reactions, book_json, meta_json, created_at, ended_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", id, fighters[0]!.id, this.kind, fighters[0]!.reactions, JSON.stringify(book), story && JSON.stringify({ ...story.meta, foes: story.foes }), now(), e.b.over ? now() : null);
      for (const x of seats) this.sql.exec("INSERT INTO pk_battle_players (battle_id, trainer_id, team, reactions) VALUES (?, ?, ?, ?)", id, x.trainer_id, x.team, x.reactions);
      this.save(id, 1, e, null);
    });
  }

  /** The server answers for the opponent, for whoever does not listen, and for the player where a standing order is enough. */
  private advance(e: Engine, seats: { team: number; reactions: Order; auto: number }[]) {
    while (e.b.ask) {
      const { side, team, kind, unruly } = e.b.ask;
      const who = seats.find((x) => x.team === team);
      if (kind === "act" && side === 0 && seats.length > 1 && this.booked(e, seats)) continue;
      const c = side === 1 || !who ? decide(e, e.b.ask, this.rng) : unruly ? (kind === "act" && !who.auto ? null : this.itsOwn(e)) : who.auto ? this.forThem(e) : ordered(e, e.b.ask, who.reactions);
      if (!c) return;
      e.choose(team, c);
    }
  }
  /**
   * What somebody has chosen ahead, played now: by the one whose turn it is, else by a companion who may go first.
   * One that no longer holds is dropped, with the reason, and is asked as always.
   */
  private booked(e: Engine, seats: { team: number; auto: number }[]): boolean {
    const mine = (m: Mon) => seats.some((x) => x.team === m.team && !x.auto);
    const ready = (m: Mon): Choice | null => {
      const b = e.b.booked?.[m.id];
      const c = b?.choices[0];
      if (!b || !c || b.round > e.b.round || !mine(m)) return null;
      const why = b.round < e.b.round ? "il round è finito prima" : stale(e, m, b);
      const ask = why ? null : e.b.ask?.mon === m.id ? e.b.ask : e.foresee(m.id);
      try {
        if (why || !ask) throw new Error(why || "adesso non può");
        if (ask.unruly) throw new Error("non ti ascolta");
        e.pick(ask, c);
        return c;
      } catch (err) {
        b.choices = [];
        b.dropped = (err as Error).message.replace(/^bad_request: /, "");
        return null;
      }
    };
    const play = (m: Mon, c: Choice) => {
      e.b.booked![m.id]!.choices.shift();
      e.choose(m.team, c);
      return true;
    };
    const now = e.mon(e.b.ask!.mon!);
    const c = ready(now);
    if (c) return play(now, c);
    if (seats.find((x) => x.team === now.team)?.auto) return false;
    for (const m of e.beside()) if (m.team !== now.team && ready(m)) {
      e.overtake(m.id);
      const c2 = e.b.ask?.kind === "act" && e.b.ask.mon === m.id ? ready(m) : null;
      return c2 ? play(m, c2) : true;
    }
    return false;
  }

  /** Chooses ahead for one of theirs, up to a whole round; an empty list takes it back. It may be played at once. */
  book(trainerId: string, mon: string, choices: Choice[]) {
    const row = this.battle(trainerId);
    if (!row) throw new Error("not_found: non c'è nessuna lotta");
    const step = this.step(row.id);
    const e = this.engine(row, step);
    const m = e.b.mons[mon];
    if (e.b.over) throw new Error("stale: la lotta è finita");
    if (!m || m.team !== row.team || m.human) throw bad("non è un tuo Pokémon");
    if (e.b.ask?.team === row.team && e.b.ask.mon === mon && e.b.ask.kind === "act") throw new Error("stale: tocca già a te: scegli adesso");
    for (const [i, c] of choices.entries()) {
      const ask = e.foresee(mon, choices.slice(0, i));
      if (!ask || !BOOKABLE.has(c.type) || (i && choices[i - 1]!.type === "finish")) throw bad("questa scelta non si può prenotare");
      e.pick({ ...ask, options: unpowered(ask.options) }, c);
    }
    (e.b.booked ??= {})[mon] = { round: e.roundOf(m), choices, foe: e.foeOf(m)?.id ?? null, pain: e.pain(m) };
    const seats = this.players(row.id);
    this.advance(e, seats);
    this.tx(() => {
      if (!e.events.length) this.sql.exec("UPDATE pk_battle_steps SET state_json = ? WHERE battle_id = ? AND seq = ?", JSON.stringify(e.b), row.id, step.seq);
      else this.save(row.id, step.seq + 1, e, trainerId);
      if (e.b.over) this.sql.exec("UPDATE pk_battles SET ended_at = ? WHERE id = ?", now(), row.id);
    });
  }

  /** For a companion who is away: their Pokémon fight on, but nothing of theirs is spent and nobody walks out. */
  private forThem(e: Engine): Choice {
    const ask = e.b.ask!;
    return decide(e, { ...ask, options: unpowered(ask.options.filter((o) => ITS_OWN.has(o.type) || o.type === "switch")) }, this.rng);
  }

  /** What one that does not listen does by itself: it never swaps, uses items or runs away for its trainer. */
  private itsOwn(e: Engine): Choice {
    const ask = e.b.ask!;
    return decide(e, { ...ask, options: unpowered(ask.options.filter((o) => ITS_OWN.has(o.type))) }, this.rng);
  }

  /** The trainer's choice. With one that does not listen: what a trainer does alone, or "let": it does as it likes. */
  private take(e: Engine, team: number, choice: Choice | { type: "let" }) {
    const mine = () => e.b.ask?.team === team && e.b.ask.kind === "act";
    const unruly = mine() && e.b.ask!.unruly;
    if (choice.type !== "let") {
      if (unruly && ITS_OWN.has(choice.type)) throw bad("non ti ascolta: per questo round fa di testa sua");
      e.choose(team, choice);
      return;
    }
    if (!unruly) throw bad("ti ascolta: dagli un ordine");
    // Will spent by itself comes before what it does with it.
    const who = e.b.ask!.mon;
    for (let c: Choice | null = null; (!c || c.type === "will" || c.type === "form") && mine() && e.b.ask!.mon === who;) {
      c = this.itsOwn(e);
      e.choose(team, c);
    }
  }

  private save(id: string, seq: number, e: Engine, by: string | null) {
    this.sql.exec("INSERT INTO pk_battle_steps (battle_id, seq, state_json, events_json, trainer_id) VALUES (?, ?, ?, ?, ?)", id, seq, JSON.stringify(e.b), JSON.stringify(e.events), by);
    this.sql.exec("UPDATE pk_battle_steps SET state_json = NULL WHERE battle_id = ? AND seq = ?", id, seq - KEEP - 1);
  }

  /** The battle under way, if the number is that of its last step. */
  private at(trainerId: string, seq: number): { row: BattleRow; step: StepRow } {
    const row = this.battle(trainerId);
    if (!row) throw new Error("not_found: non c'è nessuna lotta");
    const step = this.step(row.id);
    if (step.seq !== seq) throw new Error("stale: la lotta è andata avanti: ecco com'è adesso");
    return { row, step };
  }

  /** Only companions have moved since that page, and the same question is still there: the choice counts. */
  private caughtUp(trainerId: string, seq: number): number {
    const row = this.battle(trainerId);
    if (!row || seq < 1) return seq;
    const step = this.step(row.id);
    if (step.seq <= seq) return seq;
    const since = this.sql.exec<{ by: string | null }>("SELECT trainer_id AS by FROM pk_battle_steps WHERE battle_id = ? AND seq > ?", row.id, seq).toArray();
    const old = this.sql.exec<{ s: string | null }>("SELECT state_json AS s FROM pk_battle_steps WHERE battle_id = ? AND seq = ?", row.id, seq).toArray()[0]?.s;
    if (!old || since.some((x) => !x.by || x.by === trainerId)) return seq;
    const [a, b] = [JSON.parse(old) as Battle, JSON.parse(step.state_json!) as Battle];
    const same = a.ask?.kind === "act" && b.ask?.kind === "act" && a.ask.team === row.team && a.ask.mon === b.ask.mon && a.round === b.round && a.mons[a.ask.mon!]!.acts === b.mons[a.ask.mon!]!.acts;
    return same ? step.seq : seq;
  }

  choose(trainerId: string, page: number, choice: Choice | { type: "let" }) {
    const seq = this.caughtUp(trainerId, page);
    const { row, step } = this.at(trainerId, seq);
    const e = new Engine(JSON.parse(step.state_json!) as Battle, JSON.parse(row.book_json) as Book, randomDice(this.rng));
    this.take(e, row.team, choice);
    this.advance(e, this.players(row.id));
    this.tx(() => {
      this.save(row.id, seq + 1, e, trainerId);
      if (e.b.over) this.sql.exec("UPDATE pk_battles SET ended_at = ? WHERE id = ?", now(), row.id);
    });
  }

  /** Back to before the last choice. */
  undo(trainerId: string, seq: number) {
    const { row, step } = this.at(trainerId, seq);
    if (step.trainer_id && step.trainer_id !== trainerId) throw bad("l'ultima scelta è di un compagno: può annullarla solo chi l'ha fatta");
    const before = this.sql.exec<StepRow>("SELECT seq, state_json, events_json, trainer_id FROM pk_battle_steps WHERE battle_id = ? AND seq = ?", row.id, seq - 1).toArray()[0];
    if (!before?.state_json) throw bad("non si può tornare più indietro di così");
    // What the others have chosen ahead since then stays chosen.
    const back = JSON.parse(before.state_json) as Battle;
    const later = (JSON.parse(step.state_json!) as Battle).booked ?? {};
    for (const [id, x] of Object.entries(later)) if (back.mons[id]?.team !== row.team && (x.choices.length || !x.dropped) && x.round >= back.round && !back.booked?.[id]?.choices.length) (back.booked ??= {})[id] = x;
    back.steadfast = (JSON.parse(step.state_json!) as Battle).steadfast;
    // Nor are the others' words unsaid. The opponent's are: they were about what has not happened any more.
    const said = (JSON.parse(step.events_json) as Event[]).filter((x) => x.kind === "said" && x.by !== undefined && x.by !== row.team);
    this.tx(() => {
      if (said.length) this.sql.exec("UPDATE pk_battle_steps SET events_json = ? WHERE battle_id = ? AND seq = ?", JSON.stringify([...(JSON.parse(before.events_json) as Event[]), ...said]), row.id, seq - 1);
      this.sql.exec("UPDATE pk_battle_steps SET state_json = ? WHERE battle_id = ? AND seq = ?", JSON.stringify(back), row.id, seq - 1);
      this.sql.exec("DELETE FROM pk_battle_steps WHERE battle_id = ? AND seq = ?", row.id, seq);
      this.sql.exec("DELETE FROM pk_battle_tells WHERE battle_id = ? AND seq >= ?", row.id, seq);
      this.sql.exec("UPDATE pk_battles SET ended_at = NULL WHERE id = ?", row.id);
    });
  }

  /** Something small added to the last step: words, a mood, an offer. Nobody's page grows old for it. */
  touch(trainerId: string, f: (e: Engine, team: number) => void, ended = false) {
    const row = this.battle(trainerId);
    if (!row || (row.ended_at && !ended)) throw new Error("stale: la lotta è finita");
    const step = this.step(row.id);
    const e = this.engine(row, step);
    f(e, row.team);
    this.sql.exec("UPDATE pk_battle_steps SET state_json = ?, events_json = ? WHERE battle_id = ? AND seq = ?", JSON.stringify(e.b), JSON.stringify([...(JSON.parse(step.events_json) as Event[]), ...e.events]), row.id, step.seq);
  }
  /** One more step that is not a choice for a Pokémon. Returns its number. */
  act(trainerId: string, f: (e: Engine, team: number, needed: number[]) => void): number {
    const row = this.battle(trainerId);
    if (!row) throw new Error("not_found: non c'è nessuna lotta");
    if (row.ended_at) throw new Error("stale: la lotta è finita");
    const step = this.step(row.id);
    const e = this.engine(row, step);
    const seats = this.players(row.id);
    f(e, row.team, seats.filter((x) => !x.auto && !e.b.teams[x.team]!.gone).map((x) => x.team));
    if (!e.b.over) this.advance(e, seats);
    this.tx(() => {
      this.save(row.id, step.seq + 1, e, trainerId);
      if (e.b.over) this.sql.exec("UPDATE pk_battles SET ended_at = ? WHERE id = ?", now(), row.id);
    });
    return step.seq + 1;
  }
  setMeta(battleId: string, patch: Record<string, unknown>) {
    const old = this.sql.exec<{ m: string | null }>("SELECT meta_json AS m FROM pk_battles WHERE id = ?", battleId).toArray()[0];
    if (old) this.sql.exec("UPDATE pk_battles SET meta_json = ? WHERE id = ?", JSON.stringify({ ...(JSON.parse(old.m ?? "{}") as object), ...patch }), battleId);
  }

  /** How its Pokémon reacts by itself: counts from now, also for a question already on the table. */
  react(trainerId: string, reactions: Order) {
    this.standing(trainerId, "reactions", reactions);
  }
  /** The server plays for them, until they are back. */
  auto(trainerId: string, on: boolean) {
    this.standing(trainerId, "auto", on ? 1 : 0);
  }
  private standing(trainerId: string, what: "reactions" | "auto", value: string | number) {
    const row = this.battle(trainerId);
    if (!row) throw new Error("not_found: non c'è nessuna lotta");
    this.sql.exec(`UPDATE pk_battle_players SET ${what} = ? WHERE battle_id = ? AND trainer_id = ?`, value, row.id, trainerId);
    const step = this.step(row.id);
    const e = this.engine(row, step);
    if (e.b.ask?.team !== row.team) return;
    this.advance(e, this.players(row.id));
    if (!e.events.length) return;
    this.tx(() => {
      this.save(row.id, step.seq + 1, e, trainerId);
      if (e.b.over) this.sql.exec("UPDATE pk_battles SET ended_at = ? WHERE id = ?", now(), row.id);
    });
  }

  /** The whole battle goes, for everyone in it. */
  remove(trainerId: string) {
    for (const { id } of this.sql.exec<{ id: string }>("SELECT b.id FROM pk_battles b JOIN pk_battle_players p ON p.battle_id = b.id WHERE p.trainer_id = ? AND b.kind = ?", trainerId, this.kind).toArray()) {
      for (const t of ["pk_battle_steps", "pk_battle_tells", "pk_battle_players"]) this.sql.exec(`DELETE FROM ${t} WHERE battle_id = ?`, id);
      this.sql.exec("DELETE FROM pk_battles WHERE id = ?", id);
    }
  }

  /** The battles of these trainers, with their latest state: a correction of the admin's can be taken back (god.ts). */
  dump(trainers: string[]): string {
    const ids = [...new Set(trainers.flatMap((t) => this.battle(t)?.id ?? []))];
    const all = (q: string, ...b: string[]) => this.sql.exec(q, ...b).toArray();
    return JSON.stringify(ids.flatMap((id) => all("SELECT * FROM pk_battles WHERE id = ?", id)).map((b) => ({
      pk_battles: [b], pk_battle_players: all("SELECT * FROM pk_battle_players WHERE battle_id = ?", b.id as string), pk_battle_tells: all("SELECT * FROM pk_battle_tells WHERE battle_id = ?", b.id as string),
      pk_battle_steps: all("SELECT battle_id, seq, CASE WHEN seq = (SELECT max(seq) FROM pk_battle_steps WHERE battle_id = s.battle_id) THEN state_json END AS state_json, events_json, trainer_id FROM pk_battle_steps s WHERE battle_id = ?", b.id as string),
    })));
  }
  load(text: string) {
    for (const battle of JSON.parse(text) as Record<string, Record<string, SqlStorageValue>[]>[]) for (const [table, rows] of Object.entries(battle)) {
      for (const r of rows) this.sql.exec(`INSERT OR REPLACE INTO ${table} (${Object.keys(r).join(", ")}) VALUES (${Object.keys(r).map(() => "?").join(", ")})`, ...Object.values(r));
    }
  }
  /** Admin: one of a battle under way put right, on either side. Nobody faints this way: for that the battle is stopped. */
  amend(trainerId: string, name: string, fix: { hp?: number; will?: number; status?: string[] }): string | null {
    const row = this.battle(trainerId);
    if (!row || row.ended_at) return null;
    const step = this.step(row.id);
    const e = this.engine(row, step);
    const same = (m: Mon) => m.name.toLowerCase() === name.trim().toLowerCase();
    const mons = Object.values(e.b.mons).filter((m) => m.hp > 0);
    const m = mons.find(same) ?? mons.find((x) => x.name.toLowerCase().includes(name.trim().toLowerCase()));
    if (!m) return null;
    if (fix.hp !== undefined) m.hp = Math.max(1, Math.min(m.max, fix.hp));
    if (fix.will !== undefined) m.will = Math.max(0, Math.min(m.will_max, fix.will));
    if (fix.status) {
      const lasting = ["bruciatura", "paralisi", "congelamento", "veleno", "intossicazione", "sonno"] as Status[];
      for (const k of lasting) if (!fix.status.includes(k)) delete m.status[k];
      for (const k of fix.status as Status[]) m.status[k] ??= { n: k === "congelamento" ? 5 : 1, got: 0 };
    }
    this.sql.exec("UPDATE pk_battle_steps SET state_json = ? WHERE battle_id = ? AND seq = ?", JSON.stringify(e.b), row.id, step.seq);
    return `${m.name}, in lotta: PS ${m.hp}/${m.max}, Volontà ${m.will}/${m.will_max}${fix.status ? `, ${fix.status.join(", ") || "nessun problema di stato"}` : ""}`;
  }

  // ---------- the story's battles ----------

  /** The battle as it stands, for whoever settles it or tells it. */
  open(trainerId: string): { id: string; seq: number; engine: Engine; meta: Record<string, unknown>; team: number } | null {
    const row = this.battle(trainerId);
    if (!row) return null;
    const step = this.step(row.id);
    return { id: row.id, seq: step.seq, engine: new Engine(JSON.parse(step.state_json!) as Battle, JSON.parse(row.book_json) as Book, randomDice(this.rng)), meta: JSON.parse(row.meta_json ?? "{}") as Record<string, unknown>, team: row.team };
  }

  /** It ends here, unless it has already. Returns the last step. */
  halt(trainerId: string): number {
    const row = this.battle(trainerId);
    if (!row) throw new Error("not_found: non c'è nessuna lotta");
    const step = this.step(row.id);
    const e = new Engine(JSON.parse(step.state_json!) as Battle, JSON.parse(row.book_json) as Book, randomDice(this.rng));
    if (e.b.over) return step.seq;
    e.halt();
    this.tx(() => {
      this.save(row.id, step.seq + 1, e, null);
      this.sql.exec("UPDATE pk_battles SET ended_at = ? WHERE id = ?", now(), row.id);
    });
    return step.seq + 1;
  }

  /** A Ball on the wild one already down: one more step, that can be taken back like the others. */
  ballAfter(trainerId: string, seq: number, item: string, target?: string) {
    const { row, step } = this.at(trainerId, seq);
    const e = new Engine(JSON.parse(step.state_json!) as Battle, JSON.parse(row.book_json) as Book, randomDice(this.rng));
    e.sealFallen(item, row.team, target);
    this.tx(() => this.save(row.id, seq + 1, e, trainerId));
  }

  /** What happened after a step, line by line. */
  eventsSince(battleId: string, seq: number): (Event & { step: number })[] {
    return this.sql.exec<StepRow>("SELECT seq, NULL AS state_json, events_json, trainer_id FROM pk_battle_steps WHERE battle_id = ? AND seq > ? ORDER BY seq", battleId, seq).toArray().flatMap((s) => (JSON.parse(s.events_json) as Event[]).map((x) => ({ ...x, step: s.seq })));
  }

  tells(battleId: string): { round: number; seq: number; text: string }[] {
    return this.sql.exec<{ round: number; seq: number; text: string }>("SELECT round, seq, text FROM pk_battle_tells WHERE battle_id = ? ORDER BY round", battleId).toArray();
  }
  tell(battleId: string, round: number, seq: number, text: string) {
    this.sql.exec("INSERT OR REPLACE INTO pk_battle_tells (battle_id, round, seq, text) VALUES (?, ?, ?, ?)", battleId, round, seq, text);
  }

  // ---------- what the player sees ----------

  view(trainerId: string) {
    const row = this.battle(trainerId);
    if (!row) return null;
    const step = this.step(row.id);
    const e = this.engine(row, step);
    const steps = this.sql.exec<StepRow>("SELECT seq, NULL AS state_json, events_json, trainer_id FROM pk_battle_steps WHERE battle_id = ? ORDER BY seq DESC LIMIT 40", row.id).toArray().reverse();
    const log = steps.flatMap((s) => (JSON.parse(s.events_json) as Event[]).map((x) => ({ ...x, step: s.seq }))).filter((x) => x.only === undefined || x.only === 0).slice(-LINES);
    const back = this.sql.exec("SELECT 1 FROM pk_battle_steps WHERE battle_id = ? AND seq = ? AND state_json IS NOT NULL", row.id, step.seq - 1).toArray().length > 0;
    const seats = this.players(row.id);
    // With companions in it: everything since one's own last choice, not only the last step.
    const since = seats.length > 1 ? (steps.filter((s) => s.trainer_id === trainerId).at(-1)?.seq ?? 1) : step.seq;
    return { id: row.id, seq: step.seq, since, reactions: row.reactions, auto: !!row.auto, can_undo: back && (!step.trainer_id || step.trainer_id === trainerId), seats: seats.map((x) => ({ team: x.team, auto: !!x.auto })), tells: this.kind === "story" ? this.tells(row.id) : [], ...battleView(e, row.team), log: log.map((x) => lineFor(x, e, row.team)) };
  }
}

/** The pieces of a number: the values of the others, opponents or companions, stay one single piece. */
function piecesFor(parts: Part[], e: Engine, team: number) {
  const out: { text: string; by: number; hidden?: true }[] = [];
  const kept = new Map<string, { text: string; by: number; hidden?: true }>();
  for (const { text, by, of, as } of parts) {
    if (!of || e.b.mons[of]?.team === team) {
      out.push({ text, by });
      continue;
    }
    const key = `${of}/${as}`;
    const same = kept.get(key);
    if (same) same.by += by;
    else {
      const one = { text: as ?? text, by, hidden: true as const };
      kept.set(key, one);
      out.push(one);
    }
  }
  return out.filter((x) => x.by !== 0);
}

/** A line as this player may read it: HP in numbers only for their own; of who comes in, what it looks like. */
function lineFor(x: Event & { step: number }, e: Engine, team: number) {
  const m = x.mon ? e.b.mons[x.mon] : undefined;
  const looks = m?.guise && m.side === 1 ? e.mon(m.guise) : m;
  return {
    ...x, ...(x.calc ? { calc: { ...x.calc, pool: piecesFor(x.calc.pool, e, team), out: piecesFor(x.calc.out, e, team) } } : {}), ...(m && x.hp !== undefined && m.team !== team ? { hp: barOf(x.hp, m.max) } : {}),
    ...(looks && x.kind === "enter" ? { card: { name: looks.name, types: looks.types, portrait: looks.portrait, sprite: looks.sprite, human: !!m!.human, team: m!.team, side: m!.side } } : {}),
  };
}
/** How full a bar is, by twentieths. */
const barOf = (hp: number, max: number) => Math.ceil((hp / max) * 20) * 5;

const STATUS_BADGE: Record<Status, string> = {
  bruciatura: "Bruciatura", paralisi: "Paralisi", congelamento: "Congelamento", veleno: "Avvelenamento", intossicazione: "Intossicazione", sonno: "Sonno", confusione: "Confusione", tentennamento: "Tentenna", infatuazione: "Infatuazione",
};
const MARK_BADGE: Record<string, string> = {
  curse: "Maledetto", trap: "Intrappolato", block: "Bloccato", leech: "Semi addosso", regrow: "Recupera ogni round", agile: "Schiva 5 volte", seen: "Non può schivare", taunt: "Provocato", torment: "Tormentato", no_heal: "Non si cura", focus: "Concentrato",
  "!no_ability": "Abilità perduta", "!gag": "Senza voce", "!no_items": "Niente strumenti", chased: "Inseguito", toll: "Ogni azione costa Volontà", nightmare: "Incubi", sapped: "Germogli addosso", tar: "Debole al Fuoco", powder: "Coperto di polvere", open: "Scoperto", electrified: "Carico di elettricità",
  lure: "Attira i colpi", spurred: "Pronto a dare tutto", in_full: "Non si tira indietro", "!first": "Agisce per primo", "!beside": "Fianco a fianco", mirror: "Respinge il supporto", destiny: "Destino legato", no_crit: "Niente brutti colpi", charm: "Portafortuna", edge: "Artigli affilati", poised: "In mira", keen: "Occhio fermo", adapt: "Pronto ad adattarsi", plasma: "Mosse Normale in Elettro", sealing: "Sigilla le mosse in comune", fast: "Agisce per primo", evasive: "Sfuggente",
  hidden: "Fuori portata", reckless: "Senza difese", no_ability: "Abilità spenta", slow: "Ultimo a muoversi", ground_free: "Sospeso da terra", grounded: "Portato a terra",
};
const GOOD = new Set(["regrow", "agile", "focus", "ground_free", "hidden", "lure", "mirror", "destiny", "no_crit", "charm", "edge", "poised", "keen", "adapt", "plasma", "sealing", "fast", "evasive", "spurred", "in_full", "!first", "!beside"]);
const statName = (s: string) => (s === "difesa_speciale" ? "Difesa Speciale" : label(s));

/** What anyone can see on a Pokémon, in words. */
function badges(m: Mon, book: Book, round = 0): { text: string; kind: "bad" | "good" | "info" }[] {
  const out: { text: string; kind: "bad" | "good" | "info" }[] = [];
  for (const [k, v] of Object.entries(m.status) as [Status, { n: number }][]) out.push({ text: `${STATUS_BADGE[k]}${k === "bruciatura" ? ` ${v.n}°` : k === "congelamento" ? ` (ghiaccio ${v.n} PS)` : ""}`, kind: "bad" });
  const stats = [...new Set([...Object.keys(m.up), ...Object.keys(m.down), ...Object.keys(m.own)])] as Stat[];
  for (const s of stats) {
    const n = (m.up[s] ?? 0) + (m.own[s] ?? 0) - (m.down[s] ?? 0);
    if (n) out.push({ text: `${statName(s)} ${n > 0 ? "+" : "−"}${Math.abs(n)}`, kind: n > 0 ? "good" : "bad" });
  }
  if (m.bulky) out.push({ text: "Molti più PS del normale", kind: "bad" });
  if (m.boss) out.push({ text: `Boss: ${m.boss.extra} ${m.boss.extra > 1 ? "azioni" : "azione"} in più a round`, kind: "bad" });
  if (m.mega) out.push({ text: "Megaevoluto", kind: "good" });
  if (m.tera) out.push({ text: `Teracristal ${label(m.tera.type)}`, kind: "good" });
  if (m.max_form) out.push({ text: `${m.max_form.giant ? "Gigamax" : "Dynamax"}, ancora ${Math.max(1, m.max_form.until - round + 1)}`, kind: "good" });
  if (m.stands) out.push({ text: "In piedi per miracolo", kind: "bad" });
  if (m.redo) out.push({ text: "Ce la mette tutta", kind: "good" });
  if (m.trusts) out.push({ text: "Si fida", kind: "good" });
  if (m.sex !== undefined) out.push({ text: m.sex ? "Femmina" : "Maschio", kind: "info" });
  if (m.guise && m.side === 0) out.push({ text: "Sembra un altro della squadra", kind: "good" });
  if (m.ice) out.push({ text: `Ghiaccio (${m.ice} PS)`, kind: "good" });
  if (m.prey) out.push({ text: "Ha una preda in bocca", kind: "good" });
  if (m.mood) out.push({ text: `Forma ${label(m.mood)}`, kind: "info" });
  if (m.also) out.push({ text: "Uniti", kind: "good" });
  if (m.only) out.push({ text: `Usa solo ${book.moves[m.only]?.name}`, kind: "info" });
  if (m.snare) out.push({ text: "La mente si annebbia", kind: "bad" });
  if (m.origin) out.push({ text: "Combatte per l'altra parte", kind: "bad" });
  if (m.blur) out.push({ text: `Precisione −${m.blur} successi`, kind: "bad" });
  if (m.decoy) out.push({ text: `Sostituto (${m.decoy.hp} PS)`, kind: "good" });
  if (m.perish) out.push({ text: `Cade tra ${Math.max(1, m.perish - 1)}`, kind: "bad" });
  if (m.rancor) out.push({ text: "Rancore", kind: "bad" });
  if (m.grips) out.push({ text: "Tiene fermo qualcuno", kind: "info" });
  if (m.bide) out.push({ text: "Incassa e aspetta", kind: "info" });
  if (m.shield) out.push({ text: "Protetto", kind: "good" });
  if (m.charge) out.push({ text: `Carica ${book.moves[m.charge.move]?.name}`, kind: "info" });
  if (m.recharge) out.push({ text: "Deve riprendere fiato", kind: "bad" });
  if (m.frenzy) out.push({ text: "Frenesia", kind: "info" });
  if (m.yawn) out.push({ text: "Sta per addormentarsi", kind: "bad" });
  if (m.disabled) out.push({ text: `${book.moves[m.disabled]?.name} inibita`, kind: "bad" });
  for (const [k, text] of Object.entries(MARK_BADGE)) if (m.marks[k]) out.push({ text, kind: GOOD.has(k) ? "good" : "bad" });
  return out;
}

function fieldOf(b: Battle, side: Side): string[] {
  const t = b.sides[side];
  const SCREEN = { fisica: "Scudo dai colpi fisici", speciale: "Scudo dai colpi speciali", stati: "Niente problemi di stato", nebbia: "Niente riduzioni" };
  const HAZARD = { punte: "Punte", fielepunte: "Punte velenose", rocce: "Rocce", rete: "Rete" };
  return [
    ...(Object.entries(t.screens) as [keyof typeof SCREEN, number][]).map(([k, n]) => `${SCREEN[k]}${n < SCENE ? ` (${n})` : ""}`),
    ...(Object.keys(t.hazards) as (keyof typeof HAZARD)[]).map((k) => HAZARD[k]),
  ];
}

/**
 * The battle as the player on side 0 sees it: of the opponent only what shows, that is species, types, how
 * full its bar is, what is happening to it. Not its HP in numbers, its values, moves, ability or item.
 */
export function battleView(e: Engine, team = 0) {
  const { b, book } = e;
  const own = b.teams[team]!;
  const looks = (m: Mon) => (m.guise && m.side === 1 ? e.mon(m.guise) : m);
  const seen = (m: Mon) => ({
    id: m.id, name: looks(m).name, species: looks(m).species, types: looks(m).types, portrait: looks(m).portrait, sprite: looks(m).sprite, rank: m.rank, acts: m.acts, done: m.done, human: !!m.human, badges: badges(m, book, b.round),
    guard: m.guard ? e.mon(m.guard).name : null,
  });
  const bar = (m: Mon) => barOf(m.hp, m.max);
  const all = Object.values(b.mons);
  const mine = all.filter((m) => m.team === team && !m.human);
  const theirs = all.filter((m) => m.side === 1);
  const full = (m: Mon) => ({
    ...seen(m), gap: m.gap ?? 0, hp: { now: m.hp, max: m.max }, will: { now: m.will, max: m.will_max }, pain: m.hp > 0 ? e.pain(m) : 0,
    ability: m.ability ? { name: book.abilities[m.ability]?.name ?? m.ability, effect: book.abilities[m.ability]?.effect ?? "", auto: !!book.abilities[m.ability]?.fx } : null,
    held: m.held ? { name: book.items[m.held]?.name ?? m.held, effect: book.items[m.held]?.effect ?? "", auto: !!book.items[m.held]?.fx || !!book.items[m.held]?.berry || isStone(m.held) } : null,
  });
  const move = (id: string) => {
    const m = book.moves[id]!;
    return { name: m.name, move_type: m.type, category: m.category, effect: m.effect, coverage: m.coverage, manual: m.fx.manual, repeat: m.fx.repeat, area: m.fx.area, random: m.fx.many === "random", keywords: iconsOf(m) };
  };
  const slot = (id: string) => own.bag.find((i) => i.id === id);
  const ball = (o: Extract<Option, { type: "ball" }>) => ({ ...o, name: book.items[o.item]!.name, qty: slot(o.item)?.qty ?? 0 });
  const option = (o: Option) => ("move" in o ? { ...o, ...move(o.move) } : o.type === "item" ? { ...o, name: book.items[o.item]!.name, effect: book.items[o.item]!.effect, doses: slot(o.item)?.doses ?? null, qty: slot(o.item)?.qty ?? 0 } : o.type === "ball" ? ball(o) : o);
  const ask = b.ask?.team === team ? {
    kind: b.ask.kind, mon: b.ask.mon, unruly: !!b.ask.unruly, ...(b.ask.unruly && b.ask.mon && e.mon(b.ask.mon).heard?.lost ? { lost: e.mon(b.ask.mon).heard!.lost } : {}), options: b.ask.unruly ? [{ type: "let" as const }, ...b.ask.options.filter((o) => !ITS_OWN.has(o.type)).map(option)] : b.ask.options.map(option),
    ...(b.ask.play ? { play: { ...b.ask.play, by_name: looks(e.mon(b.ask.play.by)).name, name: book.moves[b.ask.play.move]!.name, move_type: book.moves[b.ask.play.move]!.type, category: book.moves[b.ask.play.move]!.category, effect: isScuffle(b.ask.play.move) ? "" : book.moves[b.ask.play.move]!.effect } } : {}),
  } : null;
  const actives = own.active.map((id) => e.mon(id)).filter((m) => !m.human);
  const human = all.find((m) => m.human && m.team === team);
  // The one talked about: who has to choose, or the first in the field.
  const now = actives.find((m) => m.id === b.ask?.mon) ?? actives[0];
  const against = e.field(1);
  const facing = against.find((m) => m.id === b.ask?.play?.by || m.id === b.ask?.mon) ?? against[0];
  return {
    kind: b.kind, round: b.round, team, official: !!b.place?.official, fouls: own.fouls ?? [],
    weather: b.weather && { kind: b.weather.kind, name: WEATHER_NAME[b.weather.kind], left: b.weather.left < SCENE ? b.weather.left : null },
    terrain: b.terrain && { kind: b.terrain.kind, name: TERRAIN_NAME[b.terrain.kind], left: b.terrain.left < SCENE ? b.terrain.left : null },
    everywhere: (Object.entries(b.field ?? {}) as [FieldKind, number][]).map(([k, n]) => `${FIELD_SHORT[k]}${n < SCENE ? ` (${n})` : ""}`),
    place: b.place ? b.place.challenges.map((c) => ({ id: c, text: CHALLENGES[c] })) : [],
    order: e.order().map((m) => ({ id: m.id, name: looks(m).name, side: m.side, mine: m.team === team })),
    // Chosen ahead, or to be chosen: only with companions, alone nobody is waited for.
    book: b.over || !b.teams.some((t, i) => t.side === 0 && i !== team && !t.gone) ? [] : actives.filter((m) => m.hp > 0 && !(b.ask?.kind === "act" && b.ask.mon === m.id)).flatMap((m) => {
      const kept = b.booked?.[m.id];
      const round = e.roundOf(m);
      const choices = kept && kept.round >= round ? kept.choices : [];
      const next = e.foresee(m.id, choices);
      const last = choices.at(-1)?.type;
      return next || choices.length ? [{
        mon: m.id, round, choices: choices.map((c) => ({ ...c, name: c.move ? book.moves[c.move]!.name : null })), dropped: kept?.dropped && b.round - kept.round < 2 ? kept.dropped : null,
        options: !next || last === "finish" || last === "switch" ? [] : unpowered(next.options).filter((o) => BOOKABLE.has(o.type) && !("why" in o && o.why)).map(option),
      }] : [];
    }),
    // Whose choice it is, when it is not this player's.
    waits: b.ask && b.ask.team !== team && b.ask.side === 0 ? b.teams[b.ask.team]!.name : null,
    me: {
      name: own.name, active: now?.id ?? null, actives: actives.map((m) => m.id), field: fieldOf(b, 0), mons: mine.map(full), gone: !!own.gone,
      human: human ? { ...full(human), inside: own.active.includes(human.id), cover: human.cover?.level ?? 0, step: own.step ?? null } : null,
    },
    allies: b.teams.flatMap((t, i) => (t.side === 0 && i !== team ? [{ team: i, name: t.name, gone: !!t.gone, ready: t.active.some((id) => !!b.booked?.[id]?.choices.length && b.booked[id]!.round >= b.round), left: all.filter((m) => m.team === i && !m.human && m.hp > 0).length, mons: t.active.map((id) => ({ ...seen(e.mon(id)), hp: bar(e.mon(id)) })) }] : [])),
    foe: {
      name: b.teams[1]!.name, trainer: b.teams[1]!.trainer !== null, left: theirs.filter((m) => m.hp > 0 && !m.gone).length, total: theirs.length, field: fieldOf(b, 1),
      active: facing ? { ...seen(facing), hp: bar(facing) } : null, actives: against.map((m) => ({ ...seen(m), hp: bar(m) })),
    },
    // What is left of what its trainer wears.
    gear: gearText(own.gear, !!b.place?.arena),
    names: Object.fromEntries(all.filter((m) => m.side === 0 || against.includes(m) || m.hp <= 0 || m.gone).map((m) => [m.id, looks(m).name])),
    ask, over: b.over && { result: b.over.winner === 0 ? "won" : b.over.winner === 1 ? "lost" : "even", why: b.over.why, caught: !!b.caught?.length, balls: e.afterBalls(team).map(ball) },
  };
}
