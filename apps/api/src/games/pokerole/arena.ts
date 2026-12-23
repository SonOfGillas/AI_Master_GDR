import { newId } from "../../auth";
import { Engine, makeBook, randomDice, TERRAIN_NAME, WEATHER_NAME, type Battle, type Book, type Choice, type Event, type Mon, type MonInput, type Option, type Side } from "./battle";
import { SCENE, type Stat, type Status } from "./effects";
import { gapOf } from "./growth";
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
}

const bad = (text: string) => new Error(`bad_request: ${text}`);
const now = () => new Date().toISOString();

interface BattleRow extends Record<string, SqlStorageValue> { id: string; trainer_id: string; reactions: Order; book_json: string; meta_json: string | null; created_at: string; ended_at: string | null }
interface StepRow extends Record<string, SqlStorageValue> { seq: number; state_json: string | null; events_json: string }

/** What a Pokémon does by itself; the rest is up to its trainer. */
const ITS_OWN = new Set<string>(["move", "hold", "finish", "flames", "ice", "will", "take", "dodge", "clash"]);

/** The ranks at which one usually meets the species a rank can face. */
export const facing = (rank: Rank) => RANKS.slice(0, rankIndex(rank) + 1);

/** An opponent, ready to fight. */
export interface Foe { species: string; rank: Rank; ability: string | null; draft: PokemonDraft }

/** A battle of the story: against whom, and what to remember of it. */
export interface StoryFight {
  foes: Foe[];
  /** null = a wild one. */
  opponent: string | null;
  dark: number;
  meta: Record<string, unknown>;
}

export class PokeroleArena {
  constructor(private sql: SqlStorage, private tx: <T>(f: () => T) => T, private rng: () => number = Math.random, private kind: "arena" | "story" = "arena") {}

  private battle(trainerId: string): BattleRow | null {
    return this.sql.exec<BattleRow>("SELECT * FROM pk_battles WHERE trainer_id = ? AND kind = ? ORDER BY created_at DESC, rowid DESC LIMIT 1", trainerId, this.kind).toArray()[0] ?? null;
  }
  private step(id: string): StepRow {
    return this.sql.exec<StepRow>("SELECT seq, state_json, events_json FROM pk_battle_steps WHERE battle_id = ? ORDER BY seq DESC LIMIT 1", id).one();
  }

