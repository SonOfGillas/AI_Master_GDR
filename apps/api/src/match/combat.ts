// Combat turns kept by the server (Riccardo, 20/12/2026: "è importante che vengano rispettati i turni").
// The planner says when a fight starts and ends and who fights; the server orders the combatants by DEX,
// lets only the PC whose turn it is act, has the Master resolve enemies and party NPCs up to the next PC,
// and counts the rounds. The state lives in the world ("combattimento.stato"), so undo takes it back.

export const COMBAT_KEY = "combattimento.stato";

export interface Combatant {
  nome: string;
  des: number;
  /** pg: a player's character, who waits for their player; png: a party NPC; nemico: an enemy. */
  tipo: "pg" | "png" | "nemico";
  /** The character's id, for PCs and party NPCs. */
  id?: string;
  /** Where their HP are in the match state, and the maximum (PCs and party NPCs). */
  hp_key?: string;
  hp_max?: number;
}

export interface CombatState {
  round: number;
  ordine: Combatant[];
  /** The next slot to act. */
  indice: number;
  /** A PC whose action waits for their roll: the turn after the roll resolves it and the slots after. */
  attesa?: string;
  /** PCs who already acted this round out of order (who starts a fight): their slot is skipped once. */
  agito?: string[];
  /** Who dodged or fought back, and in which round (outnumbered: the next attacks get a bonus die). */
  difese?: Record<string, number>;
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
/** "Ada" is Ada Ferri; "Cultista 1" is not Cultista 2, nor is Bruno Volpe Bruno Neri. */
export function sameName(a: string, b: string): boolean {
  if (norm(a) === norm(b)) return true;
  const [x, y] = [a, b].map((s) => norm(s.replace(/\([^)]*\)?/g, " ").split(",")[0]!).split(" ")).sort((p, q) => p.length - q.length) as [string[], string[]];
  if (x[0] !== y[0]) return false;
  return x.every((w) => y.includes(w)) || (x.length > 1 && x.at(-1) === y.at(-1) && !/^\d+$/.test(x.at(-1)!));
}

/** DEX order, highest first; on a tie the PCs act before the others (they hold initiative in the rules' spirit). */
export function startCombat(list: Combatant[]): CombatState {
  const seen = new Set<string>();
  const ordine = list.filter((c) => (seen.has(norm(c.nome)) ? false : (seen.add(norm(c.nome)), true)))
    .sort((a, b) => b.des - a.des || (a.tipo === "pg" ? -1 : 0) - (b.tipo === "pg" ? -1 : 0));
  return { round: 1, ordine, indice: 0 };
}

/**
 * The slots this Master turn resolves, from the next slot: the non-PCs up to the first PC who can act;
 * if that PC is the actor, their action and then the non-PCs up to the next PC. `out` (dead PCs, enemies
 * down) are skipped. Returns the new state and who waits next.
 */
export function resolveSlots(s: CombatState, actor: string | null, out: (c: Combatant) => boolean): {
  next: CombatState; resolved: { c: Combatant; round: number }[]; waitingFor: Combatant | null; actorActed: boolean;
} {
  const n = s.ordine.length;
  let { indice, round } = s;
  const resolved: { c: Combatant; round: number }[] = [];
  let actorActed = false;
  for (let steps = 0; steps < 2 * n + 1 && n > 0; steps++) {
    const c = s.ordine[indice]!;
    const already = c.tipo === "pg" && (s.agito ?? []).some((x) => sameName(x, c.nome));
    if (already) s = { ...s, agito: (s.agito ?? []).filter((x) => !sameName(x, c.nome)) };
    if (!out(c) && !already) {
      if (c.tipo === "pg") {
        if (actorActed || !actor || !sameName(c.nome, actor)) return { next: { ...s, indice, round }, resolved, waitingFor: c, actorActed };
        actorActed = true;
      }
      resolved.push({ c, round });
    }
    indice++;
    if (indice >= n) {
      indice = 0;
      round++;
    }
  }
  return { next: { ...s, indice, round }, resolved, waitingFor: null, actorActed };
}

/** The PC who must act now, if any (the first PC from the next slot who is not out). */
export function waitingPc(s: CombatState, out: (c: Combatant) => boolean): Combatant | null {
  for (let i = 0; i < s.ordine.length; i++) {
    const c = s.ordine[(s.indice + i) % s.ordine.length]!;
    if (!out(c) && c.tipo === "pg" && !(s.agito ?? []).some((x) => sameName(x, c.nome))) return c;
  }
  return null;
}

