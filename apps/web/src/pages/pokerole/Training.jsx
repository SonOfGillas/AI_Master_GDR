import { useEffect, useState } from "react";

import { diceText } from "./battle.js";
import { Dice } from "./dice.jsx";
import { bestDifficulty, bestPair, expected, trainLine, tryChance } from "./growth.js";
import { HINTS, label } from "./labels.js";
import { PkImage } from "./parts.jsx";
import "./growth.css";

const byName = (keys) => [...keys].sort((a, b) => label(a).localeCompare(label(b)));
const percent = (x) => `${Math.round(x * 100)}%`;
const about = (n) => n.toLocaleString("it", { maximumFractionDigits: 1 });

/** How hard, from 1 to what they may try. */
function Levels({ hardest, value, best, onChange }) {
  return (
    <div className="pk-levels" role="radiogroup" aria-label="Difficoltà">
      {Array.from({ length: hardest }, (_, i) => i + 1).map((n) => <button key={n} type="button" role="radio" aria-checked={n === value} className={n === value ? "chosen" : ""} onClick={() => onChange(n)}>{n}{n === best && <small>consigliata</small>}</button>)}
    </div>
  );
}

/** Attribute and skill of a test. */
function Test({ title, hint, dice, value, onChange }) {
  const attributes = Object.keys(dice);
  const skills = byName(Object.keys(dice[attributes[0]]));
  return (
    <fieldset className="pk-points pk-test">
      <legend>{title}</legend>
      <p className="muted">{hint}</p>
      <div className="pk-pair">
        <label className="pk-field"><span>Attributo</span>
          <select value={value.attribute} onChange={(e) => onChange({ ...value, attribute: e.target.value })}>{attributes.map((k) => <option key={k} value={k}>{label(k)}</option>)}</select>
          <small>{HINTS[value.attribute]}</small>
        </label>
        <label className="pk-field"><span>Abilità</span>
          <select value={value.skill} onChange={(e) => onChange({ ...value, skill: e.target.value })}>{skills.map((k) => <option key={k} value={k}>{label(k)}</option>)}</select>
          <small>{HINTS[value.skill]}</small>
        </label>
      </div>
    </fieldset>
  );
}

/**
 * A training session (docs/PIANO_POKEROLE.md, 3.6): one of the plays of the story. Who trains, what they try,
 * how hard, and how the trainer helps. All in the same two hours, each with an exercise of its own (Riccardo,
 * 29/12/2026; rulebook p. 109). It starts from what goes best for each, so that two taps are enough.
 */
