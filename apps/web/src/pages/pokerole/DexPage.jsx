import { useEffect, useState } from "react";

import { ATTRIBUTES, capital, movesByRank, STAGES } from "./data.js";
import { Dots, MoveIcons, PkImage, TypeTag } from "./parts.jsx";
import { RANKS, rankLabel } from "./settings.js";
import Versus from "./Versus.jsx";

const number = (n) => `#${String(n).padStart(3, "0")}`;

/** A species the party has met: what one sees of it, and the rest once one of it has been theirs. */
export default function DexPage({ id, table, campaignId, open, onClose }) {
  const [s, setS] = useState(null);
  const [lost, setLost] = useState(null);
  useEffect(() => {
    table.dexPage(id).then(setS, (err) => setLost(err.message));
  }, [table, id]);
  if (lost) return <><p>{lost}</p><button onClick={onClose}>Indietro</button></>;
  if (!s) return <p className="muted">Carico…</p>;
  return (
    <article className="pk-entry">
      <div className="row-actions"><button onClick={onClose}>← Indietro</button></div>
      <div className="pk-head">
        <PkImage campaignId={campaignId} sha={s.portrait} alt={s.name} type={s.types[0]} className="big" />
        <div>
          <h2>{s.name} {s.num && <small className="muted">{number(s.num)}</small>}</h2>
          <div className="pk-types">{s.types.map((t) => <TypeTag key={t} type={t} />)}</div>
          <p className="muted">{[s.category, s.region, s.height_m && `${s.height_m.toLocaleString("it")} m`, s.weight_kg && `${s.weight_kg.toLocaleString("it")} kg`].filter(Boolean).join(" · ")}</p>
          <p>{s.description}</p>
        </div>
      </div>
      <Versus m={s.matchups} />
      {s.known
        ? <Known k={s.known} campaignId={campaignId} open={open} />
        : <p className="pk-note">Lo avete solo visto. Abilità, mosse ed evoluzioni si scoprono quando uno di voi ne ha uno in squadra.</p>}
    </article>
  );
}

function Known({ k, campaignId, open }) {
  return (
    <>
      <div className="pk-columns">
        <section>
          <h3>Attributi</h3>
          <dl className="pk-stats">
            {ATTRIBUTES.map(([key, name]) => <div key={key}><dt>{name}</dt><dd><Dots value={k.attributes[key][0]} limit={k.attributes[key][1]} /> {k.attributes[key][0]}, limite {k.attributes[key][1]}</dd></div>)}
            <div><dt>PS di base</dt><dd>{k.hp}</dd></div>
          </dl>
        </section>
        <section>
          <h3>Abilità speciali</h3>
          {k.abilities.map((a) => <p key={a.id}><strong>{a.name}.</strong> {a.effect}</p>)}
          {!k.abilities.length && <p className="muted">Nessuna nei dati di gioco.</p>}
        </section>
      </div>
      <section>
        <h3>Evoluzione</h3>
        <p className="muted">Stadio: {STAGES[k.stage]}{k.evolution_time && `. Tempo: ${k.evolution_time}`}{k.evolution_how && `. ${k.evolution_how}`}</p>
        {k.line.length > 0 && (
          <div className="pk-line">
            {k.line.map((x, i) => (x.id
              ? <button key={x.id} className="card card-btn" onClick={() => open(x.id)}><PkImage campaignId={campaignId} sha={x.portrait} alt="" type={x.types[0]} /><span>{x.name}</span></button>
              : <span key={i} className="card"><span className="pk-image unknown" aria-hidden="true">?</span><span className="muted">Mai visto</span></span>))}
          </div>
        )}
      </section>
      <section>
        <h3>Mosse ({k.moves.length})</h3>
        {k.any_move && <p>Può imparare qualsiasi mossa.</p>}
        {movesByRank(k.moves.map((m) => [m, m.rank]), RANKS).map(([rank, moves]) => (
          <details key={rank} className="pk-log" open={rank === "iniziale" || rank === "principiante"}>
            <summary>Rango {rankLabel(rank)} ({moves.length})</summary>
            {moves.map((m) => <div key={m.id} className="pk-line-move"><TypeTag type={m.type} /> <strong>{m.name}</strong> <small className="muted">{capital(m.category)}</small><MoveIcons list={m.keywords} campaignId={campaignId} /><p>{m.effect}</p></div>)}
          </details>
        ))}
      </section>
    </>
  );
}
