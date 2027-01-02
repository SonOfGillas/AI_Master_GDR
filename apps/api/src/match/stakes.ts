// Why a roll is asked and why somebody is in the scene, in both games (docs/PIANO_POKEROLE.md, chapter 24). Riccardo, 28/12/2026:
// a roll must be worth its dice, with what success and failure bring decided before they fall; and whoever or
// whatever is put in the scene must be there for a reason, that sooner or later comes to something.

import { apart } from "./registry";

// ---------- rolls ----------

/** Written with the request, before the dice. The player reads none of it before the result (Riccardo, 29/12/2026); only a pushed roll announces its price. */
export interface Stakes { why: string; win: string; lose: string; /** HP lost by who fails. */ hurt: number; /** What an excellent result adds to `win`. */ best?: string }

/** A failure that costs nothing, or a success that gives nothing: then there was nothing to roll for. */
const EMPTY = /\b(nessuna? conseguenz\p{L}*|nessun (?:danno|effetto|problema)|(?:non|niente) (?:succede|cambia|accade)(?: (?:nulla|niente|granché))?|senza conseguenze|tutto (?:resta|rimane) (?:com|ugual)\p{L}*|(?:può|potrà|deve) riprovare|semplicemente non (?:ci )?riesce)/iu;
const hollow = (t: string) => t.trim().split(/\s+/).length < 4 || EMPTY.test(t);

/** What is missing in the rolls a plan asks for; null = each is worth making. */
export function idleRoll(tiri: { chi: string; se_riesce?: string; se_fallisce?: string }[], field = "tiri"): string | null {
  for (const t of tiri) {
    const who = t.chi || "un personaggio";
    if (!t.se_riesce || !t.se_fallisce) return `in "${field}", per ${who}, mancano "se_riesce" e "se_fallisce": decidi adesso, prima dei dadi, che cosa succede di preciso nei due casi`;
    if (hollow(t.se_fallisce)) return `il tiro di ${who} non rischia niente («${t.se_fallisce}»): o fallire costa qualcosa di vero, o la giocata riesce senza tiro e la racconti`;
    if (hollow(t.se_riesce)) return `il tiro di ${who} non dà niente («${t.se_riesce}»): scrivi che cosa ottiene di preciso, o falla riuscire senza tiro`;
  }
  return null;
}

/**
 * A plan that tells a roll the other way round (trial of 1/1/2027: who had spent Luck to succeed read a failure, eight
 * times out of nine). `said`: the outcome as the plan names it.
 */
export const otherWay = (said: string, ok: boolean): boolean => {
  const bad = /\b(fall\p{L}*|insuccess\p{L}*|non (?:ci )?riesc\p{L}*|disastr\p{L}*)/iu.test(said);
  const good = !bad && /\b(riusc\p{L}*|riesc\p{L}*|success\p{L}*)/iu.test(said);
  return ok ? bad : good;
};

/** What a roll has come to: what the plan says of it, else what was decided before. */
export const settled = (said: string, stakes: Stakes | undefined, ok: boolean): string => (said && !hollow(said) ? said : (ok ? stakes?.win : stakes?.lose) || said).trim()
  // "Riesce: ..." is already said by who shows it.
  .replace(/^(?:tiro )?(?:riesce|riuscit[oa]|fallisce|fallit[oa]|successo|fallimento|disastro)(?: alla grande)?\s*[:.,]\s*/iu, "").replace(/^\p{Ll}/u, (c) => c.toUpperCase());

// ---------- who and what is in the scene ----------

/** `since`: the turn it came in. Never shown to the players. */
export interface Purpose { name: string; why: string; leads: string; since: number; /** What made them speak to the players the first time; "" = they never have. Not there in what was written before 29/12/2026. */ cue?: string;
  /** What it is, what makes it fit here and now, and where it came in (onstage.ts). Not there in what is older. */
  kind?: "persona" | "pokemon" | "oggetto" | "evento"; fits?: string; place?: string;
  /** "sfondo": only there for the mood, never at the centre (Riccardo, 29/12/2026). Not there = part of the story. */
  role?: Role;
  /** The thread of the story it serves, and the beat it leads to (threads.ts; 01/01/2027: "un unico strumento per la coerenza degli elementi in scena"). Never there for the background. */
  thread?: string; beat?: string;
  /** Of a thing: who has it, or where it is (trial of 1/1/2027: the same paper in two pockets). */
  at?: string }
export const ROLES = ["trama", "sfondo"] as const;
export type Role = (typeof ROLES)[number];
/** As the model writes it; undefined = not said, so it stays as it was. */
export const roleOf = (v: unknown): Role | undefined => {
  const t = String(v ?? "").trim().toLowerCase();
  return !t ? undefined : /sfondo|atmosfer|contorno|comparsa/.test(t) ? "sfondo" : "trama";
};
/** After so many turns without coming to anything, it does or it goes. */
export const PATIENCE = 4;
const MOST = 14;
/** Of the background, only the latest: it must not push out what the story needs. */
const MOST_BACKGROUND = 4;

