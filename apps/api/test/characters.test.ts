import { env, runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EXTRACTED, SOURCE, TEMPLATE } from "./fixtures/sheet";
import { drainJobs } from "./helpers/jobs";
import { scriptedRng } from "../src/dice/rng";
import type { MatchDO } from "../src/do/match";

const ADMIN = "test-admin-key";
const KEY_A = "a".repeat(32);
const KEY_B = "b".repeat(32);

async function call(method: string, path: string, body?: unknown, who: { admin?: boolean; player?: string } = { admin: true }) {
  const headers: Record<string, string> = {};
  if (who.admin) headers["x-admin-key"] = ADMIN;
  if (who.player) headers["x-player-key"] = who.player;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await exports.default.fetch(
    new Request("https://api.test" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }),
  );
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : null };
}
const as = (player: string) => ({ player });

/** The LLM answers the extraction with `extracted` and the template proposal with TEMPLATE. */
function mockLlm(extracted: () => unknown) {
  const calls: { system: string; body: Record<string, unknown> }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.endsWith("/chat/completions")) throw new Error(`unexpected fetch ${url}`);
    const body = JSON.parse(String(init?.body));
    const system = body.messages[0].content as string;
    calls.push({ system, body });
    const answer = system.includes("scheda personaggio di esempio") ? TEMPLATE : extracted();
    return new Response(
      JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) }, finish_reason: "stop" }], usage: { prompt_tokens: 100, completion_tokens: 50 } }),
      { headers: { "content-type": "application/json" } },
    );
  });
  return calls;
}

afterEach(() => vi.restoreAllMocks());

async function setup() {
  const created = await call("POST", "/admin/campaigns", { title: "CoC" });
  const c = created.data.campaign.id as string;
  const m = created.data.match.id as string;
  const invite = await call("POST", `/admin/campaigns/${c}/invites`);
  for (const key of [KEY_A, KEY_B]) {
    expect((await call("POST", "/join", { campaign_id: c, invite_token: invite.data.token }, as(key))).status).toBe(200);
  }
  return { c, m };
}

async function importTwo(c: string) {
  expect((await call("PUT", `/admin/campaigns/${c}/sheet-template`, TEMPLATE)).status).toBe(200);
  mockLlm(() => EXTRACTED);
  const ada = (await call("POST", `/admin/campaigns/${c}/characters`, { source_text: SOURCE })).data.character;
  vi.restoreAllMocks();
  const other = structuredClone(EXTRACTED);
  other.identita.nome = "Bruno Neri";
  mockLlm(() => other);
  const bruno = (await call("POST", `/admin/campaigns/${c}/characters`, { source_text: SOURCE.replace("ADA FERRI", "BRUNO NERI") })).data.character;
  vi.restoreAllMocks();
  return { ada: ada.id as string, bruno: bruno.id as string };
}

