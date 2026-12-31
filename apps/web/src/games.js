// The games of the app (docs/PIANO_POKEROLE.md, 3.1). Ids as in apps/api/src/games.
export const GAMES = [
  { id: "coc7", name: "Call of Cthulhu", hint: "Indagini e orrore. Il Master segue uno scenario caricato da te." },
  { id: "pokerole3", name: "Pokérole", hint: "Allenatori e Pokémon, con lotte a turni. In costruzione: per ora si creano gli allenatori e le loro squadre, la storia arriva più avanti." },
];

/** Pokérole explained, for anyone: a page of its own in public/, that calls no server. */
export const TUTORIAL = `${import.meta.env?.BASE_URL ?? "/"}pokerole-tutorial.html`;

/** A server not updated yet sends no game: it is Cthulhu. */
export const gameOf = (x) => x?.game ?? "coc7";
export const gameName = (id) => GAMES.find((g) => g.id === id)?.name ?? id;

/** The campaigns by game, in the order above, without the empty ones. */
export const byGame = (campaigns) =>
  GAMES.map((g) => ({ ...g, campaigns: campaigns.filter((c) => gameOf(c) === g.id) })).filter((g) => g.campaigns.length);
