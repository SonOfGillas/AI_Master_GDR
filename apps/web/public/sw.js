// Service worker of the web app (Riccardo, 20/12/2026): it makes the app installable and opens it
// without network from the last copy. Pages and assets: network first, then the cache. The API is on
// another origin and is never cached: the game state always comes from the server.
const CACHE = "aimaster-v3";

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(["./", "./manifest.webmanifest", "./icon-192.png"])).catch(() => {}));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  // Vite's dev server (modules, hot reload) is left alone.
  if (url.pathname.startsWith("/@") || url.pathname.startsWith("/src/") || url.pathname.startsWith("/node_modules/") || url.search.includes("t=")) return;
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && (req.mode === "navigate" || url.pathname.includes("/assets/") || /\.(png|webmanifest)$/.test(url.pathname))) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || (req.mode === "navigate" ? caches.match("./") : undefined)).then((r) => r || Response.error())),
  );
});

// Push notifications (Riccardo, 21/12/2026): the Master answered, your turn in a fight or a chase.
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "AI Master", body: event.data ? event.data.text() : "" };
  }
  event.waitUntil((async () => {
    // The page open and in front on this match already shows it: no notification.
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (data.url && wins.some((w) => w.visibilityState === "visible" && w.focused && w.url.includes(data.url))) return;
    await self.registration.showNotification(data.title || "AI Master", {
      body: data.body || "",
      tag: data.tag,
      renotify: !!data.tag,
      icon: "icon-192.png",
      badge: "icon-192.png",
      data: { url: data.url || "#/" },
    });
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(self.registration.scope).href.replace(/#.*$/, "") + (event.notification.data?.url || "#/");
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const win = wins.find((w) => w.url.startsWith(self.registration.scope));
    if (win) {
      await win.focus();
      return win.navigate ? win.navigate(target).catch(() => win.postMessage({ go: event.notification.data?.url })) : undefined;
    }
    return self.clients.openWindow(target);
  })());
});
