const CACHE_NAME = "hauldeck-v50";
const APP_SHELL = [
  "./",
  "./index.html",
  "./assets/app.css?v=50",
  "./assets/app.js?v=50",
  "./assets/route-planner.js?v=50",
  "./assets/freight.js?v=50",
  "./assets/capture.js?v=50",
  "./public/ocr/tesseract.esm.min.js",
  "./public/ocr/worker.min.js",
  "./public/ocr/tesseract-core-lstm.wasm.js",
  "./public/ocr/eng.traineddata.gz",
  "./public/manifest.webmanifest",
  "./public/icons/icon.svg",
  "./public/data/locations.json",
  "./public/data/commodities.json",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith("hauldeck-v") && key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.includes("/public/ocr/")) {
    event.respondWith(caches.open(CACHE_NAME).then(async cache => (await cache.match(event.request)) || fetch(event.request)));
    return;
  }
  event.respondWith(
    fetch(event.request, { cache: "reload" })
      .then((response) => {
        if (!response.ok) return response;
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        return response;
      })
      .catch(() => caches.match(event.request).then((cached) => cached || caches.match("./index.html"))),
  );
});
