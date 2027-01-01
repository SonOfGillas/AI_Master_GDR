import { useCallback, useEffect, useRef, useState } from "react";

import { api } from "../../api.js";
import { groupsOf, offStage, stillBefore } from "../tableNow.js";
import { BusyNote, GroupBar, LongAsk, ModeSwitch, PassButton, useRecent } from "../TableNow.jsx";
import { Battle, ReactionSelect, SlotsFields } from "./Arena.jsx";
import { chance, diceText, luckyChance, needText, rerolled } from "./battle.js";
import Contest, { ContestCard } from "./Contest.jsx";
import { capital, money, search } from "./data.js";
import { AGAIN_MS, Dice, landing } from "./dice.jsx";
import { Face } from "./faces.jsx";
import { EvolutionScene, GoalOffer } from "./Growth.jsx";
import { HpBar, PkImage, TypeTag } from "./parts.jsx";
import { placeClass, weatherOf } from "./scene.js";
import God from "./God.jsx";
import { canBuy, merge, outcomeText, statusText } from "./story.js";
import Training, { TrainResult } from "./Training.jsx";
import UseMove, { StillOn } from "./UseMove.jsx";
import "./arena.css";
import "./story.css";
import "./scene.css";

const SLOW_MS = 5_000;
const FAST_MS = 1_500;
/** A companion is choosing: their move should not take long to be seen. */
const SHARED_MS = 2_500;

/**
 * The story (docs/PIANO_POKEROLE.md, phase 5): what the Master tells, what the players do, the dice, who is met.
 * A battle takes the place of the writing box; Center and shop appear only where there are some.
 */
