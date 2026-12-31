import { Fragment, lazy, Suspense, useCallback, useEffect, useState } from "react";

import { adminKey, api, logoutPlayer, setAdminKey, setPlayerKey } from "./api.js";
import NotificationsToggle from "./Notifications.jsx";
import CreateCharacterPage from "./pages/CreateCharacterPage.jsx";
import CampaignPage from "./pages/CampaignPage.jsx";
import ContentPage from "./pages/ContentPage.jsx";
import HomePage from "./pages/HomePage.jsx";
import JoinPage from "./pages/JoinPage.jsx";
import MatchPage from "./pages/MatchPage.jsx";
import { byGame, TUTORIAL } from "./games.js";
import { go, useRoute } from "./router.js";

// Pages of one game only: whoever plays the other never downloads them.
const Adventures = lazy(() => import("./pages/pokerole/Adventures.jsx"));
const PokedexAdmin = lazy(() => import("./pages/pokerole/PokedexAdmin.jsx"));

export default function App() {
  const route = useRoute();
  const [isAdmin, setIsAdmin] = useState(Boolean(adminKey()));
  const [campaigns, setCampaigns] = useState([]);
  const [error, setError] = useState(null);
  const [online, setOnline] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  // Any navigation closes the phone menu.
  useEffect(() => {
    setMenuOpen(false);
  }, [route.name, route.params.join("/")]);

  // "#/rientra/<match>/<key>": the player's key from another device; the key leaves the address at once.
  useEffect(() => {
    if (route.name !== "rientra") return;
    setPlayerKey(route.params[1] ?? "");
    window.location.replace(`${window.location.pathname}#/match/${encodeURIComponent(route.params[0] ?? "")}`);
  }, [route.name, route.params.join("/")]); // eslint-disable-line react-hooks/exhaustive-deps

  const fail = useCallback((err) => setError(err?.message || String(err)), []);

  const refresh = useCallback(async () => {
    try {
      const data = await api.listCampaigns();
      setCampaigns(data.campaigns);
    } catch (err) {
      if (err.status === 401 && adminKey()) {
        // Stale admin key in this tab: drop it and continue as player.
        setAdminKey(null);
        setIsAdmin(false);
      } else fail(err);
    }
  }, [fail]);

  useEffect(() => {
    api.health().then(() => setOnline(true)).catch(() => setOnline(false));
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh, isAdmin]);

  const unlock = async (key) => {
    if (await api.checkAdmin(key)) {
      setAdminKey(key);
      setIsAdmin(true);
      setError(null);
    } else fail(new Error("Chiave admin non valida"));
  };

  const lock = () => {
    setAdminKey(null);
    setIsAdmin(false);
  };

  const ctx = { isAdmin, refresh, fail, campaigns };

  let page;
  if (route.name === "join") page = <JoinPage campaignId={route.params[0]} token={route.params[1]} {...ctx} />;
  else if (route.name === "campaign") page = <CampaignPage campaignId={route.params[0]} {...ctx} />;
  else if (route.name === "match") page = <MatchPage matchId={route.params[0]} {...ctx} />;
  else if (route.name === "create") page = <CreateCharacterPage campaignId={route.params[0]} matchId={route.params[1] ?? null} {...ctx} />;
  else if (route.name === "content") page = <ContentPage campaignId={route.params[0]} {...ctx} />;
  else if (route.name === "avventure") page = <Suspense fallback={<div className="panel"><p className="muted">Carico…</p></div>}><Adventures key={route.params[0]} campaignId={route.params[0]} {...ctx} /></Suspense>;
  else if (route.name === "pokedex") page = <Suspense fallback={<div className="panel"><p className="muted">Carico…</p></div>}><PokedexAdmin key={route.params[0]} campaignId={route.params[0]} {...ctx} /></Suspense>;
  else page = <HomePage {...ctx} />;

  return (
    <div className={`app ${route.name === "match" ? "route-match" : ""}`}>
      {/* Phone: a top bar with the menu button; the sidebar slides in over the page. */}
      <header className="mobile-bar">
        <button className="menu-btn" onClick={() => setMenuOpen(true)} aria-label="Apri il menu">☰</button>
        <button className="brand brand-btn" onClick={() => go("/")}>
          <span className="brand-mark">◆</span>
          <div>
            <strong>AI Master</strong>
          </div>
        </button>
      </header>
      {menuOpen && <div className="sidebar-backdrop" onClick={() => setMenuOpen(false)} />}
      <aside className={`sidebar ${menuOpen ? "open" : ""}`}>
        <button className="brand brand-btn" onClick={() => go("/")}>
          <span className="brand-mark">◆</span>
          <div>
            <strong>AI Master</strong>
            <small>GDR con gli amici</small>
          </div>
        </button>

        <div className="sidebar-section grow">
          <h3>Giochi</h3>
          <div className="list">
            {byGame(campaigns).map((g, _i, all) => (
              <Fragment key={g.id}>
                {/* With one game only the heading would say nothing. */}
                {all.length > 1 && <h4 className="list-group">{g.name}</h4>}
                {g.campaigns.map((c) => (
                  <div key={c.id} className={`list-item ${route.params[0] === c.id ? "active" : ""}`}>
                    <button className="list-main" onClick={() => go(`/campaign/${c.id}`)}>
                      <span>{c.title}</span>
                    </button>
                  </div>
                ))}
              </Fragment>
            ))}
            {campaigns.length === 0 && (
              <p className="muted">{isAdmin ? "Nessun gioco: creane uno." : "Entra con un link d'invito."}</p>
            )}
          </div>
        </div>

        <a className="tutorial-link" href={TUTORIAL}>Impara Pokérole <small>Tutorial, senza invito</small></a>
        <InstallButton />
        <NotificationsToggle />
        <PlayerBox routeKey={route.name + route.params.join("/")} />
        <AdminBox isAdmin={isAdmin} onUnlock={unlock} onLock={lock} />
        <small className={online === false ? "warn-text" : "muted"}>
          {online === null ? "…" : online ? `API: ${api.baseUrl}` : `API non raggiungibile: ${api.baseUrl}`}
        </small>
      </aside>

      <main className="main">
        {error && (
          <div className="error-bar">
            <span>{error}</span>
            <button onClick={() => setError(null)} aria-label="Chiudi">×</button>
          </div>
        )}
        <div className="content">{page}</div>
      </main>
    </div>
  );
}

