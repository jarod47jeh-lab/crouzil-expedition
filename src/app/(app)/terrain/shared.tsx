"use client";
/* eslint-disable @next/next/no-img-element */
import { useSearchParams } from "next/navigation";
import { Bell, Check, Clock, Share, Truck } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { ActionResult } from "@/lib/actions/crud";
import { loadFeed } from "@/lib/actions/terrain";
import { daysLeft, deliverySoon, duration, FIELD_CATEGORIES, FIELD_STATUS, FIELD_STEPS, firstWords, remaining, shortDay, when, type FieldCategory, type FieldFeed, type FieldReport } from "@/lib/domain/terrain";
import { enablePush, pushState, refreshPush, registerWorker, type PushState } from "@/lib/terrain-device";
import { cn } from "@/lib/utils";

/** Données de l'écran : rechargées toutes les 25 s, au retour sur l'appli et après chaque action. Une panne réseau garde l'écran tel quel. */
export function useFeed(initial: FieldFeed) {
  const [feed, setFeed] = useState(initial);
  const [now, setNow] = useState(() => Date.parse(initial.now));
  const [busy, setBusy] = useState(false);
  const skew = useRef<number | null>(null);
  const turn = useRef(0);

  const reload = useCallback(async () => {
    const mine = ++turn.current;
    try {
      const f = await loadFeed();
      if (!f || mine !== turn.current) return;
      skew.current = Date.parse(f.now) - Date.now();
      setFeed(f);
      setNow(Date.parse(f.now));
    } catch {
      // pas de réseau : on réessaiera
    }
  }, []);

  useEffect(() => {
    // page ouverte sans réseau : « now » date de la copie, on se fie à l'horloge du téléphone
    skew.current ??= 0;
    const tick = setInterval(() => setNow(Date.now() + skew.current!), 15_000);
    const poll = setInterval(() => document.visibilityState === "visible" && void reload(), 25_000);
    const back = () => document.visibilityState === "visible" && void reload();
    void reload();
    document.addEventListener("visibilitychange", back);
    window.addEventListener("online", back);
    return () => {
      clearInterval(tick);
      clearInterval(poll);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("online", back);
    };
  }, [reload]);

  /** Lance une action, affiche l'erreur éventuelle, recharge. Renvoie true si elle a réussi. */
  const act = useCallback(
    async (f: () => Promise<ActionResult>, ok?: string) => {
      setBusy(true);
      try {
        const r = await f();
        if (!r.ok) toast.error(r.error);
        else if (ok) toast.success(ok);
        await reload();
        return r.ok;
      } catch {
        toast.error("Pas de réseau, ou session expirée. Réessayez.");
        return false;
      } finally {
        setBusy(false);
      }
    },
    [reload],
  );
  return { feed, now, reload, act, busy };
}

/** Vue courante dans l'adresse : le bouton Retour du téléphone fonctionne, même sans réseau. */
export function useView() {
  const sp = useSearchParams();
  const go = useCallback((params: Record<string, string>, replace = false) => {
    const q = new URLSearchParams(params).toString();
    window.history[replace ? "replaceState" : "pushState"](null, "", "/terrain" + (q ? "?" + q : ""));
  }, []);
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMsg = (e: MessageEvent) => {
      if (typeof e.data?.open === "string") window.history.pushState(null, "", new URL(e.data.open).search ? "/terrain" + new URL(e.data.open).search : "/terrain");
    };
    navigator.serviceWorker.addEventListener("message", onMsg);
    return () => navigator.serviceWorker.removeEventListener("message", onMsg);
  }, []);
  return { get: (k: string) => sp.get(k), go };
}

export function Scene({ c, className }: { c: FieldCategory; className?: string }) {
  return <img src={`/terrain/cat-${c}.svg`} alt="" width={160} height={100} className={cn("object-cover", className)} />;
}

const tag = "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[13px] font-semibold whitespace-nowrap";
export function Tags({ r, minutes, now }: { r: FieldReport; minutes: number; now: number }) {
  const left = remaining(r, minutes, now);
  const days = daysLeft(r, now);
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {r.urgent && <span className={cn(tag, "bg-brand text-brand-ink")}>Urgent</span>}
      <span className={cn(tag, r.status === "done" ? "bg-ok/12 text-ok" : r.status === "doing" ? "bg-warn/14 text-warn" : "bg-surface-2 text-ink")}>{FIELD_STATUS[r.status]}</span>
      {left != null && (
        <span className={cn(tag, left <= 0 ? "bg-brand/10 text-brand" : left <= 15 ? "bg-warn/14 text-warn" : "bg-surface-2 text-ink")}>
          <Clock className="h-3.5 w-3.5" /> {left > 0 ? `Reste ${duration(left)}` : "Délai dépassé"}
        </span>
      )}
      {days != null && (
        <span className={cn(tag, days <= 0 ? "bg-brand/10 text-brand" : deliverySoon(r, now) ? "bg-warn/14 text-warn" : "bg-surface-2 text-ink")}>
          <Truck className="h-3.5 w-3.5" /> {days < 0 ? "Livraison passée" : days === 0 ? "Livraison aujourd'hui" : days === 1 ? "Livraison demain" : `Livraison ${shortDay(r.deliver_on!)}`}
        </span>
      )}
    </span>
  );
}

