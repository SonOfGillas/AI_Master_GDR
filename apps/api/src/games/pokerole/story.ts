import { newId } from "../../auth";
import { block, render, type Block } from "../../context/budget";
import { andList, askText, busyText, readAnswer, astray, redone, sayLong, stillBusyText, toAsk, type Busy, type Commitment, type LongAsk } from "../../match/busy";
import { hooksForTurn, afterTurn, decide, NO_DRIFT, type Drift } from "../../match/hooks";
import { afterDates, datesText, lostBy, overrun, unkept, type Appointment, type DateSaid } from "../../match/dates";
import { lightAt, onlyWeather, wrongLight } from "../../match/light";
import { sameSpot as sameArea, stepsByEvents } from "../../match/spine";
import { unveil, veiled, veilText } from "../../match/veil";
import { askedIn, badLead, undiced, unthreaded, beatMissing, decided, dutyOf, proposes, rolledAgain, scriptText, stepsIn, threadsNow, threadsView, tied, touchedIn, undecided, woven, type Woven } from "../../match/threads";
import { beatsToFacts, livedNow, livedText } from "../../match/links";
import { askedGroup, cutText, cutTo, handOver, leftAt, nextGroup, otherGroupsText, wordOf, type Apart } from "../../match/alternate";
import { join, newScene, onePlace, sameSpot, type Scene, type Side, type Stage, type Word } from "./sides";
import { startText, type Start } from "../../match/intro";
import { agendasView, beatActed, leaks, plainInvite, renderCharacters, safeInvite, withInvite } from "../../match/npcs";
import { actsOf, afterPlay, readDeadline, sayStamp, stamp, type Agendas } from "./agendas";
import { THINK } from "../../llm/client";
import { LENGTH_LIMIT } from "../../match/planner";
import { undoTurnPeople } from "../../match/ids";
import { fitLines, undoFacts, undoSummaries, type FactRow } from "../../match/memory";
import { addSummary, bringIn, chapters, conclude, recall, remember, synopsis, tidy, toTidy, withdraw } from "../../match/past";
import { applyRelation, relationLine, relationsAmong, undoRelations } from "../../match/relations";
import { apart } from "../../match/registry";
import { innerLines, mindsOf, rememberInner, settleInner, timelyInner } from "../../match/inner";
import { beforeDice, forgotten, holdStances, owning, reopened, stanceLines, stancesForPrep, stancesText, steadied, toldBy, turnedRound, withStances, type Stance } from "../../match/stance";
import { cutRepeats, samePerson, told, wornPhrases, wornText, wornWords, noEcho } from "../../match/repeats";
import { onlyTry, safePurpose } from "../../match/spoilers";
import type { TurnInfo, TurnRow } from "../../match/turn";
import { estimateTokens } from "../../text/normalize";
import type { PokeroleArena, Foe } from "./arena";
import { CHALLENGES, FINE, FOULS, type Challenge, type Choice, type Engine, type Event, type Gear, type Mon, type Place } from "./battle";
import type { ItemEntry, Kind, MoveEntry, SpeciesEntry } from "./data";
import { moveFx } from "./effects";
import { foeCount, foeRank, groupRank, hordeCount, keyOf, crowd, type Habitat, outcomeOf, OUTCOME, moveCheck, pokemonCheck, prizeMoney, trainerCheck, trainingPoints, typesOf, type Level, type Outcome } from "./encounters";
import { contestOver, contestView, finished, liked, openContest, perform, PHASES, purse, ranking, showDice, SHOWS, type Contest, type Showing } from "./contest";
import type { Order } from "./opponent";
import type { Embed } from "./archive";
import { askJson, firstLines, lastLines, type Llm } from "./calls";
import { PokeroleCoach, type GrowAct } from "./coach";
import { Director, WIDE, type Fronts, type Where } from "./direction";
import { armed, climbText, facedAs, MEDALS, officialText, grownUp, named, reward, roadText, START, typeIn, wayOf, type Climb, type Cup, type Faced, type Official, gymKey, gymOf, passed, tried, type Trials } from "./league";
import { parseGod, respend, type GodOp, type GodResult } from "./god";
import { crystalOf, GEAR, MEGA_STONE, TERA_CRYSTAL, WORN } from "./powers";
import { chart, findArea, firstMap, mapText, NO_MAP, type WorldMap } from "./map";
import { ends, errandsText, missions, roadSecrets, RoadSchema, roadsText, roadView, settle, unwritten, type Mission } from "./roads";
import { evolutionNote, gapOf, HARDEST, PENSION, SESSION_HOURS, trainTogether, trainerStep, type Machine } from "./growth";
import { alike, goalDue, GoalsSchema, measureText, wrongGoal } from "./goals";
import { seal } from "./capture";
import { calledBalls, freshen, inWords, notHere, onlyFacts, PlanSchema, staysDown, SummarySchema, unhanded, wantsContest, whole, withoutAnimals, wrong, type Plan } from "./plan";
import { BATTLE, EVOLUTION, GOALS, GOD, MOMENT, NARRATOR, OOG, PLANNER, ROAD, SUMMARY, TRY } from "./prompts";
import { abilityOf, knownMoves, label, pokemonStats, rankIndex, trainerStats, type Pokemon, type Spread, type Trainer } from "./rules";
import { lastsText, movesNamed, outsideOf, shown, useText, type Use } from "./outside";
import { ASK_MS, ASKS_A_ROUND, EFFECT_HELP, EFFECTS, LINE_CHARS, LINES_A_ROUND, MomentSchema, noTalk, salient, TrySchema, VOICES_A_BATTLE, voicesOf, type Attempt, type Effect, type Talk } from "./banter";
import { Scale, tooHard, tune, type Tuned } from "./balance";
import { addForgotten, askAgain, inOrder, ladderText, ownerOf, shareOut, untold } from "../../match/ladder";
import { backgroundOf, documentOf, groundless, offStage, outOfNowhere, spokenFor, updateStaged, upstaged, type Staged } from "../../match/onstage";
import { aimless, idleRoll, mainName, sameOne, settled, unprompted, updatePurposes, type Purpose, type Stakes } from "../../match/stakes";
import { keptStory, readStory, revealName, storyName, storyToIds, WHERE } from "./ids";
import { called, company, isOther, otherId, otherOf, othersText, ownedBy, withSeen, type Company, type Other } from "./others";
import { activeText, boostOf, endLines, leaves, NO_STRETCH, SCENE_HOURS, sceneOver, SHORT, untilText, type Active, type Ended, type Stretch, type Why } from "./scenes";
import { fullSheet, shortSheet, voiceOf, type Around, type Face, type Known, type Person } from "./people";
import { RANKS, type PokeroleSettings, type Rank } from "./settings";
import type { Dex, PokeroleTable, Pocket } from "./table";
import { advance, dayOf, eightsIn, hourOf, lightOf, momentOf, readHour, sayPassed, saySpan, sayTime, sayUntil, startOf } from "./time";

// The story of a Pokérole match (docs/PIANO_POKEROLE.md, phase 5): the round of declarations, the Master's turn
// (plan → narrate), checks, encounters, battles, Center and shop. It lives inside the MatchDO, next to the Cthulhu
// Master and apart from it: they share the messages, the turns, the job queue and the notifications (`Host`).
// Where the story goes is prepared above the turns: scenario, master plan, session preparation (direction.ts).
//
// A turn first asks for the dice, if any; then, with the results, it tells everything once. Whatever a turn does
// to teams, bags and memory is written together with its telling, and undone with it (`pk_snapshots`).

/** Tokens of each part of a call (docs/PIANO_POKEROLE.md, 7: measured in phase 5). */
export const LIMITS = {
  summary: 1_100, people: 1_400, trainers: 3_000,
  /** What has happened (match/past.ts): the turning points still open, always; then what the scene calls back. */
  turning: 800, facts: 1_400, episodes: 900, relations: 700,
  /** The well-known people of the setting: who is here, and a few who could turn up. */
  world: 900,
  /** The summary call: the teams, for the bonds. The goals call: who they are and what they have done. */
  teams: 900, goalTeams: 2_000,
  recentPlanner: 6_000, recentNarrator: 3_000, action: 2_500,
  /** Gyms, and those already fought. */
  road: 700,
  /** The areas of the map, nearest first. */
  map: 350,
  /** The roads near here: who lives there, whom one meets, what they hide. */
  roads: 550,
  /** A battle call: what happened in the round. */
  battleFacts: 650,
  /** What was said and tried in the round. */
  battleWords: 450,
  /** The moves used outside a battle in this turn: what each does there. */
  moves: 500,
  /** The Pokémon of the others, with their moves. */
  others: 500,
  /** How who is here stands now, and what they have said. */
  stances: 700,
  /** Why those in the scene are there. */
  script: 2_600,
  /** The admin's corrections: teams in full, and the messages one can go back to. */
  godTeams: 4_500, godMessages: 5_000,
  /** What the admin has asked for at every turn. */
  rules: 900,
} as const;
export const OUT = { planner: 3_200, battle: 300, battleMany: 480, try: 420, moment: 220, summary: 2_400, oog: 250, goals: 900, evolution: 260, road: 700, god: 3_000 } as const;
/** What a leader gives with some medals: a machine for one use, then one for ever. */
const GYM_PRIZES = ["dt-mossa-base", "mt-mossa-base"] as const;
/** The script for the talk before playing, when a provider refuses it whole. */
const INTRO_SMALL = 100_000;
/** Turns between two summaries; when a day ends, fewer are enough. */
const SUMMARY_EVERY = 12;
const SUMMARY_AT_NIGHT = 5;
/** Turns that can be undone, or gone back to. The opening always can. */
const SNAPSHOTS = 40;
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
  /** The species named in each text. */
  speciesIn(texts: string[]): Promise<string[][]>;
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
  embedder: Embed | null;
  /** What a player and the Master agreed before playing (match/intro.ts). */
  startOf(trainer: string): Start | null;
  /** The starts this turn has to tell, and whether one is still to be told. */
  arriving(ids: string[], turn: number): { who: string; start: Start }[];
  untold(trainer: string): boolean;
}


/** Who the players have met. What has happened is in the tables both games share (match/past.ts); before 01/01/2027 it was here. */
interface Memory { people: Record<string, string>; summary?: string; episodes?: string[]; facts?: string[] }
interface CheckAsk {
  id: string; trainer: string; who: string; pokemon: string | null; label: string; dice: number; minus: number; need: number; purpose: string;
  done: { rolled: number[]; net: number; outcome: Outcome; will: boolean } | null;
  /** Will spent for the scene: a die to roll again; pain that is not felt. */
  luck?: boolean; eased?: number;
  /** Decided before the dice, and kept from the players until the result. */
  stakes?: Stakes;
}
/** Will spent for a whole scene (p. 28): it holds until the place changes, or for some hours. */
interface Strain { place: string; at: number; /** Since scenes are counted (scenes.ts). */ scene?: number; luck?: boolean; pain?: number }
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
  /** What the two have agreed on (plan.ts, `regole`). */
  rules?: { each?: number; stop?: number };
  /** Too important to the story to give up. */
  steadfast?: boolean;
  /** Much fewer than three or more players: each will be worth several of theirs. */
  boss?: boolean;
  /** Why it is meant to be this hard, and how the opponents were made for it when it started (balance.ts). For the admin. */
  why?: string; tuned?: Tuned;
}
interface Going { team: string[]; reactions: Order; slots: number; inside: boolean; ambush?: boolean }
/** What was agreed before the battle, in words. */
const rulesText = (e: Encounter) => (e.rules?.each ? [e.rules.each === 1 ? "un Pokémon a testa" : `al massimo ${e.rules.each} Pokémon a testa`, e.rules.stop ? `ci si ferma quando uno dei due scende a ${e.rules.stop} PS` : ""].filter(Boolean).join(", ") : "");
/** "Orsola, la guardiana": the name alone. */
const turning = (f: FactRow) => f.importance === 5 && f.closed_turn === null;
const shortName = (n: string) => n.split(/[,(]/)[0]!.trim();
const partyOf = (e: Encounter) => [e.trainer, ...(e.party ?? [])];
/** What there is to hide behind, in each kind of place. */
const COVER: Record<Habitat, Place["cover"]> = { citta: 2, foresta: 2, montagna: 2, grotta: 2, vulcano: 1, ghiaccio: 1, pianura: 0, deserto: 0, acqua: 0 };
/** A training session (growth.ts), already rolled: it is one of the plays, and pays when the turn is told. */
interface Training {
  trainer: string; label: string; coach: string; difficulty: number;
  /** The trainer's own roll; null = no one made it, nothing to guide. */
  net: number | null; rolled: number[]; food: string | null; meal: string | null;
  /** `label`, `difficulty`: its own exercise; a session of before 29/12/2026 has one for all, above. */
  results: { id: string; name: string; label?: string; difficulty?: number; rolls: number[][]; ok: boolean; points: number }[];
}
interface Meta { scene_for?: string[]; next_for?: string[]; pass?: boolean; event?: string; asks?: unknown; check?: unknown; train?: Training; move?: Use }
const gift = (who: string, what: string, n: number) => `${who} riceve ${what}${n > 1 ? ` ×${n}` : ""}.`;
interface Fought { won?: boolean; /** Against whom, and the Pokémon they had. */ foe?: string; foes?: string[]; trainer: string; text: string; trainers?: string[]; contest?: boolean }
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
  /** Who never gives up a battle, or may after all: the admin's word, over the scenario's. */
  steadfast: Record<string, boolean>;
  /** The last turn a rare gift was made. */
  gifted: number;
  /** The areas known so far (map.ts). */
  map: WorldMap;
  trials: Trials;
  /** Will spent for the scene, by who spent it. */
  strain: Record<string, Strain>;
  /** The scene under way, and what the moves used in it have left (scenes.ts). */
  stretch: Stretch;
  active: Active[];
  /** The moves the Pokémon of the others have been seen using, by whose they are (others.ts). */
  shown: Record<string, string[]>;
  /** Why each secondary person or thing is in the scene (stakes.ts). */
  purposes: Purpose[];
  /** How each person stands now, and what they have said of themselves (match/stance.ts). */
  stances: Stance[];
  /** What has been on stage and is not any more (match/onstage.ts). */
  staged: Staged[];
  /** Something long somebody wants to do, waiting for a yes; who is at something long, and until when (match/busy.ts). */
  long: LongAsk | null;
  busy: Record<string, Busy<number>>;
  /** Who is not where `scene` is, and where (Riccardo, 29/12/2026): by trainer. Only those at something long: who can play has a side. */
  apart: Record<string, string>;
  /** The other groups of a divided party, each with its own scene and hour (sides.ts); and the word of the one under way. */
  sides: Side[];
  word: Word;
  /** What the players have missed of the story, and for how long it has not moved (match/hooks.ts). */
  drift: Drift;
  /** Which beats of the story have happened, and the small plots born in play (match/threads.ts). */
  woven: Woven;
  /** What has been agreed for an hour (match/dates.ts); null: nothing yet, and the preparation's are still to be taken in. */
  dates: Appointment[] | null;
  /** Who has a plan of their own, with its steps and hours (agendas.ts). */
  agendas: Agendas;
  /** Who walks outside the Ball, by trainer; one not here yet has the first of the team beside. */
  out: Record<string, string[]>;
  contest: (Contest & { age: number }) | null;
  // God mode (god.ts).
  /** The admin's word on every turn, and on where the story goes. `voice`: for the narrator too. */
  rules: { id: string; text: string; voice: boolean }[];
  course: { id: string; text: string }[];
  /** Corrections the Master has not yet taken up in its telling. */
  corrected: { instruction: string; done: string[]; rewound: boolean }[];
}
const EMPTY: State = {
  notes: "", memory: { people: {} }, fronts: {}, where: null,
  scene: { luogo: "", momento: "", meteo: "", presenti: [], ambiente: null, centro: false, negozio: false, hours: 0 }, checks: [], encounters: [], fought: [], direction: [], held: [],
  clock: null, trained: {}, summarized: 0, faces: {}, climb: {}, faced: {}, steadfast: {}, legends: [], gifted: 0, map: NO_MAP, strain: {}, stretch: NO_STRETCH, active: [], shown: {}, purposes: [], stances: [], staged: [], dates: null, agendas: {}, long: null, busy: {}, apart: {}, sides: [], word: { last: 0, row: 0 }, drift: NO_DRIFT, woven: {}, out: {}, contest: null, trials: {}, rules: [], course: [], corrected: [],
};

/** What a correction keeps with its turn: the admin's words, and the messages it took out of the chat. */
interface GodTurn { instruction: string; hidden?: number[] }

interface Party { id: string; key: string | null; trainer: Trainer; team: { id: string; pokemon: Pokemon }[]; bag: { id: string; qty: number; doses: number | null }[]; big: { id: string; qty: number }[]; gear?: Gear }
type Msg = { id: number; role: string; character_id: string | null; display_name: string | null; content: string; meta_json: string | null; turn_id: number | null };
const metaOf = (m: { meta_json: string | null }) => JSON.parse(m.meta_json ?? "{}") as Meta;

