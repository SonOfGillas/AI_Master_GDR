import { z } from "zod";

import { remember } from "./past";
import { isRepeat, type Told } from "./repeats";

// What goes on inside the players' characters; for everybody else see stance.ts. In both games (Riccardo,
// 2/1/2027: "la locandiera prova a spronarmi ad andare a fare foto per poi dirmi che non ci devo andare ... piuttosto
// inserisci ricordi o impulsi inventati dal master, o altri elementi di scena ... in generale come master puoi
// descrivere sensazioni o cose provate dai personaggi"). The innkeeper had said the good light was at dawn; the story
// wanted the player up there at once, nothing may be said twice, and what a character feels could not be written: so she
// said the opposite. Now the Master has another voice to draw the players on, and advice once given stands.
// People may push too (the same day: "possono essere anche i personaggi a spingerti a fare cose l'importante è che sia
// coerente"): always the same way, or for another reason that leaves the first one true.

export const INNER = ["ricordo", "impulso", "sensazione"] as const;
/** One thing per character and two per turn at most: a touch, not a diary. */
const MOST = 2;
/** Turns without, before another comes: the model wrote one at every turn, whatever it was told (trial of 2/1/2027). */
const REST = 2;

const text = (n: number) => z.string().trim().transform((x) => (x.length > n ? `${x.slice(0, n - 1).trimEnd()}…` : x));
const Item = z.object({
  chi: text(60).pipe(z.string().min(1)),
  tipo: z.preprocess((v) => INNER.find((k) => String(v ?? "").trim().toLowerCase().startsWith(k.slice(0, 5))) ?? "sensazione", z.enum(INNER)),
  cosa: text(260).pipe(z.string().min(1)),
});
export type Inner = z.infer<typeof Item>;
/** A wrong item disappears without spoiling the plan. */
export const InnerSchema = z.preprocess((v) => (Array.isArray(v) ? v : []), z.array(z.unknown())).transform((xs) => {
  const seen = new Set<string>();
  return xs.flatMap((x) => {
    const r = Item.safeParse(x);
    if (!r.success || seen.has(r.data.chi.toLowerCase())) return [];
    seen.add(r.data.chi.toLowerCase());
    return [r.data];
  }).slice(0, MOST);
});

