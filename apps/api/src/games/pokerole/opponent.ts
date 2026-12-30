import type { Aim, Ask, BookMove, Choice, Engine, Mon, Option } from "./battle";
import { isScuffle } from "./battle";
import type { Op, Special } from "./effects";
import { rankIndex } from "./rules";
import { effectiveness, type PkType } from "./types";

// Who answers when it is not a person: the opponent (docs/PIANO_POKEROLE.md, 4.5) and the player's standing
// orders for reactions (4.6). The opponent reasons only with what it can see: species, rank, HP bar, what has
// already happened. Never the player's values, moves, ability or item.

export const ORDERS = ["chiedi", "schiva", "contrasta", "incassa", "proteggi"] as const;
export type Order = (typeof ORDERS)[number];

/** Chance of at least k successes with n dice (each is one half). */
export function atLeast(n: number, k: number): number {
  if (k <= 0) return 1;
  if (k > n) return 0;
  let term = 0.5 ** n;
  let below = 0;
  for (let i = 0; i < k; i++) {
    below += term;
    term = (term * (n - i)) / (i + 1);
  }
  return 1 - below;
}

const BOLD = new Set(["ardita", "audace", "decisa", "birbona", "vivace", "lesta"]);
const CAREFUL = new Set(["cauta", "timida", "schiva", "calma", "placida", "mite", "ritrosa"]);

/** HP a move takes away on average when it hits. */
export function expected(o: { damage: number | null; eff: number | null }, move: Pick<BookMove, "fx">): number {
  if (o.damage === null || o.eff === null) return 0;
  if (move.fx.finishes) return o.damage;
  if (move.fx.fixed !== null) return o.damage;
  // Dice by dice: a blow that is not very effective hurts only when the roll is good, but it does hurt.
  let sum = 0;
  for (let k = 1; k <= Math.max(1, o.damage) + Math.max(0, o.eff); k++) sum += k === 1 && o.eff >= 0 ? 1 : atLeast(o.damage, Math.max(1, k - o.eff));
  return sum;
}

const hits = (o: { dice: number; need: number; minus: number }) => atLeast(o.dice, o.need + o.minus);

