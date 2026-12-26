import { rrf, vectorRank } from "../../retrieval/search";
import { quantize, toBlob } from "../../retrieval/vectors";
import { estimateTokens, ftsQuery, indexText, words } from "../../text/normalize";

// The admin's script as an archive (Riccardo, 26/12/2026: "devi imparare a gestire informazioni così sparpagliate …
// l'importante è che non tagli niente"). The text is kept whole and split at its headings into cards; each phase of
// the Master takes out the cards it needs: the preparation chooses them from the index, a turn gets those of the
// people, the places and the things in play. docs/PIANO_POKEROLE.md, chapter 21.

/** Tokens of a card: a longer section is several cards. */
const CARD = 900;
/** A bold line alone ("**In lotta**") opens a new card once this much is written. */
const ENOUGH = 200;

export interface Section { sec: number; depth: number; title: string; path: string; parts: string[] }

const HEADING = /^(#{1,6})\s+(.+?)\s*#*$/;
/** In a text without markdown, a short line that opens a chapter. */
const CHAPTER = /^(capitolo|atto|parte|scena|sessione|episodio|prologo|epilogo|finale|luoghi|personaggi)\b.{0,80}$/i;
const LABEL = /^\*\*[^*]+\*\*[.:]?$/;

/** The whole text in sections, one for each heading, in order. Every line is in one of them. */
export function sections(text: string): Section[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const marked = lines.some((l) => HEADING.test(l));
  const out: { depth: number; title: string; path: string; lines: string[] }[] = [];
  const above: { depth: number; title: string }[] = [];
  let fenced = false;
  for (const l of lines) {
    if (/^\s*```/.test(l)) fenced = !fenced;
    const m = fenced ? null : marked ? HEADING.exec(l) : CHAPTER.test(l.trim()) && !/[.;,]$/.test(l.trim()) ? [l, "#", l.trim()] : null;
    if (m) {
      const depth = m[1]!.length;
      while (above.length && above.at(-1)!.depth >= depth) above.pop();
      above.push({ depth, title: m[2]! });
      out.push({ depth, title: m[2]!, path: above.map((a) => a.title).join(" > "), lines: [] });
    } else {
      if (!out.length) {
        if (!l.trim()) continue;
        out.push({ depth: 1, title: "Inizio", path: "Inizio", lines: [] });
      }
      out.at(-1)!.lines.push(l);
    }
  }
  return out.map(({ lines: own, ...s }, i) => ({ sec: i + 1, ...s, parts: split(own) }));
}

/** A line longer than a card, cut between words. */
function pieces(line: string): string[] {
  const most = Math.floor(CARD * 3.5);
  const out: string[] = [];
  let rest = line;
  while (rest.length > most) {
    const at = Math.max(rest.lastIndexOf(" · ", most), rest.lastIndexOf(". ", most));
    const cut = at > most / 2 ? at + 2 : rest.lastIndexOf(" ", most) > 0 ? rest.lastIndexOf(" ", most) + 1 : most;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  return [...out, rest];
}

function split(lines: string[]): string[] {
  const parts: string[] = [];
  let now: string[] = [];
  let used = 0;
  const close = () => {
    const t = now.join("\n").trim();
    if (t) parts.push(t);
    now = [];
    used = 0;
  };
  lines.flatMap(pieces).forEach((l, i, all) => {
    const t = estimateTokens(l) + 1;
    const ends = LABEL.test(l.trim()) ? used >= ENOUGH : !l.trim() && used >= CARD * 0.8;
    if (ends || (used + t > CARD && used)) {
      close();
      // A table goes on with its header.
      if (l.startsWith("|") && all[i - 1]?.startsWith("|")) {
        let top = i;
        while (top > 0 && all[top - 1]!.startsWith("|")) top--;
        if (/^\|[\s:|-]+$/.test(all[top + 1] ?? "") && i > top + 1) now.push(all[top]!, all[top + 1]!);
      }
    }
    now.push(l);
    used += t;
  });
  close();
  return parts;
}

/** Only links to its own headings: the author's table of contents. Kept, never fished out. */
const contents = (part: string) => {
  const own = part.split("\n").filter((l) => l.trim());
  return own.length > 5 && own.filter((l) => /\]\(#/.test(l)).length > own.length / 2;
};

/** "## 3. Orsola Vento" and "Orsola": how many words of a name a title has. */
const shared = (title: Set<string>, name: string[]) => name.filter((w) => title.has(w)).length;
const plain = (t: string) => words(t.normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
const SMALL = new Set("del della dello delle dei degli con per una uno gli che suor san santa don signor signora fratello sorella padre madre capitano dottor professor professoressa pokemon palestra citta borgo via".split(" "));
const nameWords = (t: string) => plain(t).filter((w) => w.length > 2 && !SMALL.has(w));

/** What stays hidden in a card: the lines the author calls a secret. */
export function secretsIn(text: string): string[] {
  return text.split("\n").flatMap((l) => {
    const m = /^[\s>*+-]*\*\*[^*]*(?:nascond|segret|verità)[^*]*\*\*[.:]?\s*(.+)$/i.exec(l);
    return m ? m[1]!.replace(/\*\*/g, "").split(/(?<=[.!?])\s+/) : [];
  }).filter((s) => s.length > 12);
}

export interface Card { id: number; sec: number; part: number; path: string; text: string; tokens: number }
export interface Embed { model: string; embed(texts: string[]): Promise<number[][]> }

/** What a turn looks for. */
export interface Wanted {
  /** Sections the preparation chose for the scene under way. */
  scene: number[];
  /** Who is here or spoken of, then the place. */
  names: string[]; places: string[];
  /** The players' own words, and the scene around them. */
  action: string; around: string;
}

/** Where a script says who lives where, and how one gets there: looked up apart, or people and plots would hide them. */
const WILD = /selvatic|pok[eé]dex|habitat|incontri/i;
const ROADS = /mappa|\bvie\b|\bvia\b|strad[ae]|percors|distanz|viaggi/i;
const LEAVES = /\b(vad|vai|and(?:iamo|are)|part(?:o|iamo|ire)|viaggi|cammin|raggiung|torn(?:o|iamo|are)|dirig|prosegu|segu(?:o|iamo) (?:la|il)|strad|sentier|verso|imbarc|salp)/i;

export class Archive {
  constructor(private sql: SqlStorage, private tx: <T>(f: () => T) => T, private embedder: Embed | null) {}

  /** Files the script, if it is not already. */
  file(text: string) {
    const size = String(text.length);
    if (this.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'pk_cards_of'").toArray()[0]?.value === size) return;
    this.tx(() => {
      this.sql.exec("DELETE FROM pk_cards");
      this.sql.exec("DELETE FROM pk_cards_fts");
      for (const s of text.trim() ? sections(text) : []) {
        // A heading with nothing of its own is still a place in the index.
        (s.parts.length ? s.parts : [""]).forEach((p, i) => {
          const quiet = !p || contents(p);
          const id = this.sql.exec<{ id: number }>(
            "INSERT INTO pk_cards (sec, part, depth, title, path, text, tokens, quiet) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
            s.sec, i + 1, s.depth, s.title, s.path, p, estimateTokens(p), quiet ? 1 : 0,
          ).one().id;
          if (!quiet) this.sql.exec("INSERT INTO pk_cards_fts (rowid, title, body) VALUES (?, ?, ?)", id, indexText(s.path, "it"), indexText(p, "it"));
        });
      }
      this.sql.exec("INSERT INTO meta (key, value) VALUES ('pk_cards_of', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", size);
    });
  }
  forget() {
    this.sql.exec("DELETE FROM meta WHERE key = 'pk_cards_of'");
  }

  /** Cards still without their meaning as numbers. */
  waiting(): boolean {
    return !!this.embedder && this.sql.exec("SELECT 1 FROM pk_cards WHERE quiet = 0 AND (emb IS NULL OR emb_model <> ?) LIMIT 1", this.embedder.model).toArray().length > 0;
  }
  /** In the background. Without it the search goes by words alone. */
  async embed(): Promise<void> {
    while (this.waiting()) {
      const rows = this.sql.exec<{ id: number; path: string; text: string }>("SELECT id, path, text FROM pk_cards WHERE quiet = 0 AND (emb IS NULL OR emb_model <> ?) ORDER BY id LIMIT 20", this.embedder!.model).toArray();
      const vecs = await this.embedder!.embed(rows.map((r) => `${r.path}\n${r.text}`));
      rows.forEach((r, i) => this.sql.exec("UPDATE pk_cards SET emb = ?, emb_model = ? WHERE id = ? AND text = ?", toBlob(quantize(vecs[i]!).q), this.embedder!.model, r.id, r.text));
    }
  }

  size() {
    const { cards, sections: n } = this.sql.exec<{ cards: number; sections: number }>("SELECT count(*) AS cards, count(DISTINCT sec) AS sections FROM pk_cards").one();
    return { cards, sections: n };
  }

  /** Every title with its number, for who chooses. */
  index(): string[] {
    return this.sql.exec<{ sec: number; depth: number; title: string }>("SELECT sec, depth, title FROM pk_cards WHERE part = 1 ORDER BY sec").toArray()
      .map((s) => `${"  ".repeat(s.depth - 1)}${s.sec}. ${s.title}`);
  }

  private card(id: number): Card {
    return this.sql.exec<Card & Record<string, SqlStorageValue>>("SELECT id, sec, part, path, text, tokens FROM pk_cards WHERE id = ?", id).one();
  }
  private ofSection(sec: number): number[] {
    return this.sql.exec<{ id: number }>("SELECT id FROM pk_cards WHERE sec = ? AND quiet = 0 ORDER BY part", sec).toArray().map((r) => r.id);
  }

  /** The best cards for some words, by words and by meaning together. */
  async find(query: string, most: number, only?: RegExp): Promise<number[]> {
    if (!query.trim()) return [];
    const match = ftsQuery(query, "it");
    const lexical = match ? this.sql.exec<{ id: number }>("SELECT rowid AS id FROM pk_cards_fts WHERE pk_cards_fts MATCH ? ORDER BY bm25(pk_cards_fts, 3.0, 1.0) LIMIT ?", match, only ? 200 : 40).toArray().map((r) => r.id) : [];
    let near: { id: number; score: number }[] = [];
    if (this.embedder) {
      try {
        const [v] = await this.embedder.embed([query.slice(0, 1_500)]);
        if (v) near = vectorRank(this.sql.exec<{ id: number; emb: ArrayBuffer }>("SELECT id, emb FROM pk_cards WHERE emb IS NOT NULL AND emb_model = ?", this.embedder.model), v, only ? 200 : 40);
      } catch {
        // Words alone will do.
      }
    }
    return rrf(near, lexical).filter((h) => !only || only.test(this.card(h.id).path)).slice(0, most).map((h) => h.id);
  }

  /** The sections whose title has a name, the closest first. */
  titled(name: string, most: number): number[] {
    const want = [...new Set(nameWords(name))];
    if (!want.length) return [];
    return this.sql.exec<{ sec: number; title: string; size: number }>("SELECT sec, min(title) AS title, sum(tokens) AS size FROM pk_cards WHERE quiet = 0 GROUP BY sec").toArray()
      .map((s) => ({ ...s, hits: shared(new Set(plain(s.title)), want), length: plain(s.title).length }))
      .filter((s) => s.hits > 0)
      .sort((a, b) => b.hits - a.hits || b.size - a.size || a.length - b.length)
      .slice(0, most).map((s) => s.sec);
  }

  /** Whole sections, in the order of the script, while they fit; then the cards some words call for. */
  async read(secs: number[], searches: string[], budget: number): Promise<string> {
    const chosen = secs.flatMap((s) => this.ofSection(s));
    for (const q of searches) chosen.push(...await this.find(q, 3));
    return this.write(this.fit(chosen, budget));
  }

  /** What a turn gets: a little of each thing it is about, the most pressing first. */
  async forTurn(w: Wanted, budget: number): Promise<{ text: string; cards: Card[] }> {
    const first = (secs: number[]) => secs.flatMap((s) => this.ofSection(s).slice(0, 1));
    // The places the players name come before the one they are in: they may be on their way.
    const where = `${(w.action.match(/\p{Lu}[\p{L}’']{3,}/gu) ?? []).join(" ")} ${w.places.join(" ")}`;
    const lists = [
      await this.find(w.action, 6),
      w.names.flatMap((n) => first(this.titled(n, 2))),
      w.places.flatMap((p) => first(this.titled(p, 3))),
      first(w.scene),
      await this.find(where, 2, WILD),
      LEAVES.test(w.action) ? await this.find(where, 1, ROADS) : [],
      await this.find(w.around, 2),
    ];
    const order: number[] = [];
    for (let i = 0; lists.some((l) => i < l.length); i++) for (const l of lists) if (i < l.length) order.push(l[i]!);
    const cards = this.fit(order, budget);
    return { text: this.write(cards), cards };
  }

  private fit(ids: number[], budget: number): Card[] {
    const out: Card[] = [];
    let used = 0;
    for (const id of new Set(ids)) {
      const c = this.card(id);
      const t = c.tokens + estimateTokens(c.path) + 4;
      if (used + t > budget) continue;
      out.push(c);
      used += t;
    }
    return out;
  }
  private write(cards: Card[]): string {
    return [...cards].sort((a, b) => a.id - b.id).map((c, i, all) => (all[i - 1]?.sec === c.sec && all[i - 1]!.part === c.part - 1 ? c.text : `[${c.sec}] ${c.path}${c.part > 1 ? " (segue)" : ""}\n${c.text}`)).join("\n\n");
  }
}
