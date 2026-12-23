import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import ErrorBoundary from "./ErrorBoundary.jsx";
import "./styles.css";
import "./select.css";

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);

// Web app (Riccardo, 20/12/2026): the service worker makes it installable; persistent storage asks the
// browser not to clear the player's key on its own.
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});
  });
}
navigator.storage?.persist?.().catch(() => {});


// A click on a notification while the app is open in a page the service worker cannot steer.
navigator.serviceWorker?.addEventListener("message", (e) => {
  if (typeof e.data?.go === "string" && e.data.go.startsWith("#/")) window.location.hash = e.data.go;
});
