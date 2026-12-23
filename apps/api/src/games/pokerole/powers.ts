import type { ItemEntry } from "./data";
import type { BookMove, Gear } from "./battle";
import type { MoveFx, Op, Stat, Terrain, Weather } from "./effects";
import type { PkType } from "./types";

// The advanced ways to fight (rulebook pp. 614–629; docs/PIANO_POKEROLE.md, chapter 13): the bond, the Mega
// evolution, the Z-Moves, the Dynamax, the Tera crystals. Here the things they ask for and the moves they make;
// what they do in a battle is in battle.ts.

/** What a trainer wears; each opens one of the ways. */
export const WORN = { pietrachiave: "mega", "cerchio-z": "zeta", "polsino-dynamax": "max", terasfera: "tera" } as const;
export type Way = (typeof WORN)[keyof typeof WORN];
/** Charges of a key stone, back every day. */
export const CHARGES = 10;
export const MEGA_STONE = "megapietra";
export const TERA_CRYSTAL = "teracristallo";
const Z = "cristallo-z-";
/** The type of a Z crystal; null = it is not one. */
export const crystalOf = (item: string | null | undefined): PkType | null => (item?.startsWith(Z) ? (item.slice(Z.length) as PkType) : null);
/** Nobody can take these away in a battle. */
export const isStone = (item: string | null | undefined) => item === MEGA_STONE || item === TERA_CRYSTAL || !!crystalOf(item);

/** Of each type: the name of its Max move and what it adds, the name of its Z-Move and what it adds. */
interface Boost { who: "ours" | "foes"; stat: Stat }
const TYPED: Record<PkType, { max: string; adds: Boost | { terrain: Terrain } | { weather: Weather }; zeta: string; more?: Op[]; does?: "blind" | "no_screens" | "no_terrain" }> = {
  acciaio: { max: "Dynametallo", adds: { who: "ours", stat: "difesa" }, zeta: "Spirale Perforante", does: "blind" },
  acqua: { max: "Dynaflusso", adds: { weather: "pioggia" }, zeta: "Idrovortice Abissale" },
  buio: { max: "Dynatenebre", adds: { who: "foes", stat: "difesa_speciale" }, zeta: "Buco Nero del Non Ritorno", more: [{ op: "status", who: "foe", status: "tentennamento", chance: 3 }] },
  coleottero: { max: "Dynainsetto", adds: { who: "foes", stat: "speciale" }, zeta: "Bozzolo Fatale", more: [{ op: "block" }] },
  drago: { max: "Dynadragone", adds: { who: "foes", stat: "forza" }, zeta: "Dragoschianto Finale" },
  elettro: { max: "Dynasaetta", adds: { terrain: "elettrico" }, zeta: "Gigascarica Folgorante", more: [{ op: "status", who: "foe", status: "paralisi" }] },
  erba: { max: "Dynaflora", adds: { terrain: "erboso" }, zeta: "Floriscoppio Sfolgorante", more: [{ op: "heal", who: "self", hp: 1 }] },
  folletto: { max: "Dynafata", adds: { terrain: "nebbioso" }, zeta: "Astroimpatto Fatato", more: [{ op: "status", who: "foe", status: "infatuazione" }] },
  fuoco: { max: "Dynafiammata", adds: { weather: "sole" }, zeta: "Fiammobomba Detonante", more: [{ op: "status", who: "foe", status: "bruciatura", degree: 1, chance: 3 }] },
  ghiaccio: { max: "Dynagelo", adds: { weather: "bufera" }, zeta: "Criodistruzione Polare", more: [{ op: "status", who: "foe", status: "congelamento", chance: 3 }] },
  lotta: { max: "Dynapugno", adds: { who: "ours", stat: "forza" }, zeta: "Iperscarica Furiosa", does: "no_screens" },
  normale: { max: "Dynattacco", adds: { who: "foes", stat: "destrezza" }, zeta: "Carica Travolgente" },
  psico: { max: "Dynapsiche", adds: { terrain: "psichico" }, zeta: "Impatto Psicocinetico", more: [{ op: "terrain", kind: "psichico" }] },
  roccia: { max: "Dynamacigno", adds: { weather: "sabbia" }, zeta: "Gigamacigno Polverizzante", does: "no_terrain" },
  spettro: { max: "Dynavuoto", adds: { who: "foes", stat: "difesa" }, zeta: "Abbraccio Spettrale", does: "blind" },
  terra: { max: "Dynasisma", adds: { who: "ours", stat: "difesa_speciale" }, zeta: "Furore della Terra", more: [{ op: "boost", who: "foe", stats: ["destrezza"], by: -1 }] },
  veleno: { max: "Dynacorrosione", adds: { who: "ours", stat: "speciale" }, zeta: "Acidiluvio Corrosivo", more: [{ op: "status", who: "foe", status: "veleno", chance: 3 }] },
  volante: { max: "Dynajet", adds: { who: "ours", stat: "destrezza" }, zeta: "Picchiata Devastante", more: [{ op: "boost", who: "foe", stats: ["difesa"], by: -1 }] },
};