describe("sheet template and import (7.1, 7.2, 16.2)", () => {
  it("validates templates, proposes a draft, imports and verifies a sheet", async () => {
    const { c } = await setup();
    // No template yet: import refused.
    expect((await call("POST", `/admin/campaigns/${c}/characters`, { source_text: SOURCE })).status).toBe(400);
    const bad = await call("PUT", `/admin/campaigns/${c}/sheet-template`, { ...TEMPLATE, name_field: "identita.eta" });
    expect(bad.status).toBe(400);
    expect(bad.data.message).toContain("deve essere un campo di testo");

    const calls = mockLlm(() => EXTRACTED);
    const draft = await call("POST", `/admin/campaigns/${c}/sheet-template/propose`, { source_text: SOURCE });
    expect(draft.data.draft.error).toBeNull();
    expect((await call("GET", `/admin/campaigns/${c}/sheet-template`)).data.draft).not.toBeNull();
    const saved = await call("PUT", `/admin/campaigns/${c}/sheet-template`, JSON.parse(draft.data.draft.json));
    expect(saved.data.version).toBe(1);
    expect((await call("GET", `/admin/campaigns/${c}/sheet-template`)).data.draft).toBeNull();

    const imp = await call("POST", `/admin/campaigns/${c}/characters`, { source_text: SOURCE });
    expect(imp.status).toBe(201);
    expect(imp.data.character).toMatchObject({ name: "Ada Ferri", concept: "Journalist", origin: "pregen", sheet_version: 1 });
    // Extraction runs at temperature 0 (11.6).
    expect(calls.at(-1)!.body.temperature).toBe(0);
    const again = await call("POST", `/admin/campaigns/${c}/characters`, { source_text: SOURCE });
    expect(again.status).toBe(200);
    expect(again.data.existing).toBe(true);

    const id = imp.data.character.id;
    const view = await call("GET", `/admin/campaigns/${c}/characters/${id}`);
    expect(view.data.sheet.report.issues).toEqual([]);
    expect(view.data.render_full).toContain("Abilità: Spot Hidden 70 (35/14)");
    expect(view.data.render_full).toContain("(scheda non verificata)");

    const verified = await call("PUT", `/admin/campaigns/${c}/characters/${id}/sheet`, { data: view.data.sheet.data, verify: true });
    expect(verified.data.sheet.version).toBe(2);
    expect(verified.data.sheet.verified_at).toBeTruthy();
    expect(verified.data.render_full).not.toContain("non verificata");
    const list = await call("GET", `/admin/campaigns/${c}/characters`);
    expect(list.data.characters[0]).toMatchObject({ name: "Ada Ferri", issues: 0 });
    expect(list.data.characters[0].verified_at).toBeTruthy();
  });

  it("flags a number changed in the extracted JSON as not_found_in_source", async () => {
    const { c } = await setup();
    await call("PUT", `/admin/campaigns/${c}/sheet-template`, TEMPLATE);
    const tampered = structuredClone(EXTRACTED);
    tampered.abilita[0]!.value = 75;
    mockLlm(() => tampered);
    const imp = await call("POST", `/admin/campaigns/${c}/characters`, { source_text: SOURCE });
    const view = await call("GET", `/admin/campaigns/${c}/characters/${imp.data.character.id}`);
    expect(view.data.sheet.report.issues).toContainEqual(expect.objectContaining({ path: "abilita[0].value", code: "not_found_in_source" }));
    expect((await call("GET", `/admin/campaigns/${c}/characters`)).data.characters[0].issues).toBeGreaterThan(0);
  });
});

