import type { CampaignDO } from "./do/campaign";
import type { DirectoryDO } from "./do/directory";
import type { MatchDO } from "./do/match";
import type { LlmConfig } from "./llm/client";
import { FakeEmbedder, WorkersAiEmbedder, type Embedder } from "./retrieval/embed";

export interface Env {
  DIRECTORY: DurableObjectNamespace<DirectoryDO>;
  CAMPAIGN: DurableObjectNamespace<CampaignDO>;
  MATCH: DurableObjectNamespace<MatchDO>;
  /** Workers AI (bge-m3). Absent in offline/test setups. */
  AI?: Ai;
  /** "workers-ai" (default) | "fake" (tests only) | "none" (keyword search only). */
  EMBEDDINGS?: string;
  /** Milliseconds of work per alarm for long jobs (default 5 minutes; tests use 0: one unit per slice). */
  JOB_SLICE_MS?: string;
  ENVIRONMENT: string;
  /** Comma-separated list of allowed browser origins. */
  ALLOWED_ORIGIN: string;
  LLM_BASE_URL: string;
  LLM_MODEL: string;
  ADMIN_KEY: string;
  HF_TOKEN: string;
  /** Web Push (Riccardo, 21/12/2026). Without both keys there are no notifications. */
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  /** "mailto:…" or "https://…": who the push services can contact. */
  VAPID_SUBJECT?: string;
}

/** The single DirectoryDO instance. */
export const directory = (env: Env) => env.DIRECTORY.get(env.DIRECTORY.idFromName("directory"));
export const campaignStub = (env: Env, campaignId: string) => env.CAMPAIGN.get(env.CAMPAIGN.idFromName(campaignId));
export const matchStub = (env: Env, matchId: string) => env.MATCH.get(env.MATCH.idFromName(matchId));

export function embedderFor(env: Env): Embedder | null {
  const mode = env.EMBEDDINGS ?? "workers-ai";
  if (mode === "fake") return new FakeEmbedder();
  if (mode === "none" || !env.AI) return null;
  return new WorkersAiEmbedder(env.AI);
}

export function llmConfig(env: Env, model?: string): LlmConfig {
  return { baseUrl: env.LLM_BASE_URL, apiKey: env.HF_TOKEN, model: model ?? env.LLM_MODEL };
}