const label = (t: string) => t.charAt(0).toUpperCase() + t.slice(1).replace("_", " ");
const worn = (id: keyof typeof WORN, name: string, description: string, effect: string): ItemEntry => ({ id, name, description, effect, price: null, rarity: "Rarissimo", held: false, page: 614 });
const stone = (id: string, name: string, description: string, effect: string): ItemEntry => ({ ...worn(id as "terasfera", name, description, effect), held: true });
/** The things these ways ask for: the rulebook tells of them and gives them no entry, so the app has its own. */
export const GEAR: Record<string, ItemEntry> = Object.fromEntries([
  worn("pietrachiave", "Pietrachiave", "Una piccola pietra iridescente, incastonata in un gioiello da portare addosso.", `In lotta: ${CHARGES} cariche al giorno per la Megaevoluzione dei Pokémon che tengono una Megapietra.`),
  worn("cerchio-z", "Cerchio Z", "Un bracciale che risponde ai cristalli e ai gesti di chi lo porta.", "In lotta: una Mossa Z al giorno, con il Pokémon che tiene un Cristallo Z."),
  worn("polsino-dynamax", "Polsino Dynamax", "Un polsino con la sua Ball: insieme fanno crescere un Pokémon a dismisura.", "In lotta: Dynamax per 3 round, una volta, negli stadi e nei luoghi della Lega."),
  worn("terasfera", "Terasfera", "Una sfera che raccoglie la luce e la restituisce in cristalli.", "In lotta: Teracristal, una volta, per il Pokémon che tiene un Teracristallo."),
  stone(MEGA_STONE, "Megapietra", "Una biglia con una vena di luce dentro. Risponde a una Pietrachiave.", "Da tenere: permette la Megaevoluzione a chi ne è capace."),
  stone(TERA_CRYSTAL, "Teracristallo", "Un frammento che brilla di tutti i colori. Risponde a una Terasfera.", "Da tenere: permette la Teracristal."),
  ...(Object.keys(TYPED) as PkType[]).map((t) => stone(`${Z}${t}`, `Cristallo Z ${label(t)}`, `Un cristallo con dentro il simbolo del tipo ${label(t)}. Risponde a un Cerchio Z.`, `Da tenere: una mossa ${label(t)} che danneggia può diventare una Mossa Z.`)),
].map((i) => [i.id, i]));

/** What of these a trainer can count on today. `spent`: what has already gone. */
export function gearOf(items: string[], t: { will: number; spent?: { mega?: number; zeta?: number } }): Gear | undefined {
  const g: Gear = {};
  for (const id of items) switch (WORN[id as keyof typeof WORN]) {
    case "mega": g.mega = { left: Math.max(0, CHARGES - (t.spent?.mega ?? 0)), spent: 0 }; break;
    case "zeta": g.zeta = { free: !t.spent?.zeta, will: t.will }; break;
    case "max": g.max = {}; break;
    case "tera": g.tera = {}; break;
  }
  return Object.keys(g).length ? g : undefined;
}

/** What is left of it, for the page. `arena`: whether this is a place for Dynamax; undefined outside a battle. */
export function gearText(g: Gear | undefined, arena?: boolean): { way: Way; text: string }[] {
  return [
    ...(g?.mega ? [{ way: "mega" as const, text: `Pietrachiave: ${g.mega.left} cariche` }] : []),
    ...(g?.zeta ? [{ way: "zeta" as const, text: g.zeta.used ? "Cerchio Z: usato" : g.zeta.free ? "Cerchio Z: pronto" : "Cerchio Z: costa 3 Volontà a entrambi" }] : []),
    ...(g?.max ? [{ way: "max" as const, text: g.max.used ? "Polsino Dynamax: usato" : arena === false ? "Polsino Dynamax: qui non funziona" : "Polsino Dynamax: pronto" }] : []),
    ...(g?.tera ? [{ way: "tera" as const, text: g.tera.used ? "Terasfera: usata" : "Terasfera: pronta" }] : []),
  ];
}

