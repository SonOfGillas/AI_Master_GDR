import { describe, expect, it } from "vitest";

import type { MoveEntry } from "../src/games/pokerole/data";
import { iconsOf, meaning } from "../src/games/pokerole/icons";
import { moveFx } from "../src/games/pokerole/effects";
import { movesNamed, outsideOf } from "../src/games/pokerole/outside";
import { boostOf, endLines, leaves, sceneOver, SCENE_HOURS, type Active } from "../src/games/pokerole/scenes";

// Moves out of a battle, scenes and drawings (docs/PIANO_POKEROLE.md, chapter 23). Every move here is invented.

const move = (effect: string, over: Partial<MoveEntry> = {}): MoveEntry => ({
  id: "prova", name: "Prova", type: "normale", category: "supporto", power: "-", accuracy: { text: "Grazia + Fascino", traits: ["grazia"], skills: ["fascino"] }, damage: "-", effect, flavour: "", maneuver: false, page: 1, ...over,
});
const active = (over: Partial<Active> = {}): Active => ({ id: "x", trainer: "ada", pokemon: "fumo", who: "Fumo", move: "Ruggito Lento", text: "", scene: 1, ends: null, stays: false, ...over });

describe("what a move is good for out of a battle", () => {
  it("strength given holds for the scene, on who has it", () => {
    expect(outsideOf(move("Su Sé Stesso. Aumenta di 2 la Forza dell’Utilizzatore."))).toMatchObject({ lasts: "scena", boosts: { forza: 2 }, on: "self", stays: false, will: false });
    expect(outsideOf(move("Bersaglia Un Alleato. Aumenta di 2 la Forza e lo Speciale del Bersaglio."))).toMatchObject({ boosts: { forza: 2, speciale: 2 }, on: "mate" });
  });
  it("healing, cures and what they cost", () => {
    expect(outsideOf(move("Su Sé Stesso. Cura Semplice. Se ha successo, spendi 1 Punto Volontà per attivare l’effetto."))).toMatchObject({ heal: 3, will: true, lasts: null, on: "self" });
    expect(outsideOf(move("Bersaglia l’Utilizzatore e gli Alleati a Tiro. Cura ogni Problema di Stato presente sui Bersagli."))).toMatchObject({ cure: "tutti", on: "all" });
  });
  it("the weather lasts a few minutes and does not go back in the Ball; sleep lasts hours", () => {
    expect(outsideOf(move("Bersaglia il Campo di Lotta. Attiva il Meteo Pioggia. Durata 4 Round."))).toMatchObject({ lasts: "breve", stays: true, on: "other", aimed: false });
    expect(outsideOf(move("Bersaglio Singolo. Addormenta il Bersaglio."))).toMatchObject({ lasts: "ore", minutes: 180, stays: true, aimed: true });
  });
  it("a blow does what its kind of force does; the book's own words come first", () => {
    const blow: Partial<MoveEntry> = { category: "fisica", power: "2", damage: "Forza + 2", type: "fuoco" };
    expect(outsideOf(move("Bersaglio Singolo.", blow))).toMatchObject({ lasts: null, on: "other" });
    expect(outsideOf(move("Bersaglio Singolo.", blow)).text).toContain("Accende");
    expect(outsideOf(move("Bersaglio Singolo. Fuori dalla Lotta, apre un passaggio nella sabbia.", blow)).text).toBe("Apre un passaggio nella sabbia.");
  });
  it("a move is recognised in the player's words, whole and not by halves", () => {
    const known = [{ id: "a", name: "Ruggito Lento" }, { id: "b", name: "Brace" }];
    expect(movesNamed("Fumo, usa ruggito lento sulla porta!", known)).toEqual(["a"]);
    expect(movesNamed("Lo stringo tra le braccia", known)).toEqual([]);
  });
});

describe("scenes", () => {
  const s = { n: 1, at: 600, area: "Porto Brezza" };
  it("one ends by place, by hours or because it is over", () => {
    expect(sceneOver(s, { area: "porto brezza", at: 700, cut: false })).toBeNull();
    expect(sceneOver(s, { area: "Bosco del crinale", at: 610, cut: false })).toBe("posto");
    // Another name for the area, on the same spot, is not a journey.
    expect(sceneOver({ ...s, place: "Ponte di legno, sul rio" }, { area: "Bosco del crinale", place: "Ponte di legno", at: 610, cut: false })).toBeNull();
    expect(sceneOver({ ...s, place: "Ponte di legno" }, { area: "Bosco del crinale", place: "Radura", at: 610, cut: false })).toBe("posto");
    expect(sceneOver(s, { area: "Porto Brezza", at: 600 + SCENE_HOURS * 60, cut: false })).toBe("ore");
    expect(sceneOver(s, { area: "", at: 610, cut: true })).toBe("situazione");
  });
  it("what stops is said once for each reason, by name", () => {
    expect(endLines([{ why: "posto", what: active() }, { why: "tempo", what: active({ move: "Pioggerella" }) }], ["la sorte tentata"], "posto")).toEqual([
      "La scena è finita: vi siete spostati altrove. Non valgono più: Ruggito Lento di Fumo, la sorte tentata.",
      "Finisce, perché il tempo è passato: Pioggerella di Fumo.",
    ]);
    expect(endLines([])).toEqual([]);
  });
  it("who goes back in the Ball loses what it had on, not what it did around", () => {
    const list = [active({ boosts: { forza: 2 }, on: ["fumo"] }), active({ id: "y", stays: true }), active({ id: "z", boosts: { forza: 1 }, on: ["fumo", "cenere"] })];
    const x = leaves(list, "fumo", "ball");
    expect(x.ended.map((e) => e.what.id)).toEqual(["x"]);
    expect(x.kept.map((a) => [a.id, a.on])).toEqual([["y", undefined], ["z", ["cenere"]]]);
  });
  it("points add up to three, on the right trait", () => {
    const list = [active({ boosts: { forza: 2 }, on: ["fumo"] }), active({ id: "y", move: "Muscoli", boosts: { forza: 2, precisione: 1 }, on: ["fumo"] })];
    expect(boostOf(list, "fumo", ["forza"])).toEqual({ by: 3, from: ["Ruggito Lento", "Muscoli"] });
    expect(boostOf(list, "fumo", ["forza", "destrezza"], true).by).toBe(4);
    expect(boostOf(list, "cenere", ["forza"]).by).toBe(0);
  });
});

describe("drawings", () => {
  it("each says what it means", () => {
    expect(meaning("io_forza_su_2")).toMatchObject({ name: "Forza +2" });
    expect(meaning("lui_difesa_speciale_giu_1")!.text).toContain("rossa");
    expect(meaning("stato_paralisi_2")!.name).toBe("Paralisi, 2 dadi");
    expect(meaning("precisione_3")!.name).toBe("Bassa Precisione 3");
    expect(meaning("inventata")).toBeNull();
  });
  it("the book's own come in its order; without them, those its text tells of", () => {
    const m = move("Bersaglio Singolo. Bassa Precisione 2. Danno Letale.");
    const fx = moveFx(m);
    expect(iconsOf({ ...m, fx, icons: ["singolo", "precisione_2", "boh", "letale"] }).map((k) => k.key)).toEqual(["singolo", "precisione_2", "letale"]);
    expect(iconsOf({ ...m, fx }).map((k) => k.key)).toContain("letale");
  });
});
