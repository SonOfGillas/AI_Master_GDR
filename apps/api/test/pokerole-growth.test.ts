import { wrongGoal } from "../src/games/pokerole/goals";
import { describe, expect, it } from "vitest";

import type { MoveEntry, SpeciesEntry } from "../src/games/pokerole/data";
import {
  drillChance, earlierForms, evolutionNote, evolutions, evolve, forget, freeMoves, gapOf, itemWords, learn, lessons, nextForms, raise, raiseTrainer, rankStep, readNeeds, retrain, trainerStep, trainTogether,
  type Circumstances,
} from "../src/games/pokerole/growth";
import { fillPoints, moveLimit, pointProblems, pokemonStats, type Pokemon, type Trainer } from "../src/games/pokerole/rules";
import { PokeroleSettingsSchema } from "../src/games/pokerole/settings";
import { advance, eightsIn, lightOf, momentOf, readHour, sayPassed, sayTime, startOf } from "../src/games/pokerole/time";

// How a Pokémon grows (docs/PIANO_POKEROLE.md, phase 6). Every creature, move and item here is invented.

const settings = PokeroleSettingsSchema.parse({});
const move = (id: string, over: Partial<MoveEntry> = {}): MoveEntry => ({
  id, name: id, type: "fuoco", category: "fisica", power: "2", accuracy: { text: "Forza + Rissa", traits: ["forza"], skills: ["rissa"] },
  damage: "Forza + 2", effect: "Bersaglio Singolo.", flavour: "", maneuver: false, page: 1, ...over,
});
const moves = Object.fromEntries(["graffio", "soffio", "finta", "brace", "ala", "nebbione", "incendio", "vampa", "canto"].map((id) => [id, move(id)]));
const base = (over: Partial<SpeciesEntry> = {}): SpeciesEntry => ({
  id: "brumotto", num: 1, name: "Brumotto", form: null, full_name: "Brumotto", region: "Prova", types: ["fuoco"],
  attributes: { forza: [2, 4], destrezza: [1, 3], vitalita: [2, 4], speciale: [2, 5], percezione: [1, 3] },
  hp: 3, rank: "iniziale", stage: "base", evolution_time: "medio", evolution_how: null, height_m: 0.4, weight_kg: 6, category: "Pokémon Nebbia",
  description: "", family: [1, 2, 3], abilities: ["passofelpato"], portrait: null, sprite: null, page: 9,
  moves: [["graffio", "iniziale"], ["soffio", "iniziale"], ["finta", "principiante"], ["brace", "principiante"], ["ala", "standard"], ["nebbione", "standard"], ["incendio", "avanzato"], ["vampa", "esperto"]], ...over,
});
const middle = base({ id: "brumone", num: 2, name: "Brumone", full_name: "Brumone", stage: "intermedio", hp: 4, attributes: { forza: [2, 5], destrezza: [2, 4], vitalita: [3, 5], speciale: [2, 6], percezione: [2, 4] }, moves: base().moves.filter(([id]) => id !== "soffio") });
const last = base({ id: "brumante", num: 3, name: "Brumante", full_name: "Brumante", stage: "finale", evolution_time: null, hp: 5 });
const line = [base(), middle, last];

const one = (over: Partial<Pokemon> = {}): Pokemon => ({
  species: "brumotto", nickname: "Fumo", nature: "allegra", rank: "principiante", attributes: { speciale: 1, percezione: 1 }, social: { grazia: 2 },
  skills: { incanalare: 2, rissa: 2, evasione: 2, contrasto: 2, allerta: 2 }, moves: ["graffio", "soffio", "finta"], hp: 5, will: 5, happiness: 2, loyalty: 2, training: 20, status: [], held: null, origin: "iniziale", ...over,
});
const at = (over: Partial<Circumstances> = {}): Circumstances => ({ items: {}, owned: [], moves, light: "giorno", settings, ...over });

