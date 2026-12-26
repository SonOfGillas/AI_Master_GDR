import { useCallback, useEffect, useRef, useState } from "react";

import { api } from "../api.js";
import "./intro.css";

const THINKING_MS = 2_000;
const LENGTH = 600;

/**
 * The talk with the Master before playing (Riccardo, 26/12/2026): the setting without spoilers, and where one's character
 * starts. The same in every game. It opens by itself the first time; closed, a bar keeps it at hand until it is settled.
 * `stamp` changes when the match does (the story begins, a new character): then it is read again.
 */
export default function Intro({ matchId, who, name, stamp, onSettled, fail }) {
  const [v, setV] = useState(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const asked = useRef(null);

  const act = useCallback(async (body) => {
    setBusy(true);
    try {
      const { intro } = await api.introDo(matchId, body);
      setV(intro);
      return intro;
    } catch (err) {
      // Someone moved on meanwhile: the page shows how things are.
      if (err.status === 409) api.intro(matchId).then((d) => setV(d.intro), () => {});
      else fail(err);
      return null;
    } finally {
      setBusy(false);
    }
  }, [matchId, fail]);

  useEffect(() => {
    let gone = false;
    // A server of before does not know the question: then there is no talk.
    api.intro(matchId).then(({ intro }) => {
      if (gone) return;
      setV(intro);
      if (!intro?.open || asked.current === intro.who || ["done", "skipped"].includes(intro.status)) return;
      asked.current = intro.who;
      setOpen(true);
      if (!intro.status) act({ do: "open" });
    }, () => {});
    return () => { gone = true; };
  }, [matchId, who, stamp, act]);

  const thinking = v?.status === "thinking";
  useEffect(() => {
    if (!thinking) return undefined;
    const t = setInterval(() => document.visibilityState === "visible" && api.intro(matchId).then((d) => setV(d.intro), () => {}), THINKING_MS);
    return () => clearInterval(t);
  }, [thinking, matchId]);

  if (!v || v.who !== who || !v.open) return null;
  const settled = v.status === "done" || v.status === "skipped";
  const settle = (what) => act({ do: what }).then((x) => {
    if (!x) return;
    setOpen(what === "accept");
    onSettled?.();
  });
  return (
    <>
      <div className={`intro-bar ${settled ? "settled" : ""}`}>
        <p>{v.status === "done" ? <><strong>{name} parte da qui:</strong> {v.start.luogo}</> : v.status === "skipped" ? `Il punto di partenza di ${name} lo decide il Master.` : `Decidi con il Master da dove parte ${name}.`}</p>
        <button type="button" onClick={() => { setOpen(true); if (!v.status) act({ do: "open" }); }}>{settled ? "Rivedi" : v.lines.length ? "Riprendi il dialogo" : "Parla con il Master"}</button>
      </div>
      {open && <Talk v={v} name={name} busy={busy} act={act} settle={settle} onClose={() => setOpen(false)} />}
    </>
  );
}

function Talk({ v, name, busy, act, settle, onClose }) {
  const box = useRef(null);
  const end = useRef(null);
  const [text, setText] = useState("");
  useEffect(() => {
    const d = box.current;
    if (!d.open) d.showModal();
    return () => d.close();
  }, []);
  // The newest message from its first line, so that a long one is read from the top.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [v.lines.length, v.status]);
  const thinking = v.status === "thinking";
  const done = v.status === "done";
  const start = done ? v.start : v.offer;
  const say = async (words) => {
    if (words.trim() && await act({ do: "say", text: words.trim() })) setText("");
  };
  return (
    <dialog ref={box} className="intro" aria-labelledby="intro-title" onCancel={onClose} onClose={onClose}>
      <header>
        <div>
          <h2 id="intro-title">L&apos;inizio di {name}</h2>
          <p>Solo tu e il Master. Decidete da dove parte il tuo personaggio.</p>
        </div>
        <button type="button" onClick={onClose}>Chiudi</button>
      </header>
      <div className="intro-lines" role="log" aria-live="polite">
        {v.lines.map((l, i) => (
          <div key={i} ref={i === v.lines.length - 1 ? end : null} className={`intro-line ${l.who}`}>
            <small>{l.who === "master" ? "Master" : "Tu"}</small>
            {l.text.split(/\n+/).map((p, k) => <p key={k}>{p}</p>)}
          </div>
        ))}
        {thinking && <p className="intro-wait" role="status">{v.lines.length ? "Il Master ci pensa…" : "Il Master rilegge la storia e la tua scheda. Può volerci un minuto…"}</p>}
        {v.status === "failed" && (
          <div className="intro-wait" role="alert">
            <p>Il Master non è riuscito a rispondere.</p>
            <button type="button" disabled={busy} onClick={() => act({ do: "retry" })}>Riprova</button>
          </div>
        )}
      </div>
      <footer>
        {start && !thinking && (
          <section className="intro-start" aria-label="Punto di partenza">
            <small>{done ? "Punto di partenza deciso" : "Il Master propone"}</small>
            <strong>{start.luogo}</strong>
            <p>{start.situazione}</p>
            {start.legame && <p>{start.legame}</p>}
            {start.sa.length > 0 && <><p>{name} sa già:</p><ul>{start.sa.map((x) => <li key={x}>{x}</li>)}</ul></>}
            {!done && <button type="button" className="primary" disabled={busy} onClick={() => settle("accept")}>Va bene, parto da qui</button>}
          </section>
        )}
        {!thinking && !done && v.choices.length > 0 && (
          <div className="intro-choices">{v.choices.map((c) => <button key={c} type="button" disabled={busy} onClick={() => say(c)}>{c}</button>)}</div>
        )}
        {v.status !== "failed" && v.left > 0 && (
          <form onSubmit={(e) => { e.preventDefault(); say(text); }}>
            <textarea rows={2} maxLength={LENGTH} value={text} disabled={thinking} onChange={(e) => setText(e.target.value)} aria-label="Scrivi al Master"
              placeholder={done ? "Vuoi cambiare qualcosa? Scrivilo qui" : start ? "Oppure scrivi che cosa cambieresti" : "Scrivi la tua idea, o fai una domanda"}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); say(text); } }} />
            <button className={start && !done ? "" : "primary"} disabled={busy || thinking || !text.trim()}>Invia</button>
          </form>
        )}
        {!done && v.status !== "skipped" && <button type="button" className="link-btn" disabled={busy} onClick={() => settle("skip")}>Lascia decidere al Master</button>}
      </footer>
    </dialog>
  );
}
