import { useCallback, useEffect, useMemo, useState } from "react";

import { api } from "../../api.js";
import { go } from "../../router.js";
import { ATTRIBUTES, capital, movesByRank, search, STAGES, TYPES } from "./data.js";
import EntryForm from "./EntryForm.jsx";
import { Dots, MoveIcons, PkImage, TypeTag } from "./parts.jsx";
import { rankLabel, RANKS } from "./settings.js";
import "./pokedex.css";

const TABS = [["species", "Pokémon"], ["moves", "Mosse"], ["abilities", "Abilità"], ["items", "Strumenti"]];
const STEP = 60;

/** Phase 2: the admin looks through the imported data, settles the doubts and corrects what is wrong. */
export default function PokedexAdmin({ campaignId, isAdmin, fail }) {
  const pk = useMemo(() => api.pokerole(campaignId), [campaignId]);
  const [overview, setOverview] = useState(null);
  const [lists, setLists] = useState(null);
  const [tab, setTab] = useState("species");
  const [open, setOpen] = useState(null);

  const load = useCallback(async () => {
    try {
      const [o, ...ls] = await Promise.all([pk.overview(), ...TABS.map(([k]) => pk.list(k))]);
      setOverview(o);
      setLists(Object.fromEntries(TABS.map(([k], i) => [k, ls[i].entries])));
    } catch (err) {
      fail(err);
    }
  }, [pk, fail]);
  useEffect(() => {
    if (isAdmin) load();
  }, [isAdmin, load]);

  if (!isAdmin) return <div className="panel"><p>Questa pagina è solo per l'admin: qui si vedono anche i Pokémon che i giocatori non hanno ancora incontrato.</p></div>;
  if (!overview || !lists) return <div className="panel"><p className="muted">Carico i dati…</p></div>;

  const left = overview.doubts.filter((d) => !d.settled_at).length;
  const settle = (d) => pk.settle(d.id, !d.settled_at).then(() => pk.overview()).then(setOverview, fail);
  const show = (kind, id) => {
    setTab(kind);
    setOpen({ kind, id });
  };

  return (
    <div className="content-page">
      <div className="panel-head padded">
        <div>
          <h2>Dati di gioco</h2>
          <p>
            {overview.counts.species
              ? <>{overview.images.n.toLocaleString("it")} immagini. Voci corrette da te: {overview.edited}. I giocatori non vedono questa pagina.</>
              : <>Ancora vuoto. I dati si caricano dal computer con il programma <code>pokerole</code> (tools/ingest/README.md).</>}
          </p>
        </div>
        <div className="head-actions"><button onClick={() => go(`/campaign/${campaignId}`)}>Torna al gioco</button></div>
      </div>
      <div className="tabs" role="tablist">
        {TABS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "active" : ""} onClick={() => { setTab(k); setOpen(null); }}>{label} ({overview.counts[k]})</button>
        ))}
        <button role="tab" aria-selected={tab === "doubts"} className={tab === "doubts" ? "active" : ""} onClick={() => { setTab("doubts"); setOpen(null); }}>Dubbi ({left})</button>
      </div>
      <div className="panel">
      {tab === "doubts" && <Doubts doubts={overview.doubts} settle={settle} />}
      {TABS.map(([k]) => (
        // Kept while an entry is open, so that going back finds the same search.
        <div key={k} hidden={tab !== k || !!open}><List kind={k} entries={lists[k]} campaignId={campaignId} show={show} /></div>
      ))}
      {open && tab === open.kind && (
        <Entry key={`${open.kind}/${open.id}`} pk={pk} {...open} lists={lists} campaignId={campaignId} fail={fail} show={show} onClose={() => setOpen(null)} onSaved={load} />
      )}
      </div>
    </div>
  );
}

function Doubts({ doubts, settle }) {
  if (!doubts.length) return <p className="muted">Nessun dubbio: tutto quello che è stato letto torna con i controlli.</p>;
  return (
    <div className="cards">
      {doubts.map((d) => (
        <div key={d.id} className={`card ${d.settled_at ? "disabled" : ""}`}>
          <div className="card-title"><strong>{d.who}</strong><span className="tag">p. {d.page}</span></div>
          <p>{capital(d.text)}</p>
          <button onClick={() => settle(d)}>{d.settled_at ? "Riapri" : "Risolto"}</button>
        </div>
      ))}
    </div>
  );
}

