import { describe, expect, it } from "vitest";

import { checkSheet } from "../src/sheets/checks";
import { renderSheet } from "../src/sheets/render";
import { damageExpression, rollOptions } from "../src/sheets/options";
import { baseSkills, findCatalogSkill, normalizeRollables } from "../src/sheets/rollables";
import { findRollable, initialState, parseTemplate, resolveRef, validateStateValue } from "../src/sheets/template";
import { EXTRACTED, SOURCE, TEMPLATE } from "./fixtures/sheet";

describe("sheet template (7.1)", () => {
  it("accepts a valid template and refuses broken references", () => {
    expect(parseTemplate(TEMPLATE).dice_system).toBe("d100_levels");
    const broken = structuredClone(TEMPLATE);
    broken.groups[2]!.fields![1]!.max = "pf_massimi";
    expect(() => parseTemplate(broken)).toThrow("limite «pf_massimi» non esiste");
    const badDerived = structuredClone(TEMPLATE);
    (badDerived.groups[3]!.item_fields![2] as { derived: string }).derived = "floor(valore/2)";
    expect(() => parseTemplate(badDerived)).toThrow("«valore», che non esiste");
  });
});

describe("extraction checks (7.2)", () => {
  const t = parseTemplate(TEMPLATE);

  it("passes a faithful extraction and computes derived values", () => {
    const { data, report } = checkSheet(t, EXTRACTED, SOURCE);
    expect(report.issues).toEqual([]);
    expect((data.abilita as Record<string, unknown>[])[0]).toMatchObject({ name: "Spot Hidden", value: 70, half: 35, fifth: 14 });
  });

  it("flags a number changed by hand as not_found_in_source", () => {
    const tampered = structuredClone(EXTRACTED);
    tampered.caratteristiche.dex = 75;
    const { report } = checkSheet(t, tampered, SOURCE);
    expect(report.issues).toContainEqual(expect.objectContaining({ path: "caratteristiche.dex", code: "not_found_in_source" }));
  });

  it("flags a skill whose printed half/fifth disagree with its value", () => {
    const tampered = structuredClone(EXTRACTED);
    tampered.abilita[1]!.value = 45; // 45 is in the text (STR), but the sheet prints (20/8) for Stealth
    const { report } = checkSheet(t, tampered, SOURCE);
    expect(report.issues).toContainEqual(expect.objectContaining({ path: "abilita[1].half", code: "derived_not_in_source" }));
  });

  it("lets PDF form fields win and reports the difference", () => {
    const { data, report } = checkSheet(t, EXTRACTED, SOURCE, { DEX: "75" });
    expect((data.caratteristiche as Record<string, unknown>).dex).toBe(75);
    expect(report.issues).toContainEqual(expect.objectContaining({ path: "caratteristiche.dex", code: "form_override" }));
  });

  it("reports wrong types and out-of-range values", () => {
    const bad = structuredClone(EXTRACTED) as Record<string, any>;
    bad.caratteristiche.str = "forte";
    bad.identita.eta = 3;
    const { report } = checkSheet(t, bad, SOURCE);
    expect(report.issues.map((i) => i.code)).toEqual(expect.arrayContaining(["type_mismatch", "out_of_range"]));
  });
});

describe("state, references, render (7.3, 7.4, 10.4)", () => {
  const t = parseTemplate(TEMPLATE);
  const { data } = checkSheet(t, EXTRACTED, SOURCE);

  it("starts dynamic values from the sheet and clamps changes to the template limits", () => {
    const state = initialState(t, data);
    expect(state).toEqual({ "derivati.hp": 11, "derivati.san": 65, "derivati.luck": 55 });
    expect(validateStateValue(t, data, state, "derivati.hp", 30)).toBe(11);
    expect(validateStateValue(t, data, state, "derivati.hp", -4)).toBe(0);
    expect(() => validateStateValue(t, data, state, "caratteristiche.str", 50)).toThrow("non è un valore che cambia");
  });

  it("resolves references and finds what a player wants to roll", () => {
    const state = { ...initialState(t, data), "derivati.hp": 7 };
    expect(resolveRef(t, data, state, "derivati.hp")).toBe(7);
    expect(resolveRef(t, data, state, "abilita.spot_hidden")).toBe(70);
    expect(resolveRef(t, data, state, "abilita.spot_hidden.fifth")).toBe(14);
    expect(resolveRef(t, data, state, "abilita.volare")).toBeUndefined();
    expect(findRollable(t, data, state, "spot hidden")).toEqual({ ref: "abilita.spot_hidden", label: "Spot Hidden", value: 70 });
    expect(findRollable(t, data, state, "dex")?.value).toBe(70);
  });

  it("renders full and short sheets deterministically", () => {
    const state = { ...initialState(t, data), "derivati.hp": 7 };
    const full = renderSheet(t, data, state, { mode: "full", name: "Ada Ferri", concept: "Journalist", verified: false });
    expect(full).toBe(
      [
        "Ada Ferri, Journalist (scheda non verificata)",
        "Identità: Età 31",
        "Caratteristiche: STR 45 · CON 60 · DEX 70 · POW 65",
        "Valori derivati: PF massimi 11 · PF 7/11 · SAN 65 · Fortuna 55 · Bonus al danno 0 · Movimento 8",
        "Abilità: Spot Hidden 70 (35/14); Stealth 40 (20/8); Library Use 60 (30/12)",
        "Descrizione: Short dark hair, ink on her fingers.",
      ].join("\n"),
    );
    const short = renderSheet(t, data, state, { mode: "short", name: "Ada Ferri", verified: true });
    expect(short).toBe(["Ada Ferri", "Caratteristiche: STR 45 · DEX 70", "Valori derivati: PF 7/11 · SAN 65 · Fortuna 55"].join("\n"));
  });
});

