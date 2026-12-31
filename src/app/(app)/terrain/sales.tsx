"use client";
/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import { Bell, Camera, ChevronLeft, House, List, Megaphone, MessageCircle, Mic, Send, UserRound, WifiOff, X, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Logo } from "@/components/app/logo";
import { openReport, readNotifications, replyReport } from "@/lib/actions/terrain";
import { duration, FIELD_CATEGORIES, matches, nextDays, parisDay, reportText, shortDay, when, type FieldCategory, type FieldFeed } from "@/lib/domain/terrain";
import { compressImage } from "@/lib/image";
import { savePage } from "@/lib/terrain-device";
import { queueDrop, queueList, queuePut, syncQueue, type Queued } from "@/lib/terrain-queue";
import { cn } from "@/lib/utils";
import { PushCard, ReportCard, Scene, Steps, Tags, Thread, useFeed, useView } from "./shared";

type Tab = "accueil" | "toutes" | "infos" | "notifs";
const TABS: [Tab, LucideIcon, string][] = [
  ["accueil", House, "Accueil"],
  ["toutes", List, "Remontées"],
  ["infos", Megaphone, "Infos"],
  ["notifs", Bell, "Notifs"],
];
const wide = "press flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border-[1.5px] border-line bg-surface px-3 font-medium";
const chip = "min-h-11 rounded-xl border-[1.5px] px-3.5 text-[15px] font-medium";
const chipOn = (on: boolean) => cn(chip, on ? "border-ink bg-ink text-bg" : "border-line bg-surface");

