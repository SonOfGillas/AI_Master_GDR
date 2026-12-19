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
];

export const MATCH_MIGRATIONS: readonly Migration[] = [
  // v1 — Phase 1: only meta (campaign_id, title, hf_session_id, plan_mode, scenario_id).
  // Seats, turns, messages, memory... arrive in Phases 3-4.
  `SELECT 1;`,
];
