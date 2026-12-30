import { describe, expect, it } from "vitest";

import { Engine, makeBook, MAX_ROUNDS, randomDice, type Book, type Choice, type Dice, type MonInput, type Option } from "../src/games/pokerole/battle";
import type { MoveEntry, SpeciesEntry } from "../src/games/pokerole/data";
import { abilityFx, coverage, moveFx, remedy } from "../src/games/pokerole/effects";
import { atLeast, decide, expected, ordered, ORDERS, type Order } from "../src/games/pokerole/opponent";
import { buildPokemon } from "../src/games/pokerole/rules";
import { PokeroleSettingsSchema } from "../src/games/pokerole/settings";

// The battle engine (docs/PIANO_POKEROLE.md, phase 4), with fixed dice: the situations of the rulebook's
// examples, told with invented creatures.

const settings = PokeroleSettingsSchema.parse({});
const move = (id: string, over: Partial<MoveEntry> = {}): MoveEntry => ({
  id, name: id, type: "normale", category: "fisica", power: "2", accuracy: { text: "Forza + Rissa", traits: ["forza"], skills: ["rissa"] },
  damage: "Forza + 2", effect: "Bersaglio Singolo.", flavour: "", maneuver: false, page: 1, ...over,
});
const special = { category: "speciale", damage: "Speciale + 2", accuracy: { text: "Speciale + Incanalare", traits: ["speciale"], skills: ["incanalare"] } };
const support = { category: "supporto", power: "-", damage: "-", accuracy: { text: "Percezione + Allerta", traits: ["percezione"], skills: ["allerta"] } };
const MOVES = [
  move("spallata"), move("brace", { type: "fuoco", ...special }), move("sasso", { type: "roccia" }), move("scintille", { type: "elettro", ...special, effect: "Bersaglio Singolo. Tira 3 Dadi Opportunità per Paralizzare il Bersaglio." }),
  move("graffi", { power: "1", damage: "Forza + 1", effect: "Bersaglio Singolo. Azioni Successive." }),
  move("guizzo", { power: "1", damage: "Forza + 1", effect: "Bersaglio Singolo. Reazione 1." }), move("contraccolpo", { effect: "Bersaglio Singolo. Contraccolpo." }),
  move("ritorno-fiero", { power: "*", damage: "Variabili", effect: "Bersaglio Singolo. Reazione Tardiva 5. Riesce se l’ultima Mossa ricevuta è una Mossa Fisica. Tira dadi pari all’ultima Riserva di Danni più 2. Ignora le difese." }),
  move("guscio", { ...support, effect: "Su Sé Stesso. Reazione 5. Tipo Scudo. Riduce 3 Danni che l’Utilizzatore riceverebbe. Nega gli Effetti Aggiuntivi." }),
  move("scatto", { ...support, effect: "Su Sé Stesso. Aumenta di 2 la Destrezza dell’Utilizzatore." }), move("scattino", { ...support, effect: "Su Sé Stesso. Aumenta di 1 la Destrezza dell’Utilizzatore." }),
  move("occhiata", { ...support, accuracy: { text: "Grazia + Fascino", traits: ["grazia"], skills: ["fascino"] }, effect: "Bersaglio Singolo. Riduce di 1 la Difesa dei bersagli colpiti." }),
  move("nebulizzo", { ...support, effect: "Bersaglio Singolo. Addormenta il Bersaglio." }), move("ventata", { ...support, effect: "Bersaglio Singolo. Reazione Tardiva 6. Sostituzione dell’Avversario. Contro i Pokémon selvatici, può terminare la Lotta." }),
  move("cupola", { ...special, power: "4", damage: "Speciale + 4", effect: "Bersaglio Singolo. Mossa Caricata." }), move("tuffo", { effect: "Bersaglio Singolo. Mossa Caricata. Fuori Tiro durante la Carica." }),
  move("ristoro", { ...support, effect: "Su Sé Stesso. Cura Semplice. Se ha successo, spendi 1 Punto Volontà per attivare l’effetto." }), move("fulmine-storto", { type: "elettro", effect: "Bersaglio Singolo. Bassa Precisione 2." }),
  move("furia-cieca", { effect: "Bersaglia Avversario Casuale. Frenesia." }), move("piccolo-colpo", { power: "-", damage: "Danno Fisso", effect: "Bersaglio Singolo. Danno Fisso. Infliggi 2 Danni di Tipo Drago al Bersaglio.", type: "drago" }),
  move("mistero", { ...support, effect: "Bersaglio Singolo. Il Bersaglio racconta un segreto." }), move("rugiada", { type: "acqua", ...special }), move("acquazzone", { ...support, effect: "Bersaglia il Campo di Lotta. Attiva il Meteo Pioggia. Durata 4 Round." }),
  move("tossico", { ...support, effect: "Bersaglio Singolo. Avvelena il Bersaglio." }), move("vampa", { ...support, effect: "Bersaglio Singolo. Infliggi Bruciatura di 1° Grado al Bersaglio." }), move("gelata", { ...support, effect: "Bersaglio Singolo. Congela il Bersaglio." }),
  move("giravolta", { ...support, effect: "Bersaglio Singolo. Confonde il Bersaglio." }), move("spavento", { ...support, effect: "Bersaglio Singolo. Reazione 2. Il Bersaglio Tentenna." }),
];
const ABILITIES = [
  { id: "elettrica", name: "Elettrica", description: "", effect: "Se colpito da una Mossa Fisica da Mischia, tira 3 Dadi Opportunità per Paralizzare chi lo tocca." },
  { id: "affine", name: "Affine", description: "", effect: "A una Mossa che condivide il proprio Tipo, aggiungi 1 Dado Extra." },
  { id: "nuotatore", name: "Nuotatore", description: "", effect: "Finché il Meteo “Pioggia” è attivo, aumenta di 2 la Destrezza di questo Pokémon." },
  { id: "tenace", name: "Tenace", description: "", effect: "La prima volta che questo Pokémon finirebbe a 0 PS, rimarrà invece a 1 PS." },
  { id: "strana", name: "Strana", description: "", effect: "Racconta storie." },
  { id: "spugna", name: "Spugna", description: "", effect: "Non subisce danno dalle Mosse di Tipo Acqua. Se viene colpito, puoi curarlo di 1 PS invece che subire danni." },
];
const item = (id: string, over = {}) => ({ id, name: id, description: "", effect: null, price: 10, rarity: null, held: false, page: 1, ...over });
const ITEMS = [item("ampolla", { effect: "4 Unità" }), item("baccarossa", { effect: "Cura 1 Danno" }), item("sveglino", { effect: "Riprende coscienza e 1 PS" })];
const byId = <T extends { id: string }>(xs: T[]) => Object.fromEntries(xs.map((x) => [x.id, x]));
const book: Book = makeBook({ species: {}, moves: byId(MOVES), abilities: byId(ABILITIES), items: byId(ITEMS) } as never);

