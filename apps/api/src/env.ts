import type { CampaignDO } from "./do/campaign";
import type { DirectoryDO } from "./do/directory";
import type { MatchDO } from "./do/match";

export interface Env {
  DIRECTORY: DurableObjectNamespace<DirectoryDO>;
  CAMPAIGN: DurableObjectNamespace<CampaignDO>;
  MATCH: DurableObjectNamespace<MatchDO>;
  ENVIRONMENT: string;
  /** Comma-separated list of allowed browser origins. */
  ALLOWED_ORIGIN: string;
  LLM_BASE_URL: string;
  LLM_MODEL: string;
  ADMIN_KEY: string;
  HF_TOKEN: string;
}

/** The single DirectoryDO instance. */
export const directory = (env: Env) => env.DIRECTORY.get(env.DIRECTORY.idFromName("directory"));
export const campaignStub = (env: Env, campaignId: string) => env.CAMPAIGN.get(env.CAMPAIGN.idFromName(campaignId));
export const matchStub = (env: Env, matchId: string) => env.MATCH.get(env.MATCH.idFromName(matchId));
