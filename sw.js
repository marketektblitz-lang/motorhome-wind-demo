/* Motorhome Wind service worker: precaches the app shell and built assets on install. */
const VERSION = "mhw-v3";
const SHELL = self.registration.scope;

async function precache() {
  const cache = await caches.open(VERSION);
  const urls = new Set([SHELL, SHELL + "manifest.webmanifest", SHELL + "icon-192.png", SHELL + "icon-512.png", SHELL + "apple-touch-icon.png", SHELL + "favicon.svg"]);
  try {
    const res = await fetch(SHELL, { cache: "reload" });
    if (res.ok) {
      const html = await res.clone().text();
      await cache.put(SHELL, res);
      // Built JS/CSS and icons referenced by index.html
      for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
        const u = new URL(m[1], SHELL);
        if (u.origin === self.location.origin) urls.add(u.href);
      }
    }
  } catch {
    /* offline during install: runtime caching fills in later */
  }
  await Promise.all([...urls].map((u) => cache.add(new Request(u, { cache: "reload" })).catch(() => {})));
}

self.addEventListener("install", (event) => {
  event.waitUntil(precache());
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Weather, geocoding and routing always go to the network; the app keeps its own last good reading.
  if (url.origin !== self.location.origin) return;

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(SHELL, copy));
          return res;
        })
        .catch(() => caches.match(SHELL, { ignoreVary: true }).then((r) => r || Response.error())),
    );
    return;
  }

  event.respondWith(
    caches.match(req, { ignoreVary: true }).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});
