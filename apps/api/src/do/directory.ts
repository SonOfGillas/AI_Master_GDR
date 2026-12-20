import { DurableObject } from "cloudflare:workers";

import { newId } from "../auth";
import { migrate } from "../db/migrate";
import { DIRECTORY_MIGRATIONS } from "../db/migrations";
import type { Env } from "../env";

export type CampaignRow = {
  id: string;
  title: string;
  created_at: string;
  archived: number;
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

  createCampaign(title: string): CampaignRow {
    const row: CampaignRow = { id: newId(), title, created_at: now(), archived: 0 };
    this.sql.exec(
      "INSERT INTO campaigns (id, title, created_at, archived) VALUES (?, ?, ?, 0)",
      row.id,
      row.title,
      row.created_at,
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

  isMember(campaignId: string, playerKeyHash: string): boolean {
    return (
      this.sql
        .exec("SELECT 1 FROM members WHERE campaign_id = ? AND player_key_hash = ?", campaignId, playerKeyHash)
        .toArray().length > 0
    );
  }
}
