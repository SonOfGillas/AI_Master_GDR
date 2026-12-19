import { DurableObject } from "cloudflare:workers";

import { d100Check, DIFFICULTY_IT, LEVEL_IT, type Difficulty } from "../dice/d100";
import { DiceError, isDiceExpression, rollDice } from "../dice/expr";
import { cryptoRng, type Rng } from "../dice/rng";
import { getMeta, migrate, setMeta } from "../db/migrate";
import { MATCH_MIGRATIONS } from "../db/migrations";
import { campaignStub, type Env } from "../env";
import { renderSheet } from "../sheets/render";
import { CHECK_MODIFIERS, rollOptions } from "../sheets/options";
import { baseSkills, baseValue, findCatalogSkill, skillOnSheet, type RollableCatalog } from "../sheets/rollables";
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
  private async roll(seat: SeatRow, args: string): Promise<MessageRow> {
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
    try {
      if (isDiceExpression(args, { allowSuccessCount: t.dice_system === "pool" })) {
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
          label: found.label, expression: `1d100 <= @${found.ref}`, resolved: r.resolved, dice: { tens: r.tens, units: r.units },
          total: r.roll, comparison: "<=", target: found.value, outcome: r.success ? "success" : "failure", level: r.level,
        };
      } else {
        throw new DiceError(`Non capisco «${args}»: scrivi un'espressione come 1d20+@abilita.furtivita`, "syntax");
      }
    } catch (err) {
      if (err instanceof DiceError) throw new Error(`bad_request: ${err.message}`);
      throw err;
    }
    const msg = this.systemMessage(text, c.id, seat.display_name);
    this.sql.exec(
      `INSERT INTO rolls (turn_id, check_id, character_id, label, expression, resolved_expression, dice_json, total, comparison, target, outcome, outcome_level, message_id, created_at)
       VALUES (NULL, 'roll', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      c.id, row.label, row.expression, row.resolved, JSON.stringify(row.dice), row.total, row.comparison, row.target, row.outcome, row.level, msg.id, msg.created_at,
    );
    return msg;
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

  messages(after: number, limit = 100): { messages: MessageRow[] } {
    return {
      messages: this.sql
        .exec<MessageRow>(
          "SELECT id, turn_id, role, character_id, display_name, content, created_at FROM messages WHERE id > ? AND hidden = 0 ORDER BY id LIMIT ?",
          after, Math.min(Math.max(limit, 1), 500),
        )
        .toArray(),
    };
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
      roll_options: rollOptions(c.template, c.data, state, cat),
      check_modifiers: c.template.dice_system === "d100_levels" ? CHECK_MODIFIERS : [],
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
