import { useCallback, useEffect, useRef, useState } from "react";

import { api } from "../api.js";
import { go } from "../router.js";
import { BaseSkills } from "./CharactersTab.jsx";

// Phase 3: seats (7.6), messages and /roll, the own sheet. The Master's replies arrive in Phase 4;
// until the WebSocket of Phase 6 the transcript is polled every 5 seconds.

const NAME_KEY = "aimaster.display_name";

export default function MatchPage({ matchId, isAdmin, fail }) {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(null);
  const [seats, setSeats] = useState(null);
  const [spectator, setSpectator] = useState(false);
  const [picking, setPicking] = useState(false);
  const [messages, setMessages] = useState([]);
  const [sheet, setSheet] = useState(null);
  const lastId = useRef(0);

  useEffect(() => {
    setInfo(null);
    lastId.current = 0;
    setMessages([]);
    api.getMatch(matchId).then(setInfo).catch((err) => setError(err.message));
  }, [matchId]);

  const loadSeats = useCallback(async () => {
    try {
      setSeats(await api.seats(matchId));
      setSpectator(false);
    } catch (err) {
      // The admin who never joined with an invite watches as a spectator.
      if (isAdmin && err.status === 403) {
        setSeats(await api.seatsAsAdmin(matchId));
        setSpectator(true);
      } else fail(err);
    }
  }, [matchId, isAdmin, fail]);

  const poll = useCallback(async () => {
    try {
      const res = spectator ? await api.messagesAsAdmin(matchId, lastId.current) : await api.messages(matchId, lastId.current);
      if (res.messages.length) {
        lastId.current = res.messages.at(-1).id;
        setMessages((prev) => [...prev, ...res.messages.filter((m) => !prev.some((p) => p.id === m.id))]);
      }
    } catch {
      /* next poll retries */
    }
  }, [matchId, spectator]);

  const mine = seats?.my_character_id ?? null;
  const loadSheet = useCallback(async () => {
    if (!mine) return setSheet(null);
    try {
      setSheet(await api.characterView(matchId, mine));
    } catch (err) {
      fail(err);
    }
  }, [matchId, mine, fail]);

  useEffect(() => {
    if (info) loadSeats();
  }, [info, loadSeats]);
  useEffect(() => {
    if (!seats) return;
    poll();
    const t = setInterval(() => {
      poll();
      loadSeats();
    }, 5000);
    return () => clearInterval(t);
  }, [seats === null, poll]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    loadSheet();
  }, [loadSheet, messages.length]);
  useEffect(() => {
    if (seats && !mine && !spectator) setPicking(true);
  }, [seats, mine, spectator]);

  if (error) return <div className="empty-state"><h2>Partita non disponibile</h2><p>{error}</p></div>;
  if (!info || !seats) return <div className="empty-state"><p>Caricamento…</p></div>;

  const myChar = seats.characters.find((ch) => ch.id === mine);
  const colors = Object.fromEntries(seats.characters.map((ch) => [ch.id, ch.color]));

  return (
    <div className="match-layout">
      <div className="chat-view">
        <div className="panel-head padded">
          <div>
            <button className="link-btn" onClick={() => go(`/campaign/${info.campaign.campaign_id}`)}>← {info.campaign.title}</button>
            <h2>{info.match.title}</h2>
            <p>{spectator ? "Guardi come admin: per giocare entra con un link d'invito." : myChar ? `Giochi ${myChar.name}.` : "Scegli un personaggio per giocare."}</p>
          </div>
          {!spectator && <button onClick={() => setPicking(true)}>{mine ? "Cambia personaggio" : "Scegli il personaggio"}</button>}
        </div>
        <Transcript messages={messages} colors={colors} />
        <Composer
          matchId={matchId}
          disabledReason={spectator ? "Sei spettatore." : !mine ? "Scegli un personaggio per scrivere." : null}
          onSent={(msgs) => {
            lastId.current = Math.max(lastId.current, ...msgs.map((m) => m.id));
            setMessages((prev) => [...prev, ...msgs]);
          }}
          fail={fail}
        />
      </div>
      <aside className="side-panel">
        <SeatsList seats={seats} isAdmin={isAdmin} matchId={matchId} reload={loadSeats} fail={fail} />
        {sheet && <SheetPanel sheet={sheet} />}
        {isAdmin && <AdminState matchId={matchId} seats={seats} fail={fail} onDone={poll} />}
      </aside>
      {picking && !spectator && (
        <SeatPicker
          matchId={matchId}
          seats={seats}
          onClose={mine ? () => setPicking(false) : null}
          onDone={async (res) => {
            setSeats(res);
            setPicking(false);
            await poll();
          }}
          fail={fail}
        />
      )}
    </div>
  );
}

function Transcript({ messages, colors }) {
  const end = useRef(null);
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);
  return (
    <div className="messages">
      {messages.length === 0 && <div className="empty-state small"><p>Ancora nessun messaggio. Il Master risponderà dalla Fase 4.</p></div>}
      {messages.map((m) =>
        m.role === "system" ? (
          <div key={m.id} className="system-line">{m.content}</div>
        ) : (
          <div key={m.id} className={`message ${m.role}`} style={{ borderLeftColor: colors[m.character_id] ?? "#6d5bd0" }}>
            <div className="message-head">
              <strong style={{ color: colors[m.character_id] }}>{m.display_name ?? "Master"}</strong>
              <small>{new Date(m.created_at).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}</small>
            </div>
            <div className="message-body">{m.content}</div>
          </div>
        ),
      )}
      <div ref={end} />
    </div>
  );
}

