import { useEffect, useState } from "react";

import { api } from "../api.js";

// The party's diary (9.5): synopsis, chapters, facts and the cards of people, places and things.
// Only what the characters know: facts and cards marked "gm" never reach this view.

const KIND_IT = { npc: "Personaggi", place: "Luoghi", item: "Oggetti", faction: "Fazioni", other: "Altro" };

export default function Diary({ matchId, refreshKey, fail }) {
  const [d, setD] = useState(null);
  const [q, setQ] = useState("");

  useEffect(() => {
    api.diary(matchId).then(setD).catch(fail);
  }, [matchId, refreshKey, fail]);

  if (!d) return <p className="muted">Caricamento…</p>;
  const match = (t) => !q.trim() || t.toLowerCase().includes(q.trim().toLowerCase());
  const facts = d.facts.filter((f) => match(f.text));
  const groups = Object.entries(KIND_IT)
    .map(([kind, label]) => [label, d.entities.filter((e) => e.kind === kind && match(`${e.name} ${e.card} ${e.aliases.join(" ")}`))])
    .filter(([, list]) => list.length);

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
      <div className="card-title">
        <h3 className="review-title">Diario</h3>
        <button className="link-btn" onClick={download}>Scarica</button>
      </div>
      {d.synopsis ? <p className="diary-synopsis">{d.synopsis.text}</p> : <p className="muted">La sinossi arriva alla fine del primo capitolo.</p>}
      <input type="search" placeholder="Cerca nel diario…" value={q} onChange={(e) => setQ(e.target.value)} />

      {d.chapters.length > 0 && (
        <details>
          <summary>Capitoli ({d.chapters.length})</summary>
          {d.chapters.map((c, i) => (
            <div key={c.id} className="diary-chapter">
              <strong>Capitolo {i + 1}</strong> <small className="muted">turni {c.from_turn}–{c.to_turn}</small>
              <p>{c.text}</p>
            </div>
          ))}
        </details>
      )}

      {groups.map(([label, list]) => (
        <details key={label} open={!!q.trim()}>
          <summary>{label} ({list.length})</summary>
          {list.map((e) => (
            <div key={e.id} className="diary-entity">
              <strong>{e.name}</strong>
              {e.aliases.length > 0 && <small className="muted"> · {e.aliases.join(", ")}</small>}
              <p>{e.card}</p>
            </div>
          ))}
        </details>
      ))}

      <h4>Fatti recenti</h4>
      {facts.length === 0 && <p className="muted">{q ? "Niente con queste parole." : "Ancora nessun fatto."}</p>}
      <ul className="diary-facts">
        {facts.map((f) => (
          <li key={f.id}>
            {f.text} <small className="muted">turno {f.turn_id ?? "—"}</small>
          </li>
        ))}
      </ul>
    </section>
  );
}
