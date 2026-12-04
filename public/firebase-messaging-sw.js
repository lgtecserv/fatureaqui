// Firebase Cloud Messaging (fature-aqui-36be3 / com.fatureaqui.app) background fallback worker
self.addEventListener("push", (event) => {
  let data = {
    title: "FatureAqui",
    body: "Nova notificação recebida.",
    link: "/painel",
    icon: "/icons/icon-192x192.png",
    badge: "/icons/badge-72x72.png",
  };

  try {
    if (event.data) {
      const json = event.data.json();
      const notif = json.notification || json;
      const custom = json.data || {};
      data = {
        title: notif.title || json.title || data.title,
        body: notif.body || json.body || data.body,
        link: custom.url || json.fcmOptions?.link || json.link || data.link,
        icon: notif.icon || data.icon,
        badge: data.badge,
      };
    }
  } catch {
    if (event.data) {
      data.body = event.data.text() || data.body;
    }
  }

  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: data.icon,
      badge: data.badge,
      silent: false,
      renotify: true,
      vibrate: [180, 70, 180],
      data: { url: data.link },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || "/painel";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientsArr) => {
      for (const client of clientsArr) {
        if (client.url.startsWith(self.location.origin) && "focus" in client) {
          client.focus();
          client.postMessage({ type: "FATUREAQUI_NAVIGATE", url: target });
          return;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(new URL(target, self.location.origin).href);
      }
    }),
  );
});
