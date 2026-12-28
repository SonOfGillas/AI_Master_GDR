/**
 * Several players in one turn (Riccardo, 28/12/2026: "non c'è bisogno che tutte le giocate avvengano
 * contemporaneamente… puoi gestire con una piccola scaletta… è importante che non ti dimentichi di nessuna giocata").
 * The planner gives each play its place in time; the server checks that none is left out, neither in the plan nor in
 * the telling. For both games.
 */

/** `quando`: 1, 2, 3…; the same number = at the same time. `fa`: what the player did, in short. */
export interface Play { chi: string; fa?: string; cosa_cambia: string; quando?: number }

const words = (n: string): string[] => n.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[a-z0-9]+/g) ?? [];
/** Which of these is meant: two players may share a surname, so a word in common is not enough when it fits both. */
export function ownerOf(name: string, players: string[]): string | undefined {
  const w = words(name);
  const by = [
    (p: string[]) => p.join(" ") === w.join(" "),
    (p: string[]) => !!p[0] && p[0] === w[0],
    (p: string[]) => p.some((x) => x.length > 2 && w.includes(x)),
  ];
  for (const test of by) {
    const found = players.filter((p) => test(words(p)));
    if (found.length === 1) return found[0];
  }
  return undefined;
}

export const inOrder = <T extends { quando?: number }>(plays: T[]): T[] => [...plays].sort((a, b) => (a.quando ?? 1) - (b.quando ?? 1));

/** The steps, for who tells them; empty when only one player acted. */
export function ladderText(plays: Play[]): string {
  if (new Set(plays.map((p) => words(p.chi).join(" "))).size < 2) return "";
  const steps = new Map<number, Play[]>();
  for (const p of inOrder(plays)) steps.set(p.quando ?? 1, [...(steps.get(p.quando ?? 1) ?? []), p]);
  return [...steps.values()].map((ps, i) => `${i + 1}. ${ps.length > 1 ? "INSIEME: " : ""}${ps.map((p) => `${p.chi}${p.fa ? ` (${p.fa.replace(/[.\s]+$/, "")})` : ""}: ${p.cosa_cambia.replace(/[.\s]+$/, "")}`).join("; ")}.`).join("\n");
}

/** Those of `names` the telling never mentions: their play has been forgotten. With one player it may say "you". */
export function untold(text: string, names: string[]): string[] {
  const said = new Set(words(text));
  if (names.length < 2) return [];
  return names.filter((n) => {
    // A surname two of them share says nothing about which one.
    const own = words(n).filter((w) => w.length > 2 && !names.some((o) => o !== n && words(o).includes(w)));
    return !(own.length ? own : words(n)).some((w) => said.has(w));
  });
}

/** What to ask the narrator again. */
export const askAgain = (left: string[], plays: Play[]) =>
  `Hai dimenticato ${left.length > 1 ? "le giocate" : "la giocata"} di ${left.join(", ")}. Riscrivi tutto il racconto, con la giocata di ognuno e la reazione che ottiene, nominando chi la fa:\n${left.map((n) => `- ${n}: ${plays.filter((p) => ownerOf(p.chi, [n])).map((p) => p.cosa_cambia).join("; ")}`).join("\n")}`;

/** Still forgotten: what the plan had decided is told as it is, before the last paragraph, which gives the word back. */
export function addForgotten(text: string, names: string[], plays: Play[]): string {
  const lines = untold(text, names).flatMap((n) => {
    const what = plays.filter((p) => ownerOf(p.chi, [n])).map((p) => `${p.cosa_cambia.trim().replace(/[.\s]+$/, "")}.`).filter((x) => x.length > 1).join(" ");
    return what ? [words(what).includes(words(n)[0] ?? "") ? what : `${n}: ${what}`] : [];
  });
  if (!lines.length) return text;
  const all = text.trimEnd().split(/\n{2,}/);
  return (all.length > 1 ? [...all.slice(0, -1), ...lines, all.at(-1)!] : [...all, ...lines]).join("\n\n");
}

/** The plays all fit: when they are too long together each is shortened, and none is dropped. */
export function shareOut(texts: string[], chars: number): string[] {
  if (texts.reduce((n, t) => n + t.length, 0) <= chars) return texts;
  let left = chars;
  const out = [...texts];
  // The short ones first: what they do not use goes to the others.
  for (const [k, i] of texts.map((_, i) => i).sort((a, b) => texts[a]!.length - texts[b]!.length).entries()) {
    const most = Math.floor(left / (texts.length - k));
    if (out[i]!.length > most) out[i] = `${out[i]!.slice(0, Math.max(0, most - 1)).trimEnd()}…`;
    left -= out[i]!.length;
  }
  return out;
}