/** What the added effects are worth, in HP. */
function worth(e: Op, me: Mon, foe: Mon, engine: Engine): number {
  const chance = "chance" in e && e.chance ? 1 - (5 / 6) ** e.chance : 1;
  const b = engine.b;
  const at = (n: number) => n * chance;
  switch (e.op) {
    case "boost": {
      const t = e.who === "foe" ? foe : me;
      const held = e.by > 0 ? t.up : t.down;
      const news = e.stats.filter((s) => (held[s] ?? 0) < Math.abs(e.by) && s !== "percezione").length;
      const good = (e.who === "foe") === e.by < 0;
      return at((good ? 0.55 : -0.4) * news * Math.abs(e.by));
    }
    case "blur": return at(foe.blur < e.by ? 1.1 : 0);
    case "status": {
      if (e.who === "self") return -1.5;
      if (foe.status[e.status] || foe.status.sonno || foe.status.congelamento) return 0;
      const immune = { bruciatura: ["fuoco"], paralisi: ["elettro"], congelamento: ["ghiaccio"], veleno: ["veleno", "acciaio"], intossicazione: ["veleno", "acciaio"] } as Record<string, string[]>;
      if (immune[e.status]?.some((x) => (foe.types as string[]).includes(x))) return 0;
      if (b.sides[foe.side].screens.stati) return 0;
      return at({ bruciatura: 2.2, paralisi: 1.4, congelamento: 3, veleno: 3, intossicazione: 3.4, sonno: 3, confusione: 1.8, tentennamento: 1.2, infatuazione: 1.4 }[e.status]);
    }
    case "heal": return me.will < 1 ? 0 : Math.min(e.hp, me.max - me.hp) * 0.9;
    case "each_round": return me.will < 2 || me.marks.regrow ? 0 : 1.6;
    case "drain": return me.hp < me.max ? 0.7 : 0;
    case "weather": return b.weather?.kind === e.kind ? 0 : 0.6;
    case "terrain": return b.terrain?.kind === e.kind ? 0 : 0.6;
    case "screen": return b.sides[me.side].screens[e.kind] ? 0 : 1;
    case "hazard": return b.sides[foe.side].hazards[e.kind] ? 0 : engine.bench(foe.team).length ? 1 : 0;
    case "trap": return foe.marks.trap ? 0 : 2;
    case "leech": return foe.marks.leech || me.will < 1 || foe.types.includes("erba") ? 0 : 2.4;
    case "curse": return foe.marks.curse ? 0 : me.hp > me.max / 2 ? 1.2 : 0;
    case "yawn": return foe.yawn || foe.status.sonno ? 0 : 1.6;
    case "cure": return Object.keys(me.status).length ? 1.8 : 0;
    case "agile": return me.marks.agile ? 0 : 1;
    case "seen": return foe.marks.seen ? 0 : 0.6;
    case "taunt": return foe.marks.taunt ? 0 : 0.5;
    case "torment": return foe.marks.torment || !foe.before.length ? 0 : 0.7;
    case "disable": return foe.last && !foe.disabled ? 0.9 : 0;
    case "focus": return me.marks.focus ? 0 : 0.7;
    case "lock": return me.lock ? 0 : 0.7;
    case "charge_type": return me.boosted ? 0 : 0.7;
    case "half_hp": return -me.hp / 4;
    // The last thing left to do, when nearly down anyway.
    case "faint": return me.hp <= me.max / 4 ? -0.5 : -6;
    case "mark": return (e.who === "foe" ? foe : me).marks[e.key] ? 0 : MARKS[e.key] ?? 0.6;
    case "field": return b.field?.[e.kind] ? 0 : 0.5;
    case "types": return e.lose ? -0.5 : 0.4;
    case "ability": return 0.6;
    case "special": return special(e.what, me, foe, engine);
    case "mute": case "reset": case "will": case "item": case "copy_mods": case "ground": case "rage": return 0.4;
    default: return 0;
  }
}

const MARKS: Record<string, number> = { open: -1.2, toll: 1.6, nightmare: 1.6, sapped: 1.6, tar: 0.8, lure: 0.2, destiny: 0.4, powder: 0.5, edge: 1 };
/** The same, for what happens only once in a while. */
function special(what: Special, me: Mon, foe: Mon, engine: Engine): number {
  const ups = (m: Mon) => Object.values(m.up).reduce((n, x) => n + (x ?? 0), 0);
  const downs = (m: Mon) => Object.values(m.down).reduce((n, x) => n + (x ?? 0), 0);
  switch (what) {
    case "decoy": return me.decoy || me.hp <= me.max / 2 ? 0 : 1.6;
    case "hurt_self": return -2;
    case "flip": return ups(foe) - downs(foe);
    case "swap_mods": return (ups(foe) - downs(foe) - ups(me) + downs(me)) * 0.6;
    case "snatch": return ups(foe) + (foe.decoy ? 1.5 : 0);
    case "random_boost": return me.tuned ? 0.1 : 0.6;
    case "raise_lowest": return 1.2;
    case "transform": return foe.rank === me.rank ? 0.6 : 1.4;
    case "perish": return foe.perish ? 0 : 1.5;
    case "rancor": return foe.rancor ? 0 : 1.8;
    case "echo": return foe.before.length ? 0.6 : 0;
    case "place_status": return 0.7;
    case "share_pain": return me.will < 1 ? 0 : Math.min(3, me.max - me.hp) * 0.9 + 1;
    case "eat": case "recycle": case "relieved": return me.hp < me.max ? 0.5 : 0;
    case "restore": case "revive": return engine.bench(me.team).length ? 0.5 : 0.2;
    case "refund": return 0.8;
    default: return 0.3;
  }
}

