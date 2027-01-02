import { env, runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { scriptedRng } from "../src/dice/rng";
import { getMeta } from "../src/db/migrate";
import { undoTurnPeople } from "../src/match/ids";
import { loadWorld, setWorld, undoTurnRows, upsertEntity } from "../src/match/memory";
import { applyRelation, deleteRelation, loadRelations, relationsAmong, undoRelations } from "../src/match/relations";
import { startCombat } from "../src/match/combat";
import type { MatchDO } from "../src/do/match";
import { luckCheck } from "../src/match/luck";
import { grow as growSkills, ticksOf, withGrowth } from "../src/match/growth";
import type { SheetTemplate } from "../src/sheets/template";
import { EXTRACTED, SOURCE, TEMPLATE } from "./fixtures/sheet";
import { dayTime } from "../src/match/reminder";
import { takeLeaks } from "./helpers/no-ids";
import { drainJobs } from "./helpers/jobs";

// Phase 4: the single-call turn, live memory, undo, out of game, Master plan. The LLM is mocked by
// role (recognised from the prompt); the story is invented (Ada Ferri, Bruno Neri, a lighthouse).

const ADMIN = "test-admin-key";
const KEY_A = "a".repeat(32);
const KEY_B = "b".repeat(32);
const KEY_C = "c".repeat(32);

async function call(method: string, path: string, body?: unknown, who: { admin?: boolean; player?: string } = { admin: true }) {
  const headers: Record<string, string> = {};
  if (who.admin) headers["x-admin-key"] = ADMIN;
  if (who.player) headers["x-player-key"] = who.player;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await exports.default.fetch(new Request("https://api.test" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data };
}
const as = (player: string) => ({ player });

type Role = "intro" | "intro_sheet" | "intro_read" | "intro_check" | "entry" | "planner" | "narrator" | "scene_change" | "session_prep" | "master" | "archivist" | "summary" | "synopsis" | "profile" | "npc_party" | "npc_plot" | "master_plan" | "oog" | "push_warning" | "template" | "extract" | "god";
type Call = { role: Role; system: string; user: string; body: Record<string, unknown> };

/** Web Push requests that reached a (fake) push service; an endpoint with "gone" answers 410. */
const pushed: { url: string; headers: Record<string, string>; body: Uint8Array }[] = [];

/**
 * A planner answer says what every play and roll of <azione> changes (repeats.ts): a test that is not about it
 * leaves "giocate" and "esiti_tiri" out, and gets something never said before.
 */
function withChanges(value: unknown, user: string) {
  const v = value as Record<string, unknown>;
  if (!v || typeof v !== "object" || "giocate" in v || "esiti_tiri" in v) return value;
  const action = /<azione>\n([\s\S]*?)<\/azione>/.exec(user)?.[1] ?? "";
  const news = () => Array.from({ length: 4 }, () => Array.from({ length: 6 }, () => "abcdefghijklmnopqrstuvwxyz"[Math.floor(Math.random() * 26)]).join("")).join(" ");
  const names = [...new Set([...action.matchAll(/^([A-ZÀ-Ý][\wà-ù]+ [A-ZÀ-Ý][\wà-ù]+): /gm)].map((m) => m[1]!))];
  return {
    ...v,
    ...(names.length ? { giocate: names.map((chi) => ({ chi, cosa_cambia: news() })) } : {}),
    ...(action.includes("Tiro ") ? { esiti_tiri: [{ chi: "Ada Ferri", cosa_cambia: news() }] } : {}),
  };
}

/** The check of the talk before playing lets every line through. */
const ALL_FINE = Array.from({ length: 40 }, (_, i) => ({ riga: i + 1, esito: "ok" }));

/** Answers each LLM call by role; `answers` overrides the defaults (a function gets the call). */
function mockLlm(answers: Partial<Record<Role, unknown | ((c: Call) => unknown)>> = {}) {
  const calls: Call[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith("https://fcm.googleapis.com/")) {
      pushed.push({ url, headers: init?.headers as Record<string, string>, body: init?.body as Uint8Array });
      return new Response(null, { status: url.includes("gone") ? 410 : 201 });
    }
    if (!url.endsWith("/chat/completions")) throw new Error(`unexpected fetch ${url}`);
    const body = JSON.parse(String(init?.body));
    const system = body.messages[0].content as string;
    const user = body.messages[1].content as string;
    const role: Role = system.includes("a tu per tu con un giocatore") ? "intro"
      : system.includes("dietro le quinte") ? (user.includes("SCRIVI LA SCHEDA") ? "intro_sheet" : user.includes("CONTROLLA LA SCHEDA") ? "intro_read" : "intro_check") : system.startsWith("Sei lo strumento di correzione") ? "god"
      : system.includes("scheda personaggio di esempio") ? "template"
      : system.includes("<modello>") || user.includes("<modello>") ? "extract"
      : system.startsWith("Sei l'archivista") ? "archivist"
      : system.startsWith("Sei il Master e prepari") ? "session_prep"
      : system.startsWith("Sei un gruppo di giocatori") ? "npc_party"
      : system.startsWith("Sei il Master e controlli") ? "npc_plot"
      : system.startsWith("RIASSUNTO") ? "summary"
      : system.startsWith("SINOSSI") ? "synopsis"
      : system.startsWith("Scrivi il profilo") ? "profile"
      : system.startsWith("Sei il Master che pensa a lungo termine") ? "master_plan"
      : user.includes("rispondi fuori gioco") ? "oog"
      : user.includes("vuole forzare un tiro") ? "push_warning"
      : user.includes("entra nella storia con quello in <nuovo_pg>") ? "entry"
      : user.includes("COMPITO: non narrare. Sei il Master che decide") ? "planner"
      : user.includes("COMPITO: scrivi la narrazione di questo turno seguendo <piano>") ? "narrator"
      : user.includes("il pianificatore ha deciso che la scena in corso è finita") ? "scene_change"
      : "master";
    const c: Call = { role, system, user, body };
    calls.push(c);
    const def: Record<Role, unknown> = {
      intro_sheet: { segreti: [], contesto: "Un paese di mare, con un porto e un faro spento.", luoghi: [], persone: [], ingressi: ["Chi cerca una notizia."], limiti: [], adesso: "" },
      intro_read: { righe: ALL_FINE },
      intro_check: { righe: ALL_FINE, trama: "SEGRETO-TRAMA" },
      intro: { risposta: "Il faro è spento da una settimana, e in paese se ne parla. Va bene partire dal porto?", proposte: [], inizio: { luogo: "Porto di Punta Nera", situazione: "Cerca una notizia.", legame: "", sa: [] } },
      god: JSON.stringify({ risposta: "Nessuna modifica.", operazioni: [] }),
      template: TEMPLATE,
      extract: EXTRACTED,
      master: "Il faro è buio. La porta cigola sotto la mano di Ada, e dall'alto arriva un tonfo sordo.\nTIRO: Ada Ferri | Stealth difficile",
      archivist: {
        fatti: [{ testo: "Ada Ferri entrò nel faro di Punta Nera e sentì un tonfo dall'alto.", entita: ["Ada Ferri", "Faro di Punta Nera"], parole_chiave: ["faro"], importanza: 3, visibilita: "party" }],
        operazioni_stato: [{ op: "set", chiave: "scena.luogo", valore: "Faro di Punta Nera" }, { op: "set", chiave: "scena.presenti", valore: ["Ada Ferri"] }],
        schede_entita: [{ id: "faro_punta_nera", tipo: "place", nome: "Faro di Punta Nera", alias: ["il faro"], scheda: "Faro spento sulla scogliera.", visibilita: "party" }],
        operazioni_personaggio: [{ chi: "Ada Ferri", campo: "derivati.hp", op: "delta", valore: -2, motivo: "scheggia della porta" }],
        proposte_scheda: [],
      },
      summary: { capitolo: "Ada Ferri entrò nel faro di Punta Nera e ne esplorò il piano terra.", sinossi: "Ada Ferri indaga sul faro di Punta Nera.", fatti: [] },
      synopsis: "Ada Ferri indaga sul faro di Punta Nera.",
      profile: "Chi è: Ada Ferri, giornalista curiosa. Momenti chiave: è entrata nel faro.",
      master_plan: {
        punto_della_storia: "Ingresso nel faro", semi: [], colpi_di_scena: [{ descrizione: "Il guardiano è vivo", innesco: "salire in cima", prerequisiti: [], segreti_coinvolti: [] }],
        agende_png: [], divergenze: [], orologi: [], ritmo: "alzare la tensione",
        valutazione: { contraddizioni: [], semi_trascurati: [], colpi_maturi: [], rischio_binari: "basso", equita_pg: "ok", voti: { tensione: 3, sorpresa: 3, uso_del_passato: 2 } },
      },
      oog: "Per una prova difficile serve la metà del valore.",
      push_warning: "Se fallisci, il pavimento marcio cede e Ada precipita al piano di sotto.",
      session_prep: PREP,
      npc_party: { agende: [] },
      npc_plot: { agende: [] },
      planner: PLAN,
      entry: { arrivo: "Dalla porta del faro entra Carla Rossi, fradicia, con una lanterna: il guardiano del porto l'ha mandata a cercarvi.", come_arriva: "Mandata dal guardiano del porto", legame: "Conosceva Ada dal giornale", sa: ["che il faro è spento"], non_sa: ["che il guardiano è vivo"], luogo: "Faro", momento: "notte" },
      narrator: "Ada spinge la porta. Dentro, l'odore di sale e di olio bruciato; in alto, un passo.",
      scene_change: { transizione: "Le scale portano su", battute: ["La porta della lanterna è aperta"], da_mostrare: ["La luce accesa"], luogo: "Lanterna", momento: "subito dopo", non_rivelare: ["Chi è il guardiano"] },
    };
    const a = role in answers ? answers[role] : def[role];
    const value = await (typeof a === "function" ? (a as (c: Call) => unknown)(c) : a);
    const content = typeof value === "string" ? value : JSON.stringify(role === "planner" ? withChanges(value, user) : value);
    return new Response(
      JSON.stringify({ choices: [{ message: { content }, finish_reason: "stop" }], usage: { prompt_tokens: 1000, completion_tokens: 120 } }),
      { headers: { "content-type": "application/json" } },
    );
  });
  return calls;
}

afterEach(() => vi.restoreAllMocks());

/** An invented preparation for the invented lighthouse scenario below. */
const PREP = {
  dove_siamo: "I PG arrivano al faro di Punta Nera.",
  obiettivo_sessione: "Scoprire chi accende la lanterna.",
  scene: [
    { id: "s1", titolo: "Arrivo al faro", capitolo: null, sezioni: [0, 99], scopo: "Aprire la storia", cosa_succede: "La porta è socchiusa.",
      cosa_mostrare: ["Il faro spento"], indizi: [{ cosa: "Impronte bagnate", come: "Spot Hidden", essenziale: true, alternative: ["Il guardiano le nomina"] }],
      png: [], segreti: ["Il guardiano è vivo"], tiri_probabili: ["Spot Hidden"], uscite: [{ se: "salgono le scale", verso: "s2" }] },
    { id: "s2", titolo: "La scala", capitolo: null, sezioni: [1], scopo: "Tensione", cosa_succede: "Gradini marci.", uscite: [{ se: "arrivano in cima", verso: "s3" }] },
    { id: "s3", titolo: "La lanterna", capitolo: null, sezioni: [2], scopo: "Rivelazione", cosa_succede: "Il guardiano li aspetta.", uscite: [{ se: "lo affrontano", verso: "fine" }] },
  ],
  scena_corrente: "s1",
  reazioni_previste: [{ se: "chiamano la polizia", allora: "il telefono del paese è guasto" }],
  ritmo: "lento poi rapido",
};

/** An invented planner answer: Ada sneaks in, the party NPC Bruno listens. */
const PLAN = {
  valutazione: { esito: "procedi", motivo: "", messaggio: "" },
  cambio_scena: { serve: false },
  intento_scena: "Entrare nel faro senza farsi sentire",
  continuita: ["Il faro è spento"],
  richieste_tiro: [{ chi: "Ada Ferri", prova: "Stealth", se_riesce: "Ada arriva alla scala senza essere sentita", se_fallisce: "Un gradino cede e il rumore riempie il faro" }],
  prove_png: [],
  effetti: [],
  battute: [{ testo: "Ada scivola dentro", condizione: "sempre" }],
  non_rivelare: ["Il guardiano è vivo"],
  stile: { apertura: "azione in corso", chiusura: "domanda aperta", lunghezza: "breve" },
};

async function sha(text: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A short invented scenario, uploaded like the CLI does. */
async function uploadLighthouse(c: string) {
  const sections = [
    { ord: 0, heading_path: "Arrival", page_from: 1, page_to: 1, text: "The lighthouse of Punta Nera is dark; the door is ajar." },
    { ord: 1, heading_path: "The Stairs", page_from: 2, page_to: 2, text: "Rotten steps climb to the lantern room." },
    { ord: 2, heading_path: "The Lantern", page_from: 3, page_to: 3, text: "The keeper, believed dead, lights the lantern every night." },
  ];
  const lines: string[] = [];
  for (const x of sections) lines.push(`${x.ord}\t${await sha(`${x.heading_path}\n${x.text}`)}`);
  const created = await call("POST", `/admin/campaigns/${c}/scenarios`, {
    title: "The Lighthouse", page_from: 1, page_to: 3, lang: "en", content_sha256: await sha(lines.join("\n")), expected_sections: sections.length,
  });
  const sid = created.data.scenario.id as string;
  const up = await call("POST", `/admin/campaigns/${c}/scenarios/${sid}/sections`, { version: 1, sections });
  expect(up.data.complete).toBe(true);
  return sid;
}

async function setup(planMode: "off" | "always" = "off") {
  const created = await call("POST", "/admin/campaigns", { title: "Faro" });
  const c = created.data.campaign.id as string;
  const m = created.data.match.id as string;
  const invite = await call("POST", `/admin/campaigns/${c}/invites`);
  for (const key of [KEY_A, KEY_B, KEY_C]) await call("POST", "/join", { campaign_id: c, invite_token: invite.data.token }, as(key));
  expect((await call("PUT", `/admin/campaigns/${c}/sheet-template`, TEMPLATE)).status).toBe(200);
  // Ada also fights: Dodge and Fighting (Brawl), for the reactions to an attack.
  const adaSheet = structuredClone(EXTRACTED);
  adaSheet.abilita.push({ name: "Dodge", value: 35, half: null, fifth: null }, { name: "Fighting (Brawl)", value: 25, half: null, fifth: null }, { name: "Firearms (Handgun)", value: 40, half: null, fifth: null });
  mockLlm({ extract: adaSheet });
  const ada = (await call("POST", `/admin/campaigns/${c}/characters`, { source_text: SOURCE })).data.character.id as string;
  vi.restoreAllMocks();
  const other = structuredClone(EXTRACTED);
  other.identita.nome = "Bruno Neri";
  other.abilita.push({ name: "Fighting (Brawl)", value: 30, half: null, fifth: null }, { name: "First Aid", value: 50, half: null, fifth: null });
  mockLlm({ extract: other });
  const bruno = (await call("POST", `/admin/campaigns/${c}/characters`, { source_text: SOURCE.replace("ADA FERRI", "BRUNO NERI") })).data.character.id as string;
  vi.restoreAllMocks();
  await call("POST", `/matches/${m}/seats/${ada}/claim`, { display_name: "Riccardo" }, as(KEY_A));
  await call("POST", `/matches/${m}/seats/${bruno}/claim`, { display_name: "Luca" }, as(KEY_B));
  // The Phase 4 tests check the single call; Phase 5 ones ask for Plan → Narrate.
  expect((await call("PUT", `/admin/matches/${m}/plan-mode`, { plan_mode: planMode })).status).toBe(200);
  return { c, m, ada, bruno, stub: env.MATCH.get(env.MATCH.idFromName(m)) };
}

const say = (m: string, content: string, key = KEY_A, mode?: string) => call("POST", `/matches/${m}/messages`, { content, ...(mode ? { mode } : {}) }, as(key));
const log = async (m: string) => (await call("GET", `/matches/${m}/messages?after=0&limit=500`, undefined, as(KEY_B))).data;

/** Everything a turn can change, to compare before and after an undo (9.3). */
async function dump(stub: DurableObjectStub) {
  return runInDurableObject(stub, async (_i: unknown, state: DurableObjectState) => {
    const q = (s: string) => state.storage.sql.exec(s).toArray();
    return {
      state: q("SELECT character_id, key, value_json FROM character_state ORDER BY character_id, key"),
      world: q("SELECT key, value_json FROM world_state ORDER BY key"),
      entities: q("SELECT id, kind, name, aliases_json, card, visibility FROM entities ORDER BY id"),
      facts: q("SELECT id, text FROM facts WHERE retracted = 0 ORDER BY id"),
      messages: q("SELECT id, role, content FROM messages WHERE hidden = 0 ORDER BY id"),
      summaries: q("SELECT id FROM summaries ORDER BY id"),
      plans: q("SELECT version FROM master_plans ORDER BY version"),
    };
  });
}

describe("single-call turn and live memory (plan 10.1, 10.2, 9.1)", () => {
  it("locks the match during a turn, narrates, asks for rolls and archives facts, state and damage", async () => {
    const { m, ada, stub } = await setup();
    // The Master answers only when the test lets it: the turn stays running while we knock.
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const calls = mockLlm({
      master: async () => {
        await gate;
        return "Il faro è buio. La porta cigola sotto la mano di Ada, e dall'alto arriva un tonfo sordo.\nTIRO: Ada Ferri | Stealth difficile";
      },
    });
    const first = await say(m, "Entro nel faro e ascolto");
    expect(first.status).toBe(202);
    expect(first.data.turn).toMatchObject({ status: "running", actor_character_id: ada });
    // 10.1: a second narrative message during the turn gets 409 and nothing starts.
    const busy = await say(m, "Anch'io entro", KEY_B);
    expect(busy.status).toBe(409);
    expect(busy.data.error).toBe("turn_in_progress");
    expect((await say(m, "Che regole valgono per le porte?", KEY_B, "oog")).status).toBe(201); // out of game takes no lock
    release();
    await new Promise((r) => setTimeout(r, 50));
    await drainJobs(stub);
    const data = await log(m);
    const master = data.messages.find((x: { role: string }) => x.role === "master");
    expect(master.content).toBe("Il faro è buio. La porta cigola sotto la mano di Ada, e dall'alto arriva un tonfo sordo.");
    expect(master.meta.roll_requests).toEqual([{ character_id: ada, character_name: "Ada Ferri", args: "Stealth difficile" }]);
    expect(data.messages.some((x: { role: string }) => x.role === "oog_answer")).toBe(true);
    expect(data.messages.map((x: { content: string }) => x.content)).not.toContain("Anch'io entro");
    expect(data.turn).toMatchObject({ status: "done" });

    // The Master's prompt: stable game parts first, the active sheet, no ids, the action last.
    const prompt = calls.find((x) => x.role === "master")!.user;
    expect(prompt.indexOf("<scheda_pg_attivo>")).toBeLessThan(prompt.indexOf("<recenti>"));
    for (const c of calls) expect(c.system + c.user).not.toContain(ada);
    expect(prompt.trim().endsWith("Bruno Neri è il PG di un altro giocatore: non parla, non agisce e non decide in questo turno. Puoi solo dire dov'è e cosa si vede.")).toBe(true);
    // 9.1 point 6 said 500; Phase 5 raised it to 1200 for presences and relations (Riccardo, 20/12/2026).
    expect(calls.find((x) => x.role === "archivist")!.body.max_tokens).toBe(1_600);

    const view = (await call("GET", `/matches/${m}/characters/${ada}`, undefined, as(KEY_A))).data;
    expect(view.state["derivati.hp"]).toBe(9);
    expect(view.history[0]).toMatchObject({ key: "derivati.hp", source: "archivist", reason: "scheggia della porta" });
    const mem = (await call("GET", `/admin/matches/${m}/memory`)).data;
    expect(mem.facts).toHaveLength(1);
    expect(mem.world).toMatchObject({ "scena.luogo": "Faro di Punta Nera" });
    expect(mem.entities[0]).toMatchObject({ id: "faro_punta_nera", name: "Faro di Punta Nera" });
    expect(mem.turns[0]).toMatchObject({ status: "done", archive_status: "done" });
    const back = (await call("GET", `/admin/matches/${m}/turns/${first.data.turn.id}/backstage`)).data;
    expect(back.turn.context.blocks.map((b: { name: string }) => b.name)).toContain("scheda_pg_attivo");
    expect(back.usage.map((u: { role: string }) => u.role)).toEqual(["master", "archivist"]);
  });

  it("sends a push notification to every seated player when the Master answers (Riccardo, 21/12/2026)", async () => {
    const { m } = await setup();
    const b64u = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    // Ada's browser: a real P-256 key and auth secret, to decrypt what the Worker sends.
    const ua = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
    const uaPublic = new Uint8Array((await crypto.subtle.exportKey("raw", ua.publicKey)) as ArrayBuffer);
    const auth = crypto.getRandomValues(new Uint8Array(16));
    const sub = (endpoint: string) => ({ endpoint, keys: { p256dh: b64u(uaPublic), auth: b64u(auth) } });
    expect((await call("POST", "/push/subscribe", sub("https://fcm.googleapis.com/fcm/send/ada"), as(KEY_A))).status).toBe(200);
    expect((await call("POST", "/push/subscribe", sub("https://fcm.googleapis.com/fcm/send/bruno-gone"), as(KEY_B))).status).toBe(200);
    // Only the browsers' push services: the Worker never posts to any other URL.
    expect((await call("POST", "/push/subscribe", sub("https://evil.example/hook"), as(KEY_A))).status).toBe(400);
    expect((await call("GET", "/push/key")).data.public_key).toMatch(/^[A-Za-z0-9_-]{87}$/);

    pushed.length = 0;
    mockLlm();
    expect((await say(m, "Entro nel faro e ascolto")).status).toBe(202);
    for (let i = 0; i < 40 && pushed.length < 2; i++) await new Promise((r) => setTimeout(r, 50));
    expect(pushed.map((p) => p.url).sort()).toEqual(["https://fcm.googleapis.com/fcm/send/ada", "https://fcm.googleapis.com/fcm/send/bruno-gone"]);
    const p = pushed.find((x) => x.url.endsWith("/ada"))!;
    expect(p.headers["Content-Encoding"]).toBe("aes128gcm");
    expect(p.headers.Authorization).toMatch(/^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]+$/);
    // Decrypt as the browser does (RFC 8291).
    const body = new Uint8Array(p.body);
    const salt = body.slice(0, 16), idlen = body[20]!, asPublic = body.slice(21, 21 + idlen), cipher = body.slice(21 + idlen);
    const asKey = await crypto.subtle.importKey("raw", asPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
    const ecdh = await crypto.subtle.deriveBits({ name: "ECDH", public: asKey } as unknown as SubtleCryptoDeriveKeyAlgorithm, ua.privateKey, 256);
    const te = new TextEncoder();
    const hk = async (salt: Uint8Array, ikm: ArrayBuffer | Uint8Array, info: Uint8Array, n: number) =>
      crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]), n * 8);
    const ikm = await hk(auth, ecdh, new Uint8Array([...te.encode("WebPush: info\0"), ...uaPublic, ...asPublic]), 32);
    const cek = await hk(salt, ikm, te.encode("Content-Encoding: aes128gcm\0"), 16);
    const nonce = await hk(salt, ikm, te.encode("Content-Encoding: nonce\0"), 12);
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]), cipher));
    expect(plain.at(-1)).toBe(2);
    const payload = JSON.parse(new TextDecoder().decode(plain.slice(0, -1)));
    // The Master asked Ada for Stealth: her notification says so.
    expect(payload).toMatchObject({ title: "Il Master chiede un tiro a Ada Ferri", url: `#/match/${m}`, tag: `match-${m}` });
    expect(payload.body).toContain("Il faro è buio");
    // The subscription the push service no longer knows (410) is forgotten.
    const left = await runInDurableObject(env.DIRECTORY.get(env.DIRECTORY.idFromName("directory")), async (_i: unknown, state: DurableObjectState) =>
      state.storage.sql.exec<{ endpoint: string }>("SELECT endpoint FROM push_subs WHERE endpoint LIKE 'https://fcm.googleapis.com/fcm/send/%'").toArray().map((r) => r.endpoint));
    expect(left).toEqual(["https://fcm.googleapis.com/fcm/send/ada"]);
  });

  it("starts a Master turn when a roll is final, with the result in <recenti>", async () => {
    const { m, stub } = await setup();
    const calls = mockLlm();
    await runInDurableObject(stub, async (i: MatchDO) => {
      i.rng = scriptedRng([1, 3]); // 20: a regular success, final at once
    });
    const roll = await say(m, "/roll Stealth");
    expect(roll.data.messages[0].roll.status).toBe("final");
    expect(roll.data.turn).toMatchObject({ status: "running", mode: "roll" });
    await drainJobs(stub);
    const prompt = calls.find((x) => x.role === "master")!.user;
    expect(prompt).toMatch(/<recenti>[\s\S]*Tiro di Ada Ferri, Stealth 40/);
    expect(prompt).toMatch(/<azione>\nAda Ferri ha appena tirato\./);
  });

  it("tells the Master whether the scene is narration or combat (Riccardo, 20/12/2026)", async () => {
    const { m, stub } = await setup();
    const calls = mockLlm();
    await say(m, "Entro nel faro");
    await drainJobs(stub);
    expect(calls.find((x) => x.role === "master")!.user).toContain("<fase>\nNarrazione:");
    for (const [key, value] of [["scena.combattimento", true], ["scena.round", 2], ["scena.ordine_iniziativa", ["Il guardiano", "Ada Ferri"]]] as const) {
      await call("POST", `/admin/matches/${m}/memory`, { kind: "world", key, value });
    }
    await say(m, "Colpisco il guardiano con la lanterna");
    await drainJobs(stub);
    const prompt = calls.filter((x) => x.role === "master").at(-1)!.user;
    expect(prompt).toContain("<fase>\nCombattimento in corso, round 2.\nOrdine di iniziativa: Il guardiano, Ada Ferri.");
    expect(calls.find((x) => x.role === "archivist")!.system).toContain("scena.ordine_iniziativa");
  });

  it("lets the attacked player dodge or fight back, and dive for cover only against firearms (Riccardo, 20/12/2026)", async () => {
    const { m, ada, stub } = await setup();
    const calls = mockLlm({
      master: "Il guardiano ti si scaglia contro con un uncino.\nREAZIONE: Ada Ferri | Il guardiano | mischia | 50\nREAZIONE: Bruno Neri | Il marinaio | pistola | 40",
    });
    await say(m, "Salgo in cima al faro");
    await drainJobs(stub);
    const master = (await log(m)).messages.find((x: { role: string }) => x.role === "master");
    expect(master.content).toBe("Il guardiano ti si scaglia contro con un uncino.");
    expect(master.meta.reaction_requests).toMatchObject([
      { character_id: ada, attacker: "Il guardiano", weapon: "melee", attack_value: 50 },
      { character_name: "Bruno Neri", attacker: "Il marinaio", weapon: "firearm", attack_value: 40 },
    ]);
    const url = `/matches/${m}/messages/${master.id}/reaction`;
    expect((await call("POST", url, { index: 0, choice: "cover" }, as(KEY_A))).status).toBe(400); // no cover in melee
    expect((await call("POST", url, { index: 0, choice: "dodge" }, as(KEY_B))).status).toBe(403); // not Bruno's attack
    expect((await call("POST", url, { index: 1, choice: "dodge" }, as(KEY_B))).status).toBe(400); // no dodging bullets
    // Ada dodges with 20 (a regular success against 35); the guardian rolls 33 against 50, a regular success: dodged.
    await runInDurableObject(stub, async (i: MatchDO) => {
      i.rng = scriptedRng([1, 3, 4, 4]);
    });
    const res = await call("POST", url, { index: 0, choice: "dodge" }, as(KEY_A));
    expect(res.status).toBe(202);
    expect(res.data.messages[0].content).toBe(
      "Il guardiano attacca Ada Ferri; Ada Ferri schiva. Dodge 35: 20, successo normale. Attacco di Il guardiano 50: 33, successo normale. → Ada Ferri evita il colpo.",
    );
    expect(res.data.turn).toMatchObject({ status: "running", mode: "roll" });
    await drainJobs(stub);
    expect((await call("POST", url, { index: 0, choice: "fight_back" }, as(KEY_A))).status).toBe(400); // already reacted
    expect(calls.filter((x) => x.role === "master").at(-1)!.user).toContain("Ada Ferri evita il colpo.");

    const first = (await log(m)).messages.filter((x: { role: string }) => x.role === "master")[0];
    expect(first.meta.reaction_requests[0].done).toMatchObject({ choice: "dodge" });
    // Bruno has no Dodge and this campaign no catalogue of base values: he is told, nothing is rolled.
    const cover = await call("POST", url, { index: 1, choice: "cover" }, as(KEY_B));
    expect(cover.status).toBe(400);
    expect(cover.data.message).toBe("non trovo Schivare nella scheda di Bruno Neri");
  });

  it("resolves reactions by the rules: ties, fighting back, cover", async () => {
    const { resolveReaction } = await import("../src/dice/d100");
    // d100 faces: units then tens. 20 vs 35 regular; 33 vs 50 regular: a dodge tie goes to the defender.
    expect(resolveReaction(scriptedRng([1, 3, 4, 4]), "dodge", 35, 50).winner).toBe("defender");
    // Fighting back, same levels: the attacker wins the tie.
    expect(resolveReaction(scriptedRng([1, 3, 4, 4]), "fight_back", 35, 50)).toMatchObject({ winner: "attacker", defenderHits: false });
    // Fighting back with a better level (05 is extreme on 35): the defender lands the blow.
    expect(resolveReaction(scriptedRng([6, 1, 4, 4]), "fight_back", 35, 50)).toMatchObject({ winner: "defender", defenderHits: true });
    // Diving for cover succeeds: the shooter rolls with a penalty die (two tens, the worse counts).
    const cover = resolveReaction(scriptedRng([1, 3, 4, 4, 9]), "cover", 35, 50);
    expect(cover.attacker.net).toBe(-1);
    expect(cover.attacker.roll).toBe(83);
    expect(cover.winner).toBe("defender");
    // Both fail: nobody is hurt.
    expect(resolveReaction(scriptedRng([10, 9, 10, 9]), "dodge", 35, 50).winner).toBe("none");
  });

  it("chooses the scenario only before the first turn, and says so in the match (Riccardo, 20/12/2026)", async () => {
    const { m, stub } = await setup();
    expect((await call("GET", `/matches/${m}`, undefined, as(KEY_A))).data.scenario).toBeNull();
    expect((await call("PUT", `/admin/matches/${m}/scenario`, { scenario_id: "nonesiste01" })).status).toBe(404);
    expect((await call("PUT", `/admin/matches/${m}/scenario`, { scenario_id: null }, as(KEY_A))).status).toBe(401);
    mockLlm();
    await say(m, "Entro nel faro");
    await drainJobs(stub);
    const late = await call("PUT", `/admin/matches/${m}/scenario`, { scenario_id: null });
    expect(late.status).toBe(400);
    expect(late.data.message).toContain("già cominciata");
    // After undoing every turn the match is new again.
    await call("POST", `/matches/${m}/turns/last/undo`, undefined, as(KEY_A));
    expect((await call("PUT", `/admin/matches/${m}/scenario`, { scenario_id: null })).status).toBe(200);
  });

  it("deletes a match only with the admin key typed again (Riccardo, 20/12/2026)", async () => {
    const { c, m } = await setup();
    expect((await call("DELETE", `/admin/matches/${m}`, {})).status).toBe(400);
    const wrong = await call("DELETE", `/admin/matches/${m}`, { admin_key: "sbagliata" });
    expect(wrong.status).toBe(403);
    expect((await call("GET", `/matches/${m}`, undefined, as(KEY_A))).status).toBe(200);
    expect((await call("DELETE", `/admin/matches/${m}`, { admin_key: ADMIN }, as(KEY_A))).status).toBe(401);
    expect((await call("DELETE", `/admin/matches/${m}`, { admin_key: ADMIN })).status).toBe(204);
    expect((await call("GET", `/matches/${m}`, undefined, as(KEY_A))).status).toBe(404);
    const camp = (await call("GET", `/campaigns/${c}`)).data;
    expect(JSON.stringify(camp)).not.toContain(m);
  });

  it("writes the push warning for the scene", async () => {
    const { m, stub } = await setup();
    const calls = mockLlm();
    await runInDurableObject(stub, async (i: MatchDO) => {
      i.rng = scriptedRng([6, 7]); // 65 against 40: waits for the choice
    });
    const roll = (await say(m, "/roll Stealth")).data.messages[0].roll;
    expect(roll.status).toBe("pending");
    const pushed = await call("POST", `/matches/${m}/rolls/${roll.id}`, { choice: "push", reason: "Salgo di corsa le scale marce" }, as(KEY_A));
    expect(pushed.data.roll.push_warning).toBe("Se fallisci, il pavimento marcio cede e Ada precipita al piano di sotto.");
    expect(calls.find((x) => x.role === "push_warning")!.user).toContain("Salgo di corsa le scale marce");
  });

  it("undo puts state, memory and sheets back exactly; regenerate replays the message", async () => {
    const { m, stub } = await setup();
    mockLlm();
    await say(m, "Entro nel faro");
    await drainJobs(stub);
    const before = await dump(stub);
    await say(m, "Salgo le scale");
    await drainJobs(stub);
    const changed = await dump(stub);
    expect(changed.state).not.toEqual(before.state); // the second turn hurt Ada again
    // Only the author or the admin.
    expect((await call("POST", `/matches/${m}/turns/last/undo`, undefined, as(KEY_B))).status).toBe(403);
    const undone = await call("POST", `/matches/${m}/turns/last/undo`, undefined, as(KEY_A));
    expect(undone.status).toBe(200);
    const after = await dump(stub);
    const { messages: mb, ...restBefore } = before;
    const { messages: ma, ...restAfter } = after;
    expect(restAfter).toEqual(restBefore);
    expect(ma.slice(0, -1)).toEqual(mb); // plus the system line "Ultimo turno annullato."
    expect(ma.at(-1)!.content).toBe("Ultimo turno annullato.");
    expect((await log(m)).hidden.length).toBeGreaterThan(0);

    const regen = await call("POST", `/matches/${m}/turns/last/regenerate`);
    expect(regen.status).toBe(202);
    await drainJobs(stub);
    const masters = (await log(m)).messages.filter((x: { role: string }) => x.role === "master");
    expect(masters).toHaveLength(1); // the first turn was undone by the regenerate
    expect((await log(m)).messages.filter((x: { content: string }) => x.content === "Entro nel faro")).toHaveLength(1);
    // Undoing the only turn left removes every plan born from it, the first one included (16.6).
    expect((await dump(stub)).plans).not.toEqual([]);
    await call("POST", `/matches/${m}/turns/last/undo`, undefined, as(KEY_A));
    expect((await dump(stub)).plans).toEqual([]);
    expect((await call("POST", `/matches/${m}/turns/last/regenerate`)).status).toBe(400);
  });

  it("keeps the valid part when the archivist's JSON is cut at 500 tokens", async () => {
    const { m, stub } = await setup();
    mockLlm({
      archivist: '{"fatti": [{"testo": "Ada Ferri entrò nel faro di Punta Nera.", "entita": ["Ada Ferri"], "importanza": 3}], "operazioni_stato": [{"op": "set", "chiave": "scena.luogo", "valore": "Faro"}], "schede_entita": [{"tipo": "place", "nome": "Faro", "scheda": "Spento."}, {"tipo": "npc", "nome": "Il guardiano", "sche',
    });
    await say(m, "Entro nel faro");
    await drainJobs(stub);
    const mem = (await call("GET", `/admin/matches/${m}/memory`)).data;
    expect(mem.turns[0]).toMatchObject({ archive_status: "done", archive_error: "scartati: schede_entita.1" });
    expect(mem.facts).toHaveLength(1);
    expect(mem.entities.map((e: { name: string }) => e.name)).toEqual(["Faro"]);
  });

  it("keeps the turn done when the archivist fails twice, with a retry for the admin", async () => {
    const { m, stub } = await setup();
    const calls = mockLlm({ archivist: { fatti: [{ testo: "x".repeat(10), importanza: 9 }] } });
    const t = (await say(m, "Entro nel faro")).data.turn.id;
    await drainJobs(stub);
    expect(calls.filter((x) => x.role === "archivist")).toHaveLength(2);
    expect(calls.filter((x) => x.role === "archivist")[1]!.user).toContain("<errore>");
    const mem = (await call("GET", `/admin/matches/${m}/memory`)).data;
    expect(mem.turns[0]).toMatchObject({ status: "done", archive_status: "failed" });
    vi.restoreAllMocks();
    mockLlm();
    expect((await call("POST", `/admin/matches/${m}/turns/${t}/archive`)).status).toBe(202);
    await drainJobs(stub);
    expect((await call("GET", `/admin/matches/${m}/memory`)).data.turns[0].archive_status).toBe("done");
  });

  it("unlocks a turn stuck for more than 5 minutes, and lets its author retry a failed one", async () => {
    const { m, stub } = await setup();
    mockLlm({ master: "" });
    const t = (await say(m, "Entro nel faro")).data.turn.id;
    await runInDurableObject(stub, async (_i: unknown, state: DurableObjectState) => {
      state.storage.sql.exec("UPDATE turns SET started_at = ? WHERE id = ?", new Date(Date.now() - 6 * 60_000).toISOString(), t);
      state.storage.sql.exec("DELETE FROM jobs");
    });
    const next = await say(m, "Riprovo a entrare");
    expect(next.status).toBe(202); // the stuck turn failed, the lock is free
    vi.restoreAllMocks();
    mockLlm({ master: "" }); // an empty answer: the turn fails at once
    await drainJobs(stub);
    expect((await log(m)).turn.status).toBe("failed");
    vi.restoreAllMocks();
    mockLlm();
    expect((await call("POST", `/matches/${m}/turns/${next.data.turn.id}/retry`, undefined, as(KEY_B))).status).toBe(403);
    expect((await call("POST", `/matches/${m}/turns/${next.data.turn.id}/retry`, undefined, as(KEY_A))).status).toBe(202);
    await drainJobs(stub);
    expect((await log(m)).turn.status).toBe("done");
  });
});

