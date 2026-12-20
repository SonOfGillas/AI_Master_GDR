import { DurableObject } from "cloudflare:workers";

import { d100Check, DIFFICULTY_IT, LEVEL_IT, luckOptions, type Difficulty } from "../dice/d100";
import { DiceError, isDiceExpression, rollDice } from "../dice/expr";
import { cryptoRng, type Rng } from "../dice/rng";
import { getMeta, migrate, setMeta } from "../db/migrate";
import { MATCH_MIGRATIONS } from "../db/migrations";
import { campaignStub, type Env } from "../env";
import { renderSheet, sheetView } from "../sheets/render";
import { CHECK_MODIFIERS, luckStateKey, rollKind, rollOptions, type RollKind } from "../sheets/options";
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
};

export type MessageRow = {
  id: number;
  turn_id: number | null;
  role: string;
  character_id: string | null;
  display_name: string | null;
  content: string;
  created_at: string;
};

const DIFFICULTY_WORDS: Record<string, Difficulty> = {
  difficile: "hard", hard: "hard", estrema: "extreme", estremo: "extreme", extreme: "extreme",
};

export interface MatchInfo {
  match_id: string;
  campaign_id: string;
  title: string;
  scenario_id: string | null;
  plan_mode: string;
  created_at: string;
}

/**
 * One match (= one chat). Physical isolation (plan 3): the MatchDO stores exactly one campaign_id
 * at init and only ever talks to that CampaignDO. No method accepts a campaign id from outside.
 */
