import type { Engine, Mon } from "./battle";
import type { Level } from "./encounters";
import { atLeast } from "./opponent";
import { rankIndex } from "./rules";

// How hard a battle is before it starts (Riccardo, 28/12/2026: "vorrei che prima di ogni battaglia decidessi quanto deve
// essere difficile e tarassi lo scontro in base a quello"; docs/PIANO_POKEROLE.md, 26). Playing it out for real takes
// seconds: here it is played once with average blows, everyone against whoever they hurt most, and how much is left
// standing on the two sides becomes a chance to win. The numbers come from 1768 battles played by the engine, 952 of
// them three players against one trainer: where it says 80-90% they won 81%, where it says 40-50% they won 51%.

const ROUNDS = 40;
/**
 * From the margin, the ranks between them, how many more they field than there are players, and their free actions; and what
 * many more HP on one or two of them are worth less than it seems (seen by playing the battles tuned here).
 */
const FIT = { base: 0.76, margin: 3.8, rank: -0.96, count: -0.33, boss: -0.21, bulk: 0.8 };
/** The chance to win each level is meant to have. */
export const TARGET: Record<Level, number> = { facile: 0.95, normale: 0.85, impegnativo: 0.68, difficile: 0.48, estremo: 0.3 };

/** What is changed in every opponent: times its HP, actions that cost it nothing. */
export interface Boost { bulk: number; boss: number }
const PLAIN: Boost = { bulk: 1, boss: 0 };

export class Scale {
  private blows = new Map<string, { move: string; dice: number; minus: number; hp: number }[]>();
  private all: Mon[];
  constructor(private e: Engine) {
    // Wounds carried in are the players' business: the battle is not made easier for them.
    this.all = Object.values(e.b.mons).filter((m) => !m.human && m.hp > 0);
    for (const m of this.all) if (m.side === 0) m.hp = m.max;
  }
  private best(m: Mon, t: Mon, n: number, used: Set<string>): { move: string; hp: number } | null {
    const k = `${m.id}>${t.id}`;
    if (!this.blows.has(k)) this.blows.set(k, this.e.threats(m, t));
    let best: { move: string; hp: number } | null = null;
    for (const x of this.blows.get(k)!) {
      if (used.has(x.move)) continue;
      const hp = atLeast(x.dice, n + x.minus) * x.hp;
      if (!best || hp > best.hp) best = { move: x.move, hp };
    }
    return best;
  }

  /** From -1 (they are untouched and we are down) to 1. */
  margin(o: Boost = PLAIN): number {
    const { teams } = this.e.b;
    const { all } = this;
    const hp = new Map(all.map((m) => [m.id, m.hp * (m.side === 1 ? o.bulk : 1)]));
    const sum = (s: number) => all.filter((m) => m.side === s).reduce((n, m) => n + Math.max(0, hp.get(m.id)!), 0);
    const total = [sum(0), sum(1)];
    if (!total[0] || !total[1]) return total[0] ? 1 : -1;
    const field = teams.map((t) => t.active.filter((id) => hp.has(id)));
    const up = (id: string) => hp.get(id)! > 0;
    for (let round = 0; round < ROUNDS; round++) {
      for (const [i, t] of teams.entries()) {
        field[i] = field[i]!.filter(up);
        for (const m of all) if (m.team === i && up(m.id) && field[i]!.length < t.slots && !field[i]!.includes(m.id)) field[i]!.push(m.id);
      }
      const here = field.flat().map((id) => this.e.mon(id)).sort((x, y) => y.score - x.score);
      if (![0, 1].every((s) => here.some((m) => m.side === s))) break;
      const state = new Map(here.map((m) => [m.id, { used: new Set<string>(), acts: 0, extra: m.side === 1 ? o.boss : 0, done: false }]));
      for (let turn = 0; turn < 12 && [...state.values()].some((x) => !x.done); turn++) for (const m of here) {
        const s = state.get(m.id)!;
        if (s.done || !up(m.id)) {
          s.done = true;
          continue;
        }
        if (s.acts > 0 && s.extra > 0) {
          s.extra--;
          s.acts--;
          s.used.clear();
        }
        let pick: { id: string; move: string; hp: number; value: number } | null = null;
        for (const t of here) {
          if (t.side === m.side || !up(t.id)) continue;
          const x = this.best(m, t, s.acts + 1, s.used);
          // The most HP, better if it falls.
          const value = x ? x.hp * (hp.get(t.id)! <= x.hp ? 1.3 : 1) : 0;
          if (x && (!pick || value > pick.value)) pick = { id: t.id, ...x, value };
        }
        if (!pick || s.acts >= 5 || pick.hp < (s.acts ? 0.3 + 0.12 * s.acts : 0.001)) {
          s.done = true;
          continue;
        }
        hp.set(pick.id, hp.get(pick.id)! - pick.hp);
        s.used.add(pick.move);
        s.acts++;
      }
    }
    return sum(0) / total[0]! - sum(1) / total[1]!;
  }

