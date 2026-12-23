// The sums of the creation page. The server checks everything again (apps/api/src/games/pokerole/rules.ts).

const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
const flat = (groups) => Object.values(groups).flat();
const all = (keys, n) => Object.fromEntries(keys.map((k) => [k, n]));

export const ATTRIBUTES = ["forza", "destrezza", "vitalita", "speciale", "percezione"];

export const emptyPokemon = () => ({ nickname: "", nature: "", attributes: {}, social: {}, skills: {}, moves: [] });
export const emptyDraft = (goals = []) => ({
  step: 0,
  /** The sprite: saved after the trainer, and nothing is lost without. */
  face: null,
  trainer: { name: "", idea: "", background: "", age: "adolescente", nature: "", attributes: {}, social: {}, skills: {}, goals },
  species: null,
  pokemon: emptyPokemon(),
  purchases: {},
});

/** Points to share and room for each, for the trainer and for the Pokémon. `over`: a Champion goes past the limits. */
export function trainerRoom(rules, rank, age) {
  const r = rules.ranks[rank];
  const a = rules.ages[age];
  const over = rank === "campione" ? 2 : 0;
  const room = rules.human.limit - rules.human.start;
  return {
    attributes: { points: a.attributes + r.attributes, room: all(rules.trainer_attributes, room + over) },
    social: { points: a.social + r.social, room: all(rules.social, room) },
    skills: { points: r.skills, room: all(flat(rules.trainer_skills), r.skill_limit) },
  };
}
export function pokemonRoom(rules, rank, species) {
  const r = rules.ranks[rank];
  const over = rank === "campione" ? 2 : 0;
  return {
    attributes: { points: r.attributes, room: Object.fromEntries(ATTRIBUTES.map((k) => [k, species.attributes[k][1] + over - species.attributes[k][0]])) },
    social: { points: r.social, room: all(rules.social, rules.human.limit - rules.human.start) },
    skills: { points: r.skills, room: all(flat(rules.pokemon_skills), r.skill_limit) },
  };
}

/** How many points are still to share: never more than there is room for. Negative = too many spent. */
export const left = ({ points, room }, spent) => Math.min(points, sum(room)) - sum(spent);

/** One point more or less, within room and points; the same object when nothing can change. */
export function step(kind, spent, key, delta) {
  const now = spent[key] ?? 0;
  const next = now + delta;
  if (next < 0 || (delta > 0 && (next > kind.room[key] || left(kind, spent) <= 0))) return spent;
  const { [key]: _, ...rest } = spent;
  return next ? { ...rest, [key]: next } : rest;
}

export const moveLimit = (species, pokemon, known) => Math.min(species.attributes.percezione[0] + (pokemon.attributes.percezione ?? 0) + 3, known);

export const cost = (purchases, shop) => Object.entries(purchases).reduce((n, [id, qty]) => n + (shop.find((i) => i.id === id)?.price ?? 0) * qty, 0);

const pts = (n) => (n === 1 ? "1 punto" : `${n} punti`);
function points(out, where, kind, spent) {
  const n = left(kind, spent);
  if (n > 0) out.push(`${where}: ${n === 1 ? "resta" : "restano"} ${pts(n)}`);
  if (n < 0) out.push(`${where}: ${pts(-n)} di troppo`);
  for (const [k, v] of Object.entries(spent)) if (v > (kind.room[k] ?? 0)) out.push(`${where}: un valore supera il limite`);
}

/** What is missing at each step, in order; empty lists = ready. `chosen` is the species with its known moves. */
export function missing(draft, rules, rank, chosen, shop) {
  const { trainer: t, pokemon: p } = draft;
  const who = [];
  if (!t.name.trim()) who.push("Manca il nome");
  if (!t.idea.trim()) who.push("Manca l'idea del personaggio");
  if (!t.nature) who.push("Manca la Natura");
  const room = trainerRoom(rules, rank, t.age);
  const attributes = [];
  points(attributes, "Attributi", room.attributes, t.attributes);
  points(attributes, "Attributi sociali", room.social, t.social);
  const skills = [];
  points(skills, "Abilità", room.skills, t.skills);
  const growth = [];
  if (chosen) {
    const pr = pokemonRoom(rules, rank, chosen.species);
    if (!p.nature) growth.push("Manca la Natura del Pokémon");
    points(growth, "Attributi", pr.attributes, p.attributes);
    points(growth, "Attributi sociali", pr.social, p.social);
    points(growth, "Abilità", pr.skills, p.skills);
    const due = moveLimit(chosen.species, p, chosen.moves.length) - p.moves.length;
    if (due > 0) growth.push(`Mosse: ${due === 1 ? "ne puoi scegliere ancora una" : `ne puoi scegliere ancora ${due}`}`);
    if (due < 0) growth.push(`Mosse: ${due === -1 ? "una" : -due} di troppo`);
  }
  const spent = cost(draft.purchases, shop);
  return [who, attributes, skills, chosen ? [] : ["Scegli il tuo Pokémon"], growth, spent > rules.money ? [`Spendi ${spent - rules.money} ₽ di troppo`] : [], []];
}

/** The body the server wants. */
export const toRequest = (d) => ({
  trainer: { ...d.trainer, goals: d.trainer.goals.map((g) => g.trim()).filter(Boolean) },
  pokemon: { ...d.pokemon, species: d.species },
  purchases: Object.entries(d.purchases).map(([item, qty]) => ({ item, qty })),
});