describe("handouts shown by the Master (16.8 point 4, Riccardo 21/12/2026)", () => {
  it("shows an approved handout of the scenario when the Master hands it over; players download only what was shown", async () => {
    const { c, m, stub } = await setup();
    const sid = await uploadLighthouse(c);
    expect((await call("PUT", `/admin/matches/${m}/scenario`, { scenario_id: sid })).status).toBe(200);
    const img = async (label: string, byte: number) => (await call("POST", `/admin/campaigns/${c}/images`, {
      source_name: "Handouts.pdf", page: byte, ord: 0, kind: "player", label, category: "handout", scenario_id: sid, mime: "image/jpeg", width: 300, height: 400,
      data_base64: btoa(String.fromCharCode(0xff, 0xd8, byte, byte, 0xff, 0xd9)),
    })).data.image.id as string;
    const letter = await img("Handout: Lighthouse 1", 1);
    const log1 = await img("Handout: Lighthouse 2", 2);
    const hidden = await img("Handout: Lighthouse 3", 3); // never approved
    await call("POST", `/admin/campaigns/${c}/images/approve`, { ids: [letter, log1] });

    const calls = mockLlm({ master: "Nel cassetto Ada trova una lettera ingiallita.\nMOSTRA: «lighthouse 1»\nMOSTRA: Handout: Lighthouse 3\nMOSTRA: Il diario del guardiano" });
    expect((await say(m, "Apro il cassetto della scrivania")).status).toBe(202);
    await drainJobs(stub);
    // The Master saw the list of handouts it may show.
    expect(calls.find((x) => x.role === "master")!.user).toContain("Handout: Lighthouse 1");
    const msgs = (await log(m)).messages;
    const master = msgs.find((x: { role: string }) => x.role === "master");
    expect(master.content).toBe("Nel cassetto Ada trova una lettera ingiallita.\n\nChe cosa fate?");
    // Only the approved one, matched without "Handout:" and «»; the unknown and the unapproved are dropped.
    const cards = msgs.filter((x: { meta?: { event?: { kind: string } } }) => x.meta?.event?.kind === "image");
    expect(cards.map((x: { meta: { event: unknown } }) => x.meta.event)).toEqual([{ kind: "image", image_id: letter, label: "Handout: Lighthouse 1", category: "handout" }]);
    expect(cards[0].id).toBeGreaterThan(master.id);

    const get = (id: string, key = KEY_B) => exports.default.fetch(new Request(`https://api.test/matches/${m}/images/${id}`, { headers: { "x-player-key": key } }));
    const shown = await get(letter);
    expect(shown.status).toBe(200);
    expect(shown.headers.get("content-type")).toBe("image/jpeg");
    expect((await get(log1)).status).toBe(404); // approved, not shown yet
    expect((await get(hidden)).status).toBe(404);
    expect((await get(letter, "z".repeat(32))).status).toBe(403); // not in the campaign

    // God mode shows the second one by hand; the same one twice is refused.
    mockLlm({ god: { risposta: "Mostro il diario.", operazioni: [{ tipo: "mostra", etichetta: "Lighthouse 2" }, { tipo: "mostra", etichetta: "Handout: Lighthouse 1" }] } });
    expect((await call("POST", `/admin/matches/${m}/god`, { text: "mostra il diario del guardiano" })).status).toBe(202);
    await drainJobs(stub);
    expect((await get(log1)).status).toBe(200);
    const god = (await log(m)).messages.filter((x: { meta?: { event?: { kind: string } } }) => x.meta?.event?.kind === "god").at(-1);
    expect(god.content).toContain("già stato mostrato");

    // Undo takes the handouts of the turns back.
    expect((await call("POST", `/matches/${m}/turns/last/undo`)).status).toBe(200);
    expect((await get(log1)).status).toBe(404);
    expect((await call("POST", `/matches/${m}/turns/last/undo`)).status).toBe(200);
    expect((await get(letter)).status).toBe(404);
  });
});

describe("session preparation (Riccardo, 20/12/2026)", () => {
  it("prepares before the opening, guides every turn with the current scene, and moves on with the archivist", async () => {
    const { c, m, stub } = await setup();
    const sid = await uploadLighthouse(c);
    expect((await call("PUT", `/admin/matches/${m}/scenario`, { scenario_id: sid })).data.scenario.title).toBe("The Lighthouse");
    let prepCalls = 0;
    const calls = mockLlm({
      // First answer invalid (an exit to a scene that does not exist): the retry gets the error.
      session_prep: () => (++prepCalls === 1 ? { ...PREP, scene: PREP.scene.map((x) => (x.id === "s2" ? { ...x, uscite: [{ se: "x", verso: "s9" }] } : x)) } : PREP),
      archivist: { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [], scena_preparata: "s2" },
    });
    expect((await call("POST", `/admin/matches/${m}/start`)).status).toBe(202);
    await drainJobs(stub);
    const prep = calls.filter((x) => x.role === "session_prep");
    expect(prep).toHaveLength(2);
    expect(prep[1]!.user).toContain("uscita verso «s9» che non esiste");
    expect(prep[0]!.user).toContain("[§2] The keeper, believed dead");
    expect(prep[0]!.body.reasoning_effort).toBe("max");
    const view = (await call("GET", `/admin/matches/${m}/session-prep`)).data;
    expect(view.prep).toMatchObject({ version: 1, trigger: "inizio", current_scene: "s2" }); // moved by the opening's archivist
    expect(view.prep.plan.scene[0].sezioni).toEqual([0]); // §99 does not exist: dropped
    const opening = calls.find((x) => x.role === "master")!.user;
    // Narrative turns (22/12/2026): where we are, the current scene, then the scenes it leads to in full.
    expect(opening).toContain("<preparazione>\nDove siamo: ");
    expect(opening).toContain("Obiettivo della sessione: Scoprire chi accende la lanterna.\nScena in corso: s1. Arrivo al faro");
    expect(opening).toMatch(/Scena dopo: s2\. La scala/);
    expect(opening).toContain("[essenziale] Impronte bagnate: Spot Hidden (altrimenti: Il guardiano le nomina)");
    // The archivist moved the party to s2; the next turn is guided by s2.
    expect((await call("GET", `/admin/matches/${m}/memory`)).data.world["scena.preparata"]).toBe("s2");
    expect(calls.find((x) => x.role === "archivist")!.user).toContain("<scene_preparate>\nScena in corso: s1");
    await say(m, "Salgo le scale");
    await say(m, "Che regole ci sono per le scale marce?", KEY_B, "oog");
    await drainJobs(stub);
    expect(calls.filter((x) => x.role === "master").at(-1)!.user).toContain("Scena in corso: s2. La scala");
    expect(calls.find((x) => x.role === "oog")!.user).not.toContain("<preparazione>");
    // Undo puts the party back in s2's place before the turn (s2 again here: set by the opening's archivist).
    await call("POST", `/matches/${m}/turns/last/undo`, undefined, as(KEY_A));
    expect((await call("GET", `/admin/matches/${m}/memory`)).data.world["scena.preparata"]).toBe("s2");

    // "Prepara la sessione" with notes: the previous preparation and where the party is go in.
    expect((await call("POST", `/admin/matches/${m}/session-prep`, { notes: "Stasera vorrei arrivare alla lanterna" })).status).toBe(202);
    await drainJobs(stub);
    const again = calls.filter((x) => x.role === "session_prep").at(-1)!.user;
    expect(again).toContain("<note_admin>\nStasera vorrei arrivare alla lanterna");
    expect(again).toContain("Scena dove è arrivato il gruppo: s2. La scala");
    const v2 = (await call("GET", `/admin/matches/${m}/session-prep`)).data;
    expect(v2.prep).toMatchObject({ version: 2, trigger: "admin", current_scene: "s1" });
    expect(v2.markdown).toContain("## s3. La lanterna");
  });
});

describe("how much the model thinks (Riccardo, 01/01/2027)", () => {
  it("the telling thinks, with room for it; if the thinking eats it all, it is asked again without", async () => {
    const { m, stub } = await setup("always");
    const calls = mockLlm({ narrator: (c: { body: { reasoning_effort: string } }) => (c.body.reasoning_effort === "none" ? "Ada spinge la porta ed entra nel buio." : "") });
    await say(m, "Entro nel faro");
    await drainJobs(stub);
    const told = calls.filter((x) => x.role === "narrator").map((x) => [x.body.reasoning_effort, Number(x.body.max_tokens) > 6_000]);
    expect(told.slice(0, 2)).toEqual([["high", true], ["none", true]]);
    expect(calls.find((x) => x.role === "planner")!.body.reasoning_effort).toBe("none");
    const v = (await call("GET", `/matches/${m}/messages`, undefined, as(KEY_A))).data;
    expect(JSON.stringify(v)).toContain("Ada spinge la porta ed entra nel buio.");
  });
});

describe("chapters, profiles, out of game and the Master plan (9.2, 7.5, 10.3, 16.6)", () => {
  it("closes a chapter from the facts, rewrites the synopsis and the profiles, updates the plan", async () => {
    const { m, ada, stub } = await setup();
    const calls = mockLlm();
    await call("POST", `/admin/matches/${m}/memory`, { kind: "settings", values: { chapter_every_turns: 2, master_plan_every_turns: 50 } });
    await say(m, "Entro nel faro");
    await drainJobs(stub);
    await say(m, "Salgo le scale");
    await drainJobs(stub);
    expect(calls.find((x) => x.role === "summary")!.user).toContain("Ada Ferri entrò nel faro");
    const diary = (await call("GET", `/matches/${m}/diary`, undefined, as(KEY_B))).data;
    expect(diary.synopsis.text).toBe("Ada Ferri indaga sul faro di Punta Nera.");
    expect(diary.chapters).toHaveLength(1);
    const view = (await call("GET", `/matches/${m}/characters/${ada}`, undefined, as(KEY_A))).data;
    expect(view.profile.text).toContain("giornalista curiosa");
    const plan = (await call("GET", `/admin/matches/${m}/master-plan`)).data;
    expect(plan.versions.map((v: { trigger: string }) => v.trigger)).toEqual(["chapter", "start"]);
    const md = await call("GET", `/admin/matches/${m}/master-plan.md`);
    expect(md.data).toContain("## Colpi di scena");
    const story = await call("GET", `/matches/${m}/story-log.md`, undefined, as(KEY_B));
    expect(story.data).toContain("## Sinossi");
  });

  it("never shows the Master plan or secrets to out of game and the diary; locked items survive", async () => {
    const { m, stub } = await setup();
    const calls = mockLlm({
      archivist: {
        fatti: [
          { testo: "Ada Ferri trovò una chiave arrugginita.", entita: ["Ada Ferri"], parole_chiave: [], importanza: 2, visibilita: "party" },
          { testo: "Il guardiano del faro spiava Ada dalla lanterna.", entita: ["guardiano"], parole_chiave: [], importanza: 4, visibilita: "gm" },
        ],
        operazioni_stato: [], schede_entita: [{ tipo: "npc", nome: "Il guardiano", alias: [], scheda: "Vive nascosto in cima.", visibilita: "gm" }],
        operazioni_personaggio: [], proposte_scheda: [],
      },
    });
    await say(m, "Entro nel faro");
    await drainJobs(stub);
    // The admin locks one twist; the next update keeps it word for word.
    const plan = (await call("GET", `/admin/matches/${m}/master-plan`)).data.plan;
    const twist = { descrizione: "Il faro si riaccende da solo", innesco: "a mezzanotte", prerequisiti: [], segreti_coinvolti: [] };
    await call("PUT", `/admin/matches/${m}/master-plan`, { plan: { ...plan.plan, colpi_di_scena: [twist] }, locked: { fields: ["ritmo"], items: [{ field: "colpi_di_scena", item: twist }] } });
    vi.restoreAllMocks();
    const calls2 = mockLlm({
      master_plan: { punto_della_storia: "Scale", colpi_di_scena: [{ descrizione: "Un altro colpo", innesco: "x", prerequisiti: [], segreti_coinvolti: [] }], ritmo: "rallentare" },
    });
    expect((await call("POST", `/admin/matches/${m}/master-plan/update`)).status).toBe(202);
    await drainJobs(stub);
    const updated = (await call("GET", `/admin/matches/${m}/master-plan`)).data.plan;
    expect(updated.plan.colpi_di_scena[0]).toEqual(twist);
    expect(updated.plan.colpi_di_scena[1].descrizione).toBe("Un altro colpo");
    expect(updated.plan.ritmo).toBe("alzare la tensione"); // locked field
    expect(calls2.find((x) => x.role === "master_plan")!.user).toContain("<bloccate>");

    await say(m, "Che cosa so del guardiano?", KEY_A, "oog");
    await say(m, "Guardo la chiave");
    await drainJobs(stub);
    const oog = calls2.find((x) => x.role === "oog")!.user;
    expect(oog).not.toContain("<lungo_termine>");
    expect(oog).not.toContain("spiava Ada");
    expect(oog).not.toContain("Vive nascosto in cima");
    const master = calls2.find((x) => x.role === "master")!.user;
    expect(master).toContain("<lungo_termine>");
    expect(master).toContain("spiava Ada");
    const diary = JSON.stringify((await call("GET", `/matches/${m}/diary`, undefined, as(KEY_B))).data);
    expect(diary).toContain("chiave arrugginita");
    expect(diary).not.toContain("spiava Ada");
    expect(diary).not.toContain("guardiano");
    void calls;
  });
});

