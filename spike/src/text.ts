// Deterministic generator of synthetic Italian RPG-rules text.
// No real manual text is used: the public repo must never contain game material.

const SUBJECTS = [
  "Il personaggio", "Il guerriero", "La maga", "Il ladro", "Il chierico", "Il bersaglio",
  "La creatura", "Ogni alleato", "Il Master", "Chi attacca", "Il difensore", "Il gruppo",
];
const VERBS = [
  "tira", "aggiunge", "sottrae", "ottiene", "perde", "recupera", "lancia", "subisce",
  "effettua", "dichiara", "spende", "confronta",
];
const OBJECTS = [
  "un dado da venti", "il modificatore di Forza", "un punto ferita", "uno slot incantesimo",
  "la prova di Furtività", "il tiro per colpire", "la classe armatura", "un turno di riposo",
  "il bonus di competenza", "la soglia di difficoltà", "un attacco di opportunità", "la condizione prono",
];
const CLAUSES = [
  "quando si trova in svantaggio", "se il risultato supera la soglia", "durante il combattimento",
  "prima dell'iniziativa", "fino alla fine del turno successivo", "contro un nemico nascosto",
  "dopo un riposo breve", "se la creatura è stordita", "in presenza di copertura parziale",
  "quando l'incantesimo richiede concentrazione", "con un'azione bonus", "se fallisce il tiro salvezza",
];
const HEADINGS = [
  "Combattimento", "Magia", "Esplorazione", "Interazione sociale", "Equipaggiamento", "Condizioni",
  "Riposo", "Viaggio", "Veleni", "Trappole",
];

// Mulberry32: small seeded PRNG, good enough for synthetic data.
export function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(rnd: () => number, list: T[]): T => list[Math.floor(rnd() * list.length)];

/** One synthetic chunk of roughly `sentences` sentences (~25 tokens each). */
export function syntheticChunk(index: number, sentences = 20): { heading: string; text: string } {
  const rnd = prng(index + 1);
  const heading = `${pick(rnd, HEADINGS)} › ${pick(rnd, HEADINGS)}`;
  const parts: string[] = [];
  for (let i = 0; i < sentences; i++) {
    parts.push(
      `${pick(rnd, SUBJECTS)} ${pick(rnd, VERBS)} ${pick(rnd, OBJECTS)} ${pick(rnd, CLAUSES)}` +
        (rnd() < 0.3 ? `, con un bonus di ${1 + Math.floor(rnd() * 5)}.` : "."),
    );
  }
  return { heading, text: parts.join(" ") };
}

const STOPWORDS = new Set(
  "il lo la i gli le un uno una di a da in con su per tra fra e o se che non si del della dei delle al alla ai alle dal dalla nel nella sul sulla è ed".split(" "),
);

/** Minimal normalization for the spike (the real Italian Snowball stemmer comes in Phase 2). */
export function normalizeForIndex(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !STOPWORDS.has(w))
    .map((w) => (w.length > 5 ? w.slice(0, w.length - 1) : w)) // crude suffix strip
    .join(" ");
}

/** Turns a free query into a safe FTS5 MATCH expression (OR of quoted terms). */
export function ftsQuery(query: string): string {
  const terms = normalizeForIndex(query).split(" ").filter(Boolean);
  return terms.map((t) => `"${t}"`).join(" OR ");
}
