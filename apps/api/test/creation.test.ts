import { env, runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import { TEMPLATE } from "./fixtures/sheet";
import { scriptedRng } from "../src/dice/rng";
import type { CampaignDO } from "../src/do/campaign";
import { buildCharacter, fitOccupation, parseCreationRules, startDraft, type CreationRules } from "../src/sheets/creation";
import type { RollableSkill } from "../src/sheets/rollables";

// Custom characters (Riccardo, 21/12/2026). Invented rules and occupations: no rulebook text here.

const ADMIN = "test-admin-key";
const KEY_A = "c".repeat(32);
const KEY_B = "d".repeat(32);

const CATALOG: RollableSkill[] = [
  { nome: "Listen", nome_it: "Ascoltare", uso: null, base: "20" },
  { nome: "Stealth", nome_it: "Furtività", uso: null, base: "20" },
  { nome: "Dodge", nome_it: "Schivare", uso: null, base: "DEX/2" },
  { nome: "Art and Craft (Specializations)", nome_it: "Arte e mestiere", uso: null, base: "05" },
  { nome: "Credit Rating", nome_it: "Livello di Credito", uso: null, base: "0" },
  { nome: "Weird Lore", nome_it: "Sapere strano", uso: null, base: "0" },
  { nome: "Navigate", nome_it: "Orientarsi", uso: null, base: "10" },
];

const RULES = {
  group: "caratteristiche",
  characteristics: [
    { key: "str", label: "FOR", dice: "3d6", times: 5 },
    { key: "con", label: "COS", dice: "3d6", times: 5 },
    { key: "dex", label: "DES", dice: "2d6+6", times: 5 },
    { key: "pow", label: "POT", dice: "3d6", times: 5 },
  ],
  methods: { roll: true, point_buy: { total: 220, min: 15, max: 90 }, fixed_set: [40, 50, 60, 70] },
  luck: { field: "derivati.luck", dice: "3d6", times: 5 },
  age: {
    field: "identita.eta",
    min: 15,
    max: 90,
    brackets: [
      { from: 15, to: 39, improve: { key: "pow", checks: 1, gain: "1d10", max: 99 } },
      { from: 40, to: 90, deduct: { points: 10, among: ["str", "con", "dex"] }, reduce: [{ key: "pow", points: 5 }], luck_rolls: 2 },
    ],
  },
  start_values: { "derivati.hp_max": "floor((con + str) / 10)", "derivati.san": "pow" },
  occupations: [
    { name: "Lighthouse Keeper", skills: ["Listen", "Navigate", { choose: 1, of: ["Stealth", "Dodge"] }, "Art and Craft (any)", { any: 1 }], credit: [5, 30], points: "con * 2 + max(str, dex) * 2" },
  ],
  personal: { points: "pow * 2", excluded: ["Weird Lore"] },
  credit_skill: "Credit Rating",
  skills_group: "abilita",
  text_groups: ["storia"],
};

async function call(method: string, path: string, body?: unknown, who: { admin?: boolean; player?: string } = { admin: true }) {
  const headers: Record<string, string> = {};
  if (who.admin) headers["x-admin-key"] = ADMIN;
  if (who.player) headers["x-player-key"] = who.player;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await exports.default.fetch(new Request("https://api.test" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : null };
}
const as = (player: string) => ({ player });

describe("character creation engine", () => {
  const rules = parseCreationRules(RULES, TEMPLATE) as CreationRules;

  it("rolls once: characteristics, Luck (best of two in the 40s), improvement checks", () => {
    // str 3d6 (1,2,3)=6 → 30; con (4,4,4) → 60; dex 2d6+6 (6,6) → 90; pow (5,5,5) → 75; luck (1,1,1)=15, (6,6,6)=90.
    const d = startDraft(rules, "roll", 45, scriptedRng([1, 2, 3, 4, 4, 4, 6, 6, 5, 5, 5, 1, 1, 1, 6, 6, 6]), "t");
    expect(Object.fromEntries(Object.entries(d.rolls!).map(([k, v]) => [k, v.value]))).toEqual({ str: 30, con: 60, dex: 90, pow: 75 });
    expect(d.luck).toEqual({ rolls: [15, 90], value: 90 });
    expect(d.improve).toEqual([]);
    expect(() => startDraft(rules, "roll", 12, scriptedRng([]), "t")).toThrow(/l'età va da 15 a 90/);
  });

  it("builds the sheet, checks age, occupation slots, points and credit", () => {
    // Young: one improvement check of POW, d100 80 > 50 → +7.
    const d = startDraft(rules, "fixed_set", 25, scriptedRng([2, 3, 4, 80, 7]), "t");
    expect(d.improve).toEqual([{ d100: 80, gain: 7 }]);
    const ok = buildCharacter(rules, TEMPLATE, CATALOG, d, {
      name: "Carla Rossi",
      concept: "Guardiana del faro",
      characteristics: { str: 40, con: 60, dex: 70, pow: 50 },
      occupation: "Lighthouse Keeper",
      occupation_skills: ["Listen", "Navigate", "Dodge", "Art and Craft (Woodcarving)", "Stealth"],
      // occupation points: con*2 + max(str,dex)*2 = 120 + 140 = 260
      occupation_points: { Listen: 50, Navigate: 40, Dodge: 20, "Art and Craft (Woodcarving)": 30, Stealth: 10, "Credit Rating": 20 },
      // personal: pow*2 after the check = 57*2 = 114
      personal_points: { Listen: 9, Stealth: 30 },
      texts: { "storia.descrizione": "Alta, mani segnate dal sale.", "caratteristiche.str": "99" },
    });
    expect(ok.issues).toEqual([]);
    expect(ok.characteristics).toEqual({ str: 40, con: 60, dex: 70, pow: 57 });
    expect(ok.occupation).toEqual({ total: 260, spent: 170 });
    expect(ok.personal).toEqual({ total: 114, spent: 39 });
    const sk = Object.fromEntries((ok.data.abilita as { name: string; value: number; half: number }[]).map((s) => [s.name, s.value]));
    expect(sk).toEqual({ Listen: 79, Navigate: 50, Dodge: 55, "Art and Craft (Woodcarving)": 35, Stealth: 60, "Credit Rating": 20 });
    expect((ok.data.abilita as { name: string; half: number }[]).find((s) => s.name === "Listen")!.half).toBe(39);
    expect(ok.data.derivati).toMatchObject({ hp_max: 10, san: 57 });
    expect((ok.data.storia as Record<string, unknown>).descrizione).toBe("Alta, mani segnate dal sale.");
    expect(ok.data.caratteristiche).toMatchObject({ str: 40 }); // a text never overwrites a number

    const bad = buildCharacter(rules, TEMPLATE, CATALOG, d, {
      name: "",
      characteristics: { str: 40, con: 40, dex: 70, pow: 50 },
      occupation: "Lighthouse Keeper",
      occupation_skills: ["Listen", "Stealth", "Dodge", "Weird Lore"],
      occupation_points: { Navigate: 10, "Credit Rating": 40 },
      personal_points: { "Weird Lore": 5, "Art and Craft (any)": 5 },
    });
    expect(bad.issues).toEqual([
      "usa ogni valore della serie 40, 50, 60, 70 una volta sola",
      "manca il nome",
      "«Weird Lore» non è un'abilità di Lighthouse Keeper, o i posti a scelta sono finiti",
      "Navigate non è tra le abilità dell'occupazione: usa i punti degli interessi personali",
      "Weird Lore non si può alzare con gli interessi personali",
      "scrivi la specializzazione di Art and Craft (any)",
      "Credit Rating per Lighthouse Keeper va da 5 a 30 (ora 40)",
    ]);
  });

  it("asks the age deduction and applies the fixed reductions", () => {
    const d = startDraft(rules, "point_buy", 50, scriptedRng([3, 3, 3, 3, 3, 3]), "t");
    const base = { name: "Bruno Neri", characteristics: { str: 60, con: 50, dex: 60, pow: 50 }, occupation: "Lighthouse Keeper", occupation_points: { "Credit Rating": 10 } };
    expect(buildCharacter(rules, TEMPLATE, CATALOG, d, base).issues).toContain("per l'età togli 10 punti in tutto tra FOR, COS, DES (ora 0)");
    const done = buildCharacter(rules, TEMPLATE, CATALOG, d, { ...base, age_deduct: { str: 5, dex: 5 } });
    expect(done.issues).toEqual([]);
    expect(done.characteristics).toEqual({ str: 55, con: 50, dex: 55, pow: 45 });
    expect(buildCharacter(rules, TEMPLATE, CATALOG, d, { ...base, characteristics: { str: 90, con: 90, dex: 30, pow: 30 }, age_deduct: { str: 10 } }).issues).toEqual([
      "hai distribuito 240 punti su 220",
    ]);
  });

  it("fits skills into fixed, chosen and free slots", () => {
    const occ = rules.occupations[0]!;
    expect(fitOccupation(occ, ["Listen", "Stealth", "Dodge"], []).ok).toBe(true); // Dodge takes the free slot
    expect(fitOccupation(occ, ["Listen", "Stealth", "Dodge", "Weird Lore"], []).ok).toBe(false);
    expect(fitOccupation(occ, ["Listen", "Listen"], []).problem).toBe("«Listen» è scelta due volte");
  });
});

describe("custom characters through the API", () => {
  it("lets each player make their own, rolled once, playable only by them", async () => {
    const created = await call("POST", "/admin/campaigns", { title: "Prova" });
    const c = created.data.campaign.id as string;
    const m = created.data.match.id as string;
    const invite = await call("POST", `/admin/campaigns/${c}/invites`);
    for (const key of [KEY_A, KEY_B]) await call("POST", "/join", { campaign_id: c, invite_token: invite.data.token }, as(key));

    expect((await call("GET", `/campaigns/${c}/creation`, undefined, as(KEY_A))).data.ready).toBe(false);
    expect((await call("POST", `/campaigns/${c}/creation/start`, { method: "roll", age: 30 }, as(KEY_A))).status).toBe(400);
    expect((await call("PUT", `/admin/campaigns/${c}/sheet-template`, TEMPLATE)).status).toBe(200);
    await runInDurableObject(env.CAMPAIGN.get(env.CAMPAIGN.idFromName(c)), async (instance: CampaignDO) => {
      const i = instance as unknown as { setSetting(k: string, v: unknown): void; creationRng: unknown };
      i.setSetting("rollables", { caratteristiche: [], tabelle: [], abilita: CATALOG, issues: [], sources: [], created_at: "t", approved_at: "t" });
      i.creationRng = scriptedRng([5, 5, 5, 4, 4, 4, 6, 6, 3, 3, 3, 2, 2, 2, 90, 4]);
    });
    const badRules = await call("PUT", `/admin/campaigns/${c}/creation-rules`, { ...RULES, group: "nonesiste" });
    expect(badRules.status).toBe(400);
    expect(badRules.data.message).toContain("il modello non ha il gruppo nonesiste");
    expect((await call("PUT", `/admin/campaigns/${c}/creation-rules`, RULES)).status).toBe(200);
    expect((await call("PUT", `/admin/campaigns/${c}/creation-rules`, RULES, as(KEY_A))).status).toBe(401);

    const info = (await call("GET", `/campaigns/${c}/creation`, undefined, as(KEY_A))).data;
    expect(info).toMatchObject({ ready: true, draft: null, mine: [] });
    expect(info.skills).toHaveLength(CATALOG.length);

    const start = await call("POST", `/campaigns/${c}/creation/start`, { method: "roll", age: 30 }, as(KEY_A));
    const rolled = Object.fromEntries(Object.entries(start.data.draft.rolls).map(([k, v]) => [k, (v as { value: number }).value]));
    expect(rolled).toEqual({ str: 75, con: 60, dex: 90, pow: 45 });
    // Asking again never rerolls, whatever the method.
    const again = await call("POST", `/campaigns/${c}/creation/start`, { method: "fixed_set", age: 80 }, as(KEY_A));
    expect(again.data.draft).toEqual(start.data.draft);

    const choices = {
      name: "Carla Rossi",
      occupation: "Lighthouse Keeper",
      occupation_skills: ["Listen", "Navigate", "Stealth"],
      occupation_points: { Listen: 40, Navigate: 30, "Credit Rating": 10 },
      personal_points: { Stealth: 25 },
    };
    const preview = await call("POST", `/campaigns/${c}/creation/preview`, { ...choices, name: "" }, as(KEY_A));
    expect(preview.data.issues).toEqual(["manca il nome"]);
    expect(preview.data.render).toContain("Listen");
    expect((await call("POST", `/campaigns/${c}/creation`, { ...choices, name: "" }, as(KEY_A))).status).toBe(400);
    const made = await call("POST", `/campaigns/${c}/creation`, choices, as(KEY_A));
    expect(made.status).toBe(201);
    const id = made.data.character.id as string;
    expect(made.data.character).toMatchObject({ name: "Carla Rossi", origin: "custom" });
    const after = (await call("GET", `/campaigns/${c}/creation`, undefined, as(KEY_A))).data;
    expect(after).toMatchObject({ draft: null, mine: [{ id, name: "Carla Rossi" }] });

    // The seat: only its maker takes it.
    const seatsB = (await call("GET", `/matches/${m}/seats`, undefined, as(KEY_B))).data;
    expect(seatsB.characters.find((x: { id: string }) => x.id === id)).toMatchObject({ owner: "other", verified: true });
    expect((await call("POST", `/matches/${m}/seats/${id}/claim`, { display_name: "Bruno" }, as(KEY_B))).status).toBe(403);
    expect((await call("POST", `/matches/${m}/seats/${id}/claim`, { display_name: "Carla" }, as(KEY_A))).status).toBe(200);
    // An invented character talks with the Master before playing, like the ready-made ones.
    expect((await call("GET", `/matches/${m}/intro`, undefined, as(KEY_A))).data.intro).toMatchObject({ who: id, open: true, status: null });
    expect((await call("POST", `/matches/${m}/intro`, { do: "open" }, as(KEY_A))).data.intro.status).toBe("thinking");
  });
});
