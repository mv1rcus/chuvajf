// ChuvaJF service worker v6 — novo design.
// Network-first para o shell e assets: quem tem a versão antiga recebe a
// nova na abertura; cache só como reserva offline. Dados ao vivo nunca
// são cacheados.
const CACHE = "chuvajf-v6";
const SHELL = [
  "/",
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-maskable-512.png",
  "/apple-touch-icon.png",
  "/favicon.svg",
  "/assets/leaflet.css",
  "/assets/leaflet.js",
  "/assets/mapa-regiao-noite.jpg",
  "/assets/mapa-ruas-noite.jpg",
  "/assets/radar-foto.png",
  "/assets/og-chuvajf.jpg",
];
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  const isShell =
    event.request.mode === "navigate" ||
    SHELL.includes(url.pathname) ||
    url.pathname.startsWith("/assets/");
  if (!isShell) return;
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(() =>
        caches.match(event.request).then((cached) => cached || caches.match("/"))
      )
  );
});
