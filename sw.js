// ===== Service Worker — MonActu =====
const CACHE_NAME = "monactu-v1";
const ASSETS = ["/", "/index.html", "/app.js", "/manifest.json", "/icons/icon192.png"];

// ===== INSTALL =====
self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(ASSETS).catch(() => {}))
  );
  self.skipWaiting();
});

// ===== ACTIVATE =====
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// ===== FETCH — réseau d'abord, cache en fallback =====
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  e.respondWith(
    fetch(e.request)
      .then(res => {
        if (res.ok) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then(c => c.put(e.request, clone));
        }
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});

// ===== MESSAGES depuis l'app =====
self.addEventListener("message", (e) => {
  if (e.data?.type === "SHOW_NOTIF") {
    const { title, body, url } = e.data;
    self.registration.showNotification(title, {
      body,
      icon: "/icons/icon192.png",
      badge: "/icons/icon72.png",
      vibrate: [100, 50, 100],
      data: { url },
      actions: [{ action: "open", title: "Voir" }]
    });
  }
});

// ===== PUSH (notifications serveur) =====
self.addEventListener("push", (e) => {
  let data = { title: "MonActu", body: "Nouvelle notification" };
  try { data = e.data.json(); } catch (_) {}

  e.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: "/icons/icon192.png",
      badge: "/icons/icon72.png",
      vibrate: [100, 50, 100],
      data: { url: data.url || "/" }
    })
  );
});

// ===== CLIC sur notification =====
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = e.notification.data?.url || "/";
  e.waitUntil(
    clients.matchAll({ type: "window" }).then(windowClients => {
      for (const client of windowClients) {
        if (client.url === url && "focus" in client) return client.focus();
      }
      if (clients.openWindow) return clients.openWindow(url);
    })
  );
});

// ===== BACKGROUND SYNC — check toutes les heures =====
self.addEventListener("periodicsync", (e) => {
  if (e.tag === "check-news") {
    e.waitUntil(checkAndNotify());
  }
});

async function checkAndNotify() {
  // Cette fonction tourne en arrière-plan même si l'app est fermée
  try {
    const res = await fetch("https://api.rss2json.com/v1/api.json?rss_url=" +
      encodeURIComponent("https://www.lequipe.fr/rss/actu_rss_Paris-Saint-Germain.xml") +
      "&count=3&api_key=public");
    const data = await res.json();
    const latest = data.items?.[0];
    if (latest) {
      const cache = await caches.open(CACHE_NAME);
      const stored = await cache.match("last-psg-title");
      const lastTitle = stored ? await stored.text() : "";
      if (latest.title !== lastTitle) {
        await cache.put("last-psg-title", new Response(latest.title));
        await self.registration.showNotification("🔵 PSG — Nouvelle actu", {
          body: latest.title,
          icon: "/icons/icon192.png",
          data: { url: latest.link }
        });
      }
    }
  } catch (e) {}
}
