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
  // v2 — login by name, no password (Riccardo, 20/12/2026: "un login per nome senza password, tanto è
  // giocato tra amici"). A member has a name in the campaign; another browser that opens a valid invite
  // and picks that name becomes the same player: its key is an alias of the member's key.
  `
  ALTER TABLE members ADD COLUMN display_name TEXT;
  CREATE TABLE key_aliases (alias_hash TEXT PRIMARY KEY, player_hash TEXT NOT NULL, created_at TEXT NOT NULL);
  `,
  // v3 — push notifications (Riccardo, 21/12/2026): one row per browser that turned them on.
  `
  CREATE TABLE push_subs (endpoint TEXT PRIMARY KEY, player_hash TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE INDEX push_subs_player ON push_subs (player_hash);
  `,
  // v4 — a second game (docs/PIANO_POKEROLE.md, 23/12/2026): the campaigns made so far are Cthulhu.
  `
  ALTER TABLE campaigns ADD COLUMN game TEXT NOT NULL DEFAULT 'coc7' CHECK (game IN ('coc7','pokerole3'));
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
  // v5 — Phase 3: sheet templates and the character registry (7.1, 7.2, 16.2). character_chunks and
  // character_profiles arrive with memory in Phase 4. source_sha256 makes a re-import idempotent.
  `
  CREATE TABLE sheet_templates (version INTEGER PRIMARY KEY, template_json TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE TABLE characters (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, concept TEXT, color TEXT,
    scenario_id TEXT REFERENCES scenarios(id),
    origin TEXT NOT NULL DEFAULT 'pregen' CHECK (origin IN ('pregen','custom','sequel')),
    sheet_version INTEGER, copied_from TEXT, source_name TEXT, source_sha256 TEXT UNIQUE,
    created_at TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE character_sheets (
    character_id TEXT NOT NULL REFERENCES characters(id), version INTEGER NOT NULL,
    template_version INTEGER NOT NULL, data_json TEXT NOT NULL, source_text TEXT,
    extraction_report_json TEXT, verified_at TEXT, sha256 TEXT NOT NULL, created_at TEXT NOT NULL,
    PRIMARY KEY (character_id, version));
  `,
  // v6 — custom characters (Riccardo, 21/12/2026): the player who made one is its owner (nobody else takes
  // its seat); a draft keeps the dice rolled for the character being made, one per player.
  `
  ALTER TABLE characters ADD COLUMN owner_hash TEXT;
  CREATE TABLE creation_drafts (player_hash TEXT PRIMARY KEY, draft_json TEXT NOT NULL, created_at TEXT NOT NULL);
  `,
  // v7 — Pokérole's data (docs/PIANO_POKEROLE.md, 8): species, moves, abilities and items as imported
  // (data_json), the admin's corrections kept apart so that a new import does not lose them (edit_json), and
  // the row of the list ready to be sent (card_json). Pictures are named after the hash of their bytes.
  `
  CREATE TABLE pk_entries (
    kind TEXT NOT NULL CHECK (kind IN ('species','moves','abilities','items')), id TEXT NOT NULL, ord INTEGER NOT NULL,
    hash TEXT NOT NULL, data_json TEXT NOT NULL, edit_json TEXT, card_json TEXT NOT NULL, PRIMARY KEY (kind, id));
  CREATE TABLE pk_images (
    sha256 TEXT PRIMARY KEY, mime TEXT NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, bytes INTEGER NOT NULL, data BLOB NOT NULL);
  CREATE TABLE pk_doubts (
    id INTEGER PRIMARY KEY, key TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, who TEXT NOT NULL, page INTEGER NOT NULL,
    text TEXT NOT NULL, settled_at TEXT);
  `,
  // v8 — the pictures of the moves' keywords, found by their key (docs/PIANO_POKEROLE.md, phase 8).
  `
  ALTER TABLE pk_images ADD COLUMN icon TEXT;
  `,
  // v9 — the well-known people of the setting and the sprites of trainers (games/pokerole/people.ts).
  `
  CREATE TABLE pk_people (id TEXT PRIMARY KEY, hash TEXT NOT NULL, data_json TEXT NOT NULL);
  CREATE TABLE pk_sprites (key TEXT PRIMARY KEY, hash TEXT NOT NULL, sha256 TEXT NOT NULL, data_json TEXT NOT NULL);
  `,
  // v10 — Pokérole's adventures and ready-made characters (games/pokerole/adventures.ts).
  `
  CREATE TABLE pk_adventures (id TEXT PRIMARY KEY, data_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE TABLE pk_premades (id TEXT PRIMARY KEY, data_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  `,
];

export const MATCH_MIGRATIONS: readonly Migration[] = [
  // v1 — Phase 1: only meta (campaign_id, title, hf_session_id, plan_mode, scenario_id).
  `SELECT 1;`,
  // v2 — Phase 3: seats (7.6), messages, rolls (10.4, turn_id NULL for a /roll outside a turn, plus the
  // d100 level of 16.5), character_state and its history (7.3). Turns and memory arrive in Phase 4.
  `
  CREATE TABLE seats (
    character_id TEXT PRIMARY KEY, player_key_hash TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL, claimed_at TEXT NOT NULL, last_seen_at TEXT NOT NULL);
  CREATE TABLE messages (
    id INTEGER PRIMARY KEY, turn_id INTEGER,
    role TEXT NOT NULL CHECK (role IN ('player','master','oog_question','oog_answer','system','tuning')),
    character_id TEXT, display_name TEXT, content TEXT NOT NULL, created_at TEXT NOT NULL,
    hidden INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE rolls (
    id INTEGER PRIMARY KEY, turn_id INTEGER, check_id TEXT NOT NULL, character_id TEXT,
    label TEXT NOT NULL, expression TEXT NOT NULL, resolved_expression TEXT NOT NULL,
    dice_json TEXT NOT NULL, total INTEGER NOT NULL, comparison TEXT, target INTEGER,
    outcome TEXT CHECK (outcome IN ('success','failure','none')), outcome_level TEXT,
    message_id INTEGER, created_at TEXT NOT NULL);
  CREATE TABLE character_state (
    character_id TEXT NOT NULL, key TEXT NOT NULL, value_json TEXT NOT NULL, updated_turn_id INTEGER,
    PRIMARY KEY (character_id, key));
  CREATE TABLE character_state_history (
    id INTEGER PRIMARY KEY, turn_id INTEGER, character_id TEXT NOT NULL, key TEXT NOT NULL,
    old_json TEXT, new_json TEXT, source TEXT NOT NULL CHECK (source IN ('dice','archivist','admin','init')),
    reason TEXT, created_at TEXT NOT NULL);
  `,
  // v3 — Phase 3, Luck and pushed rolls (rulebook pp. 84–86, 99; Riccardo, 19/12/2026): a d100 check
  // waits for the player's choice (status pending → final), and the state history accepts the sources
  // 'sheet' (a corrected sheet fills an empty value) and 'luck' (Luck points spent).
  `
  CREATE TABLE character_state_history_v3 (
    id INTEGER PRIMARY KEY, turn_id INTEGER, character_id TEXT NOT NULL, key TEXT NOT NULL,
    old_json TEXT, new_json TEXT,
    source TEXT NOT NULL CHECK (source IN ('dice','archivist','admin','init','sheet','luck')),
    reason TEXT, created_at TEXT NOT NULL);
  INSERT INTO character_state_history_v3 SELECT id, turn_id, character_id, key, old_json, new_json, source, reason, created_at
    FROM character_state_history;
  DROP TABLE character_state_history;
  ALTER TABLE character_state_history_v3 RENAME TO character_state_history;
  ALTER TABLE rolls ADD COLUMN status TEXT NOT NULL DEFAULT 'final'
    CHECK (status IN ('pending','push_requested','pushed','final'));
  ALTER TABLE rolls ADD COLUMN kind TEXT;
  ALTER TABLE rolls ADD COLUMN options_json TEXT;
  ALTER TABLE rolls ADD COLUMN luck_spent INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE rolls ADD COLUMN pushed_from INTEGER;
  ALTER TABLE rolls ADD COLUMN push_reason TEXT;
  ALTER TABLE rolls ADD COLUMN push_warning TEXT;
  ALTER TABLE rolls ADD COLUMN rev INTEGER NOT NULL DEFAULT 0;
  CREATE INDEX rolls_by_rev ON rolls (rev);
  CREATE INDEX rolls_by_message ON rolls (message_id);
  `,
  // v4 — Phase 4: live memory and the single-call turn (plan 6.3, 9, 10.1–10.2, 16.6). Every change
  // made by a turn keeps its turn_id in a *_history table, so "undo" can walk it back.
  `
  CREATE TABLE turns (
    id INTEGER PRIMARY KEY,
    status TEXT NOT NULL CHECK (status IN ('running','done','failed','undone')),
    mode TEXT NOT NULL, actor_character_id TEXT NOT NULL, trigger_message_id INTEGER,
    step TEXT NOT NULL DEFAULT 'queued', context_json TEXT, plan_json TEXT, constraints_json TEXT,
    error TEXT, started_at TEXT NOT NULL, finished_at TEXT,
    archive_status TEXT CHECK (archive_status IN ('queued','done','failed')), archive_error TEXT);
  CREATE TABLE facts (
    id INTEGER PRIMARY KEY, turn_id INTEGER, text TEXT NOT NULL, entities_json TEXT NOT NULL DEFAULT '[]',
    keywords TEXT, importance INTEGER NOT NULL CHECK (importance BETWEEN 1 AND 5),
    visibility TEXT NOT NULL CHECK (visibility IN ('party','gm')),
    retracted INTEGER NOT NULL DEFAULT 0, emb BLOB, emb_scale REAL, emb_model TEXT, source TEXT NOT NULL DEFAULT 'archivist',
    created_at TEXT NOT NULL);
  CREATE INDEX facts_by_turn ON facts (turn_id);
  CREATE VIRTUAL TABLE facts_fts USING fts5(stems, tokenize = 'unicode61 remove_diacritics 2');
  CREATE TABLE entities (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('npc','place','item','faction','other')),
    name TEXT NOT NULL, aliases_json TEXT NOT NULL DEFAULT '[]', card TEXT NOT NULL,
    visibility TEXT NOT NULL CHECK (visibility IN ('party','gm')), updated_turn_id INTEGER);
  CREATE TABLE entity_history (
    id INTEGER PRIMARY KEY, turn_id INTEGER, entity_id TEXT NOT NULL, old_json TEXT, new_json TEXT,
    source TEXT NOT NULL DEFAULT 'archivist', created_at TEXT NOT NULL DEFAULT '');
  CREATE TABLE world_state (key TEXT PRIMARY KEY, value_json TEXT NOT NULL, updated_turn_id INTEGER);
  CREATE TABLE world_state_history (
    id INTEGER PRIMARY KEY, turn_id INTEGER, key TEXT NOT NULL, old_json TEXT, new_json TEXT,
    source TEXT NOT NULL DEFAULT 'archivist', created_at TEXT NOT NULL DEFAULT '');
  CREATE TABLE sheet_proposals (
    id INTEGER PRIMARY KEY, turn_id INTEGER NOT NULL, character_id TEXT NOT NULL, field_key TEXT NOT NULL,
    old_json TEXT, new_json TEXT NOT NULL, reason TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending','approved','rejected')) DEFAULT 'pending',
    created_at TEXT NOT NULL, decided_at TEXT);
  CREATE TABLE summaries (
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('chapter','synopsis')),
    from_turn INTEGER NOT NULL, to_turn INTEGER NOT NULL, text TEXT NOT NULL, tokens INTEGER NOT NULL,
    emb BLOB, emb_scale REAL, emb_model TEXT, created_at TEXT NOT NULL);
  CREATE VIRTUAL TABLE summaries_fts USING fts5(stems, tokenize = 'unicode61 remove_diacritics 2');
  CREATE TABLE character_profiles (
    id INTEGER PRIMARY KEY, character_id TEXT NOT NULL, based_on_turn INTEGER NOT NULL, text TEXT NOT NULL,
    tokens INTEGER NOT NULL, source TEXT NOT NULL CHECK (source IN ('llm','admin')), created_at TEXT NOT NULL);
  CREATE INDEX profiles_by_character ON character_profiles (character_id, id);
  CREATE TABLE style_memory (turn_id INTEGER PRIMARY KEY, opening TEXT, closing TEXT, first_sentence TEXT, last_sentence TEXT);
  CREATE TABLE master_plans (
    version INTEGER PRIMARY KEY, based_on_turn INTEGER NOT NULL,
    trigger TEXT NOT NULL CHECK (trigger IN ('start','periodic','chapter','twist','admin','rebuild')),
    plan_json TEXT NOT NULL, evaluation_json TEXT, tokens INTEGER NOT NULL, locked_json TEXT, created_at TEXT NOT NULL);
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
  CREATE INDEX messages_by_turn ON messages (turn_id);
  -- The Master's roll requests ("TIRO:" lines) and other per-message data.
  ALTER TABLE messages ADD COLUMN meta_json TEXT;
  `,
  // v5 — session preparation (Riccardo, 20/12/2026): the scenes planned before a session of play.
  `
  CREATE TABLE session_preps (
    version INTEGER PRIMARY KEY, based_on_turn INTEGER NOT NULL, trigger TEXT NOT NULL, chapter_ord INTEGER,
    prep_json TEXT NOT NULL, notes TEXT, tokens INTEGER NOT NULL, context_tokens INTEGER NOT NULL, created_at TEXT NOT NULL);
  `,
  // v6 — Phase 5: Plan → Narrate. NPCs in the party, played by the Master, and the relations between
  // characters (Riccardo, 20/12/2026); every
  // player message gets two calls, so the existing matches move from the single call to "always".
  `
  CREATE TABLE party_npcs (character_id TEXT PRIMARY KEY, added_at TEXT NOT NULL);
  CREATE TABLE relations (
    from_key TEXT NOT NULL, to_key TEXT NOT NULL, from_name TEXT NOT NULL, to_name TEXT NOT NULL,
    livello TEXT NOT NULL, impressione TEXT NOT NULL, pensa TEXT, prova TEXT, vuole TEXT, diffida TEXT,
    episodi_json TEXT NOT NULL DEFAULT '[]', last_up_turn INTEGER, updated_turn_id INTEGER,
    PRIMARY KEY (from_key, to_key));
  CREATE TABLE relation_history (
    id INTEGER PRIMARY KEY, turn_id INTEGER, from_key TEXT NOT NULL, to_key TEXT NOT NULL,
    old_json TEXT, new_json TEXT, source TEXT NOT NULL, created_at TEXT NOT NULL);
  UPDATE meta SET value = 'always' WHERE key = 'plan_mode' AND value = 'off';
  `,
  // v7 — a PC dies (Riccardo, 20/12/2026): the player watches, takes a party NPC, or, once per match,
  // enters with a new character, with a short context of how they reach the scene and what they know.
  `
  CREATE TABLE fallen (character_id TEXT PRIMARY KEY, turn_id INTEGER, cause TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE TABLE entries (
    character_id TEXT PRIMARY KEY, player_key_hash TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('pending','done','failed')),
    context_json TEXT, error TEXT, created_at TEXT NOT NULL);
  `,
  // v8 — play by post (Riccardo, 20/12/2026): the party is fixed when the match starts, and a PC stays a
  // PC when its player is away or frees the seat. A round where everyone passes is closed without the Master.
  `
  CREATE TABLE party_pcs (character_id TEXT PRIMARY KEY, added_at TEXT NOT NULL);
  INSERT INTO party_pcs (character_id, added_at)
    SELECT character_id, claimed_at FROM seats WHERE EXISTS (SELECT 1 FROM turns WHERE status <> 'undone');
  ALTER TABLE messages ADD COLUMN closed INTEGER NOT NULL DEFAULT 0;
  `,
  // v9 — handouts shown in the match (16.8 point 4, Riccardo 21/12/2026): what the players have seen,
  // the only images a player may download; an undo of the turn takes it back.
  `
  CREATE TABLE shown_images (image_id TEXT PRIMARY KEY, label TEXT NOT NULL, description TEXT, turn_id INTEGER, shown_at TEXT NOT NULL);
  `,
  // v10 — three planning levels (Riccardo, 22/12/2026): the long-term plan is also redone when the medium term
  // says the story left it ('deviation'), when a front comes to its end ('front') and on a God mode direction ('god').
  `
  CREATE TABLE master_plans_v10 (
    version INTEGER PRIMARY KEY, based_on_turn INTEGER NOT NULL,
    trigger TEXT NOT NULL CHECK (trigger IN ('start','periodic','chapter','twist','admin','rebuild','deviation','front','god')),
    plan_json TEXT NOT NULL, evaluation_json TEXT, tokens INTEGER NOT NULL, locked_json TEXT, created_at TEXT NOT NULL);
  INSERT INTO master_plans_v10 SELECT version, based_on_turn, trigger, plan_json, evaluation_json, tokens, locked_json, created_at FROM master_plans;
  DROP TABLE master_plans;
  ALTER TABLE master_plans_v10 RENAME TO master_plans;
  `,
  // v11 — Pokérole (docs/PIANO_POKEROLE.md, 8 and phase 3): trainers, their Pokémon, bags, and the species met.
  // Who plays a trainer is in `seats`, as for every character.
  `
  CREATE TABLE pk_trainers (id TEXT PRIMARY KEY, data_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE TABLE pk_pokemon (
    id TEXT PRIMARY KEY, trainer_id TEXT NOT NULL, place TEXT NOT NULL CHECK (place IN ('team','box')),
    ord INTEGER NOT NULL, data_json TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE INDEX pk_pokemon_by_trainer ON pk_pokemon (trainer_id, place, ord);
  CREATE TABLE pk_bag (
    trainer_id TEXT NOT NULL, item_id TEXT NOT NULL, pocket TEXT NOT NULL CHECK (pocket IN ('grande','piccola','pozioni')),
    qty INTEGER NOT NULL, doses INTEGER, PRIMARY KEY (trainer_id, item_id, pocket));
  CREATE TABLE pk_dex (species_id TEXT PRIMARY KEY, seen_at TEXT NOT NULL, caught_at TEXT);
  `,
  // v12 — battles (docs/PIANO_POKEROLE.md, phase 4). `book_json` = the moves, abilities and items of the battle as
  // they were at its start. One row for each choice: the state after it (only the latest ones, to go back) and what happened.
  `
  CREATE TABLE pk_battles (
    id TEXT PRIMARY KEY, trainer_id TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('arena')), reactions TEXT NOT NULL,
    book_json TEXT NOT NULL, created_at TEXT NOT NULL, ended_at TEXT);
  CREATE INDEX pk_battles_by_trainer ON pk_battles (trainer_id, created_at);
  CREATE TABLE pk_battle_steps (
    battle_id TEXT NOT NULL, seq INTEGER NOT NULL, state_json TEXT, events_json TEXT NOT NULL, PRIMARY KEY (battle_id, seq));
  `,
  // v13 — Pokérole's story (docs/PIANO_POKEROLE.md, phase 5): battles that belong to it, with what the Master told of
  // each round; the story's own memory, by key; and how the table was before each turn, so a turn can be undone.
  `
  CREATE TABLE pk_battles_v13 (
    id TEXT PRIMARY KEY, trainer_id TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('arena','story')), reactions TEXT NOT NULL,
    book_json TEXT NOT NULL, meta_json TEXT, created_at TEXT NOT NULL, ended_at TEXT);
  INSERT INTO pk_battles_v13 (id, trainer_id, kind, reactions, book_json, created_at, ended_at)
    SELECT id, trainer_id, kind, reactions, book_json, created_at, ended_at FROM pk_battles ORDER BY rowid;
  DROP TABLE pk_battles;
  ALTER TABLE pk_battles_v13 RENAME TO pk_battles;
  CREATE INDEX pk_battles_by_trainer ON pk_battles (trainer_id, created_at);
  CREATE TABLE pk_battle_tells (battle_id TEXT NOT NULL, round INTEGER NOT NULL, seq INTEGER NOT NULL, text TEXT NOT NULL, PRIMARY KEY (battle_id, round));
  CREATE TABLE pk_story (key TEXT PRIMARY KEY, value_json TEXT NOT NULL);
  CREATE TABLE pk_snapshots (turn_id INTEGER PRIMARY KEY, data_json TEXT NOT NULL);
  `,
  // v14 — Pokérole's group battles (docs/PIANO_POKEROLE.md, phase 7): who plays in each, with their own standing order
  // ("auto": the server plays for them), and who made each step, so that one takes back only one's own.
  `
  CREATE TABLE pk_battle_players (
    battle_id TEXT NOT NULL, trainer_id TEXT NOT NULL, team INTEGER NOT NULL, reactions TEXT NOT NULL, auto INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (battle_id, trainer_id));
  CREATE INDEX pk_battle_players_by_trainer ON pk_battle_players (trainer_id);
  INSERT INTO pk_battle_players (battle_id, trainer_id, team, reactions) SELECT id, trainer_id, 0, reactions FROM pk_battles;
  ALTER TABLE pk_battle_steps ADD COLUMN trainer_id TEXT;
  `,
  // v15 — Pokérole's God mode: how the table was after a turn (to go back to its telling), and the battles under way
  // before a correction (to take the correction back).
  `
  ALTER TABLE pk_snapshots ADD COLUMN after_json TEXT;
  ALTER TABLE pk_snapshots ADD COLUMN battles_json TEXT;
  `,
  // v16 — Pokérole's archive (games/pokerole/archive.ts): the admin's script, whole, in cards to be searched.
  `
  CREATE TABLE pk_cards (
    id INTEGER PRIMARY KEY, sec INTEGER NOT NULL, part INTEGER NOT NULL, depth INTEGER NOT NULL, title TEXT NOT NULL, path TEXT NOT NULL,
    text TEXT NOT NULL, tokens INTEGER NOT NULL, quiet INTEGER NOT NULL DEFAULT 0, emb BLOB, emb_model TEXT);
  CREATE INDEX pk_cards_by_section ON pk_cards (sec, part);
  CREATE VIRTUAL TABLE pk_cards_fts USING fts5(title, body, tokenize = 'unicode61 remove_diacritics 2');
  `,
  // v17 — the talk with the Master before playing (match/intro.ts): `who` = the character, `used_turn` = the turn that told the start.
  `
  CREATE TABLE intros (
    who TEXT PRIMARY KEY, key_hash TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('thinking','waiting','failed','done','skipped')),
    lines_json TEXT NOT NULL DEFAULT '[]', choices_json TEXT NOT NULL DEFAULT '[]', offer_json TEXT, start_json TEXT, error TEXT, used_turn INTEGER,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  `,
  // v18 — who is who, in both games (match/registry.ts; Riccardo, 29/12/2026): one id for each person, whatever they are
  // called. A name keeps the turn that taught it, so that undoing the turn takes it back.
  `
  CREATE TABLE people (id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('character','npc')), turn_id INTEGER, created_at TEXT NOT NULL);
  CREATE TABLE people_names (
    id INTEGER PRIMARY KEY, person_id TEXT NOT NULL, name TEXT NOT NULL, main INTEGER NOT NULL DEFAULT 0, turn_id INTEGER, created_at TEXT NOT NULL);
  CREATE INDEX people_names_by_person ON people_names (person_id, id);
  CREATE TABLE people_merges (from_id TEXT PRIMARY KEY, into_id TEXT NOT NULL, turn_id INTEGER, created_at TEXT NOT NULL);
  `,
  // v19 — the rows of a match as they were before being kept by id (match/conversion.ts), one for each row.
  `
  CREATE TABLE before_ids (id INTEGER PRIMARY KEY, source TEXT NOT NULL, row_json TEXT NOT NULL);
  `,
  // v20 — one memory of what has happened for both games (match/past.ts; Riccardo, 01/01/2027): a fact can be over, and what
  // a turn concludes, withdraws or weighs again can be undone with it.
  `
  ALTER TABLE facts ADD COLUMN closed_turn INTEGER;
  ALTER TABLE facts ADD COLUMN retracted_turn INTEGER;
  ALTER TABLE facts ADD COLUMN old_importance INTEGER;
  ALTER TABLE facts ADD COLUMN weighed_turn INTEGER;
  `,
];
