import { newId } from "../../auth";
import { block, render, type Block } from "../../context/budget";
import { leaks, safeInvite, withInvite } from "../../match/npcs";
import { cutRepeats, samePerson, told, wornWords } from "../../match/repeats";
import { safePurpose } from "../../match/spoilers";
import type { TurnInfo, TurnRow } from "../../match/turn";
import { estimateTokens } from "../../text/normalize";
import type { PokeroleArena, Foe } from "./arena";
import { CHALLENGES, type Challenge, type Choice, type Engine, type Event, type Gear, type Mon, type Place } from "./battle";
import type { ItemEntry, Kind, SpeciesEntry } from "./data";
import { foeCount, foeRank, groupRank, hordeCount, keyOf, type Habitat, outcomeOf, OUTCOME, pokemonCheck, prizeMoney, trainerCheck, trainingPoints, typesOf, type Level, type Outcome } from "./encounters";
import { contestOver, contestView, finished, liked, openContest, perform, PHASES, purse, ranking, showDice, SHOWS, type Contest, type Showing } from "./contest";
import type { Order } from "./opponent";
import { askJson, firstLines, lastLines, type Llm } from "./calls";
import { PokeroleCoach, type GrowAct } from "./coach";
import { Director, type Fronts, type Where } from "./direction";
import { armed, climbText, facedAs, MEDALS, officialText, grownUp, named, reward, roadText, START, typeIn, wayOf, type Climb, type Cup, type Faced, type Official, gymKey, gymOf, passed, tried, type Trials } from "./league";
import { crystalOf, GEAR, MEGA_STONE, TERA_CRYSTAL, WORN } from "./powers";
import { chart, findArea, firstMap, mapText, NO_MAP, type WorldMap } from "./map";
import { ends, missions, roadSecrets, RoadSchema, roadsText, roadView, settle, unwritten, type Mission } from "./roads";
import { evolutionNote, gapOf, HARDEST, SESSION_HOURS, trainTogether, type Machine } from "./growth";
import { calledBalls, freshen, inWords, onlyFacts, PlanSchema, staysDown, SummarySchema, wantsContest, whole, withoutAnimals, wrong, type Plan } from "./plan";
import { BATTLE, EVOLUTION, NARRATOR, OOG, PLANNER, ROAD, SUMMARY } from "./prompts";
import { abilityOf, knownMoves, label, pokemonStats, rankIndex, trainerStats, type Pokemon, type Spread, type Trainer } from "./rules";
import { fullSheet, shortSheet, voiceOf, type Around, type Face, type Known, type Person } from "./people";
import { RANKS, type PokeroleSettings, type Rank } from "./settings";
import type { Dex, PokeroleTable, Pocket } from "./table";
import { advance, dayOf, eightsIn, hourOf, lightOf, momentOf, readHour, sayPassed, saySpan, sayTime, startOf } from "./time";

// The story of a Pokérole match (docs/PIANO_POKEROLE.md, phase 5): the round of declarations, the Master's turn
// (plan → narrate), checks, encounters, battles, Center and shop. It lives inside the MatchDO, next to the Cthulhu
// Master and apart from it: they share the messages, the turns, the job queue and the notifications (`Host`).
// Where the story goes is prepared above the turns: scenario, master plan, session preparation (direction.ts).
//
// A turn first asks for the dice, if any; then, with the results, it tells everything once. Whatever a turn does
// to teams, bags and memory is written together with its telling, and undone with it (`pk_snapshots`).

/** Tokens of each part of a call (docs/PIANO_POKEROLE.md, 7: measured in phase 5). */
export const LIMITS = {
  summary: 1_100, facts: 1_400, people: 1_400, trainers: 2_600,
  /** The well-known people of the setting: who is here, and a few who could turn up. */
  world: 900,
  /** The summary call: teams and goals, for the bonds and the goals it proposes. */
  teams: 900,
  recentPlanner: 6_000, recentNarrator: 3_000, action: 2_500,
  /** Gyms, and those already fought. */
  road: 700,
  /** The areas of the map, nearest first. */
  map: 350,
  /** The roads near here: who lives there, whom one meets, what they hide. */
  roads: 550,
  /** A battle call: what happened in the round. */
  battleFacts: 650,
} as const;
export const OUT = { planner: 1_500, narrator: 750, battle: 220, battleMany: 320, summary: 2_400, oog: 250, evolution: 260, road: 700 } as const;
/** What a leader gives with some medals: a machine for one use, then one for ever. */
const GYM_PRIZES = ["dt-mossa-base", "mt-mossa-base"] as const;
/** Turns between two summaries; when a day ends, fewer are enough. */
const SUMMARY_EVERY = 12;
const SUMMARY_AT_NIGHT = 5;
/** Turns that can be undone. */
const SNAPSHOTS = 12;
/** Well-known people who could turn up, offered to a turn. */
const NEAR = 4;

export interface Host {
  sql: SqlStorage;
  tx: <T>(f: () => T) => T;
  table: PokeroleTable;
  fights: PokeroleArena;
  rng: () => number;
  llm: Llm;
  enqueue(kind: string, payload: Record<string, unknown>): void;
  data(ids: Partial<Record<Kind, string[]>> & { fight?: boolean }): Promise<Dex>;
  /** Every species of a line. */
  family(species: string): Promise<SpeciesEntry[]>;
  /** The moves a machine can teach to these types. */
  teachable(types: string[], power: Machine["power"]): Promise<string[]>;
  settings(): Promise<PokeroleSettings>;
  meet(q: { names: string[]; named?: string[]; types: string[]; ranks: string[]; region: string; n: number; legends: boolean; not?: string[] }): Promise<string[]>;
  named(kind: Kind, names: string[]): Promise<(string | null)[]>;
  /** The well-known people who matter now, and who somebody is with the face they have (people.ts). */
  around(q: Around): Promise<{ here: (Person & { mons: string[] })[]; near: Person[] }>;
  cast(names: Known[], q: Around): Promise<{ name: string; person: Person | null; face: Face | null }[]>;
  shop(): Promise<string>;
  running(): TurnRow | undefined;
  fail(turnId: number, error: string): void;
  turnInfo(): TurnInfo | null;
  /** To the phones: the Master has answered; who has a check to make, who is challenged. */
  notify(text: string, checks: string[], challenged: { id: string; attacker: string }[]): void;
  /** To one phone: in a battle fought together, the choice is now theirs. */
  turnOf(trainerId: string, round: number): void;
  /** The daily reminder starts to count when someone has spoken. */
  remind(): void;
}