export default function Story({ table, campaignId, me, trainers, talking, isAdmin, fail, open, openDex, onChange, adventure = null }) {
  const [v, setV] = useState(null);
  const [messages, setMessages] = useState([]);
  const [battle, setBattle] = useState(null);
  const [watched, setWatched] = useState(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [training, setTraining] = useState(false);
  const [moving, setMoving] = useState(false);
  const [god, setGod] = useState(false);
  const working = useRef(false);
  const last = useRef(0);
  const [before, setBefore] = useState(0); // older messages still on the server
  const listed = useRef([]);
  const reading = useRef(0);

  /** An answer that says how many come before it: at the opening, and with each older block. */
  const place = useCallback((res) => {
    const had = listed.current;
    setBefore((n) => stillBefore(n, had, res));
    listed.current = merge(had, res);
    setMessages(listed.current);
  }, []);
  const older = useCallback(async (id) => {
    const res = await table.older(id);
    return () => place({ hidden: [], ...res });
  }, [table, place]);
  // An undo may take away all that was here: what comes before it is asked for.
  const first = messages[0]?.id;
  const told = messages.some((m) => m.role === "master");
  useEffect(() => {
    if (before && !told) older(first ?? last.current + 1).then((put) => put(), () => {});
  }, [before, told, first, older]);
  const take = useCallback((next) => {
    setV(next);
    place(next);
    if (next.messages.length) last.current = Math.max(last.current, next.messages.at(-1).id);
  }, [place]);
  const load = useCallback(async () => {
    // An answer older than the last action would bring the page back in time.
    const mine = ++reading.current;
    const next = await table.story(last.current);
    if (mine !== reading.current) return;
    take(next);
    setBattle(next.fight ? (await table.storyBattle()).battle : null);
  }, [table, take]);

  const running = v?.turn?.status === "running";
  // The Master's telling of a round arrives a little after the round.
  const telling = battle && (battle.tells.at(-1)?.round ?? 0) < (battle.over ? battle.round : battle.round - 1);
  useEffect(() => {
    load().catch(fail);
  }, [load, fail]);
  const pace = running || telling || battle?.talk?.attempt?.status === "asking" ? FAST_MS : battle?.waits ? SHARED_MS : SLOW_MS;
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === "visible" && !working.current && load().catch(() => {}), pace);
    return () => clearInterval(t);
  }, [load, pace]);
  // A turn may have changed teams, money and bags.
  const done = v?.turn && !running ? `${v.turn.id}/${v.turn.status}` : "";
  const known = useRef(null);
  useEffect(() => {
    if (known.current !== null && done && known.current !== done) onChange();
    if (v) known.current = done;
  }, [done, v, onChange]);

  const act = async (action) => {
    if (working.current) return false;
    working.current = true;
    reading.current++;
    setBusy(true);
    setNotice("");
    try {
      await action();
      return true;
    } catch (err) {
      if (err.code === "stale" || err.status === 409 || err.status === 400) {
        setNotice(err.message);
        return false;
      }
      fail(err);
      return false;
    } finally {
      await load().catch(() => {});
      working.current = false;
      setBusy(false);
    }
  };
  const send = (body) => act(async () => take(await table.storyDo(body, last.current)));
  const admin = (body) => act(() => table.storyAdmin(body));

  if (!v) return <p className="muted">Caricamento…</p>;
  if (!v.begun) return <Begin trainers={trainers} talking={talking} me={me} isAdmin={isAdmin} busy={busy} notice={notice} onStart={(notes, script) => admin({ do: "start", notes, script })} {...{ table, campaignId, adventure, onChange }} />;

  const fighting = {
    arenaChoose: async (seq, choice, line) => setBattle((await table.storyBattleDo({ do: "choose", seq, choice, ...(line ? { line } : {}) })).battle),
    say: async (text) => setBattle((await table.storyBattleDo({ do: "line", text })).battle),
    propose: async (text) => setBattle((await table.storyBattleDo({ do: "propose", text })).battle),
    tryIt: async () => setBattle((await table.storyBattleDo({ do: "try" })).battle),
    giveUp: async (line) => setBattle((await table.storyBattleDo({ do: "yield", ...(line ? { line } : {}) })).battle),
    forgetTry: async () => setBattle((await table.storyBattleDo({ do: "forget" })).battle),
    answerOffer: async (yes) => setBattle((await table.storyBattleDo({ do: "offer", yes })).battle),
    arenaUndo: async (seq) => setBattle((await table.storyBattleDo({ do: "undo", seq })).battle),
    arenaReactions: async (reactions) => setBattle((await table.storyBattleDo({ do: "react", reactions })).battle),
    ballAfter: async (seq, item, target) => setBattle((await table.storyBattleDo({ do: "ball", seq, item, ...(target ? { target } : {}) })).battle),
    book: async (mon, choices) => setBattle((await table.storyBattleDo({ do: "book", mon, choices })).battle),
    auto: async (on) => setBattle((await table.storyBattleDo({ do: "auto", on })).battle),
    arenaClose: async (seq) => {
      await table.storyBattleDo({ do: "close", seq });
      onChange();
    },
  };
  const checks = v.checks.filter((c) => c.mine && !c.done);
  const mine = v.encounters.find((e) => e.mine && !e.fighting);
  const others = v.encounters.filter((e) => !e.mine && e.fighting);
  const status = statusText(v);
  const canPlay = me && v.told && !running && !v.fight;

  return (
    <div className="pk-story">
      <Messages list={messages} before={before} older={older} fail={fail} running={running} campaignId={campaignId} trainers={trainers} />
      {!v.fight && <SceneBar scene={v.scene} climb={v.climb} me={me} out={me && v.out?.[me.id]} others={trainers.filter((t) => !t.mine && v.out?.[t.id]?.length).map((t) => ({ name: t.name, out: t.team.filter((p) => v.out[t.id].includes(p.id)).map((p) => p.name) }))} campaignId={campaignId} open={open} busy={busy || !canPlay} onBall={(pokemon, isOut) => send({ do: "ball", pokemon, out: isOut })} />}
      <GroupBar groups={groupsOf(v.groups)} running={running} />
      {!v.fight && <StillOn active={v.active} stretch={v.stretch} />}
      {notice && <p className="pk-alert" role="alert">{notice}</p>}
      {others.map((e) => (
        <button key={e.id} className="pk-watch" onClick={() => setWatched(watched === e.trainer_id ? null : e.trainer_id)}>
          {watched === e.trainer_id ? "Chiudi la lotta" : `Guarda la lotta di ${e.trainer} contro ${e.name}`}
        </button>
      ))}
      {watched && others.some((e) => e.trainer_id === watched) && <Watch key={watched} table={table} trainerId={watched} campaignId={campaignId} scene={v.scene} rival={others.find((e) => e.trainer_id === watched).face} />}
      {v.fight && battle && <Battle key={battle.id} b={battle} busy={busy} act={act} table={fighting} campaignId={campaignId} scene={v.scene} story rival={v.encounters.find((e) => e.id === v.fight)?.face} />}
      {v.turn?.status === "failed" && (
        <div className="pk-alert" role="alert">
          <p>Il Master non è riuscito a rispondere. {v.turn.error}</p>
          <div className="row-actions"><button className="primary" disabled={busy} onClick={() => (me ? send({ do: "retry" }) : admin({ do: "retry" }))}>Riprova</button></div>
        </div>
      )}
      {canPlay && checks.map((c) => <Check key={c.id} c={c} me={me} busy={busy} onRoll={(will) => send({ do: "roll", check: c.id, will }).then((ok) => ok && will && onChange())} onSpend={(use) => send({ do: "will", check: c.id, use }).then((ok) => ok && onChange())} />)}
      {v.told && v.contest && !v.fight && !checks.length && <Contest key={v.contest.id} c={v.contest} me={me} table={table} busy={busy || running} send={send} />}
      {canPlay && mine && !checks.length && <Meeting out={v.out?.[me.id]} e={mine} scene={v.scene} me={me} campaignId={campaignId} busy={busy} openDex={openDex} onFight={(setup) => send({ do: "fight", ...setup }).then((ok) => ok && onChange())} />}
      {canPlay && !mine && v.encounters.filter((e) => e.can_join).map((e) => (
        <section key={e.id} className="pk-ask" aria-label={`Incontro di ${e.trainer}`}>
          <p>{e.trainer} ha davanti {e.count > 1 ? `${e.count} Pokémon selvatici` : `${e.name} selvatico`}.</p>
          <div className="row-actions"><button disabled={busy} onClick={() => send({ do: "join", encounter: e.id })}>Affiancati nella lotta</button></div>
        </section>
      ))}
      {canPlay && (v.scene.center || v.scene.shop) && <Services scene={v.scene} pension={v.pension} me={me} table={table} busy={busy} send={(b) => send(b).then((ok) => ok && onChange())} fail={fail} />}
      {me && v.told && !v.fight && v.goal && <GoalOffer offer={v.goal} full={me.goals.length >= 8} busy={busy || running} onAnswer={(yes) => act(() => table.answerGoal(v.goal.text, yes)).then(onChange)} />}
      {canPlay && v.long && <LongAsk asks={v.long.asks} disabled={busy} onAnswer={(yes) => send({ do: "long", yes })} />}
      {canPlay && <BusyNote busy={v.busy} disabled={busy} onStop={() => send({ do: "stop_long" })} />}
      {status && <p className={`pk-status ${running ? "thinking" : ""}`} role="status">{status}</p>}
      {canPlay && !god && !checks.length && !(v.contest?.mine && !v.contest.mine.out) && (training
        ? <Training table={table} campaignId={campaignId} busy={busy} onGo={(body) => send(body).then((ok) => ok && setTraining(false))} onClose={() => setTraining(false)} />
        : moving ? <UseMove table={table} campaignId={campaignId} busy={busy} onGo={(body) => send(body).then((ok) => ok && setMoving(false))} onClose={() => setMoving(false)} />
        : <Composer busy={busy} send={send} away={v.busy ? "Adesso hai da fare: puoi scrivere fuori gioco." : offStage(groupsOf(v.groups))} onMove={v.active ? () => setMoving(true) : null} passed={!!v.round?.spoken} onTrain={mine ? null : () => (v.no_training ? setNotice(`Allenarsi: ${v.no_training}.`) : setTraining(true))} />)}
      {isAdmin && v.told && <God v={v} table={table} busy={busy} admin={admin} open={god} setOpen={setGod} done={done} />}
      <Tools v={v} busy={busy} me={me} isAdmin={isAdmin} send={send} admin={admin} onChange={() => { last.current = 0; onChange(); load().catch(() => {}); }} />
    </div>
  );
}

