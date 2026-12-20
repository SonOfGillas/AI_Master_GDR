import { useEffect, useState } from "react";

import { api } from "../api.js";

// The party's diary (9.5): synopsis, chapters, facts and the cards of people, places and things.
// Only what the characters know: facts and cards marked "gm" never reach this view.
// Layout revised on 20/12/2026 (Riccardo): a "so far" card, a chapter timeline, cards by kind, facts by turn.

const KIND_IT = { npc: ["Personaggi", "👤"], place: ["Luoghi", "📍"], item: ["Oggetti", "🗝️"], faction: ["Fazioni", "⚑"], other: ["Altro", "✦"] };

export default function Diary({ matchId, refreshKey, fail }) {
  const [d, setD] = useState(null);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("all");

  useEffect(() => {
    api.diary(matchId).then(setD).catch(fail);
  }, [matchId, refreshKey, fail]);

  if (!d) return <p className="muted">Caricamento…</p>;
  const match = (t) => !q.trim() || t.toLowerCase().includes(q.trim().toLowerCase());
  const facts = d.facts.filter((f) => match(f.text));
  const entities = d.entities.filter((e) => (kind === "all" || e.kind === kind) && match(`${e.name} ${e.card} ${e.aliases.join(" ")}`));
  const kinds = Object.keys(KIND_IT).filter((k) => d.entities.some((e) => e.kind === k));
  // Facts grouped by turn, newest turn first.
  const byTurn = [];
  for (const f of facts) {
    const t = f.turn_id ?? 0;
    const g = byTurn.find((x) => x.turn === t);
    if (g) g.facts.push(f);
    else byTurn.push({ turn: t, facts: [f] });
  }

  const download = async () => {
    try {
      const url = await api.storyLogUrl(matchId);
      const a = document.createElement("a");
      a.href = url;
      a.download = "diario.md";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (err) {
      fail(err);
    }
  };

  return (
    <section className="diary">
      <div className="diary-head">
        <div>
          <h3>Diario del gruppo</h3>
          <small className="muted">Solo ciò che i personaggi sanno.</small>
        </div>
        <button className="small" onClick={download}>⬇ Scarica</button>
      </div>

      <div className="diary-sofar">
        <div className="diary-label">Finora</div>
        {d.synopsis ? <p>{d.synopsis.text}</p> : <p className="muted">Il riassunto della storia arriva alla fine del primo capitolo.</p>}
      </div>

      <input className="diary-search" type="search" placeholder="🔎 Cerca persone, luoghi, fatti…" value={q} onChange={(e) => setQ(e.target.value)} />

      {d.chapters.length > 0 && (
        <details className="diary-section" open={!!q.trim()}>
          <summary><span>Capitoli</span><span className="count">{d.chapters.length}</span></summary>
          <ol className="timeline">
            {d.chapters.map((c, i) => (
              <li key={c.id}>
                <div className="timeline-title">Capitolo {i + 1} <small className="muted">turni {c.from_turn}–{c.to_turn}</small></div>
                <p>{c.text}</p>
              </li>
            ))}
          </ol>
        </details>
      )}

      {d.entities.length > 0 && (
        <div className="diary-section">
          <div className="diary-label">Chi e cosa avete incontrato</div>
          {kinds.length > 1 && (
            <div className="chips">
              <button className={kind === "all" ? "chip active" : "chip"} onClick={() => setKind("all")}>Tutto</button>
              {kinds.map((k) => (
                <button key={k} className={kind === k ? "chip active" : "chip"} onClick={() => setKind(k)}>{KIND_IT[k][1]} {KIND_IT[k][0]}</button>
              ))}
            </div>
          )}
          {entities.length === 0 && <p className="muted">Niente con queste parole.</p>}
          <div className="entity-grid">
            {entities.map((e) => (
              <article key={e.id} className="entity-card">
                <div className="entity-head">
                  <span className="entity-icon" aria-hidden="true">{KIND_IT[e.kind]?.[1] ?? "✦"}</span>
                  <div>
                    <strong>{e.name}</strong>
                    {e.aliases.length > 0 && <div className="muted small-text">{e.aliases.join(", ")}</div>}
                  </div>
                </div>
                <p>{e.card}</p>
              </article>
            ))}
          </div>
        </div>
      )}

      <div className="diary-section">
        <div className="diary-label">Fatti</div>
        {byTurn.length === 0 && <p className="muted">{q ? "Niente con queste parole." : "Ancora nessun fatto: arrivano dopo ogni turno del Master."}</p>}
        <ol className="timeline">
          {byTurn.map((g) => (
            <li key={g.turn}>
              <div className="timeline-title">{g.turn ? `Turno ${g.turn}` : "Aggiunti dall'admin"}</div>
              <ul className="fact-list">
                {g.facts.map((f) => <li key={f.id}>{f.text}</li>)}
              </ul>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
