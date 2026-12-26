import { useCallback, useEffect, useMemo, useState } from "react";

import { api } from "../../api.js";
import { go } from "../../router.js";
import { capital } from "./data.js";
import { Face } from "./faces.jsx";
import { PkImage } from "./parts.jsx";
import { RANKS, rankLabel } from "./settings.js";
import TrainerCreate from "./TrainerCreate.jsx";
import "./pokedex.css";
import "./team.css";
import "./story.css";

const BLANK = { title: "", intro: "", notes: "", script: "" };

/** A character as the players choose it. */
export function Premade({ c, campaignId, children }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="pk-premade">
      <div className="pk-who">
        <Face campaignId={campaignId} face={c.face} name={c.name} />
        <div><strong>{c.name}</strong><small className="muted">{c.idea} · Rango {rankLabel(c.rank)}</small></div>
      </div>
      {c.blurb && <p>{c.blurb}</p>}
      <ul className="pk-premade-team">{c.team.map((m, i) => <li key={i}><PkImage campaignId={campaignId} sha={m.portrait} alt="" type={m.types[0]} /><small>{m.name}</small></li>)}</ul>
      {c.background && <button className="link-btn" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Chiudi la storia" : "La sua storia"}</button>}
      {open && <p>{c.background}</p>}
      {children}
    </li>
  );
}

/**
 * Admin: the adventures of a game and the characters ready to be played (docs/PIANO_POKEROLE.md, chapter 18).
 * Prepared here, or loaded from a file with the program `pokerole campagna`; a match then says which one it plays.
 */
