import { capital, TYPE_COLORS } from "./data.js";
import { versus } from "./versus.js";
import "./versus.css";

const SIGNS = {
  bad: "M12 2 1 21h22L12 2Zm-1 7h2v6h-2V9Zm0 8h2v2h-2v-2Z",
  fine: "M12 2 4 5v6c0 5 3.4 9.5 8 11 4.6-1.5 8-6 8-11V5l-8-3Zm-1.2 13.4-3.2-3.2 1.4-1.4 1.8 1.8 4.2-4.2 1.4 1.4-5.6 5.6Z",
};

function Side({ kind, title, groups, none }) {
  return (
    <div className={`pk-vs-side ${kind}`}>
      <h4><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d={SIGNS[kind]} /></svg>{title}</h4>
      {groups.map((g) => (
        <div key={g.id} className={`pk-vs-row ${g.id}`}>
          <span className="by" aria-hidden="true"><b>{g.by}</b><small>{g.unit}</small></span>
          <div>
            <small className="what">{g.name}<span className="pk-vs-said">, {g.by} {g.unit}</span></small>
            <ul>{g.types.map((t) => <li key={t} style={{ "--type": TYPE_COLORS[t] }}>{capital(t)}</li>)}</ul>
          </div>
        </div>
      ))}
      {!groups.length && <p className="muted">{none}</p>}
    </div>
  );
}

/** What hurts it and what does not: on the sheet, in the Pokédex. */
export default function Versus({ m }) {
  const v = versus(m);
  return (
    <section className="pk-vs">
      <h3>Debolezze e resistenze</h3>
      <div className="pk-vs-sides">
        <Side kind="bad" title="Attento a" groups={v.bad} none="Nessun tipo gli fa più male del normale." />
        <Side kind="fine" title="Si difende bene da" groups={v.fine} none="Nessun tipo gli fa meno male del normale." />
      </div>
      {v.plain.length > 0 && <details className="pk-vs-plain"><summary>Danno normale da {v.plain.length === 1 ? "1 tipo" : `${v.plain.length} tipi`}</summary><p className="muted">{v.plain.map(capital).join(", ")}</p></details>}
    </section>
  );
}