const DULL = new Set(["con", "che", "del", "dei", "della", "dello", "delle", "degli", "dal", "dalla", "nel", "nella", "sul", "sulla", "alla", "allo", "per", "una", "uno", "gli", "pokemon", "suo", "sua", "suoi"]);
export const ANYBODY = new Set(["uomo", "donna", "ragazzo", "ragazza", "bambino", "bambina", "signore", "signora", "signor", "vecchio", "vecchia", "giovane", "tizio", "persona", "dottor", "dottore", "dottoressa", "professor", "professore"]);
export const wordsOf = (t: string) => (t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => !DULL.has(w));
/** "Un ragazzo con un Nebulone" is "Il ragazzo": what comes after "con" is not who they are. */
export const mainName = (n: string) => n.split(/[,(]|\s+con\s+/i)[0]!.trim();
/** The same one, by what they are called: a word in common, not one that anybody has. */
export function sameOne(a: string, b: string): boolean {
  if (apart(mainName(a), mainName(b))) return false;
  const [x, y] = [wordsOf(mainName(a)), wordsOf(mainName(b))];
  const own = (ws: string[]) => ws.filter((w) => !ANYBODY.has(w));
  if (own(x).some((w) => own(y).includes(w))) return true;
  // "L'uomo" is "un uomo in grigio", who is not "un uomo anziano".
  return (!own(x).length || !own(y).length) && x.some((w) => y.includes(w));
}

/** What ties it to the story: as said now, or as it was. */
export const tieOf = (said: { thread?: string; beat?: string }, was?: Purpose): Pick<Purpose, "thread" | "beat"> =>
  said.thread ? { thread: said.thread, ...(said.beat ? { beat: said.beat } : {}) } : was?.thread ? { thread: was.thread, ...(was.beat ? { beat: was.beat } : {}) } : {};

/** Those of before, with what this plan says: new ones come in, those that have done their part or left go. */
export function updatePurposes(old: Purpose[], plan: { scopi: { nome: string; perche: string; porta_a: string; stato: string; spunto?: string; tipo?: Purpose["kind"]; coerenza?: string; ruolo?: Role; dove?: string; thread?: string; beat?: string }[] }, turn: number, place = ""): Purpose[] {
  let list = [...old];
  for (const s of plan.scopi) {
    const was = list.find((p) => sameOne(p.name, s.nome));
    list = list.filter((p) => p !== was);
    if (s.stato !== "aperto") continue;
    const role = s.ruolo ?? was?.role;
    const at = s.dove || was?.at;
    const tie = { ...(role === "sfondo" ? {} : tieOf(s, was)), ...(at ? { at } : {}) };
    // From the background into the story: it begins now, with the reasons it has now.
    if (was?.role === "sfondo" && role === "trama") {
      list.push({ name: s.nome, why: s.perche || was.why, leads: s.porta_a, since: turn, cue: s.spunto || was.cue || "", kind: was.kind ?? s.tipo ?? "persona", fits: s.coerenza || was.fits || "", place: was.place ?? place, ...tie });
      continue;
    }
    // Said again in other words it is still as old as it was.
    list.push({ name: s.nome, why: s.perche || was?.why || "", leads: role === "sfondo" ? "" : s.porta_a || was?.leads || "", since: was?.since ?? turn, ...(was && was.cue === undefined ? {} : { cue: was?.cue || s.spunto || "" }),
      ...(was && was.fits === undefined && !s.coerenza ? {} : { kind: was?.kind ?? s.tipo ?? "persona", fits: was?.fits || s.coerenza || "", place: was?.place ?? place }), ...(role === "sfondo" ? { role } : {}), ...tie });
  }
  const story = list.filter((p) => p.role !== "sfondo").slice(-MOST);
  const background = list.filter((p) => p.role === "sfondo").slice(-MOST_BACKGROUND);
  return list.filter((p) => story.includes(p) || background.includes(p));
}

/** Of those present, who has no reason written: for the planner to give one, or let them go. */
export const aimless = (present: string[], list: { name: string }[]) => present.filter((n) => !list.some((p) => sameOne(p.name, n)));

/**
 * Someone who starts talking to the players out of nowhere (Riccardo, 29/12/2026): in one of the `told` lines they
 * speak, and nowhere is written what has made them. null = nobody.
 */
export function unprompted(all: { nome: string; stato: string; spunto?: string; ruolo?: Role; tipo?: Purpose["kind"] }[], every: Purpose[], told: string[]): string | null {
  // Who is in the background does not speak first at all: that is upstaged() in onstage.ts.
  // A thing or an event does not speak: "the register" in a fact where somebody else talks was sent back, and every
  // time the whole scenario was read again (trial of 1/1/2027: half of the second tries).
  const mute = (k?: Purpose["kind"]) => k === "oggetto" || k === "evento";
  const scopi = all.filter((s) => { const was = every.find((p) => sameOne(p.name, s.nome)); return (s.ruolo ?? was?.role) !== "sfondo" && !mute(was?.kind ?? s.tipo); });
  const list = every.filter((p) => p.role !== "sfondo" && !mute(p.kind));
  const spoken = told.filter((t) => /[«"“]/.test(t)).map((t) => new Set(wordsOf(t.replace(/«[^»]*»|"[^"]*"|“[^”]*”/g, " "))));
  const silent = [
    ...scopi.filter((s) => !s.spunto && !list.some((p) => sameOne(p.name, s.nome) && p.cue !== "")).map((s) => s.nome),
    ...list.filter((p) => p.cue === "" && !scopi.some((s) => sameOne(s.nome, p.name))).map((p) => p.name),
  ];
  const who = silent.find((n) => {
    const all = wordsOf(mainName(n));
    const own = all.filter((w) => !ANYBODY.has(w));
    return spoken.some((s) => (own.length ? own : all).some((w) => s.has(w)));
  });
  return who ? `${who} parla ai giocatori senza un motivo: in "scopi" scrivi il suo "spunto", che cosa ha appena visto, sentito o saputo di loro, o che cosa gli serve da loro, e fai partire la sua frase da lì, senza spiegare la trama. Se uno spunto non c'è, non parla: fa la sua cosa e basta` : null;
}