function moveValue(engine: Engine, me: Mon, foe: Mon, o: Extract<Option, { type: "move" }>): { value: number; hits: number } {
  const move = engine.book.moves[o.move]!;
  const left = Math.max(1, Math.round((foe.hp / foe.max) * foe.guess.hp));
  const extra = move.fx.effects.reduce((n, e) => n + worth(e, me, foe, engine), 0);
  const blow = expected(o, move);
  let value = 0;
  let sum = 0;
  let count = 0;
  // Successive blows: as long as another one is worth an action.
  for (let i = 0; i < Math.max(1, o.hits); i++) {
    const p = hits({ ...o, need: o.need + i });
    if (i > 0 && move.fx.repeat === 5 && p < 0.35) break;
    count++;
    sum += p * blow;
    value += p * (blow + (i === 0 ? extra : 0) + (blow >= left ? 2 : 0));
  }
  // What it gives back, or keeps for later, is worth about two blows of a middling strength.
  if (move.fx.bide || move.fx.shell) value += 1.4 * hits(o);
  if (move.fx.copy) value += 1.2 * hits(o);
  if (move.fx.gift) value += 0.2;
  if (move.fx.charge) value /= 2;
  if (move.fx.recharge) value -= 1;
  if (move.fx.recoil) value -= sum / 3;
  if (move.fx.shield) value += 0.3 * hits(o);
  return { value, hits: count };
}

const HELPFUL = new Set<Op["op"]>(["boost", "heal", "cure", "each_round", "status"]);
/** The best way to aim a move: at whom, and what it is worth. */
function aimed(engine: Engine, me: Mon, foe: Mon, o: Extract<Option, { type: "move" }>): { value: number; hits: number; at?: string[]; eff: number | null; damage: number | null } {
  const fx = engine.book.moves[o.move]!.fx;
  const { targets } = o;
  if (!targets) return { ...moveValue(engine, me, foe, o), eff: o.eff, damage: o.damage };
  const max = o.max ?? 1;
  const on = (t: Aim) => {
    const x = engine.mon(t.id);
    // Of a move for friends, what it gives; a person in the field is left alone as long as there is something else.
    if (fx.target !== "foe") return { t, hits: 1, value: hits(o) * fx.effects.reduce((n, e) => n + (HELPFUL.has(e.op) && "who" in e ? worth({ ...e, who: "self" } as Op, x, foe, engine) : 0), 0.05) };
    const v = moveValue(engine, me, x, { ...o, damage: t.damage, eff: t.eff });
    return { t, hits: v.hits, value: v.value * (x.human ? 0.6 : 1) };
  };
  const rated = targets.map(on);
  if (fx.many === "random") return { ...rated.reduce((a, x) => ({ value: a.value + x.value / rated.length, hits: Math.max(a.hits, x.hits) }), { value: 0, hits: 1 }), eff: o.eff, damage: o.damage };
  const chosen = fx.area ? rated.slice(0, max) : rated.filter((x) => fx.target !== "foe" || !x.t.ally).sort((x, y) => y.value - x.value).slice(0, max);
  const strong = [...chosen].sort((x, y) => (y.t.eff ?? -9) - (x.t.eff ?? -9))[0];
  return { value: chosen.reduce((n, x) => n + (fx.target === "foe" && x.t.ally ? -1.2 : 1) * x.value, 0), hits: Math.max(1, ...chosen.map((x) => x.hits)), at: fx.area ? undefined : chosen.map((x) => x.t.id), eff: strong?.t.eff ?? null, damage: strong?.t.damage ?? null };
}

