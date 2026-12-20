import { useCallback, useEffect, useState } from "react";

import { adminKey, api, setAdminKey, setPlayerKey } from "./api.js";
import CampaignPage from "./pages/CampaignPage.jsx";
import ContentPage from "./pages/ContentPage.jsx";
import HomePage from "./pages/HomePage.jsx";
import JoinPage from "./pages/JoinPage.jsx";
import MatchPage from "./pages/MatchPage.jsx";
import { go, useRoute } from "./router.js";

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
  else if (route.name === "content") page = <ContentPage campaignId={route.params[0]} {...ctx} />;
  else page = <HomePage {...ctx} />;

  return (
    <div className="app">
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
            {campaigns.map((c) => (
              <div key={c.id} className={`list-item ${route.params[0] === c.id ? "active" : ""}`}>
                <button className="list-main" onClick={() => go(`/campaign/${c.id}`)}>
                  <span>{c.title}</span>
                </button>
              </div>
            ))}
            {campaigns.length === 0 && (
              <p className="muted">{isAdmin ? "Nessun gioco: creane uno." : "Entra con un link d'invito."}</p>
            )}
          </div>
        </div>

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
