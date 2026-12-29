import { env, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";

import { newId } from "../src/auth";
import type { MatchDO } from "../src/do/match";
import { addCharacter, addNpc, currentId, identify, idsIn, learnName, loadPeople, mergePeople, undoPeople, whoIs, withoutIds, worldForModel, worldFromModel, type Person } from "../src/match/registry";

const VOLPE = "Ada “La Volpe” Ferri";
const npc = (id: string, name: string, ...aliases: string[]): Person => ({ id, kind: "npc", name, aliases });
const known = (id: string) => ({ is: "known", id });

describe("who is meant by a name", () => {
  const people = [npc("ada", VOLPE), npc("bruno", "Dottor Bruno Neri"), npc("ivo", "Padre Ivo Colli")];

  it("finds them however they are written", () => {
    for (const n of [VOLPE, "Ada Ferri", "ada ferri", 'Ada "la volpe" Ferri', "La Volpe", "«La Volpe»", "Ada", "Ferri", "Ada Maria Ferri", "Ada Ferri, la guardiana", "Ada Ferri (ferita)"]) expect(whoIs(people, n), n).toEqual(known("ada"));
    for (const n of ["Bruno Neri", "Dr. Neri", "il dottor Neri", "Signor Bruno Neri"]) expect(whoIs(people, n), n).toEqual(known("bruno"));
    expect(whoIs(people, "Padre Colli")).toEqual(known("ivo"));
  });

  it("does not take one for another", () => {
    // The pairs that the old comparisons mixed up.
    for (const n of ["Ada Neri", "Carla Neri", "Dottor Ferri Rossi", "Padre Anselmo", "Moglie di Bruno Neri", "Il fratello di Ada", "Dottore"]) expect(whoIs(people, n), n).toEqual({ is: "unknown" });
    expect(whoIs([npc("moglie", "Moglie di Bruno Neri")], "Bruno Neri")).toEqual({ is: "unknown" });
    expect(whoIs(people, "")).toEqual({ is: "unknown" });
  });

  it("takes a description only whole, and says so when it may be somebody who is here", () => {
    const seen = [npc("gate", "Pescatore con la barba rossa sul molo"), npc("taxi", "Tassista di Borgo Nero"), npc("watch", "sorvegliante_via_lunga"), npc("thin", "Donna alta magra"), npc("vito", "Vito, inserviente"), npc("rossi", "Agente Rossi"), npc("luca", "Maria de Luca")];
    for (const n of ["Pescatore con la barba rossa (fratello)", "Pescatore con la barba rossa", "Via Lunga", "Borgo Nero", "Donna bassa magra", "Tassista"]) expect(whoIs(seen, n), n).toEqual({ is: "unknown" });
    expect(whoIs(seen, "il pescatore con la barba rossa sul molo")).toEqual(known("gate"));
    expect(whoIs(seen, "Pescatore con la barba rossa", ["gate"])).toEqual({ is: "ambiguous", ids: ["gate"] });
    // Names, even with a trade or a small word beside.
    for (const [n, id] of [["Vito", "vito"], ["Rossi", "rossi"], ["De Luca", "luca"], ["Maria", "luca"]]) expect(whoIs(seen, n!), n).toEqual(known(id!));
    // A player's own name, written in small letters.
    expect(whoIs([{ id: "a", kind: "character", name: "ada ferri", aliases: [] }], "Ada")).toEqual(known("a"));
  });

  it("does not guess between two, unless only one is here", () => {
    const two = [npc("b", "Bruno Neri"), npc("c", "Carla Neri")];
    expect(whoIs(two, "Neri")).toEqual({ is: "ambiguous", ids: ["b", "c"] });
    expect(whoIs(two, "Neri", ["c"])).toEqual(known("c"));
    expect(whoIs(two, "Neri", ["b", "c"])).toEqual({ is: "ambiguous", ids: ["b", "c"] });
    expect(whoIs(two, "Carla Neri", ["b"])).toEqual(known("c"));
    expect(whoIs([npc("x", "Bruno Neri"), npc("y", "Bruno Neri")], "Bruno Neri")).toEqual({ is: "ambiguous", ids: ["x", "y"] });
  });

  it("keeps apart those told by a number", () => {
    const cult = [npc("c1", "Cultista 1"), npc("c2", "Cultista 2")];
    const here = ["c1", "c2"];
    expect(whoIs(cult, "Cultista 1", here)).toEqual(known("c1"));
    expect(whoIs(cult, "il cultista 2", here)).toEqual(known("c2"));
    expect(whoIs(cult, "Cultista 3", here)).toEqual({ is: "unknown" });
    expect(whoIs(cult, "Cultista", here)).toEqual({ is: "ambiguous", ids: here });
    expect(whoIs(cult, "Cultista", ["c1"])).toEqual({ is: "ambiguous", ids: ["c1"] });
    expect(whoIs([npc("m", "Mirto")], "Mirto 2", ["m"])).toEqual({ is: "unknown" });
  });

  it("takes a generic name only for who is here", () => {
    const some = [npc("i", "Uomo incappucciato"), npc("p", "Uomo del porto"), npc("u", "Un uomo")];
    expect(whoIs(some, "l'uomo incappucciato")).toEqual(known("i"));
    expect(whoIs(some, "L'uomo")).toEqual({ is: "unknown" });
    expect(whoIs(some, "L'uomo", ["u"])).toEqual(known("u"));
    expect(whoIs(some, "Uomo in nero", ["i", "p"])).toEqual({ is: "unknown" });
  });

  it("a fuller name is the one who is here, not one met long ago", () => {
    const one = [npc("n", "Dottor Neri")];
    expect(whoIs(one, "Bruno Neri")).toEqual({ is: "unknown" });
    expect(whoIs(one, "Bruno Neri", ["n"])).toEqual(known("n"));
    expect(whoIs(one, "Moglie di Neri", ["n"])).toEqual({ is: "unknown" });
  });

  it("an id written wrong is nobody, and a long name is not an id", () => {
    expect(whoIs(people, "ada")).toEqual(known("ada"));
    expect(whoIs(people, "npc_99")).toEqual({ is: "bad_id" });
    expect(whoIs(people, "x7Kp_2mQvB9a")).toEqual({ is: "bad_id" });
    for (const n of ["Massimiliano", "MASSIMILIANO", "Pier-Augusta"]) expect(whoIs(people, n), n).toEqual({ is: "unknown" });
    expect(whoIs([npc("m", "Angus MacAllistair")], "MacAllistair")).toEqual(known("m"));
    // Twelve random characters: all caught but the one in fifty thousand that is all small letters, like a name.
    expect(Array.from({ length: 500 }, newId).filter((id) => whoIs([], id).is !== "bad_id").length).toBeLessThan(4);
  });
});

describe("what goes to the model", () => {
  const people = [npc("npc_1", "Bruno Neri"), npc("npc_12", "Carla Neri"), { id: "x7Kp-2mQvB9a", kind: "character" as const, name: VOLPE, aliases: [] }];
  it("finds the ids in a text, and puts the names", () => {
    const text = '{"posizione.npc_12":"molo"} ID x7Kp-2mQvB9a, npc_1 e npc_3; scena s1';
    expect(idsIn(text, people).sort()).toEqual(["npc_1", "npc_12", "x7Kp-2mQvB9a"]);
    expect(withoutIds(text, people)).toBe(`{"posizione.Carla Neri":"molo"} ID ${VOLPE}, Bruno Neri e npc_3; scena s1`);
    expect(idsIn(withoutIds(text, people), people)).toEqual([]);
  });
});

describe("the world, for a model and back", () => {
  const A = "x7Kp-2mQvB9a", B = "k3Lm9_xQvB2c", C = "Zz3Lm9-QvB2c";
  const cast = [{ id: A, name: VOLPE }, { id: B, name: "Bruno Neri" }, { id: C, name: "Bruno Neri" }];
  const world = {
    [`condizioni.${A}`]: { chi: VOLPE, stato: "morente" }, [`ferita_grave.${B}`]: true, [`punti_magia.${C}`]: 9, "scena.luogo": "molo", "munizioni.bruno_neri": { arma: "revolver", colpi: 3 },
    "combattimento.stato": { round: 2, indice: 0, ordine: [{ nome: VOLPE, id: A, des: 60, tipo: "pg" }, { nome: "Cultista 1", des: 50, tipo: "nemico" }] },
    impegni: { [A]: { name: VOLPE, what: "leggere", where: "", until: "1923-10-13T12:00" } },
    attivita_in_sospeso: [{ asks: [{ id: A, name: VOLPE, what: "leggere", minutes: 90, where: "", yes: false }], others: [A], kept: [{ id: A, name: VOLPE, text: "Leggo", rolled: false, waits: "" }] }],
  };
  it("has names and no ids, and comes back as it was", () => {
    const seen = worldForModel(world, cast);
    expect(idsIn(JSON.stringify(seen), cast)).toEqual([]);
    expect(Object.keys(seen)).toEqual(["condizioni.ada_la_volpe_ferri", "ferita_grave.bruno_neri", "punti_magia.bruno_neri_2", "scena.luogo", "munizioni.bruno_neri", "combattimento.stato", "impegni", "attivita_in_sospeso"]);
    const back = Object.fromEntries(Object.entries(seen).map(([k, v]) => { const r = worldFromModel(k, v, cast); return [r.key, r.value]; }));
    expect(back).toEqual(world);
  });
  it("takes a key written another way, or with the id, and refuses nobody's", () => {
    for (const k of ["condizioni.Ada_Ferri", "condizioni.ada_ferri", "condizioni.ada", `condizioni.${A}`]) expect(worldFromModel(k, null, cast).key, k).toBe(`condizioni.${A}`);
    expect(() => worldFromModel("condizioni.x7Kp-2mQvB9b", null, cast)).toThrow("non trovato");
    expect(() => worldFromModel("condizioni.carla_ferri", null, cast)).toThrow("carla ferri");
    // Kept by name, for now: as they are.
    expect(worldFromModel("oggetti.ada_ferri", [], cast).key).toBe("oggetti.ada_ferri");
    expect(worldFromModel("condizioni", {}, cast).key).toBe("condizioni");
    // An enemy who has a player's name is not that player.
    expect(worldFromModel("combattimento.stato", { ordine: [{ nome: VOLPE, tipo: "nemico" }] }, cast).value).toEqual({ ordine: [{ nome: VOLPE, tipo: "nemico" }] });
  });
});

describe("the registry of a match", () => {
  const inMatch = (name: string, f: (sql: SqlStorage) => void) =>
    runInDurableObject(env.MATCH.get(env.MATCH.idFromName(name)), (_i: MatchDO, state) => f(state.storage.sql));

  it("keeps the id through a name learnt later, and undo takes the name back", () => inMatch("registry-1", (sql) => {
    const got = identify(sql, "Uomo incappucciato", 1) as { id: string };
    expect(got).toEqual({ id: "npc_1" });
    learnName(sql, got.id, "Bruno Neri", 2, { main: true });
    expect(loadPeople(sql)).toEqual([npc("npc_1", "Bruno Neri", "Uomo incappucciato")]);
    expect(identify(sql, "l'uomo incappucciato", 3)).toEqual(got);
    expect(identify(sql, "Neri", 3)).toEqual(got);
    undoPeople(sql, 2);
    expect(loadPeople(sql)).toEqual([npc("npc_1", "Uomo incappucciato")]);
    // Born in that turn: gone with it, later names too, and the number is not given to anybody else.
    learnName(sql, got.id, "Lo zoppo", null);
    undoPeople(sql, 1);
    expect(loadPeople(sql)).toEqual([]);
    expect(sql.exec("SELECT * FROM people_names").toArray()).toEqual([]);
    expect(identify(sql, "Carla Neri", 4)).toEqual({ id: "npc_2" });
  }));

  it("joins two who are one, and undo parts them", () => inMatch("registry-2", (sql) => {
    const a = addNpc(sql, "Uomo incappucciato", 1);
    const b = addNpc(sql, "Bruno Neri", 2);
    mergePeople(sql, a, b, 3);
    expect(loadPeople(sql)).toEqual([npc(b, "Bruno Neri", "Uomo incappucciato")]);
    expect(currentId(sql, a)).toBe(b);
    for (const n of ["Uomo incappucciato", a, b]) expect(identify(sql, n, 4)).toEqual({ id: b });
    // The other way round there is nothing left to do: no ring.
    mergePeople(sql, b, a, 4);
    // What is learnt of the old one is learnt of the one they are.
    learnName(sql, a, "Lo zoppo", 4);
    expect(loadPeople(sql)[0]!.aliases).toEqual(["Lo zoppo", "Uomo incappucciato"]);
    undoPeople(sql, 4);
    undoPeople(sql, 3);
    expect(loadPeople(sql)).toEqual([npc(a, "Uomo incappucciato"), npc(b, "Bruno Neri")]);
  }));

  it("a character keeps its id when the sheet changes the name, and never becomes somebody else", () => inMatch("registry-3", (sql) => {
    addCharacter(sql, "x7Kp-2mQvB9a", "Ada Ferri");
    addCharacter(sql, "x7Kp-2mQvB9a", "Ada Ferri");
    addCharacter(sql, "x7Kp-2mQvB9a", "Adele Ferri");
    expect(loadPeople(sql)).toEqual([{ id: "x7Kp-2mQvB9a", kind: "character", name: "Adele Ferri", aliases: ["Ada Ferri"] }]);
    expect(identify(sql, "Ada", 1)).toEqual({ id: "x7Kp-2mQvB9a" });
    const n = addNpc(sql, "Bruno Neri", 1);
    expect(() => mergePeople(sql, "x7Kp-2mQvB9a", n, 2)).toThrow("un personaggio");
    expect(() => mergePeople(sql, n, "npc_99", 2)).toThrow("sconosciuta");
    expect(() => learnName(sql, "npc_99", "Nessuno", 2)).toThrow("sconosciuta");
  }));

  it("in doubt writes nothing, and says why", () => inMatch("registry-4", (sql) => {
    addNpc(sql, "Bruno Neri", 1);
    const c = addNpc(sql, "Carla Neri", 1);
    expect(identify(sql, "Neri", 2)).toEqual({ doubt: "«Neri» può essere Bruno Neri o Carla Neri: scrivi il nome intero" });
    expect(identify(sql, "Neri", 2, [c])).toEqual({ id: c });
    expect(identify(sql, "x7Kp_2mQvB9a", 2)).toEqual({ doubt: "«x7Kp_2mQvB9a» non è il nome di nessuno: scrivi il nome" });
    expect(identify(sql, "  ", 2)).toEqual({ doubt: "manca il nome" });
    expect(loadPeople(sql)).toHaveLength(2);
  }));
});
