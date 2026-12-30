import { describe, expect, it } from "vitest";

import { Engine, makeBook, modern, SCUFFLE, randomDice, type Battle, type Book, type Choice, type Dice, type MonInput, type Place, type TeamInput } from "../src/games/pokerole/battle";
import type { MoveEntry, SpeciesEntry } from "../src/games/pokerole/data";
import { moveFx } from "../src/games/pokerole/effects";
import { decide } from "../src/games/pokerole/opponent";
import { PokeroleSettingsSchema } from "../src/games/pokerole/settings";

// Battles with several in the field (docs/PIANO_POKEROLE.md, phase 7), with fixed dice and invented creatures.

const settings = PokeroleSettingsSchema.parse({});
const move = (id: string, effect: string, over: Partial<MoveEntry> = {}): MoveEntry => ({
  id, name: id, type: "normale", category: "fisica", power: "2", accuracy: { text: "Forza + Rissa", traits: ["forza"], skills: ["rissa"] }, damage: "Forza + 2", effect, flavour: "", maneuver: false, page: 1, ...over,
});
const support = { category: "supporto", power: "-", damage: "-", accuracy: { text: "Percezione + Allerta", traits: ["percezione"], skills: ["allerta"] } };
const MOVES = [
  move("spallata", "Bersaglio Singolo."), move("raffica", "Bersaglia Tutti gli Avversari a Portata."), move("scoppio", "Mossa ad Area."), move("sasso", "Bersaglio Singolo.", { type: "roccia" }),
  move("incoraggia", "Bersaglia Un Alleato. Aumenta di 2 la Forza del Bersaglio.", support), move("cura-amica", "Bersaglia Un Alleato. Cura Semplice.", support),
  move("coro-lieto", "Bersaglia l’Utilizzatore e gli Alleati a Tiro. Aumenta di 1 la Difesa.", support), move("ventata", "Bersaglio Singolo. Sostituzione dell’Avversario.", support),
];
const book: Book = makeBook({ species: {}, moves: Object.fromEntries(MOVES.map((m) => [m.id, m])), abilities: {}, items: {} } as never);

/** HP = 5 + vitalità; the higher the `quick`, the sooner it plays. */
function mon(id: string, name: string, moves: string[], o: { vit?: number; quick?: number; rank?: MonInput["pokemon"]["rank"]; types?: SpeciesEntry["types"]; hp?: number } = {}): MonInput {
  const one = (n: number): [number, number] => [n, Math.max(n, 5)];
  return {
    id, ability: null, held: null, ...(o.hp === undefined ? {} : { hp: o.hp }),
    pokemon: { nickname: "", rank: o.rank ?? "standard", nature: "calma", happiness: 2, loyalty: 2, attributes: {}, social: {}, skills: { rissa: 2, evasione: 2, contrasto: 2, allerta: o.quick ?? 0 }, moves },
    species: { id: name.toLowerCase(), full_name: name, types: o.types ?? ["normale"], attributes: { forza: one(2), destrezza: one(2), vitalita: [o.vit ?? 2, 6], speciale: one(2), percezione: one(2) }, hp: 5, weight_kg: 10, portrait: null, sprite: null } as unknown as SpeciesEntry,
  };
}
class Script implements Dice {
  rolls: number[][] = [];
  dice(n: number) {
    const r = this.rolls.shift();
    if (!r) throw new Error(`no dice left for a roll of ${n}`);
    if (r.length !== n) throw new Error(`a roll of ${n} dice, ${r.length} given`);
    return r;
  }
  pick() { return 0; }
}
const ones = (n: number, of: number) => [...Array.from({ length: n }, () => 5), ...Array.from({ length: of - n }, () => 1)];
const person = (name: string) => ({ name, medicine: 2, athletics: 3 });
const ada = (mons: MonInput[], slots = 1): TeamInput => ({ name: "Ada", trainer: person("Ada"), mons, slots });
const bruno = (mons: MonInput[]): TeamInput => ({ name: "Bruno", trainer: person("Bruno"), mons, side: 0 });
const wild = (mons: MonInput[]): TeamInput => ({ name: "branco", trainer: null, mons, slots: mons.length });

