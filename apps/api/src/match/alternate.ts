// A divided party (Riccardo, 29/12/2026: "il Master deve sapere alternare tra i due gruppi"). Each group has its own
// clock and its own answers; the word goes to the one left behind by the hour, and never for too long.

/** Minutes of difference that do not count: then it is up to who played longest ago. */
export const SAME_HOUR = 10;
/** Turns in a row of one group while another waits, even if it is still behind. */
export const ROW_MOST = 3;

/** `time`: minutes. `last`: its last turn. `row`: how many of the latest turns were its own, one after the other. */
export interface GroupTurn { key: string; time: number; last: number; row: number }

/** Whose word it is. Several keys when nothing tells them apart: any of them may play. */
export function nextGroups(groups: GroupTurn[]): string[] {
  if (groups.length < 2) return groups.map((g) => g.key);
  // Who has had enough turns in a row leaves the word to the others.
  const fresh = groups.filter((g) => g.row < ROW_MOST);
  const from = fresh.length ? fresh : groups;
  const first = Math.min(...from.map((g) => g.time));
  const behind = from.filter((g) => g.time - first <= SAME_HOUR);
  const oldest = Math.min(...behind.map((g) => g.last));
  return behind.filter((g) => g.last === oldest).map((g) => g.key);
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
