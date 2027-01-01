import { z } from "zod";

import { extractJson } from "../../llm/client";
import { LEVELS, PLACES } from "./encounters";
import { CATEGORIES } from "./contest";
import { CUPS } from "./league";
import { NATURES, type Points } from "./rules";
import { RANKS } from "./settings";

// God mode for Pokérole (Riccardo, 26/12/2026), as in Cthulhu (match/god.ts): the admin says in their own words what
// the Master got wrong; a small call turns it into operations; the server checks each one and applies it (story.ts).

const Name = z.string().trim().min(1).max(120);
const Words = (n: number) => z.string().trim().max(n);
const Slug = z.string().trim().min(1).max(40);
const Count = z.coerce.number().int().min(0).max(99);
/** Final values, as they are read on the sheet. */
const Values = z.record(z.string().max(20), z.coerce.number().int().min(0).max(14));
const Statuses = z.array(z.enum(["bruciatura", "paralisi", "congelamento", "veleno", "intossicazione", "sonno"])).max(6);

const GodOpSchema = z.discriminatedUnion("tipo", [
  z.object({
    tipo: z.literal("allenatore"), chi: Name, nome: Name.max(60).optional(), ps: Count.optional(), volonta: Count.optional(), soldi: z.coerce.number().int().min(0).max(9_999_999).optional(),
    rango: z.enum(RANKS).optional(), natura: z.enum(NATURES).optional(), valori: Values.optional(), medaglie: z.array(Name).max(12).optional(), traguardi: z.array(Words(160).min(1)).max(8).optional(),
    traguardi_raggiunti: z.array(z.coerce.number().int().min(1).max(8)).max(8).optional(), storia: Words(2_000).optional(), allenato_oggi: z.boolean().optional(),
    lega: z.object({ torneo: Count, superquattro: Count, campione: z.boolean() }).partial().optional(),
  }),
  z.object({
    tipo: z.literal("pokemon"), chi: Name, pokemon: Name, soprannome: Words(40).optional(), ps: Count.optional(), volonta: Count.optional(), stato: Statuses.optional(),
    felicita: z.coerce.number().int().min(0).max(5).optional(), lealta: z.coerce.number().int().min(0).max(5).optional(), allenamento: z.coerce.number().int().min(0).max(999).optional(),
    rango: z.enum(RANKS).optional(), natura: z.enum(NATURES).optional(), specie: Name.optional(), abilita: Name.optional(), mosse: z.array(Name).min(1).max(20).optional(), valori: Values.optional(),
    /** "" = nothing. */
    tiene: Words(80).optional(), posto: z.enum(["squadra", "box"]).optional(),
  }),
  z.object({ tipo: z.literal("dai_pokemon"), chi: Name, specie: Name, rango: z.enum(RANKS).default("principiante"), soprannome: Words(40).default("") }),
  z.object({ tipo: z.literal("togli_pokemon"), chi: Name, pokemon: Name }),
  z.object({ tipo: z.literal("passa_pokemon"), da: Name, pokemon: Name, a: Name }),
  // How many they have in the end, like every other value: a difference was read the wrong way round.
  z.object({ tipo: z.literal("strumento"), chi: Name, nome: Name, quanti: Count }),
  z.object({ tipo: z.literal("oggetto"), chi: Name, nome: Name.max(60), che_cos_e: Words(200).default(""), togli: z.boolean().default(false) }),
  z.object({ tipo: z.literal("fuori"), chi: Name, pokemon: z.array(Name).max(6) }),
  // One of a battle under way, on either side.
  z.object({ tipo: z.literal("in_lotta"), chi: Name, ps: Count.optional(), volonta: Count.optional(), stato: Statuses.optional() }),
  z.object({ tipo: z.literal("ferma_lotta"), chi: Name }),
  z.object({ tipo: z.literal("incontro"), chi: Name, specie: z.array(Name).min(1).max(3), quanti: z.coerce.number().int().min(1).max(6).default(1), livello: z.enum(LEVELS).catch("normale"), obbligata: z.boolean().default(false) }),
  z.object({
    tipo: z.literal("sfida"), chi: Name, avversario: Name, presentazione: Words(300).default(""), battuta: Words(200).default(""), specie: z.array(Name).max(6).default([]), quanti: z.coerce.number().int().min(1).max(6).default(1),
    livello: z.enum(LEVELS).catch("normale"), obbligata: z.boolean().default(false), mai_resa: z.boolean().default(false), gara: z.enum(CUPS).nullable().catch(null).default(null), medaglia: Words(80).default(""), tipo_palestra: Words(40).default(""), doppia: z.boolean().default(false),
  }),
  z.object({ tipo: z.literal("togli_incontro"), chi: Name }),
  z.object({ tipo: z.literal("concorso"), chi: Name, nome: Words(80).default(""), categoria: z.enum(CATEGORIES), livello: z.enum(LEVELS).catch("normale"), rivali: z.array(Name).max(3).default([]) }),
  z.object({ tipo: z.literal("togli_concorso") }),
  z.object({ tipo: z.literal("togli_tiri"), chi: Words(120).default("") }),
  z.object({ tipo: z.literal("prova_palestra"), capo: Name, superata: z.boolean() }),
  z.object({
    tipo: z.literal("scena"), luogo: Words(120).min(1).optional(), meteo: Words(80).optional(), presenti: z.array(Words(80).min(1)).max(10).optional(), ambiente: z.enum(PLACES).optional(),
    centro: z.boolean().optional(), negozio: z.boolean().optional(),
  }),
  z.object({ tipo: z.literal("ora"), giorno: z.coerce.number().int().min(1).max(999).optional(), ora: Words(10).optional() }),
  // Something that must happen now, once: the Master tells it when it goes on.
  z.object({ tipo: z.literal("adesso"), testo: Words(600).min(3) }),
  z.object({ tipo: z.literal("fatto"), testo: Words(300).min(3), importanza: z.coerce.number().int().min(1).max(5).catch(4).default(4) }),
  z.object({ tipo: z.literal("togli_fatto"), numero: z.coerce.number().int().min(1) }),
  z.object({ tipo: z.literal("riassunto"), testo: Words(3_500).min(20) }),
  z.object({ tipo: z.literal("persona"), nome: Name.max(60), scheda: Words(400).min(3) }),
  z.object({ tipo: z.literal("togli_persona"), nome: Name }),
  // Whether they may ever give up a battle.
  z.object({ tipo: z.literal("mai_resa"), nome: Name, attivo: z.boolean().default(true) }),
  z.object({ tipo: z.literal("area"), nome: Name, nuovo_nome: Words(60).min(1).optional(), qui: z.boolean().optional(), elimina: z.boolean().optional() }),
  z.object({ tipo: z.literal("missione"), titolo: Name, stato: z.enum(["nascosta", "presa", "compiuta", "fallita"]) }),
  z.object({ tipo: z.literal("nascondi_messaggio"), id: z.coerce.number().int() }),
  z.object({ tipo: z.literal("torna_a"), messaggio: z.coerce.number().int().min(0) }),
  // Followed at every turn until it is taken away. `voce`: about how it is told, so the narrator reads it too.
  z.object({ tipo: z.literal("regia"), id: Slug, testo: Words(600).min(3), voce: z.boolean().default(false) }),
  z.object({ tipo: z.literal("togli_regia"), id: Slug }),
  // Where the story goes: the long-term plan is written again with it.
  z.object({ tipo: z.literal("piano"), id: Slug, testo: Words(600).min(3) }),
  z.object({ tipo: z.literal("togli_piano"), id: Slug }),
]);
export type GodOp = z.infer<typeof GodOpSchema>;
/** What a correction has done, for the admin and for the Master of the next turn. */
export interface GodResult { answer: string; done: string[]; failed: string[] }

