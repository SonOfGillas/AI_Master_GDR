import { DurableObject } from "cloudflare:workers";

import { ftsQuery, normalizeForIndex, prng, syntheticChunk } from "./text";
import { cosineInt8, DIMS, quantize, randomUnitVector, TopK } from "./vectors";

export interface Env {
  SPIKE: DurableObjectNamespace<SpikeDO>;
  AI?: Ai;
  HF_TOKEN: string;
  ADMIN_KEY: string;
  LLM_BASE_URL: string;
  LLM_MODEL: string;
}

const EMBED_MODEL = "@cf/baai/bge-m3";
const EMBED_BATCH = 50;

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });

const intParam = (url: URL, name: string, fallback: number, max: number) =>
  Math.min(max, Math.max(0, Number(url.searchParams.get(name) ?? fallback) | 0));

/**
 * One SQLite-backed Durable Object that hosts every Phase 0 experiment.
 * Each operation is its own HTTP request, so `wrangler tail` reports its CPU time in isolation.
 */
export class SpikeDO extends DurableObject<Env> {
  private sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.migrate();
  }

  private migrate(): void {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS chunks (id INTEGER PRIMARY KEY, heading TEXT NOT NULL, text TEXT NOT NULL);
      CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(stems, heading_stems, tokenize = 'unicode61 remove_diacritics 2');
      CREATE TABLE IF NOT EXISTS vecs (id INTEGER PRIMARY KEY, emb BLOB NOT NULL, scale REAL NOT NULL, source TEXT NOT NULL);
    `);
  }

  private sessionId(): string {
    const row = this.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'hf_session_id'").toArray()[0];
    if (row) return row.value;
    const id = crypto.randomUUID();
    this.sql.exec("INSERT INTO meta (key, value) VALUES ('hf_session_id', ?)", id);
    return id;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/spike/, "");
    try {
      switch (`${request.method} ${path}`) {
        case "GET /status":
          return json(this.status());
        case "POST /reset":
          return json(this.reset());
        case "POST /fts/seed":
          return json(this.ftsSeed(intParam(url, "from", 0, 100_000), intParam(url, "count", 500, 2_000)));
        case "GET /fts/query":
          return json(this.ftsSearch(url.searchParams.get("q") ?? "tiro per colpire in svantaggio", 50));
        case "POST /embed":
          return json(await this.embedSample(intParam(url, "n", 1, 100)));
        case "POST /vec/seed":
          return json(
            await this.vecSeed(
              url.searchParams.get("source") === "ai" ? "ai" : "random",
              intParam(url, "from", 0, 100_000),
              intParam(url, "count", 500, 2_000),
            ),
          );
        case "GET /vec/scan":
          return json(
            await this.vecScan(
              url.searchParams.get("q") ?? "tiro per colpire in svantaggio",
              url.searchParams.get("mode") === "two_stage" ? "two_stage" : "full",
              url.searchParams.get("qsource") === "random" ? "random" : "ai",
            ),
          );
        case "POST /llm":
          return json(await this.llmStream(await request.json<{ prompt?: string; max_tokens?: number }>()));
        case "GET /ws":
          return this.acceptSocket(request);
        default:
          return json({ error: "not_found", path }, 404);
      }
    } catch (err) {
      return json({ error: String(err instanceof Error ? err.message : err) }, 500);
    }
  }

  // ---------- status ----------

  private status() {
    const count = (table: string) => this.sql.exec<{ n: number }>(`SELECT count(*) AS n FROM ${table}`).one().n;
    return {
      chunks: count("chunks"),
      vectors: count("vecs"),
      websockets: this.ctx.getWebSockets().length,
      db_size_bytes: this.sql.databaseSize,
    };
  }

  private reset() {
    this.sql.exec("DELETE FROM chunks; DELETE FROM chunks_fts; DELETE FROM vecs;");
    return this.status();
  }

  // ---------- 1. FTS5 ----------

  private ftsSeed(from: number, count: number) {
    let chars = 0;
    this.ctx.storage.transactionSync(() => {
      for (let i = from; i < from + count; i++) {
        const { heading, text } = syntheticChunk(i);
        chars += text.length;
        this.sql.exec("INSERT OR REPLACE INTO chunks (id, heading, text) VALUES (?, ?, ?)", i, heading, text);
        this.sql.exec("DELETE FROM chunks_fts WHERE rowid = ?", i);
        this.sql.exec(
          "INSERT INTO chunks_fts (rowid, stems, heading_stems) VALUES (?, ?, ?)",
          i,
          normalizeForIndex(text),
          normalizeForIndex(heading),
        );
      }
    });
    return { inserted: count, from, avg_chars: Math.round(chars / Math.max(1, count)), ...this.status() };
  }

  private ftsSearch(query: string, limit: number): { id: number; score: number; heading: string }[] {
    const match = ftsQuery(query);
    if (!match) return [];
    return this.sql
      .exec<{ id: number; score: number; heading: string }>(
        `SELECT c.id AS id, bm25(chunks_fts, 1.0, 2.0) AS score, c.heading AS heading
           FROM chunks_fts JOIN chunks c ON c.id = chunks_fts.rowid
          WHERE chunks_fts MATCH ? ORDER BY score LIMIT ?`,
        match,
        limit,
      )
      .toArray();
  }

  // ---------- 2. Embeddings ----------

  private async embed(texts: string[]): Promise<number[][]> {
    if (!this.env.AI) throw new Error("Workers AI is not bound (offline mode): embeddings need a Cloudflare account");
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += EMBED_BATCH) {
      const result = (await this.env.AI.run(EMBED_MODEL, { text: texts.slice(i, i + EMBED_BATCH) })) as {
        data?: number[][];
      };
      if (!result.data) throw new Error(`bge-m3: unexpected response ${JSON.stringify(result).slice(0, 300)}`);
      out.push(...result.data);
    }
    return out;
  }

  private async embedSample(n: number) {
    const texts = Array.from({ length: n }, (_, i) => syntheticChunk(i).text);
    const vectors = await this.embed(texts);
    return {
      model: EMBED_MODEL,
      texts: n,
      approx_tokens: Math.ceil(texts.reduce((s, t) => s + t.length, 0) / 3.5),
      dims: vectors[0]?.length,
      norm_first: Math.sqrt((vectors[0] ?? []).reduce((s, x) => s + x * x, 0)),
    };
  }

  // ---------- 3. int8 cosine scan ----------

  private async vecSeed(source: "random" | "ai", from: number, count: number) {
    let vectors: ArrayLike<number>[];
    if (source === "ai") {
      vectors = await this.embed(Array.from({ length: count }, (_, i) => syntheticChunk(from + i).text));
    } else {
      const rnd = prng(from + 7);
      vectors = Array.from({ length: count }, () => randomUnitVector(rnd));
    }
    this.ctx.storage.transactionSync(() => {
      vectors.forEach((vec, i) => {
        const { q, scale } = quantize(vec);
        this.sql.exec(
          "INSERT OR REPLACE INTO vecs (id, emb, scale, source) VALUES (?, ?, ?, ?)",
          from + i,
          q.buffer,
          scale,
          source,
        );
      });
    });
    return { inserted: count, from, source, ...this.status() };
  }

  private async vecScan(query: string, mode: "full" | "two_stage", qsource: "random" | "ai") {
    const qvec = qsource === "ai" ? (await this.embed([query]))[0] : randomUnitVector(prng(42));
    if (!qvec || qvec.length !== DIMS) throw new Error(`query vector has ${qvec?.length} dims, expected ${DIMS}`);
    const { q } = quantize(qvec);
    const top = new TopK(10);
    let scanned = 0;

    if (mode === "full") {
      for (const row of this.sql.exec<{ id: number; emb: ArrayBuffer }>("SELECT id, emb FROM vecs")) {
        top.push(row.id, cosineInt8(q, new Int8Array(row.emb)));
        scanned++;
      }
    } else {
      // Version B (plan 8.4): cosine only on the 50 lexical candidates.
      const ids = this.ftsSearch(query, 50).map((r) => r.id);
      if (ids.length) {
        const rows = this.sql.exec<{ id: number; emb: ArrayBuffer }>(
          `SELECT id, emb FROM vecs WHERE id IN (${ids.map(() => "?").join(",")})`,
          ...ids,
        );
        for (const row of rows) {
          top.push(row.id, cosineInt8(q, new Int8Array(row.emb)));
          scanned++;
        }
      }
    }
    return { mode, qsource, scanned, top: top.items.map((t) => ({ id: t.id, score: +t.score.toFixed(4) })) };
  }

  // ---------- 4. LLM streaming → WebSocket fan-out ----------

  private broadcast(event: unknown): number {
    const payload = JSON.stringify(event);
    let sent = 0;
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(payload);
        sent++;
      } catch {
        /* socket already closing */
      }
    }
    return sent;
  }

  private async llmStream(body: { prompt?: string; max_tokens?: number }) {
    if (!this.env.HF_TOKEN) throw new Error("HF_TOKEN secret is not set");
    const turnId = crypto.randomUUID().slice(0, 8);
    const response = await fetch(`${this.env.LLM_BASE_URL.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${this.env.HF_TOKEN}`,
        "content-type": "application/json",
        "x-hf-session-id": this.sessionId(),
      },
      body: JSON.stringify({
        model: this.env.LLM_MODEL,
        stream: true,
        stream_options: { include_usage: true },
        temperature: 0.95,
        top_p: 0.95,
        // DeepSeek V4.1 reasons by default and spends the whole budget on hidden tokens.
        // Verified 19/12/2026 on the HF router: "none" gives 0 reasoning tokens on all listed providers.
        reasoning_effort: "none",
        max_tokens: Math.min(body.max_tokens ?? 300, 700),
        messages: [
          { role: "system", content: "Sei il Master di un gioco di ruolo in italiano. Rispondi in 120-200 parole." },
          { role: "user", content: body.prompt ?? "Aldo entra nella taverna del porto, fradicio di pioggia." },
        ],
      }),
    });
    if (!response.ok || !response.body) {
      const detail = (await response.text()).slice(0, 800);
      this.broadcast({ type: "turn_failed", turn_id: turnId, status: response.status });
      throw new Error(`LLM ${response.status}: ${detail}`);
    }

    this.broadcast({ type: "turn_started", turn_id: turnId });
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    let text = "";
    let deltas = 0;
    let usage: unknown = null;
    let provider: string | null = response.headers.get("x-inference-provider");

    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      let nl: number;
      while ((nl = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") continue;
        try {
          const chunk = JSON.parse(data);
          if (chunk.usage) usage = chunk.usage;
          const delta: string | undefined = chunk.choices?.[0]?.delta?.content;
          if (delta) {
            text += delta;
            deltas++;
            this.broadcast({ type: "narration_delta", turn_id: turnId, text: delta });
          }
        } catch {
          /* partial or non-JSON keep-alive line */
        }
      }
    }
    const clients = this.broadcast({ type: "turn_done", turn_id: turnId });
    return { turn_id: turnId, provider, deltas, chars: text.length, clients, usage };
  }

  private acceptSocket(request: Request): Response {
    if (request.headers.get("upgrade") !== "websocket") return json({ error: "expected_websocket" }, 426);
    const pair = new WebSocketPair();
    // Hibernation API: the DO can be evicted while sockets stay open.
    this.ctx.acceptWebSocket(pair[1]);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    let data: { type?: string } = {};
    try {
      data = JSON.parse(typeof message === "string" ? message : new TextDecoder().decode(message));
    } catch {
      /* ignore */
    }
    if (data.type === "hello") ws.send(JSON.stringify({ type: "presence", clients: this.ctx.getWebSockets().length }));
  }

  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    ws.close(code, "bye");
  }
}
