import { useEffect, useRef, useState } from "react";

import { api } from "../../api.js";
import { capital, TYPE_COLORS } from "./data.js";
import "./usemove.css";

export const TypeTag = ({ type }) => <span className="pk-type" style={{ background: TYPE_COLORS[type] ?? "#555" }}>{capital(type)}</span>;

/** Starting value filled, up to the limit empty. */
export const Dots = ({ value, limit }) => (
  <span className="pk-dots" role="img" aria-label={`${value}, limite ${limit}`}>
    {Array.from({ length: limit }, (_, i) => <i key={i} className={i < value ? "on" : ""} />)}
  </span>
);

/**
 * A picture of the private archive, asked for only when it comes into view. With no picture, a shape in
 * the colour of the type (docs/PIANO_POKEROLE.md, 6.3).
 */
export function PkImage({ campaignId, sha, alt, type, className = "" }) {
  const box = useRef(null);
  const [near, setNear] = useState(false);
  const [url, setUrl] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (near || !box.current) return undefined;
    const o = new IntersectionObserver((seen) => seen.some((x) => x.isIntersecting) && setNear(true), { rootMargin: "300px" });
    o.observe(box.current);
    return () => o.disconnect();
  }, [near]);
  useEffect(() => {
    setUrl(null);
    setFailed(false);
    if (!near || !sha) return undefined;
    let live = true;
    let made = null;
    api.pokerole(campaignId).imageUrl(sha).then((u) => {
      made = u;
      if (live) setUrl(u);
      else URL.revokeObjectURL(u);
    }, () => live && setFailed(true));
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [near, campaignId, sha]);
  return (
    <span ref={box} className={`pk-image ${className}`} style={{ "--type": TYPE_COLORS[type] ?? "#8b8ba3" }}>
      {url && <img src={url} alt={alt} />}
      {(!sha || failed) && (
        <svg viewBox="0 0 40 40" role="img" aria-label={`${alt}: immagine mancante`}>
          <path fill={TYPE_COLORS[type] ?? "#777"} d="M10 6l5 6h10l5-6 2 11c3 3 4 7 3 11-2 6-8 8-15 8S7 34 5 28c-1-4 0-8 3-11z" />
        </svg>
      )}
    </span>
  );
}

const share = ({ now, max }) => (max ? Math.max(0, Math.min(100, (now / max) * 100)) : 0);

/** HP: colour and words say the same thing. */
export function HpBar({ hp }) {
  const p = share(hp);
  const state = hp.now <= 0 ? "esausto" : p <= 25 ? "critico" : p <= 50 ? "ferito" : "in forma";
  return (
    <span className={`pk-hp ${state.replace(" ", "-")}`}>
      <span className="bar"><i style={{ width: `${p}%` }} /></span>
      <small>PS {hp.now}/{hp.max}{hp.now <= 0 ? " · esausto" : ""}</small>
    </span>
  );
}

/** Points on a five-step scale, for happiness, loyalty and people's traits. */
export const Scale = ({ value, max = 5 }) => <span className="pk-scale"><Dots value={value} limit={Math.max(max, value)} /> {value}</span>;

/** A row to share points: what is there from the start, what is added, and the room left. */
export function PointRow({ name, hint, base = 0, spent, room, canAdd, onStep }) {
  return (
    <div className="pk-point">
      <span className="what"><strong>{name}</strong>{hint && <small>{hint}</small>}</span>
      <button type="button" onClick={() => onStep(-1)} disabled={!spent} aria-label={`Togli un punto a ${name}`}>−</button>
      <span className="pk-dots" role="img" aria-label={`${name}: ${base + spent} su ${base + room}`}>
        {Array.from({ length: base + room }, (_, i) => <i key={i} className={i < base ? "on" : i < base + spent ? "on new" : ""} />)}
      </span>
      <button type="button" onClick={() => onStep(1)} disabled={!canAdd} aria-label={`Aggiungi un punto a ${name}`}>+</button>
    </div>
  );
}

