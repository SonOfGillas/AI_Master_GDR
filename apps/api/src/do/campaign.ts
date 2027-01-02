import { withGrowth } from "../match/growth";
import { DurableObject } from "cloudflare:workers";

import { newId, sha256Hex } from "../auth";
import { getMeta, migrate, setMeta } from "../db/migrate";
import { CAMPAIGN_MIGRATIONS } from "../db/migrations";
import { embedderFor, llmConfig, type Env } from "../env";
import { asGame, DEFAULT_GAME, type GameId } from "../games";
import { PokeroleData, type Doubt, type Kind, type MoveEntry, type PkImage } from "../games/pokerole/data";
import { shown } from "../games/pokerole/outside";
import { PokeroleAdventures, type Adventure, type PremadeInput } from "../games/pokerole/adventures";
import type { PokeroleSettings, Rank } from "../games/pokerole/settings";
import { around, PokerolePeople, type Around, type Face, type Known, type Person, type Sprite } from "../games/pokerole/people";
import { JobQueue, type Slice } from "../jobs/queue";
import { chat, extractJson, type ChatMessage, type UsageRecord } from "../llm/client";
import { BUDGET, WIDE_BUDGET, RULES_MIN_COSINE, block, fit, relevantGlossary, render, type Block } from "../context/budget";
import {
  CHAPTER_EXTRACT_V1, CONVERSION_V1, DIGEST_MAP_V1, DIGEST_REDUCE_V2, DIGEST_SHORTEN_V2, EXCERPT_V1, MASTER_V4,
  ROLLABLES_V3, SHEET_EXTRACT_V1, SHEET_TEMPLATE_V3, TEMPLATE_SCHEMA_EXAMPLE, type Prompt,
} from "../prompts";
import { checkSheet, type ExtractionReport } from "../sheets/checks";
import { baseSkills, baseSkillsLine, normalizeRollables, type RollableCatalog } from "../sheets/rollables";
import { renderSheet } from "../sheets/render";
import { initialState, parseTemplate, sheetIdentity, type SheetData, type SheetTemplate } from "../sheets/template";
import { bridgeQuery, ftsQuery, rrf, vectorRank, type GlossaryEntry } from "../retrieval/search";
import { quantize, toBlob } from "../retrieval/vectors";
import { estimateTokens, indexText, type Lang } from "../text/normalize";
import { digestFor, NARRATIVE_QUERY, offPhase, type RulesPhase } from "../match/turn";
import { buildCharacter, parseCreationRules, startDraft, type Choices, type CreationRules, type Draft, type Method } from "../sheets/creation";
import { cryptoRng, type Rng } from "../dice/rng";

export interface CampaignInfo {
  campaign_id: string;
  title: string;
  created_at: string;
  schema_version: number;
  play_lang: Lang;
  game: GameId;
  /** The choices made when the campaign was created; null for a game that has none. */
  game_settings: Record<string, unknown> | null;
}

export type CharacterRow = {
  id: string;
  name: string;
  concept: string | null;
  color: string | null;
  scenario_id: string | null;
  origin: "pregen" | "custom" | "sequel";
  sheet_version: number | null;
  copied_from: string | null;
  source_name: string | null;
  source_sha256: string | null;
  created_at: string;
  archived: number;
  owner_hash?: string | null;
};

export interface PlayCharacter {
  id: string;
  name: string;
  concept: string | null;
  color: string | null;
  scenario_id: string | null;
  template: SheetTemplate;
  data: SheetData;
  verified: boolean;
  /** Custom characters: the player who made it. Nobody else takes its seat. */
  owner_hash: string | null;
}

/** Character colours for the chat, assigned in order of import. */
const COLORS = ["#c0392b", "#2471a3", "#1e8449", "#b9770e", "#7d3c98", "#117a65", "#a04000", "#2e4053", "#b03a2e", "#1f618d"];

/** Short content hash for a sheet version (identity, not security). */
function fnv(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, "0");
}

export interface PageSource {
  doc_id: string;
  page_from: number;
  page_to: number;
}

export interface ImportInput {
  source_text: string;
  form_fields?: Record<string, string>;
  scenario_id?: string | null;
  source_name?: string | null;
  origin?: "pregen" | "custom";
}

export type DocKind = "rules" | "scenario" | "sheet" | "other";

export type DocumentRow = {
  id: string;
  kind: DocKind;
  title: string;
  source_name: string | null;
  pages: number | null;
  sha256: string;
  lang: Lang;
  active: number;
  created_at: string;
};

export interface ChunkIn {
  ord: number;
  heading_path: string;
  page_from: number | null;
  page_to: number | null;
  text: string;
}

export interface SearchResult {
  id: number;
  score: number;
  vector_rank: number | null;
  vector_score: number | null;
  lexical_rank: number | null;
  heading_path: string;
  page_from: number | null;
  page_to: number | null;
  doc_title: string;
  tokens: number;
  text: string;
}

export type ScenarioRow = {
  id: string;
  title: string;
  doc_id: string | null;
  page_from: number | null;
  page_to: number | null;
  lang: Lang;
  summary: string | null;
  created_at: string;
  archived: number;
  rules_edition: string | null;
};

export type ScenarioVersionRow = {
  scenario_id: string;
  version: number;
  content_sha256: string;
  expected_sections: number;
  full_tokens: number | null;
  complete_at: string | null;
  narrator_excerpt: string | null;
  excerpt_approved_at: string | null;
  created_at: string;
};

export type SectionRow = {
  id: number;
  ord: number;
  chapter: string;
  heading_path: string;
  page_from: number | null;
  page_to: number | null;
  text: string;
  tokens: number;
};

export type ChapterRow = {
  scenario_id: string;
  version: number;
  ord: number;
  title: string;
  page_from: number | null;
  page_to: number | null;
  tokens: number;
  index_text: string | null;
  source_hash: string | null;
  extracted_at: string | null;
  approved_at: string | null;
};

export type ReferenceRow = {
  id: number;
  chapter_ord: number;
  kind: string;
  name: string;
  page: number | null;
  text: string;
  tokens: number;
};

const REFERENCE_KINDS = new Set(["npc", "place", "clue", "secret", "item", "other"]);

/** Same rule as the CLI (tools/ingest): sha256 of "<heading_path>\n<text>". */
const sectionSha = (heading: string, text: string) => sha256Hex(`${heading}\n${text}`);

const now = () => new Date().toISOString();
const CHAPTER_SEP = " › ";
/** 16.7: the rules digest targets 1,600 tokens (doubled from 800 by Riccardo); past 1,800 (estimate) it is shortened once. */
const DIGEST_MAX_TOKENS = 1_800;
/** A chapter larger than this is digested in parts (DeepSeek context is large, but cost and latency are not). */
const MAP_PART_CHARS = 160_000;
/** DO SQLite limits a value to 2 MB. */
const MAX_IMAGE_BYTES = 1_900_000;
export type ImageKind = "player" | "keeper" | "illustration";
/** How the image is used at the table: a document to hand over, a map or plan, travel material. */
export type ImageCategory = "handout" | "map" | "prop";

const chaptersText = (ords: number[]): string | null => (ords.length ? `,${[...new Set(ords)].sort((a, b) => a - b).join(",")},` : null);

/** API shape of an image row: chapters as a list (null = whole campaign). */
function publicImage(row: Record<string, unknown>) {
  const raw = row.chapters as string | null;
  return { ...row, chapters: raw ? raw.split(",").filter(Boolean).map(Number) : null };
}

/**
 * One game: documents, rules index, digest, scenarios (16.1, 16.7), glossary (16.5), settings.
 */
