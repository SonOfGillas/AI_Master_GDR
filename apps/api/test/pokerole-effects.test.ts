import { describe, expect, it } from "vitest";

import { battleView } from "../src/games/pokerole/arena";
import { Engine, makeBook, type Book, type Choice, type FormEntry, type MonInput, type Option } from "../src/games/pokerole/battle";
import type { MoveEntry, SpeciesEntry } from "../src/games/pokerole/data";
import { keywords, moveFx, type Passive } from "../src/games/pokerole/effects";
import { decide } from "../src/games/pokerole/opponent";
import { PokeroleSettingsSchema } from "../src/games/pokerole/settings";

// The rarer moves, abilities and held items (docs/PIANO_POKEROLE.md, phase 8). Creatures are invented, and what
// they can do is written as the engine reads it, not in the rulebook's words.

const settings = PokeroleSettingsSchema.parse({});
const move = (id: string, over: Partial<MoveEntry> = {}): MoveEntry => ({
  id, name: id, type: "normale", category: "fisica", power: "2", accuracy: { text: "Forza + Rissa", traits: ["forza"], skills: ["rissa"] },
  damage: "Forza + 2", effect: "Bersaglio Singolo.", flavour: "", maneuver: false, page: 1, ...over,
});
const special = { category: "speciale", damage: "Speciale + 2", accuracy: { text: "Speciale + Incanalare", traits: ["speciale"], skills: ["incanalare"] } };
const support = { category: "supporto", power: "-", damage: "-", accuracy: { text: "Percezione + Allerta", traits: ["percezione"], skills: ["allerta"] } };
const MOVES = [
  move("spallata"), move("zolla", { type: "terra" }), move("brace", { type: "fuoco", ...special }), move("rugiada", { type: "acqua", ...special }), move("storta", { effect: "Bersaglio Singolo. Bassa Precisione 2." }),
  move("cupola", { ...special, effect: "Bersaglio Singolo. Mossa Caricata." }), move("acquazzone", { ...support, effect: "Bersaglia il Campo di Lotta. Attiva il Meteo Pioggia. Durata 4 Round." }),
  move("occhiata", { ...support, effect: "Bersaglio Singolo. Riduce di 1 la Difesa dei bersagli colpiti." }), move("passo-di-danza", { ...support, effect: "Su Sé Stesso. Aumenta di 1 la Forza dell’Utilizzatore." }),
  move("tuffo-lento", { effect: "Bersaglio Singolo. Reazione 1. Bassa Precisione 2. Tira 3 Dadi Opportunità per Paralizzare il Bersaglio." }),
];
type Attr = [number, number, number, number, number];
const one = (n: number): [number, number] => [n, Math.max(n, 5)];
const attrs = ([f, d, v, s, p]: Attr) => ({ forza: one(f), destrezza: one(d), vitalita: [v, 6] as [number, number], speciale: one(s), percezione: one(p) });
const PLAIN: Attr = [3, 3, 2, 3, 2];
function mon(id: string, name: string, moves: string[], over: Partial<MonInput> & { types?: SpeciesEntry["types"]; attr?: Attr; num?: number } = {}): MonInput {
  const { types = ["normale"], attr = PLAIN, num = 1, ...rest } = over;
  return {
    id, ability: null, held: null,
    pokemon: { nickname: "", rank: "principiante", nature: "calma", happiness: 2, loyalty: 2, attributes: {}, social: {}, skills: { rissa: 2, incanalare: 2, evasione: 2, allerta: 2, furtivita: 2 }, moves },
    species: { id: name.toLowerCase(), num, name, form: null, full_name: name, stage: "base", types, attributes: attrs(attr), hp: 5, weight_kg: 10, abilities: [], portrait: null, sprite: null } as unknown as SpeciesEntry,
    ...rest,
  };
}
const shape = (id: string, full_name: string, over: Partial<FormEntry> & { attr?: Attr } = {}): FormEntry => {
  const { attr = PLAIN, ...rest } = over;
  return { id, num: 1, name: full_name.split(" ")[0]!, form: null, full_name, types: ["normale"], attributes: attrs(attr), hp: 5, abilities: [], portrait: null, sprite: null, weight_kg: 10, stage: "base", ...rest } as unknown as FormEntry;
};