type Attr = [number, number, number, number, number];
/** forza, destrezza, vitalità, speciale, percezione. HP = 5 + vitalità. */
function mon(id: string, name: string, types: SpeciesEntry["types"], [f, d, v, s, p]: Attr, skills: Record<string, number>, moves: string[], over: Partial<MonInput> = {}): MonInput {
  const one = (n: number): [number, number] => [n, Math.max(n, 5)];
  return {
    id, ability: null, held: null,
    pokemon: { nickname: "", rank: "principiante", nature: "calma", happiness: 2, loyalty: 2, attributes: {}, social: {}, skills, moves },
    species: { id: name.toLowerCase(), full_name: name, types, attributes: { forza: one(f), destrezza: one(d), vitalita: [v, 6], speciale: one(s), percezione: one(p) }, hp: 5, weight_kg: 10, portrait: null, sprite: null } as unknown as SpeciesEntry,
    ...over,
  };
}
const all = { rissa: 2, incanalare: 2, evasione: 2, allerta: 2, contrasto: 2, atletica: 1 };

/** Dice said beforehand, one list for each roll, and none may be left over or missing. */
class Script implements Dice {
  constructor(public rolls: number[][] = []) {}
  dice(n: number) {
    const r = this.rolls.shift();
    if (!r) throw new Error(`no dice left for a roll of ${n}`);
    if (r.length !== n) throw new Error(`a roll of ${n} dice, ${r.length} given: ${r.join(" ")}`);
    return r;
  }
  pick() {
    return 0;
  }
}
const ones = (n: number, of: number) => [...Array.from({ length: n }, () => 5), ...Array.from({ length: of - n }, () => 1)];

function fight(mine: MonInput[], theirs: MonInput[], o: { wild?: boolean; bag?: { id: string; qty: number; doses: number | null }[]; first?: 0 | 1 } = {}) {
  const dice = new Script([o.first === 1 ? [1] : [6], o.first === 1 ? [6] : [1]]);
  let e = Engine.start(o.wild ? "wild" : "trainer", [
    { name: "Ada", trainer: { name: "Ada", medicine: 3, athletics: 3 }, mons: mine, bag: o.bag },
    { name: "Bruno", trainer: o.wild ? null : { name: "Bruno", medicine: 2, athletics: 2 }, mons: theirs },
  ], book, settings, dice);
  return {
    get e() { return e; },
    get ask() { return e.b.ask!; },
    mon: (id: string) => e.b.mons[id]!,
    text: () => e.events.map((x) => x.text).join("\n"),
    option: <T extends Option["type"]>(type: T, move?: string) => e.b.ask!.options.find((x) => x.type === type && (!move || ("move" in x && x.move === move))) as Extract<Option, { type: T }> | undefined,
    /** Whoever is asked answers; the state goes through JSON as on the server. */
    do(c: Choice, ...rolls: number[][]) {
      dice.rolls = rolls;
      e = new Engine(JSON.parse(JSON.stringify(e.b)), book, dice);
      e.choose(e.b.ask!.side, c);
      expect(dice.rolls, "dice left over").toEqual([]);
      return e;
    },
  };
}
const A = (moves: string[], over?: Partial<MonInput>) => mon("a", "Brumotto", ["elettro"], [2, 4, 2, 3, 2], all, moves, over);
const B = (moves: string[], over?: Partial<MonInput>) => mon("b", "Granchione", ["normale"], [2, 3, 2, 2, 3], all, moves, over);

