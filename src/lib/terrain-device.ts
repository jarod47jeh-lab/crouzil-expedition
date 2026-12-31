"use client";
/* Ce que l'appli installe sur le téléphone : service worker, notifications, copie de l'écran pour l'ouvrir sans réseau. */
import { subscribePush, unsubscribePush } from "@/lib/actions/terrain";

const VAPID = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "";
const PAGE = "terrain-page";
const FILES = "terrain-files";
const hasSW = () => typeof navigator !== "undefined" && "serviceWorker" in navigator;

export async function registerWorker() {
  // en développement, les fichiers changent sans changer de nom : pas de copie locale
  if (!hasSW() || process.env.NODE_ENV !== "production") return;
  await navigator.serviceWorker.register("/sw.js");
}

/** Garde une copie de l'écran et de ses fichiers pour l'ouvrir sans réseau */
export async function savePage() {
  if (!hasSW() || !("caches" in window) || process.env.NODE_ENV !== "production") return;
  const r = await fetch("/terrain", { headers: { Accept: "text/html" } });
  if (!r.ok || r.redirected) return;
  await (await caches.open(PAGE)).put("/terrain", r);
  const want = new Set(
    performance
      .getEntriesByType("resource")
      .map((e) => new URL(e.name))
      .filter((u) => u.origin === location.origin && (u.pathname.startsWith("/_next/static/") || u.pathname.startsWith("/terrain/") || u.pathname === "/logo-crouzil.png"))
      .map((u) => u.href),
  );
  for (const k of ["cmd", "stk", "con", "cli", "aut"]) want.add(new URL(`/terrain/cat-${k}.svg`, location.origin).href);
  const c = await caches.open(FILES);
  const have = new Set((await c.keys()).map((k) => k.url));
  await Promise.allSettled([...want].filter((u) => !have.has(u)).map((u) => c.add(u)));
}

export type PushState = "ok" | "ask" | "install" | "denied" | "none";
export async function pushState(): Promise<PushState> {
  if (!VAPID || !hasSW()) return "none";
  const ios = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  // sur iPhone, les notifications n'existent que dans l'appli ajoutée à l'écran d'accueil
  if (ios && !matchMedia("(display-mode: standalone)").matches) return "install";
  if (!("PushManager" in window) || !("Notification" in window)) return "none";
  if (Notification.permission === "denied") return "denied";
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  return sub && Notification.permission === "granted" ? "ok" : "ask";
}

const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
type Save = (sub: PushSubscription) => Promise<void>;
async function sendSubscription(sub: PushSubscription) {
  const k = sub.toJSON().keys!;
  const r = await subscribePush(sub.endpoint, k.p256dh, k.auth);
  if (!r.ok) throw new Error(r.error);
}
/** À appeler depuis un appui sur un bouton */
export async function enablePush(save: Save = sendSubscription): Promise<PushState> {
  if ((await Notification.requestPermission()) !== "granted") return pushState();
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(VAPID) }));
  await save(sub);
  return "ok";
}
/** Rattache ce téléphone au compte connecté (l'abonnement a pu changer) */
export async function refreshPush(save: Save = sendSubscription) {
  if (!hasSW()) return;
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager?.getSubscription();
  if (sub) await save(sub);
}

/** Avant la déconnexion : plus de notifications ni de copie de l'écran pour la personne suivante */
export async function forgetDevice() {
  try {
    if (hasSW()) {
      const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager?.getSubscription();
      if (sub) {
        await unsubscribePush(sub.endpoint);
        await sub.unsubscribe();
      }
    }
    if ("caches" in window) await caches.delete(PAGE);
  } catch {
    // la déconnexion doit aboutir quand même
  }
}
