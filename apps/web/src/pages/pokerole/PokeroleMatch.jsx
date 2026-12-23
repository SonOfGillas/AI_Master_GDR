import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { api } from "../../api.js";
import { go, useRoute } from "../../router.js";
import AdminGifts from "./AdminGifts.jsx";
import PokemonSheet from "./PokemonSheet.jsx";
import SettingsSummary from "./SettingsSummary.jsx";
import { Bag, Companions, Dex, Team, TrainerSheet } from "./Table.jsx";
import TrainerCreate from "./TrainerCreate.jsx";
import "./pokedex.css";
import "./team.css";

const TABS = [["storia", "Storia"], ["squadra", "Squadra"], ["arena", "Arena"], ["allenatore", "Allenatore"], ["borsa", "Borsa"], ["compagni", "Compagni"], ["pokedex", "Pokédex"]];
const Arena = lazy(() => import("./Arena.jsx"));
const DexPage = lazy(() => import("./DexPage.jsx"));
const Direction = lazy(() => import("./Direction.jsx"));
const Story = lazy(() => import("./Story.jsx"));
const REFRESH_MS = 20_000;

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

  const tabs = TABS.filter(([k]) => me || ["storia", "compagni", "pokedex"].includes(k));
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
        <div className="pk-welcome">
          <h2>Crea il tuo allenatore</h2>
          <p>Scegli chi sei e con quale Pokémon parti. Bastano pochi minuti, e puoi interrompere quando vuoi: le scelte restano su questo dispositivo.</p>
          <button className="primary" onClick={() => go(`${base}/crea`)}>Comincia</button>
        </div>
      )}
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
            {tab === "storia" && <Suspense fallback={<p className="muted">Caricamento…</p>}><Story {...ctx} trainers={view.trainers} isAdmin={isAdmin} onChange={load} /></Suspense>}
            {tab === "squadra" && <Team {...ctx} />}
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
