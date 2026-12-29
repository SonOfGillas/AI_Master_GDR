import { useState } from "react";

import { firstShown, groupNames, groupState, lightOf } from "./tableNow.js";

/** The old messages stay closed (Riccardo, 29/12/2026): thirty more at each click. */
export function useRecent(messages) {
  const [more, setMore] = useState(0);
  const from = firstShown(messages, more);
  return { shown: from ? messages.slice(from) : messages, earlier: from ? <button type="button" className="earlier" onClick={() => setMore(more + 30)}>Mostra i messaggi precedenti ({from})</button> : null };
}

/** Where and when the story is. */
export function PlaceBanner({ place, time }) {
  if (!place && !time) return null;
  return (
    <div className={`story-banner ${lightOf(time)}`} aria-label="Dove e quando siete">
      <strong>{place || "Luogo da scoprire"}</strong>
      {time && <small>{time}</small>}
    </div>
  );
}

/** The party is divided: each group, where it is, and which one is playing. */
export function GroupBar({ groups, running }) {
  if (groups.length < 2) return null;
  return (
    <section className="group-bar" aria-label="Gruppi separati">
      <h3>Siete in {groups.length} gruppi</h3>
      <ul>
        {groups.map((g, i) => (
          <li key={i} className={`${g.playing ? "playing" : ""} ${g.busy ? "busy" : ""}`}>
            <strong>{groupNames(g)}</strong>
            <span>{[g.place, g.time].filter(Boolean).join(" · ")}</span>
            <em>{groupState(g, running)}</em>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Something long was asked: how long it takes, and yes or no from who wants to do it. */
export function LongAsk({ asks, disabled, onAnswer }) {
  const mine = asks.find((a) => a.mine && !a.yes);
  if (!mine) return null;
  return (
    <section className="long-ask" aria-label="Richiede tempo">
      <p><strong>{mine.what ? mine.what.replace(/^./, (c) => c.toUpperCase()) : "Quello che vuoi fare"}</strong>: ci vogliono {mine.time}{mine.until ? `, fino ${/^\d|^al/.test(mine.until) ? "" : "a "}${mine.until}` : ""}. Intanto gli altri possono fare altro, e tu torni in gioco quando hai finito.</p>
      <div className="row-actions">
        <button type="button" className="primary" disabled={disabled} onClick={() => onAnswer(true)}>Sì, lo faccio</button>
        <button type="button" disabled={disabled} onClick={() => onAnswer(false)}>No, ci ripenso</button>
      </div>
    </section>
  );
}

/** I am at something long: until when, and the way out. */
export function BusyNote({ busy, disabled, onStop }) {
  if (!busy) return null;
  const stop = () => window.confirm("Se smetti adesso non è finito e non ottieni niente. Vuoi smettere?") && onStop();
  return (
    <section className="long-ask" aria-label="Sei impegnato">
      <p><strong>{busy.what ? busy.what.replace(/^./, (c) => c.toUpperCase()) : "Hai da fare"}</strong>: ne hai fino {/^\d|^al/.test(busy.until) ? "" : "a "}{busy.until}. Intanto giocano gli altri: torni in gioco quando arrivano a quell&apos;ora.</p>
      <div className="row-actions"><button type="button" disabled={disabled} onClick={stop}>Smetti prima</button></div>
    </section>
  );
}

/** The switch above the writing box, the same in both games. */
export function ModeSwitch({ mode, onMode, extra = null, hint }) {
  return (
    <div className="mode-switch">
      <div className="segmented" role="group" aria-label="Come scrivi">
        <button type="button" aria-pressed={mode === "narrative"} className={mode === "narrative" ? "active" : ""} onClick={() => onMode("narrative")}>In gioco</button>
        <button type="button" aria-pressed={mode === "oog"} className={mode === "oog" ? "active" : ""} onClick={() => onMode("oog")}>Fuori gioco</button>
        {extra}
      </div>
      <span className="mode-hint">{hint}</span>
    </div>
  );
}
export function PassButton({ disabled, onClick, title = "Rispondi al Master senza fare niente: conta come la tua risposta a questo giro" }) {
  return (
    <button type="button" className="pass-btn" onClick={onClick} disabled={disabled} title={title}>
      <span className="pass-icon" aria-hidden="true">⏸</span>
      <span>Non faccio nulla</span>
    </button>
  );
}
