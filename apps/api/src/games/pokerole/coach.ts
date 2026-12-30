import type { Kind, SpeciesEntry } from "./data";
import {
  earlierForms, evolutions, evolve, forget, freeMoves, gapOf, itemWords, learn, lessons, machineLessons, machineOf, nextForms, raise, raiseTrainer, rankStep, RETRAIN_COST, retrain, spreadRules, trainerSpread, trainerStep, TRUST,
  type Lesson, type Light, type Machine, type Way,
} from "./growth";
import { fillPoints, HUMAN, label, moveLimit, rankIndex, SOCIAL, TRAINER_ATTRIBUTES, TRAINER_SKILLS, type Pokemon, type Spread } from "./rules";
import type { PokeroleSettings } from "./settings";
import type { Dex, PokeroleTable } from "./table";

// Growing a real Pokémon, or its trainer (docs/PIANO_POKEROLE.md, 3.6): it reads what the campaign knows of the
// species, asks growth.ts what may be done, and writes the result on the table. When it may be done is the story's
// to say (story.ts).

export interface CoachHost {
  table: PokeroleTable;
  data(ids: Partial<Record<Kind, string[]>>): Promise<Dex>;
  /** Every species of a line, whichever of them is asked. */
  family(species: string): Promise<SpeciesEntry[]>;
  named(kind: Kind, names: string[]): Promise<(string | null)[]>;
  teachable(types: string[], power: Machine["power"]): Promise<string[]>;
  settings(): Promise<PokeroleSettings>;
  light(): Light | null;
  rng(): number;
}

export type GrowAct =
  | { do: "raise"; pokemon: string; spread: Spread; learn: string[] }
  | { do: "learn"; pokemon: string; move: string; forget: string | null; /** Taught by a machine of the bag. */ machine: string | null }
  | { do: "forget"; pokemon: string; move: string }
  | { do: "retrain"; pokemon: string; spread: Spread; forget: string[] }
  | { do: "evolve"; pokemon: string; form: number };

/** What was done, for the chat; `evolved`: from what to what, for the page and for who tells it. */
export interface Done { text: string; evolved?: { name: string; from: SpeciesEntry; to: SpeciesEntry; nature: string } }

const bad = (text: string) => new Error(`bad_request: ${text}`);

/** The species, its line, the machines of the bag, and what the ways of evolving name. */
interface Known { machines: (Machine & { item: string; name: string })[]; s: SpeciesEntry; family: SpeciesEntry[]; past: SpeciesEntry[]; items: Record<string, { id: string; name: string; price: number | null } | undefined>; dex: Dex }

export class PokeroleCoach {
  constructor(private h: CoachHost) {}

  private async known(p: Pokemon, owned: string[], settings: PokeroleSettings): Promise<Known> {
    const family = await this.h.family(p.species);
    const s = family.find((x) => x.id === p.species);
    if (!s) throw new Error("not_found: la specie di questo Pokémon non è più nei dati di gioco");
    const words = itemWords(s, nextForms(s, family, settings.region));
    const ids = words.length ? await this.h.named("items", words) : [];
    const past = earlierForms(s, family);
    const dex = await this.h.data({ items: [...ids.filter((x) => x !== null), ...owned.filter((x) => /^[md]t-/.test(x))], moves: [...new Set([...p.moves, ...[s, ...past].flatMap((x) => x.moves.map(([id]) => id))])] });
    const machines = owned.flatMap((id) => { const i = dex.items[id]; const m = i && machineOf(i); return m ? [{ ...m, item: id, name: i.name }] : []; });
    return { s, family, past, dex, machines, items: Object.fromEntries(words.map((w, i) => [w, ids[i] ? dex.items[ids[i]] : undefined])) };
  }

  /** What a machine of the bag can teach it. */
  private async taught(pokemonId: string, p: Pokemon, k: Known, item: string): Promise<{ machine: Known["machines"][number] & { bound: string[]; open: boolean }; lessons: Lesson[]; moves: Dex["moves"] }> {
    const machine = k.machines.find((m) => m.item === item);
    if (!machine) throw bad("questa macchina non è nella borsa");
    // A machine holds one move: the first it teaches is the one it teaches from then on (p. 114).
    const { bound, open } = this.h.table.machine(pokemonId, item);
    const all = await this.h.teachable([...new Set([...k.s.types, "normale"])], machine.power);
    const ids = machine.once || open ? all : all.filter((id) => bound.includes(id));
    return { machine: { ...machine, bound: machine.once ? [] : bound, open: machine.once || open }, lessons: machineLessons(p, k.s, item, ids), moves: (await this.h.data({ moves: ids })).moves };
  }