// ---------- the moves they make ----------

const MAX = "~max:";
const ZETA = "~z:";
export const isMax = (id: string) => id.startsWith(MAX);
export const isZeta = (id: string) => id.startsWith(ZETA);
/** Made during a battle: nobody can copy these. */
export const isMade = (id: string) => id.startsWith("~");
export const maxId = (m: Pick<BookMove, "id" | "category">) => (m.category === "supporto" ? `${MAX}scudo:${m.id}` : `${MAX}${m.id}`);
export const zetaId = (mon: string, move: string) => `${ZETA}${mon}:${move}`;
/** The move it comes from. */
export const baseOf = (id: string) => (isMax(id) ? id.slice(MAX.length).replace(/^scudo:/, "") : isZeta(id) ? id.slice(id.indexOf(":", ZETA.length) + 1) : id);

type Blank = (text: string) => MoveFx;
/** A move with another strength and other effects: accuracy, type and kind stay those it had. */
function stronger(m: BookMove, id: string, name: string, plus: number, effect: string, fx: MoveFx): BookMove {
  const power = (Number.parseInt(m.power, 10) || 2) + plus;
  const from = m.fx.either ? "Forza/Speciale" : m.category.startsWith("speciale") ? "Speciale" : "Forza";
  return { id, name, type: m.type, category: m.category, power: String(power), accuracy: m.accuracy, damage: `${from} + ${power}`, effect, fx: { ...fx, ...(m.fx.either ? { either: true } : {}), ranged: true, sure: true, no_clash: true }, coverage: "automatica" };
}

export function maxMove(m: BookMove, blank: Blank): BookMove {
  if (m.category === "supporto") {
    const fx: MoveFx = { ...blank("Su Sé Stesso."), target: "self", reaction: 5, shield: { reduce: 5, plain: true, endure: false, contact: [], contact_dice: 0 } };
    return { id: maxId(m), name: "Dynabarriera", type: "normale", category: "supporto", power: "-", accuracy: m.accuracy, damage: "-", effect: "Si protegge: 5 danni in meno e nessun effetto aggiuntivo. Anche come reazione 5.", fx, coverage: "automatica" };
  }
  const { max, adds } = TYPED[m.type];
  const effects: Op[] = "terrain" in adds ? [{ op: "terrain", kind: adds.terrain }] : "weather" in adds ? [{ op: "weather", kind: adds.weather }] : adds.who === "foes" ? [{ op: "boost", who: "foe", stats: [adds.stat], by: -1 }] : [];
  const fx: MoveFx = { ...blank("Bersaglio Singolo."), area: m.fx.area, many: m.fx.area ? m.fx.many : "foes", effects, rounds: 4, ...("who" in adds && adds.who === "ours" ? { cheers: adds.stat } : {}) };
  const says = "terrain" in adds ? `accende il Campo ${label(adds.terrain)} per 4 round` : "weather" in adds ? `porta ${{ sole: "il Sole Cocente", pioggia: "la Pioggia", bufera: "la Bufera", sabbia: "la Tempesta di Sabbia" }[adds.weather as "sole"]} per 4 round`
    : `${label(adds.stat)} ${adds.who === "ours" ? "+1 a chi la usa e ai compagni" : "−1 a chi colpisce"}`;
  return stronger(m, maxId(m), max, 2, `Colpisce tutti gli avversari a portata; ${says}. Non si schiva né si contrasta.`, fx);
}

export function zetaMove(m: BookMove, mon: { id: string; happiness: number; loyalty: number }, blank: Blank): BookMove {
  const { zeta, more, does } = TYPED[m.type];
  const by = m.category.startsWith("speciale") ? "speciale" : "forza";
  const fx: MoveFx = { ...blank("Bersaglio Singolo."), effects: [{ op: "boost", who: "self", stats: [by], by: 1 }, ...(more ?? [])], rounds: 4, ...(does ? { zeta: does } : {}) };
  return stronger(m, zetaId(mon.id, m.id), zeta, mon.happiness + mon.loyalty + 1, "Mossa Z: forte quanto il legame con chi la guida. Non si schiva né si contrasta.", fx);
}

// ---------- the bond ----------

/** The least Felicità and Lealtà for each level. */
const BOND = [[3, 3], [4, 3], [4, 4], [5, 4], [5, 5]] as const;
export const bondOf = (m: { happiness: number; loyalty: number }) => BOND.filter(([h, l]) => m.happiness >= h && m.loyalty >= l).length;
