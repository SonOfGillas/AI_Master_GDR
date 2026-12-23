import { env, runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { MatchDO } from "../src/do/match";
import { around, calledAs, faceFor, meant, type Person } from "../src/games/pokerole/people";
import { drainJobs } from "./helpers/jobs";

// The well-known people of the setting and the sprites (people.ts). Every person, place and creature here is invented.

const person = (over: Partial<Person> = {}): Person => ({
  id: "ulrica-vento", name: "Ulrica Vento", from: "G", region: "Prova", places: "Punta Nera, palestra sul molo", role: "Capopalestra dei venti", team: ["nebulone", "granchione"],
  nature: "allegra, testarda", voice: "parla per proverbi di mare", lore: "Ha imparato a volare prima che a nuotare.", secret: "ha venduto le lampade scomparse del vecchio guardiano", when: "sfide, tempeste", sprite: "ulrica", ...over,
});
const asks = (over = {}) => ({ region: "Prova", place: "Punta Nera molo acqua", present: [], text: "", taken: [], seed: 1, most: 3, ...over });

describe("who could be around", () => {
  const all = [person(), person({ id: "b", name: "Osvaldo di Nebbiara", region: "Altrove", places: "monti", when: "neve" }), person({ id: "c", name: "Professoressa Ginestra", region: null, places: "ovunque", when: "mai di persona, solo libri" }), person({ id: "d", name: "Dino e Pina", region: "Prova", places: "bosco", when: "guai" })];

  it("those of the region and of the place come first, and those of another age never", () => {
    const { here, near } = around(all, asks());
    expect(here).toEqual([]);
    expect(near.map((p) => p.id)).toEqual(["ulrica-vento", "d"]);
  });
  it("whoever is there or spoken of comes with the whole sheet, also by part of the name", () => {
    expect(calledAs(all[2]!)).toContain("Ginestra");
    const blu = [person({ id: "blu", name: "Blu" })];
    expect(around(blu, asks({ present: ["la ragazza in maglia blu"], text: "Il mare è blu. Blu anche il cielo", most: 0 })).here).toEqual([]);
    expect(around(blu, asks({ present: ["Blu, l'allenatore"], most: 0 })).here).toHaveLength(1);
    expect(around(all, asks({ present: ["Pina"], text: "Chiedo di Ginestra", most: 0 })).here.map((p) => p.id)).toEqual(["d", "c"]);
  });
  it("somebody else with the same name in this story stays somebody else", () => {
    expect(around(all, asks({ taken: [{ name: "Ulrica Neri", about: "pescatrice" }], text: "Ulrica Vento" })).here).toEqual([]);
    expect(around(all, asks({ taken: [{ name: "Ulrica Vento", about: "la capopalestra" }], text: "Ulrica Vento" })).here).toHaveLength(1);
  });
  it("a name the Master made up is not the famous one by chance, and stays who it was", () => {
    const k = { name: "Ulrica", about: "capopalestra d'acqua, asciutta e silenziosa" };
    expect([meant(all[0]!, k, []), meant(all[0]!, k, ["ulrica-vento"]), meant(all[0]!, { ...k, about: "capopalestra dei venti, testarda e allegra" }, [])]).toEqual([false, true, true]);
    const met = (face: string) => around(all, asks({ present: ["Ulrica Vento"], taken: [{ name: "Ulrica Vento", about: "", face }] })).here.length;
    expect([met("pesca"), met(all[0]!.sprite!)]).toEqual([0, 1]);
  });
  it("without a face of one's own, the one of the trade; always the same for the same name", () => {
    const sprites = [{ key: "pesca", words: ["pescatore", "pescatrice"], sex: "m" as const }, { key: "strada", words: ["allenatrice"], sex: "f" as const }, { key: "ulrica", words: [], sex: null }];
    expect(faceFor(sprites, "Teo", "il pescatore del molo")).toBe("pesca");
    expect(faceFor(sprites, "Rita", "una donna in fretta")).toBe("strada");
    expect(faceFor(sprites, "Orsa", "un'avversaria del torneo")).toBe("strada");
  });
});

const call = async (method: string, path: string, body?: unknown, key?: string) => {
  const headers: Record<string, string> = key ? { "x-player-key": key } : { "x-admin-key": "test-admin-key" };
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await exports.default.fetch(new Request(`https://api.test${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
  const text = await res.text();
  return { status: res.status, type: res.headers.get("content-type"), text, data: res.headers.get("content-type")?.includes("json") ? JSON.parse(text) : null };
};
const move = { id: "graffio", name: "Graffio", type: "normale", category: "fisica", power: "2", accuracy: { text: "Forza + Rissa", traits: ["forza"], skills: ["rissa"] }, damage: "Forza + 2", effect: "Bersaglio Singolo.", flavour: "", maneuver: false, page: 1 };
const species = (id: string, over = {}) => ({
  id, num: id.length, name: id[0]!.toUpperCase() + id.slice(1), form: null, full_name: id[0]!.toUpperCase() + id.slice(1), region: "Prova", types: ["acqua"],
  attributes: { forza: [2, 4], destrezza: [1, 3], vitalita: [2, 4], speciale: [2, 5], percezione: [1, 3] }, hp: 3, rank: "iniziale", stage: "base", evolution_time: "medio", evolution_how: null, height_m: 0.4, weight_kg: 6,
  category: "Pokémon Prova", description: "", family: [1], abilities: ["quiete"], portrait: null, sprite: null, page: 9, starter: true, moves: [["graffio", "iniziale"]], ...over,
});
const sha = async (t: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((x) => x.toString(16).padStart(2, "0")).join("");
const hash = "aaaaaaaa";

async function game() {
  const r = await call("POST", "/admin/campaigns", { title: "Isole di prova", game: "pokerole3", settings: { region: "Prova" } });
  const c = r.data.campaign.id as string;
  const base = `/admin/campaigns/${c}/pokerole`;
  const put = async (kind: string, rows: object[]) => expect((await call("POST", `${base}/entries`, { kind, entries: rows.map((data) => ({ hash, data })) })).status).toBe(200);
  await put("moves", [move]);
  await put("abilities", [{ id: "quiete", name: "Quiete", description: "", effect: "", exclusive: false, page: 2 }]);
  await put("species", [species("brumotto"), species("granchione"), species("nebulone")]);
  await call("POST", `${base}/images`, { images: ["ulrica", "pesca"].map((t) => ({ mime: "image/png", width: 80, height: 80, data_base64: btoa(t) })) });
  const sprites = [
    { key: "ulrica", label: "Ulrica Vento", artist: "Tizia", words: [], sex: null, sha256: await sha("ulrica") }, { key: "pesca", label: "Pescatore", artist: null, words: ["pescatore", "barcaiolo"], sex: "m", sha256: await sha("pesca") },
  ].map((data) => ({ hash, data }));
  expect((await call("POST", `${base}/people`, { people: [{ hash, data: person() }], sprites })).data).toEqual({ people: 1, sprites: 2 });
  const inv = await call("POST", `/admin/campaigns/${c}/invites`);
  const key = [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, "0")).join("");
  await call("POST", "/join", { campaign_id: c, invite_token: inv.data.token, display_name: "Lia" }, key);
  const m = r.data.match.id as string;
  const made = await call("POST", `/matches/${m}/pokerole/trainer`, {
    trainer: { name: "Ada Ferri", idea: "Guardiana", background: "", age: "adolescente", nature: "calma", attributes: { vitalita: 2, destrezza: 2 }, social: { classe: 2, acume: 2 }, skills: { rissa: 2, lancio: 2, evasione: 2, natura: 2, empatia: 2 }, goals: [] },
    pokemon: { species: "brumotto", nickname: "Fumo", nature: "allegra", attributes: { speciale: 1, percezione: 1 }, social: { grazia: 2 }, skills: { incanalare: 2, rissa: 2, evasione: 2, contrasto: 2, allerta: 2 }, moves: ["graffio"] }, purchases: [],
  }, key);
  expect(made.status, made.text).toBe(201);
  return { c, m, key, base };
}

afterEach(() => vi.restoreAllMocks());

describe("in a game", () => {
  it("players choose a face among the trades, with who drew it; the sheets are not theirs to read", async () => {
    const g = await game();
    expect((await call("GET", `/campaigns/${g.c}/pokerole/sprites`, undefined, g.key)).data).toEqual({ sprites: [{ key: "pesca", label: "Pescatore", artist: null, sex: "m" }] });
    const pic = await call("GET", `/campaigns/${g.c}/pokerole/sprites/ulrica`, undefined, g.key);
    expect([pic.type, pic.text]).toEqual(["image/png", "ulrica"]);
    const set = (key: string | null) => call("PUT", `/matches/${g.m}/pokerole/face`, { key }, g.key);
    expect((await set("ulrica")).status).toBe(400);
    expect((await set("pesca")).data.trainers[0].face).toEqual({ key: "pesca", artist: null });
    expect((await set(null)).data.trainers[0].face).toBeNull();
    expect((await call("GET", `${g.base}/people`, undefined, g.key)).status).toBe(401);
    expect((await call("POST", `${g.base}/people/finish`, { people: [], sprites: ["pesca"] })).data).toEqual({ removed: { people: 1, sprites: 1 } });
  });

  it("on occasion: offered to the plan, then with their own voice, face and team, and never their secret", async () => {
    const g = await game();
    const asked: { role: string; user: string }[] = [];
    let turn = 0;
    const lotta = { chi: "Ada Ferri", avversario: "Ulrica Vento, la capopalestra", presentazione: "Una donna col mantello gonfio di vento.", battuta: "Chi ha venduto le lampade scomparse del vecchio guardiano?", specie: ["Brumotto"], quanti: 1, livello: "difficile" };
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_u, init) => {
      const [system, user] = (JSON.parse(String(init?.body)).messages as { content: string }[]).map((m) => m.content) as [string, string];
      const role = system.includes("lo scenario segreto di tutta") ? "scenario" : system.includes("scrivi il master plan") ? "plan" : system.includes("prepara la prossima sessione") ? "prep" : system.includes("COMPITO: non narrare") ? "planner" : "narrator";
      asked.push({ role, user });
      const out = {
        scenario: { titolo: "Prova", premessa: "", verita: "", inizio: { luogo: "Molo", momento: "mattina", situazione: "Calma.", gancio: "" }, capitoli: [{ titolo: "Uno" }, { titolo: "Due" }], luoghi: [], persone: [], gruppi: [], palestre: [], sorprese: [], finale: "" },
        plan: { punto_della_storia: "inizio", orologi: [] },
        prep: { dove_siamo: "Molo", obiettivo_sessione: "", scene: ["s1", "s2", "s3"].map((id) => ({ id, titolo: id, capitolo: 1, cosa_succede: "Calma.", uscite: [{ se: "vanno", verso: "fine" }] })), scena_corrente: "s1" },
        planner: {
          giocate: [{ chi: "Ada Ferri", cosa_cambia: `novità ${"abcdefgh"[turn]}zzo${turn} trovata` }], fatti: [`Accade qualcosa di nuovo ${"qwertyui"[turn]}${turn}.`], scena: { luogo: "Punta Nera", ambiente: "acqua", presenti: turn ? ["Ulrica Vento, capopalestra", "Teo", "Granchione"] : [] },
          persone: turn ? [{ nome: "Teo", scheda: "barcaiolo, uomo taciturno" }] : [], chiusura: "Il molo aspetta.", invito: "Che cosa fai?", ...(turn === 2 ? { lotta } : {}),
        },
        narrator: turn ? "Ulrica Vento ride forte sul molo, poi ti guarda." : "Il molo è vuoto.",
      }[role];
      if (role === "narrator") turn++;
      return Response.json({ choices: [{ message: { content: typeof out === "string" ? out : JSON.stringify(out) }, finish_reason: "stop" }], usage: { prompt_tokens: 100, completion_tokens: 10 }, model: "m" });
    });
    const stub = env.MATCH.get(env.MATCH.idFromName(g.m));
    await runInDurableObject(stub, (i: MatchDO) => { i.pkRng = () => 0.99; });
    const say = async (text: string) => {
      expect((await call("POST", `/matches/${g.m}/pokerole/story`, { do: "say", text }, g.key)).status).toBe(200);
      await drainJobs(stub);
      return (await call("GET", `/matches/${g.m}/pokerole/story`, undefined, g.key)).data;
    };
    await call("POST", `/admin/matches/${g.m}/pokerole/story`, { do: "start", notes: "", script: "" });
    await drainJobs(stub);

    const met = await say("Guardo il mare dal molo");
    const block = (role: string, tag: string) => new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(asked.filter((a) => a.role === role).at(-1)!.user)?.[1] ?? "";
    // First only as somebody who could turn up; the secret comes with the whole sheet, once she is there.
    expect(block("planner", "personaggi_del_mondo")).toContain("Potrebbero passare di qui");
    expect(block("planner", "personaggi_del_mondo")).not.toContain("SEGRETO");
    expect(block("narrator", "voci")).toContain("proverbi di mare");
    expect(asked.filter((a) => a.role === "narrator").some((a) => a.user.includes("ha venduto le lampade"))).toBe(false);
    // Only whom the telling has named; and a Pokémon is not a person.
    expect(met.scene.people).toEqual([{ name: "Ulrica Vento", key: "ulrica", artist: "Tizia" }]);

    const v = await say("La saluto con la mano");
    expect(block("planner", "personaggi_del_mondo")).toMatch(/SEGRETO.*Pokémon: Nebulone, Granchione/);
    const e = v.encounters[0];
    expect(e).toMatchObject({ kind: "trainer", name: "Ulrica Vento", face: { key: "ulrica", artist: "Tizia" } });
    // Her own two, not the one the plan made up; what she says does not give her away.
    expect(e.count).toBe(2);
    expect(e.look.name).toBe("Nebulone");
    expect(e.intro).toContain("mantello");
    expect(e.intro).not.toContain("lampade");
  });
});
