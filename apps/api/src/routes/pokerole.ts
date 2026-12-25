import { z } from "zod";

import type { Env } from "../env";
import { AdventureBody, PremadeBody } from "../games/pokerole/adventures";
import { ENTRY, KINDS, TYPES, type Kind } from "../games/pokerole/data";
import { PersonSchema, SpriteSchema } from "../games/pokerole/people";
import { RANKS } from "../games/pokerole/settings";
import { badRequest, json, notFound, parseBody } from "../http";
import { RULES } from "./pokerole-match";
import { campaignFor, fromBase64, type ContentHandler } from "./content";

// Admin routes for the Pokérole data (docs/API.md). The router has already checked the admin key and the game.
// Players never get these lists: a species they have not met is a spoiler (plan, 4.2).

const Sha = z.string().regex(/^[0-9a-f]{64}$/);
const KindName = z.enum(KINDS);

const EntriesBody = z.object({ kind: KindName, entries: z.array(z.object({ hash: z.string().regex(/^[0-9a-f]{8,64}$/), data: z.record(z.string(), z.unknown()) })).min(1).max(50) });
const ImagesBody = z.object({
  images: z.array(z.object({
    mime: z.enum(["image/webp", "image/png"]), width: z.number().int().min(1).max(4_000), height: z.number().int().min(1).max(4_000), data_base64: z.string().min(4).max(700_000), icon: z.string().regex(/^[a-z_0-9]{2,30}$/).optional(),
  })).min(1).max(40),
});
const Hash = z.string().regex(/^[0-9a-f]{8,64}$/);
const PeopleBody = z.object({
  people: z.array(z.object({ hash: Hash, data: PersonSchema })).max(60).default([]),
  sprites: z.array(z.object({ hash: Hash, data: SpriteSchema })).max(200).default([]),
});
const Ids = z.array(z.string().max(80)).max(5_000);
const FinishBody = z.object({
  ids: z.object({ species: Ids.min(1), moves: Ids.min(1), abilities: Ids.min(1), items: Ids }),
  doubts: z.array(z.object({ kind: z.string().max(40), who: z.string().max(120), page: z.number().int().min(0), text: z.string().max(400) })).max(2_000),
});
const EditBody = z.object({ patch: z.record(z.string(), z.unknown()).nullable() });
const SettleBody = z.object({ settled: z.boolean() });

const jsonText = (text: string) => new Response(text, { headers: { "content-type": "application/json; charset=utf-8" } });

const kindOf = (value: string | undefined): Kind => {
  const k = KINDS.find((x) => x === value);
  if (!k) throw notFound("Elenco sconosciuto");
  return k;
};

const RankName = z.enum(RANKS).catch("principiante");
const found = <T>(x: T | null | false): T => {
  if (!x) throw notFound("Non c'è più");
  return x;
};
const made = (x: { id: string; warnings: string[] } | { error: string } | null) => {
  const r = found(x);
  if ("error" in r) throw badRequest(r.error);
  return r;
};

