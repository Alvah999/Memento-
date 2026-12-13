/* MEMENTOS PWA shell worker — static assets only; never cache auth/API/data. */
const SHELL = "mementos-shell-v1";
const ALLOW_CACHE = [
  "/",
  "/index.html",
  "/manifest.webmanifest",
  "/brand/m-os-stack.svg",
  "/brand/m-os-clean.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL).then((cache) => cache.addAll(ALLOW_CACHE)).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== SHELL).map((key) => caches.delete(key))),
    ).then(() => self.clients.claim()),
  );
});

function isSensitive(url) {
  const path = url.pathname;
  if (path.startsWith("/api") || path.startsWith("/auth") || path.startsWith("/rest") || path.startsWith("/storage")) {
    return true;
  }
  if (url.hostname.includes("supabase") || url.searchParams.has("apikey")) return true;
  if (path.includes("token") || path.includes("session")) return true;
  return false;
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (isSensitive(url)) return;

  // Navigations: network-first so deploys apply immediately.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          void caches.open(SHELL).then((cache) => cache.put("/index.html", copy));
          return res;
        })
        .catch(() => caches.match("/index.html")),
    );
    return;
  }

  // Hashed build assets only — cache-first.
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.match(req).then((hit) => {
        if (hit) return hit;
        return fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            void caches.open(SHELL).then((cache) => cache.put(req, copy));
          }
          return res;
        });
      }),
    );
    return;
  }

  if (ALLOW_CACHE.includes(url.pathname)) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req)),
    );
  }
});