  /** The lessons with their moves as cards, the ones within reach first. */
  private cards(list: Lesson[], p: Pokemon, k: Known, settings: PokeroleSettings) {
    return list.flatMap((l) => {
      const card = this.h.table.lessonCard(l.id, k.dex, p, k.s, settings);
      return card ? [{ ...l, ...card }] : [];
    }).sort((a, b) => Number(!!a.why) - Number(!!b.why) || a.cost - b.cost || a.name.localeCompare(b.name));
  }

  private async names(moves: string[]): Promise<string[]> {
    const dex = moves.length ? (await this.h.data({ moves })).moves : {};
    return moves.map((id) => dex[id]?.name ?? id);
  }
  /** Only what one machine teaches: many moves, asked for when it is chosen. */
  async machine(pokemonId: string, viewer: string | null, item: string) {
    const settings = await this.h.settings();
    const { pokemon: p, owned } = this.h.table.one(pokemonId, viewer);
    const k = await this.known(p, owned, settings);
    const t = await this.taught(pokemonId, p, k, item);
    return { machine: { ...t.machine, bound: await this.names(t.machine.bound) }, lessons: this.cards(t.lessons, p, { ...k, dex: { ...k.dex, moves: t.moves } }, settings) };
  }

  private ways(p: Pokemon, k: Known, owned: string[], settings: PokeroleSettings): Way[] {
    return evolutions(p, k.s, k.family, { items: k.items, owned, moves: k.dex.moves, light: this.h.light(), settings });
  }

  /** Everything its points can buy, with the price and, where it cannot, the reason. */
  async view(pokemonId: string, viewer: string | null) {
    const settings = await this.h.settings();
    const first = this.h.table.one(pokemonId, viewer);
    const k = await this.known(first.pokemon, first.owned, settings);
    const { trainer, pokemon: p, owned } = this.h.table.one(pokemonId, viewer);
    if (p.species !== k.s.id) throw new Error("stale: è cambiato nel frattempo: riapri la scheda");
    const { s, dex } = k;
    const step = rankStep(p, trainer.rank);
    const seen = new Set(this.h.table.species());
    const suggestion = step && fillPoints(p, s, dex.moves, step.to, this.h.rng);
    const free = step && freeMoves(p, s, suggestion!.attributes, step.to);
    const rankOf = new Map(s.moves);
    // Someone never met is a surprise: neither its name nor its picture leaves the server.
    const face = (x: SpeciesEntry) => (seen.has(x.id) ? { name: x.full_name, types: x.types, portrait: x.portrait } : { name: null, types: [], portrait: null });
    return {
      id: pokemonId, points: p.training, trust: { now: p.happiness + p.loyalty, need: TRUST }, gap: gapOf(trainer.rank, p.rank),
      spent: { attributes: p.attributes, social: p.social, skills: p.skills },
      /** Percezione adds to this. */
      moves: { known: p.moves, base_limit: s.attributes.percezione[0] + 3, limit: moveLimit(s, p.attributes), beyond: p.beyond ?? null },
      rank: step && { ...step, ...spreadRules(s, step.to), free: free!.from, suggestion: { ...suggestion!, learn: [...free!.from].sort((a, b) => rankIndex(rankOf.get(b)!) - rankIndex(rankOf.get(a)!)).slice(0, free!.room) } },
      lessons: this.cards(lessons(p, s, k.past), p, k, settings), machines: k.machines,
      retrain: { cost: p.free_retrain ? 0 : RETRAIN_COST[p.rank], free: !!p.free_retrain, ...spreadRules(s, p.rank), suggestion: fillPoints({ attributes: {}, social: {}, skills: {}, moves: p.moves }, s, dex.moves, p.rank, this.h.rng) },
      evolve: this.ways(p, k, owned, settings).map((w, form) => ({
        form, ok: w.ok, cost: w.cost, needs: w.needs, uses: w.uses && (Object.values(k.items).find((i) => i?.id === w.uses)?.name ?? "lo strumento che tiene"),
        ...face(w.species),
      })),
      before: k.past.map(face),
    };
  }

