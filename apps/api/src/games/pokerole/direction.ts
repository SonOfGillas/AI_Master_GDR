import { THINK } from "../../llm/client";
import { wholePast } from "../../match/past";
import { z } from "zod";

import { block, render } from "../../context/budget";
import { currentScene, prepMarkdown, PrepSchema, renderPrepForTurn, type Prep, type PrepRow, type PrepTrigger, type Scene } from "../../match/prep";
import { extractJson, LlmError, repairTruncatedJson } from "../../llm/client";
import { clockMost, clocksMoved, moversOf, paceForTelling, ending, rewoven, spun, THREAD_TASK, threadsForPrep, threadsNow, tiedMovers, tiedRefs, woven, type Mover, type Step, type Thread, type Woven } from "../../match/threads";
import { chaptersOf, keptChapters, onSpine, spineText } from "../../match/spine";
import type { DateSaid } from "../../match/dates";
import { forTheLongTerm, threadOfText } from "../../match/links";
import { adrift, hooksForPrep, hooksForTurn, rescued, RESCUE_GAP, RESCUE_TASK, type Drift } from "../../match/hooks";
import { applyLocks, FRONT_PREFIX, frontsFromPlan, MasterPlanSchema, planMarkdown, renderFronts, renderLongTermForTurn, type Front, type LockedPlan, type PlanRow, type PlanTrigger } from "../../match/turn";
import type { Purpose } from "../../match/stakes";
import { estimateTokens } from "../../text/normalize";
import { AGENDA, agendaMovers, agendasDue, agendasToWorld } from "../../match/npcs";
import { agendasText, changed, sayStamp, stamp, withDeadlines, type Agendas } from "./agendas";
import { Archive, secretsIn, type Card, type Embed, type Wanted } from "./archive";
import { askJson, firstLines, lastLines, type Llm } from "./calls";
import { ResearchSchema, ScenarioSchema, type Plan, type Scenario } from "./plan";
import { AGENDAS, MASTER_PLAN, RESEARCH, SCENARIO, SESSION_PREP } from "./prompts";

// Where the story goes (Riccardo, 23/12/2026: "chiamate strutturate come per Call of Cthulhu, con la preparazione
// della sessione e il master_plan su tutto lo scenario"). Three levels above the single turn:
//   scenario     the whole adventure, in chapters: written once by the Master, or taken from the admin's own text;
//   master plan  the long term, over the whole scenario and all that was played: agendas, twists, clocks ("fronti");
//   preparation  the medium term: the next scenes, with their clues, people, encounters and ways out.
// The turn's planner gets the scene under way, the clocks and a few directions. Tables, formats and the admin's
// panels are Cthulhu's (master_plans, session_preps); the texts and what they read are Pokérole's own.

/** Tokens of each part (docs/AVANZAMENTO.md). The two wide calls are rare. */
export const WIDE = {
  /**
   * The admin's own text. The scenario and the master plan read it whole, as in Call of Cthulhu (Riccardo,
   * 26/12/2026: "in modo che veda gran parte dello scenario se non tutto"); the preparation does up to `script`,
   * and of a longer one it reads the sections it chooses from the index.
   */
  whole: 320_000, script: 60_000, chosen: 45_000, index: 12_000,
  scenario: 13_000, episodes: 30_000, summary: 1_100, turning: 2_500, facts: 6_000, relations: 5_000, people: 5_000, trainers: 5_000, recent: 12_000, previousPlan: 6_000, longTerm: 6_000, prep: 5_000,
} as const;
/** What a turn gets of all this. */
export const TURN = { scenario: 1_800, longTerm: 1_200, fronts: 900, hooks: 600, prep: 4_000, archive: 6_000, agendas: 2_600 } as const;
export const WIDE_OUT = { scenario: 20_000, plan: 24_000, prep: 64_000, research: 700 } as const;
/** What who writes the agendas reads (agendas.ts): less than the wide calls, and more often. */
const MOVERS = { scenario: 9_000, pages: 16_000, turning: 1_500, facts: 3_500, chapters: 2_500, relations: 1_500, people: 2_000, longTerm: 2_500, recent: 5_000, previous: 3_500 } as const;
/** Characters of a scenario the admin brings along: all of it fits in `WIDE.whole`. */
export const SCRIPT_MAX = 1_000_000;

/** Story turns between two plans, between two preparations, and the fewest before an unforced preparation. */
const PLAN_EVERY = 30;
const PREP_EVERY = 10;
const PREP_MIN = 6;
/** Turns between two moves of the clocks, unless hours go by: the world must not run past the players. */
const CLOCK_EVERY = 4;
const CLOCK_HOURS = 4;
/** Hours of silence after which it is a new session. */
export const SESSION_GAP_MS = 6 * 60 * 60_000;

/** Where the party is in the preparation, and the clocks as the server counts them: undone with the turns. */
export interface Where { version: number; id: string; off: number; /** The turn the clocks last moved in. */ ticked?: number }
export type Fronts = Record<string, Front>;

