import { describe, expect, it } from "vitest";

import { filePosition, positionIn, positionKey } from "../src/match/whereabouts";

const VOLPE = "Ada “La Volpe” Ferri";

describe("whose position it is", () => {
  const world = { "posizione.ada_ferri": { chi: VOLPE, luogo: "viale" }, "posizione.bruno_neri": { chi: "Bruno Neri", luogo: "stazione" }, "intorno.viale": [] };

  it("finds who has a nickname, however it was written", () => {
    expect(positionIn(world, VOLPE)).toBe("viale");
    expect(positionIn({ "posizione.ada_ferri": { luogo: "molo" } }, 'Ada "La Volpe" Ferri')).toBe("molo");
    expect(positionIn({ "posizione.padre_ivo_colli": { chi: "Padre Ivo Colli", luogo: "chiesa" } }, "Padre Colli")).toBe("chiesa");
    // Not somebody else with the same first name, or the same surname.
    expect(positionIn(world, "Ada Rossi")).toBe("");
    expect(positionIn(world, "Carla Neri")).toBe("");
  });

  it("writes each one under one key, and leaves nothing old behind", () => {
    const party = [VOLPE, "Bruno Neri"];
    expect(filePosition(world, "posizione.ada_ferri", { chi: "Ada Ferri", luogo: "molo" }, party)).toEqual({ key: positionKey(VOLPE), drop: ["posizione.ada_ferri"] });
    expect(filePosition(world, "posizione.ada_ferri", null, party)).toEqual({ key: positionKey(VOLPE), drop: ["posizione.ada_ferri"] });
    expect(filePosition(world, "posizione.bruno_neri", { chi: "Bruno Neri" }, party)).toEqual({ key: "posizione.bruno_neri", drop: [] });
    expect(filePosition(world, "posizione.mirta", { chi: "Mirta" }, party)).toEqual({ key: "posizione.mirta", drop: [] });
    expect(filePosition(world, "scena.luogo", "viale", party)).toEqual({ key: "scena.luogo", drop: [] });
  });
});
