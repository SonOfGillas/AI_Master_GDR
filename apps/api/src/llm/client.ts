import { estimateTokens } from "../text/normalize";

/** One row of usage_log, written by the caller's DO. */
export interface UsageRecord {
  role: string;
  prompt_version: string;
  model: string;
  provider: string;
  prompt_tokens: number | null;
  completion_tokens: number | null;
  cached_tokens: number | null;
  reasoning_tokens: number | null;
  estimated_prompt_tokens: number;
  cost_usd: number | null;
  latency_ms: number;
  ok: boolean;
  error: string | null;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export type Effort = "none" | "low" | "medium" | "high" | "max";
/**
 * How much the model thinks before it writes (Riccardo, 01/01/2027: "High per la narrazione e Max per sessione e Master plan").
 * Not in a fight, whose calls stay small and quick. What it thinks counts in `max_tokens`: `room` is added to what the telling needs.
 */
export const THINK = { telling: "high", wide: "max", room: 6_000 } as const;

export interface ChatRequest {
  role: string; // planner, narrator, archivist, oog, digest_map, canon, ...
  promptVersion: string;
  messages: ChatMessage[];
  maxTokens: number;
  temperature: number;
  topP?: number;
  /** Plan 11.3 + Phase 0 finding: DeepSeek V4.1 reasons by default and returns empty text. */
  reasoningEffort?: Effort;
  json?: boolean;
  sessionId?: string;
}

export interface ChatResult {
  text: string;
  finishReason: string | null;
  usage: UsageRecord;
}

export interface LlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  /** Injected in tests. */
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

export class LlmError extends Error {
  constructor(
    message: string,
    public code: "no_key" | "credits_exhausted" | "rate_limited" | "provider_error" | "empty_output" | "network",
    public usage?: UsageRecord,
  ) {
    super(message);
  }
}

const RETRY_DELAYS = [1000, 4000]; // plan 10.6: 2 retries on 429/5xx

/** The model may carry a ":provider" suffix (HF router); the header does not tell who answered (Phase 0). */
const providerOf = (model: string) => (model.includes(":") ? model.split(":").pop()! : "auto");

export async function chat(cfg: LlmConfig, req: ChatRequest, onUsage?: (u: UsageRecord) => void): Promise<ChatResult> {
  const doFetch = cfg.fetchImpl ?? fetch;
  const sleep = cfg.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const estimated = req.messages.reduce((n, m) => n + estimateTokens(m.content), 0);
  const base: Omit<UsageRecord, "latency_ms" | "ok" | "error"> = {
    role: req.role,
    prompt_version: req.promptVersion,
    model: cfg.model,
    provider: providerOf(cfg.model),
    prompt_tokens: null,
    completion_tokens: null,
    cached_tokens: null,
    reasoning_tokens: null,
    estimated_prompt_tokens: estimated,
    cost_usd: null,
  };
  const fail = (message: string, code: LlmError["code"], latency = 0): never => {
    const usage: UsageRecord = { ...base, latency_ms: latency, ok: false, error: message.slice(0, 500) };
    onUsage?.(usage);
    throw new LlmError(message, code, usage);
  };

  if (!cfg.apiKey) fail("Token LLM mancante (HF_TOKEN)", "no_key");

  const body: Record<string, unknown> = {
    model: cfg.model,
    messages: req.messages,
    max_tokens: req.maxTokens,
    temperature: req.temperature,
    reasoning_effort: req.reasoningEffort ?? "none",
  };
  if (req.topP !== undefined) body.top_p = req.topP;
  if (req.json) body.response_format = { type: "json_object" };

  const started = Date.now();
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await doFetch(`${cfg.baseUrl.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${cfg.apiKey}`,
          "content-type": "application/json",
          ...(req.sessionId ? { "x-hf-session-id": req.sessionId } : {}),
        },
        body: JSON.stringify(body),
      });
    } catch (err) {
      if (attempt < RETRY_DELAYS.length) {
        await sleep(RETRY_DELAYS[attempt]!);
        continue;
      }
      return fail(`Errore di rete verso il provider LLM: ${String(err)}`, "network", Date.now() - started);
    }

    if (res.status === 402) return fail("Crediti del provider LLM esauriti", "credits_exhausted", Date.now() - started);
    if ((res.status === 429 || res.status >= 500) && attempt < RETRY_DELAYS.length) {
      await sleep(RETRY_DELAYS[attempt]!);
      continue;
    }
    if (!res.ok) {
      const detail = (await res.text()).slice(0, 400);
      return fail(
        `Provider LLM ${res.status}: ${detail}`,
        res.status === 429 ? "rate_limited" : "provider_error",
        Date.now() - started,
      );
    }

    const data = (await res.json()) as {
      choices?: { message?: { content?: string | null }; finish_reason?: string | null }[];
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        cost?: number;
        prompt_tokens_details?: { cached_tokens?: number };
        completion_tokens_details?: { reasoning_tokens?: number };
      };
    };
    const latency = Date.now() - started;
    const choice = data.choices?.[0];
    const text = (choice?.message?.content ?? "").trim();
    const usage: UsageRecord = {
      ...base,
      prompt_tokens: data.usage?.prompt_tokens ?? null,
      completion_tokens: data.usage?.completion_tokens ?? null,
      cached_tokens: data.usage?.prompt_tokens_details?.cached_tokens ?? null,
      reasoning_tokens: data.usage?.completion_tokens_details?.reasoning_tokens ?? null,
      cost_usd: typeof data.usage?.cost === "number" ? data.usage.cost : null,
      latency_ms: latency,
      ok: true,
      error: null,
    };
    if (!text) {
      // Phase 0: with reasoning on, finish_reason "length" and empty content. Never a valid answer.
      usage.ok = false;
      usage.error = `empty output (finish_reason=${choice?.finish_reason ?? "?"})`;
      onUsage?.(usage);
      throw new LlmError("Il modello ha restituito una risposta vuota", "empty_output", usage);
    }
    onUsage?.(usage);
    return { text, finishReason: choice?.finish_reason ?? null, usage };
  }
}

