// Bloom service worker: offline cache. Bump VERSION on each release.
const VERSION = "bloom-v11";
const FILES = ["./", "index.html", "styles.css", "app.js", "sync.js", "data.js", "facts.js", "breasts.js", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png", "icons/maskable-512.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k))))); self.clients.claim(); });
// network-first so updates arrive; cache fallback when offline
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  // pages always revalidate with GitHub so new versions show immediately
  const req = e.request.mode === "navigate" ? new Request(e.request.url, {cache: "no-cache", credentials: "same-origin"}) : e.request;
  e.respondWith(fetch(req).then(r => { const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request)));
});
