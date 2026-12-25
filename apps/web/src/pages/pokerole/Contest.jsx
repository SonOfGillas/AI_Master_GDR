import { useEffect, useState } from "react";

import { chance, diceText } from "./battle.js";
import { Dice } from "./dice.jsx";
import { TypeTag } from "./parts.jsx";
import "./contest.css";

const NAMES = { grinta: "Grinta", classe: "Classe", bellezza: "Bellezza", grazia: "Grazia", acume: "Acume" };
const ASK = ["Come si presenta?", "Che mossa mostra?", "Il gran finale: tocca anche a te"];
const HINT = ["Il tuo Pokémon entra in scena da solo.", "Una mossa dei tipi amati dalla giuria vale 2 dadi in più.", "Tiri tu, con i tuoi valori. Più siete legati, più dadi hai."];
/** From this many successes on, a daring number is worth two more; below, nothing (contest.ts). */
const DARING = 3;

export const sum = (xs) => xs.reduce((a, b) => a + b, 0);

/** Who leads, phase by phase; of the others one sees only the phases already done. */
export function Board({ rows, phases }) {
  const sorted = [...rows].sort((a, b) => sum(b.scores) - sum(a.scores));
  return (
    <div className="pk-board">
      <table>
        <thead><tr><th>In gara</th>{phases.map((p, i) => <th key={p}><abbr title={p}>{i + 1}ª</abbr></th>)}<th>Totale</th></tr></thead>
        <tbody>{sorted.map((r) => <tr key={r.name + r.mon} className={r.me ? "me" : ""}><td><strong>{r.name}</strong><small>con {r.mon}</small></td>{phases.map((p, i) => <td key={p}>{r.scores[i] ?? "–"}</td>)}<td><strong>{sum(r.scores)}</strong></td></tr>)}</tbody>
      </table>
    </div>
  );
}

/**
 * A beauty contest (docs/PIANO_POKEROLE.md, chapter 17): three phases, each a choice and a roll. The server keeps
 * the marks; when it is over the Master tells it.
 */
