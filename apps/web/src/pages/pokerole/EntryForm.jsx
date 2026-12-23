import { useState } from "react";

import { ATTRIBUTES, capital, fold, STAGES, TYPES } from "./data.js";
import { rankLabel, RANKS } from "./settings.js";

const TEXTS = {
  species: [["category", "Categoria"], ["description", "Descrizione", true], ["evolution_how", "Come si evolve"]],
  moves: [["name", "Nome"], ["power", "Potenza"], ["damage", "Danno"], ["effect", "Effetto", true], ["flavour", "Descrizione", true]],
  abilities: [["name", "Nome"], ["effect", "Effetto", true], ["description", "Descrizione", true]],
  items: [["name", "Nome"], ["effect", "Effetto"], ["description", "Descrizione", true], ["rarity", "Rarità"]],
};
/** Empty means "nothing" for these, not an empty text. */
const NULLABLE = new Set(["evolution_how", "rarity"]);

/** The admin's corrections: sends only the fields that changed. */
export default function EntryForm({ kind, entry, lists, onSave, onCancel }) {
  const [v, setV] = useState(entry);
  const [busy, setBusy] = useState(false);
  const set = (k, x) => setV((old) => ({ ...old, [k]: x }));
  const patch = Object.fromEntries(Object.entries(v).filter(([k, x]) => JSON.stringify(x) !== JSON.stringify(entry[k])));
  const changed = Object.keys(patch).length;
  const submit = async (ev) => {
    ev.preventDefault();
    setBusy(true);
    await onSave(patch);
    setBusy(false);
  };
  return (
    <form className="pk-form" onSubmit={submit}>
      <h2>{entry.full_name ?? entry.name}</h2>
      {kind === "species" && <SpeciesFields v={v} set={set} lists={lists} />}
      {kind === "moves" && (
        <>
          <Select label="Tipo" value={v.type} onChange={(x) => set("type", x)} options={[...TYPES, "neutrale"].map((t) => [t, capital(t)])} />
          <Select label="Categoria" value={v.category} onChange={(x) => set("category", x)} options={["fisica", "speciale", "supporto", "fisica/speciale", "speciale/fisica"].map((c) => [c, capital(c)])} />
        </>
      )}
      {kind === "items" && (
        <label className="field-row"><span>Prezzo (vuoto: non in vendita)</span>
          <input type="number" min="0" value={v.price ?? ""} onChange={(e) => set("price", e.target.value === "" ? null : Number(e.target.value))} />
        </label>
      )}
      {TEXTS[kind].map(([k, label, long]) => {
        const props = { value: v[k] ?? "", onChange: (e) => set(k, e.target.value === "" && NULLABLE.has(k) ? null : e.target.value) };
        return <label key={k} className="field-row"><span>{label}</span>{long ? <textarea rows={4} {...props} /> : <input {...props} />}</label>;
      })}
      <div className="row-actions">
        <button className="primary" disabled={!changed || busy}>Salva la correzione</button>
        <button type="button" onClick={onCancel}>Annulla</button>
      </div>
    </form>
  );
}

const Select = ({ label, value, onChange, options }) => (
  <label className="field-row"><span>{label}</span>
    <select value={value ?? ""} onChange={(e) => onChange(e.target.value)}>{options.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
  </label>
);

function SpeciesFields({ v, set, lists }) {
  const numbers = (max) => Array.from({ length: max }, (_, i) => i + 1);
  const attribute = (k, i, n) => set("attributes", { ...v.attributes, [k]: v.attributes[k].map((x, j) => (j === i ? n : x)) });
  return (
    <>
      <div className="pk-pair">
        <Select label="Primo tipo" value={v.types[0]} onChange={(x) => set("types", [x, ...v.types.slice(1)])} options={TYPES.map((t) => [t, capital(t)])} />
        <Select label="Secondo tipo" value={v.types[1]} onChange={(x) => set("types", x ? [v.types[0], x] : [v.types[0]])} options={[["", "Nessuno"], ...TYPES.map((t) => [t, capital(t)])]} />
        <Select label="Rango suggerito" value={v.rank} onChange={(x) => set("rank", x)} options={RANKS.map((r) => [r, rankLabel(r)])} />
        <Select label="Stadio evolutivo" value={v.stage} onChange={(x) => set("stage", x)} options={Object.entries(STAGES)} />
        <label className="field-row"><span>PS base</span><input type="number" min="1" max="99" value={v.hp} onChange={(e) => set("hp", Number(e.target.value))} /></label>
      </div>
      <fieldset className="pk-attributes">
        <legend>Attributi: valore di partenza e limite</legend>
        {ATTRIBUTES.map(([k, label]) => (
          <div key={k}>
            <span>{label}</span>
            {[0, 1].map((i) => (
              <select key={i} value={v.attributes[k][i]} onChange={(e) => attribute(k, i, Number(e.target.value))} aria-label={`${label}, ${i ? "limite" : "partenza"}`}>
                {numbers(12).map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            ))}
          </div>
        ))}
      </fieldset>
      <fieldset>
        <legend>Abilità</legend>
        <div className="chips">
          {v.abilities.map((a) => <Removable key={a} label={nameOf(lists.abilities, a)} onRemove={() => set("abilities", v.abilities.filter((x) => x !== a))} />)}
        </div>
        <Add options={lists.abilities.filter((a) => !v.abilities.includes(a.id))} label="Aggiungi un'abilità" onAdd={(id) => set("abilities", [...v.abilities, id])} />
      </fieldset>
      <fieldset>
        <legend>Mosse</legend>
        {v.moves.map(([m, rank], i) => (
          <div key={`${m}${i}`} className="pk-move-row">
            <span>{nameOf(lists.moves, m)}</span>
            <select value={rank} onChange={(e) => set("moves", v.moves.map((x, j) => (j === i ? [m, e.target.value] : x)))} aria-label={`Rango di ${nameOf(lists.moves, m)}`}>
              {RANKS.map((r) => <option key={r} value={r}>{rankLabel(r)}</option>)}
            </select>
            <button type="button" onClick={() => set("moves", v.moves.filter((_, j) => j !== i))} aria-label={`Togli ${nameOf(lists.moves, m)}`}>×</button>
          </div>
        ))}
        <Add options={lists.moves.filter((m) => !m.maneuver && !v.moves.some(([x]) => x === m.id))} label="Aggiungi una mossa" onAdd={(id) => set("moves", [...v.moves, [id, "iniziale"]])} />
      </fieldset>
    </>
  );
}

const nameOf = (list, id) => list.find((x) => x.id === id)?.name ?? id;

const Removable = ({ label, onRemove }) => (
  <span className="chip">{label} <button type="button" className="link-btn" onClick={onRemove} aria-label={`Togli ${label}`}>×</button></span>
);

/** Type a name, get at most eight to pick from: a menu of 850 moves is no use on a phone. */
function Add({ options, label, onAdd }) {
  const [q, setQ] = useState("");
  const hits = q.trim().length < 2 ? [] : options.filter((o) => fold(o.name).includes(fold(q.trim()))).slice(0, 8);
  return (
    <div className="pk-add">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={label} aria-label={label} onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} />
      <div className="chips">{hits.map((o) => <button key={o.id} type="button" className="chip" onClick={() => { onAdd(o.id); setQ(""); }}>+ {o.name}</button>)}</div>
    </div>
  );
}
