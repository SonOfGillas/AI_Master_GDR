/** The thread an entry of the scene serves, and the beat it leads to, in words; null for background, or without threads. */
export function serves(p, threads) {
  const t = p.role === "sfondo" ? null : threads?.list?.find((x) => x.id === p.thread);
  if (!t) return null;
  // A beat that has happened is not where it leads any more.
  const b = p.end ? null : t.beats.find((x) => x.id === p.beat && !x.done);
  return { thread: t.name, beat: b?.what ?? "" };
}