describe("one round, step by step", () => {
  it("initiative, accuracy, a dodge that fails, damage, an ability, then the other's turn at a higher need", () => {
    const f = fight([A(["scintille"], { ability: "elettrica" })], [B(["spallata"], { ability: "affine" })], { first: 1 });
    // 1 + 4 + 2 against 6 + 3 + 2.
    expect([f.mon("a").init, f.mon("b").init]).toEqual([7, 11]);
    expect(f.ask).toMatchObject({ side: 1, kind: "act" });
    expect(f.option("move", "spallata")).toMatchObject({ dice: 4, need: 1 });
    f.do({ type: "move", move: "spallata" }, ones(3, 4));
    expect(f.ask).toMatchObject({ side: 0, kind: "react", play: { net: 3 } });
    expect(f.option("dodge")).toMatchObject({ dice: 6, need: 3 });
    // Two successes are not three. Then 2 + 2 + 1 (type) + 1 (ability) − 2 = 4 dice, 2 successes; 3 chance dice paralyse.
    f.do({ type: "dodge" }, ones(2, 6), ones(2, 4), [6, 1, 1]);
    expect(f.mon("a").hp).toBe(5);
    expect(f.mon("b").status.paralisi).toBeTruthy();
    expect(f.e.value(f.mon("b"), "destrezza")).toBe(1);
    // The dodge was its first action: now two successes are needed.
    expect(f.ask).toMatchObject({ side: 0, kind: "act" });
    expect(f.option("move", "scintille")).toMatchObject({ dice: 5, need: 2 });
  });

  it("a dodge that equals the attack leaves nothing of it, and does not follow the table of many actions", () => {
    const f = fight([A(["scintille"])], [B(["spallata"])]);
    f.do({ type: "move", move: "scintille" }, ones(2, 5));
    f.do({ type: "dodge" }, ones(2, 5));
    expect(f.mon("b").hp).toBe(7);
    expect(f.mon("b")).toMatchObject({ acts: 1, dodges: 1 });
  });

  it("a round ends when both wait, and moves come back", () => {
    const f = fight([A(["spallata"])], [B(["spallata"])]);
    f.do({ type: "hold" });
    expect(f.ask.side).toBe(1);
    f.do({ type: "hold" });
    expect(f.e.b.round).toBe(2);
    f.do({ type: "move", move: "spallata" }, ones(0, 4));
    f.do({ type: "hold" });
    expect(f.option("move", "spallata")!.why).toBe("già usata in questo round");
    expect(() => f.do({ type: "move", move: "spallata" })).toThrow("già usata");
    expect(() => f.do({ type: "dodge" })).toThrow("non è possibile");
  });
});

