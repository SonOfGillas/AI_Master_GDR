import { z } from "zod";

import { coverage, told as sentences } from "./repeats";
import { sameOne, wordsOf } from "./stakes";

// How each person stands at this moment of the story, and what they have said and shown of themselves. In both games
// (Riccardo, 2/1/2027: "non è solo una questione dei consigli dati il problema di coerenza ... è importante che sia chiara
// l'attitudine di un personaggio in quel momento della storia"). The other memories keep what happened (facts), who
// somebody is (sheets), what they are after (agendas, purposes) and how they see another (relations): nothing said how
// they are taking it now, so at every turn the Master chose again, and what they had said lived only in the last
// messages. Here it is kept by the server, and changes only with a cause the players have seen.

/** People kept, things said by each, and how much of it a turn reads. */
const MOST = 30, SAID = 5, SHOWN = 6;
const EMPTY = /^(?:(?:no|vuoto|come prima|uguale|va d['’]accordo|-+|\.+)[.\s]*$|(?:nulla|niente|nessun[oa]?|non cambia)(?!\p{L}))/iu;

const text = (n: number) => z.string().trim().transform((x) => (x.length > n ? `${x.slice(0, n - 1).trimEnd()}…` : x)).catch("").default("");
const Item = z.object({ chi: z.string().trim().min(1).max(80), si_pone: text(240), cambia: text(200).transform((x) => (EMPTY.test(x) ? "" : x)), prima: text(240), se_diverso: text(240).transform((x) => (EMPTY.test(x) ? "" : x)), quindi: text(200) });
export type Attitude = z.infer<typeof Item>;
/** A wrong item disappears without spoiling the plan. */
export const AttitudesSchema = z.preprocess((v) => (Array.isArray(v) ? v : []), z.array(z.unknown())).transform((xs) => {
  const out: Attitude[] = [];
  for (const x of xs) {
    const r = Item.safeParse(x);
    if (r.success && !out.some((o) => sameOne(o.chi, r.data.chi))) out.push(r.data);
  }
  return out.slice(0, 5);
});

export interface Stance {
  name: string;
  /** What they feel, what they want of the players, how far they trust them; "" = to be written again. */
  how: string; since: number;
  /** How they were before, and what changed them. */
  was?: string; why?: string;
  /** What they have said of what they know, want, promise, advise or are, the latest last. `at`: the hour of the story. */
  said: { what: string; turn: number; at: string }[];
  /** The last turn they were in. */
  turn: number;
}

/** Nobody changes by themselves: without a cause, how they stood is how they stand, whatever the plan says. */
export function holdStances(list: Attitude[], known: Stance[]): Attitude[] {
  return list.map((x) => {
    const was = known.find((s) => sameOne(s.name, x.chi));
    if (!was?.how) return { ...x, cambia: "" };
    return x.cambia && x.si_pone ? x : { ...x, si_pone: was.how, cambia: "" };
  });
}

/** While a roll is awaited, what they will say hangs on it: neither told nor kept yet. */
export const beforeDice = (list: Attitude[]): Attitude[] => list.map((x) => ({ ...x, se_diverso: "", quindi: "" }));

/** After a turn. `skip`: the players' characters, who are not the Master's. */
export function withStances(known: Stance[], list: Attitude[], turn: number, at: string, skip: (name: string) => boolean): Stance[] {
  const out = known.map((s) => ({ ...s }));
  for (const x of holdStances(list, known)) {
    if (skip(x.chi) || (!x.si_pone && !x.quindi)) continue;
    let s = out.find((o) => sameOne(o.name, x.chi));
    if (!s) out.push((s = { name: x.chi, how: x.si_pone, since: turn, said: [], turn }));
    else if (x.cambia) Object.assign(s, { was: s.how, why: x.cambia, how: x.si_pone, since: turn });
    else if (!s.how && x.si_pone) Object.assign(s, { how: x.si_pone, since: turn });
    s.turn = turn;
    // Said already, the first time stands: what comes after is in agreement with it, unless they have owned up to something else.
    if (x.quindi.split(/\s+/).length >= 3 && (x.se_diverso || coverage(x.quindi, sentences(s.said.map((y) => y.what))) < 0.7)) s.said = [...s.said, { what: x.quindi, turn, at }].slice(-SAID);
  }
  return out.sort((a, b) => b.turn - a.turn).slice(0, MOST);
}

/** The admin has written again who they are, or how they see somebody: how they stand is to be thought again. */
export const reopened = (known: Stance[], is: (name: string) => boolean): Stance[] => known.map((s) => (is(s.name) ? { name: s.name, how: "", since: s.since, said: s.said, turn: s.turn } : s));

const end = (t: string) => t.replace(/[.\s]+$/, "");
const day = (at: string) => at.slice(0, 10);
/** `now`: the hour of the story; `say`: how it is told. What was said on another day says when: «domani» is not tomorrow any more. */
function line(s: Stance, now: string, say: (at: string) => string): string {
  const said = s.said.map((x) => `${end(x.what)}${x.at && day(x.at) !== day(now) ? ` (${say(x.at)})` : ""}`);
  return `- ${s.name}: ${s.how ? end(s.how) : "come si pone è da riscrivere"}.${s.why ? ` Prima: ${end(s.was ?? "")}; poi ${end(s.why)}.` : ""}${said.length ? ` Ha già detto o mostrato: ${said.join("; ")}.` : ""}`;
}
const HEAD = "Resta vero finché non succede, davanti a loro, qualcosa che lo cambia.";
/** Remembering was not enough: with what they had said written in its own plan, the Master let the beat win six times out of six (trial of 2/1/2027). */
const OVER_BEAT = "VALE PIÙ DELLA TAPPA di <copione>: se la tappa vorrebbe da una di queste persone il contrario di ciò che ha detto, o lo ammette («ieri ti ho mentito, perché…»), o la tappa arriva da un'altra parte.";
/** For a turn: who is here or spoken of. */
export function stancesText(known: Stance[], near: string[], spoken: string, now: string, say: (at: string) => string): string[] {
  const low = spoken.toLowerCase();
  const called = (n: string) => n.split(/\s+/).some((w) => w.length > 3 && /^\p{Lu}/u.test(w) && new RegExp(`(?<!\\p{L})${w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ".")}(?!\\p{L})`, "u").test(low));
  const here = known.filter((s) => near.some((n) => sameOne(n, s.name)));
  const list = [...here, ...known.filter((s) => !here.includes(s) && called(s.name))].slice(0, SHOWN);
  return list.length ? [`${HEAD} ${OVER_BEAT}`, ...list.map((s) => line(s, now, say))] : [];
}
/** For who prepares scenes and agendas: whoever was met last. */
export const stancesForPrep = (known: Stance[], now: string, say: (at: string) => string, most = 12): string[] =>
  (known.length ? [`${HEAD} Chi qui sotto deve comportarsi in un altro modo ha bisogno di un fatto che lo spieghi, e che i giocatori vedono.`, ...known.slice(0, most).map((s) => line(s, now, say))] : []);
/** As the teller reads it. A plan kept from before this has none. */
export const stanceLines = (list: Attitude[] = []): string[] => list.flatMap((x) => [
  ...(x.si_pone ? [`COME SI PONE ${x.chi}: ${end(x.si_pone)}${x.cambia ? `. È appena cambiato, e si vede perché: ${end(x.cambia)}` : ""}. Si capisce dalle parole, dal tono e dai gesti: non spiegarlo.`] : []),
  // Decided in the plan, and nearly always left out of its facts: told here, or they seem to have forgotten what they said.
  ...(x.se_diverso ? [`${x.chi} PRIMA AVEVA DETTO ALTRO, e chi legge deve accorgersi che lo sa. In una sua battuta, breve: ${end(x.se_diverso)}.`] : []),
]);

// ======================= the words =======================

/** A table rule, for who plans and who tells. */
export const steadyRule = (who: string) => `OGNUNO RESTA SE STESSO. In ogni momento ${who} ha un atteggiamento: che cosa prova, che cosa vuole dai giocatori, quanto si fida. Parole, tono e gesti vengono tutti da lì, e chi legge lo capisce. Ciò che ha detto di sapere, di volere o di sé, ciò che ha consigliato o promesso, resta vero anche dopo: chi ha detto che quel ponte non regge, a chi chiede «passo di lì?» non risponde «passa pure»: se proprio devono, dice a che patto. Chi non sapeva niente non sa tutto un momento dopo; chi era freddo non diventa caloroso da solo. Può spingere, insistere, rifiutare: sempre dalla stessa parte, perché «nuovo» non vuol dire «opposto». Cambia solo se davanti a tutti è successo qualcosa che lo spiega, e si vede. Chi mente tiene la sua versione finché non lo scoprono.`;
/** For the planner only. */
export const stanceRule = `- "atteggiamenti" si scrive prima di tutto il resto, una voce per ogni persona che parla o agisce in questo turno. "si_pone": quello di <atteggiamenti>, uguale; chi lì non c'è ancora lo prende da chi è, dalle relazioni, dal suo piano e da ciò che è già successo. "cambia": solo se l'ha cambiato qualcosa di appena successo davanti a lui: che cosa, di preciso. Una domanda, un saluto o una visita non bastano, e nemmeno che serva alla storia. "prima": che cosa ha già detto o mostrato su ciò di cui si parla adesso, cercando in <atteggiamenti>, <recenti> e nei fatti. "se_diverso": la trama non vale più delle persone. Se per la tappa dovrebbe sapere, volere o fare il contrario di "prima", scegli: o lo ammette davanti a loro, dice che prima ha mentito o taciuto e perché; o non lo dice, e la cosa arriva da un oggetto, da un segno o da qualcun altro. Mai come se prima non avesse detto niente, nemmeno quando qualcosa l'ha appena cambiata: chi si apre ammette anche ciò che aveva negato. "quindi": la sostanza di ciò che dice adesso, d'accordo con tutto il resto. Le sue battute, i suoi gesti e l'invito vengono da qui.`;
export const stanceJson = (pc: string) => `"atteggiamenti":[{"chi":"una persona che parla o agisce adesso, mai ${pc}","si_pone":"che cosa prova, che cosa vuole da loro, quanto si fida: ciò che si può capire guardandola, non i suoi segreti","cambia":"che cosa è appena successo che l'ha cambiata; vuoto quasi sempre","prima":"che cosa ha già detto, promesso o mostrato di sapere su questo","se_diverso":"solo se adesso servirebbe il contrario di prima: come lo ammette, o per quale altra via arriva; vuoto se va d'accordo","quindi":"la sostanza di ciò che dice adesso"}]`;

// ======================= the contradictions that words alone can show =======================

/** «Non ha mai visto quel segno», «non sa chi sia», «non ha sentito niente». */
const UNKNOWN = /(?<!\p{L})non (?:ne |lo |la |li |le |ci )?(?:(?:ha|ho) (?:mai )?(?:visto|sentito|saputo|conosciuto|incontrato|notato)|sa|so|sapeva|sapevo|conosce|conosco|ricorda|ricordo)(?!\p{L})/iu;
/** They know that they had said something else. */
const OWNS = /(?<!\p{L})(?:(?:ti|vi|le|gliel['’]|te l['’]|ve l['’])\s?(?:ho|avevo) (?:già )?(?:detto|mentito|raccontato)|non (?:(?:te |ve |glie)?l['’]ho|ho) (?:mai )?detto|ho mentito|non (?:era|è) vero|ho taciuto|(?:te|ve|glie)lo dovevo dire)/iu;
/** Says how a thing is: «era dei vecchi padroni», «l'ho visto», «lo facevano sui muri». */
const TELLS = /(?<!\p{L})(?:era|erano|è|sono|l['’]h(?:o|a|anno)|(?:lo|la|li|le) (?:so|conosco|\p{L}+(?:va|vano))|so (?:chi|che|dove|perché))(?!\p{L})/iu;
const keys = (t: string) => new Set(wordsOf(t).filter((w) => w.length >= 5 && w !== "niente").map((w) => w.slice(0, 5)));
/** What they said they knew nothing of: the words right after. */
const object = (t: string) => { const m = UNKNOWN.exec(t); return keys(m ? t.slice(m.index + m[0].length).split(/[,;:.]| e non /)[0]!.split(/\s+/).slice(0, 9).join(" ") : ""); };
/**
 * Somebody who had said they knew nothing of a thing and now speaks of it, as if they had never said so. Asked to write
 * how they own up to it, the model did when questioned and never when it was them to speak of it, touched by what the
 * players had done (trial of 2/1/2027). `now`: the facts of the plan. null = nothing.
 */
export function forgotten(list: Attitude[], known: Stance[], now: string[]): string | null {
  const f = slip(list, known, now);
  return f && `${f.who.chi} aveva detto che ${f.before}, e adesso dice «${f.said.slice(0, 140)}» come se niente fosse: in "se_diverso" scrivi come lo ammette davanti a loro, e mettilo in una sua battuta; oppure non lo dice, e la cosa arriva da un'altra parte`;
}
/** Asked again and still there, three times out of ten: then the teller is told to have them own up to it. */
export function owning(list: Attitude[], known: Stance[], now: string[]): Attitude[] {
  const f = slip(list, known, now);
  return f ? list.map((x) => (x === f.who ? { ...x, se_diverso: `ammette che prima aveva detto che ${f.before}, e dice perché, con un motivo suo` } : x)) : list;
}
function slip(list: Attitude[], known: Stance[], now: string[]): { who: Attitude; before: string; said: string } | null {
  const spoken = quotes(now).join(" ");
  if (OWNS.test(spoken)) return null;
  for (const x of list.filter((y) => !y.se_diverso)) {
    const denied = (known.find((s) => sameOne(s.name, x.chi))?.said ?? []).filter((y) => UNKNOWN.test(y.what));
    for (const fact of now) {
      // Somebody else may say it: that is one of the ways out.
      if (list.some((o) => o !== x && fact.includes(o.chi.split(/\s+/)[0]!)) && !fact.includes(x.chi.split(/\s+/)[0]!)) continue;
      for (const quote of quotes([fact])) {
        const said = (quote.match(/[^.!?…]+(?:[.!?…]+|$)/g) ?? []).filter((q) => !q.includes("?")).join("").trim();
        if (!said || UNKNOWN.test(said)) continue;
        const has = keys(said), shared = (k: Set<string>) => [...k].filter((w) => has.has(w)).length;
        const d = denied.find((y) => shared(keys(y.what)) >= 2 || (TELLS.test(said) && shared(object(y.what)) > 0));
        if (d) return { who: x, before: end(d.what), said };
      }
    }
  }
  return null;
}

const WHEN = /(?<!\p{L})(?:all['’]alba|alba|domattina|domani|di giorno|di mattina|al mattino|al tramonto|di sera|stasera|di notte|stanotte)(?!\p{L})/giu;
const quotes = (texts: string[]) => texts.flatMap((t) => [...t.matchAll(/«([^»]*)»/g)].map((m) => m[1]!.trim()));
const GO = "(?:va[ i]|vada|andate|sal[ie]|salga|salite|part[ie]|parta|partite|muoviti|muovetevi|si muova|esci|uscite)";
/** Says that the hour is now: «adesso o mai più», «è il momento giusto». */
const HOUR = `(?:adesso|ora|subito) o mai(?: più)?(?!\\p{L})|(?:adesso|ora) (?:è|va) (?:proprio )?(?:il momento|l['’]ora|ben(?:e|issimo)|perfett)|(?:adesso|ora),? (?:sì(?!\\p{L})|non (?:all['’]|domani|di |stasera|stanotte|al ))|se aspett[ia]\\p{L}* (?:l['’]alba|domani|domattina|stasera|il tramonto),? (?:la|lo|li|le) perd\\p{L}+|è (?:il momento giusto|il momento buono|la (?:tua|sua|vostra) ora|l['’]ora (?:giusta|buona)|ora di (?:muover|partire|andare|salire))`;
/** Sends them off at once: «vai adesso». Not «se sali adesso…», which leaves it to them. */
const SENT = `(?<!(?:se|se ci|se lei|se ci tiene,?) )${GO},? (?:adesso|subito|ora)(?!\\p{L})`;
const LOSES = /se aspett[ia]\p{L}* (?:l['’]alba|domani|domattina|stasera|il tramonto),? (?:la|lo|li|le) perd/iu;
const RIGHT = new RegExp(`(?<!\\p{L})(?:${HOUR})`, "iu"), NOW = new RegExp(`(?<!\\p{L})(?:${HOUR}|${SENT})`, "iu");
/**
 * Somebody gave an hour for a thing («all'alba», «di giorno») and now sends them there at once: the one way of contradicting
 * oneself that words alone can show, and the one that happens, since the story is always in a hurry. `told`: what the
 * players have read lately. null = nothing.
 */
export function turnedRound(now: string[], told: string[]): string | null {
  const advice = quotes(told).flatMap((q) => { const w = q.match(WHEN); return w ? [{ q, when: w.map((x) => x.toLowerCase().replace(/^all['’]/, "")) }] : []; });
  if (!advice.length) return null;
  for (const q of quotes(now)) {
    if (!NOW.test(q)) continue;
    // The hour is still there, and not to be denied: «per la foto no, quella è all'alba; per vedere il posto, adesso va bene».
    const kept = !LOSES.test(q) && advice.some((a) => a.q === q || a.when.some((w) => q.toLowerCase().includes(w) && !new RegExp(`non (?:all['’]|di |al )?${w}`, "i").test(q)));
    if (!kept) return `qualcuno ha già detto «${advice.at(-1)!.q.slice(0, 140)}» e adesso si dice «${q.slice(0, 140)}»: se è la stessa persona si contraddice. Il consiglio di prima resta vero, a meno che quell'ora sia arrivata. Può mandarli adesso solo per un'altra ragione, e allora la dice nella stessa battuta, insieme a ciò che resta vero; oppure a muoverli è un elemento della scena, o "sentire"`;
  }
  return null;
}

/** Asked again and still there: only the sentence that says the hour is now goes, if something is left. «Vada adesso» stays: there may be another reason. */
export const steadied = (said: string, told: string[]): string => said.replace(/«([^»]*)»/g, (whole, q: string) => {
  if (!turnedRound([whole], told)) return whole;
  const left = (q.match(/[^.!?…]+(?:[.!?…]+|$)\s*/g) ?? []).filter((x) => !RIGHT.test(x)).join("").trim();
  return left ? `«${left}»` : whole;
});

/** What these people said today, as the check reads it: also what is no longer among the last messages. */
export const toldBy = (known: Stance[], who: string[], now: string): string[] =>
  (now ? known.filter((s) => who.some((n) => sameOne(n, s.name))).flatMap((s) => s.said.filter((x) => x.at && day(x.at) === day(now)).map((x) => `«${x.what}»`)) : []);