export class MatchDO extends DurableObject<Env> {
  private sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    ctx.blockConcurrencyWhile(async () => {
      migrate(ctx.storage, MATCH_MIGRATIONS);
    });
  }

  init(matchId: string, campaignId: string, title: string, scenarioId: string | null): MatchInfo {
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
        if (scenarioId) setMeta(this.sql, "scenario_id", scenarioId);
        setMeta(this.sql, "plan_mode", "off");
        // Stable per match so the HF router keeps the same provider and prefix cache (plan 3).
        setMeta(this.sql, "hf_session_id", crypto.randomUUID());
        setMeta(this.sql, "created_at", new Date().toISOString());
      });
    }
    return this.info();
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
      plan_mode: getMeta(this.sql, "plan_mode") ?? "off",
      created_at: getMeta(this.sql, "created_at") ?? "",
    };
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

  // ======================= seats (7.6) =======================

  /** Characters playable in this match (its scenario's plus the campaign-wide ones) and who holds each. */
  async seats(keyHash: string | null) {
    const scenarioId = getMeta(this.sql, "scenario_id");
    const characters = await this.campaign().listCharacters({ scenario_id: scenarioId });
    const seats = new Map(this.sql.exec<SeatRow>("SELECT * FROM seats").toArray().map((r) => [r.character_id, r]));
    return {
      characters: characters.map((c) => {
        const seat = seats.get(c.id);
        return {
          id: c.id, name: c.name, concept: c.concept, color: c.color, verified: !!c.verified_at,
          seat: seat ? { display_name: seat.display_name, claimed_at: seat.claimed_at, mine: seat.player_key_hash === keyHash } : null,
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
    const c = await this.playable(characterId);
    const t = now();
    this.ctx.storage.transactionSync(() => {
      const holder = this.sql.exec<SeatRow>("SELECT * FROM seats WHERE character_id = ?", characterId).toArray()[0];
      if (holder && holder.player_key_hash !== keyHash) throw new Error(`seat_taken: ${c.name} è già di ${holder.display_name}`);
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
      if (!holder) this.systemMessage(`${displayName} gioca ${c.name}.`, c.id);
    });
    return this.seats(keyHash);
  }

  /** The player frees their own seat; the admin (keyHash null) frees any. */
  release(characterId: string, keyHash: string | null) {
    const seat = this.sql.exec<SeatRow>("SELECT * FROM seats WHERE character_id = ?", characterId).toArray()[0];
    if (!seat) return { released: false };
    if (keyHash !== null && seat.player_key_hash !== keyHash) throw new Error("forbidden: puoi liberare solo il tuo posto");
    this.sql.exec("DELETE FROM seats WHERE character_id = ?", characterId);
    this.settlePending(characterId); // a roll left waiting keeps its result
    this.systemMessage(`${seat.display_name} lascia il personaggio.`, characterId);
    return { released: true };
  }

  // ======================= messages and /roll =======================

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
  postMessage(keyHash: string, content: string): Promise<{ messages: MessageRow[] }> {
    // Checks synchronously: an async method that throws before its first await is reported by
    // workerd as an unhandled rejection.
    const seat = this.seatOf(keyHash);
    if (!seat) throw new Error("character_required: scegli un personaggio prima di scrivere");
    return this.postSeated(seat, content);
  }

  private async postSeated(seat: SeatRow, content: string): Promise<{ messages: MessageRow[] }> {
    this.sql.exec("UPDATE seats SET last_seen_at = ? WHERE character_id = ?", now(), seat.character_id);
    const text = content.trim();
    const roll = /^\/(?:roll|tira)\b\s*(.*)$/is.exec(text);
    if (roll) return { messages: [await this.roll(seat, roll[1]!.trim())] };
    const c = await this.playable(seat.character_id);
    const created = now();
    const id = this.sql
      .exec<{ id: number }>(
        "INSERT INTO messages (role, character_id, display_name, content, created_at) VALUES ('player', ?, ?, ?, ?) RETURNING id",
        c.id, c.name, text, created,
      )
      .one().id;
    return { messages: [{ id, turn_id: null, role: "player", character_id: c.id, display_name: c.name, content: text, created_at: created }] };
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
        text = `Tiro di ${c.name}${note ? `, ${note}` : ""}: ${r.resolved} = ${r.total}`;
        row = { label: note || args, expression: r.expression, resolved: r.resolved, dice: r.dice, total: r.total, comparison: null, target: null, outcome: "none", level: null };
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
    return { ...msg, roll: this.rollInfo(this.rollRow(rollId)!) };
  }

  /**
   * A skill not on the sheet (or named in Italian): the approved catalogue gives its English name, which
   * may be on the sheet, or its base value ("DEX/2" is computed on the sheet).
   */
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

  /**
   * Messages after `after`, each with its roll if it has one, and the rolls whose state changed after
   * `rollsRev` (a choice made on an older message: polling only fetches new messages).
   */
  messages(after: number, limit = 100, rollsRev = 0): { messages: (MessageRow & { roll?: RollInfo })[]; rolls: RollInfo[]; rolls_rev: number } {
    const rows = this.sql
      .exec<MessageRow>(
        "SELECT id, turn_id, role, character_id, display_name, content, created_at FROM messages WHERE id > ? AND hidden = 0 ORDER BY id LIMIT ?",
        after, Math.min(Math.max(limit, 1), 500),
      )
      .toArray();
    const byMessage = new Map<number, RollInfo>();
    if (rows.length) {
      for (const r of this.sql.exec<RollRow>("SELECT * FROM rolls WHERE message_id BETWEEN ? AND ?", rows[0]!.id, rows.at(-1)!.id)) {
        byMessage.set(r.message_id!, this.rollInfo(r));
      }
    }
    const changed = this.sql.exec<RollRow>("SELECT * FROM rolls WHERE rev > ? ORDER BY rev", rollsRev).toArray();
    return {
      messages: rows.map((m) => (byMessage.has(m.id) ? { ...m, roll: byMessage.get(m.id)! } : m)),
      rolls: changed.map((r) => this.rollInfo(r)),
      rolls_rev: this.sql.exec<{ v: number }>("SELECT coalesce(max(rev), 0) AS v FROM rolls").one().v,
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
  private async catalogTable(name: string): Promise<RollableTable | null> {
    const cat = (await this.campaign().approvedRollables()) as unknown as RollableCatalog | null;
    return cat?.tabelle?.find((x) => [x.nome_it, x.nome].some((n) => n?.toLowerCase() === name)) ?? null;
  }

  /** What the transcript shows of a roll: the dice, the result and, while it waits, the choices. */
  private rollInfo(r: RollRow): RollInfo {
    const opts = r.options_json ? (JSON.parse(r.options_json) as RollOptionsJson) : null;
    const dice = JSON.parse(r.dice_json) as { tens?: number[]; units?: number; net?: number; meaning?: string | null; duration?: RollInfo["duration"] };
    return {
      id: r.id, message_id: r.message_id, character_id: r.character_id, label: r.label, kind: r.kind ?? "dice",
      total: r.total, target: r.target, level: r.outcome_level, outcome: r.outcome, status: r.status,
      tens: dice.tens ?? null, units: dice.units ?? null, net: dice.net ?? 0,
      difficulty: opts?.difficulty ?? null, resolved: r.resolved_expression,
      luck_spent: r.luck_spent, pushed_from: r.pushed_from, push_reason: r.push_reason, push_warning: r.push_warning,
      meaning: dice.meaning ?? null, duration: dice.duration ?? null,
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

  private async decideChecked(seat: SeatRow, r: RollRow, opts: RollOptionsJson, d: RollDecision) {
    const c = await this.playable(r.character_id!);
    const out: (MessageRow & { roll?: RollInfo })[] = [];
    if (d.choice === "accept") {
      this.sql.exec("UPDATE rolls SET status = 'final', rev = ? WHERE id = ?", this.nextRev(), r.id);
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
    } else if (d.choice === "push") {
      // Phase 4: the Master writes the warning (what failing will cost). Until then a general one.
      const warning = "Se il tiro forzato fallisce, il Master ha mano libera: ferite, perdita di Sanità, oggetti perduti, cattura, o l'obiettivo raggiunto a caro prezzo. Non potrai spendere Fortuna su questo tiro.";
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
      this.systemMessage(`${c.name}: ${label} ${String(prev)} → ${String(next)} (${reason})`, c.id);
    });
    return this.characterView(characterId, null);
  }
}