export default function Adventures({ campaignId, isAdmin, fail }) {
  const pk = useMemo(() => api.pokerole(campaignId), [campaignId]);
  const [all, setAll] = useState(null);
  const [editing, setEditing] = useState(null);
  const [creating, setCreating] = useState(null);
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => pk.adventures().then(setAll, fail), [pk, fail]);
  useEffect(() => {
    if (isAdmin) load();
  }, [isAdmin, load]);
  const act = async (f, text) => {
    setBusy(true);
    try {
      const r = await f();
      setSaid(r?.warnings?.length ? `${text} Fuori dalle regole di creazione: ${r.warnings.join("; ")}.` : text);
      await load();
      return true;
    } catch (err) {
      fail(err);
      return false;
    } finally {
      setBusy(false);
    }
  };
  if (!isAdmin) return <div className="panel"><p>Questa pagina è solo per l&apos;admin: contiene i segreti delle avventure.</p></div>;
  if (!all) return <div className="panel"><p className="muted">Carico…</p></div>;

  if (creating) {
    const table = {
      creation: pk.premadeCreation, starter: (id) => pk.premadeStarter(id, creating.rank),
      create: async ({ trainer, pokemon, purchases }, face) => pk.savePremade(null, {
        adventure: creating.adventure, blurb: "", face,
        trainer: { ...trainer, rank: creating.rank }, team: [{ ...pokemon, rank: creating.rank }], bag: purchases,
      }),
    };
    return (
      <div className="panel">
        <TrainerCreate matchId={`premade-${campaignId}`} campaignId={campaignId} settings={{ starting_rank: creating.rank }} table={table} fail={fail} premade
          onCreated={(r) => { setCreating(null); setSaid(r.warnings.length ? `Personaggio salvato. Fuori dalle regole di creazione: ${r.warnings.join("; ")}.` : "Personaggio salvato."); load(); }} onLeave={() => setCreating(null)} />
      </div>
    );
  }

  const group = (id) => all.premades.filter((p) => p.adventure === id);
  const edit = (a) => pk.adventure(a.id).then(({ id, ...x }) => setEditing({ id, ...x }), fail);
  return (
    <div className="content-page">
      <div className="panel-head padded">
        <div>
          <h2>Avventure e personaggi</h2>
          <p>Prepara qui una campagna e i personaggi pronti da giocare. Poi, nella partita, scegli quale avventura si gioca. I giocatori vedono il titolo, la presentazione e i personaggi; copione e indicazioni restano a te e al Master.</p>
        </div>
        <div className="head-actions"><button onClick={() => go(`/campaign/${campaignId}`)}>Torna al gioco</button></div>
      </div>
      <div className="panel pk-adventures">
        {said && <p className="pk-note" role="status">{said}</p>}
        {editing ? (
          <AdventureForm key={editing.id ?? "new"} a={editing} busy={busy} onClose={() => setEditing(null)} onSave={(x) => act(() => pk.saveAdventure(editing.id ?? null, x), "Avventura salvata.").then((ok) => ok && setEditing(null))} />
        ) : <div className="row-actions"><button className="primary" onClick={() => setEditing(BLANK)}>Nuova avventura</button></div>}
        {all.adventures.map((a) => (
          <section key={a.id} className="card pk-adventure">
            <h3>{a.title}</h3>
            {a.intro && <p>{a.intro}</p>}
            <p className="muted">{a.script ? `Copione di ${a.script.toLocaleString("it")} caratteri${a.sections > 1 ? `, in ${a.sections} sezioni` : ""}` : "Senza copione: lo scenario lo scrive il Master"}{a.notes ? ", con indicazioni" : ""}. {people(group(a.id).length)}</p>
            <div className="row-actions">
              <button disabled={busy} onClick={() => edit(a)}>Modifica</button>
              <button className="danger-text" disabled={busy} onClick={() => window.confirm(`Cancello «${a.title}» con il suo copione? Non si può annullare. I suoi personaggi restano, liberi per ogni partita.`) && act(() => pk.dropAdventure(a.id), "Avventura cancellata.")}>Cancella</button>
            </div>
            <Cast list={group(a.id)} {...{ campaignId, pk, act, busy }} adventures={all.adventures} onNew={(rank) => setCreating({ adventure: a.id, rank })} />
          </section>
        ))}
        <section className="card pk-adventure">
          <h3>Personaggi per ogni partita</h3>
          <Cast list={group(null)} {...{ campaignId, pk, act, busy }} adventures={all.adventures} onNew={(rank) => setCreating({ adventure: null, rank })} />
        </section>
      </div>
    </div>
  );
}
/** Characters of a script (adventures.ts, SCRIPT_MAX). */
const SCRIPT_MAX = 1_000_000;
const people = (n) => (n === 0 ? "Nessun personaggio pronto." : n === 1 ? "1 personaggio pronto." : `${n} personaggi pronti.`);

function AdventureForm({ a, busy, onSave, onClose }) {
  const [x, setX] = useState({ title: a.title, intro: a.intro, notes: a.notes, script: a.script });
  const field = (k) => ({ value: x[k], onChange: (e) => setX({ ...x, [k]: e.target.value }) });
  const long = x.script.length > SCRIPT_MAX;
  const read = async (file) => file && setX({ ...x, script: await file.text(), title: x.title || file.name.replace(/\.[^.]+$/, "") });
  return (
    <form className="pk-ask" onSubmit={(e) => { e.preventDefault(); onSave(x); }}>
      <h3>{a.id ? "Modifica l'avventura" : "Nuova avventura"}</h3>
      <label className="pk-field"><span>Titolo</span><input required maxLength={120} {...field("title")} /></label>
      <label className="pk-field"><span>Presentazione, per i giocatori</span><textarea rows={3} maxLength={2000} {...field("intro")} placeholder="Dove si va, che aria tira. Niente segreti: la leggono prima di scegliere il personaggio." /></label>
      <label className="pk-field"><span>Indicazioni per il Master</span><textarea rows={3} maxLength={3000} {...field("notes")} placeholder="Tono, ritmo, che cosa evitare." /></label>
      <label className="pk-field"><span>Copione dell&apos;avventura</span><textarea rows={12} {...field("script")} placeholder="Incolla il testo, o scegli un file qui sotto. Il Master lo segue, con i suoi nomi e i suoi segreti." /><small className={long ? "danger-text" : ""}>{x.script.length.toLocaleString("it")} caratteri su {SCRIPT_MAX.toLocaleString("it")}{long ? ". È troppo lungo: dividilo in due avventure, così non si perde niente." : ". Resta intero. Se ha titoli (# Capitolo), il Master ritrova più facilmente persone e luoghi."}</small></label>
      <label className="pk-field"><span>Oppure da un file di testo (.txt, .md)</span><input type="file" accept=".txt,.md,text/plain" onChange={(e) => read(e.target.files[0])} /></label>
      <div className="row-actions"><button className="primary" disabled={busy || long || !x.title.trim()}>Salva</button><button type="button" onClick={onClose}>Annulla</button></div>
    </form>
  );
}

