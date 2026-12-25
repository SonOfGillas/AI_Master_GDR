import { env, runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import type { MatchDO } from "../src/do/match";

const ADMIN = "test-admin-key";
const BASE = "https://api.test";

const playerKey = () => {
  const b = crypto.getRandomValues(new Uint8Array(16)); // 128 bits, as the browser does
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
};

async function call(
  method: string,
  path: string,
  opts: { admin?: string; player?: string; body?: unknown; origin?: string } = {},
) {
  const headers: Record<string, string> = {};
  if (opts.admin !== undefined) headers["x-admin-key"] = opts.admin;
  if (opts.player !== undefined) headers["x-player-key"] = opts.player;
  if (opts.origin) headers["origin"] = opts.origin;
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  const res = await exports.default.fetch(
    new Request(BASE + path, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    }),
  );
  const text = await res.text();
  return { status: res.status, headers: res.headers, data: text ? JSON.parse(text) : null };
}

async function newGame(title: string) {
  const res = await call("POST", "/admin/campaigns", { admin: ADMIN, body: { title } });
  expect(res.status).toBe(201);
  return res.data as { campaign: { id: string }; match: { id: string } };
}

async function invite(campaignId: string) {
  const res = await call("POST", `/admin/campaigns/${campaignId}/invites`, { admin: ADMIN });
  expect(res.status).toBe(201);
  return res.data as { token: string; join_path: string; invite: { id: string } };
}

describe("health and CORS", () => {
  it("answers health", async () => {
    const res = await call("GET", "/health");
    expect(res.status).toBe(200);
    expect(res.data.environment).toBe("dev");
  });

  it("allows the configured origin and refuses others", async () => {
    const ok = await call("GET", "/health", { origin: "http://localhost:5173" });
    expect(ok.headers.get("access-control-allow-origin")).toBe("http://localhost:5173");
    const bad = await call("GET", "/health", { origin: "https://evil.example" });
    expect(bad.status).toBe(403);
    const pre = await exports.default.fetch(
      new Request(BASE + "/campaigns", { method: "OPTIONS", headers: { origin: "http://localhost:5173" } }),
    );
    expect(pre.status).toBe(204);
    expect(pre.headers.get("access-control-allow-headers")).toContain("x-player-key");
  });
});

describe("admin routes require the admin key", () => {
  const adminRoutes: [string, string, unknown?][] = [
    ["POST", "/admin/campaigns", { title: "x" }],
    ["POST", "/admin/campaigns/abcdefgh/matches", { title: "x" }],
    ["POST", "/admin/campaigns/abcdefgh/invites"],
    ["GET", "/admin/campaigns/abcdefgh/invites"],
    ["DELETE", "/admin/campaigns/abcdefgh/invites/ijklmnop"],
  ];

  it.each(adminRoutes)("%s %s → 401 without key, with wrong key and with a player key", async (method, path, body) => {
    expect((await call(method, path, { body })).status).toBe(401);
    expect((await call(method, path, { body, admin: "wrong" })).status).toBe(401);
    expect((await call(method, path, { body, player: playerKey() })).status).toBe(401);
  });

  it("player and anonymous callers cannot list campaigns without a key", async () => {
    expect((await call("GET", "/campaigns")).status).toBe(401);
  });
});

