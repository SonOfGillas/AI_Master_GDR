import { useMemo, useState } from "react";

import { capital, money, search, TYPES } from "./data.js";
import { GAPS, growBadges } from "./growth.js";
import { TrainerGrowth } from "./Growth.jsx";
import { AGES, label, NATURES, POCKET_HINTS, POCKETS } from "./labels.js";
import { Face, FacePicker } from "./faces.jsx";
import { HpBar, PkImage, Scale, TypeTag } from "./parts.jsx";
import { rankLabel } from "./settings.js";

const TEAM_SIZE = 6;

/** A Pokémon as seen at a glance: picture, name, types, HP, state. */
export function PokemonCard({ p, campaignId, onOpen, children }) {
  const inside = (
    <>
      <PkImage campaignId={campaignId} sha={p.portrait} alt="" type={p.types[0]} />
      <span className="pk-name"><strong>{p.name}</strong><small className="muted">{p.name !== p.species && `${p.species} · `}{rankLabel(p.rank)}</small></span>
      <span className="pk-types">{p.types.map((t) => <TypeTag key={t} type={t} />)}</span>
      <HpBar hp={p.hp} />
      {p.will && <small className="muted">Volontà {p.will.now}/{p.will.max}</small>}
      {p.ribbons?.length > 0 && <small className="good-text">Fiocchi: {p.ribbons.join(", ")}</small>}
      {p.status.length > 0 && <small className="warn-text">{p.status.map(capital).join(", ")}</small>}
      {p.held && <small className="muted">Tiene: {p.held}</small>}
      {(growBadges(p).length > 0 || p.gap > 0) && <span className="pk-news-tags">{growBadges(p).map((x) => <span key={x}>{x}</span>)}{p.gap > 0 && <span className="warn">{GAPS[p.gap]}</span>}</span>}
    </>
  );
  return (
    <div className={`pk-slot ${p.hp.now <= 0 ? "out" : ""}`}>
      {onOpen ? <button className="card card-btn" onClick={() => onOpen(p.id)}>{inside}</button> : <div className="card">{inside}</div>}
      {children}
    </div>
  );
}

export function Team({ me, campaignId, open, run, out }) {
  const [query, setQuery] = useState("");
  const [type, setType] = useState("");
  const found = useMemo(() => search(me.box, query, { types: type }), [me.box, query, type]);
  const place = (id, body) => run((t) => t.change(id, body));
  const full = me.team.length >= TEAM_SIZE;
  return (
    <>
      <h3>In squadra ({me.team.length} su {TEAM_SIZE})</h3>
      <div className="pk-grid team">
        {me.team.map((p, i) => (
          <PokemonCard key={p.id} p={p} campaignId={campaignId} onOpen={open}>
            {out && <p className="pk-inout"><i className={`pk-dot ${out.includes(p.id) ? "open" : p.hp.now <= 0 ? "down" : ""}`} aria-hidden="true" />{out.includes(p.id) ? "Fuori dalla Ball" : "Nella Ball"}</p>}
            {me.team.length > 1 && (
              <div className="pk-slot-actions">
                <button onClick={() => place(p.id, { place: "team", index: i - 1 })} disabled={i === 0} aria-label={`Sposta ${p.name} prima`}>←</button>
                <button onClick={() => place(p.id, { place: "box" })} aria-label={`Metti ${p.name} nel Box`}>Box</button>
                <button onClick={() => place(p.id, { place: "team", index: i + 1 })} disabled={i === me.team.length - 1} aria-label={`Sposta ${p.name} dopo`}>→</button>
              </div>
            )}
          </PokemonCard>
        ))}
        {Array.from({ length: Math.max(0, TEAM_SIZE - me.team.length) }, (_, i) => <div key={i} className="pk-slot empty"><span className="muted">Posto libero</span></div>)}
      </div>
      {out && <p className="muted">Per farli uscire o richiamarli usa i pulsanti nella Storia, sotto il racconto.</p>}
      <h3>Box ({me.box.length})</h3>
      {me.box.length === 0 && <p className="muted">Vuoto. Qui vanno i Pokémon che non entrano in squadra.</p>}
      {me.box.length > 6 && (
        <div className="pk-filters">
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Nome o numero" aria-label="Cerca nel Box" />
          <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Tipo">
            <option value="">Tutti i tipi</option>
            {TYPES.map((t) => <option key={t} value={t}>{capital(t)}</option>)}
          </select>
        </div>
      )}
      <div className="pk-grid">
        {found.map((p) => (
          <PokemonCard key={p.id} p={p} campaignId={campaignId} onOpen={open}>
            {p.pension ? <p className="pk-inout">Alla Pensione: si riprende da un Centro Pokémon</p> : <div className="pk-slot-actions"><button onClick={() => place(p.id, { place: "team" })} disabled={full} title={full ? "La squadra è piena" : undefined}>In squadra</button></div>}
          </PokemonCard>
        ))}
      </div>
      {me.box.length > 0 && !found.length && <p className="muted">Nessun Pokémon con questi filtri.</p>}
      {me.box.length > 0 && full && <p className="muted">La squadra è piena: prima metti un Pokémon nel Box.</p>}
    </>
  );
}