describe("Plan → Narrate (Phase 5; Riccardo, 20/12/2026)", () => {
  it("plans cold, narrates warm, and keeps secrets and the scenario away from the narrator", async () => {
    const { m, stub } = await setup("always");
    const calls = mockLlm();
    expect((await say(m, "Entro piano nel faro")).status).toBe(202);
    await drainJobs(stub);
    const planner = calls.find((x) => x.role === "planner")!;
    const narrator = calls.find((x) => x.role === "narrator")!;
    expect(planner.body.temperature).toBe(0.3);
    expect(planner.body.response_format).toBeTruthy();
    expect(planner.user).toMatch(/<vincoli>\nApertura: .+\nChiusura: .+\nComplicazione: /);
    expect(planner.user).toContain("Bruno Neri è il PG di un altro giocatore");
    expect(narrator.body.temperature).toBe(0.9);
    expect(narrator.user).toContain("- Ada scivola dentro");
    // A roll is open: the Master's intent would tell its outcome (23/12/2026).
    expect(narrator.user).not.toContain("Intento della scena");
    expect(narrator.user).toContain("Tiri da fare dopo questo messaggio: Ada Ferri, Stealth");
    expect(narrator.user).toContain("Prima si tira, poi si racconta");
    expect(narrator.user).toContain("LE REGOLE DEL TAVOLO");
    expect(planner.user).toContain("LE REGOLE DEL TAVOLO");
    expect(narrator.user).not.toContain("<scenario");
    expect(narrator.user).not.toContain("<lungo_termine>");
    expect(calls.some((x) => x.role === "master")).toBe(false);
    const master = (await log(m)).messages.filter((x: { role: string }) => x.role === "master").at(-1);
    expect(master.content).toContain("Ada spinge la porta");
    expect(master.meta.roll_requests).toEqual([expect.objectContaining({ character_name: "Ada Ferri", args: "Stealth" })]);
    const bs = (await call("GET", `/admin/matches/${m}/turns/1/backstage`)).data;
    expect(bs.turn.plan_json).toContain("Entrare nel faro");
    expect(bs.usage.map((u: { role: string }) => u.role)).toEqual(["planner", "narrator", "archivist"]);
  });

  it("refuses an action that does not fit, with the Master's reasons and nothing archived", async () => {
    const { m, stub } = await setup("always");
    const calls = mockLlm({
      planner: { ...PLAN, valutazione: { esito: "rifiuta", motivo: "Ada non ha un aereo", messaggio: "Ada non ha un aereo né sa pilotarlo: potrebbe cercare una barca al porto." } },
    });
    await say(m, "Prendo il mio aereo e volo sulla luna");
    await drainJobs(stub);
    expect(calls.some((x) => x.role === "narrator" || x.role === "archivist")).toBe(false);
    const master = (await log(m)).messages.filter((x: { role: string }) => x.role === "master").at(-1);
    expect(master).toMatchObject({ content: expect.stringContaining("potrebbe cercare una barca"), meta: { refused: true } });
  });

  it("makes a nearly impossible action an extreme roll", async () => {
    const { m, stub } = await setup("always");
    mockLlm({ planner: { ...PLAN, valutazione: { esito: "difficile", motivo: "saltare dieci metri" }, richieste_tiro: [{ chi: "Ada", prova: "Stealth difficile (base 20) contrapposta" }] } });
    await say(m, "Salto sul tetto del faro");
    await drainJobs(stub);
    const master = (await log(m)).messages.filter((x: { role: string }) => x.role === "master").at(-1);
    expect(master.meta.roll_requests[0].args).toBe("Stealth estrema");
    expect(master.meta.difficult).toBe("saltare dieci metri");
  });

  it("falls back to the single call when the plan is invalid twice", async () => {
    const { m, stub } = await setup("always");
    const calls = mockLlm({ planner: { valutazione: { esito: "forse" } } });
    await say(m, "Entro");
    await drainJobs(stub);
    expect(calls.filter((x) => x.role === "planner")).toHaveLength(2);
    expect(calls.filter((x) => x.role === "planner")[1]!.user).toContain("Il JSON precedente non era valido: valutazione.esito");
    expect(calls.some((x) => x.role === "master")).toBe(true);
    expect((await call("GET", `/admin/matches/${m}/turns/1/backstage`)).data.turn.plan_json).toContain("fallback");
  });

  it("lets the admin add party NPCs, which the Master plays and the server rolls for", async () => {
    const { m, ada, bruno, stub } = await setup("always");
    // Bruno is a player's: freed first, then he joins as an NPC; nobody can take his seat then.
    expect((await call("PUT", `/admin/matches/${m}/party/${bruno}`)).status).toBe(409);
    await call("POST", `/matches/${m}/seats/${bruno}/release`, undefined, as(KEY_B));
    const party = (await call("PUT", `/admin/matches/${m}/party/${bruno}`)).data;
    expect(party.characters.find((x: { id: string }) => x.id === bruno).party_npc).toBe(true);
    expect((await call("POST", `/matches/${m}/seats/${bruno}/claim`, { display_name: "Luca" }, as(KEY_B))).status).toBe(409);
    const hp0 = (await call("GET", `/matches/${m}/characters/${ada}`, undefined, as(KEY_A))).data.state["derivati.hp"];
    await runInDurableObject(stub, (inst: MatchDO) => {
      inst.rng = scriptedRng([1, 2]); // Bruno's Spot Hidden: units 0, tens 10 → 10, a success
    });
    const calls = mockLlm({
      planner: {
        ...PLAN,
        richieste_tiro: [],
        prove_png: [{ id: "n1", chi: "Bruno Neri", prova: "Spot Hidden" }],
        azioni_png_party: [{ chi: "Bruno Neri", cosa_fa: "tende l'orecchio verso le scale" }],
        effetti: [{ chi: "Ada Ferri", campo: "derivati.hp", op: "delta", valore: "-1d6", condizione: "fallimento:n1", motivo: "colpita al buio" },
          { chi: "Ada Ferri", campo: "derivati.hp", op: "delta", valore: -1, condizione: "successo:n1", motivo: "graffio sulla ringhiera" }],
        battute: [{ testo: "Bruno sente dei passi in alto", condizione: "successo:n1" }, { testo: "Qualcuno colpisce Ada al buio", condizione: "fallimento:n1" }],
      },
      archivist: { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] },
    });
    await say(m, "Entro con Bruno");
    await drainJobs(stub);
    const planner = calls.find((x) => x.role === "planner")!.user;
    expect(planner).toContain("<png_party>\nPNG del party, lo interpreti tu\nBruno Neri");
    expect(planner).toContain("PNG del party, che interpreti tu: Bruno Neri.");
    const narrator = calls.find((x) => x.role === "narrator")!.user;
    expect(narrator).toContain("- Bruno sente dei passi in alto");
    expect(narrator).not.toContain("Qualcuno colpisce Ada");
    expect(narrator).toContain("- Bruno Neri (PNG del party): tende l'orecchio verso le scale");
    expect(narrator).toMatch(/<dadi>\nn1: Tiro di Bruno Neri \(PNG del party\), Spot Hidden 70: 1d100 \(decine 10; unità 0 → 10\), .+ → riuscita\nAda Ferri: .+ → .+ \(graffio sulla ringhiera\)/);
    expect(calls.find((x) => x.role === "archivist")!.user).toContain("<effetti_applicati>\n- Ada Ferri:");
    const hp1 = (await call("GET", `/matches/${m}/characters/${ada}`, undefined, as(KEY_A))).data.state["derivati.hp"];
    expect(hp1).toBe(hp0 - 1);
    // Undo takes back the NPC's roll and the effect.
    await call("POST", `/matches/${m}/turns/last/undo`, undefined, as(KEY_A));
    expect((await call("GET", `/matches/${m}/characters/${ada}`, undefined, as(KEY_A))).data.state["derivati.hp"]).toBe(hp0);
    expect((await log(m)).messages.some((x: { content: string }) => x.content.includes("Tiro di Bruno Neri"))).toBe(false);
  });

  it("asks again for a plan where the party NPC does nothing, keeps his aim, ends with the invitation", async () => {
    const { m, bruno, stub } = await setup("always");
    await call("POST", `/matches/${m}/seats/${bruno}/release`, undefined, as(KEY_B));
    await call("PUT", `/admin/matches/${m}/party/${bruno}`);
    let n = 0;
    const base = { ...PLAN, richieste_tiro: [], giocate: [{ chi: "Ada Ferri", cosa_cambia: "la porta cede di un palmo" }], invito: "La botola è aperta. Che cosa fa Ada?" };
    const calls = mockLlm({
      planner: () => ({ ...base, iniziative: [n++ ? { chi: "Bruno Neri", ruolo: "aiuta", vuole: "ritrovare la barca", fa: "Solleva la botola con il remo", cosa_cambia: "Sotto si vede una scala", prossimo_passo: "legare la corda" } : { chi: "Bruno Neri", fa: "Guarda l'orologio" }] }),
      narrator: "Ada spinge la porta. Bruno infila il remo e solleva la botola.",
      archivist: { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] },
    });
    await say(m, "Entro");
    await drainJobs(stub);
    const planners = calls.filter((x) => x.role === "planner");
    expect(planners).toHaveLength(2);
    expect(planners[0]!.user).toContain("<piani_png>\n- Bruno Neri (PNG del party): non ha ancora uno scopo suo");
    expect(planners[1]!.user).toContain("non fa niente di utile");
    expect(calls.find((x) => x.role === "narrator")!.user).toContain("· Bruno Neri (per aiutare i PG): Solleva la botola con il remo. Cosa cambia: Sotto si vede una scala");
    expect((await log(m)).messages.filter((x: { role: string }) => x.role === "master").at(-1).content).toBe("Ada spinge la porta. Bruno infila il remo e solleva la botola.\n\nChe cosa fa Ada Ferri?");
    const world = async () => (await call("GET", `/admin/matches/${m}/memory`)).data.world["piani_png.bruno_neri"];
    expect(await world()).toMatchObject({ vuole: "ritrovare la barca", prossimo: "legare la corda" });
    await call("POST", `/matches/${m}/turns/last/undo`, undefined, as(KEY_A));
    expect(await world()).toBeUndefined();
  });

  it("gives the companions an agenda without the scenario's secrets and the plot's people one with them", async () => {
    const { c, m, bruno, stub } = await setup("always");
    const sid = await uploadLighthouse(c);
    await call("PUT", `/admin/matches/${m}/scenario`, { scenario_id: sid });
    await call("POST", `/matches/${m}/seats/${bruno}/release`, undefined, as(KEY_B));
    await call("PUT", `/admin/matches/${m}/party/${bruno}`);
    const calls = mockLlm({
      planner: { ...PLAN, tempo: { adesso: "1931-03-03T17:45", minuti: 90 }, richieste_tiro: [], giocate: [{ chi: "Ada Ferri", cosa_cambia: "la porta cede di un palmo" }], iniziative: [{ chi: "Bruno Neri", fa: "Solleva la botola", cosa_cambia: "Sotto c'è una scala" }] },
      narrator: "Ada spinge la porta.",
      npc_party: { agende: [{ nome: "Bruno Neri", carattere: "Burbero", obiettivo: "Ritrovare la barca", piano: [{ passo: "Cerca la mappa" }] }] },
      npc_plot: { agende: [{ nome: "Il guardiano", obiettivo: "Tenere tutti lontani", piano: [{ passo: "Accende la lanterna", entro: "1931-03-03T19:00", traccia: "una luce in alto" }] }] },
      archivist: { fatti: [{ testo: "Il guardiano in realtà respira ancora.", entita: [], parole_chiave: [], importanza: 3, visibilita: "gm" }], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] },
    });
    await say(m, "Entro");
    await drainJobs(stub);
    const master = (await log(m)).messages.filter((x: { role: string }) => x.role === "master").at(-1);
    expect(master.meta.clock).toEqual({ iso: "1931-03-03T17:45", text: "martedì 3 marzo 1931, ore 17:45", passed: "" });
    const mine = calls.filter((x) => x.role === "npc_party");
    expect(mine).toHaveLength(1);
    expect(mine[0]!.user).toContain("Bruno Neri");
    expect(mine[0]!.user).not.toMatch(/believed dead|respira ancora|Il guardiano è vivo/);
    expect(calls.find((x) => x.role === "npc_plot")!.user).toContain("believed dead");
    await say(m, "Salgo");
    await drainJobs(stub);
    const second = calls.filter((x) => x.role === "planner").at(-1)!.user;
    expect(second).toContain("ADESSO: Cerca la mappa");
    expect(second).toContain("- Il guardiano (PNG della trama): vuole Tenere tutti lontani");
    expect(calls.filter((x) => x.role === "narrator").at(-1)!.user).not.toContain("Accende la lanterna");
    expect(calls.filter((x) => x.role === "npc_party")).toHaveLength(1);
    // An hour and a half later: the clock is on the message, the keeper has done his step; undone, it is as before.
    expect(second).toContain("<orologio>\nAdesso: martedì 3 marzo 1931, ore 17:45 (1931-03-03T17:45).");
    expect((await log(m)).messages.filter((x: { role: string }) => x.role === "master").at(-1).meta.clock).toMatchObject({ iso: "1931-03-03T19:15", passed: "1 ora e 30 minuti dopo" });
    const world = async () => (await call("GET", `/admin/matches/${m}/memory`)).data.world;
    expect((await world())["piani_png.il_guardiano"].agenda.piano[0].fatto).toBe(true);
    await call("POST", `/matches/${m}/turns/last/undo`, undefined, as(KEY_A));
    expect((await world()).orologio.ora).toBe("1931-03-03T17:45");
  });

  it("changes scene with its own call and moves the party to the next prepared scene", async () => {
    const { c, m, stub } = await setup("always");
    const sid = await uploadLighthouse(c);
    await call("PUT", `/admin/matches/${m}/scenario`, { scenario_id: sid });
    const calls = mockLlm({
      planner: { ...PLAN, richieste_tiro: [], cambio_scena: { serve: true, verso: "s2", motivo: "la porta è aperta" } },
      archivist: { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] },
    });
    await call("POST", `/admin/matches/${m}/start`);
    await drainJobs(stub);
    expect((await call("GET", `/admin/matches/${m}/memory`)).data.world["scena.preparata"]).toBe("s1");
    await say(m, "Salgo");
    await drainJobs(stub);
    const sc = calls.find((x) => x.role === "scene_change")!;
    expect(sc.user).toContain("<scena_successiva>");
    expect(sc.user).toContain("Scena in corso: s2. La scala");
    expect(calls.find((x) => x.role === "narrator")!.user).toContain("CAMBIO SCENA → La scala. Transizione: Le scale portano su");
    expect((await call("GET", `/admin/matches/${m}/memory`)).data.world["scena.preparata"]).toBe("s2");
    await call("POST", `/matches/${m}/turns/last/undo`, undefined, as(KEY_A));
    expect((await call("GET", `/admin/matches/${m}/memory`)).data.world["scena.preparata"]).toBe("s1");
  });

  it("knows who is where: the party split, and who is around (Riccardo, 20/12/2026)", async () => {
    const { m, stub } = await setup("always");
    const calls = mockLlm({
      archivist: {
        fatti: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [],
        operazioni_stato: [
          { op: "set", chiave: "posizione.ada_ferri", valore: { chi: "Ada Ferri", luogo: "Faro", momento: "notte" } },
          { op: "set", chiave: "posizione.bruno_neri", valore: { chi: "Bruno Neri", luogo: "Osteria del porto", momento: "notte" } },
          { op: "set", chiave: "intorno.osteria_del_porto", valore: [{ nome: "Il gestore" }, { gruppo: "pescatori", quanti: "una decina" }] },
        ],
      },
    });
    await say(m, "Vado al faro, Bruno resta all'osteria");
    await drainJobs(stub);
    await say(m, "Bevo qualcosa", KEY_B);
    await drainJobs(stub);
    const planner = calls.filter((x) => x.role === "planner").at(-1)!.user;
    expect(planner).toContain("<presenze>\nIL PARTY È DIVISO in 2 gruppi.");
    expect(planner).toContain("Gruppo 1 (qui agisce il PG di questo turno): Bruno Neri — Osteria del porto, notte\n  Intorno: Il gestore; una decina pescatori [generici]");
    expect(planner).toContain("Gruppo 2: Ada Ferri — Faro, notte\n  Intorno: nessun altro registrato");
    expect(calls.filter((x) => x.role === "narrator").at(-1)!.user).toContain("IL PARTY È DIVISO");
  });

  it("keeps relations directed and articulated, and makes trust slow to grow (Riccardo, 20/12/2026)", async () => {
    const { m, stub } = await setup("always");
    const rel = (livello: string, episodio: string) => ({
      da: "Bruno Neri", verso: "Ada Ferri", livello, episodio,
      impressione: "La trova sveglia ma imprudente: entra nei posti senza pensare e trascina gli altri con sé, e questo lo irrita.",
      pensa: "che sia brava a notare i dettagli", prova: "un misto di stima e nervosismo", vuole: "che lo ascolti prima di agire", diffida: "della sua fretta",
    });
    let answer = rel("legato", "Ada lo ha tirato fuori dall'acqua");
    const calls = mockLlm({ archivist: () => ({ fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [], relazioni: [answer] }) });
    await say(m, "Aiuto Bruno a uscire dall'acqua");
    await drainJobs(stub);
    let mem = (await call("GET", `/admin/matches/${m}/memory`)).data;
    expect(mem.relations).toHaveLength(1);
    expect(mem.relations[0]).toMatchObject({ from_name: "Bruno Neri", to_name: "Ada Ferri", livello: "cordiale" }); // a first impression is at most cordial
    expect(mem.turns[0].archive_error).toContain("prima impressione al massimo «cordiale»");
    answer = rel("fiducioso", "Ada gli offre da bere");
    await say(m, "Offro da bere a Bruno");
    await drainJobs(stub);
    mem = (await call("GET", `/admin/matches/${m}/memory`)).data;
    expect(mem.relations[0].livello).toBe("cordiale"); // one kind gesture is not enough
    expect(mem.turns[0].archive_error).toContain("non sale ancora");
    // The planner sees the full impression of the people in the scene; only from Bruno to Ada (directed).
    await say(m, "Guardo Bruno", KEY_A);
    await drainJobs(stub);
    const planner = calls.filter((x) => x.role === "planner").at(-1)!.user;
    expect(planner).toContain("<relazioni>\nBruno Neri → Ada Ferri [cordiale]: La trova sveglia ma imprudente");
    expect(planner).toContain("  Diffida di: della sua fretta\n  Nasce da: Ada lo ha tirato fuori dall'acqua; Ada gli offre da bere");
    expect(planner).not.toContain("Ada Ferri → Bruno Neri");
    // A betrayal weighs at once, two steps at most; undo puts it back.
    answer = rel("ostile", "Ada lo ha lasciato solo nel faro");
    await say(m, "Scappo e lascio Bruno nel faro");
    await drainJobs(stub);
    expect((await call("GET", `/admin/matches/${m}/memory`)).data.relations[0].livello).toBe("freddo");
    await call("POST", `/matches/${m}/turns/last/undo`, undefined, as(KEY_A));
    expect((await call("GET", `/admin/matches/${m}/memory`)).data.relations[0].livello).toBe("cordiale");
  });

  it("decides with the player where the investigator starts, and how a new one comes in halfway (Riccardo, 26/12/2026)", async () => {
    const { m, ada, bruno, stub } = await setup("always");
    const calls = mockLlm({});
    const act = (b: unknown, key = KEY_A) => call("POST", `/matches/${m}/intro`, b, as(key));
    expect((await act({ do: "open" })).data.intro).toMatchObject({ who: ada, status: "thinking" });
    await drainJobs(stub);
    const first = calls.find((x) => x.role === "intro")!.user;
    for (const x of ["<scheda_pubblica>", "Un paese di mare", "<personaggio>", "Bruno Neri"]) expect(first).toContain(x);
    expect(first).not.toContain("<scenario>");
    for (const role of ["intro_sheet", "intro_check"]) expect(calls.find((x) => x.role === role)!.user).toContain("<scenario>");
    const done = (await act({ do: "accept" })).data.intro;
    expect(done).toMatchObject({ status: "done", start: { luogo: "Porto di Punta Nera" } });
    expect(JSON.stringify(done)).not.toContain("SEGRETO");
    expect((await call("POST", `/admin/matches/${m}/start`)).status).toBe(202);
    await drainJobs(stub);
    const opening = calls.filter((x) => x.role === "master").at(-1)!.user;
    expect(opening).toContain("Punti di partenza decisi con i giocatori");
    expect(opening).toContain("Ada Ferri: Porto di Punta Nera. Cerca una notizia.");
    expect((await act({ do: "say", text: "Ripensandoci" })).status).toBe(409);
    // Halfway: a new character talks first, and the arrival is written on what was agreed.
    await call("POST", `/matches/${m}/seats/${bruno}/release`, undefined, as(KEY_B));
    await runInDurableObject(stub, (_i: unknown, state: DurableObjectState) => {
      state.storage.sql.exec("DELETE FROM party_pcs WHERE character_id = ?", bruno);
      state.storage.sql.exec("INSERT INTO fallen (character_id, cause, created_at) VALUES (?, 'caduta', '2026-01-01')", ada);
    });
    expect((await call("POST", `/matches/${m}/fallen/choice`, { choice: "new", character_id: bruno, talk: true }, as(KEY_A))).status).toBe(200);
    await drainJobs(stub);
    expect(calls.some((x) => x.role === "entry")).toBe(false);
    expect(calls.filter((x) => x.role === "intro_sheet").at(-1)!.user).toContain("<storia_fin_qui>");
    expect((await act({ do: "accept" })).status).toBe(200);
    await drainJobs(stub);
    expect(calls.find((x) => x.role === "entry")!.user).toContain("<ingresso_concordato>\nPorto di Punta Nera. Cerca una notizia.");
  });

  it("lets the player of a dead PC watch, take a party NPC, or once enter with a new character (Riccardo, 20/12/2026)", async () => {
    const { c, m, ada, bruno, stub } = await setup("always");
    await call("POST", `/matches/${m}/seats/${bruno}/release`, undefined, as(KEY_B));
    await call("PUT", `/admin/matches/${m}/party/${bruno}`);
    const third = structuredClone(EXTRACTED);
    third.identita.nome = "Carla Rossi";
    mockLlm({ extract: third });
    const carla = (await call("POST", `/admin/campaigns/${c}/characters`, { source_text: SOURCE.replace("ADA FERRI", "CARLA ROSSI") })).data.character.id as string;
    vi.restoreAllMocks();
    const noArchive = { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] };
    let archive: Record<string, unknown> = { ...noArchive, morti: [{ chi: "Ada Ferri", causa: "precipitata dalla scala marcia" }] };
    const calls = mockLlm({ archivist: () => archive });
    await say(m, "Salgo di corsa la scala marcia");
    await drainJobs(stub);
    let seats = (await call("GET", `/matches/${m}/seats`, undefined, as(KEY_A))).data;
    expect(seats.characters.find((x: { id: string }) => x.id === ada).fallen).toBe("precipitata dalla scala marcia");
    const blocked = await say(m, "Mi rialzo");
    expect(blocked.status).toBe(409);
    expect(blocked.data.error).toBe("character_dead");
    // Undo takes the death back.
    await call("POST", `/matches/${m}/turns/last/undo`, undefined, as(KEY_A));
    expect((await call("GET", `/matches/${m}/seats`, undefined, as(KEY_A))).data.characters.find((x: { id: string }) => x.id === ada).fallen).toBe(null);
    await say(m, "Salgo di corsa la scala marcia");
    await drainJobs(stub);
    archive = noArchive;

    // 1. A new character, once per match: the entry call says how she arrives and what she knows.
    const entered = await call("POST", `/matches/${m}/fallen/choice`, { choice: "new", character_id: carla }, as(KEY_A));
    expect(entered.status).toBe(200);
    await drainJobs(stub);
    // While the entry is being prepared the new character cannot act yet.
    await runInDurableObject(stub, (_i: unknown, state: DurableObjectState) => {
      state.storage.sql.exec("UPDATE entries SET status = 'pending'");
    });
    const waiting = await say(m, "Entro");
    expect([waiting.status, waiting.data.error]).toEqual([409, "entry_pending"]);
    await runInDurableObject(stub, (_i: unknown, state: DurableObjectState) => {
      state.storage.sql.exec("UPDATE entries SET status = 'done'");
    });
    const entry = calls.find((x) => x.role === "entry")!.user;
    expect(entry).toContain("<caduti>\nAda Ferri: precipitata dalla scala marcia");
    expect(entry).toContain("<nuovo_pg>");
    const arrival = (await log(m)).messages.filter((x: { role: string }) => x.role === "master").at(-1);
    expect(arrival).toMatchObject({ content: expect.stringContaining("entra Carla Rossi"), meta: { entry: carla } });
    expect((await call("GET", `/admin/matches/${m}/memory`)).data.world["posizione.carla_rossi"]).toMatchObject({ luogo: "Faro" });
    expect((await say(m, "Mi asciugo e guardo chi c'è")).status).toBe(202);
    await drainJobs(stub);
    const planner = calls.filter((x) => x.role === "planner").at(-1)!.user;
    expect(planner).toContain("<ingressi>\nCarla Rossi è entrato a metà storia. Come arriva: Mandata dal guardiano del porto");
    expect(planner).toContain("  Non sa ancora: che il guardiano è vivo");
    expect(planner).toContain("<caduti>\nAda Ferri: morto (precipitata dalla scala marcia)");
    seats = (await call("GET", `/matches/${m}/seats`, undefined, as(KEY_A))).data;
    expect(seats).toMatchObject({ my_character_id: carla, new_character_used: true });

    // 2. Carla dies too: no second new character; she takes the party NPC Bruno, who leaves the Master.
    archive = { ...noArchive, morti: [{ chi: "Carla Rossi", causa: "trascinata in mare" }] };
    await say(m, "Mi sporgo dalla ringhiera");
    await drainJobs(stub);
    archive = noArchive;
    expect((await call("POST", `/matches/${m}/fallen/choice`, { choice: "new", character_id: ada }, as(KEY_A))).status).toBe(400);
    const took = (await call("POST", `/matches/${m}/fallen/choice`, { choice: "npc", character_id: bruno }, as(KEY_A))).data;
    expect(took.my_character_id).toBe(bruno);
    expect(took.characters.find((x: { id: string }) => x.id === bruno).party_npc).toBe(false);
    expect((await say(m, "Guardo giù dalla ringhiera")).status).toBe(202);
    await drainJobs(stub);

    // 3. Bruno dies: his player stays to watch.
    archive = { ...noArchive, morti: [{ chi: "Bruno Neri", causa: "colpito dal guardiano" }] };
    await say(m, "Affronto il guardiano");
    await drainJobs(stub);
    const watch = (await call("POST", `/matches/${m}/fallen/choice`, { choice: "spectator" }, as(KEY_A))).data;
    expect(watch.my_character_id).toBe(null);
  });

  it("counts hit points for PCs and enemies, with major wounds, 0 HP and a blow that kills (Riccardo, 20/12/2026)", async () => {
    const { m, ada, stub } = await setup("always");
    const noArchive = { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] };
    let plan: Record<string, unknown> = {
      ...PLAN, richieste_tiro: [],
      nemici: [{ nome: "Il guardiano", pf_max: 12, note: "coltello" }],
      effetti: [{ chi: "Il guardiano", campo: "pf", op: "delta", valore: -5, motivo: "colpo di Ada" },
        { chi: "Ada Ferri", campo: "derivati.hp", op: "delta", valore: -6, motivo: "coltellata" }],
    };
    const calls = mockLlm({ planner: () => plan, archivist: noArchive });
    await say(m, "Colpisco il guardiano");
    await drainJobs(stub);
    let world = (await call("GET", `/admin/matches/${m}/memory`)).data.world;
    expect(world["nemici.il_guardiano"]).toEqual({ nome: "Il guardiano", pf: 7, pf_max: 12, stato: "ferito", note: "coltello" });
    let lines = (await log(m)).messages.map((x: { content: string }) => x.content);
    expect(lines).toContain("Il guardiano: ferito (colpo di Ada)");
    expect(lines.some((l: string) => l.startsWith("Ada Ferri: ferita grave"))).toBe(true); // 6 of 11: at least half
    // The next turn the planner sees the enemy's points.
    plan = { ...PLAN, richieste_tiro: [], azioni_nemici: [{ chi: "Il guardiano", cosa: "sale la scala" }], effetti: [{ chi: "Il guardiano", campo: "pf", op: "delta", valore: -9, motivo: "spinta giù dalla scala" }] };
    await say(m, "Faccio rotolare il barile giù dalla scala", KEY_B); // the enemy started a fight: now it is Bruno's turn
    await drainJobs(stub);
    expect(calls.filter((x) => x.role === "planner").at(-1)!.user).toContain("<nemici>\nIl guardiano: 7/12 PF, ferito (coltello)");
    world = (await call("GET", `/admin/matches/${m}/memory`)).data.world;
    expect(world["nemici.il_guardiano"]).toMatchObject({ pf: 0, stato: "a terra" });
    // A single blow of at least the maximum HP kills; undo brings Ada back.
    plan = { ...PLAN, richieste_tiro: [], effetti: [{ chi: "Ada Ferri", campo: "derivati.hp", op: "delta", valore: -11, motivo: "il faro crolla" }] };
    await say(m, "Resto sotto la lanterna");
    await drainJobs(stub);
    let seats = (await call("GET", `/matches/${m}/seats`, undefined, as(KEY_A))).data;
    expect(seats.characters.find((x: { id: string }) => x.id === ada).fallen).toMatch(/^ferita mortale: 11 PF in un colpo solo/);
    expect((await say(m, "Mi rialzo")).status).toBe(409);
    await call("POST", `/matches/${m}/turns/last/undo`, undefined, as(KEY_A));
    seats = (await call("GET", `/matches/${m}/seats`, undefined, as(KEY_A))).data;
    expect(seats.characters.find((x: { id: string }) => x.id === ada).fallen).toBe(null);
    lines = (await log(m)).messages.map((x: { content: string }) => x.content);
    expect(lines.some((l: string) => l.includes("ferita mortale"))).toBe(false);
  });

  it("keeps combat turns: DEX order, only the PC whose turn it is acts, rounds, end and undo (Riccardo, 20/12/2026)", async () => {
    const { m, stub } = await setup("always");
    const noArchive = { fatti: [], operazioni_stato: [{ chiave: "scena.combattimento", op: "set", valore: true }], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] };
    let plan: Record<string, unknown> = {
      ...PLAN, richieste_tiro: [],
      nemici: [{ nome: "Il guardiano", pf_max: 12 }],
      combattimento: { azione: "inizia", combattenti: [{ nome: "Il guardiano", des: 300 }, { nome: "Ada Ferri", des: 1 }] },
    };
    const calls = mockLlm({ planner: () => plan, archivist: noArchive });
    await say(m, "Il guardiano mi sbarra la strada: lo colpisco");
    await drainJobs(stub);
    let d = await log(m);
    expect(d.combat.order[0]).toMatchObject({ nome: "Il guardiano", tipo: "nemico" });
    expect(d.combat.order.map((x: { nome: string }) => x.nome).sort()).toEqual(["Ada Ferri", "Bruno Neri", "Il guardiano"]); // the whole party fights
    expect(d.combat.waiting).toBe("Bruno Neri");
    expect(d.messages.some((x: { content: string }) => x.content.startsWith("Inizia il combattimento. Ordine per DES: Il guardiano (300)"))).toBe(true);
    expect(calls.filter((x) => x.role === "narrator").at(-1)!.user).toContain("<combattimento>");
    // Not Ada's turn: refused until Bruno has acted.
    const r = await say(m, "Colpisco ancora");
    expect(r.status).toBe(409);
    expect(r.data.message).toContain("tocca a Bruno Neri");
    plan = { ...PLAN, richieste_tiro: [] };
    await say(m, "Mi riparo dietro il tavolo", KEY_B);
    await drainJobs(stub);
    d = await log(m);
    expect(d.combat.waiting).toBe("Ada Ferri");
    expect(calls.filter((x) => x.role === "planner").at(-1)!.user).toMatch(/Combattimento in corso, round \d\. Ordine per DES \(lo tiene il sistema\): /);
    // The archivist does not touch the combat keys; the planner ends the fight, undo brings it back.
    plan = { ...PLAN, richieste_tiro: [], combattimento: { azione: "finisce", combattenti: [] } };
    await say(m, "Il guardiano fugge: lo lascio andare");
    await drainJobs(stub);
    d = await log(m);
    expect(d.combat).toBe(null);
    expect((await call("GET", `/admin/matches/${m}/memory`)).data.world["scena.combattimento"]).toBe(false);
    await call("POST", `/matches/${m}/turns/last/undo`, undefined, as(KEY_A));
    expect((await log(m)).combat.waiting).toBe("Ada Ferri");
  });

  it("starts a match without a scenario as free play (Riccardo, 20/12/2026)", async () => {
    const { m, stub } = await setup("always");
    const calls = mockLlm({ archivist: { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] } });
    expect((await call("POST", `/admin/matches/${m}/start`)).status).toBe(202);
    await drainJobs(stub);
    expect(calls.some((x) => x.user.includes("senza uno scenario scritto"))).toBe(true);
    expect((await log(m)).messages.some((x: { role: string }) => x.role === "master")).toBe(true);
  });

  it("firearms, a maneuver and the enemies' turn, by the rulebook; only the rolls the Master asks (Riccardo, 20/12/2026)", async () => {
    const { m, stub } = await setup("always");
    const noArchive = { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] };
    let plan: Record<string, unknown> = { ...PLAN, richieste_tiro: [] };
    mockLlm({ planner: () => plan, archivist: noArchive });
    expect((await call("POST", `/admin/matches/${m}/start`)).status).toBe(202);
    await drainJobs(stub);
    // The story has begun: Ada rolls what the Master asked (Stealth), not something else; Bruno, nothing.
    const other = await say(m, "/roll Dodge");
    expect(other.status).toBe(409);
    expect(other.data.message).toContain("il Master ti ha chiesto Stealth difficile");
    const free = await say(m, "/roll Fighting (Brawl)", KEY_B);
    expect(free.status).toBe(409);
    expect(free.data.message).toContain("è il Master a chiedere i tiri");

    // Ada shoots a running guardian far away: hard (long range), a penalty die (fast target).
    plan = {
      ...PLAN, richieste_tiro: [],
      nemici: [{ nome: "Il guardiano", pf_max: 20, des: 300 }],
      attacchi: [{ attaccante: "Ada Ferri", bersaglio: "Il guardiano", arma: "pistola .38", tipo: "fuoco", danno: "1d10", distanza: "lunga", condizioni: ["bersaglio_veloce"] }],
    };
    await say(m, "Sparo al guardiano che scappa");
    await drainJobs(stub);
    let d = await log(m);
    let master = d.messages.filter((x: { role: string }) => x.role === "master").at(-1);
    expect(master.meta.roll_requests).toEqual([expect.objectContaining({
      character_name: "Ada Ferri", args: "Firearms (Handgun) difficile penalità 1", modes: ["singolo", "mira", "due_colpi", "tre_colpi"],
    })]);
    // A burst needs an automatic weapon.
    expect((await call("POST", `/matches/${m}/attack-mode`, { mode: "raffica" }, as(KEY_A))).status).toBe(400);
    // Two shots: a penalty die more on each. 10 is a hard success on 40; the second shot, 90, misses.
    await runInDurableObject(stub, async (i: MatchDO) => {
      i.rng = scriptedRng([1, 2, 2, 2, 1, 10, 10, 10, 6]);
    });
    plan = { ...PLAN, richieste_tiro: [] };
    const shot = await call("POST", `/matches/${m}/attack-mode`, { mode: "due_colpi" }, as(KEY_A));
    expect(shot.status).toBe(202);
    expect(shot.data.messages[0].roll.label).toContain("Firearms (Handgun)");
    if (shot.data.messages[0].roll.status === "pending") {
      expect((await call("POST", `/matches/${m}/rolls/${shot.data.messages[0].roll.id}`, { choice: "accept" }, as(KEY_A))).status).toBeLessThan(300);
    }
    await drainJobs(stub);
    d = await log(m);
    let lines = d.messages.map((x: { content: string }) => x.content);
    expect(lines).toContain("Colpo 2 di Ada Ferri (Firearms (Handgun) 40): 90, fallimento");
    expect(lines).toContain("Danno di Ada Ferri a Il guardiano (pistola .38, colpo 1): 1d10 (6) = 6"); // no damage bonus for firearms
    expect(lines).toContain("Ada Ferri manca Il guardiano (colpo 2).");
    const damage = d.messages.find((x: { content: string }) => x.content.startsWith("Danno di Ada Ferri"));
    expect(damage.meta.event).toMatchObject({ kind: "damage", attacker: "Ada Ferri", target: "Il guardiano", total: 6 });
    // The players never see an enemy's points: its state and a bar in tenths (Riccardo, 20/12/2026).
    const hpCard = d.messages.find((x: { content: string }) => x.content.startsWith("Il guardiano: ferito"));
    expect(hpCard.meta.event).toMatchObject({ kind: "hp", from_pct: 100, to_pct: 70, stato: "ferito", enemy: true });
    // Not the whole message: the time it was written may hold those numbers too.
    expect(JSON.stringify([hpCard.content, hpCard.meta])).not.toMatch(/\b(14|20)\b/);
    expect(d.combat.order.find((x: { nome: string }) => x.nome === "Il guardiano")).toMatchObject({ pf: null, pf_max: null, vita: 70 });
    expect(d.combat.waiting).toBe("Bruno Neri");
    // The roll was asked once: it cannot be rolled again.
    expect((await say(m, "/roll Firearms (Handgun)")).status).toBe(409);

    // Bruno throws the guardian down: a maneuver, Build 0 against 1 is a penalty die; the guardian dodges.
    plan = {
      ...PLAN, richieste_tiro: [],
      attacchi: [{ attaccante: "Bruno Neri", bersaglio: "Il guardiano", tipo: "manovra", manovra: "atterrare", abilita: "Fighting (Brawl) estrema", /* the difficulty is the server's */ corporatura_bersaglio: 1, difesa: { scelta: "schiva", valore: 30 } }],
    };
    await say(m, "Mi butto sul guardiano per atterrarlo", KEY_B);
    await drainJobs(stub);
    d = await log(m);
    master = d.messages.filter((x: { role: string }) => x.role === "master").at(-1);
    expect(master.meta.roll_requests).toEqual([expect.objectContaining({ character_name: "Bruno Neri", args: "Fighting (Brawl) penalità 1" })]);
    // 25 on 30 succeeds, the guardian's dodge (90) fails: it is on the ground. Round 2 opens with the
    // guardian, who must act: the planner gives it nothing, so it attacks Bruno, with a penalty die.
    await runInDurableObject(stub, async (i: MatchDO) => {
      i.rng = scriptedRng([6, 3, 3, 1, 10]);
    });
    plan = { ...PLAN, richieste_tiro: [] };
    const tackle = await say(m, "/roll Fighting (Brawl) penalità 1", KEY_B);
    expect(tackle.status).toBe(201);
    if (tackle.data.messages[0].roll.status === "pending") {
      expect((await call("POST", `/matches/${m}/rolls/${tackle.data.messages[0].roll.id}`, { choice: "accept" }, as(KEY_B))).status).toBeLessThan(300);
    }
    await drainJobs(stub);
    d = await log(m);
    lines = d.messages.map((x: { content: string }) => x.content);
    expect(lines).toContain("Il guardiano schiva: 90 (fallimento) contro 25 (successo normale) di Bruno Neri → Bruno Neri va a segno.");
    expect(lines).toContain("Manovra riuscita: Bruno Neri atterrare Il guardiano. Il guardiano a terra: un dado penalità alle sue prossime azioni.");
    expect(lines.some((l: string) => l.startsWith("Danno di Bruno Neri"))).toBe(false); // a maneuver does no damage
    const world = (await call("GET", `/admin/matches/${m}/memory`)).data.world;
    expect(world["nemici.il_guardiano"]).toMatchObject({ pf: 14, condizione: "a terra", penalita: true });
    master = d.messages.filter((x: { role: string }) => x.role === "master").at(-1);
    expect(master.meta.reaction_requests[0]).toMatchObject({ character_name: "Bruno Neri", attacker: "Il guardiano", attack_penalty: 1 });
    expect(d.combat.round).toBe(2);
  });

  it("a major wound asks a CON roll; failed, the PC faints and leaves the turns (Riccardo, 20/12/2026)", async () => {
    const { m, stub } = await setup("always");
    const noArchive = { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] };
    let plan: Record<string, unknown> = { ...PLAN, richieste_tiro: [], effetti: [{ chi: "Ada Ferri", campo: "derivati.hp", op: "delta", valore: -6, condizione: "sempre", motivo: "crollo" }] };
    mockLlm({ planner: () => plan, archivist: noArchive });
    await say(m, "Salgo sulla scala marcia");
    await drainJobs(stub);
    let d = await log(m);
    const master = d.messages.filter((x: { role: string }) => x.role === "master").at(-1);
    expect(master.meta.roll_requests).toEqual([expect.objectContaining({ character_name: "Ada Ferri", args: "CON" })]);
    await runInDurableObject(stub, async (i: MatchDO) => {
      i.rng = scriptedRng([1, 10]); // 90 on CON 60: failed
    });
    plan = { ...PLAN, richieste_tiro: [] };
    const con = await say(m, "/roll CON");
    expect(con.status).toBe(201);
    if (con.data.messages[0].roll.status === "pending") {
      expect((await call("POST", `/matches/${m}/rolls/${con.data.messages[0].roll.id}`, { choice: "accept" }, as(KEY_A))).status).toBeLessThan(300);
    }
    await drainJobs(stub);
    d = await log(m);
    expect(d.messages.map((x: { content: string }) => x.content)).toContain("Ada Ferri perde i sensi per la ferita grave: non agisce finché non si riprende o viene curato.");
    const world = (await call("GET", `/admin/matches/${m}/memory`)).data.world;
    expect(world["condizioni.ada"] ?? Object.entries(world).find(([k]) => k.startsWith("condizioni."))?.[1]).toMatchObject({ stato: "privo di sensi" });
  });

  it("in a fight the planner's damage to combatants is dropped; diving for cover costs the next attack (Riccardo, 20/12/2026)", async () => {
    const { m, stub } = await setup("always");
    const noArchive = { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] };
    let plan: Record<string, unknown> = {
      ...PLAN, richieste_tiro: [], nemici: [{ nome: "Il guardiano", pf_max: 12, des: 300 }], combattimento: { azione: "inizia", combattenti: [] },
      attacchi: [{ attaccante: "Il guardiano", bersaglio: "Ada Ferri", arma: "pistola", tipo: "mischia", valore: 50, danno: "1d10" }],
    };
    mockLlm({ planner: () => plan, archivist: noArchive });
    await say(m, "Resto immobile");
    await drainJobs(stub);
    let d = await log(m);
    const master = d.messages.filter((x: { role: string }) => x.role === "master").at(-1);
    // A pistol is a firearm whatever the planner wrote: Ada can only dive for cover.
    expect(master.meta.reaction_requests[0]).toMatchObject({ attacker: "Il guardiano", weapon: "firearm" });
    expect((await call("POST", `/matches/${m}/messages/${master.id}/reaction`, { index: 0, choice: "dodge" }, as(KEY_A))).status).toBe(400);
    await runInDurableObject(stub, async (i: MatchDO) => {
      i.rng = scriptedRng([1, 2, 1, 10, 10]); // cover 10 on Dodge 35: success; the shot 90 with a penalty die misses
    });
    plan = { ...PLAN, richieste_tiro: [], effetti: [{ chi: "Il guardiano", campo: "pf", op: "delta", valore: -4, condizione: "sempre", motivo: "inciampa" }] };
    expect((await call("POST", `/matches/${m}/messages/${master.id}/reaction`, { index: 0, choice: "cover" }, as(KEY_A))).status).toBe(202);
    await drainJobs(stub);
    let world = (await call("GET", `/admin/matches/${m}/memory`)).data.world;
    expect(world["nemici.il_guardiano"]).toMatchObject({ pf: 12 }); // the planner's -4 on a combatant is dropped
    // Bruno's turn, then round 2: the guardian reloads; then Ada.
    plan = { ...PLAN, richieste_tiro: [], azioni_nemici: [{ chi: "Il guardiano", cosa: "ricarica" }] };
    await say(m, "Aspetto dietro la porta", KEY_B);
    await drainJobs(stub);
    expect((await log(m)).combat.waiting).toBe("Ada Ferri");
    // Ada attacks: she dove for cover, so she gives up this attack.
    plan = { ...PLAN, richieste_tiro: [], attacchi: [{ attaccante: "Ada Ferri", bersaglio: "Il guardiano", arma: "pugno", danno: "1d3+db" }] };
    await say(m, "Colpisco il guardiano");
    await drainJobs(stub);
    d = await log(m);
    expect(d.messages.map((x: { content: string }) => x.content)).toContain("Ada Ferri si è gettato al riparo: rinuncia a questo attacco.");
    expect(d.messages.filter((x: { role: string }) => x.role === "master").at(-1).meta.roll_requests).toBeUndefined();
    world = (await call("GET", `/admin/matches/${m}/memory`)).data.world;
    expect(world["rinuncia_attacco.ada"]).toBeUndefined();
  });

  it("in a fight the archivist takes no HP and nobody attacks a PC who is down (live test 14)", async () => {
    const { m, bruno, stub } = await setup("always");
    const blow = [{ chi: "Ada Ferri", campo: "derivati.hp", op: "delta", valore: -20, condizione: "sempre", motivo: "esplosione" }];
    let plan: Record<string, unknown> = { ...PLAN, richieste_tiro: [], nemici: [{ nome: "Il guardiano", pf_max: 12, des: 10 }], combattimento: { azione: "inizia", combattenti: [] }, effetti: blow };
    let archive: Record<string, unknown> = { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] };
    mockLlm({ planner: () => plan, archivist: () => archive });
    await say(m, "Resto ferma dietro la porta");
    await drainJobs(stub);
    expect((await log(m)).combat.waiting).toBe("Bruno Neri");
    const hp0 = (await call("GET", `/matches/${m}/characters/${bruno}`, undefined, as(KEY_B))).data.state["derivati.hp"];
    // The guardian goes for Ada, who is down; the archivist reads a wound to Bruno in the narration.
    plan = { ...PLAN, richieste_tiro: [], attacchi: [{ attaccante: "Il guardiano", bersaglio: "Ada Ferri", arma: "bastone", tipo: "mischia", valore: 50, danno: "1d6" }] };
    archive = { ...archive, operazioni_personaggio: [{ chi: "Bruno Neri", campo: "derivati.hp", op: "delta", valore: -3, motivo: "colpo del guardiano" }] };
    await say(m, "Mi chino su Ada", KEY_B);
    await drainJobs(stub);
    const d = await log(m);
    const master = d.messages.filter((x: { role: string }) => x.role === "master").at(-1);
    expect(master.meta.reaction_requests).toBeUndefined();
    expect((await call("GET", `/matches/${m}/characters/${bruno}`, undefined, as(KEY_B))).data.state["derivati.hp"]).toBe(hp0);
  });

  it("the scene as a weapon hits with no defense; who flees leaves the turns (live test 15)", async () => {
    const { m, stub } = await setup("always");
    const noArchive = { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] };
    let plan: Record<string, unknown> = {
      ...PLAN, richieste_tiro: [], nemici: [{ nome: "Il guardiano", pf_max: 14, des: 300, armatura: 2 }], combattimento: { azione: "inizia", combattenti: [] },
      azioni_nemici: [{ chi: "Il guardiano", cosa: "avanza" }],
      attacchi: [{ attaccante: "Ada Ferri", bersaglio: "la pila di casse sopra il guardiano", arma: "pila di casse", tipo: "ambiente", abilita: "STR", danno: "2d6" }],
    };
    mockLlm({ planner: () => plan, archivist: noArchive });
    await say(m, "Spingo giù la pila di casse addosso al guardiano");
    await drainJobs(stub);
    let d = await log(m);
    expect(d.messages.filter((x: { role: string }) => x.role === "master").at(-1).meta.roll_requests).toEqual([expect.objectContaining({ character_name: "Ada Ferri", args: "STR" })]);
    await runInDurableObject(stub, async (i: MatchDO) => {
      i.rng = scriptedRng([1, 3, 3, 4]); // STR 20 on 45; the crates 2d6 = 3 + 4
    });
    plan = { ...PLAN, richieste_tiro: [] };
    const rolled = await say(m, "/roll STR");
    expect(rolled.status).toBe(201);
    if (rolled.data.messages[0].roll.status === "pending") {
      await call("POST", `/matches/${m}/rolls/${rolled.data.messages[0].roll.id}`, { choice: "accept" }, as(KEY_A));
    }
    await drainJobs(stub);
    d = await log(m);
    const lines = d.messages.map((x: { content: string }) => x.content);
    expect(lines.some((l: string) => /schiva|contrattacca/.test(l))).toBe(false);
    // 7 on the dice, 2 points of armour: 14 → 9.
    expect(lines).toContain("Danno di Ada Ferri a Il guardiano (pila di casse): 2d6 (3, 4) = 7; armatura 2 (7 → 5): 5 a segno");
    expect((await call("GET", `/admin/matches/${m}/memory`)).data.world["nemici.il_guardiano"]).toMatchObject({ pf: 9 });
    // The target written as the object above him is the guardian, not a new enemy (live test 16).
    expect(Object.keys((await call("GET", `/admin/matches/${m}/memory`)).data.world).filter((k) => k.startsWith("nemici."))).toEqual(["nemici.il_guardiano"]);
    // Bruno runs out of the door: he leaves the turns.
    expect(d.combat.waiting).toBe("Bruno Neri");
    plan = { ...PLAN, richieste_tiro: [], combattimento: { azione: "nessuna", combattenti: [], escono: ["Bruno Neri"] } };
    await say(m, "Corro fuori dalla porta", KEY_B);
    await drainJobs(stub);
    d = await log(m);
    expect(d.combat.order.find((x: { nome: string }) => x.nome === "Bruno Neri").out).toBe(true);
    expect(d.messages.map((x: { content: string }) => x.content)).toContain("Bruno Neri esce dallo scontro.");
  });

  it("a firearm in hand when the fight starts goes at DEX +50 (rulebook p. 112)", async () => {
    const { m, stub } = await setup("always");
    const plan: Record<string, unknown> = {
      ...PLAN, richieste_tiro: [], azioni_nemici: [{ chi: "Il guardiano", cosa: "punta la pistola" }],
      combattimento: { azione: "inizia", combattenti: [{ nome: "Il guardiano", des: 40, arma_pronta: true }] },
    };
    mockLlm({ planner: () => plan, archivist: { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] } });
    await say(m, "Resto ferma");
    await drainJobs(stub);
    const lines = (await log(m)).messages.map((x: { content: string }) => x.content);
    expect(lines.find((l: string) => l.startsWith("Inizia il combattimento"))).toMatch(/^Inizia il combattimento\. Ordine per DES: Il guardiano \(90\) → Ada Ferri \(70\)/);
  });

  it("counts the rounds: an empty gun does not fire, reloading fills it (Riccardo, 20/12/2026)", async () => {
    const { m, stub } = await setup("always");
    const noArchive = { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] };
    const wait = { chi: "Il guardiano", cosa: "si ripara" };
    const shoot = { attaccante: "Ada Ferri", bersaglio: "Il guardiano", arma: "derringer", tipo: "fuoco", danno: "1d8", caricatore: 2 };
    let plan: Record<string, unknown> = { ...PLAN, richieste_tiro: [], nemici: [{ nome: "Il guardiano", pf_max: 20, des: 300 }], azioni_nemici: [wait], attacchi: [shoot] };
    mockLlm({ planner: () => plan, archivist: noArchive });
    await say(m, "Sparo al guardiano");
    await drainJobs(stub);
    let d = await log(m);
    // Two rounds in the gun: no three shots.
    expect(d.messages.filter((x: { role: string }) => x.role === "master").at(-1).meta.roll_requests[0].modes).toEqual(["singolo", "mira", "due_colpi"]);
    expect((await call("POST", `/matches/${m}/attack-mode`, { mode: "tre_colpi" }, as(KEY_A))).status).toBe(400);
    await runInDurableObject(stub, async (i: MatchDO) => {
      i.rng = scriptedRng([9, 9, 9, 9, 9, 9]); // two misses (88)
    });
    plan = { ...PLAN, richieste_tiro: [], azioni_nemici: [wait] };
    const shot = await call("POST", `/matches/${m}/attack-mode`, { mode: "due_colpi" }, as(KEY_A));
    expect(shot.status).toBe(202);
    if (shot.data.messages[0].roll.status === "pending") await call("POST", `/matches/${m}/rolls/${shot.data.messages[0].roll.id}`, { choice: "accept" }, as(KEY_A));
    await drainJobs(stub);
    d = await log(m);
    expect(d.messages.map((x: { content: string }) => x.content)).toContain("Ada Ferri ha sparato l'ultimo colpo (derringer: 0/2).");
    expect(d.combat.order.find((x: { nome: string }) => x.nome === "Ada Ferri").colpi).toBe("0/2");
    // Bruno waits; round 2: Ada pulls the trigger on an empty gun, then reloads in round 3.
    await say(m, "Aspetto", KEY_B);
    await drainJobs(stub);
    plan = { ...PLAN, richieste_tiro: [], azioni_nemici: [wait], attacchi: [shoot] };
    await say(m, "Sparo ancora al guardiano");
    await drainJobs(stub);
    d = await log(m);
    expect(d.messages.filter((x: { role: string }) => x.role === "master").at(-1).meta.roll_requests).toBeUndefined();
    expect(d.messages.map((x: { content: string }) => x.content)).toContain("L'arma di Ada Ferri è scarica (derringer: 0/2): deve ricaricare.");
    plan = { ...PLAN, richieste_tiro: [], azioni_nemici: [wait] };
    await say(m, "Aspetto", KEY_B);
    await drainJobs(stub);
    plan = { ...PLAN, richieste_tiro: [], azioni_nemici: [wait], ricariche: ["Ada Ferri"] };
    await say(m, "Ricarico la derringer");
    await drainJobs(stub);
    expect((await call("GET", `/admin/matches/${m}/memory`)).data.world["munizioni.ada_ferri"]).toMatchObject({ colpi: 2, capienza: 2 });
  });

  it("full auto: declared bullets in volleys over two targets, penalty dice, wasted rounds; an enemy's volleys on a PC (p. 113)", async () => {
    const { m, stub } = await setup("always");
    const noArchive = { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] };
    const wait = [{ chi: "Il guardiano", cosa: "si ripara" }, { chi: "Il cane", cosa: "ringhia" }];
    const shoot = { attaccante: "Ada Ferri", bersaglio: "Il guardiano", arma: "Thompson", tipo: "fuoco", danno: "1d10+2", automatica: true, caricatore: 20 };
    let plan: Record<string, unknown> = { ...PLAN, richieste_tiro: [], nemici: [{ nome: "Il guardiano", pf_max: 30, des: 10 }, { nome: "Il cane", pf_max: 30, des: 5 }], azioni_nemici: wait, attacchi: [shoot] };
    mockLlm({ planner: () => plan, archivist: noArchive });
    await say(m, "Apro il fuoco col Thompson");
    await drainJobs(stub);
    let d = await log(m);
    const req = d.messages.filter((x: { role: string }) => x.role === "master").at(-1).meta.roll_requests[0];
    expect(req.modes).toEqual(["singolo", "mira", "due_colpi", "tre_colpi", "raffica_breve", "raffica"]);
    // No Submachine Gun on Ada's sheet nor a catalog: her Handgun 40 stays, volleys of 4.
    expect(req.fire).toMatchObject({ volley: 4, colpi: 20, bersaglio: "Il guardiano", bersagli: ["Il guardiano", "Il cane"], metri: 3 });
    expect((await call("POST", `/matches/${m}/attack-mode`, { mode: "raffica", bersagli: [{ bersaglio: "Il guardiano", colpi: 15 }, { bersaglio: "Il cane", colpi: 3 }] }, as(KEY_A))).status).toBe(400); // 18 + 3 wasted > 20
    expect((await call("POST", `/matches/${m}/attack-mode`, { mode: "raffica", bersagli: [{ bersaglio: "Nessuno", colpi: 3 }] }, as(KEY_A))).status).toBe(400);
    // 15 (hard on 40), then the second volley with a penalty die: 15 and 15; damage 1d10+2 with 4 each.
    await runInDurableObject(stub, async (i: MatchDO) => {
      i.rng = scriptedRng([6, 2, 4, 6, 2, 2, 4]);
    });
    plan = { ...PLAN, richieste_tiro: [], azioni_nemici: wait };
    const shot = await call("POST", `/matches/${m}/attack-mode`, { mode: "raffica", bersagli: [{ bersaglio: "Il guardiano", colpi: 3 }, { bersaglio: "Il cane", colpi: 3 }] }, as(KEY_A));
    expect(shot.status).toBe(202);
    if (shot.data.messages[0].roll.status === "pending") await call("POST", `/matches/${m}/rolls/${shot.data.messages[0].roll.id}`, { choice: "accept" }, as(KEY_A));
    await drainJobs(stub);
    d = await log(m);
    const lines = d.messages.map((x: { content: string }) => x.content);
    expect(lines).toContain("Ada Ferri spara 6 colpi in 2 raffiche (3 a Il guardiano, 3 a Il cane); 3 sprecati spostando il fuoco.");
    expect(lines.some((l: string) => l.startsWith("Raffica 2 di Ada Ferri su Il cane (Firearms (Handgun) 40, 1 dado penalità): 15,"))).toBe(true);
    expect(lines.filter((l: string) => /^Raffica \d di Ada Ferri su .*: 3 proiettili, 1 a segno\.$/.test(l))).toHaveLength(2);
    const world = (await call("GET", `/admin/matches/${m}/memory`)).data.world;
    expect(world["munizioni.ada_ferri"]).toMatchObject({ colpi: 11 });
    expect(world["nemici.il_guardiano"].pf).toBe(24);
    expect(world["nemici.il_cane"].pf).toBe(24);

    // Bruno's turn; then the guardian sprays Ada: 12 bullets, volleys of 5 (skill 50): 5, 5, 2.
    plan = { ...PLAN, richieste_tiro: [], azioni_nemici: wait, attacchi: [{ attaccante: "Il guardiano", bersaglio: "Ada Ferri", arma: "mitra", tipo: "fuoco", danno: "1d10", automatica: true, colpi: 12, valore: 50 }] };
    await say(m, "Aspetto", KEY_B);
    await drainJobs(stub);
    d = await log(m);
    const master = d.messages.filter((x: { role: string }) => x.role === "master").at(-1);
    const rr = master.meta.reaction_requests[0];
    expect(rr).toMatchObject({ volleys: [5, 5, 2], volley_offset: 0 });
    // Ada stays exposed: 05 (extreme on 50: all 5, 2 impaling), then 95/95 (miss), then 05, 05, 05 (two penalty dice, extreme: 2, 1 impaling).
    await runInDurableObject(stub, async (i: MatchDO) => {
      i.rng = scriptedRng([6, 1, 6, 10, 10, 6, 1, 1, 1, ...Array(40).fill(1)]);
    });
    plan = { ...PLAN, richieste_tiro: [], azioni_nemici: wait };
    expect((await call("POST", `/matches/${m}/messages/${master.id}/reaction`, { index: 0, choice: "none" }, as(KEY_A))).status).toBe(202);
    d = await log(m);
    const react = d.messages.map((x: { content: string }) => x.content).find((l: string) => l.includes("Raffiche:"));
    expect(react).toContain("Raffica 1 (5 colpi): 5 a segno, 2 perforanti; Raffica 2 (5 colpi): 95, fallimento; Raffica 3 (2 colpi): 5, successo estremo → 2 a segno, 1 perforante. In tutto 7 proiettili a segno, 3 perforanti.");
    // The damage comes with the Master's turn after the reaction: 7 bullets on Ada.
    await drainJobs(stub);
    const hits = (await log(m)).messages.map((x: { content: string }) => x.content).filter((l: string) => l.startsWith("Danno di Il guardiano a Ada Ferri (mitra, proiettile"));
    expect(hits).toHaveLength(7);
  });

  it("dying: a CON roll every round, First Aid stabilizes (rulebook p. 120; Riccardo, 20/12/2026)", async () => {
    const { m, ada, stub } = await setup("always");
    const noArchive = { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] };
    // A major wound (10 of 11), then the last point: Ada is dying.
    const blows = [-10, -1].map((v) => ({ chi: "Ada Ferri", campo: "derivati.hp", op: "delta", valore: v, condizione: "sempre", motivo: "crollo" }));
    let plan: Record<string, unknown> = { ...PLAN, richieste_tiro: [], nemici: [{ nome: "Il guardiano", pf_max: 12, des: 10 }], combattimento: { azione: "inizia", combattenti: [] }, effetti: blows };
    mockLlm({ planner: () => plan, archivist: noArchive });
    await say(m, "Resto ferma sotto la trave");
    await drainJobs(stub);
    let d = await log(m);
    expect(d.messages.map((x: { content: string }) => x.content).some((l: string) => l.includes("sta morendo"))).toBe(true);
    expect(d.combat.order.find((x: { nome: string }) => x.nome === "Ada Ferri").stato).toBe("morente");
    // Bruno's turn ends the round: the guardian acts, then the round's end, Ada's CON roll (20 on 60).
    await runInDurableObject(stub, async (i: MatchDO) => {
      i.rng = scriptedRng([1, 3]);
    });
    plan = { ...PLAN, richieste_tiro: [], azioni_nemici: [{ chi: "Il guardiano", cosa: "ringhia" }] };
    await say(m, "Corro da Ada", KEY_B);
    await drainJobs(stub);
    d = await log(m);
    expect(d.messages.map((x: { content: string }) => x.content).some((l: string) => /^Ada Ferri sta morendo: prova di CON 60: 20, .*Resiste ancora un round\.$/.test(l))).toBe(true);
    // Round 2, Bruno: First Aid on Ada (20 on 50).
    plan = { ...PLAN, richieste_tiro: [], azioni_nemici: [{ chi: "Il guardiano", cosa: "ringhia" }], cure: [{ chi: "Bruno Neri", paziente: "Ada Ferri", abilita: "First Aid" }] };
    await say(m, "Le presto il pronto soccorso", KEY_B);
    await drainJobs(stub);
    d = await log(m);
    expect(d.messages.filter((x: { role: string }) => x.role === "master").at(-1).meta.roll_requests).toEqual([expect.objectContaining({ character_name: "Bruno Neri", args: "First Aid" })]);
    await runInDurableObject(stub, async (i: MatchDO) => {
      i.rng = scriptedRng([1, 3]);
    });
    plan = { ...PLAN, richieste_tiro: [] };
    const r = await say(m, "/roll First Aid", KEY_B);
    expect(r.status).toBe(201);
    if (r.data.messages[0].roll.status === "pending") await call("POST", `/matches/${m}/rolls/${r.data.messages[0].roll.id}`, { choice: "accept" }, as(KEY_B));
    await drainJobs(stub);
    d = await log(m);
    expect(d.messages.map((x: { content: string }) => x.content)).toContain("Bruno Neri stabilizza Ada Ferri con il Pronto Soccorso: 1 PF temporaneo. È ancora privo di sensi e serve la Medicina.");
    expect((await call("GET", `/matches/${m}/characters/${ada}`, undefined, as(KEY_A))).data.state["derivati.hp"]).toBe(1);
    expect((await call("GET", `/admin/matches/${m}/memory`)).data.world[`condizioni.${ada}`]).toMatchObject({ stato: "stabilizzato" });
  });

  it("outside a fight: First Aid asked as a plain roll, without `cure`, still stabilizes the dying", async () => {
    const { m, ada, stub } = await setup("always");
    const noArchive = { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] };
    const blows = [-10, -1].map((v) => ({ chi: "Ada Ferri", campo: "derivati.hp", op: "delta", valore: v, condizione: "sempre", motivo: "crollo" }));
    let plan: Record<string, unknown> = { ...PLAN, richieste_tiro: [], effetti: blows };
    mockLlm({ planner: () => plan, archivist: noArchive });
    await say(m, "Resto ferma sotto la trave");
    await drainJobs(stub);
    const world = async () => (await call("GET", `/admin/matches/${m}/memory`)).data.world;
    expect((await world())[`condizioni.${ada}`]).toMatchObject({ stato: "morente" });
    plan = { ...PLAN, richieste_tiro: [{ chi: "Bruno Neri", prova: "First Aid", scopo: "per fermare il sangue di Ada", se_riesce: "Ada è stabile", se_fallisce: "Il sangue non si ferma" }] };
    await say(m, "Mi inginocchio accanto ad Ada e le fascio la ferita", KEY_B);
    await drainJobs(stub);
    expect((await log(m)).messages.filter((x: { role: string }) => x.role === "master").at(-1).meta.roll_requests).toEqual([expect.objectContaining({ character_name: "Bruno Neri", args: "First Aid" })]);
    await runInDurableObject(stub, async (i: MatchDO) => {
      i.rng = scriptedRng([1, 3]);
    });
    plan = { ...PLAN, richieste_tiro: [] };
    const r = await say(m, "/roll First Aid", KEY_B);
    if (r.data.messages[0].roll.status === "pending") await call("POST", `/matches/${m}/rolls/${r.data.messages[0].roll.id}`, { choice: "accept" }, as(KEY_B));
    await drainJobs(stub);
    expect((await log(m)).messages.map((x: { content: string }) => x.content)).toContain("Bruno Neri stabilizza Ada Ferri con il Pronto Soccorso: 1 PF temporaneo. È ancora privo di sensi e serve la Medicina.");
    expect((await call("GET", `/matches/${m}/characters/${ada}`, undefined, as(KEY_A))).data.state["derivati.hp"]).toBe(1);
    expect((await world())[`condizioni.${ada}`]).toMatchObject({ stato: "stabilizzato" });
  });

  it("outside a fight: DEX or Luck asked to stop the bleeding of the dying becomes First Aid; other rolls stay", async () => {
    const { m, ada, stub } = await setup("always");
    const hurt = (v: number) => ({ chi: "Ada Ferri", campo: "derivati.hp", op: "delta", valore: v, condizione: "sempre", motivo: "crollo" });
    const asks = (prova: string, scopo: string) => ({ ...PLAN, richieste_tiro: [{ chi: "Bruno Neri", prova, scopo, se_riesce: "Ada respira meglio", se_fallisce: "Ada peggiora" }] });
    const quiet = { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] };
    let plan: Record<string, unknown> = { ...PLAN, richieste_tiro: [], effetti: [hurt(-10)] };
    mockLlm({ planner: () => plan, archivist: quiet });
    const world = async () => (await call("GET", `/admin/matches/${m}/memory`)).data.world;
    const asked = async () => (await log(m)).messages.filter((x: { role: string }) => x.role === "master").at(-1).meta.roll_requests.filter((x: { character_name: string }) => x.character_name === "Bruno Neri").map((x: { args: string }) => x.args);
    await say(m, "Resto ferma sotto la trave");
    await drainJobs(stub);
    // Wounded, not dying: the Master's check stays.
    plan = asks("DEX", "per fasciare la ferita di Ada");
    await say(m, "Fascio la ferita di Ada", KEY_B);
    await drainJobs(stub);
    expect(await asked()).toEqual(["DEX"]);
    plan = { ...PLAN, richieste_tiro: [], effetti: [hurt(-1)] };
    await say(m, "Non mi muovo");
    await drainJobs(stub);
    expect((await world())[`condizioni.${ada}`]).toMatchObject({ stato: "morente" });
    plan = asks("DEX", "per raggiungere Ada tra le macerie");
    await say(m, "Corro da Ada", KEY_B);
    await drainJobs(stub);
    expect(await asked()).toEqual(["DEX"]);
    plan = asks("Fortuna difficile", "per fermare l'emorragia di Ada con quello che hai addosso");
    await say(m, "Le premo la giacca sul fianco", KEY_B);
    await drainJobs(stub);
    expect(await asked()).toEqual(["First Aid difficile"]);
    await runInDurableObject(stub, async (i: MatchDO) => { i.rng = scriptedRng([1, 3]); });
    plan = { ...PLAN, richieste_tiro: [] };
    const r = await say(m, "/roll First Aid difficile", KEY_B);
    if (r.data.messages[0].roll.status === "pending") await call("POST", `/matches/${m}/rolls/${r.data.messages[0].roll.id}`, { choice: "accept" }, as(KEY_B));
    await drainJobs(stub);
    expect((await world())[`condizioni.${ada}`]).toMatchObject({ stato: "stabilizzato" });
  });

  it("outside a fight: a party NPC's First Aid check without `cure` heals once, and in doubt nobody", async () => {
    const { m, ada, bruno, stub } = await setup("always");
    await call("POST", `/matches/${m}/seats/${bruno}/release`, undefined, as(KEY_B));
    await call("PUT", `/admin/matches/${m}/party/${bruno}`);
    const blows = [-10, -1].map((v) => ({ chi: "Ada Ferri", campo: "derivati.hp", op: "delta", valore: v, condizione: "sempre", motivo: "crollo" }));
    let plan: Record<string, unknown> = { ...PLAN, richieste_tiro: [], effetti: blows };
    mockLlm({ planner: () => plan, archivist: { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] } });
    await say(m, "Resto ferma sotto la trave");
    await drainJobs(stub);
    const aid = (fa: string) => ({
      ...PLAN, richieste_tiro: [], prove_png: [{ id: "n1", chi: "Bruno Neri", prova: "First Aid" }],
      iniziative: [{ chi: "Bruno Neri", ruolo: "aiuta", fa, cosa_cambia: "il sangue si ferma", prova: "n1", se_fallisce: "non basta" }],
      effetti: [{ chi: "Ada Ferri", campo: "derivati.hp", op: "delta", valore: 1, condizione: "successo:n1", motivo: "bende" }],
    });
    const hp = async () => (await call("GET", `/matches/${m}/characters/${ada}`, undefined, as(KEY_A))).data.state["derivati.hp"];
    const cond = async () => (await call("GET", `/admin/matches/${m}/memory`)).data.world[`condizioni.${ada}`]?.stato;
    expect(await cond()).toBe("morente");
    // He treats himself: Ada is not his patient.
    await runInDurableObject(stub, async (i: MatchDO) => { i.rng = scriptedRng([1, 3]); });
    plan = { ...aid("si siede a fasciarsi il braccio"), effetti: [] };
    await say(m, "Non riesco a muovermi");
    await drainJobs(stub);
    expect(await cond()).toBe("morente");
    await runInDurableObject(stub, async (i: MatchDO) => { i.rng = scriptedRng([1, 3]); });
    plan = aid("preme le bende sulla ferita di Ada");
    await say(m, "Stringo i denti");
    await drainJobs(stub);
    expect(await cond()).toBe("stabilizzato");
    expect(await hp()).toBe(1);
  });

  it("a chase (rulebook chapter 7): speed rolls, cut to two locations, DEX turns, moves, the escape", async () => {
    const { m, stub } = await setup("always");
    const quiet = { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] };
    const start = {
      azione: "inizia",
      partecipanti: [{ nome: "Ada Ferri", ruolo: "fugge" }, { nome: "Bruno Neri", ruolo: "fugge" }, { nome: "Il guardiano", ruolo: "insegue", des: 10, mov: 9 }],
      luoghi: [{ nome: "la scala" }, { nome: "il ballatoio", ostacolo: { tipo: "pericolo", descrizione: "gradini marci", prova: "Dodge" } }, { nome: "la porta" }, { nome: "il molo" }],
    };
    // The pursuer is declared among the enemies too: no fight starts from that (live test, 20/12/2026).
    let plan: Record<string, unknown> = { ...PLAN, richieste_tiro: [], inseguimento: start, nemici: [{ nome: "Il guardiano", pf_max: 12, des: 10 }] };
    mockLlm({ planner: () => plan, archivist: quiet });
    await runInDurableObject(stub, async (i: MatchDO) => {
      i.rng = scriptedRng([1, 4]); // the keeper's speed roll: 30 on CON 50, a regular success → MOV 9
    });
    await say(m, "Scappiamo giù per la scala!");
    await drainJobs(stub);
    let d = await log(m);
    let lines = d.messages.map((x: { content: string }) => x.content);
    expect(lines.some((l: string) => l.startsWith("Inizia l'inseguimento."))).toBe(true);
    expect(lines).toContain("Tiro di velocità di Il guardiano (COS 50): 30, successo normale → MOV 9.");
    expect(d.messages.filter((x: { role: string }) => x.role === "master").at(-1).meta.roll_requests.map((r: { args: string }) => r.args)).toEqual(["Costituzione", "Costituzione"]);
    expect(d.chase).toMatchObject({ phase: "velocita" });
    expect(d.combat).toBeNull();
    // Both fail CON (90): MOV 7, slower than the keeper → the chase is played.
    plan = { ...PLAN, richieste_tiro: [] };
    for (const key of [KEY_A, KEY_B]) {
      await runInDurableObject(stub, async (i: MatchDO) => {
        i.rng = scriptedRng([1, 10]);
      });
      const r = await say(m, "/roll Costituzione", key);
      if (r.data.messages[0].roll?.status === "pending") await call("POST", `/matches/${m}/rolls/${r.data.messages[0].roll.id}`, { choice: "accept" }, as(key));
      await drainJobs(stub);
    }
    d = await log(m);
    lines = d.messages.map((x: { content: string }) => x.content);
    expect(lines.some((l: string) => l.startsWith("L'inseguimento si gioca: gli inseguitori sono a due luoghi di distanza."))).toBe(true);
    expect(d.chase).toMatchObject({ phase: "in_corso", waiting: "Ada Ferri" });
    expect(d.chase.order.map((p: { nome: string; posizione: number; azioni: number }) => [p.nome, p.posizione, p.azioni])).toEqual([["Ada Ferri", 2, 1], ["Bruno Neri", 2, 1], ["Il guardiano", 0, 3]]);
    // Not Bruno's turn.
    expect((await say(m, "Corro anch'io", KEY_B)).data.message).toMatch(/tocca a Ada Ferri/);
    // Ada and Bruno one location each; the keeper, after them, three.
    plan = { ...PLAN, richieste_tiro: [], movimenti: [{ chi: "Ada Ferri", luoghi: 1 }] };
    await say(m, "Corro verso il molo");
    await drainJobs(stub);
    plan = { ...PLAN, richieste_tiro: [], movimenti: [{ chi: "Bruno Neri", luoghi: 1 }, { chi: "Il guardiano", luoghi: 5 }] };
    await say(m, "Le corro dietro", KEY_B);
    await drainJobs(stub);
    d = await log(m);
    expect(d.chase.order.map((p: { posizione: number }) => p.posizione)).toEqual([3, 3, 3]);
    expect(d.chase).toMatchObject({ round: 2, waiting: "Ada Ferri" });
    // Past the last location: escaped; both, and the chase is over.
    plan = { ...PLAN, richieste_tiro: [], movimenti: [{ chi: "Ada Ferri", luoghi: 1 }] };
    await say(m, "Salto sulla barca");
    await drainJobs(stub);
    plan = { ...PLAN, richieste_tiro: [], movimenti: [{ chi: "Bruno Neri", luoghi: 1 }] };
    await say(m, "Salto anch'io", KEY_B);
    await drainJobs(stub);
    d = await log(m);
    lines = d.messages.map((x: { content: string }) => x.content);
    expect(lines).toContain("Fine dell'inseguimento: chi fuggiva è scappato.");
    expect(d.chase).toBeNull();
  });

  it("god mode starts a chase: every speed roll by the server, the pursuer two locations behind", async () => {
    const { m, stub } = await setup("always");
    const quiet = { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] };
    mockLlm({ master: "Il faro è buio. Cosa fate?", archivist: quiet });
    await call("POST", `/admin/matches/${m}/start`);
    await drainJobs(stub);
    mockLlm({ archivist: quiet, god: JSON.stringify({ risposta: "Inseguimento.", operazioni: [{ tipo: "inseguimento",
      fuggono: [{ nome: "Ada Ferri" }, { nome: "Bruno Neri" }], inseguono: [{ nome: "Il guardiano", mov: 9, des: 10 }],
      luoghi: [{ nome: "la scala" }, { nome: "il ballatoio" }, { nome: "la porta" }, { nome: "il molo" }] }] }) });
    await runInDurableObject(stub, async (i: MatchDO) => {
      i.rng = scriptedRng([1, 10, 1, 10, 1, 4]); // Ada 90 and Bruno 90 on CON 60: MOV 7; the keeper 30 on 50: MOV 9
    });
    await call("POST", `/admin/matches/${m}/god`, { text: "Il guardiano li insegue giù per la scala" });
    await drainJobs(stub);
    const d = await log(m);
    expect(d.chase).toMatchObject({ phase: "in_corso", waiting: "Ada Ferri" });
    expect(d.chase.order.map((p: { nome: string; posizione: number; mov: number }) => [p.nome, p.posizione, p.mov])).toEqual([["Ada Ferri", 2, 7], ["Bruno Neri", 2, 7], ["Il guardiano", 0, 9]]);
    expect(d.combat).toBeNull();
    mockLlm({ archivist: quiet, god: JSON.stringify({ risposta: "Basta.", operazioni: [{ tipo: "fine_inseguimento", motivo: "lo ha deciso l'admin" }] }) });
    await call("POST", `/admin/matches/${m}/god`, { text: "ferma l'inseguimento" });
    await drainJobs(stub);
    const e = await log(m);
    expect(e.chase).toBeNull();
    expect(e.messages.some((x: { content: string }) => x.content === "Fine dell'inseguimento: lo ha deciso l'admin.")).toBe(true);
  });

  it("a spell with a long casting time is not cast in a fight, and costs nothing", async () => {
    const { m, ada, stub } = await setup("always");
    const blind = { chi: "Ada Ferri", incantesimo: "Cause Blindness", pm: 8, san: "2d6", primo_lancio: false, tempo_lungo: true, bersaglio: "Il guardiano", danno: "", effetto: "" };
    mockLlm({ planner: { ...PLAN, richieste_tiro: [], incantesimi: [blind] }, archivist: { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] } });
    await runInDurableObject(stub, async (i: MatchDO) => {
      setWorld((i as unknown as { sql: SqlStorage }).sql, "combattimento.stato", startCombat([{ nome: "Ada Ferri", des: 60, tipo: "pg", id: ada }, { nome: "Il guardiano", des: 10, tipo: "nemico" }]), null, "admin");
    });
    await say(m, "Lancio Cause Blindness sul guardiano");
    await drainJobs(stub);
    const lines = (await log(m)).messages.map((x: { content: string }) => x.content);
    expect(lines).toContain("Ada Ferri non può lanciare Cause Blindness durante lo scontro: il tempo di lancio è più lungo di un round. Nessun costo pagato.");
    expect(lines.some((l: string) => /^Ada Ferri: SAN/.test(l))).toBe(false);
    expect((await call("GET", `/admin/matches/${m}/memory`)).data.world[`punti_magia.${ada}`]).toBeUndefined();
  });

  it("a spell with a percentage chance (Call Deity: the magic points spent) is rolled by the server", async () => {
    const { m, stub } = await setup("always");
    const call8 = { chi: "Ada Ferri", incantesimo: "Call Hastur", pm: 8, san: "1d10", primo_lancio: false, probabilita: 8, bersaglio: "", danno: "", effetto: "Hastur risponde" };
    mockLlm({ planner: { ...PLAN, richieste_tiro: [], incantesimi: [call8] }, archivist: { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] } });
    await runInDurableObject(stub, async (i: MatchDO) => {
      i.rng = scriptedRng([3, 60]); // Sanity 1d10 = 3; then 1d100 = 60
    });
    await say(m, "Lancio Call Hastur con otto punti magia");
    await drainJobs(stub);
    const lines = (await log(m)).messages.map((x: { content: string }) => x.content);
    expect(lines).toContain("Probabilità di Call Hastur 8%: 1d100 → 60, non funziona.");
    expect(lines.some((l: string) => l.startsWith("Ada Ferri lancia Call Hastur"))).toBe(false);
  });

  it("a spell: the costs are paid, a first casting asks Hard POW, then it hits (rulebook pp. 176-178)", async () => {
    const { m, ada, stub } = await setup("always");
    const noArchive = { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [{ chi: "Ada Ferri", campo: "derivati.san", op: "delta", valore: -3, motivo: "incantesimo" }], proposte_scheda: [] };
    const spell = { chi: "Ada Ferri", incantesimo: "Fiamma nera", pm: 4, san: "1d4", primo_lancio: true, bersaglio: "Il guardiano", danno: "1d6" };
    let plan: Record<string, unknown> = { ...PLAN, richieste_tiro: [], nemici: [{ nome: "Il guardiano", pf_max: 12, des: 10 }], combattimento: { azione: "inizia", combattenti: [] }, incantesimi: [spell] };
    mockLlm({ planner: () => plan, archivist: noArchive });
    await runInDurableObject(stub, async (i: MatchDO) => {
      i.rng = scriptedRng([2]); // the Sanity cost: 1d4 = 2
    });
    await say(m, "Recito la formula della Fiamma nera contro il guardiano");
    await drainJobs(stub);
    let d = await log(m);
    expect(d.messages.filter((x: { role: string }) => x.role === "master").at(-1).meta.roll_requests).toEqual([expect.objectContaining({ character_name: "Ada Ferri", args: "POW difficile" })]);
    let world = (await call("GET", `/admin/matches/${m}/memory`)).data.world;
    expect(world[`punti_magia.${ada}`]).toBe(9); // a fifth of POW 65 = 13, less 4
    // Sanity: 2 from the spell, and the archivist's -3 for the same thing is not applied again.
    expect((await call("GET", `/matches/${m}/characters/${ada}`, undefined, as(KEY_A))).data.state["derivati.san"]).toBe(63);
    // POW 20, a hard success on 65; the flame 1d6 = 5.
    await runInDurableObject(stub, async (i: MatchDO) => {
      i.rng = scriptedRng([1, 3, 5]);
    });
    plan = { ...PLAN, richieste_tiro: [] };
    const r = await say(m, "/roll POW difficile");
    expect(r.status).toBe(201);
    if (r.data.messages[0].roll.status === "pending") await call("POST", `/matches/${m}/rolls/${r.data.messages[0].roll.id}`, { choice: "accept" }, as(KEY_A));
    await drainJobs(stub);
    d = await log(m);
    expect(d.messages.map((x: { content: string }) => x.content)).toContain("Ada Ferri lancia Fiamma nera.");
    world = (await call("GET", `/admin/matches/${m}/memory`)).data.world;
    expect(world["nemici.il_guardiano"]).toMatchObject({ pf: 7 });
    expect(world[`incantesimi_noti.${ada}`]).toEqual(["fiamma nera"]);
  });

  it("a torch sets an enemy on fire: it burns every round until put out (rulebook p. 123; Riccardo, 20/12/2026)", async () => {
    const { m, stub } = await setup("always");
    const noArchive = { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] };
    const growl = { chi: "Il guardiano", cosa: "ringhia" };
    let plan: Record<string, unknown> = {
      ...PLAN, richieste_tiro: [], combattimento: { azione: "inizia", combattenti: [] }, azioni_nemici: [growl],
      nemici: [{ nome: "Il guardiano", pf_max: 30, des: 300, speciali: [{ contro: "fuoco", effetto: "doppio" }] }],
      attacchi: [{ attaccante: "Ada Ferri", bersaglio: "Il guardiano", arma: "torcia accesa", abilita: "Fighting (Brawl)", danno: "1d6", incendia: "1d6", difesa: { scelta: "nessuna" } }],
    };
    mockLlm({ planner: () => plan, archivist: noArchive });
    await say(m, "Gli spingo la torcia in faccia");
    await drainJobs(stub);
    await runInDurableObject(stub, async (i: MatchDO) => {
      i.rng = scriptedRng([1, 3, 3]); // Brawl 20 on 25; the torch 1d6 = 3, doubled by the weakness
    });
    plan = { ...PLAN, richieste_tiro: [], azioni_nemici: [growl] };
    const r = await say(m, "/roll Fighting (Brawl)");
    if (r.data.messages[0].roll.status === "pending") await call("POST", `/matches/${m}/rolls/${r.data.messages[0].roll.id}`, { choice: "accept" }, as(KEY_A));
    await drainJobs(stub);
    let lines = (await log(m)).messages.map((x: { content: string }) => x.content);
    expect(lines).toContain("Il guardiano prende fuoco (torcia accesa): 1d6 a ogni round finché le fiamme non si spengono.");
    let world = (await call("GET", `/admin/matches/${m}/memory`)).data.world;
    expect(world["nemici.il_guardiano"]).toMatchObject({ pf: 24 });
    // Bruno waits: the round ends and the fire burns, 1d6 = 2, doubled.
    await runInDurableObject(stub, async (i: MatchDO) => {
      i.rng = scriptedRng([2]);
    });
    await say(m, "Aspetto", KEY_B);
    await drainJobs(stub);
    world = (await call("GET", `/admin/matches/${m}/memory`)).data.world;
    expect(world["nemici.il_guardiano"]).toMatchObject({ pf: 20 });
    // The guardian rolls on the ground: no more fire.
    plan = { ...PLAN, richieste_tiro: [], azioni_nemici: [{ chi: "Il guardiano", cosa: "si rotola a terra" }], spegne: ["Il guardiano"] };
    await say(m, "Lo guardo");
    await drainJobs(stub);
    lines = (await log(m)).messages.map((x: { content: string }) => x.content);
    expect(lines).toContain("Le fiamme su Il guardiano si spengono.");
    expect((await call("GET", `/admin/matches/${m}/memory`)).data.world["in_fiamme.il_guardiano"]).toBeUndefined();
  });

  it("ends the fight when nobody of the party can act (Riccardo, 20/12/2026)", async () => {
    const { m, stub } = await setup("always");
    const noArchive = { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] };
    const blow = (chi: string) => [-6, -5].map((v) => ({ chi, campo: "derivati.hp", op: "delta", valore: v, condizione: "sempre", motivo: "esplosione" }));
    let plan: Record<string, unknown> = { ...PLAN, richieste_tiro: [], nemici: [{ nome: "Il guardiano", pf_max: 12, des: 10 }], combattimento: { azione: "inizia", combattenti: [] }, effetti: blow("Ada Ferri") };
    mockLlm({ planner: () => plan, archivist: noArchive });
    await say(m, "Resto ferma dietro la porta");
    await drainJobs(stub);
    let d = await log(m);
    expect(d.combat).not.toBeNull(); // Ada is down, Bruno still stands
    expect(d.combat.waiting).toBe("Bruno Neri");
    plan = { ...PLAN, richieste_tiro: [], azioni_nemici: [{ chi: "Il guardiano", cosa: "ride" }], effetti: blow("Bruno Neri") };
    await say(m, "Corro verso Ada", KEY_B);
    await drainJobs(stub);
    d = await log(m);
    expect(d.combat).toBeNull();
    expect(d.messages.map((x: { content: string }) => x.content)).toContain("Fine del combattimento: tutto il party è fuori combattimento.");
  });

  it("rolls to hit and the damage: the PC's attack, an enemy's attack and the HP taken off (Riccardo, 20/12/2026)", async () => {
    const { m, stub } = await setup("always");
    const noArchive = { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] };
    let plan: Record<string, unknown> = {
      ...PLAN, richieste_tiro: [],
      nemici: [{ nome: "Il guardiano", pf_max: 12, des: 300 }],
      attacchi: [{ attaccante: "Ada Ferri", bersaglio: "Il guardiano", arma: "pugnale", abilita: "Fighting (Brawl)", danno: "1d4" }],
    };
    mockLlm({ planner: () => plan, archivist: noArchive });
    await say(m, "Attacco il guardiano con il pugnale");
    await drainJobs(stub);
    let d = await log(m);
    // The server asked the to-hit roll even though the planner wrote no richieste_tiro.
    const asked = d.messages.filter((x: { role: string }) => x.role === "master").at(-1).meta.roll_requests;
    expect(asked).toEqual([expect.objectContaining({ character_name: "Ada Ferri", args: "Fighting (Brawl)" })]);
    expect(d.combat.waiting).toBe("Ada Ferri"); // her action waits for the roll
    // A hit (20 against 25), the guardian's dodge fails (90 against 30): the damage is rolled by the
    // server and taken off the enemy.
    await runInDurableObject(stub, async (i: MatchDO) => {
      i.rng = scriptedRng([1, 3, 1, 10, 3]);
    });
    plan = {
      ...PLAN, richieste_tiro: [],
      attacchi: [{ attaccante: "Il guardiano", bersaglio: "Ada Ferri", arma: "coltello", valore: 50, danno: "1d6" }], // out of turn
      // The planner also writes the blow the server already rolled: it must not count twice.
      effetti: [{ chi: "Il guardiano", campo: "pf", op: "delta", valore: "-1d3-1d4", condizione: "sempre", motivo: "pugnale di Ada" }],
    };
    const rolled = await say(m, "/roll Fighting (Brawl)");
    expect(rolled.status).toBe(201);
    // In combat a success may spend Luck for a better level: the player accepts the result.
    if (rolled.data.messages[0].roll.status === "pending") {
      expect((await call("POST", `/matches/${m}/rolls/${rolled.data.messages[0].roll.id}`, { choice: "accept" }, as(KEY_A))).status).toBeLessThan(300);
    }
    await drainJobs(stub);
    d = await log(m);
    let lines = d.messages.map((x: { content: string }) => x.content);
    expect(lines).toContain("Il guardiano schiva: 90 (fallimento) contro 20 (successo normale) di Ada Ferri → Ada Ferri va a segno.");
    expect(lines).toContain("Danno di Ada Ferri a Il guardiano (pugnale): 1d4 (3) = 3");
    expect(lines).toContain("Il guardiano: ferito (colpo di Ada Ferri)");
    expect(d.combat.order.find((x: { nome: string }) => x.nome === "Il guardiano")).toMatchObject({ pf: null, vita: 80 });
    // The guardian is not next: after Ada comes Bruno, and its attack in this turn is dropped.
    expect(d.messages.filter((x: { role: string }) => x.role === "master").at(-1).meta.reaction_requests).toBeUndefined();
    expect(d.combat.waiting).toBe("Bruno Neri");
    // Bruno acts; then round 2 opens with the guardian, who strikes Ada: Ada's dodge fails, the attack hits.
    plan = { ...PLAN, richieste_tiro: [], attacchi: [{ attaccante: "Il guardiano", bersaglio: "Ada Ferri", arma: "coltello", valore: 50, danno: "1d6" }] };
    await say(m, "Tengo d'occhio la porta", KEY_B);
    await drainJobs(stub);
    d = await log(m);
    const master = d.messages.filter((x: { role: string }) => x.role === "master").at(-1);
    expect(master.meta.reaction_requests[0]).toMatchObject({ character_name: "Ada Ferri", attacker: "Il guardiano", damage: "1d6", weapon_name: "coltello" });
    await runInDurableObject(stub, async (i: MatchDO) => {
      i.rng = scriptedRng([1, 10, 1, 3, 4]); // Dodge 90 against 35 fails; the attack 20 against 50 hits; 1d6 = 4
    });
    plan = { ...PLAN, richieste_tiro: [] };
    const reacted = await call("POST", `/matches/${m}/messages/${master.id}/reaction`, { index: 0, choice: "dodge" }, as(KEY_A));
    expect(reacted.status).toBe(202);
    await drainJobs(stub);
    lines = (await log(m)).messages.map((x: { content: string }) => x.content);
    expect(lines).toContain("Danno di Il guardiano a Ada Ferri (coltello): 1d6 (4) = 4");
    expect(lines.some((l: string) => l.startsWith("Ada Ferri:") && l.includes("11 → 7"))).toBe(true);
  });
});

