import { env, runInDurableObject } from "cloudflare:test";
import { Scale } from "../src/games/pokerole/balance";
import { exports } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { MatchDO } from "../src/do/match";
import { apart, loadPeople } from "../src/match/registry";
import { updatePurposes } from "../src/match/stakes";
import { Engine, makeBook, type Dice, type Option } from "../src/games/pokerole/battle";
import { seal, sealBonus, sealDice } from "../src/games/pokerole/capture";
import type { ItemEntry, MoveEntry, SpeciesEntry } from "../src/games/pokerole/data";
import { foeCount, foeRank, outcomeOf, trainerCheck, trainingPoints, typesOf } from "../src/games/pokerole/encounters";
import { notHere, animalIn, calledBalls, wantsContest, withoutAnimals, inWords, onlyFacts, parse, PlanSchema, staysDown, whole, wrong, ScenarioSchema } from "../src/games/pokerole/plan";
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

async function game(more: Record<string, { id: string }[]> = {}) {
  const r = await call("POST", "/admin/campaigns", { title: "Isole di prova", game: "pokerole3" });
  const c = r.data.campaign.id as string;
  const m = r.data.match.id as string;
  const put = async (kind: string, rows: { id: string }[], hash = "aaaaaaaa") =>
    expect((await call("POST", `/admin/campaigns/${c}/pokerole/entries`, { kind, entries: rows.map((data) => ({ hash, data })) })).status).toBe(200);
  await put("moves", MOVES);
  await put("abilities", [{ id: "passofelpato", name: "Passofelpato", description: "Non fa rumore.", effect: "Un dado in più.", exclusive: false, page: 2 } as { id: string }]);
  await put("items", [item("corda"), item("spruzzo", { effect: "4 Unità", price: 700 }), item("sfera", { effect: "4 dadi", price: 200 }), item("ciondolo", { price: null, held: true }), item("astronave", { price: 9_000 })]);
  await put("species", [species(), species({ id: "granchione", num: 2, name: "Granchione", full_name: "Granchione", types: ["acqua"], starter: undefined }), species({ id: "nebulone", num: 3, name: "Nebulone", full_name: "Nebulone", types: ["acqua"], category: "La scheda non contiene niente.", starter: undefined })]);
  for (const [kind, rows] of Object.entries(more)) await put(kind, rows, "bbbbbbbb");
  const inv = await call("POST", `/admin/campaigns/${c}/invites`);
  const [a, b, third] = [player(), player(), player()];
  await call("POST", "/join", { campaign_id: c, invite_token: inv.data.token, display_name: "Lia" }, a);
  await call("POST", "/join", { campaign_id: c, invite_token: inv.data.token, display_name: "Teo" }, b);
  const join = () => call("POST", "/join", { campaign_id: c, invite_token: inv.data.token, display_name: "Zoe" }, third);
  return { c, m, a, b, third, join, base: `/matches/${m}/pokerole` };
}
const body = (over = {}) => ({ trainer: ada(), pokemon: brumotto(), purchases: [{ item: "spruzzo", qty: 2 }, { item: "sfera", qty: 2 }, { item: "corda", qty: 1 }], ...over });

type Role = "agendas" | "try" | "moment" | "scenario" | "plan" | "prep" | "planner" | "narrator" | "battle" | "evolution" | "summary" | "oog" | "road" | "god" | "goals" | "research" | "intro" | "intro_sheet" | "intro_read" | "intro_check";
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
const ROAD = {
  persone: [{ nome: "Mirta", chi_e: "Postina con gli stivali pieni di fango.", vuole: "ritrovare una lettera", pokemon: ["Nebulone"] }],
  segreto: { titolo: "La tana sotto la quercia", cosa: "SEGRETO-STRADA una tana piena di bottoni lucidi.", come: "seguendo le orme" },
  missione: { titolo: "La lettera perduta", chi: "Mirta", richiesta: "Ritrovare la lettera volata nel prato.", compiuta_quando: "Mirta ha di nuovo la lettera", premio: "Spruzzo" },
};
const SHEET = {
  segreti: ["Il guardiano nasconde le lampade nella grotta"], contesto: "Un'isola di pescatori. La nebbia copre il porto da giorni.", luoghi: [{ nome: "Il molo", pubblico: "Legno vecchio e barche ferme." }, { nome: "La grotta", pubblico: "SPOILER-LUOGO" }],
  persone: [{ nome: "Orsola", pubblico: "guardiana" }], ingressi: ["Chi lavora al porto."], limiti: [], adesso: "",
};
/** What the check says of each line: `no` is what it does not let through. */
const verdicts = (user: string, no?: string) => Array.from(user.split("<da_controllare>").at(-1)!.matchAll(/^(\d+)\. (.*)$/gm), (x) => ({ riga: Number(x[1]), esito: no && x[2]!.includes(no) ? "spoiler" : "ok" }));
const talk = (over = {}) => ({ risposta: "La nebbia copre il porto da giorni, e le barche restano ferme. Da dove vuoi partire?", proposte: ["Lavoro al porto"], inizio: null, ...over });
const START = { luogo: "Molo di Punta Nera", situazione: "Aspetta la prima barca del mattino.", legame: "Conosce la barcaiola.", sa: ["Il faro è spento"] };
let n = 0;
/** Words never used before: a plan that says something new. */
const fresh = () => Array.from({ length: 5 }, () => Array.from({ length: 7 }, (_, i) => "bcdfglmnprstv"[(n++ * 7 + i * 3) % 13]! + "aeiou"[(n + i) % 5]!).join("").slice(0, 9)).join(" ");
const STAKES = { perche: "La botola può cedere", se_riesce: "Trova la scala nascosta sotto le assi", se_fallisce: "Le assi cedono e il rumore sveglia il guardiano" };
/** A Master who gives a reason for how hard each battle is, as asked. */
const weighed = (over: object) => Object.fromEntries(Object.entries(over).map(([k, x]) => [k, ["incontro", "lotta", "secondo_fronte"].includes(k) && x ? { perche_livello: "È un momento di passaggio", ...x } : x]));
const plan = (over: object = {}, who = ["Ada Ferri"]) => ({ giocate: who.map((chi) => ({ chi, cosa_cambia: fresh() })), fatti: [`Succede che ${fresh()}.`], scena: { luogo: "Molo di Punta Nera", momento: "mattina", ambiente: "acqua" }, chiusura: "La barca aspetta.", ...weighed(over) });

function model(answers: Partial<Record<Role, (a: Asked) => unknown>> = {}) {
  const asked: Asked[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    const [system, user] = (JSON.parse(String(init?.body)).messages as { content: string }[]).map((m) => m.content) as [string, string];
    const role: Role = system.includes("controlli le persone che contano nella storia") ? "agendas" : system.includes("tenta qualcosa che non è una mossa") ? "try" : system.includes("Dai voce a chi lotta contro") ? "moment" : system.includes("a tu per tu con un giocatore") ? "intro" : system.includes("dietro le quinte") ? (user.includes("SCRIVI LA SCHEDA") ? "intro_sheet" : user.includes("CONTROLLA LA SCHEDA") ? "intro_read" : "intro_check") : system.includes("strumento di correzione") ? "god" : system.includes("Sei l'archivista del Master") ? "research" : system.includes("Proponi traguardi") ? "goals" : system.includes("rende unica una strada") ? "road" : system.includes("lo scenario segreto di tutta") ? "scenario" : system.includes("COMPITO: scrivi il master plan") ? "plan" : system.includes("COMPITO: prepara la prossima sessione") ? "prep" : system.includes("COMPITO: non narrare") ? "planner" : system.includes("racconta questo turno") ? "narrator" : system.includes("Racconti un round") ? "battle" : system.includes("racconta un'evoluzione") ? "evolution" : system.includes("Tieni la memoria") ? "summary" : "oog";
    const a = { role, system, user };
    asked.push(a);
    const def: Record<Role, () => unknown> = {
      agendas: () => ({ agende: [] }),
      try: () => ({ possibile: true, attributo: "Grinta", abilita: "Intimidire", difficolta: 1, scopo: "per farla arrabbiare", effetto: "disturbo", contro: "Granchione", rischio: "scoperto", se_riesce: "Mirta stringe i pugni e perde il filo.", se_fallisce: "Mirta ride." }), moment: () => ({ voci: [{ chi: "Mirta", battuta: "Ancora in piedi? Bene.", gesto: "si rimbocca le maniche" }], scelta: "attacca" }),
      scenario: () => SCENARIO, plan: () => LONG, prep: () => PREP, planner: () => plan(), narrator: () => `Sul molo ${fresh()}.`, battle: () => "Le due creature si studiano.", evolution: () => "Una luce avvolge Fumo.",
      summary: () => ({ riassunto: "Ada cerca le lampade rubate dal faro di Punta Nera.", episodio: "Ada ha perlustrato il molo.", fatti: ["Le lampade sono sparite"] }), oog: () => "Tira e scopri.", god: () => ({ risposta: "Non cambio niente.", operazioni: [] }), road: () => ROAD, goals: () => ({ proposte: [] }), research: () => ({ sezioni: [], cerca: [] }), intro: () => talk(), intro_sheet: () => SHEET, intro_read: () => ({ righe: verdicts(user) }), intro_check: () => ({ righe: verdicts(user), trama: user.split("<da_controllare>").at(-1)!.includes("[inizio]") ? "SEGRETO-TRAMA" : "" }),
    };
    const out = await (answers[role] ?? def[role])(a);
    if (out instanceof Response) return out;
    return Response.json({ choices: [{ message: { content: typeof out === "string" ? out : JSON.stringify(out) }, finish_reason: "stop" }], usage: { prompt_tokens: 100, completion_tokens: 10 }, model: "m" });
  });
  return asked;
}

