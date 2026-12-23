import { DurableObject } from "cloudflare:workers";

import { newId } from "../auth";
import { migrate } from "../db/migrate";
import { DIRECTORY_MIGRATIONS } from "../db/migrations";
import type { Env } from "../env";
import { DEFAULT_GAME, type GameId } from "../games";

export type CampaignRow = {
  id: string;
  title: string;
  created_at: string;
  archived: number;
  game: GameId;
};

export type MatchRow = {
  id: string;
  campaign_id: string;
  title: string;
  created_at: string;
  archived: number;
};

export type InviteRow = {
  id: string;
  campaign_id: string;
  created_at: string;
  revoked_at: string | null;
};

const now = () => new Date().toISOString();

/**
 * Single instance: list of games (campaigns) and matches, invite hashes and memberships.
 * Holds no game content: that lives in each CampaignDO / MatchDO.
 */
export class DirectoryDO extends DurableObject<Env> {
  private sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    ctx.blockConcurrencyWhile(async () => {
      migrate(ctx.storage, DIRECTORY_MIGRATIONS);
    });
  }

  // ---------- campaigns ----------

  createCampaign(title: string, game: GameId = DEFAULT_GAME): CampaignRow {
    const row: CampaignRow = { id: newId(), title, created_at: now(), archived: 0, game };
    this.sql.exec(
      "INSERT INTO campaigns (id, title, created_at, archived, game) VALUES (?, ?, ?, 0, ?)",
      row.id,
      row.title,
      row.created_at,
      row.game,
    );
    return row;
  }

  getCampaign(id: string): CampaignRow | null {
    return this.sql.exec<CampaignRow>("SELECT * FROM campaigns WHERE id = ?", id).toArray()[0] ?? null;
  }

  /** All campaigns (admin) or only those the player joined. */
  listCampaigns(playerKeyHash: string | null): CampaignRow[] {
    if (playerKeyHash === null) {
      return this.sql.exec<CampaignRow>("SELECT * FROM campaigns WHERE archived = 0 ORDER BY created_at DESC").toArray();
    }
    return this.sql
      .exec<CampaignRow>(
        `SELECT c.* FROM campaigns c JOIN members m ON m.campaign_id = c.id
          WHERE m.player_key_hash = ? AND c.archived = 0 ORDER BY c.created_at DESC`,
        playerKeyHash,
      )
      .toArray();
  }

  // ---------- matches ----------

  createMatch(campaignId: string, title: string): MatchRow {
    const row: MatchRow = { id: newId(), campaign_id: campaignId, title, created_at: now(), archived: 0 };
    this.sql.exec(
      "INSERT INTO matches (id, campaign_id, title, created_at, archived) VALUES (?, ?, ?, ?, 0)",
      row.id,
      row.campaign_id,
      row.title,
      row.created_at,
    );
    return row;
  }

  getMatch(id: string): MatchRow | null {
    return this.sql.exec<MatchRow>("SELECT * FROM matches WHERE id = ?", id).toArray()[0] ?? null;
  }

  deleteMatch(id: string): boolean {
    return this.sql.exec("DELETE FROM matches WHERE id = ?", id).rowsWritten > 0;
  }

  listMatches(campaignId: string): MatchRow[] {
    return this.sql
      .exec<MatchRow>("SELECT * FROM matches WHERE campaign_id = ? AND archived = 0 ORDER BY created_at", campaignId)
      .toArray();
  }

  // ---------- invites & membership ----------

  createInvite(campaignId: string, tokenHash: string): InviteRow {
    const row: InviteRow = { id: newId(), campaign_id: campaignId, created_at: now(), revoked_at: null };
    this.sql.exec(
      "INSERT INTO invites (id, campaign_id, token_hash, created_at) VALUES (?, ?, ?, ?)",
      row.id,
      campaignId,
      tokenHash,
      row.created_at,
    );
    return row;
  }

  listInvites(campaignId: string): InviteRow[] {
    return this.sql
      .exec<InviteRow>(
        "SELECT id, campaign_id, created_at, revoked_at FROM invites WHERE campaign_id = ? ORDER BY created_at DESC",
        campaignId,
      )
      .toArray();
  }

  /** Returns false if the invite does not exist in this campaign. Idempotent. */
  revokeInvite(campaignId: string, inviteId: string): boolean {
    const found = this.sql
      .exec("SELECT 1 FROM invites WHERE id = ? AND campaign_id = ?", inviteId, campaignId)
      .toArray().length;
    if (!found) return false;
    this.sql.exec(
      "UPDATE invites SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ? AND campaign_id = ?",
      now(),
      inviteId,
      campaignId,
    );
    return true;
  }

  /** Registers the player in the campaign if the invite token is valid and not revoked. */
  join(campaignId: string, tokenHash: string, playerKeyHash: string): "ok" | "invalid_invite" {
    const invite = this.sql
      .exec(
        "SELECT 1 FROM invites WHERE campaign_id = ? AND token_hash = ? AND revoked_at IS NULL",
        campaignId,
        tokenHash,
      )
      .toArray();
    if (!invite.length) return "invalid_invite";
    this.sql.exec(
      "INSERT OR IGNORE INTO members (campaign_id, player_key_hash, joined_at) VALUES (?, ?, ?)",
      campaignId,
      playerKeyHash,
      now(),
    );
    return "ok";
  }

  // ---------- login by name (Riccardo, 20/12/2026) ----------

  /** The player behind a browser key: itself, or the member it logged in as. */
  resolveKey(hash: string): string {
    return this.sql.exec<{ p: string }>("SELECT player_hash AS p FROM key_aliases WHERE alias_hash = ?", hash).toArray()[0]?.p ?? hash;
  }

  private validInvite(campaignId: string, tokenHash: string): boolean {
    return this.sql.exec("SELECT 1 FROM invites WHERE campaign_id = ? AND token_hash = ? AND revoked_at IS NULL", campaignId, tokenHash).toArray().length > 0;
  }

  private sameName(a: string, b: string) {
    const n = (x: string) => x.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
    return n(a) === n(b);
  }

  /** With a valid invite: the names of the campaign's players, and who this browser is. */
  inviteMembers(campaignId: string, tokenHash: string, playerHash: string): { names: string[]; me: string | null; member: boolean } | "invalid_invite" {
    if (!this.validInvite(campaignId, tokenHash)) return "invalid_invite";
    const rows = this.sql.exec<{ player_key_hash: string; display_name: string | null }>("SELECT player_key_hash, display_name FROM members WHERE campaign_id = ? ORDER BY joined_at", campaignId).toArray();
    const mine = rows.find((r) => r.player_key_hash === playerHash);
    return { names: rows.map((r) => r.display_name).filter((n): n is string => !!n), me: mine?.display_name ?? null, member: !!mine };
  }

  /** Sets the player's name in the campaign; another player cannot have it. */
  setName(campaignId: string, playerHash: string, name: string): "ok" | "name_taken" | "not_member" {
    const rows = this.sql.exec<{ player_key_hash: string; display_name: string | null }>("SELECT player_key_hash, display_name FROM members WHERE campaign_id = ?", campaignId).toArray();
    if (!rows.some((r) => r.player_key_hash === playerHash)) return "not_member";
    if (rows.some((r) => r.player_key_hash !== playerHash && r.display_name && this.sameName(r.display_name, name))) return "name_taken";
    this.sql.exec("UPDATE members SET display_name = ? WHERE campaign_id = ? AND player_key_hash = ?", name, campaignId, playerHash);
    return "ok";
  }

  /**
   * This browser becomes the player with that name (no password: the invite is the shared secret). A
   * browser that is already another player of this campaign must log out first.
   */
  loginAs(campaignId: string, tokenHash: string, rawHash: string, name: string): "ok" | "invalid_invite" | "unknown_name" | "already_other" {
    if (!this.validInvite(campaignId, tokenHash)) return "invalid_invite";
    const rows = this.sql.exec<{ player_key_hash: string; display_name: string | null }>("SELECT player_key_hash, display_name FROM members WHERE campaign_id = ?", campaignId).toArray();
    const target = rows.find((r) => r.display_name && this.sameName(r.display_name, name));
    if (!target) return "unknown_name";
    const current = this.resolveKey(rawHash);
    if (current === target.player_key_hash) return "ok";
    if (rows.some((r) => r.player_key_hash === current)) return "already_other";
    this.sql.exec(
      "INSERT INTO key_aliases (alias_hash, player_hash, created_at) VALUES (?, ?, ?) ON CONFLICT(alias_hash) DO UPDATE SET player_hash = excluded.player_hash, created_at = excluded.created_at",
      rawHash, target.player_key_hash, now(),
    );
    return "ok";
  }

  /** This player's names, campaign by campaign (for the header). */
  myNames(playerHash: string): { campaign_id: string; display_name: string | null }[] {
    return this.sql.exec<{ campaign_id: string; display_name: string | null }>("SELECT campaign_id, display_name FROM members WHERE player_key_hash = ?", playerHash).toArray();
  }

  // ---------- push notifications (Riccardo, 21/12/2026) ----------

  addPushSub(playerHash: string, endpoint: string, p256dh: string, auth: string): void {
    this.sql.exec(
      "INSERT INTO push_subs (endpoint, player_hash, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET player_hash = excluded.player_hash, p256dh = excluded.p256dh, auth = excluded.auth",
      endpoint, playerHash, p256dh, auth, now(),
    );
    // At most 10 devices per player: the oldest go.
    this.sql.exec("DELETE FROM push_subs WHERE player_hash = ? AND endpoint NOT IN (SELECT endpoint FROM push_subs WHERE player_hash = ? ORDER BY created_at DESC LIMIT 10)", playerHash, playerHash);
  }

  removePushSub(endpoint: string): void {
    this.sql.exec("DELETE FROM push_subs WHERE endpoint = ?", endpoint);
  }

  pushSubs(playerHashes: string[]): { player_hash: string; endpoint: string; p256dh: string; auth: string }[] {
    if (!playerHashes.length) return [];
    return this.sql
      .exec<{ player_hash: string; endpoint: string; p256dh: string; auth: string }>(
        `SELECT player_hash, endpoint, p256dh, auth FROM push_subs WHERE player_hash IN (${playerHashes.map(() => "?").join(",")})`,
        ...playerHashes,
      )
      .toArray();
  }

  isMember(campaignId: string, playerKeyHash: string): boolean {
    return (
      this.sql
        .exec("SELECT 1 FROM members WHERE campaign_id = ? AND player_key_hash = ?", campaignId, playerKeyHash)
        .toArray().length > 0
    );
  }
}