/** The reply: a short answer and the operations; each one checked alone, so one mistake does not drop the rest. */
export function parseGod(raw: string): { answer: string; ops: GodOp[]; invalid: string[] } {
  let obj: { risposta?: unknown; operazioni?: unknown };
  try {
    obj = extractJson(raw) as typeof obj;
  } catch {
    return { answer: "", ops: [], invalid: ["risposta non leggibile"] };
  }
  const ops: GodOp[] = [];
  const invalid: string[] = [];
  for (const o of Array.isArray(obj?.operazioni) ? obj.operazioni : []) {
    const r = GodOpSchema.safeParse(o);
    if (r.success) ops.push(r.data);
    else invalid.push(`${JSON.stringify(o).slice(0, 160)}: ${r.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).slice(0, 2).join("; ")}`);
  }
  // Back in time first, then battles that end: the other changes apply to what is left.
  const first = (o: GodOp) => (o.tipo === "torna_a" ? 0 : o.tipo === "ferma_lotta" ? 1 : 2);
  ops.sort((a, b) => first(a) - first(b));
  return { answer: typeof obj?.risposta === "string" ? obj.risposta.slice(0, 1_500) : "", ops: ops.slice(0, 40), invalid };
}

/** Points to have spent so that the sheet reads these final values; the names it does not know come back apart. */
export function respend(spent: { attributes: Points; social: Points; skills: Points }, now: { attributes: Points; social: Points; skills: Points }, wanted: Record<string, number>, keyOf: (s: string) => string) {
  const next = { attributes: { ...spent.attributes }, social: { ...spent.social }, skills: { ...spent.skills } };
  const said: string[] = [];
  const unknown: string[] = [];
  for (const [name, n] of Object.entries(wanted)) {
    const k = keyOf(name);
    const group = (["attributes", "social", "skills"] as const).find((g) => k in now[g]);
    if (!group) {
      unknown.push(name);
      continue;
    }
    const had = next[group][k] ?? 0;
    next[group][k] = Math.max(0, had + n - now[group][k]!);
    said.push(`${name} ${now[group][k]! + next[group][k]! - had}`);
  }
  return { next, said, unknown };
}
