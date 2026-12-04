const CACHE_NAME = "fatureaqui-cache-v5";
const urlsToCache = [
  "/",
  "/favicon.png",
  "/icons/icon-192x192.png",
  "/icons/icon-512x512.png",
  "/icons/badge-72x72.png",
  "/manifest.json",
];

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(urlsToCache))
      .catch((err) => {
        console.warn("SW: Falha parcial ao pré-carregar cache:", err);
      }),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames.map((cacheName) => {
            if (cacheName !== CACHE_NAME) {
              return caches.delete(cacheName);
            }
          }),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  if (event.request.method !== "GET") return;
  if (!url.protocol.startsWith("http")) return;
  if (url.hostname === "localhost" || url.hostname === "127.0.0.1") return;
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/rest/")) return;

  if (
    event.request.mode === "navigate" ||
    (event.request.headers.get("accept") && event.request.headers.get("accept").includes("text/html"))
  ) {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response && response.status === 200) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(event.request);
          if (cached) return cached;
          const fallback = await caches.match("/");
          if (fallback) return fallback;
          return new Response("Offline", { status: 503, headers: { "Content-Type": "text/plain" } });
        }),
    );
    return;
  }

  event.respondWith(
    caches
      .match(event.request)
      .then((cachedResponse) => {
        if (cachedResponse) return cachedResponse;
        return fetch(event.request)
          .then((networkResponse) => {
            if (networkResponse && networkResponse.status === 200 && networkResponse.type === "basic") {
              const copy = networkResponse.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy)).catch(() => {});
            }
            return networkResponse;
          })
          .catch(() => new Response("", { status: 408, headers: { "Content-Type": "text/plain" } }));
      })
      .catch(() => fetch(event.request)),
  );
});

// ─── Push Notification Handler (Out-of-app / Background / Lock Screen) ───
self.addEventListener("push", (event) => {
  let payload = {
    title: "FatureAqui",
    body: "Tem uma nova notificação.",
    link: "/painel",
    icon: "/icons/icon-192x192.png",
    badge: "/icons/badge-72x72.png",
    tag: "fatureaqui-notification",
    sound: true,
    type: "info",
    event_key: "general",
  };

  try {
    if (event.data) {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    }
  } catch {
    if (event.data) {
      payload.body = event.data.text() || payload.body;
    }
  }

  const notifOptions = {
    body: payload.body,
    icon: payload.icon || "/icons/icon-192x192.png",
    badge: payload.badge || "/icons/badge-72x72.png",
    tag: payload.tag || `fatureaqui-${payload.event_key || "alert"}`,
    renotify: true,
    silent: payload.sound === false,
    vibrate: [180, 70, 180],
    requireInteraction: false,
    timestamp: payload.timestamp || Date.now(),
    data: {
      url: payload.link || "/painel",
      type: payload.type || "info",
      event_key: payload.event_key || "general",
      notification_id: payload.notification_id || null,
    },
    actions: [{ action: "open", title: "Abrir" }],
  };

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(payload.title || "FatureAqui", notifOptions),
      self.clients
        .matchAll({ type: "window", includeUncontrolled: true })
        .then((clientList) => {
          for (const client of clientList) {
            client.postMessage({
              type: "FATUREAQUI_PUSH_RECEIVED",
              payload,
            });
          }
        })
        .catch(() => {}),
    ]),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetPath = (event.notification.data && event.notification.data.url) || "/painel";
  const targetUrl = new URL(targetPath, self.location.origin).href;

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then(async (clientList) => {
        for (const client of clientList) {
          if (client.url.startsWith(self.location.origin) && "focus" in client) {
            await client.focus();
            client.postMessage({ type: "FATUREAQUI_NAVIGATE", url: targetPath });
            if ("navigate" in client) {
              try {
                await client.navigate(targetUrl);
              } catch {
                // Navigation via postMessage fallback already sent
              }
            }
            return;
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
      }),
  );
});
