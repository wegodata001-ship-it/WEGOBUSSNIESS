/*
 * WEGO Business — minimal service worker.
 *
 * It exists only so browsers offer "Install app", and to show a branded
 * "no internet" page when a navigation fails. It deliberately caches NOTHING
 * that is live or personal: no API responses, no data, no signed-in pages.
 * The only cached files are the static offline page and the logo.
 */
const CACHE = "wego-offline-v1";
const OFFLINE_URL = "/offline.html";
const STATIC_FILES = [OFFLINE_URL, "/brand/wego-logo-192.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(STATIC_FILES.map((url) => new Request(url, { cache: "reload" }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  // Page navigations: always go to the network. Only when the network is
  // unreachable do we show the offline page. Nothing is stored.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(() =>
        caches.match(OFFLINE_URL).then((cached) => cached || new Response("Offline", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } })),
      ),
    );
    return;
  }

  // The offline page's own logo, when offline.
  const url = new URL(request.url);
  if (url.origin === self.location.origin && STATIC_FILES.includes(url.pathname)) {
    event.respondWith(fetch(request).catch(() => caches.match(request)));
  }
  // Everything else (API, data, scripts, Firebase) is left to the browser untouched.
});