/** "Installa l'app" where the browser offers it (Chrome, Edge, Android); on iPhone: Condividi → Aggiungi a Home. */
function InstallButton() {
  const [prompt, setPrompt] = useState(null);
  useEffect(() => {
    const on = (e) => {
      e.preventDefault();
      setPrompt(e);
    };
    window.addEventListener("beforeinstallprompt", on);
    return () => window.removeEventListener("beforeinstallprompt", on);
  }, []);
  if (!prompt) return null;
  return (
    <button className="install-btn" onClick={async () => {
      prompt.prompt();
      await prompt.userChoice.catch(() => null);
      setPrompt(null);
    }}>◆ Installa l'app</button>
  );
}

/**
 * Who this browser plays as (login by name, Riccardo 20/12/2026), and "Esci": the browser forgets it,
 * and the player gets back in from the invite by picking their name.
 */
function PlayerBox({ routeKey }) {
  const [names, setNames] = useState([]);
  const [unnamed, setUnnamed] = useState([]);
  const [n, setN] = useState(0);
  useEffect(() => {
    api.me()
      .then((r) => {
        setNames([...new Set((r.names ?? []).map((x) => x.display_name).filter(Boolean))]);
        setUnnamed((r.names ?? []).filter((x) => !x.display_name).map((x) => x.campaign_id));
      })
      .catch(() => setNames([]));
  }, [routeKey, n]);
  // A player who joined before names existed: one name for every campaign without one.
  const giveName = async () => {
    const name = window.prompt("Il tuo nome nel gioco (lo sceglierai per rientrare da un altro dispositivo):", localStorage.getItem("aimaster.display_name") ?? names[0] ?? "");
    if (!name || !name.trim()) return;
    try {
      for (const c of unnamed) await api.setMyName(c, name.trim());
      localStorage.setItem("aimaster.display_name", name.trim());
    } catch (err) {
      window.alert(err.message);
    }
    setN((x) => x + 1);
  };
  if (!names.length && !unnamed.length) return null;
  if (!names.length) {
    return (
      <div className="admin-box who-am-i">
        <span className="muted">Non hai ancora un nome nel gioco</span>
        <button className="link-btn" onClick={giveName}>Scegli il nome</button>
      </div>
    );
  }
  const out = () => {
    if (!window.confirm("Questo browser dimentica chi sei. Per tornare: apri il link d'invito e scegli il tuo nome tra «Sono già nel gioco».")) return;
    logoutPlayer();
    window.location.replace(`${window.location.pathname}#/`);
    window.location.reload();
  };
  return (
    <div className="admin-box who-am-i">
      <span>Giochi come <strong>{names.join(", ")}</strong></span>
      <button className="link-btn" onClick={out}>Esci</button>
    </div>
  );
}

function AdminBox({ isAdmin, onUnlock, onLock }) {
  const [key, setKey] = useState("");
  if (isAdmin) {
    return (
      <div className="admin-box">
        <span className="tag ok">Admin attivo</span>
        <button className="link-btn" onClick={onLock}>Esci</button>
      </div>
    );
  }
  return (
    <form
      className="inline-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (key.trim()) onUnlock(key.trim()).then(() => setKey(""));
      }}
    >
      <input
        type="password"
        value={key}
        onChange={(e) => setKey(e.target.value)}
        placeholder="Chiave admin"
        aria-label="Chiave admin"
        autoComplete="off"
      />
      <button className="icon-btn" type="submit" title="Sblocca admin">→</button>
    </form>
  );
}
