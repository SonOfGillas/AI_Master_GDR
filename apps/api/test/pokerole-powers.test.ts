import { describe, expect, it } from "vitest";

import { Engine, makeBook, type Choice, type Dice, type Gear, type Mon, type MonInput, type Option } from "../src/games/pokerole/battle";
import type { MoveEntry, SpeciesEntry } from "../src/games/pokerole/data";
import { decide } from "../src/games/pokerole/opponent";
import { bondOf, GEAR, gearOf, MEGA_STONE, TERA_CRYSTAL } from "../src/games/pokerole/powers";
import { PokeroleSettingsSchema } from "../src/games/pokerole/settings";

// The advanced ways to fight (docs/PIANO_POKEROLE.md, chapter 13), with invented creatures and dice that are all alike.

const settings = PokeroleSettingsSchema.parse({});
const move = (id: string, over: Partial<MoveEntry> = {}): MoveEntry => ({
  id, name: id, type: "normale", category: "fisica", power: "2", accuracy: { text: "Forza + Rissa", traits: ["forza"], skills: ["rissa"] },
  damage: "Forza + 2", effect: "Bersaglio Singolo.", flavour: "", maneuver: false, page: 1, ...over,
});
const MOVES = [
  move("spallata"), move("fiammella", { type: "fuoco" }), move("sasso", { type: "roccia" }), move("zuffa", { type: "lotta" }), move("ghigliottina", { damage: "Danni pari ai PS rimasti", power: "-", effect: "Bersaglio Singolo. Il Bersaglio Tentenna." }),
  move("spavento", { effect: "Bersaglio Singolo. Il Bersaglio Tentenna." }), move("terascoppio"),
  move("guardia", { category: "supporto", power: "-", damage: "-", effect: "Su Sé Stesso. Aumenta di 1 la Difesa dell’Utilizzatore." }),
];
const one = (n: number): [number, number] => [n, Math.max(n, 5)];
const species = (id: string, name: string, types: string[], over: Partial<SpeciesEntry> = {}) => ({
  id, num: null, name, form: null, full_name: name, types, attributes: { forza: one(3), destrezza: one(2), vitalita: [2, 6], speciale: one(2), percezione: one(2) }, hp: 6, weight_kg: 10, portrait: null, sprite: null, abilities: [], stage: "finale", family: [], moves: [], ...over,
}) as unknown as SpeciesEntry;
const BRUM = species("brumotto", "Brumotto", ["normale"], { num: 9001 });
const MEGA = species("mega-brumotto", "Mega-Brumotto", ["normale", "drago"], { num: 9001, stage: "mega", hp: 9, attributes: { forza: [6, 10], destrezza: [4, 8], vitalita: [4, 8], speciale: [2, 5], percezione: [2, 5] } as never });
const GRAN = species("granchione", "Granchione", ["acqua"]);
const book = () => makeBook({ species: { brumotto: BRUM, "mega-brumotto": MEGA }, moves: Object.fromEntries(MOVES.map((m) => [m.id, m])), abilities: {}, items: GEAR } as never);

const mon = (id: string, s: SpeciesEntry, moves: string[], held: string | null = null, bond: [number, number] = [2, 2], over: Partial<MonInput> = {}): MonInput => ({
  id, ability: null, held, species: s,
  pokemon: { nickname: "", rank: "standard", nature: "calma", happiness: bond[0], loyalty: bond[1], attributes: {}, social: {}, skills: { rissa: 2, evasione: 2, allerta: 2, contrasto: 2 }, moves }, ...over,
});
/** Every die shows the same face. */
const always = (face: number): Dice => ({ dice: (n) => Array.from({ length: n }, () => face), pick: () => 0 });
const full = (): Gear => ({ mega: { left: 10, spent: 0 }, zeta: { free: true, will: 4 }, max: {}, tera: {} });