describe("seats, messages and rolls (7.6, 10.4)", () => {
  it("requires a seat to write: 403 character_required", async () => {
    const { c, m } = await setup();
    await importTwo(c);
    const res = await call("POST", `/matches/${m}/messages`, { content: "Apro la porta" }, as(KEY_A));
    expect(res.status).toBe(403);
    expect(res.data.error).toBe("character_required");
  });

  it("never lets two browsers hold the same seat", async () => {
    const { c, m } = await setup();
    const { ada, bruno } = await importTwo(c);
    expect((await call("POST", `/matches/${m}/seats/${ada}/claim`, { display_name: "Riccardo" }, as(KEY_A))).status).toBe(200);
    const taken = await call("POST", `/matches/${m}/seats/${ada}/claim`, { display_name: "Luca" }, as(KEY_B));
    expect(taken.status).toBe(409);
    expect(taken.data.error).toBe("seat_taken");
    expect((await call("POST", `/matches/${m}/seats/${bruno}/claim`, { display_name: "Luca" }, as(KEY_B))).status).toBe(200);
    // One seat per browser: switching needs an explicit confirmation.
    await call("POST", `/matches/${m}/seats/${bruno}/release`, undefined, as(KEY_B));
    const twice = await call("POST", `/matches/${m}/seats/${bruno}/claim`, { display_name: "Riccardo" }, as(KEY_A));
    expect(twice.data.error).toBe("already_seated");
    const switched = await call("POST", `/matches/${m}/seats/${bruno}/claim`, { display_name: "Riccardo", switch: true }, as(KEY_A));
    expect(switched.data.my_character_id).toBe(bruno);
    const seats = await call("GET", `/matches/${m}/seats`, undefined, as(KEY_A));
    expect(seats.data.characters.find((x: { id: string }) => x.id === ada).seat).toBeNull();
    // Someone else's seat cannot be freed by a player, only by the admin.
    expect((await call("POST", `/matches/${m}/seats/${bruno}/release`, undefined, as(KEY_B))).status).toBe(403);
    expect((await call("POST", `/matches/${m}/seats/${bruno}/release`)).data.released).toBe(true);
  });

  it("ignores a fake character_id: the author is the seat's character", async () => {
    const { c, m } = await setup();
    const { ada, bruno } = await importTwo(c);
    await call("POST", `/matches/${m}/seats/${ada}/claim`, { display_name: "Riccardo" }, as(KEY_A));
    const res = await call("POST", `/matches/${m}/messages`, { content: "Apro la porta", character_id: bruno }, as(KEY_A));
    expect(res.status).toBe(202);
    expect(res.data.messages[0]).toMatchObject({ role: "player", character_id: ada, display_name: "Ada Ferri" });
  });

  it("rolls dice and d100 checks from the sheet, and refuses unknown references", async () => {
    const { c, m } = await setup();
    const { ada } = await importTwo(c);
    await call("POST", `/matches/${m}/seats/${ada}/claim`, { display_name: "Riccardo" }, as(KEY_A));
    const plain = await call("POST", `/matches/${m}/messages`, { content: "/roll 1d6+2" }, as(KEY_A));
    expect(plain.data.messages[0].content).toMatch(/^Tiro di Ada Ferri: 1d6 \(\d\) \+ 2 = \d+$/);
    const check = await call("POST", `/matches/${m}/messages`, { content: "/roll Stealth difficile bonus" }, as(KEY_A));
    expect(check.data.messages[0].content).toMatch(/^Tiro di Ada Ferri, Stealth 40 \(prova difficile, 1 dado bonus\): 1d100 \(decine \d+, \d+; unità \d → \d+\), .+ → (riuscita|fallita)$/);
    const ref = await call("POST", `/matches/${m}/messages`, { content: "/roll 1d10+@abilita.spot_hidden.fifth" }, as(KEY_A));
    expect(ref.data.messages[0].content).toMatch(/\+ 14 = \d+$/);
    const unknown = await call("POST", `/matches/${m}/messages`, { content: "/roll 1d20+@abilita.volare" }, as(KEY_A));
    expect(unknown.status).toBe(400);
    expect(unknown.data.message).toBe("Riferimento inesistente: @abilita.volare");
    const log = await call("GET", `/matches/${m}/messages?after=0`, undefined, as(KEY_B));
    expect(log.data.messages.map((x: { role: string }) => x.role)).toEqual(["system", "system", "system", "system"]);
  });

  it("starts dynamic state from the sheet, clamps admin changes and keeps sheets private", async () => {
    const { c, m } = await setup();
    const { ada } = await importTwo(c);
    await call("POST", `/matches/${m}/seats/${ada}/claim`, { display_name: "Riccardo" }, as(KEY_A));
    const mine = await call("GET", `/matches/${m}/characters/${ada}`, undefined, as(KEY_A));
    expect(mine.data.state).toEqual({ "derivati.hp": 11, "derivati.san": 65, "derivati.luck": 55 });
    // The same sheet as data for the match page: state values, resolved limits, limit fields marked.
    const derivati = mine.data.sheet.groups.find((g: { key: string }) => g.key === "derivati");
    expect(derivati.fields.find((f: { key: string }) => f.key === "hp")).toMatchObject({ value: 11, max: 11, dynamic: true });
    expect(derivati.fields.find((f: { key: string }) => f.key === "hp_max")).toMatchObject({ is_limit: true, dynamic: false });
    expect(mine.data.sheet.groups.find((g: { key: string }) => g.key === "abilita").rows[1]).toMatchObject({ name: "Stealth", value: 40 });
    expect((await call("GET", `/matches/${m}/characters/${ada}`, undefined, as(KEY_B))).status).toBe(403);
    const hurt = await call("PUT", `/admin/matches/${m}/characters/${ada}/state`, { key: "derivati.hp", value: -3, reason: "caduta dalle scale" });
    expect(hurt.data.state["derivati.hp"]).toBe(0);
    expect(hurt.data.render).toContain("PF 0/11");
    expect(hurt.data.history[0]).toMatchObject({ key: "derivati.hp", source: "admin", reason: "caduta dalle scale" });
    const perm = await call("PUT", `/admin/matches/${m}/characters/${ada}/state`, { key: "caratteristiche.str", value: 99, reason: "x" });
    expect(perm.status).toBe(400);
    const log = await call("GET", `/matches/${m}/messages?after=0`, undefined, as(KEY_A));
    expect(log.data.messages.at(-1).content).toBe("Ada Ferri: PF 11 → 0 (caduta dalle scale)");
  });
});