interface Holder { sentire: Inner[]; tappa: { stimolo: string } }
/** «ricordo», «un impulso di Ada»: what draws the players on is inside one of them, not on the stage. */
export const fromInside = (stimulus: string) => /^(?:(?:un|uno|una|il|lo|la)\s+|l['’])?(?:ricordo|impulso|sensazione)(?!\p{L})/iu.test(stimulus.trim());
/** A draw said to come from inside and written nowhere draws nobody: the server asks for it again (threads.ts). */
export function settleInner<T extends Holder>(plan: T): T {
  if (fromInside(plan.tappa.stimolo) && !plan.sentire.length) plan.tappa.stimolo = "";
  return plan;
}
/** Is it time for one? `since`: turns since the last; not there = there has never been any. */
export const innerTime = (since?: number) => (since ?? REST) >= REST;
/** What the script says of it: the model left to itself wrote only longings (the same trial), so a memory comes every other time. */
export const innerText = (since?: number, last?: string, known: string[] = []): string => (!innerTime(since)
  ? 'DENTRO I PERSONAGGI si è già guardato da poco: in questo turno "sentire" resta vuoto.'
  : `DENTRO I PERSONAGGI: se in questo turno c'è qualcosa in "sentire", è ${last === "ricordo" ? "una sensazione, o un impulso verso una cosa precisa che ha davanti" : "un ricordo: una scena di una riga del suo passato, non una voglia"}.${known.length ? ` RICORDI GIÀ RACCONTATI, che restano veri e non si ripetono: ${known.join("; ")}.` : ""}`);
/** Not at every turn, unless it is what draws the players on. */
export const timelyInner = (plan: Holder, since?: number): Inner[] => (innerTime(since) || fromInside(plan.tappa.stimolo) ? plan.sentire ?? [] : []);
/** What has been told already is not felt again. */
export const freshInner = (list: Inner[], past: Told) => list.filter((x) => !isRepeat(x.cosa, past));
/** As the teller reads it. A plan kept from before this has none. */
export const innerLines = (list: Inner[] = []) => list.map((x) => `DENTRO ${x.chi}, ${x.tipo} (raccontalo in una o due frasi, dove viene naturale; che cosa farne lo decide il giocatore): ${x.cosa}`);

const MIND = (who: string) => `Ricordo di ${who}: `;
/** A memory the Master has given a character stays theirs: with the facts, and undone with its turn. Returns how many. */
export function rememberInner(sql: SqlStorage, list: Inner[] = [], turnId: number): number {
  const own = list.filter((x) => x.tipo === "ricordo");
  for (const x of own) remember(sql, { text: `${MIND(x.chi)}${x.cosa}`, about: [x.chi], weight: 2 }, turnId);
  return own.length;
}
/** Those already told of these characters, the latest few: a new one must not say the contrary. */
export const mindsOf = (sql: SqlStorage, names: string[], most = 3): string[] => names.flatMap((n) => sql
  .exec<{ text: string }>("SELECT text FROM facts WHERE retracted = 0 AND substr(text, 1, ?) = ? ORDER BY id DESC LIMIT ?", MIND(n).length, MIND(n), most).toArray()
  .reverse().map((f) => f.text.slice("Ricordo di ".length).replace(/[.\s]+$/, "")));

/** A table rule, for who plans and who tells. `pcs`: how the players' characters are called. */
export const feelRule = (pcs: string) => `I PERSONAGGI DEI GIOCATORI SENTONO, e tu puoi raccontarlo: il freddo, il fiato corto, un nodo allo stomaco, la voglia di toccare una cosa, un ricordo che torna. Del giocatore restano le parole, i gesti e le decisioni: un impulso tira, ma non muove ${pcs}. Mai contro ciò che il giocatore ha scritto o scelto.`;
/** For the planner only: how to draw them on. */
export const innerRule = (who: "i giocatori" | "i PG", more = "") => `- SPINGERLI SI PUÒ, SENZA SMENTIRE NESSUNO. Lo fa una persona, che incoraggia, chiede, sfida o insiste per un motivo suo; un elemento della scena (una luce lassù, un verso, qualcuno che parte); oppure "sentire", ciò che passa dentro uno di loro. Cambia modo da una volta all'altra. Prima di far dare un consiglio chiediti dove porta: se la storia vuole che vadano adesso, nessuno dice che è meglio domani. Se l'ha già detto, resta vero: può mandarli adesso solo per un'altra ragione, e la dice (qualcuno da cercare, una cosa da portare, un favore).
  - "sentire": di norma "ricordo", una scena di una riga del suo passato che la cosa che ha davanti risveglia: chi c'era, che cosa si vedeva, che cosa gli è rimasto. "impulso" solo se davanti ha una cosa precisa da prendere, toccare o seguire. "sensazione", del corpo o dell'animo, quando il posto o il momento la danno. Nasce da ciò che succede adesso e da ciò che ${who} hanno scritto del personaggio: scheda, traguardo, legami, giocate. I ricordi li inventi tu, ma restano piccoli: mai parenti, lutti, colpe o segreti nuovi, mai un fatto che cambia chi è, mai un indizio che non ha trovato. Mai che cosa decide o fa, e mai il contrario di ciò che è già stato detto (l'ora buona, la strada cattiva, di chi fidarsi).
  - Uno per personaggio, al massimo due per turno, e di solito nessuno: quando la scena lo tocca davvero, o quando serve uno stimolo. Allora in "stimolo" scrivi «ricordo» o «impulso», senza voce in "scopi".${more}`;
export const innerJson = (pc: string) => `"sentire":[{"chi":"${pc}","tipo":"ricordo|impulso|sensazione","cosa":"che cosa sente, ricorda o ha voglia di fare; vuoto quasi sempre"}]`;