/** What the director reads of the story, and the two things it keeps there. */
export interface Desk {
  sql: SqlStorage;
  tx: <T>(f: () => T) => T;
  llm: Llm;
  enqueue(kind: string, payload: Record<string, unknown>): void;
  notes(): string;
  trainers(): Promise<{ names: string[]; region: string; text: string }>;
  /** Who has been met. What has happened is in `sql` (match/past.ts), brought in by this if it was not there yet. */
  people(): Record<string, string>;
  recent(): string[];
  place(): string;
  fronts(next?: Fronts): Fronts;
  where(next?: Where | null): Where | null;
  /** What the players have missed, and for how long the story has not moved (match/hooks.ts). */
  drift(next?: Drift): Drift;
  /** What of the threads of the story has happened (match/threads.ts). */
  woven(): Woven;
  /** What has been agreed for an hour (match/dates.ts): those the scenario sets come from the preparation. */
  dates(said?: DateSaid[]): string[];
  /** The errands the players have taken or may be given, and the thread each serves (roads.ts). */
  errands(): string[];
  /** Who and what is on stage, and the thread each serves. */
  stage(): Purpose[];
  /** How each person stands now, and what they have said (match/stance.ts). */
  stances(): string[];
  /** Who has a plan of their own (agendas.ts), and the hour everybody has reached; null: the story has not begun. */
  agendas(next?: Agendas): Agendas;
  clock(): number | null;
  /** The name somebody goes by. */
  called(said: string): string;
  /** To search the script by meaning too; null: by words alone. */
  embedder: Embed | null;
}

/** The section numbers of a scene as the model writes them: "12", "[12]", "12. Il faro". */
const PkPrepSchema = z.preprocess((v) => {
  const p = v as { scene?: unknown } | null;
  if (!p || !Array.isArray(p.scene)) return v;
  return { ...p, scene: p.scene.map((s) => (s && typeof s === "object" ? { ...s, sezioni: [(s as { sezioni?: unknown }).sezioni ?? []].flat().flatMap((n) => /\d+/.exec(String(n))?.[0] ?? []).map(Number) } : s)) };
}, PrepSchema);

const now = () => new Date().toISOString();
const list = (title: string, xs: string[]) => (xs.length ? `${title}: ${xs.join("; ")}` : "");

export class Director {
  readonly archive: Archive;
  constructor(private d: Desk) {
    this.archive = new Archive(d.sql, d.tx, d.embedder);
  }
  private get sql() {
    return this.d.sql;
  }

  // ---------- kept in the match ----------

  private meta(key: string): string | null {
    return this.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = ?", key).toArray()[0]?.value ?? null;
  }
  private setMeta(key: string, value: string | null) {
    if (value === null) this.sql.exec("DELETE FROM meta WHERE key = ?", key);
    else this.sql.exec("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", key, value);
  }

  scenario(): Scenario | null {
    const v = this.meta("pk_scenario");
    return v ? (JSON.parse(v) as Scenario) : null;
  }
  script(): string {
    return this.meta("pk_script") ?? "";
  }
  private planRow(): PlanRow | undefined {
    return this.sql.exec<PlanRow>("SELECT * FROM master_plans ORDER BY version DESC LIMIT 1").toArray()[0];
  }
  private plan(): Record<string, unknown> | null {
    const r = this.planRow();
    return r ? (JSON.parse(r.plan_json) as Record<string, unknown>) : null;
  }
  prepNow(): { row: PrepRow; prep: Prep; scene: Scene } | null {
    const row = this.sql.exec<PrepRow>("SELECT * FROM session_preps ORDER BY version DESC LIMIT 1").toArray()[0];
    if (!row) return null;
    const prep = JSON.parse(row.prep_json) as Prep;
    const w = this.d.where();
    return { row, prep, scene: currentScene(prep, w?.version === row.version ? w.id : null) };
  }
  /** The threads of the story: the prepared ones, and those born in play. */
  threads(): Thread[] {
    return threadsNow(this.prepNow()?.prep.filoni, this.d.woven());
  }
  /** The chapters of the whole story: the plan's, or those of the scenario (match/spine.ts). */
  private chapters = () => chaptersOf(this.plan(), this.scenario()?.capitoli ?? []);
  private spine = () => spineText(this.chapters(), this.d.woven(), this.threads());
  pace = () => paceForTelling(this.threads(), this.d.woven());
  offPlan(): number {
    return this.d.where()?.off ?? 0;
  }
  private lastDone(): number {
    return this.sql.exec<{ n: number }>("SELECT coalesce(max(id), 0) AS n FROM turns WHERE status = 'done'").one().n;
  }
  private turnsSince(id: number): number {
    return this.sql.exec<{ n: number }>("SELECT count(*) AS n FROM turns WHERE status = 'done' AND id > ?", id).one().n;
  }

  // ---------- before the opening ----------

  /** A new story: whatever was planned for another one goes. */
  begin(script: string) {
    for (const k of ["pk_scenario", "plan_trigger", "plan_deviation", "prep_pending", "prep_error", "prep_notes", "prep_off_plan_runs", "plan_error", "agendas_tried", "agendas_beats", "agendas_error"]) this.setMeta(k, null);
    this.setMeta("pk_script", script || null);
    this.archive.forget();
    this.filed();
    this.sql.exec("DELETE FROM master_plans");
    this.sql.exec("DELETE FROM session_preps");
  }

