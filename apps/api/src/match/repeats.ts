/**
 * What was said is not said again (Riccardo, 23/12/2026: "se una cosa è già stata detta NON DEVI RIPETERLA").
 * In "Genius Loci" the same clock, stamp and refusal came back turn after turn, and the answer to a roll copied the
 * message before it. The prompts forbid it; here the server compares what the model wrote with what the players
 * have already read, before the narrator (the plan) and after (the text).
 */
import { ownerOf } from "./ladder";
import type { TurnPlan } from "./planner";

const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const STOP = new Set(
  "della dello delle degli dalla dallo dalle dagli nella nello nelle negli sulla sullo sulle sugli alla allo alle agli questo questa questi queste quello quella quelli quelle cosa come dove quando perche senza prima dopo sono essere stato stata stati anche ancora solo sempre ogni tutto tutti tutta tutte altro altra altri altre poi pure loro suoi sua suo suoi mentre verso sotto sopra dentro fuori appena quasi piu meno molto poco"
    .split(" ").map((w) => w.slice(0, 5)),
);
/** Rough stems: the first 5 letters of the words of 4 or more ("lancetta" and "lancette" match). */
const words = (s: string) => (plain(s).match(/[a-z]{4,}/g) ?? []).map((w) => [w.slice(0, 5), w] as const).filter(([k]) => !STOP.has(k));
const stems = (s: string) => new Set(words(s).map(([k]) => k));