const datesWith = (old: Appointment[], said: DateSaid[], at: number, hidden = false) => afterDates(old, said, stamp(at), readDeadline, hidden);
const now = () => new Date().toISOString();
const bad = (text: string) => new Error(`bad_request: ${text}`);
/** Dice a meal adds to the next task of a training session. */
const mealDice = (i: ItemEntry) => Number(/(\d+) dad[oi][^.]*allenamento/i.exec(`${i.description} ${i.effect ?? ""}`)?.[1] ?? 0);
const won = (c: Pick<CheckAsk, "done">) => c.done?.outcome === "riuscito" || c.done?.outcome === "critico";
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
      notes: () => [this.get("notes"), ...this.get("course").map((c) => `Da chi conduce, a storia cominciata (vale più del resto): ${c.text}`)].filter(Boolean).join("\n"),
      trainers: async () => {
        const settings = await h.settings();
        const players = this.players();
        const dex = await this.dexOf(players);
        return { names: players.map((p) => p.trainer.name), region: settings.region, text: players.map((p) => {
          const s = h.startOf(p.id);
          return `${this.card(p, dex, settings, true, 1_500)}${s ? `\n  Punto di partenza deciso con il giocatore, da rispettare: ${startText(s, true)}` : ""}`;
        }).join("\n\n") };
      },
      people: () => (this.past(), this.get("memory").people), recent: () => this.recent(new Set()), place: () => this.sceneText(this.players()),
      fronts: (next) => (next && this.set("fronts", next), next ?? this.get("fronts")),
      drift: (next) => (next && this.set("drift", next), next ?? this.get("drift")),
      errands: () => errandsText(this.get("map")), woven: () => this.get("woven"), stage: () => this.get("purposes"), stances: () => stancesForPrep(this.get("stances"), stamp(this.clock()), sayStamp),
      dates: (said) => {
        const at = this.reached();
        if (at === null) return [];
        if (said) this.set("dates", datesWith(this.dates(at), said, at, true));
        return datesText(this.dates(at), stamp(at), sayStamp);
      },
      agendas: (next) => (next && this.set("agendas", next), next ?? this.get("agendas")), clock: () => this.reached(), called: (said) => this.known(shortName(said)),
      where: (next) => (next !== undefined && this.set("where", next), next === undefined ? this.get("where") : next),
      embedder: h.embedder,
    });
  }
  private get sql() {
    return this.h.sql;
  }

  // ---------- what the story remembers ----------

  private get<K extends keyof State>(key: K): State[K] {
    const r = this.sql.exec<{ value_json: string }>("SELECT value_json FROM pk_story WHERE key = ?", key).toArray()[0];
    return r ? (readStory(this.sql, key, r.value_json) as State[K]) : structuredClone(EMPTY[key]);
  }
  private set<K extends keyof State>(key: K, value: State[K]) {
    this.sql.exec("INSERT INTO pk_story (key, value_json) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value_json = excluded.value_json", key, JSON.stringify(keptStory(this.sql, key, value, this.lastTurn()?.id ?? null)));
  }
  /** Where what has happened is kept. A story of before it was shared, or gone back to a turn of then, brings in its own first. */
  private past(): SqlStorage {
    const r = this.sql.exec<{ value_json: string }>("SELECT value_json FROM pk_story WHERE key = 'memory' AND json_type(value_json, '$.facts') IS NOT NULL").toArray()[0];
    if (r) {
      const old = JSON.parse(r.value_json) as Memory;
      this.h.tx(() => {
        bringIn(this.sql, old);
        this.sql.exec("UPDATE pk_story SET value_json = ? WHERE key = 'memory'", JSON.stringify({ people: old.people ?? {} }));
      });
      this.learnFacts();
    }
    return this.sql;
  }
  /** In the background, the meaning of the new ones as numbers; the words alone find them meanwhile. */
  private learnFacts() {
    if (this.h.embedder) this.h.enqueue("embed_facts", {});
  }
  /** What a turn recalls: for the scene under way, with who is there. */
  private async recalled(players: Party[], action: string, turnId: number) {
    const sql = this.past();
    const { luogo, presenti } = this.get("scene");
    // Who is here, and who the players speak of.
    const spoken = Object.keys(this.get("memory").people).filter((n) => action.toLowerCase().includes(mainName(n).toLowerCase())).map(shortName);
    const here = [...new Set([...presenti.filter((x) => !this.isPlayer(players, x)).map(shortName), ...spoken])];
    const query = [action, luogo, ...here].filter(Boolean).join(" ").slice(0, 1_500);
    let vec: number[] | null = null;
    try {
      vec = (await this.h.embedder?.embed([query]))?.[0] ?? null;
    } catch {
      // Words alone will do.
    }
    const party = players.map((p) => p.trainer.name);
    const r = recall(sql, { query, vec, model: this.h.embedder?.model ?? null, turn: turnId, about: [...here, luogo.split(/[,(]/)[0]!.trim()].filter(Boolean), party, secrets: true }, { turning: LIMITS.turning, facts: LIMITS.facts, most: 40 }, { ids: true });
    return {
      ...r, episodes: chapters(sql, LIMITS.episodes, { query }),
      relations: fitLines(relationsAmong(sql, [...here, ...party]).map((x) => relationLine(x, "full")), LIMITS.relations).text,
    };
  }
  /** Who is here or spoken of, then the last met: the sheets have little room. */
  private sheets(near: string): string {
    const { presenti } = this.get("scene");
    const all = Object.entries(this.get("memory").people).reverse();
    const said = near.toLowerCase();
    const close = ([n]: [string, string]) => presenti.some((x) => this.isSame(shortName(x), shortName(n))) || said.includes(mainName(n).toLowerCase());
    return fitLines([...all.filter(close), ...all.filter((x) => !close(x))].map(([n, c]) => `- ${n}: ${c}`), LIMITS.people).text;
  }
  /** The name somebody goes by, whatever the plan calls them. */
  /** Those with an agenda who are being talked about. */
  private agendasNamed(text: string): string[] {
    const said = text.toLowerCase();
    return Object.values(this.get("agendas")).map((p) => p.nome).filter((n) => said.includes(mainName(n).toLowerCase()));
  }
  private known = (name: string) => storyName(this.sql, name);
  /** Whether two names, one of them perhaps out of a plan, are of the same person. */
  private isSame = (a: string, b: string) => {
    const [x, y] = [this.known(a), this.known(b)];
    return x === y || (!apart(x, y) && samePerson(x, y));
  };
  /** The names that this turn has told, before anything is written of who they are. */
  private reveal(turnId: number, plan: Plan, players: Party[], text: string) {
    for (const p of plan.persone) {
      if (!p.era || this.isPlayer(players, p.nome) || this.isPlayer(players, p.era)) continue;
      const was = p.nome;
      const now = revealName(this.sql, p.era, p.nome, text, turnId, {
        here: [...this.get("scene").presenti, ...(plan.scena?.presenti ?? [])],
        rename: (to) => {
          for (const key of WHERE as (keyof State)[]) this.set(key, storyToIds(key, this.get(key), { name: to, owner: () => undefined }) as State[typeof key]);
        },
      });
      // The plan may still call them both ways. If the name was not said, who is there goes on as they were.
      if (now === null) continue;
      p.nome = now;
      const other = now === was ? p.era : was;
      const one = (n: string) => (shortName(n).toLowerCase() === shortName(other).toLowerCase() ? p.nome + n.slice(shortName(n).length) : n);
      if (plan.scena) plan.scena.presenti = [...new Set(plan.scena.presenti.map(one))];
      for (const s of plan.scopi) s.nome = one(s.nome);
      for (const s of plan.atteggiamenti) s.chi = one(s.chi);
    }
    for (const s of plan.scopi) if (s.tipo === "persona") s.nome = this.known(s.nome);
  }
  /** For the checks of a plan: whoever has a new name in it is the one of before. */
  private scopiOf(p: Plan): Plan["scopi"] {
    return p.scopi.map((s) => ({ ...s, nome: p.persone.find((x) => x.era && x.nome === s.nome)?.era ?? (s.tipo === "persona" ? this.known(s.nome) : s.nome) }));
  }

  /** What time it is. A story of before the clock starts it from its own words. */
  private clock(): number {
    const s = this.get("scene");
    return this.get("clock") ?? startOf(s.momento, s.hours);
  }

  // ---------- a divided party (sides.ts) ----------

  private sideOf = (id: string | null) => this.get("sides").find((s) => id !== null && s.who.includes(id));
  /** The hour of a trainer's group, and its scene. */
  /** The hour everybody has reached: with the party divided, that of the group furthest behind. */
  private reached = (): number | null => (this.get("clock") === null ? null : Math.min(this.clock(), ...this.get("sides").map((s) => s.clock)));
  /** What has been agreed for an hour; what the scenario sets is there as soon as there is a clock. */
  private dates = (at: number): Appointment[] => this.get("dates") ?? datesWith([], this.director.prepNow()?.prep.appuntamenti ?? [], at, true);
  /** Those of the preparation whose name nobody has said yet where the players can read it. */
  private veil() {
    const people = (this.director.prepNow()?.prep.scene ?? []).flatMap((s) => s.png).filter((x) => x.noto_come);
    return veiled(people, (word) => this.sql.exec<{ c: string }>("SELECT content AS c FROM messages WHERE hidden = 0 AND role IN ('master', 'player') AND content LIKE ? LIMIT 40", `%${word}%`).toArray().map((r) => r.c));
  }
  /** Turns since the last dice of the story, in a roll or in a battle. */
  private dry = () => this.turnsSince(this.sql.exec<{ n: number }>("SELECT coalesce(max(id), 0) AS n FROM turns WHERE status = 'done' AND mode IN ('roll', 'battle')").one().n);
  private clockOf = (id: string | null) => this.sideOf(id)?.clock ?? this.clock();
  private sceneOf = (id: string | null) => this.sideOf(id)?.scene ?? this.get("scene");
  /** Those of the group whose scene is under way. */
  private activePlayers(): Party[] {
    const away = new Set(this.get("sides").flatMap((s) => s.who));
    return this.players().filter((p) => !away.has(p.id));
  }
  private stage(): Stage {
    return { scene: this.get("scene"), clock: this.clock(), stretch: this.get("stretch"), purposes: this.get("purposes"), active: this.get("active"), here: this.get("map").here };
  }
  private setStage(s: Stage) {
    this.set("scene", s.scene);
    this.set("clock", s.clock);
    this.set("stretch", s.stretch);
    this.set("purposes", s.purposes);
    this.set("active", s.active);
    this.set("map", { ...this.get("map"), here: s.here });
  }
  /** The scene goes to the group of this trainer; the one under way waits. */
  private focus(id: string) {
    const to = this.sideOf(id);
    if (!to) return;
    const who = this.activePlayers().map((p) => p.id);
    this.set("sides", [...this.get("sides").filter((s) => !s.who.includes(id)), ...(who.length ? [{ ...this.stage(), ...this.get("word"), who }] : [])]);
    this.setStage(to);
    this.set("word", { last: to.last, row: to.row });
  }
  /** The groups that can play, the one under way first; one, when they are together. */
  private parties(): (Word & { who: Party[]; time: number })[] {
    const all = this.players();
    return [
      { who: this.activePlayers(), time: this.clock(), ...this.get("word") },
      ...this.get("sides").map((s) => ({ who: all.filter((p) => s.who.includes(p.id)), time: s.clock, last: s.last, row: s.row })),
    ].filter((g) => g.who.length);
  }
  /** Something only the group under way can end: dice, a battle, a question of the Master's. */
  private pending = () => this.get("checks").length > 0 || this.get("fought").length > 0 || !!this.get("long") || this.get("held").length > 0 || !!this.get("contest") || this.get("encounters").some((e) => e.status === "lotta");
  /** Those whose word it is. */
  private withWord() {
    const all = this.parties();
    if (all.length < 2) return all;
    // The Master has said it: he stays with those he was speaking to, until he cuts to the others (Riccardo, 01/01/2027).
    const word = wordOf(this.masterWords()[0], all.map((g) => g.who.map((p) => p.trainer.name)));
    if (word !== undefined) return [all[word]!];
    const next = nextGroup(all.map((g, i) => ({ key: String(i), time: g.time, last: g.last, row: g.row })));
    return all.filter((_, i) => next === String(i));
  }

  /** What the Master wrote last, and who it was for; a round nobody played in may pass the word too. */
  private masterWords(most = 1): { content: string; scene_for?: string[]; next_for?: string[] }[] {
    return this.sql.exec<Msg>("SELECT id, role, character_id, display_name, content, meta_json, turn_id FROM messages WHERE ((role = 'master' AND closed = 0) OR (role = 'system' AND meta_json LIKE '%\"next_for\"%')) AND hidden = 0 ORDER BY id DESC LIMIT ?", most).toArray()
      .map((m) => ({ content: m.content, scene_for: metaOf(m).scene_for, next_for: metaOf(m).next_for }));
  }

  /** Where the others are, for the turn of the group under way; and how many turns in a row it has had, this one included. */
  private otherGroups(from: number): { others: Apart[]; row: number } {
    const sides = this.get("sides");
    if (!sides.length) return { others: [], row: 1 };
    const words = this.masterWords(40), last = Math.max(this.get("word").last, ...sides.map((s) => s.last));
    return {
      row: this.get("word").row + 1,
      others: sides.map((s) => {
        const who = this.players().filter((p) => s.who.includes(p.id)), names = who.map((p) => p.trainer.name);
        const at = words.find((m) => m.scene_for?.some((n) => names.includes(n)) || (!m.scene_for && !m.next_for));
        const busy = who.length && who.every((p) => this.taken(p.id)) ? [...new Set(who.map((p) => this.get("busy")[p.id]?.what ?? ""))].filter(Boolean).join(", ") || "altro" : "";
        return { names, place: s.scene.luogo, at: `le ${hourOf(s.clock)}`, ahead: s.clock - from, waits: last - s.last, left: leftAt(at, names), ...(busy ? { busy } : {}) };
      }),
    };
  }

  /** Whose scene it is now, when the party is divided; null = everyone's. */
  private onNow(): Party[] | null {
    if (!this.get("sides").length) return null;
    return this.pending() ? this.activePlayers() : this.withWord().flatMap((g) => g.who);
  }
  /** Who is not on stage plays when the scene comes back to them (Riccardo, 29/12/2026); out of game they may always write. */
  private onStage(trainerId: string) {
    const on = this.onNow();
    if (on?.length && !on.some((p) => p.id === trainerId)) throw bad(`adesso è in scena l'altro gruppo (${andList(on.map((p) => p.trainer.name))}). Puoi scrivere fuori gioco`);
  }

  /** After a turn: who has gone elsewhere gets a scene, who has met is together again. `elsewhere`: by trainer. */
  private regroup(elsewhere: Record<string, string>, players: Party[], turnId: number) {
    const was = this.get("sides");
    const now = Math.max(this.get("word").last, 0, ...was.map((s) => s.last)) + 1;
    let word: Word = { last: now, row: was.length ? this.get("word").row + 1 : 0 };
    let sides: Side[] = was.map((s) => ({ ...s, row: 0 }));
    let stage = this.stage();
    const apart = { ...elsewhere };
    const free = players.filter((p) => !this.taken(p.id));
    // Nobody who can play is left there: the scene goes with them, and stays behind for who is busy.
    if (free.length && free.every((p) => apart[p.id])) {
      const left = stage.scene.luogo;
      const place = apart[free[0]!.id]!;
      stage = { ...stage, scene: newScene(stage.scene, place) };
      for (const p of players) {
        if (apart[p.id] && sameSpot(apart[p.id]!, place)) delete apart[p.id];
        else if (!apart[p.id] && left) apart[p.id] = left;
      }
      delete apart[free[0]!.id];
    }
    for (const p of free) {
      const place = apart[p.id];
      if (!place) continue;
      delete apart[p.id];
      const with_ = sides.find((s) => s.clock === stage.clock && s.last === now && sameSpot(s.scene.luogo, place));
      if (with_) with_.who.push(p.id);
      else sides.push({ ...stage, scene: newScene(stage.scene, place), purposes: [], active: [], who: [p.id], last: now, row: 0 });
      word = { last: now, row: 0 };
    }
    const names = new Map(this.players().map((p) => [p.id, p.trainer.name]));
    const met = sides.filter((s) => sameSpot(s.scene.luogo, stage.scene.luogo));
    for (const s of met) {
      stage = join(stage, s);
      this.message("system", `${andList([...players.map((p) => p.id), ...s.who].flatMap((id) => names.get(id) ?? []))} sono di nuovo insieme: ${sayTime(stage.clock)}.`, { turn: turnId, meta: { event: "note" } });
    }
    sides = sides.filter((s) => !met.includes(s)).reduce<Side[]>((out, s) => {
      const i = out.findIndex((x) => sameSpot(x.scene.luogo, s.scene.luogo));
      if (i < 0) return [...out, s];
      out[i] = { ...join(out[i]!, s), who: [...out[i]!.who, ...s.who], last: Math.min(out[i]!.last, s.last) };
      return out;
    }, []);
    this.setStage(stage);
    this.set("sides", sides);
    this.set("word", sides.length ? word : { last: 0, row: 0 });
    this.set("apart", apart);
  }

  // ---------- who is at something long, who is elsewhere (match/busy.ts) ----------

  /** What a trainer has to finish first; null = free to play. */
  private taken(id: string): Busy<number> | null {
    const b = this.get("busy")[id];
    return b && this.told() && b.until > this.clockOf(id) ? b : null;
  }
  private notTaken(id: string) {
    const b = this.taken(id);
    if (b) throw bad(`hai ancora da fare${b.what ? ` (${b.what})` : ""} fino ${sayUntil(this.clockOf(id), b.until)}. Se vuoi, puoi smettere prima`);
  }

  /** The answer to "ci vogliono due ore: vuoi farlo davvero?". */
  answerLong(trainerId: string, yes: boolean) {
    this.mustTell();
    const long = this.get("long");
    const ask = long?.asks.find((a) => a.id === trainerId && !a.yes);
    if (!long || !ask) throw bad("il Master non ti ha chiesto niente");
    this.h.tx(() => {
      if (yes) this.set("long", { ...long, asks: long.asks.map((a) => (a === ask ? { ...a, yes: true } : a)) });
      else this.dropAsk(trainerId);
      this.message("system", yes ? `${ask.name} conferma: ${ask.what}, ${sayLong(ask.minutes)}.` : `${ask.name} ci ripensa e fa altro.`, { who: trainerId, meta: { event: "long" } });
      this.go();
    });
    this.h.remind();
  }
  /** They think better of it: that play is gone, and they are awaited for another one. */
  private dropAsk(trainerId: string) {
    const long = this.get("long");
    if (!long) return;
    this.set("long", { asks: long.asks.filter((a) => a.id !== trainerId), others: [...new Set([...long.others, trainerId])] });
    this.set("held", this.get("held").filter((id) => this.sql.exec<{ c: string | null }>("SELECT character_id AS c FROM messages WHERE id = ?", id).toArray()[0]?.c !== trainerId));
  }
  /** Before its time: what was being done is not finished. */
  stopLong(trainerId: string) {
    this.mustTell();
    const b = this.taken(trainerId);
    if (!b) throw bad("non hai niente da interrompere");
    const { [trainerId]: _gone, ...rest } = this.get("busy");
    this.h.tx(() => {
      this.set("busy", rest);
      const { trainer } = this.h.table.fighters(trainerId);
      this.message("system", `${trainer.name} smette prima del tempo${b.what ? `: ${b.what}` : ""}. Non è finito, e non ha ottenuto niente.${b.play && this.trainingIn(b.play) ? " Per oggi l'allenamento non dà punti." : ""}`, { who: trainerId, meta: { event: "long" } });
    });
    this.h.remind();
  }
  private trainingIn(message: number): Training | null {
    const m = this.sql.exec<Msg>("SELECT id, role, character_id, display_name, content, meta_json, turn_id FROM messages WHERE id = ?", message).toArray()[0];
    return (m && metaOf(m).train) ?? null;
  }
  /** Who can play now: not those who are at something long. */
  private freePlayers = () => this.activePlayers().filter((p) => !this.taken(p.id));

  /** For the page: the groups, when the trainers are not all at the same thing in the same place; null = they are. */
  private groups(trainerId: string | null, waiting: string[]) {
    const players = this.players();
    if (!this.told() || players.length < 2) return null;
    const apart = this.get("apart");
    const split = this.get("sides").length > 0;
    const on = this.onNow();
    const next = on?.length ? new Set(on.map((p) => p.id)) : null;
    const running = !!this.h.running();
    const out: { place: string; time?: string; who: { name: string; me: boolean }[]; busy: { what: string; until: string } | null; playing: boolean; next?: boolean }[] = [];
    for (const p of players) {
      const b = this.taken(p.id);
      const place = apart[p.id] ?? this.sceneOf(p.id).luogo;
      const busy = b && { what: b.what, until: sayUntil(this.clockOf(p.id), b.until) };
      const g = busy ? undefined : out.find((x) => !x.busy && (x.place === place || sameSpot(x.place, place)));
      const who = { name: p.trainer.name, me: p.id === trainerId };
      if (g) g.who.push(who);
      else out.push({ place, who: [who], busy, playing: false, ...(split ? { time: sayTime(this.clockOf(p.id)) } : {}), ...(next && !next.has(p.id) && !running ? { next: false } : {}) });
      if (running ? split && !this.sideOf(p.id) : waiting.includes(p.id)) (g ?? out.at(-1)!).playing = true;
    }
    return out.length > 1 ? out : null;
  }

  begun(): boolean {
    return this.sql.exec("SELECT 1 FROM turns WHERE mode = 'opening' AND status <> 'undone' LIMIT 1").toArray().length > 0;
  }
  private told(): boolean {
    return this.sql.exec("SELECT 1 FROM turns WHERE mode = 'opening' AND status = 'done' LIMIT 1").toArray().length > 0;
  }

  /** Whether this trainer's start can still be decided: before the story, or before coming into one already begun. */
  canEnter(trainerId: string): boolean {
    const opening = this.sql.exec<{ started_at: string }>("SELECT started_at FROM turns WHERE mode = 'opening' AND status <> 'undone' ORDER BY id DESC LIMIT 1").toArray()[0];
    if (!opening) return true;
    return this.h.untold(trainerId)
      && this.sql.exec("SELECT 1 FROM pk_trainers WHERE id = ? AND created_at > ?", trainerId, opening.started_at).toArray().length > 0
      && !this.sql.exec("SELECT 1 FROM messages WHERE role = 'player' AND hidden = 0 AND character_id = ? LIMIT 1", trainerId).toArray().length;
  }

  /** What the Master reads to decide a start with a player. `own`: the adventure, while the story has not begun. */
  async introSources(trainerId: string, own: { notes: string; script: string } | null, small: boolean) {
    const settings = await this.h.settings();
    const players = this.players();
    const dex = await this.dexOf(players);
    const me = players.find((p) => p.id === trainerId);
    if (!me) throw new Error("not_found: allenatore");
    const begun = this.begun();
    const script = own?.script ?? (begun ? this.director.script() : "");
    const scenario = begun ? this.director.scenario() : null;
    const card = this.card(me, dex, settings, true, 1_500);
    const others = players.map((p) => ({ id: p.id, text: `${p.trainer.name}: ${p.trainer.idea}` }));
    const { region } = settings;
    return {
      scenario: [
        block("scenario", script ? firstLines(script.split("\n"), small ? INTRO_SMALL : WIDE.whole) : scenario ? JSON.stringify(scenario) : "Non c'è ancora: il Master lo scriverà quando si comincia."),
        block("indicazioni", own?.notes ?? (begun ? this.get("notes") : "")), block("regione", region),
        block("storia_fin_qui", this.told() ? [synopsis(this.past()), `Adesso:\n${this.sceneText(players)}`, "Ultimi messaggi:", lastLines(this.recent(new Set()), 2_000)].filter(Boolean).join("\n") : ""),
      ],
      begun: this.told(), about: [block("personaggio", card)],
      others, known: `${card}\n${others.map((o) => o.text).join("\n")}\n${region}`,
    };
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
  private round(): { phase: "tiri" | "lotta" | "concorso" | "giocate" | "tempo"; waiting: string[]; declared: string[]; ready: boolean } {
    const players = this.freePlayers();
    const everyone = this.players().filter((p) => !this.taken(p.id));
    const said = this.saidSince();
    const declared = [...new Set(said.map((m) => m.character_id!))];
    const checks = this.get("checks");
    if (checks.length) {
      const waiting = [...new Set(checks.filter((c) => !c.done && players.some((p) => p.id === c.trainer)).map((c) => c.trainer))];
      return { phase: "tiri", waiting, declared, ready: !waiting.length };
    }
    const battles = this.get("encounters").filter((e) => e.status === "lotta");
    const fighting = battles.flatMap(partyOf).filter((id) => everyone.some((p) => p.id === id));
    // Of a battle fought together only who has to choose is awaited.
    const choosing = battles.flatMap((e) => this.h.fights.waiting(e.trainer)).filter((id) => fighting.includes(id));
    const fought = this.get("fought").length > 0;
    if (fighting.length) {
      const idle = fought ? [] : players.filter((p) => !fighting.includes(p.id) && !declared.includes(p.id)).map((p) => p.id);
      return { phase: "lotta", waiting: [...choosing, ...idle], declared, ready: false };
    }
    if (fought) return { phase: "lotta", waiting: [], declared, ready: true };
    const c = this.get("contest");
    if (c && Object.values(c.entries).some((e) => !e.out)) return { phase: "concorso", waiting: c.party.filter((id) => (!c.entries[id] || !finished(c.entries[id])) && everyone.some((p) => p.id === id)), declared, ready: false };
    // Something long was asked about: its yes or no, and what the others do in the meantime.
    const long = this.get("long");
    if (long) {
      const waiting = [...new Set([...long.asks.filter((a) => !a.yes).map((a) => a.id), ...long.others.filter((id) => !declared.includes(id))])].filter((id) => players.some((p) => p.id === id));
      return { phase: "tempo", waiting, declared, ready: !waiting.length };
    }
    // A divided party: only who has the word is awaited, and each group goes when its own have spoken.
    const groups = this.get("sides").length && !this.get("held").length ? this.withWord().map((g) => g.who.filter((p) => !this.taken(p.id))) : [players];
    const left = groups.map((g) => g.filter((p) => !declared.includes(p.id)).map((p) => p.id));
    return { phase: "giocate", waiting: left.flat(), declared, ready: groups.some((g, i) => !left[i]!.length && (!g.length || g.some((p) => declared.includes(p.id)))) };
  }

  /** Before a turn: the scene goes to the group it is about. */
  private giveWord() {
    if (!this.get("sides").length) return;
    const fought = this.get("fought")[0];
    if (this.pending()) return fought && !this.get("checks").length ? this.focus(fought.trainer) : undefined;
    const said = new Set(this.saidSince().map((m) => m.character_id));
    const word = this.withWord();
    const whole = (g: { who: Party[] }) => { const free = g.who.filter((p) => !this.taken(p.id)); return free.every((p) => said.has(p.id)); };
    // Sent on by the admin as it is: whoever has said something.
    const next = word.find(whole) ?? word.find((g) => g.who.some((p) => said.has(p.id))) ?? this.parties().find((g) => g.who.some((p) => said.has(p.id)));
    if (next) this.focus(next.who[0]!.id);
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
    this.giveWord();
    const own = this.activePlayers();
    const others = this.get("sides");
    // What the other groups have said waits for their turn.
    const said = this.saidSince().filter((m) => !others.some((s) => s.who.includes(m.character_id!)));
    const checks = this.get("checks");
    if (r.phase === "lotta" && !r.ready) throw bad("c'è una lotta in corso: la storia aspetta che finisca");
    if (r.phase === "concorso") {
      if (force) throw bad("c'è un concorso in corso: la storia aspetta che finisca");
      return false;
    }
    // Sent on by the admin, who has not answered has thought better of it.
    if (force) for (const a of this.get("long")?.asks ?? []) if (!a.yes) this.dropAsk(a.id);
    const held = this.get("held");
    // With somebody at something long, to wait is a play: the time passes until they have finished.
    const taken = own.filter((p) => this.taken(p.id));
    if (!said.length && !checks.length && !this.get("fought").length && !held.length && !(taken.length && r.ready)) {
      if (force) throw bad("nessuno ha ancora detto che cosa fa");
      return false;
    }
    if (!checks.length && !this.get("fought").length && !held.length && !taken.length && said.every((m) => metaOf(m).pass)) {
      this.set("long", null);
      for (const m of said) this.sql.exec("UPDATE messages SET closed = 1 WHERE id = ?", m.id);
      // To wait, with another group elsewhere: their hour comes, and the word is theirs.
      if (others.length) {
        const until = Math.max(this.clock(), Math.min(...others.map((s) => s.clock)));
        const word = Math.max(this.get("word").last, ...others.map((s) => s.last)) + 1;
        this.set("clock", until);
        this.set("scene", { ...this.get("scene"), momento: momentOf(until), hours: Math.floor(until / 60) });
        this.set("word", { last: word, row: 0 });
        // To those who have waited longest.
        const to = others.reduce((a, b) => (b.last < a.last ? b : a)).who.flatMap((id) => this.players().find((p) => p.id === id)?.trainer.name ?? []);
        this.message("system", `${andList(own.map((p) => p.trainer.name))}: nessuna azione. Il tempo passa fino ${sayUntil(until, until)}, e tocca all'altro gruppo.`, { meta: { event: "note", next_for: to } });
        this.go();
        return false;
      }
      this.message("system", "Nessuno fa niente: la storia resta ferma qui. Scrivete che cosa fanno i vostri allenatori.");
      return false;
    }
    this.begin(checks.length ? "roll" : this.get("fought").length ? "battle" : "narrative", said[0]?.character_id ?? checks[0]?.trainer ?? this.get("fought")[0]?.trainer ?? this.get("long")?.asks[0]?.id ?? taken[0]?.id ?? own[0]!.id, said.map((m) => m.id));
    return true;
  }

  private begin(mode: "opening" | "narrative" | "roll" | "battle" | "god" | "resume", actor: string, said: number[], constraints: GodTurn | null = null): number {
    if (this.h.running()) throw new Error("turn_in_progress: il Master sta già rispondendo");
    const id = this.sql.exec<{ id: number }>(
      "INSERT INTO turns (status, mode, actor_character_id, trigger_message_id, step, started_at, constraints_json) VALUES ('running', ?, ?, ?, 'queued', ?, ?) RETURNING id", mode, actor, said[0] ?? null, now(), constraints && JSON.stringify(constraints),
    ).one().id;
    this.photograph(id, mode === "god");
    this.sql.exec("DELETE FROM pk_snapshots WHERE turn_id <= ? AND turn_id NOT IN (SELECT id FROM turns WHERE mode = 'opening')", id - SNAPSHOTS);
    for (const m of said) this.sql.exec("UPDATE messages SET turn_id = ? WHERE id = ?", id, m);
    this.h.enqueue("pk_turn", { turn_id: id });
    return id;
  }
  /** How things are, to come back to. A correction may touch a battle, so it keeps those too. */
  private photograph(turnId: number, battles: boolean) {
    const fighting = this.get("encounters").filter((e) => e.status === "lotta").map((e) => e.trainer);
    this.sql.exec("INSERT OR REPLACE INTO pk_snapshots (turn_id, data_json, battles_json) VALUES (?, ?, ?)", turnId, this.h.table.snapshot(), battles && fighting.length ? this.h.fights.dump(fighting) : null);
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
    this.notTaken(trainerId);
    this.onStage(trainerId);
    const asked = this.get("long")?.asks.some((a) => a.id === trainerId && !a.yes);
    const answer = asked && !meta ? readAnswer(content) : null;
    if (answer !== null) return this.answerLong(trainerId, answer);
    const { trainer } = this.h.table.fighters(trainerId);
    this.h.tx(() => {
      if (this.get("checks").some((c) => c.trainer === trainerId && !c.done)) throw bad("prima fai il tiro che il Master ti ha chiesto");
      // Something else instead of the long thing.
      if (this.get("long")?.asks.some((a) => a.id === trainerId)) this.dropAsk(trainerId);
      this.message("player", content, { who: trainerId, name: trainer.name, ...(meta ? { meta } : {}) });
      if (meta?.move) this.comesOut(trainerId, [meta.move.pokemon]);
      // The others know how long it takes before they say what they do.
      const others = meta?.train ? (this.parties().find((g) => g.who.some((p) => p.id === trainerId))?.who ?? []).filter((p) => p.id !== trainerId && !this.taken(p.id)) : [];
      if (others.length) {
        const now = this.clockOf(trainerId);
        for (const m of this.saidSince()) if (metaOf(m).pass && others.some((p) => p.id === m.character_id)) this.sql.exec("UPDATE messages SET closed = 1 WHERE id = ?", m.id);
        this.message("system", `${trainer.name} allena la squadra: ci vogliono ${SESSION_HOURS} ore, fino ${sayUntil(now, now + SESSION_HOURS * 60)}. ${andList(others.map((p) => p.trainer.name))}: che cosa ${others.length > 1 ? "fate" : "fai"} nel frattempo? Chi non fa nulla aspetta che finisca.`, { who: trainerId, meta: { event: "long" } });
      }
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
    if (this.get("trained")[trainerId] === dayOf(this.clockOf(trainerId)) || waiting.some(mine)) return "per oggi la squadra si è già allenata: si può una volta al giorno";
    if (this.get("encounters").some((e) => partyOf(e).includes(trainerId))) return "non è il momento: hai qualcuno davanti";
    if (this.taken(trainerId)) return "hai ancora altro da finire";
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
    this.onStage(trainerId);
    const why = this.noTraining(trainerId);
    if (why) throw bad(why);
    const { trainer, team, bag, big } = this.h.table.fighters(trainerId);
    const meal = a.food ? items[a.food.item] : undefined;
    const extra = meal ? mealDice(meal) : 0;
    if (a.food && (!extra || ![...bag, ...big].some((b) => b.id === a.food!.item))) throw bad("questo cibo non è nella tua borsa");
    const mons = [...new Map(a.drills.map((d) => [d.pokemon, d])).values()].map(({ pokemon: id, attribute, skill, difficulty }) => {
      const x = team.find((y) => y.id === id);
      const s = x && species[x.pokemon.species];
      if (!x || !s) throw bad("si allena solo chi è in squadra");
      const name = x.pokemon.nickname || s.full_name;
      const gap = gapOf(trainer.rank, x.pokemon.rank);
      if (gap === 2) throw bad(`${name} è troppo più forte di te: si rifiuta di allenarsi`);
      const c = pokemonCheck(x.pokemon, s, attribute, skill, settings);
      if (!c) throw bad(x.pokemon.hp <= 0 ? `${name} è esausto: prima si riposa` : "questa prova non esiste per un Pokémon");
      return { id, name, label: c.label, drill: { id, dice: c.dice + (a.food?.pokemon === id ? extra : 0), minus: c.minus, gap, difficulty } };
    });
    if (!mons.length) throw bad("scegli almeno un Pokémon");
    if (a.food && !mons.some((m) => m.id === a.food!.pokemon)) throw bad("il cibo va a chi si allena");
    const coach = trainerCheck(trainer, a.coach.attribute, a.coach.skill, settings);
    if (!coach) throw bad("questa prova non esiste per un allenatore");
    const s = trainTogether(mons.map((m) => m.drill), coach.dice, this.h.rng);
    const train: Training = {
      trainer: trainerId, label: [...new Set(mons.map((m) => m.label))].join(", "), coach: coach.label, difficulty: Math.max(...s.tries.map((x) => x.difficulty)), net: s.coach?.net ?? null, rolled: s.coach?.rolled ?? [], food: a.food?.item ?? null, meal: meal?.name ?? null,
      results: s.tries.map((x, i) => ({ id: x.id, name: mons[i]!.name, label: mons[i]!.label, difficulty: x.difficulty, rolls: x.rolls, ok: x.ok, points: x.points })),
    };
    this.speak(trainerId, a.text || `Alleno la squadra. ${mons.map((m) => `${m.name}: ${m.label}`).join("; ")}.`, { train });
  }

  // ---------- moves out of a battle (docs/PIANO_POKEROLE.md, chapter 23) ----------

  /** What each of the team can do now, with its dice; and who a good one can be used on. */
  async moves(trainerId: string) {
    const settings = await this.h.settings();
    const players = this.players();
    const dex = await this.dexOf(players);
    const p = players.find((x) => x.id === trainerId)!;
    const name = (m: Party["team"][number]) => m.pokemon.nickname || (dex.species[m.pokemon.species]?.full_name ?? m.pokemon.species);
    const out = this.outOf(p);
    return {
      why: this.told() ? null : "la storia non è ancora cominciata", hours: SCENE_HOURS, minutes: SHORT,
      team: p.team.flatMap((x) => {
        const s = dex.species[x.pokemon.species];
        if (!s) return [];
        return [{
          id: x.id, name: name(x), types: s.types, portrait: s.portrait, out: out.includes(x.id), will: x.pokemon.will, why: x.pokemon.hp <= 0 ? "è esausto" : gapOf(p.trainer.rank, x.pokemon.rank) === 2 ? "è troppo più forte di te: fa di testa sua" : null,
          moves: x.pokemon.moves.flatMap((id) => {
            const m = dex.moves[id];
            if (!m) return [];
            const { effect, keywords, outside, type, category } = shown(m);
            const c = moveCheck(x.pokemon, s, m, moveFx(m).low, settings);
            return [{ id, name: m.name, type, category, effect, keywords, outside, dice: c && c.dice, minus: c?.minus ?? 0, label: m.accuracy.text, why: this.cannot(x, m) }];
          }),
        }];
      }),
      mates: players.flatMap((q) => q.team.map((x) => ({ id: x.id, name: name(x), trainer: q.trainer.name }))),
    };
  }
  /** Why a move cannot be used now; null = it can. */
  private cannot(x: Party["team"][number], m: MoveEntry): string | null {
    const u = outsideOf(m);
    if (u.will && x.pokemon.will < 1) return "non ha più punti Volontà";
    return this.usedUp(x.id, m.id, u) ? "l'ha già usata in questa scena" : null;
  }
  /** Healing that costs nothing: once for each scene. */
  private usedUp(pokemon: string, move: string, u: ReturnType<typeof outsideOf>) {
    return !u.will && (u.heal > 0 || u.regrow) && !!this.get("stretch").used?.includes(`${pokemon}/${move}`);
  }

  /** A move is one of the plays: the Master answers it with the others. */
  async useMove(trainerId: string, a: MoveAct): Promise<void> {
    const players = this.players();
    const dex = await this.dexOf(players);
    this.mustTell();
    this.free(trainerId);
    this.onStage(trainerId);
    const x = players.find((q) => q.id === trainerId)?.team.find((m) => m.id === a.pokemon);
    const m = x?.pokemon.moves.includes(a.move) ? dex.moves[a.move] : undefined;
    if (!x || !m) throw bad("questa mossa non la conosce");
    const name = (y: Party["team"][number]) => y.pokemon.nickname || (dex.species[y.pokemon.species]?.full_name ?? y.pokemon.species);
    if (x.pokemon.hp <= 0) throw bad(`${name(x)} è esausto: prima si riposa`);
    const why = this.cannot(x, m);
    if (why) throw bad(`${name(x)}: ${why}`);
    const mate = a.target && outsideOf(m).on === "mate" ? players.flatMap((q) => q.team).find((y) => y.id === a.target) : undefined;
    const use: Use = { trainer: trainerId, pokemon: x.id, who: name(x), move: m.id, name: m.name, target: mate?.id ?? null };
    const said = `${use.who} usa ${m.name}${mate && mate.id !== x.id ? ` su ${name(mate)}` : ""}.`;
    this.speak(trainerId, a.text ? `${said} ${a.text}` : said, { move: use });
  }

  /** The moves in what the players have done: chosen from the page (`sure`), or named in their own words. */
  private usesIn(plays: Msg[], players: Party[], dex: Dex): { use: Use; sure: boolean }[] {
    return plays.flatMap((msg): { use: Use; sure: boolean }[] => {
      const chosen = metaOf(msg).move;
      if (chosen) return [{ use: chosen, sure: true }];
      const p = players.find((x) => x.id === msg.character_id);
      if (!p || metaOf(msg).pass) return [];
      const out = this.outOf(p);
      const named = (m: Party["team"][number]) => m.pokemon.nickname || (dex.species[m.pokemon.species]?.full_name ?? "");
      return movesNamed(msg.content, [...new Set(p.team.flatMap((m) => m.pokemon.moves))].flatMap((id) => (dex.moves[id] ? [{ id, name: dex.moves[id].name }] : []))).slice(0, 3).flatMap((id) => {
        const able = p.team.filter((m) => m.pokemon.hp > 0 && m.pokemon.moves.includes(id));
        const by = able.find((m) => msg.content.toLowerCase().includes(named(m).toLowerCase())) ?? able.find((m) => out.includes(m.id)) ?? able[0];
        return by ? [{ use: { trainer: p.id, pokemon: by.id, who: named(by), move: id, name: dex.moves[id]!.name, target: null }, sure: false }] : [];
      });
    });
  }
  private useLine(u: Use, sure: boolean, players: Party[], dex: Dex, settings: PokeroleSettings): string {
    const p = players.find((x) => x.id === u.trainer);
    const x = p?.team.find((m) => m.id === u.pokemon);
    const m = dex.moves[u.move];
    const s = x && dex.species[x.pokemon.species];
    if (!p || !x || !m || !s) return "";
    const on = players.flatMap((q) => q.team).find((y) => y.id === u.target);
    const line = useText({ who: u.who, owner: p.trainer.name, on: on ? on.pokemon.nickname || (dex.species[on.pokemon.species]?.full_name ?? "") : "", sure, will: x.pokemon.will }, m, moveCheck(x.pokemon, s, m, moveFx(m).low, settings)?.dice ?? null);
    return this.usedUp(x.id, m.id, outsideOf(m)) ? `${line} L'ha già usata in questa scena: non ha effetto.` : line;
  }

  /** What becomes of the moves used: the plan says how they go, a failed roll and the rules come first. */
  private movesOf(plan: Plan, uses: { use: Use; sure: boolean }[], checks: CheckAsk[], players: Party[], dex: Dex, secret: (text: string) => boolean, others: Map<Plan["mosse"][number], Other>): Moved[] {
    const out: Moved[] = [];
    const taken = new Set<Plan["mosse"][number]>();
    const failed = (u: Use) => checks.some((c) => c.pokemon === u.pokemon && c.done && (c.done.outcome === "fallito" || c.done.outcome === "disastro"));
    const add = (use: Use, told: Plan["mosse"][number] | undefined) => {
      const m = dex.moves[use.move];
      const x = players.flatMap((p) => p.team).find((y) => y.id === use.pokemon);
      if (!m || !x || out.some((o) => o.use.pokemon === use.pokemon && o.use.move === use.move)) return;
      const says = told?.effetto && !secret(told.effetto) ? told.effetto.replace(/[.\s]+$/, "") : "";
      const ok = told?.esito !== "fallisce" && !failed(use) && x.pokemon.hp > 0 && !this.cannot(x, m);
      out.push({ use, ok, stop: false, text: says ? `${says}.` : outsideOf(m).aimed ? "" : outsideOf(m).text, stays: !!told?.resta });
    };
    for (const { use, sure } of uses) {
      const told = plan.mosse.find((x) => !taken.has(x) && !this.byOther(x, players, dex) && samePerson(x.mossa, use.name) && (samePerson(x.pokemon, use.who) || this.find(players, x.chi)?.id === use.trainer));
      if (told) taken.add(told);
      const p = players.find((x) => x.id === use.trainer);
      // Chosen from the page it is used, unless the Master says it is not possible. Only named, the plan must say so.
      if (told?.esito === "finisce" || (!told && (!sure || plan.rifiuti.some((r) => samePerson(r.chi, p?.trainer.name ?? ""))))) continue;
      const target = use.target ?? (told?.su ? players.flatMap((q) => q.team.map((y) => ({ y, q }))).find(({ y }) => samePerson(y.pokemon.nickname || (dex.species[y.pokemon.species]?.full_name ?? ""), told.su))?.y.id ?? null : null);
      add({ ...use, target }, told);
    }
    for (const x of plan.mosse) {
      if (taken.has(x) && x.esito !== "finisce") continue;
      const theirs = this.byOther(x, players, dex);
      const p = theirs ? undefined : this.find(players, x.chi);
      const mon = p && this.monOf(p, x.pokemon, dex);
      const target = () => players.flatMap((q) => q.team).find((y) => x.su && samePerson(y.pokemon.nickname || (dex.species[y.pokemon.species]?.full_name ?? ""), x.su))?.id ?? null;
      if (x.esito === "finisce") {
        for (const a of this.get("active").filter((y) => samePerson(y.move, x.mossa) && isOther(y.pokemon) === theirs && (!mon || y.pokemon === mon.id || samePerson(y.who, x.pokemon)))) out.push({ use: { trainer: a.trainer, pokemon: a.pokemon, who: a.who, move: a.id, name: a.move, target: null }, ok: true, stop: true, text: "", stays: false });
        continue;
      }
      if (theirs) {
        const o = others.get(x);
        const m = o && Object.values(dex.moves).find((y) => o.moves.includes(y.id) && samePerson(y.name, x.mossa) && y.name.toLowerCase() === x.mossa.toLowerCase());
        // What the players must not know is not told by the game either.
        if (!o || !m || secret(`${o.who} ${m.name} ${x.effetto}`) || out.some((y) => y.use.pokemon === o.id && y.use.move === m.id)) continue;
        const u = outsideOf(m);
        out.push({ use: { trainer: "", pokemon: o.id, who: o.who, move: m.id, name: m.name, target: u.on === "mate" || u.on === "all" ? target() : null }, ok: x.esito === "riesce" && !this.usedUp(o.id, m.id, { ...u, will: false }), stop: false, text: x.effetto ? `${x.effetto.replace(/[.\s]+$/, "")}.` : u.aimed ? "" : u.text, stays: x.resta });
        continue;
      }
      // The player described it without its name: only one the Pokémon really knows, and whose trainer has acted.
      const id = mon?.pokemon.moves.find((y) => dex.moves[y] && samePerson(dex.moves[y].name, x.mossa));
      if (p && mon && id && plan.giocate.some((g) => samePerson(g.chi, p.trainer.name))) {
        add({ trainer: p.id, pokemon: mon.id, who: mon.pokemon.nickname || (dex.species[mon.pokemon.species]?.full_name ?? ""), move: id, name: dex.moves[id]!.name, target: target() }, x);
      }
    }
    return out;
  }

  private turnsSince(turn: number): number {
    return this.sql.exec<{ n: number }>("SELECT count(*) AS n FROM turns WHERE status = 'done' AND id > ? AND plan_json IS NOT NULL AND json_array_length(plan_json, '$.fatti') > 0", turn).one().n;
  }
  /** Rolls made whose outcome the plan does not tell, and people put in the scene for no reason; null = none. */
  private unsettled(p: Plan, checks: CheckAsk[], players: Party[], dex: Dex): string | null {
    const c = checks.find((x) => x.done && !this.outcomeIn(p, x));
    if (c) return `in "esiti" manca che cosa comporta il tiro di ${c.who} (${OUTCOME[c.done!.outcome]})${won(c) ? "" : ": un prezzo vero, che si vede nei fatti e resta"}`;
    const mons = players.flatMap((q) => q.team.flatMap((m) => [m.pokemon.nickname, dex.species[m.pokemon.species]?.full_name ?? ""])).filter(Boolean);
    const lost = aimless((p.scena?.presenti ?? []).filter((n) => !this.isPlayer(players, n) && !mons.some((m) => sameOne(m, n)) && !(p.lotta && sameOne(p.lotta.avversario, n))), [...this.get("purposes"), ...p.scopi.map((s) => ({ name: s.nome })), ...p.persone.filter((x) => x.era && this.get("purposes").some((y) => sameOne(y.name, x.era))).map((x) => ({ name: x.nome }))]);
    return lost.length ? `in "scopi" manca perché ci sono ${lost.join(", ")} e a che cosa portano: scrivilo (o "ruolo" "sfondo", se sono solo atmosfera), o toglili da "presenti" e dai fatti` : null;
  }
  private outcomeIn(p: Plan, c: CheckAsk): string {
    return p.esiti.find((e) => samePerson(e.chi, c.who) || samePerson(e.chi, this.nameOf(this.players(), c.trainer)))?.conseguenza ?? (p.esiti.length === 1 && this.get("checks").length === 1 ? p.esiti[0]!.conseguenza : "");
  }

  /** Whether the plan speaks of a Pokémon that is not of the players: alone, a player's name is guessed too easily. */
  private byOther(x: Plan["mosse"][number], players: Party[], dex: Dex): boolean {
    const mine = (name: string) => players.some((p) => p.team.some((m) => [m.pokemon.nickname, dex.species[m.pokemon.species]?.full_name].some((n) => n && samePerson(n, name))));
    if (players.some((p) => samePerson(p.trainer.name, x.chi)) || (x.chi && mine(x.chi))) return false;
    return !mine(x.pokemon) || (!!x.chi && !/allenator|giocator/i.test(x.chi));
  }
  /** The Pokémon of the others who are here, and what they can do: from what is written of who is present. */
  private async othersHere(players: Party[], here: (Person & { mons: string[] })[], script: string, last: string): Promise<{ list: Other[]; dex: Dex }> {
    const { presenti } = this.get("scene");
    const people = [...Object.entries(this.get("memory").people), ...(this.director.scenario()?.persone ?? []).map((p) => [p.nome, `${p.ruolo} ${p.vuole}`] as const), ...this.get("map").areas.flatMap((a) => a.road?.people ?? []).map((p) => [p.name, `${p.about} ${p.team.join(", ")}`] as const)];
    const names = [...new Set(presenti.map(mainName))].filter((n) => n && !this.isPlayer(players, n));
    const lines = script.split("\n");
    const [scene, ...said] = await this.h.speciesIn([`${presenti.join("\n")}\n${last}`, ...names.map((n) => [
      presenti.find((p) => mainName(p) === n)!, ...people.filter(([k]) => sameOne(k, n)).map(([, t]) => t), ...lines.filter((l) => l.includes(n)),
    ].join("\n"))]);
    const alone = names.length ? await this.h.speciesIn(names) : [];
    const team = new Set(players.flatMap((p) => p.team.map((m) => m.pokemon.species)));
    const faced = this.get("faced");
    const all: Company[] = [
      ...this.get("encounters").map((e) => ({ owner: e.opponent, species: e.species })),
      ...here.map((p) => ({ owner: p.name, species: p.team })),
      // "Un Nebulone": one of those present may be a Pokémon.
      ...names.flatMap((n, i) => (alone[i]!.length ? [] : [{ owner: n, species: [...(faced[facedAs(faced, n) ?? ""]?.team ?? []), ...said[i]!].slice(0, 4) }])),
      { owner: null, species: scene!.filter((s) => !team.has(s)) },
    ];
    const found = company(all);
    const dex = await this.learnt(found.map((f) => f.species));
    const rank = groupRank(players.map((p) => p.team.map((x) => x.pokemon)), "normale");
    const seen = this.get("shown");
    return { dex, list: found.flatMap((f) => (dex.species[f.species] ? [otherOf(f.owner, dex.species[f.species]!, rank, dex.moves, seen[otherId(f.owner, f.species)])] : [])) };
  }
  /** Some species, with every move they could ever learn. */
  private async learnt(ids: string[]): Promise<Dex> {
    const { species } = await this.h.data({ species: [...new Set(ids)] });
    const { moves } = await this.h.data({ moves: [...new Set(Object.values(species).flatMap((s) => s.moves.map(([id]) => id)))] });
    return { species, moves, abilities: {}, items: {} };
  }
  /** Who of the others uses each move of the plan: only one that its species can learn, also for who has just come. */
  private async usersOf(plan: Plan, players: Party[], dex: Dex, here: { list: Other[]; dex: Dex }): Promise<Map<Plan["mosse"][number], Other>> {
    const out = new Map<Plan["mosse"][number], Other>();
    const asked = plan.mosse.filter((x) => x.esito !== "finisce" && this.byOther(x, players, dex));
    const unknown = asked.filter((x) => !this.otherIn(here.list, x));
    const ids = unknown.length ? await this.h.speciesIn(unknown.map((x) => x.pokemon)) : [];
    const more = ids.flat().length ? await this.learnt(ids.flat()) : null;
    for (const x of asked) {
      const o = this.otherIn(here.list, x);
      const book = o ? here.dex : more;
      const s = book?.species[o?.species ?? ids[unknown.indexOf(x)]?.[0] ?? ""];
      const m = s && Object.values(book!.moves).find((y) => y.name.toLowerCase() === x.mossa.toLowerCase() && s.moves.some(([id]) => id === y.id));
      if (!s || !m) continue;
      dex.moves[m.id] = m;
      const owner = o ? o.owner : /selvatic/i.test(x.chi) ? null : mainName(x.chi) || null;
      out.set(x, o ? { ...o, moves: [m.id, ...o.moves] } : { id: otherId(owner, s.id), owner, species: s.id, name: s.full_name, who: called(s.full_name, owner), moves: [m.id] });
    }
    return out;
  }
  private otherIn(list: Other[], x: Plan["mosse"][number]): Other | undefined {
    const same = list.filter((o) => samePerson(o.name, x.pokemon));
    return same.find((o) => (o.owner ? sameOne(o.owner, x.chi) : !x.chi || /selvatic/i.test(x.chi))) ?? (same.length === 1 && !x.chi ? same[0] : undefined);
  }

  private note(lines: string[], turn: number | null, kind = "move_end") {
    for (const text of lines) this.message("system", text, { meta: { event: kind }, turn });
  }
  /** Pokémon that go back in, or can no longer stand: what they had on them stops. */
  private gone(ids: string[], why: Why, turn: number | null) {
    let list = this.get("active");
    const ended: Ended[] = [];
    for (const id of ids) {
      const x = leaves(list, id, why);
      list = x.kept;
      ended.push(...x.ended);
    }
    if (!ended.length) return;
    this.set("active", list);
    this.note(endLines(ended), turn);
  }
  /** Will spent for the scene that is over: said, then forgotten. */
  private spentLines(over: (id: string) => boolean): string[] {
    const strain = this.get("strain");
    const n = this.get("stretch").n;
    const dead = Object.entries(strain).filter(([id, s]) => s.scene !== undefined && over(id) && (s.scene === n || s.scene < n));
    if (!dead.length) return [];
    this.set("strain", Object.fromEntries(Object.entries(strain).filter(([id]) => !dead.some(([x]) => x === id))));
    return dead.filter(([, s]) => s.scene === n).flatMap(([, s]) => [...(s.luck ? ["la sorte tentata con la Volontà"] : []), ...(s.pain ? ["il dolore ignorato con la Volontà"] : [])]).filter((x, i, xs) => xs.indexOf(x) === i);
  }

  /** The end of a turn: what is over stops and is said, then the moves of this turn begin to hold. */
  private turnScene(turnId: number, plan: Plan, fx: Effects, time: { from: number; to: number }, dex: Dex, settings: PokeroleSettings) {
    const was = this.get("stretch");
    const map = this.get("map");
    const area = map.areas.find((a) => a.id === map.here)?.name ?? was.area;
    const place = this.get("scene").luogo;
    // A story of before scenes were counted starts now.
    const why = was.n ? sceneOver(was, { area, place, at: time.to, cut: plan.nuova_scena }) : null;
    const next: Stretch = why || !was.n ? { n: was.n + 1, at: time.to, area, place } : { ...was, area, place };
    const ended: Ended[] = [];
    let list = this.get("active").flatMap((a) => {
      const over: Why | null = fx.moves.some((m) => m.stop && m.use.move === a.id) ? "deciso" : a.ends !== null && a.ends <= time.to ? "tempo" : why && a.scene ? why : null;
      if (over) ended.push({ why: over, what: a });
      return over ? [] : [a];
    });
    const spent = why ? this.spentLines(() => true) : [];
    this.note(endLines(ended, spent, why), turnId);
    this.set("stretch", next);
    const event = (text: string, who: string) => this.message("system", text, { who: who || null, meta: { event: "move" }, turn: turnId });
    // Hours have gone by since it was used: whatever it did is already over.
    const long = time.to - time.from >= SCENE_HOURS * 60;
    for (const { use, ok, stop, text, stays } of fx.moves) {
      if (stop) continue;
      const m = dex.moves[use.move];
      if (!m) continue;
      const other = isOther(use.pokemon);
      // Nobody counts the Will of the others: what heals costs them their one time in the scene.
      const u = other ? { ...outsideOf(m), will: false } : outsideOf(m);
      if (!ok) {
        event(`${use.who} usa ${use.name}, ma non ci riesce.`, use.trainer);
        continue;
      }
      if (other) this.set("shown", Object.fromEntries([...Object.entries(this.get("shown")).filter(([k]) => k !== use.pokemon), [use.pokemon, withSeen([use.move], this.get("shown")[use.pokemon] ?? []).slice(0, 4)] as const].slice(-40)));
      else if (!plan.fuori.some((f) => this.find(this.players(), f.chi)?.id === use.trainer)) this.comesOut(use.trainer, [use.pokemon]);
      if (u.will) this.h.table.spendWill(use.trainer, use.pokemon);
      else if (u.heal || u.regrow) this.set("stretch", { ...this.get("stretch"), used: [...(this.get("stretch").used ?? []), `${use.pokemon}/${use.move}`] });
      const walking = this.players().flatMap((p) => this.outOf(p));
      const on = other ? [use.target ?? use.pokemon] : u.on === "all" ? [...new Set([use.pokemon, ...walking])] : u.on === "mate" ? [use.target ?? use.pokemon] : [use.pokemon];
      const done = u.heal || u.cure ? on.filter((id) => !isOther(id)).map((id) => this.h.table.mend(id, { hp: u.heal, cure: u.cure }, dex, settings)).filter(Boolean) : [];
      if (u.faints && !other) this.h.table.faint(use.pokemon);
      const boosted = Object.keys(u.boosts).length > 0;
      const lasts = !long && (u.aimed && !stays ? null : (u.lasts ?? (stays ? "scena" : null)));
      if (lasts) {
        const a: Active = {
          id: newId(), trainer: use.trainer, pokemon: use.pokemon, who: use.who, move: use.name, text: u.lasts && !u.aimed ? u.text : text || u.text, scene: lasts === "ore" ? 0 : next.n,
          ends: lasts === "scena" ? null : time.to + (lasts === "ore" ? u.minutes : SHORT), stays: u.stays, ...(boosted ? { boosts: u.boosts } : {}), ...(boosted || u.regrow ? { on } : {}), ...(u.regrow ? { regrow: true } : {}),
        };
        list = [...list.filter((x) => !(x.pokemon === a.pokemon && x.move === a.move)), a];
      }
      const holds = lasts ? `Vale ${lasts === "ore" ? lastsText(u) : lasts === "breve" ? `per circa ${SHORT} minuti` : "fino a fine scena"}${u.stays || other ? "" : ", o finché non rientra nella Ball"}` : long && u.lasts && !u.aimed ? "Con le ore passate, l'effetto è già finito" : "";
      const what = done.length ? `${done.join("; ")}.` : boosted && text !== u.text ? (/\d/.test(text) ? u.text : `${text} ${u.text}`) : text;
      event([`${use.who} usa ${use.name}${what ? `: ${what}` : "."}`, holds && `${holds}.`, u.will ? "Costa 1 punto Volontà." : "", u.faints ? `${use.who} è esausto.` : ""].filter(Boolean).join(" "), use.trainer);
    }
    // A little strength back at every turn, from the one after.
    for (const a of list.filter((x) => x.regrow && !fx.moves.some((m) => m.use.pokemon === x.pokemon && m.use.name === x.move))) for (const id of a.on ?? []) {
      const text = this.h.table.has(id) ? this.h.table.mend(id, { hp: 1, cure: null }, dex, settings) : "";
      if (text) event(`${text} grazie a ${a.move}.`, a.trainer);
    }
    this.set("active", list);
    const teams = new Map(this.players().flatMap((p) => p.team.map((m) => [m.id, { up: m.pokemon.hp > 0, out: this.outOf(p).includes(m.id) }] as const)));
    const had = [...new Set(list.flatMap((a) => a.on ?? [a.pokemon]))].filter((id) => !isOther(id));
    this.gone(had.filter((id) => teams.get(id)?.up === false), "esausto", turnId);
    this.gone(had.filter((id) => !teams.get(id)?.out), "ball", turnId);
  }

  /** A battle is a scene of its own: what those who go in had left behind stops there. */
  private toBattle(ids: string[], foe: string | null) {
    const players = this.players();
    const theirs = new Set(players.filter((p) => ids.includes(p.id)).flatMap((p) => p.team.map((m) => m.id)));
    const ended: Ended[] = [];
    const whole = players.every((p) => ids.includes(p.id));
    this.set("active", this.get("active").flatMap((a) => {
      if (a.scene && (whole || ownedBy(a.pokemon, foe) || ids.includes(a.trainer) || a.on?.some((id) => theirs.has(id)))) {
        ended.push({ why: "lotta", what: a });
        return [];
      }
      return [a];
    }));
    const spent = this.spentLines((id) => ids.includes(id) || theirs.has(id));
    this.note(endLines(ended, spent, "lotta"), this.lastTurn()?.id ?? null);
    const s = this.get("stretch");
    if (s.n && whole) this.set("stretch", { n: s.n + 1, at: this.clock(), area: s.area });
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
      this.message("system", `${c.who}, ${c.label}: ${net} ${net === 1 ? "successo" : "successi"} su ${c.need}. Tiro ${OUTCOME[c.done.outcome]}.`, { who: trainerId, meta: { check: { ...c, stakes: undefined } }, turn: this.lastTurn()?.id ?? null });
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
    if (s?.scene !== undefined) return s.scene === this.get("stretch").n ? s : null;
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
      const s = this.strained(id) ?? { place: this.get("scene").luogo, at: this.clock(), scene: this.get("stretch").n };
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
    this.h.tx(() => {
      this.set("out", { ...this.get("out"), [trainerId]: [...this.outOf(p).filter((id) => id !== pokemon), ...(out ? [pokemon] : [])] });
      if (!out) this.gone([pokemon], "ball", this.lastTurn()?.id ?? null);
    });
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
  private takeBack(t: TurnRow, restore = true): { said: number[]; later: number[] } {
    const snap = this.sql.exec<{ data_json: string; battles_json: string | null }>("SELECT data_json, battles_json FROM pk_snapshots WHERE turn_id = ?", t.id).toArray()[0];
    if (!snap && restore) throw bad("non si può tornare più indietro di così");
    if (snap && restore) {
      const steadfast = this.get("steadfast");
      const drift = this.get("drift");
      for (const p of this.h.table.trainerIds()) this.h.fights.remove(p);
      this.h.table.restore(snap.data_json);
      if (snap.battles_json) this.h.fights.load(snap.battles_json);
      undoRelations(this.sql, t.id);
      undoTurnPeople(this.sql, t.id);
      // The admin's word on who never gives up is not part of a turn, unless it was that very correction.
      if (t.mode !== "god") {
        this.set("steadfast", steadfast);
        // So is what has been decided of what they had missed before it.
        const was = this.get("drift");
        this.set("drift", { ...drift, still: was.still, hooks: drift.hooks.filter((h) => h.turn < t.id).map((h) => (h.state === "recuperato" ? was.hooks.find((x) => x.id === h.id) ?? h : h)) });
        this.heedSteadfast();
      }
    }
    const said = this.sql.exec<{ id: number }>("SELECT id FROM messages WHERE turn_id = ? AND role = 'player' AND hidden = 0 ORDER BY id", t.id).toArray().map((r) => r.id);
    const later = this.saidSince().map((m) => m.id);
    // What came after it, too: battles, purchases, words not yet answered.
    this.sql.exec("UPDATE messages SET hidden = 1, turn_id = coalesce(turn_id, ?) WHERE hidden = 0 AND role NOT IN ('oog_question','oog_answer') AND (turn_id = ? OR (turn_id IS NULL AND created_at >= ?))", t.id, t.id, t.started_at);
    // What a correction had taken out of the chat comes back.
    if (t.mode === "god") for (const id of (JSON.parse(t.constraints_json ?? "{}") as Partial<GodTurn>).hidden ?? []) this.sql.exec("UPDATE messages SET hidden = 0 WHERE id = ?", id);
    this.sql.exec("UPDATE turns SET status = 'undone', finished_at = coalesce(finished_at, ?) WHERE id = ?", now(), t.id);
    this.sql.exec("DELETE FROM pk_snapshots WHERE turn_id >= ?", t.id);
    undoFacts(this.sql, t.id);
    undoSummaries(this.sql, t.id);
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
        // A yes that was taken back with what came of it is asked again.
        const long = this.get("long");
        if (long) this.set("long", { ...long, asks: long.asks.map((a) => ({ ...a, yes: false })) });
        if (t.mode === "narrative" || t.mode === "opening" || t.mode === "god") break;
        t = this.lastTurn();
      }
      this.message("system", first.mode === "god" || first.mode === "resume" ? "Correzione annullata: si riparte da prima." : "Ultima giocata annullata: si riparte da prima.");
    });
  }

  /** The same plays, told again. */
  again(trainerId: string | null) {
    const t = this.mayTouch(this.lastTurn(), trainerId);
    this.h.tx(() => {
      const { said, later } = this.takeBack(t);
      for (const id of [...said, ...later]) this.sql.exec("UPDATE messages SET hidden = 0, turn_id = NULL WHERE id = ?", id);
      const c = JSON.parse(t.constraints_json ?? "null") as GodTurn | null;
      this.begin(t.mode as "narrative", t.actor_character_id, said, c && { instruction: c.instruction });
    });
  }

  // ---------- God mode (god.ts) ----------

  /** Admin: what the Master got wrong, in their own words. It holds the table like a turn of the Master's. */
  god(text: string) {
    if (!this.told()) throw bad("la storia non è ancora cominciata");
    if (this.h.running()) throw new Error("turn_in_progress: il Master sta rispondendo, aspetta che finisca");
    const last = this.lastTurn();
    this.h.tx(() => {
      // A turn that failed wrote nothing: its plays wait for the next one.
      if (last?.status === "failed") {
        this.sql.exec("UPDATE messages SET turn_id = NULL WHERE turn_id = ? AND role = 'player'", last.id);
        this.sql.exec("UPDATE turns SET status = 'undone' WHERE id = ?", last.id);
      }
      this.begin("god", "", [], { instruction: text });
    });
  }

  private async runGod(turn: TurnRow) {
    const { instruction } = JSON.parse(turn.constraints_json ?? "{}") as GodTurn;
    this.step(turn.id, "god");
    const settings = await this.h.settings();
    const raw = await this.h.llm("pk_god", GOD.version, GOD.text, render(await this.godContext(instruction, settings)), { maxTokens: OUT.god, temperature: 0.1, json: true, turnId: turn.id });
    const { answer, ops, invalid } = parseGod(raw);
    if (!ops.length && !answer) throw new Error(`la God mode non ha capito: ${invalid.join("; ") || "risposta vuota"}`);
    this.stillOn(turn.id);
    const done: { text: string; open: boolean }[] = [];
    const failed = [...invalid];
    const hidden: number[] = [];
    let back: { said: number[] } | null = null;
    for (const op of ops) {
      try {
        if (op.tipo === "torna_a") {
          const r = this.h.tx(() => this.rewind(op.messaggio, turn.id));
          back = r;
          done.push({ text: r.text, open: true });
        } else done.push(await this.amend(op, instruction, settings, hidden));
      } catch (err) {
        // Gone already, with what came after the message one has gone back to.
        if (back && /^(togli_|nascondi_)/.test(op.tipo)) continue;
        failed.push(`${op.tipo}: ${(err instanceof Error ? err.message : String(err)).replace(/^\w+: /, "")}`);
      }
    }
    const result: GodResult = { answer, done: done.map((d) => d.text), failed };
    this.h.tx(() => {
      this.stillOn(turn.id);
      // The players read what has changed on the table; what was said to the Master stays with the admin.
      const open = done.filter((d) => d.open).map((d) => d.text);
      if (open.length) this.message("system", `Correzione dell'admin. ${open.join(". ")}.`, { turn: turn.id, meta: { event: "note" } });
      if (done.length) this.set("corrected", [...this.get("corrected"), { instruction, done: result.done, rewound: !!back }].slice(-4));
      this.sql.exec("UPDATE turns SET status = 'done', step = 'done', finished_at = ?, plan_json = ?, constraints_json = ? WHERE id = ?", now(), JSON.stringify(result), JSON.stringify({ instruction, hidden } satisfies GodTurn), turn.id);
      this.settled(turn.id);
      // Only the way to tell, or what comes later: nothing is different now, and a telling would say the same again.
      if (done.length && !ops.every((o) => /(regia|piano)$/.test(o.tipo))) this.resume(back?.said ?? []);
    });
    if (this.told() && ops.some((o) => o.tipo === "piano" || o.tipo === "togli_piano")) this.director.queuePlan("god");
  }

  /**
   * "Ogni volta che faccio una modifica il master deve prendere atto del nuovo contesto e riprendere la narrazione da
   * lì" (Riccardo, 20/12/2026). While dice, battles or a contest are on, the Master takes it up in the turn after them.
   */
  private resume(said: number[]) {
    if (!this.told()) return;
    if (said.length) {
      this.begin("narrative", this.sql.exec<{ character_id: string }>("SELECT character_id FROM messages WHERE id = ?", said[0]!).one().character_id, said);
      return;
    }
    const r = this.round();
    if (r.ready) {
      if (this.go()) return;
    } else if (r.phase !== "giocate") return;
    this.begin("resume", "", []);
  }

  /** How the table is now that this turn is over: its telling can be gone back to. */
  private settled(turnId: number) {
    // Who came in with this turn was there before anybody knew who they were.
    for (const key of ["scene", "sides", "map", "shown", "active"] as const) this.set(key, this.get(key));
    this.sql.exec("UPDATE pk_snapshots SET after_json = ? WHERE turn_id = ?", this.h.table.snapshot(), turnId);
  }

  /**
   * Back to a message, the last one left: what came after never happened. To a telling, or to what a player did: then
   * the Master answers it again. 0 = before the story. The admin's own word, `rules` and `course`, stays.
   */
  private rewind(to: number, godId: number): { said: number[]; text: string } {
    const steadfast = this.get("steadfast");
    const [rules, course, corrected] = [this.get("rules"), this.get("course"), this.get("corrected")];
    const telling = (t: TurnRow) => this.sql.exec<Msg>("SELECT id, role, character_id, display_name, content, meta_json, turn_id FROM messages WHERE turn_id = ? AND role = 'master' AND hidden = 0 ORDER BY id", t.id).toArray().find((m) => !metaOf(m).asks)?.id ?? null;
    const past = this.sql.exec<TurnRow>("SELECT * FROM turns WHERE status <> 'undone' AND id < ? ORDER BY id DESC", godId).toArray();
    const at = past.findIndex((t) => { const n = telling(t); return n !== null && n <= to; });
    const stays = past[at];
    const gone = at < 0 ? past : past.slice(0, at);
    const photo = (id: number | undefined) => (id === undefined ? undefined : this.sql.exec<{ data_json: string; after_json: string | null }>("SELECT data_json, after_json FROM pk_snapshots WHERE turn_id = ?", id).toArray()[0]);
    const first = gone.at(-1);
    // Turns of before there was an "after": the next one's "before" will do, if nothing was fought in between.
    const text = (stays && photo(stays.id)?.after_json) ?? (first && (!stays || first.mode === "narrative" || first.mode === "resume" || first.mode === "god") ? photo(first.id)?.data_json : undefined);
    if (!text) throw bad("fin lì non si può più tornare: è troppo indietro");
    const end = stays ? telling(stays)! : 0;
    // The words of the players up to there wait for an answer again.
    const kept = this.sql.exec<{ id: number }>("SELECT id FROM messages WHERE role = 'player' AND hidden = 0 AND closed = 0 AND id > ? AND id <= ? ORDER BY id", end, to).toArray().map((m) => m.id);
    for (const t of gone) this.takeBack(t, false);
    this.sql.exec(
      "UPDATE messages SET hidden = 1 WHERE hidden = 0 AND id > ? AND role NOT IN ('oog_question','oog_answer') AND (coalesce(turn_id, -1) <> ? OR created_at > ?)", end, stays?.id ?? -1, stays?.finished_at ?? "",
    );
    for (const p of this.h.table.trainerIds()) this.h.fights.remove(p);
    this.h.table.restore(text);
    for (const t of gone) {
      undoRelations(this.sql, t.id);
      undoTurnPeople(this.sql, t.id);
    }
    this.set("rules", rules);
    this.set("steadfast", steadfast);
    this.set("course", course);
    this.set("corrected", corrected);
    // Undoing the correction goes back to here: what was taken away does not return.
    this.photograph(godId, false);
    for (const id of kept) this.sql.exec("UPDATE messages SET hidden = 0, turn_id = NULL WHERE id = ?", id);
    return { said: kept, text: stays ? "La storia torna indietro: si riparte da qui, e ciò che è successo dopo non è mai successo" : "La storia torna all'inizio: l'admin può avviarla di nuovo" };
  }

  /** One change, checked and done. `open`: the players may read it. */
  private async amend(op: GodOp, instruction: string, settings: PokeroleSettings, hidden: number[]): Promise<{ text: string; open: boolean }> {
    const players = this.players();
    const table = this.h.table;
    const who = (name: string): Party => {
      const p = players.find((x) => x.trainer.name.toLowerCase() === name.toLowerCase()) ?? players.find((x) => samePerson(name, x.trainer.name));
      if (!p) throw bad(`${name} non è un allenatore del tavolo`);
      return p;
    };
    const mon = async (p: Party, name: string) => {
      const all = table.all(p.id);
      const { species } = await this.h.data({ species: all.map((x) => x.pokemon.species) });
      const called = (x: (typeof all)[number]) => x.pokemon.nickname || (species[x.pokemon.species]?.full_name ?? x.pokemon.species);
      const m = all.find((x) => called(x).toLowerCase() === name.toLowerCase()) ?? all.find((x) => [x.pokemon.nickname, species[x.pokemon.species]?.full_name].some((n) => n && samePerson(n, name)));
      if (!m) throw bad(`${p.trainer.name} non ha ${name}`);
      return { ...m, name: called(m), species: species[m.pokemon.species]! };
    };
    const known = async (kind: Kind, name: string) => {
      const [id] = await this.h.named(kind, [name]);
      if (!id) throw bad(`«${name}» non è nei dati di gioco`);
      return id;
    };
    const did = (text: string, open = false) => ({ text: text.replace(/\.$/, ""), open });
    const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
    const past = this.past();
    const turnId = this.lastTurn()?.id ?? 0;
    const memory = this.get("memory");
    const scene = this.get("scene");
    switch (op.tipo) {
      case "torna_a": throw bad("si torna indietro una volta sola");
      case "allenatore": {
        const p = who(op.chi);
        const t = p.trainer;
        const v = respend(t, trainerStats(t, settings), op.valori ?? {}, keyOf);
        const goals = op.traguardi ?? t.goals;
        const patch: Partial<Trainer> = {
          ...(op.nome ? { name: op.nome } : {}), ...(op.ps === undefined ? {} : { hp: op.ps }), ...(op.volonta === undefined ? {} : { will: op.volonta }), ...(op.soldi === undefined ? {} : { money: op.soldi }),
          ...(op.rango ? { rank: op.rango } : {}), ...(op.natura ? { nature: op.natura } : {}), ...(op.valori ? v.next : {}), ...(op.medaglie ? { badges: op.medaglie } : {}), ...(op.storia === undefined ? {} : { background: op.storia }),
          ...(op.traguardi || op.traguardi_raggiunti ? { goals, goals_done: (op.traguardi_raggiunti?.map((n) => n - 1) ?? t.goals_done.map((i) => goals.indexOf(t.goals[i]!))).filter((i) => i >= 0 && i < goals.length) } : {}),
        };
        table.amendTrainer(p.id, patch, settings);
        if (op.allenato_oggi !== undefined) {
          const { [p.id]: _day, ...others } = this.get("trained");
          this.set("trained", op.allenato_oggi ? { ...others, [p.id]: dayOf(this.clock()) } : others);
        }
        if (op.lega) this.set("climb", { ...this.get("climb"), [p.id]: { ...(this.get("climb")[p.id] ?? START), ...op.lega } });
        const n = table.fighters(p.id).trainer;
        const said = [
          op.nome && `ora si chiama ${n.name}`, op.ps !== undefined && `PS ${n.hp}`, op.volonta !== undefined && `Volontà ${n.will}`, op.soldi !== undefined && `${n.money} ₽`, op.rango && `rango ${n.rank}`, op.natura && `Natura ${n.nature}`, ...v.said,
          op.medaglie && `medaglie: ${n.badges.join(", ") || "nessuna"}`, (op.traguardi || op.traguardi_raggiunti) && "traguardi rivisti", op.storia !== undefined && "storia riscritta", op.allenato_oggi !== undefined && (op.allenato_oggi ? "oggi si è già allenato" : "oggi può allenarsi"), op.lega && "percorso nella Lega rivisto",
          v.unknown.length > 0 && `(sconosciuti: ${v.unknown.join(", ")})`,
        ].filter(Boolean);
        if (!said.length) throw bad(`per ${t.name} non c'è niente da cambiare`);
        return did(`${t.name}: ${said.join(", ")}`, true);
      }
      case "pokemon": {
        const p = who(op.chi);
        const m = await mon(p, op.pokemon);
        if (this.inBattle(p.id) && (op.ps !== undefined || op.volonta !== undefined || op.stato || op.tiene !== undefined || op.specie || op.posto)) throw bad(`${p.trainer.name} sta lottando: usa "in_lotta", o prima "ferma_lotta"`);
        const kind = op.specie ? await known("species", op.specie) : m.pokemon.species;
        const s = (await this.h.data({ species: [kind] })).species[kind]!;
        const v = respend(m.pokemon, pokemonStats({ ...m.pokemon, rank: op.rango ?? m.pokemon.rank }, s, settings), op.valori ?? {}, keyOf);
        const moves = op.mosse ? await Promise.all(op.mosse.map((x) => known("moves", x))) : null;
        const ability = op.abilita ? await known("abilities", op.abilita) : null;
        if (ability && !s.abilities.includes(ability)) throw bad(`${s.full_name} non può avere ${op.abilita}`);
        const held = op.tiene ? await known("items", op.tiene) : null;
        if (op.posto) table.place(m.id, null, op.posto === "box" ? "box" : "team", null);
        table.amendPokemon(m.id, {
          ...(op.soprannome === undefined ? {} : { nickname: op.soprannome }), ...(op.ps === undefined ? {} : { hp: op.ps }), ...(op.volonta === undefined ? {} : { will: op.volonta }), ...(op.stato ? { status: op.stato } : {}),
          ...(op.felicita === undefined ? {} : { happiness: op.felicita }), ...(op.lealta === undefined ? {} : { loyalty: op.lealta }), ...(op.allenamento === undefined ? {} : { training: op.allenamento }), ...(op.rango ? { rank: op.rango } : {}),
          ...(op.natura ? { nature: op.natura } : {}), ...(op.specie ? { species: kind, past: [...(m.pokemon.past ?? []), m.pokemon.species], ability: null } : {}), ...(ability ? { ability } : {}), ...(moves ? { moves: [...new Set(moves)] } : {}), ...(op.valori ? v.next : {}),
          ...(op.tiene === undefined ? {} : { held }),
        }, s, settings);
        const n = table.all(p.id).find((x) => x.id === m.id)!.pokemon;
        const said = [
          op.soprannome !== undefined && `ora si chiama ${n.nickname || s.full_name}`, op.specie && `è ${s.full_name}`, op.ps !== undefined && `PS ${n.hp}`, op.volonta !== undefined && `Volontà ${n.will}`, op.stato && (n.status.join(", ") || "nessun problema di stato"),
          op.felicita !== undefined && `Felicità ${n.happiness}`, op.lealta !== undefined && `Lealtà ${n.loyalty}`, op.allenamento !== undefined && `Punti Allenamento ${n.training}`, op.rango && `rango ${n.rank}`, op.natura && `Natura ${n.nature}`, ...v.said,
          op.abilita && `abilità ${op.abilita}`, op.mosse && `mosse: ${op.mosse.join(", ")}`, op.tiene !== undefined && (op.tiene ? `tiene ${op.tiene}` : "non tiene niente"), op.posto && (op.posto === "box" ? "va nel Box" : "è in squadra"),
          v.unknown.length > 0 && `(sconosciuti: ${v.unknown.join(", ")})`,
        ].filter(Boolean);
        if (!said.length) throw bad(`per ${m.name} non c'è niente da cambiare`);
        return did(`${m.name} di ${p.trainer.name}: ${said.join(", ")}`, true);
      }
      case "dai_pokemon": {
        const p = who(op.chi);
        const id = await known("species", op.specie);
        const { species } = await this.h.data({ species: [id] });
        const { moves } = await this.h.data({ moves: knownMoves(species[id]!, op.rango) });
        return did(table.givePokemon(p.id, id, op.rango, op.soprannome, { species, moves, abilities: {}, items: {} }, settings, this.h.rng), true);
      }
      case "togli_pokemon": case "passa_pokemon": {
        const p = who(op.tipo === "togli_pokemon" ? op.chi : op.da);
        const to = op.tipo === "passa_pokemon" ? who(op.a) : null;
        for (const x of [p, to]) if (x && this.inBattle(x.id)) throw bad(`${x.trainer.name} sta lottando: prima "ferma_lotta"`);
        const m = await mon(p, op.pokemon);
        if (!to) {
          this.h.tx(() => table.dropPokemon(m.id));
          return did(`${m.name} non è più con ${p.trainer.name}`, true);
        }
        const place = this.h.tx(() => table.handOver(m.id, to.id));
        return did(`${m.name} passa da ${p.trainer.name} a ${to.trainer.name}${place === "box" ? ", nel Box" : ""}`, true);
      }
      case "strumento": {
        const p = who(op.chi);
        if (this.inBattle(p.id)) throw bad(`${p.trainer.name} sta lottando: prima "ferma_lotta"`);
        const id = await known("items", op.nome);
        const dex = await this.h.data({ items: [id] });
        const more = op.quanti - [...p.bag, ...p.big].filter((i) => i.id === id).reduce((n, i) => n + i.qty, 0);
        if (!more) throw bad(`${p.trainer.name} ne ha già ${op.quanti}`);
        if (more > 0) table.giveItem(p.id, id, more, dex);
        else table.dropItem(p.id, id, -more, dex);
        return did(`${p.trainer.name}: ${dex.items[id]?.name ?? op.nome} ×${op.quanti}`, true);
      }
      case "oggetto": {
        const p = who(op.chi);
        if (op.togli) {
          const had = table.letGo(p.id, op.nome);
          if (!had) throw bad(`${p.trainer.name} non ha «${op.nome}»`);
          return did(`${p.trainer.name} non ha più ${had}`, true);
        }
        const had = (p.trainer.keepsakes ?? []).length;
        if (!table.keep(p.id, op.nome, op.che_cos_e) && !op.che_cos_e) throw bad(had ? `${p.trainer.name} ce l'ha già` : "non può portare altro");
        return did(`${p.trainer.name} ha con sé: ${op.nome}`, true);
      }
      case "fuori": {
        const p = who(op.chi);
        if (this.inBattle(p.id)) throw bad(`${p.trainer.name} sta lottando`);
        const out = await Promise.all(op.pokemon.map((n) => mon(p, n)));
        this.set("out", { ...this.get("out"), [p.id]: out.filter((m) => m.place === "team").map((m) => m.id) });
        return did(`Fuori dalla Ball, con ${p.trainer.name}: ${out.map((m) => m.name).join(", ") || "nessuno"}`);
      }
      case "in_lotta": {
        for (const e of this.get("encounters").filter((x) => x.status === "lotta")) {
          const text = this.h.fights.amend(e.trainer, op.chi, { ...(op.ps === undefined ? {} : { hp: op.ps }), ...(op.volonta === undefined ? {} : { will: op.volonta }), ...(op.stato ? { status: op.stato } : {}) });
          if (text) return did(text, true);
        }
        throw bad(`${op.chi} non sta lottando`);
      }
      case "ferma_lotta": {
        const p = who(op.chi);
        await this.stop(p.id);
        return did(`La lotta di ${p.trainer.name} finisce qui, senza vincitori`);
      }
      case "incontro": case "sfida": case "concorso": {
        const chi = this.several(players, op.chi);
        if (!chi.length) throw bad(`${op.chi} non è un allenatore del tavolo`);
        if (chi.some((p) => this.inBattle(p.id))) throw bad("c'è una lotta in corso: prima \"ferma_lotta\"");
        const { tipo, ...rest } = op;
        const plan = PlanSchema.parse(op.tipo === "sfida" ? { lotta: { ...rest, tipo: op.tipo_palestra } } : { [tipo]: rest });
        const mine = (e: Encounter) => partyOf(e).some((id) => chi.some((p) => p.id === id));
        const before = this.get("encounters");
        // The one it takes the place of must not hold it back.
        this.set("encounters", before.filter((e) => !mine(e)));
        try {
          const dex = await this.dexOf(players);
          const asking = this.asking(players, settings, 0);
          const cast = await this.casting(plan, players, dex, asking);
          const fx = await this.resolve(plan, players, dex, settings, this.clock(), `${instruction} ${op.tipo === "concorso" ? "" : op.specie.join(" ")}`, cast, [], "");
          if (fx.contest) {
            this.set("contest", { ...fx.contest, age: 0 });
            return did(`Si apre il concorso «${fx.contest.name}» per ${chi.map((p) => p.trainer.name).join(" e ")}`);
          }
          const e = fx.encounters[0];
          if (!e) throw bad(op.tipo === "concorso" ? "il concorso non si può aprire adesso" : "nessuno può lottare, o il Pokémon non esiste");
          this.set("encounters", [...this.get("encounters"), e]);
          if (e.kind === "wild") table.seen(e.species);
          else this.meetFaces(cast, e.opponent ?? "");
          return did(`Davanti a ${this.namesOf(players, e)}: ${e.opponent ? `${e.opponent}, che sfida con ${countNames(e.names)}` : `${countNames(e.names)}, selvatico`}`);
        } catch (err) {
          this.set("encounters", before);
          throw err;
        }
      }
      case "togli_incontro": {
        const chi = this.several(players, op.chi).map((p) => p.id);
        const all = this.get("encounters");
        const left = all.filter((e) => e.status !== "aperto" || !partyOf(e).some((id) => chi.includes(id)));
        if (left.length === all.length) throw bad(`${op.chi} non ha nessun incontro aperto`);
        this.set("encounters", left);
        return did("Incontro tolto");
      }
      case "togli_concorso":
        if (!this.get("contest")) throw bad("non c'è nessun concorso");
        this.set("contest", null);
        return did("Concorso tolto");
      case "togli_tiri": {
        const chi = op.chi ? this.several(players, op.chi).map((p) => p.id) : players.map((p) => p.id);
        const all = this.get("checks");
        const left = all.filter((c) => !chi.includes(c.trainer));
        if (left.length === all.length) throw bad("non c'è nessun tiro da togliere");
        this.set("checks", left);
        return did(`Non serve più il tiro di ${all.filter((c) => !left.includes(c)).map((c) => c.who).join(" e ")}`);
      }
      case "prova_palestra": {
        const gym = (this.director.scenario()?.palestre ?? []).find((g) => g.capo && samePerson(g.capo, op.capo));
        const key = gymKey(gym?.capo ?? op.capo);
        this.set("trials", { ...this.get("trials"), [key]: { tries: op.superata ? Math.max(1, this.get("trials")[key]?.tries ?? 0) : 0, ok: op.superata } });
        return did(`Prova della palestra di ${gym?.capo ?? op.capo}: ${op.superata ? "superata" : "da rifare"}`);
      }
      case "scena": {
        const { tipo: _tipo, ...patch } = op;
        if (!Object.keys(patch).length) throw bad("nella scena non c'è niente da cambiare");
        this.set("scene", { ...scene, ...patch, presenti: (op.presenti ?? scene.presenti).filter((x) => !this.isPlayer(players, x)) });
        return did(`Scena: ${[op.luogo && `luogo ${op.luogo}`, op.meteo !== undefined && `meteo ${op.meteo || "non detto"}`, op.presenti && `presenti ${op.presenti.join(", ") || "nessuno"}`, op.ambiente && `ambiente ${op.ambiente}`, op.centro !== undefined && `${op.centro ? "c'è" : "non c'è"} un Centro Pokémon`, op.negozio !== undefined && `${op.negozio ? "c'è" : "non c'è"} un negozio aperto`].filter(Boolean).join(", ")}`);
      }
      case "ora": {
        const at = this.clock();
        const hour = op.ora ? readHour(op.ora) : at % 1_440;
        if (hour === null || (op.giorno === undefined && !op.ora)) throw bad("l'ora non si capisce");
        const to = ((op.giorno ?? dayOf(at)) - 1) * 1_440 + hour;
        this.set("clock", to);
        this.set("scene", { ...scene, momento: momentOf(to), hours: Math.floor(to / 60) });
        return did(`Adesso è ${sayTime(to)}`);
      }
      case "adesso": return did(`Succede adesso: ${op.testo}`);
      case "fatto":
        remember(past, { text: op.testo, weight: op.importanza, about: Object.keys(memory.people).map(shortName).filter((n) => op.testo.includes(n)) }, turnId, "admin");
        this.learnFacts();
        return did(`Fatto nuovo: ${op.testo}`);
      case "togli_fatto": {
        const f = withdraw(past, op.numero, turnId);
        if (!f) throw bad(`il fatto ${op.numero} non c'è`);
        return did(`Non è più un fatto: ${f.text}`);
      }
      case "riassunto":
        addSummary(past, "synopsis", op.testo, 1, turnId);
        return did("Riassunto riscritto");
      case "persona": {
        if (this.isPlayer(players, op.nome)) throw bad(`${op.nome} è di un giocatore: usa "allenatore"`);
        const old = Object.keys(memory.people).find((n) => same(n, op.nome)) ?? Object.keys(memory.people).find((n) => this.isSame(n, op.nome)) ?? op.nome;
        this.set("memory", { ...memory, people: { ...memory.people, [old]: op.scheda } });
        this.set("stances", reopened(this.get("stances"), (n) => this.isSame(n, old)));
        return did(`${old}: ${op.scheda}`);
      }
      case "mai_resa": {
        if (this.isPlayer(players, op.nome)) throw bad(`${op.nome} è di un giocatore: decide da sé`);
        this.setSteadfast(op.nome, op.attivo);
        return did(`${op.nome} ${op.attivo ? "non si arrende mai" : "può arrendersi"}`);
      }
      case "togli_persona": {
        const name = Object.keys(memory.people).find((n) => same(n, op.nome)) ?? Object.keys(memory.people).find((n) => this.isSame(n, op.nome));
        const here = scene.presenti.filter((n) => this.isSame(shortName(n), op.nome));
        if (!name && !here.length) throw bad(`${op.nome} non c'è`);
        this.set("memory", { ...memory, people: Object.fromEntries(Object.entries(memory.people).filter(([n]) => n !== name)) });
        this.set("scene", { ...scene, presenti: scene.presenti.filter((n) => !here.includes(n)) });
        return did(`${op.nome} non c'è più`);
      }
      case "area": {
        const map = structuredClone(this.get("map"));
        const a = map.areas.find((x) => same(x.name, op.nome)) ?? findArea(map, op.nome);
        if (!a) throw bad(`«${op.nome}» non è sulla mappa`);
        const name = a.name;
        if (op.elimina) {
          if (map.here === a.id) throw bad(`il gruppo è in ${name}: prima spostalo`);
          map.areas = map.areas.filter((x) => x !== a);
          map.links = map.links.filter((l) => !l.includes(a.id));
        } else {
          if (op.nuovo_nome) a.name = op.nuovo_nome;
          if (op.qui) {
            map.here = a.id;
            a.seen = true;
          }
          if (!op.nuovo_nome && !op.qui) throw bad(`per ${name} non c'è niente da cambiare`);
        }
        this.set("map", map);
        return did(op.elimina ? `${name} non è più sulla mappa` : [op.nuovo_nome && `${name} ora si chiama ${a.name}`, op.qui && `il gruppo è in ${a.name}`].filter(Boolean).join(", "));
      }
      case "missione": {
        const map = structuredClone(this.get("map"));
        const all = map.areas.flatMap((a) => a.road?.mission ?? []);
        const m = all.find((x) => same(x.title, op.titolo)) ?? all.find((x) => x.title.toLowerCase().includes(op.titolo.toLowerCase()));
        if (!m) throw bad(`la missione «${op.titolo}» non c'è`);
        m.state = op.stato;
        this.set("map", map);
        return did(`Missione «${m.title}»: ${op.stato}`);
      }
      case "nascondi_messaggio": {
        const gone = this.sql.exec<{ id: number }>("UPDATE messages SET hidden = 1 WHERE id = ? AND hidden = 0 AND role IN ('master','system') RETURNING id", op.id).toArray();
        if (!gone.length) throw bad(`il messaggio ${op.id} non c'è, o è di un giocatore`);
        hidden.push(op.id);
        return did(`Messaggio ${op.id} tolto dalla storia`);
      }
      case "regia": case "piano": {
        const key = op.tipo === "regia" ? "rules" as const : "course" as const;
        const left = (this.get(key) as State["rules"]).filter((x) => !same(x.id, op.id));
        if (left.length >= 12) throw bad("ce ne sono già dodici: togline una");
        const next = [...left, { id: op.id, text: op.testo, voice: op.tipo === "regia" && op.voce }];
        this.set(key, next);
        return did(op.tipo === "regia" ? `A ogni turno: ${op.testo}` : `Per il piano della storia: ${op.testo}`);
      }
      case "togli_regia": case "togli_piano": {
        const key = op.tipo === "togli_regia" ? "rules" as const : "course" as const;
        const all = this.get(key) as State["rules"];
        const old = all.find((x) => same(x.id, op.id));
        if (!old) throw bad(`l'indicazione «${op.id}» non c'è`);
        this.set(key, all.filter((x) => x !== old));
        return did(`Non vale più: ${old.text}`);
      }
    }
  }
  private async godContext(instruction: string, settings: PokeroleSettings): Promise<Block[]> {
    const players = this.players();
    const all = players.map((p) => ({ p, mons: this.h.table.all(p.id) }));
    const mons = all.flatMap((x) => x.mons.map((m) => m.pokemon));
    const { species } = await this.h.data({ species: mons.map((m) => m.species) });
    const { moves, items } = await this.h.data({ moves: [...new Set(mons.flatMap((m) => m.moves))], items: [...new Set([...mons.flatMap((m) => m.held ?? []), ...players.flatMap((p) => [...p.bag, ...p.big].map((i) => i.id))])] });
    const { abilities } = await this.h.data({ abilities: Object.values(species).flatMap((s) => s.abilities) });
    const list = (p: Record<string, number>) => Object.entries(p).filter(([, n]) => n > 0).map(([k, n]) => `${label(k)} ${n}`).join(", ");
    const past = this.past();
    const facts = past.exec<FactRow>("SELECT * FROM facts WHERE retracted = 0 ORDER BY id").toArray();
    const memory = this.get("memory");
    const map = this.get("map");
    const encounters = this.get("encounters");
    const messages = this.sql.exec<Msg>("SELECT id, role, character_id, display_name, content, meta_json, turn_id FROM messages WHERE hidden = 0 AND closed = 0 AND role IN ('player','master','system') ORDER BY id DESC LIMIT 120").toArray().reverse();
    return [
      block("allenatori", firstLines(all.flatMap(({ p, mons: his }) => {
        const [t, s] = [p.trainer, trainerStats(p.trainer, settings)];
        return [
          `${t.name}: rango ${t.rank}, Natura ${t.nature}, PS ${t.hp}/${s.hp}, Volontà ${t.will}/${s.will}, ${t.money} ₽. ${list({ ...s.attributes, ...s.social, ...s.skills })}. Medaglie: ${t.badges.join(", ") || "nessuna"}. Traguardi: ${t.goals.map((g, i) => `${i + 1}) ${g}${t.goals_done.includes(i) ? " (raggiunto)" : ""}`).join("; ") || "nessuno"}.`,
          `  Borsa: ${[...p.bag, ...p.big].map((i) => `${items[i.id]?.name ?? i.id}${i.qty > 1 ? ` ×${i.qty}` : ""}`).join(", ") || "vuota"}.`,
          ...(t.keepsakes?.length ? [`  Oggetti di trama: ${t.keepsakes.map((k) => k.name).join(", ")}.`] : []),
          ...his.map(({ pokemon: m, place, id }) => {
            const kind = species[m.species];
            if (!kind) return `  - ${m.nickname || m.species}`;
            const v = pokemonStats(m, kind, settings);
            const ability = abilityOf(m, kind);
            return `  - ${m.nickname ? `${m.nickname}, un ${kind.full_name}` : kind.full_name} (${place === "box" ? "nel Box" : this.outOf(p).includes(id) ? "in squadra, fuori" : "in squadra, nella Ball"}): rango ${m.rank}, PS ${m.hp}/${v.hp}, Volontà ${m.will}/${v.will}, ${m.status.join(", ") || "nessuno stato"}, Natura ${m.nature}, Felicità ${m.happiness}, Lealtà ${m.loyalty}, Punti Allenamento ${m.training}. ${list({ ...v.attributes, ...v.social, ...v.skills })}. Abilità: ${(ability && abilities[ability]?.name) || "nessuna"}. Mosse: ${m.moves.map((x) => moves[x]?.name ?? x).join(", ")}.${m.held ? ` Tiene ${items[m.held]?.name ?? m.held}.` : ""}`;
          }),
        ];
      }), LIMITS.godTeams)),
      block("scena", [this.sceneText(players), `Ambiente: ${this.get("scene").ambiente ?? "non detto"}.`].join("\n")),
      block("lotte", encounters.filter((e) => e.status === "lotta").map((e) => {
        const f = this.h.fights.open(e.trainer);
        return `Lotta di ${this.namesOf(players, e)} contro ${e.opponent ?? `${countNames(e.names)} selvatici`}${f ? `, round ${f.engine.b.round}: ${Object.values(f.engine.b.mons).filter((m) => !m.human).map((m) => `${m.name} (${m.side === 0 ? "dei giocatori" : "avversario"}) PS ${m.hp}/${m.max}, Volontà ${m.will}/${m.will_max}${Object.keys(m.status).length ? `, ${Object.keys(m.status).join(", ")}` : ""}`).join("; ")}` : ""}.`;
      }).join("\n")),
      block("tiri_attesi", this.get("checks").filter((c) => !c.done).map((c) => `- ${c.who}: ${c.label}${c.purpose ? `, ${c.purpose}` : ""}`).join("\n")),
      block("riassunto", firstLines(synopsis(past).split("\n"), LIMITS.summary)),
      block("svolte", firstLines(facts.filter(turning).map((f) => `${f.id}. ${f.text}`), LIMITS.turning)),
      block("fatti", lastLines(facts.filter((f) => !turning(f)).map((f) => `${f.id}. ${f.text}`), LIMITS.facts)),
      block("persone", lastLines(Object.entries(memory.people).map(([n, c]) => `- ${n}: ${c}`), LIMITS.people)),
      block("mappa", firstLines([...mapText(map, []).filter((l) => l.startsWith("- ") || l.startsWith("Adesso")), ...map.areas.flatMap((a) => (a.road?.mission ? [`Missione «${a.road.mission.title}» (${a.name}): ${a.road.mission.state}`] : []))], 600)),
      block("palestre", (this.director.scenario()?.palestre ?? []).map((g) => `- ${g.capo || g.luogo}, ${g.luogo}: prova ${passed(this.get("trials"), gymKey(g.capo)) ? "superata" : "da fare"}`).join("\n")),
      block("regia", this.get("rules").map((r) => `- [${r.id}] ${r.text}`).join("\n")),
      block("indicazioni_piano", this.get("course").map((r) => `- [${r.id}] ${r.text}`).join("\n")),
      block("messaggi", lastLines(messages.map((m) => `${m.id} [${m.role === "master" ? (metaOf(m).asks ? "Master, chiede un tiro" : "Master") : m.role === "player" ? m.display_name : "Gioco"}] ${m.content.replace(/\s+/g, " ").slice(0, m.role === "master" ? 260 : 160)}`), LIMITS.godMessages)),
      block("istruzione", instruction),
    ];
  }

  /** For the admin: the last corrections, and what holds at every turn. */
  private gods() {
    const last = this.sql.exec<TurnRow>("SELECT * FROM turns WHERE mode = 'god' AND status = 'done' ORDER BY id DESC LIMIT 5").toArray();
    return {
      rules: this.get("rules"), course: this.get("course"),
      last: last.map((t) => ({ id: t.id, instruction: (JSON.parse(t.constraints_json ?? "{}") as Partial<GodTurn>).instruction ?? "", ...(JSON.parse(t.plan_json ?? "{}") as Partial<GodResult>) })),
    };
  }

  /** For the one who plans the turn after a correction. The narrator reads only what comes of it. */
  private correctionText(resuming: boolean): string {
    const all = this.get("corrected");
    if (!all.length) return "";
    return [
      "CHI CONDUCE IL TAVOLO HA APPENA CORRETTO LA STORIA, dietro le quinte:",
      ...all.map((c) => `- «${c.instruction}»${c.rewound ? "" : ` Cambiato: ${c.done.join("; ")}.`}`),
      ...(all.some((c) => c.rewound) ? ["La storia è tornata indietro: ciò che non è più in <recenti> non è mai successo, e il seguito va scritto in un altro modo, come chiede la correzione."] : []),
      "<allenatori>, <scena>, <fatti>, <persone>, <mappa> e <regia> sono già quelli giusti: sono la verità, anche dove <recenti> dice altro. Rispetta la correzione e non nominarla mai: è come se fosse sempre andata così.",
      ...(resuming ? ["Nessun allenatore ha ancora agito: \"giocate\" e \"tiri\" restano vuoti, non farli agire né parlare. In \"fatti\" 1-3 frasi: la situazione com'è adesso, o ciò che la correzione chiede di far succedere. \"minuti\": 1, se la correzione non dice altro. Solo ciò che è cambiato: chi c'è già non arriva di nuovo, e niente di ciò che è in <recenti> si ridice. Poi la parola torna a loro."] : []),
    ].join("\n");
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
      if (turn.mode === "god") return await this.runGod(turn);
      const settings = await this.h.settings();
      const players = this.activePlayers();
      const dex = await this.dexOf(players);
      if (turn.mode === "opening") await this.director.ready(turn.id, (name) => this.step(turn.id, name));
      await this.play(turn, players, dex, settings);
    } catch (err) {
      const text = err instanceof Error ? err.message : String(err);
      console.warn("pk_turn", turnId, text);
      this.h.fail(turnId, text);
    } finally {
      this.unreachable = new Set();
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
    return this.h.data({ species: players.flatMap((p) => p.team.map((x) => x.pokemon.species)), moves: [...new Set(players.flatMap((p) => p.team.flatMap((x) => x.pokemon.moves)))], items: [...new Set(players.flatMap((p) => [...p.bag, ...p.big].map((i) => i.id)))] });
  }

  private async play(turn: TurnRow, players: Party[], dex: Dex, settings: PokeroleSettings) {
    const checks = this.get("checks");
    const ours = (f: Fought) => (f.trainers ?? [f.trainer]).some((id) => players.some((p) => p.id === id));
    const fought = this.get("fought").filter(ours);
    /** With the party divided, whose scene this is. */
    const sceneFor = this.get("sides").length ? { scene_for: players.map((p) => p.trainer.name) } : {};
    const resuming = turn.mode === "resume";
    /** null: it is the opening, and the plan says when the story begins. */
    const from = turn.mode === "opening" ? null : this.clock();
    // While the Master takes up a correction, what was asked about its length still waits for its answer.
    const long = resuming ? null : this.get("long");
    const held = resuming && this.get("long") ? [] : this.get("held");
    const said = this.sql.exec<Msg>("SELECT id, role, character_id, display_name, content, meta_json, turn_id FROM messages WHERE role = 'player' AND hidden = 0 AND turn_id = ? ORDER BY id", turn.id).toArray();
    const before = held.flatMap((id) => this.sql.exec<Msg>("SELECT id, role, character_id, display_name, content, meta_json, turn_id FROM messages WHERE id = ? AND hidden = 0", id).toArray());
    const real = new Set([...before, ...said].filter((m) => !metaOf(m).pass).map((m) => m.character_id));
    // Who had something to do and then waits for the others still does it.
    const plays = [...before, ...said].filter((m) => !metaOf(m).pass || !real.has(m.character_id));
    // Who is at something long, or begins it now: until when, and whether anybody else plays meanwhile.
    const commits = from === null ? [] : this.commitments(players, plays, long, from);
    this.unreachable = new Set(commits.map((c) => c.id));
    const mine = (id: string | null) => commits.some((c) => c.id === id);
    const alone = commits.length > 0 && !plays.some((m) => !metaOf(m).pass && !mine(m.character_id)) && !checks.some((c) => !mine(c.trainer)) && !fought.some((f) => !(f.trainers ?? [f.trainer]).every(mine)) && !(resuming && !plays.length);
    const first = Math.min(...commits.map((c) => c.until));
    /** When a plan ends: never past the hour somebody has finished and plays again. */
    const endOf = (p: Plan) => (alone ? Math.max(from!, first) : Math.max(from!, Math.min(first, advance(from!, p))));
    const over = (to: number) => commits.filter((c) => c.until <= to);
    const arriving = this.h.arriving(players.map((p) => p.id), turn.id);
    const starts = arriving.length ? `${turn.mode === "opening" ? "Punti di partenza decisi con i giocatori: rispettali. Ognuno comincia dal suo, e la scena li avvicina." : "Entra adesso nella storia chi non c'era: fallo arrivare in scena così, come deciso con il giocatore."}\n${arriving.map((a) => `- ${this.nameOf(players, a.who)}: ${startText(a.start, false)}`).join("\n")}` : "";
    const action = [this.actionText(turn.mode, plays, checks, fought, alone || !commits.length), starts].filter(Boolean).join("\n\n") || (resuming ? "Nessun allenatore ha ancora agito." : "");
    const correction = this.correctionText(resuming && !plays.length);
    // While the Master takes up a correction, who has already spoken waits: they are answered with the others.
    const recent = this.recent(new Set([...plays, ...(resuming ? this.saidSince() : [])].map((m) => m.id)));
    // A gym is entered by its trial: what is rolled or fought there is one attempt.
    const gyms = this.director.scenario()?.palestre ?? [];
    const trialOf = gymOf(`${this.get("scene").luogo}\n${/palestr|sfid|medagli/i.test(action) ? `${this.get("scene").presenti.join(", ")}\n${action}` : ""}`, gyms);
    const attempts = [...checks.flatMap((c) => (c.done ? [c.done.outcome === "riuscito" || c.done.outcome === "critico"] : [])), ...fought.flatMap((f) => (f.won === undefined ? [] : [f.won]))];
    const trials = trialOf && attempts.length ? tried(this.get("trials"), trialOf, attempts.some(Boolean)) : this.get("trials");
    const stage = this.get("contest") ? [] : players.filter((p) => plays.some((m) => m.character_id === p.id && wantsContest(m.content))).map((p) => p.trainer.name);
    const past = told(recent.filter((l) => l.startsWith("[Master]")).slice(-12));
    const acting = [...new Set(plays.filter((m) => !metaOf(m).pass).map((m) => m.display_name ?? ""))].filter(Boolean);
    const uses = this.usesIn(plays, players, dex);
    const names = players.map((p) => p.trainer.name);
    const down = players.flatMap((p) => { const out = p.team.filter((m) => m.pokemon.hp <= 0).map((m) => m.pokemon.nickname || dex.species[m.pokemon.species]?.full_name || m.pokemon.species); return out.length ? [`SENZA FORZE, di ${p.trainer.name}: ${out.join(", ")}. Finché non si cura non cammina, non gioca e non lotta: sta nella Ball, o lo si porta in braccio.`] : []; });
    const scene = [this.sceneText(players), ...down].join("\n");
    const cards = players.map((p) => this.card(p, dex, settings, true)).join("\n\n");
    const telling = recent.filter((l) => l.startsWith("[Master]")).map((l) => l.slice(9));
    const worn = wornText(wornWords(telling.slice(-5), `${action} ${cards}`), wornPhrases(telling, `${names.join(" ")} ${players.flatMap((p) => p.team.map((m) => m.pokemon.nickname || dex.species[m.pokemon.species]?.full_name || "")).join(" ")}`));
    const memory = await this.recalled(players, plays.map((m) => m.content).join("\n") || action, turn.id);
    const direction = this.get("direction");
    this.step(turn.id, "plan");
    // The well-known people of this world: who is here or spoken of, and a few this place could bring.
    const asking = this.asking(players, settings, turn.id);
    const world = await this.h.around({ ...asking, text: `${action}\n${direction.join("\n")}\n${recent.slice(-3).join("\n")}`, most: turn.mode === "opening" || this.get("encounters").length ? 0 : NEAR });
    // The pages of the admin's script about what is happening: who, where, what the players are after.
    const { luogo, presenti } = this.get("scene");
    const area = this.get("map").areas.find((a) => a.id === this.get("map").here)?.name ?? "";
    const opening = turn.mode === "opening" ? this.director.openingText() : "";
    const lastTold = recent.filter((l) => l.startsWith("[Master]")).at(-1) ?? "";
    const archive = await this.director.cards({
      names: presenti.map(shortName), places: [...new Set([area, luogo.split(/[,(]/)[0]!, opening.split(". ")[0]!, ...arriving.map((a) => a.start.luogo)].filter(Boolean))],
      action: opening || plays.map((m) => m.content).join("\n") || action, around: `${luogo} ${area}\n${direction.join("\n")}\n${lastTold.slice(-900)}`,
    });
    const others = await this.othersHere(players, world.here, archive.text, lastTold);
    const present = this.get("scene").presenti.filter((x) => !this.isPlayer(players, x));
    // The thread of the story, and what of the background the players have just turned to.
    const threads = this.director.threads();
    // A beat about somebody who is elsewhere waits for them: this group is not pushed towards it.
    const absent = this.get("sides").flatMap((x) => x.who).map((id) => this.nameOf(this.players(), id)).filter((n) => !names.includes(n));
    const led = dutyOf(threads, this.get("woven"));
    const theirs = led && absent.find((n) => `${led.beat.cosa} ${led.beat.come}`.toLowerCase().includes(n.split(/\s+/)[0]!.toLowerCase()));
    const duty = theirs ? null : led;
    // Given by the scenario, or never called: a Pokémon of the team nobody has read about yet.
    const unseen = this.neverSeen(players, dex);
    const away = from === null ? { others: [], row: 1 } : this.otherGroups(from);
    const touched = turn.mode === "opening" ? [] : touchedIn(this.get("purposes"), plays.map((m) => m.content).join("\n"));
    const stepsOf = (p: Plan) => stepsIn(p.tappa.id ? p.tappa : (beatActed(actsOf(p.agende, [...present, ...(p.scena?.presenti ?? [])]), this.get("agendas"), { threads, w: this.get("woven") }, (n) => this.known(shortName(n))) ?? p.tappa), threads, this.get("woven"), [...p.fatti, ...p.esiti.map((e) => e.conseguenza), ...p.giocate.map((g) => g.cosa_cambia)].join("\n"), turn.id, rolled);
    const begun = from === null ? "" : stamp(from);
    const dates = from === null ? [] : this.dates(from);
    const masks = this.veil();
    const blocks: Block[] = [
      ...this.director.forTurn([...this.get("scene").presenti, ...names], this.agendasNamed(`${action}\n${lastTold}`)),
      block("archivio", archive.text),
      block("allenatori", firstLines(cards.split("\n"), LIMITS.trainers)),
      block("riassunto", firstLines(synopsis(this.sql).split("\n"), LIMITS.summary)),
      block("svolte", memory.turning),
      block("episodi", memory.episodes),
      block("fatti", memory.facts),
      block("persone", this.sheets(`${action}\n${lastTold}`)),
      block("relazioni", memory.relations),
      block("atteggiamenti", firstLines(stancesText(this.get("stances"), present, `${action}\n${lastTold}`, begun, sayStamp), LIMITS.stances)),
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
      block("scena", [scene, ...(unseen.length ? [`MAI VISTI FINORA NEL RACCONTO: ${unseen.map((x) => `${x.name} (di ${x.trainer})`).join(", ")}. Sono della squadra: falli entrare in scena, uno o due per turno, in "pokemon" o nei fatti.`] : [])].join("\n")),
      block("pokemon_degli_altri", firstLines(othersText(others.list, others.dex.moves), LIMITS.others)),
      block("copione", firstLines(scriptText({ threads, w: this.get("woven"), list: this.get("purposes"), present, age: (since) => this.turnsSince(since), told: recent.filter((l) => l.startsWith("[Master]")).slice(-6), touched, here: luogo, minds: mindsOf(this.past(), names), movers: this.director.movers(), names: names.filter((n) => !commits.some((c) => c.name === n)), dry: this.dry() }), LIMITS.script)),
      block("appuntamenti", from === null ? "" : datesText(dates, begun, sayStamp).join("\n")),
      block("nomi", veilText(masks).join("\n")),
      block("mosse_usate", firstLines(uses.map(({ use, sure }) => this.useLine(use, sure, players, dex, settings)), LIMITS.moves)),
      block("regia", [...firstLines(this.get("rules").map((r) => r.text), LIMITS.rules).split("\n").filter(Boolean), ...direction, ...(stage.length ? [`${stage.join(", ")}: vuole gareggiare. Se il concorso di bellezza è qui, si comincia adesso: compila "concorso" con chi partecipa.`] : [])].map((d) => `- ${d}`).join("\n")),
      block("altri_gruppi", [otherGroupsText(away.others, away.row), theirs ? `La prossima tappa parla di ${theirs}, che non è qui: non farla succedere in questa scena, si gioca quando la scena torna a ${theirs}.` : ""].filter(Boolean).join("\n")),
      block("azione", [action, correction].filter(Boolean).join("\n\n")),
      block("impegni", busyText(commits.map((c) => ({ ...c, outcome: alone && plays.some((m) => m.id === c.play) ? undefined : c.outcome })), alone, (t) => sayUntil(from ?? 0, t), (t) => Math.max(0, t - (from ?? 0))).join("\n")),
    ];
    const rolled = checks.length > 0;
    // Who has said something that may take long: not twice, nor while its dice are on the table.
    const able = rolled || resuming || turn.mode === "opening" ? [] : players.filter((p) => plays.some((m) => m.character_id === p.id && !metaOf(m).pass && !metaOf(m).train)).map((p) => ({ id: p.id, name: p.trainer.name }));
    const ago = (t: number) => this.turnsSince(t);
    const longIn = (p: Plan) => toAsk(p.attivita_lunga, able, (n) => this.find(players, n)?.id, long, players.filter((x) => !this.taken(x.id)).length);
    /** Why the plan was asked for again: kept with the turn, for who looks into it. */
    const again: string[] = [];
    const plan = await askJson(this.h.llm, turn.id, "pk_planner", PLANNER, render(blocks), PlanSchema, { maxTokens: OUT.planner + Math.min(600, Math.max(0, acting.length - 2) * 200), temperature: 0.5 }, (p) => {
      settleInner(p);
      const wants = longIn(p);
      if (wants.length) {
        const twice = redone(wants, this.get("woven").done, ago);
        if (twice) again.push(twice);
        return twice;
      }
      const leader = p.lotta?.gara === "palestra" ? p.lotta.avversario : "";
      const key = leader && gymKey(gyms.find((g) => g.capo && samePerson(g.capo, leader))?.capo);
      if (key && turn.mode !== "opening" && !passed(trials, key) && facedAs(this.get("faced"), this.known(shortName(leader))) === undefined) {
        return `${shortName(leader)} non accetta ancora la sfida: prima serve la prova della palestra. Chiedila adesso in "tiri", o fai sfidare un allievo (in "lotta", livello facile, senza "gara")`;
      }
      if (p.tiri.length && !rolled && turn.mode !== "opening") {
        const idle = idleRoll(p.tiri);
        if (idle) return idle;
        const named = p.tiri.map((t) => this.rollerOf(t, players, dex)?.trainer.name);
        const free = acting.filter((n) => !named.includes(n));
        const lost = named.filter((n) => !n).length;
        // What the dice have just refused is decided. The trial of a gym may be tried again.
        const twice = trialOf ? null : rolledAgain(p.tiri.map((t) => ({ chi: this.rollerOf(t, players, dex)?.trainer.name ?? t.chi, scopo: t.per })), this.get("woven"), (t) => this.turnsSince(t), duty);
        if (twice) { again.push(twice); return twice; }
        if (lost && free.length > lost) return `in "tiri" manca di chi è il tiro: "chi" è uno di questi nomi: ${free.join(", ")}`;
        if (this.checksOf(p, players, dex, settings, "", acting).length) return null;
      }
      for (const x of p.mosse) {
        const o = x.esito !== "finisce" && this.byOther(x, players, dex) ? this.otherIn(others.list, x) : undefined;
        if (o && !others.dex.species[o.species]!.moves.some(([id]) => others.dex.moves[id]?.name.toLowerCase() === x.mossa.toLowerCase())) return `${o.who} non può conoscere ${x.mossa}: conosce ${o.moves.map((id) => others.dex.moves[id]!.name).join(", ")}. Cambia anche i fatti`;
      }
      const done = from === null ? [] : over(endOf(p)).map((c) => c.name);
      // Everything wrong is said at once: there is only one more try.
      const scopi = this.scopiOf(p), open = turn.mode === "opening", place = p.scena?.luogo ?? "", ends = from === null ? null : endOf(p);
      const found = [wrong(p, [...new Set([...acting, ...done])], past, rolled), this.badFront(p, players), this.unsettled(p, checks, players, dex), open ? null : unprompted(scopi, this.get("purposes"), p.fatti), groundless(scopi, this.get("purposes")), unthreaded(scopi, threads, this.get("purposes"), this.director.movers()),
        open ? null : offStage(p.fatti, `${luogo} ${place}`),
        unhanded(p, names), open ? null : spokenFor(p.fatti), notHere(p, absent),
        open ? null : forgotten(p.atteggiamenti, this.get("stances"), [...p.fatti, ...p.giocate.map((g) => g.cosa_cambia), p.chiusura]), turnedRound([...p.fatti, ...p.giocate.map((g) => g.cosa_cambia), p.chiusura, p.invito], [...recent.filter((l) => l.startsWith("[Master]")).slice(-6), ...toldBy(this.get("stances"), p.atteggiamenti.map((x) => x.chi), begun)]),
        open || !unseen.length || this.turnsSince(0) < 3 || this.turnsSince(0) % 2 || unseen.some((x) => JSON.stringify([p.pokemon, p.fatti]).toLowerCase().includes(x.name.toLowerCase())) ? null : `${unseen[0]!.name}, il Pokémon di ${unseen[0]!.trainer}, non si è ancora mai visto: in "pokemon" dagli un gesto suo, che cambia qualcosa`,
        ends === null || p.tiri.length ? null : wrongLight([...p.fatti, p.chiusura, p.invito], begun, stamp(ends)),
        ends === null || resuming ? null : unkept(dates, begun, p.appuntamenti) ?? (alone ? null : overrun(dates, p.appuntamenti, begun, stamp(ends), sayStamp)),
        ends === null || players.length > 1 ? null : astray(over(ends), place || luogo, sameArea),
        open || resuming ? null : undiced(threads, stepsOf(p), rolled || fought.length > 0),
        open || resuming || p.lotta || p.concorso ? null : badLead(this.get("woven"), { invito: p.invito, before: lastTold, names: players.filter((x) => !this.taken(x.id)).map((x) => x.trainer.name), here: luogo, moves: p.nuova_scena || (!!place && !sameArea(place, luogo)), guide: p.guida, duty, how: '"scena" ha il "luogo" nuovo e "nuova_scena" è true' }),
        (open ? null : upstaged(scopi, this.get("purposes"), p.fatti, p.invito, [action, ...p.giocate.flatMap((g) => [g.fa, g.cosa_cambia])].join("\n"))),
        (open ? null : outOfNowhere(p.fatti, p.scopi, this.get("purposes"), [action, ...recent.slice(-6), ...p.giocate.map((g) => g.cosa_cambia), ...p.esiti.map((e) => e.conseguenza), ...names, ...present, p.lotta?.avversario ?? "", ...hooksForTurn(this.get("drift")), ...threads.flatMap((t) => t.tappe.flatMap((b) => [b.cosa, b.come]))])),
        (resuming || open ? null : undecided(touched, p.scopi) ?? beatMissing(duty, stepsOf(p), p.tappa, scopi, this.get("purposes")))].filter(Boolean);
      const problem = found.join("; ") || null;
      if (problem) again.push(problem);
      if (problem || p.lotta || !/\b(accett\p{L}* la (sua )?sfida|pront[oaie] a(lla)? lott\p{L}*)/iu.test(p.invito) || this.get("encounters").some((e) => e.kind === "trainer")) return problem;
      return "qualcuno sfida un allenatore ma \"lotta\" è vuota: compilala, con \"presentazione\" e \"battuta\"";
    });
    if (turn.mode !== "opening") {
      const said = [...recent.filter((l) => l.startsWith("[Master]")).slice(-6), ...toldBy(this.get("stances"), plan.atteggiamenti.map((x) => x.chi), begun)];
      plan.fatti = plan.fatti.map((f) => steadied(f, said));
      plan.invito = steadied(plan.invito, said);
    }
    if (plan.scena && from !== null) plan.scena.meteo = onlyWeather(plan.scena.meteo);
    if (plan.scena) plan.scena.luogo = onePlace(plan.scena.luogo, plan.dove_sono.flatMap((d) => (d.luogo && this.find(players, d.chi) ? [d.luogo] : [])));
    this.sql.exec("UPDATE turns SET plan_json = ?, context_json = ? WHERE id = ?", JSON.stringify(plan), JSON.stringify({ blocks: blocks.map((b) => ({ name: b.name, tokens: b.tokens })), archive: [...new Set(archive.cards.map((c) => c.path))], ...(again.length ? { retried: again } : {}) }), turn.id);

    // How long it would take, before it is done: told to who wants it, and to who would be left without anything to do.
    const slow = longIn(plan);
    if (slow.length) {
      const known = long?.asks.filter((a) => a.yes) ?? [];
      const others = players.filter((p) => !this.taken(p.id) && !real.has(p.id) && ![...known, ...slow].some((a) => a.id === p.id));
      const secrets = [...this.director.hidden(), ...roadSecrets(this.get("map"))];
      const asks = slow.map((a) => ({ ...a, what: leaks(`${a.what} ${a.where}`, secrets, `${recent.join("\n")}\n${action}`) ? "" : a.what }));
      const text = askText(asks, others.map((p) => p.trainer.name), (n) => sayUntil(from!, from! + n), (n) => lostBy(dates, begun, n).map((x) => unveil(x, masks)));
      this.h.tx(() => {
        this.stillOn(turn.id);
        this.set("long", { asks: [...known, ...asks], others: others.map((p) => p.id) });
        this.set("held", plays.filter((m) => !metaOf(m).pass).map((m) => m.id));
        this.message("master", text, { name: "Master", turn: turn.id, meta: { ...sceneFor, asks: [], long: true, clock: { text: sayTime(from!), passed: "" } } });
        this.sql.exec("UPDATE turns SET status = 'done', step = 'done', finished_at = ? WHERE id = ?", now(), turn.id);
      });
      this.h.notify("Il Master chiede se vuoi farlo davvero: ci vuole tempo.", [...slow.map((a) => a.id), ...others.map((p) => p.id)], []);
      return;
    }

    // The dice first: nothing is told until they are on the table.
    const asked = rolled || turn.mode === "opening" || (resuming && !plays.length) ? [] : this.checksOf(plan, players, dex, settings, `${recent.join("\n")}\n${action}`, acting);
    if (asked.length) {
      this.h.tx(() => {
        this.stillOn(turn.id);
        this.set("checks", asked);
        for (const c of asked) if (c.pokemon) this.comesOut(c.trainer, [c.pokemon]);
        this.set("held", plays.map((m) => m.id));
        this.message("master", asked.length === 1 ? `Serve un tiro a ${asked[0]!.who}${asked[0]!.purpose ? `, ${asked[0]!.purpose}` : ""}.` : `Servono dei tiri:\n${asked.map((c) => `- ${c.who}${c.purpose ? `, ${c.purpose}` : ""}`).join("\n")}`, { name: "Master", turn: turn.id, meta: { ...sceneFor, asks: asked.map((c) => c.id), clock: { text: sayTime(from!), passed: "" } } });
        this.sql.exec("UPDATE turns SET status = 'done', step = 'done', finished_at = ? WHERE id = ?", now(), turn.id);
      });
      this.h.notify("Prima del racconto servono i dadi.", asked.map((c) => c.trainer), []);
      return;
    }

    const begins = from ?? readHour(plan.fino_a) ?? startOf(`${plan.scena?.momento ?? ""} ${this.director.scenario()?.inizio.momento ?? ""}`);
    const promised = this.get("map").areas.flatMap((a) => a.road?.mission?.item?.id ?? []);
    if (plan.missioni.some((m) => m.stato === "compiuta") && promised.length) this.prizes = await this.h.data({ items: promised });
    if (resuming && plan.minuti === null && !plan.fino_a) plan.minuti = 1;
    const time = { from: begins, to: from === null ? begins : commits.length ? endOf(plan) : advance(begins, plan) };
    // Who has finished plays again, and is told with the others; the others go on with it.
    const finishedNow = over(time.to);
    const going = commits.filter((c) => !finishedNow.includes(c));
    const trained = finishedNow.flatMap((c) => (c.play && this.trainingIn(c.play)) || []);
    this.unreachable = new Set(going.map((c) => c.id));
    plan.ore = Math.floor((time.to - time.from) / 60);
    // Alone at the table, who has finished is where they went to do it, whatever the plan says.
    const gone = players.length === 1 ? finishedNow.find((c) => c.where)?.where : undefined;
    if (gone && !sameArea(gone, plan.scena?.luogo || luogo)) plan.scena = { ...(plan.scena ?? { momento: "", meteo: "", presenti: [], ambiente: null, centro: false, negozio: false, area: "" }), luogo: gone };
    const cast = await this.casting(plan, players, dex, { ...asking, shown: [...world.here, ...world.near].map((p) => p.id) });
    const secrets = [...this.director.hidden(), ...this.director.hiddenIn(archive.cards), ...(plan.segreto_trovato ? [] : roadSecrets(this.get("map"))), ...[...world.here, ...cast.flatMap((c) => c.person ?? [])].flatMap((p) => p.secret ?? [])];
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
    const effects = await this.resolve(plan, players, dex, settings, time.to, [...recent, action, scene].join("\n"), cast, secrets, archive.text);
    effects.moves = this.movesOf(plan, uses, checks, players, dex, (t) => leaks(t, secrets, [...recent, action, scene].join("\n")), await this.usersOf(plan, players, dex, others));
    effects.outcomes = checks.flatMap((c) => {
      const ok = won(c);
      const text = c.done ? settled(this.outcomeIn(plan, c), c.stakes, ok) : "";
      const hurt = c.done && !ok && c.stakes?.hurt ? Math.min(3, c.stakes.hurt + (c.done.outcome === "disastro" ? 1 : 0)) : 0;
      return text ? [{ id: c.id, trainer: c.trainer, pokemon: c.pokemon, who: c.who, ok, word: OUTCOME[c.done!.outcome], text: `${text.replace(/[.\s]+$/, "")}.`, hurt }] : [];
    });
    acting.push(...finishedNow.map((c) => c.name).filter((n) => !acting.includes(n)));
    plan.giocate = inOrder(plan.giocate.filter((g) => ownerOf(g.chi, acting)));
    const groups = this.apartAfter(plan, players, finishedNow, going, long);
    plan.atteggiamenti = holdStances(plan.atteggiamenti.filter((x) => !this.isPlayer(players, x.chi)), this.get("stances"));
    plan.atteggiamenti = plan.tiri.length ? beforeDice(plan.atteggiamenti) : owning(plan.atteggiamenti, this.get("stances"), [...plan.fatti, ...plan.giocate.map((g) => g.cosa_cambia), plan.chiusura]);
    plan.sentire = timelyInner(plan, this.get("woven").inside).filter((x) => this.isPlayer(players, x.chi));
    freshen(plan, past);
    const readable = [...recent, action, scene, ...plan.fatti, plan.chiusura, ...names].join("\n");
    plan.invito = unveil(effects.rename(safeInvite(plan.invito, secrets, readable, names)), masks);
    // With the party divided, whose scene comes next: the message and the word go together (Riccardo, 01/01/2027).
    const here = plan.scena?.luogo || luogo;
    const off = resuming ? undefined : cutTo(plan.stacco, away.others.filter((o) => !sameSpot(o.place, here)), {
      row: away.row, open: !!effects.encounters.length || !!plan.lotta || !!plan.concorso,
      idle: players.every((p) => going.some((c) => c.id === p.id)),
    });
    const parts = players.filter((p) => !going.some((c) => c.id === p.id)).reduce<{ place: string; names: string[] }[]>((out, p) => {
      const place = groups[p.id] ?? here, there = out.find((x) => x.place === place || sameSpot(x.place, place));
      if (there) there.names.push(p.trainer.name);
      else out.push({ place, names: [p.trainer.name] });
      return out;
    }, []);
    let on: { names: string[]; place?: string; busy?: string } | undefined = off;
    if (off) {
      plan.stacco = { a: off.names.join(", "), sospeso: effects.rename(plan.stacco?.sospeso ?? ""), ripresa: plan.stacco?.ripresa ? safeInvite(plan.stacco.ripresa, secrets, [readable, ...away.others.map((o) => o.left ?? "")].join("\n"), off.names) : "" };
      plan.invito = "";
    } else if (parts.length > 1) {
      // Just parted: it goes on with one of them, the one the invitation is for.
      const asked = askedGroup({ content: plan.invito }, parts.map((x) => x.names));
      on = parts[asked ?? Math.max(0, parts.findIndex((x) => sameSpot(x.place, here)))]!;
      if (asked === undefined) plan.invito = plainInvite(on.names);
    }
    this.step(turn.id, "narrate");
    const text = await this.narrate(turn.id, plan, effects, { action, scene, players, dex, settings, recent, worn, time, acting, busy: stillBusyText(going, (t) => sayUntil(time.to, t)), apart: players.flatMap((p) => (groups[p.id] && !going.some((c) => c.id === p.id) ? [`${p.trainer.name}: ${groups[p.id]}`] : [])), on: off ? [] : on?.names ?? [], off: off ? cutText(plan.stacco, off, names) : "", voices: cast.flatMap((c) => c.person ?? []).slice(0, 2) });
    // Not said again either: what the players wrote themselves. The last word goes back to them.
    const clean = cutRepeats(withoutAnimals(noEcho(unveil(text, masks))), [...past, ...told(plays.map((m) => m.content))], true).text;
    const whole = addForgotten(clean, acting, this.answers(plan).map((g) => ({ ...g, cosa_cambia: unveil(effects.rename(g.cosa_cambia), masks) })));
    const cut = on ? handOver(whole, on, off ? plan.stacco?.ripresa : plan.invito) : withInvite(whole, names, proposes(plan.guida) ? plan.invito : "");
    // Hours of silence before this turn: it is a new session.
    const lastAt = this.sql.exec<{ at: string | null }>("SELECT max(finished_at) AS at FROM turns WHERE status = 'done' AND id < ?", turn.id).one().at;
    const silence = lastAt ? Date.parse(turn.started_at) - Date.parse(lastAt) : 0;
    this.h.tx(() => {
      this.stillOn(turn.id);
      this.message("master", cut, { name: "Master", turn: turn.id, meta: { ...sceneFor, ...(on ? { next_for: on.names } : {}), clock: { text: sayTime(time.to), passed: sayPassed(time.from, time.to) }, place: plan.scena?.luogo || undefined, encounters: effects.encounters.map((e) => e.id) } });
      this.reveal(turn.id, plan, players, cut);
      this.apply(turn.id, plan, effects, players, dex, settings, time, trained);
      // Said plainly after the telling too: nobody has to ask what a roll was for.
      for (const o of effects.outcomes) {
        const lost = o.hurt ? this.h.table.harm(o.trainer, o.pokemon, o.hurt) : 0;
        const text = leaks(o.text, secrets, [...recent, action, scene, cut].join("\n")) ? "" : o.text;
        if (!text && !lost) continue;
        this.message("system", `${o.who}, tiro ${o.word}${text ? `: ${text}` : "."}${lost ? ` ${o.who} perde ${lost} PS.` : ""}`, { who: o.trainer, meta: { event: o.ok ? "outcome" : "outcome bad" }, turn: turn.id });
      }
      const spot = plan.scena?.luogo || luogo;
      const told = stepsOf(plan), sofar = this.get("woven");
      // A battle that was a beat, a place that was one: they have happened, whether or not the plan says so.
      const steps = resuming && !plays.length ? told : [...told, ...stepsByEvents(threads, { ...sofar, steps: [...(sofar.steps ?? []), ...told] }, { fought: fought.flatMap((f) => [f.foe, ...(f.foes ?? [])].flatMap((who) => (who ? [{ who, text: f.text.split(/(?<=\.)\s/)[0]! }] : []))), ...(turn.mode !== "opening" && !sameArea(spot, luogo) ? { place: spot } : {}) }, turn.id)];
      this.set("dates", datesWith(this.dates(time.from), plan.appuntamenti, time.from));
      // Who is on stage, each with the thread it serves.
      const bound = tied(plan.scopi, threads, this.get("woven"), this.get("purposes"), plays.map((m) => m.content).join("\n"), this.director.movers());
      this.set("staged", updateStaged(this.get("staged"), this.get("purposes"), bound, turn.id, spot));
      this.set("purposes", updatePurposes(this.get("purposes"), { scopi: bound }, turn.id, spot));
      this.set("stances", withStances(this.get("stances"), plan.atteggiamenti.map((x) => ({ ...x, chi: this.known(shortName(x.chi)) })), turn.id, stamp(time.to), (n) => this.isPlayer(players, n)));
      this.set("busy", Object.fromEntries(going.map((c) => [c.id, { what: c.what, where: c.where, until: c.until, ...(c.play ? { play: c.play } : {}) }])));
      for (const c of commits) if (c.fresh && c.play && this.trainingIn(c.play)) this.set("trained", { ...this.get("trained"), [c.id]: dayOf(time.from) });
      if (turn.mode !== "opening" && !(resuming && !plays.length)) this.set("drift", afterTurn(this.get("drift"), plan.trama, turn.id, livedNow(steps, threads)));
      if (!(resuming && this.get("long"))) this.set("long", null);
      this.meetFaces(cast, cut);
      this.chart(turn.id, plan, effects, players, [cut, ...recent].join("\n"), time.to);
      this.turnScene(turn.id, plan, effects, time, dex, settings);
      this.set("checks", []);
      if (!this.get("long")) this.set("held", []);
      this.set("fought", this.get("fought").filter((f) => !ours(f)));
      this.set("trials", trials);
      this.set("direction", []);
      this.set("corrected", []);
      this.regroup(groups, players, turn.id);
      const moved = this.director.apply(turn.mode === "opening" ? { ...plan, fronti: [] } : plan, turn.id, steps);
      // After the clocks, which look at the threads as they were.
      if (!(resuming && !plays.length)) this.set("woven", decided(woven(this.get("woven"), threads, steps, { idle: (!acting.length && !rolled) || plan.trama.passo === "fermo", guide: plan.guida, inner: plan.sentire[0]?.tipo ?? "", place: spot, lost: checks.filter((c) => c.done && !won(c)).map((c) => ({ who: this.nameOf(players, c.trainer), aim: c.purpose, turn: turn.id })), asked: askedIn(cut, names), done: finishedNow.filter((c) => !c.play || !this.trainingIn(c.play)).map((c) => ({ who: c.name, what: c.what, where: c.where, turn: turn.id })) }), bound, touched, turn.id));
      if (beatsToFacts(this.past(), { threads, w: this.get("woven") }, turn.id, [...players.map((p) => p.trainer.name), ...Object.keys(this.get("memory").people).map(shortName)])) this.learnFacts();
      this.set("agendas", afterPlay(this.get("agendas"), plan.agende, turn.id, {
        now: Math.min(time.to, ...this.get("sides").map((s) => s.clock)), present: [...present, ...this.get("scene").presenti, ...this.get("sides").flatMap((s) => s.scene.presenti)], called: (n) => this.known(shortName(n)),
        weave: { threads, w: this.get("woven") }, stage: bound.filter((e) => e.tipo === "persona" && e.thread).map((e) => ({ nome: e.nome, thread: e.thread! })),
      }));
      this.sql.exec("UPDATE turns SET status = 'done', step = 'done', finished_at = ? WHERE id = ?", now(), turn.id);
      if (turn.mode !== "opening") this.director.upkeep(moved, silence);
      else this.director.queueAgendas();
    });
    const nights = dayOf(time.to) - dayOf(time.from);
    const eights = eightsIn(time.from, time.to);
    if (eights > 0) {
      const all = await this.h.data({ species: this.h.table.wanted(null).species });
      this.h.table.rest(eights, nights, all, settings, players.map((p) => p.id));
    }
    this.settled(turn.id);
    this.h.notify(cut, [], effects.encounters.flatMap((e) => partyOf(e).map((id) => ({ e, id }))).map(({ e, id }) => ({ id, attacker: e.opponent ?? `${e.names[0]} selvatico` })));
    const done = this.sql.exec<{ n: number }>("SELECT count(*) AS n FROM turns WHERE status = 'done' AND id > ?", this.summarized()).one().n;
    if (done >= (nights > 0 ? SUMMARY_AT_NIGHT : SUMMARY_EVERY)) this.h.enqueue("pk_summary", {});
    if (this.players().some((p) => goalDue(p.trainer, turn.id))) this.h.enqueue("pk_goals", {});
    // The word has passed: who had already spoken is answered.
    if (this.get("sides").length && !this.pending()) this.h.tx(() => { this.go(); });
  }

  /** Those at something long: from before, agreed to just now, or a training session of this round. */
  private commitments(players: Party[], plays: Msg[], long: LongAsk | null, from: number): Commitment<number>[] {
    const busy = this.get("busy");
    return players.flatMap((p): Commitment<number>[] => {
      const base = { id: p.id, name: p.trainer.name };
      const outcome = (t: Training | null | undefined) => (t ? { outcome: this.sessionText(p.trainer.name, t) } : {});
      const was = busy[p.id];
      if (was) return [{ ...base, what: was.what, where: was.where, until: was.until, fresh: false, ...(was.play ? { play: was.play, ...outcome(this.trainingIn(was.play)) } : {}) }];
      const play = plays.find((m) => m.character_id === p.id && !metaOf(m).pass);
      const train = play && metaOf(play).train;
      if (train) return [{ ...base, what: "allenare la squadra", where: "", until: from + SESSION_HOURS * 60, fresh: true, play: play.id, ...outcome(train) }];
      const yes = long?.asks.find((a) => a.id === p.id && a.yes);
      return yes ? [{ ...base, what: yes.what, where: yes.where, until: from + yes.minutes, fresh: true, ...(play ? { play: play.id } : {}) }] : [];
    });
  }
  /** Who will be elsewhere when this turn is over, and where. */
  private apartAfter(plan: Plan, players: Party[], finished: Commitment<number>[], going: Commitment<number>[], long: LongAsk | null): Record<string, string> {
    if (players.length < 2) return {};
    const here = plan.scena?.luogo || this.get("scene").luogo;
    const out = { ...this.get("apart") };
    for (const c of [...finished, ...going]) if (c.where && long?.asks.some((a) => a.id === c.id)) out[c.id] = c.where;
    for (const a of plan.dove_sono) {
      const p = this.find(players, a.chi);
      if (!p) continue;
      if (a.luogo) out[p.id] = a.luogo;
      else delete out[p.id];
    }
    for (const [id, place] of Object.entries(out)) if (sameSpot(place, here) || !players.some((p) => p.id === id)) delete out[id];
    return out;
  }
  /** While a turn is being decided: who cannot be reached by what happens in it. */
  private unreachable = new Set<string>();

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
    const about = (n: string) => said.find((k) => this.isSame(k.name, n))?.about ?? "";
    const names: Known[] = [
      ...(rival ? [{ name: rival, about: `${plan.lotta!.avversario.slice(rival.length)} ${about(rival)} ${plan.lotta!.presentazione}` }] : []),
      ...present.filter((_, i) => !species[i]).map((x) => ({ name: x.name, about: `${x.about} ${about(x.name)}` })),
    ].slice(0, 8);
    if (!names.length) return [];
    const faces = this.get("faces");
    return (await this.h.cast(names, asking)).map((c, i) => ({
      ...c,
      // Somebody nobody has described yet has no face: it could be a crowd, or a Pokémon with a name.
      face: faces[c.name] ?? faces[this.known(c.name)] ?? (c.person || (rival && i === 0) || names[i]!.about.trim() ? c.face : null),
    }));
  }
  /** From when the telling names them, the page shows them. */
  private meetFaces(cast: Cast, text: string) {
    const faces = this.get("faces");
    const met = cast.filter((c) => c.face && !faces[c.name] && !faces[this.known(c.name)] && text.toLowerCase().includes(c.name.toLowerCase().split(" ").at(-1)!));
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
      block("storia", livedText(this.past(), 6).join("\n")),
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
        mission: { title: v.missione.titolo, who: v.missione.chi || v.persone[0]?.nome || "Qualcuno", ask: v.missione.richiesta, done: v.missione.compiuta_quando, item: item ? { id: item.id, name: item.name } : null, state: "nascosta", ...(this.director.threads().some((t) => t.id === v.missione.filone) ? { thread: v.missione.filone } : {}) },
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

  private async narrate(turnId: number, plan: Plan, fx: Effects, c: { action: string; scene: string; players: Party[]; dex: Dex; settings: PokeroleSettings; recent: string[]; worn: string; acting: string[]; time: { from: number; to: number }; busy: string[]; apart: string[]; /** Just parted: who it goes on with. */ on: string[]; /** The scene goes elsewhere. */ off: string; voices: Person[] }): Promise<string> {
    const quiet = backgroundOf(plan.scopi, this.get("purposes"));
    // The beginning is never short. A plan made before this has no length.
    const size = Math.max(plan.lunghezza ?? 5, this.told() ? 1 : 8);
    const facts = [
      ...fx.outcomes.map((o) => `- TIRO di ${o.who}, ${o.word}. Questa è la conseguenza, e deve capirsi senza dubbi: ${o.text}`),
      ...plan.fatti.map((f) => `- ${fx.rename(f)}`),
      ...plan.pokemon.map((p) => `- ${p.nome}: ${p.gesto}`),
      ...stanceLines(plan.atteggiamenti).map((x) => `- ${fx.rename(x)}`),
      ...innerLines(plan.sentire).map((x) => `- ${fx.rename(x)}`),
      ...fx.encounters.map((e) => (e.kind === "wild"
        ? `- INCONTRO: davanti a ${this.namesOf(c.players, e)} ${e.species.length > 1 ? `ci sono ${countNames(e.names)} selvatici` : `c'è un ${e.names[0]} selvatico`}${e.challenge ? `, in un posto difficile (${CHALLENGES[e.challenge].split(":")[0]!.toLowerCase()})` : ""}${fx.looks.get(e.id) ? ` (${fx.looks.get(e.id)})` : ""}. ${e.boss ? "È un esemplare eccezionale, grosso e temibile: si vede subito che ci vorranno tutti. " : ""}${e.forced ? "Attacca" : "Non è ancora una lotta"}: fermati quando sono di fronte.`
        : `- SFIDA: ${e.opponent} sfida ${this.namesOf(c.players, e)}${e.challenge ? `, in un posto difficile (${CHALLENGES[e.challenge].split(":")[0]!.toLowerCase()})` : ""}${e.forced ? " e non lascia scelta" : ""}. ${e.intro ? `Presentalo così, senza ridire ciò che è già in <recenti>, e fagli dire la sua frase: ${e.intro} ` : ""}Accanto ha ${e.names[0]}. Non dire se ha altri Pokémon.${rulesText(e) ? ` Regole concordate, da dire: ${rulesText(e)}.` : ""} Fermati prima che la lotta cominci.`)),
      ...(fx.contest ? [`- CONCORSO: sta per cominciare «${fx.contest.name}», di ${label(fx.contest.category)}. In gara anche ${fx.contest.rivals.map((r) => `${r.name} con ${r.mon}`).join(", ")}. Fai vedere il palco e chi è in gara, e fermati prima della prima esibizione.`] : []),
      ...fx.joins.map((j) => `- ${j.species.full_name} sceglie di viaggiare con ${this.nameOf(c.players, j.trainer)}: da adesso è della squadra.`),
      ...fx.awards.map((a) => `- ${a.text}`),
      ...fx.moves.filter((m) => !m.stop).map((m) => `- MOSSA: ${m.use.who} usa ${m.use.name}: ${m.ok ? `ci riesce. ${m.text}`.trim() : "non ci riesce"}`),
      ...plan.rifiuti.map((r) => `- ${r.chi} non può farlo: ${r.motivo}. Dillo con garbo, senza farlo accadere.`),
    ];
    const ladder = fx.rename(ladderText(plan.giocate));
    const blocks = [
      block("squadre", c.players.map((p) => this.card(p, c.dex, c.settings, false, 0, this.outAfter(p, plan, c.players, c.dex))).join("\n")),
      block("scena", c.scene),
      block("nomi", veilText(this.veil()).join("\n")),
      block("voci", [...c.voices.map(voiceOf), renderCharacters(this.get("agendas"), plan.scena?.presenti ?? this.get("scene").presenti)].filter(Boolean).join("\n")),
      block("recenti", lastLines(c.recent, LIMITS.recentNarrator)),
      block("gia_usati", c.worn),
      block("azione", c.action),
      block("piano", [
        saySpan(c.time.from, c.time.to), `Alla fine ${lightAt(stamp(c.time.to))}.`,
        plan.scena?.luogo ? `Luogo: ${plan.scena.luogo}.${plan.scena.meteo ? ` ${plan.scena.meteo}` : ""}` : "",
        ...(ladder ? ["SCALETTA DELLE GIOCATE (succedono in quest'ordine: raccontale tutte, nominando chi le fa, ognuna con la reazione che ottiene):", ladder] : []),
        ...(c.apart.length ? [`GRUPPI SEPARATI alla fine del turno. Nel luogo della scena ci sono gli altri; altrove ${c.apart.join("; ")}. Racconta un gruppo alla volta, ognuno nel suo capoverso, che dice subito dove siamo: chi è in un posto non vede e non sente l'altro. Dai a tutti lo stesso spazio.${c.on.length ? ` Si continua con ${c.on.join(" e ")}: la loro parte viene per ultima e finisce con l'invito a loro. Quella degli altri si ferma su qualcosa in sospeso, senza domande.` : ""}`] : []),
        ...c.busy,
        ...plan.scopi.filter((s) => s.spunto && s.stato !== "via").map((s) => `- Se ${s.nome} parla ai giocatori è per questo, e si capisce da ciò che dice: ${s.spunto}`),
        quiet.length ? `Solo sfondo (poche parole di passaggio, mai al centro, mai in chiusura): ${quiet.join(", ")}` : "",
        plan.centro ? `Il centro: ${fx.rename(plan.centro)}` : "",
        "Che cosa succede:", ...facts,
        plan.dettagli.length ? `Dettagli: ${plan.dettagli.join("; ")}` : "",
        plan.chiusura ? `Situazione aperta alla fine: ${fx.rename(plan.chiusura)}` : "",
        this.director.pace(),
        `Lunghezza indicativa: ${size} su 10, ${LENGTH_LIMIT[size]!.text}. È un'indicazione, non un limite: racconta tutto ciò che il piano e le giocate richiedono, e niente di più.`,
        plan.invito ? `Ultimo capoverso, ${proposes(plan.guida) ? "la proposta del Master ai giocatori, chiara, come si fa al tavolo" : "l'invito a giocare"}: ${plan.invito}` : "",
        c.off,
      ].filter(Boolean).join("\n")),
      // Last, so that it weighs more than what it changes.
      block("regia", firstLines(this.get("rules").filter((r) => r.voice).map((r) => `- ${r.text}`), LIMITS.rules)),
    ];
    const tell = async (extra = "") => (await this.h.llm("pk_narrator", NARRATOR.version, NARRATOR.text, render(blocks) + extra, { maxTokens: LENGTH_LIMIT[size]!.maxTokens + Math.min(450, Math.max(0, c.acting.length - 2) * 150) + THINK.room, temperature: 0.9, turnId, reasoning: THINK.telling })).trim();
    let text = await tell();
    // Nobody's play is forgotten.
    const forgotten = text ? untold(text, c.acting) : [];
    if (forgotten.length) {
      const second = await tell(`\n\n<errore>\n${askAgain(forgotten, this.answers(plan))}\n</errore>`);
      if (second && untold(second, c.acting).length < forgotten.length) text = second;
    }
    if (!text) throw new Error("Il Master non ha scritto niente. Riprova");
    return text.replace(/^<\/?[a-z_]+>\s*|\s*<\/?[a-z_]+>$/g, "").replace(/\*\*/g, "");
  }

  /** What each player gets back: what their play changes, or why it cannot be done. */
  private answers(plan: Plan) {
    return [...plan.giocate, ...plan.rifiuti.map((r) => ({ chi: r.chi, cosa_cambia: `${r.chi} non può farlo: ${r.motivo}` }))];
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
  private several(everybody: Party[], names: string): Party[] {
    const players = everybody.filter((p) => !this.unreachable.has(p.id));
    if (/^\s*(tutti|tutte|il gruppo|gruppo)\b/i.test(names)) return players;
    const parts = names.split(/,|;|\s+e\s+/).map((x) => x.trim()).filter(Boolean);
    return [...new Set((parts.length > 1 ? parts : [names]).flatMap((x) => this.find(players, x) ?? []))];
  }
  private isPlayer(players: Party[], name: string): boolean {
    // By the first name: a relative with the same surname is somebody else.
    const first = (x: string) => x.trim().toLowerCase().split(/[\s,(]+/)[0];
    return [...players, ...(this.get("sides").length ? this.players() : [])].some((p) => first(name) === first(p.trainer.name));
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
      const m = mon && t.mossa ? mon.pokemon.moves.map((x) => dex.moves[x]).find((x) => x && samePerson(x.name, t.mossa)) : undefined;
      const withMove = m && sp ? moveCheck(mon!.pokemon, sp, m, moveFx(m).low, settings) : null;
      const by = check || withMove ? mon! : null;
      // A pair that does not exist falls back on something the trainer has.
      const plain = withMove ?? check ?? trainerCheck(p.trainer, a, s, settings) ?? trainerCheck(p.trainer, "percezione", s, settings) ?? trainerCheck(p.trainer, a, "allerta", settings) ?? trainerCheck(p.trainer, "percezione", "allerta", settings)!;
      // What a move has given holds in the rolls too.
      const more = by ? boostOf(this.get("active"), by.id, withMove ? (m!.accuracy.traits ?? []) : [a], !!withMove) : { by: 0, from: [] };
      const c = more.by ? { ...plain, dice: plain.dice + more.by, label: `${plain.label}, +${more.by} per ${more.from.join(" e ")}` } : plain;
      const spent = this.told() ? this.strained(by?.id ?? p.id) : null;
      const eased = Math.min(c.minus, spent?.pain ?? 0);
      out.push({
        ...(spent?.luck ? { luck: true } : {}), ...(eased ? { eased } : {}),
        id: newId(), trainer: p.id, who: by ? `${by.pokemon.nickname || sp!.full_name} (${p.trainer.name})` : p.trainer.name, pokemon: by?.id ?? null,
        label: c.label, dice: c.dice, minus: c.minus - eased, need: t.difficolta, purpose: known ? safePurpose(t.per, known).replace(/^(?!per )/i, "per ").replace(/^per $/, "") : t.per, done: null,
        ...(t.se_riesce || t.se_fallisce ? { stakes: { why: t.perche, win: t.se_riesce, lose: t.se_fallisce, hurt: t.ferita, ...(t.se_benissimo ? { best: t.se_benissimo } : {}) } } : {}),
      });
    }
    return out;
  }

  /** What the plan asks for, turned into real things of the game. Nothing is written yet. */
  private async resolve(plan: Plan, players: Party[], dex: Dex, settings: PokeroleSettings, clock: number, known: string, cast: Cast, secrets: string[], script: string): Promise<Effects> {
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
      const e = this.get("encounters").find((x) => x.kind === "trainer" && x.status === "aperto" && partyOf(x).some((id) => who.includes(id) && !closing.has(id)) && (opponent === null || this.isSame(x.opponent ?? "", opponent)));
      if (e) kept.add(e.id);
      return !!e;
    };
    const mentioned = (name: string) => new RegExp(`(?<![\\p{L}])${name.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}])`, "iu").test(`${known}\n${script}`);
    const add = async (o: { chi: string; specie: string[]; livello: Level; obbligata: boolean; mai_resa?: boolean; campo?: Challenge | null; presentazione?: string; battuta?: string; gara?: Cup | null; medaglia?: string; tipo?: string; doppia?: boolean; perche_livello?: string; regole?: { a_testa: number | null; fino_a_ps: number | null } | null }, opponent: string | null, asked: number, not: string[] = []) => {
      const fit = (p: Party) => p.team.filter((x) => x.pokemon.hp > 0).length;
      // Nobody can fight: no battle is thrown at them.
      const all = this.several(players, o.chi).filter((p) => !busy.has(p.id) && !not.includes(p.id) && fit(p));
      const p = all[0];
      if (!p) return;
      const able = all.reduce((n, x) => n + fit(x), 0);
      // A well-known one comes with their own team, the strongest only when it is meant to be hard.
      const face = opponent ? cast.find((c) => c.name === opponent) : undefined;
      const mine = face?.person?.team.length ? (await this.h.data({ species: face.person.team })).species : {};
      const theirs = face?.person?.team.filter((id) => mine[id]) ?? [];
      const many = crowd(all.length, opponent ? Math.max(asked, theirs.length || o.specie.length) : asked, o.livello, !!opponent) ?? (opponent ? Math.max(all.length, foeCount(able, theirs.length && asked < 2 ? theirs.length : asked, o.livello)) : hordeCount(all.length, able, asked, o.livello));
      const each = opponent && !o.gara ? o.regole?.a_testa ?? null : null;
      const n = each ? Math.min(many, each * all.length) : many;
      const rank = groupRank(all.map((x) => x.team.map((y) => y.pokemon)), o.livello, !opponent && n > all.length);
      const strong = o.livello === "difficile" || o.livello === "estremo";
      const official = opponent && o.gara ? this.official(o.gara, opponent, o.medaglia ?? "", o.tipo ?? "") : undefined;
      // Someone who comes back has those of the last time, grown in the meantime, and maybe a new one.
      const past = opponent && !theirs.length ? this.get("faced")[facedAs(this.get("faced"), this.known(opponent)) ?? ""] : undefined;
      const old = past ? await Promise.all(past.team.map(async (id) => grownUp(id, await this.h.family(id), rank))) : [];
      const back = old.slice(-n);
      const local = !opponent && o.livello !== "estremo" && !o.specie.some(mentioned) ? this.locals(plan, o.specie, Math.min(n, Math.max(1, o.specie.length))) : [];
      const ids = local.length ? local : theirs.length >= Math.min(n, all.length) && theirs.length ? (strong ? theirs.slice(-n) : theirs.slice(0, n)) : back.length >= n ? back : [...await this.h.meet({ names: o.specie, named: (opponent || o.specie.some(mentioned) ? RANKS : RANKS.slice(0, rankIndex(groupRank(all.map((x) => x.team.map((y) => y.pokemon)), "normale")) + 1)) as unknown as string[], types: official?.type ? [official.type] : opponent ? [] : typesOf(habitat, night), ranks: RANKS.slice(0, rankIndex(rank) + 1) as unknown as string[], region: settings.region, n: opponent ? n - back.length : Math.min(n, Math.max(1, o.specie.length)), legends: o.livello === "estremo", not: [...this.get("legends"), ...old, ...(past?.team ?? [])] }), ...back];
      if (!ids.length) return;
      // A pack: the same few kinds, over and over.
      for (let i = 0; ids.length < n && !opponent; i++) ids.push(ids[i]!);
      const { species } = await this.h.data({ species: ids });
      const names = ids.map((id) => species[id]?.full_name ?? id);
      const e: Encounter = { id: newId(), trainer: p.id, kind: opponent ? "trainer" : "wild", species: ids, names, rank, level: o.livello, opponent, forced: o.obbligata, status: "aperto", age: 0, ...(opponent && o.mai_resa ? { steadfast: true } : {}), ...(all.length > 2 && n * 2 <= all.length ? { boss: true } : {}), ...(o.perche_livello ? { why: o.perche_livello } : {}), ...(each ? { rules: { each, ...(each === 1 && all.length === 1 && o.regole?.fino_a_ps ? { stop: o.regole.fino_a_ps } : {}) } } : {}), ...(all.length > 1 ? { party: all.slice(1).map((x) => x.id) } : {}), ...(o.campo ? { challenge: o.campo } : {}), ...(face?.face ? { face: face.face } : {}), ...(official ? { official } : {}), ...(opponent && o.doppia && n >= 2 * all.length ? { double: true } : {}) };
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
    const two = plan.secondo_fronte;
    const apart = two && !this.badFront(plan, players) ? this.several(players, two.chi).map((p) => p.id) : [];
    if (plan.incontro && !challenged(plan.incontro.chi, null)) await add(plan.incontro, null, plan.incontro.quanti, apart);
    const rival = shortName(plan.lotta?.avversario ?? "") || "Un allenatore";
    if (plan.lotta && !challenged(plan.lotta.chi, rival)) await add({ ...plan.lotta }, rival, plan.lotta.quanti, apart);
    // The others, a few steps away, at the same time.
    if (two && apart.length && encounters.length) {
      const other = shortName(two.avversario);
      if (!challenged(two.chi, other || null)) await add(two, other || null, two.quanti);
    }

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
        const qty = Math.min(seal(i) ? 5 : 3, x.quanti);
        // The same gift told again is not given again.
        if (this.sql.exec("SELECT 1 FROM messages WHERE hidden = 0 AND role = 'system' AND content = ? AND turn_id >= (SELECT max(id) FROM turns) - 2 AND turn_id < (SELECT max(id) FROM turns) LIMIT 1", gift(p.trainer.name, i.name, qty)).toArray().length) continue;
        awards.push({ trainer: p.id, item: { id: i.id, qty }, text: gift(p.trainer.name, i.name, qty) });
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
    return { moves: [], outcomes: [], contest, encounters, looks, awards, treats, healed: [...new Set(healed)], joins, kept, items: found, rename };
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

  private async build(e: Pick<Encounter, "species" | "rank"> & { opponent?: string | null }): Promise<Foe[]> {
    const { species } = await this.h.data({ species: e.species });
    const { moves } = await this.h.data({ moves: [...new Set(Object.values(species).flatMap((s) => knownMoves(s, e.rank)))] });
    // What they have been seen doing in the story they can do here too.
    const seen = this.get("shown");
    return this.h.fights.foes(e.species, e.rank, { species, moves, abilities: {}, items: {} }).map((f) => {
      const known = (seen[otherId(e.opponent ? this.known(e.opponent) : null, f.species)] ?? []).filter((id) => moves[id] && knownMoves(species[f.species]!, e.rank).includes(id));
      return known.length ? { ...f, draft: { ...f.draft, moves: withSeen(f.draft.moves, known) } } : f;
    });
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
      .map((e) => ({ ...e, age: !partyOf(e).some((id) => players.some((p) => p.id === id)) ? e.age : fx.kept.has(e.id) || words.includes((e.opponent ?? e.names[0]!).toLowerCase()) ? 0 : e.age + 1 })).filter((e) => e.age < (e.forced ? 3 : 2));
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
    // What is given goes first: passed from hand to hand in the same turn, it is never in two pockets.
    for (const o of [...plan.oggetti].sort((a, b) => a.fa.localeCompare(b.fa))) {
      const p = this.find(players, o.chi);
      // Alone at the table any name is taken for the player's: not that of somebody who is there.
      if (!p || (!samePerson(o.chi, p.trainer.name) && this.get("scene").presenti.some((x) => samePerson(x, o.chi)))) continue;
      if (o.fa === "lascia") {
        const had = this.h.table.letGo(p.id, o.cosa);
        if (had) event(`${p.trainer.name} non ha più con sé: ${had}.`, p.id, "keepsake");
        continue;
      }
      const what = this.spoils(o.che_cos_e, plan.fatti.join(" ")) ? "" : o.che_cos_e;
      if (this.h.table.keep(p.id, o.cosa, what)) event(`${p.trainer.name} ora ha con sé: ${o.cosa}.${what ? ` ${what}` : ""}`, p.id, "keepsake");
    }
    for (const g of plan.traguardi) {
      const p = this.find(players, g.chi);
      if (!p || !p.trainer.goals[g.numero - 1] || p.trainer.goals_done.includes(g.numero - 1)) continue;
      this.h.table.goal(p.id, g.numero - 1, true);
      this.h.table.regain(p.id, settings);
      event(`${p.trainer.name} raggiunge un traguardo: ${p.trainer.goals[g.numero - 1]}.`, p.id, "goal");
    }
    const past = this.past();
    const m = this.get("memory");
    for (const p of plan.persone) {
      if (this.isPlayer(players, p.nome)) continue;
      // Last in the list: the newest known.
      delete m.people[p.nome];
      m.people[p.nome] = p.scheda;
    }
    this.set("memory", m);
    for (const r of plan.ricorda) remember(past, { text: r.testo, about: r.chi, weight: r.importanza, secret: r.segreto }, turnId);
    if (rememberInner(past, plan.sentire, turnId) + plan.ricorda.length) this.learnFacts();
    conclude(past, plan.conclusi, turnId);
    // How a player's character sees somebody is for the player to say.
    for (const r of plan.relazioni) {
      if (this.isPlayer(players, r.da)) continue;
      applyRelation(past, { pensa: "", prova: "", ...r, da: this.known(r.da), verso: this.find(players, r.verso)?.trainer.name ?? this.known(r.verso) }, turnId, "archivist");
    }
  }

  // ---------- what goes in the calls ----------

  private actionText(mode: string, plays: Msg[], checks: CheckAsk[], fought: Fought[], /** Training is told now: nobody else plays meanwhile. */ told = true): string {
    if (mode === "opening") {
      return `Apri la storia: ${this.director.openingText()}. Presenta il luogo e la situazione, e fai entrare in scena ogni allenatore con i suoi Pokémon, senza farli parlare né decidere.`;
    }
    // Long ones are shortened, so that the first to write is not left out.
    const said = shareOut(plays.map((m) => m.content), (LIMITS.action - 700) * 3);
    return lastLines([
      ...plays.flatMap((m, i) => {
        const { pass, train } = metaOf(m);
        if (pass) return [`${m.display_name} questa volta non fa e non dice niente: resta dov'è, non inventargli gesti né parole.`];
        return [`${m.display_name}: ${said[i]}`, ...(train && told ? [`  ${this.sessionText(m.display_name ?? "", train)}`] : [])];
      }),
      ...(checks.length ? ["Tiri fatti:"] : []),
      ...checks.map((c) => `- ${c.who} ${c.purpose || c.label}: ${c.done ? `${OUTCOME[c.done.outcome]}${c.done.outcome === "disastro" ? " (succede qualcosa di peggio che non riuscire)" : c.done.outcome === "critico" ? " (ottiene qualcosa in più)" : ""}${this.decided(c)}` : "non ha tirato: va come va, senza danni"}`),
      ...(fought.some((f) => !f.contest) ? ["Lotte appena finite:"] : []),
      ...fought.filter((f) => !f.contest).map((f) => `- ${f.text}`),
      ...(fought.some((f) => f.contest) ? ["Concorso appena finito, da raccontare (l'esibizione che ha colpito di più, la giuria, la premiazione):"] : []),
      ...fought.filter((f) => f.contest).map((f) => `- ${f.text}`),
    ], LIMITS.action);
  }

  /** What had been decided for this result, before the dice. */
  private decided(c: CheckAsk): string {
    const ok = won(c);
    const what = ok ? c.stakes?.win : c.stakes?.lose, more = c.done?.outcome === "critico" ? c.stakes?.best : "";
    return what ? `. DECISO PRIMA DEI DADI, succede adesso: ${what.replace(/[.\s]+$/, "")}${more ? `. In più, perché è andata benissimo: ${more.replace(/[.\s]+$/, "")}` : ""}${!ok && c.stakes!.hurt ? ". Si fa male: la ferita la conta il server" : ""}` : "";
  }

  /** How a training session went, in words: the points are the server's. */
  private sessionText(who: string, t: Training): string {
    const hard = (n: number) => ["un esercizio leggero", "un esercizio impegnativo", "un esercizio duro", "un esercizio durissimo", "un esercizio quasi impossibile"][n - 1];
    const went = t.results.map((x) => `${x.name}, ${hard(x.difficulty ?? t.difficulty)} di ${x.label ?? t.label}: ${x.ok ? `ci riesce ${x.rolls.length === 1 ? "al primo tentativo" : "al secondo tentativo"}` : "prova due volte e non ci riesce"}`).join("; ");
    return `Allenamento di due ore, tutti nello stesso tempo, i dadi hanno già deciso${t.meal ? `; prima ha mangiato ${t.meal}` : ""}. ${went}. ${t.net === null ? "" : t.net >= 2 ? `${who} sa come guidarli.` : `${who} fatica a farsi capire.`} Racconta come va, in poche righe, e che cosa cambia intorno.`;
  }

  /** Those at their trainer's side whom no telling has ever named. */
  private neverSeen(players: Party[], dex: Dex): { name: string; trainer: string }[] {
    return players.flatMap((p) => p.team.filter((m) => m.pokemon.hp > 0 && this.outOf(p).includes(m.id)).flatMap((m) => {
      const name = m.pokemon.nickname || dex.species[m.pokemon.species]?.full_name || "";
      const read = name && this.sql.exec("SELECT 1 FROM messages WHERE hidden = 0 AND role = 'master' AND content LIKE ? LIMIT 1", `%${name}%`).toArray().length;
      return name && !read ? [{ name, trainer: p.trainer.name }] : [];
    }));
  }
  private sceneText(players: Party[]): string {
    const s = this.get("scene");
    const open = this.get("encounters").filter((e) => e.status === "aperto" && partyOf(e).some((id) => !this.sideOf(id) || players.some((p) => p.id === id)));
    const at = this.told() ? this.clock() : null;
    return [
      at === null ? "" : `Adesso: ${sayTime(at)} (${momentOf(at)}).`,
      s.luogo ? `Luogo: ${s.luogo}${s.meteo ? `, ${s.meteo}` : ""}.` : "",
      // Never among the Master's own people: it would speak for them. By name, so that it knows who they are.
      s.presenti.some((x) => !this.isPlayer(players, x)) ? `Presenti: ${s.presenti.filter((x) => !this.isPlayer(players, x)).join(", ")}.` : "",
      players.length ? `Personaggi dei giocatori: ${players.map((p) => p.trainer.name).join(", ")}. Parlano e decidono solo i giocatori: nessuna battuta per loro.` : "",
      this.get("contest") ? `Concorso «${this.get("contest")!.name}» pronto: comincia quando i giocatori premono il pulsante. Non raccontare esibizioni né risultati.` : "",
      this.get("active").length ? `Mosse ancora attive (finiscono da sole, lo dice il gioco):\n${activeText(this.get("active"), this.clock())}` : "",
      ...players.flatMap((p) => (this.get("apart")[p.id] ? [`ALTROVE: ${p.trainer.name} non è qui, è in un altro posto: ${this.get("apart")[p.id]}.`] : [])),
      ...players.flatMap((p) => { const x = this.sideOf(p.id); return x ? [`ALTROVE: ${p.trainer.name} non è qui, è in un altro posto: ${x.scene.luogo}, dove sono le ${hourOf(x.clock)}.`] : []; }),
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
      return full ? `  - ${name} (${out.includes(id) ? "FUORI" : "nella Ball"}; ${s?.types.join("/") ?? "?"}, rango ${m.rank}; ${mood}; PS ${m.hp}${state.length ? `; ${state.join(", ")}` : ""}${waits ? `; ${waits}` : ""}${m.moves.length ? `; mosse: ${m.moves.map((x) => dex.moves[x]?.name ?? x).join(", ")}` : ""})` : `${name} (${[mood, ...state].join("; ")})`;
    });
    if (!full) {
      const name = ({ pokemon: m }: Party["team"][number]) => m.nickname || (dex.species[m.species]?.full_name ?? m.species);
      const back = p.team.filter((m) => !out.includes(m.id) && was.includes(m.id)).map(name);
      const inside = p.team.filter((m) => !out.includes(m.id) && !was.includes(m.id)).map(name);
      const comes = p.team.filter((m) => out.includes(m.id) && !was.includes(m.id)).map(name);
      return `${t.name}, ${t.idea}. ${out.length ? `Fuori dalla Ball: ${mons.filter(Boolean).join("; ")}.` : "Nessun Pokémon fuori."}${comes.length ? ` Esce dalla Ball in questo turno: ${comes.join(", ")}.` : ""}${back.length ? ` Rientra nella Ball in questo turno, e poi non si vede più: ${back.join(", ")}.` : ""}${inside.length ? ` Nella Ball, non si vedono: ${inside.join(", ")}.` : ""}${t.keepsakes?.length ? ` Con sé: ${t.keepsakes.map((k) => k.name).join(", ")}.` : ""}`;
    }
    const st = trainerStats(t, settings);
    const best = Object.entries(st.skills).filter(([, n]) => n > 0).map(([k, n]) => `${label(k)} ${n}`).join(", ");
    return [
      `${t.name}: ${t.idea}. ${t.age}, Natura ${t.nature}, rango ${t.rank}. ${t.money} ₽.${t.will <= 0 ? ` È ${spent(t.will)}.` : ""}`,
      t.background ? `  Storia: ${t.background.replace(/\s+/g, " ").slice(0, background)}` : "",
      `  Attributi: ${Object.entries({ ...st.attributes, ...st.social }).map(([k, n]) => `${label(k)} ${n}`).join(", ")}. Abilità: ${best || "nessuna"}.`,
      t.goals.length ? `  Traguardi: ${t.goals.map((g, i) => `${i + 1}) ${g}${t.goals_done.includes(i) ? " (raggiunto)" : ""}`).join("; ")}` : "",
      t.keepsakes?.length ? `  Oggetti di trama: ${t.keepsakes.map((k) => `${k.name}${k.what ? ` (${k.what.replace(/\.$/, "")})` : ""}`).join("; ")}` : "",
      p.bag.length + p.big.length ? `  Borsa: ${[...p.bag, ...p.big].map((b) => `${dex.items[b.id]?.name ?? b.id} ×${b.qty}`).join(", ")}` : "",
      ...mons,
    ].filter(Boolean).join("\n");
  }

  /** The chat as the Master rereads it; system lines only when they say something of the story. */
  private recent(skip: Set<number>): string[] {
    const rows = this.sql.exec<Msg>("SELECT id, role, character_id, display_name, content, meta_json, turn_id FROM messages WHERE hidden = 0 AND closed = 0 AND role IN ('player','master','system') ORDER BY id DESC LIMIT 80").toArray().reverse();
    // What happens to another group is not known here.
    const sides = this.get("sides");
    const here = sides.length ? this.activePlayers().map((p) => p.trainer.name) : [];
    const theirs = new Set(rows.flatMap((m) => { const f = metaOf(m).scene_for; return sides.length && m.turn_id !== null && f && !f.some((n) => here.includes(n)) ? [m.turn_id] : []; }));
    const waits = (m: Msg) => m.turn_id === null && !!this.sideOf(m.character_id);
    return rows.filter((m) => !skip.has(m.id) && !(m.turn_id !== null && theirs.has(m.turn_id)) && !waits(m)).flatMap((m) => {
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

  /** The teams in few lines: who could have grown fond of whom. */
  private bondsText(players: Party[], dex: Dex): string {
    return lastLines(players.flatMap((p) => [
      ...p.team.map(({ pokemon: m }) => `- ${m.nickname || dex.species[m.species]?.full_name || m.species} (di ${p.trainer.name}): Natura ${m.nature}, Felicità ${m.happiness} su 5, Lealtà ${m.loyalty} su 5`),
    ]), LIMITS.teams);
  }

  async summarize(): Promise<void> {
    const upTo = this.lastTurn();
    if (!upTo || upTo.status !== "done") return;
    const past = this.past();
    const from = this.summarized() + 1;
    const facts = toTidy(past, from, 4_000);
    const players = this.players();
    const dex = await this.dexOf(players);
    const v = await askJson(this.h.llm, null, "pk_summary", SUMMARY, render([
      block("riassunto", synopsis(past)),
      block("fatti", facts.text),
      block("squadre", this.bondsText(players, dex)),
      block("messaggi", lastLines(this.recent(new Set()), LIMITS.recentPlanner)),
    ]), SummarySchema, { maxTokens: OUT.summary, temperature: 0.4 });
    this.h.tx(() => {
      // A turn undone or played meanwhile: what it added stays, on top of the new memory.
      if (this.lastTurn()!.id < upTo.id) return;
      if (v.episodio) addSummary(past, "chapter", v.episodio, Math.min(from, upTo.id), upTo.id);
      addSummary(past, "synopsis", v.riassunto, 1, upTo.id);
      tidy(past, v.fatti, facts.ids, upTo.id);
      this.set("summarized", upTo.id);
      for (const b of v.legami) {
        const p = players.find((x) => x.team.some((y) => samePerson(y.pokemon.nickname || dex.species[y.pokemon.species]?.full_name || "", b.pokemon)));
        const text = p && this.h.table.bond(this.monOf(p, b.pokemon, dex)!.id, b.felicita, b.lealta);
        if (text) this.message("system", `${b.pokemon}: ${text}. ${b.motivo}`, { who: p.id, meta: { event: "bond" } });
      }
    });
  }

  /** A goal for who has room for one, from what they have done; for who can go up, some for the next rank (goals.ts). */
  async proposeGoals(): Promise<void> {
    const upTo = this.lastTurn();
    if (!upTo || upTo.status !== "done") return;
    let left = this.players().flatMap((p) => { const want = goalDue(p.trainer, upTo.id); return want ? [{ p, want, rank: want === "rango" ? trainerStep(p.trainer)!.to : p.trainer.rank }] : []; });
    if (!left.length) return;
    const dex = await this.dexOf(left.map((x) => x.p));
    const seen = this.h.table.seenCount();
    const climb = this.get("climb");
    const about = ({ p: { id, trainer: t, team }, want, rank }: (typeof left)[number]) => [
      `${t.name}: ${t.idea}. ${t.age}, rango ${t.rank}. ${want === "rango" ? `SERVONO 3 traguardi diversi, per il rango ${rank} a cui sta per salire` : `SERVE 1 traguardo, per il rango ${rank}`}.`,
      t.background ? `  Storia: ${t.background.replace(/\s+/g, " ").slice(0, 300)}` : "",
      `  Medaglie: ${t.badges.length}${climbText(climb[id]) ? `. Lega: ${climbText(climb[id])}` : ""}. Specie incontrate: ${seen}.`,
      `  Squadra: ${team.map(({ pokemon: m }) => { const s = dex.species[m.species]; return `${m.nickname ? `${m.nickname}, ` : ""}${s?.full_name ?? m.species} (rango ${m.rank}${s?.stage ? `, stadio ${s.stage}` : ""}, Lealtà ${m.loyalty} su 5)`; }).join("; ")}.`,
      `  Traguardi che ha: ${t.goals.map((g, i) => `${g}${t.goals_done.includes(i) ? " (raggiunto: storia chiusa, non proporre lo stesso argomento)" : ""}`).join("; ") || "nessuno"}.`,
      t.past_goals?.length ? `  Raggiunti in passato: ${t.past_goals.slice(-8).join("; ")}.` : "",
      t.goals_refused?.length ? `  Rifiutati: ${t.goals_refused.join("; ")}.` : "",
    ].filter(Boolean).join("\n");
    const found = new Map<string, { text: string; why: string }[]>();
    let wrong: string[] = [];
    for (let i = 0; i < 2 && left.length; i++) {
      const v = await askJson(this.h.llm, null, "pk_goals", GOALS, render([
        block("riassunto", firstLines(synopsis(this.past()).split("\n"), LIMITS.summary)),
        block("tappe_vissute", livedText(this.past()).join("\n")),
        block("recenti", lastLines(this.recent(new Set()), LIMITS.recentNarrator)),
        block("misura", measureText(left.map((x) => x.rank))),
        block("allenatori", firstLines(left.flatMap((x) => about(x).split("\n")), LIMITS.goalTeams)),
        block("da_rifare", wrong.map((w) => `- ${w}`).join("\n")),
      ]), GoalsSchema, { maxTokens: OUT.goals, temperature: 0.5 });
      const names = [...new Set(v.proposte.map((x) => x.specie).filter(Boolean))];
      const ids = names.length ? await this.h.named("species", names) : [];
      const { species } = await this.h.data({ species: ids.flatMap((x) => x ?? []) });
      wrong = [];
      for (const { p, want, rank } of left) for (const g of v.proposte.filter((x) => samePerson(x.chi, p.trainer.name))) {
        const have = found.get(p.id) ?? [];
        const no = wrongGoal(g, p.trainer, rank, { seen, species: species[ids[names.indexOf(g.specie)] ?? ""]?.rank ?? null });
        if (no) wrong.push(no);
        else if (have.length < (want === "rango" ? 3 : 1) && !have.some((h) => alike(h.text, g.traguardo))) found.set(p.id, [...have, { text: g.traguardo, why: g.perche }]);
      }
      // Again only for those who got nothing but wrong ones: who has done nothing telling yet waits.
      left = wrong.length ? left.filter((x) => !found.has(x.p.id)) : [];
    }
    this.h.tx(() => {
      // A turn undone or played meanwhile: undone, there is nothing to propose; played, it still holds.
      if (this.lastTurn()!.id < upTo.id) return;
      for (const p of this.players()) {
        const want = goalDue(p.trainer, upTo.id);
        const got = (found.get(p.id) ?? []).filter((g) => !p.trainer.goals.some((x) => alike(x, g.text)));
        if (want === "rango") this.h.table.offerGoals(p.id, upTo.id, { ideas: got.map((g) => g.text), rank: trainerStep(p.trainer)!.to });
        else if (want) this.h.table.offerGoals(p.id, upTo.id, { offer: got[0] });
      }
    });
  }
  /** The player's answer. The table hears of a goal accepted, and so does the Master. */
  answerGoal(trainerId: string, text: string, accept: boolean) {
    this.h.tx(() => {
      this.h.table.answerGoal(trainerId, text, accept);
      const name = this.players().find((p) => p.id === trainerId)!.trainer.name;
      if (accept && this.told()) this.message("system", `${name} ha un nuovo traguardo: ${text}`, { who: trainerId, meta: { event: "goal" } });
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
  /** Why the group cannot be split in two battles as the plan says; null = it can. */
  private badFront(plan: Plan, players: Party[]): string | null {
    const two = plan.secondo_fronte;
    if (!two) return null;
    const able = players.filter((p) => p.team.some((m) => m.pokemon.hp > 0) && !this.inBattle(p.id));
    const there = this.several(able, two.chi);
    const first = plan.lotta ?? plan.incontro;
    if (able.length < 3) return "\"secondo_fronte\" serve solo quando ci sono almeno tre allenatori in grado di lottare: lascialo vuoto";
    if (!first) return "\"secondo_fronte\" va con una prima lotta in \"lotta\" o \"incontro\": metti lì l'unica che c'è";
    if (!there.length || !this.several(able, first.chi).some((p) => !there.includes(p))) return "in \"secondo_fronte\" metti in \"chi\" solo alcuni allenatori, per nome: gli altri sono nella prima lotta";
    if (two.avversario && !(two.presentazione && two.battuta)) return "in \"secondo_fronte\" mancano \"presentazione\" e \"battuta\" di chi sfida";
    return null;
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
    const people = ids.map((id) => {
      const x = { id, ...this.h.table.fighters(id), going: going[id]! };
      if (!e.rules?.each) return x;
      // As agreed: the first ones chosen, and nobody else.
      const fit = [...new Set([...x.going.team, ...x.team.map((m) => m.id)])].flatMap((m) => x.team.find((y) => y.id === m && y.pokemon.hp > 0) ?? []);
      return { ...x, team: fit.slice(0, e.rules.each) };
    });
    let { tuned, foes: plainFoes } = await this.weigh(e, people, settings);
    // A pack that is too much for them even so: some keep away.
    const pack = e.species.length;
    while (e.kind === "wild" && e.species.length > 1 && tooHard(e.level, tuned)) {
      e.species = e.species.slice(0, -1);
      e.names = e.names.slice(0, -1);
      ({ tuned, foes: plainFoes } = await this.weigh(e, people, settings));
    }
    const away = pack - e.species.length;
    e.rank = plainFoes[0]?.rank ?? e.rank;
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
      this.set("encounters", this.get("encounters").map((x) => (x.id === e.id ? { ...x, trainer: ids[0]!, party: ids.slice(1), going: undefined, species: e.species, names: e.names, rank: e.rank, tuned, status: "lotta" as const } : x)));
      if (away) this.note([away === 1 ? "Uno del branco si tiene lontano dalla lotta." : `${away} del branco si tengono lontani dalla lotta.`], null);
      this.toBattle(ids, e.opponent);
      const limit = e.rules?.stop && people.every((p) => p.team.every((m) => m.pokemon.hp > e.rules!.stop!)) ? e.rules.stop : 0;
      if (limit) this.h.fights.touch(trainerId, (x) => { x.b.stop = limit; });
      if (this.steadfast(e.opponent, e.steadfast)) this.h.fights.touch(trainerId, (x) => { x.b.steadfast = true; });
      const fight = this.h.fights.open(trainerId);
      // Before the first round: who is on the other side.
      if (fight && e.kind === "trainer") this.h.fights.tell(fight.id, 0, 1, `${capital(e.opponent ?? "")} manda in campo ${e.names.slice(0, people.length).join(" e ")}.${e.intro ? ` ${e.intro}` : ""}`);
      this.h.table.seen(e.kind === "wild" ? e.species : e.species.slice(0, people.length));
    });
    this.after(trainerId, []);
  }

  /**
   * The opponents, made as hard as the Master has decided for exactly those who go in: their Pokémon are weighed
   * against each other before the first round (balance.ts). One player before a wild one meets it as it is, unless it
   * is meant to be hard: catching it is part of the game.
   */
  private async weigh(e: Encounter, people: ReturnType<Host["table"]["fighters"]> extends infer F ? (F & { id: string; going: Going })[] : never, settings: PokeroleSettings): Promise<{ foes: Foe[]; tuned: Tuned }> {
    const made = new Map<number, Foe[]>();
    const base = rankIndex(e.rank);
    const team = people.flatMap((p) => p.team);
    const { species } = await this.h.data({ species: [...new Set([...team.map((x) => x.pokemon.species), ...e.species])] });
    const at = async (step: number): Promise<Scale | null> => {
      const rank = RANKS[base + step] as Rank | undefined;
      if (!rank) return null;
      const foes = await this.build({ ...e, rank });
      made.set(step, foes);
      const dex = await this.h.data(this.h.fights.needs(team, species, e.species, rank, []));
      const engine = this.h.fights.trial(people.map((p) => ({ id: p.id, trainer: p.trainer, team: p.team, bag: [], reactions: p.going.reactions, slots: e.kind === "wild" ? p.going.slots : e.double ? 2 : 1, order: [...new Set([...p.going.team.filter((id) => p.team.some((x) => x.id === id)), ...p.team.map((x) => x.id)])].map((id) => ({ id, ability: null })) })), foes, { kind: e.kind, foes: people.length * (e.double ? 2 : 1) }, dex, settings);
      return new Scale(engine);
    };
    const alone = people.length === 1 && e.kind === "wild" && (e.level === "facile" || e.level === "normale");
    const none = async (): Promise<Tuned> => ({ step: 0, bulk: 1, boss: 0, chance: (await at(0))?.chance() ?? 0.5 });
    const tuned = alone ? await none() : await tune(e.level, people.length, e.species.length, at);
    return { tuned, foes: made.get(tuned.step)!.map((f) => ({ ...f, ...(tuned.bulk !== 1 ? { bulk: tuned.bulk } : {}), ...(tuned.boss ? { boss: tuned.boss } : {}) })) };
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

  choose(trainerId: string, seq: number, choice: Choice | { type: "let" }, line?: string) {
    if (line?.trim()) this.line(trainerId, line, true);
    this.move(trainerId, () => this.h.fights.choose(trainerId, seq, choice));
  }
  ballAfter(trainerId: string, seq: number, item: string, target?: string) {
    this.h.fights.ballAfter(trainerId, seq, item, target);
  }
  book(trainerId: string, mon: string, choices: Choice[]) {
    this.move(trainerId, () => this.h.fights.book(trainerId, mon, choices));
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
    this.momentLater(trainerId);
    const f = this.h.fights.open(trainerId);
    if (!f || f.engine.b.over) return;
    for (const id of this.h.fights.waiting(trainerId)) if (id !== trainerId && !before.includes(id)) this.h.turnOf(id, f.engine.b.round);
  }

  // ---------- words and deeds in a battle (banter.ts) ----------

  private fighting(trainerId: string) {
    const f = this.inBattle(trainerId) ? this.h.fights.open(trainerId) : null;
    if (!f || f.engine.b.over || f.engine.b.teams[f.team]!.gone) throw new Error("stale: la lotta è finita");
    return { ...f, talk: { ...noTalk(), ...(f.meta.talk as Partial<Talk> | undefined) } };
  }
  private linesLeft(battleId: string, team: number, round: number): number {
    return LINES_A_ROUND - this.h.fights.eventsSince(battleId, 0).filter((x) => x.by === team && x.round === round).length;
  }
  /** Words or a gesture: they change nothing in the numbers, and the telling of the round has them. */
  line(trainerId: string, text: string, withMove = false) {
    const f = this.fighting(trainerId);
    const words = text.replace(/\s+/g, " ").trim().slice(0, LINE_CHARS);
    if (!words) throw bad("scrivi che cosa dici o fai");
    if (this.linesLeft(f.id, f.team, f.engine.b.round) < 1) throw bad("per questo round hai già detto abbastanza: aspetta il prossimo");
    this.h.fights.touch(trainerId, (e, team) => e.speak(`${e.b.teams[team]!.name}: ${words}`, { side: 0, by: team }));
    if (!withMove) this.momentLater(trainerId);
  }
  /** What was said and tried, for the story that goes on. */
  private saidIn(battleId: string): string[] {
    const said = this.h.fights.eventsSince(battleId, 0).filter((x) => x.kind === "said").map((x) => x.text).slice(-6);
    return said.length ? [`Detto e fatto durante la lotta: ${said.join(" / ").slice(0, 900)}`] : [];
  }

  /** An idea that is not a move: the Master says what roll it takes and what is at stake. The battle goes on meanwhile. */
  propose(trainerId: string, text: string) {
    const f = this.fighting(trainerId);
    const { round } = f.engine.b;
    const { why } = f.engine.mayTry(f.team);
    if (why && !why.startsWith("aspetta")) throw bad(why);
    const old = f.talk.tries[trainerId];
    if (old?.status === "asking" && Date.now() - old.at < ASK_MS) throw bad("il Master ci sta già pensando");
    const n = f.talk.asked[trainerId]?.round === round ? f.talk.asked[trainerId]!.n : 0;
    if (n >= ASKS_A_ROUND) throw bad("per questo round basta idee: riprova al prossimo");
    const at = Date.now();
    this.saveTry(trainerId, { text, at, status: "asking" }, { round, n: n + 1 });
    this.h.enqueue("pk_battle_try", { trainer: trainerId, battle: f.id, at });
  }
  private saveTry(trainerId: string, t: Attempt | null, asked?: { round: number; n: number }) {
    const f = this.h.fights.open(trainerId);
    if (!f) return;
    const talk: Talk = { ...noTalk(), ...(f.meta.talk as Partial<Talk> | undefined) };
    const tries = { ...talk.tries };
    if (t) tries[trainerId] = t;
    else delete tries[trainerId];
    this.h.fights.setMeta(f.id, { talk: { ...talk, tries, ...(asked ? { asked: { ...talk.asked, [trainerId]: asked } } : {}) } });
  }
  /** What anyone sees of who is fighting, in words: for the small calls of a battle. */
  private ring(e: Engine): string[] {
    const s = this.get("scene");
    const how = (m: Mon) => (m.hp >= m.max ? "fresco" : m.hp > m.max / 2 ? "un po' provato" : m.hp > 1 ? "ferito" : "allo stremo");
    return [
      `${s.luogo || "All'aperto"}${s.momento ? `, ${s.momento}` : ""}. Round ${e.b.round}.${e.b.place?.official ? " Lotta ufficiale: gli allenatori restano ai bordi, possono solo parlare e farsi vedere." : ""}`,
      ...([0, 1] as const).flatMap((side) => e.field(side).filter((m) => m.hp > 0).map((m) => `- ${m.name}, ${m.human ? "allenatore in campo" : `${side === 0 ? `di ${e.team(m).name}` : e.b.kind === "wild" ? "selvatico" : `di ${e.b.teams[1]!.name}`}, ${m.types.join("/")}, Natura ${m.nature}`}: ${how(m)}${m.status.confusione ? ", confuso" : ""}${m.status.infatuazione ? ", infatuato" : ""}`)),
    ];
  }
  private lately(battleId: string, n: number): string[] {
    return this.h.fights.eventsSince(battleId, 0).filter((x) => x.kind === "said").slice(-n).map((x) => `- ${x.text}`);
  }
  private spoils(text: string, known: string): boolean {
    return leaks(text, [...this.director.hidden(), ...roadSecrets(this.get("map"))], known);
  }

  async judgeTry(trainerId: string, battleId: string, at: number): Promise<void> {
    const mine = () => {
      const f = this.h.fights.open(trainerId);
      const t = (f?.meta.talk as Talk | undefined)?.tries?.[trainerId];
      return f && f.id === battleId && t?.status === "asking" && t.at === at ? { f, t } : null;
    };
    const start = mine();
    if (!start) return;
    const no = (note: string) => mine() && this.saveTry(trainerId, { ...start.t, status: "no", note });
    try {
      const settings = await this.h.settings();
      const e = start.f.engine;
      const enc = this.encounter(trainerId);
      const { trainer } = this.h.table.fighters(trainerId);
      const own = e.b.teams[start.f.team]!.active.map((id) => e.mon(id)).filter((m) => m.hp > 0 && !m.human);
      const friends = e.field(0).filter((m) => m.hp > 0 && !m.human);
      const foes = e.field(1).filter((m) => m.hp > 0 && !m.human);
      if (!own.length || !foes.length) return void no("in questo momento non c'è nessuno in campo: riprova fra poco");
      const open: Record<Effect, boolean> = {
        slancio: true, disturbo: true, scena: true, attira: friends.length > 1, riparo: !e.b.place?.official && friends.some((m) => !m.cover),
        scuote: friends.some((m) => m.status.confusione || m.status.infatuazione), resa: e.yielding() && enc?.level !== "estremo" && !e.b.offer,
      };
      const st = trainerStats(trainer, settings);
      const names = (l: Record<string, number>) => Object.keys(l).join(", ");
      const user = render([
        block("campo", this.ring(e).join("\n")),
        ...(enc?.intro ? [block("avversario", `${enc.opponent}: ${enc.intro}${e.b.steadfast ? " Non si arrende mai, qualunque cosa gli dicano: chiederglielo può solo colpirlo o distrarlo." : ""}`)] : []),
        block("parole", this.lately(battleId, 5).join("\n")),
        block("effetti", EFFECTS.filter((x) => open[x]).map((x) => `- ${x}: ${EFFECT_HELP[x]}`).join("\n")),
        block("liste", [`Attributi: ${names(st.attributes)}, ${names(st.social)}, volonta.`, `Abilità: ${names(st.skills)}.`].join("\n")),
        block("tentativo", `${trainer.name}: ${start.t.text}`),
      ]);
      const key = (t: string) => keyOf(t);
      const r = await askJson(this.h.llm, null, "pk_try", TRY, user, TrySchema, { maxTokens: OUT.try, temperature: 0.4 }, (v) =>
        !v.possibile ? (v.perche ? null : "manca \"perche\"") : !trainerCheck(trainer, key(v.attributo), key(v.abilita), settings) ? "\"attributo\" e \"abilita\" vanno presi dalle liste" : !open[v.effetto] ? "\"effetto\" va preso da <effetti>"
          : !v.se_riesce || !v.se_fallisce ? "servono \"se_riesce\" e \"se_fallisce\"" : this.spoils(`${v.se_riesce} ${v.se_fallisce}`, user) ? "\"se_riesce\" o \"se_fallisce\" svela qualcosa che i giocatori non sanno" : null);
      const now_ = mine();
      if (!now_) return;
      if (!r.possibile) return void no(this.spoils(r.perche, user) || !r.perche ? "così non può funzionare: prova un altro modo" : r.perche);
      const c = trainerCheck(trainer, key(r.attributo), key(r.abilita), settings) ?? trainerCheck(trainer, "percezione", "allerta", settings)!;
      const called = (list: Mon[], name: string) => list.find((m) => samePerson(m.name, name)) ?? null;
      const effect: Effect = open[r.effetto] ? r.effetto : "scena";
      const foe = called(foes, r.contro) ?? foes[0]!;
      const troubled = friends.find((m) => m.status.confusione || m.status.infatuazione);
      const friend = effect === "scuote" ? troubled! : called(friends, r.su) ?? own[0]!;
      const safe = (t: string, or: string) => (t && !this.spoils(t, user) ? t : or);
      const on = effect === "disturbo" ? foe : friend;
      this.saveTry(trainerId, {
        ...start.t, status: "ready", label: c.label, dice: c.dice, minus: c.minus, need: r.difficolta, purpose: onlyTry(safe(r.scopo, "")).replace(/^(?!per )/i, "per ").replace(/^per $/, ""),
        effect, on: on.id, risk: r.rischio, own: own[0]!.id, foe: foe.id, win: safe(r.se_riesce, `${trainer.name} ci riesce.`), lose: safe(r.se_fallisce, `A ${trainer.name} non riesce.`),
        ...(e.b.place?.official && r.scorretto ? { foul: `${trainer.name}: ${r.scorretto.replace(/[.\s]+$/, "")}` } : {}),
      });
    } catch (err) {
      console.error("pk_try", (err as Error).message);
      no("il Master non ha risposto: riprova");
    }
  }
  /** The dice. What was decided for either result is told only now. */
  tryIt(trainerId: string) {
    const f = this.fighting(trainerId);
    const t = f.talk.tries[trainerId];
    if (t?.status !== "ready" || t.done) throw new Error("stale: questo tentativo non c'è più");
    const before = this.h.fights.waiting(trainerId);
    const seq = this.h.fights.act(trainerId, (e, team) => void e.attempt(team, { who: e.b.teams[team]!.name, label: t.label!, dice: t.dice!, minus: t.minus!, need: t.need!, purpose: t.purpose ?? "", effect: t.effect!, on: t.on!, risk: t.risk!, own: t.own!, foe: t.foe!, win: t.win!, lose: t.lose!, ...(t.foul ? { foul: t.foul } : {}) }));
    this.saveTry(trainerId, { ...t, done: seq });
    this.after(trainerId, before);
  }
  forgetTry(trainerId: string) {
    this.saveTry(trainerId, null);
  }
  /** Taken back: the idea is there again, still to be rolled. */
  undoStep(trainerId: string, seq: number) {
    this.h.fights.undo(trainerId, seq);
    const f = this.h.fights.open(trainerId);
    const t = (f?.meta.talk as Talk | undefined)?.tries?.[trainerId];
    if (t?.done && t.done >= seq) this.saveTry(trainerId, { ...t, done: undefined });
    // What is played again is new.
    const now_ = this.h.fights.open(trainerId);
    const talk = now_?.meta.talk as Talk | undefined;
    if (now_ && talk && talk.heard > now_.seq) this.h.fights.setMeta(now_.id, { talk: { ...talk, heard: now_.seq, worn: false, voices: noTalk().voices } });
  }
  /** Giving up: one's own choice, at any moment between one blow and the next, with a last word if one likes. */
  giveUp(trainerId: string, line?: string) {
    const f = this.fighting(trainerId);
    const why = f.engine.mayYield(f.team);
    if (why) throw bad(why);
    const words = line?.replace(/\s+/g, " ").trim().slice(0, LINE_CHARS);
    const before = this.h.fights.waiting(trainerId);
    this.h.fights.act(trainerId, (e, team) => {
      if (words) e.speak(`${e.b.teams[team]!.name}: ${words}`, { side: 0, by: team });
      e.giveUp(team);
    });
    this.after(trainerId, before);
  }
  answerOffer(trainerId: string, yes: boolean) {
    this.fighting(trainerId);
    const before = this.h.fights.waiting(trainerId);
    this.h.fights.act(trainerId, (e, team, needed) => e.settleOffer(team, yes, needed));
    this.after(trainerId, before);
  }

  /** One of them never gives up: what the admin says, then the scenario, then the Master when it opened the challenge. */
  private steadfast(opponent: string | null, meant = false): boolean {
    const said = Object.entries(this.get("steadfast"));
    const cast = this.director.scenario()?.persone ?? [];
    return voicesOf(opponent ?? "").some((n) => said.find(([x]) => this.isSame(x, n))?.[1] ?? ((cast.find((p) => this.isSame(p.nome, n))?.mai_resa ?? false) || meant));
  }
  setSteadfast(name: string, on: boolean) {
    const others = Object.entries(this.get("steadfast")).filter(([x]) => !this.isSame(x, name));
    this.set("steadfast", Object.fromEntries([...others, [name, on]]));
    this.heedSteadfast();
  }
  /** A battle under way hears of it at once. */
  private heedSteadfast() {
    for (const e of this.get("encounters")) if (e.kind === "trainer" && this.inBattle(e.trainer) && !this.h.fights.open(e.trainer)?.engine.b.over) this.h.fights.touch(e.trainer, (x) => {
      x.b.steadfast = this.steadfast(e.opponent, e.steadfast);
      if (x.b.steadfast) delete x.b.offer;
    });
  }

  /** Something worth a word from the opponent: a fall, someone new, a terrible blow, words said to them, defeat at hand. */
  private momentLater(trainerId: string) {
    const f = this.h.fights.open(trainerId);
    const enc = this.encounter(trainerId);
    if (!f || enc?.kind !== "trainer" || !enc.opponent) return;
    const { b } = f.engine;
    const talk: Talk = { ...noTalk(), ...(f.meta.talk as Partial<Talk> | undefined) };
    const all = this.h.fights.eventsSince(f.id, 0);
    // The first step is only everyone coming in.
    const from = Math.max(talk.heard, all[0]?.step ?? 0);
    const facts = salient(all.filter((x) => x.step > from), b);
    const theirs = Object.values(b.mons).filter((m) => m.side === 1 && !m.human);
    const sum = (g: (m: Mon) => number) => theirs.reduce((n, m) => n + g(m), 0);
    // The last word, once: won, lost, or someone gave up.
    const over = !!b.over && f.seq > talk.heard;
    if (b.over && !over) return;
    const worn = !b.over && !talk.worn && sum((m) => m.hp) <= sum((m) => m.max) * 0.35;
    const said = all.filter((x) => x.kind === "said" && (x.side === 1 || x.by !== undefined)).at(-1);
    const asked = said?.by !== undefined && said.round === b.round;
    const voices = talk.voices.round === b.round ? { ...talk.voices } : { round: b.round, replies: 0, own: 0 };
    // One word a round on their own, one more if someone falls; and one answer.
    const own = (over || worn || facts.length > 0) && (over || worn || voices.own < (facts.some((x) => x.kind === "faint") ? 2 : 1));
    const speaks = (own || (asked && !voices.replies)) && talk.spoken < VOICES_A_BATTLE + (over || worn ? 6 : 0);
    if (speaks) voices[own ? "own" : "replies"]++;
    this.h.fights.setMeta(f.id, { talk: { ...talk, heard: f.seq, voices, spoken: talk.spoken + (speaks ? 1 : 0), worn: talk.worn || worn } });
    if (speaks) this.h.enqueue("pk_battle_moment", { trainer: trainerId, battle: f.id, facts: facts.map((x) => x.text), worn, n: talk.spoken });
  }
  /** Who they are, for their voice: only what the players may see or hear of them. */
  private async characters(names: string[], intro: string): Promise<string[]> {
    const settings = await this.h.settings();
    const cast = await this.h.cast(names.map((name) => ({ name, about: intro })), this.asking(this.players(), settings, this.lastTurn()?.id ?? 0));
    return names.flatMap((name, i) => {
      const plot = this.director.scenario()?.persone.find((p) => this.isSame(p.nome, name));
      const sheet = Object.entries(this.get("memory").people).find(([n]) => this.isSame(n, name))?.[1];
      const person = cast[i]?.person;
      return [plot ? `- ${name}: ${plot.ruolo}. Parla così: ${plot.voce}.` : person ? voiceOf(person) : "", sheet ? `- ${name}: ${sheet}` : ""].filter((x) => x && !this.spoils(x, "")).map((x) => x.slice(0, 500));
    });
  }
  async speakUp(trainerId: string, battleId: string, facts: string[], worn: boolean): Promise<void> {
    const f = this.h.fights.open(trainerId);
    const enc = this.encounter(trainerId);
    if (!f || f.id !== battleId || !enc?.opponent) return;
    const e = f.engine;
    const ended = !!e.b.over;
    const yields = (x: Engine) => worn && x.yielding() && enc.level !== "estremo" && !x.b.offer;
    const names = voicesOf(enc.opponent);
    try {
      const nature = await this.characters(names, enc.intro ?? "");
      const user = render([
        block("avversari", `${names.join(", ")}${e.b.steadfast ? ". Non si arrende mai: anche allo stremo lotta fino in fondo, e non propone né accetta di smettere." : ""}`),
        block("carattere", [enc.intro ? `Com'è arrivato: ${enc.intro}` : "", ...nature].filter(Boolean).join("\n") || "Nessuno l'ha ancora descritto: dagli un carattere riconoscibile, adatto al luogo."),
        block("campo", this.ring(e).join("\n")),
        block("momento", [...facts, worn ? "La sua squadra è allo stremo: sta per perdere." : "", ended ? `La lotta è finita: ${e.b.over!.why}. ${e.b.over!.winner === 0 ? "Ha perso" : e.b.over!.winner === 1 ? "Ha vinto" : "Nessuno ha vinto"}. È la sua ultima battuta, non promette e non dà niente.` : "", !facts.length && !worn && !ended ? "Un giocatore ha appena detto o fatto l'ultima cosa in <parole>." : ""].filter(Boolean).join("\n")),
        block("parole", this.lately(battleId, 8).join("\n")),
        block("scelte", ["continua", ...(ended ? [] : ["attacca", "difende"]), ...(yields(e) ? ["resa"] : [])].join(", ")),
      ]);
      const all = (v: { voci: { battuta: string; gesto: string }[] }) => v.voci.map((x) => `${x.battuta} ${x.gesto}`).join(" ");
      const r = await askJson(this.h.llm, null, "pk_moment", MOMENT, user, MomentSchema, { maxTokens: OUT.moment, temperature: 0.9 }, (v) => (!v.voci.length ? "manca una voce in \"voci\"" : this.spoils(all(v), user) ? "svela qualcosa che i giocatori non sanno" : null));
      if (!r.voci.length || this.spoils(all(r), user)) return;
      const after = this.h.fights.open(trainerId);
      if (!after || after.id !== battleId || !!after.engine.b.over !== ended) return;
      const clean = (t: string) => t.replace(/^[«"“]+|[»"”]+$/g, "");
      this.h.fights.touch(trainerId, (x) => {
        for (const v of names.length > 1 ? r.voci : r.voci.slice(0, 1)) {
          const deed = v.gesto.replace(/[.\s]+$/, "");
          const who = names.find((n) => samePerson(n, v.chi)) ?? names[0]!;
          x.speak(`${who}: ${[v.battuta ? `«${clean(v.battuta)}»` : "", deed ? `${capital(deed)}.` : ""].filter(Boolean).join(" ")}`, { side: 1 });
        }
        if (r.scelta === "attacca" || r.scelta === "difende") x.b.mood = r.scelta;
        if (r.scelta === "resa" && yields(x)) x.b.offer = { text: clean(r.voci[0]!.battuta), yes: [] };
      }, ended);
    } catch (err) {
      // Nobody was waiting for it: the battle goes on without.
      console.error("pk_moment", (err as Error).message);
    }
  }

  private talkView(trainerId: string) {
    const f = this.h.fights.open(trainerId);
    if (!f || f.engine.b.over) return null;
    const { b } = f.engine;
    const t = (f.meta.talk as Talk | undefined)?.tries?.[trainerId];
    const { spent, why } = f.engine.mayTry(f.team);
    const name = (id?: string) => b.mons[id ?? ""]?.name ?? "";
    return {
      lines: Math.max(0, this.linesLeft(f.id, f.team, b.round)), why, yield: { wild: b.kind === "wild", why: f.engine.mayYield(f.team), others: b.teams.filter((x, i) => x.side === 0 && i !== f.team && !x.gone && Object.values(b.mons).some((m) => m.team === i && m.hp > 0)).map((x) => x.name) },
      attempt: !t || t.done ? null : t.status !== "ready" ? { status: t.status === "asking" && Date.now() - t.at >= ASK_MS ? "no" : t.status, text: t.text, note: t.note ?? null }
        : { status: t.status, text: t.text, label: t.label, dice: t.dice, minus: t.minus, need: t.need! + spent, foul: t.foul ?? null, purpose: t.purpose },
      offer: b.offer ? { said: b.offer.yes.includes(f.team), waits: b.teams.filter((x, i) => x.side === 0 && !x.gone && i !== f.team && !b.offer!.yes.includes(i)).map((x) => x.name) } : null,
    };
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
    const words = events.filter((x) => x.kind === "said").map((x) => `- ${x.text}`);
    const all = events.filter((x) => x.kind !== "round" && x.kind !== "said" && x.kind !== "luck" && x.only === undefined && !/^Iniziativa/.test(x.text));
    // With many in the field: what happened stays, the tries go first.
    const facts = (estimateTokens(all.map(line).join("\n")) > LIMITS.battleFacts ? all.filter((x) => x.kind !== "roll" && x.kind !== "info") : all).map(line);
    const fallen = seen.filter((m) => m.hp <= 0).map((m) => m.name);
    const user = render([
      block("campo", [`${s.luogo || "All'aperto"}${s.momento ? `, ${s.momento}` : ""}.`, ...seen.map((m) => (m.human ? `${m.name}, in campo di persona: ${bar(m)}` : `${m.name}${m.name === m.species || seen.length > 4 ? "" : `, un ${m.species}`} ${owner(m)}: ${m.types.join("/")}${seen.length > 4 ? "" : `, Natura ${m.nature}`}, ${bar(m)}`))].join("\n")),
      block("prima", before.split(/(?<=[.!?…])\s/)[0] ?? ""),
      block("fatti", lastLines([...facts, ...fallen.map((n) => `- Alla fine ${n} è a terra e non si rialza.`)], LIMITS.battleFacts)),
      ...(words.length ? [block("parole", lastLines(words, LIMITS.battleWords))] : []),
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
        // What the referee has seen: from the second time on it is paid for (p. 16), as far as the money goes.
        const fouls = team.fouls ?? [];
        const out = fouls.length >= FOULS.length;
        const fine = fouls.length > 1 ? Math.min(FINE, (own?.trainer.money ?? 0) + money) : 0;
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
          carried: (Array.isArray(carried) ? carried : (carried[seat.id] ?? [])).filter((id) => book.items[id]?.remedy || book.items[id]?.seal), won: mineWon, money: money - fine, ...(cup?.medal ? { badge: cup.medal } : {}), ...(human ? { hp: human.hp } : {}),
        }, settings);
        // Every other medal the leader adds a machine, the last one that never wears out (p. 15).
        const nth = cup?.medal && own ? own.trainer.badges.length + 1 : 0;
        const machine = nth && nth % 2 === 0 ? machines[GYM_PRIZES[nth >= MEDALS ? 1 : 0]] : undefined;
        if (machine) {
          this.h.table.giveItem(seat.id, machine.id, 1, { species: {}, moves: {}, abilities: {}, items: machines });
          lines.push(`${team.name} riceve ${machine.name}.`);
          told.push(`${team.name} riceve in dono ${machine.name}.`);
        }
        if (fouls.length) {
          const price = `${FOULS[Math.min(fouls.length, FOULS.length) - 1]!.split(",")[0]!.replace(/ di \d+ ₽/, "")}${fine ? `${out ? " e multa" : ""} di ${fine} ₽` : ""}`;
          lines.push(`Irregolarità di ${team.name}: ${price}.`);
          told.push(`IRREGOLARITÀ, da raccontare per prima cosa come un fatto che succede davanti a tutti: ${fouls.join("; ")}. L'arbitro della Lega ferma ${team.name} e gli dice che cosa ha fatto: ${price}. Chi ha visto reagisce, a cominciare dall'avversario, e ne resta il segno.`);
          remember(this.past(), { text: `${team.name} ha violato le regole della Lega contro ${opponent}: ${price}.`, about: [team.name, opponent], weight: 3 }, this.lastTurn()?.id ?? null);
        }
        if (money) lines.push(seats.length > 1 ? `${team.name} vince ${money} ₽.` : `Vince ${money} ₽.`);
        const caught = (b.caught ?? []).filter((c) => c.team === seat.team);
        for (const c of caught) {
          const m = b.mons[c.mon]!;
          const foe = foes[Number(m.id.slice(3))]!;
          const rare = species[foe.species];
          if (rare && !/pokémon/i.test(rare.category)) this.set("legends", [...new Set([...this.get("legends"), rare.id])]);
          const happy = book.items[c.item]?.seal?.happy ? 1 : 0;
          lines.push(this.h.table.welcome(seat.id, foe.draft, species[foe.species]!, foe.rank, { origin: `catturato: ${this.get("scene").luogo}`, ability: foe.ability, happiness: (c.fainted ? 0 : 2) + happy, loyalty: c.fainted ? 0 : 1, hp: Math.ceil(m.hp / (foe.bulk ?? 1)), will: m.will, status: status(m) }, settings));
        }
        trained.push(...mine.filter((m) => points.get(m.id)).map((m) => ({ name: m.name, points: points.get(m.id)! })));
        const down = mine.filter((m) => m.hp <= 0 && m.since > 0).map((m) => m.name);
        const hurt = mine.filter((m) => m.hp > 0 && m.since > 0 && m.hp <= m.max / 2).map((m) => m.name);
        const of = seats.length > 1 ? ` di ${team.name}` : "";
        told.push(
          caught.length ? `${caught.map((c) => b.mons[c.mon]!.name).join(" e ")} ${caught.length > 1 ? "sono catturati e ora sono" : "è catturato e ora è"} con ${team.name}.` : "", team.gone && !out ? `${team.name} ha scelto di ${enc.kind === "trainer" ? "arrendersi" : "ritirarsi"} prima della fine.` : "",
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
        ...(enc.kind === "trainer" ? { won, foe: enc.opponent ?? "", foes: enc.names } : { foe: enc.names[0] ?? "" }), trainer: enc.trainer, trainers: seats.map((x) => x.id),
        text: [
          `${names} contro ${opponent}: ${won ? (many ? `hanno vinto ${names}` : `ha vinto ${names}`) : lost ? `${names} ${many ? "hanno" : "ha"} perso` : `nessun vincitore, ${b.over!.why}`}, dopo ${b.round} round.`,
          enc.kind === "trainer" ? `I Pokémon di ${opponent} erano: ${enc.names.join(", ")}.` : "", ...told, ...this.saidIn(f.id), tells.length ? `Com'è finita: ${tells.at(-1)!.text}` : "",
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
    if (!this.sceneOf(trainerId).centro) throw bad("qui non c'è un Centro Pokémon: chiedi al Master di raggiungerne uno");
    this.here(trainerId);
    this.message("system", this.h.table.center(trainerId, dex, settings), { who: trainerId, meta: { event: "center" } });
  }

  /** Where there is a Center there is a Pension too (p. 117): the days are those of the story's clock. */
  async pension(trainerId: string, what: "leave" | "visit" | "take", pokemon: string): Promise<void> {
    const dex = await this.h.data({ species: this.h.table.wanted(trainerId).species });
    this.free(trainerId);
    this.mustTell();
    if (!this.sceneOf(trainerId).centro) throw bad("qui non c'è una Pensione: di solito è vicino a un Centro Pokémon");
    this.here(trainerId);
    const now = this.clockOf(trainerId);
    const did = { leave: "board", visit: "visit", take: "collect" } as const;
    this.h.tx(() => {
      const text = this.h.table[did[what]](trainerId, pokemon, now, dex);
      if (what === "leave") this.set("out", { ...this.get("out"), [trainerId]: (this.get("out")[trainerId] ?? []).filter((x) => x !== pokemon) });
      this.message("system", text, { who: trainerId, meta: { event: "pension" } });
    });
  }

  /** What the place offers is for who is there. */
  private here(trainerId: string) {
    this.notTaken(trainerId);
    const place = this.get("apart")[trainerId];
    if (place) throw bad(`non sei lì con gli altri: sei in un altro posto (${place})`);
  }

  async shop(): Promise<string> {
    const text = await this.h.shop();
    if (![this.get("scene"), ...this.get("sides").map((s) => s.scene)].some((s) => s.negozio)) throw bad("qui non c'è un negozio aperto: chiedi al Master di raggiungerne uno");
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
    if (!this.sceneOf(trainerId).negozio) throw bad("qui non c'è un negozio aperto: chiedi al Master di raggiungerne uno");
    this.here(trainerId);
    const text = o.action === "buy" ? this.h.table.buy(trainerId, o.item, o.qty, dex) : this.h.table.sell(trainerId, o.item, o.pocket ?? "piccola", o.qty, dex);
    this.message("system", text, { who: trainerId, meta: { event: "shop" } });
  }

  // ---------- what the page sees ----------

  /** The page's poll: new messages, and how things stand. Nothing secret: no outline, no plans, no foes' values. */
  view(trainerId: string | null, after: number, admin: boolean) {
    const rows = this.sql.exec<Msg & { created_at: string }>("SELECT id, role, character_id, display_name, content, created_at, meta_json, turn_id FROM messages WHERE id > ? AND hidden = 0 AND closed = 0 ORDER BY id DESC LIMIT 200", after).toArray().reverse();
    const hidden = this.sql.exec<{ id: number }>("SELECT id FROM messages WHERE hidden = 1 OR closed = 1 ORDER BY id DESC LIMIT 200").toArray().map((r) => r.id);
    const names = new Map(this.players().map((p) => [p.id, p.trainer.name]));
    const side = this.sideOf(trainerId);
    const { scene: s, stretch, active } = side ?? this.stage();
    const at = this.clockOf(trainerId);
    const r = this.told() ? this.round() : null;
    const fight = trainerId ? this.encounter(trainerId) : undefined;
    const t = this.lastTurn();
    return {
      begun: this.begun(), told: this.told(), turn: this.h.turnInfo(), step: t?.status === "running" ? t.step : null,
      messages: rows.map(({ meta_json, turn_id: _turn, ...m }) => ({ ...m, mine: m.character_id !== null && m.character_id === trainerId, meta: meta_json ? (JSON.parse(meta_json) as unknown) : null })),
      hidden,
      scene: { place: s.luogo, moment: r ? momentOf(at) : "", weather: s.meteo, center: s.centro, shop: s.negozio, people: this.facesHere(s.presenti), habitat: s.ambiente, day: r ? dayOf(at) : 1, hour: r ? hourOf(at) : "" },
      pension: trainerId && this.h.table.trainerIds().includes(trainerId) ? { price: PENSION.price, points: PENSION.points, guests: r ? this.h.table.guests(trainerId, at) : [] } : null,
      no_training: r && trainerId ? this.noTraining(trainerId) : null,
      checks: this.get("checks").map(({ id, trainer, who, label: l, dice, minus, need, purpose, done, pokemon, luck, eased }) => ({ id, mine: trainer === trainerId, who, pokemon, label: l, dice, minus, need, purpose, done, luck: !!luck, eased: eased ?? 0 })),
      out: this.outside(),
      stretch: r && stretch.n ? { since: sayTime(stretch.at), area: stretch.area } : null,
      active: r ? active.map((a) => ({ id: a.id, mine: a.trainer === trainerId, who: a.who, move: a.move, text: a.text, until: untilText(a, at), ball: !a.stays })) : [],
      contest: this.contestNow(trainerId, Object.fromEntries(names)),
      encounters: this.get("encounters").map((e) => ({ id: e.id, ...(rulesText(e) ? { rules: rulesText(e) } : {}), mine: !!trainerId && partyOf(e).includes(trainerId), trainer_id: e.trainer, trainer: partyOf(e).map((id) => names.get(id) ?? "").filter(Boolean).join(" e "), party: partyOf(e).map((id) => ({ id, name: names.get(id) ?? "", ready: !!e.going?.[id], auto: e.status === "lotta" && !!this.h.fights.company(e.trainer).find((x) => x.id === id)?.auto })), can_join: !!trainerId && e.status === "aperto" && e.kind === "wild" && !fight && !partyOf(e).includes(trainerId), challenge: e.challenge ? CHALLENGES[e.challenge] : null, boss: !!e.boss, level: e.level, ...(admin && (e.why || e.tuned) ? { why: e.why ?? null, tuned: e.tuned ?? null } : {}), face: e.face ?? null, kind: e.kind, name: e.opponent ?? e.names[0]!, species: e.kind === "wild" ? e.species[0]! : null, look: e.look ?? null, official: e.official ? officialText(e.official) : null, double: !!e.double, intro: e.intro ?? null, count: e.species.length, forced: e.forced, fighting: e.status === "lotta" })),
      round: r && { phase: r.phase, waiting: r.waiting.map((id) => names.get(id) ?? ""), declared: r.declared.map((id) => names.get(id) ?? ""), me: !!trainerId && r.waiting.includes(trainerId), spoken: !!trainerId && r.declared.includes(trainerId) },
      groups: this.groups(trainerId, r?.waiting ?? []),
      long: r && this.get("long")?.asks.length ? { asks: this.get("long")!.asks.map((a) => ({ name: a.name, mine: a.id === trainerId, what: a.what, time: sayLong(a.minutes), until: sayUntil(this.clock(), this.clock() + a.minutes), yes: a.yes })) } : null,
      busy: ((b) => b && { what: b.what, until: sayUntil(at, b.until) })(trainerId ? this.taken(trainerId) : null),
      fight: fight?.status === "lotta" ? fight.id : null,
      climb: trainerId ? climbText(this.get("climb")[trainerId]) : null,
      goal: trainerId ? this.h.table.goalOffer(trainerId) : null,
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
    if (viewer === trainerId) return { ...v, talk: this.talkView(trainerId) };
    return { ...v, ask: null, can_undo: false, log: v.log.filter((x) => x.only === undefined) };
  }

  fronts = () => this.get("fronts");

  /** Admin: something the players have missed comes back, or does not (match/hooks.ts). */
  hook(id: string, decision: "recupera" | "lascia", how: string) {
    const next = decide(this.get("drift"), id, decision, how);
    if (!next) throw bad("questo aggancio non c'è più");
    this.set("drift", next);
    this.director.hookDecided();
  }

  /** In a few lines; each fact, with its weight, is in the page both games share. */
  private remembered() {
    const facts = this.past().exec<FactRow>("SELECT * FROM facts WHERE retracted = 0 ORDER BY importance DESC, id DESC LIMIT 40").toArray();
    return { summary: synopsis(this.sql), facts: facts.map((f) => f.text) };
  }
  /** For the admin: the secret scenario and the memory. */
  secrets() {
    const { scenario, notes, memory, direction } = { scenario: this.director.scenario(), notes: this.get("notes"), memory: this.told() ? { ...this.remembered(), people: this.get("memory").people } : { summary: "", facts: [], people: {} }, direction: this.get("direction") };
    const usage = this.sql.exec("SELECT role, count(*) AS calls, sum(prompt_tokens) AS input, sum(completion_tokens) AS output, sum(cost_usd) AS cost FROM usage_log GROUP BY role ORDER BY role").toArray();
    const read = this.sql.exec<{ context_json: string | null }>("SELECT context_json FROM turns WHERE status = 'done' AND context_json IS NOT NULL ORDER BY id DESC LIMIT 1").toArray()[0]?.context_json;
    const archive = { ...this.director.archive.size(), read: read ? ((JSON.parse(read) as { archive?: string[] }).archive ?? []) : [] };
    const purposes = this.get("purposes").map((p) => ({ ...p, turns: this.turnsSince(p.since) }));
    const stage = documentOf([...this.get("purposes"), ...this.get("sides").flatMap((x) => x.purposes)], this.get("staged"), (n) => this.turnsSince(n));
    const steadfast = Object.fromEntries((scenario?.persone ?? []).map((p) => [p.nome, this.steadfast(p.nome)]));
    const { hooks, still, push } = this.get("drift");
    const threads = threadsView(threadsNow(this.director.prepNow()?.prep.filoni, this.get("woven")), this.get("woven"), this.get("purposes"), this.director.movers());
    return { drift: { hooks, still, push: push?.what ?? null }, threads, agendas: agendasView(this.get("agendas"), sayStamp), agendas_error: this.director.agendasError(), steadfast, purposes, stage, scenario, script: this.director.script().length, archive, notes, memory, direction, usage, plan_error: this.director.planError(), god: this.gods() };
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

interface Moved { use: Use; ok: boolean; stop: boolean; /** What comes of it, for all to read. */ text: string; /** It leaves something, even if its rule does not say so. */ stays: boolean }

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
  /** Moves used outside a battle, and those that stop. */
  moves: Moved[];
  /** What the rolls of this turn have come to. */
  outcomes: { id: string; trainer: string; pokemon: string | null; who: string; ok: boolean; word: string; text: string; hurt: number }[];
  joins: { trainer: string; encounter: Pick<Encounter, "id" | "rank">; foe: Foe; species: SpeciesEntry }[];
  items: Dex["items"];
  rename: (text: string) => string;
}

export interface TrainAct {
  /** One each, all in the same session. */
  drills: { pokemon: string; attribute: string; skill: string; difficulty: number }[]; coach: { attribute: string; skill: string };
  food: { item: string; pokemon: string } | null; text: string;
}
export interface MoveAct { pokemon: string; move: string; target: string | null; text: string }
export type ContestAct = { act: "enter"; pokemon: string } | { act: "leave" } | { act: "close" } | ({ act: "show"; phase: number; fate: boolean } & Showing);
export type StoryAct =
  | { do: "start"; notes: string; script: string } | { do: "say"; text: string } | { do: "pass" } | { do: "ask"; text: string } | { do: "roll"; check: string; will: boolean } | { do: "will"; check: string; use: "luck" | "pain" }
  | { do: "ball"; pokemon: string; out: boolean } | ({ do: "contest" } & ContestAct)
  | { do: "steadfast"; name: string; on: boolean } | { do: "proceed" } | { do: "stop"; trainer: string } | { do: "direct"; text: string } | { do: "god"; text: string } | { do: "undo" } | { do: "again" } | { do: "retry" }
  | { do: "long"; yes: boolean } | { do: "stop_long" } | { do: "hook"; id: string; decision: "recupera" | "lascia"; how: string }
  | ({ do: "train" } & TrainAct) | ({ do: "move" } & MoveAct)
  | ({ do: "fight"; now?: boolean } & Going) | { do: "join"; encounter: string } | { do: "auto"; trainer: string; on: boolean } | { do: "center" } | { do: "pension"; what: "leave" | "visit" | "take"; pokemon: string } | { do: "treat"; item: string; pokemon: string } | { do: "trade"; action: "buy" | "sell"; item: string; qty: number; pocket?: Pocket };
export type BattleAct =
  | { do: "book"; mon: string; choices: Choice[] } | { do: "choose"; seq: number; choice: Choice | { type: "let" }; line?: string } | { do: "line" | "propose"; text: string } | { do: "try" | "forget" } | { do: "yield"; line?: string } | { do: "offer"; yes: boolean } | { do: "undo"; seq: number } | { do: "react"; reactions: Order } | { do: "ball"; seq: number; item: string; target?: string } | { do: "auto"; on: boolean } | { do: "close"; seq: number };
