import { createContext } from "react";
import { row, verdict } from "./calc.js";
import "./calc.css";

/** Whether whoever is watching wants to see where the dice come from. */
export const Extra = createContext(false);

const signed = (n) => (n < 0 ? `−${-n}` : `+${n}`);

function Row({ title, parts, kind, children }) {
  const { pieces, units } = row(parts);
  return (
    <div className={`pk-calc-row ${kind}`}>
      <small>{title}</small>
      <span className="pk-calc-units" aria-hidden="true">{units.map((u, i) => <i key={i} className={`${u.look} ${u.out ? "out" : ""}`} style={{ "--late": `${Math.min(i, 20) * 35}ms` }} />)}</span>
      <ul>{pieces.map((p, i) => <li key={i} className={p.look}><i aria-hidden="true" />{p.text} <b>{i ? signed(p.by) : p.by}</b></li>)}</ul>
      {children}
    </div>
  );
}

/** A line of the battle taken apart: the dice piece by piece, then what became of the successes. */
export function Calc({ x }) {
  if (!x.calc) return null;
  const dice = row(x.calc.pool).total;
  const total = row(x.calc.out).total;
  const v = verdict(x, total);
  return (
    <section className="pk-calc" aria-label="Come si calcola">
      {dice > 0 && <Row title={x.kind === "hit" ? "Dadi di danno" : "Dadi da tirare"} parts={x.calc.pool} kind="dice"><strong>= {dice} {dice === 1 ? "dado" : "dadi"}</strong></Row>}
      <Row title={x.kind === "hit" ? "Danni" : "Successi"} parts={x.calc.out} kind="wins"><strong className={v.ok === null ? "" : v.ok ? "ok" : "ko"}>= {total} {v.text}</strong></Row>
    </section>
  );
}