  /** Scenario, plan, first preparation: each kept as soon as it is there, so a new try goes on from the missing one. */
  async ready(turnId: number, step: (name: string) => void): Promise<void> {
    if (!this.scenario()) {
      step("scenario");
      const t = await this.d.trainers();
      const user = render([
        block("testo_scenario", this.scriptText(WIDE.whole)),
        block("indicazioni", this.d.notes() || (this.script() ? "Nessuna: segui il testo." : "Nessuna: scegli tu.")),
        block("regione", t.region || "Scegli tu, e resta coerente."),
        block("allenatori", t.text),
      ]);
      const s = await askJson(this.d.llm, turnId, "pk_scenario", SCENARIO, user, ScenarioSchema, { maxTokens: WIDE_OUT.scenario, temperature: this.script() ? 0.3 : 0.9 }, unfinished);
      this.setMeta("pk_scenario", JSON.stringify(s));
    }
    if (!this.planRow()) {
      step("master_plan");
      await this.writePlan("start", turnId);
    }
    if (!this.prepNow()) {
      step("session_prep");
      await this.writePrep("inizio", turnId);
    }
    // Told again after an undo, the state is the one of before: the clocks are the plan's.
    if (!Object.keys(this.d.fronts()).length) this.syncFronts();
  }

  /** Turns taken back: what was planned knowing them goes with them. The opening keeps its preparations. */
  takenBack(turnId: number, opening: boolean) {
    if (!opening) {
      this.sql.exec("DELETE FROM master_plans WHERE based_on_turn >= ? AND trigger <> 'admin'", turnId);
      this.sql.exec("DELETE FROM session_preps WHERE based_on_turn >= ?", turnId);
    }
    this.syncFronts();
  }

  // ---------- the calls ----------

  private scriptText = (budget: number) => firstLines(this.script().split("\n"), budget);

  /** The archive is there, also for a story begun before there was one. */
  private filed(): boolean {
    const script = this.script();
    this.archive.file(script);
    if (script && this.archive.waiting() && !this.meta("pk_embedding")) {
      this.setMeta("pk_embedding", now());
      this.d.enqueue("pk_embed", {});
    }
    return !!script;
  }
  /** One try for each telling at most: a search by words alone is enough meanwhile. */
  async embed(): Promise<void> {
    try {
      await this.archive.embed();
    } catch {
      // The next turn asks again.
    } finally {
      this.setMeta("pk_embedding", null);
    }
  }

  /**
   * Of a script too long to be read at every preparation, the sections this one needs: the model chooses them from
   * the index, as one would leaf through a book. The place, and the words it asks to look for, are added by the server.
   */
  private async chosen(turnId: number | null, why: string): Promise<string> {
    const s = this.scenario()!;
    const pn = this.prepNow();
    const plan = this.planRow();
    const at = pn?.scene.capitolo ?? 0;
    const near = [s.capitoli[at], s.capitoli[at + 1]].flatMap((c) => (c ? [c.titolo, c.luogo] : []));
    let v: z.infer<typeof ResearchSchema> = { sezioni: [], cerca: [] };
    try {
      v = await askJson(this.d.llm, turnId, "pk_research", RESEARCH, render([
        block("indice_archivio", firstLines(this.archive.index(), WIDE.index)),
        block("scenario", firstLines(renderChapter(s, at), TURN.scenario)),
        block("lungo_termine", plan ? firstLines(planMarkdown(JSON.parse(plan.plan_json) as Record<string, unknown>, null, plan).split("\n"), 2_500) : ""),
        block("dove_sono", this.d.place()),
        block("recenti", lastLines(this.d.recent(), 2_500)),
        block("note_admin", this.meta("prep_notes") ?? ""),
        block("compito", why),
      ]), ResearchSchema, { maxTokens: WIDE_OUT.research, temperature: 0.2 }, (x) => (x.sezioni.length < 3 ? "scegli almeno 3 sezioni, con i loro numeri" : null));
    } catch {
      // The titles of the chapters will do.
    }
    const own = [...near, ...(pn?.scene.png.map((p) => p.nome) ?? [])].filter(Boolean);
    return this.archive.read([...v.sezioni, ...own.flatMap((n) => this.archive.titled(n, 2))], [...v.cerca, ...near.slice(0, 2)].filter(Boolean), WIDE.chosen);
  }

  /** The admin's text for a wide call: whole while it fits in `budget`, else what is chosen from the archive. */
  private async text(budget: number, turnId: number | null, why: string) {
    if (!this.filed()) return [];
    const whole = estimateTokens(this.script()) + this.script().split("\n").length <= budget;
    return [
      block("testo_scenario", whole ? this.scriptText(budget) : ""),
      block("indice_archivio", firstLines(this.archive.index(), WIDE.index)),
      block("archivio", whole ? "" : await this.chosen(turnId, why)),
    ];
  }