class Match {
  e: Engine;
  constructor(mine: MonInput[], theirs: MonInput[], o: { gear?: Gear; foe?: Gear; face?: number; arena?: boolean; slots?: number } = {}) {
    this.dice = always(o.face ?? 5);
    this.e = Engine.start("trainer", [
      { name: "Ada", trainer: { name: "Ada", medicine: 1, athletics: 1 }, mons: mine, gear: o.gear, slots: o.slots },
      { name: "Bruno", trainer: { name: "Bruno", medicine: 1, athletics: 1 }, mons: theirs, gear: o.foe, slots: o.slots },
    ], this.book, settings, this.dice, 0, { challenges: [], cover: 0, arena: o.arena ?? true });
  }
  private book = book();
  private dice: Dice;
  get ask() { return this.e.b.ask!; }
  /** The state goes through JSON and a fresh book, as it does between two requests. */
  do(c: Choice) {
    const before = this.e.b.ask!.team;
    this.e = new Engine(JSON.parse(JSON.stringify(this.e.b)), book(), this.dice);
    this.e.choose(before, c);
    return this;
  }
  /** Until it is this one's turn, the others let it be. */
  turn(id: string) {
    for (let i = 0; i < 60 && !this.e.b.over && !(this.ask.kind === "act" && this.ask.mon === id); i++) this.do({ type: this.ask.kind === "act" ? "finish" : "take" });
    return this;
  }
  /** Whatever is asked in answer is let through. */
  through() {
    for (let i = 0; i < 20 && !this.e.b.over && this.ask.kind !== "act"; i++) this.do({ type: "take" });
    return this;
  }
  mon(id: string): Mon { return this.e.b.mons[id]!; }
  modes() { return this.ask.options.flatMap((o) => (o.type === "form" ? o.modes.map((x) => x.id) : [])); }
  moves() { return this.ask.options.filter((o): o is Extract<Option, { type: "move" }> => o.type === "move"); }
  get text() { return this.e.events.map((x) => x.text).join(" "); }
}
const nextRound = (m: Match, id: string) => { const r = m.e.b.round; m.do({ type: "finish" }); return m.turn(id).e.b.round === r + 1; };

describe("the Mega evolution", () => {
  const start = (over: Partial<MonInput> = {}, gear = full()) => new Match([mon("a", BRUM, ["spallata"], MEGA_STONE, [3, 3], over), mon("a2", GRAN, ["spallata"])], [mon("b", GRAN, ["spallata"])], { gear }).turn("a");
  it("costs a charge and one point of Will, and makes it whole", () => {
    const m = start({ hp: 3, will: 2 });
    expect(m.modes()).toContain("mega:mega-brumotto");
    m.do({ type: "form", mode: "mega:mega-brumotto" });
    expect(m.mon("a")).toMatchObject({ species: "Mega-Brumotto", hp: m.mon("a").max, types: ["normale", "drago"], acts: 0 });
    expect(m.mon("a").max).toBeGreaterThan(9);
    expect(m.e.b.teams[0]!.gear!.mega).toEqual({ left: 9, spent: 1 });
    expect(m.modes()).not.toContain("mega:mega-brumotto");
  });
  it("takes a charge a round, and without any it is again what it was", () => {
    const m = start({ hp: 3, will: 2 }, { mega: { left: 2, spent: 0 } }).do({ type: "form", mode: "mega:mega-brumotto" });
    expect(nextRound(m, "a")).toBe(true);
    expect([m.e.b.teams[0]!.gear!.mega!.left, m.mon("a").species]).toEqual([0, "Mega-Brumotto"]);
    nextRound(m, "a");
    expect(m.mon("a")).toMatchObject({ species: "Brumotto", hp: 3, will: 1 });
  });
  it("leaves unconscious who falls while transformed", () => {
    const m = start().do({ type: "form", mode: "mega:mega-brumotto" });
    m.mon("a").hp = 1;
    m.do({ type: "finish" }).turn("b").do({ type: "move", move: "spallata" }).through();
    expect(m.mon("a").hp).toBe(0);
    m.e.halt();
    expect(m.mon("a")).toMatchObject({ species: "Brumotto", hp: 0 });
  });
  it("wants the stone, the key and someone who has finished growing", () => {
    expect(new Match([mon("a", BRUM, ["spallata"], MEGA_STONE)], [mon("b", GRAN, ["spallata"])]).turn("a").modes()).toEqual([]);
    expect(new Match([mon("a", BRUM, ["spallata"])], [mon("b", GRAN, ["spallata"])], { gear: full() }).turn("a").modes()).toEqual(["max:"]);
  });
});