describe("catalogue of possible checks (Riccardo, 19/12/2026)", () => {
  const CATALOGUE = {
    caratteristiche: [{ nome: "DEX", nome_it: "Destrezza", uso: "agilità e velocità" }, { nome: "Luck", nome_it: "Fortuna", uso: "il caso" }],
    abilita: [
      { nome: "Listen", base: "20", nome_it: "Ascoltare", uso: "sentire rumori" },
      { nome: "Dodge", base: "half DEX", nome_it: "Schivare", uso: "evitare un colpo" },
      { nome: "Stealth", base: "20", nome_it: "Furtività", uso: "muoversi senza farsi notare" },
      { nome: "Flying", base: "99", nome_it: "Volare", uso: "inventata" },
      { nome: "Listen", base: "20" },
    ],
    tabelle: [
      {
        nome: "Table VII: Bouts of Madness—Real Time", dadi: "1D10", nome_it: "Attacco di follia in tempo reale (Tabella VII)", uso: "cosa fa durante l'attacco",
        durata: { dadi: "1D10", unita: "round" },
        righe: [{ da: 1, a: 5, testo: "Riga inventata bassa" }, { da: 6, a: 10, testo: "Riga inventata alta" }],
      },
      { nome: "Bad Table", dadi: "lots" },
    ],
  };

  it("extracts every check from the rulebook, checks base values, and lets /roll use bases and Italian names", async () => {
    const { c, m } = await setup();
    const { ada } = await importTwo(c);
    const doc = await call("POST", `/admin/campaigns/${c}/documents`, { kind: "rules", title: "Core", sha256: "c".repeat(64), lang: "en", pages: 448 });
    const docId = doc.data.document.id as string;
    const chunks = [
      { ord: 0, heading_path: "4. Skills › Skill List › Dodge (half DEX)", page_from: 66, page_to: 66, text: "Allows an investigator to evade blows." },
      { ord: 1, heading_path: "4. Skills › Skill List › Listen (20%)", page_from: 68, page_to: 68, text: "Measures the ability to interpret sound." },
      { ord: 2, heading_path: "4. Skills › Skill List › Stealth (20%)", page_from: 76, page_to: 76, text: "The art of moving quietly." },
    ];
    expect((await call("POST", `/admin/campaigns/${c}/rules/chunks`, { doc_id: docId, chunks })).status).toBe(200);

    const calls = mockLlm(() => CATALOGUE);
    const start = await call("POST", `/admin/campaigns/${c}/rollables`, { sources: [{ doc_id: docId, page_from: 60, page_to: 80 }] });
    expect(start.status).toBe(202);
    await drainJobs(env.CAMPAIGN.get(env.CAMPAIGN.idFromName(c)));
    expect(calls.at(-1)!.system).toContain("valore base");
    const cat = (await call("GET", `/admin/campaigns/${c}/rollables`)).data.rollables;
    expect(cat.abilita.map((a: { nome: string }) => a.nome)).toEqual(["Listen", "Dodge", "Stealth", "Flying"]);
    expect(cat.abilita[1].base).toBe("DEX/2");
    expect(cat.issues).toEqual([
      { nome: "Flying", message: "valore base 99 non trovato nelle pagine" },
      { nome: "Bad Table", message: "«lots» non è un tiro di dadi" },
    ]);
    expect(cat.tabelle).toEqual([expect.objectContaining({ nome: "Table VII: Bouts of Madness—Real Time", dadi: "1d10", durata: { dadi: "1d10", unita: "round" } })]);
    expect(cat.approved_at).toBeNull();

    // The admin removes the invented skill, approves; the edit withdrew any earlier approval.
    const edited = await call("PUT", `/admin/campaigns/${c}/rollables`, { ...cat, abilita: cat.abilita.slice(0, 3) });
    expect(edited.data.rollables.issues).toEqual([]);
    await call("POST", `/admin/campaigns/${c}/rollables/approve`);

    await call("POST", `/matches/${m}/seats/${ada}/claim`, { display_name: "Riccardo" }, as(KEY_A));
    const roll = async (q: string) => (await call("POST", `/matches/${m}/messages`, { content: `/roll ${q}` }, as(KEY_A))).data.messages[0].content;
    expect(await roll("Ascoltare")).toMatch(/^Tiro di Ada Ferri, Listen \(base\) 20: /);
    expect(await roll("Dodge")).toMatch(/^Tiro di Ada Ferri, Dodge \(base\) 35: /); // half of DEX 70
    expect(await roll("Furtività")).toMatch(/^Tiro di Ada Ferri, Stealth 40: /); // on the sheet: its value wins
    expect(await roll("Destrezza")).toMatch(/^Tiro di Ada Ferri, DEX 70: /);
    expect(await roll("Sanità")).toMatch(/^Tiro di Ada Ferri, SAN \d+: /); // the Master asks «Sanità» of a sheet that says SAN
    expect((await call("POST", `/matches/${m}/messages`, { content: "/roll Volare" }, as(KEY_A))).status).toBe(400);
    expect(await roll("1d10 # Attacco di follia in tempo reale (Tabella VII)")).toMatch(/^Tiro di Ada Ferri, Attacco di follia in tempo reale \(Tabella VII\): 1d10 \(\d+\) = \d+ → .+/); // the table named in the note gives the meaning (cards, 20/12/2026)
    // One roll for the table and its duration, with what the result means.
    await runInDurableObject(env.MATCH.get(env.MATCH.idFromName(m)), async (i: MatchDO) => {
      i.rng = scriptedRng([7, 4, 5, 5]);
    });
    const table = (await call("POST", `/matches/${m}/messages`, { content: "/roll tabella Attacco di follia in tempo reale (Tabella VII)" }, as(KEY_A))).data.messages[0];
    expect(table.content).toBe("Tiro di Ada Ferri, Attacco di follia in tempo reale (Tabella VII): 1d10 (7) = 7 → Riga inventata alta. Durata: 1d10 (4) = 4 round.");
    expect(table.roll).toMatchObject({ kind: "table", total: 7, meaning: "Riga inventata alta", duration: { total: 4, unit: "round" }, status: "final" });
    expect((await call("POST", `/matches/${m}/messages`, { content: "/roll tabella Volo" }, as(KEY_A))).status).toBe(400);
    expect(await roll("Stealth difficile # per non farsi sentire")).toMatch(/^Tiro di Ada Ferri, per non farsi sentire: Stealth 40 \(prova difficile\): /);

    // Every skill is on the character: with points from the sheet, the others at base value computed on it.
    const view = (await call("GET", `/matches/${m}/characters/${ada}`, undefined, as(KEY_A))).data;
    expect(view.roll_options).toContainEqual(expect.objectContaining({ kind: "tabella", insert: "tabella Attacco di follia in tempo reale (Tabella VII)", label: "Attacco di follia in tempo reale (Tabella VII): 1d10 + durata 1d10 round" }));
    expect(view.base_skills).toEqual([
      { nome: "Listen", nome_it: "Ascoltare", value: 20 },
      { nome: "Dodge", nome_it: "Schivare", value: 35 },
    ]);
    const admin = (await call("GET", `/admin/campaigns/${c}/characters/${ada}`)).data;
    expect(admin.render_full).toMatch(/\nAbilità al valore base: Ascoltare \(Listen\) 20; Schivare \(Dodge\) 35$/);
    expect(admin.render_short).not.toContain("valore base");
  });
});

