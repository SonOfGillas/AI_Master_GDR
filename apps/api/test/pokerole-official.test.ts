import { describe, expect, it } from "vitest";

import { Engine, makeBook, type Book, type Choice, type Dice, type MonInput, type Option } from "../src/games/pokerole/battle";
import type { MoveEntry, SpeciesEntry } from "../src/games/pokerole/data";
import { heldFx, itemText } from "../src/games/pokerole/effects";
import { machineLessons, PENSION, pensionOf } from "../src/games/pokerole/growth";
import { decide } from "../src/games/pokerole/opponent";
import type { Pokemon } from "../src/games/pokerole/rules";
import { PokeroleSettingsSchema } from "../src/games/pokerole/settings";

// What the rules of the League forbid and what comes of it, orders among many, blows on many, held items that come
// home (docs/PIANO_POKEROLE.md, 29). Invented creatures; the dice say what they are told.

const settings = PokeroleSettingsSchema.parse({});
const move = (id: string, over: Partial<MoveEntry> = {}): MoveEntry => ({
  id, name: id, type: "normale", category: "fisica", power: "2", accuracy: { text: "Forza + Rissa", traits: ["forza"], skills: ["rissa"] },
  damage: "Forza + 2", effect: "Bersaglio Singolo.", flavour: "", maneuver: false, page: 1, ...over,
});
const support = { category: "supporto", power: "-", damage: "-" };
const MOVES = [
  move("spallata"), move("onda", { effect: "Bersaglia Tutti gli Avversari a Portata." }),
  move("tossico", { ...support, effect: "Bersaglio Singolo. Avvelena il Bersaglio." }), move("vampa", { ...support, effect: "Bersaglio Singolo. Infliggi Bruciatura di 1° Grado al Bersaglio." }),
  move("giravolta", { ...support, effect: "Bersaglio Singolo. Confonde il Bersaglio." }), move("furto", { effect: "Bersaglio Singolo. L’Utilizzatore ruba lo Strumento tenuto dal Bersaglio." }),
];
const item = (id: string, over = {}) => ({ id, name: id, description: "", effect: null, price: 10, rarity: null, held: false, page: 1, ...over });
const ITEMS = [item("ampolla", { effect: "4 Unità" }), item("nastro", { held: true, effect: "Bello da vedere." })];
const byId = <T extends { id: string }>(xs: T[]) => Object.fromEntries(xs.map((x) => [x.id, x]));
const book: Book = makeBook({ species: {}, moves: byId(MOVES), abilities: {}, items: byId(ITEMS) } as never);

type Attr = [number, number, number, number, number];
const skills = { rissa: 2, incanalare: 2, evasione: 2, allerta: 2, contrasto: 2, atletica: 1 };
/** forza, destrezza, vitalità, speciale, percezione. */
const mon = (id: string, name: string, [f, d, v, s, p]: Attr, moves: string[], over: Partial<MonInput> = {}): MonInput => ({
  id, ability: null, held: null,
  pokemon: { nickname: "", rank: "principiante", nature: "calma", happiness: 2, loyalty: 2, attributes: {}, social: {}, skills, moves },
  species: { id: name.toLowerCase(), full_name: name, types: ["normale"], attributes: { forza: [f, 5], destrezza: [d, 5], vitalita: [v, 6], speciale: [s, 5], percezione: [p, 5] }, hp: 5, weight_kg: 10, portrait: null, sprite: null } as unknown as SpeciesEntry,
  ...over,
});

/** `good` of every ten dice succeed, at the start of the roll; what was rolled is kept. */
class Fixed implements Dice {
  rolls: number[] = [];
  constructor(public face = 5) {}
  dice(n: number) {
    this.rolls.push(n);
    return Array.from({ length: n }, () => this.face);
  }
  pick() {
    return 0;
  }
}
function fight(mine: MonInput[], theirs: MonInput[], o: { official?: boolean; wild?: boolean; slots?: number; foes?: number; bag?: { id: string; qty: number; doses: number | null }[]; money?: number } = {}) {
  const dice = new Fixed();
  let e = Engine.start(o.wild ? "wild" : "trainer", [
    { name: "Ada", slots: o.slots ?? 1, trainer: { name: "Ada", medicine: 3, athletics: 3 }, mons: mine, bag: o.bag },
    { name: "Bruno", slots: o.foes ?? 1, trainer: o.wild ? null : { name: "Bruno", medicine: 2, athletics: 2 }, mons: theirs },
  ], book, settings, dice, 0, o.official ? { arena: true, official: true, challenges: [], cover: 0 } : null);
  const f = {
    dice, get e() { return e; }, get ask() { return e.b.ask!; }, mon: (id: string) => e.b.mons[id]!,
    text: () => e.events.map((x) => x.text).join("\n"),
    option: <T extends Option["type"]>(type: T, m?: string) => e.b.ask!.options.find((x) => x.type === type && (!m || ("move" in x && x.move === m))) as Extract<Option, { type: T }> | undefined,
    do(c: Choice, face = 5) {
      dice.face = face;
      dice.rolls = [];
      e = new Engine(JSON.parse(JSON.stringify(e.b)), book, dice);
      e.choose(e.b.ask!.team, c);
      return f;
    },
    /** Everybody passes until it is this one's turn. */
    until(id: string, face = 1) {
      for (let i = 0; i < 40 && !(f.ask.kind === "act" && f.ask.mon === id); i++) f.do({ type: f.ask.kind === "act" ? "finish" : "take" }, face);
      return f;
    },
  };
  return f;
}
const A = (moves: string[], over?: Partial<MonInput>) => mon("a", "Brumotto", [3, 4, 3, 1, 2], moves, over);
const B = (moves: string[], over?: Partial<MonInput>) => mon("b", "Granchione", [2, 3, 5, 2, 3], moves, over);

