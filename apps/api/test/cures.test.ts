import { describe, expect, it } from "vitest";
import { cureSkill, isRescue, patientOf, type Patient } from "../src/match/cures";

const p = (name: string, dying = false, wounded = dying): Patient => ({ name, dying, wounded });

describe("who is treated by a First Aid roll without `cure`", () => {
  it("knows the two skills, in either language, and nothing else", () => {
    expect(cureSkill("First Aid")).toBe("First Aid");
    expect(cureSkill("Pronto Soccorso (base 30)")).toBe("First Aid");
    expect(cureSkill("Medicina")).toBe("Medicine");
    for (const x of ["DEX", "Fortuna", "Natura", ""]) expect(cureSkill(x)).toBeUndefined();
  });

  it("a rescue is told by what the roll is for", () => {
    for (const x of [
      "per fermare l'emorragia di Bruno con una medicazione d'emergenza", "per tamponare la ferita di Bruno e fermare l'emorragia con quello che hai addosso",
      "per fermare il sangue", "per fermare l’emorragia", "per stabilizzare Bruno", "per stabilizzarlo", "per fasciargli il fianco", "per medicare Bruno",
    ]) expect(isRescue(x), x).toBe(true);
    for (const x of [
      "", "per raggiungere Bruno tra le macerie", "per trascinare Bruno al riparo", "per trovare delle bende nella borsa", "per cercare di che fasciare Bruno",
      "per capire quanto è grave la ferita di Bruno", "per calmare Bruno", "per fermare il guardiano", "per chiudere la porta", "per prendere le medicine",
    ]) expect(isRescue(x), x).toBe(false);
  });

  it("the wounded one who is named, in the roll before the player's words", () => {
    const party = [p("Bruno Neri", true), p("Carla Ferri", false, true)];
    expect(patientOf(["per fermare il sangue di Carla", "Penso a Bruno"], party, [])).toBe("Carla Ferri");
    expect(patientOf(["per fermare il sangue", "Mi inginocchio accanto a Bruno e gli fascio la ferita"], party, [])).toBe("Bruno Neri");
  });

  it("nobody named: the only one dying", () => {
    expect(patientOf(["per fermare il sangue", ""], [p("Bruno Neri", true), p("Carla Ferri", false, true)], [])).toBe("Bruno Neri");
    expect(patientOf(["", ""], [p("Bruno Neri", true), p("Carla Ferri", true)], [])).toBeUndefined();
    expect(patientOf(["", ""], [p("Bruno Neri", false, true)], [])).toBeUndefined();
  });

  it("in doubt nobody: two named, a surname in common, a stranger, a healthy one, oneself", () => {
    const two = [p("Bruno Neri", true), p("Carla Neri", false, true)];
    expect(patientOf(["Bruno e Carla sanguinano"], two, [])).toBeUndefined();
    expect(patientOf(["la ferita di Neri"], [p("Bruno Neri", true), p("Carla Neri", true)], [])).toBeUndefined();
    expect(patientOf(["per fasciare il guardiano"], two, ["Il guardiano"])).toBeUndefined();
    expect(patientOf(["per visitare Dora"], [p("Bruno Neri", true), p("Dora Bassi")], [])).toBeUndefined();
    expect(patientOf(["", "Mi fascio il braccio"], two, [])).toBeUndefined();
    expect(patientOf(["", "Mi curvo su Bruno e tampono la ferita"], two, [])).toBe("Bruno Neri");
    expect(patientOf(["per medicarsi"], two, [])).toBeUndefined();
  });
});