function Begin({ trainers, talking, me, isAdmin, busy, notice, onStart, table, campaignId, adventure, onChange }) {
  const [adventures, setAdventures] = useState([]);
  useEffect(() => {
    // A server of before has none.
    if (isAdmin) api.pokerole(campaignId).adventures().then((d) => setAdventures(d.adventures), () => {});
  }, [isAdmin, campaignId]);
  const chosen = adventures.find((a) => a.title === adventure?.title);
  const [notes, setNotes] = useState("");
  const [script, setScript] = useState("");
  return (
    <div className="pk-create">
      <h2>La storia</h2>
      {trainers.length ? <p>Al tavolo: {trainers.map((t) => t.name).join(", ")}.</p> : <p>Nessun allenatore ancora.</p>}
      {isAdmin && talking.length > 0 && <p className="muted">Decidono ancora l&apos;inizio con il Master: {trainers.filter((t) => talking.includes(t.id)).map((t) => t.name).join(", ")}. Se cominci ora, sceglie il Master.</p>}
      {notice && <p className="pk-alert" role="alert">{notice}</p>}
      {isAdmin ? (
        <form onSubmit={(e) => { e.preventDefault(); onStart(notes, script); }}>
          {adventures.length > 0 && (
            <label className="pk-field"><span>Avventura preparata</span>
              <select value={chosen?.id ?? ""} disabled={busy} onChange={(e) => table.setAdventure(e.target.value || null).then(onChange, onChange)}><option value="">Nessuna: la scrivo qui sotto, o ci pensa il Master</option>{adventures.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}</select>
              <small>{chosen ? "Il Master userà il suo copione e le sue indicazioni. I giocatori vedono la presentazione e i suoi personaggi pronti." : "Le avventure si preparano dalla pagina del gioco, in «Avventure e personaggi»."}</small>
            </label>
          )}
          <label className="pk-field"><span>{chosen ? "Altre indicazioni per questa partita" : "Che storia vuoi?"}</span>
            <textarea rows={6} maxLength={3000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Bastano poche righe: da dove si parte, che tono, che cosa cercano. Vuoto: ci pensa il Master." />
            <small>Il Master scrive tutto lo scenario a capitoli, poi il piano a lungo termine e le prime scene. Servono alcuni minuti. I giocatori non vedono niente.</small>
          </label>
          <details className="pk-log" hidden={!!chosen}>
            <summary>Ho già uno scenario</summary>
            <label className="pk-field"><span>Testo dello scenario</span>
              <textarea rows={8} maxLength={1000000} value={script} onChange={(e) => setScript(e.target.value)} placeholder="Incolla qui il testo. Il Master lo segue, con i suoi nomi e i suoi segreti." />
              <small>Resta nella partita: lo vedono solo il Master e l&apos;admin.</small>
            </label>
          </details>
          <div className="row-actions"><button className="primary" disabled={busy || !trainers.length}>{busy ? "Comincio…" : "Comincia la storia"}</button></div>
        </form>
      ) : <p className="muted">{me ? "Sei pronto. La storia comincia quando la avvia l'admin." : "Scegli o crea il tuo allenatore, poi l'admin avvia la storia."} {me && "Intanto puoi provare una lotta nell'Arena."}</p>}
    </div>
  );
}

const Weather = ({ text }) => (weatherOf(text) ? <i className={`pk-weather ${weatherOf(text)}`} aria-hidden="true" /> : null);

function SceneBar({ scene, climb, me, campaignId, open, out, others, busy, onBall }) {
  return (
    <div className="pk-scene">
      {scene.place && (
        <div className={`pk-place pk-banner ${placeClass(scene)}`}>
          <Weather text={scene.weather} />
          <div><strong>{scene.place}</strong><small>{[`Giorno ${scene.day}, ore ${scene.hour}`, scene.moment, scene.weather, climb].filter(Boolean).join(" · ")}</small></div>
        </div>
      )}
      {scene.people?.length > 0 && (
        <ul className="pk-people" aria-label="Chi c'è">
          {scene.people.map((p) => <li key={p.name}><Face campaignId={campaignId} face={p} name={p.name} /><span>{p.name}</span></li>)}
        </ul>
      )}
      {me && (
        <ul className="pk-strip" aria-label="La tua squadra">
          {me.team.map((p) => {
            // A server of before does not say who is out.
            const isOut = out?.includes(p.id);
            return (
              <li key={p.id} className={!out ? "" : isOut ? "out" : "in"}>
                <button onClick={() => open(p.id)} aria-label={`${p.name}: PS ${p.hp.now} su ${p.hp.max}${p.status.length ? `, ${p.status.join(", ")}` : ""}${out ? (isOut ? ", fuori dalla Ball" : ", nella Ball") : ""}`}>
                  <span className="pk-where"><PkImage campaignId={campaignId} sha={p.portrait} alt="" type={p.types[0]} />{out && !isOut && <i className="pk-dot" aria-hidden="true" />}</span>
                  <span className="name">{p.name}</span>
                  <HpBar hp={p.hp} />
                </button>
                {out && <button className="pk-call" disabled={busy || (!isOut && p.hp.now <= 0)} onClick={() => onBall(p.id, !isOut)}><i className={`pk-dot ${isOut ? "open" : ""}`} aria-hidden="true" />{isOut ? "Richiama" : p.hp.now <= 0 ? "Esausto" : "Fai uscire"}</button>}
              </li>
            );
          })}
        </ul>
      )}
      {others?.length > 0 && <p className="muted pk-beside">Fuori dalla Ball anche {others.map((t) => `${t.out.join(", ")} (${t.name})`).join("; ")}.</p>}
    </div>
  );
}

function Messages({ list, before, older, fail, running, campaignId, trainers }) {
  const { shown, earlier } = useRecent(list, before, older, fail);
  // What was already there when the page opened is not acted out again.
  const [opened] = useState(() => list.at(-1)?.id ?? 0);
  const newest = useRef(null);
  const seen = useRef(null);
  const master = [...list].reverse().find((m) => m.role === "master")?.id ?? null;
  useEffect(() => {
    // A new telling is read from its first line.
    if (seen.current !== master && master) newest.current?.scrollIntoView({ block: "start" });
    seen.current = master;
  }, [master]);

  return (
    <div className="pk-messages" aria-live="polite" aria-busy={running}>
      {earlier}
      {shown.map((m) => <div key={m.id} ref={m.id === master ? newest : null} className="pk-message"><Message m={m} campaignId={campaignId} face={trainers.find((t) => t.id === m.character_id)?.face} fresh={m.id > opened} /></div>)}
    </div>
  );
}

function Message({ m, campaignId, face, fresh }) {
  if (m.role === "system") {
    if (m.meta?.check) return <CheckResult text={m.content} c={m.meta.check} fresh={fresh} />;
    if (m.meta?.contest) return <ContestCard text={m.content} c={m.meta.contest} fresh={fresh} />;
    if (m.meta?.battle) return <BattleCard text={m.content} b={m.meta.battle} />;
    if (m.meta?.evolution) return <div className="pk-battle-card pk-evolution"><p><strong>{m.content}</strong></p><EvolutionScene e={m.meta.evolution} campaignId={campaignId} live={fresh} /></div>;
    return <p className={`pk-event ${m.meta?.event ?? ""}`}>{m.content}</p>;
  }
  const oog = m.role.startsWith("oog");
  return (
    <article className={`message ${oog ? `oog ${m.role}` : m.role}`}>
      {m.meta?.clock && <div className="story-clock"><strong>{m.meta.clock.text}</strong>{m.meta.clock.passed && <span>{m.meta.clock.passed}</span>}</div>}
      <div className="message-head">{face && m.role === "player" && <Face campaignId={campaignId} face={face} name={m.display_name} className="small" />}<strong>{m.role === "master" ? "Master" : m.display_name}</strong>{m.meta?.scene_for?.length > 0 && <span className="tag scene-for" title="Siete in posti diversi: questa scena riguarda solo loro">Scena di: {m.meta.scene_for.join(", ")}</span>}{m.role === "master" && m.meta?.next_for?.length > 0 && <span className="tag scene-for" title="La scena passa a loro: gli altri riprendono quando torna il loro turno">Poi: {m.meta.next_for.join(", ")}</span>}{m.role === "oog_question" && <small>domanda fuori gioco</small>}</div>
      <div className="message-body">{m.content}</div>
      {m.meta?.train && <TrainResult t={m.meta.train} fresh={fresh} />}
    </article>
  );
}

function CheckResult({ text, c, fresh }) {
  const box = useRef(null);
  // The eyes go where the dice fall.
  useEffect(() => {
    if (fresh) box.current?.scrollIntoView({ block: "center" });
  }, [fresh]);
  const { rolled, swap } = rerolled(c.done.rolled, c.dice);
  const after = { "--after": `${landing(c.done.rolled.length) + (swap ? AGAIN_MS : 0)}ms` };
  const [word, kind] = outcomeText(c.done.outcome);
  return (
    <div ref={box} className={`pk-check-done ${kind} ${fresh ? "fresh" : ""}`} style={after}>
      <span>{c.who}{c.purpose ? `, ${c.purpose}` : ""}</span>
      <Dice rolled={rolled} big fresh={fresh} swap={swap} text={swap ? `${text} Dado ritirato con la Volontà: da ${swap.was} a ${rolled[swap.at]}.` : text} />
      <strong className={`verdict ${fresh ? "pk-reveal" : ""}`} style={after}>{word}</strong>
      <small className={`muted ${fresh ? "pk-reveal" : ""}`} style={after}>{c.label}: {needText(c.done.net)} su {c.need}{c.minus ? `, ${c.minus} in meno per il dolore` : ""}{c.done.will ? ", 1 dalla Volontà" : ""}</small>
      {swap && <p className={`pk-luck ${fresh ? "pk-reveal" : ""}`} style={after}>Volontà: ritira un dado fallito, da {swap.was} a {rolled[swap.at]}. {rolled[swap.at] >= 4 ? "Un successo in più!" : "Fallito di nuovo."}</p>}
    </div>
  );
}

function BattleCard({ text, b }) {
  return (
    <div className="pk-battle-card">
      <p>{text}</p>
      {b.trained.length > 0 && <p className="muted">Punti Allenamento: {b.trained.map((t) => `${t.name} +${t.points}`).join(", ")}.</p>}
      {b.tells.length > 0 && <details><summary>Rileggi la lotta</summary>{b.tells.map((t) => <p key={t.round}><strong>Round {t.round}.</strong> {t.text}</p>)}</details>}
    </div>
  );
}

/**
 * A roll the Master asked for. The three ways to spend Will (rulebook p. 28): tempting fate and standing the pain
 * hold for the whole scene and are bought before; defying destiny is for this roll alone.
 */
function Check({ c, me, busy, onRoll, onSpend }) {
  const [fate, setFate] = useState(false);
  const own = c.pokemon ? me?.team.find((p) => p.id === c.pokemon) : me;
  const will = own?.will ?? { now: 0, max: 0 };
  const left = will.now - (fate ? 1 : 0);
  const short = c.need + c.minus - (fate ? 1 : 0);
  const p = Math.round((c.luck ? luckyChance(c.dice, short) : chance(c.dice, short)) * 100);
  const name = c.pokemon ? (own?.name ?? c.who) : "tu";
  return (
    <section className="pk-ask" aria-label={`Tiro di ${c.who}`}>
      <h3>{c.who}{c.purpose ? `, ${c.purpose}` : ""}</h3>
      <p>{c.label}: {diceText(c.dice)}, {c.need === 1 ? "serve" : "servono"} {needText(c.need)}{c.minus ? ` (${c.minus} in meno per il dolore)` : ""}. Probabilità circa {p}%.</p>
      {c.luck && <p className="pk-note">Stai tentando la sorte: per tutta la scena ritiri un dado fallito a ogni tiro.</p>}
      {c.eased > 0 && <p className="pk-note">Stringi i denti: per tutta la scena il dolore toglie {c.eased === 1 ? "1 successo" : `${c.eased} successi`} in meno.</p>}
      <fieldset className="pk-will">
        <legend>Punti Volontà {c.pokemon ? `di ${name}` : "tuoi"}: <span className="pk-pips" role="img" aria-label={`${left} su ${will.max}`}>{Array.from({ length: will.max }, (_, i) => <i key={i} className={i < left ? "on" : i < will.now ? "going" : ""} />)}</span> {left} su {will.max}</legend>
        {will.now > 0 ? (
          <>
            {!c.luck && <label className="check"><input type="checkbox" checked={fate} disabled={busy} onChange={(e) => setFate(e.target.checked)} /><span><strong>Sfida il destino:</strong> un successo sicuro in questo tiro. 1 punto.</span></label>}
            <div className="row-actions">
              {!c.luck && !fate && <button disabled={busy} onClick={() => onSpend("luck")}><strong>Tenta la sorte</strong><small>1 punto: ritiri un dado fallito a ogni tiro, per tutta la scena</small></button>}
              {c.minus > 0 && <button disabled={busy || left < 1} onClick={() => onSpend("pain")}><strong>Stringi i denti</strong><small>1 punto: il dolore toglie 1 successo in meno, per tutta la scena</small></button>}
            </div>
            {will.now === 1 && <p className="pk-why">È l&apos;ultimo punto: chi lo spende crolla dalla stanchezza quando la scena finisce.</p>}
          </>
        ) : <p className="muted">Finiti. Tornano con il riposo (uno al giorno), vincendo una lotta, raggiungendo un traguardo o allenandosi.</p>}
      </fieldset>
      <div className="row-actions"><button className="primary" disabled={busy || !me} onClick={() => onRoll(fate)}>{fate ? "Tira con 1 punto Volontà" : "Tira i dadi"}</button></div>
    </section>
  );
}

function Meeting({ out = [], e, scene, me, campaignId, busy, openDex, onFight }) {
  // Who already walks beside goes first.
  const able = me.team.filter((p) => p.hp.now > 0).sort((a, b) => Number(out.includes(b.id)) - Number(out.includes(a.id)));
  const [first, setFirst] = useState([]);
  const [slots, setSlots] = useState(1);
  const [inside, setInside] = useState(false);
  const [ambush, setAmbush] = useState(false);
  const [reactions, setReactions] = useState("chiedi");
  const party = e.party ?? [];
  const together = party.length > 1;
  const ready = !!party.find((p) => p.id === me.id)?.ready;
  const missing = party.filter((p) => p.id !== me.id && !p.ready).map((p) => p.name);
  // One place each: who is picked twice leaves the other place to the next in the team.
  const places = Math.min(e.kind === "wild" ? slots : 1, able.length);
  const going = [];
  for (let i = 0; i < places; i++) going.push(able.some((p) => p.id === first[i]) && !going.includes(first[i]) ? first[i] : able.find((p) => !going.includes(p.id)).id);
  const go = (now) => onFight({ team: going, reactions, ...(e.party ? { slots: places || 1, inside: inside && e.kind === "wild", ...(ambush && e.kind === "wild" ? { ambush } : {}), now } : {}) });
  return (
    <section className="pk-ask" aria-label="Incontro">
      <div className={`pk-place pk-meeting ${placeClass(scene)}`}>
        <Weather text={scene.weather} />
        {e.face && <Face campaignId={campaignId} face={e.face} name={e.name} className="rival" />}
        {e.look && <span className="pk-stand"><PkImage campaignId={campaignId} sha={e.look.portrait} alt={e.look.name ?? e.name} type={e.look.types[0]} /></span>}
        <div>
          <h3>{e.kind === "wild" ? (e.count > 1 ? `Un branco: ${e.count} Pokémon selvatici` : `${e.name} selvatico`) : `${capital(e.name)} ${together ? "vi" : "ti"} sfida`}</h3>
          {e.look && <span className="pk-types">{e.look.types.map((t) => <TypeTag key={t} type={t} />)}</span>}
        </div>
      </div>
      <p>{e.forced ? (e.count > 1 && e.kind === "wild" ? "Non c'è modo di evitarli." : "Non c'è modo di evitarlo.") : e.kind === "wild" ? e.count > 1 ? "Potete lottare, per batterli o catturarli. Oppure scrivi che cosa fai: avvicinarti piano, offrire da mangiare, andartene." : "Puoi lottare, per batterlo o catturarlo. Oppure scrivi che cosa fai: avvicinarti piano, offrirgli da mangiare, andartene." : "Puoi accettare la sfida, oppure scrivere che cosa fai."}{e.kind === "trainer" ? ` Ha ${e.count} Pokémon.` : ""}</p>
      {e.intro && <blockquote className="pk-tell"><span>{e.intro}</span></blockquote>}
      {e.rules && <p className="pk-note"><strong>Regole concordate:</strong> {e.rules}.</p>}
      {e.official && <p className="pk-note official"><strong>{e.official}.</strong>{e.double && " Si lotta in doppio: due Pokémon per parte."} Durante la lotta non si usano strumenti dalla borsa. Se perdi non paghi niente e puoi riprovare.</p>}
      {e.challenge && <p className="pk-note">{e.challenge}.</p>}
      {e.boss && <p className="pk-note"><strong>È un boss.</strong> Ha molti più PS e agisce più volte a round: vi serviranno tutti.</p>}
      {together && <p>Siete insieme: {party.map((p) => p.name).join(", ")}. {ready ? `Sei pronto. ${missing.length ? `Si aspetta ${missing.join(", ")}.` : ""}` : "La lotta comincia quando ognuno ha detto chi manda."}</p>}
      {able.length ? (
        <>
          {e.party && <SlotsFields able={e.kind === "wild" ? able.length : 1} slots={slots} setSlots={setSlots} inside={inside} setInside={setInside} ambush={ambush} setAmbush={setAmbush} wild={e.kind === "wild"} />}
          {going.map((id, i) => (
            <label key={i} className="pk-field"><span>{i ? "E insieme" : "Chi mandi per primo"}</span>
              <select value={id} onChange={(x) => { const next = [...going]; next[i] = x.target.value; setFirst(next); }}>{able.filter((p) => p.id === id || !going.includes(p.id)).map((p) => <option key={p.id} value={p.id}>{p.name} (PS {p.hp.now}/{p.hp.max})</option>)}</select>
            </label>
          ))}
          <ReactionSelect value={reactions} onChange={setReactions} />
          <div className="row-actions">
            <button className="primary" disabled={busy} onClick={() => go(false)}>{!together || !missing.length ? "Comincia la lotta" : ready ? "Cambia la mia scelta" : "Sono pronto"}</button>
            {ready && missing.length > 0 && <button disabled={busy} onClick={() => go(true)}>Comincia senza aspettare</button>}
            {e.species && <button onClick={() => openDex(e.species)}>Guarda nel Pokédex</button>}
          </div>
        </>
      ) : <p>La tua squadra è esausta: non puoi lottare.</p>}
    </section>
  );
}

function Watch({ table, trainerId, campaignId, scene, rival }) {
  const [b, setB] = useState(null);
  useEffect(() => {
    const load = () => table.storyBattle(trainerId).then((d) => setB(d.battle), () => {});
    load();
    const t = setInterval(load, 4_000);
    return () => clearInterval(t);
  }, [table, trainerId]);
  return b ? <Battle b={b} busy={false} act={() => {}} table={null} campaignId={campaignId} scene={scene} rival={rival} watching /> : <p className="muted">Carico la lotta…</p>;
}

function Services({ scene, pension, me, table, busy, send, fail }) {
  const [shop, setShop] = useState(null);
  const hurt = [...me.team, ...me.box].some((p) => p.hp.now < p.hp.max || p.status.length);
  return (
    <section className="pk-services">
      <div className="row-actions">
        {scene.center && <button disabled={busy || !hurt} onClick={() => send({ do: "center" })}>{hurt ? "Centro Pokémon: cura la squadra" : "Centro Pokémon: stanno tutti bene"}</button>}
        {scene.shop && <button aria-expanded={!!shop} onClick={() => (shop ? setShop(null) : table.storyShop().then((d) => setShop(d.entries), fail))}>{shop ? "Esci dal negozio" : "Entra nel negozio"}</button>}
      </div>
      {scene.shop && shop && <Shop items={shop} me={me} busy={busy} send={send} />}
      {scene.center && pension && <Pension p={pension} me={me} busy={busy} send={send} />}
    </section>
  );
}

/** Left there it trains and is looked after, for so much a day; too long alone, it grows apart from its trainer. */
function Pension({ p, me, busy, send }) {
  const all = [...me.team, ...me.box];
  const free = all.filter((x) => !x.pension && (me.team.length > 1 || !me.team.some((y) => y.id === x.id)));
  const [who, setWho] = useState("");
  const pick = free.find((x) => x.id === who)?.id ?? free[0]?.id ?? "";
  const go = (what, pokemon) => send({ do: "pension", what, pokemon });
  return (
    <details className="pk-log pk-pension">
      <summary>Pensione Pokémon{p.guests.length > 0 && ` (${p.guests.length})`}</summary>
      <p className="muted">{money(p.price)} al giorno, da pagare al ritiro. Ogni giorno vale {p.points} Punti Allenamento, e la Felicità sale. Ma ogni 5 giorni senza una tua visita perde 1 punto di Lealtà.</p>
      {p.guests.map((g) => {
        const x = all.find((y) => y.id === g.id);
        return (
          <div key={g.id} className="card pk-item">
            <span className="pk-name"><strong>{x?.name ?? "Pokémon"}</strong><small className="muted">{g.days === 1 ? "Da 1 giorno" : `Da ${g.days} giorni`}{g.points ? ` · +${g.points} Punti Allenamento` : ""}{g.loyalty ? ` · Lealtà −${g.loyalty}` : ""} · {money(g.cost)}{g.paid < g.days ? `: i soldi bastano per ${g.paid}` : ""}</small></span>
            <span className="pk-goods"><button disabled={busy} onClick={() => go("visit", g.id)}>Vai a trovarlo</button><button className="primary" disabled={busy} onClick={() => go("take", g.id)}>Riprendi</button></span>
          </div>
        );
      })}
      {pick && (
        <div className="pk-say">
          <select value={pick} onChange={(e) => setWho(e.target.value)} aria-label="Chi lasci alla Pensione">{free.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
          <button disabled={busy} onClick={() => go("leave", pick)}>Lascia alla Pensione</button>
        </div>
      )}
    </details>
  );
}

function Shop({ items, me, busy, send }) {
  const [query, setQuery] = useState("");
  const [selling, setSelling] = useState(false);
  const price = Object.fromEntries(items.map((i) => [i.id, i.price]));
  const mine = me.bag.filter((i) => price[i.id] > 1);
  const found = search(items, query);
  return (
    <div className="pk-shop">
      <p>Hai <strong>{money(me.money)}</strong>.</p>
      <div className="row-actions">
        <button aria-pressed={!selling} className={selling ? "" : "active"} onClick={() => setSelling(false)}>Compra</button>
        <button aria-pressed={selling} className={selling ? "active" : ""} onClick={() => setSelling(true)}>Vendi</button>
      </div>
      {!selling && <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cerca uno strumento" aria-label="Cerca uno strumento" />}
      <div className="pk-rows">
        {selling
          ? mine.map((i) => <Goods key={`${i.id}/${i.pocket}`} i={i} each={Math.floor(price[i.id] / 2)} most={i.qty} verb="Vendi" busy={busy} onGo={(qty) => send({ do: "trade", action: "sell", item: i.id, qty, pocket: i.pocket })} />)
          : found.slice(0, 30).map((i) => <Goods key={i.id} i={i} each={i.price} most={canBuy(i.price, me.money)} verb="Compra" busy={busy} onGo={(qty) => send({ do: "trade", action: "buy", item: i.id, qty })} />)}
      </div>
      {!selling && found.length > 30 && <p className="muted">Ce ne sono altri {found.length - 30}: cerca per nome.</p>}
      {selling && !mine.length && <p className="muted">Non hai niente che il negozio compri.</p>}
    </div>
  );
}

function Goods({ i, each, most, verb, busy, onGo }) {
  const [qty, setQty] = useState(1);
  const n = Math.max(1, Math.min(qty, most));
  return (
    <div className="card pk-item">
      <span className="pk-name"><strong>{i.name}{i.qty ? ` ×${i.qty}` : ""}</strong><small className="muted">{money(each)}{i.effect ? ` · ${i.effect}` : ""}</small><small>{i.description}</small></span>
      <span className="pk-goods">
        {most > 1 && <input type="number" min={1} max={most} value={qty} onChange={(e) => setQty(Number(e.target.value) || 1)} aria-label={`Quanti: ${i.name}`} />}
        <button disabled={busy || most < 1} onClick={() => onGo(n)}>{most < 1 ? "Troppo caro" : verb}</button>
      </span>
    </div>
  );
}

function Composer({ busy, send, away, passed, onTrain, onMove }) {
  const [text, setText] = useState("");
  const [mode, setMode] = useState("narrative");
  const oog = mode === "oog";
  // At something long, or while another group is on stage, only questions to the Master.
  const closed = !!away && !oog;
  const submit = async () => {
    if (!text.trim() || busy || closed) return;
    if (await send({ do: oog ? "ask" : "say", text: text.trim() })) setText("");
  };
  return (
    <form className="pk-composer" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <ModeSwitch mode={mode} onMode={setMode} hint={oog ? "Una domanda al Master su regole o situazione: non cambia la storia." : away ?? <span className="hint-default">Scrivi che cosa fai. Puoi anche dire che cosa fanno i tuoi Pokémon.</span>} />
      <div className="input-row">
        <textarea
          rows={2} maxLength={4000} value={text} disabled={closed} aria-label={oog ? "Domanda fuori gioco" : "Che cosa fai"}
          placeholder={oog ? "Chiedi al Master fuori gioco…" : closed ? away : "Che cosa fa il tuo allenatore?"}
          onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && (e.preventDefault(), submit())}
        />
        <div className="send-col">
          {!oog && <PassButton disabled={busy || closed || passed} onClick={() => send({ do: "pass" })} {...(passed ? { title: "Hai già risposto in questo giro" } : {})} />}
          <button className="primary" disabled={busy || closed || !text.trim()}>{oog ? "Chiedi" : "Invia"}</button>
        </div>
      </div>
      {!oog && !closed && (onMove || onTrain) && (
        <div className="pk-composer-extra">
          {onMove && <button type="button" disabled={busy} onClick={onMove}>Usa una mossa</button>}
          {onTrain && <button type="button" disabled={busy} onClick={onTrain}>Allenati</button>}
        </div>
      )}
    </form>
  );
}

function Tools({ v, busy, me, isAdmin, send, admin, onChange }) {
  const [sure, setSure] = useState(false);
  const [note, setNote] = useState("");
  const mine = v.can_undo && me;
  const turn = (what) => (mine ? send({ do: what }) : admin({ do: what })).then((ok) => { setSure(false); if (ok) onChange(); });
  if (!mine && !isAdmin) return null;
  const idle = v.turn?.status !== "running";
  return (
    <details className="pk-log pk-story-tools">
      <summary>Altro</summary>
      <div className="row-actions">
        <button disabled={busy || !idle || !!v.fight} onClick={() => turn("again")}>Rigenera la risposta</button>
        <button disabled={busy || !idle} onClick={() => (sure ? turn("undo") : setSure(true))}>{sure ? "Sì, annulla" : "↶ Annulla l'ultima giocata"}</button>
        {isAdmin && v.round && <button disabled={busy || !idle} onClick={() => admin({ do: "proceed" })}>Fai rispondere il Master</button>}
      </div>
      {sure && <p className="muted">Torna a prima dell&apos;ultima giocata, con i suoi tiri, la lotta e gli acquisti fatti dopo, per tutti.</p>}
      {isAdmin && v.encounters.filter((e) => e.fighting).map((e) => (
        <button key={e.id} disabled={busy} onClick={() => window.confirm(`La lotta di ${e.trainer} finisce qui, senza vincitori. PS e strumenti restano come sono adesso. Va bene?`) && admin({ do: "stop", trainer: e.trainer_id }).then((ok) => ok && onChange())}>Interrompi la lotta di {e.trainer}</button>
      ))}
      {isAdmin && v.encounters.filter((e) => e.fighting && e.party?.length > 1).flatMap((e) => e.party).map((p) => (
        <label key={p.id} className="check"><input type="checkbox" checked={p.auto} disabled={busy} onChange={(x) => admin({ do: "auto", trainer: p.id, on: x.target.checked })} /> In questa lotta il gioco sceglie per {p.name}</label>
      ))}
      {isAdmin && (
        <form onSubmit={(e) => { e.preventDefault(); admin({ do: "direct", text: note }).then((ok) => ok && setNote("")); }}>
          <label className="pk-field"><span>Indicazione di regia per il prossimo turno</span>
            <textarea rows={2} maxLength={600} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Solo il Master la legge. Per esempio: fai arrivare il rivale." />
          </label>
          <div className="row-actions">
            <button disabled={busy || !note.trim()}>Invia al Master</button>
          </div>
        </form>
      )}
    </details>
  );
}