function fight(teams: TeamInput[], place: Place | null = null) {
  const dice = new Script();
  dice.rolls = teams.flatMap((t) => [...t.mons.slice(0, t.slots ?? 1), ...(t.inside ? [0] : [])]).map(() => [3]);
  let e = Engine.start("wild", teams, book, settings, dice, 0, place);
  return {
    get e() { return e; },
    get ask() { return e.b.ask!; },
    mon: (id: string) => e.b.mons[id]!,
    text: () => e.events.map((x) => x.text).join("\n"),
    do(c: Choice, ...rolls: number[][]) {
      dice.rolls = rolls;
      e = new Engine(JSON.parse(JSON.stringify(e.b)) as Battle, book, dice);
      e.choose(e.b.ask!.team, c);
      expect(dice.rolls, "dice left over").toEqual([]);
      return e;
    },
  };
}

describe("several in the field", () => {
  it("reads from the text who a move is for", () => {
    const of = (id: string) => { const { target, many, area } = moveFx(MOVES.find((m) => m.id === id)!); return [target, many, area]; };
    expect(["spallata", "raffica", "scoppio", "incoraggia", "coro-lieto"].map(of)).toEqual([["foe", null, false], ["foe", "foes", false], ["foe", null, true], ["ally", null, false], ["self", "party", false]]);
  });

  it("two trainers against a horde: each answers for its own, in order of initiative", () => {
    const f = fight([ada([mon("a", "Brumotto", ["spallata"], { quick: 4 })]), wild([mon("w1", "Granchione", ["spallata"]), mon("w2", "Nebulone", ["spallata"])]), bruno([mon("b", "Fumello", ["spallata"], { quick: 2 })])]);
    expect(f.e.order().map((m) => m.id)).toEqual(["a", "b", "w1", "w2"]);
    expect(f.ask).toMatchObject({ team: 0, mon: "a" });
    expect(() => f.e.choose(2, { type: "finish" })).toThrow("non tocca a te");
    f.do({ type: "finish" });
    expect(f.ask).toMatchObject({ team: 2, side: 0, mon: "b" });
    const o = f.ask.options.find((x) => x.type === "move");
    expect(o).toMatchObject({ max: 1, targets: [{ id: "w1" }, { id: "w2" }, { id: "a", ally: true }] });
    expect(() => f.e.choose(2, { type: "move", move: "spallata", at: ["b"] })).toThrow("bersaglio");
    expect(() => f.e.choose(2, { type: "move", move: "spallata", at: ["w1", "w2"] })).toThrow("al massimo 1");
    // 4 dice to hit; then whoever was aimed at, and nobody else, may react.
    f.do({ type: "move", move: "spallata", at: ["w2"] }, ones(2, 4));
    expect(f.ask).toMatchObject({ team: 1, kind: "react", mon: "w2" });
    f.do({ type: "take" }, ones(1, 3));
    expect([f.mon("w1").hp, f.mon("w2").hp]).toEqual([7, 6]);
  });

  it("one roll for everyone, and the damage dice go on from the best defended", () => {
    const f = fight([ada([mon("a", "Brumotto", ["raffica"], { quick: 4 })]), wild([mon("w1", "Granchione", ["spallata"], { vit: 1 }), mon("w2", "Nebulone", ["spallata"], { vit: 3 })])]);
    f.do({ type: "move", move: "raffica" }, ones(2, 4));
    expect(f.ask.mon).toBe("w1");
    f.do({ type: "take" });
    expect(f.ask.mon).toBe("w2");
    // 2 + 2 + 1 for the type: 2 dice against 3, then 2 more against 1, on top of the same two.
    f.do({ type: "take" }, [5, 1], [5, 5]);
    expect([f.mon("w2").hp, f.mon("w1").hp]).toEqual([8 - 1, 6 - 3]);
  });

  it("each target dodges or clashes for itself, and only the hardest clash comes back", () => {
    const f = fight([ada([mon("a", "Brumotto", ["raffica"], { quick: 4 })]), wild([mon("w1", "Granchione", ["spallata"]), mon("w2", "Nebulone", ["sasso"]), mon("w3", "Fumello", ["spallata"])])]);
    f.do({ type: "move", move: "raffica" }, ones(2, 4));
    f.do({ type: "clash", move: "spallata" }, ones(2, 4));
    f.do({ type: "clash", move: "sasso" }, ones(2, 4));
    f.do({ type: "dodge" }, ones(2, 4));
    // One for each clash to those who made it; to the attacker only one of the two.
    expect(["a", "w1", "w2", "w3"].map((id) => f.mon(id).hp)).toEqual([6, 6, 6, 7]);
  });

  it("an area move takes everyone, friends too, as far as the rank goes", () => {
    const go = (rank: "standard" | "principiante") => {
      const f = fight([ada([mon("a", "Brumotto", ["scoppio"], { quick: 4, rank }), mon("a2", "Fumello", ["spallata"])], 2), wild([mon("w1", "Granchione", ["spallata"]), mon("w2", "Nebulone", ["spallata"])])]);
      f.do({ type: "move", move: "scoppio" }, ones(1, 4));
      const asked: string[] = [];
      while (f.ask.kind === "react" && asked.length < 2 + Number(rank === "standard") - 1) { asked.push(f.ask.mon!); f.do({ type: "take" }); }
      return { f, asked };
    };
    const three = go("standard");
    three.f.do({ type: "take" }, ones(1, 3));
    expect(["a2", "w1", "w2"].map((id) => three.f.mon(id).hp)).toEqual([6, 6, 6]);
    const two = go("principiante");
    two.f.do({ type: "take" }, ones(1, 3));
    expect(["a2", "w1", "w2"].map((id) => two.f.mon(id).hp)).toEqual([7, 6, 6]);
  });

  it("moves for friends: one of them, or all together", () => {
    const f = fight([ada([mon("a", "Brumotto", ["incoraggia", "cura-amica", "coro-lieto"], { quick: 4 }), mon("a2", "Fumello", ["spallata"], { hp: 2 })], 2), wild([mon("w1", "Granchione", ["spallata"])])]);
    f.do({ type: "move", move: "incoraggia" }, ones(3, 6));
    expect([f.mon("a").up.forza, f.mon("a2").up.forza]).toEqual([undefined, 2]);
    const alone = fight([ada([mon("a", "Brumotto", ["incoraggia"], { quick: 4 })]), wild([mon("w1", "Granchione", ["spallata"])])]);
    expect(alone.ask.options[0]).toMatchObject({ move: "incoraggia", why: "serve un alleato in campo" });
  });

  it("one of the horde chased away or fallen leaves the others, and the battle goes on", () => {
    const f = fight([ada([mon("a", "Brumotto", ["ventata", "spallata"], { quick: 4 })]), wild([mon("w1", "Granchione", ["spallata"]), mon("w2", "Nebulone", ["spallata"], { hp: 1 })])]);
    f.do({ type: "move", move: "ventata", at: ["w1"] }, ones(2, 6));
    if (f.ask.kind === "react") f.do({ type: "take" });
    expect([f.e.b.over, f.mon("w1").gone, f.e.field(1).map((m) => m.id)]).toEqual([null, true, ["w2"]]);
  });

  it("a trainer who leaves does not end it for the companion", () => {
    const f = fight([ada([mon("a", "Brumotto", ["spallata"], { quick: 4 })]), wild([mon("w1", "Granchione", ["spallata"])]), bruno([mon("b", "Fumello", ["spallata"], { quick: 2 })])]);
    f.do({ type: "leave" });
    expect([f.e.b.over, f.ask.mon]).toEqual([null, "b"]);
    f.do({ type: "leave" });
    expect(f.e.b.over).toMatchObject({ winner: 1 });
  });

  it("giving up waits for the blow under way, and works on a companion's turn", () => {
    const f = fight([ada([mon("a", "Brumotto", ["spallata"], { quick: 4 })]), wild([mon("w1", "Granchione", ["spallata"])]), bruno([mon("b", "Fumello", ["spallata"], { quick: 2 })])]);
    f.e.giveUp(2);
    expect([f.e.b.over, f.ask.mon, f.e.field(0).map((m) => m.id)]).toEqual([null, "a", ["a"]]);
    f.do({ type: "move", move: "spallata", at: ["w1"] }, ones(4, 4));
    expect(f.ask.kind).toBe("react");
    expect(f.e.mayYield(0)).toContain("scambio di colpi");
    expect(() => f.e.giveUp(0)).toThrow();
    f.do({ type: "take" }, ones(0, 5));
    f.e.giveUp(0);
    expect(f.e.b.over).toMatchObject({ winner: 1, why: "Bruno e Ada si ritirano" });
  });

  it("opens a battle saved when there was one for each side", () => {
    const f = fight([ada([mon("a", "Brumotto", ["spallata"], { quick: 4 })]), wild([mon("w1", "Granchione", ["spallata"])])]);
    const now = JSON.parse(JSON.stringify(f.e.b)) as Battle;
    const { teams, ...rest } = now;
    const old = {
      ...rest, last: 0, sides: teams.map((t, i) => ({ ...now.sides[i]!, name: t.name, trainer: t.trainer, active: t.active[0], acts: 0, swaps: 0, moved: false, next: null, flee: false, bag: t.bag })),
      ask: { ...now.ask!, team: undefined }, mons: Object.fromEntries(Object.entries(now.mons).map(([id, { team: _t, ...m }]) => [id, m])),
    };
    const b = modern(JSON.parse(JSON.stringify(old)) as Battle);
    expect([b.teams.map((t) => t.active), b.last, b.ask!.team, b.mons.w1!.team]).toEqual([[["a"], ["w1"]], "a", 0, 1]);
    const dice = new Script();
    dice.rolls = [ones(0, 4)];
    const e = new Engine(b, book, dice);
    e.choose(0, { type: "move", move: "spallata" });
    expect(e.b.ask).toMatchObject({ team: 1, mon: "w1" });
  });

  it("two against a horde always comes to an end, whoever plays", () => {
    let seed = 7;
    const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 40; i++) {
      const pick = ["spallata", "raffica", "scoppio", "sasso", "incoraggia", "cura-amica", "coro-lieto", "ventata"];
      const some = () => [...pick].sort(() => rng() - 0.5).slice(0, 4).concat("spallata").filter((x, k, a) => a.indexOf(x) === k);
      const e = Engine.start("wild", [ada([mon("a", "Brumotto", some()), mon("a2", "Fumello", some())], 1 + (i % 2)), wild([1, 2, 3, 4].map((n) => mon(`w${n}`, "Granchione", some(), { hp: 4 }))), bruno([mon("b", "Nebulone", some())])], book, settings, randomDice(rng));
      for (let n = 0; e.b.ask; n++) {
        expect(n).toBeLessThan(5_000);
        const m = e.b.mons[e.b.ask.mon ?? ""];
        if (m) expect(m.hp > 0 && !m.gone).toBe(true);
        e.choose(e.b.ask.team, decide(e, e.b.ask, rng));
      }
      expect(e.b.over).toBeTruthy();
    }
  });
});

