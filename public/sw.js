/*
 * Point-of-sale service worker (scope /pos). It lets an offline-capable register keep selling without network:
 * - the /pos page: network first, the last copy when the network is down;
 * - the application files (/_next/static/): from the device first (their names change with each version);
 * - everything else (API, server actions, other pages): never stored, always the network.
 */
const PAGES = "pos-pages-v1";
const ASSETS = "pos-assets-v1";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (![PAGES, ASSETS].includes(key)) await caches.delete(key);
    await self.clients.claim();
  })());
});

const isAsset = (url) => url.origin === self.location.origin && url.pathname.startsWith("/_next/static/");
const isPosPage = (url) => url.origin === self.location.origin && url.pathname === "/pos";

async function storePage(response) {
  if (response.ok && !response.redirected && response.type === "basic") await (await caches.open(PAGES)).put("/pos", response.clone());
  return response;
}

// The page asks, once ready, to keep what it was loaded with (loaded before this worker took control).
self.addEventListener("message", (event) => {
  if (event.data?.type !== "precache") return;
  const port = event.ports[0];
  event.waitUntil((async () => {
    let ok = true;
    try {
      await storePage(await fetch("/pos", { credentials: "same-origin", cache: "no-store" }));
      const assets = await caches.open(ASSETS);
      for (const raw of event.data.urls ?? []) {
        const url = new URL(raw, self.location.origin);
        if (!isAsset(url) || (await assets.match(url.href))) continue;
        const res = await fetch(url.href);
        if (res.ok) await assets.put(url.href, res);
      }
    } catch {
      ok = false;
    }
    port?.postMessage({ ok });
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (req.mode === "navigate" && isPosPage(url)) {
    event.respondWith(fetch(req).then(storePage).catch(async () => (await caches.match("/pos", { cacheName: PAGES })) ?? Response.error()));
    return;
  }
  if (isAsset(url)) {
    event.respondWith((async () => {
      const cache = await caches.open(ASSETS);
      const hit = await cache.match(req.url);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) await cache.put(req.url, res.clone());
      return res;
    })());
  }
});
