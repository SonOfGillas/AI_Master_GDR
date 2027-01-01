import { z } from "zod";
import type { Beat, Step, Thread, Woven } from "./threads";
import { ANYBODY, mainName, sameOne, wordsOf } from "./stakes";

// The backbone of a whole story, over the threads of threads.ts, in both games. Why (Riccardo, 01/01/2027: "devi ragionare
// sui problemi alla radice"): two adventures played from the first scene, and in one the same affair was told for ninety
// turns, three main threads born one from the other, while the chapter the player was waiting for stayed "secondary" for
// 123. Nothing said which chapter comes next, how long one may last, or that what happens outside of a plan (a battle, an
// arrival) closes a beat. So the long-term plan keeps the chapters in order, a main thread is one chapter, and the server counts.

const text = (n: number) => z.coerce.string().trim().transform((x) => (x.length > n ? `${x.slice(0, n - 1).trimEnd()}…` : x)).catch("").default("");
const end = (t: string) => t.replace(/[.\s]+$/, "");

// ---------- chapters ----------

export const CHAPTERS_MOST = 16;
export interface Chapter { id: string; title: string; question: string; ends: string; /** Said to be over by the plan: what was played before the server counted. */ done?: boolean }
const ChapterSchema = z.object({ id: text(8), titolo: text(120).pipe(z.string().min(1)), domanda: text(250), finisce_quando: text(300), stato: text(20) });
/** From the long-term plan. Without any, the chapters of the scenario, where the game keeps them. */
export function chaptersOf(plan: Record<string, unknown> | null | undefined, scenario: { titolo: string; passaggio: string }[] = []): Chapter[] {
  const said = Array.isArray(plan?.capitoli) ? plan.capitoli : [];
  const used = new Set<string>();
  const list = (said.length ? said : scenario.map((c) => ({ titolo: c.titolo, finisce_quando: c.passaggio }))).flatMap((x) => { const r = ChapterSchema.safeParse(x); return r.success ? [r.data] : []; }).slice(0, CHAPTERS_MOST);
  return list.map((c) => {
    let id = /^c\d{1,2}$/.test(c.id) && !used.has(c.id) ? c.id : "";
    for (let n = 1; !id; n++) if (!used.has(`c${n}`) && !list.some((x) => x.id === `c${n}`)) id = `c${n}`;
    used.add(id);
    return { id, title: c.titolo, question: c.domanda, ends: c.finisce_quando, ...(/^fatt|^finit|^chius/i.test(c.stato) ? { done: true } : {}) };
  });
}
/** A new plan does not take away the chapters that have been lived, nor gives their ids to others. */
export function keptChapters(was: Record<string, unknown> | null, next: Record<string, unknown>, done: string[]): Record<string, unknown> {
  const raw = (c: Chapter) => ({ id: c.id, titolo: c.title, domanda: c.question, finisce_quando: c.ends, ...(c.done || done.includes(c.id) ? { stato: "fatto" } : {}) });
  const before = chaptersOf(was), now = chaptersOf(next);
  if (!now.length) return before.length ? { ...next, capitoli: before.map(raw) } : next;
  const lived = before.filter((c) => done.includes(c.id));
  return { ...next, capitoli: [...lived, ...now.filter((c) => !done.includes(c.id))].map(raw) };
}
const isOver = (w: Woven, c: Chapter) => !!c.done || (w.chapters ?? []).includes(c.id);
/** The chapter being told: the first that has not had its end. */
export const chapterNow = (chapters: Chapter[], w: Woven): Chapter | undefined => chapters.find((c) => !isOver(w, c));

/** For who plans and who prepares: where the story is, and what comes after. */
export function spineText(chapters: Chapter[], w: Woven, threads: Thread[]): string[] {
  if (!chapters.length) return [];
  const now = chapterNow(chapters, w);
  return chapters.map((c) => {
    const t = threads.find((x) => x.capitolo === c.id);
    const state = isOver(w, c) ? "FATTO" : c === now ? `IN CORSO${t ? ` (filone ${t.id})` : ""}` : "DOPO";
    return `[${c.id}] ${state}: «${c.title}».${state === "FATTO" ? "" : `${c.question ? ` Domanda: ${end(c.question)}.` : ""}${c.ends ? ` Finisce quando: ${end(c.ends)}.` : ""}`}`;
  });
}

/**
 * Which chapter each thread tells: a main one without, or with one already over, tells the chapter in progress. Written
 * as secondary while another chapter took its place, the chapter in progress goes back to the front.
 */
