"use client";
/* Mémoire du téléphone : chaque geste est d'abord gardé ici, affiché tout de suite, puis envoyé dès qu'il y a du réseau. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { applyEvent, mondayOf, type HelperEvent } from "@/lib/domain/aides";
import type { HelperState } from "@/lib/aides-server";

interface Saved {
  state: HelperState | null;
  queue: HelperEvent[];
}
type NewEvent = HelperEvent extends infer E ? (E extends HelperEvent ? Omit<E, "id" | "at"> : never) : never;

/** État du serveur, avec par-dessus les gestes pas encore envoyés */
function merge(state: HelperState | null, queue: HelperEvent[]): HelperState | null {
  if (!state) return null;
  const days = new Map(state.days.map((d) => [d.date, d]));
  const weeks = new Map(state.weeks.map((w) => [w.monday, w]));
  for (const e of queue) {
    const monday = mondayOf(e.date);
    const w = weeks.get(monday) || { monday, signed_at: null, ask: null, ask_by: null, validated_at: null, validated_by_name: null };
    if (e.kind === "sign") weeks.set(monday, { ...w, signed_at: e.at, ask: null });
    else {
      const d = applyEvent(days.get(e.date), e);
      if (typeof d === "string") continue;
      days.set(e.date, d);
      weeks.set(monday, { ...w, signed_at: null });
    }
  }
  return { ...state, days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)), weeks: [...weeks.values()] };
}

/** Copie de l'écran pour l'ouvrir sans réseau (relue par public/sw.js) */
async function keepPage(url: string) {
  if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator) || !("caches" in window)) return;
  await navigator.serviceWorker.register("/sw.js");
  const r = await fetch(url, { headers: { Accept: "text/html" } });
  if (!r.ok) return;
  await (await caches.open("heures-page")).put(url, r);
  const c = await caches.open("heures-files");
  const have = new Set((await c.keys()).map((k) => k.url));
  const want = performance.getEntriesByType("resource").map((e) => new URL(e.name));
  await Promise.allSettled(want.filter((u) => u.origin === location.origin && (u.pathname.startsWith("/_next/static/") || u.pathname === "/logo-crouzil.png") && !have.has(u.href)).map((u) => c.add(u.href)));
}

export function useHours(token: string, initial: HelperState | null) {
  const key = `heures:${token}`;
  const url = `/h/${token}`;
  const [s, setS] = useState<Saved>({ state: initial, queue: [] });
  const [gone, setGone] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  const ref = useRef(s);
  const busy = useRef(false);

  const write = useCallback(
    (v: Saved) => {
      ref.current = v;
      setS(v);
      try {
        localStorage.setItem(key, JSON.stringify(v));
      } catch {
        // mémoire pleine ou interdite : l'envoi direct reste possible
      }
    },
    [key],
  );

  const sync = useCallback(async () => {
    if (busy.current || !ref.current.state) return;
    busy.current = true;
    try {
      for (let again = true; again; ) {
        const sent = ref.current.queue.slice(0, 20);
        const r = await fetch(`${url}/sync`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ events: sent }) });
        if (r.status === 404) {
          // accès coupé : on ne garde rien sur ce téléphone
          localStorage.removeItem(key);
          void caches?.delete("heures-page");
          setGone(true);
          return;
        }
        // code à redonner : les gestes en attente restent sur le téléphone
        if (r.status === 401) return write({ ...ref.current, state: null });
        if (!r.ok) return;
        const j = (await r.json()) as { results: { id: string; error?: string }[]; state: HelperState };
        const done = new Set(j.results.map((x) => x.id));
        write({ state: j.state, queue: ref.current.queue.filter((e) => !done.has(e.id)) });
        j.results.forEach((x) => x.error && toast.error(x.error, { duration: 10000, position: "top-center" }));
        again = ref.current.queue.length > 0 && done.size > 0;
      }
    } catch {
      // pas de réseau : nouvel essai plus tard
    } finally {
      busy.current = false;
    }
  }, [key, url, write]);

  useEffect(() => {
    setNow(Date.now());
    try {
      const v = JSON.parse(localStorage.getItem(key) || "null") as Saved | null;
      // page ouverte sans réseau : la copie du téléphone est plus récente que la page.
      // Sans session, la page vient du serveur ou d'une copie : seul un envoi réussi peut le dire.
      if (v) write({ state: initial && v.state && v.state.at > initial.at ? v.state : initial, queue: v.queue || [] });
    } catch {}
    void sync();
    const tick = () => {
      setNow(Date.now());
      if (ref.current.queue.length) void sync();
    };
    const back = () => {
      if (document.visibilityState === "visible") {
        setNow(Date.now());
        void sync();
      }
    };
    const t = setInterval(tick, 20000);
    window.addEventListener("online", back);
    document.addEventListener("visibilitychange", back);
    return () => {
      clearInterval(t);
      window.removeEventListener("online", back);
      document.removeEventListener("visibilitychange", back);
    };
  }, [key, initial, sync, write]);

  const ready = !!s.state;
  useEffect(() => {
    if (ready) void keepPage(url).catch(() => {});
  }, [ready, url]);

  /** Garde le geste et l'envoie. Renvoie un message si le geste n'a pas de sens. */
  const push = useCallback(
    (e: NewEvent): string | null => {
      const ev = { ...e, id: crypto.randomUUID(), at: new Date().toISOString() } as HelperEvent;
      if (ev.kind !== "sign") {
        const d = applyEvent(merge(ref.current.state, ref.current.queue)?.days.find((x) => x.date === ev.date), ev);
        if (typeof d === "string") return d;
      }
      write({ ...ref.current, queue: [...ref.current.queue, ev] });
      setNow(Date.now());
      void sync();
      return null;
    },
    [sync, write],
  );
  const open = useCallback(
    (state: HelperState) => {
      write({ ...ref.current, state });
      void sync();
    },
    [sync, write],
  );

  const view = useMemo(() => merge(s.state, s.queue), [s]);
  return { view, waiting: s.queue.length, now, gone, push, open };
}