describe("up a rank", () => {
  const spread = { attributes: { speciale: 2, percezione: 1, vitalita: 1 }, social: { grazia: 2, acume: 2 }, skills: { incanalare: 3, rissa: 3, evasione: 3, contrasto: 2, allerta: 3 } };

  it("costs training points, never goes past the trainer's rank", () => {
    expect(rankStep(one(), "standard")).toEqual({ to: "standard", cost: 15, why: null });
    expect(rankStep(one(), "principiante")!.why).toContain("allenatore");
    expect(rankStep(one({ training: 14 }), "campione")!.why).toBe("servono 15 Punti Allenamento, ne ha 14");
    expect(rankStep(one({ rank: "campione" }), "campione")).toBeNull();
  });

  it("adds the points of the new rank, takes none away, and fills the free places for moves", () => {
    const s = base();
    expect(freeMoves(one(), s, spread.attributes, "standard")).toEqual({ room: 2, from: ["brace", "ala", "nebbione"] });
    const next = raise(one({ hp: 3 }), s, "standard", spread, ["ala", "brace"], settings);
    expect(next).toMatchObject({ rank: "standard", training: 5, moves: ["graffio", "soffio", "finta", "ala", "brace"], attributes: spread.attributes });
    // Vitalità up by one: the two wounds it had are still two.
    expect(next.hp).toBe(4);
    expect(() => raise(one(), s, "standard", { ...spread, social: { grazia: 1, acume: 3 } }, ["ala", "brace"], settings)).toThrow("Grazia non può scendere");
    expect(() => raise(one(), s, "standard", { ...spread, attributes: { speciale: 2, percezione: 1 } }, ["ala", "brace"], settings)).toThrow("restano 1 punti");
    expect(() => raise(one(), s, "standard", spread, ["ala"], settings)).toThrow("può impararne 2 gratis");
    expect(() => raise(one(), s, "standard", spread, ["ala", "vampa"], settings)).toThrow("scegli tra quelle della sua lista");
    // The one learned past its limits is an ordinary one, now.
    expect(raise(one({ moves: ["graffio", "soffio", "finta", "ala"], beyond: "ala" }), s, "standard", spread, ["brace"], settings).beyond).toBeNull();
  });

  it("the server can give the points out by itself, on top of what is there", () => {
    for (let i = 0; i < 30; i++) {
      const p = one();
      const sp = fillPoints(p, base(), moves, "standard", Math.random);
      expect(pointProblems(sp, base(), "standard")).toEqual([]);
      expect(sp.attributes.speciale).toBeGreaterThanOrEqual(1);
      expect(sp.skills.rissa).toBeGreaterThanOrEqual(2);
    }
  });
});

describe("learning and forgetting", () => {
  const of = (p: Pokemon, s: SpeciesEntry, past: SpeciesEntry[] = []) => Object.fromEntries(lessons(p, s, past).map((l) => [l.id, l]));

  it("the further along it is, the more a move costs", () => {
    expect(of(one(), base())).toMatchObject({ brace: { source: "lista", cost: 2, why: null }, ala: { source: "limiti", cost: 5 }, incendio: { source: "limiti", cost: 10 } });
    expect(of(one({ rank: "standard" }), base())).toMatchObject({ brace: { cost: 1 }, ala: { source: "lista", cost: 2 } });
    expect(of(one({ rank: "standard" }), middle)).toMatchObject({ brace: { cost: 2 }, ala: { cost: 4 }, incendio: { cost: 15 } });
    expect(of(one({ rank: "standard" }), last)).toMatchObject({ brace: { cost: 3 }, ala: { cost: 6 }, incendio: { cost: 20 } });
    // Only its earlier form knew this one.
    expect(of(one({ species: "brumone", moves: ["graffio"] }), middle, [base()]).soffio).toEqual({ id: "soffio", source: "passato", rank: "iniziale", cost: 5, why: null });
    expect(of(one({ training: 1 }), base()).brace!.why).toBe("servono 2 Punti Allenamento, ne ha 1");
  });

  it("past its limits only with trust, and one move at a time", () => {
    expect(of(one(), base()).ala!.why).toContain("devono arrivare a 7: ora sono 4");
    const close = one({ happiness: 4, loyalty: 3 });
    const a = learn(close, base(), of(close, base()).ala!, null);
    expect(a).toMatchObject({ beyond: "ala", training: 15, moves: ["graffio", "soffio", "finta", "ala"] });
    const b = learn(a, base(), of(a, base()).incendio!, null);
    expect(b).toMatchObject({ beyond: "incendio", training: 5, moves: ["graffio", "soffio", "finta", "incendio"] });
  });

  it("at the limit it has to forget one; forgetting is free, but one stays", () => {
    const full = one({ moves: ["graffio", "soffio", "finta", "ala", "nebbione"] });
    expect(moveLimit(base(), full.attributes)).toBe(5);
    const brace = of(full, base()).brace!;
    expect(() => learn(full, base(), brace, null)).toThrow("scegli quale dimenticare");
    expect(learn(full, base(), brace, "ala").moves).toEqual(["graffio", "soffio", "finta", "nebbione", "brace"]);
    expect(forget(full, "ala").moves).toHaveLength(4);
    expect(() => forget(one({ moves: ["graffio"] }), "graffio")).toThrow("almeno una");
  });

  it("training again costs by rank, once nothing after an evolution", () => {
    const spread = { attributes: { speciale: 2 }, social: { classe: 2 }, skills: { incanalare: 2, rissa: 2, evasione: 2, contrasto: 2, allerta: 2 } };
    expect(retrain(one(), base(), spread, [], settings)).toMatchObject({ training: 10, attributes: { speciale: 2 }, social: { classe: 2 }, will: 4 });
    expect(retrain(one({ free_retrain: true }), base(), spread, [], settings)).toMatchObject({ training: 20, free_retrain: false });
    expect(() => retrain(one({ training: 9 }), base(), spread, [], settings)).toThrow("servono 10");
    // Less Percezione, fewer moves.
    const many = one({ moves: ["graffio", "soffio", "finta", "brace", "ala"] });
    expect(() => retrain(many, base(), spread, [], settings)).toThrow("deve dimenticarne 1");
    expect(retrain(many, base(), spread, ["ala"], settings).moves).toHaveLength(4);
  });
});