export function onSpine(next: Thread[], chapters: Chapter[], w: Woven): Thread[] {
  const now = chapterNow(chapters, w);
  if (!now) return next.map((t) => (t.capitolo && !chapters.some((c) => c.id === t.capitolo) ? { ...t, capitolo: undefined } : t));
  const known = next.map((t) => (chapters.some((c) => c.id === t.capitolo && !isOver(w, c)) ? t : { ...t, capitolo: undefined }));
  const main = known.find((t) => t.ruolo === "principale");
  const due = known.find((t) => t !== main && t.capitolo === now.id);
  if (main && due && main.capitolo !== now.id) return [{ ...due, ruolo: "principale" as const }, ...known.filter((t) => t !== due).map((t) => ({ ...t, ruolo: "secondario" as const }))];
  // Two main ones: the first is ending, the other is already the chapter after.
  const after = chapters.find((c) => c !== now && !isOver(w, c));
  return known.map((t) => (t === main ? (t.capitolo ? t : { ...t, capitolo: now.id }) : t.ruolo === "principale" && after && (!t.capitolo || t.capitolo === main?.capitolo) ? { ...t, capitolo: after.id } : t));
}

// ---------- the beats of a thread, as many as it may have ----------

/** Beats of a main thread, from its first to its last, however many times its scenes are prepared again. */
export const MAIN_MOST = 7;
export const SIDE_MOST = 4;
/** In a row in the same place: then the story moves. */
const PLACE_MOST = 2;