/** Sentences, with the closing quote kept on its sentence. */
const pieces = (text: string) => text.match(/[^.!?…\n]+(?:[.!?…]+[»"”]?|(?=\n)|$)\s*/g) ?? [];
/** "Mr. Verdi" is not the end of a sentence. */
const SHORT = /(?:^|[\s«"“(])(?:mr|mrs|ms|dr|dott|prof|sig|sigra|st|jr)\.\s*$/i;
const sentencesOf = (text: string) => pieces(text).reduce<string[]>((out, s) => {
  if (out.length && SHORT.test(out.at(-1)!)) out[out.length - 1] += s;
  else out.push(s);
  return out;
}, []);

/** What the players have already read, sentence by sentence. */
export type Told = Set<string>[];
export const told = (texts: string[]): Told => texts.flatMap((t) => sentencesOf(t)).map(stems).filter((s) => s.size >= 3);

/** How many of these words are in the one sentence already read that has the most of them; and which are left. */
function bestMatch(s: Set<string>, past: Told): { n: number; left: Set<string> } {
  let n = 0;
  let best: Set<string> | null = null;
  for (const p of past) {
    let k = 0;
    for (const w of s) if (p.has(w)) k++;
    if (k > n) [n, best] = [k, p];
  }
  return { n, left: new Set([...s].filter((w) => !best?.has(w))) };
}

/** How much of a sentence is in the two sentences already read that are closest to it: 0 to 1. */
export function coverage(sentence: string, past: Told): number {
  const s = stems(sentence);
  if (!s.size) return 0;
  const first = bestMatch(s, past);
  return (first.n + bestMatch(first.left, past).n) / s.size;
}

/**
 * A short sentence must be all in one already read, a longer one for the most part, or almost all in two (old
 * things joined with commas). Under three real words, never a repeat.
 */
export function isRepeat(sentence: string, past: Told): boolean {
  const s = stems(sentence);
  if (s.size < 3) return false;
  if (bestMatch(s, past).n / s.size >= (s.size < 5 ? 1 : 0.7)) return true;
  return s.size >= 7 && coverage(sentence, past) >= 0.8;
}

/** The part of a text, in words, already read by the players; and which sentences. */
export function repeatedIn(text: string, past: Told): { share: number; sentences: string[] } {
  let all = 0;
  let again = 0;
  const sentences: string[] = [];
  for (const s of sentencesOf(text)) {
    const n = s.trim().split(/\s+/).length;
    all += n;
    if (!isRepeat(s, past)) continue;
    again += n;
    sentences.push(s.trim());
  }
  return { share: all ? again / all : 0, sentences };
}

/**
 * Takes the repeated sentences out, leaving quotes balanced. Everything repeated: the text stays as it is. What the
 * rest needs to be understood stays too: the first sentence of a paragraph (it says who), and who is about to speak.
 * `scenery`: a first sentence that names nobody ("The sea beats on the rocks") may go as well.
 */
export function cutRepeats(text: string, past: Told, scenery = false): { text: string; cut: string[] } {
  const cut: string[] = [];
  const paragraphs = text.split(/\n+/).map((p) => {
    let out = "";
    let gone = false;
    const all = sentencesOf(p);
    const allOld = all.every((s) => isRepeat(s, past));
    for (const [i, s] of all.entries()) {
      // Who starts to speak, before a line that goes on in the next sentences: without it nobody would be speaking.
      const says = !allOld && /[^\s«»][^«»]*«[^»]*$/.test(s) && i < all.length - 1;
      const needed = says || !allOld && !s.includes("«") && !s.includes("»") && ((i === 0 && !(scenery && !/\s[A-ZÀ-Ú]/.test(s.trim()) && /^(il|lo|la|i|gli|le|l'|un|uno|una|da|dal|dalla|sul|sulla|nel|nella|fuori|intorno|sopra|sotto)\b/i.test(s.trim()))) || !!all[i + 1]?.trimStart().startsWith("«"));
      // "Altrimenti no." makes no sense without the sentence before it.
      if ((needed || !isRepeat(s, past)) && !(gone && /^\s*(altrimenti|se no|oppure|sennò)\b/i.test(s))) {
        out += s;
        gone = false;
        continue;
      }
      cut.push(s.trim());
      gone = true;
      // Half of a line of dialogue: the quote it opened or closed belongs to what stays.
      const open = (s.match(/«/g) ?? []).length - (s.match(/»/g) ?? []).length;
      if (open > 0) out += "«";
      else if (open < 0) out = `${out.trimEnd()}» `;
    }
    return out.replace(/«\s*»/g, "").replace(/([.!?…])»\s+«/g, "$1 ").replace(/«\s+/g, "«").replace(/\s+/g, " ").trim();
  }).filter((p) => /[a-zà-ù]{2}/i.test(p));
  const left = paragraphs.join("\n\n");
  return left ? { text: left, cut } : { text, cut: [] };
}

/**
 * Words the last messages keep coming back to (in three of the last five, at least): the clock, the stamp. Names
 * and what the players are talking about now are left out.
 */
export function wornWords(lastMessages: string[], allowed: string): string[] {
  const free = stems(allowed);
  // Capitals in the middle of a sentence: people, places, Pokémon. Kept from using them, a teller says "the bird" instead.
  for (const m of lastMessages.slice(-5)) for (const [n] of m.matchAll(/(?<=[\p{Ll},;]\s|['’])\p{Lu}[\p{L}]+/gu)) for (const k of stems(n)) free.add(k);
  const seen = new Map<string, { n: number; word: string }>();
  for (const m of lastMessages.slice(-5)) {
    for (const [k, w] of new Map(words(m))) {
      if (free.has(k)) continue;
      const old = seen.get(k);
      seen.set(k, { n: (old?.n ?? 0) + 1, word: old?.word ?? w });
    }
  }
  return [...seen.values()].filter((x) => x.n >= 3).sort((a, b) => b.n - a.n).slice(0, 30).map((x) => x.word);
}

const wordsAndStops = (m: string) => m.toLowerCase().match(/\p{L}[\p{L}'’]*|[^\p{L}\s]+/gu) ?? [];
/**
 * Whole phrases two of the last messages have in common ("si sente dove finisce e dove ricomincia", in four answers
 * running: 1/1/2027): a third time is too many. The longest of each, the latest first.
 */
export function wornPhrases(lastMessages: string[], allowed: string, most = 10): string[] {
  const free = stems(allowed), texts = lastMessages.filter((m) => !/^(Prima i dadi|Serv(e|ono) )/.test(m)).slice(-30).map(wordsAndStops);
  const found: { at: number; text: string }[] = [];
  // At least two words that say something and are nobody's name.
  const own = (run: string[]) => run.filter((x) => x.length > 3 && ![...stems(x)].some((k) => free.has(k))).length;
  const heads = texts.map((x) => {
    const starts = new Map<string, number[]>();
    x.forEach((_, i) => { const k = x.slice(i, i + 4).join(" "); starts.set(k, [...(starts.get(k) ?? []), i]); });
    return starts;
  });
  for (let b = texts.length - 1; b > 0; b--) for (let a = b - 1; a >= 0; a--) {
    const [x, y, starts] = [texts[a]!, texts[b]!, heads[a]!];
    for (let j = 0; j + 4 <= y.length; j++) {
      let long = 0;
      for (const i of starts.get(y.slice(j, j + 4).join(" ")) ?? []) {
        let n = 4;
        while (x[i + n] !== undefined && x[i + n] === y[j + n]) n++;
        long = Math.max(long, n);
      }
      if (!long) continue;
      // Within a sentence: what is across a full stop is chance.
      const run = y.slice(j, j + long), stop = run.findIndex((w) => !/\p{L}/u.test(w));
      const text = stop < 0 ? run : run.slice(0, stop);
      while (text.length && text.at(-1)!.length < 4) text.pop();
      if (text.length >= 4 && own(text) >= 2) found.push({ at: b, text: text.join(" ") });
      j += Math.max(0, (stop < 0 ? long : stop) - 1);
    }
  }
  const out: string[] = [];
  for (const f of found.sort((p, q) => q.at - p.at || q.text.length - p.text.length)) if (!out.some((o) => o.includes(f.text) || f.text.includes(o))) out.push(f.text);
  return [...stillness(lastMessages.slice(-30)), ...out].slice(0, most);
}
/** "Non si sposta", "non si muove", "non si volta": what nobody does, told as a gesture. A few times it has weight. */
function stillness(texts: string[]): string[] {
  const all = texts.flatMap((t) => [...t.matchAll(/(?<!\p{L})non si (?:spost|scost|muov|volt|gir|ferm|alz|avvicin)\p{L}*/giu)].map((m) => m[0].toLowerCase()));
  return all.length >= 4 ? [...new Set(all)].slice(0, 4) : [];
}

/** The invitation does not say again what has just been said above it ("Siediti, ti dico una cosa", twice in one answer). */
export function noEcho(text: string): string {
  const all = text.trimEnd().split(/\n{2,}/), last = all.pop();
  if (!all.length || !last) return text;
  const kept = cutRepeats(last, told(all)).text.trim();
  return kept && (!last.trim().endsWith("?") || kept.endsWith("?")) ? [...all, kept].join("\n\n") : text;
}

/** As the planner and the teller read them: the words, and the phrases between quotes. */
export const wornText = (words: string[], phrases: string[]) => [...words, ...phrases.map((p) => `«${p}»`)].join(", ");

/** Takes out of the plan what the players have already read. The beats never all go: see `nothingNew`. */
export function dropRepeats(plan: TurnPlan, past: Told, worn: string[]): string[] {
  const held: string[] = [];
  const tired = new Set(worn.map((w) => w.slice(0, 5)));
  const again = (text: string) => repeatedIn(text, past).share >= 0.6;
  plan.dettagli = plan.dettagli.filter((d) => {
    const s = [...stems(d)];
    if (!again(d) && s.filter((w) => tired.has(w)).length < Math.max(2, s.length * 0.4)) return true;
    held.push(`dettaglio: ${d}`);
    return false;
  });
  plan.sentire = plan.sentire.filter((x) => !again(x.cosa) || (held.push(`dentro: ${x.cosa}`), false));
  plan.rivela = plan.rivela.filter((r) => !again(r) || (held.push(`rivela: ${r}`), false));
  const fresh = plan.battute.filter((b) => !again(b.testo));
  if (fresh.length) {
    for (const b of plan.battute) if (!fresh.includes(b)) held.push(`battuta: ${b.testo}`);
    plan.battute = fresh;
  }
  // A piece of news told once is known: who brings it again as new does something else, or nothing.
  const told = plan.iniziative.filter((x) => !again(`${x.fa} ${x.cosa_cambia}`));
  if (told.length || plan.battute.length) {
    for (const x of plan.iniziative) if (!told.includes(x)) held.push(`iniziativa: ${x.chi}: ${x.fa}`);
    plan.iniziative = told;
  }
  plan.azioni_png_party = plan.azioni_png_party.filter((a) => !again(a.cosa_fa) || (held.push(`PNG del party: ${a.cosa_fa}`), false));
  return held;
}

/** A change that says nothing changes. */
const STILL = /\b(ripete|ribadisce|conferma (che|quanto)|come prima|nulla cambia|niente cambia|non cambia (nulla|niente)|non succede (nulla|niente)|resta (tutto )?(com'era|uguale|invariat\w*|ferm\w+)|nessun(a)? (cambiamento|risposta|reazione)|non aggiunge altro)/i;
const old = (text: string, past: Told) => !text || STILL.test(text) || coverage(text, past) >= 0.6;
/** "Ada" is "Ada Ferri": one word of the name in common. */
export const samePerson = (a: string, b: string) => {
  const parts = (s: string) => (plain(s).match(/[a-z]{3,}/g) ?? []) as string[];
  return parts(b).some((w) => parts(a).includes(w));
};

/**
 * Why the scene would be the same after this plan, or null. Above everything (Riccardo, 23/12/2026: "se un
 * giocatore fa una giocata la scena non rimanga invariata"): each of `players`, who did or said something in this
 * turn, changes something, unless a roll of theirs is still to come. `rolled`: this turn answers a roll.
 */
export function nothingNew(plan: TurnPlan, past: Told, rolled: boolean, players: string[]): string | null {
  if (plan.valutazione.esito === "rifiuta" || plan.cambio_scena.serve) return null;
  for (const p of players) {
    if (plan.richieste_tiro.some((r) => ownerOf(r.chi, players) === p || /^tutt/i.test(r.chi))) continue;
    const mine = plan.giocate.filter((x) => ownerOf(x.chi, players) === p);
    // Told after the roll it waits for, or impossible.
    if (mine.length && mine.every((g) => g.impossibile || g.aspetta)) continue;
    const g = mine.find((x) => !x.impossibile && !x.aspetta && !old(x.cosa_cambia, past)) ?? mine[0];
    if (!g) return `in "giocate" manca ${p}: scrivi che cosa cambia nella scena con la sua giocata, e raccontalo nelle battute`;
    if (old(g.cosa_cambia, past)) return `la giocata di ${p} lascia la scena com'era («${g.cosa_cambia}»): deve cambiare qualcosa, con un fatto nuovo che non è in <recenti>, raccontato nelle battute`;
  }
  if (rolled) {
    if (!plan.esiti_tiri.length) return "manca \"esiti_tiri\": per ogni tiro appena fatto scrivi cosa cambia adesso";
    const empty = plan.esiti_tiri.find((e) => old(e.cosa_cambia, past));
    if (empty) return `l'esito del tiro di ${empty.chi} («${empty.cosa_cambia}») i giocatori lo sanno già: il tiro deve cambiare qualcosa, con un fatto nuovo, una concessione o una conseguenza che non è in <recenti>`;
  }
  // Waiting for the dice nothing is told: the beats do not matter.
  if (!(plan.attendi_tiri && plan.richieste_tiro.length) && plan.battute.every((b) => repeatedIn(b.testo, past).share >= 0.6)) return "tutte le battute ripetono cose già dette in <recenti>: fai succedere qualcosa di nuovo";
  return null;
}

// ======================= a scene that does not move =======================

export interface PastTurn {
  /** The turn moved to another scene. */
  moved: boolean;
  /** How many things of its plan had already been said. */
  repeats: number;
  /** The Master asked whether to go on. */
  asked: boolean;
}

/** From the turns, newest first: how long the scene has lasted, and whether it is time to ask the players. */
export function sceneRhythm(turns: PastTurn[]): { turns: number; stuck: boolean; askedAgo: number | null } {
  const moved = turns.findIndex((t) => t.moved);
  const here = moved < 0 ? turns : turns.slice(0, moved);
  const asked = here.findIndex((t) => t.asked);
  const tired = here.length >= 5 && here.slice(0, 3).filter((t) => t.repeats >= 2).length >= 2;
  return { turns: here.length, stuck: (tired || here.length >= 10) && (asked < 0 || asked >= 5), askedAgo: asked < 0 ? null : asked + 1 };
}

export function renderRhythm(r: ReturnType<typeof sceneRhythm>): string {
  if (r.turns < 4) return "";
  return [
    `Questa scena dura da ${r.turns} turni.`,
    r.askedAgo === 1 ? "Nell'ultimo messaggio hai chiesto ai giocatori se restare o passare oltre: segui la loro risposta. Se vogliono andare, cambia scena adesso." : "",
    r.stuck
      ? "LA SCENA È IMPANTANATA. In questo turno falla sbloccare: chi blocca i PG cede, propone altro o se ne va, oppure succede un fatto nuovo. E l'invito è la tua proposta di andare avanti: \"guida\" \"cambio_scena\" o \"salto\"."
      : "Ogni turno deve spostarla in avanti di un passo.",
  ].filter(Boolean).join("\n");
}

export const DEFAULT_PROPOSAL = "Volete fare ancora qualcosa qui, o passiamo oltre?";
