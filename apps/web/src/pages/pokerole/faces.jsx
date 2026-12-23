import { useEffect, useState } from "react";

import { api } from "../../api.js";
import { search } from "./data.js";
import "./faces.css";

// The faces of people: sprites drawn by the artists of Pokémon Showdown, shown as they are and with their names.

const kept = new Map();
/** The same few faces come back at every message: each is asked for once. */
function spriteUrl(campaignId, key) {
  const at = `${campaignId}/${key}`;
  if (!kept.has(at)) kept.set(at, api.pokerole(campaignId).spriteUrl(key).catch((e) => { kept.delete(at); throw e; }));
  return kept.get(at);
}
export const credit = (face) => `Disegno di ${face.artist ?? "Pokémon Showdown"}`;

/** `face`: { key, artist }. Without one, or while it is on its way, the initial of the name. */
export function Face({ campaignId, face, name, className = "" }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    setUrl(null);
    if (!face) return undefined;
    let live = true;
    spriteUrl(campaignId, face.key).then((u) => live && setUrl(u), () => {});
    return () => {
      live = false;
    };
  }, [campaignId, face?.key]);
  return (
    <span className={`pk-face ${className}`} title={face ? `${name} · ${credit(face)}` : name}>
      {url ? <img src={url} alt={name} /> : <span aria-hidden="true">{name.slice(0, 1)}</span>}
    </span>
  );
}

const SEX = [["", "Tutti"], ["f", "Femminili"], ["m", "Maschili"]];

/** Every face a trainer can take, with who drew it. */
export function FacePicker({ campaignId, value, onChange, name }) {
  const [list, setList] = useState(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [sex, setSex] = useState("");
  useEffect(() => {
    let live = true;
    api.pokerole(campaignId).sprites().then((d) => live && setList(d.sprites), () => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [campaignId]);
  if (failed || list?.length === 0) return null;
  const found = search((list ?? []).map((s) => ({ ...s, name: s.label })), query, {}).filter((s) => !sex || !s.sex || s.sex === "x" || s.sex === sex);
  const now = list?.find((s) => s.key === value);
  return (
    <fieldset className="pk-faces">
      <legend>Aspetto (facoltativo)</legend>
      <div className="pk-face-now">
        <Face campaignId={campaignId} face={now} name={name || "?"} className="big" />
        <p>{now ? <><strong>{now.label}</strong><small className="muted">{credit(now)}</small></> : <span className="muted">Nessuno scelto: si vede l&apos;iniziale del nome.</span>}</p>
        {now && <button type="button" onClick={() => onChange(null)}>Togli</button>}
      </div>
      <div className="pk-filters">
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cerca un mestiere" aria-label="Cerca un aspetto" />
        <select value={sex} onChange={(e) => setSex(e.target.value)} aria-label="Quali aspetti">{SEX.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
      </div>
      <div className="pk-face-grid">
        {!list && <p className="muted">Carico…</p>}
        {found.map((s) => (
          <button key={s.key} type="button" className={s.key === value ? "active" : ""} aria-pressed={s.key === value} title={credit(s)} onClick={() => onChange(s.key)}>
            <Face campaignId={campaignId} face={s} name={s.label} />
            <span>{s.label}</span>
          </button>
        ))}
        {list && !found.length && <p className="muted">Nessun aspetto con questi filtri.</p>}
      </div>
      <small className="muted">Disegni di Pokémon Showdown: l&apos;autore di ognuno è scritto accanto quando lo scegli.</small>
    </fieldset>
  );
}