/** The opponent's answer. `rng` gives it the mistakes of its rank. */
export function decide(engine: Engine, ask: Ask, rng: () => number): Choice {
  // Nobody but a person breaks the rules of the League, and a scuffle is for who has no move left.
  const support = (id: string) => engine.book.moves[id]?.category === "supporto";
  const fair = ask.options.filter((o) => !(o.type === "move" && o.foul && support(o.move)));
  const moves = fair.some((o) => o.type === "move" && !o.why && !isScuffle(o.move));
  const c = weigh(engine, { ...ask, options: moves ? fair.filter((o) => !(o.type === "move" && isScuffle(o.move) && !engine.b.mons[ask.mon ?? ""]?.human)) : fair }, rng);
  return c.type === "move" && fair.some((o) => o.type === "move" && o.move === c.move && o.foul) ? { ...c, soft: ["clean"] } : c;
}
function weigh(engine: Engine, ask: Ask, rng: () => number): Choice {
  const b = engine.b;
  const foeSide = ask.side === 0 ? 1 : 0;
  if (ask.kind === "send") {
    const foe = engine.active(foeSide);
    const best = ask.options.flatMap((o) => (o.type === "switch" ? [o] : [])).map((o) => {
      const m = engine.mon(o.to);
      const good = foe ? Math.max(-3, ...m.moves.map((id) => engine.book.moves[id]!).filter((x) => x.category !== "supporto").map((x) => engine.against(m, foe, x, { seen: true }) ?? -3)) : 0;
      return { o, value: good + (m.hp / m.max) * 2 + rng() };
    }).sort((x, y) => y.value - x.value)[0]!;
    return { type: "switch", to: best.o.to };
  }
  const me = engine.mon(ask.mon!);
  const foe = engine.active(foeSide);
  const usable = ask.options.filter((o) => !("why" in o && o.why));
  if (ask.kind !== "act") return answer(engine, ask, rng, 0.85 - 0.5 * noise(me));
  const form = reshapes(engine, me, usable, null);
  if (form) return form;
  const ice = usable.find((o) => o.type === "ice");
  if (ice?.type === "ice") return { type: "ice", move: ice.move };
  if (!foe) return { type: "finish" };

  // Who defends a medal has a plan and keeps to it.
  const wild = noise(me) * (b.place?.official ? 0.4 : 1);
  const mood = me.side === 1 ? b.mood : undefined;
  const care = (CAREFUL.has(me.nature) ? 0.25 : BOLD.has(me.nature) ? -0.15 : 0) + (mood === "difende" ? 0.25 : mood === "attacca" ? -0.2 : 0);
  const rated = usable.flatMap((o) => (o.type === "move" ? [{ o, ...aimed(engine, me, foe, o) }] : []))
    .map((x) => ({ ...x, value: x.value * (1 + (rng() * 2 - 1) * wild) })).sort((x, y) => y.value - x.value);
  const best = rated[0];
  const flames = usable.find((o) => o.type === "flames");
  if (flames && me.acts < 3 && me.status.bruciatura && me.hp > 0 && (!best || best.value < me.status.bruciatura.n * 1.2) && rng() > 0.3) return { type: "flames" };
  // Nothing it knows can hurt who stands in front: someone else goes in, a wild one walks away, a trainer in the end gives up.
  if (me.acts === 0 && !rated.some((x) => x.damage !== null && x.eff !== null && x.eff > -2)) {
    const able = engine.bench(me.team).filter((m) => m.moves.some((id) => engine.book.moves[id]!.category !== "supporto" && (engine.against(m, foe, engine.book.moves[id]!, { seen: true }) ?? -3) > -2));
    const to = usable.find((o) => o.type === "switch" && o.when === "end" && able.some((m) => m.id === o.to));
    if (to?.type === "switch" && rng() > wild * 0.5) return { type: "switch", to: to.to, when: "end" };
    if (b.round > 3 && usable.some((o) => o.type === "flee") && b.kind === "wild" && me.side === 1) return { type: "flee" };
    if (b.round > 15 && me.side === 1 && !b.steadfast && usable.some((o) => o.type === "leave")) return { type: "leave" };
  }
  // Pain takes successes away: while there is Will, better not to listen to it.
  if (usable.some((o) => o.type === "will" && o.use === "pain") && (me.will > 2 || engine.pain(me) > 1) && rng() > wild * 0.5) return { type: "will", use: "pain" };
  // An action kept for a reaction is worth something too, more for the careful ones.
  const floor = me.acts === 0 ? 0.001 : 0.3 + 0.12 * me.acts + care;
  if (!best || best.value < floor) return { type: "finish" };
  return { type: "move", move: best.o.move, hits: best.hits, ...(best.at?.length ? { at: best.at } : {}) };
}