describe("a new template version for sheets already imported (Riccardo, 19/12/2026)", () => {
  it("computes maxima from characteristics, defaults Luck to 50 and keeps verified sheets verified", async () => {
    const { c, m } = await setup();
    const { ada, bruno } = await importTwo(c);
    const sheet = (await call("GET", `/admin/campaigns/${c}/characters/${ada}`)).data.sheet;
    expect((await call("PUT", `/admin/campaigns/${c}/characters/${ada}/sheet`, { data: sheet.data, verify: true })).status).toBe(200);
    // Bruno's sheet has no Luck.
    const b = (await call("GET", `/admin/campaigns/${c}/characters/${bruno}`)).data.sheet;
    b.data.derivati.luck = null;
    await call("PUT", `/admin/campaigns/${c}/characters/${bruno}/sheet`, { data: b.data, verify: false });

    const t2 = structuredClone(TEMPLATE);
    const der = t2.groups.find((g: { key: string }) => g.key === "derivati");
    der.fields.find((f: { key: string }) => f.key === "hp_max").derived = "floor((con + 50) / 10)";
    der.fields.find((f: { key: string }) => f.key === "luck").default = 50;
    expect((await call("PUT", `/admin/campaigns/${c}/sheet-template`, t2)).data.version).toBe(2);
    expect((await call("GET", `/admin/campaigns/${c}/sheet-template`)).data.outdated).toBe(2);

    const up = await call("POST", `/admin/campaigns/${c}/sheet-template/upgrade-sheets`);
    expect(up.data).toEqual({ upgraded: 2, unverified: [] });
    expect((await call("GET", `/admin/campaigns/${c}/sheet-template`)).data.outdated).toBe(0);
    const after = (await call("GET", `/admin/campaigns/${c}/characters/${ada}`)).data;
    expect(after.sheet).toMatchObject({ version: 3, template_version: 2 });
    expect(after.sheet.verified_at).not.toBeNull();
    expect(after.sheet.data.derivati.hp_max).toBe(11); // (CON 60 + 50) / 10, as printed: HP 11

    await call("POST", `/matches/${m}/seats/${bruno}/claim`, { display_name: "Riccardo" }, as(KEY_A));
    const view = (await call("GET", `/matches/${m}/characters/${bruno}`, undefined, as(KEY_A))).data;
    expect(view.state["derivati.luck"]).toBe(50);
    expect(view.render).toMatch(/PF 11\/11/);

    // A formula that disagrees with the printed value is flagged, and the sheet needs a new check.
    const t3 = structuredClone(t2);
    t3.groups.find((g: { key: string }) => g.key === "derivati").fields.find((f: { key: string }) => f.key === "hp_max").derived = "floor(con / 5)";
    await call("PUT", `/admin/campaigns/${c}/sheet-template`, t3);
    expect((await call("POST", `/admin/campaigns/${c}/sheet-template/upgrade-sheets`)).data.unverified).toEqual(["Ada Ferri"]);
  });
});