describe("clashes, shields, reactions", () => {
  it("a clash gives one damage each, more or less by type", () => {
    // Fire against rock: resisted, nothing; rock against fire: two.
    const f = fight([mon("a", "Fornello", ["fuoco"], [2, 2, 3, 3, 2], all, ["brace"])], [mon("b", "Scoglio", ["roccia"], [3, 1, 3, 1, 2], all, ["sasso"])]);
    f.do({ type: "move", move: "brace" }, ones(2, 5));
    expect(f.option("clash", "sasso")).toMatchObject({ dice: 5, need: 2, eff: 1 });
    f.do({ type: "clash", move: "sasso" }, ones(3, 5));
    expect([f.mon("a").hp, f.mon("b").hp]).toEqual([6, 8]);
    expect(f.mon("b").used).toEqual(["sasso"]);
  });

  it("some moves cannot be dodged or clashed", () => {
    const f = fight([A(["occhiata", "piccolo-colpo"])], [B(["spallata"])]);
    // Rolled with a social attribute: no way out, and no question asked.
    f.do({ type: "move", move: "occhiata" }, ones(1, 1));
    expect(f.mon("b").down).toEqual({ difesa: 1 });
    f.do({ type: "finish" });
    f.do({ type: "move", move: "piccolo-colpo" }, ones(2, 4));
    expect(f.ask.options.map((o) => o.type)).not.toContain("clash");
    // Fixed damage: no dice, no defence.
    f.do({ type: "take" });
    expect(f.mon("b").hp).toBe(5);
  });

  it("a shield takes 3 damage and the added effects; used again the round after, it costs two successes", () => {
    const f = fight([A(["scintille"])], [B(["guscio"])]);
    f.do({ type: "move", move: "scintille" }, ones(3, 5));
    expect(f.option("move", "guscio")).toMatchObject({ level: 5, need: 1, dice: 5, minus: 0 });
    // 3 + 2 + 1 − 3 (its special defence is Percezione) = 3 dice, all good: 3 − 3 = 0, and no chance dice at all.
    f.do({ type: "move", move: "guscio" }, ones(1, 5), ones(3, 3));
    expect(f.mon("b")).toMatchObject({ hp: 7, status: {} });
    expect(f.text()).toContain("nessun danno.");
    expect(f.text()).toContain("La protezione ferma 3 danni.");
    const { calc } = f.e.events.find((x) => x.kind === "hit")!;
    expect(calc!.pool.map((x) => [x.text, x.by, x.of])).toEqual([["Speciale", 3, "a"], ["Potenza della mossa", 2, undefined], ["Stesso tipo del Pokémon", 1, undefined], ["Difesa speciale", -3, "b"]]);
    expect(calc!.out).toEqual([{ text: "Dadi riusciti", by: 3 }, { text: "Scudo attivo", by: -3 }]);
    f.do({ type: "finish" });
    f.do({ type: "finish" });
    expect(f.e.b.round).toBe(2);
    f.do({ type: "move", move: "scintille" }, ones(1, 5));
    expect(f.option("move", "guscio")).toMatchObject({ minus: 2 });
    f.do({ type: "take" }, ones(1, 3), [1, 1, 1]);
    f.do({ type: "finish" });
    f.do({ type: "finish" });
    f.do({ type: "move", move: "scintille" }, ones(1, 5));
    // One round without, and it is easy again.
    expect(f.option("move", "guscio")).toMatchObject({ minus: 0 });
  });

  it("a reaction comes first and may stop the action; only a higher number answers it", () => {
    const f = fight([A(["scintille", "guizzo"])], [B(["spavento", "guizzo"])]);
    f.do({ type: "move", move: "scintille" }, ones(3, 5));
    f.do({ type: "move", move: "spavento" }, ones(1, 5));
    // It was answered with a 2: with a 1 there is no reply, a dodge (6) is fine.
    expect(f.ask).toMatchObject({ side: 0, kind: "react", play: { level: 2 } });
    expect(f.option("move", "guizzo")).toBeUndefined();
    f.do({ type: "take" });
    expect(f.mon("b").hp).toBe(7);
    expect(f.mon("a").status).toEqual({});
    expect(f.text()).toContain("viene interrotto");
  });

  it("a late reaction answers a shield, after the action is over, and sends a wild one away", () => {
    const f = fight([A(["nebulizzo", "ventata"])], [B(["guscio"])], { wild: true });
    f.do({ type: "move", move: "nebulizzo" }, ones(1, 4));
    f.do({ type: "move", move: "guscio" }, ones(1, 5));
    expect(f.ask).toMatchObject({ side: 0, kind: "late", play: { level: 5 } });
    expect(f.mon("b").status.sonno).toBeUndefined();
    f.do({ type: "move", move: "ventata" }, ones(2, 4));
    expect(f.e.b.over).toMatchObject({ winner: null });
  });

  it("hits back with the same dice and two more", () => {
    const f = fight([A(["ritorno-fiero"])], [B(["spallata"])], { first: 1 });
    f.do({ type: "move", move: "spallata" }, ones(1, 4));
    // 2 + 2 + 1 − 2 = 3 dice; then 3 + 2, ignoring defences.
    f.do({ type: "take" }, ones(1, 3));
    expect(f.ask).toMatchObject({ side: 0, kind: "late" });
    f.do({ type: "move", move: "ritorno-fiero" }, ones(1, 4), ones(4, 5));
    expect(f.mon("b").hp).toBe(3);
  });
});

describe("dice that go away", () => {
  it("low accuracy and pain take successes away; Will gives them back", () => {
    const f = fight([A(["fulmine-storto", "spallata"], { hp: 3 })], [B(["spallata"])]);
    expect(f.option("move", "fulmine-storto")).toMatchObject({ dice: 4, minus: 3, need: 1 });
    expect(f.mon("a")).toMatchObject({ max: 7, will: 5 });
    f.do({ type: "will", use: "pain" });
    expect(f.option("move", "fulmine-storto")).toMatchObject({ minus: 2 });
    f.do({ type: "will", use: "fate" });
    expect(f.ask.options.some((o) => o.type === "will" && o.use === "luck")).toBe(false);
    // Two successes are taken away, one cannot be: it hits.
    f.do({ type: "move", move: "fulmine-storto" }, ones(2, 4));
    expect(f.ask.kind).toBe("react");
    expect(f.mon("a").will).toBe(3);
  });

  it("with one HP left three successes go", () => {
    const f = fight([A(["spallata"], { hp: 1 })], [B(["spallata"])]);
    expect(f.option("move", "spallata")).toMatchObject({ minus: 3 });
  });

  it("luck throws one failed die again in every roll of the round", () => {
    const f = fight([A(["spallata"])], [B([])]);
    f.do({ type: "will", use: "luck" });
    f.do({ type: "move", move: "spallata" }, [1, 1, 1, 1], [4]);
    expect(f.ask).toMatchObject({ kind: "react", play: { net: 1 } });
    // The die that was rolled again can be seen, and is told right after the roll.
    const at = f.e.events.findIndex((x) => x.swap);
    expect(f.e.events[at]).toMatchObject({ kind: "roll", dice: [4, 1, 1, 1], swap: { at: 0, was: 1 } });
    expect(f.e.events[at + 1]).toMatchObject({ kind: "luck", text: expect.stringContaining("ritira un dado fallito, da 1 a 4. Un successo in più!") });
    expect(f.e.events.filter((x) => x.kind === "luck")).toHaveLength(1);
  });

  it("a confused one that fails hurts itself, unless it clears its head at the start of the round", () => {
    const f = fight([A(["giravolta", "spallata"])], [B(["spallata"])]);
    f.do({ type: "move", move: "giravolta" }, ones(1, 4));
    f.do({ type: "take" });
    expect(f.option("move", "spallata")).toMatchObject({ minus: 1 });
    f.do({ type: "move", move: "spallata" }, ones(1, 4));
    expect(f.mon("b").hp).toBe(6);
    f.do({ type: "finish" });
    f.do({ type: "finish" }, ones(3, 3));
    f.do({ type: "finish" });
    expect(f.option("move", "spallata")).toMatchObject({ minus: 0 });
  });
});

