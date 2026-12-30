import { env, runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import type { MatchDO } from "../src/do/match";
import type { MoveEntry, SpeciesEntry } from "../src/games/pokerole/data";
import { buildPokemon, moveDice, pokemonProblems, pokemonStats, trainerProblems, trainerStats, type PokemonDraft, type TrainerDraft } from "../src/games/pokerole/rules";
import { PokeroleSettingsSchema, RANKS } from "../src/games/pokerole/settings";
import { effectiveness, matchups } from "../src/games/pokerole/types";

// Trainers and teams (docs/PIANO_POKEROLE.md, phase 3). Every creature, move and item here is invented.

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
  hp: 3, rank: "iniziale", stage: "base", evolution_time: "medio", evolution_how: null, height_m: 0.4, weight_kg: 6, category: "Creatura Nebbia",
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

describe("building by the rules", () => {
  it("a trainer spends exactly the points of age and rank, within the limits", () => {
    expect(trainerProblems(ada(), "principiante")).toEqual([]);
    expect(trainerProblems(ada({ attributes: { vitalita: 2 } }), "principiante")).toEqual(["Attributi: restano 2 punti da distribuire"]);
    expect(trainerProblems(ada({ attributes: { vitalita: 5 } }), "principiante")).toEqual(["Attributi: Vitalità supera il limite di 1", "Attributi: hai usato 5 punti su 4"]);
    expect(trainerProblems(ada({ attributes: { speciale: 4 } }), "principiante")[0]).toContain("«speciale» non esiste");
    expect(trainerProblems(ada({ skills: { rissa: 3, lancio: 7 } }), "principiante")).toEqual(["Abilità: Rissa supera il limite di 1", "Abilità: Lancio supera il limite di 5"]);
    // An elder has 3 and 6, a Champion 14 more, and room to go over 5.
    expect(trainerProblems(ada({ age: "anziano", attributes: { vitalita: 6, destrezza: 6, forza: 5 }, social: { classe: 4, acume: 4, grinta: 4, grazia: 4, bellezza: 4 }, skills: { rissa: 5, lancio: 5, evasione: 5, natura: 5, empatia: 5 } }), "campione")).toEqual([]);
  });

  it("works out HP, will, defences and dice", () => {
    expect(trainerStats({ ...ada(), rank: "principiante" }, settings())).toMatchObject({ hp: 7, will: 4, initiative: 3, defense: 3, special_defense: 1, evasion: 5 });
    expect(trainerStats({ ...ada(), rank: "maestro" }, settings({ special_defense: "vitalita" }))).toMatchObject({ hp: 10, will: 7, defense: 6, special_defense: 6, evasion: 7 });
    const st = pokemonStats({ ...brumotto(), rank: "principiante" }, species(), settings());
    expect(st).toMatchObject({ hp: 5, hp_from: "vitalita", will: 5, initiative: 3, defense: 2, special_defense: 2, evasion: 3, clash: 5, move_limit: 5 });
    // Its own type adds a die to the damage; a supporting move has no damage.
    expect(moveDice(byId.brace!, st, "principiante", ["fuoco"])).toEqual({ accuracy: 5, damage: 6, stab: true, variable: false });
    expect(moveDice(byId.nebbione!, st, "principiante", ["fuoco"])).toEqual({ accuracy: 4, damage: 4, stab: false, variable: false });
    expect(moveDice(byId.soffio!, st, "principiante", ["normale"])).toEqual({ accuracy: 3, damage: null, stab: false, variable: false });
    expect(moveDice(move("strana", { damage: "Variabili", accuracy: { text: "Variabili" } }), st, "principiante", ["fuoco"])).toEqual({ accuracy: null, damage: null, stab: false, variable: false });
  });

  it("HP may follow Percezione, when its limit is higher and defences are apart", () => {
    const wise = species({ attributes: { ...species().attributes, percezione: [3, 6] } });
    expect(pokemonStats({ ...brumotto(), rank: "principiante" }, wise, settings())).toMatchObject({ hp: 7, hp_from: "percezione" });
    expect(pokemonStats({ ...brumotto(), rank: "principiante" }, wise, settings({ special_defense: "vitalita" })).hp).toBe(5);
  });

  it("a Pokémon stays within its species' limits and knows only the moves of its rank", () => {
    expect(pokemonProblems(brumotto(), species(), "principiante")).toEqual([]);
    expect(pokemonProblems(brumotto({ attributes: { percezione: 3 } }), species(), "principiante")).toContain("Attributi del Pokémon: Percezione supera il limite di 1");
    const with_ = (moves: string[]) => pokemonProblems(brumotto({ moves }), species(), "principiante");
    expect(with_(["graffio-caldo", "soffio", "finta", "brace", "incendio"])).toEqual(["Mosse: non le può ancora conoscere: incendio"]);
    expect(with_(["graffio-caldo", "graffio-caldo", "finta", "brace", "soffio"])).toEqual(["Mosse: una mossa è ripetuta"]);
    expect(with_(["graffio-caldo"])).toEqual(["Mosse: ne può conoscere ancora 4"]);
    expect(with_(["graffio-caldo", "soffio", "finta", "brace", "colpo-d-ala", "nebbione"])).toEqual(["Mosse: ne può conoscere 5, ne hai scelte 6"]);
    // A tiny one has less room than points: it is fine with what fits.
    const tiny = species({ attributes: { forza: [1, 1], destrezza: [1, 2], vitalita: [1, 1], speciale: [1, 1], percezione: [1, 1] }, moves: [["soffio", "iniziale"]] });
    expect(pokemonProblems(brumotto({ attributes: { destrezza: 1 }, moves: ["soffio"] }), tiny, "principiante")).toEqual([]);
  });

  it("the server's own Pokémon always follow the rules, at every rank", () => {
    for (const rank of RANKS) {
      for (let i = 0; i < 40; i++) {
        const p = buildPokemon(species(), byId, rank, Math.random);
        expect(pokemonProblems(p, species(), rank)).toEqual([]);
      }
    }
  });

  it("types: double, cancelled, immune", () => {
    expect(effectiveness("roccia", ["fuoco", "volante"])).toBe(2);
    expect(effectiveness("terra", ["fuoco", "volante"])).toBeNull();
    expect(effectiveness("acqua", ["acqua", "terra"])).toBe(0);
    const m = matchups(["fuoco", "volante"]);
    expect(m.weak).toEqual([{ type: "acqua", double: false }, { type: "elettro", double: false }, { type: "roccia", double: true }]);
    expect(m.immune).toEqual(["terra"]);
  });
});

const item = (id: string, over = {}) => ({ id, name: id, description: "Serve in viaggio.", effect: null, price: 100, rarity: null, held: false, page: 1, ...over });

async function game() {
  const r = await call("POST", "/admin/campaigns", { title: "Isole di prova", game: "pokerole3" });
  const c = r.data.campaign.id as string;
  const m = r.data.match.id as string;
  const put = async (kind: string, rows: { id: string }[]) =>
    expect((await call("POST", `/admin/campaigns/${c}/pokerole/entries`, { kind, entries: rows.map((data) => ({ hash: "aaaaaaaa", data })) })).status).toBe(200);
  await put("moves", MOVES);
  await put("abilities", [{ id: "passofelpato", name: "Passofelpato", description: "Non fa rumore.", effect: "Un dado in più.", exclusive: false, page: 2 } as { id: string }]);
  await put("items", [item("corda"), item("spruzzo", { effect: "4 Unità", price: 700 }), item("sfera", { effect: "4 dadi", price: 200 }), item("ciondolo", { price: null, held: true }), item("astronave", { price: 9_000 })]);
  await put("species", [species(), species({ id: "granchione", num: 2, name: "Granchione", full_name: "Granchione", types: ["acqua"], starter: undefined })]);
  const inv = await call("POST", `/admin/campaigns/${c}/invites`);
  const [a, b] = [player(), player()];
  await call("POST", "/join", { campaign_id: c, invite_token: inv.data.token, display_name: "Lia" }, a);
  await call("POST", "/join", { campaign_id: c, invite_token: inv.data.token, display_name: "Teo" }, b);
  return { c, m, a, b, base: `/matches/${m}/pokerole` };
}
const body = (over = {}) => ({ trainer: ada(), pokemon: brumotto(), purchases: [{ item: "spruzzo", qty: 2 }, { item: "sfera", qty: 2 }, { item: "corda", qty: 1 }], ...over });

describe("trainers and teams in a match", () => {
  it("the creation page gets the recommended species only, and a ready-made Pokémon", async () => {
    const g = await game();
    const info = (await call("GET", `${g.base}/creation`, undefined, g.a)).data;
    expect(info.starters.entries.map((x: any) => x.id)).toEqual(["brumotto"]);
    expect(info.shop.entries.map((x: any) => x.id)).not.toContain("ciondolo");
    expect(info.rules.ranks.principiante).toMatchObject({ skills: 10, skill_limit: 2 });
    const one = (await call("GET", `${g.base}/creation/brumotto`, undefined, g.a)).data;
    expect(one.moves).toHaveLength(6);
    expect(one.abilities[0].name).toBe("Passofelpato");
    // What the server suggests is accepted as it is.
    expect((await call("POST", `${g.base}/trainer`, body({ pokemon: one.suggestion }), g.a)).status).toBe(201);
    // A species that is not for starters is a spoiler.
    expect((await call("GET", `${g.base}/creation/granchione`, undefined, g.b)).status).toBe(404);
    expect((await call("POST", `${g.base}/trainer`, body({ pokemon: brumotto({ species: "granchione" }) }), g.b)).status).toBe(400);
  });

  it("creates trainer, Pokémon and bag together, once", async () => {
    const g = await game();
    const wrong = await call("POST", `${g.base}/trainer`, body({ trainer: ada({ attributes: {} }), purchases: [{ item: "astronave", qty: 1 }] }), g.a);
    expect(wrong.status).toBe(400);
    expect(wrong.data.message).toBe("Attributi: restano 4 punti da distribuire; Acquisti: costano 9000 ₽, ne hai 2000");
    expect((await call("GET", g.base, undefined, g.a)).data.trainers).toEqual([]);

    const r = await call("POST", `${g.base}/trainer`, body(), g.a);
    expect(r.status).toBe(201);
    const me = r.data.trainers[0];
    expect(me).toMatchObject({ mine: true, player: "Lia", name: "Ada Ferri", rank: "principiante", money: 100, hp: { now: 7, max: 7 }, will: { now: 4, max: 4 }, box: [] });
    expect(me.team).toEqual([expect.objectContaining({ name: "Fumo", species: "Brumotto", hp: { now: 5, max: 5 }, held: null })]);
    expect(me.bag.map((x: any) => [x.id, x.pocket, x.qty, x.doses])).toEqual([["corda", "grande", 1, null], ["sfera", "piccola", 2, null], ["spruzzo", "pozioni", 2, 8]]);
    expect(r.data.dex).toEqual([expect.objectContaining({ name: "Brumotto", caught: true })]);
    const again = await call("POST", `${g.base}/trainer`, body(), g.a);
    expect([again.status, again.data.error]).toEqual([409, "already_seated"]);
    // The admin key plays no one.
    expect((await call("POST", `${g.base}/trainer`, body())).status).toBe(401);
  });

  it("of the others one sees what is seen at the table, never the sheet", async () => {
    const g = await game();
    const mine = (await call("POST", `${g.base}/trainer`, body(), g.a)).data.trainers[0];
    const seen = (await call("GET", g.base, undefined, g.b)).data.trainers[0];
    expect(Object.keys(seen).sort()).toEqual(["face", "hp", "id", "idea", "mine", "name", "player", "rank", "team"]);
    expect(Object.keys(seen.team[0]).sort()).toEqual(["hp", "id", "name", "num", "portrait", "rank", "species", "sprite", "status", "types"]);
    const sheet = `${g.base}/pokemon/${mine.team[0].id}`;
    expect((await call("GET", sheet, undefined, g.b)).status).toBe(403);
    await call("POST", `${g.base}/trainer`, body({ trainer: ada({ name: "Bruno Neri" }) }), g.b);
    expect((await call("GET", sheet, undefined, g.b)).status).toBe(403);
    expect((await call("PATCH", sheet, { nickname: "Ladro" }, g.b)).status).toBe(403);
    const full = (await call("GET", sheet, undefined, g.a)).data;
    expect(full).toMatchObject({ name: "Fumo", happiness: 2, loyalty: 2, abilities: [{ name: "Passofelpato" }], stats: { attributes: { speciale: 3 }, limits: { speciale: 5 } } });
    expect(full.moves.find((x: any) => x.id === "brace").dice).toEqual({ accuracy: 5, damage: 6, stab: true, variable: false });
    // The admin sees everything; a stranger nothing.
    expect((await call("GET", g.base)).data.trainers[0].bag).toHaveLength(3);
    expect((await call("GET", g.base, undefined, player())).status).toBe(403);
  });

  it("six in the team, the rest in the box; one always stays", async () => {
    const g = await game();
    const t = (await call("POST", `${g.base}/trainer`, body(), g.a)).data.trainers[0];
    const give = (gift: unknown) => call("POST", `/admin/matches/${g.m}/pokerole/trainers/${t.id}/give`, gift);
    const first = `${g.base}/pokemon/${t.team[0].id}`;
    expect((await call("PATCH", first, { place: "box" }, g.a)).data.message).toContain("almeno un Pokémon");
    for (let i = 0; i < 6; i++) expect((await give({ pokemon: { species: "granchione", rank: "standard", nickname: `G${i}` } })).status).toBe(200);
    let me = (await call("GET", g.base, undefined, g.a)).data.trainers[0];
    expect([me.team.length, me.box.map((x: any) => x.name)]).toEqual([6, ["G5"]]);
    const boxed = `${g.base}/pokemon/${me.box[0].id}`;
    expect((await call("PATCH", boxed, { place: "team" }, g.a)).data.message).toContain("la squadra è piena");
    await call("PATCH", first, { place: "box" }, g.a);
    me = (await call("PATCH", boxed, { place: "team", index: 0, nickname: "Primo" }, g.a)).data.trainers[0];
    expect(me.team.map((x: any) => x.name)).toEqual(["Primo", "G0", "G1", "G2", "G3", "G4"]);
    expect(me.box.map((x: any) => x.name)).toEqual(["Fumo"]);
    // The companions do not see the box, and see the new species because it is in the team.
    const seen = (await call("GET", g.base, undefined, g.b)).data;
    expect(seen.trainers[0].box).toBeUndefined();
    expect(seen.dex.map((x: any) => x.name)).toEqual(["Brumotto", "Granchione"]);
    expect((await call("POST", `/admin/matches/${g.m}/pokerole/trainers/${t.id}/give`, { money: 5 }, g.a)).status).toBe(401);
    expect((await give({ money: -101 })).data.message).toContain("ha solo 100");
    expect((await give({ money: 50 })).data.trainers[0].money).toBe(150);
  });

  it("the bag: pockets, and an item to carry that comes back", async () => {
    const g = await game();
    const t = (await call("POST", `${g.base}/trainer`, body(), g.a)).data.trainers[0];
    const bag = (d: any) => Object.fromEntries(d.trainers[0].bag.map((x: any) => [`${x.id}/${x.pocket}`, x.qty]));
    expect(bag((await call("POST", `${g.base}/bag`, { item: "sfera", from: "piccola", to: "grande", qty: 1 }, g.a)).data)).toEqual({ "corda/grande": 1, "sfera/grande": 1, "sfera/piccola": 1, "spruzzo/pozioni": 2 });
    expect((await call("POST", `${g.base}/bag`, { item: "sfera", from: "piccola", to: "grande", qty: 2 }, g.a)).status).toBe(400);
    expect((await call("POST", `${g.base}/bag`, { item: "spruzzo", from: "pozioni", to: "grande", qty: 1 }, g.a)).status).toBe(400);
    const p = `${g.base}/pokemon/${t.team[0].id}`;
    expect((await call("PATCH", p, { held: "corda" }, g.a)).data.message).toContain("non si può tenere");
    expect((await call("PATCH", p, { held: "ciondolo" }, g.a)).data.message).toContain("non hai questo strumento");
    await call("POST", `/admin/matches/${g.m}/pokerole/trainers/${t.id}/give`, { item: { id: "ciondolo", qty: 1 } });
    const held = (await call("PATCH", p, { held: "ciondolo" }, g.a)).data;
    expect(held.trainers[0].team[0].held).toBe("ciondolo");
    expect(bag(held)["ciondolo/grande"]).toBeUndefined();
    expect(bag((await call("PATCH", p, { held: null }, g.a)).data)["ciondolo/grande"]).toBe(1);
  });

  it("goals are ticked, and before the story a trainer can be made again", async () => {
    const g = await game();
    await call("POST", `${g.base}/trainer`, body(), g.a);
    expect((await call("PUT", `${g.base}/goals/0`, { done: true }, g.a)).data.trainers[0].goals_done).toEqual([0]);
    expect((await call("PUT", `${g.base}/goals/5`, { done: true }, g.a)).status).toBe(400);
    const gone = (await call("DELETE", `${g.base}/trainer`, undefined, g.a)).data;
    expect([gone.trainers, gone.dex]).toEqual([[], []]);
    expect((await call("POST", `${g.base}/trainer`, body({ trainer: ada({ name: "Nuova Ada" }) }), g.a)).status).toBe(201);
  });

  it("the Pokédex: nothing of those never met, more of those that have been theirs", async () => {
    const g = await game();
    const kin = (over: Partial<SpeciesEntry>) => species({ starter: undefined, ...over });
    const put = await call("POST", `/admin/campaigns/${g.c}/pokerole/entries`, { kind: "species", entries: [species({ family: [1, 4, 5] }), kin({ id: "brumone", num: 4, name: "Brumone", full_name: "Brumone", family: [1, 4, 5] }), kin({ id: "brumante", num: 5, name: "Brumante", full_name: "Brumante", family: [1, 4, 5] })].map((data) => ({ hash: "bbbbbbbb", data })) });
    expect(put.status).toBe(200);
    const t = (await call("POST", `${g.base}/trainer`, body(), g.a)).data.trainers[0];
    const page = (id: string, key = g.a) => call("GET", `${g.base}/dex/${id}`, undefined, key);
    expect([(await page("granchione")).status, (await page("brumone")).status]).toEqual([404, 404]);

    // Seen by the party, by whoever: what the eyes tell.
    await runInDurableObject(env.MATCH.get(env.MATCH.idFromName(g.m)), (i: MatchDO) => (i as unknown as { pk: { seen(x: string[]): void } }).pk.seen(["granchione", "brumone"]));
    const seen = (await page("granchione", g.b)).data;
    expect(seen).toMatchObject({ name: "Granchione", types: ["acqua"], caught: false, known: null });
    expect(seen.matchups.weak.map((x: any) => x.type)).toEqual(["erba", "elettro"]);

    const own = (await page("brumotto")).data;
    expect(own).toMatchObject({ caught: true, known: { hp: 3, stage: "base", attributes: { speciale: [2, 5] }, abilities: [{ name: "Passofelpato" }] } });
    expect(own.known.moves.find((m: any) => m.id === "incendio")).toMatchObject({ rank: "avanzato", type: "fuoco" });
    // Of a relative never met, only that there is one.
    expect(own.known.line).toEqual([expect.objectContaining({ id: "brumone", name: "Brumone" }), { id: null, name: null, types: [], portrait: null }]);
    expect(JSON.stringify(own)).not.toContain("rumante");
    await call("POST", `/admin/matches/${g.m}/pokerole/trainers/${t.id}/give`, { pokemon: { species: "granchione", rank: "standard" } });
    expect((await page("granchione")).data.known.rank).toBe("iniziale");
  });

  it("the admin puts right a Pokémon, a trainer, the bag: within what they can have", async () => {
    const g = await game();
    const t = (await call("POST", `${g.base}/trainer`, body(), g.a)).data.trainers[0];
    const p = t.team[0].id;
    const fix = (b: unknown, key?: string) => call("PATCH", `/admin/matches/${g.m}/pokerole/pokemon/${p}`, b, key);
    expect((await fix({ hp: 1 }, g.a)).status).toBe(401);
    const r = await fix({ hp: 99, status: ["veleno"], loyalty: 4, training: 12, will: 1 });
    // Already at the top: HP do not go over it.
    expect(r.data.trainers[0].team[0]).toMatchObject({ hp: { now: 5, max: 5 }, will: { now: 1 }, status: ["veleno"], points: 12 });
    expect((await call("GET", `${g.base}/pokemon/${p}`, undefined, g.a)).data).toMatchObject({ loyalty: 4, happiness: 2 });
    expect((await fix({ hp: 2, status: [] })).data.trainers[0].team[0]).toMatchObject({ hp: { now: 2 }, status: [] });
    expect((await fix({ hp: 2 })).data.message).toContain("è già così");
    expect([(await fix({ status: ["raffreddore"] })).status, (await fix({ rank: "asso" })).status]).toEqual([400, 400]);
    expect((await call("PATCH", `/admin/matches/${g.m}/pokerole/trainers/${t.id}`, { hp: 3 })).data.trainers[0].hp).toEqual({ now: 3, max: 7 });

    const take = (id: string, qty: number) => call("POST", `/admin/matches/${g.m}/pokerole/trainers/${t.id}/give`, { item: { id, qty } });
    const bag = (d: any) => Object.fromEntries(d.trainers[0].bag.map((x: any) => [x.id, [x.qty, x.doses]]));
    expect(bag((await take("spruzzo", -1)).data)).toEqual({ corda: [1, null], sfera: [2, null], spruzzo: [1, 4] });
    expect(bag((await take("sfera", -2)).data)).toEqual({ corda: [1, null], spruzzo: [1, 4] });
    expect((await take("corda", -2)).data.message).toContain("ne ha solo 1");
    expect((await take("corda", 0)).status).toBe(400);
    // The table knows what was changed.
    const said = (await call("GET", `/matches/${g.m}/messages`, undefined, g.a)).data;
    expect(JSON.stringify(said)).toContain("L'admin corregge Fumo: PS 2/5, nessun problema di stato.");
  });

  it("a seated trainer still cannot wake the Cthulhu Master", async () => {
    const g = await game();
    const t = (await call("POST", `${g.base}/trainer`, body(), g.a)).data.trainers[0];
    expect((await call("POST", `/matches/${g.m}/messages`, { content: "Esco dal faro" }, g.a)).data.error).toBe("game_not_ready");
    expect((await call("POST", `/admin/matches/${g.m}/start`)).data.error).toBe("game_not_ready");
    // The seat goes only with its trainer.
    expect((await call("POST", `/matches/${g.m}/seats/${t.id}/release`, undefined, g.a)).data.error).toBe("game_not_ready");
    await runInDurableObject(env.MATCH.get(env.MATCH.idFromName(g.m)), async (_i: MatchDO, state) => {
      expect(state.storage.sql.exec("SELECT (SELECT count(*) FROM turns) + (SELECT count(*) FROM jobs) AS n").one().n).toBe(0);
    });
  });

  it("nobody is at a new table by themselves: a player brings a trainer of another match, or makes one", async () => {
    const g = await game();
    const first = (await call("POST", `${g.base}/trainer`, body(), g.a)).data.trainers[0];
    await call("POST", `/admin${g.base}/trainers/${first.id}/give`, { money: 500 });
    const second = (await call("POST", `/admin/campaigns/${g.c}/matches`, { title: "Seconda" })).data.match;
    const there = `/matches/${second.id ?? second.match_id}/pokerole`;
    expect((await call("GET", there, undefined, g.a)).data.trainers).toEqual([]);
    const old = (await call("GET", `${there}/trainer/old`, undefined, g.a)).data.trainers;
    expect(old).toEqual([expect.objectContaining({ match: g.m, name: "Ada Ferri", team: ["Fumo"], box: 0 })]);
    // Only one's own.
    expect((await call("GET", `${there}/trainer/old`, undefined, g.b)).data.trainers).toEqual([]);
    expect((await call("POST", `${there}/trainer/old`, { match: g.m }, g.b)).status).toBe(404);
    expect((await call("POST", `${there}/trainer/old`, { match: "nonesiste" }, g.a)).status).toBe(404);
    const now = await call("POST", `${there}/trainer/old`, { match: g.m }, g.a);
    expect(now.status, JSON.stringify(now.data)).toBe(201);
    const here = (await call("GET", g.base, undefined, g.a)).data.trainers[0];
    const copy = now.data.trainers[0];
    expect([copy.mine, copy.name, copy.money, copy.bag, copy.team[0].name]).toEqual([true, "Ada Ferri", here.money, here.bag, "Fumo"]);
    expect(copy.id).not.toBe(here.id);
    expect(copy.team[0].id).not.toBe(here.team[0].id);
    expect((await call("POST", `${there}/trainer/old`, { match: g.m }, g.a)).data.error).toBe("already_seated");
    // What happens here does not touch the other.
    await call("PATCH", `/admin${there}/pokemon/${copy.team[0].id}`, { hp: 1 });
    expect((await call("GET", g.base, undefined, g.a)).data.trainers[0].team[0].hp.now).toBe(here.team[0].hp.now);
  });

  it("a Cthulhu match has no trainers", async () => {
    const r = await call("POST", "/admin/campaigns", { title: "Punta Nera" });
    expect((await call("GET", `/matches/${r.data.match.id}/pokerole`)).data.error).toBe("wrong_game");
    expect((await call("GET", `/matches/${r.data.match.id}/pokerole/creation`)).status).toBe(400);
  });
});

describe("the practice arena", () => {
  const start = (id: string, over = {}) => ({ kind: "wild", rank: "principiante", species: "granchione", team: [{ id, ability: "passofelpato" }], reactions: "chiedi", ...over });
  type Opt = { type: string; why?: string; move?: string; targets?: string[]; item?: string; to?: string; when?: string; use?: string };

  it("against a pack, going in too, in a place of its own; without the new fields it is one against one", async () => {
    const g = await game();
    const t = (await call("POST", `${g.base}/trainer`, body(), g.a)).data.trainers[0];
    const one = await call("POST", `${g.base}/arena`, start(t.team[0].id, { size: 4 }), g.a);
    expect(one.data.battle.foe.total).toBe(1);
    await call("DELETE", `${g.base}/arena`, undefined, g.a);
    const r = await call("POST", `${g.base}/arena`, start(t.team[0].id, { size: 3, slots: 1, inside: true, place: { challenges: ["nebbia"], cover: 2 } }), g.a);
    expect(r.status, JSON.stringify(r.data)).toBe(201);
    const b = r.data.battle;
    expect([b.foe.actives.length, b.me.human.name, b.me.human.inside, b.me.mons.length, b.place.map((x: { id: string }) => x.id), b.waits]).toEqual([3, "Ada Ferri", true, 1, ["nebbia"], null]);
    expect((await call("POST", `${g.base}/arena`, start(t.team[0].id, { slots: 7 }), g.a)).status).toBe(400);
  });
  const first = (v: { ask: { options: Opt[] } }) => {
    const o = v.ask.options.find((x) => x.type === "move" && !x.why) ?? v.ask.options.find((x) => ["finish", "take", "hold"].includes(x.type))!;
    return { type: o.type, ...(o.move ? { move: o.move } : {}) };
  };

  it("a battle from start to end, on copies: the match is left as it was", async () => {
    const g = await game();
    const t = (await call("POST", `${g.base}/trainer`, body(), g.a)).data.trainers[0];
    const before = (await call("GET", g.base, undefined, g.a)).data;
    const idle = (await call("GET", `${g.base}/arena`, undefined, g.a)).data;
    expect(idle.battle).toBeNull();
    expect(idle.team[0]).toMatchObject({ id: t.team[0].id, name: "Fumo", abilities: [{ id: "passofelpato" }] });

    let r = await call("POST", `${g.base}/arena`, start(t.team[0].id), g.a);
    expect(r.status).toBe(201);
    let v = r.data.battle;
    const lines: any[] = [];
    // Of the opponent only what shows.
    expect(v.foe.active).toMatchObject({ name: expect.stringContaining("Granchione"), hp: 100 });
    for (const k of ["max", "will", "ability", "held", "moves", "stats"]) expect(v.foe.active).not.toHaveProperty(k);
    expect(v.me.mons[0].hp.now).toBe(v.me.mons[0].hp.max);

    for (let i = 0; i < 400 && !v.over; i++) {
      r = await call("POST", `${g.base}/arena/choose`, { seq: v.seq, choice: first(v) }, g.a);
      expect(r.status, JSON.stringify(r.data)).toBe(200);
      expect(r.data.battle.seq).toBe(v.seq + 1);
      v = r.data.battle;
      lines.push(...v.log.filter((x: any) => x.step === v.seq && x.calc));
    }
    // Where the dice come from: one's own values one by one, the opponent's all in one.
    const aims = (side: number) => lines.filter((x) => x.kind === "roll" && x.side === side && / usa /.test(x.text));
    expect(aims(0).length).toBeGreaterThan(0);
    expect(aims(0).every((x) => x.calc.pool.length > 1 && x.calc.pool.every((p: any) => !p.hidden))).toBe(true);
    expect(aims(1).length).toBeGreaterThan(0);
    expect(aims(1).every((x) => x.calc.pool[0].hidden && x.calc.pool.filter((p: any) => p.hidden).length === 1)).toBe(true);
    expect(JSON.stringify(lines)).not.toMatch(/"(of|as)":/);
    expect(v.over).not.toBeNull();
    expect(v.ask).toBeNull();
    expect((await call("GET", g.base, undefined, g.a)).data).toEqual(before);
    // From the end one can still go back, and then leave.
    expect((await call("POST", `${g.base}/arena/undo`, { seq: v.seq }, g.a)).data.battle.over).toBeNull();
    expect((await call("DELETE", `${g.base}/arena`, undefined, g.a)).data.battle).toBeNull();
  });

  it("a second tap is refused, a choice can be taken back, and each player has their own", async () => {
    const g = await game();
    const t = (await call("POST", `${g.base}/trainer`, body(), g.a)).data.trainers[0];
    const v = (await call("POST", `${g.base}/arena`, start(t.team[0].id), g.a)).data.battle;
    const choice = first(v);
    const both = await Promise.all([1, 2].map(() => call("POST", `${g.base}/arena/choose`, { seq: v.seq, choice }, g.a)));
    expect(both.map((x) => x.status).sort()).toEqual([200, 409]);
    expect(both.find((x) => x.status === 409)!.data.error).toBe("stale");
    const now = both.find((x) => x.status === 200)!.data.battle;
    const back = (await call("POST", `${g.base}/arena/undo`, { seq: now.seq }, g.a)).data.battle;
    expect(back).toEqual(v);
    expect((await call("POST", `${g.base}/arena/undo`, { seq: back.seq }, g.a)).status).toBe(400);
    // What is not offered is refused, and leaves no trace.
    expect((await call("POST", `${g.base}/arena/choose`, { seq: v.seq, choice: { type: "move", move: "incendio" } }, g.a)).status).toBe(400);
    expect((await call("GET", `${g.base}/arena`, undefined, g.a)).data.battle).toEqual(v);

    expect((await call("GET", `${g.base}/arena`, undefined, g.b)).status).toBe(403);
    await call("POST", `${g.base}/trainer`, body({ trainer: ada({ name: "Bruno Neri" }) }), g.b);
    expect((await call("GET", `${g.base}/arena`, undefined, g.b)).data.battle).toBeNull();
    expect((await call("POST", `${g.base}/arena`, start(t.team[0].id), g.b)).status).toBe(400);
    expect((await call("POST", `${g.base}/arena/choose`, { seq: 1, choice }, g.b)).status).toBe(404);
  });

  it("wrong set-ups are explained; standing orders change half-way", async () => {
    const g = await game();
    const t = (await call("POST", `${g.base}/trainer`, body(), g.a)).data.trainers[0];
    const bad = async (over: object) => (await call("POST", `${g.base}/arena`, start(t.team[0].id, over), g.a)).status;
    expect(await bad({ species: "drago" })).toBe(400);
    expect(await bad({ team: [{ id: t.team[0].id, ability: "altra" }] })).toBe(400);
    expect(await bad({ team: [{ id: t.team[0].id }, { id: t.team[0].id }] })).toBe(400);
    expect(await bad({ rank: "mitico" })).toBe(400);
    // At random, against a trainer with two.
    let v = (await call("POST", `${g.base}/arena`, start(t.team[0].id, { kind: "trainer", size: 2, species: null }), g.a)).data.battle;
    expect(v.foe).toMatchObject({ trainer: true, total: 2 });
    for (let i = 0; i < 60 && v.ask?.kind !== "react" && !v.over; i++) {
      v = (await call("POST", `${g.base}/arena/choose`, { seq: v.seq, choice: { type: v.ask.options.some((o: Opt) => o.type === "finish") ? "finish" : "take" } }, g.a)).data.battle;
    }
    expect(v.ask.kind).toBe("react");
    const next = (await call("PUT", `${g.base}/arena/reactions`, { reactions: "incassa" }, g.a)).data.battle;
    expect(next).toMatchObject({ reactions: "incassa" });
    expect(next.seq).toBeGreaterThan(v.seq);
    expect(next.ask?.kind).not.toBe("react");
  });
});