describe("evolution", () => {
  it("reads what the book asks", () => {
    expect(readNeeds("Felicità 4 & Luce Lunare")).toEqual([[{ kind: "bond", key: "happiness", n: 4 }], [{ kind: "light", at: "notte" }]]);
    expect(readNeeds("Pietranebbia/Scambio")).toEqual([[{ kind: "word", word: "Pietranebbia" }, { kind: "trade", held: false }]]);
    expect(readNeeds("Zanna di Notte")).toEqual([[{ kind: "word", word: "Zanna" }], [{ kind: "light", at: "notte" }]]);
    expect(readNeeds("Pietralba. Solo se Femmina")).toEqual([[{ kind: "word", word: "Pietralba" }], [{ kind: "choice", text: "solo se è femmina" }]]);
    expect(readNeeds("Massimizzando VIT")).toEqual([[{ kind: "peak", key: "vitalita" }]]);
    expect([evolutionNote(base()), evolutionNote(base({ evolution_time: null, evolution_how: "Lealtà 5" })), evolutionNote(base({ evolution_time: null, evolution_how: "Scambio" })), evolutionNote(last)]).toEqual(["", "", "si evolve con: scambio", ""]);
  });

  it("one step at a time, with training points", () => {
    expect(nextForms(base(), line, "").map((x) => x.id)).toEqual(["brumone"]);
    expect(nextForms(middle, line, "").map((x) => x.id)).toEqual(["brumante"]);
    expect(earlierForms(last, line).map((x) => x.id)).toEqual(["brumotto", "brumone"]);
    const [w] = evolutions(one(), base(), line, at());
    expect(w).toMatchObject({ ok: false, cost: 30, needs: [{ text: "30 Punti Allenamento", ok: false, hint: "ne ha 20" }] });
    const p = one({ training: 34, hp: 2, held: "ciondolo" });
    const way = evolutions(p, base(), line, at())[0]!;
    const { next, lost } = evolve(p, base(), way, moves, settings, Math.random);
    expect(next).toMatchObject({ species: "brumone", training: 4, free_retrain: true, past: ["brumotto"], held: "ciondolo", moves: p.moves });
    expect(lost).toEqual([]);
    expect(pointProblems(next, middle, "principiante")).toEqual([]);
    // Three wounds before, three after.
    expect(pokemonStats(next, middle, settings).hp - next.hp).toBe(3);
    expect(() => evolve(one(), base(), w!, moves, settings, Math.random)).toThrow("non può ancora evolversi: 30 Punti Allenamento");
  });

  it("by a stone, by feeling, by the hour, or by something that happens in the story", () => {
    const stone = base({ evolution_time: null, evolution_how: "Pietranebbia/Scambio", family: [1, 3] });
    const end = { ...last, family: [1, 3] };
    expect(itemWords(stone, [end])).toEqual(["Pietranebbia"]);
    const items = { Pietranebbia: { id: "pietranebbia", name: "Pietranebbia", price: 5000 } };
    const go = (p: Pokemon, over: Partial<Circumstances> = {}) => evolutions(p, stone, [stone, end], at({ items, ...over }))[0]!;
    expect(go(one())).toMatchObject({ ok: false, needs: [{ text: "Pietranebbia oppure uno scambio con un altro allenatore", ok: false }] });
    expect(go(one(), { owned: ["pietranebbia"] })).toMatchObject({ ok: true, uses: "pietranebbia", needs: [{ text: "Pietranebbia", hint: "è nella borsa" }] });
    expect(go(one({ evo_ready: true }))).toMatchObject({ ok: true, uses: null });
    const night = { ...base({ evolution_time: null, evolution_how: "Metodi differenti", family: [1] }) };
    const [dawn, dusk] = [{ ...end, id: "a", num: 4, family: [1, 4], evolution_how: "Felicità 4 & Luce Solare" }, { ...end, id: "b", num: 5, family: [1, 5], evolution_how: "Lealtà 5" }];
    const ways = evolutions(one({ happiness: 4 }), night, [night, dawn, dusk], at({ light: "giorno" }));
    expect(ways.map((w) => [w.species.id, w.ok])).toEqual([["a", true], ["b", false]]);
    expect(evolutions(one({ happiness: 4 }), night, [night, dawn, dusk], at({ light: "notte" }))[0]!.ok).toBe(false);
    // Carried while traded: it is used up.
    const swap = base({ evolution_time: null, evolution_how: "Scambio tenendo un oggetto", family: [1, 3] });
    const ready = one({ evo_ready: true, held: "ciondolo" });
    const w = evolutions(ready, swap, [swap, end], at())[0]!;
    expect([w.ok, w.uses]).toEqual([true, "ciondolo"]);
    expect(evolve(ready, swap, w, moves, settings, Math.random).next.held).toBeNull();
    expect(evolutions({ ...ready, held: null }, swap, [swap, end], at())[0]!.ok).toBe(false);
  });

  it("the forms of a region are for that region, and each branch asks for its own", () => {
    const galar = base({ id: "brumante-galar", num: 3, name: "Brumante", full_name: "Brumante (Galar)", form: "Galar", stage: "finale", evolution_time: null, family: [1, 3] });
    const x = base({ family: [1, 3] });
    const plain = { ...last, family: [1, 3] };
    expect(nextForms(x, [x, plain, galar], "Prova").map((y) => y.id)).toEqual(["brumante"]);
    expect(nextForms(x, [x, plain, galar], "galar").map((y) => y.id)).toEqual(["brumante", "brumante-galar"]);
    const own = { ...x, id: "brumotto-galar", form: "Galar" };
    expect(nextForms(own, [x, own, plain, galar], "Prova").map((y) => y.id)).toEqual(["brumante-galar"]);
    expect(nextForms(x, [x, own, plain, galar], "Galar").map((y) => y.id)).toEqual(["brumante"]);
    // Two middle forms, each with its own end.
    const [l, r] = ["Lumo", "Rumo"].map((name, i) => base({ id: name.toLowerCase(), num: 6 + i, name, full_name: name, stage: "intermedio", evolution_time: "rapido", family: [1, 6, 7, 8, 9] }));
    const [le, re] = ["Lumo", "Rumo"].map((how, i) => base({ id: `fine-${i}`, num: 8 + i, name: `Fine${i}`, full_name: `Fine${i}`, stage: "finale", evolution_time: null, evolution_how: how, family: [1, 6, 7, 8, 9] }));
    const all = [l!, r!, le!, re!];
    expect(evolutions(one(), l!, all, at())).toMatchObject([{ species: { id: "fine-0" }, cost: 10, ok: true, needs: [{ text: "10 Punti Allenamento" }] }]);
    expect(evolutions(one(), base({ evolution_how: "Non si evolve", evolution_time: null }), line, at())).toEqual([]);
  });
});

