const VERSION = __CACHE_VERSION__;
const PRECACHE_URLS = __PRECACHE_URLS__;
const BASE_PATH = new URL(self.registration.scope).pathname;
const CACHE_PREFIX = `kanji-dash-precache-${encodeURIComponent(BASE_PATH)}-`;
const CACHE_NAME = `${CACHE_PREFIX}${VERSION}`;
const PRECACHE_PATHS = new Set(PRECACHE_URLS);
const APP_PATHS = new Set(["", "camp", "collection", "map", "practice", "run", "world"]);

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(
      PRECACHE_URLS.map((url) => new Request(url, { cache: "reload" })),
    )),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (!url.pathname.startsWith(BASE_PATH)) return;
  const path = url.pathname.slice(BASE_PATH.length).replace(/\/$/, "");
  const isAppNavigation = request.mode === "navigate" && APP_PATHS.has(path);
  if (!isAppNavigation && !PRECACHE_PATHS.has(url.pathname)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(isAppNavigation ? `${BASE_PATH}offline.html` : url.pathname);
    return cached || fetch(request);
  })());
});

self.addEventListener("push", (event) => {
  let message = {};
  try { message = event.data ? event.data.json() : {}; } catch {}
  if (!message || typeof message !== "object") message = {};
  for (const key of ["title", "body", "tag"]) if (typeof message[key] !== "string") delete message[key];
  event.waitUntil(self.registration.showNotification(message.title || "Your kanji are waiting 🏮", {
    body: message.body || "A few minutes today keeps them fresh.",
    tag: message.tag || "daily-reminder",
    icon: `${BASE_PATH}icons/icon-192.png`,
    lang: "en",
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const open = windows.find((client) => new URL(client.url).pathname.startsWith(BASE_PATH));
    if (open) return open.focus();
    return self.clients.openWindow(BASE_PATH);
  })());
});
