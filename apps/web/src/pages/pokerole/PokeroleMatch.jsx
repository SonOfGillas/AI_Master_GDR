import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { api } from "../../api.js";
import { go, useRoute } from "../../router.js";
import Intro from "../Intro.jsx";
import AdminGifts from "./AdminGifts.jsx";
import PokemonSheet from "./PokemonSheet.jsx";
import SettingsSummary from "./SettingsSummary.jsx";
import { capital } from "./data.js";
import { Bag, Companions, Dex, Team, TrainerSheet } from "./Table.jsx";
import { Premade } from "./Adventures.jsx";
import TrainerCreate from "./TrainerCreate.jsx";
import "./pokedex.css";
import "./team.css";

const TABS = [["storia", "Storia"], ["mappa", "Mappa"], ["squadra", "Squadra"], ["arena", "Arena"], ["allenatore", "Allenatore"], ["borsa", "Borsa"], ["compagni", "Compagni"], ["pokedex", "Pokédex"]];
const Arena = lazy(() => import("./Arena.jsx"));
const DexPage = lazy(() => import("./DexPage.jsx"));
const Direction = lazy(() => import("./Direction.jsx"));
const Story = lazy(() => import("./Story.jsx"));
const WorldMap = lazy(() => import("./WorldMap.jsx"));
const REFRESH_MS = 20_000;

/** One who has no trainer here yet: a new one, or one of theirs from another match of this game. */
function Welcome({ table, campaignId, adventure, onNew, onBring, onTake }) {
  const [old, setOld] = useState([]);
  const [ready, setReady] = useState([]);
  const [picked, setPicked] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    // A server of before does not know the question: then one can only create.
    table.oldTrainers().then((d) => setOld(d.trainers), () => {});
    table.ready().then((d) => setReady(d.characters), () => {});
  }, [table, adventure?.title]);
  const t = old.find((x) => x.match === picked);
  return (
    <div className="pk-welcome">
      {adventure && <><h2>{adventure.title}</h2>{adventure.intro && <p>{adventure.intro}</p>}</>}
      <h2>Chi porti al tavolo?</h2>
      {ready.length > 0 && (
        <>
          <h3>Personaggi pronti</h3>
          <ul className="pk-premades">{ready.map((c) => (
            <Premade key={c.id} c={c} campaignId={campaignId}>
              <button className="primary" disabled={busy || c.taken} onClick={async () => { setBusy(true); await onTake(c.id); setBusy(false); }}>{c.taken ? "Già scelto" : `Gioca ${c.name}`}</button>
            </Premade>
          ))}</ul>
        </>
      )}
      {old.length > 0 && (
        <div className="pk-old">
          <label className="pk-field"><span>Un allenatore che hai già</span>
            <select value={picked} onChange={(e) => setPicked(e.target.value)}>
              <option value="">Scegli…</option>
              {old.map((x) => <option key={x.match} value={x.match}>{x.name} · {x.title}</option>)}
            </select>
          </label>
          {t && <p>Rango {t.rank}{t.badges ? `, ${t.badges === 1 ? "1 medaglia" : `${t.badges} medaglie`}` : ""}. In squadra: {t.team.map(capital).join(", ")}{t.box ? `, più ${t.box} nel Box` : ""}. Arriva riposato, con borsa e soldi. Nell&apos;altra partita resta com&apos;è.</p>}
          <button className="primary" disabled={!t || busy} onClick={async () => { setBusy(true); await onBring(t.match); setBusy(false); }}>{busy ? "Arriva…" : `Gioca con ${t?.name ?? "questo allenatore"}`}</button>
        </div>
      )}
      <p>{old.length > 0 || ready.length > 0 ? "Oppure creane uno nuovo: scegli" : "Crea il tuo allenatore: scegli"} chi sei e con quale Pokémon parti. Bastano pochi minuti, e puoi interrompere quando vuoi: le scelte restano su questo dispositivo.</p>
      <button className={old.length > 0 ? "" : "primary"} onClick={onNew}>Crea un nuovo allenatore</button>
    </div>
  );
}

/**
 * A Pokérole match (docs/PIANO_POKEROLE.md, 3.2 and 3.3). The story comes first; then the trainer, the
 * team, the box and the bag. Pages have their own address, so the phone's back button works:
 * #/match/<id>, …/crea, …/allenatore, …/pokemon/<id>.
 */
