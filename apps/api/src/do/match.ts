import { DurableObject } from "cloudflare:workers";

import { getMeta, migrate, setMeta } from "../db/migrate";
import { MATCH_MIGRATIONS } from "../db/migrations";
import { campaignStub, type Env } from "../env";
import type { CampaignInfo } from "./campaign";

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
    const campaignId = getMeta(this.sql, "campaign_id");
    if (!campaignId) throw new Error("MatchDO not initialized");
    return campaignStub(this.env, campaignId).info();
  }
}
