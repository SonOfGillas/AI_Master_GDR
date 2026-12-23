// Pokérole's constants on the browser's side: colours and names of the types, and small helpers.

export const TYPE_COLORS = {
  normale: "#8f8b6d", fuoco: "#d8512c", acqua: "#3f7fbd", erba: "#4f9a3c", elettro: "#c99a12", ghiaccio: "#3a9fb0", lotta: "#96442f",
  veleno: "#934a93", terra: "#a98a3b", volante: "#7484c4", psico: "#cf5583", coleottero: "#8a991e", roccia: "#8f7c3a", spettro: "#5a5699",
  drago: "#6239a8", buio: "#5b4638", acciaio: "#7f7f97", folletto: "#c276a4", neutrale: "#6b6b78",
};
export const TYPES = Object.keys(TYPE_COLORS).filter((t) => t !== "neutrale");

export const ATTRIBUTES = [["forza", "Forza"], ["destrezza", "Destrezza"], ["vitalita", "Vitalità"], ["speciale", "Speciale"], ["percezione", "Percezione"]];
export const STAGES = { base: "Base", intermedio: "Intermedio", finale: "Finale", mega: "Megaevoluzione", sconosciuto: "Sconosciuto" };

export const capital = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "");

export const money = (n) => `${n.toLocaleString("it")} ₽`;

/** For searches: no accents, no capitals. */
export const fold = (s) => String(s ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Entries whose name (or number) matches, in the order they come. */
export function search(entries, query, filters = {}) {
  const q = fold(query).trim().replace(/^#/, "");
  return entries.filter((e) =>
    (!q || fold(e.name).includes(q) || String(e.num ?? "") === q)
    && Object.entries(filters).every(([k, v]) => !v || (Array.isArray(e[k]) ? e[k].includes(v) : e[k] === v)));
}

/** A species' moves gathered by rank, lowest first: [[rank, [id, …]], …]. */
export function movesByRank(moves, ranks) {
  return ranks.map((r) => [r, moves.filter(([, rank]) => rank === r).map(([id]) => id)]).filter(([, ids]) => ids.length);
}