describe("people by name, never by id (Riccardo, 29/12/2026)", () => {
  const quiet = { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] };
  const hpOf = async (stub: DurableObjectStub, id: string) => (await dump(stub)).state.find((x: any) => x.character_id === id && x.key === "derivati.hp")?.value_json;
  const hurt = (chi: string) => ({ chi, campo: "derivati.hp", op: "delta", valore: -1, motivo: "prova" });

  it("the archivist: right by any way of the name or an old id, nothing for a wrong one", async () => {
    const { m, ada, stub } = await setup();
    const wrong = ada.slice(0, -1) + (ada.endsWith("A") ? "B" : "A");
    let ops: object[] = [];
    let relazioni: object[] = [];
    mockLlm({ archivist: () => ({ ...quiet, operazioni_personaggio: ops, relazioni }) });
    await say(m, "Entro nel faro");
    await drainJobs(stub);
    const start = Number(await hpOf(stub, ada));
    ops = [hurt("Ada"), hurt("Ada Ferri"), hurt("Dottoressa Ferri"), hurt(ada)];
    await say(m, "Salgo");
    await drainJobs(stub);
    expect(Number(await hpOf(stub, ada))).toBe(start - 4);
    ops = [hurt(wrong), hurt("Carla Ferri"), hurt("Moglie di Ada Ferri")];
    const edge = { verso: "Ada Ferri", livello: "freddo", impressione: "Non si fida di lei, dopo quello che ha visto.", episodio: "L'ha vista forzare la porta." };
    relazioni = [{ da: wrong, ...edge }, { da: "Carla Ferri", ...edge }];
    await say(m, "Guardo dalla finestra");
    await drainJobs(stub);
    expect(Number(await hpOf(stub, ada))).toBe(start - 4);
    const mem = (await call("GET", `/admin/matches/${m}/memory`)).data;
    expect(mem.relations.map((r: any) => r.from_name)).toEqual(["Carla Ferri"]);
    expect(mem.turns[0].archive_error).toContain("personaggio sconosciuto");
    expect(mem.id_leaks).toEqual([]);
  });

  it("god mode reads and writes the conditions by name, and the ids stay inside", async () => {
    const { m, ada, bruno, stub } = await setup();
    mockLlm({ archivist: quiet });
    await say(m, "Entro nel faro");
    await drainJobs(stub);
    const god = async (operazioni: object[]) => {
      const calls = mockLlm({ archivist: quiet, god: JSON.stringify({ risposta: "Fatto.", operazioni }) });
      expect((await call("POST", `/admin/matches/${m}/god`, { text: "correggi" })).status).toBe(202);
      await drainJobs(stub);
      for (const c of calls) for (const id of [ada, bruno]) expect(c.system + c.user, c.role).not.toContain(id);
      return calls;
    };
    await god([{ tipo: "mondo", chiave: "condizioni.ada_ferri", valore: { chi: "Ada Ferri", stato: "privo di sensi" } }, { tipo: "mondo", chiave: "condizioni.carla", valore: { stato: "morente" } }]);
    const world = async () => (await call("GET", `/admin/matches/${m}/memory`)).data.world;
    expect((await world())[`condizioni.${ada}`]).toMatchObject({ stato: "privo di sensi" });
    expect(Object.keys(await world()).filter((k) => k.startsWith("condizioni."))).toHaveLength(1);
    const card = (await log(m)).messages.findLast((x: any) => x.meta?.event?.kind === "god");
    expect(card.content).toContain("personaggio non trovato: carla");
    expect(card.content).not.toContain(ada);
    const calls = await god([{ tipo: "mondo", chiave: "condizioni.ada_ferri" }]);
    expect(calls.find((c) => c.role === "god")!.user).toContain('"condizioni.ada_ferri":');
    expect((await world())[`condizioni.${ada}`]).toBeUndefined();
  });

  it("an id that gets through is replaced before it leaves, and the admin can see it", async () => {
    const { m, ada, stub } = await setup();
    const calls = mockLlm({ archivist: quiet });
    await say(m, `Dico «${ada}» ad alta voce`);
    await drainJobs(stub);
    for (const c of calls) expect(c.user).not.toContain(ada);
    expect(calls.find((c) => c.role === "master" || c.role === "planner")!.user).toContain("Dico «Ada Ferri»");
    expect(takeLeaks().length).toBeGreaterThan(0);
    expect((await call("GET", `/admin/matches/${m}/memory`)).data.id_leaks.length).toBeGreaterThan(0);
  });
});