export function ReportCard({ r, me, minutes, now, on, onClick }: { r: FieldReport; me?: string; minutes: number; now: number; on?: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      aria-current={on || undefined}
      className={cn("press block w-full rounded-xl border bg-surface p-3 text-left", on ? "border-brand ring-1 ring-brand" : "border-line hover:border-ink/25")}
    >
      <span className="flex items-center gap-2.5">
        <Scene c={r.category} className="h-10 w-[54px] shrink-0 rounded-md" />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate font-semibold">{r.client_name}</span>
            <span className="shrink-0 text-[13px] text-muted">{when(r.created_at, now)}</span>
          </span>
          <span className="block truncate text-[13px] text-muted">
            {FIELD_CATEGORIES[r.category]}, par {r.author === me ? "moi" : r.author_name}
          </span>
        </span>
      </span>
      <span className="mt-2 mb-2 line-clamp-2 text-[15px] leading-snug break-words">{firstWords(r)}</span>
      <Tags r={r} minutes={minutes} now={now} />
    </button>
  );
}

export function Steps({ r }: { r: FieldReport }) {
  const at = FIELD_STEPS.indexOf(r.status);
  return (
    <ol className="my-4 grid grid-cols-4" aria-label="Avancement">
      {FIELD_STEPS.map((s, i) => (
        <li key={s} aria-current={i === at ? "step" : undefined} className={cn("relative pt-8 text-center text-[13px]", i <= at ? "font-semibold" : "text-muted")}>
          {i > 0 && (
            <span className="absolute top-[11px] right-1/2 h-[3px] w-full bg-line">
              <span className="step-line block h-full bg-brand" style={{ transform: `scaleX(${i <= at ? 1 : 0})` }} />
            </span>
          )}
          <span className={cn("step-dot absolute top-0 left-1/2 z-[1] -ml-3 grid h-6 w-6 place-items-center rounded-full border-2", i <= at ? "border-brand bg-brand text-brand-ink" : "border-line bg-surface")}>
            {i <= at && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
          </span>
          {FIELD_STATUS[s]}
        </li>
      ))}
    </ol>
  );
}

export function Thread({ r, me, now }: { r: FieldReport; me: string; now: number }) {
  // seuls les messages arrivés pendant la lecture s'animent, pas ceux déjà là à l'ouverture
  const [old] = useState(() => new Set(r.messages.map((m) => m.id)));
  return (
    <>
      {r.photos.length > 0 && (
        <div className="mb-3 grid grid-cols-2 gap-2">
          {r.photos.map((p, i) => (
            <a key={p} href={p} target="_blank" rel="noreferrer" className={r.photos.length === 1 ? "col-span-2" : ""}>
              <img src={p} alt={`Photo ${i + 1} de la remontée`} className="h-40 w-full rounded-xl object-cover" />
            </a>
          ))}
        </div>
      )}
      {r.messages.map((m) =>
        m.kind === "event" ? (
          <p key={m.id} className={cn("my-3 text-center text-sm text-muted", !old.has(m.id) && "appear")}>
            {m.body}, {when(m.created_at, now)}
          </p>
        ) : (
          <div key={m.id} className={cn("mb-2 w-fit max-w-[88%] rounded-2xl px-3 py-2 text-[15px] break-words whitespace-pre-line", m.author === me ? "ml-auto bg-brand/10" : "border border-line bg-bg", !old.has(m.id) && "appear")}>
            <span className="block text-[13px] font-semibold text-muted">
              {m.author === me ? "Moi" : m.author_name}, {when(m.created_at, now)}
            </span>
            {m.body}
          </div>
        ),
      )}
    </>
  );
}

/** Invite à activer les notifications, tant qu'elles ne le sont pas sur cet appareil */
export function PushCard() {
  const [st, setSt] = useState<PushState>("none");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void (async () => {
      try {
        await registerWorker();
        const s = await pushState();
        setSt(s);
        if (s === "ok") await refreshPush();
      } catch {
        // sans service worker, l'appli marche sans notifications
      }
    })();
  }, []);
  if (st === "none" || st === "ok") return null;
  return (
    <div className="mb-4 flex items-start gap-3 rounded-xl border border-line bg-surface p-3 text-sm">
      {st === "install" ? <Share className="mt-0.5 h-5 w-5 shrink-0 text-brand" /> : <Bell className="mt-0.5 h-5 w-5 shrink-0 text-brand" />}
      <div className="min-w-0 flex-1">
        {st === "install" && (
          <p>
            <b className="font-semibold">Pour recevoir les notifications</b>, touche Partager dans Safari puis « Sur l&apos;écran d&apos;accueil », et ouvre l&apos;appli depuis sa nouvelle icône.
          </p>
        )}
        {st === "denied" && <p>Les notifications sont bloquées sur cet appareil. Autorise-les dans les réglages du téléphone.</p>}
        {st === "ask" && (
          <button
            disabled={busy}
            className="min-h-11 w-full text-left font-semibold text-brand disabled:opacity-50"
            onClick={async () => {
              setBusy(true);
              try {
                const s = await enablePush();
                setSt(s);
                if (s === "ok") toast.success("Notifications activées");
              } catch {
                toast.error("Activation impossible. Réessaie avec du réseau.");
              }
              setBusy(false);
            }}
          >
            Activer les notifications
            <span className="block font-normal text-muted">Pour être prévenu à chaque réponse</span>
          </button>
        )}
      </div>
    </div>
  );
}