  /** The whole adventure and all that was played: what both wide calls read. */
  private async story(text: Awaited<ReturnType<Director["text"]>>) {
    const people = this.d.people();
    const m = wholePast(this.sql, { turning: WIDE.turning, facts: WIDE.facts, most: 400, chapters: WIDE.episodes, relations: WIDE.relations });
    const t = await this.d.trainers();
    return [
      block("scenario", firstLines(renderScenario(this.scenario()!), WIDE.scenario)),
      ...text,
      block("indicazioni", this.d.notes()),
      block("episodi", m.chapters),
      block("riassunto", firstLines(m.synopsis.split("\n"), WIDE.summary)),
      block("svolte", m.turning),
      block("fatti", m.facts),
      block("persone", lastLines(Object.entries(people).map(([n, c]) => `- ${n}: ${c}`), WIDE.people)),
      block("relazioni", m.relations),
      block("atteggiamenti", this.d.stances().join("\n")),
      block("allenatori", firstLines(t.text.split("\n"), WIDE.trainers)),
      block("fronti", renderFronts(this.d.fronts())),
      block("agganci_persi", hooksForPrep(this.d.drift(), (x) => threadOfText(x, this.threads())).join("\n")),
      block("capitoli", this.spine().join("\n")),
      block("appuntamenti", this.d.dates().join("\n")),
      block("filoni", threadsForPrep(this.threads(), this.d.woven(), this.d.stage()).join("\n")),
      block("piani_png", firstLines(agendasText(this.d.agendas(), this.lastDone(), { weave: this.weave() }).split("\n"), MOVERS.previous)),
      block("missioni", this.d.errands().join("\n")),
      block("dove_sono", this.d.place()),
      block("recenti", lastLines(this.d.recent(), WIDE.recent)),
    ];
  }

  private async writePlan(trigger: PlanTrigger, turnId: number | null): Promise<void> {
    const prev = this.planRow();
    const basedOn = turnId ?? this.lastDone();
    const pn = this.prepNow();
    const locked = prev?.locked_json ? (JSON.parse(prev.locked_json) as LockedPlan) : { fields: [], items: [] };
    const why = trigger === "start" ? "L'avventura sta per cominciare: prepara il piano di tutto lo scenario."
      : trigger === "deviation" ? `Chi prepara le scene dice che la storia ha lasciato il piano: ${this.meta("plan_deviation") ?? ""}`
      : trigger === "front" ? "Un orologio è arrivato alla fine: fai succedere ciò che prevedeva e ripensa il piano."
      : trigger === "chapter" ? "Il gruppo è passato a un altro capitolo dello scenario."
      : trigger === "god" ? "Chi conduce il tavolo ha cambiato le <indicazioni>, o la storia: il piano le rispetta alla lettera, e si adatta."
      : trigger === "admin" ? "Lo chiede chi conduce il tavolo." : "Aggiornamento periodico.";
    const user = async (budget: number) => render([
      ...(await this.story(await this.text(budget, turnId, why))),
      block("preparazione_attuale", pn ? firstLines(prepMarkdown(pn.prep, pn.row).split("\n"), WIDE.prep) : ""),
      block("master_plan_precedente", prev ? firstLines(planMarkdown(JSON.parse(prev.plan_json) as Record<string, unknown>, null, prev).split("\n"), WIDE.previousPlan) : ""),
      block("bloccate", locked.fields.length || locked.items.length ? JSON.stringify(locked) : ""),
      block("compito", why),
    ]);
    const ask = async (budget: number) => askJson(this.d.llm, turnId, "pk_master_plan", MASTER_PLAN, await user(budget), MasterPlanSchema, { maxTokens: WIDE_OUT.plan, temperature: 0.5, reasoning: THINK.wide });
    const { valutazione, ...body } = await ask(WIDE.whole).catch((err: unknown) => {
      // A provider with a smaller window refuses the long text: once more, with the chosen sections.
      if (err instanceof LlmError && (err.code === "provider_error" || err.code === "network") && estimateTokens(this.script()) > WIDE.script) return ask(WIDE.script);
      throw err;
    });
    this.d.tx(() => {
      if (!this.stillThere(basedOn, turnId)) return;
      // The admin may have changed it while the model was writing.
      const cur = this.planRow();
      const keep = cur?.locked_json ? (JSON.parse(cur.locked_json) as LockedPlan) : locked;
      const before = cur ? (JSON.parse(cur.plan_json) as Record<string, unknown>) : null;
      const json = JSON.stringify(applyLocks(keptChapters(before, body, this.d.woven().chapters ?? []), before ?? {}, keep));
      this.sql.exec(
        "INSERT INTO master_plans (version, based_on_turn, trigger, plan_json, evaluation_json, tokens, locked_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        (cur?.version ?? 0) + 1, basedOn, trigger, json, valutazione ? JSON.stringify(valutazione) : null, estimateTokens(json), cur?.locked_json ?? null, now(),
      );
      this.syncFronts();
    });
  }