const THEN = /[.;]\s+(?=(?:poi|più tardi|il giorno dopo|la mattina dopo|la sera dopo|la notte dopo|il mattino dopo|l['’]indomani|ore dopo|qualche ora dopo)\b)/iu;
/** One beat is one moment: what was written as two ("la diga perde. La mattina dopo cede") becomes two, or it is never over. */
export function moments<B extends Beat>(beats: B[]): B[] {
  return beats.flatMap((b) => {
    const parts = b.cosa.split(THEN).map((x) => x.trim()).filter((x) => x.split(/\s+/).length >= 4);
    return parts.length < 2 || b.cosa.split(THEN).length !== parts.length ? [b] : parts.map((cosa, i) => ({ ...b, cosa: cosa.replace(/^\p{Ll}/u, (c) => c.toUpperCase()), ...(i < parts.length - 1 ? { guadagno: undefined, prova: undefined, si_compie: undefined } : {}) }));
  });
}
const middle = (b: Beat) => b.tipo === "indizio" || b.tipo === "ostacolo" || b.tipo === "aggancio";
/** At most so many: what goes first is the road, never the turning point, the climax or what comes of it. */
export function trimmed<B extends Beat>(beats: B[], most: number): B[] {
  const out = [...beats];
  for (let i = PLACE_MOST; i < out.length; i++) {
    const spot = out[i]!.dove;
    if (spot && out[i]!.tipo !== "aggancio" && middle(out[i]!) && out.slice(i - PLACE_MOST, i).every((b) => b.dove && sameSpot(b.dove, spot))) out.splice(i--, 1);
  }
  while (out.length > Math.max(1, most)) {
    const last = (is: (b: B) => boolean) => out.reduce((at, b, i) => (i > 0 && is(b) ? i : at), -1);
    const at = [last((b) => b.tipo === "ostacolo"), last((b) => b.tipo === "indizio"), last((b) => b.tipo === "aggancio"), out.length > 2 ? out.length - 2 : out.length - 1].find((i) => i > 0);
    out.splice(at ?? out.length - 1, 1);
  }
  return out;
}

// ---------- a place ----------

/** "Porta del corridoio, stadio" is "corridoio dello stadio": most of the words of the shorter one, or as many as `share`. */
export function sameSpot(a: string, b: string, share = 0.6): boolean {
  const [x, y] = [new Set(wordsOf(a)), new Set(wordsOf(b))];
  if (!x.size || !y.size) return false;
  return [...x].filter((w) => y.has(w)).length / Math.min(x.size, y.size) >= share;
}
/** How many turns in a row they have been here, whatever the room. */
export function stayed(places: string[] | undefined, here: string): number {
  let n = 0;
  for (const p of [...(places ?? [])].reverse()) if (sameSpot(p, here, 0.5)) n++; else break;
  return n;
}

// ---------- what happens outside of a plan ----------

export interface Happened { /** Battles and fights just over. */ fought?: { who: string; text: string }[]; /** Where they are. */ place?: string }
const FIGHT = /\b(lott\p{L}*|sfid\p{L}*|batt(?:e|aglia|ono|ere)\p{L}*|duell\p{L}*|scontr\p{L}*|combatt\p{L}*)/iu;
const HOW = /^\s*(lotta|scontro|arrivo)\b[\s:]*(?:con|contro|a|ad|in|al|allo|alla|ai|alle|nel|nella|il|la|lo|l['’])?\s*(.*)$/iu;
/**
 * The beats these bring about, by themselves. In the trial a battle that was a beat had been fought, no plan could say so
 * in the right words, and six turns later the same opponent asked for it again.
 */
export function stepsByEvents(threads: Thread[], w: Woven, h: Happened, turn: number): Step[] {
  const fought = h.fought ?? [];
  const closes = (b: Beat, next: boolean): string => {
    const how = HOW.exec(b.si_compie ?? "");
    if (how && /arrivo/i.test(how[1]!)) return next && h.place && how[2] && sameSpot(how[2], h.place) ? `Sono arrivati: ${h.place}` : "";
    const named = (who: string) => { const own = wordsOf(mainName(who)).filter((x) => !ANYBODY.has(x)), said = new Set(wordsOf(b.cosa)); return own.some((x) => said.has(x)); };
    return fought.find((f) => f.who && (how ? !how[2] || sameOne(how[2], f.who) : FIGHT.test(b.cosa) && named(f.who)))?.text ?? "";
  };
  return threads.flatMap((t) => {
    const left = t.tappe.filter((b) => !(w.steps ?? []).some((s) => s.thread === t.id && s.beat === b.id)).slice(0, 3);
    const facts = left.map((b, i) => closes(b, i === 0));
    const at = facts.findIndex(Boolean);
    return at < 0 ? [] : left.slice(0, at + 1).map((b, i) => ({ thread: t.id, beat: b.id, turn, ...(i === at ? { fact: facts[at]!.slice(0, 400) } : {}) }));
  });
}

// ---------- the same words in the prompts of both games ----------

export const CHAPTERS_JSON = ` "capitoli":[{"id":"c1","titolo":"","domanda":"la domanda a cui il capitolo risponde","finisce_quando":"il fatto preciso che lo chiude","stato":"fatto|in_corso|dopo"}],`;
/** For the long-term plan. `who`: how the players' characters are called. */
export const chaptersRule = (who: string) => `- "capitoli": la spina dorsale di tutta l'avventura, dal primo momento al finale, in ordine: da 3 a 8 per uno scenario breve, uno per ogni sessione o atto se il testo è diviso così. Vengono dallo scenario, nel suo ordine: non saltarne, non unirne, non rimandarne uno perché quello prima piace. Ciò che ${who} vogliono ottenere (il loro traguardo, la persona che cercano) è il cuore di un capitolo, mai una cosa da fare dopo. In <capitoli> c'è a che punto sono: un capitolo FATTO resta com'è, con il suo id; gli altri puoi adattarli a ciò che è successo, tenendo gli id. "stato" è "fatto" solo se il suo "finisce_quando" è già successo davvero in partita.`;
/** For the preparation. */
export const SPINE_RULE = `  - UN FILONE PRINCIPALE È UN CAPITOLO: in "capitolo" scrivi il suo id da <capitoli>. È sempre quello IN CORSO. Quando finisce, il principale nuovo è il capitolo DOPO, non un'altra puntata di quello finito: le sue conseguenze diventano una tappa, o un filone secondario. Un capitolo non si allunga: in tutto ha al massimo ${MAIN_MOST} tappe, contando quelle FATTE.
  - UNA TAPPA È UN MOMENTO SOLO: un posto, un'ora, un fatto. Ciò che succede la mattina dopo è un'altra tappa. In "dove" scrivi il posto: mai più di due tappe di fila nello stesso.
  - COME SI COMPIE. In "si_compie": «lotta: Nome» se la tappa è uno scontro con qualcuno, «arrivo: Luogo» se è raggiungere un posto; altrimenti vuoto. Il server la segna da solo quando succede.
  - "prova": quando lo scenario prevede un tiro, o quando il momento merita i dadi. "con" è la prova, "per" che cosa si tenta, e i tre esiti come li dà lo scenario («1 successo… 3 successi…» diventa "riesce" e "benissimo"). Il server non fa succedere la tappa senza il tiro. Almeno due tappe del principale ne hanno una, mai la conseguenza.
  - "guadagno": ciò che lo scenario dà solo a una condizione (un oggetto, un alleato, un vantaggio, una verità). "condizione" è che cosa devono fare per averlo. Non scriverlo mai in "cosa": se non se lo guadagnano, non arriva.`;
