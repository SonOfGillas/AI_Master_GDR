import type { MoveEntry } from "./data";
import { iconsOf } from "./icons";
import { moveFx, SCENE, type MoveFx, type Op, type Status } from "./effects";

// What a move is good for out of a battle (docs/PIANO_POKEROLE.md, chapter 23). The rulebook says it openly for a few;
// for the others it comes from what they do in one: whoever can call the rain can call it anywhere. What is certain
// (healing, points to an attribute, how long it holds) is the server's; the rest is told by the Master.

export interface Outside {
  text: string;
  /** "scena", a few minutes, some hours, or nothing that remains. */
  lasts: "scena" | "breve" | "ore" | null;
  /** For "ore". */
  minutes: number;
  /** It costs a point of Will. */
  will: boolean;
  heal: number;
  cure: Status[] | "tutti" | null;
  /** HP back a little at a time, as long as it holds. */
  regrow: boolean;
  /** Points added to attributes, on who it is aimed at. */
  boosts: Record<string, number>;
  /** Who gets the good it does: itself, one of the companions, all of those out. "other": it is aimed elsewhere. */
  on: "self" | "mate" | "all" | "other";
  /** Whoever uses it is spent. */
  faints: boolean;
  /** It is done to somebody: with nobody there to feel it, nothing remains. */
  aimed: boolean;
  /** Goes on even if who made it is called back. */
  stays: boolean;
}

/** What the force of each type can do to things, when no battle is on. */
const CAN: Record<string, string> = {
  normale: "Colpisce, spinge o rompe qualcosa", fuoco: "Accende, scalda, scioglie il ghiaccio, fa luce", acqua: "Spegne, bagna, lava via, riempie",
  erba: "Fa muovere piante e radici", elettro: "Dà corrente, accende o manda in tilt una macchina", ghiaccio: "Gela, raffredda, blocca con il ghiaccio",
  lotta: "Sfonda, solleva, spacca", veleno: "Corrode o rende velenoso", terra: "Smuove il terreno", volante: "Muove l'aria, arriva in alto", psico: "Sposta le cose senza toccarle",
  coleottero: "Punge, taglia, tesse", roccia: "Spacca o ammucchia pietre", spettro: "Spaventa, passa dove gli altri non passano", drago: "Libera una forza che si vede da lontano",
  buio: "Inganna, coglie di sorpresa", acciaio: "Taglia, piega o regge il metallo", folletto: "Incanta, illumina",
};
const WEATHER: Record<string, string> = { sole: "sole forte", pioggia: "pioggia", sabbia: "tempesta di sabbia", neve: "neve", bufera: "bufera", desertico: "caldo da deserto", temporale: "temporale", vento: "vento misterioso" };
const TERRAIN: Record<string, string> = { erboso: "erba alta e viva", elettrico: "scariche elettriche", psichico: "energia psichica", nebbioso: "nebbia" };
/** Problems out of a battle (pp. 88-91): what they do, and for how many minutes; 0 = until treated or gone at once. */
const AILS: Partial<Record<Status, [string, number]>> = {
  sonno: ["addormenta, per qualche ora", 180], paralisi: ["paralizza, fino a 12 ore", 720], confusione: ["confonde, per circa 5 minuti", 5], infatuazione: ["fa innamorare: niente ostilità per circa un giorno", 1_440],
  congelamento: ["chiude nel ghiaccio, per qualche ora", 180], veleno: ["avvelena, fino a 8 ore", 480], intossicazione: ["avvelena gravemente", 480], bruciatura: ["scotta", 0], tentennamento: ["fa esitare un momento", 0],
};
const ATTR: Record<string, string> = { forza: "Forza", destrezza: "Destrezza", speciale: "Speciale", vitalita: "Vitalità", percezione: "Percezione", difesa: "Difesa", difesa_speciale: "Difesa Speciale", precisione: "Precisione" };
/** What stays there, whoever made it. */
const PLACE = new Set<Op["op"]>(["weather", "terrain", "field", "hazard", "screen"]);
const LASTS = new Set<Op["op"]>(["boost", "blur", "weather", "terrain", "field", "screen", "hazard", "block", "trap", "types", "ability", "ground", "seen", "focus", "mark", "each_round", "agile", "disable", "taunt", "torment", "no_heal", "leech", "mute"]);

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const OUT = /^(?:al di )?fuori\s+dall?a?\s+(?:lotta|battaglia|combattimento)\s*[,:]?\s*/i;
/** The rulebook's own lines about it. */
const own = (effect: string) => effect.replace(/\s+/g, " ").split(/(?<=[.!])\s+/).filter((s) => OUT.test(s)).map((s) => cap(s.replace(OUT, "").trim()));