  private async writePrep(trigger: PrepTrigger, turnId: number | null): Promise<Prep | null> {
    const basedOn = turnId ?? this.lastDone();
    const prev = this.prepNow();
    const plan = this.planRow();
    const notes = this.meta("prep_notes");
    const off = this.offPlan();
    const why = trigger === "inizio" ? "L'avventura non è ancora cominciata: la prima scena è l'inizio dello scenario." : trigger === "aggancio" ? RESCUE_TASK : trigger === "filone" ? THREAD_TASK : `Motivo della preparazione: ${trigger.replace(/_/g, " ")}.`;
    const user = render([
      ...(await this.story(await this.text(WIDE.script, turnId, why))),
      block("lungo_termine", plan ? firstLines(planMarkdown(JSON.parse(plan.plan_json) as Record<string, unknown>, null, plan).split("\n"), WIDE.longTerm) : ""),
      block("preparazione_precedente", prev ? firstLines([`Il gruppo è arrivato alla scena ${prev.scene.id}, «${prev.scene.titolo}»${off ? `, ed è fuori dalle scene preparate da ${off} turni` : ""}.`, ...prepMarkdown(prev.prep, prev.row).split("\n")], WIDE.prep) : ""),
      block("note_admin", notes ?? ""),
      block("compito", why),
    ]);
    const prep = await askJson(this.d.llm, turnId, "pk_session_prep", SESSION_PREP, user, PkPrepSchema, { maxTokens: WIDE_OUT.prep, temperature: 0.6, reasoning: THINK.wide });
    // Chapters are counted from 1 in what the model reads and writes, from 0 in here, as in Cthulhu.
    const chapters = this.scenario()!.capitoli.length;
    for (const s of prep.scene) {
      if (!this.script()) s.sezioni = [];
      s.capitolo = s.capitolo !== null && s.capitolo >= 1 && s.capitolo <= chapters ? s.capitolo - 1 : (prev?.scene.capitolo ?? 0);
    }
    if (prep.passaggio_capitolo?.verso_capitolo) prep.passaggio_capitolo.verso_capitolo -= 1;
    return this.d.tx(() => {
      if (!this.stillThere(basedOn, turnId)) return null;
      // What has happened stays; without new threads, those of before go on.
      const was = this.threads();
      prep.filoni = prep.filoni.length ? onSpine(rewoven(was, prep.filoni, this.d.woven()), this.chapters(), this.d.woven()) : (prev?.prep.filoni ?? []);
      if (prep.appuntamenti.length) this.d.dates(prep.appuntamenti);
      tiedRefs(prep, prep.filoni);
      // Who moves for them, on the same beats: without new ones, those of before go on too.
      prep.agende = tiedMovers(prep.agende.length ? prep.agende : (prev?.prep.agende ?? []), prep.filoni);
      const json = JSON.stringify(prep);
      const version = this.sql.exec<{ n: number }>("SELECT coalesce(max(version), 0) + 1 AS n FROM session_preps").one().n;
      this.sql.exec(
        "INSERT INTO session_preps (version, based_on_turn, trigger, chapter_ord, prep_json, notes, tokens, context_tokens, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        version, basedOn, trigger, currentScene(prep, null).capitolo, json, notes, estimateTokens(json), estimateTokens(user), now(),
      );
      this.d.where({ version, id: prep.scena_corrente, off: 0, ticked: this.d.where()?.ticked });
      if (prep.aggancio) this.d.drift(rescued(this.d.drift(), prep.aggancio));
      if (this.meta("prep_notes") === notes) this.setMeta("prep_notes", null);
      return prep;
    });
  }

  /** Undone in the meantime: a plan that knows turns which no longer exist is thrown away. */
  private stillThere(basedOn: number, turnId: number | null): boolean {
    return turnId !== null || !basedOn || this.sql.exec("SELECT 1 FROM turns WHERE id = ? AND status = 'done'", basedOn).toArray().length > 0;
  }

  /** The plan's clocks, with the steps the server has counted. */
  private syncFronts() {
    const plan = this.plan();
    this.d.fronts(plan ? frontsFromPlan((Array.isArray(plan.orologi) ? plan.orologi : []) as Record<string, unknown>[], this.d.fronts()) : {});
  }

  // ---------- when they are written again ----------

  queuePlan(trigger: PlanTrigger) {
    if (this.meta("plan_trigger")) return;
    this.setMeta("plan_trigger", trigger);
    this.d.enqueue("pk_plan", { at: now() });
  }

  queuePrep(trigger: PrepTrigger, force = false) {
    if (this.meta("prep_pending")) return;
    const last = this.prepNow()?.row;
    if (!force && last && this.turnsSince(last.based_on_turn) < (trigger === "aggancio" ? RESCUE_GAP : PREP_MIN)) return;
    this.setMeta("prep_pending", trigger);
    this.d.enqueue("pk_prep", { trigger, at: now() });
  }

  /** In the background: a failure is written down for the admin, not tried again (it would cost the whole call). */
  async runPlan(): Promise<void> {
    const trigger = (this.meta("plan_trigger") as PlanTrigger | null) ?? "periodic";
    try {
      await this.writePlan(trigger, null);
      this.setMeta("plan_error", null);
    } catch (err) {
      this.setMeta("plan_error", String(err instanceof Error ? err.message : err).slice(0, 400));
      return;
    } finally {
      this.setMeta("plan_trigger", null);
      this.setMeta("plan_deviation", null);
    }
    this.queuePrep("lungo_termine", true);
  }

  async runPrep(trigger: PrepTrigger): Promise<void> {
    let prep: Prep | null;
    try {
      prep = await this.writePrep(trigger, null);
      this.setMeta("prep_error", null);
    } catch (err) {
      this.setMeta("prep_error", String(err instanceof Error ? err.message : err).slice(0, 400));
      return;
    } finally {
      this.setMeta("prep_pending", null);
    }
    // On the beats just written.
    this.queueAgendas();
    // Off the prepared scenes twice in a row, or told so: the long term thinks again. Never after its own preparation.
    const runs = trigger === "fuori_piano" ? Number(this.meta("prep_off_plan_runs") ?? 0) + 1 : 0;
    this.setMeta("prep_off_plan_runs", String(runs));
    if (prep && trigger !== "lungo_termine" && (prep.rifare_lungo_termine?.serve || runs >= 2)) {
      this.setMeta("plan_deviation", prep.rifare_lungo_termine?.motivo || "il gruppo è uscito due volte dalle scene preparate");
      this.setMeta("prep_off_plan_runs", "0");
      this.queuePlan("deviation");
    }
  }

