import { useEffect, useState } from "react";

// Hash router: GitHub Pages serves a single index.html, so routes live after "#" (plan 12.4).
function parse() {
  const parts = window.location.hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  return { name: parts[0] || "home", params: parts.slice(1) };
}

export function useRoute() {
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    const onChange = () => setRoute(parse());
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return route;
}

export const go = (path) => {
  window.location.hash = path;
};

/** Full URL of a hash path for this app, e.g. to share an invite link. */
export const absoluteLink = (hashPath) =>
  `${window.location.origin}${window.location.pathname}${hashPath.startsWith("#") ? hashPath : `#${hashPath}`}`;
