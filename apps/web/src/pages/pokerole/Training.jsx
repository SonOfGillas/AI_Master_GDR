import { useEffect, useState } from "react";

import { diceText } from "./battle.js";
import { bestDifficulty, bestPair, expected, trainLine, tryChance } from "./growth.js";
import { HINTS, label } from "./labels.js";
import { PkImage } from "./parts.jsx";
import "./growth.css";

const byName = (keys) => [...keys].sort((a, b) => label(a).localeCompare(label(b)));
const percent = (x) => `${Math.round(x * 100)}%`;
const about = (n) => n.toLocaleString("it", { maximumFractionDigits: 1 });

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
 * how hard, and how the trainer helps. It starts from what goes best, so that two taps are enough.
 */
export default function Training({ table, campaignId, busy, onGo, onClose }) {
  const [t, setT] = useState(null);
  const [lost, setLost] = useState("");
  const [picked, setPicked] = useState([]);
  const [task, setTask] = useState(null);
  const [coach, setCoach] = useState(null);
  const [level, setLevel] = useState(null);
  const [food, setFood] = useState("");
  const [eater, setEater] = useState("");
  const [text, setText] = useState("");
  useEffect(() => {
    table.training().then((x) => {
      const able = x.team.filter((m) => !m.why);
      setT(x);
      setPicked(able.map((m) => m.id));
      if (able.length) setTask(bestPair(able[0].dice));
      setCoach(bestPair(x.trainer.dice));
    }, (err) => setLost(err.message));
  }, [table]);
  if (lost || t?.why) return <section className="pk-ask"><h3>Allenamento</h3><p>{lost || `Adesso no: ${t.why}.`}</p><div className="row-actions"><button onClick={onClose}>Chiudi</button></div></section>;
  if (!t) return <p className="muted">Carico…</p>;
  const able = t.team.filter((m) => !m.why);
  if (!able.length || !task) return <section className="pk-ask"><h3>Allenamento</h3><p>Nessuno della squadra può allenarsi adesso.</p><div className="row-actions"><button onClick={onClose}>Chiudi</button></div></section>;

  const meal = t.food.find((f) => f.id === food);
  const eats = meal ? (picked.includes(eater) ? eater : picked[0]) : null;
  const diceOf = (m) => m.dice[task.attribute][task.skill] + (m.id === eats ? meal.dice : 0);
  const help = t.trainer.dice[coach.attribute][coach.skill];
  const going = able.filter((m) => picked.includes(m.id)).map((mon) => ({ mon, dice: diceOf(mon) }));
  const best = bestDifficulty(going, help, t.hardest);
  const difficulty = level ?? best;
  const toggle = (id) => setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  return (
    <form
      className="pk-ask pk-training"
      onSubmit={(e) => {
        e.preventDefault();
        onGo({ do: "train", pokemon: going.map((x) => x.mon.id), attribute: task.attribute, skill: task.skill, difficulty, coach: { attribute: coach.attribute, skill: coach.skill }, food: eats ? { item: food, pokemon: eats } : null, text: text.trim() });
      }}
    >
      <h3>Allenamento <small className="muted">{t.hours} ore, una volta al giorno</small></h3>
      <fieldset className="pk-points">
        <legend>Chi si allena</legend>
        {t.team.map((m) => (
          <div key={m.id} className="pk-fighter">
            <label className="check">
              <input type="checkbox" checked={picked.includes(m.id)} disabled={!!m.why} onChange={() => toggle(m.id)} />
              <PkImage campaignId={campaignId} sha={m.portrait} alt="" type={m.types[0]} />
              <span>
                <strong>{m.name}</strong>
                <small className="muted">{m.why ? `${m.why.charAt(0).toUpperCase()}${m.why.slice(1)}` : `${diceText(diceOf(m))} · ci riesce ${percent(tryChance(diceOf(m), m.minus, difficulty))} · in media +${about(expected(m, diceOf(m), difficulty, help))} punti`}</small>
                {m.gap === 1 && <small className="warn-text">È più forte di te: guadagna la metà</small>}
              </span>
            </label>
          </div>
        ))}
      </fieldset>
      <Test title="Che cosa prova" hint="Una corsa, una gara di forza, un percorso a ostacoli: scegli l'esercizio. Ognuno ha due tentativi." dice={able[0].dice} value={task} onChange={(x) => { setTask(x); setLevel(null); }} />
      <fieldset className="pk-points">
        <legend>Quanto è difficile</legend>
        <div className="pk-levels" role="radiogroup" aria-label="Difficoltà">
          {Array.from({ length: t.hardest }, (_, i) => i + 1).map((n) => <button key={n} type="button" role="radio" aria-checked={n === difficulty} className={n === difficulty ? "chosen" : ""} onClick={() => setLevel(n)}>{n}{n === best && <small>consigliata</small>}</button>)}
        </div>
        <p className="muted">Servono {difficulty === 1 ? "1 successo" : `${difficulty} successi`}. Più è difficile, più punti vale.</p>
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
export function TrainResult({ t }) {
  const dice = (xs) => <span className="pk-rolled" role="img" aria-label={`dadi: ${xs.join(", ")}`}>{xs.map((n, i) => <i key={i} className={n >= 4 ? "ok" : ""}>{n}</i>)}</span>;
  return (
    <div className="pk-battle-card pk-train-card">
      <p><strong>Allenamento</strong> · {t.label}, difficoltà {t.difficulty}{t.meal ? ` · con ${t.meal}` : ""}</p>
      {t.results.map((r) => <p key={r.id} className={r.ok ? "good" : "bad"}><strong>{r.name}</strong> {trainLine(r)}{r.rolls.map((x, i) => <span key={i}>{dice(x)}</span>)}</p>)}
      {t.net !== null && <p className="muted">Aiuto dell&apos;allenatore: {t.coach}, +{t.net}{dice(t.rolled)}</p>}
    </div>
  );
}