describe("damage", () => {
  it("a critical adds two dice; without a success it is 1, and the type adds nothing", () => {
    // Water on fire: 3 + 2 − 2 = 3, with three successes over the need 5.
    const wet = mon("a", "Pozzanghera", ["normale"], [2, 4, 2, 3, 2], all, ["rugiada"]);
    const f = fight([wet], [mon("b", "Fornello", ["fuoco"], [2, 3, 2, 2, 2], all, [])]);
    f.do({ type: "move", move: "rugiada" }, ones(4, 5));
    f.do({ type: "take" }, ones(2, 5));
    expect(f.mon("b").hp).toBe(4);
    f.do({ type: "finish" });
    f.do({ type: "finish" });
    f.do({ type: "move", move: "rugiada" }, ones(1, 5));
    f.do({ type: "take" }, ones(0, 3));
    expect(f.mon("b").hp).toBe(3);
  });

  it("successive blows are as many actions, each harder than the one before, on the same turn", () => {
    const f = fight([A(["graffi"])], [B([])]);
    expect(f.option("move", "graffi")).toMatchObject({ hits: 5 });
    f.do({ type: "move", move: "graffi", hits: 2 }, ones(1, 4));
    // The second needs two.
    f.do({ type: "take" }, ones(1, 1), ones(1, 4));
    expect(f.mon("a").acts).toBe(2);
    expect(f.mon("b").hp).toBe(6);
    expect(f.text()).toContain("1 successo su 2: non riesce");
  });

  it("recoil throws the successes again against who struck", () => {
    const f = fight([A(["contraccolpo"])], [B([])]);
    f.do({ type: "move", move: "contraccolpo" }, ones(1, 4));
    f.do({ type: "take" }, ones(2, 2), ones(1, 2));
    expect([f.mon("a").hp, f.mon("b").hp]).toEqual([6, 5]);
  });

  it("a charged move takes two turns, and only then can it be dodged; out of reach nobody is hit", () => {
    const f = fight([A(["tuffo"])], [B(["spallata"])]);
    f.do({ type: "move", move: "tuffo" }, ones(2, 4));
    expect(f.ask.side).toBe(1);
    f.do({ type: "move", move: "spallata" }, ones(3, 4));
    // It hit nobody, and the charged move came out at once: now the other may dodge.
    expect(f.ask).toMatchObject({ side: 1, kind: "react" });
    expect(f.mon("a").hp).toBe(7);
    f.do({ type: "take" }, ones(1, 2));
    expect(f.mon("b").hp).toBe(6);
    expect(f.mon("a").acts).toBe(2);
  });

  it("frenzy goes on up to three times, then confuses", () => {
    const f = fight([A(["furia-cieca"])], [B([])]);
    for (let i = 1; i <= 3; i++) {
      f.do({ type: "move", move: "furia-cieca" }, ones(i, 4));
      f.do({ type: "take" }, ones(1, 2));
      if (f.ask.side === 1) f.do({ type: "finish" });
    }
    expect(f.option("move", "furia-cieca")!.why).toContain("tre volte");
    f.do({ type: "finish" }, ones(0, 2));
    expect(f.mon("a").status.confusione).toBeTruthy();
  });
});

describe("attributes and the field", () => {
  it("of moves only the highest counts, an ability is added to it", () => {
    const f = fight([A(["scatto", "scattino", "acquazzone"], { ability: "nuotatore" })], [B([])]);
    const speed = () => f.e.value(f.mon("a"), "destrezza");
    f.do({ type: "move", move: "scattino" }, ones(1, 4));
    f.do({ type: "finish" });
    expect(speed()).toBe(5);
    f.do({ type: "move", move: "scatto" }, ones(2, 4));
    expect(speed()).toBe(6);
    f.do({ type: "move", move: "acquazzone" }, ones(3, 4));
    expect(speed()).toBe(8);
    // Four rounds of rain, this one included.
    for (let i = 0; i < 4; i++) {
      if (i) f.do({ type: "finish" });
      f.do({ type: "finish" });
    }
    expect(f.e.b.weather).toBeNull();
    expect(speed()).toBe(6);
  });

  it("an ability that swallows water shows itself only when it works", () => {
    const wet = mon("a", "Pozzanghera", ["normale"], [2, 4, 2, 3, 2], all, ["rugiada"]);
    const f = fight([wet], [B([], { ability: "spugna", hp: 5 })]);
    expect(f.option("move", "rugiada")).toMatchObject({ eff: 0 });
    f.do({ type: "move", move: "rugiada" }, ones(1, 5));
    f.do({ type: "take" });
    expect(f.mon("b").hp).toBe(6);
    f.do({ type: "finish" });
    expect(f.option("move", "rugiada")).toMatchObject({ eff: null });
  });
});

