import type { z } from "zod";

import { extractJson } from "../../llm/client";
import type { Prompt } from "../../prompts/index";
import { estimateTokens } from "../../text/normalize";
import { parse } from "./plan";

// Small things every call to the model needs (story.ts, direction.ts).

/** The last lines that fit, the newest kept. */
export function lastLines(lines: string[], budget: number): string {
  const out: string[] = [];
  let used = 0;
  for (const l of [...lines].reverse()) {
    const t = estimateTokens(l) + 1;
    if (used + t > budget && out.length) break;
    used += t;
    out.unshift(l);
  }
  return out.join("\n");
}

/** The first ones that fit. */
export function firstLines(lines: string[], budget: number): string {
  const out: string[] = [];
  let used = 0;
  for (const l of lines) {
    used += estimateTokens(l) + 1;
    if (used > budget) break;
    out.push(l);
  }
  return out.join("\n");
}

export interface CallOptions { maxTokens: number; temperature: number; reasoning?: "low" | "medium" | "high" }
export type Llm = (role: string, version: string, system: string, user: string, o: CallOptions & { json?: boolean; turnId?: number | null }) => Promise<string>;

/** A call that answers in JSON, asked again once with what was wrong. */
export async function askJson<T extends z.ZodTypeAny>(llm: Llm, turnId: number | null, role: string, prompt: Prompt, user: string, schema: T, o: CallOptions, check?: (v: z.infer<T>) => string | null): Promise<z.infer<T>> {
  let error = "";
  let last: { value: z.infer<T> } | null = null;
  for (let i = 0; i < 2; i++) {
    const text = await llm(role, prompt.version, prompt.text, error ? `${user}\n\n<errore>\nLa risposta precedente non andava: ${error}. Rifalla intera, solo JSON.\n</errore>` : user, { ...o, json: true, turnId });
    let raw: unknown;
    try {
      raw = extractJson(text);
    } catch {
      error = "non era un JSON valido";
      continue;
    }
    const r = parse(schema, raw);
    if (!r.ok) {
      error = r.error;
      continue;
    }
    last = { value: r.value };
    const problem = check?.(r.value) ?? null;
    if (!problem) return r.value;
    error = problem;
  }
  // Not perfect twice: better an answer that says little than no story at all.
  if (last) return last.value;
  throw new Error(`Il Master non ha risposto in modo leggibile (${error}). Riprova`);
}