export default function Training({ table, campaignId, busy, onGo, onClose }) {
  const [t, setT] = useState(null);
  const [lost, setLost] = useState("");
  const [picked, setPicked] = useState([]);
  const [tasks, setTasks] = useState({});
  const [coach, setCoach] = useState(null);
  const [levels, setLevels] = useState({});
  const [open, setOpen] = useState(null);
  const [food, setFood] = useState("");
  const [eater, setEater] = useState("");
  const [text, setText] = useState("");
  useEffect(() => {
    table.training().then((x) => {
      const able = x.team.filter((m) => !m.why);
      setT(x);
      setPicked(able.map((m) => m.id));
      setTasks(Object.fromEntries(able.map((m) => [m.id, bestPair(m.dice)])));
      setCoach(bestPair(x.trainer.dice));
    }, (err) => setLost(err.message));
  }, [table]);
  if (lost || t?.why) return <section className="pk-ask"><h3>Allenamento</h3><p>{lost || `Adesso no: ${t.why}.`}</p><div className="row-actions"><button onClick={onClose}>Chiudi</button></div></section>;
  if (!t) return <p className="muted">Carico…</p>;
  const able = t.team.filter((m) => !m.why);
  if (!able.length) return <section className="pk-ask"><h3>Allenamento</h3><p>Nessuno della squadra può allenarsi adesso.</p><div className="row-actions"><button onClick={onClose}>Chiudi</button></div></section>;

  const meal = t.food.find((f) => f.id === food);
  const eats = meal ? (picked.includes(eater) ? eater : picked[0]) : null;
  const diceOf = (m) => m.dice[tasks[m.id].attribute][tasks[m.id].skill] + (m.id === eats ? meal.dice : 0);
  const help = t.trainer.dice[coach.attribute][coach.skill];
  const going = able.filter((m) => picked.includes(m.id)).map((mon) => ({ mon, dice: diceOf(mon) }));
  const bestOf = (mon) => bestDifficulty([{ mon, dice: diceOf(mon) }], help, t.hardest);
  const levelOf = (mon) => levels[mon.id] ?? bestOf(mon);
  const toggle = (id) => setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  return (
    <form
      className="pk-ask pk-training"
      onSubmit={(e) => {
        e.preventDefault();
        onGo({ do: "train", drills: going.map(({ mon }) => ({ pokemon: mon.id, attribute: tasks[mon.id].attribute, skill: tasks[mon.id].skill, difficulty: levelOf(mon) })), coach: { attribute: coach.attribute, skill: coach.skill }, food: eats ? { item: food, pokemon: eats } : null, text: text.trim() });
      }}
    >
      <h3>Allenamento <small className="muted">{t.hours} ore, una volta al giorno</small></h3>
      <fieldset className="pk-points">
        <legend>Chi si allena, e in che cosa</legend>
        <p className="muted">Si allenano tutti insieme, nelle stesse {t.hours} ore: ognuno può fare un esercizio diverso. Ognuno ha due tentativi.</p>
        {t.team.map((m) => (
          <div key={m.id} className="pk-fighter">
            <label className="check">
              <input type="checkbox" checked={picked.includes(m.id)} disabled={!!m.why} onChange={() => toggle(m.id)} />
              <PkImage campaignId={campaignId} sha={m.portrait} alt="" type={m.types[0]} />
              <span>
                <strong>{m.name}</strong>
                <small className="muted">{m.why ? `${m.why.charAt(0).toUpperCase()}${m.why.slice(1)}` : `${diceText(diceOf(m))} · ci riesce ${percent(tryChance(diceOf(m), m.minus, levelOf(m)))} · in media +${about(expected(m, diceOf(m), levelOf(m), help))} punti`}</small>
                {m.gap === 1 && <small className="warn-text">È più forte di te: guadagna la metà</small>}
              </span>
            </label>
            {picked.includes(m.id) && !m.why && (
              <button type="button" className="pk-drill" aria-expanded={open === m.id} onClick={() => setOpen(open === m.id ? null : m.id)}>
                <span>{label(tasks[m.id].attribute)} + {label(tasks[m.id].skill)}, difficoltà {levelOf(m)}</span><em>{open === m.id ? "Chiudi" : "Cambia"}</em>
              </button>
            )}
            {picked.includes(m.id) && open === m.id && (
              <div className="pk-drill-open">
                <Test title={`Che cosa prova ${m.name}`} hint="Una corsa, una gara di forza, un percorso a ostacoli: scegli l'esercizio." dice={m.dice} value={tasks[m.id]} onChange={(x) => { setTasks({ ...tasks, [m.id]: x }); setLevels({ ...levels, [m.id]: undefined }); }} />
                <p className="muted">Quanto è difficile: servono altrettanti successi, e vale più punti.</p>
                <Levels hardest={t.hardest} value={levelOf(m)} best={bestOf(m)} onChange={(n) => setLevels({ ...levels, [m.id]: n })} />
              </div>
            )}
          </div>
        ))}
      </fieldset>
      <Test title="Come li aiuti tu" hint={`Tiri ${diceText(help)}: ogni successo è un punto in più per chi ce la fa.`} dice={t.trainer.dice} value={coach} onChange={setCoach} />
      {t.food.length > 0 && (
        <div className="pk-pair">
          <label className="pk-field"><span>Cibo per allenarsi</span>
            <select value={food} onChange={(e) => setFood(e.target.value)}><option value="">Niente</option>{t.food.map((f) => <option key={f.id} value={f.id}>{f.name} (+{diceText(f.dice)})</option>)}</select>
          </label>
          {meal && picked.length > 1 && <label className="pk-field"><span>A chi</span><select value={eats ?? ""} onChange={(e) => setEater(e.target.value)}>{going.map(({ mon }) => <option key={mon.id} value={mon.id}>{mon.name}</option>)}</select></label>}
        </div>
      )}
      <label className="pk-field"><span>Racconta come vi allenate (facoltativo)</span>
        <textarea rows={2} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Per esempio: corriamo sulla spiaggia, io davanti con la torcia." />
      </label>
      <div className="row-actions">
        <button className="primary" disabled={busy || !going.length}>{going.length ? "Allenatevi" : "Scegli chi si allena"}</button>
        <button type="button" onClick={onClose}>Non ora</button>
      </div>
    </form>
  );
}

/** What came of it, in the story: the dice of each, and how much the trainer's help was worth. */
export function TrainResult({ t, fresh = false }) {
  const dice = (xs) => <Dice rolled={xs} fresh={fresh} />;
  return (
    <div className="pk-battle-card pk-train-card">
      <p><strong>Allenamento</strong>{t.results.some((r) => r.label) ? "" : ` · ${t.label}, difficoltà ${t.difficulty}`}{t.meal ? ` · con ${t.meal}` : ""}</p>
      {t.results.map((r) => <p key={r.id} className={r.ok ? "good" : "bad"}><strong>{r.name}</strong>{r.label ? <span className="muted"> ({r.label}, difficoltà {r.difficulty})</span> : null} {trainLine(r)}{r.rolls.map((x, i) => <span key={i}>{dice(x)}</span>)}</p>)}
      {t.net !== null && <p className="muted">Aiuto dell&apos;allenatore: {t.coach}, +{t.net}{dice(t.rolled)}</p>}
    </div>
  );
}