function List({ kind, entries, campaignId, show }) {
  const [query, setQuery] = useState("");
  const [type, setType] = useState("");
  const [region, setRegion] = useState("");
  const [edited, setEdited] = useState(false);
  const [shown, setShown] = useState(STEP);
  const regions = useMemo(() => [...new Set(entries.map((e) => e.region).filter(Boolean))], [entries]);
  const found = useMemo(
    () => search(entries, query, { [kind === "species" ? "types" : "type"]: type, region, edited }),
    [entries, query, type, region, edited, kind],
  );
  useEffect(() => setShown(STEP), [found]);
  return (
    <>
      <div className="pk-filters">
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={kind === "species" ? "Nome o numero" : "Nome"} aria-label="Cerca" />
        {(kind === "species" || kind === "moves") && (
          <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Tipo">
            <option value="">Tutti i tipi</option>
            {TYPES.map((t) => <option key={t} value={t}>{capital(t)}</option>)}
          </select>
        )}
        {regions.length > 1 && (
          <select value={region} onChange={(e) => setRegion(e.target.value)} aria-label="Regione">
            <option value="">Tutte le regioni</option>
            {regions.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        )}
        <label className="pk-check"><input type="checkbox" checked={edited} onChange={(e) => setEdited(e.target.checked)} /> Solo corretti</label>
        <span className="muted">{found.length === 1 ? "1 voce" : `${found.length} voci`}</span>
      </div>
      <div className={kind === "species" ? "pk-grid" : "pk-rows"}>
        {found.slice(0, shown).map((e) => (
          <button key={e.id} className="card card-btn" onClick={() => show(kind, e.id)}>
            {kind === "species" && <PkImage campaignId={campaignId} sha={e.portrait} alt="" type={e.types[0]} />}
            <span className="pk-name">
              <strong>{e.name}</strong>
              <small className="muted">{subtitle(kind, e)}{e.edited && " · corretto"}</small>
            </span>
            <span className="pk-types">{(e.types ?? (e.type ? [e.type] : [])).map((t) => <TypeTag key={t} type={t} />)}</span>
          </button>
        ))}
      </div>
      {found.length > shown && <button onClick={() => setShown(shown + STEP)}>Mostra altri {Math.min(STEP, found.length - shown)}</button>}
      {!found.length && <p className="muted">Nessuna voce con questi filtri.</p>}
    </>
  );
}

function subtitle(kind, e) {
  if (kind === "species") return [e.num && `#${String(e.num).padStart(3, "0")}`, rankLabel(e.rank)].filter(Boolean).join(" · ");
  if (kind === "moves") return `${capital(e.category)}${e.power === "-" ? "" : ` · Potenza ${e.power}`}`;
  if (kind === "abilities") return e.exclusive ? "Esclusiva" : "Comune";
  return [e.held && "Strumento tenuto", e.price !== null && `${e.price} ₽`, e.rarity].filter(Boolean).join(" · ") || "Non in vendita";
}

function Entry({ pk, kind, id, lists, campaignId, fail, show, onClose, onSaved }) {
  const [data, setData] = useState(null);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    pk.entry(kind, id).then(setData, fail);
  }, [pk, kind, id, fail]);
  if (!data) return <p className="muted">Carico…</p>;
  const e = data.entry;
  const save = async (patch) => {
    try {
      setData(await pk.edit(kind, id, patch));
      setEditing(false);
      await onSaved();
    } catch (err) {
      fail(err);
    }
  };
  return (
    <article className="pk-entry">
      <div className="row-actions">
        <button onClick={onClose}>← Elenco</button>
        {!editing && <button onClick={() => setEditing(true)}>Correggi</button>}
        {data.original && !editing && (
          <button onClick={() => window.confirm("Tolgo tutte le tue correzioni e torno a quanto letto dal manuale?") && save(null)}>Togli le correzioni</button>
        )}
        <span className="tag">{e.page ? `p. ${e.page} del manuale` : "Aggiunta, non è nel manuale"}</span>
      </div>
      {editing
        ? <EntryForm kind={kind} entry={e} lists={lists} onSave={save} onCancel={() => setEditing(false)} />
        : kind === "species" ? <Species e={e} lists={lists} campaignId={campaignId} show={show} /> : <Plain kind={kind} e={e} keywords={data.keywords} campaignId={campaignId} />}
      {data.original && !editing && <p className="muted">Campi corretti da te: {Object.keys(data.original).join(", ")}.</p>}
    </article>
  );
}

