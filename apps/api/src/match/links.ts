import { conclude, remember } from "./past";
import { coverage, told } from "./repeats";
import { ahead, type BeatKind, type Step, type Thread, type Weave } from "./threads";
import type { FactRow } from "./memory";

// One story, whoever keeps it (Riccardo, 01/01/2027: "devi fare in modo che queste meccaniche siano collegate tra di
// loro"). The threads are the centre: when a beat happens, memory, missed hooks, clocks, agendas, secrets and the long
// term learn it from the same place, in the same transaction, and lose it together when the turn is undone.
//   clocks    threads.ts, clocksMoved / clockMost      agendas   npcs.ts, beatOf
//   hooks     hooks.ts, afterTurn(…, lived)            secrets   threads.ts, tiedRefs; prep.ts, secrets by beat
//   facts     here                                     long term here, forTheLongTerm

/** How much each kind of beat weighs among the facts (past.ts): a turning point of the story is one of the memory too. */
const WEIGHS: Record<BeatKind, number> = { aggancio: 3, indizio: 4, ostacolo: 3, svolta: 5, climax: 5, conseguenza: 4 };
const SOURCE = "filo:";

const beatOfStep = (s: Step, threads: Thread[]) => threads.find((t) => t.id === s.thread)?.tappe.find((b) => b.id === s.beat);
const stepsAt = ({ w }: Weave, turnId: number) => (w.steps ?? []).filter((s) => s.turn === turnId);

/** "Colli" is enough for Dario Colli, and the sheets may shout their names. */
const spoken = (name: string, text: string) => { const said = new Set(text.toLowerCase().match(/[a-zà-ü]{3,}/g)); return (name.toLowerCase().match(/[a-zà-ü]{3,}/g) ?? []).some((w) => w !== "don" && said.has(w)); };
/** What of the threads has happened in this turn, in the words of the story. */
export const livedNow = (steps: Step[], threads: Thread[]): string[] => steps.flatMap((s) => [s.fact ?? "", beatOfStep(s, threads)?.cosa ?? ""]).filter(Boolean);

/**
 * The beats of a turn among the facts, after whoever writes the facts has written theirs: what they said already only
 * takes its weight. A thread that is over closes its own facts: still true, no longer in front of the Master at every turn.
 * Returns whether there is something new to index.
 */
export function beatsToFacts(sql: SqlStorage, weave: Weave, turnId: number, names: string[] = []): boolean {
  const { threads, w } = weave;
  const steps = stepsAt(weave, turnId);
  let fresh = false;
  for (const s of steps) {
    const beat = beatOfStep(s, threads);
    // The beats the players have jumped over did not happen in front of them: they leave no fact.
    if (!beat || !s.fact) continue;
    const fact = s.fact, weight = WEIGHS[beat.tipo];
    const near = sql.exec<FactRow>("SELECT * FROM facts WHERE retracted = 0 AND turn_id = ? AND visibility = 'party'", turnId).toArray()
      .map((f) => ({ f, share: Math.max(coverage(f.text, told([fact])), coverage(fact, told([f.text]))) })).sort((a, b) => b.share - a.share)[0];
    const said = near && near.share >= 0.5 ? near.f : null;
    const id = remember(sql, { text: said?.text ?? fact, about: [...new Set(names)].filter((n) => spoken(n, fact)).slice(0, 8), weight }, turnId);
    fresh ||= !said;
    sql.exec("UPDATE facts SET source = ? WHERE id = ? AND turn_id = ?", `${SOURCE}${s.thread} ${s.beat}`, id, turnId);
  }
  for (const id of new Set(steps.map((s) => s.thread))) {
    const t = threads.find((x) => x.id === id);
    if (t && !ahead(w, t).length) conclude(sql, sql.exec<{ id: number }>("SELECT id FROM facts WHERE retracted = 0 AND source LIKE ? AND turn_id <> ?", `${SOURCE}${id} %`, turnId).toArray().map((f) => f.id), turnId);
  }
  return fresh;
}

/** What the players have lived of each thread: safe for a call that must not give anything away. */
export const livedText = (sql: SqlStorage, most = 12): string[] =>
  sql.exec<FactRow>("SELECT * FROM facts WHERE retracted = 0 AND visibility = 'party' AND source LIKE ? ORDER BY id DESC LIMIT ?", `${SOURCE}%`, most).toArray().reverse()
    .map((f) => `- [${f.source.slice(SOURCE.length).split(" ")[0]}] ${f.text}`);

/**
 * Whether the long term must think again: after a climax, or for a turning point nobody had planned. One that was a beat
 * of the threads is the plan going as it should. `heavy`: a fact of weight 5 has been written by who keeps the memory.
 */
export function forTheLongTerm(steps: Step[], threads: Thread[], heavy: boolean): "climax" | "unforeseen" | null {
  const kinds = steps.map((s) => beatOfStep(s, threads)?.tipo);
  return kinds.includes("climax") ? "climax" : heavy && !kinds.includes("svolta") ? "unforeseen" : null;
}

/** The thread something belongs to, by its words; "" when it is not clear. */
export function threadOfText(text: string, threads: Thread[]): string {
  const best = threads.map((t) => ({ id: t.id, share: Math.max(...t.tappe.map((b) => coverage(text, told([b.cosa, b.come])))) })).sort((a, b) => b.share - a.share)[0];
  return best && best.share >= 0.5 ? best.id : "";
}