export class CampaignDO extends DurableObject<Env> {
  private sql: SqlStorage;
  private jobs: JobQueue;
  private pk: PokeroleData;
  private people: PokerolePeople;
  private adventures: PokeroleAdventures;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.pk = new PokeroleData(this.sql, (f) => ctx.storage.transactionSync(f));
    this.people = new PokerolePeople(this.sql, (f) => ctx.storage.transactionSync(f));
    this.adventures = new PokeroleAdventures(this.sql, this.pk, (key) => this.people.face(key));
    ctx.blockConcurrencyWhile(async () => {
      migrate(ctx.storage, CAMPAIGN_MIGRATIONS);
    });
    const sliceMs = env.JOB_SLICE_MS !== undefined ? Number(env.JOB_SLICE_MS) : undefined;
    this.jobs = new JobQueue(
      ctx.storage,
      {
        digest_rules: (p, _job, slice) => this.runDigest(p as { doc_ids: string[] }, slice),
        scenario_prepare: (p, _job, slice) => this.runScenarioPrepare(p as { scenario_id: string; version: number }, slice),
        scenario_conversion: (p) => this.runConversion(p as { scenario_id: string }),
        rollables: (p) => this.runRollables(p as { sources: PageSource[] }),
        embed_missing: () => this.embedMissing(),
      },
      sliceMs,
    );
  }

  async alarm(): Promise<void> {
    await this.jobs.runDue();
  }

  // ======================= identity & settings =======================

  init(campaignId: string, title: string, game: GameId = DEFAULT_GAME, gameSettings: Record<string, unknown> | null = null): CampaignInfo {
    const existing = getMeta(this.sql, "campaign_id");
    if (existing && existing !== campaignId) throw new Error("CampaignDO already bound to another campaign");
    if (!existing) {
      this.ctx.storage.transactionSync(() => {
        setMeta(this.sql, "campaign_id", campaignId);
        setMeta(this.sql, "title", title);
        setMeta(this.sql, "created_at", now());
        setMeta(this.sql, "game", game);
        if (gameSettings) this.setSetting("game_settings", gameSettings);
      });
    }
    return this.info();
  }

  info(): CampaignInfo {
    const id = getMeta(this.sql, "campaign_id");
    if (!id) throw new Error("CampaignDO not initialized");
    return {
      campaign_id: id,
      title: getMeta(this.sql, "title") ?? "",
      created_at: getMeta(this.sql, "created_at") ?? "",
      schema_version: Number(getMeta(this.sql, "schema_version") ?? 0),
      play_lang: this.playLang(),
      game: asGame(getMeta(this.sql, "game")),
      game_settings: this.setting<Record<string, unknown> | null>("game_settings", null),
    };
  }

  private setting<T>(key: string, fallback: T): T {
    const row = this.sql.exec<{ value_json: string }>("SELECT value_json FROM settings WHERE key = ?", key).toArray()[0];
    return row ? (JSON.parse(row.value_json) as T) : fallback;
  }

  private playLang(): Lang {
    return this.setting<Lang>("play_lang", "it");
  }

  private setSetting(key: string, value: unknown): void {
    this.sql.exec(
      "INSERT INTO settings (key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
      key, JSON.stringify(value),
    );
  }

  private logUsage(u: UsageRecord): void {
    this.sql.exec(
      `INSERT INTO usage_log (role, prompt_version, model, provider, prompt_tokens, completion_tokens, cached_tokens,
        reasoning_tokens, estimated_prompt_tokens, cost_usd, latency_ms, ok, error, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      u.role, u.prompt_version, u.model, u.provider, u.prompt_tokens, u.completion_tokens, u.cached_tokens,
      u.reasoning_tokens, u.estimated_prompt_tokens, u.cost_usd, u.latency_ms, u.ok ? 1 : 0, u.error, now(),
    );
  }

  private async llm(role: string, prompt: Prompt, user: string, maxTokens: number, json: boolean, temperature = 0.2): Promise<string> {
    const messages: ChatMessage[] = [
      { role: "system", content: prompt.text },
      { role: "user", content: user },
    ];
    const res = await chat(
      llmConfig(this.env),
      { role, promptVersion: prompt.version, messages, maxTokens, temperature, json },
      (u) => this.logUsage(u),
    );
    return res.text;
  }

  // ======================= documents & rules chunks =======================

  /** Idempotent on sha256: uploading the same PDF twice returns the existing document. */
  createDocument(input: {
    kind: DocKind;
    title: string;
    source_name: string | null;
    pages: number | null;
    sha256: string;
    lang: Lang;
  }): { document: DocumentRow; existing: boolean } {
    const found = this.sql.exec<DocumentRow>("SELECT * FROM documents WHERE sha256 = ?", input.sha256).toArray()[0];
    if (found) return { document: found, existing: true };
    const row: DocumentRow = { id: newId(), ...input, active: 1, created_at: now() };
    this.sql.exec(
      "INSERT INTO documents (id, kind, title, source_name, pages, sha256, lang, active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)",
      row.id, row.kind, row.title, row.source_name, row.pages, row.sha256, row.lang, row.created_at,
    );
    return { document: row, existing: false };
  }

  listDocuments() {
    return this.sql
      .exec(
        `SELECT d.*,
           (SELECT count(*) FROM rules_chunks r WHERE r.doc_id = d.id) AS chunks,
           (SELECT count(*) FROM rules_chunks r WHERE r.doc_id = d.id AND r.emb IS NOT NULL) AS embedded,
           (SELECT coalesce(sum(tokens), 0) FROM rules_chunks r WHERE r.doc_id = d.id) AS tokens
         FROM documents d ORDER BY d.created_at`,
      )
      .toArray();
  }

  private requireDoc(docId: string): DocumentRow {
    const doc = this.sql.exec<DocumentRow>("SELECT * FROM documents WHERE id = ?", docId).toArray()[0];
    if (!doc) throw new Error("not_found: documento");
    return doc;
  }

  chunkHashes(docId: string): string[] {
    this.requireDoc(docId);
    return this.sql
      .exec<{ sha256: string }>("SELECT sha256 FROM rules_chunks WHERE doc_id = ? ORDER BY ord", docId)
      .toArray()
      .map((r) => r.sha256);
  }

  /**
   * Adds a batch of rule chunks (plan 8.3: small batches, idempotent on sha256, resumable).
   * Embeddings are computed now; if Workers AI fails the chunks stay searchable by keywords and
   * an `embed_missing` job fills the gap later.
   */
  async addRuleChunks(docId: string, chunks: ChunkIn[]) {
    const doc = this.requireDoc(docId);
    if (doc.kind !== "rules" && doc.kind !== "other") throw new Error("bad_request: documento non di regole");
    const fresh: (ChunkIn & { sha: string; tokens: number })[] = [];
    for (const c of chunks) {
      const sha = await sha256Hex(`${docId}\n${c.heading_path}\n${c.text}`);
      const exists = this.sql.exec("SELECT 1 FROM rules_chunks WHERE sha256 = ?", sha).toArray().length;
      if (!exists) fresh.push({ ...c, sha, tokens: estimateTokens(c.text, doc.lang) });
    }
    let vectors: number[][] | null = null;
    let embedError: string | null = null;
    const embedder = embedderFor(this.env);
    if (fresh.length && embedder) {
      try {
        vectors = await embedder.embed(fresh.map((c) => `${c.heading_path}\n${c.text}`));
      } catch (err) {
        embedError = String(err instanceof Error ? err.message : err);
      }
    }
    this.ctx.storage.transactionSync(() => {
      fresh.forEach((c, i) => {
        const v = vectors?.[i];
        const q = v ? quantize(v) : null;
        const id = this.sql
          .exec<{ id: number }>(
            `INSERT INTO rules_chunks (doc_id, ord, heading_path, page_from, page_to, text, tokens, sha256, emb, emb_scale, emb_model)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
            docId, c.ord, c.heading_path, c.page_from, c.page_to, c.text, c.tokens, c.sha,
            q ? toBlob(q.q) : null, q ? q.scale : null, q ? embedder!.model : null,
          )
          .one().id;
        this.sql.exec(
          "INSERT INTO rules_fts (rowid, stems, heading_stems) VALUES (?, ?, ?)",
          id, indexText(c.text, doc.lang), indexText(c.heading_path, doc.lang),
        );
      });
    });
    if (fresh.length && (!vectors || embedError) && embedder) await this.jobs.enqueue("embed_missing", {}, 60_000);
    return { inserted: fresh.length, skipped: chunks.length - fresh.length, embedded: vectors ? fresh.length : 0, embed_error: embedError };
  }

  setDocumentActive(docId: string, active: boolean): DocumentRow {
    this.requireDoc(docId);
    this.sql.exec("UPDATE documents SET active = ? WHERE id = ?", active ? 1 : 0, docId);
    return this.requireDoc(docId);
  }

  /** Fills embeddings that failed at upload time (rules and scenario sections). */
  async embedMissing(): Promise<void> {
    const embedder = embedderFor(this.env);
    if (!embedder) return;
    for (const table of ["rules_chunks", "scenario_sections"] as const) {
      for (;;) {
        const rows = this.sql
          .exec<{ id: number; heading_path: string; text: string }>(
            `SELECT id, heading_path, text FROM ${table} WHERE emb IS NULL OR emb_model != ? LIMIT 20`,
            embedder.model,
          )
          .toArray();
        if (!rows.length) break;
        const vectors = await embedder.embed(rows.map((r) => `${r.heading_path}\n${r.text}`));
        this.ctx.storage.transactionSync(() => {
          rows.forEach((r, i) => {
            const q = quantize(vectors[i]!);
            this.sql.exec(`UPDATE ${table} SET emb = ?, emb_scale = ?, emb_model = ? WHERE id = ?`, toBlob(q.q), q.scale, embedder.model, r.id);
          });
        });
      }
    }
  }

  // ======================= glossary (16.5) =======================

  listGlossary(status?: string) {
    return status
      ? this.sql.exec("SELECT * FROM glossary WHERE status = ? ORDER BY term_play", status).toArray()
      : this.sql.exec("SELECT * FROM glossary ORDER BY status, term_play").toArray();
  }

  upsertGlossary(termPlay: string, termSource: string, status: "proposed" | "approved" | "rejected", note: string | null = null) {
    this.sql.exec(
      `INSERT INTO glossary (term_play, term_source, note, status, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(term_play, term_source) DO UPDATE SET status = excluded.status, note = coalesce(excluded.note, glossary.note)`,
      termPlay.trim(), termSource.trim(), note, status, now(),
    );
  }

  /** Proposals from the LLM never overwrite an admin decision. */
  private proposeGlossary(items: { it?: unknown; orig?: unknown }[]): void {
    for (const g of items) {
      const play = typeof g.it === "string" ? g.it.trim() : "";
      const source = typeof g.orig === "string" ? g.orig.trim() : "";
      if (!play || !source || play.length > 80 || source.length > 80) continue;
      this.sql.exec(
        "INSERT OR IGNORE INTO glossary (term_play, term_source, status, created_at) VALUES (?, ?, 'proposed', ?)",
        play, source, now(),
      );
    }
  }

  private searchGlossary(): GlossaryEntry[] {
    return this.sql
      .exec<GlossaryEntry>("SELECT term_play, term_source FROM glossary WHERE status IN ('approved','proposed')")
      .toArray();
  }

  // ======================= search =======================

  /**
   * Hybrid search (8.4): int8 cosine over all vectors + FTS5 per document language, the play-language
   * query bridged through the glossary when the source is in another language; fused with RRF.
   */
  async search(query: string, opts: { kind: "rules" | "scenario"; scenarioId?: string; k?: number; excludeIds?: number[] }) {
    const k = Math.min(Math.max(opts.k ?? 5, 1), 20);
    const embedder = embedderFor(this.env);
    const playLang = this.playLang();
    const glossary = this.searchGlossary();
    let queryVec: number[] | null = null;
    let warning: string | null = null;
    if (embedder) {
      try {
        queryVec = (await embedder.embed([query]))[0] ?? null;
      } catch (err) {
        warning = `Ricerca solo per parole chiave: embedding non disponibile (${String(err)})`;
      }
    } else warning = "Ricerca solo per parole chiave: nessun servizio di embedding configurato";

    let vectorHits: { id: number; score: number }[] = [];
    const lexicalIds: number[] = [];
    const bridged: Record<string, string> = {};

    if (opts.kind === "rules") {
      if (queryVec && embedder) {
        const rows = this.sql.exec<{ id: number; emb: ArrayBuffer }>(
          `SELECT r.id, r.emb FROM rules_chunks r JOIN documents d ON d.id = r.doc_id
            WHERE d.active = 1 AND r.emb IS NOT NULL AND r.emb_model = ?`,
          embedder.model,
        );
        vectorHits = vectorRank(rows, queryVec);
      }
      const langs = this.sql
        .exec<{ lang: Lang }>("SELECT DISTINCT lang FROM documents WHERE active = 1 AND kind IN ('rules','other')")
        .toArray()
        .map((r) => r.lang);
      for (const lang of langs) {
        const q = lang === playLang ? query : bridgeQuery(query, playLang, glossary);
        bridged[lang] = q;
        const match = ftsQuery(q, lang);
        if (!match) continue;
        for (const row of this.sql.exec<{ id: number }>(
          `SELECT r.id FROM rules_fts JOIN rules_chunks r ON r.id = rules_fts.rowid JOIN documents d ON d.id = r.doc_id
            WHERE rules_fts MATCH ? AND d.active = 1 AND d.lang = ? ORDER BY bm25(rules_fts, 1.0, 2.0) LIMIT 50`,
          match, lang,
        )) lexicalIds.push(row.id);
      }
    } else {
      const sc = opts.scenarioId ? this.latestScenarioVersion(opts.scenarioId) : null;
      if (!sc) throw new Error("not_found: scenario");
      const lang = sc.scenario.lang;
      if (queryVec && embedder) {
        const rows = this.sql.exec<{ id: number; emb: ArrayBuffer }>(
          `SELECT id, emb FROM scenario_sections WHERE scenario_id = ? AND version = ? AND emb IS NOT NULL AND emb_model = ?`,
          sc.scenario.id, sc.version.version, embedder.model,
        );
        vectorHits = vectorRank(rows, queryVec);
      }
      const q = lang === playLang ? query : bridgeQuery(query, playLang, glossary);
      bridged[lang] = q;
      const match = ftsQuery(q, lang);
      if (match) {
        for (const row of this.sql.exec<{ id: number }>(
          `SELECT s.id FROM scenario_fts JOIN scenario_sections s ON s.id = scenario_fts.rowid
            WHERE scenario_fts MATCH ? AND s.scenario_id = ? AND s.version = ? ORDER BY bm25(scenario_fts) LIMIT 50`,
          match, sc.scenario.id, sc.version.version,
        )) lexicalIds.push(row.id);
      }
    }

    const exclude = new Set(opts.excludeIds ?? []);
    const fused = rrf(
      vectorHits.filter((h) => !exclude.has(h.id)),
      lexicalIds.filter((id) => !exclude.has(id)),
    ).slice(0, k);
    const results: SearchResult[] = fused.map((h) => {
      const row =
        opts.kind === "rules"
          ? this.sql
              .exec<{ heading_path: string; page_from: number | null; page_to: number | null; doc_title: string; tokens: number; text: string }>(
                `SELECT r.heading_path, r.page_from, r.page_to, d.title AS doc_title, r.tokens, r.text
                   FROM rules_chunks r JOIN documents d ON d.id = r.doc_id WHERE r.id = ?`,
                h.id,
              )
              .one()
          : this.sql
              .exec<{ heading_path: string; page_from: number | null; page_to: number | null; doc_title: string; tokens: number; text: string }>(
                `SELECT s.heading_path, s.page_from, s.page_to, sc.title AS doc_title, s.tokens, s.text
                   FROM scenario_sections s JOIN scenarios sc ON sc.id = s.scenario_id WHERE s.id = ?`,
                h.id,
              )
              .one();
      return { ...h, ...row };
    });
    return { query, bridged, warning, results };
  }

  // ======================= scenarios (16.1, 16.7) =======================

  private latestScenarioVersion(scenarioId: string): { scenario: ScenarioRow; version: ScenarioVersionRow } | null {
    const scenario = this.sql.exec<ScenarioRow>("SELECT * FROM scenarios WHERE id = ?", scenarioId).toArray()[0];
    if (!scenario) return null;
    const version = this.sql
      .exec<ScenarioVersionRow>("SELECT * FROM scenario_versions WHERE scenario_id = ? ORDER BY version DESC LIMIT 1", scenarioId)
      .toArray()[0];
    return version ? { scenario, version } : null;
  }

  /**
   * Session preparation (Riccardo, 20/12/2026): the scenario read ahead from the current chapter, in the
   * original text with every section marked [§ord], up to `budget` tokens. Short scenarios go whole.
   */
  prepScenario(scenarioId: string, opts: { chapterOrd: number; budget: number }): {
    mode: "full" | "long"; title: string; blocks: Block[]; chapters: { ord: number; title: string }[]; sections: number[]; tokens: number;
  } {
    const { scenario, version } = this.requireScenario(scenarioId);
    if (!version.complete_at) throw new Error("bad_request: scenario non ancora caricato per intero");
    const lang = scenario.lang;
    const playLang = this.playLang();
    const marked = (rows: SectionRow[]) => {
      let last = "";
      const out: string[] = [];
      for (const r of rows) {
        if (r.heading_path !== last) {
          out.push(`### ${r.heading_path}${r.page_from ? ` [p. ${r.page_from}]` : ""}`);
          last = r.heading_path;
        }
        out.push(`[§${r.ord}] ${r.text}`);
      }
      return out.join("\n\n");
    };
    const chapters = this.chaptersOf(scenarioId, version.version);
    const heads = chapters.map((c) => ({ ord: c.ord, title: c.title }));
    if (!this.isLong(version)) {
      const rows = this.sections(scenarioId, version.version);
      const text = marked(rows);
      return { mode: "full", title: String(scenario.title), blocks: [block("scenario", text, lang)], chapters: heads, sections: rows.map((r) => r.ord), tokens: estimateTokens(text, lang) };
    }
    const current = Math.min(Math.max(opts.chapterOrd, 0), chapters.length - 1);
    const index = chapters
      .map((c) => `${c.ord === current ? "▶ " : ""}${c.ord}. ${c.title}${c.page_from ? ` (pp. ${c.page_from}–${c.page_to ?? c.page_from})` : ""}${c.index_text ? `\n${c.index_text}` : ""}`)
      .join("\n");
    let used = estimateTokens(index, playLang);
    const parts: string[] = [];
    const included: number[] = [];
    const refs: string[] = [];
    // The current chapter (cut if alone over budget), then the next ones while they fit: reading ahead.
    for (let ord = current; ord < chapters.length; ord++) {
      let rows = this.chapterSections(scenarioId, version.version, ord);
      const cost = rows.reduce((n, r) => n + r.tokens + 8, 0);
      if (used + cost > opts.budget) {
        if (ord !== current) break;
        const kept: SectionRow[] = [];
        for (const r of rows) {
          if (used + r.tokens + 8 > opts.budget) break;
          used += r.tokens + 8;
          kept.push(r);
        }
        rows = kept;
      } else used += cost;
      parts.push(`## Capitolo ${ord}: ${chapters[ord]!.title}\n\n${marked(rows)}`);
      included.push(...rows.map((r) => r.ord));
      for (const r of this.sql.exec<ReferenceRow>(
        "SELECT id, chapter_ord, kind, name, page, text, tokens FROM scenario_reference WHERE scenario_id = ? AND version = ? AND chapter_ord = ? ORDER BY id",
        scenarioId, version.version, ord,
      ).toArray()) {
        if (used + r.tokens > opts.budget) break;
        used += r.tokens;
        refs.push(`[capitolo ${ord}] [${r.kind}] ${r.name}${r.page ? ` (p. ${r.page})` : ""}: ${r.text}`);
      }
    }
    return {
      mode: "long", title: String(scenario.title),
      blocks: [block("indice_campagna", index, playLang), block("scenario", parts.join("\n\n"), lang), block("schede_scenario", refs.join("\n"), lang)],
      chapters: heads, sections: included, tokens: used,
    };
  }

  /** What the match page shows: which scenario this match plays, and whether it is ready. */
  scenarioBrief(scenarioId: string): { id: string; title: string; mode: "long" | "full" | "incomplete"; archived: boolean } | null {
    const latest = this.latestScenarioVersion(scenarioId);
    if (!latest) return null;
    const { scenario, version } = latest;
    return {
      id: scenarioId, title: String(scenario.title), archived: !!scenario.archived,
      mode: version.complete_at ? (this.isLong(version) ? "long" : "full") : "incomplete",
    };
  }

  private requireScenario(scenarioId: string) {
    const latest = this.latestScenarioVersion(scenarioId);
    if (!latest) throw new Error("not_found: scenario");
    return latest;
  }

  /**
   * Creates a scenario (or a new version when the content changed). The text arrives afterwards as
   * sections; `content_sha256` is the sha256 of the lines "<ord>\t<section sha256>" joined by "\n".
   */
  createScenario(input: {
    title: string;
    doc_id: string | null;
    page_from: number | null;
    page_to: number | null;
    lang: Lang;
    content_sha256: string;
    expected_sections: number;
    scenario_id?: string;
    rules_edition?: string | null;
  }) {
    if (input.doc_id) this.requireDoc(input.doc_id);
    let scenarioId = input.scenario_id;
    if (scenarioId) this.requireScenario(scenarioId);
    else {
      scenarioId = this.sql
        .exec<{ id: string }>(
          "SELECT id FROM scenarios WHERE title = ? AND coalesce(doc_id, '') = coalesce(?, '') AND archived = 0",
          input.title, input.doc_id,
        )
        .toArray()[0]?.id;
    }
    if (scenarioId) {
      const latest = this.requireScenario(scenarioId);
      if (latest.version.content_sha256 === input.content_sha256) {
        return { scenario: latest.scenario, version: latest.version.version, existing: true, complete: Boolean(latest.version.complete_at) };
      }
    }
    const id = scenarioId ?? newId();
    const isNew = !scenarioId;
    const version =
      (this.sql.exec<{ v: number | null }>("SELECT max(version) AS v FROM scenario_versions WHERE scenario_id = ?", id).one().v ?? 0) + 1;
    this.ctx.storage.transactionSync(() => {
      if (isNew) {
        this.sql.exec(
          "INSERT INTO scenarios (id, title, doc_id, page_from, page_to, lang, rules_edition, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
          id, input.title, input.doc_id, input.page_from, input.page_to, input.lang, input.rules_edition ?? null, now(),
        );
      } else {
        this.sql.exec("UPDATE scenarios SET page_from = ?, page_to = ? WHERE id = ?", input.page_from, input.page_to, id);
        if (input.rules_edition !== undefined) this.sql.exec("UPDATE scenarios SET rules_edition = ? WHERE id = ?", input.rules_edition, id);
      }
      this.sql.exec(
        "INSERT INTO scenario_versions (scenario_id, version, content_sha256, expected_sections, created_at) VALUES (?, ?, ?, ?, ?)",
        id, version, input.content_sha256, input.expected_sections, now(),
      );
    });
    const scenario = this.sql.exec<ScenarioRow>("SELECT * FROM scenarios WHERE id = ?", id).one();
    return { scenario, version, existing: false, complete: false };
  }

  /**
   * Adds sections (idempotent on ord; the same ord with different content is refused). When the last
   * one arrives the version is checked against content_sha256 and split into chapters.
   */
  async addScenarioSections(scenarioId: string, version: number, sections: ChunkIn[]) {
    const sc = this.sql.exec<ScenarioRow>("SELECT * FROM scenarios WHERE id = ?", scenarioId).toArray()[0];
    if (!sc) throw new Error("not_found: scenario");
    const v = this.sql
      .exec<ScenarioVersionRow>("SELECT * FROM scenario_versions WHERE scenario_id = ? AND version = ?", scenarioId, version)
      .toArray()[0];
    if (!v) throw new Error("not_found: versione dello scenario");
    if (v.complete_at) return { inserted: 0, skipped: sections.length, embed_error: null, complete: true };

    const fresh: (ChunkIn & { sha: string; tokens: number })[] = [];
    for (const s of sections) {
      if (s.ord >= v.expected_sections) throw new Error(`bad_request: sezione ${s.ord} oltre le ${v.expected_sections} previste`);
      const sha = await sectionSha(s.heading_path, s.text);
      const existing = this.sql
        .exec<{ sha256: string }>("SELECT sha256 FROM scenario_sections WHERE scenario_id = ? AND version = ? AND ord = ?", scenarioId, version, s.ord)
        .toArray()[0];
      if (existing && existing.sha256 !== sha) throw new Error(`bad_request: la sezione ${s.ord} è già stata caricata con un altro testo`);
      if (!existing) fresh.push({ ...s, sha, tokens: estimateTokens(s.text, sc.lang) });
    }
    const embedder = embedderFor(this.env);
    let vectors: number[][] | null = null;
    let embedError: string | null = null;
    if (fresh.length && embedder) {
      try {
        vectors = await embedder.embed(fresh.map((s) => `${s.heading_path}\n${s.text}`));
      } catch (err) {
        embedError = String(err instanceof Error ? err.message : err);
      }
    }
    this.ctx.storage.transactionSync(() => {
      fresh.forEach((s, i) => {
        const vec = vectors?.[i];
        const q = vec ? quantize(vec) : null;
        const id = this.sql
          .exec<{ id: number }>(
            `INSERT INTO scenario_sections (scenario_id, version, ord, chapter, heading_path, page_from, page_to, text, tokens, secret, sha256, emb, emb_scale, emb_model)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?) RETURNING id`,
            scenarioId, version, s.ord, s.heading_path.split(CHAPTER_SEP)[0] || sc.title, s.heading_path, s.page_from, s.page_to,
            s.text, s.tokens, s.sha, q ? toBlob(q.q) : null, q ? q.scale : null, q ? embedder!.model : null,
          )
          .one().id;
        this.sql.exec("INSERT INTO scenario_fts (rowid, stems) VALUES (?, ?)", id, indexText(`${s.heading_path}\n${s.text}`, sc.lang));
      });
    });
    if (fresh.length && (!vectors || embedError) && embedder) await this.jobs.enqueue("embed_missing", {}, 60_000);
    const complete = await this.completeIfReady(scenarioId, version);
    return { inserted: fresh.length, skipped: sections.length - fresh.length, embed_error: embedError, complete };
  }

  /** Ords already stored, so the CLI can resume an interrupted upload. */
  scenarioSectionOrds(scenarioId: string, version: number): number[] {
    return this.sql
      .exec<{ ord: number }>("SELECT ord FROM scenario_sections WHERE scenario_id = ? AND version = ? ORDER BY ord", scenarioId, version)
      .toArray()
      .map((r) => r.ord);
  }

  private async completeIfReady(scenarioId: string, version: number): Promise<boolean> {
    const v = this.sql
      .exec<ScenarioVersionRow>("SELECT * FROM scenario_versions WHERE scenario_id = ? AND version = ?", scenarioId, version)
      .one();
    const rows = this.sql
      .exec<{ ord: number; sha256: string; chapter: string; page_from: number | null; page_to: number | null; tokens: number }>(
        "SELECT ord, sha256, chapter, page_from, page_to, tokens FROM scenario_sections WHERE scenario_id = ? AND version = ? ORDER BY ord",
        scenarioId, version,
      )
      .toArray();
    if (rows.length < v.expected_sections) return false;
    const hash = await sha256Hex(rows.map((r) => `${r.ord}\t${r.sha256}`).join("\n"));
    if (hash !== v.content_sha256) throw new Error("bad_request: il contenuto caricato non corrisponde a content_sha256");

    // Chapters: consecutive runs of the same first heading segment.
    const chapters: { title: string; page_from: number | null; page_to: number | null; tokens: number }[] = [];
    for (const r of rows) {
      const last = chapters[chapters.length - 1];
      if (last && last.title === r.chapter) {
        last.tokens += r.tokens;
        last.page_to = r.page_to ?? last.page_to;
      } else chapters.push({ title: r.chapter, page_from: r.page_from, page_to: r.page_to, tokens: r.tokens });
    }
    this.ctx.storage.transactionSync(() => {
      chapters.forEach((c, i) =>
        this.sql.exec(
          "INSERT OR REPLACE INTO scenario_chapters (scenario_id, version, ord, title, page_from, page_to, tokens) VALUES (?, ?, ?, ?, ?, ?, ?)",
          scenarioId, version, i, c.title, c.page_from, c.page_to, c.tokens,
        ),
      );
      this.sql.exec(
        "UPDATE scenario_versions SET full_tokens = ?, complete_at = ? WHERE scenario_id = ? AND version = ?",
        rows.reduce((n, r) => n + r.tokens, 0), now(), scenarioId, version,
      );
    });
    return true;
  }

  private sections(scenarioId: string, version: number, where = "", ...args: SqlStorageValue[]): SectionRow[] {
    return this.sql
      .exec<SectionRow>(
        `SELECT id, ord, chapter, heading_path, page_from, page_to, text, tokens FROM scenario_sections
          WHERE scenario_id = ? AND version = ? ${where} ORDER BY ord`,
        scenarioId, version, ...args,
      )
      .toArray();
  }

  private chaptersOf(scenarioId: string, version: number): ChapterRow[] {
    return this.sql
      .exec<ChapterRow>("SELECT * FROM scenario_chapters WHERE scenario_id = ? AND version = ? ORDER BY ord", scenarioId, version)
      .toArray();
  }

  /** Sections of a chapter, by chapter ord (chapters are consecutive runs, so names may repeat). */
  private chapterSections(scenarioId: string, version: number, chapterOrd: number): SectionRow[] {
    const all = this.sections(scenarioId, version);
    let ord = -1;
    let prev: string | null = null;
    return all.filter((s) => {
      if (s.chapter !== prev) {
        ord++;
        prev = s.chapter;
      }
      return ord === chapterOrd;
    });
  }

  /** The original text, with a heading line wherever the heading changes. */
  private static joinSections(rows: SectionRow[]): string {
    let last = "";
    const out: string[] = [];
    for (const r of rows) {
      if (r.heading_path !== last) {
        out.push(`### ${r.heading_path}${r.page_from ? ` [p. ${r.page_from}]` : ""}`);
        last = r.heading_path;
      }
      out.push(r.text);
    }
    return out.join("\n\n");
  }

  private isLong(v: ScenarioVersionRow): boolean {
    return (v.full_tokens ?? 0) > BUDGET.scenarioFullMax;
  }

  /** 16.7 point 6: short → the narrator excerpt is approved; long → every chapter approved too. */
  private isPlayable(scenarioId: string, v: ScenarioVersionRow): boolean {
    if (!v.complete_at || !v.excerpt_approved_at) return false;
    if (this.needsConversion(scenarioId) && !this.approvedConversion(scenarioId)) return false;
    if (!this.isLong(v)) return true;
    const pending = this.sql
      .exec<{ n: number }>(
        "SELECT count(*) AS n FROM scenario_chapters WHERE scenario_id = ? AND version = ? AND approved_at IS NULL",
        scenarioId, v.version,
      )
      .one().n;
    return pending === 0;
  }

  listScenarios() {
    const rows = this.sql
      .exec<ScenarioRow & ScenarioVersionRow & { sections: number; chapters: number }>(
        `SELECT s.*, v.version, v.expected_sections, v.full_tokens, v.complete_at, v.excerpt_approved_at,
                (SELECT count(*) FROM scenario_sections x WHERE x.scenario_id = s.id AND x.version = v.version) AS sections,
                (SELECT count(*) FROM scenario_chapters c WHERE c.scenario_id = s.id AND c.version = v.version) AS chapters
           FROM scenarios s JOIN scenario_versions v ON v.scenario_id = s.id
          WHERE s.archived = 0 AND v.version = (SELECT max(version) FROM scenario_versions WHERE scenario_id = s.id)
          ORDER BY s.page_from, s.created_at`,
      )
      .toArray();
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      doc_id: r.doc_id,
      page_from: r.page_from,
      page_to: r.page_to,
      lang: r.lang,
      version: r.version,
      sections: r.sections,
      expected_sections: r.expected_sections,
      chapters: r.chapters,
      full_tokens: r.full_tokens,
      mode: r.complete_at ? (this.isLong(r) ? "long" : "full") : "incomplete",
      playable: this.isPlayable(r.id, r),
      rules_edition: r.rules_edition,
      needs_conversion: this.needsConversion(r.id),
    }));
  }

  getScenario(scenarioId: string) {
    const { scenario, version } = this.requireScenario(scenarioId);
    const chapters = this.chaptersOf(scenarioId, version.version);
    const references = this.sql
      .exec<ReferenceRow>(
        "SELECT id, chapter_ord, kind, name, page, text, tokens FROM scenario_reference WHERE scenario_id = ? AND version = ? ORDER BY chapter_ord, id",
        scenarioId, version.version,
      )
      .toArray();
    return {
      scenario,
      version,
      mode: version.complete_at ? (this.isLong(version) ? "long" : "full") : "incomplete",
      playable: this.isPlayable(scenarioId, version),
      chapters,
      references,
      game_rules_edition: this.gameRulesEdition(),
      needs_conversion: this.needsConversion(scenarioId),
      conversion: this.sql.exec("SELECT * FROM conversions WHERE scenario_id = ?", scenarioId).toArray()[0] ?? null,
    };
  }

  // ======================= handouts, maps, images (16.8) =======================

  /**
   * Idempotent on the image bytes. Chapters come from the label cited in the scenario (handouts) or
   * from the book pages the image refers to ("BOOK II, PAGE 12", maps); a map heading at that page
   * ("London 1923 Map") gives the place.
   */
  async addImage(input: {
    source_name: string | null;
    page: number;
    ord: number;
    kind: ImageKind;
    category: ImageCategory;
    label: string | null;
    place: string | null;
    caption: string | null;
    description: string | null;
    scenario_id: string | null;
    refs: { part: string | null; page: number }[];
    mime: string;
    width: number;
    height: number;
    data: Uint8Array;
  }) {
    if (input.scenario_id) this.requireScenario(input.scenario_id);
    if (input.data.byteLength > MAX_IMAGE_BYTES) throw new Error("bad_request: immagine oltre 1,9 MB: riducila");
    const sha = await sha256Hex(input.data);
    const existing = this.sql.exec<{ id: string }>("SELECT id FROM images WHERE sha256 = ?", sha).toArray()[0];
    if (existing) return { image: this.imageMeta(existing.id), existing: true };
    if (input.label) this.requireUniqueLabel(input.scenario_id, input.label, null);
    const id = newId();
    const link = this.linkHandout(input.scenario_id, input.label);
    const byRef = this.linkRefs(input.scenario_id, input.refs);
    const chapters = link.chapter_ord !== null ? [link.chapter_ord] : byRef.chapters;
    // An unlabelled image referring to a page headed "… Map" is that map, even without a printed title.
    const category = input.category === "handout" && !input.label && byRef.place ? "map" : input.category;
    this.sql.exec(
      `INSERT INTO images (id, source_name, page, ord, kind, category, label, place, caption, description, scenario_id,
                           chapter_ord, chapters, mime, width, height, bytes, sha256, data, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, input.source_name, input.page, input.ord, input.kind, category, input.label, input.place ?? byRef.place,
      input.caption, input.description ?? link.context, input.scenario_id, chapters[0] ?? null, chaptersText(chapters),
      input.mime, input.width, input.height, input.data.byteLength, sha, input.data, now(),
    );
    return { image: this.imageMeta(id), existing: false };
  }

  /** A label is what the planner writes in `mostra`: unique within the scenario, case ignored. */
  private requireUniqueLabel(scenarioId: string | null, label: string, exceptId: string | null) {
    const clash = this.sql
      .exec<{ id: string }>(
        "SELECT id FROM images WHERE coalesce(scenario_id, '') = coalesce(?, '') AND lower(label) = lower(?) AND id != coalesce(?, '')",
        scenarioId, label, exceptId,
      )
      .toArray()[0];
    if (clash) throw new Error(`bad_request: l'etichetta «${label}» è già usata da un'altra immagine di questo scenario`);
  }

  /**
   * Book references → chapters, using the scenario's own page numbers (the CLI turns printed pages
   * into PDF pages). In a campaign of several books the part is the heading prefix ("II · …").
   */
  private linkRefs(scenarioId: string | null, refs: { part: string | null; page: number }[]): { chapters: number[]; place: string | null } {
    if (!scenarioId || !refs.length) return { chapters: [], place: null };
    const version = this.requireScenario(scenarioId).version.version;
    const chapters = new Set<number>();
    let place: string | null = null;
    for (const ref of refs) {
      const rows = this.sql
        .exec<{ chapter: string; heading_path: string }>(
          `SELECT chapter, heading_path FROM scenario_sections
            WHERE scenario_id = ? AND version = ? AND page_from <= ? AND coalesce(page_to, page_from) >= ?
              AND (? IS NULL OR heading_path LIKE ? || ' · %')
            ORDER BY ord`,
          scenarioId, version, ref.page, ref.page, ref.part, ref.part,
        )
        .toArray();
      for (const r of rows) {
        const ord = this.sql
          .exec<{ ord: number }>("SELECT ord FROM scenario_chapters WHERE scenario_id = ? AND version = ? AND title = ?", scenarioId, version, r.chapter)
          .toArray()[0]?.ord;
        if (ord !== undefined) chapters.add(ord);
        // "II · Dancers in an Evening Fog: London 1923 › London 1923 Map" → "London 1923".
        const mapHeading = r.heading_path.split(" › ").find((seg) => / Map$/i.test(seg.trim()));
        if (!place && mapHeading) place = mapHeading.trim().replace(/\s+Map$/i, "").replace(/^The\s+/i, "");
      }
    }
    return { chapters: [...chapters].sort((a, b) => a - b), place };
  }

  /**
   * First section of the scenario that cites the label ("London Handout #1", not "#10"): its chapter
   * and the sentence around the mention, used as the default one-line description.
   */
  private linkHandout(scenarioId: string | null, label: string | null): { chapter_ord: number | null; context: string | null } {
    if (!scenarioId || !label) return { chapter_ord: null, context: null };
    const version = this.requireScenario(scenarioId).version.version;
    const rows = this.sql
      .exec<{ chapter: string; text: string }>(
        "SELECT chapter, text FROM scenario_sections WHERE scenario_id = ? AND version = ? AND instr(lower(text), lower(?)) > 0 ORDER BY ord",
        scenarioId, version, label,
      )
      .toArray();
    const re = new RegExp(`${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+")}(?![0-9A-Za-z])`, "gi");
    const anyLabel = /\b[A-Za-z]+\s+HANDOUT\s*#\s*\d+[A-Za-z]?|\bHANDOUT:\s*[A-Za-z]+\s+\d+[A-Za-z]?/gi;
    let fallback: number | null | undefined;
    for (const r of rows) {
      for (const m of r.text.matchAll(re)) {
        const at = m.index ?? 0;
        // Sentence around the mention: from the last ". " (or "?", "!", newline after them) to the next one.
        let sentenceStart = 0;
        for (const b of r.text.slice(0, at).matchAll(/[.!?]["”’)]?\s+/g)) sentenceStart = (b.index ?? 0) + b[0].length;
        const after = /[.!?]["”’)]?(\s|$)/.exec(r.text.slice(at + m[0].length));
        const sentenceEnd = after ? at + m[0].length + after.index + 1 : r.text.length;
        // "(Belgrade Handout #1)." alone after the sentence it belongs to: take that sentence too.
        const words = (from: number, to: number) =>
          r.text.slice(from, to).replace(anyLabel, "").split(/\s+/).filter((w) => /[A-Za-z]{2}/.test(w)).length;
        if (words(sentenceStart, sentenceEnd) < 4 && sentenceStart > 0) {
          let prev = 0;
          for (const b of r.text.slice(0, Math.max(sentenceStart - 2, 0)).matchAll(/[.!?]["”’)]?\s+/g)) prev = (b.index ?? 0) + b[0].length;
          sentenceStart = prev;
        }
        let start = Math.max(sentenceStart, at - 120);
        let end = Math.min(sentenceEnd, at + m[0].length + 120);
        if (start > sentenceStart) start = r.text.indexOf(" ", start) + 1 || start;
        if (end < sentenceEnd) end = Math.max(r.text.lastIndexOf(" ", end), at + m[0].length);
        const context = r.text.slice(start, end).replace(/\s+/g, " ").trim();
        const chapterOrd =
          this.sql
            .exec<{ ord: number }>("SELECT ord FROM scenario_chapters WHERE scenario_id = ? AND version = ? AND title = ?", scenarioId, version, r.chapter)
            .toArray()[0]?.ord ?? null;
        // A caption left in the text ("ZAGREB HANDOUT #7") is not a citation: it gives the chapter
        // only if no real sentence cites the handout.
        if (words(start, end) < 4) {
          fallback ??= chapterOrd;
          continue;
        }
        return { chapter_ord: chapterOrd, context: `${start > sentenceStart ? "…" : ""}${context}${end < sentenceEnd ? "…" : ""}` };
      }
    }
    if (fallback !== undefined) return { chapter_ord: fallback, context: null };
    return { chapter_ord: null, context: null };
  }

  private imageMeta(id: string) {
    const row = this.sql
      .exec(
        `SELECT id, source_name, page, ord, kind, category, label, place, caption, description, scenario_id, chapters,
                mime, width, height, bytes, approved_at, created_at FROM images WHERE id = ?`,
        id,
      )
      .toArray()[0];
    if (!row) throw new Error("not_found: immagine");
    return publicImage(row);
  }

  listImages(filter: { scenario_id?: string; kind?: string; category?: string; status?: "approved" | "pending" }) {
    const where: string[] = [];
    const args: (string | number)[] = [];
    if (filter.scenario_id) {
      where.push("scenario_id = ?");
      args.push(filter.scenario_id);
    }
    if (filter.kind) {
      where.push("kind = ?");
      args.push(filter.kind);
    }
    if (filter.category) {
      where.push("category = ?");
      args.push(filter.category);
    }
    if (filter.status) where.push(filter.status === "approved" ? "approved_at IS NOT NULL" : "approved_at IS NULL");
    const images = this.sql
      .exec(
        `SELECT id, source_name, page, ord, kind, category, label, place, caption, description, scenario_id, chapters,
                mime, width, height, bytes, approved_at, created_at FROM images ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
          ORDER BY source_name, page, ord`,
        ...args,
      )
      .toArray()
      .map(publicImage);
    const totals = this.sql.exec<{ n: number; bytes: number }>("SELECT count(*) AS n, coalesce(sum(bytes), 0) AS bytes FROM images").one();
    return { images, totals };
  }

  imageFile(id: string): { mime: string; data: ArrayBuffer } {
    const row = this.sql.exec<{ mime: string; data: ArrayBuffer }>("SELECT mime, data FROM images WHERE id = ?", id).toArray()[0];
    if (!row) throw new Error("not_found: immagine");
    return row;
  }

  /**
   * Any edit removes the approval. A new label or scenario links the image again, unless the same
   * edit sets the chapters by hand. chapters: null = the whole campaign.
   */
  updateImage(
    id: string,
    patch: {
      kind?: ImageKind;
      category?: ImageCategory;
      label?: string | null;
      place?: string | null;
      description?: string | null;
      scenario_id?: string | null;
      chapters?: number[] | null;
    },
  ) {
    const img = this.sql
      .exec<{ label: string | null; scenario_id: string | null; description: string | null; chapters: string | null }>(
        "SELECT label, scenario_id, description, chapters FROM images WHERE id = ?",
        id,
      )
      .toArray()[0];
    if (!img) throw new Error("not_found: immagine");
    if (patch.scenario_id) this.requireScenario(patch.scenario_id);
    const label = patch.label !== undefined ? patch.label : img.label;
    const scenarioId = patch.scenario_id !== undefined ? patch.scenario_id : img.scenario_id;
    if (label) this.requireUniqueLabel(scenarioId, label, id);
    const relink = (patch.label !== undefined || patch.scenario_id !== undefined) && patch.chapters === undefined;
    const link = relink ? this.linkHandout(scenarioId, label) : null;
    let chapters = img.chapters;
    if (patch.chapters !== undefined) chapters = chaptersText(patch.chapters ?? []);
    else if (link && link.chapter_ord !== null) chapters = chaptersText([link.chapter_ord]);
    if (patch.chapters && scenarioId) {
      const n = this.chaptersOf(scenarioId, this.requireScenario(scenarioId).version.version).length;
      if (patch.chapters.some((c) => c >= n)) throw new Error(`bad_request: lo scenario ha ${n} capitoli`);
    }
    this.sql.exec(
      `UPDATE images SET kind = coalesce(?, kind), category = coalesce(?, category), label = ?, scenario_id = ?,
              place = CASE WHEN ? THEN ? ELSE place END, description = ?, chapters = ?, approved_at = NULL WHERE id = ?`,
      patch.kind ?? null, patch.category ?? null, label, scenarioId,
      patch.place !== undefined ? 1 : 0, patch.place ?? null,
      patch.description !== undefined ? patch.description : (link?.context ?? img.description),
      chapters, id,
    );
    return this.imageMeta(id);
  }

  approveImages(ids: string[], approved: boolean) {
    let changed = 0;
    for (const id of ids) {
      changed += this.sql
        .exec("UPDATE images SET approved_at = ? WHERE id = ? RETURNING id", approved ? now() : null, id)
        .toArray().length;
    }
    return { changed };
  }

  deleteImage(id: string) {
    const changed = this.sql.exec("DELETE FROM images WHERE id = ? RETURNING id", id).toArray().length;
    if (!changed) throw new Error("not_found: immagine");
    return { deleted: id };
  }

  /**
   * 16.8 point 3: what the planner may show. Only approved `player` images with a label, usable in the
   * current chapter (or in the whole campaign); in a short scenario, all of them. Never the images themselves.
   */
  showableImages(scenarioId: string, chapterOrd: number | null) {
    return this.sql
      .exec<{ id: string; category: ImageCategory; label: string; place: string | null; chapters: string | null; description: string | null; text: string | null }>(
        `SELECT id, category, label, place, chapters, coalesce(description, caption) AS description, caption AS text FROM images
          WHERE scenario_id = ? AND kind = 'player' AND approved_at IS NOT NULL AND label IS NOT NULL
            AND (? IS NULL OR chapters IS NULL OR instr(chapters, ',' || CAST(? AS INTEGER) || ',') > 0)
          ORDER BY page, ord`,
        scenarioId, chapterOrd, chapterOrd,
      )
      .toArray();
  }

  /**
   * Two blocks: <handout> (documents to hand over, ≤ 300 tokens) and <mappe> (maps, plans and travel
   * material, ≤ 400 tokens). A map line names its place, so the Master can tie the scene to it and give
   * directions on it ("on the map of London, the shop is south of the river").
   */
  private imageBlocks(scenarioId: string, chapterOrd: number | null): Block[] {
    const all = this.showableImages(scenarioId, chapterOrd);
    // Chapter maps first, then campaign-wide maps, then travel material. Images sharing place and
    // description (the four calendar pages, the five car plans) take one line.
    const rank = (i: (typeof all)[number]) => (i.category === "prop" ? 2 : i.chapters === null ? 1 : 0);
    const lines = (cats: ImageCategory[]) => {
      const groups: { labels: string[]; place: string | null; description: string | null; category: ImageCategory }[] = [];
      for (const i of all.filter((x) => cats.includes(x.category)).sort((a, b) => rank(a) - rank(b))) {
        const g = groups.find((x) => x.category === i.category && x.place === i.place && x.description === i.description);
        if (g) g.labels.push(i.label);
        else groups.push({ labels: [i.label], place: i.place, description: i.description, category: i.category });
      }
      return groups.map((g) => {
        const where = g.category === "map" && g.place ? ` — luogo: ${g.place}` : "";
        const line = `- ${g.labels.map((l) => `«${l}»`).join(", ")}${where}${g.description ? `: ${g.description.slice(0, g.category === "map" ? 800 : 200)}` : ""}`;
        return { line, tokens: estimateTokens(line, "en") + 1 };
      });
    };
    return [
      block("handout", fit(lines(["handout"]), BUDGET.handouts).map((l) => l.line).join("\n"), "en"),
      block("mappe", fit(lines(["map", "prop"]), BUDGET.maps).map((l) => l.line).join("\n"), "en"),
    ];
  }

  // ======================= rules editions (16.9) =======================

  /** The edition of the loaded rulebook, e.g. "CoC 7e"; null when not stated. */
  gameRulesEdition(): string | null {
    return this.setting<string | null>("rules_edition", null);
  }

  setGameRulesEdition(edition: string | null) {
    this.setSetting("rules_edition", edition);
    return { rules_edition: edition };
  }

  setScenarioRulesEdition(scenarioId: string, edition: string | null) {
    this.requireScenario(scenarioId);
    this.sql.exec("UPDATE scenarios SET rules_edition = ? WHERE id = ?", edition, scenarioId);
    return this.getScenario(scenarioId);
  }

  /** Both editions stated and different (case and spaces ignored). */
  needsConversion(scenarioId: string): boolean {
    const sc = this.sql.exec<{ rules_edition: string | null }>("SELECT rules_edition FROM scenarios WHERE id = ?", scenarioId).toArray()[0];
    const game = this.gameRulesEdition();
    const norm = (x: string) => x.toLowerCase().replace(/\s+/g, "");
    return Boolean(sc?.rules_edition && game && norm(sc.rules_edition) !== norm(game));
  }

  /**
   * Admin-triggered: builds the conversion block from page ranges of loaded documents (the
   * rulebook's own conversion chapter, the scenario's notes, an old rulebook loaded as "other").
   */
  // Not async: a check that fails must throw synchronously, or workerd reports an unhandled rejection.
  startConversion(scenarioId: string, sources: { doc_id: string; page_from: number; page_to: number }[]) {
    this.requireScenario(scenarioId);
    if (!this.needsConversion(scenarioId)) throw new Error("bad_request: le edizioni dello scenario e del gioco coincidono o non sono indicate");
    for (const src of sources) this.requireDoc(src.doc_id);
    const chars = this.conversionMaterial(sources).length;
    if (!chars) throw new Error("bad_request: nessun testo nelle pagine indicate");
    if (chars > MAP_PART_CHARS) throw new Error("bad_request: troppe pagine per le note di conversione: scegline meno");
    return this.jobs.enqueue("scenario_conversion", { scenario_id: scenarioId, sources });
  }

  private conversionMaterial(sources: { doc_id: string; page_from: number; page_to: number }[]): string {
    return sources
      .flatMap((src) =>
        this.sql
          .exec<{ heading_path: string; text: string; page_from: number | null }>(
            `SELECT heading_path, text, page_from FROM rules_chunks
              WHERE doc_id = ? AND page_from <= ? AND coalesce(page_to, page_from) >= ? ORDER BY ord`,
            src.doc_id, src.page_to, src.page_from,
          )
          .toArray(),
      )
      .map((r) => `### ${r.heading_path} [p. ${r.page_from ?? ""}]\n${r.text}`)
      .join("\n\n");
  }

  private async runConversion(p: { scenario_id: string; sources?: { doc_id: string; page_from: number; page_to: number }[] }) {
    const sc = this.sql.exec<ScenarioRow>("SELECT * FROM scenarios WHERE id = ?", p.scenario_id).toArray()[0];
    if (!sc) return;
    const sources = p.sources ?? [];
    const material = this.conversionMaterial(sources);
    const user = `<edizione_scenario>${sc.rules_edition}</edizione_scenario>\n<edizione_gioco>${this.gameRulesEdition()}</edizione_gioco>\n<note_conversione>\n${material}\n</note_conversione>`;
    const text = (await this.llm("scenario_conversion", CONVERSION_V1, user, 1400, false)).trim();
    this.sql.exec(
      `INSERT INTO conversions (scenario_id, sources_json, text, tokens, source_hash, created_at, approved_at) VALUES (?, ?, ?, ?, ?, ?, NULL)
       ON CONFLICT(scenario_id) DO UPDATE SET sources_json = excluded.sources_json, text = excluded.text, tokens = excluded.tokens,
         source_hash = excluded.source_hash, created_at = excluded.created_at, approved_at = NULL`,
      p.scenario_id, JSON.stringify(sources), text, estimateTokens(text, this.playLang()), await sha256Hex(user), now(),
    );
  }

  updateConversion(scenarioId: string, text: string) {
    this.requireScenario(scenarioId);
    this.sql.exec(
      `INSERT INTO conversions (scenario_id, sources_json, text, tokens, source_hash, created_at, approved_at) VALUES (?, '[]', ?, ?, 'manual', ?, NULL)
       ON CONFLICT(scenario_id) DO UPDATE SET text = excluded.text, tokens = excluded.tokens, approved_at = NULL`,
      scenarioId, text, estimateTokens(text, this.playLang()), now(),
    );
    return this.getScenario(scenarioId);
  }

  approveConversion(scenarioId: string) {
    this.requireScenario(scenarioId);
    const changed = this.sql.exec("UPDATE conversions SET approved_at = ? WHERE scenario_id = ? RETURNING scenario_id", now(), scenarioId).toArray().length;
    if (!changed) throw new Error("bad_request: blocco di conversione non ancora generato");
    return this.getScenario(scenarioId);
  }

  /** Approved conversion text for the planner prompt, only while the editions differ. */
  approvedConversion(scenarioId: string): string | null {
    if (!this.needsConversion(scenarioId)) return null;
    return (
      this.sql.exec<{ text: string }>("SELECT text FROM conversions WHERE scenario_id = ? AND approved_at IS NOT NULL", scenarioId).toArray()[0]?.text ?? null
    );
  }

  /** Admin-triggered (it costs LLM calls): chapter extraction for long campaigns + narrator excerpt. */
  async startScenarioPrepare(scenarioId: string): Promise<number> {
    const { version } = this.requireScenario(scenarioId);
    if (!version.complete_at) throw new Error("bad_request: scenario non ancora caricato per intero");
    return this.jobs.enqueue("scenario_prepare", { scenario_id: scenarioId, version: version.version });
  }

  private async runScenarioPrepare(p: { scenario_id: string; version: number }, slice: Slice): Promise<void | "continue"> {
    const v = this.sql
      .exec<ScenarioVersionRow>("SELECT * FROM scenario_versions WHERE scenario_id = ? AND version = ?", p.scenario_id, p.version)
      .toArray()[0];
    if (!v?.complete_at) return;
    const sc = this.sql.exec<ScenarioRow>("SELECT * FROM scenarios WHERE id = ?", p.scenario_id).one();
    if (this.isLong(v)) {
      // One call per chapter (parts for huge chapters); each chapter is saved, so a retry resumes.
      for (const ch of this.chaptersOf(p.scenario_id, p.version)) {
        const rows = this.chapterSections(p.scenario_id, p.version, ch.ord);
        const text = CampaignDO.joinSections(rows);
        const hash = await sha256Hex(text);
        if (ch.extracted_at && ch.source_hash === hash) continue;
        const parts: string[] = [];
        for (let i = 0; i < text.length; i += MAP_PART_CHARS) parts.push(text.slice(i, i + MAP_PART_CHARS));
        const index: string[] = [];
        const refs: { kind: string; name: string; page: number | null; text: string }[] = [];
        for (const part of parts) {
          const raw = await this.llm(
            "scenario_extract",
            CHAPTER_EXTRACT_V1,
            `<capitolo titolo="${ch.title.replace(/"/g, "'")}">\n${part}\n</capitolo>`,
            6000,
            true,
          );
          const parsed = extractJson(raw) as { indice?: unknown; schede?: unknown };
          for (const it of Array.isArray(parsed.indice) ? (parsed.indice as Record<string, unknown>[]) : []) {
            const title = typeof it.sezione === "string" ? it.sezione.trim() : "";
            const lines = typeof it.righe === "string" ? it.righe.trim() : "";
            if (title && lines) index.push(`- ${title}${typeof it.pagina === "number" ? ` (p. ${it.pagina})` : ""}: ${lines}`);
          }
          for (const it of Array.isArray(parsed.schede) ? (parsed.schede as Record<string, unknown>[]) : []) {
            const name = typeof it.nome === "string" ? it.nome.trim().slice(0, 120) : "";
            const body = typeof it.testo === "string" ? it.testo.trim().slice(0, 4000) : "";
            if (!name || !body) continue;
            const kind = typeof it.tipo === "string" && REFERENCE_KINDS.has(it.tipo) ? it.tipo : "other";
            refs.push({ kind, name, page: typeof it.pagina === "number" ? Math.trunc(it.pagina) : null, text: body });
          }
        }
        if (!index.length) throw new Error(`Estrazione vuota per il capitolo «${ch.title}»`);
        this.ctx.storage.transactionSync(() => {
          this.sql.exec("DELETE FROM scenario_reference WHERE scenario_id = ? AND version = ? AND chapter_ord = ?", p.scenario_id, p.version, ch.ord);
          for (const r of refs) {
            this.sql.exec(
              "INSERT INTO scenario_reference (scenario_id, version, chapter_ord, kind, name, page, text, tokens) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
              p.scenario_id, p.version, ch.ord, r.kind, r.name, r.page, r.text, estimateTokens(r.text, sc.lang),
            );
          }
          this.sql.exec(
            `UPDATE scenario_chapters SET index_text = ?, source_hash = ?, extracted_at = ?, approved_at = NULL
              WHERE scenario_id = ? AND version = ? AND ord = ?`,
            index.join("\n"), hash, now(), p.scenario_id, p.version, ch.ord,
          );
        });
        if (slice.timeUp()) return "continue";
      }
    }

    if (!v.narrator_excerpt) {
      // Short scenario: the whole text. Long campaign: first chapter + NPC and place sheets.
      let material: string;
      if (!this.isLong(v)) material = CampaignDO.joinSections(this.sections(p.scenario_id, p.version));
      else {
        const first = CampaignDO.joinSections(this.chapterSections(p.scenario_id, p.version, 0)).slice(0, MAP_PART_CHARS / 2);
        const sheets = this.sql
          .exec<{ kind: string; name: string; text: string }>(
            "SELECT kind, name, text FROM scenario_reference WHERE scenario_id = ? AND version = ? AND kind IN ('npc','place') ORDER BY chapter_ord, id",
            p.scenario_id, p.version,
          )
          .toArray()
          .map((r) => `[${r.kind}] ${r.name}: ${r.text}`)
          .join("\n")
          .slice(0, MAP_PART_CHARS / 2);
        material = `${first}\n\n${sheets}`;
      }
      const excerpt = (await this.llm("scenario_excerpt", EXCERPT_V1, `<scenario>\n${material}\n</scenario>`, 1000, false)).trim();
      this.sql.exec(
        "UPDATE scenario_versions SET narrator_excerpt = ?, excerpt_approved_at = NULL WHERE scenario_id = ? AND version = ?",
        excerpt, p.scenario_id, p.version,
      );
    }
  }

  /** Admin edits remove the approval of what changed. */
  updateExcerpt(scenarioId: string, text: string) {
    const { version } = this.requireScenario(scenarioId);
    this.sql.exec(
      "UPDATE scenario_versions SET narrator_excerpt = ?, excerpt_approved_at = NULL WHERE scenario_id = ? AND version = ?",
      text, scenarioId, version.version,
    );
    return this.getScenario(scenarioId);
  }

  updateChapterIndex(scenarioId: string, chapterOrd: number, indexText: string) {
    const { version } = this.requireScenario(scenarioId);
    const changed = this.sql
      .exec(
        "UPDATE scenario_chapters SET index_text = ?, approved_at = NULL WHERE scenario_id = ? AND version = ? AND ord = ? RETURNING ord",
        indexText, scenarioId, version.version, chapterOrd,
      )
      .toArray().length;
    if (!changed) throw new Error("not_found: capitolo");
    return this.getScenario(scenarioId);
  }

  /** Edits or deletes one reference sheet; its chapter loses the approval. */
  updateReference(scenarioId: string, refId: number, patch: { kind?: string; name?: string; text?: string; delete?: boolean }) {
    const { scenario, version } = this.requireScenario(scenarioId);
    const ref = this.sql
      .exec<ReferenceRow>("SELECT * FROM scenario_reference WHERE id = ? AND scenario_id = ? AND version = ?", refId, scenarioId, version.version)
      .toArray()[0];
    if (!ref) throw new Error("not_found: scheda");
    if (patch.kind !== undefined && !REFERENCE_KINDS.has(patch.kind)) throw new Error("bad_request: tipo di scheda non valido");
    this.ctx.storage.transactionSync(() => {
      if (patch.delete) this.sql.exec("DELETE FROM scenario_reference WHERE id = ?", refId);
      else {
        const text = patch.text ?? ref.text;
        this.sql.exec(
          "UPDATE scenario_reference SET kind = ?, name = ?, text = ?, tokens = ? WHERE id = ?",
          patch.kind ?? ref.kind, patch.name ?? ref.name, text, estimateTokens(text, scenario.lang), refId,
        );
      }
      this.sql.exec(
        "UPDATE scenario_chapters SET approved_at = NULL WHERE scenario_id = ? AND version = ? AND ord = ?",
        scenarioId, version.version, ref.chapter_ord,
      );
    });
    return this.getScenario(scenarioId);
  }

  approveScenario(scenarioId: string, what: "excerpt" | "chapter" | "all_chapters", chapterOrd?: number) {
    const { version } = this.requireScenario(scenarioId);
    if (what === "excerpt") {
      if (!version.narrator_excerpt) throw new Error("bad_request: estratto per il narratore non ancora generato");
      this.sql.exec(
        "UPDATE scenario_versions SET excerpt_approved_at = ? WHERE scenario_id = ? AND version = ?",
        now(), scenarioId, version.version,
      );
    } else {
      const notExtracted = this.sql
        .exec(
          `SELECT ord FROM scenario_chapters WHERE scenario_id = ? AND version = ? AND extracted_at IS NULL ${what === "chapter" ? "AND ord = ?" : ""}`,
          scenarioId, version.version, ...(what === "chapter" ? [chapterOrd ?? -1] : []),
        )
        .toArray().length;
      if (notExtracted) throw new Error("bad_request: capitolo non ancora estratto");
      const changed = this.sql
        .exec(
          `UPDATE scenario_chapters SET approved_at = ? WHERE scenario_id = ? AND version = ? ${what === "chapter" ? "AND ord = ?" : ""} RETURNING ord`,
          now(), scenarioId, version.version, ...(what === "chapter" ? [chapterOrd ?? -1] : []),
        )
        .toArray().length;
      if (!changed) throw new Error("not_found: capitolo");
    }
    return this.getScenario(scenarioId);
  }

  // ======================= planner context (16.7) =======================

  /**
   * Scenario part of the planner prompt. Short scenario: the whole original text. Long campaign:
   * index + reference sheets + current chapter (original) + passages found by search.
   */
  async scenarioContext(scenarioId: string, opts: { chapterOrd?: number; focusSectionOrd?: number; query?: string; wide?: boolean }): Promise<{
    mode: "full" | "long";
    blocks: Block[];
    sourceText: string;
  }> {
    const { scenario, version } = this.requireScenario(scenarioId);
    if (!version.complete_at) throw new Error("bad_request: scenario non ancora caricato per intero");
    const lang = scenario.lang;
    if (!this.isLong(version)) {
      const text = CampaignDO.joinSections(this.sections(scenarioId, version.version));
      return { mode: "full", blocks: [block("scenario", text, lang)], sourceText: text };
    }

    const chapters = this.chaptersOf(scenarioId, version.version);
    const current = Math.min(Math.max(opts.chapterOrd ?? 0, 0), chapters.length - 1);
    const playLang = this.playLang();
    const B = opts.wide
      ? { index: WIDE_BUDGET.index, chapter: WIDE_BUDGET.chapters, references: WIDE_BUDGET.references, passages: WIDE_BUDGET.passages, passagesMax: WIDE_BUDGET.passagesMax }
      : { index: BUDGET.index, chapter: BUDGET.chapter, references: BUDGET.references, passages: BUDGET.passages, passagesMax: BUDGET.passagesMax };
    const heads = chapters.map(
      (c) => `${c.ord === current ? "▶ " : ""}${c.ord + 1}. ${c.title}${c.page_from ? ` (pp. ${c.page_from}–${c.page_to ?? c.page_from})` : ""}`,
    );
    // Section lines by distance from the current chapter, forward first: current, next, previous, …
    // The current chapter always gets its lines (cut line by line if it alone is over budget).
    const detailed = new Map<number, string>();
    let indexUsed = estimateTokens(heads.join("\n"), playLang);
    for (let d = 0; d < chapters.length; d++) {
      for (const ord of d === 0 ? [current] : [current + d, current - d]) {
        const text = chapters[ord]?.index_text;
        if (!text) continue;
        let kept = text;
        if (indexUsed + estimateTokens(text, playLang) > B.index) {
          if (ord !== current) continue;
          const lines: string[] = [];
          for (const line of text.split("\n")) {
            const t = estimateTokens(line, playLang) + 1;
            if (indexUsed + t > B.index) break;
            indexUsed += t;
            lines.push(line);
          }
          kept = lines.join("\n");
        } else indexUsed += estimateTokens(text, playLang);
        if (kept) detailed.set(ord, kept);
      }
    }
    const index = chapters.map((c, i) => (detailed.has(c.ord) ? `${heads[i]}\n${detailed.get(c.ord)}` : heads[i])).join("\n");

    // Current chapter, original text: all of it, or a window around the focus section.
    const rows = this.chapterSections(scenarioId, version.version, current);
    let chosen = rows;
    // Each section also costs its "### heading [p. n]" line in the joined text.
    const cost = (r: SectionRow) => r.tokens + estimateTokens(`### ${r.heading_path} [p. ${r.page_from ?? ""}]`, lang) + 1;
    if (rows.reduce((n, r) => n + cost(r), 0) > B.chapter) {
      const focus = Math.max(0, rows.findIndex((r) => r.ord === opts.focusSectionOrd));
      let lo = focus;
      let hi = focus;
      let used = cost(rows[focus]!);
      // What comes next in the story first, then what came just before.
      while (hi + 1 < rows.length && used + cost(rows[hi + 1]!) <= B.chapter) used += cost(rows[++hi]!);
      while (lo > 0 && used + cost(rows[lo - 1]!) <= B.chapter) used += cost(rows[--lo]!);
      chosen = rows.slice(lo, hi + 1);
    }
    const chapterText = CampaignDO.joinSections(chosen);

    // Narrative turns (150k planner, Riccardo 22/12/2026): the other chapters whole, the next ones first,
    // then the previous ones, while they fit; shown in story order.
    const others: { ord: number; rows: SectionRow[] }[] = [];
    if (opts.wide) {
      let used = chosen.reduce((n, r) => n + cost(r), 0);
      for (let d = 1; d < chapters.length; d++) {
        for (const ord of [current + d, current - d]) {
          if (ord < 0 || ord >= chapters.length) continue;
          const rs = this.chapterSections(scenarioId, version.version, ord);
          const c = rs.reduce((n, r) => n + cost(r), 0) + 10;
          if (used + c > B.chapter) continue;
          used += c;
          others.push({ ord, rows: rs });
        }
      }
      others.sort((a, b) => a.ord - b.ord);
    }
    const othersText = others.map((o) => `## Capitolo ${o.ord + 1}: ${chapters[o.ord]!.title}\n\n${CampaignDO.joinSections(o.rows)}`).join("\n\n");
    const inPrompt = [...chosen, ...others.flatMap((o) => o.rows)];

    // Reference sheets: current chapter first, then sheets from other chapters named in the query.
    const allRefs = this.sql
      .exec<ReferenceRow>(
        "SELECT id, chapter_ord, kind, name, page, text, tokens FROM scenario_reference WHERE scenario_id = ? AND version = ? ORDER BY chapter_ord, id",
        scenarioId, version.version,
      )
      .toArray();
    const q = (opts.query ?? "").toLowerCase();
    const named = allRefs.filter((r) => r.chapter_ord !== current && q && q.includes(r.name.toLowerCase()));
    // A sheet of the current chapter whose page is inside the text already chosen would repeat it.
    const pages = new Set<number>();
    for (const r of inPrompt) for (let pg = r.page_from ?? 0; pg && pg <= (r.page_to ?? r.page_from ?? 0); pg++) pages.add(pg);
    const shown = new Set([current, ...others.map((o) => o.ord)]);
    const outside = allRefs.filter((r) => shown.has(r.chapter_ord) && !(r.page !== null && pages.has(r.page)));
    const refs = fit([...named.filter((r) => !shown.has(r.chapter_ord)), ...outside.filter((r) => r.chapter_ord === current), ...outside.filter((r) => r.chapter_ord !== current)], B.references);
    const refText = refs.map((r) => `[${r.kind}] ${r.name}${r.page ? ` (p. ${r.page})` : ""}: ${r.text}`).join("\n");

    // Passages from the rest of the campaign.
    let passages = "";
    if (opts.query) {
      const found = await this.search(opts.query, {
        kind: "scenario",
        scenarioId,
        k: 10,
        excludeIds: inPrompt.map((r) => r.id),
      });
      passages = fit(found.results, B.passages, B.passagesMax)
        .map((r) => `### ${r.heading_path}${r.page_from ? ` [p. ${r.page_from}]` : ""}\n${r.text}`)
        .join("\n\n");
    }

    return {
      mode: "long",
      blocks: [
        block("indice_campagna", index, playLang),
        block("capitolo_in_corso", chapterText, lang),
        block("altri_capitoli", othersText, lang),
        block("schede_scenario", refText, lang),
        block("passi_scenario", passages, lang),
      ],
      sourceText: `${chapterText}\n${othersText}\n${refText}\n${passages}`,
    };
  }

  /** Rules part (16.7 point 3): approved digest, ≤ 2 relevant chunks, filtered glossary. */
  /**
   * The rules section named after a spell (or another named rule), by its heading: "Bless Blade" has its
   * own; "Call Hastur" falls back to the family's ("Call Deity"), from the first word of the name. The
   * hybrid search missed both in a round of declarations (spell test, 20/12/2026).
   */
  private headingChunk(name: string): SearchResult | null {
    const plain = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const want = plain(name);
    if (want.length < 4) return null;
    const rows = this.sql.exec<{ id: number; heading_path: string; page_from: number | null; page_to: number | null; doc_title: string; tokens: number; text: string; ord: number }>(
      `SELECT r.id, r.heading_path, r.page_from, r.page_to, d.title AS doc_title, r.tokens, r.text, r.ord
         FROM rules_chunks r JOIN documents d ON d.id = r.doc_id ORDER BY r.doc_id, r.ord`,
    ).toArray();
    // "Cause/Cure Blindness" is also "Cause Blindness" and "Cure Blindness".
    const variants = (x: string) => {
      const m = /^(.*?)(\S+)\/(\S+)(.*)$/.exec(x.trim());
      return m ? [plain(x), plain(`${m[1]}${m[2]}${m[4]}`), plain(`${m[1]}${m[3]}${m[4]}`)] : [plain(x)];
    };
    const wanted = variants(name);
    const last = (h: string) => (h.split("›").at(-1) ?? "").trim();
    const parts = (h: string) => plain(last(h)).split(/\s+/);
    const exact = rows.find((r) => variants(last(r.heading_path)).some((v) => wanted.includes(v)));
    const first = want.split(" ")[0]!.slice(0, 5);
    // Of the family's headings, the one sharing the most words with the name ("Contact Deity (Nodens)" →
    // "Contact Deity Spells", not "Contact Spells").
    const words = new Set(want.split(" "));
    const shared = (h: string) => parts(h).filter((w) => words.has(w)).length;
    const family = exact ?? (first.length >= 4
      ? rows.filter((r) => parts(r.heading_path)[0]!.startsWith(first) && parts(r.heading_path).length <= 3)
        .sort((a, b) => shared(b.heading_path) - shared(a.heading_path) || a.ord - b.ord)[0]
      : undefined);
    if (!family) return null;
    return { id: family.id, score: 1, vector_rank: null, vector_score: null, lexical_rank: null, heading_path: family.heading_path, page_from: family.page_from, page_to: family.page_to, doc_title: family.doc_title, tokens: family.tokens, text: family.text } as SearchResult;
  }

  async rulesContext(query: string, sourceText: string, sourceLang: Lang, focus?: string, named: string[] = [], phase?: RulesPhase, wide = false): Promise<Block[]> {
    const playLang = this.playLang();
    const digest = phase ? digestFor(this.approvedDigest() ?? "", phase) : this.approvedDigest() ?? "";
    const RB = wide ? { chunks: WIDE_BUDGET.rulesChunks, max: WIDE_BUDGET.rulesChunksMax } : { chunks: BUDGET.rulesChunks, max: BUDGET.rulesChunksMax };
    const found = await this.search(query, { kind: "rules", k: wide ? 12 : 8 });
    // The chapters of a phase not in play stay out (in a fight, not the chase's).
    if (phase) found.results = found.results.filter((r) => !offPhase(r.heading_path, phase));
    // Relevant: semantically close, or the best keyword match (glossary-bridged across languages).
    const isRelevant = (r: (typeof found.results)[number]) => (r.vector_score ?? 0) >= RULES_MIN_COSINE || r.lexical_rank === 1;
    let relevant = found.results.filter(isRelevant);
    // Narrative turns (Riccardo, 22/12/2026: "metti piuttosto più regole che possono aiutarti a masterare la
    // parte narrativa"): after the action's own rules, those of investigation, skills, pushing and Sanity.
    if (wide) {
      const more = (await this.search(NARRATIVE_QUERY, { kind: "rules", k: 10 })).results
        .filter((r) => !(phase && offPhase(r.heading_path, phase)) && !relevant.some((x) => x.id === r.id));
      relevant = [...relevant, ...more];
    }
    let chunks = fit(relevant, RB.chunks, RB.max);
    // The player's own words first (spell test, 20/12/2026): in a fight the combat words of the query
    // buried the rules of the spell being cast. Their best chunk comes first, with room for one more.
    if (focus && focus !== query) {
      // The first of the fused ranking, if its words match (a spell's name is in its heading): the
      // semantic score of a short action is low (0.36 for "Lancio Shrivelling su Elia Moro").
      const words = (x: string) => new Set(x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4));
      const said = words(focus);
      const named = (r: { heading_path: string }) => [...words(r.heading_path.split("›").at(-1) ?? "")].some((w) => said.has(w));
      const best = (await this.search(focus, { kind: "rules", k: 3 })).results.find((r) => isRelevant(r) || ((r.lexical_rank ?? 99) <= 3 && named(r)));
      if (best && !chunks.some((c) => c.id === best.id)) {
        relevant = [best, ...relevant.filter((r) => r.id !== best.id)];
        chunks = fit(relevant, RB.chunks + BUDGET.rulesFocus, RB.max + 1);
      }
    }
    // Named rules (the spells cast in this turn) come before everything else.
    const byName = named.map((n) => this.headingChunk(n)).filter((r): r is SearchResult => !!r && !chunks.some((c) => c.id === r.id));
    if (byName.length) chunks = fit([...byName, ...chunks.filter((c) => !byName.some((b) => b.id === c.id))], RB.chunks + BUDGET.rulesFocus * byName.length, RB.max + byName.length);
    const rulesText = chunks
      .map((r) => `### ${r.doc_title} › ${r.heading_path}${r.page_from ? ` [p. ${r.page_from}]` : ""}\n${r.text}`)
      .join("\n\n");
    const glossary = relevantGlossary(this.approvedGlossary(), query, playLang, `${sourceText}\n${rulesText}`, sourceLang)
      .map((g) => `${g.term_play} = ${g.term_source}`)
      .join("\n");
    return [block("digest_regole", digest, playLang), block("glossario", glossary, playLang), block("regole", rulesText, sourceLang)];
  }

  /**
   * Phase 4: the game's part of a match prompt (8.1, 16.7). `stable` is the cache prefix, identical
   * turn after turn within a chapter (scenario, images, digest, conversion, possible checks); `variable`
   * depends on the query (passages, glossary, retrieved rules).
   * - master: the scenario as for the planner, secrets included.
   * - oog: no scenario text, only the approved narrator excerpt (no secrets), plus the rules.
   * - plan: the scenario only (the Master plan's canon), no rules.
   */
  async gameContext(scenarioId: string | null, opts: { purpose: "master" | "oog" | "plan"; query: string; focus?: string; named?: string[]; phase?: RulesPhase; chapterOrd?: number; focusSectionOrd?: number; wide?: boolean }): Promise<{
    stable: Block[];
    variable: Block[];
    warnings: string[];
  }> {
    const warnings: string[] = [];
    const playLang = this.playLang();
    const stable: Block[] = [];
    const variable: Block[] = [];
    let sourceText = "";
    let sourceLang: Lang = playLang;
    const latest = scenarioId ? this.latestScenarioVersion(scenarioId) : null;
    if (!latest) warnings.push("Partita senza scenario: il Master improvvisa sulle regole");
    else if (!latest.version.complete_at) warnings.push("Scenario non ancora caricato per intero: escluso dal prompt");
    else if (opts.purpose === "oog") {
      const excerpt = latest.version.excerpt_approved_at ? latest.version.narrator_excerpt ?? "" : "";
      if (!excerpt) warnings.push("Estratto per il narratore non approvato: Fuori gioco senza ambientazione");
      stable.push(block("scenario_pubblico", excerpt, playLang));
    } else {
      sourceLang = latest.scenario.lang;
      const sc = await this.scenarioContext(scenarioId!, { chapterOrd: opts.chapterOrd, focusSectionOrd: opts.focusSectionOrd, query: opts.purpose === "master" ? opts.query : undefined, wide: opts.purpose === "master" && opts.wide });
      sourceText = sc.sourceText;
      for (const b of sc.blocks) (b.name === "passi_scenario" ? variable : stable).push(b);
      if (opts.purpose === "master") {
        const chapters = this.isLong(latest.version) ? this.chaptersOf(scenarioId!, latest.version.version) : [];
        const current = chapters.length ? Math.min(Math.max(opts.chapterOrd ?? 0, 0), chapters.length - 1) : null;
        stable.push(...this.imageBlocks(scenarioId!, current));
      }
    }
    if (opts.purpose !== "plan") {
      const rules = await this.rulesContext(opts.query, sourceText, sourceLang, opts.focus, opts.named, opts.phase, opts.purpose === "master" && !!opts.wide);
      const digest = rules.find((b) => b.name === "digest_regole")!;
      if (!digest.text) warnings.push("Digest delle regole non approvato");
      stable.push(digest);
      if (scenarioId) stable.push(block("conversione", this.approvedConversion(scenarioId) ?? "", playLang));
      stable.push(this.rollablesBlock());
      variable.push(...rules.filter((b) => b !== digest));
    }
    return { stable, variable, warnings };
  }

  /**
   * Phase 2 measurement: the planner prompt without character, state, memory and Master plan (they
   * arrive in Phases 3–5). Order follows 16.7 point 5: stable prefix first.
   */
  async plannerContextPreview(scenarioId: string, opts: { chapterOrd?: number; focusSectionOrd?: number; query: string; wide?: boolean }) {
    const { scenario } = this.requireScenario(scenarioId);
    const sc = await this.scenarioContext(scenarioId, opts);
    const rules = await this.rulesContext(opts.query, sc.sourceText, scenario.lang, undefined, [], undefined, !!opts.wide);
    // 16.9: right after <digest_regole>, only for scenarios of another edition.
    const conversion = block("conversione", this.approvedConversion(scenarioId) ?? "", this.playLang());
    rules.splice(rules.findIndex((b) => b.name === "digest_regole") + 1, 0, conversion, this.rollablesBlock());
    const action = block("azione", opts.query, this.playLang());
    const system = block("system", MASTER_V4.text, "it");
    const { version } = this.requireScenario(scenarioId);
    const chapters = this.isLong(version) ? this.chaptersOf(scenarioId, version.version) : [];
    const current = chapters.length ? Math.min(Math.max(opts.chapterOrd ?? 0, 0), chapters.length - 1) : null;
    const images = this.imageBlocks(scenarioId, current);
    const blocks = [system, ...sc.blocks, ...images, ...rules, action];
    return {
      mode: sc.mode,
      blocks: blocks.map((b) => ({ name: b.name, tokens: b.tokens, text: b.text })),
      tokens: blocks.reduce((n, b) => n + b.tokens, 0),
      prompt: render([...sc.blocks, ...images, ...rules, action]),
    };
  }

  // ======================= rules digest (11.11, map-reduce) =======================

  async startDigest(): Promise<number> {
    const docIds = this.sql
      .exec<{ id: string }>("SELECT id FROM documents WHERE kind = 'rules' AND active = 1 ORDER BY created_at")
      .toArray()
      .map((r) => r.id);
    if (!docIds.length) throw new Error("bad_request: nessun manuale di regole caricato");
    return this.jobs.enqueue("digest_rules", { doc_ids: docIds });
  }

  /** Chapters = first segment of heading_path, in reading order; huge chapters split in parts. */
  private chapters(docId: string): { key: string; ord: number; text: string }[] {
    const rows = this.sql
      .exec<{ heading_path: string; text: string; page_from: number | null }>(
        "SELECT heading_path, text, page_from FROM rules_chunks WHERE doc_id = ? ORDER BY ord",
        docId,
      )
      .toArray();
    const out: { key: string; ord: number; text: string }[] = [];
    let current: { name: string; parts: string[]; size: number; part: number } | null = null;
    const flush = () => {
      if (current && current.parts.length) {
        out.push({ key: current.part ? `${current.name} #${current.part + 1}` : current.name, ord: out.length, text: current.parts.join("\n\n") });
      }
    };
    for (const r of rows) {
      const name = r.heading_path.split(CHAPTER_SEP)[0] || "(senza titolo)";
      if (!current || current.name !== name) {
        flush();
        current = { name, parts: [], size: 0, part: 0 };
      } else if (current.size + r.text.length > MAP_PART_CHARS) {
        flush();
        current = { name, parts: [], size: 0, part: current.part + 1 };
      }
      current.parts.push(`[${r.heading_path}${r.page_from ? `, p. ${r.page_from}` : ""}]\n${r.text}`);
      current.size += r.text.length;
    }
    flush();
    return out;
  }

  private async runDigest(p: { doc_ids: string[] }, slice: Slice): Promise<void | "continue"> {
    const lang = this.playLang();
    // Map: one call per chapter, persisted so a retry resumes where it stopped.
    for (const docId of p.doc_ids) {
      for (const ch of this.chapters(docId)) {
        const hash = await sha256Hex(ch.text);
        const done = this.sql
          .exec("SELECT 1 FROM digest_parts WHERE doc_id = ? AND chapter = ? AND source_hash = ?", docId, ch.key, hash)
          .toArray().length;
        if (done) continue;
        const raw = await this.llm("digest_map", DIGEST_MAP_V1, `<capitolo titolo="${ch.key}">\n${ch.text}\n</capitolo>`, 2000, true);
        const parsed = extractJson(raw) as { sintesi?: unknown; glossario?: unknown };
        const summary = typeof parsed.sintesi === "string" ? parsed.sintesi.trim() : "";
        if (Array.isArray(parsed.glossario)) this.proposeGlossary(parsed.glossario as { it?: unknown; orig?: unknown }[]);
        this.sql.exec(
          `INSERT INTO digest_parts (doc_id, chapter, ord, text, tokens, source_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(doc_id, chapter) DO UPDATE SET ord = excluded.ord, text = excluded.text, tokens = excluded.tokens,
             source_hash = excluded.source_hash, created_at = excluded.created_at`,
          docId, ch.key, ch.ord, summary, estimateTokens(summary, lang), hash, now(),
        );
        if (slice.timeUp()) return "continue";
      }
    }
    // Reduce.
    const parts = this.sql
      .exec<{ chapter: string; text: string }>(
        `SELECT chapter, text FROM digest_parts WHERE doc_id IN (${p.doc_ids.map(() => "?").join(",")}) AND text != '' ORDER BY doc_id, ord`,
        ...p.doc_ids,
      )
      .toArray();
    const input = parts.map((x) => `## ${x.chapter}\n${x.text}`).join("\n\n");
    // The prompt version is part of the hash: a new reduce prompt (or budget) regenerates the digest.
    const sourceHash = await sha256Hex(`${DIGEST_REDUCE_V2.version}\n${input}`);
    const existing = this.sql
      .exec<{ source_hash: string; text: string; tokens: number; approved_at: string | null }>(
        "SELECT source_hash, text, tokens, approved_at FROM digests WHERE kind = 'rules'",
      )
      .toArray()[0];
    let digest: string;
    if (existing?.source_hash === sourceHash) {
      // Same chapters: only shorten a digest still over budget and not approved yet.
      if (existing.tokens <= DIGEST_MAX_TOKENS || existing.approved_at) return;
      digest = existing.text;
    } else {
      digest = (await this.llm("digest_reduce", DIGEST_REDUCE_V2, `<sintesi_capitoli>\n${input}\n</sintesi_capitoli>`, 3500, false)).trim();
    }
    if (estimateTokens(digest, lang) > DIGEST_MAX_TOKENS) {
      digest = (await this.llm("digest_shorten", DIGEST_SHORTEN_V2, `<digest>\n${digest}\n</digest>`, 3500, false)).trim();
    }
    this.sql.exec(
      `INSERT INTO digests (kind, text, tokens, source_hash, created_at, approved_at) VALUES ('rules', ?, ?, ?, ?, NULL)
       ON CONFLICT(kind) DO UPDATE SET text = excluded.text, tokens = excluded.tokens, source_hash = excluded.source_hash,
         created_at = excluded.created_at, approved_at = NULL`,
      digest, estimateTokens(digest, lang), sourceHash, now(),
    );
  }

  getDigest() {
    const digest = this.sql.exec("SELECT * FROM digests WHERE kind = 'rules'").toArray()[0] ?? null;
    const parts = this.sql.exec("SELECT doc_id, chapter, ord, tokens, text FROM digest_parts ORDER BY doc_id, ord").toArray();
    return { digest, parts };
  }

  updateDigest(text: string) {
    const lang = this.playLang();
    this.sql.exec(
      `INSERT INTO digests (kind, text, tokens, source_hash, created_at, approved_at) VALUES ('rules', ?, ?, 'manual', ?, NULL)
       ON CONFLICT(kind) DO UPDATE SET text = excluded.text, tokens = excluded.tokens, approved_at = NULL`,
      text, estimateTokens(text, lang), now(),
    );
    return this.getDigest();
  }

  approveDigest() {
    const changed = this.sql.exec("UPDATE digests SET approved_at = ? WHERE kind = 'rules' RETURNING kind", now()).toArray().length;
    if (!changed) throw new Error("bad_request: digest non ancora generato");
    return this.getDigest();
  }

  /** Approved digest text for prompts, or null. */
  approvedDigest(): string | null {
    return (
      this.sql.exec<{ text: string }>("SELECT text FROM digests WHERE kind = 'rules' AND approved_at IS NOT NULL").toArray()[0]?.text ?? null
    );
  }

  approvedGlossary(): GlossaryEntry[] {
    return this.sql
      .exec<GlossaryEntry>("SELECT term_play, term_source FROM glossary WHERE status = 'approved' ORDER BY term_play")
      .toArray();
  }

  // ======================= rollables: every possible check (Riccardo, 19/12/2026) =======================

  /** Headings and the start of each section in the chosen pages: a whole skills chapter fits in one call. */
  private rollablesMaterial(sources: PageSource[]): string {
    return sources
      .flatMap((src) =>
        this.sql
          .exec<{ heading_path: string; text: string; page_from: number | null }>(
            `SELECT heading_path, text, page_from FROM rules_chunks
              WHERE doc_id = ? AND page_from <= ? AND coalesce(page_to, page_from) >= ? ORDER BY ord`,
            src.doc_id, src.page_to, src.page_from,
          )
          .toArray(),
      )
      // A specialisation section lists its sub-skills (Sword 20%, Submachine Gun 15%) in the body: whole text.
      .map((r) => `### ${r.heading_path} [p. ${r.page_from ?? ""}]\n${/speciali[sz]ation/i.test(r.heading_path) ? r.text : r.text.slice(0, 220)}`)
      .join("\n");
  }

  /** Starts the extraction job. Checks first, synchronously. */
  startRollables(sources: PageSource[]): Promise<number> {
    for (const src of sources) this.requireDoc(src.doc_id);
    const chars = this.rollablesMaterial(sources).length;
    if (!chars) throw new Error("bad_request: nessun testo nelle pagine indicate");
    if (chars > 3 * MAP_PART_CHARS) throw new Error("bad_request: troppe pagine: scegli solo caratteristiche e abilità");
    return this.jobs.enqueue("rollables", { sources });
  }

  private async runRollables(p: { sources: PageSource[] }) {
    const material = this.rollablesMaterial(p.sources);
    const glossary = this.approvedGlossary().map((g) => `${g.term_play} = ${g.term_source}`).join("\n");
    const user = `<glossario>\n${glossary}\n</glossario>\n\n<manuale>\n${material}\n</manuale>`;
    const raw = extractJson(await this.llm("rollables", ROLLABLES_V3, user, 6000, true, 0));
    this.saveRollables(normalizeRollables(raw, material), p.sources, null);
  }

  private saveRollables(cat: Omit<RollableCatalog, "sources" | "created_at" | "approved_at">, sources: PageSource[], approvedAt: string | null) {
    this.setSetting("rollables", { ...cat, sources, created_at: now(), approved_at: approvedAt } satisfies RollableCatalog);
  }

  rollables(): RollableCatalog | null {
    return this.setting<RollableCatalog | null>("rollables", null);
  }

  /** The admin edits the list: checked again (bases must be numbers or formulas), approval withdrawn. */
  updateRollables(raw: unknown) {
    const prev = this.rollables();
    const material = prev ? this.rollablesMaterial(prev.sources) : "";
    this.saveRollables(normalizeRollables(raw, material), prev?.sources ?? [], null);
    return this.rollablesView();
  }

  approveRollables() {
    const cat = this.rollables();
    if (!cat) throw new Error("bad_request: catalogo delle prove non ancora generato");
    this.setSetting("rollables", { ...cat, approved_at: now() });
    return this.rollablesView();
  }

  approvedRollables(): RollableCatalog | null {
    const cat = this.rollables();
    return cat?.approved_at ? cat : null;
  }

  /** <prove_possibili>: with what each check is for if it fits the budget, else names and bases only. */
  private rollablesBlock(): Block {
    const cat = this.approvedRollables();
    return cat ? this.renderRollables(cat) : block("prove_possibili", "");
  }

  /** The catalogue with the block the Master will read, for the admin page. */
  rollablesView() {
    const cat = this.rollables();
    if (!cat) return null;
    const b = this.renderRollables(cat);
    return { ...cat, block: { text: b.text, tokens: b.tokens, budget: BUDGET.rollables } };
  }

  private renderRollables(cat: RollableCatalog): Block {
    const name = (r: { nome: string; nome_it: string | null }) => (r.nome_it && r.nome_it !== r.nome ? `${r.nome_it} (${r.nome})` : r.nome);
    const render = (withUse: boolean) =>
      [
        `Caratteristiche, prova 1d100 sotto il valore: ${cat.caratteristiche.map((c) => `${name(c)}${withUse && c.uso ? `: ${c.uso}` : ""}`).join("; ")}.`,
        `Abilità, con il valore base che vale per chi non l'ha sulla scheda: ${cat.abilita
          .map((a) => `${name(a)} ${a.base ?? "–"}${withUse && a.uso ? `: ${a.uso}` : ""}`)
          .join("; ")}.`,
        (cat.tabelle ?? []).length
          ? `Tabelle e durate da tirare: ${cat.tabelle.map((x) => `${name(x)} ${x.dadi}${x.durata ? ` (durata ${x.durata.dadi}${x.durata.unita ? ` ${x.durata.unita}` : ""})` : ""}${withUse && x.uso ? `: ${x.uso}` : ""}`).join("; ")}.`
          : "",
      ]
        .filter(Boolean)
        .join("\n");
    const full = block("prove_possibili", render(true));
    return full.tokens <= BUDGET.rollables ? full : block("prove_possibili", render(false));
  }

  // ======================= characters (Phase 3: 7.1, 7.2, 16.2) =======================

  /** Current template, its version and the draft proposed by the LLM (not active until saved). */
  sheetTemplate(): { version: number | null; template: SheetTemplate | null; draft: { json: string; error: string | null } | null; outdated: number } {
    const row = this.sql
      .exec<{ version: number; template_json: string }>("SELECT version, template_json FROM sheet_templates ORDER BY version DESC LIMIT 1")
      .toArray()[0];
    return {
      version: row?.version ?? null,
      template: row ? (JSON.parse(row.template_json) as SheetTemplate) : null,
      draft: this.setting<{ json: string; error: string | null } | null>("sheet_template_draft", null),
      // Sheets still on an older version of the template: upgradeSheets() moves them.
      outdated: row
        ? this.sql
            .exec<{ n: number }>(
              `SELECT count(*) AS n FROM characters c WHERE c.archived = 0 AND (SELECT s.template_version FROM character_sheets s
                WHERE s.character_id = c.id ORDER BY s.version DESC LIMIT 1) < ?`,
              row.version,
            )
            .one().n
        : 0,
    };
  }

  /**
   * Moves every sheet to the latest template: a new sheet version, derived values computed and the
   * checks redone on the original text. A verified sheet stays verified if no new issue appears.
   */
  upgradeSheets(): { upgraded: number; unverified: string[] } {
    const { version, template } = this.sheetTemplate();
    if (!version || !template) throw new Error("bad_request: manca il modello di scheda");
    const t = parseTemplate(template);
    const ids = this.sql.exec<{ id: string }>("SELECT id FROM characters WHERE archived = 0 ORDER BY created_at").toArray().map((r) => r.id);
    let upgraded = 0;
    const unverified: string[] = [];
    this.ctx.storage.transactionSync(() => {
      for (const id of ids) {
        const prev = this.latestSheet(id);
        if (prev.template_version >= version) continue;
        const { data, report } = checkSheet(t, prev.data, prev.source_text ?? "");
        const key = (i: { path: string; code: string }) => `${i.path}|${i.code}`;
        const old = new Set((prev.report?.issues ?? []).map(key));
        // A character made in the app has no source text: only its own issues count, not "not in the source".
        const fresh = report.issues.filter((i) => !old.has(key(i)) && !(prev.source_text === null && (i.code === "not_found_in_source" || i.code === "derived_not_in_source")));
        const verifiedAt = prev.verified_at && fresh.length === 0 ? prev.verified_at : null;
        if (prev.verified_at && !verifiedAt) unverified.push(this.characterRow(id).name);
        this.insertSheet(id, prev.version + 1, version, data, prev.source_text, report, verifiedAt);
        this.sql.exec("UPDATE characters SET sheet_version = ? WHERE id = ?", prev.version + 1, id);
        upgraded++;
      }
    });
    return { upgraded, unverified };
  }

  private templateVersion(version: number): SheetTemplate {
    const row = this.sql.exec<{ template_json: string }>("SELECT template_json FROM sheet_templates WHERE version = ?", version).toArray()[0];
    if (!row) throw new Error(`not_found: modello di scheda v${version}`);
    return JSON.parse(row.template_json) as SheetTemplate;
  }

  /** Saves a new template version. Old sheets keep the version they were made with. */
  saveSheetTemplate(raw: unknown): { version: number; template: SheetTemplate } {
    const template = parseTemplate(raw);
    const last = this.sheetTemplate();
    if (last.template && JSON.stringify(last.template) === JSON.stringify(template)) return { version: last.version!, template };
    const version = (last.version ?? 0) + 1;
    this.sql.exec("INSERT INTO sheet_templates (version, template_json, created_at) VALUES (?, ?, ?)", version, JSON.stringify(template), now());
    this.sql.exec("DELETE FROM settings WHERE key = 'sheet_template_draft'");
    return { version, template };
  }

  /** 11.7: the LLM proposes a template from an example sheet. Saved as a draft for the admin to fix. */
  async proposeSheetTemplate(sourceText: string): Promise<{ json: string; error: string | null }> {
    const user = `<schema_modello>\n${TEMPLATE_SCHEMA_EXAMPLE}\n</schema_modello>\n\n<sorgente>\n${sourceText}\n</sorgente>`;
    const text = await this.llm("sheet_template", SHEET_TEMPLATE_V3, user, 6000, true, 0);
    let json = text.trim();
    let error: string | null = null;
    try {
      const parsed = extractJson(text);
      json = JSON.stringify(parsed, null, 2);
      parseTemplate(parsed);
    } catch (err) {
      error = (err as Error).message.replace(/^bad_request: /, "");
    }
    const draft = { json, error };
    this.setSetting("sheet_template_draft", draft);
    return draft;
  }

  /**
   * 7.2 + 16.2: imports one character from the text of its sheet (and PDF form fields, if any).
   * The LLM maps the text on the template at temperature 0; deterministic checks write the report.
   * Re-importing the same text returns the existing character.
   */
  importCharacter(input: ImportInput): Promise<{ character: CharacterRow; existing: boolean }> {
    // Checks first, synchronously (see startConversion), then the async part.
    const tpl = this.sheetTemplate();
    if (!tpl.template || !tpl.version) throw new Error("bad_request: manca il modello di scheda: crealo prima nella scheda Personaggi");
    if (input.scenario_id) this.requireScenario(input.scenario_id);
    return this.importCharacterChecked(input, tpl.template, tpl.version);
  }

  private async importCharacterChecked(input: ImportInput, template: SheetTemplate, templateVersion: number) {
    const tpl = { template, version: templateVersion };
    const sourceSha = await sha256Hex(input.source_text.trim());
    const found = this.sql.exec<CharacterRow>("SELECT * FROM characters WHERE source_sha256 = ?", sourceSha).toArray()[0];
    if (found) return { character: found, existing: true };

    const forms = input.form_fields ?? {};
    const formText = Object.keys(forms).length
      ? `\n\n<campi_modulo>\n${Object.entries(forms).map(([k, v]) => `${k}: ${v}`).join("\n")}\n</campi_modulo>`
      : "";
    const user = `<modello>\n${JSON.stringify(tpl.template)}\n</modello>\n\n<sorgente>\n${input.source_text}\n</sorgente>${formText}`;
    const text = await this.llm("sheet_extract", SHEET_EXTRACT_V1, user, 4000, true, 0);
    let raw: unknown;
    try {
      raw = extractJson(text);
    } catch {
      throw new Error("bad_request: l'estrazione non ha restituito un JSON valido: riprova");
    }
    const { data, report } = checkSheet(tpl.template, raw, input.source_text, forms);
    const ident = sheetIdentity(tpl.template, data);
    const id = newId();
    const created = now();
    const count = this.sql.exec<{ n: number }>("SELECT count(*) AS n FROM characters").one().n;
    this.ctx.storage.transactionSync(() => {
      this.sql.exec(
        `INSERT INTO characters (id, name, concept, color, scenario_id, origin, sheet_version, source_name, source_sha256, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
        id, ident.name ?? `Personaggio ${count + 1}`, ident.concept, COLORS[count % COLORS.length]!,
        input.scenario_id ?? null, input.origin ?? "pregen", input.source_name ?? null, sourceSha, created,
      );
      this.insertSheet(id, 1, tpl.version!, data, input.source_text, report, null);
    });
    return { character: this.characterRow(id), existing: false };
  }

  private insertSheet(id: string, version: number, templateVersion: number, data: SheetData, source: string | null, report: ExtractionReport, verifiedAt: string | null) {
    const dataJson = JSON.stringify(data);
    this.sql.exec(
      `INSERT INTO character_sheets (character_id, version, template_version, data_json, source_text, extraction_report_json, verified_at, sha256, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, version, templateVersion, dataJson, source, JSON.stringify(report), verifiedAt, fnv(dataJson), now(),
    );
  }

  private characterRow(id: string): CharacterRow {
    const row = this.sql.exec<CharacterRow>("SELECT * FROM characters WHERE id = ?", id).toArray()[0];
    if (!row) throw new Error("not_found: personaggio");
    return row;
  }

  private latestSheet(id: string) {
    const row = this.sql
      .exec<{ version: number; template_version: number; data_json: string; source_text: string | null; extraction_report_json: string | null; verified_at: string | null; created_at: string }>(
        "SELECT version, template_version, data_json, source_text, extraction_report_json, verified_at, created_at FROM character_sheets WHERE character_id = ? ORDER BY version DESC LIMIT 1",
        id,
      )
      .toArray()[0];
    if (!row) throw new Error("not_found: scheda del personaggio");
    return {
      version: row.version,
      template_version: row.template_version,
      data: JSON.parse(row.data_json) as SheetData,
      source_text: row.source_text,
      report: row.extraction_report_json ? (JSON.parse(row.extraction_report_json) as ExtractionReport) : null,
      verified_at: row.verified_at,
      created_at: row.created_at,
    };
  }

  /** Characters with their check status. `scenarioId` keeps those of that scenario plus the campaign-wide ones. */
  listCharacters(filter: { scenario_id?: string | null; include_archived?: boolean } = {}) {
    const rows = this.sql
      .exec<CharacterRow & { verified_at: string | null; report: string | null }>(
        `SELECT c.*, s.verified_at, s.extraction_report_json AS report FROM characters c
           LEFT JOIN character_sheets s ON s.character_id = c.id AND s.version = c.sheet_version
          WHERE (? = 1 OR c.archived = 0) AND (? IS NULL OR c.scenario_id IS NULL OR c.scenario_id = ?)
          ORDER BY c.created_at, c.name`,
        filter.include_archived ? 1 : 0, filter.scenario_id ?? null, filter.scenario_id ?? null,
      )
      .toArray();
    return rows.map(({ report, source_sha256: _s, ...c }) => ({
      ...c,
      issues: report ? (JSON.parse(report) as ExtractionReport).issues.length : 0,
    }));
  }

  /** Character, latest sheet, report, template and the two renders of 7.4. */
  getCharacter(id: string) {
    const character = this.characterRow(id);
    const sheet = this.latestSheet(id);
    const template = this.templateVersion(sheet.template_version);
    const opts = { name: character.name, concept: character.concept, verified: !!sheet.verified_at };
    // The same state a match starts from: the preview is exactly what the Master gets on turn one.
    const state = initialState(template, sheet.data);
    // With an approved catalogue, the Master also reads the skills at base value, for the acting PC only.
    const cat = this.approvedRollables();
    const base = cat ? baseSkills(cat, template, sheet.data, state) : [];
    const full = renderSheet(template, sheet.data, state, { ...opts, mode: "full" });
    return {
      character,
      sheet,
      template,
      base_skills: base,
      render_full: base.length ? `${full}\n${baseSkillsLine(base)}` : full,
      render_short: renderSheet(template, sheet.data, state, { ...opts, mode: "short" }),
    };
  }

  /**
   * The admin edits the sheet (7.2 point 4): a new version, checked again against the source.
   * `verify` sets verified_at: the admin has compared the two columns.
   */
  updateCharacterSheet(id: string, raw: unknown, verify: boolean) {
    const character = this.characterRow(id);
    const prev = this.latestSheet(id);
    const template = this.templateVersion(prev.template_version);
    const { data, report } = checkSheet(template, raw, prev.source_text ?? "", {});
    const ident = sheetIdentity(template, data);
    const version = prev.version + 1;
    this.ctx.storage.transactionSync(() => {
      this.insertSheet(id, version, prev.template_version, data, prev.source_text, report, verify ? now() : null);
      this.sql.exec(
        "UPDATE characters SET sheet_version = ?, name = ?, concept = ? WHERE id = ?",
        version, ident.name ?? character.name, ident.concept, id,
      );
    });
    return this.getCharacter(id);
  }

  /**
   * A sheet proposal approved by the admin (9.1, 11.4 proposte_scheda): one field "group.field" of the
   * sheet gets a new value, as a new sheet version. The verification stays: the admin approved it.
   */
  setSheetField(id: string, path: string, value: unknown) {
    const prev = this.latestSheet(id);
    const template = this.templateVersion(prev.template_version);
    const [gk, fk] = path.split(".");
    const g = template.groups.find((x) => x.key === gk);
    const f = g?.type !== "list" ? g?.fields?.find((x) => x.key === fk) : undefined;
    if (!g || !f) throw new Error(`bad_request: campo inesistente nella scheda: ${path}`);
    const data = structuredClone(prev.data) as Record<string, Record<string, unknown>>;
    data[gk!] = { ...(data[gk!] ?? {}), [fk!]: value };
    return this.updateCharacterSheet(id, data, !!prev.verified_at);
  }

  /** What a character has learnt by the end of a scenario (match/growth.ts): one new version, the verification stays. */
  growSkills(id: string, grown: { name: string; to: number; rows: { group: string; name: string }[] }[]) {
    const prev = this.latestSheet(id);
    return this.updateCharacterSheet(id, withGrowth(this.templateVersion(prev.template_version), prev.data, grown), !!prev.verified_at);
  }

  /** God mode (Riccardo, 20/12/2026): a list group of the sheet (weapons, equipment) replaced whole. */
  setSheetList(id: string, group: string, items: Record<string, unknown>[]) {
    const prev = this.latestSheet(id);
    const template = this.templateVersion(prev.template_version);
    const g = template.groups.find((x) => x.key === group);
    if (!g || g.type !== "list") throw new Error(`bad_request: la scheda non ha una lista ${group}`);
    const keys = new Set((g.item_fields ?? []).map((f) => f.key));
    const data = structuredClone(prev.data) as Record<string, unknown>;
    data[group] = items.map((it) => Object.fromEntries(Object.entries(it).filter(([k]) => keys.has(k))));
    return this.updateCharacterSheet(id, data, !!prev.verified_at);
  }

  updateCharacterMeta(id: string, patch: { color?: string; scenario_id?: string | null; archived?: boolean }) {
    this.characterRow(id);
    if (patch.scenario_id) this.requireScenario(patch.scenario_id);
    if (patch.color !== undefined) this.sql.exec("UPDATE characters SET color = ? WHERE id = ?", patch.color, id);
    if (patch.scenario_id !== undefined) this.sql.exec("UPDATE characters SET scenario_id = ? WHERE id = ?", patch.scenario_id, id);
    if (patch.archived !== undefined) this.sql.exec("UPDATE characters SET archived = ? WHERE id = ?", patch.archived ? 1 : 0, id);
    return this.characterRow(id);
  }

  /** What a match needs to play a character: identity, template and sheet. Never archived ones. */
  characterForPlay(id: string): PlayCharacter | null {
    const c = this.sql.exec<CharacterRow>("SELECT * FROM characters WHERE id = ? AND archived = 0", id).toArray()[0];
    if (!c || !c.sheet_version) return null;
    const sheet = this.latestSheet(id);
    return {
      id: c.id, name: c.name, concept: c.concept, color: c.color, scenario_id: c.scenario_id,
      template: this.templateVersion(sheet.template_version), data: sheet.data, verified: !!sheet.verified_at,
      owner_hash: c.owner_hash ?? null,
    };
  }

  // ======================= custom characters (Riccardo, 21/12/2026) =======================

  /** The admin's rules of character creation, from the rulebook (never in the repository). */
  creationRules(): { rules: CreationRules | null } {
    return { rules: this.setting<CreationRules | null>("creation_rules", null) };
  }

  saveCreationRules(raw: unknown): { rules: CreationRules } {
    const rules = parseCreationRules(raw, this.sheetTemplate().template);
    this.setSetting("creation_rules", rules);
    return { rules };
  }

  private creationContext() {
    const rules = this.setting<CreationRules | null>("creation_rules", null);
    const tpl = this.sheetTemplate();
    const cat = this.approvedRollables();
    if (!rules || !tpl.template || !tpl.version || !cat) {
      throw new Error("bad_request: in questa campagna non si possono ancora creare personaggi: mancano le regole di creazione, il modello di scheda o l'elenco delle abilità approvato");
    }
    return { rules, template: tpl.template, version: tpl.version, catalog: cat.abilita };
  }

  private draftOf(playerHash: string): Draft | null {
    const row = this.sql.exec<{ draft_json: string }>("SELECT draft_json FROM creation_drafts WHERE player_hash = ?", playerHash).toArray()[0];
    return row ? (JSON.parse(row.draft_json) as Draft) : null;
  }

  /** What the creation page needs: the rules, the template, the skills with their base, the draft. */
  creationInfo(playerHash: string) {
    const rules = this.setting<CreationRules | null>("creation_rules", null);
    const tpl = this.sheetTemplate();
    const cat = this.approvedRollables();
    const ready = !!(rules && tpl.template && cat);
    return {
      ready,
      rules: ready ? rules : null,
      template: ready ? tpl.template : null,
      skills: ready ? cat!.abilita.map((a) => ({ nome: a.nome, nome_it: a.nome_it, base: a.base })) : [],
      draft: this.draftOf(playerHash),
      mine: this.sql
        .exec<{ id: string; name: string }>("SELECT id, name FROM characters WHERE owner_hash = ? AND archived = 0 ORDER BY created_at", playerHash)
        .toArray(),
    };
  }

  /** Rolls every die of a new character once. A draft already started is kept: no rerolls. */
  creationStart(playerHash: string, method: Method, age: number | null): Draft {
    const { rules } = this.creationContext();
    const have = this.draftOf(playerHash);
    if (have) return have;
    const draft = startDraft(rules, method, age, this.creationRng, now());
    this.sql.exec("INSERT INTO creation_drafts (player_hash, draft_json, created_at) VALUES (?, ?, ?)", playerHash, JSON.stringify(draft), draft.created_at);
    return draft;
  }

  creationRng: Rng = cryptoRng;

  /** The sheet as it stands, with what is still missing or wrong. */
  creationPreview(playerHash: string, choices: Choices) {
    const { rules, template, catalog } = this.creationContext();
    const draft = this.draftOf(playerHash);
    if (!draft) throw new Error("bad_request: prima tira o scegli le caratteristiche");
    const built = buildCharacter(rules, template, catalog, draft, choices);
    return { ...built, render: renderSheet(template, built.data, initialState(template, built.data), { mode: "full", name: String(choices.name ?? ""), concept: choices.concept ?? null, verified: true }) };
  }

  /** Saves the character: playable at once in every match of the campaign, by its owner only. */
  creationCreate(playerHash: string, choices: Choices): { character: CharacterRow } {
    const { rules, template, version, catalog } = this.creationContext();
    const draft = this.draftOf(playerHash);
    if (!draft) throw new Error("bad_request: prima tira o scegli le caratteristiche");
    const built = buildCharacter(rules, template, catalog, draft, choices);
    if (built.issues.length) throw new Error(`bad_request: ${built.issues.slice(0, 5).join("; ")}`);
    const ident = sheetIdentity(template, built.data);
    const id = newId();
    const created = now();
    const count = this.sql.exec<{ n: number }>("SELECT count(*) AS n FROM characters").one().n;
    const report: ExtractionReport = { issues: [], form_fields_used: 0, checked_at: created };
    this.ctx.storage.transactionSync(() => {
      this.sql.exec(
        `INSERT INTO characters (id, name, concept, color, scenario_id, origin, sheet_version, source_name, source_sha256, created_at, owner_hash)
         VALUES (?, ?, ?, ?, NULL, 'custom', 1, ?, NULL, ?, ?)`,
        id, ident.name ?? `Personaggio ${count + 1}`, ident.concept, COLORS[count % COLORS.length]!, "creato nell'app", created, playerHash,
      );
      this.insertSheet(id, 1, version, built.data, null, report, created);
      this.sql.exec("DELETE FROM creation_drafts WHERE player_hash = ?", playerHash);
    });
    return { character: this.characterRow(id) };
  }


  // ======================= copy to another server (Riccardo, 21/12/2026) =======================
  // Production starts empty: tools/copy_campaign.py moves a whole campaign (documents, rules index with
  // embeddings, digest, scenarios and their preparation, glossary, images, characters) table by table,
  // with the same ids inside the campaign. Matches, players, jobs and usage are not copied.

  /** Tables to copy, in creation order (referenced tables first), with their row counts. */
  copyManifest(): { title: string; game: GameId; schema_version: number; pending_jobs: number; tables: { name: string; fts: boolean; rows: number }[] } {
    const info = this.info();
    const pending = this.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM jobs WHERE status IN ('queued','running')").one().n;
    return {
      title: info.title,
      game: info.game,
      schema_version: info.schema_version,
      pending_jobs: pending,
      tables: this.copyTables().map((t) => ({ ...t, rows: this.sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM "${t.name}"`).one().n })),
    };
  }

  private copyTables(): { name: string; fts: boolean }[] {
    const all = this.sql.exec<{ name: string; sql: string | null }>("SELECT name, sql FROM sqlite_master WHERE type = 'table' ORDER BY rowid").toArray();
    const fts = all.filter((t) => /^CREATE VIRTUAL TABLE/i.test(t.sql ?? "")).map((t) => t.name);
    const skip = new Set(["meta", "jobs", "usage_log", "sqlite_sequence"]);
    return all
      .filter((t) => !skip.has(t.name) && !t.name.startsWith("_") && !t.name.startsWith("sqlite_") && !fts.some((f) => t.name.startsWith(`${f}_`)))
      .map((t) => ({ name: t.name, fts: fts.includes(t.name) }));
  }

  private copyTable(name: string): { name: string; fts: boolean } {
    const t = this.copyTables().find((x) => x.name === name);
    if (!t) throw new Error(`unknown table: ${name}`);
    return t;
  }

  /** One page of a table, as JSON text: rows after the given rowid, at least one, about maxBytes in all. */
  copyExport(table: string, after: number, maxBytes: number): string {
    const t = this.copyTable(table);
    const cur = this.sql.exec<Record<string, SqlStorageValue>>(`SELECT rowid AS __rowid, * FROM "${t.name}" WHERE rowid > ? ORDER BY rowid LIMIT 2000`, after);
    const rows: string[] = [];
    let size = 0;
    let last = after;
    let more = false;
    for (const row of cur) {
      if (rows.length && size >= maxBytes) {
        more = true;
        break;
      }
      const enc: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(row)) enc[k] = v instanceof ArrayBuffer ? { $b64: b64(new Uint8Array(v)) } : v;
      const text = JSON.stringify(enc);
      rows.push(text);
      size += text.length;
      last = Number(row.__rowid);
    }
    if (!more && rows.length === 2000) more = true;
    return `{"rows":[${rows.join(",")}],"next":${more ? last : "null"}}`;
  }

  /** Opens an import: only into a campaign with no content yet, or one whose import is still open. */
  copyBegin(sourceSchema: number, sourceGame: GameId): "ok" | "not_empty" | "schema_mismatch" | "wrong_game" {
    const info = this.info();
    if (sourceGame !== info.game) return "wrong_game";
    if (sourceSchema !== info.schema_version) return "schema_mismatch";
    if (getMeta(this.sql, "import_open") === "1") return "ok";
    const used = ["documents", "scenarios", "characters", "images", "pk_entries"].some((tb) => this.sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM ${tb}`).one().n > 0);
    if (used) return "not_empty";
    setMeta(this.sql, "import_open", "1");
    return "ok";
  }

  /** Writes a page from copyExport. Repeating a page is harmless: same rowid or key replaces the row. */
  copyImport(table: string, body: string): { written: number } | "closed" {
    if (getMeta(this.sql, "import_open") !== "1") return "closed";
    const t = this.copyTable(table);
    const page = JSON.parse(body) as { rows: Record<string, unknown>[] };
    const cols = new Set(this.sql.exec<{ name: string }>(`SELECT name FROM pragma_table_info('${t.name}')`).toArray().map((c) => c.name));
    this.ctx.storage.transactionSync(() => {
      for (const row of page.rows) {
        const keys = Object.keys(row).filter((k) => k !== "__rowid" && cols.has(k));
        const vals = keys.map((k) => {
          const v = row[k];
          return v && typeof v === "object" && "$b64" in v ? unb64(String((v as { $b64: string }).$b64)).buffer : (v as SqlStorageValue);
        });
        if (t.fts) {
          this.sql.exec(`DELETE FROM "${t.name}" WHERE rowid = ?`, Number(row.__rowid));
          this.sql.exec(`INSERT INTO "${t.name}" (rowid, ${keys.map((k) => `"${k}"`).join(", ")}) VALUES (?, ${keys.map(() => "?").join(", ")})`, Number(row.__rowid), ...vals);
        } else {
          this.sql.exec(`INSERT OR REPLACE INTO "${t.name}" (${keys.map((k) => `"${k}"`).join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`, ...vals);
        }
      }
    });
    return { written: page.rows.length };
  }

  copyEnd(): CampaignInfo {
    this.sql.exec("DELETE FROM meta WHERE key = 'import_open'");
    return this.info();
  }

  // ======================= Pokérole data (games/pokerole/data.ts) =======================

  pkOverview() {
    return this.pk.overview();
  }

  pkState() {
    return this.pk.state();
  }

  pkPutEntries(kind: Kind, rows: { hash: string; data: Record<string, unknown> }[]) {
    return this.pk.putEntries(kind, rows);
  }

  async pkPutImages(images: PkImage[]) {
    return this.pk.putImages(images);
  }

  pkFinish(ids: Record<Kind, string[]>, doubts: Doubt[]) {
    return this.pk.finish(ids, doubts);
  }

  pkSettle(id: number, settled: boolean) {
    return this.pk.settle(id, settled);
  }

  pkList(kind: Kind) {
    return this.pk.list(kind);
  }

  // As JSON text: the RPC types cannot follow an open record.
  pkEntry(kind: Kind, id: string): string | null {
    const e = this.pk.entry(kind, id);
    return e && JSON.stringify(this.pkShown(kind, e));
  }
  /** A move with the drawings of the rulebook, and what each means. */
  private pkShown<T extends { entry: object }>(kind: Kind, e: T) {
    return kind === "moves" ? { ...e, keywords: shown(e.entry as MoveEntry).keywords } : e;
  }

  pkEdit(kind: Kind, id: string, patch: Record<string, unknown> | null): { json: string } | { error: string } | null {
    const e = this.pk.edit(kind, id, patch);
    return e && ("error" in e ? { error: String(e.error) } : { json: JSON.stringify(this.pkShown(kind, e as { entry: object })) });
  }

  pkStarters() {
    return this.pk.starters();
  }

  pkPick(ids: Partial<Record<Kind, string[]>> & { fight?: boolean }) {
    return this.pk.pick(ids);
  }

  async pkSomeSpecies(ranks: string[], n: number): Promise<string[]> {
    return this.pk.someSpecies(ranks, n);
  }

  async pkMeet(q: { names: string[]; named?: string[]; types: string[]; ranks: string[]; region: string; n: number; legends: boolean }): Promise<string[]> {
    return this.pk.meet(q);
  }

  async pkNamed(kind: Kind, names: string[]): Promise<(string | null)[]> {
    return names.map((n) => this.pk.named(kind, n));
  }

  async pkSpeciesIn(texts: string[]): Promise<string[][]> {
    return texts.map((t) => this.pk.speciesIn(t));
  }

  async pkLine(species: string): Promise<string> {
    return this.pk.line(species);
  }

  async pkTeachable(types: string[], power: "supporto" | "base" | "potente"): Promise<string[]> {
    return this.pk.teachable(types, power);
  }

  pkShop() {
    return this.pk.shop();
  }

  pkImage(sha: string) {
    return this.pk.image(sha);
  }

  pkIcon(key: string) {
    return this.pk.icon(key);
  }

  // The people of the setting and the sprites (games/pokerole/people.ts).
  pkPeopleState() {
    return this.people.state();
  }
  pkPutPeople(people: { hash: string; data: Person }[], sprites: { hash: string; data: Sprite }[]) {
    return this.people.put(people, sprites);
  }
  pkKeepPeople(people: string[], sprites: string[]) {
    return this.people.keep(people, sprites);
  }
  pkGallery() {
    return this.people.gallery();
  }
  pkFace(key: string) {
    return this.people.face(key);
  }
  pkSprite(key: string) {
    return this.people.sprite(key);
  }
  // Adventures and ready-made characters (games/pokerole/adventures.ts).
  private pkConfig() {
    return this.info().game_settings as unknown as PokeroleSettings;
  }
  pkAdventures() {
    return this.adventures.list();
  }
  pkAdventure(id: string): Adventure | null {
    return this.adventures.adventure(id);
  }
  pkPutAdventure(id: string | null, a: Omit<Adventure, "id">): string | null {
    return this.adventures.putAdventure(id, a);
  }
  pkDropAdventure(id: string): boolean {
    return this.adventures.dropAdventure(id);
  }
  pkPremades(adventure: string | null): string {
    return JSON.stringify(this.adventures.cards(adventure, true));
  }
  pkPremade(id: string): string | null {
    const p = this.adventures.premade(id);
    return p && JSON.stringify(p);
  }
  pkPutPremade(id: string | null, x: PremadeInput) {
    return this.adventures.putPremade(id, x, this.pkConfig().starting_rank);
  }
  pkGrowPremade(id: string, species: string, rank: Rank) {
    return this.adventures.addPokemon(id, species, rank, Math.random);
  }
  pkDropPremade(id: string): boolean {
    return this.adventures.dropPremade(id);
  }
  pkPremadePack(id: string): string | null {
    const p = this.adventures.pack(id, this.pkConfig());
    return p && JSON.stringify(p);
  }
  pkAnyStarter(species: string, rank: Rank): string | null {
    return this.adventures.starter(species, rank, Math.random);
  }
  async pkAround(q: Around): Promise<{ here: (Person & { mons: string[] })[]; near: Person[] }> {
    const { here, near } = around(this.people.all(), q);
    return { here: here.map((p) => ({ ...p, mons: this.pk.titles(p.team) })), near };
  }
  async pkCast(names: Known[], q: Around): Promise<{ name: string; person: Person | null; face: Face | null }[]> {
    return this.people.cast(names, q);
  }

  // ======================= jobs & usage =======================

  listJobs() {
    return this.jobs.list();
  }

  retryJob(id: number) {
    return this.jobs.retry(id);
  }

  usageSummary() {
    return this.sql
      .exec(
        `SELECT role, count(*) AS calls, sum(ok) AS ok, sum(prompt_tokens) AS prompt_tokens,
                sum(completion_tokens) AS completion_tokens, sum(cached_tokens) AS cached_tokens,
                sum(estimated_prompt_tokens) AS estimated_prompt_tokens, round(sum(cost_usd), 6) AS cost_usd,
                avg(latency_ms) AS avg_latency_ms
           FROM usage_log GROUP BY role ORDER BY role`,
      )
      .toArray();
  }
}

function b64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function unb64(text: string): Uint8Array {
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