  /** What the turn's plan says of clocks and scenes. In the same transaction as its telling. */
  apply(plan: Pick<Plan, "fronti" | "scena_preparata" | "ore"> & Partial<Pick<Plan, "ricorda">>, turnId: number, steps: Step[] = []): { chapter: boolean; completed: boolean; advanced: boolean; turned: ReturnType<typeof forTheLongTerm> } {
    const turned = forTheLongTerm(steps, this.threads(), !!plan.ricorda?.some((r) => r.importanza === 5));
    const fronts = this.d.fronts();
    let completed = false;
    let advanced = false;
    const last = this.d.where()?.ticked;
    const time = last === undefined || plan.ore >= CLOCK_HOURS || this.turnsSince(last) >= CLOCK_EVERY - 1;
    // The clock of a thread goes on with its beats; the next scenes already knew, so that alone prepares nothing again.
    const own = clocksMoved(this.threads(), steps, Object.entries(fronts).map(([id, f]) => ({ id, nome: f.nome })));
    // One step a turn each, whatever was asked.
    const keys = new Set([...own, ...(time ? plan.fronti : []).map(({ id }) => (id.startsWith(FRONT_PREFIX) ? id : FRONT_PREFIX + id))]);
    for (const key of keys) {
      const f = fronts[key];
      if (!f || f.passi_fatti >= clockMost(this.threads(), woven(this.d.woven(), this.threads(), steps), { id: key.slice(FRONT_PREFIX.length), ...f })) continue;
      f.passi_fatti++;
      advanced ||= !own.includes(key);
      completed ||= f.passi_fatti >= f.passi_totali;
    }
    if (keys.size) this.d.fronts(fronts);
    const pn = this.prepNow();
    if (!pn) return { chapter: false, completed, advanced, turned };
    const to = plan.scena_preparata.trim().toLowerCase();
    const next = pn.prep.scene.find((s) => s.id === to);
    this.d.where({ version: pn.row.version, id: (next ?? pn.scene).id, off: next ? 0 : to.startsWith("fuori") ? this.offPlan() + 1 : this.offPlan(), ticked: advanced ? turnId : last });
    return { chapter: !!next && next.capitolo !== pn.scene.capitolo, completed, advanced, turned };
  }

  /** After a turn: is it time to think again? */
  upkeep(moved: ReturnType<Director["apply"]>, silence: number) {
    const plan = this.planRow();
    if (!plan) return;
    this.queue(moved, silence, plan);
    this.queueAgendas();
  }
  private queue(moved: ReturnType<Director["apply"]>, silence: number, plan: PlanRow) {
    if (moved.completed) this.queuePlan("front");
    else if (moved.chapter) this.queuePlan("chapter");
    else if (moved.turned === "climax" || (moved.turned && this.turnsSince(plan.based_on_turn) >= PREP_MIN)) this.queuePlan("twist");
    else if (this.turnsSince(this.sql.exec<{ n: number }>("SELECT max(based_on_turn) AS n FROM master_plans").one().n) >= PLAN_EVERY) this.queuePlan("periodic");
    // A new plan brings its own preparation.
    if (this.meta("plan_trigger")) return;
    const pn = this.prepNow();
    if (!pn) return this.queuePrep("scene_finite", true);
    const outOfScenes = pn.prep.scene.at(-1)!.id === pn.scene.id || pn.scene.uscite.every((u) => u.verso === "capitolo_successivo" || u.verso === "fine");
    const w = this.d.woven();
    // The main thread has come to its end: the next one is born from it. None yet: an adventure of before.
    const over = spun(this.threads(), w) || ending(this.threads(), w);
    if (over || !this.threads().length) this.queuePrep("filone", over && (w.steps?.at(-1)?.turn ?? 0) > pn.row.based_on_turn);
    if (adrift(this.d.drift())) this.queuePrep("aggancio");
    else if (this.offPlan() >= 2) this.queuePrep("fuori_piano");
    else if (outOfScenes) this.queuePrep("scene_finite");
    else if (silence > SESSION_GAP_MS) this.queuePrep("nuova_sessione");
    else if (moved.advanced) this.queuePrep("fronte");
    else if (this.turnsSince(pn.row.based_on_turn) >= PREP_EVERY) this.queuePrep("periodico");
  }

  /** Who has an agenda, and the thread each serves. A story of before: the few words its preparation had for them. */
  movers(): Mover[] {
    const now = agendaMovers(this.d.agendas(), this.weave());
    return now.length ? now : moversOf(this.prepNow()?.prep.agende);
  }

  // ---------- the agendas (agendas.ts) ----------

