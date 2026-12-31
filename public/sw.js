/* Service worker : notifications des remontées terrain et des heures (rappel du vendredi), et ouverture sans réseau de l'écran commercial et des heures des aides-chauffeurs (/h/…).
   Les pages gardées sont déposées par ces écrans eux-mêmes ; ici on ne fait que les relire. */
const PAGE = "terrain-page";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  if (u.pathname.startsWith("/_next/static/") || u.pathname.startsWith("/terrain/") || u.pathname === "/logo-crouzil.png") {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request)));
  } else if (e.request.mode === "navigate" && /^\/h\/[0-9a-f]+$/.test(u.pathname)) {
    e.respondWith(
      (async () => {
        const saved = await caches.match(u.pathname, { cacheName: "heures-page" });
        if (!saved) return fetch(e.request);
        const late = new Promise((_, no) => setTimeout(() => no(new Error("lent")), 6000));
        return Promise.race([fetch(e.request), late]).catch(() => saved);
      })(),
    );
  } else if (e.request.mode === "navigate" && (u.pathname === "/terrain" || u.pathname === "/")) {
    e.respondWith(
      (async () => {
        const saved = await caches.match("/terrain", { cacheName: PAGE });
        if (!saved) return fetch(e.request);
        const late = new Promise((_, no) => setTimeout(() => no(new Error("lent")), 6000));
        return Promise.race([fetch(e.request), late]).catch(() => (u.pathname === "/" ? Response.redirect("/terrain") : saved));
      })(),
    );
  }
});

self.addEventListener("push", (e) => {
  let d = {};
  try {
    d = e.data.json();
  } catch {}
  e.waitUntil(
    self.registration.showNotification(d.title || "Remontées terrain", {
      body: d.body || "",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: d.tag,
      renotify: !!d.tag,
      data: { url: typeof d.url === "string" && /^\/(terrain|h\/)/.test(d.url) ? d.url : "/terrain" },
    }),
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data.url, location.origin).href;
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((l) => {
      const c = l.find((x) => new URL(x.url).pathname === new URL(url).pathname);
      // l'écran ouvert change de vue lui-même : un texte en cours de saisie n'est pas perdu
      if (c) return c.focus().then(() => c.postMessage({ open: url }));
      return self.clients.openWindow(url);
    }),
  );
});