  /** The chance the players win. */
  chance(o: Boost = PLAIN): number {
    const rank = (s: number) => {
      const of = this.all.filter((m) => m.side === s);
      return of.reduce((n, m) => n + rankIndex(m.rank), 0) / Math.max(1, of.length);
    };
    const players = this.e.b.teams.filter((t) => t.side === 0).length;
    const foes = this.all.filter((m) => m.side === 1).length;
    const x = FIT.base + FIT.margin * this.margin(o) + FIT.rank * (rank(1) - rank(0)) + FIT.count * (foes - players) + FIT.boss * o.boss
      + FIT.bulk * Math.log(o.bulk) * (Math.max(0, players - foes) / players);
    return 1 / (1 + Math.exp(-x));
  }
}

export interface Tuned extends Boost { step: number; chance: number }
/** Still much harder than it was meant to be, with all that could be done. */
export const tooHard = (level: Level, t: Tuned): boolean => logit(Math.max(0.005, t.chance)) < logit(TARGET[level]) - 1;
const logit = (p: number) => Math.log(p / (1 - p));

/**
 * The opponents as they have to be for this level: a rank up or down, more HP, free actions for those who are fewer.
 * What changes them least wins among what comes close. `at(step)`: the same battle with them so many ranks away.
 */
export async function tune(level: Level, players: number, foes: number, at: (step: number) => Promise<Scale | null>): Promise<Tuned> {
  const group = players >= 3;
  const few = Math.max(0, players - foes);
  const goal = logit(TARGET[level]);
  // An easy one is never made harder.
  if (level === "facile") {
    const now = (await at(0))?.chance();
    if (now !== undefined && now >= TARGET.facile - 0.1) return { ...PLAIN, step: 0, chance: now };
  }
  let best: (Tuned & { cost: number }) | null = null;
  const bulks = few ? (group ? [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6] : [1, 1.25, 1.5, 2]) : group ? [1, 1.25, 1.5, 2] : [1, 1.25, 1.5];
  const steps = group ? [0, 1, -1, 2, -2] : [0, 1, -1];
  for (const step of steps) {
    const s = await at(step);
    if (!s) continue;
    // Fewer HP only as the last way down: a higher rank with fewer HP hits harder than it looks.
    const lower = step <= 0 && s.chance() < TARGET[level] && !(await at(step - 1));
    for (let boss = 0; boss <= (few ? Math.min(6, few * 2) : 0); boss++) for (const bulk of lower && !boss ? [0.5, 0.75, ...bulks] : bulks) {
      const chance = s.chance({ bulk, boss });
      // Longer battles are paid by everybody: HP last, unless one alone has to stand up to all of them.
      const cost = Math.abs(logit(Math.min(0.995, Math.max(0.005, chance))) - goal) + 0.15 * Math.abs(step) + (few ? 0.05 : 0.35) * (bulk < 1 ? 2 * (1 - bulk) : bulk - 1) + 0.03 * boss;
      if (!best || cost < best.cost) best = { step, bulk, boss, chance, cost };
      if (logit(Math.min(0.995, Math.max(0.005, chance))) < goal - 1) break;
    }
    if (best && best.cost < 0.2) break;
  }
  if (!best) return { ...PLAIN, step: 0, chance: 0.5 };
  const { cost: _, ...tuned } = best;
  return tuned;
}