/** Every die shows the same face, which the test turns when it needs to. */
function fight(mine: MonInput[], theirs: MonInput[], o: { abilities?: Record<string, Passive>; items?: Record<string, Passive>; forms?: FormEntry[]; wild?: boolean; ambush?: boolean; face?: number; slots?: number } = {}) {
  const book: Book = makeBook({ species: {}, moves: Object.fromEntries(MOVES.map((m) => [m.id, m])), abilities: {}, items: {} } as never);
  for (const [id, fx] of Object.entries(o.abilities ?? {})) book.abilities[id] = { name: id, effect: "", fx };
  for (const [id, fx] of Object.entries(o.items ?? {})) book.items[id] = { name: id, effect: "", berry: false, fx, remedy: null };
  if (o.forms) book.forms = Object.fromEntries(o.forms.map((f) => [f.id, f]));
  const d = { face: o.face ?? 6, dice: (n: number) => Array.from({ length: n }, () => d.face), pick: () => 0 };
  let e = Engine.start(o.wild ? "wild" : "trainer", [
    { name: "Ada", trainer: { name: "Ada", medicine: 3, athletics: 3 }, mons: mine, ambush: o.ambush, slots: o.slots },
    { name: "Bruno", trainer: o.wild ? null : { name: "Bruno", medicine: 2, athletics: 2 }, mons: theirs, slots: o.slots },
  ], book, settings, d);
  const said = e.events.map((x) => x.text);
  const f = {
    d, said,
    get e() { return e; },
    get ask() { return e.b.ask!; },
    mon: (id: string) => e.b.mons[id]!,
    option: <T extends Option["type"]>(type: T) => e.b.ask!.options.find((x) => x.type === type) as Extract<Option, { type: T }> | undefined,
    do(c: Choice, face?: number) {
      if (face) d.face = face;
      e = new Engine(JSON.parse(JSON.stringify(e.b)), book, d);
      e.choose(e.b.ask!.team!, c);
      said.push(...e.events.map((x) => x.text));
      return f;
    },
    /** Everyone lets the round go by. */
    pass() {
      for (const round = e.b.round; !e.b.over && e.b.round === round;) f.do(e.b.ask!.kind === "send" ? { type: "switch", to: (f.option("switch") as { to: string }).to } : e.b.ask!.kind === "act" ? { type: "finish" } : { type: "take" });
      return f;
    },
    /** This one strikes, and nobody answers. */
    hit(who: string, m: string, face?: number) {
      while (e.b.ask!.mon !== who || e.b.ask!.kind !== "act") f.do(e.b.ask!.kind === "act" ? { type: "hold" } : { type: "take" });
      f.do({ type: "move", move: m }, face);
      while ((e.b.ask?.kind as string) === "react") f.do({ type: "take" });
      return f;
    },
  };
  return f;
}
const A = (moves: string[], over: Parameters<typeof mon>[3] = {}) => mon("a", "Brumotto", moves, over);
const B = (moves: string[] = ["spallata"], over: Parameters<typeof mon>[3] = {}) => mon("b", "Granchione", moves, { num: 9, ...over });

describe("other shapes", () => {
  it("one that changes when it is half beaten, at the end of the round, and goes home as it was", () => {
    const forms = [shape("brumotto", "Brumotto", { abilities: ["calma"] }), shape("brumotto-desto", "Brumotto (Desto)", { types: ["psico"], attr: [5, 1, 4, 5, 2], abilities: ["calma"] })];
    const f = fight([A(["spallata"], { ability: "calma" })], [B()], { abilities: { calma: { is: ["form"], form: { word: "desto", when: "half_end" } } }, forms });
    f.pass();
    expect(f.mon("a").species).toBe("Brumotto");
    f.mon("a").hp = 3;
    f.pass();
    expect(f.mon("a")).toMatchObject({ species: "Brumotto (Desto)", types: ["psico"] });
    expect(f.said.join("\n")).toContain("cambia forma");
    expect(f.mon("a").hp).toBeLessThanOrEqual(f.mon("a").max);
  });

  it("the page offers the change, it costs no action, and the turn goes on", () => {
    const f = fight([A(["spallata"], { ability: "tutto" })], [B()], { abilities: { tutto: { is: ["any_type"] } } });
    while (f.ask.mon !== "a") f.do({ type: "hold" });
    expect(f.option("form")!.modes.length).toBeGreaterThan(10);
    f.do({ type: "form", mode: "tipo:acqua" });
    expect(f.mon("a")).toMatchObject({ types: ["acqua"], acts: 0 });
    expect(f.ask).toMatchObject({ mon: "a", kind: "act" });
    expect(() => f.do({ type: "form", mode: "tipo:inventato" })).toThrow();
  });

  it("an illusion hides who it is from the others until it is struck", () => {
    const f = fight([A(["spallata"])], [B(["spallata"], { ability: "velo" }), mon("c", "Nebulone", ["spallata"], { num: 5, types: ["acqua"] })], { abilities: { velo: { is: ["disguise"] } } });
    expect(battleView(f.e, 0)).toMatchObject({ names: { b: expect.stringContaining("Nebulone") } });
    expect(JSON.stringify(battleView(f.e, 0).names.b)).not.toContain("Granchione");
    f.hit("a", "spallata");
    expect(f.mon("b").guise).toBeFalsy();
    expect(battleView(f.e, 0).names.b).toContain("Granchione");
  });
});

