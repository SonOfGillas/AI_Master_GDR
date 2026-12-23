import { useCallback, useEffect, useState } from "react";

import { capital, STAGES } from "./data.js";
import Growth from "./Growth.jsx";
import { NATURES } from "./labels.js";
import { HpBar, MoveCard, PkImage, Scale, TypeTag } from "./parts.jsx";
import { rankLabel } from "./settings.js";
import { Traits } from "./Table.jsx";

/** Everything about one of your Pokémon, with the dice already counted. */
export default function PokemonSheet({ id, table, campaignId, me, run, refresh, openDex, onClose }) {
  const [p, setP] = useState(null);
  const [lost, setLost] = useState(null);
  const load = useCallback(() => table.sheet(id).then((s) => { setP(s); return s; }, (err) => setLost(err.message)), [table, id]);
  useEffect(() => {
    load();
  }, [load]);
  if (lost) return <><p>{lost}</p><button onClick={onClose}>Indietro</button></>;
  if (!p) return <p className="muted">Carico…</p>;

  const s = p.species;
  const change = async (body) => {
    if (await run((t) => t.change(id, body))) await load();
  };
  const rename = () => {
    const name = window.prompt(`Soprannome di ${s.name} (vuoto = nessuno)`, p.nickname);
    if (name !== null && name.trim() !== p.nickname) change({ nickname: name.trim() });
  };
  const holdable = (me?.bag ?? []).filter((i) => i.holdable && i.id !== p.held?.id);
  return (
    <article className="pk-entry">
      <div className="row-actions">
        <button onClick={onClose}>← Indietro</button>
        <button onClick={rename}>Soprannome</button>
        <button onClick={() => change({ place: p.place === "team" ? "box" : "team" })}>{p.place === "team" ? "Metti nel Box" : "Metti in squadra"}</button>
      </div>
      <div className="pk-head">
        <PkImage campaignId={campaignId} sha={s.portrait} alt={s.name} type={s.types[0]} className="big" />
        <div>
          <h2>{p.name} {p.nickname && <small className="muted">{s.name}</small>} {s.num && <small className="muted">#{String(s.num).padStart(3, "0")}</small>}</h2>
          <div className="pk-types">{s.types.map((t) => <TypeTag key={t} type={t} />)}</div>
          <HpBar hp={p.hp} />
          <p className="muted">{[`Rango ${rankLabel(p.rank)}`, s.category, s.height_m && `${s.height_m.toLocaleString("it")} m`, s.weight_kg && `${s.weight_kg.toLocaleString("it")} kg`].filter(Boolean).join(" · ")}</p>
          <p><strong>{capital(p.nature)}.</strong> {NATURES[p.nature]}.</p>
          {p.status.length > 0 && <p className="warn-text">{p.status.map(capital).join(", ")}</p>}
        </div>
      </div>
      <dl className="pk-facts">
        <div><dt>Volontà</dt><dd>{p.will.now}/{p.will.max}</dd></div>
        <div><dt>Iniziativa</dt><dd>1 dado + {p.stats.initiative}</dd></div>
        <div><dt>Difesa</dt><dd>{p.stats.defense}</dd></div>
        <div><dt>Difesa Speciale</dt><dd>{p.stats.special_defense}</dd></div>
        <div><dt>Schivata</dt><dd>{p.stats.evasion} dadi</dd></div>
        <div><dt>Contrasto</dt><dd>{p.stats.clash} dadi</dd></div>
      </dl>
      <Growth p={p} table={table} campaignId={campaignId} readOnly={!me} onDone={async () => { const now = await load(); await refresh(); return now; }} />
      <h3>Mosse ({p.moves.length} su {p.stats.move_limit})</h3>
      <div className="cards">{p.moves.map((m) => <MoveCard key={m.id} m={m} />)}</div>
      <Matchups m={p.matchups} />
      <Traits stats={p.stats} />
      <div className="pk-columns">
        <section>
          <h3>Legame</h3>
          <dl className="pk-stats">
            <div><dt>Felicità</dt><dd><Scale value={p.happiness} /></dd></div>
            <div><dt>Lealtà</dt><dd><Scale value={p.loyalty} /></dd></div>
            <div><dt>Punti Allenamento</dt><dd>{p.training}</dd></div>
          </dl>
          <p className="muted">Felicità e Lealtà cambiano con ciò che fate insieme nella storia.</p>
        </section>
        <section>
          <h3>Strumento tenuto</h3>
          <p>{p.held ? <><strong>{p.held.name}.</strong> {p.held.effect ?? p.held.description}</> : <span className="muted">Nessuno.</span>}</p>
          {me && (holdable.length > 0 || p.held) && (
            <div className="row-actions">
              {holdable.length > 0 && (
                <select value="" onChange={(e) => change({ held: e.target.value })} aria-label="Dai uno strumento">
                  <option value="" disabled>Dai uno strumento…</option>
                  {holdable.map((i) => <option key={`${i.id}${i.pocket}`} value={i.id}>{i.name}</option>)}
                </select>
              )}
              {p.held && <button onClick={() => change({ held: null })}>Rimetti nella borsa</button>}
            </div>
          )}
        </section>
      </div>
      <section>
        <h3>Abilità speciali</h3>
        {p.abilities.length > 1 && <p className="muted">In lotta ne vale una sola: quella scelta qui.</p>}
        {p.abilities.map((a) => (p.abilities.length > 1 ? (
          <label key={a.id} className={`card pk-ability ${a.chosen ? "chosen" : ""}`}>
            <input type="radio" name="ability" checked={a.chosen} onChange={() => change({ ability: a.id })} />
            <span><strong>{a.name}.</strong> {a.effect}</span>
          </label>
        ) : <p key={a.name}><strong>{a.name}.</strong> {a.effect}</p>))}
        {!p.abilities.length && <p className="muted">Nessuna nei dati di gioco.</p>}
      </section>
      <section>
        <h3>La specie</h3>
        <p>{s.description}</p>
        <p className="muted">Stadio: {STAGES[s.stage]}{s.evolution_time && `. Evoluzione: tempo ${s.evolution_time}`}{s.evolution_how && `. ${s.evolution_how}`}</p>
        <div className="row-actions"><button onClick={() => openDex(s.id)}>Apri nel Pokédex</button></div>
      </section>
    </article>
  );
}

/** What hurts it and what does not: here and in the Pokédex. */
export function Matchups({ m }) {
  const list = (items) => <span className="pk-types">{items.map((x) => <span key={x.type} className="pk-versus"><TypeTag type={x.type} />{x.double && <b>doppia</b>}</span>)}</span>;
  return (
    <section>
      <h3>Contro i tipi</h3>
      <dl className="pk-stats wide">
        <div><dt>Debole a</dt><dd>{m.weak.length ? list(m.weak) : "Niente"}</dd></div>
        <div><dt>Resiste a</dt><dd>{m.resists.length ? list(m.resists) : "Niente"}</dd></div>
        {m.immune.length > 0 && <div><dt>Immune a</dt><dd>{list(m.immune.map((type) => ({ type })))}</dd></div>}
      </dl>
    </section>
  );
}
