// The battle page's words and small rules, apart from React so they can be tested.

export const MAX_ACTIONS = 5;

export const REACTIONS = [
  ["chiedi", "Chiedi a me", "La lotta si ferma e scegli tu"],
  ["schiva", "Schiva", "Prova sempre a schivare, se può"],
  ["contrasta", "Contrasta", "Risponde colpo su colpo, se può"],
  ["proteggi", "Proteggi se è ferito", "Sopra metà PS incassa, sotto si difende"],
  ["incassa", "Incassa", "Tiene le azioni per attaccare"],
];

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export const diceText = (n) => count(n, "dado", "dadi");
export const needText = (n) => count(n, "successo", "successi");

/** Type against type, in words: -3 and below means no effect at all. */
export function effect(eff) {
  if (eff === null || eff === undefined) return { text: "Non ha effetto", kind: "bad" };
  if (eff > 0) return { text: eff > 1 ? "Super efficace, due volte" : "Super efficace", kind: "good" };
  if (eff < 0) return { text: eff < -1 ? "Pochissimo efficace" : "Poco efficace", kind: "bad" };
  return { text: "", kind: "" };
}

/** «5 dadi · serve 1 successo · −2 per dolore e penalità» */
export function rollText(o) {
  const parts = [diceText(o.dice), `${o.need === 1 ? "serve" : "servono"} ${needText(o.need)}`];
  if (o.minus) parts.push(`−${needText(o.minus)} di penalità`);
  return parts.join(" · ");
}

/** Chance of at least k successes with n dice: each is one half. */
export function chance(n, k) {
  if (k <= 0) return 1;
  let term = 0.5 ** n;
  let below = 0;
  for (let i = 0; i < k && i <= n; i++) {
    below += term;
    term = (term * (n - i)) / (i + 1);
  }
  return Math.max(0, 1 - below);
}

/** The same, when one failed die is rolled again: one success short is made up half of the times. */
export function luckyChance(n, k) {
  const exact = chance(n, k - 1) - chance(n, k);
  return k <= 0 ? 1 : Math.min(1, chance(n, k) + (k - 1 < n ? exact / 2 : 0));
}

/** «Sigillo: 4 dadi, +2 perché è indebolito, servono 6 successi · circa 11%» */
export function sealText(o) {
  if (o.seal === null) return "Sigillo: non fallisce mai";
  const p = Math.round(chance(o.seal, o.wants - o.bonus) * 100);
  return `Sigillo: ${diceText(o.seal)}${o.bonus ? `, +${o.bonus} perché è indebolito` : ""}, ${o.wants === 1 ? "serve" : "servono"} ${needText(o.wants)} · ${p <= 0 ? "impossibile così" : `circa ${p}%`}`;
}

/** What may be chosen, sorted for the page. */
export function groupOptions(ask) {
  const of = (...types) => (ask?.options ?? []).filter((o) => types.includes(o.type));
  return { own: of("let"), moves: of("move", "clash", "ice"), simple: of("take", "dodge", "flames"), pace: of("hold", "finish"), switches: of("switch"), items: of("item"), balls: of("ball"), wills: of("will"), exits: of("flee", "leave"), extras: of("help", "guard", "grab", "search", "hide", "spring", "step"), forms: of("form") };
}

/** The choice to send: only what the server reads. */
export function choiceOf(o, extra = {}) {
  const c = { type: o.type };
  for (const k of ["move", "to", "when", "item", "use", "way"]) if (o[k] !== undefined) c[k] = o[k];
  return { ...c, ...extra };
}

/** A choice made ahead, as the server takes it: without the name added for the page. */
export const unbooked = ({ name: _, ...choice }) => choice;
/** «Spallata su Granchione» */
export function bookedText(c, nameOf) {
  const at = (c.at ?? (c.target ? [c.target] : [])).map(nameOf).join(", ");
  const what = { hold: "Trattiene l'azione", finish: "Finisce il round", switch: `Lascia il posto a ${nameOf(c.to)}${c.when === "end" ? " a fine round" : ""}`, flames: "Spegne le fiamme", ice: "Rompe il ghiaccio", help: `Aiuta ${at}`, guard: `Difende ${at}`, grab: `Afferra ${at}` }[c.type];
  return what ?? `${c.name ?? c.move}${c.hits > 1 ? `, ${c.hits} colpi` : ""}${at ? ` su ${at}` : ""}`;
}
export const aheadText = (x, round, name) => `${x.choices.length ? `${name} ha già i suoi ordini` : `Scegli in anticipo per ${name}`}${x.round > round ? ", per il prossimo round" : ""}`;

/** The diary, round by round, the last one first; inside a round in the order things happened. */
export function byRound(log) {
  const out = [];
  for (const x of log) {
    if (out[0]?.round !== x.round) out.unshift({ round: x.round, lines: [] });
    if (x.kind !== "round") out[0].lines.push(x);
  }
  return out;
}