function Cast({ list, campaignId, pk, act, busy, adventures, onNew }) {
  const [rank, setRank] = useState("principiante");
  return (
    <>
      <ul className="pk-premades">{list.map((c) => <Premade key={c.id} c={c} campaignId={campaignId}><Manage c={c} {...{ pk, act, busy, adventures }} /></Premade>)}</ul>
      <div className="row-actions">
        <label className="pk-field"><span>Rango di partenza</span><select value={rank} onChange={(e) => setRank(e.target.value)}>{RANKS.map((r) => <option key={r} value={r}>{rankLabel(r)}</option>)}</select></label>
        <button onClick={() => onNew(rank)}>Crea un personaggio pronto</button>
      </div>
    </>
  );
}

function Manage({ c, pk, act, busy, adventures }) {
  const [blurb, setBlurb] = useState(c.blurb);
  const [species, setSpecies] = useState("");
  const [rank, setRank] = useState("iniziale");
  const change = (patch, text) => act(async () => { const { id, warnings: _, ...whole } = await pk.premade(c.id); return pk.savePremade(id, { ...whole, ...patch }); }, text);
  return (
    <details className="pk-log">
      <summary>Modifica</summary>
      {c.warnings.length > 0 && <p className="muted">Fuori dalle regole di creazione: {c.warnings.join("; ")}.</p>}
      <label className="pk-field"><span>Presentazione in una riga</span><input maxLength={400} value={blurb} onChange={(e) => setBlurb(e.target.value)} /></label>
      <label className="pk-field"><span>Avventura</span>
        <select value={c.adventure ?? ""} disabled={busy} onChange={(e) => change({ adventure: e.target.value || null }, `${c.name} spostato.`)}><option value="">Ogni partita</option>{adventures.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}</select>
      </label>
      <div className="pk-pair">
        <label className="pk-field"><span>Aggiungi un Pokémon</span><input value={species} onChange={(e) => setSpecies(e.target.value)} placeholder="Nome della specie" /></label>
        <label className="pk-field"><span>Rango</span><select value={rank} onChange={(e) => setRank(e.target.value)}>{RANKS.map((r) => <option key={r} value={r}>{rankLabel(r)}</option>)}</select></label>
      </div>
      <div className="row-actions">
        <button disabled={busy || blurb === c.blurb} onClick={() => change({ blurb }, "Presentazione salvata.")}>Salva la presentazione</button>
        <button disabled={busy || !species.trim() || c.team.length > 5} onClick={() => act(() => pk.growPremade(c.id, { species, rank }), `${capital(species)} è nella squadra di ${c.name}.`).then((ok) => ok && setSpecies(""))}>Aggiungi alla squadra</button>
        <button className="danger-text" disabled={busy} onClick={() => window.confirm(`Cancello ${c.name}? Non si può annullare. Chi lo sta già giocando lo tiene.`) && act(() => pk.dropPremade(c.id), `${c.name} non c'è più.`)}>Cancella</button>
      </div>
    </details>
  );
}
