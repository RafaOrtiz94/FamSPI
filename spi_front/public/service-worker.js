/**
 * Service Worker minimo para permitir que la PWA (guardada en pantalla de
 * inicio de iOS/Android) cargue el shell de la app sin internet.
 *
 * Reglas de seguridad (evitan repetir el problema anterior de usuarios
 * atascados con una version vieja/rota):
 * 1. El HTML (index.html) es siempre "network-first": si hay internet,
 *    SIEMPRE se pide fresco al servidor. Solo se usa la copia guardada
 *    cuando el fetch de red falla por completo (sin conexion).
 * 2. Los archivos de /static/ (JS/CSS con hash en el nombre) son
 *    inmutables por construccion -- un build nuevo genera nombres de
 *    archivo distintos, nunca sobreescribe uno viejo -- asi que cachearlos
 *    "para siempre" es seguro y nunca sirve un archivo desactualizado.
 * 3. Nunca se intercepta nada que no sea GET del mismo origen -- las
 *    llamadas a la API (otro origen) y todos los POST/PUT/DELETE pasan de
 *    largo sin tocar el Service Worker.
 */

const SHELL_CACHE = "spi-shell-v1";
const ASSETS_CACHE = "spi-assets-v1";
const MAX_ASSET_ENTRIES = 80;
const SHELL_URL = "/index.html";
const OFFLINE_URL = "/offline.html";
const SHELL_PRECACHE_URLS = [
  SHELL_URL,
  OFFLINE_URL,
  "/manifest.json",
  "/favicon.ico",
  "/apple-touch-icon.png",
  "/logo192.png",
  "/logo512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      await cache.addAll(SHELL_PRECACHE_URLS);
      self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== SHELL_CACHE && key !== ASSETS_CACHE)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
      const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      clients.forEach((client) => {
        client.postMessage({ type: "SW_ACTIVATED" });
      });
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event?.data?.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

async function trimCache(cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  const excess = keys.length - maxEntries;
  if (excess <= 0) return;
  await Promise.all(keys.slice(0, excess).map((key) => cache.delete(key)));
}

async function networkFirstShell(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      cache.put(SHELL_URL, response.clone());
    }
    return response;
  } catch (err) {
    const cached = await cache.match(SHELL_URL);
    if (cached) return cached;
    const offlineFallback = await cache.match(OFFLINE_URL);
    if (offlineFallback) return offlineFallback;
    throw err;
  }
}

async function cacheFirstAsset(request) {
  const cache = await caches.open(ASSETS_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok) {
    cache.put(request, response.clone());
    trimCache(ASSETS_CACHE, MAX_ASSET_ENTRIES);
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirstShell(request));
    return;
  }

  // Cache-first solo para archivos con hash en el nombre (main.abc123.js): son inmutables.
  // En desarrollo los archivos no llevan hash (bundle.js) y cambian con cada guardado; si se
  // cachearan, el navegador seguiria corriendo codigo viejo.
  if (url.pathname.startsWith("/static/") && /\.[0-9a-f]{6,}\./i.test(url.pathname.split("/").pop() || "")) {
    event.respondWith(cacheFirstAsset(request));
  }
});

self.addEventListener("push", (event) => {
  if (!event.data) return;

  let payload = {};
  try {
    payload = event.data.json();
  } catch (_error) {
    payload = { title: "FamSPI", body: event.data.text() };
  }

  const title = payload.title || "FamSPI";
  const options = {
    body: payload.body || "Tienes una nueva notificacion",
    icon: "/logo192.png",
    badge: "/apple-touch-icon.png",
    tag: payload.tag || "famspi-notification",
    renotify: Boolean(payload.renotify),
    requireInteraction: Boolean(payload.requireInteraction),
    data: payload.data || {},
  };

  // Además de mostrarla, avisa a las pestañas abiertas para que la campana se actualice al
  // instante (sin acortar el sondeo de 10 min contra la base).
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(title, options),
      self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
        clients.forEach((client) => client.postMessage({ type: "SPI_NOTIFICATION" }));
      }),
    ]),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const targetUrl = event.notification?.data?.url || "/";
  const normalizedTarget = new URL(targetUrl, self.location.origin).toString();

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (client.url === normalizedTarget && "focus" in client) {
          return client.focus();
        }
      }

      if (self.clients.openWindow) {
        return self.clients.openWindow(normalizedTarget);
      }
      return undefined;
    }),
  );
});
