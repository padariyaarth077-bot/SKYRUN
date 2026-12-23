/* global self, caches, clients */
const { root, build, icons } = self.SKYRUN_PWA;
const cachePrefix = `skyrun-admin-static-${encodeURIComponent(root)}-`;
const cacheName = cachePrefix + build;
const within = (url) =>
  url.origin === self.location.origin &&
  (url.pathname === root || url.pathname.startsWith(root + "/"));
const offline = new Response(
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Skyrun Admin · Offline</title><body style="font:16px system-ui;background:#f7f6fd;color:#231b4d;margin:0;padding:max(32px,env(safe-area-inset-top)) 24px"><main style="max-width:32rem;margin:10vh auto"><h1>Skyrun Admin is offline</h1><p>Reconnect to access the CRM.</p><p><a href="${root}">Try again</a></p></main></body></html>`,
  { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
);

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(cacheName)
      .then((cache) =>
        cache.addAll(
          icons.map(
            (icon) =>
              new Request(icon, { credentials: "omit", cache: "reload", redirect: "error" }),
          ),
        ),
      ),
  );
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith(cachePrefix) && name !== cacheName)
          .map((name) => caches.delete(name)),
      );
      await clients.claim();
    })(),
  );
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (request.mode === "navigate" && within(url)) {
    event.respondWith(fetch(request, { cache: "no-store" }).catch(() => offline.clone()));
  } else if (url.origin === self.location.origin && !url.search && icons.includes(url.pathname)) {
    event.respondWith(
      caches
        .open(cacheName)
        .then(async (cache) => (await cache.match(url.pathname)) ?? fetch(request)),
    );
  }
});
self.addEventListener("message", (event) => {
  if (!event.source?.url || !within(new URL(event.source.url))) return;
  if (event.data?.type === "GET_BUILD") {
    event.ports[0]?.postMessage(build);
    return;
  }
  if (event.data?.type === "APPLY_UPDATE") {
    event.waitUntil(
      (async () => {
        const open = (await clients.matchAll({ type: "window", includeUncontrolled: true })).filter(
          (client) => within(new URL(client.url)),
        );
        if (open.some((client) => client.id !== event.source.id)) {
          event.ports[0]?.postMessage("close-other-windows");
          return;
        }
        event.ports[0]?.postMessage("activating");
        await self.skipWaiting();
      })(),
    );
  }
  if (event.data?.type === "CLEAR_ALERTS") {
    if (self.Notification?.permission !== "granted") return;
    event.waitUntil(
      (async () => {
        for (const notice of await self.registration.getNotifications()) notice.close();
        await self.navigator.clearAppBadge?.().catch(() => {});
      })(),
    );
  }
});
self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      let payload = {};
      try {
        const data = event.data?.json();
        if (data && typeof data === "object") payload = data;
      } catch {
        /* Fall back to generic content. */
      }
      const messages = {
        RIDE_ENQUIRY: "New ride enquiry",
        CONTACT_MESSAGE: "New website enquiry",
        CHAT_MESSAGE: "New customer message",
        CHAT_HANDOFF: "Customer chat needs attention",
        COMMUNICATION_FAILED: "Email delivery needs attention",
      };
      const id = /^[0-9a-f-]{36}$/i.test(payload.id) ? payload.id : null;
      const tag = /^[0-9a-f-]{36}$/i.test(payload.tag) ? payload.tag : (id ?? "skyrun-admin");
      const windows = await clients.matchAll({ type: "window", includeUncontrolled: true });
      const foreground = windows.some(
        (client) => client.visibilityState === "visible" && within(new URL(client.url)),
      );
      await self.registration.showNotification("Skyrun Limo", {
        body: Object.hasOwn(messages, payload.kind)
          ? messages[payload.kind] + ". Open Skyrun for details."
          : "Open Skyrun to view your notifications.",
        icon: icons[0],
        tag,
        data: { id },
        // Let iOS choose the alert sound even if it still reports the window as visible.
        silent: payload.kind !== "TEST" && foreground,
      });
      if (Number.isSafeInteger(payload.unread) && payload.unread >= 0)
        await self.navigator.setAppBadge?.(payload.unread).catch(() => {});
    })(),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const id = event.notification.data?.id;
  const destination = /^[0-9a-f-]{36}$/i.test(id)
    ? root + "/pwa-open?notice=" + encodeURIComponent(id)
    : root + "/m/notifications";
  event.waitUntil(
    (async () => {
      const windows = await clients.matchAll({ type: "window", includeUncontrolled: true });
      const match = windows.find(
        (client) => client.url === new URL(destination, self.location.origin).href,
      );
      if (match) await match.focus();
      else await clients.openWindow(destination);
    })(),
  );
});
