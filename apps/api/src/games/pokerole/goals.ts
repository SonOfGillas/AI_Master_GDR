import { z } from "zod";

import { GOALS_MAX, type Trainer } from "./rules";
import { trainerStep } from "./growth";
import { RANKS, type Rank } from "./settings";

// Goals the Master proposes from what a player has done (Riccardo, 26/12/2026; docs/PIANO_POKEROLE.md, chapter 20).
// The player accepts or refuses. The measure of each rank follows the manual's suggested goals (pp. 30-31): the model
// gets it in words, and what can be counted is checked here, whatever the model says.

/** Turns between two proposals to the same trainer; one left without an answer gives way to another later. */
export const GOAL_EVERY = 6;
const OFFER_LASTS = 12;
/** Goals of the story under way at the same time. */
const STORY_GOALS = 2;
const REFUSED = 10;

/** For who has this rank: what is worth a goal, and what is by now too little. */
export const MEASURE: Partial<Record<Rank, { fits: string; small: string }>> = {
  iniziale: { fits: "i primi passi: conquistare un Pokémon, imparare da qualcuno, cavarsela da soli in un posto vicino", small: "niente: anche una cosa piccola conta, se è la prima volta" },
  principiante: { fits: "le prime vere conquiste: la prima medaglia, la prima evoluzione, una squadra di tre, una lotta contro qualcuno che fa sul serio, la fiducia piena di un Pokémon difficile, un posto pericoloso esplorato fino in fondo", small: "comprare qualcosa, parlare con qualcuno, vincere contro un selvatico qualunque" },
  standard: { fits: "imprese che fanno notare: arrivare a quattro medaglie, salire sul podio di un torneo, conoscere trenta specie, catturare un Pokémon evoluto o raro, battere un rivale di pari forza, risolvere un guaio che riguarda un intero paese", small: "la prima medaglia, catturare un Pokémon di quelli che si danno ai principianti, vincere una lotta amichevole, imparare una mossa" },
  avanzato: { fits: "imprese da grande allenatore: arrivare a otto medaglie, portare un Pokémon esigente allo stadio finale, conoscere cinquanta specie, catturare un Pokémon che mette in fuga gli altri allenatori, battere un capopalestra o un capo banda al suo meglio, cambiare le sorti di una regione", small: "catturare uno starter o un Pokémon comune, una medaglia da principianti, un'evoluzione qualunque, un favore a un passante" },
  esperto: { fits: "imprese di cui si parla lontano: piazzarsi in un torneo annuale, conquistare un Pokémon di rango asso, conoscere ottanta specie, sconfiggere chi nessuno ha mai battuto, salvare un luogo intero", small: "medaglie, evoluzioni, lotte contro allenatori normali, qualunque cattura comune" },
  asso: { fits: "imprese da maestro: superare la prova che porta alla Lega, chiudere una volta per tutte il conto con il proprio rivale, conoscere centocinquanta specie, guadagnarsi il rispetto di una creatura che nessuno ha mai avvicinato", small: "tutto ciò che un bravo allenatore farebbe in una settimana" },
  maestro: { fits: "le ultime imprese: battere i Superquattro, sfidare il Campione, far nascere qualcosa che resti dopo di sé", small: "qualunque lotta, torneo o cattura che non sia leggenda" },
};

/** The measure of these ranks, with those just below and above to compare. */
export function measureText(ranks: Rank[]): string {
  const near = new Set(ranks.flatMap((r) => [at(r) - 1, at(r), at(r) + 1]));
  return RANKS.flatMap((r, i) => { const m = near.has(i) && MEASURE[r]; return m ? [`Rango ${r}. Va bene: ${m.fits}. Troppo poco: ${m.small}.`] : []; }).join("\n");
}

const Text = (n: number) => z.preprocess((v) => (typeof v === "string" ? v.trim().slice(0, n) : v), z.string());
const Amount = z.coerce.number().int().min(0).max(1_000).catch(0).default(0);
export const GoalsSchema = z.object({
  // The model also writes what it starts from and why it is hard enough: it thinks better, and nobody reads it.
  proposte: z.array(z.object({
    chi: Text(60), traguardo: Text(160).pipe(z.string().min(8)), perche: Text(240).catch("").default(""),
    genere: Text(40).catch("").default(""), specie: Text(60).catch("").default(""),
    /** The rank for which it would be a real feat, judged against the measure of the ranks around. */
    rango: z.enum(RANKS).nullable().catch(null).default(null),
    /** Medals and species it asks for, in all: 0 when it is about something else. */
    medaglie: Amount, specie_viste: Amount,
  })).max(24).catch([]).default([]),
});
export type Proposal = z.infer<typeof GoalsSchema>["proposte"][number];

