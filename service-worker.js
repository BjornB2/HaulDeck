const CACHE_NAME = "hauldeck-v105";
const APP_SHELL = [
  "./",
  "./index.html",
  "./assets/mfd.js?v=105","./assets/mfd.css?v=99","./assets/assessment.js?v=105","./assets/samples.js?v=105",
  "./assets/app.css?v=68",
  "./assets/app.js?v=105",
  "./assets/freighter.svg",
  "./assets/design.css?v=51",
  "./assets/operations.css?v=76",
  "./assets/crew.css?v=51",
  "./assets/link.css?v=64",
  "./assets/hold.js?v=105",
  "./assets/stop.js?v=105",
  "./assets/map.js?v=105",
  "./assets/example.js?v=57",
  "./assets/worker.js?v=51",
  "./assets/home.js?v=51",
  "./assets/crew.js?v=51",
  "./assets/link.js?v=88",
  "./assets/backup.js?v=105",

  "./assets/route-planner.js?v=51",
  "./assets/freight.js?v=51",
  "./assets/capture.js?v=105",
  "./public/ocr/tesseract.esm.min.js",
  "./public/ocr/worker.min.js",
  "./public/ocr/tesseract-core-lstm.wasm.js",
  "./public/ocr/eng.traineddata.gz",
  "./public/manifest.webmanifest",
  "./public/icons/icon.svg",
  "./public/data/locations.json?v=67",
  "./public/data/commodities.json?v=70",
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
