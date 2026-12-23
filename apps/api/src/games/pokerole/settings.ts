import { z } from "zod";

/** Trainer and Pokémon ranks, lowest first. */
export const RANKS = ["iniziale", "principiante", "standard", "avanzato", "esperto", "asso", "maestro", "campione"] as const;
export type Rank = (typeof RANKS)[number];

/** Chosen when the game is created (docs/PIANO_POKEROLE.md, 3.1 and decisions 5 and 6). */
export const PokeroleSettingsSchema = z
  .object({
    /** The attribute special defence is read from: the rulebook leaves the choice to the Narrator, once for all. */
    special_defense: z.enum(["percezione", "vitalita"]).default("percezione"),
    lethal: z.boolean().default(false),
    region: z.string().trim().max(60).default(""),
    starting_rank: z.enum(RANKS).default("principiante"),
  })
  .strict();
export type PokeroleSettings = z.infer<typeof PokeroleSettingsSchema>;