/** What a trainer could be offered now: a goal for this rank, or those of the rank they can already go up to. */
export function goalDue(t: Trainer, turn: number): "uno" | "rango" | null {
  const step = trainerStep(t);
  if (!step || turn - (t.goal_at ?? 0) < GOAL_EVERY) return null;
  // Everything reached: one more would only keep them from going up.
  if (!step.why) return MEASURE[step.to] && t.ideas_for !== step.to ? "rango" : null;
  if (t.goals.length >= GOALS_MAX || openStoryGoals(t) >= STORY_GOALS) return null;
  if (t.goal_offer && turn - t.goal_offer.at < OFFER_LASTS) return null;
  return "uno";
}
const openStoryGoals = (t: Trainer) => t.goals.filter((g, i) => (t.story_goals ?? []).includes(g) && !t.goals_done.includes(i)).length;
export const refuse = (t: Trainer, text: string) => [...(t.goals_refused ?? []), text].slice(-REFUSED);

const words = (s: string) => new Set(s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").match(/[a-z0-9]{4,}/g) ?? []);
/** The same goal in other words, more or less. */
export function alike(a: string, b: string): boolean {
  const [x, y] = [words(a), words(b)];
  if (!x.size || !y.size) return a.trim().toLowerCase() === b.trim().toLowerCase();
  const shared = [...x].filter((w) => y.has(w)).length;
  const part = shared / Math.min(x.size, y.size);
  // «Eight medals» is not «four medals»; a long one about the same people, place and thing is the same.
  return part >= 0.75 || (shared >= 4 && part >= 0.5);
}

const MEDALS_AT: Partial<Record<Rank, number>> = { iniziale: 1, principiante: 2, standard: 4, avanzato: 8 };
/** Species known, in all: what the manual asks for the rank after. */
const SEEN_AT: Partial<Record<Rank, number>> = { iniziale: 5, principiante: 15, standard: 30, avanzato: 50, esperto: 80, asso: 150 };
const at = (r: Rank) => RANKS.indexOf(r);

/** Why a proposal cannot be made to this trainer, for the model to try again; null = fine. `rank`: the rank it is for. */
export function wrongGoal(p: Proposal, t: Trainer, rank: Rank, o: { seen: number; species: Rank | null }): string | null {
  const said = [...t.goals, ...(t.past_goals ?? []), ...(t.goals_refused ?? [])].find((g) => alike(g, p.traguardo));
  if (said) return `«${p.traguardo}» somiglia a «${said}», che ${t.name} ha già o ha rifiutato`;
  if (p.rango && at(p.rango) < at(rank)) return `«${p.traguardo}» è un'impresa da rango ${p.rango}, troppo poco per ${t.name}: ne serve una da rango ${rank}`;
  if (p.rango && at(p.rango) > at(rank) + 1) return `«${p.traguardo}» è un'impresa da rango ${p.rango}, troppo per ${t.name}: ne serve una da rango ${rank}`;
  if (/cattur|conquist/i.test(p.genere) && o.species) {
    // A Pokémon to catch is as strong as who looks for it, or one step more. Beginners may be fond of anything small.
    const least = at(rank) <= at("principiante") ? 0 : at(rank) - (rank === "standard" ? 1 : 0);
    if (at(o.species) < least) return `catturare ${p.specie} è troppo facile per il rango ${rank}: è un Pokémon di rango ${o.species}`;
    if (at(o.species) > at(rank) + 1) return `catturare ${p.specie} è troppo per il rango ${rank}: è un Pokémon di rango ${o.species}`;
  }
  if (p.medaglie) {
    if (p.medaglie <= t.badges.length) return `${t.name} ha già ${t.badges.length} medaglie`;
    if (p.medaglie > (MEDALS_AT[rank] ?? 0)) return `${p.medaglie} medaglie non sono un traguardo da rango ${rank}`;
  }
  if (p.specie_viste) {
    if (p.specie_viste <= o.seen) return `le specie incontrate sono già ${o.seen}`;
    if (p.specie_viste < (SEEN_AT[rank] ?? 0)) return `${p.specie_viste} specie sono poche per il rango ${rank}: almeno ${SEEN_AT[rank]}`;
  }
  return null;
}