/** A match of before: everything in it is kept by name. */
const byName = (sql: SqlStorage) => {
  for (const x of ["DELETE FROM meta WHERE key = 'people_ids'", "DELETE FROM people", "DELETE FROM people_names"]) sql.exec(x);
};

describe("what moving to ids would do (match/conversion.ts)", () => {
  const all = (stub: DurableObjectStub) => runInDurableObject(stub, async (_i: unknown, s: DurableObjectState) => {
    const tables = s.storage.sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '%fts%' AND name NOT LIKE '\\_cf%' ESCAPE '\\' ORDER BY name").toArray();
    return JSON.stringify(tables.map((t) => [t.name, s.storage.sql.exec(`SELECT * FROM "${t.name}"`).toArray()]));
  });
  it("tells who is whom, what is in doubt and what would clash, and writes nothing", async () => {
    const { m, ada, bruno, stub } = await setup();
    await runInDurableObject(stub, async (_i: unknown, s: DurableObjectState) => {
      const sql = s.storage.sql;
      byName(sql);
      const put = (k: string, v: unknown) => setWorld(sql, k, v, null, "admin");
      put("scena.presenti", ["Ada", "Ferri", "Dottor Conti", "Carla Conti", "Elio Conti", "l'uomo", "Cultista 1"]);
      put(`condizioni.${bruno}`, { chi: "Bruno Neri", stato: "morente" });
      put("condizioni.x7Kp-2mQvB9a", { stato: "morente" });
      put("oggetti.ada_ferri", []);
      put("oggetti.ada", []);
      put("posizione.bruno_neri", { chi: "Bruno Neri", luogo: "molo" });
      put("combattimento.stato", { round: 1, indice: 0, ordine: [{ nome: "Ada Ferri", id: ada, des: 60, tipo: "pg" }, { nome: "Cultista 1", des: 50, tipo: "nemico" }, { nome: "Cultista 2", des: 50, tipo: "nemico" }, { nome: "Bruno Neri", des: 40, tipo: "nemico" }] });
      put("scopi", [{ name: "Orsola", kind: "persona" }, { name: "Lanterna", kind: "oggetto" }, { name: "La campana" }]);
      put("scena.luogo", "Casa di Mario Verdi");
      put("piani_png.guido_bassi", { nome: "Guido Bassi" });
      put("piani_png.guido_bassi", null);
      sql.exec("INSERT INTO world_state_history (key, old_json, new_json) VALUES ('scopi', '[{', NULL)");
      sql.exec("INSERT INTO entities (id, kind, name, aliases_json, card, visibility) VALUES ('orsola_riva', 'npc', 'Orsola Riva', '[\"la guardiana del faro\"]', '', 'party'), ('orsola', 'npc', 'Orsola', '[]', '', 'party'), ('faro', 'place', 'Il faro', '[]', '', 'party')");
      for (const [a, b] of [["Ada Ferri", "Orsola"], ["Ada", "Orsola Riva"], ["Orsola", "Orsola Riva"]]) sql.exec("INSERT INTO relations (from_key, to_key, from_name, to_name, livello, impressione) VALUES (?, ?, ?, ?, 'neutro', '')", a!.toLowerCase(), b!.toLowerCase(), a!, b!);
    });
    const before = await all(stub);
    const r = await call("GET", `/admin/matches/${m}/people`);
    expect(r.status).toBe(200);
    expect(await all(stub)).toBe(before);
    const d = r.data;
    const of = (name: string) => d.people.filter((p: any) => p.name === name);
    expect(of("Ada Ferri")).toMatchObject([{ id: ada, kind: "character", aliases: ["Ada", "Ferri"], past_only: false }]);
    // The player's Bruno, and an opponent of the same name.
    expect(of("Bruno Neri").map((p: any) => p.kind)).toEqual(["character", "npc"]);
    expect(of("Bruno Neri")[1].may_be).toEqual(["Bruno Neri"]);
    expect(of("Bruno Neri")[0].where).toMatchObject({ condizioni: 2, posizione: 1 });
    expect(of("Cultista 1")).toMatchObject([{ where: { combattimento: 1, "scena.presenti": 1 } }]);
    expect(of("Cultista 2")).toHaveLength(1);
    expect(of("Orsola Riva")).toMatchObject([{ aliases: ["Orsola", "la guardiana del faro"] }]);
    expect(of("Dottor Conti")[0].may_be.sort()).toEqual(["Carla Conti", "Elio Conti"]);
    expect(of("Guido Bassi")).toMatchObject([{ past_only: true, where: { annulla: 2 } }]);
    expect(d.people.some((p: any) => /Mario|Lanterna|campana|faro$/i.test(p.name))).toBe(false);
    expect(d.left_alone).toEqual(["La campana"]);
    expect(d.generic).toEqual([{ name: "l'uomo", where: { "scena.presenti": 1, annulla: 1 } }]);
    expect(d.lost_ids.map((x: any) => x.id)).toEqual(["x7Kp-2mQvB9a"]);
    expect(d.clashes).toEqual(expect.arrayContaining([
      { person: "Ada Ferri", group: "oggetti", slots: ["oggetti.ada", "oggetti.ada_ferri"] },
      { person: "Orsola Riva", group: "schede", slots: ["orsola", "orsola_riva"] },
      { person: "Ada Ferri", group: "relazioni", slots: ["Ada Ferri → Orsola", "Ada → Orsola Riva"] },
      { person: "Orsola Riva", group: "relazioni", slots: ["Orsola → Orsola Riva"] },
    ].map((x) => ({ ...x, slots: expect.arrayContaining(x.slots) }))));
    expect(d.clashes).toHaveLength(4);
    expect(d.unreadable).toHaveLength(1);
  });

  it("keeps descriptions apart, and knows a card by its id", async () => {
    const { m, stub } = await setup();
    await runInDurableObject(stub, async (_i: unknown, s: DurableObjectState) => {
      const sql = s.storage.sql;
      byName(sql);
      for (const n of ["Pescatore con la barba rossa sul molo", "Pescatore con la barba rossa (fratello)"]) setWorld(sql, `piani_png.${n.toLowerCase().replace(/\W+/g, "_")}`, { nome: n }, null, "admin");
      sql.exec("INSERT INTO entities (id, kind, name, aliases_json, card, visibility) VALUES ('sorvegliante_via_lunga', 'npc', 'Donna con lo scialle verde', '[]', '', 'party'), ('via_lunga', 'place', 'Via Lunga', '[]', '', 'party')");
      sql.exec("INSERT INTO facts (text, entities_json, importance, visibility, created_at) VALUES ('x', '[\"sorvegliante_via_lunga\",\"Via Lunga\",\"via_lunga\"]', 3, 'party', '')");
    });
    const d = (await call("GET", `/admin/matches/${m}/people`)).data;
    const npcs = d.people.filter((p: any) => p.kind === "npc");
    expect(npcs.map((p: any) => p.name).sort()).toEqual(["Donna con lo scialle verde", "Pescatore con la barba rossa (fratello)", "Pescatore con la barba rossa sul molo"]);
    expect(npcs.find((p: any) => p.name === "Donna con lo scialle verde")).toMatchObject({ aliases: [], where: { schede: 1, fatti: 1 } });
    expect(npcs.find((p: any) => p.name.includes("fratello")).may_be.length + npcs.find((p: any) => p.name.includes("molo")).may_be.length).toBe(1);
    expect(d.clashes).toEqual([]);
    expect(d.left_alone.sort()).toEqual(["Via Lunga", "via_lunga"]);
  });

  it("is for the admin alone", async () => {
    const { m } = await setup();
    expect((await call("GET", `/admin/matches/${m}/people`, undefined, as(KEY_A))).status).toBe(401);
  });
});

describe("the state kept by the id of each person (match/ids.ts)", () => {
  const quiet = { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] };
  const inside = <T>(stub: DurableObjectStub, f: (sql: SqlStorage, i: any) => T): Promise<T> => runInDurableObject(stub, async (i: unknown, s: DurableObjectState) => f(s.storage.sql, i)) as Promise<T>;
  const raw = (sql: SqlStorage) => Object.fromEntries(sql.exec<{ key: string; value_json: string }>("SELECT key, value_json FROM world_state").toArray().map((r) => [r.key, JSON.parse(r.value_json)]));
  const edge = (da: string, verso: string, episodio: string) => ({ da, verso, livello: "neutro", impressione: "Non sa ancora che cosa pensarne.", pensa: "", prova: "", vuole: "", diffida: "", episodio }) as const;

  it("whatever a person is called, there is one entry, read by the name they have now", async () => {
    const { ada, bruno, stub } = await setup();
    await inside(stub, (sql) => {
      const put = (k: string, v: unknown, turn: number | null = null) => setWorld(sql, k, v, turn, "archivist");
      put("scena.presenti", ["Ada", "Ferri", "Neri", "Orsola", "l'uomo", "Cultista 1"]);
      put("posizione.ada", { chi: "Ada", luogo: "molo", momento: "" });
      put("posizione.ada_ferri", { chi: "Ada Ferri", luogo: "faro", momento: "" });
      put("oggetti.ada_ferri", [{ nome: "lanterna", quantita: 1 }]);
      put("orologio", { ora: "1923-10-13T17:45", chi: { "Ada Ferri": "1923-10-13T17:45" } });
      put("intorno.faro", [{ nome: "Orsola" }, { gruppo: "gabbiani", quanti: 3 }]);
      put("piani_png.orsola", { nome: "Orsola", vuole: "tenere acceso il faro", fatto: [] });
      put("scopi", [{ name: "Orsola", kind: "persona" }, { name: "Lanterna", kind: "oggetto" }]);
      expect(raw(sql)).toEqual({
        "scena.presenti": [ada, bruno, "npc_1", "l'uomo", "Cultista 1"], [`posizione.${ada}`]: { chi: ada, luogo: "faro", momento: "" }, [`oggetti.${ada}`]: [{ nome: "lanterna", quantita: 1 }],
        orologio: { ora: "1923-10-13T17:45", chi: { [ada]: "1923-10-13T17:45" } }, "intorno.faro": [{ nome: "npc_1" }, { gruppo: "gabbiani", quanti: 3 }],
        "piani_png.npc_1": { nome: "npc_1", vuole: "tenere acceso il faro", fatto: [] }, scopi: [{ name: "npc_1", kind: "persona" }, { name: "Lanterna", kind: "oggetto" }],
      });
      expect(loadWorld(sql)).toMatchObject({ "scena.presenti": ["Ada Ferri", "Bruno Neri", "Orsola", "l'uomo", "Cultista 1"], "posizione.ada_ferri": { chi: "Ada Ferri", luogo: "faro" } });
      // She has a surname: everything written before says it, and the undo takes it back.
      put("scena.presenti", ["Ada Ferri", "Orsola Riva"], 90);
      expect(loadWorld(sql)).toMatchObject({ "piani_png.orsola_riva": { nome: "Orsola Riva" }, "intorno.faro": [{ nome: "Orsola Riva" }, {}], scopi: [{ name: "Orsola Riva" }, {}] });
      put("posizione.elio_conti", { chi: "Elio Conti", luogo: "cantina", momento: "" }, 91);
      expect(raw(sql)["posizione.npc_2"]).toBeDefined();
      undoTurnRows(sql, 91);
      undoTurnPeople(sql, 91);
      undoTurnRows(sql, 90);
      undoTurnPeople(sql, 90);
      expect(loadWorld(sql)).toMatchObject({ "piani_png.orsola": { nome: "Orsola" }, "scena.presenti": ["Ada Ferri", "Bruno Neri", "Orsola", "l'uomo", "Cultista 1"] });
      expect(Object.keys(loadWorld(sql)).some((k) => k.includes("elio"))).toBe(false);
      put("oggetti.ada_ferri", null);
      expect(raw(sql)[`oggetti.${ada}`]).toBeUndefined();
    });
  });

  it("who cannot be told is written by name, and never as somebody else", async () => {
    const { m, ada, stub } = await setup();
    await inside(stub, (sql) => {
      const put = (k: string, v: unknown) => setWorld(sql, k, v, null, "archivist");
      put("posizione.carla_conti", { chi: "Carla Conti", luogo: "molo", momento: "" });
      put("posizione.elio_conti", { chi: "Elio Conti", luogo: "faro", momento: "" });
      put("posizione.conti", { chi: "Conti", luogo: "cantina", momento: "" });
      expect(raw(sql)["posizione.conti"]).toEqual({ chi: "Conti", luogo: "cantina", momento: "" });
      expect(loadWorld(sql)).toMatchObject({ "posizione.carla_conti": { luogo: "molo" }, "posizione.elio_conti": { luogo: "faro" } });
      expect(applyRelation(sql, edge("Conti", "Ada Ferri", "si sono visti al molo"), 1, "archivist").note).toContain("non è chiaro chi sia «Conti»");
      applyRelation(sql, edge("Carla", "Ada", "si sono viste al molo"), 1, "archivist");
      expect(sql.exec("SELECT from_key, to_key FROM relations").toArray()).toEqual([{ from_key: "npc_1", to_key: ada }]);
      expect(relationsAmong(sql, ["Carla Conti", "Ada Ferri"])).toMatchObject([{ from_name: "Carla Conti", to_name: "Ada Ferri" }]);
      deleteRelation(sql, "Carla Conti", "Ada");
      expect(loadRelations(sql)).toEqual([]);
    });
    // An id of an NPC is stopped at the door like the others, and the admin reads who there is.
    const calls = mockLlm({ archivist: quiet });
    await say(m, "Grido «npc_1» al vento");
    await drainJobs(stub);
    for (const c of calls) expect(c.user).not.toContain("npc_1");
    expect(takeLeaks().length).toBeGreaterThan(0);
    expect((await call("GET", `/admin/matches/${m}/people`)).data.people.map((p: any) => p.name)).toEqual(["Ada Ferri", "Bruno Neri", "Carla Conti", "Elio Conti"]);
  });

  it("a card gives a name to who had none; a secret one does not tell it", async () => {
    const { stub } = await setup();
    await inside(stub, (sql) => {
      setWorld(sql, "scena.presenti", ["Uomo col mantello grigio", "Donna con la lanterna"], 1, "archivist");
      const card = (nome: string, visibilita: "party" | "gm", id?: string, alias: string[] = []) => upsertEntity(sql, { id, tipo: "npc", nome, alias, scheda: "x", visibilita }, 2, "archivist");
      const [a, b] = [card("Uomo col mantello grigio", "party"), card("Donna con la lanterna", "party")];
      card("Guido Bassi", "party", a);
      card("Carla Conti", "gm", b, ["la guardiana del faro"]);
      expect(loadWorld(sql)["scena.presenti"]).toEqual(["Guido Bassi", "Donna con la lanterna"]);
      setWorld(sql, "intorno.faro", [{ nome: "la guardiana del faro" }], 3, "archivist");
      expect(loadWorld(sql)["intorno.faro"]).toEqual([{ nome: "Donna con la lanterna" }]);
      // Told in the story, it is known.
      setWorld(sql, "scena.presenti", ["Carla Conti"], 3, "archivist");
      expect(loadWorld(sql)["intorno.faro"]).toEqual([{ nome: "Carla Conti" }]);
    });
  });

  it("the admin joins two who are one: places, items, agendas and relations go together", async () => {
    const { m, ada, stub } = await setup();
    await inside(stub, (sql) => {
      setWorld(sql, "posizione.elio_conti", { chi: "Elio Conti", luogo: "faro", momento: "" }, 5, "archivist");
      setWorld(sql, "piani_png.uomo_col_mantello_grigio", { nome: "Uomo col mantello grigio", vuole: "la chiave", fatto: [] }, 5, "archivist");
      setWorld(sql, "scena.presenti", ["Elio Conti", "Uomo col mantello grigio"], 5, "archivist");
      applyRelation(sql, edge("Uomo col mantello grigio", "Ada", "l'ha seguita"), 5, "archivist");
      applyRelation(sql, edge("Elio Conti", "Ada", "le ha parlato"), 5, "archivist");
      applyRelation(sql, edge("Elio Conti", "Uomo col mantello grigio", "lo ha visto"), 5, "archivist");
    });
    const join = (from: string, into: string, who?: any) => call("POST", `/admin/matches/${m}/people/join`, { from, into }, who);
    expect((await join("npc_2", "npc_1", as(KEY_A))).status).toBe(401);
    expect((await join(ada, "npc_1")).status).toBe(400);
    expect((await join("npc_9", "npc_1")).status).toBe(400);
    const r = await join("npc_2", "npc_1");
    expect(r.status).toBe(200);
    expect(r.data.people.filter((p: any) => p.kind === "npc")).toMatchObject([{ id: "npc_1", name: "Elio Conti", aliases: ["Uomo col mantello grigio"] }]);
    expect((await join("npc_2", "npc_1")).status).toBe(400);
    await inside(stub, (sql) => {
      expect(raw(sql)).toMatchObject({ "piani_png.npc_1": { nome: "npc_1" } });
      expect(loadWorld(sql)).toMatchObject({ "scena.presenti": ["Elio Conti"], "piani_png.elio_conti": { nome: "Elio Conti", vuole: "la chiave" }, "posizione.elio_conti": { luogo: "faro" } });
      expect(loadRelations(sql).map((x) => [x.from_name, x.to_name, JSON.parse(x.episodi_json)])).toEqual([["Elio Conti", "Ada Ferri", ["l'ha seguita", "le ha parlato"]]]);
    });
  });

  it("a match of before is converted once, undo included, and what it was is kept", async () => {
    const { m, ada, bruno, stub } = await setup();
    await inside(stub, (sql, i) => {
      byName(sql);
      const put = (k: string, v: unknown, turn: number | null = null) => setWorld(sql, k, v, turn, "archivist");
      put("posizione.ada_ferri", { chi: "Ada Ferri", luogo: "molo", momento: "" }, 1);
      put("oggetti.ada", [{ nome: "corda", quantita: 1 }], 1);
      put("oggetti.ada_ferri", [{ nome: "lanterna", quantita: 1 }], 2);
      put("munizioni.cultista_1", { arma: "pistola", colpi: 3, capienza: 6 }, 2);
      put("scena.presenti", ["Ada Ferri", "Neri", "Orsola Riva", "l'uomo"], 2);
      put("orologio", { ora: "1923-10-13T17:45", chi: { "Ada Ferri": "1923-10-13T17:45" } }, 2);
      put("piani_png.orsola", { nome: "Orsola", vuole: "la chiave", fatto: [] }, 2);
      put("scena.luogo", "Faro", 2);
      applyRelation(sql, edge("Orsola", "Ada Ferri", "si sono viste al molo"), 2, "archivist");
      put("posizione.ada_ferri", { chi: "Ada Ferri", luogo: "faro", momento: "" }, 3);
      put("piani_png.orsola", null, 3);
      applyRelation(sql, edge("Orsola Riva", "Bruno Neri", "gli ha aperto la porta"), 3, "archivist");
      const before = loadWorld(sql);
      const rows = sql.exec<{ n: number }>("SELECT (SELECT count(*) FROM world_state) + (SELECT count(*) FROM relations) AS n").one().n;

      i.moveToIds();
      expect(getMeta(sql, "people_error")).toBeNull();
      expect(raw(sql)).toMatchObject({ [`posizione.${ada}`]: { chi: ada, luogo: "faro" }, "scena.presenti": [ada, bruno, "npc_1", "l'uomo"], "munizioni.cultista_1": { colpi: 3 } });
      const { "oggetti.ada": _a, "oggetti.ada_ferri": _b, "scena.presenti": _c, ...same } = before;
      expect(loadWorld(sql)).toMatchObject(same);
      expect(loadWorld(sql)["oggetti.ada_ferri"]).toEqual([{ nome: "lanterna", quantita: 1 }, { nome: "corda", quantita: 1 }]);
      expect(loadWorld(sql)["scena.presenti"]).toEqual(["Ada Ferri", "Bruno Neri", "Orsola Riva", "l'uomo"]);
      expect(loadRelations(sql).map((r) => [r.from_key, r.from_name, r.to_name])).toEqual([["npc_1", "Orsola Riva", "Ada Ferri"], ["npc_1", "Orsola Riva", "Bruno Neri"]]);
      expect(sql.exec<{ n: number }>("SELECT count(*) AS n FROM before_ids WHERE source IN ('world_state', 'relations')").one().n).toBe(rows - 1);

      // Once only, and a turn of before is undone after.
      const now = JSON.stringify([raw(sql), sql.exec("SELECT * FROM people_names").toArray()]);
      i.moveToIds();
      expect(JSON.stringify([raw(sql), sql.exec("SELECT * FROM people_names").toArray()])).toBe(now);
      undoTurnRows(sql, 3);
      undoRelations(sql, 3);
      undoTurnPeople(sql, 3);
      expect(loadWorld(sql)).toMatchObject({ "posizione.ada_ferri": { chi: "Ada Ferri", luogo: "molo" }, "piani_png.orsola_riva": { nome: "Orsola Riva", vuole: "la chiave" } });
      expect(loadRelations(sql).map((r) => r.to_name)).toEqual(["Ada Ferri"]);
      // Somebody new does not take the number of anybody.
      setWorld(sql, "intorno.faro", [{ nome: "Elio Conti" }], 4, "archivist");
      expect(raw(sql)["intorno.faro"]).not.toEqual([{ nome: "npc_1" }]);
    });
    const d = (await call("GET", `/admin/matches/${m}/people`)).data;
    expect(d.by_id_since).toBeTruthy();
    expect(d.report.clashes).toMatchObject([{ person: "Ada Ferri", group: "oggetti" }]);
  });

  const foe = (nome: string, pf = 12) => ({ nome, pf, pf_max: 12, stato: pf ? "illeso" : "a terra" });
  const order = (ada: string, bruno: string) => [{ nome: "Ada Ferri", id: ada, des: 60, tipo: "pg" }, { nome: "Cultista 1", des: 55, tipo: "nemico" }, { nome: "Cultista 2", des: 50, tipo: "nemico" }, { nome: "Bruno Neri", id: bruno, des: 40, tipo: "pg" }];

  it("a fight and a chase are kept by id: opponents, order, defences, blows, rounds and flames", async () => {
    const { ada, bruno, stub } = await setup();
    await inside(stub, (sql) => {
      const put = (k: string, v: unknown, turn: number | null = null) => setWorld(sql, k, v, turn, "archivist");
      put("nemici.cultista_1", foe("Cultista 1"));
      put("nemici.cultista_2", foe("Cultista 2", 5));
      put("combattimento.stato", { round: 2, indice: 1, ordine: order(ada, bruno), attesa: "Ada Ferri", agito: ["Bruno Neri"], difese: { "cultista 2": 2, "ada ferri": 1 } });
      put("munizioni.cultista_1", { arma: "pistola", colpi: 3, capienza: 6 });
      put("in_fiamme.cultista_2", { chi: "Cultista 2", danno: "1d6", fonte: "olio" });
      put(`attacchi.${ada}`, { bersaglio: "Cultista 2", raffiche: [{ bersaglio: "Cultista 1", colpi: 3 }, { bersaglio: "la porta", colpi: 2 }] });
      put(`colpi_subiti.${bruno}`, { attaccante: "Cultista 1", danno: "1d4" });
      put(`cura.${bruno}`, { paziente: "Ada Ferri", abilita: "First Aid" });
      put("scena.ordine_iniziativa", ["Ada Ferri", "Cultista 1"]);
      const kept = raw(sql);
      expect(kept).toMatchObject({
        "nemici.npc_1": { nome: "npc_1", pf: 12 }, "nemici.npc_2": { nome: "npc_2", pf: 5 }, "munizioni.npc_1": { colpi: 3 }, "in_fiamme.npc_2": { chi: "npc_2" },
        "combattimento.stato": { ordine: [{ nome: ada, id: ada }, { nome: "npc_1" }, { nome: "npc_2" }, { nome: bruno }], attesa: ada, agito: [bruno], difese: { npc_2: 2, [ada]: 1 } },
        [`attacchi.${ada}`]: { bersaglio: "npc_2", raffiche: [{ bersaglio: "npc_1" }, { bersaglio: "la porta" }] }, [`colpi_subiti.${bruno}`]: { attaccante: "npc_1" }, [`cura.${bruno}`]: { paziente: ada }, "scena.ordine_iniziativa": [ada, "npc_1"],
      });
      const seen = loadWorld(sql);
      expect(seen).toMatchObject({
        "nemici.cultista_1": foe("Cultista 1"), "munizioni.cultista_1": { colpi: 3 }, "in_fiamme.cultista_2": { chi: "Cultista 2" },
        "combattimento.stato": { ordine: order(ada, bruno), attesa: "Ada Ferri", agito: ["Bruno Neri"], difese: { "cultista 2": 2, "ada ferri": 1 } },
        [`attacchi.${ada}`]: { bersaglio: "Cultista 2" }, [`colpi_subiti.${bruno}`]: { attaccante: "Cultista 1" }, "scena.ordine_iniziativa": ["Ada Ferri", "Cultista 1"],
      });
      // What is read is what is written again.
      for (const [k, v] of Object.entries(seen)) put(k, v);
      expect(raw(sql)).toEqual(kept);
      put("combattimento.stato", null);
      put("inseguimento.stato", { round: 1, indice: 0, fase: "in_corso", luoghi: [], ordine: [{ nome: "Ada Ferri", id: ada, tipo: "pg", ruolo: "fugge" }, { nome: "Cultista 1", tipo: "nemico", ruolo: "insegue" }, { nome: "Guido Bassi", tipo: "nemico", ruolo: "insegue" }] });
      expect(raw(sql)["inseguimento.stato"].ordine.map((x: any) => x.nome)).toEqual([ada, "npc_1", "npc_3"]);
      expect(loadWorld(sql)["inseguimento.stato"]).toMatchObject({ ordine: [{ nome: "Ada Ferri" }, { nome: "Cultista 1" }, { nome: "Guido Bassi" }] });
    });
  });

  it("an opponent whose name is learnt keeps the points; one with the name of a character is somebody else", async () => {
    const { ada, stub } = await setup();
    await inside(stub, (sql, i) => {
      const put = (k: string, v: unknown, turn: number | null = null) => setWorld(sql, k, v, turn, "archivist");
      put("nemici.guido", foe("Guido", 4), 1);
      put("munizioni.guido", { arma: "pistola", colpi: 2, capienza: 6 }, 1);
      put("combattimento.stato", { round: 1, indice: 0, ordine: [{ nome: "Ada Ferri", id: ada, des: 60, tipo: "pg" }, { nome: "Guido", des: 40, tipo: "nemico" }] }, 1);
      put("scena.presenti", ["Guido Bassi"], 2);
      expect(loadWorld(sql)).toMatchObject({ "nemici.guido_bassi": foe("Guido Bassi", 4), "munizioni.guido_bassi": { colpi: 2 } });
      expect([i.foeKey("Guido"), i.foeKey("Bassi"), i.ammoAt("Guido"), i.foeKey("Lupo")]).toEqual(["nemici.guido_bassi", "nemici.guido_bassi", "munizioni.guido_bassi", "nemici.lupo"]);
      put("nemici.lupo_2", foe("Lupo 2", 3), 3);
      put("nemici.lupo", foe("Lupo"), 3);
      expect(loadWorld(sql)).toMatchObject({ "nemici.lupo": { pf: 12 }, "nemici.lupo_2": { pf: 3 } });
      put("nemici.ada_ferri", foe("Ada Ferri", 7), 3);
      expect(raw(sql)[`nemici.${ada}`]).toBeUndefined();
      expect(loadWorld(sql)["nemici.ada_ferri"]).toMatchObject({ nome: "Ada Ferri", pf: 7 });
      put("nemici.ada_ferri", foe("Ada Ferri", 2), 3);
      expect(Object.keys(raw(sql)).filter((k) => k.startsWith("nemici."))).toHaveLength(4);
      put("scena.presenti", ["Ada Ferri"], 3);
      expect(raw(sql)["scena.presenti"]).toEqual([ada]);
      for (const t of [3, 2]) undoTurnRows(sql, t), undoTurnPeople(sql, t);
      expect(Object.entries(loadWorld(sql)).filter(([k]) => k.startsWith("nemici."))).toEqual([["nemici.guido", foe("Guido", 4)]]);
      undoTurnRows(sql, 1);
      undoTurnPeople(sql, 1);
      expect(sql.exec("SELECT * FROM people WHERE kind = 'npc'").toArray()).toEqual([]);
    });
  });

  it("two of the same kind fight as two, and a short name hits who it means", async () => {
    const { m, stub } = await setup("always");
    const wait = (...who: string[]) => who.map((chi) => ({ chi, cosa: "aspetta" }));
    let plan: Record<string, unknown> = {
      ...PLAN, richieste_tiro: [], nemici: [{ nome: "Cultista 1", pf_max: 12, des: 20 }, { nome: "Cultista 2", pf_max: 12, des: 10 }, { nome: "Guido Bassi", pf_max: 12, des: 5 }],
      combattimento: { azione: "inizia", combattenti: [] }, azioni_nemici: wait("Cultista 1", "Cultista 2", "Guido Bassi"),
      effetti: [{ chi: "Cultista 2", campo: "pf", op: "delta", valore: -12, motivo: "caduta" }, { chi: "Bassi", campo: "pf", op: "delta", valore: -5, motivo: "caduta" }],
    };
    const calls = mockLlm({ planner: () => plan, archivist: quiet });
    await say(m, "Rovescio la scala addosso a loro");
    await drainJobs(stub);
    let d = await log(m);
    expect(d.combat.order.filter((x: any) => x.tipo === "nemico").map((x: any) => [x.nome, x.out, x.vita])).toEqual([["Cultista 1", false, 100], ["Cultista 2", true, 0], ["Guido Bassi", false, 60]]);
    // One leaves: the other does not.
    plan = { ...PLAN, richieste_tiro: [], azioni_nemici: wait("Cultista 1", "Guido Bassi"), effetti: [{ chi: "Guido", campo: "pf", op: "delta", valore: -4, motivo: "urto" }], combattimento: { azione: "nessuna", combattenti: [], escono: ["Cultista 1"] } };
    await say(m, "Spingo Guido contro il muro", d.combat.waiting === "Ada Ferri" ? KEY_A : KEY_B);
    await drainJobs(stub);
    d = await log(m);
    expect(d.combat.order.filter((x: any) => x.tipo === "nemico").map((x: any) => [x.nome, x.out, x.vita])).toEqual([["Cultista 1", true, 100], ["Cultista 2", true, 0], ["Guido Bassi", false, 30]]);
    await inside(stub, (sql) => expect(Object.keys(raw(sql)).filter((k) => k.startsWith("nemici.")).sort()).toEqual(["nemici.npc_1", "nemici.npc_2", "nemici.npc_3"]));
    // The model reads names, and the undo gives the points back.
    for (const c of calls) expect(c.user).not.toMatch(/npc_\d/);
    expect((await call("POST", `/matches/${m}/turns/last/undo`)).status).toBeLessThan(300);
    expect((await log(m)).combat.order.find((x: any) => x.nome === "Guido Bassi")).toMatchObject({ vita: 60 });
  });

  it("a match converted in the middle of a fight goes on from there", async () => {
    const { m, ada, bruno, stub } = await setup();
    await inside(stub, (sql, i) => {
      byName(sql);
      const put = (k: string, v: unknown, turn: number | null = null) => setWorld(sql, k, v, turn, "archivist");
      put("nemici.cultista_1", foe("Cultista 1"), 1);
      put("nemici.cultista_1", foe("Cultista 1", 5), 2);
      put("nemici.cultista_2", foe("Cultista 2"), 2);
      put("nemici.ada_ferri", foe("Ada Ferri", 9), 2);
      put("munizioni.cultista_1", { arma: "pistola", colpi: 3, capienza: 6 }, 2);
      put("in_fiamme.cultista_2", { chi: "Cultista 2", danno: "1d6", fonte: "olio" }, 2);
      put(`attacchi.${ada}`, { bersaglio: "Cultista 2" }, 2);
      put(`attacchi.${bruno}`, { bersaglio: "la porta della cantina" }, 2);
      put("combattimento.stato", { round: 3, indice: 0, ordine: order(ada, bruno), attesa: "Ada Ferri", difese: { "cultista 1": 3 } }, 2);
      const before = loadWorld(sql);
      i.moveToIds();
      expect(getMeta(sql, "people_error")).toBeNull();
      expect(loadWorld(sql)).toEqual(before);
      expect(JSON.stringify(raw(sql))).not.toContain("Cultista");
      expect(raw(sql)[`attacchi.${bruno}`]).toEqual({ bersaglio: "la porta della cantina" });
      expect(raw(sql)[`nemici.${ada}`]).toBeUndefined();
      undoTurnRows(sql, 2);
      expect(loadWorld(sql)).toEqual({ "nemici.cultista_1": foe("Cultista 1") });
    });
    const d = (await call("GET", `/admin/matches/${m}/people`)).data;
    expect(d.report.lost_ids).toEqual([]);
  });

  it("two in the same fight are not joined until it is over", async () => {
    const { m, ada, bruno, stub } = await setup();
    const fight = (v: unknown) => inside(stub, (sql) => setWorld(sql, "combattimento.stato", v, 5, "archivist"));
    await inside(stub, (sql) => { for (const n of [1, 2]) setWorld(sql, `nemici.cultista_${n}`, foe(`Cultista ${n}`, 6 + n), 5, "archivist"); });
    await fight({ round: 1, indice: 0, ordine: order(ada, bruno) });
    const join = () => call("POST", `/admin/matches/${m}/people/join`, { from: "npc_2", into: "npc_1" });
    expect((await join()).status).toBe(400);
    await fight(null);
    expect((await join()).status).toBe(200);
    await inside(stub, (sql) => expect(Object.entries(loadWorld(sql)).filter(([k]) => k.startsWith("nemici."))).toEqual([["nemici.cultista_1", foe("Cultista 1", 7)]]));
  });

  it("a conversion that fails changes nothing, and the match goes on by name", async () => {
    const { stub } = await setup();
    await inside(stub, (sql, i) => {
      byName(sql);
      setWorld(sql, "scena.presenti", ["Ada Ferri"], 1, "archivist");
      sql.exec("INSERT INTO meta (key, value) VALUES ('god_undo:9', '{')");
      const before = raw(sql);
      vi.spyOn(console, "error").mockImplementation(() => {});
      i.moveToIds();
      expect(getMeta(sql, "people_error")).toBeTruthy();
      expect(raw(sql)).toEqual(before);
      expect(sql.exec("SELECT * FROM before_ids").toArray()).toEqual([]);
      setWorld(sql, "scena.presenti", ["Ada Ferri", "Orsola"], 2, "archivist");
      expect(raw(sql)["scena.presenti"]).toEqual(["Ada Ferri", "Orsola"]);
    });
  });
});

