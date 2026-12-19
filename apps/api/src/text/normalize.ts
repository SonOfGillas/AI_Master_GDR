import { stemmer as stemEn } from "@orama/stemmers/english";
import { stemmer as stemIt } from "@orama/stemmers/italian";

export type Lang = "it" | "en";
export const LANGS: readonly Lang[] = ["it", "en"];

// Small stopword lists: only very frequent function words, so rule terms are never dropped.
const STOP: Record<Lang, Set<string>> = {
  it: new Set(
    ("a ad al alla alle allo all ai agli anche c che chi ci con cosa così da dal dalla dalle dai degli dei del della delle " +
      "dello dell dall sull nell quell l di dove e ed è era essere fra gli ha hanno ho i il in io la le lei li lo loro lui ma mi mio ne nei nel nella " +
      "nelle non o per però più poi quale quando quella quelle quelli quello questa queste questi questo se si sia sono " +
      "su sua sue sui sul sulla suo suoi te ti tra tu tua tuo un una uno vi voi").split(" "),
  ),
  en: new Set(
    ("a about after all also an and any are as at be been before being but by can could did do does each for from had " +
      "has have he her his how i if in into is it its may more most must no not of on one or other our out she should " +
      "so some such than that the their them then there these they this those to under up was we were what when which " +
      "while who will with would you your").split(" "),
  ),
};

const STEM: Record<Lang, (w: string) => string> = { it: stemIt, en: stemEn };

/** Lowercase words, apostrophes split ("dell'arma" → "dell", "arma"), digits kept. */
export function words(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** Stemmed terms without stopwords, in order. Accents are kept for the stemmer; FTS5 strips them later. */
export function stems(text: string, lang: Lang): string[] {
  const stop = STOP[lang];
  const stem = STEM[lang];
  const out: string[] = [];
  for (const w of words(text)) {
    if (stop.has(w)) continue;
    out.push(/^\d+$/.test(w) ? w : stem(w));
  }
  return out;
}

/** Text stored in the FTS5 column: space-separated stems. */
export const indexText = (text: string, lang: Lang) => stems(text, lang).join(" ");

/** Safe FTS5 MATCH expression: OR of quoted unique stems (no user syntax reaches FTS5). */
export function ftsQuery(text: string, lang: Lang): string {
  const unique = [...new Set(stems(text, lang))].filter((s) => s.length > 1).slice(0, 32);
  return unique.map((s) => `"${s.replace(/"/g, "")}"`).join(" OR ");
}

/** Plan 8.5, per language (docs/ESEMPIO_COC.md): ~3.5 chars/token in Italian, ~4 in English. */
export function estimateTokens(text: string, lang: Lang = "it"): number {
  return Math.ceil(text.length / (lang === "en" ? 4 : 3.5));
}