/** What the chat shows: the round under way and the one before, each with the Master's telling. The rest is in the diary. */
export function chat(b) {
  const from = b.round - 1;
  const lines = b.log.map((x, i) => ({ ...x, i })).filter((x) => x.kind !== "round" && x.round >= from);
  const tells = (b.tells ?? []).filter((t) => t.round >= from);
  return [...new Set([...lines.map((x) => x.round), ...tells.map((t) => t.round)])].sort((x, y) => x - y)
    .map((round) => ({ round, lines: lines.filter((x) => x.round === round), tell: tells.find((t) => t.round === round)?.text ?? null }));
}
/** A line of the log: someone's words (mine, a companion's, the opponent's), what came of an idea, or a fact of the battle. */
export function entry(x, team) {
  if (x.kind !== "said") return { look: "fact" };
  const words = x.by !== undefined || x.side === 1 ? /^([^:]{1,60}): (.+)$/s.exec(x.text) : null;
  return words ? { look: "words", from: x.side === 1 ? "foe" : x.by === team ? "me" : "ally", who: words[1], text: words[2] } : { look: "deed", text: x.text };
}

/** A roll of the story with Will on it: the server puts the new die last. In the place of the failed one, as in battles. */
export function rerolled(all, dice) {
  const at = all.findIndex((x) => x < 4);
  if (all.length <= dice || at < 0) return { rolled: all, swap: null };
  const rolled = all.slice(0, dice);
  const was = rolled[at];
  rolled[at] = all[dice];
  return { rolled, swap: { at, was } };
}

/** What has happened since the last choice: with companions, since one's own. */
export const latest = (log, seq) => log.filter((x) => x.step >= seq && x.kind !== "round");

/** Who is in the field, on each side. A server of before the group battles names only one each. */
export function field(b) {
  const mine = (b.me.actives ?? [b.me.active]).map((id) => b.me.mons.find((m) => m.id === id)).filter(Boolean);
  return { mine, human: b.me.human?.inside ? b.me.human : null, foes: b.foe.actives ?? (b.foe.active ? [b.foe.active] : []), allies: (b.allies ?? []).filter((a) => a.mons.length) };
}

/**
 * Who a move goes at, given the one picked for all of them. `pick`: it wants its own choice, among allies or
 * among several (a blow can fall on a friend too, but nobody is asked that at every move). Without `targets` there is nothing to choose.
 */
export function aimOf(o, aim) {
  const targets = o.targets ?? [];
  if (!targets.length) return { targets, pick: null, at: null };
  if ((o.max ?? 1) > 1) return { targets, pick: "many", at: targets.filter((t) => !t.ally).slice(0, o.max).map((t) => t.id) };
  if (targets.some((t) => t.id === aim)) return { targets, pick: o.category === "supporto" && targets.some((t) => t.ally) ? "one" : null, at: [aim] };
  return { targets, pick: "one", at: [targets[0].id] };
}

const COVER = { 1: "riparo leggero", 2: "riparo buono", 3: "riparo robusto", 4: "riparo completo" };
/** The things a body can do besides moves, in words. */
export function extraText(o, name = "") {
  switch (o.type) {
    case "help": return [`Aiuta ${name}`, `${diceText(o.dice)}: ogni 6 è un dado in più alla sua prossima Precisione`];
    case "guard": return [`Difendi ${name}`, `Volontà: ${diceText(o.dice)}, ${o.need === 1 ? "serve" : "servono"} ${needText(o.need)}. I colpi arrivano a te fino al tuo prossimo turno`];
    case "grab": return [`Afferra ${name}`, `${diceText(o.dice)}, ${o.need === 1 ? "serve" : "servono"} ${needText(o.need)}, poi una prova contro la sua. Resta fermo finché non fai altro`];
    case "search": return ["Cerca un riparo", `${diceText(o.dice)}, ${o.need === 1 ? "serve" : "servono"} ${needText(o.need)}`];
    case "hide": return ["Mettiti al riparo", `${COVER[o.level]?.replace(/^./, (c) => c.toUpperCase()) ?? "Riparo"}: regge 3 colpi`];
    case "spring": return ["Usa la sorgente", "Recupera PS, una volta sola in tutta la lotta"];
    default: return o.way === "in" ? ["Entra in campo", "Lotti anche tu accanto ai tuoi Pokémon, e puoi essere ferito"] : ["Esci dal campo", "A fine round torni al sicuro"];
  }
}

export const WILLS = {
  pain: ["Stringi i denti", "Il dolore toglie 1 successo in meno fino alla fine della lotta. Al massimo tre volte"],
  luck: ["Tenta la sorte", "Per questo round, in ogni prova un dado fallito si ritira. Non insieme a «Sfida il destino»"],
  fate: ["Sfida il destino", "Un successo sicuro nella prossima prova, non nei danni"],
};

/** Mega, Dynamax, crystals and bond (docs/PIANO_POKEROLE.md, chapter 13), each with its own; what comes before the first «:» or «.» is the title. */
export function powerGroups(modes) {
  const out = [];
  for (const m of modes) {
    const [key, type] = m.id.split(":");
    const cut = key === "mega" ? m.text.indexOf(". ") : key === "tera" ? -1 : m.text.search(/: | per /);
    const title = key === "tera" ? m.text.replace(/^Teracristal /, "") : cut > 0 ? m.text.slice(0, cut) : m.text;
    const rest = cut > 0 ? m.text.slice(cut).replace(/^[:.\s]+/, "") : "";
    const x = { id: m.id, type, title, text: rest && rest[0].toUpperCase() + rest.slice(1) };
    const g = out.find((o) => o.key === key);
    if (g) g.list.push(x);
    else out.push({ key, list: [x] });
  }
  return out;
}
