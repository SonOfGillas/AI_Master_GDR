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

/** What may be chosen, sorted for the page. */
export function groupOptions(ask) {
  const of = (...types) => (ask?.options ?? []).filter((o) => types.includes(o.type));
  return { moves: of("move", "clash", "ice"), simple: of("take", "dodge", "flames"), pace: of("hold", "finish"), switches: of("switch"), items: of("item"), wills: of("will"), exits: of("flee", "leave") };
}

/** The choice to send: only what the server reads. */
export function choiceOf(o, extra = {}) {
  const c = { type: o.type };
  for (const k of ["move", "to", "when", "item", "use"]) if (o[k] !== undefined) c[k] = o[k];
  return { ...c, ...extra };
}

/** The diary, round by round, the last one first; inside a round in the order things happened. */
export function byRound(log) {
  const out = [];
  for (const x of log) {
    if (out[0]?.round !== x.round) out.unshift({ round: x.round, lines: [] });
    if (x.kind !== "round") out[0].lines.push(x);
  }
  return out;
}

/** What has happened since the last choice. */
export const latest = (log, seq) => log.filter((x) => x.step === seq && x.kind !== "round");

export const WILLS = {
  pain: ["Stringi i denti", "Il dolore toglie 1 successo in meno in questo round"],
  luck: ["Tenta la sorte", "In questo round ritiri un dado fallito a ogni tiro"],
  fate: ["Sfida il destino", "Un successo sicuro nella prossima prova"],
};