describe("training sessions", () => {
  const faces = (...xs: number[]) => () => ((xs.length > 1 ? xs.shift()! : xs[0]!) - 0.5) / 6;

  it("the task, tried twice at most, adds its difficulty to the trainer's roll", () => {
    // Two misses, then two hits; the trainer: two hits on three.
    const s = trainTogether([{ id: "a", dice: 2, minus: 0, gap: 0, difficulty: 2 }], 3, faces(1, 1, 5, 5, 6, 6, 1));
    expect(s).toEqual({ tries: [{ id: "a", difficulty: 2, rolls: [[1, 1], [5, 5]], ok: true, points: 4 }], coach: { rolled: [6, 6, 1], net: 2 } });
    expect(trainTogether([{ id: "a", dice: 2, minus: 0, gap: 0, difficulty: 2 }], 3, faces(1))).toMatchObject({ coach: null, tries: [{ ok: false, points: 0, rolls: [[1, 1], [1, 1]] }] });
    // Half, rounded down, for the one that hardly listens; pain takes successes away.
    expect(trainTogether([{ id: "a", dice: 3, minus: 0, gap: 1, difficulty: 3 }, { id: "b", dice: 3, minus: 1, gap: 0, difficulty: 3 }], 2, faces(6)).tries.map((t) => [t.ok, t.points])).toEqual([[true, 2], [false, 0]]);
    // Different exercises in the same session: one roll of the trainer's, and to each its own difficulty.
    expect(trainTogether([{ id: "a", dice: 3, minus: 0, gap: 0, difficulty: 1 }, { id: "b", dice: 3, minus: 0, gap: 0, difficulty: 3 }], 2, faces(6)).tries.map((t) => [t.difficulty, t.points])).toEqual([[1, 3], [3, 5]]);
    expect(drillChance({ dice: 1, minus: 0 }, 1)).toBeCloseTo(0.75);
  });

  it("one rank above listens at times, two never", () => {
    expect([gapOf("standard", "principiante"), gapOf("standard", "standard"), gapOf("standard", "avanzato"), gapOf("iniziale", "asso")]).toEqual([0, 0, 1, 2]);
  });
});