/** What it changes in itself, when it is worth it. `by`: who is about to strike it, and then only its type counts. */
function reshapes(engine: Engine, me: Mon, options: Option[], by: Mon | null): Choice | null {
  const o = options.find((x) => x.type === "form");
  if (o?.type !== "form") return null;
  const great = by ? null : powered(engine, me, o.modes);
  if (great) return { type: "form", mode: great };
  const take = (id: string | undefined): Choice | null => (id ? { type: "form", mode: id } : null);
  const coming = by ? engine.b.ask?.play?.move : null;
  if (by && coming) {
    // The type that feels the coming blow the least, only if it is better than the present one.
    const type = engine.typeOf(by, engine.book.moves[coming]!);
    const now = effectiveness(type, me.types) ?? -9;
    const best = o.modes.filter((x) => x.id.startsWith("tipo:")).map((x) => ({ x, v: effectiveness(type, [x.id.slice(5) as PkType]) ?? -9 })).sort((a, z) => a.v - z.v)[0];
    return best && best.v < now ? take(best.x.id) : null;
  }
  const find = (what: string) => o.modes.find((x) => x.id.startsWith(what))?.id;
  if (find("unione:") || find("abilita:")) return take(find("unione:") ?? find("abilita:"));
  const form = find("forma:");
  if (form) {
    const stances = engine.passives(me).flatMap((p) => p.stances ?? []);
    const now = stances.find((s) => me.species.toLowerCase().includes(s.word));
    // Between striking and waiting, it strikes; a shape that heals waits until there is something to heal.
    if (now ? now.support && me.moves.some((id) => engine.book.moves[id]!.category !== "supporto") : !stances.length && me.hp <= me.max * 0.6) return take(form);
  }
  if (find("rischio") && me.moves.filter((id) => engine.book.moves[id]!.fx.low > 0).length * 2 >= me.moves.length) return take("rischio");
  return null;
}

/** When a trainer who has them uses its stones: at once those that heal, the others when the blow is worth it. */
function powered(engine: Engine, me: Mon, modes: { id: string; power?: boolean }[]): string | null {
  const all = modes.filter((x) => x.power).map((x) => x.id);
  if (!all.length) return null;
  const mega = all.find((x) => x.startsWith("mega:"));
  // With its HP still full there is nothing to win back, but its last one does not wait.
  if (mega && (me.hp <= me.max * 0.7 || !engine.bench(me.team).length)) return mega;
  if (all.includes("max:") && (me.hp >= me.max / 2 || !engine.bench(me.team).length)) return "max:";
  const foe = engine.foes(me)[0];
  if (foe && all.some((x) => x.startsWith("tera:"))) {
    // The type of its best blow against who stands in front: that is where the crystal helps the most.
    const blows = me.moves.map((id) => engine.book.moves[id]!).filter((x) => x.category !== "supporto").map((x) => ({ type: engine.typeOf(me, x), v: (engine.against(me, foe, x, { seen: true }) ?? -9) + (me.types.includes(engine.typeOf(me, x)) ? 0.5 : 0) })).sort((x, y) => y.v - x.v);
    if (blows[0] && blows[0].v >= 0) return `tera:${blows[0].type}`;
  }
  if (all.includes("legame:5") && me.hp <= me.max / 3) return "legame:5";
  if (all.includes("legame:2") && (me.status.sonno || me.status.veleno || me.status.intossicazione || me.status.bruciatura)) return "legame:2";
  if (all.includes("legame:3")) return "legame:3";
  return null;
}

const noise = (m: Mon) => Math.max(0.1, 0.7 - rankIndex(m.rank) * 0.1);