describe("Luck and pushed rolls (rulebook pp. 84–86, 99; Riccardo, 19/12/2026)", () => {
  /** The next d100: units die first, then the tens die (faces 1–10). */
  async function dice(m: string, faces: number[]) {
    await runInDurableObject(env.MATCH.get(env.MATCH.idFromName(m)), async (i: MatchDO) => {
      i.rng = scriptedRng(faces);
    });
  }

  it("lets the player accept, spend Luck or push a failed check, and only on their own rolls", async () => {
    const { c, m } = await setup();
    const { ada, bruno } = await importTwo(c);
    await call("POST", `/matches/${m}/seats/${ada}/claim`, { display_name: "Riccardo" }, as(KEY_A));
    await call("POST", `/matches/${m}/seats/${bruno}/claim`, { display_name: "Luca" }, as(KEY_B));
    const roll = async (q: string) => (await call("POST", `/matches/${m}/messages`, { content: `/roll ${q}` }, as(KEY_A))).data.messages[0];
    const decide = (id: number, body: unknown, key = KEY_A) => call("POST", `/matches/${m}/rolls/${id}`, body, as(key));

    // Stealth 40, rolled 65: a failure that waits for the choice.
    await dice(m, [6, 7]);
    const first = await roll("Stealth");
    expect(first.roll).toMatchObject({ total: 65, target: 40, level: "failure", status: "pending", kind: "skill", tens: [6], units: 5 });
    expect(first.roll.choices).toEqual({
      luck: [{ level: "regular", cost: 25 }, { level: "hard", cost: 45 }, { level: "extreme", cost: 57 }],
      can_push: true,
    });
    expect((await decide(first.roll.id, { choice: "accept" }, KEY_B)).status).toBe(403);
    const poor = await decide(first.roll.id, { choice: "luck", level: "extreme" });
    expect(poor.status).toBe(400);
    expect(poor.data.message).toBe("servono 57 punti Fortuna, ne hai 55");
    const lucky = await decide(first.roll.id, { choice: "luck", level: "regular" });
    expect(lucky.status).toBe(200);
    expect(lucky.data.roll).toMatchObject({ status: "final", outcome: "success", level: "regular", luck_spent: 25, choices: null });
    expect(lucky.data.messages[0].content).toBe("Ada Ferri spende 25 punti Fortuna: Stealth 65 → 40, successo normale → riuscita (Fortuna 55 → 30).");
    const sheet = await call("GET", `/matches/${m}/characters/${ada}`, undefined, as(KEY_A));
    expect(sheet.data.state["derivati.luck"]).toBe(30);
    expect(sheet.data.history[0]).toMatchObject({ key: "derivati.luck", source: "luck", reason: "Fortuna spesa su Stealth" });
    expect((await decide(first.roll.id, { choice: "accept" })).status).toBe(400);

    // Rolled 89: pushed, with what the character does; the second roll stands, without Luck.
    await dice(m, [10, 9]);
    const second = await roll("Stealth");
    expect(second.roll.total).toBe(89);
    expect((await decide(second.roll.id, { choice: "push" })).data.message).toBe("scrivi come forzi la situazione");
    // Phase 4: the Master writes the warning; a provider refusal (no retry) leaves the generic one.
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ error: "no" }), { status: 400 }));
    const asked = await decide(second.roll.id, { choice: "push", reason: "Striscio sotto le finestre, senza badare al fango" });
    expect(asked.data.roll).toMatchObject({ status: "push_requested", push_reason: "Striscio sotto le finestre, senza badare al fango" });
    expect(asked.data.roll.push_warning).toMatch(/mano libera/);
    expect(asked.data.roll.choices).toMatchObject({ can_push: false });
    expect((await decide(second.roll.id, { choice: "push_cancel" })).data.roll.status).toBe("pending");
    await decide(second.roll.id, { choice: "push", reason: "Striscio sotto le finestre" });
    await dice(m, [1, 2]);
    const pushed = await decide(second.roll.id, { choice: "push_confirm" });
    expect(pushed.data.roll.status).toBe("pushed");
    expect(pushed.data.messages[0].content).toBe("Tiro forzato di Ada Ferri, Stealth 40: 1d100 (decine 10; unità 0 → 10), successo difficile → riuscita.");
    expect(pushed.data.messages[0].roll).toMatchObject({ status: "final", pushed_from: second.roll.id, total: 10, choices: null });

    // Luck rolls take neither Luck nor a push; plain dice never wait; a new roll settles the one waiting.
    await dice(m, [10, 10, 3]);
    expect((await roll("Fortuna")).roll).toMatchObject({ kind: "luck", status: "final" });
    expect((await roll("1d6")).roll).toMatchObject({ kind: "dice", status: "final" });
    await dice(m, [10, 10]);
    expect((await roll("Stealth")).roll).toMatchObject({ level: "fumble", status: "final", choices: null });
    await dice(m, [10, 9, 2, 1]);
    const waiting = await roll("Stealth");
    expect(waiting.roll.status).toBe("pending");
    const before = (await call("GET", `/matches/${m}/messages?after=0`, undefined, as(KEY_B))).data;
    await roll("Stealth");
    const after = (await call("GET", `/matches/${m}/messages?after=${before.messages.at(-1).id}&rolls_rev=${before.rolls_rev}`, undefined, as(KEY_B))).data;
    expect(after.rolls.map((r: { id: number; status: string }) => [r.id, r.status])).toEqual([[waiting.roll.id, "final"], [waiting.roll.id + 1, "final"]]);
    expect(after.messages[0].roll.level).toBe("critical");
    expect(after.messages[0].roll.choices).toBeNull();
  });
});