describe("skills at base value (Riccardo, 19/12/2026)", () => {
  it("matches sheet names to the catalogue and computes the bases on the character", () => {
    const t = parseTemplate({
      dice_system: "d100_levels",
      name_field: "id.nome",
      groups: [
        { key: "id", label: "Identità", fields: [{ key: "nome", label: "Nome", type: "text", prompt: "short" }] },
        { key: "car", label: "Caratteristiche", fields: [
          { key: "dex", label: "DEX", type: "int", prompt: "short" },
          { key: "edu", label: "EDU", type: "int", prompt: "short" },
        ] },
        { key: "comb", label: "Combattimento", type: "list", item_fields: [
          { key: "name", label: "Nome", type: "text" }, { key: "value", label: "Valore", type: "int" },
        ] },
        { key: "ab", label: "Abilità", type: "list", item_fields: [
          { key: "name", label: "Nome", type: "text" }, { key: "value", label: "Valore", type: "int" },
        ] },
      ],
    });
    const data = {
      id: { nome: "Ada" },
      car: { dex: 55, edu: 70 },
      comb: [{ name: "Brawl", value: 40 }],
      ab: [{ name: "Art/Craft (Photography)", value: 45 }, { name: "Language (Latin)", value: 30 }],
    };
    const cat = normalizeRollables({
      caratteristiche: [{ nome: "DEX" }, { nome: "EDU" }],
      abilita: [
        { nome: "Art and Craft (Specializations)", base: "05", nome_it: "Arte e mestiere" },
        { nome: "Dodge", base: "half DEX", nome_it: "Schivare" },
        { nome: "Fighting (Specializations)", base: null },
        { nome: "Fighting (Brawl)", base: "25", nome_it: "Combattere (Rissa)" },
        { nome: "Fighting (Sword)", base: "20" },
        { nome: "Language (Own)", base: "EDU" },
        { nome: "Science (Specializations)", base: "01" },
      ],
    }, "");
    expect(baseSkills(cat, t, data, {})).toEqual([
      { nome: "Art and Craft (altre)", nome_it: "Arte e mestiere", value: 5 },
      { nome: "Dodge", nome_it: "Schivare", value: 27 },
      { nome: "Fighting (Sword)", nome_it: null, value: 20 },
      { nome: "Language (Own)", nome_it: null, value: 70 },
      { nome: "Science (qualsiasi)", nome_it: null, value: 1 },
    ]);
    expect(findCatalogSkill(cat, "Rissa")?.nome).toBe("Fighting (Brawl)");
    expect(normalizeRollables({ abilita: [{ nome: "X", base: "half FOO" }] }, "").issues[0]!.message).toMatch(/non è un numero né una formula/);
  });
});

const TEMPLATE_T = parseTemplate(TEMPLATE);

describe("what to suggest after /roll (Riccardo, 19/12/2026)", () => {
  it("turns sheet damage into dice, with the damage bonus", () => {
    expect(damageExpression("1D3+DB", "+1D4")).toBe("1d3+1d4");
    expect(damageExpression("1D3 + DB", "0")).toBe("1d3");
    expect(damageExpression("1D6+DB", "-1")).toBe("1d6-1");
    expect(damageExpression("1D3+1D6", null)).toBe("1d3+1d6");
    expect(damageExpression("stun", "+1D4")).toBeNull();
  });

  it("lists characteristics, attacks with their damage, skills and plain dice", () => {
    const opts = rollOptions(TEMPLATE_T, EXTRACTED, initialState(TEMPLATE_T, EXTRACTED), null);
    const byKind = (k: string) => opts.filter((o) => o.kind === k).map((o) => o.insert);
    expect(byKind("caratteristica")).toEqual(expect.arrayContaining(["DEX"]));
    expect(byKind("abilita")).toEqual(expect.arrayContaining(["Spot Hidden", "Stealth"]));
    expect(byKind("dadi")).toContain("1d100");
    expect(opts.find((o) => o.insert === "Stealth")).toMatchObject({ value: 40, check: true, base: false });
  });
});