/** A match with Ada (and Bruno), the story already open. */
async function story(answers: Parameters<typeof model>[0] = {}, two: boolean | 3 = false, o: { more?: Parameters<typeof game>[0]; trainer?: Partial<TrainerDraft>; /** Kept by name, as before phase 6 of the ids. */ old?: boolean } = {}) {
  const g = await game(o.more);
  const ta = (await call("POST", `${g.base}/trainer`, body(o.trainer ? { trainer: ada(o.trainer) } : {}), g.a)).data.trainers[0];
  if (two) await call("POST", `${g.base}/trainer`, body({ trainer: ada({ name: "Bruno Neri" }), pokemon: brumotto({ nickname: "Cenere" }) }), g.b);
  if (two === 3) {
    await g.join();
    expect((await call("POST", `${g.base}/trainer`, body({ trainer: ada({ name: "Carla Rossi" }), pokemon: brumotto({ nickname: "Cenerino" }) }), g.third)).status).toBeLessThan(300);
  }
  const asked = model(answers);
  const stub = env.MATCH.get(env.MATCH.idFromName(g.m));
  // Every die is a 6, everywhere.
  await runInDurableObject(stub, (i: MatchDO) => {
    i.pkRng = () => 0.99;
    (i as unknown as { fights: { rng: () => number } }).fights.rng = () => 0.99;
  });
  if (o.old) await runInDurableObject(stub, (_i, st) => byName(st.storage.sql));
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

  it("a telling cut by its limit ends at a whole sentence", () => {
    expect(whole("Granchione arretra. «Ancora!» E alla fine Bru")).toBe("Granchione arretra. «Ancora!»");
    expect(whole("Granchione arretra. Poi sorride.")).toBe("Granchione arretra. Poi sorride.");
    expect(whole("Granchione arretra e")).toBe("Granchione arretra e");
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
    expect(e.b.caught).toEqual([{ mon: "w", item: "sfera", fainted: false, team: 0 }]);
    expect(e.b.over!.winner).toBe(0);
    expect(e.b.teams[0]!.bag[0]!.qty).toBe(1);
    // Four successes on eight: it breaks. All misses: it is only to be picked up.
    e = fight("avanzato", () => 6);
    mine(e);
    e.choose(0, { type: "ball", item: "sfera" });
    expect([e.b.caught, e.b.teams[0]!.thrown, e.b.teams[0]!.bag[0]!.qty]).toEqual([undefined, undefined, 1]);
    e = fight("iniziale", () => 1);
    mine(e);
    e.choose(0, { type: "ball", item: "sfera" });
    expect([e.b.caught, e.b.teams[0]!.thrown]).toEqual([undefined, ["sfera"]]);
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

  it("is told as long as it needs: the plan says it, the beginning is never short", async () => {
    let size: unknown = 3;
    const s = await story({ planner: () => plan({ lunghezza: size }) });
    const told = () => s.asked.filter((a) => a.role === "narrator").at(-1)!.user;
    expect(told()).toContain("Lunghezza indicativa: 8 su 10, circa 330 parole. È un'indicazione, non un limite");
    await s.turn("Guardo il mare");
    expect(told()).toContain("Lunghezza indicativa: 3 su 10, qualche riga, circa 80 parole.");
    size = "lunghissima";
    await s.turn("Salgo in cima al faro");
    expect(told()).toContain("Lunghezza indicativa: 10 su 10, circa 550 parole o più.");
  });

  it("dice first: nothing is told until they are thrown, then everything once", async () => {
    let turn = 0;
    const s = await story({ planner: () => (++turn === 2 ? { tiri: [{ ...STAKES, chi: "Ada Ferri", con: "Fumo", attributo: "Percezione", abilita: "Allerta", difficolta: 2, per: "per notare che la botola è aperta" }], fatti: ["Non si deve leggere"] } : plan()) });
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

  it("two players against a pack: each says how they go in, answers in their own time, and it is settled for both", async () => {
    let step = 0;
    const both = ["Ada Ferri", "Bruno Neri"];
    const s = await story({ planner: () => (++step === 2 ? plan({ incontro: { chi: "tutti", specie: ["Granchione"], quanti: 6, livello: "facile", campo: "nebbia" } }, both) : plan({}, both)) }, true);
    await s.act({ do: "say", text: "Cerco qualcuno tra gli scogli" });
    let v = await s.turn("Vado con lei", s.b);
    // Two able Pokémon: never more than three, whatever was asked.
    expect(v.encounters).toHaveLength(1);
    expect(v.encounters[0]).toMatchObject({ mine: true, trainer: "Ada Ferri e Bruno Neri", kind: "wild", count: 3, challenge: expect.stringContaining("Si vede poco") });
    expect(s.asked.filter((a) => a.role === "narrator").at(-1)!.user).toContain("3 Granchione selvatici");
    const tb = (await s.table(s.b)).id;
    // One is ready: it does not start yet.
    expect((await s.act({ do: "fight", team: [], reactions: "incassa" })).status).toBe(200);
    v = await s.view(s.b);
    expect([v.fight, v.encounters[0].party.map((p: any) => p.ready)]).toEqual([null, [true, false]]);
    expect((await s.act({ do: "fight", team: [], reactions: "incassa" }, s.b)).status).toBe(200);
    const see = async (key: string) => (await call("GET", `${s.base}/story/battle`, undefined, key)).data.battle;
    const act = (key: string, b: object) => call("POST", `${s.base}/story/battle`, b, key);
    let [a, b] = [await see(s.a), await see(s.b)];
    expect([a.id === b.id, a.foe.actives.length, a.allies.map((x: any) => x.name), b.allies.map((x: any) => x.name)]).toEqual([true, 3, ["Bruno Neri"], ["Ada Ferri"]]);
    // Of a companion's only the bar.
    expect(typeof a.allies[0].mons[0].hp).toBe("number");
    // Only one of them is asked, and the story waits for that one alone.
    expect([a, b].filter((x) => x.ask)).toHaveLength(1);
    const [now, other] = a.ask ? [s.a, s.b] : [s.b, s.a];
    const [me, you] = a.ask ? [a, b] : [b, a];
    expect(you.waits).toBe(a.ask ? "Ada Ferri" : "Bruno Neri");
    expect((await s.view()).round).toMatchObject({ phase: "lotta", waiting: [you.waits] });
    expect((await act(other, { do: "choose", seq: you.seq, choice: { type: "finish" } })).status).toBe(400);
    // One takes back only one's own.
    const next = (await act(now, { do: "choose", seq: me.seq, choice: { type: "finish" } })).data.battle;
    expect(next.can_undo).toBe(true);
    expect((await act(other, { do: "undo", seq: next.seq })).data.message).toContain("di un compagno");
    // Bruno has to go: the server plays for him, and Ada goes on alone until the end.
    expect((await s.admin({ do: "auto", trainer: tb, on: true })).status).toBe(200);
    for (let i = 0; i < 200; i++) {
      a = await see(s.a);
      if (a.over) break;
      expect([a.waits, !!a.ask]).toEqual([null, true]);
      const o = a.ask.options.find((x: any) => ["move", "take"].includes(x.type) && !x.why) ?? a.ask.options.find((x: any) => ["finish", "switch"].includes(x.type));
      expect((await act(s.a, { do: "choose", seq: a.seq, choice: { type: o.type, ...(o.move ? { move: o.move } : {}), ...(o.to ? { to: o.to, when: o.when } : {}) } })).status).toBe(200);
    }
    expect(a.over).toBeTruthy();
    await s.drain();
    const round = s.asked.filter((x) => x.role === "battle").at(-1)!;
    expect(round.system.length + round.user.length).toBeLessThan(6_000);
    // Whoever closes it closes it for both, once.
    expect((await act(s.b, { do: "close", seq: (await see(s.b)).seq })).status).toBe(200);
    expect((await act(s.a, { do: "close", seq: a.seq })).status).not.toBe(200);
    await s.drain();
    v = await s.view();
    expect([v.encounters, v.fight]).toEqual([[], null]);
    const told = v.messages.filter((m: any) => m.meta?.battle);
    expect(told).toHaveLength(1);
    expect(told[0].content).toContain("Lotta di Ada Ferri e Bruno Neri contro 3 Granchione selvatici");
    expect(told[0].meta.battle.trained.map((t: any) => t.name).sort()).toEqual(["Cenere", "Fumo"]);
    expect(s.asked.filter((x) => x.role === "planner").at(-1)!.user).toContain("Ada Ferri e Bruno Neri contro");
  });

  it("a companion chooses ahead: it is played without waiting, or asked again when things have changed", async () => {
    const both = ["Ada Ferri", "Bruno Neri"];
    let step = 0;
    const s = await story({ planner: () => (++step === 2 ? plan({ incontro: { chi: "tutti", specie: ["Granchione"], quanti: 2, livello: "facile" } }, both) : plan({}, both)) }, true);
    await s.act({ do: "say", text: "Cerco qualcuno tra gli scogli" });
    await s.turn("Vado con lei", s.b);
    for (const k of [s.a, s.b]) await s.act({ do: "fight", team: [], reactions: "incassa" }, k);
    const see = async (key: string) => (await call("GET", `${s.base}/story/battle`, undefined, key)).data.battle;
    const act = (key: string, b: object) => call("POST", `${s.base}/story/battle`, b, key);
    const [a, b] = [await see(s.a), await see(s.b)];
    const [now, other, me, you] = a.ask ? [s.a, s.b, a, b] : [s.b, s.a, b, a];
    // Whoever is asked has nothing to choose ahead; the other has.
    expect([me.book, you.book.length]).toEqual([[], 1]);
    const { mon, options } = you.book[0];
    expect(options.every((o: any) => ["move", "hold", "finish", "switch", "help", "guard", "grab"].includes(o.type))).toBe(true);
    expect((await act(other, { do: "book", mon: "foe0", choices: [{ type: "finish" }] })).status).toBe(400);
    expect((await act(other, { do: "book", mon, choices: [{ type: "flee" }] })).status).toBe(400);
    const r = await act(other, { do: "book", mon, choices: [{ type: "finish" }] });
    expect(r.status, JSON.stringify(r.data)).toBe(200);
    // Next in line it has played already, else it is kept; the page of before still counts for whoever was choosing.
    const kept = r.data.battle.book[0]?.choices.length ?? 0;
    expect((await see(now)).allies[0].ready || r.data.battle.seq > you.seq).toBe(true);
    const next = await act(now, { do: "choose", seq: me.seq, choice: { type: "finish" } });
    expect(next.status, JSON.stringify(next.data)).toBe(200);
    // Nobody waited for the other: the round is over.
    expect(next.data.battle.round, `kept ${kept}`).toBe(2);
  });

  const DUEL = { chi: "tutti", avversario: "Mirta, una barcaiola", presentazione: "Mirta ha le maniche arrotolate.", battuta: "Avanti.", specie: ["Granchione", "Nebulone"], quanti: 2, livello: "facile" };
  const duel = async (over: Parameters<typeof story>[0] = {}, lotta: object = {}) => {
    const both = ["Ada Ferri", "Bruno Neri"];
    const s = await story({ planner: ({ user }) => plan(user.includes("Sfido Mirta") ? { lotta: { ...DUEL, ...lotta } } : {}, both), ...over }, true);
    await s.act({ do: "say", text: "Con Ada" }, s.b);
    await s.turn("Sfido Mirta");
    for (const k of [s.a, s.b]) expect((await s.act({ do: "fight", team: [], reactions: "incassa" }, k)).status).toBe(200);
    const see = async (key: string) => (await call("GET", `${s.base}/story/battle`, undefined, key)).data.battle;
    const go = (key: string, x: object) => call("POST", `${s.base}/story/battle`, x, key);
    /** The state as it is, changed by hand. */
    const set = (f: (b: any) => void) => runInDurableObject(s.stub, (_i: MatchDO, state) => {
      const row = state.storage.sql.exec("SELECT battle_id, seq, state_json FROM pk_battle_steps ORDER BY seq DESC LIMIT 1").one() as any;
      const st = JSON.parse(row.state_json);
      f(st);
      state.storage.sql.exec("UPDATE pk_battle_steps SET state_json = ? WHERE battle_id = ? AND seq = ?", JSON.stringify(st), row.battle_id, row.seq);
    });
    return { ...s, see, go, set };
  };

  it("words in a battle: nobody waits for them, the telling has them, a move carries them", async () => {
    const s = await duel();
    const before = await s.see(s.a);
    expect((await s.go(s.b, { do: "line", text: "  Resisti,   ci sono io! " })).status).toBe(200);
    const [a, b] = [await s.see(s.a), await s.see(s.b)];
    expect([a.seq, b.talk.lines]).toEqual([before.seq, 1]);
    expect(a.log).toContainEqual(expect.objectContaining({ kind: "said", side: 0, text: "Bruno Neri: Resisti, ci sono io!" }));
    await s.go(s.b, { do: "line", text: "Dai!" });
    expect((await s.go(s.b, { do: "line", text: "Ancora!" })).status).toBe(400);
    const [key, now] = a.ask ? [s.a, a] : [s.b, b];
    if (key === s.a) {
      const r = (await s.go(key, { do: "choose", seq: now.seq, choice: { type: "finish" }, line: "Adesso basta" })).data.battle;
      expect(r.log.map((x: any) => x.text)).toContain("Ada Ferri: Adesso basta");
    }
    for (let i = 0; i < 30 && (await s.see(s.a)).round < 2; i++) for (const k of [s.a, s.b]) {
      const v = await s.see(k);
      if (v.ask) await s.go(k, { do: "choose", seq: v.seq, choice: { type: v.ask.options.some((o: any) => o.type === "finish") ? "finish" : "take" } });
    }
    await s.drain();
    expect(s.asked.filter((x) => x.role === "battle").map((x) => x.user).join()).toMatch(/<parole>[\s\S]*Resisti, ci sono io!/);
  });

  it("an idea that is not a move: stakes first, then the dice; it costs an action, once a round, and can be taken back", async () => {
    const s = await duel();
    expect((await s.go(s.a, { do: "propose", text: "La provoco: «Tutto qui?»" })).data.battle.talk.attempt.status).toBe("asking");
    await s.drain();
    const v = await s.see(s.a);
    expect(v.talk.attempt).toMatchObject({ status: "ready", need: 1, purpose: "per farla arrabbiare" });
    // What comes of it is known after the dice (Riccardo, 29/12/2026).
    expect(Object.keys(v.talk.attempt)).not.toEqual(expect.arrayContaining(["win"]));
    expect(JSON.stringify(v)).not.toMatch(/perde il filo|dadi in meno|dado in meno/);
    expect((await s.see(s.b)).talk.attempt).toBeNull();
    const done = (await s.go(s.a, { do: "try" })).data.battle;
    expect(done.seq).toBe(v.seq + 1);
    expect(done.log.map((x: any) => x.text).join("\n")).toMatch(/Ada Ferri, per farla arrabbiare\. Grinta \+ Intimidire: \d+ success\w+ su 1: ci riesce\.\nMirta stringe i pugni[\s\S]*2 dadi in meno/);
    expect([done.talk.attempt, done.talk.why]).toEqual([null, "hai già tentato qualcosa in questo round"]);
    const back = (await s.go(s.a, { do: "undo", seq: done.seq })).data.battle;
    expect([back.seq, back.talk.attempt?.status, back.talk.why]).toEqual([v.seq, "ready", null]);
    expect((await s.go(s.a, { do: "forget" })).data.battle.talk.attempt).toBeNull();
  });

  it("what cannot be done is said, and a surrender out of place is not on offer", async () => {
    let asked = 0;
    const s = await duel({ try: () => (++asked === 1 ? { possibile: false, perche: "Le persone non volano." } : { possibile: true, attributo: "classe", abilita: "empatia", scopo: "per farla smettere", effetto: "resa", rischio: "niente", se_riesce: "Mirta ci pensa.", se_fallisce: "Mirta scuote la testa." }) });
    await s.go(s.a, { do: "propose", text: "Mi alzo in aria senza ali" });
    await s.drain();
    expect((await s.see(s.a)).talk.attempt).toMatchObject({ status: "no", note: "Le persone non volano." });
    await s.go(s.a, { do: "propose", text: "Le chiedo di smettere" });
    await s.drain();
    // First round, everyone fresh: the idea is allowed, not what it would win.
    expect(s.asked.filter((x) => x.role === "try").at(-1)!.user).not.toContain("- resa:");
    expect((await s.see(s.a)).talk.attempt).toMatchObject({ status: "ready", purpose: "per farla smettere" });
  });

  it("the opponent answers the players, once a round, and offers to stop when losing; who stops, stops for everyone", async () => {
    let n = 0;
    const s = await duel({ moment: () => (++n === 1 ? { voci: [{ chi: "Mirta", battuta: "«Non male!»", gesto: "si rimbocca le maniche." }, { chi: "Altri", battuta: "Io no." }], scelta: "difende" } : { voci: [{ chi: "", battuta: "Basta così, avete vinto." }], scelta: "resa" }) });
    await s.set((b) => { b.round = 3; });
    await s.go(s.b, { do: "line", text: "Sei brava!" });
    await s.drain();
    let v = await s.see(s.a);
    const said = (x: any) => x.log.filter((y: any) => y.kind === "said").map((y: any) => y.text);
    expect(said(v)).toEqual(["Bruno Neri: Sei brava!", "Mirta: «Non male!» Si rimbocca le maniche."]);
    expect(s.asked.find((x) => x.role === "moment")!.user).toMatch(/<carattere>[\s\S]*maniche arrotolate[\s\S]*<parole>[\s\S]*Sei brava!/);
    // One answer a round.
    await s.go(s.b, { do: "line", text: "Davvero!" });
    await s.drain();
    expect([n, v.talk.offer]).toEqual([1, null]);
    // The next round she answers again.
    await s.set((b) => { b.round = 4; });
    await s.go(s.b, { do: "line", text: "E adesso?" });
    await s.drain();
    expect(n).toBe(2);
    n = 1;
    await s.set((b) => { b.mons.foe0.hp = 1; b.mons.foe1.hp = 0; });
    await s.go(s.b, { do: "react", reactions: "incassa" });
    await s.go(s.a, { do: "line", text: "Ci fermiamo?" });
    await s.drain();
    v = await s.see(s.a);
    expect([n, v.talk.offer]).toEqual([2, { said: false, waits: ["Bruno Neri"] }]);
    v = (await s.go(s.a, { do: "offer", yes: true })).data.battle;
    expect([v.over, v.talk.offer.said]).toEqual([null, true]);
    v = (await s.go(s.b, { do: "offer", yes: true })).data.battle;
    expect(v.over).toMatchObject({ result: "won", why: "Mirta si arrende" });
    // The last word is hers, and it can no longer change anything; taken back, it was never said.
    await s.drain();
    v = await s.see(s.a);
    expect([n, v.over.result, said(v).at(-1)]).toEqual([3, "won", "Mirta: «Basta così, avete vinto.»"]);
    expect(s.asked.filter((x) => x.role === "moment").at(-1)!.user).toContain("La lotta è finita: Mirta si arrende. Ha perso.");
    const lasts = (x: any) => said(x).filter((y: string) => y.includes("Basta così")).length;
    expect(lasts(v)).toBe(3);
    const undone = (await s.go(s.b, { do: "undo", seq: v.seq })).data.battle;
    expect([undone.over, lasts(undone)]).toEqual([null, 2]);
    v = (await s.go(s.b, { do: "offer", yes: true })).data.battle;
    expect(v.over.result).toBe("won");
    await s.go(s.b, { do: "close", seq: v.seq });
    await s.drain();
    expect(s.asked.filter((x) => x.role === "planner").at(-1)!.user).toContain("Detto e fatto durante la lotta");
  });

  it("someone the story needs never gives up: said by the Master, by the scenario, or by the admin even halfway", async () => {
    const s = await duel({ moment: () => ({ voci: [{ chi: "Mirta", battuta: "Mai." }], scelta: "resa" }) }, { mai_resa: true });
    const worn = () => s.set((b) => { b.round += 3; b.mons.foe0.hp = 1; b.mons.foe1.hp = 0; });
    const speak = async () => { await s.go(s.b, { do: "line", text: "Ci fermiamo?" }); await s.drain(); return (await s.see(s.a)).talk.offer; };
    const heard = () => s.asked.filter((x) => x.role === "moment").at(-1)!.user;
    await worn();
    // The model says so anyway: nothing comes of it.
    expect(await speak()).toBeNull();
    expect(heard()).toContain("Non si arrende mai");
    expect(heard()).not.toMatch(/<scelte>[^<]*resa/);
    await s.go(s.a, { do: "propose", text: "Le chiedo di smettere" });
    await s.drain();
    const tried = s.asked.filter((x) => x.role === "try").at(-1)!.user;
    expect([tried.includes("- resa:"), tried.includes("Non si arrende mai")]).toEqual([false, true]);
    // The admin's word comes first, both ways, and holds for the battle under way.
    expect((await s.admin({ do: "steadfast", name: "Mirta", on: false })).status).toBe(200);
    await s.go(s.a, { do: "forget" });
    await s.go(s.a, { do: "propose", text: "Le chiedo ancora di smettere" });
    await s.drain();
    expect(s.asked.filter((x) => x.role === "try").at(-1)!.user).toContain("- resa:");
    await s.set((b) => { b.offer = { text: "Basta", yes: [] }; });
    expect((await s.see(s.a)).talk.offer).not.toBeNull();
    await s.admin({ do: "steadfast", name: "Mirta", on: true });
    expect((await s.see(s.a)).talk.offer).toBeNull();
    // The page of the Master shows who; a player never sees it.
    await s.admin({ do: "steadfast", name: "Orsola", on: true });
    expect((await call("GET", `/admin${s.base}/story`)).data.steadfast).toEqual({ Orsola: true });
    expect(JSON.stringify(await s.see(s.a))).not.toContain("steadfast");
    expect((await call("POST", `${s.base}/story`, { do: "steadfast", name: "Mirta", on: false }, s.a)).status).toBe(400);
  });

  it("a player may give up on anyone's turn: the companion fights on, and with nobody left it is lost", async () => {
    const s = await duel();
    const a = await s.see(s.a);
    const [on, off, first, second] = a.ask ? [s.a, s.b, "Bruno Neri", "Ada Ferri"] : [s.b, s.a, "Ada Ferri", "Bruno Neri"];
    // Whoever is not being asked.
    let v = await s.see(off);
    expect([v.ask, v.talk.yield]).toEqual([null, { wild: false, why: null, others: [second] }]);
    v = (await s.go(off, { do: "yield", line: "Basta così, per oggi" })).data.battle;
    expect(v.over).toBeNull();
    expect(v.log.map((x: any) => x.text)).toEqual(expect.arrayContaining([`${first}: Basta così, per oggi`, `${first} si arrende e richiama i suoi Pokémon.`]));
    expect((await s.go(off, { do: "yield" })).status).toBeGreaterThanOrEqual(400);
    // Taken back, it is all as before.
    v = (await s.go(off, { do: "undo", seq: v.seq })).data.battle;
    expect(v.talk.yield.why).toBeNull();
    await s.go(off, { do: "yield" });
    v = await s.see(on);
    expect([!!v.ask, v.talk.yield.others]).toEqual([true, []]);
    v = (await s.go(on, { do: "yield" })).data.battle;
    expect(v.over).toMatchObject({ result: "lost", why: `${first} e ${second} si arrendono` });
    await s.go(on, { do: "close", seq: v.seq });
    await s.drain();
    expect(s.asked.filter((x) => x.role === "planner").at(-1)!.user).toContain(`${first} ha scelto di arrendersi prima della fine.`);
  });

  it("a pack that would be far too much: some keep away, and it is said", async () => {
    const chance = vi.spyOn(Scale.prototype, "chance").mockReturnValue(0.05);
    try {
      const both = ["Ada Ferri", "Bruno Neri"];
      const s = await story({ planner: ({ user }) => plan(user.includes("Entro nel nido") ? { incontro: { chi: "tutti", specie: ["Granchione"], quanti: 3, livello: "facile" } } : {}, both) }, true);
      await s.act({ do: "say", text: "Con Ada" }, s.b);
      const v = await s.turn("Entro nel nido");
      expect(v.encounters[0].count).toBeGreaterThan(1);
      for (const k of [s.a, s.b]) expect((await s.act({ do: "fight", team: [], reactions: "incassa" }, k)).status).toBe(200);
      expect((await call("GET", `${s.base}/story/battle`, undefined, s.a)).data.battle.foe.total).toBe(1);
      expect(last(await s.view(), "system").content).toMatch(/del branco si t/);
    } finally {
      chance.mockRestore();
    }
  });

  it("three against one: the opponent has the team the Master says, and is made for all of them when it starts", async () => {
    const all = ["Ada Ferri", "Bruno Neri", "Carla Rossi"];
    const lotta = { chi: "tutti", avversario: "Mirta, una barcaiola", presentazione: "Mirta ha le maniche arrotolate.", battuta: "Tutti insieme, avanti.", specie: ["Granchione"], quanti: 1, livello: "difficile" };
    const s = await story({ planner: ({ user }) => plan(user.includes("Sfidiamo Mirta") ? { lotta } : {}, all) }, 3);
    for (const k of [s.b, s.third]) await s.act({ do: "say", text: "Sono con loro" }, k);
    const v = await s.turn("Sfidiamo Mirta tutti e tre");
    expect(v.encounters[0]).toMatchObject({ kind: "trainer", count: 1, boss: true, level: "difficile" });
    for (const k of [s.a, s.b, s.third]) expect((await s.act({ do: "fight", team: [], reactions: "incassa" }, k)).status).toBe(200);
    const b = (await call("GET", `${s.base}/story/battle`, undefined, s.a)).data.battle;
    expect(b.foe.total).toBe(1);
    expect(JSON.stringify(b.foe.active.badges)).toMatch(/Boss: \d azion/);
  });

  it("three in two places at once: one goes on against the challenger, the others against the wild one", async () => {
    const all = ["Ada Ferri", "Bruno Neri", "Carla Rossi"];
    const s = await story({ planner: ({ user }) => plan(user.includes("Entriamo: noi") ? { incontro: { chi: "Ada Ferri, Bruno Neri", specie: ["Granchione"], quanti: 2, livello: "normale" }, secondo_fronte: { chi: "Carla Rossi", specie: ["Nebulone"], quanti: 1, livello: "normale" } } : {}, all) }, 3);
    for (const k of [s.b, s.third]) await s.act({ do: "say", text: "Sono con loro" }, k);
    await s.turn("Entriamo: noi dal molo, Carla dal tetto");
    const v = await s.view(s.third);
    expect(v.encounters.map((e: any) => [(e.party ?? []).length || 1, e.mine])).toEqual([[2, false], [1, true]]);
  });

  it("how hard a battle is gets decided before it, with a reason that stays with the admin", async () => {
    let step = 0;
    const lotta = { chi: "Ada Ferri", avversario: "Mirta, una barcaiola", presentazione: "Mirta ha le maniche arrotolate.", battuta: "Fammi vedere.", specie: ["Granchione"], quanti: 1, livello: "difficile" };
    const s = await story({ planner: () => (++step === 2 ? plan({ lotta: { ...lotta, perche_livello: "" } }) : plan(step === 3 ? { lotta: { ...lotta, perche_livello: "Custodisce il passaggio" } } : {})) });
    const v = await s.turn("Accetto la sfida di Mirta");
    expect(s.asked.filter((x) => x.role === "planner").at(-1)!.user).toContain("perche_livello");
    expect(v.encounters[0]).toMatchObject({ level: "difficile" });
    expect(JSON.stringify((await s.view(s.a)).encounters)).not.toContain("Custodisce");
  });

  it("a scene that splits: two battles at the same time, only when there are three to split", async () => {
    const s = await story({ planner: () => plan({ incontro: { chi: "tutti", specie: ["Granchione"], quanti: 1 }, secondo_fronte: { chi: "Bruno Neri", specie: ["Nebulone"], quanti: 1 } }, ["Ada Ferri", "Bruno Neri"]) }, true);
    await s.act({ do: "say", text: "Entro dal molo" });
    const v = await s.turn("Entro dal tetto", s.b);
    expect(s.asked.filter((x) => x.role === "planner").at(-1)!.user).toContain("almeno tre allenatori");
    expect(v.encounters).toHaveLength(1);
  });

  it("the players' characters are never among the Master's own people", async () => {
    const both = ["Ada Ferri", "Bruno Neri"];
    const s = await story({ planner: () => plan({ scena: { luogo: "Molo", ambiente: "acqua", presenti: ["Bruno Neri", "Orsola", "Elio Ferri"] }, persone: [{ nome: "Bruno", scheda: "un pescatore" }, { nome: "Elio Ferri", scheda: "il nonno" }] }, both) }, true);
    for (let i = 0; i < 2; i++) {
      await s.act({ do: "say", text: "Guardo il mare" });
      await s.turn("Aspetto", s.b);
    }
    const told = s.asked.filter((a) => a.role === "planner").at(-1)!.user;
    expect(told).toContain("Presenti: Orsola, Elio Ferri.");
    expect(told).toContain("Personaggi dei giocatori: Ada Ferri, Bruno Neri.");
    expect(told).toContain("- Elio Ferri: il nonno");
    expect(told).not.toContain("un pescatore");
  });

  it("a companion may step in; whoever does not answer is not waited for", async () => {
    let step = 0;
    const both = ["Ada Ferri", "Bruno Neri"];
    const s = await story({ planner: () => (++step === 2 ? plan({ incontro: { chi: "Ada", specie: ["Granchione"], livello: "facile" } }, both) : plan({}, both)) }, true);
    await s.act({ do: "say", text: "Cerco qualcuno tra gli scogli" });
    const v = await s.turn("Resto sul molo", s.b);
    expect(v.encounters[0]).toMatchObject({ mine: false, can_join: true });
    expect((await s.act({ do: "join", encounter: v.encounters[0].id }, s.b)).status).toBe(200);
    expect((await s.act({ do: "join", encounter: v.encounters[0].id }, s.b)).status).toBe(400);
    await s.act({ do: "fight", team: [] });
    expect((await s.view()).fight).toBeNull();
    expect((await s.act({ do: "fight", team: [], now: true })).status).toBe(200);
    expect([!!(await s.view()).fight, !!(await s.view(s.b)).fight]).toEqual([true, false]);
    // Left out of it, he plays on.
    expect((await s.act({ do: "say", text: "Guardo la lotta" }, s.b)).status).toBe(200);
  });

  it("a battle left half-way: the admin stops it, what has happened in it stays, and the story goes on", async () => {
    let step = 0;
    const both = ["Ada Ferri", "Bruno Neri"];
    const s = await story({ planner: () => (++step === 2 ? plan({ incontro: { chi: "Ada", specie: ["Granchione"], livello: "facile" } }, both) : plan({}, both)) }, true);
    await s.act({ do: "say", text: "Cerco qualcuno tra gli scogli" });
    await s.turn("Resto sul molo", s.b);
    expect((await s.admin({ do: "stop", trainer: s.ta.id })).data.message).toContain("non sta lottando");
    expect((await s.act({ do: "fight", team: [] })).status).toBe(200);
    // Ada is gone, and everybody would wait for her.
    await s.act({ do: "say", text: "Guardo la lotta" }, s.b);
    await s.drain();
    expect((await s.admin({ do: "proceed" })).data.message).toContain("aspetta che finisca");
    const p = s.ta.team[0].id;
    expect((await call("PATCH", `/admin/matches/${s.m}/pokerole/pokemon/${p}`, { hp: 1 })).data.message).toContain("durante una lotta");
    // Only the admin may.
    expect((await s.act({ do: "stop", trainer: s.ta.id }, s.b)).status).toBe(400);
    const asked = s.asked.length;
    expect((await s.admin({ do: "stop", trainer: s.ta.id })).status).toBe(200);
    await s.drain();
    const v = await s.view();
    expect([v.encounters, v.fight]).toEqual([[], null]);
    expect(v.messages.find((m: any) => m.meta?.battle)).toMatchObject({ content: "Lotta di Ada Ferri contro Granchione selvatico: interrotta.", meta: { battle: { result: "interrotta" } } });
    expect(s.asked.slice(asked).find((a) => a.role === "planner")!.user).toContain("nessun vincitore, interrotta");
    expect(last(v, "master").id).toBeGreaterThan(v.messages.find((m: any) => m.meta?.battle).id);
    expect((await call("PATCH", `/admin/matches/${s.m}/pokerole/pokemon/${p}`, { hp: 1 })).data.trainers[0].team[0].hp.now).toBe(1);
  });

  it("a legendary one does not turn up in an ordinary encounter", async () => {
    const wild = (livello: string) => plan({ incontro: { chi: "Ada Ferri", specie: ["Nebulone"], livello } });
    const s = await story({ planner: ({ user }) => (user.split("<azione>")[1]!.includes("fondo") ? wild("estremo") : user.split("<azione>")[1]!.includes("riva") ? wild("normale") : plan()) });
    expect((await s.turn("Cerco a riva")).encounters[0].name).not.toBe("Nebulone");
    expect((await s.turn("Scendo sul fondo")).encounters[0].name).toBe("Nebulone");
  });

  it("losing: the team stays hurt, the Center heals it only where there is one", async () => {
    let step = 0;
    const s = await story({ planner: () => (++step === 2 ? plan({ lotta: { chi: "Ada Ferri", avversario: "Bastiano, un pescatore", presentazione: "Un uomo dalle spalle larghe.", battuta: "Fatti sotto!", specie: ["Granchione"], quanti: 3, livello: "normale", obbligata: true } }) : step === 3 ? plan({ premi: [{ chi: "Ada", tipo: "soldi", quanti: 90 }] }) : step === 4 ? plan({ scena: { luogo: "Porto Vecchio", centro: true, negozio: true }, ore: 1 }) : plan()) });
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

  it("a gym: the medal comes from the server, once, and the leader comes back with the same team", async () => {
    let step = 0;
    const lotta = { chi: "Ada", avversario: "Orsola, capopalestra", presentazione: "Orsola aspetta al centro della vasca.", battuta: "Avanti!", specie: ["Granchione"], livello: "facile", gara: "palestra", medaglia: "Scoglio", tipo: "acqua" };
    const trial = { ...STAKES, chi: "Ada", con: "allenatore", attributo: "destrezza", abilita: "atletica", difficolta: 1, per: "attraversare la vasca" };
    // Asked at once for the leader, the server sends the plan back: first the trial.
    const s = await story({ planner: ({ user }) => (++step === 1 ? plan() : user.includes("non accetta ancora la sfida") ? { ...plan(), tiri: [trial] } : step <= 4 ? plan({ lotta, esiti: [{ chi: "Ada", conseguenza: "Attraversa la vasca e la prova è fatta." }] }) : plan()) });
    const beat = async () => {
      await s.act({ do: "fight", team: [], reactions: "incassa" });
      const see = async () => (await call("GET", `${s.base}/story/battle`, undefined, s.a)).data.battle;
      let b = await see();
      for (let i = 0; i < 200 && !b.over; i++) {
        const o = b.ask.options.find((x: any) => x.type === "move" && x.category !== "supporto" && !x.why) ?? b.ask.options.find((x: any) => ["take", "finish"].includes(x.type));
        b = (await call("POST", `${s.base}/story/battle`, { do: "choose", seq: b.seq, choice: { type: o.type, ...(o.move ? { move: o.move } : {}) } }, s.a)).data.battle;
      }
      await call("POST", `${s.base}/story/battle`, { do: "close", seq: b.seq }, s.a);
      await s.drain();
      return b.over.result as string;
    };
    let v = await s.turn("Entro in palestra");
    expect(v.encounters).toEqual([]);
    await s.act({ do: "roll", check: v.checks[0].id, will: false });
    await s.drain();
    v = await s.view();
    expect(v.encounters[0]).toMatchObject({ name: "Orsola", official: "Sfida in palestra: in palio Medaglia Scoglio", double: false });
    const result = await beat();
    const me = await s.table();
    expect(me.badges).toEqual(result === "won" ? ["Medaglia Scoglio"] : []);
    expect(result).toBe("won");
    const asked = s.asked.filter((a) => a.role === "planner").at(-1)!.user;
    expect(asked).toContain("riceve Medaglia Scoglio");
    expect(asked).toMatch(/Già affrontati[\s\S]*Orsola: 1 lotta, ne ha perse 1; ha Granchione/);
    // Undone, the medal goes back.
    expect((await s.admin({ do: "undo" })).status).toBe(200);
    expect((await s.table()).badges).toEqual([]);
  });

  it("a rule of the League broken: the referee, the fine, and the Master has it to tell", async () => {
    let step = 0;
    const lotta = { chi: "Ada", avversario: "Orsola", presentazione: "Orsola aspetta.", battuta: "Avanti!", specie: ["Granchione"], livello: "facile", gara: "torneo" };
    const s = await story({ planner: () => (++step === 2 ? plan({ lotta }) : plan()) });
    const url = `${s.base}/story/battle`;
    await s.turn("Entro nello stadio");
    await runInDurableObject(s.stub, (_: MatchDO, st) => { st.storage.sql.exec("UPDATE pk_pokemon SET data_json = json_set(data_json, '$.hp', 2)"); });
    expect((await s.act({ do: "fight", team: [], reactions: "incassa" })).status).toBe(200);
    let b = (await call("GET", url, undefined, s.a)).data.battle;
    expect([b.official, b.fouls]).toEqual([true, []]);
    // Hurt already: the bag is open, and marked. A dose at a time, until the referee has seen enough.
    let used = 0;
    for (let i = 0; i < 300 && !b.over; i++) {
      const item = b.ask.options.find((o: any) => o.type === "item" && !o.why);
      const o = item ?? b.ask.options.find((x: any) => ["take", "finish"].includes(x.type));
      if (item) expect(item.foul).toContain("Lega");
      const r = await call("POST", url, { do: "choose", seq: b.seq, choice: item ? { type: "item", item: item.item, target: item.targets[0], qty: 1 } : { type: o.type } }, s.a);
      expect(r.status).toBe(200);
      if (item) expect(r.data.battle.fouls).toHaveLength(++used);
      b = r.data.battle;
    }
    expect([used, b.over.result, b.over.why]).toEqual([3, "lost", "squalifica di Ada Ferri"]);
    const before = (await s.table()).money;
    await call("POST", url, { do: "close", seq: b.seq }, s.a);
    await s.drain();
    const asked = s.asked.filter((a) => a.role === "planner").at(-1)!.user;
    expect(asked).toContain("IRREGOLARITÀ");
    expect(asked).toContain("ha violato le regole della Lega contro Orsola");
    expect((await s.table()).money).toBe(Math.max(0, before - 5_000));
  });

  it("things of the story: taken, seen by the Master, handed over; God mode puts them right", async () => {
    let step = 0;
    const s = await story({ planner: () => {
      step++;
      if (step === 2) return plan({ oggetti: [{ chi: "Ada", fa: "prende", cosa: "Chiave arrugginita", che_cos_e: "Ha un granchio inciso sul manico." }] });
      if (step === 3) return plan({ oggetti: [{ chi: "Ada", fa: "prende", cosa: "La chiave arrugginita" }] });
      if (step === 4) return plan({ oggetti: [{ chi: "Ada", fa: "la usa", cosa: "chiave arrugginita" }] });
      return plan();
    } });
    let v = await s.turn("Frugo nella rete");
    expect(v.messages.some((m: any) => m.meta?.event === "keepsake" && m.content.includes("Chiave arrugginita"))).toBe(true);
    expect((await s.table()).keepsakes).toEqual([{ name: "Chiave arrugginita", what: "Ha un granchio inciso sul manico." }]);
    v = await s.turn("La guardo meglio");
    expect(s.asked.filter((a) => a.role === "planner").at(-1)!.user).toContain("Oggetti di trama: Chiave arrugginita (Ha un granchio inciso sul manico)");
    expect(s.asked.filter((a) => a.role === "narrator").at(-1)!.user).toContain("Con sé: Chiave arrugginita");
    expect((await s.table()).keepsakes).toHaveLength(1);
    v = await s.turn("Apro la porta e la lascio lì");
    expect((await s.table()).keepsakes).toEqual([]);
    // Taken back, it is in the pocket again.
    expect((await s.admin({ do: "undo" })).status).toBe(200);
    expect((await s.table()).keepsakes).toHaveLength(1);
  });

  it("the Pension: left there it is out of the team, paid for by the day, and never the last one", async () => {
    let step = 0;
    const scena = { luogo: "Porto", momento: "mattina", meteo: "", presenti: [], centro: true, negozio: false };
    const s = await story({ planner: () => (++step === 2 ? plan({ scena, incontro: { chi: "Ada", specie: ["Granchione"], livello: "facile" } }) : step === 3 ? plan({ scena, chiudi_incontri: [{ chi: "Ada", esito: "si_unisce" }] }) : step === 4 ? plan({ scena, minuti: 3 * 1_440 }) : plan({ scena })) });
    await s.turn("Vado al porto");
    await s.turn("Lo chiamo");
    const guest = (await s.table()).team[1];
    expect((await s.act({ do: "pension", what: "take", pokemon: guest.id })).status).toBe(400);
    const left = await s.act({ do: "pension", what: "leave", pokemon: guest.id });
    expect(left.status).toBe(200);
    expect((await s.act({ do: "pension", what: "leave", pokemon: (await s.table()).team[0].id })).status).toBe(400);
    let me = await s.table();
    expect([me.team.length, me.box[0].pension]).toEqual([1, true]);
    let v = await s.turn("Passano tre giorni");
    expect(v.pension.guests).toEqual([expect.objectContaining({ id: guest.id, days: 3, points: expect.any(Number) })]);
    const { cost, points } = v.pension.guests[0];
    const { money } = me;
    expect((await s.act({ do: "pension", what: "take", pokemon: guest.id })).status).toBe(200);
    me = await s.table();
    expect([me.team.length, me.money, me.team[1].points - guest.points]).toEqual([2, money - cost, points]);
  });

  it("a challenger is introduced, and their Pokémon never becomes a wild one", async () => {
    let step = 0;
    const lotta = { chi: "Ada", avversario: "Mirta, una barcaiola", presentazione: "Mirta ha le maniche arrotolate e vuole il molo per sé", battuta: "«Vediamo se sai stare a galla!»", specie: ["Granchione"], livello: "facile" };
    const s = await story({ planner: () => (++step === 2 ? plan({ lotta }) : step === 3 ? plan({ incontro: { chi: "Ada", specie: ["Granchione"], livello: "facile" } }) : step === 4 ? plan({ lotta }) : plan()) });
    let v = await s.turn("Salgo sul molo");
    const intro = "Mirta ha le maniche arrotolate e vuole il molo per sé. «Vediamo se sai stare a galla!»";
    const [first] = v.encounters;
    expect(first).toMatchObject({ kind: "trainer", name: "Mirta", intro, look: { name: "Granchione" } });
    expect(s.asked.filter((a) => a.role === "narrator").at(-1)!.user).toContain(intro);
    // Named again as if it were wild, or challenged twice: still the same challenge.
    for (const text of ["Incoraggio Fumo", "Faccio un cenno"]) {
      v = await s.turn(text);
      expect(v.encounters).toEqual([expect.objectContaining({ id: first.id, kind: "trainer", name: "Mirta" })]);
    }
    expect(s.asked.filter((a) => a.role === "planner").at(-1)!.user).toContain("Mirta, che vuole lottare e ha accanto Granchione");
    expect((await s.act({ do: "fight", team: [], reactions: "incassa" })).status).toBe(200);
    const b = (await call("GET", `${s.base}/story/battle`, undefined, s.a)).data.battle;
    expect(b.tells).toEqual([expect.objectContaining({ round: 0, text: `Mirta manda in campo Granchione. ${intro}` })]);
    expect(b.ask?.options.filter((o: any) => o.type === "ball" && !o.why) ?? []).toEqual([]);
  });

  it("a challenge that is only told is asked for again, so that it can be fought", async () => {
    let step = 0;
    const s = await story({ planner: () => (++step === 2 ? plan({ invito: "Mirta aspetta. Accetti la sfida?" }) : plan()) });
    await s.turn("Salgo sul molo");
    expect(s.asked.filter((a) => a.role === "planner").at(-1)!.user).toContain('\"lotta\" è vuota'.replace(/\\/g, ""));
  });

  it("a wild one told as a companion is one, even when its encounter was already over", async () => {
    let step = 0;
    const join = { si_uniscono: [{ chi: "Ada", pokemon: "Granchione" }] };
    const s = await story({ planner: () => (++step === 2 ? plan({ incontro: { chi: "Ada", specie: ["Granchione"], livello: "facile" }, fatti: [`Granchione esce dall'acqua, ${fresh()}.`] }) : step === 3 ? plan({ chiudi_incontri: [{ chi: "Ada", esito: "evitato" }] }) : step === 4 || step === 5 ? plan(join) : step === 6 ? plan({ si_uniscono: [{ chi: "Ada", pokemon: "Nebulone" }] }) : plan()), narrator: () => `Granchione guarda il molo, ${fresh()}.` });
    await s.turn("Guardo l'acqua");
    expect((await s.turn("Lo calmo")).encounters).toEqual([]);
    expect((await s.table()).team).toHaveLength(1);
    const v = await s.turn("Lo prendo con me");
    expect(last(v, "system").content).toContain("Granchione è con Ada Ferri");
    // Said again, it is still one; and who was never met does not come from nowhere.
    await s.turn("Andiamo");
    await s.turn("Chiamo un amico");
    expect((await s.table()).team.map((p: any) => p.name)).toEqual(["Fumo", "Granchione"]);
  });

  it("there are no ordinary animals: the plan is asked again, the telling loses them", async () => {
    expect([animalIn("Un gabbiano strilla."), animalIn("Il Pokémon Gatto dorme."), animalIn("Salta come un gatto."), animalIn("Brumotto canta sul capanno.")]).toEqual(["gabbiano", null, null, null]);
    expect(withoutAnimals("Il molo scricchiola e la barca di Orsola rientra piano. Un gabbiano strilla. Orsola saluta: «Quel cane!»\n\nChe cosa fai?")).toBe("Il molo scricchiola e la barca di Orsola rientra piano. Orsola saluta: «Quel cane!»\n\nChe cosa fai?");
    let step = 0;
    const s = await story({ planner: () => (++step === 2 ? plan({ fatti: ["Un gabbiano ruba il pane di Orsola."] }) : plan()) });
    await s.turn("Mi siedo");
    expect(s.asked.filter((a) => a.role === "planner").at(-1)!.user).toContain("animale comune («gabbiano»)");
  });

  it("what is told as given is in the bag, once; a Pokémon nobody has seen comes on stage (trial of 1/1/2027)", async () => {
    let step = 0;
    const given = { fatti: ["Orsola consegna ad Ada 5 Poké Ball."] }, prize = { premi: [{ chi: "Ada", tipo: "strumento", cosa: "sfera", quanti: 5 }] };
    const s = await story({ planner: () => { step++; return plan(step === 2 ? given : step === 3 || step === 4 ? { ...given, ...prize } : {}); } });
    const balls = async () => (await s.table()).bag.find((i: any) => i.id === "sfera")?.qty ?? 0;
    const had = await balls();
    await s.turn("Prendo la cesta");
    expect(s.asked.filter((a) => a.role === "planner").at(-1)!.user).toContain("\"premi\" è vuoto");
    expect(await balls()).toBe(had + 5);
    await s.turn("Ringrazio Orsola");
    expect(await balls()).toBe(had + 5);
    expect(s.asked.filter((a) => a.role === "planner").at(-1)!.user).toContain("MAI VISTI FINORA NEL RACCONTO");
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

  it("keeps what happens like the other game: weighed, recalled, concluded, with who trusts whom; undone with its turn", async () => {
    const now = (user: string, text: string) => user.slice(user.indexOf("<azione>")).includes(text);
    const s = await story({
      planner: ({ user }) => plan(now(user, "Aiuto Orsola")
        ? { persone: [{ nome: "Orsola", scheda: "barcaiola" }], ricorda: [{ testo: "Orsola ha venduto la mappa ai corsari.", chi: ["Orsola"], importanza: 5 }, "Il molo chiude al tramonto."], relazioni: [
          { da: "Orsola", verso: "Ada", livello: "legato", impressione: "La trova testarda, ma le deve un favore.", episodio: "Ada l'ha aiutata a fuggire." }, { da: "Ada Ferri", verso: "Orsola", livello: "ostile", impressione: "Non la sopporta proprio.", episodio: "Ha mentito." }] }
        : now(user, "Riprendo la mappa") ? { conclusi: [1], scena: { luogo: "Molo di Punta Nera", ambiente: "acqua", presenti: ["Orsola"] } } : { scena: { luogo: "Molo di Punta Nera", ambiente: "acqua", presenti: ["Orsola"] } }),
    });
    const asked = () => s.asked.filter((a) => a.role === "planner").at(-1)!.user;
    const memory = async () => (await call("GET", `/admin/matches/${s.m}/memory`)).data;
    await s.turn("Aiuto Orsola");
    expect((await memory()).facts.map((f: any) => [f.text, f.importance])).toEqual([["Il molo chiude al tramonto.", 3], ["Orsola ha venduto la mappa ai corsari.", 5]]);
    await s.turn("Compro del pane per Orsola");
    expect(asked()).toMatch(/<svolte>\n- #1 Orsola ha venduto la mappa ai corsari\.\n<\/svolte>/);
    // A first impression is at most cordial, and what a player's character feels is the player's to say.
    expect((await memory()).relations.map((r: any) => [r.from_name, r.to_name, r.livello])).toEqual([["Orsola", "Ada Ferri", "cordiale"]]);
    expect(asked()).toContain("Orsola → Ada Ferri [cordiale]: La trova testarda");
    await s.turn("Riprendo la mappa");
    await s.turn("Saluto");
    expect(asked()).not.toContain("<svolte>");
    for (let i = 0; i < 4; i++) await s.admin({ do: "undo" });
    const back = await memory();
    expect([back.facts.every((f: any) => f.retracted), back.relations]).toEqual([true, []]);
  });

  it("what goes on inside a trainer is told, kept when it is a memory, not at every turn, and undone with its turn", async () => {
    const inside = (cosa: string, over = {}) => ({ sentire: [{ chi: "Ada Ferri", tipo: "ricordo", cosa }, { chi: "Orsola", tipo: "impulso", cosa: "scappare lontano da tutti" }], ...over });
    const now = (user: string, text: string) => user.slice(user.indexOf("<azione>")).includes(text);
    const s = await story({ planner: ({ user }) => plan(now(user, "Accendo il faro") ? inside("il padre che le insegnava ad accendere la lampada grande") : now(user, "Scendo") ? inside("una barca rovesciata sulla spiaggia d'inverno") : {}) });
    const teller = () => s.asked.filter((a) => a.role === "narrator").at(-1)!.user;
    const facts = async () => (await call("GET", `/admin/matches/${s.m}/memory`)).data.facts.filter((f: any) => !f.retracted).map((f: any) => f.text);
    await s.turn("Accendo il faro");
    expect(teller()).toContain("DENTRO Ada Ferri, ricordo");
    // Who is not a player's character has gestures, not an inside.
    expect(teller()).not.toContain("scappare lontano");
    expect(await facts()).toContain("Ricordo di Ada Ferri: il padre che le insegnava ad accendere la lampada grande");
    await s.turn("Scendo al molo");
    expect(teller()).not.toContain("DENTRO Ada");
    await s.admin({ do: "undo" });
    await s.admin({ do: "undo" });
    expect(await facts()).toEqual([]);
  });

  it("how somebody stands is kept with what they said, does not change by itself, and is undone with its turn", async () => {
    const now = (user: string, text: string) => user.slice(user.indexOf("<azione>")).includes(text);
    const s = await story({ planner: ({ user }) => plan({ atteggiamenti: now(user, "Saluto")
      ? [{ chi: "Orsola", si_pone: "fredda, vuole che se ne vadano", quindi: "non ha mai visto la lanterna rossa" }, { chi: "Ada Ferri", si_pone: "allegra e curiosa" }]
      : now(user, "salvo") ? [{ chi: "Orsola", si_pone: "grata, li vuole aiutare", cambia: "Ada le ha salvato la barca" }] : now(user, "Chiedo") ? [{ chi: "Orsola", si_pone: "calorosa, li abbraccia tutti" }] : [] }) });
    const last = (role: string) => s.asked.filter((a) => a.role === role).at(-1)!.user;
    await s.turn("Saluto la custode");
    expect(last("narrator")).toContain("COME SI PONE Orsola: fredda, vuole che se ne vadano");
    expect(last("narrator")).not.toContain("COME SI PONE Ada");
    await s.turn("Chiedo a Orsola se ha dormito");
    expect(last("planner")).toMatch(/<atteggiamenti>[\s\S]*- Orsola: fredda, vuole che se ne vadano\. Ha già detto o mostrato: non ha mai visto la lanterna rossa[\s\S]*<\/atteggiamenti>/);
    // Warm all of a sudden, and nothing has happened: she is not.
    expect(last("narrator")).toContain("COME SI PONE Orsola: fredda");
    await s.turn("Le salvo la barca");
    expect(last("narrator")).toContain("COME SI PONE Orsola: grata, li vuole aiutare. È appena cambiato, e si vede perché: Ada le ha salvato la barca");
    await s.admin({ do: "undo" });
    await s.turn("Chiedo a Orsola che ore sono");
    expect(last("planner")).toContain("- Orsola: fredda");
    expect(last("planner")).not.toContain("Ada le ha salvato la barca");
  });

  it("a story of before brings in its own memory, also when one goes back to a turn of then", async () => {
    const s = await story();
    const old = JSON.stringify({ summary: "Ada cerca le lampade.", episodes: ["Ada ha visto il molo."], facts: ["Le lampade sono sparite"], people: {} });
    await runInDurableObject(s.stub, (_i, st) => { st.storage.sql.exec("INSERT OR REPLACE INTO pk_story (key, value_json) VALUES ('memory', ?)", old); });
    const facts = async () => (await call("GET", `/admin/matches/${s.m}/memory`)).data.facts.filter((f: any) => !f.retracted).map((f: any) => f.text);
    await s.turn("Guardo");
    expect(s.asked.filter((a) => a.role === "planner").at(-1)!.user).toContain("Le lampade sono sparite");
    expect(await facts()).toEqual(["Le lampade sono sparite"]);
    await s.admin({ do: "undo" });
    await s.turn("Guardo meglio");
    const user = s.asked.filter((a) => a.role === "planner").at(-1)!.user;
    expect(user.split("Le lampade sono sparite")).toHaveLength(2);
    expect([user.includes("Ada ha visto il molo."), await facts()]).toEqual([true, ["Le lampade sono sparite"]]);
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

  it("a long campaign keeps a chapter for each of its sessions", () => {
    const capitoli = Array.from({ length: 14 }, (_, i) => ({ ...SCENARIO.capitoli[0]!, titolo: `Sessione ${i + 1}` }));
    expect(ScenarioSchema.parse({ ...SCENARIO, capitoli }).capitoli.map((c) => c.titolo).at(-1)).toBe("Sessione 14");
  });

  it("the admin's own scenario is read whole, and kept", async () => {
    const g = await game();
    await call("POST", `${g.base}/trainer`, body(), g.a);
    const asked = model();
    const stub = env.MATCH.get(env.MATCH.idFromName(g.m));
    expect((await call("POST", `/admin/matches/${g.m}/pokerole/story`, { do: "start", script: "Il guardiano dorme.\nTESTO-IN-FONDO" })).status).toBe(200);
    await drainJobs(stub);
    for (const i of [0, 1, 2]) expect(asked[i]!.user).toContain("TESTO-IN-FONDO");
    // A turn reads the pages about what is happening.
    expect(asked[3]!.user.split("<archivio>")[1]!.split("</archivio>")[0]).toContain("TESTO-IN-FONDO");
    expect(asked[4]!.user).not.toContain("TESTO-IN-FONDO");
  });

  it("a very long script is never cut: who writes the plan reads it whole, the others find their pages in it", async () => {
    const g = await game();
    await call("POST", `${g.base}/trainer`, body(), g.a);
    const filler = Array.from({ length: 260 }, (_, i) => `## Cronaca ${i}\n\n${"Il vento gira tra le case e nessuno parla. ".repeat(24)}`).join("\n\n");
    const script = `# La campagna\n\n## Punta Nera\n\nPAGINA-LUOGO Il molo è vuoto.\n\n${filler}\n\n# Le persone\n\n## Orsola Vento, la guardiana\n\nPAGINA-ORSOLA Parla piano.\n\n- **Nasconde:** ha rubato lei le lampade del faro.\n\n## Mirta Sole, la postina\n\nPAGINA-MIRTA Ha gli stivali infangati.\n\n# Pokémon selvatici per zona\n\n## Bosco Fioco\n\nPAGINA-SELVATICI Nebulone, Brumotto.\n\n# Le vie\n\nPAGINA-VIE Da Punta Nera al Bosco Fioco un giorno, verso est.\n\n# Il finale\n\nPAGINA-FINALE`;
    expect(script.length).toBeGreaterThan(260_000);
    const asked = model({
      plan: ({ user }) => (user.includes("## Cronaca 200") ? new Response("too long", { status: 400 }) : LONG),
      research: ({ user }) => ({ sezioni: [Number(/(\d+)\. Mirta Sole/.exec(user)![1]), "1. La campagna", "900"], cerca: ["selvatici Bosco Fioco"] }),
      prep: ({ user }) => ({ ...PREP, scene: PREP.scene.map((s) => ({ ...s, sezioni: [`[${/(\d+)\. Mirta Sole/.exec(user)![1]}]`] })) }),
      planner: () => plan({ scena: { luogo: "Molo di Punta Nera", area: "Punta Nera", ambiente: "acqua", presenti: ["Orsola, la guardiana"] } }),
    });
    const stub = env.MATCH.get(env.MATCH.idFromName(g.m));
    expect((await call("POST", `/admin/matches/${g.m}/pokerole/story`, { do: "start", script })).status).toBe(200);
    await drainJobs(stub);
    const of = (role: Role) => asked.filter((a) => a.role === role).map((a) => a.user);
    expect(of("scenario")[0]).toContain("PAGINA-FINALE");
    // Refused by a provider with a smaller window: once more, with the chosen sections.
    for (const x of ["## Cronaca 200", "PAGINA-FINALE"]) expect(of("plan")[0]).toContain(x);
    expect(of("plan").at(-1)).not.toContain("## Cronaca 200");
    expect(of("plan").at(-1)).toContain("PAGINA-MIRTA");
    const prep = of("prep")[0]!;
    for (const x of ["PAGINA-MIRTA", "PAGINA-SELVATICI", "PAGINA-LUOGO", "Il finale"]) expect(prep).toContain(x);
    expect(prep).not.toContain("## Cronaca 200");
    for (const x of ["PAGINA-FINALE", "Il vento gira tra le case"]) expect(of("research")[0]).not.toContain(x);
    // The next turn: who is here, where, who the scene is about; on the way, the roads and who lives there.
    await call("POST", `${g.base}/story`, { do: "say", text: "Vado nel Bosco Fioco con lei" }, g.a);
    await drainJobs(stub);
    const turn = of("planner").at(-1)!.split("<archivio>")[1]!.split("</archivio>")[0]!;
    for (const x of ["PAGINA-ORSOLA", "PAGINA-LUOGO", "PAGINA-MIRTA", "PAGINA-SELVATICI", "PAGINA-VIE"]) expect(turn).toContain(x);
    expect(turn.length / 3.5).toBeLessThan(6_300);
    expect(of("narrator").join()).not.toContain("PAGINA-");
    const secret = (await call("GET", `/admin/matches/${g.m}/pokerole/story`)).data;
    expect(secret.archive).toMatchObject({ read: expect.arrayContaining(["Le persone > Orsola Vento, la guardiana"]) });
    expect(JSON.stringify((await call("GET", `${g.base}/story`, undefined, g.a)).data)).not.toContain("PAGINA-");
    // Every card has its meaning too, for the search.
    await runInDurableObject(stub, (_i, s) => expect(s.storage.sql.exec("SELECT count(*) AS n FROM pk_cards WHERE quiet = 0 AND emb IS NULL").one().n).toBe(0));
  });

  it("before playing the Master and the player decide where the character starts, without spoilers", async () => {
    const g = await game();
    const adventure = (await call("POST", `/admin/campaigns/${g.c}/pokerole/adventures`, { title: "Il faro", intro: "Un'isola nella nebbia.", notes: "Tono calmo.", script: "# Il faro\n\nCOPIONE-INIZIO\n\n# Il finale\n\nCOPIONE-FINALE" })).data;
    const id = (adventure.adventure ?? adventure.adventures?.[0] ?? adventure).id;
    expect((await call("PUT", `/admin/matches/${g.m}/pokerole/adventure`, { adventure: id })).status).toBe(200);
    await call("POST", `${g.base}/trainer`, body(), g.a);
    await call("POST", `${g.base}/trainer`, body({ trainer: ada({ name: "Bruno Neri" }), pokemon: brumotto({ nickname: "Cenere" }) }), g.b);
    const secret = "Il guardiano nasconde le lampade nella grotta.";
    const answers = [
      ...Array.from({ length: 3 }, () => talk({ risposta: `La nebbia copre il porto da giorni e le barche restano ferme al molo. ${secret} Rosa vive sola. Da dove vuoi partire?` })), talk({ risposta: "Bene: al molo, all'alba. Ti va bene così?", inizio: START }),
    ];
    const asked = model({
      intro: () => answers.shift() ?? new Response("no", { status: 400 }),
      // One of the two readers of the sheet finds the cave; the check finds what the Master has made up.
      intro_read: ({ user }) => ({ righe: verdicts(user, user.includes("SOTTINTESI") ? "SPOILER-LUOGO" : undefined) }),
      intro_check: ({ user }) => ({ righe: verdicts(user, "Rosa vive").map((x) => ({ ...x, fonte: "PERCHE-SEGRETO" })), trama: user.split("<da_controllare>").at(-1)!.includes("Molo di") ? "SEGRETO-TRAMA" : "" }),
    });
    const stub = env.MATCH.get(env.MATCH.idFromName(g.m));
    const talkTo = async (b: unknown, key = g.a) => {
      const r = await call("POST", `/matches/${g.m}/intro`, b, key);
      await drainJobs(stub);
      return r.status === 200 ? (await call("GET", `/matches/${g.m}/intro`, undefined, key)).data.intro : r;
    };
    expect((await call("GET", `/matches/${g.m}/intro`, undefined, g.a)).data.intro).toMatchObject({ open: true, status: null, lines: [] });
    let v = await talkTo({ do: "open" });
    // Said every time, what does not go is cut out by the server.
    expect(v).toMatchObject({ status: "waiting", lines: [{ who: "master", text: "La nebbia copre il porto da giorni e le barche restano ferme al molo. Da dove vuoi partire?" }], choices: ["Lavoro al porto"], offer: null });
    const of = (role: Role) => asked.filter((a) => a.role === role).map((a) => a.user);
    expect([of("intro_sheet").length, of("intro_read").length, of("intro").length, of("intro_check").length]).toEqual([1, 2, 3, 6]);
    // Who talks has never seen the script, nor what the readers took away, nor why a sentence does not go.
    for (const x of ["COPIONE-", "Tono calmo.", "SPOILER-LUOGO", "PERCHE-SEGRETO", "nella grotta"]) expect(of("intro")[0]).not.toContain(x);
    expect(of("intro")[1]!.split("<da_rifare>")[1]).toContain("- Rosa vive sola.");
    expect(of("intro").join()).not.toContain("PERCHE-SEGRETO");
    for (const x of ["<scheda_pubblica>", "Orsola: guardiana", "<presentazione>\nUn'isola nella nebbia.", "Ada Ferri: Guardiana del faro", "- Bruno Neri: "]) expect(of("intro")[0]).toContain(x);
    for (const role of ["intro_sheet", "intro_read", "intro_check"] as const) for (const x of ["COPIONE-FINALE", "Tono calmo."]) expect(of(role)[0]).toContain(x);
    // The scenario comes first and is the same: the provider reads it once.
    const head = (u: string) => u.split("<istruzioni>")[0]!;
    expect(head(of("intro_read")[0]!)).toBe(head(of("intro_sheet")[0]!));
    expect(of("intro_check")[0]!.startsWith(head(of("intro_sheet")[0]!).trimEnd())).toBe(true);
    expect((await call("GET", g.base, undefined, g.b)).data.talking).toHaveLength(1);
    expect((await call("POST", `/matches/${g.m}/intro`, { do: "accept" }, g.a)).status).toBe(400);
    v = await talkTo({ do: "say", text: "Lavoro al porto" });
    expect(v.offer).toMatchObject({ luogo: "Molo di Punta Nera", sa: ["Il faro è spento"] });
    expect(JSON.stringify(v)).not.toContain("SEGRETO");
    expect((await talkTo({ do: "accept" })).status).toBe("done");
    // The other one's talk fails, and the Master will decide.
    expect((await talkTo({ do: "open" }, g.b)).status).toBe("failed");
    // The sheet is one for the table, and what Ada agreed stays hers.
    expect(of("intro_sheet")).toHaveLength(1);
    expect(of("intro").at(-1)).not.toContain("Molo di Punta Nera");
    expect((await talkTo({ do: "skip" }, g.b)).status).toBe("skipped");

    await call("POST", `/admin/matches/${g.m}/pokerole/story`, { do: "start" });
    await drainJobs(stub);
    for (const role of ["scenario", "plan", "prep"] as const) expect(of(role)[0]).toContain("SEGRETO-TRAMA");
    expect(of("planner")[0]!.split("<azione>")[1]).toContain("- Ada Ferri: Molo di Punta Nera. Aspetta la prima barca del mattino.");
    expect(of("narrator")[0]).toContain("Aspetta la prima barca");
    expect(of("narrator")[0]).not.toContain("SEGRETO-TRAMA");
    expect((await call("GET", `/matches/${g.m}/intro`, undefined, g.a)).data.intro.open).toBe(false);
    expect((await call("POST", `/matches/${g.m}/intro`, { do: "say", text: "Cambio idea" }, g.a)).status).toBe(409);
  });

  it("if who looks for spoilers cannot answer, the player reads nothing", async () => {
    const g = await game();
    await call("POST", `${g.base}/trainer`, body(), g.a);
    const no = () => new Response("no", { status: 400 });
    const stub = env.MATCH.get(env.MATCH.idFromName(g.m));
    for (const role of ["intro_read", "intro_check"] as const) {
      model({ [role]: no });
      await call("POST", `/matches/${g.m}/intro`, { do: role === "intro_read" ? "open" : "retry" }, g.a);
      await drainJobs(stub);
      expect((await call("GET", `/matches/${g.m}/intro`, undefined, g.a)).data.intro).toMatchObject({ status: "failed", lines: [], choices: [], offer: null });
      vi.restoreAllMocks();
    }
  });

  it("who joins a story already begun decides how to come in, and the next turn tells it", async () => {
    const s = await story({ intro: () => talk({ risposta: "Il gruppo è al molo: puoi arrivare con la barca. Va bene?", inizio: START }) });
    await s.drain(); // the opening is over, however slow the machine
    await call("POST", `${s.base}/trainer`, body({ trainer: ada({ name: "Bruno Neri" }), pokemon: brumotto({ nickname: "Cenere" }) }), s.b);
    const act = async (b: unknown) => (await call("POST", `/matches/${s.m}/intro`, b, s.b)).status;
    expect((await call("GET", `/matches/${s.m}/intro`, undefined, s.a)).data.intro.open).toBe(false);
    expect(await act({ do: "open" })).toBe(200);
    await s.drain();
    expect(s.asked.find((a) => a.role === "intro_sheet")!.user).toContain("<storia_fin_qui>");
    expect(s.asked.find((a) => a.role === "intro_check")!.user).toContain("<storia_fin_qui>");
    expect(s.asked.find((a) => a.role === "intro")!.user).not.toContain("<storia_fin_qui>");
    expect(await act({ do: "accept" })).toBe(200);
    await call("POST", `${s.base}/story`, { do: "say", text: "Guardo il mare" }, s.a);
    await call("POST", `${s.base}/story`, { do: "say", text: "Scendo dalla barca" }, s.b);
    await s.drain();
    expect(s.asked.filter((a) => a.role === "planner").at(-1)!.user).toContain("Entra adesso nella storia chi non c'era");
    await call("POST", `${s.base}/story`, { do: "say", text: "Saluto tutti" }, s.b);
    await call("POST", `${s.base}/story`, { do: "say", text: "Rispondo" }, s.a);
    await s.drain();
    expect(s.asked.filter((a) => a.role === "planner").at(-1)!.user).not.toContain("Entra adesso nella storia");
    expect(await act({ do: "open" })).toBe(409);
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

  it("the map grows with the story, keeps what is secret out, and goes back with the turns", async () => {
    const s = await story({
      planner: ({ user }) => user.split("<azione>")[1]!.includes("bosco")
        ? plan({ scena: { luogo: "Radura", area: "Bosco Fioco", ambiente: "foresta" }, mappa: [{ nome: "Bosco Fioco", da: "Punta Nera", direzione: "nord", ambiente: "foresta" }, { nome: "Rocca Muta", da: "Bosco Fioco", direzione: "est" }] })
        : plan({ scena: { luogo: "Molo di Punta Nera", area: "Punta Nera", ambiente: "acqua", centro: true } }),
    });
    const map = async (key = s.a) => (await call("GET", `${s.base}/story/map`, undefined, key)).data;
    expect(await map()).toMatchObject({ here: 1, place: "Molo di Punta Nera", areas: [{ name: "Punta Nera", x: 0, y: 0, seen: true, center: true }], links: [] });
    await s.turn("Vado nel bosco");
    expect(await map()).toMatchObject({ here: 2, areas: [{ name: "Punta Nera" }, { name: "Bosco Fioco", x: 0, y: -1, habitat: "foresta" }], links: [[1, 2]] });
    expect(JSON.stringify(await map())).not.toContain("Rocca Muta");
    expect((await call("GET", `${s.base}/story/map`, undefined, player())).status).toBe(403);
    expect((await s.act({ do: "undo" })).status).toBe(200);
    expect(await map()).toMatchObject({ here: 1, areas: [{ name: "Punta Nera" }] });
    await s.turn("Aspetto");
    expect(s.asked.filter((x) => x.role === "planner").at(-1)!.user).toContain("Adesso si è in: Punta Nera.");
  });

  it("a road has its own wild ones, a secret and a mission: hidden until found, paid once", async () => {
    const at = (area: string, over = {}) => plan({ scena: { luogo: area, area, ambiente: area.startsWith("Percorso") ? "pianura" : "citta" }, ...over });
    const s = await story({
      planner: ({ user }) => {
        const said = user.split("<azione>")[1]!;
        if (said.includes("parto")) return at("Percorso 1", { incontro: { chi: "Ada Ferri", specie: ["Astrobestia"], quanti: 1, livello: "facile" } });
        if (said.includes("accetto")) return at("Percorso 1", { missioni: [{ titolo: "La lettera perduta", stato: "presa" }], chiudi_incontri: [{ chi: "Ada Ferri", esito: "evitato" }] });
        if (said.includes("cerco")) return at("Percorso 1", { segreto_trovato: true, missioni: [{ titolo: "La lettera perduta", stato: "compiuta" }] });
        return at("Punta Nera", { mappa: [{ nome: "Borgo Lume", da: "Punta Nera", direzione: "est", ambiente: "citta" }] });
      },
      narrator: () => `Si parla di Borgo Lume, ${fresh()}.`,
    });
    const map = async () => (await call("GET", `${s.base}/story/map`, undefined, s.a)).data;
    let m = await map();
    expect(m.areas.map((a: any) => [a.name, a.x, a.seen])).toEqual([["Punta Nera", 0, true], ["Percorso 1", 1, false], ["Borgo Lume", 2, false]]);
    expect(m.links).toEqual([[1, 2], [2, 3]]);
    // Written while nobody waits; the page is told nothing of it.
    expect(s.asked.filter((x) => x.role === "road")).toHaveLength(1);
    expect(s.asked.find((x) => x.role === "road")!.user).toContain("tra Punta Nera e Borgo Lume");
    expect(JSON.stringify(m)).not.toMatch(/SEGRETO|tana|lettera|Mirta/);
    expect(m.areas[1].road).toEqual({ unknown: 0, secret: null, mission: null });

    const v = await s.turn("parto");
    const met = v.encounters[0].name;
    expect(["Brumotto", "Granchione", "Nebulone"]).toContain(met);
    expect(s.asked.filter((x) => x.role === "planner").at(-1)!.user).toContain("MISSIONE da proporre «La lettera perduta»");
    m = await map();
    expect(m).toMatchObject({ here: 2, missions: [] });
    expect(m.areas[1]).toMatchObject({ seen: true, wild: [met] });
    expect(JSON.stringify(m)).not.toMatch(/SEGRETO|lettera/);

    await s.turn("accetto");
    expect((await map()).missions).toEqual([{ title: "La lettera perduta", who: "Mirta", ask: "Ritrovare la lettera volata nel prato.", state: "presa", road: "Percorso 1" }]);
    const before = (await s.table()).money;
    await s.turn("cerco");
    m = await map();
    expect(m.missions[0].state).toBe("compiuta");
    expect(m.areas[1].road.secret.title).toBe("La tana sotto la quercia");
    const after = (await s.table()).money;
    expect(after).toBeGreaterThan(before);
    await s.turn("cerco ancora");
    expect((await s.table()).money).toBe(after);
    expect(s.asked.filter((x) => x.role === "road")).toHaveLength(1);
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
    await s.drain();
    expect(await wide(s.m).prep()).toMatchObject({ pending: null, prep: { trigger: "admin", version: 2 } });
  });
});

describe("time and invitations", () => {
  it("every answer says what day and time it is, and time brings rest", async () => {
    const plans = [{ fino_a: "09:00" }, { minuti: 20 }, { tiri: [{ ...STAKES, chi: "Ada Ferri", con: "Fumo", attributo: "Percezione", abilita: "Allerta", difficolta: 1, per: "" }] }, { ore: 2, esiti: [{ chi: "Ada Ferri", conseguenza: "Fumo vede le impronte del guardiano." }] }, { fino_a: "ore 7.30" }, { minuti: 10 }];
    let i = 0;
    const s = await story({ planner: () => plan(plans[i++]) });
    const at = (v: any) => last(v).meta.clock;
    let v = await s.view();
    expect(at(v)).toEqual({ text: "Giorno 1, ore 09:00", passed: "" });
    expect(v.scene).toMatchObject({ day: 1, hour: "09:00", moment: "mattina" });
    await runInDurableObject(s.stub, (_i, state) => void state.storage.sql.exec("UPDATE pk_pokemon SET data_json = json_set(data_json, '$.hp', 2, '$.will', 1)"));
    v = await s.turn("Guardo il mare");
    expect(at(v)).toEqual({ text: "Giorno 1, ore 09:20", passed: "20 minuti dopo" });
    // The narrator knows from when to when; asking for the dice takes no time.
    expect(s.asked.filter((a) => a.role === "narrator").at(-1)!.user).toContain("Il turno comincia: Giorno 1, ore 09:00, mattina. Finisce: Giorno 1, ore 09:20, mattina.");
    v = await s.turn("Mando Fumo in avanti");
    expect(at(v)).toEqual({ text: "Giorno 1, ore 09:20", passed: "" });
    await s.act({ do: "roll", check: v.checks[0].id });
    await s.drain();
    expect(at(await s.view())).toEqual({ text: "Giorno 1, ore 11:20", passed: "2 ore dopo" });
    v = await s.turn("Dormiamo al faro fino a domani");
    expect(at(v)).toEqual({ text: "Giorno 2, ore 07:30", passed: "il giorno dopo" });
    expect(v.scene).toMatchObject({ day: 2, moment: "mattina" });
    // Twenty hours: two HP and a point of will.
    expect((await s.table()).team[0]).toMatchObject({ hp: { now: 4 }, will: { now: 2 } });
    await s.act({ do: "undo" });
    v = await s.view();
    expect(v.scene).toMatchObject({ day: 1, hour: "11:20" });
    expect((await s.table()).team[0]).toMatchObject({ hp: { now: 2 }, will: { now: 1 } });
  });

  it("every answer ends inviting to play, and gives nothing away", async () => {
    const invites = ["Orsola tende la mano verso la cima. Che cosa fa Ada?", "Sotto le assi ci sono le lampade rubate dalla banda: guardi?", ""];
    let i = 0;
    const s = await story({
      prep: () => ({ ...PREP, scene: PREP.scene.map((x) => ({ ...x, segreti: ["Le lampade rubate sono nascoste sotto le assi del molo"] })) }),
      planner: () => plan({ invito: invites[i++] ?? "" }), narrator: () => `Sul molo ${fresh()}.`,
    });
    expect(last(await s.view()).content).toMatch(/Che cosa fa Ada Ferri\?$/);
    const told = () => s.asked.filter((a) => a.role === "narrator").at(-1)!.user;
    expect(told()).toContain("Ultimo capoverso, l'invito a giocare: Orsola tende la mano verso la cima. Che cosa fa Ada?");
    await s.turn("Salto sulla barca");
    expect(told()).toContain("l'invito a giocare: Che cosa fa Ada Ferri?");
    expect(told()).not.toContain("lampade rubate dalla banda");
  });
});

const FACE = "f".repeat(64);
const LINE = { species: [
  species({ family: [1, 4], abilities: ["passofelpato", "pellefredda"] }),
  species({ id: "brumone", num: 4, name: "Brumone", full_name: "Brumone", stage: "finale", evolution_time: null, family: [1, 4], hp: 5, abilities: ["passofelpato"], portrait: FACE, starter: undefined, attributes: { forza: [2, 5], destrezza: [2, 4], vitalita: [3, 5], speciale: [2, 6], percezione: [2, 4] } }),
] };
const EXTRA = {
  abilities: [{ id: "pellefredda", name: "Pellefredda", description: "Fredda.", effect: "Niente.", exclusive: false, page: 2 } as { id: string }],
  items: [item("biscotto", { description: "Dà 2 dadi in più per un allenamento.", price: 200 }), item("dt-base", { name: "DT - Prova", effect: "1 - 3", price: 900 })],
};

describe("growing in a match", () => {
  const points = (stub: DurableObjectStub<MatchDO>, n: number, more = "") => runInDurableObject(stub, (_i, state) => void state.storage.sql.exec(`UPDATE pk_pokemon SET data_json = json_set(data_json, '$.training', ?${more})`, n));
  const grow = (s: Awaited<ReturnType<typeof story>>) => {
    const at = `${s.base}/pokemon/${s.ta.team[0].id}/growth`;
    return { get: async () => (await call("GET", at, undefined, s.a)).data, machine: async (id: string) => (await call("GET", `${at}?machine=${id}`, undefined, s.a)).data, do: (b: object, key = s.a) => call("POST", at, b, key) };
  };

  it("a training session is a play: dice at once, points with the telling, once a day", async () => {
    let next: object = {};
    const s = await story({ planner: () => plan(next, ["Ada Ferri", "Bruno Neri"]) }, true, { more: EXTRA });
    const id = s.ta.team[0].id;
    await call("POST", `/admin/matches/${s.m}/pokerole/trainers/${s.ta.id}/give`, { item: { id: "biscotto", qty: 1 } });
    const page = (await call("GET", `${s.base}/training`, undefined, s.a)).data;
    expect(page).toMatchObject({ why: null, hours: 2, team: [{ id, why: null, gap: 0 }], food: [{ id: "biscotto", dice: 2 }] });
    expect(page.team[0].dice.forza.rissa).toBe(4);
    expect(page.trainer.dice.classe.empatia).toBe(5);
    const train = { do: "train", pokemon: [id], attribute: "forza", skill: "rissa", difficulty: 2, coach: { attribute: "classe", skill: "empatia" } };
    expect((await s.act({ ...train, attribute: "ali" })).data.message).toContain("non esiste");
    expect((await s.act({ ...train, food: { item: "corda", pokemon: id } })).data.message).toContain("questo cibo");
    next = { minuti: 5 };
    expect((await s.act({ ...train, food: { item: "biscotto", pokemon: id }, text: "Fumo, su per gli scogli!" })).status).toBe(200);
    // On the table at once; in its pocket only when it is told.
    let v = await s.view();
    expect(last(v, "player")).toMatchObject({ content: "Fumo, su per gli scogli!", meta: { train: { difficulty: 2, net: 5, meal: "biscotto", results: [{ name: "Fumo", rolls: [[6, 6, 6, 6, 6, 6]], ok: true, points: 7 }] } } });
    expect((await s.table()).team[0].points).toBe(0);
    expect((await s.act(train)).data.message).toContain("una volta al giorno");
    // The others are told how long it takes, and what they do takes its own time.
    expect(last(v, "system").content).toMatch(/Ada Ferri allena la squadra: ci vogliono 2 ore, fino alle \d\d:\d\d\. Bruno Neri: che cosa fai nel frattempo\?/);
    v = await s.turn("Resto sul molo", s.b);
    expect((await s.table()).team[0].points).toBe(0);
    expect(last(v).meta.clock.passed).not.toContain("ore");
    expect((await s.view()).busy).toMatchObject({ what: "allenare la squadra" });
    expect(v.groups).toMatchObject([{ busy: { what: "allenare la squadra" }, playing: false }, { who: [{ name: "Bruno Neri", me: true }], playing: true }]);
    expect((await s.act({ do: "say", text: "Vado al faro" })).data.message).toContain("fino");
    // Bruno waits: straight to the hour Ada has finished.
    expect((await s.act({ do: "pass" }, s.b)).status).toBe(200);
    await s.drain();
    expect((await s.table()).team[0].points).toBe(7);
    expect((await s.table()).bag.some((b: any) => b.id === "biscotto")).toBe(false);
    const asked = s.asked.filter((a) => a.role === "planner").at(-1)!.user;
    expect(asked).toContain("Nessun altro ha qualcosa da fare: il turno dura 115 minuti");
    expect(asked).toContain("Forza + Rissa: ci riesce al primo tentativo");
    v = await s.view();
    expect(v).toMatchObject({ busy: null, groups: null, no_training: expect.stringContaining("una volta al giorno") });
    // Taken back, the points were never given, and it is still going on.
    await s.admin({ do: "undo" });
    expect((await s.table()).team[0].points).toBe(0);
    expect((await s.view()).busy).toMatchObject({ what: "allenare la squadra" });
    await s.act({ do: "pass" }, s.b);
    await s.drain();
    next = { fino_a: "08:00" };
    await s.act({ do: "say", text: "Dormo fino a domani" });
    await s.turn("Dormo anch'io", s.b);
    expect((await s.view()).no_training).toBeNull();
  });

  it("asks before something long: how long, whether they are sure, and what the others do meanwhile", async () => {
    let next: object = {};
    let who = ["Bruno Neri"];
    const s = await story({ planner: () => plan(next, who) }, true);
    next = { attivita_lunga: [{ chi: "Ada", cosa: "riparare la barca", minuti: 180, dove: "Il capanno" }], minuti: 5 };
    await s.act({ do: "say", text: "Riparo la barca nel capanno" });
    let v = await s.turn("Parlo con i pescatori", s.b);
    // Nothing has happened yet: Bruno's play is kept, and only Ada is awaited.
    expect(last(v).content).toMatch(/Ada Ferri, riparare la barca: ci vogliono circa 3 ore, fino alle \d\d:\d\d\. Vuoi farlo davvero\?$/);
    expect(v.round).toMatchObject({ phase: "tempo", waiting: ["Ada Ferri"] });
    v = await s.view();
    expect(v.long.asks).toMatchObject([{ mine: true, what: "riparare la barca", time: "circa 3 ore", yes: false }]);
    expect((await s.act({ do: "long", yes: true }, s.b)).status).toBe(400);
    // Yes: she is at it, elsewhere, while Bruno's play is told.
    expect((await s.act({ do: "long", yes: true })).status).toBe(200);
    await s.drain();
    v = await s.view();
    const asked = s.asked.filter((a) => a.role === "planner").at(-1)!.user;
    expect(asked).toContain("Il giocatore ha confermato: comincia adesso");
    expect(asked).toContain("Parlo con i pescatori");
    expect(v.busy).toMatchObject({ what: "riparare la barca" });
    expect(v.groups).toMatchObject([{ place: "Il capanno", who: [{ me: true }] }, { place: "Molo di Punta Nera", playing: true }]);
    expect(s.asked.filter((a) => a.role === "narrator").at(-1)!.user).toContain("Ada Ferri è ancora occupato (riparare la barca)");
    // A play that would last past her hour ends there, and she plays again.
    next = { minuti: 600, dove_sono: [{ chi: "Ada", luogo: "Molo di Punta Nera" }] };
    who = ["Bruno Neri", "Ada Ferri"];
    v = await s.turn("Esploro gli scogli", s.b);
    expect(last(v).meta.clock.passed).toContain("2 ore");
    expect((await s.view()).busy).toBeNull();
    // Changing one's mind: the play is dropped and they are awaited for another one; to stop before the time gives nothing.
    next = { attivita_lunga: [{ chi: "Ada", cosa: "dormire sul molo", minuti: 90 }] };
    await s.act({ do: "say", text: "Dormo" });
    await s.turn("Guardo il mare", s.b);
    await s.act({ do: "say", text: "No" });
    v = await s.view();
    expect(v.long).toBeNull();
    expect(v.round.waiting).toEqual(["Ada Ferri"]);
    next = {};
    await s.turn("Lancio un sasso");
    const text = s.asked.filter((a) => a.role === "planner").at(-1)!.user;
    expect(text).toContain("Lancio un sasso");
    expect(text).toContain("Guardo il mare");
    expect(text.split("<azione>").at(-1)).not.toContain("Dormo");
  });

  it("asks the one who had passed what they do meanwhile, and lets them stop before the time", async () => {
    let next: object = { attivita_lunga: [{ chi: "Ada Ferri", cosa: "cercare conchiglie", minuti: 120 }] };
    const s = await story({ planner: () => plan(next, ["Ada Ferri", "Bruno Neri"]) }, true);
    await s.act({ do: "say", text: "Cerco conchiglie" });
    await s.act({ do: "pass" }, s.b);
    await s.drain();
    let v = await s.view();
    expect(last(v).content).toContain("Bruno Neri: che cosa fai nel frattempo?");
    expect(v.round.waiting).toHaveLength(2);
    next = { minuti: 10 };
    await s.act({ do: "say", text: "Sì" });
    v = await s.turn("Pesco", s.b);
    expect((await s.view()).busy).toMatchObject({ what: "cercare conchiglie" });
    expect((await s.act({ do: "stop_long" })).status).toBe(200);
    expect((await s.view()).busy).toBeNull();
    expect((await s.act({ do: "stop_long" })).status).toBe(400);
  });

  it("two groups in two places: each has its answers and its hour, and the word goes where the Master takes the scene", async () => {
    let who = ["Ada Ferri", "Bruno Neri"];
    let next: object = {};
    const cave = { scena: { luogo: "La grotta delle lampade", area: "Punta Nera", ambiente: "grotta" } };
    const s = await story({ planner: (a) => plan(a.user.includes("Entro nella grotta") && !a.user.includes("Chiudo le casse") ? { ...next, ...cave } : next, who) }, true);
    const planner = () => s.asked.filter((a) => a.role === "planner").at(-1)!.user;
    next = { dove_sono: [{ chi: "Ada", luogo: "Molo di Punta Nera" }, { chi: "Bruno", luogo: "La grotta delle lampade" }], invito: "Ada, la corda si tende: la molli?" };
    await s.act({ do: "say", text: "Resto qui" });
    let v = await s.turn("Vado alla grotta", s.b);
    // It goes on with the one the invitation is for, and the message ends with her.
    expect(s.asked.filter((a) => a.role === "narrator").at(-1)!.user).toContain("Si continua con Ada Ferri");
    expect(last(v).content).toMatch(/Ada, la corda si tende: la molli\?$/);
    expect(last(v).meta.next_for).toEqual(["Ada Ferri"]);
    expect(v.groups).toMatchObject([{ place: "Molo di Punta Nera" }, { place: "La grotta delle lampade", who: [{ name: "Bruno Neri", me: true }] }]);
    expect(s.asked.filter((a) => a.role === "narrator").at(-1)!.user).toContain("GRUPPI SEPARATI");
    expect(v.scene.place).toBe("La grotta delle lampade");
    // One at a time, even with nothing between them. Ada: her own answer, for her only, and only her time passes.
    expect(v.round.waiting).toEqual(["Ada Ferri"]);
    const hour = v.scene.hour;
    who = ["Ada Ferri"];
    next = { minuti: 40 };
    v = await s.turn("Sistemo le reti");
    expect(last(v).meta.scene_for).toEqual(["Ada Ferri"]);
    expect(planner()).toContain("- Bruno Neri (La grotta delle lampade): per loro sono le");
    expect(v.scene.hour).not.toBe(hour);
    expect((await s.view(s.b)).scene).toMatchObject({ hour, place: "La grotta delle lampade" });
    // Bruno is 40 minutes behind, but the Master was asking her: the scene stays hers (Riccardo, 01/01/2027).
    expect(v.round.waiting).toEqual(["Ada Ferri"]);
    expect(planner()).toContain("La scena è appena tornata da loro");
    next = { minuti: 0, stacco: { a: "Bruno", sospeso: "una luce si accende sul mare", ripresa: "Alla grotta Bruno ha il piede sul primo scalino. Scende?" } };
    v = await s.turn("Guardo il mare");
    expect(s.asked.filter((a) => a.role === "narrator").at(-1)!.user).toMatch(/STACCO: .*Ada Ferri resta in sospeso[\s\S]*una luce si accende sul mare[\s\S]*la scena passa a Bruno Neri \(La grotta delle lampade\)/);
    expect(last(v).content).toMatch(/\n\nAlla grotta Bruno ha il piede sul primo scalino\. Scende\?$/);
    expect(last(v).meta).toMatchObject({ scene_for: ["Ada Ferri"], next_for: ["Bruno Neri"] });
    // Now it is Bruno's: Ada may only write out of game, until the scene is hers again.
    expect(v.round.waiting).toEqual(["Bruno Neri"]);
    expect(v.groups).toMatchObject([{ playing: false, next: false }, { playing: true }]);
    const turns = s.asked.filter((a) => a.role === "planner").length;
    const no = await s.act({ do: "say", text: "Chiudo le casse" });
    expect(no.status).toBe(400);
    expect(JSON.stringify(no.data)).toContain("in scena l'altro gruppo (Bruno Neri)");
    expect((await s.act({ do: "pass" })).status).toBe(400);
    expect((await s.act({ do: "ask", text: "Quanto è lontana la grotta?" })).status).toBeLessThan(300);
    await s.drain();
    expect(s.asked.filter((a) => a.role === "planner")).toHaveLength(turns);
    who = ["Bruno Neri", "Ada Ferri"];
    next = { minuti: 60 };
    await s.act({ do: "say", text: "Entro nella grotta" }, s.b);
    await s.drain();
    expect((await s.act({ do: "say", text: "Chiudo le casse" })).status).toBe(400);
    next = { ...cave, minuti: 0, stacco: { a: "Ada Ferri" } };
    await s.act({ do: "say", text: "Ascolto l'eco" }, s.b);
    await s.drain();
    // The Master wrote nothing to take her up again: the system does.
    expect(last(await s.view()).content).toMatch(/\n\nIntanto torniamo da Ada Ferri \(Molo di Punta Nera\)\. Che cosa fa Ada Ferri\?$/);
    next = { minuti: 60 };
    expect((await s.act({ do: "say", text: "Chiudo le casse" })).status).toBeLessThan(300);
    await s.drain();
    const later = s.asked.filter((a) => a.role === "planner").slice(turns).map((a) => a.user);
    const bruno = later[0]!, ada = later.at(-1)!;
    expect(bruno).toContain("Entro nella grotta");
    expect(bruno).not.toContain("Chiudo le casse");
    expect(bruno).not.toContain("Sistemo le reti");
    expect(bruno).toContain("40 minuti più avanti di questo gruppo");
    expect(ada).toContain("Chiudo le casse");
    expect(ada).not.toContain("Entro nella grotta");
    // To do nothing is to wait for the others: no turn, their hour comes.
    expect((await s.view()).round.waiting).toEqual(["Ada Ferri"]);
    await s.act({ do: "pass" });
    v = await s.view(s.b);
    expect(v.round.waiting).toEqual(["Bruno Neri"]);
    await s.act({ do: "pass" }, s.b);
    v = await s.view(s.b);
    expect(last(v, "system").content).toMatch(/Bruno Neri: nessuna azione\. Il tempo passa fino/);
    expect(v.round.waiting).toEqual(["Ada Ferri"]);
    // Ada goes to him: together again.
    who = ["Ada Ferri"];
    next = { scena: { luogo: "Grotta delle lampade", area: "Punta Nera", ambiente: "grotta" } };
    v = await s.turn("Raggiungo Bruno nella grotta");
    expect(v.groups).toBeNull();
    expect(last(v, "system").content).toContain("Ada Ferri e Bruno Neri sono di nuovo insieme");
    expect(v.round.waiting).toEqual(["Ada Ferri", "Bruno Neri"]);
    // Taken back, they are apart as before.
    await s.admin({ do: "undo" });
    expect((await s.view()).groups).toHaveLength(2);
  });

  it("a thread of the story goes beat by beat: the planner knows it, the players never do, and it is undone with the turn", async () => {
    const hook = "Orsola chiede aiuto sul molo: la sua barca ha urtato gli scogli nel buio";
    const filoni = [{ id: "f1", ruolo: "principale", nome: "Chi spegne i fari", domanda: "Dove sono le lampade?", posta: "Le barche si perdono", tappe: [
      { tipo: "aggancio", cosa: hook }, { tipo: "svolta", cosa: "SEGRETO-SVOLTA: le lampade le ha nascoste Orsola", credono: "che sia la banda", segnali: "Orsola ha le dita nere di pece" },
      { tipo: "climax", cosa: "SEGRETO-CLIMAX: la grotta si allaga" },
    ] }];
    let next: object = {};
    const s = await story({ planner: () => plan(next), prep: () => ({ ...PREP, filoni }) });
    const threads = async () => (await call("GET", `/admin/matches/${s.m}/pokerole/story`)).data.threads;
    await s.turn("Guardo le barche");
    const planner = () => s.asked.filter((a) => a.role === "planner").at(-1)!.user;
    expect(planner()).toMatch(/<copione>[\s\S]*PROSSIMA TAPPA \[t1\], aggancio/);
    // Said and not there to be read: it has not happened.
    next = { tappa: { id: "t1", filone: "f1", fatto: "Il vento gira" } };
    await s.turn("Ascolto il mare");
    await s.turn("Cerco Orsola");
    expect(planner()).toContain("PROSSIMA TAPPA [t1]");
    next = { fatti: [`${hook}.`], tappa: { id: "t1", filone: "f1", fatto: hook }, guida: "salto", invito: "Aspettate la bassa marea, o partite subito?" };
    await s.turn("Saluto Orsola");
    expect(s.asked.filter((a) => a.role === "narrator").at(-1)!.user).toContain("la proposta del Master ai giocatori");
    next = {};
    const v = await s.turn("Aspettiamo la bassa marea");
    expect(planner()).toMatch(/PROSSIMA TAPPA \[t2\], svolta[\s\S]*HAI PROPOSTO un salto nel tempo/);
    for (const a of s.asked.filter((x) => x.role === "narrator")) expect(a.user).not.toMatch(/SEGRETO-(SVOLTA|CLIMAX)/);
    expect(JSON.stringify(v)).not.toMatch(/SEGRETO-(SVOLTA|CLIMAX)|Chi spegne i fari/);
    const before = JSON.stringify(await threads());
    expect(before).toContain("Chi spegne i fari");
    await s.admin({ do: "undo" });
    await s.admin({ do: "undo" });
    await s.turn("Torno al molo");
    expect(planner()).toContain("PROSSIMA TAPPA [t1]");
  });

  it("people have a plan with hours: off stage it goes on by itself, a beat waits, nobody reads it, and it is undone", async () => {
    const filoni = [{ id: "f1", ruolo: "principale", nome: "Chi spegne i fari", domanda: "Dove sono le lampade?", posta: "Le barche si perdono", tappe: [
      { tipo: "aggancio", cosa: "Mirta confessa davanti a tutti di avere venduto la chiave" }, { tipo: "climax", cosa: "SEGRETO-CLIMAX: la grotta si allaga" },
    ] }];
    const agende = [
      { nome: "Orsola", filone: "f1", carattere: "Parla a scatti", obiettivo: "SEGRETO-VOGLIA", dove: "alla grotta", piano: [
        { passo: "Carica le lampade sulla barca", entro: "Giorno 1, ore 10:30", traccia: "casse in meno" }, { passo: "Prende il largo", entro: "Giorno 1, ore 23:00", traccia: "una vela" }] },
      { nome: "Mirta", filone: "f1", obiettivo: "Togliersi un peso", piano: [{ passo: "Confessa di avere venduto la chiave", tappa: "t1", entro: "Giorno 1, ore 10:20", traccia: "piange" }, { passo: "Torna a casa dalla sorella", entro: "Giorno 1, ore 23:30", traccia: "una luce accesa" }] },
    ];
    let next: object = {};
    const s = await story({ planner: () => plan(next), prep: () => ({ ...PREP, filoni }), agendas: () => ({ agende, secondari: [{ nome: "Elio", carattere: "Chiacchierone", vuole: "vendere le reti", reazione: "chiude il banco" }] }) });
    const secrets = async () => (await call("GET", `/admin/matches/${s.m}/pokerole/story`)).data;
    const planner = () => s.asked.filter((a) => a.role === "planner").at(-1)!.user;
    // Written after the opening, from the threads and the hour of the story.
    const asked = s.asked.filter((a) => a.role === "agendas");
    expect(asked).toHaveLength(1);
    expect(asked[0]!.user).toMatch(/<filoni>[\s\S]*Chi spegne i fari[\s\S]*<orologio>\s*Adesso: Giorno 1, ore \d\d:\d\d\./);
    expect((await secrets()).agendas.map((a: any) => [a.name, a.thread, a.steps[0].by])).toEqual([["Orsola", "f1", "Giorno 1, ore 10:30"], ["Mirta", "f1", "Giorno 1, ore 10:20"]]);
    await s.turn("Guardo le barche");
    expect(planner()).toMatch(/<piani_png>[\s\S]*Orsola[\s\S]*ADESSO: Carica le lampade sulla barca, finisce Giorno 1, ore 10:30/);
    expect(planner()).not.toMatch(/2000-01|\bi PG\b/);
    expect((await secrets()).agendas[0].steps.map((x: any) => x.done)).toEqual([false, false]);
    // Three hours go by: what was off stage has happened, the beat of the story has not.
    next = { minuti: 180 };
    const v = await s.turn("Dormo fino al pomeriggio");
    let all = (await secrets()).agendas;
    expect(all[0].steps.map((x: any) => x.done)).toEqual([true, false]);
    expect(all[0].did.join()).toContain("traccia: casse in meno");
    expect(all[1].steps[0].done).toBe(false);
    expect(JSON.stringify(v)).not.toMatch(/SEGRETO-VOGLIA|casse in meno/);
    for (const a of s.asked.filter((x) => x.role === "narrator")) expect(a.user).not.toMatch(/SEGRETO-VOGLIA|casse in meno/);
    // Taken back with the turn.
    await s.admin({ do: "undo" });
    expect((await secrets()).agendas[0].steps.map((x: any) => x.done)).toEqual([false, false]);
    // Done before the players: the step, and the beat it was.
    next = { scena: { luogo: "Molo di Punta Nera", presenti: ["Mirta"], ambiente: "acqua" }, fatti: ["Mirta confessa davanti a tutti: la chiave l'ha venduta lei."], agende: [{ chi: "Mirta", fa: "Confessa davanti a tutti di avere venduto la chiave", passo_compiuto: true }] };
    await s.turn("Chiedo a Mirta della chiave");
    const after = await secrets();
    expect(after.agendas.find((a: any) => a.name === "Mirta").steps[0].done).toBe(true);
    expect(after.threads.list[0].beats[0].done).toBe(true);
  });

  it("what the players miss is flagged, thought again, and decided by hand if the admin wants", async () => {
    let next: object = {};
    const s = await story({ planner: () => plan(next), prep: (a) => (a.user.includes("<agganci_persi>") ? { ...PREP, aggancio: { agganci: [{ id: "a1", decisione: "recupera", come: "Una lettera di Orsola" }], evento: "Una barca senza nessuno arriva al molo" } } : PREP) });
    const secrets = async () => (await call("GET", `/admin/matches/${s.m}/pokerole/story`)).data;
    // Enough turns since the first preparation.
    for (let i = 0; i < 4; i++) await s.turn(`Cammino ${i}`);
    next = { trama: { passo: "fermo", perso: "Orsola se n'è andata senza dire della chiave" } };
    await s.turn("Ignoro la barcaiola");
    await s.drain();
    const preps = s.asked.filter((a) => a.role === "prep" && a.user.includes("Orsola se n'è andata"));
    expect(preps.length).toBe(1);
    next = { trama: { passo: "fermo" } };
    await s.turn("Guardo il mare");
    let asked = s.asked.filter((a) => a.role === "planner").at(-1)!.user;
    expect(asked).toContain("Una barca senza nessuno arriva al molo");
    expect(asked).toContain("[a1] perso, da recuperare");
    expect(JSON.stringify(await s.view())).not.toContain("Orsola se n'è andata");
    // By hand: it is lost, and that is that.
    expect((await s.admin({ do: "hook", id: "a9", decision: "lascia", how: "" })).status).toBe(400);
    expect((await s.admin({ do: "hook", id: "a1", decision: "lascia", how: "La chiave finisce in mare" })).status).toBe(200);
    await s.drain();
    expect(JSON.stringify(await secrets())).toContain("La chiave finisce in mare");
    await s.turn("Aspetto");
    asked = s.asked.filter((a) => a.role === "planner").at(-1)!.user;
    expect(asked).toContain("perso per sempre, non riproporlo");
  });

  it("points buy a rank, moves and an evolution; the Master tells only the evolution", async () => {
    const s = await story({}, false, { more: { ...EXTRA, ...LINE }, trainer: { goals: ["uno", "due", "tre"] } });
    const g = grow(s);
    await points(s.stub, 80);
    let v = await g.get();
    expect(v).toMatchObject({ points: 80, gap: 0, rank: { to: "standard", cost: 15, why: "prima deve salire di rango il suo allenatore" }, evolve: [{ form: 0, ok: true, cost: 30, name: null, portrait: null }] });
    expect(JSON.stringify(v)).not.toContain("Brumone");
    expect((await g.do({ do: "raise", spread: v.rank.suggestion, learn: [] })).status).toBe(400);

    // The trainer first: every goal reached, new points, new goals.
    const path = `${s.base}/growth`;
    expect((await call("GET", path, undefined, s.a)).data.step.why).toBe("mancano ancora 3 traguardi");
    for (const i of [0, 1, 2]) await call("PUT", `${s.base}/goals/${i}`, { done: true }, s.a);
    const up = (await call("GET", path, undefined, s.a)).data;
    expect(up.step).toMatchObject({ to: "standard", why: null, points: { attributes: 6, social: 6, skills: 14 } });
    const spread = { attributes: { vitalita: 3, destrezza: 3 }, social: { classe: 3, acume: 3 }, skills: { rissa: 3, lancio: 3, evasione: 3, natura: 3, empatia: 2 } };
    expect((await call("POST", path, { spread, goals: ["quattro"] }, s.a)).data.message).toContain("almeno 3 traguardi nuovi");
    const t = (await call("POST", path, { spread, goals: ["quattro", "cinque", "sei"] }, s.a)).data.trainers[0];
    expect(t).toMatchObject({ rank: "standard", goals: ["quattro", "cinque", "sei"], goals_done: [], past_goals: ["uno", "due", "tre"] });
    expect((await call("POST", `${s.base}/goals`, { text: "sette" }, s.a)).data.trainers[0].goals).toHaveLength(4);
    expect(t.team[0].grows).toEqual({ rank: true, evolution: true, retrain: false });

    v = await g.get();
    const { learn, ...sp } = v.rank.suggestion;
    const r = await g.do({ do: "raise", spread: { attributes: sp.attributes, social: sp.social, skills: sp.skills }, learn });
    expect(r.status, JSON.stringify(r.data)).toBe(200);
    expect(r.data.points).toBe(65);
    expect((await s.table()).team[0].rank).toBe("standard");

    // Out of its reach, forgotten, learned from a disc that then is gone.
    expect(r.data.lessons.find((l: any) => l.id === "incendio")).toMatchObject({ source: "limiti", cost: 5, why: expect.stringContaining("devono arrivare a 7") });
    const known = (await call("GET", `${s.base}/pokemon/${s.ta.team[0].id}`, undefined, s.a)).data.moves.map((m: any) => m.id);
    expect((await g.do({ do: "forget", move: known[0] })).status).toBe(200);
    expect((await g.do({ do: "learn", move: known[0] })).data.points).toBe(64);
    await call("POST", `/admin/matches/${s.m}/pokerole/trainers/${s.ta.id}/give`, { item: { id: "dt-base", qty: 1 } });
    expect((await g.get()).machines).toEqual([{ item: "dt-base", name: "DT - Prova", power: "base", once: true }]);
    // Only what many species know: here, nothing at all.
    expect((await g.machine("dt-base")).lessons).toEqual([]);
    expect((await g.do({ do: "learn", move: "finta", machine: "corda" })).data.message).toContain("non è nella borsa");

    const e = await g.do({ do: "evolve", form: 0 });
    expect(e.status, JSON.stringify(e.data)).toBe(200);
    expect(e.data).toMatchObject({ points: 34, retrain: { cost: 0, free: true }, evolve: [], before: [{ name: "Brumotto" }] });
    let view = await s.view();
    expect(last(view, "system")).toMatchObject({ content: "Fumo si evolve in Brumone!", meta: { event: "evolution", evolution: { name: "Fumo", from: { name: "Brumotto" }, to: { name: "Brumone", portrait: FACE } } } });
    await s.drain();
    view = await s.view();
    expect(last(view)).toMatchObject({ content: "Una luce avvolge Fumo.", meta: { clock: { text: "Giorno 1, ore 09:00" } } });
    const told = s.asked.filter((a) => a.role === "evolution");
    expect(told).toHaveLength(1);
    expect(told[0]!.user).toContain("Brumone: fuoco e volante");
    expect((await s.table()).team[0]).toMatchObject({ species: "Brumone", name: "Fumo", grows: { retrain: true } });
    // Once, its points for free.
    const again = (await g.get()).retrain.suggestion;
    const back = await g.do({ do: "retrain", spread: again, forget: [] });
    expect(back.data).toMatchObject({ points: 34, retrain: { cost: 20, free: false } });
    // The play before all this is taken back with what came after.
    await s.admin({ do: "undo" });
    expect((await s.table()).team[0]).toMatchObject({ species: "Brumotto", rank: "principiante" });
  });

  it("nobody grows while the Master answers or a battle is on, and never someone else's", async () => {
    let step = 0;
    let slow = true;
    const s = await story({ planner: async () => {
      if (++step < 2) return plan();
      while (slow) await new Promise((r) => setTimeout(r, 10));
      return plan({ incontro: { chi: "Ada", specie: ["Granchione"], livello: "facile" } }, ["Ada Ferri", "Bruno Neri"]);
    } }, true, { more: { ...EXTRA, ...LINE } });
    const g = grow(s);
    await points(s.stub, 80);
    expect((await g.do({ do: "forget", move: "finta" }, s.b)).status).toBe(403);
    await s.act({ do: "say", text: "Guardo" });
    await s.act({ do: "say", text: "Guardo anch'io" }, s.b);
    expect((await g.do({ do: "forget", move: "finta" })).status).toBe(409);
    slow = false;
    await s.drain();
    expect((await s.act({ do: "train", pokemon: [s.ta.team[0].id], attribute: "forza", skill: "rissa", difficulty: 1, coach: { attribute: "classe", skill: "empatia" } })).data.message).toContain("hai qualcuno davanti");
    await s.act({ do: "fight", team: [] });
    expect((await g.do({ do: "evolve", form: 0 })).data.message).toContain("durante una lotta");
  });

  it("the ability one chooses is the one it fights with, and a caught one keeps its own", async () => {
    let step = 0;
    const s = await story({ planner: () => (++step === 2 ? plan({ incontro: { chi: "Ada", specie: ["Granchione"], livello: "facile" } }) : plan()) }, false, { more: { ...EXTRA, species: [...LINE.species, species({ id: "granchione", num: 2, name: "Granchione", full_name: "Granchione", types: ["acqua"], abilities: ["passofelpato", "pellefredda"], starter: undefined })] } });
    const at = `${s.base}/pokemon/${s.ta.team[0].id}`;
    const chosen = async () => (await call("GET", at, undefined, s.a)).data.abilities.find((a: any) => a.chosen).id;
    expect(await chosen()).toBe("passofelpato");
    expect((await call("PATCH", at, { ability: "volo" }, s.a)).status).toBe(400);
    expect((await call("PATCH", at, { ability: "pellefredda" }, s.a)).status).toBe(200);
    expect(await chosen()).toBe("pellefredda");
    await s.turn("Cerco tra gli scogli");
    await s.act({ do: "fight", team: [] });
    const fightAct = (b: object) => call("POST", `${s.base}/story/battle`, b, s.a);
    let b = (await call("GET", `${s.base}/story/battle`, undefined, s.a)).data.battle;
    expect(b.me.mons[0].ability.name).toBe("Pellefredda");
    for (let i = 0; i < 30 && b.ask?.kind !== "act"; i++) b = (await fightAct({ do: "choose", seq: b.seq, choice: { type: "take" } })).data.battle;
    b = (await fightAct({ do: "choose", seq: b.seq, choice: { type: "ball", item: "sfera" } })).data.battle;
    await fightAct({ do: "close", seq: b.seq });
    // Every die is high: of the two it was the second.
    const caught = (await s.table()).team[1];
    expect((await call("GET", `${s.base}/pokemon/${caught.id}`, undefined, s.a)).data.abilities.find((a: any) => a.chosen).id).toBe("pellefredda");
  });

  it("one too strong for its trainer does as it likes in battle, and will not train", async () => {
    const s = await story();
    await call("POST", `/admin/matches/${s.m}/pokerole/trainers/${s.ta.id}/give`, { pokemon: { species: "granchione", rank: "avanzato" } });
    const id = (await s.table()).team[1].id;
    expect((await s.table()).team[1].gap).toBe(2);
    expect((await s.act({ do: "train", pokemon: [id], attribute: "forza", skill: "rissa", difficulty: 1, coach: { attribute: "classe", skill: "empatia" } })).data.message).toContain("si rifiuta di allenarsi");
    let b = (await call("POST", `${s.base}/arena`, { kind: "wild", rank: "iniziale", species: "brumotto", team: [{ id }] }, s.a)).data.battle;
    expect(b.ask).toMatchObject({ kind: "act", unruly: true });
    expect(b.ask.options.map((o: any) => o.type)).toEqual(expect.arrayContaining(["let", "flee"]));
    expect(b.ask.options.some((o: any) => ["move", "hold", "finish", "will"].includes(o.type))).toBe(false);
    const choose = (choice: object) => call("POST", `${s.base}/arena/choose`, { seq: b.seq, choice }, s.a);
    expect((await choose({ type: "move", move: "finta" })).data.message).toContain("non ti ascolta");
    // By itself it goes on to the end, reactions included: nobody is asked anything else.
    for (let i = 0; i < 200 && !b.over; i++) {
      const r = await choose({ type: "let" });
      expect(r.status, JSON.stringify(r.data)).toBe(200);
      b = r.data.battle;
      if (!b.over) expect(b.ask).toMatchObject({ kind: "act", unruly: true });
    }
    expect(b.over).not.toBeNull();
    // One that listens takes orders, not leave.
    b = (await call("POST", `${s.base}/arena`, { kind: "wild", rank: "iniziale", species: "brumotto", team: [{ id: s.ta.team[0].id }] }, s.a)).data.battle;
    expect((await choose({ type: "let" })).data.message).toContain("dagli un ordine");
  });

  it("what an evolution waits for happens in the story, bonds move with a reason", async () => {
    let next: object = {};
    const s = await story({
      planner: () => plan(next),
      summary: () => ({ riassunto: "Ada cerca le lampade rubate dal faro di Punta Nera.", episodio: "", fatti: [], legami: [{ pokemon: "Fumo", felicita: 3, lealta: 0, motivo: "Ada lo ha asciugato dopo la pioggia." }, { pokemon: "Nessuno", felicita: 1, lealta: 1, motivo: "x" }] }),
    }, false, { more: { ...EXTRA, species: LINE.species.map((x) => (x.id === "brumotto" ? { ...x, evolution_time: null, evolution_how: "Scambio" } : x)) } });
    const g = grow(s);
    expect(s.asked.find((a) => a.role === "planner")!.user).toContain("si evolve con: scambio");
    expect((await g.get()).evolve[0]).toMatchObject({ ok: false, needs: [{ hint: "deve succedere nella storia" }] });
    next = { evoluzioni: [{ chi: "Ada Ferri", pokemon: "Fumo" }] };
    let v = await s.turn("Scambio Fumo con Orsola, e poi lo riprendo");
    expect(v.messages.some((m: any) => m.meta?.event === "ready")).toBe(true);
    expect((await g.get()).evolve[0]).toMatchObject({ ok: true, needs: [{ hint: "è successo" }] });
    // A night passes: with enough turns behind, the archivist looks back.
    next = {};
    for (let i = 0; i < 4; i++) await s.turn(`Passo ${i}`);
    expect(s.asked.filter((a) => a.role === "summary")).toHaveLength(0);
    next = { fino_a: "07:00" };
    v = await s.turn("Dormo");
    const asked = s.asked.filter((a) => a.role === "summary");
    expect(asked).toHaveLength(1);
    expect(asked[0]!.user).toContain("Fumo (di Ada Ferri): Natura allegra, Felicità 2 su 5, Lealtà 2 su 5");
    expect(last(await s.view(), "system")).toMatchObject({ content: "Fumo: Felicità +1, ora 3. Ada lo ha asciugato dopo la pioggia.", meta: { event: "bond" } });
    expect((await call("GET", `${s.base}/pokemon/${s.ta.team[0].id}`, undefined, s.a)).data).toMatchObject({ happiness: 3, loyalty: 2 });
  });
});

describe("Goals from the story", () => {
  const goal = (traguardo: string, over = {}) => ({ chi: "Ada Ferri", traguardo, perche: "Hai promesso a Orsola di pensarci tu.", ...over });

  it("the Master proposes one from what the player does; accepted, it counts; refused, it does not come back", async () => {
    let next: object[] = [goal("Riaccendere il faro di Punta Nera")];
    const s = await story({ goals: () => ({ proposte: next }) });
    const asked = () => s.asked.filter((a) => a.role === "goals");
    for (let i = 0; i < 4; i++) await s.turn(`Passo ${i}`);
    expect(asked()).toHaveLength(0);
    let v = await s.turn("Prometto a Orsola che penserò io al faro");
    expect(asked()).toHaveLength(1);
    const { system, user } = asked()[0]!;
    expect(user).toContain("Prometto a Orsola");
    expect(user).toContain("SERVE 1 traguardo, per il rango principiante");
    expect(user).toContain("Troppo poco: comprare qualcosa");
    // It cannot give away what it does not know.
    expect(system + user).not.toContain("SEGRETO");
    v = await s.view();
    expect(v.goal).toEqual({ text: "Riaccendere il faro di Punta Nera", why: "Hai promesso a Orsola di pensarci tu." });
    expect((await s.view(s.b)).goal).toBeNull();
    expect(v.messages.some((m: any) => m.content.includes("Riaccendere"))).toBe(false);

    const answer = (text: string, accept: boolean, key = s.a) => call("POST", `${s.base}/goals/offer`, { text, accept }, key);
    expect((await answer("Un altro", true)).status).toBe(400);
    const t = (await answer("Riaccendere il faro di Punta Nera", true)).data.trainers[0];
    expect([t.goals.at(-1), t.story_goals, t.goal_offer]).toEqual(["Riaccendere il faro di Punta Nera", ["Riaccendere il faro di Punta Nera"], null]);
    expect(last(await s.view(), "system").content).toBe("Ada Ferri ha un nuovo traguardo: Riaccendere il faro di Punta Nera");
    expect((await answer("Riaccendere il faro di Punta Nera", true)).status).toBe(400);
    await s.turn("Vado al faro");
    expect(s.asked.filter((a) => a.role === "planner").at(-1)!.user).toContain("Riaccendere il faro di Punta Nera");

    // The next one, refused: said again in other words, it is not offered.
    next = [goal("Battere Orsola in una gara di barche")];
    for (let i = 0; i < 5; i++) await s.turn(`Remo ${i}`);
    expect((await s.view()).goal.text).toBe("Battere Orsola in una gara di barche");
    const n = (await s.table()).goals.length;
    await answer("Battere Orsola in una gara di barche", false);
    expect([(await s.view()).goal, (await s.table()).goals.length]).toEqual([null, n]);
    next = [goal("Battere Orsola nella gara delle barche")];
    const before = asked().length;
    for (let i = 0; i < 6; i++) await s.turn(`Onda ${i}`);
    expect(asked().length).toBe(before + 2);
    expect(asked().at(-1)!.user).toContain("che Ada Ferri ha già o ha rifiutato");
    expect((await s.view()).goal).toBeNull();
  });

  it("too easy or too hard for the rank is asked again; who can go up gets three for the next one", async () => {
    let next: object[][] = [];
    const s = await story({ goals: () => ({ proposte: next.shift() ?? [] }) }, false, { trainer: { goals: ["uno", "due", "tre"] } });
    await runInDurableObject(s.stub, (i: MatchDO) => {
      const sql = (i as unknown as { ctx: DurableObjectState }).ctx.storage.sql;
      for (const r of sql.exec<{ id: string; data_json: string }>("SELECT id, data_json FROM pk_trainers").toArray()) sql.exec("UPDATE pk_trainers SET data_json = ? WHERE id = ?", JSON.stringify({ ...JSON.parse(r.data_json), rank: "avanzato" }), r.id);
    });
    next = [[goal("Catturare un Brumotto tutto mio", { genere: "cattura", specie: "Brumotto" })], [goal("Scoprire chi comanda la banda delle lampade")]];
    for (let i = 0; i < 5; i++) await s.turn(`Passo ${i}`);
    const asked = s.asked.filter((a) => a.role === "goals");
    expect(asked).toHaveLength(2);
    expect(asked[1]!.user).toContain("catturare Brumotto è troppo facile per il rango avanzato");
    expect((await s.view()).goal.text).toBe("Scoprire chi comanda la banda delle lampade");
    await call("POST", `${s.base}/goals/offer`, { text: "Scoprire chi comanda la banda delle lampade", accept: true }, s.a);

    // Any three of the four are enough, and the goals of the next rank are thought for it.
    const growth = async () => (await call("GET", `${s.base}/growth`, undefined, s.a)).data;
    expect((await growth()).step.why).toBe("mancano ancora 3 traguardi");
    for (const i of [0, 1, 3]) await call("PUT", `${s.base}/goals/${i}`, { done: true }, s.a);
    next = [["Vincere il torneo d'inverno", "Trovare la balena di nebbia", "Sfidare il guardiano del nord", "Uno di troppo"].map((x) => goal(x))];
    await s.turn("Guardo il mare");
    expect(s.asked.filter((a) => a.role === "goals").at(-1)!.user).toContain("SERVONO 3 traguardi diversi, per il rango esperto");
    expect(await growth()).toMatchObject({ step: { to: "esperto", why: null }, unreached: ["tre"], ideas: ["Vincere il torneo d'inverno", "Trovare la balena di nebbia", "Sfidare il guardiano del nord"] });
    expect((await s.view()).goal).toBeNull();
  });
});

describe("Will, Balls, contests, adventures", () => {
  const TIRO = { chi: "Ada Ferri", con: "allenatore", attributo: "percezione", abilita: "allerta", difficolta: 1, per: "guardare lontano" };
  const asks = (tiri: object[]) => ({ planner: ({ user }: Asked) => (user.includes("Tiri fatti") ? plan() : plan({ tiri: tiri.map((t) => ({ ...STAKES, ...t })), fatti: [] })) });

  it("tempting fate rolls a failed die again for the whole scene, and shuts out defying destiny", async () => {
    const s = await story(asks([TIRO]));
    let v = await s.turn("Guardo lontano.");
    expect(v.checks[0]).toMatchObject({ luck: false, eased: 0 });
    const before = (await s.table()).will.now;
    expect((await s.act({ do: "will", check: v.checks[0].id, use: "pain" })).data.message).toContain("dolore");
    v = (await s.act({ do: "will", check: v.checks[0].id, use: "luck" })).data;
    expect(v.checks[0].luck).toBe(true);
    expect((await s.table()).will.now).toBe(before - 1);
    expect((await s.act({ do: "roll", check: v.checks[0].id, will: true })).data.message).toContain("destino");
    await runInDurableObject(s.stub, (i: MatchDO) => { let k = 0; i.pkRng = () => (k++ < v.checks[0].dice ? 0 : 0.99); });
    v = (await s.act({ do: "roll", check: v.checks[0].id, will: false })).data;
    const told = v.messages.find((m: any) => m.meta?.check).meta.check;
    expect(told.done.rolled).toHaveLength(told.dice + 1);
    expect(told.done.net).toBe(1);
    await s.drain();
    // Same place, a little later: it still holds, and costs nothing more.
    expect((await s.turn("Guardo ancora.")).checks[0].luck).toBe(true);
    expect((await s.table()).will.now).toBe(before - 1);
  });

  it("pain weighs on people too, not on Vitality nor on Will; the last point spent is said", async () => {
    const s = await story(asks([{ ...TIRO, abilita: "allerta" }]));
    await call("PATCH", `/admin/matches/${s.m}/pokerole/trainers/${s.ta.id}`, { hp: 1, will: 1 });
    let v = await s.turn("Guardo lontano.");
    expect(v.checks[0].minus).toBe(3);
    v = (await s.act({ do: "will", check: v.checks[0].id, use: "pain" })).data;
    expect(v.checks[0]).toMatchObject({ minus: 2, eased: 1 });
    expect(last(v, "system").content).toContain("ultimo punto Volontà");
    expect((await s.act({ do: "will", check: v.checks[0].id, use: "pain" })).data.message).toContain("Volontà");
    await s.act({ do: "roll", check: v.checks[0].id, will: false });
    await s.drain();
    expect(s.asked.filter((a) => a.role === "planner").at(-1)!.user).toContain("senza più Volontà");
    const t = { ...ada(), rank: "principiante" as const, money: 0, hp: 1, will: 1, badges: [], goals_done: [] };
    expect(trainerCheck(t, "vitalita", "atletica", settings())!.minus).toBe(0);
    expect(trainerCheck(t, "volonta", "", settings())).toMatchObject({ minus: 0, label: "Volontà" });
  });

  it("who is out of the Ball: called by the player, by the story, by a roll; the Ball is quiet", async () => {
    let out: string[] | null = null;
    const s = await story({ planner: () => plan(out ? { fuori: [{ chi: "Ada Ferri", pokemon: out }], pokemon: [{ nome: "Fumo", gesto: "annusa il vento" }] } : {}) });
    const id = s.ta.team[0].id;
    expect((await s.view()).out[s.ta.id]).toEqual([id]);
    expect((await s.act({ do: "ball", pokemon: id, out: false })).data.out[s.ta.id]).toEqual([]);
    await s.turn("Cammino da sola.");
    const asked = (role: Role) => s.asked.filter((a) => a.role === role).at(-1)!.user;
    expect(asked("planner")).toContain("nella Ball");
    expect(asked("narrator")).toContain("Nessun Pokémon fuori");
    out = ["Fumo"];
    expect((await s.turn("Chiamo Fumo.")).out[s.ta.id]).toEqual([id]);
    expect(asked("narrator")).toContain("annusa il vento");
    await call("PATCH", `/admin/matches/${s.m}/pokerole/pokemon/${id}`, { hp: 0 });
    expect((await s.view()).out[s.ta.id]).toEqual([]);
    expect((await s.act({ do: "ball", pokemon: id, out: true })).status).toBe(400);
  });

  describe("moves out of a battle", () => {
    const support: Partial<MoveEntry> = { type: "normale", category: "supporto", power: "-", damage: "-", accuracy: { text: "Grazia + Fascino", traits: ["grazia"], skills: ["fascino"] } };
    const more = { moves: [
      move("soffio", { ...support, name: "Grinta Calda", effect: "Su Sé Stesso. Aumenta di 2 la Forza dell’Utilizzatore." }),
      move("finta", { ...support, name: "Pioggerella", effect: "Bersaglia il Campo di Lotta. Attiva il Meteo Pioggia. Durata 4 Round." }),
      move("brace", { ...support, name: "Riposino", effect: "Su Sé Stesso. Cura Semplice. Se ha successo, spendi 1 Punto Volontà per attivare l’effetto." }),
    ] };
    const setup = async (two = false) => {
      const o = { next: {} as object, who: two ? ["Ada Ferri", "Bruno Neri"] : ["Ada Ferri"] };
      const s = await story({ planner: () => plan({ minuti: 5, ...o.next }, o.who) }, two, { more });
      const id = s.ta.team[0].id as string;
      const use = async (m: string, over = {}) => { const r = await s.act({ do: "move", pokemon: id, move: m, ...over }); await s.drain(); return { r, v: await s.view() }; };
      const notes = (v: any) => v.messages.filter((m: any) => m.role === "system").map((m: any) => m.content);
      return { ...s, o, id, use, notes, planner: () => s.asked.filter((a) => a.role === "planner").at(-1)!.user };
    };

    it("the page says what each does; used, it counts in the rolls until the scene ends, and the end is said", async () => {
      const s = await setup();
      const page = (await call("GET", `${s.base}/moves`, undefined, s.a)).data;
      expect(page).toMatchObject({ why: null, hours: 6, team: [{ id: s.id, out: true, why: null }] });
      expect(page.team[0].moves.find((m: any) => m.id === "soffio")).toMatchObject({ name: "Grinta Calda", why: null, outside: { lasts: "fino a fine scena", will: false, on: "self" } });
      expect((await s.use("incendio")).r.data.message).toContain("non la conosce");
      let { v } = await s.use("soffio", { text: "Forza, Fumo!" });
      expect(last(v, "player")).toMatchObject({ content: "Fumo usa Grinta Calda. Forza, Fumo!", meta: { move: { name: "Grinta Calda" } } });
      expect(s.planner()).toContain("mosse: graffio-caldo, Grinta Calda, Pioggerella");
      expect(s.planner().split("<mosse_usate>")[1]).toContain("Dura fino a fine scena");
      expect(v.active).toMatchObject([{ mine: true, who: "Fumo", move: "Grinta Calda", until: "fino a fine scena", ball: true }]);
      expect(s.notes(v).at(-1)).toContain("Vale fino a fine scena, o finché non rientra nella Ball");
      s.o.next = { tiri: [{ ...STAKES, chi: "Ada Ferri", con: "Fumo", attributo: "forza", abilita: "rissa", difficolta: 1 }] };
      v = await s.turn("Fumo sposta la cassa.");
      expect(v.checks[0]).toMatchObject({ dice: 6, label: "Forza + Rissa, +2 per Grinta Calda" });
      s.o.next = {};
      await s.act({ do: "roll", check: v.checks[0].id, will: false });
      await s.drain();
      expect((await s.view()).active).toHaveLength(1);
      // The situation is over: said once, and it no longer counts.
      s.o.next = { nuova_scena: true };
      v = await s.turn("Ce ne andiamo a dormire.");
      expect(v.active).toEqual([]);
      expect(s.notes(v).at(-1)).toBe("La scena è finita: la situazione è cambiata. Non vale più: Grinta Calda di Fumo.");
      await s.act({ do: "undo" });
      expect((await s.view()).active).toHaveLength(1);
    });

    it("another area, hours or the Ball end it too; the weather goes by itself after some minutes", async () => {
      const s = await setup();
      const ends = async (then: () => Promise<any>) => { s.o.next = {}; await s.use("soffio"); const v = await then(); expect(v.active).toEqual([]); return s.notes(v).at(-1); };
      expect(await ends(async () => { s.o.next = { scena: { luogo: "Radura", area: "Bosco del crinale", ambiente: "foresta" } }; return s.turn("Vado nel bosco."); })).toContain("vi siete spostati altrove");
      expect(await ends(async () => { s.o.next = { minuti: 400 }; return s.turn("Aspetto la sera."); })).toContain("più di 6 ore");
      expect(await ends(async () => (await s.act({ do: "ball", pokemon: s.id, out: false })).data)).toBe("Finisce, perché il Pokémon rientra nella Ball: Grinta Calda di Fumo.");
      s.o.next = {};
      let v = (await s.use("finta")).v;
      expect(v.active).toMatchObject([{ move: "Pioggerella", ball: false }]);
      expect((await s.act({ do: "ball", pokemon: s.id, out: false })).data.active).toHaveLength(1);
      await s.turn("Guardo la pioggia.");
      v = await s.turn("Guardo ancora.");
      expect(v.active).toEqual([]);
      expect(s.notes(v).at(-1)).toContain("il tempo è passato: Pioggerella di Fumo");
    });

    it("healing is real and costs Will; without Will, or with a failed roll, nothing happens", async () => {
      const s = await setup();
      await call("PATCH", `/admin/matches/${s.m}/pokerole/pokemon/${s.id}`, { hp: 1, will: 1 });
      let { r, v } = await s.use("brace");
      const mon = async () => (await s.table()).team[0];
      expect(s.notes(v).at(-1)).toContain("recupera 3 PS");
      expect((await mon()).hp.now).toBe(4);
      ({ r, v } = await s.use("brace"));
      expect(r.data.message).toContain("Volontà");
      s.o.next = { tiri: [{ ...STAKES, chi: "Ada Ferri", con: "Fumo", mossa: "Grinta Calda", difficolta: 6 }] };
      v = await s.turn("Fumo usa Grinta Calda.");
      expect(v.checks[0]).toMatchObject({ label: "Grinta Calda (Grazia + Fascino)" });
      await runInDurableObject(s.stub, (i: MatchDO) => { i.pkRng = () => 0; });
      s.o.next = {};
      await s.act({ do: "roll", check: v.checks[0].id, will: false });
      await s.drain();
      v = await s.view();
      expect(v.active).toEqual([]);
    });

    it("named in a player's words it needs the plan; what the plan stops is stopped", async () => {
      const s = await setup();
      let v = await s.turn("Non uso Grinta Calda, aspetto.");
      expect(s.planner()).toContain("nominata nella giocata");
      expect(v.active).toEqual([]);
      const used = (esito: string, over = {}) => ({ mosse: [{ chi: "Ada Ferri", pokemon: "Fumo", mossa: "Grinta Calda", esito, ...over }] });
      s.o.next = used("riesce", { effetto: "Fumo gonfia il petto." });
      v = await s.turn("Fumo, Grinta Calda!");
      expect(v.active).toHaveLength(1);
      expect(s.asked.filter((a) => a.role === "narrator").at(-1)!.user).toContain("MOSSA: Fumo usa Grinta Calda: ci riesce. Fumo gonfia il petto.");
      s.o.next = used("finisce");
      v = await s.turn("Fumo si calma.");
      expect(v.active).toEqual([]);
      expect(s.notes(v).at(-1)).toContain("si è interrotta");
    });

    it("the Pokémon of the others use theirs too: the Master knows them, and the game keeps count", async () => {
      const s = await setup();
      s.o.next = { scena: { luogo: "Molo di Punta Nera", ambiente: "acqua", presenti: ["Mirta, postina con un Nebulone"] } };
      await s.turn("Saluto Mirta.");
      s.o.next = { mosse: [{ chi: "Mirta", pokemon: "Nebulone", mossa: "Pioggerella", esito: "riesce", effetto: "Una pioggia sottile bagna il molo." }] };
      let v = await s.turn("Chiedo a Mirta una mano.");
      const seen = s.planner().split("<pokemon_degli_altri>")[1]!.split("</")[0]!;
      expect(seen).toContain("Nebulone, di Mirta:");
      expect(seen).toContain("Pioggerella (Cambia il tempo qui attorno: pioggia)");
      expect(seen).not.toContain("Brumotto");
      expect(s.notes(v).at(-1)).toBe("Nebulone di Mirta usa Pioggerella: Una pioggia sottile bagna il molo. Vale per circa 10 minuti.");
      expect(v.active).toMatchObject([{ mine: false, who: "Nebulone di Mirta", move: "Pioggerella" }]);
      expect(s.asked.filter((a) => a.role === "narrator").at(-1)!.user).toContain("MOSSA: Nebulone di Mirta usa Pioggerella: ci riesce");
      // It heals one of the players' for real, once in a scene; and what it gives counts in their rolls.
      await call("PATCH", `/admin/matches/${s.m}/pokerole/pokemon/${s.id}`, { hp: 1 });
      s.o.next = { mosse: [{ chi: "Mirta", pokemon: "Nebulone", mossa: "Grinta Calda", su: "Fumo", esito: "riesce" }] };
      v = await s.turn("Aspetto.");
      // On itself only: nothing goes to Fumo, and it does not end because no player has it out of a Ball.
      expect(v.active.map((a: any) => a.move)).toContain("Grinta Calda");
      s.o.next = { tiri: [{ ...STAKES, chi: "Ada Ferri", con: "Fumo", attributo: "forza", abilita: "rissa", difficolta: 1 }] };
      v = await s.turn("Fumo spinge.");
      expect(v.checks[0].label).toBe("Forza + Rissa");
      expect((await s.table()).team[0].will.now).toBe(s.ta.team[0].will.now);
    });

    it("a move its species cannot learn is sent back; a wild one's stays with it in the battle, and stops there", async () => {
      const s = await setup();
      s.o.next = { incontro: { chi: "Ada Ferri", specie: ["Granchione"], livello: "facile" } };
      await s.turn("Guardo l'acqua.");
      let tries = 0;
      const wild = (mossa: string) => ({ mosse: [{ chi: "", pokemon: "Granchione", mossa, esito: "riesce" }] });
      Object.defineProperty(s.o, "next", { configurable: true, get: () => wild(tries++ ? "Grinta Calda" : "Mossa Mai Vista") });
      let v = await s.turn("Lo osservo.");
      expect(tries).toBe(2);
      expect(s.asked.filter((a) => a.role === "planner").at(-1)!.user).toContain("Granchione non può conoscere Mossa Mai Vista");
      expect(v.active).toMatchObject([{ who: "Granchione", move: "Grinta Calda" }]);
      await s.act({ do: "fight", team: [s.id], reactions: "chiedi" });
      v = await s.view();
      expect(v.active).toEqual([]);
      expect(s.notes(v).at(-1)).toContain("Grinta Calda di Granchione");
      const foe = await runInDurableObject(s.stub, (i: MatchDO) => { const b = (i as any).fights.open(s.ta.id).engine.b; return JSON.stringify(Object.values(b.mons).filter((m: any) => m.side === 1)); });
      expect(foe).toContain("soffio");
    });

    it("a battle is another scene: what those in it had stops there, and they are told", async () => {
      const s = await setup(true);
      await s.act({ do: "move", pokemon: s.id, move: "soffio" });
      const theirs = (await s.view(s.b)).messages.length && (await s.table(s.b)).team[0].id;
      s.o.next = { incontro: { chi: "Ada Ferri", specie: ["Granchione"], livello: "facile" } };
      await s.act({ do: "move", pokemon: theirs, move: "soffio" }, s.b);
      await s.drain();
      expect((await s.view()).active).toHaveLength(2);
      await s.act({ do: "fight", team: [s.id], reactions: "chiedi" });
      const v = await s.view();
      expect(v.fight).toBeTruthy();
      expect(v.active.map((a: any) => a.who)).toEqual(["Cenere"]);
      expect(s.notes(v).at(-1)).toContain("comincia una lotta. Non vale più: Grinta Calda di Fumo");
    });
  });

  it("two players in one turn: a ladder, and nobody's play is forgotten", async () => {
    const giocate = [{ chi: "Bruno Neri", fa: "sale", quando: 2, cosa_cambia: "La lanterna si accende" }, { chi: "Ada Ferri", fa: "apre", quando: 1, cosa_cambia: "Il portone si spalanca" }];
    const s = await story({ planner: ({ user }) => plan(user.includes("Apro") ? { giocate } : {}, ["Ada Ferri", "Bruno Neri"]), narrator: ({ user }) => (user.includes("SCALETTA") ? "Ada spinge il portone.\n\nChe cosa fate?" : "Il mare è calmo. Che cosa fate?") }, true);
    const long = `Salgo la scala ${"piano ".repeat(1500)}`;
    await s.act({ do: "say", text: long.slice(0, 3900) }, s.b);
    const v = await s.turn("Apro il portone");
    const told = s.asked.filter((a) => a.role === "narrator").map((a) => a.user);
    expect(told.at(-1)).toContain("Hai dimenticato la giocata di Bruno Neri");
    expect(told.at(-1)).toContain("1. Ada Ferri (apre): Il portone si spalanca.\n2. Bruno Neri (sale): La lanterna si accende.");
    expect(last(v).content).toBe("Ada spinge il portone.\n\nBruno Neri: La lanterna si accende.\n\nChe cosa fate?");
  });

  describe("rolls that count, and people who are there for a reason", () => {
    const ROLL = { chi: "Ada Ferri", attributo: "destrezza", abilita: "furtivita", difficolta: 1, per: "passare senza farsi sentire, altrimenti la guardia potrebbe sentirti", perche: "La guardia è a un passo", se_riesce: "Ada arriva alle lampade rubate", se_fallisce: "La guardia chiude il cancello e tiene la sua borsa", ferita: 1 };
    const run = async (rng: number, after: object = {}) => {
      const s = await story({ planner: ({ user }) => (user.includes("Tiri fatti") ? plan(after) : plan({ tiri: [ROLL], fatti: [] })) });
      const v = await s.turn("Passo dietro la guardia.");
      await runInDurableObject(s.stub, (i: MatchDO) => { i.pkRng = () => rng; });
      await s.act({ do: "roll", check: v.checks[0].id, will: false });
      await s.drain();
      return { ...s, asks: v, v: await s.view(), user: s.asked.filter((a) => a.role === "planner").at(-1)!.user, told: s.asked.filter((a) => a.role === "narrator").at(-1)!.user };
    };

    it("before the dice the player reads what the roll is for, and nothing of what comes of it either way", async () => {
      const s = await run(0);
      expect(s.asks.checks[0].purpose).toBe("per passare senza farsi sentire");
      expect(s.asks.checks[0].risk).toBeUndefined();
      expect(JSON.stringify([s.asks, s.v.messages.filter((m: any) => m.meta?.check)])).not.toMatch(/tiene la sua borsa|lampade rubate|potrebbe sentirti|stakes/);
    });

    it("a failure costs what had been decided: the Master is told, the story says it, and it hurts", async () => {
      const s = await run(0);
      expect(s.user).toContain("DECISO PRIMA DEI DADI, succede adesso: La guardia chiude il cancello e tiene la sua borsa");
      // The plan forgot to say it, twice: what was decided holds.
      expect(s.user).toContain("in \"esiti\" manca che cosa comporta il tiro di Ada Ferri");
      expect(s.told).toContain("TIRO di Ada Ferri, fallito");
      const m = s.v.messages.filter((x: any) => x.role === "system").at(-1);
      expect(m.meta.event).toBe("outcome bad");
      expect(m.content).toMatch(/^Ada Ferri, tiro fallito[^:]*: La guardia chiude il cancello e tiene la sua borsa\. Ada Ferri perde \d PS\.$/);
    });

    it("a success says what it has given", async () => {
      const s = await run(0.99, { esiti: [{ chi: "Ada Ferri", conseguenza: "Trova tre lampade con lo stemma del faro." }] });
      expect(s.v.messages.filter((x: any) => x.role === "system").at(-1)).toMatchObject({ meta: { event: "outcome" }, content: expect.stringContaining("Trova tre lampade con lo stemma del faro.") });
      expect(s.user).not.toContain("<errore>");
    });

    it("a roll with nothing at stake is sent back", async () => {
      const s = await story({ planner: ({ user }) => (user.includes("<errore>") ? plan() : plan({ tiri: [{ ...ROLL, se_fallisce: "Non succede niente di che" }], fatti: [] })) });
      const v = await s.turn("Faccio una foto al faro.");
      expect(v.checks).toEqual([]);
      expect(s.asked.filter((a) => a.role === "planner").at(-1)!.user).toContain("non rischia niente");
    });

    it("who comes in without a reason is sent back; the reason is remembered, seen by the admin alone, and undone", async () => {
      const here = { scena: { luogo: "Molo di Punta Nera", ambiente: "acqua", presenti: ["Mirta, postina"] } };
      let full = false;
      const s = await story({ planner: ({ user }) => { if (user.includes("Saluto")) { if (!user.includes("<errore>")) return plan(here); full = true; } return plan({ ...here, ...(full ? { scopi: [{ nome: "Mirta", perche: "cerca una lettera caduta in acqua", coerenza: "ogni mattina consegna la posta alle barche", porta_a: "ha visto chi portava via le lampade" }, { nome: "Fischio della nave", tipo: "evento", perche: "chiama i marinai a bordo", coerenza: "la nave salpa a quest'ora, con la marea", porta_a: "resta poco tempo per salire", stato: "servito" }] } : {}) }); } });
      await s.turn("Saluto la postina.");
      expect(s.asked.filter((a) => a.role === "planner").at(-1)!.user).toContain("manca perché ci sono Mirta, postina");
      const v = await s.turn("Le chiedo della notte scorsa.");
      const user = s.asked.filter((a) => a.role === "planner").at(-1)!.user;
      expect(user.split("<copione>")[1]).toContain("Mirta: è qui perché cerca una lettera caduta in acqua. Qui e adesso: ogni mattina consegna la posta alle barche. Porta a: ha visto chi portava via le lampade.");
      expect(JSON.stringify(v)).not.toMatch(/chi portava via|consegna la posta|salpa a quest/);
      expect(s.asked.filter((a) => a.role === "narrator").at(-1)!.user).not.toMatch(/chi portava via|consegna la posta/);
      const secret = (await call("GET", `/admin/matches/${s.m}/pokerole/story`)).data;
      expect(secret.purposes).toMatchObject([{ name: "Mirta", leads: "ha visto chi portava via le lampade", turns: 1 }]);
      expect(secret.stage).toMatchObject({ now: [{ name: "Mirta", kind: "persona", place: "Molo di Punta Nera" }], before: [{ name: "Fischio della nave", kind: "evento", end: "servito" }] });
    });
  });

  it("a contest: three phases, the others' marks one at a time, the prize, then the Master tells it", async () => {
    const s = await story({ planner: ({ user }) => (user.includes("Concorso appena finito") ? plan() : plan({ concorso: { chi: "Ada", nome: "Gala del molo", categoria: "bellezza", rivali: ["Mirta, postina"] } })) });
    let v = await s.turn("Salgo sul palco.");
    expect(v.contest).toMatchObject({ name: "Gala del molo", invited: true, mine: null });
    expect(v.contest.board.every((r: any) => !r.me && r.scores.length === 0)).toBe(true);
    const id = s.ta.team[0].id;
    const show = (b: object) => s.act({ do: "contest", ...b });
    expect((await show({ act: "show", phase: 0, skill: "esibire", fate: false })).status).toBe(400);
    v = (await show({ act: "enter", pokemon: id })).data;
    expect(v.round.phase).toBe("concorso");
    expect((await s.act({ do: "say", text: "Intanto parlo." })).data.message).toContain("in gara");
    const options = async () => (await call("GET", `${s.base}/story/contest`, undefined, s.a)).data;
    expect((await options()).options.map((o: any) => o.skill)).toEqual(["esibire", "fascino", "etichetta"]);
    v = (await show({ act: "show", phase: 0, skill: "esibire", fate: false })).data;
    expect(v.contest.board.map((r: any) => r.scores.length)).toEqual(v.contest.board.map(() => 1));
    expect((await show({ act: "show", phase: 0, skill: "esibire", fate: false })).status).toBe(409);
    const wing = (await options()).options.find((o: any) => o.move === "colpo-d-ala");
    expect(wing.liked).toBe(true);
    const money = (await s.table()).money;
    await show({ act: "show", phase: 1, move: "colpo-d-ala", daring: true, fate: true });
    v = (await show({ act: "show", phase: 2, skill: "esibire", fate: false })).data;
    expect(v.contest).toBeNull();
    const board = v.messages.find((m: any) => m.meta?.contest).meta.contest.board;
    expect(board.map((r: any) => r.place)).toEqual(board.map((_: unknown, i: number) => i + 1));
    const mine = board.find((r: any) => r.player);
    expect((await s.table()).money - money).toBe(mine.place === 1 ? 600 : mine.place === 2 ? 200 : 0);
    await s.drain();
    expect(s.asked.filter((a) => a.role === "planner").at(-1)!.user).toContain("Gala del molo");
    expect((await s.view()).round.phase).toBe("giocate");
  });

  it("a roll the plan forgot to name goes to who acted, never lost", async () => {
    const roll = { chi: "allenatore", con: "allenatore", attributo: "percezione", abilita: "allerta", difficolta: 2, per: "vedere" };
    const s = await story({ planner: ({ user }) => (user.includes("Interrogo") ? { ...plan(), tiri: [roll, { ...roll, attributo: "acume", abilita: "empatia" }] } : plan()) }, true);
    await s.act({ do: "say", text: "Cerco le tracce." });
    const v = await s.turn("Interrogo la custode.", s.b);
    expect(v.checks.map((c: any) => c.label.split(" ")[0])).toEqual(["Percezione", "Acume"]);
    expect(new Set(v.checks.map((c: any) => c.who)).size).toBe(2);
  });

  it("the Balls follow the player's own words", () => {
    const team = ["Brumotto", "Granchione", "Fumo"];
    const read = (text: string) => Object.fromEntries(calledBalls(text, team));
    expect(read("Faccio uscire Granchione dalla Ball e richiamo Brumotto, poi parlo con Orsola.")).toEqual({ Granchione: true, Brumotto: false });
    expect(read("Lancio la Ball: Fumo, esci!")).toEqual({ Fumo: true });
    expect(read("Brumotto rientra nella Ball. Chiamo Granchione.")).toEqual({ Brumotto: false, Granchione: true });
    expect(read("Mando fuori Fumo e Granchione")).toEqual({ Fumo: true, Granchione: true });
    expect(read("Non richiamo Brumotto, lo accarezzo. Chiamo la signora Orsola che sta dietro il banco mentre Brumotto guarda.")).toEqual({});
    expect(read("Dico a Brumotto di cercare l'uscita")).toEqual({});
    expect(["Iscrivo Brumotto al Gala", "Voglio partecipare al concorso con Fumo", "Salgo sul palco per esibirmi"].map(wantsContest)).toEqual([true, true, true]);
    expect(["Non mi iscrivo al concorso", "Partecipo alla ricerca", "Guardo il palco"].map(wantsContest)).toEqual([false, false, false]);
  });

  it("an adventure with its characters: by name, checked, chosen by one player only, and its text starts the story", async () => {
    const g = await game();
    const base = `/admin/campaigns/${g.c}/pokerole`;
    const adv = (await call("POST", `${base}/adventures`, { title: "Il faro spento", intro: "Un molo nella nebbia.", notes: "Tono lieve.", script: "SEGRETO-COPIONE" })).data.id;
    const mon = { ...brumotto({ species: "Brumotto", moves: ["graffio-caldo", "soffio"] }), held: "ciondolo" };
    const bad = await call("POST", `${base}/premades`, { adventure: adv, trainer: ada(), team: [{ ...mon, species: "Inesistente" }] });
    expect(bad.data.message).toContain("Inesistente");
    const made = (await call("POST", `${base}/premades`, { adventure: adv, blurb: "Conosce il mare.", trainer: { ...ada({ name: "Orsola Vento" }), money: 500 }, team: [mon], bag: [{ item: "spruzzo", qty: 2 }] })).data;
    expect(made.warnings.join()).toContain("Mosse");
    expect((await call("POST", `${base}/premades/${made.id}/pokemon`, { species: "Granchione", rank: "iniziale" })).status).toBe(200);
    // Nothing of it before the match plays that adventure; the script is never for the players.
    expect((await call("GET", `${g.base}/trainer/ready`, undefined, g.a)).data.characters).toEqual([]);
    expect((await call("PUT", `/admin${g.base}/adventure`, { adventure: adv })).status).toBe(200);
    const view = (await call("GET", g.base, undefined, g.a)).data;
    expect(view.adventure).toEqual({ title: "Il faro spento", intro: "Un molo nella nebbia." });
    const ready = (await call("GET", `${g.base}/trainer/ready`, undefined, g.a)).data.characters;
    expect(ready[0]).toMatchObject({ name: "Orsola Vento", blurb: "Conosce il mare.", taken: false, warnings: [] });
    expect(JSON.stringify([view, ready])).not.toContain("SEGRETO");
    const t = (await call("POST", `${g.base}/trainer/ready`, { character: made.id }, g.a)).data.trainers[0];
    expect(t).toMatchObject({ name: "Orsola Vento", money: 500 });
    expect(t.team).toHaveLength(2);
    expect(t.team[0].hp.now).toBe(t.team[0].hp.max);
    expect(t.bag[0]).toMatchObject({ qty: 2, doses: 8 });
    expect((await call("POST", `${g.base}/trainer/ready`, { character: made.id }, g.b)).status).toBe(409);
    const asked = model();
    expect((await call("POST", `/admin${g.base}/story`, { do: "start" })).status).toBe(200);
    await drainJobs(env.MATCH.get(env.MATCH.idFromName(g.m)));
    expect(asked[0]!.user).toContain("SEGRETO-COPIONE");
    expect(asked[0]!.user).toContain("Tono lieve.");
    expect((await call("PUT", `/admin${g.base}/adventure`, { adventure: null })).status).toBe(400);
    expect((await call("DELETE", `${base}/adventures/${adv}`)).status).toBe(200);
    expect((await call("GET", `${base}/adventures`)).data.premades[0].adventure).toBeNull();
  });
});

describe("God mode", () => {
  const ops = (...operazioni: object[]) => ({ risposta: "Fatto.", operazioni });
  const fix = async (s: Awaited<ReturnType<typeof story>>, text: string) => {
    const r = await s.admin({ do: "god", text });
    expect(r.status, JSON.stringify(r.data)).toBe(200);
    await s.drain();
    const v = await s.view();
    expect(v.turn.status, v.turn.error).toBe("done");
    return { v, god: (await call("GET", `/admin/matches/${s.m}/pokerole/story`)).data.god };
  };

  it("puts sheets, bag, scene and memory right; the Master goes on from there; the secret part stays with the admin; undo takes it back", async () => {
    let step = 0;
    const s = await story({
      god: () => ops(
        { tipo: "allenatore", chi: "Ada", ps: 2, soldi: 777, valori: { Forza: 3 }, medaglie: ["Medaglia Lume"] }, { tipo: "pokemon", chi: "Ada Ferri", pokemon: "Fumo", ps: 1, stato: ["veleno"], felicita: 5, mosse: ["graffio-caldo"] },
        { tipo: "dai_pokemon", chi: "Ada", specie: "Granchione", rango: "iniziale", soprannome: "Chela" }, { tipo: "strumento", chi: "Ada", nome: "spruzzo", quanti: 1 }, { tipo: "scena", luogo: "Faro di Punta Nera", centro: true, presenti: ["Orsola", "Ada Ferri"] },
        { tipo: "ora", giorno: 2, ora: "21:30" }, { tipo: "fatto", testo: "Orsola è la ladra delle lampade" }, { tipo: "persona", nome: "Orsola", scheda: "Mente a tutti." }, { tipo: "regia", id: "ritmo", testo: "Racconta in poche righe.", voce: true }, { tipo: "regia", id: "orsola", testo: "Orsola resta gentile." },
        { tipo: "strumento", chi: "Ada", nome: "inesistente", quanti: 1 }, { tipo: "castello" },
      ),
      planner: () => plan({ scena: null, tiri: ++step === 2 ? [{ ...STAKES, chi: "Ada", attributo: "forza", abilita: "atletica" }] : [] }),
    });
    const before = await s.table();
    const { v, god } = await fix(s, "Ada ha 2 PS, e Orsola in segreto è la ladra");
    const now = await s.table();
    expect([now.hp.now, now.money, now.stats.attributes.forza, now.badges]).toEqual([2, 777, 3, ["Medaglia Lume"]]);
    expect(now.team.map((p: any) => [p.name, p.hp.now, p.status])).toEqual([["Fumo", 1, ["veleno"]], ["Chela", expect.any(Number), []]]);
    expect(now.bag.find((i: any) => i.id === "spruzzo").qty).toBe(1);
    expect(v.scene).toMatchObject({ place: "Faro di Punta Nera", center: true, day: 2, hour: "21:31" });
    expect(god.last[0]).toMatchObject({ instruction: expect.stringContaining("ladra"), failed: [expect.stringContaining("castello"), expect.stringContaining("inesistente")] });
    expect(god.last[0].done).toHaveLength(10);
    expect(god.rules.map((r: any) => r.id)).toEqual(["ritmo", "orsola"]);
    // The players read what changed on the table, and a new telling: never the secret.
    expect(last(v, "system").content).toContain("Ada Ferri: PS 2");
    expect(JSON.stringify(v)).not.toContain("ladra");
    expect(v.turn.mode).toBe("resume");
    expect(v.checks).toEqual([]);
    const [planner, narrator] = ["planner", "narrator"].map((r) => s.asked.filter((a) => a.role === r).at(-1)!.user);
    expect(planner).toContain("CHI CONDUCE IL TAVOLO HA APPENA CORRETTO");
    expect(planner).toContain("Orsola resta gentile.");
    expect(narrator).toContain("Racconta in poche righe.");
    expect(narrator).not.toMatch(/ladra|resta gentile|CORRETTO/);
    // Told once; what holds at every turn stays.
    await s.turn("Salgo le scale");
    const next = s.asked.filter((a) => a.role === "planner").at(-1)!.user;
    expect(next).not.toContain("APPENA CORRETTO");
    expect(next).toContain("Racconta in poche righe.");
    // Undone: first the play, then the correction with its telling.
    await s.admin({ do: "undo" });
    await s.admin({ do: "undo" });
    const back = await s.table();
    expect([back.hp, back.money, back.team.length, back.badges]).toEqual([before.hp, before.money, 1, []]);
    expect((await s.view()).messages.some((m: any) => m.content.startsWith("Correzione dell'admin"))).toBe(false);
  });

  it("back in time: to a telling, to what a player did, to the beginning", async () => {
    let to = 0;
    const s = await story({ god: () => ops({ tipo: "torna_a", messaggio: to }, { tipo: "regia", id: "tono", testo: "Più mistero." }) });
    const one = await s.turn("Guardo il molo");
    const told1 = last(one);
    // After the telling, and before the next play: it was so when that message was the last.
    expect((await s.act({ do: "ball", pokemon: s.ta.team[0].id, out: false })).status).toBe(200);
    const two = await s.turn("Entro nella grotta");
    const play2 = last(two, "player");
    await s.turn("Torno fuori");
    to = told1.id;
    let { v } = await fix(s, "Torna a prima della grotta");
    expect(v.messages.map((m: any) => m.content)).not.toContain("Entro nella grotta");
    expect(v.messages.some((m: any) => m.id === told1.id)).toBe(true);
    expect(v.out[s.ta.id]).toEqual([s.ta.team[0].id]);
    expect(v.turn.mode).toBe("resume");
    expect(s.asked.filter((a) => a.role === "planner").at(-1)!.user).toContain("La storia è tornata indietro");
    // To a play: the Master answers it again.
    const three = await s.turn("Entro nella grotta di nuovo");
    const play = last(three, "player");
    await s.turn("Accendo un fuoco");
    to = play.id;
    ({ v } = await fix(s, "Riscrivi la risposta sulla grotta"));
    expect([v.turn.mode, last(v, "player").content, last(v).id > last(three).id]).toEqual(["narrative", "Entro nella grotta di nuovo", true]);
    expect(play2.id).toBeLessThan(play.id);
    // The admin's word stays, whatever goes back; undoing the correction does not bring back what was taken away.
    await s.admin({ do: "undo" });
    await s.admin({ do: "undo" });
    v = await s.view();
    expect(v.messages.map((m: any) => m.content)).not.toContain("Accendo un fuoco");
    to = 0;
    ({ v } = await fix(s, "Ricomincia da capo"));
    expect([v.begun, v.told]).toEqual([false, false]);
    expect((await s.admin({ do: "start", notes: "" })).status).toBe(200);
    await s.drain();
    expect((await s.view()).told).toBe(true);
  });

  it("in a battle: values put right there, undone with it; stopped, the story goes on; a new challenge, dice called off", async () => {
    let step = 0;
    let now: object[] = [];
    const s = await story({ god: () => ops(...now), planner: () => (++step === 2 ? plan({ incontro: { chi: "Ada", specie: ["Granchione"], livello: "facile" } }) : step === 5 ? plan({ tiri: [{ ...STAKES, chi: "Ada", attributo: "percezione", abilita: "allerta" }] }) : plan()) });
    await s.turn("Cerco tra gli scogli");
    await s.act({ do: "fight", team: [] });
    const see = async () => (await call("GET", `${s.base}/story/battle`, undefined, s.a)).data.battle;
    const start = await see();
    now = [{ tipo: "in_lotta", chi: "Granchione", ps: 1 }, { tipo: "pokemon", chi: "Ada", pokemon: "Fumo", ps: 1 }];
    let { v, god } = await fix(s, "Granchione è quasi a terra");
    expect((await see()).foe.active.hp).toBeLessThan(start.foe.active.hp);
    expect([god.last[0].done[0], v.turn.mode, god.last[0].failed[0]]).toEqual([expect.stringContaining("PS 1/"), "god", expect.stringContaining("sta lottando")]);
    await s.admin({ do: "undo" });
    expect((await see()).foe.active.hp).toBe(start.foe.active.hp);
    now = [{ tipo: "pokemon", chi: "Ada", pokemon: "Fumo", ps: 2 }, { tipo: "ferma_lotta", chi: "Ada" }];
    ({ v, god } = await fix(s, "Ferma la lotta"));
    expect([v.fight, v.encounters, v.turn.mode, god.last[0].failed]).toEqual([null, [], "battle", []]);
    expect((await s.table()).team[0].hp.now).toBe(2);
    now = [{ tipo: "sfida", chi: "Ada", avversario: "Mirta", presentazione: "Una pescatrice decisa.", battuta: "Fatti sotto!", specie: ["Granchione"], quanti: 1 }];
    ({ v } = await fix(s, "Mirta la sfida adesso"));
    expect(v.encounters).toEqual([expect.objectContaining({ kind: "trainer", name: "Mirta", mine: true })]);
    now = [{ tipo: "togli_incontro", chi: "Ada" }];
    ({ v } = await fix(s, "Niente sfida"));
    expect(v.encounters).toEqual([]);
    // Dice awaited: a correction waits with them, or calls them off and the play is answered.
    v = await s.turn("Ascolto il mare");
    for (let i = 0; i < 3 && !v.checks.length; i++) {
      step = 4;
      v = await s.turn("Ascolto ancora");
    }
    expect(v.checks).toHaveLength(1);
    now = [{ tipo: "fatto", testo: "Il mare è calmo da giorni" }];
    ({ v } = await fix(s, "Il mare è calmo"));
    expect([v.checks.length, v.turn.mode]).toEqual([1, "god"]);
    now = [{ tipo: "togli_tiri" }];
    ({ v } = await fix(s, "Non serviva un tiro"));
    expect([v.checks.length, v.turn.mode]).toEqual([0, "resume"]);
    expect(s.asked.filter((a) => a.role === "planner").at(-1)!.user).toContain("Il mare è calmo");
  });

  it("a word on how to tell it, or on what comes later, is not a new telling: it holds from the next turn, until taken away", async () => {
    let now: object[] = [{ tipo: "regia", id: "tono", testo: "Più mistero.", voce: true }, { tipo: "piano", id: "ladro", testo: "Il ladro si pente." }];
    const s = await story({ god: () => ops(...now) });
    let { v, god } = await fix(s, "Più mistero, e il ladro si pente");
    expect([v.turn.mode, god.rules.length, god.course.length, v.messages.filter((m: any) => m.role === "master").length]).toEqual(["god", 1, 1, 1]);
    now = [{ tipo: "togli_regia", id: "Tono" }, { tipo: "togli_piano", id: "ladro" }, { tipo: "togli_regia", id: "boh" }];
    ({ v, god } = await fix(s, "Come prima"));
    expect([god.rules, god.course, god.last[0].failed.length]).toEqual([[], [], 1]);
    await s.turn("Guardo il molo");
    expect(s.asked.filter((a) => a.role === "narrator").at(-1)!.user).not.toContain("<regia>");
  });

  it("the page opens with the last messages only, even where more than two hundred have been written", async () => {
    const s = await story();
    await runInDurableObject(s.stub, (_i: MatchDO, st) => {
      for (let n = 0; n < 230; n++) st.storage.sql.exec("INSERT INTO messages (role, display_name, content, created_at, closed) VALUES (?, 'Ada Ferri', ?, '2026-12-29T10:00:00Z', ?)", n % 2 ? "player" : "master", `Riga ${n}`, n === 225 ? 1 : 0);
    });
    const v = (await call("GET", `/matches/${s.m}/pokerole/story?last=15`, undefined, s.a)).data;
    expect([v.messages.length, v.messages.at(-1).content, v.messages.some((m: any) => m.content === "Riga 225")]).toEqual([15, "Riga 229", false]);
    expect(v.scene).toBeTruthy();
    let [left, first, got] = [v.earlier, v.messages[0].id, 15];
    const total = left + 15;
    while (left) {
      const b = (await call("GET", `/matches/${s.m}/messages?before=${first}&limit=100`, undefined, s.a)).data;
      expect(b.messages.at(-1).id).toBeLessThan(first);
      [left, first, got] = [b.earlier, b.messages[0].id, got + b.messages.length];
    }
    expect([got, total >= 229]).toEqual([total, true]);
  });

  it("is only the admin's; what is not understood can be tried again; plays of a failed turn are not lost", async () => {
    let broken = true;
    const s = await story({ god: () => (broken ? "boh" : ops({ tipo: "adesso", testo: "Si spegne il faro." }, { tipo: "piano", id: "faro", testo: "Il faro resta spento." })), planner: ({ user }) => (broken && user.includes("Busso") ? new Response("no", { status: 400 }) : plan()) });
    expect((await s.act({ do: "god", text: "Ada è ricca" })).status).toBe(400);
    await s.act({ do: "say", text: "Busso alla porta" });
    await s.drain();
    expect((await s.view()).turn.status).toBe("failed");
    await s.admin({ do: "god", text: "Spegni il faro" });
    await s.drain();
    expect((await s.view()).turn).toMatchObject({ status: "failed", mode: "god", error: expect.stringContaining("non ha capito") });
    broken = false;
    expect((await s.admin({ do: "retry" })).status).toBe(200);
    await s.drain();
    const v = await s.view();
    expect([v.turn.mode, v.turn.status]).toEqual(["narrative", "done"]);
    const asked = s.asked.filter((a) => a.role === "planner").at(-1)!.user;
    expect(asked).toContain("Busso alla porta");
    expect(asked).toContain("Succede adesso: Si spegne il faro");
    expect(s.asked.filter((a) => a.role === "plan").at(-1)!.user).toContain("Il faro resta spento.");
  });
});

/** As the matches of before phase 6: who is who is only in the names. */
const byName = (sql: SqlStorage) => { for (const x of ["DELETE FROM meta WHERE key IN ('people_ids', 'people_next')", "DELETE FROM people", "DELETE FROM people_names"]) sql.exec(x); };

describe("what moving to ids would do (match/conversion.ts)", () => {
  it("reads the story and the copies for the undo, leaves the Pokémon out, and writes nothing", async () => {
    const g = await story({}, true, { old: true });
    await g.turn("Guardo il molo");
    const all = () => runInDurableObject(g.stub, (_i: MatchDO, s: DurableObjectState) =>
      JSON.stringify(["pk_story", "pk_snapshots", "pk_trainers", "people", "people_names", "meta"].map((t) => s.storage.sql.exec(`SELECT * FROM ${t}`).toArray())));
    await runInDurableObject(g.stub, (_i: MatchDO, s: DurableObjectState) => {
      const sql = s.storage.sql;
      const put = (k: string, v: unknown) => sql.exec("INSERT OR REPLACE INTO pk_story (key, value_json) VALUES (?, ?)", k, JSON.stringify(v));
      const scene = JSON.parse(sql.exec<{ value_json: string }>("SELECT value_json FROM pk_story WHERE key = 'scene'").one().value_json);
      put("scene", { ...scene, presenti: ["Orsola", "Granchione", "Fumo", "Bruno"] });
      put("faces", { "Orsola Riva": { key: "x", artist: null }, Orsola: { key: "x", artist: null } });
      put("shown", { "altri:orsola-riva/granchione": ["testata"], "altri:/granchione": ["testata"] });
      put("trials", { "?": { tries: 1, ok: false }, "carla rossi": { tries: 1, ok: true } });
      put("busy", { nessuno: { what: "pesca", where: "", until: 9 } });
      const id = sql.exec<{ id: number }>("SELECT max(turn_id) AS id FROM pk_snapshots").one().id;
      sql.exec("UPDATE pk_snapshots SET after_json = ? WHERE turn_id = ?", JSON.stringify({ pk_pokemon: [], pk_story: [{ key: "faces", value_json: JSON.stringify({ "Elio Conti": {} }) }] }), id);
    });
    const before = await all();
    const r = await call("GET", `/admin/matches/${g.m}/people`);
    expect(r.status, JSON.stringify(r.data)).toBe(200);
    expect(await all()).toBe(before);
    const names = r.data.people.map((p: any) => p.name);
    expect(names.slice(0, 2)).toEqual(["Ada Ferri", "Bruno Neri"]);
    expect(names.filter((n: string) => /orsola/i.test(n))).toEqual(["Orsola Riva"]);
    // A gym is of the scenario: its leader is nobody's entry.
    expect(names).not.toContain("carla rossi");
    expect(r.data.people.find((p: any) => p.name === "Elio Conti").past_only).toBe(true);
    expect(r.data.left_alone).toEqual(expect.arrayContaining(["Granchione", "Fumo"]));
    expect(names).not.toContain("Granchione");
    expect(r.data.lost_ids).toEqual([{ id: "nessuno", where: { busy: 1 } }]);
    expect(r.data.clashes).toEqual([{ person: "Orsola Riva", group: "faces", slots: ["Orsola Riva", "Orsola"] }]);
    expect(r.data.read.snapshots).toBeGreaterThan(0);
  });
});

describe("the story kept by the id of each person (games/pokerole/ids.ts)", () => {
  type Inside = { sql: SqlStorage; i: any; get: (k: string) => any; set: (k: string, v: unknown) => void; raw: (k: string) => any };
  const inside = <T>(stub: DurableObjectStub<MatchDO>, f: (x: Inside) => T | Promise<T>): Promise<T> => runInDurableObject(stub, async (i: any, s: DurableObjectState) => {
    const sql = s.storage.sql;
    return f({ sql, i, get: (k) => i.story.get(k), set: (k, v) => i.story.set(k, v), raw: (k) => JSON.parse(sql.exec<{ value_json: string }>("SELECT value_json FROM pk_story WHERE key = ?", k).one().value_json) });
  }) as Promise<T>;
  const ids = (sql: SqlStorage) => Object.fromEntries(loadPeople(sql).filter((p) => p.kind === "npc").map((p) => [p.name, p.id]));
  const purpose = (name: string, kind?: string) => ({ name, why: "", leads: "", since: 1, ...(kind ? { kind } : {}) });

  it("whatever a person is called there is one entry; Pokémon, crowds, players and gyms stay as they are written", async () => {
    const s = await story();
    await inside(s.stub, ({ sql, get, set, raw }) => {
      const scene = get("scene");
      set("memory", { ...get("memory"), people: { Orsola: "barcaiola", "Mirta (postina)": "ha perso una lettera" } });
      set("scene", { ...scene, presenti: ["Orsola"] });
      // She is here: Orsola Riva is her, and from now on she is called so.
      set("memory", { ...get("memory"), people: { ...get("memory").people, "Orsola Riva": "barcaiola, zoppica", "Un uomo": "di passaggio" } });
      const { "Orsola Riva": o, Mirta: m } = ids(sql) as Record<string, string>;
      expect(raw("memory").people).toEqual({ [o!]: "barcaiola, zoppica", [`${m} (postina)`]: "ha perso una lettera", "Un uomo": "di passaggio" });
      expect(get("memory").people).toEqual({ "Orsola Riva": "barcaiola, zoppica", "Mirta (postina)": "ha perso una lettera", "Un uomo": "di passaggio" });
      set("scene", { ...scene, presenti: ["Orsola, con la lanterna", "Granchione", "Fumo", "Due bambini", "Ada Ferri"] });
      expect(raw("scene").presenti).toEqual([`${o}, con la lanterna`, "Granchione", "Fumo", "Due bambini", "Ada Ferri"]);
      expect(get("scene").presenti[0]).toBe("Orsola Riva, con la lanterna");
      set("faces", { "Orsola Riva": { key: "a", artist: null }, Orsola: { key: "b", artist: null } });
      expect(get("faces")).toEqual({ "Orsola Riva": { key: "a", artist: null } });
      set("steadfast", { Orsola: true });
      set("faced", { Mirta: { team: [], names: [], fights: 2, lost: 1 } });
      set("purposes", [purpose("Orsola", "persona"), purpose("Lanterna", "oggetto"), purpose("Boa"), purpose("Mirta")]);
      set("staged", [purpose("Elio Conti", "persona")]);
      const elio = ids(sql)["Elio Conti"];
      expect([raw("steadfast"), Object.keys(raw("faced")), raw("purposes").map((p: any) => p.name), raw("staged")[0].name]).toEqual([{ [o!]: true }, [m], [o, "Lanterna", "Boa", m], elio]);
      set("encounters", [{ id: "x", trainer: s.ta.id, opponent: "Mirta" }, { id: "y", trainer: s.ta.id, opponent: "Orsola e Mirta" }, { id: "z", trainer: s.ta.id, opponent: "Un allenatore" }, { id: "w", trainer: s.ta.id, opponent: null }]);
      expect(raw("encounters").map((e: any) => e.opponent)).toEqual([m, "Orsola e Mirta", "Un allenatore", null]);
      set("shown", { "altri:orsola/granchione": ["testata"], "altri:/granchione": ["testata"], "altri:ragazzo/granchione": ["testata"] });
      expect(Object.keys(raw("shown"))).toEqual([`altri:${o}/granchione`, "altri:/granchione", "altri:ragazzo/granchione"]);
      expect(Object.keys(get("shown"))[0]).toBe("altri:orsola-riva/granchione");
      set("active", [{ id: "testata", trainer: s.ta.id, pokemon: "altri:orsola-riva/granchione", who: "Granchione di Orsola", move: "Testata", text: "", scene: 0, ends: null, stays: false }]);
      expect([raw("active")[0].pokemon, get("active")[0].pokemon]).toEqual([`altri:${o}/granchione`, "altri:orsola-riva/granchione"]);
      set("sides", [{ who: [s.ta.id], scene: { ...scene, presenti: ["Mirta"] }, purposes: [purpose("Mirta", "persona")], active: [], clock: 1, stretch: { n: 0, at: 0, area: "" }, here: null, last: 0, row: 0 }]);
      expect([raw("sides")[0].scene.presenti, raw("sides")[0].purposes[0].name, get("sides")[0].scene.presenti]).toEqual([[m], m, ["Mirta"]]);
      set("sides", []);
      set("trials", { orsola: { tries: 1, ok: false }, "?": { tries: 1, ok: false } });
      expect(Object.keys(raw("trials"))).toEqual(["orsola", "?"]);
      expect(Object.keys(ids(sql)).sort()).toEqual(["Elio Conti", "Mirta", "Orsola Riva"]);
    });
  });

  it("two found to be one are one everywhere, with what was known of both, also in the copies for the undo", async () => {
    const s = await story();
    const [from, into] = await inside(s.stub, ({ sql, i, get, set }) => {
      set("memory", { ...get("memory"), people: { "Uomo col mantello": "spia il molo", "Bastiano Neri": "fabbro" } });
      set("scene", { ...get("scene"), presenti: ["Uomo col mantello"] });
      set("faced", { "Bastiano Neri": { team: ["granchione"], names: ["Granchione"], fights: 1, lost: 1 } });
      const all = ids(sql);
      return [all["Uomo col mantello"], all["Bastiano Neri"]];
    });
    await s.turn("Aspetto");
    const r = await call("POST", `/admin/matches/${s.m}/people/join`, { from, into });
    expect(r.status, JSON.stringify(r.data)).toBe(200);
    await inside(s.stub, ({ get }) => {
      expect(get("memory").people).toEqual({ "Bastiano Neri": "fabbro spia il molo" });
      expect(get("faced")["Bastiano Neri"].fights).toBe(1);
    });
    expect((await s.admin({ do: "undo" })).status).toBe(200);
    await inside(s.stub, ({ get }) => expect([get("scene").presenti, Object.keys(get("memory").people)]).toEqual([["Bastiano Neri"], ["Bastiano Neri"]]));
  });

  it("the undo and going back take away who came in after, and nobody else", async () => {
    let who = ["Mirta"];
    const s = await story({ planner: () => plan({ scena: { luogo: "Molo di Punta Nera", ambiente: "acqua", presenti: who }, persone: who.map((nome) => ({ nome, scheda: `di ${nome} si sa poco` })), scopi: who.map((nome) => ({ nome, tipo: "persona", ruolo: "sfondo", perche: "passa", porta_a: "niente", stato: "nuovo" })) }) });
    await s.turn("Guardo il molo");
    const mirta = await inside(s.stub, ({ sql, raw }) => {
      expect(raw("scene").presenti).toEqual([ids(sql).Mirta]);
      return ids(sql).Mirta;
    });
    const told = last(await s.view()).id;
    who = ["Mirta Riva", "Elio Conti"];
    await s.turn("Saluto tutti");
    await inside(s.stub, ({ sql }) => expect(Object.keys(ids(sql)).sort()).toEqual(["Elio Conti", "Mirta Riva"]));
    expect((await s.act({ do: "undo" })).status).toBe(200);
    await inside(s.stub, ({ sql, get }) => expect([ids(sql), get("scene").presenti]).toEqual([{ Mirta: mirta }, ["Mirta"]]));
    await s.turn("Saluto tutti");
    await inside(s.stub, ({ sql, i, get }) => {
      expect(Object.keys(ids(sql))).toHaveLength(2);
      const t = i.story.lastTurn();
      sql.exec("UPDATE turns SET status = 'running' WHERE id = ?", t.id);
      const god = sql.exec<{ id: number }>("INSERT INTO turns (status, mode, actor_character_id, step, started_at) VALUES ('running', 'god', '', 'god', ?) RETURNING id", new Date().toISOString()).one().id;
      sql.exec("UPDATE turns SET status = 'done' WHERE id = ?", t.id);
      i.story.rewind(told, god);
      expect([ids(sql), get("scene").presenti, Object.keys(get("memory").people)]).toEqual([{ Mirta: mirta }, ["Mirta"], ["Mirta"]]);
      expect(JSON.stringify(sql.exec("SELECT value_json FROM pk_story").toArray())).not.toContain("sconosciuta");
    });
  });

  it("a match of before moves once, with the copies for the undo; everybody reads the same, and the undo still works", async () => {
    let who = "Orsola";
    const s = await story({ planner: () => plan({ scena: { luogo: "Molo di Punta Nera", ambiente: "acqua", presenti: [who, "Granchione"] }, persone: [{ nome: who, scheda: "barcaiola" }] }) }, false, { old: true });
    await s.turn("Guardo il molo");
    who = "Elio Conti";
    await s.turn("Aspetto");
    const looks = async () => JSON.stringify([await s.view(), (await call("GET", `/admin/matches/${s.m}/pokerole/story`)).data]);
    const before = await looks();
    const report = (await call("GET", `/admin/matches/${s.m}/people`)).data;
    await inside(s.stub, async ({ sql, i, get, raw }) => {
      expect(raw("scene").presenti).toEqual(["Elio Conti", "Granchione"]);
      const whole = sql.exec("SELECT * FROM pk_snapshots ORDER BY turn_id").toArray().map((r) => Object.keys(JSON.parse(String(r.data_json))));
      await i.moveToIds();
      expect(sql.exec("SELECT value FROM meta WHERE key = 'people_error'").toArray()).toEqual([]);
      expect(ids(sql)).toEqual(Object.fromEntries(report.people.filter((p: any) => p.kind === "npc").map((p: any) => [p.name, p.id])));
      expect(raw("scene").presenti).toEqual([ids(sql)["Elio Conti"], "Granchione"]);
      expect(Object.keys(raw("memory").people).sort()).toEqual(["npc_1", "npc_2"]);
      expect(get("scene").presenti).toEqual(["Elio Conti", "Granchione"]);
      const photos = sql.exec<{ data_json: string; after_json: string | null }>("SELECT data_json, after_json FROM pk_snapshots ORDER BY turn_id").toArray();
      expect(photos.map((r) => Object.keys(JSON.parse(r.data_json)))).toEqual(whole);
      expect(photos.at(-1)!.data_json).toContain(ids(sql).Orsola);
      expect(photos.at(-1)!.data_json).not.toContain("Orsola\\\":");
      // Not twice.
      const kept = sql.exec<{ n: number }>("SELECT count(*) AS n FROM before_ids").one().n;
      expect(kept).toBeGreaterThan(2);
      await i.moveToIds();
      expect(sql.exec<{ n: number }>("SELECT count(*) AS n FROM before_ids").one().n).toBe(kept);
    });
    expect(await looks()).toBe(before);
    expect((await s.act({ do: "undo" })).status).toBe(200);
    await inside(s.stub, ({ get }) => expect([get("scene").presenti, get("memory").people]).toEqual([["Orsola", "Granchione"], { Orsola: "barcaiola" }]));
    who = "Orsola";
    await s.turn("Saluto Orsola");
    await inside(s.stub, ({ sql, raw }) => expect(raw("scene").presenti[0]).toBe(ids(sql).Orsola));
  });

  it("if the campaign does not answer nothing changes, and the match goes on by name", async () => {
    const s = await story({ planner: () => plan({ scena: { luogo: "Molo di Punta Nera", ambiente: "acqua", presenti: ["Orsola"] }, persone: [{ nome: "Orsola", scheda: "barcaiola" }] }) }, false, { old: true });
    await s.turn("Guardo il molo");
    await inside(s.stub, async ({ sql, i, raw }) => {
      const all = () => JSON.stringify(["pk_story", "pk_snapshots", "people", "before_ids"].map((t) => sql.exec(`SELECT * FROM ${t}`).toArray()));
      const before = all();
      const campaign = i.campaign;
      i.campaign = () => ({ pkNamed: () => Promise.reject(new Error("giù")) });
      await i.moveToIds();
      i.campaign = campaign;
      expect(all()).toBe(before);
      expect(sql.exec("SELECT value FROM meta WHERE key = 'people_error'").one().value).toBe("giù");
      expect(raw("memory").people).toEqual({ Orsola: "barcaiola" });
    });
    await s.turn("Aspetto");
    await inside(s.stub, async ({ sql, i }) => {
      await i.moveToIds();
      expect([ids(sql), sql.exec("SELECT value FROM meta WHERE key = 'people_error'").toArray()]).toEqual([{ Orsola: "npc_1" }, []]);
    });
  });

  describe("a name the players learn", () => {
    const at = (presenti: string[], over: object = {}) => plan({ scena: { luogo: "Molo di Punta Nera", momento: "mattina", ambiente: "acqua", presenti }, ...over });
    const why = (nome: string) => ({ nome, tipo: "persona", ruolo: "trama", perche: "Cerca una lettera caduta in acqua ieri notte", porta_a: "Una mappa della grotta delle lampade", coerenza: "Ha dormito sul molo per ritrovarla", stato: "aperto", spunto: "Ha visto la lanterna di Ada" });
    /** `was`: what they were called; `says`: the telling of the second turn. */
    const run = async (was: string, says: string, left = false) => {
      const era = was;
      let step = 0;
      const s = await story({
        planner: () => (++step === 1 ? at([was], { persone: [{ nome: was, scheda: "zoppica" }], scopi: [why(was)] }) : step === 2 ? at(["Silas Crane"], { persone: [{ nome: "Silas Crane", scheda: "zoppica, ex guardiano", era }], scopi: left ? [why(was)] : [] }) : at([], {})),
        narrator: () => (step === 2 ? says : `Sul molo ${fresh()}.`),
      });
      await s.turn("Chiedo come si chiama");
      expect(step).toBe(2);
      return { s, ...(await inside(s.stub, ({ sql, get }) => ({ ids: ids(sql), people: get("memory").people, present: get("scene").presenti, purposes: get("purposes").map((p: any) => p.name) }))) };
    };

    it("is theirs from then on, everywhere, and the undo takes it back", async () => {
      const r = await run("Uomo col mantello", "Si volta e dice: mi chiamo Silas Crane.");
      expect([r.ids, r.people, r.present, r.purposes]).toEqual([{ "Silas Crane": "npc_1" }, { "Silas Crane": "zoppica, ex guardiano" }, ["Silas Crane"], ["Silas Crane"]]);
      expect((await r.s.act({ do: "undo" })).status).toBe(200);
      await inside(r.s.stub, ({ sql, get }) => expect([ids(sql), Object.keys(get("memory").people), get("purposes")[0].name]).toEqual([{ "Uomo col mantello": "npc_1" }, ["Uomo col mantello"], "Uomo col mantello"]));
    });

    // The model leaves the old name in "scopi", in the very turn of the new one.
    it.each([false, true])("also for who was called as anybody may be; old name left in the plan: %s", async (left) => {
      const r = await run("La guardia", "La guardia sospira: sono Silas Crane.", left);
      expect([Object.keys(r.ids), r.people, r.present, r.purposes]).toEqual([["Silas Crane"], { "Silas Crane": "zoppica, ex guardiano" }, ["Silas Crane"], ["Silas Crane"]]);
    });

    it("stays secret while the telling has not said it", async () => {
      const r = await run("Uomo col mantello", "Si volta e non risponde.");
      expect([r.ids, r.people, r.present, r.purposes]).toEqual([{ "Uomo col mantello": "npc_1" }, { "Uomo col mantello": "zoppica, ex guardiano" }, ["Uomo col mantello"], ["Uomo col mantello"]]);
      expect(JSON.stringify(await r.s.view())).not.toContain("Silas");
    });

    it("never joins two who are both known, and an unknown one before changes nothing", async () => {
      const s = await story();
      await inside(s.stub, async ({ sql, i, get, set }) => {
        set("memory", { ...get("memory"), people: { "Uomo col mantello": "spia", "Bastiano Neri": "fabbro" } });
        const before = ids(sql);
        const p = { persone: [{ nome: "Bastiano Neri", scheda: "x", era: "Uomo col mantello" }, { nome: "Silas Crane", scheda: "x", era: "Donna con lo scialle" }, { nome: "Silas Crane", scheda: "x", era: "Ada Ferri" }], scopi: [], scena: null };
        i.story.reveal(1, p, i.story.players(), "Bastiano Neri e Silas Crane");
        expect([ids(sql), p.persone.map((x) => x.nome)]).toEqual([before, ["Bastiano Neri", "Silas Crane", "Silas Crane"]]);
      });
    });
  });

  it("two of the same surname are two, on stage and for the admin", async () => {
    const say = (nome: string) => ({ nome, perche: "p", porta_a: "q", stato: "aperto", tipo: "persona" as const });
    const list = updatePurposes(updatePurposes([], { scopi: [say("Elio Conti")] }, 1), { scopi: [say("Carla Conti")] }, 2);
    expect(list.map((p) => p.name)).toEqual(["Elio Conti", "Carla Conti"]);
    expect(updatePurposes(list, { scopi: [say("Elio")] }, 3).map((p) => p.name)).toEqual(["Carla Conti", "Elio"]);
    expect([apart("Elio Conti", "Dottor Elio Conti"), apart("Elio Conti", "Conti"), apart("Uomo col mantello", "Uomo col cappello"), apart("Ada “Volpe” Ferri", "Ada Ferri")]).toEqual([false, false, false, false]);
    const s = await story({ god: () => ({ risposta: "", operazioni: [{ tipo: "persona", nome: "Elio Conti", scheda: "pescatore" }, { tipo: "togli_persona", nome: "Elio Conti" }, { tipo: "mai_resa", nome: "Elio Conti", attivo: true }] }) });
    await inside(s.stub, ({ get, set }) => set("memory", { ...get("memory"), people: { "Carla Conti": "fornaia" } }));
    await s.admin({ do: "god", text: "Elio Conti" });
    await s.drain();
    await inside(s.stub, ({ i, get }) => expect([get("memory").people, i.story.steadfast("Carla Conti"), i.story.steadfast("Elio Conti")]).toEqual([{ "Carla Conti": "fornaia" }, false, true]));
  });
});

describe("what two whole trial games went wrong on (1/1/2027)", () => {
  const user = (s: { asked: Asked[] }, role: Role = "planner") => s.asked.filter((a) => a.role === role).at(-1)!.user;

  it("an excellent roll gives what had been set aside for it, and nobody reads it before", async () => {
    const roll = { chi: "Ada Ferri", attributo: "destrezza", abilita: "furtivita", difficolta: 1, per: "passare senza farsi sentire", perche: "La guardia è a un passo", se_riesce: "Ada arriva alle lampade rubate", se_benissimo: "trova anche il registro dei furti", se_fallisce: "La guardia chiude il cancello", ferita: 0 };
    const s = await story({ planner: ({ user }) => (user.includes("Tiri fatti") ? plan({ esiti: [{ chi: "Ada Ferri", conseguenza: "Trova le lampade e il registro dei furti." }] }) : plan({ tiri: [roll], fatti: [] })) });
    const v = await s.turn("Passo dietro la guardia.");
    expect(JSON.stringify(v)).not.toContain("registro dei furti");
    await s.act({ do: "roll", check: v.checks[0].id, will: false });
    await s.drain();
    expect(user(s)).toContain("succede adesso: Ada arriva alle lampade rubate. In più, perché è andata benissimo: trova anche il registro dei furti");
  });

  it("the rules two agree on are those of the battle: one each, and it stops where they said", async () => {
    let n = 0;
    const lotta = { chi: "Ada Ferri", avversario: "Bastiano, un pescatore", presentazione: "Un uomo dalle spalle larghe.", battuta: "Uno contro uno, e ci si ferma a due!", specie: ["Granchione", "Nebulone"], quanti: 2, livello: "facile", regole: { a_testa: 1, fino_a_ps: 2 } };
    const s = await story({ planner: () => (++n === 2 ? plan({ lotta }) : plan()) });
    expect((await s.turn("Accetto la sfida")).encounters[0].rules).toBe("un Pokémon a testa, ci si ferma quando uno dei due scende a 2 PS");
    expect(user(s, "narrator")).toContain("Regole concordate, da dire: un Pokémon a testa, ci si ferma quando uno dei due scende a 2 PS");
    await s.act({ do: "fight", team: [], reactions: "incassa" });
    await runInDurableObject(s.stub, (_i: MatchDO, state) => {
      const row = state.storage.sql.exec("SELECT battle_id, seq, state_json FROM pk_battle_steps ORDER BY seq DESC LIMIT 1").one() as any;
      const st = JSON.parse(row.state_json);
      expect([st.stop, st.teams.map((x: any) => x.members?.length ?? x.active.length)]).toEqual([2, [1, 1]]);
      const foe = Object.values(st.mons ?? st.combatants).find((m: any) => m.side === 1) as any;
      foe.hp = 2;
      state.storage.sql.exec("UPDATE pk_battle_steps SET state_json = ? WHERE battle_id = ? AND seq = ?", JSON.stringify(st), row.battle_id, row.seq);
    });
    let b: any;
    for (let i = 0; i < 12; i++) {
      b = (await call("GET", `${s.base}/story/battle`, undefined, s.a)).data.battle;
      if (b.over || !b.ask) break;
      await call("POST", `${s.base}/story/battle`, { do: "choose", seq: b.seq, choice: { type: b.ask.options.some((o: any) => o.type === "finish") ? "finish" : "take" } }, s.a);
    }
    b = (await call("GET", `${s.base}/story/battle`, undefined, s.a)).data.battle;
    expect(b.over).toMatchObject({ result: "won", why: expect.stringContaining("come d'accordo") });
  });

  it("a name they do not know gives way to what they call him, until he says it", async () => {
    const people = [{ nome: "Bastiano Corvi", noto_come: "l'uomo col cappotto", vuole: "", reazioni: "" }];
    let text = "Bastiano Corvi guarda il mare dal molo. Che cosa fai?";
    const s = await story({ prep: () => ({ ...PREP, scene: [scene("s1", { png: people }), ...PREP.scene.slice(1)] }), planner: () => plan(), narrator: () => text });
    expect(last(await s.view()).content).toContain("L'uomo col cappotto guarda il mare");
    text = "Bastiano Corvi chiude l'ombrello. Che cosa fai?";
    let v = await s.turn("Guardo chi c'è");
    expect(last(v).content).toBe("L'uomo col cappotto chiude l'ombrello. Che cosa fai?");
    expect(user(s)).toContain("Bastiano Corvi per loro è «l'uomo col cappotto»");
    expect(JSON.stringify(v)).not.toContain("Corvi");
    text = "«Mi chiamo Bastiano Corvi», dice. Che cosa fai?";
    v = await s.turn("Gli chiedo chi è");
    expect(last(v).content).toContain("Bastiano Corvi");
    text = "Corvi si mette il cappello. Che cosa fai?";
    v = await s.turn("Lo seguo");
    expect(last(v).content).toContain("Corvi si mette il cappello");
  });

  it("an appointment is kept with its hour: a turn over it is asked again, and the planner knows when it is late", async () => {
    let next: object = { minuti: 10 };
    const s = await story({ planner: ({ user }) => plan(user.includes("<errore>") ? { minuti: 15 } : next) });
    await s.turn("Arrivo al molo");
    next = { minuti: 5, appuntamenti: [{ chi: "Mirta", cosa: "ritrovo alla barca", dove: "Il molo", quando: "Giorno 1, ore 23:00" }] };
    await s.turn("Mi metto d'accordo con Mirta");
    next = { fino_a: "08:00" };
    await s.turn("Passeggio sul molo");
    expect(user(s)).toContain("passa sopra un appuntamento");
    expect(user(s)).toMatch(/<appuntamenti>[\s\S]*ritrovo alla barca, con Mirta/);
  });

  it("who finishes something long alone is where they went for it", async () => {
    let next: object = { attivita_lunga: [{ chi: "Ada", cosa: "camminare fino a Borgo Alto", minuti: 180, dove: "Borgo Alto, la piazza" }] };
    const s = await story({ planner: () => plan(next) });
    await s.turn("Vado a piedi a Borgo Alto");
    next = { minuti: 5, scena: { luogo: "Strada del bosco", ambiente: "foresta", presenti: [] } };
    await s.act({ do: "long", yes: true });
    await s.drain();
    expect((await s.view()).scene.place).toBe("Borgo Alto, la piazza");
    expect(user(s)).toContain("Racconta l'arrivo, non la strada che manca");
  });
});

describe("who is elsewhere", () => {
  it("their fight is theirs: it is not given to the others", () => {
    const at = (x: object) => (parse(PlanSchema, { fatti: ["Tre Granchioni sbucano: uno addenta lo zaino di Bruno."], incontro: { chi: "Ada Ferri", specie: ["Granchioni"], livello: "facile", perche_livello: "deboli" }, ...x } as any) as any).value;
    expect(notHere(at({}), ["Bruno"])).toContain("si gioca con Bruno");
    expect(notHere(at({}), [])).toBeNull();
    expect(notHere(at({ fatti: ["Ada chiama Bruno, lontano.", "Tre Granchioni sbucano davanti a lei."] }), ["Bruno"])).toBeNull();
  });
});
