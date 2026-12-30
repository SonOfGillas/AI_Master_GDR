import { field } from "./battle.js";

// A battle watched one thing at a time, as in the games: what happened since the last choice is played line by line,
// and the stage follows it (HP, who falls, who comes in). Pure, so it can be tested; Arena.jsx keeps the time.

const WATCH_KEY = "aimaster.pk_watch";
export const watched = () => {
  try {
    return localStorage.getItem(WATCH_KEY) === "on";
  } catch {
    return false;
  }
};
export const setWatched = (on) => {
  try {
    localStorage.setItem(WATCH_KEY, on ? "on" : "off");
  } catch { /* private window */ }
};

/** Who is on the stage. `part`: only the bar is known, as of an opponent. */
export function castOf(b) {
  const f = field(b);
  return {
    near: [
      ...f.mine.map((m) => ({ ...m, team: b.team, title: b.me.name })),
      ...(f.human ? [{ ...f.human, team: b.team, title: "In campo" }] : []),
      ...f.allies.flatMap((a) => a.mons.map((m) => ({ ...m, team: a.team, title: a.name, part: true }))),
    ],
    far: f.foes.map((m) => ({ ...m, team: 1, title: b.foe.trainer ? b.foe.name : "Selvatico", part: true })),
  };
}

const withHp = (m, hp) => ({ ...m, hp: m.part ? hp : { ...m.hp, now: hp } });
const left = (m) => (m.part ? m.hp : m.hp.now);

/** The lines after a step. Whoever comes in brings its card: at the end it may no longer be there. */
export function script(b, after) {
  const now = castOf(b);
  return b.log.filter((x) => x.step > after).map((x) => {
    if (x.kind !== "enter" || !x.mon) return x;
    const own = [...b.me.mons, b.me.human].find((m) => m?.id === x.mon);
    const seen = own ? { ...own, team: b.team, title: b.me.name } : [...now.near, ...now.far].find((m) => m.id === x.mon);
    const card = seen ?? (x.card && { id: x.mon, ...x.card, title: x.side === 1 ? now.far[0]?.title ?? b.foe.name : "", part: true, hp: 100 });
    return card ? { ...x, who: { acts: 0, ...(x.hp === undefined ? card : withHp(card, x.hp)), badges: [] } } : x;
  });
}

/** The stage after a line. */
export function after(frame, x) {
  const side = x.side === 1 ? "far" : "near";
  if (x.back) return { ...frame, [side]: frame[side].filter((m) => m.id !== x.mon) };
  if (x.who) {
    // It takes the place of whoever of the same team has fallen.
    const rest = frame[side].filter((m) => m.id !== x.mon && !(m.team === x.who.team && left(m) <= 0));
    return { ...frame, [side]: [...rest, x.who] };
  }
  if (x.hp === undefined || !["hit", "heal", "faint"].includes(x.kind)) return frame;
  const set = (list) => list.map((m) => (m.id === x.mon ? withHp(m, x.hp) : m));
  return { near: set(frame.near), far: set(frame.far) };
}

/** Everything told: things as they are now, but who has just fallen stays on the ground while its side is empty. */
const rest = (st) => ({ ...st, line: null, queue: [], frame: { near: st.cast.near.length ? st.cast.near : st.frame.near, far: st.cast.far.length ? st.cast.far : st.frame.far } });
export const skip = rest;
/** The next line, or the end. */
export function next(st) {
  const [line, ...queue] = st.queue;
  return line ? { ...st, line, queue, frame: after(st.frame, line) } : rest(st);
}

/** `on`: it is being watched. A battle that has just begun is played from its first line; one opened again is not. */
export function begin(b, on) {
  const cast = castOf(b);
  const st = { id: b.id, seq: b.seq, cast, frame: cast, queue: [], line: null };
  return on && b.seq === 1 ? next({ ...st, frame: { near: [], far: [] }, queue: script(b, 0) }) : st;
}
/** The battle has gone on, or back. */
export function follow(st, b, on) {
  if (!on || b.id !== st.id || b.seq < st.seq) return begin(b, false);
  const lines = script(b, st.seq);
  const now = { ...st, seq: b.seq, cast: castOf(b), queue: [...st.queue, ...lines] };
  return st.line ? now : next(now);
}

/** Who makes a move in this line, and how long the line stays. */
export const attacks = (x) => (x?.kind === "roll" && x.mon && / usa /.test(x.text) ? x.mon : null);
/** `extra`: there is also where the dice come from to be read. */
export function stay(x, extra = false) {
  const read = 800 + x.text.length * 34 + (x.dice?.length ? 700 : 0) + (x.swap ? 1_200 : 0);
  const least = { hit: 1_900, faint: 2_200, enter: 1_800, round: 1_000 }[x.kind] ?? 1_400;
  return Math.min(6_000, Math.max(least, read)) + (extra && x.calc ? 3_500 : 0);
}