describe("god mode (Riccardo, 20/12/2026): the admin changes anything with words", () => {
  it("applies state, sheet, world, facts, deaths and the fight; undo takes it all back", async () => {
    const { m, ada, bruno, stub } = await setup();
    mockLlm();
    await say(m, "Entro nel faro");
    await drainJobs(stub);
    const before = await dump(stub);
    const sheetOf = (id: string): Promise<any> => runInDurableObject(stub as DurableObjectStub, async (i: unknown) => JSON.parse(JSON.stringify((await (i as { playable(x: string): Promise<{ data: unknown }> }).playable(id)).data)));
    const adaBefore = await sheetOf(ada);
    let seen = "";
    mockLlm({
      god: (c: Call) => {
        seen = c.user;
        return JSON.stringify({
          risposta: "Correggo i PF di Ada, le do il fucile, metto la Cosa del pozzo e uccido Bruno.",
          operazioni: [
            { tipo: "stato_pg", chi: "Ada Ferri", campo: "derivati.hp", valore: 5, motivo: "errore del Master" },
            { tipo: "scheda_lista", chi: "Ada", gruppo: "abilita", voci: [...adaBefore.abilita, { name: "Firearms (Rifle)", value: 45 }] },
            { tipo: "mondo", chiave: "nemici.la_cosa_del_pozzo", valore: { nome: "La Cosa del pozzo", pf: 14, pf_max: 14, armatura: 2 } },
            { tipo: "mondo", chiave: "combattimento.stato", valore: { round: 3, ordine: [{ nome: "Ada Ferri", des: 60, tipo: "pg" }, { nome: "La Cosa del pozzo", des: 50, tipo: "nemico" }], indice: 1 } },
            { tipo: "fatto", testo: "Ada Ferri ha trovato un fucile nella cripta.", importanza: 4 },
            { tipo: "uccidi", chi: "Bruno Neri", causa: "caduto dalla scogliera" },
            { tipo: "rianima", chi: "Ada Ferri" },
            { tipo: "volare" },
          ],
        });
      },
    });
    // Only the admin.
    expect((await call("POST", `/admin/matches/${m}/god`, { text: "Ada ha 5 PF" }, as(KEY_A))).status).toBe(401);
    const res = await call("POST", `/admin/matches/${m}/god`, { text: "Ada ha 5 PF, aggiungile il fucile, metti la Cosa del pozzo, Bruno è morto" });
    expect(res.status).toBe(202);
    expect(res.data.turn).toMatchObject({ status: "running", mode: "god" });
    await drainJobs(stub);
    expect(seen).toContain("<istruzione>");
    expect(seen).toContain("## Ada Ferri\n");
    expect(seen).not.toContain(ada);
    const after = await dump(stub);
    expect(after.state).toContainEqual({ character_id: ada, key: "derivati.hp", value_json: "5" });
    expect((await sheetOf(ada)).abilita.some((x: { name: string }) => x.name === "Firearms (Rifle)")).toBe(true);
    const world: any = await runInDurableObject(stub as DurableObjectStub, async (_: unknown, st: DurableObjectState) => loadWorld(st.storage.sql));
    expect(world["nemici.la_cosa_del_pozzo"]).toMatchObject({ armatura: 2 });
    expect(world["combattimento.stato"]).toMatchObject({ round: 3, indice: 1 });
    expect(world["scena.combattimento"]).toBe(true);
    expect(after.facts.map((f: any) => f.text)).toContain("Ada Ferri ha trovato un fucile nella cripta.");
    const seats = await call("GET", `/matches/${m}/seats`, undefined, as(KEY_A));
    expect(seats.data.characters.find((c: any) => c.id === bruno).fallen).toBeTruthy();
    const card = (await log(m)).messages.findLast((x: any) => x.meta?.event?.kind === "god");
    expect(card.content).toContain("Fatto:");
    expect(card.content).toContain("Non applicato:"); // Ada is not dead, and "volare" does not exist
    expect(card.meta.event.instruction).toContain("Bruno è morto");

    // A second correction: stop the fight.
    mockLlm({ god: JSON.stringify({ risposta: "Fermo lo scontro.", operazioni: [{ tipo: "fine_combattimento", motivo: "lo ha deciso l'admin" }] }) });
    await call("POST", `/admin/matches/${m}/god`, { text: "ferma lo scontro" });
    await drainJobs(stub);
    const stopped = Object.fromEntries((await dump(stub)).world.map((w: any) => [w.key, JSON.parse(w.value_json)]));
    expect(stopped["combattimento.stato"]).toBeUndefined();
    expect((await log(m)).messages.some((x: any) => x.content === "Fine del combattimento: lo ha deciso l'admin.")).toBe(true);

    // A player cannot undo it; the admin undoes both, sheet included.
    expect((await call("POST", `/matches/${m}/turns/last/undo`, undefined, as(KEY_A))).status).toBe(403);
    expect((await call("POST", `/matches/${m}/turns/last/regenerate`)).status).toBe(400);
    expect((await call("POST", `/matches/${m}/turns/last/undo`)).status).toBe(200);
    expect((await call("POST", `/matches/${m}/turns/last/undo`)).status).toBe(200);
    await drainJobs(stub);
    const undone = await dump(stub);
    expect(undone.state).toEqual(before.state);
    expect(undone.world).toEqual(before.world);
    expect(undone.facts).toEqual(before.facts);
    expect(await sheetOf(ada)).toEqual(adaBefore);
    const seats2 = await call("GET", `/matches/${m}/seats`, undefined, as(KEY_A));
    expect(seats2.data.characters.find((c: any) => c.id === bruno).fallen).toBeFalsy();
  });
});

describe("dice first, then the story (Riccardo, 22/12/2026)", () => {
  const quiet = { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] };
  it("asks the rolls with what they are for, narrates nothing before, and every result after", async () => {
    const { m, stub } = await setup("always");
    mockLlm({ master: "Il faro è buio. Cosa fate?", archivist: quiet });
    await call("POST", `/admin/matches/${m}/start`);
    await drainJobs(stub);
    const calls = mockLlm({
      planner: { ...PLAN, attendi_tiri: true, richieste_tiro: [{ chi: "Ada Ferri", prova: "Stealth", scopo: "per entrare senza farsi sentire" }] },
      narrator: "Questo non va scritto.",
      archivist: quiet,
    });
    await say(m, "Entro piano nel faro");
    await call("POST", `/matches/${m}/messages`, { content: "", mode: "pass" }, as(KEY_B));
    await drainJobs(stub);
    expect(calls.some((x) => x.role === "narrator")).toBe(false);
    const asked = (await log(m)).messages.findLast((x: any) => x.role === "master");
    expect(asked.content).toBe("Prima i dadi, poi il racconto.\n- Ada Ferri: Stealth, per entrare senza farsi sentire.");
    expect(asked.meta.roll_requests).toEqual([expect.objectContaining({ args: "Stealth", purpose: "per entrare senza farsi sentire" })]);
    const after = mockLlm({ planner: { ...PLAN, richieste_tiro: [] }, narrator: "Ada scivola dentro senza un rumore.", archivist: quiet });
    const roll = (await say(m, "/roll Stealth")).data.messages[0].roll;
    if (roll.status === "pending") await call("POST", `/matches/${m}/rolls/${roll.id}`, { choice: "accept" }, as(KEY_A));
    await drainJobs(stub);
    const rolled = (await log(m)).messages.find((x: any) => x.role === "system" && x.content.startsWith("Tiro di Ada Ferri"));
    expect(rolled.content).toContain("per entrare senza farsi sentire");
    expect(after.find((x) => x.role === "planner")!.user).toContain("nessun tiro resta senza una conseguenza visibile");
  });
});

describe("rolls that count, and people who are there for a reason (Riccardo, 28/12/2026)", () => {
  const quiet = { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] };
  const ROLL = { chi: "Ada Ferri", prova: "Stealth", scopo: "per entrare senza farsi sentire, altrimenti la custode potrebbe sentirti", perche: "La custode è sveglia", se_riesce: "Ada raggiunge il registro delle barche", se_fallisce: "La custode spranga la porta e tiene la sua lanterna" };
  const begin = async (planner: object, more: object = {}) => {
    const t = await setup("always");
    mockLlm({ master: "Il faro è buio. Cosa fate?", archivist: quiet });
    await call("POST", `/admin/matches/${t.m}/start`);
    await drainJobs(t.stub);
    const calls = mockLlm({ planner: planner as never, narrator: "Il vento gira. Se fallisci, qualcuno potrebbe sentirti. Che cosa fa Ada?", archivist: quiet, ...more });
    await say(t.m, "Entro piano nel faro");
    await call("POST", `/matches/${t.m}/messages`, { content: "", mode: "pass" }, as(KEY_B));
    await drainJobs(t.stub);
    return { ...t, calls };
  };
  const rolled = async (t: { m: string; stub: DurableObjectStub }, dice: number[], planner: object) => {
    await runInDurableObject(t.stub as DurableObjectStub<MatchDO>, (i: MatchDO) => { i.rng = scriptedRng(dice); });
    const calls = mockLlm({ planner: planner as never, narrator: "La porta si muove. Che cosa fa Ada?", archivist: quiet });
    const roll = (await say(t.m, "/roll Stealth")).data.messages[0].roll;
    if (roll.status === "pending") await call("POST", `/matches/${t.m}/rolls/${roll.id}`, { choice: "accept" }, as(KEY_A));
    await drainJobs(t.stub);
    return { calls, messages: (await log(t.m)).messages as any[], outcome: roll.outcome as string };
  };

  it("a roll with nothing at stake is sent back; the player reads what it is for, and nothing of what comes of it either way", async () => {
    const idle = await begin({ ...PLAN, richieste_tiro: [{ ...ROLL, se_fallisce: "Non succede niente di che" }] });
    expect(idle.calls.filter((x) => x.role === "planner")[1]!.user).toContain("non rischia niente");
    const t = await begin({ ...PLAN, richieste_tiro: [ROLL] });
    expect(t.calls.filter((x) => x.role === "planner")).toHaveLength(1);
    const l = await log(t.m);
    const asked = l.messages.findLast((x: any) => x.role === "master").meta.roll_requests[0];
    expect(asked).toMatchObject({ purpose: "per entrare senza farsi sentire" });
    expect(asked.risk).toBeUndefined();
    expect(JSON.stringify(l)).not.toMatch(/registro delle barche|spranga|potrebbe sentirti/);
    expect(t.calls.find((x) => x.role === "narrator")!.user).not.toMatch(/registro delle barche|spranga/);
  });

  it("Sanity follows its own rules: no stakes asked", async () => {
    const t = await begin({ ...PLAN, richieste_tiro: [{ chi: "Ada Ferri", prova: "Sanità" }] });
    expect(t.calls.filter((x) => x.role === "planner")).toHaveLength(1);
  });

  it("a pushed roll that fails brings the price announced when it was pushed", async () => {
    const t = await begin({ ...PLAN, richieste_tiro: [ROLL] });
    await runInDurableObject(t.stub as DurableObjectStub<MatchDO>, (i: MatchDO) => { i.rng = scriptedRng([6, 7, 6, 7]); });
    const calls = mockLlm({ planner: { ...PLAN, richieste_tiro: [] } as never, narrator: "La porta si muove. Che cosa fa Ada?", archivist: quiet });
    const roll = (await say(t.m, "/roll Stealth")).data.messages[0].roll;
    await call("POST", `/matches/${t.m}/rolls/${roll.id}`, { choice: "push", reason: "Salgo di corsa" }, as(KEY_A));
    expect(calls.filter((x) => x.role === "planner")).toHaveLength(0);
    await call("POST", `/matches/${t.m}/rolls/${roll.id}`, { choice: "push_confirm" }, as(KEY_A));
    await drainJobs(t.stub);
    expect(calls.find((x) => x.role === "planner")!.user).toMatch(/tiro forzato fallito[^\n]*La custode spranga la porta[^\n]*In più, perché ha forzato il tiro, il prezzo annunciato: [^\n]*pavimento marcio/);
  });

  it("what was decided before the dice happens, and is said plainly, even when the plan forgets it", async () => {
    const t = await begin({ ...PLAN, richieste_tiro: [ROLL] });
    const r = await rolled(t, [10, 9, 10, 9], { ...PLAN, richieste_tiro: [], esiti_tiri: [] });
    expect(r.outcome).toBe("failure");
    const planners = r.calls.filter((x) => x.role === "planner").map((x) => x.user);
    expect(planners[0]).toContain("DECISO PRIMA DEI DADI, succede adesso: La custode spranga la porta e tiene la sua lanterna.");
    expect(planners[1]).toContain("esiti_tiri");
    expect(r.calls.find((x) => x.role === "narrator")!.user).toContain("La custode spranga la porta");
    const line = r.messages.filter((x: any) => x.role === "system" && x.meta?.event?.kind === "outcome").at(-1);
    expect(line.meta.event.ok).toBe(false);
    expect(line.content).toMatch(/^Ada Ferri, Stealth, fallito.*: La custode spranga la porta e tiene la sua lanterna\.$/);
    // Said after the telling, and hidden with its turn.
    expect(line.id).toBeGreaterThan(r.messages.filter((x: any) => x.role === "master").at(-1).id);
  });

  it("how somebody stands is kept with what they said and does not change by itself; a memory of a character stays with the facts", async () => {
    const plain = { ...PLAN, richieste_tiro: [], giocate: [{ chi: "Ada Ferri", cosa_cambia: "la porta cede di un palmo" }], iniziative: [], png: [] };
    const t = await begin({ ...plain, atteggiamenti: [{ chi: "Mirta", si_pone: "fredda, vuole che se ne vadano", quindi: "non ha mai visto la lanterna rossa" }, { chi: "Ada Ferri", si_pone: "allegra" }], sentire: [{ chi: "Ada Ferri", tipo: "ricordo", cosa: "il padre che le insegnava ad accendere la lampada grande" }] });
    const world = async () => (await call("GET", `/admin/matches/${t.m}/memory`)).data;
    expect((await world()).world.atteggiamenti).toMatchObject([{ name: "Mirta", how: "fredda, vuole che se ne vadano", said: [{ what: "non ha mai visto la lanterna rossa" }] }]);
    expect((await world()).facts.map((f: any) => f.text)).toContain("Ricordo di Ada Ferri: il padre che le insegnava ad accendere la lampada grande");
    const calls = mockLlm({ planner: { ...plain, giocate: [{ chi: "Ada Ferri", cosa_cambia: "la scala scricchiola e cade un gradino" }], atteggiamenti: [{ chi: "Mirta", si_pone: "calorosa, li abbraccia tutti" }] }, narrator: "Mirta alza gli occhi. Che cosa fa Ada?", archivist: { ...quiet, operazioni_stato: [{ op: "unset", chiave: "atteggiamenti" }] } });
    await say(t.m, "Chiedo a Mirta se ha dormito");
    await call("POST", `/matches/${t.m}/messages`, { content: "", mode: "pass" }, as(KEY_B));
    await drainJobs(t.stub);
    const asked = (role: string) => calls.find((x) => x.role === role)!.user;
    expect(asked("planner")).toMatch(/<atteggiamenti>[\s\S]*- Mirta: fredda, vuole che se ne vadano\. Ha già detto o mostrato: non ha mai visto la lanterna rossa/);
    expect(asked("narrator")).toContain("COME SI PONE Mirta: fredda, vuole che se ne vadano");
    expect((await world()).world.atteggiamenti).toMatchObject([{ name: "Mirta", how: "fredda, vuole che se ne vadano" }]);
    // The players see nothing of it.
    expect(JSON.stringify(await log(t.m))).not.toContain("vuole che se ne vadano");
  });

  it("who has no reason to be there is sent back once; the reason comes back to the planner alone", async () => {
    const plain = { ...PLAN, richieste_tiro: [], giocate: [{ chi: "Ada Ferri", cosa_cambia: "la porta cede di un palmo" }], iniziative: [], png: [{ nome: "Mirta la postina", obiettivo: "finire il giro" }] };
    const bare = await begin(plain);
    expect(bare.calls.filter((x) => x.role === "planner").map((x) => x.user).join()).toContain("manca perché ci sono Mirta la postina");
    const t = await begin({ ...plain, scopi: [{ nome: "Mirta", perche: "cerca una lettera perduta sul molo", coerenza: "a quest'ora finisce il giro della posta, che passa dal faro", porta_a: "ha visto chi portava via le lampade" }, { nome: "Campana del porto", tipo: "evento", perche: "avverte che una barca rientra", coerenza: "suona a ogni rientro con la nebbia, e stasera c'è nebbia", porta_a: "una barca torna senza equipaggio", stato: "servito" }] });
    expect(t.calls.filter((x) => x.role === "planner").map((x) => x.user).join()).not.toContain("manca perché ci sono");
    const calls = mockLlm({ planner: { ...plain, giocate: [{ chi: "Ada Ferri", cosa_cambia: "la scala scricchiola e cade un gradino" }] }, narrator: "Mirta alza gli occhi. Che cosa fa Ada?", archivist: { ...quiet, operazioni_stato: [{ op: "unset", chiave: "scopi" }] } });
    await say(t.m, "Saluto la postina");
    await call("POST", `/matches/${t.m}/messages`, { content: "", mode: "pass" }, as(KEY_B));
    await drainJobs(t.stub);
    expect(calls.find((x) => x.role === "planner")!.user).toContain("- Mirta: è qui perché cerca una lettera perduta sul molo. Qui e adesso: a quest'ora finisce il giro della posta, che passa dal faro. Porta a: ha visto chi portava via le lampade.");
    for (const x of calls.filter((y) => y.role !== "planner" && y.role !== "npc_plot" && y.role !== "master_plan")) expect(x.user, x.role).not.toContain("portava via le lampade");
    expect(JSON.stringify(await log(t.m))).not.toMatch(/portava via le lampade|giro della posta|senza equipaggio/);
    // Nor do the other calls read why it fits; what is over stays in the document.
    for (const x of calls.filter((y) => y.role === "narrator" || y.role === "archivist")) expect(x.user, x.role).not.toMatch(/giro della posta|senza equipaggio/);
    expect((await call("GET", `/admin/matches/${t.m}/memory`)).data.world.usciti_di_scena).toMatchObject([{ name: "Campana del porto", kind: "evento", end: "servito" }]);
    // The archivist cannot take it away.
    expect((await call("GET", `/admin/matches/${t.m}/memory`)).data.world.scopi).toMatchObject([{ name: "Mirta", leads: "ha visto chi portava via le lampade" }]);
  });
});