const TIPO_IT = { pg: "PG", png: "PNG del party", nemico: "nemico" };

/** The <fase> block in combat: the order with who acts now, and what this turn resolves. */
export function renderCombat(s: CombatState, actor: string | null, out: (c: Combatant) => boolean, rollOnly = false): string {
  const r = resolveSlots(s, actor, out);
  const order = s.ordine.map((c, i) => `${i === s.indice ? "▶ " : ""}${c.nome} (${TIPO_IT[c.tipo]}, DES ${c.des})${out(c) ? " [fuori combattimento]" : ""}`).join(" → ");
  if (rollOnly) {
    return `Combattimento in corso, round ${s.round}. Ordine per DES (lo tiene il sistema): ${order}.\nRisolvi solo l'esito del tiro appena fatto: nessun altro combattente agisce ora.`;
  }
  return [
    `Combattimento in corso, round ${s.round}. Ordine per DES (lo tiene il sistema): ${order}.`,
    "Se chiedi un tiro al PG di turno, racconta fino alla sua azione e fermati: il suo esito e chi viene dopo si risolvono dopo il tiro.",
    r.resolved.length
      ? `In questo turno risolvi, in quest'ordine e una sola azione ciascuno: ${r.resolved.map((x) => `${x.c.nome}${x.round > s.round ? ` (round ${x.round})` : ""}`).join(", ")}.`
      : "In questo turno nessun combattente agisce prima del PG che aspetti.",
    r.waitingFor ? `Poi tocca a ${r.waitingFor.nome}: fermati lì, descrivi la situazione e chiedigli cosa fa. Non decidere la sua azione.` : "",
    r.resolved.some((x) => x.c.tipo === "nemico")
      ? `Ogni nemico in questo elenco (${r.resolved.filter((x) => x.c.tipo === "nemico").map((x) => x.c.nome).join(", ")}) DEVE agire ora: un attacco in "attacchi" oppure cosa fa in "azioni_nemici". Se non scrivi nulla, il sistema lo fa attaccare.`
      : "",
    "I nemici e i PNG del party agiscono quando arriva il loro posto: ogni attacco va in \"attacchi\"; il sistema tira per colpire, le difese e i danni.",
    "Il combattimento finisce con la fuga, la resa o la sconfitta di una parte: allora metti combattimento.azione = \"finisce\".",
  ].filter(Boolean).join("\n");
}

/**
 * The narration of a combat turn, held short by the server (Riccardo, 20/12/2026: "il master deve essere
 * MOLTO più conciso"; live test 14: the prompt alone gave 115-135 words and up to five lines of dialogue).
 * Keeps the first quoted line only, drops the sentences past the word limit, and always keeps the last
 * sentence, the one that asks the PC what they do.
 */
export function tightenCombat(text: string, maxWords = 100, maxQuotes = 1): string {
  const paragraphs = text.trim().split(/\n\s*\n/).map(sentences);
  // Cut by the token limit in the middle of a sentence: that piece goes.
  const tail = paragraphs[paragraphs.length - 1]!;
  if (paragraphs.flat().length > 1 && tail.length && !/[.!?…»]$/.test(tail[tail.length - 1]!)) tail.pop();
  const all = paragraphs.flat();
  if (!all.length) return text;
  const last = all[all.length - 1]!;
  let quotes = 0;
  let words = last.split(/\s+/).length;
  const kept = paragraphs.map((ss) => ss.filter((s) => {
    if (s === last) return true;
    if (/«/.test(s) && ++quotes > maxQuotes) return false;
    const w = s.split(/\s+/).length;
    if (words + w > maxWords) return false;
    words += w;
    return true;
  }));
  return kept.filter((ss) => ss.length).map((ss) => ss.join(" ")).join("\n\n");
}

/** Sentences, never cut inside «…», and only where the next one starts with a capital or a quote. */
function sentences(p: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < p.length; i++) {
    const ch = p[i]!;
    if (ch === "«") depth++;
    else if (ch === "»") depth = Math.max(0, depth - 1);
    if (depth || !/[.!?…»]/.test(ch) || (ch === "»" && !/[.!?…]/.test(p[i - 1] ?? ""))) continue;
    const next = /^\s+(\S)/.exec(p.slice(i + 1));
    if (next && /[A-ZÀ-Ý«"]/.test(next[1]!)) {
      out.push(p.slice(start, i + 1).trim());
      start = i + 1;
    }
  }
  if (p.slice(start).trim()) out.push(p.slice(start).trim());
  return out;
}