/** Écran du commercial. « embedded » : aperçu dans l'écran du dépôt. */
export function SalesView({ initial, embedded }: { initial: FieldFeed; embedded?: boolean }) {
  const { feed, now, reload, act, busy } = useFeed(initial);
  const { get, go: goto } = useView();
  // ouvert depuis le dépôt, chaque écran doit garder la vue « commercial » dans l'adresse, sinon on retombe sur le dépôt
  const go: typeof goto = embedded ? (p, replace) => goto({ vue: "commercial", ...p }, replace) : goto;
  const [queue, setQueue] = useState<Queued[]>([]);
  const me = feed.me.id;

  const refreshQueue = useCallback(async () => {
    try {
      setQueue(await queueList(me));
    } catch {
      // stockage du téléphone indisponible
    }
  }, [me]);
  const sync = useCallback(async () => {
    const before = (await queueList(me).catch(() => [])).filter((q) => !q.error).length;
    if (before) {
      await syncQueue(me);
      await refreshQueue();
      await reload();
    }
  }, [me, refreshQueue, reload]);

  useEffect(() => {
    void refreshQueue().then(sync);
    if (!embedded) void savePage().catch(() => {});
    const back = () => document.visibilityState === "visible" && void sync();
    const t = setInterval(back, 20_000);
    window.addEventListener("online", back);
    document.addEventListener("visibilitychange", back);
    return () => {
      clearInterval(t);
      window.removeEventListener("online", back);
      document.removeEventListener("visibilitychange", back);
    };
  }, [refreshQueue, sync, embedded]);

  const cat = get("n") as FieldCategory | null;
  const rid = get("r");
  const sid = get("s");
  const tab = (TABS.find(([k]) => k === get("t"))?.[0] || "accueil") as Tab;
  const report = feed.reports.find((r) => r.id === rid);
  const unread = feed.notifications.filter((n) => !n.read).length;
  const back = () => (window.history.length > 1 ? window.history.back() : go({}, true));
  const box = cn("mx-auto flex w-full flex-col overflow-hidden bg-bg", embedded ? "h-[760px] max-w-[400px] rounded-2xl border border-line" : "h-dvh max-w-lg pt-[env(safe-area-inset-top)]");

  // ouvrir une remontée marque ses notifications comme lues
  const unreadHere = !!rid && feed.notifications.some((n) => n.report_id === rid && !n.read);
  useEffect(() => {
    if (unreadHere && rid) void openReport(rid).then(reload, () => {});
  }, [unreadHere, rid, reload]);
  const seeInfos = tab === "infos" && !cat && !rid && feed.notifications.some((n) => n.broadcast_id && !n.read);
  useEffect(() => {
    if ((tab === "notifs" || seeInfos) && unread) {
      const t = setTimeout(() => void readNotifications().then(reload, () => {}), 1500);
      return () => clearTimeout(t);
    }
  }, [tab, seeInfos, unread, reload]);

  if (cat && FIELD_CATEGORIES[cat])
    return (
      <div className={box}>
        <NewReport
          key={cat}
          cat={cat}
          feed={feed}
          now={now}
          onBack={back}
          onOpen={(id) => go({ r: id })}
          onSend={async (q) => {
            await queuePut(q);
            await refreshQueue();
            go({ s: q.id }, true);
            void sync();
          }}
        />
      </div>
    );

  if (sid) {
    const q = queue.find((x) => x.id === sid);
    const r = feed.reports.find((x) => x.id === sid);
    const sent = !q || (!!q.sent && !q.error);
    return (
      <div className={box}>
        <div className="grid flex-1 place-content-center justify-items-center gap-3 bg-[#ce0013] p-6 text-center text-white dark:bg-[#7d000c]" role="status">
          <SentCap key={String(sent)} sent={sent} />
          <h1 key={`t${sent}`} className={cn("text-[27px] font-semibold", sent && "appear")}>{q?.error ? "Envoi refusé" : q && !q.sent ? (navigator.onLine ? "Envoi en cours" : "Gardé sur le téléphone") : "C'est envoyé"}</h1>
          <p className="max-w-xs">
            {q?.error
              ? q.error
              : q && !q.sent
                ? "La remontée est gardée sur ton téléphone. Elle part toute seule dès que ça capte, avec l'appli ouverte."
                : `${r?.assignee_name || "Le dépôt"} est prévenu. ${r?.urgent ? `Prise en charge attendue avant ${when(new Date(Date.parse(r.created_at) + feed.minutes * 60_000).toISOString(), now)}.` : ""}${r?.deliver_on ? ` Un rappel partira avant la livraison du ${shortDay(r.deliver_on)} si ce n'est pas réglé.` : ""}`}
          </p>
          <button className="press mt-2 min-h-12 w-full rounded-xl bg-white font-semibold text-[#a80010]" onClick={() => go({}, true)}>
            Terminé
          </button>
          {r && (
            <button className="press min-h-12 w-full rounded-xl border border-white/60 font-semibold" onClick={() => go({ r: r.id }, true)}>
              Suivre la remontée
            </button>
          )}
        </div>
      </div>
    );
  }

  if (rid)
    return (
      <div className={box}>
        <Head title={report?.client_name || "Remontée"} sub={report && `${FIELD_CATEGORIES[report.category]}, suivi par ${report.assignee_name || "le dépôt"}`} onBack={back} cat={report?.category} />
        <div className="flex-1 overflow-y-auto p-4">
          {report ? (
            <>
              <Tags r={report} minutes={feed.minutes} now={now} />
              <Steps r={report} />
              <Thread r={report} me={me} now={now} />
            </>
          ) : (
            <p className="text-muted">Cette remontée n&apos;est pas encore chargée. Vérifie le réseau.</p>
          )}
        </div>
        {report && report.status !== "done" && <Reply busy={busy} onSend={(id, body) => act(() => replyReport(id, report.id, body))} />}
      </div>
    );

  const mine = feed.reports.filter((r) => r.author === me && r.status !== "done");
  const info = feed.infos[0];
  return (
    <div className={box}>
      {tab === "accueil" && (
        <>
          <header className="flex items-center gap-3 border-b border-line bg-surface px-4 py-2.5">
            <Logo className="h-12 w-12" />
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-[19px] font-semibold">Bonjour {feed.me.name.split(" ")[0]}</h1>
              <p className="text-sm text-muted">Qu&apos;est-ce que tu veux remonter ?</p>
            </div>
            {!embedded && (
              <Link href="/compte" className="grid h-11 w-11 place-items-center rounded-xl text-muted" aria-label="Mon compte">
                <UserRound className="h-5 w-5" />
              </Link>
            )}
          </header>
          <div className="flex-1 overflow-y-auto p-4">
            {queue.map((q) => (
              <div key={q.id} className="mb-3 flex items-center gap-3 rounded-xl border border-warn/40 bg-warn/10 p-3 text-sm">
                <WifiOff className="h-5 w-5 shrink-0 text-warn" />
                <span className="min-w-0 flex-1">
                  <b className="block truncate font-semibold">{q.client_name}</b>
                  {q.error || (q.sent ? "Photos en attente d'envoi" : "En attente de réseau")}
                </span>
                {q.error && (
                  <button className="min-h-11 px-2 font-semibold text-brand" onClick={() => void queueDrop(q.id).then(refreshQueue)}>
                    Retirer
                  </button>
                )}
              </div>
            ))}
            <Categories onPick={(k) => go({ n: k })} />
            {!embedded && <PushCard />}
            {info && (
              <>
                <h2 className="mt-5 mb-2 font-semibold">Info du dépôt</h2>
                <button onClick={() => go({ t: "infos" })} className="flex w-full gap-3 rounded-xl bg-brand/8 p-3 text-left text-sm">
                  <Megaphone className="h-5 w-5 shrink-0 text-brand" />
                  <span className="min-w-0 break-words">
                    <b className="block font-semibold">{info.kind}</b>
                    {info.body}
                  </span>
                </button>
              </>
            )}
            <h2 className="mt-5 mb-2 font-semibold">Mes remontées en cours</h2>
            <div className="grid gap-2">
              {mine.map((r) => (
                <ReportCard key={r.id} r={r} me={me} minutes={feed.minutes} now={now} onClick={() => go({ r: r.id })} />
              ))}
              {!mine.length && <p className="text-muted">Rien en attente.</p>}
            </div>
          </div>
        </>
      )}
      {tab === "toutes" && <History feed={feed} now={now} onOpen={(id) => go({ r: id })} />}
      {tab === "infos" && (
        <>
          <Head title="Infos du dépôt" />
          <div className="grid flex-1 content-start gap-2 overflow-y-auto p-4">
            {feed.infos.map((i) => (
              <div key={i.id} className="rounded-xl border border-line bg-surface p-3">
                <p className="flex justify-between gap-3">
                  <b className="font-semibold">{i.kind}</b>
                  <span className="text-[13px] text-muted">{when(i.created_at, now)}</span>
                </p>
                <p className="break-words whitespace-pre-line">{i.body}</p>
              </div>
            ))}
            {!feed.infos.length && <p className="text-muted">Aucune info pour le moment.</p>}
          </div>
        </>
      )}
      {tab === "notifs" && (
        <>
          <Head title="Notifications" />
          <div className="grid flex-1 content-start gap-2 overflow-y-auto p-4">
            {feed.notifications.map((n) => (
              <button key={n.id} onClick={() => go(n.report_id ? { r: n.report_id } : { t: "infos" })} className={cn("rounded-xl border bg-surface p-3 text-left", n.read ? "border-line" : "border-brand/50")}>
                <span className="flex justify-between gap-3">
                  <b className="font-semibold">{n.title}</b>
                  <span className="text-[13px] text-muted">{when(n.created_at, now)}</span>
                </span>
                <span className="block break-words">{n.body}</span>
              </button>
            ))}
            {!feed.notifications.length && <p className="text-muted">Rien de nouveau.</p>}
          </div>
        </>
      )}
      <nav className="grid grid-cols-4 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]" aria-label="Menu">
        {TABS.map(([k, Icon, l]) => (
          <button key={k} onClick={() => go(k === "accueil" ? {} : { t: k })} aria-current={tab === k ? "page" : undefined} className={cn("relative flex h-[60px] flex-col items-center justify-center gap-1 text-[13px] font-medium", tab === k ? "text-brand" : "text-muted")}>
            <Icon className="h-[22px] w-[22px]" strokeWidth={1.9} />
            {l}
            {k === "notifs" && unread > 0 && <span className="absolute top-1 left-[calc(50%+4px)] min-w-5 rounded-full bg-[#ce0013] px-1 text-center text-[13px] leading-5 text-white">{unread}</span>}
          </button>
        ))}
      </nav>
    </div>
  );
}

/** Choix de la catégorie, partagé avec l'écran du dépôt */
export function Categories({ onPick }: { onPick: (k: FieldCategory) => void }) {
  return (
    <>
      <div className="grid grid-cols-2 gap-2.5">
        {(["cmd", "stk", "con", "cli"] as const).map((k) => (
          <button key={k} onClick={() => onPick(k)} className="press overflow-hidden rounded-2xl bg-[#ce0013] text-left font-semibold text-white">
            <Scene c={k} className="h-[98px] w-full" />
            <span className="block px-3 pt-2.5 pb-3 leading-tight">{FIELD_CATEGORIES[k]}</span>
          </button>
        ))}
      </div>
      <button onClick={() => onPick("aut")} className={cn(wide, "mt-2.5 mb-4 justify-start p-1.5 font-semibold")}>
        <Scene c="aut" className="h-10 w-[54px] rounded-md" /> {FIELD_CATEGORIES.aut}
      </button>
    </>
  );
}

/** La capsule se pose quand le serveur a bien reçu la remontée, avec une courte vibration sur Android */
function SentCap({ sent }: { sent: boolean }) {
  useEffect(() => {
    if (sent) navigator.vibrate?.(15);
  }, [sent]);
  return (
    <span className={sent ? "cap-land" : undefined}>
      <Logo className="h-36 w-36" />
    </span>
  );
}

function Head({ title, sub, onBack, cat }: { title: string; sub?: React.ReactNode; onBack?: () => void; cat?: FieldCategory }) {
  return (
    <header className="flex min-h-[70px] items-center gap-2 border-b border-line bg-surface px-3 py-2">
      {onBack && (
        <button onClick={onBack} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl" aria-label="Retour">
          <ChevronLeft className="h-6 w-6" />
        </button>
      )}
      <div className={cn("min-w-0 flex-1", !onBack && "pl-1")}>
        <h1 className="truncate text-[19px] font-semibold">{title}</h1>
        {sub && <p className="truncate text-sm text-muted">{sub}</p>}
      </div>
      {cat && <Scene c={cat} className="h-10 w-[54px] shrink-0 rounded-md" />}
    </header>
  );
}

function Reply({ busy, onSend }: { busy: boolean; onSend: (id: string, body: string) => Promise<boolean> }) {
  const [v, setV] = useState("");
  // même identifiant si on réessaie : pas de message en double
  const id = useRef("");
  return (
    <form
      className="flex gap-2 border-t border-line bg-surface p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!v.trim() || busy) return;
        id.current ||= crypto.randomUUID();
        if (await onSend(id.current, v)) {
          setV("");
          id.current = "";
        }
      }}
    >
      <input className="field !min-h-12 !text-base" value={v} onChange={(e) => setV(e.target.value)} placeholder="Répondre" aria-label="Répondre" maxLength={2000} />
      <button disabled={busy} className="press grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[#ce0013] text-white disabled:opacity-50" aria-label="Envoyer la réponse">
        <Send className="h-5 w-5" />
      </button>
    </form>
  );
}

