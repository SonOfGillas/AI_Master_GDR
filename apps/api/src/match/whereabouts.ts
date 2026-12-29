// Whose position it is (Riccardo, 29/12/2026: "c'è qualche problema con la divisione del gruppo"). The archivist writes
// posizione.<name> in its own words: Ada “La Volpe” Ferri becomes posizione.ada_ferri. Looked up by the whole name it
// was never found, and somebody whose place is unknown is with everyone: two groups became one.

import { slug } from "../sheets/template";

const PREFIX = "posizione.";
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
/** Without what is in quotes or brackets: a nickname is not always written. */
export const bare = (s: string) => norm(s.replace(/[“"«][^”"»]*[”"»]|\([^)]*\)/g, " "));

export const positionKey = (name: string) => `${PREFIX}${slug(name).replace(/-/g, "_")}`;

/** How well two names say the same person: whole, without the nickname, first name and surname; 0 = somebody else. */
export function likeness(a: string, b: string): number {
  if (norm(a) === norm(b)) return 3;
  if (bare(a) && bare(a) === bare(b)) return 2;
  const [x, y] = [bare(a).split(" "), bare(b).split(" ")];
  return x.length > 1 && y.length > 1 && x[0] === y[0] && x.at(-1) === y.at(-1) ? 1 : 0;
}

/** The key where the world keeps the position of this one, however it was written; undefined = unknown. */
export function positionKeyIn(world: Record<string, unknown>, name: string): string | undefined {
  const own = positionKey(name);
  if (world[own]) return own;
  let best: { key: string; n: number } | undefined;
  for (const [key, v] of Object.entries(world)) {
    if (!key.startsWith(PREFIX) || !v || typeof v !== "object") continue;
    const chi = (v as { chi?: unknown }).chi;
    const n = Math.max(typeof chi === "string" ? likeness(chi, name) : 0, likeness(key.slice(PREFIX.length).replace(/_/g, " "), name));
    if (n > (best?.n ?? 0)) best = { key, n };
  }
  return best?.key;
}

export function positionIn(world: Record<string, unknown>, name: string): string {
  const key = positionKeyIn(world, name);
  const p = key ? (world[key] as { luogo?: unknown }) : undefined;
  return typeof p?.luogo === "string" ? p.luogo : "";
}

/**
 * A position about to be written, under the one key of that member of the party: `drop` are the other ways it had been
 * written, which would stay behind and contradict it. Anything else is left as it is.
 */
export function filePosition(world: Record<string, unknown>, key: string, value: unknown, party: string[]): { key: string; drop: string[] } {
  if (!key.startsWith(PREFIX)) return { key, drop: [] };
  const chi = value && typeof value === "object" ? (value as { chi?: unknown }).chi : undefined;
  const score = (name: string) => Math.max(typeof chi === "string" ? likeness(chi, name) : 0, likeness(key.slice(PREFIX.length).replace(/_/g, " "), name));
  const who = party.map((name) => ({ name, n: score(name) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n)[0]?.name;
  if (!who) return { key, drop: [] };
  const own = positionKey(who);
  const drop: string[] = [];
  const left = { ...world };
  delete left[own];
  for (let k = positionKeyIn(left, who); k; k = positionKeyIn(left, who)) {
    // Another member of the party with a like name keeps theirs.
    if (!party.some((o) => o !== who && positionKey(o) === k)) drop.push(k);
    delete left[k];
  }
  return { key: own, drop };
}
