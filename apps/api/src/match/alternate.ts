// A divided party (Riccardo, 29/12/2026: "il Master deve sapere alternare tra i due gruppi"). Each group has its own
// clock and its own answers. The scene stays with one group until the Master cuts to another one (Riccardo, 01/01/2027:
// "il gioco viene passato ad un altro gruppo quando invece il master stava chiedendo al gruppo che aveva appena giocato
// cosa intendeva fare … l'importante è che sia coerente il messaggio scritto con il fatto che vuoi mettere in pausa la
// scena corrente e passare all'altro gruppo"): he decides in the plan, before writing, and the message says the same.

import { z } from "zod";
import { plainInvite } from "./npcs";
import { clip } from "./prep";
import { bare } from "./whereabouts";

/** Minutes of difference that do not count: then it is up to who played longest ago. */
export const SAME_HOUR = 10;
/** Turns in a row of one group while another waits: from here on, its scene should come to a point and leave room. */
export const ROW_GOOD = 3;
/** And here it must. */
export const ROW_MOST = 5;

const S = (n: number) => z.coerce.string().trim().transform((x) => clip(x, n)).catch("").default("");
/** In the plan: the scene stops on something open and goes to another group. null = it stays here. */
export const CutSchema = z.object({ a: S(160), sospeso: S(300), ripresa: S(400) }).nullable().catch(null).default(null);
export type Cut = z.infer<typeof CutSchema>;

/** Another group, for the planner. `ahead`: minutes. `waits`: turns since its own last one. `left`: the Master's last words to them. */
export interface Apart { names: string[]; place: string; at: string; ahead: number; waits?: number; left?: string; busy?: string }

/** `time`: minutes. `last`: its last turn. `row`: how many of the latest turns were its own, one after the other.
 * `asked`: the Master's last words were for them. */
export interface GroupTurn { key: string; time: number; last: number; row: number; asked?: boolean }

/** Whose word it is when the Master's last message does not tell: always one group at a time (Riccardo, 29/12/2026). */
export function nextGroup(groups: GroupTurn[]): string | undefined {
  if (groups.length < 2) return groups[0]?.key;
  // Who has had enough turns in a row leaves the word to the others.
  const fresh = groups.filter((g) => g.row < ROW_MOST);
  const from = fresh.length ? fresh : groups;
  const first = Math.min(...from.map((g) => g.time));
  const behind = from.filter((g) => g.time - first <= SAME_HOUR);
  const oldest = Math.min(...behind.map((g) => g.last));
  const even = behind.filter((g) => g.last === oldest);
  // Just divided, or after a correction of the admin's: the ones he has just asked (Riccardo, 29/12/2026).
  return (even.find((g) => g.asked) ?? even[0]!).key;
}

/**
 * Which group the Master's last message was for: the one written with it, or the only one whose people are named where
 * it ends, in the question that gives them the word. undefined = everybody, or nobody can tell.
 */
