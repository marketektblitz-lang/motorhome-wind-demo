/* Motorhome Wind service worker: each build gets its own complete app cache. */
const VERSION = "mhw-v5-56d014b48d59";
const SHELL = self.registration.scope;
const BUILD_ASSETS = ["assets/index-9usZvx6a.js","assets/index-D_opyRLu.css"];

async function precache() {
  const cache = await caches.open(VERSION);
  const res = await fetch(SHELL, { cache: "no-store" });
  if (!res.ok) throw new Error("App shell unavailable");
  const html = await res.clone().text();
  const urls = new Set([
    SHELL + "manifest.webmanifest", SHELL + "icon-192.png", SHELL + "icon-512.png",
    SHELL + "apple-touch-icon.png", SHELL + "favicon.svg",
  ]);
  for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    const u = new URL(m[1], SHELL);
    if (u.origin === self.location.origin) urls.add(u.href);
  }
  for (const asset of BUILD_ASSETS) urls.add(new URL(asset, SHELL).href);
  await cache.put(SHELL, res);
  await cache.addAll([...urls].map((u) => new Request(u, { cache: "reload" })));
}

self.addEventListener("install", (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const old = (await caches.keys()).filter((k) => k.startsWith("mhw-") && k !== VERSION);
    await Promise.all(old.map((k) => caches.delete(k)));
    await self.clients.claim();
    if (old.length) {
      // Do not await navigation inside activate: navigation itself waits for
      // the new worker to become active.
      setTimeout(async () => {
        const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
        for (const client of windows) {
          if (client.url.startsWith(SHELL)) {
            client.navigate(client.url).catch(() => null);
          }
        }
      }, 0);
    }
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Map, satellite and radar tiles use the browser's normal HTTP cache only.
  // Weather, geocoding and routing likewise remain network requests.
  if (url.origin !== self.location.origin || !url.href.startsWith(SHELL)) return;

  if (req.mode === "navigate") {
    event.respondWith((async () => {
      const cache = await caches.open(VERSION);
      try {
        const res = await fetch(req, { cache: "no-store" });
        if (res.ok && (res.headers.get("content-type") || "").includes("text/html")) {
          await cache.put(SHELL, res.clone()).catch(() => {});
          return res;
        }
        const cached = await cache.match(SHELL, { ignoreVary: true });
        return cached || res;
      } catch {
        return (await cache.match(SHELL, { ignoreVary: true })) || Response.error();
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const hit = await cache.match(req, { ignoreVary: true });
    if (hit) return hit;
    const res = await fetch(req);
    const type = res.headers.get("content-type") || "";
    // Never replace a missing application asset with an HTML error page.
    if (res.ok && res.type === "basic" && !type.includes("text/html") &&
        url.pathname.startsWith(new URL(SHELL).pathname + "assets/")) {
      await cache.put(req, res.clone()).catch(() => {});
      const keys = await cache.keys();
      const extra = keys.filter((key) => {
        const path = new URL(key.url).pathname;
        return path.startsWith(new URL(SHELL).pathname + "assets/") &&
          !BUILD_ASSETS.some((asset) => new URL(asset, SHELL).href === key.url);
      });
      await Promise.all(extra.slice(0, Math.max(0, extra.length - 10)).map((key) => cache.delete(key)));
    }
    return res;
  })());
});