function History({ feed, now, onOpen }: { feed: FieldFeed; now: number; onOpen: (id: string) => void }) {
  const [f, setF] = useState<"all" | "me" | "open" | "done">("all");
  const [q, setQ] = useState("");
  const [max, setMax] = useState(40);
  const list = useMemo(
    () =>
      feed.reports
        .filter((r) => (f === "all" || (f === "me" ? r.author === feed.me.id : f === "open" ? r.status !== "done" : r.status === "done")) && matches(reportText(r), q))
        .sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [feed, f, q],
  );
  return (
    <>
      <Head title="Toutes les remontées" />
      <div className="flex-1 overflow-y-auto p-4">
        <input type="search" className="field !min-h-12 !text-base" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Client, mot, commercial" aria-label="Chercher dans l'historique" />
        <div className="my-3 flex flex-wrap gap-2">
          {(
            [
              ["all", "Toutes"],
              ["me", "Les miennes"],
              ["open", "En cours"],
              ["done", "Résolues"],
            ] as const
          ).map(([k, l]) => (
            <button key={k} onClick={() => setF(k)} aria-pressed={f === k} className={chipOn(f === k)}>
              {l}
            </button>
          ))}
        </div>
        <div className="grid gap-2">
          {list.slice(0, max).map((r) => (
            <ReportCard key={r.id} r={r} me={feed.me.id} minutes={feed.minutes} now={now} onClick={() => onOpen(r.id)} />
          ))}
          {!list.length && <p className="text-muted">Aucune remontée ne correspond.</p>}
          {list.length > max && (
            <button className={wide} onClick={() => setMax(max + 40)}>
              Voir la suite
            </button>
          )}
        </div>
      </div>
    </>
  );
}

