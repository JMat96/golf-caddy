// sw.js: keeps a copy of the app on the phone so it opens with no signal.
// Change VERSION whenever you change any file, so phones pick up the new one.
const VERSION = "v13";
const FILES = ["./", "index.html", "style.css", "app.js", "core.js", "osm.js", "map.js", "demo.js", "poulton.js", "manifest.webmanifest", "icon-192.png", "icon-512.png", "barlow-condensed-latin-500-normal.woff2", "barlow-condensed-latin-700-normal.woff2"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open("app-" + VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("app-") && k !== "app-" + VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  if (new URL(e.request.url).origin === location.origin) e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request)));
});
