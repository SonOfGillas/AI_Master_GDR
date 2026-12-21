import { useEffect, useRef, useState } from "react";

import { api } from "../api.js";

const NAME_KEY = "aimaster.display_name";

/**
 * The invite link. Login by name, no password (Riccardo, 20/12/2026: "un login per nome senza password,
 * tanto è giocato tra amici"): a player who is already in the game picks their name, and this browser
 * becomes them, with their characters; a new player writes a name. The invite is the shared secret.
 */
export default function JoinPage({ campaignId, token, refresh }) {
  const [state, setState] = useState({ status: "loading" });
  const [name, setName] = useState(localStorage.getItem(NAME_KEY) ?? "");
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  const enter = async (campaign, displayName) => {
    if (displayName) localStorage.setItem(NAME_KEY, displayName);
    await refresh();
    // Replace the history entry, so the invite token leaves the address bar and the back button.
    window.location.replace(`#/campaign/${campaign.id}`);
  };
  const failed = (err) => setState((s) => ({ ...s, status: s.status === "loading" ? "error" : s.status, message: err.code === "invalid_invite" ? "Questo invito non è valido o è stato revocato." : err.message }));

  useEffect(() => {
    // StrictMode runs effects twice in dev: one call is enough.
    if (started.current) return;
    started.current = true;
    if (!campaignId || !token) {
      setState({ status: "error", message: "Link d'invito incompleto." });
      return;
    }
    api.joinMembers(campaignId, token)
      .then(async (r) => {
        // Already in, with a name: straight to the game.
        if (r.member && r.me) {
          const { campaign } = await api.join(campaignId, token);
          return enter(campaign, r.me);
        }
        setState({ status: "choose", names: r.names, member: r.member });
      })
      .catch(failed);
  }, [campaignId, token]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (fn) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      failed(err);
    } finally {
      setBusy(false);
    }
  };
  const asExisting = (n) => run(async () => {
    const { campaign } = await api.joinAs(campaignId, token, n);
    await enter(campaign, n);
  });
  const asNew = (e) => {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    run(async () => {
      const { campaign } = await api.join(campaignId, token, n);
      await enter(campaign, n);
    });
  };

  if (state.status === "loading") return <div className="empty-state"><h2>Ingresso nel gioco…</h2></div>;
  if (state.status === "error") {
    return (
      <div className="empty-state">
        <h2>Impossibile entrare</h2>
        <p>{state.message}</p>
        <p>Chiedi al Master un nuovo link.</p>
      </div>
    );
  }
  return (
    <div className="join-page">
      <h2>Chi sei?</h2>
      {state.message && <p className="warn">{state.message}</p>}
      {state.names.length > 0 && !state.member && (
        <section className="join-block">
          <h3>Sono già nel gioco</h3>
          <p className="muted">Scegli il tuo nome: questo browser diventa te, con i tuoi personaggi.</p>
          <div className="join-names">
            {state.names.map((n) => <button key={n} disabled={busy} onClick={() => asExisting(n)}>{n}</button>)}
          </div>
        </section>
      )}
      <section className="join-block">
        <h3>{state.member ? "Scegli il tuo nome" : "Sono nuovo"}</h3>
        <p className="muted">Il nome con cui ti vedono gli altri, e con cui potrai rientrare da un altro dispositivo. Nessuna password.</p>
        <form className="join-new" onSubmit={asNew}>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Il tuo nome" maxLength={40} autoFocus />
          <button className="primary" disabled={busy || !name.trim()}>Entra</button>
        </form>
      </section>
    </div>
  );
}
