// The Master's own document of the scene, for the admin only: everything put on stage, with why, what makes it fit, and
// the thread of the story it serves. Background serves none.
import { serves } from "./scene-document.js";

const KIND = { persona: "Persona", pokemon: "Pokémon", oggetto: "Oggetto", evento: "Evento" };
const end = (t) => (t ? `${t.trim().replace(/[.\s]+$/, "")}.` : "");

function Entry({ p, threads }) {
  const to = serves(p, threads);
  return (
    <li className="scene-entry">
      <p className="scene-entry-head">
        <strong>{p.name}</strong>
        {p.kind && <span className="tag">{KIND[p.kind] ?? p.kind}</span>}
        {p.role === "sfondo" && <span className="tag">Sfondo</span>}
        <small>{[p.place, p.end ? (p.end === "servito" ? "ha fatto la sua parte" : "è uscito di scena") : p.turns === undefined ? "" : p.turns === 0 ? "appena entrato" : p.turns === 1 ? "da 1 turno" : `da ${p.turns} turni`].filter(Boolean).join(" · ")}</small>
      </p>
      <dl>
        {p.why && <><dt>Perché</dt><dd>{end(p.why)}</dd></>}
        {p.fits !== undefined && (p.fits || p.role !== "sfondo") && <><dt>Qui e adesso</dt><dd className={p.fits ? "" : "muted"}>{p.fits ? end(p.fits) : "Non ancora scritto: il Master deve spiegarlo o toglierlo."}</dd></>}
        {p.cue && <><dt>Parla perché</dt><dd>{end(p.cue)}</dd></>}
        {p.leads && <><dt>Porta a</dt><dd>{end(p.leads)}</dd></>}
        {to && <><dt>Filone</dt><dd>{to.thread}{to.beat && <span className="muted">, verso: {end(to.beat)}</span>}</dd></>}
      </dl>
    </li>
  );
}

export function SceneDocument({ now = [], before = [], threads = null }) {
  if (!now.length && !before.length) return null;
  return (
    <section className="scene-document" aria-label="Documento della scena">
      <h4>Documento della scena</h4>
      <p className="muted">Lo scrive il Master per sé: i giocatori non lo vedono.</p>
      {now.length ? <ul>{now.map((p) => <Entry key={p.name} p={p} threads={threads} />)}</ul> : <p>Adesso in scena non c&apos;è niente di nuovo.</p>}
      {before.length > 0 && <details><summary>Già usciti di scena ({before.length})</summary><ul>{before.map((p, i) => <Entry key={i} p={p} threads={threads} />)}</ul></details>}
    </section>
  );
}
