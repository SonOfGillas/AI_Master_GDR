import { useEffect, useState } from "react";

import { capital } from "./data.js";

const STATUSES = ["bruciatura", "paralisi", "congelamento", "veleno", "intossicazione", "sonno"];

/** Admin: values put right by hand, when the game or the Master got one wrong. One thing at a time, said to the table. */
export default function AdminFix({ trainer, table, act }) {
  const [id, setId] = useState("");
  const all = [...trainer.team, ...trainer.box];
  const p = all.find((x) => x.id === id) ?? null;
  return (
    <div className="pk-form">
      <label className="field-row"><span>Chi correggere</span>
        <select value={id} onChange={(e) => setId(e.target.value)}>
          <option value="">{trainer.name}, l&apos;allenatore</option>
          {all.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </label>
      {p ? <FixPokemon key={p.id} p={p} table={table} act={act} /> : <FixTrainer key={trainer.id} t={trainer} table={table} act={act} />}
      <p className="muted">Chi sta lottando si corregge a lotta finita. La correzione compare nella storia, e annullando l&apos;ultima giocata torna com&apos;era prima.</p>
    </div>
  );
}

const Value = ({ name, value, max, onChange }) => (
  <label className="field-row"><span>{name}{max ? ` (al massimo ${max})` : ""}</span><input type="number" min={0} max={max} value={value} onChange={(e) => onChange(e.target.value)} /></label>
);
/** What has really changed, as numbers; an empty box leaves things as they are. */
const changed = (now, before) => Object.fromEntries(Object.entries(now).filter(([k, v]) => (Array.isArray(v) ? v.join() !== before[k].join() : v !== "" && Number(v) !== before[k])).map(([k, v]) => [k, Array.isArray(v) ? v : Number(v)]));

function FixTrainer({ t, table, act }) {
  const [before, setBefore] = useState({ hp: t.hp.now, will: t.will.now });
  const [now, setNow] = useState(before);
  const fix = changed(now, before);
  return (
    <>
      <div className="pk-pair">
        <Value name="PS" value={now.hp} max={t.hp.max} onChange={(hp) => setNow({ ...now, hp })} />
        <Value name="Volontà" value={now.will} max={t.will.max} onChange={(will) => setNow({ ...now, will })} />
      </div>
      <button className="primary" disabled={!Object.keys(fix).length} onClick={() => act(() => table.fixTrainer(t.id, fix), `Fatto: ${t.name} corretto.`).then((ok) => ok && setBefore({ ...before, ...fix }))}>Correggi {t.name}</button>
    </>
  );
}

function FixPokemon({ p, table, act }) {
  const [before, setBefore] = useState(null);
  const [now, setNow] = useState(null);
  useEffect(() => {
    table.sheet(p.id).then((s) => {
      const v = { hp: s.hp.now, will: s.will.now, happiness: s.happiness, loyalty: s.loyalty, training: s.training, status: s.status };
      setBefore(v);
      setNow(v);
    }, () => {});
  }, [table, p.id]);
  if (!now) return <p className="muted">Carico…</p>;
  const set = (k) => (v) => setNow({ ...now, [k]: v });
  const fix = changed(now, before);
  const has = (s) => now.status.includes(s);
  return (
    <>
      <div className="pk-pair">
        <Value name="PS" value={now.hp} max={p.hp.max} onChange={set("hp")} />
        <Value name="Volontà" value={now.will} max={p.will?.max} onChange={set("will")} />
        <Value name="Felicità" value={now.happiness} max={5} onChange={set("happiness")} />
        <Value name="Lealtà" value={now.loyalty} max={5} onChange={set("loyalty")} />
        <Value name="Punti Allenamento" value={now.training} onChange={set("training")} />
      </div>
      <div className="chips" role="group" aria-label="Problemi di stato">
        {STATUSES.map((s) => <button key={s} type="button" className={`chip ${has(s) ? "chosen" : ""}`} aria-pressed={has(s)} onClick={() => set("status")(has(s) ? now.status.filter((x) => x !== s) : [...now.status, s])}>{capital(s)}</button>)}
      </div>
      <button className="primary" disabled={!Object.keys(fix).length} onClick={() => act(() => table.fixPokemon(p.id, fix), `Fatto: ${p.name} corretto.`).then((ok) => ok && setBefore({ ...before, ...fix }))}>Correggi {p.name}</button>
    </>
  );
}
