import { useEffect, useMemo, useState } from "react";

import { api } from "../../api.js";
import AdminFix from "./AdminFix.jsx";
import { search } from "./data.js";
import { RANKS, rankLabel } from "./settings.js";

/** Admin: until the story gives things by itself, Pokémon, items and money come from here. */
export default function AdminGifts({ matchId, campaignId, trainers, fail, onDone }) {
  const [lists, setLists] = useState(null);
  const [to, setTo] = useState("");
  const [kind, setKind] = useState("pokemon");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState(null);
  const [rank, setRank] = useState("principiante");
  const [amount, setAmount] = useState(1);
  const [said, setSaid] = useState("");
  const [fixing, setFixing] = useState(false);
  const table = useMemo(() => api.pkTable(matchId, true), [matchId]);
  useEffect(() => {
    const pk = api.pokerole(campaignId);
    Promise.all([pk.list("species"), pk.list("items")]).then(([s, i]) => setLists({ pokemon: s.entries, item: i.entries }), fail);
  }, [campaignId, fail]);
  if (!trainers.length) return <p className="muted">Nessun allenatore ancora: i giocatori li creano entrando nella partita.</p>;
  if (!lists) return <p className="muted">Carico…</p>;

  const trainer = trainers.find((t) => t.id === to) ?? trainers[0];
  const act = async (fn, text) => {
    try {
      await fn();
      setSaid(text);
      onDone();
      return true;
    } catch (err) {
      fail(err);
      return false;
    }
  };
  const n = Number(amount) || 0;
  const give = () => {
    if (kind === "money") return act(() => table.give(trainer.id, { money: n }), `Fatto: ${n} ₽ a ${trainer.name}.`);
    const gift = kind === "pokemon" ? { pokemon: { species: picked.id, rank } } : { item: { id: picked.id, qty: n } };
    return act(() => table.give(trainer.id, gift), n < 0 && kind === "item" ? `Fatto: ${picked.name} tolto a ${trainer.name}.` : `Fatto: ${picked.name} a ${trainer.name}.`);
  };
  const remove = () => {
    if (window.confirm(`Cancello ${trainer.name}, tutti i suoi Pokémon e la borsa? Non si può annullare.`)) act(() => table.remove(trainer.id), `${trainer.name} non c'è più.`);
  };
  const found = kind !== "money" && query.trim() ? search(lists[kind], query).slice(0, 12) : [];
  return (
    <div className="pk-form">
      <label className="field-row"><span>Allenatore</span>
        <select value={trainer.id} onChange={(e) => setTo(e.target.value)}>{trainers.map((t) => <option key={t.id} value={t.id}>{t.name}{t.player && ` (${t.player})`}</option>)}</select>
      </label>
      <div className="row-actions" role="group" aria-label="Che cosa fare">
        <button aria-pressed={!fixing} className={fixing ? "" : "primary"} onClick={() => setFixing(false)}>Dai qualcosa</button>
        <button aria-pressed={fixing} className={fixing ? "primary" : ""} onClick={() => setFixing(true)}>Correggi i valori</button>
      </div>
      {fixing ? <AdminFix key={trainer.id} trainer={trainer} table={table} act={act} /> : (
      <>
      <div className="row-actions" role="radiogroup" aria-label="Cosa dare">
        {[["pokemon", "Un Pokémon"], ["item", "Uno strumento"], ["money", "Soldi"]].map(([k, name]) => (
          <label key={k} className="pk-check"><input type="radio" name="gift" checked={kind === k} onChange={() => { setKind(k); setPicked(null); setQuery(""); setAmount(k === "money" ? 500 : 1); }} /> {name}</label>
        ))}
      </div>
      {kind !== "money" && (
        <>
          <input type="search" value={query} onChange={(e) => { setQuery(e.target.value); setPicked(null); }} placeholder={kind === "pokemon" ? "Cerca un Pokémon per nome o numero" : "Cerca uno strumento"} aria-label="Cerca" />
          <div className="chips">{found.map((e) => <button key={e.id} type="button" className={`chip ${picked?.id === e.id ? "chosen" : ""}`} onClick={() => setPicked(e)}>{e.name}</button>)}</div>
        </>
      )}
      {kind === "pokemon"
        ? <label className="field-row"><span>Rango</span><select value={rank} onChange={(e) => setRank(e.target.value)}>{RANKS.map((r) => <option key={r} value={r}>{rankLabel(r)}</option>)}</select></label>
        : <label className="field-row"><span>{kind === "money" ? "Quanti ₽ (con il meno si tolgono)" : "Quanti (con il meno si tolgono)"}</span><input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>}
      {kind === "pokemon" && <p className="muted">Punti e mosse li distribuisce il server, secondo il rango. Se la squadra è piena va nel Box.</p>}
      <button className="primary" onClick={give} disabled={kind === "money" ? !n : !picked || (kind === "item" && !n)}>{kind === "money" ? (n < 0 ? "Togli i soldi" : "Dai i soldi") : picked ? `${kind === "item" && n < 0 ? "Togli" : "Dai"} ${picked.name}` : "Scegli cosa dare"}</button>
      </>
      )}
      <p role="status">{said}</p>
      <button className="danger-text" onClick={remove}>Cancella l'allenatore {trainer.name}</button>
    </div>
  );
}