/**
 * Extracts the first JSON object from a model answer (tolerates ```json fences and stray text).
 * An answer cut off by max_tokens is repaired when possible: the text is cut after the last complete
 * value and the open brackets are closed, so the finished part (e.g. "sintesi") is not lost.
 */
export function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)(?:```|$)/i.exec(text);
  const body = fenced ? fenced[1]! : text;
  const start = body.indexOf("{");
  if (start === -1) throw new Error("Nessun oggetto JSON nella risposta");
  const end = body.lastIndexOf("}");
  if (end > start) {
    try {
      return JSON.parse(body.slice(start, end + 1));
    } catch {
      // fall through to the repair below
    }
  }
  const repaired = repairTruncatedJson(body.slice(start));
  if (repaired === null) throw new Error("Risposta JSON non valida o troncata");
  return repaired;
}

/** Closes a JSON text truncated in the middle; returns null if nothing sensible survives. */
export function repairTruncatedJson(text: string): unknown {
  // Positions right after a complete value inside an object/array, with the stack of open brackets.
  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  let best: { at: number; closers: string } | null = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{" || ch === "[") stack.push(ch === "{" ? "}" : "]");
    else if (ch === "}" || ch === "]") {
      stack.pop();
      if (!stack.length) return JSON.parse(text.slice(0, i + 1));
      best = { at: i + 1, closers: [...stack].reverse().join("") };
    }
    else if (ch === "," && stack.length) best = { at: i, closers: [...stack].reverse().join("") };
  }
  if (!best) return null;
  try {
    return JSON.parse(text.slice(0, best.at) + best.closers);
  } catch {
    return null;
  }
}