describe("several players in one turn (Riccardo, 28/12/2026)", () => {
  const quiet = { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] };
  const none = { ...PLAN, richieste_tiro: [] };
  const ADA = { chi: "Ada Ferri", fa: "apre la porta", quando: 1, cosa_cambia: "la porta del faro si spalanca" };
  const BRUNO = { chi: "Bruno Neri", fa: "corre su", quando: 2, cosa_cambia: "la lanterna in cima dondola accesa" };
  const both = async (answers: object) => {
    const t = await setup("always");
    mockLlm({ master: "Il faro è buio. Cosa fate?", archivist: quiet });
    await call("POST", `/admin/matches/${t.m}/start`);
    await drainJobs(t.stub);
    const calls = mockLlm({ archivist: quiet, ...answers });
    await say(t.m, "Corro in cima alla scala", KEY_B);
    await say(t.m, "Apro la porta con la spalla");
    await drainJobs(t.stub);
    const last = async () => (await log(t.m)).messages.filter((x: any) => x.role === "master").at(-1);
    return { ...t, calls, last };
  };
  const of = (calls: Call[], role: Role) => calls.filter((x) => x.role === role).map((x) => x.user);

  it("the plays follow a ladder, whoever wrote first, and both are told", async () => {
    const t = await both({ planner: { ...none, giocate: [BRUNO, ADA] }, narrator: "Ada spalanca la porta. Bruno corre su. Che cosa fate?" });
    expect(of(t.calls, "narrator")).toHaveLength(1);
    expect(of(t.calls, "narrator")[0]).toContain("1. Ada Ferri (apre la porta): la porta del faro si spalanca.\n2. Bruno Neri (corre su): la lanterna in cima dondola accesa.");
  });

  it("a play the telling forgets is asked again, then told as the plan has it", async () => {
    const t = await both({ planner: { ...none, giocate: [ADA, BRUNO] }, narrator: "Ada spalanca la porta.\n\nChe cosa fate?" });
    expect(of(t.calls, "narrator")).toHaveLength(2);
    expect(of(t.calls, "narrator")[1]).toContain("Hai dimenticato la giocata di Bruno Neri");
    expect((await t.last()).content).toBe("Ada spalanca la porta.\n\nBruno Neri: la lanterna in cima dondola accesa.\n\nChe cosa fate?");
  });

  it("one impossible play does not stop the others, and says why to its player alone", async () => {
    let n = 0;
    const t = await both({
      planner: () => (++n === 1 ? { ...none, giocate: [], valutazione: { esito: "rifiuta", messaggio: "Non si può." } } : { ...none, giocate: [ADA, { chi: "Bruno Neri", cosa_cambia: "", impossibile: "la scala è crollata" }] }),
      narrator: "Ada spalanca la porta. Che cosa fate?",
    });
    expect(of(t.calls, "planner")[1]).toContain("non rifiutare tutto");
    expect((await t.last()).content).toBe("Ada spalanca la porta. Che cosa fate?\n\n(Il Master a Bruno Neri: la scala è crollata)");
  });

  it("who waits for another's roll is answered after it", async () => {
    const t = await both({
      planner: { ...none, attendi_tiri: true, richieste_tiro: [{ chi: "Ada Ferri", prova: "Stealth", se_riesce: "la serratura si apre senza rumore", se_fallisce: "il ferro si spezza nella serratura" }], giocate: [{ chi: "Bruno Neri", cosa_cambia: "", aspetta: "Ada Ferri" }] },
      narrator: "Questo non va scritto.",
    });
    expect(of(t.calls, "planner")).toHaveLength(1);
    expect(of(t.calls, "narrator")).toHaveLength(0);
    let n = 0;
    const outcome = [{ chi: "Ada Ferri", cosa_cambia: "la serratura adesso ha ceduto del tutto" }];
    const after = mockLlm({ archivist: quiet, planner: () => (++n === 1 ? { ...none, giocate: [], esiti_tiri: outcome } : { ...none, giocate: [BRUNO], esiti_tiri: outcome }), narrator: "Ada apre. Bruno sale e la lanterna dondola. Che cosa fate?" });
    const roll = (await say(t.m, "/roll Stealth")).data.messages[0].roll;
    if (roll.status === "pending") await call("POST", `/matches/${t.m}/rolls/${roll.id}`, { choice: "accept" }, as(KEY_A));
    await drainJobs(t.stub);
    const planners = of(after, "planner");
    expect(planners[0]!.split("<giocate_in_sospeso>")[1]).toMatch(/- Ada Ferri: Apro la porta con la spalla\n {2}\(ha tirato|- Bruno Neri: Corro in cima alla scala\n {2}\(aspettava il tiro di Ada Ferri/);
    expect(planners[0]).toContain("- Bruno Neri: Corro in cima alla scala\n  (aspettava il tiro di Ada Ferri: non ha ancora avuto risposta, dagliela adesso)");
    // Forgotten in the plan: sent back.
    expect(planners[1]).toContain('in "giocate" manca Bruno Neri');
    expect(of(after, "narrator")[0]).toContain("la lanterna in cima dondola accesa");
  });
});

describe("what takes long, and what the players miss (Riccardo, 29/12/2026)", () => {
  const quiet = { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] };
  const none = { ...PLAN, richieste_tiro: [] };
  const begin = async () => {
    const t = await setup("always");
    mockLlm({ master: "Il faro è buio. Cosa fate?", archivist: quiet });
    await call("POST", `/admin/matches/${t.m}/start`);
    await drainJobs(t.stub);
    await runInDurableObject(t.stub, (_i: MatchDO, s) => setWorld(s.storage.sql, "orologio", { ora: "1923-10-13T09:00", chi: {} }, null, "admin"));
    const world = async () => (await call("GET", `/admin/matches/${t.m}/memory`)).data.world;
    const last = async () => (await log(t.m)).messages.filter((x: any) => x.role === "master").at(-1);
    return { ...t, world, last };
  };
  const planners = (calls: Call[]) => calls.filter((x) => x.role === "planner").map((x) => x.user);
  const LONG = [{ chi: "Ada Ferri", cosa: "leggere il diario del guardiano", minuti: 180, dove: "" }];
  const telling = "Bruno scende al molo. Ada legge. Che cosa fate?";

  it("asks first; then she is taken until that hour, while the other plays at his own pace", async () => {
    const t = await begin();
    let next: object = { ...none, attivita_lunga: LONG };
    const found = { giocate: [{ chi: "Ada Ferri", cosa_cambia: "nel diario una pagina parla di una chiave murata" }] };
    const calls = mockLlm({ archivist: quiet, planner: (c: Call) => (c.user.includes("manca Ada Ferri") ? { ...none, ...found } : next), narrator: telling });
    await say(t.m, "Leggo tutto il diario");
    await say(t.m, "Scendo al molo", KEY_B);
    await drainJobs(t.stub);
    expect(calls.map((c) => c.role)).toEqual(["planner"]);
    expect((await t.last()).content).toBe("Ada Ferri, leggere il diario del guardiano: ci vogliono circa 3 ore, fino alle 12:00. Vuoi farlo davvero?");
    let p = await log(t.m);
    expect(p.round).toMatchObject([{ waiting: ["Ada Ferri"] }]);
    expect(p.table.long).toMatchObject([{ asks: [{ name: "Ada Ferri", time: "circa 3 ore", yes: false }], others: [] }]);
    // Yes: Bruno's play, kept meanwhile, is told now; it takes ten minutes, not three hours.
    next = { ...none, tempo: { minuti: 10 } };
    await say(t.m, "Sì");
    await drainJobs(t.stub);
    const user = planners(calls).at(-1)!;
    expect(user).toContain("Bruno Neri: Scendo al molo");
    expect(user).toContain("comincia adesso, non chiederglielo di nuovo");
    expect(await t.world()).toMatchObject({ impegni: { [t.ada]: { until: "1923-10-13T12:00" } }, orologio: { ora: "1923-10-13T09:10" } });
    expect((await t.world()).attivita_in_sospeso).toBeUndefined();
    expect(calls.at(-1)!.role === "archivist" || calls.some((c) => c.role === "narrator" && c.user.includes("Ada Ferri è ancora occupato"))).toBe(true);
    p = await log(t.m);
    expect(p.table.groups).toMatchObject([{ who: ["Bruno Neri"], playing: true, busy: null }, { who: ["Ada Ferri"], busy: { what: "leggere il diario del guardiano" } }]);
    const no = await say(t.m, "Vado al faro");
    expect(no.status).toBe(409);
    expect(no.data.message).toContain("ha ancora da fare");
    // Bruno waits: straight to noon, and she plays again.
    await call("POST", `/matches/${t.m}/messages`, { content: "", mode: "pass" }, as(KEY_B));
    await drainJobs(t.stub);
    const asked = planners(calls).filter((x) => x.includes("il turno dura 170 minuti"));
    // What came of it is asked for when the plan forgets it.
    expect(asked).toHaveLength(2);
    expect(asked[1]).toContain('in "giocate" manca Ada Ferri');
    expect((await t.world()).impegni).toBeUndefined();
    expect((await t.last()).meta.clock.iso).toBe("1923-10-13T12:00");
    // Undone, she is at it again.
    await call("POST", `/matches/${t.m}/turns/last/undo`, undefined, { admin: true });
    expect((await t.world()).impegni).toMatchObject({ [t.ada]: { until: "1923-10-13T12:00" } });
    expect((await call("POST", `/matches/${t.m}/long/stop`, undefined, as(KEY_A))).status).toBe(200);
    expect((await t.world()).impegni).toBeUndefined();
    expect((await call("POST", `/matches/${t.m}/long/stop`, undefined, as(KEY_A))).status).toBe(400);
  });

  it("a no, or something else to do, leaves the long thing undone", async () => {
    const t = await begin();
    let next: object = { ...none, attivita_lunga: LONG };
    const calls = mockLlm({ archivist: quiet, planner: () => next, narrator: telling });
    await say(t.m, "Leggo tutto il diario");
    await say(t.m, "Scendo al molo", KEY_B);
    await drainJobs(t.stub);
    next = none;
    await say(t.m, "No");
    await drainJobs(t.stub);
    expect(calls).toHaveLength(1);
    expect((await log(t.m)).round).toMatchObject([{ waiting: ["Ada Ferri"] }]);
    await say(t.m, "Apro la finestra");
    await drainJobs(t.stub);
    const user = planners(calls).at(-1)!;
    expect(user).toContain("Apro la finestra");
    expect(user).toContain("Bruno Neri: Scendo al molo");
    expect(user.split("<giocate_in_sospeso>")[1]!.split("</giocate_in_sospeso>")[0]).not.toContain("Leggo tutto il diario");
    expect((await t.world()).impegni).toBeUndefined();
    expect((await t.world()).attivita_in_sospeso).toBeUndefined();
  });

  it("divided at the same hour, the group the Master has just asked plays first; the other may only write out of game", async () => {
    const t = await begin();
    await runInDurableObject(t.stub, (_i: MatchDO, s) => {
      setWorld(s.storage.sql, "scena.presenti", null, null, "admin");
      setWorld(s.storage.sql, "posizione.ada_ferri", { chi: "Ada Ferri", luogo: "Faro" }, null, "admin");
      setWorld(s.storage.sql, "posizione.bruno_neri", { chi: "Bruno Neri", luogo: "Osteria" }, null, "admin");
      s.storage.sql.exec("UPDATE messages SET content = 'Ada sale al faro.' || char(10) || char(10) || 'Bruno resta sulla porta. Che cosa fai?' WHERE role = 'master'");
    });
    expect((await log(t.m)).table.groups.map((g: any) => [g.place, g.playing])).toEqual([["Faro", false], ["Osteria", true]]);
    let next: object = none, tells = "L'oste alza gli occhi. Che cosa fai?";
    const calls = mockLlm({ archivist: quiet, planner: () => next, narrator: () => tells });
    const no = await say(t.m, "Salgo in cima");
    expect(no.status).toBe(409);
    expect(JSON.stringify(no.data)).toContain("in scena l'altro gruppo (Bruno Neri)");
    expect((await call("POST", `/matches/${t.m}/messages`, { content: "", mode: "pass" }, as(KEY_A))).status).toBe(409);
    expect(calls).toHaveLength(0);
    expect((await say(t.m, "Quanto è alto il faro?", KEY_A, "oog")).status).toBeLessThan(300);
    await say(t.m, "Entro nell'osteria", KEY_B);
    await drainJobs(t.stub);
    // The Master has just asked Bruno what he does: the scene stays his (Riccardo, 01/01/2027).
    expect((await say(t.m, "Salgo in cima")).status).toBe(409);
    expect((await log(t.m)).table.groups.map((g: any) => g.playing)).toEqual([false, true]);
    // Then it comes to a point, and goes to Ada: the message says so, and asks her.
    next = { ...none, stacco: { a: "Ada", sospeso: "l'oste spegne il lume", ripresa: "Al faro Ada ha la mano sul corrimano. Sale?" } };
    tells = "L'oste spegne il lume. Bruno, che cosa fai?";
    await say(t.m, "Ordino da bere", KEY_B);
    await drainJobs(t.stub);
    expect(calls.filter((c) => c.role === "planner").at(-1)!.user).toContain("<altri_gruppi>\n- Ada Ferri (Faro)");
    const tellingUser = calls.filter((c) => c.role === "narrator").at(-1)!.user;
    expect(tellingUser).toContain("STACCO: con questo messaggio la scena di Bruno Neri resta in sospeso");
    expect(tellingUser).toContain("la scena passa a Ada Ferri (Faro)");
    const cut = (await log(t.m)).messages.filter((m: any) => m.role === "master").at(-1);
    expect(cut.meta).toMatchObject({ scene_for: ["Bruno Neri"], next_for: ["Ada Ferri"] });
    expect(cut.content).toBe("L'oste spegne il lume.\n\nAl faro Ada ha la mano sul corrimano. Sale?");
    expect((await say(t.m, "Bevo", KEY_B)).status).toBe(409);
    next = none;
    await say(t.m, "Salgo in cima");
    await drainJobs(t.stub);
    // And it stays hers.
    expect((await log(t.m)).messages.filter((m: any) => m.role === "master").at(-1).meta).toMatchObject({ scene_for: ["Ada Ferri"] });
    expect((await log(t.m)).table.groups.map((g: any) => g.playing)).toEqual([true, false]);
    // Undone, the word is where the cut had taken it.
    await call("POST", `/matches/${t.m}/turns/last/undo`, undefined, { admin: true });
    await call("POST", `/matches/${t.m}/turns/last/undo`, undefined, { admin: true });
    expect((await log(t.m)).table.groups.map((g: any) => g.playing)).toEqual([false, true]);
  });

  it("in a fight the scene is of the group that is in it", async () => {
    const t = await begin();
    await runInDurableObject(t.stub, (_i: MatchDO, s) => {
      setWorld(s.storage.sql, "scena.presenti", null, null, "admin");
      setWorld(s.storage.sql, "posizione.ada_ferri", { chi: "Ada Ferri", luogo: "Faro" }, null, "admin");
      setWorld(s.storage.sql, "posizione.bruno_neri", { chi: "Bruno Neri", luogo: "Osteria" }, null, "admin");
      setWorld(s.storage.sql, "combattimento.stato", { round: 1, indice: 0, ordine: [{ nome: "Bruno Neri", tipo: "pg", des: 50 }, { nome: "Cultista 1", tipo: "nemico", des: 40 }] }, null, "admin");
    });
    expect((await log(t.m)).table.groups).toMatchObject([{ who: ["Ada Ferri"], next: false }, { who: ["Bruno Neri"] }]);
    const no = await say(t.m, "Salgo in cima");
    expect(no.status).toBe(409);
    expect(JSON.stringify(no.data)).toContain("in scena l'altro gruppo (Bruno Neri)");
  });

  it("who has a nickname is where the archivist put them, not with everybody", async () => {
    const t = await begin();
    await runInDurableObject(t.stub, (_i: MatchDO, s) => {
      s.storage.sql.exec("UPDATE messages SET display_name = 'Ada “La Volpe” Ferri' WHERE character_id = ?", t.ada);
      s.storage.sql.exec("INSERT INTO messages (role, character_id, display_name, content, created_at, turn_id) VALUES ('player', ?, 'Ada “La Volpe” Ferri', 'Vado', '2026-12-29T10:00:00Z', 1)", t.ada);
      for (const k of Object.keys(loadWorld(s.storage.sql))) if (k.startsWith("posizione.") || k === "scena.presenti") setWorld(s.storage.sql, k, null, null, "admin");
      setWorld(s.storage.sql, "posizione.ada_ferri", { chi: "Ada “La Volpe” Ferri", luogo: "viale verso Punta Nera" }, null, "archivist");
      setWorld(s.storage.sql, "posizione.bruno_neri", { chi: "Bruno Neri", luogo: "stazione di Punta Nera" }, null, "archivist");
    });
    const groups = (await log(t.m)).table.groups;
    expect(groups.map((g: any) => [g.place, g.who.length])).toEqual(expect.arrayContaining([["viale verso Punta Nera", 1], ["stazione di Punta Nera", 1]]));
    expect(groups).toHaveLength(2);
  });

  it("the page opens with the last messages only, and asks for the older ones a block at a time", async () => {
    const t = await begin();
    await runInDurableObject(t.stub, (_i: MatchDO, s) => {
      for (let n = 0; n < 60; n++) s.storage.sql.exec("INSERT INTO messages (role, display_name, content, created_at, hidden) VALUES (?, 'Ada Ferri', ?, '2026-12-29T10:00:00Z', ?)", n % 3 ? "player" : "master", `Riga ${n}`, n === 50 ? 1 : 0);
    });
    const get = async (q: string) => (await call("GET", `/matches/${t.m}/messages?${q}`, undefined, as(KEY_A))).data;
    const all = (await get("after=0&limit=500")).messages.map((m: any) => m.id);
    const page = await get("last=15");
    expect(page.messages.map((m: any) => m.id)).toEqual(all.slice(-15));
    expect(page).toMatchObject({ earlier: all.length - 15, rolls: [] });
    expect(page.table).toBeTruthy();
    const block = await get(`before=${page.messages[0].id}&limit=30`);
    expect(Object.keys(block).sort()).toEqual(["earlier", "messages"]);
    expect(block.messages.map((m: any) => m.id)).toEqual(all.slice(-45, -15));
    expect(block.earlier).toBe(all.length - 45);
    // What the page has already is not sent again; the page of before still works.
    expect((await get(`after=${all.at(-1)}&last=15`)).messages).toEqual([]);
    expect((await get("after=0")).earlier).toBeUndefined();
    // Never without the Master's last one.
    await runInDurableObject(t.stub, (_i: MatchDO, s) => {
      for (let n = 0; n < 20; n++) s.storage.sql.exec("INSERT INTO messages (role, display_name, content, created_at) VALUES ('player', 'Ada Ferri', 'Aspetto', '2026-12-29T10:00:00Z')");
    });
    expect((await get("last=15")).messages[0].role).toBe("master");
    expect((await call("GET", `/matches/${t.m}/messages?before=99`, undefined, as("f".repeat(32)))).status).toBe(403);
  });

  it("dice still to throw keep the scene, and the play they were for is not forgotten", async () => {
    const t = await begin();
    await runInDurableObject(t.stub, (_i: MatchDO, s) => {
      setWorld(s.storage.sql, "posizione.ada_ferri", { chi: "Ada Ferri", luogo: "Faro" }, null, "admin");
      setWorld(s.storage.sql, "posizione.bruno_neri", { chi: "Bruno Neri", luogo: "Osteria" }, null, "admin");
      s.storage.sql.exec("UPDATE messages SET content = 'Il faro è buio. Che cosa fa Bruno?' WHERE role = 'master'");
    });
    let p = await log(t.m);
    expect(p.table.groups).toMatchObject([{ place: "Faro", playing: false }, { place: "Osteria", playing: true }]);
    // One group at a time: while Bruno has dice to throw, the scene is his.
    const roll = { ...none, richieste_tiro: [{ chi: "Bruno Neri", prova: "Stealth", se_riesce: "ruba la chiave dal bancone", se_fallisce: "l'oste gli afferra il polso" }] };
    mockLlm({ archivist: quiet, planner: roll, narrator: "Bruno allunga la mano. Che cosa fai?" });
    await say(t.m, "Allungo la mano verso il bancone", KEY_B);
    await drainJobs(t.stub);
    const calls = mockLlm({ archivist: quiet, planner: none, narrator: "Ada sale. Che cosa fai?" });
    p = await log(t.m);
    expect(p.messages.at(-1).meta.scene_for).toEqual(["Bruno Neri"]);
    expect((await say(t.m, "Salgo in cima")).status).toBe(409);
    expect(planners(calls)).toHaveLength(0);
    expect((await log(t.m)).table.groups).toMatchObject([{ place: "Faro", playing: false }, { place: "Osteria", playing: true }]);
    // He rolls: his answer, with his play still there, and there the Master cuts to her.
    let next: object = { ...none, stacco: { a: "Ada", sospeso: "", ripresa: "" } };
    const after = mockLlm({ archivist: quiet, planner: () => next, narrator: "Il vento gira. Che cosa fai?" });
    const dice = (await say(t.m, "/roll Stealth", KEY_B)).data.messages[0].roll;
    if (dice.status === "pending") await call("POST", `/matches/${t.m}/rolls/${dice.id}`, { choice: "accept" }, as(KEY_B));
    await drainJobs(t.stub);
    expect(planners(after)[0]).toMatch(/Bruno Neri: Allungo la mano verso il bancone\n {2}\(ha tirato/);
    next = none;
    expect((await say(t.m, "Salgo in cima")).status).toBeLessThan(300);
    await drainJobs(t.stub);
    expect(planners(after).at(-1)).toContain("Salgo in cima");
    expect(planners(after).at(-1)).not.toContain("(ha tirato: raccontala adesso");
  });

  it("a group that does nothing does not leave the other waiting for ever", async () => {
    const t = await begin();
    await runInDurableObject(t.stub, (_i: MatchDO, s) => {
      setWorld(s.storage.sql, "posizione.ada_ferri", { chi: "Ada Ferri", luogo: "Faro" }, null, "admin");
      setWorld(s.storage.sql, "posizione.bruno_neri", { chi: "Bruno Neri", luogo: "Osteria" }, null, "admin");
    });
    const calls = mockLlm({ archivist: quiet, planner: none, narrator: "Il vento gira. Che cosa fai?" });
    expect((await say(t.m, "Ordino da bere", KEY_B)).status).toBe(409);
    expect(planners(calls)).toHaveLength(0);
    await call("POST", `/matches/${t.m}/messages`, { content: "", mode: "pass" }, as(KEY_A));
    await drainJobs(t.stub);
    await say(t.m, "Ordino da bere", KEY_B);
    await drainJobs(t.stub);
    const told = (await log(t.m)).messages.filter((m: any) => m.role === "master").slice(-2);
    expect(told.map((m: any) => m.meta.scene_for)).toEqual([["Ada Ferri"], ["Bruno Neri"]]);
  });

  it("nobody starts talking without a reason; what is missed is flagged and decided by the admin too", async () => {
    const t = await begin();
    const old = { nome: "Il vecchio Ivo", perche: "torna a casa", porta_a: "sa della grotta" };
    const calls = mockLlm({ archivist: quiet, narrator: "Ada apre. Che cosa fate?", planner: (c: Call) => ({ ...none, battute: [{ testo: "Il vecchio Ivo si volta: «Una volta qui le barche sparivano»." }], trama: { passo: "fermo", perso: "La lettera è bruciata nel camino" },
      scopi: [{ ...old, ...(c.user.includes("<errore>") ? { spunto: "ha visto Ada forzare la porta" } : {}) }] }) });
    await say(t.m, "Apro la porta");
    await say(t.m, "Aspetto Ada", KEY_B);
    await drainJobs(t.stub);
    expect(planners(calls)).toHaveLength(2);
    expect(planners(calls)[1]).toContain("parla ai giocatori senza un motivo");
    expect(calls.find((c) => c.role === "narrator")!.user).toContain("si capisce da ciò che dice: ha visto Ada forzare la porta");
    const prep = (await call("GET", `/admin/matches/${t.m}/session-prep`)).data;
    expect(prep.drift).toMatchObject({ still: 1, hooks: [{ id: "a1", what: "La lettera è bruciata nel camino", state: "perso" }] });
    expect(JSON.stringify(await log(t.m))).not.toContain("bruciata nel camino");
    expect((await call("POST", `/admin/matches/${t.m}/hooks`, { id: "a1", decision: "recupera", how: "Una copia dal notaio" })).status).toBe(202);
    expect((await call("GET", `/admin/matches/${t.m}/session-prep`)).data.drift.hooks[0]).toMatchObject({ state: "recupera", how: "Una copia dal notaio", by: "admin" });
    expect((await call("POST", `/admin/matches/${t.m}/hooks`, { id: "a7", decision: "lascia" })).status).toBe(400);
  });
});

describe("the threads of the story, in a match (threads.ts)", () => {
  const quiet = { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] };
  it("go beat by beat: the planner knows the next one, the teller and the players never do, and a turn undone takes it back", async () => {
    const hook = "Il vecchio Ivo bussa alla porta del faro con la lanterna rotta e chiede aiuto";
    const filoni = [{ id: "f1", ruolo: "principale", nome: "La lanterna rotta", domanda: "Chi la accende?", posta: "Le barche si perdono", orologio: "", tappe: [
      { tipo: "aggancio", cosa: hook }, { tipo: "svolta", cosa: "SEGRETO-SVOLTA: la accende Ivo", credono: "che il faro sia vuoto", segnali: "Ivo odora di olio" }, { tipo: "climax", cosa: "SEGRETO-CLIMAX: la scala crolla" },
    ] }];
    const t = await setup("always");
    await call("PUT", `/admin/matches/${t.m}/scenario`, { scenario_id: await uploadLighthouse(t.c) });
    mockLlm({ master: "Il faro è buio. Cosa fate?", archivist: quiet, session_prep: { ...PREP, filoni } });
    await call("POST", `/admin/matches/${t.m}/start`);
    await drainJobs(t.stub);
    let next: object = {};
    const calls = mockLlm({ archivist: quiet, session_prep: { ...PREP, filoni }, narrator: "Il vento gira. Che cosa fate?", planner: () => ({ ...PLAN, richieste_tiro: [], ...next }) });
    const turn = async (text: string) => {
      await say(t.m, text);
      await call("POST", `/matches/${t.m}/messages`, { content: "", mode: "pass" }, as(KEY_B));
      await drainJobs(t.stub);
    };
    const planner = () => calls.filter((c) => c.role === "planner").at(-1)!.user;
    next = { battute: [{ testo: `${hook}.`, condizione: "sempre" }], tappa: { id: "t1", filone: "f1", fatto: hook }, guida: "cambio_scena", invito: "Restate qui, o salite alla lanterna?" };
    await turn("Apro la porta");
    expect(planner()).toMatch(/<copione>[\s\S]*PROSSIMA TAPPA \[t1\], aggancio/);
    expect(calls.filter((c) => c.role === "narrator").at(-1)!.user).toContain("LA PROPOSTA DEL MASTER AI GIOCATORI");
    next = { battute: [{ testo: "La scala scricchiola sotto i piedi di Ada", condizione: "sempre" }] };
    await turn("Salgo alla lanterna");
    expect(planner()).toMatch(/PROSSIMA TAPPA \[t2\], svolta[\s\S]*HAI PROPOSTO di cambiare scena/);
    for (const c of calls.filter((x) => x.role === "narrator")) expect(c.user).not.toMatch(/SEGRETO-(SVOLTA|CLIMAX)/);
    expect(JSON.stringify(await log(t.m))).not.toMatch(/SEGRETO-|La lanterna rotta/);
    expect(JSON.stringify((await call("GET", `/admin/matches/${t.m}/session-prep`)).data.threads)).toContain("La lanterna rotta");
    for (let i = 0; i < 2; i++) expect((await call("POST", `/matches/${t.m}/turns/last/undo`)).status).toBe(200);
    await drainJobs(t.stub);
    await turn("Resto sulla soglia");
    expect(planner()).toContain("PROSSIMA TAPPA [t1]");
  });
});

describe("god mode goes back in time and leaves director's notes (Riccardo, 22/12/2026)", () => {
  const quiet = { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] };
  const turns = (stub: DurableObjectStub) => runInDurableObject(stub, async (_i: unknown, state: DurableObjectState) =>
    state.storage.sql.exec("SELECT id, mode, status FROM turns ORDER BY id").toArray() as { id: number; mode: string; status: string }[]);
  it("rewinds to a message, the Master rewrites from there and follows the note at every turn", async () => {
    const { m, stub } = await setup("always");
    mockLlm({ master: "Il faro è buio. Cosa fate?", archivist: quiet });
    await call("POST", `/admin/matches/${m}/start`);
    await drainJobs(stub);
    const opening = (await log(m)).messages.findLast((x: any) => x.role === "master");
    const plan = { ...PLAN, richieste_tiro: [] };
    mockLlm({ planner: plan, narrator: "Ada sale le scale di corsa e trova subito il guardiano morto.", archivist: quiet });
    await say(m, "Salgo le scale");
    await say(m, "Resto di guardia", KEY_B);
    await drainJobs(stub);
    mockLlm({ planner: plan, narrator: "Il guardiano si alza: è il culto. Fine del capitolo.", archivist: quiet });
    await say(m, "Lo esamino");
    await say(m, "Lo copro", KEY_B);
    await drainJobs(stub);
    expect((await turns(stub)).filter((t) => t.status === "done").length).toBe(3);

    const calls = mockLlm({
      god: JSON.stringify({
        risposta: "Torno all'apertura e chiedo al Master di andare piano.",
        operazioni: [
          { tipo: "regia", id: "Ritmo", testo: "Più lento: descrivi il faro prima di far trovare il guardiano." },
          { tipo: "torna_a", messaggio: opening.id },
        ],
      }),
      master: "Il vento fischia tra le imposte del faro; sulle scale c'è sabbia bagnata. Cosa fate?",
      archivist: quiet,
    });
    expect((await call("POST", `/admin/matches/${m}/god`, { text: "riscrivi dall'apertura, più lento" })).status).toBe(202);
    await drainJobs(stub);
    const god = calls.find((x) => x.role === "god")!;
    expect(god.user).toContain(`[${opening.id}] master`);
    const ts = await turns(stub);
    expect(ts.map((t) => t.status)).toEqual(["done", "undone", "undone", "done", "done"]);
    const visible = (await log(m)).messages;
    expect(visible.some((x: any) => /guardiano/.test(x.content) && x.role === "master")).toBe(false);
    expect(visible.some((x: any) => x.content === "Salgo le scale")).toBe(false);
    const card = visible.findLast((x: any) => x.meta?.event?.kind === "god");
    expect(card.content).toContain(`storia riportata al messaggio ${opening.id}: 2 turni annullati`);
    const resume = calls.find((x) => x.role === "master")!;
    expect(resume.user).toContain("riportato la storia indietro");
    expect(resume.user).toContain("<regia>\n- [ritmo] Più lento");
    expect(visible.at(-1)).toMatchObject({ role: "master", content: expect.stringContaining("sabbia bagnata") });

    // The note stays for the next turns; a rewind cannot be undone; the note can be taken away.
    const next = mockLlm({ planner: plan, narrator: "Ada sale piano, gradino dopo gradino.", archivist: quiet });
    await say(m, "Salgo piano");
    await say(m, "La seguo", KEY_B);
    await drainJobs(stub);
    expect(next.find((x) => x.role === "planner")!.user).toContain("[ritmo] Più lento");
    expect(next.find((x) => x.role === "narrator")!.user).toContain("[ritmo] Più lento");
    expect((await call("POST", `/matches/${m}/turns/last/undo`)).status).toBe(200);
    expect((await call("POST", `/matches/${m}/turns/last/undo`)).status).toBe(200); // the resume
    expect((await call("POST", `/matches/${m}/turns/last/undo`)).status).toBe(400); // the rewind
    mockLlm({ god: JSON.stringify({ risposta: "Tolgo l'indicazione.", operazioni: [{ tipo: "togli_regia", id: "ritmo" }] }), master: "Il faro tace.", archivist: quiet });
    await call("POST", `/admin/matches/${m}/god`, { text: "togli l'indicazione sul ritmo" });
    await drainJobs(stub);
    expect((await call("GET", `/admin/matches/${m}/memory`)).data.world["regia.ritmo"]).toBeUndefined();
  });
});

describe("rounds of declarations and the Master resuming after a god correction (Riccardo, 20/12/2026)", () => {
  const quiet = { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] };
  const turns = (stub: DurableObjectStub) => runInDurableObject(stub, async (_i: unknown, state: DurableObjectState) =>
    state.storage.sql.exec("SELECT id, mode, status, actor_character_id FROM turns ORDER BY id").toArray() as { id: number; mode: string; status: string }[]);
  const place = (stub: DurableObjectStub, who: string, luogo: string) => runInDurableObject(stub, async (_i: unknown, state: DurableObjectState) => {
    state.storage.sql.exec("INSERT OR REPLACE INTO world_state (key, value_json) VALUES (?, ?)", `posizione.${who}`, JSON.stringify({ chi: who, luogo, momento: "notte" }));
  });

  it("waits for every player of the group, then answers all the actions in one turn; undo and regenerate keep the round", async () => {
    const { m, stub } = await setup("always");
    const calls = mockLlm({ master: "Il faro è buio. Cosa fate?", planner: { ...PLAN, richieste_tiro: [] }, archivist: quiet });
    await call("POST", `/admin/matches/${m}/start`);
    await drainJobs(stub);
    const n0 = (await turns(stub)).length;
    // Ada speaks first: the Master waits for Bruno, and everybody sees it.
    const a = await say(m, "Apro la porta del faro");
    expect(a.status).toBe(201);
    expect((await turns(stub)).length).toBe(n0);
    let d = await log(m);
    expect(d.round).toEqual([{ declared: ["Ada Ferri"], waiting: ["Bruno Neri"], rolls: false }]);
    expect(d.messages.some((x: { content: string }) => x.content === "Apro la porta del faro")).toBe(true);
    // Ada adds a line: still one round.
    expect((await say(m, "Tengo la torcia bassa")).status).toBe(201);
    // Bruno speaks: one turn with all three lines.
    const b = await say(m, "Resto fuori a fare la guardia", KEY_B);
    expect(b.status).toBe(202);
    await drainJobs(stub);
    const planner = calls.filter((x) => x.role === "planner").at(-1)!.user;
    expect(planner).toContain("Giro di azioni");
    expect(planner).toContain("Ada Ferri: Apro la porta del faro\nAda Ferri: Tengo la torcia bassa\nBruno Neri: Resto fuori a fare la guardia");
    // Neither of them is "another player's PC who does not act" in this turn.
    expect(planner).not.toMatch(/Bruno Neri è il PG di un altro giocatore/);
    d = await log(m);
    expect(d.round).toBeNull();
    const said = d.messages.filter((x: { role: string; turn_id: number | null }) => x.role === "player");
    expect(new Set(said.map((x: { turn_id: number | null }) => x.turn_id)).size).toBe(1);
    // Regenerate: the same round again, in a new turn.
    expect((await call("POST", `/matches/${m}/turns/last/regenerate`)).status).toBe(202);
    await drainJobs(stub);
    expect(calls.filter((x) => x.role === "planner").at(-1)!.user).toContain("Bruno Neri: Resto fuori a fare la guardia");
    d = await log(m);
    expect(d.messages.filter((x: { role: string }) => x.role === "player").length).toBe(3);
    // Undo: the whole round goes.
    await call("POST", `/matches/${m}/turns/last/undo`);
    d = await log(m);
    expect(d.messages.filter((x: { role: string }) => x.role === "player").length).toBe(0);
  });

  it("in a round, what every PC declared counts, not only the last one's (Ada's spell, Bruno last)", async () => {
    const { m, stub } = await setup("always");
    mockLlm({ master: "Il faro è buio. Cosa fate?", archivist: quiet });
    await call("POST", `/admin/matches/${m}/start`);
    await drainJobs(stub);
    let others = "";
    mockLlm({ archivist: quiet, planner: (c: { user: string }) => {
      others = /<altri_pg>([\s\S]*?)<\/altri_pg>/.exec(c.user)?.[1] ?? "";
      return { ...PLAN, richieste_tiro: [],
        incantesimi: [{ chi: "Ada Ferri", incantesimo: "Elder Sign", pm: 3, pot: 10, san: "1", primo_lancio: false, bersaglio: "", danno: "", effetto: "Il segno protegge la porta" }] };
    } });
    await say(m, "Lancio Elder Sign sulla porta");
    await say(m, "Faccio la guardia", KEY_B);
    await drainJobs(stub);
    const lines = (await log(m)).messages.map((x: { content: string }) => x.content);
    expect(lines.some((l: string) => l.startsWith("Ada Ferri lancia Elder Sign"))).toBe(true);
    expect(lines.some((l: string) => /^Ada Ferri: SAN \d+ → \d+ \(Elder Sign\)/.test(l))).toBe(true);
    // As a card (Riccardo, 20/12/2026): who, which value, from and to.
    const san = (await log(m)).messages.find((x: { content: string }) => /^Ada Ferri: SAN \d+ → \d+ \(Elder Sign\)/.test(x.content));
    expect(san.meta.event).toMatchObject({ kind: "stat", what: "san", who: "Ada Ferri", why: "Elder Sign" });
    // Bruno spoke last, so he is the turn's actor: Ada, who declared too, is in full among the others.
    expect(others).toContain("Ada Ferri");
    expect(others).toMatch(/CON\D{0,4}60/);
    // Its permanent POW: a sheet change for the admin to approve.
    expect(lines.some((l: string) => /^Ada Ferri: \S+ \d+ → \d+ per Elder Sign \(modifica della scheda da approvare\)/.test(l))).toBe(true);
  });

  it("a divided party: the word goes from one group to the other; someone can say to go on without the others", async () => {
    const { m, stub } = await setup("always");
    let cut: object | null = null;
    mockLlm({ master: "Il faro è buio. Cosa fate?", planner: () => ({ ...PLAN, richieste_tiro: [], stacco: cut }), archivist: quiet });
    await call("POST", `/admin/matches/${m}/start`);
    await drainJobs(stub);
    // Together: Ada waits for Bruno. A player cannot send the round without the others (play by post);
    // the admin can: the round goes as it is.
    expect((await say(m, "Salgo le scale")).status).toBe(201);
    expect((await call("POST", `/matches/${m}/turns/last/proceed`, undefined, as(KEY_B))).status).toBe(403);
    expect((await call("POST", `/matches/${m}/turns/last/proceed`)).status).toBe(202);
    await drainJobs(stub);
    expect((await log(m)).messages.at(-1).role).toBe("master");
    expect((await call("POST", `/matches/${m}/turns/last/proceed`)).status).toBe(400);
    // Apart: Ada in the lantern room, Bruno at the harbour. Each group goes on its own, one at a time (Riccardo,
    // 29/12/2026). The last message was for both: Ada has just played, so the scene is Bruno's, until the Master cuts.
    await place(stub, "ada_ferri", "Stanza della lanterna");
    await place(stub, "bruno_neri", "Porto");
    const n = (await turns(stub)).length;
    expect((await say(m, "Guardo dalla finestra")).status).toBe(409);
    expect((await turns(stub)).length).toBe(n);
    expect((await log(m)).table.groups).toMatchObject([{ who: ["Ada Ferri"], playing: false, next: false }, { who: ["Bruno Neri"], playing: true }]);
    expect((await say(m, "Chiedo al pescatore", KEY_B)).status).toBe(202);
    await drainJobs(stub);
    expect((await say(m, "Guardo dalla finestra")).status).toBe(409);
    cut = { a: "Ada Ferri", sospeso: "", ripresa: "" };
    expect((await say(m, "Salgo sulla barca", KEY_B)).status).toBe(202);
    await drainJobs(stub);
    cut = null;
    expect((await say(m, "Guardo dalla finestra")).status).toBe(202);
    await drainJobs(stub);
    expect((await turns(stub)).length).toBe(n + 3);
    // The Master's answer says whose scene it is (Riccardo, 20/12/2026); with the party together, nothing.
    const apart = (await log(m)).messages.filter((x: { role: string }) => x.role === "master").slice(-2);
    expect(apart.map((x: any) => x.meta.scene_for)).toEqual([["Bruno Neri"], ["Ada Ferri"]]);
    // Same place written differently (case, accents, punctuation): together again.
    await place(stub, "ada_ferri", "Porto.");
    await place(stub, "bruno_neri", "porto");
    expect((await say(m, "Raggiungo Bruno")).status).toBe(201);
    expect((await say(m, "Aspetto Ada", KEY_B)).status).toBe(202);
    await drainJobs(stub);
    expect((await log(m)).messages.findLast((x: { role: string }) => x.role === "master").meta?.scene_for).toBeUndefined();
    // A place inside the other (async test, 20/12/2026): the same group, the Master waits for both.
    await place(stub, "ada_ferri", "Biblioteca della Miskatonic University");
    await place(stub, "bruno_neri", "Portone di servizio della biblioteca della Miskatonic University");
    expect((await say(m, "Cosa vuole, buon uomo?")).status).toBe(201);
    expect((await log(m)).round).toEqual([{ declared: ["Ada Ferri"], waiting: ["Bruno Neri"], rolls: false }]);
  });

  it("play by post: «Non faccio nulla», everyone passing calls no Master, a PC without its player is still awaited", async () => {
    const { m, stub, bruno, c } = await setup("always");
    mockLlm({ master: "Il faro è buio. Cosa fate?", planner: { ...PLAN, richieste_tiro: [] }, archivist: quiet });
    await call("POST", `/admin/matches/${m}/start`);
    await drainJobs(stub);
    const pass = (key = KEY_A) => call("POST", `/matches/${m}/messages`, { mode: "pass" }, as(key));
    const n = (await turns(stub)).length;
    // Both pass: a notice in the chat, no turn, and the round starts again.
    expect((await pass()).status).toBe(201);
    expect((await log(m)).round).toEqual([{ declared: ["Ada Ferri"], waiting: ["Bruno Neri"], rolls: false }]);
    expect((await pass(KEY_B)).status).toBe(201);
    expect((await turns(stub)).length).toBe(n);
    const d = await log(m);
    expect(d.messages.at(-1)).toMatchObject({ role: "system" });
    expect(d.messages.at(-1).content).toContain("Nessuno fa niente");
    expect(d.round).toBeNull();
    // One passes, the other acts: the Master answers both, the pass included.
    const calls = mockLlm({ master: "Bruno sale da solo.", planner: { ...PLAN, richieste_tiro: [] }, archivist: quiet });
    await pass();
    expect((await say(m, "Salgo le scale", KEY_B)).status).toBe(202);
    await drainJobs(stub);
    expect((await turns(stub)).length).toBe(n + 1);
    const prompt = calls.find((c) => c.role === "planner")!.user;
    expect(prompt).toContain("Ada Ferri non fa nulla.");
    expect(prompt).toContain("Salgo le scale");
    // Bruno's player frees the seat: Bruno is still a PC of the party, and the round waits for him.
    expect((await call("POST", `/matches/${m}/seats/${bruno}/release`, undefined, as(KEY_B))).status).toBe(200);
    expect((await say(m, "Aspetto Bruno")).status).toBe(201);
    expect((await log(m)).round).toEqual([{ declared: ["Ada Ferri"], waiting: ["Bruno Neri"], rolls: false }]);
    // The party is fixed: a character outside it cannot be taken now; Bruno can be taken back.
    mockLlm({ extract: EXTRACTED });
    const carla = (await call("POST", `/admin/campaigns/${c}/characters`, { source_text: SOURCE.replace("ADA FERRI", "CARLA ROSSI") })).data.character.id as string;
    const late = await call("POST", `/matches/${m}/seats/${carla}/claim`, { display_name: "Marta" }, as(KEY_C));
    expect(late.status).toBe(400);
    expect((await call("POST", `/matches/${m}/seats/${bruno}/claim`, { display_name: "Marta" }, as(KEY_C))).status).toBe(200);
  });

  it("a roll for «tutti» goes to every PC of the group, and the items found go in the match inventory", async () => {
    const { m, stub, ada } = await setup("always");
    mockLlm({ master: "Il faro è buio. Cosa fate?", planner: { ...PLAN, richieste_tiro: [] }, archivist: quiet });
    await call("POST", `/admin/matches/${m}/start`);
    await drainJobs(stub);
    mockLlm({ master: "Un passo, sopra di voi.", planner: { ...PLAN, richieste_tiro: [{ chi: "tutti", prova: "Spot Hidden" }] },
      archivist: { ...quiet, oggetti: [{ chi: "Ada Ferri", azione: "prende", oggetto: "lanterna a olio", note: "trovata sul tavolo" }, { chi: "Bruno Neri", azione: "prende", oggetto: "proiettili .38", quantita: 6 }] } });
    await say(m, "Prendo la lanterna dal tavolo");
    await say(m, "Ricarico e ascolto", KEY_B);
    await drainJobs(stub);
    const d = await log(m);
    const master = d.messages.findLast((x: { role: string }) => x.role === "master");
    expect(master.meta.roll_requests.map((r: { character_name: string; args: string }) => [r.character_name, r.args])).toEqual([["Ada Ferri", "Spot Hidden"], ["Bruno Neri", "Spot Hidden"]]);
    const cards = d.messages.filter((x: { meta?: { event?: { kind: string } } }) => x.meta?.event?.kind === "item").map((x: { content: string }) => x.content);
    expect(cards).toEqual(["Ada Ferri prende: lanterna a olio (trovata sul tavolo).", "Bruno Neri prende: 6 × proiettili .38."]);
    const view = await call("GET", `/matches/${m}/characters/${ada}`, undefined, as(KEY_A));
    expect(view.data.items).toEqual([{ nome: "lanterna a olio", quantita: 1, note: "trovata sul tavolo" }]);
    // Used up: still listed, as gone; an undo takes the turn's items back.
    mockLlm({ master: "La lanterna si spegne.", planner: { ...PLAN, richieste_tiro: [] }, archivist: { ...quiet, oggetti: [{ chi: "Ada Ferri", azione: "perde", oggetto: "Lanterna a olio" }] } });
    await runInDurableObject(stub, async (i: MatchDO) => {
      i.rng = scriptedRng([2, 2, 2, 2, 2, 2, 2, 2]);
    });
    await say(m, "/roll Spot Hidden");
    await say(m, "/roll Spot Hidden", KEY_B);
    await drainJobs(stub);
    expect((await call("GET", `/matches/${m}/characters/${ada}`, undefined, as(KEY_A))).data.items).toEqual([{ nome: "lanterna a olio", quantita: 0, note: "trovata sul tavolo" }]);
    expect((await call("POST", `/matches/${m}/turns/last/undo`)).status).toBe(200);
    await drainJobs(stub);
    expect((await call("GET", `/matches/${m}/characters/${ada}`, undefined, as(KEY_A))).data.items[0].quantita).toBe(1);
  });

  it("the Master asks two players to roll: he answers once both have rolled, with both rolls", async () => {
    const { m, stub } = await setup("always");
    const calls = mockLlm({ master: "Qualcosa si muove sulle scale. Cosa fate?", archivist: quiet,
      planner: { ...PLAN, richieste_tiro: [{ chi: "Ada Ferri", prova: "Spot Hidden" }, { chi: "Bruno Neri", prova: "Spot Hidden" }] } });
    await call("POST", `/admin/matches/${m}/start`);
    await drainJobs(stub);
    await say(m, "Guardo in alto");
    await say(m, "Anch'io", KEY_B);
    await drainJobs(stub);
    await runInDurableObject(stub, async (i: MatchDO) => {
      i.rng = scriptedRng([2, 2, 2, 2, 2, 2, 2, 2]);
    });
    mockLlm({ master: "Vedete un'ombra.", archivist: quiet, planner: { ...PLAN, richieste_tiro: [] } });
    const n = (await turns(stub)).length;
    const r1 = await say(m, "/roll Spot Hidden");
    expect(r1.data.messages[0].roll.status).toBe("final");
    await drainJobs(stub);
    expect((await turns(stub)).length).toBe(n);
    expect((await log(m)).round).toEqual([{ declared: [], waiting: ["Bruno Neri"], rolls: true }]);
    const calls2 = mockLlm({ master: "Vedete un'ombra.", archivist: quiet, planner: { ...PLAN, richieste_tiro: [] } });
    await say(m, "/roll Spot Hidden", KEY_B);
    await drainJobs(stub);
    const t = (await turns(stub)).at(-1)!;
    expect(t).toMatchObject({ mode: "roll", status: "done" });
    const planner = calls2.find((x) => x.role === "planner")!.user;
    expect(planner).toContain("Tiri appena fatti");
    expect(planner.match(/Spot Hidden/g)!.length).toBeGreaterThanOrEqual(2);
    expect(calls.length).toBeGreaterThan(0);
  });

  it("after a god correction the Master takes note and goes on from the new state", async () => {
    const { m, stub } = await setup("always");
    mockLlm({ master: "Il faro è buio. Cosa fate?", archivist: quiet });
    await call("POST", `/admin/matches/${m}/start`);
    await drainJobs(stub);
    const calls = mockLlm({
      god: JSON.stringify({ risposta: "Sposto la scena.", operazioni: [{ tipo: "mondo", chiave: "scena.luogo", valore: "Cripta sotto il faro" }] }),
      master: "La cripta è fredda e umida; l'acqua gocciola dalle volte. Cosa fate?",
      archivist: quiet,
    });
    expect((await call("POST", `/admin/matches/${m}/god`, { text: "la scena si sposta nella cripta sotto il faro" })).status).toBe(202);
    await drainJobs(stub);
    const ts = await turns(stub);
    expect(ts.slice(-2).map((x) => [x.mode, x.status])).toEqual([["god", "done"], ["resume", "done"]]);
    const resume = calls.find((x) => x.role === "master")!;
    expect(resume.user).toContain("la scena si sposta nella cripta sotto il faro");
    expect(resume.user).toContain("scena.luogo");
    expect(resume.user).toContain("Riprendi la narrazione da qui");
    // No planner: the resume narrates, it does not act for anyone.
    expect(calls.some((x) => x.role === "planner")).toBe(false);
    expect((await log(m)).messages.at(-1)).toMatchObject({ role: "master", content: expect.stringContaining("cripta") });
    // An enemy written as it reads, with its specials as plain text: the server's own record (spell test).
    mockLlm({ god: JSON.stringify({ risposta: "Metto Elia Moro.", operazioni: [{ tipo: "mondo", chiave: "nemici.Elia Moro", valore: { nome: "Elia Moro", pf: "12", speciali: "cultista", arma: "coltello 1d4" } }] }), archivist: quiet });
    await call("POST", `/admin/matches/${m}/god`, { text: "c'è Elia Moro" });
    await drainJobs(stub);
    let world = (await call("GET", `/admin/matches/${m}/memory`)).data.world;
    expect(world["nemici.elia_moro"]).toMatchObject({ nome: "Elia Moro", pf: 12, pf_max: 12, note: "cultista", stato: "illeso" });
    expect(world["nemici.elia_moro"].speciali).toBeUndefined();
    // "nemici = {}" empties the group instead of writing a key "nemici".
    mockLlm({ god: JSON.stringify({ risposta: "Tolgo i nemici.", operazioni: [{ tipo: "mondo", chiave: "nemici", valore: {} }] }), archivist: quiet });
    await call("POST", `/admin/matches/${m}/god`, { text: "togli i nemici" });
    await drainJobs(stub);
    world = (await call("GET", `/admin/matches/${m}/memory`)).data.world;
    expect(Object.keys(world).filter((k) => k.startsWith("nemici"))).toEqual([]);
    // A correction that changes nothing: no resume.
    mockLlm({ god: JSON.stringify({ risposta: "Non c'è niente da cambiare.", operazioni: [] }) });
    await call("POST", `/admin/matches/${m}/god`, { text: "va tutto bene così" });
    await drainJobs(stub);
    expect((await turns(stub)).at(-1)!.mode).toBe("god");
  });
});

