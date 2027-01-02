import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";

import { api, playerKey } from "../api.js";
import { gameOf } from "../games.js";
import { absoluteLink, go } from "../router.js";
import { suggest } from "../rollSuggest.js";
import CharacterSheet from "./CharacterSheet.jsx";
import Diary from "./Diary.jsx";
import Intro from "./Intro.jsx";
import MemoryPanel from "./MemoryPanel.jsx";
import RollCard from "./RollCard.jsx";
import { groupsOf, offStage, ownGroup, stillBefore } from "./tableNow.js";
import { GrowthCard, ScenarioEnd, SkillGrowth } from "./Growth.jsx";
import { BusyNote, GroupBar, LongAsk, LuckRecovery, PlaceBanner, useRecent } from "./TableNow.jsx";

// Loaded only by who opens a Pokérole match.
const PokeroleMatch = lazy(() => import("./pokerole/PokeroleMatch.jsx"));

// Seats (7.6), messages and /roll, the own sheet; Phase 4: the Master's turn with its lock, the rolls
// it asks for, undo and regenerate, out of game, the diary. Until the WebSocket of Phase 6 the
// transcript is polled: every 5 seconds, every 1.5 while the Master is answering.

const NAME_KEY = "aimaster.display_name";

export default function MatchPage({ matchId, isAdmin, fail }) {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(null);
  const [seats, setSeats] = useState(null);
  const [spectator, setSpectator] = useState(false);
  // The admin can always watch any match as a spectator, even when this browser also plays in it
  // (Riccardo, 20/12/2026). Remembered per match for this browser session.
  const watchKey = `aimaster.watch.${matchId}`;
  const [watching, setWatching] = useState(() => sessionStorage.getItem(watchKey) === "1");
  const setWatch = (on) => {
    if (on) sessionStorage.setItem(watchKey, "1");
    else sessionStorage.removeItem(watchKey);
    lastId.current = 0;
    setWatching(on);
  };
  const [picking, setPicking] = useState(false);
  const [messages, setMessages] = useState([]);
  const [sheet, setSheet] = useState(null);
  const [pane, setPane] = useState("chat"); // phone only: chat, or sheet and seats
  const [side, setSide] = useState("sheet"); // sheet, diary, memory (admin)
  const [turn, setTurn] = useState(null);
  const [combat, setCombat] = useState(null);
  const [chase, setChase] = useState(null);
  const [round, setRound] = useState(null);
  const [now, setNow] = useState(null); // where and when each group is (tableNow.js)
  const [before, setBefore] = useState(0); // older messages still on the server
  const listed = useRef([]);
  const lastId = useRef(0);
  const rollsRev = useRef(0);

  /** New messages are appended; a roll whose choice changed replaces the one on its message. */
  const merge = useCallback((msgs = [], rolls = [], hidden = []) => {
    if (msgs.length) lastId.current = Math.max(lastId.current, ...msgs.map((m) => m.id));
    const join = (prev) => {
      const byMsg = new Map(rolls.map((r) => [r.message_id, r]));
      const gone = new Set(hidden);
      const next = prev.filter((m) => !gone.has(m.id)).map((m) => (byMsg.has(m.id) ? { ...m, roll: byMsg.get(m.id) } : m));
      const known = new Set(next.map((m) => m.id));
      return [...next, ...msgs.filter((m) => !known.has(m.id))].sort((a, b) => a.id - b.id);
    };
    listed.current = join(listed.current);
    setMessages(listed.current);
  }, []);
  /** An answer that says how many come before it: at the opening, and with each older block. */
  const place = useCallback((res) => {
    const had = listed.current;
    setBefore((n) => stillBefore(n, had, res));
    merge(res.messages, res.rolls, res.hidden);
  }, [merge]);

  useEffect(() => {
    setInfo(null);
    lastId.current = 0;
    rollsRev.current = 0;
    listed.current = [];
    setMessages([]);
    setBefore(0);
    setTurn(null);
    setCombat(null);
    setChase(null);
    setRound(null);
    api.getMatch(matchId).then(setInfo).catch((err) => setError(err.message));
  }, [matchId]);

  const loadSeats = useCallback(async () => {
    try {
      if (isAdmin && watching) {
        setSeats(await api.seatsAsAdmin(matchId));
        setSpectator(true);
        return;
      }
      setSeats(await api.seats(matchId));
      setSpectator(false);
    } catch (err) {
      // The admin who never joined with an invite watches as a spectator.
      if (isAdmin && err.status === 403) {
        setSeats(await api.seatsAsAdmin(matchId));
        setSpectator(true);
      } else fail(err);
    }
  }, [matchId, isAdmin, watching, fail]);

  const poll = useCallback(async () => {
    try {
      const res = spectator
        ? await api.messagesAsAdmin(matchId, lastId.current, rollsRev.current)
        : await api.messages(matchId, lastId.current, rollsRev.current);
      rollsRev.current = Math.max(rollsRev.current, res.rolls_rev ?? 0);
      place(res);
      setTurn(res.turn ?? null);
      setCombat(res.combat ?? null);
      setChase(res.chase ?? null);
      setRound(res.round ?? null);
      setNow(res.table ?? null);
    } catch {
      /* next poll retries */
    }
  }, [matchId, spectator, place]);
  const older = useCallback(async (id) => {
    const res = await api.older(matchId, id, !spectator);
    return () => place(res);
  }, [matchId, spectator, place]);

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
    if (info && gameOf(info.match) === "coc7") loadSeats();
  }, [info, loadSeats]);
  const running = turn?.status === "running";
  const groups = groupsOf(now?.groups, spectator ? null : seats?.characters?.find((s) => s.id === mine)?.name);
  const here = ownGroup(groups);
  const myAsk = spectator ? null : now?.long?.find((l) => l.asks.some((a) => a.character_id === mine && !a.yes));
  const myBusy = spectator ? null : groups.find((g) => g.mine)?.busy ?? null;
  // Once the story has begun the Master asks for the rolls (the server refuses the others).
  const lastAsked = [...messages].reverse().find((m) => m.role === "master");
  const started = !!lastAsked;
  // An undo may take away all that was here: what comes before it is asked for.
  const first = messages[0]?.id;
  useEffect(() => {
    if (before && !started) older(first ?? lastId.current + 1).then((put) => put(), () => {});
  }, [before, started, first, older]);
  useEffect(() => {
    if (!seats) return;
    poll();
    let n = 0;
    // A page nobody is looking at asks for nothing; it catches up as soon as it is seen again.
    const seen = () => document.visibilityState === "visible" && poll();
    document.addEventListener("visibilitychange", seen);
    const t = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      poll();
      if (++n % (running ? 4 : 1) === 0) loadSeats();
    }, running ? 1500 : 5000);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", seen);
    };
  }, [seats === null, poll, running]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    loadSheet();
  }, [loadSheet, messages.at(-1)?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (seats && !mine && !spectator) setPicking(true);
  }, [seats, mine, spectator]);

  if (error) return <div className="empty-state"><h2>Partita non disponibile</h2><p>{error}</p></div>;
  if (info && gameOf(info.match) === "pokerole3") return <Suspense fallback={<div className="empty-state"><p>Caricamento…</p></div>}><PokeroleMatch info={info} isAdmin={isAdmin} fail={fail} /></Suspense>;
  if (!info || !seats) return <div className="empty-state"><p>Caricamento…</p></div>;

  const myChar = seats.characters.find((ch) => ch.id === mine);
  const colors = Object.fromEntries(seats.characters.map((ch) => [ch.id, ch.color]));

  // Which game and match, who I play, the admin's controls. On a phone it sits in "Scheda e tavolo",
  // so that the chat has all the room (Riccardo, 21/12/2026).
  const matchHead = (
          <div>
            <button className="link-btn" onClick={() => go(`/campaign/${info.campaign.campaign_id}`)}>← {info.campaign.title}</button>
            <h2>{info.scenario ? info.scenario.title : info.match.title}</h2>
            {/* Which scenario, and which instance of it this match is (Riccardo, 20/12/2026). */}
            <div className="match-where">
              {info.scenario ? (
                <>
                  <span>Scenario: <strong>{info.scenario.title}</strong></span>
                  <span>Partita: <strong>{info.match.title}</strong></span>
                </>
              ) : (
                <span className="warn">Partita «{info.match.title}» senza scenario: il Master improvvisa.</span>
              )}
            </div>
            <p>
              {spectator ? (watching ? "Guardi come admin, da spettatore." : "Guardi come admin: per giocare entra con un link d'invito.") : myChar ? `Giochi ${myChar.name}.` : "Scegli un personaggio per giocare."}
              {isAdmin && (spectator && !watching ? null : (
                <button className="link-btn watch-toggle" onClick={() => setWatch(!watching)}>
                  {watching ? "Torna a giocare" : "Guarda da spettatore"}
                </button>
              ))}
            </p>
            {isAdmin && !turn && (
              <MatchStart info={info} matchId={matchId} seats={seats} fail={fail}
                onChanged={async () => { setInfo(await api.getMatch(matchId)); await poll(); }} />
            )}
          </div>
  );

  return (
    <div className="match-layout" data-pane={pane}>
      {/* Phone: the game's name and a back arrow in place of the app's bar (Riccardo, 21/12/2026). */}
      <header className="match-mobile-bar">
        <button className="back-btn" onClick={() => go(`/campaign/${info.campaign.campaign_id}`)} aria-label="Torna al gioco">←</button>
        {/* The scenario's name, or the match's when it has none (Riccardo, 21/12/2026). */}
        <strong>{info.scenario ? info.scenario.title : info.match.title}</strong>
      </header>
      <div className="match-tabs" role="tablist">
        <button className={pane === "chat" ? "active" : ""} onClick={() => setPane("chat")}>Chat</button>
        <button className={pane === "side" ? "active" : ""} onClick={() => setPane("side")}>{mine ? "Scheda e tavolo" : "Tavolo"}</button>
      </div>
      <div className="chat-view">
        <div className="panel-head padded match-head-desktop">
          {matchHead}
        </div>
        {here && <PlaceBanner place={here.place} time={here.time} />}
        <GroupBar groups={groups} running={running} />
        {!spectator && myChar && !myChar.fallen && !picking && <Intro matchId={matchId} who={myChar.id} name={myChar.name} stamp={`${turn?.id ?? ""}/${myChar.entry ?? ""}/${info.match.scenario_id ?? ""}`} onSettled={loadSeats} fail={fail} />}
        {combat && <CombatBar combat={combat} me={myChar} colors={colors} />}
        {!combat && chase && <ChaseBar chase={chase} me={myChar} colors={colors} />}
        <Transcript messages={messages} before={before} older={older} colors={colors} mine={spectator ? null : mine} myName={spectator ? null : myChar?.name} matchId={matchId} fail={fail}
          luck={sheet?.luck_key ? sheet.state?.[sheet.luck_key] ?? null : null}
          onDecided={(res) => { merge(res.messages, [res.roll]); loadSheet(); poll(); }}
          turn={turn} isAdmin={isAdmin} spectator={spectator}
          onTurn={async (fn) => {
            try {
              await fn();
              await poll();
            } catch (err) {
              fail(err);
            }
          }} />
        {myAsk && !running && <LongAsk asks={myAsk.asks.map((a) => ({ ...a, mine: a.character_id === mine }))} onAnswer={(yes) => api.postMessage(matchId, yes ? "Sì" : "No").then((res) => { merge(res.messages); if (res.turn !== undefined) setTurn(res.turn); return poll(); }).catch(fail)} />}
        {myBusy && !running && <BusyNote busy={myBusy} onStop={() => api.stopLong(matchId).then(poll).catch(fail)} />}
        {!spectator && mine && now?.luck?.includes(mine) && <LuckRecovery luck={sheet?.luck_key ? sheet.state?.[sheet.luck_key] ?? null : null} onRoll={() => api.recoverLuck(matchId).then((res) => { merge(res.messages); loadSheet(); return poll(); }).catch(fail)} />}
        {!spectator && mine && now?.over && <SkillGrowth growth={sheet?.growth} onRoll={() => api.rollGrowth(matchId).then((res) => { merge(res.messages); loadSheet(); return poll(); }).catch(fail)} />}
        {round && !running && <RoundBar round={round} me={spectator ? null : myChar} isAdmin={isAdmin} matchId={matchId} fail={fail} onDone={poll} />}
        <TurnBar turn={turn} mine={mine} isAdmin={isAdmin} spectator={spectator} matchId={matchId} fail={fail} onDone={poll} />
        {!spectator && myChar?.fallen && <FallenChoice seats={seats} me={myChar} matchId={matchId} fail={fail} onDone={async () => { await loadSeats(); await poll(); }} />}
        {!spectator && myChar?.entry === "pending" && !seats.talking?.includes(mine) && <p className="turn-bar"><span className="dots"><i /><i /><i /></span> Il Master prepara l'arrivo di {myChar.name} nella storia…</p>}
        <Composer
          matchId={matchId}
          isAdmin={isAdmin}
          disabledReason={spectator ? "Sei spettatore." : !mine ? "Scegli un personaggio per scrivere." : combat?.waiting && myChar && combat.order.some((x) => x.tipo === "pg" && x.nome === myChar.name) && combat.waiting !== myChar.name ? `Combattimento: tocca a ${combat.waiting}. Puoi scrivere fuori gioco.` : !combat && chase?.waiting && myChar && chase.order.some((x) => x.tipo === "pg" && x.nome === myChar.name) && chase.waiting !== myChar.name ? `Inseguimento: tocca a ${chase.waiting}. Puoi scrivere fuori gioco.` : myChar?.fallen ? `${myChar.name} è morto: scegli come continuare.` : myBusy ? `${myChar.name} ha da fare. Puoi scrivere fuori gioco.` : myChar?.entry === "pending" ? seats.talking?.includes(mine) ? "Prima decidi con il Master come entri nella storia." : "Il Master prepara il tuo ingresso." : offStage(groups)}
          busyReason={running ? (turn.mode === "god" ? "Il God mode applica la correzione…" : turn.mode === "resume" ? "Il Master riprende la narrazione dopo la correzione…" : turn.mode === "opening" ? "Il Master prepara la sessione e apre la partita (qualche minuto)…" : `Il Master sta rispondendo a ${turn.actor_name ?? "un giocatore"}…`) : null}
          onSent={(res) => {
            merge(res.messages);
            if (res.turn !== undefined) setTurn(res.turn);
          }}
          fail={fail}
          options={sheet?.roll_options}
          modifiers={sheet?.check_modifiers}
          rollAllowed={!started || !!lastAsked?.meta?.roll_requests?.some((r) => r.character_id === mine && !r.done)}
          canPass={started && !!mine && !spectator}
        />
      </div>
      <aside className="side-panel">
        <div className="panel-head padded match-head-mobile">
          {matchHead}
        </div>
        <div className="side-tabs" role="tablist">
          <button className={side === "sheet" ? "active" : ""} onClick={() => setSide("sheet")}>{mine ? "Scheda" : "Tavolo"}</button>
          <button className={side === "diary" ? "active" : ""} onClick={() => setSide("diary")}>Diario</button>
          {isAdmin && <button className={side === "memory" ? "active" : ""} onClick={() => setSide("memory")}>Memoria</button>}
        </div>
        {side === "sheet" && (
          <>
            {sheet && mine ? (
              <>
                <CharacterSheet view={sheet} onChange={spectator ? null : () => setPicking(true)} />
                <MatchItems items={sheet.items ?? []} />
              </>
            ) : !spectator && (
              <section className="cs-empty">
                <p>Non hai ancora un personaggio in questa partita.</p>
                <button className="primary" onClick={() => setPicking(true)}>Scegli il personaggio</button>
              </section>
            )}
            <SeatsList seats={seats} isAdmin={isAdmin} matchId={matchId} reload={loadSeats} fail={fail} />
            {isAdmin && now && <ScenarioEnd over={!!now.over} looksOver={!!now.looks_over} disabled={running} onSet={(over) => api.endScenario(matchId, over).then(() => { loadSheet(); return poll(); }).catch(fail)} />}
            {isAdmin && <AdminState matchId={matchId} seats={seats} fail={fail} onDone={poll} />}
          </>
        )}
        {side === "diary" && <Diary matchId={matchId} refreshKey={turn?.id} fail={fail} />}
        {side === "memory" && isAdmin && <MemoryPanel matchId={matchId} seats={seats} refreshKey={`${turn?.id}-${turn?.status}`} fail={fail} onChanged={poll} />}
      </aside>
      {picking && !spectator && (
        <SeatPicker
          matchId={matchId}
          campaignId={info.match.campaign_id}
          seats={seats}
          onClose={mine ? () => setPicking(false) : null}
          onWatch={isAdmin ? () => { setPicking(false); setWatch(true); } : null}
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

function Transcript({ messages: list, before, older, colors, mine, myName, luck, matchId, onDecided, fail, turn, isAdmin, spectator, onTurn }) {
  const end = useRef(null);
  const { shown: messages, earlier } = useRecent(list, before, older, fail);
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth" });
  }, [list.at(-1)?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const lastMaster = [...messages].reverse().find((m) => m.role === "master");
  // Undo and regenerate: on the Master's last answer, for whoever played that turn or the admin.
  const canUndo = turn && turn.status === "done" && lastMaster?.turn_id === turn.id && (isAdmin || (!spectator && turn.actor_character_id === mine));
  const asAdmin = isAdmin && turn?.actor_character_id !== mine;
  return (
    <div className="messages">
      {earlier}
      {messages.length === 0 && <div className="empty-state small"><p>Ancora nessun messaggio. Scrivi cosa fa il tuo personaggio: il Master risponde.</p></div>}
      {messages.map((m) =>
        m.roll?.reaction ? (
          <ReactionCard key={m.id} message={m} color={colors[m.character_id] ?? "#6d5bd0"} />
        ) : m.roll ? (
          <RollCard key={m.id} message={m} color={colors[m.character_id] ?? "#6d5bd0"} mine={!!mine && m.roll.character_id === mine}
            luck={luck} matchId={matchId} onDecided={onDecided} fail={fail} />
        ) : m.role === "system" && m.meta?.event ? (
          <CombatEvent key={m.id} event={m.meta.event} text={m.content} matchId={matchId} />
        ) : m.role === "system" ? (
          <div key={m.id} className="system-line">{m.content}</div>
        ) : m.role === "master" ? (
          <div key={m.id} className={`message master ${m.meta?.refused ? "refused" : ""}`}>
            <div className="message-head">
              <strong>Master</strong>
              {/* A divided party (Riccardo, 20/12/2026): whose scene this is, from the system's grouping. */}
              {m.meta?.scene_for?.length > 0 && (
                <span className={`tag scene-for ${myName && m.meta.scene_for.includes(myName) ? "mine" : ""}`}
                  title="Il party è diviso: questa scena riguarda solo questi personaggi">
                  Scena di: {m.meta.scene_for.map((n) => (myName && n === myName ? "te" : n)).join(", ")}
                </span>
              )}
              {/* The Master has cut to the other group: theirs is the word now. */}
              {m.meta?.next_for?.length > 0 && (
                <span className={`tag scene-for ${myName && m.meta.next_for.includes(myName) ? "mine" : ""}`} title="La scena passa a loro: gli altri riprendono quando torna il loro turno">
                  Poi: {m.meta.next_for.map((n) => (myName && n === myName ? "te" : n)).join(", ")}
                </span>
              )}
              {m.meta?.refused && <span className="tag warn">fuori dalla storia: azione non possibile</span>}
              {m.meta?.difficult && <span className="tag warn">quasi impossibile</span>}
              <small>{new Date(m.created_at).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}</small>
            </div>
            {/* The story's date and time, kept by the server (Riccardo, 23/12/2026). */}
            {m.meta?.clock && (
              <div className="story-clock">
                <strong>{m.meta.clock.text}</strong>
                {m.meta.clock.passed && <span>{m.meta.clock.passed}</span>}
              </div>
            )}
            <div className="message-body">{m.content}</div>
            {m === lastMaster && m.meta?.roll_requests?.some((r) => !r.done) && (
              <div className="roll-requests">
                {m.meta.roll_requests.filter((r) => !r.done).map((r) =>
                  r.character_id === mine && r.modes?.length ? (
                    <FireModes key={r.args} request={r} onPick={(mode, targets) => onTurn(() => api.attackMode(matchId, mode, targets))} />
                  ) : r.character_id === mine ? (
                    <button key={r.args} className="primary" title={r.purpose || undefined} onClick={() => onTurn(() => api.postMessage(matchId, `/roll ${r.args}${r.purpose ? ` # ${r.purpose}` : ""}`))}>
                      🎲 Tira {r.args}{r.purpose ? ` — ${r.purpose}` : ""}
                    </button>
                  ) : (
                    <span key={r.args} className="tag">Tiro per {r.character_name}: {r.args}{r.purpose ? ` — ${r.purpose}` : ""}</span>
                  ),
                )}
              </div>
            )}
            {m.meta?.reaction_requests?.map((r, i) => (
              <div key={i} className={`reaction ${r.done ? "done" : ""}`}>
                <span>⚔ {r.attacker} attacca {r.character_name}{r.weapon === "firearm" ? " con un'arma da fuoco" : ""}.</span>
                {r.done ? (
                  <small className="muted">{REACTION_IT[r.done.choice]}</small>
                ) : r.character_id === mine ? (
                  <div className="roll-requests">
                    {(r.weapon === "firearm" ? ["cover", "none"] : ["dodge", "fight_back"]).map((choice) => (
                      <button key={choice} className={choice === "none" ? "" : "primary"} onClick={() => onTurn(() => api.react(matchId, m.id, i, choice))}>
                        {REACTION_BUTTON[choice]}
                      </button>
                    ))}
                  </div>
                ) : (
                  <small className="muted">Sceglie {r.character_name}…</small>
                )}
              </div>
            ))}
            {m === lastMaster && canUndo && (
              <div className="turn-actions">
                <button className="link-btn" onClick={() => window.confirm("Annullare l'ultimo turno? Il Master dimentica cosa è successo.") && onTurn(() => api.undoTurn(matchId, asAdmin))}>
                  Annulla turno
                </button>
                <button className="link-btn" onClick={() => onTurn(() => api.regenerateTurn(matchId, asAdmin))}>Rigenera risposta</button>
              </div>
            )}
          </div>
        ) : m.role === "oog_question" || m.role === "oog_answer" ? (
          <div key={m.id} className={`message oog ${m.role}`}>
            <div className="message-head">
              <strong>{m.role === "oog_answer" ? "Master" : m.display_name} <span className="tag">fuori gioco</span></strong>
              <small>{new Date(m.created_at).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}</small>
            </div>
            <div className="message-body">{m.content}</div>
          </div>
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
      {turn?.status === "running" && (
        <div className="message master thinking"><span className="dots"><i /><i /><i /></span> Il Master sta scrivendo…</div>
      )}
      <div ref={end} />
    </div>
  );
}

// Reactions to an attack (rulebook pp. 103–108): melee, dodge or fight back; firearms, dive for cover.
const REACTION_BUTTON = { dodge: "🛡 Schiva", fight_back: "⚔ Contrattacca", cover: "🏃 Mettiti al riparo", none: "Resta allo scoperto" };
const REACTION_IT = { dodge: "Ha schivato.", fight_back: "Ha contrattaccato.", cover: "Si è messo al riparo.", none: "È rimasto allo scoperto." };

/** The outcome of a reaction: the defender's roll, the attacker's, who won (rulebook pp. 103–108). */
const FIRE_MODE = {
  singolo: ["🎯", "Un colpo", "il tiro normale"],
  mira: ["🔭", "Prendi la mira", "spari nel prossimo round con un dado bonus"],
  due_colpi: ["✌", "Due colpi", "un dado penalità su ciascuno"],
  tre_colpi: ["☰", "Tre colpi", "un dado penalità su ciascuno"],
  raffica: ["💥", "Fuoco automatico", "scegli quanti colpi e su chi: un tiro per raffica, ognuna con un dado penalità in più"],
  raffica_breve: ["💢", "Raffica breve", "un tiro per pochi colpi: metà a segno, tutti con un successo estremo"],
};

/** Full auto (rulebook p. 113): the bullets on each target, the volleys they make, the rounds wasted between targets. */
function FullAuto({ fire, onFire, onBack }) {
  const [shots, setShots] = useState(() => Object.fromEntries(fire.bersagli.map((n) => [n, n === fire.bersaglio ? Math.min(fire.volley, fire.colpi) : 0])));
  const chosen = fire.bersagli.filter((n) => shots[n] > 0);
  const total = chosen.reduce((t, n) => t + shots[n], 0);
  const waste = Math.max(0, chosen.length - 1) * fire.metri;
  const volleys = chosen.reduce((t, n) => t + Math.ceil(shots[n] / fire.volley), 0);
  const tooMany = total + waste > fire.colpi;
  return (
    <div className="full-auto">
      <small className="muted">
        Raffiche da {fire.volley} colpi · nell'arma {fire.colpi} colpi · {fire.metri} colpi sprecati per ogni cambio di bersaglio
      </small>
      {fire.bersagli.map((n) => (
        <label key={n} className="fa-row">
          <span>{n}</span>
          <input type="number" min={0} max={fire.colpi} value={shots[n]} onChange={(e) => setShots({ ...shots, [n]: Math.max(0, Number(e.target.value) || 0) })} />
          <small className="muted">colpi</small>
        </label>
      ))}
      <div className="fa-sum">
        {total} colpi in {volleys} raffic{volleys === 1 ? "a" : "he"}{waste ? `, più ${waste} sprecati` : ""}
        {volleys > 1 && <small className="muted"> · dalla seconda raffica un dado penalità in più ciascuna</small>}
        {tooMany && <strong className="ammo-text empty"> · non hai abbastanza colpi</strong>}
      </div>
      <div className="fa-actions">
        <button onClick={onBack}>Indietro</button>
        <button className="primary" disabled={!total || tooMany} onClick={() => onFire(chosen.map((n) => ({ bersaglio: n, colpi: shots[n] })))}>Spara</button>
      </div>
    </div>
  );
}

/** A firearm shot: how to shoot (rulebook p. 112). */
function FireModes({ request, onPick }) {
  const [auto, setAuto] = useState(false);
  if (auto && request.fire) return <FullAuto fire={request.fire} onBack={() => setAuto(false)} onFire={(targets) => onPick("raffica", targets)} />;
  return (
    <div className="fire-modes">
      <small className="muted">Come spari? Prova: {request.args}</small>
      <div className="fire-mode-list">
        {request.modes.map((mode) => (
          <button key={mode} className={mode === "singolo" ? "primary" : ""} onClick={() => (mode === "raffica" && request.fire ? setAuto(true) : onPick(mode))}>
            <span className="fm-icon">{FIRE_MODE[mode]?.[0]}</span>
            <strong>{mode === "raffica_breve" && request.fire?.raffica_fissa ? `Raffica di ${request.fire.raffica_fissa}` : FIRE_MODE[mode]?.[1] ?? mode}</strong>
            <small>{FIRE_MODE[mode]?.[2]}</small>
          </button>
        ))}
      </div>
    </div>
  );
}

const EVENT_LEVEL = { critical: "critico", extreme: "estremo", hard: "difficile", regular: "normale", failure: "fallito", fumble: "disastroso" };

/**
 * A combat message as a card (Riccardo, 20/12/2026): damage, hit points, defenses, misses, maneuvers,
 * the start, the rounds and the end of a fight. The raw text stays as the card's title, for reading back.
 */
/**
 * A handout or a map the Master shows (16.8, Riccardo 21/12/2026): the image in the chat; a tap opens
 * it full size. Downloaded with the player's key: the server gives it only once it was shown here.
 */
function HandoutCard({ matchId, event: e }) {
  const [url, setUrl] = useState(null);
  const [big, setBig] = useState(false);
  const [err, setErr] = useState(null);
  useEffect(() => {
    let gone = false;
    let made = null;
    api.matchImageUrl(matchId, e.image_id).then((u) => {
      made = u;
      if (gone) URL.revokeObjectURL(u);
      else setUrl(u);
    }).catch((x) => setErr(x.message));
    return () => {
      gone = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [matchId, e.image_id]);
  return (
    <div className="handout-card">
      <div className="handout-head"><span className="ce-icon">{e.category === "map" ? "🗺" : "📜"}</span> <strong>{e.category === "map" ? "Mappa" : "Handout"}</strong> <span>{e.label}</span></div>
      {url ? (
        <button className="handout-img" onClick={() => setBig(true)} aria-label={`Apri ${e.label}`}><img src={url} alt={e.label} /></button>
      ) : (
        <p className="muted">{err ? `Immagine non disponibile: ${err}` : "Caricamento…"}</p>
      )}
      {big && url && (
        <div className="handout-full" onClick={() => setBig(false)} role="dialog" aria-label={e.label}>
          <img src={url} alt={e.label} />
          <a className="handout-dl" href={url} download={`${e.label.replace(/[^\w -]+/g, "")}.jpg`} onClick={(ev) => ev.stopPropagation()}>Scarica</a>
        </div>
      )}
    </div>
  );
}

function CombatEvent({ event: e, text, matchId }) {
  if (e.kind === "image") return <HandoutCard matchId={matchId} event={e} />;
  if (e.kind === "god") {
    return (
      <div className="god-event">
        <div className="god-head"><span className="ce-icon">⚡</span> <strong>God mode</strong> <small className="muted">{e.instruction}</small></div>
        <div className="god-body">{text}</div>
      </div>
    );
  }
  if (e.kind === "chase") {
    const title = { start: "Inizia l'inseguimento", end: "Fine dell'inseguimento", round: `Round ${e.round} dell'inseguimento`, established: "L'inseguimento si gioca" }[e.phase];
    if (!title) return <div className="combat-event small chase" title={text}><span className="ce-icon">🏃</span> {text}</div>;
    return (
      <div className={`combat-event phase chase ${e.phase ?? ""}`} title={text}>
        <span className="ce-icon">{e.phase === "end" ? "🏁" : "🏃"}</span>
        <div>
          <strong>{title}</strong>
          <small className="muted">{e.phase === "end" ? e.why : text.replace(/^[^.]*\.\s*/, "")}</small>
        </div>
      </div>
    );
  }
  if (e.kind === "combat") {
    return (
      <div className={`combat-event phase ${e.phase ?? ""}`} title={text}>
        <span className="ce-icon">{e.phase === "end" ? "🏳" : e.phase === "round" ? "⟳" : "⚔"}</span>
        <div>
          <strong>{e.phase === "end" ? "Fine del combattimento" : e.phase === "round" ? `Round ${e.round}` : "Inizia il combattimento"}</strong>
          {e.phase === "start" && e.order && (
            <div className="ce-order">{e.order.map((c, i) => <span key={i} className={`chip ${c.tipo}`}>{c.nome} <small>DES {c.des}</small></span>)}</div>
          )}
          {e.phase === "end" && e.why && <small className="muted">{e.why}</small>}
        </div>
      </div>
    );
  }
  if (e.kind === "damage") {
    // "1d3 (2) + 1d4 (4)": each die with its result.
    const parts = String(e.resolved).split(/\s*\+\s*(?![^(]*\))/);
    return (
      <div className={`combat-event damage ${e.mode}`} title={text}>
        <span className="ce-icon">🩸</span>
        <div className="ce-main">
          <span><strong>{e.attacker}</strong> colpisce <strong>{e.target}</strong> <small className="muted">· {e.weapon}</small></span>
          <div className="ce-dice">
            {parts.map((p, i) => <span key={i} className="die-chip">{p}</span>)}
            {e.mode === "impale" && <span className="tag warn">perforante</span>}
            {e.mode === "max" && <span className="tag warn">danno massimo</span>}
          </div>
        </div>
        <span className="ce-total">−{e.total}<small>PF</small></span>
      </div>
    );
  }
  if (e.kind === "hp" && e.enemy && e.to_pct !== undefined) {
    // An enemy: a bar and its state, never its points (Riccardo, 20/12/2026).
    return (
      <div className={`combat-event hp ${e.down ? "down" : ""}`}>
        <span className="ce-icon">{e.down ? "💀" : "❤"}</span>
        <div className="ce-main">
          <span><strong>{e.who}</strong> <small className="muted">{e.why}</small></span>
          <div className="ce-hp">
            <div className="hp-bar"><i className="lost" style={{ width: `${e.from_pct}%` }} /><i style={{ width: `${e.to_pct}%` }} /></div>
            <span>{e.down ? "a terra" : e.stato}</span>
          </div>
          {e.down && <small className="ce-down">{e.who} è a terra</small>}
        </div>
      </div>
    );
  }
  if (e.kind === "item") {
    // An item found, picked up, built, or lost (Riccardo, 20/12/2026).
    const got = e.action === "prende";
    return (
      <div className={`combat-event item ${got ? "gain" : "loss"}`} title={text}>
        <span className="ce-icon">{got ? "🎒" : "✕"}</span>
        <div className="ce-main">
          <span><strong>{e.who}</strong> {got ? "prende" : "non ha più"} <strong>{e.qty > 1 ? `${e.qty} × ` : ""}{e.item}</strong></span>
          {e.note && <small className="muted">{e.note}</small>}
        </div>
      </div>
    );
  }
  if (e.kind === "luck_offer") {
    return <div className="combat-event phase round" title={text}><div><span>🍀 <strong>Recupero della Fortuna</strong></span><small className="muted">{e.who.join(", ")}: {e.who.length > 1 ? "potete tirare quando volete" : "puoi tirare quando vuoi"}, la partita va avanti.</small></div></div>;
  }
  if (e.kind === "growth_offer") {
    return <div className="combat-event phase" title={text}><div><span>{e.over ? <>🏁 <strong>Scenario concluso</strong></> : <strong>Lo scenario continua</strong>}</span>{e.over && <small className="muted">Chi ha usato con successo un&apos;abilità può vedere se ha imparato qualcosa.</small>}</div></div>;
  }
  if (e.kind === "growth_roll") return <GrowthCard event={e} text={text} />;
  if (e.kind === "luck_check") {
    const pct = (v) => `${Math.max(0, Math.min(100, v))}%`;
    return (
      <div className="combat-event stat stat-luck" title={text}>
        <span className="ce-icon">🍀</span>
        <div className="ce-main">
          <span><strong>{e.who}</strong> · Recupero della Fortuna</span>
          <div className="ce-hp">
            <div className="hp-bar"><i style={{ width: pct(e.to) }} /></div>
            <span>{e.to > e.from ? <>{e.from} → <strong>{e.to}</strong> <span className="stat-delta">(+{e.to - e.from})</span></> : <>resta <strong>{e.from}</strong></>}</span>
          </div>
          <small className="muted">1d100: {e.roll}, {e.roll > e.from ? "supera" : "non supera"} {e.from}</small>
        </div>
      </div>
    );
  }
  if (e.kind === "stat") {
    // Sanity, magic points, Luck… as cards (Riccardo, 20/12/2026), like the hit points.
    const icon = { san: "🧠", mp: "✦", luck: "🍀" }[e.what] ?? "◆";
    const delta = e.to - e.from;
    const max = Math.max(1, e.max ?? Math.max(e.from, e.to));
    const pct = (v) => `${Math.max(0, Math.min(100, (v / max) * 100))}%`;
    return (
      <div className={`combat-event stat stat-${e.what} ${delta < 0 ? "loss" : "gain"}`} title={text}>
        <span className="ce-icon">{icon}</span>
        <div className="ce-main">
          <span><strong>{e.who}</strong> · {e.label} <small className="muted">{e.why}</small></span>
          <div className="ce-hp">
            <div className="hp-bar"><i className="lost" style={{ width: pct(Math.max(e.from, e.to)) }} /><i style={{ width: pct(e.to) }} /></div>
            <span>{e.from} → <strong>{e.to}</strong> <span className="stat-delta">({delta > 0 ? "+" : ""}{delta})</span></span>
          </div>
          {e.dice && <small className="muted">{e.dice}</small>}
          {e.insanity === "check" && <small className="ce-down">5 o più punti di Sanità persi in una volta: tiro di INT per la follia temporanea</small>}
          {e.insanity === "permanent" && <small className="ce-down">Sanità a zero: follia permanente</small>}
        </div>
      </div>
    );
  }
  if (e.kind === "hp") {
    const max = Math.max(1, e.max ?? e.from ?? 1);
    const pct = (v) => `${Math.max(0, Math.min(100, (v / max) * 100))}%`;
    return (
      <div className={`combat-event hp ${e.down ? "down" : ""}`} title={text}>
        <span className="ce-icon">{e.down ? "💀" : "❤"}</span>
        <div className="ce-main">
          <span><strong>{e.who}</strong> <small className="muted">{e.why}</small></span>
          <div className="ce-hp">
            <div className="hp-bar"><i className="lost" style={{ width: pct(e.from) }} /><i style={{ width: pct(e.to) }} /></div>
            <span>{e.from} → <strong>{e.to}</strong>{e.max ? ` / ${e.max}` : ""} PF</span>
          </div>
          {e.down && <small className="ce-down">{e.who} è a terra</small>}
        </div>
      </div>
    );
  }
  if (e.kind === "defense") {
    return (
      <div className={`combat-event defense ${e.winner}`} title={text}>
        <span className="ce-icon">🛡</span>
        <div className="ce-main">
          <span><strong>{e.target}</strong> {e.defense} l'attacco di <strong>{e.attacker}</strong></span>
          <div className="ce-dice">
            <span className="die-chip">{e.target}: {e.defense_roll} · {EVENT_LEVEL[e.defense_level]}</span>
            <span className="die-chip">{e.attacker}: {e.attack_roll} · {EVENT_LEVEL[e.attack_level]}</span>
          </div>
        </div>
        <span className="ce-verdict">{e.winner === "attacker" ? "a segno" : "evitato"}</span>
      </div>
    );
  }
  if (e.kind === "outcome") return <p className={`roll-outcome ${e.ok ? "" : "bad"}`}>{text}</p>;
  const ICON = { miss: "💨", maneuver: "🤼", malfunction: "⚙", aim: "🔭", burst: "💥", attack_roll: "🎲", ammo: "🔫", dying: "💀", cure: "🩹", spell: "✨", fire: "🔥" };
  return (
    <div className={`combat-event small ${e.kind}`} title={text}>
      <span className="ce-icon">{ICON[e.kind] ?? "⚔"}</span>
      <span>{text}</span>
    </div>
  );
}

function ReactionCard({ message, color }) {
  const r = message.roll;
  const x = r.reaction;
  const LEVEL = { critical: "critico", extreme: "estremo", hard: "difficile", regular: "normale", failure: "fallito", fumble: "disastroso" };
  const hit = x.winner === "attacker";
  const outcome = message.content.split("→ ").at(-1);
  return (
    <div className={`roll-card reaction-card ${hit ? "hit" : x.winner === "defender" ? "saved" : ""}`} style={{ borderLeftColor: color }}>
      <div className="reaction-sides">
        {x.choice !== "none" && (
          <div>
            <small className="muted">{x.choice === "cover" ? "Si getta al riparo" : REACTION_BUTTON[x.choice].replace(/^\S+\s/, "")}</small>
            <strong>{r.total}</strong>
            <span>
              {x.choice === "cover"
                ? `prova di Schivare ${r.target} · ${LEVEL[r.level]}${r.outcome === "success" ? " → dado penalità al tiratore" : ""}`
                : `${r.label.split(" contro ")[0]} ${r.target} · ${LEVEL[r.level]}`}
            </span>
          </div>
        )}
        <div>
          <small className="muted">{x.attacker}{r.net < 0 ? " · dado penalità" : ""}</small>
          <strong>{x.attack.roll}</strong>
          <span>attacco {x.attack.target} · {LEVEL[x.attack.level]}</span>
        </div>
      </div>
      <div className="reaction-outcome">{outcome}</div>
    </div>
  );
}

/** Admin, before the first turn: the scenario of this match, and the opening scene. */
function MatchStart({ info, matchId, seats, fail, onChanged }) {
  const [scenarios, setScenarios] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.content(info.match.campaign_id).scenarios().then((r) => setScenarios(r.scenarios.filter((x) => !x.archived))).catch(fail);
  }, [info.match.campaign_id, fail]);
  const run = async (fn) => {
    setBusy(true);
    try {
      await fn();
      await onChanged();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  const seated = seats.characters.filter((c) => c.seat).length;
  return (
    <div className="match-admin">
      <select value={info.match.scenario_id ?? ""} disabled={busy || !scenarios}
        onChange={(e) => run(() => api.setMatchScenario(matchId, e.target.value))} aria-label="Scenario della partita">
        <option value="">Nessuno scenario</option>
        {(scenarios ?? []).map((sc) => <option key={sc.id} value={sc.id}>{sc.title}</option>)}
      </select>
      {/* Without a scenario too (free play: the Master improvises the opening). Until it starts there
          are no rounds and no fixed party (play by post, 20/12/2026). */}
      <button className="primary" disabled={busy || !seated} onClick={() => run(() => api.startMatch(matchId))}
        title={!seated ? "Serve almeno un giocatore seduto" : info.scenario ? "Il Master prepara la sessione leggendo lo scenario, poi apre con la scena iniziale (qualche minuto)" : "Gioco libero: il Master improvvisa la scena iniziale"}>
        Inizia la partita
      </button>
      {seated > 0 && seats.talking?.length > 0 && <span className="muted">Decidono ancora l&apos;inizio con il Master: {seats.characters.filter((c) => seats.talking.includes(c.id)).map((c) => c.name).join(", ")}. Se cominci ora, sceglie il Master.</span>}
      {info.scenario && !seated && <span className="muted">Serve almeno un giocatore al tavolo.</span>}
    </div>
  );
}

/** A failed turn (10.1): who played it, or the admin, can retry; everyone sees what happened. */
function TurnBar({ turn, mine, isAdmin, spectator, matchId, fail, onDone }) {
  const [busy, setBusy] = useState(false);
  if (!turn || turn.status !== "failed") return null;
  const mineTurn = !spectator && turn.actor_character_id === mine;
  return (
    <div className="turn-bar failed">
      <span>Il Master non è riuscito a rispondere{turn.actor_name ? ` a ${turn.actor_name}` : ""}: {turn.error ?? "errore"}.</span>
      {(mineTurn || isAdmin) && (
        <button disabled={busy} onClick={async () => {
          setBusy(true);
          try {
            await api.retryTurn(matchId, turn.id, isAdmin && !mineTurn);
            await onDone();
          } catch (err) {
            fail(err);
          } finally {
            setBusy(false);
          }
        }}>Riprova</button>
      )}
    </div>
  );
}

const KIND_LABEL = { abilita: "abilità", caratteristica: "caratteristica", attacco: "attacco", danno: "danno", tabella: "tabella", dadi: "dadi" };

function Composer({ matchId, isAdmin, disabledReason: playerDisabled, busyReason, onSent, fail, options = [], modifiers = [], rollAllowed = true, canPass = false }) {
  const [text, setText] = useState("");
  const [mode, setMode] = useState("narrative"); // narrative; oog: a question to the Master out of game; god: the admin changes anything
  // God mode (Riccardo, 20/12/2026) is for the admin, with or without a seat, even when it is someone else's turn.
  // Waiting for one's turn, or at something long: out of game one can always ask.
  const canAsk = /fuori gioco/.test(playerDisabled ?? "");
  const disabledReason = mode === "god" || (canAsk && mode === "oog") ? null : playerDisabled;
  const [busy, setBusy] = useState(false);
  const [category, setCategory] = useState(null);
  const [active, setActive] = useState(null); // null: the menu's default
  const [closed, setClosed] = useState(false);
  const input = useRef(null);
  // The Master asks for the rolls (Riccardo, 20/12/2026): /roll is suggested only when one is asked of me.
  const menu = closed || disabledReason || mode !== "narrative" || !rollAllowed ? { items: [], title: null } : suggest(text, options, modifiers, category);
  const isRoll = /^\/(roll|tira)\b/i.test(text.trim());
  // 10.1: while the Master answers, actions wait; rolls and out of game questions do not.
  const blocked = (mode === "narrative" && !isRoll || mode === "god") && !!busyReason;
  // Modifiers are optional: after a space nothing is highlighted, so Enter sends the roll.
  const start = menu.defaultIndex ?? 0;
  const current = Math.min(active ?? start, menu.items.length - 1);

  const change = (value) => {
    setText(value);
    setActive(null);
    setClosed(false);
    if (!/^\/(roll|tira)\s/i.test(value)) setCategory(null);
  };
  const pick = (item) => {
    if (item.type === "category") {
      setCategory(item.kind);
      setActive(null);
    } else {
      setText(item.apply(text));
      if (item.type !== "modifier") setCategory(null);
      setActive(null);
    }
    input.current?.focus();
  };
  const send = async () => {
    if (!text.trim() || busy || blocked) return;
    setBusy(true);
    try {
      const res = mode === "god" ? await api.god(matchId, text.trim()) : await api.postMessage(matchId, text.trim(), isRoll ? "narrative" : mode);
      setText("");
      setCategory(null);
      onSent(res);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  // "Non faccio nulla" (play by post, Riccardo 20/12/2026): the player answers the Master by doing nothing.
  const passTurn = async () => {
    if (busy || blocked) return;
    setBusy(true);
    try {
      onSent(await api.postMessage(matchId, "", "pass"));
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  const onKeyDown = (e) => {
    const n = menu.items.length;
    if (n && e.key === "ArrowDown") {
      e.preventDefault();
      setActive(current + 1 >= n ? 0 : current + 1);
    } else if (n && e.key === "ArrowUp") {
      e.preventDefault();
      setActive(current <= 0 ? n - 1 : current - 1);
    } else if (e.key === "Escape") {
      if (category) setCategory(null);
      else setClosed(true);
    } else if (n && e.key === "Tab") {
      e.preventDefault();
      pick(menu.items[Math.max(current, 0)]);
    } else if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      const item = current >= 0 ? menu.items[current] : null;
      if (item && (item.type === "category" || item.apply(text).trim() !== text.trim())) pick(item);
      else send();
    }
  };

  return (
    <div className={`composer ${mode === "god" ? "god-mode" : ""}`}>
      {(menu.title || menu.items.length > 0) && (
        <div className="roll-menu" role="listbox">
          <div className="roll-menu-head">
            {category && <button className="link-btn" onClick={() => setCategory(null)}>← categorie</button>}
            <span>{menu.title}</span>
            <small className="muted keys-hint">↑↓ per scegliere · Invio o Tab per inserire · Esc per chiudere</small>
          </div>
          {menu.items.length === 0 && <div className="muted roll-empty">Nessun tiro con questo nome. Puoi scrivere anche dei dadi, per esempio 2d6+1.</div>}
          {menu.items.slice(0, 60).map((item, i) => (
            <button
              key={`${item.type}-${item.label}`}
              className={`roll-item ${i === current ? "active" : ""}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(item)}
              onMouseEnter={() => setActive(i)}
            >
              <span className="roll-name">
                {item.type === "category" ? <strong>{item.label} →</strong> : item.label}
                {item.value !== null && item.value !== undefined && <strong className="roll-value">{item.value}</strong>}
                {item.type === "option" && !category && <span className="tag">{item.base ? "valore base" : KIND_LABEL[item.kind]}</span>}
              </span>
              <small className="muted">{item.detail}</small>
            </button>
          ))}
        </div>
      )}
      <div className="mode-switch">
        {(!disabledReason || canAsk || isAdmin) && (
          <div className="segmented" role="group" aria-label="Come scrivi">
            {(!playerDisabled || canAsk) && <button className={mode === "narrative" ? "active" : ""} onClick={() => setMode("narrative")}>In gioco</button>}
            {(!playerDisabled || canAsk) && <button className={mode === "oog" ? "active" : ""} onClick={() => setMode("oog")}>Fuori gioco</button>}
            {isAdmin && <button className={`god ${mode === "god" ? "active" : ""}`} onClick={() => setMode(mode === "god" ? "narrative" : "god")}>God mode</button>}
          </div>
        )}
        <span className="mode-hint">
          {disabledReason ?? (mode === "god"
            ? "Scrivi cosa correggere: schede, PF, armi, scene, legami, nemici, scontro, morti… Tutto si annulla con «Annulla»."
            : mode === "oog"
            ? "Una domanda al Master su regole o situazione: non cambia la storia."
            : busyReason ?? <span className="hint-default">Scrivi cosa fa il tuo personaggio. Per tirare i dadi scrivi / e scegli dal menu.</span>)}
        </span>
      </div>
      <div className="input-row">
        <textarea
          ref={input}
          rows={2}
          value={text}
          disabled={!!disabledReason || busy}
          placeholder={disabledReason ?? (mode === "god" ? "Es.: Jacob ha 11 PF, non 7; la Cosa del pozzo ha armatura 2; ferma lo scontro…" : mode === "oog" ? "Chiedi al Master fuori gioco…" : busyReason ?? "Cosa fa il tuo personaggio? (/ per i tiri)")}
          onChange={(e) => change(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <div className="send-col">
          {canPass && mode === "narrative" && !disabledReason && (
            <button className="pass-btn" onClick={passTurn} disabled={busy || blocked} title="Rispondi al Master senza fare niente: conta come la tua risposta a questo giro">
              <span className="pass-icon" aria-hidden="true">⏸</span>
              <span>Non faccio nulla</span>
            </button>
          )}
          <button className="primary" onClick={send} disabled={!!disabledReason || busy || blocked || !text.trim()}>Invia</button>
        </div>
      </div>
    </div>
  );
}

/** What the PC gained or lost in this match; the starting equipment is on the sheet. */
function MatchItems({ items }) {
  const held = items.filter((x) => x.quantita > 0);
  const gone = items.filter((x) => x.quantita <= 0);
  if (!items.length) return null;
  return (
    <section className="match-items">
      <h3 className="review-title">Oggetti presi in questa partita</h3>
      {held.length ? (
        <ul>{held.map((x) => <li key={x.nome}><strong>{x.nome}</strong>{x.quantita > 1 ? ` × ${x.quantita}` : ""}{x.note ? <small className="muted"> · {x.note}</small> : null}</li>)}</ul>
      ) : <p className="muted">Niente, per ora.</p>}
      {gone.length > 0 && <p className="muted">Non ha più: {gone.map((x) => x.nome).join(", ")}</p>}
    </section>
  );
}

/**
 * Who one plays (Riccardo, 23/12/2026: the characters of the game are not all at the table by themselves).
 * A menu with those one may take, or a new one. Nobody sits down until it is chosen.
 */
function SeatPicker({ matchId, campaignId, seats, onClose, onWatch, onDone, fail }) {
  const [name, setName] = useState(localStorage.getItem(NAME_KEY) ?? "");
  const [picked, setPicked] = useState("");
  const [busy, setBusy] = useState(false);
  const mine = seats.my_character_id;
  // Someone else's custom character is not offered (21/12/2026). Once the story has begun the party is fixed: only a PC of the party can be taken back.
  const free = seats.characters.filter((ch) => ch.id !== mine && !ch.seat && !ch.party_npc && !ch.fallen && ch.owner !== "other" && (!seats.started || ch.party_pc));
  const groups = [["Da riprendere", free.filter((ch) => ch.party_pc)], ["Creati da te", free.filter((ch) => !ch.party_pc && ch.owner === "mine")], ["Già pronti", free.filter((ch) => !ch.party_pc && ch.owner !== "mine")]].filter(([, list]) => list.length);
  const ch = free.find((x) => x.id === picked);
  const held = seats.characters.filter((x) => x.seat && !x.seat.mine);
  const claim = async (e) => {
    e.preventDefault();
    if (!ch) return;
    if (!name.trim()) return fail(new Error("Scrivi il tuo nome"));
    if (mine && !window.confirm(`Lasci il tuo personaggio attuale per ${ch.name}?`)) return;
    localStorage.setItem(NAME_KEY, name.trim());
    setBusy(true);
    try {
      onDone(await api.claimSeat(matchId, ch.id, name.trim(), !!mine));
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="modal-backdrop">
      <div className="modal seat-picker">
        <div className="card-title">
          <h2>Chi giochi?</h2>
          {onWatch && <button onClick={onWatch}>Guarda da spettatore</button>}
          {onClose && <button onClick={onClose}>Chiudi</button>}
        </div>
        {/* Play by post: the browser's key is the player. Incognito or another device is a new player. */}
        {seats.started && !mine && (
          <p className="picker-hint">
            La partita è cominciata: riprendi il tuo personaggio. Se lo giocavi da un altro browser o in una finestra in incognito,
            questo browser non ti riconosce: apri il tuo <strong>«Link per rientrare»</strong>, oppure chiedi all'admin di liberare il posto.
          </p>
        )}
        <form onSubmit={claim}>
          <label className="picker-field">
            <span>Il tuo nome</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Come ti vedono gli altri" maxLength={40} />
          </label>
          {groups.length > 0 ? (
            <>
              <label className="picker-field">
                <span>Un personaggio che esiste già</span>
                <select value={ch ? picked : ""} onChange={(e) => setPicked(e.target.value)}>
                  <option value="">Scegli…</option>
                  {groups.map(([label, list]) => <optgroup key={label} label={label}>{list.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>)}
                </select>
              </label>
              {ch && <p className="picker-who" style={{ borderLeftColor: ch.color }}><strong>{ch.name}</strong>{ch.concept ? `, ${ch.concept}` : ""}{ch.verified ? "" : " · scheda non verificata"}</p>}
              <button className="primary" disabled={!ch || busy}>{ch ? `Gioca ${ch.name}` : "Gioca questo personaggio"}</button>
            </>
          ) : <p className="muted">{seats.started ? "Nessun personaggio del gruppo è rimasto senza giocatore." : "Non ci sono personaggi liberi."}</p>}
        </form>
        {!seats.started && (
          <div className="picker-new">
            <p>{groups.length > 0 ? "Oppure inventane" : "Inventane"} uno tuo: lo giocherai solo tu.</p>
            <button onClick={() => go(`/create/${campaignId}/${matchId}`)}>Crea un personaggio nuovo</button>
          </div>
        )}
        {held.length > 0 && <p className="muted">Già al tavolo: {held.map((x) => `${x.name} (${x.seat.display_name})`).join(", ")}.</p>}
      </div>
    </div>
  );
}

/**
 * A dead PC (Riccardo, 20/12/2026): watch, take one of the party NPCs the Master plays, or, once per
 * match, enter with a new character: the Master writes how they reach the scene and what they know.
 */
/**
 * Combat turns (Riccardo, 20/12/2026): a bar on top of the chat with the round and a horizontal
 * carousel of the combatants in DEX order, their hit points and whose turn it is.
 */
/**
 * Rounds (Riccardo, 20/12/2026): the Master answers once every player of the group has said what they
 * do, or chose "Non faccio nulla"; each answers when they can (play by post). Who has spoken and who is
 * awaited, for everyone; only the admin can send the round as it is (a PC whose player is gone).
 */
function RoundBar({ round, me, isAdmin, matchId, fail, onDone }) {
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      await api.proceedTurn(matchId, true);
      await onDone();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="round-bar">
      {round.map((g, i) => {
        const waitingMe = me && g.waiting.includes(me.name);
        return (
          <div key={i} className={`round-group ${waitingMe ? "mine" : ""}`}>
            <span>
              {g.waiting.length
                ? <>Il Master aspetta {g.rolls ? "i tiri di" : ""} <strong>{g.waiting.map((n) => (me && n === me.name ? "te" : n)).join(", ")}</strong></>
                : "Il Master ha tutto."}
              {g.declared.length > 0 && <span className="muted"> · hanno già detto: {g.declared.join(", ")}</span>}
            </span>
            {isAdmin && g.declared.length > 0 && g.waiting.length > 0 && (
              <button className="small" disabled={busy} onClick={go}>Fai rispondere il Master ora</button>
            )}
          </div>
        );
      })}
    </div>
  );
}

function CombatBar({ combat, me, colors }) {
  const mine = me && combat.waiting === me.name;
  const ref = useRef(null);
  useEffect(() => {
    // Keep whoever acts now in view.
    ref.current?.querySelector(".combatant.now")?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
  }, [combat.waiting, combat.round]);
  return (
    <div className={`combat-bar ${mine ? "mine" : ""}`}>
      <div className="combat-head">
        <strong>⚔ Combattimento · round {combat.round}</strong>
        {combat.waiting && <span className="combat-turn">{mine ? "Tocca a te" : `Tocca a ${combat.waiting}`}</span>}
      </div>
      <div className="combat-carousel" ref={ref}>
        {combat.order.map((c, i) => {
          const pct = c.vita !== undefined ? c.vita : c.pf !== null && c.pf_max ? Math.max(0, Math.min(100, (100 * c.pf) / c.pf_max)) : null;
          return (
            <div key={c.nome} className={`combatant ${c.tipo} ${c.out ? "out" : ""} ${c.nome === combat.waiting ? "now" : ""}`}
              style={c.tipo !== "nemico" && colors?.[c.nome] ? { "--who": colors[c.nome] } : undefined}>
              <span className="combatant-pos">{i + 1}</span>
              <span className="combatant-name">{c.nome}</span>
              <span className="combatant-kind">{c.tipo === "pg" ? "PG" : c.tipo === "png" ? "PNG del party" : c.stato ?? "nemico"}</span>
              {pct !== null && (
                <>
                  <span className="hp-bar"><span style={{ width: `${pct}%`, background: pct > 50 ? "#22c55e" : pct > 25 ? "#f59e0b" : "#ef4444" }} /></span>
                  {c.pf !== null && <span className="hp-text">{c.pf}/{c.pf_max} PF</span>}
                </>
              )}
              {c.colpi && <span className={`ammo-text ${c.colpi.startsWith("0/") ? "empty" : ""}`}>🔫 {c.colpi} colpi</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Chases (Riccardo, 20/12/2026: the third phase of the game): the line of locations, who is where,
 * the obstacles between them, and whose turn it is.
 */
function ChaseBar({ chase, me, colors }) {
  const mine = me && chase.waiting === me.name;
  return (
    <div className={`combat-bar chase-bar ${mine ? "mine" : ""}`}>
      <div className="combat-head">
        <strong>🏃 Inseguimento · {chase.phase === "velocita" ? "tiri di velocità" : `round ${chase.round}`}</strong>
        {chase.waiting && <span className="combat-turn">{mine ? "Tocca a te" : `Tocca a ${chase.waiting}`}</span>}
      </div>
      <div className="chase-track">
        {chase.locations.map((l, i) => (
          <div key={i} className="chase-step">
            <div className="chase-loc">
              <span className="chase-loc-name">{l.nome}</span>
              <div className="chase-here">
                {chase.order.filter((p) => !p.fuori && p.posizione === i).map((p) => (
                  <span key={p.nome} className={`chip ${p.tipo} ${p.ruolo} ${p.nome === chase.waiting ? "now" : ""}`}
                    style={p.tipo !== "nemico" && colors?.[p.nome] ? { "--who": colors[p.nome] } : undefined}
                    title={`${p.ruolo === "fugge" ? "Fugge" : "Insegue"} · MOV ${p.mov} · ${p.azioni} azioni di movimento`}>
                    {p.ruolo === "fugge" ? "🏃" : "👣"} {p.nome}
                  </span>
                ))}
              </div>
            </div>
            {i < chase.locations.length - 1 && <span className={`chase-gap ${l.ostacolo ? "hazard" : ""}`} title={l.ostacolo ?? ""}>{l.ostacolo ? "⚠" : "→"}</span>}
          </div>
        ))}
      </div>
      {chase.order.some((p) => p.fuori) && (
        <small className="muted">{chase.order.filter((p) => p.fuori).map((p) => `${p.nome}: ${p.fuori}`).join(" · ")}</small>
      )}
    </div>
  );
}

function FallenChoice({ seats, me, matchId, fail, onDone }) {
  const [busy, setBusy] = useState(false);
  const npcs = seats.characters.filter((ch) => ch.party_npc && !ch.fallen);
  const free = seats.characters.filter((ch) => !ch.seat && !ch.party_npc && !ch.fallen && ch.owner !== "other");
  const choose = async (choice, id) => {
    setBusy(true);
    try {
      await api.fallenChoice(matchId, choice, id);
      await onDone();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="fallen card">
      <h3>{me.name} è morto</h3>
      <p className="muted">{me.fallen}</p>
      <div className="fallen-options">
        <div>
          <strong>Resta a guardare</strong>
          <p className="muted">Segui la storia da spettatore. Puoi ancora fare domande fuori gioco.</p>
          <button disabled={busy} onClick={() => choose("spectator")}>Guarda</button>
        </div>
        <div>
          <strong>Prendi un PNG del party</strong>
          <p className="muted">Uno dei personaggi che interpretava il Master passa a te.</p>
          {npcs.length === 0 ? <p className="muted">Nessun PNG nel party.</p> : npcs.map((ch) => (
            <button key={ch.id} disabled={busy} onClick={() => choose("npc", ch.id)} style={{ borderLeft: `4px solid ${ch.color}` }}>{ch.name}</button>
          ))}
        </div>
        <div>
          <strong>Entra con un personaggio nuovo</strong>
          <p className="muted">In via eccezionale, una volta sola per partita: decidi con il Master come arriva nella scena e cosa sa.</p>
          {seats.new_character_used ? <p className="muted">Lo hai già usato in questa partita.</p> : free.length === 0 ? <p className="muted">Nessun personaggio libero.</p> : free.map((ch) => (
            <button key={ch.id} disabled={busy} onClick={() => choose("new", ch.id)} style={{ borderLeft: `4px solid ${ch.color}` }}>{ch.name}</button>
          ))}
        </div>
      </div>
    </div>
  );
}

const initials = (name) => name.replace(/[“”"«»]/g, "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

/** One person at the table (Riccardo, 20/12/2026: clearer list): colour, name, who plays them, state. */
function SeatCard({ ch, subtitle, tags, children }) {
  return (
    <div className={`seat-card ${ch.fallen ? "fallen-seat" : ""}`} style={{ "--seat-color": ch.color }}>
      <div className="seat-avatar" aria-hidden="true">{initials(ch.name)}</div>
      <div className="seat-body">
        <div className="seat-name">{ch.name}</div>
        <div className="seat-sub">{subtitle}</div>
        {tags.length > 0 && <div className="seat-tags">{tags}</div>}
      </div>
      {children && <div className="seat-actions">{children}</div>}
    </div>
  );
}

function SeatsList({ seats, isAdmin, matchId, reload, fail }) {
  const [adding, setAdding] = useState("");
  // Play by post (Riccardo, 20/12/2026): a PC of the party stays a PC when nobody holds it.
  const taken = seats.characters.filter((ch) => ch.seat || ch.party_pc);
  const npcs = seats.characters.filter((ch) => ch.party_npc);
  const free = seats.characters.filter((ch) => !ch.seat && !ch.party_pc && !ch.party_npc && !ch.fallen && ch.owner !== "other");
  const [copied, setCopied] = useState(false);
  // The player's key in a link: opened on another device, it gives back the same PC (no accounts).
  const copyReturnLink = async () => {
    try {
      await navigator.clipboard.writeText(absoluteLink(`/rientra/${encodeURIComponent(matchId)}/${playerKey()}`));
      setCopied(true);
    } catch (err) {
      fail(err);
    }
  };
  const act = (fn) => async () => {
    try {
      await fn();
      await reload();
    } catch (err) {
      fail(err);
    }
  };
  const markDead = (ch) => act(async () => {
    const cause = window.prompt(`Come è morto ${ch.name}?`);
    if (cause && cause.trim().length >= 3) await api.markFallen(matchId, ch.id, cause.trim());
  });
  const deathButtons = (ch) => isAdmin && (ch.fallen
    ? <button className="small" onClick={act(() => api.revive(matchId, ch.id))}>Annulla la morte</button>
    : <button className="small danger-text" onClick={markDead(ch)}>Segna come morto</button>);
  return (
    <section className="seats-list">
      <h3 className="review-title">Al tavolo</h3>
      {taken.length === 0 && npcs.length === 0 && <p className="muted">Ancora nessuno: i giocatori scelgono un personaggio entrando nella partita.</p>}
      {taken.length > 0 && <div className="seat-group-label">Giocatori</div>}
      {taken.map((ch) => (
        <SeatCard key={ch.id} ch={ch}
          subtitle={ch.seat ? <>Lo gioca <strong>{ch.seat.display_name}</strong></> : "Nessun giocatore adesso: resta un PG, e il Master aspetta chi lo riprende"}
          tags={[
            ch.seat?.mine && <span key="mine" className="tag ok">tu</span>,
            !ch.seat && <span key="free" className="tag">senza giocatore</span>,
            ch.fallen && <span key="dead" className="tag danger" title={ch.fallen}>morto</span>,
            ch.entry === "pending" && <span key="entry" className="tag">sta arrivando</span>,
          ].filter(Boolean)}>
          {deathButtons(ch)}
          {ch.seat?.mine && (
            <button className="small" onClick={copyReturnLink} title="Aprilo su un altro dispositivo, o dopo una finestra in incognito, per riprendere questo personaggio. Non darlo a nessuno: vale come una password.">
              {copied ? "Link copiato" : "Link per rientrare"}
            </button>
          )}
          {ch.seat && (ch.seat.mine || isAdmin) && (
            <button className="small" onClick={act(() => api.releaseSeat(matchId, ch.id, !ch.seat.mine))}>{ch.seat.mine ? "Lascia il posto" : "Libera il posto"}</button>
          )}
        </SeatCard>
      ))}
      {npcs.length > 0 && <div className="seat-group-label">PNG del party · li interpreta il Master</div>}
      {npcs.map((ch) => (
        <SeatCard key={ch.id} ch={ch} subtitle="Interpretato dal Master"
          tags={[<span key="npc" className="tag">PNG</span>, ch.fallen && <span key="dead" className="tag danger" title={ch.fallen}>morto</span>].filter(Boolean)}>
          {deathButtons(ch)}
          {isAdmin && <button className="small" onClick={act(() => api.setPartyNpc(matchId, ch.id, false))}>Togli dal party</button>}
        </SeatCard>
      ))}
      {isAdmin && free.length > 0 && (
        <div className="party-add">
          <div className="seat-group-label">Aggiungi un PNG al party</div>
          <p className="muted">Un personaggio libero si unisce al gruppo: lo interpreta il Master, agisce e tira come i PG, ma nessun giocatore lo controlla.</p>
          <div className="inline-form">
            <select value={adding} onChange={(e) => setAdding(e.target.value)}>
              <option value="">Scegli un personaggio libero…</option>
              {free.map((ch) => <option key={ch.id} value={ch.id}>{ch.name}{ch.concept ? ` — ${ch.concept}` : ""}</option>)}
            </select>
            <button className="primary" disabled={!adding} onClick={act(async () => { await api.setPartyNpc(matchId, adding, true); setAdding(""); })}>Aggiungi</button>
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * The admin changes a dynamic value by hand (7.3), in three guided steps (Riccardo, 20/12/2026): the
 * character, then one of their values that change in play (with current value and limits), then the
 * new value and the reason. Validated and announced by the server.
 */
function AdminState({ matchId, seats, fail, onDone }) {
  const people = seats.characters.filter((ch) => ch.seat || ch.party_npc);
  const [who, setWho] = useState("");
  const [view, setView] = useState(null);
  const [field, setField] = useState(null);
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setView(null);
    setField(null);
    if (!who) return;
    api.characterView(matchId, who, true).then(setView).catch(fail);
  }, [who, matchId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (people.length === 0) return null;
  const dynamic = view ? view.sheet.groups.filter((g) => g.kind === "fields").flatMap((g) => g.fields.filter((f) => f.dynamic).map((f) => ({ ...f, path: `${g.key}.${f.key}`, group: g.label }))) : [];
  const numeric = field && (field.type === "int" || field.type === "number");
  const pick = (f) => {
    setField(f);
    setValue(f.value ?? "");
    setReason("");
  };
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const n = Number(value);
      await api.setCharacterState(matchId, who, field.path, numeric && String(value).trim() !== "" && Number.isFinite(n) ? n : value, reason);
      const fresh = await api.characterView(matchId, who, true);
      setView(fresh);
      setField(null);
      await onDone();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="admin-state">
      <h3 className="review-title">Admin: cambia un valore in gioco</h3>
      <p className="muted">Per correggere PF, Sanità, Fortuna, munizioni e simili. Il cambio è controllato con i limiti della scheda e annunciato a tutti nella chat.</p>
      <div className="step">
        <span className="step-n">1</span>
        <label>Personaggio
          <select value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="">Scegli…</option>
            {people.map((ch) => <option key={ch.id} value={ch.id}>{ch.name}{ch.party_npc ? " (PNG del party)" : ""}</option>)}
          </select>
        </label>
      </div>
      {who && (
        <div className="step">
          <span className="step-n">2</span>
          <div className="step-body">
            <span>Valore da cambiare</span>
            {!view ? <p className="muted">Caricamento…</p> : dynamic.length === 0 ? <p className="muted">Questa scheda non ha valori che cambiano in gioco.</p> : (
              <div className="state-chips">
                {dynamic.map((f) => (
                  <button key={f.path} type="button" className={`state-chip ${field?.path === f.path ? "active" : ""}`} onClick={() => pick(f)}>
                    <span className="chip-label">{f.label}</span>
                    <span className="chip-value">{f.value === null ? "—" : String(f.value)}{f.max !== null ? ` / ${f.max}` : ""}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      {field && (
        <form className="step" onSubmit={submit}>
          <span className="step-n">3</span>
          <div className="step-body">
            <span>{field.label}: ora <strong>{field.value === null ? "—" : String(field.value)}</strong>{field.max !== null ? `, massimo ${field.max}` : ""}</span>
            <div className="inline-form">
              {numeric && <button type="button" className="small" onClick={() => setValue(Number(value || 0) - 1)}>−1</button>}
              <input className="state-value" type={numeric ? "number" : "text"} value={value} onChange={(e) => setValue(e.target.value)} required aria-label="Nuovo valore" />
              {numeric && <button type="button" className="small" onClick={() => setValue(Number(value || 0) + 1)}>+1</button>}
              {numeric && field.max !== null && <button type="button" className="small" onClick={() => setValue(field.max)}>al massimo</button>}
            </div>
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Motivo, per esempio «cura di Jessica» o «correzione»" required />
            <div className="inline-form">
              <button className="primary" disabled={busy || String(value) === String(field.value ?? "")}>Applica</button>
              <button type="button" onClick={() => setField(null)}>Annulla</button>
            </div>
          </div>
        </form>
      )}
    </section>
  );
}
