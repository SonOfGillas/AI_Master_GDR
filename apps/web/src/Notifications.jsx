import { useEffect, useState } from "react";

import { api } from "./api.js";

const toBytes = (b64url) => {
  const b64 = b64url.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64url.length + 3) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
};
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const standalone = () => window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone === true;

/**
 * «Attiva notifiche» (Riccardo, 21/12/2026): the Master answered, your turn in a fight or a chase.
 * Standard Web Push, free: the browsers' own push services deliver it. On iPhone only from the app
 * added to the Home screen.
 */
export default function NotificationsToggle() {
  const [state, setState] = useState("loading"); // loading | off | on | denied | unsupported | ios | none
  const [key, setKey] = useState(null);

  useEffect(() => {
    (async () => {
      if (isIos() && !standalone()) return setState("ios");
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return setState("unsupported");
      const { public_key } = await api.pushKey().catch(() => ({ public_key: null }));
      if (!public_key) return setState("none");
      setKey(public_key);
      if (Notification.permission === "denied") return setState("denied");
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        // The server may have forgotten it (another player on this browser, a new database): send it again.
        await api.pushSubscribe(sub.toJSON()).catch(() => {});
        return setState("on");
      }
      setState("off");
    })().catch(() => setState("unsupported"));
  }, []);

  const turnOn = async () => {
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setState(perm === "denied" ? "denied" : "off");
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(key) }));
      await api.pushSubscribe(sub.toJSON());
      setState("on");
    } catch (err) {
      window.alert(`Notifiche non attivate: ${err.message}`);
    }
  };
  const turnOff = async () => {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await api.pushUnsubscribe(sub.endpoint).catch(() => {});
      await sub.unsubscribe().catch(() => {});
    }
    setState("off");
  };

  if (state === "loading" || state === "none" || state === "unsupported") return null;
  if (state === "ios") return <p className="muted notif-hint">Per le notifiche su iPhone: Condividi → Aggiungi alla schermata Home, poi apri l'app da lì.</p>;
  if (state === "denied") return <p className="muted notif-hint">Notifiche bloccate: riattivale dalle impostazioni del browser per questo sito.</p>;
  return (
    <button className={`notif-btn ${state === "on" ? "on" : ""}`} onClick={state === "on" ? turnOff : turnOn}>
      {state === "on" ? "🔔 Notifiche attive · disattiva" : "🔕 Attiva le notifiche"}
    </button>
  );
}
