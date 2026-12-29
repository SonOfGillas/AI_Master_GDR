// The story page's words and small rules, apart from React so they can be tested.

/** New messages after the ones already there; those taken back go away. */
export function merge(old, view) {
  const gone = new Set(view.hidden);
  const known = new Set(old.map((m) => m.id));
  const kept = old.filter((m) => !gone.has(m.id));
  const added = view.messages.filter((m) => !known.has(m.id));
  return added.length || kept.length !== old.length ? [...kept, ...added].sort((a, b) => a.id - b.id) : old;
}

const list = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} e ${xs.at(-1)}`);

const STEPS = { queued: "Il Master ci pensa…", scenario: "Il Master scrive lo scenario: la prima volta servono alcuni minuti…", master_plan: "Il Master prepara il piano della storia…", session_prep: "Il Master prepara le prime scene…", plan: "Il Master decide che cosa succede…", narrate: "Il Master racconta…", god: "La God mode applica la correzione…" };

/** What is going on, in a line: who the story waits for. */
export function statusText(v) {
  if (v.turn?.status === "running") return STEPS[v.step] ?? STEPS.queued;
  const r = v.round;
  if (!r || !r.waiting.length) return "";
  const names = list(r.waiting);
  if (r.phase === "tiri") return r.me ? "" : `Si aspetta il tiro di ${names}.`;
  if (r.phase === "concorso") return r.me ? "" : `La storia aspetta il concorso: manca ${names}.`;
  if (r.phase === "lotta") return r.me ? "" : `La storia aspetta la lotta di ${names}.`;
  if (r.phase === "tempo") return r.me ? "" : `Si aspetta ${names}: è una cosa lunga.`;
  if (r.me) return r.waiting.length > 1 && r.declared.length ? `Tocca a te. Hanno già scritto: ${list(r.declared)}.` : "Tocca a te: che cosa fai?";
  // Another group has the word: mine can write in the meantime.
  if (v.busy) return `Si aspetta ${names}.`;
  if (r.spoken === false) return `Adesso tocca a ${names}. Se vuoi, puoi già scrivere.`;
  return `Hai già scritto. Si aspetta ${names}.`;
}

const OUTCOMES = { critico: ["Riuscito alla grande", "good"], riuscito: ["Riuscito", "good"], fallito: ["Non riuscito", "bad"], disastro: ["Disastro", "bad"] };
export const outcomeText = (o) => OUTCOMES[o] ?? [o, ""];

/** The best a shop will take: money on one side, what is there on the other. */
export const canBuy = (price, money) => (price > 0 ? Math.min(99, Math.floor(money / price)) : 0);
