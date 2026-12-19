import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";

/**
 * Runs queued jobs deterministically: makes them due and fires the alarm, `rounds` times or until
 * the queue is empty. Waits for a job Miniflare may already be running on its own alarm.
 */
export async function drainJobs(stub: DurableObjectStub, rounds = 50) {
  for (let i = 0; i < rounds; i++) {
    const pending = await runInDurableObject(stub, async (_i: unknown, state: DurableObjectState) => {
      const n = state.storage.sql
        .exec<{ n: number }>("SELECT count(*) AS n FROM jobs WHERE status IN ('queued','running')")
        .one().n;
      state.storage.sql.exec("UPDATE jobs SET run_after = ? WHERE status = 'queued'", new Date(0).toISOString());
      if (n) await state.storage.setAlarm(Date.now());
      return n;
    });
    if (!pending) return;
    await runDurableObjectAlarm(stub);
    await new Promise((r) => setTimeout(r, 20)); // lets a job started by Miniflare's own alarm finish
  }
}