/* Dictée du navigateur, quand elle existe ; sinon le micro du clavier fait le travail */
interface Recognition {
  lang: string;
  start(): void;
  stop(): void;
  onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onend: () => void;
  onerror: (e: { error: string }) => void;
}
function makeRecognition(): Recognition | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as Record<string, (new () => Recognition) | undefined>;
  const R = w.SpeechRecognition || w.webkitSpeechRecognition;
  // dans une appli installée sur iPhone, la dictée du navigateur ne répond pas
  if (!R || /iPhone|iPad/.test(navigator.userAgent)) return null;
  return new R();
}

const DRAFT = "terrain-brouillon";
interface Draft {
  user: string;
  cat: FieldCategory;
  client: { id: string | null; name: string } | null;
  body: string;
  urgent: boolean;
  deliver?: string;
}
function readDraft(user: string, cat: FieldCategory): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT) || "null") as Draft | null;
    return d && d.user === user && d.cat === cat ? d : null;
  } catch {
    return null;
  }
}

/** Saisie d'une remontée. onSend renvoie un message si l'envoi est refusé, et lève une erreur s'il est impossible. */
export function NewReport({ cat, feed, now, onBack, onSend, onOpen, failed = "Le téléphone n'a pas pu garder la remontée. Libère de l'espace et réessaie." }: { cat: FieldCategory; feed: FieldFeed; now: number; onBack: () => void; onSend: (q: Queued) => Promise<string | void>; onOpen: (id: string) => void; failed?: string }) {
  const me = feed.me.id;
  const [client, setClient] = useState<{ id: string | null; name: string } | null>(null);
  const [q, setQ] = useState("");
  const [body, setBody] = useState("");
  const [urgent, setUrgent] = useState(false);
  const [deliver, setDeliver] = useState("");
  const [shots, setShots] = useState<{ blob: Blob; url: string }[]>([]);
  const [listening, setListening] = useState(false);
  const [sending, setSending] = useState(false);
  const [canDictate, setCanDictate] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const text = useRef<HTMLTextAreaElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const rec = useRef<Recognition | null>(null);
  // même identifiant si on réessaie : pas de remontée en double
  const id = useRef("");
  const today = parisDay(now);
  const days = nextDays(now);

  // brouillon : un appel ou un changement d'appli n'efface pas la saisie
  const loaded = useRef(false);
  useEffect(() => {
    const d = readDraft(me, cat);
    if (d) {
      setClient(d.client);
      setBody(d.body);
      setUrgent(d.urgent);
      if (d.deliver && d.deliver >= parisDay(Date.now())) setDeliver(d.deliver);
    }
    setCanDictate(!!makeRecognition());
    loaded.current = true;
    return () => rec.current?.stop();
  }, [me, cat]);
  useEffect(() => {
    if (!loaded.current || (!client && !body && !urgent && !deliver)) return;
    try {
      localStorage.setItem(DRAFT, JSON.stringify({ user: me, cat, client, body, urgent, deliver } satisfies Draft));
    } catch {
      // stockage plein
    }
  }, [me, cat, client, body, urgent, deliver]);
  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  // sans recherche : ses derniers clients d'abord
  const options = useMemo(() => {
    if (q.trim()) return feed.clients.filter((c) => matches(c.name, q)).slice(0, 8);
    const recent = [...new Set(feed.reports.filter((r) => r.author === me).map((r) => r.client_name))];
    return recent.map((n) => feed.clients.find((c) => c.name === n)).filter((c) => !!c).slice(0, 5);
  }, [q, feed, me]);
  const twin = client && feed.reports.find((r) => r.status !== "done" && r.client_name === client.name);

  const dictate = () => {
    if (listening) return rec.current?.stop();
    const r = makeRecognition();
    if (!r) return;
    rec.current = r;
    const start = body.trim() ? body.trim() + " " : "";
    r.lang = "fr-FR";
    r.onresult = (e) => setBody((start + Array.from(e.results, (x) => x[0].transcript).join(" ")).slice(0, 2000));
    r.onend = () => setListening(false);
    r.onerror = (e) => {
      setListening(false);
      if (e.error !== "aborted" && e.error !== "no-speech") toast.error("Dictée indisponible. Utilise le micro du clavier.");
    };
    r.start();
    setListening(true);
  };
  const addPhotos = async (files: File[]) => {
    for (const f of files.slice(0, 4 - shots.length)) {
      const blob = await compressImage(f);
      const url = URL.createObjectURL(blob);
      urls.current.push(url);
      setShots((o) => [...o, { blob, url }].slice(0, 4));
    }
  };
  const send = async () => {
    if (!client) {
      toast.error("Choisis un client.");
      return search.current?.focus();
    }
    if (!body.trim() && !shots.length) {
      toast.error("Ajoute quelques mots ou une photo.");
      return text.current?.focus();
    }
    rec.current?.stop();
    setSending(true);
    try {
      id.current ||= crypto.randomUUID();
      const refused = await onSend({ id: id.current, user: me, category: cat, client_id: client.id, client_name: client.name, urgent, body: body.trim(), written_at: new Date().toISOString(), deliver_on: (cat !== "con" && deliver) || null, photos: shots.map((s) => s.blob) });
      if (refused) {
        setSending(false);
        return void toast.error(refused);
      }
      localStorage.removeItem(DRAFT);
    } catch {
      setSending(false);
      toast.error(failed);
    }
  };

  return (
    <>
      <Head title={FIELD_CATEGORIES[cat]} sub={`Pour : ${feed.routes[cat] || "le dépôt"}`} onBack={onBack} cat={cat} />
      <div className="flex-1 overflow-y-auto p-4">
        <p className="mb-1.5 text-[15px] font-semibold">Client</p>
        {client ? (
          <button className={cn(wide, "justify-between")} onClick={() => setClient(null)}>
            <b className="min-w-0 truncate font-semibold">{client.name}</b>
            <span className="text-sm text-muted">Changer</span>
          </button>
        ) : (
          <>
            <input ref={search} type="search" className="field !min-h-12 !text-base" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher un client" aria-label="Chercher un client" autoComplete="off" />
            <div className="mt-2 flex flex-wrap gap-2">
              {options.map((c) => (
                <button key={c.id} className={cn(chipOn(false), "max-w-full truncate")} onClick={() => setClient({ id: c.id, name: c.name })}>
                  {c.name}
                </button>
              ))}
              {q.trim() && !options.length && (
                <button className={cn(chipOn(false), "max-w-full truncate")} onClick={() => setClient({ id: null, name: q.trim().slice(0, 160) })}>
                  Utiliser « {q.trim()} »
                </button>
              )}
            </div>
          </>
        )}
        {twin && (
          <button onClick={() => onOpen(twin.id)} className="appear mt-2 flex w-full gap-3 rounded-xl bg-brand/8 p-3 text-left text-sm">
            <MessageCircle className="h-5 w-5 shrink-0 text-brand" />
            <span>
              <b className="block font-semibold">Déjà une remontée en cours</b>
              {FIELD_CATEGORIES[twin.category]}, par {twin.author === me ? "moi" : twin.author_name}. Voir
            </span>
          </button>
        )}
        <label className="mt-4 mb-1.5 block text-[15px] font-semibold" htmlFor="t-body">
          Que se passe-t-il ?
        </label>
        <textarea ref={text} id="t-body" rows={3} maxLength={2000} className="field !text-base" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Quelques mots suffisent" />
        <div className={cn("mt-2 grid gap-2", canDictate && "grid-cols-2")}>
          {canDictate && (
            <button className={cn(wide, listening && "border-brand text-brand")} onClick={dictate} aria-pressed={listening}>
              <Mic className="h-5 w-5" /> {listening ? "Écoute…" : "Dicter"}
            </button>
          )}
          <button className={wide} onClick={() => file.current?.click()} disabled={shots.length >= 4}>
            <Camera className="h-5 w-5" /> Photo
          </button>
        </div>
        {!canDictate && <p className="mt-1.5 text-sm text-muted">Pour dicter, touche le micro de ton clavier.</p>}
        <input
          ref={file}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(e) => {
            const l = Array.from(e.target.files || []);
            e.target.value = "";
            void addPhotos(l);
          }}
        />
        {shots.length > 0 && (
          <div className="mt-2 grid grid-cols-2 gap-2">
            {shots.map((s, i) => (
              <div key={s.url} className="appear relative">
                <img src={s.url} alt={`Photo ${i + 1}`} className="h-32 w-full rounded-xl object-cover" />
                <button className="absolute top-1.5 right-1.5 grid h-11 w-11 place-items-center rounded-xl bg-black/65 text-white" onClick={() => setShots((o) => o.filter((x) => x !== s))} aria-label={`Retirer la photo ${i + 1}`}>
                  <X className="h-5 w-5" />
                </button>
              </div>
            ))}
          </div>
        )}
        {cat !== "con" && (
          <fieldset className="mt-4">
            <legend className="text-[15px] font-semibold">Prochaine livraison du client</legend>
            <p className="mb-2 text-sm text-muted">{deliver ? "Un rappel partira avant, si ce n'est pas réglé." : "Si tu la connais, pour que ce soit réglé avant."}</p>
            <div className="flex flex-wrap gap-2">
              {days.map((d) => (
                <button key={d} type="button" aria-pressed={deliver === d} onClick={() => setDeliver(deliver === d ? "" : d)} className={chipOn(deliver === d)}>
                  {d === parisDay(now, 1) ? "Demain" : shortDay(d)}
                </button>
              ))}
            </div>
            <label className="mt-2 flex items-center gap-3 text-[15px]">
              <span className="shrink-0">Autre date</span>
              <input type="date" min={today} value={days.includes(deliver) ? "" : deliver} onChange={(e) => setDeliver(e.target.value)} className="field !min-h-12 !text-base" />
            </label>
          </fieldset>
        )}
      </div>
      <div className="border-t border-line bg-surface p-3 pb-[calc(0.875rem+env(safe-area-inset-bottom))]">
        <div className="mb-2 grid grid-cols-2 gap-2" role="group" aria-label="Urgence">
          <button aria-pressed={!urgent} onClick={() => setUrgent(false)} className={cn(chipOn(!urgent), "py-1.5 leading-tight")}>
            Normal<small className="block text-[13px] font-normal">{cat === "con" ? "Dans la journée" : "Avant la livraison"}</small>
          </button>
          <button aria-pressed={urgent} onClick={() => setUrgent(true)} className={cn(chip, "py-1.5 leading-tight", urgent ? "border-[#ce0013] bg-[#ce0013] text-white" : "border-line bg-surface")}>
            Urgent<small className="block text-[13px] font-normal">Réponse sous {duration(feed.minutes)}</small>
          </button>
        </div>
        <button onClick={send} disabled={sending} className="press flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#ce0013] font-semibold text-white disabled:opacity-60">
          <Send className="h-5 w-5" /> Envoyer
        </button>
      </div>
    </>
  );
}
