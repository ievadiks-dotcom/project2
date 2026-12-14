// Servisa darbinieks: kešo lietotni un modeli, lai strādātu bez interneta (pēc pirmās ielādes).
const CACHE = "archery-v3";
const CORE = ["./", "./index.html", "./app.js", "./core.js", "./manifest.webmanifest",
  "./lib/mediapipe_vision.js", "./lib/wasm/vision_wasm_internal.js", "./lib/wasm/vision_wasm_internal.wasm",
  "./lib/wasm/vision_wasm_module_internal.js", "./lib/wasm/vision_wasm_module_internal.wasm",
  "./icons/icon-192.png", "./icons/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(CORE.map((u) => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const isModel = url.pathname.endsWith(".task");
  const sameOrigin = url.origin === location.origin;
  if (!sameOrigin && !isModel) return;
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => {
      // lietotnes faili: vispirms tīkls (lai atjauninājumi nonāk), modeļi un wasm: vispirms kešs
      const heavy = isModel || url.pathname.endsWith(".wasm");
      if (hit && heavy) return hit;
      return fetch(req).then((res) => {
        if (res && res.status === 200) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      }).catch(() => hit);
    })
  );
});