describe("the trainer", () => {
  const ada = (over: Partial<Trainer> = {}): Trainer => ({
    name: "Ada Ferri", idea: "Guardiana del faro", background: "", age: "adolescente", nature: "calma", attributes: { vitalita: 2, destrezza: 2 }, social: { classe: 2, acume: 2 },
    skills: { rissa: 2, lancio: 2, evasione: 2, natura: 2, empatia: 2 }, goals: ["uno", "due", "tre"], rank: "principiante", money: 0, hp: 5, will: 3, badges: [], goals_done: [0, 1, 2], ...over,
  });
  it("a goal from the story is another way up, and has the measure of the rank", () => {
    const t = ada({ goals: ["uno", "due", "tre", "Domare la tempesta"], story_goals: ["Domare la tempesta"], goals_done: [0, 1, 3] });
    expect(trainerStep(t)!.why).toBeNull();
    expect(trainerStep({ ...t, story_goals: [] })!.why).toBe("manca ancora un traguardo");
    const ask = (over: object, rank: "principiante" | "avanzato" = "avanzato", species: "principiante" | "avanzato" | "maestro" | null = null) =>
      wrongGoal({ chi: "Ada", traguardo: "Liberare il delta dai bracconieri", perche: "", genere: "", specie: "", rango: null, medaglie: 0, specie_viste: 0, ...over }, ada({ badges: ["a", "b", "c", "d", "e"], goals_refused: ["Vincere quattro medaglie"] }), rank, { seen: 12, species });
    expect(ask({})).toBeNull();
    expect(ask({ rango: "principiante" })).toContain("troppo poco");
    expect(ask({ rango: "maestro" })).toContain("troppo per");
    expect(ask({ genere: "cattura", specie: "Brumotto" }, "avanzato", "principiante")).toContain("troppo facile");
    expect(ask({ genere: "cattura", specie: "Brumotto" }, "principiante", "principiante")).toBeNull();
    expect(ask({ genere: "cattura", specie: "Brumotto" }, "avanzato", "maestro")).toContain("è troppo per");
    expect(ask({ medaglie: 5 })).toContain("ha già 5 medaglie");
    expect(ask({ medaglie: 8, traguardo: "Vincere otto medaglie" })).toBeNull();
    expect(ask({ medaglie: 8 }, "principiante")).toContain("non sono un traguardo");
    expect(ask({ specie_viste: 20 })).toContain("sono poche");
    expect(ask({ traguardo: "Vincere quattro medaglie vere" })).toContain("ha rifiutato");
  });

  it("goes up when every goal is reached, with new points and new goals", () => {
    expect(trainerStep(ada({ goals_done: [0] }))!.why).toBe("mancano ancora 2 traguardi");
    expect(trainerStep(ada({ goals: ["uno"], goals_done: [0] }))!.why).toContain("almeno 3");
    const spread = { attributes: { vitalita: 3, destrezza: 2, percezione: 1 }, social: { classe: 3, acume: 3 }, skills: { rissa: 3, lancio: 3, evasione: 3, natura: 3, empatia: 2 } };
    const next = raiseTrainer(ada(), spread, ["quattro", "cinque", "sei"], settings);
    expect(next).toMatchObject({ rank: "standard", goals: ["quattro", "cinque", "sei"], goals_done: [], past_goals: ["uno", "due", "tre"], hp: 6, will: 4 });
    expect(() => raiseTrainer(ada(), spread, ["quattro"], settings)).toThrow("almeno 3 traguardi nuovi");
    expect(() => raiseTrainer(ada(), { ...spread, attributes: { vitalita: 1, destrezza: 3, percezione: 2 } }, ["quattro", "cinque", "sei"], settings)).toThrow("Vitalità non può scendere");
  });
});