describe("new game, invite and join", () => {
  it("creates a game with its first match and lets an invited player in", async () => {
    const game = await newGame("Doors to Darkness");
    const inv = await invite(game.campaign.id);
    expect(inv.join_path).toBe(`#/join/${game.campaign.id}/${inv.token}`);

    const p1 = playerKey();
    // Before joining: forbidden.
    expect((await call("GET", `/campaigns/${game.campaign.id}`, { player: p1 })).status).toBe(403);

    const joined = await call("POST", "/join", {
      player: p1,
      body: { campaign_id: game.campaign.id, invite_token: inv.token },
    });
    expect(joined.status).toBe(200);
    // Joining twice is harmless.
    expect(
      (await call("POST", "/join", { player: p1, body: { campaign_id: game.campaign.id, invite_token: inv.token } }))
        .status,
    ).toBe(200);

    const list = await call("GET", "/campaigns", { player: p1 });
    expect(list.data.campaigns.map((c: { id: string }) => c.id)).toEqual([game.campaign.id]);

    const detail = await call("GET", `/campaigns/${game.campaign.id}`, { player: p1 });
    expect(detail.status).toBe(200);
    expect(detail.data.matches).toHaveLength(1);

    const match = await call("GET", `/matches/${game.match.id}`, { player: p1 });
    expect(match.status).toBe(200);
    expect(match.data.match.campaign_id).toBe(game.campaign.id);
    expect(match.data.campaign.title).toBe("Doors to Darkness");

    // Second browser with the same link.
    const p2 = playerKey();
    expect(
      (await call("POST", "/join", { player: p2, body: { campaign_id: game.campaign.id, invite_token: inv.token } }))
        .status,
    ).toBe(200);
  });

  it("login by name: another browser with the invite picks a name and becomes that player (Riccardo, 20/12/2026)", async () => {
    const game = await newGame("Nomi");
    const inv = await invite(game.campaign.id);
    const body = (extra: Record<string, unknown> = {}) => ({ campaign_id: game.campaign.id, invite_token: inv.token, ...extra });
    const phone = playerKey();
    expect((await call("POST", "/join", { player: phone, body: body({ display_name: "Riccardo" }) })).status).toBe(200);
    // A second player cannot take the same name (case and accents aside).
    const other = playerKey();
    expect((await call("POST", "/join", { player: other, body: body({ display_name: "riccardo" }) })).status).toBe(409);
    expect((await call("POST", "/join", { player: other, body: body({ display_name: "Luca" }) })).status).toBe(200);
    // A new browser sees the names, and becomes Riccardo: same campaigns, same identity.
    const laptop = playerKey();
    const names = await call("POST", "/join/members", { player: laptop, body: body() });
    expect(names.data).toEqual({ names: ["Riccardo", "Luca"], me: null, member: false });
    expect((await call("POST", "/join/as", { player: laptop, body: body({ name: "Gigi" }) })).status).toBe(404);
    expect((await call("POST", "/join/as", { player: laptop, body: body({ name: "riccardo" }) })).status).toBe(200);
    expect((await call("GET", "/me", { player: laptop })).data.names).toEqual([{ campaign_id: game.campaign.id, display_name: "Riccardo" }]);
    expect((await call("POST", "/join/members", { player: laptop, body: body() })).data.me).toBe("Riccardo");
    // Luca's browser is already someone: it must log out before becoming Riccardo.
    expect((await call("POST", "/join/as", { player: other, body: body({ name: "Riccardo" }) })).status).toBe(409);
    // Without the invite, no names.
    expect((await call("POST", "/join/members", { player: laptop, body: body({ invite_token: "x".repeat(30) }) })).status).toBe(403);
  });

  it("refuses wrong, foreign and revoked invites", async () => {
    const a = await newGame("A");
    const b = await newGame("B");
    const invA = await invite(a.campaign.id);
    const p = playerKey();

    const wrong = await call("POST", "/join", {
      player: p,
      body: { campaign_id: a.campaign.id, invite_token: "x".repeat(43) },
    });
    expect(wrong.status).toBe(403);
    expect(wrong.data.error).toBe("invalid_invite");

    // A's token does not open B.
    const foreign = await call("POST", "/join", {
      player: p,
      body: { campaign_id: b.campaign.id, invite_token: invA.token },
    });
    expect(foreign.status).toBe(403);

    const del = await call("DELETE", `/admin/campaigns/${a.campaign.id}/invites/${invA.invite.id}`, { admin: ADMIN });
    expect(del.status).toBe(204);
    const revoked = await call("POST", "/join", {
      player: p,
      body: { campaign_id: a.campaign.id, invite_token: invA.token },
    });
    expect(revoked.status).toBe(403);
  });

  it("join needs a well-formed player key", async () => {
    const g = await newGame("K");
    const inv = await invite(g.campaign.id);
    const res = await call("POST", "/join", { player: "short", body: { campaign_id: g.campaign.id, invite_token: inv.token } });
    expect(res.status).toBe(401);
  });

  it("admin can add matches", async () => {
    const g = await newGame("M");
    const res = await call("POST", `/admin/campaigns/${g.campaign.id}/matches`, { admin: ADMIN, body: { title: "Seconda" } });
    expect(res.status).toBe(201);
    const detail = await call("GET", `/campaigns/${g.campaign.id}`, { admin: ADMIN });
    expect(detail.data.matches.map((m: { title: string }) => m.title)).toEqual(["Prima partita", "Seconda"]);
  });
});

describe("isolation between campaigns", () => {
  it("a member of A cannot read B's campaign or matches", async () => {
    const a = await newGame("Campagna A");
    const b = await newGame("Campagna B");
    const p = playerKey();
    const invA = await invite(a.campaign.id);
    await call("POST", "/join", { player: p, body: { campaign_id: a.campaign.id, invite_token: invA.token } });

    expect((await call("GET", `/campaigns/${b.campaign.id}`, { player: p })).status).toBe(403);
    expect((await call("GET", `/matches/${b.match.id}`, { player: p })).status).toBe(403);
    const list = await call("GET", "/campaigns", { player: p });
    expect(list.data.campaigns.map((c: { id: string }) => c.id)).toEqual([a.campaign.id]);
  });

  it("a MatchDO reads only its own CampaignDO and cannot be rebound to another campaign", async () => {
    const a = await newGame("Solo A");
    const b = await newGame("Solo B");
    const stub = env.MATCH.get(env.MATCH.idFromName(a.match.id));

    await runInDurableObject(stub, async (instance: MatchDO) => {
      const info = await instance.campaignInfo();
      expect(info.campaign_id).toBe(a.campaign.id);
      expect(info.title).toBe("Solo A");
      // Re-initialising with B's campaign is refused: the binding is fixed at creation.
      expect(() => instance.init(a.match.id, b.campaign.id, "x", null)).toThrow(/another campaign/);
      // Idempotent re-init with the same values is fine.
      expect(instance.init(a.match.id, a.campaign.id, "x", null).campaign_id).toBe(a.campaign.id);
    });
  });
});

describe("migrations", () => {
  it("record schema_version in every DO type", async () => {
    const g = await newGame("Schema");
    const res = await call("GET", `/matches/${g.match.id}`, { admin: ADMIN });
    expect(res.data.campaign.schema_version).toBe(10);
    const stub = env.MATCH.get(env.MATCH.idFromName(g.match.id));
    await runInDurableObject(stub, async (_i: MatchDO, state) => {
      const v = state.storage.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key='schema_version'").one();
      expect(v.value).toBe("14");
      const hf = state.storage.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key='hf_session_id'").one();
      expect(hf.value).toMatch(/^[0-9a-f-]{36}$/);
    });
  });
});