describe("three planning levels: short, medium and long term (Riccardo, 22/12/2026)", () => {
  it("the long term reads the whole story, sets fronts the archivist moves on, and the other levels follow it", async () => {
    const { c, m, stub } = await setup();
    const sid = await uploadLighthouse(c);
    await call("PUT", `/admin/matches/${m}/scenario`, { scenario_id: sid });
    let advance = 0;
    let deviate = false;
    const calls = mockLlm({
      master_plan: {
        punto_della_storia: "I PG sono al faro", agende_png: [{ nome: "Il guardiano", agenda: "Vuole restare nascosto" }],
        orologi: [{ nome: "Il guardiano si sveglia", passi_fatti: 0, passi_totali: 3, cosa_succede_alla_fine: "Scende la scala", avanza_quando: "i PG fanno rumore", segnali: ["passi in alto"] }],
        fili_pg: [{ pg: "Ada Ferri", filo: "Il giornale", prossimo_aggancio: "Un vecchio articolo sul faro" }],
        indicazioni_medio: ["La scala deve far paura"], indicazioni_turno: ["Fai sentire un passo dall'alto"], ritmo: "lento",
      },
      session_prep: () => (deviate ? { ...PREP, rifare_lungo_termine: { serve: true, motivo: "il guardiano è morto" } } : PREP),
      archivist: () => ({ fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [], fronti: advance ? [{ id: "il_guardiano_si_sveglia", passi: advance, motivo: "rumore" }] : [] }),
    });
    await call("POST", `/admin/matches/${m}/start`);
    await drainJobs(stub);
    // The long term: the scenario and the story, more room to answer, its clocks in the world as fronts.
    const long = calls.find((x) => x.role === "master_plan")!;
    expect(long.user).toContain("[§2] The keeper, believed dead");
    expect(long.user).toContain("<pg>");
    expect(long.body.max_tokens).toBe(24_000);
    expect(long.body.reasoning_effort).toBe("max");
    let world = (await call("GET", `/admin/matches/${m}/memory`)).data.world;
    expect(world["fronte.il_guardiano_si_sveglia"]).toMatchObject({ passi_fatti: 0, passi_totali: 3, avanza_quando: "i PG fanno rumore" });

    // Short term: the hints for now, the agendas and the fronts; the archivist moves a front on (undone with the turn).
    advance = 1;
    await say(m, "Sbatto la porta");
    await drainJobs(stub);
    const turn = calls.filter((x) => x.role === "master").at(-1)!.user;
    expect(turn).toContain("<lungo_termine>\nPunto della storia: I PG sono al faro\n- Fai sentire un passo dall'alto");
    expect(turn).toContain("Aggancio per Ada Ferri: Un vecchio articolo sul faro");
    expect(turn).toContain("<fronti>\n- [il_guardiano_si_sveglia] Il guardiano si sveglia: 0/3");
    world = (await call("GET", `/admin/matches/${m}/memory`)).data.world;
    expect(world["fronte.il_guardiano_si_sveglia"].passi_fatti).toBe(1);
    expect(world["fronte.il_guardiano_si_sveglia"].passi_totali).toBe(3);
    // A front that moved on refreshes the medium term (after PREP_MIN_TURNS); the admin view shows the count.
    expect((await call("GET", `/admin/matches/${m}/master-plan`)).data.fronts).toEqual([expect.objectContaining({ id: "il_guardiano_si_sveglia", passi_fatti: 1 })]);
    await call("POST", `/matches/${m}/turns/last/undo`, undefined, as(KEY_A));
    world = (await call("GET", `/admin/matches/${m}/memory`)).data.world;
    expect(world["fronte.il_guardiano_si_sveglia"].passi_fatti).toBe(0);

    // A front at its end: the long term rethinks, then the medium term gets the new plan at once.
    advance = 2;
    await say(m, "Sbatto la porta");
    await drainJobs(stub);
    await say(m, "Urlo verso l'alto");
    await drainJobs(stub);
    let plan = (await call("GET", `/admin/matches/${m}/master-plan`)).data;
    expect(plan.versions[0].trigger).toBe("front");
    const prepAfter = calls.filter((x) => x.role === "session_prep").at(-1)!;
    expect(prepAfter.user).toContain("<lungo_termine>");
    expect(prepAfter.user).toContain("La scala deve far paura");
    expect(prepAfter.user).toContain("<fronti>");
    expect((await call("GET", `/admin/matches/${m}/session-prep`)).data.prep.trigger).toBe("lungo_termine");

    // The medium term says the story left the long-term plan: the long term is redone, once (no loop).
    deviate = true;
    advance = 0;
    const before = calls.filter((x) => x.role === "master_plan").length;
    await call("POST", `/admin/matches/${m}/session-prep`, { notes: "" });
    await drainJobs(stub);
    plan = (await call("GET", `/admin/matches/${m}/master-plan`)).data;
    expect(plan.versions[0].trigger).toBe("deviation");
    expect(calls.filter((x) => x.role === "master_plan")).toHaveLength(before + 1);
    expect(calls.filter((x) => x.role === "master_plan").at(-1)!.user).toContain("il guardiano è morto");

    // God mode speaks to the long term.
    deviate = false;
    vi.restoreAllMocks();
    const calls2 = mockLlm({ god: { risposta: "Fatto.", operazioni: [{ tipo: "piano", id: "guardiano", testo: "Il guardiano deve sopravvivere fino alla fine" }] } });
    await call("POST", `/admin/matches/${m}/god`, { text: "il guardiano non deve morire" });
    await drainJobs(stub);
    expect((await call("GET", `/admin/matches/${m}/master-plan`)).data.versions[0].trigger).toBe("god");
    expect(calls2.find((x) => x.role === "master_plan")!.user).toContain("<indicazioni_admin>\n- [guardiano] Il guardiano deve sopravvivere fino alla fine");
  });
});

describe("every play changes the scene, nothing is said twice, stuck scenes move (Riccardo, 23/12/2026)", () => {
  const quiet = { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] };
  const plain = { ...PLAN, richieste_tiro: [], intento_scena: "" };
  const lastMaster = async (m: string) => (await log(m)).messages.findLast((x: any) => x.role === "master");
  const turnOf = async (m: string, n: number) => JSON.parse((await call("GET", `/admin/matches/${m}/turns/${n}/backstage`)).data.turn.plan_json);

  it("a plan where a play leaves everything as it was is written again", async () => {
    const { m, stub } = await setup("always");
    let n = 0;
    const calls = mockLlm({
      planner: () => {
        n++;
        if (n === 1) return { ...plain, giocate: [] };
        if (n === 2) return { ...plain, giocate: [{ chi: "Ada Ferri", cosa_cambia: "Il guardiano ripete che il faro è chiuso" }] };
        return { ...plain, giocate: [{ chi: "Ada Ferri", cosa_cambia: "Il guardiano cede e le porge una chiave arrugginita" }] };
      },
      narrator: "Il guardiano sbuffa e le porge una chiave arrugginita.", archivist: quiet,
    });
    await say(m, "Chiedo al guardiano di farmi entrare");
    await call("POST", `/matches/${m}/messages`, { content: "", mode: "pass" }, as(KEY_B));
    await drainJobs(stub);
    const planners = calls.filter((x) => x.role === "planner");
    expect(planners).toHaveLength(3);
    expect(planners[1]!.user).toContain("in \"giocate\" manca Ada Ferri");
    expect(planners[2]!.user).toContain("la giocata di Ada Ferri lascia la scena com'era");
    expect(calls.find((x) => x.role === "narrator")!.user).toContain("· Ada Ferri: Il guardiano cede e le porge una chiave arrugginita");
  });

  it("the narrator who repeats writes again, and what is left of the repeats is cut", async () => {
    const { m, stub } = await setup("always");
    const pass = () => call("POST", `/matches/${m}/messages`, { content: "", mode: "pass" }, as(KEY_B));
    const clock = "Sopra il banco l'orologio resta fermo su un'ora sbagliata. Il guardiano batte il timbro sul registro delle navi.";
    mockLlm({ planner: plain, narrator: clock, archivist: quiet });
    await say(m, "Mi guardo intorno");
    await pass();
    await drainJobs(stub);
    let n = 0;
    const calls = mockLlm({
      planner: { ...plain, dettagli: ["L'orologio sopra il banco, fermo su un'ora sbagliata", "Una lanterna rotta sotto il tavolo"] },
      narrator: () => (n++ ? "Ada trova una lanterna rotta sotto il tavolo. Il guardiano batte il timbro sul registro delle navi." : `${clock} Ada cerca.`),
      archivist: quiet,
    });
    await say(m, "Cerco sotto il tavolo");
    await pass();
    await drainJobs(stub);
    const narrators = calls.filter((x) => x.role === "narrator");
    expect(narrators).toHaveLength(2);
    expect(narrators[0]!.user).not.toContain("· L'orologio sopra il banco");
    expect(narrators[1]!.user).toContain("ripeteva frasi che i giocatori hanno già letto");
    expect((await lastMaster(m)).content).toBe("Ada trova una lanterna rotta sotto il tavolo.\n\nChe cosa fate?");
    expect((await turnOf(m, 2)).repeated).toHaveLength(2);
  });

  it("after many turns in the same scene the Master asks whether to go on, once in a while", async () => {
    const { m, stub } = await setup("always");
    const texts: string[] = [];
    let plannerAsked = "";
    for (let i = 0; i < 12; i++) {
      const calls = mockLlm({ planner: { ...plain, ...(i === 11 ? { guida: "salto", invito: "Saltiamo a domattina?" } : {}) }, narrator: `Succede ${"abcdefghijkl"[i]!.repeat(6)} nel faro.`, archivist: quiet });
      await say(m, `Provo la strada numero ${i}`);
      await call("POST", `/matches/${m}/messages`, { content: "", mode: "pass" }, as(KEY_B));
      await drainJobs(stub);
      texts.push((await lastMaster(m)).content);
      if (i === 10) plannerAsked = calls.find((x) => x.role === "planner")!.user;
    }
    expect(plannerAsked).toContain("LA SCENA È IMPANTANATA");
    // One question only, at the end: the plain invitation, the server's proposal when the plan makes none, the plan's own.
    expect(texts.map((t) => t.split("\n\n").slice(1))).toEqual([...Array(10).fill(["Che cosa fate?"]), ["Volete fare ancora qualcosa qui, o passiamo oltre?"], ["Saltiamo a domattina?"]]);
  });
});

describe("daily reminder (Riccardo, 23/12/2026)", () => {
  it("waits for the morning, Italian time", () => {
    const noon = Date.parse("2027-01-10T11:00:00Z");
    expect(dayTime(noon)).toBe(noon);
    expect(new Date(dayTime(Date.parse("2027-01-10T21:05:00Z"))).toISOString()).toBe("2027-01-11T08:00:00.000Z");
    expect(new Date(dayTime(Date.parse("2027-07-10T03:20:00Z"))).toISOString()).toBe("2027-07-10T07:00:00.000Z");
  });

  it("reaches only who is missing, every 24 hours, never at night, and stops after a week", async () => {
    const { m, stub } = await setup();
    const key = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
    const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const p256dh = b64u(new Uint8Array((await crypto.subtle.exportKey("raw", key.publicKey)) as ArrayBuffer));
    for (const [who, k] of [["ada", KEY_A], ["bruno", KEY_B]] as const) {
      await call("POST", "/push/subscribe", { endpoint: `https://fcm.googleapis.com/fcm/send/${who}`, keys: { p256dh, auth: b64u(crypto.getRandomValues(new Uint8Array(16))) } }, as(k));
    }
    mockLlm({ master: "Il faro è buio." });
    expect((await call("POST", `/admin/matches/${m}/start`)).status).toBeLessThan(300);
    await drainJobs(stub);
    const at = () => runInDurableObject(stub, (_i: unknown, state: DurableObjectState) => Number(state.storage.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'remind_at'").toArray()[0]?.value || 0));
    const fire = async (time: string) => {
      vi.useFakeTimers({ toFake: ["Date"], now: Date.parse(time) });
      try {
        await runInDurableObject(stub, (i: unknown) => (i as { alarm(): Promise<void> }).alarm());
      } finally {
        vi.useRealTimers();
      }
    };
    expect(await at()).toBeGreaterThan(Date.now() + 23 * 3_600_000);
    // Ada has spoken: the round waits for Bruno.
    expect((await say(m, "Salgo la scala")).status).toBe(201);
    pushed.length = 0;
    await drainJobs(stub);
    expect(pushed).toHaveLength(0); // not yet
    await fire("2027-06-10T01:00:00Z"); // 3 in the morning
    expect(pushed).toHaveLength(0);
    expect(new Date(await at()).toISOString()).toBe("2027-06-10T07:00:00.000Z");
    await fire("2027-06-10T07:00:00Z");
    expect(pushed.map((p) => p.url)).toEqual(["https://fcm.googleapis.com/fcm/send/bruno"]);
    await fire("2027-06-10T12:00:00Z"); // the same day: nothing more
    expect(pushed).toHaveLength(1);
    for (let d = 11; d < 22; d++) await fire(`2027-06-${d}T10:00:00Z`);
    expect(pushed).toHaveLength(7);
    expect(await at()).toBe(0);
  });
});

describe("what two whole trial games went wrong on (1/1/2027)", () => {
  it("a preparation whose thinking has run away is thought again with less, not written without", async () => {
    const t = await setup("always");
    await call("PUT", `/admin/matches/${t.m}/scenario`, { scenario_id: await uploadLighthouse(t.c) });
    const calls = mockLlm({ master: "Il faro è buio. Cosa fate?", session_prep: (c: Call) => ((c.body as { reasoning_effort: string }).reasoning_effort === "max" ? "" : PREP) });
    await call("POST", `/admin/matches/${t.m}/start`);
    await drainJobs(t.stub);
    expect(calls.filter((c) => c.role === "session_prep").map((c) => (c.body as { reasoning_effort: string }).reasoning_effort)).toEqual(["max", "high"]);
  });

  const quiet = { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] };
  const masters = async (m: string) => (await log(m)).messages.filter((x: { role: string }) => x.role === "master");

  it("a roll that is not on the sheet is asked again with what there is; still wrong, it is Luck", async () => {
    const { m, stub } = await setup("always");
    const asks = (prova: string) => ({ ...PLAN, richieste_tiro: [{ ...PLAN.richieste_tiro[0], prova }] });
    let calls = mockLlm({ planner: (c: Call) => asks(c.user.includes("non può tirare") ? "Stealth" : "Ventriloquio"), archivist: quiet });
    await say(m, "Imito la voce del guardiano");
    await drainJobs(stub);
    expect((await masters(m)).at(-1).meta.roll_requests[0].args).toBe("Stealth");
    expect(calls.filter((c) => c.role === "planner").at(-1)!.user).toMatch(/Ada Ferri non può tirare «Ventriloquio»[\s\S]*Spot Hidden/);
    vi.restoreAllMocks();
    const other = await setup("always");
    calls = mockLlm({ planner: asks("Ventriloquio"), archivist: quiet });
    await say(other.m, "Imito la voce del guardiano");
    await drainJobs(other.stub);
    expect((await masters(other.m)).at(-1).meta.roll_requests[0].args).toMatch(/Luck|Fortuna/);
  });

  it("Luck makes it a success for the Master too, and a plan that tells it as a failure is sent back", async () => {
    const { m, stub } = await setup("always");
    let calls = mockLlm({ planner: PLAN, archivist: quiet });
    await say(m, "Entro piano");
    await drainJobs(stub);
    await runInDurableObject(stub, async (i: MatchDO) => { i.rng = scriptedRng([5, 5]); }); // 44 or so, against 40
    calls = mockLlm({
      planner: (c: Call) => ({ ...PLAN, richieste_tiro: [], esiti_tiri: [{ chi: "Ada Ferri", prova: "Stealth", esito: c.user.includes("al contrario") ? "successo" : "fallimento", cosa_cambia: "Ada arriva alla scala senza essere sentita" }] }),
      archivist: quiet, narrator: "Ada è alla scala. Che cosa fa?",
    });
    const r = (await say(m, "/roll Stealth")).data.messages[0].roll;
    expect(r.status).toBe("pending");
    expect((await call("POST", `/matches/${m}/rolls/${r.id}`, { choice: "luck", level: "regular" }, as(KEY_A))).status).toBeLessThan(300);
    await drainJobs(stub);
    const asked = calls.filter((c) => c.role === "planner").map((c) => c.user);
    expect(asked[0]).toMatch(/Ada Ferri, Stealth[^:]*: riuscito\. DECISO PRIMA DEI DADI, succede adesso: Ada arriva alla scala senza essere sentita/);
    expect(asked[0]).toContain("il risultato che vale è RIUSCITO");
    expect(asked.at(-1)).toContain("il piano lo racconta al contrario");
  });

  it("a fight that was a beat closes it; a name not told yet stays hidden; the hour says the light", async () => {
    const t = await setup("always");
    const filoni = [{ id: "f1", ruolo: "principale", nome: "Il guardiano", domanda: "Chi è?", posta: "Le barche", orologio: "", tappe: [
      { tipo: "aggancio", cosa: "Il guardiano sbarra la scala e cerca lo scontro", si_compie: "lotta: Il guardiano" }, { tipo: "climax", cosa: "La lanterna si riaccende da sola" },
    ] }];
    const prep = { ...PREP, filoni, scene: [{ ...PREP.scene[0], png: [{ nome: "Elio Conti", noto_come: "il vecchio", vuole: "", reazioni: "" }] }, ...PREP.scene.slice(1)] };
    await call("PUT", `/admin/matches/${t.m}/scenario`, { scenario_id: await uploadLighthouse(t.c) });
    mockLlm({ master: "Il faro è buio. Cosa fate?", archivist: quiet, session_prep: prep });
    await call("POST", `/admin/matches/${t.m}/start`);
    await drainJobs(t.stub);
    let next: object = { nemici: [{ nome: "Il guardiano", pf_max: 12, des: 10 }], combattimento: { azione: "inizia", combattenti: [] }, tempo: { minuti: 5, adesso: "1927-05-03T23:10" } };
    const calls = mockLlm({ archivist: quiet, session_prep: prep, narrator: "Elio Conti scende la scala. Che cosa fa Ada?", planner: () => ({ ...PLAN, richieste_tiro: [], ...next }) });
    await say(t.m, "Lo affronto");
    await call("POST", `/matches/${t.m}/messages`, { content: "", mode: "pass" }, as(KEY_B));
    await drainJobs(t.stub);
    next = { combattimento: { azione: "finisce", combattenti: [] } };
    await say(t.m, "Abbasso il coltello");
    await drainJobs(t.stub);
    const world = (await call("GET", `/admin/matches/${t.m}/memory`)).data.world;
    expect(JSON.stringify(world.filoni ?? world)).toMatch(/Scontro con Il guardiano/);
    const all = (await masters(t.m)).map((x: { content: string }) => x.content).join("\n");
    expect(all).toContain("Il vecchio scende la scala");
    expect(all).not.toContain("Conti");
    next = {};
    await say(t.m, "Guardo il mare");
    await call("POST", `/matches/${t.m}/messages`, { content: "", mode: "pass" }, as(KEY_B));
    await drainJobs(t.stub);
    expect(calls.filter((c) => c.role === "narrator").at(-1)!.user).toContain("è notte: buio, luci artificiali");
  });
});

describe("recovering Luck (rulebook p. 99; Riccardo, 02/01/2027: every 30 turns, no pause needed)", () => {
  const quiet = { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] };
  type Stub = Awaited<ReturnType<typeof setup>>["stub"];
  const past = (stub: Stub, n: number, mode = "narrative") => runInDurableObject(stub, async (_i: unknown, state: DurableObjectState) => {
    for (let k = 0; k < n; k++) state.storage.sql.exec("INSERT INTO turns (status, mode, actor_character_id, step, started_at, archive_status) VALUES ('done', ?, '', 'done', ?, 'done')", mode, new Date().toISOString());
  });
  const dice = (stub: Stub, faces: number[]) => runInDurableObject(stub, async (i: MatchDO) => { i.rng = scriptedRng(faces); });
  const recover = (m: string, key: string) => call("POST", `/matches/${m}/luck`, undefined, as(key));
  const luckOf = async (m: string, id: string, key: string) => (await call("GET", `/matches/${m}/characters/${id}`, undefined, as(key))).data;

  it("after 30 turns each player may roll once, when they like; the next comes 30 turns later and does not add up", async () => {
    const { m, ada, bruno, stub } = await setup();
    await past(stub, 1, "opening");
    await past(stub, 28);
    const calls = mockLlm({ master: "Il molo è buio. Che cosa fate?", archivist: quiet });
    const turn = async () => {
      await say(m, "Guardo il molo");
      await call("POST", `/matches/${m}/messages`, { content: "", mode: "pass" }, as(KEY_B));
      await drainJobs(stub);
    };
    await turn(); // 29: not yet
    expect((await log(m)).table.luck).toEqual([]);
    expect((await recover(m, KEY_A)).status).toBe(400);
    await turn(); // 30
    let now = await log(m);
    expect([...now.table.luck].sort()).toEqual([ada, bruno].sort());
    expect(now.messages.filter((x: { meta?: { event?: { kind: string } } }) => x.meta?.event?.kind === "luck_offer")).toHaveLength(1);
    expect(now.turn.status).toBe("done"); // the game does not wait

    // Luck 55: 82 is over it, and the 1d10 gives 7. One check each.
    await dice(stub, [82, 7]);
    const won = await recover(m, KEY_A);
    expect(won.data.messages[0]).toMatchObject({ content: "Ada Ferri, recupero della Fortuna: 1d100 = 82, sopra 55 → +7 (Fortuna 55 → 62).", meta: { event: { kind: "luck_check", from: 55, to: 62, roll: 82 } } });
    expect((await recover(m, KEY_A)).status).toBe(400);
    const sheet = await luckOf(m, ada, KEY_A);
    expect(sheet.state["derivati.luck"]).toBe(62);
    expect(sheet.history[0]).toMatchObject({ key: "derivati.luck", source: "luck", reason: "Recupero della Fortuna" });
    expect((await log(m)).table.luck).toEqual([bruno]);
    expect((await recover(m, KEY_C)).status).toBeGreaterThanOrEqual(400); // no seat

    // The Master goes on without a word of it.
    await turn();
    expect(calls.filter((c) => c.role === "master").at(-1)!.user).not.toMatch(/recupero della Fortuna/i);

    // Bruno has not rolled: 30 turns later he has one, not two. Equal to the score is not over it.
    await past(stub, 28);
    await turn();
    now = await log(m);
    expect([...now.table.luck].sort()).toEqual([ada, bruno].sort());
    await dice(stub, [55]);
    expect((await recover(m, KEY_B)).data.messages[0].content).toBe("Bruno Neri, recupero della Fortuna: 1d100 = 55, non supera 55: la Fortuna resta 55.");
    expect((await luckOf(m, bruno, KEY_B)).state["derivati.luck"]).toBe(55);
    expect((await recover(m, KEY_B)).status).toBe(400);
  });

  it("never over 99, and never down", () => {
    expect(luckCheck(95, scriptedRng([100, 9]))).toEqual({ roll: 100, gain: 4, from: 95, to: 99 });
    expect(luckCheck(99, scriptedRng([100, 9]))).toMatchObject({ gain: 0, to: 99 });
    expect(luckCheck(8, scriptedRng([37, 6]))).toMatchObject({ gain: 6, to: 14 });
  });
});

describe("what a scenario teaches (rulebook p. 94; Riccardo, 02/01/2027: only when it is over)", () => {
  const quiet = { fatti: [], operazioni_stato: [], schede_entita: [], operazioni_personaggio: [], proposte_scheda: [] };
  const over = (m: string, yes: boolean) => call("PUT", `/admin/matches/${m}/scenario-over`, { over: yes });
  const grow = (m: string, key: string) => call("POST", `/matches/${m}/growth`, undefined, as(key));
  const sheetOf = async (m: string, id: string, key: string) => (await call("GET", `/matches/${m}/characters/${id}`, undefined, as(key))).data;
  const valueOf = (v: { sheet: { groups: { key: string; rows?: { name: string; value: number; half: number }[] }[] } }, name: string) => v.sheet.groups.find((g) => g.key === "abilita")!.rows!.find((r) => r.name === name)!;

  it("the skills used with success get a tick, and grow once, after the admin has said the scenario is over", async () => {
    const t = await setup();
    const { m, ada, bruno, stub } = t;
    await call("PUT", `/admin/matches/${m}/scenario`, { scenario_id: await uploadLighthouse(t.c) });
    const calls = mockLlm({ master: "Il faro è buio. Che cosa fate?", archivist: quiet, session_prep: PREP });
    expect((await over(m, true)).status).toBe(400); // not begun
    await call("POST", `/admin/matches/${m}/start`);
    await drainJobs(stub);
    const roll = async (what: string, faces: number[]) => {
      // Straight to the dice: the Master of this test asks for none.
      const r = await runInDurableObject(stub, async (i: MatchDO, state: DurableObjectState) => {
        i.rng = scriptedRng(faces);
        const seat = state.storage.sql.exec("SELECT * FROM seats WHERE character_id = ?", ada).one();
        return (await (i as unknown as { roll: (seat: unknown, args: string) => Promise<{ roll: { id: number; outcome: string; status: string } }> }).roll(seat, what)).roll;
      });
      await drainJobs(stub);
      return r;
    };
    expect((await roll("Stealth", [1, 3])).outcome).toBe("success"); // 20 or so against 40
    await roll("Stealth", [1, 3]); // twice is one tick
    await roll("Spot Hidden bonus 1", [1, 3, 3]); // a bonus die: nothing learnt
    await roll("CON", [1, 3]); // a characteristic has no tick
    const bad = await roll("Library Use", [1, 8]); // 70 or so against 60: failed, then bought with Luck
    expect(bad.status).toBe("pending");
    expect((await call("POST", `/matches/${m}/rolls/${bad.id}`, { choice: "luck", level: "regular" }, as(KEY_A))).status).toBe(200);
    await drainJobs(stub);

    let v = await sheetOf(m, ada, KEY_A);
    expect(v.growth).toEqual({ ticks: [{ name: "Stealth", value: 40, names: ["Stealth", "Stealth"] }], open: false, done: false });
    expect((await grow(m, KEY_A)).data.message).toBe("le abilità crescono solo quando lo scenario è concluso");
    expect((await over(m, true)).status).toBe(200);
    expect((await over(m, true)).status).toBe(400);
    expect((await over(m, false)).status).toBe(200); // nobody has rolled: it goes on
    expect((await grow(m, KEY_A)).status).toBe(400);
    await over(m, true);
    expect((await log(m)).table).toMatchObject({ over: true, looks_over: false });
    // What comes after the end does not count.
    await roll("Library Use", [1, 3]);
    v = await sheetOf(m, ada, KEY_A);
    expect(v.growth).toMatchObject({ ticks: [{ name: "Stealth" }], open: true });

    await runInDurableObject(stub, async (i: MatchDO) => { i.rng = scriptedRng([68, 3]); });
    const won = await grow(m, KEY_A);
    expect(won.data.messages[0]).toMatchObject({ content: "Ada Ferri, crescita delle abilità: Stealth 40 → 43 (1d100: 68).", meta: { event: { kind: "growth_roll", skills: [{ name: "Stealth", roll: 68, from: 40, to: 43 }], sanity: 0 } } });
    v = await sheetOf(m, ada, KEY_A);
    expect(valueOf(v, "Stealth")).toMatchObject({ value: 43, half: 21 });
    expect(valueOf(v, "Spot Hidden").value).toBe(70);
    expect(v.growth).toEqual({ ticks: [], open: false, done: true });
    expect((await grow(m, KEY_A)).data.message).toBe("hai già tirato la crescita di questo scenario");
    expect((await over(m, false)).status).toBe(400); // somebody has rolled
    // Who has used nothing with success has nothing to roll.
    expect((await grow(m, KEY_B)).data.message).toBe("nessuna abilità usata con successo in questo scenario");
    expect((await sheetOf(m, bruno, KEY_B)).growth).toMatchObject({ ticks: [], open: true });
    // None of this is told to the Master.
    await say(m, "Torno a casa");
    await call("POST", `/matches/${m}/messages`, { content: "", mode: "pass" }, as(KEY_B));
    await drainJobs(stub);
    expect(calls.filter((c) => c.role === "master").at(-1)!.user).not.toMatch(/crescita delle abilità|scenario è concluso/i);
  });

  const T = {
    dice_system: "d100_levels", name_field: "identita.nome", groups: [
      { key: "identita", label: "Identità", fields: [{ key: "nome", label: "Nome", type: "text" }] },
      { key: "caratteristiche", label: "Caratteristiche", fields: [{ key: "dex", label: "DEX", type: "int" }] },
      { key: "combattimento", label: "Combattimento", type: "list", item_fields: [{ key: "name", label: "Nome", type: "text" }, { key: "value", label: "Valore", type: "int", min: 0, max: 100 }, { key: "damage", label: "Danno", type: "dice" }] },
      { key: "abilita", label: "Abilità", type: "list", item_fields: [{ key: "name", label: "Nome", type: "text" }, { key: "value", label: "Valore", type: "int", min: 0, max: 100 }] },
    ],
  } as unknown as SheetTemplate;
  const D = { identita: { nome: "Ada" }, caratteristiche: { dex: 60 }, combattimento: [{ name: "Brawl", value: 50 }, { name: "Coltello", value: 50 }, { name: "Revolver", value: 50 }, { name: "Dodge", value: 50 }], abilita: [{ name: "Listen", value: 95 }, { name: "Credit Rating", value: 40 }] };
  const cat = { abilita: [{ nome: "Persuade", nome_it: "Persuadere", uso: null, base: "10" }, { nome: "Science (any)", nome_it: null, uso: null, base: "1" }] };
  const use = (ref: string, label: string, more = {}) => ({ ref, label, net: 0, level: "regular", ...more });
  const ticks = (...u: ReturnType<typeof use>[]) => ticksOf(u, T, D, {}, cat);

  it("what gives a tick and what does not", () => {
    expect(ticks(use("abilita.listen", "Listen", { net: 1 }), use("combattimento.dodge", "Dodge", { lost: true }), use("abilita.credit_rating", "Credit Rating"), use("caratteristiche.dex", "DEX"), use("base.science_any", "Science (any) (base)"), use("abilita.listen", "Listen", { level: "failure" }))).toEqual([]);
    expect(ticks(use("abilita.listen", "Listen", { net: -1 })).map((x) => x.name)).toEqual(["Listen"]);
  });

  it("a knife is the same skill as the fist, a revolver is not; a skill without points goes on the sheet when it grows", () => {
    const k = ticks(use("combattimento.coltello", "Coltello"), use("combattimento.brawl", "Brawl"), use("base.persuade", "Persuade (base)"));
    expect(k).toEqual([{ name: "Brawl", value: 50, rows: [{ group: "combattimento", name: "Brawl" }, { group: "combattimento", name: "Coltello" }] }, { name: "Persuade", value: 10, rows: [] }]);
    const grown = growSkills(k, T, scriptedRng([51, 4, 99, 10]));
    const next = withGrowth(T, D, grown) as typeof D;
    expect(next.combattimento.map((x) => x.value)).toEqual([54, 54, 50, 50]);
    expect(next.abilita.at(-1)).toEqual({ name: "Persuade", value: 20 });
    expect(D.combattimento[0]!.value).toBe(50);
  });

  it("the dice: over the value, or over 95 whatever the value, and never past what the sheet allows", () => {
    const listen = ticks(use("abilita.listen", "Listen"));
    expect(growSkills(listen, T, scriptedRng([95, 9]))[0]).toMatchObject({ from: 95, to: 95 });
    expect(growSkills(listen, T, scriptedRng([96, 9]))[0]).toMatchObject({ from: 95, to: 100 });
  });
});