/** Dodge, clash or take it: whatever saves the most. `bar`: how good the chances must be. */
function answer(engine: Engine, ask: Ask, rng: () => number, bar: number): Choice {
  const me = engine.mon(ask.mon!);
  const play = ask.play!;
  const by = engine.mon(play.by);
  const move = engine.book.moves[play.move]!;
  const form = reshapes(engine, me, ask.options, by);
  if (form) return form;
  const threat = threatOf(engine, by, me, move, play.crit);
  const rated = ask.options.flatMap((o): { c: Choice; value: number }[] => {
    if (o.type === "dodge") return [{ c: { type: "dodge" }, value: hits(o) * threat }];
    if (o.type === "clash") return [{ c: { type: "clash", move: o.move }, value: hits(o) * (threat - 1 + Math.max(0, 1 + (o.eff ?? -1))) }];
    if (o.type === "move" && !o.why) {
      const mine = engine.book.moves[o.move]!;
      const p = hits(o);
      if (mine.fx.shield) return ask.kind === "react" ? [{ c: { type: "move", move: o.move }, value: p * (mine.fx.shield.endure ? (threat >= me.hp ? threat : 0) : Math.min(threat, mine.fx.shield.reduce + (mine.fx.shield.plain ? 0.8 : 0))) }] : [];
      return [{ c: { type: "move", move: o.move }, value: moveValue(engine, me, by, o).value * 0.8 }];
    }
    return [];
  }).map((x) => ({ ...x, value: x.value * (1 + (rng() * 2 - 1) * noise(me) * 0.5) })).sort((x, y) => y.value - x.value);
  const best = rated[0];
  return best && best.value >= bar ? best.c : { type: "take" };
}

/** HP a coming move may take, its effects included: from what its user looks like, not from its hidden values. */
function threatOf(engine: Engine, by: Mon, me: Mon, move: BookMove, crit: boolean): number {
  const eff = move.category === "supporto" ? 0 : engine.against(by, me, move);
  if (eff === null) return 0;
  let blow = 0;
  if (move.fx.fixed !== null) blow = move.fx.fixed;
  else if (move.category !== "supporto") {
    const physical = move.category.startsWith("fisica");
    const power = Number.parseInt(move.power, 10) || 3;
    const defence = move.fx.ignore_defence ? 0 : engine.value(me, physical ? "difesa" : "difesa_speciale");
    blow = expected({ damage: Math.max(1, by.guess[physical ? "forza" : "speciale"] + power + (by.types.includes(move.type) ? 1 : 0) + (crit ? 2 : 0) - defence), eff }, move);
  }
  return blow + Math.max(0, move.fx.effects.reduce((n, e) => n + worth(e, by, me, engine), 0));
}

/** What the player's standing order says to do; null = ask them. */
export function ordered(engine: Engine, ask: Ask, order: Order): Choice | null {
  if (order === "chiedi" || (ask.kind !== "react" && ask.kind !== "late")) return null;
  // Answering late is never "worth it" by itself: whoever wants it, asks to be asked.
  if (order === "incassa" || ask.kind === "late") return { type: "take" };
  const me = engine.mon(ask.mon!);
  const p = ask.play!;
  const danger = threatOf(engine, engine.mon(p.by), me, engine.book.moves[p.move]!, p.crit);
  if (order === "schiva") {
    const o = ask.options.find((x) => x.type === "dodge");
    return o?.type === "dodge" && danger >= 1 && hits(o) >= 0.4 ? { type: "dodge" } : { type: "take" };
  }
  if (order === "contrasta") {
    const best = ask.options.flatMap((x) => (x.type === "clash" ? [x] : [])).map((x) => ({ x, v: hits(x) * (danger - 1 + Math.max(0, 1 + (x.eff ?? -1))) })).sort((a, z) => z.v - a.v)[0];
    return best && best.v >= 0.7 && hits(best.x) >= 0.35 ? { type: "clash", move: best.x.move } : { type: "take" };
  }
  if (me.hp > Math.floor(me.max / 2)) return { type: "take" };
  return answer(engine, ask, () => 0.5, 0.2);
}
