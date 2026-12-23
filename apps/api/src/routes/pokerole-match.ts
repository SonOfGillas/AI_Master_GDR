import { SCRIPT_MAX } from "../games/pokerole/direction";
import { z } from "zod";

import { campaignStub, directory, type Env } from "../env";
import {
  AGES, HUMAN, NATURES, POKEMON_SKILLS, PokemonDraft, RANK_POINTS, SOCIAL, START_MONEY, TEAM_SIZE, TRAINER_ATTRIBUTES, TRAINER_SKILLS, TrainerDraft,
} from "../games/pokerole/rules";
import { ORDERS } from "../games/pokerole/opponent";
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

const ArenaBody = z.object({
  kind: z.enum(["wild", "trainer"]),
  rank: z.enum(RANKS),
  size: z.number().int().min(1).max(TEAM_SIZE).default(1),
  species: z.string().max(80).nullable().default(null),
  team: z.array(z.object({ id: z.string().max(80), ability: z.string().max(80).nullable().default(null) })).min(1).max(TEAM_SIZE),
  reactions: z.enum(ORDERS).default("chiedi"),
}).strict();
const Seq = z.number().int().min(1);
const Choice = z.object({
    type: z.enum(["ball", "move", "hold", "finish", "switch", "item", "flames", "ice", "flee", "leave", "take", "dodge", "clash", "will"]),
    move: z.string().max(80).optional(), hits: z.number().int().min(1).max(5).optional(), to: z.string().max(80).optional(), when: z.enum(["now", "end"]).optional(),
    item: z.string().max(80).optional(), target: z.string().max(80).optional(), qty: z.number().int().min(1).max(20).optional(), use: z.enum(["pain", "luck", "fate"]).optional(),
  }).strict();
const ChoiceBody = z.object({ seq: Seq, choice: Choice }).strict();

// The story (phase 5): one address for what a player does, one for what only the admin may.
const Said = z.string().trim().min(1).max(4_000);
const Id = z.string().max(80);
const Order = z.enum(ORDERS);
const TurnActs = [z.object({ do: z.literal("undo") }), z.object({ do: z.literal("again") }), z.object({ do: z.literal("retry") })] as const;
const StoryBody = z.discriminatedUnion("do", [
  z.object({ do: z.literal("say"), text: Said }), z.object({ do: z.literal("pass") }), z.object({ do: z.literal("ask"), text: Said }),
  z.object({ do: z.literal("roll"), check: Id, will: z.boolean().default(false) }), ...TurnActs,
  z.object({ do: z.literal("fight"), team: z.array(Id).max(TEAM_SIZE).default([]), reactions: Order.default("chiedi") }),
  z.object({ do: z.literal("center") }),
  z.object({ do: z.literal("treat"), item: Id, pokemon: Id }),
  z.object({ do: z.literal("trade"), action: z.enum(["buy", "sell"]), item: Id, qty: z.number().int().min(1).max(99), pocket: Pocket.optional() }),
]);
const AdminBody = z.discriminatedUnion("do", [
  z.object({ do: z.literal("start"), notes: z.string().trim().max(3_000).default(""), script: z.string().trim().max(SCRIPT_MAX).default("") }), z.object({ do: z.literal("proceed") }), z.object({ do: z.literal("direct"), text: Said.max(600) }), ...TurnActs,
]);
const BattleBody = z.discriminatedUnion("do", [
  z.object({ do: z.literal("choose"), seq: Seq, choice: Choice }), z.object({ do: z.literal("undo"), seq: Seq }), z.object({ do: z.literal("react"), reactions: Order }),
  z.object({ do: z.literal("ball"), seq: Seq, item: Id }), z.object({ do: z.literal("close"), seq: Seq }),
]);
/** The last message the page already has. */
const after = (request: Request) => Math.max(0, Number(new URL(request.url).searchParams.get("after")) || 0);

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
  ["GET", "/matches/:id/pokerole/arena", async ({ stub, keyHash }) => text(await stub.pkArena(player(keyHash)))],
  ["POST", "/matches/:id/pokerole/arena", async ({ request, stub, keyHash }) => text(await stub.pkArenaStart(player(keyHash), await parseBody(request, ArenaBody)), 201)],
  ["DELETE", "/matches/:id/pokerole/arena", async ({ stub, keyHash }) => text(await stub.pkArenaClose(player(keyHash)))],
  [
    "POST",
    "/matches/:id/pokerole/arena/choose",
    async ({ request, stub, keyHash }) => {
      const b = await parseBody(request, ChoiceBody);
      return text(await stub.pkArenaChoose(player(keyHash), b.seq, b.choice));
    },
  ],
  ["POST", "/matches/:id/pokerole/arena/undo", async ({ request, stub, keyHash }) => text(await stub.pkArenaUndo(player(keyHash), (await parseBody(request, z.object({ seq: Seq }))).seq))],
  ["PUT", "/matches/:id/pokerole/arena/reactions", async ({ request, stub, keyHash }) => text(await stub.pkArenaReact(player(keyHash), (await parseBody(request, z.object({ reactions: z.enum(ORDERS) }))).reactions))],
  ["GET", "/matches/:id/pokerole/story", async ({ request, stub, keyHash }) => text(await stub.pkStory(keyHash, after(request), keyHash === null))],
  ["POST", "/matches/:id/pokerole/story", async ({ request, stub, keyHash }) => text(await stub.pkStoryDo(player(keyHash), await parseBody(request, StoryBody), after(request), false))],
  ["GET", "/matches/:id/pokerole/story/shop", async ({ stub }) => text(await stub.pkStoryShop())],
  ["GET", "/matches/:id/pokerole/story/battle", async ({ stub, keyHash }) => text(await stub.pkStoryBattle(keyHash, null))],
  ["POST", "/matches/:id/pokerole/story/battle", async ({ request, stub, keyHash }) => text(await stub.pkStoryBattleDo(player(keyHash), await parseBody(request, BattleBody)))],
  ["GET", "/matches/:id/pokerole/story/battle/:id", async ({ stub, params, keyHash }) => text(await stub.pkStoryBattle(keyHash, params[1]!))],
  ["GET", "/admin/matches/:id/pokerole/story", async ({ stub }) => text(await stub.pkStorySecrets())],
  ["POST", "/admin/matches/:id/pokerole/story", async ({ request, stub }) => text(await stub.pkStoryDo(null, await parseBody(request, AdminBody), after(request), true))],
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