const BODY = { rank: "standard" as const, nature: "calma", hp: 6, max: 6, initiative: 9, defense: 2, special_defense: 2, evasion: 4, attributes: { forza: 2, destrezza: 2, vitalita: 2, percezione: 2 }, social: {}, skills: { rissa: 2, allerta: 2 } };
const inside = (mons: MonInput[]): TeamInput => ({ name: "Ada", trainer: { ...person("Ada"), body: BODY } as TeamInput["trainer"], mons, inside: true });

describe("the trainer in the field, cover and places", () => {
  it("the trainer acts, finds cover and walks out again; the orders cost the same actions", () => {
    const f = fight([inside([mon("a", "Brumotto", ["spallata"], { quick: 1 })]), wild([mon("w1", "Granchione", ["spallata"])])]);
    expect(f.ask).toMatchObject({ team: 0, mon: "trainer0" });
    expect(f.ask.options.map((o) => o.type)).toEqual(expect.arrayContaining(["move", "search", "help", "guard", "step"]));
    expect(f.ask.options.find((o) => o.type === "move")).toMatchObject({ move: SCUFFLE });
    const spent = () => f.mon("trainer0").acts;
    f.do({ type: "search" }, ones(1, 4));
    expect([f.mon("trainer0").spotted, spent()]).toEqual([true, 1]);
    // The turn goes round: those who come later act, then it is theirs again.
    for (let i = 0; f.ask.mon !== "a" && i < 6; i++) f.do({ type: "finish" });
    expect(f.ask.mon).toBe("a");
    const before = spent();
    f.do({ type: "move", move: "spallata", at: ["w1"] }, ones(0, 4));
    expect(spent()).toBe(before + 1);
  });

  it("a trainer who faints is out with the team, and the companion goes on", () => {
    const f = fight([inside([mon("a", "Brumotto", ["spallata"])]), wild([mon("w1", "Granchione", ["spallata"], { quick: 1 })]), bruno([mon("b", "Fumello", ["spallata"])])]);
    f.mon("trainer0").hp = 1;
    f.do({ type: "finish" });
    while (f.ask.mon !== "w1") f.do({ type: "finish" });
    f.do({ type: "move", move: "spallata", at: ["trainer0"] }, ones(4, 4));
    const e = f.e;
    (e as unknown as { dice: Dice }).dice = { dice: (n) => ones(n, n), pick: () => 0 };
    for (let i = 0; e.b.ask && e.mon("trainer0").hp > 0 && i < 5; i++) e.choose(e.b.ask.team, { type: "take" });
    expect([e.mon("trainer0").hp, !!e.b.teams[0]!.gone, e.b.over]).toEqual([0, true, null]);
    expect(e.field(0).map((m) => m.id)).toEqual(["b"]);
  });

  it("one helps, or stands in front of, a friend", () => {
    const loyal = mon("a", "Brumotto", ["spallata"], { quick: 4 });
    loyal.pokemon.loyalty = 3;
    const start = () => fight([ada([loyal]), wild([mon("w1", "Granchione", ["spallata"])]), bruno([mon("b", "Fumello", ["spallata"], { quick: 2 })])]);
    const f = start();
    const help = f.ask.options.find((o) => o.type === "help") as { dice: number };
    f.do({ type: "help", target: "b" }, [6, 6, ...ones(0, help.dice - 2)]);
    expect(f.mon("b").helped).toBe(2);
    const plain = start();
    plain.do({ type: "finish" });
    expect([f.ask.mon, plain.ask.mon]).toEqual(["b", "b"]);
    const hit = (x: typeof f) => (x.ask.options.find((o) => o.type === "move") as { dice: number }).dice;
    expect(hit(f) - hit(plain)).toBe(2);

    const g = start();
    const guard = g.ask.options.find((o) => o.type === "guard") as { dice: number };
    g.do({ type: "guard", target: "b" }, ones(guard.dice, guard.dice));
    expect(g.mon("b").guard).toBe("a");
    g.do({ type: "finish" });
    expect(g.ask.mon).toBe("w1");
    g.do({ type: "move", move: "spallata", at: ["b"] }, ones(4, 4));
    expect(g.ask).toMatchObject({ kind: "react", mon: "a" });
  });

  it("cover takes the edge off three blows, then it is gone", () => {
    const f = fight([ada([mon("a", "Brumotto", ["spallata"], { quick: 4 })]), wild([mon("w1", "Granchione", ["spallata"])])], { challenges: [], cover: 2 });
    f.do({ type: "hide" });
    expect(f.mon("a").cover).toEqual({ level: 2, hp: 3 });
    f.do({ type: "move", move: "spallata", at: ["a"] }, ones(2, 4));
    // 2 + 2 + 1 against 2 + 2: one die instead of three.
    f.do({ type: "take" }, [5]);
    expect([f.mon("a").hp, f.mon("a").cover]).toEqual([6, { level: 2, hp: 2 }]);
  });

  it("the place has its say: no dodging among the flowers, nobody leaves the mud, one spring for all", () => {
    const at = (c: Place["challenges"]) => fight([ada([mon("a", "Brumotto", ["spallata"], { quick: 4, hp: 6 })]), wild([mon("w1", "Granchione", ["spallata"])])], { challenges: c, cover: 0 });
    const flowers = at(["fiori"]);
    flowers.do({ type: "move", move: "spallata", at: ["w1"] }, ones(2, 4));
    expect(flowers.ask.options.map((o) => o.type)).not.toContain("dodge");
    expect(at(["fango"]).ask.options.find((o) => o.type === "flee")).toMatchObject({ why: expect.any(String) });
    const spring = at(["sorgente"]);
    spring.do({ type: "spring" });
    expect(spring.mon("a").hp).toBe(7);
    expect(spring.ask.options.map((o) => o.type)).not.toContain("spring");
    const fog = at(["nebbia"]).ask.options.find((o) => o.type === "move") as { minus: number };
    expect(fog.minus).toBe(1);
  });

  it("names: two of a kind are told apart, and whose they are", () => {
    const f = fight([ada([mon("a", "Fumello", ["spallata"], { quick: 4 })]), wild([mon("w1", "Granchione", ["spallata"]), mon("w2", "Granchione", ["spallata"])]), bruno([mon("b", "Fumello", ["spallata"])])]);
    expect(new Set(["a", "b", "w1", "w2"].map((id) => f.mon(id).name)).size).toBe(4);
  });
});