describe("the crystals", () => {
  it("one gives a new type, and the first blow of it is the strongest", () => {
    const m = new Match([mon("a", BRUM, ["spallata", "fiammella"], TERA_CRYSTAL)], [mon("b", GRAN, ["spallata"])], { gear: full() }).turn("a");
    const before = m.moves().find((o) => o.move === "spallata")!.damage!;
    m.do({ type: "form", mode: "tera:normale" });
    expect(m.mon("a").types).toEqual(["normale"]);
    expect(m.moves().find((o) => o.move === "spallata")!.damage).toBe(before + 5);
    m.do({ type: "move", move: "spallata" }).through();
    expect(m.mon("a").tera!.first).toBe(false);
    expect(m.e.b.teams[0]!.gear!.tera!.used).toBe("a");
  });
  it("another type keeps the old gifts, and the burst takes the new one", () => {
    const m = new Match([mon("a", BRUM, ["spallata"], TERA_CRYSTAL)], [mon("b", GRAN, ["spallata"])], { gear: full() }).turn("a");
    const before = m.moves()[0]!.damage!;
    m.do({ type: "form", mode: "tera:fuoco" });
    expect(m.mon("a").types).toEqual(["fuoco"]);
    expect(m.moves()[0]!.damage).toBe(before + 3);
    expect(m.e.typeOf(m.mon("a"), m.e.book.moves.terascoppio!)).toBe("fuoco");
    // The stone stays where it is, and the type too, even when it goes back.
    expect(m.modes().some((x) => x.startsWith("tera:"))).toBe(false);
  });
  it("two crowns are always super effective against each other", () => {
    const m = new Match([mon("a", BRUM, ["spallata"], TERA_CRYSTAL)], [mon("b", GRAN, ["spallata"], TERA_CRYSTAL)], { gear: full(), foe: full() }).turn("a").do({ type: "form", mode: "tera:normale" });
    m.do({ type: "finish" }).turn("b").do({ type: "form", mode: "tera:spettro" });
    expect(m.e.against(m.mon("a"), m.mon("b"), m.e.book.moves.spallata!)).toBeGreaterThan(0);
  });
  it("another makes a Z-Move of one it knows, once", () => {
    const m = new Match([mon("a", BRUM, ["spallata", "fiammella"], "cristallo-z-fuoco", [2, 3])], [mon("b", GRAN, ["spallata"], null, [2, 2], { species: { ...GRAN, hp: 40 } as never })], { gear: full() }).turn("a");
    const z = m.moves().filter((o) => o.move.startsWith("~z:"));
    expect(z.map((o) => o.move)).toEqual(["~z:a:fiammella"]);
    // As strong as the bond: 2 + 3, and one more.
    expect(z[0]!.damage).toBe(m.moves().find((o) => o.move === "fiammella")!.damage! + 6);
    m.do({ type: "move", move: z[0]!.move });
    if (m.ask.kind === "react") expect(m.ask.options.some((o) => o.type === "dodge" || o.type === "clash")).toBe(false);
    m.through().turn("a");
    expect(m.e.b.teams[0]!.gear!.zeta!.used).toBe("a");
    expect(m.moves().some((o) => o.move.startsWith("~z:"))).toBe(false);
  });
  it("the second one of the day costs Will to both", () => {
    const two = (will: number) => new Match([mon("a", BRUM, ["fiammella"], "cristallo-z-fuoco", [2, 2], { will })], [mon("b", GRAN, ["spallata"])], { gear: { zeta: { free: false, will: 4 } } }).turn("a");
    expect(two(2).moves().filter((o) => o.move !== "~scontro")).toHaveLength(1);
    const m = two(3).do({ type: "move", move: "~z:a:fiammella" });
    expect(m.mon("a").will).toBe(0);
    expect(m.e.b.teams[0]!.gear!.zeta).toMatchObject({ will: 1, paid: 3 });
  });
});