export function outsideOf(m: MoveEntry, fx: MoveFx = moveFx(m)): Outside {
  const said = own(m.effect);
  const sure = fx.effects.filter((e) => !("chance" in e && e.chance));
  const heals = sure.filter((e) => e.op === "heal");
  const cures = sure.filter((e) => e.op === "cure");
  const heal = Math.max(0, ...heals.map((e) => e.hp), sure.some((e) => e.op === "special" && e.what === "restore") ? 99 : 0);
  const regrow = sure.some((e) => e.op === "each_round");
  const boosts: Record<string, number> = {};
  for (const e of sure) if (e.op === "boost" && e.by > 0 && (e.who !== "foe" || fx.target === "ally")) for (const s of e.stats) boosts[s] = Math.max(boosts[s] ?? 0, e.by);
  // A blow that raises something does so by striking: out of a battle there is nobody to strike.
  const strikes = m.category !== "supporto";
  if (strikes) for (const k of Object.keys(boosts)) delete boosts[k];
  const good = heal > 0 || cures.length > 0 || Object.keys(boosts).length > 0 || regrow;
  const others = fx.many === "allies" || fx.many === "party" || fx.area;
  const mate = fx.or_ally || fx.target === "ally" || !!fx.heals_ally || heals.some((e) => e.who === "foe") || cures.some((e) => e.who === "foe") || said.some((s) => /alleat/i.test(s));
  const on = !good || strikes ? "other" : others ? "all" : mate ? "mate" : "self";

  const parts = [...said];
  if (strikes && !said.length) parts.push(CAN[m.type] ?? CAN.normale!);
  let minutes = 0;
  for (const e of sure) {
    if (e.op === "weather") parts.push(`Cambia il tempo qui attorno: ${WEATHER[e.kind]}`);
    else if (e.op === "terrain") parts.push(`Riempie il posto di ${TERRAIN[e.kind]}`);
    else if (e.op === "status") {
      const [what, n] = AILS[e.status] ?? ["", 0];
      if (e.who === "self") parts.push(e.status === "sonno" ? "Poi chi la usa dorme" : "");
      else if (what) parts.push(cap(what));
      minutes = Math.max(minutes, n);
    } else if (e.op === "screen" || e.op === "hazard") parts.push(e.op === "screen" ? "Ripara chi sta da quella parte" : "Lascia a terra qualcosa che ferisce o blocca chi passa");
    else if ((e.op === "block" || e.op === "trap") && fx.target !== "self") parts.push("Trattiene chi ne è colpito");
    else if (e.op === "boost" && e.by < 0 && e.who === "foe") parts.push(`Chi la subisce perde ${e.stats.map((s) => ATTR[s]).join(" e ")}`);
    else if (e.op === "blur") parts.push(e.who === "foe" && fx.target !== "self" ? "Chi la subisce ci vede peggio" : "Chi la usa è più difficile da colpire o da vedere");
  }
  if (fx.shield) parts.push("Ripara da un colpo o da qualcosa che cade");
  if (heal) parts.push(heal >= 99 ? "Rimette del tutto in forze" : `Fa recuperare fino a ${heal} PS`);
  if (cures.length) parts.push("Guarisce dai problemi di stato");
  if (regrow) parts.push("Fa recuperare 1 PS a ogni turno della storia, finché dura");
  const up = Object.entries(boosts).map(([k, n]) => `${ATTR[k] ?? k} +${n}`);
  if (up.length) parts.push(`${up.join(", ")} nei tiri`);
  const text = [...new Set(parts.filter(Boolean).map((t) => t.replace(/[.\s]+$/, "")))].slice(0, 4).join(". ");

  const lasting = !strikes && sure.some((e) => LASTS.has(e.op)) || said.some((s) => /durata della scena|intera scena/i.test(s));
  const ails = !strikes && minutes > 0;
  return {
    text: `${text || "Che cosa ne viene lo decide il Master, da quello che la mossa fa"}.`,
    lasts: lasting ? (fx.rounds > 0 && fx.rounds < SCENE && !said.some((s) => /scena/i.test(s)) ? "breve" : "scena") : said.some((s) => /alcuni minuti/i.test(s)) ? "breve" : ails ? (minutes <= 10 ? "breve" : "ore") : null,
    minutes: ails ? minutes : 0,
    will: heals.some((e) => !!e.will) || (/spendi 1 punto volontà|consuma 1 punto volontà/i.test(m.effect) && (heal > 0 || regrow)),
    heal, cure: cures.length ? (cures.some((e) => e.what === null) ? "tutti" : [...new Set(cures.flatMap((e) => e.what ?? []))]) : heal >= 99 ? "tutti" : null,
    aimed: on === "other" && fx.target !== "self" && !sure.some((e) => PLACE.has(e.op)) && !said.length,
    regrow, boosts, on, faints: sure.some((e) => e.op === "faint") || /utilizzatore[^.]*sviene/i.test(m.effect), stays: strikes || sure.some((e) => PLACE.has(e.op)) || (on === "other" && fx.target !== "self"),
  };
}