interface Scene { luogo: string; momento: string; meteo: string; presenti: string[]; ambiente: string | null; centro: boolean; negozio: boolean; hours: number }
interface Memory { summary: string; episodes: string[]; facts: string[]; people: Record<string, string> }
interface CheckAsk {
  id: string; trainer: string; who: string; pokemon: string | null; label: string; dice: number; minus: number; need: number; purpose: string;
  done: { rolled: number[]; net: number; outcome: Outcome; will: boolean } | null;
  /** Will spent for the scene: a die to roll again; pain that is not felt. */
  luck?: boolean; eased?: number;
}
/** Will spent for a whole scene (p. 28): it holds until the place changes, or for some hours. */
interface Strain { place: string; at: number; luck?: boolean; pain?: number }
const SCENE_HOURS = 6;
interface Encounter {
  id: string; trainer: string; kind: "wild" | "trainer"; species: string[]; names: string[]; rank: Rank; level: Level; opponent: string | null; forced: boolean;
  status: "aperto" | "lotta";
  /** Turns gone by without anybody minding it: after a few it goes its way. */
  age: number;
  /** For the page: the wild one, or the one a challenger has beside them. */
  look?: { portrait: string | null; types: string[]; name?: string };
  /** The challenger, in the Master's words: who they are and what they say. */
  intro?: string;
  // Since phase 7.
  /** The companions in it with `trainer`. */
  party?: string[];
  /** Who has already said how they go in: it starts when everybody has. */
  going?: Record<string, Going>;
  challenge?: Challenge | null;
  /** The challenger's sprite. */
  face?: Face | null;
  /** An official challenge, and two at a time. */
  official?: Official;
  double?: boolean;
}
interface Going { team: string[]; reactions: Order; slots: number; inside: boolean; ambush?: boolean }
/** "Orsola, la guardiana": the name alone. */
const shortName = (n: string) => n.split(/[,(]/)[0]!.trim();
const partyOf = (e: Encounter) => [e.trainer, ...(e.party ?? [])];
/** What there is to hide behind, in each kind of place. */
const COVER: Record<Habitat, Place["cover"]> = { citta: 2, foresta: 2, montagna: 2, grotta: 2, vulcano: 1, ghiaccio: 1, pianura: 0, deserto: 0, acqua: 0 };
/** A training session (growth.ts), already rolled: it is one of the plays, and pays when the turn is told. */
interface Training {
  trainer: string; label: string; coach: string; difficulty: number;
  /** The trainer's own roll; null = no one made it, nothing to guide. */
  net: number | null; rolled: number[]; food: string | null; meal: string | null;
  results: { id: string; name: string; rolls: number[][]; ok: boolean; points: number }[];
}
interface Meta { pass?: boolean; event?: string; asks?: unknown; check?: unknown; train?: Training }
interface Fought { won?: boolean; trainer: string; text: string; trainers?: string[]; contest?: boolean }
interface State {
  notes: string; memory: Memory; fronts: Fronts; where: Where | null; scene: Scene; checks: CheckAsk[]; encounters: Encounter[]; fought: Fought[]; direction: string[];
  /** The plays waiting for their dice. */
  held: number[];
  /** Minutes from the midnight before the first day (time.ts). */
  clock: number | null;
  /** The last day each trainer held a training session. */
  trained: Record<string, number>;
  /** The last turn already in the summary. */
  summarized: number;
  /** The face of each person the players have met, by name: it never changes. */
  faces: Record<string, Face>;
  // Since phase 9 (league.ts).
  climb: Record<string, Climb>;
  faced: Record<string, Faced>;
  /** The one-of-a-kind who already travel with somebody: they are not met again. */
  legends: string[];
  /** The last turn a rare gift was made. */
  gifted: number;
  /** The areas known so far (map.ts). */
  map: WorldMap;
  trials: Trials;
  /** Will spent for the scene, by who spent it. */
  strain: Record<string, Strain>;
  /** Who walks outside the Ball, by trainer; one not here yet has the first of the team beside. */
  out: Record<string, string[]>;
  contest: (Contest & { age: number }) | null;
}
const EMPTY: State = {
  notes: "", memory: { summary: "", episodes: [], facts: [], people: {} }, fronts: {}, where: null,
  scene: { luogo: "", momento: "", meteo: "", presenti: [], ambiente: null, centro: false, negozio: false, hours: 0 }, checks: [], encounters: [], fought: [], direction: [], held: [],
  clock: null, trained: {}, summarized: 0, faces: {}, climb: {}, faced: {}, legends: [], gifted: 0, map: NO_MAP, strain: {}, out: {}, contest: null, trials: {},
};

interface Party { id: string; key: string | null; trainer: Trainer; team: { id: string; pokemon: Pokemon }[]; bag: { id: string; qty: number; doses: number | null }[]; big: { id: string; qty: number }[]; gear?: Gear }
type Msg = { id: number; role: string; character_id: string | null; display_name: string | null; content: string; meta_json: string | null; turn_id: number | null };
const metaOf = (m: { meta_json: string | null }) => JSON.parse(m.meta_json ?? "{}") as Meta;

const now = () => new Date().toISOString();
const bad = (text: string) => new Error(`bad_request: ${text}`);
/** Dice a meal adds to the next task of a training session. */
const mealDice = (i: ItemEntry) => Number(/(\d+) dad[oi][^.]*allenamento/i.exec(`${i.description} ${i.effect ?? ""}`)?.[1] ?? 0);
const RESULT = { won: "vinta", lost: "persa", fled: "interrotta" } as const;
/** Problems that outlast a battle. */
export const LASTING = ["bruciatura", "paralisi", "congelamento", "veleno", "intossicazione", "sonno"] as const;
const STATUS_WORDS: Record<string, string> = { bruciatura: "scottato", paralisi: "paralizzato", congelamento: "congelato", veleno: "avvelenato", intossicazione: "intossicato", sonno: "addormentato" };

export class PokeroleStory {
  /** Scenario, master plan and session preparation. */
  readonly director: Director;
  /** What makes a Pokémon grow. */
  readonly coach: PokeroleCoach;
  constructor(private h: Host) {
    this.coach = new PokeroleCoach({ table: h.table, data: h.data, family: h.family, named: h.named, teachable: h.teachable, settings: h.settings, rng: h.rng, light: () => (this.told() ? lightOf(this.clock()) : null) });
    this.director = new Director({
      sql: h.sql, tx: h.tx, llm: h.llm, enqueue: h.enqueue,
      notes: () => this.get("notes"),
      trainers: async () => {
        const settings = await h.settings();
        const players = this.players();
        const dex = await this.dexOf(players);
        return { names: players.map((p) => p.trainer.name), region: settings.region, text: players.map((p) => this.card(p, dex, settings, true, 1_500)).join("\n\n") };
      },
      memory: () => this.get("memory"), recent: () => this.recent(new Set()), place: () => this.sceneText(this.players()),
      fronts: (next) => (next && this.set("fronts", next), next ?? this.get("fronts")),
      where: (next) => (next !== undefined && this.set("where", next), next === undefined ? this.get("where") : next),
    });
  }
  private get sql() {
    return this.h.sql;
  }

  // ---------- what the story remembers ----------

  private get<K extends keyof State>(key: K): State[K] {
    const r = this.sql.exec<{ value_json: string }>("SELECT value_json FROM pk_story WHERE key = ?", key).toArray()[0];
    return r ? (JSON.parse(r.value_json) as State[K]) : structuredClone(EMPTY[key]);
  }
  private set<K extends keyof State>(key: K, value: State[K]) {
    this.sql.exec("INSERT INTO pk_story (key, value_json) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value_json = excluded.value_json", key, JSON.stringify(value));
  }

  /** What time it is. A story of before the clock starts it from its own words. */
  private clock(): number {
    const s = this.get("scene");
    return this.get("clock") ?? startOf(s.momento, s.hours);
  }

  begun(): boolean {
    return this.sql.exec("SELECT 1 FROM turns WHERE mode = 'opening' AND status <> 'undone' LIMIT 1").toArray().length > 0;
  }
  private told(): boolean {
    return this.sql.exec("SELECT 1 FROM turns WHERE mode = 'opening' AND status = 'done' LIMIT 1").toArray().length > 0;
  }

  /** The trainers whose player sits at the table: the ones the story waits for. */
  private players(): Party[] {
    const seats = new Map(this.sql.exec<{ character_id: string; player_key_hash: string }>("SELECT character_id, player_key_hash FROM seats").toArray().map((s) => [s.character_id, s.player_key_hash]));
    return this.h.table.trainerIds().filter((id) => seats.has(id)).map((id) => ({ id, key: seats.get(id)!, ...this.h.table.fighters(id) }));
  }

  private message(role: "player" | "master" | "system" | "oog_question" | "oog_answer", content: string, o: { who?: string | null; name?: string; meta?: unknown; turn?: number | null } = {}): number {
    return this.sql.exec<{ id: number }>(
      "INSERT INTO messages (turn_id, role, character_id, display_name, content, created_at, meta_json) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id",
      o.turn ?? null, role, o.who ?? null, o.name ?? null, content, now(), o.meta ? JSON.stringify(o.meta) : null,
    ).one().id;
  }

  // ---------- the round: who has spoken, who is awaited ----------

  private saidSince(): Msg[] {
    return this.sql.exec<Msg>("SELECT id, role, character_id, display_name, content, meta_json, turn_id FROM messages WHERE role = 'player' AND hidden = 0 AND closed = 0 AND turn_id IS NULL ORDER BY id").toArray();
  }

  /**
   * Who the story waits for, and why. Checks come first; then the battles under way; otherwise a word from everyone.
   * After a battle the Master goes on at once, with what the others have said in the meantime.
   */
  private round(): { phase: "tiri" | "lotta" | "concorso" | "giocate"; waiting: string[]; declared: string[]; ready: boolean } {
    const players = this.players();
    const said = this.saidSince();
    const declared = [...new Set(said.map((m) => m.character_id!))];
    const checks = this.get("checks");
    if (checks.length) {
      const waiting = [...new Set(checks.filter((c) => !c.done && players.some((p) => p.id === c.trainer)).map((c) => c.trainer))];
      return { phase: "tiri", waiting, declared, ready: !waiting.length };
    }
    const battles = this.get("encounters").filter((e) => e.status === "lotta");
    const fighting = battles.flatMap(partyOf).filter((id) => players.some((p) => p.id === id));
    // Of a battle fought together only who has to choose is awaited.
    const choosing = battles.flatMap((e) => this.h.fights.waiting(e.trainer)).filter((id) => fighting.includes(id));
    const fought = this.get("fought").length > 0;
    if (fighting.length) {
      const idle = fought ? [] : players.filter((p) => !fighting.includes(p.id) && !declared.includes(p.id)).map((p) => p.id);
      return { phase: "lotta", waiting: [...choosing, ...idle], declared, ready: false };
    }
    if (fought) return { phase: "lotta", waiting: [], declared, ready: true };
    const c = this.get("contest");
    if (c && Object.values(c.entries).some((e) => !e.out)) return { phase: "concorso", waiting: c.party.filter((id) => (!c.entries[id] || !finished(c.entries[id])) && players.some((p) => p.id === id)), declared, ready: false };
    const waiting = players.filter((p) => !declared.includes(p.id)).map((p) => p.id);
    return { phase: "giocate", waiting, declared, ready: !waiting.length && declared.length > 0 };
  }

  /** For the daily reminder. */
  awaited(): string[] {
    return this.told() && !this.h.running() ? this.round().waiting : [];
  }

  /** The Master answers when nobody is awaited any more; `force`: the admin sends it as it is. */
  private go(force = false): boolean {
    if (this.h.running() || !this.told()) return false;
    const r = this.round();
    if (!r.ready && !force) return false;
    const said = this.saidSince();
    const checks = this.get("checks");
    if (r.phase === "lotta" && !r.ready) throw bad("c'è una lotta in corso: la storia aspetta che finisca");
    if (r.phase === "concorso") {
      if (force) throw bad("c'è un concorso in corso: la storia aspetta che finisca");
      return false;
    }
    if (!said.length && !checks.length && !this.get("fought").length) {
      if (force) throw bad("nessuno ha ancora detto che cosa fa");
      return false;
    }
    if (!checks.length && !this.get("fought").length && said.every((m) => metaOf(m).pass)) {
      for (const m of said) this.sql.exec("UPDATE messages SET closed = 1 WHERE id = ?", m.id);
      this.message("system", "Nessuno fa niente: la storia resta ferma qui. Scrivete che cosa fanno i vostri allenatori.");
      return false;
    }
    this.begin(checks.length ? "roll" : this.get("fought").length ? "battle" : "narrative", said[0]?.character_id ?? checks[0]?.trainer ?? this.get("fought")[0]!.trainer, said.map((m) => m.id));
    return true;
  }

  private begin(mode: "opening" | "narrative" | "roll" | "battle", actor: string, said: number[]) {
    if (this.h.running()) throw new Error("turn_in_progress: il Master sta già rispondendo");
    const id = this.sql.exec<{ id: number }>(
      "INSERT INTO turns (status, mode, actor_character_id, trigger_message_id, step, started_at) VALUES ('running', ?, ?, ?, 'queued', ?) RETURNING id", mode, actor, said[0] ?? null, now(),
    ).one().id;
    this.sql.exec("INSERT INTO pk_snapshots (turn_id, data_json) VALUES (?, ?)", id, this.h.table.snapshot());
    this.sql.exec("DELETE FROM pk_snapshots WHERE turn_id <= ?", id - SNAPSHOTS);
    for (const m of said) this.sql.exec("UPDATE messages SET turn_id = ? WHERE id = ?", id, m);
    this.h.enqueue("pk_turn", { turn_id: id });
  }

  // ---------- what players and admin do ----------

  /** Admin: the story begins, from a few lines (region, tone, goal), or from nothing. */
  start(notes: string, script = "") {
    if (this.begun()) throw bad("la storia è già cominciata");
    const players = this.players();
    if (!players.length) throw bad("serve almeno un allenatore al tavolo");
    this.h.tx(() => {
      this.set("notes", notes);
      this.director.begin(script);
      this.begin("opening", players[0]!.id, []);
    });
  }

  private mustTell(): void {
    if (!this.told()) throw bad("la storia non è ancora cominciata");
    if (this.h.running()) throw new Error("turn_in_progress: il Master sta rispondendo, aspetta il suo turno");
  }

  say(trainerId: string, content: string, pass: boolean) {
    this.speak(trainerId, pass ? "Non faccio nulla." : content, pass ? { pass: true } : null);
  }

  /** What a player does, in the round of plays: the Master answers when everyone has. */
  private speak(trainerId: string, content: string, meta: Meta | null) {
    this.mustTell();
    if (this.inBattle(trainerId)) throw bad("stai lottando: finisci la lotta, poi racconti che cosa fai");
    const entry = this.get("contest")?.entries[trainerId];
    if (entry && !finished(entry)) throw bad("sei in gara: finisci il concorso, poi racconti che cosa fai");
    const { trainer } = this.h.table.fighters(trainerId);
    this.h.tx(() => {
      if (this.get("checks").some((c) => c.trainer === trainerId && !c.done)) throw bad("prima fai il tiro che il Master ti ha chiesto");
      this.message("player", content, { who: trainerId, name: trainer.name, ...(meta ? { meta } : {}) });
      this.go();
    });
    this.h.remind();
  }

  // ---------- growing ----------

  /** A Pokémon changes between one turn and the next, or before the story begins: never in the middle of either. */
  private still(trainerId: string) {
    this.free(trainerId);
    if (this.begun()) this.mustTell();
  }
  async grow(trainerId: string, a: GrowAct): Promise<void> {
    const done = await this.coach.act(trainerId, a, () => this.still(trainerId));
    if (!this.told()) return;
    const face = (s: SpeciesEntry) => ({ name: s.full_name, types: s.types, portrait: s.portrait });
    const id = this.message("system", done.text, { who: trainerId, meta: done.evolved ? { event: "evolution", evolution: { name: done.evolved.name, from: face(done.evolved.from), to: face(done.evolved.to) } } : { event: "growth" } });
    if (done.evolved) this.h.enqueue("pk_evolution", { message_id: id, trainer: trainerId, pokemon: a.pokemon, from: done.evolved.from.id });
  }
  async promote(trainerId: string, spread: Spread, goals: string[]): Promise<void> {
    const done = await this.coach.promote(trainerId, spread, goals, () => this.still(trainerId));
    if (this.told()) this.message("system", done.text, { who: trainerId, meta: { event: "growth" } });
  }

  /** The evolution, seen: a few lines of the Master's, right after it. */
  async tellEvolution(messageId: number, trainerId: string, pokemonId: string, from: string): Promise<void> {
    const alive = () => this.sql.exec("SELECT 1 FROM messages WHERE id = ? AND hidden = 0", messageId).toArray().length > 0;
    if (!alive()) return;
    const { trainer, pokemon } = this.h.table.one(pokemonId, trainerId);
    const { species } = await this.h.data({ species: [from, pokemon.species] });
    const [a, z] = [species[from], species[pokemon.species]];
    if (!a || !z || a.id === z.id) return;
    const look = (s: SpeciesEntry) => `${s.full_name}: ${s.types.join(" e ")}, ${s.category}${s.height_m ? `, alto circa ${s.height_m} m` : ""}. ${s.description.replace(/\s+/g, " ").slice(0, 260)}`;
    const s = this.get("scene");
    const text = await this.h.llm("pk_evolution", EVOLUTION.version, EVOLUTION.text, render([
      block("chi", `${pokemon.nickname || a.full_name}, Natura ${pokemon.nature}, il Pokémon di ${trainer.name}.`),
      block("prima", look(a)), block("dopo", look(z)),
      block("dove", [`${s.luogo || "All'aperto"}${s.meteo ? `, ${s.meteo}` : ""}, ${momentOf(this.clock())}.`, this.recent(new Set([messageId])).filter((l) => l.startsWith("[Master]")).at(-1)?.split(/(?<=[.!?…])\s/).slice(-3).join(" ") ?? ""].filter(Boolean).join("\n")),
    ]), { maxTokens: OUT.evolution, temperature: 0.9 });
    // Taken back while it was being written: it never happened.
    if (!text.trim() || !alive()) return;
    this.message("master", text.replace(/\*\*/g, "").trim(), { name: "Master", meta: { clock: { text: sayTime(this.clock()), passed: "" }, evolution: messageId } });
  }

  // ---------- training (rulebook p. 111) ----------

  /** Why this trainer cannot train now; null = it can. */
  private noTraining(trainerId: string): string | null {
    const mine = (m: Msg) => m.character_id === trainerId && !!metaOf(m).train;
    const waiting = [...this.saidSince(), ...this.get("held").flatMap((id) => this.sql.exec<Msg>("SELECT id, role, character_id, display_name, content, meta_json, turn_id FROM messages WHERE id = ? AND hidden = 0", id).toArray())];
    if (this.get("trained")[trainerId] === dayOf(this.clock()) || waiting.some(mine)) return "per oggi la squadra si è già allenata: si può una volta al giorno";
    if (this.get("encounters").some((e) => partyOf(e).includes(trainerId))) return "non è il momento: hai qualcuno davanti";
    return null;
  }

  /** What the page needs to choose a session: dice of each, and who will not listen. */
  async training(trainerId: string) {
    const settings = await this.h.settings();
    const { species, items } = await this.dexOf(this.players().filter((p) => p.id === trainerId));
    const { trainer, team, bag, big } = this.h.table.fighters(trainerId);
    const st = trainerStats(trainer, settings);
    const dice = (check: (a: string, s: string) => { dice: number; minus: number } | null, skills: string[], attributes: string[]) => Object.fromEntries(attributes.map((a) => [a, Object.fromEntries(skills.map((s) => [s, check(a, s)?.dice ?? 0]))]));
    return {
      why: this.told() ? this.noTraining(trainerId) : "la storia non è ancora cominciata", hours: SESSION_HOURS, hardest: HARDEST,
      trainer: { name: trainer.name, dice: dice((a, s) => trainerCheck(trainer, a, s, settings), Object.keys(st.skills), [...Object.keys(st.attributes), ...Object.keys(st.social)]) },
      team: team.flatMap(({ id, pokemon: p }) => {
        const s = species[p.species];
        if (!s) return [];
        const values = pokemonStats(p, s, settings);
        const gap = gapOf(trainer.rank, p.rank);
        return [{
          id, name: p.nickname || s.full_name, types: s.types, portrait: s.portrait, points: p.training, gap, why: p.hp <= 0 ? "è esausto" : gap === 2 ? "è troppo più forte di te: si rifiuta di allenarsi" : null,
          minus: pokemonCheck(p, s, "forza", "rissa", settings)?.minus ?? 0, dice: dice((a, k) => pokemonCheck(p, s, a, k, settings), Object.keys(values.skills), [...Object.keys(values.attributes), ...Object.keys(values.social)]),
        }];
      }),
      food: [...new Map([...bag, ...big].map((b) => [b.id, b])).values()].flatMap((b) => { const i = items[b.id]; const n = i && mealDice(i); return n ? [{ id: b.id, name: i.name, dice: n }] : []; }),
    };
  }

  /** A session is one of the plays: the dice are on the table at once, the points come when the turn is told. */
  async train(trainerId: string, a: TrainAct): Promise<void> {
    const settings = await this.h.settings();
    const { species } = await this.h.data({ species: this.h.table.wanted(trainerId).species });
    const { items } = a.food ? await this.h.data({ items: [a.food.item] }) : { items: {} as Dex["items"] };
    this.mustTell();
    this.free(trainerId);
    const why = this.noTraining(trainerId);
    if (why) throw bad(why);
    const { trainer, team, bag, big } = this.h.table.fighters(trainerId);
    const meal = a.food ? items[a.food.item] : undefined;
    const extra = meal ? mealDice(meal) : 0;
    if (a.food && (!extra || ![...bag, ...big].some((b) => b.id === a.food!.item))) throw bad("questo cibo non è nella tua borsa");
    const mons = [...new Set(a.pokemon)].map((id) => {
      const x = team.find((y) => y.id === id);
      const s = x && species[x.pokemon.species];
      if (!x || !s) throw bad("si allena solo chi è in squadra");
      const name = x.pokemon.nickname || s.full_name;
      const gap = gapOf(trainer.rank, x.pokemon.rank);
      if (gap === 2) throw bad(`${name} è troppo più forte di te: si rifiuta di allenarsi`);
      const c = pokemonCheck(x.pokemon, s, a.attribute, a.skill, settings);
      if (!c) throw bad(x.pokemon.hp <= 0 ? `${name} è esausto: prima si riposa` : "questa prova non esiste per un Pokémon");
      return { id, name, label: c.label, drill: { id, dice: c.dice + (a.food?.pokemon === id ? extra : 0), minus: c.minus, gap } };
    });
    if (!mons.length) throw bad("scegli almeno un Pokémon");
    if (a.food && !mons.some((m) => m.id === a.food!.pokemon)) throw bad("il cibo va a chi si allena");
    const coach = trainerCheck(trainer, a.coach.attribute, a.coach.skill, settings);
    if (!coach) throw bad("questa prova non esiste per un allenatore");
    const s = trainTogether(mons.map((m) => m.drill), coach.dice, a.difficulty, this.h.rng);
    const train: Training = {
      trainer: trainerId, label: mons[0]!.label, coach: coach.label, difficulty: a.difficulty, net: s.coach?.net ?? null, rolled: s.coach?.rolled ?? [], food: a.food?.item ?? null, meal: meal?.name ?? null,
      results: s.tries.map((x, i) => ({ id: x.id, name: mons[i]!.name, rolls: x.rolls, ok: x.ok, points: x.points })),
    };
    this.speak(trainerId, a.text || `Alleno ${mons.map((m) => m.name).join(" e ")}: ${mons[0]!.label}.`, { train });
  }

  ask(trainerId: string, content: string) {
    if (!this.told()) throw bad("la storia non è ancora cominciata");
    const id = this.message("oog_question", content, { who: trainerId, name: this.h.table.fighters(trainerId).trainer.name });
    this.h.enqueue("pk_oog", { message_id: id });
  }

  roll(trainerId: string, checkId: string, will: boolean) {
    this.mustTell();
    const checks = this.get("checks");
    const c = checks.find((x) => x.id === checkId);
    if (!c || c.trainer !== trainerId) throw new Error("not_found: questo tiro non c'è più");
    if (c.done) throw new Error("stale: questo tiro è già stato fatto");
    if (will && c.luck) throw bad("chi tenta la sorte non può anche sfidare il destino nella stessa scena");
    this.h.tx(() => {
      if (will) this.spend(c);
      const die = () => 1 + Math.floor(this.h.rng() * 6);
      const rolled = Array.from({ length: c.dice }, die);
      const missed = rolled.findIndex((x) => x < 4);
      if (c.luck && missed >= 0) rolled.push(die());
      const net = Math.max(0, rolled.filter((x) => x >= 4).length - c.minus) + (will ? 1 : 0);
      c.done = { rolled, net, outcome: outcomeOf(net, c.need), will };
      this.set("checks", checks);
      this.message("system", `${c.who}, ${c.label}: ${net} ${net === 1 ? "successo" : "successi"} su ${c.need}. Tiro ${OUTCOME[c.done.outcome]}.`, { who: trainerId, meta: { check: { ...c } }, turn: this.lastTurn()?.id ?? null });
      this.go();
    });
  }

  private spend(c: Pick<CheckAsk, "trainer" | "pokemon" | "who">) {
    this.h.table.spendWill(c.trainer, c.pokemon);
    if (!this.h.table.willOf(c.trainer, c.pokemon)) this.message("system", `${c.who} ha speso l'ultimo punto Volontà: quando questa scena finisce crollerà dalla stanchezza.`, { who: c.trainer, meta: { event: "note" }, turn: this.lastTurn()?.id ?? null });
  }
  /** What was spent for this scene still holds. */
  private strained(id: string): Strain | null {
    const s = this.get("strain")[id];
    return s && s.place === this.get("scene").luogo && this.clock() - s.at < SCENE_HOURS * 60 ? s : null;
  }
  /** Will spent before the roll, for the whole scene (p. 28). */
  will(trainerId: string, checkId: string, use: "luck" | "pain") {
    this.mustTell();
    const checks = this.get("checks");
    const c = checks.find((x) => x.id === checkId && x.trainer === trainerId);
    if (!c || c.done) throw new Error("stale: questo tiro non c'è più");
    if (use === "luck" && c.luck) throw bad("stai già tentando la sorte");
    if (use === "pain" && !c.minus) throw bad("non c'è dolore da ignorare");
    this.h.tx(() => {
      this.spend(c);
      const id = c.pokemon ?? trainerId;
      const s = this.strained(id) ?? { place: this.get("scene").luogo, at: this.clock() };
      if (use === "luck") c.luck = s.luck = true;
      else {
        c.minus--;
        c.eased = s.pain = (s.pain ?? 0) + 1;
      }
      this.set("strain", { ...this.get("strain"), [id]: s });
      this.set("checks", checks);
    });
  }

  // ---------- in and out of the Ball ----------

  /** Who walks beside its trainer. Who has fainted rests in the Ball. */
  private outOf(p: Party): string[] {
    const able = p.team.filter((m) => m.pokemon.hp > 0).map((m) => m.id);
    return this.get("out")[p.id]?.filter((id) => able.includes(id)) ?? able.slice(0, 1);
  }
  /** Who is out, trainer by trainer: everybody may see it. */
  outside(): Record<string, string[]> {
    return Object.fromEntries(this.players().map((p) => [p.id, this.outOf(p)]));
  }
  /** Who is out once the plan has been told. */
  private outAfter(p: Party, plan: Plan, players: Party[], dex: Dex): string[] {
    const change = plan.fuori.filter((f) => this.find(players, f.chi)?.id === p.id);
    return change.length ? [...new Set(change.flatMap((f) => f.pokemon.flatMap((n) => this.monOf(p, n, dex)?.id ?? [])))] : this.outOf(p);
  }
  private comesOut(trainerId: string, ids: string[]) {
    const p = this.players().find((x) => x.id === trainerId);
    if (p) this.set("out", { ...this.get("out"), [trainerId]: [...new Set([...this.outOf(p), ...ids])] });
  }
  /** Called out, or back in, by its player. */
  ball(trainerId: string, pokemon: string, out: boolean) {
    this.free(trainerId);
    this.mustTell();
    const p = this.players().find((x) => x.id === trainerId);
    const m = p?.team.find((x) => x.id === pokemon);
    if (!p || !m) throw bad("non è in squadra");
    if (out && m.pokemon.hp <= 0) throw bad("è esausto: riposa nella Ball finché non lo curi");
    this.set("out", { ...this.get("out"), [trainerId]: [...this.outOf(p).filter((id) => id !== pokemon), ...(out ? [pokemon] : [])] });
  }

  // ---------- contests ----------

  private async entrant(trainerId: string) {
    const settings = await this.h.settings();
    const c = this.get("contest");
    if (!c?.party.includes(trainerId)) throw bad("non c'è nessun concorso a cui partecipare");
    const p = this.players().find((x) => x.id === trainerId)!;
    const { species } = await this.h.data({ species: p.team.map((m) => m.pokemon.species) });
    const { moves } = await this.h.data({ moves: [...new Set(p.team.flatMap((m) => m.pokemon.moves))] });
    return { settings, c, p, dex: { species, moves, abilities: {}, items: {} } as Dex };
  }
  /** What one may show in the phase one is at, with its dice. */
  async contestOptions(trainerId: string) {
    const { settings, c, p, dex } = await this.entrant(trainerId);
    const e = c.entries[trainerId];
    if (e && finished(e)) return { phase: null, options: [], will: 0 };
    const phase = e?.marks.length ?? 0;
    const of = (id: string) => {
      const m = p.team.find((x) => x.id === id);
      const s = m && dex.species[m.pokemon.species];
      if (!m || !s) return [];
      const o = { pokemon: m.pokemon, species: s, trainer: p.trainer, moves: dex.moves, settings };
      const shows: Showing[] = phase === 1 ? m.pokemon.moves.map((move) => ({ move })) : (phase ? SHOWS.trainer : SHOWS.pokemon).map((skill) => ({ skill }));
      return shows.flatMap((x) => { const d = showDice(c, phase, x, o); return d ? [{ ...x, name: d.what, dice: d.dice, minus: d.minus, liked: !!x.move && liked(c.category).includes(dex.moves[x.move]!.type), type: x.move ? dex.moves[x.move]!.type : null }] : []; });
    };
    if (!e) return { phase: null, entrants: p.team.filter((m) => m.pokemon.hp > 0).map((m) => ({ id: m.id, dice: Math.max(0, ...of(m.id).map((x) => x.dice - x.minus)) })), options: [], will: 0 };
    return { phase, options: of(e.pokemon), will: this.h.table.willOf(trainerId, phase === 2 ? null : e.pokemon) };
  }
  async contest(trainerId: string, act: ContestAct): Promise<void> {
    const { settings, c: before, p, dex } = await this.entrant(trainerId);
    this.mustTell();
    this.free(trainerId);
    this.h.tx(() => {
      const c = this.get("contest");
      if (c?.id !== before.id) throw new Error("stale: la storia è andata avanti: ecco com'è adesso");
      const e = c.entries[trainerId];
      if (act.act === "enter") {
        const m = p.team.find((x) => x.id === act.pokemon);
        if (e) throw bad("sei già in gara");
        if (!m || m.pokemon.hp <= 0) throw bad("scegli un Pokémon della squadra in grado di esibirsi");
        c.entries[trainerId] = { pokemon: m.id, name: m.pokemon.nickname || (dex.species[m.pokemon.species]?.full_name ?? m.pokemon.species), marks: [] };
        this.comesOut(trainerId, [m.id]);
      } else if (act.act === "leave") {
        if (e && finished(e)) throw bad("hai già finito la tua gara");
        c.entries[trainerId] = { pokemon: "", name: "", marks: [], ...e, out: true };
      } else if (act.act === "close") {
        if (!e || !finished(e) || e.out) throw bad("prima finisci la tua gara");
        for (const id of c.party) if (!c.entries[id] || !finished(c.entries[id])) c.entries[id] = { pokemon: "", name: "", marks: [], ...c.entries[id], out: true };
      } else {
        const m = e && p.team.find((x) => x.id === e.pokemon);
        const s = m && dex.species[m.pokemon.species];
        if (!e || finished(e)) throw bad("non è il tuo momento");
        if (act.phase !== e.marks.length) throw new Error("stale: questa prova è già stata fatta");
        if (!m || !s) throw bad("chi si esibiva non è più in squadra: puoi solo ritirarti");
        const d = showDice(c, act.phase, act, { pokemon: m.pokemon, species: s, trainer: p.trainer, moves: dex.moves, settings });
        if (!d) throw bad("questa prova non è possibile");
        if (act.fate) this.h.table.spendWill(trainerId, act.phase === 2 ? null : m.id);
        e.marks.push(perform(d, { fate: act.fate, daring: act.phase === 1 && !!act.daring }, this.h.rng));
      }
      this.set("contest", c);
      if (c.party.every((id) => c.entries[id]?.out)) {
        this.set("contest", null);
        this.message("system", `Nessuno partecipa al concorso «${c.name}».`, { meta: { event: "note" }, turn: this.lastTurn()?.id ?? null });
      } else if (contestOver(c)) this.awardContest(c, settings, dex);
    });
  }
  private awardContest(c: Contest, settings: PokeroleSettings, dex: Dex) {
    const players = this.players();
    const names = Object.fromEntries(players.map((p) => [p.id, p.trainer.name]));
    const rows = ranking(c, names);
    const lines: string[] = [];
    for (const r of rows) {
      if (!r.id) continue;
      const money = purse(r.place, c.rank);
      const p = players.find((x) => x.id === r.id);
      const mon = p?.team.find((m) => m.id === c.entries[r.id!]!.pokemon);
      if (!p || !mon) continue;
      this.h.table.afterContest(p.id, mon.id, { money, ribbon: r.place === 1 ? `${c.name} (${label(c.category)})` : null }, { ...dex, species: dex.species }, settings);
      lines.push(r.place === 1 ? `${r.mon} di ${r.name} vince il fiocco e ${money} ₽.` : `${r.name} è al ${["", "", "secondo", "terzo", "quarto"][r.place] ?? `${r.place}°`} posto${money ? ` e riceve ${money} ₽` : ""}.`);
    }
    const board = rows.map((r) => ({ place: r.place, name: r.name, mon: r.mon, score: r.score, player: !!r.id }));
    const entrants = Object.keys(c.entries).filter((id) => !c.entries[id]!.out);
    this.message("system", `Concorso «${c.name}», ${label(c.category)}. ${lines.join(" ")}`, { who: entrants[0]!, meta: { event: "contest", contest: { name: c.name, category: c.category, board, finals: entrants.map((id) => ({ name: names[id]!, ...c.entries[id]!.marks.at(-1)! })) } }, turn: this.lastTurn()?.id ?? null });
    const how = (m: { score: number; what: string }, i: number) => `${PHASES[i]}: ${m.what}, ${m.score >= 5 ? "splendida" : m.score >= 3 ? "molto bella" : m.score >= 1 ? "discreta" : "andata male"}`;
    this.set("fought", [...this.get("fought"), {
      trainer: entrants[0]!, trainers: entrants, contest: true,
      text: [`«${c.name}», concorso di ${label(c.category)}. Classifica: ${rows.map((r) => `${r.place}) ${r.name} con ${r.mon}`).join("; ")}.`, ...entrants.map((id) => `${names[id]} con ${c.entries[id]!.name}. ${c.entries[id]!.marks.map(how).join("; ")}.`), ...lines].join(" "),
    }]);
    this.set("contest", null);
    this.go();
  }

  proceed() {
    this.mustTell();
    this.h.tx(() => this.go(true));
  }

  direct(text: string) {
    this.set("direction", [...this.get("direction"), text].slice(-6));
  }

  // ---------- undo ----------

  private lastTurn(): TurnRow | undefined {
    return this.sql.exec<TurnRow>("SELECT * FROM turns WHERE status <> 'undone' ORDER BY id DESC LIMIT 1").toArray()[0];
  }

  /** Undoes one turn. Returns its plays, and what the players have said since. */
  private takeBack(t: TurnRow): { said: number[]; later: number[] } {
    const snap = this.sql.exec<{ data_json: string }>("SELECT data_json FROM pk_snapshots WHERE turn_id = ?", t.id).toArray()[0];
    if (!snap) throw bad("non si può tornare più indietro di così");
    for (const p of this.h.table.trainerIds()) this.h.fights.remove(p);
    this.h.table.restore(snap.data_json);
    const said = this.sql.exec<{ id: number }>("SELECT id FROM messages WHERE turn_id = ? AND role = 'player' AND hidden = 0 ORDER BY id", t.id).toArray().map((r) => r.id);
    const later = this.saidSince().map((m) => m.id);
    // What came after it, too: battles, purchases, words not yet answered.
    this.sql.exec("UPDATE messages SET hidden = 1, turn_id = coalesce(turn_id, ?) WHERE hidden = 0 AND role NOT IN ('oog_question','oog_answer') AND (turn_id = ? OR (turn_id IS NULL AND created_at >= ?))", t.id, t.id, t.started_at);
    this.sql.exec("UPDATE turns SET status = 'undone', finished_at = coalesce(finished_at, ?) WHERE id = ?", now(), t.id);
    this.sql.exec("DELETE FROM pk_snapshots WHERE turn_id >= ?", t.id);
    this.director.takenBack(t.id, t.mode === "opening");
    return { said, later };
  }

  private mayTouch(t: TurnRow | undefined, trainerId: string | null): TurnRow {
    if (!t) throw bad("non c'è niente da annullare");
    if (t.status === "running") throw new Error("turn_in_progress: aspetta che il Master finisca");
    if (trainerId !== null && t.actor_character_id !== trainerId) throw new Error("forbidden: può farlo chi ha giocato per primo in quel turno, o l'admin");
    return t;
  }

  /** Back to before the last plays: with their dice and their battles, when there were. */
  undo(trainerId: string | null) {
    const first = this.mayTouch(this.lastTurn(), trainerId);
    if (first.mode === "opening" && trainerId !== null) throw new Error("forbidden: l'inizio della storia lo annulla solo l'admin");
    this.h.tx(() => {
      let t: TurnRow | undefined = first;
      while (t) {
        this.takeBack(t);
        if (t.mode === "narrative" || t.mode === "opening") break;
        t = this.lastTurn();
      }
      this.message("system", "Ultima giocata annullata: si riparte da prima.");
    });
  }

  /** The same plays, told again. */
  again(trainerId: string | null) {
    const t = this.mayTouch(this.lastTurn(), trainerId);
    this.h.tx(() => {
      const { said, later } = this.takeBack(t);
      for (const id of [...said, ...later]) this.sql.exec("UPDATE messages SET hidden = 0, turn_id = NULL WHERE id = ?", id);
      this.begin(t.mode as "narrative", t.actor_character_id, said);
    });
  }

  /** Anyone may: the turn is everybody's. */
  retry() {
    const t = this.lastTurn();
    if (t?.status !== "failed") throw bad("non c'è niente da riprovare");
    this.sql.exec("UPDATE turns SET status = 'running', step = 'queued', error = NULL, started_at = ?, finished_at = NULL WHERE id = ?", now(), t.id);
    this.h.enqueue("pk_turn", { turn_id: t.id, retry: now() });
  }

  // ---------- the Master's turn ----------

  async runTurn(turnId: number): Promise<void> {
    const turn = this.sql.exec<TurnRow>("SELECT * FROM turns WHERE id = ?", turnId).toArray()[0];
    if (!turn || turn.status !== "running") return;
    // It may have waited behind a preparation: its time starts now.
    this.sql.exec("UPDATE turns SET started_at = ? WHERE id = ?", now(), turnId);
    try {
      const settings = await this.h.settings();
      const players = this.players();
      const dex = await this.dexOf(players);
      if (turn.mode === "opening") await this.director.ready(turn.id, (name) => this.step(turn.id, name));
      await this.play(turn, players, dex, settings);
    } catch (err) {
      const text = err instanceof Error ? err.message : String(err);
      console.warn("pk_turn", turnId, text);
      this.h.fail(turnId, text);
    }
  }

  /** A turn given up as stuck must not come back with its answer. */
  private stillOn(turnId: number) {
    if (this.h.running()?.id !== turnId) throw new Error("il turno era già stato chiuso");
  }

  private step(turnId: number, step: string) {
    this.sql.exec("UPDATE turns SET step = ? WHERE id = ?", step, turnId);
  }

  private dexOf(players: Party[]): Promise<Dex> {
    return this.h.data({ species: players.flatMap((p) => p.team.map((x) => x.pokemon.species)), items: [...new Set(players.flatMap((p) => [...p.bag, ...p.big].map((i) => i.id)))] });
  }

  private async play(turn: TurnRow, players: Party[], dex: Dex, settings: PokeroleSettings) {
    const checks = this.get("checks");
    const fought = this.get("fought");
    const held = this.get("held");
    const said = this.sql.exec<Msg>("SELECT id, role, character_id, display_name, content, meta_json, turn_id FROM messages WHERE role = 'player' AND hidden = 0 AND turn_id = ? ORDER BY id", turn.id).toArray();
    const before = held.flatMap((id) => this.sql.exec<Msg>("SELECT id, role, character_id, display_name, content, meta_json, turn_id FROM messages WHERE id = ? AND hidden = 0", id).toArray());
    const plays = [...before, ...said];
    const action = this.actionText(turn.mode, plays, checks, fought);
    const recent = this.recent(new Set(plays.map((m) => m.id)));
    // A gym is entered by its trial: what is rolled or fought there is one attempt.
    const gyms = this.director.scenario()?.palestre ?? [];
    const trialOf = gymOf(`${this.get("scene").luogo}\n${/palestr|sfid|medagli/i.test(action) ? `${this.get("scene").presenti.join(", ")}\n${action}` : ""}`, gyms);
    const attempts = [...checks.flatMap((c) => (c.done ? [c.done.outcome === "riuscito" || c.done.outcome === "critico"] : [])), ...fought.flatMap((f) => (f.won === undefined ? [] : [f.won]))];
    const trials = trialOf && attempts.length ? tried(this.get("trials"), trialOf, attempts.some(Boolean)) : this.get("trials");
    const stage = this.get("contest") ? [] : players.filter((p) => plays.some((m) => m.character_id === p.id && wantsContest(m.content))).map((p) => p.trainer.name);
    const past = told(recent.filter((l) => l.startsWith("[Master]")).slice(-12));
    const acting = [...new Set(plays.filter((m) => !metaOf(m).pass).map((m) => m.display_name ?? ""))].filter(Boolean);
    const trained = plays.flatMap((m) => metaOf(m).train ?? []);
    const names = players.map((p) => p.trainer.name);
    const scene = this.sceneText(players);
    const cards = players.map((p) => this.card(p, dex, settings, true)).join("\n\n");
    const worn = wornWords(recent.filter((l) => l.startsWith("[Master]")).slice(-5), `${action} ${cards}`).join(", ");
    const memory = this.get("memory");
    const direction = this.get("direction");
    /** null: it is the opening, and the plan says when the story begins. */
    const from = turn.mode === "opening" ? null : this.clock();

    this.step(turn.id, "plan");
    // The well-known people of this world: who is here or spoken of, and a few this place could bring.
    const asking = this.asking(players, settings, turn.id);
    const world = await this.h.around({ ...asking, text: `${action}\n${direction.join("\n")}\n${recent.slice(-3).join("\n")}`, most: turn.mode === "opening" || this.get("encounters").length ? 0 : NEAR });
    const blocks: Block[] = [
      ...this.director.forTurn([...this.get("scene").presenti, ...names]),
      block("allenatori", firstLines(cards.split("\n"), LIMITS.trainers)),
      block("riassunto", firstLines(memory.summary.split("\n"), LIMITS.summary)),
      block("fatti", lastLines(memory.facts.map((f) => `- ${f}`), LIMITS.facts)),
      block("persone", lastLines(Object.entries(memory.people).map(([n, c]) => `- ${n}: ${c}`), LIMITS.people)),
      block("personaggi_del_mondo", firstLines([
        ...(world.here.length ? ["Qui, o nominati:", ...world.here.map((p) => fullSheet(p, p.mons))] : []),
        ...(world.near.length ? ["Potrebbero passare di qui:", ...world.near.map(shortSheet)] : []),
      ], LIMITS.world)),
      block("recenti", lastLines(recent, LIMITS.recentPlanner)),
      block("gia_usati", worn),
      block("sfide", firstLines(roadText({
        gyms, trials, trainers: players.map((p) => ({ name: p.trainer.name, badges: p.trainer.badges, climb: this.get("climb")[p.id] ?? START })), faced: this.get("faced"),
        near: /palestr|\blega\b|torneo|superquattro/i.test(`${this.get("scene").luogo} ${direction.join(" ")} ${action}`),
        gifts: this.gifts(players).slice(0, 5).map((g) => g.name),
      }), LIMITS.road)),
      block("mappa", firstLines(mapText(this.get("map"), this.unmapped()), LIMITS.map)),
      block("strade", firstLines(roadsText(this.get("map")), LIMITS.roads)),
      block("scena", scene),
      block("regia", [...direction, ...(stage.length ? [`${stage.join(", ")}: vuole gareggiare. Se il concorso di bellezza è qui, si comincia adesso: compila "concorso" con chi partecipa.`] : [])].map((d) => `- ${d}`).join("\n")),
      block("azione", action),
    ];
    const rolled = checks.length > 0;
    const plan = await askJson(this.h.llm, turn.id, "pk_planner", PLANNER, render(blocks), PlanSchema, { maxTokens: OUT.planner, temperature: 0.5 }, (p) => {
      const leader = p.lotta?.gara === "palestra" ? p.lotta.avversario : "";
      const key = leader && gymKey(gyms.find((g) => g.capo && samePerson(g.capo, leader))?.capo);
      if (key && turn.mode !== "opening" && !passed(trials, key) && facedAs(this.get("faced"), shortName(leader)) === undefined) {
        return `${shortName(leader)} non accetta ancora la sfida: prima serve la prova della palestra. Chiedila adesso in "tiri", o fai sfidare un allievo (in "lotta", livello facile, senza "gara")`;
      }
      if (p.tiri.length && !rolled && turn.mode !== "opening") {
        const named = p.tiri.map((t) => this.rollerOf(t, players, dex)?.trainer.name);
        const free = acting.filter((n) => !named.includes(n));
        const lost = named.filter((n) => !n).length;
        if (lost && free.length > lost) return `in "tiri" manca di chi è il tiro: "chi" è uno di questi nomi: ${free.join(", ")}`;
        if (this.checksOf(p, players, dex, settings, "", acting).length) return null;
      }
      const problem = wrong(p, acting, past, rolled);
      if (problem || p.lotta || !/\b(accett\p{L}* la (sua )?sfida|pront[oaie] a(lla)? lott\p{L}*)/iu.test(p.invito) || this.get("encounters").some((e) => e.kind === "trainer")) return problem;
      return "qualcuno sfida un allenatore ma \"lotta\" è vuota: compilala, con \"presentazione\" e \"battuta\"";
    });
    this.sql.exec("UPDATE turns SET plan_json = ?, context_json = ? WHERE id = ?", JSON.stringify(plan), JSON.stringify({ blocks: blocks.map((b) => ({ name: b.name, tokens: b.tokens })) }), turn.id);

    // The dice first: nothing is told until they are on the table.
    const asked = rolled || turn.mode === "opening" ? [] : this.checksOf(plan, players, dex, settings, `${recent.join("\n")}\n${action}`, acting);
    if (asked.length) {
      this.h.tx(() => {
        this.stillOn(turn.id);
        this.set("checks", asked);
        for (const c of asked) if (c.pokemon) this.comesOut(c.trainer, [c.pokemon]);
        this.set("held", plays.map((m) => m.id));
        this.message("master", asked.length === 1 ? `Serve un tiro a ${asked[0]!.who}${asked[0]!.purpose ? `, ${asked[0]!.purpose}` : ""}.` : `Servono dei tiri:\n${asked.map((c) => `- ${c.who}${c.purpose ? `, ${c.purpose}` : ""}`).join("\n")}`, { name: "Master", turn: turn.id, meta: { asks: asked.map((c) => c.id), clock: { text: sayTime(from!), passed: "" } } });
        this.sql.exec("UPDATE turns SET status = 'done', step = 'done', finished_at = ? WHERE id = ?", now(), turn.id);
      });
      this.h.notify("Prima del racconto servono i dadi.", asked.map((c) => c.trainer), []);
      return;
    }

    const begins = from ?? readHour(plan.fino_a) ?? startOf(`${plan.scena?.momento ?? ""} ${this.director.scenario()?.inizio.momento ?? ""}`);
    const promised = this.get("map").areas.flatMap((a) => a.road?.mission?.item?.id ?? []);
    if (plan.missioni.some((m) => m.stato === "compiuta") && promised.length) this.prizes = await this.h.data({ items: promised });
    const time = { from: begins, to: from === null ? begins : Math.max(advance(begins, plan), trained.length ? begins + SESSION_HOURS * 60 : 0) };
    plan.ore = Math.floor((time.to - time.from) / 60);
    const cast = await this.casting(plan, players, dex, { ...asking, shown: [...world.here, ...world.near].map((p) => p.id) });
    const secrets = [...this.director.hidden(), ...(plan.segreto_trovato ? [] : roadSecrets(this.get("map"))), ...[...world.here, ...cast.flatMap((c) => c.person ?? [])].flatMap((p) => p.secret ?? [])];
    // What a player wrote about the Balls holds, whatever the plan says.
    for (const p of players) {
      const mine = plays.filter((m) => m.character_id === p.id).map((m) => m.content).join("\n");
      const calls = calledBalls(mine, p.team.flatMap((m) => m.pokemon.nickname || (dex.species[m.pokemon.species]?.full_name ?? [])));
      if (!calls.size) continue;
      const planned = plan.fuori.filter((f) => this.find(players, f.chi)?.id === p.id);
      const start = planned.length ? planned.flatMap((f) => f.pokemon.flatMap((n) => this.monOf(p, n, dex)?.id ?? [])) : this.outOf(p);
      const nameOf = (m: Party["team"][number]) => m.pokemon.nickname || (dex.species[m.pokemon.species]?.full_name ?? "");
      const out = p.team.filter((m) => m.pokemon.hp > 0 && (calls.get(nameOf(m)) ?? start.includes(m.id)));
      plan.fuori = [...plan.fuori.filter((f) => !planned.includes(f)), { chi: p.trainer.name, pokemon: out.map(nameOf) }];
    }
    // Who is in the Ball does nothing.
    const inside = players.flatMap((p) => {
      const change = plan.fuori.filter((f) => this.find(players, f.chi)?.id === p.id);
      // Who comes back in during the turn may still be seen doing so.
      const out = [...this.outOf(p), ...change.flatMap((f) => f.pokemon.flatMap((n) => this.monOf(p, n, dex)?.id ?? []))];
      return p.team.filter((m) => !out.includes(m.id)).map((m) => m.pokemon.nickname || (dex.species[m.pokemon.species]?.full_name ?? ""));
    });
    plan.pokemon = plan.pokemon.filter((x) => !inside.some((n) => n && samePerson(n, x.nome)));
    const effects = await this.resolve(plan, players, dex, settings, time.to, [...recent, action, scene].join("\n"), cast, secrets);
    freshen(plan, past);
    plan.invito = effects.rename(safeInvite(plan.invito, secrets, [...recent, action, scene, ...plan.fatti, plan.chiusura, ...names].join("\n"), names));
    this.step(turn.id, "narrate");
    const text = await this.narrate(turn.id, plan, effects, { action, scene, players, dex, settings, recent, worn, time, voices: cast.flatMap((c) => c.person ?? []).slice(0, 2) });
    // Not said again either: what the players wrote themselves. The last word goes back to them.
    const cut = withInvite(cutRepeats(withoutAnimals(text), [...past, ...told(plays.map((m) => m.content))], true).text, names);
    // Hours of silence before this turn: it is a new session.
    const lastAt = this.sql.exec<{ at: string | null }>("SELECT max(finished_at) AS at FROM turns WHERE status = 'done' AND id < ?", turn.id).one().at;
    const silence = lastAt ? Date.parse(turn.started_at) - Date.parse(lastAt) : 0;
    this.h.tx(() => {
      this.stillOn(turn.id);
      this.message("master", cut, { name: "Master", turn: turn.id, meta: { clock: { text: sayTime(time.to), passed: sayPassed(time.from, time.to) }, place: plan.scena?.luogo || undefined, encounters: effects.encounters.map((e) => e.id) } });
      this.apply(turn.id, plan, effects, players, dex, settings, time, trained);
      this.meetFaces(cast, cut);
      this.chart(turn.id, plan, effects, players, [cut, ...recent].join("\n"), time.to);
      this.set("checks", []);
      this.set("held", []);
      this.set("fought", []);
      this.set("trials", trials);
      this.set("direction", []);
      const moved = this.director.apply(turn.mode === "opening" ? { ...plan, fronti: [] } : plan, turn.id);
      this.sql.exec("UPDATE turns SET status = 'done', step = 'done', finished_at = ? WHERE id = ?", now(), turn.id);
      if (turn.mode !== "opening") this.director.upkeep(moved, silence);
    });
    const nights = dayOf(time.to) - dayOf(time.from);
    const eights = eightsIn(time.from, time.to);
    if (eights > 0) {
      const all = await this.h.data({ species: this.h.table.wanted(null).species });
      this.h.table.rest(eights, nights, all, settings);
    }
    this.h.notify(cut, [], effects.encounters.flatMap((e) => partyOf(e).map((id) => ({ e, id }))).map(({ e, id }) => ({ id, attacker: e.opponent ?? `${e.names[0]} selvatico` })));
    const done = this.sql.exec<{ n: number }>("SELECT count(*) AS n FROM turns WHERE status = 'done' AND id > ?", this.summarized()).one().n;
    if (done >= (nights > 0 ? SUMMARY_AT_NIGHT : SUMMARY_EVERY)) this.h.enqueue("pk_summary", {});
  }

  /** What the choice of the well-known people looks at. */
  private asking(players: Party[], settings: PokeroleSettings, turnId: number): Around {
    const s = this.get("scene");
    const known = [
      ...Object.entries(this.get("memory").people).map(([name, about]) => ({ name, about })),
      ...(this.director.scenario()?.persone ?? []).map((p) => ({ name: p.nome, about: `${p.ruolo} ${p.vuole} ${p.voce}` })),
      ...players.map((p) => ({ name: p.trainer.name, about: "" })),
      ...this.get("map").areas.flatMap((a) => a.road?.people ?? []).map((p) => ({ name: p.name, about: p.about })),
      ...Object.entries(this.get("faces")).map(([name, f]) => ({ name, about: "", face: f.key })),
    ];
    return { region: settings.region, place: `${s.luogo} ${s.ambiente ?? ""} ${s.momento} ${s.meteo}`, present: s.presenti, text: "", taken: known, seed: Math.floor(turnId / 4), most: 0 };
  }

  /** Who is in the plan: the challenger, and those present that somebody has described. Never a Pokémon. */
  private async casting(plan: Plan, players: Party[], dex: Dex, asking: Around): Promise<Cast> {
    const said = [...plan.persone.map((p) => ({ name: p.nome, about: p.scheda })), ...asking.taken];
    const rival = plan.lotta ? shortName(plan.lotta.avversario) || "Un allenatore" : null;
    const mons = players.flatMap((p) => p.team.flatMap((x) => [x.pokemon.nickname, dex.species[x.pokemon.species]?.full_name ?? ""])).filter(Boolean);
    const present = (plan.scena?.presenti ?? this.get("scene").presenti).map((n) => ({ name: shortName(n), about: n.slice(shortName(n).length) }))
      .filter((x) => x.name && x.name !== rival && !this.isPlayer(players, x.name) && !/pok[eé]mon|selvatic/i.test(`${x.name}${x.about}`) && !mons.some((m) => samePerson(m, x.name)));
    const species = present.length ? await this.h.named("species", present.map((x) => x.name)) : [];
    const about = (n: string) => said.find((k) => samePerson(k.name, n))?.about ?? "";
    const names: Known[] = [
      ...(rival ? [{ name: rival, about: `${plan.lotta!.avversario.slice(rival.length)} ${about(rival)} ${plan.lotta!.presentazione}` }] : []),
      ...present.filter((_, i) => !species[i]).map((x) => ({ name: x.name, about: `${x.about} ${about(x.name)}` })),
    ].slice(0, 8);
    if (!names.length) return [];
    const faces = this.get("faces");
    return (await this.h.cast(names, asking)).map((c, i) => ({
      ...c,
      // Somebody nobody has described yet has no face: it could be a crowd, or a Pokémon with a name.
      face: faces[c.name] ?? (c.person || (rival && i === 0) || names[i]!.about.trim() ? c.face : null),
    }));
  }
  /** From when the telling names them, the page shows them. */
  private meetFaces(cast: Cast, text: string) {
    const faces = this.get("faces");
    const met = cast.filter((c) => c.face && !faces[c.name] && text.toLowerCase().includes(c.name.toLowerCase().split(" ").at(-1)!));
    if (met.length) this.set("faces", { ...faces, ...Object.fromEntries(met.map((c) => [c.name, c.face!])) });
  }

  /** The map grows with what has been told. */
  private chart(turnId: number, plan: Plan, fx: Effects, players: Party[], text: string, at: number) {
    const s = this.get("scene");
    const map = structuredClone(chart(this.get("map"), {
      area: plan.scena?.area ?? "", place: s.luogo, habitat: s.ambiente as Habitat | null, center: s.centro, shop: s.negozio, gym: fx.encounters.some((e) => e.official?.cup === "palestra"), day: dayOf(at),
      named: plan.mappa, told: text, before: this.unmapped(), people: this.facesHere(s.presenti).map((p) => p.name), wild: fx.encounters.filter((e) => e.kind === "wild").flatMap((e) => e.names),
    }));
    for (const c of settle(map, plan)) {
      this.message("system", c.text, { turn: turnId, meta: { event: c.kind === "failed" ? "note" : c.kind === "taken" ? "ready" : "goal" } });
      if (c.kind === "done" && c.mission) this.reward(c.mission, players, turnId);
    }
    this.set("map", map);
    const next = unwritten(map);
    if (next) this.h.enqueue("pk_road", { road: next.name });
  }
  /** A mission pays everybody the same, by how far they have come; the thing goes to the first of them. */
  private reward(m: Mission, players: Party[], turnId: number) {
    const event = (text: string, who: string) => this.message("system", text, { who, turn: turnId, meta: { event: "award" } });
    for (const [i, p] of players.entries()) {
      const money = 200 * (rankIndex(p.trainer.rank) + 1);
      this.h.table.giveMoney(p.id, money);
      event(`${p.trainer.name} riceve ${money} ₽.`, p.id);
      if (i || !m.item) continue;
      try {
        this.h.table.giveItem(p.id, m.item.id, 1, this.prizes);
        event(`${p.trainer.name} riceve ${m.item.name}.`, p.id);
      } catch {
        // No room for it: the money is enough.
      }
    }
  }
  /** The things the missions under way promise, read before the turn is written. */
  private prizes: Dex = { species: {}, moves: {}, abilities: {}, items: {} };

  /** Who lives on a road, whom one meets there, its secret and its mission: decided once, before one goes there. */
  async writeRoad(name: string): Promise<void> {
    const at = () => findArea(this.get("map"), name);
    const a = at();
    if (!a?.road || a.road.written) return;
    const settings = await this.h.settings();
    const players = this.players();
    const map = this.get("map");
    const others = map.areas.filter((x) => x.road && x.id !== a.id);
    let wild = a.road.wild;
    if (!wild.length) {
      const level = players.length ? rankIndex(groupRank(players.map((p) => p.team.map((x) => x.pokemon)), "normale")) : 0;
      const pick = (n: number, from: number, to: number, not: string[]) => this.h.meet({ names: [], types: typesOf(a.habitat, false), ranks: RANKS.slice(Math.max(0, from), to + 1) as unknown as string[], region: settings.region, n, legends: false, not: [...this.get("legends"), ...not] });
      const common = await pick(4, 0, level, others.flatMap((x) => x.road!.wild.map((w) => w.id)));
      const top = Math.min(RANKS.length - 1, level + 1);
      const rare = await pick(1, top, top, common);
      const { species } = await this.h.data({ species: [...common, ...rare] });
      wild = [...new Set([...common, ...rare])].flatMap((id) => (species[id] ? [{ id, name: species[id].full_name, ...(rare.includes(id) && !common.includes(id) ? { rare: true } : {}) }] : []));
    }
    const goods = (JSON.parse(await this.h.shop()) as { entries: ItemEntry[] }).entries.filter((i) => i.price !== null && i.price >= 100 && i.price <= 1_500);
    // A few to choose from, not always the same.
    const offered = goods.filter((_, i) => (i + a.id) % Math.max(1, Math.ceil(goods.length / 12)) === 0).slice(0, 12);
    const v = await askJson(this.h.llm, null, "pk_road", ROAD, render([
      block("strada", `${a.name}, ${a.habitat}, tra ${ends(map, a).join(" e ")}.${settings.region ? ` Regione: ${settings.region}.` : ""}`),
      block("pokemon", wild.map((w) => w.name).join(", ")),
      block("premi", offered.map((i) => i.name).join(", ")),
      block("gia_usati", firstLines([
        ...others.flatMap((x) => [...x.road!.people.map((p) => `${p.name}, ${p.about}`), x.road!.secret?.title ?? "", x.road!.mission?.title ?? ""]).filter(Boolean),
        ...Object.keys(this.get("memory").people), ...players.map((p) => p.trainer.name),
      ], 300)),
    ]), RoadSchema, { maxTokens: OUT.road, temperature: 0.9 });
    const item = offered.find((i) => i.name.toLowerCase() === v.missione.premio.toLowerCase());
    this.h.tx(() => {
      // Undone or changed in the meantime: only what is still there is written.
      const now = structuredClone(this.get("map"));
      const road = findArea(now, name)?.road;
      if (!road || road.written) return;
      Object.assign(road, {
        wild, written: true,
        people: v.persone.map((p) => ({ name: p.nome, about: p.chi_e, wants: p.vuole, team: p.pokemon })),
        secret: { title: v.segreto.titolo, what: v.segreto.cosa, how: v.segreto.come },
        mission: { title: v.missione.titolo, who: v.missione.chi || v.persone[0]?.nome || "Qualcuno", ask: v.missione.richiesta, done: v.missione.compiuta_quando, item: item ? { id: item.id, name: item.name } : null, state: "nascosta" },
      });
      this.set("map", now);
    });
  }
  /** The places of a story that began before it had a map: only as long as there is none. */
  private unmapped(): string[] {
    if (this.get("map").areas.length) return [];
    const rows = this.sql.exec<{ place: string | null }>("SELECT json_extract(meta_json, '$.place') AS place FROM messages WHERE role = 'master' AND hidden = 0 AND meta_json IS NOT NULL ORDER BY id").toArray();
    return [...new Set(rows.flatMap((r) => r.place ?? []))].slice(-20);
  }

  /** The map as the players know it. */
  map() {
    const s = this.get("scene");
    const known = this.get("map");
    const map = known.areas.length || !this.told() ? known : firstMap(s.luogo, s.ambiente as Habitat | null, dayOf(this.clock()));
    const faces = this.get("faces");
    return {
      ...map, place: s.luogo, missions: missions(map).map((m) => ({ title: m.title, who: m.who, ask: m.ask, state: m.state, road: m.road })),
      // Never the road as it is: it says what has not been found.
      areas: map.areas.map((a) => ({ ...a, road: a.road ? roadView(a) : undefined, people: a.people.map((name) => ({ name, ...faces[name] })) })),
    };
  }

  private async narrate(turnId: number, plan: Plan, fx: Effects, c: { action: string; scene: string; players: Party[]; dex: Dex; settings: PokeroleSettings; recent: string[]; worn: string; time: { from: number; to: number }; voices: Person[] }): Promise<string> {
    const facts = [
      ...plan.fatti.map((f) => `- ${fx.rename(f)}`),
      ...plan.pokemon.map((p) => `- ${p.nome}: ${p.gesto}`),
      ...fx.encounters.map((e) => (e.kind === "wild"
        ? `- INCONTRO: davanti a ${this.namesOf(c.players, e)} ${e.species.length > 1 ? `ci sono ${countNames(e.names)} selvatici` : `c'è un ${e.names[0]} selvatico`}${e.challenge ? `, in un posto difficile (${CHALLENGES[e.challenge].split(":")[0]!.toLowerCase()})` : ""}${fx.looks.get(e.id) ? ` (${fx.looks.get(e.id)})` : ""}. ${e.forced ? "Attacca" : "Non è ancora una lotta"}: fermati quando sono di fronte.`
        : `- SFIDA: ${e.opponent} sfida ${this.namesOf(c.players, e)}${e.challenge ? `, in un posto difficile (${CHALLENGES[e.challenge].split(":")[0]!.toLowerCase()})` : ""}${e.forced ? " e non lascia scelta" : ""}. ${e.intro ? `Presentalo così, senza ridire ciò che è già in <recenti>, e fagli dire la sua frase: ${e.intro} ` : ""}Accanto ha ${e.names[0]}. Non dire se ha altri Pokémon. Fermati prima che la lotta cominci.`)),
      ...(fx.contest ? [`- CONCORSO: sta per cominciare «${fx.contest.name}», di ${label(fx.contest.category)}. In gara anche ${fx.contest.rivals.map((r) => `${r.name} con ${r.mon}`).join(", ")}. Fai vedere il palco e chi è in gara, e fermati prima della prima esibizione.`] : []),
      ...fx.joins.map((j) => `- ${j.species.full_name} sceglie di viaggiare con ${this.nameOf(c.players, j.trainer)}: da adesso è della squadra.`),
      ...fx.awards.map((a) => `- ${a.text}`),
      ...plan.rifiuti.map((r) => `- ${r.chi} non può farlo: ${r.motivo}. Dillo con garbo, senza farlo accadere.`),
    ];
    const blocks = [
      block("squadre", c.players.map((p) => this.card(p, c.dex, c.settings, false, 0, this.outAfter(p, plan, c.players, c.dex))).join("\n")),
      block("scena", c.scene),
      block("voci", c.voices.map(voiceOf).join("\n")),
      block("recenti", lastLines(c.recent, LIMITS.recentNarrator)),
      block("gia_usati", c.worn),
      block("azione", c.action),
      block("piano", [
        saySpan(c.time.from, c.time.to),
        plan.scena?.luogo ? `Luogo: ${plan.scena.luogo}.${plan.scena.meteo ? ` ${plan.scena.meteo}` : ""}` : "",
        "Che cosa succede:", ...facts,
        plan.dettagli.length ? `Dettagli: ${plan.dettagli.join("; ")}` : "",
        plan.chiusura ? `Situazione aperta alla fine: ${fx.rename(plan.chiusura)}` : "",
        plan.invito ? `Ultimo capoverso, l'invito a giocare: ${plan.invito}` : "",
      ].filter(Boolean).join("\n")),
    ];
    const text = (await this.h.llm("pk_narrator", NARRATOR.version, NARRATOR.text, render(blocks), { maxTokens: OUT.narrator, temperature: 0.9, turnId })).trim();
    if (!text) throw new Error("Il Master non ha scritto niente. Riprova");
    return text.replace(/^<\/?[a-z_]+>\s*|\s*<\/?[a-z_]+>$/g, "").replace(/\*\*/g, "");
  }

  // ---------- from the plan to the table ----------

  private find(players: Party[], name: string): Party | undefined {
    return players.find((p) => p.trainer.name.toLowerCase() === name.toLowerCase()) ?? players.find((p) => samePerson(name, p.trainer.name)) ?? (players.length === 1 ? players[0] : undefined);
  }
  /** One of the team, by nickname or species. */
  private monOf(p: Party, name: string, dex: Dex) {
    return p.team.find((m) => [m.pokemon.nickname, dex.species[m.pokemon.species]?.full_name].some((n) => n && samePerson(n, name))) ?? (p.team.length === 1 ? p.team[0] : undefined);
  }
  /** "Tutti", or several names: those who meet it together. */
  private several(players: Party[], names: string): Party[] {
    if (/^\s*(tutti|tutte|il gruppo|gruppo)\b/i.test(names)) return players;
    const parts = names.split(/,|;|\s+e\s+/).map((x) => x.trim()).filter(Boolean);
    return [...new Set((parts.length > 1 ? parts : [names]).flatMap((x) => this.find(players, x) ?? []))];
  }
  private isPlayer(players: Party[], name: string): boolean {
    // By the first name: a relative with the same surname is somebody else.
    const first = (x: string) => x.trim().toLowerCase().split(/[\s,(]+/)[0];
    return players.some((p) => first(name) === first(p.trainer.name));
  }
  private namesOf(players: Party[], e: Encounter) {
    return partyOf(e).map((id) => this.nameOf(players, id)).join(" e ");
  }
  private nameOf(players: Party[], id: string) {
    return players.find((p) => p.id === id)?.trainer.name ?? "un allenatore";
  }

  /** Who a roll is for: by name, else whose Pokémon rolls. */
  private rollerOf(t: Plan["tiri"][number], players: Party[], dex: Dex): Party | undefined {
    const owners = players.filter((p) => p.team.some((m) => [m.pokemon.nickname, dex.species[m.pokemon.species]?.full_name].some((n) => n && n.toLowerCase() === t.con.toLowerCase())));
    return this.find(players, t.chi) ?? (owners.length === 1 ? owners[0] : undefined);
  }
  private checksOf(plan: Pick<Plan, "tiri">, players: Party[], dex: Dex, settings: PokeroleSettings, known: string, acting: string[] = []): CheckAsk[] {
    const out: CheckAsk[] = [];
    // A roll without a name is not lost: it goes to whoever spoke and has none yet, in order.
    const named = plan.tiri.map((t) => this.rollerOf(t, players, dex));
    const free = players.filter((p) => acting.includes(p.trainer.name) && !named.includes(p));
    for (const [i, t] of plan.tiri.entries()) {
      const p = named[i] ?? free.shift();
      if (!p || out.some((c) => c.trainer === p.id)) continue;
      const [a, s] = [keyOf(t.attributo), keyOf(t.abilita)];
      const mon = /allenator/i.test(t.con) || samePerson(t.con, p.trainer.name) ? undefined : p.team.find((x) => [x.pokemon.nickname, dex.species[x.pokemon.species]?.full_name].some((n) => n && n.toLowerCase() === t.con.toLowerCase()));
      const sp = mon && dex.species[mon.pokemon.species];
      const check = (mon && sp && pokemonCheck(mon.pokemon, sp, a, s, settings)) || null;
      const by = check ? mon! : null;
      // A pair that does not exist falls back on something the trainer has.
      const c = check ?? trainerCheck(p.trainer, a, s, settings) ?? trainerCheck(p.trainer, "percezione", s, settings) ?? trainerCheck(p.trainer, a, "allerta", settings) ?? trainerCheck(p.trainer, "percezione", "allerta", settings)!;
      const spent = this.told() ? this.strained(by?.id ?? p.id) : null;
      const eased = Math.min(c.minus, spent?.pain ?? 0);
      out.push({
        ...(spent?.luck ? { luck: true } : {}), ...(eased ? { eased } : {}),
        id: newId(), trainer: p.id, who: by ? `${by.pokemon.nickname || sp!.full_name} (${p.trainer.name})` : p.trainer.name, pokemon: by?.id ?? null,
        label: c.label, dice: c.dice, minus: c.minus - eased, need: t.difficolta, purpose: known ? safePurpose(t.per, known).replace(/^(?!per )/i, "per ").replace(/^per $/, "") : t.per, done: null,
      });
    }
    return out;
  }

  /** What the plan asks for, turned into real things of the game. Nothing is written yet. */
  private async resolve(plan: Plan, players: Party[], dex: Dex, settings: PokeroleSettings, clock: number, known: string, cast: Cast, secrets: string[]): Promise<Effects> {
    const encounters: Encounter[] = [];
    const rename = (t: string) => swaps.reduce((s, [a, z]) => s.replace(new RegExp(`(?<![\\p{L}])${a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}])`, "giu"), z), t);
    const looks = new Map<string, string>();
    const swaps: [string, string][] = [];
    // A new one takes the place of one left open.
    const busy = new Set<string>();
    const scene = this.get("scene");
    const habitat = (plan.scena?.ambiente ?? scene.ambiente ?? "pianura") as Parameters<typeof typesOf>[0];
    const night = lightOf(clock) === "notte";
    // A challenge still open stays as it is: whoever is named again beside it is the challenger's, not a wild one.
    const closing = new Set(plan.chiudi_incontri.flatMap((c) => this.several(players, c.chi).map((p) => p.id)));
    const kept = new Set<string>();
    const challenged = (chi: string, opponent: string | null) => {
      const who = this.several(players, chi).map((p) => p.id);
      const e = this.get("encounters").find((x) => x.kind === "trainer" && x.status === "aperto" && partyOf(x).some((id) => who.includes(id) && !closing.has(id)) && (opponent === null || samePerson(x.opponent ?? "", opponent)));
      if (e) kept.add(e.id);
      return !!e;
    };
    const mentioned = (name: string) => new RegExp(`(?<![\\p{L}])${name.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}])`, "iu").test(known);
    const add = async (o: { chi: string; specie: string[]; livello: Level; obbligata: boolean; campo?: Challenge | null; presentazione?: string; battuta?: string; gara?: Cup | null; medaglia?: string; tipo?: string; doppia?: boolean }, opponent: string | null, asked: number) => {
      const fit = (p: Party) => p.team.filter((x) => x.pokemon.hp > 0).length;
      // Nobody can fight: no battle is thrown at them.
      const all = this.several(players, o.chi).filter((p) => !busy.has(p.id) && fit(p));
      const p = all[0];
      if (!p) return;
      const able = all.reduce((n, x) => n + fit(x), 0);
      // A well-known one comes with their own team, the strongest only when it is meant to be hard.
      const face = opponent ? cast.find((c) => c.name === opponent) : undefined;
      const mine = face?.person?.team.length ? (await this.h.data({ species: face.person.team })).species : {};
      const theirs = face?.person?.team.filter((id) => mine[id]) ?? [];
      const n = opponent ? Math.max(all.length, foeCount(able, theirs.length && asked < 2 ? theirs.length : asked, o.livello)) : hordeCount(all.length, able, asked, o.livello);
      const rank = groupRank(all.map((x) => x.team.map((y) => y.pokemon)), o.livello, !opponent && n > all.length);
      const strong = o.livello === "difficile" || o.livello === "estremo";
      const official = opponent && o.gara ? this.official(o.gara, opponent, o.medaglia ?? "", o.tipo ?? "") : undefined;
      // Someone who comes back has those of the last time, grown in the meantime, and maybe a new one.
      const past = opponent && !theirs.length ? this.get("faced")[facedAs(this.get("faced"), opponent) ?? ""] : undefined;
      const old = past ? await Promise.all(past.team.map(async (id) => grownUp(id, await this.h.family(id), rank))) : [];
      const back = old.slice(-n);
      const local = !opponent && o.livello !== "estremo" && !o.specie.some(mentioned) ? this.locals(plan, o.specie, Math.min(n, Math.max(1, o.specie.length))) : [];
      const ids = local.length ? local : theirs.length >= all.length && theirs.length ? (strong ? theirs.slice(-n) : theirs.slice(0, n)) : back.length >= n ? back : [...await this.h.meet({ names: o.specie, named: (opponent || o.specie.some(mentioned) ? RANKS : RANKS.slice(0, rankIndex(groupRank(all.map((x) => x.team.map((y) => y.pokemon)), "normale")) + 1)) as unknown as string[], types: official?.type ? [official.type] : opponent ? [] : typesOf(habitat, night), ranks: RANKS.slice(0, rankIndex(rank) + 1) as unknown as string[], region: settings.region, n: opponent ? n - back.length : Math.min(n, Math.max(1, o.specie.length)), legends: o.livello === "estremo", not: [...this.get("legends"), ...old, ...(past?.team ?? [])] }), ...back];
      if (!ids.length) return;
      // A pack: the same few kinds, over and over.
      for (let i = 0; ids.length < n && !opponent; i++) ids.push(ids[i]!);
      const { species } = await this.h.data({ species: ids });
      const names = ids.map((id) => species[id]?.full_name ?? id);
      const e: Encounter = { id: newId(), trainer: p.id, kind: opponent ? "trainer" : "wild", species: ids, names, rank, level: o.livello, opponent, forced: o.obbligata, status: "aperto", age: 0, ...(all.length > 1 ? { party: all.slice(1).map((x) => x.id) } : {}), ...(o.campo ? { challenge: o.campo } : {}), ...(face?.face ? { face: face.face } : {}), ...(official ? { official } : {}), ...(opponent && o.doppia && n >= 2 * all.length ? { double: true } : {}) };
      encounters.push(e);
      for (const x of all) busy.add(x.id);
      const s = species[ids[0]!];
      if (s) e.look = { portrait: s.portrait, types: s.types, name: names[0]! };
      // The Master may have given them one that does not exist: the words follow the one that is really there.
      if (opponent && o.specie[0] && o.specie[0].toLowerCase() !== names[0]!.toLowerCase()) swaps.push([o.specie[0], names[0]!]);
      if (opponent) {
        const safe = (text = "") => (text && !leaks(text, secrets, known) ? text.trim() : "");
        const [who, says] = [safe(o.presentazione), safe(o.battuta).replace(/[«»"“”]/g, "").trim()];
        e.intro = rename([who && !/[.!?…]$/.test(who) ? `${who}.` : who, says ? `«${says}»` : ""].filter(Boolean).join(" ")) || undefined;
      } else {
        if (s) looks.set(e.id, [s.types.join(" e "), s.category, s.height_m ? `alto circa ${s.height_m} m` : ""].filter(Boolean).join(", "));
        // The plan may have named one that does not live here: the telling uses the one that is really there.
        for (const x of o.specie) if (x.toLowerCase() !== names[0]!.toLowerCase()) swaps.push([x, names[0]!]);
      }
    };
    if (plan.incontro && !challenged(plan.incontro.chi, null)) await add(plan.incontro, null, plan.incontro.quanti);
    const rival = shortName(plan.lotta?.avversario ?? "") || "Un allenatore";
    if (plan.lotta && !challenged(plan.lotta.chi, rival)) await add({ ...plan.lotta }, rival, plan.lotta.quanti);

    const awards: Effects["awards"] = [];
    const items = plan.premi.filter((x) => x.tipo === "strumento" && x.cosa);
    const ids = items.length ? await this.h.named("items", items.map((x) => x.cosa)) : [];
    const { items: found } = ids.some((x) => x) ? await this.h.data({ items: ids.filter((x) => x !== null) }) : { items: {} as Dex["items"] };
    for (const x of plan.premi) {
      const p = this.find(players, x.chi);
      if (!p) continue;
      if (x.tipo === "soldi") {
        // The money of a battle has already been paid when it ended.
        if (this.get("fought").some((f) => (f.trainers ?? [f.trainer]).includes(p.id))) continue;
        const n = Math.min(1_000, x.quanti);
        if (n >= 10) awards.push({ trainer: p.id, money: n, text: `${p.trainer.name} riceve ${n} ₽.` });
        continue;
      }
      const rare = GEAR[ids[items.indexOf(x)] ?? ""];
      if (rare) {
        if (!awards.some((a) => a.rare) && this.gifts(players).some((g) => g.id === rare.id) && !(p.gear?.[WORN[rare.id as keyof typeof WORN]])) awards.push({ trainer: p.id, rare: true, item: { id: rare.id, qty: 1 }, text: `${p.trainer.name} riceve ${rare.name}: ${rare.effect}` });
        continue;
      }
      const id = ids[items.indexOf(x)];
      const i = id ? found[id] : undefined;
      // Nothing priceless or out of the ordinary: that stays in the admin's hands.
      if (i && i.price !== null && i.price <= 1_500) {
        const qty = Math.min(3, x.quanti);
        awards.push({ trainer: p.id, item: { id: i.id, qty }, text: `${p.trainer.name} riceve ${i.name}${qty > 1 ? ` ×${qty}` : ""}.` });
      }
    }
    // A medicine used in the story: only from the bag, only on one's own team.
    const uses = plan.usa.filter((x) => this.find(players, x.chi));
    const named = uses.length ? await this.h.named("items", uses.map((x) => x.strumento)) : [];
    const treats: Effects["treats"] = [];
    for (const [k, x] of uses.entries()) {
      const p = this.find(players, x.chi)!;
      const item = named[k];
      const mon = this.monOf(p, x.su, dex);
      if (item && mon && [...p.bag, ...p.big].some((b) => b.id === item)) treats.push({ trainer: p.id, pokemon: mon.id, item });
    }
    const healed = plan.cura.flatMap((x) => { const p = this.find(players, x); return p && (plan.scena?.centro ?? scene.centro) ? [p.id] : []; });

    // Who comes along by its own choice.
    const joins: Effects["joins"] = [];
    for (const c of plan.chiudi_incontri.filter((x) => x.esito === "si_unisce")) {
      const p = this.several(players, c.chi)[0];
      const e = this.get("encounters").find((x) => !!p && partyOf(x).includes(p.id) && x.kind === "wild" && x.status === "aperto");
      if (!e) continue;
      const foe = (await this.build(e))[0];
      const { species } = await this.h.data({ species: e.species });
      if (foe && p) joins.push({ trainer: p.id, encounter: e, foe, species: species[foe.species]! });
    }
    // Told as a companion, though nobody was left in front: it had calmed down, or the encounter was already over.
    for (const j of plan.si_uniscono) {
      const p = this.find(players, j.chi);
      if (!p || joins.some((x) => x.trainer === p.id)) continue;
      const open = this.get("encounters").find((x) => partyOf(x).includes(p.id) && x.kind === "wild" && x.status === "aperto" && x.names.some((n) => samePerson(n, j.pokemon)));
      const id = open ? open.species[open.names.findIndex((n) => samePerson(n, j.pokemon))]! : mentioned(j.pokemon) ? (await this.h.named("species", [j.pokemon]))[0] : null;
      // Said twice, it is still one; and nobody out of the ordinary just comes along.
      if (!id || this.h.table.owns(p.id, id)) continue;
      const { species } = await this.h.data({ species: [id] });
      const s = species[id];
      if (!s || s.stage === "mega" || !/pokémon/i.test(s.category)) continue;
      const rank = open?.rank ?? foeRank(p.team.map((x) => x.pokemon), "facile");
      const foe = (await this.build({ species: [id], rank }))[0];
      if (foe) joins.push({ trainer: p.id, encounter: { id: open?.id ?? "", rank }, foe, species: s });
    }
    // A contest: the rivals are drawn among those the jury likes, as strong as the least strong team.
    let contest: Contest | null = null;
    const hall = plan.concorso;
    const party = hall ? this.several(players, hall.chi).filter((p) => p.team.some((x) => x.pokemon.hp > 0)) : [];
    if (hall && party.length && !encounters.length && !this.get("contest")) {
      const rank = groupRank(party.map((x) => x.team.map((y) => y.pokemon)), hall.livello);
      const ids = await this.h.meet({ names: [], types: [...liked(hall.categoria)], ranks: RANKS.slice(0, rankIndex(rank) + 1) as unknown as string[], region: settings.region, n: 3, legends: false, not: this.get("legends") });
      const { species } = await this.h.data({ species: ids });
      // «Mirta con Brumotto»: whoever the story has already shown keeps the Pokémon it was seen with.
      const said = hall.rivali.map((x) => x.split(/\s+con\s+(?:il suo |la sua |un |una |il |la |l')?/i)).filter(([n]) => n && !this.isPlayer(players, n));
      const theirs = await Promise.all(said.map(async ([, mon]) => (mon ? (await this.h.meet({ names: [mon], types: [], ranks: [...RANKS], region: "", n: 1, legends: false }))[0] : undefined)));
      const own = (await this.h.data({ species: theirs.flatMap((x) => x ?? []) })).species;
      const drawn = ids.flatMap((id) => species[id]?.full_name ?? []);
      const rivals = Array.from({ length: 3 }, (_, i) => {
        const mine = said[i]?.[1] && own[theirs[i] ?? ""]?.full_name;
        const mon = mine && mine.toLowerCase() === said[i]![1]!.trim().toLowerCase() ? mine : drawn.shift();
        return mon ? [{ mon, ...(said[i] ? { name: shortName(said[i]![0]!) } : {}) }] : [];
      }).flat();
      if (rivals.length) contest = openContest({ id: newId(), name: hall.nome || `Concorso di ${label(hall.categoria)}`, category: hall.categoria, rank, party: party.map((p) => p.id), rivals }, this.h.rng);
    }
    return { contest, encounters, looks, awards, treats, healed: [...new Set(healed)], joins, kept, items: found, rename };
  }

  /** On a road one meets those who live there: the ones asked for, else the common ones, now and then the rare one. */
  private locals(plan: Plan, asked: string[], n: number): string[] {
    const map = this.get("map");
    const road = (findArea(map, plan.scena?.area ?? "") ?? map.areas.find((a) => a.id === map.here))?.road;
    if (!road?.wild.length) return [];
    const named = road.wild.filter((w) => asked.some((x) => samePerson(x, w.name)));
    const common = road.wild.filter((w) => !w.rare);
    const pool = [...named, ...(this.h.rng() < 0.12 ? road.wild.filter((w) => w.rare) : []), ...common.map((w) => ({ w, r: this.h.rng() })).sort((a, b) => a.r - b.r).map((x) => x.w), ...road.wild];
    return [...new Set(pool.map((w) => w.id))].filter((id) => !this.get("legends").includes(id)).slice(0, n);
  }

  /** A gym keeps the medal and the type the scenario gave it, however the plan calls them. */
  private official(cup: Cup, opponent: string, medal: string, type: string): Official {
    const gym = cup === "palestra" ? this.director.scenario()?.palestre.find((g) => g.capo && samePerson(g.capo, opponent)) : undefined;
    const t = typeIn(gym?.tipo ?? "") ?? typeIn(type);
    const name = (gym?.medaglia || medal).trim();
    return { cup, ...(name ? { medal: /medaglia/i.test(name) ? name : `Medaglia ${name}` } : {}), ...(t ? { type: t } : {}) };
  }
  /** The rare things that may be given now: to those who have come far enough, and not two in a short time. */
  private gifts(players: Party[]): ItemEntry[] {
    const far = players.some((p) => p.trainer.badges.length >= 3 || rankIndex(p.trainer.rank) >= rankIndex("avanzato"));
    const last = this.get("gifted");
    if (!far || (last && (this.lastTurn()?.id ?? 0) - last < 15)) return [];
    const all = new Set(players.flatMap((p) => Object.keys(p.gear ?? {})));
    const worn = Object.entries(WORN).filter(([, way]) => !all.has(way)).map(([id]) => GEAR[id]!);
    // First what the trainer wears, then the stones that go with it.
    const stones = [...(all.has("mega") ? [GEAR[MEGA_STONE]!] : []), ...(all.has("tera") ? [GEAR[TERA_CRYSTAL]!] : []), ...(all.has("zeta") ? Object.values(GEAR).filter((g) => crystalOf(g.id)) : [])];
    return [...worn, ...stones];
  }

  private async build(e: Pick<Encounter, "species" | "rank">): Promise<Foe[]> {
    const { species } = await this.h.data({ species: e.species });
    const { moves } = await this.h.data({ moves: [...new Set(Object.values(species).flatMap((s) => knownMoves(s, e.rank)))] });
    return this.h.fights.foes(e.species, e.rank, { species, moves, abilities: {}, items: {} });
  }

  /** Everything the turn changes, in one go with its telling. */
  private apply(turnId: number, plan: Plan, fx: Effects, players: Party[], dex: Dex, settings: PokeroleSettings, time: { from: number; to: number }, trained: Training[]) {
    const event = (text: string, who: string | null, kind: string) => this.message("system", text, { who, meta: { event: kind }, turn: turnId });
    const scene = this.get("scene");
    const s = plan.scena;
    this.set("scene", {
      luogo: s?.luogo || scene.luogo, momento: momentOf(time.to), meteo: s ? s.meteo : scene.meteo, presenti: (s ? s.presenti : scene.presenti).filter((x) => !this.isPlayer(players, x)), ambiente: s?.ambiente ?? scene.ambiente,
      centro: s ? s.centro : scene.centro, negozio: s ? s.negozio : scene.negozio, hours: Math.floor(time.to / 60),
    });
    this.set("clock", time.to);
    for (const x of trained) {
      this.h.table.trained(x.trainer, x.results.filter((m) => m.ok), x.food, dex, settings);
      this.set("trained", { ...this.get("trained"), [x.trainer]: dayOf(time.from) });
    }
    for (const x of plan.evoluzioni) {
      const p = this.find(players, x.chi);
      const mon = p && this.monOf(p, x.pokemon, dex);
      const kind = mon && dex.species[mon.pokemon.species];
      if (!p || !mon || !kind || mon.pokemon.evo_ready || !evolutionNote(kind)) continue;
      this.h.table.ready(mon.id);
      event(`${mon.pokemon.nickname || kind.full_name} sente che può cambiare: l'evoluzione si sceglie dalla sua scheda.`, p.id, "ready");
    }
    const closed = new Set(plan.chiudi_incontri.flatMap((c) => this.several(players, c.chi).map((p) => p.id)));
    const words = plan.fatti.join(" ").toLowerCase();
    const old = this.get("encounters").filter((e) => !partyOf(e).some((id) => closed.has(id)) && !fx.joins.some((j) => j.encounter.id === e.id) && !fx.encounters.some((x) => partyOf(x).some((id) => partyOf(e).includes(id))))
      .map((e) => ({ ...e, age: fx.kept.has(e.id) || words.includes((e.opponent ?? e.names[0]!).toLowerCase()) ? 0 : e.age + 1 })).filter((e) => e.age < (e.forced ? 3 : 2));
    this.set("encounters", [...old, ...fx.encounters]);
    this.h.table.seen(fx.encounters.filter((e) => e.kind === "wild").flatMap((e) => e.species));
    const going = this.get("contest");
    this.set("contest", fx.contest ? { ...fx.contest, age: 0 } : going && going.age < 2 ? { ...going, age: going.age + 1 } : null);
    for (const p of players) this.set("out", { ...this.get("out"), [p.id]: this.outAfter(p, plan, players, dex) });
    const before = new Set(players.flatMap((p) => p.team.map((m) => m.id)));
    for (const j of fx.joins) {
      event(this.h.table.welcome(j.trainer, j.foe.draft, j.species, j.encounter.rank, { origin: `incontrato: ${this.get("scene").luogo}`, ability: j.foe.ability, happiness: 3, loyalty: 2 }, settings), j.trainer, "join");
    }
    // Who has just chosen to come along walks beside.
    if (fx.joins.length) for (const p of this.players()) this.comesOut(p.id, p.team.filter((m) => !before.has(m.id)).map((m) => m.id));
    for (const t of fx.treats) {
      try {
        event(this.h.table.treat(t.trainer, t.item, t.pokemon, dex, settings), t.trainer, "treat");
      } catch {
        // Not needed, or finished in the meantime: nothing is spent.
      }
    }
    for (const id of fx.healed) event(this.h.table.center(id, dex, settings), id, "center");
    for (const a of fx.awards) {
      if (a.money) this.h.table.giveMoney(a.trainer, a.money);
      if (a.item) this.h.table.giveItem(a.trainer, a.item.id, a.item.qty, { species: {}, moves: {}, abilities: {}, items: fx.items });
      if (a.rare) this.set("gifted", turnId);
      event(a.text, a.trainer, "award");
    }
    for (const g of plan.traguardi) {
      const p = this.find(players, g.chi);
      if (!p || !p.trainer.goals[g.numero - 1] || p.trainer.goals_done.includes(g.numero - 1)) continue;
      this.h.table.goal(p.id, g.numero - 1, true);
      this.h.table.regain(p.id, settings);
      event(`${p.trainer.name} raggiunge un traguardo: ${p.trainer.goals[g.numero - 1]}.`, p.id, "goal");
    }
    const m = this.get("memory");
    for (const p of plan.persone) if (!this.isPlayer(players, p.nome)) m.people[p.nome] = p.scheda;
    this.set("memory", { ...m, facts: [...m.facts, ...plan.ricorda.filter((r) => !m.facts.includes(r))].slice(-120) });
  }

  // ---------- what goes in the calls ----------

  private actionText(mode: string, plays: Msg[], checks: CheckAsk[], fought: Fought[]): string {
    if (mode === "opening") {
      return `Apri la storia: ${this.director.openingText()}. Presenta il luogo e la situazione, e fai entrare in scena ogni allenatore con i suoi Pokémon, senza farli parlare né decidere.`;
    }
    return lastLines([
      ...plays.flatMap((m) => {
        const { pass, train } = metaOf(m);
        if (pass) return [`${m.display_name} questa volta non fa e non dice niente: resta dov'è, non inventargli gesti né parole.`];
        return [`${m.display_name}: ${m.content}`, ...(train ? [this.sessionText(m.display_name ?? "", train)] : [])];
      }),
      ...(checks.length ? ["Tiri fatti:"] : []),
      ...checks.map((c) => `- ${c.who} ${c.purpose || c.label}: ${c.done ? `${OUTCOME[c.done.outcome]}${c.done.outcome === "disastro" ? " (succede qualcosa di peggio che non riuscire)" : c.done.outcome === "critico" ? " (ottiene qualcosa in più)" : ""}` : "non ha tirato: va come va, senza danni"}`),
      ...(fought.some((f) => !f.contest) ? ["Lotte appena finite:"] : []),
      ...fought.filter((f) => !f.contest).map((f) => `- ${f.text}`),
      ...(fought.some((f) => f.contest) ? ["Concorso appena finito, da raccontare (l'esibizione che ha colpito di più, la giuria, la premiazione):"] : []),
      ...fought.filter((f) => f.contest).map((f) => `- ${f.text}`),
    ], LIMITS.action);
  }

  /** How a training session went, in words: the points are the server's. */
  private sessionText(who: string, t: Training): string {
    const hard = ["un esercizio leggero", "un esercizio impegnativo", "un esercizio duro", "un esercizio durissimo", "un esercizio quasi impossibile"][t.difficulty - 1];
    const went = t.results.map((x) => (x.ok ? `${x.name} ci riesce ${x.rolls.length === 1 ? "al primo tentativo" : "al secondo tentativo"}` : `${x.name} prova due volte e non ci riesce`)).join("; ");
    return `  Allenamento di due ore, già fatto: ${hard} di ${t.label}${t.meal ? `, dopo ${t.meal}` : ""}. ${went}. ${t.net === null ? "" : t.net >= 2 ? `${who} sa come guidarli.` : `${who} fatica a farsi capire.`} Racconta come va, in poche righe, e che cosa cambia intorno.`;
  }

  private sceneText(players: Party[]): string {
    const s = this.get("scene");
    const open = this.get("encounters").filter((e) => e.status === "aperto");
    const at = this.told() ? this.clock() : null;
    return [
      at === null ? "" : `Adesso: ${sayTime(at)} (${momentOf(at)}).`,
      s.luogo ? `Luogo: ${s.luogo}${s.meteo ? `, ${s.meteo}` : ""}.` : "",
      // Never among the Master's own people: it would speak for them. By name, so that it knows who they are.
      s.presenti.some((x) => !this.isPlayer(players, x)) ? `Presenti: ${s.presenti.filter((x) => !this.isPlayer(players, x)).join(", ")}.` : "",
      players.length ? `Personaggi dei giocatori: ${players.map((p) => p.trainer.name).join(", ")}. Parlano e decidono solo i giocatori: nessuna battuta per loro.` : "",
      this.get("contest") ? `Concorso «${this.get("contest")!.name}» pronto: comincia quando i giocatori premono il pulsante. Non raccontare esibizioni né risultati.` : "",
      s.centro ? "Qui c'è un Centro Pokémon." : "", s.negozio ? "Qui c'è un negozio aperto." : "",
      ...open.map((e) => `Incontro aperto: ${this.namesOf(players, e)} ${partyOf(e).length > 1 ? "hanno" : "ha"} davanti ${e.opponent ? `${e.opponent}, che vuole lottare e ha accanto ${e.names[0]}: la sfida è pronta, comincia quando il giocatore preme il pulsante` : e.species.length > 1 ? `${countNames(e.names)} selvatici` : `un ${e.names[0]} selvatico`}.`),
    ].filter(Boolean).join("\n");
  }

  /** A trainer in few lines: `full` for who decides, a glance for who tells. */
  private card(p: Party, dex: Dex, settings: PokeroleSettings, full: boolean, background = 500, out = this.outOf(p)): string {
    const t = p.trainer;
    const was = this.outOf(p);
    const spent = (will: number) => (will <= 0 ? "senza più Volontà: quando questa scena finisce crolla e deve riposare" : "");
    const mons = p.team.map(({ id, pokemon: m }) => {
      const s = dex.species[m.species];
      const name = m.nickname && s ? `${m.nickname}, un ${s.full_name}` : (s?.full_name ?? m.species);
      const state = [m.hp <= 0 ? "esausto" : m.hp <= 1 ? "allo stremo" : "", ...m.status.map((x) => STATUS_WORDS[x] ?? x), full ? spent(m.will) : ""].filter(Boolean);
      const gap = gapOf(t.rank, m.rank);
      const mood = `Natura ${m.nature}, Felicità ${m.happiness}, Lealtà ${m.loyalty}${gap ? `, ${gap === 2 ? "non ubbidisce" : "ubbidisce poco"}` : ""}`;
      const waits = full && s && !m.evo_ready ? evolutionNote(s) : "";
      // For the telling, of who is in the Ball only the name.
      if (!full && !out.includes(id)) return "";
      return full ? `  - ${name} (${out.includes(id) ? "FUORI" : "nella Ball"}; ${s?.types.join("/") ?? "?"}, rango ${m.rank}; ${mood}; PS ${m.hp}${state.length ? `; ${state.join(", ")}` : ""}${waits ? `; ${waits}` : ""})` : `${name} (${[mood, ...state].join("; ")})`;
    });
    if (!full) {
      const name = ({ pokemon: m }: Party["team"][number]) => m.nickname || (dex.species[m.species]?.full_name ?? m.species);
      const back = p.team.filter((m) => !out.includes(m.id) && was.includes(m.id)).map(name);
      const inside = p.team.filter((m) => !out.includes(m.id) && !was.includes(m.id)).map(name);
      const comes = p.team.filter((m) => out.includes(m.id) && !was.includes(m.id)).map(name);
      return `${t.name}, ${t.idea}. ${out.length ? `Fuori dalla Ball: ${mons.filter(Boolean).join("; ")}.` : "Nessun Pokémon fuori."}${comes.length ? ` Esce dalla Ball in questo turno: ${comes.join(", ")}.` : ""}${back.length ? ` Rientra nella Ball in questo turno, e poi non si vede più: ${back.join(", ")}.` : ""}${inside.length ? ` Nella Ball, non si vedono: ${inside.join(", ")}.` : ""}`;
    }
    const st = trainerStats(t, settings);
    const best = Object.entries(st.skills).filter(([, n]) => n > 0).map(([k, n]) => `${label(k)} ${n}`).join(", ");
    return [
      `${t.name}: ${t.idea}. ${t.age}, Natura ${t.nature}, rango ${t.rank}. ${t.money} ₽.${t.will <= 0 ? ` È ${spent(t.will)}.` : ""}`,
      t.background ? `  Storia: ${t.background.replace(/\s+/g, " ").slice(0, background)}` : "",
      `  Attributi: ${Object.entries({ ...st.attributes, ...st.social }).map(([k, n]) => `${label(k)} ${n}`).join(", ")}. Abilità: ${best || "nessuna"}.`,
      t.goals.length ? `  Traguardi: ${t.goals.map((g, i) => `${i + 1}) ${g}${t.goals_done.includes(i) ? " (raggiunto)" : ""}`).join("; ")}` : "",
      p.bag.length + p.big.length ? `  Borsa: ${[...p.bag, ...p.big].map((b) => `${dex.items[b.id]?.name ?? b.id} ×${b.qty}`).join(", ")}` : "",
      ...mons,
    ].filter(Boolean).join("\n");
  }

  /** The chat as the Master rereads it; system lines only when they say something of the story. */
  private recent(skip: Set<number>): string[] {
    const rows = this.sql.exec<Msg>("SELECT id, role, character_id, display_name, content, meta_json, turn_id FROM messages WHERE hidden = 0 AND closed = 0 AND role IN ('player','master','system') ORDER BY id DESC LIMIT 80").toArray().reverse();
    return rows.filter((m) => !skip.has(m.id)).flatMap((m) => {
      const meta = metaOf(m);
      if (m.role === "master") return meta.asks ? [] : [`[Master] ${m.content}`];
      if (m.role === "player") return meta.pass ? [] : [`[${m.display_name}] ${m.content}`];
      return meta.event ? [`[Gioco] ${m.content}`] : [];
    });
  }

  // ---------- memory ----------

  /** The last turn already in the summary. In `meta`: where it was before it could be undone with the turns. */
  private summarized(): number {
    return this.get("summarized") || Number(this.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'pk_summarized'").toArray()[0]?.value ?? 0);
  }

  /** Teams and goals in few lines: who could have grown fond of whom, and what is left to reach. */
  private bondsText(players: Party[], dex: Dex): string {
    return lastLines(players.flatMap((p) => [
      `${p.trainer.name}. Traguardi: ${p.trainer.goals.map((g, i) => `${g}${p.trainer.goals_done.includes(i) ? " (raggiunto)" : ""}`).join("; ") || "nessuno"}.`,
      ...p.team.map(({ pokemon: m }) => `- ${m.nickname || dex.species[m.species]?.full_name || m.species} (di ${p.trainer.name}): Natura ${m.nature}, Felicità ${m.happiness} su 5, Lealtà ${m.loyalty} su 5`),
    ]), LIMITS.teams);
  }

  async summarize(): Promise<void> {
    const upTo = this.lastTurn();
    if (!upTo || upTo.status !== "done") return;
    const m = this.get("memory");
    const players = this.players();
    const dex = await this.dexOf(players);
    const v = await askJson(this.h.llm, null, "pk_summary", SUMMARY, render([
      block("riassunto", m.summary),
      block("fatti", m.facts.map((f) => `- ${f}`).join("\n")),
      block("squadre", this.bondsText(players, dex)),
      block("messaggi", lastLines(this.recent(new Set()), LIMITS.recentPlanner)),
    ]), SummarySchema, { maxTokens: OUT.summary, temperature: 0.4 });
    this.h.tx(() => {
      // A turn undone or played meanwhile: what it added stays, on top of the new memory.
      if (this.lastTurn()!.id < upTo.id) return;
      const cur = this.get("memory");
      const fresh = cur.facts.filter((f) => !m.facts.includes(f));
      this.set("memory", { ...cur, summary: v.riassunto, episodes: [...cur.episodes, ...(v.episodio ? [v.episodio] : [])], facts: [...v.fatti, ...fresh] });
      this.set("summarized", upTo.id);
      for (const b of v.legami) {
        const p = players.find((x) => x.team.some((y) => samePerson(y.pokemon.nickname || dex.species[y.pokemon.species]?.full_name || "", b.pokemon)));
        const text = p && this.h.table.bond(this.monOf(p, b.pokemon, dex)!.id, b.felicita, b.lealta);
        if (text) this.message("system", `${b.pokemon}: ${text}. ${b.motivo}`, { who: p.id, meta: { event: "bond" } });
      }
      for (const g of v.traguardi) {
        const p = players.find((x) => samePerson(x.trainer.name, g.chi));
        if (p && g.proposte.length) this.h.table.goalIdeas(p.id, g.proposte.filter((x) => !p.trainer.goals.includes(x)));
      }
    });
  }

  async answer(messageId: number): Promise<void> {
    const q = this.sql.exec<Msg>("SELECT id, role, character_id, display_name, content, meta_json, turn_id FROM messages WHERE id = ? AND role = 'oog_question'", messageId).toArray()[0];
    if (!q) return;
    const text = await this.h.llm("pk_oog", OOG.version, OOG.text, render([block("scena", this.sceneText(this.players())), block("recenti", lastLines(this.recent(new Set()), 1_200)), block("domanda", q.content)]), { maxTokens: OUT.oog, temperature: 0.4 });
    this.message("oog_answer", text.trim() || "Non riesco a rispondere ora: riprova.", { who: q.character_id, name: "Master (fuori gioco)", meta: { reply_to: messageId } });
  }

  // ---------- battles ----------

  private encounter(trainerId: string): Encounter | undefined {
    return this.get("encounters").find((e) => partyOf(e).includes(trainerId));
  }

  /** While a battle is on, the team and the bag are in there. */
  inBattle(trainerId: string): boolean {
    return this.encounter(trainerId)?.status === "lotta";
  }
  private free(trainerId: string) {
    if (this.inBattle(trainerId)) throw bad("durante una lotta squadra e borsa non si toccano");
  }

  /**
   * How one goes in. An encounter of several starts when each has said it, or when one starts without waiting
   * (`now`): who has not answered by then stays out of it.
   */
  async fight(trainerId: string, setup: Going & { now?: boolean }): Promise<void> {
    const settings = await this.h.settings();
    const e = this.encounter(trainerId);
    if (!e) throw bad("non c'è nessuno da affrontare");
    if (e.status === "lotta") throw new Error("stale: la lotta è già cominciata");
    this.mustTell();
    const players = this.players();
    const able = (id: string) => players.some((p) => p.id === id && p.team.some((x) => x.pokemon.hp > 0));
    if (!able(trainerId)) throw bad("nessuno della squadra è in grado di lottare: servono delle cure");
    const going: Record<string, Going> = { ...e.going, [trainerId]: { team: setup.team, reactions: setup.reactions, slots: setup.slots, inside: setup.inside, ...(setup.ambush ? { ambush: true } : {}) } };
    const missing = partyOf(e).filter((id) => able(id) && !going[id]);
    if (missing.length && !setup.now) {
      this.set("encounters", this.get("encounters").map((x) => (x.id === e.id ? { ...x, going } : x)));
      return;
    }
    const ids = partyOf(e).filter((id) => going[id] && able(id));
    const people = ids.map((id) => ({ id, ...this.h.table.fighters(id), going: going[id]! }));
    const plainFoes = await this.build(e);
    // In a stadium, from a certain rank on, they use what the strongest use.
    const great = e.kind === "trainer" && (e.official || e.level === "estremo") && rankIndex(e.rank) >= rankIndex("avanzato");
    const { foes, gear: foeGear } = great ? await this.arm(plainFoes, settings.region) : { foes: plainFoes, gear: undefined };
    const team = people.flatMap((p) => p.team);
    const { species } = await this.h.data({ species: [...new Set([...team.map((x) => x.pokemon.species), ...e.species])] });
    const dex = await this.h.data(this.h.fights.needs(team, species, e.species, e.rank, [...people.flatMap((p) => p.bag), ...foes.flatMap((f) => (f.held ? [{ id: f.held }] : []))]));
    const s = this.get("scene");
    const dark = (s.ambiente === "grotta" ? 4 : 0) + (lightOf(this.clock()) === "notte" ? 5 : 0);
    this.h.tx(() => {
      const still = this.encounter(trainerId);
      if (still?.id !== e.id || still.status !== "aperto" || this.h.running()) throw new Error("stale: la storia è andata avanti: ecco com'è adesso");
      this.h.fights.start(people.map((p) => ({
        id: p.id, trainer: p.trainer, team: p.team, bag: p.bag, reactions: p.going.reactions, inside: p.going.inside, ambush: p.going.ambush, gear: p.gear,
        // Against another trainer two of them share the field; alone, one for each side as always.
        slots: e.kind === "wild" ? p.going.slots : e.double ? 2 : 1,
        // The chosen ones go first; all the others follow, in the order of the team.
        order: [...new Set([...p.going.team.filter((id) => p.team.some((x) => x.id === id)), ...p.team.map((x) => x.id)])].map((id) => {
          const m = p.team.find((x) => x.id === id)!.pokemon;
          return { id, ability: species[m.species] ? abilityOf(m, species[m.species]!) : null };
        }),
      })), e.species, { kind: e.kind, rank: e.rank, foes: people.length * (e.double ? 2 : 1), place: { ...(e.official ? { arena: true, official: true } : {}), challenges: e.challenge ? [e.challenge] : [], cover: COVER[(s.ambiente ?? "pianura") as Habitat] ?? 0, ...(s.ambiente ? { habitat: s.ambiente } : {}) } }, { ...dex, species: { ...dex.species, ...species } }, settings, {
        foes, opponent: e.opponent, gear: foeGear, dark, meta: { encounter: e.id, carried: Object.fromEntries(people.map((p) => [p.id, p.bag.map((i) => i.id)])) },
      });
      this.set("encounters", this.get("encounters").map((x) => (x.id === e.id ? { ...x, trainer: ids[0]!, party: ids.slice(1), going: undefined, status: "lotta" as const } : x)));
      const fight = this.h.fights.open(trainerId);
      // Before the first round: who is on the other side.
      if (fight && e.kind === "trainer") this.h.fights.tell(fight.id, 0, 1, `${capital(e.opponent ?? "")} manda in campo ${e.names.slice(0, people.length).join(" e ")}.${e.intro ? ` ${e.intro}` : ""}`);
      this.h.table.seen(e.kind === "wild" ? e.species : e.species.slice(0, people.length));
    });
    this.after(trainerId, []);
  }

  private async arm(foes: Foe[], region: string) {
    const { species } = await this.h.data({ species: foes.map((f) => f.species), items: [MEGA_STONE], fight: true });
    const { moves } = await this.h.data({ moves: [...new Set(foes.flatMap((f) => f.draft.moves))] });
    return armed(foes, wayOf(region), { megas: new Set(Object.values(species).flatMap((s) => (s.stage === "mega" && s.num !== null ? [s.num] : []))), species, moves });
  }

  /** A companion steps in beside who has something wild in front, before it starts. */
  join(trainerId: string, encounter: string) {
    this.mustTell();
    const e = this.get("encounters").find((x) => x.id === encounter);
    if (!e || e.status !== "aperto") throw new Error("stale: la storia è andata avanti: ecco com'è adesso");
    if (this.encounter(trainerId)) throw bad("hai già qualcuno davanti");
    if (e.kind !== "wild") throw bad("è una sfida: la decide chi è stato sfidato");
    this.set("encounters", this.get("encounters").map((x) => (x.id === e.id ? { ...x, party: [...(x.party ?? []), trainerId] } : x)));
  }

  choose(trainerId: string, seq: number, choice: Choice | { type: "let" }) {
    this.move(trainerId, () => this.h.fights.choose(trainerId, seq, choice));
  }
  ballAfter(trainerId: string, seq: number, item: string, target?: string) {
    this.h.fights.ballAfter(trainerId, seq, item, target);
  }
  react(trainerId: string, reactions: Order) {
    this.move(trainerId, () => this.h.fights.react(trainerId, reactions));
  }
  /** One who is away: the server plays for them, so that the others go on. */
  auto(trainerId: string, on: boolean) {
    if (!this.inBattle(trainerId)) throw bad("non sta lottando");
    this.move(trainerId, () => this.h.fights.auto(trainerId, on));
  }
  private move(trainerId: string, f: () => void) {
    const before = this.h.fights.waiting(trainerId);
    f();
    this.after(trainerId, before);
  }
  private after(trainerId: string, before: string[]) {
    this.tellLater(trainerId);
    const f = this.h.fights.open(trainerId);
    if (!f || f.engine.b.over) return;
    for (const id of this.h.fights.waiting(trainerId)) if (id !== trainerId && !before.includes(id)) this.h.turnOf(id, f.engine.b.round);
  }

  /** A round just finished is told in the background: the battle never waits for it. */
  private tellLater(trainerId: string) {
    const f = this.h.fights.open(trainerId);
    if (f && this.untold(f.id, f.engine).length) this.h.enqueue("pk_battle_tell", { trainer: trainerId, battle: f.id });
  }
  private untold(battleId: string, e: Engine): (Event & { step: number })[] {
    const last = this.h.fights.tells(battleId).at(-1);
    return this.h.fights.eventsSince(battleId, (last?.seq ?? 1) - 1).filter((x) => x.round > (last?.round ?? 0) && (x.round < e.b.round || e.b.over));
  }

  async tellRounds(trainerId: string, battleId: string): Promise<void> {
    // The rounds finished while the model was writing go in the next pass, together.
    for (let i = 0; i < 4; i++) {
      const f = this.h.fights.open(trainerId);
      if (!f || f.id !== battleId) return;
      const events = this.untold(battleId, f.engine);
      if (!events.length) return;
      const { round, step } = events.at(-1)!;
      const text = await this.tellRound(f.engine, battleId, events);
      const after = this.h.fights.open(trainerId);
      // Taken back in the meantime: that round never happened.
      if (!after || after.id !== battleId || after.seq < step) continue;
      this.h.fights.tell(battleId, round, step, text);
    }
  }

  /** The smallest of the calls: the round's facts, who is in the field, a line on the place. */
  private async tellRound(e: Engine, battleId: string, events: Event[]): Promise<string> {
    const bar = (m: Mon) => (m.hp <= 0 ? "a terra" : m.hp >= m.max ? "fresco" : m.hp > m.max / 2 ? "un po' provato" : m.hp > 1 ? "ferito" : "allo stremo");
    const seen = Object.values(e.b.mons).filter((m) => events.some((x) => x.mon === m.id) || (m.team < 2 && e.active(m.side)?.id === m.id));
    const owner = (m: Mon) => (m.side === 0 ? `di ${e.team(m).name}` : e.b.kind === "wild" ? "selvatico" : `di ${e.b.teams[1]!.name}`);
    const s = this.get("scene");
    const before = this.h.fights.tells(battleId).at(-1)?.text ?? "";
    const line = (x: Event) => `- ${inWords(x.text)}`;
    const all = events.filter((x) => x.kind !== "round" && x.only === undefined && !/^Iniziativa/.test(x.text));
    // With many in the field: what happened stays, the tries go first.
    const facts = (estimateTokens(all.map(line).join("\n")) > LIMITS.battleFacts ? all.filter((x) => x.kind !== "roll" && x.kind !== "info") : all).map(line);
    const fallen = seen.filter((m) => m.hp <= 0).map((m) => m.name);
    const user = render([
      block("campo", [`${s.luogo || "All'aperto"}${s.momento ? `, ${s.momento}` : ""}.`, ...seen.map((m) => (m.human ? `${m.name}, in campo di persona: ${bar(m)}` : `${m.name}${m.name === m.species || seen.length > 4 ? "" : `, un ${m.species}`} ${owner(m)}: ${m.types.join("/")}${seen.length > 4 ? "" : `, Natura ${m.nature}`}, ${bar(m)}`))].join("\n")),
      block("prima", before.split(/(?<=[.!?…])\s/)[0] ?? ""),
      block("fatti", lastLines([...facts, ...fallen.map((n) => `- Alla fine ${n} è a terra e non si rialza.`)], LIMITS.battleFacts)),
    ]);
    const text = await this.h.llm("pk_battle", BATTLE.version, BATTLE.text, user, { maxTokens: seen.length > 2 ? OUT.battleMany : OUT.battle, temperature: 0.9 });
    return staysDown(onlyFacts(whole(text).replace(/\*\*/g, "").trim(), Object.values(e.b.mons).filter((m) => m.hp > 0).map((m) => m.name), !!e.b.caught?.length), fallen);
  }

  /** The battle is over and the player has seen how it went: the team is as it came out of it. */
  async close(trainerId: string, seq: number): Promise<void> {
    const settings = await this.h.settings();
    const f = this.h.fights.open(trainerId);
    const enc = this.encounter(trainerId);
    if (!f || !enc) throw new Error("stale: questa lotta è già chiusa");
    if (f.seq !== seq) throw new Error("stale: la lotta è andata avanti: ecco com'è adesso");
    const { b, book } = f.engine;
    if (!b.over) throw bad("la lotta non è finita");
    const foes = f.meta.foes as Foe[];
    const { species, items: machines } = await this.h.data({ species: foes.map((x) => x.species), items: enc.official?.cup === "palestra" ? [...GYM_PRIZES] : [] });
    this.h.tx(() => {
      if (this.h.fights.open(trainerId)?.seq !== seq) throw new Error("stale: la lotta è andata avanti: ecco com'è adesso");
      const seats = this.h.fights.company(trainerId).filter((x) => this.players().some((p) => p.id === x.id));
      const all = Object.values(b.mons);
      const theirs = all.filter((m) => m.side === 1);
      const won = b.over!.winner === 0;
      const lost = b.over!.winner === 1;
      const strongest = RANKS[Math.max(...theirs.map((m) => rankIndex(m.rank)))]!;
      const prize = won && enc.kind === "trainer" ? Math.floor(prizeMoney(strongest, theirs.length) / Math.max(1, seats.length)) : 0;
      const status = (m: Mon) => LASTING.filter((k) => m.status[k as keyof Mon["status"]]);
      const carried = f.meta.carried as string[] | Record<string, string[]>;
      const opponent = enc.opponent ?? (theirs.length > 1 ? `${countNames(enc.names)} selvatici` : `${enc.names[0]} selvatico`);
      const lines: string[] = [];
      const told: string[] = [];
      if (enc.opponent && named(enc.opponent)) {
        const faced = { ...this.get("faced") };
        const key = facedAs(faced, enc.opponent) ?? enc.opponent;
        const f = faced[key];
        delete faced[key];
        faced[key] = { team: enc.species, names: enc.names, fights: (f?.fights ?? 0) + 1, lost: (f?.lost ?? 0) + (won ? 1 : 0), ...(enc.official ? { cup: enc.official.cup } : {}) };
        this.set("faced", Object.fromEntries(Object.entries(faced).slice(-20)));
      }
      const trained: { name: string; points: number }[] = [];
      for (const seat of seats) {
        const team = b.teams[seat.team]!;
        const mine = all.filter((m) => m.team === seat.team && !m.human);
        const human = all.find((m) => m.human && m.team === seat.team);
        // Who walked out has not won.
        const mineWon = won && !team.gone;
        const mineLost = lost || (!!team.gone && !won);
        // Who grew close to its trainer, and did not ask anything of it, learns more (p. 615).
        const own = this.players().find((p) => p.id === seat.id);
        const points = new Map(mine.filter((m) => m.since > 0).map((m) => [m.id, trainingPoints({ mine: m.rank, strongest, foes: theirs.length, won: mineWon, lost: mineLost, standing: team.active.includes(m.id) && m.hp > 0 }) + (f.engine.bond(m) > 0 && !m.count.bond1 ? rankIndex(own?.trainer.rank ?? "principiante") + 1 : 0)]));
        const bag = team.bag.map((x) => ({ ...x }));
        for (const id of team.thrown ?? []) {
          const at = bag.find((x) => x.id === id);
          if (at) at.qty++;
          else bag.push({ id, qty: 1, doses: null });
        }
        // Someone who fought had with it what doubles the prize.
        const rich = mine.some((m) => m.since > 0 && m.kit && book.items[m.kit]?.fx?.is?.includes("riches")) ? 2 : 1;
        // The League adds its own to the prize.
        const money = mineWon ? Math.round(prize * rich * (enc.official ? 1.5 : 1)) : 0;
        const climb = this.get("climb");
        const cup = mineWon && enc.official && own ? reward(enc.official, enc.opponent ?? "", own.trainer.badges, climb[seat.id] ?? START) : null;
        if (cup) {
          this.set("climb", { ...climb, [seat.id]: cup.climb });
          lines.push(`${team.name} ${cup.text}`);
          told.push(`${team.name} ${cup.text}`);
        }
        this.h.table.afterBattle(seat.id, {
          mons: mine.map((m) => ({ id: m.id, hp: m.hp, will: Math.max(m.will, Math.min(m.stats.will, m.will + (mineWon && m.since > 0 ? 1 : 0))), status: status(m), held: m.held, training: points.get(m.id) ?? 0, gave: (["classe", "bellezza"] as const).filter((k) => m.count[`gave_${k}`]) })),
          bag, gear: team.gear,
          // What cannot be used in a battle never left the bag.
          carried: (Array.isArray(carried) ? carried : (carried[seat.id] ?? [])).filter((id) => book.items[id]?.remedy || book.items[id]?.seal), won: mineWon, money, ...(cup?.medal ? { badge: cup.medal } : {}), ...(human ? { hp: human.hp } : {}),
        }, settings);
        // Every other medal the leader adds a machine, the last one that never wears out (p. 15).
        const nth = cup?.medal && own ? own.trainer.badges.length + 1 : 0;
        const machine = nth && nth % 2 === 0 ? machines[GYM_PRIZES[nth >= MEDALS ? 1 : 0]] : undefined;
        if (machine) {
          this.h.table.giveItem(seat.id, machine.id, 1, { species: {}, moves: {}, abilities: {}, items: machines });
          lines.push(`${team.name} riceve ${machine.name}.`);
          told.push(`${team.name} riceve in dono ${machine.name}.`);
        }
        if (money) lines.push(seats.length > 1 ? `${team.name} vince ${money} ₽.` : `Vince ${money} ₽.`);
        const caught = (b.caught ?? []).filter((c) => c.team === seat.team);
        for (const c of caught) {
          const m = b.mons[c.mon]!;
          const foe = foes[Number(m.id.slice(3))]!;
          const rare = species[foe.species];
          if (rare && !/pokémon/i.test(rare.category)) this.set("legends", [...new Set([...this.get("legends"), rare.id])]);
          const happy = book.items[c.item]?.seal?.happy ? 1 : 0;
          lines.push(this.h.table.welcome(seat.id, foe.draft, species[foe.species]!, foe.rank, { origin: `catturato: ${this.get("scene").luogo}`, ability: foe.ability, happiness: (c.fainted ? 0 : 2) + happy, loyalty: c.fainted ? 0 : 1, hp: m.hp, will: m.will, status: status(m) }, settings));
        }
        trained.push(...mine.filter((m) => points.get(m.id)).map((m) => ({ name: m.name, points: points.get(m.id)! })));
        const down = mine.filter((m) => m.hp <= 0 && m.since > 0).map((m) => m.name);
        const hurt = mine.filter((m) => m.hp > 0 && m.since > 0 && m.hp <= m.max / 2).map((m) => m.name);
        const of = seats.length > 1 ? ` di ${team.name}` : "";
        told.push(
          caught.length ? `${caught.map((c) => b.mons[c.mon]!.name).join(" e ")} ${caught.length > 1 ? "sono catturati e ora sono" : "è catturato e ora è"} con ${team.name}.` : "", team.gone ? `${team.name} ha lasciato la lotta prima della fine.` : "",
          down.length ? `Esausti${of}: ${down.join(", ")}.` : "", hurt.length ? `Feriti${of}: ${hurt.join(", ")}.` : "", mine.every((m) => m.hp <= 0) ? `Tutta la squadra${of} è esausta.` : "",
          human && human.hp <= 0 ? `${team.name} ha perso i sensi.` : human && human.hp <= human.max / 2 ? `${team.name} è ferito.` : "",
        );
      }
      const names = seats.map((x) => b.teams[x.team]!.name).join(" e ");
      const many = seats.length > 1;
      const tells = this.h.fights.tells(f.id).filter((x) => x.round > 0).map(({ round, text }) => ({ round, text }));
      const caught = !!b.caught?.length;
      const result = caught ? "catturato" : RESULT[won ? "won" : lost ? "lost" : "fled"];
      this.message("system", [`Lotta di ${names} contro ${opponent}: ${b.over!.why}.`, ...lines].join(" "), {
        who: enc.trainer, meta: { event: "battle", battle: { opponent, result, rounds: b.round, tells, trained, money: prize, ...(many ? { trainers: seats.map((x) => b.teams[x.team]!.name) } : {}) } }, turn: this.lastTurn()?.id ?? null,
      });
      this.set("fought", [...this.get("fought"), {
        ...(enc.kind === "trainer" ? { won } : {}), trainer: enc.trainer, trainers: seats.map((x) => x.id),
        text: [
          `${names} contro ${opponent}: ${won ? (many ? `hanno vinto ${names}` : `ha vinto ${names}`) : lost ? `${names} ${many ? "hanno" : "ha"} perso` : `nessun vincitore, ${b.over!.why}`}, dopo ${b.round} round.`,
          ...told, tells.length ? `Com'è finita: ${tells.at(-1)!.text}` : "",
        ].filter(Boolean).join(" "),
      }]);
      this.set("encounters", this.get("encounters").filter((x) => x.id !== enc.id));
      // Who was in the field at the end is still out.
      this.set("out", { ...this.get("out"), ...Object.fromEntries(seats.map((x) => [x.id, b.teams[x.team]!.active.filter((id) => !b.mons[id]!.human && b.mons[id]!.hp > 0)])) });
      this.h.fights.remove(trainerId);
      this.go();
    });
  }

  /** Admin: a battle left half-way ends there, with nobody winning. What has happened in it stays. */
  async stop(trainerId: string): Promise<void> {
    if (!this.inBattle(trainerId)) throw bad("non sta lottando");
    const seq = this.h.fights.halt(trainerId);
    await this.close(trainerId, seq);
  }

  // ---------- Center and shop ----------

  async center(trainerId: string): Promise<void> {
    const settings = await this.h.settings();
    const dex = await this.h.data({ species: this.h.table.wanted(trainerId).species });
    this.free(trainerId);
    this.mustTell();
    if (!this.get("scene").centro) throw bad("qui non c'è un Centro Pokémon: chiedi al Master di raggiungerne uno");
    this.message("system", this.h.table.center(trainerId, dex, settings), { who: trainerId, meta: { event: "center" } });
  }

  async shop(): Promise<string> {
    const text = await this.h.shop();
    if (!this.get("scene").negozio) throw bad("qui non c'è un negozio aperto: chiedi al Master di raggiungerne uno");
    return text;
  }

  /** A medicine from the bag, between one scene and the next. */
  async treat(trainerId: string, item: string, pokemon: string): Promise<void> {
    const settings = await this.h.settings();
    const dex = await this.h.data({ species: this.h.table.wanted(trainerId).species, items: [item] });
    this.free(trainerId);
    this.mustTell();
    this.message("system", this.h.table.treat(trainerId, item, pokemon, dex, settings), { who: trainerId, meta: { event: "treat" } });
  }
  async trade(trainerId: string, o: { action: "buy" | "sell"; item: string; qty: number; pocket?: Pocket }): Promise<void> {
    const dex = await this.h.data({ items: [o.item] });
    this.free(trainerId);
    this.mustTell();
    if (!this.get("scene").negozio) throw bad("qui non c'è un negozio aperto: chiedi al Master di raggiungerne uno");
    const text = o.action === "buy" ? this.h.table.buy(trainerId, o.item, o.qty, dex) : this.h.table.sell(trainerId, o.item, o.pocket ?? "piccola", o.qty, dex);
    this.message("system", text, { who: trainerId, meta: { event: "shop" } });
  }

  // ---------- what the page sees ----------

  /** The page's poll: new messages, and how things stand. Nothing secret: no outline, no plans, no foes' values. */
  view(trainerId: string | null, after: number, admin: boolean) {
    const rows = this.sql.exec<Msg & { created_at: string }>("SELECT id, role, character_id, display_name, content, created_at, meta_json, turn_id FROM messages WHERE id > ? AND hidden = 0 AND closed = 0 ORDER BY id DESC LIMIT 200", after).toArray().reverse();
    const hidden = this.sql.exec<{ id: number }>("SELECT id FROM messages WHERE hidden = 1 OR closed = 1 ORDER BY id DESC LIMIT 200").toArray().map((r) => r.id);
    const names = new Map(this.players().map((p) => [p.id, p.trainer.name]));
    const s = this.get("scene");
    const r = this.told() ? this.round() : null;
    const fight = trainerId ? this.encounter(trainerId) : undefined;
    const t = this.lastTurn();
    return {
      begun: this.begun(), told: this.told(), turn: this.h.turnInfo(), step: t?.status === "running" ? t.step : null,
      messages: rows.map(({ meta_json, turn_id: _turn, ...m }) => ({ ...m, mine: m.character_id !== null && m.character_id === trainerId, meta: meta_json ? (JSON.parse(meta_json) as unknown) : null })),
      hidden,
      scene: { place: s.luogo, moment: r ? momentOf(this.clock()) : "", weather: s.meteo, center: s.centro, shop: s.negozio, people: this.facesHere(s.presenti), habitat: s.ambiente, day: r ? dayOf(this.clock()) : 1, hour: r ? hourOf(this.clock()) : "" },
      no_training: r && trainerId ? this.noTraining(trainerId) : null,
      checks: this.get("checks").map(({ id, trainer, who, label: l, dice, minus, need, purpose, done, pokemon, luck, eased }) => ({ id, mine: trainer === trainerId, who, pokemon, label: l, dice, minus, need, purpose, done, luck: !!luck, eased: eased ?? 0 })),
      out: this.outside(),
      contest: this.contestNow(trainerId, Object.fromEntries(names)),
      encounters: this.get("encounters").map((e) => ({ id: e.id, mine: !!trainerId && partyOf(e).includes(trainerId), trainer_id: e.trainer, trainer: partyOf(e).map((id) => names.get(id) ?? "").filter(Boolean).join(" e "), party: partyOf(e).map((id) => ({ id, name: names.get(id) ?? "", ready: !!e.going?.[id], auto: e.status === "lotta" && !!this.h.fights.company(e.trainer).find((x) => x.id === id)?.auto })), can_join: !!trainerId && e.status === "aperto" && e.kind === "wild" && !fight && !partyOf(e).includes(trainerId), challenge: e.challenge ? CHALLENGES[e.challenge] : null, face: e.face ?? null, kind: e.kind, name: e.opponent ?? e.names[0]!, species: e.kind === "wild" ? e.species[0]! : null, look: e.look ?? null, official: e.official ? officialText(e.official) : null, double: !!e.double, intro: e.intro ?? null, count: e.species.length, forced: e.forced, fighting: e.status === "lotta" })),
      round: r && { phase: r.phase, waiting: r.waiting.map((id) => names.get(id) ?? ""), declared: r.declared.map((id) => names.get(id) ?? ""), me: !!trainerId && r.waiting.includes(trainerId), spoken: !!trainerId && r.declared.includes(trainerId) },
      fight: fight?.status === "lotta" ? fight.id : null,
      climb: trainerId ? climbText(this.get("climb")[trainerId]) : null,
      can_undo: !!t && t.status !== "running" && (admin || (t.actor_character_id === trainerId && t.mode !== "opening")),
      ...(admin ? { direction: this.get("direction") } : {}),
    };
  }

  private contestNow(trainerId: string | null, names: Record<string, string>) {
    const c = this.get("contest");
    return c && contestView(c, trainerId, names);
  }

  /** Those present whom the telling has already named. */
  private facesHere(present: string[]) {
    const faces = this.get("faces");
    return present.flatMap((n) => { const name = shortName(n); return faces[name] ? [{ name, ...faces[name] }] : []; });
  }

  /** Someone else's battle, watched: the same picture without the choices. */
  battle(trainerId: string, viewer: string | null) {
    const v = this.inBattle(trainerId) ? this.h.fights.view(trainerId) : null;
    if (!v) return v;
    if (viewer === trainerId) return v;
    return { ...v, ask: null, can_undo: false, log: v.log.filter((x) => x.only === undefined) };
  }

  fronts = () => this.get("fronts");

  /** For the admin: the secret scenario and the memory. */
  secrets() {
    const { scenario, notes, memory, direction } = { scenario: this.director.scenario(), notes: this.get("notes"), memory: this.get("memory"), direction: this.get("direction") };
    const usage = this.sql.exec("SELECT role, count(*) AS calls, sum(prompt_tokens) AS input, sum(completion_tokens) AS output, sum(cost_usd) AS cost FROM usage_log GROUP BY role ORDER BY role").toArray();
    return { scenario, script: this.director.script().length, notes, memory, direction, usage, plan_error: this.director.planError() };
  }
}

const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
/** "3 Brumotto e 1 Granchione". */
function countNames(names: string[]): string {
  const n = new Map<string, number>();
  for (const x of names) n.set(x, (n.get(x) ?? 0) + 1);
  const all = [...n].map(([x, k]) => `${k} ${x}`);
  return all.length < 2 ? all.join("") : `${all.slice(0, -1).join(", ")} e ${all.at(-1)}`;
}

type Cast = { name: string; person: Person | null; face: Face | null }[];

interface Effects {
  encounters: Encounter[];
  /** What the wild one looks like, for the telling. */
  looks: Map<string, string>;
  awards: { trainer: string; text: string; rare?: boolean; money?: number; item?: { id: string; qty: number } }[];
  /** Medicines used in the story, and who had the team treated at the Center. */
  treats: { trainer: string; pokemon: string; item: string }[];
  healed: string[];
  /** Challenges already open that go on. */
  kept: Set<string>;
  contest: Contest | null;
  joins: { trainer: string; encounter: Pick<Encounter, "id" | "rank">; foe: Foe; species: SpeciesEntry }[];
  items: Dex["items"];
  rename: (text: string) => string;
}

export interface TrainAct {
  pokemon: string[]; attribute: string; skill: string; difficulty: number; coach: { attribute: string; skill: string };
  food: { item: string; pokemon: string } | null; text: string;
}
export type ContestAct = { act: "enter"; pokemon: string } | { act: "leave" } | { act: "close" } | ({ act: "show"; phase: number; fate: boolean } & Showing);
export type StoryAct =
  | { do: "start"; notes: string; script: string } | { do: "say"; text: string } | { do: "pass" } | { do: "ask"; text: string } | { do: "roll"; check: string; will: boolean } | { do: "will"; check: string; use: "luck" | "pain" }
  | { do: "ball"; pokemon: string; out: boolean } | ({ do: "contest" } & ContestAct)
  | { do: "proceed" } | { do: "stop"; trainer: string } | { do: "direct"; text: string } | { do: "undo" } | { do: "again" } | { do: "retry" }
  | ({ do: "train" } & TrainAct)
  | ({ do: "fight"; now?: boolean } & Going) | { do: "join"; encounter: string } | { do: "auto"; trainer: string; on: boolean } | { do: "center" } | { do: "treat"; item: string; pokemon: string } | { do: "trade"; action: "buy" | "sell"; item: string; qty: number; pocket?: Pocket };
export type BattleAct =
  | { do: "choose"; seq: number; choice: Choice | { type: "let" } } | { do: "undo"; seq: number } | { do: "react"; reactions: Order } | { do: "ball"; seq: number; item: string; target?: string } | { do: "auto"; on: boolean } | { do: "close"; seq: number };