describe("weather nobody else can move", () => {
  it("stops the blows of its opposite, and leaves with who brought it", () => {
    const f = fight([A(["spallata"], { ability: "diluvio" }), mon("a2", "Nebulone", ["spallata"], { num: 5 })], [B(["brace", "acquazzone"])], { abilities: { diluvio: { enter: { weather: "temporale" } } } });
    expect(f.e.b.weather?.kind).toBe("temporale");
    f.hit("b", "acquazzone");
    expect(f.e.b.weather?.kind).toBe("temporale");
    f.pass();
    expect(() => f.hit("b", "brace")).toThrow(/non hanno effetto/);
    while (f.ask.mon !== "a" || f.ask.kind !== "act") f.do({ type: "hold" });
    f.do({ type: "switch", to: "a2", when: "now" });
    f.pass();
    expect(f.e.b.weather?.kind).not.toBe("temporale");
  });
});

describe("an ambush", () => {
  it("one action before all the others, which cannot be answered; otherwise nothing", () => {
    const f = fight([A(["spallata"], { attr: [3, 5, 2, 3, 2] })], [B()], { wild: true, ambush: true });
    expect(f.said.join("\n")).toContain("non se ne accorge");
    expect(f.ask).toMatchObject({ mon: "a", kind: "act" });
    f.do({ type: "move", move: "spallata" });
    expect(f.mon("b").hp).toBeLessThan(f.mon("b").max);
    expect(f.mon("b")).toMatchObject({ dodges: 0, reacted: 0 });
    // As alert as it is quiet: noticed.
    const g = fight([A(["spallata"], { attr: [3, 1, 2, 3, 2] })], [B()], { wild: true, ambush: true });
    expect(g.said.join("\n")).toContain("se ne accorge");
    expect(g.e.b.ambushed).toBeFalsy();
  });
});

