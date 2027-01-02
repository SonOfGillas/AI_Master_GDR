import { shown } from "../games/pokerole/outside";
import { dayTime, REMIND_EVERY_MS, REMIND_MAX } from "../match/reminder";
import { holdAll, noOdds, withholdSpoilers } from "../match/spoilers";
import { cutRepeats, DEFAULT_PROPOSAL, dropRepeats, nothingNew, renderRhythm, repeatedIn, samePerson, sceneRhythm, told, wornPhrases, wornText, wornWords, type PastTurn, noEcho } from "../match/repeats";
import { DurableObject } from "cloudflare:workers";

import { block, render, type Block } from "../context/budget";
import { JobQueue, type Slice } from "../jobs/queue";
import { chat, extractJson, LlmError, repairTruncatedJson, type UsageRecord, THINK, type Effort } from "../llm/client";
import {
  DIRECTION_PREFIX, LONG_DIRECTION_PREFIX, entitiesFor, factLine, findEntity, renderDirection, fitLines, insertFact, loadWorld, normName, parseArchive, renderWorld, searchFacts,
  setFactEmbedding, putWorld, setWorld, applyItem, inventoryKey, renderInventory, type InventoryItem, undoTurnRows, upsertEntity, parseArchiveLenient, type Archive, type EntityRow, type FactRow,
} from "../match/memory";
import {
  applyLocks, BUDGET_P4, BUDGET_P4_WIDE, COMBAT_QUERY, FRONT_PREFIX, frontsFromPlan, renderFronts, renderLongTermForTurn, type Front, CHASE_QUERY, GENERIC_PUSH_WARNING, phaseText, MasterPlanSchema, parseRollRequests, planMarkdown, TURN_STALE_MS,
  type LockedPlan, type MasterPlan, type MemoryEdit, type PlanRow, type PlanTrigger, type ReactionRequest, type RollRequest, type TurnInfo, type TurnRow,
} from "../match/turn";
import {
  GOD_V2, ARCHIVIST_V2, CHAPTER_V2, MASTER_PLAN_V2, SESSION_PREP_V1, MASTER_V4, OOG_TAIL_V1, PROFILE_V1, PUSH_WARNING_V1, SINGLE_TAIL_V1, plannerTail, type PlannerPhase, NARRATOR_TAIL_V1, SCENE_CHANGE_V1, ENTRY_V1, SYNOPSIS_V1, NPC_PARTY_V1, NPC_PLOT_V1,
} from "../prompts";
import { estimateTokens, indexText } from "../text/normalize";
import {
  currentScene, LONG_BUDGET, PREP_BUDGET, PREP_EVERY_TURNS, PREP_MIN_TURNS, prepMarkdown, PrepSchema, renderPrepForTurn, renderScenesForArchivist, SESSION_GAP_MS,
  type Prep, type PrepRow, type PrepTrigger, type Scene,
} from "../match/prep";

import { d100Check, DIFFICULTY_IT, LEVEL_IT, luckOptions, RANK_OF, resolveReaction, type D100Result, type Difficulty, type Reaction } from "../dice/d100";
import { DiceError, isDiceExpression, rollDice } from "../dice/expr";
import { cryptoRng, type Rng } from "../dice/rng";
import { getMeta, migrate, setMeta } from "../db/migrate";
import { MATCH_MIGRATIONS } from "../db/migrations";
import { campaignStub, directory, embedderFor, llmConfig, type Env } from "../env";
import { asGame, DEFAULT_GAME, GAMES, type GameId } from "../games";
import { buildPokemon, knownMoves, type PokemonDraft, type Spread, type TrainerDraft } from "../games/pokerole/rules";
import type { GrowAct } from "../games/pokerole/coach";
import type { SpeciesEntry } from "../games/pokerole/data";
import type { PokeroleSettings, Rank } from "../games/pokerole/settings";
import { facing, PokeroleArena, type ArenaSetup } from "../games/pokerole/arena";
import { PokeroleStory, type BattleAct, type Host as StoryHost, type StoryAct } from "../games/pokerole/story";
import type { Choice } from "../games/pokerole/battle";
import type { Order } from "../games/pokerole/opponent";
import { PokeroleTable, type Dex, type Pocket, type PokemonFix, type Pack } from "../games/pokerole/table";
import { pushConfigured, sendPush, type PushPayload } from "../push";
import { renderSheet, sheetView } from "../sheets/render";
import { CHECK_MODIFIERS, luckStateKey, rollKind, rollOptions, type RollKind } from "../sheets/options";
import {
  LENGTH_LIMIT, NARRATOR, PLANNER, PLAN_MODES, autoNeedsPlanner, effectApplies, narratorPlan, parseTurnPlan, pickConstraints, placeWords, renderConstraints, renderPresence, samePlace,
  type CheckOutcomes, type Constraints, type PlanMode, type TurnPlan,
} from "../match/planner";
import { cutText, cutTo, handOver, leftAt, nextGroup, otherGroupsText, wordOf, type Apart } from "../match/alternate";
import { badLead, beatMissing, clockMost, clocksMoved, decided, dutyOf, ending, paceForTelling, proposes, rewoven, rolledAgain, scriptText, spun, stepsIn, THREAD_TASK, threadsForPrep, threadsNow, threadsView, tied, tiedMovers, tiedRefs, touchedIn, undecided, undiced, unthreaded, woven, askedIn, type Guide, type Thread, type Woven } from "../match/threads";
import { grow, growthText, GROWTH_OFFER, GROWTH_ROLL, MASTERY, ticksOf, type Grown, type Tick, type Use } from "../match/growth";
import { LUCK_CHECK, LUCK_EVERY, LUCK_OFFER, luckCheck, luckText } from "../match/luck";
import { chapterNow, chaptersOf, keptChapters, onSpine, sameSpot, spineText, stepsByEvents } from "../match/spine";
import { afterDates, datesText, lostBy, overrun, unkept, type Appointment, type DateSaid } from "../match/dates";
import { lightAt, wrongLight } from "../match/light";
import { unveil, veiled, veilText } from "../match/veil";
import { beatsToFacts, forTheLongTerm, livedNow, threadOfText } from "../match/links";
import { adrift, afterTurn, decide, hooksForPrep, hooksForTurn, NO_DRIFT, rescued, RESCUE_GAP, RESCUE_TASK, type Drift } from "../match/hooks";
import { askText, astray, busyText, readAnswer, redone, sayLong, stillBusyText, toAsk, type Busy, type Commitment, type LongAsk } from "../match/busy";
import { addMinutes, advance, CLOCK_KEY, minutesBetween, parseTime, readClock, renderClock, renderSpan, sameAge, sayPassed, sayTime, takeTimeLine, timeOf } from "../match/clock";
import { Intro, startText, type IntroAct, type IntroHost, type Sources } from "../match/intro";
import { AGENDA, agendasView, agendaMovers, agendasDue, agendasToWorld, beatActed, nextNpcPlans, nobodyActs, NPC_PLAN_PREFIX, renderCharacters, renderNpcPlans, safeInvite, withInvite, leaks, type AgendaKind, type NpcPlan } from "../match/npcs";
import { mindsOf, rememberInner, timelyInner, type Inner } from "../match/inner";
import { beforeDice, forgotten, holdStances, owning, reopened, stancesForPrep, stancesText, steadied, toldBy, turnedRound, withStances, type Stance } from "../match/stance";
import { addForgotten, askAgain, inOrder, ownerOf, untold } from "../match/ladder";
import { filePosition, positionIn, positionKey } from "../match/whereabouts";
import { backgroundOf, groundless, offStage, outOfNowhere, spokenFor, updateStaged, upstaged, type Staged } from "../match/onstage";
import { aimless, idleRoll, otherWay, settled, updatePurposes, type Purpose, type Stakes, unprompted } from "../match/stakes";
import { addSummary, chapters, ChapterSchema, conclude, lastChapter, recall, remember, synopsis, tidy, toTidy, turningPoints, wholePast } from "../match/past";
import { askJson } from "../games/pokerole/calls";
import { applyRelation, deleteRelation, joinRelations, LEVELS, loadRelations, relationLine, relationsAmong, RelationOpSchema, undoRelations, type RelationRow } from "../match/relations";
import { ammoKey, ammoText, defaultAmmo, reloadText, modesWithAmmo, reloaded, shotsFor, type Ammo } from "../match/ammo";
import { applySpeed, CHASE_KEY, chaseOver, establish, moveParticipant, movementActions, renderChase, renderTrack, speedPending, startChase, type ChaseParticipant, type ChaseState } from "../match/chase";
import { COMBAT_KEY, renderCombat, resolveSlots, sameName, startCombat, tightenCombat, waitingPc, type Combatant, type CombatState } from "../match/combat";
import { damageBonusOf, damageExpression } from "../sheets/options";
import {
  attackKind, burstHits, canFireSeveral, knownMalfunction, extremeDamage, fireSkill, firearmDice, splitVolleys, volleyDice, impales, isHandgun, maneuverDice, maneuverEffect, opposed, rollArgs, volleySize, weaponFromNote,
  type AttackKind, type Defense, type FireMode, type PendingAttack,
} from "../match/attack";
import type { Level } from "../dice/d100";
import { parseGod, type GodOp } from "../match/god";
import { conversionReport, moveStoryToIds, moveToIds, type ConversionReport } from "../match/conversion";
import { calledNow, everybody, joinPeople, keepById, foeNow, keptById, keptSince, undoTurnPeople } from "../match/ids";
import { currentId, idsIn, loadPeople, whoIs, withoutIds, worldForModel, worldFromModel } from "../match/registry";
import { cureSkill, isRescue, patientOf } from "../match/cures";
import { applyDefenses, asEnemy, specialsOf, damageTags, enemyKey, enemyState, vitalPct, hpField, hpMax, mpField, renderEnemies, sanField, woundOutcome, type Enemy } from "../match/wounds";
import { baseSkills, baseValue, findCatalogSkill, skillOnSheet, tableRow, type RollableCatalog, type RollableTable } from "../sheets/rollables";
import { fieldByPath, findRollable, initialState, resolveRef, slug, validateStateValue, type Rollable, type StateMap } from "../sheets/template";
import type { CampaignInfo, PlayCharacter } from "./campaign";

const now = () => new Date().toISOString();

export type SeatRow = {
  character_id: string;
  player_key_hash: string;
  display_name: string;
  claimed_at: string;
  last_seen_at: string;
};

type RollRow = {
  id: number; turn_id: number | null; check_id: string; character_id: string | null; label: string; expression: string;
  resolved_expression: string; dice_json: string; total: number; comparison: string | null; target: number | null;
  outcome: string | null; outcome_level: string | null; message_id: number | null; created_at: string; status: string;
  kind: string | null; options_json: string | null; luck_spent: number; pushed_from: number | null; push_reason: string | null;
  push_warning: string | null; rev: number;
};

interface RollOptionsJson {
  luck: { level: Difficulty; cost: number }[];
  can_push: boolean;
  difficulty: Difficulty;
  bonus: number;
  penalty: number;
  ref: string;
}

export type RollDecision = { choice: "accept" | "luck" | "push" | "push_confirm" | "push_cancel"; level?: Difficulty; reason?: string };

export type RollInfo = {
  id: number; message_id: number | null; character_id: string | null; label: string; kind: string;
  total: number; target: number | null; level: string | null; outcome: string | null; status: string;
  tens: number[] | null; units: number | null; net: number; difficulty: Difficulty | null; resolved: string;
  luck_spent: number; pushed_from: number | null; push_reason: string | null; push_warning: string | null;
  choices: { luck: { level: Difficulty; cost: number }[]; can_push: boolean } | null;
  /** A table roll: what the result means and the duration rolled with it. */
  meaning: string | null;
  duration: { resolved: string; total: number; unit: string } | null;
  /** A reaction to an attack: both sides and who won. */
  reaction?: unknown;
};

/** What the Master is asked in the opening turn. */
const OPENING_ACTION =
  "La partita comincia ora. Apri con la scena iniziale dello scenario, come la descrive il primo capitolo in <scenario>: dove si trovano i PG, perché sono lì, cosa vedono e sentono. Presenta brevemente i PG presenti in <altri_pg> e <scheda_pg_attivo> nella scena, senza farli agire né parlare. Finisci con una situazione aperta che inviti i giocatori a dire cosa fanno.";

// Free play, without a scenario: an opening situation that fits the game and the PCs.
/** Turns of story (not fight or chase rounds) between two periodic updates of the Master plan. */
/** The long term reads ~500k: besides its triggers (chapter, twist, front, deviation), every 30 turns of story. */
const PLAN_EVERY_TURNS = 30;
/** Pokérole: the jobs somebody at the table is waiting for. */
const PK_LIVE = ["pk_turn", "pk_battle_tell", "pk_battle_try", "pk_battle_moment", "pk_evolution", "pk_oog", "intro"];
/** The same in every game, while a player talks with the Master before playing. */
const TURNS_LIVE = ["run_turn", "archive_turn", "oog_answer"];
const LIVE = [...TURNS_LIVE, "character_entry", ...PK_LIVE];

/** A "Non faccio nulla" declaration (play by post, Riccardo 20/12/2026). */
function isPass(metaJson: string | null): boolean {
  if (!metaJson) return false;
  try {
    return (JSON.parse(metaJson) as { pass?: unknown }).pass === true;
  } catch {
    return false;
  }
}

/** What a god turn changed that undoTurnRows cannot take back by itself. */
type GodUndo = {
  sheets: { id: string; data: unknown; verified: boolean }[];
  fallen: { character_id: string; turn_id: number | null; cause: string; created_at: string }[];
  hidden: number[];
  facts: number[];
  relations: Record<string, SqlStorageValue>[];
};

const OPENING_FREE =
  "La partita comincia ora, senza uno scenario scritto. Se <memoria> descrive già la situazione di partenza (dove sono i PG, chi c'è, cosa sta accadendo), parti esattamente da quella, con quei luoghi, quei nomi e quegli oggetti (live test 17: il Master l'aveva ignorata). Altrimenti improvvisa tu una scena iniziale adatta al gioco e ai PG, con un luogo concreto, un'ora del giorno e un motivo per cui i PG sono lì insieme. Presenta brevemente i PG presenti in <altri_pg> e <scheda_pg_attivo> nella scena, senza farli agire né parlare. Finisci con una situazione aperta che inviti i giocatori a dire cosa fanno.";

/** The spell of the sheet ("Incantesimi …: a, b, c") that the player's words cast, if any. */
export function castSpellNamed(action: string, sheet: string): string | null {
  // Every list in the text: the sheets of all the PCs of a round.
  const line = [...sheet.matchAll(/incantesimi[^:\n]*:\s*([^\n]+)/gi)].map((m) => m[1]).join(", ");
  if (!line) return null;
  const plain = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const said = ` ${plain(action)} `;
  if (!/\b(lanci|evoc|recit|pronunci|cant|tracci|uso|usa|soffi|gett|prepar|incid|invoc|chiam|contatt|vincol|incant|faccio)/.test(said)) return null;
  for (const name of line.split(/[,;]/).map((x) => x.trim().replace(/\.$/, "")).filter((x) => x.length > 3)) {
    const parts = name.replace(/\(.*?\)/g, "").split("/").map(plain).filter(Boolean);
    if (parts.some((p) => said.includes(` ${p} `))) return name;
  }
  return null;
}

/** The Master's message when the story waits for the dice (Riccardo, 22/12/2026: "prima fai tirare il dado e poi descrivi"). */
export function waitingForRolls(rolls: { chi: string; prova: string; scopo?: string }[]): string {
  const lines = rolls.map((r) => `- ${r.chi}: ${r.prova}${r.scopo ? `, ${r.scopo}` : ""}.`);
  return `Prima i dadi, poi il racconto.\n${lines.join("\n")}`;
}

/** After a roll (Riccardo, 22/12/2026: "spesso non si è capito cosa è successo"): every result has a visible consequence. */
/** Said after a roll that Luck has turned (the message of the roll still says it failed), in SQL beside `rolls r`. */
const LUCKY = "CASE WHEN r.luck_spent > 0 THEN ' Poi ha speso ' || r.luck_spent || ' punti Fortuna: il risultato che vale è RIUSCITO.' ELSE '' END";
const ROLL_CLARITY = "Per ogni tiro qui sopra, racconta in modo chiaro, nominando il PG, cosa tentava, com'è andata e cosa comporta: nessun tiro resta senza una conseguenza visibile. Il tentativo non era ancora stato raccontato: raccontalo ora, una volta sola, con il suo esito. Un tiro riuscito dà al PG qualcosa che prima non aveva. Tutto ciò che il Master ha già raccontato non si ripete: né le altre azioni del giro, né le risposte già date, né il luogo.";

/** God mode (Riccardo, 20/12/2026): "ogni volta che faccio una modifica il master deve prendere atto del nuovo contesto e riprendere la narrazione da lì". */
function resumeAction(r: { instruction?: string; done?: string[]; rewound?: boolean } | undefined): string {
  // Back in time (Riccardo, 22/12/2026): the story goes on from the last message left, the new way.
  if (r?.rewound) return [
    "Il Master della partita ha riportato la storia indietro: tutto ciò che non è più in <recenti> non è mai successo, e nessuno lo ricorda.",
    r.instruction ? `Indicazione per riscrivere il seguito: «${r.instruction}».` : "",
    "Riprendi la narrazione dall'ultimo messaggio rimasto in <recenti>, seguendo questa indicazione e quelle in <regia>, come un turno normale. Non nominare correzioni, errori o il God mode. Non far agire né parlare i PG dei giocatori: chiudi con una situazione aperta che li inviti a dire cosa fanno.",
  ].filter(Boolean).join("\n");
  return [
    "Il Master della partita ha appena corretto lo stato del gioco dietro le quinte.",
    r?.instruction ? `Correzione chiesta: «${r.instruction}».` : "",
    r?.done?.length ? `Cambiato:\n${r.done.map((d) => `- ${d}`).join("\n")}` : "",
    "Ora <memoria>, <stato>, <combattimento>, <nemici> e le schede sono quelli giusti: sono la verità, anche dove <recenti> racconta altro. Riprendi la narrazione da qui: in poche frasi (al massimo 120 parole) rendi la situazione com'è adesso, coerente con la correzione, come se fosse sempre andata così. Non nominare correzioni, errori o il God mode. Non far agire né parlare i PG dei giocatori. Se c'è un combattimento, chiudi chiedendo a chi tocca in <fase> cosa fa; altrimenti chiudi con una situazione aperta che inviti i giocatori a dire cosa fanno.",
  ].filter(Boolean).join("\n");
}

/**
 * "-1d6" is a loss of 1d6; "-1d3-1d4" a loss of 1d3+1d4 (the planner writes every term with the minus);
 * "-1d6+1" a loss of 1d6+1. Never a gain from a minus.
 */
function signedDice(v: string): { sign: 1 | -1; body: string } {
  const t = v.trim();
  if (!t.startsWith("-")) return { sign: 1, body: t.replace(/^\+\s*/, "") };
  let body = t.slice(1).trim();
  if (body.includes("-") && !body.includes("+")) body = body.replace(/-/g, "+");
  return { sign: -1, body };
}

export type MessageRow = {
  id: number;
  turn_id: number | null;
  role: string;
  character_id: string | null;
  display_name: string | null;
  content: string;
  created_at: string;
};

/** A handout or map shown in the match: `description` holds the handout's printed text when there is one. */
type ShownImage = { id: string; label: string; description: string | null; category: string };

/** Why the secondary ones are in the scene (stakes.ts): the Master's alone, undone with its turn. */
const PURPOSES_KEY = "scopi";
const STANCES_KEY = "atteggiamenti";
/** What has been on stage (onstage.ts). */
const STAGED_KEY = "usciti_di_scena";
const SANITY = /sanit|\bsan\b/i;

/** A play that waits for the dice, in its player's words. `rolled`: the roll is its own. */
/** World state, undone with the turns: who is at something long, what is waiting for a yes, what the players missed. */
const BUSY_KEY = "impegni";
const ASK_KEY = "attivita_in_sospeso";
const DRIFT_KEY = "agganci";
/** What of the threads of the story has happened (threads.ts). */
const WOVEN_KEY = "filo";
/** What has been agreed for an hour (match/dates.ts). */
const DATES_KEY = "appuntamenti";
/** One for each group that has been asked. `kept`: the plays of that round, which wait for the answer. */
type PendingAsk = LongAsk & { kept: HeldPlay[] };

const sharesAsk = (a: LongAsk, group: string[]) => a.asks.some((x) => group.includes(x.id)) || a.others.some((x) => group.includes(x));

interface HeldPlay { id: string; name: string; text: string; rolled: boolean; waits: string }

interface TurnOutput {
  text: string;
  requests: ReturnType<typeof parseRollRequests>["requests"];
  reactions: ReactionRequest[];
  /** 16.8 point 4: labels of handouts or maps the players get now (checked against the scenario's images). */
  shows?: string[];
  meta: { refused?: boolean; long?: boolean; difficult?: string | boolean; combat?: Record<string, unknown>; clock?: { iso: string; text: string; passed: string } };
  /** World keys written with the message: a turn that fails and is played again counts them once. */
  world?: [string, unknown][];
  /** What the rolls of the turn have come to, in a line each after the telling (stakes.ts). */
  outcomes?: { character_id: string; text: string; ok: boolean }[];
  /** The story's time before and after the turn. */
  time?: { from: string; to: string };
}

const asPeople = (list: { id: string; name: string }[]) => list.map((c) => ({ id: c.id, name: c.name, kind: "character" as const, aliases: [] }));
/** Who of these is named; throws when nobody is, or it could be two. */
function meant<T extends { id: string; name: string }>(list: T[], said: string): T {
  const m = whoIs(asPeople(list), said);
  if (m.is === "ambiguous") throw new Error(`«${said}» può essere ${m.ids.map((id) => list.find((c) => c.id === id)!.name).join(" o ")}: scrivi il nome intero`);
  if (m.is !== "known") throw new Error(`personaggio non trovato: ${said}`);
  return list.find((c) => c.id === m.id)!;
}

function findByName<T extends { name: string }>(list: T[], name: string): T | undefined {
  const who = normName(name);
  return list.find((x) => normName(x.name) === who) ?? list.find((x) => sameName(x.name, name));
}

/** "Listen difficile bonus 1" → the skill name, difficulty and bonus/penalty dice. */
/** Only what /roll understands: "Psicologia (base 10) contrapposta" → "Psicologia". */
const plainCheck = (prova: string) => prova.replace(/\((?=[^)]*(\d|base|contrapp|oppost|vs))[^)]*\)/gi, " ").replace(/\b(contrapposta|contrapposto|opposta|opposto|opposed|vs\.?.*)$/i, " ").replace(/\s+/g, " ").trim() || prova;
function parseCheckWords(args: string): { query: string; difficulty: Difficulty; bonus: number; penalty: number } {
  let difficulty: Difficulty = "regular";
  let bonus = 0;
  let penalty = 0;
  const words = args.trim().split(/\s+/);
  const name: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!.toLowerCase();
    const n = Number(words[i + 1]);
    if (DIFFICULTY_WORDS[w]) difficulty = DIFFICULTY_WORDS[w]!;
    else if (w === "bonus") bonus += Number.isInteger(n) && n > 0 ? (i++, n) : 1;
    else if (w === "penalità" || w === "penalita" || w === "penalty") penalty += Number.isInteger(n) && n > 0 ? (i++, n) : 1;
    else name.push(words[i]!);
  }
  return { query: name.join(" ").replace(/^@/, ""), difficulty, bonus, penalty };
}

const DIFFICULTY_WORDS: Record<string, Difficulty> = {
  difficile: "hard", hard: "hard", estrema: "extreme", estremo: "extreme", extreme: "extreme",
};

export interface MatchInfo {
  match_id: string;
  campaign_id: string;
  title: string;
  scenario_id: string | null;
  plan_mode: string;
  narrator_temperature: number;
  created_at: string;
  game: GameId;
}

/**
 * One match (= one chat). Physical isolation (plan 3): the MatchDO stores exactly one campaign_id
 * at init and only ever talks to that CampaignDO. No method accepts a campaign id from outside.
 */
/** The condition of a PC or party NPC who left a fight (fled, out of reach): cleared when the fight ends. */
type Spell = TurnPlan["incantesimi"][number];
type RollRequestFire = NonNullable<RollRequest["fire"]>;
const LEFT_FIGHT = "fuori dallo scontro";
/** 0 HP with a major wound (rulebook p. 120), and after a successful First Aid. */
const DYING = "morente";
const STABILIZED = "stabilizzato";

export class MatchDO extends DurableObject<Env> {
  private sql: SqlStorage;
  private pk: PokeroleTable;
  private arena: PokeroleArena;
  private fights: PokeroleArena;
  private story: PokeroleStory;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.pk = new PokeroleTable(this.sql, (f) => ctx.storage.transactionSync(f));
    this.arena = new PokeroleArena(this.sql, (f) => ctx.storage.transactionSync(f));
    this.fights = new PokeroleArena(this.sql, (f) => ctx.storage.transactionSync(f), Math.random, "story");
    this.intro = new Intro(this.introHost());
    this.story = new PokeroleStory(this.storyHost());
    ctx.blockConcurrencyWhile(async () => {
      migrate(ctx.storage, MATCH_MIGRATIONS);
      await this.moveToIds();
    });
  }

  /** Matches of before 30/12/2026, once (match/conversion.ts). If it fails nothing has changed, and the match goes on by name. */
  private async moveToIds() {
    if (!getMeta(this.sql, "match_id") || keptById(this.sql)) return;
    try {
      const tx = (f: () => void) => this.ctx.storage.transactionSync(f);
      if (this.game() === "coc7") tx(() => void moveToIds(this.sql, this.cast()));
      else await moveStoryToIds(this.sql, this.cast(), (names) => this.areSpecies(names), tx);
      this.sql.exec("DELETE FROM meta WHERE key = 'people_error'");
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      console.error(`people_ids: ${why}`);
      setMeta(this.sql, "people_error", why.slice(0, 500));
    }
  }

  init(matchId: string, campaignId: string, title: string, scenarioId: string | null, game: GameId = DEFAULT_GAME): MatchInfo {
    const existing = getMeta(this.sql, "match_id");
    if (existing && existing !== matchId) throw new Error("MatchDO already bound to another match");
    if (existing && getMeta(this.sql, "campaign_id") !== campaignId) {
      throw new Error("MatchDO already bound to another campaign");
    }
    if (!existing) {
      this.ctx.storage.transactionSync(() => {
        setMeta(this.sql, "match_id", matchId);
        setMeta(this.sql, "campaign_id", campaignId);
        setMeta(this.sql, "title", title);
        setMeta(this.sql, "game", game);
        keepById(this.sql);
        if (scenarioId) setMeta(this.sql, "scenario_id", scenarioId);
        // Phase 5: two calls for every player message (Riccardo, 20/12/2026); the admin can change it.
        setMeta(this.sql, "plan_mode", "always");
        // Stable per match so the HF router keeps the same provider and prefix cache (plan 3).
        setMeta(this.sql, "hf_session_id", crypto.randomUUID());
        setMeta(this.sql, "created_at", new Date().toISOString());
      });
    }
    return this.info();
  }

  /**
   * Admin: which scenario this match plays (Riccardo, 20/12/2026). Only before the story starts: once a
   * turn stands, memory and plan are built on that scenario.
   */
  setScenario(scenarioId: string | null, title: string | null): MatchInfo {
    const played = this.sql.exec<{ n: number }>("SELECT count(*) AS n FROM turns WHERE status <> 'undone'").one().n;
    if (played) throw new Error("bad_request: la partita è già cominciata: lo scenario si sceglie prima del primo turno");
    if ((getMeta(this.sql, "scenario_id") ?? null) === scenarioId) return this.info();
    this.ctx.storage.transactionSync(() => {
      if (scenarioId) setMeta(this.sql, "scenario_id", scenarioId);
      else this.sql.exec("DELETE FROM meta WHERE key = 'scenario_id'");
      this.intro.forget(null); // agreed on another story
      // A plan or a preparation made for another scenario (or none) no longer applies.
      this.sql.exec("DELETE FROM master_plans");
      this.sql.exec("DELETE FROM session_preps");
      this.sql.exec("DELETE FROM meta WHERE key IN ('prep_pending', 'prep_error', 'prep_notes')");
      setWorld(this.sql, "scena.preparata", null, null, "prep");
      this.systemMessage(scenarioId ? `Scenario della partita: ${title ?? scenarioId}.` : "La partita non ha più uno scenario: il Master improvvisa sulle regole.", null);
    });
    return this.info();
  }

  /**
   * Admin: "Inizia la partita" (Riccardo, 20/12/2026). The Master opens with the scenario's first scene
   * and introduces the seated PCs, without making them act. Only with a scenario, before any turn.
   */
  startMatch(): { turn: TurnInfo | null } {
    this.requirePlayable();
    // Without a scenario the match is free play (Riccardo, 20/12/2026): the Master improvises the opening.
    if (this.sql.exec<{ n: number }>("SELECT count(*) AS n FROM turns WHERE status <> 'undone'").one().n) throw new Error("bad_request: la partita è già cominciata");
    const first = this.sql.exec<{ character_id: string }>("SELECT character_id FROM seats ORDER BY claimed_at LIMIT 1").toArray()[0];
    if (!first) throw new Error("bad_request: serve almeno un giocatore seduto al tavolo");
    if (this.runningTurn()) throw new Error("turn_in_progress: il Master sta già rispondendo");
    this.ctx.storage.transactionSync(() => {
      // Play by post (Riccardo, 20/12/2026): who is seated now is the party, online or not.
      this.sql.exec("INSERT OR IGNORE INTO party_pcs (character_id, added_at) SELECT character_id, claimed_at FROM seats");
      setMeta(this.sql, "chapter_ord", "0");
      this.startTurn("opening", first.character_id, null);
    });
    return { turn: this.turnStatus() };
  }

  /** Admin: deletes the match for good. The directory row goes first (index.ts), then everything here. */
  async destroy(): Promise<void> {
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  info(): MatchInfo {
    const id = getMeta(this.sql, "match_id");
    const campaignId = getMeta(this.sql, "campaign_id");
    if (!id || !campaignId) throw new Error("MatchDO not initialized");
    return {
      match_id: id,
      campaign_id: campaignId,
      title: getMeta(this.sql, "title") ?? "",
      scenario_id: getMeta(this.sql, "scenario_id"),
      plan_mode: getMeta(this.sql, "plan_mode") ?? "always",
      narrator_temperature: this.setting("narrator_temperature", NARRATOR.temperature),
      created_at: getMeta(this.sql, "created_at") ?? "",
      game: this.game(),
    };
  }

  private game(): GameId {
    return asGame(getMeta(this.sql, "game"));
  }

  /**
   * This file plays Cthulhu. A match of a game without its own engine yet must never reach these
   * prompts and rules, so whatever takes a seat or starts the Master stops here.
   */
  private requirePlayable() {
    const g = GAMES[this.game()];
    if (!g.playable) throw new Error(`game_not_ready: ${g.name} non si può ancora giocare: questa parte dell'app è in costruzione`);
  }

  /** The same check for async methods: one that throws before its first await is an unhandled rejection. */
  private async playableGame() {
    await null;
    this.requirePlayable();
  }

  /** Reads its own campaign through RPC. The target id comes only from this DO's storage. */
  async campaignInfo(): Promise<CampaignInfo> {
    return this.campaign().info();
  }

  private campaign() {
    const campaignId = getMeta(this.sql, "campaign_id");
    if (!campaignId) throw new Error("MatchDO not initialized");
    return campaignStub(this.env, campaignId);
  }

  /** Tests replace the dice. */
  rng: Rng = cryptoRng;
  /** Opening, closing and complication (10.5): not a game roll, so they never take the game's dice. */
  varietyRng: Rng = cryptoRng;

  // ======================= seats (7.6) =======================

  /** Characters playable in this match (its scenario's plus the campaign-wide ones) and who holds each. */
  async seats(keyHash: string | null) {
    const scenarioId = getMeta(this.sql, "scenario_id");
    const characters = await this.campaign().listCharacters({ scenario_id: scenarioId });
    const seats = new Map(this.sql.exec<SeatRow>("SELECT * FROM seats").toArray().map((r) => [r.character_id, r]));
    const npcs = new Set(this.partyNpcIds());
    const fallen = new Map(this.sql.exec<{ character_id: string; cause: string }>("SELECT character_id, cause FROM fallen").toArray().map((r) => [r.character_id, r.cause]));
    const entryRows = this.sql.exec<{ character_id: string; status: string; error: string | null }>("SELECT character_id, status, error FROM entries").toArray();
    const entries = new Map(entryRows.map((r) => [r.character_id, r.status]));
    const entryErrors = new Map(entryRows.map((r) => [r.character_id, r.error]));
    const pcs = new Set(this.partyPcIds());
    return {
      started: this.storyBegun(),
      talking: this.intro.talking(),
      new_character_used: keyHash ? this.sql.exec("SELECT 1 FROM entries WHERE player_key_hash = ?", keyHash).toArray().length > 0 : false,
      characters: characters.map((c) => {
        const seat = seats.get(c.id);
        return {
          id: c.id, name: c.name, concept: c.concept, color: c.color, verified: !!c.verified_at, party_npc: npcs.has(c.id), party_pc: pcs.has(c.id),
          fallen: fallen.get(c.id) ?? null, entry: entries.get(c.id) ?? null, entry_error: entryErrors.get(c.id) ?? null,
          seat: seat ? { display_name: seat.display_name, claimed_at: seat.claimed_at, mine: seat.player_key_hash === keyHash } : null,
          // Custom characters belong to who made them (Riccardo, 21/12/2026).
          owner: c.owner_hash ? (c.owner_hash === keyHash ? "mine" : "other") : null,
        };
      }),
      my_character_id: keyHash ? this.seatOf(keyHash)?.character_id ?? null : null,
    };
  }

  private seatOf(keyHash: string): SeatRow | undefined {
    return this.sql.exec<SeatRow>("SELECT * FROM seats WHERE player_key_hash = ?", keyHash).toArray()[0];
  }

  private async playable(characterId: string): Promise<PlayCharacter> {
    // RPC types cannot express SheetData (unknown values): the shape is PlayCharacter by construction.
    const c = (await this.campaign().characterForPlay(characterId)) as unknown as PlayCharacter | null;
    const scenarioId = getMeta(this.sql, "scenario_id");
    if (!c || (scenarioId && c.scenario_id && c.scenario_id !== scenarioId)) throw new Error("not_found: personaggio non disponibile in questa partita");
    return c;
  }

  /**
   * Takes a seat. 409 seat_taken if another browser holds it; 409 already_seated if this browser holds
   * another one and did not ask to switch. The checks run after the last await, in one synchronous block.
   */
  async claim(characterId: string, keyHash: string, displayName: string, switchSeat: boolean) {
    await this.playableGame();
    const c = await this.playable(characterId);
    const t = now();
    this.ctx.storage.transactionSync(() => {
      const holder = this.sql.exec<SeatRow>("SELECT * FROM seats WHERE character_id = ?", characterId).toArray()[0];
      if (holder && holder.player_key_hash !== keyHash) throw new Error(`seat_taken: ${c.name} è già di ${holder.display_name}`);
      if (c.owner_hash && c.owner_hash !== keyHash) throw new Error(`forbidden: ${c.name} è il personaggio di un altro giocatore`);
      if (this.partyNpcIds().includes(characterId)) throw new Error(`seat_taken: ${c.name} è un PNG del party, lo interpreta il Master`);
      // Once the story has begun the party is fixed: a player takes back a PC of the party, not a new one.
      if (this.storyBegun() && !this.partyPcIds().includes(characterId)) {
        throw new Error(`bad_request: la partita è già cominciata e ${c.name} non è nel party: puoi prendere solo un PG del party rimasto senza giocatore`);
      }
      const mine = this.seatOf(keyHash);
      if (mine && mine.character_id !== characterId) {
        if (!switchSeat) throw new Error("already_seated: hai già un personaggio in questa partita: conferma il cambio");
        this.sql.exec("DELETE FROM seats WHERE character_id = ?", mine.character_id);
        this.settlePending(mine.character_id);
      }
      this.sql.exec(
        `INSERT INTO seats (character_id, player_key_hash, display_name, claimed_at, last_seen_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(character_id) DO UPDATE SET display_name = excluded.display_name, last_seen_at = excluded.last_seen_at`,
        characterId, keyHash, displayName, t, t,
      );
      this.ensureState(c);
      setMeta(this.sql, `name:${c.id}`, c.name); // rounds group the PCs by their place, found by name
      if (!holder) this.systemMessage(`${displayName} gioca ${c.name}.`, c.id);
    });
    return this.seats(keyHash);
  }

  /** The player frees their own seat; the admin (keyHash null) frees any. */
  release(characterId: string, keyHash: string | null) {
    const seat = this.sql.exec<SeatRow>("SELECT * FROM seats WHERE character_id = ?", characterId).toArray()[0];
    if (!seat) return { released: false };
    this.requirePlayable();
    if (keyHash !== null && seat.player_key_hash !== keyHash) throw new Error("forbidden: puoi liberare solo il tuo posto");
    this.sql.exec("DELETE FROM seats WHERE character_id = ?", characterId);
    this.settlePending(characterId); // a roll left waiting keeps its result
    this.systemMessage(
      this.partyPcIds().includes(characterId)
        ? `${seat.display_name} lascia ${this.characterName(characterId) ?? "il personaggio"}: resta un PG del party, e il Master aspetta chi lo riprende.`
        : `${seat.display_name} lascia il personaggio.`,
      characterId,
    );
    return { released: true };
  }

  // ======================= party NPCs (Riccardo, 20/12/2026) =======================
  // Characters of the party that no player holds: the Master plays them. Any game has a party.

  /** The party's PCs since the start (play by post): they stay PCs while their players are away. */
  private partyPcIds(): string[] {
    return this.sql.exec<{ character_id: string }>("SELECT character_id FROM party_pcs ORDER BY added_at").toArray().map((r) => r.character_id);
  }

  /**
   * Every PC: the party's (held or not) and the seated ones, in order of arrival. A dead PC whose player
   * moved on is left out, as when the seats were the list.
   */
  private pcIds(): string[] {
    const seated = new Set(this.sql.exec<{ id: string }>("SELECT character_id AS id FROM seats").toArray().map((x) => x.id));
    const fallen = new Set(this.fallenIds());
    const npcs = new Set(this.partyNpcIds());
    return this.sql
      .exec<{ id: string }>(
        "SELECT character_id AS id, min(t) AS t FROM (SELECT character_id, added_at AS t FROM party_pcs UNION ALL SELECT character_id, claimed_at AS t FROM seats) GROUP BY character_id ORDER BY t",
      )
      .toArray().map((r) => r.id).filter((id) => !npcs.has(id) && (seated.has(id) || !fallen.has(id)));
  }

  private partyNpcIds(): string[] {
    return this.sql.exec<{ character_id: string }>("SELECT character_id FROM party_npcs ORDER BY added_at").toArray().map((r) => r.character_id);
  }

  private async partyNpcs(): Promise<PlayCharacter[]> {
    const out: PlayCharacter[] = [];
    const fallen = this.fallenIds();
    for (const id of this.partyNpcIds().filter((x) => !fallen.includes(x))) {
      try {
        out.push(await this.playable(id));
      } catch {
        /* a character no longer playable is left out */
      }
    }
    return out;
  }

  /** Admin: a free character joins the party as an NPC played by the Master, or leaves it. */
  async setPartyNpc(characterId: string, inParty: boolean) {
    await this.playableGame();
    const c = await this.playable(characterId);
    this.ctx.storage.transactionSync(() => {
      const isNpc = this.partyNpcIds().includes(c.id);
      if (inParty && !isNpc) {
        const seat = this.sql.exec<SeatRow>("SELECT * FROM seats WHERE character_id = ?", c.id).toArray()[0];
        if (seat) throw new Error(`seat_taken: ${c.name} è di ${seat.display_name}: prima va liberato il posto`);
        if (this.partyPcIds().includes(c.id)) throw new Error(`bad_request: ${c.name} è un PG del party: resta di un giocatore anche quando nessuno lo tiene`);
        this.sql.exec("INSERT INTO party_npcs (character_id, added_at) VALUES (?, ?)", c.id, now());
        this.ensureState(c);
        setMeta(this.sql, `name:${c.id}`, c.name);
        this.systemMessage(`${c.name} si unisce al party: lo interpreta il Master.`, c.id);
      } else if (!inParty && isNpc) {
        this.sql.exec("DELETE FROM party_npcs WHERE character_id = ?", c.id);
        this.systemMessage(`${c.name} lascia il party.`, c.id);
      }
    });
    return this.seats(null);
  }

  /** Admin: "always" (two calls for every message), "auto" (10.2.6) or "off" (single call). */
  setPlanMode(mode: string, narratorTemperature?: number) {
    if (!PLAN_MODES.includes(mode as PlanMode)) throw new Error("bad_request: plan_mode è always, auto oppure off");
    setMeta(this.sql, "plan_mode", mode);
    if (narratorTemperature !== undefined) {
      if (!(narratorTemperature >= 0.2 && narratorTemperature <= 1.2)) throw new Error("bad_request: la temperatura del narratore va da 0,2 a 1,2");
      setMeta(this.sql, "narrator_temperature", String(narratorTemperature));
    }
    return { plan_mode: mode, narrator_temperature: this.setting("narrator_temperature", NARRATOR.temperature) };
  }

  // ======================= the talk before playing (match/intro.ts) =======================

  private introHost(): IntroHost {
    return {
      sql: this.sql, tx: (f) => this.ctx.storage.transactionSync(f), llm: (role, version, system, user, o) => this.llm(role, version, system, user, o),
      enqueue: (kind, payload) => void this.jobs.enqueue(kind, payload),
      open: (who) => (this.isPokerole() ? this.story.canEnter(who) : !this.sql.exec("SELECT 1 FROM turns LIMIT 1").toArray().length || this.entering(who)),
      sources: (who, small) => (this.isPokerole() ? this.pkIntroSources(who, small) : this.introSources(who, small)),
      keep: { get: () => getMeta(this.sql, "intro_sheet"), put: (v) => setMeta(this.sql, "intro_sheet", v) },
      // A new character halfway: the arrival is written now, on what was agreed.
      settled: (who) => void (this.entering(who) && this.jobs.enqueue("character_entry", { character_id: who })),
    };
  }
  private isPokerole = () => getMeta(this.sql, "game") === "pokerole3";
  private entering(id: string): boolean {
    return this.sql.exec("SELECT 1 FROM entries WHERE character_id = ? AND status = 'pending'", id).toArray().length > 0;
  }

  /** The caller's talk with the Master; null for who has no character here. */
  introView(keyHash: string) {
    const seat = this.seatOf(keyHash);
    return { intro: seat ? this.intro.view(seat.character_id, keyHash) : null };
  }
  introDo(keyHash: string, act: IntroAct) {
    if (!this.isPokerole()) this.requirePlayable();
    const seat = this.seatOf(keyHash);
    if (!seat) throw new Error("character_required: prima scegli un personaggio");
    this.intro.act(seat.character_id, keyHash, act);
    return this.introView(keyHash);
  }

  /** The others at the table. What each agreed with the Master is theirs: only the check reads it. */
  private introOthers(who: string, others: { id: string; text: string }[]): { names: Block; starts: Block } {
    const them = others.filter((o) => o.id !== who);
    return {
      names: block("altri_personaggi", them.map((o) => `- ${o.text}`).join("\n")),
      starts: block("inizi_degli_altri", them.flatMap((o) => {
        const s = this.intro.start(o.id);
        return s ? [`- ${o.text}: ${startText(s, true)}`] : [];
      }).join("\n")),
    };
  }
  /** What was agreed with the players at the table, for who prepares or opens the story. */
  private startsText(secret: boolean): string {
    return this.pcIds().flatMap((id) => {
      const s = this.intro.start(id);
      return s ? [`- ${getMeta(this.sql, `name:${id}`) ?? id}: ${startText(s, secret)}`] : [];
    }).join("\n");
  }

  private async introSources(who: string, small: boolean): Promise<Sources> {
    const c = await this.playable(who);
    this.ensureState(c);
    const scenarioId = getMeta(this.sql, "scenario_id");
    const chapterOrd = this.currentChapterOrd(this.prepNow());
    let scenario: Block[] = [block("scenario", "Non c'è uno scenario: la storia nasce al tavolo.")];
    if (scenarioId) {
      try {
        scenario = ((await this.campaign().prepScenario(scenarioId, { chapterOrd, budget: small ? LONG_BUDGET.fallbackScenario : LONG_BUDGET.scenario })) as unknown as { blocks: Block[] }).blocks;
      } catch {
        // Not loaded in full: what the turn planner sees.
        scenario = ((await this.campaign().gameContext(scenarioId, { purpose: "plan", query: "", chapterOrd })) as unknown as { stable: Block[] }).stable;
      }
    }
    const others: { id: string; text: string }[] = [];
    for (const id of [...this.pcIds(), ...this.partyNpcIds()].filter((x) => x !== who)) {
      const o = await this.playable(id).catch(() => null);
      if (o) others.push({ id, text: `${o.name}${o.concept ? `, ${o.concept}` : ""}${this.partyNpcIds().includes(id) ? " (lo interpreta il Master)" : ""}` });
    }
    const sheet = renderSheet(c.template, c.data, this.loadState(c.id), { mode: "full", name: c.name, concept: c.concept, verified: c.verified });
    const pn = this.prepNow();
    const begun = this.storyBegun();
    const { names, starts } = this.introOthers(who, others);
    return {
      begun, starts, known: `${sheet}\n${others.map((o) => o.text).join("\n")}`,
      about: [block("gioco", "Il Richiamo di Cthulhu, 7ª edizione"), block("personaggio", sheet), names],
      scenario: [
        ...scenario, block("storia_fin_qui", begun ? [
          this.sql.exec<{ text: string }>("SELECT text FROM summaries WHERE kind = 'synopsis' ORDER BY to_turn DESC LIMIT 1").toArray()[0]?.text ?? "",
          pn ? `Scena in corso: ${pn.scene.titolo}: ${pn.scene.cosa_succede}` : "",
          this.sql.exec<{ character_id: string; cause: string }>("SELECT character_id, cause FROM fallen").toArray().map((f) => `${getMeta(this.sql, `name:${f.character_id}`) ?? f.character_id} è morto: ${f.cause}`).join("\n"),
          "Ultimi messaggi:", this.recentLines(null, 2_500),
        ].filter(Boolean).join("\n") : ""),
      ],
    };
  }

  private async pkIntroSources(who: string, small: boolean): Promise<Sources> {
    const chosen = this.pkAdventure();
    // Before the story begins the script is still in the game's adventure.
    const a = !this.story.begun() && chosen ? await this.campaign().pkAdventure(chosen.id) : null;
    const s = await this.story.introSources(who, a ? { notes: a.notes, script: a.script } : null, small);
    const { names, starts } = this.introOthers(who, s.others);
    return { ...s, starts, known: `${chosen?.intro ?? ""}\n${s.known}`, about: [block("gioco", "Pokérole: il mondo dei Pokémon"), block("presentazione", chosen?.intro ?? ""), ...s.about, names] };
  }

  // ======================= a PC dies (Riccardo, 20/12/2026) =======================

  private fallenIds(): string[] {
    return this.sql.exec<{ character_id: string }>("SELECT character_id FROM fallen").toArray().map((r) => r.character_id);
  }

  /** Undo: what Phase 5 tables keep besides undoTurnRows. */
  private undoExtras(turnId: number) {
    undoRelations(this.sql, turnId);
    this.sql.exec("DELETE FROM fallen WHERE turn_id = ?", turnId);
    this.sql.exec("DELETE FROM shown_images WHERE turn_id = ?", turnId);
    this.undoGod(turnId);
    // After a rebuild of the memory there is no history to take the beats of this turn back from.
    const wove = loadWorld(this.sql)[WOVEN_KEY] as Woven | undefined;
    if (wove?.steps?.some((s) => s.turn === turnId)) setWorld(this.sql, WOVEN_KEY, { ...wove, steps: wove.steps.filter((s) => s.turn !== turnId) }, null, "plan");
    // Scenes and threads prepared knowing this turn go with it: those of before hold again.
    if (this.sql.exec("DELETE FROM session_preps WHERE based_on_turn >= ? AND version > (SELECT min(version) FROM session_preps) RETURNING version", turnId).toArray().length) {
      setWorld(this.sql, "scena.preparata", null, null, "prep");
      setWorld(this.sql, "scena.fuori_piano", null, null, "prep");
    }
    // Last: who was born in this turn goes only if nothing speaks of them any more.
    undoTurnPeople(this.sql, turnId);
  }

  /**
   * The player of a dead PC chooses: "spectator" (frees the seat and watches), "npc" (takes a party NPC,
   * which leaves the Master) or "new" (a free character, once per player per match, with an entry context).
   */
  async fallenChoice(keyHash: string, choice: "spectator" | "npc" | "new", characterId: string | null, talk = false) {
    const seat = this.seatOf(keyHash);
    if (!seat) throw new Error("character_required: non hai un personaggio in questa partita");
    if (!this.fallenIds().includes(seat.character_id)) throw new Error("bad_request: il tuo personaggio è vivo");
    const dead = await this.playable(seat.character_id);
    if (choice === "spectator") {
      this.sql.exec("DELETE FROM seats WHERE character_id = ?", seat.character_id);
      this.systemMessage(`${seat.display_name} resta a guardare: ${dead.name} non c'è più.`, null);
      return this.seats(keyHash);
    }
    if (!characterId) throw new Error("bad_request: scegli un personaggio");
    const c = await this.playable(characterId);
    this.ctx.storage.transactionSync(() => {
      if (this.fallenIds().includes(c.id)) throw new Error(`bad_request: ${c.name} è morto`);
      const holder = this.sql.exec<SeatRow>("SELECT * FROM seats WHERE character_id = ?", c.id).toArray()[0];
      if (holder) throw new Error(`seat_taken: ${c.name} è già di ${holder.display_name}`);
      const isNpc = this.partyNpcIds().includes(c.id);
      if (choice === "npc" && !isNpc) throw new Error(`bad_request: ${c.name} non è un PNG del party`);
      if (choice === "new") {
        if (isNpc) throw new Error(`bad_request: ${c.name} è un PNG del party: scegli «prendi un PNG»`);
        if (this.sql.exec("SELECT 1 FROM entries WHERE player_key_hash = ?", keyHash).toArray().length) {
          throw new Error("bad_request: un nuovo personaggio a metà storia si può usare una volta sola per partita");
        }
        this.sql.exec("INSERT INTO entries (character_id, player_key_hash, status, created_at) VALUES (?, ?, 'pending', ?)", c.id, keyHash, now());
      }
      this.sql.exec("DELETE FROM party_npcs WHERE character_id = ?", c.id);
      this.sql.exec("DELETE FROM seats WHERE character_id = ?", seat.character_id);
      this.sql.exec("INSERT OR IGNORE INTO party_pcs (character_id, added_at) VALUES (?, ?)", c.id, now());
      this.sql.exec(
        "INSERT INTO seats (character_id, player_key_hash, display_name, claimed_at, last_seen_at) VALUES (?, ?, ?, ?, ?)",
        c.id, keyHash, seat.display_name, now(), now(),
      );
      this.ensureState(c);
      setMeta(this.sql, `name:${c.id}`, c.name);
      this.systemMessage(
        choice === "npc" ? `${seat.display_name} ora gioca ${c.name}, che finora interpretava il Master.` : `${seat.display_name} entrerà nella storia con ${c.name}: il Master prepara il suo arrivo.`,
        c.id,
      );
    });
    // With `talk` the player and the Master first decide how they come in: the arrival is written after that.
    if (choice === "new" && talk) this.intro.act(c.id, keyHash, { do: "open" });
    else if (choice === "new") await this.jobs.enqueue("character_entry", { character_id: c.id });
    return this.seats(keyHash);
  }

  /** Admin: a death the archivist missed (not tied to a turn: undo does not take it back). */
  async markFallen(characterId: string, cause: string) {
    const c = await this.playable(characterId);
    if (this.fallenIds().includes(c.id)) throw new Error(`bad_request: ${c.name} è già morto`);
    this.sql.exec("INSERT INTO fallen (character_id, turn_id, cause, created_at) VALUES (?, NULL, ?, ?)", c.id, cause, now());
    setMeta(this.sql, `name:${c.id}`, c.name);
    this.systemMessage(`${c.name} è morto: ${cause}.`, c.id);
    return { fallen: c.id };
  }

  /** Admin: a death recorded by mistake is taken back. */
  revive(characterId: string) {
    const n = this.sql.exec("DELETE FROM fallen WHERE character_id = ? RETURNING character_id", characterId).toArray().length;
    if (!n) throw new Error("not_found: questo personaggio non è morto");
    this.systemMessage(`${getMeta(this.sql, `name:${characterId}`) ?? "Il personaggio"} torna in gioco (correzione dell'admin).`, characterId);
    return { revived: characterId };
  }

  /** The entry contexts of the seated characters who joined halfway: the Master keeps them in mind. */
  private entryLines(ids: string[]): string {
    return this.sql
      .exec<{ character_id: string; context_json: string }>("SELECT character_id, context_json FROM entries WHERE status = 'done' AND context_json IS NOT NULL")
      .toArray()
      .filter((e) => ids.includes(e.character_id))
      .map((e) => {
        const j = JSON.parse(e.context_json) as { come_arriva?: string; legame?: string; sa?: string[]; non_sa?: string[] };
        const name = getMeta(this.sql, `name:${e.character_id}`) ?? e.character_id;
        return [`${name} è entrato a metà storia. Come arriva: ${j.come_arriva ?? "—"}`, j.legame ? `  Legame: ${j.legame}` : "",
          j.sa?.length ? `  Sa: ${j.sa.join("; ")}` : "", j.non_sa?.length ? `  Non sa ancora: ${j.non_sa.join("; ")}` : ""].filter(Boolean).join("\n");
      })
      .join("\n");
  }

  /** The entry call: how the new character reaches the scene, what they know and do not. Never throws. */
  private async runEntry(characterId: string): Promise<void> {
    const row = this.sql.exec<{ status: string }>("SELECT status FROM entries WHERE character_id = ?", characterId).toArray()[0];
    if (!row || row.status !== "pending") return;
    try {
      const c = await this.playable(characterId);
      this.ensureState(c);
      const world = loadWorld(this.sql);
      const party = [
        ...this.pcIds().map((id) => getMeta(this.sql, `name:${id}`) ?? id),
        ...(await this.partyNpcs()).map((n) => n.name),
      ].map((name) => ({ name, npc: false }));
      const pn = this.prepNow();
      const synopsis = this.sql.exec<{ text: string }>("SELECT text FROM summaries WHERE kind = 'synopsis' ORDER BY to_turn DESC LIMIT 1").toArray()[0]?.text ?? "";
      const user = render([
        block("ingresso_concordato", ((s) => (s ? startText(s, true) : ""))(this.intro.start(c.id))),
        block("nuovo_pg", renderSheet(c.template, c.data, this.loadState(c.id), { mode: "short", name: c.name, concept: c.concept, verified: c.verified })),
        block("sinossi", synopsis),
        block("scena_in_corso", pn ? `${pn.scene.titolo}: ${pn.scene.cosa_succede}` : ""),
        block("presenze", renderPresence(world, party, null).text),
        block("caduti", this.sql.exec<{ character_id: string; cause: string }>("SELECT character_id, cause FROM fallen").toArray()
          .map((f) => `${getMeta(this.sql, `name:${f.character_id}`) ?? f.character_id}: ${f.cause}`).join("\n")),
        block("recenti", this.recentLines(null, 2500)),
      ]);
      // 2500 tokens: with 1200 the reasoning used them all and the answer came back empty (live test, 20/12/2026).
      let j: { arrivo?: unknown; luogo?: unknown; momento?: unknown } | null = null;
      let lastErr: unknown = null;
      for (let attempt = 0; attempt < 2 && !j; attempt++) {
        try {
          const raw = await this.llm("entry", `${MASTER_V4.version}+${ENTRY_V1.version}`, MASTER_V4.text, `${user}\n\n${ENTRY_V1.text}`, {
            maxTokens: 2500, temperature: 0.7, json: true, reasoning: "low",
          });
          const parsed = extractJson(raw) as { arrivo?: unknown; luogo?: unknown; momento?: unknown };
          if (typeof parsed?.arrivo !== "string" || parsed.arrivo.trim().length < 20) throw new Error("manca il racconto dell'arrivo");
          j = parsed;
        } catch (err) {
          lastErr = err;
        }
      }
      if (!j) throw lastErr ?? new Error("ingresso non riuscito");
      this.ctx.storage.transactionSync(() => {
        this.sql.exec("UPDATE entries SET status = 'done', context_json = ?, error = NULL WHERE character_id = ?", JSON.stringify(j), characterId);
        if (typeof j.luogo === "string" && j.luogo) {
          this.setPlaced(positionKey(c.name), { chi: c.name, luogo: j.luogo, momento: typeof j.momento === "string" ? j.momento : "" }, null, "prep");
        }
        this.sql.exec(
          "INSERT INTO messages (role, character_id, display_name, content, created_at, meta_json) VALUES ('master', ?, 'Master', ?, ?, ?)",
          c.id, (j.arrivo as string).trim(), now(), JSON.stringify({ entry: c.id, ...((k) => (k ? { clock: { iso: k.ora, text: sayTime(k.ora), passed: "" } } : {}))(readClock(loadWorld(this.sql))) }),
        );
      });
    } catch (err) {
      this.sql.exec("UPDATE entries SET status = 'failed', error = ? WHERE character_id = ?", String(err instanceof Error ? err.message : err).slice(0, 300), characterId);
      // The player is not left blocked: the Master can still introduce them in the next turn.
      this.systemMessage(`L'ingresso di ${getMeta(this.sql, `name:${characterId}`) ?? "il nuovo personaggio"} non è stato preparato: il Master lo introdurrà al prossimo turno.`, characterId);
    }
  }

  // ======================= handouts and maps shown (16.8 point 4) =======================

  /**
   * The Master's labels → the scenario's showable images (approved, for the players), not shown yet.
   * Case, «», a missing "Handout:" and the "#" are forgiven: "Darkness 1" finds "Handout: Darkness 1".
   */
  private async resolveShows(labels: string[]): Promise<ShownImage[]> {
    const scenarioId = getMeta(this.sql, "scenario_id");
    if (!labels.length || !scenarioId) return [];
    const all = await this.campaign().showableImages(scenarioId, null);
    const norm = (x: string) => x.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\bhandout\b|[#:«»"'().,]/g, " ").replace(/\s+/g, " ").trim();
    const shown = new Set(this.sql.exec<{ image_id: string }>("SELECT image_id FROM shown_images").toArray().map((r) => r.image_id));
    const out: ShownImage[] = [];
    for (const l of labels) {
      const img = all.find((i) => norm(i.label) === norm(l));
      if (!img) {
        console.warn("mostra: etichetta sconosciuta", l);
        continue;
      }
      if (shown.has(img.id) || out.some((o) => o.id === img.id)) continue;
      // The text printed in the handout (the crop's caption), so the Master never contradicts it.
      const text = img.category === "handout" && img.text ? img.text.replace(/^(HANDOUTS?|COLLECTED HANDOUTS|s h o o t i n g d e e p o n e s)\s+/gi, "").replace(/\s+/g, " ").trim().slice(0, 1500) : null;
      out.push({ id: img.id, label: img.label, description: text || img.description, category: img.category });
    }
    return out;
  }

  /** Inside the turn's transaction: the row the image route checks, and the chat card. */
  private recordShown(img: ShownImage, turnId: number | null) {
    this.sql.exec(
      "INSERT OR REPLACE INTO shown_images (image_id, label, description, turn_id, shown_at) VALUES (?, ?, ?, ?, ?)",
      img.id, img.label, img.description, turnId, now(),
    );
    this.systemEvent(`Il Master mostra: ${img.label}.`, null, { kind: "image", image_id: img.id, label: img.label, category: img.category }, turnId);
  }

  /** For the Master's context: what the players have in hand, with its text (the last 4). */
  private shownLines(): string {
    return this.sql
      .exec<{ label: string; description: string | null }>("SELECT label, description FROM shown_images ORDER BY shown_at DESC LIMIT 4")
      .toArray()
      .map((r) => `- «${r.label}»${r.description ? `: ${r.description.slice(0, 700)}` : ""}`)
      .join("\n");
  }

  /** A player may download an image only once it was shown in this match. */
  isShown(imageId: string): boolean {
    return this.sql.exec("SELECT 1 FROM shown_images WHERE image_id = ?", imageId).toArray().length > 0;
  }

  // ======================= push notifications =======================

  /**
   * After the Master's answer (Riccardo, 21/12/2026): every seated player gets a notification; the PC
   * whose turn it is in a fight or a chase gets «Tocca a te», and who is asked a roll is told so. The
   * page that is open on this match does not show it (the service worker checks). Never blocks the turn.
   */
  private pushAfterMaster(text: string, rollFor: string[], attacked: { id: string; attacker: string }[] = []): void {
    if (!pushConfigured(this.env)) return;
    void this.armReminder(true);
    const seats = this.sql.exec<{ character_id: string; player_key_hash: string }>("SELECT character_id, player_key_hash FROM seats").toArray();
    if (!seats.length) return;
    const world = loadWorld(this.sql);
    let waiting: { nome: string; fase: string } | null = null;
    const cs = world[COMBAT_KEY] as CombatState | undefined;
    const ch = world[CHASE_KEY] as ChaseState | undefined;
    if (cs) {
      const w = waitingPc(cs, this.combatOut(world));
      if (w) waiting = { nome: w.nome, fase: `combattimento, round ${cs.round}` };
    } else if (ch?.fase === "in_corso") {
      const w = waitingPc(ch, this.chaseOut(world));
      if (w) waiting = { nome: w.nome, fase: `inseguimento, round ${ch.round}` };
    }
    const matchId = getMeta(this.sql, "match_id") ?? "";
    const title = getMeta(this.sql, "title") ?? "Partita";
    const short = text.replace(/\s+/g, " ").trim();
    const body = short.length > 170 ? `${short.slice(0, 168)}…` : short;
    const sends = seats.map((seat) => {
      const name = this.characterName(seat.character_id) ?? "";
      const mine = !!waiting && !!name && sameName(waiting.nome, name);
      const roll = rollFor.includes(seat.character_id);
      const hit = attacked.find((a) => a.id === seat.character_id);
      const payload: PushPayload = {
        title: hit ? `${hit.attacker} attacca ${name}: come reagisci?` : mine ? `Tocca a te, ${name}` : roll ? `Il Master chiede un tiro a ${name}` : `Il Master ha risposto · ${title}`,
        body: mine ? `${title}, ${waiting!.fase}. ${body}` : body,
        url: `#/match/${matchId}`,
        tag: `match-${matchId}`,
      };
      return { hash: seat.player_key_hash, payload };
    });
    this.ctx.waitUntil(this.sendPushes(sends).catch((err) => console.warn("push", err)));
  }

  /** Pokérole, a battle fought together: the choice has passed to someone who may not be looking. */
  private pushBattleTurn(trainerId: string, round: number): void {
    if (!pushConfigured(this.env)) return;
    const seat = this.sql.exec<{ player_key_hash: string }>("SELECT player_key_hash FROM seats WHERE character_id = ?", trainerId).toArray()[0];
    if (!seat) return;
    const matchId = getMeta(this.sql, "match_id") ?? "";
    const payload: PushPayload = { title: `Tocca a te, ${this.characterName(trainerId) ?? ""}`, body: `${getMeta(this.sql, "title") ?? "Partita"}, lotta, round ${round}.`, url: `#/match/${matchId}`, tag: `match-${matchId}` };
    this.ctx.waitUntil(this.sendPushes([{ hash: seat.player_key_hash, payload }]).catch((err) => console.warn("push", err)));
  }

  // ---------- the daily reminder (Riccardo, 23/12/2026) ----------
  // Its time is in meta ("remind_at"), next to the job queue on the same alarm: the alarm is only ever moved
  // earlier, and set again after it fires.

  /** 24 hours from now; `restart` when the Master has answered, otherwise only if no reminder is set. */
  private async armReminder(restart: boolean): Promise<void> {
    if (!pushConfigured(this.env)) return;
    if (restart || !getMeta(this.sql, "remind_at")) setMeta(this.sql, "remind_at", String(dayTime(Date.now() + REMIND_EVERY_MS)));
    if (restart) setMeta(this.sql, "remind_count", "0");
    await this.scheduleReminder();
  }

  private async scheduleReminder(): Promise<void> {
    if (!Number(getMeta(this.sql, "remind_at") || 0)) return;
    const current = await this.ctx.storage.getAlarm();
    // Read again after the await: a job queued meanwhile (a turn of the Master) shares this alarm and must not
    // be pushed a day away.
    const job = this.sql.exec<{ t: string }>("SELECT run_after AS t FROM jobs WHERE status = 'queued' ORDER BY run_after LIMIT 1").toArray()[0]?.t;
    const at = Math.min(Number(getMeta(this.sql, "remind_at") || Infinity), job ? Date.parse(job) : Infinity);
    if (Number.isFinite(at) && (current === null || current > at)) await this.ctx.storage.setAlarm(Math.max(at, Date.now()));
  }

  /** The seated PCs the story waits for: the turn in a fight or a chase, the open rolls and reactions, the round. */
  private awaitedPcIds(): string[] {
    if (this.game() === "pokerole3") return this.story.awaited();
    if (!this.storyBegun() || this.runningTurn()) return [];
    const world = loadWorld(this.sql);
    const active = this.activePcIds();
    const out = new Set<string>();
    if (this.gathering()) {
      const parties = this.parties(world);
      const word = this.withWord(parties);
      for (const g of parties) {
        const r = this.roundOf(g);
        // The dice already asked are awaited in any case.
        if (word.includes(g) || r.asked) for (const id of r.waiting) out.add(id);
      }
    } else {
      const cs = world[COMBAT_KEY] as CombatState | undefined;
      const ch = world[CHASE_KEY] as ChaseState | undefined;
      const w = cs ? waitingPc(cs, this.combatOut(world)) : ch?.fase === "in_corso" ? waitingPc(ch, this.chaseOut(world)) : undefined;
      const meta = this.sql.exec<{ meta_json: string | null }>("SELECT meta_json FROM messages WHERE id = ?", this.lastMasterId()).toArray()[0]?.meta_json;
      const reactions = (meta ? (JSON.parse(meta) as { reaction_requests?: ReactionRequest[] }).reaction_requests : undefined) ?? [];
      for (const id of active) {
        if ((w && sameName(w.nome, this.characterName(id) ?? "")) || this.openRollRequests(id).length || reactions.some((r) => r.character_id === id && !r.done)) out.add(id);
      }
    }
    return [...out];
  }

  private async remindIfDue(): Promise<void> {
    const at = Number(getMeta(this.sql, "remind_at") || 0);
    if (!at) return;
    const t = Date.now();
    if (t < at) return this.scheduleReminder();
    if (dayTime(t) !== t) {
      setMeta(this.sql, "remind_at", String(dayTime(t)));
      return this.scheduleReminder();
    }
    const count = Number(getMeta(this.sql, "remind_count") || 0);
    const awaited = this.awaitedPcIds();
    // Set before sending: a push that fails is not sent twice.
    setMeta(this.sql, "remind_at", count + 1 < REMIND_MAX ? String(dayTime(t + REMIND_EVERY_MS)) : "");
    setMeta(this.sql, "remind_count", String(count + 1));
    await this.scheduleReminder();
    if (!awaited.length) return;
    const matchId = getMeta(this.sql, "match_id") ?? "";
    const title = getMeta(this.sql, "title") ?? "Partita";
    const sends = this.sql.exec<{ character_id: string; player_key_hash: string }>("SELECT character_id, player_key_hash FROM seats").toArray()
      .filter((s) => awaited.includes(s.character_id))
      .map((s) => ({
        hash: s.player_key_hash,
        payload: {
          title: `${title}: la storia aspetta te`,
          body: this.openRollRequests(s.character_id).length
            ? `${this.characterName(s.character_id) ?? "Il tuo personaggio"} ha un tiro da fare.`
            : `Che cosa fa ${this.characterName(s.character_id) ?? "il tuo personaggio"}? Bastano due righe.`,
          url: `#/match/${matchId}`,
          tag: `match-${matchId}`,
        },
      }));
    await this.sendPushes(sends).catch((err) => console.warn("push", err));
  }

  private async sendPushes(sends: { hash: string; payload: PushPayload }[]): Promise<void> {
    const dir = directory(this.env);
    const subs = await dir.pushSubs(sends.map((x) => x.hash));
    await Promise.all(subs.map(async (sub) => {
      const payload = sends.find((x) => x.hash === sub.player_hash)!.payload;
      try {
        if ((await sendPush(this.env, sub, payload)) === "gone") await dir.removePushSub(sub.endpoint);
      } catch (err) {
        console.warn("push", sub.endpoint.slice(0, 40), err);
      }
    }));
  }

  // ======================= messages and /roll =======================

  /**
   * A system message with data for the match page (Riccardo, 20/12/2026: combat messages as cards):
   * damage, HP, defense, miss, maneuver, combat start, round and end.
   */
  private systemEvent(content: string, characterId: string | null, event: Record<string, unknown>, turnId: number | null): MessageRow {
    const created = now();
    const id = this.sql
      .exec<{ id: number }>(
        "INSERT INTO messages (turn_id, role, character_id, display_name, content, created_at, meta_json) VALUES (?, 'system', ?, 'Master', ?, ?, ?) RETURNING id",
        turnId, characterId, content, created, JSON.stringify({ event }),
      )
      .one().id;
    return { id, turn_id: turnId, role: "system", character_id: characterId, display_name: "Master", content, created_at: created };
  }

  /**
   * A value of a PC that changes, as a card (Riccardo, 20/12/2026): Sanity, magic points, Luck and the
   * other numbers. A loss of 5 or more Sanity at once, or Sanity at 0, is flagged for the page.
   */
  private statEvent(c: PlayCharacter, key: string, prev: unknown, next: unknown, why: string, text: string, turnId: number | null, dice?: string) {
    const label = fieldByPath(c.template, key)?.label ?? key;
    const k = `${key} ${label}`.toLowerCase();
    const what = /\bsan\b|sanit/.test(k) ? "san" : /\bpm\b|\bmp\b|magia|magic/.test(k) ? "mp" : /fortuna|luck/.test(k) ? "luck" : "other";
    if (typeof prev !== "number" || typeof next !== "number") {
      const msg = this.systemMessage(text, c.id);
      if (turnId !== null) this.sql.exec("UPDATE messages SET turn_id = ? WHERE id = ?", turnId, msg.id);
      return;
    }
    const lost = prev - next;
    this.systemEvent(text, c.id, {
      kind: "stat", what, who: c.name, label, from: prev, to: next, why, ...(dice ? { dice } : {}),
      ...(what === "san" ? { max: 99, insanity: next <= 0 ? "permanent" : lost >= 5 ? "check" : null } : {}),
    }, turnId);
  }

  private systemMessage(content: string, characterId: string | null, displayName: string | null = null): MessageRow {
    const created = now();
    const id = this.sql
      .exec<{ id: number }>(
        "INSERT INTO messages (role, character_id, display_name, content, created_at) VALUES ('system', ?, ?, ?, ?) RETURNING id",
        characterId, displayName, content, created,
      )
      .one().id;
    return { id, turn_id: null, role: "system", character_id: characterId, display_name: displayName, content, created_at: created };
  }

  /**
   * A player's message. Without a seat: 403 character_required. The author is always the seat's
   * character, never a field of the request. Narrative turns (the Master's reply) arrive in Phase 4.
   */
  postMessage(keyHash: string, content: string, mode: "narrative" | "oog" | "pass" = "narrative"): Promise<{ messages: MessageRow[]; turn?: TurnInfo | null }> {
    // Checks synchronously: an async method that throws before its first await is reported by
    // workerd as an unhandled rejection.
    const seat = this.seatOf(keyHash);
    if (!seat) throw new Error("character_required: scegli un personaggio prima di scrivere");
    this.requirePlayable();
    // Synchronous 409 before any await (an async throw before the first await is an unhandled rejection).
    if (!/^\/(?:roll|tira)\b/i.test(content.trim()) && mode === "narrative" && this.runningTurn()) {
      throw new Error("turn_in_progress: il Master sta rispondendo, aspetta il suo turno");
    }
    // The Master asks for the rolls (Riccardo, 20/12/2026): checked here, before any await.
    if (mode === "pass") {
      if (this.runningTurn()) throw new Error("turn_in_progress: il Master sta rispondendo, aspetta il suo turno");
      if (!this.storyBegun()) throw new Error("bad_request: la storia non è ancora cominciata");
    }
    if (mode !== "pass" && /^\/(?:roll|tira)\b/i.test(content.trim()) && this.storyBegun() && !this.openRollRequest(seat.character_id)) {
      throw new Error("roll_not_requested: il Master non ti ha chiesto un tiro. Scrivi cosa fa il tuo personaggio: è il Master a chiedere i tiri.");
    }
    return this.postSeated(seat, content, mode);
  }

  private async postSeated(seat: SeatRow, content: string, mode0: "narrative" | "oog" | "pass"): Promise<{ messages: MessageRow[]; turn?: TurnInfo | null }> {
    this.sql.exec("UPDATE seats SET last_seen_at = ? WHERE character_id = ?", now(), seat.character_id);
    // "Non faccio nulla" (Riccardo, 20/12/2026): a declaration like any other, that says the PC does nothing.
    const pass = mode0 === "pass";
    const mode: "narrative" | "oog" = pass ? "narrative" : mode0;
    const text = pass ? `${this.characterName(seat.character_id) ?? seat.display_name} non fa nulla.` : content.trim();
    const roll = pass ? null : /^\/(?:roll|tira)\b\s*(.*)$/is.exec(text);
    if (roll && this.fallenIds().includes(seat.character_id)) throw new Error("character_dead: il tuo personaggio è morto");
    if (roll) {
      // The Master asks for the rolls (Riccardo, 20/12/2026): once the story has begun, a player rolls only
      // what the Master's last message asked of their PC, once.
      let open = this.openRollRequest(seat.character_id);
      if (open && this.storyBegun()) {
        const c = await this.playable(seat.character_id);
        const all = this.openRollRequests(seat.character_id);
        open = all.find((r) => this.sameRoll(c, r.args, roll[1]!)) ?? null;
        if (!open) {
          throw new Error(`roll_not_requested: il Master ti ha chiesto ${all.map((r) => r.args).join(" o ")}, non ${roll[1]!.replace(/#.*$/, "").trim()}. Tira quello che ti ha chiesto.`);
        }
      }
      // What the roll was for goes with the result, typed by hand too (Riccardo, 22/12/2026).
      const given = roll[1]!.trim();
      const msg = await this.roll(seat, open?.purpose && !given.includes("#") ? `${given} # ${open.purpose}` : given);
      if (open) this.closeRollRequest(open);
      return { messages: [msg], turn: this.turnStatus() };
    }
    const c = await this.playable(seat.character_id);
    // A dead PC no longer acts in the story (out of game is still open); a new one waits for its entry.
    if (mode === "narrative" && this.fallenIds().includes(c.id)) throw new Error(`character_dead: ${c.name} è morto: scegli se guardare, prendere un PNG del party o entrare con un nuovo personaggio`);
    // Combat turns (Riccardo, 20/12/2026): in a fight only the PC whose turn it is acts in the story.
    if (mode === "narrative") {
      const world = loadWorld(this.sql);
      const cs = world[COMBAT_KEY] as CombatState | undefined;
      if (cs && cs.ordine.some((x) => x.tipo === "pg" && sameName(x.nome, c.name))) {
        const w = waitingPc(cs, this.combatOut(world));
        if (w && !sameName(w.nome, c.name)) throw new Error(`not_your_turn: combattimento, round ${cs.round}: tocca a ${w.nome}. Puoi scrivere fuori gioco.`);
      }
      const ch = world[CHASE_KEY] as ChaseState | undefined;
      if (!cs && ch?.fase === "in_corso" && ch.ordine.some((x) => x.tipo === "pg" && sameName(x.nome, c.name))) {
        const w = waitingPc(ch, this.chaseOut(world));
        if (w && !sameName(w.nome, c.name)) throw new Error(`not_your_turn: inseguimento, round ${ch.round}: tocca a ${w.nome}. Puoi scrivere fuori gioco.`);
      }
    }
    const taken = mode === "narrative" ? this.busyNow(c.id) : undefined;
    if (taken) throw new Error(`not_your_turn: ${c.name} ha ancora da fare (${taken.what || "un'attività lunga"}) fino a ${sayTime(taken.until)}. Se vuoi, puoi smettere prima.`);
    const stage = mode === "narrative" ? this.offStage(c.id) : null;
    if (stage) throw new Error(`not_your_turn: adesso è in scena l'altro gruppo (${stage.join(", ")}). Puoi scrivere fuori gioco.`);
    if (mode === "narrative" && this.sql.exec("SELECT 1 FROM entries WHERE character_id = ? AND status = 'pending'", c.id).toArray().length) {
      throw new Error("entry_pending: il Master sta preparando il tuo ingresso nella storia");
    }
    // From here on synchronous: lock check, message and turn in one block (10.1, 10.2 point 2).
    const created = now();
    setMeta(this.sql, `name:${c.id}`, c.name);
    if (mode === "oog") {
      // 10.3: out of game takes no lock and writes no memory; the answer arrives from a job.
      const id = this.sql
        .exec<{ id: number }>(
          "INSERT INTO messages (role, character_id, display_name, content, created_at) VALUES ('oog_question', ?, ?, ?, ?) RETURNING id",
          c.id, c.name, text, created,
        )
        .one().id;
      void this.jobs.enqueue("oog_answer", { message_id: id });
      return { messages: [{ id, turn_id: null, role: "oog_question", character_id: c.id, display_name: c.name, content: text, created_at: created }] };
    }
    let turn: TurnRow | null = null;
    let id = 0;
    // The answer to how long something takes (busy.ts): yes, no, or something else to do instead.
    const ask = mode === "narrative" ? this.asks().find((a) => a.asks.some((x) => x.id === c.id && !x.yes)) : undefined;
    const answer = ask && !pass ? readAnswer(text) : null;
    const meta = pass ? { pass: true } : answer === true ? { long: true } : null;
    // A new session of play after hours of silence: the Master prepares again (in the background).
    const lastAt = this.sql.exec<{ t: string | null }>("SELECT max(created_at) AS t FROM messages WHERE role IN ('player','master')").one().t;
    const newSession = !!lastAt && Date.now() - Date.parse(lastAt) > SESSION_GAP_MS;
    this.ctx.storage.transactionSync(() => {
      if (this.runningTurn()) throw new Error("turn_in_progress: il Master sta rispondendo, aspetta il suo turno");
      if (ask && answer !== true) this.dropAsk(ask, c.id);
      id = this.sql
        .exec<{ id: number }>(
          "INSERT INTO messages (role, character_id, display_name, content, created_at, meta_json) VALUES ('player', ?, ?, ?, ?, ?) RETURNING id",
          c.id, c.name, text, created, meta ? JSON.stringify(meta) : null,
        )
        .one().id;
      // A no is not a play: they are awaited for another one.
      if (answer === false) {
        this.sql.exec("UPDATE messages SET closed = 1 WHERE id = ?", id);
        return;
      }
      // A round: the Master answers once the group has spoken (or the rolls he asked are in).
      turn = this.gathering() ? this.startRound(c.id, id) : this.startTurn("narrative", c.id, id);
    });
    if (getMeta(this.sql, "remind_count") !== "0") setMeta(this.sql, "remind_count", "0"); // someone plays again
    void this.armReminder(false);
    if (newSession) void this.queuePrep("nuova_sessione", true);
    return {
      messages: [{ id, turn_id: (turn as TurnRow | null)?.id ?? null, role: "player", character_id: c.id, display_name: c.name, content: text, created_at: created }],
      turn: this.turnStatus(),
    };
  }

  private loadState(characterId: string): StateMap {
    const out: StateMap = {};
    for (const r of this.sql.exec<{ key: string; value_json: string }>("SELECT key, value_json FROM character_state WHERE character_id = ?", characterId)) {
      out[r.key] = JSON.parse(r.value_json);
    }
    return out;
  }

  /** Dynamic fields not yet in this match start from the sheet (history source 'init'). */
  private ensureState(c: PlayCharacter) {
    const have = this.loadState(c.id);
    for (const [key, value] of Object.entries(initialState(c.template, c.data))) {
      if (key in have && !(have[key] === null && value !== null)) continue;
      if (key in have) {
        // The sheet was corrected after the match started: an empty value takes the sheet's.
        this.sql.exec("UPDATE character_state SET value_json = ? WHERE character_id = ? AND key = ?", JSON.stringify(value), c.id, key);
        this.sql.exec(
          "INSERT INTO character_state_history (character_id, key, old_json, new_json, source, reason, created_at) VALUES (?, ?, 'null', ?, 'sheet', 'scheda corretta', ?)",
          c.id, key, JSON.stringify(value), now(),
        );
        continue;
      }
      this.sql.exec("INSERT INTO character_state (character_id, key, value_json) VALUES (?, ?, ?)", c.id, key, JSON.stringify(value));
      this.sql.exec(
        "INSERT INTO character_state_history (character_id, key, old_json, new_json, source, reason, created_at) VALUES (?, ?, NULL, ?, 'init', 'inizio partita', ?)",
        c.id, key, JSON.stringify(value), now(),
      );
    }
  }

  /**
   * /roll 1d6+2, /roll 1d20+@abilita.furtivita, or (d100 games) /roll Stealth difficile bonus 1.
   * The result becomes a system message; references are resolved from the sheet and the match state.
   */
  private async roll(seat: SeatRow, args: string): Promise<MessageRow & { roll?: RollInfo }> {
    // "/roll 1d10 # Attacco di follia (Tabella VII)": what follows "#" says what the roll is for.
    const hash = args.indexOf("#");
    const note = hash >= 0 ? args.slice(hash + 1).trim().slice(0, 100) : "";
    args = (hash >= 0 ? args.slice(0, hash) : args).trim();
    if (!args) throw new Error("bad_request: scrivi cosa tirare, per esempio /roll 1d6+2 o /roll Stealth");
    const c = await this.playable(seat.character_id);
    this.ensureState(c);
    const state = this.loadState(c.id);
    const t = c.template;
    const resolve = (ref: string) => resolveRef(t, c.data, state, ref);
    let text: string;
    let row: { label: string; expression: string; resolved: string; dice: unknown; total: number; comparison: string | null; target: number | null; outcome: string; level: string | null };
    let check: { kind: RollKind; options: RollOptionsJson; pending: boolean } | null = null;
    // A new roll settles the previous one still waiting for a choice: its result stands.
    this.settlePending(seat.character_id);
    const tableName = /^(?:tabella|table)\s+(.+)$/i.exec(args)?.[1]?.trim().toLowerCase();
    try {
      const table = tableName ? await this.catalogTable(tableName) : null;
      if (tableName && !table) throw new DiceError(`Non trovo la tabella «${tableName}» tra le prove possibili`, "unknown_ref");
      if (table) {
        // One roll for the table and its duration (Riccardo, 19/12/2026): what happens, and for how long.
        const r = rollDice(table.dadi, this.rng, resolve);
        const dur = table.durata ? rollDice(table.durata.dadi, this.rng, resolve) : null;
        const meaning = tableRow(table, r.total)?.replace(/[.\s]+$/, "") ?? null;
        const name = table.nome_it || table.nome;
        text =
          `Tiro di ${c.name}, ${name}: ${r.resolved} = ${r.total}${meaning ? ` → ${meaning}` : ""}` +
          (dur ? `. Durata: ${dur.resolved} = ${dur.total}${table.durata!.unita ? ` ${table.durata!.unita}` : ""}.` : "");
        row = {
          label: name, expression: table.dadi + (dur ? ` + ${table.durata!.dadi}` : ""), resolved: r.resolved,
          dice: { dice: r.dice, meaning, duration: dur ? { resolved: dur.resolved, total: dur.total, unit: table.durata!.unita } : null },
          total: r.total, comparison: null, target: null, outcome: "none", level: null,
        };
      } else if (isDiceExpression(args, { allowSuccessCount: t.dice_system === "pool" })) {
        const r = rollDice(args, this.rng, resolve, { allowSuccessCount: t.dice_system === "pool" });
        // "/roll 1d10 # Attacco di follia (Tabella VII)": the table named in the note gives the meaning,
        // as with "/roll tabella …" (Riccardo, 20/12/2026: the results of the madness rolls as cards).
        const noted = note ? await this.tableInNote(note) : null;
        const meaning = noted ? tableRow(noted, r.total)?.replace(/[.\s]+$/, "") ?? null : null;
        const dur = noted?.durata ? rollDice(noted.durata.dadi, this.rng, resolve) : null;
        text = `Tiro di ${c.name}${note ? `, ${note}` : ""}: ${r.resolved} = ${r.total}${meaning ? ` → ${meaning}` : ""}` +
          (dur ? `. Durata: ${dur.resolved} = ${dur.total}${noted!.durata!.unita ? ` ${noted!.durata!.unita}` : ""}.` : "");
        row = {
          label: note || args, expression: r.expression, resolved: r.resolved,
          dice: meaning ? { dice: r.dice, meaning, duration: dur ? { resolved: dur.resolved, total: dur.total, unit: noted!.durata!.unita } : null } : r.dice,
          total: r.total, comparison: null, target: null, outcome: "none", level: null,
        };
      } else if (t.dice_system === "d100_levels") {
        let difficulty: Difficulty = "regular";
        let bonus = 0;
        let penalty = 0;
        const words = args.split(/\s+/);
        const name: string[] = [];
        for (let i = 0; i < words.length; i++) {
          const w = words[i]!.toLowerCase();
          const n = Number(words[i + 1]);
          if (DIFFICULTY_WORDS[w]) difficulty = DIFFICULTY_WORDS[w]!;
          else if (w === "bonus") bonus += Number.isInteger(n) && n > 0 ? (i++, n) : 1;
          else if (w === "penalità" || w === "penalita" || w === "penalty") penalty += Number.isInteger(n) && n > 0 ? (i++, n) : 1;
          else name.push(words[i]!);
        }
        const query = name.join(" ").replace(/^@/, "");
        const found =
          findRollable(t, c.data, state, query) ??
          (() => {
            const v = resolveRef(t, c.data, state, query);
            return v === undefined ? undefined : { ref: query, label: query, value: v };
          })() ??
          (await this.fromCatalog(c, state, query));
        if (!found) throw new DiceError(`Non trovo «${query}» nella scheda di ${c.name}`, "unknown_ref");
        const r = d100Check(this.rng, found.value, { difficulty, bonus, penalty });
        const extras = [
          difficulty !== "regular" ? `prova ${DIFFICULTY_IT[difficulty]}` : null,
          r.net > 0 ? `${r.net} dad${r.net > 1 ? "i" : "o"} bonus` : null,
          r.net < 0 ? `${-r.net} dad${r.net < -1 ? "i" : "o"} penalità` : null,
        ].filter(Boolean);
        text = `Tiro di ${c.name}, ${note ? `${note}: ` : ""}${found.label} ${found.value}${extras.length ? ` (${extras.join(", ")})` : ""}: ${r.resolved}, ${LEVEL_IT[r.level]}`;
        if (difficulty !== "regular" || r.level === "fumble" || r.level === "critical") text += ` → ${r.success ? "riuscita" : "fallita"}`;
        row = {
          label: found.label, expression: `1d100 <= @${found.ref}`, resolved: r.resolved, dice: { tens: r.tens, units: r.units, net: r.net },
          total: r.roll, comparison: "<=", target: found.value, outcome: r.success ? "success" : "failure", level: r.level,
        };
        // Luck and pushing (rulebook pp. 84–86, 99): the player chooses before the Master reads the result.
        const kind = rollKind(t, found);
        // On a success Luck only raises the level, which matters against an opponent: offered in combat only.
        const luck = kind === "luck" || kind === "san" || (r.success && kind !== "combat") ? [] : luckOptions(r.roll, found.value, difficulty, r.level);
        // A fumble takes effect at once and cannot be negated by pushing (p. 90).
        const canPush = !r.success && r.level !== "fumble" && (kind === "skill" || kind === "characteristic");
        check = { kind, options: { luck, can_push: canPush, difficulty, bonus, penalty, ref: found.ref }, pending: luck.length > 0 || canPush };
      } else {
        throw new DiceError(`Non capisco «${args}»: scrivi un'espressione come 1d20+@abilita.furtivita`, "syntax");
      }
    } catch (err) {
      if (err instanceof DiceError) throw new Error(`bad_request: ${err.message}`);
      throw err;
    }
    const msg = this.systemMessage(text, c.id, seat.display_name);
    const rollId = this.sql
      .exec<{ id: number }>(
        `INSERT INTO rolls (turn_id, check_id, character_id, label, expression, resolved_expression, dice_json, total, comparison, target, outcome, outcome_level,
           message_id, created_at, status, kind, options_json, rev)
         VALUES (NULL, 'roll', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
        c.id, row.label, row.expression, row.resolved, JSON.stringify(row.dice), row.total, row.comparison, row.target, row.outcome, row.level,
        msg.id, msg.created_at, check?.pending ? "pending" : "final", check?.kind ?? (tableName ? "table" : "dice"), check ? JSON.stringify(check.options) : null, this.nextRev(),
      )
      .one().id;
    const info = this.rollInfo(this.rollRow(rollId)!);
    if (info.status === "final") this.afterFinalRoll(c.id, msg.id, c.name);
    return { ...msg, roll: info };
  }

  /**
   * A skill not on the sheet (or named in Italian): the approved catalogue gives its English name, which
   * may be on the sheet, or its base value ("DEX/2" is computed on the sheet).
   */
  /**
   * The rolls of a plan that nobody could make: what they ask for is not on the sheet, nor in the rules (trial of
   * 1/1/2027: "Know", and the player could not go on).
   */
  private async unrollable(plan: TurnPlan, seated: { id: string; name: string }[]) {
    const out: { roll: TurnPlan["richieste_tiro"][number]; id: string; skills: string[] }[] = [];
    for (const roll of plan.richieste_tiro) {
      const pc = findByName(seated, roll.chi);
      const query = parseCheckWords(plainCheck(roll.prova)).query;
      if (!pc || !query || /\d*d\d/i.test(query) || SANITY.test(query)) continue;
      const c = await this.playable(pc.id);
      this.ensureState(c);
      const state = this.loadState(c.id);
      if (findRollable(c.template, c.data, state, query) || resolveRef(c.template, c.data, state, query) !== undefined || await this.fromCatalog(c, state, query)) continue;
      out.push({ roll, id: pc.id, skills: rollOptions(c.template, c.data, state, null).map((x) => x.insert).slice(0, 60) });
    }
    return out;
  }
  private async fromCatalog(c: PlayCharacter, state: StateMap, query: string): Promise<Rollable | undefined> {
    const cat = (await this.campaign().approvedRollables()) as unknown as RollableCatalog | null;
    if (!cat) return undefined;
    const stat = cat.caratteristiche.find((x) => x.nome_it && slug(x.nome_it) === slug(query));
    if (stat) return findRollable(c.template, c.data, state, stat.nome);
    const skill = findCatalogSkill(cat, query);
    if (!skill) return undefined;
    const onSheet = skillOnSheet(c.template, c.data, state, skill);
    if (onSheet) return onSheet;
    const base = baseValue(skill, (n) => findRollable(c.template, c.data, state, n)?.value);
    return base === undefined ? undefined : { ref: `base.${slug(skill.nome)}`, label: `${skill.nome} (base)`, value: base };
  }

  /** What the page shows: in Pokérole a message taken back is closed, in Call of Cthulhu it stays. */
  private onPage = () => (this.game() === "pokerole3" ? "hidden = 0 AND closed = 0" : "hidden = 0");
  /** Where the page begins: the last `n` messages, and never without the Master's last one (Riccardo, 29/12/2026). */
  private startOf(n: number): number {
    const nth = this.sql.exec<{ id: number }>(`SELECT id FROM messages WHERE ${this.onPage()} ORDER BY id DESC LIMIT 1 OFFSET ?`, Math.min(Math.max(Math.trunc(n), 1), 100) - 1).toArray()[0]?.id ?? 0;
    const master = this.sql.exec<{ id: number }>(`SELECT id FROM messages WHERE role = 'master' AND ${this.onPage()} ORDER BY id DESC LIMIT 1`).toArray()[0]?.id;
    return master === undefined ? nth : Math.min(nth, master);
  }
  /** How many are before a message: what "Messaggi precedenti" says. */
  private countBefore(id: number): number {
    return this.sql.exec<{ n: number }>(`SELECT count(*) AS n FROM messages WHERE id < ? AND ${this.onPage()}`, id).one().n;
  }
  /** Opening the page: only the last ones. Their rolls come with them, so the changed ones are not sent again. */
  latestMessages(n: number) {
    const from = this.startOf(n);
    return { ...this.messages(Math.max(0, from - 1), 500, Number.MAX_SAFE_INTEGER), earlier: this.countBefore(from) };
  }
  /** One block of older messages, in both games: light, with nothing of how things stand now. */
  olderMessages(before: number, limit: number) {
    const rows = this.sql.exec<MessageRow & { meta_json: string | null }>(
      `SELECT id, turn_id, role, character_id, display_name, content, created_at, meta_json FROM messages WHERE id < ? AND ${this.onPage()} ORDER BY id DESC LIMIT ?`,
      before, Math.min(Math.max(Math.trunc(limit), 1), 100),
    ).toArray().reverse();
    return { messages: this.withRolls(rows), earlier: rows.length ? this.countBefore(rows[0]!.id) : 0 };
  }
  private withRolls(rows: (MessageRow & { meta_json: string | null })[]): (MessageRow & { roll?: RollInfo })[] {
    const byMessage = new Map<number, RollInfo>();
    if (rows.length) {
      for (const r of this.sql.exec<RollRow>("SELECT * FROM rolls WHERE message_id BETWEEN ? AND ?", rows[0]!.id, rows.at(-1)!.id)) {
        byMessage.set(r.message_id!, this.rollInfo(r));
      }
    }
    return rows.map(({ meta_json, ...m }) => {
      const meta = meta_json ? (JSON.parse(meta_json) as Record<string, unknown>) : null;
      // Until 29/12/2026 a request carried what could go wrong: not shown any more.
      for (const q of (meta?.roll_requests as { risk?: string }[] | undefined) ?? []) delete q.risk;
      return { ...m, ...(meta ? { meta } : {}), ...(byMessage.has(m.id) ? { roll: byMessage.get(m.id)! } : {}) };
    });
  }

  /**
   * Messages after `after`, each with its roll if it has one, and the rolls whose state changed after
   * `rollsRev` (a choice made on an older message: polling only fetches new messages).
   */
  messages(after: number, limit = 100, rollsRev = 0): {
    messages: (MessageRow & { roll?: RollInfo })[]; rolls: RollInfo[]; rolls_rev: number; turn: TurnInfo | null; hidden: number[]; round: { declared: string[]; waiting: string[]; rolls: boolean }[] | null; table: ReturnType<MatchDO["tableInfo"]>; combat: { round: number; order: { nome: string; tipo: string; out: boolean }[]; next: string | null; waiting: string | null } | null; chase: ReturnType<MatchDO["chaseInfo"]>;
  } {
    const rows = this.sql
      .exec<MessageRow & { meta_json: string | null }>(
        "SELECT id, turn_id, role, character_id, display_name, content, created_at, meta_json FROM messages WHERE id > ? AND hidden = 0 ORDER BY id LIMIT ?",
        after, Math.min(Math.max(limit, 1), 500),
      )
      .toArray();
    // A round already under way when the reminders arrived (23/12/2026): set the first one when the page reads it.
    if (getMeta(this.sql, "remind_at") === null && this.roundInfo()?.some((r) => r.declared.length)) void this.armReminder(false);
    const changed = this.sql.exec<RollRow>("SELECT * FROM rolls WHERE rev > ? ORDER BY rev", rollsRev).toArray();
    // Messages hidden by an undo after the page read them: the page drops them (ids of undone turns).
    const hidden = this.sql
      .exec<{ id: number }>("SELECT m.id FROM messages m JOIN turns t ON t.id = m.turn_id WHERE m.hidden = 1 AND t.status = 'undone' ORDER BY m.id DESC LIMIT 200")
      .toArray()
      .map((r) => r.id);
    return {
      messages: this.withRolls(rows),
      rolls: changed.map((r) => this.rollInfo(r)),
      rolls_rev: this.sql.exec<{ v: number }>("SELECT coalesce(max(rev), 0) AS v FROM rolls").one().v,
      combat: this.combatInfo(),
      chase: this.chaseInfo(),
      round: this.roundInfo(),
      table: this.game() === "pokerole3" ? null : this.tableInfo(),
      turn: this.turnStatus(),
      hidden,
    };
  }

  // ======================= Luck and pushed rolls (rulebook pp. 84–86, 99) =======================

  private nextRev(): number {
    return this.sql.exec<{ v: number }>("SELECT coalesce(max(rev), 0) + 1 AS v FROM rolls").one().v;
  }

  private rollRow(id: number): RollRow | undefined {
    return this.sql.exec<RollRow>("SELECT * FROM rolls WHERE id = ?", id).toArray()[0];
  }

  /** A table of the approved catalogue, by Italian or rulebook name. */
  /** A table named in a roll's note: "Tabella VII", or the table's own name ("Attacco di follia"). */
  private async tableInNote(note: string): Promise<RollableTable | null> {
    const cat = (await this.campaign().approvedRollables()) as unknown as RollableCatalog | null;
    const n = note.toLowerCase();
    const numeral = /tabella\s+([ivxlc]+|\d+)\b/i.exec(note)?.[1]?.toLowerCase();
    return cat?.tabelle?.find((x) => [x.nome_it, x.nome].some((name) => {
      const t = name?.toLowerCase();
      return !!t && (n.includes(t) || (!!numeral && new RegExp(`\\b(tabella|table)\\s+${numeral}\\b`).test(t)));
    })) ?? null;
  }

  private async catalogTable(name: string): Promise<RollableTable | null> {
    const cat = (await this.campaign().approvedRollables()) as unknown as RollableCatalog | null;
    return cat?.tabelle?.find((x) => [x.nome_it, x.nome].some((n) => n?.toLowerCase() === name)) ?? null;
  }

  /** What the transcript shows of a roll: the dice, the result and, while it waits, the choices. */
  private rollInfo(r: RollRow): RollInfo {
    const opts = r.options_json ? (JSON.parse(r.options_json) as RollOptionsJson) : null;
    const dice = JSON.parse(r.dice_json) as { tens?: number[]; units?: number; net?: number; meaning?: string | null; duration?: RollInfo["duration"]; reaction?: unknown };
    return {
      id: r.id, message_id: r.message_id, character_id: r.character_id, label: r.label, kind: r.kind ?? "dice",
      total: r.total, target: r.target, level: r.outcome_level, outcome: r.outcome, status: r.status,
      tens: dice.tens ?? null, units: dice.units ?? null, net: dice.net ?? 0,
      difficulty: opts?.difficulty ?? null, resolved: r.resolved_expression,
      luck_spent: r.luck_spent, pushed_from: r.pushed_from, push_reason: r.push_reason, push_warning: r.push_warning,
      meaning: dice.meaning ?? null, duration: dice.duration ?? null,
      ...(dice.reaction ? { reaction: dice.reaction } : {}),
      choices: r.status === "pending" || r.status === "push_requested" ? { luck: opts?.luck ?? [], can_push: !!opts?.can_push && r.status === "pending" } : null,
    };
  }

  /** The rolls of a character still waiting for a choice keep their result. */
  private settlePending(characterId: string) {
    for (const r of this.sql.exec<{ id: number }>("SELECT id FROM rolls WHERE character_id = ? AND status IN ('pending','push_requested')", characterId).toArray()) {
      this.sql.exec("UPDATE rolls SET status = 'final', rev = ? WHERE id = ?", this.nextRev(), r.id);
    }
  }

  /**
   * The player's choice on a roll that waits: accept, spend Luck for a level, ask to push (with what the
   * character does), then confirm the pushed roll or cancel. Only the seat that rolled decides.
   */
  decideRoll(rollId: number, keyHash: string, d: RollDecision): Promise<{ roll: RollInfo; messages: (MessageRow & { roll?: RollInfo })[] }> {
    const seat = this.seatOf(keyHash);
    if (!seat) throw new Error("character_required: scegli un personaggio");
    const r = this.rollRow(rollId);
    if (!r) throw new Error("not_found: tiro");
    if (r.character_id !== seat.character_id) throw new Error("forbidden: puoi decidere solo sui tuoi tiri");
    const opts = r.options_json ? (JSON.parse(r.options_json) as RollOptionsJson) : null;
    const waiting = d.choice === "push_confirm" || d.choice === "push_cancel" ? "push_requested" : "pending";
    if (r.status !== waiting || !opts) throw new Error("bad_request: su questo tiro non c'è più niente da scegliere");
    if (d.choice === "luck" && !opts.luck.some((o) => o.level === d.level)) throw new Error("bad_request: con la Fortuna non si può arrivare a quel livello");
    if (d.choice === "push" && !opts.can_push) throw new Error("bad_request: questo tiro non si può forzare");
    if (d.choice === "push" && (d.reason ?? "").trim().length < 3) throw new Error("bad_request: scrivi come forzi la situazione");
    return this.decideChecked(seat, r, opts, d);
  }

  // ======================= recovering Luck (rulebook p. 99; match/luck.ts) =======================

  /** Who may still make the check. One each: what was not used is not added to the next. */
  private luckWaiting(): string[] {
    const open = JSON.parse(getMeta(this.sql, "luck_open") ?? "[]") as string[];
    return open.length ? this.playingPcIds().filter((id) => open.includes(id)) : [];
  }

  /** After a turn: enough of them since the last time, and every player may try. Never stops the game. */
  private async offerLuck(turnId: number): Promise<void> {
    if (this.turnsSince(Number(getMeta(this.sql, "luck_turn") ?? 0)) < LUCK_EVERY) return;
    const who: { id: string; name: string }[] = [];
    for (const id of this.playingPcIds()) {
      const c = await this.playable(id);
      if (luckStateKey(c.template)) who.push({ id, name: c.name });
    }
    this.ctx.storage.transactionSync(() => {
      setMeta(this.sql, "luck_turn", String(turnId));
      setMeta(this.sql, "luck_open", JSON.stringify(who.map((x) => x.id)));
      if (who.length) this.systemEvent(`Recupero della Fortuna: ${who.map((x) => x.name).join(", ")} ${who.length > 1 ? "possono" : "può"} tirare.`, null, { kind: LUCK_OFFER, who: who.map((x) => x.name) }, null);
    });
  }

  /** The player rolls: 1d100 over the present Luck, and 1d10 points come back. */
  recoverLuck(keyHash: string): Promise<{ messages: MessageRow[] }> {
    const seat = this.seatOf(keyHash);
    if (!seat) throw new Error("character_required: scegli un personaggio");
    this.requireLuckCheck(seat.character_id);
    return this.recoverChecked(seat.character_id);
  }

  private requireLuckCheck(id: string) {
    if (!this.luckWaiting().includes(id)) throw new Error("bad_request: adesso non c'è un recupero della Fortuna da tirare");
  }

  private async recoverChecked(id: string): Promise<{ messages: MessageRow[] }> {
    const c = await this.playable(id);
    const key = luckStateKey(c.template);
    if (!key) throw new Error("bad_request: la scheda non ha la Fortuna");
    return this.ctx.storage.transactionSync(() => {
      this.requireLuckCheck(id); // two clicks: the second one finds nothing
      this.ensureState(c);
      const have = Number(this.loadState(c.id)[key] ?? NaN);
      if (!Number.isFinite(have)) throw new Error("bad_request: la scheda non dice quanta Fortuna hai");
      const r = luckCheck(have, this.rng);
      setMeta(this.sql, "luck_open", JSON.stringify(this.luckWaiting().filter((id) => id !== c.id)));
      if (r.gain) {
        this.sql.exec("UPDATE character_state SET value_json = ? WHERE character_id = ? AND key = ?", JSON.stringify(r.to), c.id, key);
        this.sql.exec(
          "INSERT INTO character_state_history (character_id, key, old_json, new_json, source, reason, created_at) VALUES (?, ?, ?, ?, 'luck', 'Recupero della Fortuna', ?)",
          c.id, key, JSON.stringify(r.from), JSON.stringify(r.to), now(),
        );
      }
      const text = luckText(c.name, r);
      const event = { kind: LUCK_CHECK, what: "luck", who: c.name, label: "Fortuna", from: r.from, to: r.to, roll: r.roll };
      return { messages: [{ ...this.systemEvent(text, c.id, event, null), meta: { event } }] };
    });
  }

  // ======================= reactions to an attack (Riccardo, 20/12/2026) =======================
  // ======================= the end of the scenario, and what it has taught (rulebook p. 94; match/growth.ts) =======================

  /** When the scenario was said to be over, and the last roll that counts. */
  private scenarioOver(): { at: string; rolls: number } | null {
    return JSON.parse(getMeta(this.sql, "scenario_over") ?? "null") as { at: string; rolls: number } | null;
  }

  /** Every chapter of the long-term plan has had its end: the Master may say so, and only the admin decides. */
  private looksOver(): boolean {
    const all = this.chapters();
    return all.length > 0 && !chapterNow(all, this.weaveNow().w);
  }

  /** What was rolled for a skill thrown once and kept, from the first turn to the end of the scenario. */
  private usesOf(characterId: string): Use[] {
    const from = this.sql.exec<{ t: string | null }>("SELECT min(started_at) AS t FROM turns").one().t;
    if (!from) return [];
    const rows = this.sql.exec<RollRow>(
      `SELECT r.* FROM rolls r LEFT JOIN messages m ON m.id = r.message_id WHERE r.character_id = ? AND r.outcome = 'success' AND r.status = 'final'
         AND r.luck_spent = 0 AND r.kind IN ('skill', 'combat') AND r.created_at >= ? AND r.id <= ? AND coalesce(m.hidden, 0) = 0 ORDER BY r.id`,
      characterId, from, this.scenarioOver()?.rolls ?? Number.MAX_SAFE_INTEGER,
    ).toArray();
    // A blow that went home on the die, and then the other one dodged it or struck back better.
    const lost = new Set<number>();
    for (const e of this.sql.exec<{ id: number; meta_json: string }>(
      `SELECT id, meta_json FROM messages WHERE role = 'system' AND character_id = ? AND hidden = 0 AND meta_json LIKE '{"event":{"kind":"defense"%'`, characterId,
    ).toArray()) {
      const d = (JSON.parse(e.meta_json) as { event: { attack_roll: number; winner: string } }).event;
      const hit = d.winner === "defender" ? rows.filter((r) => r.kind === "combat" && r.message_id! < e.id && r.total === d.attack_roll).at(-1) : undefined;
      if (hit) lost.add(hit.id);
    }
    return rows.flatMap((r) => {
      const dice = JSON.parse(r.dice_json) as { net?: number; reaction?: { choice: Reaction; winner: string } };
      const ref = /@([^\s]+)/.exec(r.expression)?.[1];
      if (!ref) return [];
      return [{ ref, label: r.label, net: dice.net ?? 0, level: r.outcome_level, lost: lost.has(r.id) || (!!dice.reaction && dice.reaction.choice !== "cover" && dice.reaction.winner !== "defender") }];
    });
  }

  private growthOf(characterId: string): { grown: Grown[]; sanity: number; done: boolean } | null {
    return JSON.parse(getMeta(this.sql, `growth:${characterId}`) ?? "null") as { grown: Grown[]; sanity: number; done: boolean } | null;
  }

  private ticksFor(c: PlayCharacter, cat: RollableCatalog | null): Tick[] {
    return c.template.dice_system === "d100_levels" ? ticksOf(this.usesOf(c.id), c.template, c.data, this.loadState(c.id), cat) : [];
  }

  /** Admin: the scenario is over, and the investigators may have learnt something. Or it was not: until somebody rolls. */
  endScenario(over: boolean) {
    if (!this.storyBegun()) throw new Error("bad_request: la partita non è ancora cominciata");
    if (this.runningTurn()) throw new Error("turn_in_progress: il Master sta rispondendo, aspetta il suo turno");
    if (over === !!this.scenarioOver()) throw new Error(`bad_request: lo scenario ${over ? "è già concluso" : "è ancora in corso"}`);
    if (!over && this.sql.exec("SELECT 1 FROM meta WHERE key LIKE 'growth:%' LIMIT 1").toArray().length) throw new Error("bad_request: qualcuno ha già tirato la crescita: lo scenario resta concluso");
    this.ctx.storage.transactionSync(() => {
      if (over) setMeta(this.sql, "scenario_over", JSON.stringify({ at: now(), rolls: this.sql.exec<{ n: number }>("SELECT coalesce(max(id), 0) AS n FROM rolls").one().n }));
      else this.sql.exec("DELETE FROM meta WHERE key = 'scenario_over'");
      this.systemEvent(over ? "Lo scenario è concluso: chi ha usato con successo un'abilità può vedere se ha imparato qualcosa." : "Lo scenario non è ancora concluso: si continua.", null, { kind: GROWTH_OFFER, over }, null);
    });
    return { over };
  }

  /** The player rolls for every tick at once; the sheet changes for good. */
  rollGrowth(keyHash: string): Promise<{ messages: MessageRow[] }> {
    const seat = this.seatOf(keyHash);
    if (!seat) throw new Error("character_required: scegli un personaggio");
    if (!this.scenarioOver()) throw new Error("bad_request: le abilità crescono solo quando lo scenario è concluso");
    if (this.fallenIds().includes(seat.character_id)) throw new Error("bad_request: il tuo personaggio è morto");
    if (this.growthOf(seat.character_id)?.done) throw new Error("bad_request: hai già tirato la crescita di questo scenario");
    return this.growChecked(seat.character_id);
  }

  private async growChecked(id: string): Promise<{ messages: MessageRow[] }> {
    const c = await this.playable(id);
    const cat = (await this.campaign().approvedRollables()) as unknown as RollableCatalog | null;
    // The dice are kept before the sheet is written: if that fails, the same results are written again.
    if (!this.growthOf(id)) {
      this.ensureState(c);
      if (!this.scenarioOver()) throw new Error("bad_request: le abilità crescono solo quando lo scenario è concluso");
      const ticks = this.ticksFor(c, cat);
      if (!ticks.length) throw new Error("bad_request: nessuna abilità usata con successo in questo scenario");
      const grown = grow(ticks, c.template, this.rng);
      const mastered = grown.filter((g) => g.from < MASTERY && g.to >= MASTERY).length;
      const sanity = Array.from({ length: mastered * 2 }, () => this.rng.die(6)).reduce((a, b) => a + b, 0);
      setMeta(this.sql, `growth:${id}`, JSON.stringify({ grown, sanity, done: false }));
    }
    const g = this.growthOf(id)!;
    const up = g.grown.filter((x) => x.to > x.from);
    if (up.length) await this.campaign().growSkills(id, up.map(({ name, to, rows }) => ({ name, to, rows })));
    return this.ctx.storage.transactionSync(() => {
      if (this.growthOf(id)?.done) return { messages: [] }; // two clicks at once
      const san = g.sanity ? sanField(c.template) : null;
      let gained = 0;
      if (san) {
        const have = Number(this.loadState(id)[san.path] ?? NaN);
        const most = 99 - (findRollable(c.template, c.data, this.loadState(id), "Cthulhu Mythos")?.value ?? 0);
        const next = Math.max(have, Math.min(most, have + g.sanity));
        if (Number.isFinite(have) && next > have) {
          gained = next - have;
          this.sql.exec("UPDATE character_state SET value_json = ? WHERE character_id = ? AND key = ?", JSON.stringify(next), id, san.path);
          this.sql.exec(
            "INSERT INTO character_state_history (character_id, key, old_json, new_json, source, reason, created_at) VALUES (?, ?, ?, ?, 'admin', 'Crescita: un''abilità a 90 o più', ?)",
            id, san.path, JSON.stringify(have), JSON.stringify(next), now(),
          );
        }
      }
      setMeta(this.sql, `growth:${id}`, JSON.stringify({ ...g, sanity: gained, done: true }));
      const event = { kind: GROWTH_ROLL, who: c.name, skills: g.grown.map(({ name, roll, from, to }) => ({ name, roll, from, to })), sanity: gained };
      return { messages: [{ ...this.systemEvent(growthText(c.name, g.grown, gained), id, event, null), meta: { event } }] };
    });
  }


  /** The player under attack chooses: in melee dodge or fight back, against firearms dive for cover or not. */
  react(keyHash: string, messageId: number, index: number, choice: Reaction): Promise<{ messages: (MessageRow & { roll?: RollInfo })[]; turn: TurnInfo | null }> {
    const seat = this.seatOf(keyHash);
    if (!seat) throw new Error("character_required: scegli un personaggio");
    const req = this.reactionRequest(messageId, index);
    if (req.character_id !== seat.character_id) throw new Error("forbidden: questo attacco è contro un altro personaggio");
    if (req.done) throw new Error("bad_request: hai già reagito a questo attacco");
    const allowed: Reaction[] = req.weapon === "firearm" ? ["cover", "none"] : ["dodge", "fight_back"];
    if (!allowed.includes(choice)) throw new Error(`bad_request: contro ${req.weapon === "firearm" ? "un'arma da fuoco" : "un attacco in mischia"} puoi solo ${req.weapon === "firearm" ? "metterti al riparo o restare allo scoperto" : "schivare o contrattaccare"}`);
    if (this.runningTurn()) throw new Error("turn_in_progress: il Master sta rispondendo, aspetta il suo turno");
    return this.reactChecked(seat, messageId, index, req, choice);
  }

  private reactionRequest(messageId: number, index: number): ReactionRequest {
    const m = this.sql.exec<{ meta_json: string | null }>("SELECT meta_json FROM messages WHERE id = ? AND role = 'master' AND hidden = 0", messageId).toArray()[0];
    const req = m?.meta_json ? (JSON.parse(m.meta_json) as { reaction_requests?: ReactionRequest[] }).reaction_requests?.[index] : undefined;
    if (!req) throw new Error("not_found: attacco");
    return req;
  }

  private async reactChecked(seat: SeatRow, messageId: number, index: number, req: ReactionRequest, choice: Reaction) {
    const c = await this.playable(seat.character_id);
    this.ensureState(c);
    const state = this.loadState(c.id);
    // The defender's skill: Dodge, or the best close combat skill for fighting back.
    const pick = async (queries: string[]) => {
      let best: Rollable | undefined;
      for (const q of queries) {
        const f = findRollable(c.template, c.data, state, q) ?? (await this.fromCatalog(c, state, q));
        if (f && (!best || f.value > best.value)) best = f;
      }
      return best;
    };
    const skill =
      choice === "none" ? undefined
      : choice === "fight_back" ? await pick(["Fighting (Brawl)", "Fighting", "Brawl", "Combattere (Rissa)", "Combattere", "Rissa"])
      : await pick(["Dodge", "Schivare"]);
    if (choice !== "none" && !skill) throw new Error(`bad_request: non trovo ${choice === "fight_back" ? "un'abilità di combattimento" : "Schivare"} nella scheda di ${c.name}`);
    // From here on synchronous: nobody else reacts to the same attack, no turn starts in between.
    if (this.reactionRequest(messageId, index).done) throw new Error("bad_request: hai già reagito a questo attacco");
    if (this.runningTurn()) throw new Error("turn_in_progress: il Master sta rispondendo, aspetta il suo turno");
    const res = resolveReaction(this.rng, choice, skill?.value ?? null, req.attack_value, { bonus: req.attack_bonus, penalty: req.attack_penalty, difficulty: req.attack_difficulty });
    const CHOICE_IT: Record<Reaction, string> = { dodge: "schiva", fight_back: "contrattacca", cover: "si mette al riparo", none: "resta allo scoperto" };
    const lvl = (r: D100Result) => `${r.roll}, ${LEVEL_IT[r.level]}`;
    const outcome =
      res.winner === "attacker" ? (req.maneuver ? `la manovra di ${req.attacker} riesce: ${req.maneuver}.` : `${req.attacker} colpisce ${c.name}: il sistema tira il danno.`)
      : res.defenderHits ? `${c.name} ha la meglio e colpisce ${req.attacker}: il sistema tira il danno.`
      : res.winner === "defender" ? `${c.name} evita il colpo.`
      : "Nessuno dei due va a segno.";
    // An enemy's full auto (p. 113): the first volley is the roll above, the others follow with their penalty
    // dice; a successful dive for cover gives a penalty die to every one of them.
    let bullets = 0;
    let impaling = 0;
    const volleyLines: string[] = [];
    if (req.volleys?.length) {
      const cover = choice === "cover" && !!res.defender?.success;
      const base = req.volley_base ?? { difficulty: req.attack_difficulty ?? "regular", bonus: req.attack_bonus ?? 0, penalty: req.attack_penalty ?? 0 };
      for (const [i, n] of req.volleys.entries()) {
        let level: Level = res.attacker.level;
        let ok = res.attacker.success;
        let diff: Difficulty = req.attack_difficulty ?? "regular";
        if (i > 0) {
          const vd = volleyDice((req.volley_offset ?? 0) + i, { ...base, penalty: base.penalty + (cover ? 1 : 0) });
          if (vd.difficulty === "impossible") {
            volleyLines.push(`Raffica ${i + 1}: impossibile andare a segno.`);
            continue;
          }
          diff = vd.difficulty === "critical" ? "extreme" : vd.difficulty;
          const d = d100Check(this.rng, req.attack_value, { difficulty: diff, bonus: vd.bonus, penalty: vd.penalty });
          level = d.level;
          ok = vd.difficulty === "critical" ? d.level === "critical" : d.success;
          volleyLines.push(`Raffica ${i + 1} (${n} colpi): ${d.roll}, ${ok ? LEVEL_IT[d.level] : "fallimento"}`);
        }
        const b = burstHits(level, ok, n, diff);
        bullets += b.hits;
        impaling += b.impaling;
        const imp = (x: number) => (x ? `, ${x} perforant${x > 1 ? "i" : "e"}` : "");
        if (i === 0) volleyLines.unshift(`Raffica 1 (${n} colpi): ${b.hits ? `${b.hits} a segno${imp(b.impaling)}` : "a vuoto"}`);
        else if (b.hits) volleyLines[volleyLines.length - 1] += ` → ${b.hits} a segno${imp(b.impaling)}`;
      }
    }
    const volleyText = req.volleys?.length ? ` Raffiche: ${volleyLines.join("; ")}. In tutto ${bullets} proiettil${bullets === 1 ? "e" : "i"} a segno${impaling ? `, ${impaling} perforant${impaling > 1 ? "i" : "e"}` : ""}.` : "";
    const text =
      `${req.attacker} attacca ${c.name}${req.weapon === "firearm" ? " con un'arma da fuoco" : ""}; ${c.name} ${CHOICE_IT[choice]}. ` +
      (res.defender ? `${skill!.label} ${skill!.value}: ${lvl(res.defender)}. ` : "") +
      `Attacco di ${req.attacker} ${req.attack_value}${res.attacker.net < 0 ? " (con un dado penalità)" : ""}: ${lvl(res.attacker)}. → ${req.volleys?.length ? (bullets ? `${req.attacker} colpisce ${c.name}: il sistema tira il danno.` : `${c.name} non viene colpito.`) : outcome}${volleyText}`;
    const out: (MessageRow & { roll?: RollInfo })[] = [];
    this.ctx.storage.transactionSync(() => {
      const msg = this.systemMessage(text, c.id, seat.display_name);
      const meta = JSON.parse(this.sql.exec<{ meta_json: string }>("SELECT meta_json FROM messages WHERE id = ?", messageId).one().meta_json) as { reaction_requests: ReactionRequest[] };
      meta.reaction_requests[index]!.done = { choice, message_id: msg.id };
      this.sql.exec("UPDATE messages SET meta_json = ? WHERE id = ?", JSON.stringify(meta), messageId);
      // The damage is rolled at the start of the Master's turn that follows (resolvePendingAttacks).
      if (choice === "dodge" || choice === "fight_back") this.markDefended(c.name, null);
      // Diving for cover (p. 113): a success costs the PC their next attack.
      if (choice === "cover" && res.defender?.success) setWorld(this.sql, `rinuncia_attacco.${c.id}`, true, null, "archivist");
      if (req.volleys?.length) {
        if (bullets) setWorld(this.sql, `colpi_subiti.${c.id}`, {
          attaccante: req.attacker, danno: req.damage ?? "1d10", arma: req.weapon_name ?? "arma automatica", tipo: "fuoco", proiettili: bullets, perforanti: impaling,
        }, null, "archivist");
      } else if (res.winner === "attacker") {
        setWorld(this.sql, `colpi_subiti.${c.id}`, {
          attaccante: req.attacker, danno: req.damage ?? (req.weapon === "firearm" ? "1d10" : "1d6"),
          arma: req.weapon_name ?? (req.weapon === "firearm" ? "arma da fuoco" : "attacco"),
          tipo: req.maneuver ? "manovra" : req.weapon === "firearm" ? "fuoco" : "mischia", manovra: req.maneuver, livello: res.attacker.level, ...(req.burn ? { incendia: req.burn } : {}),
        }, null, "archivist");
      } else if (res.defenderHits) {
        setWorld(this.sql, `contrattacco.${c.id}`, { bersaglio: req.attacker }, null, "archivist");
      }
      const shown = res.defender ?? res.attacker;
      const id = this.sql
        .exec<{ id: number }>(
          `INSERT INTO rolls (turn_id, check_id, character_id, label, expression, resolved_expression, dice_json, total, comparison, target, outcome, outcome_level,
             message_id, created_at, status, kind, options_json, rev)
           VALUES (NULL, 'reaction', ?, ?, ?, ?, ?, ?, '<=', ?, ?, ?, ?, ?, 'final', 'combat', ?, ?) RETURNING id`,
          c.id, res.defender ? `${skill!.label} contro ${req.attacker}` : `Attacco di ${req.attacker}`,
          res.defender ? `1d100 <= @${skill!.ref}` : `1d100 <= ${req.attack_value}`, shown.resolved,
          JSON.stringify({ tens: shown.tens, units: shown.units, net: shown.net, reaction: { choice, attacker: req.attacker, attack: { roll: res.attacker.roll, level: res.attacker.level, target: req.attack_value }, winner: res.winner, defender_hits: res.defenderHits } }),
          shown.roll, shown.target, res.winner === "attacker" ? "failure" : "success", shown.level, msg.id, msg.created_at,
          JSON.stringify({ luck: [], can_push: false, difficulty: "regular", bonus: 0, penalty: 0, ref: skill?.ref ?? null }), this.nextRev(),
        )
        .one().id;
      out.push({ ...msg, roll: this.rollInfo(this.rollRow(id)!) });
      this.afterFinalRoll(c.id, msg.id, c.name);
    });
    return { messages: out, turn: this.turnStatus() };
  }

  private async decideChecked(seat: SeatRow, r: RollRow, opts: RollOptionsJson, d: RollDecision) {
    const c = await this.playable(r.character_id!);
    const out: (MessageRow & { roll?: RollInfo })[] = [];
    if (d.choice === "accept") {
      this.sql.exec("UPDATE rolls SET status = 'final', rev = ? WHERE id = ?", this.nextRev(), r.id);
      this.afterFinalRoll(c.id, r.message_id!, c.name);
    } else if (d.choice === "luck") {
      const option = opts.luck.find((o) => o.level === d.level)!;
      const luckKey = luckStateKey(c.template);
      if (!luckKey) throw new Error("bad_request: la scheda non ha la Fortuna");
      this.ctx.storage.transactionSync(() => {
        this.ensureState(c);
        const have = Number(this.loadState(c.id)[luckKey] ?? NaN);
        if (!Number.isFinite(have) || have < option.cost) throw new Error(`bad_request: servono ${option.cost} punti Fortuna, ne hai ${Number.isFinite(have) ? have : 0}`);
        const left = have - option.cost;
        this.sql.exec("UPDATE character_state SET value_json = ? WHERE character_id = ? AND key = ?", JSON.stringify(left), c.id, luckKey);
        this.sql.exec(
          "INSERT INTO character_state_history (character_id, key, old_json, new_json, source, reason, created_at) VALUES (?, ?, ?, ?, 'luck', ?, ?)",
          c.id, luckKey, JSON.stringify(have), JSON.stringify(left), `Fortuna spesa su ${r.label}`, now(),
        );
        this.sql.exec(
          "UPDATE rolls SET status = 'final', luck_spent = ?, outcome = 'success', outcome_level = ?, rev = ? WHERE id = ?",
          option.cost, option.level, this.nextRev(), r.id,
        );
        out.push(this.systemMessage(
          `${c.name} spende ${option.cost} punti Fortuna: ${r.label} ${r.total} → ${r.total - option.cost}, ${LEVEL_IT[option.level]} → riuscita (Fortuna ${have} → ${left}).`,
          c.id, seat.display_name,
        ));
      });
      this.afterFinalRoll(c.id, r.message_id!, c.name);
    } else if (d.choice === "push") {
      // The Master writes the warning for this scene (what failing will cost); generic if the call fails.
      const warning = await this.pushWarning(r.label, r.total, r.target, d.reason!.trim().slice(0, 300));
      if (this.rollRow(r.id)?.status !== "pending") throw new Error("bad_request: su questo tiro non c'è più niente da scegliere");
      this.sql.exec("UPDATE rolls SET status = 'push_requested', push_reason = ?, push_warning = ?, rev = ? WHERE id = ?", d.reason!.trim().slice(0, 300), warning, this.nextRev(), r.id);
      out.push(this.systemMessage(`${c.name} vuole forzare il tiro di ${r.label}: «${d.reason!.trim().slice(0, 300)}»`, c.id, seat.display_name));
    } else if (d.choice === "push_cancel") {
      this.sql.exec("UPDATE rolls SET status = 'pending', push_reason = NULL, push_warning = NULL, rev = ? WHERE id = ?", this.nextRev(), r.id);
    } else {
      // push_confirm: a second and last roll, same skill, difficulty and dice; no Luck, no further push.
      const p = d100Check(this.rng, r.target!, { difficulty: opts.difficulty, bonus: opts.bonus, penalty: opts.penalty });
      const text =
        `Tiro forzato di ${c.name}, ${r.label} ${r.target}${opts.difficulty !== "regular" ? ` (prova ${DIFFICULTY_IT[opts.difficulty]})` : ""}: ${p.resolved}, ${LEVEL_IT[p.level]} → ` +
        (p.success ? "riuscita." : "fallita. Il Master decide la conseguenza.");
      this.ctx.storage.transactionSync(() => {
        this.sql.exec("UPDATE rolls SET status = 'pushed', rev = ? WHERE id = ?", this.nextRev(), r.id);
        const msg = this.systemMessage(text, c.id, seat.display_name);
        const id = this.sql
          .exec<{ id: number }>(
            `INSERT INTO rolls (turn_id, check_id, character_id, label, expression, resolved_expression, dice_json, total, comparison, target, outcome, outcome_level,
               message_id, created_at, status, kind, options_json, pushed_from, push_reason, push_warning, rev)
             VALUES (NULL, 'push', ?, ?, ?, ?, ?, ?, '<=', ?, ?, ?, ?, ?, 'final', ?, ?, ?, ?, ?, ?) RETURNING id`,
            c.id, r.label, r.expression, p.resolved, JSON.stringify({ tens: p.tens, units: p.units, net: p.net }), p.roll, r.target, p.success ? "success" : "failure", p.level,
            msg.id, msg.created_at, r.kind, JSON.stringify({ ...opts, luck: [], can_push: false }), r.id, r.push_reason, r.push_warning, this.nextRev(),
          )
          .one().id;
        out.push({ ...msg, roll: this.rollInfo(this.rollRow(id)!) });
      });
      this.afterFinalRoll(c.id, out.at(-1)!.id, c.name);
    }
    return { roll: this.rollInfo(this.rollRow(r.id)!), messages: out };
  }

  // ======================= character state (7.3) =======================

  /** The player's own sheet in this match (or any, for the admin): render, state, history. */
  characterView(characterId: string, keyHash: string | null) {
    if (keyHash !== null && this.seatOf(keyHash)?.character_id !== characterId) {
      throw new Error("forbidden: puoi vedere solo la scheda del tuo personaggio");
    }
    return this.viewOf(characterId);
  }

  private async viewOf(characterId: string) {
    const c = await this.playable(characterId);
    this.ensureState(c);
    const state = this.loadState(c.id);
    const history = this.sql
      .exec("SELECT key, old_json, new_json, source, reason, created_at FROM character_state_history WHERE character_id = ? ORDER BY id DESC LIMIT 50", c.id)
      .toArray();
    const cat = (await this.campaign().approvedRollables()) as unknown as RollableCatalog | null;
    const base = cat ? baseSkills(cat, c.template, c.data, state) : [];
    return {
      character: { id: c.id, name: c.name, concept: c.concept, color: c.color, verified: c.verified },
      // The skills with points are in the render; the ones at base value come apart (two blocks in the UI).
      render: renderSheet(c.template, c.data, state, { mode: "full", name: c.name, concept: c.concept, verified: c.verified }),
      base_skills: base,
      // The same sheet as data, for the match page (groups, fields, current values and their limits).
      sheet: sheetView(c.template, c.data, state),
      name_field: c.template.name_field,
      concept_field: c.template.concept_field ?? null,
      roll_options: rollOptions(c.template, c.data, state, cat),
      check_modifiers: c.template.dice_system === "d100_levels" ? CHECK_MODIFIERS : [],
      // Where the Luck points are, for the choice after a failed check (rulebook p. 99).
      luck_key: c.template.dice_system === "d100_levels" ? luckStateKey(c.template) : null,
      // 7.5: what the character has played, regenerated at each chapter (Phase 4).
      // The skills used with success so far, and whether it is time to see what they have taught (p. 94).
      growth: { ticks: (this.growthOf(c.id)?.done ? [] : this.ticksFor(c, cat)).map((k) => ({ name: k.name, value: k.value, names: [k.name, ...k.rows.map((r) => r.name)] })), open: !!this.scenarioOver() && !this.growthOf(c.id)?.done && !this.fallenIds().includes(c.id), done: !!this.growthOf(c.id)?.done },
      profile: this.latestProfile(c.id) ?? null,
      // Items gained or lost in this match (Riccardo, 20/12/2026); the starting ones are on the sheet.
      items: (loadWorld(this.sql)[inventoryKey(c.name)] as InventoryItem[] | undefined) ?? [],
      state,
      history,
    };
  }

  /** The admin changes a dynamic value by hand (7.3): validated, clamped, recorded, announced. */
  async adminSetState(characterId: string, key: string, value: unknown, reason: string) {
    const c = await this.playable(characterId);
    this.ctx.storage.transactionSync(() => {
      this.ensureState(c);
      const state = this.loadState(c.id);
      const next = validateStateValue(c.template, c.data, state, key, value);
      const prev = state[key] ?? null;
      this.sql.exec(
        "INSERT INTO character_state (character_id, key, value_json) VALUES (?, ?, ?) ON CONFLICT(character_id, key) DO UPDATE SET value_json = excluded.value_json",
        c.id, key, JSON.stringify(next),
      );
      this.sql.exec(
        "INSERT INTO character_state_history (character_id, key, old_json, new_json, source, reason, created_at) VALUES (?, ?, ?, ?, 'admin', ?, ?)",
        c.id, key, JSON.stringify(prev), JSON.stringify(next), reason, now(),
      );
      const label = fieldByPath(c.template, key)?.label ?? key;
      this.statEvent(c, key, prev, next, reason, `${c.name}: ${label} ${String(prev)} → ${String(next)} (${reason})`, null);
    });
    return this.characterView(characterId, null);
  }

  // ======================= Phase 4: jobs, LLM, usage =======================

  private jobQueue?: JobQueue;
  private get jobs(): JobQueue {
    this.jobQueue ??= new JobQueue(
      this.ctx.storage,
      {
        run_turn: (p) => this.runTurn(Number(p.turn_id)),
        archive_turn: (p) => this.archiveTurn(Number(p.turn_id)),
        embed_facts: () => this.embedFacts(),
        summarize_chapter: () => this.summarizeChapter(),
        update_profiles: (p) => this.updateProfiles(p.character_ids as string[]),
        // The turns go on meanwhile: nobody waits for the plan, the next scenes (minutes, since they are thought through) or the agendas.
        update_master_plan: (_p, _job, slice) => this.jobs.alongside(this.updateMasterPlan(), TURNS_LIVE, slice),
        npc_agendas: (_p, _job, slice) => this.jobs.alongside(this.updateAgendas(), TURNS_LIVE, slice),
        oog_answer: (p) => this.answerOog(Number(p.message_id)),
        god_turn: (p) => this.runGod(Number(p.turn_id)),
        god_undo: (p) => this.undoGodSheets(Number(p.turn_id)),
        rebuild_memory: (_p, _job, slice) => this.rebuildMemory(slice),
        prepare_session: async (p, _job, slice) => void (await this.jobs.alongside(this.prepareSession(p.trigger as PrepTrigger, null), TURNS_LIVE, slice)),
        character_entry: (p) => this.runEntry(String(p.character_id)),
        intro: (p, _job, slice) => this.jobs.alongside(this.intro.run(String(p.who)), LIVE, slice),
        // Pokérole (games/pokerole/story.ts)
        pk_turn: (p) => this.story.runTurn(Number(p.turn_id)),
        pk_battle_tell: (p) => this.story.tellRounds(String(p.trainer), String(p.battle)),
        pk_battle_try: (p) => this.story.judgeTry(String(p.trainer), String(p.battle), Number(p.at)),
        pk_battle_moment: (p) => this.story.speakUp(String(p.trainer), String(p.battle), (p.facts as string[] | undefined) ?? [], !!p.worn),
        pk_evolution: (p) => this.story.tellEvolution(Number(p.message_id), String(p.trainer), String(p.pokemon), String(p.from)),
        // Nobody at the table waits for these: the turns go on meanwhile.
        pk_plan: (_p, _job, slice) => this.jobs.alongside(this.story.director.runPlan(), PK_LIVE, slice),
        pk_prep: (p, _job, slice) => this.jobs.alongside(this.story.director.runPrep(p.trigger as PrepTrigger), PK_LIVE, slice),
        pk_agendas: (_p, _job, slice) => this.jobs.alongside(this.story.director.runAgendas(), PK_LIVE, slice),
        pk_summary: (_p, _job, slice) => this.jobs.alongside(this.story.summarize(), PK_LIVE, slice),
        pk_embed: (_p, _job, slice) => this.jobs.alongside(this.story.director.embed(), PK_LIVE, slice),
        pk_goals: (_p, _job, slice) => this.jobs.alongside(this.story.proposeGoals(), PK_LIVE, slice),
        pk_road: (p, _job, slice) => this.jobs.alongside(this.story.writeRoad(String(p.road)), PK_LIVE, slice),
        pk_oog: (p) => this.story.answer(Number(p.message_id)),
      },
      this.env.JOB_SLICE_MS !== undefined ? Number(this.env.JOB_SLICE_MS) : undefined,
    );
    return this.jobQueue;
  }

  async alarm(): Promise<void> {
    await this.jobs.runDue();
    await this.remindIfDue();
  }

  private logUsage(u: UsageRecord, turnId: number | null) {
    this.sql.exec(
      `INSERT INTO usage_log (turn_id, role, prompt_version, model, provider, prompt_tokens, completion_tokens, cached_tokens,
        reasoning_tokens, estimated_prompt_tokens, cost_usd, latency_ms, ok, error, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      turnId, u.role, u.prompt_version, u.model, u.provider, u.prompt_tokens, u.completion_tokens, u.cached_tokens,
      u.reasoning_tokens, u.estimated_prompt_tokens, u.cost_usd, u.latency_ms, u.ok ? 1 : 0, u.error, now(),
    );
  }

  /** One LLM call, logged in this match's usage_log (plan 10.6: failed calls too). */
  private async llm(
    role: string,
    version: string,
    system: string,
    user: string,
    o: { maxTokens: number; temperature: number; topP?: number; json?: boolean; turnId?: number | null; reasoning?: Effort },
  ): Promise<string> {
    // The last barrier (registry.ts): no id of a person reaches a model, in either game. One that does is a mistake to be found.
    const known = this.cast();
    const cast = [...known, ...loadPeople(this.sql).filter((p) => !known.some((c) => c.id === p.id))];
    const leaked = idsIn(user, cast);
    if (leaked.length) {
      console.warn(`id_leak: ${role} ${version}, ${leaked.length}`);
      setMeta(this.sql, "id_leaks", JSON.stringify([...(JSON.parse(getMeta(this.sql, "id_leaks") ?? "[]") as object[]), { role, version, count: leaked.length, at: now() }].slice(-20)));
      user = withoutIds(user, cast);
    }
    const ask = (reasoning: Effort | undefined) => chat(
      llmConfig(this.env),
      {
        role, promptVersion: version, maxTokens: o.maxTokens, temperature: o.temperature, topP: o.topP, json: o.json, reasoningEffort: reasoning,
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
        sessionId: getMeta(this.sql, "hf_session_id") ?? undefined,
      },
      (u) => this.logUsage(u, o.turnId ?? null),
    );
    try {
      const res = await ask(o.reasoning);
      // Thinking has eaten the room of the telling: nobody reads half a story.
      if (!o.reasoning || res.finishReason !== "length" || (o.json && o.reasoning !== THINK.wide)) return res.text;
    } catch (err) {
      if (!o.reasoning || !(err instanceof LlmError) || err.code !== "empty_output") throw err;
    }
    // The longest thinking has run away: once more with less of it, before none at all (in the trial of 1/1/2027, one
    // preparation in three came out of no thinking).
    if (o.reasoning === THINK.wide) {
      try {
        const res = await ask(THINK.telling);
        if (o.json || res.finishReason !== "length") return res.text;
      } catch (err) {
        if (!(err instanceof LlmError) || err.code !== "empty_output") throw err;
      }
    }
    return (await ask(undefined)).text;
  }

  /** Every character this match has ever known by name, trainers included: for what goes to a model and comes back. */
  private cast(): { id: string; name: string }[] {
    const known = this.sql.exec<{ id: string; name: string }>("SELECT substr(key, 6) AS id, value AS name FROM meta WHERE key LIKE 'name:%' ORDER BY rowid").toArray();
    const trainers = this.sql.exec<{ id: string; name: string }>("SELECT id, json_extract(data_json, '$.name') AS name FROM pk_trainers ORDER BY rowid").toArray();
    return [...known, ...trainers.filter((t) => t.name && !known.some((k) => k.id === t.id))];
  }

  private setting(key: string, fallback: number): number {
    const v = Number(getMeta(this.sql, key));
    return Number.isFinite(v) && v > 0 ? v : fallback;
  }

  // ======================= the turn (10.1, 10.2) =======================

  private runningTurn(): TurnRow | undefined {
    const t = this.sql.exec<TurnRow>("SELECT * FROM turns WHERE status = 'running' ORDER BY id DESC LIMIT 1").toArray()[0];
    // 10.1: a turn running for more than 5 minutes (a stuck LLM call) fails at the next request.
    if (t && Date.now() - Date.parse(t.started_at) > (t.mode === "opening" ? 3 * TURN_STALE_MS : TURN_STALE_MS)) {
      this.failTurn(t.id, "Il turno è rimasto bloccato più di 5 minuti");
      return undefined;
    }
    return t;
  }

  private failTurn(turnId: number, error: string) {
    this.sql.exec("UPDATE turns SET status = 'failed', error = ?, finished_at = ? WHERE id = ? AND status = 'running'", error.slice(0, 500), now(), turnId);
  }

  /**
   * Creates a turn and queues it. Synchronous: callers check the lock and insert in one block after
   * their last await, so two players cannot both start a turn (409 turn_in_progress for the second).
   */
  private startTurn(mode: "narrative" | "roll" | "opening" | "resume", actor: string, triggerMessageId: number | null): TurnRow {
    this.requirePlayable();
    if (this.runningTurn()) throw new Error("turn_in_progress: il Master sta già rispondendo");
    const id = this.sql
      .exec<{ id: number }>(
        "INSERT INTO turns (status, mode, actor_character_id, trigger_message_id, step, started_at) VALUES ('running', ?, ?, ?, 'queued', ?) RETURNING id",
        mode, actor, triggerMessageId, now(),
      )
      .one().id;
    if (mode === "narrative" && triggerMessageId) this.sql.exec("UPDATE messages SET turn_id = ? WHERE id = ?", id, triggerMessageId);
    void this.jobs.enqueue("run_turn", { turn_id: id });
    return this.turnRow(id)!;
  }

  private turnRow(id: number): TurnRow | undefined {
    return this.sql.exec<TurnRow>("SELECT * FROM turns WHERE id = ?", id).toArray()[0];
  }

  /** The turn the page shows: the one running, or the last one if it failed. */
  turnStatus(): TurnInfo | null {
    const t = this.runningTurn() ?? this.sql.exec<TurnRow>("SELECT * FROM turns WHERE status <> 'undone' ORDER BY id DESC LIMIT 1").toArray()[0];
    if (!t) return null;
    const name = this.sql.exec<{ display_name: string | null }>("SELECT display_name FROM messages WHERE character_id = ? AND role = 'player' ORDER BY id DESC LIMIT 1", t.actor_character_id).toArray()[0];
    return { id: t.id, status: t.status, mode: t.mode, actor_character_id: t.actor_character_id, actor_name: this.characterName(t.actor_character_id) ?? name?.display_name ?? null, error: t.error, started_at: t.started_at };
  }

  private characterName(id: string): string | null {
    return this.sql.exec<{ display_name: string | null }>(
      "SELECT display_name FROM messages WHERE character_id = ? AND role = 'player' AND display_name IS NOT NULL ORDER BY id DESC LIMIT 1", id,
    ).toArray()[0]?.display_name ?? getMeta(this.sql, `name:${id}`);
  }

  /** A roll that is final starts a Master turn, unless one is running: the result is in its <recenti>. */
  private afterFinalRoll(characterId: string, messageId: number, name: string) {
    setMeta(this.sql, `name:${characterId}`, name);
    if (this.runningTurn()) return;
    // Out of a fight the Master waits for the other rolls he asked of the group (rounds, below).
    if (this.gathering()) this.startRound(characterId, messageId, { rolling: characterId });
    else this.startTurn("roll", characterId, messageId);
  }

  // ======================= rounds of declarations (Riccardo, 20/12/2026) =======================
  // "il master rispondesse solo dopo che tutti i giocatori hanno detto cosa vogliono fare. Tutti possono
  // vedere le risposte date anche dagli altri. Almeno che i giocatori non siano divisi: in quel caso può
  // aspettare l'azione di quel singolo giocatore." In a fight the order of the fight decides instead.

  /** Rounds apply once the story has begun and while no fight is on. */
  private gathering(): boolean {
    const w = loadWorld(this.sql);
    return this.storyBegun() && !w[COMBAT_KEY] && !w[CHASE_KEY];
  }

  /** The groups that can play, each once. */
  private parties(world = loadWorld(this.sql)): string[][] {
    const seen = new Set<string>();
    return this.activePcIds().flatMap((id) => {
      if (seen.has(id)) return [];
      const g = this.groupOf(id, world).filter((x) => !seen.has(x));
      for (const x of g) seen.add(x);
      return [g];
    });
  }

  /** A divided party: the one group whose word it is (alternate.ts). Everyone's, when there is one group. */
  private withWord(all: string[][]): string[][] {
    if (all.length < 2) return all;
    // Whoever still has dice to throw ends that first: the others wait.
    const dice = all.filter((g) => this.roundOf(g).asked);
    const parties = dice.length ? dice : all;
    if (parties.length < 2) return parties;
    // The Master has said it: he stays with those he was speaking to, until he cuts to the others (Riccardo, 01/01/2027).
    const word = wordOf(this.masterWords(this.lastMasterId()), parties.map((g) => g.map((id) => this.characterName(id) ?? "")));
    if (word !== undefined) return [parties[word]!];
    const clock = readClock(loadWorld(this.sql));
    const turns = this.turnsOfGroups(parties);
    const next = nextGroup(parties.map((g, i) => ({ key: String(i), time: clock ? minutesBetween("1900-01-01T00:00", timeOf(clock, g.map((id) => this.characterName(id) ?? ""))) : 0, last: turns[i]!.last, row: turns[i]!.row })));
    return parties.filter((_, i) => next === String(i));
  }

  /** What the Master wrote, and who it was for. */
  private masterWords(id: number): { content: string; scene_for?: string[]; next_for?: string[] } | undefined {
    const m = this.sql.exec<{ content: string; meta_json: string | null }>("SELECT content, meta_json FROM messages WHERE id = ?", id).toArray()[0];
    const meta = (m?.meta_json ? JSON.parse(m.meta_json) : {}) as { scene_for?: string[]; next_for?: string[] };
    return m && { content: m.content, scene_for: meta.scene_for, next_for: meta.next_for };
  }

  /** For each group: its last turn, how many it has had in a row, and how many the others have had since. */
  private turnsOfGroups(parties: string[][]): { last: number; row: number; waits: number }[] {
    // Who has played in each of the latest turns.
    const turns = this.sql.exec<{ t: number; c: string }>(
      "SELECT DISTINCT m.turn_id AS t, m.character_id AS c FROM messages m JOIN turns x ON x.id = m.turn_id WHERE x.status = 'done' AND x.mode IN ('narrative','roll') AND m.role = 'player' AND m.hidden = 0 AND m.character_id IS NOT NULL ORDER BY m.turn_id DESC LIMIT 60",
    ).toArray();
    const ids = [...new Set(turns.map((x) => x.t))];
    const played = (g: string[], t: number) => turns.some((x) => x.t === t && g.includes(x.c));
    return parties.map((g) => {
      // A turn they were in together belongs to nobody.
      const stop = ids.findIndex((t) => !played(g, t) || parties.some((o) => o !== g && played(o, t)));
      const last = ids.findIndex((t) => played(g, t));
      return { last: ids[last] ?? 0, row: stop < 0 ? ids.length : stop, waits: last < 0 ? ids.length : last };
    });
  }

  /**
   * Who is on stage while this PC's group is not (Riccardo, 29/12/2026: the others may only write out of game);
   * null = they may play. In a fight or a chase the scene is of the group that is in it.
   */
  private offStage(id: string, world = loadWorld(this.sql)): string[] | null {
    const parties = this.storyBegun() ? this.parties(world) : [];
    if (parties.length < 2 || !parties.some((g) => g.includes(id))) return null;
    let on: string[][];
    if (this.gathering()) on = this.withWord(parties);
    else {
      const order = ((world[COMBAT_KEY] ?? world[CHASE_KEY]) as { ordine?: { nome: string; tipo: string }[] }).ordine ?? [];
      const inIt = (x: string) => order.some((o) => o.tipo === "pg" && sameName(o.nome, this.characterName(x) ?? ""));
      on = parties.filter((g) => g.some(inIt));
    }
    return !on.length || on.some((g) => g.includes(id)) ? null : [...new Set(on.flat())].map((x) => this.characterName(x) ?? "?");
  }

  /** The word has passed: a group that had already said everything gets its answer. */
  private playWaiting() {
    if (this.runningTurn() || !this.gathering()) return;
    const parties = this.parties();
    if (parties.length < 2) return;
    for (const g of this.withWord(parties)) {
      const r = this.roundOf(g);
      const m = r.said.at(-1);
      if (m && !r.waiting.length && this.startRound(m.character_id, m.id)) return;
    }
  }

  /** The PCs that play now: seated, alive, not waiting for their entry. */
  private activePcIds(): string[] {
    return this.playingPcIds().filter((id) => !this.busyNow(id));
  }

  /** Those at something long too. */
  private playingPcIds(): string[] {
    const fallen = new Set(this.fallenIds());
    const entering = new Set(this.sql.exec<{ character_id: string }>("SELECT character_id FROM entries WHERE status = 'pending'").toArray().map((r) => r.character_id));
    return this.pcIds().filter((id) => !fallen.has(id) && !entering.has(id));
  }

  /** The world changes: a position always goes under the one key of who it is of (whereabouts.ts). */
  private setPlaced(key: string, value: unknown, turnId: number | null, source: Parameters<typeof setWorld>[4]) {
    if (!key.startsWith("posizione.")) return setWorld(this.sql, key, value, turnId, source);
    const party = [...this.playingPcIds(), ...this.partyNpcIds()].flatMap((id) => this.characterName(id) ?? []);
    const at = filePosition(loadWorld(this.sql), key, value, party);
    for (const k of at.drop) setWorld(this.sql, k, null, turnId, source);
    setWorld(this.sql, at.key, value, turnId, source);
  }
  /** Where a PC is (the archivist's posizione.<name>), normalized; null when unknown. */
  private placeOf(id: string, world: Record<string, unknown>): string | null {
    const name = this.characterName(id);
    if (!name) return null;
    return positionIn(world, name).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim() || null;
  }

  /**
   * The PCs in the same place as this one. A PC whose place is unknown is with everyone; a place inside the
   * other ("portone della biblioteca" and "biblioteca") is the same; two PCs both in scena.presenti are
   * together (async test, 20/12/2026: two ways of writing the library split the party, and the Master
   * answered each player at once).
   */
  private groupOf(id: string, world = loadWorld(this.sql)): string[] {
    const here = this.placeOf(id, world);
    const norm = (x: string) => x.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
    const present = Array.isArray(world["scena.presenti"]) ? (world["scena.presenti"] as unknown[]).filter((x): x is string => typeof x === "string").map(norm) : [];
    const inScene = (x: string) => {
      const n = norm(this.characterName(x) ?? "");
      return !!n && present.some((p) => p === n || p.split(" ")[0] === n.split(" ")[0]);
    };
    const out = this.activePcIds().filter((x) => {
      const p = this.placeOf(x, world);
      return x === id || !here || !p || p === here || p.includes(here) || here.includes(p) || (inScene(id) && inScene(x));
    });
    return out.includes(id) ? out : [id, ...out];
  }

  private busyNow(id: string): (Busy<string> & { name: string }) | undefined {
    return (loadWorld(this.sql)[BUSY_KEY] as Record<string, Busy<string> & { name: string }> | undefined)?.[id];
  }
  private asks(): PendingAsk[] {
    const v = loadWorld(this.sql)[ASK_KEY];
    return Array.isArray(v) ? (v as PendingAsk[]) : [];
  }
  /** What is still to be answered in this group. */
  private askIn(group: string[]): PendingAsk | undefined {
    return this.asks().find((a) => a.asks.some((x) => group.includes(x.id)) || a.others.some((x) => group.includes(x)));
  }
  /** They think better of it: that play is gone, and they are awaited for another one. */
  private dropAsk(ask: PendingAsk, id: string) {
    const next = { asks: ask.asks.filter((x) => x.id !== id), others: [...new Set([...ask.others, id])], kept: ask.kept.filter((x) => x.id !== id) };
    setWorld(this.sql, ASK_KEY, this.asks().map((a) => (a.asks.some((x) => x.id === id) ? next : a)), null, "archivist");
  }

  /** "Smetti prima": what was being done is not finished, and gives nothing. */
  stopLong(keyHash: string) {
    const seat = this.seatOf(keyHash);
    if (!seat) throw new Error("character_required: scegli un personaggio prima di scrivere");
    if (this.runningTurn()) throw new Error("turn_in_progress: il Master sta rispondendo, aspetta il suo turno");
    const b = this.busyNow(seat.character_id);
    if (!b) throw new Error("bad_request: non hai niente da interrompere");
    const { [seat.character_id]: _gone, ...rest } = loadWorld(this.sql)[BUSY_KEY] as Record<string, unknown>;
    this.ctx.storage.transactionSync(() => {
      setWorld(this.sql, BUSY_KEY, Object.keys(rest).length ? rest : null, null, "archivist");
      this.systemMessage(`${b.name} smette prima del tempo${b.what ? `: ${b.what}` : ""}. Non è finito, e non ha ottenuto niente.`, null);
    });
    return { turn: this.turnStatus() };
  }

  /** The last message of the Master; with a group, the last one that was for them (another group's is not). */
  private lastMasterId(group?: string[]): number {
    if (group) {
      const names = group.map((id) => this.characterName(id));
      const rows = this.sql.exec<{ id: number; meta_json: string | null }>("SELECT id, meta_json FROM messages WHERE role = 'master' AND hidden = 0 ORDER BY id DESC LIMIT 60").toArray();
      const own = rows.find((r) => {
        const to = r.meta_json ? (JSON.parse(r.meta_json) as { scene_for?: string[] }).scene_for : undefined;
        return !to?.length || to.some((n) => names.includes(n));
      });
      if (own) return own.id;
    }
    return this.sql.exec<{ id: number | null }>("SELECT max(id) AS id FROM messages WHERE role = 'master' AND hidden = 0").one().id ?? 0;
  }

  /**
   * The round of a group since the Master's last message. When he asked for rolls the round waits for
   * those rolls; otherwise for one declaration from every PC of the group. `rolling` has just rolled
   * (its request is closed a moment later).
   */
  private roundOf(group: string[], rolling?: string) {
    const since = this.lastMasterId(group);
    const said = this.sql
      .exec<{ id: number; character_id: string; meta_json: string | null }>("SELECT id, character_id, meta_json FROM messages WHERE role = 'player' AND hidden = 0 AND closed = 0 AND turn_id IS NULL AND id > ? ORDER BY id", since)
      .toArray().filter((m) => group.includes(m.character_id));
    const rolls = this.sql
      .exec<{ character_id: string | null; status: string; message_id: number }>("SELECT character_id, status, message_id FROM rolls WHERE message_id > ? ORDER BY id", since)
      .toArray().filter((r) => !!r.character_id && group.includes(r.character_id));
    const master = this.sql.exec<{ meta_json: string | null }>("SELECT meta_json FROM messages WHERE id = ?", this.lastMasterId()).toArray()[0];
    const asked = ((master?.meta_json ? JSON.parse(master.meta_json) : {}) as { roll_requests?: RollRequest[] }).roll_requests ?? [];
    const askedHere = asked.some((r) => group.includes(r.character_id));
    const waiting = new Set<string>();
    // Something long was asked about: only its answer, and what the others do in the meantime.
    const long = askedHere ? undefined : this.askIn(group);
    const open = long && (long.others.length > 0 || long.asks.some((x) => !x.yes));
    for (const r of rolls) if (r.status === "pending" || r.status === "push_requested") waiting.add(r.character_id!);
    for (const id of group) {
      // A player who writes instead of rolling has chosen what to do: not awaited.
      const spoke = said.some((m) => m.character_id === id);
      if (open) {
        if (!spoke && (long.others.includes(id) || long.asks.some((x) => x.id === id && !x.yes))) waiting.add(id);
        continue;
      }
      if (!spoke && (!askedHere || (id !== rolling && this.openRollRequests(id).length > 0))) waiting.add(id);
    }
    const rolled = rolls.filter((r) => r.status === "final" || r.status === "pushed");
    return { said, rolled, asked: askedHere, long: open ? long : undefined, waiting: group.filter((id) => waiting.has(id)) };
  }

  /**
   * Starts the Master's turn of a round once nobody of the group is awaited (or when someone says to go
   * on without them: no timer, a person decides). Every declaration of the round goes in the turn.
   */
  private startRound(actor: string, triggerId: number, o: { rolling?: string; force?: boolean } = {}): TurnRow | null {
    const r = this.roundOf(this.groupOf(actor), o.rolling);
    if (!o.force && r.waiting.length) return null;
    // Another group has the word: what they have said is kept, and answered when it is theirs. Dice are never kept waiting.
    if (!o.force && !r.rolled.length && !r.asked && !this.withWord(this.parties()).some((g) => g.includes(actor))) return null;
    // Everyone of the group chose "Non faccio nulla" (Riccardo, 20/12/2026): the story does not move, and
    // the Master is not called. The round starts again.
    // With somebody at something long, or a play that has had no answer yet, to wait is a play too: the time passes.
    const goesOn = !!r.long?.asks.some((x) => x.yes) || !!r.long?.kept.length || this.playingPcIds().some((id) => this.busyNow(id))
      // With another group elsewhere too: their hour passes, and the word goes on.
      || this.parties().length > 1;
    if (r.said.length && !r.rolled.length && !goesOn && r.said.every((m) => isPass(m.meta_json))) {
      for (const m of r.said) this.sql.exec("UPDATE messages SET closed = 1 WHERE id = ?", m.id);
      const names = [...new Set(r.said.map((m) => this.characterName(m.character_id) ?? "?"))];
      this.systemEvent(
        `Nessuno fa niente (${names.join(", ")}): la storia resta ferma qui. Scrivete di nuovo cosa fanno i vostri personaggi.`,
        null, { kind: "round", phase: "all_passed", who: names }, null,
      );
      return null;
    }
    const t = this.startTurn(r.rolled.length ? "roll" : "narrative", actor, triggerId);
    for (const m of r.said) this.sql.exec("UPDATE messages SET turn_id = ? WHERE id = ?", t.id, m.id);
    return t;
  }

  /** "Fai rispondere il Master": a player of the group, or the admin, sends the round as it is. */
  proceed(keyHash: string | null): { turn: TurnInfo | null } {
    if (this.runningTurn()) throw new Error("turn_in_progress: il Master sta già rispondendo");
    if (!this.gathering()) throw new Error("bad_request: adesso il Master non sta aspettando un giro di azioni");
    // Play by post (Riccardo, 20/12/2026): "solo dopo che hanno risposto tutti la storia va avanti". Only
    // the admin sends a round as it is, for a PC whose player is gone.
    if (keyHash) throw new Error("forbidden: il Master risponde quando hanno risposto tutti; solo l'admin può farlo rispondere prima");
    const seat = undefined as SeatRow | undefined;
    // Each group since its own last answer.
    const since = Math.min(this.lastMasterId(), ...this.activePcIds().map((id) => this.lastMasterId(this.groupOf(id))));
    const group = seat ? this.groupOf(seat.character_id) : null;
    const last = this.sql
      .exec<{ id: number; character_id: string }>(
        `SELECT id, character_id FROM messages WHERE hidden = 0 AND id > ? AND character_id IS NOT NULL AND
           ((role = 'player' AND turn_id IS NULL AND closed = 0) OR id IN (SELECT message_id FROM rolls WHERE status IN ('final','pushed'))) ORDER BY id DESC`, since,
      )
      .toArray().find((m) => !group || group.includes(m.character_id));
    // Plays kept for an answer that does not come: whoever has not answered has thought better of it.
    const kept = this.asks().flatMap((a) => a.kept.filter((k) => !a.asks.some((x) => x.id === k.id && !x.yes)))[0];
    if (!last && !kept) throw new Error("bad_request: nessuno ha ancora detto cosa fa");
    this.ctx.storage.transactionSync(() => {
      const id = last?.id ?? this.sql.exec<{ id: number }>("INSERT INTO messages (role, content, created_at) VALUES ('system', 'Si va avanti senza aspettare gli altri.', ?) RETURNING id", now()).one().id;
      this.startRound(last?.character_id ?? kept!.id, id, { force: true });
    });
    return { turn: this.turnStatus() };
  }

  /** For the page: each group with its round under way, who has spoken and who is awaited. */
  private roundInfo(): { declared: string[]; waiting: string[]; rolls: boolean }[] | null {
    if (!this.gathering() || this.runningTurn()) return null;
    const world = loadWorld(this.sql);
    const seen = new Set<string>();
    const out: { declared: string[]; waiting: string[]; rolls: boolean }[] = [];
    for (const id of this.activePcIds()) {
      if (seen.has(id)) continue;
      const group = this.groupOf(id, world);
      for (const g of group) seen.add(g);
      const r = this.roundOf(group);
      if (!r.said.length && !r.asked && !r.long) continue;
      const name = (x: string) => this.characterName(x) ?? x;
      out.push({ declared: [...new Set(r.said.map((m) => name(m.character_id)))], waiting: r.waiting.map(name), rolls: r.asked });
    }
    return out.length ? out : null;
  }

  /** Where the others are, for this group's turn; and how many turns in a row this group has had, this one included. */
  private otherGroups(group: string[], world: Record<string, unknown>): { others: Apart[]; row: number } {
    const clock = readClock(world);
    const names = (g: string[]) => g.map((id) => this.characterName(id) ?? "?");
    const own = clock ? timeOf(clock, names(group)) : "";
    const parties = this.parties(world).filter((g) => !g.some((x) => group.includes(x)));
    if (!parties.length) return { others: [], row: 1 };
    const turns = this.turnsOfGroups([group, ...parties]);
    return {
      row: turns[0]!.row + 1,
      others: parties.map((g, i) => {
        const at = clock ? timeOf(clock, names(g)) : "";
        return {
          names: names(g), place: positionIn(world, names(g)[0]!), at: at ? `le ${at.slice(11)}` : "", ahead: at && own ? minutesBetween(own, at) : 0,
          waits: turns[i + 1]!.waits, left: leftAt(this.masterWords(this.lastMasterId(g)), names(g)),
        };
      }),
    };
  }

  /** For the page: where and when the story is, each group on its own, and which of them is playing. */
  tableInfo() {
    if (!this.storyBegun()) return null;
    const world = loadWorld(this.sql);
    const clock = readClock(world);
    const name = (id: string) => this.characterName(id) ?? "?";
    const at = (names: string[]) => (clock ? sayTime(timeOf(clock, names)) : "");
    const where = (id: string) => {
      return positionIn(world, name(id)) || (typeof world["scena.luogo"] === "string" ? String(world["scena.luogo"]) : "");
    };
    const running = this.runningTurn();
    const seen = new Set<string>();
    const groups: { place: string; time: string; who: string[]; busy: { what: string; until: string } | null; playing: boolean; next?: boolean }[] = [];
    const fight = !this.gathering();
    const word = this.withWord(this.parties(world));
    for (const id of this.activePcIds()) {
      if (seen.has(id)) continue;
      const group = this.groupOf(id, world);
      for (const g of group) seen.add(g);
      const names = group.map(name);
      groups.push({ place: where(id), time: at(names), who: names, busy: null, playing: running ? group.includes(running.actor_character_id) : fight ? group.some((x) => this.awaitedPcIds().includes(x)) : word.some((g) => g.includes(id)) || this.roundOf(group).asked, ...(!running && this.offStage(id, world) ? { next: false } : {}) });
    }
    for (const id of this.playingPcIds()) {
      const b = this.busyNow(id);
      if (b) groups.push({ place: b.where || where(id), time: at([name(id)]), who: [name(id)], busy: { what: b.what, until: sayTime(b.until) }, playing: false });
    }
    const long = this.asks().filter((a) => a.asks.length).map((a) => {
      const since = this.lastMasterId([...a.asks.map((x) => x.id), ...a.others]);
      const yes = (x: string) => this.sql.exec("SELECT 1 FROM messages WHERE id > ? AND character_id = ? AND role = 'player' AND hidden = 0 AND closed = 0 AND meta_json LIKE '%\"long\":true%'", since, x).toArray().length > 0;
      const from = clock ? timeOf(clock, a.asks.map((x) => x.name)) : "";
      return { asks: a.asks.map((x) => ({ character_id: x.id, name: x.name, what: x.what, time: sayLong(x.minutes), until: from ? sayTime(addMinutes(from, x.minutes)) : "", yes: x.yes || yes(x.id) })), others: a.others.map(name) };
    });
    const over = !!this.scenarioOver();
    return { groups, long, luck: this.luckWaiting(), over, looks_over: !over && this.looksOver() };
  }

  /** The actions of a round for the Master: every player's words, and the rolls just made. */
  private roundAction(turn: TurnRow): { text: string; actors: string[] } | null {
    if (loadWorld(this.sql)[COMBAT_KEY] || loadWorld(this.sql)[CHASE_KEY]) return null;
    const said = this.sql
      .exec<{ character_id: string; display_name: string | null; content: string }>("SELECT character_id, display_name, content FROM messages WHERE turn_id = ? AND role = 'player' AND hidden = 0 ORDER BY id", turn.id)
      .toArray();
    const group = this.groupOf(turn.actor_character_id);
    const since = this.lastMasterId(group);
    const rolls = turn.mode === "roll"
      ? this.sql.exec<{ character_id: string; content: string }>(
        "SELECT m.character_id, m.content || " + LUCKY + " AS content FROM rolls r JOIN messages m ON m.id = r.message_id WHERE r.message_id > ? AND r.status IN ('final','pushed') AND m.hidden = 0 AND m.character_id IS NOT NULL ORDER BY r.id", since,
      ).toArray().filter((r) => group.includes(r.character_id))
      : [];
    const actors = [...new Set([...said.map((m) => m.character_id), ...rolls.map((r) => r.character_id)])];
    if (actors.length < 2 && said.length < 2 && rolls.length < 2) return null;
    const name = (id: string, fallback: string | null) => this.characterName(id) ?? fallback ?? "Giocatore";
    return {
      actors,
      text: [
        "Giro di azioni: i giocatori hanno detto tutti cosa fanno i loro PG. Rispondi a ognuno, in un solo racconto, nell'ordine che ha più senso nella scena: nessuna azione resta senza risposta, e le azioni di uno possono cambiare quelle degli altri.",
        ...said.map((m) => `${name(m.character_id, m.display_name)}: ${m.content}`),
        rolls.length ? `Tiri appena fatti, che hai chiesto tu:\n${rolls.map((r) => `- ${r.content}`).join("\n")}\n${ROLL_CLARITY}` : "",
      ].filter(Boolean).join("\n"),
    };
  }

  /** Who the Master turns to after a god correction: whose turn it is in a fight, else the last to act. */
  private resumeActor(): string | null {
    const active = this.activePcIds();
    if (!active.length) return null;
    const world = loadWorld(this.sql);
    const cs = world[COMBAT_KEY] as CombatState | undefined;
    const ch = world[CHASE_KEY] as ChaseState | undefined;
    const w = cs ? waitingPc(cs, this.combatOut(world)) : ch?.fase === "in_corso" ? waitingPc(ch, this.chaseOut(world)) : undefined;
    if (w?.id && active.includes(w.id)) return w.id;
    const last = this.sql.exec<{ a: string }>("SELECT actor_character_id AS a FROM turns WHERE mode IN ('narrative','roll') AND status = 'done' ORDER BY id DESC LIMIT 1").toArray()[0]?.a;
    return last && active.includes(last) ? last : active[0]!;
  }

  private async runTurn(turnId: number): Promise<void> {
    const turn = this.turnRow(turnId);
    if (!turn || turn.status !== "running") return;
    try {
      const actor = await this.playable(turn.actor_character_id);
      const trigger = turn.trigger_message_id
        ? this.sql.exec<MessageRow>("SELECT * FROM messages WHERE id = ?", turn.trigger_message_id).toArray()[0]
        : undefined;
      // The opening needs a preparation: the Master reads the scenario ahead before the first scene.
      if (turn.mode === "opening" && !this.latestPrep() && getMeta(this.sql, "scenario_id")) {
        this.sql.exec("UPDATE turns SET step = 'prepare' WHERE id = ?", turnId);
        const ok = await this.prepareSession("inizio", turnId);
        if (!ok) throw new Error(`Preparazione della sessione non riuscita: ${getMeta(this.sql, "prep_error") ?? "errore"}`);
        if (this.turnRow(turnId)?.status !== "running") return;
      }
      const attackLines = turn.mode === "roll" ? await this.resolvePendingAttacks(turnId, actor, trigger?.id ?? null) : [];
      const told = turn.mode === "narrative" || turn.mode === "roll" ? this.roundAction(turn) : null;
      const actors = new Set([actor.id, ...(told?.actors ?? [])]);
      const action =
        turn.mode === "opening" ? [getMeta(this.sql, "scenario_id") ? OPENING_ACTION : OPENING_FREE, ((t) => (t ? `Punti di partenza decisi con i giocatori: rispettali. Ognuno comincia dal suo, e la scena li avvicina.\n${t}` : ""))(this.startsText(false))].filter(Boolean).join("\n\n")
        : turn.mode === "resume" ? resumeAction((JSON.parse(turn.constraints_json ?? "{}") as { resume?: { instruction?: string; done?: string[]; rewound?: boolean } }).resume)
        : told ? told.text
        : turn.mode === "roll" ? `${actor.name} ha appena tirato. ${trigger?.content ?? ""}${trigger ? this.luckOn(trigger.id) : ""}\n${ROLL_CLARITY}`
        : `${actor.name}: ${trigger?.content ?? ""}`;
      const ctx = await this.masterContext(actor, action, trigger?.id ?? null, { purpose: "master", turnId, mode: turn.mode, full: [...actors] });
      this.sql.exec("UPDATE turns SET step = 'narrate', context_json = ? WHERE id = ?", JSON.stringify(ctx.meta), turnId);
      // Close to the end, where it weighs most: the other players' PCs are theirs (seen on 20/12/2026: the
      // Master voiced another player's PC).
      // In the opening nobody acts: every seated PC is a player's.
      const watching = turn.mode === "opening" || turn.mode === "resume";
      const others = ctx.seated.filter((x) => watching || !actors.has(x.id)).map((x) => x.name);
      const guard = others.length
        ? `\n- ${others.join(", ")} ${others.length > 1 ? watching ? "sono PG dei giocatori" : "sono PG di altri giocatori: non parlano, non agiscono e non decidono" : "è il PG di un altro giocatore: non parla, non agisce e non decide"} in questo turno. Puoi solo dire ${others.length > 1 ? "dove sono" : "dov'è"} e cosa si vede.`
        : "";
      // Phase 5 (10.2): Plan → Narrate for every player message unless the admin chose otherwise; the
      // opening keeps the single call, which follows the session preparation.
      const planMode = (getMeta(this.sql, "plan_mode") ?? "always") as PlanMode;
      const usePlanner = turn.mode !== "opening" && turn.mode !== "resume" && (planMode === "always" ||
        (planMode === "auto" && autoNeedsPlanner(action, loadWorld(this.sql)["scena.combattimento"] === true, turn.mode === "roll" || this.lastMasterAskedRoll())));
      let out: TurnOutput | null = usePlanner ? await this.plannedTurn(turnId, turn, action, { ...ctx, attackLines }, guard) : null;
      if (!this.turnRow(turnId) || this.turnRow(turnId)!.status !== "running") return; // undone or failed meanwhile
      if (!out) {
        // 10.2.5, and the fallback of 10.6 when the planner fails twice.
        const raw = await this.llm("master", `${MASTER_V4.version}+${SINGLE_TAIL_V1.version}`, MASTER_V4.text, `${ctx.prompt}\n\n${SINGLE_TAIL_V1.text}${guard}`, {
          maxTokens: 2600 + THINK.room, /* a safety net, not a length (Riccardo, 22/12/2026: "non tagliare descrizioni") */ temperature: 0.95, topP: 0.95, turnId,
          reasoning: loadWorld(this.sql)[COMBAT_KEY] ? undefined : THINK.telling,
        });
        if (!this.turnRow(turnId) || this.turnRow(turnId)!.status !== "running") return;
        const { text: told, time: said } = takeTimeLine(raw);
        const at = advance(readClock(loadWorld(this.sql)), { adesso: said, minuti: null, fino_a: said },
          [...(turn.mode === "opening" ? ctx.seated.map((x) => x.name) : this.groupOf(turn.actor_character_id).map((id) => this.characterName(id) ?? "")), ...ctx.npcs.map((x) => x.name)].filter(Boolean),
          { usual: turn.mode === "narrative" ? 5 : 0, frozen: !!loadWorld(this.sql)[COMBAT_KEY] || !!loadWorld(this.sql)[CHASE_KEY] });
        out = { ...parseRollRequests(told, ctx.seated), meta: {}, ...(at ? { world: [[CLOCK_KEY, at.clock]], time: at } : {}) };
        const quiet = !loadWorld(this.sql)[COMBAT_KEY] && !loadWorld(this.sql)[CHASE_KEY];
        out.text = unveil(out.text, this.veil());
        if (quiet && !out.requests.length && !out.reactions.length) out.text = withInvite(out.text, turn.mode === "opening" ? ctx.seated.map((x) => x.name) : this.groupOf(turn.actor_character_id).map((id) => this.characterName(id)).filter((n): n is string => !!n));
        if (turn.mode !== "opening" && turn.mode !== "resume") {
          const cr = this.advanceCombat(turnId, actor.name, turn.mode, { actorRollPending: out.requests.some((r) => r.character_id === actor.id) });
          if (cr.meta) out.meta.combat = cr.meta;
        }
      }
      const { reactions } = out;
      let requests = out.requests;
      const text = requests.length ? noOdds(out.text) : out.text;
      // A roll the Master asked and nobody made yet stays asked (spell test, 20/12/2026: Ada's casting
      // roll vanished when the enemy's attack and her dodge made a new message). The PCs who acted in
      // this turn chose something else; a god correction and the opening start afresh.
      if (turn.mode === "narrative" || turn.mode === "roll") {
        const prev = this.sql.exec<{ meta_json: string | null }>("SELECT meta_json FROM messages WHERE role = 'master' AND hidden = 0 ORDER BY id DESC LIMIT 1").toArray()[0];
        const old = ((prev?.meta_json ? JSON.parse(prev.meta_json) : {}) as { roll_requests?: (RollRequest & { done?: boolean })[] }).roll_requests ?? [];
        const acted = turn.mode === "narrative" ? actors : new Set<string>();
        const keep = old.filter((r) => !r.done && !acted.has(r.character_id) && !requests.some((n) => n.character_id === r.character_id) && !this.fallenIds().includes(r.character_id));
        if (keep.length) requests = [...requests, ...keep.map(({ done: _d, ...r }) => r)];
      }
      if (!text.trim()) throw new Error("Il Master ha risposto senza testo");
      // Who this scene is for (Riccardo, 20/12/2026): when the party is divided, the PCs of the actor's
      // group, from the system's grouping, not from the LLM. Absent when the whole party is there.
      {
        const all = this.activePcIds();
        const group = this.groupOf(turn.actor_character_id).filter((id) => all.includes(id));
        if (all.length > 1 && group.length && group.length < all.length) {
          (out.meta as Record<string, unknown>).scene_for = group.map((id) => this.characterName(id) ?? id);
        }
      }
      // Date and time on top of every message (clock.ts).
      {
        const c = readClock(loadWorld(this.sql));
        const at = out.time ?? (c ? { from: timeOf(c, [actor.name]), to: timeOf(c, [actor.name]) } : null);
        if (at) out.meta.clock = { iso: at.to, text: sayTime(at.to), passed: sayPassed(at.from, at.to) };
      }
      const later = out.meta.refused ? [] : out.world ?? [];
      const shows = out.meta.refused ? [] : await this.resolveShows(out.shows ?? []);
      const created = now();
      this.ctx.storage.transactionSync(() => {
        this.sql.exec(
          "INSERT INTO messages (turn_id, role, character_id, display_name, content, created_at, meta_json) VALUES (?, 'master', NULL, 'Master', ?, ?, ?)",
          turnId, text, created,
          requests.length || reactions.length || Object.keys(out.meta).length
            ? JSON.stringify({ ...out.meta, ...(requests.length ? { roll_requests: requests } : {}), ...(reactions.length ? { reaction_requests: reactions } : {}) })
            : null,
        );
        for (const [k, v] of later) this.setPlaced(k, v, turnId, "archivist");
        for (const o of out.outcomes ?? []) this.systemEvent(o.text, o.character_id, { kind: "outcome", ok: o.ok }, turnId);
        const sentences = text.replace(/\s+/g, " ").match(/[^.!?…»]+[.!?…»]+/g) ?? [text];
        this.sql.exec(
          "INSERT OR REPLACE INTO style_memory (turn_id, first_sentence, last_sentence) VALUES (?, ?, ?)",
          turnId, sentences[0]!.trim().slice(0, 300), sentences.at(-1)!.trim().slice(0, 300),
        );
        // After the narration, the handouts it hands over (16.8 point 4).
        for (const img of shows) this.recordShown(img, turnId);
        // A refused action, or one that is only asked about, changes nothing in the story: nothing to archive.
        this.sql.exec("UPDATE turns SET status = 'done', step = 'done', finished_at = ?, archive_status = ? WHERE id = ?", now(), out.meta.refused || out.meta.long ? "done" : "queued", turnId);
      });
      this.ctx.storage.transactionSync(() => this.playWaiting());
      this.pushAfterMaster(text, requests.map((r) => r.character_id), reactions.map((r) => ({ id: r.character_id, attacker: r.attacker })));
      if (!out.meta.refused && !out.meta.long) await this.jobs.enqueue("archive_turn", { turn_id: turnId });
      if (!this.sql.exec("SELECT 1 FROM master_plans LIMIT 1").toArray().length) await this.queuePlan("start");
      // The turn is done whatever happens here: the next one offers it again.
      await this.offerLuck(turnId).catch((err) => console.warn("luck", err));
    } catch (err) {
      // 10.6: the lock is released, the player's message stays, "Riprova" for its author or the admin.
      this.failTurn(turnId, err instanceof LlmError && err.code === "credits_exhausted" ? "Crediti del provider LLM esauriti" : String(err instanceof Error ? err.message : err));
    }
  }

  /**
   * The PCs whose own words are in this turn: the author of a narrative turn, and in a round every PC
   * who declared (spell test, 20/12/2026: Ada's spell was dropped because Bruno spoke last). After a
   * roll, only those who also declared something.
   */
  private saidInTurn(turn: TurnRow): Set<string> {
    const ids = new Set(this.sql.exec<{ c: string }>("SELECT DISTINCT character_id AS c FROM messages WHERE turn_id = ? AND role = 'player' AND hidden = 0 AND character_id IS NOT NULL", turn.id).toArray().map((r) => r.c));
    if (turn.mode === "narrative") ids.add(turn.actor_character_id);
    return ids;
  }

  /**
   * Which rules the planner gets (Riccardo, 20/12/2026: phases with their own rules). The fight's in
   * full during a fight, when the action looks like an attack or enemies are on the scene; the chase's
   * in full during a chase; spells when a sheet in the prompt lists some.
   */
  private plannerPhase(action: string, prompt: string): PlannerPhase {
    const world = loadWorld(this.sql);
    const enemies = Object.entries(world).some(([k, v]) => k.startsWith("nemici.") && Number((v as Enemy | null)?.pf ?? 0) > 0);
    const attack = /\b(colpisc|attacc|spar|pugn|calci|accoltell|fend|mazzat|randell|aggred|mi (butto|lancio) su|atterr|disarm|immobilizz|blocc|spingo|uccid|ammazz)/i.test(action);
    const magic = /incantesimi[^:\n]*:\s*(?![—–-]|nessun)[A-Za-zÀ-ÿ]/i.test(prompt) || Object.keys(world).some((k) => k.startsWith("incantesimo."));
    return { combat: world[COMBAT_KEY] || enemies || attack ? "full" : "short", fighting: !!world[COMBAT_KEY], chase: world[CHASE_KEY] ? "full" : "short", magic };
  }

  private lastMasterAskedRoll(): boolean {
    const m = this.sql.exec<{ meta_json: string | null }>("SELECT meta_json FROM messages WHERE role = 'master' AND hidden = 0 ORDER BY id DESC LIMIT 1").toArray()[0];
    return !!m?.meta_json && m.meta_json.includes("roll_requests");
  }

  /**
   * Plan → Narrate (10.2, 11.2, 11.3), with Riccardo's additions of 20/12/2026. The planner (cold, JSON)
   * judges the action and may refuse it; the server rolls for the party NPCs and applies effects; a
   * scene change gets its own call; the narrator (warm) writes from the filtered plan. null → single call.
   */
  private async plannedTurn(
    turnId: number, turn: TurnRow, action: string,
    ctx: { prompt: string; seated: { id: string; name: string }[]; npcs: { id: string; name: string }[]; blocks: Block[]; attackLines?: string[] },
    guard: string,
  ): Promise<TurnOutput | null> {
    const running = () => this.turnRow(turnId)?.status === "running";
    const recent = this.sql
      .exec<{ c: string }>("SELECT constraints_json AS c FROM turns WHERE constraints_json IS NOT NULL AND status = 'done' ORDER BY id DESC LIMIT 4")
      .toArray()
      .map((r) => JSON.parse(r.c) as Constraints);
    const cons = pickConstraints(this.varietyRng, recent);
    const npcNote = ctx.npcs.length ? `\n- PNG del party, che interpreti tu: ${ctx.npcs.map((n) => n.name).join(", ")}.` : "";
    // In a fight the Master is told first and plainly (Riccardo, 20/12/2026: "nemmeno il master sembra capirlo").
    const fightNow = loadWorld(this.sql)[COMBAT_KEY] as CombatState | undefined;
    const fightHead = fightNow
      ? `⚔ SEI IN UN COMBATTIMENTO, round ${fightNow.round}. Non è esplorazione: segui l'ordine e chi agisce in <fase>. Ogni attacco di chiunque va in "attacchi" (il sistema tira per colpire e il danno); un'azione per combattente; i PF aggiornati sono in <nemici> e nelle schede.\n\n`
      : "";
    const tail = plannerTail(this.plannerPhase(action, ctx.prompt));
    // What the players have already read, and how long the scene has lasted (Riccardo, 23/12/2026; repeats.ts).
    const calm = !fightNow && !loadWorld(this.sql)[CHASE_KEY];
    const read = this.masterTexts(40);
    const past = told(read);
    const worn = calm ? wornWords(read, [action, ...ctx.seated.map((x) => x.name), ...ctx.npcs.map((x) => x.name)].join("\n")) : [];
    const spent = wornText(worn, calm ? wornPhrases(read, [...ctx.seated, ...ctx.npcs].map((x) => x.name).join(" ")) : []);
    const rhythm = sceneRhythm(calm ? this.pastTurns(turnId) : []);
    // The NPCs' own plans, and which of them are with the one who acts (npcs.ts).
    const worldAtStart = loadWorld(this.sql);
    const partyNpcs = ctx.npcs.map((x) => x.name);
    const herePlace = this.placeOf(turn.actor_character_id, worldAtStart);
    const npcsHere = ctx.npcs.filter((x) => { const p = this.placeOf(x.id, worldAtStart); return !p || !herePlace || samePlace(placeWords(p), placeWords(herePlace)); }).map((x) => x.name);
    const npcDone = told(Object.entries(worldAtStart).filter(([k]) => k.startsWith(NPC_PLAN_PREFIX)).flatMap(([, v]) => (v as NpcPlan | null)?.fatto ?? []));
    // Why the secondary ones are there, and what had been decided for the rolls just made (stakes.ts).
    const purposes = (worldAtStart[PURPOSES_KEY] as Purpose[] | undefined) ?? [];
    const plot = Object.entries(worldAtStart).filter(([k, v]) => k.startsWith(NPC_PLAN_PREFIX) && (v as NpcPlan | null)?.tipo === "trama").map(([, v]) => (v as NpcPlan).nome);
    const secondary = (names: string[]) => [...new Set(names)].filter((n) => n && ![...partyNpcs, ...ctx.seated.map((x) => x.name), ...plot].some((x) => samePerson(x, n)));
    // Who is of the story has a plan of their own, but to come in they need a reason to be here now, like everybody.
    const around = this.aroundNames(worldAtStart);
    const arriving = (p: TurnPlan) => p.iniziative.map((x) => x.chi).filter((n) => plot.some((x) => samePerson(x, n)) && !around.some((x) => samePerson(x, n)));
    const pledged = turn.mode === "roll" && calm ? this.pledgedRolls(ctx.seated, this.groupOf(turn.actor_character_id, worldAtStart)) : [];
    // What takes long (busy.ts): agreed to in this round, or going on since before.
    const group = this.groupOf(turn.actor_character_id, worldAtStart);
    const pending = calm ? this.askIn(group) : undefined;
    const yes = new Set(this.sql.exec<{ c: string }>("SELECT character_id AS c FROM messages WHERE turn_id = ? AND role = 'player' AND hidden = 0 AND meta_json LIKE '%\"long\":true%'", turnId).toArray().map((r) => r.c));
    const agreed = (pending?.asks ?? []).filter((a) => a.yes || yes.has(a.id)).map((a) => ({ ...a, yes: true }));
    const clockNow = readClock(worldAtStart);
    const begins = clockNow ? timeOf(clockNow, group.map((id) => this.characterName(id) ?? "")) : "";
    const busyMap = (worldAtStart[BUSY_KEY] as Record<string, Busy<string> & { name: string }> | undefined) ?? {};
    const commits: Commitment<string>[] = !calm || !begins ? [] : [
      ...Object.entries(busyMap).map(([id, b]) => ({ id, name: b.name, what: b.what, where: b.where, until: b.until, fresh: false })),
      ...agreed.map((a) => ({ id: a.id, name: a.name, what: a.what, where: a.where, until: addMinutes(begins, a.minutes), fresh: true })),
    ];
    // Plays that waited for the dice, or for how long it takes: they have had no answer yet.
    const kept = (pending?.kept ?? []).filter((k) => !pending!.asks.some((a) => a.id === k.id) || agreed.some((a) => a.id === k.id));
    const left = calm ? [...this.heldPlays(turnId, group).filter((x) => !kept.some((k) => k.id === x.id)), ...kept] : [];
    // How each person stands now (stance.ts); the players' characters are not the Master's.
    const stances = (worldAtStart[STANCES_KEY] as Stance[] | undefined) ?? [];
    const pcs = ctx.seated.map((x) => x.name);
    const drift = (worldAtStart[DRIFT_KEY] as Drift | undefined) ?? NO_DRIFT;
    // The thread of the story, and what of the background the players have just turned to (threads.ts).
    const wove = (worldAtStart[WOVEN_KEY] as Woven | undefined) ?? {};
    const threads = calm ? this.threads(wove) : [];
    const duty = dutyOf(threads, wove);
    // Who has an agenda moves for a thread: one story (Riccardo, 1/1/2027).
    const weave = { threads, w: wove };
    const movers = calm ? agendaMovers(worldAtStart, weave) : [];
    const apart = calm && turn.mode !== "opening" ? this.otherGroups(group, worldAtStart) : { others: [], row: 1 };
    const touched = calm && turn.mode !== "opening" ? touchedIn(purposes, action) : [];
    const stepsOf = (p: TurnPlan) => stepsIn(p.tappa.id ? p.tappa : (beatActed(p, worldAtStart, weave, calledNow(this.sql, turnId)) ?? p.tappa), threads, wove, [...p.battute.map((b) => b.testo), ...p.giocate.map((g) => g.cosa_cambia), ...p.esiti_tiri.map((e) => e.cosa_cambia), ...p.iniziative.map((i) => `${i.fa} ${i.cosa_cambia}`)].join("\n"), turnId, turn.mode === "roll");
    // Who did or said something in this turn: for each of them the scene must change (repeats.ts).
    const players = turn.mode === "narrative" || turn.mode === "roll"
      ? [...new Set([...this.sql.exec<{ c: string; content: string }>("SELECT character_id AS c, content FROM messages WHERE turn_id = ? AND role = 'player' AND hidden = 0 AND character_id IS NOT NULL", turnId).toArray()
        .filter((m) => !/ non fa nulla\.?$/i.test(m.content.trim())).map((m) => m.c), ...left.filter((x) => !x.rolled).map((x) => x.id)])].map((id) => this.characterName(id)).filter((n): n is string => !!n)
      : [];
    // Nobody but those at something long has anything to do: straight to the hour the first of them has finished.
    const alone = commits.length > 0 && turn.mode === "narrative" && players.every((n) => commits.some((c) => c.name === n));
    const ends = commits.map((c) => c.until).filter((t) => t > begins).sort()[0] ?? "";
    // Not twice, nor while its dice are on the table.
    const able = calm && begins && turn.mode === "narrative" ? ctx.seated.filter((x) => group.includes(x.id) && players.includes(x.name) && !agreed.some((a) => a.id === x.id)) : [];
    /** Those whose long thing ends in this turn: what came of it must be told. */
    const finishers = (p: TurnPlan) => {
      if (!commits.length || p.richieste_tiro.length || p.valutazione.esito === "rifiuta") return [];
      const at = alone && ends ? ends : advance(clockNow, p.tempo, group.map((id) => this.characterName(id) ?? ""), { usual: 5 })?.to ?? "";
      const end = ends && at > ends ? ends : at;
      return commits.filter((c) => c.until <= end && !players.includes(c.name)).map((c) => c.name);
    };
    const dates = calm && begins ? this.dates(worldAtStart) : [];
    const masks = this.veil();
    /** The hour at the end of a plan; "" while the clock is not set. */
    const endsAt = (p: TurnPlan) => (!begins ? "" : alone && ends ? ends : ((at) => (ends && at > ends ? ends : at))(advance(clockNow, p.tempo, group.map((id) => this.characterName(id) ?? ""), { usual: turn.mode === "roll" ? 2 : 5 })?.to ?? ""));
    const before = read.at(-1) ?? "";
    const names = ctx.seated.filter((x) => group.includes(x.id) && !commits.some((c) => c.id === x.id)).map((x) => x.name);
    const factsOf = (p: TurnPlan) => [...p.battute.map((b) => b.testo), ...p.giocate.map((g) => g.cosa_cambia), ...p.esiti_tiri.map((e) => e.cosa_cambia), ...p.iniziative.map((i) => `${i.fa}. ${i.cosa_cambia}`), ...p.dettagli];
    const slowIn = (p: TurnPlan) => toAsk(p.attivita_lunga, able, (n) => { const w = ownerOf(n, able.map((x) => x.name)); return able.find((x) => x.name === w)?.id; }, null, group.length);
    const user = `${fightHead}${ctx.prompt}\n\n${render([block("vincoli", renderConstraints(cons)), block("ritmo", renderRhythm(rhythm)), block("gia_usati", spent), block("giocate_in_sospeso", left.map((x) => `- ${x.name}: ${x.text}\n  (${x.rolled ? "ha tirato: raccontala adesso, con il suo esito" : !x.waits ? "non ha ancora avuto risposta: raccontala adesso" : `aspettava il tiro di ${x.waits}: non ha ancora avuto risposta, dagliela adesso`})`).join("\n")), block("posta_dei_tiri", pledged.map((r) => r.line).join("\n")), block("impegni", busyText(commits, alone, sayTime, (t) => Math.max(0, minutesBetween(begins, t))).join("\n")), block("agganci", calm ? fitLines(hooksForTurn(drift, (x) => threadOfText(x, threads)), 600).text : ""), block("atteggiamenti", fitLines(stancesText(stances, [...this.aroundNames(worldAtStart), ...npcsHere], `${action}\n${read.at(-1) ?? ""}`, begins, sayTime), 700).text), block("copione", calm ? fitLines(scriptText({ threads, w: wove, list: purposes, present: secondary(this.aroundNames(worldAtStart)), age: (since) => this.turnsSince(since), told: read.slice(-6), touched, here: herePlace ?? "", movers, names, dry: this.dry(), minds: mindsOf(this.sql, names) }), 2_600).text : ""), block("appuntamenti", dates.length ? datesText(dates, begins, sayTime).join("\n") : ""), block("nomi", veilText(masks).join("\n")), block("altri_gruppi", otherGroupsText(apart.others, apart.row))])}\n\n${tail.text}${guard}${npcNote}`;
    this.sql.exec("UPDATE turns SET step = 'plan', constraints_json = ? WHERE id = ?", JSON.stringify(cons), turnId);

    let plan: TurnPlan | null = null;
    let spare: TurnPlan | null = null;
    let error = "";
    const retried: string[] = [];
    let broken = 0;
    for (let attempt = 0; attempt < 3 && broken < 2 && !plan; attempt++) {
      const text = await this.llm("planner", `${MASTER_V4.version}+${tail.version}`, MASTER_V4.text,
        attempt === 0 ? user : `${user}\n\n<errore>\nIl JSON precedente non era valido: ${error}. Correggilo.\n</errore>`,
        { maxTokens: PLANNER.maxTokens, temperature: PLANNER.temperature, json: true, turnId });
      if (!running()) return null;
      let raw: unknown;
      try {
        raw = extractJson(text);
      } catch {
        try {
          raw = repairTruncatedJson(text);
        } catch {
          error = "non è JSON";
          broken++;
          continue;
        }
      }
      const r = parseTurnPlan(raw);
      if (r.ok) plan = r.value;
      else {
        error = r.error;
        broken++;
      }
      // A spell of the sheet cast in the player's words must be in "incantesimi" (spell test, 20/12/2026:
      // the planner narrated Shrivelling and left the list empty, so nothing was paid or rolled).
      const cast = plan && turn.mode === "narrative" && !plan.incantesimi.length && plan.valutazione.esito !== "rifiuta" ? castSpellNamed(action, ctx.blocks.filter((b) => b.name === "scheda_pg_attivo" || b.name === "altri_pg").map((b) => b.text).join("\n")) : null;
      if (cast && attempt === 0) {
        error = `il PG lancia ${cast}: metti l'incantesimo in "incantesimi" con costi, bersaglio ed effetto`;
        plan = null;
      }
      // Written again, twice at most: a plan where a play or a roll leaves the scene as it was.
      // Or where nobody but the players does anything.
      // Everything wrong is said at once: a new plan costs a whole call.
      const wants = plan ? slowIn(plan) : [];
      const twice = wants.length ? redone(wants, wove.done, (t) => this.turnsSince(t)) : null;
      if (twice && attempt < 2) {
        error = twice;
        retried.push(error);
        plan = null;
        continue;
      }
      if (wants.length) break;
      const stuck = plan && calm && attempt < 2 && turn.mode !== "roll" ? await this.unrollable(plan, ctx.seated) : [];
      const first = plan && calm && !attempt && plan.valutazione.esito !== "rifiuta" && turn.mode !== "opening";
      const until = plan && first ? endsAt(plan) : "";
      const stale = plan && calm && attempt < 2 ? [
        stuck.length ? stuck.map((x) => `${x.roll.chi} non può tirare «${x.roll.prova}»: non c'è sulla sua scheda. Scegli tra: ${x.skills.join(", ")}`).join("; ") : null,
        ...(first ? [
          offStage(factsOf(plan), `${herePlace ?? ""} ${action}`), spokenFor(factsOf(plan)), forgotten(plan.atteggiamenti, stances, factsOf(plan)), turnedRound([...factsOf(plan), plan.invito], [...read.slice(-6), ...toldBy(stances, plan.atteggiamenti.map((x) => x.chi), begins)]),
          until && !plan.richieste_tiro.length ? wrongLight([...factsOf(plan), plan.invito], begins, until) : null,
          until ? unkept(dates, begins, plan.appuntamenti) ?? (alone ? null : overrun(dates, plan.appuntamenti, begins, until, sayTime)) : null,
          undiced(threads, stepsOf(plan), turn.mode === "roll" || plan.richieste_tiro.length > 0),
          plan.richieste_tiro.length || plan.reazioni.length || plan.attacchi.length || plan.combattimento.azione === "inizia" || plan.inseguimento.azione === "inizia" ? null
            : badLead(wove, { invito: plan.invito, before, names, here: herePlace ?? "", moves: plan.cambio_scena.serve || /\b(?:arriv|raggiung|entr|esc(?:e|ono)|sal(?:e|gono)|scend|part(?:e|ono)|torn)\p{L}*/iu.test(plan.giocate.map((g) => g.cosa_cambia).join(" ")), guide: plan.guida, duty, how: '"cambio_scena" ha "serve" true e le giocate dicono dove arrivano' }),
        ] : []),
        nothingNew(plan, past, turn.mode === "roll", [...players, ...finishers(plan)]) ?? nobodyActs(plan, npcsHere, npcDone, past),
        plan.valutazione.esito === "rifiuta" && players.length > 1 ? 'agisce più di un giocatore: non rifiutare tutto. "esito" è "procedi", e solo la giocata che non si può fare ha "impossibile" con il motivo; le altre succedono' : null,
        plan.valutazione.esito === "rifiuta" ? null : this.unpledged(plan, pledged),
        // What the dice have just refused is decided: it is not rolled for again.
        attempt || plan.valutazione.esito === "rifiuta" ? null : rolledAgain(plan.richieste_tiro.map((r) => ({ chi: r.chi, scopo: r.scopo ?? "" })), wove, (t) => this.turnsSince(t), duty),
        attempt || plan.valutazione.esito === "rifiuta" ? null : ((lost) => (lost.length ? `in "scopi" manca perché ci sono ${lost.join(", ")} e a che cosa portano: scrivilo (o "ruolo" "sfondo", se sono solo atmosfera), o toglili dalla scena` : null))(
          aimless([...secondary([...plan.png.map((x) => x.nome), ...plan.iniziative.map((x) => x.chi)]), ...arriving(plan)], [...purposes, ...plan.scopi.map((x) => ({ name: x.nome }))])),
        attempt || plan.valutazione.esito === "rifiuta" ? null : unprompted(plan.scopi, purposes, [...plan.battute.map((b) => b.testo), ...plan.iniziative.map((i) => `${i.chi}: ${i.fa}`)]),
        attempt || plan.valutazione.esito === "rifiuta" ? null : groundless(plan.scopi, purposes) ?? unthreaded(plan.scopi, threads, purposes, movers),
        attempt || plan.valutazione.esito === "rifiuta" ? null : upstaged(plan.scopi, purposes, [...plan.battute.map((b) => b.testo), ...plan.iniziative.map((i) => `${i.chi}: ${i.fa}`)], plan.richieste_tiro.length ? "" : plan.invito, [action, ...plan.giocate.flatMap((g) => [g.fa, g.cosa_cambia])].join("\n")),
        attempt || plan.valutazione.esito === "rifiuta" ? null : outOfNowhere([...plan.battute.map((b) => b.testo), ...plan.iniziative.map((i) => `${i.chi}: ${i.fa}`)], plan.scopi, purposes,
          [action, this.recentLines(null, 3000), ...plan.giocate.map((g) => g.cosa_cambia), ...plan.richieste_tiro.flatMap((r) => [r.se_riesce ?? "", r.se_fallisce ?? ""]), ...left.map((x) => x.text), ...ctx.seated.map((x) => x.name), ...plot, ...partyNpcs, hooksForTurn(drift, (x) => threadOfText(x, threads)).join(" "), ...threads.flatMap((t) => t.tappe.flatMap((b) => [b.cosa, b.come]))]),
        // A roll comes first, and the beat with it.
        attempt || plan.valutazione.esito === "rifiuta" || plan.richieste_tiro.length || turn.mode === "opening" ? null : undecided(touched, plan.scopi) ?? beatMissing(duty, stepsOf(plan), plan.tappa, plan.scopi, purposes),
      ].filter(Boolean).join("; ") || null : null;
      if (stale) {
        error = stale;
        spare = plan;
        plan = null;
      }
      if (!plan) retried.push(error);
    }
    plan ??= spare; // valid, only repetitive: better than the single call
    if (!plan) {
      // 10.6: the single call takes over; the event stays in the turn for "Dietro le quinte".
      this.sql.exec("UPDATE turns SET plan_json = ? WHERE id = ?", JSON.stringify({ fallback: `pianificatore non valido due volte: ${error}` }), turnId);
      return null;
    }

    this.callFighters(plan, [...ctx.seated, ...ctx.npcs]);

    // How long it would take, before it is done (busy.ts): nothing happens until who wants it says yes.
    const slow = slowIn(plan);
    if (slow.length) {
      const readable = [this.recentLines(null, 6000), action].join("\n");
      const secrets = [...plan.non_rivelare, ...purposes.map((x) => x.leads)].filter(Boolean);
      const asks = slow.map((a) => ({ ...a, what: leaks(a.what, secrets, readable) ? "" : a.what }));
      const others = ctx.seated.filter((x) => group.includes(x.id) && !players.includes(x.name) && ![...agreed, ...asks].some((a) => a.id === x.id));
      const words = new Map(left.map((x) => [x.id, x] as [string, HeldPlay]));
      for (const m of this.sql.exec<{ c: string; content: string; meta_json: string | null }>("SELECT character_id AS c, content, meta_json FROM messages WHERE turn_id = ? AND role = 'player' AND hidden = 0 AND character_id IS NOT NULL ORDER BY id", turnId).toArray()) {
        if (isPass(m.meta_json) || yes.has(m.c)) continue;
        words.set(m.c, { id: m.c, name: this.characterName(m.c) ?? "?", text: [words.get(m.c)?.text, m.content].filter(Boolean).join(" "), rolled: false, waits: "" });
      }
      this.sql.exec("UPDATE turns SET plan_json = ? WHERE id = ?", JSON.stringify({ plan, ...(retried.length ? { retried } : {}) }), turnId);
      const next: PendingAsk = { asks: [...agreed, ...asks], others: others.map((x) => x.id), kept: [...words.values()] };
      return {
        text: askText(asks, others.map((x) => x.name), (n) => ((t) => (t.slice(0, 10) === begins.slice(0, 10) ? `alle ${t.slice(11)}` : `a ${sayTime(t)}`))(addMinutes(begins, n)), (n) => lostBy(dates, begins, n).map((x) => unveil(x, masks))),
        requests: [], reactions: [], meta: { long: true },
        world: [[ASK_KEY, [...this.asks().filter((a) => a !== pending && !sharesAsk(a, group)), next]]],
      };
    }

    players.push(...finishers(plan));
    // Still a roll nobody can make: chance decides, which everybody has.
    if (calm && turn.mode !== "roll") for (const x of await this.unrollable(plan, ctx.seated)) {
      const c = await this.playable(x.id), state = this.loadState(c.id);
      const luck = ["Luck", "Fortuna"].map((n) => findRollable(c.template, c.data, state, n)).find((f) => f);
      if (luck) x.roll.prova = luck.label;
      else plan.richieste_tiro = plan.richieste_tiro.filter((r) => r !== x.roll);
    }

    // A roll the plan forgot: what had been decided before the dice holds.
    for (const r of pledged) {
      const e = plan.esiti_tiri.find((x) => samePerson(x.chi, r.name));
      // Told the other way round even after having been asked again: what was decided before the dice stands.
      const turned = !!e && otherWay(e.esito, r.ok);
      const text = settled(turned ? "" : e?.cosa_cambia ?? "", r.stakes, r.ok);
      if (e && turned) e.esito = r.word;
      if (!text) continue;
      if (e) e.cosa_cambia = text;
      else plan.esiti_tiri.push({ chi: r.name, prova: r.label, esito: r.word, cosa_cambia: text });
    }
    // What a roll has yet to find never reaches the players or the narrator before the dice (Riccardo, 23/12/2026).
    // One waits only for somebody else who is about to roll.
    const rolling = players.length ? plan.richieste_tiro.map((r) => ownerOf(r.chi, ctx.seated.map((x) => x.name))) : [];
    for (const g of plan.giocate) {
      const by = g.aspetta ? ownerOf(g.aspetta, ctx.seated.map((x) => x.name)) : undefined;
      g.aspetta = by && rolling.includes(by) && by !== ownerOf(g.chi, players) ? by : "";
    }
    const later = plan.giocate.filter((g) => g.aspetta);
    if (calm) holdAll(plan, players);
    const withheld = plan.richieste_tiro.length ? withholdSpoilers(plan, [this.recentLines(null, 6000), action, ...ctx.seated.map((x) => x.name), ...ctx.npcs.map((x) => x.name)].join("\n")) : [];

    // The invitation at the end tells nothing the players do not know.
    const table = this.groupOf(turn.actor_character_id).map((id) => this.characterName(id)).filter((n): n is string => !!n);
    plan.invito = safeInvite(plan.invito, [...plan.non_rivelare, ...plan.fuori_scena.map((f) => f.fa), ...plan.richieste_tiro.flatMap((r) => [r.scoperta ?? "", r.se_riesce ?? "", r.se_fallisce ?? ""])].filter(Boolean),
      [this.recentLines(null, 6000), action, ...plan.battute.map((b) => b.testo), ...plan.giocate.map((g) => g.cosa_cambia), ...plan.iniziative.map((i) => `${i.fa} ${i.cosa_cambia}`)].join("\n"), table);
    // A scene stuck for long: the way on is the invitation itself, never a second question after it.
    if (rhythm.stuck && !plan.cambio_scena.serve && !proposes(plan.guida) && !plan.richieste_tiro.length && !plan.reazioni.length) Object.assign(plan, { guida: "cambio_scena", invito: DEFAULT_PROPOSAL });

    // How long the turn takes (clock.ts): the group of the one who acts, with the companions who are there.
    const together = [...table, ...npcsHere];
    // Dice first: what is long begins once they are on the table. Never past the hour somebody has finished.
    const dice = calm && plan.richieste_tiro.length > 0;
    // Who is on stage, each with the thread it serves. A small plot is born only when the turn is told to the end.
    const bound = tied(plan.scopi, threads, wove, purposes, dice || plan.valutazione.esito === "rifiuta" ? "" : action, movers);
    const span = alone && !dice && ends ? { adesso: "", minuti: null, fino_a: ends } : plan.tempo;
    const clocked = (t: TurnPlan["tempo"], who: string[]) => advance(clockNow, t, who, { usual: turn.mode === "roll" ? 2 : 5, frozen: !calm });
    let time = clocked(span, together);
    if (time && ends && time.to > ends) time = clocked({ adesso: "", minuti: null, fino_a: ends }, together);
    const started = dice ? commits.filter((c) => !c.fresh) : commits;
    const over = started.filter((c) => !!time && c.until <= time.to);
    const going = started.filter((c) => !over.includes(c));
    if (time && over.length) time = { ...time, clock: { ...time.clock, chi: { ...time.clock.chi, ...Object.fromEntries(over.map((c) => [c.name, time!.to])) } } };
    const worldAfter: [string, unknown][] = time ? [[CLOCK_KEY, time.clock]] : [];
    if (calm && plan.valutazione.esito !== "rifiuta") {
      if (commits.length) worldAfter.push([BUSY_KEY, going.length ? Object.fromEntries(going.map((c) => [c.id, { name: c.name, what: c.what, where: c.where, until: c.until }])) : null]);
      // Where it is done, and where they still are when it is over.
      for (const c of started) if ((c.fresh || over.includes(c)) && c.where) worldAfter.push([positionKey(c.name), { chi: c.name, luogo: c.where, momento: "" }]);
      if (begins) worldAfter.push([DATES_KEY, this.datesWith(dates, plan.appuntamenti, begins)]);
      else if (time && plan.appuntamenti.length) worldAfter.push([DATES_KEY, this.datesWith([], plan.appuntamenti, time.to)]);
      if (pending) {
        const rest = this.asks().filter((a) => !sharesAsk(a, group));
        if (dice && agreed.length) rest.push({ asks: agreed, others: [], kept: [] });
        worldAfter.push([ASK_KEY, rest.length ? rest : null]);
      }
      if (!dice) {
        worldAfter.push([DRIFT_KEY, afterTurn(drift, plan.trama, turnId, livedNow(stepsOf(plan), threads))]);
        const told = stepsOf(plan), last = wove.places?.at(-1) ?? "";
        // Where they have got to may have been a beat: it has happened, whether or not the plan says so.
        const steps = [...told, ...stepsByEvents(threads, { ...wove, steps: [...(wove.steps ?? []), ...told] }, herePlace && last && !sameSpot(herePlace, last) ? { place: herePlace } : {}, turnId)];
        worldAfter.push([WOVEN_KEY, decided(woven(wove, threads, steps, { asked: askedIn(plan.invito, names), done: over.map((c) => ({ who: c.name, what: c.what, where: c.where, turn: turnId })), idle: (turn.mode === "narrative" && !players.length) || plan.trama.passo === "fermo", guide: plan.guida, inner: plan.sentire[0]?.tipo ?? "", place: herePlace ?? "", lost: pledged.filter((r) => !r.ok).map((r) => ({ who: r.name, aim: r.aim, turn: turnId })) }), bound, touched, turnId)]);
        // The clock of a thread goes on with its beats.
        for (const key of clocksMoved(threads, steps, Object.entries(worldAtStart).filter(([k]) => k.startsWith(FRONT_PREFIX)).map(([id, f]) => ({ id, nome: (f as Front).nome })))) {
          const f = worldAtStart[key] as Front;
          if (f.passi_fatti < clockMost(threads, woven(wove, threads, steps), { id: key.slice(FRONT_PREFIX.length), ...f })) worldAfter.push([key, { ...f, passi_fatti: f.passi_fatti + 1 }]);
        }
      }
    }
    const clockText = time ? `${renderSpan(time.from, time.to)} Alla fine ${lightAt(time.to)}.` : "";

    // What a play changes is told after its roll.
    const refused = plan.giocate.filter((g) => g.impossibile && ownerOf(g.chi, players));
    plan.giocate = inOrder(plan.giocate.filter((g) => !g.aspetta && !g.impossibile && ownerOf(g.chi, players) && !plan!.richieste_tiro.some((x) => sameName(x.chi, g.chi))));
    const answered = [...new Set(plan.giocate.map((g) => ownerOf(g.chi, players)!))];
    const plays = [...plan.giocate];
    plan.atteggiamenti = holdStances(plan.atteggiamenti.filter((x) => !ownerOf(x.chi, pcs)), stances);
    plan.atteggiamenti = plan.richieste_tiro.length ? beforeDice(plan.atteggiamenti) : owning(plan.atteggiamenti, stances, factsOf(plan));
    const heard = [...read.slice(-6), ...toldBy(stances, plan.atteggiamenti.map((x) => x.chi), begins)];
    for (const b of plan.battute) b.testo = steadied(b.testo, heard);
    plan.invito = steadied(plan.invito, heard);
    plan.sentire = timelyInner(plan, wove.inside).filter((x) => ownerOf(x.chi, names));
    const repeated = calm ? dropRepeats(plan, past, worn) : [];

    // The same roll for the whole group (Riccardo, 20/12/2026: "vedono un cadavere, tutti tirano Sanità"):
    // "tutti" becomes one request for every PC in the actor's place, online or not.
    if (plan.richieste_tiro.some((r) => /^(tutti|tutto il (party|gruppo)|il party|il gruppo|everyone|all)$/i.test(r.chi.trim()))) {
      const group = this.groupOf(turn.actor_character_id).map((id) => this.characterName(id)).filter((n): n is string => !!n);
      const out: typeof plan.richieste_tiro = [];
      for (const r of plan.richieste_tiro) {
        const who = /^(tutti|tutto il (party|gruppo)|il party|il gruppo|everyone|all)$/i.test(r.chi.trim()) ? group : [r.chi];
        for (const chi of who) if (!out.some((x) => sameName(x.chi, chi) && x.prova === r.prova)) out.push({ ...r, chi });
      }
      plan.richieste_tiro = out.slice(0, 8);
    }

    // 1. The judgement: a refused action gets the Master's explanation and nothing else.
    if (plan.valutazione.esito === "rifiuta") {
      this.sql.exec("UPDATE turns SET plan_json = ? WHERE id = ?", JSON.stringify({ plan, ...(retried.length ? { retried } : {}) }), turnId);
      const text = plan.valutazione.messaggio || plan.valutazione.motivo || "Questa azione non si può fare in questo momento.";
      return { text, requests: [], reactions: [], meta: { refused: true } };
    }

    // 2. Dice: the party NPCs' checks now, then the effects of the branches that happened.
    this.sql.exec("UPDATE turns SET step = 'dice' WHERE id = ?", turnId);
    const outcomes: CheckOutcomes = {};
    const diceLines: string[] = [...(ctx.attackLines ?? [])];
    for (const pc of plan.prove_png) {
      const npc = findByName(ctx.npcs, pc.chi);
      if (!npc) {
        diceLines.push(`${pc.chi}: prova «${pc.prova}» non risolvibile (non è un PNG del party)`);
        continue;
      }
      const r = await this.npcCheck(npc.id, pc.prova, turnId);
      diceLines.push(`${pc.id}: ${r.text}`);
      if (r.success !== null) outcomes[pc.id] = r.success;
    }
    // Enemies entering the fight: the server keeps their hit points (Riccardo, 20/12/2026).
    const worldNow = loadWorld(this.sql);
    for (const en of plan.nemici) {
      const k = this.foeKey(en.nome);
      // Armour from the creature's card when the planner left it out (live test 17).
      const card = `${en.note} ${findEntity(this.sql, en.nome)?.card ?? ""}`;
      const armour = en.armatura || Number(/\b(?:armatura|armor|armour)\s*:?\s*(\d{1,2})/i.exec(card)?.[1] ?? 0);
      const def = { ...(armour ? { armatura: armour } : {}), ...(en.speciali.length ? { speciali: en.speciali } : {}) };
      if (worldNow[k]) {
        // Armour learnt later (the planner read the stats in a later turn) completes the record.
        const old = worldNow[k] as Enemy;
        if (typeof old === "object" && Object.keys(def).length && old.armatura === undefined && !old.speciali) setWorld(this.sql, k, { ...old, ...def } satisfies Enemy, turnId, "archivist");
        continue;
      }
      setWorld(this.sql, k, { nome: en.nome, pf: en.pf_max, pf_max: en.pf_max, stato: "illeso", ...(en.note ? { note: en.note } : {}), ...def } satisfies Enemy, turnId, "archivist");
      diceLines.push(`${en.nome} entra nello scontro: ${en.pf_max} PF`);
    }
    this.reloads(plan.ricariche, turnId, diceLines);
    for (const n of plan.spegne) {
      const k = `in_fiamme.${this.foeKey(n).slice("nemici.".length)}`;
      if (!loadWorld(this.sql)[k]) continue;
      setWorld(this.sql, k, null, turnId, "archivist");
      this.systemEvent(`Le fiamme su ${n} si spengono.`, null, { kind: "fire", who: n, out: true }, turnId);
      diceLines.push(`Le fiamme su ${n} si spengono.`);
    }
    await this.planCures(turn, plan, ctx, turnId, diceLines);
    await this.forgottenCures(plan, ctx, outcomes, turnId, diceLines);
    // A casting still waiting for its roll (it may be another PC's turn meanwhile): no outcome yet.
    for (const [k, v] of Object.entries(loadWorld(this.sql))) {
      if (!k.startsWith("incantesimo.") || !v || typeof v !== "object") continue;
      const sp = v as Spell;
      diceLines.push(`${sp.chi} sta lanciando ${sp.incantesimo}: il tiro di lancio non è ancora fatto. Non raccontare se riesce o fallisce.`);
    }
    await this.planSpells(turn, plan, ctx, turnId, diceLines);
    const attacks = await this.planAttacks(turnId, turn, action, plan, ctx, diceLines);
    const called = calledNow(this.sql, turnId);
    const onStage = [...this.aroundNames(worldAtStart), ...plan.png.map((x) => called(x.nome)), ...plan.iniziative.map((x) => called(x.chi))];
    worldAfter.push(...Object.entries(nextNpcPlans(loadWorld(this.sql), plan, outcomes, partyNpcs, turnId, {
      now: time?.clock.ora, present: onStage, called,
      ...(threads.length ? { weave: { threads, w: dice ? wove : ((worldAfter.find(([k]) => k === WOVEN_KEY)?.[1] as Woven | undefined) ?? wove) }, stage: bound.filter((e) => e.filone && e.tipo === "persona").map((e) => ({ nome: called(e.nome), ...(e.thread ? { thread: e.thread } : {}) })) } : {}),
    })));
    if (plan.atteggiamenti.length) worldAfter.push([STANCES_KEY, withStances(stances, plan.atteggiamenti.map((x) => ({ ...x, chi: called(x.chi) })), turnId, time?.to ?? begins, (n) => !!ownerOf(n, pcs))]);
    if (calm && (plan.scopi.length || purposes.length)) {
      for (const s of [...plan.scopi, ...bound]) if (s.tipo === "persona") s.nome = called(s.nome);
      worldAfter.push([PURPOSES_KEY, updatePurposes(purposes, { scopi: bound }, turnId, herePlace ?? "")]);
      const staged = (worldAtStart[STAGED_KEY] as Staged[] | undefined) ?? [];
      const next = updateStaged(staged, purposes, bound, turnId, herePlace ?? "");
      if (next.length !== staged.length || next.at(-1) !== staged.at(-1)) worldAfter.push([STAGED_KEY, next]);
    }
    const applied: string[] = [];
    // In a fight the server rolls the damage of the attacks: a damage the planner also wrote on HP would
    // count twice (live test, 20/12/2026: "PF 4 → 6" after the server's blow).
    // Only for the targets of this turn's attacks: a fall or a fire in a fight still hurts.
    const struck = [
      ...plan.attacchi.map((a) => a.bersaglio),
      ...(ctx.attackLines ?? []).flatMap((l) => /^Danno di .+? a (.+?) \(/.exec(l)?.[1] ?? []),
    ];
    const fighting = struck.length > 0;
    const fightAtEffects = loadWorld(this.sql)[COMBAT_KEY] as CombatState | undefined;
    // Involved in an attack in this turn: attacker, target or defender (the lines of the rolls name them).
    const inFight = (name: string) => !!fightAtEffects?.ordine.some((c) => sameName(c.nome, name)) && (
      // Only as a target: an enemy who attacks in this turn can still take a falling shelf.
      plan.attacchi.some((x) => sameName(x.bersaglio, name)) ||
      [...(ctx.attackLines ?? []), turn.mode === "roll" ? action : ""].some((l) => l.toLowerCase().includes(name.toLowerCase())));
    const isHp = (e: TurnPlan["effetti"][number]) => {
      const party = findByName([...ctx.seated, ...ctx.npcs], e.chi) ?? [...ctx.seated, ...ctx.npcs].find((x) => x.id === e.chi);
      return party ? /(^|\.)(hp|pf|punti_ferita|hit_points)$/i.test(e.campo) : e.campo === "pf" || !!loadWorld(this.sql)[this.foeKey(e.chi)];
    };
    const negative = (e: TurnPlan["effetti"][number]) => typeof e.valore === "number" ? e.valore < 0 : String(e.valore).trim().startsWith("-");
    for (const e of plan.effetti) {
      if (!effectApplies(e, outcomes)) continue;
      // Live test 13: Moe won the opposed roll and the planner still took 3 HP off him for Melissa's punch.
      if ((fighting || inFight(e.chi)) && e.op === "delta" && negative(e) && isHp(e) && (struck.some((t) => sameName(t, e.chi)) || inFight(e.chi))) {
        diceLines.push(`(danno di ${e.chi} scartato: in combattimento i danni li tira il sistema con gli attacchi)`);
        continue;
      }
      const line = await this.applyEffect(e, [...ctx.seated, ...ctx.npcs], turnId);
      applied.push(line);
      diceLines.push(line);
    }

    // Combat turns: start, order, who acts in this turn, end (combat.ts).
    const actorName = (await this.playable(turn.actor_character_id)).name;
    const fight = await this.combatFromPlan(turnId, plan, actorName, turn.mode, ctx);
    if (fight.line) diceLines.push(fight.line);
    // Chases (chapter 7; chase.ts): speed rolls, the order, the moves. The narrator is held as short as in a fight.
    const chase = await this.chaseFromPlan(turnId, turn, plan, actorName, ctx);
    if (chase.line) diceLines.push(chase.line);
    const combat = fight.text ? fight : chase;
    const chaseScene = !fight.text && !!chase.text;

    // 3. Scene change: its own call, to reason on the passage and move to the next prepared scene.
    const transition = plan.cambio_scena.serve ? await this.sceneChange(turnId, plan, `${ctx.prompt}\n\n${render([block("orologio_nuovo", clockText)])}`) : "";
    if (!running()) return null;

    // 4. The narrator: warm, with the plan stripped of the branches that did not happen.
    this.sql.exec("UPDATE turns SET step = 'narrate' WHERE id = ?", turnId);
    const pick = (name: string) => ctx.blocks.find((b) => b.name === name)?.text ?? "";
    const style = this.sql
      .exec<{ first_sentence: string | null; last_sentence: string | null }>("SELECT first_sentence, last_sentence FROM style_memory ORDER BY turn_id DESC LIMIT 5")
      .toArray()
      .flatMap((r) => [r.first_sentence, r.last_sentence])
      .filter((x): x is string => !!x)
      .map((x) => `- ${x}`);
    // 16.8: what is shown now, with its printed text: the narrator hands it over without inventing it.
    const showing = plan.mostra.length ? await this.resolveShows(plan.mostra) : [];
    const showingText = showing.filter((x) => x.description).map((x) => `Testo di «${x.label}» (i giocatori lo leggono nell'immagine: non ricopiarlo, non riassumerlo per intero e non contraddirlo; al massimo cita una frase): ${x.description}`).join("\n");
    // Riccardo, 21/12/2026: the planner picks the length; a new scene always gets the long one.
    if (transition) plan.stile.lunghezza = Math.max(plan.stile.lunghezza, 8);
    // The scene goes to another group: the message says so, and nobody here is asked anything.
    const cutaway = calm && !combat.text && !transition
      ? cutTo(plan.stacco, apart.others, { row: apart.row, open: plan.richieste_tiro.length > 0 || plan.reazioni.length > 0, idle: (turn.mode === "narrative" && !players.length) || table.every((n) => going.some((c) => c.name === n)) }) : undefined;
    if (cutaway) {
      plan.stacco = { a: cutaway.names.join(", "), sospeso: plan.stacco?.sospeso ?? "", ripresa: !plan.stacco?.ripresa ? "" : safeInvite(plan.stacco.ripresa, plan.non_rivelare, this.recentLines(null, 6000), cutaway.names) };
      plan.invito = "";
    }
    const narratorPlanText = [narratorPlan(plan, outcomes, [...new Set(later.map((g) => g.chi))], calm ? backgroundOf(plan.scopi, purposes) : []), paceForTelling(threads, wove), ...stillBusyText(going, sayTime), ...over.map((c) => `- ${c.name} ha finito (${c.what}) e torna in gioco: racconta che cosa ne ha ottenuto.`), transition, showingText, cutaway ? cutText(plan.stacco, cutaway, table) : ""].filter(Boolean).join("\n");
    // Riccardo, 20/12/2026: "TROPPI DIALOGHI durante il combattimento": in a fight the narration is short.
    const narratorUser = (combat.text ? `⚔ SCENA DI ${chaseScene ? "INSEGUIMENTO" : "COMBATTIMENTO"}: SII CONCISO. Una o due righe per ogni azione, di solito intorno alle 70 parole in tutto: una frase breve per ogni combattente che agisce, nell'ordine di <combattimento>. Se agiscono in tanti, una frase per ciascuno: non saltarne nessuno e chiudi sempre la frase. Evita i dialoghi il più possibile: i combattenti agiscono, non parlano. Una battuta breve solo se serve davvero (una resa, una trattativa, la risposta a un PG che parla). Niente descrizioni d'ambiente né di chi non agisce. Racconta colpi mancati e andati a segno e i danni solo come li riporta <dadi>. Se un attacco aspetta ancora il tiro o la reazione di un giocatore, fermati al gesto: non dire se va a segno, se manca o come reagisce il bersaglio. Se il PG che agisce deve ancora tirare, fermati prima dell'esito della sua azione: niente casse che colpiscono, niente parole che convincono. Chiudi con una frase che chiede a ${combat.meta?.waiting ?? "chi agisce"} cosa fa, e a nessun altro.\n\n` : "") + render([
      block(chaseScene ? "inseguimento" : "combattimento", combat.text),
      block("presenze", pick("presenze")),
      block("orologio", clockText),
      block("nemici", pick("nemici")),
      block("stato", pick("stato")),
      block("relazioni", ctx.blocks.find((b) => b.name === "relazioni")?.text.split("\n").filter((l) => !l.startsWith("  ")).join("\n") ?? ""),
      block("pg_presenti", [...ctx.seated.map((x) => `${x.name} (PG di un giocatore)`), ...ctx.npcs.map((x) => `${x.name} (PNG del party)`)].join("\n")),
      // Riccardo, 22/12/2026, "più descrizioni": the narrator sees the scene, the director's notes and the sheets.
      block("regia", pick("regia")),
      block("scena", combat.text ? "" : pick("preparazione")),
      block("scheda_pg_attivo", combat.text ? "" : pick("scheda_pg_attivo")),
      block("altri_pg", combat.text ? "" : pick("altri_pg")),
      block("png_party", combat.text ? "" : pick("png_party")),
      block("nomi", veilText(masks).join("\n")),
      block("caratteri", combat.text ? "" : renderCharacters(worldAtStart, [...npcsHere, ...onStage])),
      block("recenti", this.recentLines(turn.trigger_message_id, combat.text ? 900 : 2500)),
      block("non_ripetere", style.join("\n")),
      block("gia_usati", spent),
      block("piano", narratorPlanText),
      block("dadi", diceLines.join("\n")),
      block("azione", action),
    ]);
    // Dice first, then the story (Riccardo, 22/12/2026): when every action of the turn waits for its roll
    // and nothing else happens, no narration now: the rolls are asked, the story comes after them.
    const isNpc = (name: string) => !!findByName(ctx.npcs, name);
    const pcRolls = plan.richieste_tiro.filter((r) => !isNpc(r.chi));
    const waitRolls = plan.attendi_tiri && pcRolls.length > 0 && !combat.text && !transition && !plan.mostra.length && !plan.azioni_png_party.length && !plan.iniziative.length && !plan.reazioni.length && !plan.giocate.length;
    const narrate = (extra: string) => this.llm("narrator", `${MASTER_V4.version}+${NARRATOR_TAIL_V1.version}`, MASTER_V4.text, `${narratorUser}\n\n${NARRATOR_TAIL_V1.text}${guard}${combat.text ? `\n\n⚔ Ricorda: combattimento, 1–2 righe per azione, di solito intorno alle 70 parole, niente dialoghi se non indispensabili, nessun esito degli attacchi che aspettano un tiro.` : ""}${extra}`, {
        // In a fight conciseness is asked in words, not cut by tokens (Riccardo, 22/12/2026: "non tagliare descrizioni").
        maxTokens: combat.text ? Math.max(900, LENGTH_LIMIT[plan.stile.lunghezza]!.maxTokens) : LENGTH_LIMIT[plan.stile.lunghezza]!.maxTokens + THINK.room, temperature: this.setting("narrator_temperature", NARRATOR.temperature), topP: 0.95, turnId,
        reasoning: combat.text ? undefined : THINK.telling,
      });
    let raw = waitRolls ? waitingForRolls(pcRolls) : await narrate("");
    // Already read by the players: written again once when it is a good part of the text, then cut sentence by sentence.
    const cut: string[] = [];
    if (!waitRolls && calm && !combat.text) {
      const first = repeatedIn(raw, past);
      if (first.share >= 0.25) {
        if (!running()) return null;
        const second = await narrate(`\n\n<errore>\nLa tua prima versione ripeteva frasi che i giocatori hanno già letto:\n${first.sentences.slice(0, 12).map((x) => `- ${x}`).join("\n")}\nRiscrivi il racconto senza niente di tutto questo, nemmeno con altre parole: solo ciò che è nuovo, anche se restano poche righe.\n</errore>`);
        if (second.trim() && repeatedIn(second, past).share < first.share) raw = second;
      }
      // Nobody's play is forgotten (ladder.ts): told again once, and then added as the plan has it.
      const forgotten = untold(raw, answered);
      if (forgotten.length) {
        if (!running()) return null;
        const second = await narrate(`\n\n<errore>\n${askAgain(forgotten, plays)}\n</errore>`);
        if (second.trim() && untold(second, answered).length < forgotten.length) raw = second;
      }
      const clean = cutRepeats(raw, past);
      raw = addForgotten(clean.text, answered, plays);
      cut.push(...clean.cut);
    }
    // In a fight too: a name is known when somebody says it (veil.ts).
    raw = noEcho(unveil(raw, masks));

    // 5. Rolls and reactions come from the plan (the narrator's stray TIRO lines leave the text).
    await this.askConRolls(plan, ctx, turnId);
    const hard = plan.valutazione.esito === "difficile";
    const lines = [
      ...plan.richieste_tiro.filter((r) => !isNpc(r.chi)).map((r) => {
        const prova = plainCheck(r.prova);
        const extreme = hard && !/estrem|extreme/i.test(prova) ? `${prova.replace(/\b(difficile|hard)\b/i, "").replace(/\s+/g, " ").trim()} estrema` : prova;
        return `TIRO: ${r.chi} | ${extreme}${r.scopo ? ` # ${r.scopo.replace(/#/g, "")}` : ""}`;
      }),
      ...plan.reazioni.filter((r) => !isNpc(r.chi)).map((r) => `REAZIONE: ${r.chi} | ${r.attaccante} | ${r.arma} | ${r.valore}`),
      ...plan.mostra.map((l) => `MOSTRA: ${l}`),
    ];
    const fromPlan = parseRollRequests(lines.join("\n"), ctx.seated);
    for (const r of fromPlan.reactions) {
      const d = attacks.reactions.find((x) => x.pcId === r.character_id && sameName(x.attacker, r.attacker));
      if (d) Object.assign(r, d.extra);
    }
    const hidden = [...plan.non_rivelare, ...plan.fuori_scena.map((f) => f.fa), ...plan.scopi.map((x) => x.porta_a), ...purposes.map((x) => x.leads)].filter(Boolean);
    const readable = [this.recentLines(null, 6000), action, ...ctx.seated.map((x) => x.name), ...ctx.npcs.map((x) => x.name)].join("\n");
    for (const r of fromPlan.requests) {
      const asked = plan.richieste_tiro.filter((x) => sameName(x.chi, r.character_name));
      const x = asked.find((y) => r.args.toLowerCase().startsWith(y.prova.toLowerCase().split(" ")[0]!)) ?? asked[0];
      const m = attacks.modes.find((x) => x.pcId === r.character_id);
      if (m) {
        r.modes = m.modes;
        if (m.fire) r.fire = m.fire;
      }
    }
    const fromText = parseRollRequests(raw, ctx.seated);
    // A roll of the narrator's own does not hold a scene that has just been left.
    if (cutaway) Object.assign(fromText, { requests: [], reactions: [] });
    // While a roll or a fight is open the word is not given to anybody.
    const free = calm && !combat.text && !transition && !fromPlan.requests.length && !fromPlan.reactions.length && !fromText.requests.length && !fromText.reactions.length;
    // Every answer gives the word back to the players: a roll and a reaction already do.
    const story = cutaway && free ? handOver(fromText.text, cutaway, plan.stacco?.ripresa) : calm && !combat.text && !fromPlan.requests.length && !fromPlan.reactions.length && !fromText.requests.length && !fromText.reactions.length ? withInvite(fromText.text, ((free) => (free.length ? free : table))(table.filter((n) => !going.some((c) => c.name === n))), proposes(plan.guida) ? plan.invito : "") : fromText.text;
    this.sql.exec("UPDATE turns SET plan_json = ? WHERE id = ?", JSON.stringify({ plan, outcomes, applied, transition, narrator_plan: narratorPlanText, ...(withheld.length ? { withheld } : {}), ...(plan.richieste_tiro.length ? { suspended: this.toHold(turnId, plan, later, left) } : {}), ...(repeated.length || cut.length ? { repeated: [...repeated, ...cut.map((x) => `racconto: ${x}`)] } : {}), ...(retried.length ? { retried } : {}) }), turnId);
    return {
      // Dialogue only when the PC spoke (Riccardo: "il master deve evitarli il più possibile").
      text: combat.text ? tightenCombat(fromText.text, 100, /«|"|\b(dico|grido|urlo|parlo|chiedo|rispondo|convinc|minacci|supplic|implor|tratt|sussurr)/i.test(action) ? 1 : 0) : `${story}${refused.map((g) => `\n\n(Il Master a ${g.chi}: ${g.impossibile.replace(/^[(\s]+|[)\s]+$/g, "")})`).join("")}`,
      requests: fromPlan.requests.length ? fromPlan.requests : fromText.requests,
      reactions: fromPlan.reactions.length ? fromPlan.reactions : fromText.reactions,
      shows: [...new Set([...fromPlan.shows, ...fromText.shows])],
      world: worldAfter,
      outcomes: combat.text ? [] : pledged.flatMap((r) => {
        const what = plan!.esiti_tiri.find((x) => samePerson(x.chi, r.name))?.cosa_cambia ?? "";
        // A failed roll does not say what it would have found.
        return what && !leaks(what, [...hidden, ...(r.ok ? [] : [r.stakes.win])], `${readable}\n${story}`) ? [{ character_id: r.character_id, ok: r.ok, text: `${r.name}, ${r.label}, ${r.word}: ${what.replace(/[.\s]+$/, "")}.` }] : [];
      }),
      ...(time ? { time: { from: time.from, to: time.to } } : {}),
      meta: { ...(hard ? { difficult: plan.valutazione.motivo || true } : {}), ...(combat.meta ? { combat: combat.meta } : {}), ...(cutaway && free ? { next_for: cutaway.names } : {}) },
    };
  }

  /** The plays the last turn left for after the dice, unless their player has now done something else. */
  private heldPlays(turnId: number, group: string[]): HeldPlay[] {
    // The last turn of this group: another group's plays are answered when that one plays again.
    const p = this.sql.exec<{ p: string | null; a: string; mode: string }>("SELECT plan_json AS p, actor_character_id AS a, mode FROM turns WHERE id < ? AND status = 'done' ORDER BY id DESC LIMIT 12", turnId).toArray()
      .find((t) => group.includes(t.a) || (t.mode !== "narrative" && t.mode !== "roll"))?.p;
    const held = p ? ((JSON.parse(p) as { suspended?: HeldPlay[] }).suspended ?? []) : [];
    const spoke = new Set(this.sql.exec<{ c: string }>("SELECT character_id AS c FROM messages WHERE turn_id = ? AND role = 'player' AND hidden = 0 AND character_id IS NOT NULL", turnId).toArray().map((r) => r.c));
    return held.filter((x) => !spoke.has(x.id) && group.includes(x.id));
  }

  /** What waits for the dice this turn asks: the words of who rolls, and of who needs that roll first. */
  private toHold(turnId: number, plan: TurnPlan, later: TurnPlan["giocate"], left: HeldPlay[]): HeldPlay[] {
    const said = new Map<string, HeldPlay>();
    for (const x of left) said.set(x.id, x);
    for (const m of this.sql.exec<{ c: string; content: string }>("SELECT character_id AS c, content FROM messages WHERE turn_id = ? AND role = 'player' AND hidden = 0 AND character_id IS NOT NULL ORDER BY id", turnId).toArray()) {
      if (!/ non fa nulla\.?$/i.test(m.content.trim())) said.set(m.c, { id: m.c, name: this.characterName(m.c) ?? "?", text: said.has(m.c) && !left.some((x) => x.id === m.c) ? `${said.get(m.c)!.text} ${m.content}` : m.content, rolled: false, waits: "" });
    }
    const names = [...said.values()].map((x) => x.name);
    return [...said.values()].flatMap((x): HeldPlay[] => {
      if (plan.richieste_tiro.some((r) => ownerOf(r.chi, names) === x.name)) return [{ ...x, rolled: true, waits: "" }];
      const waits = later.find((g) => ownerOf(g.chi, names) === x.name)?.aspetta;
      return waits ? [{ ...x, rolled: false, waits }] : [];
    });
  }

  /** Turns of the story gone by since that one. */
  /** Turns since the last dice of the story. */
  private dry = (): number => this.turnsSince(this.sql.exec<{ n: number }>("SELECT coalesce(max(id), 0) AS n FROM turns WHERE status = 'done' AND mode = 'roll'").one().n);
  private turnsSince(turn: number): number {
    return this.sql.exec<{ n: number }>("SELECT count(*) AS n FROM turns WHERE status = 'done' AND mode IN ('narrative','roll') AND id > ?", turn).one().n;
  }

  /** The rolls just made, with what had been decided for them before the dice (stakes.ts). */
  private pledgedRolls(seated: { id: string; name: string }[], group: string[]) {
    const made = this.sql
      .exec<{ character_id: string; label: string; outcome: string | null; outcome_level: string | null; pushed_from: number | null; push_warning: string | null; c: string }>(
        "SELECT r.character_id, r.label, r.outcome, r.outcome_level, r.pushed_from, r.push_warning, m.content AS c FROM rolls r JOIN messages m ON m.id = r.message_id WHERE r.message_id > ? AND r.status = 'final' AND r.outcome IN ('success','failure') AND m.hidden = 0 AND r.character_id IS NOT NULL ORDER BY r.id", this.lastMasterId(group))
      .toArray().filter((r) => group.includes(r.character_id));
    if (!made.length) return [];
    const asked = this.sql.exec<{ p: string }>("SELECT plan_json AS p FROM turns WHERE status = 'done' AND plan_json IS NOT NULL ORDER BY id DESC LIMIT 4").toArray()
      .flatMap((t) => (JSON.parse(t.p) as { plan?: Partial<TurnPlan> }).plan?.richieste_tiro ?? []);
    return made.flatMap((r) => {
      const name = seated.find((x) => x.id === r.character_id)?.name;
      const mine = asked.filter((x) => name && samePerson(x.chi, name) && (x.se_riesce || x.se_fallisce));
      const skill = r.label.toLowerCase().split(/[^\p{L}]/u)[0]!;
      const x = mine.find((y) => y.prova.toLowerCase().includes(skill));
      if (!name || !x) return [];
      const ok = r.outcome === "success";
      const word = `${r.pushed_from ? "tiro forzato " : ""}${ok ? "riuscito" : "fallito"}${r.outcome_level === "critical" ? " alla grande" : r.outcome_level === "fumble" ? " in modo disastroso" : ""}`;
      const stakes = { why: x.perche ?? "", win: x.se_riesce ?? "", lose: x.se_fallisce ?? "", hurt: 0, best: x.se_benissimo ?? "" };
      const best = ok && /^(hard|extreme|critical)$/.test(r.outcome_level ?? "") ? stakes.best : "";
      const what = ok ? stakes.win : stakes.lose;
      const worse = !ok && r.pushed_from && r.push_warning !== GENERIC_PUSH_WARNING ? r.push_warning : "";
      return [{ character_id: r.character_id, name, label: r.label, ok, word, stakes, aim: x.scopo ?? "", line: `- ${name}, ${r.label}: ${word}. DECISO PRIMA DEI DADI, succede adesso: ${what.replace(/[.\s]+$/, "")}.${best ? ` In più, perché è andata benissimo: ${best.replace(/[.\s]+$/, "")}.` : ""}${worse ? ` In più, perché ha forzato il tiro, il prezzo annunciato: ${worse}` : ""}` }];
    });
  }

  /** A roll with nothing at stake, or one just made whose price or gain is not told; null = none. */
  private unpledged(plan: TurnPlan, pledged: { name: string; label: string; word: string; ok: boolean; stakes: Stakes }[]): string | null {
    const left = pledged.find((r) => !plan.esiti_tiri.some((e) => samePerson(e.chi, r.name)));
    if (left) return `in "esiti_tiri" manca il tiro di ${left.name} (${left.label}, ${left.word}): scrivi che cosa comporta${left.ok ? "" : ", un prezzo vero che resta"}`;
    const turned = pledged.find((r) => plan.esiti_tiri.some((e) => samePerson(e.chi, r.name) && otherWay(e.esito, r.ok)));
    if (turned) return `il tiro di ${turned.name} (${turned.label}) è ${turned.word.toUpperCase()}, e il piano lo racconta al contrario: in "esiti_tiri", "giocate" e "battute" succede ciò che era deciso, «${turned.ok ? turned.stakes.win : turned.stakes.lose}»`;
    // Fights and chases have their own consequences, and so has Sanity.
    if (plan.combattimento.azione === "inizia" || plan.inseguimento.azione === "inizia" || plan.attacchi.length) return null;
    return idleRoll(plan.richieste_tiro.filter((r) => !SANITY.test(r.prova)), "richieste_tiro");
  }

  /** The Master's last messages the players can still read, oldest first. */
  private masterTexts(limit: number): string[] {
    return this.sql.exec<{ content: string }>("SELECT content FROM messages WHERE role = 'master' AND hidden = 0 ORDER BY id DESC LIMIT ?", limit).toArray().map((r) => r.content).reverse();
  }

  /** The turns before this one, newest first, for the rhythm of the scene (repeats.ts). */
  private pastTurns(turnId: number): PastTurn[] {
    return this.sql
      .exec<{ mode: string; plan_json: string | null }>(
        "SELECT mode, plan_json FROM turns WHERE id < ? AND status = 'done' AND mode IN ('narrative','roll','opening','resume') ORDER BY id DESC LIMIT 14", turnId,
      )
      .toArray()
      .map((t) => {
        const p = (t.plan_json ? JSON.parse(t.plan_json) : {}) as { transition?: string; repeated?: string[]; proposal?: string; plan?: { guida?: Guide } };
        return { moved: !!p.transition || t.mode === "opening" || t.mode === "resume", repeats: p.repeated?.length ?? 0, asked: !!p.proposal || proposes(p.plan?.guida ?? "aperto") };
      });
  }

  /** A party NPC's check, rolled by the server for the Master: final at once (no Luck, no pushing). */
  private async npcCheck(characterId: string, args: string, turnId: number): Promise<{ text: string; success: boolean | null }> {
    const c = await this.playable(characterId);
    this.ensureState(c);
    const state = this.loadState(c.id);
    const t = c.template;
    let text: string;
    let success: boolean | null = null;
    let row: { label: string; expression: string; resolved: string; dice: unknown; total: number; comparison: string | null; target: number | null; outcome: string; level: string | null };
    try {
      if (isDiceExpression(args, { allowSuccessCount: t.dice_system === "pool" })) {
        const r = rollDice(args, this.rng, (ref) => resolveRef(t, c.data, state, ref), { allowSuccessCount: t.dice_system === "pool" });
        text = `Tiro di ${c.name} (PNG del party): ${r.resolved} = ${r.total}`;
        row = { label: args, expression: r.expression, resolved: r.resolved, dice: r.dice, total: r.total, comparison: null, target: null, outcome: "none", level: null };
      } else if (t.dice_system === "d100_levels") {
        const w = parseCheckWords(args);
        const found =
          findRollable(t, c.data, state, w.query) ??
          (() => {
            const v = resolveRef(t, c.data, state, w.query);
            return v === undefined ? undefined : { ref: w.query, label: w.query, value: v };
          })() ??
          (await this.fromCatalog(c, state, w.query));
        if (!found) throw new DiceError(`non trovo «${w.query}» nella scheda`, "unknown_ref");
        const r = d100Check(this.rng, found.value, { difficulty: w.difficulty, bonus: w.bonus, penalty: w.penalty });
        success = r.success;
        text = `Tiro di ${c.name} (PNG del party), ${found.label} ${found.value}${w.difficulty !== "regular" ? ` (prova ${DIFFICULTY_IT[w.difficulty]})` : ""}: ${r.resolved}, ${LEVEL_IT[r.level]} → ${r.success ? "riuscita" : "fallita"}`;
        row = {
          label: found.label, expression: `1d100 <= @${found.ref}`, resolved: r.resolved, dice: { tens: r.tens, units: r.units, net: r.net },
          total: r.roll, comparison: "<=", target: found.value, outcome: r.success ? "success" : "failure", level: r.level,
        };
      } else {
        throw new DiceError(`«${args}» non è un'espressione di dadi`, "syntax");
      }
    } catch (err) {
      if (!(err instanceof DiceError)) throw err;
      return { text: `${c.name}: prova «${args}» non risolvibile (${err.message})`, success: null };
    }
    const msg = this.systemMessage(text, c.id, "Master");
    this.sql.exec("UPDATE messages SET turn_id = ? WHERE id = ?", turnId, msg.id);
    this.sql.exec(
      `INSERT INTO rolls (turn_id, check_id, character_id, label, expression, resolved_expression, dice_json, total, comparison, target, outcome, outcome_level,
         message_id, created_at, status, kind, options_json, rev)
       VALUES (?, 'npc', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'final', 'npc', NULL, ?)`,
      turnId, c.id, row.label, row.expression, row.resolved, JSON.stringify(row.dice), row.total, row.comparison, row.target, row.outcome, row.level,
      msg.id, msg.created_at, this.nextRev(),
    );
    return { text, success };
  }

  /** 10.4: an effect of the plan. The server rolls the dice in the value, applies the sheet's limits and records it. */
  private async applyEffect(e: TurnPlan["effetti"][number], party: { id: string; name: string }[], turnId: number): Promise<string> {
    const who = party.find((x) => x.id === e.chi) ?? findByName(party, e.chi);
    if (!who) return this.applyEnemyEffect(e, turnId);
    const c = await this.playable(who.id);
    this.ensureState(c);
    const state = this.loadState(c.id);
    const prev = state[e.campo];
    let amount: number | string = e.valore;
    let rolled = "";
    if (typeof e.valore === "string" && !/^[+-]?\d+$/.test(e.valore.trim()) && isDiceExpression(e.valore.replace(/^[+-]\s*/, ""))) {
      const { sign, body } = signedDice(e.valore);
      try {
        const r = rollDice(body, this.rng, (ref) => resolveRef(c.template, c.data, state, ref));
        amount = sign * Math.max(0, r.total);
        rolled = ` (${e.valore.trim()}: ${r.resolved} = ${r.total})`;
      } catch (err) {
        return `effetto su ${c.name} non applicato: ${String(err instanceof Error ? err.message : err)}`;
      }
    } else if (typeof e.valore === "string" && /^[+-]?\d+$/.test(e.valore.trim())) amount = Number(e.valore.trim());
    let value: unknown = amount;
    if (e.op === "delta") {
      if (typeof prev !== "number" || typeof amount !== "number") return `effetto su ${c.name} non applicato: ${e.campo} non è numerico`;
      value = prev + amount;
    }
    let next: unknown;
    try {
      next = validateStateValue(c.template, c.data, state, e.campo, value);
    } catch (err) {
      return `effetto su ${c.name} non applicato: ${String(err instanceof Error ? err.message : err).replace(/^\w+: /, "")}`;
    }
    const label = fieldByPath(c.template, e.campo)?.label ?? e.campo;
    const text = `${c.name}: ${label} ${String(prev)} → ${String(next)}${rolled} (${e.motivo || "effetto"})`;
    this.ctx.storage.transactionSync(() => {
      this.sql.exec(
        "INSERT INTO character_state (character_id, key, value_json, updated_turn_id) VALUES (?, ?, ?, ?) ON CONFLICT(character_id, key) DO UPDATE SET value_json = excluded.value_json, updated_turn_id = excluded.updated_turn_id",
        c.id, e.campo, JSON.stringify(next), turnId,
      );
      this.sql.exec(
        "INSERT INTO character_state_history (turn_id, character_id, key, old_json, new_json, source, reason, created_at) VALUES (?, ?, ?, ?, ?, 'dice', ?, ?)",
        turnId, c.id, e.campo, JSON.stringify(prev ?? null), JSON.stringify(next), e.motivo, now(),
      );
      const hpf = hpField(c.template);
      if (hpf?.path === e.campo && typeof prev === "number" && typeof next === "number") {
        this.systemEvent(text, c.id, { kind: "hp", who: c.name, from: prev, to: next, max: hpMax(c.template, c.data, state, hpf.path, hpf.max), why: e.motivo, down: next <= 0 }, turnId);
      } else {
        this.statEvent(c, e.campo, prev, next, e.motivo || "effetto", text, turnId, rolled ? rolled.replace(/^ \(|\)$/g, "") : undefined);
      }
      this.afterHp(c, e.campo, prev, next, turnId, e.op === "delta" && typeof amount === "number" ? amount : undefined);
    });
    return text;
  }

  /** A damage or cure to an enemy tracked in the world state ("nemici.<slug>"). */
  private applyEnemyEffect(e: TurnPlan["effetti"][number], turnId: number): string {
    const k = this.foeKey(e.chi);
    const en = loadWorld(this.sql)[k] as Enemy | undefined;
    if (!en) return `effetto non applicato: ${e.chi} non è nel party né tra i nemici`;
    let amount: number;
    let rolled = "";
    const v = typeof e.valore === "number" ? String(e.valore) : e.valore.trim();
    if (/^[+-]?\d+$/.test(v)) amount = Number(v);
    else {
      try {
        const { sign, body } = signedDice(v);
        const r = rollDice(body, this.rng);
        amount = sign * Math.max(0, r.total);
        rolled = ` (${v}: ${r.resolved} = ${r.total})`;
      } catch (err) {
        return `effetto su ${en.nome} non applicato: ${String(err instanceof Error ? err.message : err)}`;
      }
    }
    const pf = Math.max(0, Math.min(en.pf_max, e.op === "set" ? amount : en.pf + amount));
    const next: Enemy = { ...en, pf, stato: enemyState(pf, en.pf_max) };
    const text = `${en.nome}: PF ${en.pf} → ${pf}${rolled} (${e.motivo || "effetto"})${pf <= 0 && en.pf > 0 ? `. ${en.nome} è a terra.` : ""}`;
    // The chat never shows an enemy's points: its state and a bar in tenths. The Master keeps the numbers.
    const shown = pf <= 0 ? `${en.nome}: a terra (${e.motivo || "effetto"})` : `${en.nome}: ${next.stato} (${e.motivo || "effetto"})`;
    this.ctx.storage.transactionSync(() => {
      setWorld(this.sql, k, next, turnId, "archivist");
      this.systemEvent(shown, null, { kind: "hp", who: en.nome, from_pct: vitalPct(en.pf, en.pf_max), to_pct: vitalPct(pf, en.pf_max), stato: next.stato, why: e.motivo, down: pf <= 0, enemy: true }, turnId);
    });
    return text;
  }

  // ======================= attacks and damage (Riccardo, 20/12/2026; match/attack.ts) =======================

  /** The combat state now, if a fight is on. */
  // ======================= Dying, First Aid, Medicine (rulebook p. 120) =======================

  /** At the end of every round each dying character rolls CON: a failure kills (the server rolls it). */
  private async dyingRolls(turnId: number): Promise<string[]> {
    const lines: string[] = [];
    for (const [k, v] of Object.entries(loadWorld(this.sql))) {
      if (!k.startsWith("condizioni.") || (v as { stato?: string } | null)?.stato !== DYING) continue;
      const id = k.slice("condizioni.".length);
      if (this.fallenIds().includes(id)) continue;
      const c = await this.playable(id).catch(() => null);
      const con = c ? this.conOf(c) : null;
      if (!c || !con) continue;
      const r = d100Check(this.rng, con.value, {});
      if (r.success) {
        const t = `${c.name} sta morendo: prova di ${con.label} ${con.value}: ${r.roll}, ${LEVEL_IT[r.level]}. Resiste ancora un round.`;
        this.systemEvent(t, c.id, { kind: "dying", who: c.name, roll: r.roll, value: con.value, level: r.level, alive: true }, turnId);
        lines.push(t);
      } else {
        const cause = "morto per le ferite, senza un Pronto Soccorso in tempo";
        this.systemEvent(`${c.name} sta morendo: prova di ${con.label} ${con.value}: ${r.roll}, ${LEVEL_IT[r.level]}.`, c.id, { kind: "dying", who: c.name, roll: r.roll, value: con.value, level: r.level, alive: false }, turnId);
        this.sql.exec("INSERT INTO fallen (character_id, turn_id, cause, created_at) VALUES (?, ?, ?, ?)", c.id, turnId, cause, now());
        setMeta(this.sql, `name:${c.id}`, c.name);
        setWorld(this.sql, k, null, turnId, "archivist");
        const msg = this.systemMessage(`${c.name} è morto: ${cause}.`, c.id);
        this.sql.exec("UPDATE messages SET turn_id = ? WHERE id = ?", turnId, msg.id);
        lines.push(`${c.name} fallisce la prova di ${con.label} ed è morto.`);
      }
    }
    return lines;
  }

  /** First Aid or Medicine in the plan: a PC rolls when asked, a party NPC rolls now. */
  private async planCures(turn: TurnRow, plan: TurnPlan, ctx: { seated: { id: string; name: string }[]; npcs: { id: string; name: string }[] }, turnId: number, diceLines: string[]) {
    const party = [...ctx.seated, ...ctx.npcs];
    for (const cu of plan.cure) {
      const pc = findByName(ctx.seated, cu.chi);
      const npc = findByName(ctx.npcs, cu.chi);
      if (!findByName(party, cu.paziente)) {
        diceLines.push(`(cura di ${cu.chi} su ${cu.paziente}: non è del party, il sistema non registra PF)`);
        continue;
      }
      if (pc && this.saidInTurn(turn).has(pc.id)) {
        setWorld(this.sql, `cura.${pc.id}`, { paziente: cu.paziente, abilita: cu.abilita }, turnId, "archivist");
        plan.richieste_tiro = plan.richieste_tiro.filter((r) => !sameName(r.chi, pc.name));
        plan.richieste_tiro.push({ chi: pc.name, prova: cu.abilita });
        diceLines.push(`${pc.name} cura ${cu.paziente} (${cu.abilita}): tiro richiesto al giocatore. Non raccontare l'esito.`);
      } else if (npc) {
        const c = await this.playable(npc.id);
        const sk = findRollable(c.template, c.data, this.loadState(c.id), cu.abilita);
        const r = d100Check(this.rng, sk?.value ?? 30, {});
        this.systemEvent(`Tiro di ${c.name} (PNG del party), ${sk?.label ?? cu.abilita} ${sk?.value ?? 30}: ${r.roll}, ${LEVEL_IT[r.level]}`, c.id, { kind: "attack_roll", attacker: c.name, target: cu.paziente, skill: sk?.label ?? cu.abilita, value: sk?.value ?? 30, roll: r.roll, level: r.level }, turnId);
        diceLines.push(await this.applyCure(c.name, cu.paziente, cu.abilita, r.success, turnId, party));
      }
    }
  }

  /** A First Aid or Medicine roll in the plan without its "cure" (cures.ts), or another check to rescue the dying: the patient is found, and the roll heals. */
  private async forgottenCures(plan: TurnPlan, ctx: { seated: { id: string; name: string }[]; npcs: { id: string; name: string }[] }, outcomes: CheckOutcomes, turnId: number, diceLines: string[]) {
    const party = [...ctx.seated, ...ctx.npcs];
    const forgot = (healer: { name: string }) => !plan.cure.some((x) => findByName(party, x.chi)?.name === healer.name);
    for (const q of plan.richieste_tiro) {
      const check = parseCheckWords(q.prova);
      const asked = cureSkill(check.query);
      const rescue = !asked && isRescue(q.scopo ?? "");
      const pc = asked || rescue ? findByName(ctx.seated, q.chi) : undefined;
      if (!pc || !forgot(pc)) continue;
      const said = this.sql.exec<{ content: string }>("SELECT content FROM messages WHERE turn_id = ? AND role = 'player' AND hidden = 0 AND character_id = ? ORDER BY id", turnId, pc.id).toArray().map((x) => x.content);
      const patient = await this.patientFor(pc, [[q.scopo, q.se_riesce, q.se_fallisce, q.scoperta].filter(Boolean).join("\n"), said.join("\n")], party);
      if (rescue) {
        // Only for the dying, whom nothing but First Aid saves, and only if the healer can roll it.
        const id = patient && findByName(party, patient)?.id;
        if (!id || (loadWorld(this.sql)[`condizioni.${id}`] as { stato?: string } | undefined)?.stato !== DYING) continue;
        const c = await this.playable(pc.id);
        const state = this.loadState(c.id);
        if (!findRollable(c.template, c.data, state, "First Aid") && !(await this.fromCatalog(c, state, "First Aid"))) continue;
        q.prova = ["First Aid", check.difficulty === "regular" ? "" : DIFFICULTY_IT[check.difficulty], check.bonus ? `bonus ${check.bonus}` : "", check.penalty ? `penalità ${check.penalty}` : ""].filter(Boolean).join(" ");
      }
      const skill = asked ?? "First Aid";
      const key = `cura.${pc.id}`;
      // In doubt nobody, and not the patient of an earlier roll never made either.
      if (patient || loadWorld(this.sql)[key]) setWorld(this.sql, key, patient ? { paziente: patient, abilita: skill } : null, turnId, "archivist");
      if (patient) diceLines.push(`${pc.name} cura ${patient} (${skill}): tiro richiesto al giocatore. Non raccontare l'esito.`);
    }
    for (const q of plan.prove_png) {
      const skill = cureSkill(parseCheckWords(q.prova).query);
      const npc = skill && findByName(ctx.npcs, q.chi);
      const success = outcomes[q.id];
      if (!skill || !npc || success === undefined || !forgot(npc)) continue;
      const does = [...plan.iniziative.filter((x) => x.prova === q.id).map((x) => `${x.fa}\n${x.cosa_cambia}`), ...plan.azioni_png_party.filter((x) => sameName(x.chi, npc.name)).map((x) => x.cosa_fa)];
      const patient = await this.patientFor(npc, [does.join("\n")], party);
      if (!patient) continue;
      // The HP the planner tied to this roll are the same cure: not twice.
      plan.effetti = plan.effetti.filter((e) => !(e.condizione === `successo:${q.id}` && findByName(party, e.chi)?.name === patient && /(^|\.)(hp|pf|punti_ferita|hit_points)$/i.test(e.campo) && !String(e.valore).trim().startsWith("-")));
      diceLines.push(await this.applyCure(npc.name, patient, skill, success, turnId, party));
    }
  }

  /** Whom the healer treats, among the party members in the same place. */
  private async patientFor(healer: { id: string; name: string }, texts: string[], party: { id: string; name: string }[]): Promise<string | undefined> {
    const world = loadWorld(this.sql);
    const group = this.groupOf(healer.id, world);
    const place = this.placeOf(healer.id, world);
    const npcIds = this.partyNpcIds();
    const near = party.filter((x) => {
      if (x.id === healer.id) return false;
      if (!npcIds.includes(x.id)) return group.includes(x.id);
      const p = this.placeOf(x.id, world);
      return !p || !place || samePlace(placeWords(p), placeWords(place));
    });
    const there = [];
    for (const x of near) {
      const c = await this.playable(x.id);
      this.ensureState(c);
      const state = this.loadState(c.id);
      const hp = hpField(c.template);
      const max = hp ? hpMax(c.template, c.data, state, hp.path, hp.max) : null;
      const cond = (world[`condizioni.${x.id}`] as { stato?: string } | undefined)?.stato;
      const dying = cond === DYING || cond === STABILIZED;
      there.push({ name: x.name, dying, wounded: dying || (!!hp && max !== null && Number(state[hp.path] ?? max) < max) });
    }
    const enemies = Object.entries(world).filter(([k, v]) => k.startsWith("nemici.") && !!v).map(([, v]) => (v as Partial<Enemy>).nome ?? "");
    const known = loadPeople(this.sql).filter((p) => !party.some((x) => x.id === p.id)).map((p) => p.name);
    const away = party.filter((x) => x.id !== healer.id && !near.includes(x)).map((x) => x.name);
    return patientOf(texts, there, [...enemies, ...known, ...away]);
  }

  /**
   * First Aid: 1 HP, or a dying patient stabilized on 1 temporary HP. Medicine: 1D3 HP; on a dying
   * patient only after First Aid, and then the dying ends (rulebook p. 120).
   */
  private async applyCure(healer: string, patientName: string, skill: string, success: boolean, turnId: number, party: { id: string; name: string }[]): Promise<string> {
    const who = findByName(party, patientName);
    const firstAid = !/medic/i.test(skill);
    const say = (t: string, extra: Record<string, unknown> = {}) => (this.systemEvent(t, who?.id ?? null, { kind: "cure", healer, who: who?.name ?? patientName, skill, success, ...extra }, turnId), t);
    if (!who) return say(`${healer} cura ${patientName}: nessun effetto registrato.`);
    if (!success) return say(`${healer} tenta ${firstAid ? "il Pronto Soccorso" : "la Medicina"} su ${who.name}, senza riuscirci.`);
    const c = await this.playable(who.id);
    const hp = hpField(c.template);
    if (!hp) return say(`${healer} cura ${who.name}.`);
    const state = this.loadState(c.id);
    const cur = Number(state[hp.path] ?? 0);
    const max = hpMax(c.template, c.data, state, hp.path, hp.max) ?? cur + 3;
    const cond = (loadWorld(this.sql)[`condizioni.${c.id}`] as { stato?: string } | undefined)?.stato;
    const heal = async (n: number, why: string) => {
      const amount = Math.min(n, Math.max(0, max - cur));
      if (amount > 0) await this.applyEffect({ chi: c.id, campo: hp.path, op: "delta", valore: amount, condizione: "sempre", motivo: why } as TurnPlan["effetti"][number], party, turnId);
      return amount;
    };
    if (firstAid) {
      if (cond === DYING) {
        await this.applyEffect({ chi: c.id, campo: hp.path, op: "set", valore: 1, condizione: "sempre", motivo: `Pronto Soccorso di ${healer}` } as TurnPlan["effetti"][number], party, turnId);
        setWorld(this.sql, `condizioni.${c.id}`, { chi: c.name, stato: STABILIZED }, turnId, "archivist");
        return say(`${healer} stabilizza ${c.name} con il Pronto Soccorso: 1 PF temporaneo. È ancora privo di sensi e serve la Medicina.`, { stabilized: true });
      }
      if (cond === STABILIZED) return say(`${c.name} è già stabilizzato: ora serve la Medicina.`);
      const n = await heal(1, `Pronto Soccorso di ${healer}`);
      return say(`${healer} presta il Pronto Soccorso a ${c.name}: ${n ? "+1 PF" : "nessun PF da recuperare"}.`, { hp: n });
    }
    if (cond === DYING) return say(`La Medicina non basta: ${c.name} sta morendo e prima serve un Pronto Soccorso riuscito.`);
    const r = rollDice("1d3", this.rng);
    if (cond === STABILIZED) setWorld(this.sql, `condizioni.${c.id}`, null, turnId, "archivist");
    const n = await heal(r.total, `Medicina di ${healer}`);
    return say(`${healer} cura ${c.name} con la Medicina: 1d3 (${r.total}) → +${n} PF${cond === STABILIZED ? "; non sta più morendo" : ""}.`, { hp: n });
  }

  // ======================= Spells (rulebook pp. 176–178) =======================

  /** Who casts a spell in this turn: the costs are paid on casting; a first casting asks a Hard POW roll. */
  private async planSpells(turn: TurnRow, plan: TurnPlan, ctx: { seated: { id: string; name: string }[]; npcs: { id: string; name: string }[] }, turnId: number, diceLines: string[]) {
    const party = [...ctx.seated, ...ctx.npcs];
    for (const sp of plan.incantesimi) {
      const pc = findByName(ctx.seated, sp.chi);
      const npc = findByName(ctx.npcs, sp.chi);
      if (pc && !this.saidInTurn(turn).has(pc.id)) continue;
      if (pc || npc) {
        const c = await this.playable((pc ?? npc)!.id);
        // A long casting in a fight (spell test, 20/12/2026: Cause Blindness, a day, was paid in a fight).
        if (sp.tempo_lungo && loadWorld(this.sql)[COMBAT_KEY]) {
          const t = `${c.name} non può lanciare ${sp.incantesimo} durante lo scontro: il tempo di lancio è più lungo di un round. Nessun costo pagato.`;
          this.systemEvent(t, c.id, { kind: "spell", who: c.name, spell: sp.incantesimo, success: false, too_long: true }, turnId);
          diceLines.push(t);
          continue;
        }
        diceLines.push(...await this.payMagic(c, sp, 1, turnId, party));
        // An opposed POW written only in the effect (spell test, 20/12/2026): the target's POW from its
        // record or card, else 50.
        if (!sp.pow_bersaglio && sp.bersaglio && /contrappost|opposed|contro il (pow|pot)/i.test(`${sp.effetto}`)) sp.pow_bersaglio = await this.targetPow(sp.bersaglio);
        const known = ((loadWorld(this.sql)[`incantesimi_noti.${c.id}`] as string[] | undefined) ?? []).includes(normName(sp.incantesimo));
        // NPCs and monsters do not roll to cast (p. 177).
        const lancio = !!pc && sp.primo_lancio && !known;
        if (pc && (lancio || (sp.pow_bersaglio && sp.bersaglio))) {
          setWorld(this.sql, `incantesimo.${c.id}`, { ...sp, lancio }, turnId, "archivist");
          const pow = this.powOf(c)?.label ?? "POW";
          plan.richieste_tiro = plan.richieste_tiro.filter((r) => !sameName(r.chi, c.name));
          plan.richieste_tiro.push({ chi: c.name, prova: lancio ? `${pow} difficile` : pow });
          diceLines.push(`${c.name} lancia ${sp.incantesimo}: ${lancio ? "primo lancio, tiro di POW difficile" : "POW contrapposto"} richiesto al giocatore. Non raccontare l'esito.`);
          continue;
        }
        diceLines.push(...await this.castResolved(c, { ...sp, lancio: false }, true, "regular", false, turnId, party));
        // Cast without a roll: a POW roll the planner also asked would be a second, pointless casting roll.
        plan.richieste_tiro = plan.richieste_tiro.filter((r) => !(sameName(r.chi, c.name) && /^(POW|POT|Potere)\b/i.test(r.prova)));
        continue;
      }
      // An enemy casts: no costs counted, no casting roll; the damage the spell deals.
      const t = `${sp.chi} lancia ${sp.incantesimo}${sp.effetto ? `: ${sp.effetto}` : ""}.`;
      this.systemEvent(t, null, { kind: "spell", who: sp.chi, spell: sp.incantesimo, success: true }, turnId);
      diceLines.push(t);
      if (sp.danno && sp.bersaglio) diceLines.push(await this.dealDamage(null, sp.chi, sp.bersaglio, sp.danno, sp.incantesimo, "magia", "normal", turnId, party));
    }
  }

  /** The POW of a spell's target: a party member's sheet, an enemy's record or card, else 50. */
  private async targetPow(name: string): Promise<number> {
    const party = [...this.pcIds(), ...this.partyNpcIds()];
    for (const id of party) {
      const c = await this.playable(id).catch(() => null);
      if (c && sameName(c.name, name)) return this.powOf(c)?.value ?? 50;
    }
    const e = loadWorld(this.sql)[this.foeKey(name)] as Enemy | undefined;
    const text = `${typeof e === "object" ? `${e?.note ?? ""} ${JSON.stringify(e)}` : ""} ${findEntity(this.sql, name)?.card ?? ""}`;
    const v = Number(/\b(?:POW|POT|Potere)\b\s*:?\s*(\d{1,3})/i.exec(text)?.[1] ?? 0);
    return v > 0 ? v : 50;
  }

  private powOf(c: PlayCharacter) {
    const st = this.loadState(c.id);
    return findRollable(c.template, c.data, st, "POW") ?? findRollable(c.template, c.data, st, "POT") ?? findRollable(c.template, c.data, st, "Potere");
  }

  /** Magic points (from hit points once they run out) and Sanity, `times` times (p. 176, p. 178). */
  private async payMagic(c: PlayCharacter, sp: Spell, times: number, turnId: number, party: { id: string; name: string }[]): Promise<string[]> {
    const lines: string[] = [];
    const cost = sp.pm * times;
    if (cost > 0) {
      const f = mpField(c.template);
      const wkey = `punti_magia.${c.id}`;
      const have = f ? Number(this.loadState(c.id)[f.path] ?? 0) : Number(loadWorld(this.sql)[wkey] ?? Math.floor((this.powOf(c)?.value ?? 50) / 5));
      const paid = Math.min(have, cost);
      if (f && paid > 0) lines.push(await this.applyEffect({ chi: c.id, campo: f.path, op: "delta", valore: -paid, condizione: "sempre", motivo: sp.incantesimo } as TurnPlan["effetti"][number], party, turnId));
      if (!f) {
        setWorld(this.sql, wkey, have - paid, turnId, "archivist");
        lines.push(`${c.name}: punti magia ${have} → ${have - paid} (${sp.incantesimo})`);
      }
      const hp = hpField(c.template);
      if (cost > paid && hp) lines.push(await this.applyEffect({ chi: c.id, campo: hp.path, op: "delta", valore: -(cost - paid), condizione: "sempre", motivo: `${sp.incantesimo} senza punti magia` } as TurnPlan["effetti"][number], party, turnId));
    }
    // Permanent POW (Bless Blade, Elder Sign): a sheet change, proposed to the admin like the
    // archivist's; an undo takes the proposal back.
    const pot = this.powOf(c);
    if (sp.pot > 0 && pot && /^@?[a-z0-9_]+\.[a-z0-9_]+$/i.test(pot.ref)) {
      for (let i = 0; i < times; i++) {
        const field = pot.ref.replace(/^@/, "");
        const from = pot.value - sp.pot * i;
        this.sql.exec(
          "INSERT INTO sheet_proposals (turn_id, character_id, field_key, old_json, new_json, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
          turnId, c.id, field, JSON.stringify(from), JSON.stringify(Math.max(0, from - sp.pot)), `${sp.incantesimo}: costa ${sp.pot} POT permanenti`, now(),
        );
        const t = `${c.name}: ${pot.label} ${from} → ${Math.max(0, from - sp.pot)} per ${sp.incantesimo} (modifica della scheda da approvare)`;
        this.systemEvent(t, c.id, { kind: "spell", who: c.name, spell: sp.incantesimo, pow_cost: sp.pot }, turnId);
        lines.push(t);
      }
    }
    const san = sanField(c.template);
    if (sp.san && san && !/^[-+]?0+$/.test(sp.san.trim())) {
      for (let i = 0; i < times; i++) lines.push(await this.applyEffect({ chi: c.id, campo: san.path, op: "delta", valore: `-${sp.san.replace(/^-/, "")}`, condizione: "sempre", motivo: sp.incantesimo } as TurnPlan["effetti"][number], party, turnId));
    }
    return lines;
  }

  /**
   * The casting roll, or the POW roll against the target. A failed first casting: nothing happens; a
   * pushed one that fails still works, and the costs are paid again 1D6 times (p. 178).
   */
  private async castResolved(c: PlayCharacter, sp: Spell & { lancio: boolean }, success: boolean, level: Level, pushed: boolean, turnId: number, party: { id: string; name: string }[]): Promise<string[]> {
    const lines: string[] = [];
    const event = (t: string, extra: Record<string, unknown>) => (this.systemEvent(t, c.id, { kind: "spell", who: c.name, spell: sp.incantesimo, ...extra }, turnId), lines.push(t));
    if (pushed) lines.push(...await this.payMagic(c, sp, 1, turnId, party)); // a second attempt pays again
    if (sp.lancio && !success) {
      if (!pushed) {
        event(`${c.name} non riesce a lanciare ${sp.incantesimo}: non succede nulla. Può riprovare forzando il tiro e pagando di nuovo.`, { success: false });
        return lines;
      }
      const times = rollDice("1d6", this.rng).total;
      event(`Il lancio forzato di ${sp.incantesimo} fallisce: l'incantesimo funziona, ma ${c.name} ne paga il prezzo ${times} volte.`, { success: true, backlash: times });
      lines.push(...await this.payMagic(c, sp, times, turnId, party));
    }
    if (sp.lancio && (success || pushed)) {
      const key = `incantesimi_noti.${c.id}`;
      const known = (loadWorld(this.sql)[key] as string[] | undefined) ?? [];
      setWorld(this.sql, key, [...new Set([...known, normName(sp.incantesimo)])], turnId, "archivist");
    }
    // A percentage chance (Call Deity: the magic points spent, p. 248), rolled by the server; 100 always fails.
    if (sp.probabilita > 0) {
      const r = rollDice("1d100", this.rng).total;
      const ok = r <= sp.probabilita && r < 100;
      event(`Probabilità di ${sp.incantesimo} ${sp.probabilita}%: 1d100 → ${r}, ${ok ? "riuscito" : "non funziona"}.`, { success: ok, chance: sp.probabilita, roll: r });
      if (!ok) return lines;
    }
    // Against an unwilling target: an opposed POW roll, the target rolled by the server.
    if (sp.pow_bersaglio && sp.bersaglio) {
      const casterLevel: Level = sp.lancio && !success ? "regular" : level;
      const t = d100Check(this.rng, sp.pow_bersaglio, {});
      const wins = RANK_OF[casterLevel] > RANK_OF[t.level] || (RANK_OF[casterLevel] === RANK_OF[t.level] && casterLevel !== "failure" && (this.powOf(c)?.value ?? 0) >= sp.pow_bersaglio);
      event(`POW contrapposto: ${c.name} ${LEVEL_IT[casterLevel]} contro ${sp.bersaglio} ${t.roll} (${LEVEL_IT[t.level]}) → ${wins ? `${sp.bersaglio} subisce l'incantesimo` : `${sp.bersaglio} resiste`}.`, { success: wins, opposed: true });
      if (!wins) return lines;
    }
    event(`${c.name} lancia ${sp.incantesimo}${sp.effetto ? `: ${sp.effetto}` : ""}.`, { success: true });
    if (sp.danno && sp.bersaglio) lines.push(await this.dealDamage(c.id, c.name, sp.bersaglio, sp.danno, sp.incantesimo, "magia", "normal", turnId, party));
    return lines;
  }

  /** The rounds in a combatant's firearm: full the first time it shoots (capacity from the planner or the weapon). */
  private ammoOf(who: string, arma: string, automatic: boolean, capacity: number | undefined, turnId: number | null): Ammo {
    const stored = loadWorld(this.sql)[this.ammoAt(who)] as Ammo | undefined;
    if (stored && typeof stored === "object") return stored;
    const d = defaultAmmo(arma, automatic);
    const a: Ammo = { arma, colpi: capacity ?? d.capienza, capienza: capacity ?? d.capienza, caricatore: d.caricatore, ...(d.nastro && !capacity ? { nastro: true } : {}) };
    setWorld(this.sql, this.ammoAt(who), a, turnId, "archivist");
    return a;
  }

  private spendAmmo(who: string, a: Ammo, n: number, turnId: number | null) {
    const next = { ...a, colpi: Math.max(0, a.colpi - n) };
    setWorld(this.sql, this.ammoAt(who), next, turnId, "archivist");
    if (next.colpi === 0) this.systemEvent(`${who} ha sparato l'ultimo colpo (${a.arma}: ${ammoText(next)}).`, null, { kind: "ammo", who, weapon: a.arma, rounds: 0, capacity: a.capienza }, turnId);
  }

  /** Where an opponent's points are, however they are called: a name from a plan or an old message may not be the one of now. */
  private foeKey(name: string): string {
    return enemyKey(foeNow(this.sql)(name));
  }
  private ammoAt(name: string): string {
    return ammoKey(foeNow(this.sql)(name));
  }

  /**
   * The names a plan gives to who fights or flees become those of now, once: from here on whoever compares two names
   * compares two people.
   */
  private callFighters(plan: TurnPlan, party: { id: string; name: string }[]) {
    if (!keptById(this.sql)) return;
    const foe = foeNow(this.sql, plan.nemici.map((n) => n.nome));
    const now = (n: string) => (n ? party.find((p) => p.id === n)?.id ?? findByName(party, n)?.name ?? foe(n) : n);
    for (const n of plan.nemici) n.nome = foe(n.nome);
    for (const a of plan.attacchi) (a.attaccante = now(a.attaccante)), (a.bersaglio = now(a.bersaglio));
    for (const r of plan.reazioni) (r.chi = now(r.chi)), (r.attaccante = now(r.attaccante));
    for (const x of [...plan.azioni_nemici, ...plan.effetti, ...plan.movimenti]) x.chi = now(x.chi);
    for (const x of [...plan.combattimento.combattenti, ...plan.inseguimento.partecipanti]) x.nome = now(x.nome);
    plan.combattimento.escono = plan.combattimento.escono.map(now);
    plan.ricariche = plan.ricariche.map(now);
    plan.spegne = plan.spegne.map(now);
  }

  /** The rounds of every combatant with a firearm, for the planner and the narrator. */
  private ammoLines(names: string[]): string {
    const world = loadWorld(this.sql);
    const list = names.flatMap((n) => {
      const a = world[ammoKey(n)] as Ammo | undefined;
      return a && typeof a === "object" ? [`${n}, ${a.arma}: ${ammoText(a)} colpi`] : [];
    });
    const burning = Object.entries(world).filter(([k, v]) => k.startsWith("in_fiamme.") && v).map(([, v]) => v as { chi: string; danno: string });
    return (list.length ? `\nMunizioni (le tiene il sistema): ${list.join("; ")}.` : "") + (burning.length ? `\nIn fiamme (il sistema tira il danno a ogni round, finché qualcuno non spegne le fiamme): ${burning.map((b) => `${b.chi} (${b.danno})`).join(", ")}.` : "");
  }

  /** The target catches fire (rulebook p. 123: one round of being burned is one incident). */
  private ignite(target: string, damage: string, source: string, turnId: number): string {
    const k = `in_fiamme.${this.foeKey(target).slice("nemici.".length)}`;
    const t = `${target} prende fuoco (${source}): ${damage} a ogni round finché le fiamme non si spengono.`;
    setWorld(this.sql, k, { chi: target, danno: damage, fonte: source }, turnId, "archivist");
    this.systemEvent(t, null, { kind: "fire", who: target, damage, source }, turnId);
    return t;
  }

  /** At the end of every round each burning combatant takes the fire's damage. */
  private async burnRolls(turnId: number): Promise<string[]> {
    const lines: string[] = [];
    const world = loadWorld(this.sql);
    const party = [
      ...this.pcIds().map((id) => ({ id, name: getMeta(this.sql, `name:${id}`) ?? id })),
      ...(await this.partyNpcs()).map((n) => ({ id: n.id, name: n.name })),
    ];
    for (const [k, v] of Object.entries(world)) {
      if (!k.startsWith("in_fiamme.") || !v) continue;
      const b = v as { chi: string; danno: string };
      const foe = world[enemyKey(b.chi)] as Enemy | undefined;
      const pc = findByName(party, b.chi);
      if ((foe && foe.pf <= 0) || (pc && this.fallenIds().includes(pc.id)) || (!foe && !pc)) {
        setWorld(this.sql, k, null, turnId, "archivist");
        continue;
      }
      lines.push(await this.dealDamage(null, "il fuoco", b.chi, b.danno, "fiamme", "ambiente", "normal", turnId, party));
    }
    return lines;
  }

  /** Who reloads in this turn (rulebook p. 113): a clip in one round, two shells a round otherwise. */
  private reloads(names: string[], turnId: number, diceLines: string[]) {
    for (const n of names) {
      const a = loadWorld(this.sql)[this.ammoAt(n)] as Ammo | undefined;
      if (!a || typeof a !== "object") continue;
      const next = reloaded(a);
      setWorld(this.sql, this.ammoAt(n), next, turnId, "archivist");
      const line = `${n} ricarica ${a.arma}: ${ammoText(next)} (${reloadText(a, next)}).`;
      this.systemEvent(line, null, { kind: "ammo", who: n, weapon: a.arma, rounds: next.colpi, capacity: next.capienza, reload: true }, turnId);
      diceLines.push(line);
    }
  }

  private fight(): CombatState | undefined {
    return loadWorld(this.sql)[COMBAT_KEY] as CombatState | undefined;
  }

  /** Who dodged or fought back this round: the next attacks on them get a bonus die (outnumbered, p. 108). */
  private defendedThisRound(name: string): boolean {
    const cs = this.fight();
    return !!cs && cs.difese?.[name.toLowerCase()] === cs.round;
  }

  private markDefended(name: string, turnId: number | null) {
    const cs = this.fight();
    if (!cs) return;
    setWorld(this.sql, COMBAT_KEY, { ...cs, difese: { ...(cs.difese ?? {}), [name.toLowerCase()]: cs.round } } satisfies CombatState, turnId, "archivist");
  }

  /** A character's Build from the sheet (fighting maneuvers), 0 when missing. */
  private buildOf(c: PlayCharacter): number {
    for (const g of c.template.groups) {
      if (g.type === "list") continue;
      for (const f of g.fields ?? []) {
        if (!/^(build|corporatura|bld)$/i.test(f.key) && !/^(build|corporatura)$/i.test(f.label)) continue;
        const v = Number((c.data[g.key] as Record<string, unknown> | undefined)?.[f.key]);
        if (Number.isFinite(v)) return v;
      }
    }
    return 0;
  }

  /** The combatants this turn resolves, without moving the fight on (the enemies who must act now). */
  private previewSlots(actor: string, mode: string, actorRollPending: boolean): Combatant[] | null {
    const world = loadWorld(this.sql);
    const cs = world[COMBAT_KEY] as CombatState | undefined;
    if (!cs) return null;
    const out = this.combatOut(world);
    if (mode === "roll") {
      if (!(cs.attesa && sameName(cs.attesa, actor))) return [];
      return resolveSlots({ ...cs, attesa: undefined }, actor, out).resolved.map((x) => x.c);
    }
    return resolveSlots({ ...cs, attesa: undefined }, actorRollPending ? null : actor, out).resolved.map((x) => x.c);
  }

  /**
   * The planner's attacks. A PC's attack becomes their to-hit roll (with the range, the conditions, the
   * outnumbered bonus, the Build for a maneuver, and for firearms the choice of aiming, several shots or a
   * burst); a party NPC's is rolled now; an enemy's on a PC becomes the player's reaction; an enemy's on a
   * party NPC is rolled now. Only who acts in this turn attacks; an enemy who must act and got nothing
   * attacks anyway. Returns what the reactions and the roll requests need.
   */
  private async planAttacks(
    turnId: number, turn: TurnRow, action: string, plan: TurnPlan,
    ctx: { seated: { id: string; name: string }[]; npcs: { id: string; name: string }[] }, diceLines: string[],
  ): Promise<{ reactions: { pcId: string; attacker: string; extra: Partial<ReactionRequest> }[]; modes: { pcId: string; modes: FireMode[]; fire?: RollRequestFire }[] }> {
    const party = [...ctx.seated, ...ctx.npcs];
    const world = loadWorld(this.sql);
    const cs = world[COMBAT_KEY] as CombatState | undefined;
    const actorPc = ctx.seated.find((x) => x.id === turn.actor_character_id);
    const aliveEnemies = Object.entries(world).filter(([k, v]) => k.startsWith("nemici.") && (v as Enemy)?.pf > 0).map(([, v]) => (v as Enemy).nome);
    // An attack in the player's words that the planner left out (in a fight).
    // Not when the planner asked the PC a roll for something else (pushing a shelf, climbing away).
    if (turn.mode !== "roll" && actorPc && cs && !plan.attacchi.some((a) => sameName(a.attaccante, actorPc.name))
      && !plan.richieste_tiro.some((r) => sameName(r.chi, actorPc.name))
      && /\b(colpisc|attacc|spar|pugn|calci|accoltell|fend|mazzat|randell|aggred|mi (butto|lancio) su|atterr|disarm|immobilizz|blocc|spingo)/i.test(action) && aliveEnemies.length) {
      const fire = /\b(spar|pistol|revolver|fucil|carabin)/i.test(action);
      const man = /\b(atterr|disarm|immobilizz|blocc|spingo)/i.exec(action)?.[0] ?? "";
      plan.attacchi.push({
        attaccante: actorPc.name, bersaglio: aliveEnemies[0]!, arma: fire ? "arma da fuoco" : "colpo", abilita: fire ? "Firearms (Handgun)" : "Fighting (Brawl)",
        valore: undefined, danno: fire ? "1d10" : "1d3+db", tipo: undefined, distanza: "base", condizioni: [], automatica: false, malfunzionamento: 100,
        manovra: man, corporatura_bersaglio: undefined, difesa: undefined, incendia: "", colpi: 0, raffica_fissa: 0,
      });
    }
    // A PC attacks only with their own message, never in the turn after a roll (live test: the planner
    // declared Jacob's attack again after each roll, and he rolled to hit three times).
    plan.attacchi = plan.attacchi.filter((a) => {
      const pc = findByName(ctx.seated, a.attaccante);
      return !pc || this.saidInTurn(turn).has(pc.id);
    });
    // In a fight only who acts in this turn attacks; an enemy who must act and got no action attacks
    // (Riccardo, 20/12/2026: "non vedo attacchi da parte sua").
    const actorRollPending = !!actorPc && plan.attacchi.some((a) => sameName(a.attaccante, actorPc.name));
    const acting = actorPc ? this.previewSlots(actorPc.name, turn.mode, actorRollPending) : null;
    if (acting) {
      plan.attacchi = plan.attacchi.filter((a) => findByName(ctx.seated, a.attaccante) || acting.some((c) => sameName(c.nome, a.attaccante)));
      const out = this.combatOut(world);
      for (const c of acting.filter((x) => x.tipo === "nemico" && !out(x))) {
        if (plan.attacchi.some((a) => sameName(a.attaccante, c.nome)) || plan.azioni_nemici.some((x) => sameName(x.chi, c.nome))) continue;
        // The PC whose turn it is, if still standing; else the first one who is.
        const standing = ctx.seated.filter((p) => !out({ nome: p.name, des: 0, tipo: "pg", id: p.id, hp_key: cs?.ordine.find((o) => o.id === p.id)?.hp_key }));
        const target = (standing.find((p) => p.id === actorPc?.id) ?? standing[0])?.name;
        if (!target) continue;
        // With the weapon it last used (live test 11: Silas, with a revolver, "attacked" for 1d4).
        const en = world[enemyKey(c.nome)] as Enemy | undefined;
        const last = en?.arma ?? weaponFromNote(`${en?.note ?? ""} ${findEntity(this.sql, c.nome)?.card ?? ""}`);
        plan.attacchi.push({
          attaccante: c.nome, bersaglio: target, arma: last?.arma ?? "attacco", abilita: "", valore: last?.valore ?? 40, danno: last?.danno ?? "1d4",
          tipo: last?.tipo ?? "mischia", distanza: "base", condizioni: [], automatica: false, malfunzionamento: 100, manovra: "", corporatura_bersaglio: undefined, difesa: undefined, incendia: "", colpi: 0, raffica_fissa: 0,
        });
        diceLines.push(`(${c.nome} doveva agire e il piano non gli dava un'azione: attacca ${target})`);
      }
    }
    // The scene as a weapon hits a person, not the object (live test 16: «lampada a olio sopra Silas Crane»
    // became an enemy with 10 HP). The person named in the target, else no attack: only the roll.
    const people = [...party.map((p) => p.name), ...(cs?.ordine.map((c) => c.nome) ?? []), ...aliveEnemies];
    plan.attacchi = plan.attacchi.filter((a) => {
      if (attackKind(a.tipo, a.arma, a.manovra) !== "ambiente" || people.some((n) => sameName(n, a.bersaglio))) return true;
      const named = people.find((n) => a.bersaglio.toLowerCase().includes(n.toLowerCase()));
      if (named) return (a.bersaglio = named), true;
      const pc = findByName(ctx.seated, a.attaccante);
      if (pc && !plan.richieste_tiro.some((r) => sameName(r.chi, pc.name))) plan.richieste_tiro.push({ chi: pc.name, prova: parseCheckWords(a.abilita).query.trim() || "Throw" });
      diceLines.push(`(${a.attaccante} agisce su ${a.bersaglio}: è un oggetto, non un combattente; solo il tiro)`);
      return false;
    });
    // Every attacker or target outside the party is an enemy with hit points (estimated when unknown).
    for (const n of plan.attacchi.flatMap((a) => [a.attaccante, a.bersaglio])) {
      if (findByName(party, n) || world[this.foeKey(n)] || plan.nemici.some((e) => sameName(e.nome, n))) continue;
      setWorld(this.sql, this.foeKey(n), { nome: n, pf: 10, pf_max: 10, stato: "illeso", note: "PF stimati" } satisfies Enemy, turnId, "archivist");
      world[this.foeKey(n)] = true;
    }
    // Nobody attacks or is attacked once out of the fight (live test 14: Melissa, at 0 HP after a
    // counter-attack in the same turn, was still asked to dodge Silas).
    if (cs) {
      const outNow = this.combatOut(loadWorld(this.sql));
      const isOut = (n: string) => { const c = cs.ordine.find((o) => sameName(o.nome, n)); return !!c && outNow(c); };
      for (const a of plan.attacchi.filter((x) => isOut(x.attaccante) || isOut(x.bersaglio))) {
        diceLines.push(`(attacco di ${a.attaccante} a ${a.bersaglio} scartato: ${isOut(a.attaccante) ? a.attaccante : a.bersaglio} è fuori combattimento)`);
      }
      plan.attacchi = plan.attacchi.filter((x) => !isOut(x.attaccante) && !isOut(x.bersaglio));
      plan.reazioni = plan.reazioni.filter((r) => !isOut(r.chi) && !isOut(r.attaccante));
    }
    const reactions: { pcId: string; attacker: string; extra: Partial<ReactionRequest> }[] = [];
    const modes: { pcId: string; modes: FireMode[]; fire?: RollRequestFire }[] = [];
    // Full auto: the volleys each enemy already fired this turn, for the penalty of the next ones (p. 113).
    const volleysFired = new Map<string, number>();
    for (const a of plan.attacchi) {
      const kind = attackKind(a.tipo, a.arma, a.manovra);
      const pc = findByName(ctx.seated, a.attaccante);
      const npc = findByName(ctx.npcs, a.attaccante);
      // Only the skill: the planner sometimes writes a difficulty in it ("Fighting (Brawl) estrema"); the
      // difficulty and the dice are the server's (live test 11).
      const skill = parseCheckWords(a.abilita).query.trim() || (kind === "ambiente" ? "Throw" : kind === "fuoco" ? (isHandgun(a.arma, "") || !/fucil|rifle|shotgun|carabin/i.test(a.arma) ? "Firearms (Handgun)" : "Firearms (Rifle/Shotgun)") : "Fighting (Brawl)");
      const base: PendingAttack = {
        bersaglio: a.bersaglio, arma: a.arma, danno: a.danno, abilita: skill, tipo: kind, distanza: a.distanza, condizioni: a.condizioni,
        malf: knownMalfunction(a.arma, a.malfunzionamento), manovra: a.manovra, automatica: a.automatica || a.raffica_fissa > 0, ...(a.incendia ? { incendia: a.incendia } : {}),
        ...(a.raffica_fissa ? { raffica_fissa: a.raffica_fissa } : {}), ...(a.metri_tra_bersagli !== undefined ? { metri_tra_bersagli: a.metri_tra_bersagli } : {}),
        // The scene as a weapon: no defense unless the Master grants a dodge, never a counter-attack
        // (Riccardo, 20/12/2026: "se uno fa una bella azione è giusto che il nemico … subisca l'effetto e basta").
        difesa: {
          scelta: kind === "ambiente" ? (a.difesa?.scelta && a.difesa.scelta !== "nessuna" ? "schiva" : "nessuna") : a.difesa?.scelta ?? (kind === "fuoco" ? "nessuna" : "schiva"),
          valore: a.difesa?.valore ?? 30, danno: a.difesa?.danno ?? "1d3",
        },
        difficulty: "regular", bonus: 0, penalty: 0, notes: [], modo: "singolo",
      };
      // Rounds in the gun: an empty one does not fire (an enemy reloads instead).
      // Point-blank from the player's words (live test 17: «a due passi da me», shot at base range).
      if (kind === "fuoco" && pc && pc.id === turn.actor_character_id && base.distanza === "base" && /\b(a bruciapelo|a (un|due|pochi) pass|a un metro|a due metri|addosso|a contatto|alla tempia|in faccia)/i.test(action)) base.distanza = "bruciapelo";
      const ammo = kind === "fuoco" ? this.ammoOf(a.attaccante, a.arma, a.automatica, a.caricatore, turnId) : null;
      if (ammo && ammo.colpi <= 0) {
        const pcEmpty = findByName(ctx.seated, a.attaccante);
        if (pcEmpty) plan.richieste_tiro = plan.richieste_tiro.filter((r) => !sameName(r.chi, pcEmpty.name));
        if (!pcEmpty && !npc) {
          const full = reloaded(ammo);
          setWorld(this.sql, this.ammoAt(a.attaccante), full, turnId, "archivist");
          this.systemEvent(`${a.attaccante} ha l'arma scarica e ricarica (${ammo.arma}: ${ammoText(full)}, ${reloadText(ammo, full)}).`, null, { kind: "ammo", who: a.attaccante, weapon: ammo.arma, rounds: full.colpi, capacity: full.capienza, reload: true }, turnId);
          diceLines.push(`${a.attaccante} non spara: l'arma è scarica e usa il turno per ricaricare (${ammoText(full)}). Raccontalo così.`);
        } else {
          this.systemEvent(`L'arma di ${a.attaccante} è scarica (${ammo.arma}: ${ammoText(ammo)}): deve ricaricare.`, pcEmpty?.id ?? npc?.id ?? null, { kind: "ammo", who: a.attaccante, weapon: ammo.arma, rounds: 0, capacity: ammo.capienza }, turnId);
          diceLines.push(`${a.attaccante} preme il grilletto ma l'arma è scarica (${ammoText(ammo)}): il cane scatta a vuoto. Deve ricaricare, un'azione.`);
        }
        continue;
      }
      if (pc && loadWorld(this.sql)[`rinuncia_attacco.${pc.id}`]) {
        setWorld(this.sql, `rinuncia_attacco.${pc.id}`, null, turnId, "archivist");
        plan.richieste_tiro = plan.richieste_tiro.filter((r) => !sameName(r.chi, pc.name) || !/fighting|firearms|lotta|armi|rissa/i.test(r.prova));
        diceLines.push(`${pc.name} si è gettato al riparo nel round: rinuncia a questo attacco (regola del manuale). Raccontalo così, senza tiro.`);
        this.systemEvent(`${pc.name} si è gettato al riparo: rinuncia a questo attacco.`, pc.id, { kind: "miss", attacker: pc.name, target: a.bersaglio, why: "al riparo" }, turnId);
        continue;
      }
      if (pc || npc) {
        const who = await this.playable((pc ?? npc)!.id);
        const pcSheet = who;
        const prev = world[`attacchi.${who.id}`] as PendingAttack | undefined;
        const aimed = kind === "fuoco" && !!cs && prev?.mira !== undefined && prev.mira === cs.round - 1 && sameName(prev.bersaglio, a.bersaglio);
        if (!this.dice(base, kind, aimed, this.buildOf(who), a.corporatura_bersaglio ?? 0)) {
          diceLines.push(`${who.name} non può tentare la manovra su ${a.bersaglio}: ${base.notes.join("; ")}`);
          this.systemEvent(`${who.name} non può tentare la manovra su ${a.bersaglio}: ${base.notes.join("; ")}.`, who.id, { kind: "miss", attacker: who.name, target: a.bersaglio, why: "manovra impossibile" }, turnId);
          continue;
        }
        if (pc) {
          const args = rollArgs(skill, base);
          plan.richieste_tiro = plan.richieste_tiro.filter((r) => !sameName(r.chi, pc.name));
          plan.richieste_tiro.push({ chi: pc.name, prova: args });
          setWorld(this.sql, `attacchi.${pc.id}`, base, turnId, "archivist");
          if (kind === "fuoco") {
            const auto = base.automatica;
            const list: FireMode[] = ["singolo", "mira", ...(canFireSeveral(a.arma, skill, auto) ? (["due_colpi", "tre_colpi"] as FireMode[]) : []), ...(auto ? (["raffica_breve", ...(a.raffica_fissa ? [] : ["raffica"])] as FireMode[]) : [])];
            const pst = this.loadState(pc.id);
            const bs = fireSkill(a.arma, skill, "raffica", auto);
            const burstSkill = auto ? (findRollable(pcSheet.template, pcSheet.data, pst, bs) ?? (await this.fromCatalog(pcSheet, pst, bs)) ?? findRollable(pcSheet.template, pcSheet.data, pst, skill))?.value ?? 15 : 0;
            // The enemies still standing (registered before the attacks, also on a fight's first turn).
            const w = loadWorld(this.sql);
            const foes = Object.entries(w).filter(([k, v]) => k.startsWith("nemici.") && v && typeof v === "object").map(([, v]) => (v as Enemy).nome)
              .filter((n) => !this.combatOut(w)({ nome: n, des: 0, tipo: "nemico" }));
            modes.push({
              pcId: pc.id, modes: modesWithAmmo(list, ammo?.colpi ?? 1),
              ...(auto ? { fire: { volley: a.raffica_fissa || volleySize(burstSkill), colpi: ammo?.colpi ?? 0, bersaglio: a.bersaglio, bersagli: [...new Set([a.bersaglio, ...foes])], metri: a.metri_tra_bersagli ?? 3, raffica_fissa: a.raffica_fissa } } : {}),
            });
          }
          diceLines.push(`${pc.name} attacca ${a.bersaglio} (${a.arma}${kind === "manovra" ? `, manovra: ${a.manovra}` : ""}): tiro per colpire richiesto al giocatore (${args}${base.notes.length ? `; ${base.notes.join("; ")}` : ""}). Non raccontare l'esito: arriva con il tiro.`);
        } else {
          const st = this.loadState(who.id);
          if (kind === "fuoco" && base.automatica && (a.colpi > 1 || a.raffica_fissa)) {
            base.modo = a.raffica_fissa ? "raffica_breve" : "raffica";
            base.abilita = fireSkill(a.arma, skill, base.modo, true);
            base.raffiche = [{ bersaglio: a.bersaglio, colpi: a.raffica_fissa || a.colpi }];
          }
          const value = findRollable(who.template, who.data, st, base.abilita)?.value ?? 30;
          const res = d100Check(this.rng, value, { difficulty: base.difficulty, bonus: base.bonus, penalty: base.penalty });
          this.systemEvent(`Tiro di ${who.name} (PNG del party), ${skill} ${value}: ${res.roll}, ${LEVEL_IT[res.level]}`, who.id, { kind: "attack_roll", attacker: who.name, target: a.bersaglio, skill, value, roll: res.roll, level: res.level }, turnId);
          diceLines.push(...await this.strike({ id: who.id, name: who.name }, base, res, value, turnId, party));
        }
        continue;
      }
      // An enemy attacks; its weapon is remembered for the turns the planner forgets it.
      const targetPc = findByName(ctx.seated, a.bersaglio);
      const targetNpc = findByName(ctx.npcs, a.bersaglio);
      const enemy = loadWorld(this.sql)[this.foeKey(a.attaccante)] as Enemy | undefined;
      if (enemy && typeof enemy === "object" && a.arma !== "attacco" && kind !== "ambiente") {
        setWorld(this.sql, this.foeKey(a.attaccante), { ...enemy, arma: { arma: a.arma, danno: a.danno, tipo: kind as "mischia" | "fuoco" | "manovra", valore: a.valore ?? enemy.arma?.valore ?? 40 } } satisfies Enemy, turnId, "archivist");
      }
      this.dice(base, kind, false, 0, 0);
      if (enemy && typeof enemy === "object" && enemy.penalita) (base.penalty++, base.notes.push(`${a.attaccante} è ${enemy.condizione ?? "in svantaggio"}: un dado penalità`));
      // Full auto or a short burst (p. 113): the declared bullets in volleys; one bullet wasted per meter
      // when the fire moves to another target; each further volley of the round takes a penalty die.
      let first = { difficulty: base.difficulty as Difficulty, bonus: base.bonus, penalty: base.penalty };
      let volleys: number[] = [];
      if (kind === "fuoco" && base.automatica && (a.colpi > 1 || a.raffica_fissa)) {
        const k0 = volleysFired.get(a.attaccante) ?? 0;
        const size = a.raffica_fissa || volleySize(a.valore ?? 40);
        const waste = k0 > 0 ? a.metri_tra_bersagli ?? 3 : 0;
        const have = ammo?.colpi ?? Infinity;
        const bullets = Math.max(1, Math.min(a.raffica_fissa || a.colpi, have - Math.min(waste, Math.max(0, have - 1))));
        base.modo = a.raffica_fissa ? "raffica_breve" : "raffica";
        base.raffiche = [{ bersaglio: a.bersaglio, colpi: bullets }];
        base.raffiche_prima = k0;
        volleys = splitVolleys(base.raffiche, size).map((v) => v.colpi);
        volleysFired.set(a.attaccante, k0 + volleys.length);
        const vd = volleyDice(k0, base);
        first = { difficulty: vd.difficulty === "critical" || vd.difficulty === "impossible" ? "extreme" : vd.difficulty, bonus: vd.bonus, penalty: vd.penalty };
        if (k0) base.notes.push(`raffica dopo ${k0} già sparate nel round: dadi penalità`);
        if (ammo) this.spendAmmo(a.attaccante, ammo, Math.min(have, bullets + waste), turnId);
        this.systemEvent(`${a.attaccante} spara ${bullets} colpi a ${a.bersaglio} in ${volleys.length} raffic${volleys.length > 1 ? "he" : "a"}${waste ? ` (${Math.min(waste, Math.max(0, have - bullets))} sprecati spostando il fuoco)` : ""}.`, null, { kind: "burst", attacker: a.attaccante, target: a.bersaglio, bullets, volleys: volleys.length }, turnId);
      } else if (ammo) this.spendAmmo(a.attaccante, ammo, 1, turnId);
      if (targetPc) {
        if (kind !== "fuoco" && this.defendedThisRound(targetPc.name)) (base.bonus++, base.notes.push(`${targetPc.name} si è già difeso in questo round: un dado bonus`));
        const already = plan.reazioni.find((r) => sameName(r.chi, targetPc.name) && sameName(r.attaccante, a.attaccante));
        if (already) already.arma = kind === "fuoco" ? "fuoco" : "mischia";
        else {
          plan.reazioni.push({ chi: targetPc.name, attaccante: a.attaccante, arma: kind === "fuoco" ? "fuoco" : "mischia", valore: a.valore ?? 40 });
        }
        reactions.push({
          pcId: targetPc.id, attacker: a.attaccante,
          extra: {
            damage: a.danno, weapon_name: a.arma, attack_bonus: first.bonus, attack_penalty: first.penalty, attack_difficulty: first.difficulty,
            ...(volleys.length ? { volleys, volley_offset: base.raffiche_prima ?? 0, volley_base: { difficulty: base.difficulty as Difficulty, bonus: base.bonus, penalty: base.penalty } } : {}),
            maneuver: kind === "manovra" ? a.manovra : undefined, notes: base.notes, ...(a.incendia ? { burn: a.incendia } : {}) },
        });
        diceLines.push(`${a.attaccante} attacca ${targetPc.name} (${a.arma}${kind === "manovra" ? `, manovra: ${a.manovra}` : ""}): il giocatore sceglie come reagire, poi il sistema tira. Non raccontare l'esito.`);
      } else if (targetNpc) {
        const value = a.valore ?? 40;
        const res = d100Check(this.rng, value, first);
        this.systemEvent(`Attacco di ${a.attaccante} a ${targetNpc.name} (${value}): ${res.roll}, ${LEVEL_IT[res.level]}`, null, { kind: "attack_roll", attacker: a.attaccante, target: targetNpc.name, skill: a.arma, value, roll: res.roll, level: res.level }, turnId);
        diceLines.push(...await this.strike({ id: null, name: a.attaccante }, base, res, value, turnId, party));
      }
    }
    return { reactions, modes };
  }

  /** Difficulty and dice of an attack, into `p`. False when a maneuver is impossible (Build). */
  private dice(p: PendingAttack, kind: AttackKind, aimed: boolean, attackerBuild: number, targetBuild: number): boolean {
    if (kind === "fuoco") {
      const shots = p.modo === "due_colpi" ? 2 : p.modo === "tre_colpi" ? 3 : 1;
      const f = firearmDice(p.distanza, p.condizioni, { aimed, shots });
      Object.assign(p, { difficulty: f.difficulty, bonus: f.bonus, penalty: f.penalty, notes: f.notes });
      return true;
    }
    p.notes = [];
    p.bonus = 0;
    p.penalty = 0;
    if (kind === "manovra") {
      const m = maneuverDice(attackerBuild, targetBuild);
      p.notes.push(m.note);
      if (m.impossible) return false;
      p.penalty = m.penalty;
    }
    if (this.defendedThisRound(p.bersaglio)) (p.bonus++, p.notes.push(`${p.bersaglio} si è già difeso in questo round: un dado bonus`));
    return true;
  }

  /**
   * The player picks how to shoot (rulebook p. 112): one shot, aiming (the shot comes next round with a
   * bonus die), two or three shots from a handgun (a penalty die on each), a burst from an automatic weapon.
   */
  attackMode(keyHash: string, mode: FireMode, spread?: { bersaglio: string; colpi: number }[]): Promise<{ messages: (MessageRow & { roll?: RollInfo })[]; turn: TurnInfo | null }> {
    // Synchronous checks (an async throw before the first await is an unhandled rejection in workerd).
    const seat = this.seatOf(keyHash);
    if (!seat) throw new Error("character_required: scegli un personaggio prima di agire");
    if (this.runningTurn()) throw new Error("turn_in_progress: il Master sta rispondendo, aspetta il suo turno");
    const p = loadWorld(this.sql)[`attacchi.${seat.character_id}`] as PendingAttack | undefined;
    const req = this.openRollRequest(seat.character_id);
    if (!p || p.tipo !== "fuoco" || !req) throw new Error("bad_request: non hai un colpo d'arma da fuoco da tirare adesso");
    if ((mode === "due_colpi" || mode === "tre_colpi") && !canFireSeveral(p.arma, p.abilita, p.automatica)) throw new Error("bad_request: più colpi in un round solo con una pistola o un'arma semiautomatica");
    if ((mode === "raffica" || mode === "raffica_breve") && !p.automatica) throw new Error("bad_request: la raffica solo con un'arma automatica");
    if (mode === "raffica" && p.raffica_fissa) throw new Error(`bad_request: quest'arma spara solo raffiche di ${p.raffica_fissa} colpi`);
    const ammo = loadWorld(this.sql)[ammoKey(getMeta(this.sql, `name:${seat.character_id}`) ?? "")] as Ammo | undefined;
    if (ammo && mode !== "mira" && ammo.colpi < (mode === "raffica" ? 3 : shotsFor(mode, 0))) throw new Error(`bad_request: nell'arma restano ${ammo.colpi} colpi`);
    if (mode === "raffica") {
      const list = spread?.length ? spread : [{ bersaglio: p.bersaglio, colpi: 0 }];
      const total = list.reduce((n, t) => n + t.colpi, 0);
      const waste = (new Set(list.map((t) => t.bersaglio.toLowerCase())).size - 1) * (p.metri_tra_bersagli ?? 3);
      if (spread?.length && total < 1) throw new Error("bad_request: dichiara quanti colpi spari");
      if (ammo && total + waste > ammo.colpi) throw new Error(`bad_request: nell'arma restano ${ammo.colpi} colpi: ${total} più ${waste} sprecati spostando il fuoco sono troppi`);
      const cs = this.fight();
      const known = (n: string) => sameName(n, p.bersaglio) || !!cs?.ordine.some((c) => sameName(c.nome, n));
      const bad = list.find((t) => !known(t.bersaglio));
      if (bad) throw new Error(`bad_request: ${bad.bersaglio} non è nello scontro`);
    }
    return this.attackModeChecked(seat, mode, p, req, spread);
  }

  private async attackModeChecked(seat: SeatRow, mode: FireMode, p: PendingAttack, req: { messageId: number; index: number; args: string }, spread?: { bersaglio: string; colpi: number }[]) {
    const c = await this.playable(seat.character_id);
    const cs = this.fight();
    if (mode === "mira") {
      setWorld(this.sql, `attacchi.${c.id}`, { ...p, modo: "mira", mira: cs?.round ?? 0 } satisfies PendingAttack, null, "archivist");
      this.closeRollRequest(req);
      const msg = this.systemEvent(`${c.name} prende la mira su ${p.bersaglio}: sparerà nel prossimo round con un dado bonus. Se viene ferito o si muove, perde la mira.`, c.id, { kind: "aim", attacker: c.name, target: p.bersaglio }, null);
      this.startTurn("roll", c.id, msg.id);
      return { messages: [msg], turn: this.turnStatus() };
    }
    // Bursts use Submachine Gun or Machine Gun, single shots from a machine gun Rifle (p. 54).
    // When the sheet and the catalog lack that skill, the planner's stays (never a roll that cannot be made).
    const wanted = fireSkill(p.arma, p.abilita, mode, p.automatica);
    const st = this.loadState(c.id);
    const found = findRollable(c.template, c.data, st, wanted) ?? (await this.fromCatalog(c, st, wanted));
    const next: PendingAttack = { ...p, modo: mode, abilita: found ? wanted : p.abilita };
    if (mode === "raffica") {
      const size = volleySize(found?.value ?? findRollable(c.template, c.data, st, p.abilita)?.value ?? 15);
      next.raffiche = spread?.length ? spread.filter((t) => t.colpi > 0) : [{ bersaglio: p.bersaglio, colpi: size }];
    } else if (mode === "raffica_breve") next.raffiche = [{ bersaglio: p.bersaglio, colpi: p.raffica_fissa || 3 }];
    this.dice(next, "fuoco", p.notes.some((n) => n.startsWith("ha preso la mira")), 0, 0);
    setWorld(this.sql, `attacchi.${c.id}`, next, null, "archivist");
    this.closeRollRequest(req);
    const msg = await this.roll(seat, rollArgs(next.abilita, next));
    return { messages: [msg], turn: this.turnStatus() };
  }

  /** The PC's to-hit roll, a blow taken, a counter-attack: resolved at the start of the Master's turn. */
  private async resolvePendingAttacks(turnId: number, actor: PlayCharacter, triggerId: number | null): Promise<string[]> {
    const lines: string[] = [];
    const world = loadWorld(this.sql);
    const party = [
      ...this.pcIds().map((id) => ({ id, name: getMeta(this.sql, `name:${id}`) ?? id })),
      ...(await this.partyNpcs()).map((n) => ({ id: n.id, name: n.name })),
    ];
    if (!party.some((p) => p.id === actor.id)) party.push({ id: actor.id, name: actor.name });
    const pend = world[`attacchi.${actor.id}`] as PendingAttack | undefined;
    const roll = triggerId
      ? this.sql.exec<{ label: string; total: number; target: number | null; outcome: string | null; outcome_level: string | null; check_id: string | null }>(
          "SELECT label, total, target, outcome, outcome_level, check_id FROM rolls WHERE message_id = ? ORDER BY id DESC LIMIT 1", triggerId).toArray()[0]
      : undefined;
    if (pend && roll && roll.check_id !== "reaction" && pend.modo !== "mira") {
      const want = findRollable(actor.template, actor.data, this.loadState(actor.id), pend.abilita);
      const label = roll.label.toLowerCase();
      if (!want || label.includes(want.label.toLowerCase()) || label.includes(pend.abilita.toLowerCase())) {
        setWorld(this.sql, `attacchi.${actor.id}`, null, turnId, "archivist");
        const level = (roll.outcome_level ?? "failure") as Level;
        lines.push(...await this.strike({ id: actor.id, name: actor.name }, pend, { roll: roll.total, level, success: roll.outcome === "success" }, want?.value ?? roll.target ?? 50, turnId, party));
      }
    }
    const cure = world[`cura.${actor.id}`] as { paziente: string; abilita: string } | undefined;
    if (cure && roll && roll.check_id !== "reaction") {
      const want = findRollable(actor.template, actor.data, this.loadState(actor.id), cure.abilita);
      // A skill missing from the sheet is rolled at its base: still that skill, not any roll.
      if (want ? roll.label.toLowerCase().includes(want.label.toLowerCase()) : cureSkill(roll.label) === cureSkill(cure.abilita)) {
        setWorld(this.sql, `cura.${actor.id}`, null, turnId, "archivist");
        lines.push(await this.applyCure(actor.name, cure.paziente, cure.abilita, roll.outcome === "success", turnId, party));
      }
    }
    const spell = world[`incantesimo.${actor.id}`] as (Spell & { lancio: boolean }) | undefined;
    if (spell && roll && roll.check_id !== "reaction" && /pow|pot|potere/i.test(roll.label)) {
      setWorld(this.sql, `incantesimo.${actor.id}`, null, turnId, "archivist");
      const pushed = !!this.sql.exec<{ p: number | null }>("SELECT pushed_from AS p FROM rolls WHERE message_id = ? ORDER BY id DESC LIMIT 1", triggerId).toArray()[0]?.p;
      lines.push(...await this.castResolved(actor, spell, roll.outcome === "success", (roll.outcome_level ?? "failure") as Level, pushed, turnId, party));
    }
    const con = world[`prova_cos.${actor.id}`] as { chi: string } | undefined;
    const conSkill = con ? this.conOf(actor) : null;
    if (con && roll && conSkill && roll.label.toLowerCase().includes(conSkill.label.toLowerCase())) {
      setWorld(this.sql, `prova_cos.${actor.id}`, null, turnId, "archivist");
      lines.push(this.conOutcome(actor, roll.outcome === "success", turnId));
    }
    const hit = world[`colpi_subiti.${actor.id}`] as { attaccante: string; danno: string; arma: string; tipo?: AttackKind; manovra?: string; livello?: Level; incendia?: string; proiettili?: number; perforanti?: number } | undefined;
    if (hit) {
      setWorld(this.sql, `colpi_subiti.${actor.id}`, null, turnId, "archivist");
      if (hit.proiettili) {
        for (let k = 0; k < hit.proiettili; k++) lines.push(await this.dealDamage(null, hit.attaccante, actor.name, hit.danno, `${hit.arma}, proiettile ${k + 1}`, "fuoco", k < (hit.perforanti ?? 0) ? "impale" : "normal", turnId, party));
      } else if (hit.manovra) lines.push(this.applyManeuver(hit.attaccante, actor.name, hit.manovra, party, turnId));
      else lines.push(await this.dealDamage(null, hit.attaccante, actor.name, hit.danno, hit.arma, hit.tipo ?? "mischia", hit.livello && extremeDamage(hit.livello, "regular") ? (impales(hit.tipo ?? "mischia", hit.arma) ? "impale" : "max") : "normal", turnId, party));
      if (!hit.manovra && hit.incendia) lines.push(this.ignite(actor.name, hit.incendia, hit.arma, turnId));
    }
    const back = world[`contrattacco.${actor.id}`] as { bersaglio: string } | undefined;
    if (back) {
      setWorld(this.sql, `contrattacco.${actor.id}`, null, turnId, "archivist");
      lines.push(await this.dealDamage(actor.id, actor.name, back.bersaglio, "1d3+db", "contrattacco", "mischia", "normal", turnId, party));
    }
    return lines;
  }

  /**
   * One attack roll against its target: malfunction, the target's dodge or fight back (opposed roll),
   * then the hits: one, two or three shots, a burst, or the maneuver's effect.
   */
  private async strike(
    attacker: { id: string | null; name: string }, p: PendingAttack, res: { roll: number; level: Level; success: boolean }, skillValue: number,
    turnId: number, party: { id: string; name: string }[],
  ): Promise<string[]> {
    const lines: string[] = [];
    const say = (text: string, meta: Record<string, unknown>) => {
      this.systemEvent(text, attacker.id, meta, turnId);
      lines.push(text);
    };
    if (p.modo === "raffica" || p.modo === "raffica_breve") return this.fullAuto(attacker, p, res, skillValue, turnId, party);
    const shots = p.modo === "due_colpi" ? 2 : p.modo === "tre_colpi" ? 3 : 1;
    // A party shooter's rounds (an enemy's are spent when its attack is planned).
    const ammo = p.tipo === "fuoco" && attacker.id ? this.ammoOf(attacker.name, p.arma, p.automatica, undefined, turnId) : null;
    const bulletsLeft = ammo?.colpi ?? Infinity;
    if (ammo) this.spendAmmo(attacker.name, ammo, Math.min(shots, ammo.colpi), turnId);
    const results = [res];
    for (let i = 1; i < shots; i++) {
      const r = d100Check(this.rng, skillValue, { difficulty: p.difficulty, bonus: p.bonus, penalty: p.penalty });
      say(`Colpo ${i + 1} di ${attacker.name} (${p.abilita} ${skillValue}): ${r.roll}, ${LEVEL_IT[r.level]}`, { kind: "attack_roll", attacker: attacker.name, target: p.bersaglio, skill: p.abilita, value: skillValue, roll: r.roll, level: r.level, shot: i + 1 });
      results.push(r);
    }
    const npcTarget = party.find((x) => sameName(x.name, p.bersaglio));
    for (const [i, r] of results.entries()) {
      const tag = shots > 1 ? ` (colpo ${i + 1})` : "";
      if (p.tipo === "fuoco" && r.roll >= p.malf) {
        say(`L'arma di ${attacker.name} (${p.arma}) si inceppa${tag}: il colpo non parte.`, { kind: "malfunction", attacker: attacker.name, weapon: p.arma });
        break;
      }
      // The defender: an enemy as the planner said, a party NPC with their Dodge. Bullets cannot be dodged.
      let defense: Defense = "nessuna";
      let defRes: ReturnType<typeof d100Check> | null = null;
      if (p.tipo !== "fuoco") {
        let value = p.difesa.valore;
        defense = p.difesa.scelta;
        if (npcTarget && !(p.tipo === "ambiente" && defense === "nessuna")) {
          const tc = await this.playable(npcTarget.id);
          value = findRollable(tc.template, tc.data, this.loadState(tc.id), "Dodge")?.value ?? 30;
          defense = "schiva";
        }
        const en = loadWorld(this.sql)[this.foeKey(p.bersaglio)] as Enemy | undefined;
        if (defense === "schiva" || defense === "contrattacca") {
          defRes = d100Check(this.rng, value, { penalty: en?.penalita ? 1 : 0 });
          this.markDefended(p.bersaglio, turnId);
        }
      }
      const o = opposed(r, defRes, defense);
      if (defRes) {
        const verb = defense === "schiva" ? "schiva" : "contrattacca";
        const outcome = o.defenderHits ? `${p.bersaglio} ha la meglio e colpisce ${attacker.name}` : o.attackerWins ? `${attacker.name} va a segno` : `${p.bersaglio} evita il colpo`;
        say(`${p.bersaglio} ${verb}: ${defRes.roll} (${LEVEL_IT[defRes.level]}) contro ${r.roll} (${LEVEL_IT[r.level]}) di ${attacker.name}${tag} → ${outcome}.`,
          { kind: "defense", attacker: attacker.name, target: p.bersaglio, defense: verb, defense_roll: defRes.roll, defense_level: defRes.level, attack_roll: r.roll, attack_level: r.level, winner: o.defenderHits || !o.attackerWins ? "defender" : "attacker" });
      }
      if (o.defenderHits) {
        lines.push(await this.dealDamage(null, p.bersaglio, attacker.name, p.difesa.danno || "1d3", "contrattacco", "mischia", "normal", turnId, party));
        continue;
      }
      if (!o.attackerWins) {
        if (!defRes) say(`${attacker.name} manca ${p.bersaglio}${tag}.`, { kind: "miss", attacker: attacker.name, target: p.bersaglio });
        continue;
      }
      if (p.tipo === "manovra") {
        lines.push(this.applyManeuver(attacker.name, p.bersaglio, p.manovra, party, turnId));
        continue;
      }
      const mode = extremeDamage(r.level, p.difficulty) ? (impales(p.tipo, p.arma) ? "impale" : "max") : "normal";
      lines.push(await this.dealDamage(attacker.id, attacker.name, p.bersaglio, p.danno, shots > 1 ? `${p.arma}, colpo ${i + 1}` : p.arma, p.tipo, mode, turnId, party));
      if (p.incendia) lines.push(this.ignite(p.bersaglio, p.incendia, p.arma, turnId));
    }
    return lines;
  }

  /**
   * Full auto and short bursts (p. 113). The first attack roll is the one already made (the player's, or the
   * server's for an NPC); then one roll per volley, each with one penalty die more, past two the difficulty
   * rises. A volley that hits lands half its bullets, all on an extreme success, the first half impaling.
   */
  private async fullAuto(
    attacker: { id: string | null; name: string }, p: PendingAttack, res: { roll: number; level: Level; success: boolean }, skillValue: number,
    turnId: number, party: { id: string; name: string }[],
  ): Promise<string[]> {
    const lines: string[] = [];
    const say = (text: string, meta: Record<string, unknown>) => {
      this.systemEvent(text, attacker.id, meta, turnId);
      lines.push(text);
    };
    const size = p.modo === "raffica_breve" ? p.raffica_fissa || 3 : volleySize(skillValue);
    let targets = p.raffiche?.length ? p.raffiche : [{ bersaglio: p.bersaglio, colpi: size }];
    if (p.modo === "raffica_breve") targets = [{ bersaglio: targets[0]!.bersaglio, colpi: size }];
    // A party shooter's rounds (an enemy's were spent when its attack was planned): never more than left.
    const ammo = attacker.id ? this.ammoOf(attacker.name, p.arma, true, undefined, turnId) : null;
    let left = ammo?.colpi ?? Infinity;
    const shot: { bersaglio: string; colpi: number }[] = [];
    let waste = 0;
    for (const [i, t] of targets.entries()) {
      if (i > 0 && t.bersaglio.trim().toLowerCase() !== targets[i - 1]!.bersaglio.trim().toLowerCase()) {
        const w = Math.min(p.metri_tra_bersagli ?? 3, left);
        waste += w;
        left -= w;
      }
      const n = Math.min(t.colpi, left);
      if (n > 0) shot.push({ bersaglio: t.bersaglio, colpi: n });
      left -= n;
    }
    const total = shot.reduce((n, t) => n + t.colpi, 0);
    if (ammo) this.spendAmmo(attacker.name, ammo, total + waste, turnId);
    const volleys = splitVolleys(shot, size);
    if (attacker.id) {
      say(`${attacker.name} spara ${total} colpi in ${volleys.length} raffic${volleys.length > 1 ? "he" : "a"} (${shot.map((t) => `${t.colpi} a ${t.bersaglio}`).join(", ")})${waste ? `; ${waste} sprecati spostando il fuoco` : ""}.`,
        { kind: "burst", attacker: attacker.name, bullets: total, volleys: volleys.length, wasted: waste });
    }
    const k0 = p.raffiche_prima ?? 0;
    for (const [i, v] of volleys.entries()) {
      const vd = volleyDice(k0 + i, p);
      let r = res;
      if (i > 0) {
        if (vd.difficulty === "impossible") {
          say(`Raffica ${i + 1} di ${attacker.name} su ${v.bersaglio}: troppe raffiche, non può andare a segno.`, { kind: "miss", attacker: attacker.name, target: v.bersaglio });
          continue;
        }
        const d = d100Check(this.rng, skillValue, { difficulty: vd.difficulty === "critical" ? "extreme" : vd.difficulty, bonus: vd.bonus, penalty: vd.penalty });
        r = { roll: d.roll, level: d.level, success: vd.difficulty === "critical" ? d.level === "critical" : d.success };
        const dice = [vd.penalty ? `${vd.penalty} dad${vd.penalty > 1 ? "i" : "o"} penalità` : "", vd.bonus ? `${vd.bonus} dad${vd.bonus > 1 ? "i" : "o"} bonus` : "", vd.difficulty !== "regular" ? DIFFICULTY_IT[vd.difficulty === "critical" ? "extreme" : vd.difficulty] + (vd.difficulty === "critical" ? " (serve un critico)" : "") : ""].filter(Boolean).join(", ");
        say(`Raffica ${i + 1} di ${attacker.name} su ${v.bersaglio} (${p.abilita} ${skillValue}${dice ? `, ${dice}` : ""}): ${d.roll}, ${r.success ? LEVEL_IT[d.level] : "fallimento"}`,
          { kind: "attack_roll", attacker: attacker.name, target: v.bersaglio, skill: p.abilita, value: skillValue, roll: d.roll, level: r.success ? d.level : "failure", shot: i + 1 });
      }
      if (r.roll >= p.malf) {
        say(`L'arma di ${attacker.name} (${p.arma}) si inceppa alla raffica ${i + 1}: il resto dei colpi non parte.`, { kind: "malfunction", attacker: attacker.name, weapon: p.arma });
        break;
      }
      const diff: Difficulty = vd.difficulty === "regular" || vd.difficulty === "hard" ? vd.difficulty : "extreme";
      const b = burstHits(r.level, r.success, v.colpi, i === 0 ? p.difficulty : diff);
      if (!b.hits) {
        say(`${attacker.name} manca ${v.bersaglio} (raffica ${i + 1}, ${v.colpi} colpi).`, { kind: "miss", attacker: attacker.name, target: v.bersaglio });
        continue;
      }
      say(`Raffica ${i + 1} di ${attacker.name} su ${v.bersaglio}: ${v.colpi} proiettili, ${b.hits} a segno${b.impaling ? `, ${b.impaling} perforant${b.impaling > 1 ? "i" : "e"}` : ""}.`,
        { kind: "burst", attacker: attacker.name, target: v.bersaglio, bullets: v.colpi, hits: b.hits, impaling: b.impaling });
      for (let k = 0; k < b.hits; k++) lines.push(await this.dealDamage(attacker.id, attacker.name, v.bersaglio, p.danno, `${p.arma}, raffica ${i + 1}`, "fuoco", k < b.impaling ? "impale" : "normal", turnId, party));
    }
    return lines;
  }

  /** A successful maneuver: the target is disarmed, thrown down, held, pushed (rulebook p. 106). */
  private applyManeuver(attacker: string, target: string, goal: string, party: { id: string; name: string }[], turnId: number): string {
    const eff = maneuverEffect(goal, attacker);
    const text = `Manovra riuscita: ${attacker} ${goal || "mette in svantaggio"} ${target}. ${target} ${eff.text}.`;
    const who = party.find((x) => sameName(x.name, target));
    if (who) setWorld(this.sql, `condizioni.${who.id}`, { chi: who.name, stato: eff.state, penalita: eff.penalty }, turnId, "archivist");
    else {
      const k = this.foeKey(target);
      const en = loadWorld(this.sql)[k] as Enemy | undefined;
      if (en) setWorld(this.sql, k, { ...en, condizione: eff.state, penalita: eff.penalty } satisfies Enemy, turnId, "archivist");
    }
    this.systemEvent(text, who?.id ?? null, { kind: "maneuver", attacker, target, goal, state: eff.state }, turnId);
    return text;
  }

  /**
   * Rolls a damage and takes the HP off. The damage bonus counts in melee, never for firearms (p. 33);
   * "max" is the maximum (an extreme success), "impale" the maximum plus a roll of the weapon (p. 103).
   */
  private async dealDamage(
    attackerId: string | null, attacker: string, target: string, expr: string, weapon: string, kind: AttackKind, mode: "normal" | "max" | "impale",
    turnId: number, party: { id: string; name: string }[],
  ): Promise<string> {
    let db: string | null = null;
    if (attackerId && kind !== "fuoco") {
      const ac = await this.playable(attackerId);
      db = damageBonusOf(ac.template, ac.data);
    }
    const exp = damageExpression(expr, db) ?? damageExpression("1d3+db", db) ?? "1d3";
    const r = rollDice(exp, mode === "normal" ? this.rng : { die: (s: number) => s });
    let total = Math.max(0, r.total);
    let resolved = r.resolved;
    if (mode === "impale") {
      const weaponOnly = damageExpression(expr, null) ?? exp;
      const extra = rollDice(weaponOnly, this.rng);
      total += Math.max(0, extra.total);
      resolved = `${r.resolved} (massimo) + ${extra.resolved}`;
    }
    const note = mode === "impale" ? " — colpo perforante" : mode === "max" ? " — danno massimo" : "";
    const who = findByName(party, target);
    // An enemy's armour, immunities and weaknesses (rulebook p. 108; Riccardo, 20/12/2026).
    const rolledTotal = total;
    let reduced: string[] = [];
    const foe = !who ? (loadWorld(this.sql)[this.foeKey(target)] as Enemy | undefined) : undefined;
    if (foe && typeof foe === "object" && (foe.armatura || specialsOf(foe).length)) {
      const min = Math.max(0, rollDice(exp, { die: () => 1 }).total);
      const d = applyDefenses(total, Math.min(total, min), damageTags(kind, weapon, impales(kind, weapon)), foe, weapon);
      reduced = d.notes;
      total = d.total;
    }
    const head = `${attacker === "il fuoco" ? "Danno del fuoco" : `Danno di ${attacker}`} a ${target} (${weapon}): ${resolved} = ${rolledTotal}${note}${reduced.length ? `; ${reduced.join("; ")}: ${total} a segno` : ""}`;
    this.systemEvent(head, attackerId, { kind: "damage", attacker, target, weapon, resolved, total, mode, ...(reduced.length ? { rolled: rolledTotal, reduced } : {}) }, turnId);
    let applied = "";
    if (who) {
      const tc = await this.playable(who.id);
      const hp = hpField(tc.template);
      applied = hp
        ? await this.applyEffect({ chi: who.id, campo: hp.path, op: "delta", valore: -total, condizione: "sempre", motivo: `colpo di ${attacker}` } as TurnPlan["effetti"][number], party, turnId)
        : `${tc.name} non ha un campo PF`;
      // A wound spoils the aim (p. 112).
      const aim = loadWorld(this.sql)[`attacchi.${who.id}`] as PendingAttack | undefined;
      if (aim?.mira !== undefined && total > 0) setWorld(this.sql, `attacchi.${who.id}`, { ...aim, mira: undefined }, turnId, "archivist");
    } else {
      if (!loadWorld(this.sql)[this.foeKey(target)]) {
        setWorld(this.sql, this.foeKey(target), { nome: target, pf: 10, pf_max: 10, stato: "illeso", note: "PF stimati" } satisfies Enemy, turnId, "archivist");
      }
      applied = this.applyEnemyEffect({ chi: target, campo: "pf", op: "delta", valore: -total, condizione: "sempre", motivo: `colpo di ${attacker}` } as TurnPlan["effetti"][number], turnId);
    }
    return `${head}. ${applied}`;
  }

  /** The roll the player wrote is the one the Master asked: the same check (whatever the language) or the same dice. */
  private sameRoll(c: PlayCharacter, asked: string, given: string): boolean {
    const name = (x: string) => parseCheckWords(x.replace(/#.*$/, "")).query.trim().toLowerCase();
    const a = name(asked);
    const g = name(given);
    if (a === g) return true;
    const st = this.loadState(c.id);
    const ra = findRollable(c.template, c.data, st, a);
    const rg = findRollable(c.template, c.data, st, g);
    return !!ra && !!rg && ra.label === rg.label;
  }

  /** The match was started (its opening turn exists). Before, rolls are free: the players try their sheets. */
  private storyBegun(): boolean {
    return !!this.sql.exec("SELECT 1 FROM turns WHERE mode = 'opening' LIMIT 1").toArray()[0];
  }

  /** The CON of a sheet, whatever its language. */
  private conOf(c: PlayCharacter) {
    const st = this.loadState(c.id);
    return findRollable(c.template, c.data, st, "CON") ?? findRollable(c.template, c.data, st, "COS") ?? findRollable(c.template, c.data, st, "Costituzione");
  }

  /** After a major wound: a PC rolls CON when the Master asks; a party NPC rolls now. */
  private async askConRolls(plan: TurnPlan, ctx: { seated: { id: string; name: string }[]; npcs: { id: string; name: string }[] }, turnId: number) {
    const world = loadWorld(this.sql);
    for (const [k, v] of Object.entries(world)) {
      if (!k.startsWith("prova_cos.") || !v) continue;
      const id = k.slice("prova_cos.".length);
      const pc = ctx.seated.find((x) => x.id === id);
      const npc = ctx.npcs.find((x) => x.id === id);
      if (!pc && !npc) continue;
      const c = await this.playable(id);
      const con = this.conOf(c);
      if (!con) {
        setWorld(this.sql, k, null, turnId, "archivist");
        continue;
      }
      if (pc) {
        if (!plan.richieste_tiro.some((r) => sameName(r.chi, pc.name) && r.prova.toLowerCase().startsWith(con.label.toLowerCase()))) plan.richieste_tiro.push({ chi: pc.name, prova: con.label });
      } else {
        setWorld(this.sql, k, null, turnId, "archivist");
        const r = d100Check(this.rng, con.value);
        this.systemEvent(`Prova di ${con.label} di ${c.name} dopo la ferita grave: ${r.roll}, ${LEVEL_IT[r.level]}`, c.id, { kind: "attack_roll", attacker: c.name, skill: con.label, value: con.value, roll: r.roll, level: r.level }, turnId);
        this.conOutcome(c, r.success, turnId);
      }
    }
  }

  /** The CON roll after a major wound: on a failure the character faints and leaves the turns. */
  private conOutcome(c: PlayCharacter, success: boolean, turnId: number): string {
    const text = success ? `${c.name} resta cosciente nonostante la ferita grave.` : `${c.name} perde i sensi per la ferita grave: non agisce finché non si riprende o viene curato.`;
    if (!success) setWorld(this.sql, `condizioni.${c.id}`, { chi: c.name, stato: "privo di sensi", penalita: false }, turnId, "archivist");
    this.systemEvent(text, c.id, { kind: "hp", who: c.name, why: success ? "prova di COS riuscita" : "prova di COS fallita", down: !success, con: true }, turnId);
    return text;
  }

  /** The open roll request of a character in the Master's last message, if any. */
  private openRollRequest(characterId: string): { messageId: number; index: number; args: string; purpose?: string } | null {
    return this.openRollRequests(characterId)[0] ?? null;
  }

  private openRollRequests(characterId: string): { messageId: number; index: number; args: string; purpose?: string }[] {
    const m = this.sql.exec<{ id: number; meta_json: string | null }>("SELECT id, meta_json FROM messages WHERE role = 'master' AND hidden = 0 ORDER BY id DESC LIMIT 1").toArray()[0];
    if (!m?.meta_json) return [];
    const reqs = (JSON.parse(m.meta_json) as { roll_requests?: (RollRequest & { done?: boolean })[] }).roll_requests ?? [];
    return reqs.flatMap((r, index) => (r.character_id === characterId && !r.done ? [{ messageId: m.id, index, args: r.args, purpose: r.purpose }] : []));
  }

  private closeRollRequest(r: { messageId: number; index: number }) {
    const m = this.sql.exec<{ meta_json: string }>("SELECT meta_json FROM messages WHERE id = ?", r.messageId).one();
    const meta = JSON.parse(m.meta_json) as { roll_requests: (RollRequest & { done?: boolean })[] };
    meta.roll_requests[r.index]!.done = true;
    this.sql.exec("UPDATE messages SET meta_json = ? WHERE id = ?", JSON.stringify(meta), r.messageId);
  }


  // ======================= combat turns (combat.ts) =======================

  /** Out of the fight: dead PCs and NPCs, PCs without a player, enemies at 0 HP. */
  private combatOut(world: Record<string, unknown>): (c: Combatant) => boolean {
    const fallen = new Set(this.fallenIds());
    const seated = new Set(this.pcIds());
    // A PC or party NPC at 0 HP is unconscious or dying: out of the turns (live test 11: Jacob at 0 HP was
    // still the one to act).
    const down = (c: Combatant) => {
      if (!c.id || !c.hp_key) return false;
      const v = Number(this.loadState(c.id)[c.hp_key]);
      return Number.isFinite(v) && v <= 0;
    };
    return (c) =>
      c.tipo === "nemico" ? (((world[enemyKey(c.nome)] as Enemy | undefined)?.pf ?? 1) <= 0 || (world[enemyKey(c.nome)] as Enemy | undefined)?.stato === "fuggito")
      : !!c.id && (fallen.has(c.id) || (c.tipo === "pg" && !seated.has(c.id)) || down(c) || ["privo di sensi", LEFT_FIGHT, DYING, STABILIZED].includes((world[`condizioni.${c.id}`] as { stato?: string } | undefined)?.stato ?? ""));
  }

  // ======================= Chases (rulebook chapter 7; chase.ts) =======================

  /** Out of a chase: escaped, caught, dead, unconscious or dying. */
  private chaseOut(world: Record<string, unknown>): (c: Combatant) => boolean {
    const fallen = new Set(this.fallenIds());
    return (c) => !!(c as ChaseParticipant).fuori
      || (!!c.id && (fallen.has(c.id) || ["privo di sensi", DYING, STABILIZED].includes((world[`condizioni.${c.id}`] as { stato?: string } | undefined)?.stato ?? "")));
  }

  /** A character's MOV from the sheet, or null. */
  private movOf(c: PlayCharacter): number | null {
    const st = this.loadState(c.id);
    const r = findRollable(c.template, c.data, st, "MOV") ?? findRollable(c.template, c.data, st, "Movimento");
    return r && r.value > 0 && r.value <= 30 ? r.value : null;
  }

  /** The <fase> block during a chase, or null outside one. */
  private chasePhase(world: Record<string, unknown>, actor: string, mode: string): string | null {
    const st = world[CHASE_KEY] as ChaseState | undefined;
    if (!st) return null;
    if (st.fase === "velocita") return renderChase(st, [], null);
    const out = this.chaseOut(world);
    if (mode === "roll" && !(st.attesa && sameName(st.attesa, actor))) {
      return `${renderChase(st, [], null)}\nRisolvi solo l'esito del tiro appena fatto: nessun altro si muove ora.`;
    }
    const r = resolveSlots({ ...st, attesa: undefined }, mode === "opening" || mode === "resume" ? null : actor, out);
    return renderChase(st, r.resolved.map((x) => x.c), r.waitingFor);
  }

  /** For the match page: the round, who flees and who pursues, where, and whose turn it is. */
  private chaseInfo() {
    const world = loadWorld(this.sql);
    const st = world[CHASE_KEY] as ChaseState | undefined;
    if (!st) return null;
    const out = this.chaseOut(world);
    return {
      round: st.round, phase: st.fase,
      locations: st.luoghi.map((l) => ({ nome: l.nome, ostacolo: l.ostacolo ? `${l.ostacolo.tipo}: ${l.ostacolo.descrizione}` : null })),
      order: st.ordine.map((p) => ({ nome: p.nome, tipo: p.tipo, ruolo: p.ruolo, mov: p.mov, posizione: p.posizione, azioni: p.fuori ? 0 : movementActions(st, p.nome), out: out(p), fuori: p.fuori ?? null })),
      waiting: st.fase === "velocita" ? null : st.attesa ?? waitingPc(st, out)?.nome ?? null,
    };
  }

  /**
   * The planner's start or end of a chase, the speed rolls, then this turn's moves in DEX order.
   * Recorded with the turn: undo takes it back.
   */
  private async chaseFromPlan(
    turnId: number, turn: TurnRow, plan: TurnPlan, actor: string,
    ctx: { seated: { id: string; name: string }[]; npcs: { id: string; name: string }[] },
  ): Promise<{ text: string; line: string; meta?: Record<string, unknown> }> {
    const world = loadWorld(this.sql);
    let st = world[CHASE_KEY] as ChaseState | undefined;
    const say = (t: string, event: Record<string, unknown> = {}) => this.systemEvent(t, null, { kind: "chase", ...event }, turnId);
    const finish = (why: string) => {
      setWorld(this.sql, CHASE_KEY, null, turnId, "archivist");
      say(`Fine dell'inseguimento: ${why}.`, { phase: "end", why });
      return { text: `L'inseguimento è finito (${why}): si torna alla narrazione.`, line: `Fine dell'inseguimento: ${why}`, meta: { ended: true } };
    };
    if (st && (plan.inseguimento.azione === "finisce" || world[COMBAT_KEY])) return finish(world[COMBAT_KEY] ? "si combatte" : "lo ha deciso il Master");
    const speedAsk = (p: ChaseParticipant) => {
      plan.richieste_tiro = plan.richieste_tiro.filter((r) => !sameName(r.chi, p.nome));
      plan.richieste_tiro.push({ chi: p.nome, prova: p.veicolo ? "Drive Auto" : "Costituzione" });
    };
    if (!st && plan.inseguimento.azione === "inizia" && !world[COMBAT_KEY]) {
      const list = plan.inseguimento.partecipanti;
      if (!list.some((p) => p.ruolo === "fugge") || !list.some((p) => p.ruolo === "insegue")) return { text: "", line: "" };
      const party = [...ctx.seated.map((x) => ({ ...x, tipo: "pg" as const })), ...ctx.npcs.map((x) => ({ ...x, tipo: "png" as const }))];
      const parts: Omit<ChaseParticipant, "posizione" | "mov">[] = [];
      const con = new Map<string, number>();
      for (const l of list) {
        const p = party.find((x) => sameName(x.name, l.nome));
        if (!p) {
          parts.push({ nome: l.nome, tipo: "nemico", ruolo: l.ruolo, des: l.des, mov_base: l.mov, ...(l.veicolo ? { veicolo: l.veicolo } : {}) });
          continue;
        }
        const pc = await this.playable(p.id);
        const c = findRollable(pc.template, pc.data, this.loadState(pc.id), l.veicolo ? "Drive Auto" : "CON");
        if (c) con.set(p.name, c.value);
        parts.push({ nome: p.name, id: p.id, tipo: p.tipo, ruolo: l.ruolo, des: this.dexOf(pc) ?? l.des, mov_base: this.movOf(pc) ?? l.mov, ...(l.veicolo ? { veicolo: l.veicolo } : {}) });
      }
      st = startChase(parts, plan.inseguimento.luoghi.map((l) => ({ nome: l.nome, ...(l.ostacolo?.descrizione ? { ostacolo: { tipo: l.ostacolo.tipo, descrizione: l.ostacolo.descrizione, prova: l.ostacolo.prova, ...(l.ostacolo.pf ? { pf: l.ostacolo.pf } : {}) } } : {}) })));
      say(`Inizia l'inseguimento. Fuggono: ${st.ordine.filter((p) => p.ruolo === "fugge").map((p) => `${p.nome} (MOV ${p.mov_base})`).join(", ")}; inseguono: ${st.ordine.filter((p) => p.ruolo === "insegue").map((p) => `${p.nome} (MOV ${p.mov_base})`).join(", ")}. Tiro di velocità per tutti.`, { phase: "start" });
      // The speed rolls: the PCs roll themselves, the others are rolled by the server.
      for (const p of st.ordine) {
        if (p.tipo === "pg") continue;
        const target = con.get(p.nome) ?? 50;
        const r = d100Check(this.rng, target);
        st = applySpeed(st, p.nome, r.level);
        const now = st.ordine.find((x) => x.nome === p.nome)!;
        say(`Tiro di velocità di ${p.nome} (${p.veicolo ? "Drive Auto" : "COS"} ${target}): ${r.roll}, ${LEVEL_IT[r.level]} → MOV ${now.mov}.`, { phase: "speed", who: p.nome, mov: now.mov });
      }
      for (const p of st.ordine) if (p.tipo === "pg") speedAsk(p);
      setWorld(this.sql, CHASE_KEY, st, turnId, "archivist");
      if (!speedPending(st).length) return this.chaseEstablished(st, turnId, say, finish);
      return { text: renderChase(st, [], null), line: `Inseguimento: tiri di velocità di ${speedPending(st).map((p) => p.nome).join(", ")}`, meta: { phase: "velocita" } };
    }
    if (!st) return { text: "", line: "" };

    if (st.fase === "velocita") {
      // The PC's speed roll that started this turn.
      if (turn.mode === "roll" && turn.trigger_message_id) {
        const roll = this.sql.exec<{ label: string; outcome_level: string | null }>("SELECT label, outcome_level FROM rolls WHERE message_id = ? ORDER BY id DESC LIMIT 1", turn.trigger_message_id).toArray()[0];
        const p = speedPending(st).find((x) => sameName(x.nome, actor));
        if (roll && p && /(con\b|costituz|constitution|drive|guid)/i.test(roll.label)) {
          st = applySpeed(st, p.nome, (roll.outcome_level ?? "failure") as Level);
          say(`Tiro di velocità di ${p.nome}: MOV ${st.ordine.find((x) => x.nome === p.nome)!.mov}.`, { phase: "speed", who: p.nome });
          setWorld(this.sql, CHASE_KEY, st, turnId, "archivist");
        }
      }
      const pending = speedPending(st);
      if (pending.length) {
        for (const p of pending) if (p.tipo === "pg" && !sameName(p.nome, actor)) speedAsk(p);
        if (pending.some((p) => sameName(p.nome, actor))) speedAsk(pending.find((p) => sameName(p.nome, actor))!);
        return { text: renderChase(st, [], null), line: `Inseguimento: aspettano il tiro di velocità ${pending.map((p) => p.nome).join(", ")}`, meta: { phase: "velocita" } };
      }
      return this.chaseEstablished(st, turnId, say, finish);
    }

    // The rounds: like a fight's slots (combat.ts), with each one's moves.
    const out = this.chaseOut(world);
    if (turn.mode === "roll" && !(st.attesa && sameName(st.attesa, actor))) return { text: renderChase(st, [], null), line: "" };
    const base: ChaseState = { ...st, attesa: undefined };
    const pendingRoll = plan.richieste_tiro.some((r) => sameName(r.chi, actor));
    const r = resolveSlots(base, pendingRoll ? null : actor, out);
    const movers = new Set([...r.resolved.map((x) => normName(x.c.nome)), ...(pendingRoll ? [normName(actor)] : [])]);
    let next: ChaseState = { ...base, round: r.next.round, indice: r.next.indice, ...(r.next.agito ? { agito: r.next.agito } : {}) };
    const moved: string[] = [];
    for (const m of plan.movimenti) {
      const p = next.ordine.find((x) => sameName(x.nome, m.chi));
      if (!p || !movers.has(normName(p.nome))) continue;
      const steps = Math.min(m.luoghi, movementActions(next, p.nome));
      next = moveParticipant(next, p.nome, steps, m.azioni_perse);
      const after = next.ordine.find((x) => x.nome === p.nome)!;
      moved.push(`${p.nome} ${steps > 0 ? `avanza di ${steps}` : "resta"}${after.fuori === "scappato" ? " ed esce dall'ultimo luogo: scappa" : ` (${next.luoghi[after.posizione]?.nome})`}${m.azioni_perse ? `, perde ${m.azioni_perse} azioni` : ""}`);
    }
    // Whoever acted and lost nothing has paid their debt.
    next = { ...next, ordine: next.ordine.map((p) => (movers.has(normName(p.nome)) && !plan.movimenti.some((m) => sameName(m.chi, p.nome) && m.azioni_perse) ? { ...p, debito: undefined } : p)) };
    const attesa = pendingRoll && r.waitingFor && sameName(r.waitingFor.nome, actor) ? actor : undefined;
    if (attesa) next = { ...next, attesa };
    setWorld(this.sql, CHASE_KEY, next, turnId, "archivist");
    if (moved.length) say(`Inseguimento: ${moved.join("; ")}.`, { phase: "move", track: renderTrack(next) });
    const over = chaseOver(next);
    if (over) return finish(over === "presi" ? "chi fuggiva è stato preso" : "chi fuggiva è scappato");
    if (next.round > st.round) say(`Round ${next.round} dell'inseguimento.`, { phase: "round", round: next.round });
    const waiting = attesa ?? r.waitingFor?.nome ?? null;
    return {
      text: renderChase(next, r.resolved.map((x) => x.c), r.waitingFor),
      line: `Inseguimento, round ${st.round}: agiscono ${r.resolved.map((x) => x.c.nome).join(", ") || "nessuno"}${waiting ? `; poi tocca a ${waiting}` : ""}`,
      meta: { round: next.round, waiting },
    };
  }

  /** After the speed rolls: an escape at once, or the chase cut to two locations (p. 132-133). */
  private chaseEstablished(
    st: ChaseState, turnId: number, say: (t: string, e?: Record<string, unknown>) => void,
    finish: (why: string) => { text: string; line: string; meta?: Record<string, unknown> },
  ): { text: string; line: string; meta?: Record<string, unknown> } {
    const { state, escaped } = establish(st);
    if (escaped) return finish("chi fuggiva è più veloce e semina gli inseguitori");
    setWorld(this.sql, CHASE_KEY, state, turnId, "archivist");
    say(`L'inseguimento si gioca: gli inseguitori sono a due luoghi di distanza. ${renderTrack(state)}`, { phase: "established", track: renderTrack(state) });
    const out = this.chaseOut(loadWorld(this.sql));
    const r = resolveSlots(state, null, out);
    return { text: renderChase(state, r.resolved.map((x) => x.c), r.waitingFor), line: "Inseguimento: si parte, inseguitori a due luoghi", meta: { round: state.round, waiting: r.waitingFor?.nome ?? null } };
  }

  /** For the match page: the round, the order and whose turn it is. */
  private combatInfo() {
    const world = loadWorld(this.sql);
    const cs = world[COMBAT_KEY] as CombatState | undefined;
    if (!cs) return null;
    const out = this.combatOut(world);
    return {
      round: cs.round,
      order: cs.ordine.map((c) => {
        const en = c.tipo === "nemico" ? (world[enemyKey(c.nome)] as Enemy | undefined) : undefined;
        const pf = en ? en.pf : c.id && c.hp_key ? Number(this.loadState(c.id)[c.hp_key]) : NaN;
        const max = en ? en.pf_max : c.hp_max;
        const am = world[ammoKey(c.nome)] as Ammo | undefined;
        const cond = c.id ? (world[`condizioni.${c.id}`] as { stato?: string } | undefined)?.stato : undefined;
        // Enemies: only a bar in tenths, never the points (Riccardo, 20/12/2026).
        const known = Number.isFinite(pf) && !en;
        return { nome: c.nome, tipo: c.tipo, out: out(c), pf: known ? pf : null, pf_max: known ? max ?? null : null, ...(en ? { vita: vitalPct(en.pf, en.pf_max) } : {}), stato: en?.stato ?? cond ?? null, colpi: am && typeof am === "object" ? ammoText(am) : null };
      }),
      next: cs.ordine[cs.indice]?.nome ?? null,
      waiting: cs.attesa ?? waitingPc(cs, out)?.nome ?? null,
    };
  }

  /** The <fase> block during a fight, or null outside one. */
  private combatPhase(world: Record<string, unknown>, actor: string, mode: string): string | null {
    const cs = world[COMBAT_KEY] as CombatState | undefined;
    if (!cs) return null;
    const out = this.combatOut(world);
    const ammo = this.ammoLines(cs.ordine.map((c) => c.nome));
    if (mode === "roll") return (cs.attesa && sameName(cs.attesa, actor) ? renderCombat({ ...cs, attesa: undefined }, actor, out) : renderCombat(cs, null, out, true)) + ammo;
    return renderCombat(cs, mode === "opening" || mode === "resume" ? null : actor, out) + ammo;
  }

  /** A character's DEX from the sheet (for the order), or null. */
  private dexOf(c: PlayCharacter): number | null {
    for (const g of c.template.groups) {
      if (g.type === "list") continue;
      const f = (g.fields ?? []).find((x) => /^(des|dex|destrezza|dexterity)$/i.test(x.key));
      const v = f ? (c.data[g.key] as Record<string, unknown> | undefined)?.[f.key] : undefined;
      if (typeof v === "number") return v;
    }
    return null;
  }

  /** The planner's start or end of a fight, then this turn's slots. */
  private async combatFromPlan(
    turnId: number, plan: TurnPlan, actor: string, mode: string,
    ctx: { seated: { id: string; name: string }[]; npcs: { id: string; name: string }[] },
  ): Promise<{ text: string; line: string; meta?: Record<string, unknown> }> {
    let start: Combatant[] | undefined;
    // A fight starts when the planner says so, and also when an enemy enters or is hit: the live test
    // (20/12/2026) had a dog with HP and a blow, and no turns, because "inizia" never came.
    const world0 = loadWorld(this.sql);
    const hitEnemies = plan.effetti.map((e) => world0[this.foeKey(e.chi)] as Enemy | undefined).filter((e): e is Enemy => !!e && e.pf > 0);
    // Not when a chase is on or starts now: an enemy who pursues is declared too (live chase test, 20/12/2026).
    const chasing = !!world0[CHASE_KEY] || plan.inseguimento.azione === "inizia";
    const implied = plan.combattimento.azione === "nessuna" && !chasing && (plan.nemici.length > 0 || hitEnemies.length > 0 || plan.attacchi.length > 0);
    if ((plan.combattimento.azione === "inizia" || implied) && !world0[COMBAT_KEY]) {
      const party = [...ctx.seated.map((x) => ({ ...x, tipo: "pg" as const })), ...ctx.npcs.map((x) => ({ ...x, tipo: "png" as const }))];
      const listed = [
        ...plan.combattimento.combattenti,
        ...plan.nemici.map((n) => ({ nome: n.nome, des: n.des ?? 50 })),
        ...hitEnemies.map((e) => ({ nome: e.nome, des: 50 })),
        ...plan.attacchi.flatMap((a) => [a.attaccante, a.bersaglio]).map((n) => ({ nome: n, des: 50 })),
      ];
      // A readied firearm goes at DEX +50 (rulebook p. 112; Riccardo, 20/12/2026).
      const ready = (n: string) => (plan.combattimento.combattenti.some((c) => sameName(c.nome, n) && c.arma_pronta) ? 50 : 0);
      const named = party.filter((p) => listed.some((l) => sameName(l.nome, p.name)) || sameName(p.name, actor));
      // The party fights together unless the planner named only some of them.
      const members = named.length > 1 ? named : party;
      start = [];
      for (const p of members) {
        const pc = await this.playable(p.id);
        const hp = hpField(pc.template);
        const max = hp ? hpMax(pc.template, pc.data, this.loadState(pc.id), hp.path, hp.max) : null;
        start.push({ nome: p.name, id: p.id, des: (this.dexOf(pc) ?? listed.find((l) => sameName(l.nome, p.name))?.des ?? 50) + ready(p.name), tipo: p.tipo, ...(hp ? { hp_key: hp.path } : {}), ...(max ? { hp_max: max } : {}) });
      }
      for (const l of listed) if (!party.some((p) => sameName(l.nome, p.name)) && !start.some((c) => sameName(c.nome, l.nome))) start.push({ nome: l.nome, des: l.des + ready(l.nome), tipo: "nemico" });
    }
    // Who flees or gets out of reach leaves the turns (live test 15: Melissa ran out of the door and kept her turn).
    const cs0 = loadWorld(this.sql)[COMBAT_KEY] as CombatState | undefined;
    for (const n of plan.combattimento.escono) {
      const c = cs0?.ordine.find((o) => sameName(o.nome, n));
      if (!c) continue;
      if (c.tipo === "nemico") {
        const en = loadWorld(this.sql)[enemyKey(c.nome)] as Enemy | undefined;
        if (en) setWorld(this.sql, enemyKey(c.nome), { ...en, stato: "fuggito" } satisfies Enemy, turnId, "archivist");
      } else if (c.id) setWorld(this.sql, `condizioni.${c.id}`, { stato: LEFT_FIGHT }, turnId, "archivist");
      this.systemEvent(`${c.nome} esce dallo scontro.`, c.id ?? null, { kind: "combat", phase: "leave", who: c.nome }, turnId);
    }
    const end = plan.combattimento.azione === "finisce";
    const roundBefore = (loadWorld(this.sql)[COMBAT_KEY] as CombatState | undefined)?.round ?? 0;
    const res = this.advanceCombat(turnId, actor, mode, { start, end, actorRollPending: plan.richieste_tiro.some((r) => sameName(r.chi, actor)) });
    const roundAfter = (loadWorld(this.sql)[COMBAT_KEY] as CombatState | undefined)?.round ?? 0;
    if (roundBefore && roundAfter > roundBefore) {
      const dying = [...await this.burnRolls(turnId), ...await this.dyingRolls(turnId)];
      if (dying.length) res.line = [res.line, ...dying].filter(Boolean).join("\n");
    }
    return res;
  }

  /**
   * Moves the fight on by this turn: who acted, who waits, the round. Recorded with the turn (undo
   * takes it back). Returns the text for the narrator and a line for the dice block.
   */
  private advanceCombat(
    turnId: number, actor: string, mode: string,
    o: { start?: Combatant[]; end?: boolean; endWhy?: string; actorRollPending: boolean },
  ): { text: string; line: string; meta?: Record<string, unknown> } {
    let world = loadWorld(this.sql);
    let cs = world[COMBAT_KEY] as CombatState | undefined;
    const say = (t: string, event: Record<string, unknown> = { kind: "combat" }) => this.systemEvent(t, null, event, turnId);
    const finish = (why: string) => {
      for (const [k, v] of Object.entries(loadWorld(this.sql))) {
        if (k.startsWith("in_fiamme.") && v) setWorld(this.sql, k, null, turnId, "archivist");
        if (k.startsWith("condizioni.") && (v as { stato?: string } | null)?.stato === LEFT_FIGHT) setWorld(this.sql, k, null, turnId, "archivist");
      }
      // A fight that was a beat of the story has happened, whoever won it.
      const w = (loadWorld(this.sql)[WOVEN_KEY] as Woven | undefined) ?? {}, threads = this.threads(w);
      const steps = stepsByEvents(threads, w, { fought: (cs?.ordine ?? []).filter((c) => c.tipo === "nemico").map((c) => ({ who: c.nome, text: `Scontro con ${c.nome}: ${why}` })) }, turnId);
      if (steps.length) setWorld(this.sql, WOVEN_KEY, woven(w, threads, steps), turnId, "plan");
      setWorld(this.sql, COMBAT_KEY, null, turnId, "archivist");
      setWorld(this.sql, "scena.combattimento", false, turnId, "archivist");
      say(`Fine del combattimento: ${why}.`, { kind: "combat", phase: "end", why });
      return { text: `Il combattimento è finito (${why}): si torna alla narrazione.`, line: `Fine del combattimento: ${why}` , meta: { ended: true } };
    };
    if (cs && o.end) return finish(o.endWhy ?? "lo ha deciso il Master");
    if (!cs && o.start?.length) {
      cs = startCombat(o.start);
      setWorld(this.sql, COMBAT_KEY, cs, turnId, "archivist");
      setWorld(this.sql, "scena.combattimento", true, turnId, "archivist");
      say(`Inizia il combattimento. Ordine per DES: ${cs.ordine.map((c) => `${c.nome} (${c.des})`).join(" → ")}.`, { kind: "combat", phase: "start", order: cs.ordine.map((c) => ({ nome: c.nome, des: c.des, tipo: c.tipo })) });
      world = loadWorld(this.sql);
    }
    if (!cs) return { text: "", line: "" };
    const out = this.combatOut(world);
    const enemies = cs.ordine.filter((c) => c.tipo === "nemico");
    if (enemies.length && enemies.every(out)) return finish("tutti i nemici sono fuori combattimento");
    // Nobody of the party can act any more (Riccardo, 20/12/2026: "lo scontro non si è fermato neanche con
    // entrambi i membri del party fuori combattimento").
    const party = cs.ordine.filter((c) => c.tipo !== "nemico");
    if (party.length && party.every(out)) return finish("tutto il party è fuori combattimento");
    if (mode === "roll" && !(cs.attesa && sameName(cs.attesa, actor))) {
      return { text: renderCombat(cs, null, out, true), line: "", meta: { round: cs.round } };
    }
    const base: CombatState = { ...cs, attesa: undefined };
    const who = o.actorRollPending ? null : actor;
    const r = resolveSlots(base, who, out);
    const attesa = o.actorRollPending && r.waitingFor && sameName(r.waitingFor.nome, actor) ? actor : undefined;
    // Who starts a fight out of DEX order has used their action for this round.
    const firstStrike = !!o.start && !attesa && !r.actorActed && cs.ordine.some((c) => c.tipo === "pg" && sameName(c.nome, actor));
    const next: CombatState = { ...r.next, ...(attesa ? { attesa } : {}), ...(firstStrike ? { agito: [...(r.next.agito ?? []), actor] } : {}) };
    setWorld(this.sql, COMBAT_KEY, next, turnId, "archivist");
    if (next.round > cs.round) say(`Round ${next.round} del combattimento.`, { kind: "combat", phase: "round", round: next.round });
    const waiting = attesa ?? r.waitingFor?.nome ?? null;
    return {
      text: renderCombat(base, who, out) + this.ammoLines(cs.ordine.map((c) => c.nome)),
      line: `Combattimento, round ${cs.round}: agiscono ${r.resolved.map((x) => x.c.nome).join(", ") || "nessuno"}${waiting ? `; poi tocca a ${waiting}` : ""}`,
      meta: { round: next.round, waiting },
    };
  }

  /**
   * After a party member's HP change (effects and archivist): major wound, a blow that kills, 0 HP
   * (wounds.ts). A death goes in "fallen" with the turn, so undo takes it back.
   */
  private afterHp(c: PlayCharacter, key: string, prev: unknown, next: unknown, turnId: number, delta?: number) {
    const hp = hpField(c.template);
    if (!hp || hp.path !== key || typeof prev !== "number" || typeof next !== "number") return;
    const state = this.loadState(c.id);
    const hadMajor = !!loadWorld(this.sql)[`ferita_grave.${c.id}`];
    const w = woundOutcome(prev, next, hpMax(c.template, c.data, state, hp.path, hp.max), c.template.dice_system === "d100_levels", delta !== undefined && delta < 0 ? -delta : undefined, hadMajor);
    if (w.kind === "none") return;
    // Dying (rulebook p. 120): 0 HP with a major wound, now or earlier. A CON roll at every round's end.
    if (w.kind === "major" || (w.kind === "zero" && w.dying)) setWorld(this.sql, `ferita_grave.${c.id}`, true, turnId, "archivist");
    if (w.kind === "zero" && w.dying) {
      setWorld(this.sql, `condizioni.${c.id}`, { chi: c.name, stato: DYING }, turnId, "archivist");
      setWorld(this.sql, `prova_cos.${c.id}`, null, turnId, "archivist");
    }
    let text: string;
    if (w.kind === "dead") {
      if (this.fallenIds().includes(c.id)) return;
      this.sql.exec("INSERT INTO fallen (character_id, turn_id, cause, created_at) VALUES (?, ?, ?, ?)", c.id, turnId, w.cause, now());
      setMeta(this.sql, `name:${c.id}`, c.name);
      text = `${c.name} è morto: ${w.cause}.`;
    } else text = `${c.name}: ${w.note}.`;
    // A major wound asks a CON roll (rulebook p. 120; Riccardo, 20/12/2026: "questa cosa non è stata fatta").
    if (w.kind === "major") setWorld(this.sql, `prova_cos.${c.id}`, { chi: c.name }, turnId, "archivist");
    const msg = this.systemMessage(text, c.id);
    this.sql.exec("UPDATE messages SET turn_id = ? WHERE id = ?", turnId, msg.id);
  }

  /**
   * The planner said the scene is over (Riccardo, 20/12/2026): one more call rereads the scenario for the
   * next prepared scene and plans the passage. The party moves there (undone with the turn). With no
   * prepared scene left, a new session preparation is queued.
   */
  private async sceneChange(turnId: number, plan: TurnPlan, prompt: string): Promise<string> {
    const pn = this.prepNow();
    if (!pn) return "";
    const target = pn.prep.scene.find((x) => x.id === plan.cambio_scena.verso);
    if (!target || target.id === pn.scene.id) {
      if (plan.cambio_scena.verso === "capitolo_successivo" || plan.cambio_scena.verso === "fine" || !target) await this.queuePrep("scene_finite", true);
      return "";
    }
    this.sql.exec("UPDATE turns SET step = 'scene' WHERE id = ?", turnId);
    let lines: string[] = [];
    try {
      const raw = await this.llm("scene_change", `${MASTER_V4.version}+${SCENE_CHANGE_V1.version}`, MASTER_V4.text,
        `${prompt}\n\n${render([
          block("scena_successiva", renderPrepForTurn(pn.prep, target)),
          block("piano_turno", JSON.stringify({ intento: plan.intento_scena, battute: plan.battute.map((b) => b.testo), motivo_cambio: plan.cambio_scena.motivo })),
        ])}\n\n${SCENE_CHANGE_V1.text}`,
        { maxTokens: 900, temperature: 0.5, json: true, turnId, reasoning: "low" });
      const j = (extractJson(raw) ?? {}) as Record<string, unknown>;
      const arr = (k: string) => (Array.isArray(j[k]) ? (j[k] as unknown[]).map((x) => (typeof x === "string" ? x : Object.values(x as object).join(" "))).slice(0, 8) : []);
      lines = [
        `CAMBIO SCENA → ${target.titolo}. Transizione: ${typeof j.transizione === "string" ? j.transizione : target.cosa_succede}`,
        typeof j.luogo === "string" && j.luogo ? `Nuovo luogo: ${j.luogo}` : "",
        ...arr("battute").map((b) => `- ${b}`),
        arr("da_mostrare").length ? `Da mostrare subito: ${arr("da_mostrare").join("; ")}` : "",
        arr("presenti").length ? `Presenti nella nuova scena: ${arr("presenti").join("; ")}` : "",
        arr("non_rivelare").length ? `Non rivelare: ${arr("non_rivelare").join("; ")}` : "",
      ];
    } catch {
      lines = [`CAMBIO SCENA → ${target.titolo}: ${target.cosa_succede}`, target.cosa_mostrare.length ? `Da mostrare: ${target.cosa_mostrare.join("; ")}` : ""];
    }
    this.ctx.storage.transactionSync(() => {
      setWorld(this.sql, "scena.preparata", target.id, turnId, "archivist");
      setWorld(this.sql, "scena.fuori_piano", null, turnId, "archivist");
    });
    return lines.filter(Boolean).join("\n");
  }

  /** "Riprova" on a failed turn: the same message again, if it is still the last turn. */
  retryTurn(turnId: number, keyHash: string | null) {
    this.requirePlayable();
    const t = this.turnRow(turnId);
    if (!t) throw new Error("not_found: turno");
    this.checkTurnOwner(t, keyHash);
    const last = this.lastTurn();
    if (t.status !== "failed" || last?.id !== t.id) throw new Error("bad_request: si può riprovare solo l'ultimo turno fallito");
    if (this.runningTurn()) throw new Error("turn_in_progress: il Master sta già rispondendo");
    this.sql.exec("UPDATE turns SET status = 'running', step = 'queued', error = NULL, started_at = ?, finished_at = NULL WHERE id = ?", now(), t.id);
    void this.jobs.enqueue(t.mode === "god" ? "god_turn" : "run_turn", { turn_id: t.id, retry: now() });
    return { turn: this.turnStatus() };
  }

  private lastTurn(): TurnRow | undefined {
    return this.sql.exec<TurnRow>("SELECT * FROM turns WHERE status <> 'undone' ORDER BY id DESC LIMIT 1").toArray()[0];
  }

  private checkTurnOwner(t: TurnRow, keyHash: string | null) {
    if (keyHash === null) return; // admin
    const seat = this.seatOf(keyHash);
    if (!seat || seat.character_id !== t.actor_character_id) throw new Error("forbidden: solo chi ha giocato il turno o l'admin");
  }

  // ======================= context of a Master call (8.1, 7.4) =======================

  private recentLines(beforeOrAt: number | null, budget: number): string {
    const rows = this.sql
      .exec<MessageRow & { meta_json: string | null }>(
        `SELECT id, role, character_id, display_name, content, CASE WHEN role = 'master' THEN meta_json END AS meta_json FROM messages WHERE hidden = 0 AND role IN ('player','master','system')
           AND NOT (role = 'system' AND (coalesce(meta_json, '') LIKE '{"event":{"kind":"luck_%' OR coalesce(meta_json, '') LIKE '{"event":{"kind":"growth_%')) ${beforeOrAt ? "AND id <= ?" : ""} ORDER BY id DESC LIMIT ${Math.max(60, Math.ceil(budget / 40))}`,
        ...(beforeOrAt ? [beforeOrAt] : []),
      )
      .toArray();
    const waiting = new Set(
      this.sql.exec<{ message_id: number }>("SELECT message_id FROM rolls WHERE status IN ('pending','push_requested')").toArray().map((r) => r.message_id),
    );
    const lines: string[] = [];
    let used = 0;
    for (const m of rows) {
      const who = m.role === "master" ? "Master" : m.role === "system" ? "Sistema" : this.characterLabel(m);
      const at = m.meta_json ? (JSON.parse(m.meta_json) as { clock?: { iso?: string } }).clock?.iso : undefined;
      const line = `[${who}${at ? `, ${at.replace("T", " ")}` : ""}] ${m.content}${m.role === "system" ? this.luckOn(m.id) : ""}${waiting.has(m.id) ? " (tiro in attesa della scelta del giocatore: non ancora definitivo)" : ""}`;
      const t = estimateTokens(line) + 1;
      if (used + t > budget) break;
      used += t;
      lines.unshift(line);
    }
    return lines.join("\n");
  }

  /** What Luck has made of the roll in this message: its text was written before, and says it failed. */
  private luckOn(messageId: number): string {
    return this.sql.exec<{ t: string }>(`SELECT ${LUCKY} AS t FROM rolls r WHERE r.message_id = ? ORDER BY r.id DESC LIMIT 1`, messageId).toArray()[0]?.t ?? "";
  }

  private characterLabel(m: { character_id: string | null; display_name: string | null; content: string }): string {
    return m.display_name ?? "Giocatore";
  }

  /**
   * The prompt of a Master call (planner order of 8.1, stable prefix first): game context, Master plan,
   * active PC sheet and profile, other PCs, state, synopsis, memory, passages and rules, recent messages,
   * action. `meta` lists the blocks with their tokens and what was cut, for "Dietro le quinte".
   */
  private async masterContext(
    actor: PlayCharacter,
    action: string,
    triggerId: number | null,
    o: { purpose: "master" | "oog"; turnId: number | null; mode?: string; full?: string[] },
  ): Promise<{ prompt: string; meta: Record<string, unknown>; seated: { id: string; name: string }[]; npcs: { id: string; name: string }[]; blocks: Block[] }> {
    const scenarioId = getMeta(this.sql, "scenario_id");
    const world = loadWorld(this.sql);
    const present = Array.isArray(world["scena.presenti"]) ? (world["scena.presenti"] as string[]).map(String) : [];
    // Narration or combat (Riccardo, 20/12/2026): in combat the rules searched are the combat ones.
    const combat = world["scena.combattimento"] === true || !!world[COMBAT_KEY];
    const chase = !!world[CHASE_KEY];
    const query = [action, world["scena.luogo"], ...present].filter(Boolean).join(" ").slice(0, 1500);
    const rulesQuery = combat ? `${query} ${COMBAT_QUERY}` : chase ? `${query} ${CHASE_QUERY}` : query;
    // Each phase its own rules (Riccardo, 20/12/2026): the fight's when it is on or looks near, the chase's in a chase.
    const phase = this.plannerPhase(action, "");
    const rulesPhase = { combat: combat || phase.combat === "full", chase: chase || /\b(scapp|fugg|fuga|insegu|rincorr|corro via|seminar)/i.test(action) };
    // Narrative turns read wide, ~150k tokens; fights and chases stay at ~30k (Riccardo, 22/12/2026).
    const wide = o.purpose === "master" && !combat && !chase;
    const P = wide ? BUDGET_P4_WIDE : { ...BUDGET_P4, relations: 900, chapters: 0, prep: PREP_BUDGET.perTurn, fronts: 400, facts: 30 };
    // Session preparation: the current scene decides which chapter and which sections the Master rereads.
    const prepNow = this.prepNow();
    // The spells the party casts in this action: their rules by heading (spell test, 20/12/2026).
    const named: string[] = [];
    for (const id of [actor.id, ...this.activePcIds().filter((x) => x !== actor.id)]) {
      try {
        const c = id === actor.id ? actor : await this.playable(id);
        const n = castSpellNamed(action, renderSheet(c.template, c.data, this.loadState(c.id), { mode: "full", name: c.name, concept: c.concept, verified: c.verified }));
        if (n && !named.includes(n)) named.push(n);
      } catch {
        /* not playable */
      }
    }
    const game = (await this.campaign().gameContext(scenarioId, {
      purpose: o.purpose, query: rulesQuery, focus: action.slice(0, 1000), named: named.slice(0, 2), phase: rulesPhase, chapterOrd: this.currentChapterOrd(prepNow), focusSectionOrd: prepNow?.scene.sezioni[0], wide,
    })) as unknown as { stable: Block[]; variable: Block[]; warnings: string[] };
    const warnings = [...game.warnings];
    const truncated: string[] = [];

    // Characters: the active one in full, the others seated in short (7.4).
    this.ensureState(actor);
    const actorState = this.loadState(actor.id);
    const sheet = renderSheet(actor.template, actor.data, actorState, { mode: "full", name: actor.name, concept: actor.concept, verified: actor.verified });
    if (estimateTokens(sheet) > BUDGET_P4.sheet) warnings.push(`La scheda di ${actor.name} supera ${BUDGET_P4.sheet} token: sposta dei campi su «retrieval»`);
    const seated: { id: string; name: string }[] = [{ id: actor.id, name: actor.name }];
    const others: string[] = [];
    for (const s of this.pcIds().filter((x) => x !== actor.id).map((character_id) => ({ character_id }))) {
      if (this.fallenIds().includes(s.character_id)) continue;
      try {
        const c = await this.playable(s.character_id);
        this.ensureState(c);
        seated.push({ id: c.id, name: c.name });
        // In a round every PC who declared an action is in full, spells and magic points included
        // (spell test, 20/12/2026: Bruno spoke last, and Ada's spells were not in the prompt).
        // Narrative turns: every PC in full (the players come third, after scenario and memory).
        if (o.full?.includes(c.id) || wide) {
          const prof = wide ? this.latestProfile(c.id)?.text : undefined;
          others.push(`${renderSheet(c.template, c.data, this.loadState(c.id), { mode: "full", name: c.name, concept: c.concept, verified: c.verified })}${prof ? `\nProfilo: ${fitLines(prof.split("\n"), P.profile).text}` : ""}`);
          continue;
        }
        const short = renderSheet(c.template, c.data, this.loadState(c.id), { mode: "short", name: c.name, concept: c.concept, verified: c.verified });
        others.push(fitLines(short.split("\n"), P.otherPc).text);
      } catch {
        /* a character no longer playable is left out */
      }
    }
    // Party NPCs (played by the Master) and who is where (Riccardo, 20/12/2026).
    const npcs: { id: string; name: string }[] = [];
    const npcSheets: string[] = [];
    for (const c of await this.partyNpcs()) {
      if (c.id === actor.id) continue;
      this.ensureState(c);
      npcs.push({ id: c.id, name: c.name });
      // In the story their skills and character too: without them they were only a name and a job (23/12/2026).
      const short = `PNG del party, lo interpreti tu\n${renderSheet(c.template, c.data, this.loadState(c.id), { mode: wide ? "full" : "short", name: c.name, concept: c.concept, verified: c.verified })}`;
      npcSheets.push(fitLines(short.split("\n"), P.otherPc).text);
    }
    const presence = renderPresence(world, [...seated.map((x) => ({ name: x.name, npc: false })), ...npcs.map((x) => ({ name: x.name, npc: true }))], actor.name);
    const profile = this.latestProfile(actor.id)?.text ?? "";

    // Memory: entity cards first (named or present), then facts by score (8.4).
    const includeGm = o.purpose === "master";
    let queryVec: number[] | null = null;
    const embedder = embedderFor(this.env);
    if (embedder) {
      try {
        queryVec = (await embedder.embed([query]))[0] ?? null;
      } catch {
        warnings.push("Ricerca nella memoria solo per parole chiave: embedding non disponibile");
      }
    }
    const recent = this.recentLines(triggerId, P.recent);
    const currentTurn = this.sql.exec<{ n: number }>("SELECT coalesce(max(id), 0) AS n FROM turns").one().n;
    const ents = entitiesFor(this.sql, `${action}\n${recent}`, present, includeGm);
    const presentNames = [
      ...seated.map((x) => x.name), ...npcs.map((x) => x.name), ...present, ...ents.map((e) => e.name),
      ...this.aroundNames(world),
    ];
    const relations = fitLines(relationsAmong(this.sql, presentNames).map((r) => relationLine(r, o.purpose === "master" ? "full" : "short")), P.relations);
    if (relations.dropped) truncated.push(`relazioni: ${relations.dropped} escluse`);
    // Who they are, then what has happened: the cards leave the facts some room, the turning points have their own.
    const last = lastChapter(this.sql);
    const room = P.memory - (last ? Math.min(400, estimateTokens(last)) : 0);
    const memory = fitLines([
      ...ents.map((e) => `[${e.kind}] ${e.name}${JSON.parse(e.aliases_json).length ? ` (${(JSON.parse(e.aliases_json) as string[]).join(", ")})` : ""}: ${e.card}${e.visibility === "gm" ? " [segreto del Master]" : ""}`),
    ], room * 0.6);
    const past = recall(this.sql, {
      query, vec: queryVec, model: embedder?.model ?? null, turn: currentTurn,
      about: [...ents.map((e) => e.name), ...present, ...this.aroundNames(world), ...(typeof world["scena.luogo"] === "string" ? [world["scena.luogo"]] : [])], party: [...seated, ...npcs].map((x) => x.name), secrets: includeGm,
    }, { turning: P.turning, facts: room - estimateTokens(memory.text), most: P.facts });
    // Narrative turns: the summaries of the chapters already played, the newest first while they fit.
    const played = chapters(this.sql, P.chapters, { query, skipLast: true });
    if (memory.dropped + past.dropped) truncated.push(`memoria: ${memory.dropped} schede e ${past.dropped} fatti esclusi`);
    const story = synopsis(this.sql);

    // Long term → short term (Riccardo, 22/12/2026): its hints for now and the agendas of who is around, not the whole plan.
    const longPlan = o.purpose === "master" ? this.latestPlan() : undefined;
    const plan = longPlan
      ? fitLines(renderLongTermForTurn(JSON.parse(longPlan.plan_json) as Record<string, unknown>, presentNames, agendaMovers(world, { threads: [], w: {} }).map((m) => m.name)).split("\n"), P.masterPlan).text
      : "";
    const blocks: Block[] = [
      ...game.stable,
      block("lungo_termine", plan),
      block("fronti", o.purpose === "master" ? fitLines(renderFronts(world).split("\n"), P.fronts).text : ""),
      block("regia", o.purpose === "master" ? renderDirection(world) : ""),
      block("preparazione", o.purpose === "master" && prepNow ? fitLines(renderPrepForTurn(prepNow.prep, prepNow.scene, { wide, woven: (world[WOVEN_KEY] as Woven | undefined) ?? {} }).split("\n"), P.prep).text : ""),
      block("scheda_pg_attivo", sheet),
      block("profilo_pg_attivo", profile),
      block("altri_pg", others.join("\n\n")),
      block("png_party", npcSheets.join("\n\n")),
      block("caduti", this.sql.exec<{ character_id: string; cause: string }>("SELECT character_id, cause FROM fallen ORDER BY created_at").toArray()
        .map((f) => `${getMeta(this.sql, `name:${f.character_id}`) ?? f.character_id}: morto (${f.cause}). Non agisce più.`).join("\n")),
      block("ingressi", o.purpose === "master" ? this.entryLines(seated.map((x) => x.id)) : ""),
      block("fase", o.purpose === "master" ? this.combatPhase(world, actor.name, o.mode ?? "narrative") ?? this.chasePhase(world, actor.name, o.mode ?? "narrative") ?? phaseText(world) : ""),
      block("orologio", renderClock(readClock(world), [actor.name, ...this.groupOf(actor.id, world).map((id) => this.characterName(id) ?? "")])),
      block("presenze", presence.text),
      // What every character the Master plays is after, and is doing now: in every situation (Riccardo, 23/12/2026).
      block("piani_png", o.purpose === "master" ? fitLines(renderNpcPlans(world, npcs.map((x) => x.name), currentTurn, { short: combat || chase, present: [...present, ...this.aroundNames(world), ...((world[COMBAT_KEY] as CombatState | undefined)?.ordine ?? []).map((x) => x.nome)], named: presentNames, weave: this.weaveNow(world) }).split("\n"), combat || chase ? 1000 : 3500).text : ""),
      block("nemici", renderEnemies(world)),
      block("stato", fitLines(renderWorld(worldForModel(world, this.cast()), { skipPresence: true }).split("\n"), P.state).text),
      block("sinossi", fitLines(story.split("\n"), P.synopsis).text),
      block("svolte", past.turning),
      block("capitoli_giocati", played),
      block("relazioni", o.purpose === "master" ? relations.text : ""),
      block("memoria", [last ? `Ultimo capitolo: ${last}` : "", memory.text, past.facts].filter(Boolean).join("\n")),
      // 16.8: handouts the players already have, with their text: answers about them must match.
      block("materiale_mostrato", this.shownLines()),
      ...game.variable,
      block("recenti", recent),
      block(o.purpose === "oog" ? "domanda" : "azione", action),
    ];
    const prompt = render(blocks);
    return {
      prompt,
      seated,
      npcs,
      blocks,
      meta: {
        blocks: blocks.filter((b) => b.text.trim()).map((b) => ({ name: b.name, tokens: b.tokens })),
        tokens: blocks.reduce((n, b) => n + (b.text.trim() ? b.tokens : 0), 0),
        warnings,
        truncated,
        facts: past.used.slice(0, 40).map((f) => ({ id: f.id, score: f.score })),
        prompt,
      },
    };
  }

  // ======================= archivist (9.1, 11.4) =======================

  /** A magic point, Sanity or POW field of a PC who cast a spell in this turn or the one before. */
  private spellCost(c: PlayCharacter, field: string, turnId: number): boolean {
    const cast = this.sql.exec<{ n: number }>(
      "SELECT COUNT(*) AS n FROM messages WHERE turn_id BETWEEN ? AND ? AND role = 'system' AND character_id = ? AND meta_json LIKE '%\"kind\":\"spell\"%'",
      turnId - 1, turnId, c.id,
    ).one().n > 0;
    return cast && [mpField(c.template)?.path, sanField(c.template)?.path, this.powOf(c)?.ref.replace(/^@/, "")].includes(field);
  }

  private async archiveTurn(turnId: number): Promise<void> {
    const turn = this.turnRow(turnId);
    if (!turn || turn.status !== "done") return; // undone meanwhile: nothing to archive
    const master = this.sql.exec<MessageRow>("SELECT * FROM messages WHERE turn_id = ? AND role = 'master' ORDER BY id DESC LIMIT 1", turnId).toArray()[0];
    if (!master) return;
    const prevEnd = this.sql.exec<{ id: number | null }>(
      "SELECT max(m.id) AS id FROM messages m JOIN turns t ON t.id = m.turn_id WHERE t.status = 'done' AND t.id < ? AND m.role = 'master'", turnId,
    ).one().id ?? 0;
    const dice = this.sql
      .exec<{ content: string }>(
        "SELECT m.content || " + LUCKY + " AS content FROM rolls r JOIN messages m ON m.id = r.message_id WHERE r.status IN ('final','pushed') AND m.hidden = 0 AND r.message_id > ? AND r.message_id < ? ORDER BY r.id",
        prevEnd, master.id,
      )
      .toArray()
      .map((r) => `- ${r.content}`)
      .join("\n");
    const trigger = turn.trigger_message_id ? this.sql.exec<MessageRow>("SELECT * FROM messages WHERE id = ?", turn.trigger_message_id).toArray()[0] : undefined;

    // <pg_coinvolti>: the seated PCs with name and their dynamic values.
    const pcs: PlayCharacter[] = [];
    for (const s of this.pcIds().map((character_id) => ({ character_id }))) {
      try {
        pcs.push(await this.playable(s.character_id));
      } catch {
        /* skip */
      }
    }
    if (!pcs.some((p) => p.id === turn.actor_character_id)) {
      try {
        pcs.push(await this.playable(turn.actor_character_id));
      } catch {
        /* skip */
      }
    }
    const npcIds = new Set(this.partyNpcIds());
    for (const c of await this.partyNpcs()) if (!pcs.some((p) => p.id === c.id)) pcs.push(c);
    const appliedEffects = (() => {
      try {
        return ((JSON.parse(turn.plan_json ?? "{}") as { applied?: string[] }).applied ?? []).map((x) => `- ${x}`).join("\n");
      } catch {
        return "";
      }
    })();
    const pcLines = pcs.map((c) => {
      this.ensureState(c);
      const st = this.loadState(c.id);
      return `${c.name}${npcIds.has(c.id) ? " (PNG del party)" : ""}: ${Object.entries(st).map(([k, v]) => `${k} ${String(v)}`).join(", ")}`;
    });
    const world = loadWorld(this.sql);
    const known = this.sql.exec<{ id: string; name: string; aliases_json: string }>("SELECT id, name, aliases_json FROM entities ORDER BY name").toArray();
    const recentFacts = this.sql.exec<FactRow>("SELECT * FROM facts WHERE retracted = 0 AND NOT (importance = 5 AND closed_turn IS NULL) ORDER BY id DESC LIMIT 15").toArray().reverse();
    const user = render([
      block("orologio", readClock(world) ? sayTime(timeOf(readClock(world)!, pcs.map((c) => c.name))) : ""),
      block("stato", renderWorld(worldForModel(world, this.cast()))),
      block("entita_note", known.map((e) => `${e.id}: ${e.name}${JSON.parse(e.aliases_json).length ? ` (${(JSON.parse(e.aliases_json) as string[]).join(", ")})` : ""}`).join("\n")),
      block("svolte", turningPoints(this.sql).map((f) => factLine(f, true)).join("\n")),
      block("memoria", recentFacts.map((f) => factLine(f, true)).join("\n")),
      block("pg_coinvolti", pcLines.join("\n")),
      block("relazioni_note", relationsAmong(this.sql, [], { touching: [...pcs.map((c) => c.name), ...known.map((e) => e.name).filter((n) => `${master.content}\n${trigger?.content ?? ""}`.includes(n))] })
        .slice(0, 20).map((r) => relationLine(r, "full")).join("\n")),
      block("scene_preparate", (() => {
        const pn = this.prepNow();
        return pn ? renderScenesForArchivist(pn.prep, pn.scene) : "";
      })()),
      block("fronti", renderFronts(world)),
      block("dadi", dice),
      block("effetti_applicati", appliedEffects),
      // What each party member carries, right before the action (items test, 21/12/2026: a file given
      // back to the librarian stayed in Stanley's inventory while it sat only inside <stato>).
      block("oggetti_in_mano", pcs.map((c) => `${c.name}: ${renderInventory((world[inventoryKey(c.name)] as InventoryItem[] | undefined) ?? [])}`).join("\n")),
      // Every declaration of a round, not only the last (items test, 20/12/2026: Ada's lantern was lost).
      block("azione", (() => {
        const said = this.sql
          .exec<{ display_name: string | null; content: string }>("SELECT display_name, content FROM messages WHERE turn_id = ? AND role = 'player' AND hidden = 0 ORDER BY id", turn.id)
          .toArray();
        if (said.length > 1) return said.map((m) => `${m.display_name ?? ""}: ${m.content}`).join("\n");
        return trigger ? `${trigger.display_name ?? ""}: ${trigger.content}` : "";
      })()),
      block("narrazione", master.content),
    ]);

    let parsed: Archive | null = null;
    let error = "";
    let lastRaw: unknown = null;
    let lenientNote = "";
    for (let attempt = 0; attempt < 2 && !parsed; attempt++) {
      const text = await this.llm("archivist", ARCHIVIST_V2.version, ARCHIVIST_V2.text, attempt === 0 ? user : `${user}\n\n<errore>\nIl JSON precedente non era valido: ${error}. Correggilo.\n</errore>`, {
        // Not 500 (10.7): presences and an articulated relation (Riccardo, 20/12/2026) take 800-1000.
        maxTokens: 1_600, temperature: 0.2, json: true, turnId,
      });
      let raw: unknown;
      try {
        raw = extractJson(text);
      } catch {
        try {
          raw = repairTruncatedJson(text);
        } catch {
          error = "non è JSON";
          continue;
        }
      }
      lastRaw = raw;
      const r = parseArchive(raw);
      if (r.ok) parsed = r.value;
      else error = r.error;
    }
    if (!parsed && lastRaw) {
      const r = parseArchiveLenient(lastRaw);
      const kept = r.ok ? r.value.fatti.length + r.value.operazioni_stato.length + r.value.schede_entita.length + r.value.operazioni_personaggio.length : 0;
      if (r.ok && kept > 0) {
        parsed = r.value;
        lenientNote = `scartati: ${r.dropped.join(", ")}`;
      }
    }
    if (!parsed) {
      this.sql.exec("UPDATE turns SET archive_status = 'failed', archive_error = ? WHERE id = ?", error.slice(0, 500), turnId);
      return;
    }
    const applied = await this.applyArchive(turnId, parsed, pcs);
    const notes = [lenientNote, ...applied.skipped].filter(Boolean);
    this.sql.exec("UPDATE turns SET archive_status = 'done', archive_error = ? WHERE id = ?", notes.length ? notes.join("; ").slice(0, 500) : null, turnId);
    await this.embedFacts();
    await this.afterArchive(turnId, parsed);
  }

  /** Validated output applied in one transaction, every change with its history row (9.1 point 3). */
  private async applyArchive(turnId: number, a: Archive, pcs: PlayCharacter[]): Promise<{ skipped: string[] }> {
    const skipped: string[] = [];
    // By name; an id is taken too (an answer to a prompt of before). Between two, nobody is chosen.
    const byRef = (ref: string) => {
      const m = whoIs(asPeople(pcs), ref);
      if (m.is === "ambiguous") skipped.push(`«${ref}» può essere ${m.ids.map((id) => pcs.find((p) => p.id === id)!.name).join(" o ")}`);
      return m.is === "known" ? pcs.find((p) => p.id === m.id) : undefined;
    };
    // In a fight the server rolls every wound: the archivist reads the narration of those same blows, and
    // took them off a second time (live test 14: Jacob 7 → 1 after Silas's 6, already applied).
    const fightTurn = !!loadWorld(this.sql)[COMBAT_KEY] || this.sql
      .exec<{ n: number }>("SELECT COUNT(*) AS n FROM messages WHERE turn_id = ? AND meta_json LIKE '%\"combat\"%'", turnId).one().n > 0;
    this.ctx.storage.transactionSync(() => {
      for (const f of a.fatti) {
        remember(this.sql, { text: f.testo, about: f.entita, keywords: f.parole_chiave, weight: f.importanza, secret: f.visibilita === "gm" }, turnId);
      }
      // What the Master has made a character remember did not happen in the scene: the archivist leaves it out.
      rememberInner(this.sql, (JSON.parse(this.sql.exec<{ p: string | null }>("SELECT plan_json AS p FROM turns WHERE id = ?", turnId).one().p ?? "{}") as { plan?: { sentire?: Inner[] } | null }).plan?.sentire, turnId);
      conclude(this.sql, a.conclusi, turnId);
      beatsToFacts(this.sql, this.weaveNow(), turnId, [...pcs.map((c) => c.name), ...Object.values(loadWorld(this.sql)).flatMap((v) => (v as { agenda?: unknown; nome?: string } | null)?.agenda ? [(v as { nome: string }).nome] : [])]);
      // Combat and enemies belong to the server (combat.ts, wounds.ts): the archivist does not write them.
      for (const op of a.operazioni_stato) {
        if (/^(combattimento\.|nemici\.|attacchi\.|colpi_subiti\.|contrattacco\.|prova_cos\.|condizioni\.|rinuncia_attacco\.|munizioni\.|in_fiamme\.|cura\.|incantesimo\.|incantesimi_noti\.|orologio|(scopi|usciti_di_scena|atteggiamenti|impegni|attivita_in_sospeso|agganci)$|piani_png\.|ferita_grave\.|punti_magia\.|scena\.(combattimento|ordine_iniziativa|round)$)/.test(op.chiave)) continue;
        this.setPlaced(op.chiave, op.op === "unset" ? null : op.valore ?? null, turnId, "archivist");
      }
      // Where the party is among the prepared scenes; "fuori" counts the turns off the plan (undone with the turn).
      const pn = this.prepNow();
      if (pn && a.scena_preparata) {
        if (a.scena_preparata === "fuori") setWorld(this.sql, "scena.fuori_piano", Number(loadWorld(this.sql)["scena.fuori_piano"] ?? 0) + 1, turnId, "archivist");
        else if (pn.prep.scene.some((x) => x.id === a.scena_preparata)) {
          setWorld(this.sql, "scena.preparata", a.scena_preparata, turnId, "archivist");
          setWorld(this.sql, "scena.fuori_piano", null, turnId, "archivist");
        } else skipped.push(`scena preparata sconosciuta: ${a.scena_preparata}`);
      }
      // Fronts (long term): the archivist moves them on; the steps are undone with the turn.
      const moved = this.clocksOf(turnId);
      for (const f of a.fronti) {
        const key = f.id.startsWith(FRONT_PREFIX) ? f.id : FRONT_PREFIX + f.id;
        // Already moved by the beat of this turn (threads.ts).
        if (moved.includes(key)) continue;
        const old = loadWorld(this.sql)[key] as Front | undefined;
        if (!old) {
          skipped.push(`fronte sconosciuto: ${f.id}`);
          continue;
        }
        const next = Math.max(0, Math.min(Math.max(old.passi_fatti, clockMost(this.threads(), (loadWorld(this.sql)[WOVEN_KEY] as Woven | undefined) ?? {}, { id: key.slice(FRONT_PREFIX.length), ...old })), old.passi_fatti + f.passi));
        if (next !== old.passi_fatti) setWorld(this.sql, key, { ...old, passi_fatti: next }, turnId, "archivist");
      }
      for (const e of a.schede_entita) upsertEntity(this.sql, e, turnId, "archivist");
      for (const op of a.operazioni_personaggio) {
        const c = byRef(op.chi);
        if (!c) {
          skipped.push(`personaggio sconosciuto: ${op.chi}`);
          continue;
        }
        // A field the server already changed in this turn (a spell's Sanity, a cure's HP): the archivist
        // would read the same change in the narration and apply it twice.
        if (this.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM character_state_history WHERE turn_id = ? AND character_id = ? AND key = ? AND source != 'archivist'", turnId, c.id, op.campo).one().n > 0) {
          skipped.push(`${c.name} ${op.campo}: già cambiato dal sistema in questo turno`);
          continue;
        }
        // A spell's costs are paid by the system (payMagic): the archivist read "Ada paga 5 POT" in the
        // narration and took 5 magic points (spell test, 20/12/2026).
        if (this.spellCost(c, op.campo, turnId)) {
          skipped.push(`${c.name} ${op.campo}: i costi degli incantesimi li paga il sistema`);
          continue;
        }
        if (fightTurn && /(^|\.)(hp|pf|punti_ferita|hit_points)$/i.test(op.campo)) {
          skipped.push(`${c.name} ${op.campo}: in combattimento i PF li tiene il sistema`);
          continue;
        }
        const state = this.loadState(c.id);
        const prev = state[op.campo];
        let value: unknown = op.valore;
        if (op.op === "delta") {
          const d = Number(op.valore);
          if (!Number.isFinite(d) || typeof prev !== "number") {
            skipped.push(`${c.name} ${op.campo}: delta non numerico`);
            continue;
          }
          value = prev + d;
        }
        try {
          const next = validateStateValue(c.template, c.data, state, op.campo, value);
          if (JSON.stringify(next) === JSON.stringify(prev ?? null)) continue;
          this.sql.exec(
            "INSERT INTO character_state (character_id, key, value_json, updated_turn_id) VALUES (?, ?, ?, ?) ON CONFLICT(character_id, key) DO UPDATE SET value_json = excluded.value_json, updated_turn_id = excluded.updated_turn_id",
            c.id, op.campo, JSON.stringify(next), turnId,
          );
          this.sql.exec(
            "INSERT INTO character_state_history (turn_id, character_id, key, old_json, new_json, source, reason, created_at) VALUES (?, ?, ?, ?, ?, 'archivist', ?, ?)",
            turnId, c.id, op.campo, JSON.stringify(prev ?? null), JSON.stringify(next), op.motivo, now(),
          );
          const label = fieldByPath(c.template, op.campo)?.label ?? op.campo;
          const hpf = hpField(c.template);
          if (hpf?.path === op.campo && typeof prev === "number" && typeof next === "number") {
            this.systemEvent(`${c.name}: ${label} ${String(prev)} → ${String(next)} (${op.motivo})`, c.id, { kind: "hp", who: c.name, from: prev, to: next, max: hpMax(c.template, c.data, this.loadState(c.id), hpf.path, hpf.max), why: op.motivo, down: next <= 0 }, turnId);
          } else this.statEvent(c, op.campo, prev, next, op.motivo, `${c.name}: ${label} ${String(prev)} → ${String(next)} (${op.motivo})`, turnId);
          this.afterHp(c, op.campo, prev, next, turnId, op.op === "delta" ? Number(op.valore) : undefined);
        } catch (err) {
          skipped.push(`${c.name} ${op.campo}: ${String(err instanceof Error ? err.message : err).replace(/^\w+: /, "")}`);
        }
      }
      // Items (Riccardo, 20/12/2026): the match's inventory of a party member, undone with the turn.
      for (const it of a.oggetti) {
        const c = byRef(it.chi);
        if (!c) {
          skipped.push(`oggetto per un personaggio sconosciuto: ${it.chi}`);
          continue;
        }
        const key = inventoryKey(c.name);
        const list = (loadWorld(this.sql)[key] as InventoryItem[] | undefined) ?? [];
        setWorld(this.sql, key, applyItem(list, it), turnId, "archivist");
        const qty = it.quantita > 1 ? `${it.quantita} × ` : "";
        this.systemEvent(
          `${c.name} ${it.azione === "prende" ? "prende" : "non ha più"}: ${qty}${it.oggetto}${it.note ? ` (${it.note})` : ""}.`,
          c.id, { kind: "item", who: c.name, action: it.azione, item: it.oggetto, qty: it.quantita, note: it.note }, turnId,
        );
      }
      // Deaths (Riccardo, 20/12/2026): the player then chooses how to go on.
      for (const d of a.morti) {
        const c = byRef(d.chi);
        if (!c) {
          skipped.push(`morte di un personaggio sconosciuto: ${d.chi}`);
          continue;
        }
        if (this.fallenIds().includes(c.id)) continue;
        this.sql.exec("INSERT INTO fallen (character_id, turn_id, cause, created_at) VALUES (?, ?, ?, ?)", c.id, turnId, d.causa, now());
        setMeta(this.sql, `name:${c.id}`, c.name);
        const msg = this.systemMessage(`${c.name} è morto: ${d.causa}.`, c.id);
        this.sql.exec("UPDATE messages SET turn_id = ? WHERE id = ?", turnId, msg.id);
      }
      // Relations: the server holds back improvements that come too fast (relations.ts).
      for (const raw of a.relazioni) {
        const r = RelationOpSchema.safeParse(raw);
        if (!r.success) {
          skipped.push(`relazione scartata: ${r.error.issues.slice(0, 2).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
          continue;
        }
        const nobody = [r.data.da, r.data.verso].find((ref) => !findEntity(this.sql, ref) && ["bad_id", "ambiguous"].includes(whoIs(asPeople(pcs), ref).is));
        if (nobody) {
          skipped.push(`relazione scartata: non è chiaro chi sia «${nobody}»`);
          continue;
        }
        // Names, not ids (the bench saved "jessica_brooks"): a PC or entity id becomes its name.
        const nameOf = (ref: string) => byRef(ref)?.name ?? findEntity(this.sql, ref)?.name ?? ref;
        const { note } = applyRelation(this.sql, { ...r.data, da: nameOf(r.data.da), verso: nameOf(r.data.verso) }, turnId, "archivist");
        if (note) skipped.push(note);
      }
      for (const p of a.proposte_scheda) {
        const c = byRef(p.chi);
        if (!c) {
          skipped.push(`proposta per un personaggio sconosciuto: ${p.chi}`);
          continue;
        }
        if (this.spellCost(c, p.campo, turnId)) {
          skipped.push(`${c.name} ${p.campo}: i costi degli incantesimi li paga il sistema`);
          continue;
        }
        const [gk, fk] = p.campo.split(".");
        const old = (c.data[gk!] as Record<string, unknown> | undefined)?.[fk!];
        this.sql.exec(
          "INSERT INTO sheet_proposals (turn_id, character_id, field_key, old_json, new_json, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
          turnId, c.id, p.campo, JSON.stringify(old ?? null), JSON.stringify(p.valore), p.motivo, now(),
        );
      }
    });
    return { skipped };
  }

  /** Facts without a vector get one; on failure the job retries later, keywords still find them (9.1 point 4). */
  private async embedFacts(): Promise<void> {
    const embedder = embedderFor(this.env);
    if (!embedder) return;
    const rows = this.sql.exec<{ id: number; text: string }>("SELECT id, text FROM facts WHERE emb IS NULL AND retracted = 0 ORDER BY id LIMIT 50").toArray();
    if (!rows.length) return;
    try {
      const vecs = await embedder.embed(rows.map((r) => r.text));
      rows.forEach((r, i) => vecs[i] && setFactEmbedding(this.sql, r.id, vecs[i]!, embedder.model));
    } catch {
      await this.jobs.enqueue("embed_facts", {}, 60_000);
    }
  }

  /**
   * Chapter every 15 narrative turns (9.2); the Master plan on an importance-5 fact (16.6) and every 15
   * turns of story (Riccardo, 20/12/2026: "il piano nascosto potrebbe aggiornarsi molto più lentamente,
   * specialmente non durante i combattimenti o gli inseguimenti"): fight and chase rounds do not count.
   */
  private async afterArchive(turnId: number, a: Archive) {
    // The players are losing the thread: the next scenes are thought again now (hooks.ts).
    const lost = loadWorld(this.sql);
    if (!lost[COMBAT_KEY] && !lost[CHASE_KEY] && lost[DRIFT_KEY] && adrift(lost[DRIFT_KEY] as Drift)) await this.queuePrep("aggancio");
    if (!lost[COMBAT_KEY] && !lost[CHASE_KEY]) await this.checkThreads();
    await this.checkPrepExhausted();
    // A front moved on: the medium term turns it into scenes; a front at its end: the long term rethinks.
    const own = this.clocksOf(turnId);
    if (a.fronti.length || own.length) {
      const w = loadWorld(this.sql);
      const fronts = [...own, ...a.fronti.map((f) => f.id)].map((id) => w[id.startsWith(FRONT_PREFIX) ? id : FRONT_PREFIX + id] as Front | undefined).filter((f): f is Front => !!f);
      if (fronts.some((f) => f.passi_fatti >= f.passi_totali)) await this.queuePlan("front");
      else if (fronts.length > own.length) await this.queuePrep("fronte");
    }
    const lastChapterEnd = this.sql.exec<{ n: number }>("SELECT coalesce(max(to_turn), 0) AS n FROM summaries WHERE kind = 'chapter'").one().n;
    const since = this.sql.exec<{ n: number }>("SELECT count(*) AS n FROM turns WHERE status = 'done' AND id > ?", lastChapterEnd).one().n;
    if (since >= this.setting("chapter_every_turns", 15)) await this.jobs.enqueue("summarize_chapter", {});
    const weave = this.weaveNow();
    if (forTheLongTerm((weave.w.steps ?? []).filter((s) => s.turn === turnId), weave.threads, a.fatti.some((f) => f.importanza === 5))) await this.queuePlan("twist");
    else {
      const w = loadWorld(this.sql);
      const t = this.turnRow(turnId);
      const calm = JSON.parse(getMeta(this.sql, "plan_calm_turns") ?? "[]") as number[];
      if (t && (t.mode === "narrative" || t.mode === "roll") && !w[COMBAT_KEY] && !w[CHASE_KEY] && !calm.includes(turnId)) {
        calm.push(turnId);
        setMeta(this.sql, "plan_calm_turns", JSON.stringify(calm.slice(-200)));
      }
      const lastPlan = this.sql.exec<{ n: number }>("SELECT coalesce(max(based_on_turn), 0) AS n FROM master_plans").one().n;
      const ids = calm.filter((id) => id > lastPlan);
      const after = ids.length
        ? this.sql.exec<{ n: number }>("SELECT count(*) AS n FROM turns WHERE status = 'done' AND id IN (SELECT value FROM json_each(?))", JSON.stringify(ids)).one().n
        : 0;
      if (after >= this.setting("master_plan_every_turns", PLAN_EVERY_TURNS)) await this.queuePlan("periodic");
      // Medium term: every PREP_EVERY_TURNS turns of story since the last preparation (fights and chases do not count).
      const lastPrep = this.latestPrep()?.based_on_turn;
      if (lastPrep !== undefined) {
        const story = calm.filter((id) => id > lastPrep);
        const n = story.length
          ? this.sql.exec<{ n: number }>("SELECT count(*) AS n FROM turns WHERE status = 'done' AND id IN (SELECT value FROM json_each(?))", JSON.stringify(story)).one().n
          : 0;
        if (n >= PREP_EVERY_TURNS) await this.queuePrep("periodico");
      }
    }
    await this.queueAgendas(turnId);
  }

  // ======================= the NPCs' agendas (npcs.ts; Riccardo, 23/12/2026) =======================

  private lastDoneTurn(): number {
    return this.sql.exec<{ n: number }>("SELECT coalesce(max(id), 0) AS n FROM turns WHERE status = 'done'").one().n;
  }

  /** The people around the PCs, from the archivist's "intorno.*". */
  private aroundNames(world: Record<string, unknown>): string[] {
    return Object.entries(world).filter(([k]) => k.startsWith("intorno.")).flatMap(([, v]) => (Array.isArray(v) ? v.map((x) => (x as { nome?: string }).nome).filter((n): n is string => !!n) : []));
  }

  private agendasNow(turn: number): AgendaKind[] {
    const w = loadWorld(this.sql);
    if (w[COMBAT_KEY] || w[CHASE_KEY]) return [];
    const party = this.partyNpcIds().filter((id) => !this.fallenIds().includes(id)).map((id) => getMeta(this.sql, `name:${id}`)).filter((n): n is string => !!n);
    // The plot's people wait for the threads they are to serve, and are thought again when those have new beats.
    const plot = !!getMeta(this.sql, "scenario_id") && !!readClock(w) && !getMeta(this.sql, "prep_pending");
    const seen = new Set(JSON.parse(getMeta(this.sql, "agendas_beats") ?? "[]") as string[]);
    return agendasDue(w, party, turn, plot, JSON.parse(getMeta(this.sql, "agendas_tried") ?? "{}") as Partial<Record<AgendaKind, number>>, this.beatNames().some((b) => !seen.has(b)));
  }

  /** The beats of the preparation, for the agendas to know if they were written with these. */
  private beatNames = () => (this.prepNow()?.prep.filoni ?? []).flatMap((t) => t.tappe.map((b) => `${t.id}${b.id} ${b.cosa.slice(0, 50)}`));

  private async queueAgendas(turnId: number) {
    if (this.agendasNow(turnId).length) await this.jobs.enqueue("npc_agendas", {});
  }

  /**
   * Two calls at most, together: the companions' agendas without any secret, the plot characters' with the scenario.
   * Never throws: the old agendas stay, and the next try is some turns later.
   */
  private async updateAgendas(): Promise<void> {
    const turn = this.lastDoneTurn();
    const due = this.agendasNow(turn);
    if (!due.length) return;
    setMeta(this.sql, "agendas_tried", JSON.stringify({ ...(JSON.parse(getMeta(this.sql, "agendas_tried") ?? "{}") as object), ...Object.fromEntries(due.map((k) => [k, turn])) }));
    const party: string[] = [];
    const sheets: string[] = [];
    for (const id of this.partyNpcIds()) {
      if (this.fallenIds().includes(id)) continue;
      const c = await this.playable(id);
      this.ensureState(c);
      party.push(c.name);
      const profile = this.latestProfile(c.id)?.text;
      sheets.push(`${renderSheet(c.template, c.data, this.loadState(c.id), { mode: "full", name: c.name, concept: c.concept, verified: c.verified })}${profile ? `\nProfilo: ${profile}` : ""}`);
    }
    const world = loadWorld(this.sql);
    const pcs = this.pcIds().map((id) => this.characterName(id)).filter((n): n is string => !!n).join(", ");
    const facts = (gm: boolean) => fitLines(this.sql.exec<FactRow>(`SELECT * FROM facts WHERE retracted = 0 ${gm ? "" : "AND visibility = 'party'"} ORDER BY importance DESC, id DESC LIMIT 80`).toArray().map((f) => factLine(f)), 4000).text;
    const synopsis = this.sql.exec<{ text: string }>("SELECT text FROM summaries WHERE kind = 'synopsis' ORDER BY to_turn DESC LIMIT 1").toArray()[0]?.text ?? "";
    const weave = this.weaveNow(world), beats = this.beatNames();
    const known = (mine: boolean) => Object.fromEntries(Object.entries(world).filter(([k, v]) => k.startsWith(NPC_PLAN_PREFIX) && ((v as NpcPlan | null)?.tipo === "party" || party.includes((v as NpcPlan | null)?.nome ?? "")) === mine));
    const clock = readClock(world);
    const played = [block("sinossi", synopsis), block("orologio", clock ? `Adesso: ${sayTime(clock.ora)} (${clock.ora}).` : ""), block("presenze", renderPresence(world, [...this.pcIds().map((id) => ({ name: this.characterName(id) ?? "", npc: false })).filter((x) => x.name), ...party.map((name) => ({ name, npc: true }))], null).text), block("atteggiamenti", this.stanceLinesForPrep(world)), block("recenti", this.recentLines(null, 6000))];
    const ask = async (kind: AgendaKind): Promise<Record<string, NpcPlan | null>> => {
      const p = kind === "party" ? NPC_PARTY_V1 : NPC_PLOT_V1;
      let blocks: Block[];
      if (kind === "party") {
        const relations = loadRelations(this.sql, "recent").map((r) => relationLine(r, "full")).filter((l) => party.some((n) => l.startsWith(n)));
        blocks = [block("compagni", sheets.join("\n\n")), block("relazioni", fitLines(relations, 2000).text), block("fatti", facts(false)), block("agende_precedenti", renderNpcPlans(known(true), party, turn))];
      } else {
        const pn = this.prepNow();
        const sc = (await this.campaign().prepScenario(getMeta(this.sql, "scenario_id")!, { chapterOrd: this.currentChapterOrd(pn), budget: AGENDA.scenario })) as unknown as { blocks: Block[] };
        const long = this.latestPlan();
        blocks = [
          ...sc.blocks, block("compagni", party.join(", ")), block("fatti", facts(true)), block("fronti", renderFronts(world)),
          // How they see the players is why they move for or against them.
          block("relazioni", fitLines(loadRelations(this.sql, "recent").map((r) => relationLine(r, "full")).filter((l) => !party.some((n) => l.startsWith(n))), 1500).text),
          block("lungo_termine", long ? fitLines(planMarkdown(JSON.parse(long.plan_json) as Record<string, unknown>, null, long).split("\n"), 3000).text : ""),
          block("filoni", threadsForPrep(weave.threads, weave.w, (world[PURPOSES_KEY] as Purpose[] | undefined) ?? []).join("\n")),
          block("agende_precedenti", renderNpcPlans(known(false), [], turn, { weave })),
        ];
      }
      const text = await this.llm(kind === "party" ? "npc_party" : "npc_plot", p.version, p.text, render([...blocks, block("pg_dei_giocatori", pcs), ...played]),
        { maxTokens: AGENDA.maxTokens, temperature: AGENDA.temperature, json: true });
      let raw: unknown;
      try {
        raw = extractJson(text);
      } catch {
        raw = repairTruncatedJson(text);
      }
      // The world as it is now: a turn may have gone on meanwhile.
      const next = agendasToWorld(raw, kind, loadWorld(this.sql), party, turn, readClock(loadWorld(this.sql))?.ora, calledNow(this.sql), this.weaveNow());
      if (kind === "trama" && Object.keys(next).length) setMeta(this.sql, "agendas_beats", JSON.stringify(beats));
      return next;
    };
    const answers = await Promise.allSettled(due.map(ask));
    // Undone meanwhile: agendas based on what no longer happened are dropped.
    if (this.turnRow(turn)?.status !== "done") return;
    this.ctx.storage.transactionSync(() => {
      for (const a of answers) {
        if (a.status === "fulfilled") for (const [k, v] of Object.entries(a.value)) setWorld(this.sql, k, v, turn, "plan");
        else console.warn("npc_agendas", a.reason instanceof Error ? a.reason.message : String(a.reason));
      }
    });
  }

  // ======================= chapters, synopsis, profiles (9.2, 7.5) =======================

  /** "Chiudi capitolo" (admin) or every 15 turns: summary from the facts, then synopsis and profiles. */
  async closeChapter() {
    await this.playableGame();
    await this.jobs.enqueue("summarize_chapter", {});
    return { queued: true };
  }

  private async summarizeChapter(): Promise<void> {
    const from = this.sql.exec<{ n: number }>("SELECT coalesce(max(to_turn), 0) AS n FROM summaries WHERE kind = 'chapter'").one().n + 1;
    const to = this.sql.exec<{ n: number }>("SELECT coalesce(max(id), 0) AS n FROM turns WHERE status = 'done'").one().n;
    if (to < from) return;
    if (!this.sql.exec("SELECT 1 FROM facts WHERE retracted = 0 AND turn_id BETWEEN ? AND ? LIMIT 1", from, to).toArray().length) return;
    const facts = toTidy(this.sql, from, 6_000);
    const v = await askJson((role, version, system, user, o) => this.llm(role, version, system, user, o), null, "summary", CHAPTER_V2, render([
      block("turni", `${from}-${to}`), block("sinossi_precedente", synopsis(this.sql)), block("fatti", facts.text),
    ]), ChapterSchema, { maxTokens: 1_800, temperature: 0.2 });
    // The turns may have been undone while the call ran.
    if (this.lastDoneTurn() < to) return;
    this.ctx.storage.transactionSync(() => {
      addSummary(this.sql, "chapter", v.capitolo, from, to);
      addSummary(this.sql, "synopsis", v.sinossi || v.capitolo, 1, to);
      tidy(this.sql, v.fatti, facts.ids, to);
    });
    const pcs = this.sql.exec<{ character_id: string }>("SELECT DISTINCT actor_character_id AS character_id FROM turns WHERE status = 'done' AND id BETWEEN ? AND ?", from, to).toArray();
    if (pcs.length) await this.jobs.enqueue("update_profiles", { character_ids: pcs.map((p) => p.character_id) });
    await this.queuePlan("chapter");
  }

  private latestProfile(characterId: string) {
    return this.sql.exec<{ id: number; text: string; based_on_turn: number; source: string; created_at: string }>(
      "SELECT id, text, based_on_turn, source, created_at FROM character_profiles WHERE character_id = ? ORDER BY id DESC LIMIT 1", characterId,
    ).toArray()[0];
  }

  private async updateProfiles(ids: string[]): Promise<void> {
    const turn = this.sql.exec<{ n: number }>("SELECT coalesce(max(id), 0) AS n FROM turns WHERE status = 'done'").one().n;
    for (const id of ids) {
      let c: PlayCharacter;
      try {
        c = await this.playable(id);
      } catch {
        continue;
      }
      // Background: the long texts of the sheet (story, traits, people); no numbers (11.8).
      const background = c.template.groups
        .filter((g) => g.type !== "list")
        .flatMap((g) => g.fields!.filter((f) => f.type === "longtext").map((f) => [f.label, (c.data[g.key] as Record<string, unknown> | undefined)?.[f.key]] as const))
        .filter(([, v]) => typeof v === "string" && v.trim())
        .map(([l, v]) => `${l}: ${String(v)}`)
        .join("\n");
      const n = normName(c.name);
      const first = n.split(" ")[0]!;
      const facts = this.sql
        .exec<FactRow>("SELECT * FROM facts WHERE retracted = 0 AND visibility = 'party' ORDER BY id")
        .toArray()
        .filter((f) => normName(`${f.text} ${f.entities_json}`).includes(first))
        .slice(-60);
      const text = (await this.llm("profile", PROFILE_V1.version, PROFILE_V1.text,
        render([block("pg", c.name), block("background", background), block("fatti", facts.map((f) => factLine(f)).join("\n"))]), { maxTokens: 800, temperature: 0.2 })).trim();
      if (!text) continue;
      this.sql.exec(
        "INSERT INTO character_profiles (character_id, based_on_turn, text, tokens, source, created_at) VALUES (?, ?, ?, ?, 'llm', ?)",
        c.id, turn, text, estimateTokens(text), now(),
      );
    }
  }

  // ======================= Master plan (16.6) =======================

  /** Two updates never run in parallel: one queued job absorbs later triggers (kept: the first). */
  private async queuePlan(trigger: PlanTrigger) {
    if (!getMeta(this.sql, "plan_trigger")) setMeta(this.sql, "plan_trigger", trigger);
    await this.jobs.enqueue("update_master_plan", {});
  }

  async requestPlanUpdate() {
    if (this.game() === "pokerole3") {
      await this.pkSettings();
      this.story.director.requestPlan();
      return { queued: true };
    }
    await this.playableGame();
    await this.queuePlan("admin");
    return { queued: true };
  }

  private latestPlan(): PlanRow | undefined {
    return this.sql.exec<PlanRow>("SELECT * FROM master_plans ORDER BY version DESC LIMIT 1").toArray()[0];
  }

  private renderPlanForPrompt(budget: number = BUDGET_P4.masterPlan): string {
    const p = this.latestPlan();
    if (!p) return "";
    const plan = JSON.parse(p.plan_json) as Record<string, unknown>;
    const text = JSON.stringify(plan);
    return estimateTokens(text) > budget ? text.slice(0, budget * 3) : text;
  }

  /**
   * The long term (Riccardo, 22/12/2026: "un pianificatore a medio termine ed uno a lungo termine"): the whole
   * scenario and the whole story, ~500k tokens, reasoning on. Its clocks become the world's fronts, which the
   * archivist moves on; the medium term (session preparation) and the turn planner get what it decides.
   */
  private async updateMasterPlan(): Promise<void> {
    const trigger = (getMeta(this.sql, "plan_trigger") as PlanTrigger | null) ?? "periodic";
    const prev = this.latestPlan();
    const basedOn = this.sql.exec<{ n: number }>("SELECT coalesce(max(id), 0) AS n FROM turns WHERE status = 'done'").one().n;
    const scenarioId = getMeta(this.sql, "scenario_id");
    const pn = this.prepNow();
    const chapterOrd = this.currentChapterOrd(pn);
    const loadScenario = async (budget: number): Promise<{ blocks: Block[]; tokens: number }> => {
      if (!scenarioId) return { blocks: [], tokens: 0 };
      try {
        return (await this.campaign().prepScenario(scenarioId, { chapterOrd, budget })) as unknown as { blocks: Block[]; tokens: number };
      } catch {
        // A scenario not loaded in full: what the turn planner sees.
        const game = (await this.campaign().gameContext(scenarioId, { purpose: "plan", query: "", chapterOrd })) as unknown as { stable: Block[] };
        return { blocks: game.stable, tokens: game.stable.reduce((n, b) => n + b.tokens, 0) };
      }
    };
    let sc = await loadScenario(LONG_BUDGET.scenario);
    const story = await this.storyBlocks(LONG_BUDGET);
    const locked = prev?.locked_json ? (JSON.parse(prev.locked_json) as LockedPlan) : { fields: [], items: [] };
    const directives = this.longTermDirections();
    const why = trigger === "deviation" ? `Il medio termine dice che la storia ha lasciato il piano: ${getMeta(this.sql, "plan_deviation") ?? ""}`
      : trigger === "front" ? "Un fronte è arrivato alla fine: fai succedere ciò che prevedeva e ripensa il piano."
      : trigger === "start" ? "La partita è appena cominciata: prepara il piano di tutta la campagna."
      : `Motivo dell'aggiornamento: ${trigger}.`;
    const build = () => render([
      ...sc.blocks,
      ...story,
      block("capitoli", this.spine().join("\n")),
      block("filoni", ((x) => threadsForPrep(x.threads, x.w).join("\n"))(this.weaveNow())),
      block("preparazione_attuale", pn ? fitLines(prepMarkdown(pn.prep, pn.row).split("\n"), LONG_BUDGET.prep).text : ""),
      block("master_plan_precedente", prev ? fitLines(prev.plan_json.split("\n"), LONG_BUDGET.previous).text : ""),
      block("bloccate", locked.fields.length || locked.items.length ? JSON.stringify(locked) : ""),
      block("indicazioni_admin", directives.map((d) => `- [${d.id}] ${d.testo}`).join("\n")),
      block("punti_di_partenza", this.startsText(true)),
      block("compito", why),
    ]);
    let user = build();
    let plan: MasterPlan | null = null;
    let error = "";
    for (let attempt = 0; attempt < 2 && !plan; attempt++) {
      let text: string;
      try {
        text = await this.llm("master_plan", MASTER_PLAN_V2.version, MASTER_PLAN_V2.text, attempt ? `${user}\n\n<errore>\n${error}\n</errore>` : user, {
          maxTokens: 24_000, temperature: 0.5, json: true, reasoning: THINK.wide,
        });
      } catch (err) {
        // A provider of the router with a smaller window refuses the long prompt: once more, with less scenario.
        if (err instanceof LlmError && (err.code === "provider_error" || err.code === "network") && sc.tokens > LONG_BUDGET.fallbackScenario) {
          sc = await loadScenario(LONG_BUDGET.fallbackScenario);
          user = build();
          attempt--;
          continue;
        }
        throw err;
      }
      try {
        let raw: unknown;
        try {
          raw = extractJson(text);
        } catch {
          raw = repairTruncatedJson(text);
        }
        const r = MasterPlanSchema.safeParse(raw);
        if (r.success) plan = r.data;
        else error = `JSON non valido: ${r.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`;
      } catch {
        error = "non è JSON";
      }
    }
    if (!plan) throw new Error(`Master plan non valido: ${error}`);
    const { valutazione, ...body } = plan;
    const before = prev ? (JSON.parse(prev.plan_json) as Record<string, unknown>) : null;
    const merged = applyLocks(keptChapters(before, body, this.weaveNow().w.chapters ?? []), before ?? {}, locked);
    const json = JSON.stringify(merged);
    // Undone meanwhile: a plan based on turns that no longer exist is dropped.
    if (this.sql.exec<{ n: number }>("SELECT coalesce(max(id), 0) AS n FROM turns WHERE status = 'done'").one().n < basedOn) return;
    this.ctx.storage.transactionSync(() => {
      this.sql.exec(
        "INSERT INTO master_plans (version, based_on_turn, trigger, plan_json, evaluation_json, tokens, locked_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        (prev?.version ?? 0) + 1, basedOn, trigger, json, valutazione ? JSON.stringify(valutazione) : null, estimateTokens(json), prev?.locked_json ?? null, now(),
      );
      this.syncFronts(merged);
      this.sql.exec("DELETE FROM meta WHERE key IN ('plan_trigger', 'plan_deviation')");
    });
    // The medium term turns the new direction into scenes; after a deviation it does not wait.
    await this.queuePrep("lungo_termine", trigger === "deviation" || trigger === "front" || trigger === "god");
  }

  /** The plan's clocks become world fronts (not tied to a turn); a clock gone from the plan leaves the world. */
  private syncFronts(plan: Record<string, unknown>) {
    const world = loadWorld(this.sql);
    const next = frontsFromPlan((Array.isArray(plan.orologi) ? plan.orologi : []) as Record<string, unknown>[], world);
    for (const k of Object.keys(world)) if (k.startsWith(FRONT_PREFIX) && !(k in next)) setWorld(this.sql, k, null, null, "plan");
    for (const [k, v] of Object.entries(next)) setWorld(this.sql, k, v, null, "plan");
  }

  /** God mode directions for the long term (meta, a list of {id, testo}). */
  private longTermDirections(): { id: string; testo: string }[] {
    return Object.entries(loadWorld(this.sql))
      .filter(([k]) => k.startsWith(LONG_DIRECTION_PREFIX))
      .map(([k, v]) => ({ id: k.slice(LONG_DIRECTION_PREFIX.length), testo: String(v) }));
  }

  /** Admin: edit the plan (a new version) and lock fields or items the LLM must keep. */
  saveMasterPlan(plan: Record<string, unknown>, locked: LockedPlan) {
    const prev = this.latestPlan();
    const json = JSON.stringify(plan);
    this.sql.exec(
      "INSERT INTO master_plans (version, based_on_turn, trigger, plan_json, evaluation_json, tokens, locked_json, created_at) VALUES (?, ?, 'admin', ?, ?, ?, ?, ?)",
      (prev?.version ?? 0) + 1, prev?.based_on_turn ?? 0, json, prev?.evaluation_json ?? null, estimateTokens(json), JSON.stringify(locked), now(),
    );
    if (this.game() === "pokerole3") this.story.director.planSaved();
    else this.syncFronts(plan);
    return this.masterPlanView();
  }

  masterPlanView() {
    const p = this.latestPlan();
    const versions = this.sql.exec<{ version: number; trigger: string; based_on_turn: number; tokens: number; created_at: string }>(
      "SELECT version, trigger, based_on_turn, tokens, created_at FROM master_plans ORDER BY version DESC LIMIT 30",
    ).toArray();
    return {
      plan: p ? { ...p, plan: JSON.parse(p.plan_json), evaluation: p.evaluation_json ? JSON.parse(p.evaluation_json) : null, locked: p.locked_json ? JSON.parse(p.locked_json) : { fields: [], items: [] } } : null,
      versions,
      pending: !!getMeta(this.sql, "plan_trigger"),
      // The fronts as the server counts them now (the plan's clocks moved on by the archivist).
      fronts: Object.entries(this.game() === "pokerole3" ? this.story.fronts() : loadWorld(this.sql)).filter(([k]) => k.startsWith(FRONT_PREFIX)).map(([k, v]) => ({ id: k.slice(FRONT_PREFIX.length), ...(v as Front) })),
      markdown: p ? planMarkdown(JSON.parse(p.plan_json), p.evaluation_json ? JSON.parse(p.evaluation_json) : null, p) : "",
    };
  }

  // ======================= session preparation (Riccardo, 20/12/2026) =======================

  private latestPrep(): PrepRow | undefined {
    return this.sql.exec<PrepRow>("SELECT * FROM session_preps ORDER BY version DESC LIMIT 1").toArray()[0];
  }

  /** The preparation in use and the scene the party is in. */
  private prepNow(): { row: PrepRow; prep: Prep; scene: Scene } | null {
    if (this.game() === "pokerole3") return this.story.director.prepNow();
    const row = this.latestPrep();
    if (!row) return null;
    const prep = JSON.parse(row.prep_json) as Prep;
    return { row, prep, scene: currentScene(prep, loadWorld(this.sql)["scena.preparata"]) };
  }

  private currentChapterOrd(pn: { row: PrepRow; scene: Scene } | null): number {
    return pn?.scene.capitolo ?? pn?.row.chapter_ord ?? Number(getMeta(this.sql, "chapter_ord") ?? 0);
  }

  /** Queues a preparation. Automatic ones wait PREP_MIN_TURNS turns after the last; "force" skips that. */
  private async queuePrep(trigger: PrepTrigger, force = false): Promise<boolean> {
    if (!getMeta(this.sql, "scenario_id") || getMeta(this.sql, "prep_pending")) return false;
    const last = this.latestPrep();
    if (last && !force) {
      const after = this.sql.exec<{ n: number }>("SELECT count(*) AS n FROM turns WHERE status = 'done' AND id > ?", last.based_on_turn).one().n;
      if (after < (trigger === "aggancio" ? RESCUE_GAP : PREP_MIN_TURNS)) return false;
    }
    setMeta(this.sql, "prep_pending", trigger);
    await this.jobs.enqueue("prepare_session", { trigger, at: now() });
    return true;
  }

  /** The threads of the story: the prepared ones, and those born in play (threads.ts). */
  private threads(w = (loadWorld(this.sql)[WOVEN_KEY] as Woven | undefined) ?? {}): Thread[] {
    return threadsNow(this.prepNow()?.prep.filoni, w);
  }
  /** The threads and where they are, for the agendas that serve them. */
  private weaveNow(world = loadWorld(this.sql)) {
    const w = (world[WOVEN_KEY] as Woven | undefined) ?? {};
    return { threads: this.threads(w), w };
  }
  /** The chapters of the whole story, from the long-term plan (spine.ts). */
  private chapters() {
    const p = this.latestPlan();
    return chaptersOf(p ? (JSON.parse(p.plan_json) as Record<string, unknown>) : null);
  }
  private spine(): string[] {
    const { threads, w } = this.weaveNow();
    return spineText(this.chapters(), w, threads);
  }
  /** What has been agreed for an hour; what the scenario sets is there from the first turn with a clock. */
  private dates(world = loadWorld(this.sql)): Appointment[] {
    const kept = world[DATES_KEY] as Appointment[] | undefined, at = readClock(world)?.ora;
    return kept ?? (at ? this.datesWith([], this.prepNow()?.prep.appuntamenti ?? [], at, true) : []);
  }
  private datesWith = (old: Appointment[], said: DateSaid[], at: string, hidden = false) => afterDates(old, said, at, (x) => sameAge(parseTime(x), at), hidden);
  /** Those of the preparation whose name nobody has said yet where the players can read it (veil.ts). */
  private veil() {
    const people = (this.prepNow()?.prep.scene ?? []).flatMap((s) => s.png).filter((x) => x.noto_come);
    return veiled(people, (word) => this.sql.exec<{ c: string }>("SELECT content AS c FROM messages WHERE hidden = 0 AND role IN ('master', 'player') AND content LIKE ? LIMIT 40", `%${word}%`).toArray().map((r) => r.c));
  }
  /** The clocks moved by the beats of this turn. */
  private clocksOf(turnId: number): string[] {
    const world = loadWorld(this.sql);
    const w = (world[WOVEN_KEY] as Woven | undefined) ?? {};
    return clocksMoved(this.threads(w), (w.steps ?? []).filter((s) => s.turn === turnId), Object.entries(world).filter(([k]) => k.startsWith(FRONT_PREFIX)).map(([id, f]) => ({ id, nome: (f as Front).nome })));
  }
  /** The main thread has come to its end: the next one is born from it. None yet: a match of before. */
  private async checkThreads() {
    const last = this.latestPrep();
    if (!last) return;
    const w = (loadWorld(this.sql)[WOVEN_KEY] as Woven | undefined) ?? {};
    const threads = this.threads(w);
    const over = spun(threads, w) || ending(threads, w);
    if (over || !threads.length) await this.queuePrep("filone", over && (w.steps?.at(-1)?.turn ?? 0) > last.based_on_turn);
  }

  /** After each archived turn: the party at the last prepared scene, or off the plan twice → prepare again. */
  private async checkPrepExhausted() {
    const pn = this.prepNow();
    if (!pn) return;
    const world = loadWorld(this.sql);
    if (Number(world["scena.fuori_piano"] ?? 0) >= 2) {
      await this.queuePrep("fuori_piano");
      return;
    }
    const isLast = pn.prep.scene.at(-1)!.id === pn.scene.id || pn.scene.uscite.every((u) => u.verso === "capitolo_successivo" || u.verso === "fine");
    if (isLast) await this.queuePrep("scene_finite");
  }

  /** Admin: "Prepara la sessione", with notes for the Master (where to get tonight, what to stress). */
  async requestSessionPrep(notes: string | null) {
    if (this.game() === "pokerole3") {
      await this.pkSettings();
      this.story.director.requestPrep(notes);
      return this.sessionPrepView();
    }
    await this.playableGame();
    if (!getMeta(this.sql, "scenario_id")) throw new Error("bad_request: la partita non ha uno scenario");
    if (getMeta(this.sql, "prep_pending")) throw new Error("bad_request: una preparazione è già in corso");
    if (notes?.trim()) setMeta(this.sql, "prep_notes", notes.trim().slice(0, 2000));
    else this.sql.exec("DELETE FROM meta WHERE key = 'prep_notes'");
    await this.queuePrep("admin", true);
    return this.sessionPrepView();
  }

  /** Admin: something the players have missed comes back, or does not; the next scenes follow (hooks.ts). */
  async decideHook(id: string, decision: "recupera" | "lascia", how: string) {
    await this.playableGame();
    const next = decide((loadWorld(this.sql)[DRIFT_KEY] as Drift | undefined) ?? NO_DRIFT, id, decision, how);
    if (!next) throw new Error("bad_request: questo aggancio non c'è più");
    setWorld(this.sql, DRIFT_KEY, next, null, "admin");
    await this.queuePrep("aggancio", true);
    return this.sessionPrepView();
  }

  /** How each person stands now, for who prepares scenes, plans and agendas (stance.ts). */
  private stanceLinesForPrep(world: Record<string, unknown>): string {
    return stancesForPrep((world[STANCES_KEY] as Stance[] | undefined) ?? [], readClock(world)?.ora ?? "", sayTime).join("\n");
  }
  /** The admin has written again who somebody is, or how they see another: how they stand is to be thought again. */
  private rethink(name: string, turnId: number | null) {
    const all = (loadWorld(this.sql)[STANCES_KEY] as Stance[] | undefined) ?? [];
    if (all.some((x) => samePerson(x.name, name))) setWorld(this.sql, STANCES_KEY, reopened(all, (n) => samePerson(n, name)), turnId, "admin");
  }

  /**
   * What happened, for the medium and the long term (Riccardo, 22/12/2026: "meglio riempire queste chiamate di
   * informazioni più importanti"): synopsis, chapters played, facts, state, fronts, entities, every relation,
   * the PCs in full with their profiles, the recent chat.
   */
  private async storyBlocks(B: { memory: number; facts: number; chapters: number; relations: number; entities: number; recent: number }): Promise<Block[]> {
    const world = loadWorld(this.sql);
    const past = wholePast(this.sql, { turning: 4_000, facts: B.memory, most: B.facts, chapters: B.chapters, relations: B.relations });
    const ents = this.sql.exec<EntityRow>("SELECT * FROM entities ORDER BY updated_turn_id DESC, name").toArray()
      .map((e) => `[${e.kind}] ${e.name}: ${e.card}${e.visibility === "gm" ? " [segreto]" : ""}`);
    const pcs: string[] = [];
    for (const id of this.pcIds()) {
      try {
        const c = await this.playable(id);
        this.ensureState(c);
        const profile = this.latestProfile(c.id)?.text;
        pcs.push(`${renderSheet(c.template, c.data, this.loadState(c.id), { mode: "full", name: c.name, concept: c.concept, verified: c.verified })}${profile ? `\nProfilo: ${profile}` : ""}`);
      } catch {
        /* skip */
      }
    }
    return [
      block("sinossi", past.synopsis),
      block("svolte", past.turning),
      block("capitoli_giocati", past.chapters),
      block("fatti", past.facts),
      block("stato", renderWorld(worldForModel(world, this.cast()), { skipPresence: false }).split("\n").filter((l) => !l.startsWith(FRONT_PREFIX)).join("\n")),
      block("orologio", readClock(world) ? sayTime(readClock(world)!.ora) : ""),
      block("fronti", renderFronts(world)),
      block("piani_png", renderNpcPlans(world, this.partyNpcIds().map((id) => getMeta(this.sql, `name:${id}`)).filter((n): n is string => !!n), this.lastDoneTurn(), { weave: this.weaveNow(world) })),
      block("entita", fitLines(ents, B.entities).text),
      block("relazioni", past.relations),
      block("atteggiamenti", this.stanceLinesForPrep(world)),
      block("pg", pcs.join("\n\n")),
      block("recenti", this.recentLines(null, B.recent)),
    ];
  }

  /**
   * The rare, wide call: the scenario read ahead (up to PREP_BUDGET.scenario tokens), what happened, the
   * PCs, the Master plan and the previous preparation; reasoning on. One retry with the validation error.
   * Never throws: a failure is recorded for the admin (a job retry would pay the whole call again).
   */
  private async prepareSession(trigger: PrepTrigger, turnId: number | null): Promise<boolean> {
    try {
      const scenarioId = getMeta(this.sql, "scenario_id");
      if (!scenarioId) return false;
      const basedOn = this.lastDoneTurn();
      const prev = this.prepNow();
      const chapterOrd = this.currentChapterOrd(prev);
      const loadScenario = async (budget: number) => (await this.campaign().prepScenario(scenarioId, { chapterOrd, budget })) as unknown as {
        mode: string; title: string; blocks: Block[]; chapters: { ord: number; title: string }[]; sections: number[]; tokens: number;
      };
      let sc = await loadScenario(PREP_BUDGET.scenario);
      const world = loadWorld(this.sql);
      const story = await this.storyBlocks(PREP_BUDGET);
      const longPlan = this.latestPlan();
      const previous = prev
        ? `${prepMarkdown(prev.prep, prev.row)}\n\nScena dove è arrivato il gruppo: ${prev.scene.id}. ${prev.scene.titolo}${world["scena.fuori_piano"] ? ` (fuori dal piano da ${String(world["scena.fuori_piano"])} turni)` : ""}`
        : "";
      const buildUser = () => render([
        ...sc.blocks,
        ...story,
        block("lungo_termine", longPlan ? planMarkdown(JSON.parse(longPlan.plan_json) as Record<string, unknown>, null, longPlan).slice(0, PREP_BUDGET.longTerm * 3) : ""),
        block("preparazione_precedente", fitLines(previous.split("\n"), PREP_BUDGET.previous).text),
        block("note_admin", getMeta(this.sql, "prep_notes") ?? ""),
        block("punti_di_partenza", this.startsText(true)),
        block("agganci_persi", hooksForPrep((world[DRIFT_KEY] as Drift | undefined) ?? NO_DRIFT, (x) => threadOfText(x, this.threads())).join("\n")),
        block("capitoli", this.spine().join("\n")),
        block("appuntamenti", datesText(this.dates(world), readClock(world)?.ora ?? "", sayTime).join("\n")),
        block("filoni", threadsForPrep(this.threads(), (world[WOVEN_KEY] as Woven | undefined) ?? {}, (world[PURPOSES_KEY] as Purpose[] | undefined) ?? []).join("\n")),
        block("compito", trigger === "inizio" ? "La partita non è ancora cominciata: la prima scena è l'apertura dello scenario." : trigger === "aggancio" ? RESCUE_TASK : trigger === "filone" ? THREAD_TASK : `Motivo della preparazione: ${trigger}.`),
      ]);
      let user = buildUser();
      let parsed: Prep | null = null;
      let error = "";
      for (let attempt = 0; attempt < 2 && !parsed; attempt++) {
        let text: string;
        try {
          text = await this.llm("session_prep", SESSION_PREP_V1.version, SESSION_PREP_V1.text,
            attempt === 0 ? user : `${user}\n\n<errore>\nIl JSON precedente non era valido: ${error}. Restituiscilo corretto e completo.\n</errore>`,
            { maxTokens: 64_000, temperature: 0.6, json: true, turnId, reasoning: THINK.wide });
        } catch (err) {
          // A provider of the router with a smaller window refuses the 500k prompt: once more, with less scenario.
          if (err instanceof LlmError && (err.code === "provider_error" || err.code === "network") && sc.tokens > PREP_BUDGET.fallbackScenario) {
            sc = await loadScenario(PREP_BUDGET.fallbackScenario);
            user = buildUser();
            attempt--;
            continue;
          }
          throw err;
        }
        let raw: unknown;
        try {
          raw = extractJson(text);
        } catch {
          try {
            raw = repairTruncatedJson(text);
          } catch {
            error = "non è JSON";
            continue;
          }
        }
        const r = PrepSchema.safeParse(raw);
        if (r.success) parsed = r.data;
        else error = r.error.issues.slice(0, 6).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
      }
      if (!parsed) throw new Error(error || "nessuna risposta valida");
      // Section numbers and chapters the model invented are dropped, not trusted.
      const known = new Set(sc.sections);
      for (const scene of parsed.scene) {
        scene.sezioni = scene.sezioni.filter((n) => known.has(n));
        if (scene.capitolo !== null && !sc.chapters.some((c) => c.ord === scene.capitolo)) scene.capitolo = sc.chapters.length ? chapterOrd : null;
      }
      // What has happened stays; without new threads, those of before go on (threads.ts).
      const wove = (loadWorld(this.sql)[WOVEN_KEY] as Woven | undefined) ?? {};
      parsed.filoni = parsed.filoni.length ? onSpine(rewoven(this.threads(wove), parsed.filoni, wove), this.chapters(), wove) : (prev?.prep.filoni ?? []);
      tiedRefs(parsed, parsed.filoni);
      tiedMovers([], parsed.filoni);
      const json = JSON.stringify(parsed);
      // Undone meanwhile: scenes for what no longer happened.
      if (this.lastDoneTurn() < basedOn) throw new Error("la storia è tornata indietro mentre preparavo: riprova");
      this.ctx.storage.transactionSync(() => {
        this.sql.exec(
          "INSERT INTO session_preps (version, based_on_turn, trigger, chapter_ord, prep_json, notes, tokens, context_tokens, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
          (this.latestPrep()?.version ?? 0) + 1, basedOn, trigger, currentScene(parsed!, parsed!.scena_corrente).capitolo ?? chapterOrd, json,
          getMeta(this.sql, "prep_notes"), estimateTokens(json), estimateTokens(user), now(),
        );
        // The party starts from the scene the preparation says it is in (not tied to a turn: undo keeps it).
        setWorld(this.sql, "scena.preparata", parsed!.scena_corrente, null, "prep");
        setWorld(this.sql, "scena.fuori_piano", null, null, "prep");
        const missed = loadWorld(this.sql)[DRIFT_KEY] as Drift | undefined;
        const at = readClock(loadWorld(this.sql))?.ora;
        if (at && parsed!.appuntamenti.length) setWorld(this.sql, DATES_KEY, this.datesWith(this.dates(), parsed!.appuntamenti, at, true), null, "prep");
        if (parsed!.aggancio && missed) setWorld(this.sql, DRIFT_KEY, rescued(missed, parsed!.aggancio), null, "prep");
        this.sql.exec("DELETE FROM meta WHERE key IN ('prep_pending', 'prep_error', 'prep_notes')");
      });
      // Deviations go up a level (Riccardo, 22/12/2026): the medium term says the long-term plan no longer holds,
      // or the party left the prepared scenes twice in a row.
      const offPlan = trigger === "fuori_piano" ? Number(getMeta(this.sql, "prep_off_plan_runs") ?? 0) + 1 : 0;
      setMeta(this.sql, "prep_off_plan_runs", String(offPlan));
      // A preparation made for a new long-term plan never asks for another one (no loop between the two levels).
      if (trigger !== "lungo_termine" && (parsed.rifare_lungo_termine?.serve || offPlan >= 2)) {
        setMeta(this.sql, "plan_deviation", (parsed.rifare_lungo_termine?.motivo || "il gruppo è uscito due volte dalle scene preparate").slice(0, 400));
        setMeta(this.sql, "prep_off_plan_runs", "0");
        await this.queuePlan("deviation");
      }
      await this.queueAgendas(this.lastDoneTurn());
      return true;
    } catch (err) {
      setMeta(this.sql, "prep_error", String(err instanceof Error ? err.message : err).slice(0, 500));
      this.sql.exec("DELETE FROM meta WHERE key = 'prep_pending'");
      return false;
    }
  }

  sessionPrepView() {
    const pn = this.prepNow();
    const versions = this.sql.exec<{ version: number; trigger: string; based_on_turn: number; tokens: number; context_tokens: number; created_at: string }>(
      "SELECT version, trigger, based_on_turn, tokens, context_tokens, created_at FROM session_preps ORDER BY version DESC LIMIT 30",
    ).toArray();
    return {
      prep: pn ? { version: pn.row.version, trigger: pn.row.trigger, based_on_turn: pn.row.based_on_turn, tokens: pn.row.tokens, context_tokens: pn.row.context_tokens, created_at: pn.row.created_at, notes: pn.row.notes, plan: pn.prep, current_scene: pn.scene.id } : null,
      versions,
      pending: getMeta(this.sql, "prep_pending"),
      error: getMeta(this.sql, "prep_error"),
      drift: this.game() === "pokerole3" ? null : ((d) => (d ? { hooks: d.hooks, still: d.still, push: d.push?.what ?? null } : null))(loadWorld(this.sql)[DRIFT_KEY] as Drift | undefined),
      threads: this.threadsInfo(),
      agendas: this.game() === "pokerole3" ? null : agendasView(loadWorld(this.sql)),
      off_plan: this.game() === "pokerole3" ? this.story.director.offPlan() : Number(loadWorld(this.sql)["scena.fuori_piano"] ?? 0),
      markdown: pn ? prepMarkdown(pn.prep, pn.row) : "",
    };
  }

  // ======================= undo, regenerate, rebuild (9.3, 9.4) =======================

  /** "Annulla ultimo turno": a stack, the last turn not undone; its author or the admin. */
  undoLast(keyHash: string | null) {
    this.requirePlayable();
    const t = this.lastTurn();
    if (!t) throw new Error("bad_request: nessun turno da annullare");
    if (t.status === "running") throw new Error("turn_in_progress: aspetta che il Master finisca");
    if (getMeta(this.sql, `god_rewind:${t.id}`) !== null) throw new Error("bad_request: un ritorno indietro del God mode non si può annullare");
    this.checkTurnOwner(t, keyHash);
    this.ctx.storage.transactionSync(() => {
      undoTurnRows(this.sql, t.id);
      this.undoExtras(t.id);
      this.systemMessage("Ultimo turno annullato.", null);
    });
    return { undone: t.id, turn: this.turnStatus() };
  }

  /** "Rigenera": undo, then the same player message again in a new turn. */
  regenerateLast(keyHash: string | null) {
    const t = this.lastTurn();
    if (!t) throw new Error("bad_request: nessun turno da rigenerare");
    if (t.mode === "god") throw new Error("bad_request: una correzione del God mode si annulla, non si rigenera");
    if (t.status === "running") throw new Error("turn_in_progress: aspetta che il Master finisca");
    this.checkTurnOwner(t, keyHash);
    let next: TurnRow | null = null;
    this.ctx.storage.transactionSync(() => {
      undoTurnRows(this.sql, t.id);
      this.undoExtras(t.id);
      // A round of declarations: every player's message comes back, in the new turn.
      const said = this.sql.exec<{ id: number }>("SELECT id FROM messages WHERE turn_id = ? AND role = 'player'", t.id).toArray().map((r) => r.id);
      if (t.trigger_message_id) said.push(t.trigger_message_id);
      for (const id of said) this.sql.exec("UPDATE messages SET hidden = 0, turn_id = NULL WHERE id = ?", id);
      const n = this.startTurn(t.mode as "narrative" | "roll" | "resume", t.actor_character_id, t.trigger_message_id);
      next = n;
      for (const id of said) this.sql.exec("UPDATE messages SET turn_id = ? WHERE id = ? AND role = 'player'", n.id, id);
      if (t.mode === "resume") this.sql.exec("UPDATE turns SET constraints_json = ? WHERE id = ?", t.constraints_json, n.id);
    });
    return { undone: t.id, turn: next ? this.turnStatus() : null };
  }

  /** Estimate first (it costs one archivist call per turn), then the job. */
  rebuildEstimate() {
    const turns = this.sql.exec<{ n: number }>("SELECT count(*) AS n FROM turns WHERE status = 'done'").one().n;
    return { turns, calls: turns, estimated_tokens: turns * 3500 };
  }

  async startRebuild() {
    await this.playableGame();
    if (this.runningTurn()) throw new Error("turn_in_progress: aspetta che il Master finisca");
    setMeta(this.sql, "rebuild_next", "0");
    await this.jobs.enqueue("rebuild_memory", {});
    return { queued: true, ...this.rebuildEstimate() };
  }

  /**
   * 9.4: derived memory is cleared, character state restarts from the sheets (then the Luck and admin
   * changes are replayed), and the archivist runs again on every done turn, in order, in slices.
   */
  private async rebuildMemory(slice: Slice): Promise<void | "continue"> {
    let next = Number(getMeta(this.sql, "rebuild_next") ?? "0");
    if (next === 0) {
      this.ctx.storage.transactionSync(() => {
        // What no archivist writes stays: the threads already woven, or the prepared beats would begin again from the first.
        const world = loadWorld(this.sql);
        const own = [WOVEN_KEY, PURPOSES_KEY, STANCES_KEY, DRIFT_KEY, DATES_KEY].flatMap((k) => (world[k] ? [[k, world[k]] as const] : []));
        for (const t of ["facts", "facts_fts", "entities", "entity_history", "world_state", "world_state_history", "summaries", "summaries_fts", "style_memory", "sheet_proposals"]) this.sql.exec(`DELETE FROM ${t}`);
        for (const [k, v] of own) setWorld(this.sql, k, v, null, "plan");
        this.sql.exec("DELETE FROM character_profiles WHERE source = 'llm'");
        this.sql.exec("DELETE FROM relations WHERE updated_turn_id IS NOT NULL");
        this.sql.exec("DELETE FROM fallen WHERE turn_id IS NOT NULL");
        this.sql.exec("DELETE FROM shown_images WHERE turn_id IS NOT NULL");
        this.sql.exec("DELETE FROM relation_history WHERE turn_id IS NOT NULL");
        this.sql.exec("DELETE FROM master_plans WHERE trigger <> 'admin'");
        const kept = this.sql.exec<{ character_id: string; key: string; new_json: string }>(
          "SELECT character_id, key, new_json FROM character_state_history WHERE source IN ('luck','admin') AND (turn_id IS NULL OR turn_id NOT IN (SELECT id FROM turns WHERE status = 'undone')) ORDER BY id",
        ).toArray();
        this.sql.exec("DELETE FROM character_state");
        this.sql.exec("DELETE FROM character_state_history WHERE source = 'archivist' OR (source = 'dice' AND turn_id IS NOT NULL)");
        this.sql.exec("UPDATE messages SET hidden = 1 WHERE role = 'system' AND turn_id IS NOT NULL");
        setMeta(this.sql, "rebuild_replay", JSON.stringify(kept));
        setMeta(this.sql, "rebuild_next", "1");
      });
      next = 1;
    }
    const pending = getMeta(this.sql, "rebuild_replay");
    if (pending) {
      // State restarts from the sheets (ensureState on each character), then Luck and admin changes again.
      const kept = JSON.parse(pending) as { character_id: string; key: string; new_json: string }[];
      for (const id of [...new Set(kept.map((k) => k.character_id))]) {
        try {
          this.ensureState(await this.playable(id));
        } catch {
          /* skip */
        }
      }
      for (const k of kept) {
        this.sql.exec(
          "INSERT INTO character_state (character_id, key, value_json) VALUES (?, ?, ?) ON CONFLICT(character_id, key) DO UPDATE SET value_json = excluded.value_json",
          k.character_id, k.key, k.new_json,
        );
      }
      this.sql.exec("DELETE FROM meta WHERE key = 'rebuild_replay'");
    }
    for (;;) {
      const t = this.sql.exec<{ id: number; mode: string }>("SELECT id, mode FROM turns WHERE status = 'done' AND id >= ? ORDER BY id LIMIT 1", next).toArray()[0];
      if (!t) break;
      if (t.mode === "god") await this.replayGod(t.id);
      else await this.archiveTurn(t.id);
      next = t.id + 1;
      setMeta(this.sql, "rebuild_next", String(next));
      if (slice.timeUp()) return "continue";
    }
    this.sql.exec("DELETE FROM meta WHERE key IN ('rebuild_next')");
    await this.queuePlan("rebuild");
  }

  // ======================= god mode (Riccardo, 20/12/2026) =======================
  // "serve per modificare qualsiasi errore LLM abbia mai commesso": the admin writes what to change, one
  // LLM call turns it into operations (match/god.ts), the server checks and applies each in a turn of
  // its own. "Annulla" takes the whole correction back, sheets included.

  /** Admin only. Sync checks, then the job: a god turn holds the lock like a Master turn. */
  god(instruction: string) {
    this.requirePlayable();
    const text = instruction.trim();
    if (text.length < 3) throw new Error("bad_request: scrivi cosa cambiare");
    if (this.runningTurn()) throw new Error("turn_in_progress: aspetta che il Master finisca");
    const id = this.sql
      .exec<{ id: number }>(
        "INSERT INTO turns (status, mode, actor_character_id, trigger_message_id, step, started_at, constraints_json) VALUES ('running', 'god', '', NULL, 'queued', ?, ?) RETURNING id",
        now(), JSON.stringify({ instruction: text.slice(0, 4000) }),
      )
      .one().id;
    void this.jobs.enqueue("god_turn", { turn_id: id });
    return { turn: this.turnStatus() };
  }

  /** The characters of this match: seated, party NPCs, dead ones; name and id. */
  private async godRoster(): Promise<{ id: string; name: string }[]> {
    const ids = new Set([
      ...this.pcIds(),
      ...this.partyNpcIds(),
      ...this.fallenIds(),
    ]);
    const all = (await this.campaign().listCharacters({ scenario_id: getMeta(this.sql, "scenario_id") })) as { id: string; name: string }[];
    return all.filter((c) => ids.has(c.id)).map((c) => ({ id: c.id, name: c.name }));
  }

  private async godContext(instruction: string): Promise<string> {
    const roster = await this.godRoster();
    const fallen = new Set(this.fallenIds());
    const npcs = new Set(this.partyNpcIds());
    const pcs: string[] = [];
    const templates = new Map<string, string>();
    for (const r of roster) {
      const c = await this.playable(r.id).catch(() => null);
      if (!c) continue;
      this.ensureState(c);
      const state = this.loadState(c.id);
      pcs.push([
        `## ${c.name}${npcs.has(c.id) ? " (PNG del party)" : ""}${fallen.has(c.id) ? " (MORTO)" : ""}`,
        renderSheet(c.template, c.data, state, { mode: "full", name: c.name, concept: c.concept, verified: c.verified }),
        `<stato> ${JSON.stringify(state)}`,
        `<scheda> ${JSON.stringify(c.data)}`,
      ].join("\n"));
      templates.set(JSON.stringify(c.template.groups.map((g) => g.key)), c.template.groups.map((g) => g.type === "list"
        ? `${g.key} (lista): campi ${(g.item_fields ?? []).map((f) => f.key).join(", ")}`
        : `${g.key}: ${(g.fields ?? []).map((f) => f.key).join(", ")}`).join("\n"));
    }
    const world = JSON.stringify(worldForModel(loadWorld(this.sql), this.cast()));
    const facts = this.sql.exec<FactRow>("SELECT * FROM facts WHERE retracted = 0 ORDER BY id DESC LIMIT 80").toArray().reverse();
    const ents = this.sql.exec<EntityRow>("SELECT * FROM entities ORDER BY kind, name").toArray();
    const rels = loadRelations(this.sql);
    const msgs = this.sql.exec<MessageRow>("SELECT * FROM messages WHERE hidden = 0 ORDER BY id DESC LIMIT 60").toArray().reverse();
    return render([
      block("personaggi", pcs.join("\n\n")),
      block("modello_scheda", [...templates.values()].join("\n\n")),
      block("mondo", world.length > 14000 ? `${world.slice(0, 14000)}…` : world),
      block("entita", ents.map((e) => `${e.id} [${e.kind}${e.visibility === "gm" ? ", gm" : ""}] ${e.name}: ${e.card}`).join("\n")),
      block("fatti", facts.map((f) => `#${f.id} ${f.text}`).join("\n")),
      block("relazioni", rels.map((r) => `${r.from_name} → ${r.to_name}: ${r.livello}. ${r.impressione}`).join("\n")),
      block("regia", renderDirection(loadWorld(this.sql))),
      block("indicazioni_piano", this.longTermDirections().map((d) => `- [${d.id}] ${d.testo}`).join("\n")),
      block("messaggi", msgs.map((m) => `[${m.id}] ${m.role} ${m.display_name ?? ""}: ${m.content.replace(/\s+/g, " ").slice(0, m.role === "master" ? 400 : 220)}`).join("\n")),
      block("handout_disponibili", await this.godShowable()),
      block("istruzione", instruction),
    ]);
  }

  /** For the god mode: the scenario's showable handouts and maps, and which were already shown. */
  private async godShowable(): Promise<string> {
    const scenarioId = getMeta(this.sql, "scenario_id");
    if (!scenarioId) return "";
    const shown = new Set(this.sql.exec<{ image_id: string }>("SELECT image_id FROM shown_images").toArray().map((r) => r.image_id));
    const all = await this.campaign().showableImages(scenarioId, null).catch(() => []);
    return all.slice(0, 120).map((i) => `- «${i.label}»${shown.has(i.id) ? " (già mostrato)" : ""}: ${(i.description ?? "").replace(/\s+/g, " ").slice(0, 120)}`).join("\n");
  }

  private async runGod(turnId: number): Promise<void> {
    const t = this.turnRow(turnId);
    if (!t || t.status !== "running" || t.mode !== "god") return;
    try {
      const instruction = (JSON.parse(t.constraints_json ?? "{}") as { instruction?: string }).instruction ?? "";
      this.sql.exec("UPDATE turns SET step = 'god' WHERE id = ?", turnId);
      const raw = await this.llm("god", GOD_V2.version, GOD_V2.text, await this.godContext(instruction), { maxTokens: 4000, temperature: 0.1, json: true, turnId });
      const parsed = parseGod(raw);
      if (!parsed.ops.length && !parsed.risposta) throw new Error(`Il God mode non ha capito: ${parsed.invalid.join("; ") || "risposta vuota"}`);
      const roster = await this.godRoster();
      // Sheets live in the campaign: change them before the local transaction, and keep the old data for undo.
      const undo: GodUndo = { sheets: [], fallen: [], hidden: [], facts: [], relations: [] };
      const done: string[] = [];
      const failed = [...parsed.invalid];
      const who = (name: string) => {
        return meant(roster, name);
      };
      for (const op of parsed.ops) {
        if (op.tipo !== "scheda" && op.tipo !== "scheda_lista") continue;
        try {
          const r = who(op.chi);
          const before = await this.playable(r.id);
          if (!undo.sheets.some((x) => x.id === r.id)) undo.sheets.push({ id: r.id, data: before.data, verified: before.verified });
          if (op.tipo === "scheda") await this.campaign().setSheetField(r.id, op.campo, op.valore);
          else await this.campaign().setSheetList(r.id, op.gruppo, op.voci);
          done.push(op.tipo === "scheda" ? `${r.name}: scheda ${op.campo} → ${JSON.stringify(op.valore)}` : `${r.name}: lista ${op.gruppo} riscritta (${op.voci.length} voci)`);
        } catch (e) {
          failed.push(`${op.tipo} ${"chi" in op ? op.chi : ""}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      // The fight is built here (sheets are async), then written as the world key.
      for (const [i, op] of parsed.ops.entries()) {
        if (op.tipo !== "scontro") continue;
        try {
          const cs = await this.godFight(op, roster);
          parsed.ops[i] = { tipo: "mondo", chiave: COMBAT_KEY, valore: cs };
        } catch (e) {
          failed.push(`scontro: ${e instanceof Error ? e.message : String(e)}`);
          parsed.ops[i] = { tipo: "fatto", testo: "", importanza: 1, visibilita: "gm" } as GodOp; // dropped below
        }
      }
      parsed.ops = parsed.ops.filter((o) => o.tipo !== "fatto" || o.testo);
      const players = new Map<string, PlayCharacter>();
      for (const op of parsed.ops) {
        const names = op.tipo === "stato_pg" ? [op.chi] : op.tipo === "inseguimento" ? [...op.fuggono, ...op.inseguono].map((x) => x.nome) : [];
        for (const n of names) {
          try {
            const r = who(n);
            if (!players.has(r.id)) players.set(r.id, await this.playable(r.id));
          } catch { /* reported below, or an enemy */ }
        }
      }
      for (const op of parsed.ops) {
        if (op.tipo === "mostra") op.image = (await this.resolveShows([op.etichetta]))[0];
      }
      // Back in time first: the other changes of the same correction apply to the story as it was then.
      parsed.ops.sort((a, b) => Number(b.tipo === "torna_a") - Number(a.tipo === "torna_a"));
      this.ctx.storage.transactionSync(() => {
        for (const op of parsed.ops) {
          if (op.tipo === "scheda" || op.tipo === "scheda_lista") continue;
          try {
            done.push(withoutIds(this.applyGodOp(op, turnId, who, players, undo), this.cast()));
          } catch (e) {
            failed.push(`${op.tipo}: ${e instanceof Error ? e.message : String(e)}`);
          }
        }
        setMeta(this.sql, `god_undo:${turnId}`, JSON.stringify(undo));
        const body = [
          parsed.risposta,
          done.length ? `Fatto:\n${done.map((d) => `• ${d}`).join("\n")}` : "",
          failed.length ? `Non applicato:\n${failed.map((d) => `• ${d}`).join("\n")}` : "",
        ].filter(Boolean).join("\n\n");
        this.systemEvent(body || "Nessuna modifica.", null, { kind: "god", instruction, done, failed }, turnId);
        this.sql.exec("UPDATE turns SET status = 'done', step = 'done', finished_at = ?, archive_status = 'done', plan_json = ? WHERE id = ?", now(), JSON.stringify(parsed.ops), turnId);
        // The Master takes note and resumes the story from the corrected state (Riccardo, 20/12/2026).
        const actor = done.length && this.storyBegun() ? this.resumeActor() : null;
        if (actor) {
          const r = this.startTurn("resume", actor, null);
          const rewound = parsed.ops.some((o) => o.tipo === "torna_a");
          this.sql.exec("UPDATE turns SET constraints_json = ? WHERE id = ?", JSON.stringify({ resume: { instruction, done, rewound } }), r.id);
        }
      });
      // A direction for the long term: the plan is redone with it (and then the scenes).
      if (parsed.ops.some((o) => o.tipo === "piano" || o.tipo === "togli_piano") && done.length) await this.queuePlan("god");
    } catch (err) {
      this.failTurn(turnId, err instanceof LlmError && err.code === "credits_exhausted" ? "Crediti del provider LLM esauriti" : String(err instanceof Error ? err.message : err));
    }
  }

  /** God mode "scontro": the order, the round and whose turn, from the fight in course or a new one. */
  private async godFight(op: Extract<GodOp, { tipo: "scontro" }>, roster: { id: string; name: string }[]): Promise<CombatState> {
    const cur = loadWorld(this.sql)[COMBAT_KEY] as CombatState | undefined;
    const base: CombatState = cur ? structuredClone(cur) : { round: 1, ordine: [], indice: 0 };
    if (!cur && !op.ordine) throw new Error("non c'è uno scontro in corso: dimmi chi combatte");
    const seated = new Set(this.pcIds());
    if (op.ordine) {
      const ordine: Combatant[] = [];
      for (const e of op.ordine) {
        const old = base.ordine.find((c) => sameName(c.nome, e.nome));
        const pc = roster.find((c) => sameName(c.name, e.nome)) ?? roster.find((c) => c.name.toLowerCase().includes(e.nome.toLowerCase()));
        if (old) ordine.push({ ...old, ...(e.des !== undefined ? { des: e.des } : {}) });
        else if (pc) {
          const c = await this.playable(pc.id);
          const hp = hpField(c.template);
          const max = hp ? hpMax(c.template, c.data, this.loadState(c.id), hp.path, hp.max) : null;
          ordine.push({ nome: c.name, id: c.id, des: e.des ?? this.dexOf(c) ?? 50, tipo: seated.has(c.id) ? "pg" : "png", ...(hp ? { hp_key: hp.path } : {}), ...(max ? { hp_max: max } : {}) });
        } else ordine.push({ nome: foeNow(this.sql)(e.nome), des: e.des ?? 50, tipo: "nemico" });
      }
      base.ordine = ordine;
      base.indice = 0;
      base.agito = [];
      delete base.attesa;
    }
    if (op.round) base.round = op.round;
    if (op.tocca_a) {
      const i = base.ordine.findIndex((c) => sameName(c.nome, op.tocca_a!) || c.nome.toLowerCase().includes(op.tocca_a!.toLowerCase()));
      if (i < 0) throw new Error(`${op.tocca_a} non è nello scontro`);
      base.indice = i;
      base.agito = [];
      delete base.attesa;
    }
    return base;
  }

  /** Rebuild (9.4): a god correction is applied again in its place in the story (state and sheets are kept). */
  private async replayGod(turnId: number) {
    const t = this.turnRow(turnId);
    if (!t?.plan_json) return;
    const ops = (JSON.parse(t.plan_json) as GodOp[]).filter((o) => o.tipo !== "stato_pg" && o.tipo !== "scheda" && o.tipo !== "scheda_lista");
    const roster = await this.godRoster();
    const who = (name: string) => {
      return meant(roster, name);
    };
    const undo: GodUndo = { sheets: [], fallen: [], hidden: [], facts: [], relations: [] };
    this.ctx.storage.transactionSync(() => {
      for (const op of ops) try { this.applyGodOp(op, turnId, who, new Map(), undo); } catch { /* as the first time */ }
      this.sql.exec("UPDATE messages SET hidden = 0 WHERE turn_id = ? AND role = 'system'", turnId);
    });
  }

  /** One operation inside the transaction; returns the line for the card, throws what it cannot do. */
  private applyGodOp(op: GodOp, turnId: number, who: (n: string) => { id: string; name: string }, players: Map<string, PlayCharacter>, undo: GodUndo): string {
    switch (op.tipo) {
      case "stato_pg": {
        const r = who(op.chi);
        const c = players.get(r.id);
        if (!c) throw new Error(`scheda di ${r.name} non disponibile`);
        this.ensureState(c);
        const state = this.loadState(c.id);
        const next = validateStateValue(c.template, c.data, state, op.campo, op.valore);
        const prev = state[op.campo] ?? null;
        this.sql.exec(
          "INSERT INTO character_state (character_id, key, value_json) VALUES (?, ?, ?) ON CONFLICT(character_id, key) DO UPDATE SET value_json = excluded.value_json",
          c.id, op.campo, JSON.stringify(next),
        );
        this.sql.exec(
          "INSERT INTO character_state_history (turn_id, character_id, key, old_json, new_json, source, reason, created_at) VALUES (?, ?, ?, ?, ?, 'admin', ?, ?)",
          turnId, c.id, op.campo, JSON.stringify(prev), JSON.stringify(next), op.motivo, now(),
        );
        return `${c.name}: ${fieldByPath(c.template, op.campo)?.label ?? op.campo} ${String(prev)} → ${String(next)}`;
      }
      case "mondo": {
        const at = worldFromModel(op.chiave, op.valore, this.cast());
        op.chiave = at.key;
        if (op.valore !== undefined) op.valore = at.value;
        if (op.chiave === COMBAT_KEY && op.valore !== undefined && op.valore !== null) {
          const cs = op.valore as Partial<CombatState>;
          if (!Array.isArray(cs.ordine) || !cs.ordine.length || typeof cs.round !== "number") throw new Error("lo scontro ha bisogno di round e ordine");
          if (typeof cs.indice !== "number" || cs.indice < 0 || cs.indice >= cs.ordine.length) (cs as CombatState).indice = 0;
          setWorld(this.sql, "scena.combattimento", true, turnId, "admin");
        }
        const empty = op.valore === undefined || op.valore === null || (typeof op.valore === "object" && !Array.isArray(op.valore) && !Object.keys(op.valore).length);
        // "nemici = {}" (spell test, 20/12/2026): emptying a group takes away every key under it.
        const under = Object.keys(loadWorld(this.sql)).filter((k) => k.startsWith(`${op.chiave}.`) && k !== COMBAT_KEY);
        if (empty && under.length) {
          for (const k of under) setWorld(this.sql, k, null, turnId, "admin");
          if (loadWorld(this.sql)[op.chiave] !== undefined) setWorld(this.sql, op.chiave, null, turnId, "admin");
          return `tolti ${under.length} valori di ${op.chiave}: ${under.map((k) => k.slice(op.chiave.length + 1)).join(", ").slice(0, 200)}`;
        }
        if (/^nemici\../.test(op.chiave) && loadWorld(this.sql)[op.chiave] === undefined) op.chiave = this.foeKey(op.chiave.slice("nemici.".length).replace(/_/g, " "));
        const value = op.chiave.startsWith("nemici.") ? asEnemy(op.chiave.slice("nemici.".length).replace(/_/g, " "), op.valore) : op.valore;
        if (empty && loadWorld(this.sql)[op.chiave] === undefined) throw new Error(`${op.chiave} non c'è`);
        this.setPlaced(op.chiave, empty ? null : value, turnId, "admin");
        if (op.chiave === COMBAT_KEY && empty) setWorld(this.sql, "scena.combattimento", false, turnId, "admin");
        op.valore = empty ? undefined : value;
        return op.valore === undefined || op.valore === null ? `tolto ${op.chiave}` : `${op.chiave} = ${JSON.stringify(op.valore).slice(0, 200)}`;
      }
      case "inseguimento": {
        if (loadWorld(this.sql)[COMBAT_KEY]) this.advanceCombat(turnId, "", "god", { end: true, endWhy: "comincia un inseguimento", actorRollPending: false });
        const party = (n: string) => { try { return who(n); } catch { return null; } };
        const parts: Omit<ChaseParticipant, "posizione" | "mov">[] = [];
        const con = new Map<string, number>();
        for (const [ruolo, list] of [["fugge", op.fuggono], ["insegue", op.inseguono]] as const) {
          for (const x of list) {
            const r = party(x.nome);
            const c = r ? players.get(r.id) : undefined;
            if (c) {
              const st = this.loadState(c.id);
              const k = findRollable(c.template, c.data, st, x.veicolo ? "Drive Auto" : "CON");
              if (k) con.set(c.name, k.value);
            }
            const seatedPc = r ? this.pcIds().includes(r.id) : false;
            parts.push({
              nome: r?.name ?? foeNow(this.sql)(x.nome), ...(r ? { id: r.id } : {}), tipo: r ? (seatedPc ? "pg" : "png") : "nemico", ruolo,
              des: (c ? this.dexOf(c) : null) ?? x.des ?? 50, mov_base: (c ? this.movOf(c) : null) ?? x.mov ?? 8, ...(x.veicolo ? { veicolo: x.veicolo } : {}),
            });
          }
        }
        let st = startChase(parts, op.luoghi.map((l) => ({ nome: l.nome, ...(l.ostacolo?.descrizione ? { ostacolo: { tipo: l.ostacolo.tipo, descrizione: l.ostacolo.descrizione, prova: l.ostacolo.prova, ...(l.ostacolo.pf ? { pf: l.ostacolo.pf } : {}) } } : {}) })));
        const rolls: string[] = [];
        for (const p of st.ordine) {
          const target = con.get(p.nome) ?? 50;
          const r = d100Check(this.rng, target);
          st = applySpeed(st, p.nome, r.level);
          rolls.push(`${p.nome} ${r.roll} su ${target} → MOV ${st.ordine.find((x) => x.nome === p.nome)!.mov}`);
        }
        const { state, escaped } = establish(st);
        if (escaped) return `inseguimento: velocità ${rolls.join(", ")}; chi fugge è più veloce e scappa subito`;
        setWorld(this.sql, CHASE_KEY, state, turnId, "admin");
        this.systemEvent(`Inizia l'inseguimento. Velocità: ${rolls.join("; ")}. ${renderTrack(state)}`, null, { kind: "chase", phase: "established", track: renderTrack(state) }, turnId);
        return `inseguimento: velocità ${rolls.join(", ")}; ${renderTrack(state)}`;
      }
      case "fine_inseguimento": {
        if (!loadWorld(this.sql)[CHASE_KEY]) throw new Error("non c'è un inseguimento in corso");
        setWorld(this.sql, CHASE_KEY, null, turnId, "admin");
        this.systemEvent(`Fine dell'inseguimento: ${op.motivo}.`, null, { kind: "chase", phase: "end", why: op.motivo }, turnId);
        return `inseguimento finito (${op.motivo})`;
      }
      case "mostra": {
        if (!op.image) throw new Error(`«${op.etichetta}» non è un handout o una mappa mostrabile di questo scenario, o è già stato mostrato`);
        this.recordShown(op.image, turnId);
        return `mostrato: ${op.image.label}`;
      }
      case "fine_combattimento": {
        if (!loadWorld(this.sql)[COMBAT_KEY]) throw new Error("non c'è uno scontro in corso");
        this.advanceCombat(turnId, "", "god", { end: true, endWhy: op.motivo, actorRollPending: false });
        return `scontro finito (${op.motivo})`;
      }
      case "fatto":
        insertFact(this.sql, { turn_id: turnId, text: op.testo, entities: [], keywords: [], importance: op.importanza, visibility: op.visibilita, source: "admin" }, "it");
        return `fatto nuovo: ${op.testo}`;
      case "ritratta_fatto": {
        const f = this.sql.exec<FactRow>("SELECT * FROM facts WHERE id = ? AND retracted = 0", op.id).toArray()[0];
        if (!f) throw new Error(`fatto #${op.id} non trovato`);
        this.sql.exec("UPDATE facts SET retracted = 1 WHERE id = ?", op.id);
        undo.facts.push(op.id);
        return `fatto ritirato: ${f.text}`;
      }
      case "entita": {
        upsertEntity(this.sql, { id: op.id, tipo: op.genere, nome: op.nome, alias: op.alias, scheda: op.scheda, visibilita: op.visibilita }, turnId, "admin");
        this.rethink(op.nome, turnId);
        return `scheda di ${op.nome} aggiornata`;
      }
      case "elimina_entita": {
        const e = findEntity(this.sql, op.id);
        if (!e) throw new Error(`entità ${op.id} non trovata`);
        this.sql.exec("INSERT INTO entity_history (turn_id, entity_id, old_json, new_json, source, created_at) VALUES (?, ?, ?, NULL, 'admin', ?)", turnId, e.id, JSON.stringify(e), now());
        this.sql.exec("DELETE FROM entities WHERE id = ?", e.id);
        return `${e.name} tolto dalle entità`;
      }
      case "relazione": {
        const r = applyRelation(this.sql, op, turnId, "admin");
        this.rethink(op.da, turnId);
        return r.note ?? `relazione ${op.da} → ${op.verso}: ${op.livello}`;
      }
      case "elimina_relazione": {
        const rows = loadRelations(this.sql) as unknown as Record<string, SqlStorageValue>[];
        const row = rows.find((x) => sameName(String(x.from_name), op.da) && sameName(String(x.to_name), op.verso));
        if (!row) throw new Error(`relazione ${op.da} → ${op.verso} non trovata`);
        undo.relations.push(row);
        this.sql.exec("DELETE FROM relations WHERE from_key = ? AND to_key = ?", row.from_key, row.to_key);
        return `relazione ${op.da} → ${op.verso} tolta`;
      }
      case "rianima": {
        const r = who(op.chi);
        const row = this.sql.exec<{ character_id: string; turn_id: number | null; cause: string; created_at: string }>("SELECT * FROM fallen WHERE character_id = ?", r.id).toArray()[0];
        if (!row) throw new Error(`${r.name} non è morto`);
        undo.fallen.push(row);
        this.sql.exec("DELETE FROM fallen WHERE character_id = ?", r.id);
        for (const k of [`condizioni.${r.id}`, `ferita_grave.${r.id}`, `prova_cos.${r.id}`]) if (loadWorld(this.sql)[k] !== undefined) setWorld(this.sql, k, null, turnId, "admin");
        return `${r.name} torna in vita`;
      }
      case "uccidi": {
        const r = who(op.chi);
        if (this.fallenIds().includes(r.id)) throw new Error(`${r.name} è già morto`);
        this.sql.exec("INSERT INTO fallen (character_id, turn_id, cause, created_at) VALUES (?, ?, ?, ?)", r.id, turnId, op.causa, now());
        setMeta(this.sql, `name:${r.id}`, r.name);
        return `${r.name} è morto: ${op.causa}`;
      }
      case "nascondi_messaggio": {
        const m = this.sql.exec<MessageRow>("SELECT * FROM messages WHERE id = ? AND hidden = 0", op.id).toArray()[0];
        if (!m) throw new Error(`messaggio ${op.id} non trovato`);
        this.sql.exec("UPDATE messages SET hidden = 1 WHERE id = ?", op.id);
        undo.hidden.push(op.id);
        return `messaggio ${op.id} tolto: «${m.content.replace(/\s+/g, " ").slice(0, 60)}…»`;
      }
      case "torna_a":
        return this.rewindTo(op.messaggio, turnId);
      case "regia":
        setWorld(this.sql, `${DIRECTION_PREFIX}${op.id}`, op.testo, turnId, "admin");
        return `indicazione di regia «${op.id}»: ${op.testo}`;
      case "togli_regia": {
        if (loadWorld(this.sql)[`${DIRECTION_PREFIX}${op.id}`] === undefined) throw new Error(`nessuna indicazione di regia «${op.id}»`);
        setWorld(this.sql, `${DIRECTION_PREFIX}${op.id}`, null, turnId, "admin");
        return `indicazione di regia «${op.id}» tolta`;
      }
      case "piano":
        setWorld(this.sql, `${LONG_DIRECTION_PREFIX}${op.id}`, op.testo, turnId, "admin");
        return `indicazione per il piano di lungo termine «${op.id}»: ${op.testo} (il piano si aggiorna)`;
      case "togli_piano": {
        if (loadWorld(this.sql)[`${LONG_DIRECTION_PREFIX}${op.id}`] === undefined) throw new Error(`nessuna indicazione per il piano «${op.id}»`);
        setWorld(this.sql, `${LONG_DIRECTION_PREFIX}${op.id}`, null, turnId, "admin");
        return `indicazione per il piano «${op.id}» tolta (il piano si aggiorna)`;
      }
      default:
        throw new Error("operazione non gestita qui");
    }
  }

  /** Undo of a god turn, for what undoTurnRows does not cover. Sheets go back in a job (campaign RPC). */
  /**
   * God mode "torna_a" (Riccardo, 22/12/2026): the story goes back to a message. Every turn answered after
   * it is undone, newest first, like "Annulla" one by one (facts, world, character state, relations, deaths,
   * handouts); every later message leaves the chat, rolls included. It cannot itself be undone.
   */
  private rewindTo(messageId: number, godTurnId: number): string {
    const keep = messageId <= 0 ? 0 : this.sql.exec<{ t: number | null }>(
      "SELECT max(turn_id) AS t FROM messages WHERE id <= ? AND turn_id IS NOT NULL AND role IN ('master','system')", messageId,
    ).one().t ?? 0;
    const turns = this.sql.exec<{ id: number }>(
      "SELECT id FROM turns WHERE id > ? AND id <> ? AND status IN ('done','failed') ORDER BY id DESC", keep, godTurnId,
    ).toArray().map((r) => r.id);
    for (const id of turns) {
      undoTurnRows(this.sql, id);
      this.undoExtras(id);
    }
    const hidden = this.sql.exec<{ n: number }>(
      `SELECT count(*) AS n FROM messages WHERE hidden = 0 AND (id > ? OR turn_id IN (SELECT id FROM turns WHERE id > ? AND id <> ? AND status = 'undone'))`, messageId, keep, godTurnId,
    ).one().n;
    this.sql.exec(
      "UPDATE messages SET hidden = 1 WHERE hidden = 0 AND (id > ? OR turn_id IN (SELECT id FROM turns WHERE id > ? AND id <> ? AND status = 'undone'))", messageId, keep, godTurnId,
    );
    for (const r of this.sql.exec<{ id: number }>("SELECT id FROM rolls WHERE message_id > ? AND status IN ('pending','push_requested')", messageId).toArray()) {
      this.sql.exec("UPDATE rolls SET status = 'final', rev = ? WHERE id = ?", this.nextRev(), r.id);
    }
    setMeta(this.sql, `god_rewind:${godTurnId}`, String(messageId));
    return messageId <= 0
      ? `storia azzerata: ${turns.length} turni annullati, ${hidden} messaggi tolti (non si può annullare)`
      : `storia riportata al messaggio ${messageId}: ${turns.length} turni annullati, ${hidden} messaggi tolti (non si può annullare)`;
  }

  private undoGod(turnId: number) {
    const raw = getMeta(this.sql, `god_undo:${turnId}`);
    if (!raw) return;
    const u = JSON.parse(raw) as GodUndo;
    for (const id of u.hidden) this.sql.exec("UPDATE messages SET hidden = 0 WHERE id = ?", id);
    for (const id of u.facts) this.sql.exec("UPDATE facts SET retracted = 0 WHERE id = ?", id);
    for (const f of u.fallen) this.sql.exec("INSERT OR REPLACE INTO fallen (character_id, turn_id, cause, created_at) VALUES (?, ?, ?, ?)", f.character_id, f.turn_id, f.cause, f.created_at);
    for (const r of u.relations) {
      const cols = Object.keys(r);
      this.sql.exec(`INSERT OR REPLACE INTO relations (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`, ...cols.map((c) => r[c]));
    }
    if (u.sheets.length) void this.jobs.enqueue("god_undo", { turn_id: turnId });
    else this.sql.exec("DELETE FROM meta WHERE key = ?", `god_undo:${turnId}`);
  }

  private async undoGodSheets(turnId: number): Promise<void> {
    const raw = getMeta(this.sql, `god_undo:${turnId}`);
    if (!raw) return;
    for (const s of (JSON.parse(raw) as GodUndo).sheets) await this.campaign().updateCharacterSheet(s.id, s.data, s.verified);
    this.sql.exec("DELETE FROM meta WHERE key = ?", `god_undo:${turnId}`);
  }

  // ======================= Pokérole: trainers and teams (games/pokerole/table.ts) =======================
  // Answers are JSON text: the RPC types cannot follow them. Every method awaits before it can throw.

  private async pkData(ids: { species?: string[]; moves?: string[]; abilities?: string[]; items?: string[]; fight?: boolean }): Promise<Dex> {
    return JSON.parse(await this.campaign().pkPick(ids)) as Dex;
  }

  private async pkSettings(): Promise<PokeroleSettings> {
    const info = await this.campaignInfo();
    if (info.game !== "pokerole3") throw new Error("wrong_game: questa partita non è di Pokérole");
    return info.game_settings as unknown as PokeroleSettings;
  }

  /** The caller's trainer; null = the admin, who may act on any. */
  private pkMine(keyHash: string | null): string | null {
    if (keyHash === null) return null;
    const id = this.pk.trainerOf(keyHash);
    if (!id) throw new Error("character_required: prima crea il tuo allenatore");
    return id;
  }

  async pkView(keyHash: string | null): Promise<string> {
    const settings = await this.pkSettings();
    // A player without a trainer sees the others like any companion.
    const viewer = keyHash === null ? null : (this.pk.trainerOf(keyHash) ?? "");
    const view = this.pk.view(viewer, await this.pkData(this.pk.wanted(viewer)), settings);
    const a = this.pkAdventure();
    return JSON.stringify({ ...view, settings, started: this.story.begun(), talking: this.intro.talking(), out: this.story.outside(), adventure: a && { title: a.title, intro: a.intro, ...(keyHash === null ? { id: a.id } : {}) } });
  }

  /** A species for the creation page: its data, the moves it can already know, its abilities, and one ready-made. */
  async pkStarter(species: string): Promise<string> {
    const settings = await this.pkSettings();
    const first = (await this.pkData({ species: [species] })).species[species];
    if (!first?.starter) throw new Error("not_found: questo Pokémon non è tra quelli per iniziare");
    const rank = settings.starting_rank;
    const ids = knownMoves(first, rank);
    const dex = await this.pkData({ moves: ids, abilities: first.abilities });
    return JSON.stringify({ species: first, moves: ids.flatMap((id) => (dex.moves[id] ? [shown(dex.moves[id])] : [])), abilities: Object.values(dex.abilities), suggestion: buildPokemon(first, dex.moves, rank, Math.random) });
  }

  async pkCreate(keyHash: string, player: string, trainer: TrainerDraft, pokemon: PokemonDraft, purchases: { item: string; qty: number }[]): Promise<string> {
    const settings = await this.pkSettings();
    const dex = await this.pkData({ species: [pokemon.species], items: purchases.map((x) => x.item) });
    const { id, message } = this.pk.create(keyHash, player, settings.starting_rank, trainer, pokemon, purchases, dex, settings);
    this.systemMessage(message, id);
    return this.pkView(keyHash);
  }

  // An adventure of the game (adventures.ts), and its ready-made characters.
  private intro: Intro;
  private pkAdventure(): { id: string; title: string; intro: string } | null {
    const v = getMeta(this.sql, "pk_adventure");
    return v ? (JSON.parse(v) as { id: string; title: string; intro: string }) : null;
  }
  /** Admin: which adventure this match plays. Its texts are read when the story begins. */
  async pkSetAdventure(id: string | null): Promise<string> {
    await this.pkSettings();
    if (this.story.begun()) throw new Error("bad_request: la storia è già cominciata");
    const a = id === null ? null : await this.campaign().pkAdventure(id);
    if (id !== null && !a) throw new Error("not_found: questa avventura non c'è più");
    if ((a?.id ?? null) !== (this.pkAdventure()?.id ?? null)) this.intro.forget(null); // agreed on another story
    setMeta(this.sql, "pk_adventure", a ? JSON.stringify({ id: a.id, title: a.title, intro: a.intro }) : "");
    return this.pkView(null);
  }
  /** The characters still free. */
  async pkReady(): Promise<string> {
    await this.pkSettings();
    const all = JSON.parse(await this.campaign().pkPremades(this.pkAdventure()?.id ?? null)) as { id: string }[];
    const taken = this.pk.takenPremades();
    return JSON.stringify({ characters: all.map((c) => ({ ...c, taken: taken.includes(c.id) })) });
  }
  async pkTake(keyHash: string, player: string, premade: string): Promise<string> {
    const settings = await this.pkSettings();
    const all = JSON.parse(await this.campaign().pkPremades(this.pkAdventure()?.id ?? null)) as { id: string }[];
    const pack = all.some((c) => c.id === premade) ? await this.campaign().pkPremadePack(premade) : null;
    if (!pack) throw new Error("not_found: questo personaggio non c'è più");
    const x = JSON.parse(pack) as Pack;
    const dex = await this.pkData({ species: [...new Set(x.pokemon.map((p) => p.pokemon.species))] });
    const { id, message } = this.pk.bring(keyHash, player, "", x, dex, settings, premade);
    this.systemMessage(message, id);
    return this.pkView(keyHash);
  }

  /** This player's trainer here, for another match of the same game (JSON), or null. */
  async pkPack(keyHash: string): Promise<string> {
    await this.pkSettings();
    return JSON.stringify(this.pk.pack(keyHash));
  }

  async pkBring(keyHash: string, player: string, from: string, pack: string): Promise<string> {
    const settings = await this.pkSettings();
    const x = JSON.parse(pack) as Pack;
    const dex = await this.pkData({ species: [...new Set(x.pokemon.map((p) => p.pokemon.species))] });
    const { id, message } = this.pk.bring(keyHash, player, from, x, dex, settings);
    this.systemMessage(message, id);
    return this.pkView(keyHash);
  }

  /** Before the story begins a player may start over; afterwards only the admin removes a trainer. */
  async pkRemove(keyHash: string | null, trainerId: string | null): Promise<string> {
    await this.pkSettings();
    const id = keyHash === null ? trainerId! : this.pkMine(keyHash)!;
    if (keyHash !== null && this.story.begun()) throw new Error("bad_request: la storia è cominciata: il tuo allenatore non si può più rifare");
    this.systemMessage(`${this.pk.remove(id)} lascia la partita.`, null);
    this.arena.remove(id);
    this.fights.remove(id);
    this.intro.forget(id);
    return this.pkView(keyHash);
  }

  async pkSheet(keyHash: string | null, pokemonId: string): Promise<string> {
    const settings = await this.pkSettings();
    const viewer = this.pkMine(keyHash);
    const need = this.pk.sheetNeeds(pokemonId, viewer);
    const { species } = await this.pkData({ species: [need.species] });
    const dex = await this.pkData({ moves: need.moves, abilities: species[need.species]?.abilities ?? [], items: need.held ? [need.held] : [] });
    return JSON.stringify(this.pk.sheet(pokemonId, viewer, { ...dex, species }, settings));
  }

  /** A species the party has met. */
  async pkDexPage(species: string): Promise<string> {
    await this.pkSettings();
    const { caught } = this.pk.metOf(species);
    const line = JSON.parse(await this.campaign().pkLine(species)) as SpeciesEntry[];
    const s = line.find((x) => x.id === species);
    if (!s) throw new Error("not_found: questa specie non è più nei dati di gioco");
    const dex = await this.pkData(caught ? { moves: s.moves.map(([id]) => id), abilities: s.abilities } : {});
    return JSON.stringify(this.pk.dexPage(s, line, dex));
  }

  async pkEditPokemon(keyHash: string | null, pokemonId: string, change: { place?: "team" | "box"; index?: number; nickname?: string; held?: string | null; ability?: string }): Promise<string> {
    await this.pkSettings();
    const viewer = this.pkMine(keyHash);
    if (viewer && (change.held !== undefined || change.place || change.ability !== undefined)) this.outOfBattle(viewer);
    if (change.ability !== undefined) this.pk.chooseAbility(pokemonId, viewer, change.ability, await this.pkData({ species: [this.pk.sheetNeeds(pokemonId, viewer).species] }));
    if (change.held !== undefined) {
      const { held } = this.pk.sheetNeeds(pokemonId, viewer);
      this.pk.hold(pokemonId, viewer, change.held, await this.pkData({ items: [held, change.held].filter((x) => x !== null) }));
    }
    if (change.nickname !== undefined) this.pk.rename(pokemonId, viewer, change.nickname);
    if (change.place) this.pk.place(pokemonId, viewer, change.place, change.index ?? null);
    return this.pkView(keyHash);
  }

  async pkMoveItem(keyHash: string, item: string, from: Pocket, to: Pocket, qty: number): Promise<string> {
    await this.pkSettings();
    this.outOfBattle(this.pkMine(keyHash)!);
    this.pk.move(this.pkMine(keyHash)!, item, from, to, qty, await this.pkData({ items: [item] }));
    return this.pkView(keyHash);
  }

  async pkGoal(keyHash: string, index: number, done: boolean): Promise<string> {
    await this.pkSettings();
    this.pk.goal(this.pkMine(keyHash)!, index, done);
    return this.pkView(keyHash);
  }

  async pkSetFace(keyHash: string, key: string | null): Promise<string> {
    await this.pkSettings();
    const face = key === null ? null : (await this.campaign().pkGallery()).find((x) => x.key === key);
    if (face === undefined) throw new Error("bad_request: questo aspetto non c'è");
    this.pk.setFace(this.pkMine(keyHash)!, face && { key: face.key, artist: face.artist });
    return this.pkView(keyHash);
  }

  async pkAddGoal(keyHash: string, text: string): Promise<string> {
    await this.pkSettings();
    this.pk.addGoal(this.pkMine(keyHash)!, text);
    return this.pkView(keyHash);
  }

  async pkAnswerGoal(keyHash: string, text: string, accept: boolean): Promise<string> {
    await this.pkSettings();
    this.story.answerGoal(this.pkMine(keyHash)!, text, accept);
    return this.pkView(keyHash);
  }

  // ---------- growing (phase 6, coach.ts) ----------

  /** What a Pokémon's points can buy; with `machine`, only what that machine of the bag teaches. */
  async pkGrowth(keyHash: string | null, pokemonId: string, machine: string | null): Promise<string> {
    await this.pkSettings();
    const viewer = this.pkMine(keyHash);
    return JSON.stringify(machine ? await this.story.coach.machine(pokemonId, viewer, machine) : await this.story.coach.view(pokemonId, viewer));
  }

  async pkGrow(keyHash: string, act: GrowAct): Promise<string> {
    await this.pkSettings();
    await this.story.grow(this.pkMine(keyHash)!, act);
    return this.pkGrowth(keyHash, act.pokemon, null);
  }

  async pkTrainerGrowth(keyHash: string): Promise<string> {
    await this.pkSettings();
    return JSON.stringify(await this.story.coach.trainerView(this.pkMine(keyHash)!));
  }

  async pkPromote(keyHash: string, spread: Spread, goals: string[]): Promise<string> {
    await this.pkSettings();
    await this.story.promote(this.pkMine(keyHash)!, spread, goals);
    return this.pkView(keyHash);
  }

  async pkMoves(keyHash: string): Promise<string> {
    await this.pkSettings();
    return JSON.stringify(await this.story.moves(this.pkMine(keyHash)!));
  }

  async pkTraining(keyHash: string): Promise<string> {
    await this.pkSettings();
    return JSON.stringify(await this.story.training(this.pkMine(keyHash)!));
  }

  /** The practice arena: the battle under way, and what is needed to start one. */
  async pkArena(keyHash: string): Promise<string> {
    await this.pkSettings();
    const id = this.pkMine(keyHash)!;
    const battle = this.arena.view(id);
    if (battle && !battle.over) return JSON.stringify({ battle, team: [] });
    const { team } = this.pk.fighters(id);
    const { species } = await this.pkData({ species: team.map((x) => x.pokemon.species) });
    const { abilities } = await this.pkData({ abilities: Object.values(species).flatMap((s) => s.abilities) });
    return JSON.stringify({
      battle,
      team: team.map(({ id: pid, pokemon: p }) => {
        const s = species[p.species];
        return { id: pid, name: p.nickname || (s?.full_name ?? p.species), species: s?.full_name ?? p.species, types: s?.types ?? [], portrait: s?.portrait ?? null, rank: p.rank, missing: !s, abilities: (s?.abilities ?? []).flatMap((a) => abilities[a] ?? []).map((a) => ({ id: a.id, name: a.name, effect: a.effect })) };
      }),
    });
  }

  async pkArenaStart(keyHash: string, setup: ArenaSetup): Promise<string> {
    const settings = await this.pkSettings();
    const id = this.pkMine(keyHash)!;
    const { trainer, team, bag, gear } = this.pk.fighters(id);
    // Without `slots` it is a page of before the group battles: a wild one always came alone.
    const size = setup.kind === "wild" && setup.slots === undefined ? 1 : setup.size;
    const foes = setup.species ? Array.from({ length: size }, () => setup.species!) : await this.campaign().pkSomeSpecies(facing(setup.rank), size);
    const { species } = await this.pkData({ species: [...team.map((x) => x.pokemon.species), ...foes] });
    const dex = await this.pkData(this.arena.needs(team, species, foes, setup.rank, bag));
    this.arena.start([{ id, trainer, team, bag, order: setup.team, reactions: setup.reactions, slots: setup.slots, inside: setup.inside, ambush: setup.ambush, gear }], foes, { ...setup, place: { challenges: [], cover: 0, ...setup.place, arena: true }, foes: setup.slots }, { ...dex, species: { ...dex.species, ...species } }, settings);
    return this.pkArena(keyHash);
  }

  async pkArenaChoose(keyHash: string, seq: number, choice: Choice | { type: "let" }): Promise<string> {
    await this.pkSettings();
    this.arena.choose(this.pkMine(keyHash)!, seq, choice);
    return this.pkArena(keyHash);
  }

  async pkArenaUndo(keyHash: string, seq: number): Promise<string> {
    await this.pkSettings();
    this.arena.undo(this.pkMine(keyHash)!, seq);
    return this.pkArena(keyHash);
  }

  async pkArenaReact(keyHash: string, reactions: Order): Promise<string> {
    await this.pkSettings();
    this.arena.react(this.pkMine(keyHash)!, reactions);
    return this.pkArena(keyHash);
  }

  async pkArenaClose(keyHash: string): Promise<string> {
    await this.pkSettings();
    this.arena.remove(this.pkMine(keyHash)!);
    return this.pkArena(keyHash);
  }

  /** Admin: a Pokémon, an item or money, until the story hands them out by itself (phase 5). */
  async pkGive(trainerId: string, gift: { pokemon?: { species: string; rank: Rank; nickname: string }; item?: { id: string; qty: number }; money?: number }): Promise<string> {
    const settings = await this.pkSettings();
    let said: string;
    if (gift.pokemon) {
      const { species, rank, nickname } = gift.pokemon;
      const { species: found } = await this.pkData({ species: [species] });
      const { moves } = await this.pkData({ moves: found[species] ? knownMoves(found[species], rank) : [] });
      said = this.pk.givePokemon(trainerId, species, rank, nickname, { species: found, moves, abilities: {}, items: {} }, settings, Math.random);
    } else if (gift.item) {
      const { id, qty } = gift.item;
      const dex = await this.pkData({ items: [id] });
      if (qty < 0) this.outOfBattle(trainerId);
      said = qty < 0 ? this.pk.dropItem(trainerId, id, -qty, dex) : this.pk.giveItem(trainerId, id, qty, dex);
    }
    else said = this.pk.giveMoney(trainerId, gift.money ?? 0);
    this.systemMessage(said, trainerId);
    return this.pkView(null);
  }

  /** Admin: a Pokémon or a trainer put right. In a battle they are in there, and would come out as they were. */
  async pkFix(target: { pokemon: string; fix: PokemonFix } | { trainer: string; fix: { hp?: number; will?: number } }): Promise<string> {
    const settings = await this.pkSettings();
    if ("pokemon" in target) {
      const { species } = this.pk.sheetNeeds(target.pokemon, null);
      const dex = await this.pkData({ species: [species] });
      this.outOfBattle(this.pk.ownerOf(target.pokemon));
      const { trainer, text } = this.pk.fixPokemon(target.pokemon, target.fix, dex, settings);
      this.systemMessage(text, trainer);
    } else this.systemMessage(this.pk.fixTrainer(target.trainer, target.fix, settings), target.trainer);
    return this.pkView(null);
  }

  // ---------- the story (phase 5) ----------

  /** What the story needs of this match: everything else of the Cthulhu Master stays out of its reach. */
  private storyHost(): StoryHost {
    return {
      sql: this.sql, tx: (f) => this.ctx.storage.transactionSync(f), table: this.pk, fights: this.fights, rng: () => this.pkRng(),
      llm: (role, version, system, user, o) => this.llm(role, version, system, user, o),
      enqueue: (kind, payload) => void this.jobs.enqueue(kind, payload),
      data: (ids) => this.pkData(ids), settings: () => this.pkSettings(),
      meet: (q) => this.campaign().pkMeet(q), named: (kind, names) => this.campaign().pkNamed(kind, names), speciesIn: (texts) => this.campaign().pkSpeciesIn(texts),
      around: (q) => this.campaign().pkAround(q), cast: (names, q) => this.campaign().pkCast(names, q),
      family: async (id) => JSON.parse(await this.campaign().pkLine(id)) as SpeciesEntry[], teachable: (types, power) => this.campaign().pkTeachable(types, power), shop: async () => this.campaign().pkShop(),
      running: () => this.runningTurn(), fail: (id, error) => this.failTurn(id, error), turnInfo: () => this.turnStatus(),
      notify: (text, checks, challenged) => this.pushAfterMaster(text, checks, challenged), turnOf: (id, round) => this.pushBattleTurn(id, round), remind: () => void this.armReminder(false),
      embedder: embedderFor(this.env),
      startOf: (id) => this.intro.start(id), arriving: (ids, turn) => this.intro.arriving(ids, turn), untold: (id) => this.intro.untold(id),
    };
  }
  /** Tests replace the dice. */
  pkRng: () => number = Math.random;

  private outOfBattle(trainerId: string) {
    if (this.story.inBattle(trainerId)) throw new Error("bad_request: durante una lotta squadra e borsa non si toccano");
  }

  /** The page's poll. A companion without a trainer, and the admin, look on. */
  async pkStory(keyHash: string | null, after: number, admin: boolean, last = 0): Promise<string> {
    await this.pkSettings();
    const from = last && !after ? this.startOf(last) : 0;
    return JSON.stringify({ ...this.story.view(keyHash === null ? null : this.pk.trainerOf(keyHash), from ? from - 1 : after, admin), ...(last && !after ? { earlier: this.countBefore(from) } : {}) });
  }

  async pkStoryDo(keyHash: string | null, act: StoryAct, after: number, admin: boolean): Promise<string> {
    await this.pkSettings();
    const mine = () => {
      const id = keyHash === null ? null : this.pkMine(keyHash);
      if (!id) throw new Error("character_required: serve un allenatore al tavolo");
      return id;
    };
    // The admin acts on any turn; a player on their own.
    const who = () => (admin ? null : mine());
    switch (act.do) {
      case "start": {
        const chosen = this.pkAdventure();
        const a = chosen && (await this.campaign().pkAdventure(chosen.id));
        if (chosen && !a) throw new Error("not_found: l'avventura scelta non c'è più: scegline un'altra o nessuna");
        this.story.start([a?.notes, act.notes].filter(Boolean).join("\n"), act.script || a?.script || "");
        break;
      }
      case "say": this.story.say(mine(), act.text, false); break;
      case "pass": this.story.say(mine(), "", true); break;
      case "ask": this.story.ask(mine(), act.text); break;
      case "roll": this.story.roll(mine(), act.check, act.will); break;
      case "will": this.story.will(mine(), act.check, act.use); break;
      case "ball": this.story.ball(mine(), act.pokemon, act.out); break;
      case "contest": await this.story.contest(mine(), act); break;
      case "proceed": this.story.proceed(); break;
      case "stop": await this.story.stop(act.trainer); break;
      case "direct": this.story.direct(act.text); break;
      case "god": this.story.god(act.text); break;
      case "undo": this.story.undo(who()); break;
      case "again": this.story.again(who()); break;
      case "retry": this.story.retry(); break;
      case "move": await this.story.useMove(mine(), act); break;
      case "train": await this.story.train(mine(), act); break;
      case "fight": await this.story.fight(mine(), act); break;
      case "join": this.story.join(mine(), act.encounter); break;
      case "auto": this.story.auto(act.trainer, act.on); break;
      case "steadfast": this.story.setSteadfast(act.name, act.on); break;
      case "hook": this.story.hook(act.id, act.decision, act.how); break;
      case "long": this.story.answerLong(mine(), act.yes); break;
      case "stop_long": this.story.stopLong(mine()); break;
      case "center": await this.story.center(mine()); break;
      case "treat": await this.story.treat(mine(), act.item, act.pokemon); break;
      case "pension": await this.story.pension(mine(), act.what, act.pokemon); break;
      case "trade": await this.story.trade(mine(), act); break;
    }
    return this.pkStory(keyHash, after, admin);
  }

  async pkContest(keyHash: string): Promise<string> {
    await this.pkSettings();
    return JSON.stringify(await this.story.contestOptions(this.pkMine(keyHash)!));
  }

  async pkStoryShop(): Promise<string> {
    await this.pkSettings();
    return this.story.shop();
  }

  async pkStoryMap(): Promise<string> {
    await this.pkSettings();
    return JSON.stringify(this.story.map());
  }

  async pkStorySecrets(): Promise<string> {
    await this.pkSettings();
    return JSON.stringify(this.story.secrets());
  }

  /** The caller's battle in the story, or a companion's to watch. */
  async pkStoryBattle(keyHash: string | null, trainerId: string | null): Promise<string> {
    await this.pkSettings();
    const viewer = keyHash === null ? null : this.pk.trainerOf(keyHash);
    const id = trainerId ?? viewer;
    return JSON.stringify({ battle: id ? this.story.battle(id, viewer) : null });
  }

  async pkStoryBattleDo(keyHash: string, act: BattleAct): Promise<string> {
    await this.pkSettings();
    const id = this.pkMine(keyHash)!;
    switch (act.do) {
      case "choose": this.story.choose(id, act.seq, act.choice, act.line); break;
      case "book": this.story.book(id, act.mon, act.choices); break;
      case "undo": this.story.undoStep(id, act.seq); break;
      case "line": this.story.line(id, act.text); break;
      case "propose": this.story.propose(id, act.text); break;
      case "try": this.story.tryIt(id); break;
      case "yield": this.story.giveUp(id, act.line); break;
      case "forget": this.story.forgetTry(id); break;
      case "offer": this.story.answerOffer(id, act.yes); break;
      case "react": this.story.react(id, act.reactions); break;
      case "ball": this.story.ballAfter(id, act.seq, act.item, act.target); break;
      case "auto": this.story.auto(id, act.on); break;
      case "close": await this.story.close(id, act.seq); break;
    }
    return this.pkStoryBattle(keyHash, null);
  }

  // ======================= out of game (10.3, 11.5) =======================

  private async answerOog(messageId: number): Promise<void> {
    const q = this.sql.exec<MessageRow>("SELECT * FROM messages WHERE id = ? AND role = 'oog_question'", messageId).toArray()[0];
    if (!q || !q.character_id) return;
    const c = await this.playable(q.character_id);
    const ctx = await this.masterContext(c, q.content, messageId, { purpose: "oog", turnId: null });
    // No Master plan, no secrets: the scenario is only the approved excerpt (test: oog prompt).
    const answer = (await this.llm("oog", `${MASTER_V4.version}+${OOG_TAIL_V1.version}`, MASTER_V4.text, `${ctx.prompt}\n\n${OOG_TAIL_V1.text}`, {
      maxTokens: 500, temperature: 0.4,
    })).trim();
    this.sql.exec(
      "INSERT INTO messages (role, character_id, display_name, content, created_at, meta_json) VALUES ('oog_answer', ?, 'Master (fuori gioco)', ?, ?, ?)",
      q.character_id, answer || "Non riesco a rispondere ora: riprova.", now(), JSON.stringify({ reply_to: messageId }),
    );
  }

  /** The warning before a pushed roll, written for the scene; the generic one if the call fails. */
  private async pushWarning(label: string, total: number, target: number | null, reason: string): Promise<string> {
    try {
      const recent = this.recentLines(null, 1200);
      const text = (await this.llm("push_warning", `${MASTER_V4.version}+${PUSH_WARNING_V1.version}`, MASTER_V4.text,
        render([block("recenti", recent), block("tiro", `${label} ${target ?? ""}: uscito ${total}, fallito`), block("forzatura", reason)]) + `\n\n${PUSH_WARNING_V1.text}`,
        { maxTokens: 120, temperature: 0.7 })).trim();
      if (text) return text.slice(0, 400);
    } catch {
      /* fall back */
    }
    return GENERIC_PUSH_WARNING;
  }

  // ======================= diary, story log, memory editor, backstage (9.5) =======================

  diary() {
    return {
      synopsis: this.sql.exec<{ text: string; to_turn: number }>("SELECT text, to_turn FROM summaries WHERE kind = 'synopsis' ORDER BY to_turn DESC LIMIT 1").toArray()[0] ?? null,
      chapters: this.sql.exec("SELECT id, from_turn, to_turn, text, created_at FROM summaries WHERE kind = 'chapter' ORDER BY from_turn").toArray(),
      facts: this.sql.exec("SELECT id, turn_id, text, importance, created_at FROM facts WHERE retracted = 0 AND visibility = 'party' ORDER BY id DESC LIMIT 60").toArray(),
      entities: this.sql.exec<EntityRow>("SELECT * FROM entities WHERE visibility = 'party' ORDER BY kind, name").toArray()
        .map((e) => ({ id: e.id, kind: e.kind, name: e.name, card: e.card, aliases: JSON.parse(e.aliases_json) as string[] })),
    };
  }

  storyLog(): string {
    const d = this.diary();
    const title = getMeta(this.sql, "title") ?? "Partita";
    const parts = [`# ${title}`, ""];
    if (d.synopsis) parts.push("## Sinossi", "", d.synopsis.text, "");
    if (d.chapters.length) {
      parts.push("## Capitoli", "");
      for (const c of d.chapters) parts.push(`### Turni ${c.from_turn}–${c.to_turn}`, "", String(c.text), "");
    }
    const facts = this.sql.exec<FactRow>("SELECT * FROM facts WHERE retracted = 0 AND visibility = 'party' ORDER BY id").toArray();
    if (facts.length) parts.push("## Fatti", "", ...facts.map((f) => `- (turno ${f.turn_id ?? "-"}) ${f.text}`), "");
    if (d.entities.length) parts.push("## Personaggi, luoghi e oggetti", "", ...d.entities.map((e) => `- **${e.name}**: ${e.card}`), "");
    return parts.join("\n");
  }

  /** Who there is, for a match kept by id; otherwise what moving it to ids would do (match/conversion.ts). Nothing is written. */
  async peopleReport() {
    if (keptById(this.sql)) {
      const saved = getMeta(this.sql, "people_report");
      return { game: this.game(), by_id_since: keptSince(this.sql), people: everybody(this.sql), report: saved ? (JSON.parse(saved) as ConversionReport) : null };
    }
    return conversionReport(this.sql, this.cast(), this.game(), (names) => this.areSpecies(names));
  }
  /** Which names are of a Pokémon species. The match waits for this while it opens: not for long. */
  private async areSpecies(names: string[]): Promise<boolean[]> {
    if (!names.length) return [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error("la campagna non risponde")), 8_000); });
    try {
      return (await Promise.race([this.campaign().pkNamed("species", names), late])).map(Boolean);
    } finally {
      clearTimeout(timer ?? null);
    }
  }

  /** Admin: two are the same person. Whoever is `from` is from now on `into`, everywhere. */
  joinPeople(from: string, into: string) {
    if (!keptById(this.sql)) throw new Error("bad_request: questa partita tiene ancora le persone per nome");
    if (this.runningTurn()) throw new Error("turn_in_progress: il Master sta rispondendo, aspetta la fine del turno");
    this.ctx.storage.transactionSync(() => {
      const [a, b] = [currentId(this.sql, from), currentId(this.sql, into)];
      joinPeople(this.sql, a, b, (k, v) => putWorld(this.sql, k, v, null, "admin"));
      joinRelations(this.sql, a, b);
    });
  }

  /** The threads of the story, for the admin's pages: on both, who is on stage is read under its thread. */
  private threadsInfo() {
    if (this.game() === "pokerole3") return null;
    const world = loadWorld(this.sql), w = (world[WOVEN_KEY] as Woven | undefined) ?? {};
    return threadsView(this.threads(w), w, (world[PURPOSES_KEY] as Purpose[] | undefined) ?? [], agendaMovers(world, { threads: this.threads(w), w }));
  }

  memoryView() {
    return {
      threads: this.threadsInfo(),
      facts: this.sql.exec("SELECT id, turn_id, text, entities_json, keywords, importance, visibility, retracted, closed_turn, source, created_at, emb IS NOT NULL AS embedded FROM facts ORDER BY id DESC LIMIT 300").toArray(),
      entities: this.sql.exec("SELECT * FROM entities ORDER BY kind, name").toArray(),
      world: loadWorld(this.sql),
      id_leaks: JSON.parse(getMeta(this.sql, "id_leaks") ?? "[]") as { role: string; version: string; count: number; at: string }[],
      proposals: this.sql.exec("SELECT * FROM sheet_proposals ORDER BY id DESC LIMIT 100").toArray(),
      profiles: this.sql.exec("SELECT p.* FROM character_profiles p WHERE p.id IN (SELECT max(id) FROM character_profiles GROUP BY character_id)").toArray(),
      turns: this.sql.exec("SELECT id, status, mode, actor_character_id, step, error, archive_status, archive_error, started_at, finished_at FROM turns ORDER BY id DESC LIMIT 50").toArray(),
      jobs: this.jobs.list(30),
      summaries: this.sql.exec("SELECT id, kind, from_turn, to_turn, text, tokens, created_at FROM summaries ORDER BY id DESC LIMIT 20").toArray(),
      relations: loadRelations(this.sql),
      relation_levels: LEVELS,
      settings: { chapter_every_turns: this.setting("chapter_every_turns", 15), master_plan_every_turns: this.setting("master_plan_every_turns", PLAN_EVERY_TURNS) },
    };
  }

  /** Editor (9.5): every change has a history row with turn_id NULL and source 'admin'. */
  editMemory(op: MemoryEdit) {
    this.ctx.storage.transactionSync(() => {
      if (op.kind === "fact_add") insertFact(this.sql, { turn_id: null, text: op.text, entities: op.entities ?? [], keywords: [], importance: op.importance ?? 3, visibility: op.visibility ?? "party", source: "admin" }, "it");
      else if (op.kind === "fact_edit") {
        const f = this.sql.exec<FactRow>("SELECT * FROM facts WHERE id = ?", op.id).toArray()[0];
        if (!f) throw new Error("not_found: fatto");
        this.sql.exec(
          "UPDATE facts SET text = ?, importance = ?, visibility = ?, retracted = ?, closed_turn = ?, emb = CASE WHEN text = ? THEN emb ELSE NULL END, source = 'admin' WHERE id = ?",
          op.text ?? f.text, op.importance ?? f.importance, op.visibility ?? f.visibility, op.retracted === undefined ? f.retracted : op.retracted ? 1 : 0, op.closed === undefined ? f.closed_turn : op.closed ? f.closed_turn ?? Math.max(1, this.lastDoneTurn()) : null, op.text ?? f.text, op.id,
        );
        this.sql.exec("UPDATE facts_fts SET stems = ? WHERE rowid = ?", indexText(`${op.text ?? f.text} ${(JSON.parse(f.entities_json) as string[]).join(" ")}`, "it"), op.id);
      } else if (op.kind === "relation") this.rethink(op.da, null), applyRelation(this.sql, { ...op, pensa: op.pensa ?? "", prova: op.prova ?? "", vuole: op.vuole ?? "", diffida: op.diffida ?? "" }, null, "admin");
      else if (op.kind === "relation_delete") deleteRelation(this.sql, op.da, op.verso);
      else if (op.kind === "entity") upsertEntity(this.sql, { id: op.id, tipo: op.tipo, nome: op.nome, alias: op.alias ?? [], scheda: op.scheda, visibilita: op.visibilita ?? "party" }, null, "admin");
      else if (op.kind === "entity_delete") {
        const e = findEntity(this.sql, op.id);
        if (!e) throw new Error("not_found: entità");
        this.sql.exec("INSERT INTO entity_history (turn_id, entity_id, old_json, new_json, source, created_at) VALUES (NULL, ?, ?, NULL, 'admin', ?)", e.id, JSON.stringify(e), now());
        this.sql.exec("DELETE FROM entities WHERE id = ?", e.id);
      } else if (op.kind === "world") setWorld(this.sql, op.key, op.value ?? null, null, "admin");
      else if (op.kind === "profile") {
        this.sql.exec(
          "INSERT INTO character_profiles (character_id, based_on_turn, text, tokens, source, created_at) VALUES (?, ?, ?, ?, 'admin', ?)",
          op.character_id, this.sql.exec<{ n: number }>("SELECT coalesce(max(id), 0) AS n FROM turns").one().n, op.text, estimateTokens(op.text), now(),
        );
      } else if (op.kind === "settings") {
        for (const [k, v] of Object.entries(op.values)) if (Number.isInteger(v) && v > 0 && v <= 100) setMeta(this.sql, k, String(v));
      }
    });
    void this.embedFacts();
    return this.memoryView();
  }

  /** A sheet proposal approved changes the campaign's sheet; rejected, nothing changes. */
  async decideProposal(id: number, approve: boolean) {
    const p = this.sql.exec<{ id: number; character_id: string; field_key: string; new_json: string; status: string }>("SELECT * FROM sheet_proposals WHERE id = ?", id).toArray()[0];
    if (!p) throw new Error("not_found: proposta");
    if (p.status !== "pending") throw new Error("bad_request: proposta già decisa");
    if (approve) await this.campaign().setSheetField(p.character_id, p.field_key, JSON.parse(p.new_json));
    this.sql.exec("UPDATE sheet_proposals SET status = ?, decided_at = ? WHERE id = ?", approve ? "approved" : "rejected", now(), id);
    return this.memoryView();
  }

  async retryArchive(turnId: number) {
    const t = this.turnRow(turnId);
    if (!t || t.status !== "done") throw new Error("bad_request: turno non archiviabile");
    this.sql.exec("UPDATE turns SET archive_status = 'queued', archive_error = NULL WHERE id = ?", turnId);
    await this.jobs.enqueue("archive_turn", { turn_id: turnId, retry: now() });
    return { queued: true };
  }

  backstage(turnId: number) {
    const t = this.turnRow(turnId);
    if (!t) throw new Error("not_found: turno");
    return {
      turn: { ...t, context: t.context_json ? JSON.parse(t.context_json) : null, context_json: undefined },
      usage: this.sql.exec("SELECT role, prompt_version, model, prompt_tokens, completion_tokens, cached_tokens, estimated_prompt_tokens, cost_usd, latency_ms, ok, error, created_at FROM usage_log WHERE turn_id = ? ORDER BY id", turnId).toArray(),
      facts: this.sql.exec("SELECT id, text, importance, visibility, retracted FROM facts WHERE turn_id = ?", turnId).toArray(),
      messages: this.sql.exec("SELECT id, role, content, hidden FROM messages WHERE turn_id = ? ORDER BY id", turnId).toArray(),
    };
  }

}
