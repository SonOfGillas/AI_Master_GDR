import { useEffect, useState } from "react";

import { diceText } from "./battle.js";
import { capital } from "./data.js";
import { MoveIcons, PkImage, TypeTag } from "./parts.jsx";
import "./usemove.css";

/**
 * A move used out of a battle (docs/PIANO_POKEROLE.md, chapter 23): one of the plays of the story. Who, which move,
 * on whom, and in what way; the page says beforehand what it does there, how long it holds and what it costs.
 */
export default function UseMove({ table, campaignId, busy, onGo, onClose }) {
  const [t, setT] = useState(null);
  const [lost, setLost] = useState("");
  const [who, setWho] = useState(null);
  const [move, setMove] = useState(null);
  const [target, setTarget] = useState("");
  const [text, setText] = useState("");
  useEffect(() => {
    table.moves().then((x) => {
      setT(x);
      const able = x.team.filter((m) => !m.why);
      setWho((able.find((m) => m.out) ?? able[0])?.id ?? null);
    }, (err) => setLost(err.message));
  }, [table]);
  const shut = (what) => <section className="pk-ask"><h3>Usa una mossa</h3><p>{what}</p><div className="row-actions"><button onClick={onClose}>Chiudi</button></div></section>;
  if (lost || t?.why) return shut(lost || `Adesso no: ${t.why}.`);
  if (!t) return <p className="muted">Carico…</p>;
  const mon = t.team.find((m) => m.id === who);
  if (!mon) return shut("Nessuno della squadra può usare una mossa adesso.");
  const m = mon.moves.find((x) => x.id === move);
  const aims = m?.outside.on === "mate";
  return (
    <form className="pk-ask pk-usemove" onSubmit={(e) => { e.preventDefault(); if (m) onGo({ do: "move", pokemon: mon.id, move: m.id, target: aims ? target || mon.id : null, text: text.trim() }); }}>
      <h3>Usa una mossa <small className="muted">fuori dalla lotta</small></h3>
      <div className="pk-who" role="radiogroup" aria-label="Chi la usa">
        {t.team.map((x) => (
          <button key={x.id} type="button" role="radio" aria-checked={x.id === who} disabled={!!x.why} className={x.id === who ? "chosen" : ""} onClick={() => { setWho(x.id); setMove(null); setTarget(""); }}>
            <PkImage campaignId={campaignId} sha={x.portrait} alt="" type={x.types[0]} />
            <span><strong>{x.name}</strong><small className="muted">{x.why ? capital(x.why) : x.out ? "Fuori dalla Ball" : "Esce dalla Ball"}</small></span>
          </button>
        ))}
      </div>
      <div className="pk-uses" role="radiogroup" aria-label="Quale mossa">
        {mon.moves.map((x) => (
          <div key={x.id} className={`pk-use ${x.id === move ? "chosen" : ""} ${x.why ? "off" : ""}`}>
            <button type="button" role="radio" aria-checked={x.id === move} disabled={!!x.why} onClick={() => setMove(x.id)}>
              <span className="pk-choice-head"><strong>{x.name}</strong><TypeTag type={x.type} /></span>
              <span className="does">{x.outside.text}</span>
              <small className="muted">{[x.outside.lasts && `Dura ${x.outside.lasts}`, x.outside.will && `costa 1 Volontà (ne ha ${mon.will})`, x.dice !== null && `se serve un tiro: ${diceText(x.dice)}`].filter(Boolean).map((s, i) => (i ? s : capital(s))).join(" · ")}</small>
              {x.why && <small className="pk-why">{capital(x.why)}</small>}
            </button>
            <MoveIcons list={x.keywords} campaignId={campaignId} effect={x.effect} />
          </div>
        ))}
        {!mon.moves.length && <p className="muted">Non conosce ancora nessuna mossa.</p>}
      </div>
      {aims && (
        <label className="pk-field"><span>Su chi</span>
          <select value={target || mon.id} onChange={(e) => setTarget(e.target.value)}>{t.mates.map((x) => <option key={x.id} value={x.id}>{x.id === mon.id ? `${x.name} (sé stesso)` : `${x.name}, di ${x.trainer}`}</option>)}</select>
        </label>
      )}
      <label className="pk-field"><span>Come la usa, e su che cosa</span>
        <textarea rows={2} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Per esempio: scalda la serratura finché il ghiaccio si scioglie." />
      </label>
      <p className="muted">Una scena finisce se andate in un&apos;altra zona, dopo {t.hours} ore, quando la situazione si chiude o quando comincia una lotta. Se un effetto si interrompe, il gioco lo scrive nella storia.</p>
      <div className="row-actions">
        <button className="primary" disabled={busy || !m}>{m ? `Usa ${m.name}` : "Scegli una mossa"}</button>
        <button type="button" onClick={onClose}>Non ora</button>
      </div>
    </form>
  );
}

/** The scene under way and what still holds in it. */
export function StillOn({ active, stretch }) {
  if (!active?.length) return null;
  return (
    <section className="pk-still" aria-label="Mosse ancora attive">
      <h4>Mosse ancora attive{stretch && <small className="muted"> · scena cominciata: {stretch.since}</small>}</h4>
      <ul>
        {active.map((a) => (
          <li key={a.id}><strong>{a.move}</strong> <small className="muted">di {a.who}</small><span className="until">{capital(a.until)}</span><p>{a.text}{a.ball && " Finisce anche se rientra nella Ball."}</p></li>
        ))}
      </ul>
    </section>
  );
}