  /** What to ask the campaign for, once the opponents' species are known. */
  needs(team: { pokemon: Pokemon }[], species: Dex["species"], opponents: string[], rank: Rank, bag: { id: string }[]) {
    const mine = team.map((x) => species[x.pokemon.species]).filter((s) => s !== undefined);
    const theirs = opponents.map((id) => species[id]).filter((s) => s !== undefined);
    return {
      moves: [...new Set([...team.flatMap((x) => x.pokemon.moves), ...theirs.flatMap((s) => knownMoves(s, rank))])],
      abilities: [...new Set([...mine, ...theirs].flatMap((s) => s.abilities))],
      items: [...new Set([...team.flatMap((x) => x.pokemon.held ?? []), ...bag.map((i) => i.id)])],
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

  start(trainerId: string, trainer: Trainer, team: { id: string; pokemon: Pokemon }[], bag: { id: string; qty: number; doses: number | null }[], opponents: string[], setup: ArenaSetup, dex: Dex, settings: PokeroleSettings, story: StoryFight | null = null) {
    const mine: MonInput[] = setup.team.map(({ id, ability }) => {
      const x = team.find((y) => y.id === id);
      if (!x) throw bad("in squadra non c'è questo Pokémon");
      const s = dex.species[x.pokemon.species];
      if (!s) throw bad(`${x.pokemon.nickname || x.pokemon.species}: la sua specie non è più nei dati di gioco`);
      if (ability !== null && !s.abilities.includes(ability)) throw bad(`${s.full_name} non ha questa abilità`);
      // In the arena they are at full health; in the story as they are.
      const real = story ? { hp: x.pokemon.hp, will: x.pokemon.will, status: x.pokemon.status as Status[] } : {};
      return { id, pokemon: x.pokemon, species: s, ability: ability ?? abilityOf(x.pokemon, s), held: x.pokemon.held, gap: gapOf(trainer.rank, x.pokemon.rank), ...real };
    });
    if (!mine.length) throw bad("scegli almeno un Pokémon");
    if (new Set(setup.team.map((x) => x.id)).size !== setup.team.length) throw bad("un Pokémon è ripetuto");
    if (story && !mine.some((m) => m.hp! > 0)) throw bad("nessuno della squadra è in grado di lottare: servono delle cure");
    const theirs: MonInput[] = (story?.foes ?? this.foes(opponents, setup.rank, dex)).map((f, i) => {
      const s = dex.species[f.species];
      if (!s) throw bad("questo avversario non è nei dati di gioco");
      return { id: `foe${i}`, pokemon: { ...f.draft, rank: f.rank, happiness: 2, loyalty: 2 }, species: s, ability: f.ability, held: null };
    });
    if (!theirs.length) throw bad("non ci sono avversari adatti nei dati di gioco");

    // Only what this battle uses.
    const uses = new Set([...mine, ...theirs].flatMap((m) => m.pokemon.moves));
    const book = makeBook({ ...dex, moves: Object.fromEntries(Object.entries(dex.moves).filter(([id]) => uses.has(id))) });
    const st = trainerStats(trainer, settings);
    const e = Engine.start(setup.kind, [
      { name: trainer.name, trainer: { name: trainer.name, medicine: st.social.acume! + (st.skills.medicina ?? 0), athletics: st.attributes.destrezza! + (st.skills.atletica ?? 0), throwing: Math.max(st.attributes.destrezza!, st.attributes.forza!) + (st.skills.lancio ?? 0) }, mons: mine, bag: bag.filter((i) => book.items[i.id]?.remedy || (story && book.items[i.id]?.seal)).map((i) => ({ ...i })) },
      { name: setup.kind === "wild" ? theirs[0]!.species.full_name : (story?.opponent ?? "L'altro allenatore"), trainer: setup.kind === "wild" ? null : { name: "", medicine: 2, athletics: 2 }, mons: theirs },
    ], book, settings, randomDice(this.rng), story?.dark ?? 0);
    this.advance(e, setup.reactions);

    const id = newId();
    this.tx(() => {
      this.remove(trainerId);
      this.sql.exec("INSERT INTO pk_battles (id, trainer_id, kind, reactions, book_json, meta_json, created_at, ended_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", id, trainerId, this.kind, setup.reactions, JSON.stringify(book), story && JSON.stringify({ ...story.meta, foes: story.foes }), now(), e.b.over ? now() : null);
      this.save(id, 1, e);
    });
  }

  /** The server answers for the opponent, for whoever does not listen, and for the player where a standing order is enough. */
  private advance(e: Engine, reactions: Order) {
    while (e.b.ask) {
      const { side, kind, unruly } = e.b.ask;
      const c = side === 1 ? decide(e, e.b.ask, this.rng) : unruly ? (kind === "act" ? null : this.itsOwn(e)) : ordered(e, e.b.ask, reactions);
      if (!c) return;
      e.choose(side, c);
    }
  }

  /** What one that does not listen does by itself: it never swaps, uses items or runs away for its trainer. */
  private itsOwn(e: Engine): Choice {
    const ask = e.b.ask!;
    return decide(e, { ...ask, options: ask.options.filter((o) => ITS_OWN.has(o.type)) }, this.rng);
  }

  /** The trainer's choice. With one that does not listen: what a trainer does alone, or "let": it does as it likes. */
  private take(e: Engine, choice: Choice | { type: "let" }) {
    const unruly = e.b.ask?.side === 0 && e.b.ask.kind === "act" && e.b.ask.unruly;
    if (choice.type !== "let") {
      if (unruly && ITS_OWN.has(choice.type)) throw bad("non ti ascolta: per questo round fa di testa sua");
      e.choose(0, choice);
      return;
    }
    if (!unruly) throw bad("ti ascolta: dagli un ordine");
    // Will spent by itself comes before what it does with it.
    for (let c: Choice | null = null; (!c || c.type === "will") && e.b.ask?.side === 0 && e.b.ask.kind === "act";) {
      c = this.itsOwn(e);
      e.choose(0, c);
    }
  }

  private save(id: string, seq: number, e: Engine) {
    this.sql.exec("INSERT INTO pk_battle_steps (battle_id, seq, state_json, events_json) VALUES (?, ?, ?, ?)", id, seq, JSON.stringify(e.b), JSON.stringify(e.events));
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

  choose(trainerId: string, seq: number, choice: Choice | { type: "let" }) {
    const { row, step } = this.at(trainerId, seq);
    const e = new Engine(JSON.parse(step.state_json!) as Battle, JSON.parse(row.book_json) as Book, randomDice(this.rng));
    this.take(e, choice);
    this.advance(e, row.reactions);
    this.tx(() => {
      this.save(row.id, seq + 1, e);
      if (e.b.over) this.sql.exec("UPDATE pk_battles SET ended_at = ? WHERE id = ?", now(), row.id);
    });
  }

  /** Back to before the last choice. */
  undo(trainerId: string, seq: number) {
    const { row } = this.at(trainerId, seq);
    const before = this.sql.exec<StepRow>("SELECT seq, state_json, events_json FROM pk_battle_steps WHERE battle_id = ? AND seq = ?", row.id, seq - 1).toArray()[0];
    if (!before?.state_json) throw bad("non si può tornare più indietro di così");
    this.tx(() => {
      this.sql.exec("DELETE FROM pk_battle_steps WHERE battle_id = ? AND seq = ?", row.id, seq);
      this.sql.exec("DELETE FROM pk_battle_tells WHERE battle_id = ? AND seq >= ?", row.id, seq);
      this.sql.exec("UPDATE pk_battles SET ended_at = NULL WHERE id = ?", row.id);
    });
  }

  /** How its Pokémon reacts by itself: counts from now, also for a question already on the table. */
  react(trainerId: string, reactions: Order) {
    const row = this.battle(trainerId);
    if (!row) throw new Error("not_found: non c'è nessuna lotta");
    this.sql.exec("UPDATE pk_battles SET reactions = ? WHERE id = ?", reactions, row.id);
    const step = this.step(row.id);
    const e = new Engine(JSON.parse(step.state_json!) as Battle, JSON.parse(row.book_json) as Book, randomDice(this.rng));
    if (e.b.ask?.side !== 0 || !ordered(e, e.b.ask, reactions)) return;
    this.advance(e, reactions);
    this.tx(() => {
      this.save(row.id, step.seq + 1, e);
      if (e.b.over) this.sql.exec("UPDATE pk_battles SET ended_at = ? WHERE id = ?", now(), row.id);
    });
  }

  remove(trainerId: string) {
    for (const t of ["pk_battle_steps", "pk_battle_tells"]) this.sql.exec(`DELETE FROM ${t} WHERE battle_id IN (SELECT id FROM pk_battles WHERE trainer_id = ? AND kind = ?)`, trainerId, this.kind);
    this.sql.exec("DELETE FROM pk_battles WHERE trainer_id = ? AND kind = ?", trainerId, this.kind);
  }

  // ---------- the story's battles ----------

  /** The battle as it stands, for whoever settles it or tells it. */
  open(trainerId: string): { id: string; seq: number; engine: Engine; meta: Record<string, unknown> } | null {
    const row = this.battle(trainerId);
    if (!row) return null;
    const step = this.step(row.id);
    return { id: row.id, seq: step.seq, engine: new Engine(JSON.parse(step.state_json!) as Battle, JSON.parse(row.book_json) as Book, randomDice(this.rng)), meta: JSON.parse(row.meta_json ?? "{}") as Record<string, unknown> };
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
      this.save(row.id, step.seq + 1, e);
      this.sql.exec("UPDATE pk_battles SET ended_at = ? WHERE id = ?", now(), row.id);
    });
    return step.seq + 1;
  }

  /** A Ball on the wild one already down: one more step, that can be taken back like the others. */
  ballAfter(trainerId: string, seq: number, item: string) {
    const { row, step } = this.at(trainerId, seq);
    const e = new Engine(JSON.parse(step.state_json!) as Battle, JSON.parse(row.book_json) as Book, randomDice(this.rng));
    e.sealFallen(item);
    this.tx(() => this.save(row.id, seq + 1, e));
  }

  /** What happened after a step, line by line. */
  eventsSince(battleId: string, seq: number): (Event & { step: number })[] {
    return this.sql.exec<StepRow>("SELECT seq, NULL AS state_json, events_json FROM pk_battle_steps WHERE battle_id = ? AND seq > ? ORDER BY seq", battleId, seq).toArray().flatMap((s) => (JSON.parse(s.events_json) as Event[]).map((x) => ({ ...x, step: s.seq })));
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
    const steps = this.sql.exec<StepRow>("SELECT seq, NULL AS state_json, events_json FROM pk_battle_steps WHERE battle_id = ? ORDER BY seq DESC LIMIT 40", row.id).toArray().reverse();
    const log = steps.flatMap((s) => (JSON.parse(s.events_json) as Event[]).map((x) => ({ ...x, step: s.seq }))).filter((x) => x.only === undefined || x.only === 0).slice(-LINES);
    const back = this.sql.exec("SELECT 1 FROM pk_battle_steps WHERE battle_id = ? AND seq = ? AND state_json IS NOT NULL", row.id, step.seq - 1).toArray().length > 0;
    return { id: row.id, seq: step.seq, reactions: row.reactions, can_undo: back, tells: this.kind === "story" ? this.tells(row.id) : [], ...battleView(new Engine(JSON.parse(step.state_json!) as Battle, JSON.parse(row.book_json) as Book, randomDice(this.rng))), log };
  }
}

const STATUS_BADGE: Record<Status, string> = {
  bruciatura: "Bruciatura", paralisi: "Paralisi", congelamento: "Congelamento", veleno: "Avvelenamento", intossicazione: "Intossicazione", sonno: "Sonno", confusione: "Confusione", tentennamento: "Tentenna", infatuazione: "Infatuazione",
};
const MARK_BADGE: Record<string, string> = {
  curse: "Maledetto", trap: "Intrappolato", block: "Bloccato", leech: "Semi addosso", regrow: "Recupera ogni round", agile: "Schiva 5 volte", seen: "Non può schivare", taunt: "Provocato", torment: "Tormentato", no_heal: "Non si cura", focus: "Concentrato",
  hidden: "Fuori portata", no_ability: "Abilità spenta", slow: "Ultimo a muoversi", ground_free: "Sospeso da terra", grounded: "Portato a terra",
};
const statName = (s: string) => (s === "difesa_speciale" ? "Difesa Speciale" : label(s));

/** What anyone can see on a Pokémon, in words. */
function badges(m: Mon, book: Book): { text: string; kind: "bad" | "good" | "info" }[] {
  const out: { text: string; kind: "bad" | "good" | "info" }[] = [];
  for (const [k, v] of Object.entries(m.status) as [Status, { n: number }][]) out.push({ text: `${STATUS_BADGE[k]}${k === "bruciatura" ? ` ${v.n}°` : k === "congelamento" ? ` (ghiaccio ${v.n} PS)` : ""}`, kind: "bad" });
  const stats = [...new Set([...Object.keys(m.up), ...Object.keys(m.down), ...Object.keys(m.own)])] as Stat[];
  for (const s of stats) {
    const n = (m.up[s] ?? 0) + (m.own[s] ?? 0) - (m.down[s] ?? 0);
    if (n) out.push({ text: `${statName(s)} ${n > 0 ? "+" : "−"}${Math.abs(n)}`, kind: n > 0 ? "good" : "bad" });
  }
  if (m.blur) out.push({ text: `Precisione −${m.blur} successi`, kind: "bad" });
  if (m.shield) out.push({ text: "Protetto", kind: "good" });
  if (m.charge) out.push({ text: `Carica ${book.moves[m.charge.move]?.name}`, kind: "info" });
  if (m.recharge) out.push({ text: "Deve riprendere fiato", kind: "bad" });
  if (m.frenzy) out.push({ text: "Frenesia", kind: "info" });
  if (m.yawn) out.push({ text: "Sta per addormentarsi", kind: "bad" });
  if (m.disabled) out.push({ text: `${book.moves[m.disabled]?.name} inibita`, kind: "bad" });
  for (const [k, text] of Object.entries(MARK_BADGE)) if (m.marks[k]) out.push({ text, kind: ["regrow", "agile", "focus", "ground_free", "hidden"].includes(k) ? "good" : "bad" });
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
export function battleView(e: Engine) {
  const { b, book } = e;
  const seen = (m: Mon) => ({ id: m.id, name: m.name, species: m.species, types: m.types, portrait: m.portrait, sprite: m.sprite, rank: m.rank, acts: m.acts, done: m.done, badges: badges(m, book) });
  const foe = e.active(1);
  const mine = Object.values(b.mons).filter((m) => m.side === 0);
  const theirs = Object.values(b.mons).filter((m) => m.side === 1);
  const move = (id: string) => {
    const m = book.moves[id]!;
    return { name: m.name, move_type: m.type, category: m.category, effect: m.effect, coverage: m.coverage, manual: m.fx.manual, repeat: m.fx.repeat };
  };
  const ball = (o: Extract<Option, { type: "ball" }>) => ({ ...o, name: book.items[o.item]!.name, qty: b.sides[0].bag.find((i) => i.id === o.item)?.qty ?? 0 });
  const option = (o: Option) => ("move" in o ? { ...o, ...move(o.move) } : o.type === "item" ? { ...o, name: book.items[o.item]!.name, effect: book.items[o.item]!.effect, doses: b.sides[0].bag.find((i) => i.id === o.item)?.doses ?? null, qty: b.sides[0].bag.find((i) => i.id === o.item)?.qty ?? 0 } : o.type === "ball" ? ball(o) : o);
  const ask = b.ask?.side === 0 ? {
    kind: b.ask.kind, mon: b.ask.mon, unruly: !!b.ask.unruly, options: b.ask.unruly ? [{ type: "let" as const }, ...b.ask.options.filter((o) => !ITS_OWN.has(o.type)).map(option)] : b.ask.options.map(option),
    ...(b.ask.play ? { play: { ...b.ask.play, by_name: e.mon(b.ask.play.by).name, name: book.moves[b.ask.play.move]!.name, move_type: book.moves[b.ask.play.move]!.type, category: book.moves[b.ask.play.move]!.category, effect: book.moves[b.ask.play.move]!.effect } } : {}),
  } : null;
  return {
    kind: b.kind, round: b.round,
    weather: b.weather && { kind: b.weather.kind, name: WEATHER_NAME[b.weather.kind], left: b.weather.left < SCENE ? b.weather.left : null },
    terrain: b.terrain && { kind: b.terrain.kind, name: TERRAIN_NAME[b.terrain.kind], left: b.terrain.left < SCENE ? b.terrain.left : null },
    order: e.order().map((m) => ({ id: m.id, name: m.name, side: m.side })),
    me: {
      name: b.sides[0].name, active: b.sides[0].active, field: fieldOf(b, 0),
      mons: mine.map((m) => ({
        ...seen(m), gap: m.gap ?? 0, hp: { now: m.hp, max: m.max }, will: { now: m.will, max: m.will_max }, pain: m.hp > 0 ? e.pain(m) : 0,
        ability: m.ability ? { name: book.abilities[m.ability]?.name ?? m.ability, effect: book.abilities[m.ability]?.effect ?? "", auto: !!book.abilities[m.ability]?.fx } : null,
        held: m.held ? { name: book.items[m.held]?.name ?? m.held, effect: book.items[m.held]?.effect ?? "", auto: !!book.items[m.held]?.fx || !!book.items[m.held]?.berry } : null,
      })),
    },
    foe: {
      name: b.sides[1].name, trainer: b.sides[1].trainer !== null, left: theirs.filter((m) => m.hp > 0).length, total: theirs.length, field: fieldOf(b, 1),
      active: foe && { ...seen(foe), hp: Math.ceil((foe.hp / foe.max) * 20) * 5 },
    },
    ask, over: b.over && { result: b.over.winner === 0 ? "won" : b.over.winner === 1 ? "lost" : "even", why: b.over.why, caught: !!b.caught, balls: e.afterBalls().map(ball) },
  };
}
