/**
 * Job queue on a DO's SQLite `jobs` table, driven by the DO alarm (plan 4: alarms last ≤ 15 min,
 * so jobs must be idempotent and resumable: each handler persists its own progress).
 *
 * Long jobs run in slices: a handler checks `slice.timeUp()` after each unit of work it has saved
 * and returns "continue" to be resumed by the next alarm. A slice is not a failed attempt.
 */
export type Slice = { timeUp(): boolean };
export type JobHandler = (payload: Record<string, unknown>, job: JobRow, slice: Slice) => Promise<void | "continue">;

export type JobRow = {
  id: number;
  kind: string;
  payload_json: string;
  status: "queued" | "running" | "done" | "failed";
  attempts: number;
  run_after: string;
  last_error: string | null;
  created_at: string;
  finished_at: string | null;
};

const MAX_ATTEMPTS = 3;
const BACKOFF_MS = [5_000, 30_000, 120_000];
/** A job left "running" longer than this (crash, eviction) is retried. */
const STALE_RUNNING_MS = 15 * 60_000;
/** Work per alarm: well under the 15-minute alarm limit, leaving room for one slow LLM call. */
export const DEFAULT_SLICE_MS = 5 * 60_000;

export class JobQueue {
  constructor(
    private storage: DurableObjectStorage,
    private handlers: Record<string, JobHandler>,
    private sliceMs = DEFAULT_SLICE_MS,
  ) {}

  private get sql() {
    return this.storage.sql;
  }

  /** Enqueues unless an identical job (kind + payload) is already queued or running. */
  async enqueue(kind: string, payload: Record<string, unknown> = {}, delayMs = 0): Promise<number> {
    const payloadJson = JSON.stringify(payload);
    const existing = this.sql
      .exec<{ id: number }>(
        "SELECT id FROM jobs WHERE kind = ? AND payload_json = ? AND status IN ('queued','running')",
        kind,
        payloadJson,
      )
      .toArray()[0];
    if (existing) return existing.id;
    const runAfter = new Date(Date.now() + delayMs).toISOString();
    const id = this.sql
      .exec<{ id: number }>(
        "INSERT INTO jobs (kind, payload_json, status, run_after, created_at) VALUES (?, ?, 'queued', ?, ?) RETURNING id",
        kind,
        payloadJson,
        runAfter,
        new Date().toISOString(),
      )
      .one().id;
    await this.schedule();
    return id;
  }

  get(id: number): JobRow | null {
    return this.sql.exec<JobRow>("SELECT * FROM jobs WHERE id = ?", id).toArray()[0] ?? null;
  }

  list(limit = 50): JobRow[] {
    return this.sql.exec<JobRow>("SELECT * FROM jobs ORDER BY id DESC LIMIT ?", limit).toArray();
  }

  /** Sets the alarm to the earliest pending job. */
  async schedule(): Promise<void> {
    const next = this.sql
      .exec<{ run_after: string }>(
        "SELECT run_after FROM jobs WHERE status = 'queued' ORDER BY run_after LIMIT 1",
      )
      .toArray()[0];
    if (!next) return;
    const at = Math.max(Date.parse(next.run_after), Date.now());
    const current = await this.storage.getAlarm();
    if (current === null || current > at) await this.storage.setAlarm(at);
  }

  private nextDue(kinds?: string[]): JobRow | undefined {
    const of = kinds ? ` AND kind IN (${kinds.map(() => "?").join(", ")})` : "";
    return this.sql
      .exec<JobRow>(`SELECT * FROM jobs WHERE status = 'queued' AND run_after <= ?${of} ORDER BY run_after, id LIMIT 1`, new Date().toISOString(), ...(kinds ?? []))
      .toArray()[0];
  }

  /**
   * For a handler with one long wait (a wide LLM call nobody at the table waits for): the short jobs of
   * these kinds go on meanwhile, one at a time. A failed job keeps its own attempts, as always.
   */
  async alongside<T>(work: Promise<T>, kinds: string[], slice: Slice, everyMs = 400): Promise<T> {
    let over = false;
    const end = work.then(() => void (over = true), () => void (over = true));
    while (!over) {
      const job = this.nextDue(kinds);
      if (job) await this.run(job, slice);
      else await Promise.race([end, new Promise((r) => setTimeout(r, everyMs))]);
    }
    return work;
  }

  /** One job, its outcome written down. */
  private async run(job: JobRow, slice: Slice): Promise<void | "continue"> {
    this.sql.exec(
      "UPDATE jobs SET status = 'running', attempts = attempts + 1, run_after = ? WHERE id = ?",
      new Date().toISOString(),
      job.id,
    );
    const handler = this.handlers[job.kind];
    try {
      if (!handler) throw new Error(`Nessun gestore per il job ${job.kind}`);
      const result = await handler(JSON.parse(job.payload_json), job, slice);
      if (result === "continue") {
        // Progress is saved by the handler: requeue without spending an attempt.
        this.sql.exec(
          "UPDATE jobs SET status = 'queued', attempts = attempts - 1, last_error = NULL, run_after = ? WHERE id = ?",
          new Date().toISOString(),
          job.id,
        );
        return "continue";
      }
      this.sql.exec(
        "UPDATE jobs SET status = 'done', last_error = NULL, finished_at = ? WHERE id = ?",
        new Date().toISOString(),
        job.id,
      );
    } catch (err) {
      const attempts = job.attempts + 1;
      const message = String(err instanceof Error ? err.message : err).slice(0, 1000);
      if (attempts >= MAX_ATTEMPTS) {
        this.sql.exec(
          "UPDATE jobs SET status = 'failed', last_error = ?, finished_at = ? WHERE id = ?",
          message,
          new Date().toISOString(),
          job.id,
        );
      } else {
        const delay = BACKOFF_MS[attempts - 1] ?? 120_000;
        this.sql.exec(
          "UPDATE jobs SET status = 'queued', last_error = ?, run_after = ? WHERE id = ?",
          message,
          new Date(Date.now() + delay).toISOString(),
          job.id,
        );
      }
    }
  }

  /** Called from the DO's alarm(): runs due jobs one at a time, then reschedules. */
  async runDue(maxJobs = 20): Promise<void> {
    const deadline = Date.now() + this.sliceMs;
    const slice: Slice = { timeUp: () => Date.now() >= deadline };
    const staleBefore = new Date(Date.now() - STALE_RUNNING_MS).toISOString();
    this.sql.exec("UPDATE jobs SET status = 'queued' WHERE status = 'running' AND run_after < ?", staleBefore);

    for (let i = 0; i < maxJobs && !(i > 0 && slice.timeUp()); i++) {
      const job = this.nextDue();
      if (!job) break;
      if ((await this.run(job, slice)) === "continue") break;
    }
    await this.schedule();
  }

  /** Re-queues a failed job (admin "Riprova"). */
  async retry(id: number): Promise<boolean> {
    const changed = this.sql
      .exec("UPDATE jobs SET status = 'queued', attempts = 0, run_after = ? WHERE id = ? AND status = 'failed' RETURNING id", new Date().toISOString(), id)
      .toArray().length;
    if (changed) await this.schedule();
    return changed > 0;
  }
}
