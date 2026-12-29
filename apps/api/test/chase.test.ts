import { describe, expect, it } from "vitest";
import { sameName } from "../src/match/combat";
import { resolveSlots } from "../src/match/combat";
import { digestFor, offPhase } from "../src/match/turn";
import { applySpeed, chaseOver, establish, moveParticipant, movementActions, renderChase, speedPending, startChase } from "../src/match/chase";

// The rulebook's own example, with invented names: Carla flees a farmer (pp. 132-134).
const base = () => startChase([
  { nome: "Carla Rossi", tipo: "pg", id: "c1", ruolo: "fugge", des: 55, mov_base: 6 },
  { nome: "Il contadino", tipo: "nemico", ruolo: "insegue", des: 50, mov_base: 7 },
], [{ nome: "aia" }, { nome: "sentiero", ostacolo: { tipo: "pericolo", descrizione: "fango", prova: "STR" } }, { nome: "staccionata", ostacolo: { tipo: "barriera", descrizione: "staccionata vecchia", prova: "Climb", pf: 5 } }, { nome: "campo" }, { nome: "bosco" }]);

describe("chases (rulebook chapter 7)", () => {
  it("the speed roll adjusts MOV: an extreme success +1, a failure -1", () => {
    let s = base();
    expect(speedPending(s).map((p) => p.nome)).toEqual(["Carla Rossi", "Il contadino"]);
    s = applySpeed(s, "Carla Rossi", "extreme");
    s = applySpeed(s, "Il contadino", "failure");
    expect(s.ordine.map((p) => p.mov)).toEqual([7, 6]);
    expect(speedPending(s)).toEqual([]);
  });

  it("faster than every pursuer: the fleeing escape and no chase is played", () => {
    let s = applySpeed(applySpeed(base(), "Carla Rossi", "extreme"), "Il contadino", "failure");
    const r = establish(s);
    expect(r.escaped).toBe(true);
    expect(chaseOver(r.state)).toBe("scappati");
  });

  it("otherwise it cuts to the chase: the pursuer two locations behind, actions from the MOV difference", () => {
    const s0 = applySpeed(applySpeed(base(), "Carla Rossi", "failure"), "Il contadino", "regular");
    const { state: s, escaped } = establish(s0);
    expect(escaped).toBe(false);
    expect(s.ordine.map((p) => [p.nome, p.posizione])).toEqual([["Carla Rossi", 2], ["Il contadino", 0]]);
    // Carla MOV 5, the farmer 7: 1 action and 3.
    expect(movementActions(s, "Carla Rossi")).toBe(1);
    expect(movementActions(s, "Il contadino")).toBe(3);
    // DEX order and who is waited for: the same code as a fight.
    expect(resolveSlots(s, null, (c) => false).waitingFor?.nome).toBe("Carla Rossi");
    const text = renderChase(s, [], { nome: "Carla Rossi" });
    expect(text).toContain("2. staccionata [Carla Rossi]");
    expect(text).toContain("0. aia [Il contadino]");
    expect(text).toContain("Poi tocca a Carla Rossi");
  });

  it("a lost hazard is paid next round; past the last location the fleeing escape", () => {
    let { state: s } = establish(applySpeed(applySpeed(base(), "Carla Rossi", "regular"), "Il contadino", "regular"));
    s = moveParticipant(s, "Il contadino", 1, 2); // slipped in the mud: 2 actions lost
    expect(movementActions(s, "Il contadino")).toBe(0);
    s = moveParticipant(s, "Carla Rossi", 3);
    expect(s.ordine.find((p) => p.nome === "Carla Rossi")!.fuori).toBe("scappato");
    expect(chaseOver(s)).toBe("scappati");
  });
});

describe("each phase its own rules (Riccardo, 20/12/2026)", () => {
  const digest = "Prove. Tira 1d100.\nCombattimento. Round in ordine di DES.\nFughe. Tiro di velocità.\nMagia. Punti magia.";
  it("the digest keeps the paragraphs of the phases in play", () => {
    expect(digestFor(digest, { combat: true, chase: false })).toBe("Prove. Tira 1d100.\nCombattimento. Round in ordine di DES.\nMagia. Punti magia.");
    expect(digestFor(digest, { combat: false, chase: true })).toBe("Prove. Tira 1d100.\nFughe. Tiro di velocità.\nMagia. Punti magia.");
    expect(digestFor(digest, { combat: false, chase: false })).toBe("Prove. Tira 1d100.\nMagia. Punti magia.");
  });
  it("a rules chunk of another phase, by its chapter", () => {
    expect(offPhase("7. Chases › Part 3: Movement › Hazards", { combat: true, chase: false })).toBe(true);
    expect(offPhase("6. Combat › The Combat Round", { combat: true, chase: false })).toBe(false);
    expect(offPhase("6. Combat › The Combat Round", { combat: false, chase: true })).toBe(true);
    // A spell about combat is in the grimoire, not in the combat chapter.
    expect(offPhase("12. Grimoire › Casting Time and Spells in Combat", { combat: false, chase: false })).toBe(false);
  });
});

describe("one name and another (combat.ts)", () => {
  it("a short name is the same person, a different number or surname is not", () => {
    for (const [a, b] of [["Ada", "Ada Ferri"], ["Ada Ferri", "Ada “La Volpe” Ferri"], ["Ada M. Ferri", "Ada Maria Ferri"], ["Silas (ferito)", "Silas"], ["Cultista", "Cultista 1"]]) expect([a, b, sameName(a!, b!), sameName(b!, a!)]).toEqual([a, b, true, true]);
    for (const [a, b] of [["Cultista 1", "Cultista 2"], ["Bruno Neri", "Bruno Volpe"], ["Dottor Conti", "Dottor Riva"], ["Il cane", "Il guardiano"], ["Cultista rosso 1", "Cultista nero 1"]]) expect([a, b, sameName(a!, b!), sameName(b!, a!)]).toEqual([a, b, false, false]);
  });
});
