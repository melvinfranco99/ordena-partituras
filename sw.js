// Service worker: guarda la app para que abra rápido y sin conexión.
// Sube VERSION en cada despliegue para que los móviles se actualicen.
const VERSION = "v1";
const CACHE = "ordena-partituras-" + VERSION;
const ARCHIVOS = [
  "./", "index.html", "manifest.webmanifest", "css/styles.css",
  "js/app.js", "js/analisis.js", "js/ia.js", "js/montaje.js", "js/programa.js", "js/texto.js",
  "vendor/pdf.min.mjs", "vendor/pdf.worker.min.mjs", "vendor/pdf-lib.min.js", "vendor/anthropic-sdk.mjs",
  "assets/images/icon.svg", "assets/images/icon-192.png", "assets/images/icon-512.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k.startsWith("ordena-partituras-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Red primero para la propia app (así ves siempre la última versión); caché si no hay conexión.
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return; // la API de Claude va directa
  e.respondWith(
    fetch(e.request)
      .then((r) => {
        if (r.ok) { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copia)); }
        return r;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true })),
  );
});