export default function Contest({ c, me, table, busy, send }) {
  const [data, setData] = useState(null);
  const [who, setWho] = useState("");
  const [daring, setDaring] = useState(false);
  const [fate, setFate] = useState(false);
  const marks = c.mine?.marks ?? [];
  const phase = marks.length;
  const step = `${c.id}/${c.mine ? phase : "in"}`;
  const [opened] = useState(phase);
  useEffect(() => {
    let live = true;
    setData(null);
    setDaring(false);
    setFate(false);
    if (c.invited && !c.mine?.out && phase < c.phases.length) table.contestOptions().then((d) => live && setData(d), () => {});
    return () => {
      live = false;
    };
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = (body) => send({ do: "contest", ...body });
  const able = me?.team.filter((p) => p.hp.now > 0) ?? [];
  const chosen = able.find((p) => p.id === who) ?? able[0];
  const last = marks.at(-1);
  const done = c.mine && (c.mine.out || phase >= c.phases.length);
  const need = daring && phase === 1 ? DARING : 1;
  return (
    <section className="pk-ask pk-contest" aria-label={`Concorso ${c.name}`}>
      <h3>{c.name} <small className="muted">concorso di {NAMES[c.category]}, rango {c.rank}</small></h3>
      {!c.mine && <p>Tre prove: il tuo Pokémon si presenta, mostra una mossa, poi chiudete insieme. Ogni successo è un punto. Contano il valore di <strong>{NAMES[c.category]}</strong> e l&apos;abilità che usi. Alla giuria piacciono i tipi {c.liked}.</p>}
      {last && (
        <div className="pk-throw" key={phase}>
          <Dice rolled={last.rolled} big fresh={phase > opened} />
          <p role="status"><strong>{last.score === 1 ? "1 punto" : `${last.score} punti`}</strong> in {c.phases[phase - 1]}: {last.what}.</p>
        </div>
      )}
      <Board rows={c.board} phases={c.phases} />
      {c.invited && !c.mine && able.length > 0 && (
        <>
          <label className="pk-field"><span>Chi si esibisce</span>
            <select value={chosen.id} onChange={(e) => setWho(e.target.value)}>{able.map((p) => { const x = data?.entrants?.find((e) => e.id === p.id); return <option key={p.id} value={p.id}>{p.name}{x ? ` (al massimo ${diceText(x.dice)})` : ""}</option>; })}</select>
          </label>
          <div className="row-actions">
            <button className="primary" disabled={busy} onClick={() => act({ act: "enter", pokemon: chosen.id })}>Partecipa</button>
            <button disabled={busy} onClick={() => act({ act: "leave" })}>Non partecipo</button>
          </div>
        </>
      )}
      {c.mine && !done && (
        <>
          <h4>{phase + 1}ª prova, {c.phases[phase]}. {ASK[phase]}</h4>
          <p className="muted">{HINT[phase]}</p>
          {phase === 1 && <label className="check"><input type="checkbox" checked={daring} onChange={(e) => setDaring(e.target.checked)} /> Numero rischioso: con almeno {DARING} successi vale 2 punti in più, con meno non vale niente</label>}
          <label className="check"><input type="checkbox" checked={fate} disabled={!data?.will} onChange={(e) => setFate(e.target.checked)} /> Un successo sicuro, per 1 punto Volontà {data ? `(${phase === 2 ? "tuoi" : `di ${c.mine.name}`}: ne restano ${data.will})` : ""}</label>
          {data ? (
            <div className="pk-moves">
              {data.options.map((o) => (
                <button key={o.skill ?? o.move} className={`pk-choice ${o.liked ? "liked" : ""}`} disabled={busy} onClick={() => act({ act: "show", phase, ...(o.move ? { move: o.move, daring } : { skill: o.skill }), fate })}>
                  <span className="pk-choice-head"><strong>{o.name}</strong>{o.type && <TypeTag type={o.type} />}</span>
                  <small>{diceText(o.dice)}{o.minus ? `, ${o.minus} in meno per il dolore` : ""} · in media {((o.dice / 2) - o.minus + (fate ? 1 : 0)).toFixed(1).replace(".", ",")} successi{need > 1 ? ` · ci riesce ${Math.round(chance(o.dice, need + o.minus - (fate ? 1 : 0)) * 100)}%` : ""}</small>
                  {o.liked && <small className="pk-eff good">Piace alla giuria: 2 dadi in più, già contati</small>}
                </button>
              ))}
            </div>
          ) : <p className="muted">Carico le prove…</p>}
          <div className="row-actions"><button disabled={busy} onClick={() => window.confirm("Ti ritiri dal concorso? Perdi i punti fatti.") && act({ act: "leave" })}>Ritirati</button></div>
        </>
      )}
      {done && c.waiting.length > 0 && (
        <>
          <p role="status">{c.mine.out ? "Non sei in gara." : "Hai finito le tue prove."} Si aspetta {c.waiting.join(", ")}.</p>
          {!c.mine.out && <div className="row-actions"><button disabled={busy} onClick={() => act({ act: "close" })}>Chiudi senza aspettare</button></div>}
        </>
      )}
    </section>
  );
}

/** How it ended, among the messages. */
export function ContestCard({ text, c, fresh }) {
  return (
    <div className="pk-battle-card pk-contest-card">
      {c.finals?.map((x) => <div key={x.name} className="pk-throw"><span>Gran finale di {x.name}, {x.what}:</span><Dice rolled={x.rolled} big fresh={fresh} /></div>)}
      <p>{text}</p>
      <ol>{c.board.map((r) => <li key={r.place} className={r.player ? "me" : ""}><strong>{r.name}</strong> con {r.mon}: {r.score} {r.score === 1 ? "punto" : "punti"}</li>)}</ol>
    </div>
  );
}