function Species({ e, lists, campaignId, show }) {
  const moves = useMemo(() => new Map(lists.moves.map((m) => [m.id, m])), [lists.moves]);
  const abilities = useMemo(() => new Map(lists.abilities.map((a) => [a.id, a])), [lists.abilities]);
  const family = lists.species.filter((s) => s.id !== e.id && e.family.includes(s.num));
  return (
    <>
      <div className="pk-head">
        <PkImage campaignId={campaignId} sha={e.portrait} alt={e.full_name} type={e.types[0]} className="big" />
        <div>
          <h2>{e.full_name} {e.num && <small className="muted">#{String(e.num).padStart(3, "0")}</small>}</h2>
          <div className="pk-types">{e.types.map((t) => <TypeTag key={t} type={t} />)}</div>
          <p className="muted">{[e.category, e.region, e.height_m && `${e.height_m.toLocaleString("it")} m`, e.weight_kg && `${e.weight_kg.toLocaleString("it")} kg`].filter(Boolean).join(" · ")}</p>
          <p>{e.description}</p>
        </div>
      </div>
      <div className="pk-columns">
        <section>
          <h3>Attributi</h3>
          <dl className="pk-stats">
            {ATTRIBUTES.map(([k, label]) => <div key={k}><dt>{label}</dt><dd><Dots value={e.attributes[k][0]} limit={e.attributes[k][1]} /> {e.attributes[k][0]}/{e.attributes[k][1]}</dd></div>)}
            <div><dt>PS base</dt><dd>{e.hp}</dd></div>
            <div><dt>Rango suggerito</dt><dd>{rankLabel(e.rank)}</dd></div>
          </dl>
        </section>
        <section>
          <h3>Abilità</h3>
          <div className="chips">
            {e.abilities.map((a) => <button key={a} className="chip" onClick={() => show("abilities", a)}>{abilities.get(a)?.name ?? a}</button>)}
            {!e.abilities.length && <span className="muted">Nessuna nel manuale.</span>}
          </div>
          <h3>Evoluzione</h3>
          <p>{STAGES[e.stage]}{e.evolution_time && `, tempo ${e.evolution_time}`}{e.evolution_how && `. ${e.evolution_how}`}</p>
          <div className="chips">{family.map((s) => <button key={s.id} className="chip" onClick={() => show("species", s.id)}>{s.name}</button>)}</div>
        </section>
      </div>
      <h3>Mosse ({e.moves.length})</h3>
      {e.any_move && <p>Può imparare qualsiasi mossa.</p>}
      {movesByRank(e.moves, RANKS).map(([rank, ids]) => (
        <div key={rank} className="pk-rank">
          <h4>{rankLabel(rank)}</h4>
          <div className="pk-moves">
            {ids.map((m, i) => (
              <button key={`${m}${i}`} onClick={() => show("moves", m)}><TypeTag type={moves.get(m)?.type} /> {moves.get(m)?.name ?? m}</button>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}

function Plain({ kind, e, keywords, campaignId }) {
  const rows = kind === "moves"
    ? [["Categoria", capital(e.category)], ["Potenza", e.power], ["Precisione", e.accuracy.text], ["Danno", e.damage]]
    : kind === "items" ? [["Effetto", e.effect], ["Prezzo", e.price === null ? null : `${e.price} ₽`], ["Rarità", e.rarity]] : [];
  return (
    <>
      <h2>{e.name}</h2>
      {e.type && <div className="pk-types"><TypeTag type={e.type} /></div>}
      <dl className="pk-stats">{rows.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <MoveIcons list={keywords} campaignId={campaignId} />
      {kind !== "items" && <p>{e.effect}</p>}
      <p className="muted">{e.flavour ?? e.description}</p>
    </>
  );
}