describe("companions who do not wait for each other (chapter 26)", () => {
  const four = () => fight([ada([mon("a", "Brumotto", ["spallata"], { quick: 9 })]), wild([mon("w", "Granchione", ["spallata"], { quick: 4 })]), bruno([mon("b", "Fumello", ["spallata", "raffica"], { quick: 8 })]), { ...bruno([mon("c", "Cenerino", ["spallata"], { quick: 1 })]), name: "Carla" }]);

  it("one next in line may play first, is passed over once, and the other still has its turn", () => {
    const f = four();
    expect([f.ask.mon, f.e.beside().map((m) => m.id)]).toEqual(["a", ["b"]]);
    expect(() => f.e.overtake("c")).toThrow("non può agire adesso");
    f.e.overtake("b");
    expect(f.ask.mon).toBe("b");
    f.do({ type: "finish" });
    expect([f.ask.mon, f.e.beside().map((m) => m.id)]).toEqual(["a", []]);
    // Then it is the wild one's, not Bruno's again.
    f.do({ type: "finish" });
    expect(f.ask.mon).toBe("w");
  });

  it("what one could choose later is asked of a copy: costs go up, a move already in is out", () => {
    const f = four();
    const before = JSON.stringify(f.e.b);
    const first = f.e.foresee("c")!;
    expect(first.options.find((o) => o.type === "move")).toMatchObject({ move: "spallata", need: 1 });
    const then = f.e.foresee("b", [{ type: "move", move: "spallata" }])!.options.filter((o) => o.type === "move") as { move: string; need: number; why?: string }[];
    expect(then.map((o) => [o.move, o.need, !!o.why])).toEqual([["spallata", 2, true], ["raffica", 2, false], ["~scontro", 2, false]]);
    expect(JSON.stringify(f.e.b)).toBe(before);
    f.mon("c").status.sonno = { n: 1, got: 0 };
    expect(f.e.foresee("c")).toBeNull();
  });

  it("one alone against many: more HP, and actions that cost it nothing", () => {
    const f = fight([ada([mon("a", "Brumotto", ["spallata"], { quick: 1 })]), wild([{ ...mon("w", "Granchione", ["spallata"], { quick: 9 }), bulk: 3, boss: 1 }])]);
    expect([f.mon("w").max, f.mon("a").max]).toEqual([21, 7]);
    f.mon("w").acts = 1;
    f.do({ type: "hold" });
    f.do({ type: "finish" });
    expect([f.ask.mon, f.mon("w").boss, f.mon("w").acts]).toEqual(["w", { extra: 1, left: 0 }, 0]);
  });
});