describe("the clock", () => {
  const at = (day: number, h: number, m = 0) => (day - 1) * 1440 + h * 60 + m;
  const go = (from: number, over: Partial<Parameters<typeof advance>[1]>) => sayTime(advance(from, { minuti: null, fino_a: "", ore: 0, ...over }));

  it("moves by minutes, or to the next time it is that hour", () => {
    expect(go(at(1, 9), {})).toBe("Giorno 1, ore 09:10");
    expect(go(at(1, 9), { minuti: 0 })).toBe("Giorno 1, ore 09:00");
    expect(go(at(1, 9), { ore: 3 })).toBe("Giorno 1, ore 12:00");
    expect(go(at(1, 21), { fino_a: "07:30" })).toBe("Giorno 2, ore 07:30");
    expect(go(at(1, 9), { fino_a: "ore 12" })).toBe("Giorno 1, ore 12:00");
    // Three days of travel, arriving at dusk; the hour wins over the length, near it.
    expect(go(at(1, 9), { fino_a: "18:00", minuti: 3 * 1440 })).toBe("Giorno 4, ore 18:00");
    // An hour just gone by, for a turn of five minutes: a slip, not a day.
    expect(go(at(1, 9, 20), { fino_a: "09:15", minuti: 5 })).toBe("Giorno 1, ore 09:25");
    expect(go(at(1, 9), { minuti: 99_999_999 })).toBe("Giorno 15, ore 09:00");
  });

  it("rest counts the hours that go by, not how long one turn was", () => {
    // A whole day heals three, whether it passes at once or by small steps.
    const day = Array.from({ length: 48 }, (_, i) => at(1, 9) + i * 30);
    expect(eightsIn(at(1, 9), at(2, 9))).toBe(3);
    expect(day.reduce((n, t) => n + eightsIn(t, t + 30), 0)).toBe(3);
    expect([eightsIn(at(2, 0, 45), at(2, 6, 30)), eightsIn(at(2, 6, 30), at(2, 8, 10)), eightsIn(at(1, 9), at(1, 9))]).toEqual([0, 1, 0]);
  });

  it("says it in words, and knows the light", () => {
    expect([readHour("7:30"), readHour("alle 18.05"), readHour("mattina"), readHour("25:00"), readHour("12:75")]).toEqual([450, 1085, null, null, null]);
    expect([sayPassed(0, 0), sayPassed(0, 1), sayPassed(0, 135), sayPassed(at(1, 21), at(2, 7)), sayPassed(at(1, 9), at(4, 9)), sayPassed(at(1, 23, 50), at(2, 0, 10))]).toEqual(["", "1 minuto dopo", "2 ore e 15 minuti dopo", "il giorno dopo", "3 giorni dopo", "20 minuti dopo"]);
    expect([4, 6, 9, 13, 18, 20, 23].map((h) => momentOf(at(3, h)))).toEqual(["notte", "alba", "mattina", "pomeriggio", "tramonto", "sera", "notte"]);
    expect([5, 12, 18, 21].map((h) => lightOf(at(2, h)))).toEqual(["notte", "giorno", "tramonto", "notte"]);
    // A story of before the clock.
    expect([sayTime(startOf("sera tardi", 24)), sayTime(startOf("")), sayTime(startOf("primo pomeriggio"))]).toEqual(["Giorno 2, ore 20:00", "Giorno 1, ore 09:00", "Giorno 1, ore 15:00"]);
  });
});