export function askedGroup(message: { content: string; scene_for?: string[] } | undefined, groups: string[][]): number | undefined {
  if (!message) return undefined;
  const only = (hit: (names: string[], i: number) => boolean) => {
    const found = groups.flatMap((g, i) => (hit(g, i) ? [i] : []));
    return found.length === 1 ? found[0] : undefined;
  };
  const theirs = message.scene_for?.length ? only((g) => g.some((n) => message.scene_for!.includes(n))) : undefined;
  // Those it was for may have parted since: then it is up to what it says.
  if (theirs !== undefined) return theirs;
  const end = message.content.trim().split(/\n\s*\n/).at(-1) ?? "";
  const said = new Set((end.match(/\p{Lu}[\p{L}'’]+/gu) ?? []).map(bare));
  const words = groups.map((g) => new Set(g.flatMap((n) => bare(n).split(" ").filter((w) => w.length > 2))));
  // A surname two groups share tells nothing.
  return only((_, i) => [...words[i]!].some((w) => said.has(w) && !words.some((o, j) => j !== i && o.has(w))));
}

/** What the Master's last message says of whose word it is: who he cut to, or else those he was speaking to. */
export function wordOf(message: { content: string; scene_for?: string[]; next_for?: string[] } | undefined, groups: string[][]): number | undefined {
  const to = groups.flatMap((g, i) => (g.some((n) => message?.next_for?.includes(n)) ? [i] : []));
  return to.length === 1 ? to[0] : askedGroup(message, groups);
}

/** The Master's last words to a group: where its scene was left. In the message of a cut, what comes before the other group. */
export function leftAt(message: { content: string; scene_for?: string[]; next_for?: string[] } | undefined, names: string[]): string {
  const parts = (message?.content ?? "").trim().split(/\n\s*\n/).filter((x) => x.trim());
  const cut = message?.next_for?.length && !message.next_for.some((n) => names.includes(n));
  return clip((cut ? parts.at(-2) : undefined) ?? parts.at(-1) ?? "", 360);
}

/**
 * The cut that is really made. `open`: something only this group can end (dice, a fight, a question). `idle`: nobody
 * here has anything to do. `row`: turns in a row, this one included.
 */
export function cutTo(cut: Cut, others: Apart[], o: { row: number; open: boolean; idle: boolean }): Apart | undefined {
  if (!others.length || o.open) return undefined;
  const words = new Set(bare(cut?.a ?? "").split(" ").filter((w) => w.length > 2));
  const named = others.find((x) => x.names.some((n) => bare(n).split(" ").some((w) => words.has(w))));
  const due = o.idle || o.row >= ROW_MOST;
  // The scene has only just come back to them: a word of theirs, and away again, is no scene.
  if (named && (due || o.row > 1)) return named;
  return due ? [...others].sort((a, b) => Number(!!a.busy) - Number(!!b.busy) || (b.waits ?? 0) - (a.waits ?? 0) || a.ahead - b.ahead)[0] : undefined;
}

const and = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} e ${names.at(-1)}` : names[0] ?? "");

/** For the narrator: where this scene stops, and how the other group is taken up again. */
export function cutText(cut: Cut, to: Apart, own: string[]): string {
  return [
    `STACCO: con questo messaggio la scena di ${and(own)} resta in sospeso. Raccontala fino al punto in cui si ferma, e fermati lì, senza chiedere niente a loro${cut?.sospeso ? `: ${cut.sospeso}` : ", sulla cosa più forte appena successa"}.`,
    to.busy
      ? `ULTIMO CAPOVERSO, breve: la scena passa a ${and(to.names)}${to.place ? ` (${to.place})` : ""}, che ha ancora da fare (${to.busy}). Nessuna domanda.`
      : `ULTIMO CAPOVERSO, breve: la scena passa a ${and(to.names)}${to.place ? ` (${to.place})` : ""}. Portaci da loro, nominandoli, dove li avevamo lasciati, senza aggiungere niente di nuovo, e finisci con una domanda a loro. ${cut?.ripresa || (to.left ? `Li avevamo lasciati così: «${to.left}»` : "")}`,
  ].join("\n").trim();
}

/** The Master's message, made sure to say where the scene goes: its last paragraph is for them. */
export function handOver(text: string, to: { names: string[]; place?: string; busy?: string }, resume = ""): string {
  const parts = text.trim().split(/\n\s*\n/);
  const named = (x: string) => to.names.some((n) => bare(n).split(" ").some((w) => w.length > 2 && ` ${bare(x)} `.includes(` ${w} `)));
  const last = parts.length > 1 && named(parts.at(-1)!) ? parts.pop()! : "";
  // No question is left with those whose scene stops here.
  const own = parts.join("\n\n").replace(/(?<=[.!…»”"]\s+|\n|^)[^.!?…«»\n]*\?\s*$/u, "").trimEnd() || parts.join("\n\n");
  const end = last || (named(resume) ? resume : `Intanto torniamo da ${and(to.names)}${to.place ? ` (${to.place})` : ""}.`);
  return `${own}\n\n${to.busy || /\?["»”')\s]*$/.test(end) ? end : `${end.trimEnd()} ${plainInvite(to.names)}`}`.trim();
}

/** For the planner of a group's turn: where the others are, whose word it may be next, and how to leave the scene to them. */
export function otherGroupsText(others: Apart[], row = 1): string {
  if (!others.length) return "";
  const far = others.some((o) => o.ahead > SAME_HOUR), back = others.some((o) => o.ahead < -60);
  return [
    ...others.map((o) => `- ${o.names.join(", ")}${o.place ? ` (${o.place})` : ""}: ${o.at ? `per loro sono ${o.at}, ` : ""}${o.ahead > 0 ? `${o.ahead} minuti più avanti di questo gruppo` : o.ahead < 0 ? `${-o.ahead} minuti più indietro` : "la stessa ora"}${o.waits ? `; aspettano da ${o.waits} turn${o.waits === 1 ? "o" : "i"}` : ""}${o.busy ? `; occupati: ${o.busy}` : ""}.${o.left ? ` Lasciati qui: «${o.left}»` : ""}`),
    "In questo turno racconta solo il gruppo di chi agisce, niente di ciò che fanno o scoprono gli altri."
      + (far ? " Questo gruppo è indietro: se la giocata lo permette, fai passare il tempo fino all'ora degli altri." : ""),
    'CHI GIOCA DOPO lo decidi tu in "stacco", e il messaggio deve dire la stessa cosa:',
    '- null: si resta con questo gruppo, e "invito" è la domanda a loro. È la scelta normale: una scena si segue finché arriva a un punto.',
    '- {"a": "i nomi dell\'altro gruppo", "sospeso": "la cosa appena successa su cui la scena di questo gruppo si ferma: forte, ancora senza risposta", "ripresa": "una o due frasi che riportano l\'altro gruppo dove l\'avevamo lasciato, solo con ciò che sa già, e una domanda a loro"}: la scena passa agli altri, e "invito" resta vuoto. Fallo quando questa scena è arrivata a un punto (una scoperta, una decisione presa, un pericolo che si mostra), o per portare alla stessa ora due gruppi che vogliono ritrovarsi. Mai mentre stai chiedendo qualcosa a questo gruppo, o con un tiro da fare.',
    row <= 1 ? 'La scena è appena tornata da loro: si resta qui, "stacco" è null.'
      : row >= ROW_MOST ? `È il ${row}° turno di fila con questo gruppo: in questo turno porta la scena a un punto in sospeso e STACCA.`
      : row >= ROW_GOOD ? `È il ${row}° turno di fila con questo gruppo: porta la scena verso un punto, e quando c'è stacca.`
      : back ? "Gli altri sono rimasti molto indietro: al primo punto buono torna da loro." : "",
  ].filter(Boolean).join("\n");
}
