export const RANKS = ["iniziale", "principiante", "standard", "avanzato", "esperto", "asso", "maestro", "campione"];

/** What the server uses when nothing is chosen (apps/api/src/games/pokerole/settings.ts). */
export const DEFAULT_SETTINGS = { special_defense: "percezione", lethal: false, region: "", starting_rank: "principiante" };

export const rankLabel = (r) => r.charAt(0).toUpperCase() + r.slice(1);
