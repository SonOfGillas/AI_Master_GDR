import { ANYBODY, mainName, wordsOf } from "./stakes";

// Who somebody is before the players know their name, in both games. In the trials the plan called people by their true
// name from the first time (it reads the scenario), and the telling with it: the man with the basket was «Neri» before anybody
// said so. The preparation writes what the players call them; the server lets the name out only when somebody says it.

export interface Veiled { name: string; as: string }
const plain = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const own = (n: string) => wordsOf(mainName(n)).filter((w) => !ANYBODY.has(w) && w.length > 2);
const LINK = /^(?:d[aei]|d['’]|de[il]|dell[aoe]|dell['’]|degli|da[il]|dall[aoe]|al|all[aoe]|con|col|in|ne[il]|nell[aoe]|su|sul|sull[aoe]|per|senza)$/u;
/**
 * The words that are a name by themselves: "Bruno Neri" is called Neri, "Il custode del faro" is never called "del" nor
 * "faro" (trial of 1/1/2027: every "del" of the telling had become a man). Before the first "del", with a capital letter.
 */
function names(name: string): string[] {
  const words = mainName(name).split(/\s+/), end = words.findIndex((w) => LINK.test(w));
  const mine = end < 0 ? words : words.slice(0, end);
  const called = /^(?:il|lo|la|i|gli|le|un|uno|una)$/iu.test(words[0] ?? "") ? mine.slice(1) : mine;
  return called.filter((w) => /^\p{Lu}\p{L}{2,}/u.test(w) && !ANYBODY.has(plain(w)));
}
const has = (text: string, word: string) => new RegExp(`(?<!\\p{L})${word}(?!\\p{L})`, "u").test(text);

/** Of those who have another name until they are known, the ones nobody has named yet. `read`: what the players have read with a word in it. */
export function veiled(people: { nome: string; noto_come?: string }[], read: (word: string) => string[]): Veiled[] {
  const out: Veiled[] = [];
  for (const p of people) {
    // "Il custode del faro" tells what he does, not who he is: there is nothing to hide.
    const called = names(p.nome), words = called.map(plain);
    if (!p.noto_come || !words.length || out.some((x) => x.name === p.nome) || words.some((w) => own(p.noto_come!).includes(w)) || called.some((w) => read(w.replace(/[^\x00-\x7F]/g, "_")).some((t) => has(plain(t), plain(w))))) continue;
    out.push({ name: p.nome, as: p.noto_come.replace(/[.\s]+$/, "") });
  }
  return out;
}
/** For who prepares the scenes. `who`: how the players' characters are called. */
export const VEIL_JSON = `"noto_come":"solo se il nome non lo conoscono ancora: come lo chiamano, «l'uomo col cesto»"`;
export const veilRule = (who: string) => `- "noto_come": compilalo per chi ${who} non hanno ancora conosciuto di nome, e per chi si presenta sotto un altro nome: è come si vede da fuori, con l'articolo e senza svelare niente. Il server usa quello finché il nome vero non viene detto o letto in scena. Vuoto per chi è già noto, o famoso per tutti.`;
/** For who plans, and for who tells. */
export const veilText = (list: Veiled[]): string[] => (list.length ? [`NOMI CHE I GIOCATORI NON CONOSCONO ANCORA: ${list.map((x) => `${x.name} per loro è «${x.as}»`).join("; ")}. Nei fatti, nelle battute e nell'invito chiamalo così, finché qualcuno in scena non dice il nome a voce o non lo leggono.`] : []);

const JOIN: Record<string, Record<string, string>> = {
  di: { il: "del", lo: "dello", la: "della", "l'": "dell'", i: "dei", gli: "degli", le: "delle" },
  a: { il: "al", lo: "allo", la: "alla", "l'": "all'", i: "ai", gli: "agli", le: "alle" },
  da: { il: "dal", lo: "dallo", la: "dalla", "l'": "dall'", i: "dai", gli: "dagli", le: "dalle" },
  in: { il: "nel", lo: "nello", la: "nella", "l'": "nell'", i: "nei", gli: "negli", le: "nelle" },
  su: { il: "sul", lo: "sullo", la: "sulla", "l'": "sull'", i: "sui", gli: "sugli", le: "sulle" },
};
const ART = /^(il|lo|la|i|gli|le)\s+|^(l)['’]\s*/i;
/** The name gives way to what they call them, with its article where Italian wants it. */
function instead(text: string, name: string, as: string): string {
  const words = name.split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const art = ART.exec(as), article = art ? (art[2] ? "l'" : art[1]!.toLowerCase()) : "", rest = art ? as.slice(art[0].length) : as;
  // The whole name, or the part of it somebody is called by.
  const called = names(name), any = [words.join("\\s+"), ...called.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))].join("|");
  return text.replace(new RegExp(`(?<![\\p{L}])(?:(di|a|ad|da|in|su|d['’])\\s*)?(${any})(?![\\p{L}])`, "giu"), (all, pre: string | undefined, who: string, at: number) => {
    // "rosso" is a colour, Rosso is somebody.
    if (!/^\p{Lu}/u.test(who)) return all;
    const key = pre?.toLowerCase().replace("ad", "a").replace(/^d['’]$/, "di");
    const said = !key ? as : article ? `${JOIN[key]![article]}${article === "l'" ? "" : " "}${rest}` : `${key} ${as}`;
    const begins = at === 0 || /[.!?…»"\n]\s*$/.test(text.slice(0, at)) || (pre ? /^\p{Lu}/u.test(pre) : false);
    return begins ? said[0]!.toUpperCase() + said.slice(1) : said[0]!.toLowerCase() + said.slice(1);
  });
}
/** Where a sentence gives a name: said aloud, or written where they can read it. */
const GIVES = /\b(si presenta|si chiama|mi chiamo|il (?:suo )?nome|di nome|cognome|targhett\p{L}*|tesserin\p{L}*|cartellin\p{L}*|firm\p{L}*|scritto|legge|leggete|leggi|intestat\p{L}*|biglietto da visita|documento)\b/iu;
/** A telling as the players may read it: a name that somebody says aloud in it, or that they read, is known from there on. */
export function unveil(text: string, list: Veiled[]): string {
  return list.reduce((t, x) => {
    const words = names(x.name).map(plain);
    const tells = (m: string) => words.some((w) => has(plain(m), w));
    const said = [...t.matchAll(/«[^»]*»|"[^"]*"|“[^”]*”/g)].find((m) => tells(m[0]))?.index ?? t.length;
    const given = [...t.matchAll(/[^.!?\n]+/g)].find((m) => tells(m[0]) && GIVES.test(m[0]))?.index ?? t.length;
    const upto = Math.min(said, given);
    return instead(t.slice(0, upto), x.name, x.as) + t.slice(upto);
  }, text);
}