const LAST = { scena: "fino a fine scena", breve: "per pochi minuti", ore: "per qualche ora" } as const;
export const lastsText = (o: Pick<Outside, "lasts">): string | null => (o.lasts ? LAST[o.lasts] : null);

/** For the page: what it does out of a battle, how long, and what it costs. */
export function outsideView(m: MoveEntry, fx: MoveFx = moveFx(m)) {
  const o = outsideOf(m, fx);
  return { text: o.text, lasts: lastsText(o), will: o.will, on: o.on };
}

/** A move as it is in the book, with its drawings and its uses: for the pages where one chooses. */
export function shown<T extends MoveEntry>(m: T) {
  const fx = moveFx(m);
  return { ...m, keywords: iconsOf({ ...m, fx }), outside: outsideView(m, fx) };
}

/** One use of a move in the story, as declared or as the plan tells it. */
export interface Use { trainer: string; pokemon: string; who: string; move: string; name: string; target: string | null }

/** For the planner: what each move used now does, with its dice. `raw`: the book's words, when there is nothing better. */
export function useText(o: { who: string; owner: string; on: string; sure: boolean; will: number }, m: MoveEntry, dice: number | null): string {
  const u = outsideOf(m);
  return [
    `- ${o.who} (di ${o.owner}), ${m.name}${o.on ? ` su ${o.on}` : ""}${o.sure ? "" : " (nominata nella giocata)"}: tipo ${m.type}. ${u.text}`,
    `Regola: ${m.effect.replace(/\s+/g, " ").slice(0, 220)}`,
    // Asked for a roll, the planner would ask for one even where nothing stands in the way.
    u.aimed || m.category !== "supporto" ? `Se serve un tiro: ${m.accuracy.text}${dice === null ? "" : `, ${dice} dadi`}.` : "RIESCE SENZA TIRO.",
    u.lasts ? `Dura ${lastsText(u)}.` : "", u.will ? (o.will > 0 ? "Costa 1 Volontà." : "Non ha più Volontà: non ci riesce.") : "",
  ].filter(Boolean).join(" ");
}

/** Moves named by a player in their own words: only those somebody there knows, and only as a hint for the planner. */
export function movesNamed(text: string, known: { id: string; name: string }[]): string[] {
  const t = text.toLowerCase().replace(/’/g, "'");
  return [...new Set(known.filter((m) => {
    const n = m.name.toLowerCase().replace(/’/g, "'").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?<![\\p{L}])${n}(?![\\p{L}])`, "u").test(t);
  }).map((m) => m.id))];
}
