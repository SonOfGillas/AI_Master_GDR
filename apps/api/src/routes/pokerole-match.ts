import { z } from "zod";

import { campaignStub, directory, type Env } from "../env";
import {
  AGES, HUMAN, NATURES, POKEMON_SKILLS, PokemonDraft, RANK_POINTS, SOCIAL, START_MONEY, TEAM_SIZE, TRAINER_ATTRIBUTES, TRAINER_SKILLS, TrainerDraft,
} from "../games/pokerole/rules";
import { RANKS } from "../games/pokerole/settings";
import { badRequest, notFound, parseBody, unauthorized } from "../http";
import type { MatchDO } from "../do/match";

// The players' side of Pokérole (docs/API.md): creation, team, box, bag. The router has already checked that
// the caller is in the match's campaign. keyHash null = the admin key.

interface Ctx {
  request: Request;
  env: Env;
  stub: DurableObjectStub<MatchDO>;
  params: string[];
  keyHash: string | null;
  campaignId: string;
}
export type PokeroleMatchHandler = (ctx: Ctx) => Promise<Response>;

const text = (body: string, status = 200) => new Response(body, { status, headers: { "content-type": "application/json; charset=utf-8" } });

const player = (keyHash: string | null): string => {
  if (keyHash === null) throw unauthorized("Serve la chiave giocatore (X-Player-Key): gli allenatori sono dei giocatori");
  return keyHash;
};

const CreateBody = z.object({
  trainer: TrainerDraft,
  pokemon: PokemonDraft,
  purchases: z.array(z.object({ item: z.string().max(80), qty: z.number().int().min(1).max(50) })).max(40).default([]),
});
const PokemonBody = z.object({
  place: z.enum(["team", "box"]).optional(),
  index: z.number().int().min(0).max(1_000).optional(),
  nickname: z.string().trim().max(40).optional(),
  held: z.string().max(80).nullable().optional(),
}).strict();
const Pocket = z.enum(["grande", "piccola", "pozioni"]);
const BagBody = z.object({ item: z.string().max(80), from: Pocket, to: Pocket, qty: z.number().int().min(1).max(999) });
const GoalBody = z.object({ done: z.boolean() });
const GiveBody = z.object({
  pokemon: z.object({ species: z.string().max(80), rank: z.enum(RANKS), nickname: z.string().trim().max(40).default("") }).optional(),
  item: z.object({ id: z.string().max(80), qty: z.number().int().min(1).max(99) }).optional(),
  money: z.number().int().min(-1_000_000).max(1_000_000).optional(),
}).strict();

/** The tables of creation: the page does its sums with these, and the server checks them again. */
const RULES = {
  natures: NATURES, ages: AGES, ranks: RANK_POINTS, human: HUMAN, money: START_MONEY, team_size: TEAM_SIZE,
  trainer_attributes: TRAINER_ATTRIBUTES, social: SOCIAL, trainer_skills: TRAINER_SKILLS, pokemon_skills: POKEMON_SKILLS,
};

const edit: PokeroleMatchHandler = async ({ request, stub, params, keyHash }) => text(await stub.pkEditPokemon(keyHash, params[1]!, await parseBody(request, PokemonBody)));

export const pokeroleMatchRoutes: [string, string, PokeroleMatchHandler][] = [
  ["GET", "/matches/:id/pokerole", async ({ stub, keyHash }) => text(await stub.pkView(keyHash))],
  [
    "GET",
    "/matches/:id/pokerole/creation",
    async ({ env, stub, campaignId }) => {
      if ((await stub.info()).game !== "pokerole3") throw badRequest("Questa partita non è di Pokérole");
      const campaign = campaignStub(env, campaignId);
      const [starters, shop] = await Promise.all([campaign.pkStarters(), campaign.pkShop()]);
      return text(`{"rules":${JSON.stringify(RULES)},"starters":${starters},"shop":${shop}}`);
    },
  ],
  ["GET", "/matches/:id/pokerole/creation/:id", async ({ stub, params }) => text(await stub.pkStarter(params[1]!))],
  [
    "POST",
    "/matches/:id/pokerole/trainer",
    async ({ request, env, stub, keyHash, campaignId }) => {
      const key = player(keyHash);
      const body = await parseBody(request, CreateBody);
      const name = (await directory(env).myNames(key)).find((x) => x.campaign_id === campaignId)?.display_name;
      return text(await stub.pkCreate(key, name ?? "Giocatore", body.trainer, body.pokemon, body.purchases), 201);
    },
  ],
  ["DELETE", "/matches/:id/pokerole/trainer", async ({ stub, keyHash }) => text(await stub.pkRemove(player(keyHash), null))],
  [
    "PUT",
    "/matches/:id/pokerole/goals/:id",
    async ({ request, stub, params, keyHash }) => {
      const index = Number(params[1]);
      if (!Number.isInteger(index) || index < 0) throw notFound("Traguardo non trovato");
      return text(await stub.pkGoal(player(keyHash), index, (await parseBody(request, GoalBody)).done));
    },
  ],
  [
    "POST",
    "/matches/:id/pokerole/bag",
    async ({ request, stub, keyHash }) => {
      const b = await parseBody(request, BagBody);
      return text(await stub.pkMoveItem(player(keyHash), b.item, b.from, b.to, b.qty));
    },
  ],
  ["GET", "/matches/:id/pokerole/pokemon/:id", async ({ stub, params, keyHash }) => text(await stub.pkSheet(keyHash, params[1]!))],
  ["PATCH", "/matches/:id/pokerole/pokemon/:id", edit],
  ["DELETE", "/admin/matches/:id/pokerole/trainers/:id", async ({ stub, params }) => text(await stub.pkRemove(null, params[1]!))],
  [
    "POST",
    "/admin/matches/:id/pokerole/trainers/:id/give",
    async ({ request, stub, params }) => {
      const body = await parseBody(request, GiveBody);
      if (Object.keys(body).length !== 1) throw badRequest("Una cosa alla volta: un Pokémon, uno strumento o dei soldi");
      return text(await stub.pkGive(params[1]!, body));
    },
  ],
];
