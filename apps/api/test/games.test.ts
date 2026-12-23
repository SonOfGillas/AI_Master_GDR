import { env, runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import { DIRECTORY_MIGRATIONS } from "../src/db/migrations";
import type { MatchDO } from "../src/do/match";

// Two games in one app (docs/PIANO_POKEROLE.md, phase 1).

const player = () => [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, "0")).join("");

async function call(method: string, path: string, body?: unknown, playerKey?: string) {
  const headers: Record<string, string> = playerKey ? { "x-player-key": playerKey } : { "x-admin-key": "test-admin-key" };
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await exports.default.fetch(new Request(`https://api.test${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : null };
}

const newPokerole = async (game_settings?: Record<string, unknown>) => {
  const r = await call("POST", "/admin/campaigns", { title: "Isole di prova", game: "pokerole3", game_settings });
  expect(r.status).toBe(201);
  return { c: r.data.campaign.id as string, m: r.data.match.id as string };
};

describe("two games", () => {
  it("a game is Cthulhu unless it says otherwise", async () => {
    const r = await call("POST", "/admin/campaigns", { title: "Punta Nera" });
    expect(r.data.campaign.game).toBe("coc7");
    const m = await call("GET", `/matches/${r.data.match.id}`);
    expect(m.data.match.game).toBe("coc7");
    expect(m.data.campaign).toMatchObject({ game: "coc7", game_settings: null });
    expect((await call("GET", "/campaigns")).data.campaigns.find((x: { id: string }) => x.id === r.data.campaign.id).game).toBe("coc7");
  });

  it("campaigns and matches made before the second game read as Cthulhu", async () => {
    // The directory: a row written by the old schema, then the new migration.
    const dir = env.DIRECTORY.get(env.DIRECTORY.idFromName("migration-check"));
    await runInDurableObject(dir, async (_i, state) => {
      const sql = state.storage.sql;
      sql.exec("DROP TABLE campaigns");
      sql.exec("CREATE TABLE campaigns (id TEXT PRIMARY KEY, title TEXT NOT NULL, created_at TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0)");
      sql.exec("INSERT INTO campaigns (id, title, created_at) VALUES ('vecchia', 'Vecchia', '2026-12-19')");
      sql.exec(DIRECTORY_MIGRATIONS[3]!);
      expect(sql.exec("SELECT * FROM campaigns").one()).toMatchObject({ title: "Vecchia", game: "coc7" });
    });
    // A match with no stored game.
    const r = await call("POST", "/admin/campaigns", { title: "Vecchia" });
    await runInDurableObject(env.MATCH.get(env.MATCH.idFromName(r.data.match.id)), async (i: MatchDO, state) => {
      state.storage.sql.exec("DELETE FROM meta WHERE key = 'game'");
      expect(i.info().game).toBe("coc7");
      // Not stopped as "not ready": it asks for a seated player, as always.
      expect(() => i.startMatch()).toThrow(/almeno un giocatore/);
    });
  });

  it("Pokérole keeps its choices, with the agreed defaults", async () => {
    const a = await newPokerole();
    expect((await call("GET", `/matches/${a.m}`)).data.campaign).toMatchObject({
      game: "pokerole3", game_settings: { special_defense: "percezione", lethal: false, region: "", starting_rank: "principiante" },
    });
    const b = await newPokerole({ special_defense: "vitalita", lethal: true, region: " Arcipelago ", starting_rank: "standard" });
    expect((await call("GET", `/matches/${b.m}`)).data.campaign.game_settings).toEqual({ special_defense: "vitalita", lethal: true, region: "Arcipelago", starting_rank: "standard" });
    // A second match of the same campaign is of the same game.
    const second = await call("POST", `/admin/campaigns/${b.c}/matches`, { title: "Seconda" });
    expect(second.data.match.game).toBe("pokerole3");
  });

  it("refuses unknown games and choices, and creates nothing", async () => {
    const count = async () => (await call("GET", "/campaigns")).data.campaigns.length;
    const before = await count();
    for (const body of [
      { title: "x", game: "scacchi" },
      { title: "x", game: "pokerole3", game_settings: { starting_rank: "leggenda" } },
      { title: "x", game: "pokerole3", game_settings: { inventata: 1 } },
      { title: "x", game_settings: { lethal: true } },
    ]) expect((await call("POST", "/admin/campaigns", body)).status).toBe(400);
    expect(await count()).toBe(before);
  });

  it("a Pokérole match never starts the Cthulhu Master, and has no investigators", async () => {
    const { c, m } = await newPokerole();
    for (const [method, path, body] of [
      ["POST", `/admin/matches/${m}/start`],
      ["POST", `/admin/matches/${m}/god`, { text: "cambia la scena" }],
      ["POST", `/admin/matches/${m}/chapter`],
      ["POST", `/admin/matches/${m}/rebuild`],
    ] as const) {
      const r = await call(method, path, body);
      expect([path, r.status, r.data.error]).toEqual([path, 409, "game_not_ready"]);
    }
    // These two are Pokérole's own as well: nothing to plan before the story begins.
    for (const path of [`/admin/matches/${m}/session-prep`, `/admin/matches/${m}/master-plan/update`]) expect((await call("POST", path, {})).data.message).toContain("prima avvia la storia");
    await runInDurableObject(env.MATCH.get(env.MATCH.idFromName(m)), async (_i: MatchDO, state) => {
      expect(state.storage.sql.exec("SELECT (SELECT count(*) FROM turns) + (SELECT count(*) FROM jobs) AS n").one().n).toBe(0);
    });
    expect((await call("GET", `/admin/campaigns/${c}/characters`)).data.error).toBe("wrong_game");

    const inv = await call("POST", `/admin/campaigns/${c}/invites`);
    const p = player();
    const joined = await call("POST", "/join", { campaign_id: c, invite_token: inv.data.token, display_name: "Ada" }, p);
    expect(joined.data.campaign.game).toBe("pokerole3");
    expect((await call("GET", `/campaigns/${c}/creation`, undefined, p)).data.error).toBe("wrong_game");
    expect((await call("POST", `/matches/${m}/seats/abcdefgh/claim`, { display_name: "Ada" }, p)).data.error).toBe("game_not_ready");
  });

  it("a campaign is copied only into one of the same game", async () => {
    const { c } = await newPokerole();
    const manifest = (await call("GET", `/admin/campaigns/${c}/copy`)).data;
    expect(manifest.game).toBe("pokerole3");
    const coc = (await call("POST", "/admin/campaigns", { title: "Arrivo" })).data.campaign.id;
    const begin = { schema_version: manifest.schema_version, game: manifest.game };
    expect((await call("POST", `/admin/campaigns/${coc}/copy/begin`, begin)).data.error).toBe("wrong_game");
    expect((await call("POST", `/admin/campaigns/${(await newPokerole()).c}/copy/begin`, begin)).status).toBe(200);
  });
});
