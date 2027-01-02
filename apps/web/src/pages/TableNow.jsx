import { useState } from "react";
import { flushSync } from "react-dom";

import { firstShown, groupNames, groupState, lightOf, STEP } from "./tableNow.js";

/**
 * The page asks the server only for the last messages (Riccardo, 29/12/2026: "serve proprio per ottimizzare il
 * caricamento della pagina e l'uso delle API"), then for one block at each click. `before`: how many are still on the
 * server; `older(id)`: asks for the block before that message, and gives back what puts it in the page.
 */
export function useRecent(messages, before, older, fail) {
  const [more, setMore] = useState(0);
  const [asking, setAsking] = useState(false);
  // Those that came while the page was open are closed too, and open again without asking anybody.
  const from = firstShown(messages, more);
  const hidden = from + before;
  const open = async (e) => {
    let box = e.currentTarget.parentElement;
    while (box && !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
    box ??= document.scrollingElement;
    let put = null;
    if (!from) {
      setAsking(true);
      try {
        put = await older(messages[0].id);
      } catch (err) {
        fail(err);
        return;
      } finally {
        setAsking(false);
      }
    }
    // What was being read stays where it is: the old ones come in above it.
    const below = box.scrollHeight - box.scrollTop;
    flushSync(() => {
      put?.();
      setMore((n) => n + STEP);
    });
    box.scrollTop = box.scrollHeight - below;
  };
  const earlier = hidden > 0 && messages.length ? (
    <div className="earlier">
      <button type="button" onClick={open} disabled={asking} aria-label={`Mostra altri messaggi precedenti: ${hidden} nascosti`}>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3.5 10 8 5.5l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
        {asking ? "Carico…" : "Messaggi precedenti"}
        <span>{hidden}</span>
      </button>
    </div>
  ) : null;
  return { shown: from ? messages.slice(from) : messages, earlier };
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

/** Now and then Luck may come back (Call of Cthulhu, p. 99): the player rolls when they like, nothing waits for it. */
export function LuckRecovery({ luck, onRoll }) {
  const [busy, setBusy] = useState(false);
  const roll = () => { setBusy(true); Promise.resolve(onRoll()).finally(() => setBusy(false)); };
  return (
    <section className="long-ask luck-ask" aria-label="Recupero della Fortuna">
      <p>🍀 <strong>Puoi recuperare Fortuna.</strong> Si tira 1d100: {luck == null ? "se supera la tua Fortuna" : <>se supera <strong>{luck}</strong>, la tua Fortuna di adesso</>}, guadagni 1d10 punti. Non perdi niente se va male.</p>
      <div className="row-actions"><button type="button" className="primary" disabled={busy} onClick={roll}>Tira il recupero</button></div>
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