describe("conditions", () => {
  it("poison and burns hurt at once and at the end of the round; flames can be put out", () => {
    const f = fight([A(["tossico", "vampa"])], [B(["spallata"])]);
    f.do({ type: "move", move: "vampa" }, ones(1, 4));
    f.do({ type: "take" });
    expect(f.mon("b").hp).toBe(6);
    expect(f.option("flames")).toMatchObject({ dice: 4, need: 4 });
    f.do({ type: "flames" }, ones(3, 4));
    f.do({ type: "move", move: "tossico" }, ones(2, 4));
    f.do({ type: "take" });
    expect(f.mon("b").hp).toBe(4);
    f.do({ type: "flames" }, ones(1, 4));
    expect(f.mon("b").status.bruciatura).toBeUndefined();
    f.do({ type: "finish" });
    f.do({ type: "finish" });
    expect(f.mon("b").hp).toBe(2);
  });

  it("asleep it only tries to wake, and five successes in all do it; in the ice it hits the ice", () => {
    const f = fight([A(["nebulizzo", "gelata"])], [B(["spallata"])]);
    f.do({ type: "move", move: "nebulizzo" }, ones(1, 4));
    // Its turn: 3 dice of Percezione, by itself. Then the first again.
    f.do({ type: "take" }, ones(3, 3));
    expect(f.ask).toMatchObject({ side: 0, kind: "act" });
    f.do({ type: "move", move: "gelata" }, ones(2, 4), ones(2, 3));
    expect(f.mon("b").status.sonno).toBeUndefined();
    f.do({ type: "finish" });
    expect(f.ask.options.map((o) => o.type)).toEqual(expect.arrayContaining(["ice", "finish"]));
    expect(f.option("dodge")).toBeUndefined();
    // Forza 2 + 2 + 1 − 2 = 3 dice against 5 points of ice.
    f.do({ type: "ice", move: "spallata" }, ones(2, 3));
    expect(f.mon("b").status.congelamento!.n).toBe(3);
  });
});

describe("the bench, the bag, the end", () => {
  const two = () => [A(["spallata"]), mon("a2", "Lanterna", ["fuoco"], [2, 2, 2, 3, 2], all, ["brace"])];
  it("a switch half-way through: the newcomer cannot act, but can be hit; at the end of the round it is safe", () => {
    const f = fight(two(), [B(["spallata"])]);
    f.do({ type: "switch", to: "a2", when: "now" }, [3]);
    expect(f.ask).toMatchObject({ side: 1, kind: "act" });
    f.do({ type: "move", move: "spallata" }, ones(2, 4), ones(1, 3));
    expect(f.mon("a2").hp).toBe(6);
    f.do({ type: "finish" });
    expect(f.e.b.round).toBe(2);
    while (f.ask.side !== 0) f.do({ type: "finish" });
    f.do({ type: "switch", to: "a", when: "end" });
    f.do({ type: "finish" }, [2]);
    expect(f.e.b.teams[0]!.active).toEqual(["a"]);
    expect(f.e.b.round).toBe(3);
  });

  it("who falls is replaced when the round begins; with nobody left the battle is lost", () => {
    const f = fight(two().map((m) => ({ ...m, hp: 1 })), [B(["spallata"])], { first: 1 });
    f.do({ type: "move", move: "spallata" }, ones(1, 4));
    // One on the bench: nobody to choose among.
    f.do({ type: "take" }, ones(2, 3), [1]);
    expect(f.e.b).toMatchObject({ round: 2, over: null });
    f.do({ type: "move", move: "spallata" }, ones(1, 4));
    f.do({ type: "take" }, ones(2, 3));
    expect(f.e.b.over).toMatchObject({ winner: 1 });
    expect(f.e.b.ask).toBeNull();
    expect(() => f.do({ type: "finish" })).toThrow();
  });

  it("a potion needs the trainer's hand and the Pokémon's action, 3 HP a round at most", () => {
    const f = fight([A(["spallata"], { hp: 2 })], [B([])], { bag: [{ id: "ampolla", qty: 1, doses: 4 }] });
    expect(f.option("item")).toMatchObject({ item: "ampolla", max: 3, targets: ["a"] });
    f.do({ type: "item", item: "ampolla", target: "a", qty: 3 }, ones(1, 3));
    expect(f.mon("a")).toMatchObject({ hp: 5, acts: 1 });
    expect(f.e.b.teams[0]!.bag).toEqual([{ id: "ampolla", qty: 1, doses: 1 }]);
    f.do({ type: "finish" });
    // Still hurt, but past what a round allows: it stays in the list with the reason.
    expect(f.option("item")).toMatchObject({ targets: [], why: "in questo round ha già recuperato 3 PS, il massimo", dice: 3 });
    expect(() => f.do({ type: "item", item: "ampolla", target: "a", qty: 1 })).toThrow("il massimo");
  });

  it("an action held back is still there after the other has used up its own", () => {
    const f = fight([A(["spallata", "scintille"])], [B(["spallata"])]);
    f.do({ type: "hold" });
    expect(f.ask.side).toBe(1);
    f.do({ type: "finish" });
    // The other has nothing more to do: the round is not over, whoever waited acts now.
    expect(f.e.b.round).toBe(1);
    expect(f.ask).toMatchObject({ side: 0, kind: "act", mon: "a" });
    f.do({ type: "hold" });
    expect(f.e.b.round).toBe(2);
  });

  it("a blow held back: half the damage, no added effects, no dice for a critical hit", () => {
    const hit = (soft?: ("half" | "clean" | "plain")[]) => {
      const f = fight([A(["scintille"])], [B([])]);
      f.do({ type: "move", move: "scintille", ...(soft ? { soft } : {}) }, ones(1, 5));
      return f;
    };
    // 2 + 2 + 1 − 2 = 3 dice; then three of chance, only when the effect is not held back.
    expect(hit().do({ type: "take" }, ones(3, 3), [1, 1, 1]).b.mons.b!.hp).toBe(4);
    expect(hit(["half", "clean"]).do({ type: "take" }, ones(3, 3)).b.mons.b!.hp).toBe(6);
    expect(hit(["clean"]).text()).toContain("si trattiene");
  });

  it("a berry is eaten by itself, a last breath saves once", () => {
    const f = fight([A([], { held: "baccarossa", ability: "tenace", hp: 5 })], [B(["spallata"])], { first: 1 });
    f.do({ type: "move", move: "spallata" }, ones(1, 4));
    f.do({ type: "take" }, ones(3, 3));
    expect(f.mon("a")).toMatchObject({ hp: 3, held: null });
    f.do({ type: "finish" });
    f.do({ type: "finish" });
    f.do({ type: "move", move: "spallata" }, ones(1, 4));
    f.do({ type: "take" }, ones(3, 3));
    expect(f.mon("a").hp).toBe(1);
  });

  it("a wild one can be left behind, if one is faster", () => {
    const f = fight([A(["spallata"])], [B(["spallata"])], { wild: true });
    f.do({ type: "flee" });
    f.do({ type: "finish" }, ones(1, 3), ones(1, 4));
    expect(f.e.b.over).toBeNull();
    f.do({ type: "flee" });
    f.do({ type: "finish" }, ones(2, 3), ones(1, 4));
    expect(f.e.b.over).toMatchObject({ winner: null });
  });

  it("healing costs Will, once it has worked", () => {
    const f = fight([A(["ristoro"], { hp: 3, will: 1 })], [B([])]);
    f.do({ type: "move", move: "ristoro" }, ones(2, 4));
    expect(f.mon("a")).toMatchObject({ hp: 6, will: 0 });
  });
});