  /** `free`: throws when this is not the moment. It is asked again after the campaign has answered. */
  async act(trainerId: string, a: GrowAct, free: () => void): Promise<Done> {
    const settings = await this.h.settings();
    const first = this.h.table.one(a.pokemon, trainerId);
    const k = await this.known(first.pokemon, first.owned, settings);
    const taught = a.do === "learn" && a.machine ? await this.taught(a.pokemon, first.pokemon, k, a.machine) : null;
    free();
    const { trainer, pokemon: p, owned } = this.h.table.one(a.pokemon, trainerId);
    if (p.species !== k.s.id) throw new Error("stale: è cambiato nel frattempo: riapri la scheda");
    const { s, dex } = k;
    const name = p.nickname || s.full_name;
    const move = (id: string) => (dex.moves[id] ?? taught?.moves[id])?.name ?? id;
    const list = (ids: string[]) => ids.map(move).join(", ");
    const save = (next: Pokemon, uses: string | null = null) => this.h.table.grow(a.pokemon, next, uses);
    switch (a.do) {
      case "raise": {
        const next = raise(p, s, trainer.rank, a.spread, a.learn, settings);
        save(next);
        return { text: `${name} sale al rango ${label(next.rank)}!${a.learn.length ? ` Impara ${list(a.learn)}.` : ""}` };
      }
      case "learn": {
        const lesson = (taught ? machineLessons(p, s, taught.machine.item, taught.lessons.map((l) => l.id)) : lessons(p, s, k.past)).find((l) => l.id === a.move);
        if (!lesson) throw bad("questa mossa non la può imparare");
        if (taught && !owned.includes(taught.machine.item)) throw bad("questa macchina non è più nella borsa");
        const next = learn(p, s, lesson, a.forget);
        if (taught && !taught.machine.once) this.h.table.bindMachine(a.pokemon, taught.machine.item, a.move);
        save(next, taught?.machine.once ? taught.machine.item : null);
        const lost = p.moves.filter((id) => !next.moves.includes(id));
        return { text: `${name} impara ${move(a.move)}${taught ? ` con ${taught.machine.name}` : lesson.source === "limiti" ? ", superando i suoi limiti" : ""}${lost.length ? `, e dimentica ${list(lost)}` : ""}.` };
      }
      case "forget":
        save(forget(p, a.move));
        return { text: `${name} dimentica ${move(a.move)}.` };
      case "retrain": {
        save(retrain(p, s, a.spread, a.forget, settings));
        return { text: `${name} si è riallenato: i suoi punti sono distribuiti in un altro modo.${a.forget.length ? ` Dimentica ${list(a.forget)}.` : ""}` };
      }
      case "evolve": {
        const way = this.ways(p, k, owned, settings)[a.form];
        if (!way) throw new Error("not_found: questa evoluzione non c'è");
        const { next, lost } = evolve(p, s, way, dex.moves, settings, this.h.rng);
        save(next, way.uses);
        return { text: `${name} si evolve in ${way.species.full_name}!${lost.length ? ` Dimentica ${list(lost)}.` : ""}`, evolved: { name, from: s, to: way.species, nature: p.nature } };
      }
    }
  }

  // ---------- the trainer ----------

  /** For the trainer's own page: what is missing to go up, and what it brings. */
  async trainerView(trainerId: string) {
    const settings = await this.h.settings();
    const { trainer: t } = this.h.table.fighters(trainerId);
    const step = trainerStep(t);
    const over = step?.to === "campione" ? 2 : 0;
    const room = (keys: readonly string[], n: number) => Object.fromEntries(keys.map((k) => [k, n]));
    return {
      rank: t.rank, special_defense: settings.special_defense, ideas: t.goal_ideas ?? [], unreached: t.goals.filter((_, i) => !t.goals_done.includes(i)), past_goals: t.past_goals ?? [], spent: { attributes: t.attributes, social: t.social, skills: t.skills },
      step: step && {
        ...step, ...trainerSpread(t, step.to),
        room: { attributes: room(TRAINER_ATTRIBUTES, HUMAN.limit - HUMAN.start + over), social: room(SOCIAL, HUMAN.limit - HUMAN.start), skills: room(Object.values(TRAINER_SKILLS).flat(), trainerSpread(t, step.to).points.skill_limit) },
      },
    };
  }

  async promote(trainerId: string, spread: Spread, goals: string[], free: () => void): Promise<Done> {
    const settings = await this.h.settings();
    free();
    const { trainer: t } = this.h.table.fighters(trainerId);
    const next = raiseTrainer(t, spread, goals, settings);
    this.h.table.promote(trainerId, next);
    return { text: `${t.name} sale al rango ${label(next.rank)}! Nuovi traguardi: ${goals.join("; ")}.` };
  }
}