export default function PokeroleMatch({ info, isAdmin, fail }) {
  const matchId = info.match.match_id;
  const campaignId = info.campaign.campaign_id;
  const { params } = useRoute();
  const [view, setView] = useState(null);
  const [asAdmin, setAsAdmin] = useState(false);
  const [everything, setEverything] = useState(null);
  const table = useMemo(() => api.pkTable(matchId, asAdmin), [matchId, asAdmin]);

  const load = useCallback(async () => {
    try {
      setView(await table.view());
    } catch (err) {
      // The admin who never joined with an invite looks on.
      if (isAdmin && !asAdmin && err.status === 403) setAsAdmin(true);
      else fail(err);
    }
    if (isAdmin) api.pkTable(matchId, true).view().then(setEverything, () => {});
  }, [table, isAdmin, asAdmin, matchId, fail]);

  useEffect(() => {
    load();
    // The companions' teams change too: a light refresh while the page is in view.
    const t = setInterval(() => document.visibilityState === "visible" && load(), REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  // On a phone the tabs do not all fit: the open one is brought into view.
  const bar = useRef(null);
  const [, here] = params;
  useEffect(() => {
    bar.current?.querySelector(".active")?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [here, view === null]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!view) return <div className="empty-state"><p>Caricamento…</p></div>;

  const base = `/match/${matchId}`;
  const me = view.trainers.find((t) => t.mine) ?? null;
  const [page = "", detail] = params.slice(1);
  const creating = page === "crea" && !me && !asAdmin;
  // Every action answers with the table as it is now.
  const run = async (action) => {
    try {
      const next = await action(table);
      setView(next);
      return next;
    } catch (err) {
      fail(err);
      return null;
    }
  };
  const ctx = { table, campaignId, me, run, refresh: load, fail, open: (id) => go(`${base}/pokemon/${id}`), openDex: (id) => go(`${base}/pokedex/${id}`) };
  // A sheet is opened from the team, the story or the Box: closing it goes back there.
  const back = () => (window.history.length > 1 ? window.history.back() : go(`${base}/squadra`));

  if (creating) {
    return (
      <div className="panel">
        <TrainerCreate matchId={matchId} campaignId={campaignId} settings={view.settings} table={table} fail={fail} onCreated={(v) => { setView(v); go(base); }} onLeave={() => go(base)} />
      </div>
    );
  }
  if (page === "pokemon" && detail) {
    return <div className="panel"><PokemonSheet key={detail} id={detail} {...ctx} onClose={back} /></div>;
  }
  if (page === "pokedex" && detail) {
    return <div className="panel"><Suspense fallback={<p className="muted">Caricamento…</p>}><DexPage key={detail} id={detail} table={table} campaignId={campaignId} open={ctx.openDex} onClose={back} /></Suspense></div>;
  }

  const tabs = TABS.filter(([k]) => me || ["storia", "mappa", "compagni", "pokedex"].includes(k));
  const tab = isAdmin && ["admin", "regia"].includes(page) ? page : tabs.some(([k]) => k === page) ? page : tabs[0][0];
  return (
    <div className="content-page pk-match">
      <div className="panel-head padded">
        <div>
          <button className="link-btn" onClick={() => go(`/campaign/${campaignId}`)}>← {info.campaign.title}</button>
          <h2>{info.match.title}</h2>
          <SettingsSummary settings={info.campaign.game_settings} />
        </div>
      </div>
      {!me && !asAdmin && (
        <Welcome table={table} campaignId={campaignId} adventure={view.adventure} onTake={(id) => run((t) => t.take(id))} onNew={() => go(`${base}/crea`)} onBring={(match) => run((t) => t.bring(match))} />
      )}
      {me && <Intro matchId={matchId} who={me.id} name={me.name} stamp={`${view.started}/${view.adventure?.title ?? ""}`} onSettled={load} fail={fail} />}
      {asAdmin && <p className="pk-note">Guardi la partita come admin: per giocare entra con un link d'invito.</p>}
      <div className="tabs pk-tabs" role="tablist" ref={bar}>
        {tabs.map(([k, name]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "active" : ""} onClick={() => go(`${base}/${k}`)}>{name}</button>)}
        {isAdmin && <button role="tab" aria-selected={tab === "regia"} className={tab === "regia" ? "active" : ""} onClick={() => go(`${base}/regia`)}>Regia</button>}
        {isAdmin && <button role="tab" aria-selected={tab === "admin"} className={tab === "admin" ? "active" : ""} onClick={() => go(`${base}/admin`)}>Admin</button>}
      </div>
      <div className="panel" key={tab}>
        {tab === "regia" ? (
          <Suspense fallback={<p className="muted">Caricamento…</p>}><Direction matchId={matchId} table={table} fail={fail} /></Suspense>
        ) : tab === "admin" ? (
          <AdminGifts matchId={matchId} campaignId={campaignId} trainers={everything?.trainers ?? []} fail={fail} onDone={load} />
        ) : (
          <>
            {tab === "storia" && <Suspense fallback={<p className="muted">Caricamento…</p>}><Story {...ctx} trainers={view.trainers} talking={view.talking ?? []} adventure={view.adventure} isAdmin={isAdmin} onChange={load} /></Suspense>}
            {tab === "mappa" && <Suspense fallback={<p className="muted">Caricamento…</p>}><WorldMap table={table} campaignId={campaignId} trainers={view.trainers} fail={fail} /></Suspense>}
            {tab === "squadra" && <Team {...ctx} out={view.started ? view.out?.[me.id] : undefined} />}
            {tab === "arena" && <Suspense fallback={<p className="muted">Caricamento…</p>}><Arena table={table} campaignId={campaignId} dex={view.dex} fail={fail} /></Suspense>}
            {tab === "allenatore" && <TrainerSheet {...ctx} started={view.started} />}
            {tab === "borsa" && <Bag {...ctx} />}
            {tab === "compagni" && <Companions trainers={view.trainers.filter((t) => !t.mine)} campaignId={campaignId} open={asAdmin ? ctx.open : null} />}
            {tab === "pokedex" && <Dex entries={view.dex} campaignId={campaignId} open={ctx.openDex} />}
          </>
        )}
      </div>
    </div>
  );
}