describe("reading the effects", () => {
  it("says what it can do by itself and what it cannot", () => {
    const m = byId(MOVES);
    const how = (id: string) => coverage(m[id]!, moveFx(m[id]!));
    expect(["spallata", "scintille", "guscio", "cupola", "ristoro", "ritorno-fiero"].map(how)).toEqual(Array(6).fill("automatica"));
    expect(how("mistero")).toBe("manuale");
    expect(moveFx(m.mistero!).manual).toEqual(["Il Bersaglio racconta un segreto"]);
    expect(coverage(move("mezza", { effect: "Bersaglio Singolo. Il Bersaglio racconta un segreto." }), moveFx(move("mezza", { effect: "Bersaglio Singolo. Il Bersaglio racconta un segreto." })))).toBe("parziale");
    expect(abilityFx(ABILITIES[4]!)).toBeNull();
    // Life outside battle is not something to apply.
    expect(moveFx(move("x", { effect: "Bersaglio Singolo. Fuori dalla Lotta, illumina le grotte." })).manual).toEqual([]);
    expect(remedy(ITEMS[2] as never)).toMatchObject({ revives: true, hp: 1 });
  });

  it("a move it cannot do is refused, with the reason", () => {
    const f = fight([A(["mistero"])], [B([])]);
    expect(f.option("move", "mistero")!.why).toContain("non è ancora automatico");
  });
});