/** As many as the League asks for (league.ts). */
const MEDALS = 8;

export function TrainerSheet({ me, table, run, refresh, started, campaignId }) {
  const [picking, setPicking] = useState(false);
  const s = me.stats;
  const again = () => {
    if (window.confirm(`Cancello ${me.name}, i suoi Pokémon e la borsa, e ricominci la creazione da capo?`)) run((t) => t.startOver());
  };
  return (
    <article className="pk-entry">
      <div className="pk-who">
        <button type="button" className="pk-face-btn" aria-expanded={picking} onClick={() => setPicking(!picking)}><Face campaignId={campaignId} face={me.face} name={me.name} className="big" /><small>{picking ? "Chiudi" : "Cambia aspetto"}</small></button>
        <div>
        <h2>{me.name}</h2>
        <p className="muted">{me.idea} · {AGES[me.age]} · Rango {rankLabel(me.rank)} · {money(me.money)}</p>
        {me.goals_done.length >= Math.max(3, me.goals.filter((g) => !(me.story_goals ?? []).includes(g)).length) && me.rank !== "campione" && <span className="pk-news-tags"><span>Hai raggiunto i traguardi che servono: puoi salire di rango, qui sotto</span></span>}
        </div>
      </div>
      {picking && <FacePicker campaignId={campaignId} value={me.face?.key ?? null} name={me.name} onChange={(key) => run((t) => t.setFace(key))} />}
      <HpBar hp={me.hp} />
      <dl className="pk-facts">
        <div><dt>Volontà</dt><dd>{me.will.now}/{me.will.max}</dd></div>
        <div><dt>Iniziativa</dt><dd>1 dado + {s.initiative}</dd></div>
        <div><dt>Difesa</dt><dd>{s.defense}</dd></div>
        <div><dt>Difesa Speciale</dt><dd>{s.special_defense}</dd></div>
        <div><dt>Schivata</dt><dd>{s.evasion} dadi</dd></div>
      </dl>
      <p><strong>{capital(me.nature)}.</strong> {NATURES[me.nature]}.</p>
      {me.background && <p>{me.background}</p>}
      <Traits stats={s} />
      <section>
        <h3>Traguardi</h3>
        {me.goals.length === 0 && <p className="muted">Nessun traguardo scritto.</p>}
        {me.goals.map((g, i) => (
          <label key={i} className="pk-check goal">
            <input type="checkbox" checked={me.goals_done.includes(i)} onChange={(e) => run((t) => t.goal(i, e.target.checked))} />
            <span>{g}{me.story_goals?.includes(g) && <small className="muted"> · dalla storia</small>}</span>
          </label>
        ))}
        <TrainerGrowth me={me} table={table} run={run} refresh={refresh} />
      </section>
      <section>
        <h3>Medaglie</h3>
        <ul className="pk-medals">{Array.from({ length: Math.max(MEDALS, me.badges.length) }, (_, i) => <li key={i} className={me.badges[i] ? "won" : ""}><i aria-hidden="true" />{me.badges[i] ?? "Da vincere"}</li>)}</ul>
        <p className="muted">Una medaglia si vince battendo un capopalestra. Prima di sfidarlo si passa la prova del posto, o un suo allievo. Con {MEDALS} medaglie si entra al Torneo della Lega.</p>
        {me.gear?.length > 0 && <p>Addosso, per oggi: {me.gear.join(" · ")}.</p>}
      </section>
      {!started && <button className="danger-text" onClick={again}>Ricomincia la creazione da capo</button>}
    </article>
  );
}

/** Attributes, social attributes and skills: the same for people and Pokémon. */
export function Traits({ stats }) {
  const rows = (values, limit) => Object.entries(values).map(([k, v]) => <div key={k}><dt>{label(k)}</dt><dd><Scale value={v} max={limit?.[k] ?? 5} /></dd></div>);
  const known = Object.entries(stats.skills).filter(([, v]) => v > 0);
  return (
    <div className="pk-columns">
      <section><h3>Attributi</h3><dl className="pk-stats">{rows(stats.attributes, stats.limits)}</dl></section>
      <section><h3>Attributi sociali</h3><dl className="pk-stats">{rows(stats.social)}</dl></section>
      <section><h3>Abilità</h3>{known.length ? <dl className="pk-stats">{rows(Object.fromEntries(known))}</dl> : <p className="muted">Nessun punto speso.</p>}</section>
    </div>
  );
}