/**
 * The lines already spoken in the scene, the latest last, whoever said them. Without this, who sells news offers it
 * again at every turn with the same words: their purpose is written the same way each time.
 */
export function linesSaid(texts: string[], keep = 8): string[] {
  const lines = texts.flatMap((t) => [...t.matchAll(/«([^»]*)»/g)].map((m) => m[1]!.trim())).filter((l) => l.split(/\s+/).length >= 4);
  return [...new Set(lines)].slice(-keep).map((l) => (l.length > 110 ? `${l.slice(0, 109).trimEnd()}…` : l));
}

const end = (t: string) => t.replace(/[.\s]+$/, "");
/** The lines already spoken, for the planner. `told`: what the players have read lately. They stand: told only not to say them again, an innkeeper said the opposite (2/1/2027). */
export const saidText = (told: string[]): string[] => ((said) => (said.length ? [`GIÀ DETTO in scena: nessuno lo ridice, né lo chiede o lo offre di nuovo con altre parole. Ma RESTA VERO: chi l'ha detto non dice il contrario, e se glielo chiedono risponde d'accordo con questo: ${said.map((x) => `«${x}»`).join(" ")}`] : []))(linesSaid(told));
/** One who counts, as the planner reads it. `age`: turns gone by since. `beat`: the beat it leads to, if it is tied to one. */
export function purposeLine(p: Purpose, age: (since: number) => number, beat = ""): string {
  const n = age(p.since);
  return `- ${p.name}${p.at ? ` (adesso: ${end(p.at)})` : ""}: è qui perché ${end(p.why)}. ${p.fits ? `Qui e adesso: ${end(p.fits)}. ` : p.fits === "" ? "SENZA COERENZA: scrivila in \"scopi\", o in questo turno esce di scena. " : ""}Porta a: ${end(p.leads)}${beat}.${n >= PATIENCE ? ` DA ${n} TURNI: in questo turno porta davvero a questo, o esce di scena.` : ""}`;
}
/** The background, and those present with nothing written. */
export function restText(list: Purpose[], present: string[]): string[] {
  const lost = aimless(present, list);
  const background = list.filter((p) => p.role === "sfondo");
  return [
    ...(background.length ? [`SOLO SFONDO, mai al centro: ${background.map((p) => `${p.name} (${end(p.why)})`).join("; ")}.`] : []),
    ...(lost.length ? [`Senza uno scopo scritto: ${lost.join(", ")}. Dagliene uno vero in "scopi", o "ruolo" "sfondo" se servono solo all'atmosfera, o in questo turno se ne vanno.`] : []),
  ];
}
/** Who and what is on stage, where there are no threads yet (else scriptText in threads.ts). */
export const purposesText = (list: Purpose[], present: string[], age: (since: number) => number, told: string[] = []): string[] =>
  [...saidText(told), ...list.filter((p) => p.role !== "sfondo").map((p) => purposeLine(p, age)), ...restText(list, present)];