describe("numbers the extraction left empty (missing_value)", () => {
  it("flags an empty field whose name the sheet prints with a number", () => {
    const raw = structuredClone(EXTRACTED) as any;
    const scalar = TEMPLATE_T.groups.find((g) => g.type !== "list" && g.fields!.some((f) => f.key === "dex"))!;
    raw[scalar.key].dex = null;
    const { report } = checkSheet(TEMPLATE_T, raw, SOURCE);
    expect(report.issues).toContainEqual(expect.objectContaining({ path: `${scalar.key}.dex`, code: "missing_value" }));
    expect(checkSheet(TEMPLATE_T, EXTRACTED, SOURCE).report.issues.filter((i) => i.code === "missing_value")).toEqual([]);
  });
});

describe("fields computed from a table (Riccardo, 19/12/2026)", () => {
  const rows = [
    { upto: 64, value: "-2" }, { upto: 84, value: "-1" }, { upto: 124, value: "0" }, { upto: 164, value: "+1D4" },
    { upto: 204, value: "+1D6" }, { upto: null, value: "+2D6" },
  ];
  const t = parseTemplate({
    dice_system: "d100_levels",
    name_field: "id.nome",
    groups: [
      { key: "id", label: "Identità", fields: [{ key: "nome", label: "Nome", type: "text" }, { key: "eta", label: "Età", type: "int" }] },
      { key: "car", label: "Caratteristiche", fields: ["str", "siz", "dex"].map((k) => ({ key: k, label: k.toUpperCase(), type: "int" })) },
      { key: "der", label: "Derivati", fields: [
        { key: "db", label: "Bonus al danno", type: "dice", table: { of: "str + siz", rows } },
        { key: "build", label: "Corporatura", type: "int", table: { of: "str + siz", rows: rows.map((r, i) => ({ upto: r.upto, value: i - 2 })) } },
        { key: "move", label: "Movimento", type: "int",
          derived: "8 + max(0, sign(min(dex - siz, str - siz))) - max(0, sign(-max(dex - siz, str - siz))) - max(0, min(5, floor(eta / 10) - 3))" },
      ] },
    ],
  });
  const sheet = (str: number, siz: number, dex: number, eta: number, printed: Record<string, unknown> = {}) =>
    checkSheet(t, { id: { nome: "X", eta }, car: { str, siz, dex }, der: printed }, `X ${eta} ${str} ${siz} ${dex}`);

  it("computes damage bonus, build and movement as in the rulebook", () => {
    expect(sheet(90, 75, 65, 25).data.der).toEqual({ db: "+1D6", build: 2, move: 8 }); // Stanley Ace
    expect(sheet(40, 40, 50, 30).data.der).toEqual({ db: "-1", build: -1, move: 8 }); // STR equal to SIZ: 8
    expect(sheet(60, 50, 70, 45).data.der).toEqual({ db: "0", build: 0, move: 8 }); // both greater (9), in the 40s (-1)
    expect(sheet(30, 60, 40, 22).data.der).toEqual({ db: "0", build: 0, move: 7 }); // 90: no bonus; both less than SIZ
    expect(sheet(100, 120, 50, 85).data.der).toEqual({ db: "+2D6", build: 3, move: 2 }); // last row; both less (7), 80s (-5)
  });

  it("flags a printed value that disagrees, and accepts the usual ways of writing it", () => {
    expect(sheet(90, 75, 65, 25, { db: "+1d6", build: 2, move: 8 }).report.issues).toEqual([]);
    expect(sheet(60, 50, 70, 45, { db: "None" }).report.issues).toEqual([]);
    expect(sheet(90, 75, 65, 25, { db: "+1D4", build: 1 }).report.issues.map((i) => i.message)).toEqual([
      "la scheda riporta +1D4, il calcolo dà +1D6",
      "la scheda riporta 1, il calcolo dà 2",
    ]);
  });

  it("refuses tables whose rows do not grow", () => {
    expect(() => parseTemplate({ ...t, groups: [{ key: "a", label: "A", fields: [{ key: "x", label: "X", type: "int", table: { of: "1", rows: [{ upto: 10, value: 1 }, { upto: 5, value: 2 }] } }] }] })).toThrow(/devono crescere/);
  });
});