describe("the Dynamax", () => {
  const start = (o: { arena?: boolean } = {}) => new Match([mon("a", BRUM, ["spallata", "zuffa", "guardia"]), mon("a2", GRAN, ["spallata"])], [mon("b", GRAN, ["spallata", "spavento"])], { gear: full(), ...o }).turn("a");
  it("only where there is room for it", () => {
    expect(start({ arena: false }).modes()).toEqual([]);
  });
  it("lasts three rounds, with other moves and more HP", () => {
    const m = start();
    const { hp, max } = m.mon("a");
    m.do({ type: "form", mode: "max:" });
    expect(m.mon("a")).toMatchObject({ hp: hp + 6, max: max + 6, moves: ["~max:spallata", "~max:zuffa", "~max:scudo:guardia"] });
    // It strikes first with what it has more: its own HP come after.
    m.do({ type: "finish" }).turn("b").do({ type: "move", move: "spavento" });
    expect(m.ask.options.some((o) => o.type === "dodge" || o.type === "clash")).toBe(false);
    m.through();
    expect(m.mon("a").status.tentennamento).toBeUndefined();
    for (let i = 0; i < 3; i++) nextRound(m.turn("a"), "a");
    expect(m.mon("a")).toMatchObject({ hp, max, moves: ["spallata", "zuffa", "guardia"] });
    expect(m.modes()).not.toContain("max:");
  });
  it("its blows raise its friends too, and cannot be got out of", () => {
    const m = start().do({ type: "form", mode: "max:" }).do({ type: "move", move: "~max:zuffa" });
    if (m.ask.kind === "react") expect(m.ask.options.some((o) => o.type === "dodge" || o.type === "clash")).toBe(false);
    m.through();
    expect(m.mon("a").up.forza).toBe(1);
  });
  it("stands before the others: whoever strikes, strikes it", () => {
    const m = new Match([mon("a", BRUM, ["spallata"]), mon("a2", GRAN, ["spallata"])], [mon("b", GRAN, ["spallata"]), mon("b2", GRAN, ["spallata"])], { gear: full(), slots: 2 }).turn("a").do({ type: "form", mode: "max:" });
    expect(m.e.candidates(m.mon("b"), m.e.book.moves.spallata!).map((x) => x.id)).toEqual(["a", "b2"]);
  });
});

describe("the bond", () => {
  const start = (bond: [number, number], o: { over?: Partial<MonInput>; mate?: [number, number]; face?: number } = {}) =>
    new Match([mon("a", BRUM, ["spallata"], null, bond, o.over), mon("a2", GRAN, ["spallata"], null, o.mate ?? [2, 2])], [mon("b", GRAN, ["spallata"])], { face: o.face }).turn("a");
  it("grows with Felicità and Lealtà", () => {
    expect([[2, 5], [3, 3], [4, 3], [4, 4], [5, 4], [5, 5]].map(([h, l]) => bondOf({ happiness: h!, loyalty: l! }))).toEqual([0, 1, 2, 3, 4, 5]);
    expect(start([4, 4]).modes()).toEqual(["legame:1", "legame:3", "legame:3:fiducia"]);
  });
  it("only one of a team reaches the top", () => {
    const m = start([4, 4], { mate: [4, 4] });
    expect([m.e.bond(m.mon("a")), m.e.bond(m.mon("a2"))]).toEqual([3, 2]);
  });
  it("not for one that does not listen", () => {
    expect(start([5, 5], { over: { gap: 1 } }).modes()).toEqual([]);
  });
  it("at the top it is as new, and stays on its feet until the round is over", () => {
    const m = start([5, 5], { over: { hp: 1, will: 1 } }).do({ type: "form", mode: "legame:5" });
    expect(m.mon("a").hp).toBe(m.mon("a").max);
    m.mon("a").hp = 1;
    m.do({ type: "finish" }).turn("b").do({ type: "move", move: "spallata" }).through();
    expect(m.mon("a").hp).toBe(1);
    expect(m.mon("a").stands).toBe(true);
    // The round goes on, and with it whoever refuses to fall.
    for (let i = 0; i < 9 && m.e.b.round === 1; i++) m.do({ type: m.ask.kind === "act" ? "finish" : "take" });
    expect(m.mon("a").hp).toBe(0);
  });
  it("each level once", () => {
    const m = start([3, 3]).do({ type: "form", mode: "legame:1" });
    expect(m.modes()).toEqual([]);
    m.do({ type: "move", move: "spallata" });
    expect(m.text).toContain("tiene il risultato migliore");
  });
});

describe("who uses them", () => {
  it("an opponent with a stone does not wait for its end", () => {
    const m = new Match([mon("a", GRAN, ["spallata"])], [mon("b", BRUM, ["spallata"], MEGA_STONE, [3, 3], { hp: 4 })], { foe: { mega: { left: 10, spent: 0 } } }).turn("b");
    expect(decide(m.e, m.ask, () => 0.5)).toEqual({ type: "form", mode: "mega:mega-brumotto" });
  });
  it("what has gone today is not there any more", () => {
    expect(gearOf(["pietrachiave", "cerchio-z", "bacca"], { will: 3, spent: { mega: 4, zeta: 1 } })).toEqual({ mega: { left: 6, spent: 0 }, zeta: { free: false, will: 3 } });
    expect(gearOf(["bacca"], { will: 3 })).toBeUndefined();
  });
});
