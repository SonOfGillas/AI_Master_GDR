import { z } from "zod";

import { PokeroleSettingsSchema } from "./pokerole/settings";

// The games the app can play (docs/PIANO_POKEROLE.md, 8). Call of Cthulhu stays where it was, in
// match/, sheets/ and dice/; every other game lives in its own folder here.

export const GAME_IDS = ["coc7", "pokerole3"] as const;
export type GameId = (typeof GAME_IDS)[number];

/** Campaigns and matches made before the second game have no stored value: they are Cthulhu. */
export const DEFAULT_GAME: GameId = "coc7";

export const asGame = (value: string | null | undefined): GameId => GAME_IDS.find((g) => g === value) ?? DEFAULT_GAME;

export interface GameModule {
  name: string;
  /** False while the game's own turn engine does not exist: its matches open, but the Master never runs. */
  playable: boolean;
  /** Choices made when the campaign is created; null = the game has none. */
  settings: z.ZodType | null;
}

export const GAMES: Record<GameId, GameModule> = {
  coc7: { name: "Call of Cthulhu", playable: true, settings: null },
  pokerole3: { name: "Pokérole", playable: false, settings: PokeroleSettingsSchema },
};