  weave = () => ({ threads: this.threads(), w: this.d.woven() });
  private beats = () => (this.prepNow()?.prep.filoni ?? []).flatMap((t) => t.tappe.map((b) => `${t.id}${b.id} ${b.cosa.slice(0, 50)}`));
  /** They serve the threads: without, or while new ones are being written, they wait. */
  private agendasDue(): boolean {
    const beats = this.beats();
    if (!beats.length || this.d.clock() === null) return false;
    // New threads are on their way: but at a fast table there is always something on its way.
    const written = Math.max(0, ...Object.values(this.d.agendas()).map((p) => p.agenda?.turno ?? 0));
    if ((this.meta("prep_pending") || this.meta("plan_trigger")) && this.lastDone() - written < AGENDA.every + AGENDA.retry) return false;
    const seen = new Set(JSON.parse(this.meta("agendas_beats") ?? "[]") as string[]);
    const tried = this.meta("agendas_tried");
    return agendasDue(this.d.agendas(), [], this.lastDone(), true, tried === null ? {} : { trama: Number(tried) }, beats.some((b) => !seen.has(b))).length > 0;
  }
  queueAgendas() {
    if (this.agendasDue()) this.d.enqueue("pk_agendas", {});
  }
  /** In the background. When it fails the agendas of before stay, and some turns later it is tried again. */
  async runAgendas(): Promise<void> {
    if (!this.agendasDue()) return;
    const turn = this.lastDone();
    this.setMeta("agendas_tried", String(turn));
    try {
      const beats = this.beats();
      const text = await this.d.llm("pk_agendas", AGENDAS.version, AGENDAS.text, await this.agendaContext(turn), { maxTokens: AGENDA.maxTokens, temperature: AGENDA.temperature, json: true, turnId: null });
      let raw: unknown;
      try {
        raw = extractJson(text);
      } catch {
        raw = repairTruncatedJson(text);
      }
      this.d.tx(() => {
        // Undone in the meantime, or told again: they know what has not happened.
        if (!this.stillThere(turn, null)) return;
        const at = stamp(this.d.clock() ?? 0), all = this.d.agendas();
        const next = agendasToWorld(withDeadlines(raw, at), "trama", all, [], turn, at, this.d.called, this.weave());
        if (!Object.values(next).some((p) => p?.agenda)) throw new Error("nessuna agenda leggibile");
        this.d.agendas(changed(all, next));
        this.setMeta("agendas_beats", JSON.stringify(beats));
        this.setMeta("agendas_error", null);
      });
    } catch (err) {
      this.setMeta("agendas_error", String(err instanceof Error ? err.message : err).slice(0, 400));
    }
  }
  private async agendaContext(turn: number): Promise<string> {
    const plan = this.planRow();
    const m = wholePast(this.sql, { turning: MOVERS.turning, facts: MOVERS.facts, most: 80, chapters: MOVERS.chapters, relations: MOVERS.relations });
    const script = this.filed() ? this.script() : "";
    const whole = !!script && estimateTokens(script) + script.split("\n").length <= AGENDA.scenario;
    // Of a longer one, the pages about who may move.
    const who = [...(this.prepNow()?.scene.png.map((p) => p.nome) ?? []), ...this.movers().map((x) => x.name), ...(this.scenario()?.persone.map((p) => p.nome) ?? [])];
    return render([
      block("scenario", firstLines(renderScenario(this.scenario()!), MOVERS.scenario)),
      block("testo_scenario", whole ? script : ""),
      block("archivio", script && !whole ? await this.archive.read([...new Set(who.slice(0, 12).flatMap((n) => this.archive.titled(n, 2)))], [], MOVERS.pages) : ""),
      block("indicazioni", this.d.notes()),
      block("allenatori", (await this.d.trainers()).names.join(", ")),
      block("riassunto", firstLines(m.synopsis.split("\n"), WIDE.summary)),
      block("episodi", m.chapters),
      block("svolte", m.turning),
      block("fatti", m.facts),
      block("persone", lastLines(Object.entries(this.d.people()).map(([n, c]) => `- ${n}: ${c}`), MOVERS.people)),
      block("relazioni", m.relations),
      block("atteggiamenti", this.d.stances().join("\n")),
      block("fronti", renderFronts(this.d.fronts())),
      block("lungo_termine", plan ? firstLines(planMarkdown(JSON.parse(plan.plan_json) as Record<string, unknown>, null, plan).split("\n"), MOVERS.longTerm) : ""),
      block("filoni", threadsForPrep(this.threads(), this.d.woven(), this.d.stage()).join("\n")),
      block("missioni", this.d.errands().join("\n")),
      block("agende_precedenti", firstLines(agendasText(this.d.agendas(), turn, { weave: this.weave() }).split("\n"), MOVERS.previous)),
      block("dove_sono", this.d.place()),
      block("recenti", lastLines(this.d.recent(), MOVERS.recent)),
      block("orologio", `Adesso: ${sayStamp(stamp(this.d.clock() ?? 0))}.`),
    ]);
  }

  // ---------- what a turn gets ----------

  /** `named`: what is being said and done now, for who is only talked about. */
  forTurn(names: string[], named: string[] = []) {
    const s = this.scenario();
    const plan = this.plan();
    const pn = this.prepNow();
    return [
      block("scenario", s ? firstLines(renderChapter(s, pn?.scene.capitolo ?? 0), TURN.scenario) : ""),
      block("lungo_termine", plan ? firstLines(renderLongTermForTurn(plan, names, this.movers().map((m) => m.name)).split("\n"), TURN.longTerm) : ""),
      block("fronti", firstLines(renderFronts(this.d.fronts()).split("\n"), TURN.fronts)),
      block("preparazione", pn ? firstLines(renderPrepForTurn(pn.prep, pn.scene, { wide: true, woven: this.d.woven() }).split("\n"), TURN.prep) : ""),
      block("piani_png", firstLines(agendasText(this.d.agendas(), this.lastDone(), { present: names, named, weave: this.weave() }).split("\n"), TURN.agendas)),
      block("agganci", firstLines(hooksForTurn(this.d.drift(), (x) => threadOfText(x, this.threads())), TURN.hooks)),
    ];
  }