/** A medicine given between one scene and the next: no roll, and no more doses than needed. */
function Treat({ i, team, run }) {
  const [to, setTo] = useState(team[0]?.id ?? "");
  if (!team.length) return null;
  return (
    <span className="pk-goods">
      {team.length > 1 && <select value={to} onChange={(e) => setTo(e.target.value)} aria-label={`A chi dare ${i.name}`}>{team.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.hp.now}/{p.hp.max})</option>)}</select>}
      <button onClick={() => run(async (t) => { await t.storyDo({ do: "treat", item: i.id, pokemon: to }); return t.view(); })}>Usa</button>
    </span>
  );
}

export function Bag({ me, run }) {
  const move = (i, to) => run((t) => t.moveItem({ item: i.id, from: i.pocket, to, qty: 1 }));
  return (
    <>
      <p>Hai <strong>{money(me.money)}</strong>.</p>
      <section className="pk-pocket">
        <h3>Oggetti di trama <small className="muted">Cose della storia: si trovano e si usano raccontandolo al Master</small></h3>
        {!me.keepsakes?.length && <p className="muted">Ancora nessuno. Scrivi al Master che cosa raccogli o chiedi.</p>}
        <div className="pk-rows">{me.keepsakes?.map((k) => <div key={k.name} className="card pk-item"><span className="pk-name"><strong>{k.name}</strong>{k.what && <small>{k.what}</small>}</span></div>)}</div>
      </section>
      {Object.entries(POCKETS).map(([k, name]) => {
        const items = me.bag.filter((i) => i.pocket === k);
        return (
          <section key={k} className="pk-pocket">
            <h3>{name} <small className="muted">{POCKET_HINTS[k]}</small></h3>
            {!items.length && <p className="muted">Vuota.</p>}
            <div className="pk-rows">
              {items.map((i) => (
                <div key={i.id} className="card pk-item">
                  <span className="pk-name"><strong>{i.name} ×{i.qty}</strong><small className="muted">{i.doses !== null ? `Restano ${i.doses} dosi` : i.effect}</small><small>{i.description}</small></span>
                  {i.heals && <Treat i={i} team={me.team} run={run} />}
                  {i.movable && <button onClick={() => move(i, k === "grande" ? "piccola" : "grande")}>{k === "grande" ? "Nella piccola" : "Nella grande"}</button>}
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </>
  );
}

export function Companions({ trainers, campaignId, open }) {
  if (!trainers.length) return <p className="muted">Nessun altro allenatore, per ora.</p>;
  return trainers.map((t) => (
    <section key={t.id} className="pk-companion">
      <div className="pk-who">
        <Face campaignId={campaignId} face={t.face} name={t.name} />
        <div>
          <h3>{t.name}</h3>
          <p className="muted">{[t.player && `Gioca ${t.player}`, t.idea, `Rango ${rankLabel(t.rank)}`].filter(Boolean).join(" · ")}</p>
        </div>
      </div>
      <HpBar hp={t.hp} />
      <div className="pk-grid">{t.team.map((p) => <PokemonCard key={p.id} p={p} campaignId={campaignId} onOpen={open} />)}</div>
    </section>
  ));
}

export function Dex({ entries, campaignId, open }) {
  const [query, setQuery] = useState("");
  const [type, setType] = useState("");
  const caught = entries.filter((e) => e.caught).length;
  const found = useMemo(() => search(entries, query, { types: type }), [entries, query, type]);
  return (
    <>
      <p className="muted">Le specie incontrate dal gruppo: {entries.length} viste, {caught} avute. Quelle mai viste non compaiono.</p>
      {entries.length > 12 && (
        <div className="pk-filters">
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Nome o numero" aria-label="Cerca nel Pokédex" />
          <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Tipo">
            <option value="">Tutti i tipi</option>
            {TYPES.map((t) => <option key={t} value={t}>{capital(t)}</option>)}
          </select>
        </div>
      )}
      {entries.length > 0 && !found.length && <p className="muted">Nessuna specie con questi filtri.</p>}
      <div className="pk-grid">
        {found.map((e) => (
          <button key={e.id} className={`card card-btn ${e.caught ? "" : "pk-only-seen"}`} onClick={() => open(e.id)}>
            <PkImage campaignId={campaignId} sha={e.portrait} alt="" type={e.types[0]} />
            <span className="pk-name"><strong>{e.name}</strong><small className="muted">{e.num && `#${String(e.num).padStart(3, "0")} · `}{e.caught ? "Avuto" : "Visto"}</small></span>
            <span className="pk-types">{e.types.map((t) => <TypeTag key={t} type={t} />)}</span>
          </button>
        ))}
      </div>
    </>
  );
}
