import type { Migration } from "./migrate";

// Every DO type has its own ordered list. Never edit a shipped migration: append a new one.
// `meta` is created by the runner itself.

export const DIRECTORY_MIGRATIONS: readonly Migration[] = [
  // v1 — plan 6.1, plus: invites.id (to revoke one invite by id) and members (who joined which campaign).
  `
  CREATE TABLE campaigns (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, created_at TEXT NOT NULL,
    archived INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE matches (
    id TEXT PRIMARY KEY, campaign_id TEXT NOT NULL REFERENCES campaigns(id), title TEXT NOT NULL,
    created_at TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0);
  CREATE INDEX matches_by_campaign ON matches(campaign_id);
  CREATE TABLE invites (
    id TEXT PRIMARY KEY, campaign_id TEXT NOT NULL REFERENCES campaigns(id),
    token_hash TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL, revoked_at TEXT);
  CREATE TABLE members (
    campaign_id TEXT NOT NULL REFERENCES campaigns(id), player_key_hash TEXT NOT NULL,
    joined_at TEXT NOT NULL, PRIMARY KEY (campaign_id, player_key_hash));
  `,
];

export const CAMPAIGN_MIGRATIONS: readonly Migration[] = [
  // v1 — Phase 1 subset of plan 6.2. Documents, rules, scenarios (16.1), characters arrive in later phases.
  `
  CREATE TABLE settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL);
  `,
  // v2 — Phase 2: documents, rules index, digest, scenarios (16.1), glossary (16.5), jobs, usage.
  `
  CREATE TABLE documents (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('rules','scenario','sheet','other')),
    title TEXT NOT NULL, source_name TEXT, pages INTEGER, sha256 TEXT NOT NULL UNIQUE,
    lang TEXT NOT NULL DEFAULT 'it' CHECK (lang IN ('it','en')),
    active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
  CREATE TABLE rules_chunks (
    id INTEGER PRIMARY KEY, doc_id TEXT NOT NULL REFERENCES documents(id), ord INTEGER NOT NULL,
    heading_path TEXT NOT NULL, page_from INTEGER, page_to INTEGER, text TEXT NOT NULL,
    tokens INTEGER NOT NULL, sha256 TEXT NOT NULL UNIQUE,
    emb BLOB, emb_scale REAL, emb_model TEXT);
  CREATE INDEX rules_chunks_by_doc ON rules_chunks(doc_id, ord);
  CREATE VIRTUAL TABLE rules_fts USING fts5(stems, heading_stems, tokenize = 'unicode61 remove_diacritics 2');
  CREATE TABLE digests (
    kind TEXT PRIMARY KEY, text TEXT NOT NULL, tokens INTEGER NOT NULL, source_hash TEXT NOT NULL,
    created_at TEXT NOT NULL, approved_at TEXT);
  CREATE TABLE digest_parts (
    doc_id TEXT NOT NULL, chapter TEXT NOT NULL, ord INTEGER NOT NULL, text TEXT NOT NULL,
    tokens INTEGER NOT NULL, source_hash TEXT NOT NULL, created_at TEXT NOT NULL,
    PRIMARY KEY (doc_id, chapter));
  CREATE TABLE scenarios (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, doc_id TEXT REFERENCES documents(id),
    page_from INTEGER, page_to INTEGER, lang TEXT NOT NULL DEFAULT 'it', summary TEXT,
    created_at TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0);
  -- 16.7: the scenario text is never summarized. A version is the ordered set of its sections, uploaded
  -- in batches WITHOUT overlap, so joining them gives back the original text.
  CREATE TABLE scenario_versions (
    scenario_id TEXT NOT NULL REFERENCES scenarios(id), version INTEGER NOT NULL,
    content_sha256 TEXT NOT NULL, expected_sections INTEGER NOT NULL,
    full_tokens INTEGER, complete_at TEXT,
    narrator_excerpt TEXT, excerpt_approved_at TEXT, created_at TEXT NOT NULL,
    PRIMARY KEY (scenario_id, version));
  CREATE TABLE scenario_sections (
    id INTEGER PRIMARY KEY, scenario_id TEXT NOT NULL, version INTEGER NOT NULL, ord INTEGER NOT NULL,
    chapter TEXT NOT NULL, heading_path TEXT NOT NULL, page_from INTEGER, page_to INTEGER, text TEXT NOT NULL,
    tokens INTEGER NOT NULL, secret INTEGER NOT NULL DEFAULT 1, sha256 TEXT NOT NULL,
    emb BLOB, emb_scale REAL, emb_model TEXT,
    UNIQUE (scenario_id, version, ord));
  CREATE INDEX scenario_sections_by_scenario ON scenario_sections(scenario_id, version, ord);
  CREATE VIRTUAL TABLE scenario_fts USING fts5(stems, tokenize = 'unicode61 remove_diacritics 2');
  -- Long campaigns only (over 20,000 tokens): per-chapter index lines and reference sheets, extracted not condensed.
  CREATE TABLE scenario_chapters (
    scenario_id TEXT NOT NULL, version INTEGER NOT NULL, ord INTEGER NOT NULL, title TEXT NOT NULL,
    page_from INTEGER, page_to INTEGER, tokens INTEGER NOT NULL,
    index_text TEXT, source_hash TEXT, extracted_at TEXT, approved_at TEXT,
    PRIMARY KEY (scenario_id, version, ord));
  CREATE TABLE scenario_reference (
    id INTEGER PRIMARY KEY, scenario_id TEXT NOT NULL, version INTEGER NOT NULL, chapter_ord INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('npc','place','clue','secret','item','other')),
    name TEXT NOT NULL, page INTEGER, text TEXT NOT NULL, tokens INTEGER NOT NULL);
  CREATE INDEX scenario_reference_by_chapter ON scenario_reference(scenario_id, version, chapter_ord);
  CREATE TABLE glossary (
    term_play TEXT NOT NULL, term_source TEXT NOT NULL, note TEXT,
    status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','approved','rejected')),
    created_at TEXT NOT NULL, PRIMARY KEY (term_play, term_source));
  CREATE TABLE jobs (
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL, payload_json TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('queued','running','done','failed')) DEFAULT 'queued',
    attempts INTEGER NOT NULL DEFAULT 0, run_after TEXT NOT NULL, last_error TEXT,
    created_at TEXT NOT NULL, finished_at TEXT);
  CREATE TABLE usage_log (
    id INTEGER PRIMARY KEY, turn_id INTEGER, role TEXT NOT NULL, prompt_version TEXT, model TEXT NOT NULL,
    provider TEXT, prompt_tokens INTEGER, completion_tokens INTEGER, cached_tokens INTEGER,
    reasoning_tokens INTEGER, estimated_prompt_tokens INTEGER, cost_usd REAL, est_cost_usd REAL,
    latency_ms INTEGER, ok INTEGER NOT NULL, error TEXT, created_at TEXT NOT NULL);
  `,
  // v3 — Phase 2: rules edition and conversion block (16.9), handouts, maps and images (16.8).
  `
  ALTER TABLE scenarios ADD COLUMN rules_edition TEXT;
  CREATE TABLE conversions (
    scenario_id TEXT PRIMARY KEY REFERENCES scenarios(id), sources_json TEXT NOT NULL,
    text TEXT NOT NULL, tokens INTEGER NOT NULL, source_hash TEXT NOT NULL,
    created_at TEXT NOT NULL, approved_at TEXT);
  -- Never shown to players unless kind = 'player' AND approved (16.8 point 2).
  CREATE TABLE images (
    id TEXT PRIMARY KEY, doc_id TEXT REFERENCES documents(id), source_name TEXT,
    page INTEGER NOT NULL, ord INTEGER NOT NULL DEFAULT 0,
    kind TEXT NOT NULL CHECK (kind IN ('player','keeper','illustration')),
    label TEXT, caption TEXT, description TEXT,
    scenario_id TEXT REFERENCES scenarios(id), chapter_ord INTEGER,
    mime TEXT NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, bytes INTEGER NOT NULL,
    sha256 TEXT NOT NULL UNIQUE, data BLOB NOT NULL, approved_at TEXT, created_at TEXT NOT NULL);
  CREATE INDEX images_by_scenario ON images(scenario_id, kind, chapter_ord);
  `,
  // v4 — Phase 2: maps as places (16.8). category says how the image is used at the table; place is the
  // location as the scenario names it; chapters (",19,36,") replaces chapter_ord: NULL = whole campaign.
  `
  ALTER TABLE images ADD COLUMN category TEXT NOT NULL DEFAULT 'handout' CHECK (category IN ('handout','map','prop'));
  ALTER TABLE images ADD COLUMN place TEXT;
  ALTER TABLE images ADD COLUMN chapters TEXT;
  UPDATE images SET chapters = ',' || chapter_ord || ',' WHERE chapter_ord IS NOT NULL;
  `,
];

export const MATCH_MIGRATIONS: readonly Migration[] = [
  // v1 — Phase 1: only meta (campaign_id, title, hf_session_id, plan_mode, scenario_id).
  // Seats, turns, messages, memory... arrive in Phases 3-4.
  `SELECT 1;`,
];