  /** The cards of the script this moment is about. */
  async cards(w: Omit<Wanted, "scene">): Promise<{ text: string; cards: Card[] }> {
    if (!this.filed()) return { text: "", cards: [] };
    return this.archive.forTurn({ ...w, scene: this.prepNow()?.scene.sezioni ?? [] }, TURN.archive);
  }
  hiddenIn = (cards: Card[]) => cards.flatMap((c) => secretsIn(c.text));

  /** What an answer must not give away: the truth of the adventure and what the scenes from here on still hide. */
  hidden(): string[] {
    const s = this.scenario();
    const pn = this.prepNow();
    const at = pn ? pn.prep.scene.findIndex((x) => x.id === pn.scene.id) : 0;
    return [...(s?.verita.split(/(?<=[.!?])\s+/) ?? []), ...(s?.persone.map((p) => p.nasconde) ?? []), ...(s?.luoghi.map((l) => l.segreto) ?? []), ...(pn?.prep.scene.slice(Math.max(0, at)).flatMap((x) => x.segreti) ?? [])].filter((x) => x.length > 12);
  }

  /** How it begins. The narrator reads it too: never a prepared scene, which holds secrets. */
  openingText(): string {
    const o = this.scenario()!.inizio;
    return [o.luogo, o.momento, o.situazione, o.gancio].filter(Boolean).join(". ");
  }

  // ---------- the admin ----------

  requestPrep(notes: string | null) {
    if (!this.prepNow()) throw new Error("bad_request: prima avvia la storia");
    if (this.meta("prep_pending") || this.meta("plan_trigger")) throw new Error("bad_request: una preparazione è già in corso");
    this.setMeta("prep_notes", notes?.trim().slice(0, 2_000) || null);
    this.queuePrep("admin", true);
  }
  /** What becomes of something missed was decided by hand: the next scenes follow at once. */
  hookDecided() {
    this.queuePrep("aggancio", true);
  }
  requestPlan() {
    if (!this.planRow()) throw new Error("bad_request: prima avvia la storia");
    this.queuePlan("admin");
  }
  /** The admin's own words on the plan were saved: its clocks follow. */
  planSaved() {
    this.syncFronts();
  }
  planError = () => this.meta("plan_error");
  agendasError = () => this.meta("agendas_error");
}

/** An answer cut short by its limit is repaired as JSON, and would leave the adventure without its end. */
const unfinished = (s: Scenario) => (s.capitoli.length < 2 ? "servono almeno 2 capitoli" : !s.persone.length || !s.finale ? "è incompleta: mancano le persone o il finale. Usa frasi più brevi" : null);

const chapterLines = (c: Scenario["capitoli"][number], n: number) => [
  `Capitolo ${n + 1}. ${c.titolo}${c.luogo ? ` (${c.luogo})` : ""}`,
  c.cosa_succede,
  list("Situazioni", c.situazioni), list("Indizi", c.indizi), list("Incontri", c.incontri),
  c.passaggio ? `Si passa oltre quando: ${c.passaggio}` : "",
];
const person = (p: Scenario["persone"][number]) => `Persona: ${p.nome}, ${p.ruolo}. Vuole: ${p.vuole}. Nasconde: ${p.nasconde}. Voce: ${p.voce}${p.mai_resa ? ". Non si arrende mai in una lotta" : ""}`;
const place = (l: Scenario["luoghi"][number]) => `Luogo: ${l.nome} (${l.tipo}). ${l.cosa_c_e} Segreto: ${l.segreto}`;

/** The whole scenario, line by line, the most important first. */
export function renderScenario(s: Scenario): string[] {
  return [
    `${s.titolo}. ${s.premessa}`,
    s.verita ? `La verità: ${s.verita}` : "",
    ...s.capitoli.flatMap(chapterLines),
    s.finale ? `Finale: ${s.finale}` : "",
    ...s.gruppi.map((g) => `Gruppo: ${g.nome}. Vuole: ${g.vuole}. Come agisce: ${g.come}`),
    ...s.persone.map(person), ...s.luoghi.map(place),
    ...s.palestre.map((g) => `Palestra: ${g.luogo}, ${g.capo}, tipo ${g.tipo}${g.medaglia ? `, ${g.medaglia}` : ""}. ${g.prova}`),
    ...s.sorprese.map((x) => `Sorpresa possibile: ${x}`),
  ].filter(Boolean);
}

/** What a turn needs of it: the chapter under way, what comes after in a line, people and places while they fit. */
export function renderChapter(s: Scenario, at: number): string[] {
  const c = s.capitoli[at] ?? s.capitoli[0];
  const next = s.capitoli[at + 1];
  return [
    `${s.titolo}. ${s.premessa}`,
    ...(c ? chapterLines(c, at) : []),
    next ? `Capitolo dopo: ${next.titolo}.` : "",
    ...s.luoghi.map(place), ...s.persone.map(person),
  ].filter(Boolean);
}
export type ScenarioInput = z.input<typeof ScenarioSchema>;