describe("items to hold", () => {
  it("the scraps of a drawn column are not shown, and do not tie an item to one species", () => {
    const lens = { effect: "Solo Granchione", description: "Aggiunge 2 dadi al Tiro di Precisione delle proprie Mosse.", held: true };
    expect(itemText(lens)).toBe(lens.description);
    expect(heldFx(lens)).toEqual({ aim_dice: 2 });
    expect(itemText({ effect: "Raddoppia i premi in denaro.", description: "Porta fortuna.", held: true })).toBe("Porta fortuna. Raddoppia i premi in denaro.");
    expect(itemText({ effect: "4 Unità", description: "Cura.", held: false })).toBe("4 Unità");
  });
});

describe("official battles", () => {
  const bag = [{ id: "ampolla", qty: 3, doses: 12 }];
  it("the bag is there, marked: a warning, a fine, then out of the battle", () => {
    const f = fight([A(["spallata"], { hp: 2 })], [B(["spallata"])], { official: true, bag }).until("a");
    expect(f.option("item")).toMatchObject({ item: "ampolla", foul: expect.stringContaining("Lega") });
    f.do({ type: "item", item: "ampolla", target: "a", qty: 1 });
    expect(f.text()).toContain("ammonizione");
    expect(f.mon("a").hp).toBeGreaterThan(2);
    f.do({ type: "finish" }).until("a").do({ type: "item", item: "ampolla", target: "a", qty: 1 });
    expect(f.text()).toContain("5000 ₽");
    expect(f.e.b.over).toBeNull();
    f.do({ type: "finish" }).until("a").do({ type: "item", item: "ampolla", target: "a", qty: 1 });
    expect(f.e.b.over).toEqual({ winner: 1, why: "squalifica di Ada" });
    expect(f.e.b.teams[0]!.fouls).toHaveLength(3);
  });
  it("outside of them nothing is marked and nobody looks", () => {
    const f = fight([A(["spallata", "vampa"], { hp: 2 })], [B(["spallata"], { status: ["veleno"] })], { bag }).until("a");
    expect([f.option("item")?.foul, f.option("move", "vampa")?.foul]).toEqual([undefined, undefined]);
    f.do({ type: "item", item: "ampolla", target: "a", qty: 1 });
    expect(f.e.events.some((x) => x.kind === "foul")).toBe(false);
  });
  it("a second problem on the same Pokémon is marked and counts only once it is there; confusion is not one", () => {
    const f = fight([A(["vampa", "tossico", "giravolta"])], [B(["spallata"], { status: ["veleno"] })], { official: true }).until("a");
    expect(f.option("move", "vampa")?.foul).toContain("secondo problema");
    expect([f.option("move", "tossico")?.foul, f.option("move", "giravolta")?.foul]).toEqual([undefined, undefined]);
    // Missed: nothing has happened.
    f.do({ type: "move", move: "vampa" }, 1);
    expect(f.e.b.teams[0]!.fouls).toBeUndefined();
    f.until("a").do({ type: "finish" }).until("a").do({ type: "move", move: "vampa" });
    while (f.ask.kind !== "act") f.do({ type: "take" });
    expect(f.mon("b").status.bruciatura).toBeTruthy();
    expect(f.e.b.teams[0]!.fouls).toEqual([expect.stringContaining("Granchione")]);
  });
  it("whoever the server plays keeps to the rules", () => {
    const f = fight([A(["spallata"], { status: ["veleno"] })], [B(["vampa", "spallata"])], { official: true }).until("b");
    for (let i = 0; i < 20; i++) expect(decide(f.e, f.ask, () => i / 20)).not.toMatchObject({ move: "vampa" });
  });
  it("what was stolen goes home, what was used up does not", () => {
    for (const official of [true, false]) {
      const f = fight([A(["spallata"], { held: "nastro" })], [B(["furto"])], { official }).until("b");
      f.do({ type: "move", move: "furto" });
      while (f.ask.kind !== "act") f.do({ type: "take" });
      expect([f.mon("a").held, f.mon("b").held]).toEqual([null, "nastro"]);
      f.e.halt();
      expect(f.mon("a").held).toBe(official ? "nastro" : null);
    }
  });
});