describe("who answers for them", () => {
  it("chances", () => {
    expect(atLeast(2, 1)).toBeCloseTo(0.75);
    expect(atLeast(4, 3)).toBeCloseTo(5 / 16);
    expect(atLeast(1, 2)).toBe(0);
  });

  it("a blow the target resists is still worth trying, one it is immune to is not", () => {
    const move = { fx: { finishes: false, fixed: null } } as unknown as Parameters<typeof expected>[1];
    // 2 dice: 1 success or none = 1 damage, 2 = 2. Resisted, only the last one hurts, by 1.
    expect(expected({ damage: 2, eff: 0 }, move)).toBe(1.25);
    expect(expected({ damage: 2, eff: -1 }, move)).toBe(0.25);
    expect(expected({ damage: 2, eff: 1 }, move)).toBe(2);
    expect(expected({ damage: 4, eff: -9 }, move)).toBe(0);
  });

  it("standing orders answer in the player's place", () => {
    const f = fight([A(["spallata"])], [B(["spallata"])], { first: 1 });
    f.do({ type: "move", move: "spallata" }, ones(1, 4));
    const say = (o: Order) => ordered(f.e, f.ask, o)?.type ?? null;
    expect(say("chiedi")).toBeNull();
    expect(say("incassa")).toBe("take");
    expect(say("schiva")).toBe("dodge");
    expect(say("contrasta")).toBe("clash");
    // Above half of its HP it takes the blow.
    expect(say("proteggi")).toBe("take");
    f.mon("a").hp = 3;
    expect(say("proteggi")).not.toBe("take");
  });

  it("the opponent does not reason with what it cannot know", () => {
    // Same species and same HP bar: only hidden values change.
    const said = (over: Partial<MonInput>, skills: Record<string, number>) => {
      const f = fight([{ ...A(["scintille"], over), pokemon: { ...A(["scintille"]).pokemon, skills } }], [B(["spallata", "sasso", "tossico", "scatto"])], { first: 1 });
      return Array.from({ length: 30 }, (_, i) => JSON.stringify(decide(f.e, f.ask, () => ((i * 37) % 100) / 100)));
    };
    expect(said({ ability: "tenace", held: "baccarossa" }, { evasione: 2 })).toEqual(said({}, {}));
  });

  it("one stronger than its trainer listens when its loyalty says so, round by round; two ranks above, never", () => {
    const strong = (gap: number, loyalty: number) => { const m = A(["spallata"], { gap }); return { ...m, pokemon: { ...m.pokemon, loyalty } }; };
    const f = fight([strong(1, 4)], [B(["scatto"])], { first: 1 });
    // The other holds back; then it is its turn: the first thing is whether it listens.
    f.do({ type: "finish" }, ones(3, 4));
    expect(f.ask).toMatchObject({ side: 0, kind: "act" });
    expect(f.ask.unruly).toBeUndefined();
    expect(f.text()).toContain("Brumotto, Lealtà: 3 successi su 3: per questo round ascolta Ada.");
    f.do({ type: "finish" });
    f.do({ type: "finish" }, ones(2, 4));
    expect(f.ask).toMatchObject({ side: 0, kind: "act", unruly: true });
    expect(f.text()).toContain("non ascolta Ada e fa di testa sua");
    // Too little trust to even try, or too far above: no dice at all, and it is said once.
    for (const [gap, loyalty] of [[1, 2], [2, 5]] as const) {
      const g = fight([strong(gap, loyalty)], [B(["scatto"])], { first: 1 });
      g.do({ type: "finish" });
      expect(g.ask.unruly).toBe(true);
      expect(g.text()).toContain("non si fida di Ada");
      g.do({ type: "finish" });
      g.do({ type: "finish" });
      expect(g.ask).toMatchObject({ side: 0, unruly: true });
      expect(g.text()).not.toContain("non si fida di Ada");
    }
  });

  it("300 battles between built teams end, and nothing goes out of its limits", () => {
    let seed = 7;
    const rng = () => ((seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647);
    const ids = MOVES.map((m) => m.id);
    const types: SpeciesEntry["types"] = ["fuoco", "acqua", "normale", "roccia", "elettro", "erba"];
    const make = (id: string): MonInput => {
      const base = mon(id, "Prova", [types[Math.floor(rng() * types.length)]!], [2, 2, 2, 2, 2], {}, []);
      const s = { ...base.species, id, moves: ids.map((m) => [m, "iniziale"]) } as SpeciesEntry;
      return { ...base, species: s, pokemon: { ...buildPokemon(s, byId(MOVES), "standard", rng), rank: "standard", happiness: 2, loyalty: 2 }, ability: ABILITIES[Math.floor(rng() * ABILITIES.length)]!.id, held: rng() < 0.3 ? "baccarossa" : null };
    };
    let ended = 0;
    let told = 0;
    for (let n = 0; n < 300; n++) {
      const wild = n % 2 === 0;
      const e = Engine.start(wild ? "wild" : "trainer", [
        { name: "Ada", trainer: { name: "Ada", medicine: 3, athletics: 3 }, mons: [make("a1"), make("a2")], bag: [{ id: "ampolla", qty: 2, doses: 8 }, { id: "sveglino", qty: 1, doses: null }] },
        { name: "Bruno", trainer: wild ? null : { name: "Bruno", medicine: 2, athletics: 2 }, mons: wild ? [make("b1")] : [make("b1"), make("b2")] },
      ], book, settings, randomDice(rng));
      while (!e.b.over) {
        const a = e.b.ask!;
        const free = a.options.filter((o) => !("why" in o && o.why) && o.type !== "leave");
        let c: Choice | null = a.side === 0 ? ordered(e, a, ORDERS[Math.floor(rng() * ORDERS.length)]!) : null;
        if (!c && a.side === 0 && rng() < 0.5) {
          const o = free[Math.floor(rng() * free.length)]!;
          c = { ...o, target: o.type === "item" || o.type === "grab" ? o.targets[0] : undefined, qty: 2 } as Choice;
        }
        e.choose(a.side, c ?? decide(e, a, rng));
        // Whoever wants to see where the dice come from finds pieces that add up to them, and to the result.
        for (const x of e.events.splice(0)) if (x.calc) {
          const total = (list: { by: number }[]) => list.reduce((n, p) => n + p.by, 0);
          if (x.dice?.length) expect(total(x.calc.pool), x.text).toBe(x.dice.length);
          expect(total(x.calc.out), x.text).toBe(x.kind === "hit" ? (x.n ?? 0) : Number(/(\d+) success/.exec(x.text)?.[1]));
          told++;
        }
        for (const m of Object.values(e.b.mons)) if (m.hp < 0 || m.hp > m.max || m.will < 0 || m.acts > 5) throw new Error(JSON.stringify(m));
      }
      expect(e.b.round).toBeLessThanOrEqual(MAX_ROUNDS);
      ended++;
    }
    expect(ended).toBe(300);
    expect(told).toBeGreaterThan(3_000);
  });
});
