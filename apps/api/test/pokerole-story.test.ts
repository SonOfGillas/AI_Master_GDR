import { env, runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { MatchDO } from "../src/do/match";
import { Engine, makeBook, type Dice, type Option } from "../src/games/pokerole/battle";
import { seal, sealBonus, sealDice } from "../src/games/pokerole/capture";
import type { ItemEntry, MoveEntry, SpeciesEntry } from "../src/games/pokerole/data";
import { foeCount, foeRank, outcomeOf, trainingPoints, typesOf } from "../src/games/pokerole/encounters";
import { inWords, onlyFacts, parse, PlanSchema, staysDown, wrong } from "../src/games/pokerole/plan";
import type { PokemonDraft, TrainerDraft } from "../src/games/pokerole/rules";
import { PokeroleSettingsSchema } from "../src/games/pokerole/settings";
import { told } from "../src/match/repeats";
import { drainJobs } from "./helpers/jobs";

// The story (docs/PIANO_POKEROLE.md, phase 5). Every creature, place and person here is invented; the model is a stand-in.

const player = () => [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, "0")).join("");
async function call(method: string, path: string, body?: unknown, playerKey?: string) {
  const headers: Record<string, string> = playerKey ? { "x-player-key": playerKey } : { "x-admin-key": "test-admin-key" };
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await exports.default.fetch(new Request(`https://api.test${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : null };
}

const move = (id: string, over: Partial<MoveEntry> = {}): MoveEntry => ({
  id, name: id, type: "fuoco", category: "fisica", power: "2", accuracy: { text: "Forza + Rissa", traits: ["forza"], skills: ["rissa"] },
  damage: "Forza + 2", effect: "Bersaglio Singolo.", flavour: "", maneuver: false, page: 1, ...over,
});
const species = (over: Partial<SpeciesEntry> = {}): SpeciesEntry => ({
  id: "brumotto", num: 1, name: "Brumotto", form: null, full_name: "Brumotto", region: "Prova", types: ["fuoco", "volante"],
  attributes: { forza: [2, 4], destrezza: [1, 3], vitalita: [2, 4], speciale: [2, 5], percezione: [1, 3] },
  hp: 3, rank: "iniziale", stage: "base", evolution_time: "medio", evolution_how: null, height_m: 0.4, weight_kg: 6, category: "Pokémon Nebbia",
  description: "Vive nella nebbia.", family: [1], abilities: ["passofelpato"], portrait: null, sprite: null, page: 9, starter: true,
  moves: [["graffio-caldo", "iniziale"], ["soffio", "iniziale"], ["finta", "principiante"], ["brace", "principiante"], ["colpo-d-ala", "principiante"], ["nebbione", "principiante"], ["incendio", "avanzato"]], ...over,
});
const MOVES = [
  move("graffio-caldo"), move("soffio", { type: "normale", category: "supporto", power: "-", damage: "-", accuracy: { text: "Grazia + Fascino", traits: ["grazia"], skills: ["fascino"] } }),
  move("finta"), move("brace", { category: "speciale", damage: "Speciale + 2", accuracy: { text: "Speciale + Incanalare", traits: ["speciale"], skills: ["incanalare"] } }),
  move("colpo-d-ala", { type: "volante" }), move("nebbione", { type: "acqua" }), move("incendio"),
];
const byId = Object.fromEntries(MOVES.map((m) => [m.id, m]));
const settings = (over = {}) => PokeroleSettingsSchema.parse(over);

const ada = (over: Partial<TrainerDraft> = {}): TrainerDraft => ({
  name: "Ada Ferri", idea: "Guardiana del faro", background: "", age: "adolescente", nature: "calma",
  attributes: { vitalita: 2, destrezza: 2 }, social: { classe: 2, acume: 2 }, skills: { rissa: 2, lancio: 2, evasione: 2, natura: 2, empatia: 2 }, goals: ["Vedere l'isola di nebbia"], ...over,
});
const brumotto = (over: Partial<PokemonDraft> = {}): PokemonDraft => ({
  species: "brumotto", nickname: "Fumo", nature: "allegra", attributes: { speciale: 1, percezione: 1 }, social: { grazia: 2 },
  skills: { incanalare: 2, rissa: 2, evasione: 2, contrasto: 2, allerta: 2 }, moves: ["graffio-caldo", "soffio", "finta", "brace", "colpo-d-ala"], ...over,
});

const item = (id: string, over = {}): ItemEntry => ({ id, name: id, description: "Serve in viaggio.", effect: null, price: 100, rarity: null, held: false, page: 1, ...over });

afterEach(() => vi.restoreAllMocks());

async function game() {
  const r = await call("POST", "/admin/campaigns", { title: "Isole di prova", game: "pokerole3" });
  const c = r.data.campaign.id as string;
  const m = r.data.match.id as string;
  const put = async (kind: string, rows: { id: string }[]) =>
    expect((await call("POST", `/admin/campaigns/${c}/pokerole/entries`, { kind, entries: rows.map((data) => ({ hash: "aaaaaaaa", data })) })).status).toBe(200);
  await put("moves", MOVES);
  await put("abilities", [{ id: "passofelpato", name: "Passofelpato", description: "Non fa rumore.", effect: "Un dado in più.", exclusive: false, page: 2 } as { id: string }]);
  await put("items", [item("corda"), item("spruzzo", { effect: "4 Unità", price: 700 }), item("sfera", { effect: "4 dadi", price: 200 }), item("ciondolo", { price: null, held: true }), item("astronave", { price: 9_000 })]);
  await put("species", [species(), species({ id: "granchione", num: 2, name: "Granchione", full_name: "Granchione", types: ["acqua"], starter: undefined }), species({ id: "nebulone", num: 3, name: "Nebulone", full_name: "Nebulone", types: ["acqua"], category: "La scheda non contiene niente.", starter: undefined })]);
  const inv = await call("POST", `/admin/campaigns/${c}/invites`);
  const [a, b] = [player(), player()];
  await call("POST", "/join", { campaign_id: c, invite_token: inv.data.token, display_name: "Lia" }, a);
  await call("POST", "/join", { campaign_id: c, invite_token: inv.data.token, display_name: "Teo" }, b);
  return { c, m, a, b, base: `/matches/${m}/pokerole` };
}
const body = (over = {}) => ({ trainer: ada(), pokemon: brumotto(), purchases: [{ item: "spruzzo", qty: 2 }, { item: "sfera", qty: 2 }, { item: "corda", qty: 1 }], ...over });

type Role = "scenario" | "plan" | "prep" | "planner" | "narrator" | "battle" | "summary" | "oog";
interface Asked { role: Role; system: string; user: string }
const SCENARIO = {
  titolo: "La nebbia di Punta Nera", premessa: "Qualcuno spegne i fari.", verita: "SEGRETO-VERITA", inizio: { luogo: "Molo di Punta Nera", momento: "mattina", situazione: "Il faro è spento.", gancio: "Ada ne è la guardiana." },
  capitoli: [
    { titolo: "Il faro spento", luogo: "Punta Nera", cosa_succede: "SEGRETO-UNO", situazioni: ["Il molo è vuoto"], indizi: ["Orme di pece"], incontri: ["Granchione tra gli scogli"], passaggio: "trovano la grotta" },
    { titolo: "La grotta delle lampade", cosa_succede: "SEGRETO-DUE", passaggio: "" },
  ],
  luoghi: [{ nome: "Grotta delle lampade", tipo: "grotta", cosa_c_e: "Lampade rubate.", segreto: "SEGRETO-GROTTA" }], persone: [{ nome: "Orsola", ruolo: "barcaiola", vuole: "partire", nasconde: "SEGRETO-ORSOLA", voce: "secca" }],
  gruppi: [{ nome: "La banda", vuole: "il buio", come: "di notte" }], palestre: [], sorprese: ["SEGRETO-SORPRESA"], finale: "SEGRETO-FINALE",
};
const LONG = {
  punto_della_storia: "SEGRETO-PIANO", agende_png: [{ nome: "Orsola", agenda: "SEGRETO-AGENDA" }], orologi: [{ nome: "Il buio", passi_fatti: 0, passi_totali: 2, cosa_succede_alla_fine: "SEGRETO-BUIO", avanza_quando: "passa una notte", segnali: ["un faro in meno"] }],
  colpi_di_scena: [], semi: [], fili_pg: [{ pg: "Ada Ferri", filo: "il faro", prossimo_aggancio: "SEGRETO-AGGANCIO" }], divergenze: [], indicazioni_medio: ["Mostrare la pece"], indicazioni_turno: ["SEGRETO-ORA"], ritmo: "calmo",
};
const scene = (id: string, over = {}) => ({ id, titolo: `Scena ${id}`, capitolo: 1, scopo: "", cosa_succede: `SEGRETO-SCENA-${id}`, cosa_mostrare: [], indizi: [{ cosa: `SEGRETO-INDIZIO-${id}`, come: "", essenziale: true, alternative: [] }], png: [], incontri: [`INCONTRO-${id}`], segreti: [], tiri_probabili: [], uscite: [{ se: "vanno avanti", verso: `s${Number(id.slice(1)) + 1}` }], ...over });
const PREP = { dove_siamo: "Al molo.", obiettivo_sessione: "Trovare la grotta.", scene: [scene("s1"), scene("s2"), scene("s3", { capitolo: 2 }), scene("s4", { capitolo: 2, uscite: [] })], scena_corrente: "s1", reazioni_previste: [], ritmo: "", note_per_il_master: "" };
let n = 0;
/** Words never used before: a plan that says something new. */
const fresh = () => Array.from({ length: 5 }, () => Array.from({ length: 7 }, (_, i) => "bcdfglmnprstv"[(n++ * 7 + i * 3) % 13]! + "aeiou"[(n + i) % 5]!).join("").slice(0, 9)).join(" ");
const plan = (over = {}, who = ["Ada Ferri"]) => ({ giocate: who.map((chi) => ({ chi, cosa_cambia: fresh() })), fatti: [`Succede che ${fresh()}.`], scena: { luogo: "Molo di Punta Nera", momento: "mattina", ambiente: "acqua" }, chiusura: "La barca aspetta.", ...over });

function model(answers: Partial<Record<Role, (a: Asked) => unknown>> = {}) {
  const asked: Asked[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    const [system, user] = (JSON.parse(String(init?.body)).messages as { content: string }[]).map((m) => m.content) as [string, string];
    const role: Role = system.includes("lo scenario segreto di tutta") ? "scenario" : system.includes("COMPITO: scrivi il master plan") ? "plan" : system.includes("COMPITO: prepara la prossima sessione") ? "prep" : system.includes("COMPITO: non narrare") ? "planner" : system.includes("racconta questo turno") ? "narrator" : system.includes("Racconti un round") ? "battle" : system.includes("Tieni la memoria") ? "summary" : "oog";
    const a = { role, system, user };
    asked.push(a);
    const def: Record<Role, () => unknown> = {
      scenario: () => SCENARIO, plan: () => LONG, prep: () => PREP, planner: () => plan(), narrator: () => `Sul molo ${fresh()}.`, battle: () => "Le due creature si studiano.",
      summary: () => ({ riassunto: "Ada cerca le lampade rubate dal faro di Punta Nera.", episodio: "Ada ha perlustrato il molo.", fatti: ["Le lampade sono sparite"] }), oog: () => "Tira e scopri.",
    };
    const out = await (answers[role] ?? def[role])(a);
    if (out instanceof Response) return out;
    return Response.json({ choices: [{ message: { content: typeof out === "string" ? out : JSON.stringify(out) }, finish_reason: "stop" }], usage: { prompt_tokens: 100, completion_tokens: 10 }, model: "m" });
  });
  return asked;
}

/** A match with Ada (and Bruno), the story already open. */
async function story(answers: Parameters<typeof model>[0] = {}, two = false) {
  const g = await game();
  const ta = (await call("POST", `${g.base}/trainer`, body(), g.a)).data.trainers[0];
  if (two) await call("POST", `${g.base}/trainer`, body({ trainer: ada({ name: "Bruno Neri" }), pokemon: brumotto({ nickname: "Cenere" }) }), g.b);
  const asked = model(answers);
  const stub = env.MATCH.get(env.MATCH.idFromName(g.m));
  // Every die is a 6, everywhere.
  await runInDurableObject(stub, (i: MatchDO) => {
    i.pkRng = () => 0.99;
    (i as unknown as { fights: { rng: () => number } }).fights.rng = () => 0.99;
  });
  const drain = () => drainJobs(stub);
  const act = (b: object, key = g.a) => call("POST", `${g.base}/story`, b, key);
  const admin = (b: object) => call("POST", `/admin/matches/${g.m}/pokerole/story`, b);
  const view = async (key = g.a) => (await call("GET", `${g.base}/story`, undefined, key)).data;
  const table = async (key = g.a) => (await call("GET", g.base, undefined, key)).data.trainers.find((t: any) => t.mine);
  const turn = async (text: string, key = g.a) => {
    const r = await act({ do: "say", text }, key);
    expect(r.status, JSON.stringify(r.data)).toBe(200);
    await drain();
    return view(key);
  };
  expect((await admin({ do: "start", notes: "Un faro spento." })).status).toBe(200);
  await drain();
  return { ...g, ta, asked, stub, drain, act, admin, view, table, turn };
}
const last = (v: any, role = "master") => v.messages.filter((m: any) => m.role === role).at(-1);

describe("rules of the story", () => {
  it("the telling of a round gets no numbers, but keeps what came of each roll", () => {
    expect(inWords("Fumo usa Testata. Precisione: 1 successo su 2, 1 tolto: non riesce.")).toBe("Fumo usa Testata. Non riesce.");
    expect(inWords("Fumo usa Testata. Precisione: 3 successi su 2.")).toBe("Fumo usa Testata. Ci riesce.");
    expect(inWords("Testata colpisce Granchione: 2 danni. Resiste con 1 PS!")).toBe("Testata colpisce Granchione: un colpo netto. Resiste per un soffio!");
    expect(inWords("La Ball trema… Sigillo: 1 successo su 4, 2 perché è indebolito. Granchione si libera.")).toBe("La Ball trema… Granchione si libera.");
    expect(inWords("Fumo si rotola a terra: 2 successi, in tutto 3 su 4.")).toBe("Fumo si rotola a terra.");
  });

  it("Balls: what each is worth, and what a weakened one adds", () => {
    const s = seal(item("x", { effect: "4 dadi" }))!;
    expect(s).toEqual({ dice: 4, by: null, sure: false, happy: false });
    expect(seal(item("x", { effect: "Cura 2 PS" }))).toBeNull();
    expect(seal(item("x", { effect: "Cattura automatica" }))!.sure).toBe(true);
    const by = (description: string) => seal(item("x", { effect: "4 dadi*", description }))!;
    const m = { weight: 60 };
    expect(sealDice(by("Un dado in più ogni 25Kg."), m, 3, 1, 0)).toBe(6);
    expect(sealDice(by("Più forte di notte."), m, 3, 1, 9)).toBe(13);
    expect(sealDice({ dice: 9, by: "timer", sure: false, happy: false }, m, 3, 3, 0)).toBe(5);
    const st = (hp: number, status = {}) => sealBonus({ hp, max: 8, status });
    expect([st(8), st(4), st(1), st(4, { sonno: { n: 1, got: 0 }, veleno: { n: 2, got: 0 } }), st(0, { sonno: { n: 1, got: 0 } })]).toEqual([0, 1, 2, 3, 0]);
  });

  it("opponents fit the team, training follows the ranks, a disaster is three short", () => {
    const t = [{ rank: "standard" as const, hp: 0 }, { rank: "principiante" as const, hp: 3 }];
    expect([foeRank(t, "facile"), foeRank(t, "normale"), foeRank(t, "estremo")]).toEqual(["iniziale", "principiante", "avanzato"]);
    expect([foeCount(1, 6, "normale"), foeCount(2, 6, "difficile"), foeCount(3, 2, "facile")]).toEqual([1, 3, 2]);
    const p = { mine: "principiante" as const, strongest: "principiante" as const, foes: 1, won: true, lost: false, standing: true };
    expect([trainingPoints(p), trainingPoints({ ...p, standing: false }), trainingPoints({ ...p, strongest: "iniziale", won: false, lost: true }), trainingPoints({ ...p, strongest: "avanzato", foes: 2 }), trainingPoints({ ...p, won: false })]).toEqual([3, 2, 1, 7, 0]);
    expect([outcomeOf(3, 1), outcomeOf(1, 1), outcomeOf(0, 2), outcomeOf(0, 3)]).toEqual(["critico", "riuscito", "fallito", "disastro"]);
    expect(typesOf("foresta", true)).toContain("spettro");
    expect(typesOf("foresta", false)).not.toContain("spettro");
  });

  it("a plan is read with patience, and sent back when the scene stays the same", () => {
    const r = parse(PlanSchema, { giocate: [{ chi: "Ada Ferri", cosa_cambia: "La botola cede e scopre una scala." }, 7], tiri: [{ chi: "Ada" }], fatti: "La botola cede.", incontro: {}, lotta: null, ore: "8", premi: [{ chi: "Ada", tipo: "castello" }], inventato: 1 });
    if (!r.ok) throw new Error(r.error);
    expect(r.value).toMatchObject({ tiri: [], fatti: ["La botola cede."], incontro: null, ore: 8, premi: [] });
    expect(r.value.giocate).toHaveLength(1);
    expect(wrong(r.value, ["Ada Ferri"], [], false)).toBeNull();
    expect(wrong(r.value, ["Ada Ferri", "Bruno Neri"], [], false)).toContain("manca Bruno Neri");
    expect(wrong(r.value, ["Ada Ferri"], told(["La botola cede e scopre una scala di pietra."]), false)).toContain("lascia la scena com'era");
  });

  it("nobody is told as down, or caught, when it is not so", () => {
    const text = "Fumo scatta in avanti. Granchione sviene sulla sabbia! La Ball si chiude con uno scatto. Il vento cala.";
    expect(onlyFacts(text, ["Fumo", "Granchione"], false)).toBe("Fumo scatta in avanti. Il vento cala.");
    expect(onlyFacts(text, ["Fumo"], true)).toBe(text);
    expect(staysDown("Fumo colpisce. Granchione cade, ma si rialza deciso.", ["Granchione"])).toBe("Fumo colpisce. Granchione è a terra.");
    expect(staysDown("Granchione cade e non si rialza.", ["Granchione"])).toBe("Granchione cade e non si rialza.");
    expect(staysDown("Fumo cade, ma si rialza.", [])).toBe("Fumo cade, ma si rialza.");
  });

  it("the engine: a Ball costs the trainer's action, holds, slips or breaks", () => {
    const dex = { species: {}, moves: byId, abilities: {}, items: { sfera: item("sfera", { effect: "4 dadi" }) } };
    const mon = (id: string, rank: "iniziale" | "avanzato") => ({ id, pokemon: { ...brumotto({ moves: ["graffio-caldo"] }), rank, happiness: 2, loyalty: 2 }, species: species(), ability: null, held: null });
    const fight = (rank: "iniziale" | "avanzato", face: () => number) => {
      const dice: Dice = { dice: (k) => Array.from({ length: k }, face), pick: () => 0 };
      return Engine.start("wild", [{ name: "Ada", trainer: { name: "Ada", medicine: 1, athletics: 1, throwing: 3 }, mons: [mon("a", "iniziale")], bag: [{ id: "sfera", qty: 2, doses: null }] }, { name: "x", trainer: null, mons: [mon("w", rank)] }], makeBook(dex), settings(), dice);
    };
    const mine = (e: Engine) => {
      for (let i = 0; i < 20 && e.b.ask!.side !== 0; i++) e.choose(1, { type: e.b.ask!.options.some((o: Option) => o.type === "finish") ? "finish" : "take" });
      return e.b.ask!.options.find((o) => o.type === "ball");
    };
    let e = fight("iniziale", () => 6);
    expect(mine(e)).toMatchObject({ item: "sfera", dice: 3, need: 1, seal: 4, wants: 3, bonus: 0 });
    e.choose(0, { type: "ball", item: "sfera" });
    expect(e.b.caught).toEqual({ mon: "w", item: "sfera", fainted: false });
    expect(e.b.over!.winner).toBe(0);
    expect(e.b.sides[0].bag[0]!.qty).toBe(1);
    // Four successes on eight: it breaks. All misses: it is only to be picked up.
    e = fight("avanzato", () => 6);
    mine(e);
    e.choose(0, { type: "ball", item: "sfera" });
    expect([e.b.caught, e.b.sides[0].thrown, e.b.sides[0].bag[0]!.qty]).toEqual([undefined, undefined, 1]);
    e = fight("iniziale", () => 1);
    mine(e);
    e.choose(0, { type: "ball", item: "sfera" });
    expect([e.b.caught, e.b.sides[0].thrown]).toEqual([undefined, ["sfera"]]);
  });
});

describe("the story in a match", () => {
  it("begins from the admin's few lines; the outline stays secret", async () => {
    const s = await story();
    expect(s.asked.map((a) => a.role)).toEqual(["scenario", "plan", "prep", "planner", "narrator"]);
    expect(s.asked[0]!.user).toContain("Un faro spento.");
    const v = await s.view();
    expect(v).toMatchObject({ told: true, scene: { place: "Molo di Punta Nera" }, round: { phase: "giocate", waiting: ["Ada Ferri"], me: true } });
    expect(last(v).content).toContain("Sul molo");
    expect(JSON.stringify(v)).not.toContain("SEGRETO");
    // The narrator never sees it either: what it does not know it cannot spoil.
    expect(s.asked[4]!.user).not.toContain("SEGRETO");
    expect(s.asked[3]!.user).toContain("SEGRETO-GROTTA");
    expect((await call("GET", `/admin/matches/${s.m}/pokerole/story`, undefined, s.a)).status).toBe(401);
    expect((await call("GET", `/admin/matches/${s.m}/pokerole/story`)).data.scenario.titolo).toBe("La nebbia di Punta Nera");
    expect((await s.admin({ do: "start" })).status).toBe(400);
    expect((await call("DELETE", `${s.base}/trainer`, undefined, s.a)).data.message).toContain("la storia è cominciata");
  });

  it("dice first: nothing is told until they are thrown, then everything once", async () => {
    let turn = 0;
    const s = await story({ planner: () => (++turn === 2 ? { tiri: [{ chi: "Ada Ferri", con: "Fumo", attributo: "Percezione", abilita: "Allerta", difficolta: 2, per: "per notare che la botola è aperta" }], fatti: ["Non si deve leggere"] } : plan()) });
    let v = await s.turn("Mando Fumo a guardare dietro le casse");
    expect(s.asked.filter((a) => a.role === "narrator")).toHaveLength(1);
    expect(last(v).content).toBe("Serve un tiro a Fumo (Ada Ferri), per notare qualcosa.");
    expect(v.checks).toEqual([expect.objectContaining({ mine: true, dice: 4, need: 2, label: "Percezione + Allerta", done: null })]);
    expect(v.round).toMatchObject({ phase: "tiri", waiting: ["Ada Ferri"] });
    expect((await s.act({ do: "say", text: "Aspetto" })).data.message).toContain("prima fai il tiro");
    expect((await s.act({ do: "roll", check: "altro" })).status).toBe(404);
    await s.act({ do: "roll", check: v.checks[0].id, will: true });
    await s.drain();
    v = await s.view();
    expect((await s.table()).team[0].will.now).toBe(4);
    const p = s.asked.filter((a) => a.role === "planner").at(-1)!.user;
    expect(p).toContain("Mando Fumo a guardare dietro le casse");
    expect(p).toContain("riuscito alla grande");
    expect(v.checks).toEqual([]);
    expect(v.round.phase).toBe("giocate");
    // Undone, the play goes with its dice, and the point of will comes back.
    expect((await s.act({ do: "undo" })).status).toBe(200);
    v = await s.view();
    expect(v.messages.some((m: any) => m.content.includes("dietro le casse"))).toBe(false);
    expect(v.checks).toEqual([]);
    expect((await s.table()).team[0].will.now).toBe(5);
    expect(v.messages.filter((m: any) => m.role === "master")).toHaveLength(1);
  });

  it("the Master waits for everybody; a plan that changes nothing is asked again", async () => {
    let bad = true;
    const s = await story({ planner: (a) => (a.user.includes("Ada Ferri: Salgo") && bad ? ((bad = false), plan({}, ["Ada Ferri"])) : plan({}, ["Ada Ferri", "Bruno Neri"])) }, true);
    let v = await s.turn("Salgo sulla barca");
    expect(v.round).toMatchObject({ waiting: ["Bruno Neri"], declared: ["Ada Ferri"], me: false, spoken: true });
    expect(s.asked).toHaveLength(5);
    v = await s.turn("Sciolgo la cima", s.b);
    const planners = s.asked.filter((a) => a.role === "planner");
    expect(planners).toHaveLength(3);
    expect(planners.at(-1)!.user).toContain("manca Bruno Neri");
    expect(v.round.declared).toEqual([]);
    // Everyone passes: the Master is not called.
    const calls = s.asked.length;
    await s.act({ do: "pass" });
    await s.act({ do: "pass" }, s.b);
    await s.drain();
    expect(s.asked).toHaveLength(calls);
    // The admin does not wait.
    await s.act({ do: "say", text: "Remo verso il largo" });
    expect((await s.act({ do: "proceed" })).status).toBe(400);
    expect((await s.admin({ do: "proceed" })).status).toBe(200);
    await s.drain();
    expect(s.asked.length).toBeGreaterThan(calls);
  });

  it("meet, fight, catch, go on: with the real team, bag and money", async () => {
    let step = 0;
    const s = await story({ planner: () => (++step === 2 ? plan({ incontro: { chi: "Ada", specie: ["Creatura Inesistente", "Granchione"], livello: "facile" }, fatti: [`Creatura Inesistente emerge, ${fresh()}.`] }) : plan()) });
    let v = await s.turn("Cerco qualcuno tra gli scogli");
    expect(v.encounters).toEqual([expect.objectContaining({ mine: true, kind: "wild", count: 1, fighting: false })]);
    const name = v.encounters[0].name as string;
    // The telling knows who is really there, and never the outline.
    const told = s.asked.filter((a) => a.role === "narrator").at(-1)!.user;
    expect(told).toContain(`${name} selvatico`);
    expect(told).not.toContain("Creatura Inesistente");
    // Nobody but her may answer it.
    expect((await s.act({ do: "fight" }, s.b)).status).toBe(403);
    expect((await s.act({ do: "fight", team: [] })).status).toBe(200);
    expect((await s.act({ do: "fight", team: [] })).status).toBe(409);
    expect((await s.act({ do: "say", text: "Parlo" })).data.message).toContain("stai lottando");
    expect((await call("POST", `${s.base}/bag`, { item: "sfera", from: "piccola", to: "grande", qty: 1 }, s.a)).data.message).toContain("durante una lotta");
    const fightAct = (b: object) => call("POST", `${s.base}/story/battle`, b, s.a);
    let b = (await call("GET", `${s.base}/story/battle`, undefined, s.a)).data.battle;
    // A companion watches, without the choices.
    expect((await call("GET", `${s.base}/story/battle/${s.ta.id}`, undefined, s.b)).data.battle).toMatchObject({ ask: null, can_undo: false });
    for (let i = 0; i < 30 && b.ask?.kind !== "act"; i++) b = (await fightAct({ do: "choose", seq: b.seq, choice: { type: "take" } })).data.battle;
    const ball = b.ask.options.find((o: any) => o.type === "ball");
    expect(ball).toMatchObject({ item: "sfera", qty: 2, seal: 4 });
    expect((await fightAct({ do: "close", seq: b.seq })).status).toBe(400);
    b = (await fightAct({ do: "choose", seq: b.seq, choice: { type: "ball", item: "sfera" } })).data.battle;
    expect(b.over).toMatchObject({ result: "won", caught: true });
    // One can still think again, until the battle is left.
    const seq = b.seq;
    expect((await fightAct({ do: "undo", seq })).data.battle.over).toBeNull();
    b = (await fightAct({ do: "choose", seq: seq - 1, choice: { type: "ball", item: "sfera" } })).data.battle;
    await s.drain();
    expect((await call("GET", `${s.base}/story/battle`, undefined, s.a)).data.battle.tells).toHaveLength(1);
    const round = s.asked.filter((a) => a.role === "battle").at(-1)!;
    expect(round.user).not.toContain("SEGRETO");
    expect(round.system.length + round.user.length).toBeLessThan(6_000);
    expect((await fightAct({ do: "close", seq: b.seq })).data.battle).toBeNull();
    await s.drain();
    const me = await s.table();
    expect(me.team).toHaveLength(2);
    expect(me.team[1].species).toBe(name);
    expect(me.bag.find((i: any) => i.id === "sfera").qty).toBe(1);
    v = await s.view();
    expect(v.encounters).toEqual([]);
    expect(v.messages.find((m: any) => m.meta?.battle)!.meta.battle).toMatchObject({ result: "catturato", tells: [{ round: 1 }], trained: [{ name: "Fumo", points: 2 }] });
    expect(s.asked.filter((a) => a.role === "planner").at(-1)!.user).toContain("è catturato e ora è con Ada Ferri");
    const sheet = (await call("GET", `${s.base}/pokemon/${me.team[1].id}`, undefined, s.a)).data;
    expect(sheet).toMatchObject({ happiness: 2, loyalty: 1 });
    // The same turn told again changes nothing else; undone, the catch never happened.
    expect((await s.act({ do: "again" })).status).toBe(200);
    await s.drain();
    expect((await s.table()).team).toHaveLength(2);
    expect((await s.act({ do: "undo" })).status).toBe(200);
    const back = await s.table();
    expect([back.team.length, back.bag.find((i: any) => i.id === "sfera").qty]).toEqual([1, 2]);
    expect((await s.view()).encounters).toEqual([]);
  });

  it("a legendary one does not turn up in an ordinary encounter", async () => {
    const wild = (livello: string) => plan({ incontro: { chi: "Ada Ferri", specie: ["Nebulone"], livello } });
    const s = await story({ planner: ({ user }) => (user.split("<azione>")[1]!.includes("fondo") ? wild("estremo") : user.split("<azione>")[1]!.includes("riva") ? wild("normale") : plan()) });
    expect((await s.turn("Cerco a riva")).encounters[0].name).not.toBe("Nebulone");
    expect((await s.turn("Scendo sul fondo")).encounters[0].name).toBe("Nebulone");
  });

  it("losing: the team stays hurt, the Center heals it only where there is one", async () => {
    let step = 0;
    const s = await story({ planner: () => (++step === 2 ? plan({ lotta: { chi: "Ada Ferri", avversario: "Bastiano, un pescatore", specie: ["Granchione"], quanti: 3, livello: "normale", obbligata: true } }) : step === 3 ? plan({ premi: [{ chi: "Ada", tipo: "soldi", quanti: 90 }] }) : step === 4 ? plan({ scena: { luogo: "Porto Vecchio", centro: true, negozio: true }, ore: 1 }) : plan()) });
    let v = await s.turn("Provoco il pescatore");
    // One Pokémon able to fight: one opponent, whatever was asked.
    expect(v.encounters).toEqual([expect.objectContaining({ kind: "trainer", name: "Bastiano", count: 1, forced: true, species: null })]);
    await s.act({ do: "fight", team: [], reactions: "incassa" });
    const battle = async () => (await call("GET", `${s.base}/story/battle`, undefined, s.a)).data.battle;
    let b = await battle();
    for (let i = 0; i < 60 && !b.over; i++) b = (await call("POST", `${s.base}/story/battle`, { do: "choose", seq: b.seq, choice: { type: "finish" } }, s.a)).data.battle;
    expect(b.over.result).toBe("lost");
    await call("POST", `${s.base}/story/battle`, { do: "close", seq: b.seq }, s.a);
    await s.drain();
    let me = await s.table();
    // The money of a battle comes with the battle, never again with its telling.
    expect([me.team[0].hp.now, me.money]).toEqual([0, 100]);
    expect(s.asked.filter((a) => a.role === "planner").at(-1)!.user).toContain("Tutta la squadra è esausta");
    expect((await s.act({ do: "center" })).data.message).toContain("non c'è un Centro");
    expect((await call("GET", `${s.base}/story/shop`, undefined, s.a)).status).toBe(400);
    v = await s.turn("Corro al porto");
    expect(v.scene).toMatchObject({ center: true, shop: true });
    expect((await s.act({ do: "center" })).status).toBe(200);
    // Half the price for what is sold, and never more than one has.
    expect((await call("GET", `${s.base}/story/shop`, undefined, s.a)).data.entries.map((x: any) => x.id)).toContain("sfera");
    await s.act({ do: "trade", action: "sell", item: "sfera", qty: 2, pocket: "piccola" });
    expect((await s.act({ do: "trade", action: "buy", item: "spruzzo", qty: 1 })).status).toBe(400);
    expect((await s.act({ do: "trade", action: "sell", item: "sfera", qty: 1, pocket: "piccola" })).status).toBe(400);
    me = await s.table();
    expect([me.team[0].hp, me.money]).toEqual([{ now: 5, max: 5 }, 300]);
  });

  it("prizes, goals and friends come through the server, within limits", async () => {
    let step = 0;
    const s = await story({ planner: () => {
      step++;
      if (step === 2) return plan({ premi: [{ chi: "Ada", tipo: "soldi", quanti: 5_000 }, { chi: "Ada", tipo: "strumento", cosa: "corda", quanti: 9 }, { chi: "Ada", tipo: "strumento", cosa: "astronave" }], traguardi: [{ chi: "Ada", numero: 1 }], incontro: { chi: "Ada", specie: ["Granchione"], livello: "facile" }, ricorda: ["Orsola deve un favore ad Ada"] });
      if (step === 3) return plan({ chiudi_incontri: [{ chi: "Ada", esito: "si_unisce" }] });
      return plan();
    } });
    let v = await s.turn("Aiuto Orsola");
    let me = await s.table();
    expect([me.money, me.bag.find((i: any) => i.id === "corda").qty, me.bag.some((i: any) => i.id === "astronave"), me.goals_done]).toEqual([1_100, 4, false, [0]]);
    v = await s.turn("Le offro da mangiare");
    expect(s.asked.filter((a) => a.role === "planner").at(-1)!.user).toContain("Orsola deve un favore");
    me = await s.table();
    expect(me.team).toHaveLength(2);
    expect(v.encounters).toEqual([]);
  });

  it("an answer that never comes can be tried again, without doing things twice", async () => {
    let broken = false;
    const s = await story({ planner: () => plan({ premi: [{ chi: "Ada", tipo: "soldi", quanti: 50 }] }), narrator: () => (broken ? new Response("{}", { status: 400 }) : `Sul molo ${fresh()}.`) });
    broken = true;
    let v = await s.turn("Busso alla porta");
    expect(v.turn.status).toBe("failed");
    const before = (await s.table()).money;
    expect((await s.act({ do: "say", text: "Ancora" })).status).toBe(200);
    broken = false;
    await s.act({ do: "undo" });
    v = await s.turn("Busso più forte");
    expect(v.turn.status).toBe("done");
    expect((await s.table()).money).toBe(before + 50);
  });

  it("every twelve turns the story is summed up; out of game nothing moves", async () => {
    const s = await story();
    for (let i = 0; i < 11; i++) await s.turn(`Faccio la cosa ${i}`);
    expect(s.asked.filter((a) => a.role === "summary")).toHaveLength(1);
    await s.turn("Riparto");
    const p = s.asked.filter((a) => a.role === "planner").at(-1)!.user;
    expect(p).toContain("Ada cerca le lampade rubate");
    await s.act({ do: "ask", text: "Come si cattura?" });
    await s.drain();
    const v = await s.view();
    expect(last(v, "oog_answer").content).toBe("Tira e scopri.");
    expect(v.round.declared).toEqual([]);
    expect(s.asked.at(-1)!.user).not.toContain("SEGRETO");
  }, 30_000);

  it("a medicine and a stop at the Center told in the story really happen, and only then", async () => {
    const s = await story({
      planner: ({ user }) => {
        const said = user.split("<azione>")[1] ?? "";
        if (said.includes("spruzzo")) return plan({ usa: [{ chi: "Ada", strumento: "Spruzzo", su: "Brumotto" }, { chi: "Ada", strumento: "Astronave", su: "Brumotto" }] });
        return plan({ cura: ["Ada Ferri"], ...(said.includes("Entro") ? { scena: { luogo: "Centro", momento: "sera", centro: true } } : {}) });
      },
    });
    const hurt = (hp: number) => runInDurableObject(s.stub, (_: MatchDO, st) => { st.storage.sql.exec("UPDATE pk_pokemon SET data_json = json_set(data_json, '$.hp', ?)", hp); });
    const full = (await s.table()).team[0].hp.max;
    await hurt(full - 2);
    const v = await s.turn("Curo Brumotto con lo spruzzo.");
    expect(v.messages.filter((m: any) => m.meta?.event === "treat").map((m: any) => m.content)).toEqual(["Ada Ferri usa spruzzo su Fumo: recupera 2 PS."]);
    let t = await s.table();
    expect([t.team[0].hp.now, t.bag.find((i: any) => i.id === "spruzzo")]).toEqual([full, expect.objectContaining({ qty: 2, doses: 6, heals: true })]);
    // Where there is no Center, nobody heals.
    await hurt(1);
    await s.turn("Cerco un Centro.");
    expect((await s.table()).team[0].hp.now).toBe(1);
    await s.turn("Entro e li faccio curare.");
    expect((await s.table()).team[0].hp.now).toBe(full);
    // By hand, from the bag; a bottle finished leaves the bag. Taken back with the turn, like the rest.
    await hurt(full - 3);
    const id = t.team[0].id;
    expect((await s.act({ do: "treat", item: "spruzzo", pokemon: id })).status).toBe(200);
    t = await s.table();
    expect([t.team[0].hp.now, t.bag.find((i: any) => i.id === "spruzzo").qty]).toEqual([full, 1]);
    expect((await s.act({ do: "treat", item: "spruzzo", pokemon: id })).status).toBe(400);
    expect((await s.act({ do: "treat", item: "corda", pokemon: id })).status).toBe(400);
  });

  const wide = (m: string) => ({
    plan: async () => (await call("GET", `/admin/matches/${m}/master-plan`)).data,
    prep: async () => (await call("GET", `/admin/matches/${m}/session-prep`)).data,
  });
  const count = (asked: Asked[], role: Role) => asked.filter((a) => a.role === role).length;

  it("three levels: the whole scenario, the plan over it, the scenes; a turn gets the chapter and the scene under way", async () => {
    const s = await story();
    const [, plan1, prep1, turn1] = s.asked;
    for (const x of ["SEGRETO-VERITA", "SEGRETO-DUE", "SEGRETO-FINALE", "Un faro spento."]) expect(plan1!.user).toContain(x);
    expect(prep1!.user).toContain("Mostrare la pece");
    for (const x of ["SEGRETO-UNO", "SEGRETO-ORA", "SEGRETO-AGGANCIO", "SEGRETO-SCENA-s1", "SEGRETO-INDIZIO-s1", "INCONTRO-s1", "[il_buio]"]) expect(turn1!.user).toContain(x);
    for (const x of ["SEGRETO-VERITA", "SEGRETO-DUE", "SEGRETO-FINALE"]) expect(turn1!.user).not.toContain(x);
    const w = wide(s.m);
    expect((await w.plan())).toMatchObject({ pending: false, fronts: [{ id: "il_buio", passi_fatti: 0, passi_totali: 2 }], versions: [{ trigger: "start" }] });
    expect((await w.prep())).toMatchObject({ prep: { current_scene: "s1", trigger: "inizio" }, off_plan: 0 });
    for (const p of ["master-plan", "session-prep"]) expect((await call("GET", `/admin/matches/${s.m}/${p}`, undefined, s.a)).status).toBe(401);
    expect(JSON.stringify(await s.view())).not.toContain("SEGRETO");
  });

  it("the admin's own scenario is read whole, and kept", async () => {
    const g = await game();
    await call("POST", `${g.base}/trainer`, body(), g.a);
    const asked = model();
    const stub = env.MATCH.get(env.MATCH.idFromName(g.m));
    expect((await call("POST", `/admin/matches/${g.m}/pokerole/story`, { do: "start", script: "Il guardiano dorme.\nTESTO-IN-FONDO" })).status).toBe(200);
    await drainJobs(stub);
    for (const i of [0, 1, 2]) expect(asked[i]!.user).toContain("TESTO-IN-FONDO");
    expect(asked[3]!.user).not.toContain("TESTO-IN-FONDO");
  });

  it("scenes and clocks move with the turns, and go back with them", async () => {
    const s = await story({ planner: ({ user }) => plan(user.split("<azione>")[1]!.includes("Dormo") ? { ore: user.includes("un attimo") ? 0 : 8, scena_preparata: "s2", fronti: [{ id: "il_buio" }, { id: "il_buio" }, { id: "altro" }] } : {}) });
    const w = wide(s.m);
    await s.turn("Dormo sul molo");
    expect([(await w.prep()).prep.current_scene, (await w.plan()).fronts[0].passi_fatti]).toEqual(["s2", 1]);
    // A few minutes move no clock.
    await s.turn("Dormo un attimo");
    expect((await w.plan()).fronts[0].passi_fatti).toBe(1);
    expect(s.asked.filter((a) => a.role === "planner").at(-1)!.user).toContain("SEGRETO-INDIZIO-s2");
    await s.act({ do: "undo" });
    await s.act({ do: "undo" });
    expect([(await w.prep()).prep.current_scene, (await w.plan()).fronts[0].passi_fatti]).toEqual(["s1", 0]);
    // A clock at its end: the plan is thought again, and the scenes after it. Undone, both go.
    await s.turn("Dormo sul molo");
    await s.turn("Dormo ancora");
    expect([count(s.asked, "plan"), count(s.asked, "prep")]).toEqual([2, 2]);
    expect(s.asked.filter((a) => a.role === "plan").at(-1)!.user).toContain("orologio è arrivato alla fine");
    expect((await w.plan()).fronts[0].passi_fatti).toBe(2);
    await s.act({ do: "undo" });
    expect([(await w.plan()).versions.length, (await w.prep()).versions.length, (await w.plan()).fronts[0].passi_fatti]).toEqual([1, 1, 1]);
  });

  it("off the prepared scenes: new ones, and a new plan when they ask for it", async () => {
    let preps = 0;
    const s = await story({ planner: () => plan({ scena_preparata: "fuori" }), prep: () => (++preps === 2 ? { ...PREP, rifare_lungo_termine: { serve: true, motivo: "vanno in montagna" } } : PREP) });
    for (let i = 0; i < 5; i++) await s.turn(`Mi allontano ${i}`);
    expect(count(s.asked, "prep")).toBe(1);
    await s.turn("Mi allontano ancora");
    expect([count(s.asked, "prep"), count(s.asked, "plan")]).toEqual([3, 2]);
    expect(s.asked.filter((a) => a.role === "plan").at(-1)!.user).toContain("vanno in montagna");
  }, 30_000);

  it("by hand, with notes; what is locked stays; an answer that cannot be read stops nothing", async () => {
    let bad = false;
    const s = await story({ plan: () => (bad ? "niente" : { ...LONG, ritmo: fresh() }), prep: () => (bad ? "niente" : PREP) });
    const w = wide(s.m);
    const cur = (await w.plan()).plan.plan;
    expect((await call("PUT", `/admin/matches/${s.m}/master-plan`, { plan: { ...cur, ritmo: "Lento come il mare" }, locked: { fields: ["ritmo"], items: [] } })).status).toBe(200);
    expect((await call("POST", `/admin/matches/${s.m}/master-plan/update`)).status).toBeLessThan(300);
    await s.drain();
    expect((await w.plan()).plan.plan.ritmo).toBe("Lento come il mare");
    expect((await call("POST", `/admin/matches/${s.m}/session-prep`, { notes: "Stasera la grotta" })).data.pending).toBe("admin");
    await s.drain();
    expect(s.asked.at(-1)!.user).toContain("Stasera la grotta");
    expect((await w.prep()).prep.notes).toBe("Stasera la grotta");
    bad = true;
    await call("POST", `/admin/matches/${s.m}/session-prep`, { notes: null });
    await s.drain();
    expect(await w.prep()).toMatchObject({ pending: null, error: expect.stringContaining("non era un JSON") });
    await call("POST", `/admin/matches/${s.m}/master-plan/update`);
    await s.drain();
    expect((await w.plan()).pending).toBe(false);
    expect((await call("GET", `/admin/matches/${s.m}/pokerole/story`)).data.plan_error).toContain("non era un JSON");
    expect((await s.turn("Vado avanti")).turn.status).toBe("done");
  });

  it("a beginning that breaks halfway goes on from there", async () => {
    let bad = true;
    const s = await story({ prep: () => (bad ? "niente" : PREP) });
    expect((await s.view()).turn.status).toBe("failed");
    bad = false;
    await s.admin({ do: "retry" });
    await s.drain();
    expect((await s.view()).told).toBe(true);
    expect([count(s.asked, "scenario"), count(s.asked, "plan"), count(s.asked, "prep")]).toEqual([1, 1, 3]);
  });

  it("nobody waits while the next scenes are being prepared", async () => {
    let slow = false;
    const s = await story({ prep: async () => {
      while (slow) await new Promise((r) => setTimeout(r, 20));
      return PREP;
    } });
    slow = true;
    await call("POST", `/admin/matches/${s.m}/session-prep`, { notes: null });
    const alarm = runInDurableObject(s.stub, (i: MatchDO) => i.alarm());
    await vi.waitFor(() => expect(count(s.asked, "prep")).toBe(2));
    await s.act({ do: "say", text: "Vado avanti" });
    await vi.waitFor(async () => expect(await s.view()).toMatchObject({ turn: { status: "done", mode: "narrative" } }), { timeout: 5_000 });
    expect((await wide(s.m).prep()).pending).toBe("admin");
    slow = false;
    await alarm;
    expect(await wide(s.m).prep()).toMatchObject({ pending: null, prep: { trigger: "admin", version: 2 } });
  });
});
