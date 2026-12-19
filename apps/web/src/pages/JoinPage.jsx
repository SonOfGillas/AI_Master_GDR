import { useEffect, useRef, useState } from "react";

import { api } from "../api.js";

export default function JoinPage({ campaignId, token, refresh }) {
  const [state, setState] = useState({ status: "joining" });
  const started = useRef(false);

  useEffect(() => {
    // StrictMode runs effects twice in dev: join is idempotent, but one call is enough.
    if (started.current) return;
    started.current = true;
    if (!campaignId || !token) {
      setState({ status: "error", message: "Link d'invito incompleto." });
      return;
    }
    api
      .join(campaignId, token)
      .then(async ({ campaign }) => {
        await refresh();
        // Replace the history entry, so the invite token leaves the address bar and the back button.
        window.location.replace(`#/campaign/${campaign.id}`);
      })
      .catch((err) =>
        setState({
          status: "error",
          message: err.code === "invalid_invite" ? "Questo invito non è valido o è stato revocato." : err.message,
        }),
      );
  }, [campaignId, token, refresh]);

  return (
    <div className="empty-state">
      {state.status === "joining" ? (
        <>
          <h2>Ingresso nel gioco…</h2>
          <p>Sto registrando questo browser.</p>
        </>
      ) : (
        <>
          <h2>Impossibile entrare</h2>
          <p>{state.message}</p>
          <p>Chiedi al Master un nuovo link.</p>
        </>
      )}
    </div>
  );
}