const dice = (n) => (n === 1 ? "1 dado" : `${n} dadi`);

/** A move with the dice already worked out. `dice` missing = as printed (creation page). */
export function MoveCard({ m, campaignId, picked, onPick, disabled, children }) {
  if (m.missing) return <div className="card pk-move"><strong>{m.name}</strong><p className="muted">Questa mossa non è più nei dati di gioco.</p></div>;
  const d = m.dice;
  const accuracy = m.accuracy_text ?? m.accuracy.text;
  const damage = m.damage_text ?? m.damage;
  return (
    <div className={`card pk-move ${picked ? "chosen" : ""}`}>
      <div className="card-title">
        <strong>{m.name}</strong>
        <TypeTag type={m.type} />
      </div>
      <p className="pk-pool">
        <span>Precisione <b>{d && d.accuracy !== null ? dice(d.accuracy) : accuracy}</b></span>
        {m.category !== "supporto" && <span>Danno <b>{d && d.damage !== null ? `${dice(d.damage)}${d.variable ? " o più" : ""}` : damage}</b></span>}
        <span>{capital(m.category)}</span>
      </p>
      {d && <p className="muted">{accuracy}{m.category !== "supporto" && ` · ${damage}${d.stab ? " + 1 perché è del suo tipo" : ""}`}</p>}
      <MoveIcons list={m.keywords} campaignId={campaignId} />
      <p>{m.effect}</p>
      {m.outside && <p className="muted"><strong>Fuori dalla lotta.</strong> {m.outside.text}{m.outside.lasts && ` Dura ${m.outside.lasts}.`}</p>}
      {m.coverage === "manuale" && <p className="muted">In lotta: il gioco non la applica ancora da solo.</p>}
      {m.coverage === "parziale" && <p className="muted">In lotta: automatica in parte. A mano: {m.manual.join(". ")}.</p>}
      {onPick && <button type="button" onClick={onPick} disabled={disabled} aria-pressed={picked}>{picked ? "Togli" : "Scegli"}</button>}
      {children}
    </div>
  );
}

// Each picture is asked for once; a game without them shows the words alone.
const icons = new Map();
function KeyIcon({ campaignId, name, word = null }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let live = true;
    const id = `${campaignId}/${name}`;
    if (!icons.has(id)) icons.set(id, api.pokerole(campaignId).iconUrl(name).catch(() => null));
    icons.get(id).then((u) => live && setUrl(u));
    return () => {
      live = false;
    };
  }, [campaignId, name]);
  return url ? <img className="pk-key-icon" src={url} alt="" title={word ?? undefined} /> : word && <span className="pk-key-word">{word}</span>;
}

/** The rulebook's drawings of a move in a row; at a tap, what each one means. `effect`: the rule in words, when it is not already beside. */
export function MoveIcons({ list, campaignId, effect = null }) {
  const [open, setOpen] = useState(false);
  if (!list?.length) return effect && <p>{effect}</p>;
  return (
    <details className={`pk-icons ${effect ? "rule" : ""}`} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary aria-label={`Icone: ${list.map((k) => k.name).join(", ")}. ${effect ? "Cosa fa" : "Cosa vogliono dire"}`}>{list.map((k) => <KeyIcon key={k.key} campaignId={campaignId} name={k.key} word={k.name} />)}</summary>
      {open && effect && <p>{effect}</p>}
      {open && <Keywords list={list} campaignId={campaignId} />}
    </details>
  );
}

/** The keywords of a move, each with its picture and what it means. */
export function Keywords({ list, campaignId }) {
  if (!list?.length) return null;
  return (
    <ul className="pk-keys">
      {list.map((k) => <li key={k.name}><KeyIcon campaignId={campaignId} name={k.key} /><span><strong>{k.name}.</strong> {k.text}</span></li>)}
    </ul>
  );
}
