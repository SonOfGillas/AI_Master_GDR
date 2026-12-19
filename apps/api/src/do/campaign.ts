import { DurableObject } from "cloudflare:workers";

import { getMeta, migrate, setMeta } from "../db/migrate";
import { CAMPAIGN_MIGRATIONS } from "../db/migrations";
import type { Env } from "../env";

export interface CampaignInfo {
  campaign_id: string;
  title: string;
  created_at: string;
  schema_version: number;
}

/**
 * One game: documents, rules index, scenarios, characters, extensions, settings.
 * Phase 1 only stores its identity; the rest arrives in Phases 2-3.
 */
export class CampaignDO extends DurableObject<Env> {
  private sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    ctx.blockConcurrencyWhile(async () => {
      migrate(ctx.storage, CAMPAIGN_MIGRATIONS);
    });
  }

  /** Idempotent: a second call with the same id is a no-op, a different id is refused. */
  init(campaignId: string, title: string): CampaignInfo {
    const existing = getMeta(this.sql, "campaign_id");
    if (existing && existing !== campaignId) throw new Error("CampaignDO already bound to another campaign");
    if (!existing) {
      this.ctx.storage.transactionSync(() => {
        setMeta(this.sql, "campaign_id", campaignId);
        setMeta(this.sql, "title", title);
        setMeta(this.sql, "created_at", new Date().toISOString());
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
    };
  }
}