export const pokeroleRoutes: [string, string, ContentHandler][] = [
  ["GET", "pokerole", async (_r, env, [c]) => json({ ...(await (await campaignFor(env, c!)).pkOverview()), types: TYPES })],
  ["GET", "pokerole/state", async (_r, env, [c]) => json(await (await campaignFor(env, c!)).pkState())],
  [
    "POST",
    "pokerole/entries",
    async (r, env, [c]) => {
      const body = await parseBody(r, EntriesBody);
      const rows = body.entries.map((e) => {
        const parsed = ENTRY[body.kind].safeParse(e.data);
        if (!parsed.success) throw badRequest(`${String(e.data.id)}: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
        return { hash: e.hash, data: parsed.data };
      });
      return json(await (await campaignFor(env, c!)).pkPutEntries(body.kind, rows));
    },
  ],
  [
    "POST",
    "pokerole/images",
    async (r, env, [c]) => {
      const body = await parseBody(r, ImagesBody);
      return json(await (await campaignFor(env, c!)).pkPutImages(body.images.map(({ data_base64, ...i }) => ({ ...i, data: fromBase64(data_base64) }))));
    },
  ],
  [
    "POST",
    "pokerole/finish",
    async (r, env, [c]) => {
      const body = await parseBody(r, FinishBody);
      return json(await (await campaignFor(env, c!)).pkFinish(body.ids, body.doubts));
    },
  ],
  // The people of the setting and the sprites (people.ts).
  ["GET", "pokerole/people", async (_r, env, [c]) => json(await (await campaignFor(env, c!)).pkPeopleState())],
  [
    "POST",
    "pokerole/people",
    async (r, env, [c]) => {
      const body = await parseBody(r, PeopleBody);
      return json(await (await campaignFor(env, c!)).pkPutPeople(body.people, body.sprites));
    },
  ],
  [
    "POST",
    "pokerole/people/finish",
    async (r, env, [c]) => {
      const { people, sprites } = await parseBody(r, z.object({ people: Ids, sprites: Ids }));
      return json(await (await campaignFor(env, c!)).pkKeepPeople(people, sprites));
    },
  ],
  [
    "PUT",
    "pokerole/doubts/:id",
    async (r, env, [c, n]) => {
      const { settled } = await parseBody(r, SettleBody);
      if (!(await (await campaignFor(env, c!)).pkSettle(Number(n), settled))) throw notFound("Dubbio non trovato");
      return json({ settled });
    },
  ],
  // Adventures and ready-made characters (adventures.ts).
  ["GET", "pokerole/adventures", async (_r, env, [c]) => json(await (await campaignFor(env, c!)).pkAdventures())],
  ["POST", "pokerole/adventures", async (r, env, [c]) => json({ id: await (await campaignFor(env, c!)).pkPutAdventure(null, await parseBody(r, AdventureBody)) }, 201)],
  ["GET", "pokerole/adventures/:id", async (_r, env, [c, id]) => json(found(await (await campaignFor(env, c!)).pkAdventure(id!)))],
  ["PUT", "pokerole/adventures/:id", async (r, env, [c, id]) => json({ id: found(await (await campaignFor(env, c!)).pkPutAdventure(id!, await parseBody(r, AdventureBody))) })],
  ["DELETE", "pokerole/adventures/:id", async (_r, env, [c, id]) => json({ ok: found(await (await campaignFor(env, c!)).pkDropAdventure(id!)) })],
  ["POST", "pokerole/premades", async (r, env, [c]) => json(made(await (await campaignFor(env, c!)).pkPutPremade(null, await parseBody(r, PremadeBody))), 201)],
  // What the creation page needs, for a character that nobody plays yet: every species, not only those to begin with.
  [
    "GET",
    "pokerole/premades/creation",
    async (_r, env, [c]) => {
      const campaign = await campaignFor(env, c!);
      const [species, shop] = await Promise.all([campaign.pkList("species"), campaign.pkShop()]);
      return jsonText(`{"rules":${JSON.stringify(RULES)},"starters":${species},"shop":${shop}}`);
    },
  ],
  ["GET", "pokerole/premades/creation/:id", async (r, env, [c, species]) => jsonText(found(await (await campaignFor(env, c!)).pkAnyStarter(species!, RankName.parse(new URL(r.url).searchParams.get("rank")))))],
  ["GET", "pokerole/premades/:id", async (_r, env, [c, id]) => jsonText(found(await (await campaignFor(env, c!)).pkPremade(id!)))],
  ["PUT", "pokerole/premades/:id", async (r, env, [c, id]) => json(made(await (await campaignFor(env, c!)).pkPutPremade(id!, await parseBody(r, PremadeBody))))],
  ["DELETE", "pokerole/premades/:id", async (_r, env, [c, id]) => json({ ok: found(await (await campaignFor(env, c!)).pkDropPremade(id!)) })],
  [
    "POST",
    "pokerole/premades/:id/pokemon",
    async (r, env, [c, id]) => {
      const { species, rank } = await parseBody(r, z.object({ species: z.string().trim().min(1).max(80), rank: z.enum(RANKS) }).strict());
      return json(made(await (await campaignFor(env, c!)).pkGrowPremade(id!, species, rank)));
    },
  ],
  [
    "GET",
    "pokerole/:id",
    async (_r, env, [c, kind]) => jsonText(await (await campaignFor(env, c!)).pkList(kindOf(kind))),
  ],
  [
    "GET",
    "pokerole/:id/:id",
    async (_r, env, [c, kind, id]) => {
      const e = await (await campaignFor(env, c!)).pkEntry(kindOf(kind), id!);
      if (!e) throw notFound("Voce non trovata");
      return jsonText(e);
    },
  ],
  [
    "PATCH",
    "pokerole/:id/:id",
    async (r, env, [c, kind, id]) => {
      const { patch } = await parseBody(r, EditBody);
      const e = await (await campaignFor(env, c!)).pkEdit(kindOf(kind), id!, patch);
      if (!e) throw notFound("Voce non trovata");
      if ("error" in e) throw badRequest(e.error);
      return jsonText(e.json);
    },
  ],
];

/** A picture, for whoever is in the campaign. Its name is the hash of its bytes: it never changes. */
export async function pokeroleImage(env: Env, campaignId: string, sha: string): Promise<Response> {
  if (!Sha.safeParse(sha).success) throw notFound("Immagine non trovata");
  const f = await (await campaignFor(env, campaignId)).pkImage(sha);
  if (!f) throw notFound("Immagine non trovata");
  return new Response(f.data, { headers: { "content-type": f.mime, "cache-control": "private, max-age=31536000, immutable" } });
}

/** The picture of a keyword, by its key. A new import may bring a better one: kept for a day. */
export async function pokeroleIcon(env: Env, campaignId: string, key: string): Promise<Response> {
  const f = /^[a-z_0-9]{2,30}$/.test(key) ? await (await campaignFor(env, campaignId)).pkIcon(key) : null;
  if (!f) throw notFound("Immagine non trovata");
  return new Response(f.data, { headers: { "content-type": f.mime, "cache-control": "private, max-age=86400" } });
}

/** The faces a player can choose from. */
export async function pokeroleGallery(env: Env, campaignId: string): Promise<Response> {
  return json({ sprites: await (await campaignFor(env, campaignId)).pkGallery() });
}

export async function pokeroleSprite(env: Env, campaignId: string, key: string): Promise<Response> {
  const f = /^[a-z0-9-]{1,60}$/.test(key) ? await (await campaignFor(env, campaignId)).pkSprite(key) : null;
  if (!f) throw notFound("Immagine non trovata");
  return new Response(f.data, { headers: { "content-type": f.mime, "cache-control": "private, max-age=86400" } });
}
