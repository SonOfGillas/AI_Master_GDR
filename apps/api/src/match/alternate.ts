// A divided party (Riccardo, 29/12/2026: "il Master deve sapere alternare tra i due gruppi"). Each group has its own
// clock and its own answers; the word goes to the one left behind by the hour, and never for too long.

import { bare } from "./whereabouts";

/** Minutes of difference that do not count: then it is up to who played longest ago. */
export const SAME_HOUR = 10;
/** Turns in a row of one group while another waits, even if it is still behind. */
export const ROW_MOST = 3;

/** `time`: minutes. `last`: its last turn. `row`: how many of the latest turns were its own, one after the other.
 * `asked`: the Master's last words were for them. */
export interface GroupTurn { key: string; time: number; last: number; row: number; asked?: boolean }

/** Whose word it is: always one group at a time (Riccardo, 29/12/2026: "fai sempre giocare un gruppo per volta"). */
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
  if (message.scene_for?.length) return only((g) => g.some((n) => message.scene_for!.includes(n)));
  const end = message.content.trim().split(/\n\s*\n/).at(-1) ?? "";
  const said = new Set((end.match(/\p{Lu}[\p{L}'’]+/gu) ?? []).map(bare));
  const words = groups.map((g) => new Set(g.flatMap((n) => bare(n).split(" ").filter((w) => w.length > 2))));
  // A surname two groups share tells nothing.
  return only((_, i) => [...words[i]!].some((w) => said.has(w) && !words.some((o, j) => j !== i && o.has(w))));
}

/** For the planner of a group's turn: where the others are in time, and how to leave the scene to them. */
export function otherGroupsText(others: { names: string[]; place: string; ahead: number; at: string }[]): string {
  if (!others.length) return "";
  return [
    ...others.map((o) => `- ${o.names.join(", ")}${o.place ? ` (${o.place})` : ""}: ${o.at ? `per loro sono ${o.at}, ` : ""}${o.ahead > 0 ? `${o.ahead} minuti più avanti di questo gruppo` : o.ahead < 0 ? `${-o.ahead} minuti più indietro` : "la stessa ora"}.`),
    "La scena passa da un gruppo all'altro. In questo turno racconta solo il gruppo di chi agisce, niente di ciò che fanno o scoprono gli altri, e chiudi su qualcosa in sospeso a cui tornare."
      + (others.some((o) => o.ahead > SAME_HOUR) ? " Questo gruppo è indietro: se la giocata lo permette, fai passare il tempo fino all'ora degli altri." : ""),
  ].join("\n");
}
