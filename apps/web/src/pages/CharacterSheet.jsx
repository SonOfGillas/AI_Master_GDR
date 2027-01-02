import { useState } from "react";

// The player's own sheet in the match (the "Tavolo" tab): built from the structured view the server
// sends (`sheet`), so values, current state and limits are the server's, never recomputed here.

const VITAL_TONE = [
  [/^(hp|pf|hit|ferite)/i, "hp"],
  [/^(mp|pm|magic|magia)/i, "mp"],
  [/^(san|sanity|sanit)/i, "san"],
  [/^(luck|fortuna)/i, "luck"],
];
const toneOf = (f) => VITAL_TONE.find(([re]) => re.test(f.key) || re.test(f.label))?.[1] ?? "other";
const shown = (v) => v !== null && v !== undefined && v !== "";
const fmt = (v) => (typeof v === "boolean" ? (v ? "sì" : "no") : String(v));

export default function CharacterSheet({ view, onChange }) {
  const { character, sheet } = view;
  if (!sheet) return null;
  const d100 = sheet.dice_system === "d100_levels";
  // Used with success in this scenario: when it is over they may grow (rulebook p. 94).
  const ticked = new Set((view.growth?.ticks ?? []).flatMap((t) => t.names));
  const [nameGroup, nameKey] = (view.name_field ?? "").split(".");
  const [conceptGroup, conceptKey] = (view.concept_field ?? "").split(".");
  const skip = (g, f) => (g.key === nameGroup && f.key === nameKey) || (g.key === conceptGroup && f.key === conceptKey);

  // Dynamic values with a limit become bars; the fields that are only their limit are not repeated.
  const all = sheet.groups.flatMap((g) => (g.kind === "fields" ? g.fields.map((f) => ({ g, f })) : []));
  const vitals = all.filter(({ f }) => f.dynamic && typeof f.value === "number");

  return (
    <section className="char-sheet">
      <header className="cs-head" style={{ "--pc": character.color }}>
        <div className="cs-avatar" aria-hidden="true">{initials(character.name)}</div>
        <div className="cs-title">
          <h3>{character.name}</h3>
          {character.concept && <p>{character.concept}</p>}
          {!character.verified && <span className="tag warn">scheda non verificata</span>}
        </div>
        {onChange && <button className="cs-change" onClick={onChange}>Cambia personaggio</button>}
      </header>

      {vitals.length > 0 && (
        <div className="cs-vitals">
          {vitals.map(({ f }) => <Vital key={f.key} f={f} />)}
        </div>
      )}

      {sheet.groups.map((g) => {
        if (g.kind === "list") return <ListGroup key={g.key} g={g} d100={d100} ticked={ticked} />;
        const fields = g.fields.filter((f) => !skip(g, f) && shown(f.value) && !(f.dynamic && typeof f.value === "number") && !f.is_limit);
        if (fields.length === 0) return null;
        const longs = fields.filter((f) => f.type === "longtext");
        const shorts = fields.filter((f) => f.type !== "longtext");
        // A group of plain numbers (characteristics) becomes tiles; the rest small labelled values.
        const tiles = shorts.length >= 4 && shorts.every((f) => f.type === "int" && !f.computed);
        return (
          <div key={g.key} className="cs-group">
            {shorts.length > 0 && (
              <>
                <h4>{g.label}</h4>
                {tiles ? (
                  <div className="cs-tiles">
                    {shorts.map((f) => (
                      <div key={f.key} className="cs-tile">
                        <span className="cs-tile-label">{f.label}</span>
                        <strong>{fmt(f.value)}</strong>
                        {d100 && typeof f.value === "number" && <small>{Math.floor(f.value / 2)} · {Math.floor(f.value / 5)}</small>}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="cs-chips">
                    {shorts.map((f) => (
                      <span key={f.key} className="cs-chip"><small>{f.label}</small> <strong>{fmt(f.value)}</strong></span>
                    ))}
                  </div>
                )}
              </>
            )}
            {longs.length > 0 && (
              <details className="cs-long">
                <summary>{!shorts.length ? g.label : longs.length === 1 ? longs[0].label : `${g.label}: note`}</summary>
                {longs.map((f) => (
                  <div key={f.key} className="cs-long-field">
                    <small>{f.label}</small>
                    <p>{fmt(f.value)}</p>
                  </div>
                ))}
              </details>
            )}
          </div>
        );
      })}

      {view.base_skills?.length > 0 && (
        <details className="cs-group cs-base">
          <summary><h4>Abilità al valore base ({view.base_skills.length})</h4></summary>
          <p className="muted small">Quelle in cui non hai punti: valgono il valore base del manuale.</p>
          <div className="cs-skills">
            {view.base_skills.map((s) => (
              <SkillRow key={s.nome} name={s.nome_it && s.nome_it !== s.nome ? s.nome_it : s.nome} hint={s.nome_it && s.nome_it !== s.nome ? s.nome : null} value={s.value} d100={d100} tick={ticked.has(s.nome)} />
            ))}
          </div>
        </details>
      )}

      {view.history?.length > 0 && (
        <details className="cs-long">
          <summary>Cambiamenti in partita ({view.history.length})</summary>
          {view.history.map((h, i) => (
            <div key={i} className="cs-history">
              <span>{labelOf(sheet, h.key)}</span>
              <strong>{h.old_json ?? "—"} → {h.new_json}</strong>
              <small className="muted">{h.reason ?? h.source}</small>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}

function Vital({ f }) {
  const max = f.max ?? null;
  const pct = max ? Math.max(0, Math.min(100, (f.value / max) * 100)) : 100;
  return (
    <div className={`cs-vital tone-${toneOf(f)}`}>
      <div className="cs-vital-head">
        <span>{f.label}</span>
        <strong>{f.value}{max !== null && <small>/{max}</small>}</strong>
      </div>
      <div className="cs-bar"><div style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

function ListGroup({ g, d100, ticked }) {
  const [q, setQ] = useState("");
  if (g.rows.length === 0) return null;
  const nameCol = g.columns.find((c) => c.type === "text");
  const valueCol = g.columns.find((c) => (c.type === "int" || c.type === "number") && !c.computed);
  // Half and fifth are shown from the value; other columns (damage, range) become tags.
  const extra = g.columns.filter((c) => c !== nameCol && c !== valueCol && !(d100 && c.computed && (c.type === "int" || c.type === "number")));
  const rows = q ? g.rows.filter((r) => String(r[nameCol?.key] ?? "").toLowerCase().includes(q.toLowerCase())) : g.rows;
  return (
    <div className="cs-group">
      <div className="cs-list-head">
        <h4>{g.label} <small className="muted">({g.rows.length})</small></h4>
        {g.rows.length > 10 && <input className="cs-filter" type="search" placeholder="Cerca…" value={q} onChange={(e) => setQ(e.target.value)} />}
      </div>
      <div className="cs-skills">
        {rows.map((r, i) => (
          <SkillRow key={i} name={nameCol ? r[nameCol.key] ?? "?" : "?"} value={valueCol ? r[valueCol.key] : null} d100={d100} tick={!!nameCol && ticked.has(r[nameCol.key])}
            tags={extra.filter((c) => shown(r[c.key])).map((c) => `${c.label} ${fmt(r[c.key])}`)} />
        ))}
        {rows.length === 0 && <p className="muted small">Nessuna voce con «{q}».</p>}
      </div>
    </div>
  );
}

function SkillRow({ name, hint, value, d100, tags = [], tick = false }) {
  return (
    <div className="cs-skill">
      <span className="cs-skill-name">
        {name}
        {hint && <small className="muted"> {hint}</small>}
        {tick && <span className="cs-tick" title="Usata con successo: a scenario concluso può crescere" aria-label="usata con successo">✓</span>}
        {tags.map((t) => <span key={t} className="tag">{t}</span>)}
      </span>
      {typeof value === "number" ? (
        <span className="cs-skill-value">
          <strong>{value}</strong>
          {d100 && <small>{Math.floor(value / 2)} · {Math.floor(value / 5)}</small>}
        </span>
      ) : shown(value) ? <strong>{fmt(value)}</strong> : null}
    </div>
  );
}

function initials(name) {
  return name.replace(/[“”"«»].*?[“”"«»]/g, "").split(/\s+/).filter((w) => /^\p{L}/u.test(w)).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
}

function labelOf(sheet, path) {
  const [gk, fk] = path.split(".");
  const g = sheet.groups.find((x) => x.key === gk);
  return g?.fields?.find((f) => f.key === fk)?.label ?? path;
}
