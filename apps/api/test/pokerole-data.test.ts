import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

// Pokérole data (docs/PIANO_POKEROLE.md, phase 2). Every creature, move and item here is invented.

const player = () => [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, "0")).join("");

async function raw(method: string, path: string, body?: unknown, playerKey?: string) {
  const headers: Record<string, string> = playerKey ? { "x-player-key": playerKey } : { "x-admin-key": "test-admin-key" };
  if (body !== undefined) headers["content-type"] = "application/json";
  return exports.default.fetch(new Request(`https://api.test${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
}
async function call(method: string, path: string, body?: unknown, playerKey?: string) {
  const res = await raw(method, path, body, playerKey);
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : null };
}

const PIXELS = [btoa("ritratto di Brumotto"), btoa("miniatura di Brumotto")];
const sha = async (b64: string) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))))].map((x) => x.toString(16).padStart(2, "0")).join("");

const move = (id: string, over = {}) => ({
  id, name: id, type: "fuoco", category: "fisica", power: "2", accuracy: { text: "Forza + Rissa", traits: ["forza"], skills: ["rissa"] },
  damage: "Forza + 2", effect: "Bersaglio Singolo.", flavour: "", maneuver: false, page: 1, ...over,
});
const species = (over = {}) => ({
  id: "brumotto", num: 1, name: "Brumotto", form: null, full_name: "Brumotto", region: "Prova", types: ["fuoco", "volante"],
  attributes: { forza: [2, 4], destrezza: [1, 3], vitalita: [2, 4], speciale: [2, 5], percezione: [1, 3] },
  hp: 3, rank: "iniziale", stage: "base", evolution_time: "medio", evolution_how: null, height_m: 0.4, weight_kg: 6, category: "Creatura Nebbia",
  description: "Vive dove la nebbia non si alza mai.", family: [1], abilities: ["passofelpato"], moves: [["soffio-caldo", "iniziale"]], portrait: null, sprite: null, page: 9, ...over,
});
const row = (data: Record<string, unknown>, hash = "aaaaaaaa") => ({ hash, data });

async function newGame(game = "pokerole3") {
  const r = await call("POST", "/admin/campaigns", { title: "Isole di prova", game });
  return { c: r.data.campaign.id as string, base: `/admin/campaigns/${r.data.campaign.id}/pokerole` };
}

async function loaded() {
  const g = await newGame();
  const [portrait, sprite] = [await sha(PIXELS[0]!), await sha(PIXELS[1]!)];
  expect((await call("POST", `${g.base}/images`, { images: PIXELS.map((data_base64) => ({ mime: "image/webp", width: 10, height: 10, data_base64 })) })).status).toBe(200);
  await call("POST", `${g.base}/entries`, { kind: "moves", entries: [row(move("soffio-caldo")), row(move("colpo-d-ala", { type: "volante" }))] });
  await call("POST", `${g.base}/entries`, { kind: "abilities", entries: [row({ id: "passofelpato", name: "Passofelpato", description: "Non fa rumore.", effect: "Tira un dado in più.", exclusive: false, page: 2 })] });
  await call("POST", `${g.base}/entries`, { kind: "items", entries: [row({ id: "fischietto", name: "Fischietto", description: "Chiama da lontano.", effect: null, price: 50, rarity: null, held: false, page: 3 })] });
  expect((await call("POST", `${g.base}/entries`, { kind: "species", entries: [row(species({ portrait, sprite }))] })).data).toEqual({ written: 1 });
  return { ...g, portrait, sprite };
}
const IDS = { species: ["brumotto"], moves: ["soffio-caldo", "colpo-d-ala"], abilities: ["passofelpato"], items: ["fischietto"] };

describe("Pokérole data", () => {
  it("imports, and says what is already there to resume from", async () => {
    const g = await loaded();
    const state = (await call("GET", `${g.base}/state`)).data;
    expect(state.entries.species).toEqual({ brumotto: "aaaaaaaa" });
    expect(state.images.sort()).toEqual([g.portrait, g.sprite].sort());
    const end = await call("POST", `${g.base}/finish`, { ids: IDS, doubts: [{ kind: "pokémon", who: "Brumotto", page: 9, text: "coda poco leggibile" }] });
    expect(end.data).toMatchObject({ missing_images: 0, broken_links: [], counts: { species: 1, moves: 2, abilities: 1, items: 1 }, images: { n: 2 }, edited: 0 });
    const list = (await call("GET", `${g.base}/species`)).data.entries;
    expect(list).toEqual([{ id: "brumotto", num: 1, name: "Brumotto", region: "Prova", types: ["fuoco", "volante"], rank: "iniziale", stage: "base", portrait: g.portrait, sprite: g.sprite }]);
  });

  it("refuses entries that make no sense, and writes none of the batch", async () => {
    const g = await newGame();
    const bad = [
      species({ attributes: { ...species().attributes, forza: [5, 4] } }), species({ types: ["nebbia"] }), species({ types: [] }), species({ rank: "leggenda" }), species({ moves: [["soffio-caldo", null]] }),
    ];
    for (const b of bad) expect((await call("POST", `${g.base}/entries`, { kind: "species", entries: [row(species()), row(b)] })).status).toBe(400);
    expect((await call("GET", `${g.base}/species`)).data.entries).toEqual([]);
  });

  it("the admin's corrections survive a new import, and can be taken back", async () => {
    const g = await loaded();
    const fixed = await call("PATCH", `${g.base}/species/brumotto`, { patch: { hp: 4, moves: [["soffio-caldo", "iniziale"], ["colpo-d-ala", "standard"]] } });
    expect(fixed.data.entry.hp).toBe(4);
    expect(fixed.data.original).toEqual({ hp: 3, moves: [["soffio-caldo", "iniziale"]] });
    expect((await call("GET", `${g.base}/species`)).data.entries[0].edited).toBe(true);

    await call("POST", `${g.base}/entries`, { kind: "species", entries: [row(species({ hp: 3, weight_kg: 7 }), "bbbbbbbb")] });
    const after = (await call("GET", `${g.base}/species/brumotto`)).data.entry;
    expect(after).toMatchObject({ hp: 4, weight_kg: 7 });

    // Back to the imported value: that field is no longer a correction. null: none of them is.
    expect((await call("PATCH", `${g.base}/species/brumotto`, { patch: { hp: 3 } })).data.original).toEqual({ moves: [["soffio-caldo", "iniziale"]] });
    expect((await call("PATCH", `${g.base}/species/brumotto`, { patch: null })).data).toMatchObject({ original: null, entry: { hp: 3 } });
  });

  it("refuses corrections that would break something", async () => {
    const g = await loaded();
    const fix = (patch: unknown) => call("PATCH", `${g.base}/species/brumotto`, { patch });
    expect((await fix({ id: "altro" })).status).toBe(400);
    expect((await fix({ colore: "blu" })).status).toBe(400);
    expect((await fix({ hp: 0 })).status).toBe(400);
    expect((await fix({ moves: [["mossa-inesistente", "iniziale"]] })).data.message).toMatch(/non esiste: mossa-inesistente/);
    expect((await call("PATCH", `${g.base}/species/nessuno`, { patch: { hp: 4 } })).status).toBe(404);
    expect((await call("GET", `${g.base}/mostri`)).status).toBe(404);
  });

  it("the end of an import drops what is gone, keeps settled doubts settled and names broken links", async () => {
    const g = await loaded();
    const doubts = [{ kind: "pokémon", who: "Brumotto", page: 9, text: "a" }, { kind: "pokémon", who: "Brumotto", page: 9, text: "b" }];
    const first = (await call("POST", `${g.base}/finish`, { ids: IDS, doubts })).data.doubts;
    expect((await call("PUT", `${g.base}/doubts/${first[0].id}`, { settled: true })).status).toBe(200);
    const end = (await call("POST", `${g.base}/finish`, { ids: { ...IDS, moves: ["colpo-d-ala"] }, doubts: [doubts[0], { ...doubts[0], text: "c" }] })).data;
    expect(end.removed.moves).toEqual(["soffio-caldo"]);
    expect(end.broken_links).toEqual(["brumotto → soffio-caldo"]);
    expect(end.doubts.map((d: { text: string; settled_at: string | null }) => [d.text, !!d.settled_at])).toEqual([["c", false], ["a", true]]);
  });

  it("pictures are for who is in the game; the lists only for the admin", async () => {
    const g = await loaded();
    const url = `/campaigns/${g.c}/pokerole/images/${g.portrait}`;
    const res = await raw("GET", url);
    expect([res.status, res.headers.get("content-type"), await res.text()]).toEqual([200, "image/webp", atob(PIXELS[0]!)]);
    const invite = (await call("POST", `/admin/campaigns/${g.c}/invites`)).data;
    const [member, stranger] = [player(), player()];
    const token = JSON.stringify(invite).match(/"token":"([^"]+)"/)![1];
    expect((await call("POST", "/join", { campaign_id: g.c, invite_token: token }, member)).status).toBe(200);
    const asMember = await raw("GET", url, undefined, member);
    expect(asMember.status).toBe(200);
    await asMember.arrayBuffer();
    expect((await call("GET", url, undefined, stranger)).status).toBe(403);
    expect((await call("GET", `${g.base}/species`, undefined, member)).status).toBe(401);
    expect((await call("GET", `/campaigns/${g.c}/pokerole/images/${"0".repeat(64)}`)).status).toBe(404);
  });

  it("the picture of a keyword is found by its key, by who is in the game", async () => {
    const g = await newGame();
    const send = (icon: string, data_base64: string) => call("POST", `${g.base}/images`, { images: [{ mime: "image/png", width: 10, height: 10, data_base64, icon }] });
    expect((await send("danza", PIXELS[0]!)).status).toBe(200);
    const url = `/campaigns/${g.c}/pokerole/icons`;
    const res = await raw("GET", `${url}/danza`);
    expect([res.status, res.headers.get("content-type"), await res.text()]).toEqual([200, "image/png", atob(PIXELS[0]!)]);
    // A better one takes its place.
    expect((await send("danza", PIXELS[1]!)).status).toBe(200);
    expect(await (await raw("GET", `${url}/danza`)).text()).toBe(atob(PIXELS[1]!));
    expect((await call("GET", `${url}/altro`)).status).toBe(404);
    expect((await call("GET", `${url}/danza`, undefined, player())).status).toBe(403);
    expect((await send("Non Valida!", PIXELS[0]!)).status).toBe(400);
    // The end of an import keeps them: no entry names them.
    await call("POST", `${g.base}/finish`, { ids: { species: [], moves: [], abilities: [], items: [] }, doubts: [] });
    expect((await raw("GET", `${url}/danza`)).status).toBe(200);
  });

  it("does not exist in a Cthulhu game", async () => {
    const g = await newGame("coc7");
    expect((await call("GET", g.base)).data.error).toBe("wrong_game");
    expect((await call("GET", `/campaigns/${g.c}/pokerole/images/${"0".repeat(64)}`)).data.error).toBe("wrong_game");
  });

  it("goes along when the campaign is copied to another server", async () => {
    const g = await loaded();
    const manifest = (await call("GET", `/admin/campaigns/${g.c}/copy`)).data;
    expect(manifest.tables.filter((t: { name: string }) => t.name.startsWith("pk_")).map((t: { name: string; rows: number }) => [t.name, t.rows])).toEqual([["pk_entries", 5], ["pk_images", 2], ["pk_doubts", 0], ["pk_people", 0], ["pk_sprites", 0], ["pk_adventures", 0], ["pk_premades", 0]]);
    // A game that already has its data is not empty.
    expect((await call("POST", `/admin/campaigns/${g.c}/copy/begin`, { schema_version: manifest.schema_version, game: manifest.game })).status).toBe(409);
  });
});
