// The Master's own document of the scene, in both games (Riccardo, 29/12/2026: "ogni cosa che metti in scena, che sia un
// evento, un oggetto o un personaggio, scrivi perché l'hai messa in scena e qual è la coerenza del farla comparire lì in
// quel momento"). What is on stage is in the purposes (stakes.ts); what has done its part or left stays written here.
// Never shown to the players: only the planner and the admin read it.

import { ANYBODY, mainName, sameOne, tieOf, wordsOf, type Purpose, type Role } from "./stakes";

const MEANWHILE = /^(?:intanto|nel frattempo|nello stesso momento|a quell['’]ora|altrove)\b[,\s]*(?:a|ad|al|allo|alla|alle|ai|in|nel|nella|nello|nell['’]|dentro|dall['’]altra parte)\s*([\p{L}][^,.;:]{2,60})/iu;
const SENSED = /\b(ved\p{L}*|vist\p{L}*|sent\p{L}*|odono|ode|rumor\p{L}*|voc[ei]|radio|telefon\p{L}*|lettera|telegramma|giornal\p{L}*|notizia|arriva\p{L}*|corre|fumo|luc[ei]|da qui|da lontano|finestra|urlo|grido|suon\p{L}*)\b/iu;
/** What the players say is theirs: "tutti dicono di no" (trial of 1/1/2027). null = nobody speaks for them. */
export function spokenFor(facts: string[]): string | null {
  const x = facts.map((f) => f.replace(/«[^»]*»/g, " ")).find((f) => /(?<!\p{L})(?:tutt[ie](?: e (?:due|tre|quattro|cinque))?|i giocatori|il gruppo)\s+(?:(?:gli|le)\s+)?(?:dicono|dice|rispond(?:e|ono)|annui(?:sce|scono)|accett(?:a|ano)|neg(?:a|ano)|conferm(?:a|ano)|promett(?:e|ono))(?!\s+che\b)(?!\p{L})/iu.test(f));
  return x ? `un fatto risponde al posto dei giocatori («${x.trim().slice(0, 90)}»): la domanda resta aperta, e la risposta la danno loro` : null;
}
/** A scene told where no player is: nobody can have seen it (trial of 1/1/2027). null = none. */
export function offStage(facts: string[], here: string): string | null {
  const around = new Set(wordsOf(here));
  for (const f of facts) for (const x of f.split(/(?<=[.!?])\s+/)) {
    const m = MEANWHILE.exec(x.trim());
    if (m && !SENSED.test(x) && !wordsOf(m[1]!).some((w) => around.has(w))) return `un fatto racconta una scena dove i giocatori non sono («${x.trim().slice(0, 90)}»): toglilo, o scrivi solo che cosa ne arriva fin qui (qualcuno lo dice, si sente, se ne trova la traccia)`;
  }
  return null;
}

export const KINDS = ["persona", "pokemon", "oggetto", "evento"] as const;
export type Kind = (typeof KINDS)[number];
/** As the model writes it: "Pokémon", "PNG", "personaggio"… */
export function kindOf(v: unknown): Kind {
  const t = String(v ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return /pokemon|creatur|animal/.test(t) ? "pokemon" : /ogg|cosa|indizio|luogo/.test(t) ? "oggetto" : /event|fatto|rumore|segnale/.test(t) ? "evento" : "persona";
}

/** Something that has been on stage: how it ended, and at which turn. */
export interface Staged extends Purpose { end: "servito" | "via"; until: number }
const KEPT = 40;

interface Entry { nome: string; tipo?: Kind; perche: string; coerenza?: string; porta_a: string; spunto?: string; stato: string; ruolo?: Role; thread?: string; beat?: string }

/** What leaves the stage with this plan; something that happens and ends in the same turn too. */
export function updateStaged(old: Staged[], before: Purpose[], scopi: Entry[], turn: number, place: string): Staged[] {
  const gone = scopi.flatMap((s): Staged[] => {
    if (s.stato !== "servito" && s.stato !== "via") return [];
    const was = before.find((p) => sameOne(p.name, s.nome));
    const last = old.at(-1);
    // Said twice that it is over: it is written once.
    if (!was && (!s.perche || (last && sameOne(last.name, s.nome) && old.some((o) => sameOne(o.name, s.nome) && turn - o.until <= 1)))) return [];
    return [{
      name: s.nome, why: s.perche || was?.why || "", leads: s.porta_a || was?.leads || "", since: was?.since ?? turn, cue: was?.cue || s.spunto || "",
      kind: was?.kind ?? s.tipo ?? "persona", fits: was?.fits || s.coerenza || "", place: was?.place ?? place, end: s.stato, until: turn,
      ...((s.ruolo ?? was?.role) === "sfondo" ? { role: "sfondo" as const } : tieOf(s, was)),
    }];
  });
  return [...old, ...gone].slice(-KEPT);
}

/** Reasons of the author's, not of the world's: they say nothing of why it is there. */
const AUTHOR = /\b(atmosfera|riempi\p{L}*|colore local\p{L}*|(?:far|fare|fa) (?:avanzare|proseguire|andare avanti)|(?:serve|servono|utile) (?:a|al|alla|per la) (?:trama|storia|racconto|scena)|colpo di scena|(?:per|un) (?:puro )?caso|coincidenza|casualmente|movimentare|dare ritmo)\b/iu;
const few = (t: string) => t.trim().split(/\s+/).filter(Boolean).length < 5;
const empty = (t: string) => few(t) || (AUTHOR.test(t) && few(t.replace(AUTHOR, "").replace(/^\W*(?:per|solo|e|a|di)\b/iu, "")));

/** What comes on stage with this plan without a real reason, or without what makes it fit here and now; null = nothing. */
export function groundless(scopi: Entry[], list: Purpose[]): string | null {
  const bad = scopi.flatMap((s) => {
    const known = list.find((p) => sameOne(p.name, s.nome));
    // For the background the mood is a good reason: enough that it is written.
    if ((s.ruolo ?? known?.role) === "sfondo") return known || s.stato === "via" || `${s.perche} ${s.coerenza ?? ""}`.trim().split(/\s+/).length >= 3 ? [] : [`${s.nome} ("perche")`];
    // Out of the background and into the story it needs what anything new needs.
    const was = known?.role === "sfondo" ? undefined : known;
    // Those written before 29/12/2026 have no "fits" at all, and go on as they are.
    if (was ? was.fits !== "" || s.stato !== "aperto" : false) return [];
    if (!was && s.stato === "via") return [];
    const missing = [!was && few(s.perche) ? '"perche"' : "", !was && few(s.porta_a) ? '"porta_a"' : "", empty(s.coerenza ?? "") ? '"coerenza"' : ""].filter(Boolean);
    return missing.length ? [`${s.nome} (${missing.join(", ")})`] : [];
  });
  return bad.length ? `in "scopi" non regge la presenza di ${bad.join("; ")}: scrivi perché l'hai messo in scena e, in "coerenza", che cosa nel mondo lo fa trovare proprio qui e proprio adesso (che ci fa, da dove viene, che cosa lo ha causato). Se è lì solo per atmosfera scrivi "ruolo": "sfondo", e trattalo da sfondo. Altrimenti atmosfera, caso e trama non sono motivi: se non regge, toglilo anche dai fatti` : null;
}

/** Ways of a thing to come out of nothing. */
const SUDDEN = /(all['’]improvviso|d['’]un tratto|d['’]improvviso|(?<!\p{L})(?:compare|compaiono|appare|appaiono|spunta(?:no)?|sbuca(?:no)?|irromp\p{L}*|squilla(?:no)?|bussa(?:no)?|esplod\p{L}*|scoppia(?:no)?)(?!\p{L})|(?<!\p{L})(?:arriva|entra|si avvicina|passa|si sente|si sentono|arrivano|entrano) (?:un['’ ]|una |uno |dei |delle |degli |due |tre )|(?:per terra|a terra|sul pavimento) (?:c['’]è|ci sono))/iu;
/** Somebody or something seen without being named: a place already known does not explain them. */
const UNNAMED = /(?<!come (?:se |di )?)(?<!se |che |di |da |a )(?<!\p{L})(?:un['’]altra figura|una figura|una sagoma|un['’]ombra|uno sconosciuto|una sconosciuta|un grido|un urlo|uno sparo|un boato|un fischio)(?!\p{L})/iu;
const SUDDEN_WORDS = new Set(["improvviso", "tratto", "terra", "pavimento", "sente", "sentono", "arriva", "arrivano", "entra", "entrano", "passa", "avvicina", "due", "tre"]);

/**
 * A line of what happens where something comes out of nowhere, and nothing written says what it is. `known`: the plays
 * of this turn, who is here, what has been told. null = none.
 */
export function outOfNowhere(told: string[], scopi: Entry[], list: Purpose[], known: string[]): string | null {
  const stem = (w: string) => (w.length > 4 ? w.slice(0, -1) : w);
  const written = new Set([...scopi.flatMap((s) => [s.nome, s.perche, s.coerenza ?? ""]), ...list.flatMap((p) => [p.name, p.why, p.fits ?? ""])].flatMap(wordsOf).map(stem));
  const all = new Set([...written, ...known.flatMap(wordsOf).map(stem)]);
  const line = told.find((t) => {
    const unnamed = UNNAMED.exec(t);
    const m = unnamed ?? SUDDEN.exec(t);
    if (!m) return false;
    const words = unnamed ? written : all;
    // What comes is around the word that brings it in, not at the other end of the sentence.
    const near = t.slice(Math.max(0, m.index - 60), m.index + m[0].length + 80);
    const own = wordsOf(unnamed ? near : near.replace(SUDDEN, " ")).filter((w) => w.length > 3 && !SUDDEN_WORDS.has(w) && !ANYBODY.has(w));
    return own.length > 0 && !own.some((w) => words.has(stem(w)));
  });
  return line ? `«${line.slice(0, 140)}» viene dal nulla: ciò che compare deve avere la sua voce in "scopi", con "perche", "coerenza" e "porta_a", o con "ruolo" "sfondo" se è solo atmosfera. Se non sai scriverla, non farlo succedere` : null;
}

/** Who and what is only background with this plan. */
export const backgroundOf = (scopi: Entry[], list: Purpose[]): string[] => [
  ...scopi.filter((s) => s.stato !== "via" && (s.ruolo ?? list.find((p) => sameOne(p.name, s.nome))?.role) === "sfondo").map((s) => s.nome),
  ...list.filter((p) => p.role === "sfondo" && !scopi.some((s) => sameOne(s.nome, p.name))).map((p) => p.name),
];

/**
 * Background that takes the centre: it speaks when no player has turned to it, it is what the players are left with, or
 * most of what happens is about it. `plays`: what the players do in this turn. null = it stays where it should.
 */
export function upstaged(scopi: Entry[], list: Purpose[], told: string[], invite: string, plays: string): string | null {
  const asked = new Set(wordsOf(plays));
  for (const name of backgroundOf(scopi, list)) {
    // "Folla del mercato" is the crowd, not the market.
    const word = wordsOf(mainName(name)).find((w) => !ANYBODY.has(w));
    if (!word || asked.has(word)) continue;
    const about = told.filter((t) => wordsOf(t.replace(/«[^»]*»|"[^"]*"|“[^”]*”/g, " ")).includes(word));
    const how = about.some((t) => /[«"“]/.test(t)) ? "parla" : wordsOf(invite).includes(word) ? "chiude il turno" : about.length > 1 && about.length * 2 > told.length ? "occupa quasi tutto il turno" : "";
    if (how) return `${name} è di sfondo ma ${how}: riducilo a poche parole di passaggio e metti al centro i giocatori e ciò che conta. Se invece deve contare davvero, "ruolo" è "trama", con "perche", "coerenza", "porta_a" e, se parla, "spunto"`;
  }
  return null;
}

/** For the admin: what is on stage now and what has been, with how long it has been there. */
export const documentOf = (list: Purpose[], staged: Staged[], age: (since: number) => number) => ({
  now: list.map((p) => ({ ...p, turns: age(p.since) })), before: [...staged].reverse(),
});