function Composer({ matchId, disabledReason, onSent, fail }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      const res = await api.postMessage(matchId, text);
      setText("");
      onSent(res.messages);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="composer">
      <div className="mode-switch">
        <span className="mode-hint">
          {disabledReason ?? "Tiri: /roll 1d6+2 · /roll Stealth · /roll Spot Hidden difficile bonus · /roll 1d10+@abilita.dodge"}
        </span>
      </div>
      <div className="input-row">
        <textarea
          rows={2}
          value={text}
          disabled={!!disabledReason || busy}
          placeholder={disabledReason ?? "Cosa fa il tuo personaggio?"}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
        />
        <button className="primary" onClick={send} disabled={!!disabledReason || busy || !text.trim()}>Invia</button>
      </div>
    </div>
  );
}

function SeatPicker({ matchId, seats, onClose, onDone, fail }) {
  const [name, setName] = useState(localStorage.getItem(NAME_KEY) ?? "");
  const mine = seats.my_character_id;
  const claim = async (ch) => {
    if (!name.trim()) return fail(new Error("Scrivi il tuo nome"));
    if (mine && !window.confirm(`Lasci il tuo personaggio attuale per ${ch.name}?`)) return;
    localStorage.setItem(NAME_KEY, name.trim());
    try {
      onDone(await api.claimSeat(matchId, ch.id, name.trim(), !!mine));
    } catch (err) {
      fail(err);
    }
  };
  return (
    <div className="modal-backdrop">
      <div className="modal">
        <div className="card-title">
          <h2>Scegli il tuo personaggio</h2>
          {onClose && <button onClick={onClose}>Chiudi</button>}
        </div>
        <label className="field-row">
          <span>Il tuo nome</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Come ti vedono gli altri" maxLength={40} />
        </label>
        {seats.characters.length === 0 && <p className="muted">Nessun personaggio disponibile: l'admin deve importarli.</p>}
        <div className="cards">
          {seats.characters.map((ch) => {
            const taken = ch.seat && !ch.seat.mine;
            return (
              <button key={ch.id} className="card card-btn" disabled={!!taken} onClick={() => claim(ch)} style={{ borderLeft: `4px solid ${ch.color}` }}>
                <div className="card-title">
                  <strong>{ch.name}</strong>
                  {ch.seat ? <span className="tag">{ch.seat.mine ? "tuo" : ch.seat.display_name}</span> : <span className="tag ok">libero</span>}
                </div>
                <div className="card-meta">{ch.concept || "—"}{ch.verified ? "" : " · scheda non verificata"}</div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function SeatsList({ seats, isAdmin, matchId, reload, fail }) {
  const taken = seats.characters.filter((ch) => ch.seat);
  return (
    <section>
      <h3 className="review-title">Al tavolo</h3>
      {taken.length === 0 && <p className="muted">Nessuno.</p>}
      {taken.map((ch) => (
        <div key={ch.id} className="invite-row">
          <span><strong style={{ color: ch.color }}>{ch.name}</strong> <small className="muted">{ch.seat.display_name}</small></span>
          {(ch.seat.mine || isAdmin) && (
            <button
              className="danger-text"
              onClick={async () => {
                try {
                  await api.releaseSeat(matchId, ch.id, !ch.seat.mine);
                  await reload();
                } catch (err) {
                  fail(err);
                }
              }}
            >
              {ch.seat.mine ? "Lascia" : "Libera"}
            </button>
          )}
        </div>
      ))}
    </section>
  );
}

function SheetPanel({ sheet }) {
  return (
    <section>
      <h3 className="review-title">La tua scheda</h3>
      <div className="prose small-prose">{sheet.render}</div>
      {sheet.base_skills?.length > 0 && <BaseSkills skills={sheet.base_skills} />}
      {sheet.history.length > 0 && (
        <details className="sub-card">
          <summary>Cambiamenti ({sheet.history.length})</summary>
          {sheet.history.map((h, i) => (
            <div key={i} className="muted">
              {h.key}: {h.old_json ?? "—"} → {h.new_json} <em>({h.reason ?? h.source})</em>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}

/** The admin changes a dynamic value by hand (7.3): validated and announced by the server. */
function AdminState({ matchId, seats, fail, onDone }) {
  const seated = seats.characters.filter((ch) => ch.seat);
  const [form, setForm] = useState({ character: "", key: "", value: "", reason: "" });
  if (seated.length === 0) return null;
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    try {
      const n = Number(form.value);
      await api.setCharacterState(matchId, form.character, form.key, Number.isFinite(n) && form.value.trim() !== "" ? n : form.value, form.reason);
      setForm({ ...form, value: "", reason: "" });
      await onDone();
    } catch (err) {
      fail(err);
    }
  };
  return (
    <form className="extension-form" onSubmit={submit}>
      <h3 className="review-title">Admin: cambia un valore</h3>
      <select value={form.character} onChange={set("character")} required>
        <option value="">Personaggio…</option>
        {seated.map((ch) => <option key={ch.id} value={ch.id}>{ch.name}</option>)}
      </select>
      <input value={form.key} onChange={set("key")} placeholder="Campo, per esempio derivati.hp" required />
      <input value={form.value} onChange={set("value")} placeholder="Nuovo valore" required />
      <input value={form.reason} onChange={set("reason")} placeholder="Motivo" required />
      <button className="primary" type="submit">Applica</button>
    </form>
  );
}