describe("many in the field", () => {
  const four = ["a", "c", "d", "g"].map((id, i) => mon(id, `Fumo${i}`, [2, 5 - i, 3, 1, 1], ["spallata"]));
  it("with three or more each looks for its order: as many successes as they are, no action spent", () => {
    const f = fight(four, [B(["spallata"])], { wild: true, slots: 4 });
    expect(f.e.b.teams[0]!.active).toHaveLength(4);
    f.until("a");
    // One die never makes four successes.
    expect([f.ask.unruly, f.mon("a").acts, f.mon("a").heard]).toEqual([true, 0, expect.objectContaining({ lost: 4 })]);
  });
  it("one down no longer counts, and the pain takes away successes", () => {
    const strong = ["a", "c", "d"].map((id, i) => mon(id, `Fumo${i}`, [2, 5 - i, 4, 1, 3], ["spallata"], i ? {} : { hp: 1 }));
    const f = fight(strong, [B(["spallata"])], { wild: true, slots: 3 }).until("a");
    // Three dice, all good, less two for the pain.
    expect(f.ask.unruly).toBe(true);
    expect(f.until("c", 5).ask.unruly).toBeUndefined();
  });
  it("one roll to hit, one pool of damage: whoever has more defence takes less of the same dice", () => {
    const f = fight([A(["onda"])], [mon("b", "Granchione", [2, 1, 5, 2, 3], ["spallata"]), mon("b2", "Cenere", [2, 1, 2, 2, 3], ["spallata"])], { wild: true, foes: 2 }).until("a");
    f.do({ type: "move", move: "onda" });
    while (f.ask && f.ask.kind === "react") f.do({ type: "take" });
    const hits = f.e.events.filter((x) => x.kind === "hit" && x.n);
    const b = f.mon("b"), c = f.mon("b2");
    expect([b.max - b.hp, c.max - c.hp].every((n) => n > 0)).toBe(true);
    // Three points of defence are three dice, and every die succeeds.
    expect(hits.length).toBe(2);
    expect(hits.find((x) => x.mon === "b2")!.dice!.length - hits.find((x) => x.mon === "b")!.dice!.length).toBe(3);
  });
});

describe("what any body can do", () => {
  it("the scuffle is offered with the better attribute, and only to the player's", () => {
    const f = fight([A(["spallata"])], [B(["spallata"])]).until("a");
    expect(f.option("move", "~scontro")).toMatchObject({ dice: 6 });
    f.do({ type: "move", move: "~scontro" });
    while (f.ask.kind !== "act") f.do({ type: "take" });
    expect(f.mon("b").hp).toBeLessThan(f.mon("b").max);
    f.until("b");
    expect(f.option("move", "~scontro")).toBeUndefined();
  });
  it("the lines say how many HP are left, for a page that plays them one after the other", () => {
    const f = fight([A(["spallata"])], [B(["spallata"])]).until("a").do({ type: "move", move: "spallata" });
    while (f.ask.kind !== "act") f.do({ type: "take" });
    expect(f.e.events.find((x) => x.kind === "hit")).toMatchObject({ mon: "b", hp: f.mon("b").hp });
  });
});

describe("machines and the Pension", () => {
  const p = { rank: "principiante", training: 9, moves: ["spallata"], happiness: 2, loyalty: 2 } as unknown as Pokemon;
  it("a machine teaches nothing above the rank of who learns", () => {
    const s = { moves: [["onda", "esperto"], ["vampa", "iniziale"]] } as never;
    expect(machineLessons(p, s, "mt-x", ["spallata", "onda", "vampa", "furto"]).map((l) => [l.id, !!l.why])).toEqual([["onda", true], ["vampa", false], ["furto", false]]);
  });
  it("pays by the day, for the days the money allows; loyalty goes with the days alone", () => {
    const at = (days: number) => days * 1_440;
    const guest = { ...p, pension: { since: at(1), seen: at(1) } } as Pokemon;
    expect(pensionOf(guest, at(1) + 600, 9_999)).toMatchObject({ days: 0, cost: 0, points: 0, happiness: 0, loyalty: 0 });
    expect(pensionOf(guest, at(11), 99_999)).toEqual({ days: 10, paid: 10, cost: 10 * PENSION.price, points: 60, happiness: 3, loyalty: 2 });
    expect(pensionOf(guest, at(11), PENSION.price * 2 + 1)).toMatchObject({ paid: 2, cost: PENSION.price * 2, points: 12 });
    expect(pensionOf({ ...guest, pension: { since: at(1), seen: at(9) } } as Pokemon, at(11), 99_999).loyalty).toBe(0);
  });
});