describe("held items", () => {
  it("a scarf ties it to one move: stronger that one, weaker the others", () => {
    const f = fight([A(["spallata", "zolla", "brace"], { held: "fascia" })], [B([], { attr: [1, 1, 6, 1, 1] })], { items: { fascia: { choice: { category: "fisica", power: 3 } } } });
    f.hit("a", "spallata");
    expect(f.mon("a").choice).toBe("spallata");
    const eyes = f.mon("b").hp;
    f.mon("b").hp = f.mon("b").max;
    f.pass().hit("a", "zolla");
    expect(f.mon("a").choice).toBe("spallata");
    expect(f.mon("b").max - f.mon("b").hp).toBeLessThan(f.mon("b").max - eyes);
  });

  it("a balloon keeps the ground away, and bursts with the first blow", () => {
    const f = fight([A(["zolla", "spallata"])], [B([], { held: "bolla" })], { items: { bolla: { is: ["balloon"], immune: ["terra"] } } });
    f.hit("a", "zolla");
    expect(f.mon("b").hp).toBe(f.mon("b").max);
    f.hit("a", "spallata");
    expect(f.mon("b").held).toBeNull();
    const hp = f.mon("b").hp;
    f.pass().hit("a", "zolla");
    expect(f.mon("b").hp).toBeLessThan(hp);
  });

  it("a herb spares the wait of a charged move, once; another wipes away what was lowered", () => {
    const f = fight([A(["cupola"], { held: "erba" })], [B(["occhiata"], { held: "foglia" })], { items: { erba: { is: ["hastens"] }, foglia: { is: ["clears"] } } });
    f.hit("a", "cupola");
    expect(f.mon("a").held).toBeNull();
    expect(f.mon("b").hp).toBeLessThan(f.mon("b").max);
    const g = fight([A(["occhiata"])], [B([], { held: "foglia" })], { items: { foglia: { is: ["clears"] } } });
    g.hit("a", "occhiata");
    expect(g.mon("b")).toMatchObject({ held: null, down: {} });
  });

  it("one that works only for some, one that poisons its owner, one that sends the other away", () => {
    const strong: Passive = { boost: [{ stats: ["forza"], by: 2, always: true }], only: ["brumotto"] };
    const f = fight([A(["spallata"], { held: "osso" })], [B(["spallata"], { held: "osso" })], { items: { osso: strong } });
    expect([f.e.value(f.mon("a"), "forza"), f.e.value(f.mon("b"), "forza")]).toEqual([5, 3]);
    const g = fight([A(["spallata"], { held: "sfera" })], [B()], { items: { sfera: { ails: "veleno" } } });
    g.pass();
    expect(g.mon("a").status.veleno).toBeTruthy();
    const h = fight([A(["spallata"]), mon("a2", "Nebulone", ["spallata"])], [B(["spallata"], { held: "cartello", attr: [1, 1, 6, 1, 1] })], { items: { cartello: { is: ["expels"] } } });
    h.hit("a", "spallata");
    // Only one is left to send: nothing to ask.
    expect(h.e.b.teams[0]!.active).toEqual(["a2"]);
  });

  it("lenses make up for a poor aim, weights ask what to train", () => {
    const dice = (held: string | null) => {
      const f = fight([A(["storta"], { held })], [B()], { items: { lente: { low_less: 2 } } });
      while (f.ask.mon !== "a") f.do({ type: "hold" });
      return (f.option("move") as { minus: number }).minus;
    };
    expect(dice(null) - dice("lente")).toBe(2);
    const f = fight([A(["spallata"], { held: "pesi" })], [B()], { items: { pesi: { is: ["weights"], boost: [{ stats: ["destrezza"], by: -1, always: true }] } } });
    while (f.ask.mon !== "a") f.do({ type: "hold" });
    f.do({ type: "form", mode: "peso:speciale" });
    expect([f.e.value(f.mon("a"), "speciale"), f.e.value(f.mon("a"), "forza"), f.e.value(f.mon("a"), "destrezza")]).toEqual([5, 3, 2]);
    expect(f.option("form")).toBeUndefined();
  });
});

describe("who answers for them", () => {
  it("the game never stops on a change of shape: whoever chooses for them moves on", () => {
    const abilities: Record<string, Passive> = { tutto: { is: ["any_type"] } };
    let n = 7;
    const rng = () => (n = (n * 48271) % 2147483647) / 2147483647;
    for (let i = 0; i < 15; i++) {
      const f = fight([A(["spallata", "zolla", "brace"], { ability: "tutto" })], [B(["zolla", "rugiada", "storta"], { ability: "tutto" })], { abilities });
      let steps = 0;
      while (!f.e.b.over) {
        expect(++steps).toBeLessThan(600);
        f.do(decide(f.e, f.ask, rng), 1 + Math.floor(rng() * 6));
      }
    }
  });
});

describe("the keywords of a move", () => {
  it("each with its key, its name and what it means", () => {
    const of = (id: string) => { const m = MOVES.find((x) => x.id === id)!; return keywords({ category: m.category, fx: moveFx(m) }); };
    expect(of("spallata")).toEqual([]);
    expect(of("tuffo-lento").map((k) => k.key)).toEqual(["reazione_1", "precisione_2", "opportunita"]);
    expect(of("cupola").map((k) => k.name)).toEqual(["Mossa Caricata"]);
    expect(of("passo-di-danza").map((k) => k.key)).toContain("danza");
    for (const m of MOVES) for (const k of of(m.id)) expect(k.text.length).toBeGreaterThan(10);
  });
});
